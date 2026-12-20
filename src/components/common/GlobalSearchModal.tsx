import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGlobalSearchHits, type GlobalSearchHit } from "../../lib/globalSearch";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

type SearchHit = GlobalSearchHit;

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 15);
    }
  }, [open]);

  const results = useGlobalSearchHits(query, 30);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleSelect = (hit: SearchHit) => {
    onClose();
    navigate(hit.route, hit.state ? { state: hit.state } : undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? (prev - 1 + results.length) % results.length : 0));
      return;
    }
    if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      handleSelect(results[activeIndex]);
    }
  };

  const badgeTone = (cat: SearchHit["category"]) => {
    switch (cat) {
      case "Page":
        return "bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700";
      case "Customer":
        return "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/35";
      case "Order":
        return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/35";
      case "Sale / GDN":
        return "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/35";
      case "Proforma":
        return "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/35";
      case "Letter":
      case "Agreement":
        return "bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/35";
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-start justify-center p-4 sm:pt-16 bg-black/60 print:hidden"
      onClick={onClose}
    >
      <div
        className="glass-popup w-full max-w-2xl bg-white dark:bg-slate-900 rounded-xl border border-slate-400 dark:border-white/20 overflow-hidden text-foreground shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label="Global quick search"
      >
        <div className="p-3 border-b border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page or search Customer, Order #, GDN #, FS #, Proforma, Letter..."
            className="app-input flex-1 h-9 text-xs font-semibold"
          />
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-white/10">
          {results.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              No matching pages, customers, orders, sales, or documents found for "{query}".
            </div>
          ) : (
            results.map((hit, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={hit.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(hit)}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                    isActive
                      ? "bg-slate-100 dark:bg-white/12"
                      : "hover:bg-slate-50 dark:hover:bg-white/6"
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-black uppercase tracking-wider shrink-0 ${badgeTone(
                        hit.category
                      )}`}
                    >
                      {hit.category}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{hit.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{hit.subtitle}</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {hit.meta && (
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block">
                        {hit.meta}
                      </span>
                    )}
                    <span className="text-[10px] font-bold text-slate-700 dark:text-sky-400">Open &gt;</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
          <span>Use ↑ ↓ arrows and Enter to open · Press / inside any page for table search</span>
          <span className="font-mono">{results.length} result{results.length === 1 ? "" : "s"}</span>
        </div>
      </div>
    </div>
  );
}
