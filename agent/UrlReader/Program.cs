using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

namespace ProTime.UrlReader;

internal static class Program
{
    private const uint ObjIdNativeOm = 0xFFFFFFF0;
    private static readonly Guid IidIDispatch = new("00020400-0000-0000-C000-000000000046");

    private static void Main()
    {
        string? line;
        while ((line = Console.ReadLine()) is not null)
        {
            string? browserUrl = null;
            string? filePath = null;
            var fields = line.Split('|', 2);
            if (fields.Length == 2 && long.TryParse(fields[0], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hwndValue))
            {
                var hwnd = new IntPtr(hwndValue);
                var process = fields[1];
                if (IsBrowser(process)) browserUrl = ReadBrowserUrl(hwnd);
                else if (process.Equals("EXCEL.EXE", StringComparison.OrdinalIgnoreCase)) filePath = ReadExcelFilePath(hwnd);
                else if (process.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase)) filePath = ReadExplorerPath(hwnd);
            }

            Console.WriteLine($"{Encode(browserUrl)}|{Encode(filePath)}");
            Console.Out.Flush();
        }
    }

    private static bool IsBrowser(string process) =>
        process.Equals("chrome.exe", StringComparison.OrdinalIgnoreCase) ||
        process.Equals("msedge.exe", StringComparison.OrdinalIgnoreCase) ||
        process.Equals("iexplore.exe", StringComparison.OrdinalIgnoreCase);

    private static string? ReadBrowserUrl(IntPtr hwnd)
    {
        try
        {
            var root = AutomationElement.FromHandle(hwnd);
            var edits = root.FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
            foreach (AutomationElement element in edits)
            {
                var value = element.TryGetCurrentPattern(ValuePattern.Pattern, out var pat) && pat is ValuePattern vp ? vp.Current.Value : null;
                var normalized = NormalizeBrowserUrl(value);
                if (normalized is not null) return normalized;
            }
        }
        catch (ElementNotAvailableException) { }
        catch (InvalidOperationException) { }
        return null;
    }

    private static string? NormalizeBrowserUrl(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var value = raw.Trim();
        if (Uri.TryCreate(value, UriKind.Absolute, out var absolute) &&
            (absolute.Scheme.Equals(Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) ||
             absolute.Scheme.Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)))
            return absolute.ToString();

        if (value.Contains("://", StringComparison.Ordinal) || value.Any(char.IsWhiteSpace)) return null;
        var host = value.Split('/', '?', '#')[0];
        var hostWithoutPort = host;
        var portSeparator = host.LastIndexOf(':');
        if (portSeparator > 0 && host.IndexOf(']') < 0) hostWithoutPort = host[..portSeparator];
        var looksLikeHost = hostWithoutPort.Contains('.') ||
                            hostWithoutPort.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
                            IPAddress.TryParse(hostWithoutPort.Trim('[', ']'), out _);
        if (!looksLikeHost) return null;

        return Uri.TryCreate($"https://{value}", UriKind.Absolute, out var normalized) ? normalized.ToString() : null;
    }

    private static string? ReadExcelFilePath(IntPtr hwnd)
    {
        object? nativeWindow = null;
        object? parent = null;
        object? application = null;
        object? workbook = null;
        try
        {
            var iid = IidIDispatch;
            var hr = AccessibleObjectFromWindow(hwnd, ObjIdNativeOm, ref iid, out nativeWindow);
            if (hr < 0 || nativeWindow is null) return null;

            dynamic excelWindow = nativeWindow;
            try
            {
                parent = excelWindow.Parent;
                var path = NormalizeFilePath(GetComString(parent, "FullName"));
                if (path is not null) return path;
            }
            catch { }

            try
            {
                application = excelWindow.Application;
                dynamic excelApplication = application;
                workbook = excelApplication.ActiveWorkbook;
                return NormalizeFilePath(GetComString(workbook, "FullName"));
            }
            catch { return null; }
        }
        catch (COMException) { return null; }
        catch (InvalidOperationException) { return null; }
        finally
        {
            ReleaseComObject(workbook);
            ReleaseComObject(application);
            ReleaseComObject(parent);
            ReleaseComObject(nativeWindow);
        }
    }

    private static string? ReadExplorerPath(IntPtr hwnd)
    {
        object? shell = null;
        object? windows = null;
        object? window = null;
        object? document = null;
        object? selectedItems = null;
        object? folder = null;
        object? folderSelf = null;
        try
        {
            var shellType = Type.GetTypeFromProgID("Shell.Application");
            if (shellType is null) return null;
            shell = Activator.CreateInstance(shellType);
            if (shell is null) return null;
            dynamic shellObject = shell;
            windows = shellObject.Windows();
            dynamic shellWindows = windows;
            var count = Convert.ToInt32(shellWindows.Count, CultureInfo.InvariantCulture);
            for (var i = 0; i < count; i++)
            {
                window = shellWindows.Item(i);
                if (window is null) continue;
                dynamic explorerWindow = window;
                if (Convert.ToInt64(explorerWindow.HWND, CultureInfo.InvariantCulture) != hwnd.ToInt64())
                {
                    ReleaseComObject(window);
                    window = null;
                    continue;
                }

                document = explorerWindow.Document;
                dynamic explorerDocument = document;
                selectedItems = explorerDocument.SelectedItems();
                dynamic selection = selectedItems;
                var selectedCount = Convert.ToInt32(selection.Count, CultureInfo.InvariantCulture);
                if (selectedCount > 0)
                {
                    object? item = selection.Item(0);
                    try { return NormalizeFilePath(GetComString(item, "Path")); }
                    finally { ReleaseComObject(item); }
                }

                folder = explorerDocument.Folder;
                dynamic shellFolder = folder;
                folderSelf = shellFolder.Self;
                return NormalizeFilePath(GetComString(folderSelf, "Path"));
            }
        }
        catch (COMException) { }
        catch (InvalidOperationException) { }
        finally
        {
            ReleaseComObject(folderSelf);
            ReleaseComObject(folder);
            ReleaseComObject(selectedItems);
            ReleaseComObject(document);
            ReleaseComObject(window);
            ReleaseComObject(windows);
            ReleaseComObject(shell);
        }
        return null;
    }

    private static string? GetComString(object? target, string property)
    {
        if (target is null) return null;
        dynamic value = target;
        if (property == "FullName") return Convert.ToString(value.FullName, CultureInfo.InvariantCulture);
        if (property == "Path") return Convert.ToString(value.Path, CultureInfo.InvariantCulture);
        return null;
    }

    private static string? NormalizeFilePath(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var path = value.Trim().Trim('"');
        if (!Path.IsPathRooted(path)) return null;
        try { return Path.GetFullPath(path); }
        catch (ArgumentException) { return null; }
        catch (NotSupportedException) { return null; }
        catch (PathTooLongException) { return null; }
    }

    private static string Encode(string? value) => value is null ? string.Empty : Convert.ToBase64String(Encoding.UTF8.GetBytes(value));

    private static void ReleaseComObject(object? value)
    {
        if (value is not null && Marshal.IsComObject(value))
        {
            try { Marshal.ReleaseComObject(value); }
            catch (InvalidComObjectException) { }
        }
    }

    [DllImport("oleacc.dll", PreserveSig = true)]
    private static extern int AccessibleObjectFromWindow(
        IntPtr hwnd,
        uint objectId,
        ref Guid interfaceId,
        [MarshalAs(UnmanagedType.Interface)] out object accessibleObject);
}
