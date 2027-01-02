import "server-only";

import { createHash } from "node:crypto";

import { and, asc, eq, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { barkodDenkleri } from "@/lib/gs1";
import { belgeliHesap, yerdeKalan, type SayimMali } from "@/lib/perakende/bolum-belgeleri";
import {
  arananBolumler,
  bolumSonucu,
  bolumUygula,
  BULUNAMAYAN_CEVAPLARI,
  hesabaGiren,
  KALAN_CEVAPLARI,
  SAYIM_BOLUM_DURUMLARI,
  sayimAni,
  type BolumAdedi,
  type BolumHesabi,
  type SayilanBolumler,
  type SayimBolumDurumu,
  type SayimBolumleri,
  type SayimBolumu,
  type UrunHareketi,
} from "@/lib/perakende/bolum-sayimi";
import { BOLUM_SAYISI_EN_COK, bolumKimligiMi, type BolumHareketi } from "@/lib/perakende/depo-bolumu";
import { eksiIkiKezKapanir, type YerGirdisi } from "@/lib/perakende/yer-toplami";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { niteliklerOzeti, urunKoduYaz } from "@/lib/perakende/katalog";
import { isaretlerOf, onayEngeli, onayiHesapla, type OnaylanacakSatir } from "@/lib/perakende/bolum-onayi";
import { isaretKaydi, isaretlerTamam, type BekleyenTelefon, type OncekiKayit, type YoldakiBelgeler } from "@/lib/perakende/onay-noktalari";
import { raflariSinirla, raflarAyni } from "@/lib/perakende/raf-yeri";
import { belgeHesabiMi, gecerliYanitlar, kasayiBekleyen, sayimdanOnce, sonrakiBelgeler, yanitBekleyen, type BelgeYaniti, type SonrakiBelge, type SonrakiSatir } from "@/lib/perakende/sayim-belgeleri";
import { BELGE_DEGISTI, farkOzeti, hicbiriKasadaYok, YENIDEN_CIHAZ_ONEKI } from "@/lib/perakende/sayim-onay";
import { adetleSayilir, BELGE_SATIR_EN_COK, okutmaBarkodu, OKUTMAYA_ACIK_DURUMLAR, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { denemeUyarisiOku } from "./deneme-uyarisi";
import { bolumStoklari, depolarinBolumleri, depoMiktarlari, secilenleriAl } from "./depo-bolumu";
import { onayBaglamiOku, onayNoktalariOku } from "./onay-noktalari";
import { rafKilidi, raflariYaz, type RafSatiri } from "./raf-kaydi";
import { rafSozleri } from "./raf-yeri";
import {
  belgeEtiketi,
  belgeKapisi,
  belgeKilitle,
  bilinmeyenBarkodlar,
  depoluBelgeKapisi,
  gecisDenetle,
  gecmiseYaz,
  KASA_SONUCU_YOK,
  kesirliUrun,
  kisiKapisi,
  sayimiKasayaDondur,
  subeKilitle,
  yeniSurumle,
  type Belge,
  type EylemSonucu,
  type Exec,
  type StokKisisi,
  type Tx,
} from "./stok-belgesi";
import { kasayaSigmaz } from "./stok-kasa-cikti";
import { magazaKilidi, yerde, yeriKilitle, type Yer } from "./yer";
import { bolumGezileri, canli, dizi, etkiler, ms, msDizisi, sonrakiMallar, yerGirdileri } from "./yer-toplami";

/*
 * Bölüm sayımının veri katmanı (docs/MAGAZA-STOK.md › Bölüm sayımı; kurallar src/lib/perakende/bolum-sayimi.ts). Belgenin
 * bölümleri `magaza_stok_belgeleri.sayim_bolumleri`'nde, satırın girdileri `magaza_stok_belge_satirlari.bolum_hesabi`'ndadır.
 * Belgenin satırları burada kurulur, kasanın yanıtı burada işlenir, onay ve bölüm defterine yazım buradan geçer; belgenin ömrü
 * (bitir, onayla, kasa bildirimleri) ./stok-belgesi.ts'te kalır.
 *
 * Kör sayım: kayıtlı stok yalnız onaylayanın okumasında (`bolumOnayiOku`). Sayana giden her ret yalnız okutmalara bakar
 */

const M = magazaHata.tr.belge.bolumSayimi;

/** İletide en çok üç ad */
const adListesi = (adlar: readonly string[]) => `${adlar.slice(0, 3).join(", ")}${adlar.length > 3 ? ` +${adlar.length - 3}` : ""}`;

type BolumluBelge = Belge & { sayimBolumleri: SayimBolumleri };
const okutmayaAcikMi = (durum: string): boolean => (OKUTMAYA_ACIK_DURUMLAR as readonly string[]).includes(durum);
export const bolumSayimiMi = (b: Belge): b is BolumluBelge => b.sayimBolumleri !== null;
/** Önceki sayımların toplaması (src/server/perakende/sayim-topla.ts): okutması yok, satırları okutmalardan kurulmaz, saymaya açılmaz */
export const toplamaMi = (b: Belge): b is Belge & { sayimBolumleri: SayimBolumleri & Required<Pick<SayimBolumleri, "toplanan" | "onay">> } => bolumSayimiMi(b) && !!b.sayimBolumleri.toplanan;
/** Aynısının sorgudaki karşıtı: gerçekten sayılmış belge */
export const toplamaDegil = sql`${s.magazaStokBelgeleri.sayimBolumleri}->'toplanan' is null`;

function bolumlu(b: Belge): BolumluBelge {
  if (!bolumSayimiMi(b)) throw new UserError(M.degil);
  return b;
}

/** Deneme sürerken açılmaz: deneme stoğu bölümlere ayrılmaz, bölümlerin kaydıyla karşılaştırılacak toplam yok */
export async function bolumSayimiAcilir(sube: Parameters<typeof denemeUyarisiOku>[0], db: DB): Promise<void> {
  if (await denemeUyarisiOku(sube, db)) throw new UserError(M.denemede);
}

/** Belgenin bölümlerini yazar; `b` de güncellenir, aynı işlemin sonraki yazımı eskisini geri koymaz */
async function bolumleriKaydet(tx: Tx, b: BolumluBelge, yeni: SayimBolumleri): Promise<void> {
  b.sayimBolumleri = yeni;
  await tx.update(s.magazaStokBelgeleri).set({ sayimBolumleri: yeni }).where(eq(s.magazaStokBelgeleri.id, b.id));
}

// ---------------------------------------------------------------- Okutmaların denetimi

/** Bölüm başına canlı okutma (ürününü bekleyen barkod dahil), ilk okutmanın anıyla */
async function okutulanBolumler(tx: Exec, belgeId: number): Promise<Map<number, number>> {
  const rows = (await tx.execute(sql`
    select o.bolum_id id, ${ms(sql`min(o.zaman)`)} ilk from magaza_stok_okutmalari o
    where o.belge_id = ${belgeId} and o.bolum_id is not null and ${canli} group by 1`)) as unknown as { id: number; ilk: number }[];
  return new Map(rows.map((r) => [r.id, Number(r.ilk)]));
}

async function bolumAdlari(tx: Exec, b: BolumluBelge): Promise<Map<number, string>> {
  return new Map((await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr")).map((x) => [x.id, x.ad]));
}

/**
 * Okutmalar değişince belgenin bölümleri: "sayılmadı" ya da "boş" denen bölüme okutma geldiyse yeniden sayılıyor olur, "hiçbirinde
 * yok" denen ürün okutulduysa yanıt düşer. Dönen: "sayılmadı" denmişken sayıma dönen bölümlerin adları
 */
export async function bolumleriEsitle(tx: Tx, belge: Belge): Promise<string[]> {
  const b = bolumlu(belge);
  const sb = b.sayimBolumleri;
  const okutulan = await okutulanBolumler(tx, b.id);
  const donen = sb.bolumler.filter((x) => okutulan.has(x.id) && (x.durum === "sayilmadi" || x.durum === "bos"));
  const yoklar = sb.yeniden.filter((x) => x.yok).map((x) => x.urunId);
  const bulunan = yoklar.length ? await canliUrunler(tx, b.id, yoklar) : new Set<number>();
  if (!donen.length && !bulunan.size) return [];
  const sayilmayan = donen.filter((x) => x.durum === "sayilmadi").map((x) => x.id);
  await bolumleriKaydet(tx, b, {
    ...sb,
    bolumler: sb.bolumler.map((x): SayimBolumu => (donen.includes(x) ? { id: x.id, durum: "sayiliyor" } : x)),
    yeniden: sb.yeniden.map((x) => (x.yok && bulunan.has(x.urunId) ? { urunId: x.urunId, an: x.an } : x)),
  });
  if (!sayilmayan.length) return [];
  const adlar = await bolumAdlari(tx, b);
  return sayilmayan.map((id) => adlar.get(id) ?? String(id));
}

async function canliUrunler(tx: Exec, belgeId: number, urunler: readonly number[]): Promise<Set<number>> {
  const rows = (await tx.execute(sql`
    select distinct o.urun_id id from magaza_stok_okutmalari o where o.belge_id = ${belgeId} and o.urun_id = any(${dizi(urunler)}::int[]) and ${canli}`)) as unknown as { id: number }[];
  return new Set(rows.map((r) => r.id));
}

/**
 * Baştan sayılacak ürünlerin eski okutmaları geri alınır (docs/MAGAZA-STOK.md › Baştan say): okutmalar toplandığı için ürün yeniden
 * okutulunca iki kat olurdu. Baştan say denmeden önce okutulup sonra gelen okutma da: belgede kalır, sayılmaz. Olayların cihazı
 * ayrılmış önek taşır (hiçbir telefon gönderemez). Geri alınan okutma sayısını döner
 */
export async function eskiOkutmalariGeriAl(tx: Tx, belge: Belge, kim: { id: number | null; name: string }, an: Date): Promise<number> {
  const b = bolumlu(belge);
  const l = b.sayimBolumleri.yeniden;
  if (!l.length) return 0;
  const zaman = an.toISOString();
  const rows = (await tx.execute(sql`
    insert into magaza_stok_okutmalari (id, belge_id, urun_id, barkod, barkod_norm, adet, geri_alinan, bolum, bolum_id, kisi_id, kisi_adi, cihaz, zaman, istemci_zamani, varis_at, gec, baglandi_at, duzeltme_id)
    select gen_random_uuid(), o.belge_id, o.urun_id, o.barkod, o.barkod_norm, -o.adet, o.id, o.bolum, o.bolum_id, ${kim.id}::int, ${kim.name.slice(0, 80)}, ${`${YENIDEN_CIHAZ_ONEKI}${b.id}`},
      ${zaman}::timestamptz, ${zaman}::timestamptz, ${zaman}::timestamptz, ${!okutmayaAcikMi(b.durum)}::boolean, o.baglandi_at, o.duzeltme_id
    from magaza_stok_okutmalari o
    join unnest(${dizi(l.map((x) => x.urunId))}::int[], ${msDizisi(l.map((x) => x.an))}::timestamptz[]) x(urun_id, an) on x.urun_id = o.urun_id and o.zaman <= x.an
    where o.belge_id = ${b.id} and ${canli}
    returning id`)) as unknown as { id: string }[];
  return rows.length;
}

/** Bitişi durduran ilk neden: sayana giden cümle ve işlem geçmişinin nedeni. Yalnız okutmalara bakar, kayıtlı stoğu söylemez */
export interface BitisEngeli {
  hata: string;
  gecmis: string;
}

export async function bitisEngeli(tx: Tx, belge: Belge): Promise<BitisEngeli | null> {
  const b = bolumlu(belge);
  if (toplamaMi(b)) return null;
  const sb = b.sayimBolumleri;
  const giren = hesabaGiren(sb);
  const adlar = await bolumAdlari(tx, b);
  const ad = (id: number) => adlar.get(id) ?? String(id);
  const disarida = (await tx.execute(sql`
    select coalesce(o.bolum_id, 0) id, count(*)::int n from magaza_stok_okutmalari o
    where o.belge_id = ${b.id} and o.urun_id is not null and (o.bolum_id is null or not (o.bolum_id = any(${dizi(giren)}::int[]))) and ${canli} group by 1 order by 1`)) as unknown as { id: number; n: number }[];
  const yazilmamis = disarida.find((x) => x.id === 0);
  if (yazilmamis) return { hata: M.bolumsuzOkutma(yazilmamis.n), gecmis: `bölümü yazılmamış okutma var (${yazilmamis.n})` };
  if (disarida.length) {
    const l = adListesi(disarida.map((x) => ad(x.id)));
    return { hata: M.disOkutma(l), gecmis: `sayımda olmayan bölümde okutma var (${l})` };
  }
  // Önce bu: okutmaları geri alınan ürünün bölümü boş görünür, "boş mu" sorusu yanlış yanıta götürür
  const bekleyen = sb.yeniden.filter((x) => !x.yok).map((x) => x.urunId);
  if (bekleyen.length) {
    const bulunan = await canliUrunler(tx, b.id, bekleyen);
    const eksik = bekleyen.filter((id) => !bulunan.has(id));
    if (eksik.length) {
      const u = s.perakendeUrunler;
      const rows = await tx.select({ ad: u.ad }).from(u).where(inArray(u.id, eksik)).orderBy(asc(u.ad), asc(u.id));
      const l = adListesi(rows.map((r) => r.ad));
      return { hata: M.yenidenBekliyor(l), gecmis: `baştan sayılacak ürün yeniden okutulmadı (${l})` };
    }
  }
  const okutulan = await okutulanBolumler(tx, b.id);
  const yanitsiz = sb.bolumler.filter((x) => (x.durum === "sayiliyor" || x.durum === "bitti") && !okutulan.has(x.id));
  if (yanitsiz.length) {
    const l = adListesi(yanitsiz.map((x) => ad(x.id)));
    return { hata: M.yanitsiz(l), gecmis: `okutma olmayan bölüm var (${l})` };
  }
  if (!giren.length) return { hata: M.bolumKalmadi, gecmis: "sayılan bölüm kalmadı" };
  return null;
}

// ---------------------------------------------------------------- Girdiler

/**
 * Ürünlerin `bas` anından sonraki hareketleri, etkin an sırasıyla: uygulanmış belgeler, bölümler arası taşımalar ve ürünü arayıp
 * kasaya satırını göndermeyen bölüm sayımları (hiç bulunmadı ya da bir şey değişmedi): deponun toplamı değişmez, bölümler sayılmıştır.
 * Mağaza'da yalnız sayımlar ve arşivleme: satış da mal belgeleri de bölümlerin kaydına yazılmaz
 */
async function urunHareketleri(tx: Exec, b: BolumluBelge, urunler: readonly number[], bolumIds: readonly number[], bas: number): Promise<Map<number, UrunHareketi[]>> {
  if (!urunler.length) return new Map();
  const an = new Date(bas).toISOString();
  const belgeler = (await tx.execute(sql`
    select e.urun_id, e.belge, e.tur, e.n::int n, ${ms(sql`e.an`)} an, ${ms(sql`e.uygulandi`)} uygulandi from (${etkiler(b, urunler)}) e where e.an > ${an}::timestamptz${b.depoId === null ? sql` and e.tur = 'sayim'` : sql``}`)) as unknown as {
    urun_id: number;
    belge: number;
    tur: string;
    n: number;
    an: number;
    uygulandi: number;
  }[];
  const ids = [...new Set(belgeler.map((x) => x.belge))];
  const adli = ids.length
    ? ((await tx.execute(sql`
        select o.belge_id belge, o.urun_id, o.bolum_id, sum(o.adet)::int n from magaza_stok_okutmalari o
        where o.belge_id = any(${dizi(ids)}::int[]) and o.urun_id = any(${dizi(urunler)}::int[]) and o.bolum_id = any(${dizi(bolumIds)}::int[]) and ${canli} group by 1, 2, 3`)) as unknown as {
        belge: number;
        urun_id: number;
        bolum_id: number;
        n: number;
      }[])
    : [];
  const defter = (await tx.execute(sql`
    select h.belge_id belge, h.islem_id::text islem, h.urun_id, h.bolum_id, h.miktar n, ${ms(sql`h.an`)} an from magaza_stok_bolum_hareketleri h
    where h.bolum_id = any(${dizi(bolumIds)}::int[]) and h.urun_id = any(${dizi(urunler)}::int[])
      and (h.belge_id = any(${dizi(ids)}::int[]) or (h.islem_id is not null and h.an > ${an}::timestamptz))
    order by h.id`)) as unknown as { belge: number | null; islem: string | null; urun_id: number; bolum_id: number; n: number; an: number }[];
  const grupla = <T extends { urun_id: number }>(l: readonly T[], anahtar: (x: T) => string | number) => {
    const m = new Map<string, T[]>();
    for (const x of l) {
      const k = `${anahtar(x)}:${x.urun_id}`;
      const v = m.get(k);
      if (v) v.push(x);
      else m.set(k, [x]);
    }
    return m;
  };
  // Başka sayımın ürünü aradığı bölümler: bölüm sayımında hesaba girenler; öbür sayımda ürün bölümüyle sayıldıysa ya da
  // sıfırlandıysa hepsi, bölümsüz sayıldıysa hiçbiri
  const t = s.magazaStokBelgeleri;
  const uygulananSayimlar = [...new Set(belgeler.filter((x) => x.tur === "sayim").map((x) => x.belge))];
  const bolumSayimlari = (
    await tx
      .select({ id: t.id, sb: t.sayimBolumleri, bittiAt: t.bittiAt, uygulandiAt: t.uygulandiAt })
      .from(t)
      .where(and(eq(t.branchId, b.branchId), yerde(t.depoId, b.depoId), eq(t.tur, "sayim"), isNotNull(t.sayimBolumleri), inArray(t.durum, ["onaylandi", "uygulandi"]), sql`${t.egitim} is not true`, sql`${t.id} <> ${b.id}`, sql`(${t.bittiAt} > ${an}::timestamptz or ${t.id} = any(${dizi(uygulananSayimlar)}::int[]))`))
  ).map((x) => ({ ...x, sb: x.sb!, giren: hesabaGiren(x.sb!) }));
  const girenOf = new Map(bolumSayimlari.map((x) => [x.id, x.giren]));
  const sayimlar = [...new Set([...uygulananSayimlar, ...girenOf.keys()])];
  const sr = s.magazaStokBelgeSatirlari;
  const sayilanlar = sayimlar.length ? await tx.select({ belge: sr.belgeId, urunId: sr.urunId, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, hesap: sr.bolumHesabi }).from(sr).where(and(inArray(sr.belgeId, sayimlar), inArray(sr.urunId, [...urunler]))) : [];
  const sayimOf = new Map(sayilanlar.map((x) => [`${x.belge}:${x.urunId}`, x]));
  const adliOf = grupla(adli, (x) => x.belge);
  const defterOf = grupla(defter.filter((x) => x.belge !== null), (x) => x.belge!);
  const aranan = (x: { belge: number; urunId: number; sayilmadi: boolean; hesap: BolumHesabi | null }): UrunHareketi["sayilan"] => {
    if (x.hesap && !belgeHesabiMi(x.hesap)) return arananBolumler(x.hesap, bolumSonucu(x.hesap, x.hesap.cevap), girenOf.get(x.belge) ?? []);
    const l = adliOf.get(`${x.belge}:${x.urunId}`) ?? [];
    return x.sayilmadi || l.length ? bolumIds.map((id): [number, number] => [id, l.find((o) => o.bolum_id === id)?.n ?? 0]) : [];
  };
  type Sirali = UrunHareketi & { uygulandi: number; sira: number };
  const out = new Map<number, Sirali[]>();
  const ekle = (urunId: number, h: Sirali) => {
    const l = out.get(urunId);
    if (l) l.push(h);
    else out.set(urunId, [h]);
  };
  for (const x of belgeler) {
    const k = `${x.belge}:${x.urun_id}`;
    const isaret = x.n < 0 ? -1 : 1;
    const sayim = sayimOf.get(k);
    ekle(x.urun_id, {
      belge: x.belge,
      an: Number(x.an),
      toplam: x.n,
      // Sayımın okutması mal hareketi değildir
      bolumler: x.tur === "sayim" ? [] : (adliOf.get(k) ?? []).map((o): [number, number] => [o.bolum_id, isaret * o.n]),
      defter: (defterOf.get(k) ?? []).map((d): [number, number] => [d.bolum_id, d.n]),
      ...(sayim ? { sayilan: aranan(sayim) } : {}),
      uygulandi: Number(x.uygulandi),
      sira: x.belge,
    });
  }
  const islenen = new Set(belgeler.map((x) => `${x.belge}:${x.urun_id}`));
  for (const x of bolumSayimlari) {
    for (const urunId of urunler) {
      const k = `${x.id}:${urunId}`;
      const r = sayimOf.get(k);
      if (islenen.has(k) || r?.kasadaYok || r?.karar === "ret") continue;
      let bulunan: UrunHareketi["sayilan"] = x.giren.map((id) => [id, 0]);
      if (r?.hesap) {
        const sonuc = bolumSonucu(r.hesap, r.hesap.cevap);
        // Kasaya giden satır uygulanınca sayılır
        if (sonuc.durum !== "tamam" || sonuc.gonderilir) continue;
        bulunan = arananBolumler(r.hesap, sonuc, x.giren);
      } else if (x.sb.sigmayan || x.sb.toplanan || x.sb.cikarilan?.includes(urunId)) continue; // satırı olmaması bulunmadığını söylemez
      ekle(urunId, { an: r?.hesap?.an ?? x.bittiAt!.getTime(), toplam: 0, bolumler: [], defter: [], sayilan: bulunan, uygulandi: x.uygulandiAt?.getTime() ?? Infinity, sira: x.id });
    }
  }
  for (const l of grupla(defter.filter((x) => x.islem !== null), (x) => x.islem!).values()) {
    const satirlar = l.map((d): [number, number] => [d.bolum_id, d.n]);
    ekle(l[0].urun_id, { an: Number(l[0].an), toplam: 0, bolumler: satirlar, defter: satirlar, uygulandi: Number(l[0].an), sira: 0 });
  }
  for (const l of out.values()) l.sort((x, y) => x.an - y.an || x.uygulandi - y.uygulandi || x.sira - y.sira);
  return out;
}

/**
 * Kodu şubenin başka bir ürününde de olan ürünler: kasa ikisini tek ürün sayabilir, farkı birine yazar ve öbüründe "beklenen =
 * sayılan" der; rakam tutar, adet kaybolur. Barkod her denk biçimiyle, stok kodu kasanın yazımıyla karşılaştırılır
 */
export function ortakKodlular(urunler: readonly { id: number; barkod: string | null; sku: string | null }[]): Set<number> {
  const sahip = new Map<string, number>();
  const ortak = new Set<number>();
  for (const u of urunler) {
    const barkod = okutmaBarkodu(u.barkod);
    const sku = u.sku ? urunKoduYaz(u.sku) : null;
    for (const k of new Set([...(barkod ? barkodDenkleri(barkod) : []), ...(sku ? [sku, ...barkodDenkleri(sku)] : [])])) {
      const once = sahip.get(k);
      if (once === undefined) sahip.set(k, u.id);
      else if (once !== u.id) ortak.add(once).add(u.id);
    }
  }
  return ortak;
}

export async function subeninOrtakKodlulari(tx: Exec, branchId: string): Promise<Set<number>> {
  const u = s.perakendeUrunler;
  return ortakKodlular(await tx.select({ id: u.id, barkod: u.barkod, sku: u.sku }).from(u).where(eq(u.branchId, branchId)));
}

export interface KurulanSatir {
  urunId: number;
  /** Sayılan bölümlerde okutulan toplam */
  sayilan: number;
  hesap: BolumHesabi;
  /** Kasaya giden son okutma; yok: hesabın anı (depolar) */
  son?: number;
  /** Sayım başladıktan sonra tamamlanan mal belgeleri */
  mallar: readonly SayimMali[];
  /** Onaylayana sorulan belgeler; hesap dışı üründe boş */
  sorulan: readonly SayimMali[];
  /** Kasanın henüz uygulamadığı, sayımdan önce sayılan ya da uygulanınca hesabın anını kaydıracak belge */
  bekleyen?: number;
  /** Satırın başka belge yanıtlarıyla hesabı: ekranın "Evet" ve "Hayır" rakamları */
  yanitla: (yanitlar: readonly BelgeYaniti[]) => BolumHesabi;
}

/** Bir ürünün hesabı, belge yanıtlarına göre (src/lib/perakende/bolum-belgeleri.ts `belgeliHesap`) */
type HesapKurucu = (yanitlar: readonly BelgeYaniti[]) => ReturnType<typeof belgeliHesap>;

/**
 * Mağaza'nın satırları (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri). T ürünün ilk okutmasıdır: ondan sonraki satışı kasa kendisi
 * düşer. Satış ve gelen mal bölüm söylemediği için bölümün malı okutulandır; toplamı önceki sayımlardan kalan durum belirler (`yer`)
 */
async function magazaHesaplari(
  tx: Exec,
  b: BolumluBelge,
  g: {
    bolumler: readonly { id: number; arsiv: boolean }[];
    giren: readonly number[];
    bitti: number;
    sayimBasi: number;
    mallar: ReadonlyMap<number, readonly SayimMali[]>;
    urunler: ReadonlyMap<number, { sayilan: { id: number; adet: number; ilk: number; son: number }[]; okutulmayan: { id: number; ilk: number; kayitli: number }[] }>;
  },
): Promise<Map<number, { kur: HesapKurucu; son: (h: BolumHesabi) => number }>> {
  const bolumIds = g.bolumler.map((x) => x.id);
  const anlar = new Map([...g.urunler].map(([id, x]) => [id, x.sayilan.length ? Math.min(...x.sayilan.map((y) => y.ilk)) : g.bitti]));
  const oAn = new Map<number, Map<number, number>>();
  for (const x of await bolumStoklari(tx, bolumIds, new Map([...anlar].map(([id, t]) => [id, new Date(t)])))) oAn.set(x.urunId, (oAn.get(x.urunId) ?? new Map<number, number>()).set(x.bolumId, x.oAn ?? 0));
  const [girdiler, geziler, toplamlar] = [await yerGirdileri(tx, b, anlar), await bolumGezileri(tx, b), await belgeToplamlari(tx, b, anlar)];
  // Sayımda olmayan etkin bölümler; biri hiç gezilmediyse bulunmayan mal orada olabilir
  const disarida = g.bolumler.filter((x) => !x.arsiv && !g.giren.includes(x.id)).map((x) => geziler.get(x.id));
  const gezildi = disarida.some((x) => x === undefined) ? null : Math.min(Infinity, ...(disarida as number[]));
  return new Map(
    [...g.urunler].map(([id, x]) => {
      const an = anlar.get(id)!;
      const yer: YerGirdisi = { ...girdiler.get(id)!, ...(gezildi === null ? {} : { gezildi: Math.min(an, gezildi) }) };
      const kur: HesapKurucu = (yanitlar) =>
        belgeliHesap({ an, sayimBasi: g.sayimBasi, bitti: g.bitti, sayilan: x.sayilan, okutulmayan: x.okutulmayan, kayitli: oAn.get(id) ?? new Map(), hareketler: [], belgeToplami: toplamlar.get(id) ?? 0, yer }, g.mallar.get(id) ?? [], yanitlar);
      // Kasa hareketi ürünün arandığı süre boyunca arasın: bulunmadığı bölüm bitişe dek arandı
      const son = (h: BolumHesabi) => Math.max(an, ...(h.bolumler.some((y) => y.sayilan === null) || (gezildi !== null && x.okutulmayan.length) ? [g.bitti] : x.sayilan.map((y) => y.son)));
      return [id, { kur, son }];
    }),
  );
}

/** Uygulanmış belgelerin ürünün hesap anına kadarki toplamı */
async function belgeToplamlari(tx: Exec, b: BolumluBelge, anlar: ReadonlyMap<number, number>): Promise<Map<number, number>> {
  const ids = [...anlar.keys()];
  const rows = (await tx.execute(sql`
    select e.urun_id, sum(e.n)::int n from (${etkiler(b, ids)}) e
      join unnest(${dizi(ids)}::int[], ${msDizisi([...anlar.values()])}::timestamptz[]) x(urun_id, t) on x.urun_id = e.urun_id and e.an <= x.t
    group by 1`)) as unknown as { urun_id: number; n: number }[];
  return new Map(rows.map((x) => [x.urun_id, x.n]));
}

/**
 * Sayımın ürünleri ve hesap girdileri: okutulanlar, sayılan bölümlerde bitişte kaydı olanlar, deponun etkin bölümlerinin hepsi
 * sayılıyorsa yalnız Bölümsüz'de duranlar; bu sırayla. `sabit` verilirse yalnız Bölümsüz'de duranlar yeniden aranmaz, belgenin
 * satırlarındakiler kalır (deponun miktarı sayımdan sonra da değişir). `yazili`: satırların belge yanıtları; geçmeyen yanıt düşer
 */
async function hesaplariKur(tx: Exec, b: BolumluBelge, sabit?: readonly number[], yazili?: ReadonlyMap<number, readonly BelgeYaniti[]>): Promise<KurulanSatir[]> {
  const sb = b.sayimBolumleri;
  const bolumler = await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr");
  const bolumIds = bolumler.map((x) => x.id);
  const giren = hesabaGiren(sb);
  const bitti = (b.bittiAt ?? new Date()).getTime();
  const okutma = (await tx.execute(sql`
    select o.urun_id, o.bolum_id, sum(o.adet)::int n, ${ms(sql`min(o.zaman)`)} ilk, ${ms(sql`max(o.zaman)`)} son from magaza_stok_okutmalari o
    where o.belge_id = ${b.id} and o.bolum_id = any(${dizi(giren)}::int[]) and ${canli} group by 1, 2`)) as unknown as { urun_id: number | null; bolum_id: number; n: number; ilk: number; son: number }[];
  /**
   * Bölümün gezilmeye başlandığı an: her ürünün ilk okutması, geri alınmış olsa da (baştan sayılan ürün o ilk okutma olabilir);
   * okutulmadan boş denen bölümde boş dendiği an. Yeniden açılıp bitirilen sayımda ileri kaymaz
   */
  const gezildi = new Map(sb.bolumler.flatMap((x): [number, number][] => (x.bakildi === undefined ? [] : [[x.id, x.bakildi]])));
  const ilkler = (await tx.execute(sql`
    select o.bolum_id id, ${ms(sql`min(o.zaman)`)} ilk from magaza_stok_okutmalari o
    where o.belge_id = ${b.id} and o.bolum_id = any(${dizi(giren)}::int[]) and o.geri_alinan is null group by 1`)) as unknown as { id: number; ilk: number }[];
  for (const x of ilkler) gezildi.set(x.id, Math.min(gezildi.get(x.id) ?? Infinity, Number(x.ilk)));
  const sayilan = new Map<number, { id: number; adet: number; ilk: number; son: number }[]>();
  for (const x of okutma) {
    if (x.urun_id === null) continue;
    const l = sayilan.get(x.urun_id) ?? [];
    l.push({ id: x.bolum_id, adet: x.n, ilk: Number(x.ilk), son: Number(x.son) });
    sayilan.set(x.urun_id, l);
  }
  const sayimBasi = Math.min(bitti, ...gezildi.values());
  const kayitlar = (await tx.execute(sql`
    select h.urun_id, h.bolum_id, sum(h.miktar)::int n from magaza_stok_bolum_hareketleri h
    where h.bolum_id = any(${dizi(giren)}::int[]) and h.an <= ${new Date(bitti).toISOString()}::timestamptz group by 1, 2 having sum(h.miktar) > 0`)) as unknown as {
    urun_id: number;
    bolum_id: number;
    n: number;
  }[];
  const kayitli = new Map<number, Map<number, number>>();
  for (const x of kayitlar) kayitli.set(x.urun_id, (kayitli.get(x.urun_id) ?? new Map<number, number>()).set(x.bolum_id, x.n));

  const sirala = (l: Iterable<number>) => [...l].sort((x, y) => x - y);
  const urunler = [...sirala(sayilan.keys()), ...sirala([...kayitli.keys()].filter((id) => !sayilan.has(id)))];
  const var_ = new Set(urunler);
  const bolumsuzler = sabit ?? (tamamiMi(sb, bolumler) ? ((await depoMiktarlari(tx, b.branchId, b.depoId)) ?? []).flatMap(([id, n]) => (n === 0 ? [] : [id])) : []);
  const ek = sirala(bolumsuzler.filter((id) => !var_.has(id)));
  if (!urunler.length && !ek.length) return [];

  const u = s.perakendeUrunler;
  const katalog = await tx.select({ id: u.id, barkod: u.barkod, sku: u.sku, birim: u.satisBirimi }).from(u).where(eq(u.branchId, b.branchId));
  const birim = new Map(katalog.map((x) => [x.id, x.birim]));
  const ortak = ortakKodlular(katalog);
  // Silinmiş ürünün özetteki kaydı satır olmaz
  const hepsi = [...urunler, ...ek].filter((id) => birim.has(id));

  const yenidenAn = new Map(sb.yeniden.map((x) => [x.urunId, x.an]));
  const okutulmayanlar = (id: number) =>
    giren
      .filter((x) => !(sayilan.get(id) ?? []).some((y) => y.id === x))
      // Baştan sayılan ürün bütün bölümlerde yeniden arandı
      .map((x) => ({ id: x, ilk: Math.max(gezildi.get(x) ?? bitti, yenidenAn.get(id) ?? 0), kayitli: kayitli.get(id)?.get(x) ?? 0 }));
  const mallar = await sonrakiMallar(tx, b, hepsi, b.depoId === null ? [] : bolumIds, sayimBasi);
  const satir = (id: number, kur: HesapKurucu, son?: (h: BolumHesabi) => number, kaydiran?: number): KurulanSatir => {
    const disarida = !adetleSayilir(birim.get(id)!) ? "adetsiz" : ortak.has(id) ? "kasada_ortak" : null;
    const { hesap, etki } = kur(yazili?.get(id) ?? []);
    const bekleyen = etki.bekleyen ?? kaydiran;
    return {
      urunId: id,
      sayilan: (sayilan.get(id) ?? []).reduce((a, y) => a + y.adet, 0),
      hesap: disarida ? { ...hesap, disarida } : hesap,
      ...(son ? { son: son(hesap) } : {}),
      mallar: mallar.get(id) ?? [],
      // Kodu ortak üründe kasanın rakamı iki ürünündür: hesaba girmez, belgesi de sorulmaz
      sorulan: disarida ? [] : etki.sorulan,
      ...(bekleyen === undefined ? {} : { bekleyen }),
      yanitla: (l) => kur(l).hesap,
    };
  };
  if (b.depoId === null) {
    const m = await magazaHesaplari(tx, b, { bolumler, giren, bitti, sayimBasi, mallar, urunler: new Map(hepsi.map((id) => [id, { sayilan: sayilan.get(id) ?? [], okutulmayan: okutulmayanlar(id) }])) });
    return hepsi.map((id) => satir(id, m.get(id)!.kur, m.get(id)!.son));
  }

  const hareketler = await urunHareketleri(tx, b, hepsi, bolumIds, sayimBasi);
  const g = new Map(
    hepsi.map((id) => {
      const l = sayilan.get(id) ?? [];
      const okutulmayan = okutulmayanlar(id);
      const anOf = (ek: readonly UrunHareketi[]) => sayimAni({ bitti, sayilan: l, okutulmayan, hareketler: [...(hareketler.get(id) ?? []), ...ek] });
      const an = anOf([]);
      const kaydiran = mallar.get(id)?.find((m) => m.bekliyor && anOf([{ belge: m.belge, an: m.an, toplam: m.adet, bolumler: m.bolumler, defter: m.defter }]) !== an);
      return [id, { sayilan: l, okutulmayan, an, kaydiran: kaydiran?.belge }] as const;
    }),
  );
  const oAn = new Map<number, Map<number, number>>();
  for (const x of await bolumStoklari(tx, bolumIds, new Map([...g].map(([id, x]) => [id, new Date(x.an)])))) {
    oAn.set(x.urunId, (oAn.get(x.urunId) ?? new Map<number, number>()).set(x.bolumId, x.oAn ?? 0));
  }
  const toplamlar = await belgeToplamlari(tx, b, new Map([...g].map(([id, x]) => [id, x.an])));
  return hepsi.map((id) => {
    const x = g.get(id)!;
    return satir(id, (yanitlar) =>
      belgeliHesap({ an: x.an, sayimBasi, bitti, sayilan: x.sayilan, okutulmayan: x.okutulmayan, kayitli: oAn.get(id) ?? new Map(), hareketler: hareketler.get(id) ?? [], belgeToplami: toplamlar.get(id) ?? 0 }, mallar.get(id) ?? [], yanitlar),
      undefined,
      x.kaydiran,
    );
  });
}

/** Yerin etkin bölümlerinin hepsi sayılıyor mu: Bölümsüz'de kalanın eksik olup olmadığı sorulabilir */
export const tamamiMi = (sb: SayimBolumleri, bolumler: readonly { id: number; arsiv: boolean }[]): boolean => {
  const giren = new Set(hesabaGiren(sb));
  return bolumler.every((x) => x.arsiv || giren.has(x.id));
};

/** Kalan eksik sayılabilir mi: depoda bütün bölümler bu sayımdaysa; Mağaza'da önceki sayımlarda gezilenler de sayılır, ürün başına (`yer.gezildi`) */
const kalanSorulur = (b: BolumluBelge, bolumler: readonly { id: number; arsiv: boolean }[]): boolean => b.depoId === null || tamamiMi(b.sayimBolumleri, bolumler);

/**
 * Belgenin satırlarını okutmalardan ve bölümlerin kaydından yeniden kurar; kasanın yanıtı silinir. Kasaya giden an T'dir. Belge
 * sınırına sığmayan okutulmamış ürünler dışarıda kalır (sayısı onaylayana söylenir), okutulanlar kalmaz: `sigmaz`. `okutulan`
 * sayana söylenen tek sayıdır
 */
export async function bolumSatirlariniKur(tx: Tx, belge: Belge): Promise<{ okutulan: number; sigmaz: boolean }> {
  const b = bolumlu(belge);
  const sr = s.magazaStokBelgeSatirlari;
  if (toplamaMi(b)) {
    const rows = await tx
      .update(sr)
      .set({ beklenen: null, fark: null, hareketGordu: null, kasadaYok: false, karar: null, bolumHesabi: sql`jsonb_set(${sr.bolumHesabi}, '{beklenen}', 'null')` })
      .where(eq(sr.belgeId, b.id))
      .returning({ urunId: sr.urunId });
    return { okutulan: rows.length, sigmaz: false };
  }
  const satirlar = await hesaplariKur(tx, b);
  await tx.delete(sr).where(eq(sr.belgeId, b.id));
  const okutulan = satirlar.filter((x) => x.sayilan > 0).length;
  if (okutulan > BELGE_SATIR_EN_COK) return { okutulan, sigmaz: false };
  const cikarilan = new Set(b.sayimBolumleri.cikarilan);
  let giren = satirlar.slice(0, BELGE_SATIR_EN_COK);
  const kayitlar = giren.map(({ urunId, sayilan, hesap, son }) => {
    const an = hesap.disarida ? null : new Date(hesap.an);
    return {
      belgeId: b.id,
      urunId,
      sayilan,
      ilkOkutma: an,
      sonOkutma: an && son !== undefined ? new Date(son) : an,
      // Okutulup birimi metreye çevrilen ürün bitişte ve onayda söylenir (`kesirliUrun`)
      sayilmadi: !!hesap.disarida && !(hesap.disarida === "adetsiz" && sayilan > 0),
      karar: cikarilan.has(urunId) ? "ret" : null,
      bolumHesabi: hesap,
    };
  });
  for (let i = 0; i < kayitlar.length; i += 1000) await tx.insert(sr).values(kayitlar.slice(i, i + 1000));
  // Belge henüz kasaya geçmemiş olabilir: boyu kasaya gideceği biçimle
  const giden: Belge = { ...b, durum: "kasada" };
  let sigmaz = await kasayaSigmaz(tx, giden);
  while (sigmaz && giren.length > okutulan) {
    const kalan = okutulan + Math.floor((giren.length - okutulan) / 2);
    await tx.delete(sr).where(and(eq(sr.belgeId, b.id), sql`${sr.urunId} = any(${dizi(giren.slice(kalan).map((x) => x.urunId))}::int[])`));
    giren = giren.slice(0, kalan);
    sigmaz = await kasayaSigmaz(tx, giden);
  }
  const sigmayan = satirlar.length - giren.length;
  if (sigmayan !== (b.sayimBolumleri.sigmayan ?? 0)) {
    const { sigmayan: _eski, ...kalan } = b.sayimBolumleri;
    void _eski;
    await bolumleriKaydet(tx, b, sigmayan ? { ...kalan, sigmayan } : kalan);
  }
  return { okutulan, sigmaz };
}

// ---------------------------------------------------------------- Kasanın yanıtı

const onaylanacak = (x: SakliSatir): OnaylanacakSatir => ({ urunId: x.urunId, sayilan: x.sayilan, hesap: x.hesap, cikarildi: x.karar === "ret", kasadaYok: x.kasadaYok });

interface SakliSatir {
  urunId: number;
  sayilan: number;
  kasadaYok: boolean;
  karar: string | null;
  hesap: BolumHesabi;
  son?: number;
}

async function sakliSatirlar(tx: Exec, belgeId: number): Promise<SakliSatir[]> {
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await tx.select({ urunId: sr.urunId, sayilan: sr.sayilan, kasadaYok: sr.kasadaYok, karar: sr.karar, hesap: sr.bolumHesabi, son: sr.sonOkutma }).from(sr).where(eq(sr.belgeId, belgeId)).orderBy(asc(sr.urunId));
  return rows.flatMap(({ son, ...r }) => (r.hesap ? [{ ...r, hesap: r.hesap, ...(r.hesap.yer && son ? { son: son.getTime() } : {}) }] : []));
}

/** Kasanın bildiği girdiler: bunlardan biri değiştiyse kasanın yanıtı bu satır için eskidir */
const kasaGirdisi = (x: { sayilan: number; hesap: BolumHesabi; son?: number }, toplamla: boolean) => JSON.stringify([x.sayilan, x.hesap.an, x.hesap.disarida ?? null, toplamla ? x.hesap.belgeToplami : null, x.hesap.disarida ? null : (x.son ?? null)]);
/**
 * Panelin bölüm kaydından gelen girdiler. Alanlar tek tek: `jsonb`den dönen nesnenin alan sırası yazılanınki değildir. Malı bölümden
 * çıkmış sayılan belgeyi kasa uygulayınca kaydı defter düşer (`cikan` boşalır): sonuç değişmez, rakam eskimiş sayılmaz. Sonradan
 * gelen mal da yalnız kasa eksideyse sonucu değiştirir
 */
const bolumGirdisi = ({ adli, adsiz, adsizBastan, bolumler, oteki, yer: y, yanitlar = [], once = 0, icinde = 0, icindeKayitli = 0, ...h }: BolumHesabi) =>
  JSON.stringify([yanitlar, once, icinde, icindeKayitli, eksiIkiKezKapanir({ ...h, once, adli, yer: y }), adli, adsiz, adsizBastan, bolumler.flatMap((x) => (x.sayilan === null && !x.kayitli && !x.mal ? [] : [[x.id, x.sayilan, x.ilk, x.kayitli, x.mal]])), oteki, ...(y ? [y.durum.kitap, y.durum.bolumler, y.durum.acik, y.giris, y.cikis, y.gezildi ?? null, y.eski ?? null] : [])]);
/** Yeniden kurulan hesap, kasanın önceki yanıtıyla: beklediği adet ve (Mağaza'da) sayarken gördüğü hareket */
const yanitli = (h: BolumHesabi, beklenen: number | null, hareket: boolean): BolumHesabi => ({ ...h, beklenen, ...(h.yer && hareket ? { yer: { ...h.yer, hareket: true as const } } : {}) });

/** Panelin bildikleri değişince sonucu da değişen satır; kasanın beklediği aynı sayılır */
const rakamDegisti = (x: SakliSatir, yeni: KurulanSatir | undefined) => !yeni || bolumGirdisi(x.hesap) !== bolumGirdisi({ ...yeni.hesap, beklenen: x.hesap.beklenen });

/** Saklanan satırlar ile bugünkü girdiler: `kasa`: kasanın yanıtı eskidi; `bolum`: yalnız bölümlerin kaydı ya da belge yanıtları değişti */
async function satirlarDegisti(tx: Exec, b: BolumluBelge, sakli: readonly SakliSatir[], toplamla: boolean): Promise<{ degisen: "kasa" | "bolum" | null; satirlar: Map<number, KurulanSatir> }> {
  const satirlar = new Map((await hesaplariKur(tx, b, sakli.map((x) => x.urunId), new Map(sakli.map((x) => [x.urunId, x.hesap.yanitlar ?? []])))).map((x) => [x.urunId, x]));
  const eski = new Map(sakli.map((x) => [x.urunId, x]));
  const kasa =
    sakli.some((x) => !satirlar.has(x.urunId) || kasaGirdisi(x, toplamla) !== kasaGirdisi(satirlar.get(x.urunId)!, toplamla)) ||
    // Sığmadığı için dışarıda kalan okutulmamış ürün her kuruluşta yeniden çıkar
    [...satirlar.values()].some((x) => !eski.has(x.urunId) && (x.sayilan > 0 || !b.sayimBolumleri.sigmayan));
  if (kasa) return { degisen: "kasa", satirlar };
  return { degisen: sakli.some((x) => rakamDegisti(x, satirlar.get(x.urunId))) ? "bolum" : null, satirlar };
}

const hesaplariYaz = async (tx: Tx, belgeId: number, satirlar: readonly { urunId: number; hesap: BolumHesabi; hareketGordu?: boolean | null; kasadaYok?: boolean }[]) => {
  for (let i = 0; i < satirlar.length; i += 1000) {
    const parti = satirlar.slice(i, i + 1000).map((x) => ({ u: x.urunId, h: x.hesap, g: x.hareketGordu ?? null, y: x.kasadaYok ?? null }));
    await tx.execute(sql`
      update magaza_stok_belge_satirlari r set bolum_hesabi = x.h, hareket_gordu = coalesce(x.g, r.hareket_gordu), kasada_yok = coalesce(x.y, r.kasada_yok)
      from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) x(u int, h jsonb, g boolean, y boolean) where r.belge_id = ${belgeId} and r.urun_id = x.u`);
  }
};

/**
 * Kasanın yanıtı: yalnız beklediği adet saklanır (kasanın farkı bütün deponun farkıdır, gösterilmez). Bitişten bu yana sayılan
 * anlar ya da ürünler değiştiyse (tarihi eski bir belge arada uygulandı) false: sayım yeniden kasaya gider
 */
export async function bolumSonucunuYaz(tx: Tx, belge: Belge, sonuc: ReadonlyMap<number, { beklenen: number; hareket: boolean }>, kasadaYok: ReadonlySet<number>): Promise<boolean> {
  const b = bolumlu(belge);
  const sakli = await sakliSatirlar(tx, b.id);
  if (toplamaMi(b)) {
    // Satırları eski sayımlardan: eskiyip eskimediğine onay bakar (`toplamayiOnayla`)
    await hesaplariYaz(tx, b.id, sakli.map(({ urunId, hesap }) => ({ urunId, hesap: { ...hesap, beklenen: sonuc.get(urunId)?.beklenen ?? null }, hareketGordu: false, kasadaYok: kasadaYok.has(urunId) })));
    return true;
  }
  const { degisen, satirlar } = await satirlarDegisti(tx, b, sakli, false);
  if (degisen === "kasa") return false;
  // Ürün tek bölümde aranırken satıldıysa adet o bölümdendir; birden çok bölümde hangi okutmadan önce olduğu bilinmez
  const cokBolum = hesabaGiren(b.sayimBolumleri).length > 1;
  await hesaplariYaz(
    tx,
    b.id,
    sakli.map(({ urunId }) => {
      const r = sonuc.get(urunId);
      const h = satirlar.get(urunId)!.hesap;
      return { urunId, hesap: yanitli(h, r && !h.disarida ? r.beklenen : null, cokBolum && !!r?.hareket), hareketGordu: r?.hareket ?? false, kasadaYok: kasadaYok.has(urunId) };
    }),
  );
  return true;
}

// ---------------------------------------------------------------- Sonradan tamamlanan belgeler

/**
 * Ürünleri okutulduktan sonra tamamlanan mal belgeleri: "Bu mal sayılan adetlerin içinde mi?" (docs/MAGAZA-STOK.md › Sayımdan sonra
 * tamamlanan belge; hangisi sorulur src/lib/perakende/bolum-belgeleri.ts). Onaya girmeyen satır sorulmaz
 */
async function bolumunBelgeleri(db: Exec, b: BolumluBelge, sakli: readonly SakliSatir[], satirlar: ReadonlyMap<number, KurulanSatir>): Promise<SonrakiBelge[]> {
  const l = sakli.flatMap((x) => {
    const y = satirlar.get(x.urunId);
    return y?.sorulan.length && x.karar !== "ret" && !x.kasadaYok && x.hesap.beklenen !== null ? [{ x, y }] : [];
  });
  if (!l.length) return [];
  const u = s.perakendeUrunler;
  const adlar = new Map((await db.select({ id: u.id, ad: u.ad }).from(u).where(sql`${u.id} = any(${dizi(l.map((r) => r.x.urunId))}::int[])`)).map((r) => [r.id, r.ad]));
  const tamami = kalanSorulur(b, await depolarinBolumleri(db, b.branchId, [b.depoId], "tr"));
  return sonrakiBelgeler(
    l.flatMap(({ x, y }) => {
      const yanitlar = y.hesap.yanitlar ?? [];
      const kalan = (m: SayimMali, icinde: 0 | 1) => yerdeKalan(yanitli(y.yanitla([...yanitlar.filter((z) => z[0] !== m.belge), [m.belge, m.adet, icinde]]), x.hesap.beklenen, !!x.hesap.yer?.hareket), y.mallar, tamami);
      return y.sorulan.map((m): SonrakiSatir => ({ urunId: x.urunId, ad: adlar.get(x.urunId) ?? "", sayilan: y.sayilan, yanitlar, belge: m.belge, tur: m.tur, an: m.an, adet: m.adet, bekliyor: !!m.bekliyor, bolumde: { evet: kalan(m, 1), hayir: kalan(m, 0) } }));
    }),
  );
}

/** Onayı bekleten belge cümlesi: yanıtlanmamış soru ya da kasanın uygulamadığı belge */
function belgelereBak(l: readonly SonrakiBelge[]): void {
  if (yanitBekleyen(l)) throw new UserError(magazaHata.tr.belge.onay.belgeYaniti);
  if (kasayiBekleyen(l)) throw new UserError(magazaHata.tr.belge.onay.belgeKasada);
}

/**
 * Yanıtı satırlara yazar (`sayimBelgesiniYanitla` çağırır; şube ve belge kilitli). Dönen: yanıtlanan ürünler; belge artık sorulmuyorsa
 * boş. `kasa`: kasanın yanıtı bu arada eskidi, hiçbir şey yazılmadı
 */
export async function bolumBelgesiniYanitla(tx: Tx, belge: Belge, girdi: { belge: number; icinde: boolean }): Promise<SayimMali[] | "kasa"> {
  const b = bolumlu(belge);
  if (toplamaMi(b)) return [];
  if (b.depoId === null) await magazaKilidi(tx, b.branchId, "share");
  const sakli = await sakliSatirlar(tx, b.id);
  const { degisen, satirlar } = await satirlarDegisti(tx, b, sakli, true);
  if (degisen === "kasa") return "kasa";
  const sorulan = sakli.flatMap((x) => satirlar.get(x.urunId)!.sorulan.filter((m) => m.belge === girdi.belge));
  if (!sorulan.length) return [];
  const yeni = sakli.map((x) => {
    const y = satirlar.get(x.urunId)!;
    const hesap = y.sorulan.some((m) => m.belge === girdi.belge) ? y.yanitla(gecerliYanitlar(x.hesap.yanitlar ?? [], y.sorulan, girdi)) : y.hesap;
    return { x, urunId: x.urunId, hesap: yanitli(hesap, x.hesap.beklenen, !!x.hesap.yer?.hareket) };
  });
  await hesaplariYaz(tx, b.id, yeni.filter((y) => bolumGirdisi(y.hesap) !== bolumGirdisi(y.x.hesap)));
  return sorulan;
}

type OnayliRakam = readonly [urunId: number, an: number, beklenen: number, fark: number];
const imzaOf = (l: readonly OnayliRakam[]) => createHash("sha256").update(JSON.stringify([...l].sort((x, y) => x[0] - y[0]))).digest("base64url").slice(0, 22);

/** Kasa onaylı rakamları kabul etmedi (`yeniden_hesap`): aynıları iki kez dönerse bir daha onaylanmaz */
export async function reddiKaydet(tx: Tx, belge: Belge): Promise<void> {
  const b = bolumlu(belge);
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await tx.select({ urunId: sr.urunId, fark: sr.fark, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, hesap: sr.bolumHesabi }).from(sr).where(eq(sr.belgeId, b.id));
  const imza = imzaOf(rows.flatMap((r): OnayliRakam[] => (r.sayilmadi || r.kasadaYok || r.karar === "ret" || r.fark === null || r.hesap?.beklenen == null ? [] : [[r.urunId, r.hesap.an, r.hesap.beklenen, r.fark]])));
  const once = b.sayimBolumleri.reddedilen;
  await bolumleriKaydet(tx, b, { ...b.sayimBolumleri, reddedilen: { imza, kez: once?.imza === imza ? once.kez + 1 : 1 } });
}

// ---------------------------------------------------------------- Onay

const cevapSemasi = z.enum(BULUNAMAYAN_CEVAPLARI);
const bolumOnaySemasi = z
  .object({
    bulunamayan: cevapSemasi.nullish(),
    /** Ürün başına başka yanıt */
    urunler: z.array(z.tuple([z.number().int().positive(), cevapSemasi])).max(BELGE_SATIR_EN_COK).nullish(),
    kalan: z.enum(KALAN_CEVAPLARI).nullish(),
  })
  .strict();
export type BolumOnayGirdisi = z.input<typeof bolumOnaySemasi>;

/** `hata`: belge yazıldı (kasaya döndü ya da rakamlar yenilendi), cümle işlemin dışında fırlatılır */
export type BolumOnaySonucu = { hata: string } | { gecmis: string };

/** Yalnız panelin bildikleri değişti: satırların hesabı yenilenir, belgenin sürümü artar. Belge yanıtı düştüyse true */
async function rakamlariYenile(tx: Tx, kisi: StokKisisi, b: BolumluBelge, sakli: readonly SakliSatir[], satirlar: ReadonlyMap<number, KurulanSatir>): Promise<boolean> {
  const dusen = sakli.some((x) => JSON.stringify(x.hesap.yanitlar ?? []) !== JSON.stringify(satirlar.get(x.urunId)!.hesap.yanitlar ?? []));
  await hesaplariYaz(tx, b.id, sakli.map((x) => ({ urunId: x.urunId, hesap: yanitli(satirlar.get(x.urunId)!.hesap, x.hesap.beklenen, !!x.hesap.yer?.hareket) })));
  await tx
    .update(s.magazaStokBelgeleri)
    .set({ ...(await yeniSurumle(tx, b.branchId)), updatedAt: new Date() })
    .where(eq(s.magazaStokBelgeleri.id, b.id));
  if (dusen) await gecmiseYaz(tx, kisi, b.branchId, "Bölüm sayımının rakamları yenilendi", `${belgeEtiketi(b)}: sayımdan sonra tamamlanan bir belge değişti, geri çekildi ya da kasada uygulanmadı; onay bekliyor`);
  return dusen;
}

/**
 * Mal belgesi geri çekildi (`belgeyiGeriCek` çağırır; şube ve belge kilitli, yeni sürüm henüz alınmadı): onaydaki bölüm sayımının
 * bir ürünü onun yüzünden "baştan sayın" diyorsa rakamlar yenilenir, kasanın yanıtı da eskidiyse sayım kasaya döner. Onay bunu
 * kendi yapamazdı: ekran o ürün baştan sayılmadan onaylatmaz. Öbür rakamlara dokunulmaz, onay onları yenilediğini söyler
 */
export async function geriCekileniSayimdanCikar(tx: Tx, kisi: StokKisisi, belge: Belge): Promise<void> {
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  // Her yerin ayrı açık sayımı olur ve transfer iki yere dokunur: ürünü paylaşan hepsine, numara sırasıyla (kilit sırası) bakılır
  const adaylar = await tx
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.branchId, belge.branchId),
        eq(t.tur, "sayim"),
        eq(t.durum, "incelemede"),
        sql`exists (select 1 from ${sr} x join ${sr} y on y.urun_id = x.urun_id and y.belge_id = ${belge.id} where x.belge_id = ${t.id})`,
      ),
    )
    .orderBy(asc(t.id));
  for (const aday of adaylar) await geriCekilendenSayim(tx, kisi, belge, aday.id);
}

async function geriCekilendenSayim(tx: Tx, kisi: StokKisisi, belge: Belge, sayimId: number): Promise<void> {
  const sr = s.magazaStokBelgeSatirlari;
  const b = await belgeKilitle(tx, sayimId, belge.branchId);
  if (b.durum !== "incelemede" || !bolumSayimiMi(b) || toplamaMi(b)) return;
  if (b.depoId === null) await magazaKilidi(tx, b.branchId, "share");
  const sakli = await sakliSatirlar(tx, b.id);
  const { degisen, satirlar } = await satirlarDegisti(tx, b, sakli, true);
  if (!degisen) return;
  const ortak = new Set((await tx.select({ id: sr.urunId }).from(sr).where(eq(sr.belgeId, belge.id))).map((x) => x.id));
  const degisenler = sakli.filter((x) => ortak.has(x.urunId) && rakamDegisti(x, satirlar.get(x.urunId))).map(onaylanacak);
  const tamami = kalanSorulur(b, await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr"));
  if (!BULUNAMAYAN_CEVAPLARI.some((bulunamayan) => onayiHesapla(degisenler, { bulunamayan }, tamami).some((x) => x.sonuc?.durum === "yeniden"))) return;
  if (degisen === "bolum") {
    await rakamlariYenile(tx, kisi, b, sakli, satirlar);
    return;
  }
  await sayimiKasayaDondur(tx, b, "kasada", b.kasaBildirimleri, new Date());
  await gecmiseYaz(tx, kisi, b.branchId, "Bölüm sayımı yeniden kasaya gitti", `${belgeEtiketi(b)}: ${belgeEtiketi(belge)} geri çekildi, fark yeniden hesaplanacak`);
}

/**
 * Bölüm sayımının onayından önceki denetim ve satırların son hali (`sayimiOnayla` çağırır; şube, belge ve depo kilitli). Girdiler
 * kilit altında yeniden hesaplanır: kasanın yanıtı eskidiyse sayım kasaya döner, yalnız bölümlerin kaydı değiştiyse rakamlar
 * yenilenir ve yeniden bakılır. Kasaya giden satırın farkı deponun gerçek farkıdır (D); hiçbir şeyi değiştirmeyen satır gitmez
 */
export async function bolumOnayiniHazirla(
  tx: Tx,
  belge: Belge,
  kisi: StokKisisi,
  girdi: { bolum?: unknown; bakilan?: unknown; surum?: number | null },
  kasayaDondur: (b: Belge) => Promise<unknown>,
): Promise<BolumOnaySonucu> {
  const b = bolumlu(belge);
  if (b.egitim) throw new UserError(M.denemeSonucu);
  const p = bolumOnaySemasi.safeParse(girdi.bolum ?? {});
  if (!p.success) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  const g = p.data;
  if (b.depoId === null) await magazaKilidi(tx, b.branchId);
  const engel = await bitisEngeli(tx, b);
  if (engel) throw new UserError(engel.hata);
  const kesirli = await kesirliUrun(tx, b.id);
  if (kesirli) throw new UserError(magazaHata.tr.belge.onay.kesirli(kesirli));

  const sakli = await sakliSatirlar(tx, b.id);
  const { degisen, satirlar } = await satirlarDegisti(tx, b, sakli, true);
  if (degisen === "kasa") {
    await kasayaDondur(b);
    await gecmiseYaz(tx, kisi, b.branchId, "Bölüm sayımı yeniden kasaya gitti", `${belgeEtiketi(b)}: sayım sürerken ${b.depoId === null ? "Mağaza'da" : "bu depoda"} bir belge uygulandı, fark yeniden hesaplanacak`);
    return { hata: b.depoId === null ? M.kasayaDonduMagaza : M.kasayaDondu };
  }
  if (degisen === "bolum") {
    return { hata: (await rakamlariYenile(tx, kisi, b, sakli, satirlar)) ? BELGE_DEGISTI : M.degisti };
  }

  const bolumler = await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr");
  const tamami = kalanSorulur(b, bolumler);
  const hesaplar = new Map(sakli.map((x) => [x.urunId, x]));
  const satirlari = onayiHesapla(sakli.map(onaylanacak), g, tamami);
  if (okutulanHicKasadaYok(sakli)) throw new UserError(magazaHata.tr.belge.onay.hicbiriKasadaYok);
  belgelereBak(await bolumunBelgeleri(tx, b, sakli, satirlar));
  await bekleyenBelgeDenetle(tx, b, satirlari.flatMap((x) => (x.sonuc ? [{ ...hesaplar.get(x.urunId)!, bekleyen: satirlar.get(x.urunId)!.bekleyen }] : [])));
  const durduran = onayEngeli(satirlari, g, tamami);
  if (durduran) throw new UserError(durduran.ne === "yeniden" ? M.yeniden(durduran.urun) : durduran.ne === "bulunamayan" ? M.bulunamayan(durduran.urun) : b.depoId === null ? M.kalanMagaza : M.kalan);
  const { noktalar, azalanlar } = await onayNoktalariOku(tx, b, satirlari.map((x) => x.onay), await bilinmeyenBarkodlar(tx, b.id));
  if (!isaretlerTamam(isaretlerOf(satirlari, { noktalar, azalanlar }), typeof girdi.surum === "number" ? girdi.bakilan : null)) throw new UserError(magazaHata.tr.belge.onay.bakilmadi);
  const red = b.sayimBolumleri.reddedilen;
  const imza = red && imzaOf(satirlari.flatMap((x): OnayliRakam[] => (x.sonuc?.gonderilir ? [[x.urunId, hesaplar.get(x.urunId)!.hesap.an, hesaplar.get(x.urunId)!.hesap.beklenen!, x.sonuc.fark]] : [])));
  if (red && red.kez >= 2 && red.imza === imza) throw new UserError(b.depoId === null ? M.reddedildiMagaza : M.reddedildi);

  const son = satirlari.map(({ onay, cevap }) => ({ ...onay, hesap: { ...hesaplar.get(onay.urunId)!.hesap, cevap } }));
  for (let i = 0; i < son.length; i += 1000) {
    const parti = son.slice(i, i + 1000).map((x) => ({ u: x.urunId, y: x.sayilmadi, f: x.fark, b: x.beklenen, h: x.hesap }));
    await tx.execute(sql`
      update magaza_stok_belge_satirlari r set sayilmadi = x.y, fark = x.f, beklenen = x.b, bolum_hesabi = x.h
      from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) x(u int, y boolean, f int, b int, h jsonb) where r.belge_id = ${b.id} and r.urun_id = x.u`);
  }
  const oz = farkOzeti(son, "degistirme");
  const yerlesen = satirlari.filter((x) => (x.sonuc?.yerlesen ?? 0) > 0);
  const adlar = new Map(bolumler.map((x) => [x.id, x.ad]));
  const sayilan = hesabaGiren(b.sayimBolumleri).map((id) => adlar.get(id) ?? String(id));
  const girmeyen = satirlari.filter((x) => x.girmeyen);
  return {
    gecmis: `bölüm sayımı (${adListesi(sayilan)}); ${oz.farkOlan} satırda fark (net +${oz.fazla}, ${0 - oz.eksik}); ${b.depoId === null ? "sayılmamış maldan" : "Bölümsüz'den"} yerleşen ${yerlesen.length} ürün (${yerlesen.reduce((a, x) => a + x.sonuc!.yerlesen, 0)} adet)${girmeyen.length ? `; hesaba girmeyen ${girmeyen.length} ürün (okutulan ${girmeyen.reduce((a, x) => a + x.girmeyen, 0)} adet)` : ""}${isaretKaydi(noktalar, "degistirme")}`,
  };
}

/** Yalnız okutulanlara bakılır: okutulmamış ama kalanı sorulan ürün, hiçbir sayılanı tanımayan kasayı saklamasın */
function okutulanHicKasadaYok(satirlar: readonly SakliSatir[]): boolean {
  return hicbiriKasadaYok(satirlar.filter((x) => x.sayilan > 0 && !x.hesap.disarida).map((x) => ({ sayilmadi: false, kasadaYok: x.kasadaYok })));
}

/**
 * Hesabın anında tamamlanmış ama kasanın henüz uygulamadığı belge: kasa uygulayınca beklenen değişir. Uygulanmadan onaylanan
 * sayımı kasa geri çevirirdi. Sorulmadan sayımdan önce sayılan ya da hesabın anını kaydıracak belge (`bekleyen`) de beklenir: ilkini
 * kasa uygulamazsa mal eksik kalırdı, ikincisinin malı bir kez eksik, bir kez belgesiyle düşerdi
 */
async function bekleyenBelgeDenetle(tx: Exec, b: BolumluBelge, satirlar: readonly (SakliSatir & { bekleyen?: number })[]): Promise<void> {
  if (!satirlar.length) return;
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const [r] = await tx
    .select({ id: t.id, ad: u.ad })
    .from(t)
    .innerJoin(sr, eq(sr.belgeId, t.id))
    .innerJoin(u, eq(u.id, sr.urunId))
    .innerJoin(sql`unnest(${dizi(satirlar.map((x) => x.urunId))}::int[], ${msDizisi(satirlar.map((x) => x.hesap.an))}::timestamptz[], ${dizi(satirlar.map((x) => x.bekleyen ?? 0))}::int[]) as x(urun_id, t, bekleyen)`, sql`x.urun_id = ${sr.urunId}`)
    .where(and(eq(t.branchId, b.branchId), eq(t.durum, "onaylandi"), or(yerde(t.depoId, b.depoId), and(eq(t.tur, "transfer"), yerde(t.hedefDepoId, b.depoId))), sql`${t.id} <> ${b.id}`, sql`(${t.onaylandiAt} <= x.t or ${t.id} = x.bekleyen)`))
    .orderBy(asc(t.id), asc(sr.urunId))
    .limit(1);
  if (r) throw new UserError(M.bekleyenBelge(r.ad, r.id));
}

// ---------------------------------------------------------------- Onay ekranı

export interface BolumOnaySatiri extends OnaylanacakSatir {
  ad: string;
  barkod: string | null;
  sku: string | null;
  nitelik: string;
}

/** Onaylayanın ekranı; sonuçları her yanıt için istemci `onayiHesapla` ile hesaplar */
export interface BolumOnayi {
  /** Sayımın bölümleri, ada göre; `adet` orada sayılan */
  bolumler: (BolumAdedi & { id: number; durum: SayimBolumDurumu })[];
  /** Deponun bütün bölümlerinin adları (arşivdekiler dahil) */
  adlar: [id: number, ad: string][];
  /** Bölümsüz'de kalan sorulabilir (`kalanSorulur`) */
  tamami: boolean;
  /** Sayım Mağaza'nın: sorular ve toplamlar oranın sözleriyle */
  magaza?: true;
  /** Bir şeyi değişen ya da yanıt isteyen ürünler */
  satirlar: BolumOnaySatiri[];
  /** Sayıldığı gibi kayıtlı, hiçbir şeyi değişmeyen ürün */
  degismeyen: number;
  /** Belge sınırına sığmadığı için sayıma girmeyen, okutulmamış ürün */
  sigmayan: number;
  /** Baştan say denmeden önce okutulup sonra gelen, sayılmayan okutma */
  eskiOkutma: number;
  onceki: [urunId: number, kayit: OncekiKayit][];
  /** Katalogda karşılığı olmayan barkodlar: adetleri stoğa girmez */
  bilinmeyenler: { barkod: string; sayilan: number }[];
  /** Okutulanların hiçbiri kasada yok: onaylanmaz, sayım yeniden açılır */
  hicbiriKasadaYok: boolean;
  telefonlar: BekleyenTelefon[];
  /** Çevrimdışı telefonda kalan okutmanın görünmeyeceği yazılır */
  telefonlaSayildi: boolean;
  yolda: YoldakiBelgeler;
  /** Ürünleri okutulduktan sonra tamamlanan belgelerin soruları: yanıtlanmadan onaylanmaz */
  sonraki: SonrakiBelge[];
}

/** Yanıta göre değişebilecek satır: onay ekranında gösterilir */
function gosterilir(x: SakliSatir): boolean {
  if (x.karar === "ret" || x.kasadaYok || x.hesap.disarida) return true;
  const r = bolumSonucu(x.hesap);
  return r.durum !== "tamam" || r.fark !== 0 || r.yerlesen !== 0 || r.bolumsuzSonra !== 0 || x.hesap.bolumler.some((y) => y.mal !== y.kayitli || y.cikan);
}

export async function bolumOnayiOku(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<BolumOnayi | null> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.branchId !== subeId || !bolumSayimiMi(belge) || toplamaMi(belge) || belge.durum !== "incelemede") return null;
  const b = belge;
  const u = s.perakendeUrunler;
  const [sakli, bolumler, [eski]] = await Promise.all([
    sakliSatirlar(db, b.id),
    depolarinBolumleri(db, b.branchId, [b.depoId]),
    db.execute(sql`
      select count(*)::int n from magaza_stok_okutmalari g join magaza_stok_okutmalari o on o.id = g.geri_alinan
      join unnest(${dizi(b.sayimBolumleri.yeniden.map((x) => x.urunId))}::int[], ${msDizisi(b.sayimBolumleri.yeniden.map((x) => x.an))}::timestamptz[]) x(urun_id, an) on x.urun_id = o.urun_id and o.varis_at > x.an
      where g.belge_id = ${b.id} and starts_with(g.cihaz, ${YENIDEN_CIHAZ_ONEKI})`) as unknown as Promise<{ n: number }[]>,
  ]);
  const gorunen = sakli.filter(gosterilir);
  const ids = gorunen.map((x) => x.urunId);
  const [sonraki, urunler, bilinmeyenler, baglam, adetler] = await Promise.all([
    sorulariOku(db, b, sakli),
    db.select({ id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, nitelikler: u.nitelikler }).from(u).where(sql`${u.id} = any(${dizi(ids)}::int[])`),
    bilinmeyenBarkodlar(db, b.id),
    onayBaglamiOku(db, b, ids),
    sayimBolumAdetleri(db, [b]),
  ]);
  const byId = new Map(urunler.map((x) => [x.id, x]));
  const durumlar = new Map(b.sayimBolumleri.bolumler.map((x) => [x.id, x.durum]));
  const adetOf = new Map((adetler.get(b.id) ?? []).map((x) => [x.id, x.adet]));
  return {
    bolumler: bolumler.flatMap((x) => (durumlar.has(x.id) ? [{ id: x.id, ad: x.ad, durum: durumlar.get(x.id)!, adet: adetOf.get(x.id) ?? null }] : [])),
    adlar: bolumler.map((x) => [x.id, x.ad]),
    tamami: kalanSorulur(b, bolumler),
    ...(b.depoId === null ? { magaza: true as const } : {}),
    satirlar: gorunen
      .map((x) => {
        const r = byId.get(x.urunId);
        return { ...onaylanacak(x), ad: r?.ad ?? "", barkod: r?.barkod ?? null, sku: r?.sku ?? null, nitelik: niteliklerOzeti(r?.nitelikler) };
      })
      .sort((x, y) => x.ad.localeCompare(y.ad, "tr") || x.urunId - y.urunId),
    degismeyen: sakli.length - gorunen.length,
    sigmayan: b.sayimBolumleri.sigmayan ?? 0,
    eskiOkutma: Number(eski?.n ?? 0),
    bilinmeyenler: bilinmeyenler.map(({ barkod, sayilan }) => ({ barkod, sayilan })),
    hicbiriKasadaYok: okutulanHicKasadaYok(sakli),
    ...baglam,
    sonraki,
  };
}

/** Ekranın soruları; sayım başladıktan sonra tamamlanmış belge yoksa hesap yeniden kurulmaz */
async function sorulariOku(db: Exec, b: BolumluBelge, sakli: readonly SakliSatir[]): Promise<SonrakiBelge[]> {
  if (!sakli.length) return [];
  const t = s.magazaStokBelgeleri;
  // Boş denen bölüm, ilk okutmadan önce gezilmiş olabilir
  const gezildi = new Date(Math.min((b.bittiAt ?? b.acildiAt).getTime(), ...b.sayimBolumleri.bolumler.flatMap((x) => x.bakildi ?? [])));
  const [aday] = await db
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.branchId, b.branchId),
        sql`${t.tur} <> 'sayim'`,
        or(eq(t.durum, "onaylandi"), and(eq(t.durum, "uygulandi"), eq(t.egitim, false))),
        or(yerde(t.depoId, b.depoId), and(eq(t.tur, "transfer"), yerde(t.hedefDepoId, b.depoId))),
        sql`coalesce(${t.onaylandiAt}, ${t.uygulandiAt}) > (select least(min(o.zaman), ${gezildi.toISOString()}::timestamptz) from magaza_stok_okutmalari o where o.belge_id = ${b.id})`,
      ),
    )
    .limit(1);
  return aday ? bolumunBelgeleri(db, b, sakli, (await satirlarDegisti(db, b, sakli, true)).satirlar) : [];
}

// ---------------------------------------------------------------- Eylemler

/** Belgeyi, şubeyi ve yeri kilitler, bölüm sayımı olduğunu denetler; kapılar çağıranda */
async function kilitli(tx: Tx, belge: Belge): Promise<BolumluBelge> {
  const sube = await subeKilitle(tx, belge.branchId);
  const b = bolumlu(await belgeKilitle(tx, belge.id, belge.branchId));
  if (toplamaMi(b)) throw new UserError(magazaHata.tr.belge.toplama.devamYok);
  await depoluBelgeKapisi(tx, sube, b);
  if (b.depoId === null) await magazaKilidi(tx, b.branchId, "share");
  return b;
}

const bolumKimligi = z.custom<number>(bolumKimligiMi, { message: magazaHata.tr.depoBolumu.yok });
const bolumYazimSemasi = z
  .object({
    ekle: z.array(bolumKimligi).max(BOLUM_SAYISI_EN_COK, { message: M.enCok(BOLUM_SAYISI_EN_COK) }).optional(),
    durumlar: z.array(z.object({ id: bolumKimligi, durum: z.enum(SAYIM_BOLUM_DURUMLARI) }).strict()).max(BOLUM_SAYISI_EN_COK).optional(),
  })
  .strict();
export type BolumYazimGirdisi = z.input<typeof bolumYazimSemasi>;

/**
 * Seçilen bölümler bu yerin ve arşivde değil (belge açarken, sayıma eklerken); yer işlemde kilitli olmalı. Adlarını döner
 */
export async function secilenBolumler(tx: Tx, subeId: string, depoId: Yer, ids: readonly number[]): Promise<Map<number, string>> {
  const var_ = new Map((await depolarinBolumleri(tx, subeId, [depoId], "tr")).map((x) => [x.id, x]));
  for (const id of ids) {
    const x = var_.get(id);
    if (!x) throw new UserError(magazaHata.tr.depoBolumu.yok);
    if (x.arsiv) throw new UserError(magazaHata.tr.depoBolumu.arsivde);
  }
  return new Map(ids.map((id) => [id, var_.get(id)!.ad]));
}

/**
 * Süren sayımın bölümleri (`stok.say`): bölüm eklenir, bitti, boş ya da sayılmadı denir. Okutması olan bölüme boş ya da sayılmadı,
 * olmayana bitti denmez. İkinci bölüm eklenince varsayılan bölüm biter ve bir daha gelmez. Belgenin sürümü değişmez (okutma gibi)
 */
export async function sayimBolumleriniYaz(kisi: StokKisisi, belgeId: number, girdi: unknown, db: DB = getDb()): Promise<void> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const p = bolumYazimSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  await db.transaction(async (tx) => {
    const b = await kilitli(tx, belge);
    if (!okutmayaAcikMi(b.durum)) throw new UserError(magazaHata.tr.belge.kapali);
    const sb = b.sayimBolumleri;
    const bolumler = new Map(sb.bolumler.map((x) => [x.id, x]));
    const ekle = [...new Set(p.data.ekle ?? [])].filter((id) => (bolumler.get(id)?.durum ?? "sayilmadi") === "sayilmadi");
    const adlar = await secilenBolumler(tx, b.branchId, b.depoId, ekle);
    for (const id of ekle) bolumler.set(id, { id, durum: "sayiliyor" });
    if (bolumler.size > BOLUM_SAYISI_EN_COK) throw new UserError(M.enCok(BOLUM_SAYISI_EN_COK));
    const okutulan = p.data.durumlar?.length ? await okutulanBolumler(tx, b.id) : new Map<number, number>();
    const hepsi = p.data.durumlar?.length ? await bolumAdlari(tx, b) : adlar;
    for (const { id, durum } of p.data.durumlar ?? []) {
      if (!bolumler.has(id)) throw new UserError(M.sayimdaDegil);
      const ad = hepsi.get(id) ?? String(id);
      if (durum === "bitti" && !okutulan.has(id)) throw new UserError(M.okutmaYok(ad));
      if ((durum === "bos" || durum === "sayilmadi") && okutulan.has(id)) throw new UserError(M.okutmaVar(ad));
      const bakildi = durum === "bos" ? (bolumler.get(id)!.bakildi ?? Date.now()) : undefined;
      bolumler.set(id, { id, durum, ...(bakildi === undefined ? {} : { bakildi }) });
    }
    await bolumleriKaydet(tx, b, { ...sb, bolumler: [...bolumler.values()], varsayilan: bolumler.size > 1 ? null : sb.varsayilan });
    if (ekle.length) await gecmiseYaz(tx, kisi, b.branchId, "Sayıma bölüm eklendi", `${belgeEtiketi(b)}: ${ekle.map((id) => adlar.get(id)).join(", ")}`);
  });
}

/**
 * Okutmasıyla gelen bölümleri sayıma katar (çevrimdışı eklenmiş ya da listeden seçilmiş). Okutmalar yazıldıktan sonra çağrılır: yalnız
 * okutması duran bölüm katılır, geri alınan ya da reddedilen okutma bitmiş sayıma boş bölüm sokmaz. Belge ve yer kilitli olmalı
 */
export async function okutulanlariSayimaKat(tx: Tx, belge: Belge, kim: { id: number | null; name: string }, ids: readonly number[]): Promise<void> {
  const b = bolumlu(belge);
  const disarida = ids.filter((id) => !b.sayimBolumleri.bolumler.some((y) => y.id === id));
  if (toplamaMi(b) || !disarida.length) return;
  const okutulan = await okutulanBolumler(tx, b.id);
  await sayimaBolumKat(tx, b, kim, await secilenleriAl(tx, kim, b.branchId, b.depoId, disarida.filter((id) => okutulan.has(id))));
}

/** Bölümü sayıma katar; belge ve yer kilitli olmalı */
export async function sayimaBolumKat(tx: Tx, belge: Belge, kim: { id: number | null; name: string }, l: readonly { id: number; ad: string }[]): Promise<void> {
  const b = bolumlu(belge);
  if (toplamaMi(b)) return;
  const sb = b.sayimBolumleri;
  const yeni = l.filter((x, i) => !sb.bolumler.some((y) => y.id === x.id) && l.findIndex((y) => y.id === x.id) === i);
  if (!yeni.length || sb.bolumler.length + yeni.length > BOLUM_SAYISI_EN_COK) return;
  await bolumleriKaydet(tx, b, { ...sb, bolumler: [...sb.bolumler, ...yeni.map((x) => ({ id: x.id, durum: "sayiliyor" as const }))], varsayilan: null });
  await gecmiseYaz(tx, kim, b.branchId, "Sayıma bölüm eklendi", `${belgeEtiketi(b)}: ${yeni.map((x) => x.ad).join(", ")}`);
}

/** Baştan sayılacak ürün hiçbir bölümde bulunamadı (`stok.say`) ya da bu yanıt geri alındı */
export async function yenidenYokYaz(kisi: StokKisisi, belgeId: number, urunId: unknown, yok: unknown, db: DB = getDb()): Promise<void> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  await db.transaction(async (tx) => {
    const b = await kilitli(tx, belge);
    if (!okutmayaAcikMi(b.durum)) throw new UserError(magazaHata.tr.belge.kapali);
    const sb = b.sayimBolumleri;
    if (!sb.yeniden.some((x) => x.urunId === urunId)) throw new UserError(M.yenidenDegil);
    await bolumleriKaydet(tx, b, { ...sb, yeniden: sb.yeniden.map((x) => (x.urunId === urunId ? { urunId: x.urunId, an: x.an, ...(yok === true ? { yok } : {}) } : x)) });
    // Bu arada okutulduysa yanıt düşer
    await bolumleriEsitle(tx, b);
  });
}

const urunListesi = z.array(z.number().int().positive()).min(1).max(BELGE_SATIR_EN_COK);

/** Seçilen ürünler belgenin satırlarında; adlarıyla */
async function sayimdakiUrunler(tx: Tx, b: Belge, urunler: unknown): Promise<{ ids: number[]; adlar: string[] }> {
  const p = urunListesi.safeParse(urunler);
  if (!p.success) throw new UserError(M.urunSecin);
  const ids = [...new Set(p.data)];
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const rows = await tx.select({ ad: u.ad }).from(sr).innerJoin(u, eq(u.id, sr.urunId)).where(and(eq(sr.belgeId, b.id), sql`${sr.urunId} = any(${dizi(ids)}::int[])`)).orderBy(asc(u.ad), asc(u.id));
  if (rows.length !== ids.length) throw new UserError(M.urunSecin);
  return { ids, adlar: rows.map((r) => r.ad) };
}

/**
 * Baştan say (`stok.onay`): ürünlerin bu sayımdaki bütün okutmaları geri alınır (belgede kalır, sayılmaz) ve sayım yeniden okutmaya
 * açılır. Sayım, ürün yeniden okutulmadan ya da "hiçbirinde yok" denmeden bitmez
 */
export async function urunleriBastanSay(kisi: StokKisisi, belgeId: number, girdi: { surum?: number | null; urunler?: unknown }, db: DB = getDb()): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    const b = await kilitli(tx, belge);
    const g = gecisDenetle(kisi, "devam", b, girdi?.surum);
    if (b.durum !== "incelemede") throw new UserError(M.incelemede);
    const { ids, adlar } = await sayimdakiUrunler(tx, b, girdi?.urunler);
    const secilen = new Set(ids);
    const an = new Date();
    const sb = b.sayimBolumleri;
    const { cikarilan = [], ...kalan } = sb;
    const cikanlar = cikarilan.filter((id) => !secilen.has(id));
    b.durum = g.hedef;
    b.sayimBolumleri = { ...kalan, yeniden: [...sb.yeniden.filter((x) => !secilen.has(x.urunId)), ...ids.map((urunId) => ({ urunId, an: an.getTime() }))], ...(cikanlar.length ? { cikarilan: cikanlar } : {}) };
    const n = await eskiOkutmalariGeriAl(tx, b, kisi, an);
    await tx.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, b.id));
    const ys = await yeniSurumle(tx, b.branchId);
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: g.hedef, ...ys, sayimBolumleri: b.sayimBolumleri, bitirenId: null, bittiAt: null, kapsamUrunler: null, ...KASA_SONUCU_YOK, updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Ürünler baştan sayılacak", `${belgeEtiketi(b)}: ${ids.length} ürün (${adListesi(adlar)}), ${n} okutma geri alındı; sayım yeniden okutmaya açıldı`);
    return { id: b.id, durum: g.hedef, surum: ys.surum };
  });
}

/** Ürünleri bu sayımdan çıkar ya da geri al (`stok.onay`): çıkarılan ürünün satırı onaya, kasaya ve bölümlere girmez, stoğu değişmez */
export async function urunleriSayimdanCikar(kisi: StokKisisi, belgeId: number, girdi: { surum?: number | null; urunler?: unknown; cikar?: unknown }, db: DB = getDb()): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    const b = await kilitli(tx, belge);
    // Onaylanabilen belgede yapılır, durumu değişmez
    gecisDenetle(kisi, "onayla", b, girdi?.surum);
    const { ids, adlar } = await sayimdakiUrunler(tx, b, girdi?.urunler);
    const cikar = girdi?.cikar === true;
    const sr = s.magazaStokBelgeSatirlari;
    await tx.update(sr).set({ karar: cikar ? "ret" : null }).where(and(eq(sr.belgeId, b.id), sql`${sr.urunId} = any(${dizi(ids)}::int[])`));
    const secilen = new Set(ids);
    const { cikarilan = [], ...kalan } = b.sayimBolumleri;
    const yeni = [...cikarilan.filter((id) => !secilen.has(id)), ...(cikar ? ids : [])].sort((x, y) => x - y);
    const ys = await yeniSurumle(tx, b.branchId);
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ ...ys, sayimBolumleri: { ...kalan, ...(yeni.length ? { cikarilan: yeni } : {}) }, updatedAt: new Date() })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, cikar ? "Ürün sayımdan çıkarıldı" : "Ürün sayıma geri alındı", `${belgeEtiketi(b)}: ${ids.length} ürün (${adListesi(adlar)})`);
    return { id: b.id, durum: b.durum as BelgeDurumu, surum: ys.surum };
  });
}

// ---------------------------------------------------------------- Bölümlere yazım

/**
 * Kasanın uyguladığı bölüm sayımının bölüm defterine satırları (`belgeBolumleriniIsle`; depo kilitli): sayım T'de uygulanmış,
 * T'den sonra uygulanan belgeler ondan sonra gelmiş gibi; kasanın bildirimleri hangi sırada gelirse gelsin bölümler aynı yere varır.
 * Hesaba girmeyen bölümlere dokunulmaz. `yerler`: ürünlerin sayımdan sonra durduğu bölümler
 */
export async function bolumSayimiHareketleri(tx: Tx, belge: Belge, g: { uygulanan: readonly (readonly [number, number])[]; uygulanmayan: readonly (readonly [number, string])[] }): Promise<{ hareketler: BolumHareketi[]; yerler: RafSatiri[] }> {
  const b = bolumlu(belge);
  const giren = hesabaGiren(b.sayimBolumleri);
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await tx.select({ urunId: sr.urunId, fark: sr.fark, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, uygulanmadi: sr.uygulanmadi, hesap: sr.bolumHesabi }).from(sr).where(eq(sr.belgeId, b.id)).orderBy(asc(sr.urunId));
  const uygulanan = new Set(g.uygulanan.map(([id]) => id));
  const uygulanmayan = new Set(g.uygulanmayan.map(([id]) => id));
  const satirlar = rows.flatMap((r) => {
    if (r.sayilmadi || r.kasadaYok || r.karar === "ret" || r.uygulanmadi !== null || r.fark === null || !r.hesap || !uygulanan.has(r.urunId) || uygulanmayan.has(r.urunId)) return [];
    const sonuc = bolumSonucu(r.hesap, r.hesap.cevap);
    // Kasa beklediğini sonradan düzelttiyse fark değişmiştir, deponun sayımla bulunan toplamı aynıdır
    return sonuc.durum === "tamam" && (r.hesap.duzeltilen ?? r.hesap.beklenen)! + r.fark + (r.hesap.once ?? 0) === sonuc.toplam ? [{ urunId: r.urunId, hesap: r.hesap, aranan: arananBolumler(r.hesap, sonuc, giren), toplam: sonuc.toplam }] : [];
  });
  if (!satirlar.length) return { hareketler: [], yerler: [] };
  const bolumler = await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr");
  const bolumIds = bolumler.map((x) => x.id);
  const etkin = new Map(bolumler.filter((x) => !x.arsiv).map((x) => [x.id, x.ad]));
  const hareketler = await urunHareketleri(tx, b, satirlar.map((x) => x.urunId), bolumIds, Math.min(...satirlar.map((x) => x.hesap.an)));
  const simdi = new Map<number, Map<number, number>>();
  for (const x of await bolumStoklari(tx, bolumIds, new Map(satirlar.map((x) => [x.urunId, new Date(x.hesap.an)])))) simdi.set(x.urunId, (simdi.get(x.urunId) ?? new Map<number, number>()).set(x.bolumId, x.simdi));
  const out: BolumHareketi[] = [];
  const yerler: RafSatiri[] = [];
  for (const { urunId, hesap, aranan, toplam } of satirlar) {
    const an = new Date(hesap.an);
    const kayit = simdi.get(urunId) ?? new Map<number, number>();
    const son = new Map(kayit);
    // Sayımdan önce sayılan belge sayılanın içindedir, üstüne bir daha işlemez
    const once = new Set((hesap.yanitlar ?? []).filter(sayimdanOnce).map((x) => x[0]));
    for (const [bolumId, miktar] of bolumUygula(hesap, { aranan, toplam }, (hareketler.get(urunId) ?? []).filter((x) => x.belge === undefined || !once.has(x.belge)), kayit)) {
      out.push({ bolumId, urunId, miktar, an });
      son.set(bolumId, (son.get(bolumId) ?? 0) + miktar);
    }
    const sayilan = new Set(aranan.map(([id]) => id));
    // On bölümden çoksa bu sayımda sayılanlar önce
    yerler.push({ urunId, depoId: b.depoId, an, belgeId: null, raflar: raflariSinirla([...son].flatMap(([id, n]) => (n > 0 && etkin.has(id) ? [{ ad: etkin.get(id)!, an: Number(sayilan.has(id)) }] : []))).raflar });
  }
  return { hareketler: out, yerler };
}

/**
 * Bölüm sayımı kapanınca (uygulandı, iptal edildi, geri çekildi) ürünlerin yeri; `yerler`: uygulananın saydıkları. Sayım sürerken taşınan
 * ürünün sözü yalnız iki bölümle değişmişti (`sayimdaTasimaSozu`): şimdi bölümlerin son halinden yazılır, sonradan elle yazılan kalır.
 * Kilit sırası depo → raf: aynı anda taşıyan ya önce biter ve görülür ya da sayımı kapanmış bulur. Kendi kayıt noktasında: hatası
 * (iç depolar arada kapatıldı) bölümlerin yazımını, iptali ve geri çekmeyi durdurmaz
 */
export async function bolumSayimininYerleri(tx: Tx, kim: { id: number | null; name: string }, b: Belge, yerler: readonly RafSatiri[] = []): Promise<void> {
  if (!bolumSayimiMi(b)) return;
  const { branchId, depoId } = b;
  try {
    await tx.transaction(async (ic) => {
      await yeriKilitle(ic, branchId, depoId);
      await rafKilidi(ic, branchId);
      const bolumler = await depolarinBolumleri(ic, branchId, [depoId], "tr");
      const ids = bolumler.map((x) => x.id);
      const h = s.magazaStokBolumHareketleri;
      const tasinan = (await ic.selectDistinct({ urunId: h.urunId }).from(h).where(and(sql`${h.bolumId} = any(${dizi(ids)}::int[])`, isNotNull(h.islemId), gte(h.an, b.acildiAt)))).map((x) => x.urunId);
      const sozler = await rafSozleri(ic, branchId, depoId, tasinan);
      const onarilan = tasinan.filter((id) => sozler.get(id)?.kaynak === "bolum");
      const simdi = new Date();
      const etkin = new Map(bolumler.filter((x) => !x.arsiv).map((x) => [x.id, x.ad]));
      const dolu = new Map(onarilan.map((id) => [id, [] as { ad: string; an: number }[]]));
      for (const x of await bolumStoklari(ic, ids, new Map(onarilan.map((id) => [id, simdi])))) if (x.simdi > 0 && etkin.has(x.bolumId)) dolu.get(x.urunId)!.push({ ad: etkin.get(x.bolumId)!, an: 0 });
      const yeni = onarilan.map((urunId) => ({ urunId, depoId, raflar: raflariSinirla(dolu.get(urunId)!).raflar, an: new Date(Math.max(simdi.getTime(), sozler.get(urunId)!.an)) }));
      await raflariYaz(ic, kim, branchId, [...yerler.filter((x) => !dolu.has(x.urunId)), ...yeni.filter((x) => !raflarAyni(sozler.get(x.urunId)!.raflar.map((y) => y.ad), x.raflar))], "bolum");
    });
  } catch (e) {
    console.error(`[stok belgesi] bölüm sayımı ${b.id}: ürünlerin yeri yazılamadı:`, gunlukHatasi(e));
  }
}

// ---------------------------------------------------------------- Okutma ekranı

/** Bölüm sayımı değilse sorgusuz null */
export async function sayilanBolumleriOku(db: Exec, belge: Belge): Promise<SayilanBolumler | null> {
  if (!bolumSayimiMi(belge)) return null;
  const b = bolumlu(belge);
  const { bolumler, yeniden } = b.sayimBolumleri;
  const u = s.perakendeUrunler;
  const yenidenIds = yeniden.map((x) => x.urunId);
  const [hepsi, okutulan, canlilar, adlar] = await Promise.all([
    depolarinBolumleri(db, b.branchId, [b.depoId], "tr"),
    okutulanBolumler(db, b.id),
    yenidenIds.length ? canliUrunler(db, b.id, yenidenIds) : new Set<number>(),
    yenidenIds.length ? db.select({ id: u.id, ad: u.ad }).from(u).where(inArray(u.id, yenidenIds)).orderBy(asc(u.ad), asc(u.id)) : [],
  ]);
  const durum = new Map(bolumler.map((x) => [x.id, x.durum]));
  const yok = new Set(yeniden.filter((x) => x.yok).map((x) => x.urunId));
  return {
    bolumler: hepsi.flatMap((x) => (durum.has(x.id) ? [{ id: x.id, ad: x.ad, durum: durum.get(x.id)!, okutuldu: okutulan.has(x.id) }] : [])),
    eklenebilir: hepsi.flatMap((x) => (x.arsiv || durum.has(x.id) ? [] : [{ id: x.id, ad: x.ad }])),
    yeniden: adlar.map((x) => ({ urunId: x.id, ad: x.ad, tamam: yok.has(x.id) || canlilar.has(x.id), yok: yok.has(x.id) })),
  };
}

type BolumleriOlan = Pick<Belge, "id" | "sayimBolumleri">;

/** Belge → sayılan bölümler, ada göre. Bölüm sayımı yoksa sorgu yok */
async function sayimBolumleriOf(db: Exec, belgeler: readonly BolumleriOlan[]): Promise<Map<number, { id: number; ad: string; durum: SayimBolumDurumu }[]>> {
  const l = belgeler.flatMap((b) => (b.sayimBolumleri ? [{ id: b.id, bolumler: b.sayimBolumleri.bolumler }] : []));
  const ids = [...new Set(l.flatMap((b) => b.bolumler.map((x) => x.id)))];
  if (!ids.length) return new Map();
  const t = s.magazaDepoBolumleri;
  const adlar = new Map((await db.select({ id: t.id, ad: t.ad }).from(t).where(inArray(t.id, ids))).map((r) => [r.id, r.ad]));
  return new Map(l.map((b) => [b.id, b.bolumler.flatMap((x) => (adlar.has(x.id) ? [{ id: x.id, ad: adlar.get(x.id)!, durum: x.durum }] : [])).sort((x, y) => x.ad.localeCompare(y.ad, "tr", { numeric: true }))]));
}

/** Belge listelerinin ve başlığının bölüm adları: belge → sayılan bölümler. Bölüm sayımı yoksa sorgu yok */
export async function sayimBolumAdlari(db: Exec, belgeler: readonly BolumleriOlan[]): Promise<Map<number, string[]>> {
  return new Map([...(await sayimBolumleriOf(db, belgeler))].map(([id, l]) => [id, l.map((x) => x.ad)]));
}

/**
 * Bölümlerde sayılan adet, belge başına. Yalnız yetkilinin yanıtına konur, kapısı çağırandadır (kör sayım). Adet okutmaların
 * netidir; önceki sayımların toplamasında okutma yoktur, satırların hesabından gelir. Katalogda olmayan barkod ve sayımdan çıkarılan
 * ürün girmez: stoğa yazılmazlar
 */
export async function sayimBolumAdetleri(db: Exec, belgeler: readonly BolumleriOlan[]): Promise<Map<number, (BolumAdedi & { id: number })[]>> {
  const bolumler = await sayimBolumleriOf(db, belgeler);
  if (!bolumler.size) return new Map();
  const toplama = new Set(belgeler.flatMap((b) => (b.sayimBolumleri?.toplanan ? [b.id] : [])));
  const rows = (await db.execute(sql`
    select belge, bolum, sum(n)::bigint adet from (
      select o.belge_id belge, o.bolum_id bolum, sum(o.adet) n from magaza_stok_okutmalari o join magaza_stok_belgeleri b on b.id = o.belge_id
      where o.belge_id = any(${dizi([...bolumler.keys()].filter((id) => !toplama.has(id)))}::int[]) and o.bolum_id is not null and o.urun_id is not null
        and not coalesce(b.sayim_bolumleri->'cikarilan' @> to_jsonb(o.urun_id), false)
      group by o.belge_id, o.bolum_id, o.urun_id
      union all
      select r.belge_id, (x->>'id')::int, (x->>'sayilan')::numeric from magaza_stok_belge_satirlari r, jsonb_array_elements(r.bolum_hesabi->'bolumler') x
      where r.belge_id = any(${dizi([...toplama])}::int[]) and r.karar is distinct from 'ret'
    ) t where n > 0 group by 1, 2`)) as unknown as { belge: number; bolum: number; adet: string | number }[];
  const adetler = new Map(rows.map((r) => [`${r.belge}:${r.bolum}`, Number(r.adet)]));
  return new Map([...bolumler].map(([belge, l]) => [belge, l.map(({ id, ad, durum }) => ({ id, ad, adet: durum === "sayilmadi" ? null : (adetler.get(`${belge}:${id}`) ?? 0) }))]));
}
