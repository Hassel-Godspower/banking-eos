import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
assert.ok(html.includes('id="preview-grid"'),"homepage must expose the preview gallery");
assert.ok(html.includes('/experience-centre/'),"homepage must link the Experience Centre");
assert.ok(html.includes('/previews/registry.json'),"homepage must load the preview registry");
const registry=JSON.parse(readFileSync(new URL("../previews/registry.json",import.meta.url),"utf8"));
assert.equal(registry.schemaVersion,"1.0");
assert.ok(registry.previews.some(x=>x.id==="experience-centre"&&x.status==="published"));
for(const item of registry.previews){assert.ok(item.title&&item.description&&item.url,"preview entries require title, description and URL");assert.ok(["published","draft","retired"].includes(item.status),"invalid preview status");}
const script=html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(script,"homepage gallery loader is required");
new Function(script[1]);
console.log("Banking EOS homepage: preview gallery, registry and JavaScript verified.");
