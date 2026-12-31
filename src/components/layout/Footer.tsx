import { lazy, Suspense } from "react";
const Newsletter = lazy(() =>
  import("@/components/news/Newsletter").then((m) => ({ default: m.Newsletter })),
);
import { useEdition } from "@/hooks/useEdition";
import { publicationName, publicationTagline } from "@/lib/brand";
import { Link } from "@tanstack/react-router";
import { getSectionLinks } from "@/data/navigation";
import { useQuery } from "@tanstack/react-query";
import { publicationOptions } from "@/data/publication";

const socialLabels: Record<string, string> = {
  facebook: "फ़ेसबुक",
  instagram: "इंस्टाग्राम",
  youtube: "यूट्यूब",
  whatsapp: "व्हाट्सऐप",
  telegram: "टेलीग्राम",
  x: "एक्स",
  twitter: "एक्स",
  linkedin: "लिंक्डइन",
};
export function Footer() {
  const edition = useEdition();
  const publication = useQuery(publicationOptions(edition === "en")).data;
  const settings = publication?.settings;
  const english = edition === "en" && !!publication?.upgraded;
  const sections = getSectionLinks(
    (publication?.categories ?? []).map((c) =>
      english ? { ...c, name_hi: c.name_en || c.name_hi } : c,
    ),
  );
  return (
    <footer className="publication-footer mt-12 border-t-4 border-primary bg-navy text-navy-foreground">
      {publication?.acceptingSubscriptions && (
        <Suspense fallback={null}>
          <Newsletter categories={publication.categories} english={english} />
        </Suspense>
      )}
      <div className="container-news grid gap-8 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-16">
        <div className="min-w-0">
          <Link
            to="/"
            search={english ? { lang: "en" } : {}}
            className="font-display text-3xl font-bold"
          >
            {settings?.name_hi ?? publicationName}
          </Link>

          <p className="mt-3 font-semibold">{settings?.tagline ?? publicationTagline}</p>
          <p className="mt-3 max-w-md text-sm text-navy-foreground/70">
            {english
              ? "Hindustan Janmat covers national, state and local news."
              : settings?.footer ||
                "हिन्दुस्तान जनमत एक स्वतंत्र हिंदी समाचार मंच है। यहाँ पढ़ें देश, प्रदेश और अपने शहर की ख़बरें।"}
          </p>
          {settings?.contact_email && (
            <a className="mt-3 block break-all text-sm" href={`mailto:${settings.contact_email}`}>
              {settings.contact_email}
            </a>
          )}
          {settings?.contact_phone && <p className="mt-2 text-sm">{settings.contact_phone}</p>}
          {settings?.address && <p className="mt-2 text-sm">{settings.address}</p>}
          <div className="social-links mt-5 flex flex-wrap gap-2">
            {Object.entries(settings?.social_links ?? {}).map(([name, url]) => (
              <a
                key={name}
                href={url}
                rel="noopener noreferrer"
                target="_blank"
                className="text-sm capitalize hover:underline"
              >
                {socialLabels[name.toLowerCase()] ?? name}
              </a>
            ))}
          </div>
        </div>
        <nav aria-label={english ? "Footer links" : "फ़ुटर नेविगेशन"} className="min-w-0">
          <h3 className="mb-4 border-b border-navy-foreground/20 pb-3 font-sans text-sm font-semibold">
            {english ? "Sections" : "समाचार खंड"}
          </h3>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2 font-semibold">
            <li>
              <Link to="/" search={english ? { lang: "en" } : {}} className="hover:underline">
                {english ? "Home" : "होम"}
              </Link>
            </li>
            <li>
              <Link
                to="/category/$slug"
                search={english ? { lang: "en" } : {}}
                params={{ slug: "latest" }}
                className="hover:underline"
              >
                {english ? "Latest" : "ताज़ा"}
              </Link>
            </li>
            {sections.map((section) => (
              <li key={section.slug} className="min-w-0 break-words">
                <Link
                  to="/category/$slug"
                  search={english ? { lang: "en" } : {}}
                  params={{ slug: section.slug }}
                  className="hover:underline"
                >
                  {section.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-navy-foreground/15">
        <div className="container-news flex flex-col gap-3 py-4 text-xs text-navy-foreground/70 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <span>
            © {new Date().getFullYear()} {settings?.name_hi ?? publicationName}.{" "}
            {english ? "All rights reserved." : "सर्वाधिकार सुरक्षित।"}
          </span>
          <div className="flex flex-wrap gap-5">
            <Link to="/contact" className="hover:underline">
              {english ? "Contact" : "संपर्क करें"}
            </Link>
            <Link to="/admin/login" className="hover:underline">
              {english ? "Staff login" : "स्टाफ प्रवेश"}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
