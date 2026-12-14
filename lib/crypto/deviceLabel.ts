export function deviceLabel(userAgent: string): string {
  const os = /iPhone|iPad|iPod/i.test(userAgent) ? "iOS"
    : /Android/i.test(userAgent) ? "Android"
    : /Windows/i.test(userAgent) ? "Windows"
    : /Macintosh|Mac OS X/i.test(userAgent) ? "macOS"
    : /Linux/i.test(userAgent) ? "Linux" : "";
  const browser = /Edg(?:e|A|iOS)?\//i.test(userAgent) ? "Edge"
    : /OPR\//i.test(userAgent) ? "Opera"
    : /Firefox\/|FxiOS\//i.test(userAgent) ? "Firefox"
    : /Chrome\/|CriOS\//i.test(userAgent) ? "Chrome"
    : /Safari\//i.test(userAgent) ? "Safari" : "";
  return [browser, os].filter(Boolean).join(" · ");
}

const LEGACY_PLATFORMS: Record<string, string> = {
  "ويندوز": "Windows", "ماك": "macOS", "أندرويد": "Android", "آيفون": "iOS", "لينكس": "Linux", "جهاز": "",
};
const LEGACY_CLIENTS: Record<string, string> = { "المتصفح": "", "المكتب": "MKTB" };

export function displayDeviceLabel(label: string): string {
  const legacy = /^(.+?) على (.+)$/u.exec(label.trim());
  if (!legacy) return label;
  const client = LEGACY_CLIENTS[legacy[1]] ?? legacy[1];
  const platform = LEGACY_PLATFORMS[legacy[2]] ?? legacy[2];
  return [client, platform].filter(Boolean).join(" · ") || label;
}
