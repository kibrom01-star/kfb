using System;
using System.IO;

namespace App.Desktop.Services;

/// <summary>
/// Resolves user-writable local application data paths and bundled frontend assets.
/// Never stores mutable runtime data inside Program Files so standard Windows users
/// require zero administrator privileges.
/// </summary>
public static class AppPaths
{
    public const string AppFolderName = "BlockManufacturing";
    public const string DatabaseFileName = "app.db";

    public static string LocalAppDataRoot =>
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    public static string RoamingAppDataRoot =>
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

    public static string AppDataDirectory =>
        Path.Combine(LocalAppDataRoot, AppFolderName);

    public static string DatabasePath =>
        Path.Combine(AppDataDirectory, DatabaseFileName);

    public static string BackupsDirectory =>
        Path.Combine(AppDataDirectory, "backups");

    public static string WebViewUserDataDirectory =>
        Path.Combine(AppDataDirectory, "WebView2UserData");

    public static string LogsDirectory =>
        Path.Combine(AppDataDirectory, "logs");

    public static void EnsureDirectoriesExist()
    {
        Directory.CreateDirectory(AppDataDirectory);
        Directory.CreateDirectory(BackupsDirectory);
        Directory.CreateDirectory(WebViewUserDataDirectory);
        Directory.CreateDirectory(LogsDirectory);
    }

    public static string? ResolveFrontendDistDirectory()
    {
        var baseDir = AppContext.BaseDirectory;
        var candidates = new[]
        {
            Path.Combine(baseDir, "frontend"),
            Path.Combine(baseDir, "dist"),
        };

        foreach (var candidate in candidates)
        {
            if (File.Exists(Path.Combine(candidate, "index.html")))
            {
                return Path.GetFullPath(candidate);
            }
        }

        // Walk up parent directories during development runs (e.g. bin/Debug/net10.0-windows -> repo root/dist)
        var current = new DirectoryInfo(baseDir);
        for (int i = 0; i < 6 && current != null; i++)
        {
            var devDist = Path.Combine(current.FullName, "dist");
            if (File.Exists(Path.Combine(devDist, "index.html")))
            {
                return Path.GetFullPath(devDist);
            }
            current = current.Parent;
        }

        return null;
    }

    public static string? ResolveOfflineWebView2Bootstrapper()
    {
        var baseDir = AppContext.BaseDirectory;
        var candidates = new[]
        {
            Path.Combine(baseDir, "WebView2Runtime", "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"),
            Path.Combine(baseDir, "WebView2Runtime", "MicrosoftEdgeWebView2Setup.exe"),
            Path.Combine(baseDir, "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"),
            Path.Combine(baseDir, "MicrosoftEdgeWebView2Setup.exe"),
        };

        foreach (var candidate in candidates)
        {
            if (File.Exists(candidate))
            {
                return candidate;
            }
        }

        return null;
    }
}
