import { Link, useNavigate, useRouterState, type LinkProps } from "@tanstack/react-router";
import { LogOut, ChevronRight, Menu } from "lucide-react";

import { type ReactNode, useState, useEffect } from "react";

import { clearDemoSession } from "@/lib/demo-auth";
import { getImpersonationSession, stopImpersonation } from "@/lib/impersonation";
import { db } from "@/lib/db";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { InAppNotificationBell } from "@/components/in-app-notification-bell";
import { getDocumentBranding } from "@/lib/document-branding";
import { fetchMyAccess } from "@/lib/access-api";
import { checkPage, filterNavModules } from "@/lib/user-access";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface NavItem {
  to: LinkProps["to"];
  search?: Record<string, any>;
  label: string;        // Sub-sub-module name (Layer 3)
  icon: ReactNode;
  badge?: string | number;
  /** @deprecated use NavModule instead */
  indent?: boolean;
}

export interface NavSubGroup {
  group: string;        // Sub-module name (Layer 2)
  icon: ReactNode;
  color?: string;
  bg?: string;
  items: NavItem[];     // Sub-sub-module items (Layer 3)
}

export interface NavModule {
  module: string;       // Key Module name (Layer 1)
  icon: ReactNode;
  color: string;
  bg: string;
  activeBg: string;
  groups: NavSubGroup[];
}

/** @deprecated — use NavModule for 3-layer nav */
export interface NavGroup {
  group: string;
  icon: ReactNode;
  color: string;
  bg: string;
  activeBg: string;
  items: NavItem[];
}

// ─── Sidebar colours ──────────────────────────────────────────────────────────
const SIDEBAR_BG       = "bg-[#161b22]";         // deepest panel bg
const SIDEBAR_HEADER   = "bg-[#1c2128]";          // header strip
const SIDEBAR_ITEM_ACT = "bg-[#1f6feb22]";        // active-item ghost
const ACCENT           = "text-teal-400";          // highlight text
const ACCENT_BORDER    = "border-l-2 border-teal-400";
const DIVIDER          = "border-[#30363d]";

// Below the md breakpoint the sidebar is a slide-in drawer opened from the top bar; from md up it is the fixed column.
function sidebarClass(mobileOpen: boolean, desktopWidth: string, extra?: string) {
  return cn(
    mobileOpen
      ? "flex fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-2xl"
      : "hidden",
    "md:static md:z-auto md:flex md:max-w-none md:shadow-none shrink-0 flex-col border-r overflow-hidden",
    desktopWidth, DIVIDER, SIDEBAR_BG, extra,
  );
}

function MobileNavBackdrop({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />;
}

function MobileMenuButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open navigation menu"
      className="md:hidden -ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted"
    >
      <Menu className="h-5 w-5" />
    </button>
  );
}

// ─── User-based access ────────────────────────────────────────────────────────

type MyAccess = { status: "loading" | "error" } | { status: "ready"; allowed: string[] | null };

/** The menu items an administrator limited this user to. Checked again each time a console is opened. */
function useMyAccess(enabled: boolean) {
  const [access, setAccess] = useState<MyAccess>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setAccess({ status: "loading" });
    fetchMyAccess()
      .then((r) => { if (active) setAccess({ status: "ready", allowed: r.allowed_keys }); })
      .catch((e: any) => {
        if (!active) return;
        // 404: the API does not have this feature yet. 401: not signed in, which the route guards handle.
        const notApplicable = /404|not found|401|not signed in|session expired/i.test(String(e?.message));
        setAccess(notApplicable ? { status: "ready", allowed: null } : { status: "error" });
      });
    return () => { active = false; };
  }, [enabled, attempt]);
  return { access: enabled ? access : ({ status: "ready", allowed: null } as MyAccess), retry: () => setAttempt((n) => n + 1) };
}

function AccessMessage({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-4 rounded-md border px-4 py-2 text-sm hover:bg-muted">Try again</button>}
    </div>
  );
}

// ─── AppShell ─────────────────────────────────────────────────────────────────

export function AppShell({
  variant,
  title,
  consoleLabel,
  nav,
  navGroups,
  navModules: allNavModules,
  children,
  user,
}: {
  variant: "portal" | "admin" | "host";
  title: string;
  consoleLabel?: string;
  /** Legacy flat nav */
  nav?: NavItem[];
  /** @deprecated 2-layer nav */
  navGroups?: NavGroup[];
  /** 3-layer nav: Module → Sub-module → Items */
  navModules?: NavModule[];
  children: ReactNode;
  user?: {
    initials: string;
    name: string;
    meta: string;
  };
}) {
  const pathname  = useRouterState({ select: (s) => s.location.pathname });
  const searchParams = useRouterState({ select: (s) => s.location.search }) as Record<string, any>;
  const navigate  = useNavigate();

  const profile = user ?? {
    initials: variant === "admin" ? "AD" : variant === "host" ? "PM" : "TP",
    name:     variant === "admin" ? "Admin User" : variant === "host" ? "Property Manager" : "Tenant User",
    meta:     consoleLabel ?? (variant === "admin" ? "Staff Console" : variant === "host" ? "Host Console" : "Tenant Portal"),
  };

  async function handleSignOut() {
    clearDemoSession();
    await db.auth.signOut();
    navigate({ to: "/auth" });
  }

  // ── Active-state helpers ────────────────────────────────────────────────────
  function isItemActive(item: NavItem): boolean {
    const to = item.to as string;
    // A console's home ("/admin") is a prefix of all its pages, so it only matches exactly.
    const isHome = to.split("/").length === 2;
    const pathOk = to !== "/" && (pathname === to || (!isHome && pathname.startsWith(`${to}/`)));
    if (item.search?.tab) return pathOk && searchParams?.tab === item.search.tab;
    return pathOk;
  }

  const [impersonation, setImpersonation] = useState<any>(null);
  // Mobile navigation drawer: closes after navigating and on Escape.
  const [navOpen, setNavOpen] = useState(false);
  const openNav = () => setNavOpen(true);
  const closeNav = () => setNavOpen(false);
  useEffect(() => { setNavOpen(false); }, [pathname, searchParams?.tab]);
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setNavOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  useEffect(() => {
    setImpersonation(getImpersonationSession());
  }, [pathname]);

  function handleExitImpersonation() {
    stopImpersonation();
    navigate({ to: "/super-admin/tenants" as any });
  }

  // Tenants use the portal, which has its own fixed list of allowed pages.
  const { access, retry } = useMyAccess(!!allNavModules && variant !== "portal");
  const allowed = access.status === "ready" ? access.allowed : [];
  const navModules = allNavModules && filterNavModules(allNavModules, allowed);
  const page = access.status === "ready" && allNavModules ? checkPage(allNavModules, allowed, pathname, searchParams?.tab) : null;
  const redirectTo = page && !page.allowed ? page.redirect : undefined;
  const redirectPath = redirectTo?.to;
  const redirectTab = redirectTo?.tab;
  useEffect(() => {
    if (redirectPath) navigate({ to: redirectPath as any, search: (redirectTab ? { tab: redirectTab } : {}) as any, replace: true });
  }, [redirectPath, redirectTab]);

  const branding = getDocumentBranding();
  const orgName = impersonation?.tenantName || branding.companyName || "ZYNO Property Management System";
  const orgInitial = orgName.charAt(0).toUpperCase();

  // ════════════════════════════════════════════════════════════════════════════
  // 3-Layer nav (navModules) – single-column accordion
  // ════════════════════════════════════════════════════════════════════════════
  if (navModules) {
    return (
      <div className="flex flex-col h-dvh overflow-hidden">
        {impersonation && impersonation.isImpersonating && (
          <div className="bg-amber-500 text-slate-950 px-4 py-1.5 flex items-center justify-between text-xs font-semibold z-50 shrink-0 shadow-md">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-red-600 animate-ping" />
              <span>SUPPORT IMPERSONATION MODE: Viewing console as Tenant Admin for <strong>"{impersonation.tenantName}"</strong> ({impersonation.tenantKey})</span>
            </div>
            <button
              onClick={handleExitImpersonation}
              className="px-2.5 py-0.5 rounded bg-slate-950 text-white text-[11px] font-bold hover:bg-slate-800 transition-all flex items-center gap-1 shadow-sm"
            >
              Exit Impersonation → Return to Super Admin
            </button>
          </div>
        )}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <MobileNavBackdrop open={navOpen} onClose={closeNav} />
          <NavModulesSidebar
            mobileOpen={navOpen}
            navModules={navModules}
            consoleLabel={consoleLabel}
            profile={profile}
            isItemActive={isItemActive}
            pathname={pathname}
            searchParams={searchParams}
            onSignOut={handleSignOut}
            orgName={orgName}
            orgInitial={orgInitial}
          />
          {/* ── Main content ─────────────────────────────────── */}
          <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-background">
            {/* Top bar */}
            <header className="h-12 border-b flex items-center justify-between px-3 sm:px-6 shrink-0 bg-background/95 backdrop-blur-sm gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <MobileMenuButton onOpen={openNav} />
                <h1 className="text-sm font-semibold text-foreground truncate">{title}</h1>
              </div>
              <div className="flex items-center gap-2">
                <InAppNotificationBell />
              </div>
            </header>
            <main className="flex-1 overflow-y-auto p-3 sm:p-6">
              {access.status === "error" ? (
                <AccessMessage title="Access could not be checked" text="Your access rights could not be loaded." onRetry={retry} />
              ) : page?.allowed ? children : page && !redirectPath ? (
                <AccessMessage title="No access to this page" text="Your user access does not include this page. Choose another one from the menu, or ask your administrator." />
              ) : null}
            </main>
          </div>
        </div>
      </div>
    );
  }
  // ════════════════════════════════════════════════════════════════════════════
  // Legacy 2-layer nav (navGroups)
  // ════════════════════════════════════════════════════════════════════════════
  if (navGroups) {
    return (
      <LegacyNavGroupsLayout
        mobileOpen={navOpen}
        onOpenNav={openNav}
        onCloseNav={closeNav}
        navGroups={navGroups}
        consoleLabel={consoleLabel}
        profile={profile}
        title={title}
        isItemActive={isItemActive}
        onSignOut={handleSignOut}
        orgName={orgName}
        orgInitial={orgInitial}
      >
        {children}
      </LegacyNavGroupsLayout>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Flat nav
  // ════════════════════════════════════════════════════════════════════════════
  return (
    <div className="flex h-dvh overflow-hidden">
      <MobileNavBackdrop open={navOpen} onClose={closeNav} />
      <nav className={sidebarClass(navOpen, "md:w-56", "h-dvh")}>
        <div className={cn("flex items-center gap-3 px-5 py-4 border-b", DIVIDER, SIDEBAR_HEADER)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-teal-500 text-white font-bold text-xs shrink-0">{orgInitial}</div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate" title={orgName}>{orgName}</p>
            <p className="text-[10px] text-white/40 truncate">{consoleLabel}</p>
          </div>
        </div>
        <ScrollArea className="flex-1">
          <div className="py-3 px-3 space-y-0.5">
            {nav?.map((item) => (
              <Link key={item.to as string} to={item.to} search={item.search as any} className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-md text-xs transition-colors",
                isItemActive(item) ? cn("text-teal-400", SIDEBAR_ITEM_ACT) : "text-white/60 hover:text-white hover:bg-white/5"
              )}>
                <span className="h-3.5 w-3.5 shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </Link>
            ))}
          </div>
        </ScrollArea>
        <div className={cn("border-t p-3", DIVIDER)}>
          <button onClick={handleSignOut} className="flex w-full items-center gap-3 px-3 py-2 rounded-md text-xs text-white/50 hover:text-white hover:bg-white/5 transition-colors">
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Sign out</span>
          </button>
        </div>
      </nav>
      <div className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden bg-background">
        <header className="h-12 border-b flex items-center gap-2 px-3 sm:px-6 shrink-0 bg-background/95 backdrop-blur-sm">
          <MobileMenuButton onOpen={openNav} />
          <h1 className="text-sm font-semibold truncate">{title}</h1>
        </header>
        <main className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

// ─── 3-layer sidebar component ───────────────────────────────────────────────

function NavModulesSidebar({
  mobileOpen = false,
  navModules,
  consoleLabel,
  profile,
  isItemActive,
  pathname,
  searchParams,
  onSignOut,
  orgName = "ZYNO Property Management System",
  orgInitial = "A",
}: {
  mobileOpen?: boolean;
  navModules: NavModule[];
  consoleLabel?: string;
  profile: { initials: string; name: string; meta: string };
  isItemActive: (item: NavItem) => boolean;
  pathname: string;
  searchParams: Record<string, any>;
  onSignOut: () => void;
  orgName?: string;
  orgInitial?: string;
}) {
  // ── Detect active state: pick ONLY the single most-specific matching item ──
  // This prevents "/prop-mgr" (Dashboard) from also matching when on "/prop-mgr/leases"
  function detectExpanded() {
    let bestScore = -1;
    let bestMi = -1;
    let bestGi = -1;

    for (let mi = 0; mi < navModules.length; mi++) {
      for (let gi = 0; gi < navModules[mi].groups.length; gi++) {
        for (const item of navModules[mi].groups[gi].items) {
          if (!isItemActive(item)) continue;
          // Score = path length + big bonus for tab-param match (most specific wins)
          const score = (item.to as string).length + (item.search?.tab ? 1000 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestMi = mi;
            bestGi = gi;
          }
        }
      }
    }

    const openMods = new Set<number>();
    const openGrps: Record<number, Set<number>> = {};
    if (bestMi !== -1) {
      openMods.add(bestMi);
      openGrps[bestMi] = new Set([bestGi]);
    }
    return { openMods, openGrps };
  }

  const initial = detectExpanded();
  const [openMods, setOpenMods] = useState<Set<number>>(initial.openMods);
  const [openGrps, setOpenGrps] = useState<Record<number, Set<number>>>(initial.openGrps);

  // Keep expanded state in sync with URL (e.g. direct navigation)
  useEffect(() => {
    const { openMods: om, openGrps: og } = detectExpanded();
    // Replace entirely — use the URL as ground truth
    setOpenMods(om);
    setOpenGrps(og);
  }, [pathname, searchParams]);

  // ── Exclusive accordion toggles ─────────────────────────────────────────

  function toggleModule(mi: number) {
    setOpenMods((prev) => {
      const next = new Set(prev);
      if (next.has(mi)) {
        next.delete(mi);
      } else {
        next.add(mi);
        // Auto-expand first sub-group if none open in this module
        setOpenGrps((gPrev) => {
          if (!gPrev[mi] || gPrev[mi].size === 0) {
            return { ...gPrev, [mi]: new Set([0]) };
          }
          return gPrev;
        });
      }
      return next;
    });
  }

  function toggleGroup(mi: number, gi: number) {
    setOpenGrps((prev) => {
      const current = new Set(prev[mi] ?? []);
      if (current.has(gi)) {
        current.delete(gi);
      } else {
        current.add(gi);
      }
      return { ...prev, [mi]: current };
    });
  }

  return (
    <nav className={sidebarClass(mobileOpen, "md:w-60")}>

      {/* ── Header: logo + console name ──────────────────────────────────── */}
      <div className={cn("flex items-center gap-3 px-5 py-4 border-b shrink-0", DIVIDER, SIDEBAR_HEADER)}>
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-teal-500 text-white font-bold text-xs shrink-0">
          {orgInitial}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-white truncate" title={orgName}>{orgName}</p>
          <p className="text-[10px] text-white/40 truncate">{consoleLabel}</p>
        </div>
      </div>

      {/* ── 3-level tree accordion ───────────────────────────────────────── */}
      <ScrollArea className="flex-1">
        <div className="py-2">
          {navModules.map((mod, mi) => {
            const isModOpen = openMods.has(mi);
            const modHasActive = mod.groups.some((g) => g.items.some(isItemActive));

            return (
              <div key={mod.module}>
                {/* ── L1: Key Module ─────────────────────────────────── */}
                <button
                  onClick={() => toggleModule(mi)}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs font-medium transition-colors",
                    modHasActive
                      ? cn(ACCENT, "font-semibold")
                      : isModOpen
                        ? "text-white/80"
                        : "text-white/55 hover:text-white hover:bg-white/5"
                  )}
                >
                  <span className={cn(
                    "shrink-0 h-4 w-4",
                    modHasActive ? ACCENT : isModOpen ? "text-white/60" : "text-white/35"
                  )}>
                    {mod.icon}
                  </span>
                  <span className="flex-1 truncate">{mod.module}</span>
                  <ChevronRight className={cn(
                    "h-3 w-3 shrink-0 transition-transform",
                    modHasActive ? "text-teal-400/60" : "text-white/25",
                    isModOpen && "rotate-90"
                  )} />
                </button>

                {/* ── L2 + L3: Sub-modules and Items (cascading) ─────── */}
                {isModOpen && (
                  <div className="ml-2 relative">
                    {/* L1 → L2 connector line */}
                    <div className="absolute left-3 top-0 bottom-2 w-px bg-white/8" />

                    {mod.groups.map((grp, gi) => {
                      const isGrpOpen = openGrps[mi]?.has(gi) ?? false;
                      const grpHasActive = grp.items.some(isItemActive);

                      return (
                        <div key={grp.group}>
                          {/* ── L2: Sub-module ─────────────────────── */}
                          <button
                            onClick={() => toggleGroup(mi, gi)}
                            className={cn(
                              "w-full flex items-center gap-2 pl-6 pr-4 py-2 text-left text-[11px] transition-colors",
                              grpHasActive
                                ? "text-white font-semibold"
                                : "text-white/50 hover:text-white/85 hover:bg-white/4"
                            )}
                          >
                            <span className={cn(
                              "shrink-0 h-3 w-3",
                              grpHasActive ? ACCENT : "text-white/30"
                            )}>
                              {grp.icon}
                            </span>
                            <span className="flex-1 truncate">{grp.group}</span>
                            <ChevronRight className={cn(
                              "h-2.5 w-2.5 shrink-0 transition-transform",
                              grpHasActive ? "text-teal-400/50" : "text-white/20",
                              isGrpOpen && "rotate-90"
                            )} />
                          </button>

                          {/* ── L3: Items ──────────────────────────── */}
                          {isGrpOpen && (
                            <div className="ml-3 relative">
                              {/* L2 → L3 teal connector */}
                              <div className="absolute left-3 top-0 bottom-1 w-px bg-teal-500/25" />
                              {grp.items.map((item) => {
                                const active = isItemActive(item);
                                return (
                                  <Link
                                    key={`${item.to as string}${item.search?.tab ?? ""}`}
                                    to={item.to}
                                    search={item.search as any}
                                    className={cn(
                                      "relative flex items-center gap-2 pl-7 pr-3 py-1.5 text-[10.5px] transition-colors",
                                      active
                                        ? cn("text-teal-400 font-semibold", SIDEBAR_ITEM_ACT)
                                        : "text-white/40 hover:text-white/80 hover:bg-white/4"
                                    )}
                                  >
                                    {active && (
                                      <span className="absolute left-2.5 h-1.5 w-1.5 rounded-full bg-teal-400" />
                                    )}
                                    <span className={cn("h-2.5 w-2.5 shrink-0", active ? "text-teal-400" : "text-white/25")}>
                                      {item.icon}
                                    </span>
                                    <span className="truncate">{item.label}</span>
                                    {item.badge && (
                                      <span className="ml-auto text-[8px] font-bold bg-teal-500 text-white rounded-full px-1 py-0.5 shrink-0">
                                        {item.badge}
                                      </span>
                                    )}
                                  </Link>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {/* ── Bottom: Settings + User profile ──────────────────────────────── */}
      <div className={cn("border-t shrink-0", DIVIDER)}>
        <div className="px-3 pt-2 pb-1">
          <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-white/25">Settings</p>
          <button
            onClick={onSignOut}
            className="flex items-center gap-2 px-2 py-2 rounded-md text-[11px] text-white/50 hover:text-white hover:bg-white/5 transition-colors w-full"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Sign out</span>
          </button>
        </div>
        <div className={cn("flex items-center gap-3 px-4 py-3 border-t", DIVIDER, SIDEBAR_HEADER)}>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-500/20 border border-teal-500/40 text-teal-400 text-[11px] font-bold shrink-0">
            {profile.initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-white truncate">{profile.name}</p>
            <p className="text-[9px] text-white/40 truncate">{profile.meta}</p>
          </div>
        </div>
      </div>
    </nav>
  );
}


// ─── Legacy 2-layer nav (navGroups) ──────────────────────────────────────────

function LegacyNavGroupsLayout({
  mobileOpen = false,
  onOpenNav,
  onCloseNav,
  navGroups,
  consoleLabel,
  profile,
  title,
  isItemActive,
  onSignOut,
  children,
  orgName = "ZYNO Property Management System",
  orgInitial = "A",
}: {
  mobileOpen?: boolean;
  onOpenNav: () => void;
  onCloseNav: () => void;
  navGroups: NavGroup[];
  consoleLabel?: string;
  profile: { initials: string; name: string; meta: string };
  title: string;
  isItemActive: (item: NavItem) => boolean;
  onSignOut: () => void;
  children?: React.ReactNode;
  orgName?: string;
  orgInitial?: string;
}) {
  function findActiveGroup(): number {
    const idx = navGroups.findIndex((g) => g.items.some(isItemActive));
    return idx >= 0 ? idx : 0;
  }
  const [openGroups, setOpenGroups] = useState<Set<number>>(() => {
    const s = new Set<number>();
    s.add(findActiveGroup());
    return s;
  });

  function toggle(gi: number) {
    setOpenGroups((prev) => {
      const n = new Set(prev);
      if (n.has(gi)) n.delete(gi); else n.add(gi);
      return n;
    });
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <MobileNavBackdrop open={mobileOpen} onClose={onCloseNav} />
      <nav className={sidebarClass(mobileOpen, "md:w-60", "h-dvh")}>
        {/* Logo */}
        <div className={cn("flex items-center gap-3 px-5 py-4 border-b shrink-0", DIVIDER, SIDEBAR_HEADER)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-teal-500 text-white font-bold text-xs shrink-0">{orgInitial}</div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate" title={orgName}>{orgName}</p>
            <p className="text-[10px] text-white/40 truncate">{consoleLabel}</p>
          </div>
        </div>

        {/* Groups accordion */}
        <ScrollArea className="flex-1">
          <div className="py-2">
            {navGroups.map((grp, gi) => {
              const isOpen = openGroups.has(gi);
              const hasActive = grp.items.some(isItemActive);
              return (
                <div key={grp.group} className="mb-0.5">
                  <button
                    onClick={() => toggle(gi)}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-xs transition-colors",
                      hasActive ? "text-white font-semibold" : "text-white/60 hover:text-white hover:bg-white/5"
                    )}
                  >
                    <span className={cn("shrink-0 h-3.5 w-3.5", hasActive ? ACCENT : "text-white/40")}>{grp.icon}</span>
                    <span className="flex-1 truncate">{grp.group}</span>
                    <ChevronRight className={cn("h-3 w-3 shrink-0 transition-transform text-white/30", isOpen && "rotate-90")} />
                  </button>
                  {isOpen && (
                    <div className="ml-4 relative">
                      <div className="absolute left-3 top-0 bottom-0 w-px bg-teal-500/30" />
                      {grp.items.map((item) => {
                        const active = isItemActive(item);
                        return (
                          <Link
                            key={`${item.to as string}${item.search?.tab ?? ""}`}
                            to={item.to}
                            search={item.search as any}
                            className={cn(
                              "relative flex items-center gap-2.5 pl-7 pr-4 py-2 text-[11px] transition-colors",
                              active ? cn("text-teal-400 font-semibold", SIDEBAR_ITEM_ACT) : "text-white/50 hover:text-white/90 hover:bg-white/4"
                            )}
                          >
                            {active && <span className="absolute left-2.5 h-2 w-2 rounded-full bg-teal-400 -translate-x-px" />}
                            <span className={cn("h-3 w-3 shrink-0", active ? "text-teal-400" : "text-white/30")}>{item.icon}</span>
                            <span className="truncate">{item.label}</span>
                            {item.badge && <span className="ml-auto text-[9px] font-bold bg-teal-500 text-white rounded-full px-1.5 py-0.5 shrink-0">{item.badge}</span>}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </ScrollArea>

        {/* Bottom */}
        <div className={cn("border-t shrink-0", DIVIDER)}>
          <div className="px-3 pt-2 pb-1">
            <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-white/25">Settings</p>
            <button onClick={onSignOut} className="flex items-center gap-2 px-2 py-2 rounded-md text-[11px] text-white/50 hover:text-white hover:bg-white/5 transition-colors w-full">
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Sign out</span>
            </button>
          </div>
          <div className={cn("flex items-center gap-3 px-4 py-3 border-t", DIVIDER, SIDEBAR_HEADER)}>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-500/20 border border-teal-500/40 text-teal-400 text-[11px] font-bold shrink-0">
              {profile.initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-white truncate">{profile.name}</p>
              <p className="text-[9px] text-white/40 truncate">{profile.meta}</p>
            </div>
          </div>
        </div>
      </nav>

      <div className="flex-1 flex flex-col min-w-0 h-dvh overflow-hidden bg-background">
        <header className="h-12 border-b flex items-center gap-2 px-3 sm:px-6 shrink-0 bg-background/95 backdrop-blur-sm">
          <MobileMenuButton onOpen={onOpenNav} />
          <h1 className="text-sm font-semibold truncate">{title}</h1>
        </header>
        <main className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
