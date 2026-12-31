import { useEffect, useState, useCallback, useMemo } from "react";
import { useSearch } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Plus, Trash2, Pencil, Search, Users, Package, Building2, DoorOpen, FileSignature, ShieldCheck
} from "lucide-react";
import {
  DYNAMIC_MASTERS_UPDATED_EVENT,
  DynamicMastersService,
  MASTER_DEFINITIONS,
  MasterEntry,
  MasterGroupDefinition,
} from "@/lib/dynamic-masters-service";
import { HrmsMastersApi } from "@/lib/hrmsMastersService";
import { toast } from "sonner";

export interface MastersModuleProps {
  role: "admin";
}

/** Fallback in case the Roles master has not been seeded yet */
const FALLBACK_ROLES = [
  "Admin", "Executive", "Manager", "HR", "Finance",
  "Sales", "Operations", "Procurement", "IT",
  "Maintenance", "Customer Service", "Legal", "Compliance",
];

const NAV_GROUPS = [
  {
    label: "HR & Employee Masters",
    icon: Users,
    color: "text-blue-500",
    bg: "bg-blue-500/10",
    items: MASTER_DEFINITIONS.filter(m => m.category === "Employee").map(m => ({
      key: m.key,
      label: m.label,
    })),
  },
  {
    label: "Asset Masters",
    icon: Package,
    color: "text-emerald-500",
    bg: "bg-emerald-500/10",
    items: MASTER_DEFINITIONS.filter(m => m.category === "Asset").map(m => ({
      key: m.key,
      label: m.label,
    })),
  },
  {
    label: "Property Masters",
    icon: Building2,
    color: "text-amber-500",
    bg: "bg-amber-500/10",
    items: MASTER_DEFINITIONS.filter(m => m.category === "Property").map(m => ({
      key: m.key,
      label: m.label,
    })),
  },
  {
    label: "Unit Masters",
    icon: DoorOpen,
    color: "text-purple-500",
    bg: "bg-purple-500/10",
    items: MASTER_DEFINITIONS.filter(m => m.category === "Unit").map(m => ({
      key: m.key,
      label: m.label,
    })),
  },
  {
    label: "Customer & Lease Masters",
    icon: FileSignature,
    color: "text-teal-500",
    bg: "bg-teal-500/10",
    items: MASTER_DEFINITIONS.filter(m => m.category === "Lease").map(m => ({
      key: m.key,
      label: m.label,
    })),
  },
];

interface DynamicMasterPanelProps {
  definition: MasterGroupDefinition;
  items: MasterEntry[];
  isMandatory: boolean;
  /** List of role names available for assignment — sourced from the Roles master */
  availableRoles: string[];
  /** Values of the parent master, when this master has one (e.g. categories for subcategories) */
  parentOptions: string[];
  onToggleMandatory: (val: boolean) => void;
  onAdd: (name: string, roles: string[], parent: string) => void;
  onEdit: (id: string, name: string, roles: string[], parent: string) => void;
  onDelete: (id: string) => void;
}

function DynamicMasterPanel({
  definition,
  items,
  isMandatory,
  availableRoles,
  parentOptions,
  onToggleMandatory,
  onAdd,
  onEdit,
  onDelete,
}: DynamicMasterPanelProps) {
  const [search, setSearch] = useState("");
  const [showDialog, setShowDialog] = useState(false);
  const [editItem, setEditItem] = useState<MasterEntry | null>(null);
  const [value, setValue] = useState("");
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);

  const [parent, setParent] = useState("");

  const supportsRoles = !!definition.supportsRoles;
  const parentLabel = MASTER_DEFINITIONS.find(d => d.key === definition.parentKey)?.label;
  const canSave = !!value.trim() && (!parentLabel || !!parent);
  const roleOptions = availableRoles.length > 0 ? availableRoles : FALLBACK_ROLES;

  const filtered = items.filter(i =>
    i.name.toLowerCase().includes(search.toLowerCase())
  );

  function openAdd() {
    setEditItem(null);
    setValue("");
    setSelectedRoles([]);
    setParent("");
    setShowDialog(true);
  }

  function openEdit(item: MasterEntry) {
    setEditItem(item);
    setValue(item.name);
    setSelectedRoles(item.extra?.roles ?? []);
    setParent(item.extra?.category ?? "");
    setShowDialog(true);
  }

  function toggleRole(role: string) {
    setSelectedRoles(prev =>
      prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]
    );
  }

  function handleSave() {
    if (!canSave) return;
    try {
      if (editItem) {
        onEdit(editItem.id, value.trim(), selectedRoles, parent);
        toast.success(`Updated "${value.trim()}" in ${definition.label}`);
      } else {
        onAdd(value.trim(), selectedRoles, parent);
        toast.success(`Added "${value.trim()}" to ${definition.label}`);
      }
      setShowDialog(false);
    } catch (err: any) {
      toast.error(err.message || "Operation failed");
    }
  }

  function handleDelete(id: string, name: string) {
    if (!confirm(`Delete "${name}" from ${definition.label}?`)) return;
    try {
      onDelete(id);
      toast.success(`Deleted "${name}"`);
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4 pb-4 border-b">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold">{definition.label} Master</h2>
            <Badge variant="outline" className="text-xs">
              {items.length} Options Configured
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Category: <span className="font-semibold text-foreground">{definition.category}</span> — Synchronized with Excel upload &amp; manual dropdowns.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-muted/40 p-2 px-3 rounded-lg border">
          <div className="flex flex-col">
            <span className="text-xs font-semibold">Mandatory Field</span>
            <span className="text-[10px] text-muted-foreground">Require value during creation</span>
          </div>
          <Switch
            checked={isMandatory}
            onCheckedChange={(checked) => {
              onToggleMandatory(checked);
              toast.success(`${definition.label} is now ${checked ? "Mandatory" : "Optional"}`);
            }}
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="relative sm:flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={`Search ${definition.label}...`}
            className="pl-9"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <Button size="sm" className="gap-2 bg-teal-600 hover:bg-teal-700 text-white" onClick={openAdd}>
          <Plus className="h-4 w-4" /> Add New {definition.label}
        </Button>
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          {search ? "No matches found." : "No master options configured yet."}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {filtered.map(item => {
            const roles: string[] = item.extra?.roles ?? [];
            return (
              <div
                key={item.id}
                className="flex items-start justify-between px-3.5 py-2.5 rounded-lg border bg-card hover:bg-muted/40 transition-colors group"
              >
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-sm font-medium">{item.name}</span>
                  {parentLabel && item.extra?.category && (
                    <span className="text-[11px] text-muted-foreground">{item.extra.category}</span>
                  )}
                  {supportsRoles && roles.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {roles.map(r => (
                        <span
                          key={r}
                          className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 font-medium"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-2 mt-0.5">
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(item)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    onClick={() => handleDelete(item.id, item.name)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editItem ? `Edit ${definition.label}` : `Add New ${definition.label}`}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {parentLabel && (
              <div className="space-y-1.5">
                <Label>{parentLabel}</Label>
                <Select value={parent} onValueChange={setParent}>
                  <SelectTrigger>
                    <SelectValue placeholder={parentOptions.length ? `Select ${parentLabel.toLowerCase()}...` : `Add an ${parentLabel.toLowerCase()} first`} />
                  </SelectTrigger>
                  <SelectContent>
                    {parentOptions.map(option => (
                      <SelectItem key={option} value={option}>{option}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>{definition.label} Name / Value</Label>
              <Input
                placeholder={`Enter ${definition.label.toLowerCase()} value...`}
                value={value}
                onChange={e => setValue(e.target.value)}
                onKeyDown={e => !supportsRoles && e.key === "Enter" && handleSave()}
                autoFocus
              />
            </div>

            {supportsRoles && (
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Assign Roles
                  <span className="text-muted-foreground font-normal text-xs">(select all that apply)</span>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {roleOptions.map(role => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole(role)}
                      className={`text-[11px] px-2.5 py-1 rounded-full border font-medium transition-all ${
                        selectedRoles.includes(role)
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-muted text-muted-foreground border-border hover:border-emerald-400 hover:text-emerald-700"
                      }`}
                    >
                      {selectedRoles.includes(role) ? "✓ " : ""}{role}
                    </button>
                  ))}
                </div>
                {selectedRoles.length > 0 && (
                  <p className="text-[11px] text-emerald-700 font-medium">
                    Selected: {selectedRoles.join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={!canSave} className="bg-teal-600 hover:bg-teal-700 text-white">
              {editItem ? "Update" : "Add to Master"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function MastersModule({ role }: MastersModuleProps) {
  const searchParams = useSearch({ strict: false }) as Record<string, any>;
  const activeKey = searchParams.tab || "gender";

  const [items, setItems] = useState<MasterEntry[]>([]);
  const [isMandatory, setIsMandatory] = useState<boolean>(false);
  const [roleMasterItems, setRoleMasterItems] = useState<MasterEntry[]>([]);

  const activeDef = MASTER_DEFINITIONS.find(d => d.key === activeKey) || MASTER_DEFINITIONS[0];

  const refreshActive = useCallback(() => {
    if (activeDef) {
      setItems(DynamicMastersService.getMasterValues(activeDef.key));
      setIsMandatory(DynamicMastersService.isMasterMandatory(activeDef.key));
    }
    // Always keep roles list fresh
    setRoleMasterItems(DynamicMastersService.getMasterValues('role'));
  }, [activeDef]);

  useEffect(() => {
    refreshActive();
    void DynamicMastersService.initFromDb().then(() => refreshActive());
  }, [activeKey, refreshActive]);

  useEffect(() => {
    const handleUpdate = () => refreshActive();
    window.addEventListener(DYNAMIC_MASTERS_UPDATED_EVENT, handleUpdate);
    return () => window.removeEventListener(DYNAMIC_MASTERS_UPDATED_EVENT, handleUpdate);
  }, [refreshActive]);

  const availableRoles = useMemo(
    () => roleMasterItems.map(r => r.name),
    [roleMasterItems]
  );

  const activeGroup = NAV_GROUPS.find(g => g.items.some(i => i.key === activeKey));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Masters &amp; Configuration</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Configure dynamic master reference values for Properties, Units, Customers &amp; Leases, Assets, and Employees with full Excel sync and mandatory controls.
        </p>
      </div>

      <div className="flex gap-6 min-h-[600px]">
        {/* Content Panel */}
        <div className="flex-1 min-w-0">
          <Card className="h-full">
            <CardHeader className="pb-3 border-b">
              <div className="flex items-center gap-3">
                {activeGroup && (
                  <div className={`p-1.5 rounded-md ${activeGroup.bg}`}>
                    <activeGroup.icon className={`h-4 w-4 ${activeGroup.color}`} />
                  </div>
                )}
                <div>
                  <CardTitle className="text-base">{activeDef.label}</CardTitle>
                  {activeGroup && (
                    <p className="text-xs text-muted-foreground">{activeGroup.label}</p>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <ScrollArea className="h-[600px] pr-2">
                <DynamicMasterPanel
                  definition={activeDef}
                  items={items}
                  isMandatory={isMandatory}
                  availableRoles={availableRoles}
                  parentOptions={activeDef.parentKey ? DynamicMastersService.getMasterStringOptions(activeDef.parentKey) : []}
                  onToggleMandatory={(val) => {
                    DynamicMastersService.setMandatoryFlag(activeDef.key, val);
                    setIsMandatory(val);
                  }}
                  onAdd={(name, roles, parent) => {
                    if (activeDef.supportsRoles && roles.length > 0) {
                      DynamicMastersService.addMasterValueWithRoles(activeDef.key, name, roles);
                    } else {
                      DynamicMastersService.addMasterValue(activeDef.key, name, parent ? { category: parent } : undefined);
                    }
                    if (activeDef.key === "department") {
                      void HrmsMastersApi.ensureSqlMaster("departments", name);
                    } else if (activeDef.key === "designation") {
                      void HrmsMastersApi.ensureSqlMaster("designations", name);
                    } else if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("hrms_masters_updated", { detail: { categoryKey: activeDef.key } }));
                    }
                    refreshActive();
                  }}
                  onEdit={(id, name, roles, parent) => {
                    const prevItem = items.find((i) => i.id === id);
                    if (activeDef.supportsRoles) {
                      DynamicMastersService.updateMasterValueRoles(activeDef.key, id, name, roles);
                    } else {
                      DynamicMastersService.updateMasterValue(activeDef.key, id, name, parent ? { category: parent } : undefined);
                    }
                    if (activeDef.key === "department" && prevItem) {
                      void HrmsMastersApi.renameSqlMaster("departments", prevItem.name, name);
                    } else if (activeDef.key === "designation" && prevItem) {
                      void HrmsMastersApi.renameSqlMaster("designations", prevItem.name, name);
                    } else if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("hrms_masters_updated", { detail: { categoryKey: activeDef.key } }));
                    }
                    refreshActive();
                  }}
                  onDelete={(id) => {
                    const prevItem = items.find((i) => i.id === id);
                    DynamicMastersService.deleteMasterValue(activeDef.key, id);
                    if (activeDef.key === "department" && prevItem) {
                      void HrmsMastersApi.deleteSqlMasterByName("departments", prevItem.name);
                    } else if (activeDef.key === "designation" && prevItem) {
                      void HrmsMastersApi.deleteSqlMasterByName("designations", prevItem.name);
                    } else if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("hrms_masters_updated", { detail: { categoryKey: activeDef.key } }));
                    }
                    refreshActive();
                  }}
                />
              </ScrollArea>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
