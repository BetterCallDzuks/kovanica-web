import assert from "node:assert/strict";
import test from "node:test";
import {
  parseMaintenanceBanner,
  parseMaintenanceSeverity,
  sanitizeMaintenanceUrl,
} from "../src/lib/maintenance.ts";

test("parseMaintenanceBanner returns null when unset or whitespace", () => {
  assert.equal(parseMaintenanceBanner({}), null);
  assert.equal(parseMaintenanceBanner({ KOVANICA_MAINTENANCE_MESSAGE: "   " }), null);
});

test("parseMaintenanceBanner prefers runtime env and defaults severity to warning", () => {
  const cfg = parseMaintenanceBanner({
    KOVANICA_MAINTENANCE_MESSAGE: "Testnet seed cutover in progress.",
    KOVANICA_PUBLIC_MAINTENANCE_MESSAGE: "Stale build-time message",
    KOVANICA_MAINTENANCE_LINK_URL: "https://status.kovanica.online",
    KOVANICA_MAINTENANCE_LINK_LABEL: "Status page",
  });
  assert.deepEqual(cfg, {
    message: "Testnet seed cutover in progress.",
    severity: "warning",
    linkUrl: "https://status.kovanica.online/",
    linkLabel: "Status page",
    dismissible: true,
  });
});

test("outage severity is non-dismissible", () => {
  const cfg = parseMaintenanceBanner({
    KOVANICA_MAINTENANCE_MESSAGE: "Public testnet offline during fleet migration.",
    KOVANICA_MAINTENANCE_SEVERITY: "OUTAGE",
  });
  assert.equal(cfg?.severity, "outage");
  assert.equal(cfg?.dismissible, false);
});

test("sanitizeMaintenanceUrl allows relative paths and https, rejects javascript/http/protocol-relative", () => {
  assert.equal(sanitizeMaintenanceUrl("/network"), "/network");
  assert.equal(
    sanitizeMaintenanceUrl("https://status.kovanica.online/incident"),
    "https://status.kovanica.online/incident",
  );
  assert.equal(sanitizeMaintenanceUrl("javascript:alert(1)"), undefined);
  assert.equal(sanitizeMaintenanceUrl("http://insecure.example.com"), undefined);
  assert.equal(sanitizeMaintenanceUrl("//evil.example.com"), undefined);
});

test("parseMaintenanceSeverity falls back to warning on unknown values", () => {
  assert.equal(parseMaintenanceSeverity("info"), "info");
  assert.equal(parseMaintenanceSeverity("invalid"), "warning");
  assert.equal(parseMaintenanceSeverity(undefined), "warning");
});
