using System.Diagnostics;
using System.Text;

namespace ProTime.LocalAgent;

internal sealed record WindowMetadata(string? BrowserUrl, string? FilePath);

internal sealed class BrowserUrlReader : IDisposable
{
    private readonly string _path;
    private readonly object _gate = new();
    private Process? _process;

    public BrowserUrlReader(string path) => _path = path;

    public WindowMetadata Read(IntPtr hwnd, string processName)
    {
        var supported = IsBrowser(processName) || IsExcel(processName) || IsExplorer(processName);
        if (!supported) return new WindowMetadata(null, null);

        lock (_gate)
        {
            try
            {
                EnsureStarted();
                _process!.StandardInput.WriteLine($"{hwnd.ToInt64():X}|{processName}");
                _process.StandardInput.Flush();
                var line = _process.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(3)).GetAwaiter().GetResult();
                _process.StandardInput.Close();
                _process.WaitForExit(1000);
                var fields = line?.Split('|', 2) ?? [];
                var result = fields.Length == 2
                    ? new WindowMetadata(Decode(fields[0]), Decode(fields[1]))
                    : new WindowMetadata(null, null);
                DisposeProcess();
                return result;
            }
            catch (Exception ex) when (ex is IOException or InvalidOperationException or TimeoutException or System.ComponentModel.Win32Exception or FormatException)
            {
                DisposeProcess();
                return new WindowMetadata(null, null);
            }
        }
    }

    private static string? Decode(string value) => value.Length == 0 ? null : Encoding.UTF8.GetString(Convert.FromBase64String(value));
    private static bool IsBrowser(string process) => process.Equals("chrome.exe", StringComparison.OrdinalIgnoreCase) || process.Equals("msedge.exe", StringComparison.OrdinalIgnoreCase) || process.Equals("iexplore.exe", StringComparison.OrdinalIgnoreCase);
    private static bool IsExcel(string process) => process.Equals("excel.exe", StringComparison.OrdinalIgnoreCase);
    private static bool IsExplorer(string process) => process.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);

    private void EnsureStarted()
    {
        if (_process is { HasExited: false }) return;
        DisposeProcess();
        if (!File.Exists(_path)) throw new FileNotFoundException("Falta ProTime.UrlReader.exe", _path);
        _process = Process.Start(new ProcessStartInfo(_path) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true })
            ?? throw new InvalidOperationException("No se pudo iniciar el auxiliar UI Automation.");
    }

    private void DisposeProcess()
    {
        if (_process is null) return;
        try { if (!_process.HasExited) _process.Kill(entireProcessTree: true); } catch { }
        _process.Dispose(); _process = null;
    }

    public void Dispose() { lock (_gate) DisposeProcess(); }
}
