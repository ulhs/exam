import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type VerifiedStudent = {
  studentIdNumber: string;
  grade: string;
  section: string;
};

const studentSessionLifetimeMs = 8 * 60 * 60 * 1000;

export async function getVerifiedStudent(
  adminClient: SupabaseClient,
  userId: string,
  grade: string,
  section: string,
): Promise<VerifiedStudent | null> {
  const { data: session, error: sessionError } = await adminClient
    .from("student_auth_sessions")
    .select("student_id_number, grade, section, is_verified, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (sessionError) throw sessionError;
  if (!session || !session.is_verified || session.grade !== grade || session.section !== section) return null;
  if (Date.now() - Date.parse(session.updated_at) > studentSessionLifetimeMs) {
    const { error } = await adminClient.from("student_auth_sessions").delete().eq("user_id", userId);
    if (error) throw error;
    return null;
  }

  const { data: credential, error: credentialError } = await adminClient
    .from("student_credentials")
    .select("must_change_pin, grade, section, updated_at")
    .eq("student_id_number", session.student_id_number)
    .maybeSingle();
  if (credentialError) throw credentialError;
  if (!credential || credential.must_change_pin || credential.grade !== grade || credential.section !== section ||
      Date.parse(session.updated_at) < Date.parse(credential.updated_at)) {
    return null;
  }

  return {
    studentIdNumber: session.student_id_number,
    grade: session.grade,
    section: session.section,
  };
}