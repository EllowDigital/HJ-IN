import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { getPermalink } from "@/data/publication.functions";
import { canonicalSlug } from "@/lib/share";

export const Route = createFileRoute("/article/$slug")({
  loader: async ({ params }) => {
    if (params.slug.length > 300) throw notFound();
    const story = await getPermalink({ data: { slug: params.slug } });
    if (!story) throw notFound();
    throw redirect({ to: "/news/$slug", params: { slug: canonicalSlug(story) }, statusCode: 301 });
  },
  component: () => null,
});
