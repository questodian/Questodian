// Questodian's icons: drawn here (not emoji, which need an emoji font that some systems don't
// have), on a 24 × 24 grid in one line style. An icon takes the size and colour of the text
// around it. `<Icon name="d20" />`; with `label`, it's announced (otherwise it's decoration).

import type { ReactNode, SVGProps } from "react";

const dot = (x: number, y: number) => `M${x} ${y}h.01`;
const filled = { fill: "currentColor" } as const;

const ICONS = {
  // ------------------------------------------------------------- dice and play
  d20: <path d="M12 2l8.7 5v10L12 22l-8.7-5V7zM12 9l5 7.5H7zM12 2v7M12 9L3.3 7M12 9l8.7-2M7 16.5L3.3 7M7 16.5L3.3 17M7 16.5L12 22M17 16.5L20.7 7M17 16.5l3.7 .5M17 16.5L12 22" />,
  swords: <path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5L18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2" />,
  gamepad: (
    <>
      <path d="M7 6.5h10a5 5 0 0 1 4.9 5.9l-.8 4.4a2.8 2.8 0 0 1-4.9 1.3L14.6 16H9.4l-1.6 2.1a2.8 2.8 0 0 1-4.9-1.3l-.8-4.4A5 5 0 0 1 7 6.5zM7.6 9.8v4.4M5.4 12h4.4" />
      {/* The face buttons in their usual colours: Y, B, A, X. */}
      <circle cx="16.8" cy="9.9" r="1.15" fill="#e8b630" stroke="none" />
      <circle cx="18.9" cy="12" r="1.15" fill="#e5484d" stroke="none" />
      <circle cx="16.8" cy="14.1" r="1.15" fill="#3fb950" stroke="none" />
      <circle cx="14.7" cy="12" r="1.15" fill="#3b8eea" stroke="none" />
    </>
  ),
  book: <path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5v13" />,
  present: <path d="M3 4h18v11H3zM12 15v4M8 21h8M10 7.5v4l3.5-2z" />,
  pin: <path d="M9 3h6M10 3v6l-3 4h10l-3-4V3M12 13v8" />,

  // ------------------------------------------------------------- map tools
  hand: <path d="M7 13V6.5a1.5 1.5 0 0 1 3 0V11M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 12V8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L4 15a1.6 1.6 0 0 1 2.6-1.8L7 14" />,
  brush: <path d="M19.5 3.5a1.8 1.8 0 0 1 2.5 2.5L13 15l-3-3zM10 12c-2.2 0-4 1.6-4 4 0 1.6-1 3-3 3.5 4.5 1.5 10 0 10-4.5" />,
  bucket: <path d="M5 9h13l-1.6 11H6.6zM7.5 9a4 4 0 0 1 8 0M20.5 12.5c0 1.6-1 2.6-1 3.6a1 1 0 0 0 2 0c0-1-1-2-1-3.6" />,
  eraser: <path d="M16.5 3.5l4 4a1.5 1.5 0 0 1 0 2.1L11 19H7l-3.5-3.5a1.5 1.5 0 0 1 0-2.1L14.4 3.5a1.5 1.5 0 0 1 2.1 0zM9 9l6 6M11 19h9" />,
  wall: <path d="M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19" />,
  token: <circle cx="12" cy="12" r="7" {...filled} />,
  fog: <path d="M7 18h10.5a4 4 0 0 0 .6-8A6 6 0 0 0 6.4 10 4 4 0 0 0 7 18z" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,

  // ------------------------------------------------------------- map markers
  "map-pin": <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" />,
  door: <path d={`M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18${dot(15, 12)}`} />,
  ladder: <path d="M8 2v20M16 2v20M8 6h8M8 10.5h8M8 15h8M8 19.5h8" />,
  coins: <path d="M3 7c0 1.4 2.7 2.5 6 2.5S15 8.4 15 7s-2.7-2.5-6-2.5S3 5.6 3 7zM3 7v4c0 1.4 2.7 2.5 6 2.5M3 11v4c0 1.4 2.7 2.5 6 2.5M16 10.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z" />,
  key: <path d="M7.5 11.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10.5 12.5L20 3M17 6l2.5 2.5M14.5 8.5l2 2" />,
  warning: <path d={`M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4.5${dot(12, 17.5)}`} />,
  skull: (
    <>
      <path d="M12 2.5a8 8 0 0 0-8 8c0 2.6 1.2 4.6 3 5.8V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3.7c1.8-1.2 3-3.2 3-5.8a8 8 0 0 0-8-8zM10 21v-2.5M14 21v-2.5" />
      <circle cx="9" cy="11" r="1.6" {...filled} />
      <circle cx="15" cy="11" r="1.6" {...filled} />
    </>
  ),
  flame: <path d="M12 2.5c1 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.4 1.2-4 2.5-5 .2 2 1 3 2 3.5-.5-3.5.5-6.5 1-9.5z" />,
  tent: <path d="M3 20L12 4l9 16M2 20h20M9 20l3-6 3 6" />,
  tree: <path d="M12 2L6.5 9.5h3L5 15.5h4L4.5 20h15L15 15.5h4l-4.5-6h3zM12 20v2.5" />,
  mountain: <path d="M2.5 20L9 8l3.5 6L15 10l6.5 10zM7.2 11.3l1.8 1.2 1.6-1.3" />,
  castle: <path d="M2 21h20M3 21V8h2.5v2H8V8h2.5v2h3V8H16v2h2.5V8H21v13M10 21v-4a2 2 0 0 1 4 0v4" />,
  house: <path d="M3 11l9-7.5 9 7.5M5 9.5V21h14V9.5M10 21v-6h4v6" />,
  anchor: <path d="M12 7v14M12 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM5 13H3a9 9 0 0 0 18 0h-2M8 10h8" />,
  person: <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0" />,
  question: <path d={`M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.3 9a2.8 2.8 0 0 1 5.4 1c0 2-2.7 2.5-2.7 4${dot(12, 17.5)}`} />,
  star: <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />,

  // ------------------------------------------------------------- the app
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  logo: <path d="M12 3c.6 4.8 2.2 6.4 7 7-4.8.6-6.4 2.2-7 7-.6-4.8-2.2-6.4-7-7 4.8-.6 6.4-2.2 7-7z" {...filled} />,
  settings: <path d="M19.2 10.5l2.2.3v2.4l-2.2.3-1.1 2.5 1.4 1.8-1.7 1.7-1.8-1.4-2.5 1.1-.3 2.2h-2.4l-.3-2.2L8 18.1l-1.8 1.4-1.7-1.7 1.4-1.8-1.1-2.5-2.2-.3v-2.4l2.2-.3L5.9 8 4.5 6.2l1.7-1.7L8 5.9l2.5-1.1.3-2.2h2.4l.3 2.2 2.5 1.1 1.8-1.4 1.7 1.7L18.1 8zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />,
  theme: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 0 0 18z" {...filled} />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M4.5 12.5l5 5L19.5 7" />,
  info: <path d={`M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5${dot(12, 7.5)}`} />,
  "chevron-right": <path d="M9 6l6 6-6 6" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  "chevron-up": <path d="M6 15l6-6 6 6" />,
  backspace: <path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7zM12.5 9.5l5 5M17.5 9.5l-5 5" />,
  again: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5" />,
  restore: <path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4.5h4.5" />,
  pencil: <path d="M15.5 4.5l4 4L8 20H4v-4zM13 7l4 4" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 17v3h16v-3" />,
  upload: <path d="M12 15V3M7 8l5-5 5 5M4 17v3h16v-3" />,
  eye: <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />,
  grip: <path d={`${dot(9, 6)}${dot(15, 6)}${dot(9, 12)}${dot(15, 12)}${dot(9, 18)}${dot(15, 18)}`} strokeWidth="3" />,
  more: <path d={`${dot(5, 12)}${dot(12, 12)}${dot(19, 12)}`} strokeWidth="3" />,
  "eye-off": <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 3l18 18" />,

  // ------------------------------------------------------------- proficiency
  "prof-none": <circle cx="12" cy="12" r="6.5" />,
  "prof-half": (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 5.5a6.5 6.5 0 0 0 0 13z" {...filled} />
    </>
  ),
  "prof-full": <circle cx="12" cy="12" r="6.5" {...filled} />,
  "prof-expert": (
    <>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="3" {...filled} />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** Colours for icons of things (gold coins, a green tree); the app's controls (menu, close,
 *  chevrons…) take the text's colour. Each is a theme colour (styles/app.css `.tint-*`). */
type Tint = "accent" | "red" | "green" | "gold" | "blue" | "brown" | "grey";
const TINT: Partial<Record<IconName, Tint>> = {
  d20: "accent", logo: "accent", "prof-half": "accent", "prof-full": "accent", "prof-expert": "accent",
  book: "brown", present: "blue", pin: "red", info: "blue",
  "map-pin": "red", door: "brown", ladder: "brown", coins: "gold", key: "gold", warning: "gold", skull: "grey",
  flame: "red", tent: "green", tree: "green", mountain: "grey", castle: "grey", house: "brown", anchor: "blue",
  person: "blue", question: "blue", star: "gold",
};
/** The same colours as the light theme's, for markers drawn on a map (which is light in either
 *  theme, and is exported without the app's styles). */
const ON_MAP: Record<Tint, string> = {
  accent: "#b9550f", red: "#b3261e", green: "#2c7a47", gold: "#a8701a", blue: "#23709a", brown: "#8a5a30", grey: "#5b5248",
};
export const mapColour = (name: IconName) => ON_MAP[TINT[name] ?? "grey"];
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function Icon({ name, label, className = "", ...svg }: { name: IconName; label?: string } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg {...svg} className={`icon ${TINT[name] ? `tint-${TINT[name]}` : ""} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {label && <title>{label}</title>}
      {ICONS[name]}
    </svg>
  );
}

// Map markers are saved with their emoji (maps made before these icons, backups and other
// devices all have them), so each emoji names its icon.
export const MARKER_ICON: Record<string, IconName> = {
  "📍": "map-pin", "🚪": "door", "🪜": "ladder", "💰": "coins", "🗝️": "key", "⚠️": "warning", "☠️": "skull", "🔥": "flame",
  "⛺": "tent", "🌲": "tree", "⛰️": "mountain", "🏰": "castle", "🏠": "house", "⚓": "anchor",
  "👤": "person", "❓": "question", "⭐": "star",
  // No longer offered; markers saved with them show the nearest one that is.
  "👹": "skull", "🐉": "skull", "⛪": "house",
};
