import { z } from "zod";

import { doldur, VARSAYILAN_DIL, type Dil } from "@/lib/dil";

import { asilposDurumMetin } from "./durum-metin";
import { posEnv, posEnvName, type PosEnvKey } from "./env";
import { SITE_KASA_ANAHTAR_ENV, SITE_KASA_ONCEKI_ENV, TEL_UZAK_ANAHTAR_ENV, UZAK_ONCEKI_ENV, UZAKTAN_PROJESI } from "./eski-adlar";
import { asilposZilMetin } from "./zil-metin";

/**
 * Anahtar değişiminin uyumu (docs/ASILPOS.md › Şube kurulumu › Anahtar değişimi). Panel kasalara AsilPOS Uzaktan'ın ve
 * sitenin (laffogato.net) adresini ve anahtarını dağıtır (`GET /api/panel/pos/baglanti`); kasa değişeni gün kapanınca
 * uygular ve sonraki sorgularda `uygulanan=<sürüm>` der. 26 Kasım 2026'da iki anahtar panelde değişti, kasa gece yenisine
 * geçti, ama Uzaktan ve site eskisini tutuyordu: kasanın her isteği reddedildi, Uzaktan perşembe bütün gün dondu.
 *
 * Panel bu yüzden kendi değerinin iki uçta kabul edildiğini sınar: kasanın da çağırdığı ucuz, imzalı, veri vermeyen birer
 * uca (`SINAMA_YOLU`) panelin dağıttığı anahtarla imzalı bir GET. Sınama günde birkaç kez: sabah işi, Ayarlar ›
 * AsilPOS › Anahtarları sına ve kasa bağlantıyı sorunca (aynı değerler için en çok saatte bir; değerler değişince hemen):
 * yalnız Uzaktan ya da site değişse de en geç bir saatte görülür. Sonuç ve kasaların raporu `integration_state`'in
 * `ANAHTAR_UYUMU_KEY` satırında; anahtar, imza ve yanıtın gövdesi hiçbir yere yazılmaz. Uç reddederse (401) ya da
 * anahtarı yoksa (503) Ayarlar › AsilPOS'ta ve yöneticinin zilinde uyarı, sınama geçince kalkar. Kasa yeni değeri
 * uyguladıysa (ya da bilinmiyorsa) uyarı kırmızı: kasa şu an reddediliyor; yalnız bekliyorsa turuncu: gün kapanmadan
 * düzeltilirse hiçbir şey durmaz.
 *
 * İki anahtarlı geçiş (inceleme 27 Kasım): Uzaktan ve sitenin yeni sürümü imzalı isteğe verdiği 2xx yanıtta panelin
 * anahtarının hangi değerle eşleştiğini söyler (`ANAHTAR_BASLIGI`: `simdiki` ya da `onceki`; sır yok). Başlığı gören
 * panel o ucun önceki anahtarı (`_ONCEKI`) tanıdığını bilir (`destek`); görmediyse (eski sürüm) turuncu uyarının adımı
 * uçtaki değeri değiştirtmez, paneli eskiye döndürtür: `_ONCEKI`'yi tanımayan uçta değeri değiştirmek bekleyen kasayı
 * hemen keserdi. Uç panelin değerini yalnız önceki değer olarak kabul ediyorsa turuncu "panelin anahtarı eski"
 * (`_ONCEKI` silinmesin). Uzaktan'ın açık durum ucu `_ONCEKI` tanımlı mı söyler (`ONCEKI_BAYRAGI_YOLU`); bütün kasalar
 * güncel değeri uyguladığı hâlde tanımlıysa silmeyi hatırlatır.
 *
 * Saf (tarayıcıda da çalışır; imza ve istek src/server/asilpos/anahtar-uyumu.ts'te). Testleri
 * tests/asilpos-anahtar-uyumu.test.ts.
 */

type Env = Record<string, string | undefined>;

/** integration_state anahtarı (yeni kayıt: eski adı yok) */
export const ANAHTAR_UYUMU_KEY = "asilpos-anahtar-uyumu";

export type Hedef = "uzaktan" | "site";
export const HEDEFLER: readonly Hedef[] = ["uzaktan", "site"];
export const HEDEF_ADI: Record<Hedef, string> = { uzaktan: asilposDurumMetin.tr.uc.uzaktan, site: "laffogato.net" };
/** Ucun kartta okunan adı, okuyanın dilinde */
export const hedefAdi = (hedef: Hedef, dil: Dil = VARSAYILAN_DIL): string => (hedef === "uzaktan" ? asilposDurumMetin(dil).uc.uzaktan : HEDEF_ADI[hedef]);

/**
 * Sınanan uç: kasanın da aynı anahtarla çağırdığı, imzalı ve ucuz. Uzaktan'ınki platform anahtarları (şubesiz sorguda
 * boş liste döner, Redis'e dokunmaz), sitenin ucu sipariş sürümü (veri yok, yalnız işaret)
 */
export const SINAMA_YOLU: Record<Hedef, string> = { uzaktan: "/api/uzaktan/anahtarlar", site: "/api/pos/orders/version" };

/** Panelin değişkenleri (öneksiz; posEnv önce ASILPOS_, yoksa eski adı okur) */
const PANEL_ENV: Record<Hedef, { url: PosEnvKey; secret: PosEnvKey }> = {
  uzaktan: { url: "CLOUD_URL", secret: "CLOUD_SECRET" },
  site: { url: "SITE_URL", secret: "SITE_SECRET" },
};

/**
 * Uzaktan ve sitenin imzalı isteğe verdiği 2xx yanıttaki başlık: isteğin imzası şimdiki anahtarla mı (`simdiki`), önceki
 * anahtarla mı (`onceki`, `_ONCEKI`) tuttu. Sır taşımaz. Eski sürüm göndermez
 */
export const ANAHTAR_BASLIGI = "x-laf-anahtar";
export type AnahtarEslesmesi = "simdiki" | "onceki";

/**
 * Önceki anahtarın (`_ONCEKI`) tanımlı olduğunu söyleyen açık uç (imzasız, gövdesi `{ onceki: boolean }`): yalnız
 * Uzaktan'da (`/api/health`). Alan yoksa (eski sürüm) bilinmiyor
 */
export const ONCEKI_BAYRAGI_YOLU: Partial<Record<Hedef, string>> = { uzaktan: "/api/health" };

/** Bir sınamanın en uzun beklemesi */
export const SINAMA_ZAMAN_ASIMI_MS = 8_000;
/**
 * Kasa bağlantıyı sorunca yapılan sınamanın en sık aralığı (aynı değerler için; değerler değişince hemen). Kasanın raporu
 * değişmese de: yalnız Uzaktan ya da site değişirse (`_ONCEKI` erken silindi, değer `_ONCEKI`'siz değişti) uyarı en geç
 * bir saatte çıkar. Saatte en çok iki imzalı GET (ve Uzaktan'ın açık durum ucu)
 */
export const OTOMATIK_SINAMA_ARALIGI_MS = 60 * 60_000;
/** Elle sınamanın en sık aralığı: aynı değerlerle bundan yakın sınama yeniden istek atmaz, son sonucu verir */
export const ELLE_SINAMA_ARALIGI_MS = 15_000;
/** Kasanın raporu bu kadar eskiyse sayılmaz (kaldırılmış ya da kapalı kasa) */
export const KASA_RAPORU_GUN = 3;
/** Kasanın raporunun yeniden yazılma aralığı (değişmediyse): kasa 10 dakikada bir sorar, her soru yazılmaz */
export const KASA_RAPORU_TAZELEME_MS = 60 * 60_000;

export type SinamaDurumu = "ok" | "red" | "kapali" | "hata";
export type SinamaTetigi = "cron" | "elle" | "kasa";

export interface HedefSonucu {
  durum: SinamaDurumu;
  /** Ucun HTTP yanıtı; ulaşılamadıysa null */
  http: number | null;
  /** 2xx yanıtın `ANAHTAR_BASLIGI`'ı: panelin anahtarı uçta şimdiki mi, önceki mi; başlık yoksa (eski sürüm) alan yok */
  anahtar?: AnahtarEslesmesi;
  /** Uçta önceki anahtar (`_ONCEKI`) tanımlı mı (`ONCEKI_BAYRAGI_YOLU`); bilinmiyorsa alan yok */
  oncekiTanimli?: boolean;
}

export interface Sinama {
  at: string;
  /** Sınanan değerlerin sürümü (dagitilanBaglantilar surum): değerler değişince sonuç eskir */
  surum: string;
  tetik: SinamaTetigi;
  /** Yalnız panelin dağıttığı uçlar */
  sonuc: Partial<Record<Hedef, HedefSonucu>>;
}

/** Bir kasanın son bağlantı sorgusu: uyguladığı ve o an güncel olan sürüm */
export interface KasaRaporu {
  uygulanan: string;
  guncel: string;
  at: string;
}

/**
 * Uç önceki anahtarı (`_ONCEKI`) tanıyor mu: son 2xx yanıtında `ANAHTAR_BASLIGI` vardıysa true, yoksa false (eski
 * sürüm); hiç 2xx görülmediyse alan yok (bilinmiyor). Her 2xx yanıtla yenilenir (geri dönülen eski sürüm de görülür)
 */
export type OncekiDestegi = Partial<Record<Hedef, boolean>>;

export interface AnahtarUyumu {
  kasalar: Record<string, KasaRaporu>;
  sinama: Sinama | null;
  destek: OncekiDestegi;
}

const hedefSonucu = z
  .object({
    durum: z.enum(["ok", "red", "kapali", "hata"]),
    http: z.number().nullable().catch(null),
    anahtar: z.enum(["simdiki", "onceki"]).optional().catch(undefined),
    oncekiTanimli: z.boolean().optional().catch(undefined),
  })
  // Bozuk isteğe bağlı alan yok sayılır (alan hiç yazılmamış gibi)
  .transform(({ anahtar, oncekiTanimli, ...r }): HedefSonucu => ({ ...r, ...(anahtar ? { anahtar } : {}), ...(oncekiTanimli === undefined ? {} : { oncekiTanimli }) }));
const sinamaSchema = z.object({
  at: z.string(),
  surum: z.string(),
  tetik: z.enum(["cron", "elle", "kasa"]).catch("cron"),
  sonuc: z.object({ uzaktan: hedefSonucu.optional().catch(undefined), site: hedefSonucu.optional().catch(undefined) }),
});
const kasaSchema = z.object({ uygulanan: z.string().catch(""), guncel: z.string().catch(""), at: z.string() });

/** Kayıtlı değer; bozuk parça yok sayılır */
export function parseAnahtarUyumu(v: unknown): AnahtarUyumu {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const sinama = sinamaSchema.safeParse(o.sinama);
  const kasalar: Record<string, KasaRaporu> = {};
  if (o.kasalar && typeof o.kasalar === "object") {
    for (const [id, r] of Object.entries(o.kasalar as Record<string, unknown>)) {
      const p = kasaSchema.safeParse(r);
      if (p.success) kasalar[id] = p.data;
    }
  }
  const destek: OncekiDestegi = {};
  if (o.destek && typeof o.destek === "object") {
    for (const h of HEDEFLER) {
      const v = (o.destek as Record<string, unknown>)[h];
      if (typeof v === "boolean") destek[h] = v;
    }
  }
  return { kasalar, sinama: sinama.success ? sinama.data : null, destek };
}

/** Yanıtın `ANAHTAR_BASLIGI`'ı; yoksa ya da tanınmıyorsa null */
export function anahtarEslesmesi(v: string | null | undefined): AnahtarEslesmesi | null {
  const t = v?.trim().toLowerCase();
  return t === "simdiki" || t === "onceki" ? t : null;
}

/** Açık durum ucunun gövdesindeki `onceki` bayrağı; alan yoksa ya da boolean değilse null (bilinmiyor) */
export function oncekiBayragi(json: unknown): boolean | null {
  const v = json && typeof json === "object" ? (json as Record<string, unknown>).onceki : undefined;
  return typeof v === "boolean" ? v : null;
}

/** Yeni sınamadan sonra uçların önceki anahtar desteği: 2xx yanıt veren uçta başlık var mıydı; öbürlerinde eski bilgi kalır */
export function destekGuncelle(onceki: OncekiDestegi, sonuc: Sinama["sonuc"]): OncekiDestegi {
  const out: OncekiDestegi = { ...onceki };
  for (const h of HEDEFLER) if (sonuc[h]?.durum === "ok") out[h] = sonuc[h]?.anahtar !== undefined;
  return out;
}

/** Uç panelin anahtarını şimdiki değeri olarak kabul ediyor mu (2xx; önceki değer olarak kabul uyumlu sayılmaz) */
export function hedefUyumlu(r: HedefSonucu | null | undefined): boolean {
  return r?.durum === "ok" && r.anahtar !== "onceki";
}

/** Panelin kasalara dağıttığı uçlar (adres ve en az 32 karakterlik anahtar: kurulumBaglantilari'nın koşulu) */
export function dagitilanHedefler(env: Env = process.env): { hedef: Hedef; url: string; secret: string }[] {
  return HEDEFLER.flatMap((hedef) => {
    const url = posEnv(PANEL_ENV[hedef].url, env)?.trim();
    const secret = posEnv(PANEL_ENV[hedef].secret, env)?.trim();
    return url && secret && secret.length >= 32 ? [{ hedef, url, secret }] : [];
  });
}

/** Sınama adresi: kasanın kurduğu gibi `<adres><yol>` (adresin sonundaki eğik çizgi atılır) */
export function sinamaAdresi(hedef: Hedef, base: string): URL {
  return new URL(`${base.replace(/\/+$/, "")}${SINAMA_YOLU[hedef]}`);
}

/** Yanıtın anlamı: 2xx kabul, 401 anahtar tutmadı, 503 uçta anahtar yok; başkası (ve ağ hatası) sınanamadı */
export function yanitDurumu(status: number): SinamaDurumu {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401) return "red";
  if (status === 503) return "kapali";
  return "hata";
}

/** Sonuç bu değerlerin mi (değerler sınamadan sonra değiştiyse sonuç eskidir: uyarı yok, "henüz sınanmadı") */
export function gecerliSinama(state: AnahtarUyumu, surum: string): Sinama | null {
  return state.sinama && surum && state.sinama.surum === surum ? state.sinama : null;
}

/**
 * Kasaların durumu (son KASA_RAPORU_GUN günde soranlar): güncel değerleri uygulayanlar ve gün kapanmasını bekleyenler
 * (eski sürüm ya da hiç uygulamamış). Şube kimlikleri sıralı
 */
export function kasalarinDurumu(state: AnahtarUyumu, guncel: string, now: Date): { uygulayan: string[]; bekleyen: string[] } {
  const uygulayan: string[] = [];
  const bekleyen: string[] = [];
  for (const [id, r] of Object.entries(state.kasalar).sort(([a], [b]) => a.localeCompare(b))) {
    if (now.getTime() - Date.parse(r.at) > KASA_RAPORU_GUN * 86_400_000) continue;
    (guncel && r.uygulanan === guncel ? uygulayan : bekleyen).push(id);
  }
  return { uygulayan, bekleyen };
}

/**
 * Durum, kendi anahtarıyla bağlanan şubelerin (mağaza, yurt dışı; uzaktan-anahtari.ts kendiUzaktanAnahtari) raporları
 * olmadan: kasaları ortak değerleri uygulamaz, "gün kapanınca uygulayacak" denmesin (GET /api/panel/pos/baglanti da yazmaz)
 */
export function ortakKasalar(state: AnahtarUyumu, kendiAnahtarli: readonly string[]): AnahtarUyumu {
  return { ...state, kasalar: Object.fromEntries(Object.entries(state.kasalar).filter(([id]) => !kendiAnahtarli.includes(id))) };
}

/**
 * Kasanın bu sorgusu yazılmalı mı: rapor yoksa, uygulanan ya da güncel sürüm değiştiyse (`degisti`) ya da son yazım
 * KASA_RAPORU_TAZELEME_MS'den eskiyse (kasanın canlı olduğu görünsün)
 */
export function kasaRaporuYazilsin(onceki: KasaRaporu | undefined, yeni: { uygulanan: string; guncel: string }, now: Date): { yaz: boolean; degisti: boolean } {
  const degisti = !onceki || onceki.uygulanan !== yeni.uygulanan || onceki.guncel !== yeni.guncel;
  return { yaz: degisti || now.getTime() - Date.parse(onceki.at) >= KASA_RAPORU_TAZELEME_MS, degisti };
}

/**
 * Kasa bağlantıyı sorunca sınama yapılsın mı (raporu değişmese de): değerler dağıtılıyorsa ve bu değerlerin sınaması
 * yoksa ya da OTOMATIK_SINAMA_ARALIGI_MS'den eskiyse (birden çok kasa sorsa da saatte en çok bir)
 */
export function otomatikSinamaGerekli(state: AnahtarUyumu, surum: string, now: Date): boolean {
  if (!surum) return false;
  const s = gecerliSinama(state, surum);
  return !s || now.getTime() - Date.parse(s.at) >= OTOMATIK_SINAMA_ARALIGI_MS;
}

/**
 * Yeni sınamanın sonucu, önceki sonuçla birleşik: bir uç bu kez sınanamadıysa (ağ, zaman aşımı) ve aynı değerlerin önceki
 * sınaması o uçta sorun bulduysa (red, kapalı, yalnız önceki değer olarak kabul) önceki sonuç kalır: geçici bir ağ
 * hatası gerçek uyarıyı kaldırmasın
 */
export function sonucBirlestir(onceki: Sinama | null, yeni: Sinama): Sinama {
  if (!onceki || onceki.surum !== yeni.surum) return yeni;
  const sonuc = { ...yeni.sonuc };
  for (const h of HEDEFLER) {
    const eski = onceki.sonuc[h];
    if (sonuc[h]?.durum === "hata" && eski && eski.durum !== "hata" && !hedefUyumlu(eski)) sonuc[h] = eski;
  }
  return { ...yeni, sonuc };
}

/** Durumun kısa metni (kart) */
export function durumMetni(r: HedefSonucu | null | undefined, dil: Dil = VARSAYILAN_DIL): string {
  const m = asilposDurumMetin(dil).uc;
  if (!r) return m.sinanmadi;
  switch (r.durum) {
    case "ok":
      return r.anahtar === "onceki" ? m.oncekiOlarak : m.kabul;
    case "red":
      return m.red;
    case "kapali":
      return m.tanimsiz;
    case "hata":
      return r.http ? m.yanit(r.http) : m.ulasilamadi;
  }
}

/** Kartta uç "önceki anahtarı tanır" bilgisinin metni (belge ve uyarının adımı bu metne bakın der) */
export const DESTEK_METNI = asilposZilMetin.tr.anahtar.destek;

/** Kartta ucun durumunun yanındaki notlar: önceki anahtar desteği (`destek`) ve uçta tanımlı önceki anahtar */
export function hedefNotlari(r: HedefSonucu | null | undefined, destek: boolean | undefined, dil: Dil = VARSAYILAN_DIL): string[] {
  const m = asilposDurumMetin(dil).uc;
  const out: string[] = [];
  if (destek === true) out.push(asilposZilMetin(dil).anahtar.destek);
  else if (destek === false) out.push(m.oncekiniTanimiyor);
  if (r?.oncekiTanimli === true) out.push(m.oncekiTanimli);
  return out;
}

/**
 * Uyarının nedeni: uç panelin anahtarını reddediyor (401), uçta anahtar yok (503), uç panelin anahtarını yalnız önceki
 * değer (`_ONCEKI`) olarak kabul ediyor (panel güncellenmeli) ya da bütün kasalar geçtiği hâlde uçta önceki anahtar
 * tanımlı (silinmeli)
 */
export type UyariDurumu = "red" | "kapali" | "onceki" | "oncekiKaldi";

export interface AnahtarUyarisi {
  hedef: Hedef;
  durum: UyariDurumu;
  /**
   * danger: kasa yeni değeri kullanıyor (ya da bilinmiyor), şu an reddediliyor; warning: kasa gün kapanınca geçecek ya da
   * panelin değeri eski (`_ONCEKI` silinirse kasa kesilir); info: eski anahtar gereksiz yere geçerli
   */
  kind: "danger" | "warning" | "info";
  title: string;
  /** Kısa: ne olur, ne zamana kadar */
  text: string;
  /** Yapılacaklar, sırayla (anahtarın değeri hiçbir zaman yazılmaz; yalnız değişkenlerin adları) */
  steps: string[];
  /** Sınamanın anı */
  at: string;
}

/** Değişkenlerin adları (panelde değerin okunduğu ad: posEnvName; uçtaki ad ve önceki değerin adı); ucun ekli adları katalogda */
function adlar(hedef: Hedef, env: Env) {
  return hedef === "uzaktan"
    ? {
        panel: posEnvName("CLOUD_SECRET", env),
        uc: TEL_UZAK_ANAHTAR_ENV,
        ucYeni: "ASILPOS_CLOUD_SECRET",
        onceki: UZAK_ONCEKI_ENV,
        // Uzaktan önceki değeri iki adla da okur: önceki bir değişimden kalan yeni adlısı eski adlıyı gölgelemesin
        oncekiYeni: "ASILPOS_CLOUD_SECRET_ONCEKI",
        proje: UZAKTAN_PROJESI,
      }
    : { panel: posEnvName("SITE_SECRET", env), uc: SITE_KASA_ANAHTAR_ENV, ucYeni: "", onceki: SITE_KASA_ONCEKI_ENV, oncekiYeni: "", proje: "laffogato" };
}

/** Katalog metnini ucun ve değişkenlerin adlarıyla doldurur */
function yazan(hedef: Hedef, env: Env, dil: Dil) {
  const a = { ...adlar(hedef, env), ...asilposZilMetin(dil).anahtar.yer[hedef] };
  return { a, yaz: (metin: string, ek: Record<string, string> = {}) => doldur(metin, { ...a, ...ek }) };
}

/**
 * Yapılacaklar (Vercel'de). Uç reddediyorsa ve kasa yalnız bekliyorsa (turuncu) uçtaki değer ancak uç önceki anahtarı
 * tanıyorsa (`destek`) değiştirilir; tanıdığı görülmediyse panel eskiye döner (uçtaki değeri değiştirmek bekleyen kasayı
 * hemen keserdi; inceleme 27 Kasım). Kırmızıda kasa zaten yeni değerde: uçtaki değer panelinkine geçer
 */
function adimlar(hedef: Hedef, durum: UyariDurumu, kind: AnahtarUyarisi["kind"], destek: boolean | undefined, env: Env, kendiAnahtarli: readonly string[], dil: Dil): string[] {
  const m = asilposZilMetin(dil).anahtar;
  const { a, yaz } = yazan(hedef, env, dil);
  const degisken = a.ucYeni ? yaz(m.degisken) : a.uc;
  const yerler = { ucVercel: yaz(m.ucVercel), panelVercel: yaz(m.panelVercel), degisken };
  const satir = (metin: string, ek: Record<string, string> = {}) => yaz(metin, { ...yerler, ...ek });
  switch (durum) {
    case "kapali":
      return [satir(m.kopyala), satir(hedef === "site" ? m.ekleyinSite : m.ekleyin), m.yayinla, m.sina];
    case "onceki":
      return [satir(m.paneleYazin, { ucAdlari: a.ucYeni ? yaz(m.ucAdlari) : a.uc }), m.yayinla, satir(m.silmeyin), m.sina];
    case "oncekiKaldi":
      return [
        // Kendi anahtarıyla bağlanan kasa (mağaza, yurt dışı) bu kartta görünmez: durumuna kasanın ekranından bakılır
        ...(hedef === "uzaktan" && kendiAnahtarli.length ? [satir(m.kendiAnahtarli, { kasalar: kendiAnahtarli.join(m.ve) })] : []),
        satir(a.oncekiYeni ? m.silinIkisi : m.silin),
        m.yayinla,
        m.sina,
      ];
    case "red":
      if (kind === "warning" && destek !== true) {
        return [satir(m.degistirmeyin), satir(m.dondurun), m.gunKapanmadan, m.sina, satir(m.sirayla, { hedef: dil === "tr" ? HEDEF_ADI[hedef] : a.yer, destek: m.destek })];
      }
      return [
        satir(m.kopyala),
        satir(m.oncekineYazin, { kalan: a.oncekiYeni ? yaz(m.kalan) : "", surer: destek === true ? m.surer : yaz(m.surerse) }),
        satir(m.panelinki),
        m.yayinla,
        m.sina,
        satir(m.sonraSilin),
      ];
  }
}

/**
 * Uyarılar (kart ve zil), uç başına en çok bir:
 * - geçerli sınamada reddeden ya da anahtarı olmayan uç: kasalardan biri güncel değerleri uyguladıysa ya da hiçbir kasa
 *   raporu yoksa (bilinmiyor) kırmızı, yalnız bekleyen kasalar varsa turuncu;
 * - panelin anahtarını yalnız önceki değer (`_ONCEKI`) olarak kabul eden uç: turuncu, panel güncellenmeli, `_ONCEKI`
 *   silinmemeli (silinirse kasalar kesilir);
 * - bütün kasalar güncel değerleri uyguladığı hâlde önceki anahtarı tanımlı uç: bilgi, silinmeli.
 * Sınanmamış, sınanamamış (ağ, beklenmeyen yanıt) ya da değerler sonradan değiştiyse uyarı yok. `kendiAnahtarli`: kendi
 * anahtarıyla bağlanan şubelerin adları (mağaza, yurt dışı); önceki anahtarı silmeden önce onların kasasına bakılır
 */
export function anahtarUyarilari(o: { state: AnahtarUyumu; surum: string; now: Date; env?: Env; kendiAnahtarli?: readonly string[]; dil?: Dil }): AnahtarUyarisi[] {
  const env = o.env ?? process.env;
  const dil = o.dil ?? VARSAYILAN_DIL;
  const m = asilposZilMetin(dil).anahtar.uyari;
  const s = gecerliSinama(o.state, o.surum);
  if (!s) return [];
  const { uygulayan, bekleyen } = kasalarinDurumu(o.state, o.surum, o.now);
  const kirmizi = uygulayan.length > 0 || bekleyen.length === 0;
  const hepsiUyguladi = uygulayan.length > 0 && bekleyen.length === 0;
  const out: AnahtarUyarisi[] = [];
  for (const hedef of HEDEFLER) {
    const r = s.sonuc[hedef];
    if (!r) continue;
    const { yaz } = yazan(hedef, env, dil);
    const uyari = (durum: UyariDurumu, kind: AnahtarUyarisi["kind"], title: string, text: string) =>
      out.push({ hedef, durum, kind, title: yaz(title), text: yaz(text), steps: adimlar(hedef, durum, kind, o.state.destek[hedef], env, o.kendiAnahtarli ?? [], dil), at: s.at });
    if (r.durum === "red" || r.durum === "kapali") {
      const kind = kirmizi ? "danger" : "warning";
      const title = r.durum === "kapali" ? m.tanimsiz : kind === "danger" ? m.eski : m.kabulEtmiyor;
      uyari(r.durum, kind, title, kind === "warning" ? m.gecince : r.durum === "kapali" ? m.tanimiyor : m.reddediyor);
    } else if (r.durum === "ok" && r.anahtar === "onceki") {
      uyari("onceki", "warning", m.panelEski, m.panelEskiGovde);
    } else if (hedefUyumlu(r) && r.oncekiTanimli === true && hepsiUyguladi) {
      uyari("oncekiKaldi", "info", m.kaldi, m.kaldiGovde);
    }
  }
  return out;
}

/** Zil satırının gövdesi: kısa metin ve adımlar tek paragrafta */
export function uyariGovdesi(u: AnahtarUyarisi): string {
  return `${u.text} ${u.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}`;
}
