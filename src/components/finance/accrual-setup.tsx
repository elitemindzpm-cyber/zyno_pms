import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertTriangle,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { FinCostCentersApi, type FinCostCenter } from "@/lib/db-finance";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { useGlAccountOptions } from "@/lib/finance/gl-account-options";
import { useFinanceStore } from "@/lib/finance/finance-store";

export type AccrualFrequency = "Monthly" | "Quarterly" | "Yearly";

export interface AccrualLine {
  id: string;
  schedule_id: string;
  line_number: number;
  posting_date: string;
  period_label: string;
  days_count: number;
  amount: number;
  description: string;
  status: "PENDING" | "POSTED" | "CANCELLED";
  voucher_id?: string | null;
  voucher_number?: string | null;
  posted_at?: string | null;
  last_error?: string | null;
}

export interface AccrualSchedule {
  id: string;
  accrual_number: string;
  setup_date: string;
  frequency: AccrualFrequency;
  period_from: string;
  period_to: string;
  total_amount: number;
  debit_account_code: string;
  debit_account_name: string;
  credit_account_code: string;
  credit_account_name: string;
  description: string;
  property_id?: string | null;
  property_name?: string | null;
  cost_center_id?: string | null;
  cost_center_label?: string | null;
  status: "ACTIVE" | "PAUSED" | "TERMINATED" | "COMPLETED";
  approval_status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  rejection_reason?: string | null;
  termination_reason?: string | null;
  created_at?: string | null;
  lines: AccrualLine[];
  summary: {
    total_count: number;
    posted_count: number;
    pending_count: number;
    due_count: number;
    posted_amount: number;
    remaining_amount: number;
    due_amount: number;
  };
}

interface PreviewLine {
  line_number: number;
  posting_date: string;
  period_label: string;
  days_count: number;
  amount: number;
  description: string;
}

interface DimensionOption {
  value: string;
  label: string;
  property_id: string | null;
  cost_center_id: string | null;
  cost_center_label: string;
}

interface PostDueResult {
  as_of_date: string;
  due_count: number;
  posted_count: number;
  failed_count: number;
  posted: Array<{ line_id: string; accrual_number: string; period_label: string; posting_date: string; amount: number; voucher_number: string }>;
  errors: Array<{ line_id: string; accrual_number: string; period_label: string; posting_date: string; error: string }>;
}

const fmtQar = (n: number) =>
  `QAR ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function formatDateDisplay(iso?: string | null): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso);
}

function ApprovalBadge({ status }: { status: AccrualSchedule["approval_status"] }) {
  if (status === "APPROVED") {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/15">
        <CheckCircle2 className="h-3 w-3 mr-1" /> Approved
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge className="bg-rose-500/15 text-rose-700 border-rose-500/30 hover:bg-rose-500/15">
        <XCircle className="h-3 w-3 mr-1" /> Rejected
      </Badge>
    );
  }
  return (
    <Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30 hover:bg-amber-500/15">
      <Clock className="h-3 w-3 mr-1" /> Pending Approval
    </Badge>
  );
}

function ScheduleStatusBadge({ status }: { status: AccrualSchedule["status"] }) {
  switch (status) {
    case "ACTIVE":
      return <Badge variant="outline" className="border-blue-500/40 text-blue-700 bg-blue-500/10">Active</Badge>;
    case "PAUSED":
      return <Badge variant="outline" className="border-amber-500/40 text-amber-700 bg-amber-500/10">Paused</Badge>;
    case "COMPLETED":
      return <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 bg-emerald-500/10">Completed</Badge>;
    case "TERMINATED":
      return <Badge variant="outline" className="border-slate-500/40 text-slate-600 bg-slate-500/10">Terminated</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

export function AccrualSetupSubModule({ role }: { role: "admin" | "prop-mgr" | "finance" | "cashier" }) {
  const canManageAccruals = role === "admin" || role === "finance";
  const { common: glOptions } = useGlAccountOptions();
  const { refreshFinanceData } = useFinanceStore();

  const todayYmd = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [schedules, setSchedules] = useState<AccrualSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Properties & Cost Centres
  const [dimensionOptions, setDimensionOptions] = useState<DimensionOption[]>([]);
  const [coaFallback, setCoaFallback] = useState<Array<{ value: string; label: string }>>([]);

  // Create Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    setup_date: todayYmd,
    frequency: "Monthly" as AccrualFrequency,
    period_from: `${todayYmd.slice(0, 4)}-01-01`,
    period_to: `${todayYmd.slice(0, 4)}-12-31`,
    total_amount: "",
    debit_account_code: "",
    credit_account_code: "",
    description: "",
    dimension_key: "",
  });
  const [previewLines, setPreviewLines] = useState<PreviewLine[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewTotalDays, setPreviewTotalDays] = useState<number>(0);

  // View Details Modal
  const [detailSchedule, setDetailSchedule] = useState<AccrualSchedule | null>(null);

  // Edit Unposted Modal
  const [editSchedule, setEditSchedule] = useState<AccrualSchedule | null>(null);
  const [editForm, setEditForm] = useState({
    debit_account_code: "",
    credit_account_code: "",
    dimension_key: "",
    description: "",
  });
  const [editLines, setEditLines] = useState<Array<{ id: string; line_number: number; posting_date: string; period_label: string; amount: string; description: string }>>([]);
  const [resplitTotal, setResplitTotal] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Reject / Terminate confirmation modal
  const [actionDialog, setActionDialog] = useState<{
    mode: "reject" | "terminate";
    schedule: AccrualSchedule;
    reason: string;
  } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Post Due Accruals Modal
  const [postDueOpen, setPostDueOpen] = useState(false);
  const [asOfDate, setAsOfDate] = useState(todayYmd);
  const [selectedDueLineIds, setSelectedDueLineIds] = useState<Record<string, boolean>>({});
  const [postingDue, setPostingDue] = useState(false);
  const [postDueResult, setPostDueResult] = useState<PostDueResult | null>(null);

  // glOptions is mutated in-place by useGlAccountOptions(), so never memoize on [glOptions] reference alone.
  const glSelectOptions = glOptions.length > 0
    ? glOptions.map((a) => ({ value: a.code, label: a.name }))
    : coaFallback;

  const loadCoaFallback = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Array<{ id: string; account_code: string; account_name: string; parent_id?: string | null; parent_account_id?: string | null }> }>("/api/accounting/coa");
      const rows = Array.isArray(res?.data) ? res.data : [];
      if (rows.length === 0) return;
      const parents = new Set(rows.flatMap((r) => [r.parent_id, r.parent_account_id]).filter(Boolean));
      const leaves = rows.filter((r) => !parents.has(r.id));
      const list = leaves.length > 0 ? leaves : rows;
      setCoaFallback(list.map((r) => ({ value: String(r.account_code), label: `${r.account_code} - ${r.account_name}` })));
    } catch {
      // useGlAccountOptions handles primary load
    }
  }, []);

  const loadDimensions = useCallback(async () => {
    try {
      const [propRes, ccList] = await Promise.all([
        db.from("properties").select("id, title, property_code, cost_center_code, cost_center_name").order("title"),
        FinCostCentersApi.fetchAll().catch(() => [] as FinCostCenter[]),
      ]);

      const props = (propRes.data as any[]) || [];
      const opts: DimensionOption[] = [];
      const matchedCcCodes = new Set<string>();
      const matchedCcNames = new Set<string>();

      for (const p of props) {
        const title = String(p.title || "").trim();
        if (!title) continue;
        const code = String(p.property_code || p.cost_center_code || "").trim();
        const ccMatch = (ccList || []).find(
          (cc) =>
            (p.cost_center_code && cc.code === p.cost_center_code) ||
            (code && cc.code === code) ||
            cc.name?.toLowerCase() === title.toLowerCase(),
        );
        if (ccMatch?.code) matchedCcCodes.add(String(ccMatch.code));
        if (ccMatch?.name) matchedCcNames.add(String(ccMatch.name).toLowerCase());
        matchedCcNames.add(title.toLowerCase());

        opts.push({
          value: `prop:${p.id}`,
          label: code ? `Property: ${title} (${code})` : `Property: ${title}`,
          property_id: String(p.id),
          cost_center_id: ccMatch?.id ? String(ccMatch.id) : null,
          cost_center_label: title,
        });
      }

      for (const cc of ccList || []) {
        const ccCode = String(cc.code || "").trim();
        const ccName = String(cc.name || "").trim();
        if (!ccName) continue;
        if (matchedCcCodes.has(ccCode) || matchedCcNames.has(ccName.toLowerCase())) continue;
        opts.push({
          value: `cc:${cc.id}`,
          label: ccCode ? `Cost Centre: ${ccName} (${ccCode})` : `Cost Centre: ${ccName}`,
          property_id: null,
          cost_center_id: String(cc.id),
          cost_center_label: ccName,
        });
      }

      opts.push({
        value: "corp:head_office",
        label: "Corporate Office / Head Office",
        property_id: null,
        cost_center_id: null,
        cost_center_label: "Corporate Office / Head Office",
      });

      setDimensionOptions(opts);
    } catch {
      setDimensionOptions([
        {
          value: "corp:head_office",
          label: "Corporate Office / Head Office",
          property_id: null,
          cost_center_id: null,
          cost_center_label: "Corporate Office / Head Office",
        },
      ]);
    }
  }, []);

  const loadSchedules = useCallback(async () => {
    if (!canManageAccruals) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ data: AccrualSchedule[] }>(`/api/accounting/accruals?as_of=${todayYmd}`);
      const list = Array.isArray(res?.data) ? res.data : [];
      setSchedules(list);
      setDetailSchedule((prev) => (prev ? list.find((s) => s.id === prev.id) || null : null));
    } catch (err: any) {
      toast.error(err?.message || "Failed to load accrual schedules");
    } finally {
      setLoading(false);
    }
  }, [canManageAccruals, todayYmd]);

  useEffect(() => {
    void loadDimensions();
    void loadCoaFallback();
    void loadSchedules();
  }, [loadDimensions, loadCoaFallback, loadSchedules]);

  // Debounced live schedule preview inside Create Modal
  useEffect(() => {
    if (!createOpen) return;
    const amt = Number(createForm.total_amount);
    if (!createForm.period_from || !createForm.period_to || !(amt > 0) || !createForm.description.trim()) {
      setPreviewLines([]);
      setPreviewError(null);
      setPreviewTotalDays(0);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{
          data: { total_days: number; lines: PreviewLine[] };
        }>("/api/accounting/accruals/preview", {
          method: "POST",
          body: JSON.stringify({
            frequency: createForm.frequency,
            period_from: createForm.period_from,
            period_to: createForm.period_to,
            total_amount: amt,
            description: createForm.description,
          }),
        });
        setPreviewLines(res.data.lines || []);
        setPreviewTotalDays(res.data.total_days || 0);
        setPreviewError(null);
      } catch (err: any) {
        setPreviewLines([]);
        setPreviewTotalDays(0);
        setPreviewError(err?.message || "Invalid schedule parameters");
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [
    createOpen,
    createForm.frequency,
    createForm.period_from,
    createForm.period_to,
    createForm.total_amount,
    createForm.description,
  ]);

  const kpis = useMemo(() => {
    let activeCount = 0;
    let pendingApprovalCount = 0;
    let dueCount = 0;
    let dueAmount = 0;
    let postedAmount = 0;
    let remainingAmount = 0;
    for (const s of schedules) {
      if (s.status === "ACTIVE") activeCount += 1;
      if (s.approval_status === "PENDING_APPROVAL" && s.status !== "TERMINATED") pendingApprovalCount += 1;
      dueCount += s.summary.due_count;
      dueAmount += s.summary.due_amount;
      postedAmount += s.summary.posted_amount;
      remainingAmount += s.summary.remaining_amount;
    }
    return { activeCount, pendingApprovalCount, dueCount, dueAmount, postedAmount, remainingAmount };
  }, [schedules]);

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((s) => {
      if (statusFilter === "PENDING_APPROVAL" && s.approval_status !== "PENDING_APPROVAL") return false;
      if (statusFilter === "APPROVED_DUE" && !(s.approval_status === "APPROVED" && s.status === "ACTIVE" && s.summary.due_count > 0)) return false;
      if (["ACTIVE", "PAUSED", "COMPLETED", "TERMINATED"].includes(statusFilter) && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.accrual_number.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.debit_account_name.toLowerCase().includes(q) ||
        s.credit_account_name.toLowerCase().includes(q) ||
        (s.cost_center_label || "").toLowerCase().includes(q)
      );
    });
  }, [schedules, statusFilter, searchQuery]);

  // All due lines as of `asOfDate` for the Post Due Accruals dialog
  const dueLinesForAsOf = useMemo(() => {
    const list: Array<{ schedule: AccrualSchedule; line: AccrualLine }> = [];
    for (const s of schedules) {
      if (s.status !== "ACTIVE" || s.approval_status !== "APPROVED") continue;
      for (const l of s.lines) {
        if (l.status === "PENDING" && l.posting_date <= asOfDate) {
          list.push({ schedule: s, line: l });
        }
      }
    }
    list.sort((a, b) => a.line.posting_date.localeCompare(b.line.posting_date) || a.line.line_number - b.line.line_number);
    return list;
  }, [schedules, asOfDate]);

  useEffect(() => {
    if (!postDueOpen) return;
    const next: Record<string, boolean> = {};
    for (const item of dueLinesForAsOf) {
      next[item.line.id] = true;
    }
    setSelectedDueLineIds(next);
  }, [postDueOpen, dueLinesForAsOf]);

  if (!canManageAccruals) {
    return (
      <Card className="border-amber-200 bg-amber-50/40">
        <CardContent className="p-8 text-center space-y-2">
          <ShieldAlert className="h-8 w-8 mx-auto text-amber-600" />
          <h3 className="text-base font-semibold">Access Restricted</h3>
          <p className="text-sm text-muted-foreground">
            Only Finance and Admin user roles are authorized to create, approve, or post recurring expense accruals.
          </p>
        </CardContent>
      </Card>
    );
  }

  async function handleCreateSubmit() {
    const dim = dimensionOptions.find((d) => d.value === createForm.dimension_key);
    if (!createForm.debit_account_code || !createForm.credit_account_code) {
      return toast.error("Please select both Debit and Credit GL accounts.");
    }
    if (createForm.debit_account_code === createForm.credit_account_code) {
      return toast.error("Debit and Credit accounts cannot be the same.");
    }
    if (!dim) {
      return toast.error("Please select a Property / Cost Centre.");
    }
    if (!createForm.description.trim()) {
      return toast.error("Please enter a description.");
    }
    if (!(Number(createForm.total_amount) > 0)) {
      return toast.error("Amount must be greater than zero.");
    }
    if (previewError) {
      return toast.error(previewError);
    }

    setCreating(true);
    try {
      const res = await apiRequest<{ data: AccrualSchedule }>("/api/accounting/accruals", {
        method: "POST",
        body: JSON.stringify({
          setup_date: createForm.setup_date,
          frequency: createForm.frequency,
          period_from: createForm.period_from,
          period_to: createForm.period_to,
          total_amount: Number(createForm.total_amount),
          debit_account_code: createForm.debit_account_code,
          credit_account_code: createForm.credit_account_code,
          description: createForm.description.trim(),
          property_id: dim.property_id,
          cost_center_id: dim.cost_center_id,
          cost_center_label: dim.cost_center_label,
        }),
      });
      toast.success(`Accrual ${res.data.accrual_number} created and submitted for approval.`);
      setCreateOpen(false);
      setCreateForm({
        setup_date: todayYmd,
        frequency: "Monthly",
        period_from: `${todayYmd.slice(0, 4)}-01-01`,
        period_to: `${todayYmd.slice(0, 4)}-12-31`,
        total_amount: "",
        debit_account_code: "",
        credit_account_code: "",
        description: "",
        dimension_key: "",
      });
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create accrual setup");
    } finally {
      setCreating(false);
    }
  }

  async function handleApprove(s: AccrualSchedule) {
    try {
      await apiRequest(`/api/accounting/accruals/${s.id}/approve`, { method: "POST", body: JSON.stringify({}) });
      toast.success(`${s.accrual_number} approved for posting.`);
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || "Failed to approve accrual");
    }
  }

  async function handlePauseResume(s: AccrualSchedule) {
    const endpoint = s.status === "ACTIVE" ? "pause" : "resume";
    try {
      await apiRequest(`/api/accounting/accruals/${s.id}/${endpoint}`, { method: "POST", body: JSON.stringify({}) });
      toast.success(`${s.accrual_number} ${endpoint === "pause" ? "paused" : "resumed"}.`);
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || `Failed to ${endpoint} accrual`);
    }
  }

  async function handleConfirmRejectOrTerminate() {
    if (!actionDialog) return;
    setSubmittingAction(true);
    try {
      await apiRequest(`/api/accounting/accruals/${actionDialog.schedule.id}/${actionDialog.mode}`, {
        method: "POST",
        body: JSON.stringify({ reason: actionDialog.reason.trim() || undefined }),
      });
      toast.success(
        actionDialog.mode === "reject"
          ? `${actionDialog.schedule.accrual_number} rejected.`
          : `${actionDialog.schedule.accrual_number} terminated; remaining unposted entries cancelled.`,
      );
      setActionDialog(null);
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || "Action failed");
    } finally {
      setSubmittingAction(false);
    }
  }

  function openEditModal(s: AccrualSchedule) {
    const matchingDim =
      dimensionOptions.find((d) => s.property_id && d.property_id === s.property_id) ||
      dimensionOptions.find((d) => s.cost_center_id && d.cost_center_id === s.cost_center_id) ||
      dimensionOptions.find((d) => s.cost_center_label && d.cost_center_label.toLowerCase() === s.cost_center_label.toLowerCase()) ||
      dimensionOptions.find((d) => d.value === "corp:head_office");

    const pending = s.lines.filter((l) => l.status === "PENDING");
    setEditSchedule(s);
    setEditForm({
      debit_account_code: s.debit_account_code,
      credit_account_code: s.credit_account_code,
      dimension_key: matchingDim?.value || "",
      description: s.description,
    });
    setEditLines(
      pending.map((l) => ({
        id: l.id,
        line_number: l.line_number,
        posting_date: l.posting_date,
        period_label: l.period_label,
        amount: String(l.amount),
        description: l.description,
      })),
    );
    setResplitTotal(String(s.summary.remaining_amount));
  }

  function handleResplitUnposted() {
    const target = Math.round((Number(resplitTotal) + Number.EPSILON) * 100) / 100;
    if (!(target > 0) || editLines.length === 0) {
      return toast.error("Enter a valid positive remaining amount to re-split.");
    }
    let allocated = 0;
    const n = editLines.length;
    const next = editLines.map((l, idx) => {
      const amt =
        idx === n - 1
          ? Math.round((target - allocated + Number.EPSILON) * 100) / 100
          : Math.round((target / n + Number.EPSILON) * 100) / 100;
      allocated = Math.round((allocated + amt + Number.EPSILON) * 100) / 100;
      return { ...l, amount: amt.toFixed(2) };
    });
    setEditLines(next);
    toast.success("Remaining balance distributed evenly with rounding adjustment on the last installment.");
  }

  async function handleSaveEdit() {
    if (!editSchedule) return;
    const dim = dimensionOptions.find((d) => d.value === editForm.dimension_key);
    if (!dim) return toast.error("Please select a Property / Cost Centre.");
    if (!editForm.debit_account_code || !editForm.credit_account_code) {
      return toast.error("Debit and Credit accounts are required.");
    }
    if (editForm.debit_account_code === editForm.credit_account_code) {
      return toast.error("Debit and Credit accounts cannot be the same.");
    }

    setSavingEdit(true);
    try {
      await apiRequest(`/api/accounting/accruals/${editSchedule.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          debit_account_code: editForm.debit_account_code,
          credit_account_code: editForm.credit_account_code,
          property_id: dim.property_id,
          cost_center_id: dim.cost_center_id,
          cost_center_label: dim.cost_center_label,
          description: editForm.description.trim(),
          lines: editLines.map((l) => ({
            id: l.id,
            posting_date: l.posting_date,
            amount: Number(l.amount),
            description: l.description.trim(),
          })),
        }),
      });
      toast.success("Unposted entries updated. Schedule returned to Pending Approval.");
      setEditSchedule(null);
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update accrual entries");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handlePostDueSubmit() {
    const selectedIds = Object.entries(selectedDueLineIds)
      .filter(([, checked]) => checked)
      .map(([id]) => id);
    if (selectedIds.length === 0) {
      return toast.error("Select at least one due accrual installment to post.");
    }

    setPostingDue(true);
    setPostDueResult(null);
    try {
      const res = await apiRequest<{ data: PostDueResult }>("/api/accounting/accruals/post-due", {
        method: "POST",
        body: JSON.stringify({
          as_of_date: asOfDate,
          line_ids: selectedIds,
        }),
      });
      setPostDueResult(res.data);
      if (res.data.posted_count > 0) {
        toast.success(`Posted ${res.data.posted_count} accrual journal voucher(s) to the General Ledger.`);
        await refreshFinanceData();
      }
      if (res.data.failed_count > 0) {
        toast.warning(`${res.data.failed_count} installment(s) could not be posted (see details).`);
      }
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.message || "Failed to post due accruals");
    } finally {
      setPostingDue(false);
    }
  }

  const selectedDueCount = dueLinesForAsOf.filter((x) => selectedDueLineIds[x.line.id]).length;
  const selectedDueTotal = dueLinesForAsOf
    .filter((x) => selectedDueLineIds[x.line.id])
    .reduce((s, x) => s + x.line.amount, 0);

  const selectedPreviewDim = dimensionOptions.find((d) => d.value === createForm.dimension_key);
  const selectedDrLabel = glSelectOptions.find((o) => o.value === createForm.debit_account_code)?.label || createForm.debit_account_code || "—";
  const selectedCrLabel = glSelectOptions.find((o) => o.value === createForm.credit_account_code)?.label || createForm.credit_account_code || "—";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Accrual Setup</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure recurring expense schedules (Monthly, Quarterly, Yearly) with month-end 30-day pro-ration, approval control, and manual GL posting.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSchedules()}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setPostDueResult(null);
              setAsOfDate(todayYmd);
              setPostDueOpen(true);
            }}
            className="gap-1.5 border border-emerald-600/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20"
          >
            <Send className="h-3.5 w-3.5" />
            Post Due Accruals
            {kpis.dueCount > 0 && (
              <Badge className="ml-1 bg-emerald-600 text-white px-1.5 py-0 text-[10px]">{kpis.dueCount}</Badge>
            )}
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="h-4 w-4" />
            New Accrual Setup
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground font-medium">Active / Pending Approval</div>
            <div className="text-2xl font-bold mt-1">
              {kpis.activeCount}
              <span className="text-xs font-normal text-amber-600 ml-2">({kpis.pendingApprovalCount} pending approval)</span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground font-medium">Due for Posting (As of Today)</div>
            <div className="text-2xl font-bold mt-1 text-emerald-600">{fmtQar(kpis.dueAmount)}</div>
            <div className="text-[11px] text-muted-foreground">{kpis.dueCount} approved installment(s) due</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground font-medium">Total Posted to GL</div>
            <div className="text-2xl font-bold mt-1">{fmtQar(kpis.postedAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground font-medium">Remaining Scheduled</div>
            <div className="text-2xl font-bold mt-1">{fmtQar(kpis.remainingAmount)}</div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "ALL", label: "All" },
            { key: "PENDING_APPROVAL", label: "Pending Approval" },
            { key: "APPROVED_DUE", label: "Approved & Due" },
            { key: "ACTIVE", label: "Active" },
            { key: "PAUSED", label: "Paused" },
            { key: "COMPLETED", label: "Completed" },
            { key: "TERMINATED", label: "Terminated" },
          ].map((tab) => (
            <Button
              key={tab.key}
              variant={statusFilter === tab.key ? "default" : "outline"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search accrual #, description, account..."
            className="pl-8 h-8 text-xs"
          />
        </div>
      </div>

      {/* Schedules Table */}
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 text-xs">
                <TableHead>Accrual #</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Freq & Period</TableHead>
                <TableHead>Debit / Credit</TableHead>
                <TableHead>Property / Cost Centre</TableHead>
                <TableHead className="text-right">Total / Posted</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-10 text-muted-foreground text-xs">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                    Loading accrual schedules...
                  </TableCell>
                </TableRow>
              ) : filteredSchedules.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-10 text-muted-foreground text-xs">
                    No accrual schedules found. Click &ldquo;New Accrual Setup&rdquo; to create one.
                  </TableCell>
                </TableRow>
              ) : (
                filteredSchedules.map((s) => (
                  <TableRow key={s.id} className="text-xs hover:bg-muted/20">
                    <TableCell className="font-mono font-semibold whitespace-nowrap">
                      <div>{s.accrual_number}</div>
                      <div className="text-[10px] text-muted-foreground">Setup: {formatDateDisplay(s.setup_date)}</div>
                    </TableCell>
                    <TableCell className="max-w-[210px]">
                      <div className="font-medium truncate" title={s.description}>{s.description}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {s.summary.posted_count} / {s.summary.total_count} posted
                        {s.summary.due_count > 0 && (
                          <span className="ml-1.5 text-emerald-600 font-semibold">• {s.summary.due_count} due</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="secondary" className="text-[10px] mb-1">{s.frequency}</Badge>
                      <div className="text-[11px] text-muted-foreground">
                        {formatDateDisplay(s.period_from)} – {formatDateDisplay(s.period_to)}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      <div className="truncate text-[11px]" title={s.debit_account_name}>
                        <span className="font-semibold text-blue-600">Dr:</span> {s.debit_account_name}
                      </div>
                      <div className="truncate text-[11px]" title={s.credit_account_name}>
                        <span className="font-semibold text-emerald-600">Cr:</span> {s.credit_account_name}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[170px]">
                      <div className="truncate font-medium" title={s.cost_center_label || ""}>
                        {s.cost_center_label || s.property_name || "—"}
                      </div>
                      {s.property_id && (
                        <div className="text-[10px] text-emerald-600">Mapped to Property P&L</div>
                      )}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="font-semibold">{fmtQar(s.total_amount)}</div>
                      <div className="text-[10px] text-muted-foreground">
                        Posted: {fmtQar(s.summary.posted_amount)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <ApprovalBadge status={s.approval_status} />
                      {s.approval_status === "REJECTED" && s.rejection_reason && (
                        <div className="text-[10px] text-rose-600 mt-1 max-w-[140px] truncate" title={s.rejection_reason}>
                          {s.rejection_reason}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <ScheduleStatusBadge status={s.status} />
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="View Schedule"
                          onClick={() => setDetailSchedule(s)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {s.status !== "TERMINATED" && s.status !== "COMPLETED" && s.approval_status !== "APPROVED" && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-700"
                              title="Approve Schedule"
                              onClick={() => void runSave(() => handleApprove(s))}
                            >
                              <FileCheck className="h-3.5 w-3.5" />
                            </Button>
                            {s.approval_status === "PENDING_APPROVAL" && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-rose-600 hover:text-rose-700"
                                title="Reject Schedule"
                                onClick={() => setActionDialog({ mode: "reject", schedule: s, reason: "" })}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </>
                        )}
                        {(s.status === "ACTIVE" || s.status === "PAUSED") && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title={s.status === "ACTIVE" ? "Pause Schedule" : "Resume Schedule"}
                            onClick={() => void runSave(() => handlePauseResume(s))}
                          >
                            {s.status === "ACTIVE" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 text-emerald-600" />}
                          </Button>
                        )}
                        {s.status !== "TERMINATED" && s.status !== "COMPLETED" && s.summary.pending_count > 0 && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Edit Remaining Unposted Entries"
                            onClick={() => openEditModal(s)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {s.status !== "TERMINATED" && s.status !== "COMPLETED" && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-rose-600 hover:text-rose-700"
                            title="Early Termination / Cancel"
                            onClick={() => setActionDialog({ mode: "terminate", schedule: s, reason: "" })}
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create New Accrual Setup Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              New Accrual Setup
            </DialogTitle>
            <DialogDescription>
              Enter the total period amount and dates. Installments use month-end dates, 30-day month pro-ration for partial months, and place any rounding difference on the last installment.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label>Date (Setup Date)</Label>
              <Input
                type="date"
                value={createForm.setup_date}
                onChange={(e) => setCreateForm((f) => ({ ...f, setup_date: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Frequency</Label>
              <Select
                value={createForm.frequency}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, frequency: v as AccrualFrequency }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Monthly">Monthly</SelectItem>
                  <SelectItem value="Quarterly">Quarterly</SelectItem>
                  <SelectItem value="Yearly">Yearly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Amount (Total for Period)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 12000"
                value={createForm.total_amount}
                onChange={(e) => setCreateForm((f) => ({ ...f, total_amount: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Period From</Label>
              <Input
                type="date"
                value={createForm.period_from}
                onChange={(e) => setCreateForm((f) => ({ ...f, period_from: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Period To</Label>
              <Input
                type="date"
                value={createForm.period_to}
                onChange={(e) => setCreateForm((f) => ({ ...f, period_to: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Property / Cost Centre</Label>
              <SearchableSelect
                options={dimensionOptions.map((d) => ({ value: d.value, label: d.label }))}
                value={createForm.dimension_key}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, dimension_key: v }))}
                placeholder="Select Property or Cost Centre..."
              />
            </div>

            <div className="space-y-1.5 md:col-span-1">
              <Label>Debit Account (Expense)</Label>
              <SearchableSelect
                options={glSelectOptions}
                value={createForm.debit_account_code}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, debit_account_code: v }))}
                placeholder="Select Debit GL Account..."
              />
            </div>
            <div className="space-y-1.5 md:col-span-1">
              <Label>Credit Account (Accrued / Payable)</Label>
              <SearchableSelect
                options={glSelectOptions}
                value={createForm.credit_account_code}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, credit_account_code: v }))}
                placeholder="Select Credit GL Account..."
              />
            </div>
            <div className="space-y-1.5 md:col-span-1">
              <Label>Description</Label>
              <Input
                placeholder="e.g. Monthly Rent for OA20"
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
              />
              <p className="text-[10px] text-muted-foreground">Period suffix (e.g. – Jan 2027) is appended automatically.</p>
            </div>
          </div>

          {/* Live Schedule Preview */}
          <div className="border rounded-lg overflow-hidden mt-2">
            <div className="px-3 py-2 bg-muted/40 border-b flex items-center justify-between text-xs">
              <span className="font-semibold">Schedule Preview ({previewLines.length} entries, {previewTotalDays} pro-rata days on 30-day basis)</span>
              {previewLines.length > 0 && (
                <span className="font-semibold text-emerald-700">
                  Total: {fmtQar(previewLines.reduce((s, l) => s + l.amount, 0))}
                </span>
              )}
            </div>
            {previewError ? (
              <div className="p-4 text-xs text-rose-600 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {previewError}
              </div>
            ) : previewLines.length === 0 ? (
              <div className="p-4 text-xs text-muted-foreground text-center">
                Fill in Period From, Period To, Amount, and Description to preview generated entries.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="text-[11px] bg-muted/20">
                      <TableHead className="w-10">#</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Days</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Debit</TableHead>
                      <TableHead>Credit</TableHead>
                      <TableHead>Cost Centre</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewLines.map((line) => (
                      <TableRow key={line.line_number} className="text-[11px]">
                        <TableCell>{line.line_number}</TableCell>
                        <TableCell className="font-mono whitespace-nowrap">{formatDateDisplay(line.posting_date)}</TableCell>
                        <TableCell>{line.description}</TableCell>
                        <TableCell className="text-right">{line.days_count}</TableCell>
                        <TableCell className="text-right font-semibold">{line.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                        <TableCell className="max-w-[130px] truncate" title={selectedDrLabel}>{selectedDrLabel}</TableCell>
                        <TableCell className="max-w-[130px] truncate" title={selectedCrLabel}>{selectedCrLabel}</TableCell>
                        <TableCell className="max-w-[130px] truncate">{selectedPreviewDim?.cost_center_label || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button onClick={() => void runSave(() => handleCreateSubmit())} disabled={creating || previewLines.length === 0}>
              {creating && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Save &amp; Submit for Approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Schedule Detail Dialog */}
      <Dialog open={Boolean(detailSchedule)} onOpenChange={(o) => !o && setDetailSchedule(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          {detailSchedule && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span>{detailSchedule.accrual_number}</span>
                  <ApprovalBadge status={detailSchedule.approval_status} />
                  <ScheduleStatusBadge status={detailSchedule.status} />
                </DialogTitle>
                <DialogDescription>
                  {detailSchedule.description} • {detailSchedule.frequency} ({formatDateDisplay(detailSchedule.period_from)} – {formatDateDisplay(detailSchedule.period_to)})
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs border rounded-lg p-3 bg-muted/20">
                <div>
                  <div className="text-muted-foreground">Debit</div>
                  <div className="font-medium">{detailSchedule.debit_account_name}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Credit</div>
                  <div className="font-medium">{detailSchedule.credit_account_name}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Property / Cost Centre</div>
                  <div className="font-medium">{detailSchedule.cost_center_label || "—"}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Total / Remaining</div>
                  <div className="font-semibold">
                    {fmtQar(detailSchedule.total_amount)} / {fmtQar(detailSchedule.summary.remaining_amount)}
                  </div>
                </div>
              </div>

              <div className="border rounded-lg overflow-hidden max-h-80 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs bg-muted/40">
                      <TableHead>#</TableHead>
                      <TableHead>Month-End Date</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Days</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Voucher # / Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detailSchedule.lines.map((l) => (
                      <TableRow key={l.id} className="text-xs">
                        <TableCell>{l.line_number}</TableCell>
                        <TableCell className="font-mono whitespace-nowrap">{formatDateDisplay(l.posting_date)}</TableCell>
                        <TableCell>{l.description}</TableCell>
                        <TableCell className="text-right">{l.days_count}</TableCell>
                        <TableCell className="text-right font-semibold">{fmtQar(l.amount)}</TableCell>
                        <TableCell>
                          {l.status === "POSTED" ? (
                            <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30">Posted</Badge>
                          ) : l.status === "CANCELLED" ? (
                            <Badge variant="outline" className="text-slate-500">Cancelled</Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-700 border-amber-400">Pending</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-[11px]">
                          {l.voucher_number ? (
                            <span className="font-mono text-emerald-700">{l.voucher_number}</span>
                          ) : l.last_error ? (
                            <span className="text-rose-600">{l.last_error}</span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <DialogFooter className="flex-wrap gap-2">
                {detailSchedule.status !== "TERMINATED" && detailSchedule.status !== "COMPLETED" && detailSchedule.approval_status !== "APPROVED" && (
                  <>
                    <Button variant="outline" className="text-rose-600" onClick={() => setActionDialog({ mode: "reject", schedule: detailSchedule, reason: "" })}>
                      Reject
                    </Button>
                    <Button onClick={() => void runSave(() => handleApprove(detailSchedule))}>
                      <FileCheck className="h-4 w-4 mr-1.5" /> Approve Schedule
                    </Button>
                  </>
                )}
                {detailSchedule.status !== "TERMINATED" && detailSchedule.status !== "COMPLETED" && detailSchedule.summary.pending_count > 0 && (
                  <Button variant="outline" onClick={() => { setDetailSchedule(null); openEditModal(detailSchedule); }}>
                    <Pencil className="h-4 w-4 mr-1.5" /> Edit Unposted Entries
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setDetailSchedule(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Remaining Unposted Entries Dialog */}
      <Dialog open={Boolean(editSchedule)} onOpenChange={(o) => !o && setEditSchedule(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          {editSchedule && (
            <>
              <DialogHeader>
                <DialogTitle>Edit Remaining Unposted Entries — {editSchedule.accrual_number}</DialogTitle>
                <DialogDescription>
                  Already posted installments remain locked. Saving edits to unposted entries returns this schedule to Pending Approval before posting.
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs py-1">
                <div className="space-y-1.5">
                  <Label>Debit Account</Label>
                  <SearchableSelect
                    options={glSelectOptions}
                    value={editForm.debit_account_code}
                    onValueChange={(v) => setEditForm((f) => ({ ...f, debit_account_code: v }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Credit Account</Label>
                  <SearchableSelect
                    options={glSelectOptions}
                    value={editForm.credit_account_code}
                    onValueChange={(v) => setEditForm((f) => ({ ...f, credit_account_code: v }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Property / Cost Centre</Label>
                  <SearchableSelect
                    options={dimensionOptions.map((d) => ({ value: d.value, label: d.label }))}
                    value={editForm.dimension_key}
                    onValueChange={(v) => setEditForm((f) => ({ ...f, dimension_key: v }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Base Description</Label>
                  <Input
                    value={editForm.description}
                    onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2 border rounded-lg p-3 bg-muted/20 text-xs">
                <div className="space-y-1">
                  <Label className="text-[11px]">Quick Re-split Remaining Unposted Amount (QAR)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    className="h-8 w-48"
                    value={resplitTotal}
                    onChange={(e) => setResplitTotal(e.target.value)}
                  />
                </div>
                <Button size="sm" variant="outline" className="h-8" onClick={handleResplitUnposted}>
                  Distribute Across {editLines.length} Unposted Rows
                </Button>
                <div className="ml-auto font-semibold">
                  Edited Unposted Sum: {fmtQar(editLines.reduce((s, l) => s + (Number(l.amount) || 0), 0))}
                </div>
              </div>

              <div className="border rounded-lg overflow-hidden max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs bg-muted/30">
                      <TableHead className="w-10">#</TableHead>
                      <TableHead>Period</TableHead>
                      <TableHead className="w-36">Posting Date</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="w-32 text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {editLines.map((line, idx) => (
                      <TableRow key={line.id} className="text-xs">
                        <TableCell>{line.line_number}</TableCell>
                        <TableCell className="whitespace-nowrap">{line.period_label}</TableCell>
                        <TableCell>
                          <Input
                            type="date"
                            className="h-7 text-xs"
                            value={line.posting_date}
                            onChange={(e) =>
                              setEditLines((prev) => prev.map((x, i) => (i === idx ? { ...x, posting_date: e.target.value } : x)))
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            className="h-7 text-xs"
                            value={line.description}
                            onChange={(e) =>
                              setEditLines((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            min="0.01"
                            className="h-7 text-xs text-right"
                            value={line.amount}
                            onChange={(e) =>
                              setEditLines((prev) => prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setEditSchedule(null)} disabled={savingEdit}>Cancel</Button>
                <Button onClick={() => void runSave(() => handleSaveEdit())} disabled={savingEdit}>
                  {savingEdit && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  Save Changes
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Reject / Early Termination Dialog */}
      <Dialog open={Boolean(actionDialog)} onOpenChange={(o) => !o && setActionDialog(null)}>
        <DialogContent className="max-w-md">
          {actionDialog && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {actionDialog.mode === "reject" ? "Reject Accrual Schedule" : "Early Termination / Cancel Schedule"}
                </DialogTitle>
                <DialogDescription>
                  {actionDialog.mode === "reject"
                    ? `Provide a reason for rejecting ${actionDialog.schedule.accrual_number}.`
                    : `Terminating ${actionDialog.schedule.accrual_number} will cancel all remaining unposted entries. Already posted Journal Vouchers remain in the GL.`}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 py-2">
                <Label className="text-xs">Reason</Label>
                <Textarea
                  rows={3}
                  placeholder={actionDialog.mode === "reject" ? "Reason for rejection..." : "Reason for early termination..."}
                  value={actionDialog.reason}
                  onChange={(e) => setActionDialog((prev) => (prev ? { ...prev, reason: e.target.value } : null))}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setActionDialog(null)} disabled={submittingAction}>Cancel</Button>
                <Button variant="destructive" onClick={() => void runSave(() => handleConfirmRejectOrTerminate())} disabled={submittingAction}>
                  {submittingAction && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  {actionDialog.mode === "reject" ? "Confirm Reject" : "Confirm Termination"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Post Due Accruals Dialog */}
      <Dialog open={postDueOpen} onOpenChange={setPostDueOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-emerald-600" />
              Post Due Accruals
            </DialogTitle>
            <DialogDescription>
              Select an As-Of Date to find all Approved &amp; Active installments due up to that month-end and post them as Journal Vouchers to the General Ledger.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-end justify-between gap-4 border rounded-lg p-3 bg-muted/20 text-xs">
            <div className="space-y-1">
              <Label>Post Due Entries Up To (As-Of Date)</Label>
              <Input
                type="date"
                className="h-8 w-44"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
              />
            </div>
            <div className="text-right">
              <div className="text-muted-foreground">Selected for Posting</div>
              <div className="text-base font-bold text-emerald-700">
                {selectedDueCount} installment(s) • {fmtQar(selectedDueTotal)}
              </div>
            </div>
          </div>

          {postDueResult && (
            <div className={`p-3 rounded-lg border text-xs space-y-1 ${postDueResult.failed_count > 0 ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"}`}>
              <div className="font-semibold">
                Posted: {postDueResult.posted_count} • Failed: {postDueResult.failed_count}
              </div>
              {postDueResult.posted.map((p) => (
                <div key={p.line_id} className="text-emerald-800">
                  ✓ {p.accrual_number} ({p.period_label}) → Voucher <span className="font-mono font-semibold">{p.voucher_number}</span> ({fmtQar(p.amount)})
                </div>
              ))}
              {postDueResult.errors.map((err) => (
                <div key={err.line_id} className="text-rose-700">
                  ✕ {err.accrual_number} ({err.period_label}, {formatDateDisplay(err.posting_date)}): {err.error}
                </div>
              ))}
            </div>
          )}

          <div className="border rounded-lg overflow-hidden max-h-72 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="text-xs bg-muted/40">
                  <TableHead className="w-10">
                    <Checkbox
                      checked={dueLinesForAsOf.length > 0 && selectedDueCount === dueLinesForAsOf.length}
                      onCheckedChange={(checked) => {
                        const next: Record<string, boolean> = {};
                        for (const item of dueLinesForAsOf) next[item.line.id] = Boolean(checked);
                        setSelectedDueLineIds(next);
                      }}
                    />
                  </TableHead>
                  <TableHead>Accrual #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Property / Cost Centre</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dueLinesForAsOf.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                      No approved active accruals are due on or before {formatDateDisplay(asOfDate)}.
                    </TableCell>
                  </TableRow>
                ) : (
                  dueLinesForAsOf.map(({ schedule, line }) => (
                    <TableRow key={line.id} className="text-xs">
                      <TableCell>
                        <Checkbox
                          checked={Boolean(selectedDueLineIds[line.id])}
                          onCheckedChange={(checked) =>
                            setSelectedDueLineIds((prev) => ({ ...prev, [line.id]: Boolean(checked) }))
                          }
                        />
                      </TableCell>
                      <TableCell className="font-mono font-semibold">{schedule.accrual_number}</TableCell>
                      <TableCell className="font-mono whitespace-nowrap">{formatDateDisplay(line.posting_date)}</TableCell>
                      <TableCell>
                        <div>{line.description}</div>
                        <div className="text-[10px] text-muted-foreground">
                          Dr {schedule.debit_account_code} / Cr {schedule.credit_account_code}
                        </div>
                      </TableCell>
                      <TableCell>{schedule.cost_center_label || "—"}</TableCell>
                      <TableCell className="text-right font-semibold">{fmtQar(line.amount)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPostDueOpen(false)} disabled={postingDue}>
              Close
            </Button>
            <Button
              onClick={() => void runSave(() => handlePostDueSubmit())}
              disabled={postingDue || selectedDueCount === 0}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {postingDue && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              Post {selectedDueCount} Due Accrual(s)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
