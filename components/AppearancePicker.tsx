"use client";

import { ButtonLabel } from "./ButtonLabel";
import { Select } from "@/components/Select";
import { Check, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  type ProjectColor,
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

const palette = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "purple",
  "rose",
  "pink",
  "slate",
] as const satisfies readonly ProjectColor[];

function displayName(id: string) {
  if (id === "tabler:device-desktop") return "Desktop";
  if (id === "tabler:device-gamepad-2") return "Gamepad";
  const name = iconLabel(id);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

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
  const titleId = useId();
  const [open, setOpen] = useState(compact);
  const [catalog, setCatalog] = useState<IconEntry[]>([]);
  const [error, setError] = useState("");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Common");
  const searchInput = useRef<HTMLInputElement>(null);
  const [previewColor, setPreviewColor] = useState<ProjectColor>();
  const preview = { ...value, color: previewColor ?? value.color };
  const query = search.trim().toLowerCase();
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (compact && window.matchMedia("(pointer: fine)").matches)
      searchInput.current?.focus({ preventScroll: true });
  }, [compact]);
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
  const categories = useMemo(() => {
    const symbols = catalog.filter((entry) => entry.id.startsWith("tabler:"));
    const names = new Set(symbols.map((entry) => entry.category));
    return [
      "Common",
      "Recent",
      "All symbols",
      "Technology",
      ...Array.from(names).sort(),
    ];
  }, [catalog]);
  const entries = useMemo(
    () =>
      (catalog.length ? catalog : commonIcons)
        .filter((e) => {
          if (query)
            return [e.name, e.id, ...e.aliases]
              .join(" ")
              .toLowerCase()
              .includes(query);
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
          !query && category === "Common"
            ? common.indexOf(a.id) - common.indexOf(b.id)
            : !query && category === "Recent"
              ? recent.indexOf(a.id) - recent.indexOf(b.id)
              : a.name.localeCompare(b.name),
        ),
    [catalog, query, category, recent],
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
      aria-labelledby={titleId}
    >
      <input type="hidden" name="appearance" value={JSON.stringify(value)} />
      <div className="appearance-preview">
        <ProjectIcon project={{ ...project, appearance: preview }} size={22} />
        <div className="appearance-caption">
          <strong id={titleId}>
            {compact ? "Icon & color" : "Project appearance"}
          </strong>
          <span>
            {displayName(value.icon)} · {preview.color}
          </span>
        </div>
        {!compact && (
          <div className="appearance-actions">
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
              disabled={value.icon === "tabler:folder"}
              onClick={() => onChange({ ...value, icon: "tabler:folder" })}
            >
              Reset to Folder
            </button>
          </div>
        )}
      </div>
      <div
        className="appearance-colors"
        role="group"
        aria-label="Project color"
      >
        {palette.map((color) => (
          <button
            key={color}
            type="button"
            className={"color-swatch color-" + projectColors.indexOf(color)}
            aria-label={color}
            title={color}
            aria-pressed={value.color === color}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setPreviewColor(color);
            }}
            onPointerLeave={() => setPreviewColor(undefined)}
            onFocus={(event) => {
              if (event.target.matches(":focus-visible"))
                setPreviewColor(color);
            }}
            onBlur={() => setPreviewColor(undefined)}
            onClick={() => {
              setPreviewColor(undefined);
              onChange({ ...value, color });
            }}
          >
            <span>
              {value.color === color && (
                <Check size={16} strokeWidth={3} aria-hidden="true" />
              )}
            </span>
          </button>
        ))}
      </div>
      {open && (
        <div className="icon-picker">
          <div className="icon-picker-tools">
            <div className="icon-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={searchInput}
                aria-label="Search icons"
                placeholder="Search icons"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  title="Clear search"
                  onClick={() => {
                    setSearch("");
                    searchInput.current?.focus();
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            {!query && (
              <Select
                aria-label="Icon category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {error && (
            <div className="icon-picker-error" role="alert">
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
            <p className="icon-message" role="status">
              Loading icon catalog…
            </p>
          )}
          {(catalog.length > 0 || (!query && category === "Common")) && (
            <>
              <p
                className={
                  entries.length && entries.length <= 120
                    ? "sr-only"
                    : "icon-message"
                }
                role="status"
              >
                {!entries.length
                  ? query
                    ? "No icons found. Try another search."
                    : "No recent icons yet."
                  : entries.length > 120
                    ? `Showing 120 of ${entries.length}. Search to narrow results.`
                    : `${entries.length} icons`}
              </p>
              <div
                key={query || category}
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
                  const columns = getComputedStyle(
                    e.currentTarget,
                  ).gridTemplateColumns.split(" ").length;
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
                    className={
                      value.icon === entry.id
                        ? "color-" + projectColors.indexOf(value.color)
                        : undefined
                    }
                    aria-label={entry.name}
                    aria-pressed={value.icon === entry.id}
                    title={entry.name}
                    onClick={() => choose(entry.id)}
                  >
                    <CatalogIcon id={entry.id} size={21} />
                    <span>{displayName(entry.id)}</span>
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
