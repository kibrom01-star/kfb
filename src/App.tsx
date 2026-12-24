import React, { Suspense } from "react";
import { HashRouter, Routes, Route, Navigate } from "react-router-dom";
import { DataProvider, useData } from "./context/DataContext";
import { LanguageProvider } from "./context/LanguageContext";
import { RoleProvider } from "./context/RoleContext";
import { Layout } from "./components/layout/Layout";
import { ToastContainer } from "./components/common/ToastContainer";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { PopupResizeManager } from "./components/common/PopupResizeManager";
import { PWAUpdatePrompt } from "./components/common/PWAUpdatePrompt";
import { SplashScreen } from "./components/common/SplashScreen";
import { AuthProvider } from "./context/AuthContext";
import { AuthModal } from "./components/auth/AuthModal";
import type { UnifiedReportTab } from "./components/finance/FinancialSummaryView";
import {
  APP_THEME_CHANGE_EVENT,
  DESKTOP_MEDIA_QUERY,
  applyAppTheme,
  getCurrentDeviceProfile,
  getStoredDeviceTheme,
} from "./lib/theme";
import { useAmountsHidden } from "./lib/format";

// Eagerly load core dashboard view
import { Dashboard } from "./components/dashboard/Dashboard";

// Resilient lazy-load helper that retries dynamic imports if network or server restarted
function lazyWithRetry<P = Record<string, never>>(
  factory: () => Promise<any>,
  exportName?: string
): React.LazyExoticComponent<React.ComponentType<P>> {
  return React.lazy<React.ComponentType<P>>(async () => {
    try {
      const module = await factory();
      const comp = (exportName ? module[exportName] : module.default || module) as React.ComponentType<P>;
      return { default: comp };
    } catch (err: any) {
      console.warn("Retrying dynamic module load...", err);
      try {
        await new Promise((res) => setTimeout(res, 350));
        const module = await factory();
        const comp = (exportName ? module[exportName] : module.default || module) as React.ComponentType<P>;
        return { default: comp };
      } catch (retryErr) {
        const key = "app_chunk_reload";
        const lastReload = sessionStorage.getItem(key);
        if (!lastReload || Date.now() - Number(lastReload) > 10000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
        throw retryErr;
      }
    }
  });
}

// Lazy-load internal business modules with resilient retry
const ProductionView = lazyWithRetry(() => import("./components/operations/ProductionView"), "ProductionView");
const MachinesView = lazyWithRetry(() => import("./components/operations/MachinesView"), "MachinesView");
const HcbStockView = lazyWithRetry(() => import("./components/operations/HcbStockView"), "HcbStockView");
const SalesView = lazyWithRetry(() => import("./components/operations/SalesView"), "SalesView");
const ProformaInvoicesView = lazyWithRetry(() => import("./components/operations/ProformaInvoicesView"), "ProformaInvoicesView");
const OfficialLettersView = lazyWithRetry(() => import("./components/operations/OfficialLettersView"), "OfficialLettersView");
const OrdersManagementView = lazyWithRetry(() => import("./components/operations/OrdersManagementView"), "OrdersManagementView");
const DispatchesView = lazyWithRetry(() => import("./components/operations/DispatchesView"), "DispatchesView");
const CustomersView = lazyWithRetry(() => import("./components/operations/CustomersView"), "CustomersView");
const MaterialPurchaseView = lazyWithRetry(() => import("./components/materials/MaterialPurchaseView"), "MaterialPurchaseView");
const PumicePurchaseView = lazyWithRetry(() => import("./components/materials/PumicePurchaseView"), "PumicePurchaseView");
const MaterialStockView = lazyWithRetry(() => import("./components/materials/MaterialStockView"), "MaterialStockView");
const ExpensesView = lazyWithRetry(() => import("./components/finance/ExpensesView"), "ExpensesView");
const ReceiptsPaymentsView = lazyWithRetry(() => import("./components/finance/ReceiptsPaymentsView"), "ReceiptsPaymentsView");
const TaxLedgerView = lazyWithRetry(() => import("./components/finance/TaxLedgerView"), "TaxLedgerView");
const LabourPayrollView = lazyWithRetry(() => import("./components/finance/LabourPayrollView"), "LabourPayrollView");
const CementOtherUseView = lazyWithRetry(() => import("./components/finance/CementOtherUseView"), "CementOtherUseView");
const FinancialSummaryView = lazyWithRetry<{ defaultTab?: UnifiedReportTab }>(() => import("./components/finance/FinancialSummaryView"), "FinancialSummaryView");
const PriceCalculatorView = lazyWithRetry(() => import("./components/finance/PriceCalculatorView"), "PriceCalculatorView");
const SettingsView = lazyWithRetry(() => import("./components/settings/SettingsView"), "SettingsView");

function AppContent() {
  const { isDataLoaded } = useData();
  const amountsHidden = useAmountsHidden();

  React.useEffect(() => {
    document.documentElement.setAttribute("data-hide-amounts", String(amountsHidden));
  }, [amountsHidden]);

  React.useEffect(() => {
    const syncModalLock = () => {
      const hasPopup = Boolean(
        document.querySelector(
          '.glass-popup:not(.glass-dropdown-panel), .print-modal-backdrop, div.fixed.inset-0[class*="bg-black"]'
        )
      );
      document.documentElement.classList.toggle("modal-scroll-locked", hasPopup);
      document.body.classList.toggle("modal-scroll-locked", hasPopup);
    };
    syncModalLock();
    const observer = new MutationObserver(syncModalLock);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        (target.classList.contains("fixed") && (target.classList.contains("inset-0") || target.classList.contains("bg-black"))) ||
        target.classList.contains("print-modal-backdrop")
      ) {
        const popupContent = target.querySelector(".glass-popup, .print-modal-content") || target.firstElementChild;
        if (popupContent && !popupContent.contains(e.target as Node)) {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          const closeBtn = target.querySelector<HTMLButtonElement>("button[aria-label='Close'], button.modal-close, button.close-btn");
          if (closeBtn) closeBtn.click();
        }
      }
    };
    document.addEventListener("click", handleGlobalClick);

    return () => {
      observer.disconnect();
      document.removeEventListener("click", handleGlobalClick);
      document.documentElement.classList.remove("modal-scroll-locked");
      document.body.classList.remove("modal-scroll-locked");
    };
  }, []);

  return (
    <HashRouter>
      <Routes>
        <Route
          path="/*"
          element={
            <Layout>
              <ErrorBoundary fallbackTitle="Module Error">
                <Suspense fallback={null}>
                  <Routes>
                    <Route path="/" element={<Navigate to="/dashboard" replace />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/orders" element={<OrdersManagementView />} />
                    <Route path="/orders-manage" element={<OrdersManagementView />} />
                    <Route path="/dispatches" element={<DispatchesView />} />
                    <Route path="/production" element={<ProductionView />} />
                    <Route path="/machines" element={<MachinesView />} />
                    <Route path="/hcb-stock" element={<HcbStockView />} />
                    <Route path="/sales" element={<SalesView />} />
                    <Route path="/proforma" element={<ProformaInvoicesView />} />
                    <Route path="/letters" element={<OfficialLettersView />} />
                    <Route path="/customers" element={<CustomersView />} />
                    <Route path="/customer-ledger" element={<CustomersView />} />
                    <Route path="/material-purchase" element={<MaterialPurchaseView />} />
                    <Route path="/pumice-purchase" element={<PumicePurchaseView />} />
                    <Route path="/material-stock" element={<MaterialStockView />} />
                    <Route path="/expenses" element={<ExpensesView />} />
                    <Route path="/receipts-payments" element={<ReceiptsPaymentsView />} />
                    <Route path="/tax-ledger" element={<TaxLedgerView />} />
                    <Route path="/cement-other-use" element={<CementOtherUseView />} />
                    <Route path="/labour-rates" element={<LabourPayrollView />} />
                    <Route path="/labour-payment" element={<LabourPayrollView />} />
                    <Route path="/reports" element={<FinancialSummaryView />} />
                    <Route path="/weekly-report" element={<Navigate to="/reports?period=weekly" replace />} />
                    <Route path="/monthly-report" element={<Navigate to="/reports?period=monthly" replace />} />
                    <Route path="/term-report" element={<Navigate to="/reports?period=term" replace />} />
                    <Route path="/yearly-report" element={<Navigate to="/reports?period=yearly" replace />} />
                    <Route path="/bank-statement" element={<FinancialSummaryView defaultTab="bank-statement" />} />
                    <Route path="/price-calculator" element={<PriceCalculatorView />} />
                    <Route path="/settings" element={<SettingsView />} />
                    <Route path="*" element={<Navigate to="/dashboard" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </Layout>
          }
        />
      </Routes>
      <ToastContainer />
      <PWAUpdatePrompt />
      <AuthModal />
      <PopupResizeManager />
      <SplashScreen ready={isDataLoaded} />
    </HashRouter>
  );
}

export default function App() {
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const sync = () => {
      applyAppTheme(getStoredDeviceTheme(getCurrentDeviceProfile()));
    };
    sync();
    window.addEventListener(APP_THEME_CHANGE_EVENT, sync);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => {
        mq.removeEventListener("change", sync);
        window.removeEventListener(APP_THEME_CHANGE_EVENT, sync);
      };
    }
    mq.addListener?.(sync);
    return () => {
      mq.removeListener?.(sync);
      window.removeEventListener(APP_THEME_CHANGE_EVENT, sync);
    };
  }, []);

  return (
    <LanguageProvider>
      <RoleProvider>
        <AuthProvider>
          <DataProvider>
            <AppContent />
          </DataProvider>
        </AuthProvider>
      </RoleProvider>
    </LanguageProvider>
  );
}
