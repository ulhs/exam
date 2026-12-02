import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { examGrades, isValidExamSection } from "../_shared/exam-sections.ts";
import {
  generateTemporaryPin,
  hashStudentPin,
} from "../_shared/student-pin.ts";
import {
  readStudentIdNumber,
  resolveStudentIdNumber,
} from "../_shared/student-id-number.ts";
import {
  getActiveRosterStudent,
  getStudentRoster,
  parseStudentRosterCsv,
} from "../_shared/student-roster.ts";
import {
  type AnalysisAttempt,
  analyzeItems,
  type ItemAnalysisThresholds,
  type ItemResponse,
} from "../_shared/item-analysis.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceRoleKey = Deno.env.get("EXAM_SERVICE_KEY") ??
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceRoleKey) throw new Error("Missing service-role key configuration");

const adminClient = createClient(supabaseUrl, serviceRoleKey);
const userClientFor = (authorization: string) =>
  createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  });

async function isAdmin(userId: string) {
  const { data, error } = await adminClient.from("admin_users")
    .select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function findAuthUser(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) throw error;
    const match = data.users.find((user) =>
      user.email?.toLowerCase() === normalizedEmail
    );
    if (match) return match;
    if (data.users.length < perPage) return null;
  }
  return null;
}

async function findAssignedUserIds() {
  const { data, error } = await adminClient.from("teacher_assignments").select(
    "user_id",
  );
  if (error) throw error;
  return new Set((data ?? []).map((assignment) => assignment.user_id));
}

async function listAdminData() {
  const [
    { data: subjects, error: subjectsError },
    { data: assignments, error: assignmentsError },
    assignedIds,
  ] = await Promise.all([
    adminClient.from("exam_subjects").select(
      "grade, subject_code, subject_name, is_active, sort_order",
    )
      .order("grade").order("sort_order").order("subject_name"),
    adminClient.from("teacher_assignments")
      .select("user_id, grade, subject_code, section, term").order("grade")
      .order("subject_code")
      .order("section").order("term"),
    findAssignedUserIds(),
  ]);
  if (subjectsError) throw subjectsError;
  if (assignmentsError) throw assignmentsError;

  const usersById = new Map<string, string>();
  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) throw error;
    data.users.forEach((user) => {
      if (user.email && assignedIds.has(user.id)) {
        usersById.set(user.id, user.email);
      }
    });
    if (data.users.length < perPage || usersById.size >= assignedIds.size) {
      break;
    }
  }

  const subjectNames = new Map((subjects ?? []).map((subject) => [
    `${subject.grade}|${subject.subject_code}`,
    subject.subject_name,
  ]));
  return {
    subjects: subjects ?? [],
    assignments: (assignments ?? []).map((assignment) => ({
      ...assignment,
      email: usersById.get(assignment.user_id) ?? "Unknown account",
      subject_name:
        subjectNames.get(`${assignment.grade}|${assignment.subject_code}`) ??
          assignment.subject_code,
    })),
  };
}

async function getRosterStudent(
  grade: string,
  section: string,
  studentId: string,
) {
  return await getActiveRosterStudent(adminClient, studentId, grade, section);
}

async function resetStudentPin(
  grade: string,
  section: string,
  studentId: string,
  adminUserId: string,
  requestId?: string,
) {
  studentId = await resolveStudentIdNumber(
    adminClient,
    studentId,
    grade,
    section,
  );
  const student = await getRosterStudent(grade, section, studentId);
  if (!student) return null;

  let temporaryPin = generateTemporaryPin();
  while (temporaryPin === studentId) temporaryPin = generateTemporaryPin();
  const pinHash = await hashStudentPin(temporaryPin);
  const { data: reset, error } = await adminClient.rpc("reset_student_pin", {
    p_student_id_number: studentId,
    p_grade: grade,
    p_section: section,
    p_pin_hash: pinHash,
    p_admin_user_id: adminUserId,
    p_request_id: requestId ?? null,
  });
  if (error) throw error;
  if (!reset) return null;
  return {
    student_id_number: studentId,
    studentId,
    displayName: student.full_name,
    temporaryPin,
  };
}

async function mapInBatches<T, R>(
  values: T[],
  batchSize: number,
  mapper: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let offset = 0; offset < values.length; offset += batchSize) {
    const batch = values.slice(offset, offset + batchSize);
    results.push(...await Promise.all(batch.map(mapper)));
  }
  return results;
}

async function getAllRosterRows() {
  const pageSize = 1000;
  const rows = [];
  for (let offset = 0;; offset += pageSize) {
    const { data, error } = await adminClient.from("student_roster")
      .select("student_id_number, active")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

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

async function getAnalysisResults(
  grade: string,
  subjectCode: string,
  section: string,
  term: number,
  assessmentMode: string,
) {
  const rows: AnalysisResultRow[] = [];
  for (let offset = 0;; offset += analysisPageSize) {
    let query = adminClient.from("exam_results")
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

async function getAnalysisItems(resultIds: string[]) {
  const rows: AnalysisItemRow[] = [];
  for (
    let batchOffset = 0;
    batchOffset < resultIds.length;
    batchOffset += 100
  ) {
    const batch = resultIds.slice(batchOffset, batchOffset + 100);
    for (let offset = 0;; offset += analysisPageSize) {
      const { data, error } = await adminClient.from("exam_result_items")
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

function parseItemAnalysisThresholds(body: Record<string, unknown>):
  | { thresholds: ItemAnalysisThresholds }
  | { error: string } {
  const values = {
    difficultyMin: body.difficultyMin === undefined ? 30 : body.difficultyMin,
    difficultyMax: body.difficultyMax === undefined ? 80 : body.difficultyMax,
    discriminationMin: body.discriminationMin === undefined
      ? 0.2
      : body.discriminationMin,
    competencyMpsMin: body.competencyMpsMin === undefined
      ? 75
      : body.competencyMpsMin,
    groupSizeMin: body.groupSizeMin === undefined ? 5 : body.groupSizeMin,
  };
  if (
    typeof values.difficultyMin !== "number" ||
    !Number.isFinite(values.difficultyMin) ||
    values.difficultyMin < 0 || values.difficultyMin > 100 ||
    typeof values.difficultyMax !== "number" ||
    !Number.isFinite(values.difficultyMax) ||
    values.difficultyMax < values.difficultyMin ||
    values.difficultyMax > 100 ||
    typeof values.discriminationMin !== "number" ||
    !Number.isFinite(values.discriminationMin) ||
    values.discriminationMin < 0 ||
    values.discriminationMin > 1 ||
    typeof values.competencyMpsMin !== "number" ||
    !Number.isFinite(values.competencyMpsMin) ||
    values.competencyMpsMin < 0 ||
    values.competencyMpsMin > 100 ||
    typeof values.groupSizeMin !== "number" ||
    !Number.isInteger(values.groupSizeMin) ||
    values.groupSizeMin < 1 || values.groupSizeMin > 50
  ) {
    return { error: "Provide valid item-analysis thresholds" };
  }
  return { thresholds: values as ItemAnalysisThresholds };
}

async function buildItemAnalysis(
  results: AnalysisResultRow[],
  thresholds: ItemAnalysisThresholds,
) {
  const itemRows = await getAnalysisItems(results.map((result) => result.id));
  const rowsByResult = new Map<string, AnalysisItemRow[]>();
  for (const row of itemRows) {
    const current = rowsByResult.get(row.result_id);
    if (current) current.push(row);
    else rowsByResult.set(row.result_id, [row]);
  }

  const attemptsByVersion = new Map<string, AnalysisAttempt[]>();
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
  }

  const validLoggedResults = [...attemptsByVersion.values()]
    .reduce((count, attempts) => count + attempts.length, 0);
  const versions = [...attemptsByVersion.entries()].map((
    [version, attempts],
  ) => ({
    version,
    ...analyzeItems(attempts, thresholds),
  })).sort((a, b) => a.version.localeCompare(b.version));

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

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization) return jsonResponse({ error: "Unauthorized" }, 401);
  const userClient = userClientFor(authorization);
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON" }, 400);
  }

  try {
    if (!await isAdmin(user.id)) {
      return jsonResponse({ error: "Administrator access required" }, 403);
    }

    if (body.action === "list") return jsonResponse(await listAdminData());

    if (body.action === "item-analysis-subjects") {
      if (typeof body.grade !== "string" || !examGrades.has(body.grade)) {
        return jsonResponse({ error: "Choose a valid grade" }, 400);
      }
      const { data, error } = await adminClient.from("exam_subjects")
        .select("grade, subject_code, subject_name, is_active, sort_order")
        .eq("grade", body.grade).order("sort_order").order("subject_name");
      if (error) throw error;
      return jsonResponse({ subjects: data ?? [] });
    }

    if (body.action === "item-analysis") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.subjectCode !== "string" ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subjectCode) ||
        typeof body.section !== "string" ||
        (body.section !== "all" &&
          !isValidExamSection(body.grade, body.section)) ||
        typeof body.term !== "number" || !Number.isInteger(body.term) ||
        ![1, 2, 3].includes(body.term) ||
        !["official", "self-check"].includes(String(body.assessmentMode))
      ) {
        return jsonResponse({
          error:
            "Choose a valid grade, subject, section, term, and assessment mode",
        }, 400);
      }
      const parsedThresholds = parseItemAnalysisThresholds(body);
      if ("error" in parsedThresholds) {
        return jsonResponse({ error: parsedThresholds.error }, 400);
      }

      const { data: subject, error: subjectError } = await adminClient.from(
        "exam_subjects",
      )
        .select("subject_name").eq("grade", body.grade).eq(
          "subject_code",
          body.subjectCode,
        ).maybeSingle();
      if (subjectError) throw subjectError;
      if (!subject) {
        return jsonResponse({
          error: "Subject is not available for this grade",
        }, 404);
      }

      const results = await getAnalysisResults(
        body.grade,
        body.subjectCode,
        body.section,
        body.term,
        String(body.assessmentMode),
      );
      return jsonResponse({
        ...await buildItemAnalysis(results, parsedThresholds.thresholds),
        subjectName: subject.subject_name,
      });
    }

    if (body.action === "roster") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section)
      ) {
        return jsonResponse({ error: "Choose a valid grade and section" }, 400);
      }
      const roster = await getStudentRoster(
        adminClient,
        body.grade,
        body.section,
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

    if (
      body.action === "preview-roster-csv" ||
      body.action === "import-roster-csv"
    ) {
      if (typeof body.csv !== "string") {
        return jsonResponse({ error: "Upload a CSV file to continue" }, 400);
      }
      let students: ReturnType<typeof parseStudentRosterCsv>;
      try {
        students = parseStudentRosterCsv(body.csv);
      } catch (error) {
        return jsonResponse({
          error: error instanceof Error
            ? error.message
            : "CSV validation failed",
        }, 400);
      }

      if (body.action === "preview-roster-csv") {
        const existing = await getAllRosterRows();
        const existingById = new Map(
          existing.map((student) => [student.student_id_number, student]),
        );
        const incomingIds = new Set(
          students.map((student) => student.student_id_number),
        );
        const insertedRows = students.filter((student) =>
          !existingById.has(student.student_id_number)
        ).length;
        const updatedRows = students.length - insertedRows;
        const deactivatedRows = existing.filter((student) =>
          student.active && !incomingIds.has(student.student_id_number)
        ).length;
        return jsonResponse({
          sourceRows: students.length,
          insertedRows,
          updatedRows,
          deactivatedRows,
          inactiveInSource: students.filter((student) =>
            !student.active
          ).length,
        });
      }

      const { data, error } = await adminClient.rpc("import_student_roster", {
        p_rows: students,
        p_imported_by: user.id,
      });
      if (error) {
        if (
          error.code.startsWith("22") || error.code.startsWith("23") ||
          error.code === "P0001"
        ) {
          return jsonResponse({ error: error.message }, 400);
        }
        throw error;
      }
      return jsonResponse(data);
    }

    if (body.action === "list-pin-reset-requests") {
      const { data, error } = await adminClient.from(
        "student_pin_reset_requests",
      )
        .select(
          "id, student_id_number, student_id, grade, section, requested_at, requested_by",
        )
        .eq("status", "pending").order("requested_at").limit(200);
      if (error) throw error;
      return jsonResponse({ requests: data ?? [] });
    }

    if (body.action === "resolve-pin-reset-request") {
      if (
        typeof body.requestId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(body.requestId) ||
        !["reset", "dismiss"].includes(String(body.decision))
      ) {
        return jsonResponse({
          error: "Choose a valid reset request and action",
        }, 400);
      }
      const { data: resetRequest, error: requestError } = await adminClient
        .from("student_pin_reset_requests")
        .select("id, student_id_number, student_id, grade, section")
        .eq("id", body.requestId).eq("status", "pending").maybeSingle();
      if (requestError) throw requestError;
      if (!resetRequest) {
        return jsonResponse(
          { error: "This request is no longer pending" },
          404,
        );
      }

      if (body.decision === "dismiss") {
        const { error } = await adminClient.from("student_pin_reset_requests")
          .update({
            status: "dismissed",
            resolved_at: new Date().toISOString(),
            resolved_by: user.id,
          }).eq("id", resetRequest.id).eq("status", "pending");
        if (error) throw error;
        return jsonResponse({ ok: true, dismissed: true });
      }

      const reset = await resetStudentPin(
        resetRequest.grade,
        resetRequest.section,
        resetRequest.student_id_number,
        user.id,
        resetRequest.id,
      );
      if (!reset) {
        return jsonResponse({
          error:
            "Student is no longer active or this request is no longer pending",
        }, 409);
      }
      return jsonResponse({ ...reset, requestResolved: true });
    }

    if (body.action === "preview-section-pin-reset") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section) ||
        body.section === "general"
      ) {
        return jsonResponse(
          { error: "Choose a valid grade and named section" },
          400,
        );
      }

      const activeStudents = await getStudentRoster(
        adminClient,
        body.grade,
        body.section,
        true,
      );
      if (activeStudents.length === 0) {
        return jsonResponse({
          error: "The selected section has no active students",
        }, 404);
      }
      return jsonResponse({
        activeStudentCount: activeStudents.length,
        studentIds: activeStudents.map((student) => student.student_id_number),
      });
    }

    if (body.action === "reset-section-pins") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section) ||
        body.section === "general" || !Array.isArray(body.studentIds) ||
        body.studentIds.length < 1 || body.studentIds.length > 5000 ||
        !body.studentIds.every((studentId) =>
          typeof studentId === "string" && studentId.trim() === studentId &&
          studentId.length > 0
        )
      ) {
        return jsonResponse({
          error: "Choose a valid grade, named section, and roster preview",
        }, 400);
      }

      const activeStudents = await getStudentRoster(
        adminClient,
        body.grade,
        body.section,
        true,
      );
      const previewIds = new Set(body.studentIds as string[]);
      const currentIds = new Set(
        activeStudents.map((student) => student.student_id_number),
      );
      if (
        activeStudents.length === 0 ||
        previewIds.size !== body.studentIds.length ||
        previewIds.size !== currentIds.size ||
        [...previewIds].some((studentId) => !currentIds.has(studentId))
      ) {
        return jsonResponse({
          error:
            "The active roster changed after preview. Refresh the section count and confirm the reset again.",
        }, 409);
      }

      const prepared = await mapInBatches(
        activeStudents,
        8,
        async (student) => {
          let temporaryPin = generateTemporaryPin();
          while (temporaryPin === student.student_id_number) {
            temporaryPin = generateTemporaryPin();
          }
          return {
            student_id_number: student.student_id_number,
            displayName: student.full_name,
            temporaryPin,
            pinHash: await hashStudentPin(temporaryPin),
          };
        },
      );

      const { data: resetCount, error: resetError } = await adminClient.rpc(
        "reset_section_student_pins",
        {
          p_grade: body.grade,
          p_section: body.section,
          p_credentials: prepared.map(({ student_id_number, pinHash }) => ({
            student_id_number,
            pin_hash: pinHash,
          })),
          p_admin_user_id: user.id,
        },
      );
      if (resetError) {
        if (
          resetError.code === "P0001" &&
          /active roster changed/.test(resetError.message)
        ) {
          return jsonResponse({
            error:
              "The active roster changed during reset. No PINs were changed; refresh and try again.",
          }, 409);
        }
        throw resetError;
      }
      if (resetCount !== activeStudents.length) {
        throw new Error(
          "Section PIN reset returned an unexpected student count",
        );
      }

      return jsonResponse({
        resetCount,
        temporaryPins: prepared.map((
          { student_id_number, displayName, temporaryPin },
        ) => ({
          student_id_number,
          studentId: student_id_number,
          displayName,
          temporaryPin,
        })),
      });
    }

    if (body.action === "initialize-section-pins") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section)
      ) {
        return jsonResponse({ error: "Choose a valid grade and section" }, 400);
      }

      const activeStudents = await getStudentRoster(
        adminClient,
        body.grade,
        body.section,
        true,
      );
      if (activeStudents.length === 0) {
        return jsonResponse({
          error: "The selected section has no active students",
        }, 404);
      }
      const uniqueStudentIds = activeStudents.map((student) =>
        student.student_id_number
      );

      const { data: existing, error: existingError } = await adminClient.from(
        "student_credentials",
      )
        .select("student_id_number").in("student_id_number", uniqueStudentIds);
      if (existingError) throw existingError;
      const existingIds = new Set(
        (existing ?? []).map((credential) => credential.student_id_number),
      );
      const missingStudents = activeStudents.filter((student) =>
        !existingIds.has(student.student_id_number)
      );
      const created = await mapInBatches(
        missingStudents,
        8,
        async (student) => {
          const studentIdNumber = student.student_id_number;
          let temporaryPin = generateTemporaryPin();
          while (temporaryPin === studentIdNumber) {
            temporaryPin = generateTemporaryPin();
          }
          return {
            student_id_number: studentIdNumber,
            grade: body.grade as string,
            section: body.section as string,
            pin_hash: await hashStudentPin(temporaryPin),
            must_change_pin: true,
            temporaryPin,
            displayName: student.full_name,
          };
        },
      );

      let initializedIds = new Set<string>();
      if (created.length > 0) {
        const { data: initializedStudentIds, error } = await adminClient.rpc(
          "initialize_section_student_pins",
          {
            p_grade: body.grade,
            p_section: body.section,
            p_credentials: created.map(({ student_id_number, pin_hash }) => ({
              student_id_number,
              pin_hash,
            })),
            p_admin_user_id: user.id,
          },
        );
        if (error) throw error;
        initializedIds = new Set(initializedStudentIds ?? []);
      }

      const initialized = created.filter((entry) =>
        initializedIds.has(entry.student_id_number)
      );

      return jsonResponse({
        initialized: initialized.length,
        alreadyInitialized: activeStudents.length - initialized.length,
        temporaryPins: initialized.map((
          { student_id_number, displayName, temporaryPin },
        ) => ({
          student_id_number,
          studentId: student_id_number,
          displayName,
          temporaryPin,
        })),
      });
    }

    if (body.action === "reset-student-pin") {
      const studentIdNumber = readStudentIdNumber(body);
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section) ||
        !studentIdNumber
      ) {
        return jsonResponse({
          error: "Provide a valid grade, section, and Student ID Number",
        }, 400);
      }
      const reset = await resetStudentPin(
        body.grade,
        body.section,
        studentIdNumber,
        user.id,
      );
      if (!reset) {
        return jsonResponse({
          error:
            "No active student with that ID exists in the selected section",
        }, 404);
      }
      return jsonResponse(reset);
    }

    if (body.action === "create-subject") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.subjectCode !== "string" ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subjectCode) ||
        typeof body.subjectName !== "string" || !body.subjectName.trim() ||
        body.subjectName.length > 80
      ) {
        return jsonResponse({
          error: "Provide a valid grade, subject code, and subject name",
        }, 400);
      }
      const { data, error } = await adminClient.from("exam_subjects").insert({
        grade: body.grade,
        subject_code: body.subjectCode,
        subject_name: body.subjectName.trim(),
        is_active: true,
      }).select("grade, subject_code, subject_name, is_active, sort_order")
        .single();
      if (error) {
        return jsonResponse({
          error: error.code === "23505"
            ? "That subject code already exists for this grade"
            : "Subject could not be created",
        }, 409);
      }
      return jsonResponse({ subject: data });
    }

    if (body.action === "set-subject-active") {
      if (
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.subjectCode !== "string" ||
        typeof body.isActive !== "boolean"
      ) {
        return jsonResponse({ error: "Invalid subject update" }, 400);
      }
      const { error } = await adminClient.from("exam_subjects")
        .update({ is_active: body.isActive })
        .eq("grade", body.grade).eq("subject_code", body.subjectCode);
      if (error) throw error;
      return jsonResponse({ ok: true });
    }

    if (
      body.action === "assign-teacher" ||
      body.action === "remove-teacher-assignment"
    ) {
      const emailValues: unknown[] =
        body.action === "assign-teacher" && Array.isArray(body.emails)
          ? body.emails
          : [body.email];
      const emails = emailValues.filter((email): email is string =>
        typeof email === "string"
      )
        .map((email) => email.trim());
      const terms = body.terms;
      if (
        emails.length === 0 || emails.length !== emailValues.length ||
        emails.some((email) => !email.includes("@")) ||
        new Set(emails.map((email) => email.toLowerCase())).size !==
          emails.length ||
        typeof body.grade !== "string" || !examGrades.has(body.grade) ||
        typeof body.subjectCode !== "string" ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.subjectCode) ||
        typeof body.section !== "string" ||
        !isValidExamSection(body.grade, body.section) ||
        !Array.isArray(terms) || terms.length === 0 ||
        terms.some((term) =>
          !Number.isInteger(term) || ![1, 2, 3].includes(term)
        ) ||
        new Set(terms).size !== terms.length
      ) {
        return jsonResponse({
          error:
            "Provide one or more teacher emails and valid grade, subject, section, and terms",
        }, 400);
      }

      const { data: subject, error: subjectError } = await adminClient.from(
        "exam_subjects",
      )
        .select("grade").eq("grade", body.grade).eq(
          "subject_code",
          body.subjectCode,
        )
        .eq("is_active", true).maybeSingle();
      if (subjectError) throw subjectError;
      if (!subject) {
        return jsonResponse({
          error: "Create or activate this subject before assigning a teacher",
        }, 409);
      }

      if (body.action === "assign-teacher") {
        const teachers = await Promise.all(
          emails.map((email) => findAuthUser(email)),
        );
        const missingEmail = emails.find((_, index) => !teachers[index]);
        if (missingEmail) {
          return jsonResponse({
            error: `No Supabase Auth account exists for ${missingEmail}`,
          }, 404);
        }
        const foundTeachers = teachers.filter((
          teacher,
        ): teacher is NonNullable<typeof teacher> => teacher !== null);
        const rows = foundTeachers.flatMap((teacher) =>
          terms.map((term) => ({
            user_id: teacher.id,
            grade: body.grade,
            subject_code: body.subjectCode,
            section: body.section,
            term,
          }))
        );
        const { error } = await adminClient.from("teacher_assignments")
          .upsert(rows, {
            onConflict: "user_id,grade,subject_code,section,term",
          });
        if (error) throw error;
      } else {
        const teacher = await findAuthUser(emails[0]);
        if (!teacher) {
          return jsonResponse({
            error: "No Supabase Auth account exists for that email",
          }, 404);
        }
        const { error } = await adminClient.from("teacher_assignments").delete()
          .eq("user_id", teacher.id).eq("grade", body.grade)
          .eq("subject_code", body.subjectCode).eq("section", body.section)
          .in("term", terms);
        if (error) throw error;
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Unknown administrator action" }, 400);
  } catch (error) {
    const action = typeof body.action === "string" ? body.action : "unknown";
    const errorCode = error && typeof error === "object" && "code" in error &&
        typeof error.code === "string"
      ? error.code
      : undefined;
    console.error("exam-admin failed", { action, errorCode, error });
    if (
      (action === "initialize-section-pins" || action === "reset-student-pin" ||
        action === "reset-section-pins" ||
        action === "resolve-pin-reset-request") &&
      error instanceof Error &&
      error.message === "Student PIN pepper is not configured"
    ) {
      return jsonResponse({
        error:
          "PIN security is not configured. Set the server-only STUDENT_PIN_PEPPER secret to a value of at least 32 characters, then retry.",
      }, 503);
    }
    if (action === "initialize-section-pins") {
      return jsonResponse({
        error:
          "PIN initialization failed. No temporary PIN file was created. Check the exam-admin Edge Function logs and verify STUDENT_PIN_PEPPER and the current database schema before retrying.",
      }, 500);
    }
    if (action === "reset-section-pins") {
      return jsonResponse({
        error:
          "Section PIN reset failed. No temporary PIN file was returned. Check the exam-admin logs and database state before retrying.",
      }, 500);
    }
    if (
      action === "item-analysis" && error instanceof Error &&
      error.message.startsWith("Too many ")
    ) {
      return jsonResponse({ error: error.message }, 413);
    }
    return jsonResponse({
      error: "Administrator request could not be completed",
    }, 500);
  }
});
