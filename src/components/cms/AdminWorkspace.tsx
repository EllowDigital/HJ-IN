import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Menu,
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
  ShieldCheck,
  Settings,
  UserCircle,
  type LucideIcon,
} from "lucide-react";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { supabase } from "@/integrations/supabase/public-client";
import { Button } from "@/components/ui/button";
import { DashboardSkeleton } from "@/components/loading/Loaders";
import { WorkspaceSkeleton } from "@/components/loading/Loaders";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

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
  | "/admin/profile";
type NavItem = { to: To; label: string; icon: LucideIcon };

const NewsroomDashboard = lazy(() => import("./NewsroomDashboard"));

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
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const access = useQuery({ queryKey: ["staff-access"], queryFn: () => accessFn(), retry: false });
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
          <Link to="/admin/login">Staff sign in</Link>
        </Button>
      </div>
    );
  const role = access.data?.role ?? "";
  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: "Newsroom",
      items: [
        { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
        { to: "/admin/articles", label: "Articles", icon: FileText },
        { to: "/admin/articles/new", label: "Write news", icon: PenSquare },
        { to: "/admin/media", label: "Media library", icon: Image },
      ],
    },
    ...(role !== "journalist"
      ? [
          {
            title: "Publication",
            items: [
              { to: "/admin/categories", label: "Categories", icon: FolderTree },
              { to: "/admin/tags", label: "Tags", icon: Tags },
              { to: "/admin/authors", label: "Authors", icon: Users },
              { to: "/admin/breaking-news", label: "Breaking news", icon: Megaphone },
              { to: "/admin/analytics", label: "Analytics", icon: BarChart3 },
            ] as NavItem[],
          },
        ]
      : []),
    ...(["admin", "super_admin"].includes(role)
      ? [
          {
            title: "Administration",
            items: [
              { to: "/admin/contacts", label: "Contact inbox", icon: Inbox },
              { to: "/admin/staff", label: "Staff", icon: ShieldCheck },
              { to: "/admin/settings", label: "Website settings", icon: Settings },
            ] as NavItem[],
          },
        ]
      : []),
    { title: "Account", items: [{ to: "/admin/profile", label: "My profile", icon: UserCircle }] },
  ];
  const all = groups.flatMap((g) => g.items);
  const isActive = (to: To) => {
    if (to === "/admin") return pathname === "/admin" || pathname === "/admin/";
    if (to === "/admin/articles")
      return pathname.startsWith("/admin/articles") && !pathname.startsWith("/admin/articles/new");
    return pathname.startsWith(to);
  };
  const current = [...all].reverse().find((i) => isActive(i.to))?.label ?? "Editorial workspace";

  const sidebar = (
    <div className="desk-nav flex h-full min-h-0 flex-col">
      <Link to="/admin" className="desk-brand">
        <span className="brand-mark" aria-hidden>
          HJ
        </span>
        <span>
          HINDUSTAN JANMAT<small>Editorial desk</small>
        </span>
      </Link>
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="CMS">
        {groups.map((g) => (
          <div key={g.title} className="mb-4">
            <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[.15em] text-slate-400">
              {g.title}
            </p>
            {g.items.map((item) => {
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className="desk-nav-link"
                >
                  <item.icon className="size-[18px] shrink-0" aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="desk-account">
        <Link to="/admin/profile" className="flex items-center gap-3 min-w-0">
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
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {access.data.profile.full_name || "Staff member"}
            </p>
            <p className="text-xs capitalize text-slate-300">{role.replace("_", " ")}</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={logout}
          className="grid place-items-center size-11 hover:bg-white/10 rounded-lg"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={17} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="cms-workspace min-h-dvh bg-secondary lg:grid lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh bg-navy lg:block">{sidebar}</aside>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-describedby={undefined}
          className="cms-drawer text-white left-0 top-0 flex h-dvh w-80 max-w-[88vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-l-0 p-0"
        >
          <DialogTitle className="sr-only">Newsroom navigation</DialogTitle>
          {sidebar}
        </DialogContent>
      </Dialog>
      <div className="min-w-0">
        <header className="desk-toolbar sticky top-0 z-40 grid h-16 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-background px-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 lg:hidden"
              aria-label="Open menu"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <Menu />
            </Button>
            <div className="flex min-w-0 items-center gap-2">
              <Link
                to="/admin"
                className="hidden sm:inline text-sm font-medium text-muted-foreground hover:text-primary"
              >
                Newsroom
              </Link>
              <ChevronRight className="hidden sm:block size-4 text-muted-foreground" aria-hidden />
              <span className="block truncate text-sm font-semibold">{current}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 min-h-11 text-sm font-medium text-muted-foreground hover:text-primary"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View website in a new tab"
            >
              <span className="hidden sm:inline">View website</span>
              <ArrowUpRight size={17} />
            </Link>
            {pathname !== "/admin/articles/new" && (
              <Button size="sm" asChild>
                <Link to="/admin/articles/new" aria-label="Write news">
                  <PenSquare /> <span className="hidden sm:inline">Write news</span>
                </Link>
              </Button>
            )}
          </div>
        </header>
        <a
          href="#cms-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:p-3"
        >
          Skip to workspace content
        </a>
        <main
          tabIndex={-1}
          id="cms-content"
          className="mx-auto min-w-0 max-w-[1440px] px-3 py-5 sm:p-6 xl:px-9 xl:py-8"
        >
          {showDashboard ? (
            <Suspense fallback={<DashboardSkeleton />}>
              <NewsroomDashboard />
            </Suspense>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
