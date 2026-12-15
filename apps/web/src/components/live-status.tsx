"use client";

import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

/** One poll of the open escalations for the whole shell: the sidebar's queue badge and the top bar's Live pill. */
type Live = { queue: number | null; ok: boolean | null };

const LiveContext = createContext<Live>({ queue: null, ok: null });

export function LiveStatusProvider({ children }: { children: ReactNode }) {
  const [live, setLive] = useState<Live>({ queue: null, ok: null });
  useEffect(() => {
    let alive = true;
    const load = () =>
      apiFetch<{ escalations: unknown[] }>("/api/admin/escalations", { cache: "no-store" }, "")
        .then((r) => {
          if (alive) setLive({ queue: r.escalations.length, ok: true });
        })
        .catch(() => {
          if (alive) setLive((s) => ({ ...s, ok: false }));
        });
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>;
}

export const useLiveStatus = () => useContext(LiveContext);
