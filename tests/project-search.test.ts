import test from "node:test";
import assert from "node:assert/strict";
import { searchProjects } from "../lib/project-search";
import { sampleProjects } from "../lib/sample";

const projects = ["Tide charts", "High tide", "Dock", "Tide"].map((name) => ({
  ...sampleProjects[0],
  id: name,
  name,
  description: "Tide",
  trashedAt: null,
}));
test("project search ranks exact, prefix and other names ahead of metadata", () => {
  const original = projects.map((p) => p.name);
  assert.deepEqual(
    searchProjects(projects, " TIDE ", false, false).map((p) => p.name),
    ["Tide", "Tide charts", "High tide", "Dock"],
  );
  assert.deepEqual(
    projects.map((p) => p.name),
    original,
  );
});

test("project search respects fuzzy matching and isolates Trash", () => {
  const deleted = { ...projects[0], trashedAt: new Date().toISOString() };
  const data = [...projects.slice(1), deleted];
  assert.deepEqual(searchProjects(data, "hgte", false, false), []);
  assert.deepEqual(searchProjects(data, "hgte", true, false), [projects[1]]);
  assert.deepEqual(searchProjects(data, "", false, true), [deleted]);
  assert.equal(searchProjects(data, "", false, false).length, 3);
});
