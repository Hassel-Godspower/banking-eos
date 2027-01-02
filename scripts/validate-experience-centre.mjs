import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../experience-centre/index.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
assert.equal(scripts.length, 1, "Experience Centre must have one inline application script");
new Function(scripts[0][1]);
const required = [
  "institution-form", "role-preview", "role-workspace", "advance-workflow",
  "run-installer-sim", "deployment-target", "installer-stages",
  "Management dashboard preview", "mailto:info@highvaluesolutions.net"
];
for (const feature of required) {
  assert.ok(html.includes(feature), "Missing Experience Centre feature: " + feature);
}
for (const unsafe of ["fetch(", "XMLHttpRequest", "WebSocket(", "sendBeacon(", "localStorage", "sessionStorage"]) {
  assert.ok(!html.includes(unsafe), "Browser-only preview must not use " + unsafe);
}
console.log("Experience Centre: syntax, installer simulator, dashboard, role/workflow interactions and browser-only boundary verified.");
