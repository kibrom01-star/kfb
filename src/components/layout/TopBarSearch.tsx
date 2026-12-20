import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight, Search, X } from "lucide-react";
import { cn } from "../../lib/format";
import { useGlobalSearchHits, type GlobalSearchHit } from "../../lib/globalSearch";

interface TopBarSearchProps {
  inputRef?: React.RefObject<HTMLInputElement | null>;
  mobileExpanded?: boolean;
  onMobileExpandedChange?: (expanded: boolean) => void;
}

const categoryBadgeTone = (cat: GlobalSearchHit["category"]) => {
  switch (cat) {
    case "Page":
      return "text-slate-600";
    case "Customer":
      return "text-indigo-600";
    case "Order":
      return "text-amber-600";
    case "Sale / GDN":
      return "text-emerald-600";
    case "Proforma":
      return "text-sky-600";
    case "Letter":
    case "Agreement":
      return "text-violet-600";
  }
};

export const TopBarSearch: React.FC<TopBarSearchProps> = ({
  inputRef: externalRef,
  mobileExpanded = false,
  onMobileExpandedChange,
}) => {
  const navigate = useNavigate();
  const localRef = useRef<HTMLInputElement>(null);
  const resolvedRef = externalRef || localRef;
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const desktopContainerRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [desktopFocused, setDesktopFocused] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const results = useGlobalSearchHits(query, 18);

  const showDesktopPanel = desktopFocused;

  useEffect(() => {
    if (showDesktopPanel) {
      setPanelMounted(true);
      const id = requestAnimationFrame(() => setPanelVisible(true));
      return () => cancelAnimationFrame(id);
    } else {
      setPanelVisible(false);
      const timer = setTimeout(() => setPanelMounted(false), 180);
      return () => clearTimeout(timer);
    }
  }, [showDesktopPanel]);

  useEffect(() => {
    if (mobileExpanded) {
      const timer = setTimeout(() => {
        mobileInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [mobileExpanded]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (
        desktopContainerRef.current &&
        !desktopContainerRef.current.contains(e.target as Node)
      ) {
        setDesktopFocused(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const handleSelect = (hit: GlobalSearchHit) => {
    setDesktopFocused(false);
    onMobileExpandedChange?.(false);
    setQuery("");
    resolvedRef.current?.blur();
    navigate(hit.route, hit.state ? { state: hit.state } : undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent, isMobile = false) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (isMobile) {
        onMobileExpandedChange?.(false);
      } else {
        setDesktopFocused(false);
        resolvedRef.current?.blur();
      }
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

  const renderResultsList = () => (
    <>
      <div className="max-h-[58vh] overflow-y-auto divide-y divide-slate-900/6">
        {results.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">
            No matching screens, customers, orders, sales, or documents for "{query}".
          </div>
        ) : (
          results.map((hit, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={hit.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(hit);
                }}
                className={cn(
                  "w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer transition-colors",
                  isActive ? "bg-white/75" : "hover:bg-white/50"
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                    <span className={categoryBadgeTone(hit.category)}>{hit.category}</span>
                    {hit.meta && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 normal-case tracking-normal">
                          {hit.meta}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">{hit.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">{hit.subtitle}</p>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            );
          })
        )}
      </div>
      <div className="px-4 py-2 border-t border-slate-900/8 flex items-center justify-between gap-2 text-[10px] font-medium text-slate-500 bg-white/35">
        <span>↑ ↓ Navigate · Enter to open · Esc to close</span>
        <span className="font-mono tabular-nums">
          {results.length} match{results.length === 1 ? "" : "es"}
        </span>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Wide Glass Search Capsule */}
      <div
        ref={desktopContainerRef}
        className="hidden md:block relative flex-1 max-w-2xl mx-auto min-w-0"
      >
        <div
          className={cn(
            "glass-search-capsule flex items-center gap-2.5 h-10 px-4 rounded-full w-full",
            desktopFocused && "glass-search-capsule--active"
          )}
        >
          <Search
            className={cn(
              "w-4 h-4 shrink-0 transition-colors duration-200",
              desktopFocused ? "text-sky-600" : "text-slate-500"
            )}
            aria-hidden="true"
          />
          <input
            ref={resolvedRef}
            type="search"
            value={query}
            onFocus={() => setDesktopFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!desktopFocused) setDesktopFocused(true);
            }}
            onKeyDown={(e) => handleKeyDown(e, false)}
            placeholder="Search anything..."
            aria-label="Search anything"
            aria-expanded={desktopFocused}
            aria-autocomplete="list"
            className="w-full bg-transparent border-0 outline-none text-[13px] font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setQuery("");
                resolvedRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-1 rounded-full text-slate-500 hover:text-slate-900 hover:bg-white/60 cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-full bg-white/55 border border-slate-900/10 font-mono text-[10px] text-slate-500 shrink-0 select-none">
              Ctrl+K
            </kbd>
          )}
        </div>

        {/* Floating Glass Search Results Panel */}
        {panelMounted && (
          <div
            data-open={panelVisible ? "true" : "false"}
            className="glass-dropdown-panel glass-popup origin-top absolute left-0 right-0 top-full mt-2 z-50 overflow-hidden"
            role="listbox"
            aria-label="Search results"
          >
            {renderResultsList()}
          </div>
        )}
      </div>

      {/* Mobile Expandable Search Overlay (portaled so header backdrop-filter never clips fixed positioning) */}
      {mobileExpanded &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="md:hidden fixed inset-0 z-[70] flex flex-col bg-slate-950/35 backdrop-blur-sm animate-fade-in"
            onClick={() => onMobileExpandedChange?.(false)}
          >
            <div
              className="glass-header glass-header--scrolled px-3 pt-safe min-h-[calc(3.5rem+env(safe-area-inset-top))] flex items-center gap-2 border-b border-white/25 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="glass-search-capsule glass-search-capsule--active flex-1 flex items-center gap-2 h-10 px-3.5 rounded-full min-w-0">
                <Search className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
                <input
                  ref={mobileInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => handleKeyDown(e, true)}
                  placeholder="Search anything..."
                  aria-label="Search anything"
                  className="w-full bg-transparent border-0 outline-none text-[13px] font-medium text-slate-900 placeholder:text-slate-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="p-1 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onMobileExpandedChange?.(false)}
                className="px-3 h-10 rounded-full glass-circle-btn text-xs font-semibold cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>

            <div className="p-3 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="glass-popup overflow-hidden shadow-2xl">
                {renderResultsList()}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
