import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { examGrades, isValidExamSection } from "../_shared/exam-sections.ts";
import { hashStudentPin, isValidStudentPin, verifyStudentPin } from "../_shared/student-pin.ts";
import { readStudentIdNumber, resolveStudentIdNumber } from "../_shared/student-id-number.ts";
import { getActiveRosterStudent } from "../_shared/student-roster.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");

const adminClient = createClient(supabaseUrl, serviceRoleKey);
const allowedFailures = 5;
const attemptWindowMs = 15 * 60 * 1000;
const dummyPinHash = `pbkdf2-sha256$310000$${"A".repeat(22)}$${"A".repeat(43)}`;

async function findRosterStudent(grade: string, section: string, studentId: string) {
  return await getActiveRosterStudent(adminClient, studentId, grade, section);
}

async function isRateLimited(studentId: string, grade: string, section: string) {
  const { data, error } = await adminClient.from("student_pin_attempts")
    .select("failed_attempts, window_started_at, locked_until")
    .eq("student_id_number", studentId).eq("grade", grade).eq("section", section).maybeSingle();
  if (error) throw error;
  if (!data) return false;
  if (data.locked_until && Date.parse(data.locked_until) > Date.now()) return true;
  return data.failed_attempts >= allowedFailures && Date.now() - Date.parse(data.window_started_at) < attemptWindowMs;
}

async function recordFailedAttempt(studentId: string, grade: string, section: string) {
  const now = Date.now();
  const { data, error } = await adminClient.from("student_pin_attempts")
    .select("failed_attempts, window_started_at")
    .eq("student_id_number", studentId).eq("grade", grade).eq("section", section).maybeSingle();
  if (error) throw error;

  const windowIsCurrent = data && now - Date.parse(data.window_started_at) < attemptWindowMs;
  const failedAttempts = windowIsCurrent ? data.failed_attempts + 1 : 1;
  const lockedUntil = failedAttempts >= allowedFailures
    ? new Date(now + attemptWindowMs).toISOString()
    : null;
  const { error: upsertError } = await adminClient.from("student_pin_attempts").upsert({
    student_id_number: studentId,
    grade,
    section,
    failed_attempts: failedAttempts,
    window_started_at: windowIsCurrent ? data.window_started_at : new Date(now).toISOString(),
    locked_until: lockedUntil,
  }, { onConflict: "student_id,grade,section" });
  if (upsertError) throw upsertError;
}

async function clearFailedAttempts(studentId: string, grade: string, section: string) {
  const { error } = await adminClient.from("student_pin_attempts").delete()
    .eq("student_id_number", studentId).eq("grade", grade).eq("section", section);
  if (error) throw error;
}

async function authorizeRequest(request: Request) {
  const authorization = request.headers.get("Authorization");
  if (!authorization) return null;
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error } = await userClient.auth.getUser();
  return error || !user ? null : { user, userClient };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await authorizeRequest(request);
  if (!auth) return jsonResponse({ error: "Unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON" }, 400);
  }

  if (body.action === "logout") {
    const { error } = await adminClient.from("student_auth_sessions").delete().eq("user_id", auth.user.id);
    if (error) return jsonResponse({ error: "Student session could not be closed" }, 500);
    return jsonResponse({ ok: true });
  }

  if (body.action === "verify-pin") {
    const { error: revokeError } = await adminClient.from("student_auth_sessions").delete()
      .eq("user_id", auth.user.id);
    if (revokeError) return jsonResponse({ error: "Student sign-in is temporarily unavailable" }, 503);

    const requestedStudentId = readStudentIdNumber(body);
    if (!requestedStudentId ||
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" || !isValidExamSection(body.grade, body.section) ||
        !isValidStudentPin(body.pin)) {
      return jsonResponse({ error: "Enter your Student ID Number and 8-digit PIN" }, 400);
    }

    const grade = body.grade;
    const section = body.section;
    try {
      const studentId = await resolveStudentIdNumber(adminClient, requestedStudentId, grade, section);
      if (await isRateLimited(studentId, grade, section)) {
        return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 429);
      }

      const { data: credential, error } = await adminClient.from("student_credentials")
        .select("pin_hash, must_change_pin, grade, section")
        .eq("student_id_number", studentId).maybeSingle();
      if (error) throw error;
      const pinMatches = await verifyStudentPin(body.pin, credential?.pin_hash ?? dummyPinHash);
      if (!credential || credential.grade !== grade || credential.section !== section || !pinMatches) {
        if (credential && credential.grade === grade && credential.section === section) {
          await recordFailedAttempt(studentId, grade, section);
        }
        return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 401);
      }

      const student = await findRosterStudent(grade, section, studentId);
      if (!student) return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 401);

      await clearFailedAttempts(studentId, grade, section);
      const requiresPinChange = credential.must_change_pin;
      const { error: sessionError } = await adminClient.from("student_auth_sessions").upsert({
        user_id: auth.user.id,
        student_id_number: studentId,
        grade,
        section,
        is_verified: !requiresPinChange,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (sessionError) throw sessionError;

      return jsonResponse({
        ok: true,
        requiresPinChange,
        displayName: student.full_name,
      });
    } catch (error) {
      console.error("Student PIN verification failed", error);
      return jsonResponse({ error: "Student sign-in is temporarily unavailable" }, 503);
    }
  }

  if (body.action === "change-pin") {
    const requestedStudentId = readStudentIdNumber(body);
    if (typeof body.currentPin !== "string" || !isValidStudentPin(body.currentPin) ||
        !isValidStudentPin(body.newPin) || !requestedStudentId || body.newPin === body.currentPin) {
      return jsonResponse({ error: "Choose a new 8-digit PIN that differs from your Student ID Number and temporary PIN" }, 400);
    }

    try {
      const { data: session, error: sessionError } = await adminClient.from("student_auth_sessions")
        .select("student_id_number, grade, section, is_verified")
        .eq("user_id", auth.user.id).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.is_verified) {
        return jsonResponse({ error: "Sign in with your temporary PIN before changing it" }, 403);
      }
      const studentId = await resolveStudentIdNumber(
        adminClient,
        requestedStudentId,
        session.grade,
        session.section,
      );
      if (session.student_id_number !== studentId || body.newPin === studentId) {
        return jsonResponse({ error: "Sign in with your temporary PIN before changing it" }, 403);
      }
      if (await isRateLimited(session.student_id_number, session.grade, session.section)) {
        return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 429);
      }

      const { data: credential, error: credentialError } = await adminClient.from("student_credentials")
        .select("pin_hash, must_change_pin")
        .eq("student_id_number", session.student_id_number).maybeSingle();
      if (credentialError) throw credentialError;
      if (!credential?.must_change_pin || !await verifyStudentPin(body.currentPin, credential.pin_hash)) {
        await recordFailedAttempt(session.student_id_number, session.grade, session.section);
        return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 401);
      }

      const pinHash = await hashStudentPin(body.newPin);
      const { error: updateError } = await adminClient.from("student_credentials")
        .update({ pin_hash: pinHash, must_change_pin: false, updated_at: new Date().toISOString() })
        .eq("student_id_number", session.student_id_number);
      if (updateError) throw updateError;
      const { error: verifyError } = await adminClient.from("student_auth_sessions")
        .update({ is_verified: true, updated_at: new Date().toISOString() })
        .eq("user_id", auth.user.id);
      if (verifyError) throw verifyError;
      await clearFailedAttempts(session.student_id_number, session.grade, session.section);

      const student = await findRosterStudent(session.grade, session.section, session.student_id_number);
      if (!student) return jsonResponse({ error: "Student record is unavailable" }, 403);
      return jsonResponse({ ok: true, displayName: student.full_name });
    } catch (error) {
      console.error("Student PIN change failed", error);
      return jsonResponse({ error: "PIN could not be changed. Please try again." }, 500);
    }
  }

  return jsonResponse({ error: "Unknown student authentication action" }, 400);
});