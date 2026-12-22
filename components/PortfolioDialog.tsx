"use client";
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  Filter as FilterIcon,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import {
  states,
  type Filter,
  type Project,
  type Location,
  type SavedView,
  type Resource,
  type ViewConfig,
} from "@/lib/domain";
import type { PropertyDefinition } from "@/lib/project-features";
import { appearanceOf } from "@/lib/appearance";
import { ButtonLabel } from "./ButtonLabel";
import { Select } from "./Select";
import { RepositoryPicker } from "./RepositoryPicker";
import { ResourceFields } from "./ResourceFields";
import type { useRepositories } from "./useRepositories";
const AppearancePicker = dynamic(() => import("./AppearancePicker"));
type ClientToken = {
  id: string;
  name: string;
  scope: "read" | "write";
  createdAt: string;
  revokedAt: string | null;
};
export type Data = {
  propertyDefinitions?: PropertyDefinition[];
  projects: Project[];
  locations: Location[];
  views: SavedView[];
  settings: {
    activityDays: number;
    portfolioName?: string;
    nameVersion?: number;
  };
  profile?: { displayName: string; version: number };
  github: { configured: boolean; installations: number };
  tokens: ClientToken[];
};
export type Modal = {
  kind:
    | "new"
    | "resource"
    | "copy"
    | "session"
    | "location"
    | "view"
    | "filters"
    | "token"
    | "purge"
    | "github"
    | "import"
    | "register";
  item?: unknown;
};
export const defaultColumnNames: Record<string, string> = {
  lifecycle: "Lifecycle",
  lastWorked: "Last worked",
  issues: "Open issues",
  closedIssues: "Closed issues",
  ratio: "Open issue ratio",
  languages: "Languages",
  databases: "Databases",
  platforms: "Platforms",
  projectType: "Project type",
  labels: "Labels",
  locations: "Environments",
  resources: "Resources",
};
const locationTypes = [
  "Device",
  "Desktop",
  "Laptop",
  "Remote VPS",
  "WSL",
  "Container",
];
export const fieldNames: Record<string, string> = {
  lifecycle: "Lifecycle",
  languages: "Languages",
  databases: "Databases",
  platforms: "Platforms",
  projectType: "Project type",
  labels: "Labels",
  location: "Environment",
  workingCopy: "Working copy in environment",
  provider: "Provider",
  open: "Open issues",
  closed: "Closed issues",
  ratio: "Open issue ratio (%)",
  lastWorked: "Last worked",
};
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  const controls = Children.map(children, (child) =>
    isValidElement(child) &&
    typeof child.type === "string" &&
    ["input", "select", "textarea"].includes(child.type)
      ? cloneElement(
          child as ReactElement<{
            id?: string;
            "aria-label"?: string;
            "aria-describedby"?: string;
          }>,
          {
            id,
            "aria-label": label,
            "aria-describedby": hint ? id + "-hint" : undefined,
          },
        )
      : child,
  );
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {controls}
      {hint && <small id={id + "-hint"}>{hint}</small>}
    </div>
  );
}
function SuggestionField({
  label,
  name,
  initialValue,
  options,
  defaultOption,
}: {
  label: string;
  name: string;
  initialValue: string;
  options: string[];
  defaultOption?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (open && active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const choose = (option: string) => {
    setValue(option);
    setOpen(false);
    setActive(-1);
    input.current?.focus();
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div
        className="suggestion-field"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setOpen(false);
            setActive(-1);
          }
        }}
      >
        <input
          ref={input}
          id={id}
          name={name}
          value={value}
          maxLength={100}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="none"
          aria-expanded={open}
          aria-controls={id + "-options"}
          aria-activedescendant={
            open && active >= 0 ? `${id}-option-${active}` : undefined
          }
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setValue(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActive((current) =>
                e.key === "ArrowDown"
                  ? !open || current < 0
                    ? 0
                    : (current + 1) % options.length
                  : !open || current < 0
                    ? options.length - 1
                    : (current - 1 + options.length) % options.length,
              );
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (active >= 0) choose(options[active]);
              else setOpen(false);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              setActive(-1);
            } else if (e.key === "Tab") {
              setOpen(false);
              setActive(-1);
            }
          }}
        />
        <button
          className="suggestion-toggle"
          type="button"
          tabIndex={-1}
          aria-label={`Show ${label.toLowerCase()} options`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            input.current?.focus();
            setOpen(!open);
            setActive(-1);
          }}
        >
          <ChevronDown size={18} />
        </button>
        {open && (
          <ul
            ref={list}
            id={id + "-options"}
            className="suggestion-options"
            role="listbox"
            aria-label={`${label} options`}
          >
            {options.map((option, index) => (
              <li
                key={option}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={active === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(option)}
              >
                <span>{option}</span>
                {option === defaultOption && (
                  <span className="suggestion-default">Default</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
export function PortfolioDialog({
  modal,
  selected,
  data,
  view,
  busy,
  repoList,
  close,
  onSave,
  onDelete,
  onFilters,
  onRegisterScoped,
}: {
  modal: Modal;
  selected: Project | null;
  data: Data;
  view: ViewConfig;
  busy: boolean;
  repoList: ReturnType<typeof useRepositories>;
  close: () => void;
  onSave: (input: Record<string, unknown>) => Promise<void>;
  onDelete: () => Promise<void>;
  onFilters: (filters: Filter[]) => void;
  onRegisterScoped: () => void;
}) {
  const kind = modal.kind,
    item = modal.item as Record<string, unknown> | undefined;
  const [appearance, setAppearance] = useState(() =>
    appearanceOf(selected ?? { name: "" }),
  );
  const [filters, setFilters] = useState<Filter[]>(view.filters);
  const [error, setError] = useState("");
  const [repoChoice, setRepoChoice] = useState("");
  const githubRepos = repoList.items;
  const [repoSelection, setRepoSelection] = useState<Set<string>>(
    () => new Set(),
  );
  const [locationId, setLocationId] = useState(
    String(item?.locationId ?? data.locations[0]?.id ?? ""),
  );
  const [copyKind, setCopyKind] = useState(String(item?.kind ?? "copy"));
  const [retryKey] = useState(() => crypto.randomUUID());
  const dialog = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previous.current = document.activeElement as HTMLElement;
    dialog.current
      ?.querySelector<HTMLElement>(
        kind === "import" || kind === "register"
          ? ".repository-search input"
          : "input,select,textarea,button",
      )
      ?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !busy) close();
      if (e.key === "Tab") {
        const elements = Array.from(
          dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled):not([tabindex='-1']),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]",
          ) ?? [],
        ).filter((node) => node.getClientRects().length > 0);
        if (!elements?.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      previous.current?.focus();
    };
  }, [close, busy]);
  const titles = {
    new: "New project",
    resource: item ? "Edit resource" : "Add resource",
    copy: item ? "Edit path" : "Add working copy or worktree",
    session: item ? "Edit session reference" : "Add session reference",
    location: item ? "Edit environment" : "Add environment",
    view: item ? "Edit saved view" : "Save this view",
    filters: "Filter projects",
    token: "Create client token",
    purge: "Purge project permanently",
    github: "Connect an existing GitHub App",
    import: "Import GitHub repositories",
    register: selected ? "Attach a repository" : "Register a repository",
  };
  const name = String(item?.name ?? "");
  const dv = (key: string, fallback = "") => String(item?.[key] ?? fallback);
  const locationSelect = (
    <Select
      name="locationId"
      value={locationId}
      onChange={(e) => setLocationId(e.target.value)}
      required
    >
      <option value="">Choose an environment</option>
      {data.locations.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </Select>
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    try {
      if (kind === "filters") {
        onFilters(filters);
        return;
      }
      const f = new FormData(e.currentTarget);
      const input: Record<string, unknown> = Object.fromEntries(f.entries());
      if (kind === "new" || (kind === "register" && !selected))
        input.appearance = appearance;
      if (kind === "new") input.retryKey = retryKey;
      if (kind === "resource") {
        input.pinned = f.get("pinned") === "on";
        // Keep legacy export metadata when editing; the UI displays all resources.
        input.hidden = !!item?.hidden;
      }
      if (kind === "copy") {
        input.repositoryId = f.get("repositoryId") || null;
        input.parentId = f.get("parentId") || null;
      }
      if (kind === "session") {
        input.workingCopyId = f.get("workingCopyId") || null;
        input.lastUsedAt = f.get("lastUsedAt")
          ? new Date(String(f.get("lastUsedAt"))).toISOString()
          : null;
      }
      if (kind === "register") {
        if (f.get("scopeEnabled") === "on")
          input.scope = {
            path: String(f.get("scopePath") ?? "").trim(),
            sharedPaths: String(f.get("sharedPaths") ?? "")
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean),
            allowOverlap: f.get("allowOverlap") === "on",
          };
        if (!githubRepos.some((repo) => repo.fullName === repoChoice))
          throw new Error("Choose a repository from the search results.");
        input.retryKey = retryKey;
      }
      if (kind === "import") input.repositories = [...repoSelection];
      await onSave(input);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div
        className={
          "modal " +
          (kind === "filters"
            ? "filter-modal"
            : kind === "import"
              ? "import-modal"
              : "")
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        ref={dialog}
      >
        <div className="modal-heading">
          <h2 id="modal-title">{titles[kind]}</h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={close}
            disabled={busy}
          >
            <X size={19} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            {kind === "new" && (
              <>
                <p className="modal-intro">
                  A name is enough to start. Your project will arrive in Inbox.
                </p>
                <Field label="Project name">
                  <input
                    name="name"
                    required
                    maxLength={300}
                    placeholder="What are you working on?"
                  />
                </Field>
                <Field label="Description (optional)">
                  <textarea
                    name="description"
                    rows={3}
                    placeholder="A little context for your future self…"
                  />
                </Field>
              </>
            )}
            {kind === "register" && (
              <>
                <input type="hidden" name="repository" value={repoChoice} />
                <RepositoryPicker
                  single
                  loading={repoList.loading}
                  error={repoList.error}
                  onRetry={() => repoList.load(true)}
                  repositories={githubRepos}
                  projects={data.projects}
                  selected={new Set(repoChoice ? [repoChoice] : [])}
                  onSelect={(names) => setRepoChoice([...names][0] ?? "")}
                  busy={busy}
                />
                {!selected && (
                  <Field label="Project name">
                    <input
                      key={repoChoice}
                      name="name"
                      required
                      defaultValue={repoChoice.split("/")[1] ?? ""}
                    />
                  </Field>
                )}
              </>
            )}
            {(kind === "new" || (kind === "register" && !selected)) && (
              <AppearancePicker
                project={selected ?? { name: "New project" }}
                value={appearance}
                onChange={setAppearance}
              />
            )}
            {kind === "resource" && (
              <ResourceFields
                resource={item as Partial<Resource> | undefined}
                disabled={busy}
              />
            )}
            {kind === "location" && (
              <>
                <p className="modal-intro">
                  Treat separate contexts, such as a Windows host and WSL, as
                  separate environments.
                </p>
                <Field label="Display name">
                  <input
                    name="name"
                    defaultValue={name}
                    required
                    placeholder="Daily driver, Devbox, Laptop…"
                  />
                </Field>
                <div className="form-grid">
                  <SuggestionField
                    label="Device or context type"
                    name="type"
                    initialValue={dv("type")}
                    options={locationTypes}
                    defaultOption="Device"
                  />
                  <Field label="Operating system">
                    <input
                      name="os"
                      defaultValue={dv("os")}
                      placeholder="Linux, macOS, Windows…"
                    />
                  </Field>
                </div>
                <Field
                  label="T3 Code environment ID (optional)"
                  hint="Use the ID from ~/.t3/userdata/environment-id. The paired companion must match it to open a project."
                >
                  <input
                    name="t3EnvironmentId"
                    maxLength={128}
                    autoCapitalize="none"
                    spellCheck={false}
                    defaultValue={dv("t3EnvironmentId")}
                  />
                </Field>
                <Field label="Hostname (optional)">
                  <input name="hostname" defaultValue={dv("hostname")} />
                </Field>
                <Field
                  label="Connection notes (optional)"
                  hint="Metadata only; Harbor does not execute remote commands."
                >
                  <input
                    name="connection"
                    defaultValue={dv("connection")}
                    placeholder="SSH alias, network, or context…"
                  />
                </Field>
              </>
            )}
            {kind === "copy" && (
              <>
                <Field label="Environment">{locationSelect}</Field>
                {!data.locations.length && (
                  <p className="inline-error">
                    Add an environment from the navigation before recording a
                    path.
                  </p>
                )}
                <Field label="Reference type">
                  <Select
                    name="kind"
                    value={copyKind}
                    onChange={(e) => setCopyKind(e.target.value)}
                  >
                    <option value="copy">Working copy</option>
                    <option value="worktree">Worktree</option>
                  </Select>
                </Field>
                <Field
                  label="Path"
                  hint="This path belongs to the selected environment."
                >
                  <input
                    name="path"
                    defaultValue={dv("path")}
                    required
                    placeholder="/home/you/Projects/project"
                    className="mono"
                  />
                </Field>
                <div className="form-grid">
                  <Field label="Repository (optional)">
                    <Select
                      name="repositoryId"
                      defaultValue={dv("repositoryId")}
                    >
                      <option value="">No repository association</option>
                      {selected?.repositories.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fullName}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Branch (optional)">
                    <input
                      name="branch"
                      defaultValue={dv("branch")}
                      placeholder="main"
                    />
                  </Field>
                </div>
                {copyKind === "worktree" && (
                  <Field label="Parent working copy">
                    <Select name="parentId" defaultValue={dv("parentId")}>
                      <option value="">No parent (requires repository)</option>
                      {selected?.workingCopies
                        .filter(
                          (w) =>
                            w.kind === "copy" &&
                            w.locationId === locationId &&
                            w.id !== item?.id,
                        )
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.path}
                          </option>
                        ))}
                    </Select>
                  </Field>
                )}
              </>
            )}
            {kind === "session" && (
              <>
                <Field label="Provider">
                  <Select
                    name="provider"
                    defaultValue={dv("provider", "Codex")}
                  >
                    <option>Codex</option>
                    <option>OpenCode</option>
                    <option>T3 Code</option>
                  </Select>
                </Field>
                <Field label="Title (optional)">
                  <input
                    name="title"
                    defaultValue={dv("title")}
                    placeholder="A note on what you were doing"
                  />
                </Field>
                <Field
                  label="Session reference"
                  hint="A provider session ID or reference. No transcript is imported."
                >
                  <input
                    name="reference"
                    defaultValue={dv("reference")}
                    required
                    className="mono"
                    placeholder="Session ID or reference"
                  />
                </Field>
                <Field label="Environment">{locationSelect}</Field>
                <Field label="Working copy (optional)">
                  <Select
                    name="workingCopyId"
                    defaultValue={dv("workingCopyId")}
                  >
                    <option value="">No working copy association</option>
                    {selected?.workingCopies
                      .filter((w) => w.locationId === locationId)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.path}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Last used (optional)">
                  <input
                    name="lastUsedAt"
                    type="datetime-local"
                    defaultValue={
                      item?.lastUsedAt
                        ? new Date(String(item.lastUsedAt))
                            .toISOString()
                            .slice(0, 16)
                        : ""
                    }
                  />
                </Field>
              </>
            )}
            {kind === "view" && (
              <>
                <Field label="View name">
                  <input
                    name="name"
                    defaultValue={name}
                    required
                    placeholder="Rust on Devbox"
                  />
                </Field>
                <p className="modal-intro">
                  Saves your layout, search, AND filters, sort, grouping, and
                  visible column order.
                </p>
                <div className="view-preview">
                  <FilterIcon size={16} />
                  <span>
                    {view.filters.length} filters · Sort by{" "}
                    {defaultColumnNames[view.sort] ?? view.sort} ·{" "}
                    {view.columns.length} columns
                  </span>
                </div>
              </>
            )}
            {kind === "filters" && (
              <>
                <p className="modal-intro">
                  Projects must match every rule. Unknown values never match
                  numeric or date comparisons.
                </p>
                <div className="filter-rules">
                  {filters.map((f, index) => {
                    const definition = data.propertyDefinitions?.find(
                      (d) => f.field === "property:" + d.id,
                    );
                    const numeric =
                        definition?.type === "number" ||
                        ["open", "closed", "ratio"].includes(f.field),
                      date =
                        definition?.type === "date" || f.field === "lastWorked",
                      working = f.field === "workingCopy";
                    const operators = working
                      ? ["present", "absent"]
                      : numeric
                        ? ["gte", "lte", "empty", "notEmpty"]
                        : date
                          ? ["before", "after", "empty", "notEmpty"]
                          : ["contains", "equals", "empty", "notEmpty"];
                    return (
                      <div className="filter-rule" key={index}>
                        <span className="and-label">
                          {index
                            ? view.filterMode === "any"
                              ? "OR"
                              : "AND"
                            : "Where"}
                        </span>
                        <Select
                          aria-label={"Filter field " + (index + 1)}
                          value={f.field}
                          onChange={(e) =>
                            setFilters(
                              filters.map((rule, i) =>
                                i === index
                                  ? {
                                      field: e.target.value,
                                      operator:
                                        e.target.value === "workingCopy"
                                          ? "present"
                                          : [
                                                "open",
                                                "closed",
                                                "ratio",
                                              ].includes(e.target.value)
                                            ? "gte"
                                            : e.target.value === "lastWorked"
                                              ? "after"
                                              : "contains",
                                      value: "",
                                    }
                                  : rule,
                              ),
                            )
                          }
                        >
                          {Object.entries({
                            ...fieldNames,
                            ...Object.fromEntries(
                              (data.propertyDefinitions ?? []).map((d) => [
                                "property:" + d.id,
                                d.name,
                              ]),
                            ),
                          }).map(([field, label]) => (
                            <option key={field} value={field}>
                              {label}
                            </option>
                          ))}
                        </Select>
                        <Select
                          aria-label={"Filter operator " + (index + 1)}
                          value={f.operator}
                          onChange={(e) =>
                            setFilters(
                              filters.map((rule, i) =>
                                i === index
                                  ? {
                                      ...rule,
                                      operator: e.target
                                        .value as Filter["operator"],
                                    }
                                  : rule,
                              ),
                            )
                          }
                        >
                          {operators.map((op) => (
                            <option key={op} value={op}>
                              {
                                {
                                  contains: "contains",
                                  equals: "equals",
                                  empty: "is empty / unknown",
                                  notEmpty: "has a value",
                                  gte: "at least",
                                  lte: "at most",
                                  before: "before",
                                  after: "after",
                                  present: "is present",
                                  absent: "is absent",
                                }[op]
                              }
                            </option>
                          ))}
                        </Select>
                        {!["empty", "notEmpty"].includes(f.operator) &&
                          (working || f.field === "location" ? (
                            <Select
                              aria-label={"Filter value " + (index + 1)}
                              required
                              value={f.value}
                              onChange={(e) =>
                                setFilters(
                                  filters.map((rule, i) =>
                                    i === index
                                      ? { ...rule, value: e.target.value }
                                      : rule,
                                  ),
                                )
                              }
                            >
                              <option value="">Select environment</option>
                              {data.locations.map((l) => (
                                <option
                                  key={l.id}
                                  value={working ? l.id : l.name}
                                >
                                  {l.name}
                                </option>
                              ))}
                            </Select>
                          ) : f.field === "lifecycle" ? (
                            <Select
                              aria-label={"Filter value " + (index + 1)}
                              value={f.value}
                              required
                              onChange={(e) =>
                                setFilters(
                                  filters.map((rule, i) =>
                                    i === index
                                      ? { ...rule, value: e.target.value }
                                      : rule,
                                  ),
                                )
                              }
                            >
                              <option value="">Select lifecycle</option>
                              {states.map((s) => (
                                <option key={s}>{s}</option>
                              ))}
                            </Select>
                          ) : (
                            <input
                              aria-label={"Filter value " + (index + 1)}
                              required
                              type={numeric ? "number" : date ? "date" : "text"}
                              value={f.value}
                              placeholder="Value"
                              onChange={(e) =>
                                setFilters(
                                  filters.map((rule, i) =>
                                    i === index
                                      ? { ...rule, value: e.target.value }
                                      : rule,
                                  ),
                                )
                              }
                            />
                          ))}
                        <label className="filter-toggle">
                          <input
                            type="checkbox"
                            checked={!!f.negated}
                            onChange={(e) =>
                              setFilters(
                                filters.map((rule, i) =>
                                  i === index
                                    ? { ...rule, negated: e.target.checked }
                                    : rule,
                                ),
                              )
                            }
                          />
                          Not
                        </label>
                        <button
                          className="icon-button"
                          type="button"
                          aria-label={"Remove rule " + (index + 1)}
                          onClick={() =>
                            setFilters(filters.filter((_, i) => i !== index))
                          }
                        >
                          <X size={16} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  aria-label="Add rule"
                  title="Add rule"
                  className="button secondary icon-action"
                  type="button"
                  onClick={() =>
                    setFilters([
                      ...filters,
                      { field: "languages", operator: "contains", value: "" },
                    ])
                  }
                >
                  <Plus size={18} />
                </button>
              </>
            )}
            {kind === "token" && (
              <>
                <Field label="Client name">
                  <input
                    name="name"
                    required
                    placeholder="Codex on Daily driver"
                  />
                </Field>
                <Field label="Access scope">
                  <Select name="scope">
                    <option value="read">Read-only</option>
                    <option value="write">Read/write</option>
                  </Select>
                </Field>
                <p className="modal-intro">
                  The token is shown once. Store it privately and revoke it when
                  no longer needed.
                </p>
              </>
            )}
            {kind === "register" && (
              <details>
                <summary>Shared repository / monorepo</summary>
                <label className="filter-toggle">
                  <input type="checkbox" name="scopeEnabled" />
                  Use an explicit activity scope
                </label>
                <Field label="Repository-relative folder">
                  <input name="scopePath" placeholder="apps/web" />
                </Field>
                <Field label="Shared paths (comma separated)">
                  <input name="sharedPaths" placeholder="packages/shared" />
                </Field>
                <label className="filter-toggle">
                  <input type="checkbox" name="allowOverlap" />
                  Explicitly allow overlapping project scopes
                </label>
              </details>
            )}
            {kind === "purge" && selected && (
              <>
                <p className="modal-intro">
                  This permanently removes <strong>{selected.name}</strong> and
                  its Harbor relationships. External repositories, folders, and
                  sessions remain untouched.
                </p>
                <Field label={"Type “" + selected.name + "” to confirm"}>
                  <input
                    name="confirm"
                    required
                    pattern={selected.name.replace(
                      /[.*+?^${}()|[\]\\]/g,
                      "\\$&",
                    )}
                  />
                </Field>
              </>
            )}
            {kind === "github" && (
              <>
                <p className="modal-intro">
                  App credentials are encrypted on the server and excluded from
                  exports. Repository permissions: Contents, Issues, and
                  Metadata, all read-only.
                </p>
                <Field label="App ID">
                  <input name="appId" required />
                </Field>
                <Field label="App slug">
                  <input name="slug" required />
                </Field>
                <Field label="OAuth client ID">
                  <input name="clientId" required />
                </Field>
                <Field label="OAuth client secret">
                  <input
                    name="clientSecret"
                    type="password"
                    required
                    autoComplete="off"
                  />
                </Field>
                <Field label="App private key (PEM)">
                  <textarea
                    name="privateKey"
                    required
                    rows={4}
                    className="mono"
                    autoComplete="off"
                  />
                </Field>
                <Field
                  label="Owner GitHub account ID"
                  hint="Stable numeric ID, not your username."
                >
                  <input
                    name="ownerId"
                    required
                    placeholder="Your numeric GitHub account ID"
                  />
                </Field>
                <small className="muted">
                  Callback URL:{" "}
                  {typeof window !== "undefined" ? window.location.origin : ""}
                  /auth/github/callback
                </small>
              </>
            )}
            {kind === "import" && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={onRegisterScoped}
                >
                  Register scoped repository
                </button>
                <RepositoryPicker
                  loading={repoList.loading}
                  error={repoList.error}
                  onRetry={() => repoList.load(true)}
                  repositories={githubRepos}
                  projects={data.projects}
                  selected={repoSelection}
                  onSelect={setRepoSelection}
                  busy={busy}
                />
              </>
            )}
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="modal-footer">
            {item &&
              ["resource", "copy", "session", "location"].includes(kind) && (
                <button
                  type="button"
                  className="text-button danger-text"
                  disabled={busy}
                  onClick={() => void onDelete()}
                >
                  Remove
                </button>
              )}
            <span className="modal-spacer" />
            <button
              type="button"
              className="button secondary"
              onClick={close}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={"button " + (kind === "purge" ? "danger" : "primary")}
              disabled={
                busy ||
                (["copy", "session"].includes(kind) &&
                  !data.locations.length) ||
                ((kind === "register" || kind === "import") &&
                  !!repoList.error) ||
                (kind === "register" && !repoChoice) ||
                (kind === "import" && !repoSelection.size)
              }
            >
              {kind !== "filters" && (
                <Loader2
                  className={busy ? "submit-spinner spin" : "submit-spinner"}
                  data-busy={busy || undefined}
                  size={14}
                  aria-hidden="true"
                />
              )}
              {
                {
                  new: "Create project",
                  edit: "Save changes",
                  resource: "Save resource",
                  copy: "Save path",
                  session: "Save session",
                  location: "Save environment",
                  view: "Save view",
                  filters: "Apply filters",
                  token: "Create token",
                  purge: "Purge project",
                  github: "Connect App",
                  import: (
                    <ButtonLabel
                      label="Import repositories"
                      alternate="Importing…"
                      showAlternate={busy}
                    />
                  ),
                  register: selected ? "Attach repository" : "Create project",
                }[kind]
              }
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
