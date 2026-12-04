using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace ProTime.LocalAgent;

internal static class MacKeychain
{
    private const string SecurityFramework = "/System/Library/Frameworks/Security.framework/Security";
    private const int ErrSecSuccess = 0;
    private const int ErrSecItemNotFound = -25300;
    private const string Service = "com.protime.agent.sqlite";

    public static byte[] LoadOrCreate(string databasePath)
    {
        var service = Encoding.UTF8.GetBytes(Service);
        var account = Encoding.UTF8.GetBytes($"{Environment.UserName}:{Path.GetFullPath(databasePath)}");
        var status = SecKeychainFindGenericPassword(
            IntPtr.Zero,
            (uint)service.Length, service,
            (uint)account.Length, account,
            out var passwordLength, out var passwordData, out var item);

        if (status == ErrSecSuccess)
        {
            try
            {
                var key = new byte[passwordLength];
                Marshal.Copy(passwordData, key, 0, key.Length);
                if (key.Length == 32) return key;
                CryptographicOperations.ZeroMemory(key);
                throw new InvalidDataException("La llave SQLite guardada en el Llavero no tiene 32 bytes.");
            }
            finally
            {
                SecKeychainItemFreeContent(IntPtr.Zero, passwordData);
                if (item != IntPtr.Zero) CFRelease(item);
            }
        }

        if (status != ErrSecItemNotFound)
        {
            throw new InvalidOperationException($"No se pudo leer la llave SQLite del Llavero de macOS (OSStatus {status}).");
        }

        var newKey = RandomNumberGenerator.GetBytes(32);
        status = SecKeychainAddGenericPassword(
            IntPtr.Zero,
            (uint)service.Length, service,
            (uint)account.Length, account,
            (uint)newKey.Length, newKey,
            out item);
        if (status != ErrSecSuccess)
        {
            CryptographicOperations.ZeroMemory(newKey);
            throw new InvalidOperationException($"No se pudo crear la llave SQLite en el Llavero de macOS (OSStatus {status}).");
        }

        if (item != IntPtr.Zero) CFRelease(item);
        return newKey;
    }

    [DllImport(SecurityFramework)]
    private static extern int SecKeychainFindGenericPassword(
        IntPtr keychainOrArray,
        uint serviceNameLength,
        byte[] serviceName,
        uint accountNameLength,
        byte[] accountName,
        out uint passwordLength,
        out IntPtr passwordData,
        out IntPtr itemRef);

    [DllImport(SecurityFramework)]
    private static extern int SecKeychainAddGenericPassword(
        IntPtr keychain,
        uint serviceNameLength,
        byte[] serviceName,
        uint accountNameLength,
        byte[] accountName,
        uint passwordLength,
        byte[] passwordData,
        out IntPtr itemRef);

    [DllImport(SecurityFramework)]
    private static extern int SecKeychainItemFreeContent(IntPtr attributes, IntPtr data);

    [DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")]
    private static extern void CFRelease(IntPtr value);
}
