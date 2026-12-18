import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import handler from "../api/academy-grade.js";
import { publicRoom, learnerFiles } from "../services/academy-content.js";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const bank = read("content/tasks.json");
const registry = read("content/legal-room-content.json");
const chapter = read("content/chapter-ii-rooms.json");
const safe = data => assert.ok(!/"(?:answer|correct_answer|why|why_wrong|explanation|flag)"\s*:/.test(JSON.stringify(data)));
const questions = room => room.tasks.flatMap(group => group.questions);

test("both publication targets preserve question identity without scoring fields", () => {
  const expected = learnerFiles(registry, bank);
  for (const target of ["public/content", "_site/content"]) {
    execFileSync(process.execPath, ["scripts/build-learner-content.mjs", target]);
    for (const name of ["legal-room-content.json", "chapter-ii-rooms.json", "tasks.json"]) {
      assert.equal(existsSync(target + "/" + name), false);
    }
    for (const [name, value] of Object.entries(expected)) {
      const output = read(target + "/" + name);
      safe(output);
      assert.ok(JSON.stringify(output) === JSON.stringify(value));
    }
  }
  const visible = expected["lessons.json"].rooms;
  assert.deepEqual(visible.map(r => r.id), registry.rooms.map(r => r.id));
  assert.deepEqual(visible.flatMap(questions).map(q => q.id), bank.tasks.map(q => q.id));
  const api = [...registry.rooms.filter(r => !r.id.startsWith("ch2-")), ...chapter.rooms].map(publicRoom);
  assert.equal(api.flatMap(questions).length, 487);
  safe(api);
  const altered = { ...registry.rooms[0], final_challenge: { flag: "private-marker" } };
  assert.ok(!JSON.stringify(publicRoom(altered)).includes("private-marker"));
});

function submit(questionId, answer, method = "POST") {
  const response = {
    code: 200,
    setHeader(name, value) { assert.equal(name, "Cache-Control"); assert.equal(value, "no-store"); },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; }
  };
  handler({ method, body: { questionId, answer } }, response);
  return response;
}

test("grader matches all 402 canonical questions including reversed multi-select", () => {
  for (const q of bank.tasks) {
    const multi = Array.isArray(q.correct_answer);
    const correct = submit(q.id, multi ? [...q.correct_answer].reverse() : q.correct_answer);
    assert.equal(correct.code, 200);
    assert.equal(correct.data.correct, true);
    assert.ok(correct.data.explanation);
    const wrong = submit(q.id, multi ? [q.correct_answer[0]] : (q.correct_answer + 1) % q.options.length);
    assert.equal(wrong.data.correct, false);
    assert.deepEqual(Object.keys(wrong.data).sort(), ["correct", "explanation", "wrongReasons"]);
  }
});

test("invalid submissions do not receive feedback", () => {
  const id = bank.tasks[0].id;
  assert.equal(submit(id, undefined, "GET").code, 405);
  assert.equal(submit("unknown", 0).code, 404);
  for (const answer of [null, undefined, -1, "0", 100, {}]) assert.equal(submit(id, answer).code, 400);
  const multi = bank.tasks.find(q => q.type === "multi-select");
  for (const answer of [[], [0, 0], [null], 1]) assert.equal(submit(multi.id, answer).code, 400);
  assert.equal(submit(registry.rooms[0].id + "-baseline-q1", 1).code, 200);
});
