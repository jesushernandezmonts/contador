using System.Globalization;
using System.Windows.Automation;

namespace ProTime.UrlReader;

internal static class Program
{
    private static void Main()
    {
        string? line;
        while ((line = Console.ReadLine()) is not null)
        {
            string result = string.Empty;
            if (long.TryParse(line, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var value))
            {
                try
                {
                    var root = AutomationElement.FromHandle(new IntPtr(value));
                    var edits = root.FindAll(TreeScope.Descendants,
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
                    foreach (AutomationElement element in edits)
                    {
                        if (!element.TryGetCurrentPattern(ValuePattern.Pattern, out var patternObj) || patternObj is not ValuePattern valuePattern) continue;
                        var candidate = valuePattern.Current.Value?.Trim();
                        if (string.IsNullOrWhiteSpace(candidate)) continue;
                        if (!candidate.Contains("://", StringComparison.Ordinal) && candidate.Contains('.', StringComparison.Ordinal) && !candidate.Contains(' ', StringComparison.Ordinal))
                        {
                            candidate = "https://" + candidate;
                        }
                        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var uri) || (uri.Scheme != "http" && uri.Scheme != "https")) continue;
                        result = uri.ToString();
                        break;
                    }
                }
                catch (ElementNotAvailableException) { }
                catch (InvalidOperationException) { }
            }
            Console.WriteLine(result);
            Console.Out.Flush();
        }
    }
}
