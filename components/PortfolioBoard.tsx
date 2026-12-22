import { Select } from "@/components/Select";
import { ProjectIcon, MetadataValue } from "./ProjectIcon";
import { Loader2 } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { boardColumns, type Lifecycle, type Project } from "@/lib/domain";

export function PortfolioBoard({
  projects,
  lifecycle,
  activityDays,
  selectedId,
  onSelect,
  stateLabel,
  activity,
  cardFields = [],
  readOnly = true,
  onMove,
  pendingId,
}: {
  projects: Project[];
  cardFields?: string[];
  readOnly?: boolean;
  pendingId?: string;
  onMove?: (project: Project, target: Lifecycle) => Promise<void>;
  lifecycle: Lifecycle | null;
  activityDays: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  stateLabel: (state: Lifecycle) => ReactNode;
  activity: (project: Project) => ReactNode;
}) {
  const [mobileState, setMobileState] = useState<Lifecycle>("Inbox");
  useEffect(() => {
    if (lifecycle) setMobileState(lifecycle);
  }, [lifecycle]);
  const [dropTarget, setDropTarget] = useState<Lifecycle | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const lastMove = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    // Follow the sorted card, including a rollback into its original column.
    const id = pendingId ?? lastMove.current;
    lastMove.current = pendingId;
    if (!id) return;
    board.current
      ?.querySelector(`[data-project-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pendingId]);
  const allProjects = projects;
  const columns = boardColumns(projects, activityDays);
  return (
    <div className="portfolio-board">
      <label className="board-selector">
        Lifecycle
        <Select
          aria-label="Board lifecycle column"
          value={mobileState}
          onChange={(e) => setMobileState(e.target.value as Lifecycle)}
        >
          {columns.map(({ state, projects }) => (
            <option key={state} value={state}>
              {state} ({projects.length})
            </option>
          ))}
        </Select>
      </label>
      <div
        ref={board}
        className="board-scroll"
        tabIndex={0}
        aria-label="Project board"
      >
        <div className="board-columns">
          {columns.map(({ state, projects }) => (
            <section
              key={state}
              className={
                "board-column" + (state === mobileState ? " mobile-column" : "")
              }
              aria-label={state + " projects"}
              data-drop-target={dropTarget === state || undefined}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setDropTarget(null);
              }}
              onDragOver={(e) => {
                if (
                  !readOnly &&
                  e.dataTransfer.types.includes("application/x-harbor-project")
                ) {
                  e.preventDefault();
                  setDropTarget(state);
                  e.dataTransfer.dropEffect = "move";
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDropTarget(null);
                if (readOnly) return;
                const project = allProjects.find(
                  (p) =>
                    p.id ===
                    e.dataTransfer.getData("application/x-harbor-project"),
                );
                if (project) void onMove?.(project, state);
              }}
            >
              <h2>
                {stateLabel(state)}
                <span className="group-count">{projects.length}</span>
              </h2>
              <div className="board-cards">
                {projects.map((project) => (
                  <button
                    key={project.id}
                    data-project-id={project.id}
                    aria-busy={pendingId === project.id || undefined}
                    onDragEnd={() => setDropTarget(null)}
                    draggable={!readOnly}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        "application/x-harbor-project",
                        project.id,
                      );
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className={
                      "board-card" +
                      (selectedId === project.id ? " selected-card" : "")
                    }
                    onClick={() => onSelect(project.id)}
                    aria-label={"Open " + project.name}
                  >
                    <span className="board-identity">
                      {pendingId === project.id ? (
                        <Loader2
                          className="spin"
                          size={14}
                          aria-label="Saving lifecycle"
                        />
                      ) : (
                        <ProjectIcon project={project} size={14} />
                      )}
                      <strong title={project.name}>{project.name}</strong>
                    </span>
                    {cardFields.includes("description") &&
                      project.description && (
                        <span className="board-description">
                          {project.description}
                        </span>
                      )}
                    {cardFields.includes("lifecycle") && stateLabel(state)}
                    {cardFields.includes("lastWorked") && activity(project)}
                    {cardFields.includes("projectType") &&
                      project.projectType && (
                        <span className="tag">
                          <MetadataValue
                            value={project.projectType}
                            projectType
                          />
                        </span>
                      )}
                    {cardFields.includes("languages") && (
                      <span className="tags">
                        {project.languages.map((v) => (
                          <span className="tag" key={v}>
                            <MetadataValue value={v} />
                          </span>
                        ))}
                      </span>
                    )}
                    {cardFields.includes("locations") && (
                      <span>
                        {
                          new Set(
                            project.workingCopies.map((v) => v.locationId),
                          ).size
                        }{" "}
                        environments
                      </span>
                    )}
                    {cardFields.includes("issues") && (
                      <span>
                        Open issues:{" "}
                        {project.repositories.some(
                          (v) => v.observation.open !== null,
                        )
                          ? project.repositories.reduce(
                              (sum, v) => sum + (v.observation.open ?? 0),
                              0,
                            )
                          : "Unknown"}
                        {project.repositories.some(
                          (v) => v.observation.open === null,
                        )
                          ? " (partial)"
                          : ""}
                      </span>
                    )}
                  </button>
                ))}
                {!projects.length && (
                  <p className="board-empty">No matching projects</p>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
