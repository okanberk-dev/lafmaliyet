import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import { bolumNumarasi, numaraliBolum, taninanNumaralar, type NumaraliBolum } from "@/lib/perakende/bolum-numarasi";
import { bolumSonucu, hesabaGiren, type BolumHesabi, type SayimBolumleri, type ToplamaCevaplari, type ToplamaOnayi } from "@/lib/perakende/bolum-sayimi";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_ARSIVDE } from "@/lib/perakende/ic-depo";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { personelSubesiKapali } from "@/lib/perakende/magaza-yetkileri";
import {
  adlariCoz,
  arsivdenCikar,
  ayniYerler,
  ayniYerleriBirlestir,
  azOlani,
  bastaIsaretli,
  belgeSatiri,
  cevaplarinGirdisi,
  malPenceresi,
  onizlemeRakamlari,
  onizlemeSayilari,
  sayimSecilir,
  secilmeyenTutar,
  sigdir,
  sorulanlariKat,
  supheGrubu,
  toplamaDegistirir,
  toplamaOzu,
  toplamaSemasi,
  urunuTopla,
  varsayilanAdlar,
  yeniSorulanlar,
  type AdaySayim,
  type AdHatasi,
  type AyniYer,
  type OnizlemeSayilari,
  type SayimSecimi,
  type SupheGrubu,
  type SupheNedeni,
  type ToplamaBolumu,
  type ToplamaGirdisi,
  type ToplamaMali,
  type ToplamaSatiri,
  type ToplamaSayimi,
  type ToplananUrun,
  type ToplanmamaNedeni,
} from "@/lib/perakende/sayim-topla";
import { sayimdanOnce, type BelgeYaniti } from "@/lib/perakende/sayim-belgeleri";
import { adetleSayilir, KISI_ADI_EN_COK, okutmaBarkodu, type AcikSayimDurumu } from "@/lib/perakende/stok-belgesi";
import { DEPO_KASA_ESKI, depoSeviyede, gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { yerToplami, type ArsivOlayi } from "@/lib/perakende/yer-toplami";
import { can, isRetiredRole, managerWithoutBranch } from "@/lib/roles";
import { kapsamliHesapMi, kapsamliYoneticiSubesiz, oturumKapsami } from "@/lib/yonetici-kapsami";
import { kapsamSatirlari } from "@/server/auth/dal";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumSayimiMi, bolumSayimininYerleri, ortakKodlular, subeninOrtakKodlulari, toplamaMi } from "./bolum-sayimi";
import { denemeUyarisiOku } from "./deneme-uyarisi";
import { bolumBakiyeleri, bolumBulYaDaEkle, depolarinBolumleri, depoMiktarlari, geriGelenleriArsivle, secilenleriAl } from "./depo-bolumu";
import { magazayiGorur } from "./kisi";
import {
  acikSayimKosulu,
  barkodlariEsle,
  belgeEtiketi,
  bildirimSirasi,
  gecmiseYaz,
  KASA,
  kasaStokDestegi,
  kisiKapisi,
  onaylandiYaz,
  siradakiAn,
  subeKapisi,
  tekilIhlali,
  yeniSurumle,
  type Belge,
  type Exec,
  type StokKisisi,
  type Tx,
} from "./stok-belgesi";
import { kasayaSigmaz } from "./stok-kasa-cikti";
import { yerde, yeriKilitle, yerSubesiniKilitle, yerYazimKapisi, type Yer } from "./yer";
import { arsivOlaylari, belgeYanitlariOf, canli, dizi, etkiler, kasaBekledi, ms, onceToplami } from "./yer-toplami";

/*
 * Önceki sayımların toplanması (docs/MAGAZA-STOK.md › Önceki sayımları toplama; kurallar src/lib/perakende/sayim-topla.ts). Eski
 * sayımlar yalnız okunur. Yazılan tek şey yeni bir bölüm sayımı belgesidir: satırları eski sayımların bölümleridir, okutması yoktur
 * ve doğrudan kasaya gider. Kasa T'de ne beklediğini söyler, toplayanın önizlemedeki onayı onun adına geçer (`toplamayiOnayla`),
 * kasa farkı her sayımdaki gibi denetleyip uygular. Fark bugünkü stoktan bağımsızdır: arada satılan mal kasada kalır
 */

const T = magazaHata.tr.belge.toplama;
const t = s.magazaStokBelgeleri;
const sr = s.magazaStokBelgeSatirlari;

// ---------------------------------------------------------------- Yerin sayımları

interface SayimKaydi extends AdaySayim {
  surum: number;
  acilis: boolean;
  kategoriler: string[] | null;
  kapsamUrunler: number[] | null;
  sifirla: boolean;
  uygulandi: number | null;
  onay: number | null;
  /** Kasanın farkı yanıtladığı an */
  yanitAn: number;
  bas: number;
  bitti: number;
  urun: number;
  adet: number;
  sb: SayimBolumleri | null;
}

const sayiya = (x: unknown): number | null => (x === null || x === undefined ? null : Number(x));

/** Yerin bütün sayımları, belge sırasıyla */
async function sayimlariOku(db: Exec, subeId: string, yer: Yer): Promise<SayimKaydi[]> {
  const rows = (await db.execute(sql`
    select x.id, x.durum, x.kapsam, x.egitim, x.surum, x.acilis, x.kapsam_kategoriler kategoriler, x.kapsam_urunler, x.sayilmayanlar, x.sayim_bolumleri sb,
      ${ms(sql`x.sonuc_at`)} sonuc, ${ms(sql`x.onaylandi_at`)} onay, ${ms(sql`x.uygulandi_at`)} uygulandi, ${ms(sql`x.acildi_at`)} acildi, ${ms(sql`coalesce(x.iptal_at, x.geri_cekildi_at)`)} kapandi,
      ${ms(sql`coalesce(x.bitti_at, x.onaylandi_at, x.uygulandi_at, x.acildi_at)`)} bitti, ${ms(sql`r.bas`)} bas, r.urun::int urun, r.adet::int adet,
      x.sayim_bolumleri is null and exists (select 1 from magaza_stok_okutmalari o where o.belge_id = x.id and o.bolum_id is not null and ${canli}) bolumlu, x.silindi_at is not null silindi
    from magaza_stok_belgeleri x left join lateral (
      select min(ilk_okutma) bas, count(*) filter (where sayilan > 0) urun, coalesce(sum(sayilan), 0) adet from magaza_stok_belge_satirlari where belge_id = x.id and not sayilmadi
    ) r on true
    where x.branch_id = ${subeId} and x.tur = 'sayim' and ${yerde(sql`x.depo_id`, yer)} order by x.id`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => {
    const durum = r.durum as string;
    const sb = r.sb as SayimBolumleri | null;
    const sonuc = sayiya(r.sonuc);
    const uygulandi = durum === "uygulandi" ? sayiya(r.uygulandi) : null;
    return {
      id: r.id as number,
      durum,
      kapsam: r.kapsam as string | null,
      egitim: r.egitim as boolean | null,
      yanit: sonuc !== null || durum === "uygulandi",
      bolumSayimi: sb !== null,
      toplama: !!sb?.toplanan,
      bolumlu: r.bolumlu as boolean,
      silindi: r.silindi as boolean,
      surum: r.surum as number,
      acilis: r.acilis as boolean,
      kategoriler: r.kategoriler as string[] | null,
      kapsamUrunler: r.kapsam_urunler as number[] | null,
      sifirla: r.sayilmayanlar === "sifirla",
      uygulandi,
      onay: sayiya(r.onay) ?? sayiya(r.kapandi),
      yanitAn: sonuc ?? sayiya(r.onay) ?? uygulandi ?? Number(r.bitti),
      bas: sayiya(r.bas) ?? Number(r.acildi),
      bitti: Number(r.bitti),
      urun: r.urun as number,
      adet: r.adet as number,
      sb,
    };
  });
}

/** Kasada gerçekten uygulanmış sayım */
const gercek = (x: SayimKaydi) => x.durum === "uygulandi" && x.egitim === false;

/** Toplanabilecek en az iki sayımı olan yerler (Mağaza ve depolar): sayım listesinin düğmesi. Kapı ve özellik çağıranın */
export async function toplanabilirYerler(db: Exec, subeId: string): Promise<Yer[]> {
  // Ucuz eleme: okutması bölümlü sayım seçilmez, tek tek yerin listesinde görünür
  const rows = (await db.execute(sql`
    select x.depo_id yer from magaza_stok_belgeleri x
    where x.branch_id = ${subeId} and x.tur = 'sayim' and x.silindi_at is null and x.sayim_bolumleri is null and x.egitim is not true and x.durum in ('uygulandi', 'iptal', 'geri_cekildi') and (x.sonuc_at is not null or x.durum = 'uygulandi')
      and not exists (select 1 from magaza_stok_okutmalari o where o.belge_id = x.id and o.bolum_id is not null and ${canli})
    group by 1 having count(*) > 1 order by 1 nulls first`)) as unknown as { yer: number | null }[];
  return rows.map((r) => r.yer);
}

// ---------------------------------------------------------------- Sonradan tanınan barkodlar

/** Sayımda ürünsüz kalmış kod, bugünkü kataloğa göre: `urunId` null ise hâlâ bekliyor */
interface BekleyenKod {
  belge: number;
  barkod: string;
  adet: number;
  /** İlk okutma */
  an: number;
  urunId: number | null;
  /** Ürünün birimi ve kataloğa eklendiği an (ms) */
  birim?: string;
  eklendi?: number;
}

/**
 * Seçilebilir sayımların ürünsüz okutmaları. Kapanmış belgeye ürün sonradan bağlanmaz (stoğu yazılmıştır), okutması olduğu gibi durur;
 * ürünü kataloğa eklendiyse adedi yalnız toplamaya girer. Eşleme okutmanınkidir
 */
async function bekleyenKodlar(db: Exec, subeId: string, belgeler: readonly number[]): Promise<BekleyenKod[]> {
  if (!belgeler.length) return [];
  const rows = (await db.execute(sql`
    select o.belge_id belge, coalesce(o.barkod_norm, o.barkod) barkod, sum(o.adet)::float8 adet, ${ms(sql`min(o.zaman) filter (where ${canli})`)} an
    from magaza_stok_okutmalari o where o.belge_id = any(${dizi(belgeler)}::int[]) and o.urun_id is null group by 1, 2 having sum(o.adet) > 0 order by 1, 2`)) as unknown as { belge: number; barkod: string | null; adet: number; an: number }[];
  const l = rows.filter((x) => x.barkod !== null && x.an !== null);
  const urunler = l.length ? await barkodlariEsle(db, subeId, l.map((x) => x.barkod!)) : null;
  return l.map((x) => {
    const u = urunler!.get(x.barkod!);
    return { belge: x.belge, barkod: x.barkod!, adet: Number(x.adet), an: Number(x.an), urunId: u?.id ?? null, ...(u ? { birim: u.satisBirimi, eklendi: u.createdAt.getTime() } : {}) };
  });
}

/** Kasa sayılmayan ürünün beklenenini bildirir; kategorinin dışındakini söylemez: bilinmez. Sayımdan sonra eklenen ürünün stoğu yoktu */
const kasaBilir = (c: Pick<SayimKaydi, "kapsam" | "kapsamUrunler" | "bitti">, urunId: number, eklendi: number) => c.kapsam === "tam" || !!c.kapsamUrunler?.includes(urunId) || eklendi > c.bitti;

/** Yerin eski sayımları, önceki toplaması, hazır adları ve başta işaretliler: seçim ekranı ve ayrılan numaralar aynı kuraldan */
function baslangicOf(hepsi: readonly SayimKaydi[], bolumler: readonly NumaraliBolum[], ad: (n: number) => string) {
  const onceki = hepsi.findLast((x) => x.toplama) ?? null;
  const adOf = new Map(bolumler.map((x) => [x.id, x.ad]));
  const once = new Map((onceki?.sb?.toplanan ?? []).flatMap((x): [number, string][] => (adOf.has(x.bolum) ? [[x.belge, adOf.get(x.bolum)!]] : [])));
  const secimler = new Map(hepsi.map((x) => [x.id, sayimSecilir(x)]));
  const secilir = (x: SayimKaydi) => secimler.get(x.id)!.secilir;
  const adlar = varsayilanAdlar(hepsi.filter(secilir).map((x) => x.id), { once, dolu: [...bolumler.map((x) => x.ad), ...taninanNumaralar(bolumler).map(ad)], ad });
  return { onceki, once, secimler, adlar, isaretli: (x: SayimKaydi) => (onceki ? once.has(x.id) && secilir(x) : bastaIsaretli(x, x.bas, Date.now())) };
}

/**
 * Toplanmamış eski sayımların toplanınca alacağı bölüm numaraları, yer başına: yeni sayımda aynı ad seçilseydi eski sayımın adedi
 * toplanmak yerine değişirdi. Yalnız toplama ekranında başta işaretli gelenler; en az iki sayım yoksa toplama da yoktur
 */
export async function ayrilanNumaralar(db: Exec, subeId: string, yerler: readonly Yer[]): Promise<Map<Yer, number[]>> {
  const out = new Map<Yer, number[]>();
  for (const yer of (await toplanabilirYerler(db, subeId)).filter((x) => yerler.includes(x))) {
    const [hepsi, bolumler] = await Promise.all([sayimlariOku(db, subeId, yer), depolarinBolumleri(db, subeId, [yer])]);
    const { once, adlar, isaretli } = baslangicOf(hepsi, bolumler, (n) => numaraliBolum("tr", n));
    out.set(yer, hepsi.flatMap((x) => (isaretli(x) && !once.has(x.id) ? (bolumNumarasi(adlar.get(x.id) ?? "") ?? []) : [])).sort((a, b) => a - b));
  }
  return out;
}

// ---------------------------------------------------------------- Plan

interface Katalog {
  id: number;
  ad: string;
  barkod: string | null;
  sku: string | null;
  birim: string;
  nitelikler: unknown;
  eklendi: Date;
}

export interface FisSorusu {
  belge: number;
  /** ISO */
  an: string;
  urun: number;
  adet: number;
  /** Düzeltme fişi sayımda eksik kalanın yerine girilmiş olabilir; öbürü, sayılıp stoğa hiç girmemiş malın kendisi */
  tur: "duzeltme" | "mal_kabul" | "transfer";
  /** Mal başka yere girildiyse o yerin adı (Mağaza null): sayılan mal burada, girişi orada olabilir */
  yer?: string | null;
  /** Sorulan ürünler; geleninden az sayılan önce: malının bir kısmı sayılmayan rafa konmuş olabilir */
  urunler: FisUrunu[];
}
export interface FisUrunu {
  urunId: number;
  ad: string;
  nitelik: string;
  barkod: string | null;
  /** Belgeyle gelen */
  adet: number;
  /** Sorunun baktığı sayımlarda bulunan, aynı yerin yalnız yenisi */
  sayilan: number;
  sayimlar: number[];
}

/** `asil`: belgenin tamamlandığı an; `an`, sayımın onayında "önce" dendiyse o sayımınkidir. `okundu`: çıkan malın belgeye ilk okutulduğu an */
type YerMali = ToplamaMali & { asil: number; tur: FisSorusu["tur"]; okundu?: number; /** Başka yere giren mal ve karşılığı: yalnız "sayılanın içinde" denince hesaba girer */ baska?: string | null };

interface Plan {
  secilen: [belge: number, bolum: number][];
  cevaplar: ToplamaCevaplari;
  /** Toplanan ürünler; stoğu değişmeyenler de */
  urunler: ToplananUrun[];
  toplanmayan: { urunId: number; neden: ToplanmamaNedeni; belge?: number }[];
  sorular: { ayni: AyniYer[]; fisler: FisSorusu[]; secilmeyen: { belge: number; urun: number; /** Asıl yönetici sildi: listede yok, stoktaki etkisi sorulur */ silindi?: true }[] };
  yanitsiz: number;
  surumler: [belge: number, surum: number][];
  sayimlar: Map<number, SayimKaydi>;
  mallar: Map<number, YerMali[]>;
  /** Seçilen sayımlarda sayılıp stoğa hiç girmemiş ürünler: iptal edilen sayımınkiler ve sayılırken ürünü olmayan barkodlarınkiler */
  girmemis: ReadonlyMap<number, ReadonlyMap<number, unknown>>;
  /** Belge stoğa girince bu ürün için sorulur mu; `belgede`: belgenin ürünleri */
  sorulacak: (urunId: number, m: Pick<YerMali, "belge" | "asil" | "n">, belgede: readonly number[]) => boolean;
  /** Ürünün, sayılanın içinde olduğu söylenen belgeleri */
  yerineOf: (urunId: number) => ReadonlySet<number>;
  /** Belge ürünün rakamını değiştirebilir ve ancak uygulanınca hesaba katılır ya da sorulur; `n`: işaretli adet */
  uygulanmali: (urunId: number, m: Pick<YerMali, "belge" | "asil" | "n">, belgede: readonly number[]) => boolean;
  kayitli: Map<number, Map<number, number>>;
  katalog: Map<number, Katalog>;
  /** Seçilen sayımların ürünsüz okutmaları, sonradan tanınanlar dahil */
  kodlar: BekleyenKod[];
}

const BOS: ReadonlyMap<number, number> = new Map();

/** Sayımın onayındaki yanıt: ürünün malı, sayılmadan önce mi yer değiştirmişti; yanıtlanmadıysa undefined */
type OnayYaniti = (sayim: number, urunId: number, m: Pick<YerMali, "belge" | "n">) => boolean | undefined;

/**
 * Sayımların onayında yanıtlanan belgeler. Gelen malın yanıtı yalnız sorulan ürünündür: onayın sorusu, o sayımda kasanın bilmediği, kodu
 * sonradan tanınan ya da bulunmayan ürünü göstermez, onaylayan ona yanıt vermemiştir. Çıkan malda yanıt belgenin tamamınadır; bölüm
 * sayımı ise bulunmayan ürünün çıkışını sorulmadan önce sayar: o yalnız kendi satırınındır, onaylayanın "sonra"sını örtmez
 */
async function onayYanitlari(db: Exec, sayimlar: readonly number[]): Promise<{ yanitli: number[]; yanitliBelgeler: ReadonlySet<number>; genelYanit: (sayim: number, belge: number) => boolean | undefined; kendiYaniti: OnayYaniti; onayYaniti: OnayYaniti }> {
  const rows = (await db.execute(sql`
    select r.belge_id b, r.urun_id u, y from magaza_stok_belge_satirlari r cross join lateral jsonb_array_elements(${belgeYanitlariOf()}) y
    where r.belge_id = any(${dizi(sayimlar)}::int[])`)) as unknown as { b: number; u: number; y: BelgeYaniti }[];
  const hepsi = new Map<number, Map<number, Map<number, boolean>>>();
  for (const x of rows) {
    const l = hepsi.get(x.b) ?? new Map<number, Map<number, boolean>>();
    hepsi.set(x.b, l.set(x.y[0], (l.get(x.y[0]) ?? new Map<number, boolean>()).set(x.u, sayimdanOnce(x.y))));
  }
  const genelYanit = (sayim: number, belge: number) => {
    const urunler = hepsi.get(sayim)?.get(belge);
    return urunler && [...urunler.values()].every(Boolean);
  };
  const kendiYaniti: OnayYaniti = (sayim, urunId, m) => hepsi.get(sayim)?.get(m.belge)?.get(urunId);
  return {
    yanitli: [...hepsi.keys()],
    yanitliBelgeler: new Set([...hepsi.values()].flatMap((l) => [...l.keys()])),
    genelYanit,
    kendiYaniti,
    onayYaniti: (sayim, urunId, m) => kendiYaniti(sayim, urunId, m) ?? (m.n < 0 ? genelYanit(sayim, m.belge) : undefined),
  };
}

/**
 * Seçilen sayımların toplaması, kilitsiz de kurulur (önizleme). `bolumler`: sayım → bölüm (yeni bölüm eksi sırasıyla). `an`: mal
 * belgeleri, bölümlerin kaydı ve arşivleri bu andaki haliyledir; toplama kasayı beklerken gelen mal rakamı değiştirmez. `haric`:
 * onaylanan toplamanın kendisi. Onayda yeni soru çıkmaz: sorulmamış sayım ya da fiş yalnız kendi ürünlerini dışarıda bırakır
 */
async function planKur(
  db: Exec,
  subeId: string,
  yer: Yer,
  bolumler: ReadonlyMap<number, number>,
  yanit: Pick<ToplamaGirdisi, "ayni" | "fisler" | "secilmeyen">,
  o: { an: number; haric?: number },
): Promise<Plan> {
  const hepsi = (await sayimlariOku(db, subeId, yer)).filter((x) => x.id !== o.haric);
  const sayimlar = new Map(hepsi.map((x) => [x.id, x]));
  for (const id of bolumler.keys()) {
    const x = sayimlar.get(id);
    if (!x || !sayimSecilir(x).secilir) throw new UserError(T.secilmez(id));
  }
  const ilgili = hepsi.filter((x) => bolumler.has(x.id) || gercek(x));
  const ilk = Math.min(...bolumler.keys());
  const toplamalar = ilgili.filter((x) => x.toplama).map((x) => x.id);
  const hesapli = ilgili.filter((x) => x.bolumSayimi && !x.toplama).map((x) => x.id);
  const kodlar = await bekleyenKodlar(db, subeId, [...bolumler.keys()]);
  const taninan = kodlar.filter((x) => x.urunId !== null).sort((x, y) => x.an - y.an);

  const satirlar = (await db.execute(sql`
    select r.belge_id b, r.urun_id u, r.sayilan, ${ms(sql`r.ilk_okutma`)} ilk, ${ms(sql`r.son_okutma`)} son, r.sayilmadi, r.kasada_yok, r.karar = 'ret' ret, r.uygulanmadi,
      case when r.bolum_hesabi->'belgeler' is null then ${kasaBekledi()} + ${onceToplami()} else r.beklenen end beklenen, r.fark, r.hareket_gordu hareket, ${belgeYanitlariOf()} belgeler,
      case when r.belge_id = any(${dizi(hesapli)}::int[]) then r.bolum_hesabi end hesap
    from magaza_stok_belge_satirlari r
    where r.belge_id = any(${dizi(ilgili.map((x) => x.id))}::int[]) and r.urun_id in (
      select urun_id from magaza_stok_belge_satirlari where (belge_id = any(${dizi([...bolumler.keys()])}::int[]) and not sayilmadi) or belge_id = any(${dizi(toplamalar)}::int[])
      union select unnest(${dizi(taninan.map((x) => x.urunId!))}::int[]))
    order by r.urun_id`)) as unknown as { b: number; u: number; sayilan: number; ilk: number | null; son: number | null; sayilmadi: boolean; kasada_yok: boolean; ret: boolean | null; uygulanmadi: string | null; beklenen: number | null; fark: number | null; hareket: boolean | null; belgeler: BelgeYaniti[] | null; hesap: BolumHesabi | null; once?: number[] }[];
  const urunler = [...new Set([...satirlar.map((x) => x.u), ...taninan.map((x) => x.urunId!)])];
  const bolumluler = ilgili.filter((x) => x.bolumlu).map((x) => x.id);
  const u = s.perakendeUrunler;
  // Aynı işlemin sorguları art arda gider: önizlemede de tek bağlantı yeter
  const adliRows = bolumluler.length
    ? ((await db.execute(sql`
        select o.belge_id b, o.urun_id u, o.bolum_id id, sum(o.adet)::int n from magaza_stok_okutmalari o
        where o.belge_id = any(${dizi(bolumluler)}::int[]) and o.urun_id = any(${dizi(urunler)}::int[]) and o.bolum_id is not null and ${canli} group by 1, 2, 3 having sum(o.adet) > 0`)) as unknown as { b: number; u: number; id: number; n: number }[])
    : [];
  const malRows = urunler.length
    ? ((await db.execute(sql`
        select e.urun_id u, e.belge, e.n::int n, ${ms(sql`e.an`)} an, ${ms(sql`e.uygulandi`)} uygulandi, ${ms(sql`coalesce(x.onaylandi_at, x.uygulandi_at)`)} asil, x.tur, e.n > 0 and x.kaynak_tur is not distinct from 'duzeltme' duzeltme,
          case when e.n < 0 then (select ${ms(sql`r.ilk_okutma`)} from magaza_stok_belge_satirlari r where r.belge_id = e.belge and r.urun_id = e.urun_id) end okundu
        from (${etkiler({ id: o.haric ?? 0, branchId: subeId, depoId: yer }, urunler)}) e join magaza_stok_belgeleri x on x.id = e.belge
        where e.tur <> 'sayim' and e.an <= ${new Date(o.an).toISOString()}::timestamptz order by e.an, e.belge`)) as unknown as { u: number; belge: number; n: number; an: number; uygulandi: number; asil: number; tur: string; duzeltme: boolean; okundu: number | null }[])
    : [];
  // Başka yere yapılan mal kabuller: burada sayılan mal doğrudan oraya girilmiş olabilir
  const baskaRows = urunler.length
    ? ((await db.execute(sql`
        select r.urun_id u, x.id belge, r.sayilan::int n, ${ms(sql`coalesce(x.onaylandi_at, x.uygulandi_at)`)} an, ${ms(sql`x.uygulandi_at`)} uygulandi, x.kaynak_tur is not distinct from 'duzeltme' duzeltme, d.ad
        from magaza_stok_belgeleri x join magaza_stok_belge_satirlari r on r.belge_id = x.id left join magaza_depolari d on d.id = x.depo_id
        where x.branch_id = ${subeId} and x.tur = 'mal_kabul' and x.durum = 'uygulandi' and x.egitim is false and not ${yerde(sql`x.depo_id`, yer)}
          and r.urun_id = any(${dizi(urunler)}::int[]) and r.uygulanmadi is null and r.sayilan > 0 and coalesce(x.onaylandi_at, x.uygulandi_at) <= ${new Date(o.an).toISOString()}::timestamptz
        order by 4, 2`)) as unknown as { u: number; belge: number; n: number; an: number; uygulandi: number; duzeltme: boolean; ad: string | null }[])
    : [];
  const katalogRows = await db.select({ id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, birim: u.satisBirimi, nitelikler: u.nitelikler, eklendi: u.createdAt }).from(u).where(eq(u.branchId, subeId));
  const an = new Date(o.an);
  const kayitli = (await bolumBakiyeleri(db, subeId, { depoIds: [yer], an })).get(yer) ?? new Map<number, Map<number, number>>();
  const db_ = s.magazaDepoBolumleri;
  const yerin = await db.select({ id: db_.id, arsiv: db_.arsivlendiAt }).from(db_).where(and(eq(db_.branchId, subeId), yerde(db_.depoId, yer)));
  const arsivler = yer === null ? await arsivOlaylari(db, yerin.map((x) => x.id), an) : new Map<number, ArsivOlayi[]>();

  const katalog = new Map(katalogRows.map((x) => [x.id, x]));
  const ortak = ortakKodlular(katalogRows);
  const mallar = new Map<number, YerMali[]>();
  for (const x of malRows) {
    const l = mallar.get(x.u);
    const m: YerMali = { belge: x.belge, an: Number(x.an), asil: Number(x.asil), uygulandi: Number(x.uygulandi), n: x.n, duzeltme: x.duzeltme, tur: x.duzeltme ? "duzeltme" : x.tur === "transfer" ? "transfer" : "mal_kabul", ...(x.okundu === null ? {} : { okundu: Number(x.okundu) }) };
    if (l) l.push(m);
    else mallar.set(x.u, [m]);
  }
  const { yanitli, yanitliBelgeler, genelYanit, kendiYaniti, onayYaniti } = await onayYanitlari(db, ilgili.map((x) => x.id));
  // Yanıtlanan belge sonra geri çekildiyse, kasa satırını yazmadıysa ya da henüz uygulamadıysa yanıtı geçmez: beklenen kasanınkidir
  for (const x of satirlar) {
    if (!x.belgeler) continue;
    const gecerli = (y: BelgeYaniti) => !!mallar.get(x.u)?.some((m) => m.belge === y[0] && m.n === y[1]);
    if (x.beklenen !== null) x.beklenen -= x.belgeler.reduce((n, y) => (sayimdanOnce(y) && !gecerli(y) ? n + y[1] : n), 0);
    x.belgeler = x.belgeler.filter(gecerli);
  }
  // Sonradan tanınan kodun adedi ürünün o sayımdaki satırına eklenir. Kasa, tanımadığı kodun okutulduğu anı bilmiyordu: o ara satış
  // olduysa söyleyemez, rakam kuşkuludur. Sayımdan sonra eklenen ürün satılmış olamaz
  const anahtar = (belge: number, urunId: number) => `${belge}:${urunId}`;
  const satirBul = new Map(satirlar.map((x) => [anahtar(x.b, x.u), x]));
  const satirEkle = (x: Pick<(typeof satirlar)[number], "b" | "u" | "sayilan" | "ilk" | "son" | "sayilmadi" | "beklenen" | "fark" | "hareket">) => {
    const r: (typeof satirlar)[number] = { kasada_yok: false, ret: null, uygulanmadi: null, belgeler: null, hesap: null, ...x };
    satirlar.push(r);
    satirBul.set(anahtar(x.b, x.u), r);
    return r;
  };
  /** Ürün → sonradan tanınan kodunun okutulduğu sayımlar ve ilk okutması */
  const gecKod = new Map<number, Map<number, number>>();
  for (const x of taninan) {
    const urunId = x.urunId!;
    const c = sayimlar.get(x.belge)!;
    const okunan = gecKod.get(urunId) ?? new Map<number, number>();
    gecKod.set(urunId, okunan.set(x.belge, okunan.get(x.belge) ?? x.an));
    const r = satirBul.get(anahtar(x.belge, urunId));
    if (r && !r.sayilmadi) {
      r.sayilan += x.adet;
      if (x.eklendi! <= c.bitti && (x.an < Number(r.ilk) || x.an > Number(r.son))) r.hareket = true;
      continue;
    }
    // Kasa okutulmayanı bitişte bekledi; satırı yoksa beklediği 0'dı
    const bilinir = !!r || kasaBilir(c, urunId, x.eklendi!);
    const beklenen = r?.beklenen ?? 0;
    const sonraki = (mallar.get(urunId) ?? []).reduce((n, m) => (m.asil > x.an && m.asil <= c.bitti ? n + m.n : n), 0);
    const yeni = { sayilan: x.adet, ilk: x.an, son: x.an, sayilmadi: false, beklenen: beklenen - sonraki, fark: bilinir ? (r && c.sifirla ? (r.fark ?? 0 - beklenen) : 0) : null, hareket: x.eklendi! <= c.bitti };
    if (r) Object.assign(r, yeni);
    else satirEkle({ b: x.belge, u: urunId, ...yeni });
  }
  // Onaylayan, geç tamamlanan belgenin malı sayılırken çoktan çıkmış ya da gelmiş dedi: belge o sayımdan öncedir, ikinci kez işlemez.
  // Uygulanan sayımınkini `etkiler` bilir; stoğa girmeden kapanan sayımın yanıtı da geçer. Çıkan belgenin sorulmayan ürünü de (sayımda
  // bulunmayan, kodu sonradan tanınan) aynı yanıtı alır: kasanın beklediğine belge de katılır, toplam değişmez
  const yokIcinde = new Map<number, Set<number>>();
  /** Ürün → belgenin yanıtını, onayda gösterilmeden alan çıkışları ve sayıldığı sayımlar */
  const gosterilmeyen = new Map<number, [m: YerMali, belge: number][]>();
  for (const b of yanitli) {
    const c = sayimlar.get(b)!;
    for (const [urunId, x] of mallar) {
      for (const m of x) {
        const r = satirBul.get(anahtar(b, urunId));
        // Bulunmayan ürünün stoğu o sayımda eksideydi: belgesi girilmemiş mal gelip satılmıştı, onayda gösterilmese de "Evet" onundur
        const tukenmis = !!r?.sayilmadi && (r.beklenen ?? 0) < 0 && genelYanit(b, m.belge);
        if (!onayYaniti(b, urunId, m) && !tukenmis) continue;
        const an = r && !r.sayilmadi && r.ilk !== null ? Number(r.ilk) : c.bitti;
        if (m.n < 0 && m.asil > an && r && !r.sayilmadi && kendiYaniti(b, urunId, m) === undefined) gosterilmeyen.set(urunId, [...(gosterilmeyen.get(urunId) ?? []), [m, b]]);
        if (!r?.belgeler?.some((y) => y[0] === m.belge)) {
          // Bölüm sayımı, bulunmayan ürünün belgesini kendisi yazar: yazmadıysa mal sayımdan sonra yer değiştirmiştir
          if (m.asil <= an || c.bolumSayimi) continue;
          if (r) {
            if (r.beklenen === null) {
              // Kasa satırı hiç yazmadı: seçilen sayımın yanıtı malı sayılanın içine alır; seçilmeyenin yanıtı seçilenlerin sorusunu cevaplamaz
              if (r.kasada_yok && !bolumler.has(b)) m.an = Math.min(m.an, an);
              else if (r.kasada_yok) yokIcinde.set(urunId, new Set([...(yokIcinde.get(urunId) ?? []), m.belge]));
              continue;
            }
            if (r.sayilmadi && c.sifirla) r.fark ??= 0 - r.beklenen;
            r.beklenen += m.n;
            (r.once ??= []).push(m.belge);
          } else {
            if (!bolumler.has(b) || (c.kapsam !== "tam" && !c.kapsamUrunler?.includes(urunId))) continue;
            satirEkle({ b, u: urunId, sayilan: 0, ilk: null, son: null, sayilmadi: true, beklenen: m.n, fark: 0, hareket: null }).once = [m.belge];
          }
        }
        m.an = Math.min(m.an, an);
      }
    }
  }
  const adli = new Map<string, [number, number][]>();
  for (const x of adliRows) adli.set(`${x.b}:${x.u}`, [...(adli.get(`${x.b}:${x.u}`) ?? []), [x.id, x.n]]);
  const satirOf = new Map<number, Map<number, ToplamaSatiri>>();
  for (const x of satirlar) {
    let m = satirOf.get(x.u);
    if (!m) satirOf.set(x.u, (m = new Map()));
    m.set(x.b, {
      sayilan: x.sayilan,
      ilk: sayiya(x.ilk),
      sayilmadi: x.sayilmadi,
      kasadaYok: x.kasada_yok,
      ret: x.ret === true,
      uygulanmadi: x.uygulanmadi,
      beklenen: x.beklenen,
      fark: x.fark,
      hareket: x.hareket === true,
      hesap: x.hesap,
      once: [...(x.belgeler ?? []).filter(sayimdanOnce).map((y) => y[0]), ...(x.once ?? [])],
      adli: adli.get(`${x.b}:${x.u}`),
    });
  }

  /** Ürünü saymış ya da kapsadığı halde bulmamış seçilen sayım */
  const arayan = (x: SayimKaydi, urunId: number) => bolumler.has(x.id) && (!!satirOf.get(urunId)?.has(x.id) || x.kapsam === "tam" || !!x.kapsamUrunler?.includes(urunId));

  // Sorular: seçilen sayımların bulduğu ürünler üstünden
  const bulunan = new Map([...bolumler.keys()].sort((x, y) => x - y).map((id) => [id, new Map<number, number>()]));
  for (const x of satirlar) if (!x.sayilmadi && x.sayilan > 0) bulunan.get(x.b)?.set(x.u, x.sayilan);
  const bulunanlar = new Set([...bulunan.values()].flatMap((x) => [...x.keys()]));
  const onayda = o.haric !== undefined;
  const ayni = onayda ? [] : ayniYerler([...bulunan].map(([id, l]) => ({ id, bolum: bolumler.get(id), urunler: l })));
  const secilen = ayniYerleriBirlestir(bolumler, ayni, yanit.ayni);
  const hesapSayimlari = ilgili.map((x): ToplamaSayimi => ({
    id: x.id,
    tur: x.toplama ? "toplama" : x.bolumSayimi ? "bolum" : x.bolumlu ? "bolumlu" : "duz",
    kapsam: x.kapsam === "tam" ? "tam" : "kategori",
    ...(x.kapsam !== "tam" && !x.bolumSayimi ? { kapsamUrunler: new Set(x.kapsamUrunler) } : {}),
    sifirla: x.sifirla,
    uygulandi: x.uygulandi,
    yanit: x.yanitAn,
    bas: x.bas,
    bitti: x.bitti,
    ...(secilen.has(x.id) ? { secilen: secilen.get(x.id)! } : {}),
    ...(x.bolumSayimi && !x.toplama ? { giren: hesabaGiren(x.sb!) } : {}),
  }));
  const secilmeyen = hesapSayimlari.flatMap((x) => {
    if (x.secilen !== undefined || x.id < ilk) return [];
    let urun = 0;
    for (const id of bulunanlar) {
      const r = satirOf.get(id)?.get(x.id);
      if (r && secilmeyenTutar(x, r)) urun++;
    }
    return urun ? [{ belge: x.id, urun, ...(sayimlar.get(x.id)!.silindi ? { silindi: true as const } : {}) }] : [];
  });
  const ilkAn = sayimlar.get(ilk)?.bas ?? 0;
  // Stoğa hiç girmemiş adet (sayılırken ürünü olmayan barkod, iptal edilen sayım) sonra mal kabulle girildiyse kasa onu bilir, sayım
  // da saymıştır: yeni gelen mal mı, sayılanın kendisi mi, yalnız kişi söyler. Sayımın onayında yanıtlandıysa yeniden sorulmaz
  const girmemis = new Map([...gecKod].map(([urunId, l]) => [urunId, new Map(l)]));
  for (const x of satirlar) {
    if (x.sayilmadi || x.sayilan <= 0 || x.ilk === null || !bolumler.has(x.b) || (sayimlar.get(x.b)!.uygulandi !== null && !x.kasada_yok && x.uygulanmadi === null && x.ret !== true)) continue;
    girmemis.set(x.u, (girmemis.get(x.u) ?? new Map<number, number>()).set(x.b, Number(x.ilk)));
  }
  // Kasanın son sayımda da tanımadığı ürün iki yanıtta da toplanmaz: kendisi sorulmaz ve sayılmaz, belgenin toplanan ürünü varsa onu sordurur
  const taninmayan = new Set([...bulunanlar].filter((id) => {
    const son = ilgili.findLast((x) => x.id >= ilk && (satirOf.get(id)!.has(x.id) || arayan(x, id)));
    const r = son && bolumler.has(son.id) ? satirOf.get(id)!.get(son.id) : undefined;
    return !!r && r.kasadaYok && !r.sayilmadi;
  }));
  // Başka yere giren mal, burada sayılanın kendisiyse buraya girmiş ve oraya taşınmış gibidir: sayılandan çoğu buradan çıkmış olamaz.
  // Oradan buraya transfer edildiyse transfer sorulur
  const kalanAdet = new Map([...bulunanlar].map((id) => [id, [...new Map([...bulunan].flatMap(([b, l]) => (l.has(id) ? [[secilen.get(b)!, l.get(id)!] as const] : []))).values()].reduce((x, y) => x + y, 0)]));
  const girilen = new Map<string, number>();
  for (const x of baskaRows) {
    const an = Number(x.an);
    const l = mallar.get(x.u) ?? [];
    const n = Math.min(x.n, kalanAdet.get(x.u) ?? 0);
    if (n <= 0 || an <= ilkAn || l.some((m) => m.tur === "transfer" && m.n > 0 && m.asil >= an)) continue;
    const m: YerMali = { belge: x.belge, an, asil: an, uygulandi: Number(x.uygulandi), n, duzeltme: x.duzeltme, tur: x.duzeltme ? "duzeltme" : "mal_kabul", baska: x.ad };
    kalanAdet.set(x.u, kalanAdet.get(x.u)! - n);
    girilen.set(anahtar(x.belge, x.u), x.n);
    mallar.set(x.u, [...l, m, { ...m, n: 0 - n }].sort((a, b) => a.an - b.an || a.belge - b.belge || b.n - a.n));
  }
  type Gelen = Pick<YerMali, "belge" | "asil" | "n">;
  const soranlar = (urunId: number, m: Gelen) => (m.n > 0 ? [...(girmemis.get(urunId) ?? [])].flatMap(([b, okundu]) => (m.asil > okundu && onayYaniti(b, urunId, m) === undefined ? [b] : [])) : []);
  const sorulur = (urunId: number, m: YerMali) => m.an > ilkAn && (m.duzeltme || soranlar(urunId, m).length > 0);
  // Belge → soruyu doğuran sayımlar. Mal o sayımda buradaysa sonraki sayımlarda da buradaydı; yalnız daha önceki sayımda bulunan ürünün
  // malı o sayımdan sonra gelmiş olabilir, yanıt ona geçmez. Sayımlar belge sırasıyla yapılır (yerde tek açık sayım). Onayında ürüne
  // yanıt verilmiş sayım sorulmaz; "buradaydı" dendiyse sonrakiler de yanıtlıdır
  const kapsami = (soran: Iterable<number>, urunId: number, m: Gelen) => {
    const bas = Math.min(...soran);
    const son = Math.min(...yanitli.filter((b) => onayYaniti(b, urunId, m)));
    return [...bulunan].filter(([b, l]) => b >= bas && b < son && l.has(urunId) && onayYaniti(b, urunId, m) === undefined);
  };
  const kapsamda = (...x: Parameters<typeof kapsami>) => kapsami(...x).length > 0;
  const sorulacak = (urunId: number, m: Gelen, belgede: readonly number[]) => {
    const soran = belgede.flatMap((u) => soranlar(u, m));
    return soran.length > 0 && !taninmayan.has(urunId) && kapsamda(soran, urunId, m);
  };
  const sorulanBelgeler = new Map<number, Set<number>>();
  for (const id of bulunanlar) for (const m of mallar.get(id) ?? []) if (sorulur(id, m)) sorulanBelgeler.set(m.belge, new Set([...(sorulanBelgeler.get(m.belge) ?? []), ...soranlar(id, m)]));
  const soruda = (urunId: number, m: YerMali) => m.n > 0 && m.an > ilkAn && !taninmayan.has(urunId) && sorulanBelgeler.has(m.belge) && (m.duzeltme || kapsamda(sorulanBelgeler.get(m.belge)!, urunId, m));
  const fisOf = new Map<number, FisSorusu>();
  for (const id of bulunanlar) {
    for (const m of mallar.get(id) ?? []) {
      if (!soruda(id, m)) continue;
      const f = fisOf.get(m.belge) ?? { belge: m.belge, an: new Date(m.asil).toISOString(), urun: 0, adet: 0, tur: m.tur, ...(m.baska === undefined ? {} : { yer: m.baska }), urunler: [] };
      const sayimlari = m.duzeltme ? [...bulunan].filter(([, l]) => l.has(id)) : kapsami(sorulanBelgeler.get(m.belge)!, id, m);
      const yerler = new Map(sayimlari.map(([b, l]) => [secilen.get(b)!, l.get(id)!]));
      const sayimlariId = sayimlari.map(([b]) => b).sort((x, y) => x - y);
      const k = katalog.get(id);
      f.urun++;
      const adet = girilen.get(anahtar(m.belge, id)) ?? m.n;
      f.adet += adet;
      f.urunler.push({ urunId: id, ad: k?.ad ?? "", nitelik: niteliklerOzeti(Array.isArray(k?.nitelikler) ? k.nitelikler : []), barkod: k?.barkod ?? null, adet, sayilan: [...yerler.values()].reduce((x, y) => x + y, 0), sayimlar: sayimlariId });
      fisOf.set(m.belge, f);
    }
  }
  const fisler = [...fisOf.values()].sort((x, y) => x.belge - y.belge);
  for (const f of fisler) f.urunler.sort((x, y) => Number(x.sayilan >= x.adet) - Number(y.sayilan >= y.adet) || x.ad.localeCompare(y.ad, "tr") || x.urunId - y.urunId);

  // Yalnız sorulanın yanıtı geçer
  const ayri = ayni.flatMap((x) => (yanit.ayni.some(([e, y, c]) => e === x.eski && y === x.yeni && c === "ayri") ? [[x.eski, x.yeni] as [number, number]] : []));
  const birlesen = ayni.filter((x) => yanit.ayni.some(([e, y, c]) => e === x.eski && y === x.yeni && c === "ayni")).length;
  // Yanıtlandıktan sonra listesine ürün giren belge yeniden sorulur; yazılmış belgenin planı kendi yanıtıyla kurulur
  const verilen = new Map(fisler.flatMap((x) => {
    const y = yanit.fisler.find(([id]) => id === x.belge);
    return y && (onayda || !yeniSorulanlar(y, x.urunler).length) ? [[x.belge, y] as const] : [];
  }));
  const fisYaniti = (c: "yerine" | "gelen") => fisler.flatMap((x) => (verilen.get(x.belge)?.[1] === c ? [x.belge] : []));
  const sayimYaniti = (c: "gecerli" | "yoksay") => secilmeyen.flatMap((x) => (yanit.secilmeyen.some(([id, y]) => id === x.belge && y === c) ? [x.belge] : []));
  const [yerine, gelen, gecerli, yoksay] = [fisYaniti("yerine"), fisYaniti("gelen"), sayimYaniti("gecerli"), sayimYaniti("yoksay")];
  // Şu an sorulmayan ürünün işareti de saklanır: sayımı listeye geri alınınca belgenin yanıtına dönmesin. Rakamı yalnız sorulanınki değiştirir
  const sirali = (l: readonly number[]) => [...new Set(l)].sort((x, y) => x - y);
  const istisna = [...verilen].flatMap(([belge, y]) => sirali(y[2] ?? []).map((urunId): [number, number] => [belge, urunId]));
  const cevaplanan = fisler.flatMap((x): [number, ...number[][]][] => (verilen.has(x.belge) ? [[x.belge, ...sorulanlariKat(verilen.get(x.belge)![3], x.urunler)]] : []));
  const cevaplar: ToplamaCevaplari = { ...(ayri.length ? { ayri } : {}), ...(yerine.length ? { yerine } : {}), ...(gelen.length ? { gelen } : {}), ...(istisna.length ? { istisna } : {}), ...(cevaplanan.length ? { sorulan: cevaplanan } : {}), ...(gecerli.length ? { gecerli } : {}), ...(yoksay.length ? { yoksay } : {}) };
  const yanitsiz = onayda ? 0 : ayni.length - ayri.length - birlesen + (fisler.length - new Set([...yerine, ...gelen]).size) + (secilmeyen.length - new Set([...gecerli, ...yoksay]).size);

  const dagitik = yer === null ? new Set<number>() : await dagitilmisUrunler(db, yerin.map((x) => x.id), kayitli, new Date(ilkAn), an);
  const etkinArsiv = new Set(yerin.filter((x) => x.arsiv && x.arsiv <= an && ![...secilen.values()].includes(x.id)).map((x) => x.id));
  /**
   * Sayım kapandıktan sonra adı konan barkodun malı bölümün defterinde yoktu: bölüm arşivlenince ürün için kayıt kalmadı. O sayımı
   * bölüme yazan toplamadan sonra bölüm arşivlendiyse mal da o bölümden çıkmıştır. Mağaza'da geri alınan bölümün arşivlendiği an öbür
   * ürünlerin kaydından bilinir
   */
  const arsivAnlari = new Map(yerin.map((x) => [x.id, new Set(x.arsiv && x.arsiv <= an ? [x.arsiv.getTime()] : [])]));
  for (const l of arsivler.values()) for (const [id, t] of l) arsivAnlari.get(id)?.add(t);
  const yazildigi = (belge: number, bolum: number) => Math.min(...ilgili.flatMap((x) => (x.toplama && x.uygulandi !== null && x.sb!.toplanan!.some((y) => y.belge === belge && y.bolum === bolum) ? [x.uygulandi] : [])));
  const arsivlerOf = (urunId: number): ArsivOlayi[] | undefined => {
    const l = arsivler.get(urunId);
    const ek = [...(gecKod.get(urunId) ?? [])].flatMap(([b, okundu]) => {
      const bolum = secilen.get(b)!;
      const bas = Math.max(okundu, yazildigi(b, bolum));
      return [...(arsivAnlari.get(bolum) ?? [])].flatMap((t): ArsivOlayi[] => (t > bas && !l?.some((x) => x[0] === bolum && x[1] === t) ? [[bolum, t]] : []));
    });
    return ek.length ? [...(l ?? []), ...ek].sort((x, y) => x[1] - y[1]) : l;
  };
  type UrunHesabi = { satirlar: Map<number, ToplamaSatiri>; mallar: YerMali[] };
  /**
   * Aynı sayımda ürünün hem geleni hem çıkanı sayılanların dışında dendiyse (onaydan önce gelen, sorulmadıysa da) çıkan, sayılanlardan önce ayrılmış da olabilir, yeni gelen
   * maldan da: ikincisi, çıkanın gelen kadarını sayımdan sonraya bırakan hesaptır
   */
  const belirsizCikis = (urunId: number): UrunHesabi | null => {
    let l = mallar.get(urunId) ?? [];
    let satirlar: Map<number, ToplamaSatiri> | null = null;
    for (const [b, r] of satirOf.get(urunId)!) {
      const onay = sayimlar.get(b)!.onay ?? Infinity;
      const cikanlar = l.filter((m) => m.n < 0 && r.once?.includes(m.belge) && m.asil > m.an);
      if (!cikanlar.length || r.beklenen === null) continue;
      const gelen = l.reduce((n, m) => (m.n > 0 && !yerineOf(urunId).has(m.belge) && !(onayYaniti(b, urunId, m) ?? m.asil > onay) && m.an > (r.ilk ?? sayimlar.get(b)!.bitti) ? n + m.n : n), 0);
      let kalan = Math.min(gelen, 0 - cikanlar.reduce((n, m) => n + m.n, 0));
      if (kalan <= 0) continue;
      satirlar ??= new Map(satirOf.get(urunId)!);
      satirlar.set(b, { ...r, beklenen: r.beklenen + kalan });
      const bolunen = new Map<number, number>();
      for (const m of cikanlar.toReversed()) {
        const n = Math.min(kalan, 0 - m.n);
        if (n > 0) bolunen.set(m.belge, n);
        kalan -= n;
      }
      l = l.flatMap((m) => {
        const n = bolunen.get(m.belge);
        return n && m.n < 0 ? [...(m.n + n ? [{ ...m, n: m.n + n }] : []), { ...m, an: m.asil, n: 0 - n }] : [m];
      });
    }
    return satirlar && { satirlar, mallar: l };
  };
  /**
   * Çıkan mal, belgeye okutulduğu an ile hesaptaki anı (tamamlanması ya da "çoktan çıkmıştı" denen sayım) arasında ürünü arayan bir sayım
   * varsa o sayımda çoktan çıkmış da olabilir. Öbür hesap: mal okutulduğu an çıktı (`enErken`: ondan önce değil), aradaki sayımlarda
   * kasanın beklediği çıkan kadar azdı. Tam sayımda orada olduğu söylenen sayımdan önceye gitmez; bölüm sayımının "hayır"ı malın
   * sayılmayan yerde olduğunu da söyler, alt sınır değildir. Yeniden sayılan bölümler rakamı belirliyorsa hesaplar aynı çıkar, ürün
   * kesin kalır
   */
  const gecCikis = (urunId: number, { satirlar: ilki, mallar: l }: UrunHesabi, enErken: number): UrunHesabi | null => {
    const satirlar = new Map(ilki);
    const sayildi = (x: SayimKaydi) => {
      const r = satirlar.get(x.id);
      return r && !r.sayilmadi && r.ilk !== null ? r.ilk : x.bitti;
    };
    const cikti = new Map<YerMali, number>();
    for (const m of l) {
      if (m.okundu === undefined) continue;
      const an = Math.max(m.okundu, enErken, ...ilgili.flatMap((x) => (!x.bolumSayimi && onayYaniti(x.id, urunId, m) === false ? [sayildi(x)] : [])));
      const aradaki = ilgili.filter((x) => sayildi(x) > an && sayildi(x) < m.an && (satirlar.has(x.id) || arayan(x, urunId)));
      if (!aradaki.some((x) => aradi(x, urunId))) continue;
      cikti.set(m, an);
      for (const x of aradaki) {
        const r = satirlar.get(x.id) ?? { sayilan: 0, ilk: null, sayilmadi: true, kasadaYok: false, ret: false, uygulanmadi: null, beklenen: 0, fark: 0, hareket: false };
        const once = [...(r.once ?? []), m.belge];
        if (r.beklenen === null) {
          if (r.kasadaYok) satirlar.set(x.id, { ...r, cikmisti: (r.cikmisti ?? 0) + m.n, once });
          continue;
        }
        const fark = r.sayilmadi && x.sifirla ? (r.fark ?? 0 - r.beklenen) : r.fark;
        satirlar.set(x.id, { ...r, fark, beklenen: r.beklenen + m.n, once });
      }
    }
    return cikti.size ? { satirlar, mallar: tasi(l, cikti) } : null;
  };
  /** Belgenin yanıtını, onayda gösterilmeden alan ürünün malı o sayımdan sonra da çıkmış olabilir: onaylayan ürünü görmedi */
  const sonraCikan = ({ satirlar: ilki, mallar: l }: UrunHesabi, cikislar: readonly [m: YerMali, belge: number][]): UrunHesabi => {
    const satirlar = new Map(ilki);
    const an = new Map<YerMali, number>();
    for (const [m, b] of cikislar) {
      an.set(m, m.asil);
      const r = satirlar.get(b)!;
      if (r.beklenen !== null && r.once?.includes(m.belge)) satirlar.set(b, { ...r, beklenen: r.beklenen - m.n, once: r.once.filter((x) => x !== m.belge) });
    }
    return { satirlar, mallar: tasi(l, an) };
  };
  /** Mallar yeni anlarıyla, sırada */
  const tasi = (l: readonly YerMali[], an: ReadonlyMap<YerMali, number>) => l.map((m) => (an.has(m) ? { ...m, an: an.get(m)! } : m)).sort((x, y) => x.an - y.an || x.belge - y.belge);
  /** Seçilen ya da bölüm sayımı ürünü aradı: rakamını o belirler */
  const aradi = (x: SayimKaydi, urunId: number) => arayan(x, urunId) || (x.bolumSayimi && !x.toplama && !!satirOf.get(urunId)?.has(x.id));
  const [yoksaySet, sorulan] = [new Set(yoksay), new Set([...yerine, ...gelen])];
  const tersi = new Set(istisna.map(([belge, urunId]) => anahtar(belge, urunId)));
  const yerineOf = (urunId: number): ReadonlySet<number> =>
    new Set([...(yokIcinde.get(urunId) ?? []), ...(mallar.get(urunId) ?? []).flatMap((m) => ((tersi.has(anahtar(m.belge, urunId)) ? gelen : yerine).includes(m.belge) && soruda(urunId, m) ? [m.belge] : []))]);
  const out: Pick<Plan, "urunler" | "toplanmayan"> = { urunler: [], toplanmayan: [] };
  for (const urunId of urunler) {
    const k = katalog.get(urunId);
    if (!k) continue;
    if (onayda && mallar.get(urunId)?.some((m) => soruda(urunId, m) && !sorulan.has(m.belge))) continue;
    if (mallar.get(urunId)?.some((m) => m.baska !== undefined)) mallar.set(urunId, mallar.get(urunId)!.filter((m) => m.baska === undefined || yerineOf(urunId).has(m.belge)));
    const hesapla = (satirlar: ReadonlyMap<number, ToplamaSatiri>, l: readonly ToplamaMali[]) => urunuTopla(urunId, { sayimlar: hesapSayimlari, satirlar, mallar: l, yerine: yerineOf(urunId), yoksay: yoksaySet, ilk, arsivler: arsivlerOf(urunId) });
    let r = hesapla(satirOf.get(urunId)!, mallar.get(urunId) ?? []);
    /** Son sayımda bulunandan çok mal sonradan çıkmış olamaz: elde kalanı eksiye düşüren hesap olanaksızdır */
    const eksiKalir = (h: UrunHesabi, y: ToplananUrun) => {
      const { giris, cikis } = malPenceresi(h.mallar, y.son, Infinity, yerineOf(urunId));
      return [...y.durum.bolumler, ...y.durum.acik].reduce((n, x) => n + x[1], giris - cikis) < 0;
    };
    let eksiOlmaz = false;
    const ikinciyleDene = (kur: () => UrunHesabi | null, neden: "mal" | "cikis") => {
      if (!r || "neden" in r) return;
      const ikinci = kur();
      const y = ikinci && hesapla(ikinci.satirlar, ikinci.mallar);
      if (!ikinci || !y || "neden" in y || (eksiOlmaz && eksiKalir(ikinci, y))) return;
      const az = azOlani(r, y, neden);
      r = az.r;
      if (!az.ikinci) return;
      mallar.set(urunId, ikinci.mallar);
      satirOf.set(urunId, ikinci.satirlar);
    };
    const simdiki = (): UrunHesabi => ({ satirlar: satirOf.get(urunId)!, mallar: mallar.get(urunId) ?? [] });
    const koy = (h: UrunHesabi) => {
      satirOf.set(urunId, h.satirlar);
      mallar.set(urunId, h.mallar);
    };
    const belirsizler = () => {
      ikinciyleDene(() => belirsizCikis(urunId), "mal");
      const ilki = simdiki();
      // Mal aradaki bir sayımın hemen ardında da çıkmış olabilir
      if (ilki.mallar.some((m) => m.okundu !== undefined)) for (const enErken of [-Infinity, ...ilgili.flatMap((x) => (aradi(x, urunId) ? [x.bitti + 1] : []))]) ikinciyleDene(() => gecCikis(urunId, ilki, enErken), "cikis");
    };
    const ilkHal = simdiki();
    let sonra: UrunHesabi | null = null;
    const tasinan: [m: YerMali, belge: number][] = [];
    // Elde kalanı eksiye düşüren çıkış sayımdan önce çıkmıştır
    for (const cikis of (gosterilmeyen.get(urunId) ?? []).toSorted((x, y) => x[0].n - y[0].n)) {
      const h = sonraCikan(ilkHal, [...tasinan, cikis]);
      const y = hesapla(h.satirlar, h.mallar);
      if (!y || "neden" in y || eksiKalir(h, y)) continue;
      tasinan.push(cikis);
      sonra = h;
    }
    belirsizler();
    const once = r;
    if (sonra && once && !("neden" in once)) {
      // Öteki belirsizlikler iki varsayımın her birinde ayrı sınanır: en çok, ikisinin en çoğudur
      const oncesi = simdiki();
      koy(sonra);
      eksiOlmaz = true;
      r = hesapla(sonra.satirlar, sonra.mallar);
      belirsizler();
      const az = r && !("neden" in r) ? azOlani(once, r, "cikis") : null;
      if (!az?.ikinci) koy(oncesi);
      r = az ? az.r : once;
    }
    if (!r) {
      // Önceki toplamada vardı, seçilen sayımlarda yok; bölümleri hâlâ o toplamanınki
      const son = hesapSayimlari.findLast((x) => satirOf.get(urunId)!.has(x.id) && x.uygulandi !== null);
      if (son?.tur === "toplama" && kayitli.has(urunId)) out.toplanmayan.push({ urunId, neden: "onceki" });
      continue;
    }
    const neden = !adetleSayilir(k.birim) ? "adetsiz" : ortak.has(urunId) ? "ortak" : "neden" in r ? r.neden : dagitik.has(urunId) ? "depo_bolumu" : null;
    if (neden || "neden" in r) out.toplanmayan.push({ urunId, neden: neden!, ...("neden" in r && neden === r.neden && r.belge ? { belge: r.belge } : {}) });
    else out.urunler.push(arsivdenCikar(r, etkinArsiv, o.an));
  }
  return { secilen: [...secilen].sort((x, y) => x[0] - y[0]), cevaplar, ...out, sorular: { ayni, fisler, secilmeyen }, yanitsiz, surumler: ilgili.map((x) => [x.id, x.surum]), sayimlar, mallar, girmemis, sorulacak, yerineOf, uygulanmali: (urunId, m, belgede) => sorulacak(urunId, m, belgede) || yanitliBelgeler.has(m.belge), kayitli, katalog, kodlar };
}

/**
 * Deponun, bölümlerine mal girişiyle ya da taşımayla mal konmuş ürünleri: toplama o malı bölümünden silerdi. İlk seçilen sayımdan
 * sonra girip çıkan malın bölümleri de yeniden doldurulmaz; ondan önceki hareket yalnız bölümde hâlâ mal varsa korunur
 */
async function dagitilmisUrunler(db: Exec, bolumler: readonly number[], kayitli: ReadonlyMap<number, unknown>, bas: Date, an: Date): Promise<Set<number>> {
  if (!bolumler.length) return new Set();
  const rows = (await db.execute(sql`
    select distinct h.urun_id u from magaza_stok_bolum_hareketleri h left join magaza_stok_belgeleri x on x.id = h.belge_id
    where h.bolum_id = any(${dizi(bolumler)}::int[]) and h.an <= ${an.toISOString()}::timestamptz and (h.islem_id is not null or x.tur <> 'sayim')
      and (h.an > ${bas.toISOString()}::timestamptz or h.urun_id = any(${dizi([...kayitli.keys()])}::int[]))`)) as unknown as { u: number }[];
  return new Set(rows.map((r) => r.u));
}

/** Toplamı sıfırın altına düşen ürün yazılmaz; `bugun`: yerin son bilinen stoğu, yoksa bilinmez */
const eksiyeDuser = (x: Pick<ToplananUrun, "urunId" | "fark">, bugun: ReadonlyMap<number, number> | null) => bugun !== null && (bugun.get(x.urunId) ?? 0) + x.fark < 0;
const bugunkuStok = async (db: Exec, subeId: string, yer: Yer): Promise<Map<number, number> | null> => {
  const l = await depoMiktarlari(db, subeId, yer);
  return l && new Map(l);
};
const yazilacaklar = (p: Plan, bugun: ReadonlyMap<number, number> | null) => p.urunler.filter((x) => toplamaDegistirir(x, p.kayitli.get(x.urunId) ?? BOS) && !eksiyeDuser(x, bugun));
/** Arşivdeki bölüm yalnız malı varsa geri gelir */
const geriGelir = (p: Plan, id: number) => p.urunler.some((x) => x.durum.bolumler.some((y) => y[0] === id));
const ozetOf = (yer: Yer, p: Plan, yeni: readonly { id: number; ad: string }[]) =>
  createHash("sha256").update(toplamaOzu({ yer, secilen: p.secilen, yeni, cevaplar: p.cevaplar, surumler: p.surumler, urunler: p.urunler })).digest("hex");

/**
 * Kasayı bekleyen mal belgesi: ürünün son sayımından önce tamamlanmışsa ya da sayımın onayında önce sayıldıysa toplamı değiştirir;
 * düzeltme fişi ve stoğa girmemiş sayımın gelen malı sorulmamıştır
 */
async function bekleyenMal(db: Exec, subeId: string, yer: Yer, p: Plan): Promise<{ id: number; urunId: number } | null> {
  const rows = (await db.execute(sql`
    select x.id, r.urun_id u, ${ms(sql`x.onaylandi_at`)} an, x.kaynak_tur is not distinct from 'duzeltme' duzeltme,
      case when x.tur = 'mal_kabul' or (x.tur = 'transfer' and ${yerde(sql`x.hedef_depo_id`, yer)}) then r.sayilan else -r.sayilan end n,
      x.tur = 'mal_kabul' and not ${yerde(sql`x.depo_id`, yer)} baska
    from magaza_stok_belgeleri x join magaza_stok_belge_satirlari r on r.belge_id = x.id and r.sayilan > 0
    where x.branch_id = ${subeId} and x.durum = 'onaylandi' and x.tur <> 'sayim' and (x.tur = 'mal_kabul' or ${yerde(sql`x.depo_id`, yer)} or (x.tur = 'transfer' and ${yerde(sql`x.hedef_depo_id`, yer)}))
    order by x.id, r.urun_id`)) as unknown as { id: number; u: number; an: number; duzeltme: boolean; n: number; baska: boolean }[];
  const son = new Map(p.urunler.map((x) => [x.urunId, x.son]));
  const r = rows.find((x) => son.has(x.u) && (x.duzeltme || (!x.baska && Number(x.an) <= son.get(x.u)!) || p.uygulanmali(x.u, { belge: x.id, asil: Number(x.an), n: x.n }, rows.flatMap((y) => (y.id === x.id ? [y.u] : [])))));
  return r ? { id: r.id, urunId: r.u } : null;
}

/** Yere mal getiren belgeler ve başka yere de olsa mal kabuller, henüz tamamlanmamış: tamamlanınca sorulacak ürünlerinin okutulan adediyle */
async function acikMallar(db: Exec, subeId: string, yer: Yer, p: Plan): Promise<ToplamaOnizlemesi["acikMal"]> {
  if (!p.girmemis.size) return [];
  const urunler = new Set(p.urunler.map((x) => x.urunId));
  const rows = (await db.execute(sql`
    select x.id belge, x.tur = 'transfer' transfer, o.urun_id u, sum(o.adet)::int n from magaza_stok_belgeleri x join magaza_stok_okutmalari o on o.belge_id = x.id and ${canli}
    where x.branch_id = ${subeId} and x.durum = 'taslak' and (x.tur = 'mal_kabul' or (x.tur = 'transfer' and ${yerde(sql`x.hedef_depo_id`, yer)}))
      and o.urun_id = any(${dizi([...new Set([...urunler, ...p.girmemis.keys()])])}::int[])
    group by 1, 2, 3 having sum(o.adet) > 0 order by 1`)) as unknown as { belge: number; transfer: boolean; u: number; n: number }[];
  return [...new Set(rows.map((x) => x.belge))].flatMap((belge) => {
    const l = rows.filter((x) => x.belge === belge);
    const belgede = l.map((x) => x.u);
    const sorulacak = l.filter((x) => urunler.has(x.u) && p.sorulacak(x.u, { belge, asil: Infinity, n: x.n }, belgede));
    return sorulacak.length ? [{ belge, transfer: l[0].transfer, urun: sorulacak.length, adet: sorulacak.reduce((n, x) => n + x.n, 0) }] : [];
  });
}

// ---------------------------------------------------------------- Seçim ekranı

export interface KodSayisi {
  barkod: number;
  adet: number;
}
const kodSayisi = (l: readonly BekleyenKod[]): KodSayisi | undefined => (l.length ? { barkod: new Set(l.map((x) => x.barkod)).size, adet: l.reduce((n, x) => n + x.adet, 0) } : undefined);

export interface ToplamaSayimSatiri {
  id: number;
  /** ISO; ilk okutma */
  an: string;
  durum: string;
  kapsam: "tam" | "kategori" | "bolum" | "toplama";
  kategoriler: string[];
  acilis: boolean;
  urun: number;
  adet: number;
  /** Ürünsüz okutulmuş kodlar: ürünü sonradan eklenenler toplamaya girer, bekleyenler girmez. `urun` ve `adet` ikisini de saymaz */
  taninan?: KodSayisi;
  bekleyen?: KodSayisi;
  secim: SayimSecimi;
  isaretli: boolean;
  /** Önerilen bölüm adı; seçilemeyende boş */
  ad: string;
}

export interface AcikSayim {
  id: number;
  durum: AcikSayimDurumu;
  tur: "sayim" | "bolum" | "toplama";
}

export interface ToplamaEkrani {
  /** Eskiden yeniye */
  sayimlar: ToplamaSayimSatiri[];
  /** Yerin bölümleri, arşivdekiler ve eski numaralarıyla */
  adlar: ToplamaBolumu[];
  /** Son toplama ve yanıtları: ekran onunla başlar, iptal edilmiş olsa da (adları ikinci kez yazılmasın) */
  onceki: number | null;
  /** O toplama stoğa yazılmadı (iptal, geri çekme) */
  oncekiYazilmadi?: true;
  /** `gecUygulananToplamalar`: yerin iki kez düzeltilmiş olabilecek stoğu */
  gec?: number;
  baslangic: Pick<ToplamaGirdisi, "ayni" | "fisler" | "secilmeyen">;
  acik: AcikSayim | null;
  deneme: boolean;
}

async function acikSayimOku(db: Exec, subeId: string, yer: Yer): Promise<AcikSayim | null> {
  const [b] = await db.select().from(t).where(acikSayimKosulu(subeId, yer)).limit(1);
  return b ? { id: b.id, durum: b.durum as AcikSayim["durum"], tur: toplamaMi(b) ? "toplama" : bolumSayimiMi(b) ? "bolum" : "sayim" } : null;
}

/** Yerin sayımları ve başlangıç seçimi (`stok.onay`). `ad`: sıradaki bölümün adı, kişinin dilinde */
export async function toplamaEkrani(kisi: StokKisisi, subeId: string, yer: Yer, o: { ad: (n: number) => string; dil: string }, db: DB = getDb()): Promise<ToplamaEkrani> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const [hepsi, bolumler, acik, deneme, gecler] = await Promise.all([sayimlariOku(db, sube.id, yer), depolarinBolumleri(db, sube.id, [yer], o.dil), acikSayimOku(db, sube.id, yer), denemeUyarisiOku(sube, db), gecUygulananToplamalar(db, sube.id)]);
  const { onceki, secimler, adlar, isaretli } = baslangicOf(hepsi, bolumler, o.ad);
  const gec = gecler.find((x) => x.yer === yer)?.id;
  const kodlar = await bekleyenKodlar(db, sube.id, hepsi.filter((x) => secimler.get(x.id)!.secilir).map((x) => x.id));
  const ortak = kodlar.some((x) => x.urunId !== null) ? await subeninOrtakKodlulari(db, sube.id) : new Set<number>();
  const kodlariOf = (c: SayimKaydi) => {
    const l = kodlar.filter((x) => x.belge === c.id);
    // Metreyle satılan, kodu ortak ya da sayılan kategorinin dışındaki ürün toplanmaz (`planKur`)
    const toplanir = (x: BekleyenKod) => x.urunId !== null && adetleSayilir(x.birim!) && !ortak.has(x.urunId) && kasaBilir(c, x.urunId, x.eklendi!);
    const [taninan, bekleyen] = [kodSayisi(l.filter(toplanir)), kodSayisi(l.filter((x) => x.urunId === null))];
    return { ...(taninan ? { taninan } : {}), ...(bekleyen ? { bekleyen } : {}) };
  };
  return {
    sayimlar: hepsi.filter((x) => !x.silindi).map((x) => ({
      id: x.id,
      an: new Date(x.bas).toISOString(),
      durum: x.durum,
      kapsam: x.toplama ? "toplama" : x.bolumSayimi ? "bolum" : x.kapsam === "tam" ? "tam" : "kategori",
      kategoriler: x.bolumSayimi ? [] : (x.kategoriler ?? []),
      acilis: x.acilis,
      urun: x.urun,
      adet: x.adet,
      ...kodlariOf(x),
      secim: secimler.get(x.id)!,
      isaretli: isaretli(x),
      ad: adlar.get(x.id) ?? "",
    })),
    adlar: bolumler.map((x) => {
      const son = x.arsiv ? undefined : hepsi.findLast((y) => y.bolumSayimi && !y.toplama && gercek(y) && y.sb?.bolumler.some((z) => z.id === x.id && z.durum !== "sayilmadi"));
      return { id: x.id, ad: x.ad, ...(x.arsiv ? { arsiv: true } : {}), ...(x.eskiNumaralar ? { eskiNumaralar: x.eskiNumaralar } : {}), ...(son ? { sonSayim: son.id } : {}) };
    }),
    // Silinen toplamanın adları ve yanıtları yine kullanılır (bölümler ikinci kez açılmasın), kendisi yazılmaz
    onceki: onceki && !onceki.silindi ? onceki.id : null,
    ...(onceki && !onceki.silindi && !gercek(onceki) && onceki.id !== acik?.id ? { oncekiYazilmadi: true as const } : {}),
    ...(gec === undefined ? {} : { gec }),
    baslangic: cevaplarinGirdisi(onceki?.sb?.cevaplar),
    acik,
    deneme: deneme !== null,
  };
}

// ---------------------------------------------------------------- Önizleme

export interface OnizlemeSatiri {
  urunId: number;
  ad: string;
  nitelik: string;
  barkod: string | null;
  bolumler: [bolum: number, adet: number][];
  /** Sayımlardan sonra çıkan ve gelen; bugünkü stok bilinmiyorsa null */
  sonra: number | null;
  toplam: number | null;
  bugun: number | null;
  fark: number;
  enCok: number | null;
  enCokFark: number;
  grup: SupheGrubu | null;
  nedenler: SupheNedeni[];
  ayniYer?: { yeni: number; eski: number };
  /** Bölümlerdeki adedin, ürünü sayımdan sonra kataloğa eklenen barkodlardan geleni */
  taninan?: number;
}
export interface Toplanmayan {
  neden: ToplanmamaNedeni;
  urunId?: number;
  ad?: string;
  nitelik?: string;
  /** `gecerli`: geçerli kalan sayım; `barkod`: okutulduğu sayım */
  belge?: number;
  barkod?: string | null;
  adet?: number;
}

export interface ToplamaOnizlemesi {
  hatalar: [belge: number, neden: AdHatasi][];
  /** Adıyla, yani yeni diye gelen bölüm kayıtlı: ekranın listesi eski, bölüm başka yerin olabilir. Ekran sayfayı yeniler */
  listeEski?: true;
  /** Arşivdeki, toplanınca geri alınacak adlar */
  geriAlinan: string[];
  /** Bölümlerin adları; yeni açılacaklar eksi kimlikle */
  adlar: [id: number, ad: string][];
  sorular: Plan["sorular"];
  yanitsiz: number;
  sayilar: OnizlemeSayilari;
  suphe: Record<SupheGrubu, number>;
  /** Tek bölümde bulunup arada satılan ürünlerde yazılanla olabilecek en çoğun en büyük ayrılığı */
  tekFazla: number;
  satirlar: OnizlemeSatiri[];
  /** Ekrana gitmeyen satır */
  kisaldi: number;
  toplanmayan: Toplanmayan[];
  toplanmayanSayisi: number;
  /** Ürünü sayımdan sonra kataloğa eklenip bu toplamaya giren farklı barkod ve adetleri */
  taninan?: KodSayisi;
  /** Kasanın son özetinin anı (ISO); yoksa bugünkü stok bilinmiyor */
  ozetAn: string | null;
  yazilacak: number;
  kalan: number;
  bekleyen: { id: number; ad: string } | null;
  /** Tamamlanmamış, toplanan malın bir kısmı da okutulmuş girişler: aynı malsa önce tamamlanmalı ki sorulsun */
  acikMal: { belge: number; transfer: boolean; urun: number; adet: number }[];
  /** Önizlenen planın özeti: onayda aynısı aranır */
  oz: string;
}

const ONIZLEME_EN_COK = 2000;
const TOPLANMAYAN_EN_COK = 500;

type CozulenGirdi = { hatalar: [number, AdHatasi][]; bolumler: Map<number, number>; yeni: { id: number; ad: string }[] };

/** Seçilenler yerin bölümlerine çözülür: kimlikle gelen bu yerin bölümü olmalıdır, adla gelende katalogdaki kod ad olmaz */
async function girdiyiCoz(db: Exec, subeId: string, yer: Yer, girdi: unknown): Promise<{ g: ToplamaGirdisi; kayitli: Awaited<ReturnType<typeof depolarinBolumleri>> } & CozulenGirdi> {
  const p = toplamaSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  const g = p.data;
  if (!g.secilen.length) throw new UserError(T.bos);
  if (new Set(g.secilen.map((x) => x.belge)).size !== g.secilen.length) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  const kayitli = await depolarinBolumleri(db, subeId, [yer], "tr");
  if (g.secilen.some((x) => "bolum" in x && !kayitli.some((k) => k.id === x.bolum))) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  const c = adlariCoz(g.secilen, kayitli);
  const kodlar = new Map(c.yeni.flatMap((x) => (okutmaBarkodu(x.ad) ? [[x.id, okutmaBarkodu(x.ad)!] as const] : [])));
  const taninan = await barkodlariEsle(db, subeId, [...new Set(kodlar.values())]);
  for (const x of g.secilen) {
    const id = c.bolumler.get(x.belge);
    if (id !== undefined && kodlar.has(id) && taninan.has(kodlar.get(id)!)) c.hatalar.set(x.belge, "barkod");
  }
  return { g, kayitli, bolumler: c.bolumler, yeni: c.yeni, hatalar: g.secilen.flatMap((x) => (c.hatalar.has(x.belge) ? [[x.belge, c.hatalar.get(x.belge)!] as [number, AdHatasi]] : [])) };
}

/** Seçilen sayımların toplamı (`stok.onay`): yalnız okur, açık sayım varken de çalışır */
export async function toplamaOnizle(kisi: StokKisisi, subeId: string, yer: Yer, girdi: unknown, db: DB = getDb()): Promise<ToplamaOnizlemesi> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  const c = await girdiyiCoz(db, sube.id, yer, girdi);
  const bosOnizleme: ToplamaOnizlemesi = { hatalar: c.hatalar, geriAlinan: [], adlar: [], sorular: { ayni: [], fisler: [], secilmeyen: [] }, yanitsiz: 0, sayilar: onizlemeSayilari([]), suphe: { cok: 0, tek: 0, sayarken: 0, ayni_yer: 0 }, tekFazla: 0, satirlar: [], kisaldi: 0, toplanmayan: [], toplanmayanSayisi: 0, ozetAn: null, yazilacak: 0, kalan: 0, bekleyen: null, acikMal: [], oz: "" };
  if (c.hatalar.length) return bosOnizleme;
  const p = await planKur(db, sube.id, yer, c.bolumler, c.g, { an: Date.now() });
  const o = s.magazaStokOzetleri;
  const [acikMal, bugun, [ozet], bekleyen] = await Promise.all([acikMallar(db, sube.id, yer, p), bugunkuStok(db, sube.id, yer), db.select({ an: o.an }).from(o).where(and(eq(o.branchId, sube.id), eq(o.egitim, false))), bekleyenMal(db, sube.id, yer, p)]);
  const kimlik = (id: number) => {
    const k = p.katalog.get(id)!;
    return { urunId: id, ad: k.ad, nitelik: niteliklerOzeti(Array.isArray(k.nitelikler) ? k.nitelikler : []) };
  };
  // Bölümler sayımların sırasıyla: önce ilk sayılan
  const sirasi = new Map<number, number>();
  for (const [, bolum] of p.secilen) if (!sirasi.has(bolum)) sirasi.set(bolum, sirasi.size);
  const sira = (id: number) => sirasi.get(id) ?? Infinity;
  const satirlar: OnizlemeSatiri[] = [];
  const eksi: Toplanmayan[] = [];
  const girenler: ToplananUrun[] = [];
  // Aynı yerin iki sayımından yalnız adedi geçerli olanın kodları
  const kaynakOf = new Map(p.urunler.map((x) => [x.urunId, x.kaynak]));
  const taninanlar = p.kodlar.filter((x) => x.urunId !== null && kaynakOf.get(x.urunId)?.includes(x.belge));
  const taninanOf = new Map<number, number>();
  for (const x of taninanlar) taninanOf.set(x.urunId!, (taninanOf.get(x.urunId!) ?? 0) + x.adet);
  for (const x of p.urunler) {
    const stok = bugun ? (bugun.get(x.urunId) ?? 0) : null;
    if (eksiyeDuser(x, bugun)) {
      eksi.push({ ...kimlik(x.urunId), neden: "eksi" });
      continue;
    }
    girenler.push(x);
    const r = onizlemeRakamlari(x, stok);
    satirlar.push({ ...kimlik(x.urunId), barkod: p.katalog.get(x.urunId)!.barkod, bolumler: x.durum.bolumler.map(([id, n]): [number, number] => [id, n]).sort((a, b) => sira(a[0]) - sira(b[0]) || a[0] - b[0]), sonra: r.sonra, toplam: r.toplam, bugun: stok, fark: x.fark, enCok: r.enCok, enCokFark: x.enCok, grup: supheGrubu(x), nedenler: x.nedenler, ...(x.ayniYer ? { ayniYer: x.ayniYer } : {}), ...(taninanOf.has(x.urunId) ? { taninan: taninanOf.get(x.urunId) } : {}) });
  }
  const girenIdler = new Set(girenler.map((x) => x.urunId));
  const taninan = kodSayisi(taninanlar.filter((x) => girenIdler.has(x.urunId!)));
  // Kesin olmayanlar kesilen listede kalmasın
  satirlar.sort((x, y) => Number(x.grup === null) - Number(y.grup === null) || Math.abs(y.fark) - Math.abs(x.fark) || x.ad.localeCompare(y.ad, "tr") || x.urunId - y.urunId);
  const barkodlar = p.kodlar.filter((x) => x.urunId === null).map((x): Toplanmayan => ({ neden: "barkod", belge: x.belge, barkod: x.barkod, adet: x.adet }));
  const toplanmayan = [...p.toplanmayan.map((x): Toplanmayan => ({ ...kimlik(x.urunId), neden: x.neden, ...(x.belge ? { belge: x.belge } : {}) })), ...eksi, ...barkodlar];
  const { giren, kalan } = sigdir(yazilacaklar(p, bugun));
  const adOf = new Map([...c.kayitli.map((x): [number, string] => [x.id, x.ad]), ...c.yeni.map((x): [number, string] => [x.id, x.ad])]);
  const gecen = new Set([...p.secilen.map((x) => x[1]), ...p.urunler.flatMap((x) => x.durum.bolumler.map((y) => y[0]))]);
  const suphe = { cok: 0, tek: 0, sayarken: 0, ayni_yer: 0 };
  for (const x of satirlar) if (x.grup) suphe[x.grup]++;
  return {
    ...bosOnizleme,
    ...(c.g.secilen.some((x) => "ad" in x && c.bolumler.get(x.belge)! > 0) ? { listeEski: true as const } : {}),
    geriAlinan: c.kayitli.filter((x) => x.arsiv && p.secilen.some((y) => y[1] === x.id) && geriGelir(p, x.id)).map((x) => x.ad),
    adlar: [...gecen].flatMap((id) => (adOf.has(id) ? [[id, adOf.get(id)!] as [number, string]] : [])),
    sorular: p.sorular,
    yanitsiz: p.yanitsiz,
    sayilar: onizlemeSayilari(girenler),
    suphe,
    tekFazla: Math.max(0, ...satirlar.flatMap((x) => (x.grup === "tek" ? [x.enCokFark - x.fark] : []))),
    satirlar: satirlar.slice(0, ONIZLEME_EN_COK),
    kisaldi: Math.max(0, satirlar.length - ONIZLEME_EN_COK),
    toplanmayan: toplanmayan.slice(0, TOPLANMAYAN_EN_COK),
    toplanmayanSayisi: toplanmayan.length,
    ...(taninan ? { taninan } : {}),
    ozetAn: bugun && ozet ? ozet.an.toISOString() : null,
    yazilacak: giren.length,
    kalan,
    bekleyen: bekleyen && { id: bekleyen.id, ad: p.katalog.get(bekleyen.urunId)?.ad ?? "" },
    acikMal,
    oz: ozetOf(yer, p, c.yeni),
  };
}

// ---------------------------------------------------------------- Yazım

/**
 * "Stoğu topla" (`stok.onay`): plan kilit altında yeniden kurulur, önizlenenle aynı değilse hiçbir şey yazılmaz. Yeni bölümler
 * açılır, toplama belgesi doğrudan kasaya gider; T o ana kadar yazılmış her şeyden sonradır. Eski belgelere dokunulmaz
 */
export async function toplamayiYaz(kisi: StokKisisi, subeId: string, yer: Yer, girdi: unknown, oz: unknown, db: DB = getDb()): Promise<{ id: number }> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  if (yer !== null && !depoSeviyede((await kasaStokDestegi(sube.id, db)).seviye)) throw new UserError(DEPO_KASA_ESKI);
  if (typeof oz !== "string" || (oz !== "" && !/^[0-9a-f]{64}$/.test(oz))) throw new UserError(T.degisti);
  try {
    return await db.transaction(async (tx) => {
      await yerSubesiniKilitle(tx, sube.id, yer);
      await bildirimSirasi(tx, sube.id);
      if (await denemeUyarisiOku(sube, tx)) throw new UserError(T.deneme);
      const acik = await acikSayimOku(tx, sube.id, yer);
      if (acik) throw new UserError(T.acik(acik.id));
      if ((await yeriKilitle(tx, sube.id, yer)).arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
      const c = await girdiyiCoz(tx, sube.id, yer, girdi);
      if (c.hatalar.length) throw new UserError(T.ad);
      const p = await planKur(tx, sube.id, yer, c.bolumler, c.g, { an: Date.now() });
      if (ozetOf(yer, p, c.yeni) !== oz) throw new UserError(T.degisti);
      if (p.yanitsiz) throw new UserError(T.yanitsiz);
      const bekleyen = await bekleyenMal(tx, sube.id, yer, p);
      if (bekleyen) throw new UserError(T.bekleyen(bekleyen.id));
      const yazilacak = yazilacaklar(p, await bugunkuStok(tx, sube.id, yer));
      if (!yazilacak.length) throw new UserError(T.degismez);

      // Yeni adlar açılır, arşivdekiler geri gelir; "aynı yer" denen eski sayımın adı kullanılmadıysa açılmaz
      const adOf = new Map([...c.kayitli.map((x): [number, string] => [x.id, x.ad]), ...c.yeni.map((x): [number, string] => [x.id, x.ad])]);
      const gercekId = new Map<number, number>();
      const db_ = s.magazaDepoBolumleri;
      const arsivAni = new Map((await tx.select({ id: db_.id, an: db_.arsivlendiAt }).from(db_).where(and(eq(db_.branchId, sube.id), yerde(db_.depoId, yer), isNotNull(db_.arsivlendiAt)))).map((x) => [x.id, x.an!.getTime()]));
      const geriGelen: { id: number; arsiv: number }[] = [];
      for (const id of new Set(p.secilen.map((x) => x[1]))) {
        if (c.kayitli.some((x) => x.id === id && x.arsiv) && !geriGelir(p, id)) {
          gercekId.set(id, id);
          continue;
        }
        // Kayıtlı bölüm kimliğiyle: aynı sayılan iki addan ("Alti", "Altı") öbürüne geçmesin
        const [r] = id > 0 ? await secilenleriAl(tx, kisi, sube.id, yer, [id]) : [await bolumBulYaDaEkle(tx, kisi, sube.id, yer, adOf.get(id)!)];
        gercekId.set(id, r.id);
        adOf.set(r.id, r.ad);
        if (arsivAni.has(r.id)) geriGelen.push({ id: r.id, arsiv: arsivAni.get(r.id)! });
      }
      const secilen = p.secilen.map(([belge, bolum]) => ({ belge, bolum: gercekId.get(bolum)! }));
      const an = new Date(Math.max((await siradakiAn(tx, sube.id)).getTime(), ...p.urunler.map((x) => x.son + 1)));
      const bakildi = new Map<number, number>();
      for (const x of secilen) bakildi.set(x.bolum, Math.max(bakildi.get(x.bolum) ?? 0, p.sayimlar.get(x.belge)!.bas));
      const { giren, kalan } = sigdir(yazilacak);
      const satirlar = giren.map((x) => {
        const m = malPenceresi(p.mallar.get(x.urunId) ?? [], x.son, an.getTime(), p.yerineOf(x.urunId));
        return belgeSatiri(x, { an: an.getTime(), kayitli: p.kayitli.get(x.urunId) ?? BOS, giris: m.giris, cikis: m.cikis, kimlik: gercekId });
      });
      const sb: SayimBolumleri = {
        bolumler: [...bakildi].sort((x, y) => x[0] - y[0]).map(([id, bas]) => ({ id, durum: "bitti", bakildi: bas })),
        varsayilan: null,
        yeniden: [],
        toplanan: secilen,
        cevaplar: p.cevaplar,
        onay: { kisi: kisi.id, ad: kisi.name.slice(0, KISI_ADI_EN_COK), an: an.getTime(), kez: 0 },
        ...(kalan ? { sigmayan: kalan } : {}),
        ...(geriGelen.length ? { geriGelen } : {}),
      };
      const [b] = await tx
        .insert(t)
        .values({ branchId: sube.id, tur: "sayim", durum: "kasada", ...(await yeniSurumle(tx, sube.id)), kapsam: "bolum", kapsamKategoriler: null, kapsamUrunler: [], sayimBolumleri: sb, depoId: yer, acanId: kisi.id, acildiAt: an, bitirenId: kisi.id, bittiAt: an })
        .returning();
      for (let i = 0; i < satirlar.length; i += 1000) {
        await tx.insert(sr).values(satirlar.slice(i, i + 1000).map((x) => ({ belgeId: b.id, urunId: x.urunId, sayilan: x.sayilan, ilkOkutma: an, sonOkutma: an, sayilmadi: false, bolumHesabi: x.hesap })));
      }
      // Uzun barkodlu büyük toplama belge boyunu aşabilir: sığana dek sondaki yarı ikinci toplamaya kalır
      let n = satirlar.length;
      while (n > 1 && (await kasayaSigmaz(tx, b))) {
        const yeni = Math.floor(n / 2);
        await tx.delete(sr).where(and(eq(sr.belgeId, b.id), sql`${sr.urunId} = any(${dizi(satirlar.slice(yeni, n).map((x) => x.urunId))}::int[])`));
        n = yeni;
        await tx.update(t).set({ sayimBolumleri: { ...sb, sigmayan: yazilacak.length - n } }).where(eq(t.id, b.id));
      }
      await gecmiseYaz(tx, kisi, sube.id, "Sayımlar bölümlere ayrılıp toplandı", `${belgeEtiketi(b)}: ${secilen.map((x) => `#${x.belge} → ${adOf.get(x.bolum)}`).join(", ")}; ${n} ürün`);
      return { id: b.id };
    });
  } catch (e) {
    // Yarışta ikinci basış yerin tek açık sayımına takılır
    if (!tekilIhlali(e)?.includes("acik_sayim")) throw e;
    const acik = await acikSayimOku(db, sube.id, yer);
    throw new UserError(acik ? T.acik(acik.id) : T.degisti);
  }
}

// ---------------------------------------------------------------- Onay

type Engel = NonNullable<ToplamaOnayi["engel"]>;
/** Yazılacak ürün kalmadı: kasa hiçbirini tanımıyor ya da kalan ürünlerin rakamı önizlenen değil */
type Bos = "kasada_yok" | "degisti";

/** Toplayan hâlâ yetkili mi: oturumun kuralları (src/server/auth/dal.ts), çerez olmadan */
async function yetkiliOku(db: Exec, id: number, subeId: string): Promise<StokKisisi | null> {
  const u = s.users;
  const [r] = await db
    .select({ id: u.id, name: u.name, email: u.email, role: u.role, branchId: u.branchId, active: u.active, branchScoped: u.branchScoped, branchActive: s.branches.active, branchCountry: s.branches.country, branchBusinessType: s.branches.businessType })
    .from(u)
    .leftJoin(s.branches, eq(s.branches.id, u.branchId))
    .where(eq(u.id, id));
  if (!r || !r.active || managerWithoutBranch(r) || personelSubesiKapali(r) || isRetiredRole(r.role)) return null;
  const hesap = { role: r.role, branchScoped: r.branchScoped, asil: isAnaAdmin(r) };
  const satirlar = kapsamliHesapMi(hesap) ? await kapsamSatirlari(r.id, db) : [];
  if (kapsamliHesapMi(hesap) && kapsamliYoneticiSubesiz(hesap, satirlar)) return null;
  const kisi: StokKisisi = { id: r.id, name: r.name, role: r.role, branchId: r.branchId, ...(kapsamliHesapMi(hesap) ? oturumKapsami(hesap, satirlar)! : { subeKapsami: null, anaIsletme: false }) };
  return can(kisi.role, "stok.onay") && magazayiGorur(kisi, subeId) ? kisi : null;
}

/** Bölümlerin adedi ve kasanın defteri: planın yazılanla aynı olması gereken kısmı */
const rakamlar = (d: ToplananUrun["durum"]) => JSON.stringify([d.kitap, yerToplami(d), [...d.bolumler].sort((x, y) => x[0] - y[0]).map((x) => [x[0], x[1]])]);

/**
 * Kasanın yanıtından sonra satırların son hali. Plan toplandığı ana göre yeniden kurulur. Rakamı önizlenen olmayan ürün (eski bir
 * sayımın geç "uygulandı"sı, sonradan görünen fiş), kasanın tanımadığı ve farkı yazılamayan ürün dışarıda kalır; öbürleri yazılır.
 * Onaylanan rakamdan başkası hiç yazılmaz
 */
async function satirlariKesinlestir(tx: Tx, b: Belge): Promise<{ engel: Engel } | { bos: Bos } | { gecmis: string }> {
  if (!toplamaMi(b) || !b.bittiAt) return { engel: "degisti" };
  const { toplanan, cevaplar } = b.sayimBolumleri;
  if (b.egitim !== false) return { engel: "deneme" };
  const an = b.bittiAt.getTime();
  await yeriKilitle(tx, b.branchId, b.depoId);
  const p = await planKur(
    tx,
    b.branchId,
    b.depoId,
    new Map(toplanan.map((x) => [x.belge, x.bolum])),
    cevaplarinGirdisi(cevaplar),
    { an, haric: b.id },
  );
  const satirlar = await tx.select({ urunId: sr.urunId, kasadaYok: sr.kasadaYok, hesap: sr.bolumHesabi }).from(sr).where(eq(sr.belgeId, b.id));
  const plan = new Map(p.urunler.map((x) => [x.urunId, x]));
  let [giden, artan, azalan, girmeyen] = [0, 0, 0, 0];
  const son = satirlar.map((r) => {
    const x = plan.get(r.urunId);
    if (!x || rakamlar(x.durum) !== rakamlar(r.hesap!.yer!.durum)) {
      girmeyen++;
      return { u: r.urunId, k: "ret", f: null, b: null, h: r.hesap! };
    }
    const m = malPenceresi(p.mallar.get(r.urunId) ?? [], x.son, an, p.yerineOf(r.urunId));
    const y = belgeSatiri(x, { an, kayitli: p.kayitli.get(r.urunId) ?? BOS, giris: m.giris, cikis: m.cikis, kimlik: BOS });
    const hesap: BolumHesabi = { ...y.hesap, beklenen: r.hesap!.beklenen };
    const sonuc = r.kasadaYok || hesap.beklenen === null ? null : bolumSonucu(hesap);
    if (!sonuc || sonuc.durum !== "tamam" || sonuc.fark !== x.fark || !sonuc.gonderilir) {
      girmeyen++;
      return { u: r.urunId, k: "ret", f: null, b: null, h: hesap };
    }
    giden++;
    if (x.fark > 0) artan += x.fark;
    else azalan -= x.fark;
    return { u: r.urunId, k: null, f: x.fark, b: y.sayilan - x.fark, h: hesap };
  });
  if (!giden) return { bos: satirlar.every((r) => r.kasadaYok) ? "kasada_yok" : "degisti" };
  for (let i = 0; i < son.length; i += 1000) {
    await tx.execute(sql`
      update magaza_stok_belge_satirlari r set karar = x.k, fark = x.f, beklenen = x.b, bolum_hesabi = x.h
      from jsonb_to_recordset(${JSON.stringify(son.slice(i, i + 1000))}::jsonb) x(u int, k text, f int, b int, h jsonb) where r.belge_id = ${b.id} and r.urun_id = x.u`);
  }
  return { gecmis: `${toplanan.length} sayımın toplamı (${toplanan.map((x) => `#${x.belge}`).join(", ")}); ${giden} ürün (net +${artan}, ${0 - azalan})${girmeyen ? `; yazılamayan ${girmeyen} ürün` : ""}` };
}

const onayiYaz = (tx: Tx, b: Belge, onay: ToplamaOnayi) => {
  b.sayimBolumleri = { ...b.sayimBolumleri!, onay };
  return tx.update(t).set({ sayimBolumleri: b.sayimBolumleri }).where(eq(t.id, b.id));
};

/** Yazılacak ürünü kalmayan toplama kendiliğinden iptal olur: açık sayım olarak yeni sayımları durdurmaz. Stok değişmez */
async function toplamayiKapat(tx: Tx, kim: { id: number | null; name: string }, b: Belge, bos: Bos): Promise<void> {
  await geriGelenleriArsivle(tx, kim, b);
  await bolumSayimininYerleri(tx, kim, b);
  const an = new Date();
  const sayimBolumleri = { ...b.sayimBolumleri!, onay: { ...b.sayimBolumleri!.onay!, engel: bos, kapandi: true as const } };
  await tx.update(t).set({ durum: "iptal", ...(await yeniSurumle(tx, b.branchId)), iptalEdenId: kim.id, iptalAt: an, sayimBolumleri, updatedAt: an }).where(eq(t.id, b.id));
  await gecmiseYaz(tx, kim, b.branchId, "Sayımların toplaması kapandı", `${belgeEtiketi(b)}: ${bos === "kasada_yok" ? "kasa ürünlerin hiçbirini tanımıyor" : "ürünlerin rakamları toplandıktan sonra değişti ya da yazılamıyor"}; stok değişmedi`);
}

/**
 * Kasa toplamanın beklediği adetlerini bildirince (`kasaSonucuYaz`, aynı işlemde) toplayanın önizlemedeki onayı geçer. Geçmezse belge
 * nedeniyle "Onay bekliyor"da kalır (`onay.engel`): kasanın yanıtı her durumda yazılır. Kasa onayı iki kez geri çevirdiyse kişi bakar.
 * Yazılacak ürün kalmadıysa belge kapanır
 */
export async function toplamayiOnayla(tx: Tx, b: Belge): Promise<void> {
  if (!toplamaMi(b)) return;
  const { engel: _eski, ...onay } = b.sayimBolumleri.onay;
  void _eski;
  let engel: Engel | null = null;
  let bos: Bos | null = null;
  try {
    await tx.transaction(async (ic) => {
      const dur = (x: Engel): never => {
        engel = x;
        throw new UserError(x);
      };
      if (b.egitim !== false) return dur("deneme");
      if (onay.kez >= 2) return dur("iki_kez");
      const kisi = await yetkiliOku(ic, onay.kisi, b.branchId);
      if (!kisi) return dur("kisi");
      const r = await satirlariKesinlestir(ic, b);
      if ("engel" in r) return dur(r.engel);
      if ("bos" in r) return void (bos = r.bos);
      await onayiYaz(ic, b, { ...onay, kez: onay.kez + 1 });
      await onaylandiYaz(ic, kisi, b, "onaylandi", "degistirme", `${r.gecmis}; önizlemede verilen onayla`);
    });
  } catch (e) {
    if (!engel) console.error(`[stok belgesi] toplama ${b.id} onaylanamadı:`, gunlukHatasi(e));
    await onayiYaz(tx, b, { ...onay, engel: engel ?? "degisti" });
  }
  if (bos) await toplamayiKapat(tx, KASA, b, bos);
}

/**
 * Kendiliğinden geçmeyen toplamanın elle onayı (`sayimiOnayla`; kilitler onda): aynı denetim, basan kişinin adına. Yazılacak ürün
 * kalmadıysa belge kapanır, `hata` bunu söyler (yazım kalır)
 */
export async function toplamaOnayiniHazirla(tx: Tx, b: Belge, kisi: StokKisisi): Promise<{ gecmis: string } | { hata: string }> {
  if (b.egitim) throw new UserError(magazaHata.tr.belge.bolumSayimi.denemeSonucu);
  const r = await satirlariKesinlestir(tx, b);
  if ("engel" in r) throw new UserError(r.engel === "deneme" ? magazaHata.tr.belge.bolumSayimi.denemeSonucu : T.onayDegisti);
  if ("gecmis" in r) return r;
  await toplamayiKapat(tx, kisi, b, r.bos);
  return { hata: T.kapandi };
}

// ---------------------------------------------------------------- Geç gelen uygulama

/**
 * Geri çekilen toplamayı kasa önceden uygulamış (`kasaUygulandiYaz`, kilitleri onda). Arkasından, onu yazılmamış sayan yeni bir
 * toplama onaylandıysa stok iki kez düzeltilmiştir: belgeye yazılır, ekranlar söyler. Dönen cümle geçmiş için
 */
export async function gecUygulananiIsaretle(tx: Tx, b: Belge): Promise<string> {
  const [yeni] = await tx
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), yerde(t.depoId, b.depoId), sql`${t.sayimBolumleri}->'toplanan' is not null`, sql`${t.id} > ${b.id}`, inArray(t.durum, ["onaylandi", "uygulandi"]), sql`${t.egitim} is not true`))
    .orderBy(desc(t.id))
    .limit(1);
  if (!yeni) return "yeniden toplayın";
  await onayiYaz(tx, b, { ...b.sayimBolumleri!.onay!, gec: yeni.id });
  return `arada #${yeni.id} toplaması onaylandığı için stok iki kez düzeltilmiş olabilir, sayımları yeniden toplayın`;
}

/** Yerlerin, kasanın geç bildirdiği toplama yüzünden iki kez düzeltilmiş olabilecek stoğu; sonraki toplama ya da "Sıfırla" denen tam sayım kapatır */
export async function gecUygulananToplamalar(db: Exec, subeId: string): Promise<{ id: number; yeni: number; yer: Yer }[]> {
  const rows = (await db.execute(sql`
    select g.id, g.depo_id yer, (g.sayim_bolumleri->'onay'->>'gec')::int yeni from magaza_stok_belgeleri g
    where g.branch_id = ${subeId} and g.tur = 'sayim' and g.durum = 'uygulandi' and g.sayim_bolumleri->'onay'->'gec' is not null and not exists (
      select 1 from magaza_stok_belgeleri m where m.branch_id = g.branch_id and m.depo_id is not distinct from g.depo_id and m.tur = 'sayim' and m.egitim is not true and m.id > (g.sayim_bolumleri->'onay'->>'gec')::int
        and ((m.sayim_bolumleri->'toplanan' is not null and m.durum in ('kasada', 'incelemede', 'onaylandi', 'uygulandi')) or (m.sayim_bolumleri is null and m.kapsam = 'tam' and m.durum = 'uygulandi' and m.sayilmayanlar = 'sifirla'))
    ) order by g.id`)) as unknown as { id: number; yer: number | null; yeni: number }[];
  return rows.map((x) => ({ id: x.id, yeni: Number(x.yeni), yer: x.yer }));
}

// ---------------------------------------------------------------- Belgenin ekranı

export interface ToplamaBilgisi {
  /** Belge sırasıyla, bölümünün bugünkü adıyla */
  sayimlar: { id: number; bolum: string }[];
  engel?: Engel;
  /** Yazılacak ürünü kalmadığı için kendiliğinden kapandı; nedeni `engel` */
  kapandi?: true;
  /** Onaylanırken dışarıda kalan ürün: listede "Yazılmadı" */
  yazilmayan?: number;
  /** Sığmayan ürün */
  kalan?: number;
  /** Bu ya da geri çekilen önceki toplama (numarası) kasada ikisi birden uygulandı: stok iki kez düzeltilmiş olabilir */
  gec?: number;
}

/** Toplama belgesinin durum ekranı: toplanan sayımlar, varsa kendiliğinden onaylanmama nedeni */
export async function toplamaBilgisi(db: Exec, b: Belge): Promise<ToplamaBilgisi | null> {
  if (!toplamaMi(b)) return null;
  const { toplanan, onay, sigmayan } = b.sayimBolumleri;
  const adOf = new Map((await depolarinBolumleri(db, b.branchId, [b.depoId])).map((x) => [x.id, x.ad]));
  const gec = b.durum === "uygulandi" || b.durum === "onaylandi" ? (await gecUygulananToplamalar(db, b.branchId)).find((x) => x.id === b.id || x.yeni === b.id)?.id : undefined;
  const yazilmayan = b.durum === "onaylandi" || b.durum === "uygulandi" ? await db.$count(sr, and(eq(sr.belgeId, b.id), eq(sr.karar, "ret"))) : 0;
  return {
    sayimlar: toplanan.map((x) => ({ id: x.belge, bolum: adOf.get(x.bolum) ?? "" })),
    ...(b.durum === "incelemede" ? { engel: onay.engel ?? "degisti" } : onay.kapandi && b.durum === "iptal" ? { engel: onay.engel, kapandi: true as const } : {}),
    ...(yazilmayan ? { yazilmayan } : {}),
    ...(sigmayan ? { kalan: sigmayan } : {}),
    ...(gec === undefined ? {} : { gec }),
  };
}

/** Toplama satırının listedeki rakamları: bölümler + sonra çıkan ve gelen = toplam; yazılmayan ya da yanıtı gelmemiş satırda null */
export interface ToplamaSatirRakami {
  bolumler: [ad: string, adet: number][];
  sonra: number | null;
  toplam: number | null;
}
export function toplamaSatirRakami(h: BolumHesabi, yazilir: boolean, adOf: ReadonlyMap<number, string>): ToplamaSatirRakami & { fark: number | null } {
  const bolumler = h.yer!.durum.bolumler.map(([id, n]): [string, number] => [adOf.get(id) ?? "", n]);
  const r = yazilir ? bolumSonucu(h) : null;
  if (r?.durum !== "tamam") return { bolumler, sonra: null, toplam: null, fark: null };
  return { bolumler, toplam: r.toplam, sonra: r.toplam - bolumler.reduce((a, x) => a + x[1], 0), fark: r.fark };
}
