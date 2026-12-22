"use client";

import { useEffect, useId, useRef, useState } from "react";
import { previousCardFields } from "./usePortfolioLayout";
import { Columns3 } from "lucide-react";

const fields = [
  ["description", "Description"],
  ["lifecycle", "Lifecycle"],
  ["lastWorked", "Last worked"],
  ["projectType", "Project type"],
  ["languages", "Languages"],
  ["issues", "Open issues"],
  ["locations", "Environments"],
] as const;

export function BoardCardFields({
  value = [],
  migrated,
  onChange,
}: {
  value?: string[];
  migrated?: boolean;
  onChange: (fields: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    wrapper.current?.querySelector<HTMLInputElement>("input")?.focus();
    const outside = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div
      className="board-field-preferences"
      ref={wrapper}
      onBlur={(event) => {
        // Touching a label can blur its checkbox before the label activates it.
        // Outside taps are handled by pointerdown; only dismiss known focus moves.
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <button
        type="button"
        className="button tool"
        ref={trigger}
        aria-label="Card fields"
        title="Card fields"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Columns3 size={15} />
        <span>Card fields</span>
      </button>
      {open && (
        <div
          className="popover card-fields-menu"
          id={id}
          role="group"
          aria-label="Card fields"
        >
          {(value.length > 0 || migrated) && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                wrapper.current
                  ?.querySelector<HTMLInputElement>("input")
                  ?.focus();
                onChange(value.length ? [] : [...previousCardFields]);
              }}
            >
              {value.length ? "Hide all" : "Restore previous fields"}
            </button>
          )}
          {fields.map(([field, label]) => (
            <label key={field}>
              <input
                type="checkbox"
                checked={value.includes(field)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value, field]
                      : value.filter((selected) => selected !== field),
                  )
                }
              />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
