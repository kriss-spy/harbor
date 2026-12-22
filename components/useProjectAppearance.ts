"use client";

import { useCallback, useRef, useState } from "react";
import { appearanceOf, type Appearance } from "@/lib/appearance";
import type { Project } from "@/lib/domain";

type Pending = { saved: Project; desired: Appearance; revision: number };
type Options = {
  projects: Project[];
  save: (
    id: string,
    version: number,
    appearance: Appearance,
  ) => Promise<Project>;
  commit: (project: Project) => void;
  refresh: () => Promise<{ projects: Project[] }>;
  report: (message: string) => void;
};

/** Keep previews immediate while coalescing and serializing writes per project. */
export function useProjectAppearance(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const queues = useRef(new Map<string, Pending>());
  const [appearances, setAppearances] = useState<Record<string, Appearance>>(
    {},
  );

  const choose = useCallback((id: string, appearance: Appearance) => {
    const project = latest.current.projects.find(
      (project) => project.id === id,
    );
    if (!project || project.trashedAt) return;
    const existing = queues.current.get(id);
    const current = existing?.desired ?? appearanceOf(project);
    if (current.icon === appearance.icon && current.color === appearance.color)
      return;
    setAppearances((values) => ({ ...values, [id]: appearance }));
    if (existing) {
      existing.desired = appearance;
      existing.revision++;
      return;
    }
    const pending = { saved: project, desired: appearance, revision: 0 };
    queues.current.set(id, pending);

    void (async () => {
      while (queues.current.get(id) === pending) {
        const revision = pending.revision;
        const desired = pending.desired;
        const refreshed = latest.current.projects.find(
          (project) => project.id === id,
        );
        if (refreshed && refreshed.version > pending.saved.version)
          pending.saved = refreshed;
        try {
          const saved = await latest.current.save(
            id,
            pending.saved.version,
            desired,
          );
          pending.saved = saved;
          latest.current.commit(saved);
        } catch (error) {
          latest.current.report(
            (error as Error).message || "Could not save project appearance.",
          );
          try {
            const result = await latest.current.refresh();
            const saved = result.projects.find((project) => project.id === id);
            if (saved) pending.saved = saved;
          } catch {
            /* Restore the last confirmed appearance if refreshing also fails. */
          }
          if (revision !== pending.revision) continue;
          latest.current.commit(pending.saved);
        }
        // A newer choice stays visible until its own write finishes.
        if (revision !== pending.revision) continue;
        queues.current.delete(id);
        setAppearances((values) => {
          const next = { ...values };
          delete next[id];
          return next;
        });
      }
    })();
  }, []);

  return { appearances, choose };
}
