// src/lib/user-access.ts
// User-based access in the browser: which menu items a user may see and which pages they may open.
// `allowed` is the list saved for the user, or null when the user has everything their role allows.
// The server applies the same list per module (server/lib/user-access.ts).

type Item = { to?: unknown; search?: Record<string, any>; label: string };
type Group<I extends Item> = { group: string; items: I[] };
type Module<I extends Item, G extends Group<I>> = { module: string; groups: G[] };

export type AccessDecision = { allowed: true } | { allowed: false; redirect?: { to: string; tab?: string } };

export function navKey(item: Item): string {
  return `${String(item.to)}${item.search?.tab ? `?tab=${item.search.tab}` : ""}`;
}

/** The menu with only the items the user may open. Empty groups and modules are dropped. */
export function filterNavModules<I extends Item, G extends Group<I>, M extends Module<I, G>>(modules: M[], allowed: string[] | null): M[] {
  if (!allowed) return modules;
  const keys = new Set(allowed);
  return modules
    .map((m) => ({
      ...m,
      groups: m.groups.map((g) => ({ ...g, items: g.items.filter((i) => keys.has(navKey(i))) })).filter((g) => g.items.length),
    }))
    .filter((m) => m.groups.length);
}

// Pages that are opened from another page and have no menu item of their own.
const OPENED_FROM: Record<string, string> = { manage: "properties", users: "permissions" };

/** Whether the user may open this address. Pages without a menu item follow the menu item they belong to. */
export function checkPage(modules: Module<any, any>[], allowed: string[] | null, pathname: string, tab?: string): AccessDecision {
  if (!allowed) return { allowed: true };
  const keys = new Set(allowed);
  const items: Item[] = modules.flatMap((m) => m.groups.flatMap((g: Group<Item>) => g.items));
  const may = (i: Item) => keys.has(navKey(i));
  const verdict = (ok: boolean): AccessDecision => (ok ? { allowed: true } : { allowed: false });
  const goTo = (i: Item | undefined): AccessDecision =>
    i ? { allowed: false, redirect: { to: String(i.to), tab: i.search?.tab } } : { allowed: false };

  const path = pathname.replace(/\/+$/, "") || "/";
  const segments = path.split("/").filter(Boolean);
  const isConsoleHome = segments.length === 1;
  const here = items.filter((i) => i.to === path);

  if (here.length) {
    const withTab = here.filter((i) => i.search?.tab);
    const plain = here.find((i) => !i.search?.tab);
    if (tab) {
      const exact = withTab.find((i) => i.search?.tab === tab);
      if (exact) return verdict(may(exact));
      // A tab that is not in the menu cannot be ticked, so it needs every tab of the page.
      return verdict(here.every(may));
    }
    if (plain && may(plain)) return { allowed: true };
    // Opened without a tab: go to the first tab the user has. From the console home, to their first page.
    return goTo(withTab.find(may) ?? (isConsoleHome ? items.find(may) : undefined));
  }

  const target = OPENED_FROM[segments[1]] ? `/${segments[0]}/${OPENED_FROM[segments[1]]}` : path;
  const parent = items
    .map((i) => String(i.to))
    .filter((to) => target === to || target.startsWith(`${to}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!parent) return { allowed: false };
  const siblings = items.filter((i) => i.to === parent);
  // Directly under the console home there is no menu item to follow, so the whole home page must be allowed.
  if (parent.split("/").filter(Boolean).length === 1) return verdict(siblings.some((i) => i.search?.tab) && siblings.every(may));
  return verdict(siblings.some(may));
}
