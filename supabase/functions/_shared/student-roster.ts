import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isValidExamSection } from "./exam-sections.ts";

export type StudentRosterRow = {
  student_id_number: string;
  full_name: string;
  sex: string | null;
  grade_level: string;
  section: string;
  active: boolean;
};

type StudentRosterProfile = Omit<StudentRosterRow, "sex">;

const maximumCsvBytes = 1_500_000;
const maximumRosterRows = 5000;
const allowedGrades = new Set(["7", "8", "9", "10", "11", "12"]);

function parseCsvRecords(csv: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (quoted) {
      if (character === '"') {
        if (csv[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (closedQuote && character !== "," && character !== "\n" && character !== "\r") {
      throw new Error("CSV contains characters after a closing quote");
    }
    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === '"') {
      throw new Error("CSV contains an unexpected quote");
    } else if (character === ",") {
      record.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      record.push(field);
      field = "";
      closedQuote = false;
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      if (character === "\r" && csv[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field");
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

export function parseStudentRosterCsv(csv: string): StudentRosterRow[] {
  if (new TextEncoder().encode(csv).byteLength > maximumCsvBytes) {
    throw new Error("CSV exceeds the 1.5 MB upload limit");
  }

  const records = parseCsvRecords(csv.replace(/^\uFEFF/, ""));
  if (records.length < 2) throw new Error("CSV must include a header and at least one student");
  if (records.length - 1 > maximumRosterRows) {
    throw new Error("CSV exceeds the 5000-student row limit");
  }

  const headers = records[0].map((header) => header.trim().toLowerCase());
  const requiredHeaders = ["student_id_number", "full_name", "grade_level", "section"];
  const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
  if (missingHeaders.length) {
    throw new Error(`CSV is missing required columns: ${missingHeaders.join(", ")}`);
  }
  if (new Set(headers).size !== headers.length) throw new Error("CSV contains duplicate column headers");

  const columnIndex = new Map(headers.map((header, index) => [header, index]));
  const seenIds = new Set<string>();
  const students: StudentRosterRow[] = [];

  records.slice(1).forEach((values, rowIndex) => {
    if (values.length !== headers.length) {
      throw new Error(`CSV row ${rowIndex + 2} has a different number of fields than its header`);
    }
    const read = (column: string) => values[columnIndex.get(column)!].trim();
    const studentId = read("student_id_number");
    const fullName = read("full_name");
    const grade = read("grade_level");
    const sectionInput = read("section");
    const section = sectionInput.replace(/^\d+-/, "").toLowerCase();
    const sectionGrade = sectionInput.match(/^(\d+)-/)?.[1];
    const sex = columnIndex.has("sex") ? read("sex") || null : null;
    const activeText = columnIndex.has("active") ? read("active").toLowerCase() : "true";
    const active = activeText === "true" || activeText === "1" || activeText === "yes";

    if (!studentId || studentId.length > 64 || !fullName || fullName.length > 200) {
      throw new Error(`CSV row ${rowIndex + 2} is missing a valid student ID or full name`);
    }
    if (!allowedGrades.has(grade) || (sectionGrade && sectionGrade !== grade) ||
        !isValidExamSection(grade, section) || section === "general") {
      throw new Error(`CSV row ${rowIndex + 2} has an invalid grade/section combination`);
    }
    if (columnIndex.has("active") && !["true", "false", "1", "0", "yes", "no"].includes(activeText)) {
      throw new Error(`CSV row ${rowIndex + 2} has an invalid active value`);
    }
    if (sex && sex.length > 32) throw new Error(`CSV row ${rowIndex + 2} has an invalid sex value`);
    if (seenIds.has(studentId)) throw new Error("CSV contains duplicate Student ID Numbers");
    seenIds.add(studentId);

    students.push({
      student_id_number: studentId,
      full_name: fullName,
      sex,
      grade_level: grade,
      section,
      active,
    });
  });

  return students;
}

export async function getStudentRoster(
  client: SupabaseClient,
  grade: string,
  section: string,
  activeOnly = false,
): Promise<StudentRosterProfile[]> {
  let rows: StudentRosterProfile[] = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    let query = client.from("student_roster")
      .select("student_id_number, full_name, grade_level, section, active")
      .eq("grade_level", grade)
      .eq("section", section)
      .order("full_name")
      .range(offset, offset + pageSize - 1);
    if (activeOnly) query = query.eq("active", true);
    const { data, error } = await query;
    if (error) throw error;
    rows = rows.concat((data ?? []) as StudentRosterProfile[]);
    if (!data || data.length < pageSize) return rows;
  }
}

export async function getActiveRosterStudent(
  client: SupabaseClient,
  studentId: string,
  grade: string,
  section: string,
): Promise<StudentRosterProfile | null> {
  const { data, error } = await client.from("student_roster")
    .select("student_id_number, full_name, grade_level, section, active")
    .eq("student_id_number", studentId)
    .eq("grade_level", grade)
    .eq("section", section)
    .eq("active", true)
    .maybeSingle();
  if (error) throw error;
  return data as StudentRosterProfile | null;
}
