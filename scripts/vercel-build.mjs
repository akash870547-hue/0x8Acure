import { mkdir, readdir, readFile } from "node:fs/promises";
import { cpSync } from "node:fs";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { assets as staticFiles } from "../services/academy-content.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const appDir = path.join(publicDir, "app");
const vercelConfig = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
const spaRewrite = vercelConfig.rewrites?.find(rule => rule.destination === "/index.html");
if (!spaRewrite || !String(spaRewrite.source).includes("(?!api/|app/|content/")) {
  throw new Error("Vercel SPA rewrite must exclude /api/*, /app/* and /content/* so they reach their handlers and assets.");
}

async function listFiles(dir, rootDir = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(absolute, rootDir));
    else files.push(path.relative(rootDir, absolute).split(path.sep).join("/"));
  }
  return files.sort();
}

await mkdir(publicDir, { recursive: true });

if (!existsSync(appDir)) {
  throw new Error("Expected Vite output at public/app, but it was not found. Run npm run build first.");
}

const appIndex = path.join(appDir, "index.html");
if (!existsSync(appIndex)) {
  throw new Error("Vercel build did not produce public/app/index.html.");
}
const appFiles = await listFiles(appDir);
const appAssetFiles = appFiles.filter(file => file.startsWith("assets/"));
if (!appAssetFiles.length) {
  throw new Error("Vercel build did not produce public/app/assets/* chunks.");
}
console.log(`[Vercel] verified Cyber Lab bundle: ${appFiles.length} files, ${appAssetFiles.length} asset chunks.`);

for (const file of staticFiles) {
  const source = path.join(root, file);
  const target = path.join(publicDir, file);

  if (!existsSync(source)) {
    throw new Error(`Required DPDP static file is missing: ${file}`);
  }

  cpSync(source, target, { recursive: true, force: true });
  console.log("[Vercel] copied static/" + file + " -> public/" + file);
}

execFileSync(process.execPath, ["scripts/build-learner-content.mjs", "public/content"], { cwd: root, stdio: "inherit" });
