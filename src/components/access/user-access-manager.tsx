// Administrator screen: choose the menu items one user may open.
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Save, Search, UserCog } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { fetchStaffAccess, saveUserAccess, type StaffUser } from "@/lib/access-api";
import { getConsoleConfig, getLandingRouteForRole, type ConsoleKey } from "@/lib/console-config";
import { navKey } from "@/lib/user-access";
import { cn } from "@/lib/utils";

const CONSOLES: ConsoleKey[] = ["prop-mgr", "admin", "leasing", "finance", "cashier", "maintenance"];

/** The menu of the console this role works in; null for roles without one. */
function menuForRole(role: string) {
  const key = String(getLandingRouteForRole(role as any)).split("/")[1] as ConsoleKey;
  return CONSOLES.includes(key) ? (getConsoleConfig(key).navModules ?? null) : null;
}

export function UserAccessManager() {
  const [users, setUsers] = useState<StaffUser[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [limited, setLimited] = useState(false);
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  function load() {
    setError("");
    fetchStaffAccess().then(setUsers).catch((e) => setError(e.message || "Could not load the users"));
  }
  useEffect(load, []);

  const selected = users?.find((u) => u.id === selectedId) ?? null;
  const menu = useMemo(() => (selected ? menuForRole(selected.role) : null), [selected]);
  const allKeys = useMemo(() => new Set((menu ?? []).flatMap((m) => m.groups.flatMap((g) => g.items.map(navKey)))), [menu]);

  function choose(u: StaffUser) {
    const items = new Set((menuForRole(u.role) ?? []).flatMap((m) => m.groups.flatMap((g) => g.items.map(navKey))));
    setSelectedId(u.id);
    setLimited(u.allowed_keys !== null);
    // Items saved for an earlier role are dropped; they do not exist in this role's menu.
    setKeys(u.allowed_keys ? new Set(u.allowed_keys.filter((k) => items.has(k))) : items);
    setOpen(new Set());
  }

  function setMany(list: string[], on: boolean) {
    setKeys((prev) => {
      const next = new Set(prev);
      for (const k of list) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }
  const stateOf = (list: string[]): boolean | "indeterminate" => {
    const n = list.filter((k) => keys.has(k)).length;
    return n === 0 ? false : n === list.length ? true : "indeterminate";
  };

  async function save() {
    if (!selected) return;
    setSaving(true);
    try {
      const value = limited ? [...keys] : null;
      await saveUserAccess(selected.id, value);
      setUsers((prev) => prev?.map((u) => (u.id === selected.id ? { ...u, allowed_keys: value } : u)) ?? null);
      toast.success(limited ? `Access saved for ${selected.name}` : `${selected.name} now has full role access`);
    } catch (e: any) {
      toast.error(e.message || "Could not save the access");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 p-6 text-sm">
          <p className="text-destructive">{error}</p>
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </CardContent>
      </Card>
    );
  }
  if (!users) {
    return <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading users...</div>;
  }

  const q = query.trim().toLowerCase();
  const shown = users.filter((u) => !q || `${u.name} ${u.email ?? ""} ${u.role}`.toLowerCase().includes(q));

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Users</CardTitle>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Search users" placeholder="Search users..." className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent className="max-h-[60vh] overflow-y-auto p-0">
          {shown.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No users match.</p>}
          {shown.map((u) => (
            <button
              key={u.id}
              type="button"
              aria-pressed={u.id === selectedId}
              onClick={() => choose(u)}
              className={cn("flex w-full items-center justify-between gap-2 border-t px-4 py-2.5 text-left hover:bg-muted/50", u.id === selectedId && "bg-muted")}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{u.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{u.role.replace(/_/g, " ")} · {u.email}</span>
              </span>
              {u.allowed_keys !== null && <Badge variant="outline" className="shrink-0">Limited</Badge>}
            </button>
          ))}
        </CardContent>
      </Card>

      <Card>
        {!selected ? (
          <CardContent className="flex flex-col items-center gap-2 py-16 text-center text-sm text-muted-foreground">
            <UserCog className="h-8 w-8 opacity-40" />
            Choose a user to set which menus they can open.
          </CardContent>
        ) : selected.role === "SUPER_ADMIN" || !menu ? (
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            {selected.role === "SUPER_ADMIN" ? "A super administrator always has full access." : "This role has no staff menu to limit."}
          </CardContent>
        ) : (
          <>
            <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="text-base">{selected.name}</CardTitle>
                <CardDescription>
                  Role: {selected.role.replace(/_/g, " ")}. Only menus of this role are listed. To give more, change the role first, then untick what is not needed.
                </CardDescription>
              </div>
              <Button onClick={save} disabled={saving} className="gap-2">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3 rounded-md border p-3">
                <Switch id="limit-user" checked={limited} onCheckedChange={setLimited} />
                <Label htmlFor="limit-user" className="font-normal">
                  {limited ? `Only the ticked menus (${keys.size} of ${allKeys.size})` : "Full access of the role. Turn on to choose menus for this user."}
                </Label>
              </div>
              {limited && menu.map((mod) => {
                const modKeys = mod.groups.flatMap((g) => g.items.map(navKey));
                const isOpen = open.has(mod.module);
                return (
                  <div key={mod.module} className="rounded-md border">
                    <div className="flex items-center gap-3 bg-muted/40 px-3 py-2.5">
                      <Checkbox aria-label={`All of ${mod.module}`} checked={stateOf(modKeys)} onCheckedChange={(v) => setMany(modKeys, v === true)} />
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        className="flex flex-1 items-center justify-between text-left text-sm font-semibold"
                        onClick={() => setOpen((prev) => {
                          const next = new Set(prev);
                          if (!next.delete(mod.module)) next.add(mod.module);
                          return next;
                        })}
                      >
                        {mod.module}
                        <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                          {modKeys.filter((k) => keys.has(k)).length} of {modKeys.length}
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </span>
                      </button>
                    </div>
                    {isOpen && mod.groups.map((g) => {
                      const groupKeys = g.items.map(navKey);
                      return (
                        <div key={g.group} className="border-t px-3 py-3">
                          <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={stateOf(groupKeys)} onCheckedChange={(v) => setMany(groupKeys, v === true)} /> {g.group}
                          </label>
                          <div className="mt-2 grid gap-2 pl-6 sm:grid-cols-2 xl:grid-cols-3">
                            {g.items.map((item) => (
                              <label key={navKey(item)} className="flex items-center gap-2 text-sm">
                                <Checkbox checked={keys.has(navKey(item))} onCheckedChange={(v) => setMany([navKey(item)], v === true)} /> {item.label}
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
