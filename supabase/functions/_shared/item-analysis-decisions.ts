import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type ItemDecisionScope = "item" | "competency";
export type ItemDecisionAction =
  | "retain"
  | "revise"
  | "investigate_key"
  | "reteach_competency";

export type ItemDecisionInput = {
  contentVersion: string;
  targetType: ItemDecisionScope;
  targetId: string;
  decision: ItemDecisionAction;
  note: string | null;
};

export type ItemDecisionFilters = {
  grade: string;
  subjectCode: string;
  section: string;
  term: number;
  assessmentMode: string;
};

export type ItemDecisionRecord = {
  id: string;
  grade: string;
  subject_code: string;
  section: string;
  term: number;
  assessment_mode: string;
  content_version: string;
  target_type: ItemDecisionScope;
  target_id: string;
  target_label: string;
  decision: ItemDecisionAction;
  note: string | null;
  created_by: string;
  created_at: string;
};

const itemActions = new Set<ItemDecisionAction>([
  "retain",
  "revise",
  "investigate_key",
]);

export function parseItemDecisionInput(
  value: unknown,
): { input: ItemDecisionInput } | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "Provide a valid item-analysis decision" };
  }
  const body = value as Record<string, unknown>;
  const contentVersion = body.contentVersion;
  const targetType = body.targetType;
  const targetId = body.targetId;
  const decision = body.decision;
  const note = body.note;

  if (
    typeof contentVersion !== "string" ||
    !/^[0-9a-f]{64}$/.test(contentVersion) ||
    (targetType !== "item" && targetType !== "competency") ||
    typeof targetId !== "string" || !targetId.trim() ||
    targetId.length > 500 ||
    typeof decision !== "string" ||
    targetType === "item" &&
      !itemActions.has(decision as ItemDecisionAction) ||
    targetType === "competency" && decision !== "reteach_competency"
  ) {
    return { error: "Decision target, exam version, or action is invalid" };
  }
  if (
    note !== undefined && note !== null &&
    (typeof note !== "string" || note.length > 1000)
  ) {
    return { error: "Decision notes must be 1,000 characters or fewer" };
  }

  return {
    input: {
      contentVersion,
      targetType,
      targetId: targetId.trim(),
      decision: decision as ItemDecisionAction,
      note: typeof note === "string" ? note.trim() || null : null,
    },
  };
}

export async function listItemAnalysisDecisions(
  client: SupabaseClient,
  filters: ItemDecisionFilters,
): Promise<ItemDecisionRecord[]> {
  const pageSize = 1000;
  const maximumRows = 20000;
  const records: ItemDecisionRecord[] = [];

  for (let offset = 0;; offset += pageSize) {
    let query = client.from("teacher_item_analysis_decisions")
      .select(
        "id, grade, subject_code, section, term, assessment_mode, content_version, target_type, target_id, target_label, decision, note, created_by, created_at",
      )
      .eq("grade", filters.grade)
      .eq("subject_code", filters.subjectCode)
      .eq("term", filters.term)
      .eq("assessment_mode", filters.assessmentMode)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (filters.section !== "all") {
      query = query.eq("section", filters.section);
    }

    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as ItemDecisionRecord[];
    records.push(...page);
    if (records.length > maximumRows) {
      throw new Error(
        "Too many item-analysis decisions. Narrow the section filter.",
      );
    }
    if (page.length < pageSize) return records;
  }
}
