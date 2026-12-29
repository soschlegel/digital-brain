import { BranchIcon, DiagramIcon, FileIcon, ImageIcon, LinkIcon, NotesIcon } from "./icons";

const ICON = { NOTE: NotesIcon, FILE: FileIcon, IMAGE: ImageIcon, BOOKMARK: LinkIcon, DIAGRAM: DiagramIcon, REPO: BranchIcon } as const;

export type ContentKind = Exclude<keyof typeof ICON, "IMAGE">;

const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|tiff?)$/i;

/**
 * Strichsymbol je Art eines Inhalts — überall dasselbe (Zeilenkachel,
 * Verweis im Text, „Verwendet in“, „Ähnliches“, Verweis-Dialog). Schmückend
 * (`aria-hidden`): Die Art steht daneben oder am umgebenden Element.
 * `image` bzw. ein Bild-Dateiname (`name`) zeigt bei Dateien das Bildsymbol.
 */
export function KindIcon({ kind, name, image = false, size = 18, className }: { kind: ContentKind; name?: string; image?: boolean; size?: number; className?: string }) {
  const Icon = ICON[kind === "FILE" && (image || (name && IMAGE_NAME.test(name))) ? "IMAGE" : kind];
  return <Icon size={size} className={className} />;
}
