using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.Json.Nodes;
using App.Desktop.Database;
using Microsoft.Data.Sqlite;

namespace App.Desktop.Services;

/// <summary>
/// Detects legacy Electron or Tauri SQLite databases in Windows AppData
/// and imports their existing records without deleting or altering the originals.
/// Only runs when the active database is completely empty.
/// </summary>
public static class LegacyMigrationService
{
    private static readonly string[] LegacyFolderCandidates =
    {
        "Block Manufacturing",
        "BlockManufacturing",
        "App.Desktop",
        "HCB Manufacturing",
        "hcb-manufacturing",
        "Workspace",
    };

    private static readonly string[] LegacyDbFileNames =
    {
        "app.db",
        "factory.db",
        "database.db",
        "data.db",
        "main.db",
        "hcb.db",
        "app.sqlite",
        "app.sqlite3",
    };

    public static string? TryMigrateIntoDatabase(SqliteDatabaseService targetDb)
    {
        try
        {
            var candidatePath = FindBestLegacySqliteFile(targetDb.DatabasePath);
            if (string.IsNullOrWhiteSpace(candidatePath))
            {
                return null;
            }

            BackupService.ValidateSqliteBackupFile(candidatePath);

            AppPaths.EnsureDirectoriesExist();
            var safetyCopy = Path.Combine(
                AppPaths.BackupsDirectory,
                $"legacy_migrated_{DateTime.Now:yyyyMMdd_HHmmss}.db"
            );
            File.Copy(candidatePath, safetyCopy, overwrite: true);

            var payload = ExtractAllTablesFromLegacyDb(candidatePath);
            if (payload.Count == 0)
            {
                return null;
            }

            targetDb.SaveAllData(payload);
            return candidatePath;
        }
        catch
        {
            return null;
        }
    }

    private static string? FindBestLegacySqliteFile(string currentDatabasePath)
    {
        var fullCurrent = Path.GetFullPath(currentDatabasePath);
        var roots = new[]
        {
            AppPaths.LocalAppDataRoot,
            AppPaths.RoamingAppDataRoot,
        };

        var matches = new List<(string Path, long Size, DateTime LastWrite)>();

        foreach (var root in roots)
        {
            if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) continue;

            foreach (var folderName in LegacyFolderCandidates)
            {
                var baseFolder = Path.Combine(root, folderName);
                if (!Directory.Exists(baseFolder)) continue;

                var searchDirs = new[]
                {
                    baseFolder,
                    Path.Combine(baseFolder, "db"),
                    Path.Combine(baseFolder, "data"),
                    Path.Combine(baseFolder, "database"),
                    Path.Combine(baseFolder, "databases"),
                };

                foreach (var dir in searchDirs)
                {
                    if (!Directory.Exists(dir)) continue;

                    foreach (var fileName in LegacyDbFileNames)
                    {
                        var filePath = Path.Combine(dir, fileName);
                        if (!File.Exists(filePath)) continue;
                        if (string.Equals(Path.GetFullPath(filePath), fullCurrent, StringComparison.OrdinalIgnoreCase))
                            continue;

                        var fi = new FileInfo(filePath);
                        if (fi.Length >= 4096)
                        {
                            matches.Add((fi.FullName, fi.Length, fi.LastWriteTimeUtc));
                        }
                    }
                }
            }
        }

        if (matches.Count == 0) return null;

        matches.Sort((a, b) =>
        {
            int timeCmp = b.LastWrite.CompareTo(a.LastWrite);
            return timeCmp != 0 ? timeCmp : b.Size.CompareTo(a.Size);
        });

        return matches[0].Path;
    }

    private static JsonObject ExtractAllTablesFromLegacyDb(string legacyDbPath)
    {
        var payload = new JsonObject();

        using var conn = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = legacyDbPath,
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
        }.ToString());
        conn.Open();

        var existingTables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table';";
            using var reader = cmd.ExecuteReader();
            while (reader.Read())
            {
                existingTables.Add(reader.GetString(0));
            }
        }

        if (existingTables.Contains("company_settings"))
        {
            var rows = ReadLegacyTable(conn, "company_settings");
            if (rows.Count > 0 && rows[0] is JsonObject companyObj)
            {
                payload["company"] = companyObj.DeepClone();
            }
        }

        var tableMap = new (string SqlTable, string BundleKey)[]
        {
            ("machines", "machines"),
            ("hcb_types", "hcbTypes"),
            ("customers", "customers"),
            ("orders", "orders"),
            ("productions", "productions"),
            ("sales", "sales"),
            ("payments", "payments"),
            ("material_purchases", "materialPurchases"),
            ("pumice_purchases", "pumicePurchases"),
            ("supplier_payments", "supplierPayments"),
            ("cement_transactions", "cementTransactions"),
            ("cement_other_uses", "cementOtherUses"),
            ("hcb_transactions", "hcbTransactions"),
            ("expenses", "expenses"),
            ("labour_rates", "labourRates"),
            ("labour_payments", "labourPayments"),
            ("vat_purchases", "vatPurchases"),
            ("payroll_taxes", "payrollTaxes"),
            ("tax_settlements", "taxSettlements"),
            ("manual_vat_sales", "manualVatSales"),
            ("audit_logs", "auditLogs"),
            ("internal_transfers", "internalTransfers"),
            ("pumice_transactions", "pumiceTransactions"),
            ("proforma_invoices", "proformaInvoices"),
            ("official_letters", "officialLetters"),
            ("supply_agreements", "supplyAgreements"),
        };

        foreach (var (sqlTable, bundleKey) in tableMap)
        {
            if (existingTables.Contains(sqlTable))
            {
                payload[bundleKey] = ReadLegacyTable(conn, sqlTable);
            }
        }

        return payload;
    }

    private static JsonArray ReadLegacyTable(SqliteConnection conn, string tableName)
    {
        var arr = new JsonArray();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = $"SELECT * FROM [{tableName}];";
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            var obj = new JsonObject();
            bool usedRaw = false;

            for (int i = 0; i < reader.FieldCount; i++)
            {
                if (string.Equals(reader.GetName(i), "raw_json", StringComparison.OrdinalIgnoreCase) &&
                    !reader.IsDBNull(i))
                {
                    var raw = reader.GetString(i);
                    if (!string.IsNullOrWhiteSpace(raw) && raw.Trim() != "{}")
                    {
                        try
                        {
                            if (JsonNode.Parse(raw) is JsonObject parsed)
                            {
                                arr.Add(parsed);
                                usedRaw = true;
                                break;
                            }
                        }
                        catch
                        {
                            // Fall back to column read
                        }
                    }
                }
            }

            if (usedRaw) continue;

            for (int i = 0; i < reader.FieldCount; i++)
            {
                var col = reader.GetName(i);
                if (string.Equals(col, "raw_json", StringComparison.OrdinalIgnoreCase) ||
                    reader.IsDBNull(i))
                {
                    continue;
                }

                var val = reader.GetValue(i);
                if (col.EndsWith("_json", StringComparison.OrdinalIgnoreCase))
                {
                    var prop = col[..^5];
                    try
                    {
                        obj[prop] = JsonNode.Parse(val.ToString() ?? "[]");
                    }
                    catch
                    {
                        obj[prop] = val.ToString();
                    }
                }
                else if (col is "with_vat" or "has_tax_attachment" or "with_wht" or "site_delivery" or "unloaded_by_labour" or "is_blank")
                {
                    obj[col] = Convert.ToInt64(val, CultureInfo.InvariantCulture) != 0;
                }
                else if (val is long l)
                {
                    obj[col] = l;
                }
                else if (val is double d)
                {
                    obj[col] = d;
                }
                else
                {
                    obj[col] = val.ToString();
                }
            }

            arr.Add(obj);
        }
        return arr;
    }
}
