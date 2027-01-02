export const publicationPlatforms = [
  "facebook",
  "instagram",
  "youtube",
  "x",
  "whatsapp",
  "telegram",
  "linkedin",
] as const;

const platforms = {
  whatsapp: { name: "WhatsApp", hi: "व्हाट्सऐप", domains: ["whatsapp.com", "wa.me"] },
  facebook: { name: "Facebook", hi: "फ़ेसबुक", domains: ["facebook.com", "fb.com", "fb.me"] },
  instagram: { name: "Instagram", hi: "इंस्टाग्राम", domains: ["instagram.com"] },
  x: { name: "X", hi: "एक्स", domains: ["x.com", "twitter.com"] },
  telegram: { name: "Telegram", hi: "टेलीग्राम", domains: ["t.me", "telegram.me", "telegram.org"] },
  linkedin: { name: "LinkedIn", hi: "लिंक्डइन", domains: ["linkedin.com", "lnkd.in"] },
  youtube: { name: "YouTube", hi: "यूट्यूब", domains: ["youtube.com", "youtu.be"] },
  github: { name: "GitHub", hi: "गिटहब", domains: ["github.com"] },
};
export type SocialPlatform = keyof typeof platforms;
export function platformName(platform: SocialPlatform, english: boolean) {
  const info = platforms[platform];
  return english ? info.name : info.hi + " (" + info.name + ")";
}
const keys = Object.keys(platforms) as SocialPlatform[];
export function socialProfile(url: string) {
  try {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.username || target.password) return null;
    const host = target.hostname.replace(/^www\./, "");
    const platform = keys.find((id) =>
      platforms[id].domains.some((domain) => host === domain || host.endsWith("." + domain)),
    );
    return { host, platform, href: target.href };
  } catch {
    return null;
  }
}
