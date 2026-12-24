using System;
using System.Collections.Generic;
using Microsoft.Data.Sqlite;

namespace App.Desktop.Database;

/// <summary>
/// Complete SQLite schema covering all 21 core domain tables,
/// extended document/ledger tables, kv_store, and schema migrations.
/// Also provides the strict table allowlist for WebBridge entity operations.
/// </summary>
public static class DatabaseSchema
{
    public const int CurrentSchemaVersion = 3;

    /// <summary>
    /// All 21 core manufacturing & accounting domain tables.
    /// </summary>
    public static readonly IReadOnlyList<string> CoreTableNames = new[]
    {
        "company_settings",
        "machines",
        "hcb_types",
        "customers",
        "orders",
        "productions",
        "sales",
        "payments",
        "material_purchases",
        "pumice_purchases",
        "supplier_payments",
        "cement_transactions",
        "cement_other_uses",
        "hcb_transactions",
        "expenses",
        "labour_rates",
        "labour_payments",
        "vat_purchases",
        "payroll_taxes",
        "tax_settlements",
        "manual_vat_sales",
    };

    /// <summary>
    /// Extended domain and draft/configuration tables.
    /// </summary>
    public static readonly IReadOnlyList<string> ExtendedTableNames = new[]
    {
        "audit_logs",
        "internal_transfers",
        "pumice_transactions",
        "proforma_invoices",
        "official_letters",
        "supply_agreements",
        "kv_store",
    };

    public sealed record TableDescriptor(string SqlTable, string BundleKey, bool IsSingleton = false, bool IsKeyValue = false);

    public static readonly IReadOnlyDictionary<string, TableDescriptor> AllowedTables =
        new Dictionary<string, TableDescriptor>(StringComparer.OrdinalIgnoreCase)
        {
            ["company_settings"] = new("company_settings", "company", IsSingleton: true),
            ["company"] = new("company_settings", "company", IsSingleton: true),

            ["machines"] = new("machines", "machines"),

            ["hcb_types"] = new("hcb_types", "hcbTypes"),
            ["hcbTypes"] = new("hcb_types", "hcbTypes"),

            ["customers"] = new("customers", "customers"),

            ["orders"] = new("orders", "orders"),

            ["productions"] = new("productions", "productions"),

            ["sales"] = new("sales", "sales"),

            ["payments"] = new("payments", "payments"),

            ["material_purchases"] = new("material_purchases", "materialPurchases"),
            ["materialPurchases"] = new("material_purchases", "materialPurchases"),

            ["pumice_purchases"] = new("pumice_purchases", "pumicePurchases"),
            ["pumicePurchases"] = new("pumice_purchases", "pumicePurchases"),

            ["supplier_payments"] = new("supplier_payments", "supplierPayments"),
            ["supplierPayments"] = new("supplier_payments", "supplierPayments"),

            ["cement_transactions"] = new("cement_transactions", "cementTransactions"),
            ["cementTransactions"] = new("cement_transactions", "cementTransactions"),

            ["cement_other_uses"] = new("cement_other_uses", "cementOtherUses"),
            ["cementOtherUses"] = new("cement_other_uses", "cementOtherUses"),

            ["hcb_transactions"] = new("hcb_transactions", "hcbTransactions"),
            ["hcbTransactions"] = new("hcb_transactions", "hcbTransactions"),

            ["expenses"] = new("expenses", "expenses"),

            ["labour_rates"] = new("labour_rates", "labourRates"),
            ["labourRates"] = new("labour_rates", "labourRates"),

            ["labour_payments"] = new("labour_payments", "labourPayments"),
            ["labourPayments"] = new("labour_payments", "labourPayments"),

            ["vat_purchases"] = new("vat_purchases", "vatPurchases"),
            ["vatPurchases"] = new("vat_purchases", "vatPurchases"),

            ["payroll_taxes"] = new("payroll_taxes", "payrollTaxes"),
            ["payrollTaxes"] = new("payroll_taxes", "payrollTaxes"),

            ["tax_settlements"] = new("tax_settlements", "taxSettlements"),
            ["taxSettlements"] = new("tax_settlements", "taxSettlements"),

            ["manual_vat_sales"] = new("manual_vat_sales", "manualVatSales"),
            ["manualVatSales"] = new("manual_vat_sales", "manualVatSales"),

            ["audit_logs"] = new("audit_logs", "auditLogs"),
            ["auditLogs"] = new("audit_logs", "auditLogs"),

            ["internal_transfers"] = new("internal_transfers", "internalTransfers"),
            ["internalTransfers"] = new("internal_transfers", "internalTransfers"),

            ["pumice_transactions"] = new("pumice_transactions", "pumiceTransactions"),
            ["pumiceTransactions"] = new("pumice_transactions", "pumiceTransactions"),

            ["proforma_invoices"] = new("proforma_invoices", "proformaInvoices"),
            ["proformaInvoices"] = new("proforma_invoices", "proformaInvoices"),

            ["official_letters"] = new("official_letters", "officialLetters"),
            ["officialLetters"] = new("official_letters", "officialLetters"),

            ["supply_agreements"] = new("supply_agreements", "supplyAgreements"),
            ["supplyAgreements"] = new("supply_agreements", "supplyAgreements"),

            ["kv_store"] = new("kv_store", "kv_store", IsKeyValue: true),
        };

    public static void ApplySchemaAndMigrations(SqliteConnection conn)
    {
        using var tx = conn.BeginTransaction();

        ExecuteNonQuery(conn, tx, @"
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            );

            -- 1. company_settings
            CREATE TABLE IF NOT EXISTS company_settings (
                id TEXT PRIMARY KEY,
                app_name TEXT NOT NULL DEFAULT '',
                subtitle TEXT NOT NULL DEFAULT '',
                company_name TEXT NOT NULL DEFAULT '',
                company_name_am TEXT DEFAULT '',
                tin TEXT DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                address TEXT NOT NULL DEFAULT '',
                subcity TEXT DEFAULT '',
                woreda TEXT DEFAULT '',
                house_no TEXT DEFAULT '',
                city TEXT NOT NULL DEFAULT '',
                country TEXT NOT NULL DEFAULT 'Ethiopia',
                currency TEXT NOT NULL DEFAULT 'ETB',
                date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
                cement_low_threshold REAL NOT NULL DEFAULT 50,
                cement_critical_threshold REAL NOT NULL DEFAULT 8,
                pumice_low_threshold REAL DEFAULT 0,
                cash_opening_balance REAL DEFAULT 0,
                owner_security_pin TEXT DEFAULT '',
                bank_account TEXT DEFAULT '',
                bank_accounts_json TEXT DEFAULT '[]',
                hidden_bank_statement_ids_json TEXT DEFAULT '[]',
                raw_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL DEFAULT ''
            );

            -- 2. machines
            CREATE TABLE IF NOT EXISTS machines (
                id TEXT PRIMARY KEY,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                operator_name TEXT DEFAULT '',
                machine_operator_rate REAL DEFAULT 0,
                machine_operator_rate_unit TEXT DEFAULT '',
                mixer_operator_name TEXT DEFAULT '',
                mixer_operator_rate REAL DEFAULT 0,
                mixer_operator_rate_unit TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 3. hcb_types (HCB 10, HCB 15, HCB 20, HCB 24, custom)
            CREATE TABLE IF NOT EXISTS hcb_types (
                id TEXT PRIMARY KEY,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                blocks_per_panel REAL NOT NULL DEFAULT 1,
                panels_per_cement_bag REAL DEFAULT 15,
                default_price REAL NOT NULL DEFAULT 0,
                description TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 4. customers
            CREATE TABLE IF NOT EXISTS customers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                phone TEXT NOT NULL DEFAULT '',
                tin TEXT DEFAULT '',
                address TEXT DEFAULT '',
                truck_plate TEXT DEFAULT '',
                driver_name TEXT DEFAULT '',
                account_type TEXT DEFAULT 'Individual',
                invoice_prefix TEXT DEFAULT '',
                credit_limit REAL DEFAULT 0,
                notes TEXT DEFAULT '',
                password_pin TEXT DEFAULT '',
                email TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

            -- 5. orders
            CREATE TABLE IF NOT EXISTS orders (
                id TEXT PRIMARY KEY,
                order_number TEXT NOT NULL,
                customer_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT NOT NULL DEFAULT '',
                customer_tin TEXT DEFAULT '',
                customer_account_type TEXT DEFAULT 'Individual',
                hcb_type_id TEXT NOT NULL,
                quantity REAL NOT NULL DEFAULT 0,
                items_json TEXT DEFAULT '[]',
                dispatched_quantity REAL DEFAULT 0,
                dispatches_json TEXT DEFAULT '[]',
                delivery_location TEXT NOT NULL DEFAULT '',
                loading_status TEXT NOT NULL DEFAULT 'Loaded by Labour',
                customer_notes TEXT DEFAULT '',
                unit_price REAL DEFAULT 0,
                with_vat INTEGER DEFAULT 0,
                has_tax_attachment INTEGER DEFAULT 0,
                fs_no TEXT DEFAULT '',
                wht_fs_no TEXT DEFAULT '',
                with_wht INTEGER DEFAULT 0,
                wht_amount REAL DEFAULT 0,
                gross_total REAL DEFAULT 0,
                delivery_fee REAL DEFAULT 0,
                total_price REAL DEFAULT 0,
                price_set_by TEXT DEFAULT '',
                price_set_at TEXT DEFAULT '',
                owner_notes TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'pending_quote',
                confirmed_at TEXT DEFAULT '',
                created_sale_id TEXT DEFAULT '',
                sale_invoice_no TEXT DEFAULT '',
                paid_amount REAL DEFAULT 0,
                payment_method TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
            CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

            -- 6. productions
            CREATE TABLE IF NOT EXISTS productions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                machine_id TEXT NOT NULL,
                hcb_type_id TEXT NOT NULL,
                cement_bags_used REAL NOT NULL DEFAULT 0,
                panels_per_cement_bag REAL NOT NULL DEFAULT 0,
                total_panels REAL NOT NULL DEFAULT 0,
                blocks_per_panel REAL NOT NULL DEFAULT 0,
                total_blocks REAL NOT NULL DEFAULT 0,
                broken_blocks REAL NOT NULL DEFAULT 0,
                good_blocks REAL NOT NULL DEFAULT 0,
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_productions_date ON productions(date);

            -- 7. sales
            CREATE TABLE IF NOT EXISTS sales (
                id TEXT PRIMARY KEY,
                invoice_no TEXT NOT NULL,
                fs_no TEXT DEFAULT '',
                wht_fs_no TEXT DEFAULT '',
                tax_invoice_date TEXT DEFAULT '',
                tax_batch_id TEXT DEFAULT '',
                date TEXT NOT NULL,
                customer_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT DEFAULT '',
                customer_tin TEXT DEFAULT '',
                machine_id TEXT NOT NULL DEFAULT '',
                hcb_type_id TEXT NOT NULL DEFAULT '',
                quantity REAL NOT NULL DEFAULT 0,
                unit_price REAL NOT NULL DEFAULT 0,
                items_json TEXT DEFAULT '[]',
                with_vat INTEGER DEFAULT 0,
                has_tax_attachment INTEGER DEFAULT 0,
                with_wht INTEGER DEFAULT 0,
                wht_amount REAL DEFAULT 0,
                total_price REAL NOT NULL DEFAULT 0,
                loading_status TEXT NOT NULL DEFAULT 'Loaded by Labour',
                loaded_by TEXT DEFAULT '',
                driver_name TEXT DEFAULT '',
                truck_plate TEXT DEFAULT '',
                dispatcher_name TEXT DEFAULT '',
                site_delivery INTEGER NOT NULL DEFAULT 0,
                delivery_location TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
            CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);

            -- 8. payments (customer payments)
            CREATE TABLE IF NOT EXISTS payments (
                id TEXT PRIMARY KEY,
                sale_id TEXT NOT NULL,
                batch_id TEXT DEFAULT '',
                amount REAL NOT NULL DEFAULT 0,
                method TEXT NOT NULL DEFAULT 'Cash',
                reference_number TEXT DEFAULT '',
                reference_no TEXT DEFAULT '',
                date TEXT NOT NULL,
                note TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);
            CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(date);

            -- 9. material_purchases
            CREATE TABLE IF NOT EXISTS material_purchases (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                material_name TEXT NOT NULL,
                cement_type TEXT DEFAULT '',
                supplier_name TEXT NOT NULL,
                machine_id TEXT DEFAULT '',
                quantity REAL NOT NULL DEFAULT 0,
                unit TEXT NOT NULL DEFAULT 'Bags',
                unit_price REAL NOT NULL DEFAULT 0,
                total_price REAL NOT NULL DEFAULT 0,
                payment_status TEXT DEFAULT 'Paid',
                paid_amount REAL DEFAULT 0,
                payment_method TEXT NOT NULL DEFAULT 'Cash',
                unloaded_by_labour INTEGER DEFAULT 1,
                unloading_rate REAL DEFAULT 0,
                reference_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_material_purchases_date ON material_purchases(date);

            -- 10. pumice_purchases
            CREATE TABLE IF NOT EXISTS pumice_purchases (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                machine_id TEXT DEFAULT '',
                owner_name TEXT NOT NULL,
                supplier_driver_name TEXT NOT NULL DEFAULT '',
                truck_plate_number TEXT NOT NULL DEFAULT '',
                material_place TEXT DEFAULT '',
                quantity_trucks REAL NOT NULL DEFAULT 0,
                unit TEXT NOT NULL DEFAULT 'Truck',
                unit_price REAL NOT NULL DEFAULT 0,
                total_price REAL NOT NULL DEFAULT 0,
                payment_status TEXT NOT NULL DEFAULT 'Paid',
                paid_amount REAL NOT NULL DEFAULT 0,
                payment_method TEXT NOT NULL DEFAULT 'Cash',
                reference_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_pumice_purchases_date ON pumice_purchases(date);

            -- 11. supplier_payments
            CREATE TABLE IF NOT EXISTS supplier_payments (
                id TEXT PRIMARY KEY,
                batch_id TEXT DEFAULT '',
                date TEXT NOT NULL,
                supplier_name TEXT NOT NULL,
                purchase_id TEXT DEFAULT '',
                material_name TEXT DEFAULT '',
                amount REAL NOT NULL DEFAULT 0,
                method TEXT NOT NULL DEFAULT 'Cash',
                reference_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_date ON supplier_payments(date);

            -- 12. cement_transactions
            CREATE TABLE IF NOT EXISTS cement_transactions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                machine_id TEXT DEFAULT '',
                type TEXT NOT NULL,
                quantity_bags REAL NOT NULL DEFAULT 0,
                ref_id TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_cement_tx_date ON cement_transactions(date);

            -- 13. cement_other_uses
            CREATE TABLE IF NOT EXISTS cement_other_uses (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                machine_id TEXT DEFAULT '',
                quantity_bags REAL NOT NULL DEFAULT 0,
                purpose TEXT NOT NULL,
                responsible_person TEXT NOT NULL DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 14. hcb_transactions
            CREATE TABLE IF NOT EXISTS hcb_transactions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                machine_id TEXT NOT NULL DEFAULT '',
                hcb_type_id TEXT NOT NULL,
                type TEXT NOT NULL,
                quantity REAL NOT NULL DEFAULT 0,
                ref_id TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_hcb_tx_date ON hcb_transactions(date);

            -- 15. expenses
            CREATE TABLE IF NOT EXISTS expenses (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                expense_type TEXT NOT NULL,
                title TEXT NOT NULL,
                price REAL NOT NULL DEFAULT 0,
                paid_to TEXT NOT NULL DEFAULT '',
                payment_method TEXT NOT NULL DEFAULT 'Cash',
                receipt_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                linked_vat_purchase_id TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);

            -- 16. labour_rates
            CREATE TABLE IF NOT EXISTS labour_rates (
                id TEXT PRIMARY KEY,
                rate_type TEXT NOT NULL,
                unit TEXT NOT NULL,
                rate_amount REAL NOT NULL DEFAULT 0,
                effective_date TEXT DEFAULT '',
                description TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 17. labour_payments
            CREATE TABLE IF NOT EXISTS labour_payments (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                worker_name TEXT NOT NULL,
                labour_rate_id TEXT NOT NULL DEFAULT '',
                labour_rate_type TEXT NOT NULL DEFAULT '',
                quantity_or_units REAL NOT NULL DEFAULT 0,
                unit_rate REAL NOT NULL DEFAULT 0,
                total_amount REAL NOT NULL DEFAULT 0,
                payment_method TEXT NOT NULL DEFAULT 'Cash',
                voucher_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                week_start TEXT DEFAULT '',
                week_end TEXT DEFAULT '',
                items_json TEXT DEFAULT '[]',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_labour_payments_date ON labour_payments(date);

            -- 18. vat_purchases
            CREATE TABLE IF NOT EXISTS vat_purchases (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                supplier_name TEXT NOT NULL,
                supplier_tin TEXT DEFAULT '',
                invoice_no TEXT NOT NULL DEFAULT '',
                fs_no TEXT DEFAULT '',
                wht_fs_no TEXT DEFAULT '',
                material_or_service TEXT NOT NULL DEFAULT '',
                before_vat_amount REAL NOT NULL DEFAULT 0,
                vat_amount REAL NOT NULL DEFAULT 0,
                with_wht INTEGER NOT NULL DEFAULT 0,
                wht_amount REAL NOT NULL DEFAULT 0,
                total_amount REAL NOT NULL DEFAULT 0,
                payment_method TEXT DEFAULT '',
                payment_status TEXT DEFAULT 'Paid',
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 19. payroll_taxes
            CREATE TABLE IF NOT EXISTS payroll_taxes (
                id TEXT PRIMARY KEY,
                period TEXT NOT NULL,
                date TEXT NOT NULL,
                department_or_group TEXT NOT NULL,
                gross_salary REAL DEFAULT 0,
                total_payable REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'Declared & Unpaid',
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 20. tax_settlements
            CREATE TABLE IF NOT EXISTS tax_settlements (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                tax_type TEXT NOT NULL,
                tax_period TEXT NOT NULL DEFAULT '',
                amount_paid REAL NOT NULL DEFAULT 0,
                payment_method TEXT NOT NULL DEFAULT 'Cash',
                reference_no TEXT NOT NULL DEFAULT '',
                tax_office TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 21. manual_vat_sales
            CREATE TABLE IF NOT EXISTS manual_vat_sales (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                invoice_no TEXT NOT NULL,
                fs_no TEXT DEFAULT '',
                wht_fs_no TEXT DEFAULT '',
                customer_name TEXT NOT NULL,
                customer_tin TEXT DEFAULT '',
                before_vat_amount REAL NOT NULL DEFAULT 0,
                with_vat INTEGER NOT NULL DEFAULT 1,
                vat_amount REAL NOT NULL DEFAULT 0,
                with_wht INTEGER NOT NULL DEFAULT 0,
                wht_amount REAL NOT NULL DEFAULT 0,
                total_amount REAL NOT NULL DEFAULT 0,
                deposit_account TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 22. audit_logs
            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                action TEXT NOT NULL,
                module TEXT NOT NULL,
                details TEXT NOT NULL DEFAULT '',
                user TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE INDEX IF NOT EXISTS idx_audit_logs_ts ON audit_logs(timestamp);

            -- 23. internal_transfers
            CREATE TABLE IF NOT EXISTS internal_transfers (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                entry_type TEXT DEFAULT 'transfer',
                from_account TEXT NOT NULL,
                to_account TEXT NOT NULL,
                amount REAL NOT NULL DEFAULT 0,
                reference_no TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 24. pumice_transactions
            CREATE TABLE IF NOT EXISTS pumice_transactions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                type TEXT NOT NULL,
                quantity_trucks REAL NOT NULL DEFAULT 0,
                ref_id TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 25. proforma_invoices
            CREATE TABLE IF NOT EXISTS proforma_invoices (
                id TEXT PRIMARY KEY,
                proforma_no TEXT NOT NULL,
                date TEXT NOT NULL,
                valid_until TEXT DEFAULT '',
                customer_id TEXT DEFAULT '',
                customer_name TEXT NOT NULL,
                customer_phone TEXT DEFAULT '',
                customer_tin TEXT DEFAULT '',
                delivery_location TEXT DEFAULT '',
                items_json TEXT NOT NULL DEFAULT '[]',
                subtotal_excl_vat REAL NOT NULL DEFAULT 0,
                total_vat_15 REAL NOT NULL DEFAULT 0,
                grand_total_inc_vat REAL NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 26. official_letters
            CREATE TABLE IF NOT EXISTS official_letters (
                id TEXT PRIMARY KEY,
                ref_no TEXT NOT NULL,
                date TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT 'am',
                font_size INTEGER NOT NULL DEFAULT 14,
                is_blank INTEGER DEFAULT 0,
                recipient_name TEXT DEFAULT '',
                recipient_organization TEXT DEFAULT '',
                subject TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 27. supply_agreements
            CREATE TABLE IF NOT EXISTS supply_agreements (
                id TEXT PRIMARY KEY,
                contract_no TEXT NOT NULL,
                date TEXT NOT NULL,
                customer_id TEXT DEFAULT '',
                customer_name TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                updated_at TEXT DEFAULT '',
                raw_json TEXT NOT NULL DEFAULT '{}'
            );

            -- 28. kv_store
            CREATE TABLE IF NOT EXISTS kv_store (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            );
        ");

        foreach (var tableName in CoreTableNames)
        {
            EnsureColumnExists(conn, tx, tableName, "raw_json", "TEXT NOT NULL DEFAULT '{}'");
        }
        EnsureColumnExists(conn, tx, "orders", "items_json", "TEXT DEFAULT '[]'");
        EnsureColumnExists(conn, tx, "orders", "dispatches_json", "TEXT DEFAULT '[]'");
        EnsureColumnExists(conn, tx, "sales", "items_json", "TEXT DEFAULT '[]'");
        EnsureColumnExists(conn, tx, "labour_payments", "items_json", "TEXT DEFAULT '[]'");
        EnsureColumnExists(conn, tx, "company_settings", "raw_json", "TEXT NOT NULL DEFAULT '{}'");

        ApplyLookupIndexes(conn, tx);

        using (var migCmd = conn.CreateCommand())
        {
            migCmd.Transaction = tx;
            migCmd.CommandText = @"
                INSERT OR IGNORE INTO schema_migrations (version, applied_at)
                VALUES (@version, @applied_at);";
            migCmd.Parameters.AddWithValue("@version", CurrentSchemaVersion);
            migCmd.Parameters.AddWithValue("@applied_at", DateTime.UtcNow.ToString("O"));
            migCmd.ExecuteNonQuery();
        }

        tx.Commit();
    }

    private static void ApplyLookupIndexes(SqliteConnection conn, SqliteTransaction tx)
    {
        ExecuteNonQuery(conn, tx, @"
            -- Customers: case-insensitive name, phone, TIN
            CREATE INDEX IF NOT EXISTS idx_customers_name_nocase ON customers(name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
            CREATE INDEX IF NOT EXISTS idx_customers_tin ON customers(tin);

            -- Orders: customer name, order number, linked invoice, created timestamp
            CREATE INDEX IF NOT EXISTS idx_orders_customer_name ON orders(customer_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_orders_number ON orders(order_number);
            CREATE INDEX IF NOT EXISTS idx_orders_sale_invoice_no ON orders(sale_invoice_no);
            CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);

            -- Productions: timestamp, machine, block type
            CREATE INDEX IF NOT EXISTS idx_productions_created_at ON productions(created_at);
            CREATE INDEX IF NOT EXISTS idx_productions_machine ON productions(machine_id);
            CREATE INDEX IF NOT EXISTS idx_productions_hcb_type ON productions(hcb_type_id);

            -- Sales: invoice dates, invoice/FS numbers, customer name, created timestamp
            CREATE INDEX IF NOT EXISTS idx_sales_invoice_no ON sales(invoice_no);
            CREATE INDEX IF NOT EXISTS idx_sales_fs_no ON sales(fs_no);
            CREATE INDEX IF NOT EXISTS idx_sales_wht_fs_no ON sales(wht_fs_no);
            CREATE INDEX IF NOT EXISTS idx_sales_tax_invoice_date ON sales(tax_invoice_date);
            CREATE INDEX IF NOT EXISTS idx_sales_customer_name ON sales(customer_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_sales_customer_date ON sales(customer_id, date DESC);
            CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);

            -- Customer Payments & Receipts: receipt timestamp, batch, reference numbers
            CREATE INDEX IF NOT EXISTS idx_payments_created_at ON payments(created_at);
            CREATE INDEX IF NOT EXISTS idx_payments_batch ON payments(batch_id);
            CREATE INDEX IF NOT EXISTS idx_payments_ref_no ON payments(reference_no);
            CREATE INDEX IF NOT EXISTS idx_payments_ref_number ON payments(reference_number);

            -- Material & Pumice Purchases: supplier/owner name, status, timestamp
            CREATE INDEX IF NOT EXISTS idx_material_purchases_supplier ON material_purchases(supplier_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_material_purchases_status ON material_purchases(payment_status);
            CREATE INDEX IF NOT EXISTS idx_material_purchases_created_at ON material_purchases(created_at);

            CREATE INDEX IF NOT EXISTS idx_pumice_purchases_owner ON pumice_purchases(owner_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_pumice_purchases_status ON pumice_purchases(payment_status);
            CREATE INDEX IF NOT EXISTS idx_pumice_purchases_created_at ON pumice_purchases(created_at);

            -- Supplier Payments: supplier name, purchase link, receipt timestamp, reference
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments(supplier_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_purchase ON supplier_payments(purchase_id);
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_batch ON supplier_payments(batch_id);
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_ref_no ON supplier_payments(reference_no);
            CREATE INDEX IF NOT EXISTS idx_supplier_payments_created_at ON supplier_payments(created_at);

            -- Cement & HCB Inventory Transactions
            CREATE INDEX IF NOT EXISTS idx_cement_tx_ref ON cement_transactions(ref_id);
            CREATE INDEX IF NOT EXISTS idx_cement_tx_created_at ON cement_transactions(created_at);
            CREATE INDEX IF NOT EXISTS idx_cement_other_uses_date ON cement_other_uses(date);
            CREATE INDEX IF NOT EXISTS idx_cement_other_uses_created_at ON cement_other_uses(created_at);
            CREATE INDEX IF NOT EXISTS idx_hcb_tx_type_date ON hcb_transactions(hcb_type_id, date);
            CREATE INDEX IF NOT EXISTS idx_hcb_tx_ref ON hcb_transactions(ref_id);
            CREATE INDEX IF NOT EXISTS idx_hcb_tx_created_at ON hcb_transactions(created_at);

            -- Expenses & Labour Payments: receipt no, voucher no, worker name, timestamps
            CREATE INDEX IF NOT EXISTS idx_expenses_type ON expenses(expense_type);
            CREATE INDEX IF NOT EXISTS idx_expenses_receipt_no ON expenses(receipt_no);
            CREATE INDEX IF NOT EXISTS idx_expenses_created_at ON expenses(created_at);
            CREATE INDEX IF NOT EXISTS idx_labour_payments_worker ON labour_payments(worker_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_labour_payments_voucher ON labour_payments(voucher_no);
            CREATE INDEX IF NOT EXISTS idx_labour_payments_created_at ON labour_payments(created_at);

            -- Tax & VAT Ledgers: invoice dates, invoice/FS numbers, supplier/customer names
            CREATE INDEX IF NOT EXISTS idx_vat_purchases_date ON vat_purchases(date);
            CREATE INDEX IF NOT EXISTS idx_vat_purchases_supplier ON vat_purchases(supplier_name COLLATE NOCASE);
            CREATE INDEX IF NOT EXISTS idx_vat_purchases_invoice_no ON vat_purchases(invoice_no);
            CREATE INDEX IF NOT EXISTS idx_vat_purchases_fs_no ON vat_purchases(fs_no);

            CREATE INDEX IF NOT EXISTS idx_payroll_taxes_date ON payroll_taxes(date);
            CREATE INDEX IF NOT EXISTS idx_payroll_taxes_period ON payroll_taxes(period);

            CREATE INDEX IF NOT EXISTS idx_tax_settlements_date ON tax_settlements(date);
            CREATE INDEX IF NOT EXISTS idx_tax_settlements_type ON tax_settlements(tax_type);
            CREATE INDEX IF NOT EXISTS idx_tax_settlements_ref_no ON tax_settlements(reference_no);

            CREATE INDEX IF NOT EXISTS idx_manual_vat_sales_date ON manual_vat_sales(date);
            CREATE INDEX IF NOT EXISTS idx_manual_vat_sales_invoice_no ON manual_vat_sales(invoice_no);
            CREATE INDEX IF NOT EXISTS idx_manual_vat_sales_fs_no ON manual_vat_sales(fs_no);
            CREATE INDEX IF NOT EXISTS idx_manual_vat_sales_customer_name ON manual_vat_sales(customer_name COLLATE NOCASE);

            -- Audit Logs, Transfers & Pumice Transactions
            CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module);
            CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
            CREATE INDEX IF NOT EXISTS idx_internal_transfers_date ON internal_transfers(date);
            CREATE INDEX IF NOT EXISTS idx_internal_transfers_created_at ON internal_transfers(created_at);
            CREATE INDEX IF NOT EXISTS idx_pumice_tx_date ON pumice_transactions(date);
            CREATE INDEX IF NOT EXISTS idx_pumice_tx_ref ON pumice_transactions(ref_id);
            CREATE INDEX IF NOT EXISTS idx_pumice_tx_created_at ON pumice_transactions(created_at);

            -- Proforma Invoices, Official Letters & Supply Agreements
            CREATE INDEX IF NOT EXISTS idx_proforma_date ON proforma_invoices(date);
            CREATE INDEX IF NOT EXISTS idx_proforma_no ON proforma_invoices(proforma_no);
            CREATE INDEX IF NOT EXISTS idx_proforma_customer_id ON proforma_invoices(customer_id);
            CREATE INDEX IF NOT EXISTS idx_proforma_customer_name ON proforma_invoices(customer_name COLLATE NOCASE);

            CREATE INDEX IF NOT EXISTS idx_official_letters_date ON official_letters(date);
            CREATE INDEX IF NOT EXISTS idx_official_letters_ref_no ON official_letters(ref_no);
            CREATE INDEX IF NOT EXISTS idx_official_letters_recipient ON official_letters(recipient_name COLLATE NOCASE);

            CREATE INDEX IF NOT EXISTS idx_supply_agreements_date ON supply_agreements(date);
            CREATE INDEX IF NOT EXISTS idx_supply_agreements_contract_no ON supply_agreements(contract_no);
            CREATE INDEX IF NOT EXISTS idx_supply_agreements_customer_id ON supply_agreements(customer_id);
            CREATE INDEX IF NOT EXISTS idx_supply_agreements_customer_name ON supply_agreements(customer_name COLLATE NOCASE);
        ");
    }

    private static void ExecuteNonQuery(SqliteConnection conn, SqliteTransaction tx, string sql)
    {
        using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    private static void EnsureColumnExists(
        SqliteConnection conn,
        SqliteTransaction tx,
        string tableName,
        string columnName,
        string columnDefinition)
    {
        var existingCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var pragma = conn.CreateCommand())
        {
            pragma.Transaction = tx;
            pragma.CommandText = $"PRAGMA table_info([{tableName}]);";
            using var reader = pragma.ExecuteReader();
            while (reader.Read())
            {
                existingCols.Add(reader.GetString(1));
            }
        }

        if (!existingCols.Contains(columnName))
        {
            using var alter = conn.CreateCommand();
            alter.Transaction = tx;
            alter.CommandText = $"ALTER TABLE [{tableName}] ADD COLUMN [{columnName}] {columnDefinition};";
            alter.ExecuteNonQuery();
        }
    }
}
