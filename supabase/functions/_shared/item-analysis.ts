export type ItemResponse = {
  questionId: string;
  questionText: string;
  competency: string | null;
  options: string[];
  correctIndex: number;
  selectedIndex: number | null;
  isCorrect: boolean;
};

export type AnalysisAttempt = {
  score: number;
  total: number;
  responses: ItemResponse[];
};

export type ItemAnalysisThresholds = {
  difficultyMin: number;
  difficultyMax: number;
  discriminationMin: number;
  competencyMpsMin: number;
  groupSizeMin: number;
};

export type ItemAnalysisReport = {
  attempts: number;
  mps: number;
  items: Array<{
    questionId: string;
    questionText: string;
    competency: string | null;
    options: string[];
    correctIndex: number;
    responseCount: number;
    correctCount: number;
    difficulty: number;
    omittedCount: number;
    omitRate: number;
    upperGroupSize: number;
    upperCorrect: number;
    lowerGroupSize: number;
    lowerCorrect: number;
    discrimination: number | null;
    discriminationStatus: string | null;
    leastLearned: boolean;
    action: "retain" | "revise" | "review";
    actionReason: string;
    optionCounts: number[];
  }>;
  competencies: Array<{
    name: string;
    itemCount: number;
    responseCount: number;
    correctCount: number;
    mps: number;
    leastLearned: boolean;
  }>;
};

function percentage(correct: number, possible: number) {
  return possible === 0 ? 0 : (correct / possible) * 100;
}

export function analyzeItems(
  attempts: AnalysisAttempt[],
  thresholds: ItemAnalysisThresholds,
  groupFraction = 0.27,
): ItemAnalysisReport {
  if (attempts.length === 0) {
    return { attempts: 0, mps: 0, items: [], competencies: [] };
  }

  const sorted = attempts
    .map((attempt, index) => ({ attempt, index }))
    .sort((a, b) =>
      b.attempt.score / b.attempt.total - a.attempt.score / a.attempt.total
    );
  const targetGroupSize = Math.ceil(sorted.length * groupFraction);
  const upperCutScore = sorted[targetGroupSize - 1].attempt.score /
    sorted[targetGroupSize - 1].attempt.total;
  const lowerCutScore = sorted[sorted.length - targetGroupSize].attempt.score /
    sorted[sorted.length - targetGroupSize].attempt.total;
  const upper = sorted.filter(({ attempt }) =>
    attempt.score / attempt.total >= upperCutScore
  );
  const lower = sorted.filter(({ attempt }) =>
    attempt.score / attempt.total <= lowerCutScore
  );
  const lowerIndexes = new Set(lower.map(({ index }) => index));
  const groupsOverlap = upper.some(({ index }) => lowerIndexes.has(index));
  const mps = percentage(
    attempts.reduce((sum, attempt) => sum + attempt.score / attempt.total, 0),
    attempts.length,
  );

  const itemRows = new Map<string, ItemResponse[]>();
  const responsesByAttempt = attempts.map((attempt) =>
    new Map(
      attempt.responses.map((response) => [response.questionId, response]),
    )
  );
  for (const attempt of attempts) {
    for (const response of attempt.responses) {
      const current = itemRows.get(response.questionId);
      if (current) current.push(response);
      else itemRows.set(response.questionId, [response]);
    }
  }

  const items = [...itemRows.entries()].map(([questionId, responses]) => {
    const definition = responses[0];
    const correctCount = responses.filter((response) =>
      response.isCorrect
    ).length;
    const omittedCount =
      responses.filter((response) => response.selectedIndex === null).length;
    const upperCorrect = upper.reduce((count, attempt) => {
      return count +
        Number(
          responsesByAttempt[attempt.index].get(questionId)?.isCorrect ?? false,
        );
    }, 0);
    const lowerCorrect = lower.reduce((count, attempt) => {
      return count +
        Number(
          responsesByAttempt[attempt.index].get(questionId)?.isCorrect ?? false,
        );
    }, 0);
    const enoughForDiscrimination = !groupsOverlap &&
      upper.length >= thresholds.groupSizeMin &&
      lower.length >= thresholds.groupSizeMin;
    const discrimination = enoughForDiscrimination
      ? upperCorrect / upper.length - lowerCorrect / lower.length
      : null;
    const discriminationStatus = enoughForDiscrimination
      ? null
      : groupsOverlap
      ? "cutoff ties overlap the groups"
      : "group below minimum size";
    const difficulty = percentage(correctCount, responses.length);
    const leastLearned = difficulty < thresholds.difficultyMin;
    const optionCounts = definition.options.map((_, optionIndex) =>
      responses.filter((response) => response.selectedIndex === optionIndex)
        .length
    );

    const actionReasons: string[] = [];
    if (difficulty < thresholds.difficultyMin) {
      actionReasons.push("Difficulty is below the local target range.");
    } else if (difficulty > thresholds.difficultyMax) {
      actionReasons.push("Difficulty is above the local target range.");
    }
    let action: "retain" | "revise" | "review";
    if (discrimination === null) {
      action = "review";
      actionReasons.push(
        `Discrimination unavailable: ${discriminationStatus}.`,
      );
    } else if (discrimination < 0) {
      action = "review";
      actionReasons.push(
        "Negative D: check the answer key, item ambiguity, and competency alignment.",
      );
    } else if (discrimination < thresholds.discriminationMin) {
      action = "revise";
      actionReasons.push("D is below the local minimum.");
    } else if (actionReasons.length > 0) {
      action = "revise";
    } else {
      action = "retain";
      actionReasons.push(
        "No configured screening threshold was crossed; confirm content and competency alignment.",
      );
    }

    return {
      questionId,
      questionText: definition.questionText,
      competency: definition.competency,
      options: definition.options,
      correctIndex: definition.correctIndex,
      responseCount: responses.length,
      correctCount,
      difficulty,
      omittedCount,
      omitRate: percentage(omittedCount, responses.length),
      upperGroupSize: upper.length,
      upperCorrect,
      lowerGroupSize: lower.length,
      lowerCorrect,
      discrimination,
      discriminationStatus,
      leastLearned,
      action,
      actionReason: actionReasons.join(" "),
      optionCounts,
    };
  }).sort((a, b) => a.questionId.localeCompare(b.questionId));

  const competencyRows = new Map<
    string,
    { itemCount: number; possible: number; correct: number }
  >();
  for (const attempt of attempts) {
    for (const response of attempt.responses) {
      if (!response.competency) continue;
      const row = competencyRows.get(response.competency) ??
        { itemCount: 0, possible: 0, correct: 0 };
      row.itemCount += 1 / attempts.length;
      row.possible += 1;
      row.correct += Number(response.isCorrect);
      competencyRows.set(response.competency, row);
    }
  }

  const competencies = [...competencyRows.entries()].map(([name, row]) => ({
    name,
    itemCount: Math.round(row.itemCount),
    responseCount: row.possible,
    correctCount: row.correct,
    mps: percentage(row.correct, row.possible),
    leastLearned:
      percentage(row.correct, row.possible) < thresholds.competencyMpsMin,
  })).sort((a, b) => a.mps - b.mps || a.name.localeCompare(b.name));

  return { attempts: attempts.length, mps, items, competencies };
}
