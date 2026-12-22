import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { cizilmemeNedeni, ETIKET_BOYLARI, ETIKET_EN_COK, KOD_PARTISI, sonrakiMagazaIci, yazilabilir, type Etiket, type EtiketHedefi, type EtiketIstegi } from "@/lib/perakende/etiket";
import { etiketBirimi } from "@/lib/perakende/etiket-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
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

export const ETIKET_KAPALI = "Bu mağazada etiket basma kapalı: şubenin özelliklerinden açılır";
export const ETIKET_URUN_YOK = "Etiketi basılacak ürün yok";
export const ETIKET_COK = `Bir dosyada en çok ${ETIKET_EN_COK.toLocaleString("tr-TR")} etiket olur: ürünü ya da kopyayı azaltın`;
export const MAGAZA_ICI_KALMADI = "Mağaza içi kod kalmadı";
const KOD_ISTEGI_GECERSIZ = `Bir seferde en çok ${KOD_PARTISI} ürüne kod verilir`;

async function etiketKapisi(db: DB, kisi: KatalogKisisi, subeId: string, yazim: boolean): Promise<KatalogSubesi> {
  const sube = await kapi(db, kisi, subeId, yazim);
  const [b] = await db.select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features }).from(s.branches).where(eq(s.branches.id, sube.id));
  if (!b || !hasFeature(b, "etiket")) throw new UserError(ETIKET_KAPALI);
  return sube;
}

/** Hedefin ürünleri (ad sırasında; arşivdekiler ayrı sayılır) ve mal kabulde ürün başına kabul edilen adet */
async function hedefUrunleri(db: DB, kisi: KatalogKisisi, sube: KatalogSubesi, hedef: EtiketHedefi): Promise<{ urunler: Satir[]; arsiv: number; adet: Map<number, number> | null }> {
  let adet: Map<number, number> | null = null;
  let secim: TopluSecim;
  if ("belge" in hedef) {
    const b = await fisBasligi(kisi, hedef.belge, sube.id, "mal_kabul", db);
    adet = new Map((await belgeGetir(kisi, b.id, db)).satirlar.filter((x) => x.sayilan > 0).map((x) => [x.urunId, Math.ceil(x.sayilan)]));
    if (!adet.size) throw new UserError(ETIKET_URUN_YOK);
    secim = { ids: [...adet.keys()] };
  } else secim = hedef as TopluSecim;
  let satirlar: Satir[];
  try {
    satirlar = (await secimSatirlari(db, sube, secim)).map((x) => x.satir);
  } catch (e) {
    throw e instanceof UserError && e.message === TOPLU_COK ? new UserError(ETIKET_COK) : e;
  }
  const urunler = satirlar.filter((u) => !u.arsivlendiAt);
  if (!urunler.length) throw new UserError(ETIKET_URUN_YOK);
  return { urunler, arsiv: satirlar.length - urunler.length, adet };
}

/** Barkodu bir boyda çizilemeyen ya da adında yazılamayan karakter olan ürün */
export interface EtiketSorunu {
  id: number;
  ad: string;
  nitelik: string;
  barkod: string | null;
  /** Adındaki ya da niteliğindeki bir karakter yazı tipinde yok: "?" basılır */
  karakter: boolean;
}

export interface EtiketOzeti {
  urun: number;
  /** Arşivde olduğu için etiketi basılmayan ürün */
  arsiv: number;
  /** Mal kabulden açıldıysa kabul edilen toplam adet; öbür hedeflerde null */
  adet: number | null;
  /** Hangi boyda neden çizilemediğini ekran aynı kuralla hesaplar (cizilmemeNedeni) */
  sorunlar: EtiketSorunu[];
}

const toplami = (m: Iterable<number>) => [...m].reduce((t, x) => t + x, 0);

/** Etiket penceresinin özeti (yazım yok) */
export async function etiketOzeti(kisi: KatalogKisisi, subeId: string, hedef: EtiketHedefi, db: DB = getDb()): Promise<EtiketOzeti> {
  const sube = await etiketKapisi(db, kisi, subeId, false);
  const { urunler, arsiv, adet } = await hedefUrunleri(db, kisi, sube, hedef);
  const sorunlar: EtiketSorunu[] = [];
  for (const u of urunler) {
    const nitelik = niteliklerOzeti(u.nitelikler);
    const karakter = !yazilabilir(u.ad) || !yazilabilir(nitelik);
    if (karakter || ETIKET_BOYLARI.some((b) => cizilmemeNedeni(u.barkod, b) !== null)) sorunlar.push({ id: u.id, ad: u.ad, nitelik, barkod: u.barkod, karakter });
  }
  return { urun: urunler.length, arsiv, adet: adet ? toplami(urunler.map((u) => adet.get(u.id) ?? 0)) : null, sorunlar };
}

/** PDF'in etiketleri: ad dosyadaki gibi, fiyat şubenin para biriminde ve biçiminde, birim adetten başkaysa fiyatın birimi */
export async function etiketVerisi(kisi: KatalogKisisi, subeId: string, istek: EtiketIstegi, db: DB = getDb()): Promise<{ sube: { id: string; name: string; country: string; dil: SubeDili }; etiketler: { etiket: Etiket; kopya: number }[] }> {
  const sube = await etiketKapisi(db, kisi, subeId, false);
  const { urunler, adet } = await hedefUrunleri(db, kisi, sube, istek.hedef);
  const kopya = (u: Satir) => (istek.kopya === "adet" ? (adet?.get(u.id) ?? 0) : istek.kopya);
  if (toplami(urunler.map(kopya)) > ETIKET_EN_COK) throw new UserError(ETIKET_COK);
  const dil: SubeDili = sube.locale === "en" ? "en" : "tr";
  const { yerel } = ulkeOf(sube.country);
  return {
    sube: { id: sube.id, name: sube.name, country: sube.country, dil },
    etiketler: urunler.map((u) => ({
      etiket: { ad: u.ad, nitelik: [niteliklerOzeti(u.nitelikler), etiketBirimi(u.satisBirimi, dil)].filter(Boolean).join(" · "), fiyat: fiyatMetni(u.fiyat, sube.currency, yerel), barkod: u.barkod },
      kopya: kopya(u),
    })),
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

/** Şubede blok başına kullanılmış en büyük sıra: ürünlerin (arşiv dahil) ve tanıtılmayı bekleyen okutmaların kodları */
async function kullanilanSiralar(db: DB, subeId: string): Promise<Record<string, number>> {
  const u = s.perakendeUrunler;
  const o = s.magazaStokOkutmalari;
  const b = s.magazaStokBelgeleri;
  const bicim = "^0?2[0-9]00[0-9]{9}$";
  const rows = (await db.execute(sql`
    select substr(right(k, 13), 1, 4) as blok, max(substr(right(k, 13), 5, 8)::int) as sira from (
      select ${u.barkod} as k from ${u} where ${u.branchId} = ${subeId} and ${u.barkod} ~ ${bicim}
      union all
      select ${o.barkodNorm} from ${o} join ${b} on ${b.id} = ${o.belgeId} where ${b.branchId} = ${subeId} and ${o.urunId} is null and ${o.barkodNorm} ~ ${bicim}
    ) x group by 1`)) as unknown as { blok: string; sira: number }[];
  return Object.fromEntries(rows.map((r) => [r.blok, Number(r.sira)]));
}

/** Aynı anda kod veren başka biriyle çakışınca en çok bu kadar kez sonraki kod denenir */
const DENEME_EN_COK = 50;

/**
 * Barkodsuz ürünlere mağaza içi kod verir. Yazım ürün düzenlemenin kendi yolu (`urunGuncelle`): tekillik, sürüm, işlem geçmişi,
 * bekleyen okutmaların bağlanması ve kasanın ürün listesi elle yazılan barkoddaki gibi işler. Var olan barkodun üstüne
 * yazılmaz: ürün barkodsuz okunduğu andaki sürümüyle yazılır, arada değiştiyse yeniden okunur. İki kişi aynı anda kod
 * verirse tekillik ikinciyi durdurur, o sonraki kodu alır
 */
export async function magazaIciKodVer(kisi: KatalogKisisi, subeId: string, ids: readonly unknown[], db: DB = getDb()): Promise<KodSonucu> {
  const sube = await etiketKapisi(db, kisi, subeId, true);
  const liste = [...new Set(ids.filter(kimlikGecerli))];
  if (!liste.length || liste.length > KOD_PARTISI) throw new UserError(KOD_ISTEGI_GECERSIZ);
  const u = s.perakendeUrunler;
  const oku = (secilen: number[]) => db.select({ id: u.id, ad: u.ad, rev: u.rev, barkod: u.barkod }).from(u).where(and(eq(u.branchId, sube.id), inArray(u.id, secilen)));
  const urunler = new Map((await oku(liste)).map((r) => [r.id, r]));
  const out: KodSonucu = { verilen: 0, zatenVar: 0, olmayan: [] };
  let sira = await kullanilanSiralar(db, sube.id);
  for (const id of liste) {
    let urun = urunler.get(id);
    for (let deneme = 0; urun; deneme++) {
      if (urun.barkod) {
        out.zatenVar++;
        break;
      }
      const kod = sonrakiMagazaIci(sira);
      if (!kod) throw new UserError(MAGAZA_ICI_KALMADI);
      try {
        await urunGuncelle(kisi, sube.id, id, { barkod: kod }, db, { beklenenRev: urun.rev, gecmisNotu: "mağaza içi kod" });
        sira = { ...sira, [kod.slice(0, 4)]: Number(kod.slice(4, 12)) };
        out.verilen++;
        break;
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        const cakisti = e.message.startsWith(BARKOD_CAKISTI);
        if (deneme >= DENEME_EN_COK || !(cakisti || e.message === URUN_DEGISTI)) {
          out.olmayan.push({ id, ad: urun.ad, metin: e.message });
          break;
        }
        if (cakisti) {
          const blok = kod.slice(0, 4);
          const taze = await kullanilanSiralar(db, sube.id);
          sira = { ...taze, [blok]: Math.max(taze[blok] ?? 0, Number(kod.slice(4, 12))) };
        }
        [urun] = await oku([id]);
      }
    }
  }
  return out;
}
