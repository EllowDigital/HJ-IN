import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { SocialIcon } from "@/components/ui/SocialIcon";
import { platformName } from "@/lib/social";
import { Link2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { shareTargets } from "@/lib/share";
import { absoluteSiteUrl } from "@/lib/site-url";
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
    const previous = document.activeElement;
    try {
      field.select();
      return document.execCommand?.("copy") ?? false;
    } catch {
      return false;
    } finally {
      field.remove();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
  }
}

/** Only share public publication URLs, even from a preview host. */
export function ShareButton({
  path,
  title,
  variant = "icon",
  english = false,
  className,
  triggerLabel,
}: {
  path: string;
  english?: boolean;
  title: string;
  variant?: "icon" | "bar";
  className?: string;
  triggerLabel?: string;
}) {
  const label = english ? "Share" : "शेयर करें";
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (variant === "bar")
    return <ShareActions path={path} title={title} english={english} className={className} />;
  return (
    <>
      <button
        type="button"
        ref={trigger}
        onClick={() => setOpen(true)}
        aria-label={triggerLabel ?? label + " · " + title}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-paper hover:text-primary focus-visible:outline-2 focus-visible:outline-primary",
          className,
        )}
      >
        <Share2 className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent
            closeLabel={english ? "Close" : "बंद करें"}
            className="max-w-sm"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              trigger.current?.focus();
            }}
          >
            <DialogTitle className="pe-8">{label}</DialogTitle>
            <DialogDescription className="break-words leading-relaxed">{title}</DialogDescription>
            <ShareActions path={path} title={title} english={english} compact />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

const networks = ["whatsapp", "facebook", "x", "telegram", "linkedin"] as const;
function ShareActions({
  path,
  title,
  english,
  className,
  compact = false,
}: {
  path: string;
  title: string;
  english: boolean;
  className?: string | undefined;
  compact?: boolean;
}) {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(typeof navigator.share === "function"), []);
  const label = english ? "Share" : "शेयर करें";
  const url = absoluteSiteUrl(path);
  const targets = shareTargets(url, title);
  const copy = async () => {
    if (await copyText(url)) toast.success(english ? "Link copied" : "लिंक कॉपी हो गया");
    else toast.message(english ? "Copy link" : "लिंक कॉपी करें", { description: url });
  };
  async function share() {
    try {
      await navigator.share({ title, url });
    } catch (error) {
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError")
        return;
      await copy();
    }
  }
  const copyLabel = english ? "Copy link" : "लिंक कॉपी करें";
  const more = english ? "More sharing options" : "और विकल्प";
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("share-actions flex items-center gap-2 flex-wrap", className)}
    >
      {!compact && <span className="kicker mr-1">{label}</span>}
      <div className="flex flex-wrap items-center gap-1.5">
        {networks.map((key) => {
          const name = platformName(key, english);
          return (
            <a
              key={key}
              href={targets[key]}
              aria-label={name}
              title={name}
              target="_blank"
              rel="noopener noreferrer"
              className="social-icon"
              data-platform={key}
            >
              <SocialIcon platform={key} />
            </a>
          );
        })}
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={copyLabel}
          title={copyLabel}
          className="social-icon"
          onClick={copy}
        >
          <Link2 size={20} aria-hidden />
        </button>
        {native && (
          <button
            type="button"
            aria-label={more}
            title={more}
            className="social-icon"
            onClick={share}
          >
            <Share2 size={19} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
