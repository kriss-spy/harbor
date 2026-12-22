import type { Project } from "./domain";

export type BoardMove = Pick<Project, "id" | "version" | "manualIntent">;

// Keep the confirmed project intact so a failed save can drop the preview.
// A background refresh with a newer version always wins.
export function previewBoardMove(
  project: Project,
  move: BoardMove | null,
): Project {
  return move?.id === project.id && move.version === project.version
    ? { ...project, manualIntent: move.manualIntent }
    : project;
}
