import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { cizilmemeNedeni, ETIKET_BOYLARI, ETIKET_EN_COK, etiketKisalir, etiketYuzdesi, indirimdeMi, KOD_PARTISI, RULO_BOYLARI, sonrakiMagazaIci, yazilabilir, type Etiket, type EtiketBoyu, type EtiketHedefi, type EtiketIstegi, type KullanilanSiralar, type RuloBoyu } from "@/lib/perakende/etiket";
import { etiketBirimi } from "@/lib/perakende/etiket-metin";
import { yaziEni } from "@/lib/perakende/etiket-yazi";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { fiyatAdimi } from "@/lib/perakende/urun-ekrani";
import { fiyatMetni } from "@/lib/perakende/urun-metin";
import { ulkeOf, type SubeDili } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { BARKOD_CAKISTI, kapi, kimlikGecerli, secimSatirlari, TOPLU_COK, URUN_DEGISTI, urunGuncelle, type KatalogKisisi, type KatalogSubesi, type Satir, type TopluSecim } from "./katalog";
import { belgeGetir, fisBasligi } from "./stok-belgesi";

/**
 * Raf ve ürün etiketi (KP-52; docs/PERAKENDE-KATALOG.md › Etiket): etiketi basılacak ürünler, penceredeki özet ve barkodsuz
 * ürüne mağaza içi kod. Kapı ürün düzenlemenin yeteneği (`katalog.yonet`), kişinin şubesi ve şubenin `etiket` özelliği. Boyu,
 * kopyayı ve başlangıcı sunucu saklamaz. Çizim src/server/perakende/etiket-pdf.ts, kural src/lib/perakende/etiket.ts
 */

export const ETIKET_KAPALI = magazaHata.tr.etiket.kapali;
export const ETIKET_URUN_YOK = magazaHata.tr.etiket.urunYok;
export const ETIKET_COK = magazaHata.tr.etiket.cok(ETIKET_EN_COK);
export const MAGAZA_ICI_KALMADI = magazaHata.tr.etiket.kodKalmadi;
const KOD_ISTEGI_GECERSIZ = magazaHata.tr.etiket.kodCok(KOD_PARTISI);

async function etiketKapisi(db: DB, kisi: KatalogKisisi, subeId: string, yazim: boolean): Promise<KatalogSubesi> {
  const sube = await kapi(db, kisi, subeId, yazim);
  const [b] = await db.select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features }).from(s.branches).where(eq(s.branches.id, sube.id));
  if (!b || !hasFeature(b, "etiket")) throw new UserError(ETIKET_KAPALI);
  return sube;
}

/**
 * Hedefin etiketi basılacak ürünleri (ad sırasında) ve hedefin ürün başına adedi: mal kabulde kabul edilen, Etiketler
 * sayfasının listesinde yazılan kopya; öbür hedeflerde null. Arşivdekiler ve fiyatı 0
 * olanlar basılmaz, ayrı döner: 0 geçerli bir fiyat değil, kasa da o ürünü almaz (src/lib/perakende/kasa-menu.ts)
 */
async function hedefUrunleri(db: DB, kisi: KatalogKisisi, sube: KatalogSubesi, hedef: EtiketHedefi): Promise<{ urunler: Satir[]; fiyatsiz: Satir[]; arsiv: number; adet: Map<number, number> | null }> {
  let adet: Map<number, number> | null = null;
  let secim: TopluSecim;
  if ("belge" in hedef) {
    const b = await fisBasligi(kisi, hedef.belge, sube.id, "mal_kabul", db);
    // İptal edilen mal kabulün ürünü rafa çıkmadı: okutmaları ekranda durur, etiketi basılmaz
    if (b.durum === "iptal") throw new UserError(ETIKET_URUN_YOK);
    adet = new Map((await belgeGetir(kisi, b.id, db)).satirlar.filter((x) => x.sayilan > 0).map((x) => [x.urunId, Math.ceil(x.sayilan)]));
    if (!adet.size) throw new UserError(ETIKET_URUN_YOK);
    secim = { ids: [...adet.keys()] };
  } else if ("kalemler" in hedef) {
    adet = new Map(hedef.kalemler.map((x) => [x.id, x.kopya]));
    secim = { ids: [...adet.keys()] };
  } else secim = hedef as TopluSecim;
  let satirlar: Satir[];
  try {
    satirlar = (await secimSatirlari(db, sube, secim)).map((x) => x.satir);
  } catch (e) {
    throw e instanceof UserError && e.message === TOPLU_COK ? new UserError(ETIKET_COK) : e;
  }
  const acik = satirlar.filter((u) => !u.arsivlendiAt);
  if (!acik.length) throw new UserError(ETIKET_URUN_YOK);
  return { urunler: acik.filter((u) => u.fiyat > 0), fiyatsiz: acik.filter((u) => !(u.fiyat > 0)), arsiv: satirlar.length - acik.length, adet };
}

/**
 * Ürünün etiketinde yazanlar: ad dosyadaki gibi, fiyat şubenin para biriminde ve biçiminde, metre ve kilogramda fiyatın birimi.
 * `indirim` istendiyse ve ürün indirimdeyse eski fiyat (ürünün liste fiyatı) ve yüzdesi (`etiketYuzdesi`)
 */
function urunEtiketi(u: Satir, sube: KatalogSubesi, indirim = false): Etiket {
  const yuzde = indirim && indirimdeMi(u) ? etiketYuzdesi(u.listeFiyati, u.fiyat, fiyatAdimi(ulkeOf(sube.country).kesir)) : null;
  return {
    ad: u.ad,
    nitelik: niteliklerOzeti(u.nitelikler),
    fiyat: fiyatMetni(u.fiyat, sube.currency, ulkeOf(sube.country).yerel),
    birim: etiketBirimi(u.satisBirimi, sube.locale === "en" ? "en" : "tr"),
    barkod: u.barkod,
    ...(indirim && indirimdeMi(u) ? { eskiFiyat: fiyatMetni(u.listeFiyati, sube.currency, ulkeOf(sube.country).yerel) } : {}),
    ...(yuzde !== null ? { yuzde } : {}),
  };
}

/** Bir boyda barkodu çizilemeyen, adı ya da niteliği sığmayan ya da adında yazılamayan karakter olan ürün */
export interface EtiketSorunu {
  id: number;
  ad: string;
  nitelik: string;
  barkod: string | null;
  /** Adındaki ya da niteliğindeki bir karakter yazı tipinde yok: "?" basılır */
  karakter: boolean;
  /** Adının ya da niteliğinin "…" ile kısaldığı boylar (eski fiyat yazılınca da aynı: tests/magaza-etiket.test.ts) */
  kisalan: EtiketBoyu[];
}

export interface EtiketOzeti {
  urun: number;
  /** Arşivde olduğu için etiketi basılmayan ürün */
  arsiv: number;
  /** Fiyatı 0 olduğu için etiketi basılmayan ürünler */
  fiyatsiz: { id: number; ad: string; nitelik: string }[];
  /** Basılacakların satış dışı olanları (kasada satılmaz, etiketi yine de basılır) */
  satisDisi: number;
  /** Basılacakların indirimde olanları: eski fiyatı üstü çizili yazılabilir */
  indirimli: number;
  /** Hedefin toplam adedi: mal kabulde kabul edilen, listede yazılan kopyalar; öbür hedeflerde null */
  adet: number | null;
  /** Hangi boyda neden çizilemediğini ekran aynı kuralla hesaplar (cizilmemeNedeni) */
  sorunlar: EtiketSorunu[];
  /** Önizlemenin etiketleri: ilk ürününki ve (varsa) indirimdeki ilk ürünün eski fiyatlısı; ekran PDF'in yerleşimiyle çizer */
  ornek: { olagan: Etiket; indirimli: Etiket | null } | null;
}

const toplami = (m: Iterable<number>) => [...m].reduce((t, x) => t + x, 0);

/** Etiket penceresinin özeti (yazım yok). `kendi`: mağazanın yazdığı rulo boyu; sığmayanlar o boy için de bakılır */
export async function etiketOzeti(kisi: KatalogKisisi, subeId: string, hedef: EtiketHedefi, db: DB = getDb(), kendi: RuloBoyu | null = null): Promise<EtiketOzeti> {
  const sube = await etiketKapisi(db, kisi, subeId, false);
  const { urunler, fiyatsiz, arsiv, adet } = await hedefUrunleri(db, kisi, sube, hedef);
  const sorunlar: EtiketSorunu[] = [];
  const boylar = [...new Set<EtiketBoyu>([...ETIKET_BOYLARI, ...RULO_BOYLARI, ...(kendi ? [kendi] : [])])];
  for (const u of urunler) {
    const etiket = urunEtiketi(u, sube);
    const { nitelik } = etiket;
    const karakter = !yazilabilir(u.ad) || !yazilabilir(nitelik);
    const kisalan = boylar.filter((b) => etiketKisalir(etiket, b, yaziEni));
    if (karakter || kisalan.length || boylar.some((b) => cizilmemeNedeni(u.barkod, b) !== null)) sorunlar.push({ id: u.id, ad: u.ad, nitelik, barkod: u.barkod, karakter, kisalan });
  }
  const indirimli = urunler.find(indirimdeMi);
  return {
    urun: urunler.length,
    arsiv,
    fiyatsiz: fiyatsiz.map((u) => ({ id: u.id, ad: u.ad, nitelik: niteliklerOzeti(u.nitelikler) })),
    satisDisi: urunler.filter((u) => !u.aktif).length,
    indirimli: urunler.filter(indirimdeMi).length,
    adet: adet ? toplami(urunler.map((u) => adet.get(u.id) ?? 0)) : null,
    sorunlar,
    ornek: urunler.length ? { olagan: urunEtiketi(urunler[0], sube), indirimli: indirimli ? urunEtiketi(indirimli, sube, true) : null } : null,
  };
}

/** PDF'in etiketleri ve ürün başına kopyası */
export async function etiketVerisi(kisi: KatalogKisisi, subeId: string, istek: EtiketIstegi, db: DB = getDb()): Promise<{ sube: { id: string; name: string; country: string; dil: SubeDili }; etiketler: { etiket: Etiket; kopya: number }[] }> {
  const sube = await etiketKapisi(db, kisi, subeId, false);
  const { urunler, adet } = await hedefUrunleri(db, kisi, sube, istek.hedef);
  if (!urunler.length) throw new UserError(ETIKET_URUN_YOK);
  const kopya = (u: Satir) => (istek.kopya === "adet" ? (adet?.get(u.id) ?? 0) : istek.kopya);
  if (toplami(urunler.map(kopya)) > ETIKET_EN_COK) throw new UserError(ETIKET_COK);
  const dil: SubeDili = sube.locale === "en" ? "en" : "tr";
  return {
    sube: { id: sube.id, name: sube.name, country: sube.country, dil },
    etiketler: urunler.map((u) => ({ etiket: urunEtiketi(u, sube, istek.indirim), kopya: kopya(u) })),
  };
}

// ---------------------------------------------------------------- Mağaza içi kod

export interface KodSonucu {
  verilen: number;
  /** Bu arada barkodu yazılmış ürünler: barkodu olduğu gibi kalır */
  zatenVar: number;
  /** Kod verilemeyenler (arşivde, bu şubede yok ya da kaydı kurala uymuyor) */
  olmayan: { id: number; ad: string; metin: string }[];
}

/** Şubede ürünlerde (arşiv dahil) ve okutmalarda (ürüne bağlı ya da bekleyen) görülen kodların blok başına en büyük sırası */
async function gorulenSiralar(db: Pick<DB, "execute">, subeId: string): Promise<Record<string, number>> {
  const u = s.perakendeUrunler;
  const o = s.magazaStokOkutmalari;
  const b = s.magazaStokBelgeleri;
  const bicim = "^0?2[0-9]00[0-9]{9}$";
  const rows = (await db.execute(sql`
    select substr(right(k, 13), 1, 4) as blok, max(substr(right(k, 13), 5, 8)::int) as sira from (
      select ${u.barkod} as k from ${u} where ${u.branchId} = ${subeId} and ${u.barkod} ~ ${bicim}
      union all
      select ${o.barkodNorm} from ${o} join ${b} on ${b.id} = ${o.belgeId} where ${b.branchId} = ${subeId} and ${o.barkodNorm} ~ ${bicim}
    ) x group by 1`)) as unknown as { blok: string; sira: number }[];
  return Object.fromEntries(rows.map((r) => [r.blok, Number(r.sira)]));
}

/**
 * Şubenin verilmiş en büyük sıraları (`branch_settings`, blok → sıra). Ayar değil sayaç: ekranı yok, ayar kütüğünde
 * (src/lib/branch-settings/groups.ts) durmaz; şubeyle silinir, yedekte durur
 */
const KOD_SAYACI = "magaza.ici-kod";

/**
 * Sıradaki `adet` mağaza içi kodu ayırır (bloklar bitiyorsa daha azını). Ayrılan sıra geri gelmez: ürünün barkodu sonradan
 * değişse, silinse ya da kod hiç yazılmasa da başka ürüne verilmez, çünkü etiketi basılmış olabilir. Sayacın satırı kilitli
 * okunur: aynı anda ayıranlar sıraya girer, aynı kodu almaz. İşlem kısa, içinde başka kilit yok
 */
async function kodAyir(kisi: KatalogKisisi, subeId: string, adet: number, db: DB): Promise<string[]> {
  const t = s.branchSettings;
  const satir = and(eq(t.branchId, subeId), eq(t.grp, KOD_SAYACI));
  return db.transaction(async (tx) => {
    await tx.insert(t).values({ branchId: subeId, grp: KOD_SAYACI, value: {}, updatedBy: kisi.name }).onConflictDoNothing();
    const [kayit] = await tx.select({ value: t.value }).from(t).where(satir).for("update");
    const verilen = (kayit?.value ?? {}) as KullanilanSiralar;
    const gorulen = await gorulenSiralar(tx, subeId);
    const sira: Record<string, number> = {};
    for (const blok of new Set([...Object.keys(verilen), ...Object.keys(gorulen)])) sira[blok] = Math.max(Number(verilen[blok]) || 0, gorulen[blok] ?? 0);
    const kodlar: string[] = [];
    for (let kod = sonrakiMagazaIci(sira); kod && kodlar.length < adet; kod = sonrakiMagazaIci(sira)) {
      kodlar.push(kod);
      sira[kod.slice(0, 4)] = Number(kod.slice(4, 12));
    }
    await tx.update(t).set({ value: sira, updatedBy: kisi.name, updatedAt: new Date() }).where(satir);
    return kodlar;
  });
}

/** Ürün bu arada değiştiyse ya da ayrılan kodu biri elle yazdıysa en çok bu kadar kez yeniden denenir */
const DENEME_EN_COK = 10;

/**
 * Barkodsuz ürünlere mağaza içi kod verir. Kodlar parti için baştan ayrılır (`kodAyir`), yazım ürün düzenlemenin kendi yolu
 * (`urunGuncelle`): tekillik, sürüm, işlem geçmişi, bekleyen okutmaların bağlanması ve kasanın ürün listesi elle yazılan
 * barkoddaki gibi işler. Var olan barkodun üstüne yazılmaz: ürün barkodsuz okunduğu andaki sürümüyle yazılır, arada değiştiyse
 * yeniden okunur. Birkaç kişi aynı anda kod verirse her biri kendi ayırdığı kodları yazar
 */
export async function magazaIciKodVer(kisi: KatalogKisisi, subeId: string, ids: readonly unknown[], db: DB = getDb()): Promise<KodSonucu> {
  const sube = await etiketKapisi(db, kisi, subeId, true);
  const liste = [...new Set(ids.filter(kimlikGecerli))];
  if (!liste.length || liste.length > KOD_PARTISI) throw new UserError(KOD_ISTEGI_GECERSIZ);
  const u = s.perakendeUrunler;
  const oku = (secilen: number[]) => db.select({ id: u.id, ad: u.ad, rev: u.rev, barkod: u.barkod, arsivlendiAt: u.arsivlendiAt }).from(u).where(and(eq(u.branchId, sube.id), inArray(u.id, secilen)));
  const urunler = new Map((await oku(liste)).map((r) => [r.id, r]));
  const out: KodSonucu = { verilen: 0, zatenVar: 0, olmayan: [] };
  const alacak = [...urunler.values()].filter((r) => !r.barkod && !r.arsivlendiAt).length;
  const kodlar = alacak ? await kodAyir(kisi, sube.id, alacak, db) : [];
  for (const id of liste) {
    let urun = urunler.get(id);
    for (let deneme = 0; urun; deneme++) {
      if (urun.barkod) {
        out.zatenVar++;
        break;
      }
      const kod = kodlar[0] ?? (await kodAyir(kisi, sube.id, 1, db))[0];
      if (!kod) throw new UserError(MAGAZA_ICI_KALMADI);
      if (!kodlar.length) kodlar.push(kod);
      try {
        await urunGuncelle(kisi, sube.id, id, { barkod: kod }, db, { beklenenRev: urun.rev, gecmisNotu: "mağaza içi kod" });
        kodlar.shift();
        out.verilen++;
        break;
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        const cakisti = e.message.startsWith(BARKOD_CAKISTI);
        if (cakisti) kodlar.shift();
        if (deneme >= DENEME_EN_COK || !(cakisti || e.message === URUN_DEGISTI)) {
          out.olmayan.push({ id, ad: urun.ad, metin: e.message });
          break;
        }
        [urun] = await oku([id]);
      }
    }
  }
  return out;
}
