// View / Edit / Print for manual Journal Vouchers and Payable Invoices, plus the Draft <-> Posted workflow.
// A DRAFT entry is already in the ledger (it shows in the financials) and can be edited. POSTED locks it; it has to be
// returned to Draft before it can be edited again. The server enforces all of this (/api/accounting/entry/...).
import { showDate } from "@/lib/date-utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Eye, Pencil, Printer, Lock, Unlock, Plus, Trash2 } from "lucide-react";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { db } from "@/lib/db";
import { FinCostCentersApi } from "@/lib/db-finance";
import { getDocumentBranding } from "@/lib/document-branding";
import { AL_AMEEN_PAGE1_HEADER_BASE64 } from "@/lib/header-banner-base64";
import { Textarea } from "@/components/ui/textarea";

export type EntryState = "DRAFT" | "POSTED";

type EntryLine = {
  id?: string;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  description: string;
  property_id: string | null;
  property_name: string;
  unit_id?: string | null;
  unit_ref?: string;
  cost_center_id?: string | null;
  cost_center_name?: string;
};

const HEAD_OFFICE = "head-office";
/** Property / unit, then the cost center the line is charged to. */
const placeOf = (l: EntryLine) => [[l.property_name, l.unit_ref].filter(Boolean).join(" / "), l.cost_center_name].filter(Boolean).join(" · ");

type EntryData = {
  voucher_number: string;
  reference_no: string | null;
  voucher_type: string;
  date: string;
  description: string;
  total_amount: number;
  entry_state: EntryState;
  comment?: string;
  ap_invoice: null | { invoice_no: string; vendor: string; due_date: string; status: string; paid_amount: number };
  lines: EntryLine[];
};

/** Draft / Posted state of every manual entry, keyed by voucher number, reference number and "AP:<invoice no>". */
export function useEntryStates() {
  const [states, setStates] = useState<Record<string, EntryState>>({});
  const reload = useCallback(async () => {
    try {
      const res: any = await apiRequest("/api/accounting/entry-states");
      setStates(res?.data || {});
    } catch {
      /* keep the last known states */
    }
  }, []);
  useEffect(() => {
    void reload();
    const h = () => void reload();
    window.addEventListener("finance_vouchers_updated", h);
    window.addEventListener("entry_states_updated", h);
    return () => {
      window.removeEventListener("finance_vouchers_updated", h);
      window.removeEventListener("entry_states_updated", h);
    };
  }, [reload]);
  return { states, reload };
}

export async function setEntryState(key: string, state: EntryState) {
  await apiRequest(`/api/accounting/entry/${encodeURIComponent(key)}/state`, { method: "POST", body: JSON.stringify({ state }) } as any);
  window.dispatchEvent(new Event("entry_states_updated"));
}

export async function saveVoucherComment(key: string, comment: string) {
  await apiRequest(`/api/accounting/entry/${encodeURIComponent(key)}/comment`, { method: "POST", body: JSON.stringify({ comment }) } as any);
}

export function EntryStateBadge({ state }: { state: EntryState }) {
  return state === "DRAFT" ? (
    <Badge variant="outline" className="text-[10px] border-amber-500/50 text-amber-700 bg-amber-50">Draft</Badge>
  ) : (
    <Badge className="text-[10px] bg-emerald-700">Posted</Badge>
  );
}

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

export function printEntry(e: EntryData, title: string) {
  const branding = getDocumentBranding();
  const totalDr = e.lines.reduce((s, l) => s + l.debit, 0);
  const totalCr = e.lines.reduce((s, l) => s + l.credit, 0);
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) { toast.error("Allow pop-ups to print"); return; }
  w.document.write(`<!DOCTYPE html><html><head><title>${esc(title)} ${esc(e.voucher_number)}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px;color:#111}h1{font-size:16px;margin:0}h2{font-size:14px;margin:16px 0 8px}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #999;padding:5px 6px;text-align:left}th{background:#eee}
.r{text-align:right;font-family:monospace}.meta td{border:none;padding:2px 6px}.sig{display:flex;justify-content:space-between;margin-top:56px}
.sig div{border-top:1px solid #333;width:28%;text-align:center;padding-top:4px}.banner{display:block;width:100%;max-height:110px;object-fit:contain;margin-bottom:12px}.cm{margin-top:12px;border:1px solid #999;padding:6px 8px;white-space:pre-wrap}.st{display:inline-block;padding:2px 8px;border:1px solid #333;border-radius:4px;font-weight:bold}</style>
</head><body>
<img class="banner" alt="" src="${esc(branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64)}">
<h1>${esc(branding.companyName || "")}</h1><div>${esc(branding.legalEntityName || "")}</div>
<h2>${esc(title)} <span class="st">${e.entry_state === "DRAFT" ? "DRAFT" : "POSTED"}</span></h2>
<table class="meta"><tr><td><b>Voucher #</b> ${esc(e.voucher_number)}</td><td><b>Date</b> ${esc(e.date)}</td></tr>
<tr><td><b>Reference</b> ${esc(e.reference_no || "-")}</td><td>${e.ap_invoice ? `<b>Vendor</b> ${esc(e.ap_invoice.vendor)} &nbsp; <b>Due</b> ${esc(e.ap_invoice.due_date)}` : ""}</td></tr>
<tr><td colspan="2"><b>Narration</b> ${esc(e.description)}</td></tr></table>
<table><thead><tr><th>#</th><th>Account</th><th>Property / Unit / Cost Center</th><th>Description</th><th class="r">Debit (QAR)</th><th class="r">Credit (QAR)</th></tr></thead><tbody>
${e.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.account_code)} - ${esc(l.account_name)}</td><td>${esc(placeOf(l))}</td><td>${esc(l.description)}</td><td class="r">${l.debit ? fmt(l.debit) : ""}</td><td class="r">${l.credit ? fmt(l.credit) : ""}</td></tr>`).join("")}
<tr><th colspan="4">Total</th><th class="r">${fmt(totalDr)}</th><th class="r">${fmt(totalCr)}</th></tr></tbody></table>
${e.comment ? `<div class="cm"><b>Comment:</b> ${esc(e.comment)}</div>` : ""}
<div class="sig"><div>Prepared By</div><div>Checked By</div><div>Approved By</div></div>
<script>window.onload=function(){window.print();}</script></body></html>`);
  w.document.close();
}

export function EntryVoucherDialog({
  entryKey,
  mode,
  title,
  onClose,
  onSaved,
}: {
  entryKey: string | null;
  mode: "view" | "edit";
  title: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [entry, setEntry] = useState<EntryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [comment, setComment] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<EntryLine[]>([]);
  const [coa, setCoa] = useState<Array<{ code: string; name: string }>>([]);

  const load = useCallback(async () => {
    if (!entryKey) return;
    setLoading(true);
    try {
      const res: any = await apiRequest(`/api/accounting/entry/${encodeURIComponent(entryKey)}`);
      const d: EntryData = res?.data;
      setEntry(d);
      setDate(d.date);
      setDescription(d.description);
      setComment(d.comment || "");
      setLines(d.lines.map((l) => ({ ...l })));
    } catch (e: any) {
      toast.error(e?.message || "Could not load the entry");
      onClose();
    } finally {
      setLoading(false);
    }
  }, [entryKey, onClose]);

  useEffect(() => { setEditing(mode === "edit"); void load(); }, [load, mode]);

  useEffect(() => {
    if (!editing || coa.length) return;
    apiRequest("/api/accounting/coa")
      .then((res: any) => setCoa((res?.data || []).map((a: any) => ({ code: String(a.account_code), name: String(a.account_name) }))))
      .catch(() => setCoa([]));
  }, [editing, coa.length]);

  // Choices for a line's property, unit and cost center.
  const [places, setPlaces] = useState<{ properties: Array<{ id: string; title: string }>; units: Array<{ id: string; property_id: string; unit_ref: string }>; costCenters: Array<{ id: string; name: string }> }>({ properties: [], units: [], costCenters: [] });
  useEffect(() => {
    if (!editing || places.properties.length) return;
    Promise.all([db.from("properties").select("id, title"), db.from("units").select("id, property_id, unit_ref"), FinCostCentersApi.fetchAll()])
      .then(([p, u, cc]: any[]) => setPlaces({
        properties: (p?.data || []).filter((x: any) => x.title).map((x: any) => ({ id: String(x.id), title: String(x.title) }))
          .sort((a: any, b: any) => a.title.localeCompare(b.title, undefined, { numeric: true })),
        units: (u?.data || []).filter((x: any) => x.unit_ref).map((x: any) => ({ id: String(x.id), property_id: String(x.property_id || ""), unit_ref: String(x.unit_ref) }))
          .sort((a: any, b: any) => a.unit_ref.localeCompare(b.unit_ref, undefined, { numeric: true })),
        costCenters: (cc || []).map((x: any) => ({ id: String(x.id), name: String(x.name) })),
      }))
      .catch((e: any) => toast.error(e?.message || "Could not load the properties and cost centers"));
  }, [editing, places.properties.length]);

  const coaName = useMemo(() => new Map(coa.map((a) => [a.code, a.name])), [coa]);
  const totalDr = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCr = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const balanced = totalDr > 0 && Math.abs(totalDr - totalCr) < 0.005;
  const isDraft = entry?.entry_state === "DRAFT";

  const updateLine = (i: number, patch: Partial<EntryLine>) => setLines((cur) => cur.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  /** Only a changed property, unit or cost center is sent, so older lines keep what they have. */
  function changedPlace(l: EntryLine) {
    const was = l.id ? entry?.lines.find((x) => x.id === l.id) : undefined;
    const out: Record<string, string | null> = {};
    for (const k of ["property_id", "unit_id", "cost_center_id"] as const) if (!was || (was[k] || null) !== (l[k] || null)) out[k] = l[k] || null;
    return out;
  }

  async function save() {
    if (!entry) return;
    if (!balanced) { toast.error(`Debit ${fmt(totalDr)} must equal credit ${fmt(totalCr)}`); return; }
    setSaving(true);
    try {
      await apiRequest(`/api/accounting/entry/${encodeURIComponent(entry.voucher_number)}`, {
        method: "PUT",
        body: JSON.stringify({
          date,
          description,
          lines: lines.map((l) => ({ id: l.id, account_code: l.account_code, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, description: l.description, ...changedPlace(l) })),
        }),
      } as any);
      toast.success(`${entry.voucher_number} saved`);
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      window.dispatchEvent(new Event("ap_invoices_updated"));
      onSaved?.();
      setEditing(false);
      await load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save the entry");
    } finally {
      setSaving(false);
    }
  }

  async function saveComment() {
    if (!entry) return;
    setSavingComment(true);
    try {
      await saveVoucherComment(entry.voucher_number, comment);
      setEntry({ ...entry, comment: comment.trim() });
      toast.success("Comment saved");
    } catch (e: any) {
      toast.error(e?.message || "Could not save the comment");
    } finally {
      setSavingComment(false);
    }
  }

  async function changeState(state: EntryState) {
    if (!entry) return;
    try {
      await setEntryState(entry.voucher_number, state);
      toast.success(state === "POSTED" ? `${entry.voucher_number} posted and locked` : `${entry.voucher_number} returned to Draft`);
      onSaved?.();
      await load();
    } catch (e: any) {
      toast.error(e?.message || "Could not change the status");
    }
  }

  return (
    <Dialog open={Boolean(entryKey)} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-5xl w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {editing ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            {title} {entry?.voucher_number}
            {entry && <EntryStateBadge state={entry.entry_state} />}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isDraft
              ? "Draft: recorded in the ledger and editable. Post it to lock it."
              : "Posted: locked. Change it to Draft to edit it."}
          </DialogDescription>
        </DialogHeader>

        {loading || !entry ? (
          <div className="py-10 text-center text-xs text-muted-foreground">Loading…</div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-[11px]">Transaction Date</Label>
                {editing ? <Input type="date" className="h-8 text-xs" value={date} onChange={(e) => setDate(e.target.value)} /> : <div className="font-mono pt-1.5">{showDate(entry.date)}</div>}
              </div>
              <div>
                <Label className="text-[11px]">Reference</Label>
                <div className="font-mono pt-1.5">{entry.reference_no || "—"}</div>
              </div>
              {entry.ap_invoice && (
                <div>
                  <Label className="text-[11px]">Vendor / Invoice</Label>
                  <div className="pt-1.5">{entry.ap_invoice.vendor} · {entry.ap_invoice.invoice_no}</div>
                </div>
              )}
            </div>
            <div>
              <Label className="text-[11px]">Narration</Label>
              {editing ? <Input className="h-8 text-xs" value={description} onChange={(e) => setDescription(e.target.value)} /> : <div className="pt-1">{entry.description}</div>}
            </div>

            <div>
              <Label className="text-[11px]">Comment (printed on the voucher)</Label>
              <div className="flex gap-2 items-start">
                <Textarea className="min-h-[52px] text-xs" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
                <Button size="sm" variant="outline" disabled={savingComment || comment.trim() === (entry.comment || "")} onClick={saveComment}>
                  {savingComment ? "Saving…" : "Save Comment"}
                </Button>
              </div>
            </div>

            <table className="w-full border text-xs">
              <thead>
                <tr className="bg-muted text-muted-foreground">
                  <th className="p-1.5 text-left">Account</th>
                  <th className="p-1.5 text-left">Property / Unit / Cost Center</th>
                  <th className="p-1.5 text-left">Description</th>
                  <th className="p-1.5 text-right w-32">Debit</th>
                  <th className="p-1.5 text-right w-32">Credit</th>
                  {editing && <th className="w-8"></th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.id || i} className="border-t">
                    <td className="p-1.5">
                      {editing ? (
                        <>
                          <Input
                            list="entry-coa-list"
                            className="h-7 text-xs font-mono"
                            value={l.account_code}
                            onChange={(e) => {
                              const code = e.target.value.split(" ")[0].trim();
                              updateLine(i, { account_code: code, account_name: coaName.get(code) || "" });
                            }}
                          />
                          <div className="text-[10px] text-muted-foreground truncate">{coaName.get(l.account_code) || l.account_name}</div>
                        </>
                      ) : (
                        <span><span className="font-mono">{l.account_code}</span> - {l.account_name}</span>
                      )}
                    </td>
                    <td className="p-1.5 min-w-[200px]">
                      {editing ? (
                        <div className="space-y-1">
                          <SearchableSelect
                            value={l.property_id || HEAD_OFFICE}
                            onValueChange={(v) => {
                              const p = places.properties.find((x) => x.id === v);
                              if ((p?.id || null) !== l.property_id) updateLine(i, { property_id: p?.id || null, property_name: p?.title || "", unit_id: null, unit_ref: "" });
                            }}
                            options={[{ label: "Head Office / Corporate", value: HEAD_OFFICE }, ...places.properties.map((p) => ({ label: p.title, value: p.id }))]}
                            placeholder="Property..." emptyText="No matching property"
                          />
                          {l.property_id && (
                            <SearchableSelect
                              value={l.unit_id || "none"}
                              onValueChange={(v) => {
                                const u = places.units.find((x) => x.id === v);
                                updateLine(i, { unit_id: u?.id || null, unit_ref: u?.unit_ref || "" });
                              }}
                              options={[{ label: "No unit", value: "none" }, ...places.units.filter((u) => u.property_id === l.property_id).map((u) => ({ label: u.unit_ref, value: u.id }))]}
                              placeholder="Unit..." emptyText="No matching unit"
                            />
                          )}
                          <SearchableSelect
                            value={l.cost_center_id || "none"}
                            onValueChange={(v) => {
                              const cc = places.costCenters.find((x) => x.id === v);
                              updateLine(i, { cost_center_id: cc?.id || null, cost_center_name: cc?.name || "" });
                            }}
                            options={[{ label: "No cost center", value: "none" }, ...places.costCenters.map((x) => ({ label: x.name, value: x.id }))]}
                            placeholder="Cost center..." emptyText="No matching cost center"
                          />
                        </div>
                      ) : placeOf(l) || "—"}
                    </td>
                    <td className="p-1.5">
                      {editing ? <Input className="h-7 text-xs" value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })} /> : l.description}
                    </td>
                    <td className="p-1.5 text-right font-mono">
                      {editing ? (
                        <Input type="number" min={0} step="0.01" className="h-7 text-xs text-right" value={l.debit || ""} onChange={(e) => updateLine(i, { debit: Number(e.target.value) || 0, credit: 0 })} />
                      ) : l.debit ? fmt(l.debit) : ""}
                    </td>
                    <td className="p-1.5 text-right font-mono">
                      {editing ? (
                        <Input type="number" min={0} step="0.01" className="h-7 text-xs text-right" value={l.credit || ""} onChange={(e) => updateLine(i, { credit: Number(e.target.value) || 0, debit: 0 })} />
                      ) : l.credit ? fmt(l.credit) : ""}
                    </td>
                    {editing && (
                      <td className="p-1.5">
                        <Button size="icon" variant="ghost" className="h-7 w-7" disabled={lines.length <= 2} onClick={() => setLines((cur) => cur.filter((_, idx) => idx !== i))}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
                <tr className={`border-t font-bold ${balanced ? "" : "text-rose-600"}`}>
                  <td colSpan={3} className="p-1.5">Total {balanced ? "" : "(not balanced)"}</td>
                  <td className="p-1.5 text-right font-mono">{fmt(totalDr)}</td>
                  <td className="p-1.5 text-right font-mono">{fmt(totalCr)}</td>
                  {editing && <td></td>}
                </tr>
              </tbody>
            </table>
            {editing && (
              <>
                <datalist id="entry-coa-list">
                  {coa.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                </datalist>
                <Button
                  size="sm" variant="outline" className="h-7 text-xs gap-1"
                  onClick={() => setLines((cur) => [...cur, { account_code: "", account_name: "", debit: 0, credit: 0, description: description, property_id: cur[0]?.property_id ?? null, property_name: cur[0]?.property_name ?? "" }])}
                >
                  <Plus className="h-3 w-3" /> Add Line
                </Button>
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 flex-wrap">
          {entry && !editing && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => printEntry(entry, title)}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          )}
          {entry && !editing && isDraft && (
            <>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
              <Button size="sm" className="gap-1 bg-emerald-700 hover:bg-emerald-800" onClick={() => changeState("POSTED")}>
                <Lock className="h-3.5 w-3.5" /> Post
              </Button>
            </>
          )}
          {entry && !editing && !isDraft && (
            <Button size="sm" variant="outline" className="gap-1 text-amber-700 border-amber-500/50" onClick={() => changeState("DRAFT")}>
              <Unlock className="h-3.5 w-3.5" /> Change to Draft
            </Button>
          )}
          {editing && (
            <>
              <Button size="sm" variant="outline" onClick={() => { setEditing(false); if (entry) { setDate(entry.date); setDescription(entry.description); setLines(entry.lines.map((l) => ({ ...l }))); } }}>
                Cancel
              </Button>
              <Button size="sm" disabled={saving || !balanced} onClick={() => void runSave(save)}>{saving ? "Saving…" : "Save Draft"}</Button>
            </>
          )}
          {!editing && <Button size="sm" variant="outline" onClick={onClose}>Close</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
