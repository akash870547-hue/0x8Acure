import bank from "../content/tasks.json" with { type: "json" };

const questions = new Map(bank.tasks.map(question => [question.id, question]));
const roomIds = new Set(bank.tasks.map(question => question.id.replace(/-t\d+$/, "")));
for (const roomId of roomIds) {
  questions.set(roomId + "-baseline-q1", {
    options: Array(4), answer: 0,
    explanation: "Use the cited official Act/Rules provision as the primary source for this learning room."
  });
}

export function grade(question, answer) {
  const expected = question.answer ?? question.correct_answer;
  const valid = index => Number.isInteger(index) && index >= 0 && index < question.options.length;
  const multi = question.type === "multi-select";
  if (multi ? !Array.isArray(answer) || !answer.length || !answer.every(valid) ||
      new Set(answer).size !== answer.length : !valid(answer)) return null;
  const correct = multi
    ? expected.length === answer.length && answer.every(index => expected.includes(index))
    : expected === answer;
  const selected = multi ? answer : [answer];
  const wrongReasons = correct ? "" : selected
    .filter(index => !multi || !expected.includes(index))
    .map(index => question.why_wrong?.[index]).filter(Boolean).join(" ") || "Review the cited provision.";
  return { correct, explanation: question.explanation || question.why, wrongReasons };
}

export default function academyGrade(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST required." });
  const question = questions.get(req.body?.questionId);
  if (!question) return res.status(404).json({ error: "Unknown question." });
  const result = grade(question, req.body.answer);
  if (!result) return res.status(400).json({ error: "Choose a valid answer." });
  return res.json(result);
}
