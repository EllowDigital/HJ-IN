import { createFileRoute } from "@tanstack/react-router";
import { adminHead } from "@/lib/cms/metadata";
import ReviewQueue, { ReviewStory } from "@/components/cms/desk/ReviewQueue";
export const Route = createFileRoute("/_authenticated/admin/desk")({
  ssr: false,
  head: () => adminHead("Review desk"),
  validateSearch: (input: Record<string, unknown>): { story?: string } =>
    typeof input["story"] === "string" && /^[a-f\d-]{36}$/i.test(input["story"])
      ? { story: input["story"] }
      : {},
  component: Desk,
});
function Desk() {
  const { staff } = Route.useRouteContext();
  const { story } = Route.useSearch();
  if (!staff.newsroom) return <p>The review desk is offline.</p>;
  return story ? <ReviewStory key={story} id={story} access={staff} /> : <ReviewQueue />;
}
