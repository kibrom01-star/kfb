using System;
using Microsoft.Win32;

namespace App.Desktop.Services;

/// <summary>
/// Manages per-user Windows auto-start registration (HKCU Run key),
/// requiring no administrator privileges.
/// </summary>
public static class AutoStartService
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ValueName = "BlockManufacturingDesktop";

    public static (bool Enabled, string ExecutablePath) GetStatus()
    {
        var exePath = Environment.ProcessPath ?? string.Empty;
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: false);
            var existing = key?.GetValue(ValueName)?.ToString();
            return (!string.IsNullOrWhiteSpace(existing), exePath);
        }
        catch
        {
            return (false, exePath);
        }
    }

    public static (bool Enabled, string ExecutablePath) SetEnabled(bool enabled)
    {
        var exePath = Environment.ProcessPath ?? string.Empty;
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: true)
            ?? Registry.CurrentUser.CreateSubKey(RunKeyPath, writable: true);

        if (enabled && !string.IsNullOrWhiteSpace(exePath))
        {
            key.SetValue(ValueName, $"\"{exePath}\"");
            return (true, exePath);
        }

        if (key.GetValue(ValueName) != null)
        {
            key.DeleteValue(ValueName, throwOnMissingValue: false);
        }
        return (false, exePath);
    }
}
