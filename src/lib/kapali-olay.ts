import { tutarEN } from "./asilpos/otomatik-not";
import type { Dil } from "./dil";
import { geriOku } from "./dil/geri-oku";
import { gunAyi, sistemNotu, zBoslukCumlesi } from "./istek-gorunumu";
import { kapaliOlayMetin, ozelGunMetin } from "./istek-notu-metin";
import { kasaRaporuMetin } from "./kasa-raporu-metin";
import { longDateTR } from "./reminders";
import { MONTH_NAMES, rangeTR } from "./takvim";

/*
 * Kapalı gün olaylarının ve personelin özel günlerinin işlem geçmişindeki ayrıntısı okuyanın dilinde (zil;
 * docs/DIL.md › Saklanan metin). Kayıt Türkçe yazılır (src/server/closed-days.ts, src/lib/ozel-gun.ts specialSummary) ve
 * değişmez; gün, Z no, tutar ve şube adı yazan işlevin kalıbından geri okunur. Test: tests/dil-istek-gorunumu.test.ts.
 */

const TR = kapaliOlayMetin.tr;
const duz = (s: string) => s.replaceAll("\u00a0", " ");
const iki = (n: number) => String(n).padStart(2, "0");

/** "24 Kasım Salı" → o gün ve haftanın gününü taşıyan bir tarih (yılı metinde yok: takvim 28 yılda bir yinelenir) */
function uzunGunOku(metin: string): string | null {
  const [g, ayAdi] = duz(metin).split(" ");
  const ay = MONTH_NAMES.indexOf(ayAdi ?? "") + 1;
  if (!ay || !/^\d{1,2}$/.test(g)) return null;
  for (let yil = 2000; yil < 2028; yil++) {
    const d = `${yil}-${iki(ay)}-${iki(Number(g))}`;
    if (duz(longDateTR(d)) === duz(metin)) return d;
  }
  return null;
}

/** "16–20 Kasım", "27 Haziran – 13 Eylül", "28 Ekim Çarşamba" (rangeTR) */
function aralik(metin: string, dil: Dil): string | null {
  const tek = uzunGunOku(metin);
  if (tek) return rangeTR(tek, tek, dil);
  const p = /^(\d{1,2})(?: (\S+) )?–(?: )?(\d{1,2}) (\S+)$/.exec(duz(metin));
  if (!p) return null;
  const [ay1, ay2] = [MONTH_NAMES.indexOf(p[2] ?? p[4]) + 1, MONTH_NAMES.indexOf(p[4]) + 1];
  return ay1 && ay2 ? rangeTR(`2000-${iki(ay1)}-${iki(Number(p[1]))}`, `2000-${iki(ay2)}-${iki(Number(p[3]))}`, dil) : null;
}

/** Kalkan işaretin nedeni: tek şubede yalnız neden, bölünen işarette "Marina: neden · Tuzla kapalı kalıyor" */
function neden(metin: string, dil: Dil): string | null {
  const m = kapaliOlayMetin(dil);
  const tam = sistemNotu(metin, dil);
  if (tam) return tam;
  const son = metin.lastIndexOf(" · ");
  const kalan = son < 0 ? null : geriOku(TR.kapaliKalan, metin.slice(son + 3));
  if (kalan) {
    const once = neden(metin.slice(0, son), dil);
    return once && `${once} · ${m.kapaliKalan(kalan[0])}`;
  }
  const s = geriOku(TR.subede, metin);
  const n = s && sistemNotu(s[1], dil);
  return s && n ? m.subede(s[0], n) : null;
}

/** "25 Kasım açılışı 23 Kasım devriyle tutmuyor: 600 ₺ az" (openingText) */
function acilisCumlesi(metin: string, dil: Dil): string | null {
  const [tr, m] = [kasaRaporuMetin.tr.closedDays, kasaRaporuMetin(dil).closedDays];
  for (const yon of ["az", "fazla"] as const) {
    const p = geriOku((bas: string, tutar: string) => tr.tutmuyor(bas, tutar, tr[yon]), metin);
    const gunler = p && geriOku(tr.acilisiDevriyle, p[0]);
    const [d1, d2] = gunler ? [gunAyi(gunler[0], dil), gunAyi(gunler[1], dil)] : [null, null];
    if (p && d1 && d2) return m.tutmuyor(m.acilisiDevriyle(d1, d2), tutarEN(p[1]), m[yon]);
  }
  return null;
}

function kapaliGun(metin: string, dil: Dil): string | null {
  const m = kapaliOlayMetin(dil);
  /** Kalıbın günü ve kalanı; ikisi de tanınırsa öbür dilin cümlesi */
  const dene = (kur: (gun: string, kalan: string) => string, hedef: (gun: string, kalan: string) => string, kalan: (x: string, dil: Dil) => string | null): string | null => {
    const p = geriOku(kur, metin);
    const [gun, son] = p ? [uzunGunOku(p[0]), kalan(p[1], dil)] : [null, null];
    return gun && son ? hedef(longDateTR(gun, dil), son) : null;
  };
  const rapor = geriOku(TR.araligaRapor, metin);
  const gun = rapor && uzunGunOku(rapor[0]);
  if (gun) return m.araligaRapor(longDateTR(gun, dil));
  return dene(TR.araligaKanit, m.araligaKanit, sistemNotu) ?? dene(TR.araligaBosluk, m.araligaBosluk, zBoslukCumlesi) ?? dene(TR.acilis, m.acilis, acilisCumlesi) ?? dene(TR.kaldirildi, m.kaldirildi, neden);
}

function ozelGun(metin: string, dil: Dil): string | null {
  const [tr, m] = [ozelGunMetin.tr, ozelGunMetin(dil)];
  const ayrac = metin.indexOf(" · ");
  const gunler = ayrac < 0 ? null : aralik(metin.slice(0, ayrac), dil);
  if (!gunler) return null;
  const kalan = metin.slice(ayrac + 3);
  for (const [k, ad] of Object.entries(tr.tur)) {
    const bas = kalan.lastIndexOf(` (${ad}`);
    const etki = bas < 0 ? null : /^(?:, (?:(etkisi bilinmiyor)|([+−])%(\d+)))?\)$/.exec(kalan.slice(bas + ad.length + 2));
    if (!etki) continue;
    const ek = etki[1] ? `, ${m.etkisiBilinmiyor}` : etki[2] ? `, ${m.yuzde(etki[2], etki[3])}` : "";
    return m.ozet(gunler, kalan.slice(0, bas), `${m.tur[k as keyof typeof m.tur]}${ek}`);
  }
  return null;
}

/** Olayın ayrıntısı okuyanın dilinde; tanınmayan (eski) yazımda ham Türkçe yerine kaydın yeri */
export function kapaliOlayAyrintisi(metin: string, dil: Dil): string {
  if (dil === "tr" || !metin) return metin;
  return kapaliGun(metin, dil) ?? ozelGun(metin, dil) ?? kapaliOlayMetin(dil).tanimsiz;
}
