import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minimize2, RotateCcw } from "lucide-react";

interface SavedStyles {
  width: string;
  maxWidth: string;
  minWidth: string;
  height: string;
  maxHeight: string;
  minHeight: string;
  transition: string;
  flexShrink: string;
}

interface PopupRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

type SizePreset = "compact" | "wide" | "full" | "reset";

const savedStylesMap = new WeakMap<HTMLElement, SavedStyles>();

function saveOriginalStyles(el: HTMLElement): void {
  if (savedStylesMap.has(el)) return;
  savedStylesMap.set(el, {
    width: el.style.width,
    maxWidth: el.style.maxWidth,
    minWidth: el.style.minWidth,
    height: el.style.height,
    maxHeight: el.style.maxHeight,
    minHeight: el.style.minHeight,
    transition: el.style.transition,
    flexShrink: el.style.flexShrink,
  });
}

function restoreOriginalStyles(el: HTMLElement): void {
  const saved = savedStylesMap.get(el);
  if (!saved) return;
  el.style.width = saved.width;
  el.style.maxWidth = saved.maxWidth;
  el.style.minWidth = saved.minWidth;
  el.style.height = saved.height;
  el.style.maxHeight = saved.maxHeight;
  el.style.minHeight = saved.minHeight;
  el.style.transition = saved.transition;
  el.style.flexShrink = saved.flexShrink;
  el.classList.remove("glass-popup-resized");
  delete el.dataset.popupCustomSize;
}

function applyPopupDimensions(el: HTMLElement, width: number, height: number): void {
  saveOriginalStyles(el);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const minW = Math.min(300, vw - 20);
  const maxW = Math.max(minW, vw - 16);
  const minH = Math.min(200, vh - 20);
  const maxH = Math.max(minH, vh - 16);

  const clampedW = Math.round(Math.min(maxW, Math.max(minW, width)));
  const clampedH = Math.round(Math.min(maxH, Math.max(minH, height)));

  el.style.width = `${clampedW}px`;
  el.style.maxWidth = `${clampedW}px`;
  el.style.minWidth = `${Math.min(minW, clampedW)}px`;
  el.style.height = `${clampedH}px`;
  el.style.maxHeight = `${clampedH}px`;
  el.style.minHeight = `${Math.min(minH, clampedH)}px`;
  el.style.flexShrink = "0";
  el.classList.add("glass-popup-resized");
  el.dataset.popupCustomSize = "true";
}

function getEffectiveZIndex(el: HTMLElement): number {
  let node: HTMLElement | null = el;
  let maxZ = 0;
  while (node && node !== document.body) {
    const z = parseInt(window.getComputedStyle(node).zIndex || "", 10);
    if (!Number.isNaN(z) && z > maxZ) maxZ = z;
    node = node.parentElement;
  }
  return maxZ;
}

function findTopVisiblePopup(): HTMLElement | null {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(".glass-popup"));
  let best: HTMLElement | null = null;
  let bestZ = -1;

  for (const el of nodes) {
    if (el.closest(".popup-resize-controls")) continue;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) continue;

    const z = getEffectiveZIndex(el);
    if (z >= bestZ) {
      bestZ = z;
      best = el;
    }
  }
  return best;
}

function getCenterScale(el: HTMLElement): { scaleX: number; scaleY: number } {
  const parent = el.parentElement;
  if (!parent) return { scaleX: 1, scaleY: 1 };
  const ps = window.getComputedStyle(parent);
  const isFlex = ps.display.includes("flex");
  const isGrid = ps.display.includes("grid");
  if (!isFlex && !isGrid) return { scaleX: 1, scaleY: 1 };

  const horizCentered = ps.justifyContent === "center";
  const vertCentered = ps.alignItems === "center" || ps.alignContent === "center";
  const isRow = !isFlex || ps.flexDirection.startsWith("row");

  return {
    scaleX: (isRow ? horizCentered : vertCentered) ? 2 : 1,
    scaleY: (isRow ? vertCentered : horizCentered) ? 2 : 1,
  };
}

/**
 * Global floating resize handle & size presets for every `.glass-popup` dialog in the app.
 * Rendered in a print-hidden fixed overlay portal so it is never clipped by overflow rules
 * and never interferes with React's DOM inside individual modals.
 */
export function PopupResizeManager() {
  const [activeEl, setActiveEl] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<PopupRect | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isCustomSized, setIsCustomSized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const activeElRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    el: HTMLElement;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    scaleX: number;
    scaleY: number;
    prevTransition: string;
  } | null>(null);

  const sync = useCallback(() => {
    const target = dragStateRef.current?.el && document.body.contains(dragStateRef.current.el)
      ? dragStateRef.current.el
      : findTopVisiblePopup();

    if (target !== activeElRef.current) {
      activeElRef.current = target;
      setActiveEl(target);
      setMenuOpen(false);
    }

    if (!target) {
      setRect(null);
      setIsCustomSized(false);
      return;
    }

    const r = target.getBoundingClientRect();
    setRect((prev) => {
      if (
        prev &&
        Math.abs(prev.left - r.left) < 0.5 &&
        Math.abs(prev.top - r.top) < 0.5 &&
        Math.abs(prev.width - r.width) < 0.5 &&
        Math.abs(prev.height - r.height) < 0.5
      ) {
        return prev;
      }
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    });
    setIsCustomSized(target.dataset.popupCustomSize === "true");
  }, []);

  const scheduleSync = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      sync();
    });
  }, [sync]);

  useEffect(() => {
    sync();

    const mutationObserver = new MutationObserver(scheduleSync);
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    const handleViewport = () => {
      const el = activeElRef.current;
      if (el && el.dataset.popupCustomSize === "true") {
        const r = el.getBoundingClientRect();
        if (r.width > window.innerWidth - 16 || r.height > window.innerHeight - 16) {
          applyPopupDimensions(el, r.width, r.height);
        }
      }
      scheduleSync();
    };

    window.addEventListener("resize", handleViewport);
    window.addEventListener("scroll", scheduleSync, true);

    return () => {
      mutationObserver.disconnect();
      window.removeEventListener("resize", handleViewport);
      window.removeEventListener("scroll", scheduleSync, true);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleSync, sync]);

  useEffect(() => {
    if (!activeEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(scheduleSync);
    ro.observe(activeEl);
    return () => ro.disconnect();
  }, [activeEl, scheduleSync]);

  // Close preset menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const handleDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(".popup-resize-controls")) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleDown);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleDown);
    };
  }, [menuOpen]);

  const handleApplyPreset = (preset: SizePreset) => {
    const el = activeElRef.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (preset === "reset") {
      restoreOriginalStyles(el);
    } else if (preset === "compact") {
      applyPopupDimensions(el, Math.min(480, vw - 24), Math.min(460, vh - 40));
    } else if (preset === "wide") {
      applyPopupDimensions(el, Math.min(1120, Math.round(vw * 0.92)), Math.round(vh * 0.88));
    } else if (preset === "full") {
      applyPopupDimensions(el, vw - 16, vh - 16);
    }
    setMenuOpen(false);
    scheduleSync();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = activeElRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();

    saveOriginalStyles(el);
    const r = el.getBoundingClientRect();
    const { scaleX, scaleY } = getCenterScale(el);
    const prevTransition = el.style.transition;
    el.style.transition = "none";

    dragStateRef.current = {
      el,
      startX: e.clientX,
      startY: e.clientY,
      startW: r.width,
      startH: r.height,
      scaleX,
      scaleY,
      prevTransition,
    };

    document.body.classList.add("popup-resize-active");
    setIsDragging(true);
    setMenuOpen(false);

    const handleMove = (ev: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = ev.clientX - ds.startX;
      const dy = ev.clientY - ds.startY;
      applyPopupDimensions(ds.el, ds.startW + dx * ds.scaleX, ds.startH + dy * ds.scaleY);
      scheduleSync();
    };

    const handleUp = () => {
      const ds = dragStateRef.current;
      if (ds) {
        ds.el.style.transition = ds.prevTransition;
        dragStateRef.current = null;
      }
      document.body.classList.remove("popup-resize-active");
      setIsDragging(false);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      scheduleSync();
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  if (!activeEl || !rect || typeof document === "undefined") return null;

  const anchorRight = Math.max(8, Math.min(window.innerWidth - 8, rect.right - 4));
  const anchorBottom = Math.max(8, Math.min(window.innerHeight - 8, rect.bottom - 4));
  const isFullSize =
    rect.width >= window.innerWidth - 28 && rect.height >= window.innerHeight - 28;

  return createPortal(
    <div
      className="popup-resize-controls fixed z-[10050] pointer-events-none print:hidden"
      style={{
        left: `${anchorRight}px`,
        top: `${anchorBottom}px`,
        transform: "translate(-100%, -100%)",
      }}
    >
      <div className="relative flex flex-col items-end gap-1.5 pointer-events-auto">
        {menuOpen && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/95 backdrop-blur-xl border border-slate-900/12 shadow-xl text-[11px] font-semibold text-slate-700 whitespace-nowrap">
            <button
              type="button"
              onClick={() => handleApplyPreset("compact")}
              className="px-2 py-1 rounded-lg hover:bg-slate-100 hover:text-slate-950 cursor-pointer transition-colors"
            >
              Compact
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset("wide")}
              className="px-2 py-1 rounded-lg hover:bg-slate-100 hover:text-slate-950 cursor-pointer transition-colors"
            >
              Wide
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset("full")}
              className="px-2 py-1 rounded-lg hover:bg-slate-100 hover:text-slate-950 cursor-pointer transition-colors"
            >
              Full
            </button>
            {isCustomSized && (
              <button
                type="button"
                onClick={() => handleApplyPreset("reset")}
                title="Reset popup to default size"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reset
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/88 backdrop-blur-md border border-slate-900/12 shadow-md">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            title="Resize popup window presets"
            aria-label="Resize popup window presets"
            aria-expanded={menuOpen}
            className="w-6 h-6 rounded-md flex items-center justify-center text-slate-600 hover:text-slate-950 hover:bg-slate-900/8 cursor-pointer transition-colors"
          >
            {isFullSize ? (
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onPointerDown={handlePointerDown}
            onDoubleClick={() => handleApplyPreset("reset")}
            title="Drag to resize popup (double-click to reset)"
            aria-label="Drag to resize popup"
            style={{ touchAction: "none" }}
            className={`w-6 h-6 rounded-md flex items-center justify-center cursor-nwse-resize transition-colors ${
              isDragging
                ? "bg-slate-900 text-white"
                : "text-slate-500 hover:text-slate-950 hover:bg-slate-900/8"
            }`}
          >
            <svg
              viewBox="0 0 12 12"
              className="w-3 h-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M10.5 4.5L4.5 10.5" />
              <path d="M10.5 8L8 10.5" />
            </svg>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
