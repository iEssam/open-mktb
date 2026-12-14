import { CryptoError } from "./cryptoErrors";
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { randomBytes } from "./bytes";

export function newRecoverySecret(): { phrase: string; secret: Uint8Array<ArrayBuffer> } {
  const secret = randomBytes(32);
  return { phrase: entropyToMnemonic(secret, wordlist), secret };
}

export function recoverySecretFromPhrase(phrase: string): Uint8Array<ArrayBuffer> {
  const clean = phrase.trim().toLowerCase().split(/\s+/).join(" ");
  if (!validateMnemonic(clean, wordlist)) throw new CryptoError("invalidRecoveryPhrase", "Invalid recovery phrase");
  return new Uint8Array(mnemonicToEntropy(clean, wordlist));
}
