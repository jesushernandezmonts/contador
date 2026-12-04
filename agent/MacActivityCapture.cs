using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using TimeTracker.Contracts;
using ActivityEvent = TimeTracker.Contracts.ActivityEvent;

namespace ProTime.LocalAgent;

internal sealed class MacActivityCapture : IActivityCapture
{
    private const string CoreGraphics = "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics";
    private const string CoreFoundation = "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation";
    private const uint Utf8StringEncoding = 0x08000100;
    private const uint CombinedSessionState = 0;
    private const uint AnyInputEventType = uint.MaxValue;
    private const string LockStateKey = "CGSSessionScreenIsLocked";
    private const char FieldSeparator = '\u001e';
    private static int _permissionWarningLogged;

    private readonly OutboxStore _store;
    private readonly Uploader _uploader;
    private readonly AgentConfig _config;
    private readonly object _gate = new();
    private readonly List<ActivityEvent> _ram = [];
    private readonly string _sessionId = $"{Environment.MachineName}:macOS-console";
    private volatile bool _running = true;
    private ActivityEvent? _current;
    private DateTimeOffset _lastSample;
    private DateTimeOffset _lastDiskFlush = DateTimeOffset.UtcNow;
    private DateTimeOffset _idleStarted;
    private DateTimeOffset _pausedAt;
    private DateTimeOffset _remotePausedAt;
    private bool _idle;
    private bool _locked;
    private bool _remotePaused;

    public string SessionId => _sessionId;

    public MacActivityCapture(OutboxStore store, Uploader uploader, AgentConfig config)
    {
        _store = store;
        _uploader = uploader;
        _config = config;
        _locked = IsScreenLocked();
        if (_locked) _pausedAt = DateTimeOffset.UtcNow;
    }

    public void Run()
    {
        while (_running)
        {
            try { Tick(); }
            catch (Exception ex) { Console.Error.WriteLine($"Error de captura macOS: {ex.Message}"); }
            Thread.Sleep(1000);
        }
    }

    public void Stop()
    {
        if (!_running) return;
        _running = false;
        lock (_gate) FinalizeCurrentLocked(DateTimeOffset.UtcNow);
        FlushRamAsync().GetAwaiter().GetResult();
    }

    private void Tick()
    {
        var now = DateTimeOffset.UtcNow;
        var remotePause = _uploader.GetRemotePauseAsync().GetAwaiter().GetResult();
        if (remotePause.HasValue && remotePause.Value != _remotePaused) ApplyRemotePause(remotePause.Value, now);
        var screenLocked = IsScreenLocked();
        if (screenLocked != _locked)
        {
            HandleLockChange(screenLocked, now);
            return;
        }
        if (_locked || _remotePaused) return;

        var idleSeconds = GetIdleSeconds();
        var showIdleReturn = false;
        var idleDuration = 0;
        var shouldFlush = false;
        lock (_gate)
        {
            if (!_idle && idleSeconds >= _config.IdleThresholdSeconds)
            {
                FinalizeCurrentLocked(now);
                _idle = true;
                _idleStarted = now.AddSeconds(-idleSeconds);
                _ram.Add(NewEvent(ActivityEventType.IdleStarted, now, null, string.Empty, null, 0, true, idleSeconds));
                shouldFlush = true;
            }
            else if (_idle && idleSeconds < 2)
            {
                _idle = false;
                showIdleReturn = true;
                idleDuration = (int)Math.Max(0, (now - _idleStarted).TotalSeconds);
                _ram.Add(NewEvent(ActivityEventType.IdleResumed, now, null, string.Empty, null, idleDuration, false, 0));
                shouldFlush = true;
            }
        }

        if (_idle)
        {
            if (shouldFlush)
            {
                FlushRamAsync().GetAwaiter().GetResult();
                _lastDiskFlush = now;
            }
            _uploader.FlushAsync().GetAwaiter().GetResult();
            return;
        }
        var snapshot = ReadFrontmostWindow();
        if (snapshot is not null) UpdateWindow(snapshot, now);

        lock (_gate)
        {
            if (!_idle && _current is { } current && (now - _lastSample).TotalSeconds >= _config.SamplingIntervalSeconds)
            {
                var elapsed = Math.Max(0, (int)(now - _lastSample).TotalSeconds);
                _current = current with { DurationSeconds = current.DurationSeconds + elapsed, IdleSeconds = idleSeconds };
                _lastSample = now;
            }

            if (!shouldFlush && _current is { DurationSeconds: > 0 } && (now - _lastDiskFlush).TotalSeconds >= 60)
            {
                _ram.Add(_current with { CapturedAtUtc = now });
                _current = _current with { EventId = Guid.NewGuid().ToString("N"), CapturedAtUtc = now, DurationSeconds = 0 };
                _lastSample = now;
                shouldFlush = true;
            }
            if (_ram.Count > 0 && (shouldFlush || (now - _lastDiskFlush).TotalSeconds >= 60)) shouldFlush = true;
        }

        if (shouldFlush)
        {
            FlushRamAsync().GetAwaiter().GetResult();
            _lastDiskFlush = now;
        }
        _uploader.FlushAsync().GetAwaiter().GetResult();
        if (showIdleReturn) ShowReturnPopup(idleDuration, "inactividad");
    }

    private void HandleLockChange(bool locked, DateTimeOffset now)
    {
        var showReturn = false;
        var pausedSeconds = 0;
        lock (_gate)
        {
            if (locked)
            {
                FinalizeCurrentLocked(now);
                _locked = true;
                _pausedAt = now;
                _ram.Add(NewEvent(ActivityEventType.SessionLocked, now, null, string.Empty, null, 0, false, 0));
            }
            else
            {
                pausedSeconds = _locked ? (int)Math.Clamp((now - _pausedAt).TotalSeconds, 0, int.MaxValue) : 0;
                _locked = false;
                _idle = false;
                showReturn = true;
                _ram.Add(NewEvent(ActivityEventType.SessionUnlocked, now, null, string.Empty, null, 0, false, 0));
            }
        }

        FlushRamAsync().GetAwaiter().GetResult();
        _lastDiskFlush = now;
        _uploader.FlushAsync().GetAwaiter().GetResult();
        if (showReturn) ShowReturnPopup(pausedSeconds, "bloqueo de sesiÃ³n");
    }

    private void UpdateWindow(MacWindowSnapshot snapshot, DateTimeOffset now)
    {
        var changed = false;
        lock (_gate)
        {
            if (_locked || _remotePaused || _idle) return;
            if (_current is { } current &&
                current.ProcessName == snapshot.ProcessName &&
                current.WindowTitle == snapshot.WindowTitle &&
                current.BrowserUrl == snapshot.BrowserUrl &&
                current.FilePath == snapshot.FilePath) return;

            changed = _current is not null;
            FinalizeCurrentLocked(now);
            _current = NewEvent(ActivityEventType.ActivitySample, now, snapshot.ProcessName,
                snapshot.WindowTitle, snapshot.BrowserUrl, 0, false, 0, snapshot.FilePath);
            _lastSample = now;
        }
        if (changed)
        {
            FlushRamAsync().GetAwaiter().GetResult();
            _lastDiskFlush = now;
            _uploader.FlushAsync().GetAwaiter().GetResult();
        }
    }

    private void ApplyRemotePause(bool paused, DateTimeOffset now)
    {
        var elapsed = 0;
        lock (_gate)
        {
            if (_remotePaused == paused) return;
            if (paused)
            {
                FinalizeCurrentLocked(now);
                _remotePausedAt = now;
            }
            else elapsed = (int)Math.Clamp((now - _remotePausedAt).TotalSeconds, 0, int.MaxValue);
            _remotePaused = paused;
        }
        FlushRamAsync().GetAwaiter().GetResult();
        _lastDiskFlush = now;
        _uploader.FlushAsync().GetAwaiter().GetResult();
        if (!paused && !_locked && !_idle) ShowReturnPopup(elapsed, "pausa de WhatsApp");
    }

    private ActivityEvent NewEvent(ActivityEventType type, DateTimeOffset at, string? process, string title,
        string? url, int duration, bool isIdle, int idleSeconds, string? filePath = null) =>
        new(Guid.NewGuid().ToString("N"), _config.UserId, _sessionId, Environment.MachineName,
            _locked ? RdpSessionState.Locked : RdpSessionState.Active, type, at, duration,
            process, title, filePath, url, url is null ? null : title, idleSeconds, isIdle);

    private void FinalizeCurrentLocked(DateTimeOffset now)
    {
        if (_current is not { } current) return;
        var total = current.DurationSeconds + Math.Max(0, (int)(now - _lastSample).TotalSeconds);
        if (total > 0) _ram.Add(current with { CapturedAtUtc = now, DurationSeconds = total });
        _current = null;
    }

    private async Task FlushRamAsync()
    {
        ActivityEvent[] batch;
        lock (_gate)
        {
            if (_ram.Count == 0) return;
            batch = _ram.ToArray();
            _ram.Clear();
        }
        try { await _store.EnqueueAsync(batch); }
        catch { lock (_gate) _ram.InsertRange(0, batch); throw; }
    }

    private static int GetIdleSeconds()
    {
        var seconds = CGEventSourceSecondsSinceLastEventType(CombinedSessionState, AnyInputEventType);
        return !double.IsFinite(seconds) || seconds < 0 ? 0 : (int)Math.Min(int.MaxValue, seconds);
    }

    private static bool IsScreenLocked()
    {
        IntPtr dictionary = IntPtr.Zero;
        IntPtr key = IntPtr.Zero;
        try
        {
            dictionary = CGSessionCopyCurrentDictionary();
            if (dictionary == IntPtr.Zero) return false;
            key = CFStringCreateWithCString(IntPtr.Zero, LockStateKey, Utf8StringEncoding);
            if (key == IntPtr.Zero) return false;
            var value = CFDictionaryGetValue(dictionary, key);
            return value != IntPtr.Zero && CFBooleanGetValue(value);
        }
        catch (DllNotFoundException) { return false; }
        catch (EntryPointNotFoundException) { return false; }
        finally
        {
            if (key != IntPtr.Zero) CFRelease(key);
            if (dictionary != IntPtr.Zero) CFRelease(dictionary);
        }
    }

    private static MacWindowSnapshot? ReadFrontmostWindow()
    {
        const string script = """
            set sep to ASCII character 30
            set appName to ""
            set bundleId to ""
            set processId to "0"
            set windowTitle to ""
            set browserUrl to ""
            set filePath to ""
            tell application "System Events"
                set frontProcess to first application process whose frontmost is true
                set appName to name of frontProcess
                set bundleId to bundle identifier of frontProcess
                set processId to unix id of frontProcess as text
                try
                    set windowTitle to name of front window of frontProcess
                end try
            end tell
            try
                if bundleId is "com.google.Chrome" then
                    tell application "Google Chrome" to set browserUrl to URL of active tab of front window
                else if bundleId is "com.microsoft.edgemac" then
                    tell application "Microsoft Edge" to set browserUrl to URL of active tab of front window
                else if bundleId is "com.apple.Safari" then
                    tell application "Safari" to set browserUrl to URL of front document
                else if bundleId is "com.microsoft.Excel" then
                    tell application "Microsoft Excel" to set filePath to POSIX path of (active workbook as alias)
                else if bundleId is "com.apple.finder" then
                    tell application "Finder"
                        if (count of selection) > 0 then
                            set filePath to POSIX path of (item 1 of selection as alias)
                        else
                            set filePath to POSIX path of (target of front window as alias)
                        end if
                    end tell
                end if
            end try
            return appName & sep & bundleId & sep & processId & sep & windowTitle & sep & browserUrl & sep & filePath
            """;

        try
        {
            var start = new ProcessStartInfo("/usr/bin/osascript")
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
            };
            start.ArgumentList.Add("-e");
            start.ArgumentList.Add(script);
            using var process = Process.Start(start);
            if (process is null) return null;
            var outputTask = process.StandardOutput.ReadToEndAsync();
            var errorTask = process.StandardError.ReadToEndAsync();
            if (!process.WaitForExit(2500))
            {
                process.Kill(entireProcessTree: true);
                return null;
            }
            if (process.ExitCode != 0)
            {
                var error = errorTask.GetAwaiter().GetResult().Trim();
                if (error.Length > 0 && Interlocked.Exchange(ref _permissionWarningLogged, 1) == 0)
                    Console.Error.WriteLine($"Permiso de Accesibilidad/AutomatizaciÃ³n pendiente: {error}");
                return null;
            }

            var fields = outputTask.GetAwaiter().GetResult().TrimEnd('\r', '\n').Split(FieldSeparator);
            if (fields.Length != 6 || string.IsNullOrWhiteSpace(fields[0])) return null;
            var processName = fields[1] switch
            {
                "com.microsoft.Excel" => "EXCEL.EXE",
                "com.google.Chrome" => "chrome.exe",
                "com.microsoft.edgemac" => "msedge.exe",
                "com.apple.Safari" => "safari.exe",
                "com.apple.finder" => "explorer.exe",
                _ => fields[0],
            };
            var title = string.IsNullOrWhiteSpace(fields[3]) ? processName : fields[3];
            var browserUrl = NormalizeBrowserUrl(fields[4]);
            var filePath = NormalizePath(fields[5]);
            return new MacWindowSnapshot(processName, title, browserUrl, filePath);
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException or Win32Exception or TimeoutException)
        {
            Console.Error.WriteLine($"No se pudo consultar la ventana activa de macOS: {ex.Message}");
            return null;
        }
    }

    private static string? NormalizeBrowserUrl(string value)
    {
        var trimmed = value.Trim();
        if (trimmed.Length == 0) return null;
        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var absolute) &&
            (absolute.Scheme == Uri.UriSchemeHttp || absolute.Scheme == Uri.UriSchemeHttps)) return absolute.ToString();
        if (trimmed.Contains("://", StringComparison.Ordinal) || trimmed.Any(char.IsWhiteSpace) || !trimmed.Contains('.')) return null;
        return Uri.TryCreate($"https://{trimmed}", UriKind.Absolute, out var normalized) ? normalized.ToString() : null;
    }

    private static string? NormalizePath(string value)
    {
        var path = value.Trim();
        if (path.Length == 0) return null;
        if (Uri.TryCreate(path, UriKind.Absolute, out var uri) && uri.IsFile) path = uri.LocalPath;
        try { return Path.GetFullPath(path); }
        catch (ArgumentException) { return null; }
        catch (NotSupportedException) { return null; }
    }

    private static void ShowReturnPopup(int elapsedSeconds, string reason)
    {
        var minutes = Math.Max(1, (int)Math.Round(elapsedSeconds / 60d));
        var script = $"display dialog \"Regresaste despuÃ©s de {minutes} min de {reason}.\" buttons {{\"Continuar\"}} with title \"Pro Time\"";
        try
        {
            using var process = Process.Start(new ProcessStartInfo("/usr/bin/osascript")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                ArgumentList = { "-e", script },
            });
            process?.WaitForExit(120_000);
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException or Win32Exception)
        {
            Console.Error.WriteLine($"No se pudo mostrar el aviso de regreso: {ex.Message}");
        }
    }

    public void Dispose() => Stop();

    [DllImport(CoreGraphics)] private static extern double CGEventSourceSecondsSinceLastEventType(uint stateId, uint eventType);
    [DllImport(CoreGraphics)] private static extern IntPtr CGSessionCopyCurrentDictionary();
    [DllImport(CoreFoundation)] private static extern IntPtr CFStringCreateWithCString(IntPtr allocator, [MarshalAs(UnmanagedType.LPUTF8Str)] string value, uint encoding);
    [DllImport(CoreFoundation)] private static extern IntPtr CFDictionaryGetValue(IntPtr dictionary, IntPtr key);
    [DllImport(CoreFoundation)] [return: MarshalAs(UnmanagedType.I1)] private static extern bool CFBooleanGetValue(IntPtr value);
    [DllImport(CoreFoundation)] private static extern void CFRelease(IntPtr value);

    private sealed record MacWindowSnapshot(string ProcessName, string WindowTitle, string? BrowserUrl, string? FilePath);
}
