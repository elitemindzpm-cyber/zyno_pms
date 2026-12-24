import React, { useRef } from "react";
import Barcode from "react-barcode";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type BarcodeLabel = { code: string; name: string; location?: string };

/** Next free tag in the AST-0001 series. */
export function nextAssetTag(existing: Array<string | null | undefined>): string {
  const max = existing.reduce((m, c) => {
    const hit = String(c || "").match(/^AST-(\d+)$/i);
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `AST-${String(max + 1).padStart(4, "0")}`;
}

/** Preview and print barcode labels (Code 128) for one asset or a whole list. */
export function AssetBarcodeDialog({ labels, onClose }: { labels: BarcodeLabel[]; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  // Code 128 holds plain characters only.
  const printable = labels.filter((l) => /^[\x20-\x7E]+$/.test(l.code));

  function print() {
    const w = window.open("", "_blank", "width=800,height=700");
    if (!w) { toast.error("Allow pop-ups to print the barcodes"); return; }
    w.document.write(`<!doctype html><html><head><title>Asset barcodes</title><style>
      @page{margin:8mm}body{font-family:Arial,sans-serif;margin:0}
      .sheet{display:flex;flex-wrap:wrap;gap:4mm}
      .label{width:60mm;border:1px dashed #999;padding:2mm;text-align:center;break-inside:avoid;box-sizing:border-box}
      .label svg{max-width:100%;height:auto}.name{font-size:9pt;font-weight:bold;overflow:hidden}.loc{font-size:8pt;color:#444}
    </style></head><body><div class="sheet">${sheet.current?.innerHTML || ""}</div></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <Dialog open={labels.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Asset barcode{labels.length > 1 ? `s (${printable.length})` : ""}</DialogTitle>
          <DialogDescription>
            Scan the label to read the asset tag.
            {printable.length < labels.length ? ` ${labels.length - printable.length} tag(s) left out: a barcode needs plain English letters, digits or symbols.` : ""}
          </DialogDescription>
        </DialogHeader>
        <div ref={sheet} className="flex flex-wrap gap-3 justify-center">
          {printable.map((l, i) => (
            <div key={`${l.code}-${i}`} className="label w-[230px] rounded border bg-white p-2 text-center text-black [&_svg]:mx-auto [&_svg]:max-w-full [&_svg]:h-auto">
              <div className="name truncate text-xs font-semibold">{l.name}</div>
              <Barcode value={l.code} format="CODE128" width={1.6} height={48} fontSize={13} margin={4} />
              {l.location && <div className="loc truncate text-[10px]">{l.location}</div>}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
          <Button size="sm" onClick={print} disabled={!printable.length}><Printer className="mr-1.5 h-3.5 w-3.5" /> Print</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
