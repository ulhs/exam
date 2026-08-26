
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const outputRoot = path.join(rootDir, "private-json");
const grades = ["7", "8", "9", "9-tle", "10"];

for (const grade of grades) {
  const sourcePath = path.join(rootDir, `grade${grade}`, "students-list.js");
  const source = fs.readFileSync(sourcePath, "utf8");
  const match = source.match(/window\.STUDENTS_LIST_DATA\s*=\s*`([\s\S]*?)`\s*;/);
  if (!match) throw new Error(`${sourcePath}: roster template was not found`);

  const names = match[1]
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  const normalized = names.map((name) => name.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  const duplicates = normalized.filter((name, index) => normalized.indexOf(name) !== index);
  if (duplicates.length) throw new Error(`Grade ${grade}: duplicate roster names: ${duplicates.join(", ")}`);

  const roster = names.map((displayName, index) => ({
    studentId: `g${grade.replace("-", "")}-${String(index + 1).padStart(3, "0")}`,
    displayName,
    active: true,
  }));

  const outputDir = path.join(outputRoot, `grade${grade}`);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "roster.json"), `${JSON.stringify(roster, null, 2)}\n`, "utf8");
  console.log(`Grade ${grade}: ${roster.length} roster entries converted`);
}
