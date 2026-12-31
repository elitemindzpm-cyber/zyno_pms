// src/lib/access-api.ts
// Calls for user-based access and approval workflows (server/routes/access.ts).
import { request } from "@/lib/api-client";

export type StaffUser = { id: string; email: string | null; name: string; role: string; allowed_keys: string[] | null; can_approve: boolean };
export type DocumentType = "PURCHASE_REQUEST" | "PURCHASE_ORDER";
export type WorkflowStep = { id?: string; name: string; approver_ids: string[]; min_amount: number };
export type Workflow = { id: string; name: string; document_type: DocumentType; is_active: boolean; steps: WorkflowStep[] };
export type DocumentApproval = { step: number; steps: number; step_name: string; waiting_for: string; can_decide: boolean };
export type ApprovalState = { workflow: { id: string; name: string } | null; documents: Record<string, DocumentApproval> };
export type ApprovalEntry = { step_name: string; decision: string; by: string; comment: string | null; at: string; amount: number };

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await request<{ data: T }>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return res.data;
}

export const fetchMyAccess = () => call<{ allowed_keys: string[] | null }>("/api/access/me");
export const fetchStaffAccess = () => call<StaffUser[]>("/api/access/users");
export const saveUserAccess = (userId: string, allowed_keys: string[] | null) =>
  call<{ allowed_keys: string[] | null }>(`/api/access/users/${userId}`, "PUT", { allowed_keys });

export const fetchWorkflows = () => call<Workflow[]>("/api/workflows");
export const saveWorkflow = (wf: Omit<Workflow, "id"> & { id?: string }) =>
  call<Workflow>(wf.id ? `/api/workflows/${wf.id}` : "/api/workflows", wf.id ? "PUT" : "POST", wf);
export const deleteWorkflow = (id: string) => call<{ deleted: boolean }>(`/api/workflows/${id}`, "DELETE");

export const fetchApprovalState = (type: DocumentType) => call<ApprovalState>(`/api/workflows/documents/${type}`);
export const fetchApprovalHistory = (type: DocumentType, id: string) => call<ApprovalEntry[]>(`/api/workflows/documents/${type}/${id}/history`);
export const decideDocument = (type: DocumentType, id: string, action: "approve" | "reject", comment?: string) =>
  call<{ doc_number: string; status: string; waiting_for: string | null }>(`/api/workflows/documents/${type}/${id}/${action}`, "POST", { comment });
