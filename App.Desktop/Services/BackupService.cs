using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using App.Desktop.Database;
using Microsoft.Data.Sqlite;

namespace App.Desktop.Services;

/// <summary>
/// Provides crash-safe online SQLite backup, strict backup validation,
/// automatic pre-restore safety snapshots, and atomic database restoration.
/// </summary>
public sealed class BackupService
{
    private static readonly byte[] SqliteHeaderMagic = Encoding.ASCII.GetBytes("SQLite format 3\0");
    private readonly SqliteDatabaseService _db;

    public BackupService(SqliteDatabaseService db)
    {
        _db = db;
    }

    public string CreateBackup(string? destinationPath = null)
    {
        AppPaths.EnsureDirectoriesExist();

        string targetPath;
        if (string.IsNullOrWhiteSpace(destinationPath))
        {
            targetPath = Path.Combine(
                AppPaths.BackupsDirectory,
                $"app_backup_{DateTime.Now:yyyyMMdd_HHmmss}.db"
            );
        }
        else
        {
            targetPath = Path.GetFullPath(destinationPath.Trim());
        }

        var parentDir = Path.GetDirectoryName(targetPath);
        if (!string.IsNullOrWhiteSpace(parentDir))
        {
            Directory.CreateDirectory(parentDir);
        }

        if (string.Equals(Path.GetExtension(targetPath), ".json", StringComparison.OrdinalIgnoreCase))
        {
            var data = _db.GetAllData();
            data["_backupMeta"] = new JsonObject
            {
                ["app"] = "Block Manufacturing Desktop",
                ["version"] = "4.00",
                ["exportedAt"] = DateTime.UtcNow.ToString("O"),
            };
            File.WriteAllText(
                targetPath,
                data.ToJsonString(new JsonSerializerOptions { WriteIndented = true }),
                Encoding.UTF8
            );
            return targetPath;
        }

        if (File.Exists(targetPath))
        {
            File.Delete(targetPath);
        }

        using (var sourceConn = _db.CreateConnection(readOnly: false))
        {
            using (var ckpt = sourceConn.CreateCommand())
            {
                ckpt.CommandText = "PRAGMA wal_checkpoint(TRUNCATE);";
                ckpt.ExecuteNonQuery();
            }

            using var destConn = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = targetPath,
                Mode = SqliteOpenMode.ReadWriteCreate,
                Pooling = false,
            }.ToString());
            destConn.Open();

            sourceConn.BackupDatabase(destConn);
        }

        SqliteConnection.ClearAllPools();
        return targetPath;
    }

    public void RestoreBackup(string sourcePath)
    {
        if (string.IsNullOrWhiteSpace(sourcePath))
            throw new ArgumentException("Backup source path is required.");

        var fullSource = Path.GetFullPath(sourcePath.Trim());
        if (!File.Exists(fullSource))
            throw new FileNotFoundException("Selected backup file was not found.", fullSource);

        var ext = Path.GetExtension(fullSource).ToLowerInvariant();
        if (ext == ".json")
        {
            RestoreFromJsonBackup(fullSource);
            return;
        }

        ValidateSqliteBackupFile(fullSource);

        string? safetyBackupPath = null;
        if (File.Exists(_db.DatabasePath) && new FileInfo(_db.DatabasePath).Length > 0)
        {
            safetyBackupPath = Path.Combine(
                AppPaths.BackupsDirectory,
                $"pre_restore_{DateTime.Now:yyyyMMdd_HHmmss}.db"
            );
            CreateBackup(safetyBackupPath);
        }

        SqliteConnection.ClearAllPools();

        try
        {
            using (var backupConn = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = fullSource,
                Mode = SqliteOpenMode.ReadOnly,
                Pooling = false,
            }.ToString()))
            {
                backupConn.Open();

                using var liveConn = new SqliteConnection(new SqliteConnectionStringBuilder
                {
                    DataSource = _db.DatabasePath,
                    Mode = SqliteOpenMode.ReadWriteCreate,
                    Pooling = false,
                }.ToString());
                liveConn.Open();

                backupConn.BackupDatabase(liveConn);
            }

            SqliteConnection.ClearAllPools();
            _db.ReinitializeAfterRestore();
        }
        catch
        {
            if (!string.IsNullOrWhiteSpace(safetyBackupPath) && File.Exists(safetyBackupPath))
            {
                try
                {
                    SqliteConnection.ClearAllPools();
                    File.Copy(safetyBackupPath, _db.DatabasePath, overwrite: true);
                    _db.ReinitializeAfterRestore();
                }
                catch
                {
                    // Preserve safety backup file for manual recovery
                }
            }
            throw;
        }
    }

    private void RestoreFromJsonBackup(string jsonPath)
    {
        var raw = File.ReadAllText(jsonPath, Encoding.UTF8);
        if (JsonNode.Parse(raw) is not JsonObject obj)
            throw new InvalidDataException("Invalid JSON backup format.");

        bool hasKnownKey =
            obj.ContainsKey("company") ||
            obj.ContainsKey("machines") ||
            obj.ContainsKey("hcbTypes") ||
            obj.ContainsKey("customers") ||
            obj.ContainsKey("orders") ||
            obj.ContainsKey("productions") ||
            obj.ContainsKey("sales");

        if (!hasKnownKey)
            throw new InvalidDataException("JSON file does not contain recognized manufacturing data.");

        if (File.Exists(_db.DatabasePath) && new FileInfo(_db.DatabasePath).Length > 0)
        {
            var safetyBackupPath = Path.Combine(
                AppPaths.BackupsDirectory,
                $"pre_restore_{DateTime.Now:yyyyMMdd_HHmmss}.db"
            );
            CreateBackup(safetyBackupPath);
        }

        _db.SaveAllData(obj);
    }

    public static void ValidateSqliteBackupFile(string filePath)
    {
        var info = new FileInfo(filePath);
        if (!info.Exists || info.Length < 100)
            throw new InvalidDataException("Backup file is missing or too small to be a valid SQLite database.");

        var header = new byte[16];
        using (var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        {
            int read = fs.Read(header, 0, header.Length);
            if (read < SqliteHeaderMagic.Length)
                throw new InvalidDataException("Invalid SQLite database header.");
        }

        for (int i = 0; i < SqliteHeaderMagic.Length; i++)
        {
            if (header[i] != SqliteHeaderMagic[i])
                throw new InvalidDataException("Selected file is not a valid SQLite 3 database.");
        }

        using var conn = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = filePath,
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
        }.ToString());
        conn.Open();

        using (var integrityCmd = conn.CreateCommand())
        {
            integrityCmd.CommandText = "PRAGMA integrity_check;";
            var checkResult = integrityCmd.ExecuteScalar()?.ToString();
            if (!string.Equals(checkResult, "ok", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException($"Backup integrity check failed: {checkResult}");
            }
        }

        var tables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var tablesCmd = conn.CreateCommand())
        {
            tablesCmd.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table';";
            using var reader = tablesCmd.ExecuteReader();
            while (reader.Read())
            {
                tables.Add(reader.GetString(0));
            }
        }

        bool hasDomainTable =
            tables.Contains("company_settings") ||
            tables.Contains("machines") ||
            tables.Contains("hcb_types") ||
            tables.Contains("customers") ||
            tables.Contains("sales") ||
            tables.Contains("orders") ||
            tables.Contains("productions");

        if (!hasDomainTable)
        {
            throw new InvalidDataException("Selected SQLite file does not contain recognized manufacturing tables.");
        }
    }
}
