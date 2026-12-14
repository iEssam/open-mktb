export function safeAppRedirect(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020]|%(?:5c|0[0-9a-f]|1[0-9a-f]|20)/i.test(value)) return null;
  try {
    const url = new URL(value, "https://office.invalid");
    return url.origin === "https://office.invalid" ? url.pathname + url.search + url.hash : null;
  } catch { return null; }
}
