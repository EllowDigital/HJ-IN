import { publicationName, publicationTagline } from "@/lib/brand";
import { forgetPasswordEmail, rememberPasswordEmail } from "@/lib/cms/auth-recovery";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  ClientOnly,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import headlineFont from "@fontsource/martel/files/martel-devanagari-800-normal.woff2?url";
import textFont from "@fontsource/mukta/files/mukta-devanagari-400-normal.woff2?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { loadStaffClient } from "@/lib/cms/staff-client";
import { Toaster } from "@/components/ui/sonner";
import { RouteProgress, SplashScreen, WorkspaceSkeleton } from "@/components/loading/Loaders";
import { trackPageView } from "@/lib/gtm";

const actionClass =
  "inline-flex min-h-11 items-center justify-center px-5 text-sm font-semibold transition-colors";

function useAdminRoute() {
  return useRouterState({ select: (s) => /^\/admin(?:\/|$)/.test(s.location.pathname) });
}
function NotFoundComponent() {
  if (useAdminRoute())
    return (
      <div className="container-news py-16 text-center">
        <h1 className="text-3xl">Page not found</h1>
        <Link className={actionClass} to="/admin">
          Return to the newsroom
        </Link>
      </div>
    );
  return (
    <div className="container-news py-16 sm:py-24">
      <div className="mx-auto max-w-xl border-y-[3px] border-rule px-4 py-12 text-center">
        <p className="font-display text-6xl font-bold text-primary">404</p>
        <h1 lang="hi" className="mt-4 font-display text-2xl font-bold sm:text-3xl">
          यह पन्ना नहीं मिला
        </h1>
        <p className="mt-2 text-muted-foreground">
          <span lang="hi">यह पता बदल गया है या अब उपलब्ध नहीं है।</span>{" "}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            to="/"
            className={`${actionClass} bg-primary text-primary-foreground hover:bg-primary-deep`}
          >
            होम
          </Link>
          <Link
            to="/category/$slug"
            params={{ slug: "latest" }}
            search={{ page: 1 }}
            className={`${actionClass} border border-border hover:border-primary hover:text-primary`}
          >
            ताज़ा ख़बरें
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const admin = useAdminRoute();
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  if (admin)
    return (
      <div className="container-news py-16 text-center">
        <h1 className="text-3xl">Could not load the newsroom</h1>
        <button
          type="button"
          className={actionClass}
          onClick={() => {
            void router.invalidate();
            reset();
          }}
        >
          Try again
        </button>
      </div>
    );

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-xl border-y-[3px] border-rule px-4 py-12 text-center">
        <p className="font-display text-3xl font-bold text-primary">{publicationName}</p>
        <h1 lang="hi" className="mt-5 font-display text-2xl font-bold">
          यह पन्ना अभी नहीं खुल सका
        </h1>
        <p className="mt-2 text-muted-foreground">
          <span lang="hi">कृपया दोबारा कोशिश करें या होम पर लौटें।</span>{" "}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className={`${actionClass} bg-primary text-primary-foreground hover:bg-primary-deep`}
          >
            दोबारा कोशिश करें
          </button>
          <a
            href="/"
            className={`${actionClass} border border-border hover:border-primary hover:text-primary`}
          >
            होम
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: publicationName },
      { name: "description", content: publicationTagline },
      { name: "author", content: publicationName },
      { name: "theme-color", content: "#bb182d" },
      { property: "og:site_name", content: publicationName },
      { property: "og:locale", content: "hi_IN" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://res.cloudinary.com" },
      ...[headlineFont, textFont].map((href) => ({
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href,
        crossOrigin: "anonymous" as const,
      })),
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon", sizes: "any" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const admin = useAdminRoute();
  return (
    <html lang={admin ? "en" : "hi"}>
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `if(!window.__hjGtmInitialized){window.__hjGtmInitialized=true;(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!=='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-PFNQ8RV5');}`,
          }}
        />
      </head>
      <body>
        <noscript>
          <iframe
            src="https://www.googletagmanager.com/ns.html?id=GTM-PFNQ8RV5"
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
            title="Google Tag Manager"
          />
        </noscript>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const isAdmin = useAdminRoute();
  const pageHref = useRouterState({ select: (state) => state.location.href });
  useEffect(() => {
    trackPageView(pageHref);
  }, [pageHref]);
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const updates = new BroadcastChannel("hj-publication");
    updates.onmessage = () => {
      if (isAdmin) return;
      for (const key of ["published-news", "story", "published-list"]) {
        queryClient.removeQueries({ queryKey: [key], type: "inactive" });
      }
      void queryClient
        .invalidateQueries({ queryKey: ["published-news"] })
        .then(() => router.invalidate());
    };
    return () => updates.close();
  }, [isAdmin, queryClient, router]);
  useEffect(() => {
    // Only staff screens, or an email link that landed elsewhere, need the Auth client.
    if (!isAdmin && !window.location.hash.includes("access_token=")) return;
    let previousUser: string | null | undefined;
    let active = true;
    let stop = () => {};
    const listen = (supabase: Awaited<ReturnType<typeof loadStaffClient>>) => {
      if (!active) return;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        const nextUser = session?.user.id ?? null;
        const sameUser = previousUser === nextUser;
        previousUser = nextUser;
        if (event === "SIGNED_IN" && sameUser) return;
        if (event === "PASSWORD_RECOVERY") rememberPasswordEmail();
        if (event === "SIGNED_OUT") forgetPasswordEmail();
        if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
        if (event === "SIGNED_OUT" || !sameUser) queryClient.clear();
        else void queryClient.invalidateQueries({ queryKey: ["staff-access"] });
        router.invalidate();
      });
      stop = () => data.subscription.unsubscribe();
    };
    void loadStaffClient().then(listen, () => {});
    return () => {
      active = false;
      stop();
    };
  }, [isAdmin, queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <SplashScreen />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}

      <RouteProgress admin={isAdmin} />
      {!isAdmin && (
        <>
          <a href="#news-content" className="skip-to-news">
            मुख्य समाचार पर जाएँ
          </a>
          <Header />
        </>
      )}
      {isAdmin ? (
        <ClientOnly fallback={<WorkspaceSkeleton />}>
          <Outlet />
        </ClientOnly>
      ) : (
        <main id="news-content" tabIndex={-1}>
          <Outlet />
        </main>
      )}
      {!isAdmin && <Footer />}
      <Toaster />
    </QueryClientProvider>
  );
}
