import { assertEquals, assertThrows } from "jsr:@std/assert";
import {
  parseSelfCheckContent,
  SelfCheckContentError,
} from "./self-check-content.ts";

Deno.test("parses valid self-check questions and matching answer indexes", () => {
  const content = parseSelfCheckContent(
    [{ id: "q1", question: "Choose an answer", options: ["A", "B"] }],
    { q1: 1 },
  );

  assertEquals(content, {
    questions: [{
      id: "q1",
      question: "Choose an answer",
      options: ["A", "B"],
    }],
    answerKey: { q1: 1 },
  });
});

Deno.test("rejects malformed or empty self-check content", () => {
  assertThrows(
    () => parseSelfCheckContent([], { q1: 0 }),
    SelfCheckContentError,
  );
  assertThrows(
    () =>
      parseSelfCheckContent(
        [{ id: "q1", question: "Choose an answer", options: ["A", "B"] }],
        {},
      ),
    SelfCheckContentError,
  );
  assertThrows(
    () =>
      parseSelfCheckContent(
        [{ id: "q1", question: "Choose an answer", options: ["A", "B"] }],
        { q1: 2 },
      ),
    SelfCheckContentError,
  );
});

Deno.test("rejects duplicate question IDs and malformed options", () => {
  assertThrows(
    () =>
      parseSelfCheckContent(
        [
          { id: "q1", question: "First", options: ["A", "B"] },
          { id: "q1", question: "Duplicate", options: ["A", "B"] },
        ],
        { q1: 0 },
      ),
    SelfCheckContentError,
  );
  assertThrows(
    () =>
      parseSelfCheckContent(
        [{ id: "q1", question: "Choose an answer", options: [""] }],
        { q1: 0 },
      ),
    SelfCheckContentError,
  );
});
