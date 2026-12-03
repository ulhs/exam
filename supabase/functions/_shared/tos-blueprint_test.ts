import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  type AnalysisAttempt,
  analyzeItems,
  type ItemAnalysisThresholds,
} from "./item-analysis.ts";
import {
  analyzeTosBlueprint,
  parseTosBlueprint,
  type TosBlueprint,
} from "./tos-blueprint.ts";

const thresholds: ItemAnalysisThresholds = {
  difficultyMin: 30,
  difficultyMax: 80,
  discriminationMin: 0.2,
  competencyMpsMin: 75,
  groupSizeMin: 1,
};

const sourceBlueprint = {
  schemaVersion: 1,
  sourceTitle: "Approved classroom TOS",
  sourceReference: "School reference",
  cognitiveLevels: [
    { id: "level-a", label: "Source level A" },
    { id: "level-b", label: "Source level B" },
  ],
  competencies: [{
    id: "comp-a",
    code: "C-01",
    title: "Competency one",
    plannedItemCount: 2,
    targetItemCounts: { "level-a": 1, "level-b": 1 },
  }],
  itemMappings: [
    { questionId: "q1", competencyId: "comp-a", cognitiveLevelId: "level-a" },
    { questionId: "q2", competencyId: "comp-a", cognitiveLevelId: "level-b" },
  ],
};

function attempts(count: number): AnalysisAttempt[] {
  return Array.from({ length: count }, () => ({
    score: 0,
    total: 2,
    responses: ["q1", "q2"].map((questionId) => ({
      questionId,
      questionText: questionId,
      competency: null,
      options: ["A", "B"],
      correctIndex: 1,
      selectedIndex: 0,
      isCorrect: false,
    })),
  }));
}

Deno.test("validates full TOS targets and exact question mappings", () => {
  const parsed = parseTosBlueprint(sourceBlueprint, ["q1", "q2"]);
  assertEquals("blueprint" in parsed, true);
  if ("blueprint" in parsed) {
    assertEquals(parsed.blueprint.competencies[0].plannedItemCount, 2);
    assertEquals(parsed.blueprint.itemMappings.length, 2);
  }
});

Deno.test("rejects incomplete or duplicate mappings and inconsistent targets", () => {
  assertEquals(
    parseTosBlueprint(sourceBlueprint, ["q1", "q2", "q3"]),
    {
      error:
        "TOS source details, levels, competencies, or mappings are invalid",
    },
  );
  assertEquals(
    parseTosBlueprint({
      ...sourceBlueprint,
      itemMappings: [
        sourceBlueprint.itemMappings[0],
        sourceBlueprint.itemMappings[0],
      ],
    }, ["q1", "q2"]),
    {
      error:
        "Map every current exam question once to a valid TOS competency and level",
    },
  );
  assertEquals(
    parseTosBlueprint({
      ...sourceBlueprint,
      competencies: [{
        ...sourceBlueprint.competencies[0],
        targetItemCounts: { "level-a": 2, "level-b": 1 },
      }],
    }, ["q1", "q2"]),
    {
      error:
        "TOS level targets must sum to each competency's planned item count",
    },
  );
});

Deno.test("flags least-learned competencies only when both local evidence minimums are met", () => {
  const parsed = parseTosBlueprint(sourceBlueprint, ["q1", "q2"]);
  if (!("blueprint" in parsed)) throw new Error(parsed.error);
  const blueprint: TosBlueprint = parsed.blueprint;
  const sufficientMetrics = analyzeItems(attempts(5), thresholds);
  const sufficient = analyzeTosBlueprint(
    blueprint,
    sufficientMetrics.items,
    75,
  );
  assertEquals(sufficient.competencies[0].responseCount, 10);
  assertEquals(sufficient.competencies[0].evidenceSufficient, true);
  assertEquals(sufficient.competencies[0].leastLearned, true);

  const insufficientMetrics = analyzeItems(attempts(4), thresholds);
  const insufficient = analyzeTosBlueprint(
    blueprint,
    insufficientMetrics.items,
    75,
  );
  assertEquals(insufficient.competencies[0].responseCount, 8);
  assertEquals(insufficient.competencies[0].evidenceSufficient, false);
  assertEquals(insufficient.competencies[0].leastLearned, false);
});
