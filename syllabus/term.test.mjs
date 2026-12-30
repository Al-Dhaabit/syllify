import test from "node:test";
import assert from "node:assert/strict";
import { semester, newer } from "./term.mjs";

test("teaching term takes priority over historic template dates", () => {
  const text = "Semester-Year Spring 2026\nCourse Approval Date: Fall 2013\nLast Revision Date: July 2019";
  assert.equal(semester(text).label, "Spring 2026");
  assert.equal(newer({ revision: "Spring 2026", revisedAt: Date.UTC(2019, 6) },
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
  assert.equal(newer({ ...current, revisedAt: Date.UTC(2024, 8) }, current), false);
  assert.equal(semester("Course Approval Date: Fall 2013"), null);
});

test("a known teaching semester outranks a revision-only date in either direction", () => {
  const offering = { revision: "Spring 2025", revisedAt: Date.UTC(2019, 6) };
  const dated = { revision: "2026-08-01", revisedAt: Date.UTC(2026, 7) };
  assert.equal(newer(offering, dated), true);
  assert.equal(newer(dated, offering), false);
  assert.equal(newer(dated, dated), false);
});

test("the labeled semester outranks an earlier header reference", () => {
  assert.equal(semester("Fall 2024 template\nSemester-Year: Spring 2026").label, "Spring 2026");
});

test("revision dates alone cannot establish a teaching semester", () => {
  assert.equal(semester("Last Revision Date: Spring 2026"), null);
  assert.equal(semester("Last Revision Date: 2026-01-01"), null);
});
