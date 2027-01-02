import { ShareButton } from "@/components/news/ShareButton";
import { articleSharePath } from "@/lib/share";

export function ShareStory({
  number,
  title,
  slug,
}: {
  number: number;
  title: string;
  slug?: string | undefined;
}) {
  const path = articleSharePath(slug ? { slug, articleNumber: number } : number);
  return <ShareButton path={path} title={title} english triggerLabel="Share article" />;
}
