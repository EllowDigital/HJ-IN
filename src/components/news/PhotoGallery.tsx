import { PublicationImage } from "@/components/news/PublicationImage";
import { useState } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { usePublication } from "@/data/publication";
import { cn } from "@/lib/utils";
import { SectionHeader } from "./SectionHeader";
import { ShareButton } from "./ShareButton";
import { articleSharePath } from "@/lib/share";

type Photo = {
  articleNumber: number;
  slug: string;
  image: string;
  imageSet?: string | undefined;
  caption: string;
};

export function PhotoCard({
  photo,
  onOpen,
  className,
}: {
  photo: Photo;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn("img-zoom group relative block w-full bg-navy text-left", className)}
    >
      <PublicationImage
        src={photo.image}
        srcSet={photo.imageSet}
        sizes="(min-width: 768px) 36vw, 96vw"
        decoding="async"
        alt={photo.caption}
        loading="lazy"
        width={800}
        height={600}
        className="h-full w-full object-cover"
      />
      <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-navy/90 to-transparent p-3 pt-10 line-clamp-2 text-sm font-semibold text-navy-foreground">
        <Camera className="mr-1.5 inline h-4 w-4" />
        {photo.caption}
      </span>
    </button>
  );
}

export function PhotoGallery({ english = false }: { english?: boolean } = {}) {
  const photoGallery: Photo[] = usePublication(english)
    .articles.filter((article) => Boolean(article.image) && !article.isVideo)
    .slice(0, 5)
    .map((article) => ({
      articleNumber: article.articleNumber,
      slug: article.slug,
      image: article.image,
      imageSet: article.imageSet,
      caption: article.imageCaption || article.title,
    }));
  const [open, setOpen] = useState<number | null>(null);
  const cur = open !== null ? photoGallery[open] : null;
  const step = (d: number) =>
    setOpen((i) => (i === null ? i : (i + d + photoGallery.length) % photoGallery.length));

  if (!photoGallery.length) return null;
  return (
    <section>
      <SectionHeader title={english ? "Photo gallery" : "फ़ोटो गैलरी"} />
      <div
        className={cn(
          "grid grid-cols-2 gap-3",
          photoGallery.length > 2 && "md:grid-cols-4 md:grid-rows-2",
        )}
      >
        {photoGallery.map((p, i) => (
          <PhotoCard
            key={p.articleNumber}
            photo={p}
            onOpen={() => setOpen(i)}
            className={
              i === 0 ? "col-span-2 aspect-[4/3] md:row-span-2 md:aspect-auto" : "aspect-[4/3]"
            }
          />
        ))}
      </div>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent
          closeLabel={english ? "Close" : "बंद करें"}
          aria-describedby={undefined}
          className="max-w-4xl border-0 bg-navy p-0 text-navy-foreground"
        >
          {cur && (
            <figure>
              <PublicationImage
                src={cur.image}
                srcSet={cur.imageSet}
                sizes="(min-width: 900px) 860px, 95vw"
                alt={cur.caption}
                className="max-h-[75vh] w-full object-contain"
              />
              <figcaption className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-4">
                <DialogTitle className="text-base font-semibold">{cur.caption}</DialogTitle>
                <div className="flex shrink-0 gap-2">
                  <ShareButton
                    path={articleSharePath(cur)}
                    english={english}
                    title={cur.caption}
                    className="text-navy-foreground hover:bg-primary hover:text-primary-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label={english ? "Previous" : "पिछला"}
                    className="border border-navy-foreground/30 p-2 hover:bg-primary"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label={english ? "Next" : "अगला"}
                    className="border border-navy-foreground/30 p-2 hover:bg-primary"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </figcaption>
            </figure>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
