/**
 * QR-Code einer Teilen-Adresse (docs/komponenten/teilen-links.md#oberfläche).
 * Erzeugt lokal mit dem Paket `qrcode` — im Browser, ohne fremden Dienst
 * und ohne Ausnahme in der CSP (`img-src data:` ist ohnehin erlaubt).
 *
 * Feste Farben Schwarz auf Weiß, auch im Dunkelmodus: Viele Kamera-Apps
 * lesen invertierte Codes nicht. Ruhezone 4 Module (Vorgabe der Norm), damit
 * der Code auch auf dunklem Grund oder ausgedruckt erkannt wird.
 */
import type { QRCodeErrorCorrectionLevel } from "qrcode";

export const SHARE_QR_OPTIONS = {
  errorCorrectionLevel: "M" as QRCodeErrorCorrectionLevel,
  margin: 4,
  color: { dark: "#000000", light: "#ffffff" },
};

/** Kantenlänge des PNG zum Herunterladen (Pixel) — groß genug für Druck und Folien. */
export const SHARE_QR_PNG_WIDTH = 640;

export type ShareQr = { svgDataUrl: string; pngDataUrl: string };

/** SVG (Anzeige, Download) und PNG (Download) für die vollständige Adresse. */
export async function shareQr(url: string): Promise<ShareQr> {
  const QRCode = (await import("qrcode")).default;
  const svg = await QRCode.toString(url, { ...SHARE_QR_OPTIONS, type: "svg" });
  const pngDataUrl = await QRCode.toDataURL(url, { ...SHARE_QR_OPTIONS, type: "image/png", width: SHARE_QR_PNG_WIDTH });
  return { svgDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, pngDataUrl };
}

/** Dateiname für den Download, ohne Token (der gehört nicht in Downloadlisten oder Dateisysteme). */
export function shareQrFileName(title: string | undefined, ext: "png" | "svg"): string {
  // Umlaute ausschreiben, alles andere außer a–z und Ziffern wird Bindestrich.
  const base = (title ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `qr-${base || "freigabe"}.${ext}`;
}
