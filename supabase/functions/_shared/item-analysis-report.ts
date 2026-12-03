import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  type AnalysisAttempt,
  analyzeItems,
  type ItemAnalysisThresholds,
  type ItemResponse,
} from "./item-analysis.ts";

type AnalysisResultRow = {
  id: string;
  score: number;
  total: number;
  submitted_at: string;
};

type AnalysisItemRow = {
  result_id: string;
  question_id: string;
  content_version: string;
  question_text: string;
  competency: string | null;
  options: string[];
  correct_index: number;
  selected_index: number | null;
  is_correct: boolean;
};

const analysisPageSize = 1000;
const maxAnalysisResults = 20000;
const maxAnalysisItems = 1000000;

export function parseItemAnalysisThresholds(
  body: Record<string, unknown>,
): { thresholds: ItemAnalysisThresholds } | { error: string } {
  const difficultyMin = body.difficultyMin === undefined
    ? 30
    : body.difficultyMin;
  const difficultyMax = body.difficultyMax === undefined
    ? 80
    : body.difficultyMax;
  const discriminationMin = body.discriminationMin === undefined
    ? 0.2
    : body.discriminationMin;
  const competencyMpsMin = body.competencyMpsMin === undefined
    ? 75
    : body.competencyMpsMin;
  const groupSizeMin = body.groupSizeMin === undefined ? 5 : body.groupSizeMin;
  if (
    typeof difficultyMin !== "number" ||
    !Number.isFinite(difficultyMin) ||
    difficultyMin < 0 || difficultyMin > 100 ||
    typeof difficultyMax !== "number" ||
    !Number.isFinite(difficultyMax) ||
    difficultyMax < difficultyMin ||
    difficultyMax > 100 ||
    typeof discriminationMin !== "number" ||
    !Number.isFinite(discriminationMin) ||
    discriminationMin < 0 ||
    discriminationMin > 1 ||
    typeof competencyMpsMin !== "number" ||
    !Number.isFinite(competencyMpsMin) ||
    competencyMpsMin < 0 ||
    competencyMpsMin > 100 ||
    typeof groupSizeMin !== "number" ||
    !Number.isInteger(groupSizeMin) ||
    groupSizeMin < 1 || groupSizeMin > 50
  ) {
    return { error: "Provide valid item-analysis thresholds" };
  }
  return {
    thresholds: {
      difficultyMin,
      difficultyMax,
      discriminationMin,
      competencyMpsMin,
      groupSizeMin,
    },
  };
}

async function getAnalysisResults(
  client: SupabaseClient,
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  assessmentMode: string,
) {
  const rows: AnalysisResultRow[] = [];
  for (let offset = 0;; offset += analysisPageSize) {
    let query = client.from("exam_results")
      .select("id, score, total, submitted_at")
      .eq("grade", grade).eq("subject_code", subjectCode)
      .eq("term", term).eq("assessment_mode", assessmentMode)
      .order("submitted_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + analysisPageSize - 1);
    if (section !== "all") query = query.eq("section", section);
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as AnalysisResultRow[];
    rows.push(...page);
    if (rows.length > maxAnalysisResults) {
      throw new Error(
        "Too many results for one item-analysis report. Narrow the section filter.",
      );
    }
    if (page.length < analysisPageSize) return rows;
  }
}

async function getAnalysisItems(client: SupabaseClient, resultIds: string[]) {
  const rows: AnalysisItemRow[] = [];
  for (
    let batchOffset = 0;
    batchOffset < resultIds.length;
    batchOffset += 100
  ) {
    const batch = resultIds.slice(batchOffset, batchOffset + 100);
    for (let offset = 0;; offset += analysisPageSize) {
      const { data, error } = await client.from("exam_result_items")
        .select(
          "result_id, question_id, content_version, question_text, competency, options, correct_index, selected_index, is_correct",
        ).in("result_id", batch).order("result_id").order("question_id")
        .range(offset, offset + analysisPageSize - 1);
      if (error) throw error;
      const page = (data ?? []) as AnalysisItemRow[];
      rows.push(...page);
      if (rows.length > maxAnalysisItems) {
        throw new Error(
          "Too many item responses for one report. Narrow the filters.",
        );
      }
      if (page.length < analysisPageSize) break;
    }
  }
  return rows;
}

export async function buildItemAnalysis(
  client: SupabaseClient,
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  assessmentMode: string,
  thresholds: ItemAnalysisThresholds,
) {
  const results = await getAnalysisResults(
    client,
    grade,
    subjectCode,
    section,
    term,
    assessmentMode,
  );
  const itemRows = await getAnalysisItems(
    client,
    results.map((result) => result.id),
  );
  const rowsByResult = new Map<string, AnalysisItemRow[]>();
  for (const row of itemRows) {
    const current = rowsByResult.get(row.result_id);
    if (current) current.push(row);
    else rowsByResult.set(row.result_id, [row]);
  }

  const attemptsByVersion = new Map<string, AnalysisAttempt[]>();
  const timestampsByVersion = new Map<string, string[]>();
  for (const result of results) {
    const rows = rowsByResult.get(result.id) ?? [];
    if (rows.length !== result.total) continue;
    const contentVersion = rows[0]?.content_version;
    if (
      !contentVersion ||
      rows.some((row) => row.content_version !== contentVersion)
    ) continue;
    const questionIds = new Set(rows.map((row) => row.question_id));
    if (questionIds.size !== result.total) continue;
    if (
      rows.some((row) =>
        !Array.isArray(row.options) || !row.options.every((option) =>
          typeof option === "string"
        ) ||
        !Number.isInteger(row.correct_index) || row.correct_index < 0 ||
        row.correct_index >= row.options.length ||
        (row.selected_index !== null &&
          (!Number.isInteger(row.selected_index) || row.selected_index < 0 ||
            row.selected_index >= row.options.length)) ||
        row.is_correct !== (row.selected_index === row.correct_index)
      )
    ) continue;

    const attempt: AnalysisAttempt = {
      score: result.score,
      total: result.total,
      responses: rows.map((row): ItemResponse => ({
        questionId: row.question_id,
        questionText: row.question_text,
        competency: row.competency,
        options: row.options,
        correctIndex: row.correct_index,
        selectedIndex: row.selected_index,
        isCorrect: row.is_correct,
      })),
    };
    const versionAttempts = attemptsByVersion.get(contentVersion);
    if (versionAttempts) versionAttempts.push(attempt);
    else attemptsByVersion.set(contentVersion, [attempt]);
    const versionTimestamps = timestampsByVersion.get(contentVersion);
    if (versionTimestamps) versionTimestamps.push(result.submitted_at);
    else timestampsByVersion.set(contentVersion, [result.submitted_at]);
  }

  const validLoggedResults = [...attemptsByVersion.values()]
    .reduce((count, attempts) => count + attempts.length, 0);
  const versions = [...attemptsByVersion.entries()].map((
    [version, attempts],
  ) => {
    const timestamps = timestampsByVersion.get(version) ?? [];
    timestamps.sort((a, b) => Date.parse(a) - Date.parse(b));
    return {
      version,
      firstSubmittedAt: timestamps[0] ?? null,
      lastSubmittedAt: timestamps.at(-1) ?? null,
      ...analyzeItems(attempts, thresholds),
    };
  }).sort((a, b) =>
    Date.parse(a.firstSubmittedAt ?? "") - Date.parse(b.firstSubmittedAt ?? "")
  );

  const overallMps = results.length === 0
    ? null
    : results.reduce((sum, result) => sum + result.score / result.total, 0) /
      results.length * 100;
  return {
    resultCount: results.length,
    overallMps,
    validLoggedResults,
    unloggedResults: results.length - validLoggedResults,
    coveragePercentage: results.length === 0
      ? 0
      : validLoggedResults / results.length * 100,
    upperLowerGroupPercent: 27,
    thresholds,
    versions,
  };
}
