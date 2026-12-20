import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Calculator,
  Check,
  Copy,
  Delete,
  GripHorizontal,
  History,
  Minimize2,
  RotateCcw,
} from "lucide-react";
import { copyReceiptText } from "../../lib/format";
import { APP_SHORTCUT_CALCULATOR_EVENT, useShortcutsConfig } from "../../lib/shortcuts";

type Operator = "+" | "-" | "×" | "÷";
type CalcMode = "calc" | "vat";
type VatFieldKey = "beforeVat" | "vat" | "total" | "withholding" | "netPay";

interface Position {
  x: number;
  y: number;
}

interface PersistedCalcLayout {
  isOpen: boolean;
  position: Position | null;
  minPosition?: Position | null;
  mode?: CalcMode;
}

interface HistoryEntry {
  id: string;
  expr: string;
  rawResult: string;
  formattedResult: string;
}

const STORAGE_KEY = "app_calculator_state_v1";
const MARGIN = 8;
const DEFAULT_WIDTH = 312;
const DEFAULT_VAT_WIDTH = 336;
const DEFAULT_HEIGHT = 446;
const DEFAULT_MIN_WIDTH = 46;
const DEFAULT_MIN_HEIGHT = 46;
const WHT_THRESHOLD = 20000;

function parsePos(raw: unknown): Position | null {
  if (
    raw &&
    typeof raw === "object" &&
    "x" in raw &&
    "y" in raw &&
    typeof (raw as Position).x === "number" &&
    typeof (raw as Position).y === "number" &&
    Number.isFinite((raw as Position).x) &&
    Number.isFinite((raw as Position).y)
  ) {
    return { x: (raw as Position).x, y: (raw as Position).y };
  }
  return null;
}

function loadLayoutState(): PersistedCalcLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { isOpen: false, position: null, minPosition: null, mode: "calc" };
    const parsed = JSON.parse(raw);
    const isOpen = Boolean(parsed?.isOpen);
    const mode: CalcMode = parsed?.mode === "vat" ? "vat" : "calc";
    const pos = parsePos(parsed?.position);
    const minPos = parsePos(parsed?.minPosition);
    return { isOpen, position: pos, minPosition: minPos, mode };
  } catch {
    return { isOpen: false, position: null, minPosition: null, mode: "calc" };
  }
}

function saveLayoutState(state: PersistedCalcLayout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function formatVatCalculatedValue(num: number): string {
  if (!Number.isFinite(num)) return "";
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  return rounded.toFixed(2);
}

function cleanFloat(num: number): string {
  if (!Number.isFinite(num)) return "Error";
  if (Object.is(num, -0) || num === 0) return "0";
  const rounded = Number(num.toPrecision(12));
  if (!Number.isFinite(rounded)) return "Error";
  return String(rounded);
}

function formatDisplayNumber(raw: string): string {
  if (raw === "Error") return "Error";
  if (!raw) return "0";

  const isNegative = raw.startsWith("-");
  const unsigned = isNegative ? raw.slice(1) : raw;
  const parts = unsigned.split(".");
  const intPart = parts[0] || "0";
  const decPart = parts[1];

  let formattedInt = intPart;
  if (/^\d+$/.test(intPart) && intPart.length <= 15) {
    formattedInt = Number(intPart).toLocaleString("en-US");
  }

  const sign = isNegative ? "-" : "";
  if (raw.includes(".")) {
    return `${sign}${formattedInt}.${decPart ?? ""}`;
  }
  return `${sign}${formattedInt}`;
}

function evaluateBinary(left: number, op: Operator, right: number): number | "Error" {
  switch (op) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "×":
      return left * right;
    case "÷":
      if (right === 0) return "Error";
      return left / right;
  }
}

function clampPosition(pos: Position, width: number, height: number): Position {
  if (typeof window === "undefined") return pos;
  const maxX = Math.max(MARGIN, window.innerWidth - width - MARGIN);
  const maxY = Math.max(MARGIN, window.innerHeight - height - MARGIN);
  return {
    x: Math.min(Math.max(MARGIN, pos.x), maxX),
    y: Math.min(Math.max(MARGIN, pos.y), maxY),
  };
}

export function FloatingCalculator() {
  const initialLayout = useRef<PersistedCalcLayout>(loadLayoutState()).current;
  const [isOpen, setIsOpen] = useState<boolean>(initialLayout.isOpen);
  const [mode, setMode] = useState<CalcMode>(initialLayout.mode || "calc");
  const [position, setPosition] = useState<Position | null>(initialLayout.position);
  const [minPosition, setMinPosition] = useState<Position | null>(initialLayout.minPosition ?? null);

  // Calculator Engine State
  const [displayValue, setDisplayValue] = useState<string>("0");
  const [storedValue, setStoredValue] = useState<number | null>(null);
  const [pendingOperator, setPendingOperator] = useState<Operator | null>(null);
  const [awaitingNextOperand, setAwaitingNextOperand] = useState<boolean>(false);
  const [lastRepeatOp, setLastRepeatOp] = useState<Operator | null>(null);
  const [lastRepeatVal, setLastRepeatVal] = useState<number | null>(null);
  const [expression, setExpression] = useState<string>("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [copiedRecently, setCopiedRecently] = useState<boolean>(false);

  // VAT & Withholding (3%) Calculator State (all empty by default)
  const [vatValues, setVatValues] = useState<Record<VatFieldKey, string>>({
    beforeVat: "",
    vat: "",
    total: "",
    withholding: "",
    netPay: "",
  });
  const [copiedVatKey, setCopiedVatKey] = useState<VatFieldKey | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const minimizedRef = useRef<HTMLButtonElement | null>(null);
  const justDraggedMinimizedRef = useRef<boolean>(false);
  const dragStateRef = useRef<{
    target: "panel" | "minimized";
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    hasMoved: boolean;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const { getHintForAction } = useShortcutsConfig();
  const toggleShortcutHint = getHintForAction("action.calculator") || "Alt+K";

  // Persist open/minimized state, mode, and positions
  useEffect(() => {
    saveLayoutState({ isOpen, position, minPosition, mode });
  }, [isOpen, position, minPosition, mode]);

  // Cleanup copy timer
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Ensure open panel or minimized button sits inside viewport whenever state or window size changes
  useLayoutEffect(() => {
    const syncBounds = () => {
      if (isOpen) {
        const rect = panelRef.current?.getBoundingClientRect();
        const fallbackW = mode === "vat" ? DEFAULT_VAT_WIDTH : DEFAULT_WIDTH;
        const width = rect?.width || fallbackW;
        const height = rect?.height || DEFAULT_HEIGHT;
        setPosition((prev) => {
          if (!prev) {
            return clampPosition(
              {
                x: window.innerWidth - width - 16,
                y: window.innerHeight - height - 16,
              },
              width,
              height
            );
          }
          return clampPosition(prev, width, height);
        });
      } else {
        const rect = minimizedRef.current?.getBoundingClientRect();
        const width = rect?.width || DEFAULT_MIN_WIDTH;
        const height = rect?.height || DEFAULT_MIN_HEIGHT;
        setMinPosition((prev) => {
          if (!prev) return null;
          return clampPosition(prev, width, height);
        });
      }
    };

    syncBounds();
    window.addEventListener("resize", syncBounds);
    return () => window.removeEventListener("resize", syncBounds);
  }, [isOpen, mode, displayValue, showHistory]);

  // Listen for customizable shortcut toggle event
  useEffect(() => {
    const handleToggle = (e: Event) => {
      e.preventDefault();
      setIsOpen((prev) => {
        const next = !prev;
        if (next) {
          requestAnimationFrame(() => panelRef.current?.focus());
        }
        return next;
      });
    };
    window.addEventListener(APP_SHORTCUT_CALCULATOR_EVENT, handleToggle);
    return () => window.removeEventListener(APP_SHORTCUT_CALCULATOR_EVENT, handleToggle);
  }, []);

  // Dragging handlers for both open panel and minimized launcher
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (!drag.hasMoved) {
        const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
        if (drag.target === "minimized" && dist < 4) return;
        drag.hasMoved = true;
      }
      const next = clampPosition(
        {
          x: e.clientX - drag.offsetX,
          y: e.clientY - drag.offsetY,
        },
        drag.width,
        drag.height
      );
      if (drag.target === "minimized") {
        setMinPosition(next);
      } else {
        setPosition(next);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (drag.target === "minimized" && drag.hasMoved) {
        justDraggedMinimizedRef.current = true;
      }
      dragStateRef.current = null;
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragStateRef.current = {
      target: "panel",
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      hasMoved: false,
    };
    panelRef.current?.focus();
  };

  const handleMinimizedPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const rect = minimizedRef.current?.getBoundingClientRect();
    if (!rect) return;
    justDraggedMinimizedRef.current = false;
    dragStateRef.current = {
      target: "minimized",
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      hasMoved: false,
    };
  };

  // Arithmetic handlers
  const handleAllClear = useCallback(() => {
    setDisplayValue("0");
    setStoredValue(null);
    setPendingOperator(null);
    setAwaitingNextOperand(false);
    setLastRepeatOp(null);
    setLastRepeatVal(null);
    setExpression("");
  }, []);

  const handleBackspace = useCallback(() => {
    if (displayValue === "Error") {
      handleAllClear();
      return;
    }
    if (awaitingNextOperand) return;
    setDisplayValue((prev) => {
      if (prev.length <= 1 || (prev.length === 2 && prev.startsWith("-"))) {
        return "0";
      }
      return prev.slice(0, -1);
    });
  }, [displayValue, awaitingNextOperand, handleAllClear]);

  const handleDigit = useCallback(
    (digit: string) => {
      if (displayValue === "Error") {
        setDisplayValue(digit);
        setStoredValue(null);
        setPendingOperator(null);
        setAwaitingNextOperand(false);
        setExpression("");
        return;
      }
      if (awaitingNextOperand) {
        if (!pendingOperator) {
          setExpression("");
          setLastRepeatOp(null);
          setLastRepeatVal(null);
        }
        setDisplayValue(digit);
        setAwaitingNextOperand(false);
        return;
      }
      setDisplayValue((prev) => {
        if (prev === "0") return digit;
        if (prev.replace(/[-.]/g, "").length >= 14) return prev;
        return prev + digit;
      });
    },
    [displayValue, awaitingNextOperand, pendingOperator]
  );

  const handleDecimal = useCallback(() => {
    if (displayValue === "Error") {
      setDisplayValue("0.");
      setStoredValue(null);
      setPendingOperator(null);
      setAwaitingNextOperand(false);
      setExpression("");
      return;
    }
    if (awaitingNextOperand) {
      if (!pendingOperator) {
        setExpression("");
        setLastRepeatOp(null);
        setLastRepeatVal(null);
      }
      setDisplayValue("0.");
      setAwaitingNextOperand(false);
      return;
    }
    setDisplayValue((prev) => (prev.includes(".") ? prev : prev + "."));
  }, [displayValue, awaitingNextOperand, pendingOperator]);

  const handleToggleSign = useCallback(() => {
    if (displayValue === "Error" || displayValue === "0") return;
    setDisplayValue((prev) => (prev.startsWith("-") ? prev.slice(1) : "-" + prev));
  }, [displayValue]);

  const handlePercent = useCallback(() => {
    if (displayValue === "Error") return;
    const current = Number(displayValue);
    if (!Number.isFinite(current)) return;

    if (storedValue !== null && pendingOperator) {
      const pctValue =
        pendingOperator === "+" || pendingOperator === "-"
          ? storedValue * (current / 100)
          : current / 100;
      const cleaned = cleanFloat(pctValue);
      setDisplayValue(cleaned);
      setAwaitingNextOperand(false);
      setExpression(
        `${formatDisplayNumber(cleanFloat(storedValue))} ${pendingOperator} ${formatDisplayNumber(
          cleanFloat(current)
        )}%`
      );
    } else {
      const cleaned = cleanFloat(current / 100);
      setDisplayValue(cleaned);
      setAwaitingNextOperand(true);
      setExpression(`${formatDisplayNumber(cleanFloat(current))}%`);
    }
  }, [displayValue, storedValue, pendingOperator]);

  const handleOperator = useCallback(
    (nextOp: Operator) => {
      if (displayValue === "Error") {
        setDisplayValue("0");
        setStoredValue(0);
        setPendingOperator(nextOp);
        setAwaitingNextOperand(true);
        setExpression(`0 ${nextOp}`);
        return;
      }

      const current = Number(displayValue);
      if (!Number.isFinite(current)) return;

      if (storedValue === null) {
        setStoredValue(current);
        setPendingOperator(nextOp);
        setAwaitingNextOperand(true);
        setLastRepeatOp(null);
        setLastRepeatVal(null);
        setExpression(`${formatDisplayNumber(cleanFloat(current))} ${nextOp}`);
        return;
      }

      if (awaitingNextOperand && pendingOperator) {
        setPendingOperator(nextOp);
        setExpression(`${formatDisplayNumber(cleanFloat(storedValue))} ${nextOp}`);
        return;
      }

      const opToRun = pendingOperator || nextOp;
      const result = evaluateBinary(storedValue, opToRun, current);
      if (result === "Error") {
        setDisplayValue("Error");
        setStoredValue(null);
        setPendingOperator(null);
        setAwaitingNextOperand(true);
        setExpression(
          `${formatDisplayNumber(cleanFloat(storedValue))} ${opToRun} ${formatDisplayNumber(
            cleanFloat(current)
          )}`
        );
        return;
      }

      const cleaned = cleanFloat(result);
      setDisplayValue(cleaned);
      setStoredValue(Number(cleaned));
      setPendingOperator(nextOp);
      setAwaitingNextOperand(true);
      setExpression(`${formatDisplayNumber(cleaned)} ${nextOp}`);
    },
    [displayValue, storedValue, pendingOperator, awaitingNextOperand]
  );

  const pushHistory = useCallback((exprText: string, rawResult: string) => {
    const formattedResult = formatDisplayNumber(rawResult);
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        expr: exprText,
        rawResult,
        formattedResult,
      },
      ...prev.slice(0, 7),
    ]);
  }, []);

  const handleEquals = useCallback(() => {
    if (displayValue === "Error") return;
    const current = Number(displayValue);
    if (!Number.isFinite(current)) return;

    if (storedValue !== null && pendingOperator) {
      const exprText = `${formatDisplayNumber(cleanFloat(storedValue))} ${pendingOperator} ${formatDisplayNumber(
        cleanFloat(current)
      )}`;
      const result = evaluateBinary(storedValue, pendingOperator, current);
      if (result === "Error") {
        setDisplayValue("Error");
        setStoredValue(null);
        setPendingOperator(null);
        setAwaitingNextOperand(true);
        setExpression(`${exprText} =`);
        return;
      }
      const cleaned = cleanFloat(result);
      setExpression(`${exprText} =`);
      pushHistory(exprText, cleaned);
      setLastRepeatOp(pendingOperator);
      setLastRepeatVal(current);
      setDisplayValue(cleaned);
      setStoredValue(null);
      setPendingOperator(null);
      setAwaitingNextOperand(true);
      return;
    }

    if (lastRepeatOp && lastRepeatVal !== null) {
      const exprText = `${formatDisplayNumber(cleanFloat(current))} ${lastRepeatOp} ${formatDisplayNumber(
        cleanFloat(lastRepeatVal)
      )}`;
      const result = evaluateBinary(current, lastRepeatOp, lastRepeatVal);
      if (result === "Error") {
        setDisplayValue("Error");
        setAwaitingNextOperand(true);
        return;
      }
      const cleaned = cleanFloat(result);
      setExpression(`${exprText} =`);
      pushHistory(exprText, cleaned);
      setDisplayValue(cleaned);
      setAwaitingNextOperand(true);
    }
  }, [displayValue, storedValue, pendingOperator, lastRepeatOp, lastRepeatVal, pushHistory]);

  const handleCopyResult = useCallback(() => {
    if (displayValue === "Error") return;
    const rawValue = displayValue.endsWith(".") ? displayValue.slice(0, -1) : displayValue;
    copyReceiptText(rawValue, `Copied ${formatDisplayNumber(rawValue)} to clipboard.`);
    setCopiedRecently(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedRecently(false), 1400);
  }, [displayValue]);

  const handleVatFieldChange = useCallback((field: VatFieldKey, rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setVatValues({
        beforeVat: "",
        vat: "",
        total: "",
        withholding: "",
        netPay: "",
      });
      return;
    }

    // Allow partial decimal typing like "." or "12."
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || trimmed === "-" || trimmed === ".") {
      setVatValues({
        beforeVat: field === "beforeVat" ? rawInput : "",
        vat: field === "vat" ? rawInput : "",
        total: field === "total" ? rawInput : "",
        withholding: field === "withholding" ? rawInput : "",
        netPay: field === "netPay" ? rawInput : "",
      });
      return;
    }

    let beforeVat = 0;
    if (field === "beforeVat") {
      beforeVat = parsed;
    } else if (field === "vat") {
      beforeVat = parsed / 0.15;
    } else if (field === "total") {
      beforeVat = parsed / 1.15;
    } else if (field === "withholding") {
      beforeVat = parsed === 0 ? 0 : parsed / 0.03;
    } else {
      // Withholding (3% of Before VAT) only applies when Before VAT > 20,000 (Total > 23,000)
      beforeVat = parsed > WHT_THRESHOLD * 1.15 ? parsed / 1.12 : parsed / 1.15;
    }

    const vat = beforeVat * 0.15;
    const total = beforeVat * 1.15;
    const appliesWht = beforeVat > WHT_THRESHOLD;
    const withholding = appliesWht ? beforeVat * 0.03 : 0;
    const netPay = field === "withholding" && parsed > 0 ? total - parsed : total - withholding;

    setVatValues({
      beforeVat: field === "beforeVat" ? rawInput : formatVatCalculatedValue(beforeVat),
      vat: field === "vat" ? rawInput : formatVatCalculatedValue(vat),
      total: field === "total" ? rawInput : formatVatCalculatedValue(total),
      withholding: field === "withholding" ? rawInput : formatVatCalculatedValue(withholding),
      netPay: field === "netPay" ? rawInput : formatVatCalculatedValue(netPay),
    });
  }, []);

  const handleSendDisplayToVat = useCallback(() => {
    if (displayValue === "Error") return;
    const numeric = Number(displayValue);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    const cleanStr = displayValue.endsWith(".") ? displayValue.slice(0, -1) : displayValue;
    handleVatFieldChange("total", cleanStr);
    setMode("vat");
  }, [displayValue, handleVatFieldChange]);

  const handleClearVat = useCallback(() => {
    setVatValues({
      beforeVat: "",
      vat: "",
      total: "",
      withholding: "",
      netPay: "",
    });
  }, []);

  const handleCopyVatField = useCallback((field: VatFieldKey, value: string) => {
    if (!value.trim()) return;
    copyReceiptText(value.trim(), `Copied ${value.trim()} to clipboard.`);
    setCopiedVatKey(field);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedVatKey(null), 1400);
  }, []);

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey) return;

    const target = e.target as HTMLElement | null;
    const isInputFocused =
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      return;
    }

    if (mode === "vat" || isInputFocused) {
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      e.stopPropagation();
      handleCopyResult();
      return;
    }

    if (e.ctrlKey || e.metaKey) return;

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      handleDigit(e.key);
      return;
    }

    if (e.key === "." || e.key === ",") {
      e.preventDefault();
      e.stopPropagation();
      handleDecimal();
      return;
    }

    if (e.key === "+") {
      e.preventDefault();
      e.stopPropagation();
      handleOperator("+");
      return;
    }

    if (e.key === "-") {
      e.preventDefault();
      e.stopPropagation();
      handleOperator("-");
      return;
    }

    if (e.key === "*" || e.key.toLowerCase() === "x") {
      e.preventDefault();
      e.stopPropagation();
      handleOperator("×");
      return;
    }

    if (e.key === "/") {
      e.preventDefault();
      e.stopPropagation();
      handleOperator("÷");
      return;
    }

    if (e.key === "%") {
      e.preventDefault();
      e.stopPropagation();
      handlePercent();
      return;
    }

    if (e.key === "Enter" || e.key === "=") {
      e.preventDefault();
      e.stopPropagation();
      handleEquals();
      return;
    }

    if (e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      handleBackspace();
      return;
    }

    if (e.key === "Delete" || e.key.toLowerCase() === "c") {
      e.preventDefault();
      e.stopPropagation();
      handleAllClear();
      return;
    }
  };

  const formattedDisplay = formatDisplayNumber(displayValue);
  const displaySizeClass =
    formattedDisplay.length > 13
      ? "text-[20px]"
      : formattedDisplay.length > 9
      ? "text-[24px]"
      : "text-[29px]";
  const canSendToVat =
    displayValue !== "Error" && Number.isFinite(Number(displayValue)) && Number(displayValue) > 0;

  // Minimized Draggable Liquid Glass Launcher
  if (!isOpen) {
    const minPosStyle: React.CSSProperties | undefined = minPosition
      ? { left: `${minPosition.x}px`, top: `${minPosition.y}px` }
      : undefined;
    return (
      <button
        ref={minimizedRef}
        type="button"
        onPointerDown={handleMinimizedPointerDown}
        onClick={() => {
          if (justDraggedMinimizedRef.current) {
            justDraggedMinimizedRef.current = false;
            return;
          }
          setIsOpen(true);
          requestAnimationFrame(() => panelRef.current?.focus());
        }}
        style={minPosStyle}
        title={`Drag to move · Open Calculator (${toggleShortcutHint})`}
        aria-label="Open Floating Calculator"
        className={`calc-glass-fab fixed z-[70] print:hidden no-print inline-flex items-center justify-center w-[46px] h-[46px] rounded-2xl cursor-grab active:cursor-grabbing hover:scale-105 active:scale-95 touch-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
          minPosition ? "" : "right-4 bottom-[96px] md:bottom-4"
        }`}
      >
        <Calculator className="w-[19px] h-[19px]" strokeWidth={2.1} aria-hidden="true" />
      </button>
    );
  }

  // Expanded Draggable Liquid Glass Calculator
  const posStyle: React.CSSProperties = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : { right: "16px", bottom: "16px" };

  return (
    <div
      ref={panelRef}
      tabIndex={0}
      role="region"
      data-calculator="true"
      aria-label="Floating Calculator"
      onKeyDown={handlePanelKeyDown}
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) {
          panelRef.current?.focus();
        }
      }}
      style={posStyle}
      className={`calc-glass-shell fixed z-[70] print:hidden no-print max-w-[calc(100vw-16px)] rounded-2xl overflow-hidden select-none focus:outline-none ${
        mode === "vat" ? "w-[336px]" : "w-[312px]"
      }`}
    >
      {/* Draggable Header Bar */}
      <div
        onPointerDown={handleHeaderPointerDown}
        className="calc-glass-header flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-move touch-none"
        title="Drag to move calculator"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 opacity-50 shrink-0" aria-hidden="true" />
          <Calculator className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-[13px] font-bold tracking-tight whitespace-nowrap">Calculator</span>
        </div>

        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setIsOpen(false)}
          aria-label="Minimize calculator"
          title="Minimize to corner (Esc)"
          className="calc-icon-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
        >
          <Minimize2 className="w-3 h-3" aria-hidden="true" />
          <span>Minimize</span>
        </button>
      </div>

      {/* Sliding Segmented Mode Switch */}
      <div className="px-3 pt-2.5 pb-1.5">
        <div className="calc-glass-segmented relative grid grid-cols-2 p-1 rounded-xl">
          <div
            aria-hidden="true"
            className="calc-glass-segmented-pill absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg pointer-events-none transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
            style={{
              transform: mode === "vat" ? "translateX(100%)" : "translateX(0%)",
            }}
          />
          <button
            type="button"
            aria-pressed={mode === "calc"}
            onClick={() => setMode("calc")}
            className={`relative z-10 py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-opacity ${
              mode === "calc" ? "opacity-100" : "opacity-65 hover:opacity-95"
            }`}
          >
            Basic Calc
          </button>
          <button
            type="button"
            aria-pressed={mode === "vat"}
            onClick={() => setMode("vat")}
            className={`relative z-10 py-1.5 px-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap transition-opacity ${
              mode === "vat" ? "opacity-100" : "opacity-65 hover:opacity-95"
            }`}
          >
            VAT &amp; WHT (3%)
          </button>
        </div>
      </div>

      {mode === "calc" ? (
        <div className="p-3 pt-1.5 space-y-2.5">
          {/* Sculpted Frosted Display Well */}
          <div className="calc-display-well rounded-xl px-3 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 min-h-[24px]">
              <div className="flex items-center gap-1 min-w-0">
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHistory((s) => !s)}
                    aria-pressed={showHistory}
                    title="Toggle recent calculations"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer transition-colors shrink-0 ${
                      showHistory
                        ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                        : "opacity-65 hover:opacity-100"
                    }`}
                  >
                    <History className="w-3 h-3" aria-hidden="true" />
                    <span className="tabular-nums">{history.length}</span>
                  </button>
                )}
                <span className="text-[11px] font-mono tabular-nums opacity-65 truncate">
                  {expression || "\u00A0"}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {canSendToVat && (
                  <button
                    type="button"
                    onClick={handleSendDisplayToVat}
                    title="Send this amount to VAT & WHT (3%) calculator"
                    className="calc-vat-btn inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer whitespace-nowrap active:scale-95"
                  >
                    <span>VAT</span>
                    <ArrowRight className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyResult}
                  disabled={displayValue === "Error"}
                  title="Copy result (Ctrl+C)"
                  className="calc-icon-btn inline-flex items-center gap-1 px-2 py-0.5 rounded-md disabled:opacity-35 text-[10px] font-bold cursor-pointer whitespace-nowrap active:scale-95"
                >
                  {copiedRecently ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-2.5 h-2.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {showHistory && history.length > 0 && (
              <div className="max-h-24 overflow-y-auto border-t border-b border-slate-900/10 dark:border-white/10 py-1 space-y-0.5">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDisplayValue(item.rawResult);
                      setExpression(`${item.expr} =`);
                      setStoredValue(null);
                      setPendingOperator(null);
                      setAwaitingNextOperand(true);
                      setShowHistory(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-md hover:bg-slate-900/5 dark:hover:bg-white/10 text-left cursor-pointer"
                  >
                    <span className="text-[10px] font-mono tabular-nums opacity-60 truncate">
                      {item.expr}
                    </span>
                    <span className="text-[11px] font-mono font-bold tabular-nums shrink-0">
                      {item.formattedResult}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div
              className={`${displaySizeClass} font-bold font-mono tabular-nums text-right truncate leading-tight pt-0.5 transition-[font-size] duration-100`}
              aria-live="polite"
            >
              {formattedDisplay}
            </div>
          </div>

          {/* 4-Column Tactile Glass Keypad */}
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleAllClear}
              title="All Clear (C or Delete)"
              className="calc-key-ac min-h-[46px] rounded-xl text-sm font-black cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              AC
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              title="Backspace"
              aria-label="Backspace"
              className="calc-key-fn min-h-[46px] rounded-xl flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <Delete className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handlePercent}
              title="Percent (%)"
              className="calc-key-fn min-h-[46px] rounded-xl text-sm font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              %
            </button>
            <button
              type="button"
              onClick={() => handleOperator("÷")}
              title="Divide (/)"
              className={`min-h-[46px] rounded-xl text-lg font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
                pendingOperator === "÷" && awaitingNextOperand ? "calc-key-op-active" : "calc-key-op"
              }`}
            >
              ÷
            </button>

            {["7", "8", "9"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="calc-key min-h-[46px] rounded-xl text-[17px] font-bold font-mono tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator("×")}
              title="Multiply (x or *)"
              className={`min-h-[46px] rounded-xl text-lg font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
                pendingOperator === "×" && awaitingNextOperand ? "calc-key-op-active" : "calc-key-op"
              }`}
            >
              ×
            </button>

            {["4", "5", "6"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="calc-key min-h-[46px] rounded-xl text-[17px] font-bold font-mono tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator("-")}
              title="Subtract (-)"
              className={`min-h-[46px] rounded-xl text-lg font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
                pendingOperator === "-" && awaitingNextOperand ? "calc-key-op-active" : "calc-key-op"
              }`}
            >
              −
            </button>

            {["1", "2", "3"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="calc-key min-h-[46px] rounded-xl text-[17px] font-bold font-mono tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleOperator("+")}
              title="Add (+)"
              className={`min-h-[46px] rounded-xl text-lg font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
                pendingOperator === "+" && awaitingNextOperand ? "calc-key-op-active" : "calc-key-op"
              }`}
            >
              +
            </button>

            <button
              type="button"
              onClick={handleToggleSign}
              title="Positive / Negative"
              className="calc-key-fn min-h-[46px] rounded-xl text-xs font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              +/−
            </button>
            <button
              type="button"
              onClick={() => handleDigit("0")}
              className="calc-key min-h-[46px] rounded-xl text-[17px] font-bold font-mono tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleDecimal}
              title="Decimal (.)"
              className="calc-key min-h-[46px] rounded-xl text-lg font-black font-mono cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              .
            </button>
            <button
              type="button"
              onClick={handleEquals}
              title="Equals (Enter)"
              className="calc-key-equals min-h-[46px] rounded-xl text-lg font-black cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              =
            </button>
          </div>

          {/* Quiet Footer Hint */}
          <div className="pt-1 border-t border-slate-900/10 dark:border-white/10 text-[10px] opacity-60 flex items-center justify-between gap-2">
            <span className="truncate">Keys: 0–9 + − × / % · Enter · Del: AC</span>
            <span className="font-mono shrink-0">{toggleShortcutHint}</span>
          </div>
        </div>
      ) : (
        <div className="p-3 pt-1.5 space-y-2.5 select-text">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold opacity-75 leading-tight">
              Type in any field to calculate all amounts:
            </p>
            <button
              type="button"
              onClick={handleClearVat}
              className="calc-key-ac shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <div className="space-y-2">
            {(
              [
                {
                  key: "beforeVat",
                  label: "Before VAT",
                  hint: "Taxable base",
                },
                {
                  key: "vat",
                  label: "VAT (15%)",
                  hint: "15% of base",
                },
                {
                  key: "total",
                  label: "Total (Incl. VAT)",
                  hint: "Base + 15% VAT",
                },
                {
                  key: "withholding",
                  label: "Withholding (3%)",
                  hint: "Applies > 20,000",
                },
                {
                  key: "netPay",
                  label: "Net Pay",
                  hint:
                    vatValues.beforeVat.trim() !== "" &&
                    Number.isFinite(Number(vatValues.beforeVat)) &&
                    Number(vatValues.beforeVat) <= WHT_THRESHOLD &&
                    Number(vatValues.withholding || 0) === 0
                      ? "No WHT (≤ 20,000)"
                      : "Total − WHT",
                },
              ] as const
            ).map((field) => {
              const val = vatValues[field.key];
              const isNetPay = field.key === "netPay";
              return (
                <div
                  key={field.key}
                  className={
                    isNetPay
                      ? "calc-display-well rounded-xl p-2 space-y-1 border-amber-500/35"
                      : "space-y-0.5"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`vat-calc-${field.key}`}
                      className={`text-[11px] font-bold ${isNetPay ? "calc-net-label" : ""}`}
                    >
                      {field.label}
                    </label>
                    <span className="text-[10px] opacity-60">{field.hint}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1 min-w-0">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono font-semibold opacity-50"
                      >
                        Br
                      </span>
                      <input
                        id={`vat-calc-${field.key}`}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0.00"
                        value={val}
                        onChange={(e) => handleVatFieldChange(field.key, e.target.value)}
                        className="calc-vat-input w-full h-8 pl-7 pr-2.5 rounded-lg text-xs font-mono font-bold tabular-nums text-right focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!val.trim()}
                      onClick={() => handleCopyVatField(field.key, val)}
                      title={`Copy ${field.label}`}
                      aria-label={`Copy ${field.label}`}
                      className="calc-icon-btn shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg disabled:opacity-35 cursor-pointer active:scale-95"
                    >
                      {copiedVatKey === field.key ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-1 border-t border-slate-900/10 dark:border-white/10 text-[10px] opacity-60 flex items-center justify-between gap-2">
            <span>VAT 15% · WHT 3% above 20,000 Br</span>
            <span className="font-mono shrink-0">{toggleShortcutHint}</span>
          </div>
        </div>
      )}
    </div>
  );
}
