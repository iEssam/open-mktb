/**
 * Design tokens that JavaScript needs as values. Everything else is a CSS token in
 * app/globals.css, used through Tailwind classes. See docs/DESIGN-SYSTEM.md.
 *
 * Values that exist on both sides (the theme colour, easings, shadows used in inline styles)
 * are checked against app/globals.css by tests/design-tokens.test.cjs.
 *
 * Names marked legacy are near-duplicates kept so existing screens stay pixel-identical.
 * Do not use them in new code.
 */

/** Colours that stay the same in both themes, as CSS references for inline styles. */
export const COLOR = {
  white: "#fff",
  black: "#000",
  onLight: "var(--on-light)",
  onDark: "var(--on-dark)",
  brandInk: "var(--brand-ink)",
  charcoal: "var(--charcoal)",
  charcoal2: "var(--charcoal-2)",
  toast: "var(--toast)",
  toastText: "var(--toast-text)",
  bannerDanger: "var(--banner-danger)",
  bannerWarning: "var(--banner-warning)",
} as const;

/** The landing page's dark security section. */
export const LANDING_DARK = {
  bg: "var(--landing-bg)",
  text: "var(--landing-text)",
  body: "var(--landing-body)",
  muted: "var(--landing-muted)",
  panel: "var(--landing-panel)",
  well: "var(--landing-well)",
  code: "var(--landing-code)",
  ok: "var(--landing-ok)",
} as const;

/**
 * The browser and installed-app theme colour (viewport themeColor, manifest). It must be a
 * literal colour, not a CSS variable. Equals the dark theme's --bg.
 */
export const META_THEME_COLOR = "#111110";

/** Third-party logo colours. They belong to the logos, not to MKTB's palette. */
export const LOGO = {
  claude: "#D97757",
  gitlabRed: "#E24329",
  gitlabOrange: "#FC6D26",
  gitlabYellow: "#FCA326",
} as const;

/** Box shadows for inline styles. The class equivalents are shadow-* in app/globals.css. */
export const SHADOW = {
  hairline: "inset 0 0 0 0.5px var(--line-strong)",
  divider: "0 1px 0 var(--line)",
  /** Separates an avatar or status dot from what it overlaps. */
  ringBg: "0 0 0 2px var(--bg)",
  /** The selected cover swatch in onboarding. */
  selected: "0 0 0 2px var(--bg), 0 0 0 4px var(--text)",
  /** The faint edge of an avatar without a photo. */
  avatarEdge: "inset 0 0 0 0.5px rgba(0,0,0,.08)",
  /** The soft button. */
  soft: "inset 0 0 0 0.5px var(--line-strong), 0 1px 2px rgba(0,0,0,.04)",
  toast: "0 7px 18px -7px rgb(0 0 0 / .34), 0 1px 3px rgb(0 0 0 / .18), inset 0 0 0 0.5px rgb(255 255 255 / .13)",
} as const;

/** Easing curves for Motion. The CSS equivalents are --ease-* in app/globals.css. */
export const EASE = {
  /** The standard curve. */
  outQuint: [0.22, 1, 0.36, 1],
  /** Theme switch. */
  reveal: [0.6, 0, 0.3, 1],
  /** Bars growing in. */
  rise: [0.2, 0.9, 0.2, 1],
  /** legacy: the Kanban drop bar. Use rise. */
  legacyRise08: [0.2, 0.8, 0.2, 1],
  /** The toast's check mark drawing in. */
  draw: [0.3, 0, 0.2, 1],
} as const;

/** Motion durations in seconds, named by milliseconds. */
export const DURATION = {
  ms100: 0.1,
  ms110: 0.11,
  ms120: 0.12,
  ms150: 0.15,
  ms160: 0.16,
  ms180: 0.18,
  ms200: 0.2,
  ms220: 0.22,
  ms250: 0.25,
  ms260: 0.26,
  ms280: 0.28,
  ms300: 0.3,
} as const;

/** Spring configs for Motion, named by what they move. */
export const SPRING = {
  /** The sliding highlight under the selected tab or segment. */
  indicator: { type: "spring", stiffness: 500, damping: 40 },
  /** legacy: the sidebar's selected item. Use indicator. */
  legacyNavIndicator: { type: "spring", stiffness: 500, damping: 42 },
  /** Bottom sheets and centred panels coming in. */
  sheet: { type: "spring", stiffness: 380, damping: 34 },
  /** legacy: the task sheet. Use sheet. */
  legacyTaskSheet: { type: "spring", stiffness: 380, damping: 40 },
  /** The nudge card. */
  nudge: { type: "spring", stiffness: 380, damping: 30 },
  /** A switch knob. */
  toggle: { type: "spring", stiffness: 600, damping: 35 },
  /** An icon that swaps with a pop, such as the lock in the project form. */
  pop: { type: "spring", stiffness: 520, damping: 18 },
  /** A bar in a gauge growing in. */
  bar: { type: "spring", stiffness: 420, damping: 22 },
  /** The sprint stamp landing. */
  stamp: { type: "spring", stiffness: 420, damping: 24 },
  /** Something dragged returning to its place. */
  dragReturn: { type: "spring", stiffness: 420, damping: 30 },
  /** The floating action bar in prep. */
  dock: { type: "spring", stiffness: 420, damping: 36 },
  /** The command menu's results resizing. */
  command: { type: "spring", stiffness: 700, damping: 48, mass: 0.6 },
  /** The command menu opening. */
  commandOpen: { type: "spring", duration: 0.3, bounce: 0.12 },
  /** A planning card flipping over. */
  flip: { type: "spring", stiffness: 200, damping: 20 },
} as const;

/** useSpring options for the toast stretching as it is dragged. */
export const STRETCH_SPRING = { stiffness: 700, damping: 42 } as const;

/**
 * Viewport widths in px. Tailwind's sm–2xl are its defaults (40rem–96rem at 16px);
 * root is where app/globals.css raises the root font size; tooNarrow is where the
 * too-narrow screen replaces the app.
 */
export const BREAKPOINT = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
  root17: 1440,
  root18: 1680,
  root19: 1880,
  tooNarrow: 280,
} as const;

/** Stacking order, for the rare z-index set from JavaScript. Mirrors --z-index-* in app/globals.css. */
export const Z = {
  raised: 10,
  sticky: 20,
  nav: 30,
  dropdown: 40,
  sheet: 50,
  dialog: 55,
  float: 60,
  command: 70,
  menu: 80,
  popover: 90,
  banner: 200,
  takeover: 300,
} as const;
