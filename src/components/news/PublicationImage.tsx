import { useState, type ImgHTMLAttributes } from "react";
import pressCard from "@/assets/press-card.jpg";

// A failed responsive candidate must also clear srcset, or the browser selects it again.
export function PublicationImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  const [failed, setFailed] = useState<string>();
  if (!props.src) return null;
  if (failed === props.src)
    return (
      <img
        className={props.className}
        width={props.width}
        height={props.height}
        src={pressCard}
        alt="Hindustan Janmat"
        loading={props.loading}
      />
    );
  return <img {...props} onError={() => setFailed(props.src)} />;
}
