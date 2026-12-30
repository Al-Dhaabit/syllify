import test from "node:test";
import assert from "node:assert/strict";
import { semester, revisionDate, newer } from "./term.mjs";

test("teaching term takes priority over historic template dates", () => {
  const text = "Semester-Year Spring 2026\nCourse Approval Date: Fall 2013\nLast Revision Date: July 2019";
  assert.equal(semester(text).label, "Spring 2026");
  assert.equal(newer({ revision: "Spring 2026", revisedAt: revisionDate(text) },
    { revision: "Fall 2025", revisedAt: Date.UTC(2025, 7) }), true);
});

test("academic years and abbreviated terms use the calendar year of the semester", () => {
  for (const [input, label] of [
    ["Fall24-25", "Fall 2024"], ["2023-24 Spring", "Spring 2024"],
    ["Spring 2024-25", "Spring 2025"], ["Fall 24", "Fall 2024"]
  ]) assert.equal(semester(input).label, label);
});

test("equal or older dates cannot replace the current syllabus", () => {
  const current = { revision: "Spring 2025", revisedAt: Date.UTC(2024, 7, 21) };
  assert.equal(newer(current, current), false);
  assert.equal(newer({ revision: "Fall 2024", revisedAt: Date.UTC(2024, 11) }, current), false);
  assert.equal(newer({ ...current, revisedAt: Date.UTC(2024, 8) }, current), true);
  assert.equal(semester("Course Approval Date: Fall 2013"), null);
});
