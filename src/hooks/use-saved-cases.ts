import { useEffect, useRef } from "react";
import { kvStore } from "@/lib/kv-store";
import { mergeCases } from "@/lib/case-list";

/** Saves a check-out / settlement list whenever it changes on this screen, on top of what other users saved meanwhile. */
export function useSavedCases<T extends { leaseId: string }>(key: string, cases: T[]): void {
  const base = useRef(cases);
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (base.current === cases) return; // as loaded, nothing to save
    const before = base.current;
    base.current = cases;
    queue.current = queue.current.then(async () => {
      let latest: T[] | null = null;
      try {
        const saved = await kvStore.fetchItem(key);
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) latest = parsed;
      } catch { /* the saved list could not be read: keep this screen's copy */ }
      const next = latest ? mergeCases(latest, before, cases) : cases;
      if (latest && JSON.stringify(latest) === JSON.stringify(next)) return;
      kvStore.setItem(key, JSON.stringify(next));
      await kvStore.flush();
    });
  }, [key, cases]);
}
