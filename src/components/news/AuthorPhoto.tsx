import { useState } from "react";

// The adjacent byline is the accessible name. Do not publish private staff avatars here.
export function AuthorPhoto({
  name,
  photo,
  size = "size-9",
}: {
  name: string;
  photo?: string | null | undefined;
  size?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const style =
    size +
    " inline-grid shrink-0 place-items-center rounded-full bg-secondary align-middle text-secondary-foreground object-cover";
  return photo && failed !== photo ? (
    <img
      className={style}
      alt=""
      width={36}
      height={36}
      loading="lazy"
      src={photo}
      onError={() => setFailed(photo)}
    />
  ) : (
    <span className={style} aria-hidden="true">
      {Array.from(name.trim())[0] || "?"}
    </span>
  );
}
