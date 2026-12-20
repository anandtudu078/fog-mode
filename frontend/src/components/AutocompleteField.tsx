"use client";

import { useId, useState } from "react";
import type { KeyboardEvent } from "react";

export interface AutocompleteOption {
  value: string;
  label: string;
  detail?: string;
}

interface AutocompleteFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSelectOption?: (option: AutocompleteOption) => void;
  options: AutocompleteOption[];
  placeholder?: string;
  suggestionHint: string;
  readOnly?: boolean;
  error?: string;
}

export default function AutocompleteField({
  id,
  label,
  value,
  onChange,
  onSelectOption,
  options,
  placeholder,
  suggestionHint,
  readOnly = false,
  error,
}: AutocompleteFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-suggestions`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  function choose(option: AutocompleteOption) {
    onChange(option.value);
    onSelectOption?.(option);
    setIsOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => (index < 0 || index >= options.length - 1 ? 0 : index + 1));
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => (index <= 0 || index >= options.length ? options.length - 1 : index - 1));
    } else if (event.key === "Enter" && isOpen && options[activeIndex]) {
      event.preventDefault();
      choose(options[activeIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className="relative min-w-0">
      <label htmlFor={inputId} className="field-label">{label}</label>
      <input
        id={inputId}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen && options.length > 0}
        aria-controls={listId}
        aria-activedescendant={activeIndex >= 0 && activeIndex < options.length ? `${listId}-${activeIndex}` : undefined}
        aria-required="true"
        aria-invalid={Boolean(error)}
        aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(" ")}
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
        className="field-input min-h-11"
      />
      {error ? <p id={errorId} role="alert" className="mt-1 text-[11px] text-[var(--red)]">{error}</p> : null}
      {isOpen && options.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-1 shadow-[0_12px_30px_rgb(15_23_42/12%)]"
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`min-h-11 cursor-pointer rounded-lg px-3 py-2 ${index === activeIndex ? "bg-[var(--subtle)]" : "hover:bg-[var(--subtle)]"}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              <span className="block break-words text-sm text-[var(--text-primary)] [overflow-wrap:anywhere]">{option.label}</span>
              {option.detail ? <span className="mt-0.5 block break-words text-[10px] text-[var(--text-muted)] [overflow-wrap:anywhere]">{option.detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p id={hintId} className="mt-1 text-[11px] text-[var(--text-muted)]">{suggestionHint}</p>
    </div>
  );
}