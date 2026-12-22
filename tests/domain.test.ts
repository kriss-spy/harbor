import { test } from "node:test";
import assert from "node:assert/strict";
import {
  derived,
  makeProject,
  projectInput,
  emptyObservation,
  matches,
  queryProjects,
  leaveSavedView,
  freshRegistry,
  portableExport,
  groupProjects,
  viewInput,
  columnKeys,
  states,
} from "../lib/domain";
const now = Date.parse("2026-10-07T12:00:00Z");
function repo(days: number | null, extra = {}) {
  return {
    id: crypto.randomUUID(),
    githubId: 1,
    fullName: "owner/repo",
    url: "https://github.com/owner/repo",
    role: "",
    observation: {
      ...emptyObservation(),
      status: "ok" as const,
      archived: false,
      lastCommit:
        days === null ? null : new Date(now - days * 86400000).toISOString(),
      ...extra,
    },
  };
}
function project() {
  return makeProject(
    projectInput.parse({ name: "Harbor", manualIntent: null }),
  );
}
test("AC-01: name-only capture sets persistent Inbox intent", () => {
  const p = makeProject(projectInput.parse({ name: "Idea" }));
  assert.equal(p.manualIntent, "Inbox");
  assert.equal(derived(p).displayed, "Inbox");
});
test("AC-12: threshold boundary is inclusive; usage and updatedAt do not advance activity", () => {
  const p = project();
  p.repositories = [repo(7)];
  assert.equal(derived(p, 7, now).computed, "Active");
  assert.equal(derived(p, 7, now + 1).computed, "Paused");
  p.updatedAt = new Date(now + 10000).toISOString();
  assert.equal(derived(p, 7, now + 1).computed, "Paused");
});
test("AC-15: manual intent always wins while computed lifecycle stays observable", () => {
  const p = project();
  p.repositories = [repo(0)];
  for (const intent of states) {
    p.manualIntent = intent;
    const d = derived(p, 7, now);
    assert.equal(d.displayed, intent);
    assert.equal(d.computed, "Active");
  }
  p.manualIntent = null;
  assert.equal(derived(p, 7, now).displayed, "Active");
});
test("Every manual status supports projects without repositories and controls lifecycle groups and filters", () => {
  const projects = states.map((manualIntent) => {
    const p = makeProject(
      projectInput.parse({ name: `Unity ${manualIntent}`, manualIntent }),
    );
    const d = derived(p, 7, now);
    assert.equal(d.displayed, manualIntent);
    assert.equal(d.computed, "Inbox");
    assert.equal(d.lastWorked, null);
    assert.match(d.reason, new RegExp(`Manual ${manualIntent}`));
    assert.equal(
      matches(
        p,
        { field: "lifecycle", operator: "equals", value: manualIntent },
        [],
        7,
      ),
      true,
    );
    assert.equal(
      matches(
        p,
        {
          field: "lifecycle",
          operator: "equals",
          value: manualIntent === "Active" ? "Paused" : "Active",
        },
        [],
        7,
      ),
      false,
    );
    return p;
  });
  assert.deepEqual(
    groupProjects(projects, { group: true }, [], 7, now).map((g) => g.label),
    [...states],
  );
  assert.equal(
    projectInput.safeParse({ name: "Unity", manualIntent: "Invalid" }).success,
    false,
  );
  const p = projects[1];
  p.manualIntent = null;
  assert.equal(derived(p, 7, now).displayed, "Inbox");
  assert.equal(derived(p, 7, now).lastWorked, null);
});
test("AC-16/17: confirmed automatic archive requires all repositories and at least one", () => {
  const p = project();
  assert.equal(derived(p, 7, now).computed, "Inbox");
  p.repositories = [repo(null, { archived: true })];
  assert.equal(derived(p, 7, now).computed, "Archived");
  p.repositories.push(repo(null, { archived: null }));
  assert.equal(derived(p, 7, now).computed, "Inbox");
  p.repositories[1].observation.archived = false;
  assert.equal(derived(p, 7, now).computed, "Inbox");
});
test("AC-03/04/20: aggregate issues, zero denominator, unknown and partial subtotals", () => {
  const p = project();
  p.repositories = [repo(0, { open: 8, closed: 23 })];
  assert.equal(derived(p).issues.total, 31);
  assert.ok(Math.abs(derived(p).issues.ratio! - 0.2580645) < 0.0001);
  p.repositories.push(repo(0, { open: 2, closed: 7 }));
  assert.deepEqual(
    { ...derived(p).issues, missing: [] },
    {
      open: 10,
      closed: 30,
      total: 40,
      ratio: 0.25,
      partial: false,
      missing: [],
    },
  );
  p.repositories[1].observation.open = null;
  assert.equal(derived(p).issues.partial, true);
  assert.equal(derived(p).issues.open, 8);
  p.repositories = [repo(0, { open: 0, closed: 0 })];
  assert.equal(derived(p).issues.total, 0);
  assert.equal(derived(p).issues.ratio, null);
  p.repositories = [repo(null)];
  assert.equal(derived(p).issues.open, null);
});
test("AC-11: retained commit drives lifecycle after failed refresh", () => {
  const p = project();
  p.repositories = [repo(8, { status: "failed", error: "rate limit" })];
  assert.equal(derived(p, 7, now).computed, "Paused");
  assert.equal(derived(p, 7, now).partialActivity, true);
});
test("AC-05/21/22: AND filters, canonical aliases, accepted languages, stable location IDs", () => {
  const r = freshRegistry(),
    p = project();
  p.languages = ["Rust", "Markdown"];
  p.databases = ["PostgreSQL"];
  r.locations = [
    {
      id: "dev",
      version: 1,
      name: "Devbox",
      type: "Remote",
      hostname: "",
      os: "Linux",
      connection: "",
    },
  ];
  p.workingCopies = [
    {
      id: "wc",
      locationId: "dev",
      path: "/srv/project",
      repositoryId: null,
      branch: "",
      kind: "copy",
      parentId: null,
      createdAt: new Date().toISOString(),
    },
  ];
  p.repositories = [repo(0, { languages: ["TypeScript"] })];
  r.projects = [p];
  const filters = [
    { field: "languages", operator: "contains" as const, value: "Rust" },
    { field: "databases", operator: "contains" as const, value: "Postgres" },
    { field: "location", operator: "contains" as const, value: "Devbox" },
  ];
  assert.equal(queryProjects(r, { filters }).length, 1);
  assert.equal(
    matches(
      p,
      { field: "languages", operator: "contains", value: "TypeScript" },
      r.locations,
      7,
    ),
    false,
  );
  assert.equal(
    matches(
      p,
      { field: "workingCopy", operator: "present", value: "dev" },
      r.locations,
      7,
    ),
    true,
  );
  r.locations[0].name = "WSL";
  assert.equal(
    matches(
      p,
      { field: "workingCopy", operator: "present", value: "dev" },
      r.locations,
      7,
    ),
    true,
  );
});
test("Missing numeric/date values only match explicit unknown operators", () => {
  const p = project();
  assert.equal(
    matches(p, { field: "open", operator: "gte", value: "0" }, [], 7),
    false,
  );
  assert.equal(
    matches(p, { field: "open", operator: "empty", value: "" }, [], 7),
    true,
  );
  assert.equal(
    matches(
      p,
      { field: "lastWorked", operator: "after", value: "2020-01-01" },
      [],
      7,
    ),
    false,
  );
});
test("AC-25/28: Trash excluded by default; portable export excludes credentials", () => {
  const r = freshRegistry(),
    p = project();
  p.trashedAt = new Date().toISOString();
  r.projects = [p];
  r.tokens = [
    {
      id: "t",
      hash: "private",
      name: "agent",
      scope: "write",
      createdAt: "now",
      revokedAt: null,
    },
  ];
  r.github = "encrypted-secret";
  r.idempotency.key = { input: "private", projectId: p.id, createdAt: "now" };
  assert.equal(queryProjects(r, {}).length, 0);
  assert.equal(queryProjects(r, {}, true).length, 1);
  const exported = portableExport(r);
  assert.equal(exported.projects.length, 1);
  assert.equal("tokens" in exported, false);
  assert.equal("github" in exported, false);
  assert.equal("idempotency" in exported, false);
});
test("AC-30: 100 populated records filter in under 500ms", () => {
  const r = freshRegistry();
  r.projects = Array.from({ length: 100 }, (_, i) => {
    const p = project();
    p.name = "Project " + i;
    p.languages = i % 2 ? ["Rust"] : ["TypeScript"];
    p.repositories = [repo(i)];
    return p;
  });
  const start = performance.now();
  const result = queryProjects(r, {
    filters: [{ field: "languages", operator: "contains", value: "Rust" }],
    sort: "lastWorked",
  });
  assert.equal(result.length, 50);
  assert.ok(performance.now() - start < 500);
});

test("Grouping preserves legacy lifecycle views and the supplied row order", () => {
  const first = project(),
    second = project(),
    inbox = project();
  first.repositories = [repo(1)];
  second.repositories = [repo(2)];
  inbox.manualIntent = "Inbox";
  const rows = [second, first, inbox];
  const groups = groupProjects(rows, { group: true }, [], 7, now);
  assert.deepEqual(
    groups.map((group) => group.label),
    ["Inbox", "Active"],
  );
  assert.deepEqual(
    groups[1].projects.map((p) => p.id),
    [second.id, first.id],
  );
  assert.deepEqual(
    groupProjects(rows, { group: false, groupBy: "labels" }, [])[0].projects,
    rows,
  );
  assert.deepEqual(
    groupProjects([], { group: true, groupBy: "projectType" }, []),
    [],
  );
});
test("Classification grouping deduplicates each project's values and retains unclassified projects", () => {
  const atlas = project(),
    website = project(),
    empty = project();
  atlas.labels = ["personal", "Personal", "experiment"];
  website.labels = ["personal"];
  atlas.projectType = "Web app";
  website.projectType = "Website";
  const rows = [atlas, website, empty];
  const labels = groupProjects(rows, { group: true, groupBy: "labels" }, []);
  assert.deepEqual(
    labels.map((group) => group.label),
    ["experiment", "personal", "Not specified"],
  );
  assert.deepEqual(
    labels[1].projects.map((p) => p.id),
    [atlas.id, website.id],
  );
  assert.equal(labels[0].projects[0].id, atlas.id);
  assert.equal(labels[2].projects[0].id, empty.id);
  assert.deepEqual(
    groupProjects(rows, { group: true, groupBy: "projectType" }, []).map(
      (group) => group.label,
    ),
    ["Web app", "Website", "Not specified"],
  );
  for (const groupBy of ["languages", "databases", "platforms"] as const) {
    atlas[groupBy] = ["A", "B", "A"];
    website[groupBy] = ["A"];
    assert.deepEqual(
      groupProjects(rows, { group: true, groupBy }, []).map((group) => [
        group.label,
        group.projects.length,
      ]),
      [
        ["A", 2],
        ["B", 1],
        ["Not specified", 1],
      ],
    );
  }
});
test("Location grouping uses location IDs, deduplicates worktrees, and tracks renames", () => {
  const p = project(),
    absent = project();
  const r = freshRegistry();
  r.locations = [
    {
      id: "desktop",
      version: 1,
      name: "Desktop",
      type: "",
      hostname: "",
      os: "",
      connection: "",
    },
    {
      id: "wsl",
      version: 1,
      name: "WSL",
      type: "",
      hostname: "",
      os: "",
      connection: "",
    },
  ];
  p.workingCopies = ["desktop", "desktop", "wsl"].map((locationId, i) => ({
    id: String(i),
    locationId,
    path: "/project/" + i,
    kind: "copy",
    branch: "",
    repositoryId: null,
    parentId: null,
    createdAt: "",
  }));
  const groups = groupProjects(
    [p, absent],
    { group: true, groupBy: "locations" },
    r.locations,
  );
  assert.deepEqual(
    groups.map((group) => [group.key, group.projects.length]),
    [
      ["location:desktop", 1],
      ["location:wsl", 1],
      ["missing", 1],
    ],
  );
  r.locations[0].name = "Laptop";
  assert.equal(
    groupProjects([p], { group: true, groupBy: "locations" }, r.locations)[0]
      .label,
    "Laptop",
  );
});
test("Numeric/date grouping distinguishes unknown, zero, partial totals and displayed ratios", () => {
  const unknown = project(),
    zero = project(),
    active = project(),
    partial = project(),
    sameDate = project();
  zero.repositories = [repo(0, { open: 0, closed: 0 })];
  active.repositories = [repo(1, { open: 10, closed: 30 })];
  partial.repositories = [repo(1, { open: 10, closed: 30 }), repo(null)];
  sameDate.repositories = [
    repo(1, {
      open: 1001,
      closed: 3001,
      lastCommit: new Date(now - 86400000 + 3600000).toISOString(),
    }),
  ];
  const rows = [unknown, zero, active, partial, sameDate];
  assert.deepEqual(
    groupProjects(rows, { group: true, groupBy: "issues" }, []).map(
      (group) => group.label,
    ),
    ["0", "10", "10 (partial)", "1001", "Unknown"],
  );
  const ratios = groupProjects(rows, { group: true, groupBy: "ratio" }, []);
  assert.deepEqual(
    ratios.map((group) => group.label),
    ["25.0%", "25.0% (partial)", "No issues", "Unknown"],
  );
  assert.deepEqual(
    ratios[0].projects.map((p) => p.id),
    [active.id, sameDate.id],
  );
  const dates = groupProjects(
    rows,
    { group: true, groupBy: "lastWorked" },
    [],
    7,
    now,
  );
  assert.deepEqual(
    dates.map((group) => [group.label, group.projects.length]),
    [
      ["2026-10-07", 1],
      ["2026-10-06", 3],
      ["Unknown activity", 1],
    ],
  );
  assert.equal(
    groupProjects(rows, { group: true, groupBy: "resources" }, [])[0].label,
    "0",
  );
});
test("Saved view schema accepts each grouping field and preserves visible column order", () => {
  for (const groupBy of columnKeys) {
    const view = viewInput.parse({
      name: "Ordered",
      groupBy,
      columns: ["labels", "projectType", "languages"],
    });
    assert.equal(view.groupBy, groupBy);
    assert.deepEqual(view.columns, ["labels", "projectType", "languages"]);
  }
  assert.equal(
    viewInput.parse({ name: "Legacy", group: true }).groupBy,
    "lifecycle",
  );
  assert.equal(
    viewInput.parse({ name: "Flat legacy", group: false }).group,
    false,
  );
  assert.equal(
    viewInput.safeParse({ name: "Invalid", groupBy: "invented" }).success,
    false,
  );
});

test("leaving a saved view clears its query and identity but keeps the layout", () => {
  const saved = {
    ...viewInput.parse({
      name: "Personal",
      search: "Harbor",
      scopeLifecycle: "Finished",
      filters: [{ field: "labels", operator: "contains", value: "personal" }],
      columns: ["labels"],
    }),
    id: "personal",
    version: 1,
  };
  const next = leaveSavedView(saved);
  assert.equal(next.search, "");
  assert.deepEqual(next.filters, []);
  assert.equal(next.scopeLifecycle, null);
  assert.deepEqual(next.columns, ["labels"]);
  assert.equal("id" in next, false);
  assert.equal(saved.filters.length, 1);
  const manual = { ...next, search: "manual" };
  assert.equal(leaveSavedView(manual), manual);
});
