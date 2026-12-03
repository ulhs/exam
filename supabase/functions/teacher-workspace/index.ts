import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  examGrades,
  examStoragePrefix,
  isValidExamSection,
} from "../_shared/exam-sections.ts";
import {
  readStudentIdNumber,
  resolveStudentIdNumber,
} from "../_shared/student-id-number.ts";
import {
  buildItemAnalysis,
  parseItemAnalysisThresholds,
} from "../_shared/item-analysis-report.ts";
import { examContentVersion } from "../_shared/exam-content-version.ts";
import { getStudentRoster } from "../_shared/student-roster.ts";
import {
  analyzeTosBlueprint,
  parseTosBlueprint,
  type TosBlueprint,
} from "../_shared/tos-blueprint.ts";
import {
  listItemAnalysisDecisions,
  parseItemDecisionInput,
} from "../_shared/item-analysis-decisions.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");

const adminClient = createClient(supabaseUrl, serviceRoleKey);
const allowedTerms = new Set([1, 2, 3]);
const encoder = new TextEncoder();
const maxPayloadBytes = 1_500_000;

type Question = {
  id: string;
  question: string;
  options: string[];
  competency?: string;
};
type ExamContent = {
  questions: Question[];
  answerKey: Record<string, unknown>;
  contentVersion: string;
};
type UploadTarget = {
  bucket: string;
  path: string;
  contents: string;
  blob?: Blob;
};

function validQuestions(value: unknown): value is Question[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const ids = new Set<string>();
  return value.every((question) => {
    if (!question || typeof question !== "object") return false;
    const item = question as Record<string, unknown>;
    if (
      typeof item.id !== "string" || !item.id.trim() ||
      item.id !== item.id.trim() || ids.has(item.id) ||
      typeof item.question !== "string" || !item.question.trim() ||
      !Array.isArray(item.options) || item.options.length < 2 ||
      !item.options.every((option) =>
        typeof option === "string" && option.trim()
      ) ||
      item.competency !== undefined &&
        (typeof item.competency !== "string" || !item.competency.trim() ||
          item.competency.length > 120)
    ) return false;
    ids.add(item.id);
    return true;
  });
}

function validAnswerKey(
  value: unknown,
  questions: Question[],
): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const answerKey = value as Record<string, unknown>;
  const questionById = new Map(
    questions.map((question) => [question.id, question]),
  );
  const ids = [...questionById.keys()];
  return Object.keys(answerKey).length === ids.length &&
    ids.every((id) =>
      Number.isInteger(answerKey[id]) &&
      (answerKey[id] as number) >= 0 &&
      (answerKey[id] as number) < questionById.get(id)!.options.length
    );
}

function examContentPath(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
) {
  return `${examStoragePrefix(grade, subjectCode, section)}/term${term}`;
}

function tosPath(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  contentVersion: string,
) {
  return `${
    examContentPath(grade, subjectCode, section, term)
  }/${contentVersion}/tos.json`;
}

async function readPrivateJson(bucket: string, path: string) {
  const { data, error } = await adminClient.storage.from(bucket).download(path);
  if (error?.statusCode === "404") return null;
  if (error) throw error;
  if (!data) throw new Error("Storage response did not include file content");
  return JSON.parse(await data.text()) as unknown;
}

async function currentExamContent(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
): Promise<ExamContent | null> {
  const prefix = examContentPath(grade, subjectCode, section, term);
  const [questionsValue, answerKeyValue] = await Promise.all([
    readPrivateJson("exam-content-private", `${prefix}/questions.json`),
    readPrivateJson("answer-keys-private", `${prefix}/answer-key.json`),
  ]);
  if (questionsValue === null || answerKeyValue === null) return null;
  if (!validQuestions(questionsValue)) {
    throw new Error("Current private questions file is invalid");
  }
  if (!validAnswerKey(answerKeyValue, questionsValue)) {
    throw new Error("Current private answer key is invalid");
  }
  return {
    questions: questionsValue,
    answerKey: answerKeyValue,
    contentVersion: await examContentVersion(questionsValue, answerKeyValue),
  };
}

function storedTosBlueprint(
  value: unknown,
  expectedVersion: string,
): TosBlueprint {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Stored TOS blueprint is invalid");
  }
  const stored = value as Record<string, unknown>;
  if (
    stored.contentVersion !== expectedVersion ||
    !Array.isArray(stored.itemMappings) ||
    !stored.itemMappings.every((mapping) =>
      mapping && typeof mapping === "object" &&
      typeof (mapping as Record<string, unknown>).questionId === "string"
    )
  ) {
    throw new Error("Stored TOS blueprint does not match its exam version");
  }
  const questionIds = stored.itemMappings.map((mapping) =>
    (mapping as Record<string, string>).questionId
  );
  const parsed = parseTosBlueprint(stored, questionIds);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.blueprint;
}

async function currentTosReport(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  contentVersion: string,
  competencyMpsMin: number,
  items: Awaited<
    ReturnType<typeof buildItemAnalysis>
  >["versions"][number]["items"],
) {
  const stored = await readPrivateJson(
    "tos-private",
    tosPath(grade, subjectCode, section, term, contentVersion),
  );
  if (stored === null) return null;
  const blueprint = storedTosBlueprint(stored, contentVersion);
  return analyzeTosBlueprint(blueprint, items, competencyMpsMin);
}

async function findDecisionTargetLabel(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  assessmentMode: string,
  contentVersion: string,
  targetType: "item" | "competency",
  targetId: string,
) {
  const parsedThresholds = parseItemAnalysisThresholds({});
  if ("error" in parsedThresholds) {
    throw new Error(parsedThresholds.error);
  }
  const report = await buildItemAnalysis(
    adminClient,
    grade,
    subjectCode,
    section,
    term,
    assessmentMode,
    parsedThresholds.thresholds,
  );
  const version = report.versions.find((item) =>
    item.version === contentVersion
  );
  if (!version) return null;

  if (targetType === "item") {
    const item = version.items.find((entry) => entry.questionId === targetId);
    return item?.questionId ?? null;
  }

  if (targetId.startsWith("topic:")) {
    const name = targetId.slice("topic:".length);
    return version.competencies.find((entry) => entry.name === name)?.name ??
      null;
  }
  if (targetId.startsWith("tos:")) {
    const tos = await currentTosReport(
      grade,
      subjectCode,
      section,
      term,
      contentVersion,
      parsedThresholds.thresholds.competencyMpsMin,
      version.items,
    );
    return tos?.competencies.find((entry) => `tos:${entry.id}` === targetId)
      ?.title ?? null;
  }
  return null;
}

async function isAdmin(userId: string) {
  const { data, error } = await adminClient.from("admin_users")
    .select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function hasAssignment(
  userId: string,
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
) {
  const { data, error } = await adminClient.from("teacher_assignments")
    .select("user_id").eq("user_id", userId).eq("grade", grade).eq(
      "subject_code",
      subjectCode,
    )
    .eq("section", section).eq("term", term).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function snapshot(bucket: string, path: string) {
  const { data, error } = await adminClient.storage.from(bucket).download(path);
  if (error && error.statusCode === "404") return null;
  if (error) throw error;
  return data;
}

async function restore(target: UploadTarget, previous: Blob | null) {
  const storage = adminClient.storage.from(target.bucket);
  if (previous) {
    const { error } = await storage.upload(target.path, previous, {
      upsert: true,
      contentType: "application/json",
    });
    if (error) throw error;
    return;
  }
  const { error } = await storage.remove([target.path]);
  if (error) throw error;
}

async function authorizedForAssignment(
  userId: string,
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
) {
  return await isAdmin(userId) ||
    await hasAssignment(userId, grade, subjectCode, section, term);
}

function validAssignment(
  grade: unknown,
  subjectCode: unknown,
  section: unknown,
  term: unknown,
) {
  return typeof grade === "string" && examGrades.has(grade) &&
    typeof subjectCode === "string" &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subjectCode) &&
    typeof section === "string" && isValidExamSection(grade, section) &&
    Number.isInteger(term) && allowedTerms.has(term as number);
}

async function rosterForAssignment(grade: string, section: string) {
  return await getStudentRoster(adminClient, grade, section);
}

async function writeVersionedTargets(
  targets: UploadTarget[],
  previous: Array<Blob | null>,
  assignment: {
    grade: string;
    subjectCode: string;
    section: string;
    term: number;
  },
  userId: string,
  userEmail: string | null,
  action: "upload" | "rollback",
) {
  const historyId = crypto.randomUUID();
  const versionRoot = `_history/${
    examStoragePrefix(
      assignment.grade,
      assignment.subjectCode,
      assignment.section,
    )
  }/term${assignment.term}/${historyId}`;
  const archivedPaths: string[] = [];
  let previousQuestionsPath: string | null = null;
  let previousAnswerKeyPath: string | null = null;
  let attempted = -1;

  try {
    for (let index = 0; index < targets.length; index += 1) {
      if (!previous[index]) continue;
      const target = targets[index];
      const isQuestions = target.bucket === "exam-content-private";
      const path = `${versionRoot}/${
        isQuestions ? "questions.json" : "answer-key.json"
      }`;
      const { error } = await adminClient.storage.from(target.bucket).upload(
        path,
        previous[index]!,
        {
          upsert: false,
          contentType: "application/json",
        },
      );
      if (error) throw error;
      archivedPaths.push(`${target.bucket}|${path}`);
      if (isQuestions) previousQuestionsPath = path;
      else previousAnswerKeyPath = path;
    }

    for (let index = 0; index < targets.length; index += 1) {
      attempted = index;
      const target = targets[index];
      const contents = target.blob ??
        new Blob([target.contents], { type: "application/json" });
      const { error } = await adminClient.storage.from(target.bucket).upload(
        target.path,
        contents,
        {
          upsert: true,
          contentType: "application/json",
          cacheControl: "0",
        },
      );
      if (error) throw error;
    }

    const { error: historyError } = await adminClient.from(
      "teacher_upload_history",
    ).insert({
      id: historyId,
      uploaded_by: userId,
      uploaded_by_email: userEmail,
      grade: assignment.grade,
      subject_code: assignment.subjectCode,
      section: assignment.section,
      term: assignment.term,
      action,
      previous_questions_path: previousQuestionsPath,
      previous_answer_key_path: previousAnswerKeyPath,
    });
    if (historyError) throw historyError;
    return historyId;
  } catch (error) {
    for (let index = attempted; index >= 0; index -= 1) {
      try {
        await restore(targets[index], previous[index]);
      } catch (restoreError) {
        console.error("Upload history rollback failed", restoreError);
      }
    }
    for (const archivedPath of archivedPaths) {
      const [bucket, path] = archivedPath.split("|", 2);
      const { error: removeError } = await adminClient.storage.from(bucket)
        .remove([path]);
      if (removeError) {
        console.error(
          "Could not remove incomplete upload-history object",
          removeError,
        );
      }
    }
    throw error;
  }
}

async function objectExists(bucket: string, objectPath: string) {
  const separator = objectPath.lastIndexOf("/");
  const folder = objectPath.slice(0, separator);
  const fileName = objectPath.slice(separator + 1);
  const { data, error } = await adminClient.storage.from(bucket).list(folder, {
    limit: 100,
    search: fileName,
  });
  if (error) throw error;
  return (data ?? []).some((object) => object.name === fileName);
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
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON" }, 400);
  }

  try {
    if (body.action === "list") {
      const [{ data, error }, { data: subjects, error: subjectsError }] =
        await Promise.all([
          adminClient.from("teacher_assignments")
            .select("grade, subject_code, section, term")
            .eq("user_id", user.id).order("grade").order("subject_code").order(
              "section",
            ).order("term"),
          adminClient.from("exam_subjects").select(
            "grade, subject_code, subject_name, is_active",
          ),
        ]);
      if (error) throw error;
      if (subjectsError) throw subjectsError;
      const subjectByKey = new Map((subjects ?? []).map((subject) => [
        `${subject.grade}|${subject.subject_code}`,
        subject,
      ]));
      const assignments = await Promise.all(
        (data ?? []).map(async (assignment) => {
          const subject = subjectByKey.get(
            `${assignment.grade}|${assignment.subject_code}`,
          );
          if (!subject?.is_active) return null;

          const examPrefix = `${
            examStoragePrefix(
              assignment.grade,
              assignment.subject_code,
              assignment.section,
            )
          }/term${assignment.term}`;
          const [questions, answerKey, rosterCount] = await Promise.all([
            objectExists(
              "exam-content-private",
              `${examPrefix}/questions.json`,
            ),
            objectExists(
              "answer-keys-private",
              `${examPrefix}/answer-key.json`,
            ),
            adminClient.from("student_roster").select("student_id_number", {
              count: "exact",
              head: true,
            })
              .eq("grade_level", assignment.grade).eq(
                "section",
                assignment.section,
              ).eq("active", true),
          ]);
          if (rosterCount.error) throw rosterCount.error;

          return {
            ...assignment,
            subject_name: subject.subject_name,
            readiness: {
              questions,
              answerKey,
              roster: (rosterCount.count ?? 0) > 0,
            },
          };
        }),
      );
      return jsonResponse({ assignments: assignments.filter(Boolean) });
    }

    if (
      body.action === "results" || body.action === "item-analysis" ||
      body.action === "save-tos" || body.action === "tos-template" ||
      body.action === "save-item-decision" || body.action === "roster" ||
      body.action === "history" ||
      body.action === "request-pin-reset" || body.action === "rollback"
    ) {
      const { grade, subjectCode, section, term } = body;
      if (!validAssignment(grade, subjectCode, section, term)) {
        return jsonResponse({
          error: "Choose a valid assigned grade, subject, section, and term",
        }, 400);
      }
      const assignmentGrade = grade as string;
      const assignmentSubject = subjectCode as string;
      const assignmentSection = section as string;
      const assignmentTerm = term as number;
      if (
        !await authorizedForAssignment(
          user.id,
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
        )
      ) {
        return jsonResponse({
          error: "You are not assigned to this class and term",
        }, 403);
      }

      if (body.action === "save-item-decision") {
        if (
          !await hasAssignment(
            user.id,
            assignmentGrade,
            assignmentSubject,
            assignmentSection,
            assignmentTerm,
          )
        ) {
          return jsonResponse({
            error:
              "Only a teacher assigned to this class and term can record a decision",
          }, 403);
        }
        if (!["official", "self-check"].includes(String(body.mode))) {
          return jsonResponse({
            error: "Choose Official or Self-Check mode",
          }, 400);
        }
        const parsed = parseItemDecisionInput(body);
        if ("error" in parsed) {
          return jsonResponse({ error: parsed.error }, 400);
        }
        const targetLabel = await findDecisionTargetLabel(
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
          String(body.mode),
          parsed.input.contentVersion,
          parsed.input.targetType,
          parsed.input.targetId,
        );
        if (!targetLabel) {
          return jsonResponse({
            error:
              "The decision target is not part of a complete logged exam version for this assignment",
          }, 404);
        }
        const { data, error } = await adminClient.from(
          "teacher_item_analysis_decisions",
        ).insert({
          grade: assignmentGrade,
          subject_code: assignmentSubject,
          section: assignmentSection,
          term: assignmentTerm,
          assessment_mode: String(body.mode),
          content_version: parsed.input.contentVersion,
          target_type: parsed.input.targetType,
          target_id: parsed.input.targetId,
          target_label: targetLabel,
          decision: parsed.input.decision,
          note: parsed.input.note,
          created_by: user.id,
        }).select(
          "id, grade, subject_code, section, term, assessment_mode, content_version, target_type, target_id, target_label, decision, note, created_by, created_at",
        ).single();
        if (error) throw error;
        return jsonResponse({ decision: data });
      }

      if (body.action === "tos-template") {
        const content = await currentExamContent(
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
        );
        if (!content) {
          return jsonResponse({
            error:
              "Upload the current questions and answer key before creating a TOS template",
          }, 409);
        }
        return jsonResponse({
          questionIds: content.questions.map((question) => question.id),
        });
      }

      if (body.action === "item-analysis") {
        if (!["official", "self-check"].includes(String(body.mode))) {
          return jsonResponse({
            error: "Choose Official or Self-Check mode",
          }, 400);
        }
        const parsedThresholds = parseItemAnalysisThresholds(body);
        if ("error" in parsedThresholds) {
          return jsonResponse({ error: parsedThresholds.error }, 400);
        }
        const report = await buildItemAnalysis(
          adminClient,
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
          String(body.mode),
          parsedThresholds.thresholds,
        );
        const versions = [];
        for (let offset = 0; offset < report.versions.length; offset += 10) {
          const batch = report.versions.slice(offset, offset + 10);
          versions.push(
            ...await Promise.all(batch.map(async (version) => ({
              ...version,
              tos: await currentTosReport(
                assignmentGrade,
                assignmentSubject,
                assignmentSection,
                assignmentTerm,
                version.version,
                parsedThresholds.thresholds.competencyMpsMin,
                version.items,
              ),
            }))),
          );
        }
        const activeContent = await currentExamContent(
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
        );
        const currentVersion = activeContent?.contentVersion ?? null;
        const currentVersionAnalysis = versions.find((version) =>
          version.version === currentVersion
        );
        const activeBlueprint = activeContent && currentVersionAnalysis
          ? currentVersionAnalysis.tos
          : activeContent
          ? await currentTosReport(
            assignmentGrade,
            assignmentSubject,
            assignmentSection,
            assignmentTerm,
            activeContent.contentVersion,
            parsedThresholds.thresholds.competencyMpsMin,
            [],
          )
          : null;
        const currentTos = activeContent
          ? {
            contentVersion: activeContent.contentVersion,
            blueprint: activeBlueprint,
          }
          : null;
        const decisions = await listItemAnalysisDecisions(adminClient, {
          grade: assignmentGrade,
          subjectCode: assignmentSubject,
          section: assignmentSection,
          term: assignmentTerm,
          assessmentMode: String(body.mode),
        });
        return jsonResponse({ ...report, versions, currentTos, decisions });
      }

      if (body.action === "save-tos") {
        if (body.approvedSourceConfirmed !== true) {
          return jsonResponse({
            error: "Confirm that the TOS is approved for this assignment",
          }, 400);
        }
        const payloadBytes =
          encoder.encode(JSON.stringify(body.tos)).byteLength;
        if (payloadBytes > maxPayloadBytes) {
          return jsonResponse({
            error: "TOS upload is too large; keep it under 1.5 MB",
          }, 413);
        }
        const content = await currentExamContent(
          assignmentGrade,
          assignmentSubject,
          assignmentSection,
          assignmentTerm,
        );
        if (!content) {
          return jsonResponse({
            error: "Upload the current questions and answer key before the TOS",
          }, 409);
        }
        const parsed = parseTosBlueprint(
          body.tos,
          content.questions.map((question) => question.id),
        );
        if ("error" in parsed) {
          return jsonResponse({ error: parsed.error }, 400);
        }
        const storedBlueprint = {
          ...parsed.blueprint,
          contentVersion: content.contentVersion,
          approvedSourceConfirmed: true,
        };
        const { error } = await adminClient.storage.from("tos-private").upload(
          tosPath(
            assignmentGrade,
            assignmentSubject,
            assignmentSection,
            assignmentTerm,
            content.contentVersion,
          ),
          new Blob([`${JSON.stringify(storedBlueprint, null, 2)}\n`], {
            type: "application/json",
          }),
          { upsert: true, contentType: "application/json" },
        );
        if (error) throw error;
        return jsonResponse({
          ok: true,
          contentVersion: content.contentVersion,
          sourceTitle: parsed.blueprint.sourceTitle,
          plannedItemCount: parsed.blueprint.competencies.reduce(
            (sum, competency) => sum + competency.plannedItemCount,
            0,
          ),
          mappedItemCount: parsed.blueprint.itemMappings.length,
        });
      }

      if (body.action === "results") {
        if (
          body.mode !== undefined &&
          !["official", "self-check", "all"].includes(String(body.mode))
        ) {
          return jsonResponse({ error: "Choose a valid assessment mode" }, 400);
        }
        let query = adminClient.from("exam_results")
          .select(
            "student_id_number, student_name, assessment_mode, score, total, submitted_at",
          )
          .eq("grade", assignmentGrade).eq("subject_code", assignmentSubject)
          .eq("section", assignmentSection).eq("term", assignmentTerm)
          .order("submitted_at", { ascending: false }).limit(1000);
        if (body.mode && body.mode !== "all") {
          query = query.eq("assessment_mode", body.mode);
        }
        const { data, error } = await query;
        if (error) throw error;
        return jsonResponse({
          results: (data ?? []).map((result) => ({
            ...result,
            student_id: result.student_id_number,
          })),
        });
      }

      if (body.action === "roster") {
        const roster = await rosterForAssignment(
          assignmentGrade,
          assignmentSection,
        );
        return jsonResponse({
          roster: roster.map((student) => ({
            student_id_number: student.student_id_number,
            studentId: student.student_id_number,
            displayName: student.full_name,
            active: student.active,
          })),
        });
      }

      if (body.action === "history") {
        const { data, error } = await adminClient.from("teacher_upload_history")
          .select(
            "id, action, previous_questions_path, previous_answer_key_path, created_at, uploaded_by_email",
          )
          .eq("grade", assignmentGrade).eq("subject_code", assignmentSubject)
          .eq("section", assignmentSection).eq("term", assignmentTerm)
          .order("created_at", { ascending: false }).limit(50);
        if (error) throw error;
        return jsonResponse({ history: data ?? [] });
      }

      if (body.action === "request-pin-reset") {
        const requestedStudentId = readStudentIdNumber(body);
        if (!requestedStudentId) {
          return jsonResponse({
            error: "Enter the student's Student ID Number",
          }, 400);
        }
        const studentIdNumber = await resolveStudentIdNumber(
          adminClient,
          requestedStudentId,
          assignmentGrade,
          assignmentSection,
        );
        const roster = await rosterForAssignment(
          assignmentGrade,
          assignmentSection,
        );
        const student = roster.find((entry) =>
          entry.active && entry.student_id_number === studentIdNumber
        );
        if (!student) {
          return jsonResponse({
            error: "Active student not found in this section roster",
          }, 404);
        }
        const { data: pending, error: pendingError } = await adminClient.from(
          "student_pin_reset_requests",
        )
          .select("id").eq("student_id_number", studentIdNumber).eq(
            "grade",
            assignmentGrade,
          )
          .eq("section", assignmentSection).eq("status", "pending")
          .maybeSingle();
        if (pendingError) throw pendingError;
        if (pending) return jsonResponse({ ok: true, alreadyPending: true });
        const { error } = await adminClient.from("student_pin_reset_requests")
          .insert({
            student_id_number: studentIdNumber,
            grade: assignmentGrade,
            section: assignmentSection,
            requested_by: user.id,
          });
        if (error?.code === "23505") {
          return jsonResponse({ ok: true, alreadyPending: true });
        }
        if (error) throw error;
        return jsonResponse({ ok: true, alreadyPending: false });
      }

      if (
        typeof body.historyId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(body.historyId)
      ) {
        return jsonResponse(
          { error: "Select a valid upload-history entry" },
          400,
        );
      }
      const { data: version, error: versionError } = await adminClient.from(
        "teacher_upload_history",
      )
        .select("id, previous_questions_path, previous_answer_key_path")
        .eq("id", body.historyId).eq("grade", assignmentGrade)
        .eq("subject_code", assignmentSubject).eq("section", assignmentSection)
        .eq("term", assignmentTerm).maybeSingle();
      if (versionError) throw versionError;
      if (
        !version?.previous_questions_path || !version.previous_answer_key_path
      ) {
        return jsonResponse({
          error: "This entry has no complete previous version to restore",
        }, 409);
      }

      const { data: activeSessions, error: sessionError } = await adminClient
        .from("exam_sessions")
        .select("id").eq("grade", assignmentGrade).eq(
          "subject_code",
          assignmentSubject,
        )
        .eq("section", assignmentSection).eq("term", assignmentTerm).is(
          "submitted_at",
          null,
        )
        .gte(
          "started_at",
          new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        ).limit(1);
      if (sessionError) throw sessionError;
      if (activeSessions?.length) {
        return jsonResponse({
          error:
            "Cannot restore exam files while a student has an unsubmitted attempt",
        }, 409);
      }

      const examPath = `${
        examStoragePrefix(assignmentGrade, assignmentSubject, assignmentSection)
      }/term${assignmentTerm}`;
      const targets: UploadTarget[] = [
        {
          bucket: "exam-content-private",
          path: `${examPath}/questions.json`,
          contents: "",
        },
        {
          bucket: "answer-keys-private",
          path: `${examPath}/answer-key.json`,
          contents: "",
        },
      ];
      const [
        previousQuestions,
        previousAnswerKey,
        restoredQuestions,
        restoredAnswerKey,
      ] = await Promise.all([
        snapshot(targets[0].bucket, targets[0].path),
        snapshot(targets[1].bucket, targets[1].path),
        adminClient.storage.from("exam-content-private").download(
          version.previous_questions_path,
        ),
        adminClient.storage.from("answer-keys-private").download(
          version.previous_answer_key_path,
        ),
      ]);
      if (
        restoredQuestions.error || restoredAnswerKey.error ||
        !restoredQuestions.data || !restoredAnswerKey.data
      ) {
        return jsonResponse({
          error: "The archived exam version is unavailable",
        }, 404);
      }
      targets[0].blob = restoredQuestions.data;
      targets[1].blob = restoredAnswerKey.data;
      await writeVersionedTargets(
        targets,
        [previousQuestions, previousAnswerKey],
        {
          grade: assignmentGrade,
          subjectCode: assignmentSubject,
          section: assignmentSection,
          term: assignmentTerm,
        },
        user.id,
        user.email ?? null,
        "rollback",
      );
      return jsonResponse({ ok: true });
    }

    if (
      body.action !== "upload" || typeof body.grade !== "string" ||
      !examGrades.has(body.grade) || typeof body.subjectCode !== "string" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subjectCode) ||
      typeof body.section !== "string" ||
      !isValidExamSection(body.grade, body.section) ||
      !Number.isInteger(body.term) ||
      !allowedTerms.has(body.term as number)
    ) {
      return jsonResponse({ error: "Invalid upload request" }, 400);
    }
    const grade = body.grade;
    const subjectCode = body.subjectCode;
    const section = body.section;
    const term = body.term as number;
    const { data: subject, error: subjectError } = await adminClient.from(
      "exam_subjects",
    )
      .select("grade").eq("grade", grade).eq("subject_code", subjectCode).eq(
        "is_active",
        true,
      ).maybeSingle();
    if (subjectError) throw subjectError;
    if (!subject) {
      return jsonResponse(
        { error: "Subject is not active for this grade" },
        400,
      );
    }
    const isAdministrator = await isAdmin(user.id);
    const isAllowed = isAdministrator ||
      await hasAssignment(user.id, grade, subjectCode, section, term);
    if (!isAllowed) {
      return jsonResponse({
        error: "You are not assigned to this grade, subject, section, and term",
      }, 403);
    }

    const payloadBytes = encoder.encode(JSON.stringify(body)).byteLength;
    if (payloadBytes > maxPayloadBytes) {
      return jsonResponse({
        error: "Combined upload is too large; keep it under 1.5 MB",
      }, 413);
    }
    if (!validQuestions(body.questions)) {
      return jsonResponse({
        error:
          "Questions must be a non-empty array with unique IDs, text, and at least two text options each",
      }, 400);
    }
    if (!validAnswerKey(body.answerKey, body.questions)) {
      return jsonResponse({
        error:
          "Answer key must contain one valid option index for every question ID",
      }, 400);
    }
    if (body.roster !== undefined) {
      return jsonResponse({
        error:
          "Shared section rosters must be managed in the admin roster tools",
      }, 400);
    }

    const { data: activeSessions, error: sessionsError } = await adminClient
      .from("exam_sessions")
      .select("id").eq("grade", grade).eq("subject_code", subjectCode)
      .eq("section", section).eq("term", term).is("submitted_at", null)
      .gte(
        "started_at",
        new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      ).limit(1);
    if (sessionsError) throw sessionsError;
    if (activeSessions?.length) {
      return jsonResponse({
        error:
          "This exam cannot be replaced while a student has an unsubmitted attempt",
      }, 409);
    }

    const storageGrade = examStoragePrefix(grade, subjectCode, section);
    const targets: UploadTarget[] = [
      {
        bucket: "answer-keys-private",
        path: `${storageGrade}/term${term}/answer-key.json`,
        contents: `${JSON.stringify(body.answerKey, null, 2)}\n`,
      },
      {
        bucket: "exam-content-private",
        path: `${storageGrade}/term${term}/questions.json`,
        contents: `${JSON.stringify(body.questions, null, 2)}\n`,
      },
    ];
    const backups = await Promise.all(
      targets.map((target) => snapshot(target.bucket, target.path)),
    );
    await writeVersionedTargets(
      targets,
      backups,
      { grade, subjectCode, section, term },
      user.id,
      user.email ?? null,
      "upload",
    );

    return jsonResponse({ ok: true });
  } catch (error) {
    console.error("teacher-workspace failed", error);
    if (
      ["item-analysis", "save-item-decision"].includes(String(body.action)) &&
      error instanceof Error &&
      error.message.startsWith("Too many ")
    ) {
      return jsonResponse({ error: error.message }, 413);
    }
    return jsonResponse({
      error: body.action === "item-analysis"
        ? "Item analysis could not be calculated"
        : body.action === "save-tos"
        ? "TOS upload could not be completed"
        : body.action === "save-item-decision"
        ? "Teacher decision could not be saved"
        : "Upload could not be completed",
    }, 500);
  }
});
