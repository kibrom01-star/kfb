using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using System.Windows.Forms;
using App.Desktop.Database;
using App.Desktop.Services;

namespace App.Desktop.WebBridge;

/// <summary>
/// Validates and dispatches WebView2 WebMessage commands against a strict allowlist.
/// Arbitrary SQL execution from JavaScript is strictly disallowed.
/// </summary>
public sealed class WebBridgeCommandHandler
{
    private static readonly HashSet<string> AllowedCommands = new(StringComparer.Ordinal)
    {
        "db_get_info",
        "db_get_all_data",
        "db_get_table",
        "db_save_all_data",
        "db_save_entity",
        "db_delete_entity",
        "db_backup",
        "db_restore",
        "db_open_data_folder",
        "dialog_select_backup_file",
        "dialog_select_backup_save_path",
        "app_confirm_close",
        "app_cancel_close",
        "app_get_autostart",
        "app_set_autostart",
    };

    private readonly object _approvedPathsLock = new();
    private readonly HashSet<string> _approvedReadPaths = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _approvedSavePaths = new(StringComparer.OrdinalIgnoreCase);
    private readonly SqliteDatabaseService _db;
    private readonly BackupService _backupService;
    private readonly Control _uiThreadInvoker;
    private readonly Action _onConfirmClose;
    private readonly Action _onCancelClose;

    public WebBridgeCommandHandler(
        SqliteDatabaseService db,
        BackupService backupService,
        Control uiThreadInvoker,
        Action onConfirmClose,
        Action onCancelClose)
    {
        _db = db;
        _backupService = backupService;
        _uiThreadInvoker = uiThreadInvoker;
        _onConfirmClose = onConfirmClose;
        _onCancelClose = onCancelClose;
    }

    public async Task<BridgeResponse> HandleMessageAsync(string rawMessage)
    {
        BridgeRequest? request = null;
        try
        {
            request = JsonSerializer.Deserialize<BridgeRequest>(rawMessage);
        }
        catch (Exception ex)
        {
            return BridgeResponse.Fail(null, $"Invalid JSON bridge message: {ex.Message}");
        }

        if (request == null || string.IsNullOrWhiteSpace(request.Cmd))
        {
            return BridgeResponse.Fail(request?.Id, "Missing bridge command name.");
        }

        var cmd = request.Cmd.Trim();
        if (!AllowedCommands.Contains(cmd))
        {
            return BridgeResponse.Fail(request.Id, $"Command '{cmd}' is not permitted.");
        }

        try
        {
            return cmd switch
            {
                "db_get_info" => await Task.Run(() =>
                    BridgeResponse.Ok(request.Id, _db.GetDbInfo())),

                "db_get_all_data" => await Task.Run(() =>
                    BridgeResponse.Ok(request.Id, _db.GetAllData())),

                "db_get_table" => await HandleGetTablePageAsync(request),

                "db_save_all_data" => await HandleSaveAllDataAsync(request),

                "db_save_entity" => await HandleSaveEntityAsync(request),

                "db_delete_entity" => await HandleDeleteEntityAsync(request),

                "db_backup" => await HandleBackupAsync(request),

                "db_restore" => await HandleRestoreAsync(request),

                "db_open_data_folder" => await HandleOpenDataFolderAsync(request),

                "dialog_select_backup_file" => await HandleSelectBackupFileAsync(request),

                "dialog_select_backup_save_path" => await HandleSelectBackupSavePathAsync(request),

                "app_confirm_close" => InvokeOnUi(() =>
                {
                    _onConfirmClose();
                    return BridgeResponse.Ok(request.Id, new JsonObject { ["confirmed"] = true });
                }),

                "app_cancel_close" => InvokeOnUi(() =>
                {
                    _onCancelClose();
                    return BridgeResponse.Ok(request.Id, new JsonObject { ["cancelled"] = true });
                }),

                "app_get_autostart" => HandleGetAutoStart(request),

                "app_set_autostart" => HandleSetAutoStart(request),

                _ => BridgeResponse.Fail(request.Id, $"Unhandled command '{cmd}'."),
            };
        }
        catch (Exception ex)
        {
            return BridgeResponse.Fail(request.Id, ex.Message);
        }
    }

    private async Task<BridgeResponse> HandleGetTablePageAsync(BridgeRequest request)
    {
        var table = GetStringArg(request.Args, "table");
        if (string.IsNullOrWhiteSpace(table))
        {
            return BridgeResponse.Fail(request.Id, "Argument 'table' is required.");
        }

        var limit = GetIntArg(request.Args, "limit", 100);
        var offset = GetIntArg(request.Args, "offset", 0);

        var page = await Task.Run(() => _db.GetTablePage(table, limit, offset));
        return BridgeResponse.Ok(request.Id, page);
    }

    private async Task<BridgeResponse> HandleSaveAllDataAsync(BridgeRequest request)
    {
        if (request.Args == null ||
            !request.Args.TryGetPropertyValue("data", out var dataNode) ||
            dataNode is not JsonObject dataObj)
        {
            return BridgeResponse.Fail(request.Id, "Argument 'data' object is required.");
        }

        await Task.Run(() => _db.SaveAllData(dataObj));
        return BridgeResponse.Ok(request.Id, new JsonObject { ["saved"] = true });
    }

    private async Task<BridgeResponse> HandleSaveEntityAsync(BridgeRequest request)
    {
        var table = GetStringArg(request.Args, "table");
        if (string.IsNullOrWhiteSpace(table))
        {
            return BridgeResponse.Fail(request.Id, "Argument 'table' is required.");
        }

        if (request.Args == null ||
            !request.Args.TryGetPropertyValue("entity", out var entityNode) ||
            entityNode is not JsonObject entityObj)
        {
            return BridgeResponse.Fail(request.Id, "Argument 'entity' object is required.");
        }

        await Task.Run(() => _db.SaveEntity(table, entityObj));
        return BridgeResponse.Ok(request.Id, new JsonObject { ["saved"] = true });
    }

    private async Task<BridgeResponse> HandleDeleteEntityAsync(BridgeRequest request)
    {
        var table = GetStringArg(request.Args, "table");
        var id = GetStringArg(request.Args, "id");
        if (string.IsNullOrWhiteSpace(table) || string.IsNullOrWhiteSpace(id))
        {
            return BridgeResponse.Fail(request.Id, "Arguments 'table' and 'id' are required.");
        }

        var deleted = await Task.Run(() => _db.DeleteEntity(table, id));
        return BridgeResponse.Ok(request.Id, new JsonObject { ["deleted"] = deleted });
    }

    private async Task<BridgeResponse> HandleBackupAsync(BridgeRequest request)
    {
        var destinationPath = GetStringArg(request.Args, "destinationPath");
        string? validatedDestination = null;

        if (!string.IsNullOrWhiteSpace(destinationPath))
        {
            var fullPath = Path.GetFullPath(destinationPath.Trim());
            if (!BackupService.IsAllowedBackupExtension(fullPath))
            {
                return BridgeResponse.Fail(request.Id, "Backup file extension must be .db, .sqlite, .sqlite3, or .json.");
            }

            if (BackupService.IsLiveDatabaseOrSidecarPath(fullPath, _db.DatabasePath))
            {
                return BridgeResponse.Fail(request.Id, "Cannot overwrite the active database file.");
            }

            if (!ConsumeApprovedOrBackupsPath(_approvedSavePaths, fullPath))
            {
                return BridgeResponse.Fail(request.Id, "Backup destination path is not permitted. Please choose a location using the Save dialog.");
            }

            validatedDestination = fullPath;
        }

        var createdPath = await Task.Run(() => _backupService.CreateBackup(validatedDestination));

        return new BridgeResponse
        {
            Id = request.Id,
            Success = true,
            Path = createdPath,
            Data = new JsonObject { ["path"] = createdPath },
        };
    }

    private async Task<BridgeResponse> HandleRestoreAsync(BridgeRequest request)
    {
        var sourcePath = GetStringArg(request.Args, "sourcePath");
        if (string.IsNullOrWhiteSpace(sourcePath))
        {
            var pickResponse = await HandleSelectBackupFileAsync(request);
            if (!pickResponse.Success || string.IsNullOrWhiteSpace(pickResponse.Path))
            {
                return BridgeResponse.Fail(request.Id, pickResponse.Error ?? "Restore cancelled.");
            }
            sourcePath = pickResponse.Path;
        }

        var fullPath = Path.GetFullPath(sourcePath.Trim());
        if (!BackupService.IsAllowedBackupExtension(fullPath))
        {
            return BridgeResponse.Fail(request.Id, "Backup file extension must be .db, .sqlite, .sqlite3, or .json.");
        }

        if (BackupService.IsLiveDatabaseOrSidecarPath(fullPath, _db.DatabasePath))
        {
            return BridgeResponse.Fail(request.Id, "Cannot restore directly from the active database file.");
        }

        if (!ConsumeApprovedOrBackupsPath(_approvedReadPaths, fullPath))
        {
            return BridgeResponse.Fail(request.Id, "Restore source path is not permitted. Please choose a backup file using the Open dialog.");
        }

        await Task.Run(() => _backupService.RestoreBackup(fullPath));
        return BridgeResponse.Ok(request.Id, new JsonObject
        {
            ["restored"] = true,
            ["sourcePath"] = fullPath,
        }, fullPath);
    }

    private Task<BridgeResponse> HandleOpenDataFolderAsync(BridgeRequest request)
    {
        AppPaths.EnsureDirectoriesExist();
        Process.Start(new ProcessStartInfo
        {
            FileName = "explorer.exe",
            Arguments = $"\"{AppPaths.AppDataDirectory}\"",
            UseShellExecute = true,
        });
        return Task.FromResult(BridgeResponse.Ok(
            request.Id,
            new JsonObject { ["path"] = AppPaths.AppDataDirectory },
            AppPaths.AppDataDirectory));
    }

    private Task<BridgeResponse> HandleSelectBackupFileAsync(BridgeRequest request)
    {
        return InvokeOnUiAsync(() =>
        {
            AppPaths.EnsureDirectoriesExist();
            using var dialog = new OpenFileDialog
            {
                Title = "Select Database Backup",
                Filter = "Offline Backups (*.db;*.sqlite;*.sqlite3;*.json)|*.db;*.sqlite;*.sqlite3;*.json|SQLite Database (*.db)|*.db|JSON Backup (*.json)|*.json",
                InitialDirectory = Directory.Exists(AppPaths.BackupsDirectory)
                    ? AppPaths.BackupsDirectory
                    : AppPaths.AppDataDirectory,
                CheckFileExists = true,
                Multiselect = false,
            };

            if (dialog.ShowDialog(_uiThreadInvoker.FindForm()) != DialogResult.OK ||
                string.IsNullOrWhiteSpace(dialog.FileName))
            {
                return BridgeResponse.Fail(request.Id, "File selection cancelled.");
            }

            var fullPath = Path.GetFullPath(dialog.FileName);
            if (!BackupService.IsAllowedBackupExtension(fullPath))
            {
                return BridgeResponse.Fail(request.Id, "Selected file must be a .db, .sqlite, .sqlite3, or .json backup.");
            }

            if (BackupService.IsLiveDatabaseOrSidecarPath(fullPath, _db.DatabasePath))
            {
                return BridgeResponse.Fail(request.Id, "Cannot select the active database file as a restore source.");
            }

            lock (_approvedPathsLock)
            {
                _approvedReadPaths.Add(fullPath);
            }

            return new BridgeResponse
            {
                Id = request.Id,
                Success = true,
                Path = fullPath,
                Data = new JsonObject { ["path"] = fullPath },
            };
        });
    }

    private Task<BridgeResponse> HandleSelectBackupSavePathAsync(BridgeRequest request)
    {
        return InvokeOnUiAsync(() =>
        {
            AppPaths.EnsureDirectoriesExist();
            var rawSuggested = GetStringArg(request.Args, "suggestedName");
            var suggestedName = string.IsNullOrWhiteSpace(rawSuggested)
                ? $"app_backup_{DateTime.Now:yyyy-MM-dd}.db"
                : Path.GetFileName(rawSuggested.Trim());

            if (string.IsNullOrWhiteSpace(suggestedName) || !BackupService.IsAllowedBackupExtension(suggestedName))
            {
                suggestedName = $"app_backup_{DateTime.Now:yyyy-MM-dd}.db";
            }

            using var dialog = new SaveFileDialog
            {
                Title = "Save Database Backup",
                Filter = "SQLite Database (*.db)|*.db|JSON Backup (*.json)|*.json",
                FileName = suggestedName,
                DefaultExt = Path.GetExtension(suggestedName).TrimStart('.'),
                AddExtension = true,
                InitialDirectory = Directory.Exists(AppPaths.BackupsDirectory)
                    ? AppPaths.BackupsDirectory
                    : AppPaths.AppDataDirectory,
                OverwritePrompt = true,
            };

            if (dialog.ShowDialog(_uiThreadInvoker.FindForm()) != DialogResult.OK ||
                string.IsNullOrWhiteSpace(dialog.FileName))
            {
                return BridgeResponse.Fail(request.Id, "Save location cancelled.");
            }

            var fullPath = Path.GetFullPath(dialog.FileName);
            if (!BackupService.IsAllowedBackupExtension(fullPath))
            {
                return BridgeResponse.Fail(request.Id, "Backup file extension must be .db, .sqlite, .sqlite3, or .json.");
            }

            if (BackupService.IsLiveDatabaseOrSidecarPath(fullPath, _db.DatabasePath))
            {
                return BridgeResponse.Fail(request.Id, "Cannot overwrite the active database file.");
            }

            lock (_approvedPathsLock)
            {
                _approvedSavePaths.Add(fullPath);
            }

            return new BridgeResponse
            {
                Id = request.Id,
                Success = true,
                Path = fullPath,
                Data = new JsonObject { ["path"] = fullPath },
            };
        });
    }

    private static BridgeResponse HandleGetAutoStart(BridgeRequest request)
    {
        var (enabled, exePath) = AutoStartService.GetStatus();
        return BridgeResponse.Ok(request.Id, new JsonObject
        {
            ["enabled"] = enabled,
            ["executablePath"] = exePath,
        });
    }

    private static BridgeResponse HandleSetAutoStart(BridgeRequest request)
    {
        bool enable = true;
        if (request.Args != null &&
            request.Args.TryGetPropertyValue("enabled", out var enabledNode) &&
            enabledNode is JsonValue jv &&
            jv.TryGetValue<bool>(out var boolVal))
        {
            enable = boolVal;
        }

        var (enabled, exePath) = AutoStartService.SetEnabled(enable);
        return BridgeResponse.Ok(request.Id, new JsonObject
        {
            ["enabled"] = enabled,
            ["executablePath"] = exePath,
        });
    }

    private BridgeResponse InvokeOnUi(Func<BridgeResponse> action)
    {
        if (!_uiThreadInvoker.IsHandleCreated || !_uiThreadInvoker.InvokeRequired)
        {
            return action();
        }

        return (BridgeResponse)_uiThreadInvoker.Invoke(action);
    }

    private Task<BridgeResponse> InvokeOnUiAsync(Func<BridgeResponse> action)
    {
        if (!_uiThreadInvoker.IsHandleCreated || !_uiThreadInvoker.InvokeRequired)
        {
            return Task.FromResult(action());
        }

        var tcs = new TaskCompletionSource<BridgeResponse>();
        _uiThreadInvoker.BeginInvoke(() =>
        {
            try
            {
                tcs.SetResult(action());
            }
            catch (Exception ex)
            {
                tcs.SetException(ex);
            }
        });
        return tcs.Task;
    }

    private bool ConsumeApprovedOrBackupsPath(HashSet<string> approvedPaths, string fullPath)
    {
        lock (_approvedPathsLock)
        {
            if (approvedPaths.Remove(fullPath))
            {
                return true;
            }
        }

        return IsInsideBackupsDirectory(fullPath);
    }

    private static bool IsInsideBackupsDirectory(string fullPath)
    {
        var backupsRoot = Path.GetFullPath(AppPaths.BackupsDirectory)
            .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
            + Path.DirectorySeparatorChar;
        return fullPath.StartsWith(backupsRoot, StringComparison.OrdinalIgnoreCase);
    }

    private static string? GetStringArg(JsonObject? args, string propertyName)
    {
        if (args == null) return null;
        if (!args.TryGetPropertyValue(propertyName, out var node) || node == null) return null;
        if (node is JsonValue jv && jv.TryGetValue<string>(out var s)) return s;
        return node.ToString();
    }

    private static int GetIntArg(JsonObject? args, string propertyName, int defaultValue)
    {
        if (args == null) return defaultValue;
        if (!args.TryGetPropertyValue(propertyName, out var node) || node == null) return defaultValue;
        if (node is JsonValue jv)
        {
            if (jv.TryGetValue<int>(out var i)) return i;
            if (jv.TryGetValue<long>(out var l)) return (int)Math.Clamp(l, int.MinValue, int.MaxValue);
            if (jv.TryGetValue<double>(out var d) && double.IsFinite(d)) return (int)Math.Clamp(Math.Truncate(d), int.MinValue, int.MaxValue);
            if (jv.TryGetValue<string>(out var s) && int.TryParse(s, out var parsed)) return parsed;
        }
        return int.TryParse(node.ToString(), out var fallback) ? fallback : defaultValue;
    }
}
