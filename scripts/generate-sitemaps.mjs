// Export a review copy from the same anonymous query used by the live routes.
// Keep snapshots out of public/ so a withdrawn article cannot survive in static XML.
import { createServer, loadEnv } from "vite";
import { mkdir, writeFile, readdir, rename, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

export async function exportSitemaps(directory = resolve(".output", "sitemaps")) {
  const fileEnv = loadEnv("development", process.cwd(), "");
  for (const [key, value] of Object.entries(fileEnv)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY)
    throw new Error("Supply a Supabase URL and public key for the review project.");
  const server = await createServer({
    configFile: false,
    envFile: false,
    resolve: { alias: { "@": resolve("src") } },
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
  });
  try {
    const { feed, sitemapPaths } = await server.ssrLoadModule("/src/data/feeds.server.ts");
    const origin = "https://hindustanjanmat.com";
    const generated = new Set();
    await mkdir(directory, { recursive: true });
    for (const [kind, path] of Object.entries(sitemapPaths)) {
      const name = path.slice(1);
      const write = async (part = 0) => {
        const location = origin + path + (part ? "?part=" + part : "");
        const response = await feed(kind, new Request(location));
        if (!response.ok) throw new Error("Could not regenerate " + location);
        const body = await response.text();
        const dom = new JSDOM(body, { contentType: "application/xml" });
        let parts = 0;
        try {
          const root = dom.window.document.documentElement;
          if (root.localName === "sitemapindex" && !part) {
            for (const child of root.children) {
              parts++;
              if (child.querySelector("loc")?.textContent !== origin + path + "?part=" + parts)
                throw new Error("Unexpected sitemap index.");
            }
          } else if (root.localName !== "urlset") throw new Error("Invalid XML root.");
        } finally {
          dom.window.close();
        }
        for (let page = 1; page <= parts; page++) await write(page);
        const file = part ? name.replace(".xml", "-" + part + ".xml") : name;
        const target = resolve(directory, file);
        const temp = target + "." + process.pid + ".tmp";
        await writeFile(temp, body, "utf8");
        await rename(temp, target);
        generated.add(file);
      };
      await write();
    }
    for (const file of await readdir(directory)) {
      if (/^(?:image-|news-)?sitemap-\d+\.xml$/.test(file) && !generated.has(file))
        await unlink(resolve(directory, file));
    }
    console.log("Regenerated", generated.size, "sitemap files in", directory);
  } finally {
    await server.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await exportSitemaps();
