import type { ReactNode } from "react";

import type { ProjectIcon } from "@/lib/projects/icons";

/**
 * Formen der Projektsymbole (lib/projects/icons.ts): eigene Strich-Symbole
 * im 24er-Raster wie components/shell/icons.tsx, Farbe `currentColor` — auf
 * der Farbkachel also in der Textfarbe der Projektfarbe (Kontrast geprüft
 * wie beim Anfangsbuchstaben). Immer `aria-hidden`: Der Name steht daneben.
 */
const SHAPES: Record<ProjectIcon, ReactNode> = {
  haus: <path d="M3.5 11.5 12 4.5l8.5 7M6 9.5V19.5h12V9.5M10 19.5v-5h4v5" />,
  garten: <path d="M12 20v-8M12 12c0-4 2.8-6.5 7-6.5 0 4-2.8 6.5-7 6.5zM12 14.5c0-3-2.2-5-5.5-5 0 3 2.2 5 5.5 5zM7.5 20h9" />,
  arbeit: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3.5 12.5h17" />
    </>
  ),
  code: <path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13" />,
  buch: <path d="M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5V20" />,
  schule: <path d="M2.5 9.5 12 5l9.5 4.5L12 14zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5v5" />,
  herz: <path d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z" />,
  gesundheit: <path d="M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5z" />,
  familie: (
    <>
      <circle cx="8.5" cy="8" r="2.5" />
      <circle cx="16" cy="9" r="2" />
      <path d="M3.5 19.5a5 5 0 0 1 10 0M13.5 15.8a4 4 0 0 1 7 3.7" />
    </>
  ),
  tier: (
    <>
      <circle cx="6.5" cy="10.5" r="1.7" />
      <circle cx="10" cy="6.5" r="1.7" />
      <circle cx="14" cy="6.5" r="1.7" />
      <circle cx="17.5" cy="10.5" r="1.7" />
      <path d="M12 11.5c-3 0-5.5 4-5.5 6.5 0 1.5 1 2.5 2.5 2.5 1.2 0 2-.6 3-.6s1.8.6 3 .6c1.5 0 2.5-1 2.5-2.5 0-2.5-2.5-6.5-5.5-6.5z" />
    </>
  ),
  kueche: <path d="M6.5 3.5v6a2 2 0 0 0 4 0v-6M8.5 9.5v11M17 20.5v-17c-2 1.5-3 4-3 7.5h3" />,
  werkzeug: <path d="M14.5 4.5a4.5 4.5 0 0 0-4.2 6.1L4 16.9 7.1 20l6.3-6.3a4.5 4.5 0 0 0 6.1-4.2l-2.8 2.8-3.2-.8-.8-3.2z" />,
  auto: (
    <>
      <path d="M4.5 16.5v-4L6.5 7h11l2 5.5v4zM4.5 12.5h15" />
      <circle cx="8" cy="16.5" r="1.8" />
      <circle cx="16" cy="16.5" r="1.8" />
    </>
  ),
  fahrrad: (
    <>
      <circle cx="6" cy="16" r="3.5" />
      <circle cx="18" cy="16" r="3.5" />
      <path d="M6 16l3.5-6.5h6.5L18 16M9.5 9.5 12.5 16H6M8.5 6.5h3M14.5 6.5h2l-.5 3" />
    </>
  ),
  reise: <path d="M20.5 3.5 3.5 10.5l6.5 3 3 6.5zM10 13.5l10.5-10" />,
  welt: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.5 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.5-3.5-8.5s1.1-6.1 3.5-8.5z" />
    </>
  ),
  geld: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 8.8a4 4 0 1 0 0 6.4M7.5 11h6M7.5 13.5h6" />
    </>
  ),
  kamera: (
    <>
      <rect x="3.5" y="7" width="17" height="12.5" rx="2" />
      <path d="M8.5 7 10 4.5h4L15.5 7" />
      <circle cx="12" cy="13" r="3.3" />
    </>
  ),
  musik: (
    <>
      <path d="M9 18V6.5l10-2V16" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </>
  ),
  sport: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17M3.5 12h17M6 6c2.8 3 2.8 9 0 12M18 6c-2.8 3-2.8 9 0 12" />
    </>
  ),
  spiel: <path d="M7.5 8.5h9a4 4 0 0 1 4 4.3l-.3 3.2a2.5 2.5 0 0 1-4.3 1.5L14 15.5h-4l-1.9 2a2.5 2.5 0 0 1-4.3-1.5l-.3-3.2a4 4 0 0 1 4-4.3zM8 11v3M6.5 12.5h3M15.5 11.5v.01M17.5 13.5v.01" />,
  idee: <path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1v1h5v-1c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3.5z" />,
  stern: <path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.8l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />,
  termine: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2" />
    </>
  ),
};

export function ProjectIconShape({ icon, size = 16, className = "" }: { icon: ProjectIcon; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      data-icon={icon}
    >
      {SHAPES[icon]}
    </svg>
  );
}
