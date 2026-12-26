/**
 * Azalan stok uyarısı ve asgari seviye (ST1-5b; tasarım docs/planlar/surekli-stok.md §11.3, §9.1, §11.6; kullanıcı belgesi
 * docs/STOK-DEFTERI.md › Asgari seviye ve azalan stok): sürekli stoğu açık şubede malzemenin eldeki miktarı (defter) şubenin
 * asgari seviyesiyle (`stock_thresholds`, Tahmini stok'un kritik eşiğiyle aynı kayıt; malzemenin kendi biriminde) karşılaştırılır.
 *
 * - **Bitti:** eldeki sıfır ya da eksi (asgari seviye girilmemiş olsa da).
 * - **Azaldı:** eldeki asgari seviyeye eşit ya da altında.
 * - **Faturasız şube** (§9.1): giriş kaydı tutulmayan kalemde eldeki miktar yalnız düşer; uyarı yalnız dönemde girişi kaydedilmiş
 *   (fatura, mal girişi, transfer, artı düzeltme) ya da başlangıç sayımı asgari seviyenin üstünde olan kalemde çıkar (yoksa her
 *   kalem kendiliğinden "azaldı" olurdu).
 * - Personel (K9) yalnız malzemenin adını ve durumu görür; miktar, asgari seviye ve TL yöneticide.
 */

import type { Dil } from "../dil";
import { miktarBirimi } from "../dil/birim";
import { ortakBicim } from "../dil/ortak-bicim";
import { odemeKartiMetin } from "../odeme-karti-metin";
import type { OnHandLine } from "./eldeki";
import type { StockLedgerKip } from "./mal-girisi";

const EPS = 1e-9;

export type LedgerAlertStatus = "bitti" | "azaldi" | "yeterli";

export const LEDGER_ALERT_LABEL: Record<Exclude<LedgerAlertStatus, "yeterli">, string> = { bitti: odemeKartiMetin.tr.bitti, azaldi: odemeKartiMetin.tr.azaldi };

/** Satırın durumu: eldeki ≤ 0 bitti; eldeki ≤ asgari azaldı; asgari yoksa ya da üstündeyse yeterli */
export function ledgerAlertStatus(qty: number, threshold: number | null | undefined): LedgerAlertStatus {
  if (qty <= EPS) return "bitti";
  if (threshold !== null && threshold !== undefined && threshold > 0 && qty <= threshold + EPS) return "azaldi";
  return "yeterli";
}

/** Dönemde girişi kaydedilmiş mi (başlangıç hariç artı hareket) */
const hasEntry = (l: Pick<OnHandLine, "moves">) => l.moves.some((m) => m.qty > 0 && m.kind !== "baslangic");

export interface LedgerAlert {
  ingredientId: number;
  name: string;
  status: Exclude<LedgerAlertStatus, "yeterli">;
  /** Eldeki ve asgari seviye, sayım biriminde ("1,2 KG"); yalnız yöneticiye gösterilir */
  qtyText: string;
  thresholdText: string | null;
}

/**
 * Şubenin uyarı listesi: önce bitenler, sonra azalanlar (asgari seviyeye oranı küçükten büyüğe), sonra ad. Yeniden sayılması
 * gereken kalem (birimi değişti) uyarı vermez: miktarı güvenilir değil. Faturasız şubede yukarıdaki kural
 */
export function ledgerAlerts(
  lines: readonly Pick<OnHandLine, "ingredientId" | "name" | "qty" | "factor" | "countUnit" | "moves" | "recount" | "openingCountQty">[],
  thresholds: ReadonlyMap<number, number>,
  kip: StockLedgerKip,
  dil: Dil = "tr",
): LedgerAlert[] {
  const out: (LedgerAlert & { ratio: number })[] = [];
  for (const l of lines) {
    if (l.recount) continue;
    const threshold = thresholds.get(l.ingredientId) ?? null;
    const status = ledgerAlertStatus(l.qty, threshold);
    if (status === "yeterli") continue;
    // Bitti uyarısı asgari seviyesi girilmiş ya da dönemde girişi olan kalemde: hiç kullanılmayan, sıfır sayılmış kalem gürültü olmasın
    if (status === "bitti" && threshold === null && !hasEntry(l) && !(l.openingCountQty > EPS)) continue;
    if (kip === "faturasiz" && !hasEntry(l) && !(threshold !== null && l.openingCountQty * l.factor > threshold + EPS)) continue;
    const unit = (own: number) => miktarBirimi(ortakBicim(dil).num(own / l.factor, l.factor >= 1000 ? 2 : 1), l.countUnit, dil);
    out.push({
      ingredientId: l.ingredientId,
      name: l.name,
      status,
      qtyText: unit(l.qty),
      thresholdText: threshold !== null ? unit(threshold) : null,
      ratio: threshold ? l.qty / threshold : -1,
    });
  }
  return out
    .sort((a, b) => (a.status === b.status ? a.ratio - b.ratio || a.name.localeCompare(b.name, "tr") : a.status === "bitti" ? -1 : 1))
    .map((a) => ({ ingredientId: a.ingredientId, name: a.name, status: a.status, qtyText: a.qtyText, thresholdText: a.thresholdText }));
}

/** Süren azalmanın defterdeki izi; miktar taşımaz (azalan haberin yinelenmemesi: src/lib/az-kalan-haberi.ts) */
export interface AzalmaIzi {
  /** Yeterliyken azaltan hareketin günü; dönemin başından beri azsa null */
  bas: string | null;
  /** Son hareketin günü; o gün kapandıysa sonunda "~" (günün kendisinden büyük, ertesi günden küçük) */
  son: string;
  /** Başlangıcın ve bütün girişlerin kısa özü: giriş eklenince, değişince ya da iptal edilince değişir */
  giren: string;
  /** Aynı öz, yalnız azaldığı güne kadarki girişlerle (`bas` dahil): sonraki giriş bu azalmadan önceki düzelme olamaz */
  basaDek: string;
}

/** Kısa öz (FNV-1a; güvenlik için değil, değişikliği görmek için) */
function kisaOz(metin: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < metin.length; i++) h = Math.imul(h ^ metin.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Az kalan satırın izi: hareketler yürüyüş sırasıyla (aynı gün girişler önce), durum bugünkü asgari seviyeyle */
export function azalmaIzi(moves: OnHandLine["moves"], threshold: number | null, today: string): AzalmaIzi {
  const az = (qty: number) => ledgerAlertStatus(qty, threshold) !== "yeterli";
  let qty = 0;
  let onceAz = true;
  let bas: string | null = null;
  moves.forEach((m, i) => {
    qty += m.qty;
    // Başlangıcın katmanları tek harekettir
    if (m.kind === "baslangic" && moves[i + 1]?.kind === "baslangic") return;
    if (!az(qty)) bas = null;
    else if (!onceAz) bas = m.date;
    onceAz = az(qty);
  });
  const son = moves.at(-1)?.date ?? "";
  const girenler = (gun: string) => kisaOz(moves.flatMap((m) => (m.qty > 0 && m.date <= gun ? [`${m.date} ${m.ref ?? m.kind} ${m.qty}`] : [])).join("|"));
  return { bas, son: son && son < today ? `${son}~` : son, giren: girenler(son), basaDek: girenler(bas ?? "") };
}

/** Kartın satır metni: yöneticiye "1,2 KG · asgari 2 KG"; personele yalnız durum (K9) */
export function ledgerAlertText(a: LedgerAlert, amounts: boolean, dil: Dil = "tr"): string {
  const m = odemeKartiMetin(dil);
  if (!amounts) return m[a.status];
  return `${m[a.status]} · ${a.qtyText}${a.thresholdText ? m.asgari(a.thresholdText) : ""}`;
}
