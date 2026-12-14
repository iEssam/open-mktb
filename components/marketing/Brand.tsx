
import { useTranslations } from "next-intl";
import { COLOR } from "@/lib/design/tokens";
import { BrandBars } from "@/components/ui/BrandBars";

export function Logo({ size = 28 }: { size?: number }) {
  const t = useTranslations("common");
  const bar = Math.max(3, size * 0.13);
  return (
    <span className="inline-flex items-center gap-2.5 select-none" style={{ fontSize: size }}>
      <span className="display display-no-swash leading-none" style={{ lineHeight: 1.2 }}>{t("brandName")}</span>
      <BrandBars still height={size * 0.8} width={bar} gap={3} />
    </span>
  );
}

const PLATE: Record<number, { r: number; tone: string }> = {
  1: { r: 30, tone: "color-mix(in oklab, var(--text) 45%, var(--surface-2))" },
  2: { r: 34, tone: "var(--green)" },
  3: { r: 38, tone: "var(--blue)" },
  5: { r: 42, tone: "var(--yellow)" },
  8: { r: 46, tone: "var(--red)" },
  13: { r: 49, tone: "var(--ink)" },
};

export function Plate({ value, size = 44 }: { value: number; size?: number }) {
  const { r, tone } = PLATE[value] ?? PLATE[3];
  const face = Math.max(6, r - 10);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} viewBox="0 0 100 100" className="absolute inset-0">
        <circle cx="50" cy="50" r={r} fill={tone} />
        <circle cx="50" cy="50" r={r} fill="none" stroke={COLOR.black} strokeOpacity="0.28" strokeWidth="3" />
        <circle cx="50" cy="50" r={face} fill="none" stroke={COLOR.white} strokeOpacity="0.3" strokeWidth="2.5" />
        <circle cx="50" cy="50" r={face - 6} fill={COLOR.black} fillOpacity="0.12" />
        <path d={`M ${50 - r * 0.78} 50 A ${r * 0.78} ${r * 0.78} 0 0 1 50 ${50 - r * 0.78}`} fill="none" stroke={COLOR.white} strokeOpacity="0.45" strokeWidth="4" strokeLinecap="round" />
        <circle cx="50" cy="50" r={Math.min(21, face - 4)} fill={COLOR.black} fillOpacity="0.38" stroke={COLOR.black} strokeOpacity="0.25" strokeWidth="2" />
      </svg>
      <span className="num relative font-bold leading-none" style={{ fontSize: size * (value > 9 ? 0.25 : 0.3), color: COLOR.white }}>{value}</span>
    </span>
  );
}
