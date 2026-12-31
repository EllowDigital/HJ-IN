import { publicPageHeaders } from "@/lib/public-cache";
import { publicationName, publicationTagline } from "@/lib/brand";
import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/news/HomePage";
import { publicationOptions } from "@/data/publication";
import { absoluteSiteUrl } from "@/lib/site-url";

export const Route = createFileRoute("/")({
  headers: () => publicPageHeaders,
  loader: async ({ context }) => {
    await context.queryClient.fetchQuery(publicationOptions());
  },
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: `${publicationName} — ${publicationTagline}` },
      {
        name: "description",
        content: "हिन्दुस्तान जनमत की प्रकाशित ख़बरें और समाचार खंड — हिंदी में।",
      },
      { property: "og:title", content: publicationName },
      { property: "og:description", content: publicationTagline },
      { property: "og:url", content: absoluteSiteUrl("/") },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "NewsMediaOrganization",
          name: publicationName,
          alternateName: "Hindustan Janmat",
          url: absoluteSiteUrl("/"),
          logo: absoluteSiteUrl("/web-app-manifest-512x512.png"),
        }),
      },
    ],
    links: [{ rel: "canonical", href: absoluteSiteUrl("/") }],
  }),
  component: HomePage,
});
