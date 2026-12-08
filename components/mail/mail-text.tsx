import { linkifyText } from "@/lib/mail/text";

/**
 * Text einer Mail — ausschließlich als Textknoten. Adressen (nur http/https/
 * mailto) werden zu Links in neuem Tab ohne Referer; nichts wird geladen,
 * kein HTML der Mail erreicht je den Browser.
 */
export function MailText({ text, testId = "mail-text" }: { text: string; testId?: string }) {
  return (
    <div className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]" data-testid={testId}>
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

/** Eigener Text einer Mail; erkannter zitierter Vortext eingeklappt (aufklappbar, ohne JavaScript). */
export function MailBody({ body, quoted, testId }: { body: string; quoted: string | null; testId?: string }) {
  return (
    <>
      {body ? <MailText text={body} testId={testId} /> : <p className="text-sm text-muted">Die Mail enthält keinen Text.</p>}
      {quoted && (
        <details className="text-sm" data-testid="mail-quoted">
          <summary className="cursor-pointer text-muted">Zitierten Text anzeigen</summary>
          <div className="mt-2 border-l-2 border-line pl-3">
            <MailText text={quoted} testId="mail-quoted-text" />
          </div>
        </details>
      )}
    </>
  );
}
