"use client";
import type { Project } from "@/lib/domain";
import { derived } from "@/lib/domain";
import { ProjectIcon } from "./ProjectIcon";
export function PortfolioTimeline({
  projects,
  activityDays,
  onSelect,
}: {
  projects: Project[];
  activityDays: number;
  onSelect: (id: string) => void;
}) {
  const groups = new Map<string, Project[]>();
  for (const p of projects) {
    const time = derived(p, activityDays).lastWorked;
    const key = time ? time.slice(0, 7) : "Unknown activity";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const keys = [...groups.keys()].sort((a, b) =>
    a === "Unknown activity"
      ? 1
      : b === "Unknown activity"
        ? -1
        : b.localeCompare(a),
  );
  return (
    <div
      className="portfolio-timeline"
      aria-label="Portfolio activity timeline"
    >
      <p className="muted">
        Grouped by the last eligible GitHub commit month. Projects with unknown
        activity stay visible.
      </p>
      {!keys.length && <p>No matching projects.</p>}
      {keys.map((key) => (
        <section key={key}>
          <h2>
            {key} <small>{groups.get(key)!.length}</small>
          </h2>
          {groups.get(key)!.map((p) => (
            <button
              key={p.id}
              className="timeline-project"
              onClick={() => onSelect(p.id)}
            >
              <ProjectIcon project={p} />
              <span>
                <strong>{p.name}</strong>
                <small>{p.description}</small>
              </span>
              <span className="tag">{derived(p, activityDays).displayed}</span>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
