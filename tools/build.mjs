// Zero-dependency build step (run after `tsc`):
//   1. copies public/ (index.html, styles.css, assets) into dist/  -> serve dist/ with any static server
//   2. writes dist/battle-drive-standalone.html: one self-contained file (code, CSS and
//      artwork inlined) that runs by double-clicking it, with no server.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");
const dist = path.join(root, "dist");
const jsDir = path.join(dist, "js");

if (!fs.existsSync(path.join(jsDir, "main.js"))) {
  console.error("dist/js/main.js not found. Run `tsc -p tsconfig.json` first (npm run build does both).");
  process.exit(1);
}

// ---- 1. static copy -----------------------------------------------------------
fs.cpSync(pub, dist, { recursive: true });
// The version from package.json goes into the page title and the main-menu label, so the
// file always says which build it is.
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const stamp = (h) => h.replace(/<title>[^<]*<\/title>/, `<title>Battle Drive v${version}</title>`).replace(/Battle Drive v\d+\.\d+\.\d+/g, `Battle Drive v${version}`);
fs.writeFileSync(path.join(dist, "index.html"), stamp(fs.readFileSync(path.join(pub, "index.html"), "utf8")));

// ---- 2. bundle the ES modules into one script ------------------------------------
// The sources only use `import { a, b } from "./x.js"` and `export class|function|const`,
// which keeps this bundler tiny: every module becomes a function in a registry.
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));
const modules = [];
/** Import graph (module id -> imported module ids), used to reject import cycles. */
const graph = new Map();
for (const file of walk(jsDir)) {
  const id = path.relative(jsDir, file).split(path.sep).join("/");
  let code = fs.readFileSync(file, "utf8");
  const exported = [];
  code = code.replace(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?[ \t]*$/gm, (_, names, spec) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(id), spec));
    if (!graph.has(id)) graph.set(id, []);
    graph.get(id).push(target);
    const list = names.split(",").map((n) => n.trim()).filter(Boolean).map((n) => n.replace(/\s+as\s+/, ": "));
    return `const { ${list.join(", ")} } = __req(${JSON.stringify(target)});`;
  });
  code = code.replace(/^import\s*["'][^"']+["'];?[ \t]*$/gm, "");
  code = code.replace(/^export\s*\{\s*\};?[ \t]*$/gm, ""); // type-only modules compile to `export {}`
  code = code.replace(/^export\s+(async\s+function|function|class|const)\s+([A-Za-z0-9_$]+)/gm, (_, kind, name) => {
    exported.push(name);
    return `${kind} ${name}`;
  });
  if (/^\s*(import|export)\s/m.test(code)) {
    console.error(`build.mjs: unsupported import/export syntax left in ${id}`);
    process.exit(1);
  }
  modules.push(`__def(${JSON.stringify(id)}, function (__req, __exp) {\n${code}\nObject.assign(__exp, { ${exported.join(", ")} });\n});`);
}
// Import cycles work with native ES modules but break this bundle (an import would be read before
// the other module has finished defining it). Refuse to build rather than ship a broken file.
{
  const state = new Map(); // 1 = visiting, 2 = done
  const stack = [];
  const visit = (id) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      const cycle = [...stack.slice(stack.indexOf(id)), id].join(" -> ");
      console.error(`build.mjs: import cycle, which the single-file build cannot load:\n  ${cycle}`);
      process.exit(1);
    }
    state.set(id, 1);
    stack.push(id);
    for (const dep of graph.get(id) ?? []) visit(dep);
    stack.pop();
    state.set(id, 2);
  };
  for (const id of graph.keys()) visit(id);
}

const bundle = `(function () {
"use strict";
const __mods = {}, __cache = {};
function __def(id, fn) { __mods[id] = fn; }
function __req(id) {
  if (__cache[id]) return __cache[id];
  if (!__mods[id]) throw new Error("Module not found: " + id);
  const exp = (__cache[id] = {});
  __mods[id](__req, exp);
  return exp;
}
${modules.join("\n")}
__req("main.js");
})();`;

// ---- 3. inline everything into one HTML file --------------------------------------
const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ogg": "audio/ogg" };
const assets = {};
const assetDir = path.join(pub, "assets");
const walkAll = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkAll(path.join(dir, e.name)) : [path.join(dir, e.name)]));
for (const file of walkAll(assetDir)) {
  const rel = "assets/" + path.relative(assetDir, file).split(path.sep).join("/");
  const type = mime[path.extname(file).toLowerCase()];
  if (!type) continue;
  assets[rel] = `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
}
let html = stamp(fs.readFileSync(path.join(pub, "index.html"), "utf8"));
const css = fs.readFileSync(path.join(pub, "styles.css"), "utf8");
html = html.replace(/<!--BD:STYLES-->[\s\S]*?<!--\/BD:STYLES-->/, () => `<style>\n${css}\n</style>`);
html = html.replace(
  /<!--BD:SCRIPT-->[\s\S]*?<!--\/BD:SCRIPT-->/,
  () => `<script>window.__BD_ASSETS__ = ${JSON.stringify(assets)};</script>\n<script>\n${bundle.replace(/<\/script/g, "<\\/script")}\n</script>`,
);
const out = path.join(dist, "battle-drive-standalone.html");
fs.writeFileSync(out, html);
// The same file named with its version, for handing out.
for (const f of fs.readdirSync(dist)) if (/^battle-drive-v[\d.]+\.html$/.test(f)) fs.rmSync(path.join(dist, f));
fs.copyFileSync(out, path.join(dist, `battle-drive-v${version}.html`));
console.log(`dist/ ready. Standalone build: ${path.relative(root, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} kB, ${modules.length} modules)`);
