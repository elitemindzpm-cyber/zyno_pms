// Approve / reject buttons and approval history for purchase requests and purchase orders.
import { useEffect, useState } from "react";
import { CheckCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  decideDocument, fetchApprovalHistory,
  type ApprovalEntry, type ApprovalState, type DocumentType,
} from "@/lib/access-api";

export function DocumentApproval({ type, id, docNumber, state, label, disabled, onDone }: {
  type: DocumentType;
  id: string;
  docNumber: string;
  /** Null while it is loading or could not be loaded; the server still checks every approval. */
  state: ApprovalState | null;
  label: string;
  disabled?: boolean;
  onDone: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const info = state?.documents[id];
  const hasWorkflow = !!state?.workflow;

  async function decide(action: "approve" | "reject") {
    setBusy(true);
    try {
      const r = await decideDocument(type, id, action, reason);
      if (action === "reject") toast.success(`${r.doc_number} rejected.`);
      else if (r.waiting_for) toast.success(`${r.doc_number}: your approval is recorded. Now waiting for ${r.waiting_for}.`);
      else toast.success(`${r.doc_number} approved.`);
      setRejecting(false);
      setReason("");
      await onDone();
    } catch (e: any) {
      toast.error(e.message || "The decision could not be saved");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {info && (
        <span className="text-left text-[10px] leading-tight text-muted-foreground">
          Step {info.step} of {info.steps}: {info.step_name}<br />Waiting for {info.waiting_for}
        </span>
      )}
      {(!hasWorkflow || info?.can_decide) && (
        <Button size="sm" className="h-7 gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700" disabled={busy || disabled} onClick={() => void decide("approve")}>
          <CheckCheck className="h-3.5 w-3.5" /> {label}
        </Button>
      )}
      {hasWorkflow && info?.can_decide && (
        <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-destructive" disabled={busy || disabled} onClick={() => setRejecting(true)}>
          <XCircle className="h-3.5 w-3.5" /> Reject
        </Button>
      )}
      <Dialog open={rejecting} onOpenChange={(o) => { if (!busy) setRejecting(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {docNumber}?</DialogTitle>
            <DialogDescription>The document is closed as rejected. A new one is needed to try again.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`reject-${id}`}>Reason</Label>
            <Textarea id={`reject-${id}`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={() => void decide("reject")} disabled={busy || !reason.trim()}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Who approved or rejected the document, and when. Shows nothing for documents without a workflow decision. */
export function DocumentApprovalHistory({ type, id, status }: { type: DocumentType; id: string; status: string }) {
  const [rows, setRows] = useState<ApprovalEntry[]>([]);
  useEffect(() => {
    let active = true;
    setRows([]);
    fetchApprovalHistory(type, id).then((r) => { if (active) setRows(r); }).catch(() => { /* history is extra information */ });
    return () => { active = false; };
  }, [type, id, status]);
  if (!rows.length) return null;
  return (
    <div className="mx-4 my-3 rounded-md border p-3 text-xs">
      <p className="mb-2 font-semibold">Approval history</p>
      <ul className="space-y-1">
        {rows.map((r, i) => (
          <li key={i}>
            <span className={r.decision === "REJECTED" ? "text-destructive" : "text-emerald-600"}>{r.decision === "REJECTED" ? "Rejected" : "Approved"}</span>
            {" "}by {r.by} ({r.step_name}) on {new Date(r.at).toLocaleString("en-GB")}{r.comment ? `: ${r.comment}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
