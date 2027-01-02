/**
 * Mağaza sayımının bitişi ve onayının saf kuralları (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı): belgenin sürümüyle
 * eylem, "iki kez sayılmış olabilir" kuralı, geride kalan cihazın uyarısı, fark listesinin süzgeçleri ve özeti (onayın özeti
 * aynı işlevden: veri katmanı da onu kullanır), farkın para değeri (KP-24b; yalnız yöneticide hesaplanır), onay düğmesinin
 * etkinliği, cihazın görünen adı, veri katmanının doğal cümlesinin ekranın koduna çevrilmesi.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır.
 */

import { KASA_GECIKME_MS, KASA_UZADI_MS } from "./kasa-bekleme";
import { magazaHata, turkceHata } from "./hata-metin";
import { bosYon, maliyetGirilmis, maliyetTutari, yoneEkle, type DegerYonu } from "./maliyet-tutari";
import type { KasaStokDurumu } from "./stok-kasa";
import { gecis, type BelgeDurumu, type SayilmayanlarKarari } from "./stok-belgesi";

// ---------------------------------------------------------------- Belgenin sürümü

/**
 * Ekranın gördüğü sürüm belgeninkinden farklı (başka sekme, başka yetkili ya da kasa belgeyi değiştirdi): eylem yapılmaz. Çift
 * tıklama ve iki yetkilinin aynı anda onayı tek sonuç verir (ikincisi bunu alır)
 */
export const BELGE_DEGISTI = magazaHata.tr.belge.degisti;
/** Açılış sayımının onayında mağazada uygulanmış sayım bulundu: belge düz sayıma döndü, onaylanmadı (sayimiOnayla) */
export const ACILIS_DUZE_DONDU = magazaHata.tr.belge.duzeDondu;

/** Eylemin taşıdığı sürüm belgeninkiyle aynı mı (sürüm verilmediyse denetlenmez: eski çağıranlar) */
export function surumTutar(beklenen: number | null | undefined, gercek: number): boolean {
  return beklenen == null || beklenen === gercek;
}

// ---------------------------------------------------------------- İki kez sayılmış olabilir

export interface BolumOkutmasi {
  urunId: number;
  bolum: string | null;
  /** Deponun bölümü; varsa bölümü kimliği ayırır (adı arada değişebilir), yoksa serbest metin */
  bolumId?: number | null;
  /** Kimliği olan okutmada bölümün bugünkü adı; `bolum` okutulduğu günkü addır */
  bolumAdi?: string | null;
  cihaz: string;
}

/**
 * Bölüm etiketinin karşılaştırılan hali: boşluklar sadeleşir, büyük-küçük harf ayrılmaz ("Raf 3" = " raf  3"). Türkçe I'lar tek
 * harfe düşer: telefon klavyesi ilk harfi büyütür ("İç Raf" = "iç raf" = "IÇ RAF"); küçültme büyük İ'yi i + birleşik nokta
 * (U+0307) yapar, i'nin üstündeki o nokta silinir (başka harfin noktası kalır) ve noktasız ı da i sayılır
 */
export function bolumAnahtari(bolum: string | null | undefined): string | null {
  const s = (bolum ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en")
    .replace(/i\u0307/g, "i")
    .replace(/ı/g, "i");
  return s || null;
}

/**
 * "İki kez sayılmış olabilir": aynı bölümde aynı ürün iki ya da daha çok ayrı cihazdan okutulmuş (iki kişi aynı rafı saymış
 * olabilir). Girdi geri alınmamış okutmalardır (geri alınan ve geri alan olay girmez). Bölümü yazılmamış okutma bu kurala girmez:
 * hangi rafta okutulduğu bilinmez, aynı ürün mağazanın iki yerinde durabilir. Kimliksiz okutmanın (eski sayfa, çevrimdışı telefon)
 * adı, o ürünün okutulduğu bölümlerden yalnız birinin adıysa o bölümdür. Ürün kimlikleri artan sırada
 */
export function ikiKezSayilmisOlabilir(okutmalar: readonly BolumOkutmasi[]): number[] {
  const cihazlar = new Map<string, Set<string>>();
  const supheli = new Set<number>();
  /** Ürün ve bölüm adı → o adla okutulan ya da bugün o adı taşıyan bölümler */
  const adiyla = new Map<string, Set<number>>();
  for (const o of okutmalar) {
    if (o.bolumId == null) continue;
    for (const ad of [bolumAnahtari(o.bolum), bolumAnahtari(o.bolumAdi)]) {
      if (!ad) continue;
      const k = `${o.urunId}\u0000${ad}`;
      adiyla.set(k, (adiyla.get(k) ?? new Set<number>()).add(o.bolumId));
    }
  }
  for (const o of okutmalar) {
    const ad = bolumAnahtari(o.bolum);
    const bolumler = o.bolumId == null && ad ? adiyla.get(`${o.urunId}\u0000${ad}`) : null;
    const bolumId = o.bolumId ?? (bolumler?.size === 1 ? [...bolumler][0] : null);
    const b = bolumId === null ? ad : `\u0000${bolumId}`;
    if (!b) continue;
    const k = `${o.urunId}\u0000${b}`;
    const s = cihazlar.get(k) ?? new Set<string>();
    s.add(o.cihaz);
    cihazlar.set(k, s);
    if (s.size > 1) supheli.add(o.urunId);
  }
  return [...supheli].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- Geride kalan cihaz (Bitir'in uyarısı)

export interface SayimCihazi {
  cihaz: string;
  cihazAdi: string | null;
  /** Okutan hesap (kasadan gelende boş) */
  kisiId: number | null;
  kisi: string | null;
  /** Bu cihazdan bu kişinin yazılmış okutma sayısı */
  okutma: number;
  /** Son gönderimin (temas) anı, panelin saatiyle */
  sonTemas: string | null;
  /** Telefonun son gönderiminde bildirdiği, kuyruğunda kalan okutma (boş: bildirmedi) */
  kuyrukta: number | null;
}

/**
 * Dosyadan açılış sayımının (KP-48c) "cihazı": `dosya:<dosyanın sha256'sının ilk 16 hanesi>`. Telefonun cihaz kimliği bu
 * biçimi alamaz (okutma şeması); kişisi dosyayı yükleyen, adı dosyanın adı
 */
export const DOSYA_CIHAZ_ONEKI = "dosya:";
/** Baştan sayılacak ürünün eski okutmalarını geri alan olayların "cihazı" (`yeniden:<belge>`): telefon değildir, listede görünmez */
export const YENIDEN_CIHAZ_ONEKI = "yeniden:";
/** Bir kısmı doğru ürüne geçerken bölünen okutmayı geri alan olayın "cihazı" (`duzeltme:<belge>`): telefon değildir, listede görünmez */
export const DUZELTME_CIHAZ_ONEKI = "duzeltme:";

/** Cihaz bir dosya mı: Bitir'in "geride kalan cihaz" uyarısına girmez, listede dosya adıyla görünür */
export function dosyaCihaziMi(cihaz: string | null | undefined): boolean {
  return typeof cihaz === "string" && cihaz.startsWith(DOSYA_CIHAZ_ONEKI) && /^[0-9a-f]{16}$/.test(cihaz.slice(DOSYA_CIHAZ_ONEKI.length));
}

/** "Son birkaç dakika": bu süre içinde gönderen cihaz hâlâ okutuyor olabilir */
export const GERIDE_KALAN_MS = 5 * 60_000;

export type GeridekiNeden = "bekleyen" | "yeni";

/**
 * Bitir'den önce uyarılacak cihazlar: bu ekranın cihazı (ve bu kişi) dışında, kuyruğunda gönderilmemiş okutma bildiren ya da son
 * birkaç dakikada gönderen cihaz. Uyarı Bitir'i engellemez (geç gelen okutma kuralı belgeyi kasaya geri döndürür); açıkça
 * onaylatır. `simdi` panelin saati (telefonun saati yanlış olabilir). Dosyadan yüklenen sayım (KP-48c) cihaz sayılmaz: dosya
 * yüklenince biter, kuyruğu yoktur
 */
export function geridekiCihazlar(
  cihazlar: readonly SayimCihazi[],
  o: { cihaz: string | null; kisiId: number | null; simdi: string | number | Date; esikMs?: number },
): (SayimCihazi & { neden: GeridekiNeden })[] {
  const simdi = new Date(o.simdi).getTime();
  const esik = o.esikMs ?? GERIDE_KALAN_MS;
  const out: (SayimCihazi & { neden: GeridekiNeden })[] = [];
  for (const c of cihazlar) {
    if ((c.cihaz === o.cihaz && c.kisiId === o.kisiId) || dosyaCihaziMi(c.cihaz)) continue;
    if ((c.kuyrukta ?? 0) > 0) {
      out.push({ ...c, neden: "bekleyen" });
      continue;
    }
    const an = c.sonTemas ? new Date(c.sonTemas).getTime() : Number.NaN;
    if (Number.isFinite(an) && Number.isFinite(simdi) && simdi - an <= esik) out.push({ ...c, neden: "yeni" });
  }
  return out;
}

// ---------------------------------------------------------------- Cihazın görünen adı

/**
 * Telefonun bildirdiği ya da tarayıcısından çıkan model adı ("TC21", "SM-A515F"); bulunamazsa sistemin adı (Android, iPhone,
 * Windows). Chrome'un kısaltılmış tanıtımı modeli "K" yazar: o ad sayılmaz. En çok 40 karakter
 */
export function cihazAdiOf(tanitim: string | null | undefined, model?: string | null): string | null {
  const temiz = (s: string | null | undefined) => (s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40);
  const m = temiz(model);
  if (m && m !== "K") return m;
  const ua = tanitim ?? "";
  const android = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\s*[;)]/.exec(ua);
  if (android) {
    const ad = temiz(android[1]);
    if (ad && ad !== "K" && !/^(wv|Linux|U|[a-z]{2}(-[A-Z]{2})?)$/.test(ad)) return ad;
    return "Android";
  }
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Windows/.test(ua)) return "Windows";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Linux/.test(ua)) return "Linux";
  return null;
}

/**
 * Cihazın listedeki adı: kasa "Kasa", telefon model adı ve kimliğinin son dört karakteri (aynı model iki telefon ayrılır),
 * dosya (KP-48c) "Dosya: stok.xlsx" (`dosyaAdi` verilmezse yalnız dosyanın adı)
 */
export function cihazEtiketi(c: Pick<SayimCihazi, "cihaz" | "cihazAdi">, kasaAdi: string, telefonAdi: string, dosyaAdi?: (ad: string) => string): string {
  if (c.cihaz.startsWith("kasa:")) return kasaAdi;
  if (dosyaCihaziMi(c.cihaz)) return dosyaAdi ? dosyaAdi(c.cihazAdi ?? "") : (c.cihazAdi ?? "");
  return `${c.cihazAdi || telefonAdi} · ${c.cihaz.slice(-4).toUpperCase()}`;
}

/** Okutmaları telefondan mı geldi: kasada ve dosyadan sayılan değil */
export function telefonMu(cihaz: string): boolean {
  return !cihaz.startsWith("kasa:") && !dosyaCihaziMi(cihaz);
}

/**
 * Kasaya giden ya da kasada hesaplanan belge ne zamandır bekliyor: süre notu, gecikmişse nedeni de. Açık kasa belgeyi birkaç
 * saniyede alır, eski sürümlü kasa en geç 10 dakikada
 */
export function kasaBeklemesi(an: string | null | undefined, simdi: number = Date.now()): "olagan" | "uzadi" | "gecikti" | null {
  const t = an ? Date.parse(an) : Number.NaN;
  if (Number.isNaN(t)) return null;
  return simdi - t > KASA_GECIKME_MS ? "gecikti" : simdi - t > KASA_UZADI_MS ? "uzadi" : "olagan";
}

/** Pencerelerde adıyla yazılan bilinmeyen kod en çok bu kadar; kalanı sayısıyla */
export const BILINMEYEN_KOD_EN_COK = 5;
/** Belgenin katalogda karşılığı olmayan kodları: ilk birkaçı ve hepsinin sayısı */
export interface BilinmeyenKodlar {
  kodlar: string[];
  sayi: number;
}
/** Kod listesinden pencerenin satırı; bilinmeyen kod yoksa null */
export function bilinmeyenKodOzeti(kodlar: readonly string[]): BilinmeyenKodlar | null {
  return kodlar.length ? { kodlar: kodlar.slice(0, BILINMEYEN_KOD_EN_COK), sayi: kodlar.length } : null;
}

// ---------------------------------------------------------------- Fark listesi

/** Fark listesinin süzgeçleri: hepsi, fark olan, stoğu azalan, önce sayılıp artan, kasanın farkını göndermediği, sayılırken hareketi olup tutmayan, sayılmayan, iki kez sayılmış olabilir, bilinmeyen barkod, kasada yok, uygulanmayan */
export const FARK_SUZGECLERI = ["hepsi", "fark", "azalan", "artan", "hesapsiz", "karisik", "sayilmayan", "iki_kez", "bilinmeyen", "kasada_yok", "uygulanmadi"] as const;
export type FarkSuzgeci = (typeof FARK_SUZGECLERI)[number];
/**
 * Bilinmeyen barkodun ürününü şimdi eklemek sayımda ne yapar. `acik`: okutma kendiliğinden eşleşir; `toplanir`: onaylanmış sayım
 * değişmez, adedi önceki sayımların toplamasıyla stoğa alınır; `yazildi`: onaylanmış, toplamada da seçilmez; `stoksuz`: sayım
 * stoğa yazılmadı (iptal, geri çekilmiş, deneme)
 */
export type BilinmeyenHali = "acik" | "toplanir" | "yazildi" | "stoksuz_toplanir" | "stoksuz";
/** Yalnız onay bekleyen sayımda, satırı varken gösterilen süzgeçler (./onay-noktalari.ts); yoksa sayıda anahtarları da yok */
export const NOKTA_SUZGECLERI = ["azalan", "artan", "hesapsiz", "karisik"] as const satisfies readonly FarkSuzgeci[];
export type NoktaSuzgeci = (typeof NOKTA_SUZGECLERI)[number];
export type SuzgecSayilari = Record<Exclude<FarkSuzgeci, NoktaSuzgeci>, number> & Partial<Record<NoktaSuzgeci, number>>;

export function noktaSuzgeciMi(x: FarkSuzgeci): x is NoktaSuzgeci {
  return (NOKTA_SUZGECLERI as readonly FarkSuzgeci[]).includes(x);
}

export function farkSuzgeciOku(v: unknown): FarkSuzgeci {
  return typeof v === "string" && (FARK_SUZGECLERI as readonly string[]).includes(v) ? (v as FarkSuzgeci) : "hepsi";
}

/** Sayfa boyu: 12.000 satırlık sayımda da telefonun çizdiği sunucuda süzülmüş en çok bu kadar satır */
export const FARK_SAYFA_BOYU = 50;
/** Aramanın en uzun metni */
export const FARK_ARAMA_EN_COK = 80;

export function sayfaOku(v: unknown): number {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : typeof v === "number" ? Math.trunc(v) : 1;
  return Math.min(100_000, Math.max(1, Number.isFinite(n) ? n : 1));
}

export function aramaOku(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, FARK_ARAMA_EN_COK) : "";
}

/** Belgenin satırının onaya ilişkin alanları (kasanın sonucundan) */
export interface OnaySatiri {
  sayilmadi: boolean;
  kasadaYok: boolean;
  karar: string | null;
  fark: number | null;
  beklenen: number | null;
}

/** Satır onayla stoğa yazılır mı: sayılmış, kasada karşılığı olan, reddedilmemiş */
export function onayaGirer(x: OnaySatiri): boolean {
  return !x.sayilmadi && !x.kasadaYok && x.karar !== "ret";
}

/**
 * Sayılmayan satır Sıfırla'da sıfırlanır mı: kasanın sıfırlama listesiyle aynı kural (src/server/perakende/stok-kasa-cikti.ts):
 * sayılmamış ve reddedilmemiş. Reddedilen (`ret`) sayılmayan satır ne sayılmayanlara ne sıfırlanacaklara sayılır (KP-24b)
 */
export function sifirlamayaGirer(x: Pick<OnaySatiri, "sayilmadi" | "karar">): boolean {
  return x.sayilmadi && x.karar !== "ret";
}

/**
 * "Sıfırla"nın sayılmayan üründen sileceği adet. Bitişten sonra belgeyle çıkan mal silinmez, onu belge düşer: satırın `fark`ı onsuz
 * yazılır (src/server/perakende/sayim-belgeleri.ts `sifirlamaRakamlari`)
 */
export function silinecekAdet(x: Pick<OnaySatiri, "fark" | "beklenen">): number {
  const beklenen = Math.max(0, x.beklenen ?? 0);
  return x.fark === null ? beklenen : Math.min(beklenen, Math.max(0, 0 - x.fark));
}

/** "Sıfırla" sayılmayan ürünün stoğunu değiştirir mi: sıfırın altındaki de sıfıra çıkar; hepsi belgeyle çıkmış ya da stoğu 0 olan değişmez */
export function sifirlaDegistirir(x: OnaySatiri): boolean {
  return sifirlamayaGirer(x) && (x.fark ?? 0 - (x.beklenen ?? 0)) !== 0;
}

/**
 * Sayılmış satır var ve HEPSİ "kasada yok": kasa ürünleri çekmeden bitirilen sayım (ilk gün açılmadan ya da yeni ürünler
 * gitmeden). Sayılan hiçbir adet yazılmaz; ilk sayımda açılış hakkı boşa gider, sonrakinde Sıfırla yalnız sayılmayanları
 * sıfırlardı: mağazanın her sayımında onaylanmaz (`onayDugmesiEtkin`, sunucuda `sayimiOnayla`), sayım yeniden açılır
 */
export function hicbiriKasadaYok(satirlar: readonly Pick<OnaySatiri, "sayilmadi" | "kasadaYok">[]): boolean {
  let sayilan = 0;
  for (const x of satirlar) {
    if (x.sayilmadi) continue;
    if (!x.kasadaYok) return false;
    sayilan++;
  }
  return sayilan > 0;
}

export interface FarkOzeti {
  /** Onaya giren ve farkı sıfır olmayan ürün */
  farkOlan: number;
  /** Eksik ve fazla adet toplamı (eksik artı sayı olarak) */
  eksik: number;
  fazla: number;
  /**
   * Sayılmayan ürün (kasanın sonucunda kapsamda olup sayılmamış, reddedilmemiş: `sifirlamayaGirer`) ve Sıfırla'nın onlardan
   * sileceği adet (`silinecekAdet`)
   */
  sayilmayan: number;
  sayilmayanBeklenen: number;
  /** Sıfırla seçilirse stoğu değişecek sayılmayan ürün (`sifirlaDegistirir`) */
  sifirlaDegisen: number;
  kasadaYok: number;
  /** Onaylanınca stoğu değişecek ürün: farkı olanlar ve (Sıfırla seçildiyse) `sifirlaDegisen` */
  degisecek: number;
  /** Sıfırla seçildiyse sıfırlanacak ürün */
  sifirlanacak: number;
}

/**
 * Fark listesinin ve onay penceresinin özeti. Veri katmanının onayı (sayimiOnayla) işlem geçmişine aynı sayıları yazar: ekran ile
 * kayıt aynı kuraldan
 */
export function farkOzeti(satirlar: readonly OnaySatiri[], karar?: SayilmayanlarKarari | null): FarkOzeti {
  let farkOlan = 0;
  let eksik = 0;
  let fazla = 0;
  let sayilmayan = 0;
  let sayilmayanBeklenen = 0;
  let sifirlaDegisen = 0;
  let kasadaYok = 0;
  for (const x of satirlar) {
    if (x.kasadaYok) kasadaYok++;
    if (x.sayilmadi) {
      if (!sifirlamayaGirer(x)) continue;
      sayilmayan++;
      sayilmayanBeklenen += silinecekAdet(x);
      if (sifirlaDegistirir(x)) sifirlaDegisen++;
      continue;
    }
    if (!onayaGirer(x)) continue;
    const f = x.fark ?? 0;
    if (f === 0) continue;
    farkOlan++;
    if (f < 0) eksik -= f;
    else fazla += f;
  }
  return { farkOlan, eksik, fazla, sayilmayan, sayilmayanBeklenen, sifirlaDegisen, kasadaYok, ...kararlaDegisen({ farkOlan, sifirlaDegisen }, karar) };
}

/** Onayın kararıyla değişecek ve sıfırlanacak ürün (onay penceresi özetten hesaplar; farkOzeti de bundan) */
export function kararlaDegisen(oz: { farkOlan: number; sifirlaDegisen: number }, karar?: SayilmayanlarKarari | null): { degisecek: number; sifirlanacak: number } {
  const sifirlanacak = karar === "sifirla" ? oz.sifirlaDegisen : 0;
  return { degisecek: oz.farkOlan + sifirlanacak, sifirlanacak };
}

// ---------------------------------------------------------------- Farkın para değeri (KP-24b; yalnız yönetici)

/**
 * Satırın farkının para değeri: `tutar` alt birimde ve işaretli (eksik eksi, fazla artı); `maliyetsiz` değere girmesi gereken
 * ama alış maliyeti girilmemiş; `yok` değere girmez (sayılmadı, kasada yok, reddedildi ya da fark bilinmiyor)
 */
export type FarkSatirDegeri = { tur: "tutar"; tutar: number } | { tur: "maliyetsiz" } | { tur: "yok" };

/**
 * Farkın para değeri (alt birimde; bugünkü alış maliyetiyle). Fark tarafı `farkOzeti`'nin satırlarından (onaya giren, farkı
 * sıfır olmayan); sıfırlanacak tarafı reddedilmemiş sayılmayanlardan (`sifirlamayaGirer`; Sıfırla seçilirse düşen Σ `silinecekAdet`; ekran kararı bilmeden
 * ikisini birden alır). Maliyetsiz sayıları AYRI: fark tarafında ve sıfırlanacaklarda (bir ürün ikisinde birden olmaz)
 */
export interface FarkDegeri {
  /** Σ (−fark) × maliyet, fark < 0 (artı sayı) */
  eksik: number;
  /** Σ fark × maliyet, fark > 0 */
  fazla: number;
  /** fazla − eksik */
  net: number;
  /** Fark tarafında alış maliyeti girilmemiş ürün (değere katılmadı) */
  maliyetsiz: number;
  /** Sıfırla seçilirse sıfırlanacakların değeri: Σ `silinecekAdet` × maliyet (kayıp; artı sayı) */
  sifirlanacak: number;
  /** Sıfırlanacaklarda (silinecek adedi olan) alış maliyeti girilmemiş ürün */
  sifirlanacakMaliyetsiz: number;
  /** Değerlerin arkasındaki ürün ve adet: hiçbirinin maliyeti yoksa değer 0 değil, hesaplanamaz (degerBilinmez) */
  yonler: { eksik: DegerYonu; fazla: DegerYonu; sifirlanacak: DegerYonu };
}

/**
 * Satırın değeri (fark listesinin satırı). Kural Stok özeti'yle aynı (src/lib/perakende/maliyet-tutari.ts): farkı 0 olan satır 0
 * (maliyet gerekmez), maliyeti boş satır `maliyetsiz`, yuvarlama satırda ve eksikte de artı miktarla (simetrik)
 */
export function farkSatirDegeri(x: OnaySatiri, maliyet: number | null | undefined): FarkSatirDegeri {
  if (x.sayilmadi || !onayaGirer(x) || x.fark == null || !Number.isFinite(x.fark)) return { tur: "yok" };
  if (x.fark === 0) return { tur: "tutar", tutar: 0 };
  if (!maliyetGirilmis(maliyet)) return { tur: "maliyetsiz" };
  const t = maliyetTutari(Math.abs(x.fark), maliyet);
  return { tur: "tutar", tutar: x.fark < 0 ? 0 - t : t };
}

/** Belgenin bütün satırlarından farkın değeri (sayfadan değil). `maliyet` ürünün bugünkü alış maliyeti (alt birimde) */
export function farkDegeri(satirlar: readonly (OnaySatiri & { maliyet?: number | null })[]): FarkDegeri {
  let eksik = 0;
  let fazla = 0;
  let sifirlanacak = 0;
  const yonler: FarkDegeri["yonler"] = { eksik: bosYon(), fazla: bosYon(), sifirlanacak: bosYon() };
  for (const x of satirlar) {
    if (x.sayilmadi) {
      if (!sifirlamayaGirer(x)) continue;
      const q = silinecekAdet(x);
      if (!(q > 0)) continue;
      if (maliyetGirilmis(x.maliyet)) sifirlanacak += maliyetTutari(q, x.maliyet);
      yoneEkle(yonler.sifirlanacak, q, maliyetGirilmis(x.maliyet));
      continue;
    }
    const d = farkSatirDegeri(x, x.maliyet);
    if (d.tur === "yok" || !x.fark) continue;
    yoneEkle(x.fark < 0 ? yonler.eksik : yonler.fazla, x.fark, d.tur === "tutar");
    if (d.tur === "maliyetsiz") continue;
    if (d.tutar < 0) eksik -= d.tutar;
    else fazla += d.tutar;
  }
  return { eksik, fazla, net: fazla - eksik, maliyetsiz: yonler.eksik.maliyetsizUrun + yonler.fazla.maliyetsizUrun, sifirlanacak, sifirlanacakMaliyetsiz: yonler.sifirlanacak.maliyetsizUrun, yonler };
}

/**
 * Sıfırla seçiliyken onay penceresinin "sıfırlama dahil net" değeri: fazla − eksik − sıfırlanacakların değeri. "Net değer"
 * (`FarkDegeri.net`) yalnız farktır; işlem geçmişinin "net"i ise Sıfırla'da sayılmayanların beklenenini de eksiye katar. Pencere
 * ikisini ayrı satırda gösterir ki Sıfırla'daki gerçek kayıp net'in artısında gizlenmesin
 */
export function sifirlamaDahilNet(d: Pick<FarkDegeri, "net" | "sifirlanacak">): number {
  return d.net - d.sifirlanacak;
}

/** Onay penceresinde maliyetsiz ürün: fark tarafındakiler ve (Sıfırla seçildiyse) sıfırlanacaklardakiler */
export function penceredeMaliyetsiz(d: Pick<FarkDegeri, "maliyetsiz" | "sifirlanacakMaliyetsiz">, karar: SayilmayanlarKarari | null | undefined): number {
  return d.maliyetsiz + (karar === "sifirla" ? d.sifirlanacakMaliyetsiz : 0);
}

/** Aynı ürünlerin adedi */
export function penceredeMaliyetsizAdet(d: Pick<FarkDegeri, "yonler">, karar: SayilmayanlarKarari | null | undefined): number {
  const y = d.yonler;
  return y.eksik.maliyetsizAdet + y.fazla.maliyetsizAdet + (karar === "sifirla" ? y.sifirlanacak.maliyetsizAdet : 0);
}

/**
 * Sayılmayanlar kararı ekranda sorulur mu: kasanın sonucunda sayılmayan ürün varsa evet (varsayılan yok). Hiç yoksa seçim stoğu
 * değiştirmez; ekran soru sormaz ve "Değiştirme" gönderir (sunucu kararı her onayda ister)
 */
export function kararGerekli(sayilmayan: number): boolean {
  return sayilmayan > 0;
}

/** Onay düğmesi etkin mi: belge incelemede, iş sürmüyor, sayılanların kasada karşılığı var ve sayılmayan varsa karar seçilmiş */
export function onayDugmesiEtkin(o: { durum: string; sayilmayan: number; karar: SayilmayanlarKarari | null; bekliyor?: boolean; hicbiriKasadaYok?: boolean }): boolean {
  if (o.durum !== "incelemede" || o.bekliyor || o.hicbiriKasadaYok) return false;
  return !kararGerekli(o.sayilmayan) || o.karar === "degistirme" || o.karar === "sifirla";
}

/** Onayda gönderilecek karar: seçim gerekmiyorsa "Değiştirme", gerekiyorsa seçilen (seçilmediyse null: gönderilmez) */
export function gonderilecekKarar(sayilmayan: number, karar: SayilmayanlarKarari | null): SayilmayanlarKarari | null {
  return kararGerekli(sayilmayan) ? karar : "degistirme";
}

// ---------------------------------------------------------------- Yetkilinin eylemleri

export type YetkiliEylem = "devam" | "iptal" | "geri_cek";

/** Yetkilinin (`stok.onay`) durumda yapabileceği eylemler (sıra: devam, iptal, geri çek); kural belgenin geçişlerinden (GECISLER) */
export function sayimEylemleriOf(durum: BelgeDurumu): YetkiliEylem[] {
  return (["devam", "iptal", "geri_cek"] as const).filter((e) => gecis(e, "sayim", durum).ok);
}

// ---------------------------------------------------------------- Veri katmanının cümlesi → ekranın kodu

/**
 * Ekranın gösterdiği hata kodları (metni şubenin dilinde: sayim-onay-metin.ts). Veri katmanı Türkçe doğal cümle döner; İngilizce
 * mağazada aynı anlam kodla gösterilir. Tanınmayan cümle `genel` (Türkçe ekranda cümlenin kendisi gösterilir)
 */
export type SayimEylemHatasi =
  | { kod: "belge_degisti" }
  | { kod: "okutma_yok" }
  | { kod: "cok_satir" }
  | { kod: "kesirli"; ad: string }
  | { kod: "kasaya_sigmaz" }
  | { kod: "karar_yok" }
  | { kod: "sifirla_olmaz" }
  | { kod: "bakilmadi" }
  | { kod: "belge_yaniti" }
  | { kod: "belge_kasada" }
  | { kod: "hareket_degisti" }
  | { kod: "zaten_bitti" }
  | { kod: "zaten_onaylandi" }
  | { kod: "kasada_hesaplaniyor" }
  | { kod: "uygulandi" }
  | { kod: "iptal_edilmis" }
  | { kod: "geri_cekilmis" }
  | { kod: "neden_kisa" }
  | { kod: "neden_uzun" }
  | { kod: "yetki_yok" }
  | { kod: "belge_yok" }
  | { kod: "sube_kapali" }
  | { kod: "acilis_olmaz" }
  | { kod: "acilis_duze_dondu" }
  | { kod: "genel"; metin: string };

export function sayimEylemHatasi(metin: string): SayimEylemHatasi {
  const m = turkceHata(metin);
  if (m === BELGE_DEGISTI) return { kod: "belge_degisti" };
  if (m === ACILIS_DUZE_DONDU) return { kod: "acilis_duze_dondu" };
  if (m === magazaHata.tr.belge.onay.bakilmadi) return { kod: "bakilmadi" };
  if (m === magazaHata.tr.belge.onay.belgeYaniti) return { kod: "belge_yaniti" };
  if (m === magazaHata.tr.belge.onay.belgeKasada) return { kod: "belge_kasada" };
  if (m === magazaHata.tr.belge.onay.hareketDegisti) return { kod: "hareket_degisti" };
  // Açılış sayımına çevirmenin retleri (acilisaCevirmeHatasi, ACILIS_UYGULANMIS)
  if (/açılış sayımı|^Açılış sayımı (yalnız Mağaza|tam)/.test(m)) return { kod: "acilis_olmaz" };
  if (/okutulmuş ürün yok/.test(m)) return { kod: "okutma_yok" };
  const kesirli = /adetle sayılmayan ürün var \((.*)\)/.exec(m);
  if (kesirli) return { kod: "kesirli", ad: kesirli[1] };
  // dil-sabit: Türkçe cümle koda çevrilir (turkceHata)
  if (/kasaya tek parça gidemeyecek/.test(m)) return m.startsWith("Sıfırla") ? { kod: "sifirla_olmaz" } : { kod: "kasaya_sigmaz" };
  // dil-sabit: Türkçe cümle koda çevrilir (turkceHata)
  if (m.startsWith("Sıfırla seçilemez")) return { kod: "sifirla_olmaz" };
  if (/(ürünü|satırı) aşıyor/.test(m)) return { kod: "cok_satir" };
  if (/Sayılmayan ürünler için seçim yapın/.test(m)) return { kod: "karar_yok" };
  if (/zaten bitirildi|zaten sürüyor|: bitirilemez/.test(m)) return { kod: "zaten_bitti" };
  if (/zaten onaylandı|onaylandı: (saymaya devam|iptal)/.test(m)) return { kod: "zaten_onaylandi" };
  if (/kasada hesaplanıyor|henüz bitirilmedi|henüz onaylanmadı/.test(m)) return { kod: "kasada_hesaplaniyor" };
  if (/kasada uygulandı/.test(m)) return { kod: "uygulandi" };
  if (/iptal edilmiş/.test(m)) return { kod: "iptal_edilmis" };
  if (/geri çekilmiş/.test(m)) return { kod: "geri_cekilmis" };
  if (/Nedenini yazın/.test(m)) return { kod: "neden_kisa" };
  if (/^Neden en çok/.test(m)) return { kod: "neden_uzun" };
  if (/yalnız yönetici ve müdür|yalnız yönetici, müdür ve personel|Hesabınızda şube yok/.test(m)) return { kod: "yetki_yok" };
  if (m === magazaHata.tr.belge.yok || m === magazaHata.tr.belge.sec) return { kod: "belge_yok" };
  if (/Kapalı şubede/.test(m)) return { kod: "sube_kapali" };
  return { kod: "genel", metin: m };
}

/** Kasanın stok desteği uyarısının cümlesi → durumu (veri katmanı cümle döner; ekran şubenin dilinde gösterir) */
export function kasaUyarisiDurumu(uyari: string | null | undefined, metinler: Readonly<Record<Exclude<KasaStokDurumu, "destekliyor">, string>>): KasaStokDurumu {
  if (!uyari) return "destekliyor";
  for (const [d, t] of Object.entries(metinler)) if (t === uyari) return d as KasaStokDurumu;
  return "bilinmiyor";
}

/** Bekletmeyen durum: kasanın son "bekliyor" bildiriminin nedenleri (sözleşme › Bildirimler) */
export const KASA_BEKLEME_NEDENLERI = ["urun_yok", "depo_yok", "onceki_belge", "seviye", "bicim", "yeniden_hesap", "egitim_degisti"] as const;
