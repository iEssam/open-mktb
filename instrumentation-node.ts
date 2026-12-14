import tls from "node:tls";

export function trustSystemCertificates() {
  if (process.env.OFFICE_TRUST_SYSTEM_CA === "0" || typeof tls.setDefaultCACertificates !== "function") return;
  try {
    tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  } catch (e) {
    console.warn("[office] تعذّر تحميل شهادات النظام:", e instanceof Error ? e.message : e);
  }
}
