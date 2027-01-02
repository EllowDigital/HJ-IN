import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { defineConfig as defineLovableConfig } from "@lovable.dev/vite-tanstack-config";
import { defineConfig, type Plugin, type PluginOption, type UserConfig } from "vite";

import mkcert from "vite-plugin-mkcert";
import qrcode from "qrcode-terminal";

function isPlugin(plugin: PluginOption): plugin is Plugin {
  return typeof plugin === "object" && plugin !== null && "name" in plugin;
}

// Display only the first network URL as a compact terminal QR code.
function singleNetworkQr(): Plugin {
  return {
    name: "single-network-qr",

    configureServer(server) {
      server.httpServer?.once("listening", () => {
        const networkUrl = server.resolvedUrls?.network?.[0];

        if (!networkUrl) {
          console.log("\n  No network URL available for QR code.\n");
          return;
        }

        console.log("\n  Scan this QR code to open on mobile:\n");

        qrcode.generate(networkUrl, {
          small: true,
        });

        console.log(`\n  ${networkUrl}\n`);
      });
    },
  };
}

// Offline checkouts retain the existing Resend HTTP transport.
// Bundle the official SDK as soon as it is installed.
// Never load server packages from a CDN at runtime.
function mailClientAlias() {
  try {
    createRequire(import.meta.url).resolve("resend");

    return [
      {
        find: /^\.\/mail-client\.server$/,
        replacement: fileURLToPath(new URL("./src/lib/cms/resend-sdk.server.mjs", import.meta.url)),
      },
    ];
  } catch {
    return [];
  }
}

const lovableConfig = defineLovableConfig({
  // Netlify production deployment
  nitro: {
    preset: "netlify",
  },

  vite: {
    resolve: {
      tsconfigPaths: true,
      alias: mailClientAlias(),
    },

    // Local development HTTPS.
    // mkcert generates and manages locally trusted certificates.
    plugins: [mkcert()],

    server: {
      https: {},
    },

    // Keep React and TanStack cacheable across releases.
    // Load validation with the editor.
    environments: {
      client: {
        // These modules are imported by the Start client entry on first navigation.
        // Discover them up front to avoid reloading the page during an active request.
        optimizeDeps: {
          include: [
            "@tanstack/history",
            "@tanstack/router-core",
            "@tanstack/router-core/isServer",
            "@tanstack/router-core/ssr/client",
            "seroval",
          ],

          // The SSR middleware has its own environment. Keep server-only imports
          // out of Vite's browser dependency discovery.
          exclude: ["@tanstack/router-core/ssr/server", "h3-v2"],
        },

        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "ui-runtime",
                    test: /[\\/]node_modules[\\/](react|react-dom|scheduler|@tanstack[\\/](react-router|router-core|query-core|react-query|react-store|store))[\\/]/,
                  },
                  {
                    name: "validation",
                    test: /[\\/]node_modules[\\/]zod[\\/]/,
                  },
                ],
              },
            },
          },
        },
      },
    },

    css: {
      transformer: "postcss",
    },
  },

  tanstackStart: {
    // Redirect TanStack Start's bundled server entry
    // to src/server.ts (our SSR error wrapper).
    server: {
      entry: "server",
    },
  },
});

export default defineConfig(async (environment) => {
  const config: UserConfig = await lovableConfig(environment);

  return {
    ...config,

    // Remove duplicate tsconfig-paths plugin.
    // Add one compact QR code in development only.
    plugins: [
      ...(config.plugins ?? []).filter(
        (plugin) => !isPlugin(plugin) || plugin.name !== "vite-tsconfig-paths",
      ),

      ...(environment.command === "serve" ? [singleNetworkQr()] : []),
    ],
  } satisfies UserConfig;
});
