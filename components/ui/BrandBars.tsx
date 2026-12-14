const COLORS = ["var(--red)", "var(--blue)", "var(--yellow)", "var(--green)"];
const HEIGHTS = [70, 100, 82, 92];

/**
 * MKTB's four bars. By default they rise in once; `loading` makes them pulse; `still` draws them
 * with no animation at all (the logo).
 */
export function BrandBars({ height = 56, width = 10, gap = 6, className = "", loading = false, still = false }: { height?: number; width?: number; gap?: number; className?: string; loading?: boolean; still?: boolean }) {
  return (
    <span className={`inline-flex items-end ${className}`} style={{ height, gap }} aria-hidden>
      {COLORS.map((color, index) => (
        <span
          key={color}
          className={still ? undefined : loading ? "mk-bar mk-bar-loading block" : "mk-bar block"}
          style={still ? { width, height: `${HEIGHTS[index]}%`, background: color, borderRadius: width } : { width, height: `${HEIGHTS[index]}%`, background: color, borderRadius: width, animationDelay: `${index * 90}ms` }}
        />
      ))}
    </span>
  );
}
