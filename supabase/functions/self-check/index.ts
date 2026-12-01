import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { examGrades, examStoragePrefix, isValidExamSection, legacyExamPaths } from "../_shared/exam-sections.ts";
import { getVerifiedStudent } from "../_shared/verified-student.ts";
import { readStudentIdNumber, resolveStudentIdNumber } from "../_shared/student-id-number.ts";
import { getActiveRosterStudent } from "../_shared/student-roster.ts";
import { parseSelfCheckContent, SelfCheckContentError } from "../_shared/self-check-content.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");
const adminClient = createClient(supabaseUrl, serviceRoleKey);

async function readJson(bucket: string, path: string, legacyPaths: string[] = []) {
  let { data, error } = await adminClient.storage.from(bucket).download(path);
  for (const legacyPath of legacyPaths) {
    if (!error) break;
    const fallback = await adminClient.storage.from(bucket).download(legacyPath);
    data = fallback.data;
    error = fallback.error;
  }
  if (error) {
    const status = "status" in error ? error.status : undefined;
    const statusCode = "statusCode" in error ? error.statusCode : undefined;
    if (status === 404 || statusCode === "404") {
      throw new SelfCheckContentError("missing");
    }
    throw error;
  }
  if (!data) throw new SelfCheckContentError("missing");
  const text = await data.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new SelfCheckContentError("invalid-json");
  }
}

function getErrorMetadata(error: unknown) {
  if (typeof error !== "object" || error === null) return {};
  const metadata: { code?: string; status?: number | string } = {};
  if ("code" in error && typeof error.code === "string") metadata.code = error.code;
  if ("status" in error && (typeof error.status === "number" || typeof error.status === "string")) {
    metadata.status = error.status;
  } else if ("statusCode" in error &&
      (typeof error.statusCode === "number" || typeof error.statusCode === "string")) {
    metadata.status = error.statusCode;
  }
  return metadata;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return jsonResponse({ error: "Unauthorized" }, 401);
  const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid self-check request" }, 400);
  }
  const { grade, subjectCode, section: requestedSection, term: requestedTerm } =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? body as Record<string, unknown>
      : {};
  const requestedStudentId = readStudentIdNumber(body);
  const section = requestedSection === undefined ? "general" : requestedSection;
  const term = requestedTerm === undefined ? 1 : requestedTerm;
  if (
    typeof grade !== "string" || !examGrades.has(grade) ||
    typeof subjectCode !== "string" ||
    typeof section !== "string" ||
    !isValidExamSection(grade, section) ||
    typeof term !== "number" || !Number.isInteger(term) ||
    ![1, 2, 3].includes(term) ||
    !requestedStudentId
  ) {
    return jsonResponse({ error: "Invalid self-check request" }, 400);
  }

  let stage = "student-id-resolution";
  try {
    const studentIdNumber = await resolveStudentIdNumber(
      adminClient,
      requestedStudentId,
      grade,
      section,
    );
    stage = "subject-lookup";
    const { data: subject, error: subjectError } = await adminClient.from("exam_subjects")
      .select("subject_code").eq("grade", grade).eq("subject_code", subjectCode)
      .eq("is_active", true).maybeSingle();
    if (subjectError) throw subjectError;
    if (!subject) return jsonResponse({ error: "Subject is not available for this grade" }, 400);

    stage = "student-session-verification";
    const verifiedStudent = await getVerifiedStudent(adminClient, user.id, grade, section);
    if (!verifiedStudent || verifiedStudent.studentIdNumber !== studentIdNumber) {
      return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 403);
    }

    const storageGrade = examStoragePrefix(grade, subjectCode, section);
    stage = "active-roster-lookup";
    const student = await getActiveRosterStudent(
      adminClient,
      verifiedStudent.studentIdNumber,
      grade,
      section,
    );
    if (!student) return jsonResponse({ error: "Student ID Number or PIN could not be verified" }, 403);

    const [questionsResult, answerKeyResult] = await Promise.allSettled([
      readJson(
        "exam-content-private",
        `${storageGrade}/term${term}/questions.json`,
        legacyExamPaths(grade, subjectCode, section, term, "questions.json"),
      ),
      readJson(
        "answer-keys-private",
        `${storageGrade}/term${term}/answer-key.json`,
        legacyExamPaths(grade, subjectCode, section, term, "answer-key.json"),
      ),
    ]);
    if (questionsResult.status === "rejected") {
      stage = "questions-download";
      throw questionsResult.reason;
    }
    if (answerKeyResult.status === "rejected") {
      stage = "answer-key-download";
      throw answerKeyResult.reason;
    }
    stage = "exam-content-validation";
    const content = parseSelfCheckContent(questionsResult.value, answerKeyResult.value);

    stage = "exam-session-insert";
    const { data: session, error: sessionError } = await adminClient
      .from("exam_sessions")
      .insert({
        user_id: user.id,
        grade,
        subject_code: subjectCode,
        section,
        term,
        student_id_number: verifiedStudent.studentIdNumber,
        student_name: student.full_name,
        assessment_mode: "self-check",
      })
      .select("id")
      .single();
    if (sessionError) throw sessionError;

    return jsonResponse({
      sessionId: session.id,
      displayName: student.full_name,
      questions: content.questions.map((question) => ({
        id: question.id,
        q: question.question,
        a: question.options,
        correct: null,
        correctIdx: content.answerKey[question.id],
      })),
    });
  } catch (error) {
    const requestId = crypto.randomUUID();
    console.error("self-check failed", {
      requestId,
      stage,
      contentFailure: error instanceof SelfCheckContentError ? error.failure : undefined,
      errorName: error instanceof Error ? error.name : "UnknownError",
      ...getErrorMetadata(error),
    });
    if (error instanceof SelfCheckContentError) {
      return jsonResponse({ error: "Self-check is unavailable", requestId }, 503);
    }
    return jsonResponse({ error: "Self-check could not be started", requestId }, 500);
  }
});
