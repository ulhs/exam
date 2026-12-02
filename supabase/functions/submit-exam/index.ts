import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  examStoragePrefix,
  legacyExamPaths,
} from "../_shared/exam-sections.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");
const adminClient = createClient(supabaseUrl, serviceRoleKey);

async function readJson(
  bucket: string,
  path: string,
  legacyPaths: string[] = [],
) {
  let { data, error } = await adminClient.storage.from(bucket).download(path);
  for (const legacyPath of legacyPaths) {
    if (!error) break;
    const fallback = await adminClient.storage.from(bucket).download(
      legacyPath,
    );
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw error;
  if (!data) throw new Error("Storage response did not include file content");
  return JSON.parse(await data.text());
}

async function contentVersion(
  questions: unknown[],
  answerKey: Record<string, unknown>,
) {
  const content = JSON.stringify({ questions, answerKey });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(content),
  );
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return jsonResponse({ error: "Unauthorized" }, 401);
  const userClient = createClient(
    supabaseUrl,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    {
      global: { headers: { Authorization: authHeader } },
    },
  );
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  const { sessionId, answers } = await request.json();
  if (typeof sessionId !== "string" || !Array.isArray(answers)) {
    return jsonResponse({ error: "Invalid submission" }, 400);
  }

  try {
    const { data: session, error: sessionError } = await adminClient
      .from("exam_sessions")
      .select(
        "id, user_id, grade, subject_code, section, term, student_id_number, student_name, assessment_mode, submitted_at",
      )
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .single();
    if (sessionError || !session || session.submitted_at) {
      return jsonResponse(
        { error: "Invalid or already submitted session" },
        409,
      );
    }

    const storageGrade = examStoragePrefix(
      session.grade,
      session.subject_code,
      session.section,
    );
    const [questions, answerKey] = await Promise.all([
      readJson(
        "exam-content-private",
        `${storageGrade}/term${session.term}/questions.json`,
        legacyExamPaths(
          session.grade,
          session.subject_code,
          session.section,
          session.term,
          "questions.json",
        ),
      ),
      readJson(
        "answer-keys-private",
        `${storageGrade}/term${session.term}/answer-key.json`,
        legacyExamPaths(
          session.grade,
          session.subject_code,
          session.section,
          session.term,
          "answer-key.json",
        ),
      ),
    ]);
    if (
      !Array.isArray(questions) || !answerKey ||
      typeof answerKey !== "object" || Array.isArray(answerKey)
    ) {
      return jsonResponse({ error: "Exam is unavailable" }, 503);
    }

    const questionIds = new Set<string>();
    for (const question of questions) {
      if (
        !question || typeof question !== "object" ||
        typeof question.id !== "string" || !question.id.trim() ||
        typeof question.question !== "string" || !question.question.trim() ||
        !Array.isArray(question.options) ||
        question.options.length < 2 ||
        !question.options.every((option: unknown) =>
          typeof option === "string"
        ) ||
        question.competency !== undefined &&
          (typeof question.competency !== "string" ||
            !question.competency.trim() ||
            question.competency.length > 120)
      ) {
        return jsonResponse({ error: "Exam is unavailable" }, 503);
      }
      if (questionIds.has(question.id)) {
        return jsonResponse(
          { error: "Exam contains duplicate question IDs" },
          503,
        );
      }
      questionIds.add(question.id);
      const correctIndex = answerKey[question.id];
      if (
        !Number.isInteger(correctIndex) || correctIndex < 0 ||
        correctIndex >= question.options.length
      ) {
        return jsonResponse({ error: "Invalid answer key" }, 500);
      }
    }
    if (
      questions.length === 0 ||
      Object.keys(answerKey).length !== questions.length
    ) {
      return jsonResponse({ error: "Exam is unavailable" }, 503);
    }

    const submitted = new Map<string, number>();
    for (const answer of answers) {
      if (
        typeof answer?.questionId !== "string" ||
        !Number.isInteger(answer.selectedIndex)
      ) {
        return jsonResponse({ error: "Invalid answer format" }, 400);
      }
      if (!questionIds.has(answer.questionId)) {
        return jsonResponse({
          error: "Submission contains an unknown question",
        }, 400);
      }
      if (submitted.has(answer.questionId)) {
        return jsonResponse({ error: "Duplicate answer" }, 400);
      }
      const question = questions.find((item: { id: string }) =>
        item.id === answer.questionId
      );
      if (
        answer.selectedIndex < 0 ||
        answer.selectedIndex >= question.options.length
      ) {
        return jsonResponse({ error: "Selected option is out of range" }, 400);
      }
      submitted.set(answer.questionId, answer.selectedIndex);
    }

    let score = 0;
    const itemResponses = questions.map((question: {
      id: string;
      question: string;
      options: string[];
      competency?: unknown;
    }) => {
      const selectedIndex = submitted.get(question.id) ?? null;
      const correctIndex = answerKey[question.id] as number;
      const isCorrect = selectedIndex === correctIndex;
      if (isCorrect) score += 1;
      return {
        question_id: question.id,
        question_text: question.question,
        competency: typeof question.competency === "string"
          ? question.competency
          : null,
        options: question.options,
        correct_index: correctIndex,
        selected_index: selectedIndex,
        is_correct: isCorrect,
      };
    });
    const { error: resultError } = await adminClient.rpc(
      "record_exam_result_with_items",
      {
        p_session_id: session.id,
        p_user_id: user.id,
        p_score: score,
        p_total: questions.length,
        p_content_version: await contentVersion(questions, answerKey),
        p_item_responses: itemResponses,
      },
    );
    if (resultError) throw resultError;

    return jsonResponse({ score, total: questions.length });
  } catch (error) {
    console.error("submit-exam failed", error);
    return jsonResponse({ error: "Submission could not be recorded" }, 500);
  }
});
