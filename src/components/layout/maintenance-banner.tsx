import { useState } from "react";
import type { MaintenanceBannerConfig } from "@/lib/maintenance";

const TONE_CLASSES: Record<MaintenanceBannerConfig["severity"], string> = {
  info: "border-blue-500/40 bg-blue-950/70 text-blue-100",
  warning: "border-amber-500/40 bg-amber-950/75 text-amber-100",
  outage: "border-red-500/50 bg-red-950/85 text-red-100",
};

const LABEL_TEXT: Record<MaintenanceBannerConfig["severity"], string> = {
  info: "Notice",
  warning: "Maintenance",
  outage: "Incident",
};

export function MaintenanceBanner({ config }: { config: MaintenanceBannerConfig | null }) {
  const [dismissed, setDismissed] = useState(false);

  if (!config || dismissed) return null;

  const isExternal = Boolean(config.linkUrl?.startsWith("https://"));

  return (
    <div
      role={config.severity === "outage" ? "alert" : "status"}
      className={`w-full border-b px-4 py-2.5 text-xs sm:text-sm ${TONE_CLASSES[config.severity]}`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-current/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase">
            {LABEL_TEXT[config.severity]}
          </span>
          <span>{config.message}</span>
          {config.linkUrl && (
            <a
              href={config.linkUrl}
              target={isExternal ? "_blank" : undefined}
              rel={isExternal ? "noopener noreferrer" : undefined}
              className="font-medium underline underline-offset-2 hover:opacity-80"
            >
              {config.linkLabel ?? "Details"}
            </a>
          )}
        </div>
        {config.dismissible && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded px-2 py-0.5 font-mono text-xs opacity-75 hover:opacity-100"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}
