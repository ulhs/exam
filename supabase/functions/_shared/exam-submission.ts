export function hasCompleteAnswerSet(
  submittedQuestionIds: readonly string[],
  expectedQuestionIds: ReadonlySet<string>,
): boolean {
  if (submittedQuestionIds.length !== expectedQuestionIds.size) return false;

  const submitted = new Set(submittedQuestionIds);
  return submitted.size === expectedQuestionIds.size &&
    [...expectedQuestionIds].every((questionId) => submitted.has(questionId));
}
