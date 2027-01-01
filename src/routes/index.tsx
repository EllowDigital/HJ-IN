import pressCard from "@/assets/press-card.jpg";
import { publicPageHeaders } from "@/lib/public-cache";
import { publicationName, publicationTagline } from "@/lib/brand";
import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/news/HomePage";
import { publicationOptions } from "@/data/publication";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/")({
  headers: () => publicPageHeaders,
  validateSearch: (search: Record<string, unknown>): { lang?: "en" | undefined } =>
    search["lang"] === "en" ? { lang: "en" } : {},
  loaderDeps: ({ search }) => ({ english: search.lang === "en" }),
  loader: async ({ context, deps }) => {
    const home = await context.queryClient.fetchQuery(publicationOptions(deps.english));
    return { english: deps.english, upgraded: home.upgraded };
  },
  head: ({ loaderData }) => {
    const english = loaderData?.english;
    const url = absoluteSiteUrl(english ? "/?lang=en" : "/");
    const name = english ? "Hindustan Janmat" : publicationName;
    const summary = english
      ? "Latest news, local reporting and analysis from Hindustan Janmat."
      : "हिन्दुस्तान जनमत की प्रकाशित ख़बरें और समाचार खंड — हिंदी में।";
    return {
      meta: [
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        {
          title: english
            ? "Hindustan Janmat — English news"
            : publicationName + " — " + publicationTagline,
        },
        { name: "description", content: summary },
        { property: "og:title", content: name },
        { property: "og:description", content: summary },
        { property: "og:url", content: url },
        { property: "og:image", content: absoluteSiteUrl(pressCard) },
        { name: "twitter:image", content: absoluteSiteUrl(pressCard) },
        { property: "og:locale", content: english ? "en_IN" : "hi_IN" },
      ],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": absoluteSiteUrl("/#website"),
            url: absoluteSiteUrl("/"),
            name: publicationName,
            alternateName: "Hindustan Janmat",
            inLanguage: loaderData?.upgraded ? ["hi-IN", "en-IN"] : ["hi-IN"],
            publisher: { "@id": absoluteSiteUrl("/#publisher") },
          }),
        },
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": ["Organization", "NewsMediaOrganization"],
            "@id": absoluteSiteUrl("/#publisher"),
            name: publicationName,
            alternateName: "Hindustan Janmat",
            url: absoluteSiteUrl("/"),
            logo: absoluteSiteUrl("/web-app-manifest-512x512.png"),
          }),
        },
      ],
      links: [
        { rel: "canonical", href: url },
        ...(loaderData?.upgraded
          ? [
              { rel: "alternate", hrefLang: "hi-IN", href: absoluteSiteUrl("/") },
              { rel: "alternate", hrefLang: "en-IN", href: absoluteSiteUrl("/?lang=en") },
            ]
          : []),
      ],
    };
  },
  component: FrontPage,
});
function FrontPage() {
  const { english } = Route.useLoaderData();
  return <HomePage english={english} />;
}
