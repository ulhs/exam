import type { ItemAnalysisReport } from "./item-analysis.ts";

export type TosCognitiveLevel = {
  id: string;
  label: string;
};

export type TosCompetency = {
  id: string;
  code: string | null;
  title: string;
  plannedItemCount: number;
  targetItemCounts: Record<string, number>;
};

export type TosItemMapping = {
  questionId: string;
  competencyId: string;
  cognitiveLevelId: string;
};

export type TosBlueprint = {
  schemaVersion: 1;
  sourceTitle: string;
  sourceReference: string | null;
  cognitiveLevels: TosCognitiveLevel[];
  competencies: TosCompetency[];
  itemMappings: TosItemMapping[];
};

type AnalyzedItem = ItemAnalysisReport["items"][number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(value);
}

export function parseTosBlueprint(
  value: unknown,
  questionIds: string[],
): { blueprint: TosBlueprint } | { error: string } {
  if (!isRecord(value) || value.schemaVersion !== 1) {
    return { error: "TOS file must use schemaVersion 1" };
  }
  const sourceTitle = value.sourceTitle;
  const sourceReference = value.sourceReference;
  const levelsValue = value.cognitiveLevels;
  const competenciesValue = value.competencies;
  const mappingsValue = value.itemMappings;
  if (
    typeof sourceTitle !== "string" || !sourceTitle.trim() ||
    sourceTitle.length > 200 ||
    sourceReference !== undefined && sourceReference !== null &&
      (typeof sourceReference !== "string" || sourceReference.length > 500) ||
    !Array.isArray(levelsValue) || levelsValue.length < 1 ||
    levelsValue.length > 12 ||
    !Array.isArray(competenciesValue) || competenciesValue.length < 1 ||
    competenciesValue.length > 250 ||
    !Array.isArray(mappingsValue) || mappingsValue.length !== questionIds.length
  ) {
    return {
      error:
        "TOS source details, levels, competencies, or mappings are invalid",
    };
  }

  const cognitiveLevels: TosCognitiveLevel[] = [];
  const levelIds = new Set<string>();
  for (const entry of levelsValue) {
    if (
      !isRecord(entry) || !isIdentifier(entry.id) ||
      typeof entry.label !== "string" || !entry.label.trim() ||
      entry.label.length > 100 || levelIds.has(entry.id)
    ) {
      return { error: "TOS cognitive levels need unique IDs and labels" };
    }
    levelIds.add(entry.id);
    cognitiveLevels.push({ id: entry.id, label: entry.label.trim() });
  }

  const competencies: TosCompetency[] = [];
  const competencyIds = new Set<string>();
  let plannedTotal = 0;
  for (const entry of competenciesValue) {
    if (
      !isRecord(entry) || !isIdentifier(entry.id) ||
      competencyIds.has(entry.id) ||
      typeof entry.title !== "string" || !entry.title.trim() ||
      entry.title.length > 300 ||
      !Number.isInteger(entry.plannedItemCount) ||
      (entry.plannedItemCount as number) < 0 ||
      (entry.plannedItemCount as number) > 5000 ||
      entry.code !== undefined && entry.code !== null &&
        (typeof entry.code !== "string" || !entry.code.trim() ||
          entry.code.length > 80)
    ) {
      return {
        error:
          "TOS competencies need unique IDs, titles, and valid item targets",
      };
    }
    const targetCountsValue = entry.targetItemCounts;
    if (!isRecord(targetCountsValue)) {
      return {
        error:
          "TOS competencies need unique IDs, titles, and valid item targets",
      };
    }
    const targetKeys = Object.keys(targetCountsValue);
    if (targetKeys.some((key) => !levelIds.has(key))) {
      return {
        error: "TOS competency targets contain an unknown cognitive level",
      };
    }
    if (
      targetKeys.length !== cognitiveLevels.length ||
      cognitiveLevels.some((level) =>
        !Number.isInteger(targetCountsValue[level.id]) ||
        (targetCountsValue[level.id] as number) < 0 ||
        (targetCountsValue[level.id] as number) > 5000
      ) ||
      cognitiveLevels.reduce(
          (sum, level) => sum + (targetCountsValue[level.id] as number),
          0,
        ) !== entry.plannedItemCount
    ) {
      return {
        error:
          "TOS level targets must sum to each competency's planned item count",
      };
    }
    competencyIds.add(entry.id);
    const targetItemCounts = Object.fromEntries(
      cognitiveLevels.map((level) => [
        level.id,
        targetCountsValue[level.id] as number,
      ]),
    );
    plannedTotal += entry.plannedItemCount as number;
    competencies.push({
      id: entry.id,
      code: typeof entry.code === "string" ? entry.code.trim() : null,
      title: entry.title.trim(),
      plannedItemCount: entry.plannedItemCount as number,
      targetItemCounts,
    });
  }

  if (plannedTotal < 1 || plannedTotal > 5000) {
    return { error: "TOS planned item count must total between 1 and 5,000" };
  }

  const expectedQuestionIds = new Set(questionIds);
  const mappedQuestionIds = new Set<string>();
  const itemMappings: TosItemMapping[] = [];
  for (const entry of mappingsValue) {
    if (
      !isRecord(entry) || typeof entry.questionId !== "string" ||
      !expectedQuestionIds.has(entry.questionId) ||
      mappedQuestionIds.has(entry.questionId) ||
      typeof entry.competencyId !== "string" ||
      !competencyIds.has(entry.competencyId) ||
      typeof entry.cognitiveLevelId !== "string" ||
      !levelIds.has(entry.cognitiveLevelId)
    ) {
      return {
        error:
          "Map every current exam question once to a valid TOS competency and level",
      };
    }
    mappedQuestionIds.add(entry.questionId);
    itemMappings.push({
      questionId: entry.questionId,
      competencyId: entry.competencyId,
      cognitiveLevelId: entry.cognitiveLevelId,
    });
  }
  if (mappedQuestionIds.size !== expectedQuestionIds.size) {
    return {
      error:
        "Map every current exam question once to a valid TOS competency and level",
    };
  }

  return {
    blueprint: {
      schemaVersion: 1,
      sourceTitle: sourceTitle.trim(),
      sourceReference: typeof sourceReference === "string"
        ? sourceReference.trim() || null
        : null,
      cognitiveLevels,
      competencies,
      itemMappings,
    },
  };
}

export function analyzeTosBlueprint(
  blueprint: TosBlueprint,
  items: AnalyzedItem[],
  competencyMpsMin: number,
  minimumItems = 2,
  minimumResponses = 10,
) {
  const itemByQuestion = new Map(
    items.map((item) => [item.questionId, item]),
  );
  const competencyById = new Map(
    blueprint.competencies.map((competency) => [competency.id, competency]),
  );
  const levelById = new Map(
    blueprint.cognitiveLevels.map((level) => [level.id, level]),
  );
  const mappingsByCompetency = new Map<string, TosItemMapping[]>();
  for (const mapping of blueprint.itemMappings) {
    const mappings = mappingsByCompetency.get(mapping.competencyId) ?? [];
    mappings.push(mapping);
    mappingsByCompetency.set(mapping.competencyId, mappings);
  }
  const plannedItemCount = blueprint.competencies.reduce(
    (sum, competency) => sum + competency.plannedItemCount,
    0,
  );
  const actualItemCount = blueprint.itemMappings.length;
  const competencies = blueprint.competencies.map((competency) => {
    const mappings = mappingsByCompetency.get(competency.id) ?? [];
    const mappedItems = mappings.map((mapping) =>
      itemByQuestion.get(mapping.questionId)
    ).filter((item): item is AnalyzedItem => Boolean(item));
    const responseCount = mappedItems.reduce(
      (sum, item) => sum + item.responseCount,
      0,
    );
    const correctCount = mappedItems.reduce(
      (sum, item) => sum + item.correctCount,
      0,
    );
    const mps = responseCount === 0 ? null : correctCount / responseCount * 100;
    const evidenceReasons: string[] = [];
    if (mappings.length < minimumItems) {
      evidenceReasons.push(
        `needs ${minimumItems - mappings.length} more mapped item(s)`,
      );
    }
    if (responseCount < minimumResponses) {
      evidenceReasons.push(
        `needs ${minimumResponses - responseCount} more logged response(s)`,
      );
    }
    const evidenceSufficient = evidenceReasons.length === 0;
    return {
      id: competency.id,
      code: competency.code,
      title: competency.title,
      plannedItemCount: competency.plannedItemCount,
      actualItemCount: mappings.length,
      itemDifference: mappings.length - competency.plannedItemCount,
      plannedWeightPercentage: plannedItemCount === 0
        ? 0
        : competency.plannedItemCount / plannedItemCount * 100,
      actualWeightPercentage: actualItemCount === 0
        ? 0
        : mappings.length / actualItemCount * 100,
      responseCount,
      correctCount,
      mps,
      evidenceSufficient,
      evidenceStatus: evidenceSufficient
        ? "Sufficient evidence"
        : evidenceReasons.join("; "),
      leastLearned: evidenceSufficient && mps !== null &&
        mps < competencyMpsMin,
    };
  });
  const cognitiveLevels = blueprint.cognitiveLevels.map((level) => {
    const plannedItemCount = blueprint.competencies.reduce(
      (sum, competency) => sum + competency.targetItemCounts[level.id],
      0,
    );
    const mappings = blueprint.itemMappings.filter((mapping) =>
      mapping.cognitiveLevelId === level.id
    );
    const mappedItems = mappings.map((mapping) =>
      itemByQuestion.get(mapping.questionId)
    ).filter((item): item is AnalyzedItem => Boolean(item));
    const responseCount = mappedItems.reduce(
      (sum, item) => sum + item.responseCount,
      0,
    );
    const correctCount = mappedItems.reduce(
      (sum, item) => sum + item.correctCount,
      0,
    );
    return {
      id: level.id,
      label: level.label,
      plannedItemCount,
      actualItemCount: mappings.length,
      itemDifference: mappings.length - plannedItemCount,
      responseCount,
      mps: responseCount === 0 ? null : correctCount / responseCount * 100,
    };
  });
  const itemsWithMappings = blueprint.itemMappings.map((mapping) => {
    const item = itemByQuestion.get(mapping.questionId);
    const competency = competencyById.get(mapping.competencyId)!;
    const cognitiveLevel = levelById.get(mapping.cognitiveLevelId)!;
    return {
      questionId: mapping.questionId,
      competencyId: competency.id,
      competencyCode: competency.code,
      competencyTitle: competency.title,
      cognitiveLevelId: cognitiveLevel.id,
      cognitiveLevelLabel: cognitiveLevel.label,
      responseCount: item?.responseCount ?? 0,
      difficulty: item?.difficulty ?? null,
      discrimination: item?.discrimination ?? null,
      discriminationStatus: item?.discriminationStatus ??
        "no logged item responses",
      action: item?.action ?? "review",
      actionReason: item?.actionReason ??
        "No logged item responses are available.",
    };
  });
  return {
    sourceTitle: blueprint.sourceTitle,
    sourceReference: blueprint.sourceReference,
    plannedItemCount,
    actualItemCount,
    totalItemDifference: actualItemCount - plannedItemCount,
    competencies,
    cognitiveLevels,
    items: itemsWithMappings,
    evidenceMinimums: {
      items: minimumItems,
      responses: minimumResponses,
      competencyMpsMin,
    },
  };
}
