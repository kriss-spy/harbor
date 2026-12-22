"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";

/** Search text is separate from the submitted value: only choosing an option selects it. */
export function SearchSelect({
  label,
  name,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  name: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((option) =>
    terms.every((term) => option.label.toLocaleLowerCase().includes(term)),
  );
  const selected = options.find((option) => option.value === value);
  const activeOption = open && active >= 0 && active < matches.length;

  useEffect(() => {
    if (open && active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active, query]);

  function show() {
    setQuery("");
    setActive(-1);
    setOpen(true);
  }
  function choose(option: { value: string; label: string }) {
    onChange(option.value);
    setQuery("");
    setOpen(false);
    setActive(-1);
    input.current?.focus();
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div
        className="suggestion-field"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setOpen(false);
            setQuery("");
            setActive(-1);
          }
        }}
      >
        <div className="search-select-control">
          <input
            ref={input}
            id={id}
            value={open ? query : (selected?.label ?? "")}
            placeholder={`Search ${label.toLowerCase()}…`}
            autoComplete="off"
            disabled={disabled}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={`${id}-options`}
            aria-describedby={`${id}-hint`}
            aria-activedescendant={
              activeOption ? `${id}-option-${active}` : undefined
            }
            onFocus={show}
            onClick={() => {
              if (!open) show();
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              onChange("");
              setActive(-1);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!open) show();
                if (matches.length)
                  setActive((current) =>
                    e.key === "ArrowDown"
                      ? !open || current < 0 || current >= matches.length
                        ? 0
                        : (current + 1) % matches.length
                      : !open || current < 0 || current >= matches.length
                        ? matches.length - 1
                        : (current - 1 + matches.length) % matches.length,
                  );
              } else if (e.key === "Enter" && open) {
                e.preventDefault();
                if (activeOption) choose(matches[active]);
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                setActive(-1);
                setQuery("");
              } else if (e.key === "Tab") {
                setOpen(false);
                setActive(-1);
              }
            }}
          />
          <input type="hidden" name={name} value={selected?.value ?? ""} />
          <button
            type="button"
            className="suggestion-toggle"
            tabIndex={-1}
            disabled={disabled}
            aria-label={`Show ${label.toLowerCase()} options`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (open) {
                setOpen(false);
                setActive(-1);
              } else {
                input.current?.focus();
                show();
              }
            }}
          >
            <ChevronDown size={18} />
          </button>
        </div>
        {open && (
          <ul
            ref={list}
            id={`${id}-options`}
            className="suggestion-options search-select-options"
            role="listbox"
            aria-label={`${label} options`}
          >
            {matches.map((option, index) => (
              <li
                key={option.value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option.value === value}
                data-active={active === index || undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                {option.value === value && (
                  <Check size={16} aria-hidden="true" />
                )}
              </li>
            ))}
            {!matches.length && (
              <li className="search-select-empty" role="presentation">
                No matching repositories
              </li>
            )}
          </ul>
        )}
      </div>
      <small id={`${id}-hint`} role="status" aria-live="polite">
        {open
          ? `${matches.length} ${matches.length === 1 ? "repository" : "repositories"} found`
          : "Search by owner or repository name."}
      </small>
    </div>
  );
}
