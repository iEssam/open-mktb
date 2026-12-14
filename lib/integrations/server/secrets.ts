import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function masterKey() {
  const value = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error("integration-key-not-configured");
  return Buffer.from(value, "hex");
}
export const integrationConfigured = () => /^[a-f0-9]{64}$/i.test(process.env.INTEGRATION_ENCRYPTION_KEY ?? "") && !!process.env.SUPABASE_SECRET_KEY;
export function sealIntegrationSecret(secret: string, connectionId: string, provider: string): string {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", masterKey(), nonce);
  cipher.setAAD(Buffer.from(`office-integration-v1:${provider}:${connectionId}`));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", nonce.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}
export function openIntegrationSecret(value: string, connectionId: string, provider: string): string {
  const [version, nonce, tag, ciphertext] = value.split(".");
  if (version !== "v1" || !nonce || !tag || !ciphertext) throw new Error("invalid-integration-secret");
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(nonce, "base64url"));
  decipher.setAAD(Buffer.from(`office-integration-v1:${provider}:${connectionId}`));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}
