import { assertEquals, assertThrows } from "jsr:@std/assert";
import { parseStudentRosterCsv } from "./student-roster.ts";

Deno.test("parses quoted names and normalizes grade-prefixed sections", () => {
  const students = parseStudentRosterCsv(
    'student_id_number,full_name,sex,grade_level,section,active\r\n' +
      '2026-0001,"Example, Alex",F,7,7-Salazar,true\r\n' +
      '2026-0002,"Sample ""Jordan""",M,7,balunto,no\r\n',
  );

  assertEquals(students, [
    {
      student_id_number: "2026-0001",
      full_name: "Example, Alex",
      sex: "F",
      grade_level: "7",
      section: "salazar",
      active: true,
    },
    {
      student_id_number: "2026-0002",
      full_name: 'Sample "Jordan"',
      sex: "M",
      grade_level: "7",
      section: "balunto",
      active: false,
    },
  ]);
});

Deno.test("supports optional sex and active columns", () => {
  const [student] = parseStudentRosterCsv(
    "full_name,section,grade_level,student_id_number\nExample Student,Salazar,7,2026-0001\n",
  );

  assertEquals(student.sex, null);
  assertEquals(student.active, true);
});

Deno.test("rejects duplicate IDs and invalid grade-section pairs", () => {
  assertThrows(
    () => parseStudentRosterCsv(
      "student_id_number,full_name,grade_level,section\n" +
        "2026-0001,Example One,7,salazar\n" +
        "2026-0001,Example Two,7,balunto\n",
    ),
    Error,
    "duplicate",
  );
  assertThrows(
    () => parseStudentRosterCsv(
      "student_id_number,full_name,grade_level,section\n2026-0001,Example One,8,7-Salazar\n",
    ),
    Error,
    "invalid grade/section",
  );
});

Deno.test("rejects malformed CSV quoting", () => {
  assertThrows(
    () => parseStudentRosterCsv(
      'student_id_number,full_name,grade_level,section\n2026-0001,"Example"tail,7,salazar\n',
    ),
    Error,
    "closing quote",
  );
});
