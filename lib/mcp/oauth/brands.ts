export type Brand = "claude" | "chatgpt";

const HOSTS: Record<Brand, readonly string[]> = {
  claude: ["claude.ai", "claude.com"],
  chatgpt: ["chatgpt.com", "chat.openai.com"],
};

export function hostOf(uri: string): string | null {
  try { return new URL(uri).hostname.toLowerCase(); } catch { return null; }
}

export function brandOf(redirectUris: readonly string[]): Brand | null {
  const hosts = redirectUris.map(hostOf);
  if (!hosts.length || hosts.some((h) => !h)) return null;
  for (const brand of Object.keys(HOSTS) as Brand[]) {
    if (hosts.every((h) => HOSTS[brand].includes(h!))) return brand;
  }
  return null;
}
