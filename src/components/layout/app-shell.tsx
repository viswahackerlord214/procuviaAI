"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Bot,
  Building2,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  FileBarChart2,
  FileSpreadsheet,
  FolderKanban,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShoppingCart,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipProvider,
} from "@/components/ui/primitives";
import { cn, initials, timeAgo, titleCase } from "@/lib/utils";
import type { AppRole, Notification, Organization, Profile } from "@/lib/types";
import { createOrganizationAction, markNotificationReadAction, switchOrganizationAction } from "@/lib/actions/organizations";
import { signOutAction } from "@/lib/actions/auth";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/approvals", label: "Approvals", icon: CheckSquare },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/sitepulse", label: "SitePulse", icon: Camera },
  { href: "/quotes", label: "Quote Intelligence", icon: FileSpreadsheet },
  { href: "/purchase", label: "Purchase Management", icon: ShoppingCart },
  { href: "/spendiq", label: "SpendIQ", icon: BarChart3 },
  { href: "/suppliers", label: "Supplier Intelligence", icon: Users },
  { href: "/copilot", label: "AI Copilot", icon: Bot },
  { href: "/documents", label: "Documents", icon: FolderOpen },
  { href: "/reports", label: "Reports", icon: FileBarChart2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export interface AppShellProps {
  org: Organization;
  role: AppRole;
  memberships: { organization: Organization; role: AppRole }[];
  profile: Profile | null;
  userEmail: string | null;
  notifications: (Notification & { isRead: boolean })[];
  aiConfigured: boolean;
  aiLabel: string;
  children: React.ReactNode;
}

export function AppShell({
  org,
  role,
  memberships,
  profile,
  userEmail,
  notifications,
  aiConfigured,
  aiLabel,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [newOrgOpen, setNewOrgOpen] = React.useState(false);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  // Global search
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<{ type: string; id: string; title: string; subtitle: string; href: string }[]>([]);
  const [searchOpen, setSearchOpen] = React.useState(false);

  React.useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.results ?? []);
        }
      } catch {
        // ignore transient search errors
      }
    }, 220);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const canWrite = role === "admin" || role === "procurement_manager";

  async function handleSwitchOrg(orgId: string) {
    const res = await switchOrganizationAction(orgId);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    router.refresh();
  }

  function renderNav(isMobile = false) {
    return (
      <nav className="flex-1 space-y-0.5 px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const targetPath = pendingHref ?? pathname;
          const active = targetPath === item.href || (item.href !== "/dashboard" && targetPath.startsWith(`${item.href}/`));
          const Icon = item.icon;
          const link = (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onClick={() => {
                if (pathname !== item.href) setPendingHref(item.href);
                if (isMobile) setMobileOpen(false);
              }}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                active ? "bg-emerald-50 text-emerald-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                collapsed && !isMobile && "justify-center px-2",
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-emerald-600" : "text-slate-400")} />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </Link>
          );
          if (collapsed && !isMobile) {
            return (
              <Tooltip key={item.href} content={item.label} side="right">
                {link}
              </Tooltip>
            );
          }
          return link;
        })}
      </nav>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-background">
        {/* Desktop Sidebar */}
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 lg:flex",
            collapsed ? "w-16" : "w-60",
          )}
        >
          <div className={cn("flex h-14 items-center border-b px-3.5", collapsed ? "justify-center" : "justify-between")}>
            <Link href="/dashboard">
              <Logo collapsed={collapsed} />
            </Link>
            {!collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>

          {renderNav(false)}

          <div className="border-t p-2.5">
            {collapsed ? (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="flex w-full items-center justify-center rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Expand sidebar"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            ) : (
              <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800">AI Engine</span>
                  <span className={cn("h-2 w-2 rounded-full", aiConfigured ? "bg-emerald-500" : "bg-amber-400")} />
                </div>
                <div className="mt-0.5 truncate text-slate-500">{aiLabel}</div>
              </div>
            )}
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
            <div className="fixed inset-y-0 left-0 flex w-64 flex-col bg-white shadow-xl">
              <div className="flex h-14 items-center justify-between border-b px-4">
                <Logo />
                <button type="button" onClick={() => setMobileOpen(false)} className="rounded-md p-1 text-slate-500">
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNav(true)}
            </div>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Navigation */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-white/95 px-4 backdrop-blur lg:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Global Search */}
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                  placeholder="Search suppliers, quotes, POs, invoices…"
                  className="h-8 bg-slate-50 pl-8 text-xs focus:bg-white"
                />
                {searchOpen && searchQuery.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-10 z-50 max-h-80 overflow-y-auto rounded-lg border bg-white p-1.5 shadow-lg">
                    {searchResults.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-slate-500">No matching records</div>
                    ) : (
                      searchResults.map((r) => (
                        <Link
                          key={`${r.type}-${r.id}`}
                          href={r.href}
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery("");
                          }}
                          className="flex items-center justify-between rounded-md px-2.5 py-2 text-xs hover:bg-slate-50"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-900">{r.title}</div>
                            {r.subtitle && <div className="truncate text-[11px] text-slate-500">{r.subtitle}</div>}
                          </div>
                          <Badge variant="outline" className="ml-2 shrink-0">
                            {r.type}
                          </Badge>
                        </Link>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Quick Actions */}
              {canWrite && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" className="h-8 gap-1.5 px-3 text-xs">
                      <Plus className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Quick action</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel>Create new</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => router.push("/quotes?new=1")}>
                      <FileSpreadsheet /> Quote comparison session
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/purchase/orders?new=1")}>
                      <ShoppingCart /> Purchase order
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/purchase/invoices?new=1")}>
                      <FileBarChart2 /> Record supplier invoice
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/suppliers?new=1")}>
                      <Users /> Add supplier
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {/* Notifications */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="relative rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    aria-label="Notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                      <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-emerald-500" />
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-80 p-0">
                  <div className="flex items-center justify-between border-b px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">Notifications</span>
                    {unreadCount > 0 && <Badge variant="success">{unreadCount} new</Badge>}
                  </div>
                  <div className="max-h-80 divide-y overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-500">You&apos;re all caught up.</div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={cn("px-3.5 py-2.5 text-xs hover:bg-slate-50", !n.isRead && "bg-emerald-50/40")}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-medium text-slate-900">{n.title}</div>
                            <span className="shrink-0 text-[10px] text-slate-400">{timeAgo(n.created_at)}</span>
                          </div>
                          {n.body && <p className="mt-0.5 text-slate-600">{n.body}</p>}
                          <div className="mt-1.5 flex items-center gap-3">
                            {n.link && (
                              <Link href={n.link} className="font-medium text-emerald-700 hover:underline">
                                View
                              </Link>
                            )}
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await markNotificationReadAction(n.id);
                                  router.refresh();
                                }}
                                className="text-slate-400 hover:text-slate-700"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              {/* Organization Selector */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-8 items-center gap-1.5 rounded-md border bg-white px-2.5 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
                  >
                    <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="max-w-[120px] truncate">{org.name}</span>
                    {org.is_demo && <Badge variant="warning" className="px-1.5 py-0 text-[10px]">Demo</Badge>}
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel>Organizations</DropdownMenuLabel>
                  {memberships.map((m) => (
                    <DropdownMenuItem key={m.organization.id} onSelect={() => handleSwitchOrg(m.organization.id)}>
                      <div className="flex flex-1 items-center justify-between gap-2 truncate">
                        <span className="truncate">{m.organization.name}</span>
                        {m.organization.id === org.id && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                      </div>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setNewOrgOpen(true)}>
                    <Plus /> New organization
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* User Profile */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white"
                    title={profile?.full_name || userEmail || "Account"}
                  >
                    {initials(profile?.full_name || userEmail)}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-2.5 py-2">
                    <div className="truncate text-sm font-medium text-slate-900">{profile?.full_name || "User"}</div>
                    <div className="truncate text-xs text-slate-500">{userEmail}</div>
                    <Badge variant="outline" className="mt-1.5">
                      {titleCase(role)}
                    </Badge>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => router.push("/settings")}>
                    <Settings /> Settings &amp; profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => signOutAction()} className="text-red-600 focus:text-red-700">
                    <LogOut className="text-red-500" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8">{children}</main>
        </div>
      </div>

      {/* Create Organization Dialog */}
      <NewOrgDialog open={newOrgOpen} onOpenChange={setNewOrgOpen} />
    </TooltipProvider>
  );
}

function NewOrgDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [industry, setIndustry] = React.useState("");
  const [currency, setCurrency] = React.useState("INR");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createOrganizationAction({ name, industry, country: "India", currency });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Organization created");
      setName("");
      setIndustry("");
      onOpenChange(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Create organization</DialogTitle>
          <DialogDescription>Each organization has completely isolated procurement data.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Organization name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} placeholder="Acme Infra Pvt Ltd" />
          </Field>
          <Field label="Industry">
            <Input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Construction, Manufacturing…" />
          </Field>
          <Field label="Currency">
            <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </NativeSelect>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
