import { useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return res.json() as Promise<T>;
}

export type Loadable<T> = { state: "loading" } | { state: "error"; error: string } | { state: "ready"; data: T };

export function useApi<T>(path: string | null): Loadable<T> {
  const [s, set] = useState<Loadable<T>>({ state: "loading" });
  useEffect(() => {
    if (!path) return;
    let live = true;
    set({ state: "loading" });
    api<T>(path)
      .then((data) => live && set({ state: "ready", data }))
      .catch((e: Error) => live && set({ state: "error", error: e.message }));
    return () => {
      live = false;
    };
  }, [path]);
  return s;
}
