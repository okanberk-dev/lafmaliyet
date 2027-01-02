import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, not, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { ZodError } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { tumuMu } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { barkodDenkleri, denkBul } from "@/lib/gs1";
import { SAYAN_TAZE_MS, type BirlikteSayan, type YerinAcikSayimi } from "@/lib/perakende/birlikte-sayim";
import { magazaHata } from "@/lib/perakende/hata-metin";
import type { BelgeDurumYaniti } from "@/lib/perakende/kasa-bekleme";
import { denetimKarakteriVar, kategoriOnekiTutar, KATEGORI_AYRACI, likeKacis, niteliklerOzeti, type UrunNiteligi } from "@/lib/perakende/katalog";
import { magazaEsanlamlari } from "@/lib/perakende/magaza-arama";
import {
  acilisaCevirmeHatasi,
  acilisUyarisiGerekir,
  acmaIslemiSemasi,
  ADETLI_BIRIMLER,
  adetleSayilir,
  BARKOD_EN_COK,
  BELGE_KAPALI,
  BELGE_SATIR_EN_COK,
  BELGE_TURLERI,
  belgeAcmaSemasi,
  belgeNoAnahtari,
  belgeSemaHatasi,
  ACIK_SAYIM_DURUMLARI,
  type AcikSayimDurumu,
  DURUM_ADI,
  eylemYetkisi,
  gecis,
  GECISLER,
  ilkDurum,
  KASA_DURUM_NEDENLERI,
  kasayaGider,
  KISI_ADI_EN_COK,
  nedenSemasi,
  OKUTMA_RED_NEDENLERI,
  okutmaBarkodu,
  okutmaGonderimiSemasi,
  okutmaKabulu,
  olayAni,
  satirOzeti,
  SATIR_TOPLAM_EN_COK,
  SAYILMAYANLAR_KARARLARI,
  TUR_ADI,
  UYGULANMAMA_NEDENLERI,
  YENIDEN_HESAP_NEDENLERI,
  type BelgeAcmaGirdisi,
  type BelgeDurumu,
  type BelgeEylemi,
  type BelgeTuru,
  type EslesmeSonucu,
  type KasaDurumNedeni,
  type OkutmaGonderimiGirdisi,
  type OkutmaRedNedeni,
  type SayilmayanlarKarari,
} from "@/lib/perakende/stok-belgesi";
import type { KasadaYok } from "@/lib/perakende/kasada-yok";
import { ayniBelgeNolar, FIS_TURLERI, tamamlamaEngelleri, tamamlamaEngeliMetni, tamamlamaOzeti, type FisTuru, type TamamlamaEngeli, type TamamlamaSatiri } from "@/lib/perakende/mal-kabul";
import { bakiyeEski, kiyasAni, ozetAnlariOku, ozetinAni, type OzetAnlari } from "@/lib/perakende/stok-ani";
import { okutmaParcalari } from "@/lib/perakende/bolunen-okutma";
import { yazilmayanBul, yazilmayanCikar, yazilmayanEkle, yazilmayanVar, type BelgedekiAsil } from "@/lib/perakende/yazilmayan-okutma";
import type { YabanciStokCikisi } from "@/lib/muhasebe/yabanci-aylik";
import type { MagazaGunu } from "@/lib/perakende/magaza-gunu";
import {
  dosyaCihaziMi,
  DOSYA_CIHAZ_ONEKI,
  DUZELTME_CIHAZ_ONEKI,
  ACILIS_DUZE_DONDU,
  BELGE_DEGISTI,
  farkDegeri,
  bilinmeyenKodOzeti,
  farkOzeti,
  farkSatirDegeri,
  hicbiriKasadaYok,
  ikiKezSayilmisOlabilir,
  noktaSuzgeciMi,
  onayaGirer,
  sifirlamayaGirer,
  surumTutar,
  YENIDEN_CIHAZ_ONEKI,
  type BilinmeyenKodlar,
  type FarkDegeri,
  type FarkOzeti,
  type FarkSatirDegeri,
  type FarkSuzgeci,
  type OnaySatiri,
  type SayimCihazi,
  type SuzgecSayilari,
  type BilinmeyenHali,
} from "@/lib/perakende/sayim-onay";
import { sayimSecilir } from "@/lib/perakende/sayim-topla";
import { gerekenIsaretler, isaretKaydi, isaretlerTamam, kasaBekleniyor, type BitirNoktalari, type OnayNoktalari, type OncekiKayit } from "@/lib/perakende/onay-noktalari";
import { yanitBekleyen } from "@/lib/perakende/sayim-belgeleri";
import { gorunenStokKodu, stokKoduAnahtari, StokKoduEslemesi, type SozlukSatiri } from "@/lib/perakende/sayim-sozluk";
import { KOR_SAYIM_DURUMLARI, stokGizli, type AcikSayimKapsami } from "@/lib/perakende/urun-ekrani";
import { BOLUM_YOK, bolumdenAliyorMu, bolumKimligiMi, bosalacakBolumler, okutmaBolumuSemasi, okutmaYeri, yeniBolumAlirMi, type OkutmaBolumuSecimi } from "@/lib/perakende/depo-bolumu";
import { DEPO_KAPALI, depoBakiyeleriOku, kaynakFazlalari, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { DEPO_KASA_ESKI, depoSeviyede, bugunkuKasalar, gunlukHatasi, KASA_KISI_ADI, KASA_OLAY_PARCASI, kasaDevirli, kasaStokAnlarKey, kasaStokDurumu, kasaStokKey, kasaStokKimlikKey, kasaStokUyarisi, NUMUNE_KASA_ESKI, numuneSeviyede, type KasaStokDurumu } from "@/lib/perakende/stok-kasa";
import { todayTR } from "@/lib/reminders";
import { can, isAdmin, type Capability } from "@/lib/roles";
import { isTuruOf } from "@/lib/sube-tipi";
import { currentVia } from "@/server/activity-via";
import { readKasaKaydi } from "@/server/asilpos/kasa-durumu";
import { getDb, schema as s, type DB } from "@/server/db";
import type { YazilmayanCihaz } from "@/server/db/schema/perakende";
import { UserError } from "@/server/user-error";

import { magazaAzSayisi } from "./az-kalan-haberi";
import { belgeninDuzeltmeleri, type DuzeltmeSatiri } from "./barkod-duzeltme";
import { yerinBekleyenleri } from "./bekleyen-belge";
import {
  bitisEngeli,
  bolumleriEsitle,
  bolumOnayiniHazirla,
  bolumSatirlariniKur,
  bolumSayimiAcilir,
  bolumSayimiMi,
  bolumSayimininYerleri,
  bolumSonucunuYaz,
  eskiOkutmalariGeriAl,
  geriCekileniSayimdanCikar,
  reddiKaydet,
  sayilanBolumleriOku,
  sayimBolumAdetleri,
  sayimBolumAdlari,
  okutulanlariSayimaKat,
  secilenBolumler,
  toplamaDegil,
  toplamaMi,
  type BolumOnayGirdisi,
} from "./bolum-sayimi";
import type { BolumAdedi, BolumHesabi, SayilanBolumler } from "@/lib/perakende/bolum-sayimi";
import { belgeBolumOkutmalari, belgeBolumOzeti, bolumBakiyeleri, bolumBulYaDaEkle, bolumlereAyir, bolumStoklari, depolarinBolumleri, geriGelenleriArsivle, okutmaBolumleri, sayilanAni, secilenBolum, type BelgeBolumleri } from "./depo-bolumu";
import { geriArsivlenenOku } from "./geri-arsivlenen";
import { belgeDepolariniKilitle, depoAdlari } from "./ic-depo";
import { bekleyenlerinKasadaYoklari, tamamlarkenKasadaYoklar } from "./kasada-yok";
import { maliyetGorur } from "./katalog";
import { magazayiGorur, type MagazaKisisi } from "./kisi";
import { bitirNoktalari, onayNoktalariOku } from "./onay-noktalari";
import { sifirlamaRakamlari, sifirlamayiYaz, yanitlariTazele } from "./sayim-belgeleri";
import { rafIsaretiniOynat } from "./raf-yeri";
import { gecUygulananiIsaretle, toplamaBilgisi, toplamaOnayiniHazirla, toplamaSatirRakami, toplamayiOnayla, type ToplamaBilgisi, type ToplamaSatirRakami } from "./sayim-topla";
import { kasayaSigmaz } from "./stok-kasa-cikti";
import { ayrilanlarEskidi, hareketliUrunleriAyir, okunanFark } from "./tam-sayim";
import { adAramasi } from "./urun-arama";
import { magazaKilidi, yeriKilitle } from "./yer";

/**
 * Mağaza stok belgesinin veri katmanı (KP-46a; docs/MAGAZA-STOK.md, sözleşme docs/MAGAZA-STOK-SOZLESME.md): belge açma, okutma
 * olaylarını toplu ve tekrarsız yazma, elle adet düzeltme (geri al + yeni olay), sayımı bitirme, mal kabulü ve çıkışı
 * tamamlama, saymaya devam, onay (sayılmayanlar kararı zorunlu), iptal, geri çekme, liste ve tek belge. Kasanın bildirimlerinin
 * belgeye yazımı da burada (sonuç, durum, uygulandı); imzalı uçları KP-46b yazar. Kafenin tablolarına dokunmaz; kafenin
 * okuyucuları da bu dosyayı ve tabloları okumaz (tests/stok-belgesi.test.ts tarar).
 *
 * Kapı her çağrıda: kişinin yeteneği (`stok.say`, yetkili işlerde `stok.onay`; src/lib/roles.ts), şubesiz personel ve müdür
 * reddedilir; şube kapsamı "Tümü" olamaz, şube perakende ve stok özelliği açık olmalı (kapalı şubede yalnız okunur). Mağaza
 * eylemleri şubeyi BELGEDEN alır, istemcinin şubesine güvenmez; müdür ve personel yalnız kendi şubesinin belgesine erişir:
 * başka şubenin belgesi kimliği bilinse de "Belge bulunamadı". Kişi oturumdan gelir (sunucu eylemi `requireCan`'ın döndürdüğü
 * kullanıcıyı verir).
 *
 * Kör sayım: beklenen miktar, fark, hareket ve sayılmayan ürünler yalnız `stok.onay` sahibinin yanıtında; sayanın yanıtında
 * anahtar hiç yoktur.
 *
 * Her yazım tek veritabanı işlemidir: şubenin satırı paylaşımlı kilitle okunur ve iş türü, açıklık, stok özelliği yeniden
 * denetlenir (şube profilinin kilidiyle yarışmasın), belge satırı `for update` ile kilitlenir (eşzamanlı iki onay ya da onay
 * ile okutma sırayla işler, ikincisi birincinin sonucunu görür), sürüm şube başına danışma kilidiyle alınır (iki belgenin
 * sürümü aynı anda değişse de şubenin işareti her değişiklikte farklı ve artan kalır), işlem geçmişi satırı aynı işlemde
 * yazılır.
 */

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Exec = DB | Tx;
export type Belge = typeof s.magazaStokBelgeleri.$inferSelect;

/** Belgeye erişen kişi: oturumun kullanıcısı (src/server/perakende/kisi.ts) */
export type StokKisisi = MagazaKisisi;

// ---------------------------------------------------------------- Metinler (kullanıcıya gider)

export const STOK_YETKI_YOK = magazaHata.tr.belge.yetkiYok;
export const STOK_ONAY_YOK = magazaHata.tr.belge.onayYok;
export const STOK_SUBESIZ = magazaHata.tr.belge.subesiz;
export const STOK_TUMU = magazaHata.tr.belge.tumu;
export const STOK_PERAKENDE_DEGIL = magazaHata.tr.belge.perakendeDegil;
export const STOK_KAPALI = magazaHata.tr.ortak.stokKapali;
export const STOK_SUBE_KAPALI = magazaHata.tr.belge.subeKapali;
export const STOK_BASKA_SUBE = magazaHata.tr.belge.baskaSube;
export const BELGE_YOK = magazaHata.tr.belge.yok;
export const ACIK_SAYIM_VAR = magazaHata.tr.belge.acikSayimVar;
export const ACILIS_YETKI_YOK = magazaHata.tr.belge.acilis.yetki;
export const ACILIS_UYGULANMIS = magazaHata.tr.belge.acilis.uygulanmis;
/** Başka yerin sayımı önce uygulanırsa açılış sayımı ilk sayım olmaktan çıkar: ikisi aynı anda açık durmaz */
export const ACILIS_TEK = magazaHata.tr.belge.acilis.tek;
const SUBE_YOK = magazaHata.tr.ortak.subeYok;
/** Satış alanının işlem geçmişindeki adı (boş yer) */
const MAGAZA_YERI = "Mağaza";
const KAPALI_BELGEYE_OKUTMA = "Kapalı stok belgesine okutma geldi";
const KAYITTAKI_OKUTMALAR = "okutma yazılmadı, barkodları ve adetleri belgenin sayfasında";

// ---------------------------------------------------------------- Kapı

export interface StokSubesi {
  id: string;
  name: string;
  kind: "fiziksel" | "online";
  active: boolean;
  businessType: string;
  features: string[];
}

const SUBE_ALANLARI = {
  id: s.branches.id,
  name: s.branches.name,
  kind: s.branches.kind,
  active: s.branches.active,
  businessType: s.branches.businessType,
  features: s.branches.features,
};

/** Belge kimliği veritabanının sınırında mı; değilse belge yoktur */
function kimlikGecerli(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= 2_147_483_647;
}

/** Kişinin yeteneği ve şubesi: yeteneği yoksa ya da yönetici olmayıp şubesi yoksa red */
export function kisiKapisi(kisi: StokKisisi, cap: Capability): void {
  if (!can(kisi.role, "stok.say")) throw new UserError(STOK_YETKI_YOK);
  if (!can(kisi.role, cap)) throw new UserError(STOK_ONAY_YOK);
  // yönetici-kapsamı: muaf şubesiz personelin kuralı; sınırlı yöneticinin hep açık şubesi var (oturum)
  if (!isAdmin(kisi.role) && !kisi.branchId) throw new UserError(STOK_SUBESIZ);
}

/** Şubenin mağaza kuralları: perakende, stok açık; yazımda şube açık */
function subeKurali(b: StokSubesi, yazim: boolean): void {
  if (isTuruOf(b.businessType) !== "perakende") throw new UserError(STOK_PERAKENDE_DEGIL);
  if (!hasFeature(b, "stok")) throw new UserError(STOK_KAPALI);
  if (yazim && !b.active) throw new UserError(STOK_SUBE_KAPALI);
}

async function subeOku(db: Exec, id: string): Promise<StokSubesi | null> {
  const [b] = await db.select(SUBE_ALANLARI).from(s.branches).where(eq(s.branches.id, id));
  return b ?? null;
}

/** Şube kapısı (açma ve liste): "Tümü" ve geçersiz kimlik red, müdür ve personel yalnız kendi şubesi, sınırlı yönetici şubeleri */
export async function subeKapisi(db: Exec, kisi: StokKisisi, subeId: unknown, yazim: boolean): Promise<StokSubesi> {
  if (!subeId || (typeof subeId === "string" && tumuMu(subeId))) throw new UserError(STOK_TUMU);
  if (typeof subeId !== "string" || denetimKarakteriVar(subeId) || subeId.length > 64) throw new UserError(SUBE_YOK);
  if (!magazayiGorur(kisi, subeId)) throw new UserError(STOK_BASKA_SUBE);
  const sube = await subeOku(db, subeId);
  if (!sube) throw new UserError(SUBE_YOK);
  subeKurali(sube, yazim);
  return sube;
}

/**
 * Belge kapısı: belgeyi okur, şubeyi BELGEDEN alır. Müdür, personel ve şubelerle sınırlı yönetici başka şubenin belgesini
 * kimliğiyle de alamaz: yanıt belgesi hiç olmayanla aynı ("Belge bulunamadı")
 */
export async function belgeKapisi(db: Exec, kisi: StokKisisi, belgeId: unknown, yazim: boolean): Promise<{ belge: Belge; sube: StokSubesi }> {
  if (!kimlikGecerli(belgeId)) throw new UserError(BELGE_YOK);
  const [belge] = await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, belgeId));
  if (!belge) throw new UserError(BELGE_YOK);
  if (!magazayiGorur(kisi, belge.branchId)) throw new UserError(BELGE_YOK);
  const sube = await subeOku(db, belge.branchId);
  if (!sube) throw new UserError(BELGE_YOK);
  subeKurali(sube, yazim);
  return { belge, sube };
}

/**
 * Yazım işleminin içinde şubenin satırı paylaşımlı kilitle (`for share`): şube profilinin düzenlemesi
 * (src/server/actions/branches.ts updateBranch) aynı satırı `for update` ile kilitleyip stok belgesine bakar. İş türü kafeye
 * dönerken belge aynı anda açılamaz; kurallar güncel satırla yeniden denetlenir. `update`: yalnız depo eklemede (iç depoların
 * sayı sınırı iki eşzamanlı eklemede de aşılmasın; src/server/perakende/ic-depo.ts)
 */
export async function subeKilitle(tx: Tx, subeId: string, kilit: "share" | "update" = "share"): Promise<StokSubesi> {
  const [b] = await tx.select(SUBE_ALANLARI).from(s.branches).where(eq(s.branches.id, subeId)).for(kilit);
  if (!b) throw new UserError(SUBE_YOK);
  subeKurali(b, true);
  return b;
}

/**
 * Şubede kasanın bildirimleri, belgenin geri çekilmesi ve sayımın onayı sırayla yazılır: sayımın yanıtı ve onayı, o anda yazılan
 * "uygulandı" haberini ya da geri çekmeyi atlamaz (tam-sayim.ts, sayım sürerken gelen mal). Kilit sırası: şube → bu kilit → belge
 */
export const bildirimSirasi = (tx: Tx, subeId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stok-kasa-bildirimi:${subeId}`}))`);

/**
 * Sırası gelen yazımın anı: panelin saati, ama şubede ondan önce yazılmış anlardan her zaman sonra. Panelin sunucularının saatleri
 * farklı olabilir; hangisinin önce yazıldığı yalnız saatten okunsaydı sayım eski yanıtla onaylanabilirdi (`ayrilanlarEskidi`).
 * `bildirimSirasi` ya da şubenin `no key update` kilidi tutulurken çağrılır
 */
export async function siradakiAn(tx: Tx, subeId: string): Promise<Date> {
  const t = s.magazaStokBelgeleri;
  const [r] = await tx
    .select({ son: sql<string | null>`extract(epoch from date_trunc('milliseconds', max(greatest(${t.sonucAt}, ${t.geriCekildiAt}, case when ${t.durum} in ('uygulandi', 'geri_cekildi') then ${t.updatedAt} end)))) * 1000` })
    .from(t)
    .where(eq(t.branchId, subeId));
  return new Date(Math.max(Date.now(), r?.son == null ? 0 : Math.round(Number(r.son)) + 1));
}

/** Silinmemiş sayımın sütunları: geri alma ve kasanın geç gelen "uygulandı"sı yazar */
export const SILINMEDI = { silindiAt: null, silenId: null, silenAdi: null } as const;

/** Belgenin satırı kilitli (aynı belgeye eşzamanlı iki yazım sırayla işler) */
export async function belgeKilitle(tx: Tx, belgeId: number, subeId: string): Promise<Belge> {
  const [b] = await tx
    .select()
    .from(s.magazaStokBelgeleri)
    .where(and(eq(s.magazaStokBelgeleri.id, belgeId), eq(s.magazaStokBelgeleri.branchId, subeId)))
    .for("update");
  if (!b) throw new UserError(BELGE_YOK);
  return b;
}

/** Belge bir yere (iç depo) bağlı mı: transfer ya da depolu mal kabul, çıkış, sayım */
function depoluMu(b: Pick<Belge, "tur" | "depoId" | "hedefDepoId">): boolean {
  return b.tur === "transfer" || b.depoId != null || b.hedefDepoId != null;
}

/**
 * Depolu belgenin yazım kapısı (işlemin içinde, belge satırından sonra): İç depolar o arada kapatıldıysa `DEPO_KAPALI` (depolar
 * ve depolu belgeler durur; iptal ve geri çekme açık kalır), depolar yeniden paylaşımlı kilitlenir (arada arşivlenen depo
 * durdurur: `DEPO_ARSIVDE`). Depo adlarını döner; Mağaza'daki belgede boş ve sorgusuz
 */
export async function depoluBelgeKapisi(tx: Tx, sube: StokSubesi, b: Belge): Promise<Map<number, string>> {
  if (!depoluMu(b)) return new Map();
  if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  return belgeDepolariniKilitle(tx, b.branchId, [b.depoId, b.hedefDepoId]);
}

/**
 * Şubenin yeni sürümü: şube başına danışma kilidi (işlem sonuna dek) altında belgelerin en büyük sürümü + 1. Kilit
 * olmasaydı iki işlem aynı değeri alabilir ya da küçük değer büyükten sonra kaydedilebilirdi; kasa işareti "işlendi"
 * saydıktan sonra gelen değişikliği kaçırırdı. Kilit her zaman işlemin son kilidi olarak alınır (kilit sırası şube satırı →
 * belge satırı → danışma kilidi)
 */
async function yeniSurum(tx: Tx, subeId: string): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(4601, hashtext(${subeId}))`);
  const [r] = await tx
    .select({ n: sql<number>`coalesce(max(${s.magazaStokBelgeleri.surum}), 0)::int` })
    .from(s.magazaStokBelgeleri)
    .where(eq(s.magazaStokBelgeleri.branchId, subeId));
  return Number(r?.n ?? 0) + 1;
}

/** Kasanın son "bekliyor" bildirimi boş: bildirim belgenin o sürümünündür (sözleşme › Panelde: "sürüm değişince silinir") */
const KASA_DURUMU_YOK = { kasaDurumNeden: null, kasaDurumSayi: null, kasaDurumAt: null } as const;

/**
 * Belgenin yeni sürümünün alanları: sürüm ve boşalan kasa durumu. Sürümü değiştiren her yazım bunu kullanır; böylece eski
 * sürüme gelmiş "Kasa bekliyor" yeni sürümde (iptal, geri çekme, onay, tamamlama, devam, geç okutma) görünmez
 */
export async function yeniSurumle(tx: Tx, subeId: string): Promise<{ surum: number } & typeof KASA_DURUMU_YOK> {
  return { surum: await yeniSurum(tx, subeId), ...KASA_DURUMU_YOK };
}

/** Satırlarında güncel satış birimi adetle sayılmayan (metre, kilo) ürün: ilkinin adı ya da null. Kasanın sonucu girmez */
export async function kesirliUrun(tx: Exec, belgeId: number): Promise<string | null> {
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const [r] = await tx
    .select({ ad: u.ad })
    .from(sr)
    .innerJoin(u, eq(u.id, sr.urunId))
    .where(and(eq(sr.belgeId, belgeId), eq(sr.sayilmadi, false), eq(sr.kasadaYok, false), sql`${sr.karar} is distinct from 'ret'`, sql`${u.satisBirimi} not in (${sql.join(ADETLI_BIRIMLER.map((x) => sql`${x}`), sql`, `)})`))
    .orderBy(asc(sr.urunId))
    .limit(1);
  return r?.ad ?? null;
}

function girdiOku<T>(sonuc: { success: true; data: T } | { success: false; error: ZodError }): T {
  if (!sonuc.success) throw new UserError(belgeSemaHatasi(sonuc.error));
  return sonuc.data;
}

/** Belgenin işlem geçmişindeki adı: "Sayım #12" */
export function belgeEtiketi(b: Pick<Belge, "id" | "tur">): string {
  return `${TUR_ADI[b.tur as BelgeTuru]} #${b.id}`;
}

export async function gecmiseYaz(tx: Exec, kim: { id: number | null; name: string }, subeId: string, action: string, detail: string): Promise<void> {
  await tx.insert(s.activityLog).values({ userName: kim.name, userId: kim.id, action, detail: detail.slice(0, 500), via: currentVia(), branchId: subeId });
}

/**
 * Eylemin geçişi ve yetkisi: izinli değilse doğal cümle. Ekran belgenin gördüğü sürümünü verirse (KP-48b) ve belge o arada
 * değiştiyse "Belge değişti, yeniden yükleyin": çift tıklama ve iki yetkilinin aynı anda onayı tek sonuç verir (belge satırı
 * kilitli okunur; ikinci istek birincinin yazdığı yeni sürümü görür)
 */
export function gecisDenetle(kisi: StokKisisi, eylem: BelgeEylemi, b: Belge, surum?: number | null): { hedef: BelgeDurumu; surum: boolean } {
  const cap = eylemYetkisi(eylem, b.tur as BelgeTuru);
  if (cap) kisiKapisi(kisi, cap);
  if (!surumTutar(surum, b.surum)) throw new UserError(BELGE_DEGISTI);
  const g = gecis(eylem, b.tur as BelgeTuru, b.durum as BelgeDurumu);
  if (!g.ok) throw new UserError(g.hata);
  return g;
}

/** Postgres'in tekil dizin ihlali (23505) ve dizinin adı */
export function tekilIhlali(e: unknown): string | null {
  const err = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23505") return null;
  return err?.constraint_name ?? err?.cause?.constraint_name ?? "";
}

// ---------------------------------------------------------------- Satırların kurulması

/**
 * Belgenin satırlarını olaylardan yeniden kurar (bitişte, tamamlamada, geç gelen okutmada): sayılan, ilk okutma anı (t*), son
 * okutma; kategori sayımında kapsam dışı işareti. Kasanın sonucu (beklenen, fark, sayılmayan satırlar) silinir: fark yeniden
 * hesaplanır. Satır sayısını döner (bölüm sayımında okutulan ürün sayısını; satırları ./bolum-sayimi.ts kurar)
 */
async function satirlariKur(tx: Tx, b: Belge): Promise<number> {
  if (bolumSayimiMi(b)) return (await bolumSatirlariniKur(tx, b)).okutulan;
  const olaylar = await tx
    .select({ id: s.magazaStokOkutmalari.id, urunId: s.magazaStokOkutmalari.urunId, adet: s.magazaStokOkutmalari.adet, zaman: s.magazaStokOkutmalari.zaman, geriAlinan: s.magazaStokOkutmalari.geriAlinan })
    .from(s.magazaStokOkutmalari)
    .where(eq(s.magazaStokOkutmalari.belgeId, b.id));
  const ozet = satirOzeti(olaylar);
  await tx.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, b.id));
  if (!ozet.length) return 0;
  const kategoriler = b.tur === "sayim" && b.kapsam === "bolum" ? (b.kapsamKategoriler ?? []) : null;
  const yollar = new Map<number, string | null>();
  if (kategoriler) {
    for (let i = 0; i < ozet.length; i += 5000) {
      const ids = ozet.slice(i, i + 5000).map((x) => x.urunId);
      for (const r of await tx.select({ id: s.perakendeUrunler.id, yol: s.perakendeUrunler.kategoriYolu }).from(s.perakendeUrunler).where(inArray(s.perakendeUrunler.id, ids))) yollar.set(r.id, r.yol);
    }
  }
  const satirlar = ozet.map((x) => ({
    belgeId: b.id,
    urunId: x.urunId,
    sayilan: Math.max(0, x.sayilan),
    ilkOkutma: x.ilkOkutma,
    sonOkutma: x.sonOkutma,
    kapsamDisi: kategoriler ? !kategoriler.some((k) => kategoriOnekiTutar(yollar.get(x.urunId) ?? null, k)) : false,
  }));
  for (let i = 0; i < satirlar.length; i += 1000) await tx.insert(s.magazaStokBelgeSatirlari).values(satirlar.slice(i, i + 1000));
  return satirlar.length;
}

/** Kategori sayımının bitiş anındaki ürünleri: kategorilerin kendisi ve altındaki arşivlenmemiş ürünler (kimliğe göre) */
async function kapsamUrunleri(tx: Tx, b: Belge): Promise<number[] | null> {
  if (b.tur !== "sayim" || b.kapsam !== "bolum") return null;
  // Bölüm sayımının ürünleri satırlarıdır: kasa sayılmayan ürün aramaz
  if (b.sayimBolumleri) return [];
  const t = s.perakendeUrunler;
  const kosul = or(...(b.kapsamKategoriler ?? []).flatMap((k) => [eq(t.kategoriYolu, k), sql`${t.kategoriYolu} like ${`${likeKacis(k)}${KATEGORI_AYRACI}%`} escape '\\'`]));
  if (!kosul) return [];
  const rows = await tx
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), isNull(t.arsivlendiAt), kosul))
    .orderBy(asc(t.id));
  return rows.map((r) => r.id);
}

/** Kasanın sonucunu belgeden siler (fark yeniden hesaplanacak): sayılmayan satırlar gider, beklenen ve fark boşalır */
export const KASA_SONUCU_YOK = { sonucAt: null, disarida: null, egitim: null, kasaDurumNeden: null, kasaDurumSayi: null, kasaDurumAt: null } as const;

/**
 * Bitirilmiş, onaylanmamış sayımın okutmaları değişti (geç gelen okutma ya da bekleyen barkodun ürüne bağlanması): satırlar
 * yeniden kurulur, belge yeni sürümle kasaya döner ve kasanın farkı silinir. Sınırı aşan ya da birimi adetten çıkmış ürünlü
 * sayım kasaya gitmez, yeniden okutmaya açılır (Bitir'in denetimi yeniden işler: "bölüm bölüm sayın", "okutmasını geri alın").
 * Bölüm sayımında yanıtı eksik kalan bölüm (sayılmadı denen bölüme gelen okutma, bölümü yazılmamış okutma) da yeniden açar.
 * `neden` işlem geçmişinin cümlesi, `action` kasaya dönen sayımın satırının adı. Denemenin devrinde saklanan onay yeni sürüme
 * taşınır (`devriTasi`)
 */
async function bitmisSayimiYenile(tx: Tx, b: Belge, hedef: BelgeDurumu, kim: { id: number | null; name: string }, an: Date, metin: { action: string; neden: string }): Promise<void> {
  let bolumEngeli: string | null = null;
  if (bolumSayimiMi(b)) {
    const donen = await bolumleriEsitle(tx, b);
    await eskiOkutmalariGeriAl(tx, b, kim, an);
    bolumEngeli = donen.length ? `sayılmadı denen bölüme okutma geldi (${donen.join(", ")})` : ((await bitisEngeli(tx, b))?.gecmis ?? null);
  }
  const guncel = { ...b, durum: hedef };
  const n = await satirlariKur(tx, guncel);
  const kesirli = n > BELGE_SATIR_EN_COK ? null : await kesirliUrun(tx, b.id);
  const engel = bolumEngeli
    ? `bitemedi: ${bolumEngeli}`
    : n > BELGE_SATIR_EN_COK
      ? `${BELGE_SATIR_EN_COK.toLocaleString("tr-TR")} ürünü aşıyor: bölüm bölüm sayın`
      : kesirli
        ? `adetle sayılmayan ürün var (${kesirli}): okutmasını geri alın`
        : (await kasayaSigmaz(tx, guncel))
          ? `${KASAYA_SIGMAZ}: bölüm bölüm sayın`
          : null;
  const yeniS = await yeniSurumle(tx, b.branchId);
  const kasaBildirimleri = devriTasi(b, yeniS.surum);
  if (engel) {
    await tx.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, b.id));
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: GECISLER.devam.hedef, ...yeniS, bitirenId: null, bittiAt: null, kapsamUrunler: null, ...KASA_SONUCU_YOK, kasaBildirimleri, updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kim, b.branchId, "Stok sayımı yeniden okutmaya açıldı", `${belgeEtiketi(b)}: ${metin.neden}; sayım ${engel}`);
    return;
  }
  await tx
    .update(s.magazaStokBelgeleri)
    .set({ durum: hedef, ...yeniS, ...KASA_SONUCU_YOK, kasaBildirimleri, updatedAt: an })
    .where(eq(s.magazaStokBelgeleri.id, b.id));
  await gecmiseYaz(tx, kim, b.branchId, metin.action, `${belgeEtiketi(b)}: ${metin.neden}; sayım yeniden kasaya gitti, fark yeniden hesaplanacak`);
}

/**
 * Denemenin devrinin sakladığı önceki onay (stok-devir.ts) okutmayla gelen yeni sürüme taşınır: kasa o sayımı uygulamış, haberi
 * yolda olabilir; okutma bunu değiştirmez. Kişinin eylemi (saymaya devam, bitirme, onay, iptal) taşımaz, saklanan onay düşer
 */
function devriTasi(b: Belge, surum: number): Belge["kasaBildirimleri"] {
  const d = b.kasaBildirimleri?.devir;
  return d?.oncesi && d.surum === b.surum ? { ...b.kasaBildirimleri, devir: { ...d, surum, gecOkutma: true } } : (b.kasaBildirimleri ?? {});
}

// ---------------------------------------------------------------- Barkodu ürüne eşleme

interface EslesenUrun {
  id: number;
  barkod: string | null;
  satisBirimi: string;
  arsivlendiAt: Date | null;
  createdAt: Date;
}

const ESLESEN_ALANLAR = { id: s.perakendeUrunler.id, barkod: s.perakendeUrunler.barkod, satisBirimi: s.perakendeUrunler.satisBirimi, arsivlendiAt: s.perakendeUrunler.arsivlendiAt, createdAt: s.perakendeUrunler.createdAt };

/**
 * Normalleştirilmiş kodların (`okutmaBarkodu`) şubenin kataloğundaki ürünü, arşivdekiler dahil: önce tam eşitlik; yoksa denk
 * biçimler (12 haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E) yalnız tek ürün çıkarsa (`denkBul`). Okutma anındaki eşleme
 * de bekleyen okutmanın sonradan bağlanması da bunu kullanır. Eşleşmeyen kod sonuçta yoktur. Geri alınan içe aktarmanın
 * arşivlediği ürün tanınmaz (`geriArsivlenenOku`): kodunun her okutması, eskisi de yenisi de bekler, bir belgede ikiye bölünmez.
 * En sonda barkodu olmayan, arşivde olmayan ürünün stok kodu, yalnız şubenin bütün ürünleri arasında tek ürün çıkarsa
 * (`StokKoduEslemesi`); barkodu olan ürün stok koduyla bulunmaz, kodu başka ürüne de gitmez
 */
export async function barkodlariEsle(db: Exec, subeId: string, kodlar: readonly string[]): Promise<Map<string, EslesenUrun>> {
  const u = s.perakendeUrunler;
  const out = new Map<string, EslesenUrun>();
  const oku = async (degerler: string[]) => {
    const m = new Map<string, EslesenUrun>();
    for (let i = 0; i < degerler.length; i += 5000) {
      for (const r of await db.select(ESLESEN_ALANLAR).from(u).where(and(eq(u.branchId, subeId), inArray(u.barkod, degerler.slice(i, i + 5000))))) m.set(r.barkod!, r);
    }
    const arsivdekiler = [...m.values()].filter((r) => r.arsivlendiAt).map((r) => r.id);
    const geriAlinan = arsivdekiler.length ? await geriArsivlenenOku(db, subeId, arsivdekiler) : null;
    if (geriAlinan?.size) for (const [k, r] of m) if (geriAlinan.has(r.id)) m.delete(k);
    return m;
  };
  const aranan = [...new Set(kodlar)].filter((x) => x.length <= BARKOD_EN_COK);
  for (const [k, r] of await oku(aranan)) out.set(k, r);
  const denkAranan = aranan.filter((x) => !out.has(x));
  if (!denkAranan.length) return out;
  const adaylar = await oku([...new Set(denkAranan.flatMap(barkodDenkleri))]);
  for (const k of denkAranan) {
    const r = denkBul(k, (x) => adaylar.get(x));
    if (r) out.set(k, r);
  }
  const acik = denkAranan.filter((x) => !out.has(x));
  if (!acik.length) return out;
  const stokKodu = await stokKoduEslemesiOku(db, subeId, acik);
  for (const k of acik) {
    const r = stokKodu.bul(k);
    if (r) out.set(k, r);
  }
  return out;
}

/** Stok kodunun okutulan kodla karşılaştırılan hali, sondaki noktasız (saklanan kod zaten büyük harf); kural `StokKoduEslemesi`'nde */
const stokKoduSutunu = sql`rtrim(regexp_replace(${s.perakendeUrunler.sku}, '\\s+', '', 'g'), '.')`;

/** Stok koduyla bulunan ürün: barkodu olmayan, arşivde olmayan */
const stokKoduylaBulunur = and(isNull(s.perakendeUrunler.barkod), isNull(s.perakendeUrunler.arsivlendiAt))!;

/** Şubenin ürünlerinden stok kodu bu kodlardan birine uyabilecekler; barkodlu ve arşivdeki ürün yalnız kodunu kapatır */
async function stokKoduEslemesiOku(db: Exec, subeId: string, kodlar: readonly string[]): Promise<StokKoduEslemesi<EslesenUrun>> {
  const u = s.perakendeUrunler;
  const aranan = [...new Set(kodlar.map(gorunenStokKodu))].filter(Boolean);
  const out: { sku: string | null; urun: EslesenUrun }[] = [];
  const kapali: (string | null)[] = [];
  for (let i = 0; i < aranan.length; i += 5000) {
    const rows = await db
      .select({ ...ESLESEN_ALANLAR, sku: u.sku })
      .from(u)
      .where(and(eq(u.branchId, subeId), isNotNull(u.sku), inArray(stokKoduSutunu, aranan.slice(i, i + 5000))));
    for (const { sku, ...urun } of rows) {
      if (urun.barkod === null && !urun.arsivlendiAt) out.push({ sku, urun });
      else kapali.push(sku);
    }
  }
  return new StokKoduEslemesi(out, kapali);
}

// ---------------------------------------------------------------- Bekleyen barkod (docs/MAGAZA-STOK.md › Bekleyen barkod)

/** Okutması bugünkü kataloğa bağlanabilen belgeler: okutmaya açık olanlar ve bitmiş, onaylanmamış sayım */
const BAGLANAN_DURUMLAR = ["sayiliyor", "taslak", "kasada", "incelemede"] as const satisfies readonly BelgeDurumu[];
/** Okutması sonradan bağlanamayan, stoğa giren belgeler: bekleyen adet stoğa girmedi, ürünü tanıtana söylenir */
const KAPANAN_DURUMLAR = ["onaylandi", "uygulandi"] as const satisfies readonly BelgeDurumu[];
/** Kapanmış belgede kalan ve birimi yüzünden bekleyen kodların cevapta en çok bu kadarı adıyla */
const KAPALI_KOD_EN_COK = 5;

export const okutmayaAcikMi = (durum: string) => okutmaKabulu(durum as BelgeDurumu).kabul === "normal";

/**
 * Şubenin bağlanabilen belgelerini kimlik sırasıyla kilitler. Ürün tanıtan yol bunu şubenin paylaşımlı kilidinden sonra ve
 * ürün satırlarına dokunmadan ÖNCE çağırır (kilit sırası: şube → belgeler → ürünler → danışma): o anda yazılan tanınmayan
 * okutma kaçmaz, okutmanın yabancı anahtar kilidiyle kilitlenme olmaz
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function acikBelgeleriKilitle(tx: Tx, subeId: string): Promise<Belge[]> {
  const b = s.magazaStokBelgeleri;
  return tx
    .select()
    .from(b)
    .where(and(eq(b.branchId, subeId), inArray(b.durum, [...BAGLANAN_DURUMLAR])))
    .orderBy(asc(b.id))
    .for("update");
}

interface EslemeDegisimi {
  belgeId: number;
  kod: string;
  /** Okutmaların bugünkü ürünü (null: bekliyor) ve yeni ürünü (null: yeniden bekler) */
  eski: number | null;
  yeni: number | null;
  /** Geri alınmamış okutma sayısı */
  okutma: number;
}

/**
 * Belgelerin okutmalarını güncel kataloğa göre neyin değişeceği (yazmaz): bekleyen okutma tek ürüne eşleşiyorsa ona bağlanır;
 * okutmaya açık belgede SONRADAN bağlanmış okutmanın (`baglandi_at`) kodu artık o ürünü göstermiyorsa yeni sahibine geçer ya da
 * yeniden bekler. Okutulurken eşleşmiş okutmaya dokunulmaz. Kod kod karar verilir: okutma, geri alınanı ve geri alması
 * birlikte gider. Elle düzeltilmiş okutma (`duzeltme_id`) yerinde kalır. Stok koduyla bağlanan okutma ürüne sonradan barkod verilince de ürününde kalır. Adetle sayılmayan ürüne ve belgedeki toplamı sınırı aşacak ürüne bağlanmaz. `ilgili`: yalnız bu kodlar (yoksa
 * belgenin bütün kodları)
 */
async function eslemePlani(db: Exec, subeId: string, belgeler: readonly Pick<Belge, "id" | "durum">[], ilgili?: (kod: string) => boolean): Promise<EslemeDegisimi[]> {
  if (!belgeler.length) return [];
  const t = s.magazaStokOkutmalari;
  const ids = belgeler.map((x) => x.id);
  const acik = belgeler.filter((x) => okutmayaAcikMi(x.durum)).map((x) => x.id);
  const belgeListesi = sql.join(ids.map((x) => sql`${x}`), sql`, `);
  const satirlar = (
    await db
      .select({
        belgeId: t.belgeId,
        urunId: t.urunId,
        kod: sql<string>`${t.barkodNorm}`,
        adet: sql<string>`sum(${t.adet})`,
        okutma: sql<number>`count(*) filter (where ${t.geriAlinan} is null and ${t.id} not in (select g.geri_alinan from ${t} g where g.belge_id in (${belgeListesi}) and g.geri_alinan is not null))::int`,
      })
      .from(t)
      .where(and(inArray(t.belgeId, ids), isNotNull(t.barkodNorm), or(isNull(t.urunId), acik.length ? and(isNotNull(t.baglandiAt), isNull(t.duzeltmeId), inArray(t.belgeId, acik)) : undefined)))
      .groupBy(t.belgeId, t.urunId, t.barkodNorm)
      .orderBy(asc(t.belgeId), asc(t.barkodNorm), asc(t.urunId))
  ).filter((x) => !ilgili || ilgili(x.kod));
  if (!satirlar.length) return [];
  const urunler = await barkodlariEsle(db, subeId, satirlar.map((x) => x.kod));
  const ayrilan = [...new Set(satirlar.filter((x) => x.urunId !== null && urunler.get(x.kod)?.id !== x.urunId).map((x) => x.urunId!))];
  const stokKodu = new Map<number, string>();
  for (let i = 0; i < ayrilan.length; i += 5000) {
    for (const r of await db.select({ id: s.perakendeUrunler.id, sku: s.perakendeUrunler.sku }).from(s.perakendeUrunler).where(inArray(s.perakendeUrunler.id, ayrilan.slice(i, i + 5000)))) stokKodu.set(r.id, gorunenStokKodu(r.sku));
  }
  const plan: (EslemeDegisimi & { adet: number })[] = [];
  for (const x of satirlar) {
    const u = urunler.get(x.kod);
    if (x.urunId !== null && u?.id === x.urunId) continue;
    // Stok koduyla bağlanmış okutmanın ürününe barkod verildi: okutma yerinde kalır (belge ikiye bölünmez). Kod bağlayan
    // eşlemenin baktığı halle karşılaştırılır: noktasız yazılmış kod da kalır
    if (x.urunId !== null && !u && stokKodu.get(x.urunId) === gorunenStokKodu(x.kod)) continue;
    const yeni = u && adetleSayilir(u.satisBirimi) ? u.id : null;
    if (yeni !== x.urunId) plan.push({ belgeId: x.belgeId, kod: x.kod, eski: x.urunId, yeni, okutma: Number(x.okutma), adet: Number(x.adet) });
  }
  const hedefler = [...new Set(plan.map((x) => x.yeni).filter((x): x is number => x !== null))];
  if (!hedefler.length) return plan;
  // Belgedeki toplam sınırı okutmadaki gibi: önce üründen ayrılanlar düşülür, sonra kod kod eklenir
  const toplam = new Map<string, number>();
  const anahtar = (belgeId: number, urunId: number) => `${belgeId}:${urunId}`;
  const isle = (belgeId: number, urunId: number, n: number) => toplam.set(anahtar(belgeId, urunId), (toplam.get(anahtar(belgeId, urunId)) ?? 0) + n);
  for (let i = 0; i < hedefler.length; i += 5000) {
    for (const r of await db
      .select({ belgeId: t.belgeId, urunId: t.urunId, adet: sql<string>`sum(${t.adet})` })
      .from(t)
      .where(and(inArray(t.belgeId, ids), inArray(t.urunId, hedefler.slice(i, i + 5000))))
      .groupBy(t.belgeId, t.urunId))
      isle(r.belgeId, r.urunId!, Number(r.adet));
  }
  for (const x of plan) if (x.eski !== null) isle(x.belgeId, x.eski, -x.adet);
  return plan.flatMap((x) => {
    if (x.yeni === null) return [x];
    if ((toplam.get(anahtar(x.belgeId, x.yeni)) ?? 0) + x.adet <= SATIR_TOPLAM_EN_COK) {
      isle(x.belgeId, x.yeni, x.adet);
      return [x];
    }
    return x.eski === null ? [] : [{ ...x, yeni: null }];
  });
}

/**
 * Bekleyen okutmaları güncel kataloğa göre ürüne bağlar (`eslemePlani`); belgeler kilitli verilir. Okutmanın yalnız ürünü ve
 * işareti değişir. Bitmiş sayım geç gelen okutmanın yolundan geçer (`bitmisSayimiYenile`); okutmaların hepsi geri alınmışsa
 * satırlar değişmez, belge yerinde kalır. İşlem geçmişine belge başına bir satır (adet, beklenen ve stok yazılmaz)
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function bekleyenOkutmalariBagla(tx: Tx, kim: { id: number | null; name: string }, subeId: string, belgeler: readonly Belge[], ilgili?: (kod: string) => boolean): Promise<{ okutma: number; belge: number; urun: number; bekleyen: number }> {
  const plan = await eslemePlani(tx, subeId, belgeler, ilgili);
  const an = new Date();
  for (let i = 0; i < plan.length; i += 1000) {
    const parti = plan.slice(i, i + 1000).map((x) => ({ belge: x.belgeId, kod: x.kod, eski: x.eski, yeni: x.yeni }));
    await tx.execute(sql`
      update magaza_stok_okutmalari o
         set urun_id = v.yeni, baglandi_at = case when v.yeni is null then null else ${an.toISOString()}::timestamptz end
        from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) as v(belge int, kod text, eski int, yeni int)
       where o.belge_id = v.belge and o.barkod_norm = v.kod and o.urun_id is not distinct from v.eski
         and (v.eski is null or (o.baglandi_at is not null and o.duzeltme_id is null))`);
  }
  const out = { okutma: 0, belge: 0, urun: new Set<number>(), bekleyen: 0 };
  for (const b of belgeler) {
    const canli = plan.filter((x) => x.belgeId === b.id && x.okutma > 0);
    if (!canli.length) continue;
    const eslesen = canli.filter((x) => x.yeni !== null);
    const okutma = eslesen.reduce((n, x) => n + x.okutma, 0);
    const bekleyen = canli.reduce((n, x) => n + x.okutma, 0) - okutma;
    const urunler = new Set(eslesen.map((x) => x.yeni!));
    const action = okutma ? "Bekleyen okutmalar ürüne eşleşti" : OKUTMA_YENIDEN_BEKLIYOR;
    const neden = [okutma ? `bekleyen ${okutma} okutma ${urunler.size} ürüne eşleşti` : null, bekleyen ? yenidenBekleyenMetni(bekleyen) : null].filter(Boolean).join("; ");
    const kabul = okutmaKabulu(b.durum as BelgeDurumu);
    if (kabul.kabul === "gec") await bitmisSayimiYenile(tx, b, kabul.hedef, kim, an, { action, neden });
    else {
      if (bolumSayimiMi(b)) await okutmalariEsitle(tx, b, kim, an);
      await gecmiseYaz(tx, kim, subeId, action, `${belgeEtiketi(b)}: ${neden}`);
    }
    out.bekleyen += bekleyen;
    if (!okutma) continue;
    out.okutma += okutma;
    out.belge++;
    for (const x of urunler) out.urun.add(x);
  }
  return { ...out, urun: out.urun.size };
}

/** Süren bölüm sayımının okutmaları değişti: bölümlerin durumu ve baştan sayılan ürünlerin eski okutmaları (./bolum-sayimi.ts) */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function okutmalariEsitle(tx: Tx, b: Belge, kim: { id: number | null; name: string }, an: Date): Promise<void> {
  await eskiOkutmalariGeriAl(tx, b, kim, an);
  await bolumleriEsitle(tx, b);
}

const OKUTMA_YENIDEN_BEKLIYOR = "Eşleşen okutmalar yeniden bekliyor";
const yenidenBekleyenMetni = (n: number) => `${n} okutma yeniden ürününü bekliyor`;

/** Ürünün okutmayla bulunduğu kodları */
export interface TanitilanKodlar {
  barkod?: string | null;
  sku?: string | null;
}

/**
 * Ürün tanıtıldı ya da barkodu, stok kodu, satış birimi değişti (yeni ürün, ürün düzenleme, arşivden alma, içe aktarma ve geri
 * alması; ürünün yazıldığı işlemde, `acikBelgeleriKilitle`'nin belgeleriyle): `urunler` ürünlerin eski ve yeni kodlarıdır,
 * yalnız barkoda denk ya da stok koduna (sondaki noktasız) uyan kodlar eşlenir; stok kodunun hangi ürünü bulduğunu
 * `barkodlariEsle` söyler (barkodlu ürün stok koduyla bulunmaz). Kapanmış belgede (onaylandı, uygulandı) kalan kod belgesiyle, ürünü adetle satılmadığı için açık belgede
 * bekleyen kod adıyla, barkodu değiştiği için ürününü yitirip yeniden bekleyen okutmalar sayısıyla döner. Söylenecek yoksa null
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function tanitilanBarkodlariBagla(
  tx: Tx,
  kim: { id: number | null; name: string },
  subeId: string,
  belgeler: readonly Belge[],
  urunler: Iterable<TanitilanKodlar>,
): Promise<EslesmeSonucu | null> {
  const barkodlar = new Set<string>();
  const stokKodlari = new Set<string>();
  for (const { barkod, sku } of urunler) {
    if (barkod) barkodlar.add(barkod);
    const kod = gorunenStokKodu(sku);
    if (kod) stokKodlari.add(kod);
  }
  if (!barkodlar.size && !stokKodlari.size) return null;
  // Denklik iki yönlü: okutulan kodun denkleri arasında tanıtılan barkod varsa kod ilgilidir
  const ilgili = (kod: string) => barkodlar.has(kod) || barkodDenkleri(kod).some((x) => barkodlar.has(x)) || stokKodlari.has(gorunenStokKodu(kod));
  const { bekleyen: yitiren, ...r } = await bekleyenOkutmalariBagla(tx, kim, subeId, belgeler, ilgili);
  const t = s.magazaStokOkutmalari;
  const b = s.magazaStokBelgeleri;
  const kalan = (
    await tx
      .select({ belgeId: b.id, tur: b.tur, barkod: sql<string>`${t.barkodNorm}`, toplanir: sql<boolean>`${b.tur} = 'sayim' and ${b.sayimBolumleri} is null and ${b.egitim} is not true and not ${bolumeOkutulmus(b.id)}` })
      .from(t)
      .innerJoin(b, eq(b.id, t.belgeId))
      .where(and(eq(b.branchId, subeId), inArray(b.durum, [...KAPANAN_DURUMLAR]), isNull(t.urunId), isNotNull(t.barkodNorm)))
      .groupBy(b.id, b.tur, t.barkodNorm)
      .having(sql`sum(${t.adet}) > 0`)
      .orderBy(desc(b.id), asc(t.barkodNorm))
  ).filter((x) => ilgili(x.barkod));
  const bekleyen = belgeler.length
    ? (
        await tx
          .select({ barkod: sql<string>`${t.barkodNorm}` })
          .from(t)
          .where(and(inArray(t.belgeId, belgeler.map((x) => x.id)), isNull(t.urunId), isNotNull(t.barkodNorm)))
          .groupBy(t.barkodNorm)
          .having(sql`sum(${t.adet}) > 0`)
          .orderBy(asc(t.barkodNorm))
      ).filter((x) => ilgili(x.barkod))
    : [];
  const kodlar = [...kalan, ...bekleyen].map((x) => x.barkod);
  const eslenen = kodlar.length ? await barkodlariEsle(tx, subeId, kodlar) : null;
  // Kod başına en son belge
  const kapali = new Map<string, EslesmeSonucu["kapali"][number]>();
  let toplanir = false;
  for (const x of kalan) {
    const u = eslenen!.get(x.barkod);
    if (!u || !adetleSayilir(u.satisBirimi)) continue;
    toplanir ||= x.toplanir;
    if (!kapali.has(x.barkod)) kapali.set(x.barkod, { barkod: x.barkod, belgeId: x.belgeId, tur: x.tur as BelgeTuru });
  }
  const adetsiz = bekleyen.flatMap(({ barkod }) => {
    const u = eslenen!.get(barkod);
    return u && !adetleSayilir(u.satisBirimi) ? [barkod] : [];
  });
  if (!r.okutma && !kapali.size && !adetsiz.length && !yitiren) return null;
  return {
    ...r,
    kapali: [...kapali.values()].slice(0, KAPALI_KOD_EN_COK),
    kapaliFazla: Math.max(0, kapali.size - KAPALI_KOD_EN_COK),
    ...(toplanir ? { toplanir: true as const } : {}),
    ...(yitiren ? { bekleyen: yitiren } : {}),
    ...(adetsiz.length ? { adetsiz: adetsiz.slice(0, KAPALI_KOD_EN_COK), adetsizFazla: Math.max(0, adetsiz.length - KAPALI_KOD_EN_COK) } : {}),
  };
}

/** Okutma sonradan bağlandı (elle düzeltilmedi) ve belgesi hâlâ okutmaya açık: ürünün stok kullanımı sayılmaz, bağ geri alınabilir */
const geriAlinabilirBag = () => and(isNotNull(s.magazaStokOkutmalari.baglandiAt), isNull(s.magazaStokOkutmalari.duzeltmeId), inArray(s.magazaStokBelgeleri.durum, ["sayiliyor", "taslak"]));

/**
 * Stokta kullanılan ürünler: belge satırında ya da okutmada geçenler. Yalnız sonradan bağlanan okutması olan ve belgeleri hâlâ
 * okutmaya açık ürün kullanılmış sayılmaz (içe aktarma geri alınınca okutmalar yeniden bekler: `baglananOkutmalariBeklet`).
 * Okutmaları doğru ürüne geçirilmiş yanlış ürün de kullanılmıştır: düzeltme geri alınınca okutmalar ona döner
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function stoktaKullanilanUrunler(db: Exec, ids: readonly number[]): Promise<Set<number>> {
  const out = new Set<number>();
  const sr = s.magazaStokBelgeSatirlari;
  const o = s.magazaStokOkutmalari;
  const b = s.magazaStokBelgeleri;
  for (let i = 0; i < ids.length; i += 1000) {
    const parti = ids.slice(i, i + 1000);
    for (const r of await db.selectDistinct({ id: sr.urunId }).from(sr).where(inArray(sr.urunId, parti))) out.add(r.id);
    for (const r of await db.selectDistinct({ id: o.urunId }).from(o).innerJoin(b, eq(b.id, o.belgeId)).where(and(inArray(o.urunId, parti), sql`not (${geriAlinabilirBag()})`))) if (r.id != null) out.add(r.id);
  }
  const aranan = new Set(ids);
  const duzeltilenler = await db.select({ l: b.barkodDuzeltmeleri }).from(b).where(sql`jsonb_path_exists(${b.barkodDuzeltmeleri}, '$[*] ? (exists(@.kaynakUrunId) && !exists(@.geri))')`);
  for (const x of duzeltilenler.flatMap((r) => r.l ?? [])) if (!x.geri && x.kaynakUrunId !== undefined && aranan.has(x.kaynakUrunId)) out.add(x.kaynakUrunId);
  return out;
}

/** İçe aktarmanın geri aldığı (arşivlenen) ürünlere sonradan bağlanmış okutmalar yeniden bekler; belgeler kilitli */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function baglananOkutmalariBeklet(tx: Tx, kim: { id: number | null; name: string }, belgeler: readonly Belge[], urunIds: readonly number[]): Promise<void> {
  const t = s.magazaStokOkutmalari;
  const acik = belgeler.filter((x) => okutmayaAcikMi(x.durum));
  if (!acik.length) return;
  const sayi = new Map<number, number>();
  for (let i = 0; i < urunIds.length; i += 1000) {
    for (const r of await tx
      .update(t)
      .set({ urunId: null, baglandiAt: null })
      .where(and(inArray(t.belgeId, acik.map((x) => x.id)), inArray(t.urunId, urunIds.slice(i, i + 1000)), isNotNull(t.baglandiAt), isNull(t.duzeltmeId)))
      .returning({ belgeId: t.belgeId, geriAlinan: t.geriAlinan }))
      // Geri alma satırı geri aldığı okutmayı da düşer
      sayi.set(r.belgeId, (sayi.get(r.belgeId) ?? 0) + (r.geriAlinan ? -1 : 1));
  }
  for (const b of acik) {
    const n = sayi.get(b.id) ?? 0;
    if (n > 0) await gecmiseYaz(tx, kim, b.branchId, OKUTMA_YENIDEN_BEKLIYOR, `${belgeEtiketi(b)}: ${yenidenBekleyenMetni(n)}`);
  }
}

// ---------------------------------------------------------------- Belge açma

export interface AcilanBelge {
  id: number;
  subeId: string;
  tur: BelgeTuru;
  durum: BelgeDurumu;
  surum: number;
  /** Aynı numaralı ilk isteğin mal belgesi döndü ve bu arada okutulmuş, bitirilmiş ya da iptal edilmiş */
  kullanildi?: true;
}

const acilanBelge = (b: Belge): AcilanBelge => ({ id: b.id, subeId: b.branchId, tur: b.tur as BelgeTuru, durum: b.durum as BelgeDurumu, surum: b.surum });

/** Açma isteğinin numarası; göndermeyen (eski sekme) null */
export function acmaIslemiOku(islem: unknown): string | null {
  return islem == null ? null : girdiOku(acmaIslemiSemasi.safeParse(islem));
}

/**
 * Bu numarayla daha önce açılmış belge (docs/MAGAZA-STOK.md › Açma isteğinin numarası). İşlemin ilk işi olmalı: numara
 * işlem bitene kadar kilitli kalır, aynı anda gelen ikinci istek birincinin belgesini bulur
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function acilmisBelge(tx: Tx, kisi: StokKisisi, subeId: string, tur: BelgeTuru, islem: string | null): Promise<Belge | null> {
  if (islem === null) return null;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`belge-acma:${subeId}:${islem}`}))`);
  const t = s.magazaStokBelgeleri;
  const [b] = await tx.select().from(t).where(and(eq(t.branchId, subeId), eq(t.acmaIslemi, islem)));
  if (!b) return null;
  if (b.tur !== tur || b.acanId !== kisi.id) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  return b;
}

/** Mal belgesi açıldığı gibi durmuyor. Yerin açık sayımı tektir, ona hep dönülür */
async function belgeKullanildi(tx: Tx, b: Belge): Promise<boolean> {
  const tur = b.tur as BelgeTuru;
  if (tur === "sayim") return false;
  const o = s.magazaStokOkutmalari;
  return b.durum !== ilkDurum(tur) || (await tx.select({ id: o.id }).from(o).where(eq(o.belgeId, b.id)).limit(1)).length > 0;
}

/**
 * Yeni belge: sayım (tam ya da kategori; yerde aynı anda tek açık sayım), mal kabul (kaynağıyla), stok çıkışı (nedeniyle) ya da
 * depo transferi (Nereden, Nereye). Şube istemciden gelir ama kişinin şubesiyle denetlenir; "Tümü", kafe şubesi, stok kapalı
 * ve kapalı şube reddedilir. `numune` nedenli çıkış yalnız kasanın son bildirdiği seviye 2 ve üstüyken açılır
 * (`NUMUNE_KASA_ESKI`). Yer (iç depo) seçilen belge ve transfer yalnız İç depolar açıkken (`DEPO_KAPALI`) ve kasanın son
 * bildirdiği seviye 3 ve üstüyken (`DEPO_KASA_ESKI`) açılır; depo işlemin içinde kilitlenir (şubenin değilse `DEPO_YOK`,
 * arşivdeyse `DEPO_ARSIVDE`). `islem`: isteğin numarası; o numarayla açılmış belge varsa yenisi açılmaz, o döner (`acilmisBelge`)
 */
export async function belgeAc(kisi: StokKisisi, subeId: string, girdi: BelgeAcmaGirdisi, db: DB = getDb(), islem?: string | null): Promise<AcilanBelge> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, true);
  const d = girdiOku(belgeAcmaSemasi.safeParse(girdi));
  if (d.tur === "cikis" && d.neden === "numune" && !numuneSeviyede((await kasaStokDestegi(sube.id, db)).seviye)) throw new UserError(NUMUNE_KASA_ESKI);
  const hedefDepo = d.tur === "transfer" ? d.hedefDepo : null;
  const depolu = d.tur === "transfer" || d.depo != null;
  if (depolu) {
    if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
    if (!depoSeviyede((await kasaStokDestegi(sube.id, db)).seviye)) throw new UserError(DEPO_KASA_ESKI);
  }
  // Açılış sayımı (KP-48a): kasanın stoğunu sıfırdan kurar; yalnız yetkili açar ve yalnız mağazada uygulanmış sayım yokken
  if (d.tur === "sayim" && d.acilis && !beklenenGorur(kisi.role)) throw new UserError(ACILIS_YETKI_YOK);
  const sayimBolumleri = d.tur === "sayim" ? (d.bolumler ?? null) : null;
  if (sayimBolumleri) await bolumSayimiAcilir(sube, db);
  const acmaIslemi = acmaIslemiOku(islem);
  try {
    return await db.transaction(async (tx) => {
      const acilmis = await acilmisBelge(tx, kisi, sube.id, d.tur, acmaIslemi);
      if (acilmis) return { ...acilanBelge(acilmis), ...((await belgeKullanildi(tx, acilmis)) ? { kullanildi: true as const } : {}) };
      const kilitli = await subeKilitle(tx, sube.id);
      if (depolu && !hasFeature(kilitli, "icdepo")) throw new UserError(DEPO_KAPALI);
      const depoAd = await belgeDepolariniKilitle(tx, sube.id, [d.depo, hedefDepo]);
      const istenenBolum = d.tur === "sayim" ? null : d.bolum;
      const bolum = istenenBolum === null ? null : await secilenBolum(tx, sube.id, okutmaYeri({ tur: d.tur, depoId: d.depo, hedefDepoId: hedefDepo }), istenenBolum);
      if (d.tur === "sayim") {
        const [acik] = await tx
          .select({ id: s.magazaStokBelgeleri.id })
          .from(s.magazaStokBelgeleri)
          .where(acikSayimKosulu(sube.id, d.depo))
          .limit(1);
        if (acik) throw new UserError(ACIK_SAYIM_VAR);
        if (d.acilis && (await uygulanmisSayimVar(tx, sube.id))) throw new UserError(ACILIS_UYGULANMIS);
      }
      if (sayimBolumleri && d.depo === null) await magazaKilidi(tx, sube.id, "share");
      const bolumAdlari = sayimBolumleri ? await secilenBolumler(tx, sube.id, d.depo, sayimBolumleri) : null;
      const surum = await yeniSurum(tx, sube.id);
      // Sürüm kilidinden sonra: aynı anda başka yerde açılan sayım da görülür
      if (d.tur === "sayim") {
        if (await acilisCakisir(tx, sube.id, d.acilis ?? false)) throw new UserError(ACILIS_TEK);
        // Kilidi beklerken öbür yerin sayımı uygulanmış olabilir
        if (d.acilis && (await uygulanmisSayimVar(tx, sube.id))) throw new UserError(ACILIS_UYGULANMIS);
      }
      const [b] = await tx
        .insert(s.magazaStokBelgeleri)
        .values({
          branchId: sube.id,
          tur: d.tur,
          durum: ilkDurum(d.tur),
          surum,
          kapsam: d.tur === "sayim" ? d.kapsam : null,
          kapsamKategoriler: d.tur === "sayim" && d.kapsam === "bolum" && !sayimBolumleri ? (d.kategoriler ?? []) : null,
          sayimBolumleri: sayimBolumleri
            ? { bolumler: sayimBolumleri.map((id) => ({ id, durum: "sayiliyor" as const })), varsayilan: sayimBolumleri.length === 1 ? sayimBolumleri[0] : null, yeniden: [] }
            : null,
          acilis: d.tur === "sayim" ? (d.acilis ?? false) : false,
          kaynakTur: d.tur === "mal_kabul" ? d.kaynakTur : null,
          kaynakNo: d.tur === "mal_kabul" ? d.kaynakNo : null,
          tedarikciAdi: d.tur === "mal_kabul" ? d.tedarikciAdi : null,
          neden: d.tur === "cikis" ? d.neden : null,
          not: d.not,
          depoId: d.depo,
          hedefDepoId: hedefDepo,
          bolumId: bolum?.id ?? null,
          acanId: kisi.id,
          acmaIslemi,
        })
        .returning();
      await gecmiseYaz(tx, kisi, sube.id, `${TUR_ADI[d.tur]} açıldı`, `${belgeEtiketi(b)}: ${acilisEki(d, depoAd, bolumAdlari ? [...bolumAdlari.values()] : null)}${bolum ? `; bölüm ${bolum.ad}` : ""}`);
      return acilanBelge(b);
    });
  } catch (e) {
    if (e instanceof UserError) throw e;
    // Yarışta iki sayım aynı anda denetimi geçerse veritabanının kısmi tekil dizini ikinciyi durdurur
    if (tekilIhlali(e)?.includes("acik_sayim")) throw new UserError(ACIK_SAYIM_VAR);
    throw e;
  }
}

/** Açılış sayımıyla birlikte duramayacak açık sayım var mı: açılış sayımına her açık sayım, öbürüne açık açılış sayımı */
async function acilisCakisir(tx: Exec, subeId: string, acilis: boolean, haric?: number): Promise<boolean> {
  const t = s.magazaStokBelgeleri;
  const [r] = await tx.select({ id: t.id }).from(t).where(and(acikSayimKosulu(subeId), acilis ? undefined : eq(t.acilis, true), haric === undefined ? undefined : ne(t.id, haric))).limit(1);
  return !!r;
}

/** Yerin işlem geçmişindeki adı: Mağaza (boş yer) ya da deponun adı */
function yerAdi(id: number | null, adlar: ReadonlyMap<number, string>): string {
  return id == null ? MAGAZA_YERI : (adlar.get(id) ?? MAGAZA_YERI);
}

/** Transferin işlem geçmişindeki yönü: "<kaynak> → <hedef>" */
function transferYonu(b: { depoId: number | null; hedefDepoId: number | null }, adlar: ReadonlyMap<number, string>): string {
  return `${yerAdi(b.depoId, adlar)} → ${yerAdi(b.hedefDepoId, adlar)}`;
}

/** Depolu belgede işlem geçmişinin yer eki ("; yer <ad>"); Mağaza'daki belgede boş (bugünkü metin aynı kalır) */
function yerEki(depoId: number | null, adlar: ReadonlyMap<number, string>): string {
  return depoId == null ? "" : `; yer ${yerAdi(depoId, adlar)}`;
}

/** Belge açılışının işlem geçmişi ayrıntısı (türüne göre) */
function acilisEki(d: ReturnType<typeof belgeAcmaSemasi.parse>, adlar: ReadonlyMap<number, string>, bolumler: readonly string[] | null): string {
  switch (d.tur) {
    case "sayim":
      return `${d.kapsam === "tam" ? "tam sayım" : bolumler ? `bölüm sayımı: ${bolumler.join(", ")}` : `kategori sayımı: ${(d.kategoriler ?? []).join(", ")}`}${d.acilis ? ", açılış sayımı" : ""}${yerEki(d.depo, adlar)}`;
    case "mal_kabul":
      return `kaynak ${d.kaynakTur}${d.kaynakNo ? ` ${d.kaynakNo}` : ""}${d.tedarikciAdi ? `, ${d.tedarikciAdi}` : ""}${yerEki(d.depo, adlar)}`;
    case "cikis":
      return `neden ${d.neden}${yerEki(d.depo, adlar)}`;
    case "transfer":
      return transferYonu({ depoId: d.depo, hedefDepoId: d.hedefDepo }, adlar);
    default: {
      const yok: never = d;
      return yok;
    }
  }
}

// ---------------------------------------------------------------- Okutma olayları

export interface OkutmaSonucu {
  /** Yeni yazılan olay sayısı */
  yazilan: number;
  /** Önceden yazılmış (aynı kimlik) olay sayısı */
  yinelenen: number;
  /** Bitirilmiş sayıma geç gelen olarak yazılan (belge yeniden kasaya gitti) */
  gec: number;
  /** Yazılmayan olaylar ve nedeni (gönderimin kalanı yazıldı) */
  reddedilen: { id: string; neden: OkutmaRedNedeni; metin: string }[];
  /**
   * Reddedilmeyen her olayın sonucu (KP-48a, telefonun okutma ucu): yeni yazıldı ya da önceden yazılmıştı; yazılan olayın
   * eşlendiği ürün (null: bilinmeyen barkod; yinelenende önceden yazılmış olayın ürünü). Kasanın ucu bunu göndermez (alanları
   * tek tek seçer)
   */
  sonuclar: { id: string; durum: "yazildi" | "yinelenen"; urunId: number | null }[];
  /** Gönderimin geri aldığı okutma bölünmüştü: parçalarının ürünleri (telefon onların toplamını da alır); yoksa anahtar yok */
  ekUrunler?: number[];
  /** Panelin saati (istemci saat farkını ölçer) */
  simdi: string;
}

/** Olayı yazan: oturumun kişisi (telefon) ya da kasa (KP-55; kişi hesabı bağlanmaz, görünen adı yazılır) */
export interface OlayYazari {
  kisiId: number | null;
  kisiAdi: string;
}

/**
 * Okutma olaylarını toplu yazar (en çok 200; aynı kimlikli olay bir kez yazılır, tekrar zararsız). Açık belgede (sayılıyor,
 * taslak) normal yazılır; bitirilmiş ama onaylanmamış sayımda (kasada, incelemede) olay ATILMAZ: "geç gelen" diye yazılır,
 * belge yeni sürümle kasaya döner ve kasanın farkı silinir. Onaydan sonra (onaylandı, uygulandı, iptal, geri çekildi) yeni
 * olay reddedilir: işlem geçmişine düşer, kişiye doğal cümle gider. Barkod şubenin kataloğuyla eşlenir (arşivdeki ürün dahil;
 * önce tam eşitlik, yoksa denk biçim yalnız tek ürün çıkarsa: `barkodlariEsle`; bulunmazsa ürünsüz "bilinmeyen barkod"
 * olarak yazılır ve ürün tanıtılınca kendiliğinden bağlanır: `tanitilanBarkodlariBagla`); kesirli birimli ürün ve tutmayan geri alma olay başına reddedilir
 */
export async function okutmalariYaz(
  kisi: StokKisisi,
  belgeId: number,
  gonderim: OkutmaGonderimiGirdisi,
  db: DB = getDb(),
  /** Telefonun bu gönderimden sonra kuyruğunda kalan okutma (KP-48b; Bitir geride kalan cihazı söyler) */
  secenek: { kuyrukta?: number | null } = {},
): Promise<OkutmaSonucu> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const g = girdiOku(okutmaGonderimiSemasi.safeParse(gonderim));
  return olaylariYaz(db, belge.id, belge.branchId, g, { cihaz: g.cihaz, cihazAdi: g.cihazAdi, kuyrukta: kuyruktaOku(secenek.kuyrukta) }, { kisiId: kisi.id, kisiAdi: kisi.name.slice(0, KISI_ADI_EN_COK) });
}

/** Telefonun bildirdiği kuyruk sayısı: tam sayı ve makul aralıkta değilse bilinmiyor (gönderim reddedilmez) */
function kuyruktaOku(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? v : null;
}

export type Gonderim = ReturnType<typeof okutmaGonderimiSemasi.parse>;

/**
 * Olayları yazar (tek işlem). `butun`: elle düzeltmenin iki olayı birlikte yazılır ya da hiçbiri (biri reddedilirse işlem geri
 * alınır, doğal cümle gider); toplu gönderimde reddedilen olay atlanır, kalanı yazılır
 */
async function olaylariYaz(
  db: DB,
  belgeId: number,
  subeId: string,
  g: Gonderim,
  cihaz: { cihaz: string; cihazAdi: string | null; kuyrukta?: number | null },
  yazar: OlayYazari,
  butun = false,
  /** Olay başına görünen ad (kasadan gelen olayların `kisi`'si); yoksa yazarın adı */
  kisiler?: Map<string, string>,
): Promise<OkutmaSonucu> {
  const sonuc = await db.transaction(async (tx) => {
    await subeKilitle(tx, subeId);
    const b = await belgeKilitle(tx, belgeId, subeId);
    return olaylariYazIslemde(tx, b, subeId, g, cihaz, yazar, { butun, kisiler });
  });
  if (sonuc.kapali) throw new UserError(BELGE_KAPALI);
  const { kapali: _k, ...out } = sonuc;
  void _k;
  return out;
}

/**
 * Sayarken ya da iç depoya mal kabulde kimliğini beklemeden okutulan bölüm adları (`bolumId` null, `bolum` dolu): ad bulunur, arşivdeyse
 * geri alınır, yoksa eklenir; iki telefonun aynı adı tek bölümdür. Ad olamayan yazı ve sınıra takılan ad okutmanın notunda kalır, okutma
 * düşmez. `secilen`: listeden seçilip sayıma daha katılmamış kayıtlı bölümler. Şube ve belge kilitli olmalı; yer burada, okutmalar
 * yazılmadan kilitlenir (yazılan okutma bölüm satırını tutar, arşivleme önce yeri kilitler). Dönen: yazılan ad → bölüm ve okutmaları
 * yazılınca sayıma katılacaklar (`okutulanlariSayimaKat`)
 */
async function belgeyeAdlaEkle(tx: Tx, b: Belge, kim: { id: number | null; name: string }, adlar: readonly string[], secilen: readonly number[]): Promise<{ adlar: Map<string, { id: number; ad: string }>; katilacak: number[] }> {
  const out = new Map<string, { id: number; ad: string }>();
  if (!yeniBolumAlirMi(b) || !(adlar.length || secilen.length)) return { adlar: out, katilacak: [] };
  if ((await yeriKilitle(tx, b.branchId, b.depoId)).arsivlendiAt) return { adlar: out, katilacak: [] };
  for (const ad of new Set(adlar)) {
    try {
      out.set(ad, await bolumBulYaDaEkle(tx, kim, b.branchId, b.depoId, ad, { numarayla: true }));
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
    }
  }
  return { adlar: out, katilacak: bolumSayimiMi(b) ? [...[...out.values()].map((x) => x.id), ...secilen] : [] };
}

/** Olay yazımının seçenekleri (`olaylariYazIslemde`) */
export interface OlayYazimSecenegi {
  /** Biri reddedilirse hiçbiri yazılmaz (işlem geri alınır, ilk nedenin cümlesi gider) */
  butun?: boolean;
  /** Olay başına görünen ad (kasadan gelen olayların `kisi`'si); yoksa yazarın adı */
  kisiler?: Map<string, string>;
  /**
   * Dosyadan açılış sayımı (KP-48c; sözleşme › Saat ve sıra): olayın anı dosyadaki andır, cihazın saat farkı yoktur. Alt sınır
   * (belgenin açılışı) UYGULANMAZ; üst sınır varış: an varıştan sonraya düşmez. Telefon ve kasa bunu vermez
   */
  dosya?: boolean;
}

/**
 * Olayların yazımının gövdesi: şube ve belge satırı bu işlemde kilitlenmiş olmalı (`subeKilitle` → `belgeKilitle`). Telefonun,
 * kasanın ve elle düzeltmenin yolu `olaylariYaz`'dır; dosyadan açılış sayımı (src/server/perakende/sayim-dosya.ts) planını
 * aynı kilit altında kurup bunu çağırır. Olaylar 1.000'erli partilerle eklenir (gönderim sınırı yalnız telefonun ve kasanın
 * şemasında: en çok 200). `kapali`: belge okutmaya kapalı (çağıran BELGE_KAPALI fırlatır; işlem geçmişi satırı yazıldı)
 */
export async function olaylariYazIslemde(
  tx: Tx,
  b: Belge,
  subeId: string,
  g: Gonderim,
  cihaz: { cihaz: string; cihazAdi: string | null; kuyrukta?: number | null },
  yazar: OlayYazari,
  secenek: OlayYazimSecenegi = {},
): Promise<OkutmaSonucu & { kapali: boolean }> {
  const t = s.magazaStokOkutmalari;
  const { butun = false, kisiler } = secenek;
  const varis = new Date();
  await temasYaz(tx, b.id, cihaz, yazar, varis);
  const ids = g.olaylar.map((o) => o.id);
  // Önceden yazılmış olayın eşlendiği ürün de döner (bu belgedeyse): yanıtı kaybolan gönderim yeniden gelince telefon o
  // ürünün toplamını da alır (KP-48a; yoksa ekrandaki toplam ve ilerleme sayfa yenilenene kadar eksik kalırdı)
  const oncedenSatirlar = await tx.select({ id: t.id, urunId: t.urunId, belgeId: t.belgeId }).from(t).where(inArray(t.id, ids));
  const onceden = new Map(oncedenSatirlar.map((r) => [r.id, r.belgeId === b.id ? r.urunId : null]));
  const yeni = g.olaylar.filter((o) => !onceden.has(o.id));
  const oncekiler: OkutmaSonucu["sonuclar"] = g.olaylar.filter((o) => onceden.has(o.id)).map((o) => ({ id: o.id, durum: "yinelenen", urunId: onceden.get(o.id) ?? null }));
  const parcalariOf = (id: string) => okutmaParcalari(b.barkodDuzeltmeleri, id);
  const bolunenler = g.olaylar.flatMap((o) => (o.geriAlinan && parcalariOf(o.geriAlinan)[0] !== o.geriAlinan ? parcalariOf(o.geriAlinan) : []));
  const ekUrunler = bolunenler.length ? { ekUrunler: (await tx.selectDistinct({ urunId: t.urunId }).from(t).where(inArray(t.id, bolunenler))).flatMap((r) => r.urunId ?? []) } : {};
  const bos = { ...ekUrunler, yazilan: 0, yinelenen: onceden.size, gec: 0, reddedilen: [] as OkutmaSonucu["reddedilen"], sonuclar: oncekiler, simdi: varis.toISOString(), kapali: false };
  if (!yeni.length) return bos;
  const kabul = okutmaKabulu(b.durum as BelgeDurumu);
  // Önceki sayımların toplamasına okutma girmez: adetleri o sayımlarındır
  if (kabul.kabul === "red" || toplamaMi(b)) {
    const kayitta = !secenek.dosya && (await yazilmayanlariYaz(tx, b, subeId, yeni, cihaz, varis, butun));
    await kapaliyaOkutmaGecmisi(tx, b, subeId, cihaz, yazar, kayitta ? KAYITTAKI_OKUTMALAR : `${yeni.length} okutma yazılmadı`);
    return { ...bos, kapali: true };
  }
  // Katalogla eşleme (yalnız belgenin şubesi; başka şubenin ürün kimliği bilinmeyen sayılır)
  const barkodlar = [...new Set(yeni.map((o) => okutmaBarkodu(o.barkod)).filter((x): x is string => !!x))];
  // Geri almalar: geri alınan olay bu belgede (önceki gönderimde ya da bu gönderimde) olmalı, bir kez geri alınır
  // Bölünmüş okutmanın yerinde parçaları durur (docs/MAGAZA-STOK.md › Barkodu düzeltme): onlar da okunur
  const geriIds = [...new Set([...yeni.map((o) => o.geriAlinan).filter((x): x is string => !!x), ...bolunenler])];
  const eskiler = new Map(
    (geriIds.length ? await tx.select({ id: t.id, belgeId: t.belgeId, urunId: t.urunId, barkod: t.barkod, barkodNorm: t.barkodNorm, adet: t.adet, geriAlinan: t.geriAlinan, baglandiAt: t.baglandiAt, duzeltmeId: t.duzeltmeId, bolum: t.bolum, bolumId: t.bolumId }).from(t).where(inArray(t.id, geriIds)) : []).map((r) => [r.id, r]),
  );
  // Elle düzeltmenin yeni olayı düzelttiği okutmanın kilit altındaki ürününde kalır (barkod o arada üründen alınmış ya da başka
  // ürüne geçmiş olsa da) ve "sonradan bağlandı" ile "barkodu düzeltildi" işaretlerini taşır; yalnız ürününü bekleyen okutmada barkodla yeniden eşlenir
  const duzeltilen = butun ? eskiler.get(geriIds[0] ?? "") : undefined;
  // Okutmanın bölümü: seçilen (null: bölümsüz seçildi), söylenmediyse belgenin varsayılanı. Bu yerin bölümü değilse bölümsüz
  // yazılır, okutma düşmez. Geri alma asılınınkini, elle düzeltmenin yeni olayı düzelttiği okutmanınkini taşır
  const varsayilanBolum = b.sayimBolumleri ? b.sayimBolumleri.varsayilan : b.bolumId;
  const bolumAdlari = await okutmaBolumleri(tx, b, [varsayilanBolum, ...yeni.map((o) => o.bolumId)]);
  const { adlar: yeniAdlar, katilacak } =
    duzeltilen || secenek.dosya
      ? { adlar: new Map<string, { id: number; ad: string }>(), katilacak: [] }
      : await belgeyeAdlaEkle(
          tx,
          b,
          { id: yazar.kisiId, name: yazar.kisiAdi },
          yeni.flatMap((o) => (o.bolumId === null && o.bolum && !o.geriAlinan ? [o.bolum] : [])),
          yeni.flatMap((o) => (o.sayimaKat && o.bolumId && !o.geriAlinan ? [o.bolumId] : [])),
        );
  const bolumuOf = (o: (typeof yeni)[number]): { bolum: string | null; bolumId: number | null } => {
    if (duzeltilen) return { bolum: duzeltilen.bolum, bolumId: duzeltilen.bolumId };
    const adla = o.bolumId === null && o.bolum ? yeniAdlar.get(o.bolum) : undefined;
    if (adla) return { bolum: adla.ad, bolumId: adla.id };
    const id = o.bolumId === undefined ? varsayilanBolum : o.bolumId;
    const ad = id === null ? undefined : bolumAdlari.get(id);
    return ad === undefined ? { bolum: o.bolum, bolumId: null } : { bolum: ad, bolumId: id };
  };
  const urunuOf = (o: (typeof yeni)[number]) => (duzeltilen && !o.geriAlinan ? duzeltilen.urunId : o.urunId);
  const urunIdleri = [...new Set(yeni.map(urunuOf).filter((x): x is number => x != null))];
  const u = s.perakendeUrunler;
  const byId = new Map<number, EslesenUrun>((urunIdleri.length ? await tx.select(ESLESEN_ALANLAR).from(u).where(and(eq(u.branchId, subeId), inArray(u.id, urunIdleri))) : []).map((r) => [r.id, r]));
  // Kasanın ürün kimliğiyle gönderdiği okutma da barkodla gelenin kuralına uyar: geri alınan içe aktarmanın ürünü tanınmaz,
  // okutma bekler. Kod ürünün barkodu değilse (stok kodu) ya da hiç yoksa ürününde kalır: barkodla yeniden bağlanamazdı.
  // Kod artık başka bir ürünün barkoduysa (içe aktarma onu satıştaki ürüne geçirdi) okutma o ürünündür
  const arsivdekiler = duzeltilen ? [] : [...byId.values()].filter((r) => r.arsivlendiAt).map((r) => r.id);
  const geriAlinanlar = arsivdekiler.length ? await geriArsivlenenOku(tx, subeId, arsivdekiler) : null;
  const barkoduylaBekler = (r: EslesenUrun, norm: string | null) => !!geriAlinanlar?.has(r.id) && !!norm && !!r.barkod && (norm === r.barkod || barkodDenkleri(norm).includes(r.barkod));
  const byBarkod = await barkodlariEsle(tx, subeId, barkodlar);
  const barkoduBaskasinda = (r: EslesenUrun, norm: string | null) => {
    const sahip = geriAlinanlar?.has(r.id) && norm ? byBarkod.get(norm) : undefined;
    return !!sahip && sahip.id !== r.id;
  };
  // Barkoddan bulunan ürün toplamlara da girer
  for (const r of byBarkod.values()) byId.set(r.id, r);
  const urunler = [...byId.values()];
  // Belgedeki toplamlar: ürün başına, ürüne bağlanmamış olayda barkod başına (okumadaki bilinmeyen barkod gruplamasıyla aynı)
  const anahtar = (urunId: number | null, barkod: string | null) => (urunId != null ? `u${urunId}` : `b${barkod ?? ""}`);
  const bilinmeyenKodlar = [...new Set(yeni.map((o) => okutmaBarkodu(o.barkod) ?? o.barkod).filter((x): x is string => !!x))];
  const toplamlar = new Map<string, number>();
  if (urunler.length || bilinmeyenKodlar.length) {
    const kod = sql`coalesce(${t.barkodNorm}, ${t.barkod})`;
    const rows = await tx
      .select({ urunId: t.urunId, kod: sql<string | null>`${kod}`, adet: sql<string>`sum(${t.adet})` })
      .from(t)
      .where(
        and(
          eq(t.belgeId, b.id),
          or(urunler.length ? inArray(t.urunId, urunler.map((r) => r.id)) : undefined, bilinmeyenKodlar.length ? and(isNull(t.urunId), inArray(kod, bilinmeyenKodlar)) : undefined),
        ),
      )
      .groupBy(t.urunId, kod);
    for (const r of rows) {
      const k = anahtar(r.urunId, r.kod);
      toplamlar.set(k, (toplamlar.get(k) ?? 0) + Number(r.adet));
    }
  }
  const geriAlinmis = new Set(
    geriIds.length ? (await tx.select({ g: t.geriAlinan }).from(t).where(and(eq(t.belgeId, b.id), inArray(t.geriAlinan, geriIds)))).map((r) => r.g!) : [],
  );
  const reddedilen: OkutmaSonucu["reddedilen"] = [];
  const red = (id: string, neden: OkutmaRedNedeni) => reddedilen.push({ id, neden, metin: OKUTMA_RED_NEDENLERI[neden] });
  const gec = kabul.kabul === "gec";
  const satirlar: (typeof t.$inferInsert)[] = [];
  // Bölünmüş okutmanın geri almasının ikinci ve sonraki satırları: gönderimde olayları yok
  const ekSatirlar = new Set<string>();
  // Telefonun kamera listesinde değişen adet, geri alma ve ekleme olarak aynı anla gelir (sayim-ekrani.tsx › adetAyarla). Okutma bu
  // arada bölündüyse yeni adet hangi parçanın, bilinemez: ikisi de, üstüne yapılan değişiklikler de reddedilir. Üstüne yapılan
  // sonraki gönderimle gelirse asılı hiçbir yerde yoktur (kapalı belgenin kaydında duran okutmanınki bu değildir)
  const bolundu = new Set<string>();
  if (!butun && !secenek.dosya && !kisiler && b.barkodDuzeltmeleri?.some((x) => x.bolunen)) {
    const gelen = new Set(yeni.map((o) => o.id));
    const durur = (id: string) => parcalariOf(id).length > 1 && parcalariOf(id).some((x) => !geriAlinmis.has(x));
    const yok = (id: string) => eskiler.get(id)?.belgeId !== b.id && !gelen.has(id) && !yazilmayanBul(b.kasaBildirimleri?.yazilmayan?.cihazlar, okutmaIzi(id));
    for (const grup of Map.groupBy(yeni, (o) => o.zaman.getTime()).values()) {
      const ekler = grup.some((o) => !o.geriAlinan);
      if (grup.some((o) => o.geriAlinan && (bolundu.has(o.geriAlinan) || (ekler && (durur(o.geriAlinan) || yok(o.geriAlinan)))))) for (const o of grup) bolundu.add(o.id);
    }
  }
  // Anı belgenin açılışına çekilen olaylar (cihazın saati kuyruktayken düzelmiş): işlem geçmişine düşer
  const kirpilan = new Set<string>();
  for (const o of yeni) {
    if (bolundu.has(o.id)) {
      red(o.id, "okutma_bolundu");
      continue;
    }
    const zaman = secenek.dosya ? olayAni(o.zaman, varis, varis) : olayAni(o.zaman, g.gonderim, varis, b.acildiAt);
    if (!secenek.dosya && zaman.getTime() > olayAni(o.zaman, g.gonderim, varis).getTime()) kirpilan.add(o.id);
    const ortak = { belgeId: b.id, ...bolumuOf(o), not: o.not, kisiId: yazar.kisiId, kisiAdi: kisiler?.get(o.id) ?? yazar.kisiAdi, cihaz: cihaz.cihaz, cihazAdi: cihaz.cihazAdi, zaman, istemciZamani: o.zaman, varisAt: varis, gec };
    if (o.geriAlinan) {
      const asil = eskiler.get(o.geriAlinan);
      if (!asil || asil.belgeId !== b.id) {
        red(o.id, "geri_alinan_yok");
        continue;
      }
      if (asil.geriAlinan) {
        red(o.id, "geri_alma_geri_alinmaz");
        continue;
      }
      // Bölünmüş okutmanın geri alması duran parçalarının hepsini geri alır; bölünmemişte tek parça kendisidir
      const parcalar = parcalariOf(asil.id);
      const duran = parcalar.flatMap((id) => (geriAlinmis.has(id) ? [] : (eskiler.get(id) ?? [])));
      if (!duran.length) {
        red(o.id, "zaten_geri_alindi");
        continue;
      }
      if (o.adet !== -asil.adet) {
        red(o.id, "geri_alinan_tutmuyor");
        continue;
      }
      // Elle verilen yeni adet hangi parçanın, bilinemez
      if (duzeltilen && parcalar.length > 1 && yeni.some((x) => !x.geriAlinan)) {
        red(o.id, "okutma_bolundu");
        continue;
      }
      for (const [i, p] of duran.entries()) {
        geriAlinmis.add(p.id);
        const k = anahtar(p.urunId, p.barkodNorm ?? p.barkod);
        toplamlar.set(k, (toplamlar.get(k) ?? 0) - p.adet);
        const id = i ? randomUUID() : o.id;
        if (i) ekSatirlar.add(id);
        satirlar.push({ ...ortak, id, urunId: p.urunId, barkod: p.barkod, barkodNorm: p.barkodNorm, adet: -p.adet, geriAlinan: p.id, baglandiAt: p.baglandiAt, duzeltmeId: p.duzeltmeId, bolum: p.bolum, bolumId: p.bolumId });
      }
      continue;
    }
    const norm = okutmaBarkodu(o.barkod);
    // Şema ham barkodu sınırlar; Unicode'a göre düzeltilen metin uzayabilir (veritabanının kısıtı gönderimi düşürmesin)
    if ((o.barkod?.length ?? 0) > BARKOD_EN_COK || (norm?.length ?? 0) > BARKOD_EN_COK) {
      red(o.id, "barkod_uzun");
      continue;
    }
    const urunId = urunuOf(o);
    const secilen = urunId != null ? byId.get(urunId) : undefined;
    const urun = (secilen && !barkoduylaBekler(secilen, norm) && !barkoduBaskasinda(secilen, norm) ? secilen : undefined) ?? (norm ? byBarkod.get(norm) : undefined) ?? null;
    if (urun && !adetleSayilir(urun.satisBirimi)) {
      red(o.id, "adetle_sayilmiyor");
      continue;
    }
    if (!urun && !o.barkod) {
      // Elle seçilen ürün bu şubenin kataloğunda yok: ürünsüz ve barkodsuz olay yazılamaz
      red(o.id, "urun_yok");
      continue;
    }
    const k = anahtar(urun?.id ?? null, norm ?? o.barkod);
    const toplam = (toplamlar.get(k) ?? 0) + o.adet;
    if (toplam > SATIR_TOPLAM_EN_COK) {
      red(o.id, "toplam_cok");
      continue;
    }
    toplamlar.set(k, toplam);
    const satir = { ...ortak, id: o.id, urunId: urun?.id ?? null, barkod: o.barkod, barkodNorm: norm, adet: o.adet, geriAlinan: null, baglandiAt: urun ? (duzeltilen?.baglandiAt ?? null) : null, duzeltmeId: duzeltilen?.duzeltmeId ?? null };
    satirlar.push(satir);
    // Aynı gönderimde sonradan gelen geri alma bu olayı bulsun
    eskiler.set(o.id, { id: o.id, belgeId: b.id, urunId: satir.urunId, barkod: satir.barkod, barkodNorm: satir.barkodNorm, adet: o.adet, geriAlinan: null, baglandiAt: satir.baglandiAt, duzeltmeId: satir.duzeltmeId, bolum: satir.bolum, bolumId: satir.bolumId });
  }
  if (butun && reddedilen.length) throw new UserError(reddedilen[0].metin);
  // Geri alma, aynı gönderimdeki olayı geri alıyorsa ondan sonra gelir: yukarıdaki sıra korunur
  const yazilanIds: string[] = [];
  for (let i = 0; i < satirlar.length; i += 1000) {
    for (const r of await tx.insert(t).values(satirlar.slice(i, i + 1000)).onConflictDoNothing().returning({ id: t.id })) yazilanIds.push(r.id);
  }
  const olaySatirlari = satirlar.filter((x) => !ekSatirlar.has(x.id!));
  const yazilan = yazilanIds.filter((id) => !ekSatirlar.has(id)).length;
  if (yazilan && katilacak.length) await okutulanlariSayimaKat(tx, b, { id: yazar.kisiId, name: yazar.kisiAdi }, katilacak);
  const yinelenen = onceden.size + (olaySatirlari.length - yazilan);
  // Kapalıyken yazılmayıp kayda geçen okutma şimdi belgeye girdi: kayıttan düşer. Yazılmamış okutmanın geri alması belgede
  // asılını bulamaz, kayıttakinden düşer
  if (b.kasaBildirimleri?.yazilmayan) {
    const girenler = new Set(yazilanIds);
    const geriAlinanlar = satirlar.flatMap((x) => (x.geriAlinan && girenler.has(x.id!) ? [okutmaIzi(x.geriAlinan)] : []));
    // Bölünmüş okutmanın kendisi de: kayıttaki geri alması ya da düzeltmesi onun iziyle durabilir
    const bolunen = yeni.flatMap((o) => (o.geriAlinan && girenler.has(o.id) ? [okutmaIzi(o.geriAlinan)] : []));
    const kalan = yazilmayanCikar(b.kasaBildirimleri.yazilmayan.cihazlar, new Set(yazilanIds.map(okutmaIzi)), new Set([...geriAlinanlar, ...bolunen]));
    if (kalan) await yazilmayanKaydet(tx, b, kalan);
    const asilsiz = new Set(reddedilen.filter((x) => x.neden === "geri_alinan_yok").map((x) => x.id));
    const geriAlmalar = yeni.filter((o) => asilsiz.has(o.id));
    if (geriAlmalar.length) await yazilmayanlariYaz(tx, b, subeId, geriAlmalar, cihaz, varis);
  }
  const cihazAdi = cihaz.cihazAdi ?? cihaz.cihaz;
  const kirpik = yazilanIds.filter((id) => kirpilan.has(id)).length;
  if (kirpik) {
    await gecmiseYaz(
      tx,
      { id: yazar.kisiId, name: yazar.kisiAdi },
      subeId,
      "Okutmanın anı belgeden önceydi",
      `${belgeEtiketi(b)}: ${kirpik} okutmanın anı cihazın saatine göre belgenin açılışından önceydi (cihaz ${cihazAdi}); anı açılış anı sayıldı`,
    );
  }
  if (gec && yazilan > 0) {
    await bitmisSayimiYenile(tx, b, kabul.hedef, { id: yazar.kisiId, name: yazar.kisiAdi }, varis, {
      action: "Stok sayımına geç okutma geldi",
      neden: `${yazilan} okutma bitişten sonra geldi (cihaz ${cihazAdi})`,
    });
  } else if (yazilan > 0 && bolumSayimiMi(b)) await okutmalariEsitle(tx, b, { id: yazar.kisiId, name: yazar.kisiAdi }, varis);
  const yazilanSet = new Set(yazilanIds);
  const sonuclar: OkutmaSonucu["sonuclar"] = [
    ...oncekiler,
    ...olaySatirlari.map((x) => (yazilanSet.has(x.id!) ? { id: x.id!, durum: "yazildi" as const, urunId: x.urunId ?? null } : { id: x.id!, durum: "yinelenen" as const, urunId: x.urunId ?? null })),
  ];
  return { ...ekUrunler, yazilan, yinelenen, gec: gec ? yazilan : 0, reddedilen, sonuclar, simdi: varis.toISOString(), kapali: false };
}

/**
 * Kapalı belgeye okutma geldiğinin işlem geçmişi satırı. Kuyruğu boşalmayan cihaz aynı gönderimi yeniden dener: belge ve cihaz
 * başına 24 saatte bir satır (gerçek kayıtları örtmesin). Kalıcı çözüm istemcide: `belge_kapali` alınca olaylar düşer (KP-48a).
 * Satır yenilenmediği için kayda geçen okutmaların sayısını değil, nerede okunduğunu söyler
 */
async function kapaliyaOkutmaGecmisi(tx: Tx, b: Belge, subeId: string, cihaz: { cihaz: string; cihazAdi: string | null }, yazar: OlayYazari, ne: string): Promise<void> {
  const onek = `${belgeEtiketi(b)} (${DURUM_ADI[b.durum as BelgeDurumu]}), cihaz ${cihaz.cihazAdi ?? cihaz.cihaz}:`;
  const al = s.activityLog;
  const [onceki] = await tx
    .select({ id: al.id })
    .from(al)
    .where(and(eq(al.branchId, subeId), eq(al.action, KAPALI_BELGEYE_OKUTMA), sql`starts_with(${al.detail}, ${onek})`, sql`${al.at} > now() - interval '24 hours'`))
    .limit(1);
  if (!onceki) await gecmiseYaz(tx, { id: yazar.kisiId, name: yazar.kisiAdi }, subeId, KAPALI_BELGEYE_OKUTMA, `${onek} ${ne}`);
}

/** Okutmanın kimliğinin yazılmayanlar kaydındaki kısa izi */
const okutmaIzi = (id: string) => createHash("sha256").update(id.toLowerCase()).digest("base64url").slice(0, 12);

/** Yazılmayanlar kaydını belgenin satırına yazar (boşaldıysa kaldırır); `b` de güncellenir, aynı işlemin sonraki yazımı eskisini geri koymaz */
async function yazilmayanKaydet(tx: Tx, b: Belge, cihazlar: YazilmayanCihaz[]): Promise<void> {
  const { yazilmayan: _eski, ...kalan } = b.kasaBildirimleri ?? {};
  void _eski;
  b.kasaBildirimleri = cihazlar.length ? { ...kalan, yazilmayan: { surum: b.surum, anahtar: "okutma", cihazlar } } : kalan;
  await tx.update(s.magazaStokBelgeleri).set({ kasaBildirimleri: b.kasaBildirimleri }).where(eq(s.magazaStokBelgeleri.id, b.id));
}

/**
 * Kapanmış belgeye gelen okutmalar belgeye girmez, ama barkodu, ürünü ve adediyle belgenin kaydına geçer (docs/MAGAZA-STOK.md ›
 * Yazılmayan okutmalar). Belgenin sürümü, satırları ve değişme anı aynı kalır. Belge satırı kilitli okunmuş olmalı. Geri alma
 * açık belgenin kurallarıyla sayılır: bölünmüş okutmanınki duran parçalarının her birinden (kendi ürünü ve adediyle) düşer, elle
 * yeni adet verilmişse parçalara bölünmez, duran parçaların toplamıyla farkı okutulan ürüne yazılır. Kayıtta gösterilecek okutma
 * varsa true
 */
async function yazilmayanlariYaz(tx: Tx, b: Belge, subeId: string, gelen: Gonderim["olaylar"], cihaz: { cihaz: string; cihazAdi: string | null }, an: Date, duzeltme = false): Promise<boolean> {
  const o = s.magazaStokOkutmalari;
  const u = s.perakendeUrunler;
  const parcalar = gelen.flatMap((x) => (x.geriAlinan ? okutmaParcalari(b.barkodDuzeltmeleri, x.geriAlinan).filter((id) => id !== x.geriAlinan) : []));
  const duran = new Map(
    (parcalar.length
      ? await tx
          .select({ id: o.id, adet: o.adet })
          .from(o)
          .where(and(eq(o.belgeId, b.id), inArray(o.id, parcalar), sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`))
      : []
    ).map((r) => [r.id, r.adet]),
  );
  const duranlari = (id: string) => okutmaParcalari(b.barkodDuzeltmeleri, id).filter((x) => duran.has(x));
  const yeniAdetli = duzeltme && gelen.some((x) => !x.geriAlinan);
  const okutmalar = yeniAdetli
    ? gelen
    : gelen.flatMap((x) => {
        const l = x.geriAlinan ? duranlari(x.geriAlinan) : [];
        // İkinci parçanın kimliği ilkinden türer: yeniden gelen gönderim aynı izi bulur
        return l.length ? l.map((id, i) => ({ ...x, id: i ? `${x.id}:${id}` : x.id, geriAlinan: id, adet: -duran.get(id)! })) : [x];
      });
  const geriIds = [...new Set(okutmalar.map((x) => x.geriAlinan).filter((x): x is string => !!x))];
  const urunIds = [...new Set(okutmalar.map((x) => x.urunId).filter((x): x is number => x != null))];
  const kodlar = [...new Set(okutmalar.map((x) => okutmaBarkodu(x.barkod)).filter((x): x is string => !!x))];
  const asillar = new Map(
    (geriIds.length ? await tx.select({ id: o.id, urunId: o.urunId, barkod: o.barkod, barkodNorm: o.barkodNorm, adet: o.adet, geriAlinan: o.geriAlinan, duzeltmeId: o.duzeltmeId }).from(o).where(and(eq(o.belgeId, b.id), inArray(o.id, geriIds))) : []).map((r) => [r.id, r]),
  );
  const geriAlinmis = new Set(asillar.size ? (await tx.select({ g: o.geriAlinan }).from(o).where(and(eq(o.belgeId, b.id), inArray(o.geriAlinan, [...asillar.keys()])))).map((r) => r.g) : []);
  const belgedeki = (asil: { id: string; adet: number; geriAlinan: string | null } | undefined, adet: number): BelgedekiAsil =>
    !asil ? "yok" : asil.geriAlinan || (geriAlinmis.has(asil.id) && !duranlari(asil.id).length) || adet !== -asil.adet ? "uymaz" : "uygun";
  for (const r of asillar.values()) if (r.urunId != null) urunIds.push(r.urunId);
  const urunler = new Map((urunIds.length ? await tx.select({ id: u.id, barkod: u.barkod }).from(u).where(and(eq(u.branchId, subeId), inArray(u.id, urunIds))) : []).map((r) => [r.id, r]));
  const eslesen = await barkodlariEsle(tx, subeId, kodlar);
  const onceki = b.kasaBildirimleri?.yazilmayan?.cihazlar;
  const kayit = yazilmayanEkle(onceki, {
    cihaz: cihaz.cihaz,
    cihazAdi: cihaz.cihazAdi,
    an: an.toISOString(),
    duzeltme,
    devamiOlabilir: cihaz.cihaz.startsWith("kasa:") && okutmalar.length >= KASA_OLAY_PARCASI,
    okutmalar: okutmalar.map((x) => {
      const asil = x.geriAlinan ? asillar.get(x.geriAlinan) : undefined;
      // Elle düzeltilmiş okutma belgede geçtiği ürünün satırındadır: okutulan koduyla değil o ürünle yazılır
      const norm = asil ? (asil.duzeltmeId ? null : (asil.barkodNorm ?? asil.barkod)) : (okutmaBarkodu(x.barkod) ?? x.barkod);
      const urun = urunler.get((asil ? asil.urunId : x.urunId) ?? 0);
      return {
        iz: okutmaIzi(x.id),
        barkod: norm ?? urun?.barkod ?? null,
        // Başka şubenin ürünü ya da silinmiş ürün kimliğiyle durur: adedi yine kayda geçer
        urunId: urun?.id ?? (norm ? eslesen.get(norm)?.id : undefined) ?? (norm ? null : x.urunId),
        adet: yeniAdetli && x.geriAlinan && duranlari(x.geriAlinan).length ? -duranlari(x.geriAlinan).reduce((n, id) => n + duran.get(id)!, 0) : x.adet,
        ...(x.geriAlinan ? { asil: { iz: okutmaIzi(x.geriAlinan), belgede: belgedeki(asil, x.adet) } } : {}),
      };
    }),
  });
  if (kayit) await yazilmayanKaydet(tx, b, kayit);
  return yazilmayanVar(kayit ?? onceki);
}

/**
 * Cihazın son teması (KP-48b): belge, cihaz ve kişi başına son gönderimin anı ve telefonun bildirdiği kuyruk. Gönderim kapalı
 * belgeye de gelse yazılır (cihaz hâlâ gönderiyor); düzeltmenin reddi işlemi geri alırsa temas da yazılmamış olur. Kasanın
 * satırına kişi adı yazılmaz: kasada okutan her olayda değişebilir, görünen ad son okutmanınkidir (sayimCihazlari)
 */
async function temasYaz(tx: Tx, belgeId: number, cihaz: { cihaz: string; cihazAdi: string | null; kuyrukta?: number | null }, yazar: OlayYazari, an: Date): Promise<void> {
  const c = s.magazaStokCihazlari;
  const deger = { kisiAdi: yazar.kisiId == null ? null : yazar.kisiAdi.slice(0, 80), sonTemas: an, kuyrukta: cihaz.kuyrukta ?? null };
  await tx
    .insert(c)
    .values({ belgeId, cihaz: cihaz.cihaz, kisiId: yazar.kisiId ?? 0, cihazAdi: cihaz.cihazAdi?.slice(0, 80) ?? null, ...deger })
    .onConflictDoUpdate({ target: [c.belgeId, c.cihaz, c.kisiId], set: { ...deger, cihazAdi: sql`coalesce(excluded.cihaz_adi, ${c.cihazAdi})` } });
}

/**
 * Elle adet düzeltmesi: "geri al + yeni olay" (sözleşme › İlk okutma anı). Geri alınan olayın eksi eşi ve yeni adetli olay tek
 * gönderimde, tek işlemde yazılır; ikisinin kimliği istemciden gelir (tekrar zararsız). Yeni adet 0 ise yalnız geri alınır
 */
export async function adetDuzelt(
  kisi: StokKisisi,
  belgeId: number,
  girdi: { olayId: string; yeniAdet: number; geriAlmaId: string; yeniOlayId?: string | null; cihaz: string; cihazAdi?: string | null; zaman: string; gonderim: string; kuyrukta?: number | null },
  db: DB = getDb(),
): Promise<OkutmaSonucu> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  if (typeof girdi?.olayId !== "string") throw new UserError(magazaHata.tr.belge.okutma.duzeltilecekYok);
  const t = s.magazaStokOkutmalari;
  const [asil] = /^[0-9a-f-]{36}$/i.test(girdi.olayId)
    ? await db.select().from(t).where(and(eq(t.id, girdi.olayId.toLowerCase()), eq(t.belgeId, belge.id)))
    : [];
  if (asil?.geriAlinan) throw new UserError(OKUTMA_RED_NEDENLERI.geri_alma_geri_alinmaz);
  if (!Number.isInteger(girdi.yeniAdet) || girdi.yeniAdet < 0) throw new UserError(magazaHata.tr.belge.okutma.yeniAdet);
  if (girdi.yeniAdet > 0 && !girdi.yeniOlayId) throw new UserError(magazaHata.tr.belge.okutma.yeniKimlik);
  // Yeni olayın ürünü bu okumadan değil, belge kilidi altındaki okutmadan gelir (olaylariYazIslemde › duzeltilen)
  const gonderimi = (x: { id: string; adet: number; barkod: string | null; urunId: number | null; bolum: string | null; not: string | null }) => {
    const olaylar = [
      { id: girdi.geriAlmaId, adet: -x.adet, geriAlinan: x.id, barkod: x.barkod, urunId: x.urunId, bolum: x.bolum, zaman: girdi.zaman },
      ...(girdi.yeniAdet > 0 ? [{ id: girdi.yeniOlayId!, adet: girdi.yeniAdet, barkod: x.barkod, urunId: x.urunId, bolum: x.bolum, not: x.not, zaman: girdi.zaman }] : []),
    ];
    return girdiOku(okutmaGonderimiSemasi.safeParse({ cihaz: girdi.cihaz, cihazAdi: girdi.cihazAdi ?? null, gonderim: girdi.gonderim, olaylar }));
  };
  const kuyrukta = kuyruktaOku(girdi.kuyrukta);
  const yazar = { kisiId: kisi.id, kisiAdi: kisi.name.slice(0, KISI_ADI_EN_COK) };
  if (!asil) {
    // Düzeltilen okutma da belge kapandıktan sonra gelmiş ve yazılmamış olabilir: adedi yazılmayanların kaydında düzeltilir
    const kapali = await db.transaction(async (tx) => {
      await subeKilitle(tx, belge.branchId);
      const b = await belgeKilitle(tx, belge.id, belge.branchId);
      const kapali = okutmaKabulu(b.durum as BelgeDurumu).kabul === "red";
      const kayittaki = yazilmayanBul(b.kasaBildirimleri?.yazilmayan?.cihazlar, okutmaIzi(girdi.olayId));
      if (!kayittaki) return kapali;
      const g = gonderimi({ id: girdi.olayId, ...kayittaki, bolum: null, not: null });
      const cihaz = { cihaz: g.cihaz, cihazAdi: g.cihazAdi, kuyrukta };
      const varis = new Date();
      await temasYaz(tx, b.id, cihaz, yazar, varis);
      await yazilmayanlariYaz(tx, b, belge.branchId, g.olaylar, cihaz, varis, true);
      if (kapali) await kapaliyaOkutmaGecmisi(tx, b, belge.branchId, cihaz, yazar, KAYITTAKI_OKUTMALAR);
      return kapali;
    });
    throw new UserError(kapali ? BELGE_KAPALI : OKUTMA_RED_NEDENLERI.geri_alinan_yok);
  }
  const g = gonderimi(asil);
  return olaylariYaz(db, belge.id, belge.branchId, g, { cihaz: g.cihaz, cihazAdi: g.cihazAdi, kuyrukta }, yazar, true);
}

/**
 * Okutmaların bölümünü yerinde değiştirir (`stok.say`; docs/MAGAZA-STOK.md › Depo bölümleri): tek okutma ya da bir bölümde (null:
 * bölümsüz) okutulanların hepsi, istenirse tek ürün; bütün cihazların canlı okutmaları. Yalnız belge okutmaya açıkken. Hedef bu
 * deponun etkin bölümü ya da bölümsüz. Adet ve an değişmez; bölüm kasaya gitmediği için sürüm de değişmez. `okutmaIds`: değişen
 * okutmalar; geri verilirse yalnız onların bölümü yeniden değişir (Tamamla'da yanlış yanıtı düzeltmek)
 */
export async function okutmaBolumuDegistir(kisi: StokKisisi, belgeId: number, secim: OkutmaBolumuSecimi, hedefBolumId: unknown, db: DB = getDb()): Promise<{ okutma: number; okutmaIds: string[] }> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const p = girdiOku(okutmaBolumuSemasi.safeParse(secim));
  if (hedefBolumId !== null && !bolumKimligiMi(hedefBolumId)) throw new UserError(BOLUM_YOK);
  return db.transaction(async (tx) => {
    const sube = await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    if (!okutmayaAcikMi(b.durum)) throw new UserError(BELGE_KAPALI);
    const yer = okutmaYeri(b);
    if (!yer) throw new UserError(BOLUM_YOK);
    await depoluBelgeKapisi(tx, sube, b);
    if (yer.yer === null) await magazaKilidi(tx, b.branchId, "share");
    const hedef = hedefBolumId === null ? null : await secilenBolum(tx, b.branchId, yer, hedefBolumId);
    if (hedef && b.sayimBolumleri && !b.sayimBolumleri.bolumler.some((x) => x.id === hedef.id)) throw new UserError(magazaHata.tr.belge.bolumSayimi.sayimdaDegil);
    const o = s.magazaStokOkutmalari;
    const kosul =
      "okutmaId" in p
        ? inArray(o.id, okutmaParcalari(b.barkodDuzeltmeleri, p.okutmaId))
        : "okutmaIds" in p
          ? sql`${o.id} = any(${`{${p.okutmaIds.flatMap((x) => okutmaParcalari(b.barkodDuzeltmeleri, x)).join(",")}}`}::uuid[])`
          : and(p.kaynakBolumId === null ? isNull(o.bolumId) : eq(o.bolumId, p.kaynakBolumId), p.urunId === undefined ? undefined : eq(o.urunId, p.urunId));
    const rows = await tx
      .update(o)
      .set({ bolumId: hedef?.id ?? null, bolum: hedef?.ad ?? null })
      .where(and(eq(o.belgeId, b.id), kosul, isNull(o.geriAlinan), sql`${o.bolumId} is distinct from ${hedef?.id ?? null}::int`, sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`))
      .returning({ id: o.id });
    if (rows.length) {
      const kaynak = "kaynakBolumId" in p ? p.kaynakBolumId : null;
      const kaynakAdi = !("kaynakBolumId" in p) ? "" : ` (${kaynak === null ? "Bölümsüz" : ((await okutmaBolumleri(tx, b, [kaynak])).get(kaynak) ?? "Bölümsüz")} bölümünden)`;
      await gecmiseYaz(tx, kisi, b.branchId, "Okutmaların bölümü değişti", `${belgeEtiketi(b)}: ${rows.length} okutma${kaynakAdi} → ${hedef?.ad ?? "Bölümsüz"}`);
      if (bolumSayimiMi(b)) await bolumleriEsitle(tx, b);
    }
    return { okutma: rows.length, okutmaIds: rows.map((r) => r.id) };
  });
}

// ---------------------------------------------------------------- Mağazanın eylemleri

export interface EylemSonucu {
  id: number;
  durum: BelgeDurumu;
  surum: number;
  /**
   * Belge kasaya gidecekken (bitir, tamamla, onay) kasanın stok belgesini desteklemediği ya da desteği bilinmediği durumun
   * doğal cümlesi (sözleşme › Sürüm uyumu; KP-48b gösterir): belge yine yazılır, kasa destekleyince çeker. Destekliyorsa null
   */
  kasaUyarisi?: string | null;
}

/** Kasaya giden eylemin sonucuna kasanın stok desteğinin uyarısını ekler (okunamazsa "bilinmiyor"un cümlesi) */
async function kasaUyarisiyla(db: DB, subeId: string, sonuc: EylemSonucu): Promise<EylemSonucu> {
  const { uyari } = await kasaStokDestegi(subeId, db);
  return { ...sonuc, kasaUyarisi: uyari };
}

/**
 * Belgenin kasaya giden biçimi listenin tek sayfasına sığmıyor (sözleşme › Sınırlar: liste en çok 1 MB, en büyük belge tek
 * sayfaya sığar). 12.000 satır kısa barkodla sığar; uzun barkod ve stok koduyla (40'ar karakter) aşabilir. Bitir, tamamla ve
 * onay yazdıktan sonra işlemin içinde denetler: sığmazsa işlem geri alınır, doğal cümle gider
 */
const KASAYA_SIGMAZ = "kasaya tek parça gidemeyecek kadar büyük (barkodlar ve stok kodları uzun)";

async function kasayaSigmazMi(tx: Tx, belgeId: number): Promise<boolean> {
  const [b] = await tx.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, belgeId));
  return !!b && (await kasayaSigmaz(tx, b));
}

/** Bilinmeyen barkodlu, geri alınmamış okutma sayısı (ürünsüz olaylar) */
async function bilinmeyenSayisi(tx: Exec, belgeId: number): Promise<number> {
  const t = s.magazaStokOkutmalari;
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(t)
    .where(and(eq(t.belgeId, belgeId), isNull(t.urunId), isNull(t.geriAlinan), sql`not exists (select 1 from ${t} g where g.geri_alinan = ${t.id})`));
  return Number(r?.n ?? 0);
}

/** Okutması bölüme yazılmış sayım, önceki sayımların toplamasında seçilmez (`sayimSecilir`) */
const bolumeOkutulmus = (belgeId: SQL | typeof s.magazaStokBelgeleri.id) =>
  sql<boolean>`exists (select 1 from magaza_stok_okutmalari bo where bo.belge_id = ${belgeId} and bo.bolum_id is not null and bo.geri_alinan is null and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = bo.id))`;

/** Bilinmeyen barkodun ürününü şimdi eklemek bu sayımda ne yapar */
async function bilinmeyenHaliOku(db: Exec, b: Belge): Promise<BilinmeyenHali> {
  const durum = b.durum as BelgeDurumu;
  const stoksuz = durum === "iptal" || durum === "geri_cekildi";
  if (!stoksuz && !(KAPANAN_DURUMLAR as readonly string[]).includes(durum)) return "acik";
  if (b.egitim) return "stoksuz";
  const [{ bolumlu }] = (await db.execute(sql`select ${bolumeOkutulmus(sql`${b.id}::int`)} as bolumlu`)) as unknown as { bolumlu: boolean }[];
  const { secilir } = sayimSecilir({ durum: stoksuz ? durum : "uygulandi", kapsam: b.kapsam, egitim: false, yanit: !stoksuz || b.sonucAt !== null, bolumSayimi: !!b.sayimBolumleri, toplama: toplamaMi(b), bolumlu });
  if (stoksuz) return secilir ? "stoksuz_toplanir" : "stoksuz";
  return secilir ? "toplanir" : "yazildi";
}

/** Belgenin ürüne bağlanmamış barkodları, toplam adet ve okutmayla; geri alınıp sıfırlanan barkod listede yok */
export async function bilinmeyenBarkodlar(db: Exec, belgeId: number): Promise<{ barkod: string; sayilan: number; okutma: number }[]> {
  const o = s.magazaStokOkutmalari;
  const kod = sql<string>`coalesce(${o.barkodNorm}, ${o.barkod})`;
  const rows = await db
    .select({ barkod: kod, adet: sql<string>`sum(${o.adet})`, okutma: sql<number>`count(*) filter (where ${o.geriAlinan} is null)::int` })
    .from(o)
    .where(and(eq(o.belgeId, belgeId), isNull(o.urunId)))
    .groupBy(kod)
    .orderBy(kod);
  return rows.map((x) => ({ barkod: x.barkod, sayilan: Number(x.adet), okutma: x.okutma })).filter((x) => x.sayilan !== 0);
}

/**
 * Sayımı bitir: olaylardan satırlar kurulur (en çok 12.000; aşarsa kategori sayımı önerilir), kategori sayımının ürünleri o anla
 * dondurulur, belge yeni sürümle kasaya gider (`kasada`). Okutulmuş ürün yoksa bitmez. Bitişten sonra gelen okutma atılmaz
 * (`okutmalariYaz`)
 */
export async function sayimiBitir(kisi: StokKisisi, belgeId: number, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const sonuc = await db.transaction(async (tx) => {
    const sube = await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "bitir", b, beklenenSurum);
    await bekleyenOkutmalariBagla(tx, kisi, b.branchId, [b]);
    await depoluBelgeKapisi(tx, sube, b);
    const an = new Date();
    if (bolumSayimiMi(b)) {
      const engel = await bitisEngeli(tx, b);
      if (engel) throw new UserError(engel.hata);
    }
    const n = await satirlariKur(tx, { ...b, bittiAt: an });
    // Bölüm sayımında bütün bölümler boş olabilir: kayıtta duran ürünler bulunamamıştır
    if (n === 0 && !b.sayimBolumleri?.bolumler.every((x) => x.durum === "bos" || x.durum === "sayilmadi")) throw new UserError(magazaHata.tr.belge.bitir.bos);
    if (n > BELGE_SATIR_EN_COK) throw new UserError(magazaHata.tr.belge.bitir.cok(BELGE_SATIR_EN_COK));
    // Okutmadan sonra katalogda birimi metreye ya da kiloya çevrilen ürün (sözleşme › Birim: kesirli birim belgeye girmez)
    const kesirli = await kesirliUrun(tx, b.id);
    if (kesirli) throw new UserError(magazaHata.tr.belge.bitir.kesirli(kesirli));
    const kapsam = await kapsamUrunleri(tx, b);
    const ys = await yeniSurumle(tx, b.branchId);
    const surum = ys.surum;
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: g.hedef, ...ys, bitirenId: kisi.id, bittiAt: an, kapsamUrunler: kapsam, ...KASA_SONUCU_YOK, updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    if (await kasayaSigmazMi(tx, b.id)) throw new UserError(magazaHata.tr.belge.bitir.sigmaz);
    const [olay] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, b.id));
    const bilinmeyen = await bilinmeyenSayisi(tx, b.id);
    await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı bitirildi", `${belgeEtiketi(b)}: ${n} ürün, ${olay?.n ?? 0} okutma, ${bilinmeyen} bilinmeyen barkod; fark kasada hesaplanacak`);
    return { id: b.id, durum: g.hedef, surum };
  });
  return kasaUyarisiyla(db, belge.branchId, sonuc);
}

/**
 * Mal kabulü, stok çıkışını ya da depo transferini tamamla: satırlar olaylardan kurulur, belge yeni sürümle onaylanır (kasa
 * doğrudan uygular). Mal kabulü ve transferi sayan (`stok.say`), stok çıkışını yetkili (`stok.onay`) tamamlar. Depolu belgede
 * depolar yeniden kilitlenir (arada arşivlenen depo ya da kapatılan İç depolar durdurur). Bilinmeyen barkodlu okutma ve arşivdeki ürün
 * varken tamamlanmaz (o adet stoğa giremezdi); engeller Tamamla penceresinin gösterdiği kuraldan (`tamamlamaEngelleri`).
 * Ekran belgenin gördüğü sürümünü verirse (KP-49) ve belge o arada değiştiyse "Belge değişti, yeniden yükleyin". Okutma, dosya ve
 * dosyanın geri alınması sürümü değiştirmez; dosya bir gelişin tamamını birden değiştirdiği için pencerenin gördüğü dosya
 * olaylarının sayısı da (`beklenenDosyaOlayi`; önizlemenin `dosyaOlayi`'sı, yalnız mal kabul) tutmalıdır. Telefonun okutması bu
 * sayıya girmez. Depodan alınan belgede bu kişiye sorulan "Hangi bölümden aldınız?" (`bolumSorulariOf`, önizlemenin aynısı) yanıtsız
 * kalmaz: bölüm seçilince soru kapanır, "Bilmiyorum" denen ürünler `bolumuBilinmeyen`'le gelir
 */
export async function belgeyiTamamla(kisi: StokKisisi, belgeId: number, db: DB = getDb(), beklenenSurum?: number | null, beklenenDosyaOlayi?: number | null, bolumuBilinmeyen?: readonly number[] | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const sonuc = await db.transaction(async (tx) => {
    const sube = await subeKilitle(tx, belge.branchId);
    // Sayımın onayıyla sıraya girer: onay, sormadığı bir belgeyi atlayamaz (sayim-belgeleri.ts)
    await bildirimSirasi(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "tamamla", b, beklenenSurum);
    if (b.tur === "mal_kabul" && beklenenDosyaOlayi != null && (await dosyaOlayiSayisi(tx, b.id)) !== beklenenDosyaOlayi) throw new UserError(BELGE_DEGISTI);
    // Son eşlemeden önce sorulur: pencerenin gösterdiği sorularla aynı
    const sorular = b.depoId !== null && bolumdenAliyorMu(b) ? await bolumSorulariOf(tx, kisi, b, b.depoId) : [];
    await bekleyenOkutmalariBagla(tx, kisi, b.branchId, [b]);
    const depoAd = await depoluBelgeKapisi(tx, sube, b);
    const bilinmeyen = await bilinmeyenSayisi(tx, b.id);
    if (bilinmeyen) throw new UserError(tamamlamaEngeliMetni({ kod: "bilinmeyen", sayi: bilinmeyen }));
    await satirlariKur(tx, b);
    // Toplamı sıfıra inen satır (okutulup geri alınan) belgeye girmez
    await tx.delete(s.magazaStokBelgeSatirlari).where(and(eq(s.magazaStokBelgeSatirlari.belgeId, b.id), eq(s.magazaStokBelgeSatirlari.sayilan, 0)));
    const satirlar = await tamamlamaSatirlari(tx, b.id);
    const [engel] = tamamlamaEngelleri({ bilinmeyen: 0, satirlar });
    if (engel) throw new UserError(tamamlamaEngeliMetni(engel));
    if (sorular.some((x) => !bolumuBilinmeyen?.includes(x.urunId))) throw new UserError(magazaHata.tr.belge.tamamla.bolumYanitsiz);
    const ys = await yeniSurumle(tx, b.branchId);
    const surum = ys.surum;
    const an = new Date();
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: g.hedef, ...ys, onaylayanId: kisi.id, onaylayanAdi: kisi.name.slice(0, KISI_ADI_EN_COK), onaylandiAt: an, updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    if (await kasayaSigmazMi(tx, b.id)) throw new UserError(magazaHata.tr.belge.tamamla.sigmaz);
    const adet = satirlar.reduce((t, x) => t + x.sayilan, 0);
    await gecmiseYaz(tx, kisi, b.branchId, `${TUR_ADI[b.tur as BelgeTuru]} tamamlandı`, `${belgeEtiketi(b)}: ${tamamlamaEki(b, depoAd)}; ${satirlar.length} kalem, ${adet} adet${sorular.length ? `; ${sorular.length} ürünün bölümü bilinmiyor` : ""}`);
    return { id: b.id, durum: g.hedef, surum };
  });
  return kasaUyarisiyla(db, belge.branchId, sonuc);
}

/** Belgedeki dosya olayları: eklenen satırlar ve geri almaları (yalnız artar; ekleme de geri alma da değiştirir) */
async function dosyaOlayiSayisi(tx: Exec, belgeId: number): Promise<number> {
  const o = s.magazaStokOkutmalari;
  const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(o).where(and(eq(o.belgeId, belgeId), sql`starts_with(${o.cihaz}, ${DOSYA_CIHAZ_ONEKI})`));
  return Number(r?.n ?? 0);
}

/** Tamamlamanın işlem geçmişi ayrıntısı (türüne göre): mal kabulde kaynak, çıkışta neden (depoluysa yer), transferde yön */
function tamamlamaEki(b: Belge, adlar: ReadonlyMap<number, string>): string {
  const tur = b.tur as FisTuru;
  switch (tur) {
    case "mal_kabul":
      return `kaynak ${b.kaynakTur}${b.kaynakNo ? ` ${b.kaynakNo}` : ""}${yerEki(b.depoId, adlar)}`;
    case "cikis":
      return `neden ${b.neden}${yerEki(b.depoId, adlar)}`;
    case "transfer":
      return transferYonu(b, adlar);
    default: {
      const yok: never = tur;
      return yok;
    }
  }
}

/** Tamamlamanın satırları (ürüne göre): ad, sayılan, arşivde mi, güncel satış birimi adetle sayılıyor mu */
async function tamamlamaSatirlari(tx: Exec, belgeId: number): Promise<TamamlamaSatiri[]> {
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const rows = await tx
    .select({ sayilan: sr.sayilan, ad: u.ad, arsiv: u.arsivlendiAt, birim: u.satisBirimi })
    .from(sr)
    .innerJoin(u, eq(u.id, sr.urunId))
    .where(eq(sr.belgeId, belgeId))
    .orderBy(asc(sr.urunId));
  return rows.map((r) => ({ ad: r.ad, sayilan: r.sayilan, arsivde: !!r.arsiv, adetli: adetleSayilir(r.birim) }));
}

/** Saymaya devam: bitirilmiş ama onaylanmamış sayım yeniden okutmaya açılır; kasanın farkı silinir, belge yeni sürüm alır */
export async function saymayaDevam(kisi: StokKisisi, belgeId: number, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "devam", b, beklenenSurum);
    if (toplamaMi(b)) throw new UserError(magazaHata.tr.belge.toplama.devamYok);
    await tx.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, b.id));
    const ys = await yeniSurumle(tx, b.branchId);
    const surum = ys.surum;
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: g.hedef, ...ys, bitirenId: null, bittiAt: null, kapsamUrunler: null, ...KASA_SONUCU_YOK, updatedAt: new Date() })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımına devam edildi", `${belgeEtiketi(b)}: sayım yeniden okutmaya açıldı, kasanın farkı silindi`);
    return { id: b.id, durum: g.hedef, surum };
  });
}

/**
 * Sayımı onayla: sayılmayanlar kararı ZORUNLU ("degistirme" ya da "sifirla"; varsayılan yok). Onaylanan satırlar (reddedilmemiş,
 * kasada karşılığı olan) ve sıfırlanacak satırlar birlikte en çok 12.000. Onay geri alınmaz; kasada uygulanmadıysa geri çekilir.
 * Açılış sayımı mağazanın ilk sayımıdır: bu arada başka sayım uygulandıysa (geri çekilmiş sayımın geç "uygulandı"sı) onaylanmaz,
 * düz sayıma döner (yeni sürüm; okutmalar ve kasanın farkı kalır), yetkili bunu görüp yeniden onaylar (`ACILIS_DUZE_DONDU`).
 * Onaylamadan önce bakılacaklar (./onay-noktalari.ts) `bakilan` ile işaretlenmiş olmalı; işaret gördüğü sürümle birlikte geçer,
 * sürümsüz işaret sayılmaz; sayımdan sonra tamamlanan belgelerin soruları yanıtlanmış olmalı (./sayim-belgeleri.ts). Onay nereden gelirse gelsin bu denetimden geçer. Bölüm sayımının denetimi ve satırlarının son hali
 * `bolumOnayiniHazirla`'da (./bolum-sayimi.ts); `bolum` onaylayanın yanıtları
 */
export async function sayimiOnayla(kisi: StokKisisi, belgeId: number, girdi: { sayilmayanlar?: unknown; surum?: number | null; bakilan?: unknown; bolum?: BolumOnayGirdisi }, db: DB = getDb()): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const karar = girdi?.sayilmayanlar;
  if (typeof karar !== "string" || !(SAYILMAYANLAR_KARARLARI as readonly string[]).includes(karar)) {
    throw new UserError(magazaHata.tr.belge.onay.karar);
  }
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  const sonuc = await db.transaction(async (tx) => {
    const sube = await subeKilitle(tx, belge.branchId);
    await bildirimSirasi(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "onayla", b, typeof girdi?.surum === "number" ? girdi.surum : null);
    if (b.sayimBolumleri && karar !== "degistirme") throw new UserError(magazaHata.tr.belge.bolumSayimi.sifirlanmaz);
    if (b.acilis && (await uygulanmisSayimVar(tx, b.branchId))) {
      await tx
        .update(s.magazaStokBelgeleri)
        .set({ acilis: false, ...(await yeniSurumle(tx, b.branchId)), updatedAt: new Date() })
        .where(eq(s.magazaStokBelgeleri.id, b.id));
      await gecmiseYaz(tx, kisi, b.branchId, "Açılış sayımı düz sayıma döndü", `${belgeEtiketi(b)}: mağazada uygulanmış sayım var, onay bekliyor`);
      return { hata: ACILIS_DUZE_DONDU };
    }
    await depoluBelgeKapisi(tx, sube, b);
    if (toplamaMi(b)) {
      const r = await toplamaOnayiniHazirla(tx, b, kisi);
      return "hata" in r ? r : onaylandiYaz(tx, kisi, b, g.hedef, "degistirme", r.gecmis);
    }
    if (bolumSayimiMi(b)) {
      const r = await bolumOnayiniHazirla(tx, b, kisi, girdi, (x) => sayimiKasayaDondur(tx, x, "kasada", x.kasaBildirimleri, new Date()));
      return "hata" in r ? r : onaylandiYaz(tx, kisi, b, g.hedef, karar as SayilmayanlarKarari, r.gecmis);
    }
    const sr = s.magazaStokBelgeSatirlari;
    const satirlar = await tx.select({ urunId: sr.urunId, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, fark: okunanFark, beklenen: sr.beklenen }).from(sr).where(eq(sr.belgeId, b.id));
    if (hicbiriKasadaYok(satirlar)) throw new UserError(magazaHata.tr.belge.onay.hicbiriKasadaYok);
    const onaylanan = satirlar.filter(onayaGirer);
    // Sıfırlanacaklar kasanın listesiyle aynı (reddedilen sayılmayan satır gitmez)
    const sifirlanan = karar === "sifirla" ? satirlar.filter(sifirlamayaGirer) : [];
    if (onaylanan.length > BELGE_SATIR_EN_COK) {
      throw new UserError(magazaHata.tr.belge.onay.cok(BELGE_SATIR_EN_COK));
    }
    const kesirli = await kesirliUrun(tx, b.id);
    if (kesirli) throw new UserError(magazaHata.tr.belge.onay.kesirli(kesirli));
    if (onaylanan.length + sifirlanan.length > BELGE_SATIR_EN_COK) {
      throw new UserError(magazaHata.tr.belge.onay.sifirlaCok(BELGE_SATIR_EN_COK));
    }
    if (await ayrilanlarEskidi(tx, b)) {
      await sayimiKasayaDondur(tx, b, "kasada", b.kasaBildirimleri, new Date());
      await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı yeniden kasaya gitti", `${belgeEtiketi(b)}, sürüm ${b.surum}: sayım sürerken tamamlanan bir belge geri çekildi ya da kasada sonradan uygulandı, fark yeniden hesaplanacak`);
      return { hata: magazaHata.tr.belge.onay.hareketDegisti };
    }
    const sifirlama = karar === "sifirla" ? await sifirlamaRakamlari(tx, b, satirlar) : { degisen: [], bekler: false };
    const { noktalar, yanitEskidi } = await onayNoktalariOku(tx, b, satirlar, await bilinmeyenBarkodlar(tx, b.id), sifirlama.bekler);
    if (yanitEskidi) {
      await yanitlariTazele(tx, b);
      await gecmiseYaz(tx, kisi, b.branchId, "Sayımda belge yanıtı düştü", `${belgeEtiketi(b)}: yanıtlanan belge geri çekildi ya da kasada uygulanmadı, beklenen kasanın bildirdiğine döndü; onay bekliyor`);
      return { hata: BELGE_DEGISTI };
    }
    if (yanitBekleyen(noktalar?.sonraki)) throw new UserError(magazaHata.tr.belge.onay.belgeYaniti);
    if (kasaBekleniyor(noktalar, karar as SayilmayanlarKarari)) throw new UserError(magazaHata.tr.belge.onay.belgeKasada);
    if (!isaretlerTamam(gerekenIsaretler(noktalar, karar as SayilmayanlarKarari), typeof girdi.surum === "number" ? girdi.bakilan : null)) throw new UserError(magazaHata.tr.belge.onay.bakilmadi);
    await sifirlamayiYaz(tx, b.id, sifirlama.degisen);
    // Onay penceresinin özetiyle aynı kural (farkOzeti): ekranın söylediği ile kaydın yazdığı aynı
    const oz = farkOzeti(satirlar, karar as SayilmayanlarKarari);
    const eksi = 0 - oz.eksik - (karar === "sifirla" ? oz.sayilmayanBeklenen : 0);
    return onaylandiYaz(
      tx,
      kisi,
      b,
      g.hedef,
      karar as SayilmayanlarKarari,
      `${oz.farkOlan} satırda fark (net +${oz.fazla}, ${eksi}); sayılmayanlar ${karar === "sifirla" ? `sıfırlanacak (${oz.sifirlanacak} ürün)` : "değişmeyecek"}${b.egitim ? "; kasa deneme kipinde" : ""}${isaretKaydi(noktalar, karar as SayilmayanlarKarari)}`,
    );
  });
  // İşlemin dışında: düz sayıma ya da kasaya dönüş yazılı kalır
  if ("hata" in sonuc) throw new UserError(sonuc.hata);
  return kasaUyarisiyla(db, belge.branchId, sonuc);
}

/** Denetimi biten sayımın onayı: yeni sürümle kasaya gider, işlem geçmişine yazılır */
export async function onaylandiYaz(tx: Tx, kisi: StokKisisi, b: Belge, hedef: BelgeDurumu, karar: SayilmayanlarKarari, ayrinti: string): Promise<EylemSonucu> {
  const ys = await yeniSurumle(tx, b.branchId);
  const an = new Date();
  await tx
    .update(s.magazaStokBelgeleri)
    .set({ durum: hedef, ...ys, sayilmayanlar: karar, onaylayanId: kisi.id, onaylayanAdi: kisi.name.slice(0, KISI_ADI_EN_COK), onaylandiAt: an, updatedAt: an })
    .where(eq(s.magazaStokBelgeleri.id, b.id));
  if (await kasayaSigmazMi(tx, b.id)) {
    throw new UserError(karar === "sifirla" ? magazaHata.tr.belge.onay.sifirlaSigmaz : magazaHata.tr.belge.onay.sigmaz);
  }
  await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı onaylandı", `${belgeEtiketi(b)}: ${ayrinti}`);
  return { id: b.id, durum: hedef, surum: ys.surum };
}

/** İptal (nedeni zorunlu): onaydan önce; stoğa etkisi yok, belge kasanın listesinden çıkar */
export async function belgeyiIptalEt(kisi: StokKisisi, belgeId: number, neden: unknown, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const n = girdiOku(nedenSemasi.safeParse(neden));
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "iptal", b, beklenenSurum);
    await geriGelenleriArsivle(tx, kisi, b);
    await bolumSayimininYerleri(tx, kisi, b);
    const ys = await yeniSurumle(tx, b.branchId);
    const surum = ys.surum;
    const an = new Date();
    await tx.update(s.magazaStokBelgeleri).set({ durum: g.hedef, ...ys, iptalEdenId: kisi.id, iptalAt: an, iptalNedeni: n, updatedAt: an }).where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok belgesi iptal edildi", `${belgeEtiketi(b)} (${DURUM_ADI[b.durum as BelgeDurumu]}): ${n}`);
    return { id: b.id, durum: g.hedef, surum };
  });
}

/**
 * Geri çek (nedeni zorunlu): onaylı ama kasada uygulanmamış belge. Kasa henüz uygulamadıysa hiçbir şey yazmaz; uygulamışsa
 * (bildirimi yoldaysa) uygulama geçerlidir ve belge "uygulandı" olur (`kasaUygulandiYaz`). Stoğa etkisi yok; kasada
 * karşılığı olmayan ürünlü belge şubeyi böyle kilitlemez
 */
export async function belgeyiGeriCek(kisi: StokKisisi, belgeId: number, neden: unknown, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const n = girdiOku(nedenSemasi.safeParse(neden));
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    await bildirimSirasi(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    const g = gecisDenetle(kisi, "geri_cek", b, beklenenSurum);
    await bolumSayimininYerleri(tx, kisi, b);
    const an = await siradakiAn(tx, b.branchId);
    await tx.update(s.magazaStokBelgeleri).set({ durum: g.hedef, geriCekenId: kisi.id, geriCekildiAt: an, geriCekmeNedeni: n, updatedAt: an }).where(eq(s.magazaStokBelgeleri.id, b.id));
    // Sayımı da kilitler: belgenin sürümünden önce (sürüm kilidi işlemin son kilidi)
    if (b.tur !== "sayim") await geriCekileniSayimdanCikar(tx, kisi, b);
    const ys = await yeniSurumle(tx, b.branchId);
    const surum = ys.surum;
    await tx.update(s.magazaStokBelgeleri).set(ys).where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok belgesi geri çekildi", `${belgeEtiketi(b)}: ${n}; kasada uygulanmadı, stoğa etkisi yok${b.tur === "transfer" ? "; kasa önceden uyguladıysa düzeltmesi ters yönde transferdir" : ""}`);
    return { id: b.id, durum: g.hedef, surum };
  });
}

// ---------------------------------------------------------------- Okuma

export interface BelgeBasligi {
  id: number;
  subeId: string;
  tur: BelgeTuru;
  durum: BelgeDurumu;
  surum: number;
  kapsam: string | null;
  kapsamKategoriler: string[] | null;
  acilis: boolean;
  kaynakTur: string | null;
  kaynakNo: string | null;
  tedarikciAdi: string | null;
  neden: string | null;
  not: string | null;
  sayilmayanlar: string | null;
  egitim: boolean | null;
  /** Denemede uygulanmış belgenin gerçek stok olduğu an (kasanın gerçek kullanıma geçişi); denemede girilmediyse null */
  gercekOldu: string | null;
  /** Kasa belgeyi aldı mı (listenin son verdiği an) */
  cekildi: string | null;
  /** Kasanın son "bekliyor" bildirimi */
  kasaDurumu: { neden: string; sayi: number | null; an: string | null } | null;
  acildi: string;
  acan: string | null;
  bitti: string | null;
  onaylandi: string | null;
  onaylayan: string | null;
  uygulandi: string | null;
  iptal: { an: string | null; neden: string | null } | null;
  geriCekme: { an: string | null; neden: string | null } | null;
  /**
   * Belgenin yeri (iç depo; mal kabulde giriş, çıkışta çıkış, sayımda sayılan yer, transferde kaynak) ve transferin hedefi.
   * null: Mağaza. Miktar içermez; her role gider
   */
  depo: { id: number; ad: string } | null;
  hedefDepo: { id: number; ad: string } | null;
  /** Yalnız kasanın, ürünü kasada olmadığı için beklettiği mal kabul, çıkış ve transferde (miktar içermez) */
  kasadaYok?: KasadaYok;
  /** Yalnız bölüm sayımında: sayılan bölümlerin adları (`kapsam` "bolum"dur, kategorisi yoktur) */
  sayilanBolumler?: string[];
  /** Yalnız önceki sayımların toplamasında: toplanan sayımlar */
  toplanan?: number[];
}

export interface BelgeOzeti extends BelgeBasligi {
  /** Okutma ekranının özetiyle aynı tanım (`sayimToplamlariOf`): adedi sıfırın üstünde kalan ürün, bilinmeyenler dahil toplam adet, */
  netUrun: number;
  adet: number;
  /** ürüne bağlanmamış farklı barkod ve onların adedi */
  bilinmeyen: number;
  bilinmeyenAdet: number;
  /** Yalnız `stok.onay` sahibinin yanıtında: belge kapandıktan sonra gelip yazılmayan okutma var */
  yazilmayanVar?: boolean;
  /** Yalnız bölüm sayımında ve `stok.onay` sahibinin yanıtında: bölüm bölüm sayılan adet */
  bolumAdetleri?: BolumAdedi[];
}

export interface BelgeSatiri {
  urunId: number;
  ad: string;
  barkod: string | null;
  sku: string | null;
  nitelik: string;
  sayilan: number;
  ilkOkutma: string | null;
  sonOkutma: string | null;
  kapsamDisi: boolean;
  kasadaYok: boolean;
  karar: string | null;
  uygulanmadi: string | null;
  /** Yalnız `stok.onay` sahibinin yanıtında (kör sayım) */
  sayilmadi?: boolean;
  beklenen?: number | null;
  fark?: number | null;
  hareketGordu?: boolean | null;
}

export interface BelgeDetayi {
  belge: BelgeBasligi;
  satirlar: BelgeSatiri[];
  /** Ürüne bağlanmamış okutmalar (barkod başına, geri alınmamış) */
  bilinmeyenler: { barkod: string; adet: number; okutma: number }[];
  /** Sayıma katılan cihazlar: okutma sayısı ve son varış (Bitir geride kalan cihazı adıyla söyler) */
  cihazlar: { cihaz: string; ad: string | null; kisi: string | null; okutma: number; sonVaris: string }[];
  okutma: number;
  gec: number;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** "Baştan say"ın ve bölünen okutmanın geri almaları bir telefonun okutması değildir: cihaz listelerine girmez */
const gercekCihaz = sql`not starts_with(${s.magazaStokOkutmalari.cihaz}, ${YENIDEN_CIHAZ_ONEKI}) and not starts_with(${s.magazaStokOkutmalari.cihaz}, ${DUZELTME_CIHAZ_ONEKI})`;

/** Belgenin yerinin başlıktaki hali: deponun kimliği ve adı (arşivdekiler dahil); Mağaza ya da ad bulunmazsa null */
function yerOf(id: number | null, depolar: ReadonlyMap<number, string>): { id: number; ad: string } | null {
  if (id == null) return null;
  const ad = depolar.get(id);
  return ad === undefined ? null : { id, ad };
}

/** Belgelerin depolarının adları: depolu belge yoksa sorgu yok */
async function belgeDepoAdlari(db: Exec, subeId: string, belgeler: readonly Pick<Belge, "depoId" | "hedefDepoId">[]): Promise<Map<number, string>> {
  return belgeler.some((b) => b.depoId != null || b.hedefDepoId != null) ? depoAdlari(db, subeId) : new Map();
}

function baslik(b: Belge, adlar: Map<number, string>, depolar: ReadonlyMap<number, string>, bolumler: ReadonlyMap<number, string[]>): BelgeBasligi {
  const sayilanBolumler = bolumler.get(b.id);
  return {
    id: b.id,
    subeId: b.branchId,
    tur: b.tur as BelgeTuru,
    durum: b.durum as BelgeDurumu,
    surum: b.surum,
    kapsam: b.kapsam,
    kapsamKategoriler: b.kapsamKategoriler ?? null,
    acilis: b.acilis,
    kaynakTur: b.kaynakTur,
    kaynakNo: b.kaynakNo,
    tedarikciAdi: b.tedarikciAdi,
    neden: b.neden,
    not: b.not,
    sayilmayanlar: b.sayilmayanlar,
    egitim: b.egitim,
    gercekOldu: iso(b.gercekOlduAt),
    cekildi: iso(b.cekildiAt),
    kasaDurumu: b.kasaDurumNeden ? { neden: b.kasaDurumNeden, sayi: b.kasaDurumSayi, an: iso(b.kasaDurumAt) } : null,
    acildi: b.acildiAt.toISOString(),
    acan: b.acanId ? (adlar.get(b.acanId) ?? null) : null,
    bitti: iso(b.bittiAt),
    onaylandi: iso(b.onaylandiAt),
    onaylayan: b.onaylayanAdi,
    uygulandi: iso(b.uygulandiAt),
    iptal: b.iptalAt ? { an: iso(b.iptalAt), neden: b.iptalNedeni } : null,
    geriCekme: b.geriCekildiAt ? { an: iso(b.geriCekildiAt), neden: b.geriCekmeNedeni } : null,
    depo: yerOf(b.depoId, depolar),
    hedefDepo: yerOf(b.hedefDepoId, depolar),
    ...(sayilanBolumler ? { sayilanBolumler } : {}),
    ...(toplamaMi(b) ? { toplanan: b.sayimBolumleri.toplanan.map((x) => x.belge) } : {}),
  };
}

async function kisiAdlari(db: Exec, ids: (number | null)[]): Promise<Map<number, string>> {
  const liste = [...new Set(ids.filter((x): x is number => x != null))];
  if (!liste.length) return new Map();
  return new Map((await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, liste))).map((r) => [r.id, r.name]));
}

/** Yanıta konacak hali: yalnız ad ve adet; bölüm sayımı değilse anahtar yok */
function bolumAdetleriOf(adetler: ReadonlyMap<number, BolumAdedi[]>, id: number): { bolumAdetleri?: BolumAdedi[] } {
  const l = adetler.get(id);
  return l ? { bolumAdetleri: l.map(({ ad, adet }) => ({ ad, adet })) } : {};
}

const kasadaYokOf = (yoklar: ReadonlyMap<number, KasadaYok>, id: number): { kasadaYok?: KasadaYok } => {
  const kasadaYok = yoklar.get(id);
  return kasadaYok ? { kasadaYok } : {};
};

export interface ListeSecenekleri {
  tur?: BelgeTuru;
  /** Yalnız açık olanlar (sayılıyor, taslak, kasada, incelemede, onaylandı) */
  acik?: boolean;
  sayfa?: number;
  sayfaBoyu?: number;
}

/** Şubenin belgeleri (yeniden eskiye), silinen sayımlar hariç: başlık ve sayılar; beklenen ve fark yok */
export async function belgeleriListele(kisi: StokKisisi, subeId: string, secenek: ListeSecenekleri = {}, db: DB = getDb()): Promise<{ belgeler: BelgeOzeti[]; toplam: number }> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaStokBelgeleri;
  const kosul: (SQL | undefined)[] = [eq(t.branchId, sube.id), isNull(t.silindiAt)];
  if (secenek.tur !== undefined) {
    if (!(BELGE_TURLERI as readonly string[]).includes(secenek.tur)) throw new UserError(magazaHata.tr.belge.turYok);
    kosul.push(eq(t.tur, secenek.tur));
  }
  if (secenek.acik) kosul.push(inArray(t.durum, ["sayiliyor", "taslak", "kasada", "incelemede", "onaylandi"]));
  const boy = Math.min(200, Math.max(1, Number.isFinite(secenek.sayfaBoyu) ? Math.trunc(secenek.sayfaBoyu!) : 50));
  const sayfa = Math.min(100_000, Math.max(1, Number.isFinite(secenek.sayfa) ? Math.trunc(secenek.sayfa!) : 1));
  const where = and(...kosul);
  const [rows, [{ n }]] = await Promise.all([
    db
      .select()
      .from(t)
      .where(where)
      .orderBy(desc(t.id))
      .limit(boy)
      .offset((sayfa - 1) * boy),
    db.select({ n: count() }).from(t).where(where),
  ]);
  const o = s.magazaStokOkutmalari;
  // Ürün ya da bilinmeyen barkod başına net toplam (okutma ve geri alma birlikte), sıfırın üstünde kalanlar
  const netler = rows.length
    ? ((await db.execute(sql`
        select belge_id as "belgeId", count(urun_id)::int as "netUrun", sum(n)::bigint as "adet", (count(*) - count(urun_id))::int as "bilinmeyen", coalesce(sum(n) filter (where urun_id is null), 0)::bigint as "bilinmeyenAdet"
        from (
          select ${o.belgeId} as belge_id, ${o.urunId} as urun_id, sum(${o.adet}) as n from ${o} where ${inArray(o.belgeId, rows.map((r) => r.id))}
          group by 1, 2, case when ${o.urunId} is null then coalesce(${o.barkodNorm}, ${o.barkod}) end having sum(${o.adet}) > 0
        ) x group by belge_id`)) as unknown as { belgeId: number; netUrun: number; adet: string | number; bilinmeyen?: number; bilinmeyenAdet?: string | number }[])
    : [];
  // Önceki sayımların toplamasında okutma yoktur: adetleri satırlarında
  const toplamalar = rows.filter(toplamaMi).map((r) => r.id);
  const sr = s.magazaStokBelgeSatirlari;
  if (toplamalar.length) {
    netler.push(...(await db.select({ belgeId: sr.belgeId, netUrun: sql<number>`count(*) filter (where ${sr.sayilan} > 0)::int`, adet: sql<string>`coalesce(sum(${sr.sayilan}), 0)` }).from(sr).where(inArray(sr.belgeId, toplamalar)).groupBy(sr.belgeId)));
  }
  const byNet = new Map(netler.map((x) => [Number(x.belgeId), x]));
  const gorur = beklenenGorur(kisi.role);
  const [adlar, depolar, bolumler, bolumAdetleri, kasadaYok] = await Promise.all([
    kisiAdlari(db, rows.map((r) => r.acanId)),
    belgeDepoAdlari(db, sube.id, rows),
    sayimBolumAdlari(db, rows),
    gorur ? sayimBolumAdetleri(db, rows) : new Map<number, never>(),
    bekleyenlerinKasadaYoklari(db, sube.id, rows),
  ]);
  return {
    belgeler: rows.map((r) => ({
      ...baslik(r, adlar, depolar, bolumler),
      netUrun: Number(byNet.get(r.id)?.netUrun ?? 0),
      adet: Number(byNet.get(r.id)?.adet ?? 0),
      bilinmeyen: Number(byNet.get(r.id)?.bilinmeyen ?? 0),
      bilinmeyenAdet: Number(byNet.get(r.id)?.bilinmeyenAdet ?? 0),
      ...(gorur ? { yazilmayanVar: yazilmayanVar(r.kasaBildirimleri?.yazilmayan?.cihazlar) } : {}),
      ...bolumAdetleriOf(bolumAdetleri, r.id),
      ...kasadaYokOf(kasadaYok, r.id),
    })),
    toplam: Number(n),
  };
}

/** Beklenen miktarı, farkı ve sayılmayanları görür mü (kör sayımın tersi): `stok.onay` */
export function beklenenGorur(role: Role | null | undefined): boolean {
  return can(role, "stok.onay");
}

/**
 * Tek belge: başlık, satırlar (sayılırken ve taslakken iptal edilen fişte olaylardan toplanır, bitince satır tablosundan), bilinmeyen barkodlar,
 * cihazlar. Kör sayım: sayanın (yalnız `stok.say`) yanıtında beklenen, fark, hareket ve sayılmayan satırlar YOK
 */
export async function belgeGetir(kisi: StokKisisi, belgeId: number, db: DB = getDb()): Promise<BelgeDetayi> {
  kisiKapisi(kisi, "stok.say");
  const { belge: b } = await belgeKapisi(db, kisi, belgeId, false);
  const yetkili = beklenenGorur(kisi.role);
  const o = s.magazaStokOkutmalari;
  const u = s.perakendeUrunler;
  type Ham = { urunId: number; sayilan: number; ilkOkutma: Date | null; sonOkutma: Date | null; kapsamDisi: boolean; sayilmadi: boolean; kasadaYok: boolean; beklenen: number | null; fark: number | null; hareketGordu: boolean | null; karar: string | null; uygulanmadi: string | null };
  let ham: Ham[];
  // Taslakken iptal edilen fişin satır tablosu hiç yazılmadı: saklanan okutmaları gösterilir
  if (b.durum === "sayiliyor" || b.durum === "taslak" || (b.durum === "iptal" && b.tur !== "sayim")) {
    const olaylar = await db.select({ id: o.id, urunId: o.urunId, adet: o.adet, zaman: o.zaman, geriAlinan: o.geriAlinan }).from(o).where(eq(o.belgeId, b.id));
    ham = satirOzeti(olaylar).map((x) => ({ ...x, kapsamDisi: false, sayilmadi: false, kasadaYok: false, beklenen: null, fark: null, hareketGordu: null, karar: null, uygulanmadi: null }));
  } else {
    const sr = s.magazaStokBelgeSatirlari;
    // Bölüm sayımının hesabı (`bolum_hesabi`) burada okunmaz: içinde stok var, sayanın yanıtına da gider
    ham = await db
      .select({
        urunId: sr.urunId,
        sayilan: sr.sayilan,
        ilkOkutma: sr.ilkOkutma,
        sonOkutma: sr.sonOkutma,
        kapsamDisi: sr.kapsamDisi,
        sayilmadi: sr.sayilmadi,
        kasadaYok: sr.kasadaYok,
        beklenen: sr.beklenen,
        fark: sr.fark,
        hareketGordu: sr.hareketGordu,
        karar: sr.karar,
        uygulanmadi: sr.uygulanmadi,
      })
      .from(sr)
      .where(eq(sr.belgeId, b.id))
      .orderBy(asc(sr.urunId));
  }
  // Bölüm sayımında kayıtlı olup okutulmayan ürünün de satırı vardır; adı bile orada stok olduğunu söylerdi
  if (!yetkili) ham = ham.filter((x) => (b.sayimBolumleri ? x.sayilan > 0 : !x.sayilmadi));
  const urunler = new Map<number, { ad: string; barkod: string | null; sku: string | null; nitelikler: UrunNiteligi[]; kategoriYolu: string | null }>();
  const ids = ham.map((x) => x.urunId);
  for (let i = 0; i < ids.length; i += 5000) {
    for (const r of await db.select({ id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, nitelikler: u.nitelikler, kategoriYolu: u.kategoriYolu }).from(u).where(inArray(u.id, ids.slice(i, i + 5000)))) urunler.set(r.id, r);
  }
  const kategoriler = b.tur === "sayim" && b.kapsam === "bolum" && !b.sayimBolumleri ? (b.kapsamKategoriler ?? []) : null;
  const satirlar: BelgeSatiri[] = ham.map((x) => {
    const ur = urunler.get(x.urunId);
    const satir: BelgeSatiri = {
      urunId: x.urunId,
      ad: ur?.ad ?? "",
      barkod: ur?.barkod ?? null,
      sku: ur?.sku ?? null,
      nitelik: niteliklerOzeti(ur?.nitelikler),
      sayilan: x.sayilan,
      ilkOkutma: iso(x.ilkOkutma),
      sonOkutma: iso(x.sonOkutma),
      kapsamDisi: b.durum === "sayiliyor" && kategoriler ? !kategoriler.some((k) => kategoriOnekiTutar(ur?.kategoriYolu ?? null, k)) : x.kapsamDisi,
      kasadaYok: x.kasadaYok,
      karar: x.karar,
      uygulanmadi: x.uygulanmadi,
    };
    if (yetkili) Object.assign(satir, { sayilmadi: x.sayilmadi, beklenen: x.beklenen, fark: x.fark, hareketGordu: x.hareketGordu });
    return satir;
  });
  const [bilinmeyenler, cihazlar, [toplam]] = await Promise.all([
    db
      .select({ barkod: sql<string>`coalesce(${o.barkodNorm}, ${o.barkod})`, adet: sql<string>`sum(${o.adet})`, okutma: sql<number>`count(*)::int` })
      .from(o)
      .where(and(eq(o.belgeId, b.id), isNull(o.urunId)))
      .groupBy(sql`coalesce(${o.barkodNorm}, ${o.barkod})`)
      .orderBy(sql`coalesce(${o.barkodNorm}, ${o.barkod})`),
    db
      .select({ cihaz: o.cihaz, ad: sql<string | null>`max(${o.cihazAdi})`, kisi: sql<string | null>`max(${o.kisiAdi})`, okutma: sql<number>`count(*)::int`, sonVaris: sql<Date>`max(${o.varisAt})` })
      .from(o)
      .where(and(eq(o.belgeId, b.id), gercekCihaz))
      .groupBy(o.cihaz)
      .orderBy(o.cihaz),
    db.select({ n: sql<number>`count(*)::int`, gec: sql<number>`count(*) filter (where ${o.gec})::int` }).from(o).where(eq(o.belgeId, b.id)),
  ]);
  const [adlar, depolar, bolumler] = await Promise.all([kisiAdlari(db, [b.acanId]), belgeDepoAdlari(db, b.branchId, [b]), sayimBolumAdlari(db, [b])]);
  return {
    belge: baslik(b, adlar, depolar, bolumler),
    satirlar,
    // Toplam bigint okunur (tam sayıya çevrilirken taşmasın); yazımda barkod başına toplam SATIR_TOPLAM_EN_COK ile sınırlı
    bilinmeyenler: bilinmeyenler.map((x) => ({ ...x, adet: Number(x.adet) })).filter((x) => x.adet !== 0),
    cihazlar: cihazlar.map((c) => ({ ...c, sonVaris: new Date(c.sonVaris).toISOString() })),
    okutma: toplam?.n ?? 0,
    gec: toplam?.gec ?? 0,
  };
}

// ---------------------------------------------------------------- Telefonun sayımı (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu)

/** Şubenin kasası denemenin belgelerini koruyor mu: son bağlantı sorusundaki seviyesi, panelin duyurusundan bağımsız (`kasaDevirli`) */
async function devirliKasa(tx: Exec, subeId: string): Promise<boolean> {
  return kasaDevirli((await kasaStokDestegi(subeId, tx)).seviye);
}

/**
 * Denemede uygulanmış belgelerden (`kosul`) bugünkü kasanın stoğunda duranlar, kasanın seviyesinden bağımsız. Durmaz: belgeyi
 * uygulayan kasanın yerine başkası geçtiyse (`bugunkuKasalar`) ya da kasa sonradan stoğu sıfırlayarak başladıysa (`deneme_bitti`).
 * Kimliği olmayan belgeyi bugünkü kasa devralır; onu herhangi bir kasanın temiz başlangıcı siler
 */
export async function denemeBelgeleriKasada(tx: Exec, subeId: string, kosul: SQL | undefined): Promise<Set<number>> {
  const t = s.magazaStokBelgeleri;
  const o = s.magazaStokOzetleri;
  const adaylar = await tx
    .select({ id: t.id, kasa: t.kasaKimligi, an: t.uygulandiAt })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.durum, "uygulandi"), eq(t.egitim, true), kosul));
  if (!adaylar.length) return new Set();
  const kayit = await readKasaKaydi(subeId, tx);
  const kimlikler = (await tx.execute(sql`
    select k.key as kasa, k.value ->> 'cekim' as cekim, k.value ->> 'bitti' as bitti
      from integration_state i, jsonb_each(i.value) k where i.key = ${kasaStokKimlikKey(subeId)}`)) as unknown as { kasa: string; cekim: string | null; bitti: string | null }[];
  const ozetler = await tx.select({ kasa: o.kasaKimligi, egitim: o.egitim, neden: o.neden, an: o.an }).from(o).where(eq(o.branchId, subeId));
  const belgeler = await tx
    .select({ kasa: t.kasaKimligi, an: sql<Date | null>`max(greatest(${t.cekildiAt}, ${t.sonucAt}, ${t.uygulandiAt}))`.mapWith(t.uygulandiAt) })
    .from(t)
    .where(and(eq(t.branchId, subeId), isNotNull(t.kasaKimligi)))
    .groupBy(t.kasaKimligi);
  // Özetin kendi anı: satırın yazıldığı an, öteki kasanın uyguladığı belgeyle de ilerler
  const kasalar = bugunkuKasalar([...kimlikler.map((k) => ({ kasa: k.kasa, an: k.cekim ? new Date(k.cekim) : null })), ...ozetler, ...belgeler], kayit);
  const bitisler = [
    ...kimlikler.flatMap((k) => (k.bitti ? [{ kasa: k.kasa, an: new Date(k.bitti) }] : [])),
    // Kimlik başına kayıttan önce gelmiş bitiş yalnız özet satırındadır
    ...ozetler.filter((z) => z.egitim && z.neden === "deneme_bitti"),
  ];
  return new Set(
    adaylar
      .filter((b) => b.an !== null && (b.kasa === null || !kasalar || kasalar.has(b.kasa)) && !bitisler.some((x) => (b.kasa === null || x.kasa === b.kasa) && x.an >= b.an!))
      .map((b) => b.id),
  );
}

/** Denemede uygulanmış belgelerden (`kosul`) bugünkü kasanın stoğunda duran var mı (`denemeBelgeleriKasada`) */
export const denemeBelgesiKasada = async (tx: Exec, subeId: string, kosul: SQL | undefined): Promise<boolean> => (await denemeBelgeleriKasada(tx, subeId, kosul)).size > 0;

/**
 * Şubede, denemede uygulanmış ve deneme bitince kalacak (ya da devri yolda) belge var mı (`kosul`: hangi belgeler): belge bugünkü
 * kasanın stoğunda duruyor (`denemeBelgesiKasada`) ve kasa seviye 4 biliyor
 */
export async function denemedeUygulananKalir(tx: Exec, subeId: string, kosul: SQL | undefined): Promise<boolean> {
  return (await denemeBelgesiKasada(tx, subeId, kosul)) && devirliKasa(tx, subeId);
}

/**
 * Şubede uygulanmış sayım var mı (açılış sayımı yalnız ilk sayımdır). Deneme kipinde uygulanan, deneme bitince kalacaksa sayılır
 * (`denemedeUygulananKalir`)
 */
async function uygulanmisSayimVar(tx: Exec, subeId: string): Promise<boolean> {
  const t = s.magazaStokBelgeleri;
  const [r] = await tx
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), eq(t.durum, "uygulandi"), sql`${t.egitim} is distinct from true`))
    .limit(1);
  return !!r || denemedeUygulananKalir(tx, subeId, eq(t.tur, "sayim"));
}

/** Mağazanın açılış sayımı bekleniyor mu: uygulanmış sayım yok (Sayım aç ekranı; sayan da görür, sayı ve stok yok) */
export async function acilisBekleniyor(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  return !(await uygulanmisSayimVar(db, sube.id));
}

/** Açılış sayımı seçilebilir mi: kişi yetkili ve şubede uygulanmış sayım yok (Sayım aç ekranı) */
export async function acilisSecilebilir(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.say");
  return beklenenGorur(kisi.role) && (await acilisBekleniyor(kisi, subeId, db));
}

/**
 * Açılış sayımı olmayan sayımın uyarısı (yalnız yetkili): mağazada uygulanmış sayım yokken onaylanmamış bir sayım
 * uygulanınca açılış sayımı ve dosyadan yükleme kapanır. `cevrilebilir`: belge açılış sayımına çevrilebilir (`acilisaCevir`);
 * bölüm ve depo sayımında false. Uyarı gerekmiyorsa null (kasanın deneme kipinde hesapladığı ve deneme bitince kalmayacak
 * sayımda da: açılışı kapatmaz)
 */
export async function acilisUyarisi(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<{ cevrilebilir: boolean } | null> {
  kisiKapisi(kisi, "stok.onay");
  const b = await sayimKapisi(db, kisi, belgeId, subeId);
  const alan = { tur: b.tur as BelgeTuru, durum: b.durum as BelgeDurumu, kapsam: b.kapsam, acilis: b.acilis, depoId: b.depoId, egitim: b.egitim };
  const devirli = b.egitim === true && (await devirliKasa(db, b.branchId));
  if (!acilisUyarisiGerekir(alan, devirli) || (await uygulanmisSayimVar(db, b.branchId))) return null;
  return { cevrilebilir: acilisaCevirmeHatasi(alan, devirli) === null && !(await acilisCakisir(db, b.branchId, true, b.id)) };
}

/**
 * Onaylanmamış sayımı açılış sayımına çevirir (yalnız yetkili): kural açılış sayımı açarkenkiyle aynı (`acilisaCevirmeHatasi`;
 * mağazada uygulanmış sayım yok). Okutmalar, durum ve kasanın hesapladığı fark kalır; belge yeni sürüm alır (eski sayfadaki
 * Bitir ve Onayla "Belge değişti" der, kasa bekleyen sayımı yeniden çeker) ve kasaya açılış sayımı diye gider
 */
export async function acilisaCevir(kisi: StokKisisi, belgeId: number, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    if (!surumTutar(beklenenSurum, b.surum)) throw new UserError(BELGE_DEGISTI);
    const durum = b.durum as BelgeDurumu;
    const hata = acilisaCevirmeHatasi({ tur: b.tur as BelgeTuru, durum, kapsam: b.kapsam, acilis: b.acilis, depoId: b.depoId, egitim: b.egitim }, b.egitim === true && (await devirliKasa(tx, b.branchId)));
    if (hata) throw new UserError(hata);
    if (await uygulanmisSayimVar(tx, b.branchId)) throw new UserError(ACILIS_UYGULANMIS);
    const ys = await yeniSurumle(tx, b.branchId);
    if (await acilisCakisir(tx, b.branchId, true, b.id)) throw new UserError(ACILIS_TEK);
    if (await uygulanmisSayimVar(tx, b.branchId)) throw new UserError(ACILIS_UYGULANMIS);
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ acilis: true, ...ys, updatedAt: new Date() })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı açılış sayımına çevrildi", `${belgeEtiketi(b)}: ${DURUM_ADI[durum]}; okutmalar değişmedi`);
    return { id: b.id, durum, surum: ys.surum };
  });
}

/** Mağaza'nın uygulanmış ilk gerçek tam sayımı: yalnız o, açılış sayımı olarak işaretlenir (yoksa null) */
export async function ilkGercekTamSayim(tx: Exec, subeId: string): Promise<number | null> {
  const t = s.magazaStokBelgeleri;
  const [r] = await tx
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), eq(t.durum, "uygulandi"), sql`${t.egitim} is distinct from true`, eq(t.kapsam, "tam"), isNull(t.depoId)))
    .orderBy(asc(t.uygulandiAt), asc(t.id))
    .limit(1);
  return r?.id ?? null;
}

/**
 * Uygulanmış sayım, mağazanın açılış sayımı olarak neden işaretlenemez (null: işaretlenir). Mağazada açılış sayımı yoksa (süren,
 * uygulanmış ya da kasanın stoğunda duran deneme sayımı) ve sayım, Mağaza'nın uygulanmış ilk tam sayımıysa. Denemede uygulanmış daha
 * eski tam sayım bugünkü kasanın stoğundaysa ilk odur, sonraki işaretlenseydi onun kaybı rapordan çıkardı. Kasanın seviyesine
 * bakılmaz (`denemeBelgesiKasada`): stok kasada durdukça kasa güncellenince devredebilir
 */
async function acilisIsaretiHatasi(tx: Exec, b: Belge): Promise<string | null> {
  const t = s.magazaStokBelgeleri;
  const m = magazaHata.tr.belge.acilis;
  const acilislar = and(eq(t.tur, "sayim"), eq(t.acilis, true));
  const [acilis] = await tx
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), acilislar, not(inArray(t.durum, ["iptal", "geri_cekildi"])), sql`(${t.durum} <> 'uygulandi' or ${t.egitim} is distinct from true)`))
    .limit(1);
  if (acilis || (await denemeBelgesiKasada(tx, b.branchId, acilislar))) return m.isaretVar;
  if ((await ilkGercekTamSayim(tx, b.branchId)) !== b.id) return m.isaretIlk;
  const dahaEski = and(eq(t.tur, "sayim"), eq(t.kapsam, "tam"), isNull(t.depoId), sql`(${t.uygulandiAt}, ${t.id}) < (select x.uygulandi_at, x.id from ${t} x where x.id = ${b.id})`);
  return (await denemeBelgesiKasada(tx, b.branchId, dahaEski)) ? m.isaretIlk : null;
}

/** Uygulanmış sayım açılış sayımı olarak işaretlenebilir mi (yalnız yöneticide; başkasında sorgu yok, false) */
export async function acilisIsaretlenebilir(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.say");
  // yönetici-kapsamı: sube şubesi aşağıdaki kapıda denetlenir; sınırlı yönetici de kendi mağazasının sayımını işaretler
  if (!isAdmin(kisi.role)) return false;
  const b = await sayimKapisi(db, kisi, belgeId, subeId);
  return b.durum === "uygulandi" && !b.silindiAt && !b.acilis && b.egitim !== true && (await acilisIsaretiHatasi(db, b)) === null;
}

/**
 * Uygulanmış sayımı mağazanın açılış sayımı olarak işaretler (yalnız yönetici; `acilisIsaretiHatasi`). Kasanın stoğu ve belgenin
 * sürümü değişmez (belge kasaya yeniden gitmez); sayımın farkı kayıp raporundan çıkar. Elle geri alınmaz; işaret belgede saklanır,
 * denemenin devri daha eski bir tam sayımı gerçek yaparsa kalkar (stok-devir.ts `tekAcilisBirak`)
 */
export async function acilisOlarakIsaretle(kisi: StokKisisi, belgeId: number, db: DB = getDb(), beklenenSurum?: number | null): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  // yönetici-kapsamı: sube şubesi aşağıdaki kapıda denetlenir; sınırlı yönetici de kendi mağazasının sayımını işaretler
  if (!isAdmin(kisi.role)) throw new UserError(magazaHata.tr.belge.acilis.isaretYetki);
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    if (!surumTutar(beklenenSurum, b.surum)) throw new UserError(BELGE_DEGISTI);
    const hata = b.silindiAt ? magazaHata.tr.belge.silme.silinmis : b.acilis ? magazaHata.tr.belge.acilis.zaten : await acilisIsaretiHatasi(tx, b);
    if (hata) throw new UserError(hata);
    const an = new Date();
    const kasaBildirimleri = { ...(b.kasaBildirimleri ?? {}), isaret: { surum: b.surum, anahtar: "yonetici", an: an.toISOString() } };
    await tx.update(s.magazaStokBelgeleri).set({ acilis: true, kasaBildirimleri, updatedAt: an }).where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı açılış sayımı olarak işaretlendi", `${belgeEtiketi(b)}: farkı kayıp raporundan çıktı; stok değişmedi`);
    return { id: b.id, durum: b.durum as BelgeDurumu, surum: b.surum };
  });
}

/**
 * Sayım ekranının başlığı: yalnız sayanın işine yarayan alanlar (beklenen, fark, kasanın sonucu yok). Belge sayım değilse ya
 * da verilen şubenin değilse "Belge bulunamadı"
 */
export interface SayimBasligi {
  id: number;
  subeId: string;
  /** Belgenin türü: okutma ekranı sayımda da mal kabulde ve çıkışta da aynı (KP-49) */
  tur: BelgeTuru;
  durum: BelgeDurumu;
  /** Belgenin sürümü: ekranın eylemleri bununla gider (belge değiştiyse "Belge değişti"; KP-48b) */
  surum: number;
  kapsam: "tam" | "bolum";
  kategoriler: string[];
  acilis: boolean;
  acildi: string;
  acan: string | null;
  /** Okutma yazılır mı (sayılıyor); bitirilmiş ama onaylanmamış sayıma gelen okutma "geç gelen" yazılır */
  okutmayaAcik: boolean;
  /** Yalnız bölüm sayımında: bölümler, durumları ve baştan sayılacak ürünler (stok ve adet yok) */
  bolumSayimi?: SayilanBolumler;
  /** Yalnız önceki sayımların toplamasında: toplanan sayımlar */
  toplanan?: number[];
}

/** Sayımın sayılan toplamları (yalnız sayılan: beklenen ve fark yok) */
export interface SayimToplamlari {
  /** Sayılan farklı ürün, toplam adet, okutma (geri alınmamış), adı bilinmeyen farklı barkod */
  ozet: { urun: number; adet: number; okutma: number; bilinmeyen: number };
  /** Ürün başına sayılan (sıfırın altı sıfır) */
  urunler: { urunId: number; sayilan: number }[];
  /** Ürüne bağlanmamış barkod başına sayılan */
  bilinmeyenler: { barkod: string; sayilan: number }[];
}

export interface SayimOkutmasi {
  id: string;
  urunId: number | null;
  barkod: string | null;
  adet: number;
  geriAlinan: string | null;
  /** Bu okutma sonradan geri alındı (ekranda üstü çizili) */
  geriAlindi: boolean;
  bolum: string | null;
  /** Yalnız belgenin yeri bölümlü bir depoyken: okutmanın bölümü (null: bölümsüz) */
  bolumId?: number | null;
  /** Yanlış okutulan barkodu elle düzeltildi: ürünü `urunId`, `barkod` ilk okutulan kod. Düzeltilmemişte anahtar yok */
  duzeltildi?: true;
  zaman: string;
}

export interface SayimDurumu extends SayimToplamlari, Partial<BelgeBolumleri> {
  belge: SayimBasligi;
  /** Kategori sayımında kapsamdaki (arşivlenmemiş) ürün sayısı; tam sayımda null */
  kapsamUrun: number | null;
  /** Bu cihazın ve kişinin son okutmaları (yeniden eskiye) */
  son: SayimOkutmasi[];
  /** Belgenin barkodsuz ürünlerinin adları (telefonun sözlüğünde olmayabilir: arşivdeki ürün); yoksa anahtar yok */
  adlar?: { urunId: number; ad: string }[];
  /** Yalnız mal kabulde: belgede dosyadan eklenmiş, geri alınmamış satır var (ekran "yeniden okutmayın" der) */
  dosyadan?: boolean;
  /** Geri alınabilecek barkod düzeltmeleri; yoksa anahtar yok */
  duzeltmeler?: DuzeltmeSatiri[];
}

/** Verilen ürünlerden barkodu olmayanların adı */
async function barkodsuzAdlar(db: Exec, ids: readonly number[]): Promise<{ urunId: number; ad: string }[]> {
  const u = s.perakendeUrunler;
  const out: { urunId: number; ad: string }[] = [];
  for (let i = 0; i < ids.length; i += 5000) out.push(...(await db.select({ urunId: u.id, ad: u.ad }).from(u).where(and(inArray(u.id, ids.slice(i, i + 5000)), isNull(u.barkod))).orderBy(asc(u.id))));
  return out;
}

/** Belgede dosyadan eklenmiş, geri alınmamış satır var mı */
async function dosyaSatiriVar(db: Exec, belgeId: number): Promise<boolean> {
  const o = s.magazaStokOkutmalari;
  const [r] = await db
    .select({ id: o.id })
    .from(o)
    .where(and(eq(o.belgeId, belgeId), sql`starts_with(${o.cihaz}, ${DOSYA_CIHAZ_ONEKI})`, isNull(o.geriAlinan), sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o.id})`))
    .limit(1);
  return !!r;
}

/**
 * Okutma ekranının belgesi: kapı belgeKapisi'nin aynısı, ayrıca belge verilen şubenin ve istenen türlerden olmalı (sayım
 * ekranları yalnız sayımı, telefonun okutma uçları ve fiş ekranları mal kabulü ve çıkışı da açar; KP-49). Değilse "Belge bulunamadı"
 */
async function sayimKapisi(db: Exec, kisi: StokKisisi, belgeId: unknown, subeId: string, turler: readonly BelgeTuru[] = ["sayim"]): Promise<Belge> {
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (!turler.includes(belge.tur as BelgeTuru) || belge.branchId !== subeId) throw new UserError(BELGE_YOK);
  return belge;
}

async function sayimBasligiOf(db: Exec, b: Belge): Promise<SayimBasligi> {
  const [adlar, bolumSayimi] = await Promise.all([kisiAdlari(db, [b.acanId]), sayilanBolumleriOku(db, b)]);
  return {
    id: b.id,
    subeId: b.branchId,
    tur: b.tur as BelgeTuru,
    durum: b.durum as BelgeDurumu,
    surum: b.surum,
    kapsam: b.kapsam === "bolum" ? "bolum" : "tam",
    kategoriler: b.kapsam === "bolum" ? (b.kapsamKategoriler ?? []) : [],
    acilis: b.acilis,
    acildi: b.acildiAt.toISOString(),
    acan: b.acanId ? (adlar.get(b.acanId) ?? null) : null,
    okutmayaAcik: okutmaKabulu(b.durum as BelgeDurumu).kabul === "normal",
    ...(bolumSayimi ? { bolumSayimi } : {}),
    ...(toplamaMi(b) ? { toplanan: b.sayimBolumleri.toplanan.map((x) => x.belge) } : {}),
  };
}

/**
 * Okutulan belgenin başlığı (okutma ucunun kapısı): kapı belgeKapisi'nin aynısı, ayrıca belge verilen şubenin ve istenen
 * türlerden olmalı (varsayılan yalnız sayım)
 */
export async function sayimBasligi(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb(), turler: readonly BelgeTuru[] = ["sayim"]): Promise<SayimBasligi> {
  kisiKapisi(kisi, "stok.say");
  return sayimBasligiOf(db, await sayimKapisi(db, kisi, belgeId, subeId, turler));
}

/** Sayılan toplamlar; `sadece` verilirse yalnız o ürünlerin ve barkodların satırları (özet her zaman bütün belgenin) */
async function sayimToplamlariOf(db: Exec, belgeId: number, sadece?: { urunIds: number[]; barkodlar: string[] }): Promise<SayimToplamlari> {
  const o = s.magazaStokOkutmalari;
  const kod = sql`coalesce(${o.barkodNorm}, ${o.barkod})`;
  const [urunSatirlari, barkodSatirlari, [sayac]] = await Promise.all([
    db
      .select({ urunId: o.urunId, adet: sql<string>`sum(${o.adet})` })
      .from(o)
      .where(and(eq(o.belgeId, belgeId), sql`${o.urunId} is not null`))
      .groupBy(o.urunId),
    db
      .select({ barkod: sql<string>`${kod}`, adet: sql<string>`sum(${o.adet})` })
      .from(o)
      .where(and(eq(o.belgeId, belgeId), isNull(o.urunId)))
      .groupBy(kod),
    db
      .select({
        okutma: sql<number>`count(*) filter (where ${o.geriAlinan} is null and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id))::int`,
      })
      .from(o)
      .where(eq(o.belgeId, belgeId)),
  ]);
  const urunler = urunSatirlari.map((r) => ({ urunId: r.urunId!, sayilan: Math.max(0, Number(r.adet)) }));
  const bilinmeyenler = barkodSatirlari.map((r) => ({ barkod: r.barkod, sayilan: Math.max(0, Number(r.adet)) }));
  const ozet = {
    urun: urunler.filter((x) => x.sayilan > 0).length,
    adet: urunler.reduce((n, x) => n + x.sayilan, 0) + bilinmeyenler.reduce((n, x) => n + x.sayilan, 0),
    okutma: sayac?.okutma ?? 0,
    bilinmeyen: bilinmeyenler.filter((x) => x.sayilan > 0).length,
  };
  if (!sadece) return { ozet, urunler: urunler.sort((a, b) => a.urunId - b.urunId), bilinmeyenler: bilinmeyenler.sort((a, b) => a.barkod.localeCompare(b.barkod)) };
  const u = new Set(sadece.urunIds);
  const k = new Set(sadece.barkodlar);
  return { ozet, urunler: urunler.filter((x) => u.has(x.urunId)), bilinmeyenler: bilinmeyenler.filter((x) => k.has(x.barkod)) };
}

/**
 * Belgenin durumu ve sürümü (`stok.say`); rakam yok. Kasayı bekleyen sayfa birkaç saniyede bir sorar. `cihaz` verilirse (okutma
 * ekranı) belgede şu an okutan öbür cihazlar da: kim, hangi bölümde
 */
export async function belgeDurumu(kisi: StokKisisi, belgeId: unknown, subeId: string, cihaz: string | null = null, db: DB = getDb()): Promise<BelgeDurumYaniti> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, BELGE_TURLERI);
  return {
    durum: b.durum,
    surum: b.surum,
    kasaDurum: b.kasaDurumAt ? b.kasaDurumAt.toISOString() : null,
    ...(cihaz !== null ? { sayanlar: okutmaKabulu(b.durum as BelgeDurumu).kabul === "red" ? [] : await sayanlariOku(db, b.id, cihaz) } : {}),
  };
}

/** Son dakikalarda okutan öbür cihazlar, son okuttuklarının bölümüyle. Kör sayım: ürün ve adet yok */
async function sayanlariOku(db: DB, belgeId: number, cihaz: string): Promise<BirlikteSayan[]> {
  const c = s.magazaStokCihazlari;
  const o = s.magazaStokOkutmalari;
  const sinir = new Date(Date.now() - SAYAN_TAZE_MS);
  // Dosyadan yükleyen okutmuyor: başında kimse yok
  const canli = (await db.select().from(c).where(and(eq(c.belgeId, belgeId), ne(c.cihaz, cihaz), gte(c.sonTemas, sinir))).orderBy(asc(c.kisiAdi), asc(c.cihaz))).filter((x) => !dosyaCihaziMi(x.cihaz));
  if (!canli.length) return [];
  const kisi = sql<number>`coalesce(${o.kisiId}, 0)`;
  const son = await db
    .selectDistinctOn([o.cihaz, kisi], { cihaz: o.cihaz, kisi, bolum: o.bolumId })
    .from(o)
    .where(and(eq(o.belgeId, belgeId), inArray(o.cihaz, [...new Set(canli.map((x) => x.cihaz))]), gte(o.varisAt, sinir), isNull(o.geriAlinan)))
    .orderBy(o.cihaz, kisi, desc(o.varisAt), desc(o.zaman));
  return canli.flatMap((x) => {
    const r = son.find((y) => y.cihaz === x.cihaz && Number(y.kisi) === x.kisiId);
    if (!r) return [];
    const kasa = x.cihaz.startsWith("kasa:");
    return [{ cihaz: x.cihaz, kisi: x.kisiAdi && !(kasa && x.kisiAdi === KASA_KISI_ADI) ? x.kisiAdi : null, cihazAdi: kasa ? null : x.cihazAdi, bolum: r.bolum }];
  });
}

/**
 * Telefonun sayım ekranının verisi (KP-48a): başlık, sayılan toplamlar, kategori sayımında kapsamın ürün sayısı ve bu cihazın
 * (bu kişinin) son okutmaları. Kör sayım: beklenen, fark, kasanın sonucu ve sayılmayan satırlar YOK; yetkilinin (`stok.onay`)
 * yanıtı da aynı (bu ekran sayan içindir; farkı KP-48b'nin inceleme ekranı gösterir)
 */
export async function sayimDurumu(
  kisi: StokKisisi,
  belgeId: unknown,
  subeId: string,
  secenek: { cihaz?: string | null; son?: number; sadece?: { urunIds: number[]; barkodlar: string[] }; turler?: readonly BelgeTuru[] } = {},
  db: DB = getDb(),
): Promise<SayimDurumu> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, secenek.turler);
  const o = s.magazaStokOkutmalari;
  const enCok = Math.min(100, Math.max(0, Math.trunc(secenek.son ?? 0)));
  const cihaz = typeof secenek.cihaz === "string" && secenek.cihaz.length <= 70 ? secenek.cihaz : null;
  // Bölünmüş okutmanın yerine parçaları görünür
  const bolunenler = (b.barkodDuzeltmeleri ?? []).flatMap((x) => (x.bolunen ? [x.bolunen.asil] : []));
  const [belge, toplamlar, kapsamUrun, son, dosyadan, bolumler, duzeltmeler] = await Promise.all([
    sayimBasligiOf(db, b),
    sayimToplamlariOf(db, b.id, secenek.sadece),
    b.kapsam === "bolum" && !b.sayimBolumleri ? kapsamUrunSayisi(db, b) : Promise.resolve(null),
    enCok && cihaz
      ? db
          .select({
            id: o.id,
            urunId: o.urunId,
            barkod: o.barkod,
            adet: o.adet,
            geriAlinan: o.geriAlinan,
            bolum: o.bolum,
            bolumId: o.bolumId,
            zaman: o.zaman,
            duzeltmeId: o.duzeltmeId,
            geriAlindi: sql<boolean>`exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`,
          })
          .from(o)
          .where(and(eq(o.belgeId, b.id), eq(o.cihaz, cihaz), eq(o.kisiId, kisi.id), bolunenler.length ? notInArray(o.id, bolunenler) : undefined))
          .orderBy(desc(o.varisAt), desc(o.zaman))
          .limit(enCok)
      : Promise.resolve([]),
    b.tur === "mal_kabul" ? dosyaSatiriVar(db, b.id) : Promise.resolve(null),
    belgeBolumOzeti(db, b),
    belgeninDuzeltmeleri(db, b),
  ]);
  const adlar = await barkodsuzAdlar(db, toplamlar.urunler.map((x) => x.urunId));
  return {
    belge,
    ...toplamlar,
    ...(adlar.length ? { adlar } : {}),
    kapsamUrun,
    son: son.map(({ bolumId, duzeltmeId, ...r }) => ({ ...r, ...(bolumler ? { bolumId } : {}), ...(duzeltmeId ? { duzeltildi: true as const } : {}), geriAlindi: !!r.geriAlindi, zaman: new Date(r.zaman).toISOString() })),
    ...(dosyadan === null ? {} : { dosyadan }),
    ...(duzeltmeler.length ? { duzeltmeler } : {}),
    // Bölümü olmayan yerde yanıt değişmez: anahtarlar hiç yok
    ...(bolumler ?? {}),
  };
}

/** Okutma ekranının açılışında belgenin bölümleri (`stok.say`): bölümü olmayan yerde null; ekran sonra belge ucundan yeniler */
export async function belgeninBolumleri(kisi: StokKisisi, belgeId: unknown, subeId: string, turler: readonly BelgeTuru[], db: DB = getDb()): Promise<BelgeBolumleri | null> {
  kisiKapisi(kisi, "stok.say");
  return belgeBolumOzeti(db, await sayimKapisi(db, kisi, belgeId, subeId, turler));
}

// ---------------------------------------------------------------- Bitiş ve onay (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı)

export interface SayimCihazlari {
  belge: { id: number; durum: BelgeDurumu; surum: number };
  /** Bu sayıma okutma gönderen cihazlar (cihaz ve kişi başına): son temas, okutma sayısı, telefonun bildirdiği kuyruk */
  cihazlar: SayimCihazi[];
  /** Kasanın stok desteği (Bitir'den önce uyarı; engellemez) */
  kasa: KasaStokDurumu;
  /** Panelin saati: "son birkaç dakika" bununla ölçülür */
  simdi: string;
  /** Katalogda karşılığı olmayan kodlar (stoğa girmez); yoksa anahtar yok */
  bilinmeyen?: BilinmeyenKodlar;
  /** Tam sayımda hiç okutulmayan etkin bölümlerin adları (stok söylenmez: kör sayım); yoksa anahtar yok */
  okutulmayanBolumler?: string[];
  /** Yalnız bölüm sayımında: Bitir, okutma olmayan her bölüm için "boş mu, sayılmadı mı" sorar */
  bolumSayimi?: SayilanBolumler;
  /**
   * Yalnız `stok.onay` sahibinin yanıtında, sayım sürerken: onaylanınca stoğu değişecekler (kör sayım: sayanın yanıtında bu
   * anahtar hiç yok); söylenecek nokta yoksa da yok
   */
  onayda?: BitirNoktalari;
}

/** Belgenin ürününü bekleyen kodları; okutmaya açık belgede kapanışın yapacağı son eşleme sayılır (`eslemePlani`) */
async function bekleyenKodlar(db: Exec, b: Belge): Promise<string[]> {
  const o = s.magazaStokOkutmalari;
  const kod = sql<string>`coalesce(${o.barkodNorm}, ${o.barkod})`;
  const rows = await db
    .select({ kod })
    .from(o)
    .where(and(eq(o.belgeId, b.id), isNull(o.urunId)))
    .groupBy(kod)
    .having(sql`sum(${o.adet}) > 0`)
    .orderBy(kod);
  if (!rows.length || !okutmayaAcikMi(b.durum)) return rows.map((r) => r.kod);
  const baglanacak = new Set((await eslemePlani(db, b.branchId, [b])).filter((x) => x.eski === null && x.yeni !== null).map((x) => x.kod));
  return rows.map((r) => r.kod).filter((k) => !baglanacak.has(k));
}

/**
 * Bitir'in onay penceresinin verisi (`stok.say`): sayıma okutma gönderen cihazlar kişi ve cihaz adıyla, okutma sayısı, son
 * gönderim anı ve telefonun son gönderimde bildirdiği kuyruk. Beklenen, fark ve stok YOK (sayan da görür); `onayda` yalnız
 * onaylayanın yanıtında. Cihaz satırı olmayan
 * eski okutmalar (bu sürümden önce) olaylardan gelir: son temas son okutmanın varışı, kuyruk bilinmiyor
 */
export async function sayimCihazlari(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb(), turler: readonly BelgeTuru[] = ["sayim"]): Promise<SayimCihazlari> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, turler);
  const o = s.magazaStokOkutmalari;
  const c = s.magazaStokCihazlari;
  const [olaylar, temaslar, kasa, bekleyenler, bolumler, onayda, bolumSayimi] = await Promise.all([
    db
      .select({
        cihaz: o.cihaz,
        kisiId: sql<number>`coalesce(${o.kisiId}, 0)`,
        // Son okutmanın kişisi (varışa, sonra cihazın anına göre); max() alfabetik seçerdi
        kisi: sql<string | null>`(array_agg(${o.kisiAdi} order by ${o.varisAt} desc, ${o.zaman} desc) filter (where ${o.kisiAdi} is not null))[1]`,
        cihazAdi: sql<string | null>`max(${o.cihazAdi})`,
        okutma: sql<number>`count(*) filter (where ${o.geriAlinan} is null and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id))::int`,
        sonVaris: sql<Date>`max(${o.varisAt})`,
      })
      .from(o)
      .where(and(eq(o.belgeId, b.id), gercekCihaz))
      .groupBy(o.cihaz, sql`coalesce(${o.kisiId}, 0)`),
    db.select().from(c).where(eq(c.belgeId, b.id)),
    kasaStokDestegi(b.branchId, db),
    bekleyenKodlar(db, b),
    b.tur === "sayim" && !b.sayimBolumleri ? belgeBolumOzeti(db, b) : Promise.resolve(null),
    // Bölüm sayımında okutulan, deponun toplamıyla ölçülmez: fark ancak onay ekranında bilinir
    b.tur === "sayim" && b.durum === "sayiliyor" && !b.sayimBolumleri && beklenenGorur(kisi.role) ? bitirNoktalari(db, b) : null,
    sayilanBolumleriOku(db, b),
  ]);
  // Mağaza bölüm seçmeden de sayılır: hiçbir bölümde okutma yoksa eksik kalan bölüm değildir
  const bolumlerdenSayildi = b.depoId !== null || !!bolumler?.bolumler.some((x) => x.adet > 0);
  const okutulmayanBolumler = (bolumlerdenSayildi ? (bolumler?.bolumler ?? []) : []).filter((x) => !x.arsiv && x.adet === 0).map((x) => x.ad);
  const bilinmeyen = bilinmeyenKodOzeti(bekleyenler);
  const anahtar = (cihaz: string, kisiId: number) => `${kisiId}\u0000${cihaz}`;
  // Kasanın kişisiz olayının ve cihazının yer tutucusu ("Kasa") ad değildir: ekran şubenin dilinde "Kasa"/"Till" yazar
  const kasaMi = (cihaz: string) => cihaz.startsWith("kasa:");
  const kisiOf = (cihaz: string, ad: string | null | undefined) => (ad && !(kasaMi(cihaz) && ad === KASA_KISI_ADI) ? ad : null);
  const cihazAdiOf = (cihaz: string, ad: string | null | undefined) => (kasaMi(cihaz) ? null : (ad ?? null));
  const byTemas = new Map(temaslar.map((t) => [anahtar(t.cihaz, t.kisiId), t]));
  const cihazlar = new Map<string, SayimCihazi>();
  for (const x of olaylar) {
    const t = byTemas.get(anahtar(x.cihaz, Number(x.kisiId)));
    const sonVaris = x.sonVaris ? new Date(x.sonVaris) : null;
    const sonTemas = t?.sonTemas && (!sonVaris || t.sonTemas > sonVaris) ? t.sonTemas : sonVaris;
    cihazlar.set(anahtar(x.cihaz, Number(x.kisiId)), {
      cihaz: x.cihaz,
      cihazAdi: cihazAdiOf(x.cihaz, t?.cihazAdi ?? x.cihazAdi),
      kisiId: Number(x.kisiId) || null,
      kisi: kisiOf(x.cihaz, t?.kisiAdi ?? x.kisi),
      okutma: x.okutma,
      sonTemas: sonTemas ? sonTemas.toISOString() : null,
      kuyrukta: t?.kuyrukta ?? null,
    });
  }
  // Okutması yazılmamış ama gönderen cihaz (bütün gönderimi kapalı belgeye ya da hep yinelenen)
  for (const t of temaslar) {
    const k = anahtar(t.cihaz, t.kisiId);
    if (!cihazlar.has(k)) cihazlar.set(k, { cihaz: t.cihaz, cihazAdi: cihazAdiOf(t.cihaz, t.cihazAdi), kisiId: t.kisiId || null, kisi: kisiOf(t.cihaz, t.kisiAdi), okutma: 0, sonTemas: t.sonTemas.toISOString(), kuyrukta: t.kuyrukta });
  }
  return {
    belge: { id: b.id, durum: b.durum as BelgeDurumu, surum: b.surum },
    cihazlar: [...cihazlar.values()].sort((x, y) => (y.sonTemas ?? "").localeCompare(x.sonTemas ?? "") || x.cihaz.localeCompare(y.cihaz)),
    kasa: kasa.durum,
    simdi: new Date().toISOString(),
    ...(bilinmeyen ? { bilinmeyen } : {}),
    ...(okutulmayanBolumler.length ? { okutulmayanBolumler } : {}),
    ...(bolumSayimi ? { bolumSayimi } : {}),
    ...(onayda ? { onayda } : {}),
  };
}

export interface SayimSonrasi {
  durum: BelgeDurumu;
  surum: number;
  bitti: string | null;
  onaylandi: string | null;
  onaylayan: string | null;
  uygulandi: string | null;
  iptal: { an: string | null; neden: string | null } | null;
  geriCekme: { an: string | null; neden: string | null } | null;
  /** Asıl yönetici sildi (`sayim-silme.ts`): sayfa yalnız bağlantısıyla açılır, silindiği yazar */
  silindi?: { an: string; kim: string | null };
  /**
   * Yalnız `stok.onay` sahibinin yanıtında (kör sayım: sayanın yanıtında bu anahtar hiç yok): kasanın son "bekliyor" bildirimi,
   * eğitim kipi, denemede girildiyse gerçek stok olduğu an, kasanın stok desteği, uygulanmayan satır; önceki sayımların
   * toplamasında toplanan sayımlar ve varsa onayın beklediği neden; bölüm sayımında bölüm bölüm sayılan adet; kasa önce başka
   * belgeyi bekliyorsa (`onceki_belge`) o belgeler
   */
  yetkili?: { kasaBekliyor: { neden: string; sayi: number | null; an: string | null } | null; oncekiler?: { id: number; tur: FisTuru }[]; egitim: boolean | null; gercekOldu: string | null; kasa: KasaStokDurumu; uygulanmayan: number; toplama?: ToplamaBilgisi; bolumAdetleri?: BolumAdedi[] };
}

/** Kasanın uygulayamadığı için sayımları da beklettiği mal kabul, çıkış ve transferler (sözleşme › `onceki_belge`) */
async function bekletenBelgeler(db: Exec, subeId: string): Promise<{ id: number; tur: FisTuru }[]> {
  const t = s.magazaStokBelgeleri;
  const rows = await db
    .select({ id: t.id, tur: t.tur })
    .from(t)
    .where(and(eq(t.branchId, subeId), inArray(t.tur, [...FIS_TURLERI]), eq(t.durum, "onaylandi"), inArray(t.kasaDurumNeden, ["urun_yok", "depo_yok"])))
    .orderBy(asc(t.id));
  return rows.map((r) => ({ id: r.id, tur: r.tur as FisTuru }));
}

/**
 * Bitmiş sayımın durum ekranı (KP-48b): bitiş, onay, uygulama, iptal ve geri çekme anları ve nedenleri. Kasanın bekleme
 * nedeni, eğitim kipi ve uygulanmayan satır sayısı yalnız yetkilinin yanıtında
 */
export async function sayimSonrasi(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<SayimSonrasi> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId);
  const sonuc: SayimSonrasi = {
    durum: b.durum as BelgeDurumu,
    surum: b.surum,
    bitti: iso(b.bittiAt),
    onaylandi: iso(b.onaylandiAt),
    onaylayan: b.onaylayanAdi,
    uygulandi: iso(b.uygulandiAt),
    iptal: b.iptalAt ? { an: iso(b.iptalAt), neden: b.iptalNedeni } : null,
    geriCekme: b.geriCekildiAt ? { an: iso(b.geriCekildiAt), neden: b.geriCekmeNedeni } : null,
    ...(b.silindiAt ? { silindi: { an: b.silindiAt.toISOString(), kim: b.silenAdi } } : {}),
  };
  if (!beklenenGorur(kisi.role)) return sonuc;
  const sr = s.magazaStokBelgeSatirlari;
  const [[{ n }], kasa, toplama, bolumAdetleri, oncekiler] = await Promise.all([
    db.select({ n: count() }).from(sr).where(and(eq(sr.belgeId, b.id), sql`${sr.uygulanmadi} is not null`)),
    kasaStokDestegi(b.branchId, db),
    toplamaBilgisi(db, b),
    sayimBolumAdetleri(db, [b]),
    b.kasaDurumNeden === "onceki_belge" ? bekletenBelgeler(db, b.branchId) : [],
  ]);
  sonuc.yetkili = {
    kasaBekliyor: b.kasaDurumNeden ? { neden: b.kasaDurumNeden, sayi: b.kasaDurumSayi, an: iso(b.kasaDurumAt) } : null,
    egitim: b.egitim,
    gercekOldu: iso(b.gercekOlduAt),
    kasa: kasa.durum,
    ...(oncekiler.length ? { oncekiler } : {}),
    uygulanmayan: Number(n),
    ...(toplama ? { toplama } : {}),
    ...bolumAdetleriOf(bolumAdetleri, b.id),
  };
  return sonuc;
}

export interface YazilmayanCihazSatiri {
  cihaz: string;
  cihazAdi: string | null;
  an: string;
  /** Barkodu olmayan üründe `barkod`, tanınmayan barkodda `ad` boş. Adet eksiyse yazılmayan bir geri almadır */
  satirlar: { barkod: string | null; ad: string | null; adet: number }[];
  /** Kasa bir seferde yollayabildiği kadar okutma yolladı: kalanı panele hiç gelmemiş olabilir (kasanın denetim kaydında) */
  devamiOlabilir: boolean;
}

/**
 * Belge kapandıktan sonra gelip yazılmayan okutmalar, cihaz başına (yalnız `stok.onay`; personelin hiçbir yanıtında yok).
 * Toplamı sıfıra inen satır (okutma ve geri alması ikisi de yazılmadı) gösterilmez
 */
export async function yazilmayanOkutmalar(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<YazilmayanCihazSatiri[]> {
  kisiKapisi(kisi, "stok.onay");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, BELGE_TURLERI);
  const cihazlar = (b.kasaBildirimleri?.yazilmayan?.cihazlar ?? []).map((c) => ({ ...c, satirlar: c.satirlar.filter((x) => x[2] !== 0) })).filter((c) => c.satirlar.length);
  if (!cihazlar.length) return [];
  const u = s.perakendeUrunler;
  const ids = [...new Set(cihazlar.flatMap((c) => c.satirlar.map((x) => x[1])).filter((x): x is number => x != null))];
  const adlar = new Map((await db.select({ id: u.id, ad: u.ad }).from(u).where(and(eq(u.branchId, b.branchId), sql`${u.id} = any(${`{${ids.join(",")}}`}::int[])`))).map((r) => [r.id, r.ad]));
  return cihazlar.map((c) => ({ cihaz: c.cihaz, cihazAdi: c.cihazAdi, an: c.an, devamiOlabilir: c.devamiOlabilir === true, satirlar: c.satirlar.map(([barkod, urunId, adet]) => ({ barkod, ad: adlar.get(urunId ?? 0) ?? null, adet })) }));
}

// ---------------------------------------------------------------- Mal kabul ve stok çıkışı (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları)

/**
 * Mal kabulün, stok çıkışının ya da depo transferinin başlığı (fiş ekranının kapısı; KP-49): belge verilen şubenin ve türün
 * değilse "Belge bulunamadı". Beklenen, fark ve kasanın sonucu yok (başlıkta zaten yok)
 */
export async function fisBasligi(kisi: StokKisisi, belgeId: unknown, subeId: string, tur: FisTuru, db: DB = getDb()): Promise<BelgeBasligi & { okutmayaAcik: boolean; netUrun: number; dosyaVar?: true }> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, [tur]);
  const o = s.magazaStokOkutmalari;
  // Toplamı sıfırın üstünde kalan ürün sayısı (taslak çıkışın "onay bekliyor" durumu bununla: fisDurumu)
  const [adlar, depolar, bolumler, dosyaVar, net, kasadaYok] = await Promise.all([
    kisiAdlari(db, [b.acanId]),
    belgeDepoAdlari(db, b.branchId, [b]),
    sayimBolumAdlari(db, [b]),
    tur === "mal_kabul" && b.durum === "taslak" ? dosyaSatiriVar(db, b.id) : false,
    db.execute(sql`select count(*)::int as n from (select ${o.urunId} from ${o} where ${o.belgeId} = ${b.id} and ${o.urunId} is not null group by 1 having sum(${o.adet}) > 0) x`) as unknown as Promise<{ n: number }[]>,
    bekleyenlerinKasadaYoklari(db, b.branchId, [b]),
  ]);
  return { ...baslik(b, adlar, depolar, bolumler), ...kasadaYokOf(kasadaYok, b.id), okutmayaAcik: okutmaKabulu(b.durum as BelgeDurumu).kabul === "normal", netUrun: Number(net[0]?.n ?? 0), ...(dosyaVar ? { dosyaVar } : {}) };
}

export interface TamamlamaOnizlemesi extends SayimCihazlari {
  tur: FisTuru;
  /** Belgeye girecek ürün ve toplam adet (toplamı sıfır olan satır girmez) */
  ozet: { urun: number; adet: number };
  /** Tamamla'yı durduran nedenler (belgeyiTamamla'nın aynı kuralı); boşsa tamamlanabilir */
  engeller: TamamlamaEngeli[];
  /** Yalnız açık mal kabulde: belgedeki dosya olaylarının sayısı. Tamamla bununla gider, arada dosya eklenir ya da geri alınırsa reddedilir */
  dosyaOlayi?: number;
  /**
   * Transferde kaynakta bilinenden fazlası (yalnız `stok.onay` sahibinin yanıtında; personelin yanıtında anahtar HİÇ yok):
   * kasanın son gerçek özetine göre (bütün satırlar, toplam ve özetin anı). Engellemez. Fazla yoksa, özet yoksa ya da kaynak
   * depo iken kasa depo dağılımını bildirmediyse null
   */
  kaynakUyarisi?: KaynakUyarisi | null;
  /**
   * Transferde personele "kaynağı kontrol edin": yalnız bilinenden fazlası varken `true`, yoksa anahtar yok. Ürün, sayı ve miktar
   * taşımaz; sayımı süren ürün için hiç gelmez. Yetkilinin yanıtında yok (o `kaynakUyarisi`'nı görür)
   */
  kaynagaBak?: true;
  /**
   * Depodan alınan taslakta "Hangi bölümden aldınız?": bölümsüz okutulmuş olup birden çok bölümde duran ürünler. `adet` bu
   * belgenindir, bölümün yanında miktar yoktur; kör sayımın bu kişiden gizlediği ürün girmez. Yoksa anahtar yok
   */
  bolumSorulari?: BolumSorusu[];
  /** Belge açıldıktan sonra aynı yerde sayılıp onaylanan ürünler, malın çıktığı ve girdiği yer ayrı. Engellemez; yoksa anahtar yok */
  sayildi?: SayilanYer[];
  /** Kasanın son bildirdiğine göre kasada olmayan ürünler: belge, onlar kasaya inene kadar bekler. Engellemez; yoksa anahtar yok */
  kasadaYok?: KasadaYok;
}

/** Sayım malı içerdiyse belge onu ikinci kez işler: onaylanmış sayım belgeyi bilmiyordu (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge) */
export interface SayilanYer {
  yon: "giris" | "cikis";
  /** Deponun adı; Mağaza null */
  yer: string | null;
  sayimlar: number[];
  /** Adları, ada göre; miktar yok */
  urunler: string[];
}

export interface BolumSorusu {
  urunId: number;
  ad: string;
  adet: number;
  bolumler: { id: number; ad: string }[];
}

export interface KaynakUyarisi {
  satirlar: { ad: string; aktarilan: number; bilinen: number }[];
  toplam: number;
  an: string;
  /** Bilinen adetlerden birine kasayı bekleyen belge girdi: özetin adedinden farklıdır, cümle nedenini söyler */
  bekleyen?: true;
}

/** Depodan alınan belgede bölümü sorulacak ürünler (`TamamlamaOnizlemesi.bolumSorulari`), ada göre */
async function bolumSorulariOf(db: Exec, kisi: StokKisisi, b: Belge, depoId: number): Promise<BolumSorusu[]> {
  const bolumler = await depolarinBolumleri(db, b.branchId, [depoId]);
  if (bolumler.length < 2) return [];
  const bolumsuz = new Map((await belgeBolumOkutmalari(db, b.id)).filter((x) => x.bolumId === null && x.adet > 0).map((x) => [x.urunId, x.adet]));
  if (!bolumsuz.size) return [];
  const stok = (await bolumBakiyeleri(db, b.branchId, { depoIds: [depoId], urunIds: [...bolumsuz.keys()] })).get(depoId);
  const cokBolumlu = [...(stok ?? [])].filter(([, x]) => [...x.values()].filter((q) => q > 0).length > 1);
  if (!cokBolumlu.length) return [];
  const u = s.perakendeUrunler;
  const stokOnay = beklenenGorur(kisi.role);
  const [urunler, sayimlar] = await Promise.all([
    db.select({ id: u.id, ad: u.ad, kategoriYolu: u.kategoriYolu }).from(u).where(sql`${u.id} = any(${`{${cokBolumlu.map(([id]) => id).join(",")}}`}::int[])`).orderBy(asc(u.ad), asc(u.id)),
    stokOnay ? Promise.resolve([]) : korSayimKapsamlari(b.branchId, db),
  ]);
  const stokOf = new Map(cokBolumlu);
  return urunler
    .filter((x) => !stokGizli(stokOnay, sayimlar, x))
    .map((x) => ({
      urunId: x.id,
      ad: x.ad,
      adet: bolumsuz.get(x.id)!,
      // Arşivdeki bölüm okutmaya seçilmez
      bolumler: bolumler.filter((y) => !y.arsiv && (stokOf.get(x.id)!.get(y.id) ?? 0) > 0).map((y) => ({ id: y.id, ad: y.ad })),
    }))
    .filter((x) => x.bolumler.length > 0);
}

/**
 * Transferin kaynağında bilinen miktarlar: şubenin GERÇEK özeti (deneme özeti değil). Kaynak Mağaza ise toplam − Σ depolar
 * (dağılım bilinmiyorsa toplam), kaynak depo ise o deponun kaydı (yoksa 0; dağılım bilinmiyorsa hesaplanmaz). Üstüne kasanın henüz
 * uygulamadığı tamamlanmış belgeler (`yerinBekleyenleri`): aynı mal iki transferle birden götürülmesin
 */
async function kaynakMiktarlari(db: Exec, b: Belge): Promise<{ miktar: (urunId: number) => number; bekleyen: ReadonlyMap<number, number>; an: Date } | null> {
  const o = s.magazaStokOzetleri;
  const [oz] = await db.select({ an: o.an, bakiyeler: o.bakiyeler, depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, b.branchId), eq(o.egitim, false)));
  if (!oz) return null;
  const dagilim = depoBakiyeleriOku(oz.depoBakiyeleri);
  if (b.depoId != null && dagilim === null) return null;
  const kaynak = new Map(yerBakiyeleri(bakiyeleriOku(oz.bakiyeler), dagilim, b.depoId));
  const bekleyen = await yerinBekleyenleri(db, b.branchId, b.depoId);
  return { miktar: (u) => (kaynak.get(u) ?? 0) + (bekleyen.get(u) ?? 0), bekleyen, an: oz.an };
}

/** Yetkilinin kaynak uyarısı: bilinenden fazlası aktarılan bütün ürünler */
async function kaynakUyarisiOf(db: Exec, b: Belge, kalemler: readonly { urunId: number; ad: string; adet: number }[]): Promise<KaynakUyarisi | null> {
  const kaynak = await kaynakMiktarlari(db, b);
  if (!kaynak) return null;
  const satirlar = kaynakFazlalari(kalemler, kaynak.miktar);
  if (!satirlar.length) return null;
  const bekleyen = kalemler.some((x) => kaynak.bekleyen.get(x.urunId) && kaynakFazlalari([x], kaynak.miktar).length);
  return { satirlar, toplam: satirlar.length, an: kaynak.an.toISOString(), ...(bekleyen ? { bekleyen: true as const } : {}) };
}

/**
 * Personele "kaynağı kontrol edin" denir mi: yalnız evet ya da hayır, ürün, sayı ve miktar yok. Açık bir sayımın kapsadığı ürün
 * hesaba girmez (kör sayım: `stokGizli`, stok adedini gizleyen kuralın aynısı)
 */
async function kaynagaBakilsinMi(db: DB, b: Belge, kalemler: readonly { urunId: number; ad: string; adet: number }[]): Promise<boolean> {
  const kaynak = await kaynakMiktarlari(db, b);
  const fazla = kaynak ? kalemler.filter((x) => kaynakFazlalari([x], kaynak.miktar).length) : [];
  if (!fazla.length) return false;
  const u = s.perakendeUrunler;
  const [urunler, sayimlar] = await Promise.all([
    db.select({ id: u.id, kategoriYolu: u.kategoriYolu }).from(u).where(sql`${u.id} = any(${`{${fazla.map((x) => x.urunId).join(",")}}`}::int[])`),
    korSayimKapsamlari(b.branchId, db),
  ]);
  return urunler.some((x) => !stokGizli(false, sayimlar, x));
}

/**
 * Taslağın ürünlerinden, belge açıldıktan sonra aynı yerde sayılıp sayımı onaylananlar. Gelen mal yalnız bulunduysa sayılanın içinde
 * olabilir; çıkan malın eksiğini sayım, bulunmayan ürünü sıfırladıysa da yazmıştır. Önceki sayımların toplaması saymaz, okur
 */
async function sayilanYerler(db: Exec, b: Belge, kalemler: readonly { urunId: number; ad: string; adet: number }[]): Promise<SayilanYer[]> {
  const urunler = new Map(kalemler.filter((x) => x.adet > 0).map((x) => [x.urunId, x.ad]));
  const uclar: { yon: SayilanYer["yon"]; yer: number | null }[] = b.tur === "transfer" ? [{ yon: "cikis", yer: b.depoId }, { yon: "giris", yer: b.hedefDepoId }] : [{ yon: b.tur === "cikis" ? "cikis" : "giris", yer: b.depoId }];
  if (!urunler.size) return [];
  const t = s.magazaStokBelgeleri;
  const r = s.magazaStokBelgeSatirlari;
  const rows = await db
    .select({ id: t.id, yer: t.depoId, urunId: r.urunId, giris: sql<boolean>`${r.sayilan} > 0 and ${r.sonOkutma} > ${b.acildiAt.toISOString()}::timestamptz`, cikis: sql<boolean>`coalesce(${r.ilkOkutma}, ${t.bittiAt}) > ${b.acildiAt.toISOString()}::timestamptz and (not ${r.sayilmadi} or ${r.fark} <> 0 or ${t.sayilmayanlar} = 'sifirla')` })
    .from(t)
    .innerJoin(r, eq(r.belgeId, t.id))
    .where(
      and(
        eq(t.branchId, b.branchId),
        eq(t.tur, "sayim"),
        inArray(t.durum, ["onaylandi", "uygulandi"]),
        eq(t.egitim, false),
        sql`${t.bittiAt} > ${b.acildiAt.toISOString()}::timestamptz`,
        toplamaDegil,
        eq(r.kasadaYok, false),
        isNull(r.uygulanmadi),
        sql`${r.karar} is distinct from 'ret'`,
        sql`${r.urunId} = any(${`{${[...urunler.keys()].join(",")}}`}::int[])`,
      ),
    )
    .orderBy(asc(t.id));
  const l = uclar.map((uc) => ({ ...uc, satirlar: rows.filter((x) => x.yer === uc.yer && x[uc.yon]) })).filter((x) => x.satirlar.length);
  if (!l.length) return [];
  const adlar = await depoAdlari(db, b.branchId);
  return l.map(({ yon, yer, satirlar }) => ({
    yon,
    yer: yer === null ? null : (adlar.get(yer) ?? ""),
    sayimlar: [...new Set(satirlar.map((x) => x.id))],
    urunler: [...new Set(satirlar.map((x) => x.urunId))].map((id) => urunler.get(id)!).sort((x, y) => x.localeCompare(y, "tr")),
  }));
}

/**
 * Tamamla penceresinin verisi (`stok.say`): okutma gönderen cihazlar (Bitir'in kalıbı: kişi, cihaz adı, son temas, kuyrukta
 * kalan), kasanın stok desteği, özet ve engeller. Stok, beklenen ve kasa bakiyesi YOK; yalnız yetkili (`stok.onay`) taslak
 * transferde kaynakta bilinenden fazlasını görür (`kaynakUyarisi`), personel yalnız "kaynağı kontrol edin" uyarısını (`kaynagaBak`). Yalnız mal kabul, çıkış ve transfer; sayım ve başka
 * şubenin belgesi "Belge bulunamadı". Belge açıldıktan sonra aynı yerde sayılmış ürünler herkese söylenir (`sayildi`; miktar yok)
 */
export async function tamamlamaOnizlemesi(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<TamamlamaOnizlemesi> {
  kisiKapisi(kisi, "stok.say");
  const b = await sayimKapisi(db, kisi, belgeId, subeId, FIS_TURLERI);
  const cihazlar = await sayimCihazlari(kisi, b.id, subeId, db, FIS_TURLERI);
  let satirlar: TamamlamaSatiri[];
  let kalemler: { urunId: number; ad: string; adet: number }[] = [];
  let bilinmeyen = 0;
  let dosyaOlayi: number | undefined;
  if (b.durum === "taslak") {
    const o = s.magazaStokOkutmalari;
    const u = s.perakendeUrunler;
    // Tamamla'nın yapacağı son eşleme yazılmadan işlenir: önizleme ile sonuç aynı
    const plan = new Map((await eslemePlani(db, b.branchId, [b])).map((x) => [`${x.eski}:${x.kod}`, x.yeni]));
    const olaylar = (
      await db.select({ id: o.id, urunId: o.urunId, adet: o.adet, zaman: o.zaman, geriAlinan: o.geriAlinan, barkodNorm: o.barkodNorm, baglandiAt: o.baglandiAt, duzeltmeId: o.duzeltmeId, cihaz: o.cihaz }).from(o).where(eq(o.belgeId, b.id))
    ).map((x) => {
      const yeni = x.urunId === null || (x.baglandiAt && !x.duzeltmeId) ? plan.get(`${x.urunId}:${x.barkodNorm}`) : undefined;
      return yeni === undefined ? x : { ...x, urunId: yeni };
    });
    // Özetle aynı okumadan: pencerenin gösterdiği toplamın dosyaları
    if (b.tur === "mal_kabul") dosyaOlayi = olaylar.filter((x) => x.cihaz.startsWith(DOSYA_CIHAZ_ONEKI)).length;
    const ozet = satirOzeti(olaylar).sort((x, y) => x.urunId - y.urunId);
    const urunler = new Map<number, { ad: string; arsiv: Date | null; birim: string | null }>();
    const ids = ozet.map((x) => x.urunId);
    for (let i = 0; i < ids.length; i += 5000) {
      for (const r of await db.select({ id: u.id, ad: u.ad, arsiv: u.arsivlendiAt, birim: u.satisBirimi }).from(u).where(inArray(u.id, ids.slice(i, i + 5000)))) urunler.set(r.id, r);
    }
    satirlar = ozet.map((x) => {
      const r = urunler.get(x.urunId);
      return { ad: r?.ad ?? "", sayilan: Math.max(0, x.sayilan), arsivde: !!r?.arsiv, adetli: adetleSayilir(r?.birim) };
    });
    kalemler = ozet.map((x) => ({ urunId: x.urunId, ad: urunler.get(x.urunId)?.ad ?? "", adet: x.sayilan }));
    const geriAlinan = new Set(olaylar.map((x) => x.geriAlinan));
    bilinmeyen = olaylar.filter((x) => x.urunId === null && !x.geriAlinan && !geriAlinan.has(x.id)).length;
  } else {
    satirlar = await tamamlamaSatirlari(db, b.id);
  }
  const tur = b.tur as FisTuru;
  const onizleme: TamamlamaOnizlemesi = {
    ...cihazlar,
    tur,
    ozet: tamamlamaOzeti(satirlar),
    engeller: b.durum === "taslak" ? tamamlamaEngelleri({ bilinmeyen, satirlar }) : [],
    ...(dosyaOlayi === undefined ? {} : { dosyaOlayi }),
  };
  // Kör sayım: anahtar yalnız yetkilinin transfer yanıtına girer
  if (b.durum === "taslak" && b.depoId !== null && bolumdenAliyorMu(b)) {
    const sorular = await bolumSorulariOf(db, kisi, b, b.depoId);
    if (sorular.length) onizleme.bolumSorulari = sorular;
  }
  if (b.durum === "taslak") {
    const [sayildi, kasadaYok] = await Promise.all([sayilanYerler(db, b, kalemler), kasadaYokBilgisi(db, b.branchId, kalemler)]);
    if (sayildi.length) onizleme.sayildi = sayildi;
    if (kasadaYok) onizleme.kasadaYok = kasadaYok;
  }
  if (tur === "transfer" && beklenenGorur(kisi.role)) onizleme.kaynakUyarisi = b.durum === "taslak" ? await kaynakUyarisiOf(db, b, kalemler) : null;
  else if (tur === "transfer" && b.durum === "taslak" && (await kaynagaBakilsinMi(db, b, kalemler))) onizleme.kaynagaBak = true;
  return onizleme;
}

export interface AyniBelgeNolu {
  id: number;
  durum: BelgeDurumu;
  kaynakNo: string | null;
  acildi: string;
  acan: string | null;
}

/**
 * Şubede aynı belge numarasıyla açılmış öbür mal kabuller (KP-49): uyarı içindir, engellemez. Numara harf ve rakamlarıyla
 * karşılaştırılır ("INV-0042" ile "inv 0042" aynı); iptal ve geri çekilmiş belge sayılmaz (saf kural: `ayniBelgeNolar`).
 * `haric`: açık belgenin kendisi. En çok 20, eskiden yeniye
 */
export async function ayniBelgeNoluMalKabuller(kisi: StokKisisi, subeId: string, no: unknown, db: DB = getDb(), haric?: number, islem?: string | null): Promise<AyniBelgeNolu[]> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const anahtar = typeof no === "string" && no.length <= 200 ? belgeNoAnahtari(no) : null;
  const benim = acmaIslemiOku(islem);
  if (!anahtar) return [];
  const t = s.magazaStokBelgeleri;
  // Veritabanı adayları daraltır (küçük harf, harf ve rakam dışı silinmiş); son söz saf kuralın (NFKC ve durum)
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, sube.id), eq(t.tur, "mal_kabul"), sql`regexp_replace(lower(${t.kaynakNo}), '[^a-z0-9]', '', 'g') = ${anahtar}`, benim ? sql`not (${t.acmaIslemi} is not distinct from ${benim}::uuid and ${t.acanId} is not distinct from ${kisi.id})` : undefined))
    .orderBy(asc(t.id))
    .limit(50);
  const ayni = ayniBelgeNolar(
    no as string,
    rows.map((r) => ({ id: r.id, kaynakNo: r.kaynakNo, durum: r.durum as BelgeDurumu, acanId: r.acanId, acildiAt: r.acildiAt })),
    haric,
  ).slice(0, 20);
  const adlar = await kisiAdlari(db, ayni.map((r) => r.acanId));
  return ayni.map((r) => ({ id: r.id, durum: r.durum, kaynakNo: r.kaynakNo, acildi: r.acildiAt.toISOString(), acan: r.acanId ? (adlar.get(r.acanId) ?? null) : null }));
}

export interface FarkSatiri {
  urunId: number;
  ad: string;
  barkod: string | null;
  sku: string | null;
  nitelik: string;
  sayilan: number;
  beklenen: number | null;
  fark: number | null;
  sayilmadi: boolean;
  kasadaYok: boolean;
  hareketGordu: boolean | null;
  kapsamDisi: boolean;
  ikiKez: boolean;
  uygulanmadi: string | null;
  karar: string | null;
  /** Farkın para değeri (KP-24b): yalnız yöneticinin yanıtında anahtar var */
  deger?: FarkSatirDegeri;
  /** Stoğa daha önce girdiği belge: yalnız onay noktasının süzgecinde (`noktaSuzgeciMi`) */
  onceki?: OncekiKayit;
  /** Yalnız önceki sayımların toplamasında: sayılan ve beklenen yerine bölümler, sonra çıkan ve gelen, toplam */
  toplama?: ToplamaSatirRakami;
  /** Yalnız bölüm sayımında: ürünün okutulduğu bölümler ve adetleri */
  bolumler?: [ad: string, adet: number][];
}

export interface FarkListesi {
  belge: { id: number; durum: BelgeDurumu; surum: number; kapsam: "tam" | "bolum"; egitim: boolean | null; sayilmayanlar: string | null; sonucVar: boolean };
  /** `deger` (farkın para değeri, bütün belgenin satırlarından; KP-24b) yalnız yöneticinin yanıtında */
  ozet: FarkOzeti & { ikiKez: number; bilinmeyen: number; uygulanmadi: number; satir: number; deger?: FarkDegeri; /** Sayılanların hiçbiri kasada yok: onaylanmaz */ hicbiriKasadaYok?: true };
  /** Süzgeç başına satır sayısı (aramasız) */
  sayilar: SuzgecSayilari;
  suzgec: FarkSuzgeci;
  ara: string;
  sayfa: number;
  boy: number;
  /** Süzgeç ve aramayla eşleşen satır (sayfalamadan önce) */
  toplam: number;
  satirlar: FarkSatiri[];
  /** Bilinmeyen barkod süzgecinin satırları: barkod, sayılan, okutma; ürünü sonradan kataloğa eklendiyse o ürün */
  bilinmeyenler: { barkod: string; sayilan: number; okutma: number; urun?: { ad: string; arsiv: boolean; /** Metreyle ya da kiloyla satılıyor */ adetsiz?: true } }[];
  /** O süzgeçte: ürünü eklemek bu sayımda ne yapar, kaç barkodun ürünü artık katalogda (aramadan bağımsız) */
  bilinmeyenHali?: BilinmeyenHali;
  taninan?: number;
  /** İncelemedeki sayımda onayla sıfırlanacak bölümler (süzgeçten bağımsız); yoksa anahtar yok */
  bosalacakBolumler?: { ad: string; urun: number; adet: number }[];
  /** İncelemedeki sayımda onaylamadan önce bakılacaklar (süzgeçten bağımsız); yoksa anahtar yok */
  noktalar?: OnayNoktalari;
  /** İncelemedeki sayımda okutma telefondan geldiyse; yoksa anahtar yok */
  telefonlaSayildi?: true;
  /** Önceki sayımların toplaması; yoksa anahtar yok */
  toplama?: true;
}

/**
 * Fark listesi (yalnız `stok.onay`; kör sayımın tersi): kasanın sonucuyla satırlar (ürün, nitelik, barkod, sayılan, beklenen,
 * fark), süzgeçler (`FARK_SUZGECLERI`), ada,
 * barkoda ya da stok koduna göre arama, sayfalama (sunucuda süzülür: 12.000 satırlık ve fazlası sayılmayanlı sayımda da telefona
 * en çok bir sayfa gider). Özet ve onayın sayıları `farkOzeti`'nden (onay da aynısını yazar). Belge sayım ve bu şubenin olmalı.
 *
 * Farkın para değeri (KP-24b; KP-56 S5) YALNIZ yöneticide (`maliyetGorur`): bugünkü alış maliyeti hafif sorgunun yanında tek
 * seferde okunur, özete bütün belgenin değeri (`farkDegeri`), sayfanın satırlarına satırın değeri eklenir. Müdürün sorgusu
 * `alis_maliyeti`'ni hiç seçmez, yanıtında değer ve maliyet anahtarı yoktur. Onay ve işlem geçmişi para yazmaz
 */
export async function farkListesi(
  kisi: StokKisisi,
  belgeId: unknown,
  subeId: string,
  secenek: { suzgec?: FarkSuzgeci; ara?: string; sayfa?: number; boy?: number } = {},
  db: DB = getDb(),
): Promise<FarkListesi> {
  kisiKapisi(kisi, "stok.onay");
  const b = await sayimKapisi(db, kisi, belgeId, subeId);
  const sr = s.magazaStokBelgeSatirlari;
  const o = s.magazaStokOkutmalari;
  const u = s.perakendeUrunler;
  const deger = maliyetGorur(kisi.role);
  const hafifAlanlar = { urunId: sr.urunId, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, fark: okunanFark, beklenen: sr.beklenen, uygulanmadi: sr.uygulanmadi };
  const [hafif, bolumlu, bilinmeyenler] = await Promise.all([
    // Yalnız yöneticide hafif sorgu ürünün bugünkü alış maliyetini de seçer (tek seferde); müdürün sorgusu alis_maliyeti'ni hiç seçmez
    deger
      ? db
          .select({ ...hafifAlanlar, maliyet: u.alisMaliyeti })
          .from(sr)
          .leftJoin(u, eq(u.id, sr.urunId))
          .where(eq(sr.belgeId, b.id))
      : (db.select(hafifAlanlar).from(sr).where(eq(sr.belgeId, b.id)) as Promise<(OnaySatiri & { urunId: number; uygulanmadi: string | null; maliyet?: number | null })[]>),
    // İki kez sayılmış olabilir: bölümü yazılmış, geri alınmamış okutmaların (ürün, bölüm, cihaz) üçlüleri
    db
      .selectDistinct({ urunId: o.urunId, bolum: o.bolum, bolumId: o.bolumId, bolumAdi: s.magazaDepoBolumleri.ad, cihaz: o.cihaz })
      .from(o)
      .leftJoin(s.magazaDepoBolumleri, eq(s.magazaDepoBolumleri.id, o.bolumId))
      .where(and(eq(o.belgeId, b.id), sql`${o.urunId} is not null`, sql`${o.bolum} is not null`, isNull(o.geriAlinan), sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`)),
    bilinmeyenBarkodlar(db, b.id),
  ]);
  const toplama = toplamaMi(b);
  const bekleyenToplama = toplama && b.durum === "incelemede";
  if (bekleyenToplama) {
    // Farkı onayda yazılır: onaylayan ne yazılacağını şimdiden görsün
    const hesaplar = new Map((await db.select({ urunId: sr.urunId, hesap: sr.bolumHesabi }).from(sr).where(and(eq(sr.belgeId, b.id), eq(sr.kasadaYok, false)))).map((x) => [x.urunId, x.hesap]));
    for (const x of hafif) x.fark = hesaplar.has(x.urunId) ? toplamaSatirRakami(hesaplar.get(x.urunId)!, true, new Map()).fark : null;
  }
  const farkliUrunler = bekleyenToplama ? hafif.filter((x) => x.fark).map((x) => x.urunId) : null;
  const ikiKez = ikiKezSayilmisOlabilir(bolumlu.map((x) => ({ ...x, urunId: x.urunId! })));
  const ikiKezSet = new Set(ikiKez);
  // Onay beklerken satırda kasanın bildirdiği yazılıdır: Sıfırla'nın söyleyeceği adet onayda yazılacak olanla aynı
  const sifirlama = b.durum === "incelemede" ? await sifirlamaRakamlari(db, b, hafif) : null;
  const oz = farkOzeti(hafif, (b.sayilmayanlar as SayilmayanlarKarari | null) ?? null);
  const satirdaIkiKez = hafif.filter((x) => ikiKezSet.has(x.urunId)).length;
  // Sayılanların hiçbiri kasada yoksa onaylanmaz (`sayimiOnayla`): sayılan hiçbir adet yazılmazdı
  const kasadaHicYok = hicbiriKasadaYok(hafif);
  // Bölüm sayımının onayı kendi ekranındadır (`bolumOnayiOku`): satırların farkı ancak onaylanınca yazılır
  const bulgu = b.durum === "incelemede" && !kasadaHicYok && !b.sayimBolumleri ? await onayNoktalariOku(db, b, hafif, bilinmeyenler, sifirlama?.bekler) : null;
  const noktaUrunleri = { azalan: bulgu?.azalanlar ?? [], artan: bulgu?.artanlar ?? [], hesapsiz: bulgu?.hesapsizlar ?? [], karisik: bulgu?.karisiklar ?? [] };
  const sayilar: SuzgecSayilari = {
    hepsi: hafif.length,
    fark: oz.farkOlan,
    sayilmayan: oz.sayilmayan,
    iki_kez: satirdaIkiKez,
    bilinmeyen: bilinmeyenler.length,
    kasada_yok: oz.kasadaYok,
    uygulanmadi: hafif.filter((x) => x.uygulanmadi).length,
    ...(noktaUrunleri.azalan.length ? { azalan: noktaUrunleri.azalan.length } : {}),
    ...(noktaUrunleri.artan.length ? { artan: noktaUrunleri.artan.length } : {}),
    ...(noktaUrunleri.hesapsiz.length ? { hesapsiz: noktaUrunleri.hesapsiz.length } : {}),
    ...(noktaUrunleri.karisik.length ? { karisik: noktaUrunleri.karisik.length } : {}),
  };
  const istenen = secenek.suzgec ?? "hepsi";
  // Onaydan sonra ya da belge değişince noktanın süzgeci boşalır: eski bağlantı bütün listeyi açar
  const suzgec = noktaSuzgeciMi(istenen) && !sayilar[istenen] ? "hepsi" : istenen;
  const boy = Math.min(200, Math.max(1, Math.trunc(secenek.boy ?? 50)));
  const sayfa = Math.min(100_000, Math.max(1, Math.trunc(secenek.sayfa ?? 1)));
  const ara = (secenek.ara ?? "").trim().slice(0, 80);
  const belge = {
    id: b.id,
    durum: b.durum as BelgeDurumu,
    surum: b.surum,
    kapsam: (b.kapsam === "bolum" ? "bolum" : "tam") as "tam" | "bolum",
    egitim: b.egitim,
    sayilmayanlar: b.sayilmayanlar,
    sonucVar: !!b.sonucAt || hafif.some((x) => x.beklenen != null),
  };
  const ozet = {
    ...oz,
    ikiKez: satirdaIkiKez,
    bilinmeyen: bilinmeyenler.length,
    uygulanmadi: sayilar.uygulanmadi,
    satir: hafif.length,
    ...(kasadaHicYok ? { hicbiriKasadaYok: true as const } : {}),
    ...(deger ? { deger: farkDegeri(hafif) } : {}),
  };
  // Deneme kipinin belgesi bölümlere yazılmaz: sıfırlanacak bölüm yok
  const bosalacak = b.durum === "incelemede" && !b.egitim && !b.sayimBolumleri ? await bosalacakBolumlerOf(db, b, hafif.filter(onayaGirer).map((x) => x.urunId)) : [];
  const ortak = { belge, ozet, sayilar, suzgec, ara, sayfa, boy, ...(bosalacak.length ? { bosalacakBolumler: bosalacak } : {}), ...(bulgu?.noktalar ? { noktalar: bulgu.noktalar } : {}), ...(bulgu?.telefonla ? { telefonlaSayildi: true as const } : {}), ...(toplama ? { toplama: true as const } : {}) };
  if (suzgec === "bilinmeyen") {
    const aranan = ara.toLocaleLowerCase("en");
    const liste = aranan ? bilinmeyenler.filter((x) => x.barkod.toLocaleLowerCase("en").includes(aranan)) : bilinmeyenler;
    const eslesen = await barkodlariEsle(db, subeId, bilinmeyenler.map((x) => x.barkod));
    const gorunen = liste.slice((sayfa - 1) * boy, sayfa * boy);
    const idler = [...new Set(gorunen.flatMap((x) => eslesen.get(x.barkod)?.id ?? []))];
    const adlar = new Map(idler.length ? (await db.select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler }).from(u).where(inArray(u.id, idler))).map((x) => [x.id, [x.ad, niteliklerOzeti(x.nitelikler)].filter(Boolean).join(" · ")]) : []);
    const taninan = bilinmeyenler.filter((x) => eslesen.has(x.barkod)).length;
    return {
      ...ortak,
      toplam: liste.length,
      satirlar: [],
      bilinmeyenHali: await bilinmeyenHaliOku(db, b),
      ...(taninan ? { taninan } : {}),
      bilinmeyenler: gorunen.map((x) => {
        const e = eslesen.get(x.barkod);
        return { ...x, ...(e ? { urun: { ad: adlar.get(e.id) ?? "", arsiv: !!e.arsivlendiAt, ...(adetleSayilir(e.satisBirimi) ? {} : { adetsiz: true as const }) } } : {}) };
      }),
    };
  }
  const kosul: (SQL | undefined)[] = [eq(sr.belgeId, b.id)];
  if (suzgec === "fark" && farkliUrunler) kosul.push(sql`${sr.urunId} = any(${`{${farkliUrunler.join(",")}}`}::int[])`);
  else if (suzgec === "fark") kosul.push(sql`not ${sr.sayilmadi} and not ${sr.kasadaYok} and ${sr.karar} is distinct from 'ret' and coalesce(${sr.fark}, 0) <> 0`);
  // Sayılmayan süzgeci özetin sayısıyla aynı (sifirlamayaGirer): reddedilen sayılmayan satır yalnız "hepsi"nde
  if (suzgec === "sayilmayan") kosul.push(sql`${sr.sayilmadi} and ${sr.karar} is distinct from 'ret'`);
  if (noktaSuzgeciMi(suzgec)) kosul.push(sql`${sr.urunId} = any(${`{${noktaUrunleri[suzgec].join(",")}}`}::int[])`);
  if (suzgec === "kasada_yok") kosul.push(eq(sr.kasadaYok, true));
  if (suzgec === "uygulanmadi") kosul.push(sql`${sr.uygulanmadi} is not null`);
  if (suzgec === "iki_kez") kosul.push(sql`${sr.urunId} = any(${`{${ikiKez.join(",")}}`}::int[])`);
  if (ara) {
    const desen = `%${likeKacis(ara)}%`;
    const [sube] = await db.select({ locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, b.branchId));
    // Ad Ürünler'in arama kuralıyla (harf katlaması, renk, eşanlamlılar)
    const ad = adAramasi({ ad: u.ad, nitelikler: u.nitelikler }, ara, magazaEsanlamlari(sube));
    kosul.push(or(ad?.kosul, sql`${u.barkod} ilike ${desen} escape '\\'`, sql`${u.sku} ilike ${desen} escape '\\'`));
  }
  const where = and(...kosul);
  const sira =
    suzgec === "fark" || noktaSuzgeciMi(suzgec) ? [sql`abs(coalesce(${sr.fark}, 0)) desc`, asc(u.ad), asc(sr.urunId)] : suzgec === "sayilmayan" ? [sql`coalesce(${sr.beklenen}, 0) desc`, asc(u.ad), asc(sr.urunId)] : [...(suzgec === "hepsi" ? [asc(sr.sayilmadi)] : []), asc(u.ad), asc(sr.urunId)];
  const [rows, [{ n }], bolumAdlari] = await Promise.all([
    db
      .select({
        urunId: sr.urunId,
        ad: u.ad,
        barkod: u.barkod,
        sku: u.sku,
        nitelikler: u.nitelikler,
        sayilan: sr.sayilan,
        beklenen: sr.beklenen,
        fark: okunanFark,
        sayilmadi: sr.sayilmadi,
        kasadaYok: sr.kasadaYok,
        hareketGordu: sr.hareketGordu,
        kapsamDisi: sr.kapsamDisi,
        uygulanmadi: sr.uygulanmadi,
        karar: sr.karar,
        ...(b.sayimBolumleri ? { hesap: sr.bolumHesabi } : {}),
      })
      .from(sr)
      .innerJoin(u, eq(u.id, sr.urunId))
      .where(where)
      .orderBy(...sira)
      .limit(boy)
      .offset((sayfa - 1) * boy),
    db.select({ n: count() }).from(sr).innerJoin(u, eq(u.id, sr.urunId)).where(where),
    b.sayimBolumleri ? depolarinBolumleri(db, b.branchId, [b.depoId]) : [],
  ]);
  const adOf = new Map(bolumAdlari.map((x) => [x.id, x.ad]));
  const rakamlar = (h: BolumHesabi | null | undefined, x: Pick<FarkSatiri, "kasadaYok" | "karar">) => {
    if (h && !toplama) return { bolumler: bolumAdlari.flatMap((y): [string, number][] => h.bolumler.flatMap((z) => (z.id === y.id && z.sayilan !== null ? [[y.ad, z.sayilan]] : []))) };
    if (!h?.yer) return {};
    const { fark, ...r } = toplamaSatirRakami(h, !x.kasadaYok && x.karar !== "ret", adOf);
    return { fark, toplama: r };
  };
  // Satırın değeri hafif satırdan (onaya girip girmediği ve maliyet: karar ve maliyet sayfanın sorgusunda yok). Hafif ile
  // sayfanın satırları ayrı okunur: arada kasa satırları yeniden yazdıysa sayfadaki ürün hafifte olmayabilir; o zaman maliyet
  // bilinmez, "Maliyet yok" demek yanlış iddia olur: satır değersiz ("—") çizilir, özet de o satırı saymamıştır
  const hafifOf = deger ? new Map(hafif.map((x) => [x.urunId, x] as const)) : null;
  const hafifDegeri = (h: (typeof hafif)[number] | undefined): FarkSatirDegeri => (h ? farkSatirDegeri(h, h.maliyet) : { tur: "yok" });
  return {
    ...ortak,
    toplam: Number(n),
    satirlar: rows.map(({ nitelikler, hesap, ...x }) => ({
      ...x,
      ...rakamlar(hesap, x),
      nitelik: niteliklerOzeti(nitelikler),
      ikiKez: ikiKezSet.has(x.urunId),
      ...(noktaSuzgeciMi(suzgec) && bulgu?.onceki.has(x.urunId) ? { onceki: bulgu.onceki.get(x.urunId) } : {}),
      ...(hafifOf ? { deger: hafifDegeri(hafifOf.get(x.urunId)) } : {}),
    })),
    bilinmeyenler: [],
  };
}

/** Sayımda bölüm adıyla sayılan ürünlerin okutulmadığı dolu bölümler: onay onları sıfırlar */
async function bosalacakBolumlerOf(db: Exec, b: Belge, sayilanUrunler: readonly number[]): Promise<{ ad: string; urun: number; adet: number }[]> {
  const bolumler = await depolarinBolumleri(db, b.branchId, [b.depoId]);
  if (!bolumler.length || !sayilanUrunler.length) return [];
  const sr = s.magazaStokBelgeSatirlari;
  const [okutmalar, satirlar] = await Promise.all([belgeBolumOkutmalari(db, b.id), db.select({ urunId: sr.urunId, ilkOkutma: sr.ilkOkutma, fark: sr.fark }).from(sr).where(eq(sr.belgeId, b.id))]);
  // Bölümlere yazımla aynı an: ürünün ilk okutması (`sayilanAni`); sayım sürerken bölüme giren mal sıfırlanacak görünmez
  const sayilan = new Set(sayilanUrunler);
  // Farkı boş satır kasaya gitmez, bölümlere de yazılmaz
  for (const r of satirlar) if (r.fark === null) sayilan.delete(r.urunId);
  const anlar = new Map(satirlar.filter((r) => sayilan.has(r.urunId)).map((r) => [r.urunId, sayilanAni(b, r.ilkOkutma)]));
  const stok = await bolumStoklari(db, bolumler.map((x) => x.id), anlar);
  return bosalacakBolumler(bolumler, [...sayilan], okutmalar, stok);
}

/** Kategori sayımının kapsamındaki arşivlenmemiş ürün sayısı (yalnız sayı) */
async function kapsamUrunSayisi(db: Exec, b: Belge): Promise<number> {
  const t = s.perakendeUrunler;
  const kosul = or(...(b.kapsamKategoriler ?? []).flatMap((k) => [eq(t.kategoriYolu, k), sql`${t.kategoriYolu} like ${`${likeKacis(k)}${KATEGORI_AYRACI}%`} escape '\\'`]));
  if (!kosul) return 0;
  const [r] = await db
    .select({ n: count() })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), isNull(t.arsivlendiAt), kosul));
  return Number(r?.n ?? 0);
}

/** Toplu gönderimden sonra yanıtın toplamları: yalnız gönderimin dokunduğu ürünler ve barkodlar, özet bütün belgenin */
export async function gonderiminToplamlari(belgeId: number, sadece: { urunIds: number[]; barkodlar: string[] }, db: DB = getDb()): Promise<SayimToplamlari> {
  return sayimToplamlariOf(db, belgeId, sadece);
}

/**
 * Sayım sözlüğü (KP-48a): şubenin barkodlu ürünleri (arşivdekiler dahil: okutma onlarla da eşlenir; geri alınan içe aktarmanın
 * ürünü yok, sunucu da tanımaz), sıkıştırılmış satırlar: [kimlik, barkod, ad, satış birimi, nitelik özeti, arşivde mi]. Stok,
 * beklenen ve fiyat YOK
 */
export async function sayimSozlugu(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<SozlukSatiri[]> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const u = s.perakendeUrunler;
  const rows = await db
    .select({ id: u.id, barkod: u.barkod, ad: u.ad, birim: u.satisBirimi, nitelikler: u.nitelikler, arsiv: u.arsivlendiAt })
    .from(u)
    .where(and(eq(u.branchId, sube.id), sql`${u.barkod} is not null`))
    .orderBy(asc(u.id));
  const geriAlinan = rows.some((r) => r.arsiv) ? await geriArsivlenenOku(db, sube.id) : null;
  return rows.filter((r) => !geriAlinan?.has(r.id)).map((r) => [r.id, r.barkod!, r.ad, r.birim, niteliklerOzeti(r.nitelikler), r.arsiv ? 1 : 0]);
}

/**
 * Sözlüğün barkodsuz ürünleri: aynı satır, barkodun yerinde stok kodu (kuralı `barkodlariEsle` ile aynı; arşivdekiler yok).
 * `kapali`: barkodlu ve arşivdeki ürünlerin bunlardan biriyle karışabilecek kodları (yalnız kod; telefon da eşlemesin)
 */
export async function sayimStokKodlari(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<{ kodlar: SozlukSatiri[]; kapali: string[] }> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const u = s.perakendeUrunler;
  const rows = await db
    .select({ id: u.id, sku: u.sku, ad: u.ad, birim: u.satisBirimi, nitelikler: u.nitelikler })
    .from(u)
    .where(and(eq(u.branchId, sube.id), stokKoduylaBulunur))
    .orderBy(asc(u.id));
  const gorunen = new Set(rows.map((r) => gorunenStokKodu(r.sku)).filter(Boolean));
  const obur = gorunen.size ? await db.select({ sku: u.sku }).from(u).where(and(eq(u.branchId, sube.id), isNotNull(u.sku), not(stokKoduylaBulunur))) : [];
  const kapali = [...new Set(obur.filter((r) => gorunen.has(gorunenStokKodu(r.sku))).map((r) => stokKoduAnahtari(r.sku)))].sort();
  return { kodlar: rows.map((r) => [r.id, r.sku ?? "", r.ad, r.birim, niteliklerOzeti(r.nitelikler), 0]), kapali };
}

/** Kategori sayımının seçilebilir kategori yolları ve her yoldaki arşivlenmemiş ürün sayısı (Sayım aç ekranı) */
export async function sayimKategorileri(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<{ yol: string; urun: number }[]> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const u = s.perakendeUrunler;
  const rows = await db
    .select({ yol: u.kategoriYolu, n: count() })
    .from(u)
    .where(and(eq(u.branchId, sube.id), isNull(u.arsivlendiAt), sql`${u.kategoriYolu} is not null`))
    .groupBy(u.kategoriYolu)
    .orderBy(asc(u.kategoriYolu));
  return rows.map((r) => ({ yol: r.yol!, urun: Number(r.n) }));
}

/** Açık sayımlar (sayılıyor, kasada, incelemede, onaylandı); `yer` verilirse o yerinki (null: Mağaza), yerde en çok bir tane */
export function acikSayimKosulu(subeId: string, yer?: number | null): SQL | undefined {
  const t = s.magazaStokBelgeleri;
  return and(eq(t.branchId, subeId), eq(t.tur, "sayim"), inArray(t.durum, [...ACIK_SAYIM_DURUMLARI]), yer === undefined ? undefined : yer === null ? isNull(t.depoId) : eq(t.depoId, yer));
}

/** Sayılan yerin açık sayımı: Sayım aç ikinci sayımı açmaz, ona katılır */
export async function acikSayim(kisi: StokKisisi, subeId: string, yer: number | null, db: DB = getDb()): Promise<number | null> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const [r] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(acikSayimKosulu(sube.id, yer)).limit(1);
  return r?.id ?? null;
}

/** Şubenin açık sayımları, yer başına en çok bir; Mağaza önde (Sayım aç ve Sayımlar: hangisine katılınacak) */
export async function acikSayimlar(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<YerinAcikSayimi[]> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaStokBelgeleri;
  const d = s.magazaDepolari;
  const rows = await db.select({ id: t.id, yer: t.depoId, yerAdi: d.ad, durum: t.durum, acilis: t.acilis, kapsam: t.kapsam, bolumlu: sql<boolean>`${t.sayimBolumleri} is not null` }).from(t).leftJoin(d, eq(d.id, t.depoId)).where(acikSayimKosulu(sube.id)).orderBy(sql`${t.depoId} is not null`, asc(d.ad), asc(t.id));
  return rows.map(({ kapsam, bolumlu, ...r }) => ({ ...r, durum: r.durum as AcikSayimDurumu, tur: bolumlu ? "bolum" : kapsam === "bolum" ? "kategori" : "tam" }));
}

/**
 * Belgenin geri alınmamış en az bir okutması var (bilinmeyen barkod da okutmadır): zil ve Bugün boş açılıp bırakılmış ya da
 * bütün okutmaları geri alınmış stok çıkışını "tamamlanmayı bekliyor" saymaz. `magaza_stok_belgeleri` üstündeki sorgunun
 * koşulu. Geri alma olayı kendi dizininden aranır (`magaza_stok_okutmalari_geri_alinan_idx`): belge kimliği de yazılsa planlayıcı
 * büyük belgede satır başına bütün belgeyi tarayabilirdi
 */
export function okutmasiVar(): SQL {
  const o = s.magazaStokOkutmalari;
  return sql`exists (select 1 from ${o} o where o.belge_id = ${s.magazaStokBelgeleri}.id and o.geri_alinan is null and not exists (select 1 from ${o} g where g.geri_alinan = o.id))`;
}

/**
 * Bugün'ün mağaza kartı (KP-56; src/lib/perakende/magaza-gunu.ts): şubenin süren sayımı ve taslak mal kabulleri (sayanın
 * işi), yetkiliye (`stok.onay`) onay bekleyen sayımı ve tamamlanmayı bekleyen stok çıkışları (yalnız geri alınmamış
 * okutması olanlar: `okutmasiVar`) ve kasanın son özetinde az kalan ürün sayısı. Yalnız kimlik ve sayı: beklenen,
 * fark, adet, kişi adı ve para yok. Sayanın yanıtında yetkilinin alanları null (sorgusu da yok). Kapı belge listesininki:
 * şubesiz kişi, "Tümü", kafe, stoğu kapalı mağaza ve başka şube reddedilir
 */
export async function magazaGunu(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<MagazaGunu> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const yetkili = beklenenGorur(kisi.role);
  const t = s.magazaStokBelgeleri;
  const [sayimlar, fisler, azKalan] = await Promise.all([
    db
      .select({ id: t.id, durum: t.durum, kapsam: t.kapsam, bolumlu: sql<boolean>`${t.sayimBolumleri} is not null`, acilis: t.acilis })
      .from(t)
      .where(and(eq(t.branchId, sube.id), eq(t.tur, "sayim"), inArray(t.durum, yetkili ? ["sayiliyor", "incelemede"] : ["sayiliyor"])))
      .orderBy(desc(t.id)),
    db
      .select({ tur: t.tur, n: sql<number>`count(*)::int`, son: sql<number>`max(${t.id})::int` })
      .from(t)
      .where(and(eq(t.branchId, sube.id), eq(t.durum, "taslak"), yetkili ? or(eq(t.tur, "mal_kabul"), and(eq(t.tur, "cikis"), okutmasiVar())) : eq(t.tur, "mal_kabul")))
      .groupBy(t.tur),
    // Okunamazsa kartın öbür satırları yine gelir
    yetkili
      ? magazaAzSayisi(db, sube.id).catch((e: unknown) => {
          console.error("Bugün: az kalan ürünler okunamadı", e);
          return null;
        })
      : null,
  ]);
  const fis = (tur: "mal_kabul" | "cikis") => {
    const r = fisler.find((x) => x.tur === tur);
    const sayi = Number(r?.n ?? 0);
    return { sayi, id: sayi === 1 ? Number(r!.son) : null };
  };
  // Yer başına bir açık sayım olur: birkaçı birlikte sürebilir, birinin onayı beklerken öbürü sayılabilir
  const surenler = sayimlar.filter((x) => x.durum === "sayiliyor");
  const onaylar = sayimlar.filter((x) => x.durum === "incelemede");
  const [sayim] = surenler;
  const [onay] = onaylar;
  return {
    sayim: sayim ? { id: sayim.id, bolum: sayim.kapsam === "bolum" && !sayim.bolumlu, ...(sayim.bolumlu ? { depoBolumu: true as const } : {}), acilis: sayim.acilis, ...(surenler.length > 1 ? { sayi: surenler.length } : {}) } : null,
    malKabul: fis("mal_kabul"),
    onay: yetkili && onay ? { id: onay.id, ...(onaylar.length > 1 ? { sayi: onaylar.length } : {}) } : null,
    cikis: yetkili ? fis("cikis") : null,
    ...(azKalan ? { azKalan } : {}),
  };
}

/**
 * Şubenin kör sayım kapsamları (KP-23, ürün ekranları): sayılıyor, kasada ya da incelemede olan sayımların kapsamı (tam;
 * bölümde kategori yolları, bitişte dondurulan ürünler ve sayıma okutulmuş ürünler, kapsam dışı olanlar da). Adet, beklenen
 * ve sayan yok: yalnız "bu ürünün stoğu gizlenir mi" kararına girer (src/lib/perakende/urun-ekrani.ts stokGizli). Kapısız:
 * çağıran ekranın kapısından (katalog.yonet ya da stok.say, kişinin şubesi) geçmiş olmalı
 */
export async function korSayimKapsamlari(subeId: string, db: Exec = getDb()): Promise<AcikSayimKapsami[]> {
  const t = s.magazaStokBelgeleri;
  const rows = await db
    // Bölüm sayımında deponun her ürünü bölümlerden birinde bulunabilir: tam sayım gibi gizlenir
    .select({ id: t.id, kapsam: sql<string | null>`case when ${t.sayimBolumleri} is null then ${t.kapsam} else 'tam' end`, kategoriler: t.kapsamKategoriler, urunler: t.kapsamUrunler })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), inArray(t.durum, [...KOR_SAYIM_DURUMLARI])));
  // Kategori sayımına okutulan ürünler (kapsam dışı okutma reddedilmez, satırı onaya girebilir): onların adedi de sayana gizli
  const bolumler = rows.filter((r) => r.kapsam === "bolum").map((r) => r.id);
  const okutulan = new Map<number, number[]>();
  if (bolumler.length) {
    const o = s.magazaStokOkutmalari;
    const ok = await db
      .selectDistinct({ belgeId: o.belgeId, urunId: o.urunId })
      .from(o)
      .where(and(inArray(o.belgeId, bolumler), isNotNull(o.urunId)));
    for (const x of ok) if (x.urunId != null) okutulan.set(x.belgeId, [...(okutulan.get(x.belgeId) ?? []), x.urunId]);
  }
  return rows.map((r) => ({
    kapsam: r.kapsam === "bolum" ? "bolum" : "tam",
    kategoriler: Array.isArray(r.kategoriler) ? r.kategoriler.filter((k): k is string => typeof k === "string") : [],
    urunler: Array.isArray(r.urunler) ? r.urunler.filter((k): k is number => typeof k === "number") : null,
    okutulanlar: okutulan.get(r.id) ?? [],
  }));
}

// ---------------------------------------------------------------- Kasanın bildirimleri (KP-46b'nin uçları yazar)

/** Kasaya dönük hata: KP-46b'nin uçları kodu HTTP yanıtına çevirir (sözleşme › Hata kodları) */
export class KasaBelgeHatasi extends Error {
  constructor(
    readonly kod: "perakende_degil" | "belge_yok" | "belge_degisti" | "baska_kasa" | "belge_kapali" | "invalid",
    readonly ek: Record<string, unknown> = {},
  ) {
    super(kod);
    this.name = "KasaBelgeHatasi";
  }
}

export const KASA = { id: null, name: "AsilPOS" } as const;

/** Kasanın bildirim türü: tekrar anahtarı belgenin `kasa_bildirimleri`'nde bu adla saklanır */
type KasaBildirimTuru = "sonuc" | "durum" | "uygulandi";

/**
 * Kasanın işleminde şube ve belge: belge yalnız imzanın şubesinde aranır (başka şubenin belgesi "yok"), satır kilitli. Şubenin
 * iş türü perakende değilse (kafe) belge tablosuna hiç gidilmez, `perakende_degil` (sözleşme › Yokken: kafe şubesinde panel stok
 * belgesi tablolarını okumaz); belgesi olan şubenin iş türü değişmediği için kafe şubesinde tekrar kaydı da olamaz. Sonra aynı
 * tekrar anahtarıyla gelen bildirim her öbür denetimden önce `tekrar` alır (sözleşme › Gövdenin ortak alanları); sonra `stok`
 * açık olmalı, belge bu şubenin ve başka kasa kimliğinin olmamalı
 */
async function kasaBelgesi(tx: Tx, subeId: string, belgeId: number, kasa: string, tur?: KasaBildirimTuru, anahtar?: string | null): Promise<Belge | { tekrar: true }> {
  const [sube] = await tx.select(SUBE_ALANLARI).from(s.branches).where(eq(s.branches.id, subeId)).for("share");
  if (!sube || isTuruOf(sube.businessType) !== "perakende") throw new KasaBelgeHatasi("perakende_degil");
  await bildirimSirasi(tx, subeId);
  const [b] = kimlikGecerli(belgeId)
    ? await tx
        .select()
        .from(s.magazaStokBelgeleri)
        .where(and(eq(s.magazaStokBelgeleri.id, belgeId), eq(s.magazaStokBelgeleri.branchId, subeId)))
        .for("update")
    : [];
  if (b && tur && anahtar && bildirimAnahtarlari(b.kasaBildirimleri?.[tur]).includes(anahtar)) return { tekrar: true };
  if (!hasFeature(sube, "stok")) throw new KasaBelgeHatasi("perakende_degil");
  if (!b) throw new KasaBelgeHatasi("belge_yok");
  if (b.kasaKimligi && b.kasaKimligi !== kasa) throw new KasaBelgeHatasi("baska_kasa");
  return b;
}

/** Tamamla penceresinin kasada olmayan ürünleri: yalnız bilgidir, okunamaması tamamlamayı durdurmaz */
async function kasadaYokBilgisi(db: DB, subeId: string, kalemler: readonly { urunId: number; adet: number }[]): Promise<KasadaYok | null> {
  try {
    return await tamamlarkenKasadaYoklar(db, subeId, kalemler.filter((x) => x.adet > 0).map((x) => x.urunId));
  } catch (e) {
    console.error("[stok belgesi] kasada olmayan ürünler okunamadı:", gunlukHatasi(e));
    return null;
  }
}

/** `durum`'un saklanan tekrar anahtarları (son gelenler); sonuç ve uygulandı türüne tek anahtar yeter */
const DURUM_ANAHTAR_EN_COK = 32;

/** Kaydın bütün tekrar anahtarları: son anahtar ve (durumda) öncekiler */
function bildirimAnahtarlari(k: KasaBildirimKaydi | undefined): string[] {
  if (!k) return [];
  return [...new Set([...(k.anahtarlar ?? []), k.anahtar])];
}

export type KasaBildirimKaydi = Belge["kasaBildirimleri"][string];

/**
 * Bildirimin tekrar kaydı (ilk yazılan geçer; aynı sürüm ve türe başka anahtarla gelen de `tekrar`). `durum`'da aynı belgeye
 * başka nedenle gelen yenisi öncekinin yerine geçer ama öncekinin anahtarı da saklanır (en çok 32): yanıtı yolda kaybolan eski
 * anahtarın yeniden denemesi `tekrar` alır, son nedeni geri çevirmez (sözleşme › tekrar her denetimden önce)
 */
function bildirimKaydi(b: Belge, tur: KasaBildirimTuru, g: { surum: number; anahtar?: string | null; neden?: string }): Belge["kasaBildirimleri"] {
  if (!g.anahtar) return b.kasaBildirimleri ?? {};
  const onceki = tur === "durum" ? bildirimAnahtarlari(b.kasaBildirimleri?.durum).filter((a) => a !== g.anahtar) : [];
  const anahtarlar = onceki.length ? { anahtarlar: [...onceki, g.anahtar].slice(-DURUM_ANAHTAR_EN_COK) } : {};
  return { ...(b.kasaBildirimleri ?? {}), [tur]: { surum: g.surum, anahtar: g.anahtar, ...(g.neden ? { neden: g.neden } : {}), ...anahtarlar } };
}

const tekrarMi = (x: Belge | { tekrar: true }): x is { tekrar: true } => "tekrar" in x;

const tamSayi = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

export interface KasaSonucu {
  belge: number;
  surum: number;
  kasa: string;
  /** Kaydın tekrar anahtarı (KP-46b'nin ucu verir): aynı anahtar her denetimden önce `tekrar` */
  anahtar?: string | null;
  egitim: boolean;
  /** `[perakendeId, beklenen, fark, hareketGordu]` */
  satirlar: [number, number, number, 0 | 1][];
  /** `[perakendeId, beklenen]`: kapsamda olup sayılmayanlar */
  sayilmayanlar: [number, number][];
  kasadaYok: number[];
  disarida: number;
}

/**
 * Kasanın sayım sonucu (sözleşme › Bildirimler `sonuc`): belge `kasada` ve sürümü aynıysa satırlara beklenen, fark ve hareket
 * yazılır, sayılmayanlar ve kasada olmayanlar işaretlenir, belge `incelemede` olur (sürüm değişmez). Aynı sürüme ikinci
 * sonuç `tekrar`. Belge bu arada değiştiyse `belge_degisti`
 */
export async function kasaSonucuYaz(subeId: string, g: KasaSonucu, db: DB = getDb()): Promise<{ tekrar: boolean }> {
  return db.transaction(async (tx) => {
    const b = await kasaBelgesi(tx, subeId, g.belge, g.kasa, "sonuc", g.anahtar);
    if (tekrarMi(b)) return b;
    if ((b.durum === "incelemede" && b.surum === g.surum) || b.kasaBildirimleri?.sonuc?.surum === g.surum) return { tekrar: true };
    const gc = gecis("kasa_sonucu", b.tur as BelgeTuru, b.durum as BelgeDurumu);
    if (!gc.ok || b.surum !== g.surum) throw new KasaBelgeHatasi("belge_degisti", { durum: b.durum, surum: b.surum });
    const sr = s.magazaStokBelgeSatirlari;
    if (bolumSayimiMi(b)) {
      if (g.satirlar.some((x) => !tamSayi(x[0]) || !tamSayi(x[1]) || !tamSayi(x[2]))) throw new KasaBelgeHatasi("invalid", { field: "satirlar" });
      // Kasanın farkı bütün deponundur, bölümlerinki değil: yalnız beklediği adet saklanır, fark onayda hesaplanır
      if (!(await bolumSonucunuYaz(tx, b, new Map(g.satirlar.map(([id, beklenen, , hareket]) => [id, { beklenen, hareket: hareket === 1 }])), new Set(g.kasadaYok.filter(tamSayi))))) {
        await sayimiKasayaDondur(tx, b, "kasada", bildirimKaydi(b, "sonuc", g), new Date());
        await gecmiseYaz(tx, KASA, subeId, "Bölüm sayımı yeniden kasaya gitti", `${belgeEtiketi(b)}, sürüm ${b.surum}: sayımdan sonra ${b.depoId === null ? "Mağaza'da" : "bu depoda"} bir belge uygulandı, fark yeniden hesaplanacak`);
        return { tekrar: false };
      }
    }
    // Tek yazım: satır satır gitse binlerce ürünlük yanıt `bildirimSirasi`nı saniyelerce tutardı. Yinelenen ürünün sonuncusu geçer
    const rakamlar = new Map((b.sayimBolumleri ? [] : g.satirlar).map((x) => [x[0], x]));
    if ([...rakamlar.values()].some((x) => !tamSayi(x[0]) || !tamSayi(x[1]) || !tamSayi(x[2]))) throw new KasaBelgeHatasi("invalid", { field: "satirlar" });
    if (rakamlar.size) {
      const sutun = (i: 0 | 1 | 2 | 3) => `{${Array.from(rakamlar.values(), (x) => (i === 3 ? x[3] === 1 : x[i])).join(",")}}`;
      await tx.execute(sql`
        update magaza_stok_belge_satirlari r set beklenen = v.beklenen, fark = v.fark, hareket_gordu = v.hareket
        from unnest(${sutun(0)}::int[], ${sutun(1)}::int[], ${sutun(2)}::int[], ${sutun(3)}::boolean[]) v(urun_id, beklenen, fark, hareket)
        where r.belge_id = ${b.id} and r.urun_id = v.urun_id`);
    }
    // Tek dizi parametresiyle (subeninUrunleri): kimlik başına bağ parametresi 65.534 sınırına takılıp 500 dönerdi
    const sayilmayanlar = b.sayimBolumleri ? [] : g.sayilmayanlar;
    const katalogda = await subeninUrunleri(tx, subeId, sayilmayanlar.map(([id]) => id));
    const yeni = sayilmayanlar
      .filter(([id, beklenen]) => katalogda.has(id) && tamSayi(beklenen))
      .map(([urunId, beklenen]) => ({ belgeId: b.id, urunId, sayilan: 0, sayilmadi: true, beklenen, fark: -beklenen, hareketGordu: false }));
    for (let i = 0; i < yeni.length; i += 1000) await tx.insert(sr).values(yeni.slice(i, i + 1000)).onConflictDoNothing();
    const yok = [...new Set(g.kasadaYok.filter(tamSayi))];
    if (yok.length) await tx.update(sr).set({ kasadaYok: true }).where(and(eq(sr.belgeId, b.id), sql`${sr.urunId} = any(${`{${yok.join(",")}}`}::int[])`));
    // Deneme kipinin yanıtında gerçek belgelerin hareketi yoktur
    const ayrilan = g.egitim ? 0 : await hareketliUrunleriAyir(tx, b);
    const an = await siradakiAn(tx, subeId);
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ durum: gc.hedef, egitim: g.egitim, disarida: tamSayi(g.disarida) ? g.disarida : 0, sonucAt: an, kasaKimligi: b.kasaKimligi ?? g.kasa, kasaDurumNeden: null, kasaDurumSayi: null, kasaDurumAt: null, kasaBildirimleri: bildirimKaydi(b, "sonuc", g), updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, KASA, subeId, "Kasa sayımın farkını gönderdi", `${belgeEtiketi(b)}, sürüm ${b.surum}: ${g.satirlar.length} satır, ${yeni.length} sayılmayan, ${yok.length} kasada yok${ayrilan ? `, sayılırken hareketi olan ${ayrilan} ürün kasaya gitmeyecek` : ""}${g.egitim ? "; deneme kipinde" : ""}`);
    // Önceki sayımların toplaması: toplayanın önizlemedeki onayı geçer. Geçmezse belge onay bekler, yanıt yine yazılıdır
    if (toplamaMi(b)) await toplamayiOnayla(tx, { ...b, durum: gc.hedef, egitim: g.egitim, sonucAt: an });
    return { tekrar: false };
  });
}

/**
 * Kasanın farkı geçersiz kalan, uygulanmamış sayımı yeni sürümle kasaya döndürür: sayılmayan satırlar, beklenen, fark, sonuç ve
 * onay silinir; kasa farkı yeniden hesaplar, yetkili yeniden onaylar. İşlem geçmişini çağıran yazar. Dönen: yeni sürüm
 */
export async function sayimiKasayaDondur(tx: Tx, b: Belge, hedef: BelgeDurumu, kasaBildirimleri: Belge["kasaBildirimleri"], an: Date): Promise<number> {
  const sr = s.magazaStokBelgeSatirlari;
  if (bolumSayimiMi(b)) await satirlariKur(tx, b);
  else {
    await tx.delete(sr).where(and(eq(sr.belgeId, b.id), eq(sr.sayilmadi, true)));
    // Düz sayımın belge yanıtları kasanın eski yanıtınındır; toplamanın hesabı kalır
    await tx.update(sr).set({ beklenen: null, fark: null, hareketGordu: null, kasadaYok: false, ...(b.sayimBolumleri ? {} : { bolumHesabi: null }) }).where(eq(sr.belgeId, b.id));
  }
  const ys = await yeniSurumle(tx, b.branchId);
  await tx
    .update(s.magazaStokBelgeleri)
    .set({ durum: hedef, ...ys, sayilmayanlar: null, onaylayanId: null, onaylayanAdi: null, onaylandiAt: null, ...KASA_SONUCU_YOK, kasaBildirimleri, updatedAt: an })
    .where(eq(s.magazaStokBelgeleri.id, b.id));
  return ys.surum;
}

/**
 * Kasanın "bekliyor" bildirimi (sözleşme › `durum`): `yeniden_hesap` ve `egitim_degisti` onaylı sayımı yeni sürümle `kasada`'ya
 * döndürür (kasanın farkı ve onay silinir, yetkili yeniden onaylar); öbür nedenler belgenin durumunu ve sürümünü değiştirmez,
 * son bildirim olarak yazılır. Yalnız kasaya giden belgeye (`kasada`, `onaylandi`) yazılır; öbür durumda `belge_degisti`.
 * Tekrar ölçüsü belge, sürüm, neden ve sayı: başka neden öncekinin yerine geçer, aynı nedenin yeni sayısı (ürünlerin bir kısmı
 * indi) sayıyı ve anını yeniler, işlem geçmişine yazılmaz; `yeniden_hesap` ve `egitim_degisti`'de sayıya bakılmaz. Sürüm değişince bildirim silinir (`yeniSurumle`). Belgeyi kasaya bağlamaz: kasa
 * kimliğini liste yazar (KP-46b)
 */
export async function kasaDurumuYaz(
  subeId: string,
  g: { belge: number; surum: number; kasa: string; neden: KasaDurumNedeni; sayi?: number | null; anahtar?: string | null },
  db: DB = getDb(),
): Promise<{ tekrar: boolean }> {
  if (!(KASA_DURUM_NEDENLERI as readonly string[]).includes(g.neden)) throw new KasaBelgeHatasi("invalid", { field: "neden" });
  return db.transaction(async (tx) => {
    const b = await kasaBelgesi(tx, subeId, g.belge, g.kasa, "durum", g.anahtar);
    if (tekrarMi(b)) return b;
    const onceki = b.kasaBildirimleri?.durum;
    const yeniden = (YENIDEN_HESAP_NEDENLERI as readonly string[]).includes(g.neden);
    const sayi = tamSayi(g.sayi) ? g.sayi : null;
    const yeniSayi = !yeniden && b.kasaDurumNeden === g.neden && b.kasaDurumSayi !== sayi && b.surum === g.surum && kasayaGider(b.durum as BelgeDurumu);
    if (onceki && onceki.surum === g.surum && onceki.neden === g.neden && !yeniSayi) return { tekrar: true };
    if (b.surum !== g.surum || !kasayaGider(b.durum as BelgeDurumu)) throw new KasaBelgeHatasi("belge_degisti", { durum: b.durum, surum: b.surum });
    const an = new Date();
    if (yeniden && b.tur === "sayim") {
      const gc = gecis("kasa_yeniden", b.tur as BelgeTuru, b.durum as BelgeDurumu);
      if (!gc.ok) throw new KasaBelgeHatasi("belge_degisti", { durum: b.durum, surum: b.surum });
      if (bolumSayimiMi(b) && g.neden === "yeniden_hesap" && b.durum === "onaylandi") await reddiKaydet(tx, b);
      await sayimiKasayaDondur(tx, b, gc.hedef, bildirimKaydi(b, "durum", g), an);
      await gecmiseYaz(tx, KASA, subeId, "Kasa onaylı sayımı yeniden hesaplatıyor", `${belgeEtiketi(b)}, sürüm ${b.surum}: ${g.neden}${g.sayi != null ? ` (${g.sayi})` : ""}; yetkili yeniden onaylayacak`);
      return { tekrar: false };
    }
    if (b.kasaDurumNeden === g.neden && !yeniSayi) return { tekrar: true };
    await tx
      .update(s.magazaStokBelgeleri)
      .set({ kasaDurumNeden: g.neden, kasaDurumSayi: sayi, kasaDurumAt: an, kasaBildirimleri: bildirimKaydi(b, "durum", g), updatedAt: an })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    if (!yeniSayi) await gecmiseYaz(tx, KASA, subeId, "Kasa stok belgesini bekletiyor", `${belgeEtiketi(b)}, sürüm ${b.surum}: ${g.neden}${g.sayi != null ? ` (${g.sayi})` : ""}`);
    return { tekrar: false };
  });
}

/**
 * Kasanın "uygulandı" bildirimi (sözleşme › `uygulandi`): her zaman yazılır (kasanın defteri değişmiştir), belge `uygulandi`
 * olur; bu arada geri çekilmişse de ve işlem geçmişine "geri çekme geç kaldı" düşer. Uygulanmayan satırlar (`urun_yok`,
 * `hizmet`, `ortak_kod`) işaretlenir. Bakiyeler ve (seviye 3) depo bakiyeleri aynı kipin stok özetine işlenir. Yalnız başka kasa kimliği ve
 * başka şube reddedilir. Uygulanan sayımın raf notları ürünün son bilinen yeridir: işlemden sonra menü işareti oynar (raf-yeri.ts;
 * bildirim onu beklemez, hatası belgeye ulaşmaz)
 */
export async function kasaUygulandiYaz(
  subeId: string,
  g: {
    belge: number;
    surum: number;
    kasa: string;
    egitim: boolean;
    an: Date;
    uygulanan: [number, number][];
    uygulanmayan: [number, string][];
    /** Etkilenen ürünlerin yeni bakiyesi: aynı kipin stok özetine işlenir (boşsa özet değişmez) */
    bakiyeler?: [number, number][];
    /** Seviye 3: belgenin dokunduğu (depo, ürün) çiftlerinin yeni bakiyesi, sıfır dahil: özetin depo dağılımına (boşsa değişmez) */
    depoBakiyeleri?: [number, number, number][];
    anahtar?: string | null;
  },
  db: DB = getDb(),
): Promise<{ tekrar: boolean }> {
  const uygulananSayim: number[] = [];
  const sonuc = await db.transaction(async (tx) => {
    const b = await kasaBelgesi(tx, subeId, g.belge, g.kasa, "uygulandi", g.anahtar);
    if (tekrarMi(b)) return b;
    if (b.durum === "uygulandi") return { tekrar: true };
    const gc = gecis("kasa_uyguladi", b.tur as BelgeTuru, b.durum as BelgeDurumu);
    if (!gc.ok || (b.durum === "onaylandi" && b.surum !== g.surum)) throw new KasaBelgeHatasi("belge_degisti", { durum: b.durum, surum: b.surum });
    const sr = s.magazaStokBelgeSatirlari;
    for (const [urunId, neden] of g.uygulanmayan) {
      if (!tamSayi(urunId) || !(UYGULANMAMA_NEDENLERI as readonly string[]).includes(neden)) continue;
      await tx.update(sr).set({ uygulanmadi: neden }).where(and(eq(sr.belgeId, b.id), eq(sr.urunId, urunId)));
    }
    // Panelin saatinden ileri an (bozuk saatli kasa) şimdiye çekilir: uygulama her zaman yazılır, reddedilmez
    const simdi = new Date();
    const an = g.an instanceof Date && !Number.isNaN(g.an.getTime()) && g.an.getTime() <= simdi.getTime() ? g.an : simdi;
    await tx
      .update(s.magazaStokBelgeleri)
      // Silinen sayım meğer uygulanmış: stok değişti, listeye geri gelir
      .set({ ...(b.silindiAt ? SILINMEDI : {}), durum: gc.hedef, egitim: g.egitim, uygulandiAt: an, kasaKimligi: b.kasaKimligi ?? g.kasa, kasaDurumNeden: null, kasaDurumSayi: null, kasaDurumAt: null, kasaBildirimleri: bildirimKaydi(b, "uygulandi", g), updatedAt: await siradakiAn(tx, subeId) })
      .where(eq(s.magazaStokBelgeleri.id, b.id));
    // Deneme stoğu bölümlere ayrılmaz. Bölümlerin yazımındaki hata belgeyi ve toplamı durdurmaz (kendi kayıt noktasında)
    if (!g.egitim) await bolumlereAyir(tx, KASA, b, g);
    if (g.bakiyeler?.length) await ozeteBakiyeIsle(tx, subeId, g.egitim, g.bakiyeler, g.an);
    if (g.depoBakiyeleri?.length) await ozeteDepoBakiyeIsle(tx, subeId, g.egitim, g.depoBakiyeleri, g.an);
    await gecmiseYaz(tx, KASA, subeId, g.egitim ? "Kasa stok belgesini eğitimde uyguladı" : "Kasa stok belgesini uyguladı", `${belgeEtiketi(b)}, sürüm ${g.surum}: ${g.uygulanan.length} satır uygulandı, ${g.uygulanmayan.length} uygulanmadı`);
    if (b.durum === "geri_cekildi") await gecmiseYaz(tx, KASA, subeId, "Geri çekme geç kaldı", `${belgeEtiketi(b)}: kasa geri çekmeden önce uygulamıştı; ${toplamaMi(b) && !g.egitim ? await gecUygulananiIsaretle(tx, b) : `düzeltme ${b.tur === "transfer" ? "ters yönde depo transferiyle" : "yeni sayımla ya da stok çıkışıyla"} yapılır`}`);
    if (b.silindiAt) await gecmiseYaz(tx, KASA, subeId, "Silinen sayım geri geldi", `${belgeEtiketi(b)}: kasa onu geri çekilmeden önce uygulamış, stok değişti`);
    // Bölüm sayımının yeri okutmalarından değil, bölümlerin son halinden yazılır (`bolumSayimininYerleri`)
    if (b.tur === "sayim" && !b.sayimBolumleri) uygulananSayim.push(b.id);
    return { tekrar: false };
  });
  rafIsaretiniOynat(db, subeId, uygulananSayim);
  return sonuc;
}

/**
 * Verilen perakende kimliklerinden şubenin kataloğunda olanlar: kasanın özetine ve uygulandının bakiyelerine yalnız şubenin
 * ürünleri girer (başka şubenin ya da var olmayan ürün kimliği atılır; Stok ekranı ürünü kimlikle birleştirir). Kimlikler tek
 * dizi parametresiyle gider (100.000 bakiyede de parametre sınırına takılmaz)
 */
export async function subeninUrunleri(tx: Exec, subeId: string, ids: readonly number[]): Promise<Set<number>> {
  const gecerli = [...new Set(ids.filter(kimlikGecerli))];
  if (!gecerli.length) return new Set();
  const u = s.perakendeUrunler;
  const rows = await tx
    .select({ id: u.id })
    .from(u)
    .where(and(eq(u.branchId, subeId), sql`${u.id} = any(${`{${gecerli.join(",")}}`}::int[])`));
  return new Set(rows.map((r) => r.id));
}

/**
 * Özetteki bakiyelerin anları (src/lib/perakende/stok-ani.ts). Okuması ve yazımı kendi kayıt noktasında: burada çıkan hata
 * bildirimi durdurmaz, bakiye anına bakılmadan eskisi gibi yazılır. Özet satırı kilitli olmalı
 */
export async function ozetAnlariniOku(tx: Tx, subeId: string, egitim: boolean, ozet: string): Promise<OzetAnlari> {
  try {
    return await tx.transaction(async (sp) => {
      const [r] = await sp.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, kasaStokAnlarKey(subeId)));
      return ozetAnlariOku((r?.value as Record<string, unknown> | null | undefined)?.[egitim ? "deneme" : "gercek"], ozet);
    });
  } catch (e) {
    console.error("[stok belgesi] bakiyelerin anları okunamadı:", gunlukHatasi(e));
    return ozetAnlariOku(null, ozet);
  }
}

export async function ozetAnlariniYaz(tx: Tx, subeId: string, egitim: boolean, anlar: OzetAnlari): Promise<void> {
  try {
    await tx.transaction(async (sp) => {
      await sp.execute(sql`
        insert into integration_state (key, value) values (${kasaStokAnlarKey(subeId)}, ${JSON.stringify({ [egitim ? "deneme" : "gercek"]: anlar })}::jsonb)
        on conflict (key) do update set updated_at = now(),
          value = (case when jsonb_typeof(integration_state.value) = 'object' then integration_state.value else '{}'::jsonb end) || excluded.value`);
    });
  } catch (e) {
    console.error("[stok belgesi] bakiyelerin anları yazılamadı:", gunlukHatasi(e));
  }
}

/**
 * Kasanın "uygulandı" bildirimindeki bakiyeler aynı kipin stok özetine işlenir (sözleşme › `uygulandi` `bakiyeler`): özet yoksa
 * ya da deneme özeti silinmişse dokunulmaz (bir sonraki özet getirir); özetin anı değişmez. Ürünün saklanan bakiyesinden eski
 * andaki bakiye yok sayılır (geç gelen bildirim). Kilit sırası şube → belge → özet
 */
async function ozeteBakiyeIsle(tx: Tx, subeId: string, egitim: boolean, bakiyeler: [number, number][], bildirimAni: Date): Promise<void> {
  const o = s.magazaStokOzetleri;
  const [oz] = await tx.select({ bakiyeler: o.bakiyeler, an: o.an, anahtar: o.anahtar }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, egitim))).for("update");
  if (!oz?.bakiyeler) return;
  const subeninki = await subeninUrunleri(tx, subeId, bakiyeler.map(([id]) => id));
  const simdi = Date.now();
  const an = kiyasAni(bildirimAni, simdi);
  const anlar = await ozetAnlariniOku(tx, subeId, egitim, oz.anahtar);
  const m = new Map(oz.bakiyeler.map(([id, q]) => [id, q] as const));
  const yazilan = new Set<number>();
  for (const [id, q] of bakiyeler) {
    if (!tamSayi(id) || !Number.isFinite(q) || !subeninki.has(id) || bakiyeEski(an, anlar.urun[id] ?? ozetinAni(oz.an, anlar), simdi)) continue;
    m.set(id, q);
    yazilan.add(id);
  }
  if (!yazilan.size) return;
  await tx
    .update(o)
    .set({ bakiyeler: [...m].sort((a, b) => a[0] - b[0]), updatedAt: new Date() })
    .where(and(eq(o.branchId, subeId), eq(o.egitim, egitim)));
  if (an === null) return;
  for (const id of yazilan) anlar.urun[id] = Math.min(an, simdi);
  await ozetAnlariniYaz(tx, subeId, egitim, anlar);
}

/** Verilen depo kimliklerinden şubenin olanlar (arşivdekiler dahil): kasanın depo bakiyelerine yalnız şubenin depoları girer */
async function subeninDepolari(tx: Exec, subeId: string, ids: readonly number[]): Promise<Set<number>> {
  const gecerli = [...new Set(ids.filter(kimlikGecerli))];
  if (!gecerli.length) return new Set();
  const d = s.magazaDepolari;
  const rows = await tx
    .select({ id: d.id })
    .from(d)
    .where(and(eq(d.branchId, subeId), sql`${d.id} = any(${`{${gecerli.join(",")}}`}::int[])`));
  return new Set(rows.map((r) => r.id));
}

/**
 * Kasanın depo bakiyelerinden (`[depoId, perakendeId, miktar]`, seviye 3) şubenin deposuna ve şubenin ürününe düşenler, depo
 * sonra ürün sırasıyla; aynı çift birden çok gelirse sonuncusu (özetin `bakiyeler`'inin kuralı). Başka şubenin ya da var
 * olmayan depo ve ürün, bozuk üçlü sessizce atılır (sözleşme › `ozet`)
 */
export async function subeninDepoBakiyeleri(tx: Exec, subeId: string, liste: readonly (readonly [number, number, number])[]): Promise<[number, number, number][]> {
  const gecerli = liste.filter(([d, u, q]) => kimlikGecerli(d) && kimlikGecerli(u) && typeof q === "number" && Number.isFinite(q));
  if (!gecerli.length) return [];
  const depolar = await subeninDepolari(tx, subeId, gecerli.map(([d]) => d));
  const urunler = await subeninUrunleri(tx, subeId, gecerli.map(([, u]) => u));
  const m = new Map<string, [number, number, number]>();
  for (const [d, u, q] of gecerli) if (depolar.has(d) && urunler.has(u)) m.set(`${d}:${u}`, [d, u, q]);
  return [...m.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * Kasanın "uygulandı" bildirimindeki depo bakiyeleri aynı kipin özetinin depo dağılımına işlenir (sözleşme › `uygulandi`
 * `depoBakiyeleri`): dağılım bilinmiyorsa (NULL; özet yok, seviye 2 özeti ya da deneme özeti silinmiş) dokunulmaz, bir sonraki
 * özet getirir; değilse çift miktarı 0 ise silinir, değilse yazılır. Çiftin saklanan bakiyesinden eski andaki bakiye yok sayılır;
 * silinen çiftin de anı durur (eski bildirim onu geri getirmez). Özetin anı değişmez. Kilit sırası şube → belge → özet
 */
async function ozeteDepoBakiyeIsle(tx: Tx, subeId: string, egitim: boolean, depoBakiyeleri: [number, number, number][], bildirimAni: Date): Promise<void> {
  const o = s.magazaStokOzetleri;
  const [oz] = await tx.select({ depoBakiyeleri: o.depoBakiyeleri, an: o.an, anahtar: o.anahtar }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, egitim))).for("update");
  const eski = depoBakiyeleriOku(oz?.depoBakiyeleri);
  if (!oz || !eski) return;
  const simdi = Date.now();
  const an = kiyasAni(bildirimAni, simdi);
  const anlar = await ozetAnlariniOku(tx, subeId, egitim, oz.anahtar);
  const m = new Map<string, (typeof eski)[number]>(eski.map((x) => [`${x[0]}:${x[1]}`, x]));
  const yazilan: string[] = [];
  for (const [d, u, q] of await subeninDepoBakiyeleri(tx, subeId, depoBakiyeleri)) {
    const k = `${d}:${u}`;
    if (bakiyeEski(an, anlar.depo[k] ?? ozetinAni(oz.an, anlar), simdi)) continue;
    if (q === 0) m.delete(k);
    else m.set(k, [d, u, q]);
    yazilan.push(k);
  }
  if (!yazilan.length) return;
  await tx
    .update(o)
    .set({ depoBakiyeleri: [...m.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]), updatedAt: new Date() })
    .where(and(eq(o.branchId, subeId), eq(o.egitim, egitim)));
  if (an === null) return;
  for (const k of yazilan) anlar.depo[k] = Math.min(an, simdi);
  await ozetAnlariniYaz(tx, subeId, egitim, anlar);
}

export interface KasaOkutmaSonucu {
  yazilan: number;
  yinelenen: number;
  /** Olay başına yazılmayanlar (sözleşmenin yanıtında yok; uç günlüğe sayısını yazar) */
  reddedilen: number;
  simdi: string;
}

/**
 * Kasanın okutma olayları (KP-55; sözleşme › Bildirimler `olaylar`): belge imzanın şubesinde aranır (başka şubenin belgesi
 * `belge_yok`), şube perakende ve stok açık olmalı, belgeyi başka kasa kimliği çektiyse `baska_kasa`. Olaylar telefonunkiyle
 * aynı kuralla yazılır (`olaylariYaz`: tekrarsız, geç gelen, kesirli birim, geri alma); cihaz `kasa:<kimlik>`, kişi hesabı
 * bağlanmaz, görünen adı olayın `kisi`'sidir. Onaydan sonra `belge_kapali`
 */
export async function kasaOkutmalariYaz(
  subeId: string,
  g: { belge: number; kasa: string; gonderim: OkutmaGonderimiGirdisi; kisiler: Map<string, string> },
  db: DB = getDb(),
): Promise<KasaOkutmaSonucu> {
  const sube = await subeOku(db, subeId);
  if (!sube || isTuruOf(sube.businessType) !== "perakende" || !hasFeature(sube, "stok") || !sube.active) throw new KasaBelgeHatasi("perakende_degil");
  if (!kimlikGecerli(g.belge)) throw new KasaBelgeHatasi("belge_yok");
  const [b] = await db
    .select({ id: s.magazaStokBelgeleri.id, kasaKimligi: s.magazaStokBelgeleri.kasaKimligi })
    .from(s.magazaStokBelgeleri)
    .where(and(eq(s.magazaStokBelgeleri.id, g.belge), eq(s.magazaStokBelgeleri.branchId, subeId)));
  if (!b) throw new KasaBelgeHatasi("belge_yok");
  if (b.kasaKimligi && b.kasaKimligi !== g.kasa) throw new KasaBelgeHatasi("baska_kasa");
  const p = okutmaGonderimiSemasi.safeParse(g.gonderim);
  if (!p.success) throw new KasaBelgeHatasi("invalid", { field: "olaylar" });
  try {
    const r = await olaylariYaz(db, b.id, subeId, p.data, { cihaz: p.data.cihaz, cihazAdi: p.data.cihazAdi }, { kisiId: null, kisiAdi: KASA_KISI_ADI }, false, g.kisiler);
    return { yazilan: r.yazilan, yinelenen: r.yinelenen, reddedilen: r.reddedilen.length, simdi: r.simdi };
  } catch (e) {
    if (e instanceof UserError && e.message === BELGE_KAPALI) throw new KasaBelgeHatasi("belge_kapali");
    if (e instanceof UserError && [STOK_PERAKENDE_DEGIL, STOK_KAPALI, STOK_SUBE_KAPALI].includes(e.message)) throw new KasaBelgeHatasi("perakende_degil");
    if (e instanceof UserError && e.message === BELGE_YOK) throw new KasaBelgeHatasi("belge_yok");
    throw e;
  }
}

/**
 * "Kasayı serbest bırak" (src/server/asilpos/acilis.ts releaseTill; sözleşme › Kasa kimliği): uygulanmamış belgelerin kasa
 * sahipliği bırakılır, yeni kasa onları listede görür. Yalnız perakende şubede belge tablosuna gidilir (kafe şubesinde şubenin
 * satırından karar verilir, sorgu yok). Bırakılan belge sayısını döner
 */
export async function kasaSahipliginiBirak(tx: Tx, subeId: string): Promise<number> {
  const [sube] = await tx.select({ businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, subeId));
  if (!sube || isTuruOf(sube.businessType) !== "perakende") return 0;
  // Belgeleri birden kilitler: süren geri çekme ya da onay da iki belge tutar, ters sırada kilitlenmesin
  await bildirimSirasi(tx, subeId);
  const t = s.magazaStokBelgeleri;
  const kasadaki = and(eq(t.branchId, subeId), sql`${t.kasaKimligi} is not null`, sql`${t.durum} not in ('uygulandi', 'iptal', 'geri_cekildi')`);
  // Bildirim sırasını almayanlar (kasanın belge listesi, ürün kaydı) belgeleri numara sırasıyla kilitler; `update`in sırası belirsizdir
  await tx.select({ id: t.id }).from(t).where(kasadaki).orderBy(t.id).for("update");
  const rows = await tx.update(t).set({ kasaKimligi: null, updatedAt: new Date() }).where(kasadaki).returning({ id: t.id });
  if (rows.length) await gecmiseYaz(tx, KASA, subeId, "Stok belgelerinin kasası bırakıldı", `${rows.length} belge yeni kasaya açıldı (kasa serbest bırakıldı)`);
  return rows.length;
}

// ---------------------------------------------------------------- Kasanın stok desteği (sözleşme › Sürüm uyumu)

/**
 * Perakende şubenin kasasının stok belgesi desteği: son bağlantı sorusundaki `stok` (integration_state ›
 * `pos_kasa_stok:<şube>` = `{ seviye, at }`; bağlantı ucu yalnız perakende ve stoğu açık şubede yazar). Belge yine açılır,
 * biter ve onaylanır; uyarı ekrana gider (KP-48b). `seviye` kasanın son bildirdiği sözleşme seviyesi (yoksa ya da okunamazsa
 * null; `numune` nedeni buna bakar). Okunamazsa "bilinmiyor"
 */
export async function kasaStokDestegi(subeId: string, db: Pick<DB, "execute"> = getDb()): Promise<{ durum: KasaStokDurumu; uyari: string | null; seviye: number | null }> {
  let durum: KasaStokDurumu = "bilinmiyor";
  let seviye: number | null = null;
  try {
    const rows = (await db.execute(sql`select value from integration_state where key = ${kasaStokKey(subeId)}`)) as unknown as { value: unknown }[];
    const v = rows[0]?.value as { seviye?: unknown } | null | undefined;
    seviye = v && typeof v.seviye === "number" ? v.seviye : null;
    durum = kasaStokDurumu(v ? { seviye } : null);
  } catch (e) {
    console.error("[stok belgesi] kasanın stok desteği okunamadı:", gunlukHatasi(e));
  }
  return { durum, uyari: kasaStokUyarisi(durum), seviye };
}

// ---------------------------------------------------------------- Şube kilidi

/**
 * Şubede stok belgesi var mı (iptal ve geri çekilmiş dahil): şube profili kilidi (src/server/actions/branches.ts) buna bakar.
 * Kapısız: yalnız sunucu içi okuma, hiçbir belge bilgisi döndürmez
 */
export async function stokBelgesiVar(branchId: string, db: Exec = getDb()): Promise<boolean> {
  const [r] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, branchId)).limit(1);
  return !!r;
}

// ---------------------------------------------------------------- Yabancı şubenin aylık muhasebe dosyası

/**
 * Ayın stok çıkışları (KP-50, PN11; src/server/muhasebe/yabanci-aylik.ts): tür `cikis`, tamamlanmış (`onaylandi`, kasaya
 * gidiyor) ya da kasada uygulanmış (`uygulandi`) ve kasanın deneme kipinde OLMAYAN belgeler; tarih tamamlanma anının panel
 * günü (Türkiye saati, panelin her günü gibi). Taslak, iptal ve geri çekilen belge yok. Satır başına ürün ve adet (tutar
 * yok: değer kasanın defterinde). Kapısız: çağıran tek perakende şubesi için çağırır ve kendi kapısından (muhasebe.oku,
 * kişinin görebildiği tek şube) geçmiş olmalı; kafe şubesinde çağrılmaz (sorgu yok)
 */
export async function ayinStokCikislari(subeId: string, month: string, db: Exec = getDb()): Promise<YabanciStokCikisi[]> {
  const b = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  // Panel günü Türkiye saatiyle: ayın sınırının iki yanına bir gün pay bırakılır, gün sonra süzülür
  const [y, mo] = month.split("-").map(Number);
  const pencereBas = new Date(Date.UTC(y, mo - 1, 1) - 86_400_000);
  const pencereSon = new Date(Date.UTC(y, mo, 1) + 86_400_000);
  const rows = await db
    .select({ id: b.id, neden: b.neden, durum: b.durum, egitim: b.egitim, an: b.onaylandiAt, urun: u.ad, sku: u.sku, barkod: u.barkod, adet: sr.sayilan })
    .from(b)
    .innerJoin(sr, eq(sr.belgeId, b.id))
    .innerJoin(u, eq(u.id, sr.urunId))
    .where(and(eq(b.branchId, subeId), eq(b.tur, "cikis"), inArray(b.durum, ["onaylandi", "uygulandi"]), gte(b.onaylandiAt, pencereBas), lt(b.onaylandiAt, pencereSon)))
    .orderBy(asc(b.onaylandiAt), asc(b.id), asc(u.ad), asc(u.id));
  return rows
    .filter((r) => r.egitim !== true && r.an && r.adet > 0 && todayTR(r.an).slice(0, 7) === month)
    .map((r) => ({ date: todayTR(r.an!), belge: r.id, neden: r.neden, urun: r.urun, sku: r.sku, barkod: r.barkod, adet: r.adet, uygulandi: r.durum === "uygulandi" }));
}
