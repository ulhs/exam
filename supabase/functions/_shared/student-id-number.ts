import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type StudentIdFields = {
  student_id_number?: unknown;
  studentId?: unknown;
  student_id?: unknown;
};

export function readStudentIdNumber(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as StudentIdFields;
  const canonical = fields.student_id_number;
  const legacy = fields.studentId ?? fields.student_id;
  if (canonical !== undefined && legacy !== undefined &&
      (typeof canonical !== "string" || typeof legacy !== "string" ||
       canonical.trim() !== legacy.trim())) {
    return null;
  }
  const candidate = canonical !== undefined ? canonical : legacy;
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : null;
}

export async function resolveStudentIdNumber(
  client: SupabaseClient,
  candidate: string,
  grade: string,
  section: string,
): Promise<string> {
  const { data, error } = await client.from("student_id_aliases")
    .select("student_id_number")
    .eq("legacy_student_id", candidate)
    .eq("grade", grade)
    .eq("section", section)
    .maybeSingle();
  if (error) throw error;
  return data?.student_id_number ?? candidate;
}
