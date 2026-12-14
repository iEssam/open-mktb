import { Logo } from "./Brand";
import { COLOR } from "@/lib/design/tokens";

// Shown below 280px (see .too-narrow in globals.css). The logo's four bars become the characters:
// the blue and yellow bars are squeezed between the red and green ones.
function Squeeze() {
  return (
    <svg viewBox="0 0 220 170" className="too-narrow-art h-auto w-full max-w-[13.5rem]" aria-hidden="true" focusable="false">
      <ellipse cx="110" cy="154" rx="86" ry="5" fill="var(--line-strong)" />
      <g className="squeeze-wall squeeze-wall-start">
        <rect x="10" y="18" width="16" height="132" rx="8" fill="var(--red)" />
        <rect x="14.5" y="26" width="3" height="112" rx="1.5" fill={COLOR.white} opacity=".22" />
      </g>
      <g className="squeeze-wall squeeze-wall-end">
        <rect x="194" y="18" width="16" height="132" rx="8" fill="var(--green)" />
        <rect x="198.5" y="26" width="3" height="112" rx="1.5" fill={COLOR.white} opacity=".22" />
      </g>

      <g className="squeeze-body">
        <path d="M63 100 L29 93" stroke="var(--blue)" strokeWidth="9" strokeLinecap="round" />
        <rect x="62" y="44" width="40" height="106" rx="11" fill="var(--blue)" />
        <path d="M71 68 L79 75 L71 82 M93 68 L85 75 L93 82" stroke="var(--ivory)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <rect x="74" y="90" width="16" height="8" rx="3" fill="var(--ivory)" />
        <path d="M78 90 v8 M82 90 v8 M86 90 v8" stroke="var(--blue)" strokeWidth="1.4" />
      </g>

      <g className="squeeze-body squeeze-body-late">
        <path d="M155 114 L191 107" stroke="var(--yellow)" strokeWidth="9" strokeLinecap="round" />
        <rect x="116" y="66" width="40" height="84" rx="11" fill="var(--yellow)" />
        <path d="M124 84 L134 88 M148 84 L138 88" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="130" cy="95" r="4.2" fill="var(--ink)" />
        <circle cx="142" cy="95" r="4.2" fill="var(--ink)" />
        <circle cx="131.4" cy="93.6" r="1.3" fill={COLOR.white} />
        <circle cx="143.4" cy="93.6" r="1.3" fill={COLOR.white} />
        <ellipse cx="136" cy="111" rx="4" ry="5" fill="var(--ink)" />
      </g>

      <g fill="var(--muted)" opacity=".85">
        <path d="M110 40 c-4 6 -5 9 -5 12 a5 5 0 0 0 10 0 c0 -3 -1 -6 -5 -12z" />
        <path d="M122 28 c-3 4.5 -3.8 6.8 -3.8 9 a3.8 3.8 0 0 0 7.6 0 c0 -2.2 -.8 -4.5 -3.8 -9z" />
      </g>
      <g stroke="var(--faint)" strokeWidth="2.4" strokeLinecap="round" className="squeeze-lines">
        <path d="M36 62 l-10 -5 M36 74 l-12 0 M36 86 l-10 5" />
        <path d="M184 62 l10 -5 M184 74 l12 0 M184 86 l10 5" />
      </g>
    </svg>
  );
}

export function TooNarrow({ title, body }: { title: string; body: string }) {
  return (
    <div className="too-narrow" role="status">
      <Logo size={22} />
      <Squeeze />
      <p className="display mt-1 text-xl">{title}</p>
      <p className="text-sm text-muted">{body}</p>
    </div>
  );
}
