// ============================================================================
// Yardımcılar
// ============================================================================

export const productKey = (p: { name: string; size: string }) => `${p.name}|${p.size}`;

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const monthOfDate = (date: string) => date.slice(0, 7);

/** Türkiye saatine göre bu ay, "YYYY-MM" (sunucu UTC'de çalışsa da ay başında doğru ay döner) */
export function currentMonthTR(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .slice(0, 7);
}

export function yearMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
}

/** x'i adımın katına yukarı yuvarlar (önerilen fiyat 5 ₺'ye) — kayan nokta gürültüsüne karşı toleranslı */
export function ceilTo(x: number, step: number): number {
  if (!Number.isFinite(x) || step <= 0) return 0;
  const q = x / step;
  const r = Math.round(q);
  return (Math.abs(q - r) < 1e-9 ? r : Math.ceil(q)) * step;
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Bölme; payda 0 ise 0 (oran ve pay hesapları; payda yoksa "oran yok" yerine 0 gösterilen yerler) */
export const ratioOrZero = (a: number, b: number) => (b ? a / b : 0);

/** Tedarikçi adından parantez içindeki açıklamayı atar: "Kaldi (ödenmedi)" -> "Kaldi" */
export function normalizeSupplier(s: string): string {
  return s.replace(/\s*\(.*\)\s*$/, "").trim();
}
