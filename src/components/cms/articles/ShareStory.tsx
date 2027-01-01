import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { articleSharePath } from "@/lib/share";
import { absoluteSiteUrl } from "@/lib/site-url";

export function ShareStory({
  number,
  title,
  slug,
}: {
  number: number;
  title: string;
  slug?: string | undefined;
}) {
  async function share() {
    const url = absoluteSiteUrl(articleSharePath(slug ? { slug, articleNumber: number } : number));
    try {
      if (navigator.share) await navigator.share({ url, title });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied.");
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        toast.message("Copy this link", { description: url });
    }
  }
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      aria-label="Share article"
      title="Share article"
      onClick={share}
    >
      <Share2 />
    </Button>
  );
}
