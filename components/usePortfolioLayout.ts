import { useEffect, useRef, useState } from "react";
import { viewInput, type ViewConfig, type SavedView } from "@/lib/domain";

const defaults: ViewConfig = {
  layout: "table",
  search: "",
  filters: [],
  sort: "lastWorked",
  direction: "desc",
  group: true,
  groupBy: "lifecycle",
  cardFields: [],
  columns: ["lifecycle", "lastWorked", "issues", "languages", "locations"],
};
export const previousCardFields = [
  "description",
  "lifecycle",
  "lastWorked",
  "projectType",
];
const preferences = viewInput.pick({
  layout: true,
  columns: true,
  group: true,
  groupBy: true,
  cardFields: true,
  fuzzy: true,
  filterMode: true,
  sort: true,
  direction: true,
});
export function readLayout(raw: string | null, legacy: boolean) {
  const saved = raw ? JSON.parse(raw) : null;
  const prefs = saved ? preferences.parse(saved) : defaults;
  const reset =
    legacy &&
    JSON.stringify(prefs.cardFields) === JSON.stringify(previousCardFields);
  return {
    initial: {
      ...defaults,
      ...prefs,
      columns: [...new Set(prefs.columns)],
      cardFields: reset ? [] : prefs.cardFields,
    },
    collapsed: saved?.collapsed === true,
    width: Math.min(360, Math.max(192, Number(saved?.width) || 224)),
    migrated: reset || saved?.migrated === true,
  };
}

export function usePortfolioLayout(layoutKey: string, owner: boolean) {
  const [view, setView] = useState<ViewConfig | SavedView>(defaults);
  const [collapsed, collapse] = useState(false);
  const [width, setWidth] = useState(224);
  const [migrated, setMigrated] = useState(false);
  const [loadedKey, setLoadedKey] = useState("");
  const ordinary = useRef<ViewConfig>(defaults);
  useEffect(() => {
    if (!layoutKey) {
      setLoadedKey("");
      return;
    }
    let layout = readLayout(null, false);
    try {
      const saved = localStorage.getItem(layoutKey);
      const legacy = owner && saved === null;
      layout = readLayout(
        legacy ? localStorage.getItem("harbor:table-layout:v1") : saved,
        legacy,
      );
    } catch {
      /* Storage can be unavailable or contain a damaged preference. */
    }
    ordinary.current = layout.initial;
    setView(layout.initial);
    collapse(layout.collapsed);
    setWidth(layout.width);
    setMigrated(layout.migrated);
    setLoadedKey(layoutKey);
  }, [layoutKey, owner]);
  useEffect(() => {
    if (!layoutKey || loadedKey !== layoutKey) return;
    if (!("id" in view)) ordinary.current = view;
    const {
      layout,
      columns,
      group,
      groupBy,
      cardFields,
      fuzzy,
      filterMode,
      sort,
      direction,
    } = ordinary.current;
    try {
      localStorage.setItem(
        layoutKey,
        JSON.stringify({
          layout,
          columns,
          group,
          groupBy,
          cardFields: cardFields ?? [],
          fuzzy,
          filterMode,
          sort,
          direction,
          width,
          collapsed,
          migrated,
        }),
      );
    } catch {
      /* Keep layout changes usable in memory. */
    }
  }, [layoutKey, loadedKey, view, width, collapsed, migrated]);
  return {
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
  };
}
