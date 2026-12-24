using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using App.Desktop.Database;
using App.Desktop.Services;
using App.Desktop.WebBridge;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace App.Desktop.Forms;

public sealed class MainForm : Form
{
    private const string VirtualHostName = "app.local";
    private static readonly HashSet<string> AllowedAuthHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        VirtualHostName,
        "elegant-yarn-3vxch.firebaseapp.com",
        "elegant-yarn-3vxch.web.app",
        "accounts.google.com",
        "apis.google.com",
        "oauth2.googleapis.com",
        "identitytoolkit.googleapis.com",
        "securetoken.googleapis.com",
        "www.googleapis.com",
        "ssl.gstatic.com",
        "www.gstatic.com",
        "lh3.googleusercontent.com",
        "accounts.youtube.com",
    };

    private readonly SqliteDatabaseService _db;
    private readonly BackupService _backupService;
    private readonly WebView2 _webView;
    private CoreWebView2Environment? _webViewEnv;
    private WebBridgeCommandHandler? _bridgeHandler;

    private bool _allowCloseNow;
    private bool _closePromptInProgress;
    private bool _isWebViewSuspended;
    private System.Windows.Forms.Timer? _suspendTimer;

    public MainForm(SqliteDatabaseService db)
    {
        _db = db;
        _backupService = new BackupService(db);

        Text = "Block Manufacturing";
        MinimumSize = new Size(1024, 680);
        Size = new Size(1366, 860);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(238, 243, 248);

        var workingArea = Screen.FromControl(this).WorkingArea;
        if (workingArea.Width <= 1440 || workingArea.Height <= 900)
        {
            WindowState = FormWindowState.Maximized;
        }

        TryAssignWindowIcon();

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(238, 243, 248),
        };
        Controls.Add(_webView);

        _suspendTimer = new System.Windows.Forms.Timer { Interval = 15000 };
        _suspendTimer.Tick += SuspendTimer_Tick;

        Load += MainForm_Load;
        Resize += MainForm_Resize;
        FormClosing += MainForm_FormClosing;
    }

    private void TryAssignWindowIcon()
    {
        try
        {
            var iconPath = Path.Combine(AppContext.BaseDirectory, "Resources", "app.ico");
            if (File.Exists(iconPath))
            {
                Icon = new Icon(iconPath);
            }
        }
        catch
        {
            // Keep default WinForms icon if custom icon cannot be loaded
        }
    }

    private async void MainForm_Load(object? sender, EventArgs e)
    {
        try
        {
            await InitializeWebViewAsync();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(
                this,
                "Microsoft Edge WebView2 Runtime is required to run this application.\n\nPlease install the WebView2 Evergreen Runtime (or run the desktop installer) and try again.",
                "WebView2 Runtime Required",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                this,
                $"Unable to initialize the desktop workspace:\n\n{ex.Message}",
                "Startup Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            Close();
        }
    }

    private async Task InitializeWebViewAsync()
    {
        AppPaths.EnsureDirectoriesExist();

        var envOptions = new CoreWebView2EnvironmentOptions(
            additionalBrowserArguments: "--renderer-process-limit=1 --disable-features=msWebOOUI,msPdfOOUI,Translate --disable-background-networking");
        var env = await CoreWebView2Environment.CreateAsync(
            browserExecutableFolder: null,
            userDataFolder: AppPaths.WebViewUserDataDirectory,
            options: envOptions);
        _webViewEnv = env;

        await _webView.EnsureCoreWebView2Async(env);

        var core = _webView.CoreWebView2;
        core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
        core.Settings.IsWebMessageEnabled = true;
        core.Settings.AreDefaultScriptDialogsEnabled = true;
        core.Settings.AreBrowserAcceleratorKeysEnabled = true;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
#if DEBUG
        core.Settings.AreDevToolsEnabled = true;
#endif

        core.DocumentTitleChanged += (_, _) =>
        {
            var docTitle = core.DocumentTitle?.Trim();
            Text = string.IsNullOrWhiteSpace(docTitle) || string.Equals(docTitle, "Workspace", StringComparison.OrdinalIgnoreCase)
                ? "Block Manufacturing"
                : docTitle;
        };

        var frontendDir = AppPaths.ResolveFrontendDistDirectory();
        if (frontendDir == null)
        {
            core.NavigateToString(BuildMissingFrontendHtml());
            return;
        }

        _bridgeHandler = new WebBridgeCommandHandler(
            _db,
            _backupService,
            this,
            onConfirmClose: ConfirmCloseFromBridge,
            onCancelClose: CancelCloseFromBridge);

        core.WebMessageReceived += Core_WebMessageReceived;
        core.NavigationStarting += Core_NavigationStarting;
        core.NewWindowRequested += Core_NewWindowRequested;

        core.SetVirtualHostNameToFolderMapping(
            VirtualHostName,
            frontendDir,
            CoreWebView2HostResourceAccessKind.Allow);

        core.NavigationCompleted += async (_, args) =>
        {
            if (!args.IsSuccess) return;
            await core.ExecuteScriptAsync("window.focus();");
        };

        core.Navigate($"https://{VirtualHostName}/index.html");
    }

    private static void Core_NavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (!IsAllowedMainFrameUri(e.Uri))
        {
            e.Cancel = true;
        }
    }

    private async void Core_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (_bridgeHandler == null || !IsAllowedMainFrameUri(e.Source)) return;

        BridgeResponse response;
        try
        {
            var rawJson = e.WebMessageAsJson;
            response = await _bridgeHandler.HandleMessageAsync(rawJson);
        }
        catch (Exception ex)
        {
            response = BridgeResponse.Fail(null, ex.Message);
        }

        try
        {
            if (_webView.CoreWebView2 != null && !IsDisposed)
            {
                var serialized = JsonSerializer.Serialize(response);
                _webView.CoreWebView2.PostWebMessageAsJson(serialized);
            }
        }
        catch
        {
            // Ignore if window is already shutting down
        }
    }

    private async void Core_NewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        // Only allow popups required for Firebase / Google Cloud Sync sign-in; block everything else.
        if (_webViewEnv == null || !IsAllowedPopupStartUri(e.Uri))
        {
            e.Handled = true;
            return;
        }

        var deferral = e.GetDeferral();
        Form? popupForm = null;
        try
        {
            popupForm = new Form
            {
                Text = "Sign In — Cloud Sync",
                Size = new Size(520, 680),
                MinimumSize = new Size(420, 520),
                StartPosition = FormStartPosition.CenterParent,
                ShowInTaskbar = false,
                BackColor = Color.White,
            };

            if (Icon != null)
            {
                popupForm.Icon = Icon;
            }

            var popupWebView = new WebView2
            {
                Dock = DockStyle.Fill,
            };
            popupForm.Controls.Add(popupWebView);
            popupForm.FormClosed += (_, _) => popupWebView.Dispose();
            popupForm.Show(this);

            await popupWebView.EnsureCoreWebView2Async(_webViewEnv);
            var popupCore = popupWebView.CoreWebView2;
            popupCore.Settings.IsStatusBarEnabled = false;
            popupCore.Settings.AreDevToolsEnabled = false;
#if DEBUG
            popupCore.Settings.AreDevToolsEnabled = true;
#endif
            popupCore.NavigationStarting += (_, navArgs) =>
            {
                if (!IsAllowedPopupStartUri(navArgs.Uri))
                {
                    navArgs.Cancel = true;
                }
            };
            popupCore.WindowCloseRequested += (_, _) =>
            {
                if (popupForm != null && !popupForm.IsDisposed)
                {
                    popupForm.Close();
                }
            };

            e.NewWindow = popupCore;
            e.Handled = true;
        }
        catch
        {
            e.Handled = true;
            if (popupForm != null && !popupForm.IsDisposed)
            {
                popupForm.Close();
            }
        }
        finally
        {
            deferral.Complete();
        }
    }

    private static bool IsAllowedMainFrameUri(string? uri)
    {
        return Uri.TryCreate(uri, UriKind.Absolute, out var parsed)
            && string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
            && string.Equals(parsed.Host, VirtualHostName, StringComparison.OrdinalIgnoreCase)
            && parsed.IsDefaultPort;
    }

    private static bool IsAllowedPopupStartUri(string? uri)
    {
        if (string.IsNullOrWhiteSpace(uri) ||
            string.Equals(uri, "about:blank", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return Uri.TryCreate(uri, UriKind.Absolute, out var parsed)
            && string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)
            && parsed.IsDefaultPort
            && IsAllowedAuthHost(parsed.Host);
    }

    private static bool IsAllowedAuthHost(string host)
    {
        return !string.IsNullOrWhiteSpace(host) && AllowedAuthHosts.Contains(host.Trim());
    }

    private void ConfirmCloseFromBridge()
    {
        _allowCloseNow = true;
        _closePromptInProgress = false;
        if (!IsDisposed)
        {
            Close();
        }
    }

    private void CancelCloseFromBridge()
    {
        _allowCloseNow = false;
        _closePromptInProgress = false;
    }

    private async void MainForm_FormClosing(object? sender, FormClosingEventArgs e)
    {
        if (_allowCloseNow)
        {
            return;
        }

        if (_webView.CoreWebView2 == null)
        {
            _allowCloseNow = true;
            return;
        }

        if (_closePromptInProgress)
        {
            e.Cancel = true;
            return;
        }

        e.Cancel = true;
        _closePromptInProgress = true;

        try
        {
            // Trigger frontend flush/save hooks (beforeunload listener in DataContext) before closing
            await _webView.CoreWebView2.ExecuteScriptAsync("window.dispatchEvent(new Event('beforeunload'));");
            await Task.Delay(120);
        }
        catch
        {
            // Proceed to close cleanly even if script flush fails
        }
        finally
        {
            _allowCloseNow = true;
            _closePromptInProgress = false;
            BeginInvoke(() =>
            {
                if (!IsDisposed)
                {
                    Close();
                }
            });
        }
    }

    private void MainForm_Resize(object? sender, EventArgs e)
    {
        if (_suspendTimer == null || IsDisposed) return;

        if (WindowState == FormWindowState.Minimized)
        {
            if (!_isWebViewSuspended && _webView.CoreWebView2 != null)
            {
                _suspendTimer.Stop();
                _suspendTimer.Start();
            }
            return;
        }

        _suspendTimer.Stop();
        if (_isWebViewSuspended && _webView.CoreWebView2 != null)
        {
            try
            {
                _webView.CoreWebView2.Resume();
            }
            catch
            {
                // Ignore if runtime already resumed
            }
            _isWebViewSuspended = false;
        }
    }

    private async void SuspendTimer_Tick(object? sender, EventArgs e)
    {
        _suspendTimer?.Stop();
        if (IsDisposed || WindowState != FormWindowState.Minimized || _isWebViewSuspended)
        {
            return;
        }

        var core = _webView.CoreWebView2;
        if (core == null) return;

        try
        {
            _isWebViewSuspended = await core.TrySuspendAsync();
        }
        catch
        {
            // Keep app running normally if suspend is rejected
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            if (_suspendTimer != null)
            {
                _suspendTimer.Stop();
                _suspendTimer.Tick -= SuspendTimer_Tick;
                _suspendTimer.Dispose();
                _suspendTimer = null;
            }
            _webView.Dispose();
        }
        base.Dispose(disposing);
    }

    private static string BuildMissingFrontendHtml()
    {
        return """
        <!doctype html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Frontend Build Not Found</title>
            <style>
              body {
                margin: 0;
                min-height: 100vh;
                display: flex;
                align-items: center;
                justify-content: center;
                font-family: "Segoe UI", system-ui, sans-serif;
                background: #eef3f8;
                color: #0f172a;
              }
              .card {
                max-width: 560px;
                background: #ffffff;
                border: 1px solid #cbd5e1;
                border-radius: 16px;
                padding: 28px 32px;
                box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
              }
              code {
                background: #f1f5f9;
                padding: 2px 6px;
                border-radius: 6px;
                font-family: Consolas, monospace;
              }
            </style>
          </head>
          <body>
            <div class="card">
              <h2>Offline Frontend Bundle Missing</h2>
              <p>The desktop host could not locate the built React frontend (<code>frontend/index.html</code> or <code>dist/index.html</code>).</p>
              <p>Run <code>npm run desktop:build</code> in the project root to build and bundle the UI automatically.</p>
            </div>
          </body>
        </html>
        """;
    }
}
