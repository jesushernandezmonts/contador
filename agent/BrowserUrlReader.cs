using System.Diagnostics;

namespace ProTime.LocalAgent;

internal sealed class BrowserUrlReader : IDisposable
{
    private readonly string _path;
    private readonly object _gate = new();
    private Process? _process;

    public BrowserUrlReader(string path) => _path = path;

    public string? ReadUrl(IntPtr hwnd, string processName)
    {
        if (!(processName.Equals("chrome.exe", StringComparison.OrdinalIgnoreCase) ||
              processName.Equals("msedge.exe", StringComparison.OrdinalIgnoreCase) ||
              processName.Equals("iexplore.exe", StringComparison.OrdinalIgnoreCase))) return null;
        lock (_gate)
        {
            try
            {
                EnsureStarted();
                _process!.StandardInput.WriteLine(hwnd.ToInt64().ToString("X"));
                _process.StandardInput.Flush();
                var line = _process.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(3)).GetAwaiter().GetResult();
                var result = Uri.TryCreate(line, UriKind.Absolute, out var uri) && (uri.Scheme == "http" || uri.Scheme == "https") ? uri.ToString() : null;
                _process.StandardInput.Close();
                _process.WaitForExit(1000);
                DisposeProcess();
                return result;
            }
            catch (Exception ex) when (ex is IOException or InvalidOperationException or TimeoutException or System.ComponentModel.Win32Exception)
            {
                DisposeProcess();
                return null;
            }
        }
    }

    private void EnsureStarted()
    {
        if (_process is { HasExited: false }) return;
        DisposeProcess();
        if (!File.Exists(_path)) throw new FileNotFoundException("Falta ProTime.UrlReader.exe", _path);
        _process = Process.Start(new ProcessStartInfo(_path) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true })
            ?? throw new InvalidOperationException("No se pudo iniciar el auxiliar de UI Automation.");
    }

    private void DisposeProcess()
    {
        if (_process is null) return;
        try { if (!_process.HasExited) _process.Kill(entireProcessTree: true); } catch { }
        _process.Dispose(); _process = null;
    }

    public void Dispose() { lock (_gate) DisposeProcess(); }
}
