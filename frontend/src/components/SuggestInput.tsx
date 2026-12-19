"use client";

import { useId, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Suggestion } from "@/data/routes";

interface SuggestInputProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  suggestions: Suggestion[];
  placeholder?: string;
  suggestionHint?: string;
  readOnly?: boolean;
  required?: boolean;
  error?: string;
}

export default function SuggestInput({
  id,
  label,
  value,
  onChange,
  suggestions,
  placeholder,
  suggestionHint = "Sample suggestions · type any station",
  readOnly = false,
  required = true,
  error,
}: SuggestInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-suggestions`;
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const matches = useMemo(() => {
    const query = value.trim().toLocaleLowerCase();
    if (!query) return suggestions.slice(0, 5);
    return suggestions
      .filter(({ label: suggestionLabel, value: suggestionValue }) =>
        `${suggestionLabel} ${suggestionValue}`.toLocaleLowerCase().includes(query),
      )
      .slice(0, 5);
  }, [suggestions, value]);

  function choose(suggestion: Suggestion) {
    onChange(suggestion.value);
    setIsOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && matches.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => (index + 1) % matches.length);
    } else if (event.key === "ArrowUp" && matches.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? matches.length - 1 : index - 1));
    } else if (event.key === "Enter" && isOpen && activeIndex >= 0) {
      event.preventDefault();
      choose(matches[activeIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className="relative min-w-0">
      <label htmlFor={inputId} className="field-label">
        {label}
      </label>
      <input
        id={inputId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen && matches.length > 0}
        aria-controls={listId}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        aria-required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : undefined}
        autoComplete="off"
        readOnly={readOnly}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          setIsOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
        onKeyDown={handleKeyDown}
        className="field-input"
      />
      {error ? <p id={`${inputId}-error`} role="alert" className="mt-1 text-[11px] text-[var(--red)]">{error}</p> : null}
      {isOpen && matches.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-1 shadow-[0_12px_30px_rgb(15_23_42/12%)]"
        >
          {matches.map((suggestion, index) => (
            <li
              key={suggestion.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`min-h-11 rounded-lg ${index === activeIndex ? "bg-[var(--subtle)]" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(suggestion)}
            >
              <span className="flex min-h-11 items-center break-words rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] [overflow-wrap:anywhere] hover:bg-[var(--subtle)]">
                {suggestion.label}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1 text-[11px] text-[var(--text-muted)]">{suggestionHint}</p>
    </div>
  );
}