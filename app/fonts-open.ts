import localFont from "next/font/local";
import "./fonts-open.css";

// Let missing Latin or Arabic glyphs fall through to the other bundled family.
export const sans = localFont({
  src: "./fonts/geist/Geist-Variable.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const display = localFont({
  src: [
    { path: "./fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-arabic-300-normal.woff2", weight: "300" },
    { path: "./fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-arabic-400-normal.woff2", weight: "400" },
    { path: "./fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-arabic-500-normal.woff2", weight: "500" },
    { path: "./fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-arabic-600-normal.woff2", weight: "600" },
    { path: "./fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-arabic-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-plex-arabic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});
