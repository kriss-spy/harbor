import { searchMatches, type Project } from "./domain";

export function searchProjects(
  projects: Project[],
  query: string,
  fuzzy: boolean,
  trash: boolean,
) {
  const needle = query.trim().toLowerCase();
  const matches = projects.filter(
    (p) => !!p.trashedAt === trash && searchMatches(p, needle, fuzzy),
  );
  function rank(project: Project) {
    const name = project.name.toLowerCase();
    if (name === needle) return 0;
    if (name.startsWith(needle)) return 1;
    if (name.includes(needle)) return 2;
    return 3;
  }
  return matches.sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}
