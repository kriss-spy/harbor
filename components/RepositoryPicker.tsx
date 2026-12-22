"use client";

import { ButtonLabel } from "./ButtonLabel";
import { useState } from "react";
import { CheckCircle2, Github, Search } from "lucide-react";
import type { Project } from "@/lib/domain";

export type GrantedRepository = {
  id: number;
  fullName: string;
  url: string;
  description: string | null;
};

export function RepositoryPicker({
  repositories,
  projects,
  selected,
  onSelect,
  busy,
  single = false,
  loading,
  error,
  onRetry,
}: {
  repositories: GrantedRepository[];
  projects: Project[];
  selected: Set<string>;
  onSelect: (selection: Set<string>) => void;
  busy: boolean;
  single?: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(100);
  const registered = new Map(
    projects.flatMap((p) =>
      p.repositories.map((repo) => [repo.githubId, p] as const),
    ),
  );
  const query = search.trim().toLowerCase();
  const visible = repositories.filter((r) =>
    `${r.fullName} ${r.description ?? ""}`.toLowerCase().includes(query),
  );
  const available = visible.filter((r) => !registered.has(r.id));
  const allSelected =
    available.length > 0 && available.every((r) => selected.has(r.fullName));
  function toggle(name: string) {
    if (single) {
      onSelect(new Set([name]));
      return;
    }
    const next = new Set(selected);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onSelect(next);
  }
  return (
    <fieldset className="repository-picker" disabled={busy}>
      <legend className="sr-only">Repositories</legend>
      <div className="search-box repository-search">
        <Search size={16} aria-hidden="true" />
        <input
          aria-label="Search repositories"
          placeholder="Search by name or description…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(100);
          }}
        />
      </div>
      {!single && (
        <div className="repository-selection-tools">
          <button
            type="button"
            className="text-button"
            disabled={!available.length || loading || !!error}
            onClick={() => {
              const next = new Set(selected);
              for (const repo of available) {
                if (allSelected) next.delete(repo.fullName);
                else next.add(repo.fullName);
              }
              onSelect(next);
            }}
          >
            <ButtonLabel
              label={query ? "Select matching" : "Select all available"}
              alternate={query ? "Deselect matching" : "Deselect all available"}
              showAlternate={allSelected}
            />
          </button>
          <button
            type="button"
            className="text-button"
            disabled={!selected.size}
            onClick={() => onSelect(new Set())}
          >
            Clear selection
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="inline-error">
          {error}{" "}
          <button type="button" className="text-button" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      <p className="repository-count" role="status">
        {loading ? "Loading repositories… " : ""}
        {!single && selected.size + " selected · "}
        {visible.length} of {repositories.length}
      </p>
      <div
        className="repository-options"
        onScroll={(e) => {
          const list = e.currentTarget;
          if (
            limit < visible.length &&
            list.scrollHeight - list.scrollTop - list.clientHeight < 160
          )
            setLimit(limit + 100);
        }}
      >
        {visible.slice(0, limit).map((repo) => {
          const project = single ? undefined : registered.get(repo.id);
          return (
            <label
              className={
                "repository-option" +
                (project ? " registered" : "") +
                (selected.has(repo.fullName) ? " chosen" : "")
              }
              key={repo.id}
            >
              <input
                type={single ? "radio" : "checkbox"}
                aria-label={repo.fullName}
                checked={!project && selected.has(repo.fullName)}
                disabled={!!project}
                onChange={() => toggle(repo.fullName)}
              />
              <Github size={17} aria-hidden="true" />
              <span className="repository-option-copy">
                <strong>{repo.fullName}</strong>
                {repo.description && <span>{repo.description}</span>}
                {project && (
                  <small>
                    <CheckCircle2 size={12} aria-hidden="true" /> Already in{" "}
                    {project.name}
                    {project.trashedAt ? " (Trash)" : ""}
                  </small>
                )}
              </span>
            </label>
          );
        })}
        {visible.length > limit && (
          <button
            type="button"
            className="button tool"
            onClick={() => setLimit(limit + 100)}
          >
            Show more repositories
          </button>
        )}
        {!loading && !error && !visible.length && (
          <p className="repository-empty">
            {repositories.length
              ? "No repositories match your search."
              : "No repositories are granted. Update your GitHub App access, then sign in again."}
          </p>
        )}
      </div>
    </fieldset>
  );
}
