/**
 * Mağaza stok belgesinin kasa uçlarının saf kuralları (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, kasadaki eşi AsilPOS
 * deposunun docs/03-ENTEGRASYON.md §4l): sözleşme seviyesi, sınırlar, bağlantı sorusundaki `stok`'un çözümü, kasa kimliği ve
 * tekrar anahtarı, bildirim gövdelerinin şemaları ve ilk sorunlu alanı, belge listesinin sayfa imleci, kasanın stok desteğinin
 * metni.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Veri katmanı src/server/perakende/stok-kasa.ts ve uçların denetimi
 * src/server/asilpos/stok-belgesi.ts bu kurallarla çalışır; tests/stok-kasa.test.ts sınar.
 */

import { z } from "zod";

import { describeError, redactText } from "../error-log";

import { magazaHata } from "./hata-metin";
import { anMakul, anSaklanabilir, BELGE_SATIR_EN_COK, KASA_DURUM_NEDENLERI, KISI_ADI_EN_COK, OLAY_TOPLU_EN_COK, okutmaGonderimiSemasi, UYGULANMAMA_NEDENLERI, type OkutmaGonderimiGirdisi } from "./stok-belgesi";

// ---------------------------------------------------------------- Seviye ve sınırlar (sözleşme › Sınırlar, Sürüm uyumu)

/**
 * Panelin bildiği en yüksek sözleşme seviyesi (bağlantı yanıtındaki `stok.v`). 2: çıkış nedeni `numune` (S-14); 3: iç depolar
 * ve depo transferi (liste yanıtında `depolar`, belgede `depo` ve `hedefDepo`, `uygulandi` ve `ozet` gövdesinde
 * `depoBakiyeleri`, bekleme nedeni `depo_yok`); 4: denemenin devri (`uygulananlar` ve `gecis`; belge listesinin ve öbür
 * bildirimlerin biçimi seviye 3'le aynı); 5: uygulanmama nedeni `ortak_kod` (`uygulandi`; başka fark yok). Geri almak için
 * burada bir düşüğü yazılır: kasa o seviyeye döner, uçlar kuyrukta eski seviyeyle bekleyen bildirimleri kabul etmeye devam eder
 * (`seviyeGecerli`)
 */
export const STOK_SOZLESME_SEVIYESI = 5;

/**
 * Uygulanmama nedeni `ortak_kod`'un seviyesi (sözleşme › Sürüm uyumu): kasa onu yalnız konuşulan seviye buna yetince yazar,
 * altında bugünkü gibi `urun_yok` der. Uçların kabul ettiği en yüksek seviye de budur
 */
export const ORTAK_KOD_SEVIYESI = 5;

/**
 * Denemenin devri (sözleşme › Denemenin devri): `uygulananlar` ve `gecis` uçları yalnız bu seviyeyle konuşulur
 */
export const DEVIR_SEVIYESI = 4;

/**
 * Kasa denemeyi şimdi bitirse belgeleri devredebilir mi: kasanın bildirdiği ve panelin duyurduğu seviyenin küçüğü devri biliyorsa.
 * Yalnız denemesi süren kasanın uyarısı buna bakar (`kalir`, `bekle`). Seviye bilinmiyorsa (null) hayır
 */
export function devirSeviyesinde(seviye: number | null | undefined, panel: number = STOK_SOZLESME_SEVIYESI): boolean {
  return typeof seviye === "number" && Math.min(seviye, panel) >= DEVIR_SEVIYESI;
}

/**
 * Kasanın sürümü denemede uyguladığı belgeleri korur mu, kasanın kendi bildirdiği seviyeyle: panelin duyurusu sonradan 3'e inse de
 * bu kasa belgeleri atarak bitirdiği denemeyi `deneme_bitti` özetiyle bildirir. Seviye bilinmiyorsa (null) hayır
 */
export function kasaDevirli(seviye: number | null | undefined): boolean {
  return typeof seviye === "number" && seviye >= DEVIR_SEVIYESI;
}

/** Çıkış nedeni `numune`'un sözleşme seviyesi (sözleşme › Sürüm uyumu) */
export const NUMUNE_SEVIYESI = 2;

/**
 * `numune` nedenli çıkış bu seviyedeki kasaya sunulur ve gönderilir: açma formu ve `belgeAc` kasanın son bildirdiği seviyeye,
 * belge listesi konuşulan seviyeye (`v`) bakar. Seviye bilinmiyorsa (null) hayır
 */
export function numuneSeviyede(seviye: number | null | undefined): boolean {
  return typeof seviye === "number" && seviye >= NUMUNE_SEVIYESI;
}

/** `belgeAc`'ın reddi: kasanın sürümü `numune`'u bilmiyor (formda `numune_kasa`, src/lib/perakende/mal-kabul.ts) */
export const NUMUNE_KASA_ESKI = magazaHata.tr.kasa.numuneEski;

/** İç depoların ve depo transferinin sözleşme seviyesi (sözleşme › Sürüm uyumu, seviye 3) */
export const DEPO_SEVIYESI = 3;

/**
 * Yer seçimi (depo) ve depo transferi bu seviyedeki kasaya sunulur ve kabul edilir: açılış kapısı kasanın SON bağlantı
 * sorusundaki seviyeye, belge listesi konuşulan seviyeye (`v`) bakar. Seviye bilinmiyorsa (null) ya da 0 ise hayır
 */
export function depoSeviyede(seviye: number | null | undefined): boolean {
  return typeof seviye === "number" && seviye >= DEPO_SEVIYESI;
}

/** `belgeAc`'ın ve depo seçimlerinin reddi: kasanın sürümü depoları bilmiyor */
export const DEPO_KASA_ESKI = magazaHata.tr.depo.kasaEski;

/** Liste yanıtının üst sınırı (sıkıştırmasız): aşan belge sonraki sayfaya kalır (`devam`) */
export const LISTE_EN_COK_BAYT = 1024 * 1024;
/** Gövde sınırları: sonuç, uygulandı, özet ve geçiş 1 MB, durum 4 KB, olaylar 64 KB */
export const GOVDE_EN_COK = { sonuc: 1024 * 1024, durum: 4 * 1024, uygulandi: 1024 * 1024, ozet: 1024 * 1024, olaylar: 64 * 1024, gecis: 1024 * 1024 } as const;
export type BildirimTuru = keyof typeof GOVDE_EN_COK;
/** Belge listesi ve bildirimler: şube başına dakikada 30 istek */
export const STOK_UC_HIZI = { limit: 30, windowMs: 60_000 } as const;
/** Okutma olayları: kasa kimliği başına dakikada 60 istek (belge listesinin ve bildirimlerin payını yemez) */
export const STOK_OLAY_HIZI = { limit: 60, windowMs: 60_000 } as const;
/** Kısa stok sorusu (`/stok/isaret`): şube başına dakikada 60 (kasa en sık 3 sn'de bir sorar) */
export const STOK_ISARET_HIZI = { limit: 60, windowMs: 60_000 } as const;
export const STOK_RETRY_AFTER_S = 60;
/** Özetteki bakiye sayısı (10.000 ürünlük özet yaklaşık 150 KB; gövde sınırı ayrıca 1 MB) */
export const OZET_BAKIYE_EN_COK = 100_000;
/** Seviye 3: `uygulandi`'nın depo bakiyeleri (belgenin dokunduğu depo ve ürün çiftleri) ve özetin depo bakiyeleri (tam liste) */
export const UYGULANDI_DEPO_BAKIYE_EN_COK = 24_000;
export const OZET_DEPO_BAKIYE_EN_COK = 100_000;
/** Liste yanıtındaki `depolar`'ın üst sınırı (panel bir mağazada 50'den fazla depo açtırmaz) */
export const LISTE_DEPO_EN_COK = 100;
/**
 * Tek belgenin kasaya giden biçimindeki üst sınır: listenin 1 MB'ından zarf (v, sube, simdi, isaret, devam) ve açık belgelerin
 * başlıkları için pay bırakılır. Bitir, tamamla ve onay belgeyi bu sınırla denetler: en büyük belge de tek sayfaya sığar
 * (sözleşme › Sınırlar; 12.000 satır uzun barkod ve stok koduyla 1 MB'ı aşabilir)
 */
export const BELGE_EN_COK_BAYT = 1024 * 1024 - 32 * 1024;

/**
 * Özetin `an`'ı panel saatine çevrilmiştir (sözleşme › `ozet`): panelin saatinden bu paydan çok ilerideyse kasanın saati
 * bozuktur, 400 `invalid` (`field: "an"`). Kabul edilseydi sonraki bütün özetler "eski an" sayılıp yok sayılır, özet donardı
 */
export const AN_ILERI_PAYI_MS = 10 * 60_000;

/** `gecis`: bir mesajdaki belge ve düzeltme sayısı (fazlası aynı `an` ile başka mesajda) */
export const GECIS_BELGE_EN_COK = 500;
export const GECIS_DUZELTME_EN_COK = 20_000;
/** `uygulananlar`: `belge` sorgusundaki kimlik sayısı ve bir sayfadaki belge sayısı (sayfa ayrıca 1 MB) */
export const ARSIV_SORGU_EN_COK = 100;
export const ARSIV_SAYFA_EN_COK = 200;

/** Kasa kimliği: kasanın kurulumda ürettiği, sır olmayan kalıcı kimlik (8–64, `[A-Za-z0-9_-]`) */
export const KASA_KIMLIGI = /^[A-Za-z0-9_-]{8,64}$/;
/** Tekrar anahtarı: kasa kaydı açarken üretir (8–80, `[A-Za-z0-9_-]`) */
export const TEKRAR_ANAHTARI = /^[A-Za-z0-9_-]{8,80}$/;
/** Listenin işareti (1–32, `[0-9A-Za-z_-]`) */
export const ISARET = /^[0-9A-Za-z_-]{1,32}$/;

// ---------------------------------------------------------------- Bağlantı sorusu (sözleşme › Bağlantı sorusu)

/**
 * Sorgudaki `stok`: `0` (sürüm belgeyi biliyor, defter kapalı) ya da kasanın sözleşme seviyesi (`1`…). Yoksa ya da bozuksa null
 * (eski kasa ya da kafe kasası)
 */
export function stokSeviyesiCoz(raw: string | null | undefined): number | null {
  if (raw == null || !/^(0|[1-9]\d{0,2})$/.test(raw)) return null;
  return Number(raw);
}

/** Bağlantı yanıtına giden alan (yalnız şube perakende ve `stok` açıkken): `isaret` şubenin en büyük `surum`'u, belge yokken "0" */
export interface BaglantiStok {
  isaret: string;
  v: number;
}

export function baglantiStokAlani(enBuyukSurum: number | null | undefined): BaglantiStok {
  const n = Number(enBuyukSurum ?? 0);
  return { isaret: Number.isInteger(n) && n > 0 ? String(n) : "0", v: STOK_SOZLESME_SEVIYESI };
}

/** Kasanın kısa stok sorusunu kaç saniyede bir soracağı: iş sürerken, iş açık ama kimse çalışmıyorken, açık iş yokken */
export const ISARET_SONRA = { surerken: 3, acikken: 15, yokken: 60 } as const;
/** Son hareketten sonra bu kadar "iş sürüyor" sayılır */
export const ISARET_SURER_MS = 15 * 60_000;
/** Açık belgeye son dokunuştan sonra bu kadar "süren iş" denir: mola veren gece sayımı sürer, açık unutulan taslak gece veritabanını uyanık tutmaz */
export const ISARET_MOLA_MS = 2 * 3_600_000;
/** Bu kadar dokunulmayan açık belge unutulmuştur: kasa onun için sık sormaz */
export const ISARET_UNUTULMUS_MS = 48 * 3_600_000;

/**
 * Kısa stok sorusunun yanıtındaki aralık (sözleşme › Kısa stok sorusu). `hareket`: şubenin herhangi bir belgesine (ya da okutan
 * telefona) son dokunuş; `acikHareket`: yalnız açık belgelerinki. `suren` false iken kasa, günü kapalıysa sormayı bırakır
 */
export function isaretAraligi(hareket: number | null, acikHareket: number | null, simdi: number = Date.now()): { sonra: number; suren: boolean } {
  if (hareket !== null && simdi - hareket <= ISARET_SURER_MS) return { sonra: ISARET_SONRA.surerken, suren: true };
  if (acikHareket !== null && simdi - acikHareket <= ISARET_UNUTULMUS_MS) return { sonra: ISARET_SONRA.acikken, suren: simdi - acikHareket <= ISARET_MOLA_MS };
  return { sonra: ISARET_SONRA.yokken, suren: false };
}

// ---------------------------------------------------------------- Kasanın stok desteği (sözleşme › Sürüm uyumu)

/**
 * Perakende şubenin kasasının stok belgesi desteği, son bağlantı sorusundan: `destekliyor` (seviye ≥ 1), `kapali` (`stok=0`:
 * sürüm belgeyi biliyor, defter kapalı), `desteklemiyor` (soruda `stok` yoktu: eski kasa), `bilinmiyor` (kasa bu panele
 * henüz sormadı). Belge yine açılır, biter ve onaylanır; kasa destekleyince çeker
 */
export type KasaStokDurumu = "destekliyor" | "kapali" | "desteklemiyor" | "bilinmiyor";

export const KASA_STOK_METNI: Readonly<Record<Exclude<KasaStokDurumu, "destekliyor">, string>> = {
  desteklemiyor: magazaHata.tr.kasa.desteklemiyor,
  kapali: magazaHata.tr.kasa.kapali,
  bilinmiyor: magazaHata.tr.kasa.bilinmiyor,
};

export function kasaStokDurumu(kayit: { seviye: number | null } | null): KasaStokDurumu {
  if (!kayit) return "bilinmiyor";
  if (kayit.seviye === null) return "desteklemiyor";
  return kayit.seviye >= 1 ? "destekliyor" : "kapali";
}

/** Kasanın son bildirdiği seviyenin kaydı: integration_state › `pos_kasa_stok:<şube>` = `{ seviye, at }` */
export const kasaStokKey = (branchId: string) => `pos_kasa_stok:${branchId}`;

/**
 * Şubenin kasalarının stok kimlikleri: integration_state › `pos_kasa_stok_kimlik:<şube>` = `{ "<kasa kimliği>": { cekim, bitti } }`.
 * `cekim`: kasanın belge listesini son çektiği an; `bitti`: kasanın denemesini stoğu sıfırlayarak bitirdiği an (`deneme_bitti` özeti)
 */
export const kasaStokKimlikKey = (branchId: string) => `pos_kasa_stok_kimlik:${branchId}`;

/**
 * Son özetten sonra "uygulandı" bildirimiyle yazılan bakiyelerin anları: integration_state › `pos_kasa_stok_anlar:<şube>` =
 * `{ gercek, deneme }`, her biri `OzetAnlari` (src/lib/perakende/stok-ani.ts)
 */
export const kasaStokAnlarKey = (branchId: string) => `pos_kasa_stok_anlar:${branchId}`;

/**
 * Şubenin bugünkü kasası olabilecek stok kimlikleri (docs/MAGAZA-STOK.md › Deneme sürerken uyarı › Hangi kasa); null: ayırt
 * edilemez, hepsi. Başka kasanın denemede uyguladığı belgeyi bugünkü kasa devralamaz, mal onda yoktur. `konusmalar`: kimlik başına
 * belge çekimi, sonuç, uygulama ve özet anları. `kayit`: kasanın bağlanırken gönderdiği kimlik ve bağlandığı an.
 *
 * Kayıttaki kimlik (konuştuysa) ve bağlandıktan sonra konuşanlar: şubede iki kasa olabilir, yerine başkası geçen kasa o andan sonra
 * susar. İkisi de yoksa hepsi: aynı kasa yeni kimlikle yeniden bağlanmış olabilir. Kayıt yokken en son konuşan
 */
export function bugunkuKasalar(konusmalar: readonly { kasa: string | null; an: Date | null }[], kayit: { kimlik: string | null; at: string } | null): ReadonlySet<string> | null {
  const xs = konusmalar.flatMap((r) => (r.kasa !== null && r.an ? [{ kasa: r.kasa, an: r.an.getTime() }] : []));
  const baglandi = kayit ? Date.parse(kayit.at) : NaN;
  const son = Math.max(...xs.map((r) => r.an));
  const kasalar = new Set(xs.filter((r) => r.kasa === kayit?.kimlik || (Number.isNaN(baglandi) ? r.an === son : r.an > baglandi)).map((r) => r.kasa));
  return kasalar.size ? kasalar : null;
}

/** Kasaya gidecek belgede gösterilecek uyarı (destekliyorsa null) */
export function kasaStokUyarisi(durum: KasaStokDurumu): string | null {
  return durum === "destekliyor" ? null : KASA_STOK_METNI[durum];
}

// ---------------------------------------------------------------- Belge listesinin imleci (sözleşme › Belge listesi `devam`)

/**
 * Listenin sırası: önce mal kabul, çıkış ve transfer (onay anına göre), sonra sayım; her grupta eskisi önce, eşitlikte
 * kimlik. İmleç son verilen belgenin sıra anahtarıdır (`<grup>.<an ms>.<kimlik>`, en çok 64): sonraki sayfa ondan
 * sonrakilerle başlar, sıra aynı kalır
 */
export interface SiraAnahtari {
  grup: 0 | 1;
  an: number;
  id: number;
}

export function siraKarsilastir(a: SiraAnahtari, b: SiraAnahtari): number {
  return a.grup - b.grup || a.an - b.an || a.id - b.id;
}

export function imlecYaz(k: SiraAnahtari): string {
  return `${k.grup}.${k.an}.${k.id}`;
}

/** İmleç çözülemezse null (400 `invalid`, `field: "devam"`) */
export function imlecCoz(raw: string): SiraAnahtari | null {
  const m = /^([01])\.(\d{1,15})\.(\d{1,10})$/.exec(raw);
  if (!m) return null;
  const id = Number(m[3]);
  if (id < 1 || id > 2_147_483_647) return null;
  return { grup: Number(m[1]) as 0 | 1, an: Number(m[2]), id };
}

// ---------------------------------------------------------------- Gövdeler (sözleşme › Bildirimler)

const tamSayi32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const kimlik = z.number().int().min(1).max(2_147_483_647);
const isoAn = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .refine(anMakul);
const kasaKimligi = z.string().regex(KASA_KIMLIGI);
/** `[depoId, perakendeId, miktar]` (seviye 3) */
const depoBakiyesi = z.tuple([kimlik, kimlik, z.number().finite()]);
const anahtar = z.string().regex(TEKRAR_ANAHTARI);
const egitim = z.boolean();

/** Belgeye dönük bildirimlerin ortak alanları (v ve sube ayrıca denetlenir) */
const belgeBildirimi = { kasa: kasaKimligi, anahtar, belge: kimlik, surum: kimlik, egitim };

export const sonucSemasi = z
  .object({
    v: z.number(),
    sube: z.string(),
    ...belgeBildirimi,
    satirlar: z.array(z.tuple([kimlik, tamSayi32, tamSayi32, z.union([z.literal(0), z.literal(1)])])).max(BELGE_SATIR_EN_COK),
    // Sınır yok: belgenin 12.000 satırı `satirlar` ve `sifirla` toplamıdır (onay denetler; aşarsa yalnız Değiştirme); büyük
    // katalogda sayılmayanlar 12.000'i aşabilir. Gövdeyi 1 MB sınırı bağlar
    sayilmayanlar: z.array(z.tuple([kimlik, tamSayi32])),
    kasadaYok: z.array(kimlik).max(BELGE_SATIR_EN_COK).optional().default([]),
    disarida: z.number().int().min(0).max(2_147_483_647).optional().default(0),
  })
  .strict();
export type SonucGovdesi = z.output<typeof sonucSemasi>;

export const durumSemasi = z
  .object({
    v: z.number(),
    sube: z.string(),
    ...belgeBildirimi,
    durum: z.literal("bekliyor"),
    neden: z.enum(KASA_DURUM_NEDENLERI),
    sayi: z.number().int().min(0).max(2_147_483_647).nullish().transform((v) => v ?? null),
  })
  .strict();
export type DurumGovdesi = z.output<typeof durumSemasi>;

export const uygulandiSemasi = z
  .object({
    v: z.number(),
    sube: z.string(),
    ...belgeBildirimi,
    an: isoAn,
    uygulanan: z.array(z.tuple([kimlik, tamSayi32])).max(2 * BELGE_SATIR_EN_COK),
    uygulanmayan: z.array(z.tuple([kimlik, z.enum(UYGULANMAMA_NEDENLERI)])).max(2 * BELGE_SATIR_EN_COK).optional().default([]),
    bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).max(2 * BELGE_SATIR_EN_COK).optional().default([]),
    /** Seviye 3: belgenin dokunduğu her (depo, ürün) çiftinin yeni bakiyesi, sıfır dahil; yokken özetin dağılımı değişmez */
    depoBakiyeleri: z.array(depoBakiyesi).max(UYGULANDI_DEPO_BAKIYE_EN_COK).optional().default([]),
  })
  .strict();
export type UygulandiGovdesi = z.output<typeof uygulandiSemasi>;

export const OZET_NEDENLERI = ["gun_sonu", "belge", "deneme_bitti"] as const;
export type OzetNedeni = (typeof OZET_NEDENLERI)[number];

export const ozetSemasi = z
  .object({
    v: z.number(),
    sube: z.string(),
    kasa: kasaKimligi,
    anahtar,
    egitim,
    an: isoAn,
    neden: z.enum(OZET_NEDENLERI),
    gun: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((v) => v ?? null),
    bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).max(OZET_BAKIYE_EN_COK),
    /** Seviye 3: sıfırdan farklı bütün depo bakiyeleri (tam liste); yokken panel dağılımı "bilinmiyor" (NULL) yazar */
    depoBakiyeleri: z.array(depoBakiyesi).max(OZET_DEPO_BAKIYE_EN_COK).optional(),
    disarida: z.number().int().min(0).max(2_147_483_647).optional().default(0),
  })
  .strict();
export type OzetGovdesi = z.output<typeof ozetSemasi>;

/**
 * Kasadan okutma olayı (KP-55): `id` uuid, `adet` sıfırdan farklı, `zaman` kasanın saatiyle; `perakendeId` ve `barkod` ikisi
 * birden boş olamaz. Olayın ayrıntılı kuralı (barkod, geri alma, bölüm) okutma şemasının kendisidir (veri katmanı uygular)
 */
const kasaOlayi = z
  .object({
    id: z.string(),
    perakendeId: kimlik.nullish().transform((v) => v ?? null),
    barkod: z.string().nullish().transform((v) => v ?? null),
    adet: z.number().int(),
    geriAlinan: z.string().nullish().transform((v) => v ?? null),
    bolum: z.string().nullish().transform((v) => v ?? null),
    kisi: z.string().max(KISI_ADI_EN_COK).nullish().transform((v) => v ?? null),
    zaman: z.string().refine((v) => Number.isNaN(Date.parse(v)) || anSaklanabilir(new Date(v))),
  })
  .strict()
  .refine((o) => o.perakendeId !== null || o.barkod !== null);

export const olaylarSemasi = z
  .object({
    v: z.number(),
    sube: z.string(),
    kasa: kasaKimligi,
    belge: kimlik,
    gonderim: z.iso.datetime({ offset: true }).refine((v) => anSaklanabilir(new Date(v))),
    olaylar: z.array(kasaOlayi).min(1).max(OLAY_TOPLU_EN_COK),
  })
  .strict();
export type OlaylarGovdesi = z.output<typeof olaylarSemasi>;

export const GECIS_NEDENLERI = ["deneme_bitti", "gun_silindi", "geri_yukle"] as const;
export type GecisNedeni = (typeof GECIS_NEDENLERI)[number];

/**
 * Denemenin devri (sözleşme › Denemenin devri `gecis`): `belgeler` gerçek stok sayılacak belgeler, `duzeltmeler` sayım satırlarının
 * yeni beklenen miktarı ve farkı. Gün silmek hiçbir belgeyi gerçek yapmaz: `gun_silindi`'de `belgeler` boştur
 */
export const gecisSemasi = z
  .object({
    v: z.literal(DEVIR_SEVIYESI),
    sube: z.string(),
    kasa: kasaKimligi,
    anahtar,
    an: isoAn,
    neden: z.enum(GECIS_NEDENLERI),
    /** `[belge, uygulama anı, [[perakendeId, uygulanmama nedeni]]]`; üçüncüsü yalnız `uygulandi`'sı ulaşmamış belgede dolu */
    belgeler: z.array(z.tuple([kimlik, isoAn, z.array(z.tuple([kimlik, z.enum(UYGULANMAMA_NEDENLERI)])).max(2 * BELGE_SATIR_EN_COK)])).max(GECIS_BELGE_EN_COK),
    /** `[belge, perakendeId, beklenen, fark]`, mutlak değerler */
    duzeltmeler: z.array(z.tuple([kimlik, kimlik, tamSayi32, tamSayi32])).max(GECIS_DUZELTME_EN_COK),
  })
  .strict()
  .refine((g) => g.neden !== "gun_silindi" || g.belgeler.length === 0, { path: ["belgeler"] });
export type GecisGovdesi = z.output<typeof gecisSemasi>;

export const BILDIRIM_SEMALARI = { sonuc: sonucSemasi, durum: durumSemasi, uygulandi: uygulandiSemasi, ozet: ozetSemasi, olaylar: olaylarSemasi, gecis: gecisSemasi } as const;

/** Gövdenin çözümü: veri, ilk sorunlu alan (400), sınır aşımı (413) ya da başka şube (409) */
export type GovdeSonucu<T> = { ok: true; data: T } | { ok: false; hata: "invalid"; field: string } | { ok: false; hata: "too_large" } | { ok: false; hata: "wrong_branch"; sube: string };

/** Yalnız konuşulan seviye 3 ve üstündeki gövdede bulunan alanlar: altındaki gövdede bilinmeyen alandır (400, alanın adı) */
const DEPO_ALANLARI: Partial<Record<BildirimTuru, readonly string[]>> = { uygulandi: ["depoBakiyeleri"], ozet: ["depoBakiyeleri"] };

/**
 * Bildirimin gövdesi (sözleşme › Bildirimler): JSON değilse ya da nesne değilse `govde`; `v` panelin bilmediği seviyedeyse
 * (`gecis`'te `DEVIR_SEVIYESI` değilse) `v`; `sube` yoksa `sube`, anahtarın şubesi değilse başka şube; seviye 3'ün alanı (`depoBakiyeleri`) daha düşük seviyedeki
 * gövdede o alanın adı; bilinmeyen alanda o alanın adı; dizinin sınırı aşılırsa 413; öbür sorunda ilk sorunlu üst alan
 */
export function govdeCoz<T extends BildirimTuru>(tur: T, metin: string, subeId: string): GovdeSonucu<z.output<(typeof BILDIRIM_SEMALARI)[T]>> {
  let raw: unknown;
  try {
    raw = JSON.parse(metin);
  } catch {
    return { ok: false, hata: "invalid", field: "govde" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, hata: "invalid", field: "govde" };
  const g = raw as Record<string, unknown>;
  if (tur === "gecis" ? g.v !== DEVIR_SEVIYESI : !seviyeGecerli(g.v)) return { ok: false, hata: "invalid", field: "v" };
  if (typeof g.sube !== "string" || !g.sube) return { ok: false, hata: "invalid", field: "sube" };
  if (g.sube !== subeId) return { ok: false, hata: "wrong_branch", sube: g.sube.slice(0, 64) };
  if (!depoSeviyede(g.v as number)) for (const alan of DEPO_ALANLARI[tur] ?? []) if (alan in g) return { ok: false, hata: "invalid", field: alan };
  const p = BILDIRIM_SEMALARI[tur].safeParse(raw);
  if (p.success) return { ok: true, data: p.data as z.output<(typeof BILDIRIM_SEMALARI)[T]> };
  const i = p.error.issues[0];
  if (i?.code === "unrecognized_keys" && i.path.length === 0) return { ok: false, hata: "invalid", field: String(i.keys[0]).slice(0, 40) };
  if (i?.code === "too_big" && i.origin === "array" && i.path.length === 1) return { ok: false, hata: "too_large" };
  return { ok: false, hata: "invalid", field: String(i?.path[0] ?? "govde").slice(0, 40) };
}

/** Konuşulan seviye panelin bildiği bir seviye mi (1 … 5; duyurulan seviye düşürülse de) */
export function seviyeGecerli(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= Math.max(STOK_SOZLESME_SEVIYESI, ORTAK_KOD_SEVIYESI);
}

/** Sorgudaki seviye (`v`, liste ucu) */
export function sorguSeviyesi(raw: string | null): number | null {
  if (raw == null || !/^\d{1,3}$/.test(raw)) return null;
  const v = Number(raw);
  return seviyeGecerli(v) ? v : null;
}

/**
 * `gecis` mesajının bir sayımdaki düzeltmeleri, ürün başına en yeni an kazanır: ürünü anı kesin olarak DAHA YENİ bir mesaj
 * düzelttiyse atlanır, aynı anın öbür parçası ve başka ürünler yazılır. `duzeltilen` belgede saklanan `[Unix ms, ürünler]` kaydı
 */
export function duzeltmeleriIsle(onceki: readonly (readonly [number, readonly number[]])[] | undefined, an: number, urunler: readonly number[]): { yazilacak: number[]; duzeltilen: [number, number[]][] } {
  const anlar = new Map((onceki ?? []).flatMap(([ms, ids]) => ids.map((id) => [id, ms] as const)));
  const yazilacak = urunler.filter((u) => (anlar.get(u) ?? -Infinity) <= an);
  for (const u of yazilacak) anlar.set(u, an);
  const m = new Map<number, number[]>();
  for (const [id, ms] of anlar) m.set(ms, [...(m.get(ms) ?? []), id]);
  return { yazilacak, duzeltilen: [...m].sort((x, y) => x[0] - y[0]).map(([ms, ids]) => [ms, ids.sort((x, y) => x - y)]) };
}

/** `uygulananlar` ucunun `belge` sorgusu: virgülle ayrılmış, en çok 100 belge kimliği; bozuksa null (400, `field: "belge"`) */
export function arsivBelgeleriCoz(raw: string): number[] | null {
  if (!/^\d{1,10}(,\d{1,10})*$/.test(raw)) return null;
  const ids = [...new Set(raw.split(",").map(Number))];
  return ids.length <= ARSIV_SORGU_EN_COK && ids.every((id) => id >= 1 && id <= 2_147_483_647) ? ids : null;
}

/**
 * Kasadan gelen olayın kişisi yokken okutmaya yazılan yer tutucu (işlem geçmişinde de bu ad). Ekranlar bunu kişi adı saymaz:
 * şubenin dilindeki "Kasa"/"Till" metnini gösterir (Bitir'in cihaz listesi: sayimCihazlari)
 */
export const KASA_KISI_ADI = "Kasa";

/** Kasanın bir gönderimde yolladığı en çok okutma (sözleşme 200'e izin verir): tam parçanın devamı olabilir */
export const KASA_OLAY_PARCASI = 100;

/**
 * Kasanın okutma gönderimi okutma şemasının girdisine çevrilir (KP-55): cihaz `kasa:<kasa kimliği>`, adı "Kasa"; olayın
 * kişisi (kasadaki görünen ad; yoksa ekranda "Kasa") ayrı haritada. Olayların ayrıntılı kuralı (uuid, adet, geri alma, bölüm,
 * an) okutma şemasınındır: tutmazsa `field: "olaylar"`
 */
export function kasaGonderimi(g: OlaylarGovdesi): { gonderim: OkutmaGonderimiGirdisi; kisiler: Map<string, string> } | null {
  const gonderim: OkutmaGonderimiGirdisi = {
    cihaz: `kasa:${g.kasa}`,
    cihazAdi: "Kasa",
    gonderim: g.gonderim,
    olaylar: g.olaylar.map((o) => ({ id: o.id, barkod: o.barkod, urunId: o.perakendeId, adet: o.adet, geriAlinan: o.geriAlinan, bolum: o.bolum, zaman: o.zaman })),
  };
  if (!okutmaGonderimiSemasi.safeParse(gonderim).success) return null;
  const kisiler = new Map<string, string>();
  for (const o of g.olaylar) kisiler.set(o.id.toLowerCase(), o.kisi?.trim() ? o.kisi.trim().slice(0, KISI_ADI_EN_COK) : KASA_KISI_ADI);
  return { gonderim, kisiler };
}

/**
 * Sunucu günlüğüne yazılacak hata iletisi: sorgu hatasında parametreler (olayın kişi adı, barkod, kimlikler) hiç alınmaz,
 * kalan metin de temizlenir (src/lib/error-log.ts). Kasa uçlarının ve stok belgesinin veri katmanının `catch`'leri kullanır
 */
export function gunlukHatasi(e: unknown): string {
  return redactText(describeError(e).message).slice(0, 500);
}
