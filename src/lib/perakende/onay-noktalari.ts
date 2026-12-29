/**
 * Sayım onaylanmadan önce bakılacaklar (docs/MAGAZA-STOK.md › Onaylamadan önce bakın): hangi nokta belgede var, hangisi
 * onaylayanın işaretini ister. Onay ekranı da sunucunun onayı da bu kurallardan okur.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Okuyan src/server/perakende/onay-noktalari.ts;
 * metinler ./onay-noktalari-metin.ts.
 */

import { kasayiBekleyen, type SonrakiBelge } from "./sayim-belgeleri";
import { onayaGirer, sifirlaDegistirir, sifirlamayaGirer, silinecekAdet, type OnaySatiri, type SayimCihazi } from "./sayim-onay";
import type { BelgeTuru, SayilmayanlarKarari } from "./stok-belgesi";

/** Onaylayanın işaretlediği noktalar. İşaret belgenin sürümüne aittir: belge değişince yeniden istenir */
export const ONAY_ISARETLERI = ["azalan", "bilinmeyen", "kasada_yok", "hesapsiz", "karisik", "sifirla", "telefon"] as const;
export type OnayIsareti = (typeof ONAY_ISARETLERI)[number];

/** Ürünün stoğa daha önce girdiği uygulanmış belge: sayıldığı sayım ya da geldiği mal kabul, transfer */
export interface OncekiKayit {
  id: number;
  tur: "sayim" | "mal_kabul" | "transfer";
  adet: number;
  /** Sayımın bittiği, belgenin tamamlandığı an */
  an: string;
  /** Yalnız belge bu sayımınkinden başka bir yerdeyse: deponun adı, Mağaza'da null */
  yer?: string | null;
}

export interface OnayNoktalari {
  /** Sayılan ürünler okutulduktan sonra tamamlanan mal belgeleri: "Bu mal sayılan adetlerin içinde mi?" (./sayim-belgeleri.ts). Yanıtlanmadan onaylanmaz */
  sonraki?: SonrakiBelge[];
  /** Stoğu onayla azalacak, daha önce sayılmış ya da belgeyle gelmiş ürün; `adet`: düşecek adet */
  azalan?: { urun: number; adet: number };
  /** Bu yerde daha önce sayılmış, stoğu onayla artacak ürün (bilgi) */
  artan?: { urun: number };
  /** Katalogda olmayan barkodlar: adetleri stoğa girmez */
  bilinmeyen?: { kod: number; adet: number };
  /** Sayılan ama kasanın henüz tanımadığı ürün: adedi yazılmaz. Hiçbiri kasada yoksa onay zaten kapalı (`hicbiriKasadaYok`) */
  kasadaYok?: { urun: number };
  /** Sayılan ama kasanın sonucunda hiç geçmeyen ürün (kasadaki birimi metre ya da kilo): farkı yok, adedi yazılmaz */
  hesapsiz?: { urun: number };
  /** Bölümlere ayrılmış deponun tam sayımında, sayılırken gelen ya da çıkan malla rakamı tutmayan ürün: sayımın dışında kalır (./tam-sayim.ts) */
  karisik?: { urun: number };
  /**
   * "Sıfırla" seçilirse: stoğu silinecek sayılmayan ürün ve adet, daha önce sayıldıkları sayımlarla (her ürün son sayımında; en
   * çok `SIFIRLA_SAYIM_EN_COK`, çok ürünlüden aza). Bu nokta ve işareti yalnız Sıfırla'da
   */
  sifirla?: { urun: number; adet: number; sayimlar: { id: number; urun: number; yer?: string | null }[] };
  /** Sayılmayan ürünün bitişten sonra çıktığı bir belgeyi kasa henüz uygulamadı: yalnız Sıfırla onu bekler */
  sifirlaBekler?: true;
  /** Son bildiriminde gönderilmemiş okutması olan telefonlar. Panel yalnız telefonun son bildirdiğini bilir */
  telefon?: BekleyenTelefon[];
  /** Bu yerin kasayı bekleyen onaylı belgeleri: kasa uygulayınca beklenen sayılar değişebilir (bilgi). En çok `YOLDA_BELGE_EN_COK` bağlantı */
  yolda?: YoldakiBelgeler;
}

export interface YoldakiBelgeler {
  sayi: number;
  belgeler: { id: number; tur: BelgeTuru }[];
}
export const YOLDA_BELGE_EN_COK = 5;

/**
 * Bitir penceresinin noktaları: sayım sürerken, yalnız onaylayana. Kasa farkı henüz hesaplamadı: stok kasanın son bildirdiği
 * (`an`), sayılan o ana dek okutulan. Bilinmeyen barkod ve telefonda bekleyen okutma pencerede zaten yazar; "kasada yok" ve
 * "Sıfırla" kasanın sonucu gelmeden bilinmez
 */
export interface BitirNoktalari {
  azalan?: { urun: number; adet: number; ornekler: AzalanOrnegi[] };
  artan?: { urun: number };
  yolda?: YoldakiBelgeler;
  /** Kasanın stok bildiriminin anı; bildirim yoksa null (azalan ve artan söylenmez) */
  an: string | null;
}
/** En çok azalandan aza, en çok `BITIR_ORNEK_EN_COK` */
export interface AzalanOrnegi {
  ad: string;
  stok: number;
  sayilan: number;
  onceki: OncekiKayit;
}
export const BITIR_ORNEK_EN_COK = 5;

export type BekleyenTelefon = Pick<SayimCihazi, "cihaz" | "cihazAdi" | "kisi"> & { kuyrukta: number; sonTemas: string };

export const SIFIRLA_SAYIM_EN_COK = 5;

export interface OnayBulgulari {
  /** Söylenecek nokta yoksa null */
  noktalar: OnayNoktalari | null;
  /** Fark listesinin süzgeçlerindeki ürünler ("Stok azalıyor", "Önce sayılmış, artıyor", "Kasa hesaplamadı", "Sayılırken hareket olmuş") */
  azalanlar: number[];
  artanlar: number[];
  hesapsizlar: number[];
  karisiklar: number[];
}

type Satir = OnaySatiri & { urunId: number };

/**
 * Onayla stoğu azalır mı: kasanın bulduğu fark eksi. Sıfırın altındaki stoğu düzelten sayım azaltmaz; kasada olmayan ve
 * reddedilen satır stoğa yazılmaz
 */
export function stokAzalir(x: OnaySatiri): boolean {
  return onayaGirer(x) && (x.fark ?? 0) < 0;
}

/** Yeni sayının yerine geçeceği eski sayı: yalnız aynı yerdeki sayımınki, başka yerin stoğu bu onayla değişmez */
export function yerineGecer(k: OncekiKayit | undefined): boolean {
  return k?.tur === "sayim" && k.yer === undefined;
}

/** Sıfırla'nın stoğunu sileceği ürün: sayılmamış, silinecek adedi olan */
function sifirlaSiler(x: OnaySatiri): boolean {
  return sifirlamayaGirer(x) && silinecekAdet(x) > 0;
}

/** Önceki kaydına bakılacak ürünler: onayla stoğu değişenler, Sıfırla'nın sileceği dahil */
export function oncekiKaydiGereken(satirlar: readonly Satir[]): number[] {
  return satirlar.filter((x) => (onayaGirer(x) && (x.fark ?? 0) !== 0) || sifirlaSiler(x)).map((x) => x.urunId);
}

/** Silinecek ürünlerin sayıldığı sayımlar, ürün sayısıyla */
function sayildiklariSayimlar(urunler: readonly number[], onceki: ReadonlyMap<number, OncekiKayit>) {
  const sayimlar = new Map<number, { id: number; urun: number; yer?: string | null }>();
  for (const u of urunler) {
    const k = onceki.get(u);
    if (k?.tur !== "sayim") continue;
    const x = sayimlar.get(k.id) ?? { id: k.id, urun: 0, ...(k.yer === undefined ? {} : { yer: k.yer }) };
    x.urun++;
    sayimlar.set(k.id, x);
  }
  return [...sayimlar.values()].sort((a, b) => b.urun - a.urun || b.id - a.id).slice(0, SIFIRLA_SAYIM_EN_COK);
}

export interface OnayVerisi {
  satirlar: readonly Satir[];
  /** Ürün → önceki kaydı (`oncekiKaydiGereken` ürünleri için) */
  onceki: ReadonlyMap<number, OncekiKayit>;
  /** Belgenin ürüne bağlanmamış barkodları (fark listesinin süzgeciyle aynı satırlar) */
  bilinmeyenler: readonly { sayilan: number }[];
  /** Belgeye okutma gönderen, son bildiriminde bekleyeni olan telefonlar */
  telefonlar: readonly BekleyenTelefon[];
  yolda: YoldakiBelgeler;
  sonraki?: readonly SonrakiBelge[];
  sifirlaBekler?: boolean;
}

/** Belgenin satırlarından ve okunan kayıtlardan noktalar */
export function onayBulgulari({ satirlar, onceki, bilinmeyenler, telefonlar, yolda, sonraki = [], sifirlaBekler = false }: OnayVerisi): OnayBulgulari {
  const azalan = satirlar.filter((x) => stokAzalir(x) && onceki.has(x.urunId));
  const artan = satirlar.filter((x) => onayaGirer(x) && (x.fark ?? 0) > 0 && yerineGecer(onceki.get(x.urunId)));
  // Artı adedi olmayan barkodun (yalnız geri alma) stoğa girmeyen malı yok
  const girmeyen = bilinmeyenler.reduce((n, x) => n + Math.max(0, x.sayilan), 0);
  const kasadaYok = satirlar.filter((x) => x.kasadaYok).length;
  // Kasaya giden belgeyle aynı kural (stok-kasa-cikti.ts): farkı gelmemiş satır gitmez
  const gitmeyen = satirlar.filter((x) => onayaGirer(x) && x.fark === null);
  const hesapsiz = gitmeyen.filter((x) => x.beklenen === null);
  const karisik = gitmeyen.filter((x) => x.beklenen !== null);
  const silinecek = satirlar.filter(sifirlaSiler);
  const noktalar: OnayNoktalari = {
    ...(sonraki.length ? { sonraki: [...sonraki] } : {}),
    ...(azalan.length ? { azalan: { urun: azalan.length, adet: azalan.reduce((n, x) => n - (x.fark ?? 0), 0) } } : {}),
    ...(artan.length ? { artan: { urun: artan.length } } : {}),
    ...(girmeyen > 0 ? { bilinmeyen: { kod: bilinmeyenler.length, adet: girmeyen } } : {}),
    ...(kasadaYok ? { kasadaYok: { urun: kasadaYok } } : {}),
    ...(hesapsiz.length ? { hesapsiz: { urun: hesapsiz.length } } : {}),
    ...(karisik.length ? { karisik: { urun: karisik.length } } : {}),
    // Ürün sayısı onay penceresininkiyle aynı: stoğu sıfırın altındaki de sıfırlanır, zaten değişmeyecek olan sayılmaz
    ...(silinecek.length
      ? {
          sifirla: {
            urun: satirlar.filter(sifirlaDegistirir).length,
            adet: silinecek.reduce((n, x) => n + silinecekAdet(x), 0),
            sayimlar: sayildiklariSayimlar(silinecek.map((x) => x.urunId), onceki),
          },
        }
      : {}),
    ...(sifirlaBekler ? { sifirlaBekler: true as const } : {}),
    ...(telefonlar.length ? { telefon: [...telefonlar] } : {}),
    ...(yolda.sayi ? { yolda } : {}),
  };
  return { noktalar: Object.keys(noktalar).length ? noktalar : null, azalanlar: azalan.map((x) => x.urunId), artanlar: artan.map((x) => x.urunId), hesapsizlar: hesapsiz.map((x) => x.urunId), karisiklar: karisik.map((x) => x.urunId) };
}

/** Ekranda gösterilen noktalar; gösterilecek nokta yoksa null */
export function gorunenNoktalar(n: OnayNoktalari, karar: SayilmayanlarKarari | null): OnayNoktalari | null {
  const gorunen: OnayNoktalari = { ...n };
  if (karar !== "sifirla") {
    delete gorunen.sifirla;
    delete gorunen.sifirlaBekler;
  }
  return Object.keys(gorunen).length ? gorunen : null;
}

/** Onay kasanın bir belgeyi uygulamasını bekliyor: yanıtlanan belge ya da (Sıfırla'da) sayılmayan üründen sonradan çıkan */
export function kasaBekleniyor(n: OnayNoktalari | null | undefined, karar: SayilmayanlarKarari | null): boolean {
  return !!kasayiBekleyen(n?.sonraki) || (karar === "sifirla" && !!n?.sifirlaBekler);
}

/**
 * Noktanın işareti: adı ve onaylayanın gördüğü sayılar ("azalan:2:15"). Sayı arada değiştiyse (başka bir sayım uygulandı) işaret
 * geçmez, yeni sayıyla yeniden istenir. Nokta yoksa null
 */
export function noktaIsareti(n: OnayNoktalari | null | undefined, ad: OnayIsareti): string | null {
  const sayilar = {
    azalan: n?.azalan && [n.azalan.urun, n.azalan.adet],
    bilinmeyen: n?.bilinmeyen && [n.bilinmeyen.kod, n.bilinmeyen.adet],
    kasada_yok: n?.kasadaYok && [n.kasadaYok.urun],
    hesapsiz: n?.hesapsiz && [n.hesapsiz.urun],
    karisik: n?.karisik && [n.karisik.urun],
    sifirla: n?.sifirla && [n.sifirla.urun, n.sifirla.adet],
    telefon: n?.telefon && [n.telefon.length, bekleyenOkutma(n.telefon)],
  }[ad];
  return sayilar ? [ad, ...sayilar].join(":") : null;
}

export function bekleyenOkutma(telefonlar: readonly BekleyenTelefon[]): number {
  return telefonlar.reduce((n, x) => n + x.kuyrukta, 0);
}

/** Onay için işaretlenmesi gereken noktalar, ekrandaki sırayla; boşsa onay bugünkü gibi. "sifirla" yalnız o karar seçiliyken */
export function gerekenIsaretler(n: OnayNoktalari | null | undefined, karar: SayilmayanlarKarari | null): string[] {
  return ONAY_ISARETLERI.filter((ad) => ad !== "sifirla" || karar === "sifirla")
    .map((ad) => noktaIsareti(n, ad))
    .filter((x) => x !== null);
}

/** Gereken her nokta işaretli mi. `isaretli` istemciden gelir: liste değilse hiçbiri */
export function isaretlerTamam(gereken: readonly string[], isaretli: unknown): boolean {
  return gereken.every((x) => Array.isArray(isaretli) && isaretli.includes(x));
}

/** İşlem geçmişinde onayın ayrıntısına eklenen parça: işaretlenen noktalar. Nokta yoksa boş (kayıt eskisi gibi) */
export function isaretKaydi(n: OnayNoktalari | null | undefined, karar: SayilmayanlarKarari): string {
  const parcalar = [
    n?.azalan ? `stoğu azalan ${n.azalan.urun} ürün (${n.azalan.adet} adet)` : null,
    n?.bilinmeyen ? `${n.bilinmeyen.kod} bilinmeyen barkod (${n.bilinmeyen.adet} adet)` : null,
    n?.kasadaYok ? `kasada olmayan ${n.kasadaYok.urun} ürün` : null,
    n?.hesapsiz ? `kasanın farkını göndermediği ${n.hesapsiz.urun} ürün` : null,
    n?.karisik ? `sayılırken hareketi olup sayımın dışında kalan ${n.karisik.urun} ürün` : null,
    n?.sifirla && karar === "sifirla" ? `sıfırlanacak ${n.sifirla.urun} ürün (${n.sifirla.adet} adet)` : null,
    n?.telefon ? `telefonda bekleyen ${bekleyenOkutma(n.telefon)} okutma` : null,
  ].filter(Boolean);
  return parcalar.length ? `; bakıldı: ${parcalar.join(", ")}` : "";
}
