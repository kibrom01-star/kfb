import { useMemo } from "react";
import { useData } from "../context/DataContext";
import { useRole } from "../context/RoleContext";
import { formatCurrency, formatDate, toGdnDocumentNumber } from "./format";

export interface GlobalSearchHit {
  id: string;
  category: "Page" | "Customer" | "Order" | "Sale / GDN" | "Proforma" | "Letter" | "Agreement";
  title: string;
  subtitle: string;
  meta?: string;
  route: string;
  state?: Record<string, unknown>;
}

const SCREEN_PAGES: Array<{ title: string; subtitle: string; route: string; keywords: string }> = [
  { title: "Dashboard", subtitle: "Overview, daily production, cash & revenue KPIs", route: "/dashboard", keywords: "home summary kpi today" },
  { title: "Orders & Dispatch", subtitle: "Customer orders, trip dispatches & stock queue", route: "/orders", keywords: "orders dispatch trips contract" },
  { title: "Dispatches", subtitle: "Truck dispatches & delivery notes", route: "/dispatches", keywords: "gdn dispatch truck delivery" },
  { title: "Sales & Direct Invoices", subtitle: "Direct sales, cash & credit invoices", route: "/sales", keywords: "sales invoice fs receipt payment" },
  { title: "Production Logs", subtitle: "Daily panels, good blocks & cement consumption", route: "/production", keywords: "production m1 m2 panels blocks" },
  { title: "Machines", subtitle: "Block machine fleet & efficiency stats", route: "/machines", keywords: "machines m1 m2 output" },
  { title: "HCB Stock", subtitle: "Finished concrete blocks inventory by type", route: "/hcb-stock", keywords: "hcb stock blocks yard" },
  { title: "Proforma Invoices", subtitle: "Quotations & 15% VAT offers", route: "/proforma", keywords: "proforma quote offer vat" },
  { title: "Official Letters & Agreements", subtitle: "Formal Amharic/English letters & supply agreements", route: "/letters", keywords: "letters agreement contract" },
  { title: "Customer Ledger", subtitle: "Customer balances, credit & payments", route: "/customers", keywords: "customers credit balance ledger plate" },
  { title: "Material Purchase", subtitle: "Cement, aggregate & raw material purchases", route: "/material-purchase", keywords: "cement aggregate supplier purchase" },
  { title: "Pumice Purchase", subtitle: "Pumice trips & vendor ledger", route: "/pumice-purchase", keywords: "pumice vendor trips truck" },
  { title: "Material Stock", subtitle: "Cement & pumice warehouse stock ledger", route: "/material-stock", keywords: "stock cement pumice inventory bags trucks" },
  { title: "Rec & Pay", subtitle: "Receipts, payments & cash register", route: "/receipts-payments", keywords: "receipts payments cash transfer" },
  { title: "Expenses", subtitle: "Operating & factory expense records", route: "/expenses", keywords: "expenses fuel maintenance rent" },
  { title: "Tax & VAT Ledger", subtitle: "Output VAT, input VAT, WHT & settlements", route: "/tax-ledger", keywords: "tax vat wht erca payroll" },
  { title: "Cement Other Use", subtitle: "Non-production cement usage log", route: "/cement-other-use", keywords: "cement other use foundation" },
  { title: "Labour Payment", subtitle: "Piece-rate wages & crew payroll", route: "/labour-payment", keywords: "labour wages payroll operator crew" },
  { title: "Bank Statement & Cash Book", subtitle: "Bank accounts, cash on hand & internal transfers", route: "/bank-statement", keywords: "bank statement cash book transfer deposit" },
  { title: "Financial Reports", subtitle: "P&L, receivables, payables & stock valuation", route: "/reports", keywords: "reports analytics profit loss" },
  { title: "Price Calculator", subtitle: "Cost breakdown & margin pricing calculator", route: "/price-calculator", keywords: "price cost margin calculator" },
  { title: "Settings", subtitle: "Company info, banks, thresholds, PIN & backups", route: "/settings", keywords: "settings backup restore pin security thresholds" },
];

export function useGlobalSearchHits(query: string, limit = 16): GlobalSearchHit[] {
  const { canAccessRoute } = useRole();
  const {
    customers = [],
    orders = [],
    sales = [],
    proformaInvoices = [],
    officialLetters = [],
    supplyAgreements = [],
  } = useData();

  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits: GlobalSearchHit[] = [];

    SCREEN_PAGES.forEach((p) => {
      if (!canAccessRoute(p.route)) return;
      if (!q || `${p.title} ${p.subtitle} ${p.keywords}`.toLowerCase().includes(q)) {
        hits.push({
          id: `page-${p.route}`,
          category: "Page",
          title: p.title,
          subtitle: p.subtitle,
          route: p.route,
        });
      }
    });

    if (q) {
      if (canAccessRoute("/customers")) {
        customers.forEach((c) => {
          const hay = `${c.name} ${c.phone || ""} ${c.tin || ""} ${c.address || ""} ${c.truck_plate || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `cust-${c.id}`,
              category: "Customer",
              title: c.name,
              subtitle:
                [c.phone, c.truck_plate ? `Plate: ${c.truck_plate}` : "", c.tin ? `TIN: ${c.tin}` : "", c.address]
                  .filter(Boolean)
                  .join(" · ") || "Customer profile",
              route: "/customers",
            });
          }
        });
      }

      if (canAccessRoute("/orders")) {
        orders.forEach((o) => {
          const hay = `${o.order_number} ${o.customer_name} ${o.customer_phone || ""} ${o.delivery_location || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `ord-${o.id}`,
              category: "Order",
              title: `${o.order_number} — ${o.customer_name}`,
              subtitle: `${o.quantity.toLocaleString()} blocks · ${o.status.replace(/_/g, " ")}${o.delivery_location ? ` · ${o.delivery_location}` : ""}`,
              meta: o.created_at ? formatDate(o.created_at.slice(0, 10)) : undefined,
              route: "/orders",
            });
          }
        });
      }

      if (canAccessRoute("/sales")) {
        sales.forEach((s) => {
          const gdn = toGdnDocumentNumber(s.invoice_no);
          const hay = `${gdn} ${s.invoice_no} ${s.fs_no || ""} ${s.customer_name} ${s.delivery_location || ""} ${s.truck_plate || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `sale-${s.id}`,
              category: "Sale / GDN",
              title: `${gdn || s.invoice_no} — ${s.customer_name}`,
              subtitle: [
                s.fs_no ? `FS: ${s.fs_no}` : "",
                `${s.quantity.toLocaleString()} blocks`,
                formatCurrency(s.total_price),
              ]
                .filter(Boolean)
                .join(" · "),
              meta: formatDate(s.date),
              route: "/sales",
            });
          }
        });
      }

      if (canAccessRoute("/proforma")) {
        proformaInvoices.forEach((pro) => {
          const hay = `${pro.proforma_no} ${pro.customer_name} ${pro.customer_phone || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `pro-${pro.id}`,
              category: "Proforma",
              title: `${pro.proforma_no} — ${pro.customer_name}`,
              subtitle: `${pro.items.length} item(s) · ${formatCurrency(pro.grand_total_inc_vat)}`,
              meta: formatDate(pro.date),
              route: "/proforma",
            });
          }
        });
      }

      if (canAccessRoute("/letters")) {
        officialLetters.forEach((ltr) => {
          const hay = `${ltr.ref_no} ${ltr.subject} ${ltr.recipient_name || ""} ${ltr.recipient_organization || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `ltr-${ltr.id}`,
              category: "Letter",
              title: `${ltr.ref_no} — ${ltr.subject}`,
              subtitle: ltr.recipient_organization || ltr.recipient_name || "Official Letter",
              meta: formatDate(ltr.date),
              route: "/letters",
            });
          }
        });

        supplyAgreements.forEach((ag) => {
          const hay = `${ag.contract_no} ${ag.customer_name || ""} ${ag.delivery_location || ""}`.toLowerCase();
          if (hay.includes(q)) {
            hits.push({
              id: `ag-${ag.id}`,
              category: "Agreement",
              title: `${ag.contract_no} — ${ag.customer_name || "Agreement"}`,
              subtitle: ag.delivery_location || "HCB Supply Agreement",
              meta: formatDate(ag.date),
              route: "/letters",
              state: { openTab: "agreement" },
            });
          }
        });
      }
    }

    return hits.slice(0, limit);
  }, [query, limit, canAccessRoute, customers, orders, sales, proformaInvoices, officialLetters, supplyAgreements]);
}
