"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

function tokenRange(value: string, cursor: number) {
  const start = value.slice(0, cursor).lastIndexOf(",") + 1;
  const next = value.indexOf(",", cursor);
  return { start, end: next < 0 ? value.length : next };
}

export function ClassificationInput({
  label,
  value,
  options,
  onChange,
  placeholder,
  multiple = true,
  disabled = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder: string;
  multiple?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState({ up: false, height: 180 });
  const matches = options.filter(
    (option) =>
      !query || option.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const selected = multiple
    ? value.split(",").map((v) => v.trim())
    : [value.trim()];
  const activeOption =
    open && !disabled && active >= 0 && active < matches.length;

  useLayoutEffect(() => {
    if (!open || disabled) return;
    const place = () => {
      const rect = input.current?.getBoundingClientRect();
      if (!rect) return;
      const panel = input.current
        ?.closest(".detail-scroll")
        ?.getBoundingClientRect();
      const actions = input.current
        ?.closest("form")
        ?.querySelector(".classification-edit-actions")
        ?.getBoundingClientRect();
      const above = rect.top - Math.max(8, panel?.top ?? 8) - 4;
      const below =
        Math.min(
          innerHeight - 8,
          panel?.bottom ?? innerHeight - 8,
          actions ? actions.top - 8 : innerHeight - 8,
        ) -
        rect.bottom -
        4;
      const wanted = Math.min(
        180,
        matches.length ? matches.length * 40 + 10 : 50,
      );
      const up = below < wanted && above > below;
      const height = Math.max(0, Math.min(180, up ? above : below));
      setPlacement((current) =>
        current.up === up && current.height === height
          ? current
          : { up, height },
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, disabled, matches.length]);

  useEffect(() => {
    if (open && active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active, query]);

  function show() {
    setOpen(true);
    setQuery(null);
    setActive(-1);
  }
  function close() {
    setOpen(false);
    setQuery(null);
    setActive(-1);
  }
  function choose(option: string) {
    let next = option;
    if (multiple) {
      if (query === null) next = [...selected, option].join(", ");
      else {
        const range = tokenRange(
          value,
          input.current?.selectionStart ?? value.length,
        );
        next = value.slice(0, range.start) + option + value.slice(range.end);
      }
      next = [
        ...new Set(
          next
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ].join(", ");
    }
    onChange(next);
    close();
    input.current?.focus();
    requestAnimationFrame(() =>
      input.current?.setSelectionRange(next.length, next.length),
    );
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div
        className="suggestion-field"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) close();
        }}
      >
        <div className="search-select-control">
          <input
            id={id}
            ref={input}
            value={value}
            placeholder={placeholder}
            maxLength={multiple ? 10000 : 100}
            disabled={disabled}
            autoFocus={autoFocus}
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open && !disabled}
            aria-controls={id + "-options"}
            aria-activedescendant={
              activeOption ? `${id}-option-${active}` : undefined
            }
            onFocus={show}
            onClick={() => {
              if (!open) show();
            }}
            onChange={(event) => {
              const text = event.target.value;
              const range = multiple
                ? tokenRange(text, event.target.selectionStart ?? text.length)
                : { start: 0, end: text.length };
              setQuery(text.slice(range.start, range.end).trim());
              setOpen(true);
              setActive(-1);
              onChange(text);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!open) show();
                if (matches.length)
                  setActive((current) =>
                    event.key === "ArrowDown"
                      ? !open || current < 0 || current >= matches.length
                        ? 0
                        : (current + 1) % matches.length
                      : !open || current < 0 || current >= matches.length
                        ? matches.length - 1
                        : (current - 1 + matches.length) % matches.length,
                  );
              } else if (event.key === "Enter" && open) {
                event.preventDefault();
                if (activeOption) choose(matches[active]);
                else close();
              } else if (event.key === "Escape" && open) {
                event.preventDefault();
                event.stopPropagation();
                close();
              } else if (event.key === "Tab") close();
            }}
          />
          <button
            type="button"
            className="suggestion-toggle"
            tabIndex={-1}
            disabled={disabled}
            aria-label={`Show ${label.toLowerCase()} options`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const wasOpen = open;
              input.current?.focus();
              if (wasOpen) close();
              else show();
            }}
          >
            <ChevronDown size={18} />
          </button>
        </div>
        {open && !disabled && (
          <ul
            id={id + "-options"}
            ref={list}
            className="suggestion-options search-select-options"
            data-side={placement.up ? "top" : "bottom"}
            style={{ maxHeight: placement.height }}
            role="listbox"
            aria-label={`${label} options`}
            aria-multiselectable={multiple || undefined}
          >
            {matches.map((option, index) => (
              <li
                key={option}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={selected.includes(option)}
                data-active={active === index || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                <span>{option}</span>
                {selected.includes(option) && (
                  <Check size={16} aria-hidden="true" />
                )}
              </li>
            ))}
            {!matches.length && (
              <li className="search-select-empty" role="presentation">
                {options.length ? "No matching options" : "No existing values"}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
