import { useEdition } from "@/hooks/useEdition";
import { publicationName, publicationTagline } from "@/lib/brand";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { getSectionLinks } from "@/data/navigation";

import { useQuery } from "@tanstack/react-query";
import { publicationOptions } from "@/data/publication";

const SearchDialog = lazy(() =>
  import("./SearchDialog").then(({ SearchDialog }) => ({ default: SearchDialog })),
);

function TodayDate() {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(
      new Intl.DateTimeFormat("hi-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      }).format(new Date()),
    );
  }, []);
  return <span className="min-w-0 truncate text-xs text-muted-foreground">{text || "\u00a0"}</span>;
}

export function NavLinks({
  onNavigate,
  className,
  itemClassName,
}: {
  onNavigate?: () => void;
  className?: string;
  itemClassName?: string;
}) {
  const publication = useQuery(publicationOptions()).data;
  const english = useEdition() === "en" && !!publication?.upgraded;
  const sections = getSectionLinks(
    (publication?.categories ?? []).map((c) =>
      english ? { ...c, name_hi: c.name_en || c.name_hi } : c,
    ),
  );
  return (
    <ul className={className}>
      {publication?.upgraded && (
        <li className="shrink-0">
          {english ? (
            <Link to="/" className={itemClassName} onClick={onNavigate} lang="hi">
              हिन्दी
            </Link>
          ) : (
            <Link
              to="/category/$slug"
              params={{ slug: "latest" }}
              search={{ lang: "en" }}
              className={itemClassName}
              onClick={onNavigate}
              lang="en"
            >
              English
            </Link>
          )}
        </li>
      )}
      {!english && (
        <li className="shrink-0">
          <Link
            to="/"
            onClick={onNavigate}
            activeOptions={{ exact: true }}
            className={itemClassName}
            activeProps={{ "data-active": "true" }}
          >
            {"होम"}
          </Link>
        </li>
      )}
      <li className="shrink-0">
        <Link
          to="/category/$slug"
          search={english ? { lang: "en" } : {}}
          params={{ slug: "latest" }}
          onClick={onNavigate}
          className={itemClassName}
          activeProps={{ "data-active": "true" }}
        >
          {english ? "Latest" : "ताज़ा"}
        </Link>
      </li>
      {sections.map((section) => (
        <li key={section.slug} className="shrink-0">
          <Link
            to="/category/$slug"
            search={english ? { lang: "en" } : {}}
            params={{ slug: section.slug }}
            onClick={onNavigate}
            className={itemClassName}
            activeProps={{ "data-active": "true" }}
          >
            {section.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Header() {
  const settings = useQuery(publicationOptions()).data?.settings;

  useEffect(() => {
    if (!settings?.favicon_url) return;
    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'));
    const previous = icons.map((icon) => ({
      icon,
      href: icon.getAttribute("href"),
      type: icon.getAttribute("type"),
      sizes: icon.getAttribute("sizes"),
    }));
    for (const { icon } of previous) {
      icon.setAttribute("href", settings.favicon_url);
      icon.removeAttribute("type");
      icon.removeAttribute("sizes");
    }
    return () => {
      for (const { icon, href, type, sizes } of previous) {
        if (href === null) icon.removeAttribute("href");
        else icon.setAttribute("href", href);
        if (type === null) icon.removeAttribute("type");
        else icon.setAttribute("type", type);
        if (sizes === null) icon.removeAttribute("sizes");
        else icon.setAttribute("sizes", sizes);
      }
    };
  }, [settings?.favicon_url]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="publication-header">
      <div className="container-news masthead">
        <div className="masthead-left">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" aria-label="मेनू" className="masthead-button">
                <Menu aria-hidden />
                <span>मेनू</span>
              </Button>
            </SheetTrigger>
            <SheetContent
              closeLabel="बंद करें"
              side="left"
              aria-describedby={undefined}
              className="w-80 max-w-[88vw] overflow-y-auto p-0"
            >
              <SheetTitle className="border-b-2 border-primary px-5 pb-5 pt-14 font-display text-2xl text-primary">
                {settings?.name_hi || publicationName}
              </SheetTitle>
              <NavLinks
                onNavigate={() => setMenuOpen(false)}
                className="flex flex-col px-4 py-3"
                itemClassName="block border-b border-border px-2 py-3 font-semibold hover:text-primary data-[active=true]:text-primary"
              />
              <Link
                to="/contact"
                className="mx-6 block py-3 text-primary"
                onClick={() => setMenuOpen(false)}
              >
                संपर्क करें
              </Link>
            </SheetContent>
          </Sheet>
          <TodayDate />
        </div>
        <Link to="/" className="publication-brand">
          <span className="brand-line">
            {settings?.logo_url && (
              <img src={settings.logo_url} alt="" width="56" height="56" decoding="async" />
            )}
            <span>
              {settings?.name_hi && settings.name_hi !== publicationName ? (
                settings.name_hi
              ) : (
                <>
                  हिन्दुस्तान <strong>जनमत</strong>
                </>
              )}
            </span>
          </span>
          <span className="brand-motto">{settings?.tagline || publicationTagline}</span>
        </Link>
        <div className="masthead-right">
          <Link to="/contact" className="hover:text-primary">
            संपर्क करें
          </Link>
          <Button
            type="button"
            variant="outline"
            onClick={() => setSearchOpen(true)}
            aria-label="खोजें"
            className="masthead-button"
          >
            <Search aria-hidden />
            <span>खोजें</span>
          </Button>
        </div>
      </div>
      <nav aria-label="मुख्य नेविगेशन" className="section-nav">
        <NavLinks className="container-news" itemClassName="section-link" />
      </nav>
      {searchOpen && (
        <Suspense
          fallback={
            <span role="status" className="search-wait">
              खोज खुल रही है…
            </span>
          }
        >
          <SearchDialog open onOpenChange={setSearchOpen} />
        </Suspense>
      )}
    </header>
  );
}
