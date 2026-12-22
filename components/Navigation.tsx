"use client";
import { useState } from "react";
import {
  Waves,
  PanelLeft,
  Folder,
  Monitor,
  Package,
  ChartNoAxesCombined,
  Inbox,
  Trash2,
  Settings,
  Plus,
  ListFilter,
} from "lucide-react";
import { states, type Lifecycle, type SavedView } from "@/lib/domain";
import { Select } from "./Select";
import { ThemePicker } from "./ThemePicker";

export const destinations = {
  projects: "Projects",
  locations: "Environments",
  packages: "Packages",
  insights: "Insights",
  reviews: "Reviews",
  settings: "Settings",
  trash: "Trash",
  profile: "Profile",
};
export function Navigation({
  mode,
  sample,
  navigate,
  collapse,
  portfolio,
  user,
  role,
  views,
  activeView,
  lifecycle,
  counts,
  openProjects,
  openView,
  save,
  canSave,
  board,
  restore,
  resize,
}: {
  mode: string;
  sample: boolean;
  navigate: (mode: string) => void;
  collapse: () => void;
  portfolio: string;
  user: string;
  role: string;
  views: SavedView[];
  activeView?: string;
  lifecycle: Lifecycle | null;
  counts: Record<string, number>;
  openProjects: (state: Lifecycle | null) => void;
  openView: (v: SavedView) => void;
  save: () => void;
  canSave: boolean;
  board: boolean;
  restore: () => void;
  resize: (width: number) => void;
}) {
  const link = (key: keyof typeof destinations, Icon: typeof Folder) => (
    <button
      className="rail-link"
      aria-current={mode === key ? "page" : undefined}
      onClick={() => navigate(key)}
    >
      <Icon size={16} />
      {destinations[key]}
    </button>
  );
  return (
    <>
      <div className="rail-head">
        <Waves size={20} />
        <strong>{portfolio}</strong>
        <button
          className="icon-button"
          aria-label="Collapse navigation"
          onClick={collapse}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <nav aria-label="Main navigation">
        <button
          className="rail-link"
          aria-current={
            mode === "projects" && !lifecycle && !activeView
              ? "page"
              : undefined
          }
          onClick={() => openProjects(null)}
        >
          <Folder size={16} />
          Projects
          <span>{Object.values(counts).reduce((a, b) => a + b, 0)}</span>
        </button>
        {link("locations", Monitor)}
        {link("packages", Package)}
        {link("insights", ChartNoAxesCombined)}
        {link("reviews", Inbox)}
        {!board && (
          <>
            <h2>Lifecycle</h2>
            {states.map((state) => (
              <button
                key={state}
                className="rail-link"
                aria-current={
                  mode === "projects" && lifecycle === state
                    ? "page"
                    : undefined
                }
                onClick={() => openProjects(state)}
              >
                <i className={"life-dot " + state} />
                {state}
                <span>{counts[state]}</span>
              </button>
            ))}
          </>
        )}
        {(views.length > 0 || canSave) && (
          <h2>
            Saved views{" "}
            {canSave && (
              <button
                className="icon-button"
                aria-label="Save current view"
                onClick={save}
              >
                <Plus size={16} />
              </button>
            )}
          </h2>
        )}
        {views.map((v) => (
          <button
            className="rail-link"
            aria-current={activeView === v.id ? "page" : undefined}
            key={v.id}
            onClick={() => openView(v)}
          >
            <ListFilter size={15} />
            {v.name}
          </button>
        ))}
      </nav>
      <div className="rail-bottom">
        {link("trash", Trash2)}
        {!sample && link("settings", Settings)}
        <button
          className="rail-link identity"
          aria-current={mode === "profile" ? "page" : undefined}
          onClick={() => navigate("profile")}
        >
          <b>{user.slice(0, 1).toUpperCase()}</b>
          <strong>{user}</strong>
          {role !== user && <span>{role}</span>}
        </button>
      </div>
      <div
        className="rail-grip"
        role="separator"
        aria-label="Navigation width"
        aria-orientation="vertical"
        tabIndex={0}
        onDoubleClick={restore}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(
              e.currentTarget.parentElement!.offsetWidth +
                (e.key === "ArrowLeft" ? -10 : 10),
            );
          }
        }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX);
        }}
      />
    </>
  );
}
export function Account({
  portfolio,
  user,
  role,
  owner,
  demo,
  save,
  layout,
  setLayout,
  logout,
}: {
  portfolio: string;
  user: string;
  role: string;
  owner: boolean;
  demo: boolean;
  save: (field: string, name: string) => Promise<boolean>;
  layout: string;
  setLayout: (layout: "board" | "table" | "timeline") => void;
  logout: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const field = (label: string, key: string, value: string) => (
    <form
      key={key + value}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await save(key, String(new FormData(e.currentTarget).get("name")));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        {label}
        <input name="name" defaultValue={value} required maxLength={80} />
      </label>
      <button disabled={busy} className="button secondary">
        Save
      </button>
    </form>
  );
  return (
    <div className="account">
      <div className="page-heading">
        <h1>Profile</h1>
      </div>
      <p>
        {user}
        {user !== role && " · " + role}
      </p>
      {!demo && field("Display name", "profile", user)}
      {owner && field("Portfolio name", "settings", portfolio)}
      <div className="directory-row">
        <strong>Project layout</strong>
        <Select
          aria-label="Project layout"
          value={layout}
          onChange={(e) =>
            setLayout(e.target.value as "board" | "table" | "timeline")
          }
        >
          <option value="table">Table</option>
          <option value="board">Board</option>
          <option value="timeline">Timeline</option>
        </Select>
      </div>
      <div className="directory-row">
        <strong>Appearance</strong>
        <ThemePicker />
      </div>
      {!demo && (
        <button className="button secondary" onClick={logout}>
          Sign out
        </button>
      )}
    </div>
  );
}
