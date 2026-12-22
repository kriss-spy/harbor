"use client";

import {
  PortfolioDialog,
  Field,
  defaultColumnNames,
  fieldNames,
  type Data,
  type Modal,
} from "./PortfolioDialog";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import * as Popover from "@radix-ui/react-popover";
import {
  Columns3 as BoardIcon,
  Table2,
  GanttChart,
  SlidersHorizontal,
} from "lucide-react";
import { T3Launch, T3Settings, clearT3Connections } from "./T3Launch";
import { Navigation, Account, destinations } from "./Navigation";
import { Environments, Packages, Insights } from "./PortfolioPages";
import { PanelLeft, Columns2, ArrowLeft } from "lucide-react";
import { UpdateSettings } from "./UpdateSettings";
import { Select } from "@/components/Select";
import { ResizableTable } from "./ResizableTable";
import { TableMetadata } from "./TableMetadata";
import { ProjectSearch } from "./ProjectSearch";
import { usePortfolioLayout } from "./usePortfolioLayout";
import { BoardCardFields } from "./BoardCardFields";
import { LastWorkedEditor } from "./LastWorkedEditor";
import { ProjectHeading, ProjectClassification } from "./ProjectDetails";
import { ResourcesPane } from "./ResourcesPane";
import { useProjectAppearance } from "./useProjectAppearance";
import { PortfolioTimeline } from "./PortfolioTimeline";
import { GitHubSummary } from "./GitHubSummary";
import dynamic from "next/dynamic";
import { IntegrationSettings } from "./IntegrationSettings";
import { AccessSettings } from "./AccessSettings";
import {
  ProjectFeatures,
  ReviewInbox,
  PropertySettings,
} from "./ProjectFeatures";
import { ProjectIcon, MetadataValue } from "./ProjectIcon";
const CompanionPanel = dynamic(() => import("./CompanionPanel"));
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Anchor,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Columns3,
  Copy,
  Database,
  Filter as FilterIcon,
  Github,
  GitBranch,
  Laptop,
  Server,
  GripVertical,
  Inbox,
  Loader2,
  Maximize2,
  Monitor,
  Package,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Waves,
  X,
} from "lucide-react";
import {
  derived,
  groupProjects,
  type ColumnKey,
  queryProjects,
  states,
  type Lifecycle,
  type Location,
  type Project,
  type SavedView,
} from "@/lib/domain";
import { sampleLocations, sampleProjects } from "@/lib/sample";
import { ThemePicker } from "@/components/ThemePicker";
import { previewBoardMove, type BoardMove } from "@/lib/board-move";
import { PortfolioBoard } from "@/components/PortfolioBoard";
import { useRepositories } from "./useRepositories";
import { SessionImportGuide } from "@/components/SessionImportGuide";
const phoneViewport =
  "(max-width: 700px), (orientation: landscape) and (max-height: 480px) and (max-width: 960px)";
function subscribeToPhoneViewport(onChange: () => void) {
  const query = window.matchMedia(phoneViewport);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const getPhoneViewport = () => window.matchMedia(phoneViewport).matches;
const getServerPhoneViewport = () => false;
const blank: Data = {
  projects: [],
  locations: [],
  views: [],
  settings: { activityDays: 7 },
  github: { configured: false, installations: 0 },
  tokens: [],
};
const lifecycleIcons = {
  Inbox,
  Active: Sparkles,
  Paused: Pause,
  Finished: CheckCircle2,
  Archived: Package,
};
function State({ state }: { state: Lifecycle }) {
  const Icon = lifecycleIcons[state];
  return (
    <span className={"state state-" + state.toLowerCase()}>
      <Icon size={12} />
      {state}
    </span>
  );
}
function dateLabel(value: string | null) {
  if (!value) return "Unknown";
  const days = Math.floor(
    Math.max(0, Date.now() - Date.parse(value)) / 86400000,
  );
  return days === 0
    ? "Today"
    : days === 1
      ? "Yesterday"
      : days < 30
        ? `${days} days ago`
        : new Date(value).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          });
}
function activityDisplay(project: Project, lastWorked: string | null) {
  if (lastWorked) return { label: dateLabel(lastWorked), title: lastWorked };
  const observations = project.repositories.map((r) => r.observation);
  if (observations.some((o) => o.status === "refreshing"))
    return { label: "Syncing…", title: "GitHub activity is being checked." };
  if (observations.some((o) => o.status === "failed"))
    return {
      label: "Sync failed",
      title:
        "GitHub activity could not be checked. Open Repositories for the error and retry details.",
    };
  if (observations.some((o) => o.status === "never"))
    return {
      label: "Awaiting sync",
      title: "Waiting for the first GitHub activity check.",
    };
  return { label: "Unknown", title: "No eligible human commit observed." };
}
function Mark() {
  return (
    <div className="brand-mark">
      <Anchor size={24} />
      <Waves size={21} />
    </div>
  );
}
function Loading() {
  return (
    <div className="loading-page">
      <Mark />
      <Loader2 className="spin" size={20} />
      <span>Opening Harbor…</span>
    </div>
  );
}
export function Harbor({ startInSample = false }: { startInSample?: boolean }) {
  const [auth, setAuth] = useState<{
    identity?: string;
    signedIn: boolean;
    scope?: "read" | "write";
    owner?: boolean;
    canCreate?: boolean;
    githubConfigured: boolean;
    bootstrapAvailable: boolean;
    setupRequired?: string;
  } | null>(null);
  const [data, setData] = useState<Data>(blank);
  const demo = startInSample;
  const [exampleProjects, setExampleProjects] = useState(sampleProjects);
  const [mode, setMode] = useState("projects");
  const [bulkIds, setBulkIds] = useState<Set<string>>(() => new Set());
  const [bulkIntent, setBulkIntent] = useState("Finished");
  const [pendingMove, setPendingMove] = useState<BoardMove | null>(null);
  const [lifecycle, setLifecycle] = useState<Lifecycle | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeProject = useCallback(() => {
    if (
      history.state?.fromPortfolio &&
      new URLSearchParams(location.search).has("project")
    ) {
      history.back();
    } else {
      setSelectedId(null);
      setExpanded(true);
    }
  }, []);
  const [detailTab, setDetailTab] = useState("Overview");
  const [headerOpen, setHeaderOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [environment, chooseEnvironment] = useState("");
  const [source, chooseSource] = useState("");
  const portfolio = demo
    ? "Sample portfolio"
    : data.settings.portfolioName || "Harbor";
  const user = demo ? "Sample" : (data.profile?.displayName ?? "Profile");
  const role = demo
    ? "Viewer"
    : auth?.owner
      ? "Owner"
      : auth?.scope === "write"
        ? "Editor"
        : "Viewer";
  const [modal, setModal] = useState<Modal | null>(null);
  const closeModal = useCallback(() => setModal(null), []);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    text: string;
    error: boolean;
    undo?: BoardMove;
  } | null>(null);
  const [columnMenu, setColumnMenu] = useState(false);
  const columnPanel = useRef<HTMLDivElement>(null);
  const draggedColumn = useRef<string | null>(null);
  const touchColumn = useRef<{
    pointerId: number;
    column: string;
    startY: number;
    target: string | null;
  } | null>(null);
  const [columnDropTarget, setColumnDropTarget] = useState<string | null>(null);
  const [columnAnnouncement, setColumnAnnouncement] = useState("");
  const layoutKey = loading
    ? ""
    : demo
      ? "harbor:layout:sample"
      : auth?.signedIn
        ? "harbor:layout:v2:" + (auth.identity ?? "owner")
        : "";
  const {
    loadedKey,
    view,
    setView,
    ordinary,
    width,
    setWidth,
    collapsed,
    collapse,
    migrated,
    setMigrated,
  } = usePortfolioLayout(layoutKey, !!auth?.owner && !demo);
  useEffect(() => {
    if (!columnMenu) return;
    const outside = (event: PointerEvent) => {
      if (!columnPanel.current?.contains(event.target as Node))
        setColumnMenu(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [columnMenu]);
  const moveColumn = (column: string, target: string) => {
    const from = view.columns.indexOf(column),
      to = view.columns.indexOf(target);
    if (from < 0 || to < 0 || from === to) return;
    setView((current) => {
      const columns = [...current.columns];
      columns.splice(columns.indexOf(column), 1);
      columns.splice(to, 0, column);
      return { ...current, columns };
    });
    setColumnAnnouncement(`${columnNames[column]} moved to column ${to + 2}.`);
  };
  const [mobileNav, setMobileNav] = useState(false);
  useEffect(() => {
    if (!mobileNav) return;
    const rail = document.querySelector<HTMLElement>(".rail.open");
    rail?.querySelector<HTMLButtonElement>("button")?.focus();
    const media = matchMedia("(min-width:900px)");
    const close = () => {
      if (media.matches) setMobileNav(false);
    };
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, [mobileNav]);
  const activeView = mode === "projects" && "id" in view ? view : null;
  function openDefaultView(state: Lifecycle | null) {
    setView((v) =>
      "id" in v
        ? { ...ordinary.current, filters: [], search: "", scopeLifecycle: null }
        : v,
    );
    setSelectedId(null);
    setMode("projects");
    setLifecycle(state);
    setMobileNav(false);
  }
  const [newToken, setNewToken] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const searchRef = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchShortcut, setSearchShortcut] = useState("Ctrl K");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setSearchShortcut("⌘ K");
  }, []);
  const isTimeline = mode === "projects" && view.layout === "timeline";
  const isBoard = mode === "projects" && view.layout === "board";
  const isPhone = useSyncExternalStore(
    subscribeToPhoneViewport,
    getPhoneViewport,
    getServerPhoneViewport,
  );
  const modalDetails = isPhone;
  const detailPanelRef = useRef<HTMLElement>(null);
  const projectTrigger = useRef<HTMLElement | null>(null);
  const boardPosition = useRef({ top: 0, left: 0 });
  const previousSelection = useRef<{
    id: string;
    board: boolean;
    trigger: HTMLElement | null;
    position: { top: number; left: number };
  } | null>(null);
  useEffect(() => {
    if (selectedId) {
      previousSelection.current = {
        id: selectedId,
        board: isBoard,
        trigger: projectTrigger.current,
        position: { ...boardPosition.current },
      };
      if (isBoard || expanded)
        detailPanelRef.current
          ?.querySelector<HTMLButtonElement>('[aria-label="Close details"]')
          ?.focus();
      return;
    }
    const previous = previousSelection.current;
    if (!previous) return;
    previousSelection.current = null;
    const frame = requestAnimationFrame(() => {
      if (previous.board) {
        const board = document.querySelector<HTMLElement>(".board-scroll");
        if (board) {
          board.scrollTop = previous.position.top;
          board.scrollLeft = previous.position.left;
        }
      }
      const card = document.querySelector<HTMLElement>(
        `[data-project-id="${CSS.escape(previous.id)}"]`,
      );
      const target = previous.trigger?.isConnected
        ? previous.trigger
        : card?.getClientRects().length
          ? card
          : document.querySelector<HTMLElement>(
              '[aria-label="Board lifecycle column"]',
            );
      if (target?.getClientRects().length)
        target.focus({ preventScroll: true });
      else searchRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, isBoard]);
  const detailScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    detailScrollRef.current?.scrollTo({ top: 0 });
  }, [detailTab, selectedId]);
  const tell = useCallback((text: string, error = false) => {
    setNotice({ text, error });
  }, []);
  const api = useCallback(
    async (
      path: string,
      method = "GET",
      body?: unknown,
      headers: Record<string, string> = {},
    ) => {
      const res = await fetch("/api/" + path, {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) {
        if (res.status === 401)
          setAuth((a) => (a ? { ...a, signedIn: false } : a));
        throw new Error(result.error ?? "Request failed.");
      }
      return result;
    },
    [],
  );
  const reload = useCallback(async () => {
    const r = (await api("registry")) as Data;
    setData((current) => {
      const existing = new Map(current.projects.map((p) => [p.id, p]));
      return {
        ...blank,
        ...r,
        tokens: r.tokens ?? [],
        projects: r.projects.map((p) => {
          const local = existing.get(p.id);
          return local && local.version > p.version ? local : p;
        }),
      };
    });
    return r;
  }, [api]);
  function commitProject(saved: Project) {
    setData((current) => ({
      ...current,
      projects: current.projects.map((p) =>
        p.id === saved.id && p.version <= saved.version ? saved : p,
      ),
    }));
  }
  const { appearances, choose: chooseAppearance } = useProjectAppearance({
    projects: data.projects,
    save: (id, version, appearance) =>
      api("projects/" + id, "PATCH", { version, appearance }),
    commit: commitProject,
    refresh: reload,
    report: (message) => tell(message, true),
  });
  useEffect(() => {
    void (async () => {
      try {
        const status = await api("auth/status");
        setAuth(status);
        if (status.signedIn) await reload();
        const error = new URLSearchParams(location.search).get("error");
        if (error) tell(error, true);
      } catch (e) {
        tell((e as Error).message, true);
        setAuth({
          signedIn: false,
          githubConfigured: false,
          bootstrapAvailable: false,
        });
      } finally {
        setLoading(false);
      }
    })();
  }, [api, reload, tell]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (searchOpen || e.defaultPrevented || e.isComposing) return;
      const target = e.target;
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input,textarea,select,[role='combobox']"));
      if (e.key === "Escape") {
        if (busy) return;
        if (mobileNav) {
          setMobileNav(false);
          return;
        }
        if (modal) setModal(null);
        else closeProject();
        setColumnMenu(false);
        setMobileNav(false);
      }
      if (
        !typing &&
        !modal &&
        !loading &&
        (demo || auth?.signedIn) &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        setColumnMenu(false);
        setSearchOpen(true);
      }
      if (
        !typing &&
        !modal &&
        !busy &&
        e.key === "n" &&
        auth?.signedIn &&
        auth.scope === "write" &&
        auth.canCreate !== false &&
        !demo
      ) {
        setModal({ kind: "new" });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [auth, demo, busy, modal, loading, searchOpen, mobileNav, closeProject]);
  const awaitingActivity = data.projects.some(
    (p) =>
      !p.trashedAt &&
      p.repositories.some((r) =>
        ["never", "refreshing"].includes(r.observation.status),
      ),
  );
  useEffect(() => {
    if (!auth?.signedIn || demo) return;
    let refreshing = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || refreshing) return;
      refreshing = true;
      try {
        await reload();
      } catch {
        /* Keep the last successful view until the next refresh. */
      } finally {
        refreshing = false;
      }
    };
    const timer = setInterval(
      () => void refresh(),
      awaitingActivity ? 5000 : 60000,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [auth, demo, reload, awaitingActivity]);
  const displayedProjects = useMemo(
    () =>
      data.projects.map((project) => {
        const p = previewBoardMove(project, pendingMove);
        return appearances[p.id] ? { ...p, appearance: appearances[p.id] } : p;
      }),
    [data.projects, appearances, pendingMove],
  );
  const actual = useMemo(
    () =>
      demo
        ? { ...blank, projects: exampleProjects, locations: sampleLocations }
        : { ...data, projects: displayedProjects },
    [demo, data, displayedProjects, exampleProjects],
  );
  const columnNames = useMemo(
    () => ({
      ...defaultColumnNames,
      ...Object.fromEntries(
        (actual.propertyDefinitions ?? []).map((d) => [
          "property:" + d.id,
          d.name,
        ]),
      ),
    }),
    [actual.propertyDefinitions],
  );
  const manage = !!auth?.owner && !demo;
  const readOnly = demo || auth?.scope === "read";
  const selected = actual.projects.find((p) => p.id === selectedId) ?? null;
  const sections = selected
    ? [
        { tab: "Overview", count: null },
        { tab: "Resources", count: selected.resources.length },
        { tab: "Environments", count: selected.workingCopies.length },
        { tab: "Sessions", count: selected.sessions.length },
        { tab: "Repositories", count: selected.repositories.length },
        { tab: "Tracking", count: null },
      ]
    : [];
  const boardOverlay = modalDetails && !!selected;
  useEffect(() => {
    if (selectedId && !selected && !loading) {
      setSelectedId(null);
      tell("Project unavailable.", true);
    }
  }, [selectedId, selected, loading, tell]);
  const registry = useMemo(
    () => ({
      ...actual,
      github: undefined,
      schemaVersion: 1 as const,
      tokens: [],
      idempotency: {},
      installations: [],
      sessionEpoch: 0,
    }),
    [actual],
  );
  const filtered = useMemo(
    () =>
      queryProjects(
        registry,
        {
          ...view,
          scopeLifecycle: lifecycle ?? view.scopeLifecycle,
          filters: view.filters,
        },
        mode === "trash",
      ),
    [registry, view, lifecycle, mode],
  );
  const counts = Object.fromEntries(
    states.map((s) => [
      s,
      actual.projects.filter(
        (p) =>
          !p.trashedAt &&
          derived(p, actual.settings.activityDays).displayed === s,
      ).length,
    ]),
  );
  const activeProjects = actual.projects.filter((p) => !p.trashedAt);
  const groups = useMemo(
    () =>
      groupProjects(
        filtered,
        view,
        actual.locations,
        actual.settings.activityDays,
      ),
    [
      filtered,
      view.group,
      view.groupBy,
      actual.locations,
      actual.settings.activityDays,
    ],
  );
  async function run(fn: () => Promise<unknown>, success?: string) {
    if (demo) {
      tell("This is a sample portfolio. Sign in to save your own projects.");
      return;
    }
    setBusy(true);
    try {
      await fn();
      await reload();
      if (success) tell(success);
      return true;
    } catch (e) {
      tell((e as Error).message, true);
      await reload().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  }
  const edit = async (
    path: string,
    body: unknown,
    method = "PATCH",
    success?: string,
  ) => run(() => api(path, method, body), success);
  function openModal(kind: Modal["kind"], item?: unknown) {
    if (readOnly && kind !== "filters" && kind !== "view") {
      tell("This portfolio is read-only.", true);
      return;
    }
    if (demo && kind !== "filters") {
      tell(
        "Sample records are read-only. Return to your portfolio to make changes.",
      );
      return;
    }
    setModal({ kind, item });
  }
  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("auth/bootstrap", "POST", { secret });
      const status = await api("auth/status");
      await reload();
      setAuth(status);
      setSecret("");
    } catch (e) {
      tell((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      tell("Copied to clipboard.");
    } catch {
      tell(
        "Clipboard is unavailable. Select the reference and copy it manually.",
        true,
      );
    }
  }
  async function download() {
    try {
      const result = await api("export");
      const href = URL.createObjectURL(
        new Blob([JSON.stringify(result, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = href;
      a.download = "harbor-export.json";
      a.click();
      URL.revokeObjectURL(href);
      tell("Registry exported. Credentials are excluded.");
    } catch (e) {
      tell((e as Error).message, true);
    }
  }
  async function moveProject(p: Project, target: Lifecycle) {
    if (target === derived(p, actual.settings.activityDays).displayed) return;
    await saveMove({ id: p.id, version: p.version, manualIntent: target }, p);
  }

  async function saveMove(move: BoardMove, previous?: Project) {
    if (readOnly || busy) return;
    setNotice(null);
    setBusy(true);
    setPendingMove(move);
    try {
      const saved: Project = await api("projects/" + move.id, "PATCH", {
        version: move.version,
        manualIntent: move.manualIntent,
      });
      commitProject(saved);
      const destination = derived(
        saved,
        actual.settings.activityDays,
      ).displayed;
      setNotice({
        text: `${saved.name} moved to ${destination}.`,
        error: false,
        undo: previous && {
          id: saved.id,
          version: saved.version,
          manualIntent: previous.manualIntent,
        },
      });
    } catch (e) {
      tell((e as Error).message, true);
      void reload().catch(() => {});
    } finally {
      setPendingMove(null);
      setBusy(false);
    }
  }
  async function applyBulk() {
    setBusy(true);
    try {
      const result = await api("projects/bulk", "PATCH", {
        items: actual.projects
          .filter((p) => bulkIds.has(p.id))
          .map((p) => ({
            id: p.id,
            version: p.version,
            patch: {
              manualIntent: bulkIntent === "automatic" ? null : bulkIntent,
            },
          })),
      });
      const failed = result.results.filter(
        (v: { status: number }) => v.status !== 200,
      );
      tell(
        `${result.results.length - failed.length} updated${failed.length ? ", " + failed.length + " require review" : ""}.`,
        failed.length > 0,
      );
      setBulkIds(new Set(failed.map((v: { id: string }) => v.id)));
      await reload();
    } catch (e) {
      tell((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  function openProject(id: string, tab = "Overview", sourceKey = "") {
    chooseSource(sourceKey);
    projectTrigger.current = document.activeElement as HTMLElement;
    const board = document.querySelector<HTMLElement>(".board-scroll");
    if (board)
      boardPosition.current = { top: board.scrollTop, left: board.scrollLeft };
    if (!selectedId) setExpanded(true);
    setSelectedId(id);
    setHeaderOpen(false);
    setDetailTab(tab);
  }
  const repoList = useRepositories(
    api,
    JSON.stringify([
      auth?.signedIn,
      auth?.identity,
      auth?.scope,
      demo,
      data.github,
      data.projects.map((p) => p.id),
    ]),
  );
  function loadRepos(kind: "import" | "register" = "register") {
    setModal({ kind });
    repoList.load();
  }
  function navigate(next: string) {
    setMode(next);
    setSelectedId(null);
    setMobileNav(false);
    chooseEnvironment("");
    setLifecycle(null);
    if ("id" in view) setView(ordinary.current);
  }
  const currentViews = useRef(actual.views);
  currentViews.current = actual.views;
  const routeReady = useRef(false);
  const hydratedRoute = useRef("");
  useEffect(() => {
    if (!loadedKey || layoutKey !== loadedKey) return;
    function read() {
      const q = new URLSearchParams(location.search);
      const page = q.get("page") || "projects";
      setMode(
        page === "settings" && demo
          ? "profile"
          : Object.hasOwn(destinations, page)
            ? page
            : "projects",
      );
      chooseEnvironment(q.get("environment") ?? "");
      chooseSource(q.get("source") ?? "");
      setSelectedId(q.get("project"));
      setDetailTab(
        [
          "Overview",
          "Tracking",
          "Resources",
          "Environments",
          "Sessions",
          "Repositories",
        ].find((t) => t === q.get("tab")) ?? "Overview",
      );
      setLifecycle(states.find((t) => t === q.get("state")) ?? null);
      const saved = currentViews.current.find((v) => v.id === q.get("view"));
      setView((current) =>
        saved && "id" in current && current.id === saved.id
          ? current
          : (saved ?? ordinary.current),
      );
      setMobileNav(false);
      setExpanded(true);
    }
    read();
    routeReady.current = true;
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("popstate", read);
      routeReady.current = false;
    };
  }, [loadedKey, layoutKey]);
  useEffect(() => {
    if (!routeReady.current) return;
    // The initial URL is read before React commits the corresponding page.
    if (loadedKey !== hydratedRoute.current) {
      hydratedRoute.current = loadedKey;
      return;
    }
    const url = new URL(location.href),
      q = url.searchParams;
    const before = q.get("project");
    const values = {
      page: mode === "projects" ? "" : mode,
      project: selectedId,
      tab: selectedId && detailTab !== "Overview" ? detailTab : "",
      view: activeView?.id,
      state: lifecycle,
      environment:
        mode === "locations" || mode === "settings" ? environment : "",
      source: selectedId && detailTab === "Tracking" ? source : "",
    };
    for (const [key, value] of Object.entries(values))
      if (value) q.set(key, value);
      else q.delete(key);
    if (url.href !== location.href) {
      if (
        before &&
        !(mode === "settings" && environment) &&
        (!selectedId || before === selectedId)
      )
        history.replaceState(
          selectedId ? { fromPortfolio: history.state?.fromPortfolio } : null,
          "",
          url,
        );
      else
        history.pushState(selectedId ? { fromPortfolio: true } : null, "", url);
    }
  }, [
    mode,
    selectedId,
    detailTab,
    activeView?.id,
    lifecycle,
    environment,
    source,
    loadedKey,
  ]);
  if (loading) return <Loading />;
  if (!auth?.signedIn && !demo)
    return (
      <main className="signin">
        <div className="signin-content">
          <div className="signin-appearance">
            <ThemePicker />
          </div>
          <div className="signin-form">
            <h2>
              <Waves size={22} /> Sign in to Harbor
            </h2>

            {auth?.githubConfigured && (
              <a className="button primary github-signin" href="/auth/github">
                <Github size={18} />
                Sign in with GitHub
              </a>
            )}
            {auth?.bootstrapAvailable && (
              <form onSubmit={login}>
                <Field
                  label="Private access key"
                  hint="Use the owner access key provided with your deployment."
                >
                  <input
                    type="password"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    autoComplete="current-password"
                    required
                    placeholder="Enter your access key"
                  />
                </Field>
                <button className="button primary wide" disabled={busy}>
                  {busy ? (
                    <Loader2 className="spin" size={16} />
                  ) : (
                    <ShieldCheck size={16} />
                  )}
                  Open your portfolio
                </button>
              </form>
            )}
            {!auth?.githubConfigured && !auth?.bootstrapAvailable && (
              <div className="callout">
                {auth?.setupRequired ??
                  "Owner sign-in has not been configured. Set a GitHub App or owner bootstrap key on the server."}
              </div>
            )}
            <div className="signin-divider">
              <span>or</span>
            </div>
            <button
              className="button sample-button"
              onClick={() => location.assign("/sample")}
            >
              Explore a sample portfolio <ArrowUpRight size={16} />
            </button>

            {notice && (
              <div className="inline-error" role="alert">
                {notice.text}
              </div>
            )}
          </div>
        </div>
      </main>
    );
  return (
    <div
      className={
        "app-shell studio" +
        (collapsed ? " collapsed" : "") +
        (selected ? " with-project" : "") +
        (selected && expanded ? " focused" : "") +
        (isBoard ? " board-layout" : "")
      }
      style={{ "--rail-size": width + "px" } as React.CSSProperties}
    >
      {mobileNav && (
        <button
          className="rail-scrim"
          aria-label="Dismiss navigation"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside
        className={"rail" + (mobileNav ? " open" : "")}
        inert={!!modal || boardOverlay}
      >
        <Navigation
          mode={mode}
          sample={demo}
          portfolio={portfolio}
          user={user}
          role={role}
          navigate={navigate}
          collapse={() => {
            if (matchMedia("(max-width: 899px)").matches) setMobileNav(false);
            else collapse(true);
          }}
          resize={(v) => setWidth(Math.min(360, Math.max(192, v)))}
          restore={() => setWidth(224)}
          views={actual.views}
          activeView={activeView?.id}
          lifecycle={lifecycle}
          counts={counts}
          openProjects={openDefaultView}
          openView={(v) => {
            navigate("projects");
            setView({ ...v, layout: v.layout ?? "table" });
          }}
          save={() => openModal("view")}
          canSave={!!auth?.owner && !demo && mode === "projects"}
          board={view.layout === "board"}
        />
      </aside>
      <div
        className="main-shell"
        inert={!!modal || mobileNav || boardOverlay || (!!selected && expanded)}
      >
        <button
          className="icon-button rail-toggle"
          aria-label="Toggle navigation"
          onClick={() => {
            collapse(false);
            if (matchMedia("(max-width:899px)").matches) setMobileNav(true);
          }}
        >
          <PanelLeft size={17} />
        </button>
        {demo && (
          <div className="sample-banner">
            <BookOpen size={15} />
            <span>Read-only sample</span>
            <button onClick={() => location.assign("/")}>
              Return to {auth?.signedIn ? "your portfolio" : "sign in"}{" "}
              <ArrowUpRight size={13} />
            </button>
          </div>
        )}
        <main className="main-content">
          {(mode === "projects" || mode === "trash") && (
            <>
              <div className="page-heading">
                <div>
                  <div className="heading-title">
                    <h1>
                      {mode === "trash"
                        ? "Trash"
                        : (activeView?.name ?? lifecycle ?? "All projects")}
                    </h1>
                    <span className="total-pill">
                      {mode === "trash" || activeView
                        ? filtered.length
                        : lifecycle
                          ? counts[lifecycle]
                          : activeProjects.length}
                    </span>
                  </div>
                </div>
                {mode === "projects" &&
                  !readOnly &&
                  auth?.canCreate !== false && (
                    <div className="heading-actions">
                      {manage && (
                        <button
                          className="button secondary import-button"
                          aria-label="Import repositories"
                          title="Import repositories"
                          onPointerEnter={() => !readOnly && repoList.load()}
                          onFocus={() => !readOnly && repoList.load()}
                          onClick={() => void loadRepos("import")}
                          disabled={busy || readOnly}
                        >
                          <Github size={16} />
                          Import repositories
                        </button>
                      )}
                      <button
                        aria-label="New project"
                        title="New project"
                        className="button primary icon-action"
                        onClick={() => openModal("new")}
                      >
                        <Plus size={18} />
                      </button>
                    </div>
                  )}
              </div>
              {!!bulkIds.size && (
                <div className="bulk-toolbar">
                  <span>{bulkIds.size} selected</span>
                  <Select
                    aria-label="Bulk lifecycle"
                    value={bulkIntent}
                    onChange={(e) => setBulkIntent(e.target.value)}
                  >
                    {states.map((state) => (
                      <option key={state}>{state}</option>
                    ))}
                    <option value="automatic">Automatic</option>
                  </Select>
                  <button
                    className="button secondary"
                    disabled={readOnly || busy}
                    onClick={() => void applyBulk()}
                  >
                    Apply to selected
                  </button>
                  <button
                    className="text-button"
                    onClick={() => setBulkIds(new Set())}
                  >
                    Clear selection
                  </button>
                </div>
              )}
              {mode === "projects" && (
                <ToggleGroup.Root
                  className="portfolio-layouts"
                  type="single"
                  aria-label="Portfolio layout"
                  value={view.layout ?? "table"}
                  onValueChange={(layout) => {
                    if (
                      layout !== "table" &&
                      layout !== "board" &&
                      layout !== "timeline"
                    )
                      return;
                    setView((v) => ({ ...v, layout }));
                    if (layout === "board") setLifecycle(null);
                    setColumnMenu(false);
                  }}
                >
                  {(
                    [
                      ["table", Table2, "Table"],
                      ["board", BoardIcon, "Board"],
                      ["timeline", GanttChart, "Timeline"],
                    ] as const
                  ).map(([layout, Icon, label]) => (
                    <ToggleGroup.Item key={layout} value={layout}>
                      <Icon size={16} />
                      {label}
                    </ToggleGroup.Item>
                  ))}
                </ToggleGroup.Root>
              )}
              <div className="portfolio-toolbar">
                <div className="project-search-tools">
                  <button
                    ref={searchRef}
                    type="button"
                    className="button secondary project-search-trigger"
                    aria-haspopup="dialog"
                    aria-keyshortcuts="Control+k Meta+k"
                    onClick={() => setSearchOpen(true)}
                  >
                    <Search size={16} aria-hidden="true" />
                    {mode === "trash" ? "Search Trash" : "Search projects"}
                    <kbd aria-hidden="true">{searchShortcut}</kbd>
                  </button>
                  <Popover.Root>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Search and match options"
                        title="Search and match options"
                      >
                        <SlidersHorizontal size={16} />
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        className="search-options"
                        aria-label="Search and match options"
                        align="end"
                        sideOffset={8}
                        collisionPadding={12}
                      >
                        <label className="search-fuzzy">
                          Fuzzy search
                          <input
                            type="checkbox"
                            checked={!!view.fuzzy}
                            onChange={(e) =>
                              setView((v) => ({
                                ...v,
                                fuzzy: e.target.checked,
                              }))
                            }
                          />
                        </label>
                        <fieldset className="match-rules">
                          <legend>Match filters</legend>
                          <ToggleGroup.Root
                            type="single"
                            aria-label="Filter combination"
                            value={view.filterMode ?? "all"}
                            onValueChange={(filterMode) => {
                              if (filterMode === "all" || filterMode === "any")
                                setView((v) => ({ ...v, filterMode }));
                            }}
                          >
                            <ToggleGroup.Item value="all">
                              All rules
                            </ToggleGroup.Item>
                            <ToggleGroup.Item value="any">
                              Any rule
                            </ToggleGroup.Item>
                          </ToggleGroup.Root>
                        </fieldset>
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                </div>
                <div className="toolbar-actions">
                  <button
                    className={
                      "button tool " +
                      (view.filters.length ? "active-tool" : "")
                    }
                    onClick={() => setModal({ kind: "filters" })}
                  >
                    <FilterIcon size={15} />
                    Filter
                    <span
                      className="tiny-count"
                      aria-hidden={!view.filters.length}
                    >
                      {view.filters.length}
                    </span>
                  </button>
                  <label className="sort-control">
                    <span>Sort</span>
                    <Select
                      aria-label="Sort projects"
                      value={view.sort}
                      onChange={(e) =>
                        setView((v) => ({ ...v, sort: e.target.value }))
                      }
                    >
                      <option value="lastWorked">Last worked</option>
                      <option value="name">Name</option>
                      <option value="updatedAt">Updated</option>
                      <option value="lifecycle">Lifecycle</option>
                      <option value="open">Open issues</option>
                      <option value="closed">Closed issues</option>
                      <option value="ratio">Open issue ratio</option>
                      {(actual.propertyDefinitions ?? []).map((d) => (
                        <option key={d.id} value={"property:" + d.id}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                    <button
                      className="icon-button"
                      aria-label={
                        view.direction === "desc"
                          ? "Sort ascending"
                          : "Sort descending"
                      }
                      onClick={() =>
                        setView((v) => ({
                          ...v,
                          direction: v.direction === "desc" ? "asc" : "desc",
                        }))
                      }
                    >
                      {view.direction === "desc" ? (
                        <ArrowDown size={13} />
                      ) : (
                        <ArrowUp size={13} />
                      )}
                    </button>
                  </label>
                  <label
                    className="sort-control group-control"
                    hidden={isBoard || isTimeline}
                  >
                    <span>Group</span>
                    <Select
                      aria-label="Group projects by"
                      value={
                        view.group ? (view.groupBy ?? "lifecycle") : "none"
                      }
                      onChange={(e) =>
                        setView((current) => ({
                          ...current,
                          group: e.target.value !== "none",
                          groupBy:
                            e.target.value === "none"
                              ? current.groupBy
                              : (e.target.value as ColumnKey),
                        }))
                      }
                    >
                      <option value="none">None</option>
                      {Object.entries(columnNames).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {isBoard && (
                    <BoardCardFields
                      value={view.cardFields}
                      migrated={migrated && !activeView}
                      onChange={(cardFields) => {
                        if (!activeView) setMigrated(false);
                        setView((current) => ({ ...current, cardFields }));
                      }}
                    />
                  )}
                  <div
                    className="columns-wrapper"
                    ref={columnPanel}
                    hidden={isBoard || isTimeline}
                  >
                    <button
                      className="button tool"
                      aria-expanded={columnMenu}
                      aria-controls="column-options"
                      onClick={() => setColumnMenu(!columnMenu)}
                    >
                      <Columns3 size={15} />
                      <span>Columns</span>
                    </button>
                    {columnMenu && (
                      <div
                        className="popover columns-menu"
                        id="column-options"
                        aria-label="Column settings"
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.stopPropagation();
                            setColumnMenu(false);
                            columnPanel.current
                              ?.querySelector<HTMLButtonElement>("button")
                              ?.focus();
                          }
                        }}
                      >
                        <strong>Visible columns</strong>
                        <p className="columns-hint">
                          Drag a handle or use arrows to reorder. Project stays
                          first.
                        </p>
                        {[
                          ...view.columns,
                          ...Object.keys(columnNames).filter(
                            (key) => !view.columns.includes(key),
                          ),
                        ].map((key) => {
                          const index = view.columns.indexOf(key),
                            visible = index >= 0;
                          return (
                            <div
                              className={`column-option${columnDropTarget === key ? " column-drop-target" : ""}`}
                              key={key}
                              data-column={key}
                              onDragOver={(e) => {
                                if (visible && draggedColumn.current)
                                  e.preventDefault();
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (draggedColumn.current)
                                  moveColumn(draggedColumn.current, key);
                                draggedColumn.current = null;
                              }}
                            >
                              {visible && (
                                <span
                                  className="column-grip"
                                  draggable
                                  aria-hidden="true"
                                  title={`Drag ${columnNames[key]} to reorder`}
                                  onContextMenu={(event) =>
                                    event.preventDefault()
                                  }
                                  onPointerDown={(event) => {
                                    if (
                                      event.pointerType === "mouse" ||
                                      !event.isPrimary
                                    )
                                      return;
                                    event.preventDefault();
                                    event.currentTarget.setPointerCapture(
                                      event.pointerId,
                                    );
                                    touchColumn.current = {
                                      pointerId: event.pointerId,
                                      column: key,
                                      startY: event.clientY,
                                      target: null,
                                    };
                                  }}
                                  onPointerMove={(event) => {
                                    const drag = touchColumn.current;
                                    if (
                                      !drag ||
                                      drag.pointerId !== event.pointerId
                                    )
                                      return;
                                    if (
                                      Math.abs(event.clientY - drag.startY) < 6
                                    ) {
                                      drag.target = null;
                                      setColumnDropTarget(null);
                                      return;
                                    }
                                    const row = document
                                      .elementFromPoint(
                                        event.clientX,
                                        event.clientY,
                                      )
                                      ?.closest<HTMLElement>(
                                        ".column-option[data-column]",
                                      );
                                    const target =
                                      row && columnPanel.current?.contains(row)
                                        ? row.dataset.column
                                        : null;
                                    drag.target =
                                      target && view.columns.includes(target)
                                        ? target
                                        : null;
                                    setColumnDropTarget(drag.target);
                                  }}
                                  onPointerUp={(event) => {
                                    const drag = touchColumn.current;
                                    if (
                                      !drag ||
                                      drag.pointerId !== event.pointerId
                                    )
                                      return;
                                    if (drag.target)
                                      moveColumn(drag.column, drag.target);
                                    touchColumn.current = null;
                                    setColumnDropTarget(null);
                                  }}
                                  onPointerCancel={() => {
                                    touchColumn.current = null;
                                    setColumnDropTarget(null);
                                  }}
                                  onLostPointerCapture={() => {
                                    touchColumn.current = null;
                                    setColumnDropTarget(null);
                                  }}
                                  onDragStart={(e) => {
                                    draggedColumn.current = key;
                                    e.dataTransfer.effectAllowed = "move";
                                    e.dataTransfer.setData("text/plain", key);
                                  }}
                                  onDragEnd={() => {
                                    draggedColumn.current = null;
                                  }}
                                >
                                  <GripVertical size={16} />
                                </span>
                              )}
                              <label>
                                <input
                                  type="checkbox"
                                  checked={visible}
                                  onChange={(e) =>
                                    setView((current) => ({
                                      ...current,
                                      columns: e.target.checked
                                        ? [...current.columns, key]
                                        : current.columns.filter(
                                            (column) => column !== key,
                                          ),
                                    }))
                                  }
                                />
                                {columnNames[key]}
                              </label>
                              {visible && (
                                <span className="column-move-actions">
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`Move ${columnNames[key]} left`}
                                    title="Move left"
                                    disabled={index === 0}
                                    onClick={() =>
                                      moveColumn(key, view.columns[index - 1])
                                    }
                                  >
                                    <ArrowUp size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`Move ${columnNames[key]} right`}
                                    title="Move right"
                                    disabled={index === view.columns.length - 1}
                                    onClick={() =>
                                      moveColumn(key, view.columns[index + 1])
                                    }
                                  >
                                    <ArrowDown size={14} />
                                  </button>
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <span className="sr-only" role="status">
                      {columnAnnouncement}
                    </span>
                  </div>
                </div>
              </div>
              {(view.filters.length > 0 || view.search) && (
                <div className="filter-summary">
                  {view.search && (
                    <span className="filter-chip project-search-chip">
                      <Search size={14} aria-hidden="true" />
                      <span title={view.search}>{view.search}</span>
                      <button
                        className="icon-button"
                        aria-label="Clear search"
                        onClick={() => setView((v) => ({ ...v, search: "" }))}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {view.filters.map((f, i) => (
                    <span className="filter-chip" key={i}>
                      {f.negated ? "Not " : ""}
                      {fieldNames[f.field] ??
                        actual.propertyDefinitions?.find(
                          (d) => "property:" + d.id === f.field,
                        )?.name ??
                        f.field}{" "}
                      {
                        {
                          contains: "contains",
                          equals: "equals",
                          empty: "is empty",
                          notEmpty: "has a value",
                          gte: "at least",
                          lte: "at most",
                          before: "before",
                          after: "after",
                          present: "is present on",
                          absent: "is absent on",
                        }[f.operator]
                      }{" "}
                      {f.field === "workingCopy"
                        ? (actual.locations.find((l) => l.id === f.value)
                            ?.name ?? "Unknown environment")
                        : f.value}
                      <button
                        className="icon-button"
                        aria-label="Remove filter"
                        onClick={() =>
                          setView((v) => ({
                            ...v,
                            filters: v.filters.filter((_, j) => i !== j),
                          }))
                        }
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                  <button
                    className="text-button"
                    onClick={() =>
                      setView((v) => ({ ...v, filters: [], search: "" }))
                    }
                  >
                    Clear filters
                  </button>
                  {manage && (
                    <button
                      className="text-button"
                      onClick={() => openModal("view")}
                    >
                      Save view
                    </button>
                  )}
                </div>
              )}
              {!isBoard &&
                view.group &&
                [
                  "languages",
                  "databases",
                  "platforms",
                  "labels",
                  "locations",
                ].includes(view.groupBy ?? "lifecycle") && (
                  <p className="grouping-hint">
                    Projects appear in each matching group.
                  </p>
                )}
              {isBoard && (
                <PortfolioBoard
                  projects={filtered}
                  cardFields={view.cardFields}
                  readOnly={readOnly || busy}
                  onMove={moveProject}
                  pendingId={pendingMove?.id}
                  lifecycle={lifecycle}
                  activityDays={actual.settings.activityDays}
                  selectedId={selectedId}
                  onSelect={openProject}
                  stateLabel={(state) => <State state={state} />}
                  activity={(project) => {
                    const d = derived(project, actual.settings.activityDays);
                    const display = activityDisplay(project, d.lastWorked);
                    return (
                      <span className="date-cell" title={display.title}>
                        {d.lastWorked ? "Last worked: " : "Activity unknown: "}
                        {display.label}
                        {d.partialActivity && (
                          <span
                            className="partial-indicator"
                            title="Activity observations are partial"
                          >
                            {" "}
                            *
                          </span>
                        )}
                      </span>
                    );
                  }}
                />
              )}
              {isTimeline && (
                <PortfolioTimeline
                  projects={filtered}
                  activityDays={actual.settings.activityDays}
                  onSelect={openProject}
                />
              )}
              {!isBoard && !isTimeline && (
                <div className="portfolio-table">
                  <ResizableTable
                    key={layoutKey}
                    layoutKey={layoutKey}
                    columns={[
                      {
                        id: "project",
                        label: "Project",
                        className: "project-col",
                      },
                      ...view.columns.map((id) => ({
                        id,
                        label: columnNames[id] ?? "Property",
                      })),
                    ]}
                  >
                    <tbody>
                      {groups.map((group) => (
                        <ProjectGroup
                          key={group.key}
                          span={view.columns.length + 2}
                          count={group.projects.length}
                          label={
                            group.label &&
                            (group.state ? (
                              <State state={group.state} />
                            ) : (
                              <span className="group-label">{group.label}</span>
                            ))
                          }
                        >
                          {group.projects.map((p) => {
                            const d = derived(p, actual.settings.activityDays);
                            return (
                              <tr
                                className={
                                  "project-row " +
                                  (selectedId === p.id ? "selected-row" : "")
                                }
                                key={p.id}
                                onClick={() => openProject(p.id)}
                              >
                                <td className="project-col">
                                  <div className="project-entry">
                                    {!readOnly && (
                                      <input
                                        type="checkbox"
                                        className="project-select"
                                        aria-label={"Select " + p.name}
                                        checked={bulkIds.has(p.id)}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => {
                                          setBulkIds((current) => {
                                            const next = new Set(current);
                                            if (e.target.checked)
                                              next.add(p.id);
                                            else next.delete(p.id);
                                            return next;
                                          });
                                        }}
                                      />
                                    )}
                                    <button
                                      className="project-cell"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openProject(p.id);
                                      }}
                                    >
                                      <ProjectIcon project={p} />
                                      <span>
                                        <strong>{p.name}</strong>
                                        {p.description && (
                                          <small>{p.description}</small>
                                        )}
                                      </span>
                                    </button>
                                  </div>
                                </td>
                                {view.columns.map((col) => (
                                  <td
                                    key={col}
                                    data-column={col}
                                    data-repeated={
                                      (!!group.state && col === "lifecycle") ||
                                      undefined
                                    }
                                  >
                                    {col.startsWith("property:") ? (
                                      <span>
                                        {Array.isArray(
                                          p.properties?.[col.slice(9)],
                                        )
                                          ? (
                                              p.properties![
                                                col.slice(9)
                                              ] as string[]
                                            ).join(", ")
                                          : String(
                                              p.properties?.[col.slice(9)] ??
                                                "—",
                                            )}
                                      </span>
                                    ) : col === "lifecycle" ? (
                                      <State state={d.displayed} />
                                    ) : col === "lastWorked" ? (
                                      <span
                                        className={
                                          "date-cell " +
                                          (activityDisplay(p, d.lastWorked)
                                            .label === "Unknown"
                                            ? "unknown"
                                            : "")
                                        }
                                        title={
                                          activityDisplay(p, d.lastWorked).title
                                        }
                                      >
                                        {activityDisplay(p, d.lastWorked).label}
                                        {d.partialActivity && d.lastWorked && (
                                          <span
                                            className="partial-indicator"
                                            title="Activity observations are partial"
                                          >
                                            *
                                          </span>
                                        )}
                                      </span>
                                    ) : col === "issues" ? (
                                      <span className="issue-cell">
                                        {d.issues.open === null ? (
                                          <span className="unknown">—</span>
                                        ) : (
                                          <>
                                            <span className="issue-ring" />
                                            {d.issues.open}
                                            <span className="issue-total">
                                              / {d.issues.total}
                                            </span>
                                            {d.issues.partial && (
                                              <small>partial</small>
                                            )}
                                          </>
                                        )}
                                      </span>
                                    ) : col === "closedIssues" ? (
                                      <span className="issue-cell">
                                        {d.issues.closed ?? "—"}
                                        {d.issues.partial && (
                                          <small>partial</small>
                                        )}
                                      </span>
                                    ) : col === "ratio" ? (
                                      <span className="date-cell">
                                        {d.issues.ratio === null
                                          ? d.issues.total === 0
                                            ? "No issues"
                                            : "—"
                                          : (d.issues.ratio * 100).toFixed(1) +
                                            "%"}
                                        {d.issues.partial && " (partial)"}
                                      </span>
                                    ) : col === "locations" ? (
                                      <span className="location-cell">
                                        {Array.from(
                                          new Set(
                                            p.workingCopies.map(
                                              (w) =>
                                                actual.locations.find(
                                                  (l) => l.id === w.locationId,
                                                )?.name,
                                            ),
                                          ),
                                        )
                                          .filter(Boolean)
                                          .join(", ") || (
                                          <span className="unknown">—</span>
                                        )}
                                      </span>
                                    ) : col === "resources" ? (
                                      <span>{p.resources.length || "—"}</span>
                                    ) : col === "projectType" ? (
                                      <span>
                                        {p.projectType ? (
                                          <MetadataValue
                                            value={p.projectType}
                                            projectType
                                          />
                                        ) : (
                                          "—"
                                        )}
                                      </span>
                                    ) : (
                                      <TableMetadata
                                        label={defaultColumnNames[col] ?? col}
                                        projectName={p.name}
                                        icons={col !== "labels"}
                                        values={
                                          p[
                                            col as
                                              | "languages"
                                              | "databases"
                                              | "platforms"
                                              | "labels"
                                          ]
                                        }
                                      />
                                    )}
                                  </td>
                                ))}
                                <td className="row-arrow">
                                  <ChevronRight size={14} />
                                </td>
                              </tr>
                            );
                          })}
                        </ProjectGroup>
                      ))}
                    </tbody>
                  </ResizableTable>
                  {!filtered.length && (
                    <div className="empty-state">
                      <div className="empty-icon">
                        {mode === "trash" ? (
                          <Trash2 size={28} />
                        ) : view.search || view.filters.length ? (
                          <Search size={28} />
                        ) : (
                          <Anchor size={32} />
                        )}
                      </div>
                      <h2>
                        {mode === "trash"
                          ? "Nothing in Trash"
                          : activeProjects.length
                            ? "No projects match this view"
                            : "No projects yet"}
                      </h2>
                      {mode === "projects" &&
                        (activeProjects.length ? (
                          <button
                            className="button secondary"
                            onClick={() => {
                              setView({
                                ...ordinary.current,
                                search: "",
                                filters: [],
                                scopeLifecycle: null,
                              });
                              setLifecycle(null);
                            }}
                          >
                            Clear filters
                          </button>
                        ) : (
                          <div className="empty-actions">
                            {!readOnly && auth?.canCreate !== false && (
                              <button
                                className="button primary"
                                onClick={() => openModal("new")}
                              >
                                <Plus size={16} />
                                Create project
                              </button>
                            )}
                            <a className="text-button" href="/sample">
                              Explore sample projects
                            </a>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
              {view.filters.length > 0 && (
                <div className="table-footer">
                  {filtered.length} matching projects
                </div>
              )}
            </>
          )}
          {mode === "reviews" && (
            <ReviewInbox
              api={api}
              onOpen={openProject}
              readOnly={readOnly}
              sample={demo}
            />
          )}
          {mode === "locations" && (
            <Environments
              projects={activeProjects}
              locations={actual.locations}
              environment={environment}
              choose={chooseEnvironment}
              open={openProject}
              edit={
                !demo && auth?.owner
                  ? (item) => openModal("location", item)
                  : undefined
              }
            />
          )}
          {mode === "packages" && (
            <Packages projects={activeProjects} open={openProject} />
          )}
          {mode === "insights" && (
            <Insights
              storageKey={layoutKey + ":insights"}
              projects={activeProjects}
              open={openProject}
              days={actual.settings.activityDays}
            />
          )}
          {mode === "profile" && (
            <Account
              user={user}
              role={role}
              demo={demo}
              portfolio={portfolio}
              layout={view.layout ?? "table"}
              setLayout={(layout) => setView({ ...ordinary.current, layout })}
              owner={!demo && !!auth?.owner}
              save={async (field, name) => {
                try {
                  await api(
                    field,
                    "PATCH",
                    field === "profile"
                      ? {
                          displayName: name,
                          version: data.profile?.version ?? 0,
                        }
                      : {
                          portfolioName: name,
                          nameVersion: data.settings.nameVersion ?? 0,
                        },
                  );
                  await reload();
                  tell("Saved.");
                  return true;
                } catch (e) {
                  tell((e as Error).message, true);
                  await reload();
                  return false;
                }
              }}
              logout={async () => {
                try {
                  await api("auth/logout", "POST");
                  clearT3Connections();
                  location.assign("/");
                } catch (e) {
                  tell((e as Error).message, true);
                }
              }}
            />
          )}
          {mode === "settings" && (
            <>
              <div className="page-heading">
                <h1>Settings</h1>
              </div>
              <div className="settings-content">
                {!readOnly && (
                  <T3Settings
                    key={environment}
                    initial={environment}
                    locations={actual.locations}
                    scope={layoutKey}
                  />
                )}
                {manage && (
                  <>
                    <UpdateSettings api={api} readOnly={false} />
                    <IntegrationSettings
                      projects={actual.projects}
                      api={api}
                      reload={reload}
                    />
                    <AccessSettings projects={actual.projects} api={api} />
                    <PropertySettings
                      api={api}
                      reload={reload}
                      definitions={actual.propertyDefinitions}
                    />
                    <details className="settings-section">
                      <summary>GitHub connection</summary>
                      <p>
                        Sign in as the owner and grant selected repositories
                        through a GitHub App. Login and repository access are
                        separate.
                      </p>
                      <div className="connection-summary">
                        <span className="state">
                          {actual.github.configured ? (
                            <Check size={13} />
                          ) : (
                            <Github size={13} />
                          )}{" "}
                          {actual.github.configured
                            ? "App configured"
                            : "App not configured"}
                        </span>
                        <span>
                          {actual.github.installations} authorized installations
                        </span>
                      </div>
                      {actual.github.configured ? (
                        <a className="button secondary" href="/auth/github">
                          <Github size={16} />
                          Sign in & update grants
                        </a>
                      ) : (
                        <button
                          className="button primary"
                          onClick={() =>
                            void run(async () => {
                              const setup = await api("github/manifest");
                              const form = document.createElement("form");
                              form.action = setup.action;
                              form.method = "POST";
                              const input = document.createElement("input");
                              input.type = "hidden";
                              input.name = "manifest";
                              input.value = JSON.stringify(setup.manifest);
                              form.append(input);
                              document.body.append(form);
                              form.submit();
                            })
                          }
                        >
                          <Github size={16} />
                          Register a GitHub App
                        </button>
                      )}
                      <button
                        className="text-button"
                        onClick={() => openModal("github")}
                      >
                        Use an existing App
                      </button>
                      <small className="setting-hint">
                        GitHub observations refresh every 15 minutes when a
                        poller is configured. Failed requests keep successful
                        observations.
                      </small>
                    </details>
                    <details className="settings-section">
                      <summary>Activity threshold</summary>
                      <p>
                        Days since the last human commit before an automatic
                        project becomes Paused.
                      </p>
                      <form
                        className="inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          void edit("settings", {
                            activityDays: Number(f.get("days")),
                          });
                        }}
                      >
                        <label htmlFor="activity-days">Days</label>
                        <input
                          id="activity-days"
                          name="days"
                          type="number"
                          min="1"
                          max="3650"
                          defaultValue={actual.settings.activityDays}
                        />
                        <button className="button secondary" disabled={busy}>
                          Save
                        </button>
                      </form>
                    </details>
                    <details className="settings-section">
                      <summary>Agent access</summary>
                      <button
                        className="button secondary"
                        onClick={() => openModal("token")}
                      >
                        <Plus size={16} />
                        Create token
                      </button>
                      <p>
                        Give each CLI or API client its own revocable read-only
                        or read/write token.
                      </p>
                      {newToken && (
                        <div className="new-token">
                          <strong>
                            Copy this token now. It will not be shown again.
                          </strong>
                          <code>{newToken}</code>
                          <button
                            aria-label="Copy token"
                            title="Copy token"
                            className="button secondary icon-action"
                            onClick={() => void copy(newToken)}
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            className="icon-button"
                            aria-label="Dismiss token"
                            onClick={() => setNewToken(null)}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      )}
                      {actual.tokens
                        ?.filter((t) => !t.revokedAt)
                        .map((t) => (
                          <div className="token-row" key={t.id}>
                            <span>
                              <strong>{t.name}</strong>
                              <small>
                                {t.scope === "read"
                                  ? "Read-only"
                                  : "Read/write"}{" "}
                                · Created {dateLabel(t.createdAt)}
                              </small>
                            </span>
                            <button
                              className="button danger-quiet"
                              onClick={() =>
                                void run(
                                  () => api("tokens/" + t.id, "DELETE"),
                                  "Token revoked.",
                                )
                              }
                              disabled={busy}
                            >
                              Revoke
                            </button>
                          </div>
                        ))}
                      <div className="cli-example">
                        <code>
                          npm install --global @krisspyw/harbor-cli
                          <br />
                          harbor login --url https://your-harbor.example
                          <br />
                          # Paste your client token at the hidden prompt
                          <br />
                          harbor projects list --json
                        </code>
                      </div>
                    </details>
                    {actual.views.length > 0 && (
                      <details className="settings-section">
                        <summary>Saved views</summary>
                        {actual.views.map((v) => (
                          <div className="token-row" key={v.id}>
                            <span>
                              <strong>{v.name}</strong>
                              <small>
                                {v.filters.length} filters · {v.columns.length}{" "}
                                columns
                              </small>
                            </span>
                            <span>
                              <button
                                className="icon-button"
                                aria-label={"Edit " + v.name}
                                title={"Edit " + v.name}
                                onClick={() => {
                                  setView(v);
                                  openModal("view", v);
                                }}
                              >
                                <Pencil size={18} />
                              </button>
                              <button
                                className="button danger-quiet"
                                style={{ marginLeft: 14 }}
                                disabled={busy || readOnly}
                                onClick={() =>
                                  void run(
                                    () =>
                                      api("views/" + v.id, "DELETE", {
                                        version: v.version,
                                      }),
                                    "View removed.",
                                  )
                                }
                              >
                                Remove
                              </button>
                            </span>
                          </div>
                        ))}
                      </details>
                    )}
                  </>
                )}
                {demo ? (
                  <ThemePicker />
                ) : (
                  <section className="settings-section export-row">
                    <div className="section-heading">
                      <Database size={20} />
                      <h2>Export & recovery</h2>
                    </div>
                    <p>
                      Export portfolio data and Trash as JSON. Credentials are
                      excluded.
                    </p>
                    <button
                      aria-label="Export registry"
                      title="Export registry"
                      className="button secondary"
                      onClick={() => void download()}
                    >
                      <ArrowDown size={16} /> Export registry
                    </button>
                  </section>
                )}
              </div>
            </>
          )}
        </main>
      </div>
      {selected && (
        <aside
          className="detail-panel"
          data-header-open={headerOpen || undefined}
          ref={detailPanelRef}
          role={modalDetails ? "dialog" : "region"}
          aria-modal={modalDetails || undefined}
          onKeyDown={(e) => {
            if (!modalDetails || modal || e.key !== "Tab") return;
            const controls = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(
                'button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
              ),
            ).filter((node) => node.getClientRects().length > 0);
            const first = controls[0],
              last = controls.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }}
          inert={!!modal}
          aria-label={"Project details for " + selected.name}
        >
          <div className="detail-toolbar">
            <button
              className="return"
              aria-label="Close details"
              onClick={closeProject}
            >
              <ArrowLeft size={16} />
              {destinations[mode as keyof typeof destinations]}
            </button>
            <button
              className="compact-project-toggle"
              aria-expanded={headerOpen}
              onClick={() => setHeaderOpen(!headerOpen)}
            >
              <span>{selected.name}</span>
              <ChevronDown size={16} />
            </button>
            <button
              className="icon-button split-toggle"
              title={expanded ? "Split view" : "Full width"}
              aria-label={expanded ? "Split view" : "Full width"}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Columns2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
          <ProjectHeading
            key={selected.id}
            project={selected}
            disabled={readOnly || !!selected.trashedAt}
            busy={busy}
            onAppearanceChange={(appearance) => {
              if (!readOnly && !busy && !selected.trashedAt)
                chooseAppearance(selected.id, appearance);
            }}
            onSave={async (patch) =>
              !!(await edit("projects/" + selected.id, {
                ...patch,
                version: selected.version,
              }))
            }
            state={
              <State
                state={
                  derived(selected, actual.settings.activityDays).displayed
                }
              />
            }
          />
          <div className="section-picker">
            <Select
              aria-label="Project section"
              value={detailTab}
              onChange={(e) => setDetailTab(e.target.value)}
            >
              {sections.map(({ tab, count }) => (
                <option key={tab} value={tab}>
                  {tab}
                  {count ? " (" + count + ")" : ""}
                </option>
              ))}
            </Select>
          </div>{" "}
          <div
            className="detail-tabs"
            role="tablist"
            aria-label="Project details sections"
          >
            {sections.map(({ tab, count }) => (
              <button
                role="tab"
                aria-label={tab}
                aria-selected={detailTab === tab}
                aria-controls="project-detail-content"
                id={"detail-tab-" + tab}
                tabIndex={detailTab === tab ? 0 : -1}
                onKeyDown={(e) => {
                  const tabs = Array.from(
                    e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                      "[role=tab]",
                    ),
                  );
                  const index = tabs.indexOf(e.currentTarget);
                  const next =
                    e.key === "ArrowRight"
                      ? (index + 1) % tabs.length
                      : e.key === "ArrowLeft"
                        ? (index + tabs.length - 1) % tabs.length
                        : e.key === "Home"
                          ? 0
                          : e.key === "End"
                            ? tabs.length - 1
                            : null;
                  if (next !== null) {
                    e.preventDefault();
                    tabs[next].click();
                    tabs[next].focus();
                  }
                }}
                className={detailTab === tab ? "active" : ""}
                key={tab}
                onClick={(e) => {
                  setDetailTab(tab);
                  e.currentTarget.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  });
                }}
              >
                {tab}
                {!!count && <span className="detail-tab-count">{count}</span>}
              </button>
            ))}
          </div>
          <div
            className="detail-scroll"
            ref={detailScrollRef}
            role="tabpanel"
            aria-label={detailTab}
            id="project-detail-content"
            aria-labelledby={"detail-tab-" + detailTab}
            tabIndex={0}
          >
            {detailTab === "Overview" && (
              <div className="detail-overview">
                {(selected.workingCopies.length > 0 ||
                  selected.sessions.length > 0) && (
                  <div className="quick-links">
                    {selected.workingCopies.slice(0, 2).map((w) => (
                      <button
                        className="quick-row"
                        key={w.id}
                        title="Copy path"
                        onClick={() => void copy(w.path)}
                      >
                        <Monitor size={16} />
                        <span>
                          {actual.locations.find((l) => l.id === w.locationId)
                            ?.name ?? "Environment"}
                        </span>
                        <code>{w.path}</code>
                        <Copy size={14} />
                      </button>
                    ))}
                    {selected.sessions.length > 0 && (
                      <button
                        className="quick-row"
                        onClick={() => setDetailTab("Sessions")}
                      >
                        <Terminal size={16} />
                        <span>Latest session</span>
                        <strong>
                          {[...selected.sessions].sort((a, b) =>
                            (b.lastUsedAt ?? b.createdAt).localeCompare(
                              a.lastUsedAt ?? a.createdAt,
                            ),
                          )[0].title || "Sessions"}
                        </strong>
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                )}
                <div className="overview-facts">
                  <section className="detail-section">
                    <div className="section-heading">
                      <h3>Lifecycle & activity</h3>
                      <Clock3 size={16} />
                    </div>
                    <div className="activity-grid">
                      <div>
                        <span>Last worked</span>
                        <LastWorkedEditor
                          key={selected.id}
                          manualDate={selected.manualLastWorkedAt}
                          date={
                            derived(selected, actual.settings.activityDays)
                              .lastWorked
                          }
                          label={
                            activityDisplay(
                              selected,
                              derived(selected, actual.settings.activityDays)
                                .lastWorked,
                            ).label
                          }
                          disabled={readOnly || !!selected.trashedAt}
                          busy={busy}
                          onSave={async (manualLastWorkedAt) =>
                            !!(await edit(
                              "projects/" + selected.id,
                              {
                                version: selected.version,
                                manualLastWorkedAt,
                              },
                              "PATCH",
                              "Last worked saved.",
                            ))
                          }
                        />
                      </div>
                      {derived(selected, actual.settings.activityDays)
                        .computed !==
                        derived(selected, actual.settings.activityDays)
                          .displayed && (
                        <div>
                          <span>Computed lifecycle</span>
                          <State
                            state={
                              derived(selected, actual.settings.activityDays)
                                .computed
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div className="intent-control">
                      <label htmlFor="manual-intent">Manual intent</label>
                      <Select
                        id="manual-intent"
                        value={selected.manualIntent ?? ""}
                        disabled={busy || readOnly || !!selected.trashedAt}
                        onChange={(e) =>
                          void edit(
                            "projects/" + selected.id,
                            {
                              version: selected.version,
                              manualIntent: e.target.value || null,
                            },
                            "PATCH",
                            "Lifecycle intent saved.",
                          )
                        }
                      >
                        <option value="">Automatic</option>
                        {states.map((state) => (
                          <option key={state} value={state}>
                            {state}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <details className="activity-explanation">
                      <summary>Why this lifecycle?</summary>
                      <p>
                        {derived(selected, actual.settings.activityDays).reason}
                      </p>
                      <p>
                        Last worked uses recorded activity or the latest human
                        commit, whichever is newer.
                      </p>
                    </details>
                  </section>
                  <ProjectClassification
                    key={selected.id}
                    project={selected}
                    projects={actual.projects}
                    disabled={readOnly || !!selected.trashedAt}
                    busy={busy}
                    onSave={async (patch) =>
                      !!(await edit("projects/" + selected.id, {
                        ...patch,
                        version: selected.version,
                      }))
                    }
                  />
                </div>
                <IssueSummary
                  p={selected}
                  days={actual.settings.activityDays}
                />
              </div>
            )}
            {detailTab === "Repositories" &&
              !demo &&
              selected.repositories.length > 0 && (
                <GitHubSummary projectId={selected.id} api={api} />
              )}
            {detailTab === "Tracking" && (
              <ProjectFeatures
                sourceChoice={source}
                setSourceChoice={chooseSource}
                key={selected.id}
                project={selected}
                definitions={actual.propertyDefinitions ?? []}
                readOnly={readOnly || !!selected.trashedAt}
                api={api}
                reload={reload}
              />
            )}
            {detailTab === "Resources" && (
              <ResourcesPane
                key={selected.id}
                resources={selected.resources}
                busy={busy}
                onPin={
                  (demo || !readOnly) && !selected.trashedAt
                    ? (resource) => {
                        if (demo)
                          setExampleProjects((projects) =>
                            projects.map((p) =>
                              p.id === selected.id
                                ? {
                                    ...p,
                                    resources: p.resources.map((r) =>
                                      r.id === resource.id
                                        ? { ...r, pinned: !r.pinned }
                                        : r,
                                    ),
                                  }
                                : p,
                            ),
                          );
                        else
                          void edit(
                            `projects/${selected.id}/resources/${resource.id}`,
                            {
                              version: selected.version,
                              pinned: !resource.pinned,
                            },
                          );
                      }
                    : undefined
                }
                onOrder={
                  (demo || !readOnly) && !selected.trashedAt
                    ? (ids) => {
                        if (demo)
                          setExampleProjects((projects) =>
                            projects.map((p) =>
                              p.id === selected.id
                                ? {
                                    ...p,
                                    resources: ids.map((id) =>
                                      p.resources.find((r) => r.id === id)!,
                                    ),
                                  }
                                : p,
                            ),
                          );
                        else
                          void edit(`projects/${selected.id}/resources`, {
                            version: selected.version,
                            ids,
                          });
                      }
                    : undefined
                }
                readOnly={readOnly || !!selected.trashedAt}
                onAdd={() => openModal("resource")}
                onEdit={(resource) => openModal("resource", resource)}
              />
            )}
            {detailTab === "Repositories" && (
              <section className="detail-section">
                <div className="section-heading">
                  <h3>
                    Repositories <span>{selected.repositories.length}</span>
                  </h3>
                  {!readOnly && !selected.trashedAt && (
                    <button
                      aria-label="Attach repository"
                      title="Attach repository"
                      className="icon-button icon-action"
                      onPointerEnter={() => repoList.load()}
                      onFocus={() => repoList.load()}
                      onClick={() => void loadRepos()}
                    >
                      <Plus size={18} />
                    </button>
                  )}
                </div>
                {selected.repositories.map((repo) => (
                  <div className="repository-card" key={repo.id}>
                    <div className="repo-top">
                      <Github size={17} />
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {repo.fullName}
                      </a>
                      <ArrowUpRight size={13} />
                    </div>
                    <div className="repo-stats">
                      <span>
                        {repo.observation.open === null
                          ? "Issues unavailable"
                          : `${repo.observation.open} open / ${repo.observation.open + (repo.observation.closed ?? 0)} total`}
                      </span>
                      <span>
                        {repo.observation.archived === null
                          ? "Archive unknown"
                          : repo.observation.archived
                            ? "Archived"
                            : "Not archived"}
                      </span>
                    </div>
                    <div className="repo-freshness">
                      <span
                        className={"fetch-dot " + repo.observation.status}
                      />
                      {repo.observation.status === "never"
                        ? "Never fetched"
                        : repo.observation.status === "failed"
                          ? "Refresh failed"
                          : repo.observation.status === "refreshing"
                            ? "Refreshing…"
                            : `Observed ${dateLabel(repo.observation.observedAt)}`}
                      {repo.observation.observedAt &&
                        Date.now() - Date.parse(repo.observation.observedAt) >
                          900000 && <span> · Stale</span>}
                    </div>
                    {repo.observation.error && (
                      <p className="repo-error">{repo.observation.error}</p>
                    )}
                    {repo.observation.lastCommit && (
                      <p className="commit-source">
                        Last human commit:{" "}
                        {repo.observation.commitUrl ? (
                          <a
                            href={repo.observation.commitUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {repo.observation.commitSha?.slice(0, 7)}{" "}
                            <ArrowUpRight size={11} />
                          </a>
                        ) : (
                          repo.observation.commitSha?.slice(0, 7)
                        )}{" "}
                        ·{" "}
                        {new Date(repo.observation.lastCommit).toLocaleString()}
                      </p>
                    )}
                    {repo.observation.partial && (
                      <small className="muted">
                        Partial activity: branch or history scan was incomplete.
                      </small>
                    )}
                    {repo.observation.uncertainAttribution && (
                      <small className="muted">
                        Some commits have uncertain human attribution.
                      </small>
                    )}
                    {repo.observation.languages.some(
                      (l) => !selected.languages.includes(l),
                    ) && (
                      <div className="suggestions">
                        <small>GitHub language suggestions</small>
                        {repo.observation.languages
                          .filter((l) => !selected.languages.includes(l))
                          .map((l) => (
                            <button
                              key={l}
                              className="tag suggestion"
                              disabled={readOnly || busy}
                              onClick={() =>
                                void edit(
                                  "projects/" + selected.id,
                                  {
                                    version: selected.version,
                                    languages: [...selected.languages, l],
                                  },
                                  "PATCH",
                                  "Language accepted.",
                                )
                              }
                            >
                              <Plus size={11} />
                              {l}
                            </button>
                          ))}
                      </div>
                    )}
                    {detailTab === "Repositories" && (
                      <form
                        className="repository-scope-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          void edit(
                            `projects/${selected.id}/repositories/${repo.id}`,
                            {
                              version: selected.version,
                              scope: {
                                path: String(f.get("scopePath") ?? "").trim(),
                                sharedPaths: String(f.get("sharedPaths") ?? "")
                                  .split(",")
                                  .map((v) => v.trim())
                                  .filter(Boolean),
                                allowOverlap: f.get("allowOverlap") === "on",
                              },
                            },
                            "PATCH",
                            "Repository scope saved. Activity will refresh.",
                          );
                        }}
                      >
                        <h4>Activity scope</h4>
                        <label>
                          Repository-relative folder
                          <input
                            name="scopePath"
                            defaultValue={repo.scope?.path ?? ""}
                            placeholder="apps/web (empty means whole repository)"
                          />
                        </label>
                        <label>
                          Shared paths (comma separated)
                          <input
                            name="sharedPaths"
                            defaultValue={
                              repo.scope?.sharedPaths.join(", ") ?? ""
                            }
                          />
                        </label>
                        <label className="filter-toggle">
                          <input
                            type="checkbox"
                            name="allowOverlap"
                            defaultChecked={repo.scope?.allowOverlap ?? false}
                          />
                          Explicitly allow overlapping project scopes
                        </label>
                        <p className="muted">
                          Issue counts remain repository-wide. Scoped commit
                          activity includes the selected folder and shared
                          paths.
                        </p>
                        <button
                          className="button secondary"
                          disabled={busy || readOnly}
                        >
                          Save scope
                        </button>
                      </form>
                    )}
                    {detailTab === "Repositories" && (
                      <button
                        className="text-button danger-text"
                        disabled={busy || readOnly}
                        onClick={() =>
                          void edit(
                            `projects/${selected.id}/repositories/${repo.id}`,
                            { version: selected.version },
                            "DELETE",
                            "Repository detached.",
                          )
                        }
                      >
                        Detach repository
                      </button>
                    )}
                  </div>
                ))}
                {!selected.repositories.length && (
                  <p className="section-empty">
                    {readOnly
                      ? "No repositories"
                      : "Attach a repository to observe commits and issue counts."}
                  </p>
                )}
                {selected.repositories.length > 0 && (
                  <button
                    aria-label="Refresh GitHub"
                    title="Refresh GitHub"
                    className="button secondary icon-action"
                    disabled={busy || demo || !!selected.trashedAt}
                    onClick={() =>
                      void run(
                        () =>
                          api("projects/" + selected.id + "/refresh", "POST"),
                        "GitHub refresh completed.",
                      )
                    }
                  >
                    <RefreshCw size={18} className={busy ? "spin" : ""} />
                  </button>
                )}
              </section>
            )}
            {detailTab === "Environments" && (
              <section className="detail-section">
                <div className="section-heading">
                  <h3>Working copies</h3>
                  {!readOnly && !selected.trashedAt && (
                    <button
                      aria-label="Add path"
                      title="Add path"
                      className="icon-button icon-action"
                      onClick={() => openModal("copy")}
                    >
                      <Plus size={18} />
                    </button>
                  )}
                </div>
                <div className="checkout-grid">
                  {[...selected.workingCopies]
                    .sort((a, b) => a.locationId.localeCompare(b.locationId))
                    .map((w) => {
                      const l = actual.locations.find(
                        (l) => l.id === w.locationId,
                      );
                      const repo = selected.repositories.find(
                        (r) => r.id === w.repositoryId,
                      );
                      const latestSession = selected.sessions
                        .filter((session) => session.workingCopyId === w.id)
                        .sort((a, b) =>
                          (b.lastUsedAt ?? b.createdAt).localeCompare(
                            a.lastUsedAt ?? a.createdAt,
                          ),
                        )[0];
                      const Device =
                        l?.type.toLowerCase() === "laptop"
                          ? Laptop
                          : l?.type.toLowerCase() === "remote"
                            ? Server
                            : Monitor;
                      return (
                        <article className="checkout-row" key={w.id}>
                          <header>
                            <span className="checkout-device">
                              <Device size={21} aria-hidden="true" />
                            </span>
                            <div className="checkout-identity">
                              <strong>
                                {l?.name ?? "Unknown environment"}
                              </strong>
                              {(l?.hostname || l?.os) && (
                                <p className="checkout-host">
                                  {[l.hostname, l.os]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              )}
                            </div>
                            {w.kind === "worktree" && (
                              <span className="tag">Worktree</span>
                            )}
                            {!readOnly && !selected.trashedAt && (
                              <button
                                className="icon-button"
                                aria-label="Edit path"
                                title="Edit working copy"
                                onClick={() => openModal("copy", w)}
                              >
                                <Pencil size={15} />
                              </button>
                            )}
                          </header>
                          <div className="checkout-files">
                            <button
                              className="checkout-path"
                              title="Copy path"
                              aria-label={`Copy ${w.path} on ${l?.name ?? w.locationId}`}
                              onClick={() => void copy(w.path)}
                            >
                              <code>{w.path}</code>
                              <Copy size={14} />
                            </button>
                            {(repo || w.branch) && (
                              <div className="checkout-source">
                                {repo && (
                                  <span>
                                    <Github size={14} />
                                    {repo.fullName}
                                  </span>
                                )}
                                {w.branch && (
                                  <span aria-label={`Branch: ${w.branch}`}>
                                    <GitBranch size={14} />
                                    {w.branch}
                                  </span>
                                )}
                              </div>
                            )}
                            {!readOnly && !selected.trashedAt && l && (
                              <T3Launch
                                key={JSON.stringify([layoutKey, l.id, w.path])}
                                environment={l}
                                projectId={selected.id}
                                copyId={w.id}
                                scope={layoutKey}
                                path={w.path}
                                settings={() => {
                                  navigate("settings");
                                  chooseEnvironment(l.id);
                                }}
                              />
                            )}
                          </div>
                          {latestSession && (
                            <div className="checkout-session">
                              <span>Latest session</span>
                              <strong>
                                {latestSession.title || latestSession.reference}
                              </strong>
                            </div>
                          )}
                        </article>
                      );
                    })}
                </div>
                {!selected.workingCopies.length && (
                  <p className="section-empty">
                    {readOnly
                      ? "No working copies"
                      : "Add a working copy or worktree."}
                  </p>
                )}
              </section>
            )}
            {detailTab === "Sessions" && (
              <section className="detail-section">
                <div className="section-heading">
                  <h3>Sessions</h3>
                  {!readOnly && !selected.trashedAt && (
                    <button
                      aria-label="Add session"
                      title="Add session"
                      className="icon-button icon-action"
                      onClick={() => openModal("session")}
                    >
                      <Plus size={18} />
                    </button>
                  )}
                </div>
                <CompanionPanel
                  key={"companion:" + selected.id}
                  project={selected}
                  locations={actual.locations}
                  readOnly={readOnly || !!selected.trashedAt}
                  api={api}
                  reload={reload}
                  onCopy={copy}
                  onEdit={(session) => openModal("session", session)}
                  formatDate={dateLabel}
                />
                {!readOnly &&
                  !selected.trashedAt &&
                  selected.workingCopies.length > 0 && (
                    <details className="session-cli-guide">
                      <summary>Import with the CLI</summary>
                      <SessionImportGuide
                        key={"import-guide:" + selected.id}
                        project={selected}
                        locations={actual.locations}
                        onCopy={copy}
                      />
                    </details>
                  )}
              </section>
            )}
            <section className="detail-section detail-footer">
              <span>
                Version {selected.version} · Updated{" "}
                {dateLabel(selected.updatedAt)}
              </span>
              {!readOnly &&
                (selected.trashedAt ? (
                  <div>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void edit(
                          "projects/" + selected.id + "/restore",
                          { version: selected.version },
                          "POST",
                          "Project restored.",
                        )
                      }
                    >
                      Restore project
                    </button>
                    <button
                      className="text-button danger-text"
                      onClick={() => openModal("purge")}
                    >
                      Purge permanently
                    </button>
                  </div>
                ) : (
                  <button
                    className="icon-button danger-text"
                    aria-label="Move to Trash"
                    title="Move to Trash"
                    disabled={busy || readOnly}
                    onClick={() =>
                      void edit(
                        "projects/" + selected.id,
                        { version: selected.version },
                        "DELETE",
                        "Project moved to Trash.",
                      )
                    }
                  >
                    <Trash2 size={18} />
                  </button>
                ))}
            </section>
          </div>
        </aside>
      )}
      {notice && (
        <div
          className={"toast " + (notice.error ? "error" : "")}
          role={notice.error ? "alert" : "status"}
        >
          <span>
            {notice.error ? <ShieldCheck size={17} /> : <Check size={17} />}
          </span>
          <p>{notice.text}</p>
          {notice.undo && (
            <button
              className="button secondary"
              aria-label="Undo lifecycle change"
              disabled={busy || readOnly}
              onClick={() => notice.undo && void saveMove(notice.undo)}
            >
              Undo
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {searchOpen && (
        <ProjectSearch
          projects={actual.projects}
          activityDays={actual.settings.activityDays}
          initialQuery={
            mode === "projects" || mode === "trash" ? view.search : ""
          }
          fuzzy={!!view.fuzzy}
          trash={mode === "trash"}
          onDismiss={() => setSearchOpen(false)}
          onOpen={(id) => {
            setMobileNav(false);
            openProject(id);
            requestAnimationFrame(() =>
              detailPanelRef.current
                ?.querySelector<HTMLButtonElement>(
                  '[aria-label="Close details"]',
                )
                ?.focus({ preventScroll: true }),
            );
          }}
          onFilter={
            mode === "projects" || mode === "trash"
              ? (search) => {
                  setSelectedId(null);
                  setView((v) => ({ ...v, search }));
                }
              : undefined
          }
        />
      )}
      {modal && (
        <PortfolioDialog
          key={modal.kind}
          modal={modal}
          selected={selected}
          data={actual}
          view={view}
          busy={busy}
          repoList={repoList}
          close={closeModal}
          onRegisterScoped={() => {
            setSelectedId(null);
            setModal({ kind: "register" });
          }}
          onFilters={(filters) => {
            setView((v) => ({ ...v, filters }));
            setModal(null);
          }}
          onSave={async (input) => {
            const kind = modal.kind;
            let ok = false;
            if (kind === "import") {
              setBusy(true);
              try {
                const result = await api("register/bulk", "POST", {
                  repositories: input.repositories,
                });
                await reload();
                tell(
                  `${result.imported.length} ${result.imported.length === 1 ? "project" : "projects"} imported.${result.skipped.length ? ` ${result.skipped.length} already registered and skipped.` : ""}${result.imported.length ? " GitHub activity is syncing." : ""}`,
                );
                setSelectedId(null);
                setLifecycle(null);
                setView({
                  ...ordinary.current,
                  search: "",
                  filters: [],
                  scopeLifecycle: null,
                });
                ok = true;
              } finally {
                setBusy(false);
              }
            }
            if (kind === "new") {
              let created: Project | undefined;
              ok = !!(await run(async () => {
                created = await api("projects", "POST", input, {
                  "Idempotency-Key": String(input.retryKey),
                });
              }, "Project created."));
              if (created) openProject(created.id);
            }
            if (kind === "location") {
              const item = modal.item as Location | undefined;
              ok = !!(await edit(
                "development-locations" + (item ? "/" + item.id : ""),
                { ...input, ...(item ? { version: item.version } : {}) },
                item ? "PATCH" : "POST",
                "Environment saved.",
              ));
            }
            if (kind === "resource" || kind === "copy" || kind === "session") {
              if (!selected) return;
              const field = {
                resource: "resources",
                copy: "working-copies",
                session: "sessions",
              }[kind];
              const item = modal.item as { id: string } | undefined;
              ok = !!(await edit(
                `projects/${selected.id}/${field}${item ? "/" + item.id : ""}`,
                { ...input, version: selected.version },
                item ? "PATCH" : "POST",
                "Reference saved.",
              ));
            }
            if (kind === "view") {
              const item = modal.item as SavedView | undefined;
              ok = !!(await edit(
                "views" + (item ? "/" + item.id : ""),
                {
                  ...view,
                  ...input,
                  ...(item ? { version: item.version } : {}),
                  scopeLifecycle: lifecycle ?? view.scopeLifecycle,
                  filters: view.filters,
                },
                item ? "PATCH" : "POST",
                "View saved.",
              ));
            }
            if (kind === "token") {
              ok = !!(await run(async () => {
                const r = await api("tokens", "POST", input);
                setNewToken(r.token);
              }, "Client token created."));
            }
            if (kind === "purge" && selected) {
              ok = !!(await edit(
                "projects/" + selected.id + "/purge",
                { version: selected.version, confirm: input.confirm },
                "DELETE",
                "Project permanently purged.",
              ));
              if (ok) setSelectedId(null);
            }
            if (kind === "github")
              ok = !!(await edit(
                "github/setup",
                input,
                "POST",
                "GitHub App configured. Sign in with GitHub to authorize access.",
              ));
            if (kind === "register") {
              const repo = String(input.repository);
              const existing = actual.projects.find((p) =>
                p.repositories.some(
                  (r) => r.fullName.toLowerCase() === repo.toLowerCase(),
                ),
              );
              if (existing && !input.scope) {
                setSelectedId(existing.id);
                tell(
                  `Repository already belongs to ${existing.name}${existing.trashedAt ? " in Trash" : ""}.`,
                  true,
                );
                setModal(null);
                return;
              }
              let registered: Project | undefined;
              ok = !!(await run(
                async () => {
                  if (selected) {
                    await api(`projects/${selected.id}/repositories`, "POST", {
                      version: selected.version,
                      repository: repo,
                      ...(input.scope ? { scope: input.scope } : {}),
                    });
                  } else {
                    registered = await api(
                      "register",
                      "POST",
                      {
                        repository: repo,
                        name: input.name,
                        retryKey: input.retryKey,
                        appearance: input.appearance,
                        ...(input.scope ? { scope: input.scope } : {}),
                      },
                      { "Idempotency-Key": String(input.retryKey) },
                    );
                  }
                },
                selected ? "Repository attached." : "Repository registered.",
              ));
              if (registered) openProject(registered.id);
            }
            if (ok) setModal(null);
          }}
          onDelete={async () => {
            const item = modal.item as { id: string; version?: number };
            if (!item) return;
            const path =
              modal.kind === "location"
                ? "development-locations/" + item.id
                : `projects/${selected!.id}/${({ resource: "resources", copy: "working-copies", session: "sessions" } as Record<string, string>)[modal.kind]}/${item.id}`;
            const ok = await edit(
              path,
              {
                version:
                  modal.kind === "location" ? item.version : selected!.version,
              },
              "DELETE",
              "Reference removed.",
            );
            if (ok) setModal(null);
          }}
        />
      )}
    </div>
  );
}
function ProjectGroup({
  label,
  span,
  count,
  children,
}: {
  label: ReactNode;
  span: number;
  count: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  if (!label) return <>{children}</>;
  return (
    <>
      <tr className="group-row">
        <td colSpan={span}>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {label}
            <span className="group-count">{count}</span>
            <span className="group-rule" />
          </button>
        </td>
      </tr>
      {open && children}
    </>
  );
}
function IssueSummary({ p, days }: { p: Project; days: number }) {
  if (!p.repositories.length) return null;
  const d = derived(p, days);
  const note =
    d.issues.open === null
      ? "Issue observations unavailable."
      : d.issues.partial
        ? "Partial subtotal. Missing: " + d.issues.missing.join(", ")
        : d.issues.total === 0
          ? "No issues"
          : null;
  return (
    <section className="detail-section">
      <div className="section-heading">
        <h3>GitHub issue summary</h3>
        <Github size={16} />
      </div>
      {d.issues.open !== null && (d.issues.total !== 0 || d.issues.partial) && (
        <div className="issue-metrics">
          <div>
            <strong>{d.issues.open ?? "—"}</strong>
            <span>Open</span>
          </div>
          <div>
            <strong>{d.issues.closed ?? "—"}</strong>
            <span>Closed</span>
          </div>
          <div>
            <strong>{d.issues.total ?? "—"}</strong>
            <span>Total</span>
          </div>
          <div>
            <strong>
              {d.issues.ratio === null
                ? "—"
                : (d.issues.ratio * 100).toFixed(1) + "%"}
            </strong>
            <span>Open issue ratio</span>
          </div>
        </div>
      )}
      {note && <p className="muted">{note}</p>}
      <div className="issue-links">
        {p.repositories.map((r) => (
          <a
            key={r.id}
            href={r.url + "/issues"}
            target="_blank"
            rel="noopener noreferrer"
          >
            Issues on {r.fullName}
            <ArrowUpRight size={12} />
          </a>
        ))}
      </div>
    </section>
  );
}
