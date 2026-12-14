import { wordlist } from "@scure/bip39/wordlists/english.js";
import { deriveRecoveryKeyPair } from "./hpke";
import { recoveryMessage, verifyText } from "./identity";
import { fromB64u, fromUtf8, randomBytes, toB64u, utf8 } from "./bytes";
import { recoverySecretFromPhrase } from "./recovery";

export const VAULT_FORMAT = "almaktab-vault";
export const VAULT_VERSION = 1;
export const VAULT_ITERATIONS = 1_000_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 10_000_000;
const PLAIN_SIZE = 512;
export const MIN_PASSWORD = 12;

export interface VaultHint {
  rk: string;
  created: string;
}

interface VaultFile {
  format: string;
  v: number;
  kdf: { name: string; iter: number; salt: string };
  cipher: string;
  iv: string;
  ct: string;
  mac: string;
  hint: VaultHint;
}

export type VaultErrorCode = "format" | "password" | "corrupt" | "session" | "account";
export class VaultError extends Error {
  constructor(public code: VaultErrorCode, message: string, readonly reason: "short" | "repeated" | null = null) {
    super(message);
    this.name = "VaultError";
  }
}

const normalize = (password: string) => utf8(password.normalize("NFKC"));

export async function recoveryHint(recoveryPublicKey: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", fromB64u(recoveryPublicKey)));
  return toB64u(digest.slice(0, 8));
}

async function deriveKeys(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const raw = normalize(password);
  try {
    const base = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveBits"]);
    const master = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, 256));
    try {
      const hkdf = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveBits"]);
      const expand = async (label: string) =>
        new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8(`almaktab-vault-v1|${label}`) }, hkdf, 256));
      const enc = await expand("enc");
      const mac = await expand("mac");
      const keys = {
        enc: await crypto.subtle.importKey("raw", enc, "AES-CBC", false, ["encrypt", "decrypt"]),
        mac: await crypto.subtle.importKey("raw", mac, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]),
      };
      enc.fill(0);
      mac.fill(0);
      return keys;
    } finally {
      master.fill(0);
    }
  } finally {
    raw.fill(0);
  }
}

const macInput = (f: Pick<VaultFile, "kdf" | "iv" | "ct" | "hint">) =>
  utf8([VAULT_FORMAT, VAULT_VERSION, f.kdf.name, f.kdf.iter, f.kdf.salt, f.hint.rk, f.hint.created, f.iv, f.ct].join("\n"));

export function passwordProblem(password: string): "short" | "repeated" | null {
  const p = password.normalize("NFKC");
  if (p.length < MIN_PASSWORD) return "short";
  if (new Set(p).size < 5) return "repeated";
  return null;
}

export function suggestPassphrase(words = 5): string {
  const r = randomBytes(words * 2);
  return Array.from({ length: words }, (_, i) => wordlist[((r[2 * i] << 8) | r[2 * i + 1]) % wordlist.length]).join("-");
}

export async function createVault(args: { phrase: string; userId: string; recoveryPublicKey: string; password: string; iterations?: number; now?: Date }): Promise<string> {
  const problem = passwordProblem(args.password);
  if (problem) throw new VaultError("password", problem, problem);
  const iter = args.iterations ?? VAULT_ITERATIONS;
  if (iter < MIN_ITERATIONS || iter > MAX_ITERATIONS) throw new VaultError("format", "Invalid iteration count");
  const secret = recoverySecretFromPhrase(args.phrase);
  secret.fill(0);
  const body = utf8(JSON.stringify({ phrase: args.phrase.trim().toLowerCase().split(/\s+/).join(" "), userId: args.userId }));
  if (body.length > PLAIN_SIZE - 2) throw new VaultError("format", "Vault content too large");
  const plain = new Uint8Array(PLAIN_SIZE);
  plain[0] = body.length >> 8;
  plain[1] = body.length & 255;
  plain.set(body, 2);
  body.fill(0);

  const salt = randomBytes(16);
  const iv = randomBytes(16);
  const keys = await deriveKeys(args.password, salt, iter);
  try {
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, keys.enc, plain));
    const file: VaultFile = {
      format: VAULT_FORMAT,
      v: VAULT_VERSION,
      kdf: { name: "PBKDF2-SHA256", iter, salt: toB64u(salt) },
      cipher: "AES-256-CBC+HMAC-SHA256",
      iv: toB64u(iv),
      ct: toB64u(ct),
      mac: "",
      hint: { rk: await recoveryHint(args.recoveryPublicKey), created: (args.now ?? new Date()).toISOString().slice(0, 10) },
    };
    file.mac = toB64u(new Uint8Array(await crypto.subtle.sign("HMAC", keys.mac, macInput(file))));
    return JSON.stringify(file, null, 2);
  } finally {
    plain.fill(0);
  }
}

function parse(text: string): VaultFile {
  let f: VaultFile;
  try {
    f = JSON.parse(text);
  } catch {
    throw new VaultError("format", "Invalid vault JSON");
  }
  const ok =
    f?.format === VAULT_FORMAT && f.v === VAULT_VERSION && f.cipher === "AES-256-CBC+HMAC-SHA256" && f.kdf?.name === "PBKDF2-SHA256" &&
    Number.isInteger(f.kdf.iter) && [f.kdf.salt, f.iv, f.ct, f.mac, f.hint?.rk, f.hint?.created].every((x) => typeof x === "string");
  if (!ok) throw new VaultError("format", "Invalid or unsupported vault format");
  if (f.kdf.iter < MIN_ITERATIONS || f.kdf.iter > MAX_ITERATIONS) throw new VaultError("format", "Invalid vault iteration count");
  return f;
}

export function vaultHint(text: string): VaultHint | null {
  try {
    return parse(text).hint;
  } catch {
    return null;
  }
}

export async function openVault(text: string, password: string): Promise<{ phrase: string; userId: string; hint: VaultHint }> {
  const f = parse(text);
  const keys = await deriveKeys(password, fromB64u(f.kdf.salt), f.kdf.iter);
  const fail = () => new VaultError("password", "Invalid password or corrupted vault");
  if (!(await crypto.subtle.verify("HMAC", keys.mac, fromB64u(f.mac), macInput(f)))) throw fail();
  let plain: Uint8Array<ArrayBuffer>;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: fromB64u(f.iv) }, keys.enc, fromB64u(f.ct)));
  } catch {
    throw fail();
  }
  try {
    const len = (plain[0] << 8) | plain[1];
    if (plain.length !== PLAIN_SIZE || len < 1 || len > PLAIN_SIZE - 2) throw new VaultError("corrupt", "Invalid vault content");
    const body = JSON.parse(fromUtf8(plain.subarray(2, 2 + len)));
    if (typeof body.phrase !== "string" || typeof body.userId !== "string") throw new VaultError("corrupt", "Invalid vault content");
    return { phrase: body.phrase, userId: body.userId, hint: f.hint };
  } catch (e) {
    throw e instanceof VaultError ? e : new VaultError("corrupt", "Invalid vault content");
  } finally {
    plain.fill(0);
  }
}

export type PhraseCheckCode = "length" | "word" | "checksum" | "mismatch" | "signature";
export class PhraseCheckError extends Error {
  constructor(public code: PhraseCheckCode, message: string, public wordIndex?: number, public wordCount?: number) {
    super(message);
    this.name = "PhraseCheckError";
  }
}

const WORDS = new Set<string>(wordlist);

export async function checkPhraseForAccount(phrase: string, userId: string, keys: { identityPublicKey: string; recoveryPublicKey: string; recoverySignature: string | null }): Promise<void> {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length !== 24) throw new PhraseCheckError("length", "Invalid phrase length", undefined, words.length);
  const bad = words.findIndex((w) => !WORDS.has(w));
  if (bad >= 0) throw new PhraseCheckError("word", "Unknown phrase word", bad + 1);
  let secret: Uint8Array<ArrayBuffer>;
  try {
    secret = recoverySecretFromPhrase(words.join(" "));
  } catch {
    throw new PhraseCheckError("checksum", "Invalid phrase checksum");
  }
  try {
    const pair = await deriveRecoveryKeyPair(secret);
    if (pair.publicKey !== keys.recoveryPublicKey) {
      throw new PhraseCheckError("mismatch", "Phrase does not match account");
    }
    if (!verifyText(keys.identityPublicKey, recoveryMessage(userId, keys.recoveryPublicKey), keys.recoverySignature)) {
      throw new PhraseCheckError("signature", "Invalid recovery key signature");
    }
  } finally {
    secret.fill(0);
  }
}
