// Shared by the static build and the Express catalog. Keep scoring data server-side.
export const assets = [
  "index.html", "styles.css", "room-content.css", "app.js", "command-palette.js",
  "curriculum.js", "rooms.js", "act-reference.js", "rules-reference.js",
  "api-client.js", "public-config.js", "supabase-config.js", "supabase-auth-v2.js",
  "supabase-sync.js", "supabase-recovery.js", "admin-ui.js", "certificate-ui.js",
  "badge-ui.js", "404.html", "og-preview.png"
];

export const references = [
  "case-studies.json", "learning-paths.json", "sources.json", "rules-2025-curriculum.json",
  "room.schema.json", "room-content-v2.schema.json", "coverage-map.md", "chapter-ii-audit.md"
];

const fields = [
  "id", "type", "prompt", "options", "pairs", "citation", "section_reference",
  "hints", "points", "difficulty", "room_context", "evidence_required"
];

export function publicQuestion(question) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(question, key))
    .map(key => [key, question[key]]));
}

export function publicRoom(room) {
  // The primary catalog's shared final challenge is instructional prose.
  // Chapter II carries individual flags instead.
  const { final_challenge, tasks, ...lesson } = room;
  return {
    ...lesson,
    final_challenge: {
      scenario: final_challenge?.scenario,
      guidance: final_challenge?.flag === "Separate statutory requirements from assumptions and retain a traceable evidence trail."
        ? final_challenge.flag : undefined
    },
    tasks: tasks.map(group => ({ ...group, questions: group.questions.map(publicQuestion) }))
  };
}

export function learnerFiles(registry, bank) {
  return {
    "lessons.json": { ...registry, rooms: registry.rooms.map(publicRoom) },
    "questions.json": { ...bank, tasks: bank.tasks.map(publicQuestion) }
  };
}
