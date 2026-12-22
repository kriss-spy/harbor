export const projectColors = [
  "violet",
  "green",
  "blue",
  "amber",
  "rose",
  "red",
  "orange",
  "yellow",
  "lime",
  "teal",
  "cyan",
  "sky",
  "indigo",
  "purple",
  "pink",
  "slate",
] as const;
export type ProjectColor = (typeof projectColors)[number];
export type Appearance = { icon: string; color: ProjectColor };
// Keep the original five indexes stable for records without saved appearance.
export function legacyAppearance(name: string): Appearance {
  return { icon: "tabler:folder", color: projectColors[name.length % 5] };
}
export function appearanceOf(project: {
  name: string;
  appearance?: Appearance;
}): Appearance {
  return project.appearance ?? legacyAppearance(project.name);
}
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9+#]/g, "");
const technologies: Record<string, string[]> = {
  html5: ["html"],
  css3: ["css"],
  sass: ["scss"],
  powershell: [],
  vim: ["Vim Script"],
  jupyter: ["Jupyter Notebook"],
  qt: ["QML"],
  vscode: ["VS Code", "Visual Studio Marketplace"],
  npm: [],
  typescript: ["ts"],
  javascript: ["js"],
  python: ["py", "PyPI"],
  rust: [],
  go: ["golang"],
  java: [],
  kotlin: [],
  swift: [],
  ruby: [],
  php: [],
  c: [],
  cplusplus: ["c++", "cpp"],
  csharp: ["c#", "cs"],
  dart: [],
  elixir: [],
  lua: [],
  bash: ["shell"],
  markdown: ["md"],
  linux: [],
  windows11: ["windows", "win32"],
  apple: ["macos", "mac", "osx", "ios"],
  android: [],
  ubuntu: [],
  debian: [],
  archlinux: ["arch"],
  fedora: [],
  opensuse: [],
  postgresql: ["postgres"],
  mysql: [],
  sqlite: [],
  redis: [],
  mongodb: ["mongo"],
  supabase: [],
  firebase: [],
  nodejs: ["node", "node.js"],
  django: [],
  fastapi: [],
  spring: ["springboot"],
  dotnetcore: [".net", "dotnet"],
  react: ["reactjs"],
  vuejs: ["vue"],
  nextjs: ["next", "next.js"],
  svelte: [],
  angular: ["angularjs"],
  solidjs: ["solid"],
  astro: [],
  docker: [],
  kubernetes: ["k8s"],
  git: [],
  github: ["GitHub Pages"],
  vercel: [],
  amazonwebservices: ["aws"],
  cloudflare: [],
  neon: [],
  tauri: [],
  electron: [],
  obsidian: [],
};
const aliases = new Map(
  Object.entries(technologies).flatMap(([name, synonyms]) =>
    [name, ...synonyms].map((v) => [key(v), `devicon:${name}`] as const),
  ),
);
const types: Record<string, string> = {
  webapp: "browser",
  website: "browser",
  cli: "terminal",
  desktopapp: "device-desktop",
  plugin: "puzzle",
  game: "device-gamepad-2",
  aitooling: "brain",
  ai: "brain",
  library: "books",
  mobileapp: "device-mobile",
  widget: "layout",
};
export function metadataIcon(value: string, projectType = false) {
  return projectType
    ? `tabler:${types[key(value)] ?? "category"}`
    : (aliases.get(key(value)) ?? "tabler:code");
}
export function iconLabel(id: string) {
  return id.split(":").at(-1)?.replaceAll("-", " ") ?? "Folder";
}
