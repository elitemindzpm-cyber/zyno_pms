// Where goods are for or going to: a property, or a warehouse / local store.
// Stores are kept with the organisation's settings (app store), so the list is shared by every user.
import { useState } from "react";
import { Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { kvStore } from "@/lib/kv-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";

const STORES_KEY = "proc_stores";
export const DEFAULT_STORE = "Main Facility Stores";
/** A line with no property or named store is bought into stock: it lands in Stock in Hand, not on a building. */
export const VIRTUAL_STORE = "Virtual Store (Stock in Hand)";
const STORE_PREFIX = "Store: ";

export function loadStores(): string[] {
  let saved: string[] = [];
  try {
    const parsed = JSON.parse(kvStore.getItem(STORES_KEY) || "[]");
    if (Array.isArray(parsed)) saved = parsed.map(String);
  } catch { /* unreadable list: fall back to the default store */ }
  return [DEFAULT_STORE, ...saved.filter((s) => s && s !== DEFAULT_STORE)];
}

/** "01 - Main Facility Stores": a store's number is its place in the list, and appears in its GRN numbers. */
export function storeLabel(name: string, stores = loadStores()): string {
  const at = stores.findIndex((s) => s.toLowerCase() === name.trim().toLowerCase());
  return at < 0 ? name : `${String(at + 1).padStart(2, "0")} - ${name}`;
}

/** Store named on an order or receipt line. The server writes it to the line remarks as "Store: <name>". */
export function storeOf(remarks?: string | null): string {
  const r = String(remarks || "");
  return r.startsWith(STORE_PREFIX) ? r.slice(STORE_PREFIX.length).split("\n")[0].trim() : "";
}

const ADD = "__add__";
const NONE = "none";

/** Property or store picker. With storesOnly it lists just the stores (used when goods are received). */
export function LocationSelect({ propertyId = "", storeName = "", properties = [], storesOnly = false, onChange }: {
  propertyId?: string;
  storeName?: string;
  properties?: Array<{ id: string; title: string }>;
  storesOnly?: boolean;
  onChange: (next: { propertyId: string; storeName: string }) => void;
}) {
  const [stores, setStores] = useState<string[]>(loadStores);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const shown = storeName && !stores.includes(storeName) ? [...stores, storeName] : stores;

  function addStore() {
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const current = loadStores();
    const existing = current.find((s) => s.toLowerCase() === clean.toLowerCase());
    if (!existing) {
      kvStore.setItem(STORES_KEY, JSON.stringify([...current, clean]));
      toast.success(`${clean} added to warehouses and stores.`);
    }
    setStores(loadStores());
    onChange({ propertyId: "", storeName: existing || clean });
    setName("");
    setAdding(false);
  }

  return (
    <>
      <Select
        value={storeName ? `store:${storeName}` : propertyId || (storesOnly ? "" : NONE)}
        onValueChange={(v) => {
          if (v === ADD) setAdding(true);
          else if (v.startsWith("store:")) onChange({ propertyId: "", storeName: v.slice(6) });
          else onChange({ propertyId: v === NONE ? "" : v, storeName: "" });
        }}
      >
        <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select warehouse / store" /></SelectTrigger>
        <SelectContent>
          {!storesOnly && <SelectItem value={NONE}>{VIRTUAL_STORE}</SelectItem>}
          <SelectGroup>
            <SelectLabel className="text-[11px]">Warehouses / stores</SelectLabel>
            {shown.map((s) => <SelectItem key={s} value={`store:${s}`}>{storeLabel(s, stores)}</SelectItem>)}
            <SelectItem value={ADD}><span className="flex items-center gap-1.5 text-primary"><Plus className="h-3 w-3" /> Add warehouse / store</span></SelectItem>
          </SelectGroup>
          {!storesOnly && (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel className="text-[11px]">Properties</SelectLabel>
                {properties.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
              </SelectGroup>
            </>
          )}
        </SelectContent>
      </Select>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base"><Warehouse className="h-4 w-4" /> Add warehouse / store</DialogTitle>
            <DialogDescription className="text-xs">It becomes available to everyone on requests, orders and receipts.</DialogDescription>
          </DialogHeader>
          <Input autoFocus maxLength={80} value={name} placeholder="Warehouse or store name" aria-label="Warehouse or store name"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addStore(); } }} />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
            <Button size="sm" onClick={addStore} disabled={!name.trim()}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
