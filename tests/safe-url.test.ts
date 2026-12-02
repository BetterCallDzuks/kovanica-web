import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeHttpUrl, resolveSafeOnchainHref } from "../src/lib/safe-url";

test("isSafeHttpUrl accepts valid http(s) URLs and rejects unsafe schemes or malformed inputs", () => {
  assert.equal(isSafeHttpUrl("https://kovanica.online/meta/1.json"), true);
  assert.equal(isSafeHttpUrl("http://example.com/token.json"), true);
  assert.equal(isSafeHttpUrl("  https://cdn.example.org/nft?id=42#top  "), true);

  // Schemes that pass naive `.startsWith("http")` checks MUST be rejected:
  assert.equal(isSafeHttpUrl("httpanything:alert(1)"), false);
  assert.equal(isSafeHttpUrl("http-custom://evil.example/x"), false);
  assert.equal(isSafeHttpUrl("https-evil:javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("http://"), false);

  // Classic XSS / non-HTTP schemes:
  assert.equal(isSafeHttpUrl("javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("JAVASCRIPT:alert(1)"), false);
  assert.equal(isSafeHttpUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isSafeHttpUrl("vbscript:msgbox(1)"), false);
  assert.equal(isSafeHttpUrl("file:///etc/passwd"), false);
  assert.equal(isSafeHttpUrl("ipfs://QmTestCid"), false);
  assert.equal(isSafeHttpUrl(""), false);
  assert.equal(isSafeHttpUrl("   "), false);
  assert.equal(isSafeHttpUrl(null), false);
  assert.equal(isSafeHttpUrl(undefined), false);
});

test("resolveSafeOnchainHref safely resolves http(s) and ipfs:// URIs while rejecting XSS payloads", () => {
  assert.equal(
    resolveSafeOnchainHref("https://docs.kovanica.online/rwa/legal.pdf"),
    "https://docs.kovanica.online/rwa/legal.pdf",
  );
  assert.equal(
    resolveSafeOnchainHref("ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi/legal.pdf"),
    "https://ipfs.io/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi/legal.pdf",
  );
  assert.equal(
    resolveSafeOnchainHref("IPFS://QmExampleCid"),
    "https://ipfs.io/ipfs/QmExampleCid",
  );

  // Reject unsafe schemes, including unanchored ipfs:// smuggling:
  assert.equal(resolveSafeOnchainHref("javascript:alert(document.cookie)"), null);
  assert.equal(resolveSafeOnchainHref("javascript:alert(1)//ipfs://QmFake"), null);
  assert.equal(resolveSafeOnchainHref("data:text/html,<svg/onload=alert(1)>"), null);
  assert.equal(resolveSafeOnchainHref("httpanything:payload"), null);
  assert.equal(resolveSafeOnchainHref("ipfs://"), null);
  assert.equal(resolveSafeOnchainHref("ipfs://///"), null);
  assert.equal(resolveSafeOnchainHref("ipfs://..\\..\\evil"), null);
  assert.equal(resolveSafeOnchainHref(""), null);
});
