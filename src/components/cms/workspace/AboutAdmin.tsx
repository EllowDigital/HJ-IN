import { SocialIcon } from "@/components/ui/SocialIcon";
import { ExternalLink, Info } from "lucide-react";
import { version } from "../../../../package.json";
import { publicationName, publicationTagline } from "@/lib/brand";
import { CMSPageHeader, CMSPanel } from "./WorkspaceUI";

export function AboutAdmin() {
  return (
    <div className="max-w-3xl">
      <CMSPageHeader title="About" icon={Info} description="Hindustan Janmat admin panel" />
      <CMSPanel title="Newsroom CMS">
        <div className="border-s-4 border-primary ps-4 py-1 mb-6" lang="hi">
          <p className="font-display text-xl font-extrabold leading-relaxed">{publicationName}</p>
          <p className="text-sm text-muted-foreground">{publicationTagline}</p>
        </div>
        <dl className="divide-y border-y text-sm [&>div]:grid [&>div]:gap-1 [&>div]:py-4 sm:[&>div]:grid-cols-[12rem_minmax(0,1fr)] [&_dt]:text-muted-foreground [&_dd]:font-semibold">
          <div>
            <dt>Admin panel version</dt>
            <dd className="font-mono tabular-nums">{version}</dd>
          </div>
          <div>
            <dt>Last updated</dt>
            <dd>
              <time dateTime="2026-01-01">1 January 2026</time>
            </dd>
          </div>
          <div>
            <dt>Developed by</dt>
            <dd>
              <a
                className="inline-flex items-center gap-1.5 text-primary underline underline-offset-4"
                href="https://github.com/EllowDigital"
                target="_blank"
                rel="noopener noreferrer"
              >
                <SocialIcon platform="github" size={17} />
                EllowDigital
                <ExternalLink aria-hidden size={14} />
              </a>
            </dd>
          </div>
        </dl>
      </CMSPanel>
    </div>
  );
}
