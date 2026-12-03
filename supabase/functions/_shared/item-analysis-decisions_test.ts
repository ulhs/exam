import { assertEquals } from "jsr:@std/assert";
import { parseItemDecisionInput } from "./item-analysis-decisions.ts";

const contentVersion = "a".repeat(64);

Deno.test("accepts item decisions and trims the optional note", () => {
  assertEquals(
    parseItemDecisionInput({
      contentVersion,
      targetType: "item",
      targetId: " item-1 ",
      decision: "investigate_key",
      note: "  Check the key against the approved source.  ",
    }),
    {
      input: {
        contentVersion,
        targetType: "item",
        targetId: "item-1",
        decision: "investigate_key",
        note: "Check the key against the approved source.",
      },
    },
  );
});

Deno.test("accepts reteaching decisions only for competencies", () => {
  assertEquals(
    parseItemDecisionInput({
      contentVersion,
      targetType: "competency",
      targetId: "tos:comp-a",
      decision: "reteach_competency",
    }),
    {
      input: {
        contentVersion,
        targetType: "competency",
        targetId: "tos:comp-a",
        decision: "reteach_competency",
        note: null,
      },
    },
  );
  assertEquals(
    parseItemDecisionInput({
      contentVersion,
      targetType: "item",
      targetId: "item-1",
      decision: "reteach_competency",
    }),
    { error: "Decision target, exam version, or action is invalid" },
  );
});

Deno.test("rejects malformed versions, targets, and oversized notes", () => {
  assertEquals(
    parseItemDecisionInput({
      contentVersion: "not-a-hash",
      targetType: "item",
      targetId: "item-1",
      decision: "retain",
    }),
    { error: "Decision target, exam version, or action is invalid" },
  );
  assertEquals(
    parseItemDecisionInput({
      contentVersion,
      targetType: "competency",
      targetId: "tos:comp-a",
      decision: "reteach_competency",
      note: "x".repeat(1001),
    }),
    { error: "Decision notes must be 1,000 characters or fewer" },
  );
});
