import type { ReactNode } from "react";

/**
 * Eigene Strich-Symbole (24er-Raster, `currentColor`) — die App bringt keine
 * Symbol-Bibliothek mit; die wenigen Formen hier reichen für Leiste und
 * Zeilen. Immer `aria-hidden`: Der zugängliche Name steht am Link/Knopf.
 */
const svg = (path: ReactNode, size = 20) => {
  function Icon({ className = "", size: s = size }: { className?: string; size?: number }) {
    return (
      <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
        {path}
      </svg>
    );
  }
  return Icon;
};

export const HomeIcon = svg(<path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5.5h3V20h5V9.5" />);
export const TodayIcon = svg(
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 9.5h17M8 3v4M16 3v4M9 14.5l2 2 4-4" />
  </>,
);
/** Liste mit Häkchen (Sammelseite „Aufgaben“). */
export const TasksIcon = svg(<path d="m4 6.5 1.5 1.5L8.5 5M4 12.5 5.5 14l3-3M4 18.5 5.5 20l3-3M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5" />);
export const FolderIcon = svg(<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />);
export const SearchIcon = svg(
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </>,
);
/** Zwei verbundene Kettenglieder (Freigaben: öffentliche Links). */
export const ShareLinkIcon = svg(<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2" />);
export const TransferIcon = svg(<path d="M7 4v13m0 0-3.5-3.5M7 17l3.5-3.5M17 20V7m0 0-3.5 3.5M17 7l3.5 3.5" />);
export const InboxIcon = svg(<path d="M3.5 13.5 6 5h12l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19zM3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5" />);
/** Notizblatt mit Zeilen (Notizen-Ansicht). */
export const NotesIcon = svg(<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM14.5 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 8.5h3" />);
/** Leeres Blatt: Datei. */
export const FileIcon = svg(<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM14.5 3.5v4h4" />);
/** Bild (Datei mit Vorschau). */
export const ImageIcon = svg(
  <>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="8.5" cy="9.5" r="1.5" />
    <path d="m4 17 4.5-4 3.5 3 3.5-4 5 5" />
  </>,
);
/** Verbundene Kästen: Grafik (Diagramm). */
export const DiagramIcon = svg(<path d="M9 4h6v4.5H9zM3.5 15.5h6V20h-6zM14.5 15.5h6V20h-6zM12 8.5V12M6.5 15.5V12h11v3.5" />);
/** Verzweigung: Git-Repo. */
export const BranchIcon = svg(
  <>
    <circle cx="7" cy="5.5" r="2" />
    <circle cx="7" cy="18.5" r="2" />
    <circle cx="17" cy="8.5" r="2" />
    <path d="M7 7.5v9M17 10.5c0 3.5-3.5 3.5-10 4.5" />
  </>,
);
/** Lesezeichen: gespeicherter Link (Kettenglieder stehen für öffentliche Links). */
export const LinkIcon = svg(<path d="M6.5 4h11v16.5L12 16.5l-5.5 4z" />);
/** Gestapelte Ebenen: Topic (Bereich eines Projekts). */
export const TopicIcon = svg(<path d="m12 4-8.5 4.5L12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5" />);
/** Büroklammer: Anhänge. */
export const AttachmentIcon = svg(<path d="m19 11.5-7.4 7.4a4.6 4.6 0 0 1-6.5-6.5l7.8-7.8a3 3 0 0 1 4.3 4.3l-7.7 7.7a1.5 1.5 0 0 1-2.2-2.1l7-7" />, 16);
/** Weltkugel: für alle im Netz lesbar. */
export const GlobeIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
  </>,
  14,
);
export const CheckIcon = svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, 16);
/** Sechs Punkte: Ziehgriff. */
export const GripIcon = svg(<path strokeWidth="2.6" d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01" />, 16);
/** Pfeil nach links und rechts: an die Breite anpassen. */
export const FitWidthIcon = svg(<path d="M3.5 12h17M7 8.5 3.5 12 7 15.5M17 8.5l3.5 3.5-3.5 3.5" />, 18);
export const HelpIcon = svg(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 16.8v.01" />
  </>,
);
/** Sprechblase mit Zeilen: Aufgabe öffnen bzw. Anmerkung (components/tasks). */
export const RemarkIcon = svg(<path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 4v-4h-2A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5zM8 9h8M8 12h5" />, 18);
export const CalendarAddIcon = svg(<path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4M12 13v4.5M9.75 15.25h4.5" />, 18);
export const PlusIcon =svg(<path d="M12 5v14M5 12h14" />);
export const ChevronIcon = svg(<path d="m9 6 6 6-6 6" />, 16);
export const PinIcon = svg(<path d="M9 4h6l-1 5 3.5 3.5v1.5h-11v-1.5L10 9zM12 14v6" />, 16);
export const MenuIcon = svg(<path d="M4 7h16M4 12h16M4 17h16" />, 22);
export const CloseIcon = svg(<path d="M6 6l12 12M18 6 6 18" />, 20);
export const SidebarIcon = svg(
  <>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M9.5 4.5v15" />
  </>,
  18,
);
export const LockIcon = svg(
  <>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </>,
  14,
);
export const DownloadIcon = svg(<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19.5h14" />);
export const CloudIcon = svg(<path d="M7 18.5h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 9.5a4.5 4.5 0 0 0 1 9zM12 11v5m0-5-2 2m2-2 2 2" />);
/** Durchgestrichenes Auge: ausblenden (nur für mich). */
export const EyeOffIcon = svg(<path d="M3 3l18 18M10.6 6.1A9.6 9.6 0 0 1 12 6c5 0 8.5 4.5 9 6-.3.8-1.2 2.3-2.7 3.6M6.4 7.6C4.6 8.8 3.4 10.6 3 12c.5 1.5 4 6 9 6a9 9 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2" />, 16);
/** Archivkasten: archiviert (für alle schreibgeschützt). */
export const ArchiveIcon = svg(<path d="M3.5 5h17v4h-17zM5 9v10.5h14V9M10 13h4" />, 16);
export const TrashIcon =svg(<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7" />);
