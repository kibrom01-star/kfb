import React, { useMemo } from "react";
import { useData } from "../../context/DataContext";
import { AutocompleteInput } from "./AutocompleteInput";
import { buildLoadedBySuggestions } from "../../lib/loadedByHistory";

interface LoadedByFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  label?: string;
  labelClassName?: string;
  inputClassName?: string;
  id?: string;
}

export function LoadedByField({
  value,
  onChange,
  disabled = false,
  required = false,
  placeholder = "e.g. Abebe, Bekele & Team",
  label = "Loaded By",
  labelClassName = "app-label",
  inputClassName = "app-input",
  id,
}: LoadedByFieldProps) {
  const { sales = [], orders = [] } = useData();

  const suggestions = useMemo(
    () => buildLoadedBySuggestions({ sales, orders }),
    [sales, orders, value]
  );

  const quickChips = suggestions.slice(0, 4);

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className={labelClassName}>
          {label}
        </label>
      )}
      <AutocompleteInput<string>
        id={id}
        required={required}
        disabled={disabled}
        minChars={0}
        maxResults={10}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        items={suggestions}
        getPrimaryLabel={(item) => item}
        getSearchText={(item) => item}
        onSelect={(item) => onChange(item)}
        className={inputClassName}
      />
      {!disabled && quickChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] font-bold uppercase text-muted-foreground mr-0.5">
            Previous:
          </span>
          {quickChips.map((crew) => {
            const isSelected = value.trim().toLowerCase() === crew.toLowerCase();
            return (
              <button
                key={crew}
                type="button"
                onClick={() => onChange(crew)}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold transition cursor-pointer ${
                  isSelected
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white dark:bg-slate-900 text-foreground border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {crew}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
