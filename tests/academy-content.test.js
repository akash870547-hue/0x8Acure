import { runInNewContext } from "node:vm";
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

// Exercise the actual client submission logic without a network or learner account.
function gradingClient(fetch) {
  const script = readFileSync("app.js", "utf8");
  const source = script.slice(script.indexOf("  async function checkQuestion"), script.indexOf("  function rqQuestionControl"));
  const rs = { answers: { 0: 1 }, results: {}, feedback: {}, bestScore: 0 };
  const state = { roomQuiz: { demo: rs } };
  let saves = 0, notices = 0;
  const client = runInNewContext(source + "\n({submitGrade,submitButton})", {
    window: { DPDP_API_URL: path => path }, fetch, state, view: "room", roomId: "demo",
    roomView() {}, save() { saves++; }, toastMsg() { notices++; },
    AbortController, setTimeout, clearTimeout
  });
  const question = { id: "demo-t1" };
  return {
    rs, state, submit: () => client.submitGrade("demo", rs, [question], 0),
    button: () => client.submitButton(question, ""), counts: () => [saves, notices]
  };
}

test("slow first answer shows progress, coalesces clicks and saves once", async () => {
  let calls = 0, release;
  const client = gradingClient(() => { calls++; return new Promise(resolve => { release = resolve; }); });
  const pending = client.submit();
  assert.match(client.button(), /disabled.*Checking answer/);
  await client.submit();
  assert.equal(calls, 1);
  release(Response.json({ correct: true }));
  await pending;
  assert.deepEqual(client.counts(), [1, 0]);
  assert.equal(client.rs.bestScore, 100);
  assert.doesNotMatch(client.button(), /disabled/);
});

test("a transient failure reuses the submission and records one incorrect grade", async () => {
  const bodies = [];
  const client = gradingClient(async (_, request) => {
    bodies.push(request.body);
    return bodies.length === 1 ? new Response(null, { status: 503 }) : Response.json({ correct: false });
  });
  await client.submit();
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0], bodies[1]);
  assert.deepEqual(client.counts(), [1, 0]);
  assert.equal(client.rs.results[0], false);
});

test("changed answers and resets discard stale feedback", async () => {
  for (const reset of [true, false]) {
    const client = gradingClient(async () => Response.json({ correct: true }));
    const pending = client.submit();
    if (reset) client.state.roomQuiz.demo = {};
    else client.rs.answers[0] = 2;
    await pending;
    assert.deepEqual(client.counts(), [0, 0]);
    assert.deepEqual(client.rs.results, {});
    assert.doesNotMatch(client.button(), /disabled/);
  }
});

test("persistent failures preserve the selection and never become a wrong answer", async () => {
  for (const [status, expected] of [[400, 1], [401, 1], [429, 1], [502, 2], [0, 2]]) {
    let calls = 0;
    const client = gradingClient(async () => {
      calls++;
      if (!status) throw new TypeError("offline");
      return new Response(null, { status });
    });
    await client.submit();
    assert.equal(calls, expected);
    assert.deepEqual(client.counts(), [0, 1]);
    assert.equal(client.rs.answers[0], 1);
    assert.deepEqual(client.rs.results, {});
    assert.doesNotMatch(client.button(), /disabled/);
  }
});
