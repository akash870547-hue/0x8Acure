// Gazette issue dates and commencement intervals, not inferred day-level deadlines.
// G.S.R. 892(E) corrected the publication wording, retaining the intervals.
export const commencement = {
  issue: "2025-11-13",
  phases: [
    { month: "2025-11", months: 0, rules: "1, 2, 17–21" },
    { month: "2026-11", months: 12, rules: "4" },
    { month: "2027-05", months: 18, rules: "3, 5–16, 22 and 23" },
  ],
  sources: {
    act: "https://www.meity.gov.in/static/uploads/2024/02/Digital-Personal-Data-Protection-Act-2023.pdf",
    rules: "https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf",
    correction: "https://www.meity.gov.in/static/uploads/2025/12/3c7ebbae0e5456f493f486e6845df86b.pdf",
    enforcement: "https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf",
  },
};
export function indiaDate(now) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
