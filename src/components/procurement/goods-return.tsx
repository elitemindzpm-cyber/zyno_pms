import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { request as apiRequest } from "@/lib/api-client";

export interface GoodsReturn {
  id: string; grr_number: string; goods_receipt_id: string; return_date: string; settlement: "REPLACEMENT" | "CREDIT";
  reason: string; total_amount: number | string; voucher_number: string | null;
  ledger: Array<{ account_code: string; account_name: string; debit: number; credit: number }>;
  proc_grr_lines: Array<{ id: string; grn_line_id: string; item_name: string; uom: string | null; quantity: number | string }>;
}

interface Account { code: string | null; name: string; balance: number }
interface Context {
  lines: Array<{ grn_line_id: string; item_name: string; uom: string | null; unit_rate: number; accepted: number; returned: number; available: number | null; account_code: string | null; is_asset: boolean }>;
  supplier: Account;
  accounts: Account[];
}

export const fetchGoodsReturns = () => apiRequest<{ data: GoodsReturn[] }>("/api/procurement/returns").then((r) => r.data || []);

const qar = (n: number) => `QAR ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
/** A balance with its side, so "owed" and "in credit" cannot be confused. */
const side = (n: number, positive: "Cr" | "Dr") => `${qar(Math.abs(n))} ${n >= 0 ? positive : positive === "Cr" ? "Dr" : "Cr"}`;

export function GoodsReturnDialog({ grn, onClose, onSaved }: { grn: { id: string; grn_number: string } | null; onClose: () => void; onSaved: () => void }) {
  const [ctx, setCtx] = useState<Context | null>(null);
  const [error, setError] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [settlement, setSettlement] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCtx(null); setError(""); setQuantities({}); setSettlement(""); setReason(""); setDate(new Date().toISOString().slice(0, 10));
    if (!grn) return;
    let current = true;
    apiRequest<{ data: Context }>(`/api/procurement/returns/context/${grn.id}`)
      .then((r) => { if (current) setCtx(r.data); })
      .catch((e) => { if (current) setError(e.message || "Could not load this receipt"); });
    return () => { current = false; };
  }, [grn]);

  const valueOf = (l: Context["lines"][number]) => Math.round((Number(quantities[l.grn_line_id]) || 0) * l.unit_rate * 100) / 100;
  const total = (ctx?.lines || []).reduce((s, l) => s + valueOf(l), 0);
  /** Each receipt account and what this return takes off it. */
  const credits = (ctx?.accounts || [])
    .map((a) => ({ ...a, amount: (ctx?.lines || []).filter((l) => l.account_code === a.code).reduce((s, l) => s + valueOf(l), 0) }))
    .filter((a) => total === 0 || a.amount > 0);
  const anyQty = Object.values(quantities).some((q) => Number(q) > 0);

  async function save() {
    if (!grn) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ data: { grr_number: string; voucher_number: string | null } }>("/api/procurement/returns", {
        method: "POST",
        body: JSON.stringify({
          goods_receipt_id: grn.id, settlement, reason, return_date: date,
          lines: Object.entries(quantities).map(([grn_line_id, q]) => ({ grn_line_id, quantity: Number(q) || 0 })),
        }),
      });
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      toast.success(`${res.data.grr_number} saved${res.data.voucher_number ? ` and posted as ${res.data.voucher_number}` : ""}`);
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e.message || "Could not save the return");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!grn} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto text-xs">
        <DialogHeader>
          <DialogTitle className="text-base">Goods Return (GRR) — {grn?.grn_number}</DialogTitle>
          <DialogDescription className="text-xs">Send accepted goods back to the supplier.</DialogDescription>
        </DialogHeader>
        {error && <p className="text-destructive">{error}</p>}
        {!ctx && !error && <p className="text-muted-foreground">Loading…</p>}
        {ctx && (
          <div className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow className="text-xs">
                  <TableHead>Item</TableHead><TableHead className="text-right">Accepted</TableHead><TableHead className="text-right">Returned</TableHead>
                  <TableHead className="text-right">Available</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="w-28">Return now</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ctx.lines.map((l) => {
                  const max = Math.max(0, Math.min(l.accepted - l.returned, l.available ?? Infinity));
                  return (
                    <TableRow key={l.grn_line_id} className="text-xs">
                      <TableCell>{l.item_name}</TableCell>
                      <TableCell className="text-right">{l.accepted} {l.uom || ""}</TableCell>
                      <TableCell className="text-right">{l.returned}</TableCell>
                      <TableCell className="text-right">{l.available ?? "—"}</TableCell>
                      <TableCell className="text-right">{qar(l.unit_rate)}</TableCell>
                      <TableCell>
                        <Input type="number" min={0} max={max} disabled={max <= 0} className="h-8 text-xs" value={quantities[l.grn_line_id] ?? ""}
                          onChange={(e) => setQuantities((q) => ({ ...q, [l.grn_line_id]: e.target.value }))} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {ctx.lines.some((l) => l.is_asset) && <p className="text-muted-foreground">Returned asset units are marked Disposed in the asset register. Only unused, unassigned units with no depreciation can go back.</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Replacement or credit *</Label>
                <Select value={settlement} onValueChange={setSettlement}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="REPLACEMENT">Replacement — supplier will send again</SelectItem>
                    <SelectItem value="CREDIT">Credit — supplier takes it off what we owe</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-muted-foreground mt-1">
                  {settlement === "REPLACEMENT" ? "The purchase order reopens for this quantity. Receive the replacement as a new GRN." : settlement === "CREDIT" ? "The purchase order is not reopened." : ""}
                </p>
              </div>
              <div>
                <Label className="text-xs">Return date</Label>
                <Input type="date" className="h-8 text-xs" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Reason *</Label>
              <Textarea className="text-xs" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>

            <div>
              <p className="font-bold mb-1">Ledger accounts affected</p>
              <Table>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead>Account</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead>
                    <TableHead className="text-right">Balance now</TableHead><TableHead className="text-right">After return</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="text-xs">
                    <TableCell>{ctx.supplier.code ?? "New account"} — {ctx.supplier.name}</TableCell>
                    <TableCell className="text-right font-mono">{qar(total)}</TableCell><TableCell />
                    <TableCell className="text-right font-mono">{side(ctx.supplier.balance, "Cr")}</TableCell>
                    <TableCell className="text-right font-mono">{side(ctx.supplier.balance - total, "Cr")}</TableCell>
                  </TableRow>
                  {credits.map((a) => (
                    <TableRow key={a.code} className="text-xs">
                      <TableCell>{a.code} — {a.name}</TableCell>
                      <TableCell /><TableCell className="text-right font-mono">{qar(a.amount)}</TableCell>
                      <TableCell className="text-right font-mono">{side(a.balance, "Dr")}</TableCell>
                      <TableCell className="text-right font-mono">{side(a.balance - a.amount, "Dr")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {ctx.supplier.balance - total < 0 && <p className="text-amber-700 mt-1">The supplier will owe us the debit balance, to be set off against a later purchase.</p>}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={saving || !ctx || !anyQty || !settlement || !reason.trim()}>{saving ? "Saving…" : "Save return and post"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Returns already made against a receipt, with the ledger entry of each. */
export function GoodsReturnHistory({ returns }: { returns: GoodsReturn[] }) {
  if (!returns.length) return null;
  return (
    <div className="space-y-2">
      <h4 className="font-bold">Goods returns</h4>
      {returns.map((r) => (
        <div key={r.id} className="border rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono font-bold">{r.grr_number} · {String(r.return_date).slice(0, 10)}</span>
            <Badge variant="outline">{r.settlement === "REPLACEMENT" ? "Replacement" : "Credit"}</Badge>
          </div>
          <p>{r.proc_grr_lines.map((l) => `${Number(l.quantity)} ${l.uom || ""} ${l.item_name}`).join(", ")} — {r.reason}</p>
          {r.voucher_number && (
            <Table>
              <TableHeader>
                <TableRow className="text-xs"><TableHead>Voucher {r.voucher_number}</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {r.ledger.map((l) => (
                  <TableRow key={`${l.account_code}-${l.debit}-${l.credit}`} className="text-xs">
                    <TableCell>{l.account_code} — {l.account_name}</TableCell>
                    <TableCell className="text-right font-mono">{l.debit ? qar(l.debit) : ""}</TableCell>
                    <TableCell className="text-right font-mono">{l.credit ? qar(l.credit) : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ))}
    </div>
  );
}
