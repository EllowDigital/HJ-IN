import { Facebook, Github, Globe, Instagram, Linkedin, Youtube } from "lucide-react";
import { type SocialPlatform, platformName, socialProfile } from "@/lib/social";

export function SocialIcon({
  platform,
  size = 21,
}: {
  platform?: SocialPlatform | undefined;
  size?: number;
}) {
  const common = { width: size, height: size, "aria-hidden": true, focusable: false } as const;
  if (platform === "whatsapp")
    return (
      <svg {...common} viewBox="0 0 24 24" fill="currentColor">
        <path
          fillRule="evenodd"
          d="M12 1a10.83 10.83 0 0 0-9.47 16.1L1 23l6.02-1.52A10.85 10.85 0 1 0 12 1Zm0 1.93a8.93 8.93 0 1 1-4.42 16.69l-.34-.2-3.57.91.92-3.46-.22-.36A8.92 8.92 0 0 1 12 2.93Z"
        />
        <path d="M8.2 6.7c.34-.04.64.03.78.39l1.15 2.66c.08.22.05.44-.1.65l-.85 1.05c-.12.16-.11.31-.01.49a8.45 8.45 0 0 0 3.94 3.4c.24.09.39.04.54-.14l1.2-1.44c.16-.2.39-.23.64-.12l2.53 1.2c.31.16.32.39.29.66-.14 1.58-1.42 2.53-2.98 2.45-2.92-.17-6.05-2.58-7.74-4.95-1.07-1.48-1.65-3.12-1.03-4.68.34-.83.99-1.62 1.64-1.62Z" />
      </svg>
    );
  if (platform === "x")
    return (
      <svg {...common} viewBox="0 0 24 24" fill="currentColor">
        <path
          fillRule="evenodd"
          d="M2 2h6.2l5.13 6.93L19.3 2h2.35l-7.2 8.36L22.9 22h-6.23l-5.71-7.82L4.21 22H1.86l7.98-9.24L2 2Zm3.33 1.7 12.22 16.6h2.03L7.37 3.7H5.33Z"
        />
      </svg>
    );
  if (platform === "telegram")
    return (
      <svg {...common} viewBox="0 0 24 24" fill="currentColor">
        <path d="M21.1 3.3 2.2 10.7c-1.3.52-1.3 1.15-.24 1.49l4.82 1.5 11.63-7.34c.52-.33.98-.15.59.2L9.6 15.1l-.36 5.08c.5 0 .72-.24 1.01-.51l2.34-2.28 4.9 3.62c.93.52 1.58.24 1.82-.87L22.6 4.6c.29-1.29-.5-1.87-1.5-1.3Z" />
      </svg>
    );
  const Icon = platform
    ? {
        instagram: Instagram,
        youtube: Youtube,
        facebook: Facebook,
        linkedin: Linkedin,
        github: Github,
      }[platform]
    : Globe;
  return <Icon {...common} strokeWidth={2.1} />;
}

export function SocialProfileLink({
  url,
  english,
  author = false,
}: {
  url: string;
  english: boolean;
  author?: boolean;
}) {
  const profile = socialProfile(url);
  if (!profile) return null;
  const label = profile.platform ? platformName(profile.platform, english) : profile.host;
  return (
    <a
      href={profile.href}
      title={label}
      aria-label={label}
      target="_blank"
      rel={author ? "me noopener noreferrer" : "noopener noreferrer"}
      className="social-icon"
      data-platform={profile.platform}
    >
      <SocialIcon platform={profile.platform} />
    </a>
  );
}
