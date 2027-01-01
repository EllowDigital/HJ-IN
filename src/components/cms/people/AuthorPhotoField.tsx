import { AuthorPhoto } from "@/components/news/AuthorPhoto";
import { MediaPicker } from "../media/MediaPicker";
import type { MediaChoice } from "@/lib/cms/media";

export function AuthorPhotoField({
  name,
  photo,
  value,
  onChange,
}: {
  name: string;
  photo: string | null;
  value: string | null;
  onChange: (photo: MediaChoice | null) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border p-3 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-3">
        <AuthorPhoto name={name} photo={photo} size="size-16 text-xl" />
        <MediaPicker label="Author photo" portrait value={value} onChange={onChange} />
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        This photo appears on public bylines after saving. Use a square portrait with the face
        centred.
      </p>
    </div>
  );
}
