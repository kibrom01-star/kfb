using System;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using App.Desktop.Database;
using App.Desktop.Forms;
using App.Desktop.Services;
using Microsoft.Web.WebView2.Core;

namespace App.Desktop;

internal static class Program
{
    private const string SingleInstanceMutexName = @"Local\AppDesktop_SingleInstance_Mutex";

    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();

        using var singleInstanceMutex = new Mutex(initiallyOwned: true, SingleInstanceMutexName, out bool isFirstInstance);
        if (!isFirstInstance)
        {
            MessageBox.Show(
                "The desktop application is already running.",
                "Already Running",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            return;
        }

        if (!EnsureWebView2Available())
        {
            return;
        }

        try
        {
            AppPaths.EnsureDirectoriesExist();

            var dbService = new SqliteDatabaseService();
            dbService.InitializeAndMigrate();

            Application.Run(new MainForm(dbService));
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"Fatal error while starting the desktop application:\n\n{ex.Message}",
                "Desktop Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static bool EnsureWebView2Available()
    {
        try
        {
            var version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            if (!string.IsNullOrWhiteSpace(version))
            {
                return true;
            }
        }
        catch
        {
            // Runtime not found — fall through to bundled offline installer check
        }

        var offlineInstaller = AppPaths.ResolveOfflineWebView2Bootstrapper();
        if (!string.IsNullOrWhiteSpace(offlineInstaller))
        {
            var prompt = MessageBox.Show(
                "Microsoft Edge WebView2 Runtime is not installed on this PC.\n\nInstall it now from the bundled offline installer?",
                "Install WebView2 Runtime",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question);

            if (prompt == DialogResult.Yes)
            {
                try
                {
                    var proc = Process.Start(new ProcessStartInfo
                    {
                        FileName = offlineInstaller,
                        Arguments = "/silent /install",
                        UseShellExecute = true,
                    });
                    proc?.WaitForExit();

                    var version = CoreWebView2Environment.GetAvailableBrowserVersionString();
                    if (!string.IsNullOrWhiteSpace(version))
                    {
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        $"WebView2 installation failed:\n\n{ex.Message}",
                        "WebView2 Installation Error",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return false;
                }
            }
        }

        MessageBox.Show(
            "Microsoft Edge WebView2 Runtime is missing.\n\nPlease install the WebView2 Evergreen Runtime (x64) and relaunch the application.",
            "WebView2 Runtime Required",
            MessageBoxButtons.OK,
            MessageBoxIcon.Warning);
        return false;
    }
}
