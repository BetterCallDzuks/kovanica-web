/**
 * Strict URL validation helpers for untrusted on-chain URIs (tokenUri,
 * relayEndpoints, RWA legal/custody URIs). Never allows `javascript:`,
 * `data:`, `vbscript:`, or non-HTTP(S) schemes in `<a href>`.
 */

const IPFS_GATEWAY_ORIGIN = "https://ipfs.io";
const IPFS_GATEWAY_PREFIX = `${IPFS_GATEWAY_ORIGIN}/ipfs/`;

/**
 * Returns true strictly when `raw` parses as a valid `http:` or `https:` URL.
 */
export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Converts an untrusted on-chain URI into a safe HTTP(S) `href`, or `null` if
 * the URI uses an unsafe or unparseable scheme.
 *
 * Supports:
 * - `https://...` and `http://...`
 * - `ipfs://<cid>[/path]` (anchored at start, mapped to `https://ipfs.io/ipfs/...`)
 */
export function resolveSafeOnchainHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  if (/^ipfs:\/\//i.test(trimmed)) {
    const rest = trimmed.slice("ipfs://".length).replace(/^\/+/, "");
    if (rest.length === 0 || rest.includes("\\")) return null;
    try {
      const gatewayUrl = new URL(`${IPFS_GATEWAY_PREFIX}${rest}`);
      if (
        gatewayUrl.origin === IPFS_GATEWAY_ORIGIN &&
        gatewayUrl.pathname.startsWith("/ipfs/") &&
        gatewayUrl.pathname.length > "/ipfs/".length
      ) {
        return gatewayUrl.toString();
      }
    } catch {
      return null;
    }
    return null;
  }

  if (!isSafeHttpUrl(trimmed)) return null;
  return new URL(trimmed).toString();
}
