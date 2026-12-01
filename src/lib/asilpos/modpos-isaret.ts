import { createHash } from "node:crypto";

import { readCoverage } from "../sales-coverage";

import type { ModposDay } from "./modpos-gunler";

/**
 * Kasanın ModPOS dönemi işareti ve son çekimi, saf taraf (docs/ASILPOS.md › ModPOS dönemi › İşaret, günlük ve kasanın
 * son çekimi). Veritabanından okuma ve yazma src/server/asilpos/modpos-isaret.ts'te.
 *
 * İşaret: bağlantı yanıtında `modpos: { isaret }` (`GET /api/panel/pos/baglanti`). Kasa son çektiği işaretten farklı
 * bir işaret görünce ModPOS dönemini (`GET /api/panel/pos/modpos-gunler`) çeker. Sözleşme: 1–64 karakter,
 * `[A-Za-z0-9._:-]`; alan yoksa eski panel ya da şubenin geçiş günü yok.
 */

/** Kasa sözleşmesinin işaret deseni (1–64 karakter) */
export const MODPOS_ISARET_DESENI = /^[A-Za-z0-9._:-]{1,64}$/;

/** Kasanın son çekimi: integration_state › `pos_modpos_kasa:<şube>` = `{ at, gun, isaret }` */
export const modposKasaKey = (branchId: string) => `pos_modpos_kasa:${branchId}`;

/**
 * İşaretin girdileri: şubenin geçiş günü ve dönem içeriğinin veritabanındaki özetleri (her biri veritabanının ürettiği
 * kısa metin: sayı, an ya da md5). Biri değişince işaret değişir; hiçbiri değişmeyince aynı kalır
 */
export interface ModposIsaretGirdisi {
  switchDay: string;
  /** Şubenin içe aktarmaları: sayı, geri alınan sayı, son içe aktarma ve son Geri al anı */
  iceAktarim: string;
  /** Dönem penceresindeki kasa raporları: sayı, uçun okuduğu sütunların özeti, son güncellenme anı */
  rapor: string;
  /** Dönem penceresindeki saklanan föyler: sayı, durum ve parmak izlerinin özeti, son değişiklik anı */
  foy: string;
  /** Dönemin ürün listesi: Satışlar'ın satırları ve bağlı ürünlerin adı ve boyu (ucun ürün bloğunda kullandığı) */
  liste: string;
  /** Listenin son günü: yalnız şubenin dönem aylarındaki kapsamı (modposKapsamOzeti) */
  kapsam: string;
}

/**
 * İşaretin kural sürümü: ucun günleri seçme kuralı (aynı veriden başka yanıt) değişince bir artar. İşaret bir kez
 * değişir, her kasa yeniden çeker (kasa işaret değişince çeker); sonra yine yalnız girdiler değişince değişir.
 * - 1: ilk işaret (30 Kasım 2026); kaynak sırası kasa raporu > kapanmış föy > içe aktarılan.
 * - 2: MP5 (1 Aralık 2026): içe aktarılan ModPOS günü esas (src/lib/asilpos/modpos-gunler.ts MODPOS_UC_SIRASI).
 */
export const MODPOS_ISARET_KURALI = 2;

/**
 * Kısa ve kararlı işaret: kural sürümüyle girdilerin sha256'sının ilk 16 hanesi (yalnız 0-9a-f; sözleşmenin desenine
 * uyar). `kural` yalnız testler içindir (eski sürümün işaretini hesaplamak)
 */
export function modposIsaret(g: ModposIsaretGirdisi, kural: number = MODPOS_ISARET_KURALI): string {
  return createHash("sha256")
    .update(JSON.stringify([kural, g.switchDay, g.iceAktarim, g.rapor, g.foy, g.liste, g.kapsam]))
    .digest("hex")
    .slice(0, 16);
}

/**
 * İşaretin kapsam girdisi: ucun okuduğu kapsamın (readCoverage: şubenin kendi kaydı, kaydı olmayan ayda ortak kayıt)
 * yalnız dönem penceresinin aylarındaki kısmı, ay sırasıyla. Öteki şubenin kendi kaydı ya da pencere dışındaki bir ay
 * işareti oynatmaz (Marina'nın Aralık listesi Tuzla'nın kasasına "yeni içe aktarma" dedirtmez). `shared`:
 * `sales.coverage`, `perBranch`: `sales.coverage.sube` (saklandığı gibi; bozuk alanlar atılır)
 */
export function modposKapsamOzeti(shared: unknown, perBranch: unknown, branchId: string, window: { from: string; to: string }): string {
  const from = window.from.slice(0, 7);
  const to = window.to.slice(0, 7);
  const own = Object.entries(readCoverage(shared, perBranch, branchId))
    .filter(([m]) => m >= from && m <= to)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(own);
}

/** Kasanın son çekiminin kaydı */
export interface ModposKasaKaydi {
  /** 200 yanıtının anı (ISO) */
  at: string;
  /** Yanıttaki gün sayısı */
  gun: number;
  /** Yanıttan önce okunan işaret; okunamadıysa null */
  isaret: string | null;
}

/** Kayıttaki değer; yoksa ya da bozuksa null */
export function readModposKasa(v: unknown): ModposKasaKaydi | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at))) return null;
  if (typeof o.gun !== "number" || !Number.isInteger(o.gun) || o.gun < 0) return null;
  const isaret = typeof o.isaret === "string" && MODPOS_ISARET_DESENI.test(o.isaret) ? o.isaret : null;
  return { at: o.at, gun: o.gun, isaret };
}

/**
 * Ucun günlük satırı (her istekte tek satır; sır ve kişi verisi yok): `[asilpos modpos] anahtar=<şube|-> sube=<şube|->
 * durum=<status> gun=<n> kaynak=kasa_raporu:<n>,foy:<n>,ice_aktarim:<n> gecis=<gün|-> urun=<satır>`. `anahtar` imzanın
 * tuttuğu anahtarın şubesi, `sube` sorgudaki şube (yalnız şube desenine uyuyorsa; değilse `-`)
 */
export function modposGunlukSatiri(r: {
  anahtar: string | null;
  sube: string | null;
  durum: number;
  days?: readonly Pick<ModposDay, "kaynak">[];
  switchDay?: string | null;
  urun?: number;
}): string {
  const days = r.days ?? [];
  const n = (k: ModposDay["kaynak"]) => days.filter((d) => d.kaynak === k).length;
  return (
    `[asilpos modpos] anahtar=${r.anahtar ?? "-"} sube=${r.sube ?? "-"} durum=${r.durum} gun=${days.length} ` +
    `kaynak=kasa_raporu:${n("kasa_raporu")},foy:${n("foy")},ice_aktarim:${n("ice_aktarim")} gecis=${r.switchDay ?? "-"} urun=${r.urun ?? 0}`
  );
}

/**
 * Saatin bulunma eki ("23:15'te", "10:30'da", "09:00'da"): okunuşun son sözcüğüne göre (dakika sıfırsa saatin)
 */
export function saatEki(hhmm: string): string {
  const [h, m] = hhmm.split(":").map((x) => Number(x));
  const n = m ? m : h;
  if (!Number.isInteger(n) || n < 0) return "'de";
  if (n === 0) return "'da"; // sıfır
  const birler = n % 10;
  if (birler) return ["", "'de", "'de", "'te", "'te", "'te", "'da", "'de", "'de", "'da"][birler];
  // on, yirmi, otuz, kırk, elli
  return ["", "'da", "'de", "'da", "'ta", "'de"][Math.floor(n / 10) % 10] ?? "'de";
}

/** Ayarlar › ModPOS geçmişi kartında şubenin satırı */
export interface ModposKasaSatiri {
  tone: "ok" | "warn" | "mute";
  text: string;
}

/**
 * Kartın şube satırı: kasa son çekimde hangi anda kaç gün aldı; hiç almadıysa "Kasa henüz almadı"; şubenin bugünkü
 * işareti kasanın son aldığından farklıysa (yeni içe aktarma, Geri al, dönemde değişen rapor) "yeni içe aktarmayı henüz
 * almadı". İşaretlerden biri okunamadıysa son alım olduğu gibi söylenir. `zaman`: kaydın anı "gg.aa.yyyy ss:dd"
 */
export function modposKasaSatiri(r: { name: string; kayit: ModposKasaKaydi | null; isaret: string | null; zaman: string }): ModposKasaSatiri {
  if (!r.kayit) return { tone: "mute", text: `${r.name}: Kasa henüz almadı` };
  const saat = r.zaman.split(" ").at(-1) ?? "";
  const aldi = `${r.name} kasası bu geçmişi ${r.zaman}${saatEki(saat)} aldı (${r.kayit.gun} gün)`;
  if (r.isaret !== null && r.kayit.isaret !== null && r.isaret !== r.kayit.isaret) {
    return { tone: "warn", text: `${aldi}. Kasa yeni içe aktarmayı henüz almadı; en geç 10 dakika içinde alır` };
  }
  return { tone: "ok", text: aldi };
}
