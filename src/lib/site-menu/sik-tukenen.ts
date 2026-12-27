/**
 * İçgörülerin sık tükenen ürünü (docs/ICGORULER.md): son 28 günde Bugün'ün "Tükenenler" kartından en çok ayrı günde
 * "Tükendi" yapılan ürün. Kaynak işlem geçmişinin satırlarıdır (eylem `SOLD_OUT_ACTIONS.close`); AsilPOS kasasında ve sitede
 * yapılan kapatmanın panelde günlüğü yok, sayılmaz. Gün, işlem geçmişinin gösterdiği takvim günüdür (gece yarısı döner, 05:00'te
 * değil): bağlantının açtığı ekrandaki gün başlıkları notun gün sayısıdır. Saf; eşik ve cümle src/lib/calc/icgoruler.ts
 * tukenenIcgorusu, okuyan src/server/data/icgoruler.ts, testi tests/icgoruler-yeni-turler.test.ts.
 */

import { ICGORU_ESIK, type TukenenOlgusu } from "@/lib/calc/icgoruler";
import { aranabilir, dayKey } from "@/lib/islem-gecmisi";
import { addDays } from "@/lib/reminders";

import { SOLD_OUT_ACTIONS } from "./sold-out";

/** Kaydın ayrıntısındaki ürün: "Tiramisu (M, L) · laffogato.net, …" → "Tiramisu"; biçimi tanınmayan ayrıntıda null */
export function tukendiUrunAdi(detail: string | null): string | null {
  const son = detail?.lastIndexOf(" · ") ?? -1;
  if (!detail || son < 0) return null;
  return detail.slice(0, son).replace(/ \((?:M|L)(?:, (?:M|L))*\)$/, "").trim() || null;
}

/**
 * Bağlantının İşlem geçmişi'nde arattığı metin: yalnız sayılan işaretler. "Tükendi: kapalı tutuldu" kaydı da eylemin adını
 * taşır; "QR" (menü) yalnız sitede kapatan işaretin ayrıntısındadır. Ürün sonda: arama uzun adda sondan kısalır
 */
export const tukendiAramasi = (urun: string): string => `${SOLD_OUT_ACTIONS.close} QR ${aranabilir(urun)}`.trim();

/** Pencerenin ilk günü (`bugun`: takvim günü); okuyan da işlem geçmişini buradan başlatır */
export const tukenenIlkGun = (bugun: string): string => addDays(bugun, 1 - ICGORU_ESIK.tukenen.gun);

/** En çok ayrı günde tükenen ürün; aynı günkü yinelenen işaret bir kez, kapalı işaretli gün hiç sayılmaz. Eşitlikte son işareti yeni olan */
export function sikTukenen(rows: readonly { at: Date; detail: string | null }[], bugun: string, isClosed: (date: string) => boolean): TukenenOlgusu | null {
  const ilk = tukenenIlkGun(bugun);
  const gunler = new Map<string, Set<string>>();
  for (const r of rows) {
    const urun = tukendiUrunAdi(r.detail);
    const gun = dayKey(r.at);
    if (!urun || gun < ilk || gun > bugun || isClosed(gun)) continue;
    gunler.set(urun, (gunler.get(urun) ?? new Set()).add(gun));
  }
  const sirali = [...gunler].map(([urun, g]) => ({ urun, gun: g.size, son: [...g].sort().at(-1)! }));
  sirali.sort((a, b) => b.gun - a.gun || (a.son < b.son ? 1 : a.son > b.son ? -1 : a.urun.localeCompare(b.urun, "tr")));
  const [ilki] = sirali;
  return ilki ? { ...ilki, ara: tukendiAramasi(ilki.urun), bas: ilk, bit: bugun } : null;
}
