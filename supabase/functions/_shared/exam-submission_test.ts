import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { hasCompleteAnswerSet } from "./exam-submission.ts";

Deno.test("accepts one answer for every question, regardless of order", () => {
  assertEquals(
    hasCompleteAnswerSet(["q2", "q1"], new Set(["q1", "q2"])),
    true,
  );
});

Deno.test("rejects incomplete, duplicate, and unknown question answers", () => {
  const expectedQuestionIds = new Set(["q1", "q2"]);

  assertEquals(hasCompleteAnswerSet(["q1"], expectedQuestionIds), false);
  assertEquals(
    hasCompleteAnswerSet(["q1", "q1"], expectedQuestionIds),
    false,
  );
  assertEquals(
    hasCompleteAnswerSet(["q1", "q3"], expectedQuestionIds),
    false,
  );
});
