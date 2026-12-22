"use client";

import { useRef, useState } from "react";
import { Check, X } from "lucide-react";

function localDay(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function LastWorkedEditor({
  manualDate,
  date,
  label,
  disabled,
  busy,
  onSave,
}: {
  manualDate?: string | null;
  date: string | null;
  label: string;
  disabled: boolean;
  busy: boolean;
  onSave: (date: string | null) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setEditing(false);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const save = async (value: string | null) => {
    if (busy) return;
    if (await onSave(value)) close();
    else setError("Could not save. Your date is still here.");
  };

  if (!editing || disabled)
    return (
      <strong>
        {disabled ? (
          label
        ) : (
          <button
            type="button"
            className="editable-value"
            ref={trigger}
            aria-label="Edit last worked"
            title={
              date
                ? `${date} · ${date === manualDate ? "Recorded activity" : "Detected human commit"}`
                : "Record activity"
            }
            disabled={busy}
            onClick={() => {
              setDraft(
                date ? localDay(date) : localDay(new Date().toISOString()),
              );
              setError("");
              setEditing(true);
            }}
          >
            {label}
          </button>
        )}
      </strong>
    );

  return (
    <form
      className="last-worked-editor detail-value-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(draft)) {
          setError("Enter a date as YYYY-MM-DD.");
          return;
        }
        const [year, month, day] = draft.split("-").map(Number);
        const value = new Date(year, month - 1, day);
        if (
          !Number.isFinite(value.getTime()) ||
          localDay(value.toISOString()) !== draft
        ) {
          setError("Enter a valid date.");
          return;
        }
        if (value.getTime() > Date.now()) {
          setError("Last worked cannot be in the future.");
          return;
        }
        void save(value.toISOString());
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) close();
        }
      }}
    >
      <input
        autoFocus
        aria-label="Last worked date"
        aria-invalid={!!error}
        placeholder="YYYY-MM-DD"
        value={draft}
        disabled={busy}
        maxLength={10}
        onChange={(event) => {
          setDraft(event.target.value);
          setError("");
        }}
      />
      <button
        type="submit"
        className="icon-button"
        aria-label="Save last worked"
        disabled={busy}
      >
        <Check size={16} />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Cancel last worked edit"
        disabled={busy}
        onClick={close}
      >
        <X size={16} />
      </button>
      <button
        type="button"
        className="text-button"
        disabled={busy}
        onClick={() => void save(new Date().toISOString())}
      >
        Today
      </button>
      {manualDate && (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => void save(null)}
        >
          Use detected activity
        </button>
      )}
      {error && (
        <span className="detail-edit-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
