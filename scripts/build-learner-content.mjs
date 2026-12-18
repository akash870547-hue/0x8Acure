import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { learnerFiles, references } from "../services/academy-content.js";

const destination = process.argv[2];
if (!["public/content", "_site/content"].includes(destination)) throw Error("Unexpected build target");
const read = name => JSON.parse(readFileSync(join("content", name), "utf8"));
const registry = read("legal-room-content.json");
const bank = read("tasks.json");
const cases = read("case-studies.json");
if (registry.rooms?.length !== 67 || bank.tasks?.length !== 402 ||
    !Array.isArray(cases.cases) || cases.cases.length < 6) {
  throw Error("Expected 67 rooms, 402 tasks and at least six case studies.");
}

const files = learnerFiles(registry, bank);
mkdirSync(destination, { recursive: true });
const allowed = new Set([...references, ...Object.keys(files)]);
for (const entry of readdirSync(destination, { withFileTypes: true })) {
  if (!entry.isFile() || !allowed.has(entry.name)) throw Error("Unexpected public content file");
}
for (const name of references) copyFileSync(join("content", name), join(destination, name));
for (const [name, data] of Object.entries(files)) {
  const json = JSON.stringify(data);
  if (/"(?:answer|correct_answer|why|why_wrong|explanation|flag)"\s*:/.test(json))
    throw Error("Private assessment field in learner content");
  writeFileSync(join(destination, name), json);
  if (readFileSync(join(destination, name), "utf8") !== json) throw Error("Content verification failed");
}
console.log("Verified learner content for 67 rooms, 402 questions and " + cases.cases.length + " cases.");
