import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Lock, Package, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request, runSave } from "@/lib/api-client";
import { showDate } from "@/lib/date-utils";

export interface MaterialRequest {
  id: string;
  request_no: string;
  work_order_ref: string;
  item_code: string;
  item_name: string;
  quantity: number;
  status: "REQUESTED" | "APPROVED" | "RELEASED" | "REJECTED" | "CANCELLED";
  requested_by?: string;
  requested_at?: string;
  decided_by?: string;
  released_by?: string;
}

interface StoreItem { code: string; name: string; available: number; uom: string }

const API = "/api/maintenance";
const STATUS: Record<MaterialRequest["status"], { label: string; className: string }> = {
  REQUESTED: { label: "Awaiting approval", className: "bg-amber-100 text-amber-800 border-amber-200" },
  APPROVED: { label: "Approved, to release", className: "bg-blue-100 text-blue-800 border-blue-200" },
  RELEASED: { label: "Released", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  REJECTED: { label: "Rejected", className: "bg-rose-100 text-rose-800 border-rose-200" },
  CANCELLED: { label: "Cancelled", className: "bg-slate-100 text-slate-600 border-slate-200" },
};

export const fetchOpenMaterialRequests = () =>
  request<{ data: MaterialRequest[] }>(`${API}/material-requests`).then((r) => r.data);
export const fetchMaterialRequests = (workOrder: string) =>
  request<{ data: MaterialRequest[] }>(`${API}/material-requests?work_order=${encodeURIComponent(workOrder)}`).then((r) => r.data);

interface Props {
  workOrderRef: string;
  status: string;
  canApprove: boolean;
  /** Stock was released or the order was closed: reload the work order. */
  onChanged: () => void;
}

export function WorkOrderMaterials({ workOrderRef, status, canApprove, onChanged }: Props) {
  const [rows, setRows] = useState<MaterialRequest[]>([]);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [lines, setLines] = useState([{ item_code: "", quantity: "1" }]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const finished = ["completed", "closed", "cancelled"].includes(status);

  const load = useCallback(async () => {
    try {
      const [requests, store] = await Promise.all([
        fetchMaterialRequests(workOrderRef),
        request<{ data: StoreItem[] }>(`${API}/store-items`).then((r) => r.data),
      ]);
      setRows(requests);
      setItems(store);
      setLoadError("");
    } catch (e: any) {
      setLoadError(e?.message || "Materials could not be loaded");
    }
  }, [workOrderRef]);
  useEffect(() => { setPicked([]); setLines([{ item_code: "", quantity: "1" }]); load(); }, [load]);

  const send = (path: string, body: object, done: string) => runSave(async () => {
    setBusy(true);
    try {
      await request(`${API}${path}`, { method: "POST", body: JSON.stringify(body) });
      toast.success(done);
      setPicked([]);
      await load();
      if (path.endsWith("/release")) { window.dispatchEvent(new Event("finance_vouchers_updated")); onChanged(); }
      if (path.endsWith("/close")) onChanged();
      return true;
    } catch (e: any) {
      toast.error(e?.message || "Action failed");
      await load();
    } finally {
      setBusy(false);
    }
  });

  const submit = () => {
    const wanted = lines.filter((l) => l.item_code).map((l) => ({ item_code: l.item_code, quantity: Number(l.quantity) }));
    if (!wanted.length) return toast.error("Choose at least one material");
    send("/material-requests", { work_order_ref: workOrderRef, lines: wanted }, "Material request sent for approval").then(() =>
      setLines([{ item_code: "", quantity: "1" }]));
  };

  const selected = rows.filter((r) => picked.includes(r.id));
  const all = (s: MaterialRequest["status"]) => selected.length > 0 && selected.every((r) => r.status === s);
  const open = rows.filter((r) => r.status === "REQUESTED" || r.status === "APPROVED");
  const available = (code: string) => items.find((i) => i.code === code)?.available ?? 0;

  if (loadError) {
    return <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">Materials are not available: {loadError}</div>;
  }

  return (
    <div className="rounded-lg border border-border p-3 space-y-3 bg-background">
      <h4 className="font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
        <Package className="h-3.5 w-3.5 text-orange-600" /> Materials from Store
      </h4>

      {rows.length === 0 ? (
        <p className="text-muted-foreground">No materials requested for this work order yet.</p>
      ) : (
        <div className="border rounded-md divide-y max-h-[220px] overflow-y-auto">
          {rows.map((r) => (
            <label key={r.id} className="flex items-center gap-2 p-2">
              <input
                type="checkbox"
                disabled={r.status !== "REQUESTED" && r.status !== "APPROVED"}
                checked={picked.includes(r.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((id) => id !== r.id)))}
              />
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{r.quantity} × {r.item_name} <span className="font-mono text-muted-foreground">{r.item_code}</span></p>
                <p className="text-[10px] text-muted-foreground">
                  {r.request_no} · {showDate(String(r.requested_at || "").slice(0, 10))} · asked by {r.requested_by || "—"}
                  {r.released_by ? ` · released by ${r.released_by}` : ""}
                  {r.status === "APPROVED" && available(r.item_code) < r.quantity ? ` · only ${available(r.item_code)} in store` : ""}
                </p>
              </div>
              <Badge variant="outline" className={`text-[10px] ${STATUS[r.status].className}`}>{STATUS[r.status].label}</Badge>
            </label>
          ))}
        </div>
      )}

      {open.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setPicked(open.map((r) => r.id))}>Select all pending</Button>
          {canApprove && (
            <>
              <Button size="sm" className="h-7 text-xs" disabled={busy || !all("REQUESTED")} onClick={() => send("/material-requests/approve", { ids: picked }, "Approved")}>Approve</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || !all("REQUESTED")} onClick={() => send("/material-requests/reject", { ids: picked }, "Rejected")}>Reject</Button>
            </>
          )}
          <Button size="sm" className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white" disabled={busy || finished || !all("APPROVED")}
            onClick={() => send("/material-requests/release", { ids: picked }, "Materials released from store")}>
            Release from store
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy || selected.length === 0} onClick={() => send("/material-requests/cancel", { ids: picked }, "Cancelled")}>
            Cancel request
          </Button>
        </div>
      )}

      {!finished && (
        <div className="space-y-2 border-t pt-2">
          <p className="font-semibold">Request materials</p>
          {lines.map((line, i) => (
            <div key={i} className="flex items-center gap-2">
              <select
                aria-label="Material"
                className="h-8 flex-1 min-w-0 rounded-md border border-input bg-background px-2 text-xs"
                value={line.item_code}
                onChange={(e) => setLines((all) => all.map((l, j) => (j === i ? { ...l, item_code: e.target.value } : l)))}
              >
                <option value="">Select material from store…</option>
                {items.filter((it) => it.code === line.item_code || (it.available > 0 && !lines.some((l) => l.item_code === it.code))).map((it) => (
                  <option key={it.code} value={it.code}>{it.name} ({it.code}) — {it.available} {it.uom} in store</option>
                ))}
              </select>
              <Input type="number" min={1} aria-label="Quantity" value={line.quantity} className="h-8 w-20 text-xs"
                onChange={(e) => setLines((all) => all.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)))} />
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label="Remove line" disabled={lines.length === 1}
                onClick={() => setLines((all) => all.filter((_, j) => j !== i))}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <div className="flex justify-between">
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => setLines((all) => [...all, { item_code: "", quantity: "1" }])}>
              <Plus className="h-3 w-3" /> Add another material
            </Button>
            <Button size="sm" className="h-7 text-xs bg-orange-600 hover:bg-orange-700 text-white" disabled={busy} onClick={submit}>Send request</Button>
          </div>
        </div>
      )}

      {status === "completed" && (
        <div className="flex items-center justify-between gap-2 border-t pt-2">
          <p className="text-muted-foreground">{open.length ? "Release or cancel the pending materials to close." : "The job is completed. Close the work order to lock it."}</p>
          <Button size="sm" className="h-7 text-xs gap-1" disabled={busy || open.length > 0}
            onClick={() => send(`/work-orders/${encodeURIComponent(workOrderRef)}/close`, {}, "Work order closed")}>
            <Lock className="h-3 w-3" /> Close Work Order
          </Button>
        </div>
      )}
    </div>
  );
}
