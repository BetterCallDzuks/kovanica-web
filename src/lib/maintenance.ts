export type MaintenanceSeverity = "info" | "warning" | "outage";

export interface MaintenanceBannerConfig {
  message: string;
  severity: MaintenanceSeverity;
  linkUrl?: string;
  linkLabel?: string;
  dismissible: boolean;
}

type EnvBag = Record<string, string | undefined>;

const VALID_SEVERITIES = new Set<MaintenanceSeverity>(["info", "warning", "outage"]);

/**
 * Only allow relative internal paths (`/status`) or `https://` URLs so an
 * operator typo or env injection can never emit a `javascript:` / `data:` href.
 */
export function sanitizeMaintenanceUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function parseMaintenanceSeverity(raw: string | undefined): MaintenanceSeverity {
  const normalized = raw?.trim().toLowerCase() as MaintenanceSeverity | undefined;
  if (normalized && VALID_SEVERITIES.has(normalized)) {
    return normalized;
  }
  return "warning";
}

function readFirst(env: EnvBag, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const val = env[key]?.trim();
    if (val) return val;
  }
  return undefined;
}

/**
 * Parse runtime (`KOVANICA_MAINTENANCE_*`) or build-time
 * (`KOVANICA_PUBLIC_MAINTENANCE_*`) environment variables into a banner config.
 * Returns `null` when no maintenance message is configured.
 */
export function parseMaintenanceBanner(env: EnvBag): MaintenanceBannerConfig | null {
  const message = readFirst(env, [
    "KOVANICA_MAINTENANCE_MESSAGE",
    "KOVANICA_PUBLIC_MAINTENANCE_MESSAGE",
  ]);
  if (!message) return null;

  const severity = parseMaintenanceSeverity(
    readFirst(env, ["KOVANICA_MAINTENANCE_SEVERITY", "KOVANICA_PUBLIC_MAINTENANCE_SEVERITY"]),
  );
  const linkUrl = sanitizeMaintenanceUrl(
    readFirst(env, ["KOVANICA_MAINTENANCE_LINK_URL", "KOVANICA_PUBLIC_MAINTENANCE_LINK_URL"]),
  );
  const linkLabel = linkUrl
    ? (readFirst(env, [
        "KOVANICA_MAINTENANCE_LINK_LABEL",
        "KOVANICA_PUBLIC_MAINTENANCE_LINK_LABEL",
      ]) ?? "Details")
    : undefined;

  return {
    message,
    severity,
    linkUrl,
    linkLabel,
    dismissible: severity !== "outage",
  };
}
