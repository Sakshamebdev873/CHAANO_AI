"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

/**
 * Poll a same-origin admin route while the tab is visible. A url of null pauses it.
 * Answers for a url the caller has since moved off are dropped, so filters never flicker back.
 */
export function usePoll<T>(url: string | null, everyMs = 3000): { data: T | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const urlRef = useRef(url);

  const load = useCallback(async () => {
    const want = urlRef.current;
    if (!want) return;
    try {
      const data = await apiFetch<T>(want, { cache: "no-store" }, "");
      if (urlRef.current === want) setState({ data, error: null });
    } catch (err) {
      if (urlRef.current === want) setState((s) => ({ ...s, error: err instanceof Error ? err.message : "Can't load." }));
    }
  }, []);

  useEffect(() => {
    urlRef.current = url;
    if (!url) return;
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, everyMs);
    return () => clearInterval(id);
  }, [load, url, everyMs]);

  return { ...state, reload: () => void load() };
}

export const nf = new Intl.NumberFormat("en-IN");

/** "due in 4 min", "12 min late" for a due time. */
export function dueText(dueAt: string, now = Date.now()): { text: string; late: boolean } {
  const min = Math.round((new Date(dueAt).getTime() - now) / 60_000);
  if (min > 0) return { text: `due in ${min} min`, late: false };
  if (min === 0) return { text: "due now", late: false };
  return { text: `${-min} min late`, late: true };
}

/** "2 min ago", "3 hr ago", "12 Dec" */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 60 * 24) return `${Math.round(min / 60)} hr ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

/**
 * The current time, re-read every `everyMs`, so timer bars move between polls.
 * Null until mounted: reading the clock during the prerender would freeze it into the static shell.
 */
export function useNow(everyMs = 15_000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
