import localFont from "next/font/local";

const sans = localFont({
  variable: "--font-thmanyah-sans",
  display: "swap",
  preload: false,
  src: [
    { path: "./fonts/thmanyahsans-Light.woff2", weight: "300" },
    { path: "./fonts/thmanyahsans-Regular.woff2", weight: "400" },
    { path: "./fonts/thmanyahsans-Medium.woff2", weight: "500" },
    { path: "./fonts/thmanyahsans-Bold.woff2", weight: "700" },
    { path: "./fonts/thmanyahsans-Black.woff2", weight: "900" },
  ],
});

const display = localFont({
  variable: "--font-thmanyah-display",
  display: "swap",
  preload: false,
  src: [
    { path: "./fonts/thmanyahserifdisplay-Regular.woff2", weight: "400" },
    { path: "./fonts/thmanyahserifdisplay-Medium.woff2", weight: "500" },
    { path: "./fonts/thmanyahserifdisplay-Bold.woff2", weight: "700" },
    { path: "./fonts/thmanyahserifdisplay-Black.woff2", weight: "900" },
  ],
});

export { sans, display };
