import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");
const adminClient = createClient(supabaseUrl, serviceRoleKey);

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

  const { sessionId, answers } = await request.json();
  if (typeof sessionId !== "string" || !Array.isArray(answers)) {
    return jsonResponse({ error: "Invalid submission" }, 400);
  }

  try {
    const { data: session, error: sessionError } = await adminClient
      .from("exam_sessions")
      .select("id, user_id, grade, student_id, student_name, assessment_mode, submitted_at")
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .single();
    if (sessionError || !session || session.submitted_at) {
      return jsonResponse({ error: "Invalid or already submitted session" }, 409);
    }

    const storageGrade = `grade${session.grade}`;
    const [questions, answerKey] = await Promise.all([
      readJson("exam-content-private", `${storageGrade}/questions.json`),
      readJson("answer-keys-private", `${storageGrade}/answer-key.json`),
    ]);
    if (!Array.isArray(questions) || !answerKey || typeof answerKey !== "object") {
      return jsonResponse({ error: "Exam is unavailable" }, 503);
    }

    const submitted = new Map<string, number>();
    for (const answer of answers) {
      if (typeof answer?.questionId !== "string" || !Number.isInteger(answer.selectedIndex)) {
        return jsonResponse({ error: "Invalid answer format" }, 400);
      }
      if (submitted.has(answer.questionId)) {
        return jsonResponse({ error: "Duplicate answer" }, 400);
      }
      submitted.set(answer.questionId, answer.selectedIndex);
    }

    let score = 0;
    for (const question of questions) {
      const selectedIndex = submitted.get(question.id);
      const correctIndex = answerKey[question.id];
      if (!Array.isArray(question.options) || !Number.isInteger(correctIndex) ||
          correctIndex < 0 || correctIndex >= question.options.length) {
        return jsonResponse({ error: "Invalid answer key" }, 500);
      }
      if (selectedIndex === correctIndex) score += 1;
    }

    const { error: resultError } = await adminClient.from("exam_results").insert({
      session_id: session.id,
      user_id: user.id,
      grade: session.grade,
      student_id: session.student_id,
      student_name: session.student_name,
      assessment_mode: session.assessment_mode,
      score,
      total: questions.length,
    });
    if (resultError) throw resultError;

    const { error: updateError } = await adminClient
      .from("exam_sessions")
      .update({ submitted_at: new Date().toISOString() })
      .eq("id", session.id)
      .eq("user_id", user.id);
    if (updateError) throw updateError;

    return jsonResponse({ score, total: questions.length });
  } catch (error) {
    console.error("submit-exam failed", error);
    return jsonResponse({ error: "Submission could not be recorded" }, 500);
  }
});
