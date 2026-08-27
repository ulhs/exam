import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");
const adminClient = createClient(supabaseUrl, serviceRoleKey);
const allowedGrades = new Set(["7", "8", "9", "9-tle", "10"]);

function normalizeName(value: string) {
  return value.trim().toLocaleLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

async function readJson(bucket: string, path: string) {
  const { data, error } = await adminClient.storage.from(bucket).download(path);
  if (error) throw error;
  return JSON.parse(await data.text());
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

  const { grade, studentName } = await request.json();
  if (typeof grade !== "string" || !allowedGrades.has(grade) || typeof studentName !== "string") {
    return jsonResponse({ error: "Invalid self-check request" }, 400);
  }

  try {
    const storageGrade = `grade${grade}`;
    const roster = await readJson("student-data-private", `${storageGrade}/roster.json`);
    const student = roster.find((entry: { displayName?: string; active?: boolean }) =>
      entry.active !== false && normalizeName(entry.displayName ?? "") === normalizeName(studentName)
    );
    if (!student) return jsonResponse({ error: "Student could not be verified" }, 403);

    const [questions, answerKey] = await Promise.all([
      readJson("exam-content-private", `${storageGrade}/questions.json`),
      readJson("answer-keys-private", `${storageGrade}/answer-key.json`),
    ]);
    if (!Array.isArray(questions) || questions.length === 0 || !answerKey || typeof answerKey !== "object") {
      return jsonResponse({ error: "Self-check is unavailable" }, 503);
    }

    const { data: session, error: sessionError } = await adminClient
      .from("exam_sessions")
      .insert({
        user_id: user.id,
        grade,
        student_id: student.studentId,
        student_name: student.displayName,
        assessment_mode: "self-check",
      })
      .select("id")
      .single();
    if (sessionError) throw sessionError;

    return jsonResponse({
      sessionId: session.id,
      displayName: student.displayName,
      questions: questions.map((question: { id: string; question: string; options: string[] }) => ({
        id: question.id,
        q: question.question,
        a: question.options,
        correct: null,
        correctIdx: answerKey[question.id],
      })),
    });
  } catch (error) {
    console.error("self-check failed", error);
    return jsonResponse({ error: "Self-check could not be started" }, 500);
  }
});
