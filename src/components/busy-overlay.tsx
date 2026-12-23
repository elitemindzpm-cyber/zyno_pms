import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SAVE_ESCAPE_MS, getPendingSaves, subscribePendingSaves } from "@/lib/api-client";

/** Kept on for this long after the last request, so the loader does not drop out between a save and its refresh. */
const HOLD_MS = 400;

/**
 * Full-page loader that blocks clicks and typing while records are being saved, or while `syncing` is true,
 * so the same entry cannot be made twice or changed half-way through.
 */
export function BusyOverlay({ syncing = false }: { syncing?: boolean }) {
  const saving = useSyncExternalStore(subscribePendingSaves, getPendingSaves, () => 0) > 0;
  const busy = saving || syncing;
  const [visible, setVisible] = useState(false);
  const [slow, setSlow] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (busy) {
      setVisible(true);
      return;
    }
    const t = window.setTimeout(() => {
      setVisible(false);
      setDismissed(false);
    }, HOLD_MS);
    return () => window.clearTimeout(t);
  }, [busy]);

  const shown = (busy || visible) && !dismissed;

  useEffect(() => {
    if (!shown) {
      setSlow(false);
      return;
    }
    // After a while the user may carry on, so a stuck connection never locks the page.
    const t = window.setTimeout(() => setSlow(true), SAVE_ESCAPE_MS);
    // Listening on the window reaches the event before an open dialog does, so the dialog neither closes nor submits.
    const block = (e: Event) => {
      if (boxRef.current?.contains(e.target as Node)) return;
      if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const events = ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "keydown", "submit"];
    events.forEach((n) => window.addEventListener(n, block, { capture: true, passive: false }));
    return () => {
      window.clearTimeout(t);
      events.forEach((n) => window.removeEventListener(n, block, { capture: true }));
    };
  }, [shown]);

  if (!shown || typeof document === "undefined") return null;
  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[200] flex cursor-wait items-center justify-center bg-background/60 backdrop-blur-[1px]">
      <div ref={boxRef} role="status" aria-live="polite" className="flex max-w-xs flex-col items-center gap-2 rounded-xl border bg-card px-8 py-6 text-center shadow-lg">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm font-semibold">{saving ? "Saving your entry…" : "Updating records…"}</p>
        <p className="text-xs text-muted-foreground">
          {slow ? "This is taking longer than usual. Check the register before entering anything again." : "Please wait. Do not enter it again."}
        </p>
        {slow && (
          <Button size="sm" variant="outline" className="mt-1 cursor-pointer" onClick={() => setDismissed(true)}>
            Continue anyway
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
