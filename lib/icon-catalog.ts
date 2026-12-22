import common from "./icons/common.json";
export type IconEntry = {
  id: string;
  name: string;
  category: string;
  aliases: string[];
};
export const commonIcons: IconEntry[] = common;
export const commonGeometry: Record<string, string> = Object.fromEntries(
  common.map((e) => [e.id, e.body]),
);
let catalogRequest: Promise<IconEntry[]> | undefined;
let symbolsRequest: Promise<Record<string, string>> | undefined;
async function load<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load icons. Try again.");
  return response.json();
}
// Shared promises deduplicate Strict Mode, picker remounts, and simultaneous icons.
// Failed requests are evicted so a subsequent open can retry.
export function loadIconCatalog() {
  return (catalogRequest ??= load<IconEntry[]>("/icons/catalog.json").catch(
    (error) => {
      catalogRequest = undefined;
      throw error;
    },
  ));
}
export function loadSymbolGeometry() {
  return (symbolsRequest ??= load<Record<string, string>>(
    "/icons/tabler.json",
  ).catch((error) => {
    symbolsRequest = undefined;
    throw error;
  }));
}
