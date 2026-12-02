import { createIsomorphicFn } from "@tanstack/react-start";
import { parseMaintenanceBanner, type MaintenanceBannerConfig } from "@/lib/maintenance";

type EnvBag = Record<string, string | undefined>;

/**
 * Resolve the maintenance banner configuration.
 * - Server: reads runtime `process.env` (`KOVANICA_MAINTENANCE_*` with fallback
 *   to `KOVANICA_PUBLIC_MAINTENANCE_*`) so ops can toggle incident notices via
 *   `/etc/kovanica/kovanica-web.env` + `systemctl restart` without rebuilding.
 * - Client: falls back to build-time `import.meta.env`.
 */
export const getMaintenanceBanner = createIsomorphicFn()
  .server(async (): Promise<MaintenanceBannerConfig | null> => {
    const nodeEnv = typeof process !== "undefined" ? (process.env as EnvBag) : {};
    return parseMaintenanceBanner(nodeEnv);
  })
  .client((): MaintenanceBannerConfig | null => {
    const viteEnv = ((import.meta as { env?: EnvBag }).env ?? {}) as EnvBag;
    return parseMaintenanceBanner(viteEnv);
  });
