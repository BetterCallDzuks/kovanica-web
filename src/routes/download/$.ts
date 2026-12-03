import { createFileRoute } from "@tanstack/react-router";

// /download/* redirects to the live kovanica-testnet artifacts on BetterCallDzuks/kovanica-l1.
// install.sh lives on main; node binaries, genesis bundle, and SHA256SUMS point to
// the published v1.0.3-node GitHub Release assets.
// Redirects (302) keep binary traffic off the Nitro server.

const RAW_MAIN = "https://raw.githubusercontent.com/BetterCallDzuks/kovanica-l1/main";
const NODE_RELEASE_BASE =
  "https://github.com/BetterCallDzuks/kovanica-l1/releases/download/v1.0.3-node";

const DOWNLOADS: Record<string, string> = {
  "install.sh": `${RAW_MAIN}/node/scripts/install.sh`,
  "kovanica-node-linux-x64": `${NODE_RELEASE_BASE}/kovanica-node-x86_64-linux.tar.gz`,
  "kovanica-node-linux-arm64": `${NODE_RELEASE_BASE}/kovanica-node-aarch64-linux.tar.gz`,
  "kovanica-chain2-genesis.tar.gz": `${NODE_RELEASE_BASE}/kovanica-testnet-genesis.tar.gz`,
  "kovanica-testnet-genesis.tar.gz": `${NODE_RELEASE_BASE}/kovanica-testnet-genesis.tar.gz`,
  SHA256SUMS: `${NODE_RELEASE_BASE}/SHA256SUMS`,
};

export const Route = createFileRoute("/download/$")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const name = url.pathname.replace(/^\/download\//, "");
        const target = Object.hasOwn(DOWNLOADS, name) ? DOWNLOADS[name] : undefined;
        if (!target) {
          return new Response("not found", { status: 404 });
        }
        return Response.redirect(target, 302);
      },
    },
  },
});
