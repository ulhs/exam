const pinIterations = 310_000;
const encoder = new TextEncoder();

function base64UrlEncode(value: Uint8Array) {
  let binary = "";
  value.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derivePinBytes(pin: string, salt: Uint8Array, iterations: number) {
  const pepper = Deno.env.get("STUDENT_PIN_PEPPER");
  if (!pepper || pepper.length < 32) throw new Error("Student PIN pepper is not configured");

  const pepperKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const pepperedPin = await crypto.subtle.sign("HMAC", pepperKey, encoder.encode(pin));
  const material = await crypto.subtle.importKey("raw", pepperedPin, "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations },
    material,
    256,
  ));
}

export function isValidStudentPin(pin: unknown): pin is string {
  return typeof pin === "string" && /^\d{8}$/.test(pin);
}

export async function hashStudentPin(pin: string) {
  if (!isValidStudentPin(pin)) throw new Error("Student PIN must contain exactly 8 digits");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinBytes(pin, salt, pinIterations);
  return `pbkdf2-sha256$${pinIterations}$${base64UrlEncode(salt)}$${base64UrlEncode(hash)}`;
}

export async function verifyStudentPin(pin: string, encodedHash: string) {
  const [algorithm, iterationText, saltText, hashText, extra] = encodedHash.split("$");
  const iterations = Number(iterationText);
  if (algorithm !== "pbkdf2-sha256" || extra !== undefined ||
      !Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) return false;

  try {
    const salt = base64UrlDecode(saltText);
    const expected = base64UrlDecode(hashText);
    if (salt.length !== 16 || expected.length !== 32) return false;
    const actual = await derivePinBytes(pin, salt, iterations);
    let difference = actual.length ^ expected.length;
    for (let index = 0; index < actual.length; index += 1) {
      difference |= actual[index] ^ expected[index];
    }
    return difference === 0;
  } catch (error) {
    if (error instanceof Error && error.message === "Student PIN pepper is not configured") throw error;
    return false;
  }
}

export function generateTemporaryPin() {
  let pin = "";
  const bytes = new Uint8Array(16);
  while (pin.length < 8) {
    crypto.getRandomValues(bytes);
    bytes.forEach((byte) => {
      if (byte < 250 && pin.length < 8) pin += String(byte % 10);
    });
  }
  return pin;
}