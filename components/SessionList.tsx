"use client";

import { useState } from "react";
import { ChevronRight, Copy, Pencil } from "lucide-react";
import type { Location, Project, Session } from "@/lib/domain";

export function SessionList({
  project,
  locations,
  readOnly,
  busy,
  connected,
  canResume,
  onResume,
  onCopy,
  onEdit,
  formatDate,
}: {
  project: Project;
  locations: Location[];
  readOnly: boolean;
  busy: boolean;
  connected: boolean;
  canResume: (session: Session) => boolean;
  onResume: (session: Session) => void;
  onCopy: (value: string) => Promise<void>;
  onEdit: (session: Session) => void;
  formatDate: (value: string | null) => string;
}) {
  const mixedProviders =
    new Set(project.sessions.map((s) => s.provider)).size > 1;
  const mixedLocations =
    new Set(project.sessions.map((s) => s.locationId)).size > 1;
  return (
    <div className="session-list">
      {[...project.sessions]
        .sort(
          (a, b) =>
            (Date.parse(b.lastUsedAt ?? b.createdAt) || 0) -
            (Date.parse(a.lastUsedAt ?? a.createdAt) || 0),
        )
        .map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            project={project}
            locations={locations}
            showProvider={mixedProviders}
            showLocation={mixedLocations}
            readOnly={readOnly}
            busy={busy}
            connected={connected}
            canResume={canResume(session)}
            onResume={onResume}
            onCopy={onCopy}
            onEdit={onEdit}
            formatDate={formatDate}
          />
        ))}
      {!project.sessions.length && (
        <p className="section-empty">No sessions yet.</p>
      )}
    </div>
  );
}

function SessionRow({
  session,
  project,
  locations,
  showProvider,
  showLocation,
  readOnly,
  busy,
  connected,
  canResume,
  onResume,
  onCopy,
  onEdit,
  formatDate,
}: {
  session: Session;
  project: Project;
  locations: Location[];
  showProvider: boolean;
  showLocation: boolean;
  readOnly: boolean;
  busy: boolean;
  connected: boolean;
  canResume: boolean;
  onResume: (session: Session) => void;
  onCopy: (value: string) => Promise<void>;
  onEdit: (session: Session) => void;
  formatDate: (value: string | null) => string;
}) {
  const [expanded, setExpanded] = useState(false);
  const title = session.title || `${session.provider} session`;
  const location =
    locations.find((l) => l.id === session.locationId)?.name ??
    session.locationId;
  const path =
    project.workingCopies.find((w) => w.id === session.workingCopyId)?.path ??
    session.provenance?.recordedDirectory;
  const date = session.lastUsedAt ?? session.createdAt;
  const metadata = [
    showProvider ? session.provider : null,
    showLocation ? location : null,
    formatDate(date),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="session-row" data-session-id={session.id}>
      <div className="session-row-main">
        <button
          className="session-details-toggle"
          aria-expanded={expanded}
          aria-controls={`session-details-${session.id}`}
          aria-label={`${expanded ? "Hide" : "Show"} details for ${title}`}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronRight size={14} aria-hidden="true" />
          <span>
            <strong title={title}>{title}</strong>
            <small>{metadata}</small>
          </span>
        </button>
        {!readOnly &&
          session.provider !== "T3 Code" &&
          session.workingCopyId &&
          project.workingCopies.some((w) => w.id === session.workingCopyId) && (
            <button
              className="button session-resume"
              data-resume-id={session.id}
              aria-label={`Resume ${title}`}
              title={
                connected && !canResume
                  ? `Connect the companion on ${location} with ${session.provider} support`
                  : `Resume with ${session.provider}`
              }
              disabled={readOnly || busy || (connected && !canResume)}
              onClick={() => onResume(session)}
            >
              Resume
            </button>
          )}
      </div>
      {expanded && (
        <div
          id={`session-details-${session.id}`}
          className="session-row-details"
        >
          <dl>
            <div>
              <dt>Provider</dt>
              <dd>{session.provider}</dd>
            </div>
            <div>
              <dt>Environment</dt>
              <dd>{location}</dd>
            </div>
            {path && (
              <div>
                <dt>Folder</dt>
                <dd>{path}</dd>
              </div>
            )}
            {session.providerProfile && (
              <div>
                <dt>Profile</dt>
                <dd>{session.providerProfile}</dd>
              </div>
            )}
            {session.provenance && (
              <div>
                <dt>Imported from</dt>
                <dd>
                  {session.provenance.source === "unknown"
                    ? session.provider
                    : session.provenance.source}
                  {session.provenance.archived ? " · Archived" : ""}
                </dd>
              </div>
            )}
            <div>
              <dt>Reference</dt>
              <dd>
                <code>{session.reference}</code>
              </dd>
            </div>
          </dl>
          <div className="session-detail-actions">
            <button
              className="text-button"
              onClick={() =>
                void onCopy(
                  `${session.provider} @ ${location}: ${session.reference}`,
                )
              }
              aria-label={`Copy reference for ${title}`}
            >
              <Copy size={13} aria-hidden="true" /> Copy reference
            </button>
            {!readOnly && (
              <button
                className="text-button"
                onClick={() => onEdit(session)}
                aria-label={`Edit ${title}`}
              >
                <Pencil size={13} aria-hidden="true" /> Edit
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
