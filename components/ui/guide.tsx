/**
 * Auf- und zuklappbare Anleitung bzw. Erläuterung neben einem Formular.
 * Standard: zu — das Formular steht oben, die ausführliche Erklärung holt
 * man sich bei Bedarf. Reines `<details>`: geht ohne JavaScript.
 */
export function Guide({ title, children, testId, open }: { title: string; children: React.ReactNode; testId?: string; open?: boolean }) {
  return (
    <details className="rounded-md border border-line p-3 text-sm" data-testid={testId} open={open}>
      <summary className="cursor-pointer font-medium">{title}</summary>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </details>
  );
}
