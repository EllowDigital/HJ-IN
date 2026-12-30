import { Link2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { shareTargets } from "@/lib/share";
import { cn } from "@/lib/utils";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const done = document.execCommand?.("copy") ?? false;
    field.remove();
    return done;
  }
}

/** Shares a permanent link to a story or section; `path` is resolved against the current site. */
export function ShareButton({
  path,
  title,
  variant = "icon",
  className,
}: {
  path: string;
  title: string;
  variant?: "icon" | "bar";
  className?: string;
}) {
  const link = () => new URL(path, window.location.origin).href;
  const copy = async () => {
    const url = link();
    if (await copyText(url)) toast.success("लिंक कॉपी हो गया");
    else toast.message("लिंक कॉपी करें", { description: url });
  };
  const share = async () => {
    const url = link();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copy();
  };
  const open = (target: "whatsapp" | "facebook" | "x" | "telegram") =>
    window.open(shareTargets(link(), title)[target], "_blank", "noopener,noreferrer");

  if (variant === "icon")
    return (
      <button
        type="button"
        onClick={share}
        aria-label={`${"शेयर करें"}: ${title}`}
        title={"शेयर करें"}
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-paper hover:text-primary focus-visible:outline-2 focus-visible:outline-primary",
          className,
        )}
      >
        <Share2 className="h-4 w-4" aria-hidden />
      </button>
    );

  const item =
    "inline-flex min-h-11 rounded-lg items-center gap-1.5 border border-border px-3 text-sm font-semibold transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-primary";
  return (
    <div
      role="group"
      aria-label={"शेयर करें"}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      <span className="kicker mr-1">{"शेयर करें"}</span>
      <button type="button" className={item} onClick={() => open("whatsapp")}>
        व्हाट्सऐप
      </button>
      <button type="button" className={item} onClick={() => open("facebook")}>
        फ़ेसबुक
      </button>
      <button type="button" className={item} onClick={() => open("x")}>
        एक्स
      </button>
      <button type="button" className={item} onClick={() => open("telegram")}>
        टेलीग्राम
      </button>
      <button type="button" className={item} onClick={copy}>
        <Link2 className="h-4 w-4" aria-hidden /> {"लिंक कॉपी करें"}
      </button>
      <button type="button" className={item} onClick={share}>
        <Share2 className="h-4 w-4" aria-hidden /> {"और विकल्प"}
      </button>
    </div>
  );
}
