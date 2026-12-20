import React, { useState, useRef, useMemo } from "react";

export interface AutocompleteMetaChip {
  label: string;
  value: string;
}

interface AutocompleteInputProps<T> {
  value: string;
  onChange: (value: string) => void;
  items: T[];
  getPrimaryLabel: (item: T) => string;
  getSearchText: (item: T) => string;
  getMetaChips?: (item: T) => AutocompleteMetaChip[];
  onSelect: (item: T) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  minChars?: number;
  maxResults?: number;
}

export function AutocompleteInput<T>({
  value,
  onChange,
  items,
  getPrimaryLabel,
  getSearchText,
  getMetaChips,
  onSelect,
  placeholder,
  required,
  disabled,
  className = "app-input",
  id,
  minChars = 1,
  maxResults = 8,
}: AutocompleteInputProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    const q = value.trim().replace(/\s+/g, " ").toLowerCase();
    if (q.length < minChars) return [];
    if (q.length === 0) {
      return items.slice(0, maxResults);
    }

    const prefixMatches: T[] = [];
    const containsMatches: T[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const primary = getPrimaryLabel(item).trim().replace(/\s+/g, " ").toLowerCase();
      const searchStr = getSearchText(item).replace(/\s+/g, " ").toLowerCase();
      if (primary.startsWith(q)) {
        prefixMatches.push(item);
      } else if (searchStr.includes(q)) {
        containsMatches.push(item);
      }
    }

    return [...prefixMatches, ...containsMatches].slice(0, maxResults);
  }, [value, items, minChars, maxResults, getPrimaryLabel, getSearchText]);

  const showDropdown = isOpen && !disabled && suggestions.length > 0;

  const handleSelectItem = (item: T) => {
    onSelect(item);
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      if (suggestions[activeIndex]) {
        e.preventDefault();
        handleSelectItem(suggestions[activeIndex]);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        id={id}
        type="text"
        required={required}
        disabled={disabled}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          if (value.trim().length >= minChars) {
            setIsOpen(true);
          }
        }}
        onBlur={() => {
          setTimeout(() => setIsOpen(false), 150);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setIsOpen(true);
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
        className={className}
      />

      {showDropdown && (
        <div
          className="absolute left-0 right-0 top-full mt-1 z-[90] max-h-60 overflow-y-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-border/50"
          role="listbox"
        >
          {suggestions.map((item, idx) => {
            const label = getPrimaryLabel(item);
            const chips = getMetaChips ? getMetaChips(item).filter((c) => Boolean(c.value)) : [];
            const isHighlighted = idx === activeIndex;
            return (
              <button
                key={`${label}-${idx}`}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectItem(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full text-left px-3 py-2 transition cursor-pointer ${
                  isHighlighted
                    ? "bg-slate-100 dark:bg-slate-800"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                }`}
              >
                <div className="font-bold text-xs text-foreground truncate">{label}</div>
                {chips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {chips.map((c) => (
                      <span
                        key={`${c.label}-${c.value}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        <span className="font-bold text-muted-foreground">{c.label}:</span>
                        <span className="font-mono font-semibold text-foreground">{c.value}</span>
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
