import { PublicationImage } from "@/components/news/PublicationImage";
import type { Article } from "@/data/news";

type StoryPhoto = Pick<Article, "image" | "imageSet" | "imageAlt" | "title">;

export function StoryImage({
  story,
  sizes,
  priority = false,
  className = "h-full w-full object-cover",
}: {
  story: StoryPhoto;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  if (!story.image) return null;
  return (
    <PublicationImage
      src={story.image}
      srcSet={story.imageSet}
      sizes={story.imageSet ? sizes : undefined}
      alt={story.imageAlt || story.title}
      width={1200}
      height={675}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={className}
    />
  );
}
