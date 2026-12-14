const demo = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
const need = demo ? [] : ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const missing = need.filter((k) => !process.env[k]);
const onVercel = !!process.env.VERCEL;

if (demo) {
  console.log("✓ بناء العرض التجريبي: لا يحتاج Supabase ولا أي أسرار خادم");
  process.exit(0);
}

if (missing.length) {
  console.error(`\n✖ متغيرات ناقصة: ${missing.join(", ")}\n  أضفها في ${onVercel ? "Vercel → Project → Settings → Environment Variables" : ".env.local"} ثم أعد البناء.\n`);
  process.exit(1);
}

if (!process.env.SUPABASE_SECRET_KEY) {
  console.warn("\n⚠ SUPABASE_SECRET_KEY غير مضبوط: البناء ينجح لكن صفحة الإدارة (توليد الروابط) ستردّ 503 حتى تضيفه.\n");
}
if (onVercel && /localhost|127\.0\.0\.1/.test(process.env.NEXT_PUBLIC_SITE_URL ?? "")) {
  console.warn("\n⚠ NEXT_PUBLIC_SITE_URL يشير إلى localhost على Vercel: روابط الدعوة ستكون خاطئة. احذف المتغير (يُستنتج العنوان تلقائياً) أو اضبطه على نطاقك.\n");
}
if (process.env.REQUIRE_AUTH === "0" && onVercel) {
  console.warn("\n⚠ REQUIRE_AUTH=0 على Vercel: التطبيق مفتوح لأي أحد يعرف الرابط.\n");
}
console.log("✓ البيئة جاهزة للبناء");
