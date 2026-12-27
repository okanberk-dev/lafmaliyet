import { type BackfillItem, type BackfillKind, backfillForeignTargetText, backfillKindLabel, REVIEW_UNDATED } from "./branch-backfill";
import { acilisOncesiMetin } from "./branch-backfill-metin";
import { MONTH_NAMES, monthTitle } from "./closed-period";
import type { Dil } from "./dil";
import { ayracEN, geriOku, kalipCevir } from "./dil/geri-oku";
import { cozHata, hataKalibiKaydet } from "./dil/hata";
import { kayitliAciklama, kayitliKategori } from "./harcama-kayit-metin";
import { PARA_BIRIMLERI } from "./sube-tipi";
import { subeMetin } from "./sube-metin";
import { paraBirimiAdi } from "./yabanci-rapor";

/**
 * Açılış öncesi kayıtların listesi okuyanın dilinde. Satırları sunucu Türkçe kurar (src/server/branch-backfill.ts): başlık
 * işlem geçmişine ve toplu atamanın saklı kaydına da yazılır. Burada yalnız panelin kendi sözü çevrilir; kişinin yazdığı ad,
 * açıklama ve serbest tarih olduğu gibi kalır. Türkçede aynı nesne döner
 */

const tr = acilisOncesiMetin.tr;
const en = acilisOncesiMetin.en;

/** "Ekim 2026" → "October 2026"; ay adı değilse olduğu gibi */
function ayEN(yazim: string): string {
  const [ad, yil] = yazim.split(" ");
  const i = MONTH_NAMES.indexOf(ad); // dil-sabit: sunucunun Türkçe ay adı aranır
  return i < 0 || !/^\d{4}$/.test(yil ?? "") ? yazim : monthTitle(`${yil}-${String(i + 1).padStart(2, "0")}`, "en");
}

/** Atlanan kaydın nedeni: kapalı ay (closed-period.ts › lockRefusal) ya da kayıtlı ileti */
const nedenEN = (neden: string): string => kalipCevir(subeMetin.tr.donem.kapali, (ay: string) => subeMetin.en.donem.kapali(ayEN(ay)), neden) ?? cozHata(neden, "en");

/** Harcamanın başlığı "kategori · açıklama"; öbür türlerin adını kişi yazar */
function baslikEN(kind: BackfillKind, id: number, baslik: string): string {
  if (baslik === `${backfillKindLabel(kind, "tr")} #${id}`) return `${backfillKindLabel(kind, "en")} #${id}`;
  if (kind !== "harcama") return baslik;
  const at = baslik.indexOf(" · ");
  return at < 0 ? kayitliKategori(baslik, "en") : `${kayitliKategori(baslik.slice(0, at), "en")} · ${kayitliAciklama(baslik.slice(at + 3), "en")}`;
}

/** Tutar ve dönem: "1.250,50 ₺ · aylık" → "1,250.50 ₺ · monthly" */
const SOZLER = new Map<string, string>([...(Object.keys(tr.donem) as (keyof typeof tr.donem)[]).map((k) => [tr.donem[k], en.donem[k]] as const), [tr.tekrarli, en.tekrarli]]);
const ayrintiEN = (ayrinti: string): string =>
  ayrinti
    .split(" · ")
    .map((x) => SOZLER.get(x) ?? (x.endsWith("₺") ? ayracEN(x) : x))
    .join(" · ");

/** Neden aday: başlangıç ayı, "Tarihsiz" ya da gün; yatırımın serbest tarihi yazıldığı gibi */
function zamanEN(i: BackfillItem): string {
  if (i.kind === "sabit") return i.when === tr.bastanBeri ? en.bastanBeri : (kalipCevir(tr.baslangic, (ay: string) => en.baslangic(ayEN(ay)), i.when) ?? i.when);
  return i.review === REVIEW_UNDATED && i.when === tr.tarihsiz ? en.tarihsiz : i.when;
}

const INCELEME = new Map<string, string>((Object.keys(tr.inceleme) as (keyof typeof tr.inceleme)[]).map((k) => [tr.inceleme[k], en.inceleme[k]]));

const kayitEN = (i: BackfillItem): BackfillItem => ({
  ...i,
  title: baslikEN(i.kind, i.id, i.title),
  detail: ayrintiEN(i.detail),
  when: zamanEN(i),
  skip: i.skip && nedenEN(i.skip),
  review: i.review && (INCELEME.get(i.review) ?? i.review),
});

/** Önizleme (kartın ilk çizimi ve eylemin yanıtı) okuyanın dilinde */
export function onizlemeMetni<T extends { ok: false; reason: string } | { ok: true; items: BackfillItem[] }>(p: T, dil: Dil): T {
  if (dil === "tr") return p;
  return p.ok ? { ...p, items: p.items.map(kayitEN) } : { ...p, reason: nedenEN(p.reason) };
}

/** Atamanın ve geri almanın atladığı kayıtlar okuyanın dilinde */
export function atlananMetni<T extends { kind: BackfillKind; id: number; title: string; reason: string }>(liste: T[], dil: Dil): T[] {
  return dil === "tr" ? liste : liste.map((x) => ({ ...x, title: baslikEN(x.kind, x.id, x.title), reason: nedenEN(x.reason) }));
}

/** Yabancı para birimli hedefin reddi (sunucu Türkçe fırlatır): para biriminin adı da çevrilir */
hataKalibiKaydet({
  en(metin) {
    const a = geriOku(tr.yabanciHedef, metin);
    if (!a) return null;
    const birim = [...PARA_BIRIMLERI, null].find((b) => paraBirimiAdi(b, "tr") === a[1]);
    return backfillForeignTargetText(a[0], birim === undefined ? a[1] : birim, "en");
  },
  ingilizceMi: (metin) => geriOku(en.yabanciHedef, metin) !== null,
});
