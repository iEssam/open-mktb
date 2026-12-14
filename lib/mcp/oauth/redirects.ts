const loopback = (u: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
export function validRedirectUri(uri: string): boolean {
  try {
    const u = new URL(uri);
    return uri === uri.trim() && !uri.includes("#") && !u.username && !u.password &&
      (u.protocol === "https:" || (u.protocol === "http:" && loopback(u)));
  } catch { return false; }
}
