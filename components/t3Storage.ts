import type { Connection } from "@/lib/t3-client";
import type { DraftConnection } from "./t3Draft";

export const T3_STORAGE_PREFIX = "harbor:t3:";

export type StorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "length" | "key"
>;

function browserStorage(
  kind: "localStorage" | "sessionStorage",
): StorageLike | null {
  try {
    return globalThis[kind] ?? null;
  } catch {
    return null;
  }
}

export function t3StorageKey(scope: string, locationId: string, suffix = "") {
  return T3_STORAGE_PREFIX + JSON.stringify([scope, locationId]) + suffix;
}

export function readStoredJson<T>(
  key: string,
  local: StorageLike | null = browserStorage("localStorage"),
  legacy: StorageLike | null = browserStorage("sessionStorage"),
): T | null {
  try {
    const raw = local?.getItem(key);
    if (raw) return JSON.parse(raw) as T;
    const legacyRaw = legacy?.getItem(key);
    if (!legacyRaw) return null;
    const parsed = JSON.parse(legacyRaw) as T;
    try {
      local?.setItem(key, legacyRaw);
      legacy?.removeItem(key);
    } catch {
      /* Keep legacy value if localStorage is unavailable */
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredJson(
  key: string,
  value: Connection | DraftConnection,
  local: StorageLike | null = browserStorage("localStorage"),
  legacy: StorageLike | null = browserStorage("sessionStorage"),
) {
  if (!local) throw new Error("Browser storage is unavailable.");
  local.setItem(key, JSON.stringify(value));
  try {
    legacy?.removeItem(key);
  } catch {
    /* Ignore legacy cleanup errors */
  }
}

export function removeStoredKey(
  key: string,
  local: StorageLike | null = browserStorage("localStorage"),
  legacy: StorageLike | null = browserStorage("sessionStorage"),
) {
  for (const store of [local, legacy]) {
    try {
      store?.removeItem(key);
    } catch {
      /* Storage disabled */
    }
  }
}

export function clearStoredT3Connections(
  local: StorageLike | null = browserStorage("localStorage"),
  legacy: StorageLike | null = browserStorage("sessionStorage"),
) {
  for (const store of [local, legacy]) {
    if (!store) continue;
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key?.startsWith(T3_STORAGE_PREFIX)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      /* Storage disabled */
    }
  }
}
