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
  // A dragon's head breathing fire, traced from a free image the project was given; filled, as
  // the image is.
  monster: <path fill="currentColor" stroke="none" fillRule="evenodd" d="M6.58 21.19C5.73 20.73 4.29 19.38 3.78 18.55C3.29 17.76 3.09 17.06 3.08 16.21C3.08 15.48 3.15 15.16 3.43 14.71C3.50 14.58 3.56 14.47 3.56 14.46C3.55 14.45 3.25 14.66 2.89 14.91C2.54 15.17 2.23 15.38 2.21 15.38C2.10 15.38 2.07 14.11 2.16 13.66C2.43 12.40 3.16 11.34 4.20 10.70L4.60 10.45L4.16 10.23C3.38 9.85 2.35 9.10 1.81 8.54C1.61 8.33 1.62 8.32 1.89 8.38C2.24 8.46 4.10 8.44 4.65 8.36C5.44 8.24 6.41 8.05 6.41 8.02C6.41 8.01 6.30 7.95 6.17 7.90C6.04 7.85 5.61 7.65 5.23 7.46C2.83 6.30 1.20 4.85 0.17 2.99L0.03 2.74L0.30 2.99C1.65 4.23 3.45 5.15 5.40 5.58C6.09 5.73 6.08 5.74 5.80 5.43C5.29 4.88 4.94 4.34 4.67 3.70C4.54 3.38 4.33 2.72 4.35 2.72C4.36 2.72 4.57 2.97 4.83 3.28C6.23 5.00 7.37 5.73 9.03 5.97C9.57 6.05 11.03 6.05 11.87 5.97C12.23 5.94 12.54 5.93 12.59 5.95C12.69 5.98 13.57 6.76 13.62 6.86C13.73 7.04 13.96 7.11 14.41 7.08C15.55 7.01 15.71 6.96 15.93 6.66C16.10 6.43 16.16 6.39 16.42 6.36C16.75 6.31 16.87 6.38 17.14 6.74C17.42 7.13 17.48 7.34 17.45 7.95C17.43 8.47 17.34 8.69 16.98 9.03L16.77 9.24L16.90 9.00C16.97 8.87 17.03 8.74 17.03 8.72C17.03 8.70 16.86 8.65 16.65 8.63C16.13 8.56 16.08 8.59 15.80 9.13C15.49 9.73 15.48 9.73 15.43 9.19C15.40 8.95 15.38 8.74 15.37 8.73C15.34 8.70 14.41 8.95 14.15 9.05C13.62 9.26 13.08 9.72 13.08 9.96C13.08 10.23 13.90 11.10 14.36 11.33C14.86 11.58 14.92 11.57 15.26 11.13L15.37 10.98L15.37 11.23C15.38 11.60 15.52 11.77 15.85 11.77C16.03 11.76 16.07 11.74 16.18 11.53C16.29 11.32 16.38 11.21 16.54 11.11C16.68 11.02 16.71 11.04 16.65 11.20C16.63 11.26 16.61 11.59 16.60 11.92L16.59 12.53L16.46 12.66C16.21 12.93 14.74 13.78 14.67 13.70C14.66 13.69 14.74 13.55 14.86 13.38C14.98 13.21 15.08 13.05 15.08 13.04C15.08 13.00 14.22 12.71 13.24 12.42C12.56 12.21 11.57 12.18 10.98 12.35C10.47 12.50 9.61 12.94 9.09 13.33C8.63 13.68 7.56 14.63 7.56 14.70C7.56 14.72 7.54 14.74 7.51 14.74C7.45 14.74 7.49 14.56 7.65 14.15C7.87 13.57 8.54 12.61 9.52 11.48C9.93 11.01 9.99 10.92 9.89 10.92C9.78 10.92 8.28 11.32 7.94 11.44C5.84 12.18 4.78 13.75 4.78 16.10C4.79 17.77 5.40 19.38 6.61 20.89C6.79 21.11 6.92 21.30 6.92 21.32C6.91 21.34 6.76 21.29 6.58 21.19zM9.69 20.30C8.67 20.18 7.98 19.80 7.13 18.91C6.19 17.93 5.87 17.04 5.92 15.55C5.93 14.95 6.08 13.92 6.14 13.98C6.15 13.99 6.17 14.19 6.20 14.42C6.45 16.60 7.55 18.22 9.47 19.26C10.17 19.63 11.32 20.01 12.06 20.11C12.18 20.13 12.27 20.15 12.27 20.16C12.17 20.25 10.18 20.36 9.69 20.30zM10.45 18.35C8.83 17.53 8.32 16.37 9.01 15.02C9.17 14.68 9.39 14.36 9.32 14.55C8.90 15.70 8.99 16.61 9.60 17.42C9.91 17.84 10.13 18.02 10.90 18.51C11.10 18.64 10.84 18.54 10.45 18.35zM19.82 11.44C19.50 11.39 19.15 11.28 18.73 11.06C18.13 10.77 17.69 10.59 17.29 10.49C16.93 10.41 16.92 10.41 17.59 10.27C18.46 10.08 18.91 9.77 19.22 9.15C19.64 8.28 19.98 8.06 20.94 7.99C21.86 7.93 22.15 7.58 21.88 6.87C21.77 6.60 21.80 6.57 21.98 6.75C22.44 7.20 22.52 7.97 22.16 8.39C22.08 8.48 21.83 8.65 21.58 8.79C21.20 9.00 21.13 9.06 21.08 9.19C20.88 9.70 21.72 10.06 22.27 9.70C22.37 9.63 22.47 9.53 22.49 9.48C22.61 9.22 22.67 9.46 22.58 9.80C22.29 10.85 21.03 11.61 19.82 11.44zM23.11 8.47L22.97 8.41L23.10 8.27C23.37 7.99 23.51 7.44 23.41 7.01C23.36 6.78 23.37 6.75 23.47 6.90C23.58 7.06 23.60 7.30 23.56 7.73C23.52 8.14 23.56 8.22 23.73 8.15C23.79 8.12 23.87 8.03 23.92 7.95L24.00 7.79L24.00 7.92C24.00 8.08 23.82 8.37 23.66 8.47C23.51 8.55 23.30 8.56 23.11 8.47zM12.55 7.94C12.79 7.86 13.31 7.60 13.28 7.58C13.24 7.53 12.13 7.43 11.66 7.43C11.24 7.43 11.05 7.41 10.89 7.35L10.67 7.28L10.75 7.40C11.16 7.98 11.85 8.19 12.55 7.94zM22.71 6.31C22.75 5.89 22.71 5.75 22.45 5.48C22.18 5.20 22.13 5.09 22.13 4.79C22.14 4.45 22.19 4.36 22.26 4.56C22.32 4.76 22.47 4.94 22.71 5.10C23.03 5.32 23.15 5.53 23.15 5.86C23.15 6.15 23.09 6.28 22.90 6.45C22.70 6.61 22.68 6.60 22.71 6.31z" />,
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
  flame: "red", tent: "gold", tree: "green", mountain: "grey", castle: "grey", house: "brown", anchor: "blue",
  person: "blue", monster: "red", question: "blue", star: "gold",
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
  "👤": "person", "👹": "monster", "❓": "question", "⭐": "star",
  // No longer offered; markers saved with them show the nearest one that is.
  "🐉": "monster", "⛪": "house",
};
