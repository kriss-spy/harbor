"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Filter, Search, X } from "lucide-react";
import { derived, type Project } from "@/lib/domain";
import { searchProjects } from "@/lib/project-search";
import { ProjectIcon } from "./ProjectIcon";
import styles from "./ProjectSearch.module.css";

export function ProjectSearch({
  projects,
  activityDays,
  initialQuery,
  fuzzy,
  trash,
  onOpen,
  onFilter,
  onDismiss,
}: {
  projects: Project[];
  activityDays: number;
  initialQuery: string;
  fuzzy: boolean;
  trash: boolean;
  onOpen: (id: string) => void;
  onFilter?: (query: string) => void;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const results = useMemo(
    () => searchProjects(projects, query, fuzzy, trash),
    [projects, query, fuzzy, trash],
  );
  const current = Math.min(index, results.length - 1);
  const label = trash ? "Search Trash" : "Search projects";

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    input.current?.select();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current, query]);

  function dismiss() {
    // Restore the original trigger before Harbor records where to return.
    dialog.current?.close();
    onDismiss();
  }
  function open(project: Project) {
    dismiss();
    onOpen(project.id);
  }

  return (
    <dialog
      className={styles.palette}
      ref={dialog}
      aria-label={label}
      onCancel={dismiss}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div className={styles.bar}>
        <Search size={18} aria-hidden="true" />
        <input
          ref={input}
          placeholder={label + "…"}
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
          role="combobox"
          aria-controls={id}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-activedescendant={current >= 0 ? id + current : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const count = results.length;
            if (!count) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIndex(
                (current + (e.key === "ArrowDown" ? 1 : -1) + count) % count,
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              open(results[current]);
            }
          }}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close search"
          onClick={dismiss}
        >
          <X size={18} />
        </button>
      </div>
      <ul
        className={styles.list}
        ref={list}
        id={id}
        role="listbox"
        aria-label={trash ? "Trash" : "Projects"}
      >
        {results.map((project, i) => (
          <li
            key={project.id}
            id={id + i}
            role="option"
            aria-selected={current === i}
            onClick={() => open(project)}
          >
            <ProjectIcon project={project} size={15} />
            <span>{project.name}</span>
            <small>{derived(project, activityDays).displayed}</small>
            <CornerDownLeft size={15} aria-hidden="true" />
          </li>
        ))}
      </ul>
      {!results.length && (
        <p className={styles.empty} role="status">
          {query.trim()
            ? "No matching projects"
            : trash
              ? "Trash is empty"
              : "No projects yet"}
        </p>
      )}
      {onFilter && query.trim() && (
        <button
          className={styles.filter}
          type="button"
          onClick={() => {
            dismiss();
            onFilter(query.trim());
          }}
        >
          <Filter size={15} /> Filter current view
        </button>
      )}
    </dialog>
  );
}
