import fs from "node:fs";
import path from "node:path";

const sourceDir = path.join(process.env.USERPROFILE, "Downloads");
const outputDir = path.resolve("private-json");
const exams = [
  ["7", "g7-ve-term1-questions.json"],
  ["8", "g8-ve-term1-questions.json"],
  ["9", "g9-ve-term1-questions.json"],
  ["10", "g10-ve-term1-questions.json"],
];
const letterIndexes = { A: 0, B: 1, C: 2, D: 3 };

fs.mkdirSync(outputDir, { recursive: true });

for (const [grade, fileName] of exams) {
  const sourcePath = path.join(sourceDir, fileName);
  const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  const positions = new Set();
  const questionTexts = new Set();
  const questions = [];
  const answerKey = {};

  for (const item of source) {
    if (!Number.isInteger(item.position) || positions.has(item.position)) {
      throw new Error(`${fileName}: invalid or duplicate position`);
    }
    if (typeof item.question_text !== "string" || !Array.isArray(item.choices) || item.choices.length < 2) {
      throw new Error(`${fileName}: invalid question at position ${item.position}`);
    }
    const normalizedQuestion = item.question_text.trim().replace(/\s+/g, " ");
    if (grade === "9" && ([21, 31].includes(item.position) || questionTexts.has(normalizedQuestion))) {
      console.warn(`${fileName}: skipped duplicate or unfinished question at position ${item.position}`);
      continue;
    }
    const correctIndex = letterIndexes[String(item.correct_answer).trim().toUpperCase()];
    if (correctIndex === undefined || correctIndex >= item.choices.length) {
      throw new Error(`${fileName}: invalid answer at position ${item.position}`);
    }

    positions.add(item.position);
    questionTexts.add(normalizedQuestion);
    const id = `grade${grade}-q${item.position}`;
    questions.push({
      id,
      question: item.question_text,
      options: item.choices,
    });
    answerKey[id] = correctIndex;
  }

  questions.sort((left, right) => Number(left.id.match(/q(\d+)$/)[1]) - Number(right.id.match(/q(\d+)$/)[1]));
  const gradeDir = path.join(outputDir, `grade${grade}`);
  fs.mkdirSync(gradeDir, { recursive: true });
  fs.writeFileSync(path.join(gradeDir, "questions.json"), `${JSON.stringify(questions, null, 2)}\n`, "utf8");
  fs.writeFileSync(path.join(gradeDir, "answer-key.json"), `${JSON.stringify(answerKey, null, 2)}\n`, "utf8");
  console.log(`Grade ${grade}: ${questions.length} questions converted`);
}
