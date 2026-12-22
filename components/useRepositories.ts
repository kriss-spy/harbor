import { useRef, useState, useEffect } from "react";
import type { GrantedRepository } from "./RepositoryPicker";

export function useRepositories(
  api: (path: string) => Promise<any>,
  scope: string,
) {
  const cache = useRef<{
    scope: string;
    expires: number;
    pending: boolean;
  } | null>(null);
  const [state, setState] = useState({
    items: [] as GrantedRepository[],
    loading: false,
    error: "",
    scope,
  });
  useEffect(
    () => () => {
      cache.current = null;
    },
    [scope],
  );
  function load(retry = false) {
    const last = cache.current;
    if (
      !retry &&
      last?.scope === scope &&
      (last.pending || last.expires > Date.now())
    )
      return;
    const request = { scope, expires: 0, pending: true };
    cache.current = request;
    const byId = new Map<number, GrantedRepository>();
    setState({ scope, items: [], loading: true, error: "" });
    void (async () => {
      try {
        let cursor: number | null = 0;
        while (cursor !== null) {
          const page:
            | GrantedRepository[]
            | { items: GrantedRepository[]; next: number | null } = await api(
            "github/repositories?cursor=" + cursor,
          );
          if (cache.current !== request) return;
          for (const repo of Array.isArray(page) ? page : page.items)
            byId.set(repo.id, repo);
          cursor = Array.isArray(page) ? null : page.next;
          setState({
            scope,
            items: [...byId.values()],
            loading: cursor !== null,
            error: "",
          });
        }
        request.expires = Date.now() + 30000;
      } catch (error) {
        if (cache.current === request)
          setState({
            scope,
            items: [...byId.values()],
            loading: false,
            error: (error as Error).message,
          });
      } finally {
        request.pending = false;
      }
    })();
  }
  return {
    load,
    ...(scope === state.scope
      ? state
      : { items: [], loading: false, error: "" }),
  };
}
