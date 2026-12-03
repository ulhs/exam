import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  type AnalysisAttempt,
  analyzeItems,
  type ItemAnalysisThresholds,
} from "./item-analysis.ts";
import { parseItemAnalysisThresholds } from "./item-analysis-report.ts";

const thresholds: ItemAnalysisThresholds = {
  difficultyMin: 30,
  difficultyMax: 80,
  discriminationMin: 0.2,
  competencyMpsMin: 75,
  groupSizeMin: 1,
};

function attempt(
  score: number,
  correct: boolean,
  selectedIndex: number | null,
): AnalysisAttempt {
  return {
    score,
    total: 1,
    responses: [{
      questionId: "q1",
      questionText: "Question",
      competency: "Competency A",
      options: ["A", "B"],
      correctIndex: 1,
      selectedIndex,
      isCorrect: correct,
    }],
  };
}

Deno.test("calculates item difficulty, upper-lower discrimination, and competency MPS", () => {
  const report = analyzeItems([
    attempt(1, true, 1),
    attempt(1, true, 1),
    attempt(0, false, 0),
    attempt(0, false, 0),
  ], thresholds);

  assertEquals(report.mps, 50);
  assertEquals(report.items[0].difficulty, 50);
  assertEquals(report.items[0].discrimination, 1);
  assertEquals(report.items[0].action, "retain");
  assertEquals(
    report.items[0].actionReason,
    "No configured screening threshold was crossed; confirm content and competency alignment.",
  );
  assertEquals(report.competencies[0].mps, 50);
  assertEquals(report.competencies[0].leastLearned, true);
});

Deno.test("counts explicit omissions as incorrect and suppresses discrimination for small groups", () => {
  const report = analyzeItems([
    attempt(1, true, 1),
    attempt(0, false, null),
  ], { ...thresholds, groupSizeMin: 2 });

  assertEquals(report.items[0].difficulty, 50);
  assertEquals(report.items[0].omittedCount, 1);
  assertEquals(report.items[0].omitRate, 50);
  assertEquals(report.items[0].discrimination, null);
  assertEquals(report.items[0].action, "review");
  assertEquals(
    report.items[0].actionReason,
    "Discrimination unavailable: group below minimum size.",
  );
});

Deno.test("suppresses discrimination when tied cutoff scores make the groups overlap", () => {
  const report = analyzeItems([
    attempt(0, false, 0),
    attempt(0, false, 0),
    attempt(0, false, 0),
    attempt(0, false, 0),
  ], thresholds);

  assertEquals(report.items[0].discrimination, null);
});

Deno.test("flags negative discrimination for answer-key and ambiguity review", () => {
  const attemptWithResponses = (
    firstCorrect: boolean,
    secondCorrect: boolean,
    thirdCorrect: boolean,
  ): AnalysisAttempt => {
    const responses = [firstCorrect, secondCorrect, thirdCorrect].map((
      isCorrect,
      index,
    ) => ({
      questionId: `q${index + 1}`,
      questionText: `Question ${index + 1}`,
      competency: null,
      options: ["A", "B"],
      correctIndex: 1,
      selectedIndex: isCorrect ? 1 : 0,
      isCorrect,
    }));
    return {
      score: responses.filter((response) => response.isCorrect).length,
      total: responses.length,
      responses,
    };
  };
  const report = analyzeItems([
    attemptWithResponses(false, true, true),
    attemptWithResponses(false, true, true),
    attemptWithResponses(true, false, false),
    attemptWithResponses(true, false, false),
  ], thresholds);

  assertEquals(report.items[0].discrimination, -1);
  assertEquals(report.items[0].action, "review");
  assertEquals(
    report.items[0].actionReason,
    "Negative D: check the answer key, item ambiguity, and competency alignment.",
  );
});

Deno.test("recommends revision with the configured reason for weak positive discrimination", () => {
  const attemptWithResponses = (secondCorrect: boolean, thirdCorrect: boolean) => {
    const responses = [true, secondCorrect, thirdCorrect].map((
      isCorrect,
      index,
    ) => ({
      questionId: `q${index + 1}`,
      questionText: `Question ${index + 1}`,
      competency: null,
      options: ["A", "B"],
      correctIndex: 1,
      selectedIndex: isCorrect ? 1 : 0,
      isCorrect,
    }));
    return {
      score: responses.filter((response) => response.isCorrect).length,
      total: responses.length,
      responses,
    };
  };
  const report = analyzeItems([
    attemptWithResponses(true, true),
    attemptWithResponses(true, true),
    attemptWithResponses(false, false),
    attemptWithResponses(false, false),
  ], thresholds);

  assertEquals(report.items[0].difficulty, 100);
  assertEquals(report.items[0].discrimination, 0);
  assertEquals(report.items[0].action, "revise");
  assertEquals(
    report.items[0].actionReason,
    "Difficulty is above the local target range. D is below the local minimum.",
  );
});

Deno.test("returns empty metrics for cohorts without logged item responses", () => {
  assertEquals(analyzeItems([], thresholds), {
    attempts: 0,
    mps: 0,
    items: [],
    competencies: [],
  });
});

Deno.test("shares threshold defaults and rejects an invalid difficulty range", () => {
  assertEquals(parseItemAnalysisThresholds({}), {
    thresholds: {
      difficultyMin: 30,
      difficultyMax: 80,
      discriminationMin: 0.2,
      competencyMpsMin: 75,
      groupSizeMin: 5,
    },
  });
  assertEquals(
    parseItemAnalysisThresholds({
      difficultyMin: 85,
      difficultyMax: 80,
    }),
    { error: "Provide valid item-analysis thresholds" },
  );
});
