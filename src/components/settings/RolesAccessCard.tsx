import React, { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  MODULE_AREAS,
  ROLE_DEFINITIONS,
  RoleAvatar,
  RoleIcon,
  useRole,
  type ModuleAreaGroup,
  type ModuleAreaId,
  type UserRole,
} from "../../context/RoleContext";
import { notifyError, notifySuccess } from "../../lib/notify";
import { Button } from "../common/Button";

interface RolesAccessCardProps {
  ownerPin?: string;
  managerName?: string;
  cashierName?: string;
  onSaveStaffNames?: (names: { manager_name: string; cashier_name: string }) => void;
}

export function RolesAccessCard({
  ownerPin,
  managerName = "",
  cashierName = "",
  onSaveStaffNames,
}: RolesAccessCardProps) {
  const {
    role,
    cashierModules,
    setCashierModuleAccess,
    resetCashierModules,
    openSwitcher,
  } = useRole();

  const [managerNameInput, setManagerNameInput] = useState(managerName);
  const [cashierNameInput, setCashierNameInput] = useState(cashierName);

  useEffect(() => {
    setManagerNameInput(managerName);
  }, [managerName]);

  useEffect(() => {
    setCashierNameInput(cashierName);
  }, [cashierName]);

  const isManager = role === "manager";
  const enabledCount = MODULE_AREAS.filter((m) => cashierModules[m.id]).length;
  const pageGroups: ModuleAreaGroup[] = [
    "Overview",
    "Operations & Materials",
    "Finance & Insights",
    "System",
  ];

  const handleSaveNames = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) {
      notifyError("Only Manager can update staff profile names.");
      return;
    }
    onSaveStaffNames?.({
      manager_name: managerNameInput.trim(),
      cashier_name: cashierNameInput.trim(),
    });
    notifySuccess("Manager & Cashier profile names saved.");
  };

  const handleToggle = (moduleId: ModuleAreaId, nextValue: boolean, label: string) => {
    if (!isManager) {
      notifyError("Only Manager can change Cashier page access.");
      return;
    }
    setCashierModuleAccess(moduleId, nextValue);
    notifySuccess(`${label}: ${nextValue ? "Enabled" : "Hidden"} for Cashier.`);
  };

  const handleReset = () => {
    if (!isManager) {
      notifyError("Only Manager can reset Cashier page access.");
      return;
    }
    resetCashierModules();
    notifySuccess("Cashier page access reset to defaults.");
  };

  const activeStaffName = (role === "manager" ? managerName : cashierName).trim();

  return (
    <div id="staff-roles" className="app-card p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-900/10 pb-3.5">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {isManager ? "Staff Roles, Profiles & Access Control" : "Staff Roles & Profile"}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {isManager
              ? "Set Manager and Cashier profile names and control which individual pages Cashier can access."
              : "View your active staff profile and switch roles."}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <RoleAvatar role={role} name={activeStaffName} className="w-6 h-6 border border-slate-900/15" />
            <span>
              Active: {activeStaffName ? `${activeStaffName} (${ROLE_DEFINITIONS[role].label})` : ROLE_DEFINITIONS[role].label}
            </span>
          </div>
          <Button type="button" variant="outline" onClick={openSwitcher} className="text-xs font-semibold">
            Switch Role
          </Button>
        </div>
      </div>

      {/* Role Cards with Male Manager & Female Cashier Profiles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {(["manager", "cashier"] as UserRole[]).map((id) => {
          const meta = ROLE_DEFINITIONS[id];
          const isActive = role === id;
          const isManagerPinSet = id === "manager" && Boolean(ownerPin);
          const staffName = (id === "manager" ? managerName : cashierName).trim();
          const profileLabel = id === "manager" ? "Male Profile" : "Female Profile";
          return (
            <div
              key={id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                isActive
                  ? "border-slate-900/25 bg-white/80 shadow-sm"
                  : "border-white/80 bg-white/50"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <RoleAvatar
                      role={id}
                      name={staffName}
                      className="w-11 h-11 border border-slate-900/15 shadow-sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-slate-900">
                        <RoleIcon role={id} className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-sm font-bold truncate">
                          {staffName || meta.label}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-slate-500">
                        {meta.label} · {profileLabel}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 shrink-0">
                    {isActive ? "Current" : id === "cashier" ? "No PIN" : isManagerPinSet ? "PIN set" : "Open"}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">{meta.allowedSummary}</p>
              </div>
              {id === "manager" ? (
                <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-900/8">
                  {isManager
                    ? "Manager controls Cashier page access below. Manager PIN is managed in the Security PIN section."
                    : "Manager PIN is required to switch to Manager."}
                </p>
              ) : (
                <p className="text-[11px] font-medium text-emerald-700 pt-2 border-t border-slate-900/8">
                  {isManager
                    ? `No PIN required for Cashier — switching is always instant (${enabledCount} of ${MODULE_AREAS.length} pages enabled).`
                    : "No PIN required for Cashier — switching is always instant."}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Staff Profile Names Form (Manager only) */}
      {onSaveStaffNames && (
        <form
          onSubmit={handleSaveNames}
          className="rounded-xl border border-slate-900/10 bg-white/45 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-800">Manager &amp; Cashier Names</p>
              <p className="text-[11px] text-slate-500">
                Shown in the top-bar profile menu, sidebar switcher, and role selector.
              </p>
            </div>
            {isManager && (
              <Button type="submit" size="sm" className="text-xs font-bold cursor-pointer">
                Save Profile Names
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="app-label" htmlFor="staff-manager-name">
                Manager Name (Male Profile)
              </label>
              <input
                id="staff-manager-name"
                type="text"
                disabled={!isManager}
                value={managerNameInput}
                onChange={(e) => setManagerNameInput(e.target.value)}
                placeholder="Enter manager name..."
                className="app-input font-semibold disabled:opacity-65"
              />
            </div>
            <div>
              <label className="app-label" htmlFor="staff-cashier-name">
                Cashier Name (Female Profile)
              </label>
              <input
                id="staff-cashier-name"
                type="text"
                disabled={!isManager}
                value={cashierNameInput}
                onChange={(e) => setCashierNameInput(e.target.value)}
                placeholder="Enter cashier name..."
                className="app-input font-semibold disabled:opacity-65"
              />
            </div>
          </div>
        </form>
      )}

      {/* Interactive Page-by-Page Access Matrix — strictly hidden from Cashier */}
      {isManager && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <p className="text-xs font-bold text-slate-800">Cashier Page Access</p>
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                ({enabledCount} of {MODULE_AREAS.length} pages)
              </span>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-950 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Reset Defaults
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-900/10 rounded-xl bg-white/40">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-white/55 border-b border-slate-900/10 text-slate-600">
                  <th className="px-3.5 py-2.5 font-semibold">Page</th>
                  <th className="px-3.5 py-2.5 font-semibold text-center w-24">Manager</th>
                  <th className="px-3.5 py-2.5 font-semibold text-center w-36">Cashier Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/6">
                {pageGroups.map((groupName) => {
                  const groupPages = MODULE_AREAS.filter((area) => area.group === groupName);
                  return (
                    <React.Fragment key={groupName}>
                      <tr className="bg-slate-100/60 dark:bg-white/5">
                        <td
                          colSpan={3}
                          className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"
                        >
                          {groupName}
                        </td>
                      </tr>
                      {groupPages.map((area) => {
                        const enabled = cashierModules[area.id];
                        return (
                          <tr key={area.id} className="hover:bg-white/55 transition-colors">
                            <td className="px-3.5 py-2.5">
                              <div className="font-semibold text-slate-800">{area.label}</div>
                              <div className="text-[11px] text-slate-500">{area.description}</div>
                            </td>
                            <td className="px-3.5 py-2.5 text-center font-semibold text-emerald-700">
                              Full
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center justify-center">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={enabled}
                                  aria-label={`Toggle ${area.label} access for Cashier`}
                                  onClick={() => handleToggle(area.id, !enabled, area.label)}
                                  className="inline-flex items-center gap-2 cursor-pointer"
                                >
                                  <span
                                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors ${
                                      enabled
                                        ? "bg-emerald-600 border-emerald-700/20"
                                        : "bg-slate-200 border-slate-300"
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform mt-[1px] ${
                                        enabled ? "translate-x-[17px]" : "translate-x-[1px]"
                                      }`}
                                    />
                                  </span>
                                  <span
                                    className={`text-[11px] font-semibold w-14 text-left ${
                                      enabled ? "text-emerald-700" : "text-slate-400"
                                    }`}
                                  >
                                    {enabled ? "Allowed" : "Hidden"}
                                  </span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}

                {/* Manager-only system safeguards */}
                <tr className="bg-slate-50/40">
                  <td className="px-3.5 py-2.5">
                    <div className="font-semibold text-slate-700">Backups, Deletes &amp; Security PIN</div>
                    <div className="text-[11px] text-slate-500">
                      Protected system actions reserved for Manager
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-center font-semibold text-emerald-700">Full</td>
                  <td className="px-3.5 py-2.5 text-center font-semibold text-slate-400">
                    Manager Only
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
