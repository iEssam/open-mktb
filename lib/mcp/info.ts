import { SITE_URL } from "../site";

export const SERVER_INFO = {
  name: "mktb",
  title: "MKTB",
  version: "1.0.0",
  websiteUrl: SITE_URL,
  icons: [
    { src: `${SITE_URL}/icon-192.png`, mimeType: "image/png", sizes: ["192x192"] },
    { src: `${SITE_URL}/icon-512.png`, mimeType: "image/png", sizes: ["512x512"] },
    { src: `${SITE_URL}/icon.svg`, mimeType: "image/svg+xml", sizes: ["any"] },
  ],
};
