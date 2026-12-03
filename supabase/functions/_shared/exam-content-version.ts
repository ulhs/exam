export async function examContentVersion(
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
