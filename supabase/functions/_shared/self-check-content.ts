export type SelfCheckQuestion = {
  id: string;
  question: string;
  options: string[];
};

export type SelfCheckContent = {
  questions: SelfCheckQuestion[];
  answerKey: Record<string, number>;
};

export type SelfCheckContentFailure =
  | "missing"
  | "invalid-json"
  | "invalid-structure";

export class SelfCheckContentError extends Error {
  constructor(readonly failure: SelfCheckContentFailure) {
    super("Self-check content is unavailable or invalid");
    this.name = "SelfCheckContentError";
  }
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === "string" && item.trim().length > 0);
}

export function parseSelfCheckContent(
  questions: unknown,
  answerKey: unknown,
): SelfCheckContent {
  if (
    !Array.isArray(questions) || questions.length === 0 ||
    typeof answerKey !== "object" || answerKey === null ||
    Array.isArray(answerKey)
  ) {
    throw new SelfCheckContentError("invalid-structure");
  }

  const parsedQuestions: SelfCheckQuestion[] = [];
  const questionIds = new Set<string>();

  for (const value of questions) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new SelfCheckContentError("invalid-structure");
    }

    const question = value as Record<string, unknown>;
    if (
      typeof question.id !== "string" || !question.id.trim() ||
      typeof question.question !== "string" || !question.question.trim() ||
      !isNonEmptyStringArray(question.options) || questionIds.has(question.id)
    ) {
      throw new SelfCheckContentError("invalid-structure");
    }

    questionIds.add(question.id);
    parsedQuestions.push({
      id: question.id,
      question: question.question,
      options: question.options,
    });
  }

  const parsedAnswerKey: Record<string, number> = Object.create(null);
  const rawAnswerKey = answerKey as Record<string, unknown>;
  for (const question of parsedQuestions) {
    const answerIndex = rawAnswerKey[question.id];
    if (
      typeof answerIndex !== "number" || !Number.isInteger(answerIndex) ||
      answerIndex < 0 ||
      answerIndex >= question.options.length
    ) {
      throw new SelfCheckContentError("invalid-structure");
    }
    parsedAnswerKey[question.id] = answerIndex;
  }

  return { questions: parsedQuestions, answerKey: parsedAnswerKey };
}
