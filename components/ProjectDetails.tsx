"use client";

import { ButtonLabel } from "./ButtonLabel";
import dynamic from "next/dynamic";
import * as Popover from "@radix-ui/react-popover";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Pencil, X } from "lucide-react";
import { appearanceOf, type Appearance } from "@/lib/appearance";
import { normalize, type Project, type ProjectFields } from "@/lib/domain";
import { CatalogIcon, MetadataValue, ProjectIcon } from "./ProjectIcon";
import { detectResourceLink, resourceIcon } from "@/lib/resources";
import { ClassificationInput } from "./ClassificationInput";
const classificationFields = [
  "languages",
  "databases",
  "platforms",
  "labels",
] as const;
const AppearancePicker = dynamic(() => import("./AppearancePicker"));
type Save = (patch: Partial<ProjectFields>) => Promise<boolean>;
type Props = {
  project: Project;
  disabled: boolean;
  busy: boolean;
  onSave: Save;
};

function EditableValue({
  label,
  value,
  children,
  onSave,
  disabled,
  busy,
  multiline = false,
  required = false,
  maxLength = 300,
  className = "",
  heading = false,
}: {
  label: string;
  value: string;
  children: ReactNode;
  onSave: (value: string) => Promise<boolean>;
  disabled: boolean;
  busy: boolean;
  multiline?: boolean;
  required?: boolean;
  maxLength?: number;
  className?: string;
  heading?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!editing || !multiline) return;
    const textarea = input.current as HTMLTextAreaElement | null;
    if (!textarea) return;
    const resize = () => {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
    };
    resize();
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      resize();
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [editing, multiline, draft]);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  function close() {
    setEditing(false);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  }
  if (!editing || disabled) {
    if (multiline) {
      return (
        <div className={className}>
          <div className="project-markdown">{children}</div>
          {!disabled && (
            <button
              type="button"
              ref={trigger}
              className="icon-button description-edit"
              aria-label={`Edit ${label.toLowerCase()}`}
              title="Edit description"
              disabled={busy}
              onClick={() => {
                setDraft(value);
                setError("");
                setEditing(true);
              }}
            >
              <Pencil size={16} />
            </button>
          )}
        </div>
      );
    }
    const display = disabled ? (
      <span className={className}>{children}</span>
    ) : (
      <button
        type="button"
        ref={trigger}
        className={"editable-value " + className}
        aria-label={`Edit ${label.toLowerCase()}`}
        disabled={busy}
        onClick={() => {
          setDraft(value);
          setError("");
          setEditing(true);
        }}
      >
        {children}
      </button>
    );
    return heading ? <h2 aria-label={value}>{display}</h2> : display;
  }
  const control = {
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
      input.current = element;
    },
    value: draft,
    disabled: busy,
    required,
    maxLength,
    "aria-label": label,
    "aria-invalid": !!error,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      setDraft(event.target.value);
      setError("");
    },
  };
  return (
    <form
      noValidate
      className={
        "detail-value-editor " +
        (heading ? "project-name-editor " : "") +
        className
      }
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        if (required && !draft.trim()) {
          setError(`${label} cannot be empty.`);
          input.current?.focus();
          return;
        }
        if (draft === value) {
          close();
          return;
        }
        if (await onSave(draft)) close();
        else {
          setError("Could not save. Your draft is still here.");
          requestAnimationFrame(() => input.current?.focus());
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!busy) close();
        }
        if (
          multiline &&
          event.key === "Enter" &&
          (event.ctrlKey || event.metaKey)
        ) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}
    >
      {multiline ? <textarea {...control} rows={1} /> : <input {...control} />}
      <div className="detail-edit-actions">
        <button
          className="icon-button"
          disabled={busy}
          aria-label={`Save ${label.toLowerCase()}`}
          title="Save"
        >
          <Check size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          disabled={busy}
          aria-label={`Cancel ${label.toLowerCase()} edit`}
          title="Cancel"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      {error && (
        <span className="detail-edit-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}

export function ProjectHeading({
  project,
  disabled,
  busy,
  onSave,
  onAppearanceChange,
  state,
}: Props & {
  state: ReactNode;
  onAppearanceChange: (appearance: Appearance) => void;
}) {
  return (
    <div className="detail-heading">
      <div className="detail-title-row">
        {disabled ? (
          <ProjectIcon project={project} />
        ) : (
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="project-icon-trigger"
                aria-label="Change project icon and color"
                title="Change project icon and color"
                disabled={busy}
              >
                <ProjectIcon project={project} />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                className="project-appearance-popover"
                aria-label="Project icon and color"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                onOpenAutoFocus={(event) => {
                  // Keep the phone keyboard closed until the user taps Search.
                  event.preventDefault();
                  const panel = event.target as HTMLElement;
                  if (!panel.contains(document.activeElement))
                    panel.focus({ preventScroll: true });
                }}
                onEscapeKeyDown={(event) => {
                  if (
                    event.target instanceof Element &&
                    event.target.closest(
                      '[role="combobox"][aria-expanded="true"]',
                    )
                  )
                    event.preventDefault();
                }}
              >
                <Popover.Close
                  className="icon-button appearance-close"
                  aria-label="Close icon picker"
                  title="Close icon picker"
                >
                  <X size={18} />
                </Popover.Close>
                <AppearancePicker
                  compact
                  disabled={busy}
                  project={project}
                  value={appearanceOf(project)}
                  onChange={onAppearanceChange}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        <EditableValue
          heading
          label="Project name"
          value={project.name}
          required
          maxLength={300}
          disabled={disabled}
          busy={busy}
          onSave={(name) => onSave({ name: name.trim() })}
        >
          {project.name}
        </EditableValue>
        <div className="detail-state">{state}</div>
      </div>
      {(!!project.description || !disabled) && (
        <EditableValue
          className="project-description"
          label="Description"
          value={project.description}
          multiline
          maxLength={10000}
          disabled={disabled}
          busy={busy}
          onSave={(description) => onSave({ description })}
        >
          {project.description ? (
            <Markdown remarkPlugins={[remarkGfm]} skipHtml>
              {project.description}
            </Markdown>
          ) : null}
        </EditableValue>
      )}
      {project.resources.some((r) => r.pinned) && (
        <nav className="header-resources" aria-label="Pinned resources">
          {project.resources
            .filter((r) => r.pinned)
            .map((r) => (
              <a
                key={r.id}
                href={detectResourceLink(r.url)?.url}
                target="_blank"
                rel="noopener noreferrer"
                title={r.url}
              >
                <CatalogIcon id={resourceIcon(r)} size={15} />
                <span>{r.name}</span>
              </a>
            ))}
        </nav>
      )}
    </div>
  );
}

export function ProjectClassification({
  project,
  projects,
  disabled,
  busy,
  onSave,
}: Props & { projects: Project[] }) {
  const fields = classificationFields;
  const options = useMemo(
    () =>
      Object.fromEntries(
        [...classificationFields, "projectType" as const].map((field) => [
          field,
          [
            ...new Set(
              projects
                .filter((p) => !p.trashedAt)
                .flatMap((p) =>
                  field === "projectType"
                    ? [p.projectType.trim()]
                    : p[field].map((value) =>
                        field === "labels" ? value.trim() : normalize(value),
                      ),
                )
                .filter(Boolean),
            ),
          ].sort((a, b) => a.localeCompare(b)),
        ]),
      ) as Record<
        (typeof classificationFields)[number] | "projectType",
        string[]
      >,
    [projects],
  );
  const values = () => ({
    languages: project.languages.join(", "),
    databases: project.databases.join(", "),
    platforms: project.platforms.join(", "),
    labels: project.labels.join(", "),
    projectType: project.projectType,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(values);
  const baseline = useRef(draft);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setEditing(false);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  }
  const populated = fields.filter((field) => project[field].length > 0);
  if (disabled && !populated.length && !project.projectType) return null;
  const placeholders = {
    languages: "TypeScript, Rust",
    databases: "PostgreSQL, Redis",
    platforms: "Desktop, Web",
    labels: "personal, work",
  };
  return (
    <section className="detail-section">
      <div className="section-heading">
        <h3>Classification</h3>
        {!disabled && !editing && (
          <button
            type="button"
            className="icon-button"
            aria-label="Edit classification"
            title="Edit classification"
            ref={trigger}
            disabled={busy}
            onClick={() => {
              const initial = values();
              baseline.current = initial;
              setDraft(initial);
              setError("");
              setEditing(true);
            }}
          >
            <Pencil size={17} />
          </button>
        )}
      </div>
      {editing && !disabled ? (
        <form
          className="classification-editor"
          aria-label="Edit classification"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const patch: Partial<ProjectFields> = {};
            for (const field of fields) {
              if (draft[field] === baseline.current[field]) continue;
              patch[field] = [
                ...new Set(
                  draft[field]
                    .split(",")
                    .map((value) =>
                      field === "labels" ? value.trim() : normalize(value),
                    )
                    .filter(Boolean),
                ),
              ];
            }
            if (draft.projectType !== baseline.current.projectType)
              patch.projectType = draft.projectType.trim();
            setError("");
            if (!Object.keys(patch).length || (await onSave(patch))) close();
            else setError("Could not save. Your changes are still here.");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (!busy) close();
            }
          }}
        >
          {fields.map((field) => (
            <ClassificationInput
              key={field}
              label={field[0].toUpperCase() + field.slice(1)}
              value={draft[field]}
              options={options[field]}
              placeholder={placeholders[field]}
              autoFocus={field === "languages"}
              disabled={busy}
              onChange={(value) => {
                setDraft((current) => ({ ...current, [field]: value }));
                setError("");
              }}
            />
          ))}
          <ClassificationInput
            label="Project type"
            value={draft.projectType}
            options={options.projectType}
            placeholder="Plugin"
            multiple={false}
            disabled={busy}
            onChange={(value) => {
              setDraft((current) => ({ ...current, projectType: value }));
              setError("");
            }}
          />
          {error && (
            <p className="detail-edit-error" role="alert">
              {error}
            </p>
          )}
          <div className="classification-edit-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button className="button primary" disabled={busy}>
              <ButtonLabel
                label="Save classification"
                alternate="Saving…"
                showAlternate={busy}
              />
            </button>
          </div>
        </form>
      ) : (
        <dl className="classification">
          {populated.map((field) => (
            <div key={field}>
              <dt>{field[0].toUpperCase() + field.slice(1)}</dt>
              <dd>
                <span className="tags">
                  {project[field].map((value) => (
                    <span className="tag" key={value}>
                      {field === "labels" ? (
                        value
                      ) : (
                        <MetadataValue value={value} />
                      )}
                    </span>
                  ))}
                </span>
              </dd>
            </div>
          ))}
          {project.projectType && (
            <div>
              <dt>Project type</dt>
              <dd>
                <MetadataValue value={project.projectType} projectType />
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
