# Harbor — V2 Part 2 Plan

**Status:** Implemented in the second beta; retained as the icon design reference.
**Date:** 2026-10-08
**Related:** [V2 roadmap](V2-PLAN.md), [Part 1 plan](V2-PART-1-PLAN.md), [interface design](docs/DESIGN.md)

## Outcome

Make projects easier to recognize in the portfolio. Preserve visual grouping by color, let the owner choose a project symbol, and use recognizable technology logos alongside classification values.

This document records the agreed icon scope for Part 2. Other v2 backlog items require their own scope decisions.

## Icon libraries

- **Tabler Outline** for project symbols and generic project-type icons. Its broad catalog provides useful choices while retaining one consistent outline style.
- **Devicon** for programming languages, operating systems, databases, backend technologies, frontend frameworks, and development tools. Allow technology logos as project icons as well as beside matching metadata values.
- Continue using **Lucide** for existing interface controls.

Use compact symbols without wordmarks. Keep sizes and alignment consistent, with restrained color treatment and readable contrast in both themes. Prefer suitable plain or line technology variants where available; verify each chosen asset at small sizes rather than assuming every Devicon logo has the same variants. Respect each technology's brand guidance when choosing variants and color treatment.

Sources: [Tabler](https://github.com/tabler/tabler-icons), [Devicon](https://github.com/devicons/devicon), and [Devicon catalog](https://github.com/devicons/devicon/blob/master/devicon.json).

## Project icon and color picker

- Add an icon-and-color picker to project creation and editing. Icon and color are independent choices.
- Offer searchable Tabler symbols and Devicon technology logos, with categories and recently used choices. Show common project symbols first; keep the wider catalog searchable.
- Search by readable names and aliases, such as Postgres / PostgreSQL, Next / Next.js, and CLI / terminal. Show the icon name and selected state, with a preview at the size used in the portfolio.
- Keep Folder as the default icon and provide an explicit reset to Folder. Existing projects retain their visible color until the owner changes it.
- Render the selected identity consistently in the portfolio table, board cards, and project details, including phone layouts.
- Renaming a project must not change its saved icon or color. Today the table derives color from project-name length; migrate existing colors to stable stored choices when adding appearance persistence.
- Selecting a technology logo changes project appearance only. It does not declare a language, platform, database, or framework.

## Classification icons

Use Tabler symbols for recognizable project types: browser for Web app, terminal for CLI, monitor for Desktop app, puzzle for Plugin, controller for Game, and brain for AI tooling. Keep the text label visible.

Use Devicon logos for recognized technology values. Initial mappings should cover the owner's actual vocabulary, including common languages, Linux/Windows/Apple/Android and distributions, PostgreSQL/MySQL/SQLite/Redis, Supabase/Firebase, Node.js/Django/FastAPI/Spring/.NET, and React/Vue/Next.js/Svelte/Angular/Solid/Astro where those values are represented.

Harbor currently stores Project type, Languages, Databases, and Platforms. Apply icon mappings to existing metadata and provider/resource labels where relevant. Backend and frontend logo coverage does not by itself add new classification fields or custom-property definitions; separately agree their data model if dedicated fields are needed.

Keep arbitrary user-entered values valid. Unknown values retain their text and receive a suitable generic fallback. Icons are presentation metadata: they must not change classification values, filtering, sorting, lifecycle, or GitHub suggestion/acceptance behavior.

## Persistence and rendering

- Store project appearance in the canonical registry, with a stable pack-qualified icon identifier, such as `tabler:rocket` or `devicon:react`, and a project color choice. Resolve asset variants through a shared catalog.
- Extend shared validation, API reads/writes, CLI serialization, storage, and export/import together. Legacy records default to Folder; updates omitting appearance preserve the saved choices. Apply existing version checks and access rules.
- Validate new icon choices against supported catalog entries. If an imported or older identifier is unavailable, preserve its reference and render a Folder fallback rather than losing the project or its other metadata.
- Bundle or serve pinned SVG assets with Harbor. Load the larger picker catalog when needed rather than including every icon in the initial portfolio bundle. Ordinary rendering must not depend on a third-party icon service.
- Use one shared project-icon renderer and one shared metadata mapping so table, board, and details agree. Keep icon labels accessible, provide keyboard navigation and visible focus in the picker, and support touch without hover-only actions.
- Initial scope includes the two selected libraries. Uploaded images, arbitrary SVG uploads, remote icon URLs, and additional downloadable packs are future decisions.

## Delivery order

1. Define the shared icon catalog, metadata aliases, and persisted appearance contract with legacy defaults and color migration.
2. Add the picker and shared project rendering across table, board, and details.
3. Add classification and technology logo mappings with generic fallbacks.
4. Verify persistence, portability, accessibility, small-size legibility, and performance on the owner's real projects.

## Acceptance

- The owner can choose a Tabler symbol or Devicon logo, choose color independently, save, reopen, and reset to Folder.
- Table, Board, and project details show the same saved identity. Rename, refresh, and edits to unrelated fields preserve it.
- Existing projects render without manual migration and retain their previous color; legacy imports and unavailable icon identifiers render useful fallbacks.
- API/CLI edits and export/import preserve appearance. Conflicting edits follow the existing version-check behavior, and read-only/sample clients cannot persist choices.
- Known classification values show the intended symbol/logo; aliases resolve consistently; unknown values remain usable and searchable as text. Choosing a project logo does not modify classification.
- All picker actions work with keyboard and touch in both themes. Symbols remain recognizable at the existing 14–18px sizes, and meaning does not depend on color alone.
- Opening the portfolio does not download the entire picker catalog or require an external icon API. Retain the existing portfolio performance targets with 100 populated projects.
