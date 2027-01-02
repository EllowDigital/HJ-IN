import { canAdminister, roleLabels } from "@/lib/cms/permissions";
import { ClipboardCheck, Mail } from "lucide-react";
const DeskUtility = lazy(() => import("./DeskUtility"));
const Notices = lazy(() => import("./Notices"));
const ReviewQueue = lazy(() => import("../desk/ReviewQueue"));
import {
  WorkspaceScope,
  workspacePage,
  useWorkspacePreference,
  useSyncPreferences,
} from "@/hooks/useWorkspacePreference";
import * as Tooltip from "@radix-ui/react-tooltip";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  LogOut,
  LayoutDashboard,
  ArrowUpRight,
  FileText,
  PenSquare,
  Image,
  FolderTree,
  Tags,
  Users,
  Megaphone,
  BarChart3,
  Inbox,
  Info,
  ShieldCheck,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { supabase } from "@/integrations/supabase/public-client";
import { Button } from "@/components/ui/button";
import { DashboardSkeleton, WorkspaceSkeleton } from "@/components/loading/Loaders";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type To =
  | "/admin"
  | "/admin/articles"
  | "/admin/articles/new"
  | "/admin/media"
  | "/admin/categories"
  | "/admin/tags"
  | "/admin/authors"
  | "/admin/breaking-news"
  | "/admin/contacts"
  | "/admin/staff"
  | "/admin/settings"
  | "/admin/analytics"
  | "/admin/profile"
  | "/admin/about"
  | "/admin/desk"
  | "/admin/mail";
type NavItem = { to: To; label: string; icon: LucideIcon };

const PlatformHealth = lazy(() => import("./PlatformHealth"));
const NewsroomDashboard = lazy(() => import("./NewsroomDashboard"));

function SidebarHint({
  label,
  children,
  visible,
}: {
  label: string;
  children: ReactNode;
  visible: boolean;
}) {
  if (!visible) return children;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={12} className="desk-hint">
          {label}
          <Tooltip.Arrow className="fill-slate-900" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function useSidebar(staffId: string) {
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [mode, setMode] = useWorkspacePreference("sidebar", ["full", "compact", "auto"], "auto", {
    sidebarOwner: staffId,
    legacy: "hj:sidebar",
  });
  const compact = mode === "compact" || (mode === "auto" && narrow);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const wide = window.matchMedia("(min-width: 75rem)");
    function sync() {
      if (desktop.matches) setOpen(false);
      setNarrow(!wide.matches);
    }
    sync();
    desktop.addEventListener("change", sync);
    wide.addEventListener("change", sync);
    return () => {
      desktop.removeEventListener("change", sync);
      wide.removeEventListener("change", sync);
    };
  }, []);
  function toggle() {
    setMode(compact ? "full" : "compact");
  }
  return { open, setOpen, compact, toggle };
}

export function AdminWorkspace({
  children,
  showDashboard = false,
}: {
  children?: ReactNode;
  showDashboard?: boolean;
}) {
  const accessFn = useServerFn(getStaffAccess);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const client = useQueryClient();
  const access = useQuery({
    queryKey: ["staff-access"],
    queryFn: () => accessFn(),
    retry: false,
    refetchInterval: (q) => (q.state.data?.newsroom ? 60000 : false),
  });
  const staffId = access.data?.profile.id ?? "";
  const newsroom = !!access.data?.newsroom;
  const [theme, setTheme] = useWorkspacePreference("theme", ["light", "navy"], "light", {
    sidebarOwner: staffId,
  });
  useSyncPreferences(staffId, newsroom, access.data?.choices);
  const { open, setOpen, compact, toggle } = useSidebar(staffId);
  useEffect(() => setOpen(false), [pathname, setOpen]);
  async function logout() {
    await client.cancelQueries();
    client.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/admin/login", replace: true });
  }
  if (access.isPending) return <WorkspaceSkeleton />;
  if (access.error)
    return (
      <div className="mx-auto max-w-lg p-8 pt-20 text-center">
        <ShieldCheck className="mx-auto mb-4 size-10 text-primary" />
        <h1 className="text-2xl">Staff access required</h1>
        <p className="my-5 text-muted-foreground">
          Sign in with an active HINDUSTAN JANMAT staff account.
        </p>
        <Button asChild>
          <Link activeOptions={{ exact: true }} to="/admin/login">
            Staff sign in
          </Link>
        </Button>
      </div>
    );
  const role = access.data.role;
  const manager = canAdminister(role);
  const create = !(newsroom && role === "contributor");
  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: "Newsroom",
      items: [
        { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
        { to: "/admin/articles", label: "Articles", icon: FileText },
        { to: "/admin/media", label: "Media library", icon: Image },
        ...(newsroom
          ? [{ to: "/admin/desk", label: "Review desk", icon: ClipboardCheck } as const]
          : []),
        ...(newsroom && !manager
          ? [{ to: "/admin/authors", label: "My byline", icon: Users } as const]
          : []),
        ...((newsroom ? !access.data.permissions.includes("analytics") : role === "journalist")
          ? []
          : [{ to: "/admin/analytics", label: "Analytics", icon: BarChart3 } as const]),
      ],
    },
    ...((newsroom ? manager : role !== "journalist")
      ? [
          {
            title: "Publication",
            items: [
              { to: "/admin/categories", label: "Categories", icon: FolderTree },
              { to: "/admin/tags", label: "Tags", icon: Tags },
              { to: "/admin/authors", label: "Authors", icon: Users },
              { to: "/admin/breaking-news", label: "Breaking news", icon: Megaphone },
            ] as NavItem[],
          },
        ]
      : []),
    ...(["admin", "super_admin"].includes(role)
      ? [
          {
            title: "Administration",
            items: [
              ...(newsroom ? [{ to: "/admin/mail", label: "Mailing centre", icon: Mail }] : []),
              { to: "/admin/contacts", label: "Contact inbox", icon: Inbox },
              { to: "/admin/staff", label: "Staff", icon: ShieldCheck },
              { to: "/admin/settings", label: "Website settings", icon: Settings },
            ] as NavItem[],
          },
        ]
      : []),
    { title: "Workspace", items: [{ to: "/admin/about", label: "About", icon: Info }] },
  ];
  const all = groups.flatMap((g) => g.items);
  const isActive = (to: To) => {
    if (to === "/admin") return pathname === "/admin" || pathname === "/admin/";
    if (to === "/admin/articles")
      return pathname.startsWith("/admin/articles") && !pathname.startsWith("/admin/articles/new");
    return pathname.startsWith(to);
  };
  const creating = isActive("/admin/articles/new");
  const editing = creating || /\/articles\/[^/]+\/edit\/?$/.test(pathname);
  const previewing = pathname.endsWith("/preview");
  const current = previewing
    ? "Article preview"
    : creating
      ? "New article"
      : editing
        ? "Edit article"
        : isActive("/admin/profile")
          ? "My profile"
          : (all.find((i) => isActive(i.to))?.label ?? "Editorial workspace");
  const toggleLabel = compact ? "Expand sidebar" : "Collapse sidebar";

  const sidebar = (
    <Tooltip.Provider delayDuration={200}>
      <div className="desk-nav flex h-full min-h-0 flex-col">
        <Link
          activeOptions={{ exact: true }}
          to="/admin"
          className="desk-brand"
          aria-label="Hindustan Janmat dashboard"
          onClick={() => setOpen(false)}
        >
          <span className="brand-mark" aria-hidden>
            HJ
          </span>
          <span className="desk-label">
            Hindustan Janmat<small>Editorial workspace</small>
          </span>
        </Link>
        {create && (
          <SidebarHint label="New article" visible={compact && !open}>
            <Link
              activeOptions={{ exact: true }}
              to="/admin/articles/new"
              className="desk-compose"
              aria-label="New article"
              aria-current={creating ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              <PenSquare size={18} aria-hidden /> <span className="desk-label">New article</span>
            </Link>
          </SidebarHint>
        )}
        <nav className="desk-links" aria-label="CMS">
          {groups.map((g) => (
            <div key={g.title} className="desk-group">
              <p className="desk-label">{g.title}</p>
              {g.items.map((item) => {
                const active = isActive(item.to);
                return (
                  <SidebarHint key={item.to} label={item.label} visible={compact && !open}>
                    <Link
                      activeOptions={{ exact: true }}
                      to={item.to}
                      aria-current={active ? "page" : undefined}
                      className="desk-nav-link"
                      onClick={() => setOpen(false)}
                      aria-label={item.label}
                    >
                      <item.icon className="size-[18px] shrink-0" aria-hidden />
                      <span className="desk-label">{item.label}</span>
                    </Link>
                  </SidebarHint>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="desk-account">
          <SidebarHint label="My profile" visible={compact && !open}>
            <Link
              activeOptions={{ exact: true }}
              to="/admin/profile"
              title="My profile"
              aria-label="My profile"
              aria-current={isActive("/admin/profile") ? "page" : undefined}
              onClick={() => setOpen(false)}
              className="desk-profile flex items-center gap-3 min-w-0"
            >
              <span className="desk-avatar">
                {access.data.profile.photo ? (
                  <img
                    alt=""
                    width={36}
                    height={36}
                    className="size-full rounded-full object-cover"
                    src={access.data.profile.photo}
                  />
                ) : (
                  (access.data.profile.full_name || "S").trim().slice(0, 1).toUpperCase()
                )}
              </span>
              <div className="desk-label min-w-0">
                <p className="truncate text-sm font-semibold">
                  {access.data.profile.full_name || "Staff member"}
                </p>
                <p className="text-xs capitalize text-slate-500">
                  {newsroom ? roleLabels[role] : role.replace("_", " ")}
                </p>
              </div>
            </Link>
          </SidebarHint>
          <button
            type="button"
            onClick={logout}
            className="grid shrink-0 place-items-center size-11 text-slate-500 hover:bg-slate-100 hover:text-primary rounded-lg"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </Tooltip.Provider>
  );

  return (
    <div className="cms-workspace desk-shell" data-theme={theme} data-compact={compact}>
      <a
        href="#cms-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-background focus:p-3"
      >
        Skip to workspace content
      </a>
      <aside id="desk-sidebar" className="desk-sidebar">
        {sidebar}
      </aside>
      <div className="min-w-0">
        <header className="desk-toolbar">
          <div className="flex min-w-0 items-center gap-2">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 lg:hidden"
                  aria-label="Open menu"
                >
                  <Menu />
                </Button>
              </DialogTrigger>
              <DialogContent
                aria-describedby={undefined}
                className="cms-drawer left-0 top-0 flex h-dvh w-80 max-w-[88vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-l-0 p-0"
              >
                <DialogTitle className="sr-only">Newsroom navigation</DialogTitle>
                {sidebar}
              </DialogContent>
            </Dialog>
            <Button
              variant="ghost"
              size="icon"
              className="hidden shrink-0 lg:inline-flex"
              aria-controls="desk-sidebar"
              aria-expanded={!compact}
              aria-label={toggleLabel}
              title={toggleLabel}
              onClick={toggle}
            >
              {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
              <Link
                activeOptions={{ exact: true }}
                to={editing || previewing ? "/admin/articles" : "/admin"}
                className="hidden sm:inline font-medium text-muted-foreground hover:text-primary"
              >
                {editing || previewing ? "Articles" : "Newsroom"}
              </Link>
              <ChevronRight className="hidden sm:block size-4 text-muted-foreground" aria-hidden />
              <span className="truncate font-semibold" aria-current="page">
                {current}
              </span>
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {newsroom && (
              <Suspense fallback={null}>
                <DeskUtility
                  admin={manager}
                  items={all.map(({ to, label }) => ({ to, label }))}
                  theme={theme}
                  toggle={() => setTheme(theme === "light" ? "navy" : "light")}
                />
                <Notices unread={access.data.unread} admin={manager} />
              </Suspense>
            )}
            <Link
              activeOptions={{ exact: true }}
              to="/"
              className="desk-website inline-flex items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View website in a new tab"
            >
              <span className="hidden sm:inline">View website</span>
              <ArrowUpRight size={17} />
            </Link>
            {create && !editing && (
              <Button className="lg:hidden" size="sm" asChild>
                <Link
                  activeOptions={{ exact: true }}
                  to="/admin/articles/new"
                  aria-label="New article"
                >
                  <PenSquare /> <span className="hidden sm:inline">New article</span>
                </Link>
              </Button>
            )}
          </div>
        </header>
        <main tabIndex={-1} id="cms-content" className="desk-main" data-editor={editing}>
          <WorkspaceScope.Provider value={{ staffId, page: workspacePage(pathname) }}>
            {showDashboard ? (
              <Suspense fallback={<DashboardSkeleton />}>
                {newsroom && role === "super_admin" && <PlatformHealth />}
                {newsroom && <ReviewQueue compact />}
                {(!newsroom || manager) && <NewsroomDashboard />}
              </Suspense>
            ) : (
              children
            )}
          </WorkspaceScope.Provider>
        </main>
      </div>
    </div>
  );
}
