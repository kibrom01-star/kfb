using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.Json.Nodes;
using App.Desktop.Services;
using Microsoft.Data.Sqlite;

namespace App.Desktop.Database;

/// <summary>
/// Thread-safe, transaction-protected SQLite persistence service.
/// Uses parameterized queries exclusively and preserves both typed relational columns
/// and full raw_json fidelity for zero-loss record roundtrips.
/// </summary>
public sealed class SqliteDatabaseService
{
    private readonly object _dbLock = new();
    private readonly string _databasePath;
    private string? _legacyMigratedFrom;

    public string DatabasePath => _databasePath;
    public string? LegacyMigratedFrom => _legacyMigratedFrom;

    public SqliteDatabaseService(string? databasePath = null)
    {
        _databasePath = databasePath ?? AppPaths.DatabasePath;
    }

    public SqliteConnection CreateConnection(bool readOnly = false)
    {
        var builder = new SqliteConnectionStringBuilder
        {
            DataSource = _databasePath,
            Mode = readOnly ? SqliteOpenMode.ReadOnly : SqliteOpenMode.ReadWriteCreate,
            Pooling = true,
            DefaultTimeout = 10,
        };
        var conn = new SqliteConnection(builder.ToString());
        conn.Open();

        using (var pragma = conn.CreateCommand())
        {
            pragma.CommandText = readOnly
                ? @"
                PRAGMA cache_size = -8000;
                PRAGMA temp_store = FILE;
                PRAGMA mmap_size = 0;"
                : @"
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = NORMAL;
                PRAGMA foreign_keys = ON;
                PRAGMA busy_timeout = 5000;
                PRAGMA cache_size = -8000;
                PRAGMA temp_store = FILE;
                PRAGMA mmap_size = 0;";
            pragma.ExecuteNonQuery();
        }

        return conn;
    }

    public void InitializeAndMigrate()
    {
        lock (_dbLock)
        {
            var dir = Path.GetDirectoryName(_databasePath);
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }

            using var conn = CreateConnection();
            DatabaseSchema.ApplySchemaAndMigrations(conn);

            if (!HasFactoryDataUnsafe(conn))
            {
                var migratedSource = LegacyMigrationService.TryMigrateIntoDatabase(this);
                if (!string.IsNullOrWhiteSpace(migratedSource))
                {
                    _legacyMigratedFrom = migratedSource;
                }
            }
        }
    }

    public void ReinitializeAfterRestore()
    {
        lock (_dbLock)
        {
            SqliteConnection.ClearAllPools();
            using var conn = CreateConnection();
            DatabaseSchema.ApplySchemaAndMigrations(conn);
        }
    }

    public void ExecuteExclusive(Action action)
    {
        lock (_dbLock)
        {
            action();
        }
    }

    public T ExecuteExclusive<T>(Func<T> action)
    {
        lock (_dbLock)
        {
            return action();
        }
    }

    public JsonObject GetDbInfo()
    {
        lock (_dbLock)
        {
            long sizeBytes = 0;
            if (File.Exists(_databasePath))
            {
                sizeBytes += new FileInfo(_databasePath).Length;
            }
            var walPath = _databasePath + "-wal";
            if (File.Exists(walPath))
            {
                sizeBytes += new FileInfo(walPath).Length;
            }

            int tableCount = 21;
            try
            {
                using var conn = CreateConnection(readOnly: true);
                using var cmd = conn.CreateCommand();
                cmd.CommandText = @"
                    SELECT COUNT(*)
                    FROM sqlite_master
                    WHERE type = 'table'
                      AND name NOT LIKE 'sqlite_%'
                      AND name != 'schema_migrations';";
                var scalar = cmd.ExecuteScalar();
                if (scalar != null && scalar != DBNull.Value)
                {
                    tableCount = Convert.ToInt32(scalar, CultureInfo.InvariantCulture);
                }
            }
            catch
            {
                tableCount = 21;
            }

            var info = new JsonObject
            {
                ["path"] = _databasePath,
                ["sizeBytes"] = sizeBytes,
                ["sizeFormatted"] = FormatBytes(sizeBytes),
                ["tableCount"] = tableCount,
                ["coreTableCount"] = DatabaseSchema.CoreTableNames.Count,
                ["engine"] = "SQLite 3 (Microsoft.Data.Sqlite)",
                ["backupsDirectory"] = AppPaths.BackupsDirectory,
            };

            if (!string.IsNullOrWhiteSpace(_legacyMigratedFrom))
            {
                info["legacyMigratedFrom"] = _legacyMigratedFrom;
            }

            return info;
        }
    }

    public JsonObject GetAllData()
    {
        lock (_dbLock)
        {
            using var conn = CreateConnection(readOnly: true);
            using var tx = conn.BeginTransaction();

            var result = new JsonObject();

            var companyNode = ReadSingletonCompany(conn, tx);
            if (companyNode != null)
            {
                result["company"] = companyNode;
            }

            var collectionMappings = new (string SqlTable, string BundleKey)[]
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

            foreach (var (sqlTable, bundleKey) in collectionMappings)
            {
                result[bundleKey] = ReadTableAsJsonArray(conn, tx, sqlTable);
            }

            using (var kvCmd = conn.CreateCommand())
            {
                kvCmd.Transaction = tx;
                kvCmd.CommandText = "SELECT key, value FROM kv_store;";
                using var reader = kvCmd.ExecuteReader();
                while (reader.Read())
                {
                    var key = reader.GetString(0);
                    var rawVal = reader.IsDBNull(1) ? "" : reader.GetString(1);
                    if (string.IsNullOrWhiteSpace(key)) continue;

                    try
                    {
                        var parsed = JsonNode.Parse(rawVal);
                        result[key] = parsed;
                    }
                    catch
                    {
                        result[key] = rawVal;
                    }
                }
            }

            tx.Commit();
            return result;
        }
    }

    public void SaveAllData(JsonObject data)
    {
        if (data == null) throw new ArgumentNullException(nameof(data));

        lock (_dbLock)
        {
            using var conn = CreateConnection();
            using var tx = conn.BeginTransaction();

            if (data.TryGetPropertyValue("company", out var companyNode) && companyNode is JsonObject companyObj)
            {
                UpsertCompany(conn, tx, companyObj);
            }

            if (data.TryGetPropertyValue("hcbValuationRates", out var valRatesNode) && valRatesNode != null)
            {
                UpsertKv(conn, tx, "hcbValuationRates", valRatesNode.ToJsonString());
            }

            var collectionMappings = new (string BundleKey, string SqlTable)[]
            {
                ("machines", "machines"),
                ("hcbTypes", "hcb_types"),
                ("customers", "customers"),
                ("orders", "orders"),
                ("productions", "productions"),
                ("sales", "sales"),
                ("payments", "payments"),
                ("materialPurchases", "material_purchases"),
                ("pumicePurchases", "pumice_purchases"),
                ("supplierPayments", "supplier_payments"),
                ("cementTransactions", "cement_transactions"),
                ("cementOtherUses", "cement_other_uses"),
                ("hcbTransactions", "hcb_transactions"),
                ("expenses", "expenses"),
                ("labourRates", "labour_rates"),
                ("labourPayments", "labour_payments"),
                ("vatPurchases", "vat_purchases"),
                ("payrollTaxes", "payroll_taxes"),
                ("taxSettlements", "tax_settlements"),
                ("manualVatSales", "manual_vat_sales"),
                ("auditLogs", "audit_logs"),
                ("internalTransfers", "internal_transfers"),
                ("pumiceTransactions", "pumice_transactions"),
                ("proformaInvoices", "proforma_invoices"),
                ("officialLetters", "official_letters"),
                ("supplyAgreements", "supply_agreements"),
            };

            foreach (var (bundleKey, sqlTable) in collectionMappings)
            {
                if (data.TryGetPropertyValue(bundleKey, out var node) && node is JsonArray array)
                {
                    SyncTableCollection(conn, tx, sqlTable, array);
                }
            }

            tx.Commit();
        }
    }

    public void SaveEntity(string tableAlias, JsonObject entity)
    {
        if (string.IsNullOrWhiteSpace(tableAlias))
            throw new ArgumentException("Table name is required.");
        if (entity == null)
            throw new ArgumentNullException(nameof(entity));

        if (!DatabaseSchema.AllowedTables.TryGetValue(tableAlias.Trim(), out var descriptor))
            throw new ArgumentException($"Table '{tableAlias}' is not permitted.");

        lock (_dbLock)
        {
            using var conn = CreateConnection();
            using var tx = conn.BeginTransaction();

            if (descriptor.IsSingleton)
            {
                UpsertCompany(conn, tx, entity);
            }
            else if (descriptor.IsKeyValue)
            {
                var key = GetStr(entity, "key");
                if (string.IsNullOrWhiteSpace(key))
                    throw new ArgumentException("kv_store entity requires a non-empty 'key'.");

                var valueNode = entity["value"];
                var valueStr = valueNode is JsonValue jv && jv.TryGetValue<string>(out var s)
                    ? s
                    : (valueNode?.ToJsonString() ?? "");
                UpsertKv(conn, tx, key, valueStr);
            }
            else
            {
                UpsertEntityRow(conn, tx, descriptor.SqlTable, entity);
            }

            tx.Commit();
        }
    }

    public bool DeleteEntity(string tableAlias, string id)
    {
        if (string.IsNullOrWhiteSpace(tableAlias))
            throw new ArgumentException("Table name is required.");
        if (string.IsNullOrWhiteSpace(id))
            throw new ArgumentException("Entity id is required.");

        if (!DatabaseSchema.AllowedTables.TryGetValue(tableAlias.Trim(), out var descriptor))
            throw new ArgumentException($"Table '{tableAlias}' is not permitted.");

        lock (_dbLock)
        {
            using var conn = CreateConnection();
            using var tx = conn.BeginTransaction();
            using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;

            if (descriptor.IsKeyValue)
            {
                cmd.CommandText = "DELETE FROM [kv_store] WHERE key = @id;";
            }
            else
            {
                cmd.CommandText = $"DELETE FROM [{descriptor.SqlTable}] WHERE id = @id;";
            }

            cmd.Parameters.AddWithValue("@id", id);
            var affected = cmd.ExecuteNonQuery();
            tx.Commit();
            return affected > 0;
        }
    }

    public JsonObject GetTablePage(string tableAlias, int limit = 100, int offset = 0)
    {
        if (string.IsNullOrWhiteSpace(tableAlias))
            throw new ArgumentException("Table name is required.");

        if (!DatabaseSchema.AllowedTables.TryGetValue(tableAlias.Trim(), out var descriptor))
            throw new ArgumentException($"Table '{tableAlias}' is not permitted.");

        var safeLimit = Math.Clamp(limit, 1, 500);
        var safeOffset = Math.Max(0, offset);

        lock (_dbLock)
        {
            using var conn = CreateConnection(readOnly: true);
            using var tx = conn.BeginTransaction();

            long total;
            using (var countCmd = conn.CreateCommand())
            {
                countCmd.Transaction = tx;
                countCmd.CommandText = descriptor.IsKeyValue
                    ? "SELECT COUNT(*) FROM [kv_store];"
                    : $"SELECT COUNT(*) FROM [{descriptor.SqlTable}];";
                total = Convert.ToInt64(countCmd.ExecuteScalar() ?? 0, CultureInfo.InvariantCulture);
            }

            var rows = new JsonArray();
            using (var cmd = conn.CreateCommand())
            {
                cmd.Transaction = tx;
                if (descriptor.IsKeyValue)
                {
                    cmd.CommandText = "SELECT key, value FROM [kv_store] ORDER BY rowid DESC LIMIT @limit OFFSET @offset;";
                    cmd.Parameters.AddWithValue("@limit", safeLimit);
                    cmd.Parameters.AddWithValue("@offset", safeOffset);
                    using var reader = cmd.ExecuteReader();
                    while (reader.Read())
                    {
                        var key = reader.GetString(0);
                        var rawVal = reader.IsDBNull(1) ? "" : reader.GetString(1);
                        JsonNode? parsedVal;
                        try
                        {
                            parsedVal = JsonNode.Parse(rawVal);
                        }
                        catch
                        {
                            parsedVal = rawVal;
                        }
                        rows.Add(new JsonObject
                        {
                            ["key"] = key,
                            ["value"] = parsedVal,
                        });
                    }
                }
                else
                {
                    cmd.CommandText = $"SELECT * FROM [{descriptor.SqlTable}] ORDER BY rowid DESC LIMIT @limit OFFSET @offset;";
                    cmd.Parameters.AddWithValue("@limit", safeLimit);
                    cmd.Parameters.AddWithValue("@offset", safeOffset);
                    using var reader = cmd.ExecuteReader();
                    while (reader.Read())
                    {
                        var obj = ReadRowAsJsonObject(reader);
                        if (obj != null)
                        {
                            rows.Add(obj);
                        }
                    }
                }
            }

            return new JsonObject
            {
                ["table"] = descriptor.SqlTable,
                ["rows"] = rows,
                ["total"] = total,
                ["limit"] = safeLimit,
                ["offset"] = safeOffset,
            };
        }
    }

    private static bool HasFactoryDataUnsafe(SqliteConnection conn)
    {
        var tablesToCheck = new[]
        {
            "customers",
            "orders",
            "productions",
            "sales",
            "material_purchases",
            "pumice_purchases",
            "expenses",
            "company_settings",
        };

        foreach (var table in tablesToCheck)
        {
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $"SELECT COUNT(*) FROM [{table}];";
            var count = Convert.ToInt64(cmd.ExecuteScalar() ?? 0, CultureInfo.InvariantCulture);
            if (table == "company_settings")
            {
                if (count > 0)
                {
                    using var nameCmd = conn.CreateCommand();
                    nameCmd.CommandText = "SELECT company_name FROM company_settings WHERE id = 'default' LIMIT 1;";
                    var compName = nameCmd.ExecuteScalar()?.ToString();
                    if (!string.IsNullOrWhiteSpace(compName)) return true;
                }
            }
            else if (count > 0)
            {
                return true;
            }
        }
        return false;
    }

    private static JsonObject? ReadSingletonCompany(SqliteConnection conn, SqliteTransaction tx)
    {
        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT * FROM company_settings ORDER BY CASE WHEN id = 'default' THEN 0 ELSE 1 END LIMIT 1;";
        using var reader = cmd.ExecuteReader();
        if (!reader.Read()) return null;

        return ReadRowAsJsonObject(reader);
    }

    private static JsonArray ReadTableAsJsonArray(SqliteConnection conn, SqliteTransaction tx, string sqlTable)
    {
        var arr = new JsonArray();
        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"SELECT * FROM [{sqlTable}];";
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            var obj = ReadRowAsJsonObject(reader);
            if (obj != null)
            {
                arr.Add(obj);
            }
        }
        return arr;
    }

    private static JsonObject? ReadRowAsJsonObject(SqliteDataReader reader)
    {
        int rawIdx = -1;
        for (int i = 0; i < reader.FieldCount; i++)
        {
            if (string.Equals(reader.GetName(i), "raw_json", StringComparison.OrdinalIgnoreCase))
            {
                rawIdx = i;
                break;
            }
        }

        if (rawIdx >= 0 && !reader.IsDBNull(rawIdx))
        {
            var rawJson = reader.GetString(rawIdx);
            if (!string.IsNullOrWhiteSpace(rawJson) && rawJson.Trim() != "{}")
            {
                try
                {
                    if (JsonNode.Parse(rawJson) is JsonObject parsed)
                    {
                        return parsed;
                    }
                }
                catch
                {
                    // Fallback to column reconstruction below
                }
            }
        }

        var obj = new JsonObject();
        for (int i = 0; i < reader.FieldCount; i++)
        {
            var colName = reader.GetName(i);
            if (string.Equals(colName, "raw_json", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(colName, "updated_at", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (reader.IsDBNull(i)) continue;

            var val = reader.GetValue(i);
            if (colName.EndsWith("_json", StringComparison.OrdinalIgnoreCase))
            {
                var targetProp = colName[..^5];
                var jsonText = val.ToString() ?? "";
                if (!string.IsNullOrWhiteSpace(jsonText))
                {
                    try
                    {
                        obj[targetProp] = JsonNode.Parse(jsonText);
                    }
                    catch
                    {
                        obj[targetProp] = jsonText;
                    }
                }
                continue;
            }

            if (colName is "with_vat" or "has_tax_attachment" or "with_wht" or "site_delivery" or "unloaded_by_labour" or "is_blank")
            {
                obj[colName] = Convert.ToInt64(val, CultureInfo.InvariantCulture) != 0;
                continue;
            }

            switch (val)
            {
                case long l:
                    obj[colName] = l;
                    break;
                case int iv:
                    obj[colName] = iv;
                    break;
                case double d:
                    obj[colName] = d;
                    break;
                default:
                    obj[colName] = val.ToString();
                    break;
            }
        }

        return obj;
    }

    private static void SyncTableCollection(SqliteConnection conn, SqliteTransaction tx, string sqlTable, JsonArray rows)
    {
        var keepIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in rows)
        {
            if (node is not JsonObject obj) continue;
            var id = EnsureId(obj);
            keepIds.Add(id);
            UpsertEntityRow(conn, tx, sqlTable, obj);
        }

        if (keepIds.Count == 0)
        {
            using var clearCmd = conn.CreateCommand();
            clearCmd.Transaction = tx;
            clearCmd.CommandText = $"DELETE FROM [{sqlTable}];";
            clearCmd.ExecuteNonQuery();
            return;
        }

        var existingIds = new List<string>();
        using (var selectCmd = conn.CreateCommand())
        {
            selectCmd.Transaction = tx;
            selectCmd.CommandText = $"SELECT id FROM [{sqlTable}];";
            using var reader = selectCmd.ExecuteReader();
            while (reader.Read())
            {
                if (!reader.IsDBNull(0))
                {
                    existingIds.Add(reader.GetString(0));
                }
            }
        }

        foreach (var oldId in existingIds)
        {
            if (!keepIds.Contains(oldId))
            {
                using var delCmd = conn.CreateCommand();
                delCmd.Transaction = tx;
                delCmd.CommandText = $"DELETE FROM [{sqlTable}] WHERE id = @id;";
                delCmd.Parameters.AddWithValue("@id", oldId);
                delCmd.ExecuteNonQuery();
            }
        }
    }

    private static void UpsertKv(SqliteConnection conn, SqliteTransaction tx, string key, string value)
    {
        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = @"
            INSERT INTO kv_store (key, value, updated_at)
            VALUES (@key, @value, @updated_at)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at;";
        cmd.Parameters.AddWithValue("@key", key);
        cmd.Parameters.AddWithValue("@value", value);
        cmd.Parameters.AddWithValue("@updated_at", DateTime.UtcNow.ToString("O"));
        cmd.ExecuteNonQuery();
    }

    private static void UpsertCompany(SqliteConnection conn, SqliteTransaction tx, JsonObject c)
    {
        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = @"
            INSERT INTO company_settings (
                id, app_name, subtitle, company_name, company_name_am, tin, phone, email, address,
                subcity, woreda, house_no, city, country, currency, date_format,
                cement_low_threshold, cement_critical_threshold, pumice_low_threshold,
                cash_opening_balance, owner_security_pin, bank_account,
                bank_accounts_json, hidden_bank_statement_ids_json, raw_json, updated_at
            ) VALUES (
                'default', @app_name, @subtitle, @company_name, @company_name_am, @tin, @phone, @email, @address,
                @subcity, @woreda, @house_no, @city, @country, @currency, @date_format,
                @cement_low_threshold, @cement_critical_threshold, @pumice_low_threshold,
                @cash_opening_balance, @owner_security_pin, @bank_account,
                @bank_accounts_json, @hidden_ids_json, @raw_json, @updated_at
            )
            ON CONFLICT(id) DO UPDATE SET
                app_name = excluded.app_name,
                subtitle = excluded.subtitle,
                company_name = excluded.company_name,
                company_name_am = excluded.company_name_am,
                tin = excluded.tin,
                phone = excluded.phone,
                email = excluded.email,
                address = excluded.address,
                subcity = excluded.subcity,
                woreda = excluded.woreda,
                house_no = excluded.house_no,
                city = excluded.city,
                country = excluded.country,
                currency = excluded.currency,
                date_format = excluded.date_format,
                cement_low_threshold = excluded.cement_low_threshold,
                cement_critical_threshold = excluded.cement_critical_threshold,
                pumice_low_threshold = excluded.pumice_low_threshold,
                cash_opening_balance = excluded.cash_opening_balance,
                owner_security_pin = excluded.owner_security_pin,
                bank_account = excluded.bank_account,
                bank_accounts_json = excluded.bank_accounts_json,
                hidden_bank_statement_ids_json = excluded.hidden_bank_statement_ids_json,
                raw_json = excluded.raw_json,
                updated_at = excluded.updated_at;";

        cmd.Parameters.AddWithValue("@app_name", GetStr(c, "app_name"));
        cmd.Parameters.AddWithValue("@subtitle", GetStr(c, "subtitle"));
        cmd.Parameters.AddWithValue("@company_name", GetStr(c, "company_name"));
        cmd.Parameters.AddWithValue("@company_name_am", GetStr(c, "company_name_am"));
        cmd.Parameters.AddWithValue("@tin", GetStr(c, "tin"));
        cmd.Parameters.AddWithValue("@phone", GetStr(c, "phone"));
        cmd.Parameters.AddWithValue("@email", GetStr(c, "email"));
        cmd.Parameters.AddWithValue("@address", GetStr(c, "address"));
        cmd.Parameters.AddWithValue("@subcity", GetStr(c, "subcity"));
        cmd.Parameters.AddWithValue("@woreda", GetStr(c, "woreda"));
        cmd.Parameters.AddWithValue("@house_no", GetStr(c, "house_no"));
        cmd.Parameters.AddWithValue("@city", GetStr(c, "city"));
        cmd.Parameters.AddWithValue("@country", GetStr(c, "country", "Ethiopia"));
        cmd.Parameters.AddWithValue("@currency", GetStr(c, "currency", "ETB"));
        cmd.Parameters.AddWithValue("@date_format", GetStr(c, "date_format", "YYYY-MM-DD"));
        cmd.Parameters.AddWithValue("@cement_low_threshold", GetDouble(c, "cement_low_threshold", 50));
        cmd.Parameters.AddWithValue("@cement_critical_threshold", GetDouble(c, "cement_critical_threshold", 8));
        cmd.Parameters.AddWithValue("@pumice_low_threshold", GetDouble(c, "pumice_low_threshold", 0));
        cmd.Parameters.AddWithValue("@cash_opening_balance", GetDouble(c, "cash_opening_balance", 0));
        cmd.Parameters.AddWithValue("@owner_security_pin", GetStr(c, "owner_security_pin"));
        cmd.Parameters.AddWithValue("@bank_account", GetStr(c, "bank_account"));
        cmd.Parameters.AddWithValue("@bank_accounts_json", c["bank_accounts"]?.ToJsonString() ?? "[]");
        cmd.Parameters.AddWithValue("@hidden_ids_json", c["hidden_bank_statement_ids"]?.ToJsonString() ?? "[]");
        cmd.Parameters.AddWithValue("@raw_json", c.ToJsonString());
        cmd.Parameters.AddWithValue("@updated_at", DateTime.UtcNow.ToString("O"));
        cmd.ExecuteNonQuery();
    }

    private static void UpsertEntityRow(SqliteConnection conn, SqliteTransaction tx, string sqlTable, JsonObject obj)
    {
        var id = EnsureId(obj);
        var rawJson = obj.ToJsonString();

        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;

        switch (sqlTable)
        {
            case "machines":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO machines (
                        id, code, name, status, operator_name, machine_operator_rate,
                        machine_operator_rate_unit, mixer_operator_name, mixer_operator_rate,
                        mixer_operator_rate_unit, notes, raw_json
                    ) VALUES (
                        @id, @code, @name, @status, @op_name, @m_rate,
                        @m_unit, @mix_name, @mix_rate,
                        @mix_unit, @notes, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@code", GetStr(obj, "code"));
                cmd.Parameters.AddWithValue("@name", GetStr(obj, "name"));
                cmd.Parameters.AddWithValue("@status", GetStr(obj, "status", "active"));
                cmd.Parameters.AddWithValue("@op_name", GetStr(obj, "operator_name"));
                cmd.Parameters.AddWithValue("@m_rate", GetDouble(obj, "machine_operator_rate"));
                cmd.Parameters.AddWithValue("@m_unit", GetStr(obj, "machine_operator_rate_unit"));
                cmd.Parameters.AddWithValue("@mix_name", GetStr(obj, "mixer_operator_name"));
                cmd.Parameters.AddWithValue("@mix_rate", GetDouble(obj, "mixer_operator_rate"));
                cmd.Parameters.AddWithValue("@mix_unit", GetStr(obj, "mixer_operator_rate_unit"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "hcb_types":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO hcb_types (
                        id, code, name, blocks_per_panel, panels_per_cement_bag, default_price, description, raw_json
                    ) VALUES (
                        @id, @code, @name, @bpp, @ppcb, @price, @desc, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@code", GetStr(obj, "code"));
                cmd.Parameters.AddWithValue("@name", GetStr(obj, "name"));
                cmd.Parameters.AddWithValue("@bpp", GetDouble(obj, "blocks_per_panel", 1));
                cmd.Parameters.AddWithValue("@ppcb", GetDouble(obj, "panels_per_cement_bag", 15));
                cmd.Parameters.AddWithValue("@price", GetDouble(obj, "default_price"));
                cmd.Parameters.AddWithValue("@desc", GetStr(obj, "description"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "customers":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO customers (
                        id, name, phone, tin, address, truck_plate, driver_name,
                        account_type, invoice_prefix, credit_limit, notes, password_pin, email, created_at, raw_json
                    ) VALUES (
                        @id, @name, @phone, @tin, @address, @plate, @driver,
                        @acct, @prefix, @credit, @notes, @pin, @email, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@name", GetStr(obj, "name"));
                cmd.Parameters.AddWithValue("@phone", GetStr(obj, "phone"));
                cmd.Parameters.AddWithValue("@tin", GetStr(obj, "tin"));
                cmd.Parameters.AddWithValue("@address", GetStr(obj, "address"));
                cmd.Parameters.AddWithValue("@plate", GetStr(obj, "truck_plate"));
                cmd.Parameters.AddWithValue("@driver", GetStr(obj, "driver_name"));
                cmd.Parameters.AddWithValue("@acct", GetStr(obj, "account_type", "Individual"));
                cmd.Parameters.AddWithValue("@prefix", GetStr(obj, "invoice_prefix"));
                cmd.Parameters.AddWithValue("@credit", GetDouble(obj, "credit_limit"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@pin", GetStr(obj, "password_pin"));
                cmd.Parameters.AddWithValue("@email", GetStr(obj, "email"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "orders":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO orders (
                        id, order_number, customer_id, customer_name, customer_phone, customer_tin,
                        customer_account_type, hcb_type_id, quantity, items_json, dispatched_quantity,
                        dispatches_json, delivery_location, loading_status, customer_notes, unit_price,
                        with_vat, has_tax_attachment, fs_no, wht_fs_no, with_wht, wht_amount,
                        gross_total, delivery_fee, total_price, price_set_by, price_set_at,
                        owner_notes, status, confirmed_at, created_sale_id, sale_invoice_no,
                        paid_amount, payment_method, created_at, raw_json
                    ) VALUES (
                        @id, @order_no, @cust_id, @cust_name, @cust_phone, @cust_tin,
                        @acct_type, @hcb_id, @qty, @items_json, @disp_qty,
                        @disp_json, @loc, @load_status, @cust_notes, @unit_price,
                        @with_vat, @tax_att, @fs_no, @wht_fs_no, @with_wht, @wht_amt,
                        @gross, @deliv_fee, @total, @set_by, @set_at,
                        @owner_notes, @status, @conf_at, @sale_id, @inv_no,
                        @paid, @method, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@order_no", GetStr(obj, "order_number"));
                cmd.Parameters.AddWithValue("@cust_id", GetStr(obj, "customer_id"));
                cmd.Parameters.AddWithValue("@cust_name", GetStr(obj, "customer_name"));
                cmd.Parameters.AddWithValue("@cust_phone", GetStr(obj, "customer_phone"));
                cmd.Parameters.AddWithValue("@cust_tin", GetStr(obj, "customer_tin"));
                cmd.Parameters.AddWithValue("@acct_type", GetStr(obj, "customer_account_type", "Individual"));
                cmd.Parameters.AddWithValue("@hcb_id", GetStr(obj, "hcb_type_id"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity"));
                cmd.Parameters.AddWithValue("@items_json", obj["items"]?.ToJsonString() ?? "[]");
                cmd.Parameters.AddWithValue("@disp_qty", GetDouble(obj, "dispatched_quantity"));
                cmd.Parameters.AddWithValue("@disp_json", obj["dispatches"]?.ToJsonString() ?? "[]");
                cmd.Parameters.AddWithValue("@loc", GetStr(obj, "delivery_location"));
                cmd.Parameters.AddWithValue("@load_status", GetStr(obj, "loading_status", "Loaded by Labour"));
                cmd.Parameters.AddWithValue("@cust_notes", GetStr(obj, "customer_notes"));
                cmd.Parameters.AddWithValue("@unit_price", GetDouble(obj, "unit_price"));
                cmd.Parameters.AddWithValue("@with_vat", GetBoolInt(obj, "with_vat"));
                cmd.Parameters.AddWithValue("@tax_att", GetBoolInt(obj, "has_tax_attachment"));
                cmd.Parameters.AddWithValue("@fs_no", GetStr(obj, "fs_no"));
                cmd.Parameters.AddWithValue("@wht_fs_no", GetStr(obj, "wht_fs_no"));
                cmd.Parameters.AddWithValue("@with_wht", GetBoolInt(obj, "with_wht"));
                cmd.Parameters.AddWithValue("@wht_amt", GetDouble(obj, "wht_amount"));
                cmd.Parameters.AddWithValue("@gross", GetDouble(obj, "gross_total"));
                cmd.Parameters.AddWithValue("@deliv_fee", GetDouble(obj, "delivery_fee"));
                cmd.Parameters.AddWithValue("@total", GetDouble(obj, "total_price"));
                cmd.Parameters.AddWithValue("@set_by", GetStr(obj, "price_set_by"));
                cmd.Parameters.AddWithValue("@set_at", GetStr(obj, "price_set_at"));
                cmd.Parameters.AddWithValue("@owner_notes", GetStr(obj, "owner_notes"));
                cmd.Parameters.AddWithValue("@status", GetStr(obj, "status", "pending_quote"));
                cmd.Parameters.AddWithValue("@conf_at", GetStr(obj, "confirmed_at"));
                cmd.Parameters.AddWithValue("@sale_id", GetStr(obj, "created_sale_id"));
                cmd.Parameters.AddWithValue("@inv_no", GetStr(obj, "sale_invoice_no"));
                cmd.Parameters.AddWithValue("@paid", GetDouble(obj, "paid_amount"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "payment_method"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "productions":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO productions (
                        id, date, machine_id, hcb_type_id, cement_bags_used, panels_per_cement_bag,
                        total_panels, blocks_per_panel, total_blocks, broken_blocks, good_blocks, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mach_id, @hcb_id, @bags, @ppcb,
                        @panels, @bpp, @total, @broken, @good, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@hcb_id", GetStr(obj, "hcb_type_id"));
                cmd.Parameters.AddWithValue("@bags", GetDouble(obj, "cement_bags_used"));
                cmd.Parameters.AddWithValue("@ppcb", GetDouble(obj, "panels_per_cement_bag"));
                cmd.Parameters.AddWithValue("@panels", GetDouble(obj, "total_panels"));
                cmd.Parameters.AddWithValue("@bpp", GetDouble(obj, "blocks_per_panel"));
                cmd.Parameters.AddWithValue("@total", GetDouble(obj, "total_blocks"));
                cmd.Parameters.AddWithValue("@broken", GetDouble(obj, "broken_blocks"));
                cmd.Parameters.AddWithValue("@good", GetDouble(obj, "good_blocks"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "sales":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO sales (
                        id, invoice_no, fs_no, wht_fs_no, tax_invoice_date, tax_batch_id,
                        date, customer_id, customer_name, customer_phone, customer_tin,
                        machine_id, hcb_type_id, quantity, unit_price, items_json,
                        with_vat, has_tax_attachment, with_wht, wht_amount, total_price,
                        loading_status, loaded_by, driver_name, truck_plate, dispatcher_name,
                        site_delivery, delivery_location, notes, created_at, raw_json
                    ) VALUES (
                        @id, @inv, @fs, @wht_fs, @tax_date, @tax_batch,
                        @date, @cust_id, @cust_name, @cust_phone, @cust_tin,
                        @mach_id, @hcb_id, @qty, @price, @items_json,
                        @with_vat, @tax_att, @with_wht, @wht_amt, @total,
                        @load_status, @loaded_by, @driver, @plate, @disp,
                        @site_deliv, @loc, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@inv", GetStr(obj, "invoice_no"));
                cmd.Parameters.AddWithValue("@fs", GetStr(obj, "fs_no"));
                cmd.Parameters.AddWithValue("@wht_fs", GetStr(obj, "wht_fs_no"));
                cmd.Parameters.AddWithValue("@tax_date", GetStr(obj, "tax_invoice_date"));
                cmd.Parameters.AddWithValue("@tax_batch", GetStr(obj, "tax_batch_id"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@cust_id", GetStr(obj, "customer_id"));
                cmd.Parameters.AddWithValue("@cust_name", GetStr(obj, "customer_name"));
                cmd.Parameters.AddWithValue("@cust_phone", GetStr(obj, "customer_phone"));
                cmd.Parameters.AddWithValue("@cust_tin", GetStr(obj, "customer_tin"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@hcb_id", GetStr(obj, "hcb_type_id"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity"));
                cmd.Parameters.AddWithValue("@price", GetDouble(obj, "unit_price"));
                cmd.Parameters.AddWithValue("@items_json", obj["items"]?.ToJsonString() ?? "[]");
                cmd.Parameters.AddWithValue("@with_vat", GetBoolInt(obj, "with_vat"));
                cmd.Parameters.AddWithValue("@tax_att", GetBoolInt(obj, "has_tax_attachment"));
                cmd.Parameters.AddWithValue("@with_wht", GetBoolInt(obj, "with_wht"));
                cmd.Parameters.AddWithValue("@wht_amt", GetDouble(obj, "wht_amount"));
                cmd.Parameters.AddWithValue("@total", GetDouble(obj, "total_price"));
                cmd.Parameters.AddWithValue("@load_status", GetStr(obj, "loading_status", "Loaded by Labour"));
                cmd.Parameters.AddWithValue("@loaded_by", GetStr(obj, "loaded_by"));
                cmd.Parameters.AddWithValue("@driver", GetStr(obj, "driver_name"));
                cmd.Parameters.AddWithValue("@plate", GetStr(obj, "truck_plate"));
                cmd.Parameters.AddWithValue("@disp", GetStr(obj, "dispatcher_name"));
                cmd.Parameters.AddWithValue("@site_deliv", GetBoolInt(obj, "site_delivery"));
                cmd.Parameters.AddWithValue("@loc", GetStr(obj, "delivery_location"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "payments":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO payments (
                        id, sale_id, batch_id, amount, method, reference_number, reference_no, date, note, created_at, raw_json
                    ) VALUES (
                        @id, @sale_id, @batch_id, @amount, @method, @ref_num, @ref_no, @date, @note, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@sale_id", GetStr(obj, "sale_id"));
                cmd.Parameters.AddWithValue("@batch_id", GetStr(obj, "batch_id"));
                cmd.Parameters.AddWithValue("@amount", GetDouble(obj, "amount"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "method", "Cash"));
                cmd.Parameters.AddWithValue("@ref_num", GetStr(obj, "reference_number"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@note", GetStr(obj, "note"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "material_purchases":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO material_purchases (
                        id, date, material_name, cement_type, supplier_name, machine_id,
                        quantity, unit, unit_price, total_price, payment_status, paid_amount,
                        payment_method, unloaded_by_labour, unloading_rate, reference_no, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mat, @cem_type, @supplier, @mach_id,
                        @qty, @unit, @uprice, @tprice, @pstatus, @paid,
                        @pmethod, @unloaded, @urate, @ref_no, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mat", GetStr(obj, "material_name"));
                cmd.Parameters.AddWithValue("@cem_type", GetStr(obj, "cement_type"));
                cmd.Parameters.AddWithValue("@supplier", GetStr(obj, "supplier_name"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity"));
                cmd.Parameters.AddWithValue("@unit", GetStr(obj, "unit", "Bags"));
                cmd.Parameters.AddWithValue("@uprice", GetDouble(obj, "unit_price"));
                cmd.Parameters.AddWithValue("@tprice", GetDouble(obj, "total_price"));
                cmd.Parameters.AddWithValue("@pstatus", GetStr(obj, "payment_status", "Paid"));
                cmd.Parameters.AddWithValue("@paid", GetDouble(obj, "paid_amount"));
                cmd.Parameters.AddWithValue("@pmethod", GetStr(obj, "payment_method", "Cash"));
                cmd.Parameters.AddWithValue("@unloaded", GetBoolInt(obj, "unloaded_by_labour", 1));
                cmd.Parameters.AddWithValue("@urate", GetDouble(obj, "unloading_rate"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "pumice_purchases":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO pumice_purchases (
                        id, date, machine_id, owner_name, supplier_driver_name, truck_plate_number,
                        material_place, quantity_trucks, unit, unit_price, total_price,
                        payment_status, paid_amount, payment_method, reference_no, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mach_id, @owner, @driver, @plate,
                        @place, @qty, @unit, @uprice, @tprice,
                        @pstatus, @paid, @pmethod, @ref_no, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@owner", GetStr(obj, "owner_name"));
                cmd.Parameters.AddWithValue("@driver", GetStr(obj, "supplier_driver_name"));
                cmd.Parameters.AddWithValue("@plate", GetStr(obj, "truck_plate_number"));
                cmd.Parameters.AddWithValue("@place", GetStr(obj, "material_place"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity_trucks"));
                cmd.Parameters.AddWithValue("@unit", GetStr(obj, "unit", "Truck"));
                cmd.Parameters.AddWithValue("@uprice", GetDouble(obj, "unit_price"));
                cmd.Parameters.AddWithValue("@tprice", GetDouble(obj, "total_price"));
                cmd.Parameters.AddWithValue("@pstatus", GetStr(obj, "payment_status", "Paid"));
                cmd.Parameters.AddWithValue("@paid", GetDouble(obj, "paid_amount"));
                cmd.Parameters.AddWithValue("@pmethod", GetStr(obj, "payment_method", "Cash"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "supplier_payments":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO supplier_payments (
                        id, batch_id, date, supplier_name, purchase_id, material_name,
                        amount, method, reference_no, notes, created_at, raw_json
                    ) VALUES (
                        @id, @batch_id, @date, @supplier, @purchase_id, @mat,
                        @amount, @method, @ref_no, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@batch_id", GetStr(obj, "batch_id"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@supplier", GetStr(obj, "supplier_name"));
                cmd.Parameters.AddWithValue("@purchase_id", GetStr(obj, "purchase_id"));
                cmd.Parameters.AddWithValue("@mat", GetStr(obj, "material_name"));
                cmd.Parameters.AddWithValue("@amount", GetDouble(obj, "amount"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "method", "Cash"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "cement_transactions":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO cement_transactions (
                        id, date, machine_id, type, quantity_bags, ref_id, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mach_id, @type, @bags, @ref_id, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@type", GetStr(obj, "type"));
                cmd.Parameters.AddWithValue("@bags", GetDouble(obj, "quantity_bags"));
                cmd.Parameters.AddWithValue("@ref_id", GetStr(obj, "ref_id"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "cement_other_uses":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO cement_other_uses (
                        id, date, machine_id, quantity_bags, purpose, responsible_person, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mach_id, @bags, @purpose, @resp, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@bags", GetDouble(obj, "quantity_bags"));
                cmd.Parameters.AddWithValue("@purpose", GetStr(obj, "purpose"));
                cmd.Parameters.AddWithValue("@resp", GetStr(obj, "responsible_person"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "hcb_transactions":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO hcb_transactions (
                        id, date, machine_id, hcb_type_id, type, quantity, ref_id, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @mach_id, @hcb_id, @type, @qty, @ref_id, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@mach_id", GetStr(obj, "machine_id"));
                cmd.Parameters.AddWithValue("@hcb_id", GetStr(obj, "hcb_type_id"));
                cmd.Parameters.AddWithValue("@type", GetStr(obj, "type"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity"));
                cmd.Parameters.AddWithValue("@ref_id", GetStr(obj, "ref_id"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "expenses":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO expenses (
                        id, date, expense_type, title, price, paid_to, payment_method,
                        receipt_no, notes, linked_vat_purchase_id, created_at, raw_json
                    ) VALUES (
                        @id, @date, @etype, @title, @price, @paid_to, @method,
                        @rec, @notes, @linked, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@etype", GetStr(obj, "expense_type"));
                cmd.Parameters.AddWithValue("@title", GetStr(obj, "title"));
                cmd.Parameters.AddWithValue("@price", GetDouble(obj, "price"));
                cmd.Parameters.AddWithValue("@paid_to", GetStr(obj, "paid_to"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "payment_method", "Cash"));
                cmd.Parameters.AddWithValue("@rec", GetStr(obj, "receipt_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@linked", GetStr(obj, "linked_vat_purchase_id"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "labour_rates":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO labour_rates (
                        id, rate_type, unit, rate_amount, effective_date, description, raw_json
                    ) VALUES (
                        @id, @rtype, @unit, @ramt, @eff, @desc, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@rtype", GetStr(obj, "rate_type"));
                cmd.Parameters.AddWithValue("@unit", GetStr(obj, "unit"));
                cmd.Parameters.AddWithValue("@ramt", GetDouble(obj, "rate_amount"));
                cmd.Parameters.AddWithValue("@eff", GetStr(obj, "effective_date"));
                cmd.Parameters.AddWithValue("@desc", GetStr(obj, "description"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "labour_payments":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO labour_payments (
                        id, date, worker_name, labour_rate_id, labour_rate_type, quantity_or_units,
                        unit_rate, total_amount, payment_method, voucher_no, notes,
                        week_start, week_end, items_json, created_at, raw_json
                    ) VALUES (
                        @id, @date, @worker, @rid, @rtype, @qty,
                        @urate, @tamt, @method, @voucher, @notes,
                        @wstart, @wend, @items_json, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@worker", GetStr(obj, "worker_name"));
                cmd.Parameters.AddWithValue("@rid", GetStr(obj, "labour_rate_id"));
                cmd.Parameters.AddWithValue("@rtype", GetStr(obj, "labour_rate_type"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity_or_units"));
                cmd.Parameters.AddWithValue("@urate", GetDouble(obj, "unit_rate"));
                cmd.Parameters.AddWithValue("@tamt", GetDouble(obj, "total_amount"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "payment_method", "Cash"));
                cmd.Parameters.AddWithValue("@voucher", GetStr(obj, "voucher_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@wstart", GetStr(obj, "week_start"));
                cmd.Parameters.AddWithValue("@wend", GetStr(obj, "week_end"));
                cmd.Parameters.AddWithValue("@items_json", obj["items"]?.ToJsonString() ?? "[]");
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "vat_purchases":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO vat_purchases (
                        id, date, supplier_name, supplier_tin, invoice_no, fs_no, wht_fs_no,
                        material_or_service, before_vat_amount, vat_amount, with_wht, wht_amount,
                        total_amount, payment_method, payment_status, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @supplier, @tin, @inv, @fs, @wht_fs,
                        @mat, @before, @vat, @with_wht, @wht_amt,
                        @total, @method, @status, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@supplier", GetStr(obj, "supplier_name"));
                cmd.Parameters.AddWithValue("@tin", GetStr(obj, "supplier_tin"));
                cmd.Parameters.AddWithValue("@inv", GetStr(obj, "invoice_no"));
                cmd.Parameters.AddWithValue("@fs", GetStr(obj, "fs_no"));
                cmd.Parameters.AddWithValue("@wht_fs", GetStr(obj, "wht_fs_no"));
                cmd.Parameters.AddWithValue("@mat", GetStr(obj, "material_or_service"));
                cmd.Parameters.AddWithValue("@before", GetDouble(obj, "before_vat_amount"));
                cmd.Parameters.AddWithValue("@vat", GetDouble(obj, "vat_amount"));
                cmd.Parameters.AddWithValue("@with_wht", GetBoolInt(obj, "with_wht"));
                cmd.Parameters.AddWithValue("@wht_amt", GetDouble(obj, "wht_amount"));
                cmd.Parameters.AddWithValue("@total", GetDouble(obj, "total_amount"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "payment_method"));
                cmd.Parameters.AddWithValue("@status", GetStr(obj, "payment_status", "Paid"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "payroll_taxes":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO payroll_taxes (
                        id, period, date, department_or_group, gross_salary, total_payable, status, notes, created_at, raw_json
                    ) VALUES (
                        @id, @period, @date, @dept, @gross, @payable, @status, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@period", GetStr(obj, "period"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@dept", GetStr(obj, "department_or_group"));
                cmd.Parameters.AddWithValue("@gross", GetDouble(obj, "gross_salary"));
                cmd.Parameters.AddWithValue("@payable", GetDouble(obj, "total_payable"));
                cmd.Parameters.AddWithValue("@status", GetStr(obj, "status", "Declared & Unpaid"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "tax_settlements":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO tax_settlements (
                        id, date, tax_type, tax_period, amount_paid, payment_method, reference_no, tax_office, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @ttype, @period, @amt, @method, @ref_no, @office, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@ttype", GetStr(obj, "tax_type"));
                cmd.Parameters.AddWithValue("@period", GetStr(obj, "tax_period"));
                cmd.Parameters.AddWithValue("@amt", GetDouble(obj, "amount_paid"));
                cmd.Parameters.AddWithValue("@method", GetStr(obj, "payment_method", "Cash"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@office", GetStr(obj, "tax_office"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "manual_vat_sales":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO manual_vat_sales (
                        id, date, invoice_no, fs_no, wht_fs_no, customer_name, customer_tin,
                        before_vat_amount, with_vat, vat_amount, with_wht, wht_amount,
                        total_amount, deposit_account, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @inv, @fs, @wht_fs, @cname, @ctin,
                        @before, @with_vat, @vat, @with_wht, @wht,
                        @total, @dep, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@inv", GetStr(obj, "invoice_no"));
                cmd.Parameters.AddWithValue("@fs", GetStr(obj, "fs_no"));
                cmd.Parameters.AddWithValue("@wht_fs", GetStr(obj, "wht_fs_no"));
                cmd.Parameters.AddWithValue("@cname", GetStr(obj, "customer_name"));
                cmd.Parameters.AddWithValue("@ctin", GetStr(obj, "customer_tin"));
                cmd.Parameters.AddWithValue("@before", GetDouble(obj, "before_vat_amount"));
                cmd.Parameters.AddWithValue("@with_vat", GetBoolInt(obj, "with_vat", 1));
                cmd.Parameters.AddWithValue("@vat", GetDouble(obj, "vat_amount"));
                cmd.Parameters.AddWithValue("@with_wht", GetBoolInt(obj, "with_wht"));
                cmd.Parameters.AddWithValue("@wht", GetDouble(obj, "wht_amount"));
                cmd.Parameters.AddWithValue("@total", GetDouble(obj, "total_amount"));
                cmd.Parameters.AddWithValue("@dep", GetStr(obj, "deposit_account"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "audit_logs":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO audit_logs (id, timestamp, action, module, details, user, raw_json)
                    VALUES (@id, @ts, @action, @module, @details, @user, @raw_json);";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@ts", GetStr(obj, "timestamp"));
                cmd.Parameters.AddWithValue("@action", GetStr(obj, "action"));
                cmd.Parameters.AddWithValue("@module", GetStr(obj, "module"));
                cmd.Parameters.AddWithValue("@details", GetStr(obj, "details"));
                cmd.Parameters.AddWithValue("@user", GetStr(obj, "user"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "internal_transfers":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO internal_transfers (
                        id, date, entry_type, from_account, to_account, amount, reference_no, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @etype, @from_acc, @to_acc, @amount, @ref_no, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@etype", GetStr(obj, "entry_type", "transfer"));
                cmd.Parameters.AddWithValue("@from_acc", GetStr(obj, "from_account"));
                cmd.Parameters.AddWithValue("@to_acc", GetStr(obj, "to_account"));
                cmd.Parameters.AddWithValue("@amount", GetDouble(obj, "amount"));
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "reference_no"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "pumice_transactions":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO pumice_transactions (
                        id, date, type, quantity_trucks, ref_id, notes, created_at, raw_json
                    ) VALUES (
                        @id, @date, @type, @qty, @ref_id, @notes, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@type", GetStr(obj, "type"));
                cmd.Parameters.AddWithValue("@qty", GetDouble(obj, "quantity_trucks"));
                cmd.Parameters.AddWithValue("@ref_id", GetStr(obj, "ref_id"));
                cmd.Parameters.AddWithValue("@notes", GetStr(obj, "notes"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "proforma_invoices":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO proforma_invoices (
                        id, proforma_no, date, valid_until, customer_id, customer_name, customer_phone,
                        customer_tin, delivery_location, items_json, subtotal_excl_vat, total_vat_15,
                        grand_total_inc_vat, created_at, raw_json
                    ) VALUES (
                        @id, @pno, @date, @valid, @cid, @cname, @cphone,
                        @ctin, @loc, @items, @sub, @vat,
                        @grand, @created_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@pno", GetStr(obj, "proforma_no"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@valid", GetStr(obj, "valid_until"));
                cmd.Parameters.AddWithValue("@cid", GetStr(obj, "customer_id"));
                cmd.Parameters.AddWithValue("@cname", GetStr(obj, "customer_name"));
                cmd.Parameters.AddWithValue("@cphone", GetStr(obj, "customer_phone"));
                cmd.Parameters.AddWithValue("@ctin", GetStr(obj, "customer_tin"));
                cmd.Parameters.AddWithValue("@loc", GetStr(obj, "delivery_location"));
                cmd.Parameters.AddWithValue("@items", obj["items"]?.ToJsonString() ?? "[]");
                cmd.Parameters.AddWithValue("@sub", GetDouble(obj, "subtotal_excl_vat"));
                cmd.Parameters.AddWithValue("@vat", GetDouble(obj, "total_vat_15"));
                cmd.Parameters.AddWithValue("@grand", GetDouble(obj, "grand_total_inc_vat"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "official_letters":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO official_letters (
                        id, ref_no, date, language, font_size, is_blank, recipient_name,
                        recipient_organization, subject, created_at, updated_at, raw_json
                    ) VALUES (
                        @id, @ref_no, @date, @lang, @fsize, @blank, @rname,
                        @rorg, @subj, @created_at, @updated_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@ref_no", GetStr(obj, "ref_no"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@lang", GetStr(obj, "language", "am"));
                cmd.Parameters.AddWithValue("@fsize", (int)GetDouble(obj, "font_size", 14));
                cmd.Parameters.AddWithValue("@blank", GetBoolInt(obj, "is_blank"));
                cmd.Parameters.AddWithValue("@rname", GetStr(obj, "recipient_name"));
                cmd.Parameters.AddWithValue("@rorg", GetStr(obj, "recipient_organization"));
                cmd.Parameters.AddWithValue("@subj", GetStr(obj, "subject"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@updated_at", GetStr(obj, "updated_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            case "supply_agreements":
                cmd.CommandText = @"
                    INSERT OR REPLACE INTO supply_agreements (
                        id, contract_no, date, customer_id, customer_name, created_at, updated_at, raw_json
                    ) VALUES (
                        @id, @cno, @date, @cid, @cname, @created_at, @updated_at, @raw_json
                    );";
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@cno", GetStr(obj, "contract_no"));
                cmd.Parameters.AddWithValue("@date", GetStr(obj, "date"));
                cmd.Parameters.AddWithValue("@cid", GetStr(obj, "customer_id"));
                cmd.Parameters.AddWithValue("@cname", GetStr(obj, "customer_name"));
                cmd.Parameters.AddWithValue("@created_at", GetStr(obj, "created_at"));
                cmd.Parameters.AddWithValue("@updated_at", GetStr(obj, "updated_at"));
                cmd.Parameters.AddWithValue("@raw_json", rawJson);
                break;

            default:
                throw new ArgumentException($"Unsupported SQLite table '{sqlTable}'.");
        }

        cmd.ExecuteNonQuery();
    }

    private static string EnsureId(JsonObject obj)
    {
        var existing = GetStr(obj, "id");
        if (!string.IsNullOrWhiteSpace(existing)) return existing;
        var generated = Guid.NewGuid().ToString("N");
        obj["id"] = generated;
        return generated;
    }

    private static string GetStr(JsonObject obj, string key, string fallback = "")
    {
        if (!obj.TryGetPropertyValue(key, out var node) || node == null) return fallback;
        if (node is JsonValue jv && jv.TryGetValue<string>(out var s)) return s ?? fallback;
        return node.ToString() ?? fallback;
    }

    private static double GetDouble(JsonObject obj, string key, double fallback = 0)
    {
        if (!obj.TryGetPropertyValue(key, out var node) || node == null) return fallback;
        if (node is JsonValue jv)
        {
            if (jv.TryGetValue<double>(out var d)) return d;
            if (jv.TryGetValue<decimal>(out var m)) return (double)m;
            if (jv.TryGetValue<long>(out var l)) return l;
            if (jv.TryGetValue<string>(out var s) &&
                double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out var parsed))
            {
                return parsed;
            }
        }
        return fallback;
    }

    private static int GetBoolInt(JsonObject obj, string key, int fallback = 0)
    {
        if (!obj.TryGetPropertyValue(key, out var node) || node == null) return fallback;
        if (node is JsonValue jv)
        {
            if (jv.TryGetValue<bool>(out var b)) return b ? 1 : 0;
            if (jv.TryGetValue<long>(out var l)) return l != 0 ? 1 : 0;
        }
        return fallback;
    }

    public static string FormatBytes(long bytes)
    {
        if (bytes < 1024) return $"{bytes} B";
        double kb = bytes / 1024.0;
        if (kb < 1024) return $"{kb:0.0} KB";
        double mb = kb / 1024.0;
        return $"{mb:0.00} MB";
    }
}
