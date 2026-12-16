import { expect, test } from "vitest";
import request from "supertest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { academyFiles, browserFiles } from "../lib/public-files.js";

process.env.DB_PATH = ":memory:";
delete process.env.ADMIN_PASSWORD;
const { app } = await import("../server.js");
const http = request(app);
const privateFields = /"(answer|correct_answer|correctOption|why_wrong|why|explanation|flag)"\s*:/;

test("serves Academy files and only manifest-listed Cyber Lab assets", async () => {
  await http.get("/").expect(200, /<!doctype html/i);
  const files = browserFiles(process.cwd());
  expect(files).toContain("index.html");
  for (const file of [...academyFiles, ...files.map(f=>"app/"+f)]) {
    await http.get("/"+file).expect(200);
  }
  await http.get("/app/").expect(200, /<!doctype html/i);
  await http.get("/api/health").expect(200);
  await http.get("/api/admin/console").expect(401);
}, 15000);

test("only the shared allowlist is packaged for static hosts", () => {
  const paths = readdirSync("_site",{recursive:true}).map(file=>file.replaceAll("\\","/"))
    .filter(file=>statSync("_site/"+file).isFile());
  const expected = [...academyFiles,...browserFiles(process.cwd()).map(f=>"app/"+f)];
  expect(paths.length).toEqual(expected.length);
  expect(paths).toEqual(expect.arrayContaining(expected));
  for(const file of expected.filter(f=>/\.(js|json)$/.test(f))){
    const body=readFileSync("_site/"+file,"utf8");
    expect(privateFields.test(body),file).toBe(false);
    expect(body.includes("correctOption:"),file).toBe(false);
  }
});

test.each([
  "data/dpdp-ctf.db","data/dpdp-ctf.db-wal","data/quizData.json","server.js",
  "services/feature-api.js","services/payments/razorpay.js","config/env.js",
  "lib/prisma.js","prisma/schema.prisma","package.json",".env","public/app/index.html",
  "app/.vite/manifest.json","app/assets/server.js","public/content/sources.json",
  ...["tasks","legal-room-content","chapter-ii-rooms"].flatMap(name=>
    ["content/","public/content/"].map(prefix=>prefix+name+".json"))
])("keeps %s private",async file=>{
  await http.get("/"+file).expect(404);
  await http.head("/"+file).expect(404);
});

test.each(["legal-rooms","legal-rooms?catalog=academy","legal-rooms/ch2-s4","tasks/quiz","tasks/room/f-overview","curriculum"])(
  "omits grading data from %s",async endpoint=>{
    const response=await http.get("/api/"+endpoint).expect(200);
    expect(privateFields.test(response.text)).toBe(false);
  }
);

test("Academy question order matches server grading and malformed answers are rejected",async ()=>{
  const {body}=await http.get("/api/legal-rooms?catalog=academy").expect(200);
  expect(body.rooms).toHaveLength(67);
  const rooms=JSON.parse(readFileSync("content/legal-room-content.json","utf8")).rooms;
  const questions=room=>room.tasks.flatMap(t=>t.questions);
  expect(body.rooms.flatMap(questions).map(q=>q.id)).toEqual(rooms.flatMap(questions).map(q=>q.id));
  const room=rooms.find(r=>r.id==="ch2-s4");
  const url="/api/legal-quizzes/"+room.id+"/answer";
  await http.post(url).send({catalog:"academy",index:0}).expect(400);
  const result=await http.post(url).send({catalog:"academy",index:0,answer:questions(room)[0].answer}).expect(200);
  expect(result.body.correct).toBe(true);
});
