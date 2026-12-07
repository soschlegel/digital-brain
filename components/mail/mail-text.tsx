import { linkifyText } from "@/lib/mail/text";

/**
 * Text einer Mail — ausschließlich als Textknoten. Adressen (nur http/https/
 * mailto) werden zu Links in neuem Tab ohne Referer; nichts wird geladen,
 * kein HTML der Mail erreicht je den Browser.
 */
export function MailText({ text }: { text: string }) {
  return (
    <div className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]" data-testid="mail-text">
      {linkifyText(text).map((s, i) =>
        s.kind === "link" ? (
          <a key={i} href={s.href} target="_blank" rel="noopener noreferrer nofollow" className="link">
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </div>
  );
}
