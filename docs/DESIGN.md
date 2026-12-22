# Harbor interface

The portfolio uses a collapsible navigation rail and a main pane. The rail starts at 224 px. Drag its edge or use the arrow keys to resize it. Double-click the edge to reset. Below 900 px, the rail opens as a drawer.

Project details fill the available pane. Split view keeps the project list alongside on desktop. The URL records the project and section. Back returns to the originating list. The board stays mounted while details are open.

The owner names one shared portfolio. Profile shows the user's display name and role. It controls the display name, project layout, appearance and sign-out. The sample has separate presentation preferences.

Use neutral backgrounds, fine borders and teal actions. Use system sans and monospace for paths. See [studio.css](../app/studio.css) for the current tokens.

Initial registry is empty; an explicitly labeled sample portfolio is available to explore without creating records. Normal UI reads and writes the authenticated API. All derived states include provenance and freshness.

## Project search

The toolbar's Search projects button and Ctrl+K (⌘K on Mac) open the same local search palette. The shortcut leaves text editing and modal dialogs alone. Search includes accessible projects across views, with Trash searched separately. Exact names rank above prefixes, substrings and other matches. Use **Search and match options** to set fuzzy matching and filter rules.

Use Up or Down to select a project. Enter or a tap opens it without changing the view. Escape returns to the previous control. Filter current view applies the query to the existing filters. Clear search removes only that query. Reopening the palette selects the current query for editing.

## Appearance

Harbor supports System, Dark, and Light from the appearance picker in Profile and on sign-in. The default follows the device preference; explicit choices persist in the browser and synchronize across tabs. A small script in the document head applies the saved preference before the first paint. CSS also follows the system preference when JavaScript is unavailable.

Both palettes use shared semantic colors for page, panel, control, border, text, accent, warning, error, and lifecycle states. Dark mode uses slate surfaces with teal accents and readable colored status badges across the table, project details, settings, forms, dialogs, and sign-in.

Project appearance shows 16 swatches in two rows. The preview names the icon and color. Hover or focus a swatch to preview its color. Click, tap, or press Enter or Space to select it. A ring and check mark identify the current selection. The palette order is independent of the stored color indexes.

The picker opens with 16 common icons. Arrow keys move between icons. Search checks all categories and aliases. Clearing the search restores the previous category. On touch devices, opening the picker leaves the keyboard closed.

## Legibility and project details

Interface text starts at 14 px. Use 13 px for secondary information and 20 to 21 px for titles. Allow 44 px for touch actions.

Obvious add, edit, copy, refresh, download, and Trash actions use icons with accessible names and hover titles. Primary icon actions are 40px on desktop; mobile icon controls are 44px. Ambiguous actions and form submission/confirmation retain text.

Project details show the title and lifecycle once. Tabs show nonzero counts and support arrows, Home and End. At 655 px or narrower a labeled selector replaces the tabs. Overview leads with checkout paths and the latest session. Each path copies exactly as stored. Lifecycle provenance remains in a disclosure.

Descriptions render Markdown, including lists, links, code blocks, and tables, with a separate edit action. The editor grows and shrinks to fit its text and available width. Long descriptions scroll within the header, which uses at most half the pane height so the section tabs and content remain reachable. Long words wrap; wide code blocks and tables scroll horizontally within the description.

Project type, resource role/manual provider, and device/context type use a single editable input with suggestions. Project type and device/context inputs start empty; Device remains marked as a default choice. Resource fields can receive URL-derived suggestions as described below. Clicking the input or its arrow opens every suggestion regardless of the current text. Arbitrary typed values remain valid, and an empty manual input remains empty when saved. Arrow keys navigate options, Enter selects, and Escape first closes the list without changing the value. Lists scroll within the modal, with no extra Custom field.

Resources use dense two-line rows: a clickable name, then provider/role/domain metadata. The row link opens the destination. Hover to see the full URL. Category filters appear only when there are multiple categories. Pin a resource to show its link under the project description. To change the list and header order, hold a resource name or grip and drag it. On a focused grip, press Space, use the arrow keys, then press Space again. Reordering a filtered list keeps other resources in their positions. All saved resources remain visible regardless of legacy hidden metadata. YouTube, Vimeo and canonical Bilibili video links and direct video files offer an on-demand inline preview with an original-link fallback; other video destinations open externally. Players load only after choosing the row’s Preview video action.

Resource icons identify known providers using the bundled brand catalog. Marketplace, documentation, and bot destinations receive matching symbols; otherwise icons follow the saved role (package, documentation, dashboard, video, and so on), with a generic link used only as the final fallback. Icons remain small and unboxed.

The resource dialog starts with the URL. Pasting or changing a link detects its provider locally and suggests a name and role, including Video, Launch for Product Hunt, and Discussion for Reddit posts. Choose manually reveals the provider suggestion input; Use automatic detection restores URL detection. User-edited names, roles, and manual providers survive URL changes. Editing an existing resource preserves its saved fields until changed explicitly. External ID lives in Advanced. Saving continues to use the existing resource fields; Harbor does not upload media or fetch remote post metadata.

The Columns menu lists visible columns in their table order, followed by available columns. Drag a visible column's handle or use its arrow buttons to move it; Project stays first. The Group selector offers every data column and None, including on mobile. Multi-value categories place each project in each matching group, with an explanatory hint. Browser-local layout preferences preserve column visibility/order and grouping across reloads; saved views preserve the same settings across devices. Legacy views without a groupBy field retain lifecycle grouping.

On touch screens, column handles support press-and-drag with a highlighted drop target; handles and arrow buttons have 44px targets. Dragging only commits when released over a visible column. Both the Columns and Card fields panes stay open while changing preferences. Card-field label taps tolerate the temporary loss of checkbox focus on touch browsers; outside taps, focus moving to another control, and Escape still dismiss the pane.

## Portfolio navigation

Board cards default to an icon and project name. A one-time owner migration resets only the exact previous automatic preset and offers Restore previous fields. Other selections survive. Saved views keep separate snapshots. Ordinary layout and column widths use a browser key per identity. A phone shows one lifecycle lane at a time.

Dragging a board card highlights its destination column. Dropping sets manual intent and immediately updates the card, counts and project details. The board keeps its current sort and scrolls to the moved card if needed. The card shows a spinner until the save finishes. The confirmation names the project and destination and offers Undo for six seconds. A failed save restores the confirmed state and shows an error.

Environments lists hosts and contexts vertically. Open a row to see its projects and paths. Packages groups all tracked sources by provider and identifier. Insights keeps npm and PyPI daily counts separate from lifetime totals. For Obsidian Community, VS Marketplace and UserStyles.world, select a registry to chart a single source. Each change compares the first and last observations in the selected period. Insights charts project additions, latest work dates and package downloads. It compares two complete UTC weeks per package. Missing days break the line and mark totals as partial. Both pages omit Trash.

Import and Attach focus search as the dialog opens. Load repositories in pages, reuse pending requests and keep successful results in memory for 30 seconds. Show failures with Retry. Enable bulk matching after all pages arrive.

## Download tracking

A successful empty GitHub observation shows the repository, date, zero downloads and an accessible missing-release icon. Suppress empty charts, zero platform rows and single-choice selectors. Prereleases keep their real counts. Failed observations retain errors and any previous data. Costs and revenue remain available independently.


Tracking places Downloads before Costs & revenue. Each repository or public directory retains its own source attribution and measurement period; totals are never combined across registries. Obsidian Community, VS Marketplace, and UserStyles.world default to cumulative total history from saved daily observations. Package registries default to reported daily downloads, with version and operating-system views shown only when supported. Secondary measurement details and source configuration live in disclosures beneath the chart. A compact chart readout supports pointer inspection and Left/Right/Home/End keyboard navigation; the underlying dated values remain available as a table. Unknown counts use an em dash, failed observations keep their last successful counts, and mobile controls wrap without horizontal page overflow.

## Session providers

The Sessions manual-reference form, CLI import guide and companion discovery picker offer Codex, OpenCode and T3 Code. The guide generates a quoted command for the selected provider. T3 Code rows retain the common title, location, folder, reference and import metadata controls. T3 Code sessions have no Resume action. Settings offers two independent connections per environment and browser tab. Continue in T3 Code uses the T3 server. New thread opens a native draft through the local Harbor companion.

Table metadata keeps one inline value plus a +N count. Activating the cell opens a compact anchored popover. It does not dim or block the table. Outside click, Escape, or scrolling the table dismisses it. Full values load only while the popover is open.

The project header keeps lifecycle status beside the project name. Overview uses compact spacing and places activity beside classification when the panel is at least 480px wide. Narrow panels arrange classification fields in two columns. Ordinary summaries should fit the viewport; long descriptions and large metadata lists remain scrollable without hiding information.

Owner Settings includes Harbor updates with the installed version, a deliberate Check for updates action, release notes, selected version/target confirmation, and one durable status message. Connection fields stay in a disclosure. Secrets are blank on read and can be replaced without displaying existing values. Members and sample viewers see an owner-access explanation without update controls. Routine installation does not require a terminal. Provider/helper setup remains a one-time installation task. No percentage progress is invented for provider jobs; failed and ambiguous states retain their recovery action and explanation.
