import fs from "node:fs";
import path from "node:path";

export const academyFiles = [
  "index.html", "404.html", "og-preview.png", "styles.css", "room-content.css",
  "app.js", "command-palette.js", "curriculum.js", "rooms.js", "act-reference.js",
  "rules-reference.js", "api-client.js", "public-config.js", "supabase-config.js",
  "supabase-auth-v2.js", "supabase-sync.js", "supabase-recovery.js", "admin-ui.js",
  "certificate-ui.js", "badge-ui.js", "content/sources.json", "content/case-studies.json",
  "content/learning-paths.json"
];

export function browserFiles(root) {
  const manifest = path.join(root, "public/app/.vite/manifest.json");
  if (!fs.existsSync(manifest)) return [];
  const chunks = Object.values(JSON.parse(fs.readFileSync(manifest, "utf8")));
  const files = new Set(chunks.flatMap(chunk => [chunk.file, ...chunk.css || [], ...chunk.assets || []]));
  for (const file of files) {
    if (!/^assets\/[\w.-]+\.(js|css|svg|png|webp|woff2?)$/.test(file)) throw new Error("Unexpected Vite asset: "+file);
  }
  return ["index.html", ...files];
}
