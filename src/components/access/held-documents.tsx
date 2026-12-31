// Supplier invoices, supplier payments and leases waiting for approval, with approve, reject and withdraw.
import { useCallback, useEffect, useState } from "react";
import { CheckCheck, Hourglass, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cancelHeld, decideHeld, fetchHeld, HELD_CHANGED, type HeldDocument, type HeldType } from "@/lib/access-api";

const TYPE: Record<HeldType, string> = { SUPPLIER_INVOICE: "Supplier invoice", SUPPLIER_PAYMENT: "Supplier payment", LEASE: "Lease" };
const STATUS: Record<HeldDocument["status"], string> = { PENDING: "Waiting", POSTED: "Approved", REJECTED: "Rejected", CANCELLED: "Withdrawn" };
const date = (d: string) => new Date(d).toLocaleDateString("en-GB");
const money = (n: number) => `QAR ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function HeldDocuments({ types, hideWhenEmpty = false }: { types: HeldType[]; hideWhenEmpty?: boolean }) {
  const [rows, setRows] = useState<HeldDocument[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{ doc: HeldDocument; action: "approve" | "reject" | "withdraw" } | null>(null);
  const [comment, setComment] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const key = types.join(",");

  const load = useCallback(() => {
    fetchHeld(key.split(",") as HeldType[]).then((r) => { setRows(r); setError(""); }).catch((e: any) => setError(e?.message || "The approval list could not be loaded"));
  }, [key]);
  useEffect(() => {
    load();
    window.addEventListener(HELD_CHANGED, load);
    return () => window.removeEventListener(HELD_CHANGED, load);
  }, [load]);

  function start(doc: HeldDocument, action: "approve" | "reject" | "withdraw") {
    setComment("");
    setEntryDate(doc.entry_date);
    setOpen({ doc, action });
  }

  async function confirm() {
    if (!open) return;
    const { doc, action } = open;
    setBusy(true);
    try {
      if (action === "withdraw") {
        await cancelHeld(doc.id);
        toast.success(`${doc.doc_number} was withdrawn.`);
      } else {
        const r = await decideHeld(doc, action, { comment, entry_date: action === "approve" && doc.last ? entryDate : undefined });
        if (action === "reject") toast.success(`${doc.doc_number} was rejected. Nothing was posted.`);
        else if (r.waiting_for) toast.success(`Your approval of ${doc.doc_number} is recorded. Now waiting for ${r.waiting_for}.`);
        else {
          toast.success(doc.document_type === "LEASE" ? `${doc.doc_number} is approved and active.` : `${doc.doc_number} is approved and posted${r.reference ? ` as ${r.reference}` : ""}.`);
          for (const e of ["finance_vouchers_updated", "ap_invoices_updated", "pms_vendor_invoices_updated", "pms_data_updated"]) window.dispatchEvent(new Event(e));
        }
      }
      setOpen(null);
    } catch (e: any) {
      toast.error(e?.message || "The decision could not be saved");
      load();
    } finally {
      setBusy(false);
    }
  }

  const pending = rows.filter((r) => r.status === "PENDING");
  const shown = showDone ? rows : pending;
  if (hideWhenEmpty && !rows.length) return null;   // no workflow in use here
  const lease = types.length === 1 && types[0] === "LEASE";
  const doc = open?.doc;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Hourglass className="h-4 w-4 text-amber-500" /> {lease ? "Leases awaiting approval" : types.includes("LEASE") ? "Invoices, payments and leases awaiting approval" : "Supplier invoices and payments awaiting approval"}
          </CardTitle>
          <CardDescription>{lease ? "These leases are not active yet." : "Nothing here is in the ledger yet."}</CardDescription>
        </div>
        {rows.length > pending.length && (
          <Button size="sm" variant="ghost" className="text-xs" onClick={() => setShowDone((v) => !v)}>{showDone ? "Show waiting only" : "Show last 30 days"}</Button>
        )}
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead>Document</TableHead>
              <TableHead>{lease ? "Tenant" : "Supplier / tenant"}</TableHead>
              <TableHead>Entered by</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Approval</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(error || !shown.length) && (
              <TableRow><TableCell colSpan={6} className={`py-6 text-center text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error || "Nothing is waiting for approval."}</TableCell></TableRow>
            )}
            {!error && shown.map((r) => (
              <TableRow key={r.id} className="align-top text-xs">
                <TableCell>
                  <span className="font-medium">{r.doc_number}</span>
                  <span className="block text-muted-foreground">{TYPE[r.document_type]}{r.document_type !== "LEASE" && `, dated ${date(r.entry_date)}`}</span>
                  {r.description && <span className="block max-w-xs text-muted-foreground">{r.description}</span>}
                </TableCell>
                <TableCell>{r.party}</TableCell>
                <TableCell>{r.created_by_name}<span className="block text-muted-foreground">{date(r.created_at)}</span></TableCell>
                <TableCell className="whitespace-nowrap text-right">{money(r.amount)}</TableCell>
                <TableCell>
                  {r.status === "PENDING" ? (
                    <span>{r.step}{r.waiting_for && <span className="block text-muted-foreground">Waiting for {r.waiting_for}</span>}</span>
                  ) : <Badge variant="outline">{STATUS[r.status]}{r.status === "POSTED" && r.result_ref && r.result_ref !== r.doc_number ? `: ${r.result_ref}` : ""}</Badge>}
                  {r.decisions.map((d, i) => (
                    <span key={i} className="block text-muted-foreground">{d.decision === "REJECTED" ? "Rejected" : "Approved"} by {d.by}, {date(d.at)}{d.comment ? `: ${d.comment}` : ""}</span>
                  ))}
                </TableCell>
                <TableCell>
                  {r.status === "PENDING" && (
                    <div className="flex flex-wrap justify-end gap-1">
                      {r.can_decide && (
                        <>
                          <Button size="sm" className="h-7 gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700" onClick={() => start(r, "approve")}><CheckCheck className="h-3.5 w-3.5" /> Approve</Button>
                          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-destructive" onClick={() => start(r, "reject")}><XCircle className="h-3.5 w-3.5" /> Reject</Button>
                        </>
                      )}
                      {r.own && <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => start(r, "withdraw")}><Undo2 className="h-3.5 w-3.5" /> Withdraw</Button>}
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>

      <Dialog open={!!open} onOpenChange={(o) => { if (!o && !busy) setOpen(null); }}>
        <DialogContent>
          {open && doc && (
            <>
              <DialogHeader>
                <DialogTitle>{open.action === "approve" ? "Approve" : open.action === "reject" ? "Reject" : "Withdraw"} {doc.doc_number}?</DialogTitle>
                <DialogDescription>
                  {TYPE[doc.document_type]}, {doc.party}, {money(doc.amount)}.{" "}
                  {open.action === "approve"
                    ? !doc.last ? "It then goes to the next approver." : doc.document_type === "LEASE" ? "This is the last approval: the lease becomes active." : "This is the last approval: it is posted to the ledger."
                    : "Nothing is posted. It has to be entered again to be used."}
                </DialogDescription>
              </DialogHeader>
              {open.action === "approve" && doc.last && (
                <div className="space-y-1.5">
                  <Label htmlFor="held-date">{doc.document_type === "LEASE" ? "Ledger date for cheques and receipts" : "Ledger date"}</Label>
                  <Input id="held-date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
                  <p className="text-xs text-muted-foreground">Entered as {date(doc.entry_date)}. A date in a closed month is refused.</p>
                </div>
              )}
              {open.action !== "withdraw" && (
                <div className="space-y-1.5">
                  <Label htmlFor="held-comment">{open.action === "reject" ? "Reason" : "Comment (optional)"}</Label>
                  <Textarea id="held-comment" value={comment} onChange={(e) => setComment(e.target.value)} />
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setOpen(null)}>Cancel</Button>
                <Button
                  variant={open.action === "approve" ? "default" : "destructive"}
                  disabled={busy || (open.action === "reject" && !comment.trim()) || (open.action === "approve" && doc.last && !entryDate)}
                  onClick={() => void confirm()}
                >
                  {busy ? "Saving..." : open.action === "approve" ? "Approve" : open.action === "reject" ? "Reject" : "Withdraw"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
