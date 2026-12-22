export type ThemePreference = "system" | "light" | "dark";
const storageKey = "harbor-theme";
const changeEvent = "harbor-theme-change";

function preference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

// Run in the document head so a saved preference applies before the first paint.
export const themeInitScript = `(()=>{let p="system";try{const v=localStorage.getItem("${storageKey}");if(v==="light"||v==="dark")p=v}catch{}const r=document.documentElement;r.dataset.themePreference=p;r.dataset.theme=p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p})();`;

export function getThemePreference(): ThemePreference {
  return preference(document.documentElement.dataset.themePreference);
}

export function setThemePreference(value: ThemePreference, persist = true) {
  const root = document.documentElement;
  root.dataset.themePreference = value;
  root.dataset.theme =
    value === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : value;
  if (persist) {
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      /* Still works for this tab when storage is unavailable. */
    }
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeToTheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const followSystem = () => {
    if (getThemePreference() === "system") setThemePreference("system", false);
  };
  const followOtherTab = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) {
      setThemePreference(preference(event.newValue), false);
    }
  };
  window.addEventListener(changeEvent, onChange);
  window.addEventListener("storage", followOtherTab);
  media.addEventListener("change", followSystem);
  return () => {
    window.removeEventListener(changeEvent, onChange);
    window.removeEventListener("storage", followOtherTab);
    media.removeEventListener("change", followSystem);
  };
}
