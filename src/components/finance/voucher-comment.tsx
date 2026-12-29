// Comments on invoices and vouchers, and the letterhead for their printed copies.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { request as apiRequest } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getDocumentBranding } from "@/lib/document-branding";
import { AL_AMEEN_PAGE1_HEADER_BASE64 } from "@/lib/header-banner-base64";

/**
 * The comment stored at `path` (null = no comment possible). `available` stays false when the record is not found,
 * so no editor is offered for something that cannot be saved.
 */
export function useSavedComment(path: string | null) {
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [available, setAvailable] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSaved("");
    setDraft("");
    setAvailable(false);
    if (!path) return;
    let current = true;
    apiRequest(path.includes("/entry/") ? path.replace(/\/comment$/, "") : path)
      .then((res: any) => {
        if (!current) return;
        setSaved(res?.data?.comment || "");
        setDraft(res?.data?.comment || "");
        setAvailable(true);
      })
      .catch(() => { /* record not in the ledger: no comment */ });
    return () => { current = false; };
  }, [path]);

  const save = useCallback(async () => {
    if (!path) return;
    setSaving(true);
    try {
      await apiRequest(path, { method: "POST", body: JSON.stringify({ comment: draft.trim() }) } as any);
      setSaved(draft.trim());
      toast.success("Comment saved");
    } catch (e: any) {
      toast.error(e?.message || "Could not save the comment");
    } finally {
      setSaving(false);
    }
  }, [path, draft]);

  return { saved, draft, setDraft, available, saving, save };
}

export const voucherCommentPath = (key?: string | null) => (key ? `/api/accounting/entry/${encodeURIComponent(key)}/comment` : null);
export const arCommentPath = (invoiceNo?: string | null) => (invoiceNo ? `/api/accounting/ar-invoices/${encodeURIComponent(invoiceNo)}/comment` : null);

type CommentState = ReturnType<typeof useSavedComment>;

/** The comment as it appears on the printed document. */
export function CommentBlock({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="border rounded-lg p-3 text-xs">
      <p className="font-semibold text-muted-foreground uppercase text-[10px]">Comment</p>
      <p className="whitespace-pre-wrap text-foreground">{text}</p>
    </div>
  );
}

export function CommentEditor({ comment, className = "" }: { comment: CommentState; className?: string }) {
  if (!comment.available) return null;
  return (
    <div className={`flex gap-2 items-start print:hidden ${className}`}>
      <Textarea
        className="min-h-[48px] text-xs"
        maxLength={1000}
        placeholder="Add a comment to print on this document"
        value={comment.draft}
        onChange={(e) => comment.setDraft(e.target.value)}
      />
      <Button size="sm" variant="outline" disabled={comment.saving || comment.draft.trim() === comment.saved} onClick={() => void comment.save()}>
        {comment.saving ? "Saving…" : "Save Comment"}
      </Button>
    </div>
  );
}

/** The company letterhead, shown only on the printed copy. */
export function PrintLetterhead() {
  const branding = getDocumentBranding();
  return <img alt="" className="hidden print:block w-full max-h-28 object-contain mb-2" src={branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64} />;
}
