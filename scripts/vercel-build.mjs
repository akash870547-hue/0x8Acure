import { copyFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { academyFiles, browserFiles } from "../lib/public-files.js";

const files = browserFiles(process.cwd());
if (!files.length) throw new Error("Run npm run build first");
rmSync("_site", {recursive:true, force:true});
function publish(source, file) {
  const target = path.join("_site", file);
  mkdirSync(path.dirname(target), {recursive:true});
  copyFileSync(source, target);
}
for (const file of academyFiles) publish(file, file);
for (const file of files) publish("public/app/"+file, "app/"+file);
const origin = process.env.CYBER_API_BASE_URL || process.env.VITE_API_BASE_URL || "";
writeFileSync("_site/public-config.js", "window.DPDP_API_BASE = "+JSON.stringify(origin)+";\n");
