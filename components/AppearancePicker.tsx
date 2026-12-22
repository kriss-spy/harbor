"use client";

import { ButtonLabel } from "./ButtonLabel";
import { Select } from "@/components/Select";
import { useEffect, useMemo, useState } from "react";
import {
  appearanceOf,
  iconLabel,
  projectColors,
  type Appearance,
} from "@/lib/appearance";
import { CatalogIcon, ProjectIcon } from "./ProjectIcon";
import {
  commonIcons,
  loadIconCatalog,
  type IconEntry,
} from "@/lib/icon-catalog";
type Entry = IconEntry;
const common = commonIcons.map((e) => e.id);
export default function AppearancePicker({
  project,
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  project: { name: string; appearance?: Appearance };
  value: Appearance;
  onChange: (v: Appearance) => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(compact);
  const [catalog, setCatalog] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Common");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("harbor-recent-icons") ?? "[]",
      );
      if (Array.isArray(saved))
        setRecent(saved.filter((v) => typeof v === "string").slice(0, 12));
    } catch {}
  }, []);
  useEffect(() => {
    if (!open || catalog.length) return;
    let active = true;
    setError("");
    loadIconCatalog()
      .then((entries) => {
        if (active) setCatalog(entries);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, [open, catalog.length, catalogAttempt]);
  const entries = useMemo(
    () =>
      (catalog.length ? catalog : commonIcons)
        .filter((e) => {
          if (search.trim())
            return [e.name, e.id, ...e.aliases]
              .join(" ")
              .toLowerCase()
              .includes(search.trim().toLowerCase());
          return category === "Common"
            ? common.includes(e.id)
            : category === "Recent"
              ? recent.includes(e.id)
              : category === "All symbols"
                ? e.id.startsWith("tabler:")
                : category === "Technology"
                  ? e.id.startsWith("devicon:")
                  : e.category === category;
        })
        .sort((a, b) =>
          !search.trim() && category === "Common"
            ? common.indexOf(a.id) - common.indexOf(b.id)
            : !search.trim() && category === "Recent"
              ? recent.indexOf(a.id) - recent.indexOf(b.id)
              : a.name.localeCompare(b.name),
        ),
    [catalog, search, category, recent],
  );
  function choose(id: string) {
    onChange({ ...value, icon: id });
    const next = [id, ...recent.filter((v) => v !== id)].slice(0, 12);
    setRecent(next);
    try {
      localStorage.setItem("harbor-recent-icons", JSON.stringify(next));
    } catch {}
  }
  return (
    <fieldset
      className={
        "appearance-picker" + (compact ? " appearance-picker-compact" : "")
      }
      disabled={disabled}
    >
      <legend>{compact ? "Icon & color" : "Project appearance"}</legend>
      <input type="hidden" name="appearance" value={JSON.stringify(value)} />
      {!compact && (
        <div className="appearance-preview">
          <ProjectIcon project={{ ...project, appearance: value }} />
          <span>{iconLabel(value.icon)}</span>
          <button
            type="button"
            className="button secondary"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <ButtonLabel
              label="Choose icon"
              alternate="Hide icons"
              showAlternate={open}
            />
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => onChange({ ...value, icon: "tabler:folder" })}
          >
            Reset to Folder
          </button>
        </div>
      )}
      <div
        className="appearance-colors"
        role="group"
        aria-label="Project color"
      >
        {projectColors.map((color, i) => (
          <button
            key={color}
            type="button"
            className={"color-swatch color-" + i}
            aria-label={color}
            title={color}
            aria-pressed={value.color === color}
            onClick={() => onChange({ ...value, color })}
          >
            <span className="color-swatch-check" aria-hidden="true">
              ✓
            </span>
            <span>{color}</span>
          </button>
        ))}
      </div>
      {open && (
        <div className="icon-picker">
          <input
            autoFocus={compact}
            aria-label="Search icons"
            placeholder="Search symbols or technologies…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            aria-label="Icon category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {[
              ...new Set([
                "Common",
                "Recent",
                "All symbols",
                "Technology",
                ...catalog
                  .filter((e) => e.id.startsWith("tabler:"))
                  .map((e) => e.category),
              ]),
            ].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          {error && (
            <div role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="button secondary"
                onClick={() => setCatalogAttempt((attempt) => attempt + 1)}
              >
                Retry icon catalog
              </button>
            </div>
          )}
          {!catalog.length && !error && (
            <p role="status">Loading icon catalog…</p>
          )}
          {(catalog.length > 0 ||
            (!search.trim() && category === "Common")) && (
            <>
              <p className="muted" role="status">
                {entries.length} icons
                {entries.length > 120
                  ? " · narrow your search to see more"
                  : ""}
              </p>
              <div
                className="icon-options"
                role="group"
                aria-label="Icon choices"
                onKeyDown={(e) => {
                  const keys = [
                    "ArrowRight",
                    "ArrowLeft",
                    "ArrowDown",
                    "ArrowUp",
                    "Home",
                    "End",
                  ];
                  if (!keys.includes(e.key)) return;
                  const buttons = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>(
                      "button",
                    ),
                  );
                  const index = buttons.indexOf(e.target as HTMLButtonElement);
                  if (index < 0) return;
                  e.preventDefault();
                  const columns = Math.max(
                    1,
                    Math.round(e.currentTarget.clientWidth / 64),
                  );
                  const target =
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? buttons.length - 1
                        : index +
                          (e.key === "ArrowRight"
                            ? 1
                            : e.key === "ArrowLeft"
                              ? -1
                              : e.key === "ArrowDown"
                                ? columns
                                : -columns);
                  buttons[
                    Math.max(0, Math.min(buttons.length - 1, target))
                  ]?.focus();
                }}
              >
                {entries.slice(0, 120).map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    aria-label={entry.name}
                    aria-pressed={value.icon === entry.id}
                    title={entry.name}
                    onClick={() => choose(entry.id)}
                  >
                    <CatalogIcon id={entry.id} size={18} />
                    <span>{entry.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </fieldset>
  );
}
