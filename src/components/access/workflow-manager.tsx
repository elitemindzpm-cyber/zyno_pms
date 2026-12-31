// Administrator screen: create approval workflows.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GitBranch, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  deleteWorkflow, fetchStaffAccess, fetchWorkflows, saveWorkflow,
  type DocumentType, type StaffUser, type Workflow, type WorkflowStep,
} from "@/lib/access-api";

const TYPES: Record<DocumentType, string> = {
  PURCHASE_REQUEST: "Purchase Request", PURCHASE_ORDER: "Purchase Order",
  SUPPLIER_INVOICE: "Supplier Invoice", SUPPLIER_PAYMENT: "Supplier Payment", LEASE: "Lease or Renewal",
};
const HELD = ["SUPPLIER_INVOICE", "SUPPLIER_PAYMENT", "LEASE"];
type Draft = Omit<Workflow, "id"> & { id?: string };
const newStep = (n: number): WorkflowStep => ({ name: `Step ${n}`, approver_ids: [], min_amount: 0 });

export function WorkflowManager() {
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<Workflow | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setError("");
    try {
      const [w, u] = await Promise.all([fetchWorkflows(), fetchStaffAccess()]);
      setWorkflows(w);
      setUsers(u);
    } catch (e: any) {
      setError(e.message || "Could not load the workflows");
    }
  }
  useEffect(() => { void load(); }, []);

  const approvers = users.filter((u) => u.can_approve);
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? "Removed user";
  const setStep = (i: number, change: Partial<WorkflowStep>) =>
    setDraft((d) => d && { ...d, steps: d.steps.map((s, n) => (n === i ? { ...s, ...change } : s)) });
  const moveStep = (i: number, by: number) => setDraft((d) => {
    if (!d) return d;
    const steps = [...d.steps];
    [steps[i], steps[i + by]] = [steps[i + by], steps[i]];
    return { ...d, steps };
  });

  async function run(action: () => Promise<unknown>, done: string) {
    setSaving(true);
    try {
      await action();
      toast.success(done);
      setDraft(null);
      setToDelete(null);
      await load();
    } catch (e: any) {
      toast.error(e.message || "Could not save the workflow");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-6 text-sm">
          <p className="text-destructive">{error}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
        </CardContent>
      </Card>
    );
  }
  if (!workflows) {
    return <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading workflows...</div>;
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">Approval workflows</CardTitle>
          <CardDescription>
            While a workflow is active, only its approvers can approve that document, one step after another. Without one, any user with access can approve.
          </CardDescription>
        </div>
        <Button className="gap-2" onClick={() => setDraft({ name: "", document_type: "PURCHASE_REQUEST", is_active: true, steps: [newStep(1)] })}>
          <Plus className="h-4 w-4" /> New workflow
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {workflows.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
            <GitBranch className="h-8 w-8 opacity-40" /> No workflows yet.
          </div>
        )}
        {workflows.map((w) => (
          <div key={w.id} className="flex flex-col gap-3 rounded-md border p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{w.name}</span>
                <Badge variant="outline">{TYPES[w.document_type]}</Badge>
                <Badge variant={w.is_active ? "default" : "secondary"}>{w.is_active ? "Active" : "Inactive"}</Badge>
              </div>
              <ol className="space-y-1 text-sm text-muted-foreground">
                {w.steps.map((s, i) => (
                  <li key={s.id ?? i}>
                    {i + 1}. {s.name}: {s.approver_ids.map(nameOf).join(" or ")}
                    {s.min_amount > 0 && ` (from QAR ${s.min_amount.toLocaleString()})`}
                  </li>
                ))}
              </ol>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setDraft(structuredClone(w))}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
              <Button size="sm" variant="outline" aria-label={`Delete ${w.name}`} onClick={() => setToDelete(w)}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        ))}
      </CardContent>

      <Dialog open={!!draft} onOpenChange={(o) => { if (!o && !saving) setDraft(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit workflow" : "New workflow"}</DialogTitle>
            <DialogDescription>Any one of the approvers in a step can complete it.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="wf-name">Name</Label>
                  <Input id="wf-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Purchase approval" />
                </div>
                <div className="space-y-1.5">
                  <Label>Document</Label>
                  <Select value={draft.document_type} onValueChange={(v) => setDraft({ ...draft, document_type: v as DocumentType })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(TYPES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {HELD.includes(draft.document_type) && (
                <p className="text-sm text-muted-foreground">
                  {draft.document_type === "LEASE"
                    ? "New leases and renewals are not created until the last approval. The amount is the rent for the whole term."
                    : "Nothing is posted to the ledger until the last approval. The last approver confirms the ledger date."}
                </p>
              )}
              <div className="flex items-center gap-3">
                <Switch id="wf-active" checked={draft.is_active} onCheckedChange={(v) => setDraft({ ...draft, is_active: v })} />
                <Label htmlFor="wf-active" className="font-normal">Active. This replaces any other active workflow for the same document.</Label>
              </div>
              {draft.steps.map((s, i) => (
                <div key={s.id ?? `new-${i}`} className="space-y-3 rounded-md border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Step {i + 1}</span>
                    <div className="flex gap-1">
                      <Button type="button" size="icon" variant="ghost" aria-label="Move step up" disabled={i === 0} onClick={() => moveStep(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label="Move step down" disabled={i === draft.steps.length - 1} onClick={() => moveStep(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label="Remove step" disabled={draft.steps.length === 1} onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, n) => n !== i) })}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`wf-step-${i}`}>Step name</Label>
                      <Input id={`wf-step-${i}`} value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`wf-min-${i}`}>Needed from amount (QAR)</Label>
                      <Input id={`wf-min-${i}`} type="number" min={0} value={s.min_amount} onChange={(e) => setStep(i, { min_amount: Number(e.target.value) || 0 })} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Approvers</Label>
                    <div className="grid max-h-40 gap-2 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                      {approvers.length === 0 && <p className="text-sm text-muted-foreground">No users can approve.</p>}
                      {approvers.map((u) => (
                        <label key={u.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={s.approver_ids.includes(u.id)}
                            onCheckedChange={(v) => setStep(i, { approver_ids: v === true ? [...s.approver_ids, u.id] : s.approver_ids.filter((a) => a !== u.id) })}
                          />
                          <span className="truncate">{u.name} <span className="text-xs text-muted-foreground">({u.role.replace(/_/g, " ")})</span></span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" className="gap-1" disabled={draft.steps.length >= 10} onClick={() => setDraft({ ...draft, steps: [...draft.steps, newStep(draft.steps.length + 1)] })}>
                <Plus className="h-4 w-4" /> Add step
              </Button>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
            <Button disabled={saving} onClick={() => draft && void run(() => saveWorkflow(draft), "Workflow saved")}>{saving ? "Saving..." : "Save workflow"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!toDelete} onOpenChange={(o) => { if (!o && !saving) setToDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {toDelete?.name}?</DialogTitle>
            <DialogDescription>
              {toDelete?.is_active ? "Documents waiting in it can then be approved by any user with access. " : ""}The approval history is kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)} disabled={saving}>Cancel</Button>
            <Button variant="destructive" disabled={saving} onClick={() => toDelete && void run(() => deleteWorkflow(toDelete.id), "Workflow deleted")}>Delete workflow</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
