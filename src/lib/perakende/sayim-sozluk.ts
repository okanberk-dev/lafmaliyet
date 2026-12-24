/**
 * Telefonun sayım sözlüğü (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Sözlük): sayım açılınca bir kez indirilen
 * barkod → ürün eşlemesi. Okutma satırı sunucuyu beklemeden çizilir; eşleşmeyen barkod "bilinmeyen" görünür ve yine olay olarak
 * gönderilir. Eşleme sunucununkiyle aynı kural: önce tam eşitlik, yoksa denk biçim yalnız tek ürün çıkarsa (`denkBul`; 12
 * haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E); o da yoksa barkodu olmayan, arşivde olmayan ürünün stok kodu, yalnız
 * tek ürün çıkarsa (`StokKoduEslemesi`). Sözlükte stok, beklenen ve fiyat YOK (kör sayım).
 *
 * Kategori sayımının kategori ağacı da burada (Sayım aç ekranı; yollar KP-20 kataloğunun kategori yollarıdır).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import { denkBul } from "../gs1";
import { KATEGORI_AYRACI } from "./katalog";
import { adetleSayilir, okutmaBarkodu } from "./stok-belgesi";

/** Sözlüğün satırı: [ürün kimliği, barkod (saklanan hal), ad, satış birimi, nitelik özeti, arşivde mi] */
export type SozlukSatiri = [number, string, string, string, string, 0 | 1];

export interface SozlukUrunu {
  id: number;
  barkod: string;
  ad: string;
  birim: string;
  nitelik: string;
  arsiv: boolean;
  /** Adetle sayılır mı (metre, kilo değil): değilse okutma uyarı verir, sunucu da reddeder */
  adetli: boolean;
}

/** Sözlük yanıtının gövdesi */
export interface SozlukYaniti {
  v: number;
  urunler: SozlukSatiri[];
  /** Barkodu olmayan, arşivde olmayan ürünler: aynı satır, barkodun yerinde stok kodu (yoksa boş metin). Eski telefon okumaz */
  kodlar?: SozlukSatiri[];
  /**
   * Barkodlu ya da arşivdeki ürünlerin, `kodlar`'daki bir ürünün koduyla karışabilecek stok kodları (`stokKoduAnahtari` hali):
   * bu kodlar başka ürüne eşlenmez, bilinmeyen kalır (`StokKoduEslemesi`). Karışan yoksa alan yok
   */
  kapaliKodlar?: string[];
}

/** Stok kodunun okutulan kodla karşılaştırılan hali: boşluksuz ve büyük harf (okutma da öyle saklanır: `okutmaBarkodu`) */
export function stokKoduAnahtari(sku: string | null | undefined): string {
  return okutmaBarkodu(sku) ?? "";
}
/** Ekranda sondaki nokta gösterilmez (`skuGosterimi`): görüldüğü gibi yazılan kod da bulunur */
const noktasiz = (k: string) => k.replace(/\.+$/, "") || k;

/** Stok kodunun ekranda görünen hali (sondaki noktasız anahtar): eşlemenin geniş adımı ve okutmanın ürününde kalması aynı hale bakar */
export function gorunenStokKodu(sku: string | null | undefined): string {
  return noktasiz(stokKoduAnahtari(sku));
}

/**
 * Yazılan stok kodundan barkodsuz ürün: tam eşit kodlu tek ürün; hiç yoksa ekranda görünen (sondaki noktası atılmış) haliyle tek
 * ürün. Birden çok ürün çıkarsa bulunamadı (null): yanlış ürüne sayım yazılmaz. Teklik şubenin BÜTÜN ürünleri arasında aranır:
 * stok koduyla bulunmayan ürünün (barkodlu ya da arşivde) kodu `kapali` olarak verilir; kod onunsa başka ürüne gitmez, bilinmeyen
 * kalır. Sunucu ve telefon aynı kuralı buradan alır
 */
export class StokKoduEslemesi<T> {
  /** Koda uyan ürünler; null: stok koduyla bulunmayan ürün */
  private readonly tam = new Map<string, (T | null)[]>();
  private readonly gorunen = new Map<string, (T | null)[]>();

  constructor(urunler: Iterable<{ sku: string | null | undefined; urun: T }>, kapali: Iterable<string | null | undefined> = []) {
    for (const { sku, urun } of urunler) this.ekle(sku, urun);
    for (const sku of kapali) this.ekle(sku, null);
  }

  private ekle(sku: string | null | undefined, urun: T | null) {
    const k = stokKoduAnahtari(sku);
    if (!k) return;
    this.tam.set(k, [...(this.tam.get(k) ?? []), urun]);
    this.gorunen.set(noktasiz(k), [...(this.gorunen.get(noktasiz(k)) ?? []), urun]);
  }

  bul(kod: string | null | undefined): T | null {
    const k = stokKoduAnahtari(kod);
    if (!k) return null;
    const l = this.tam.get(k) ?? this.gorunen.get(noktasiz(k)) ?? [];
    return l.length === 1 ? l[0] : null;
  }
}

export class SayimSozlugu {
  private readonly byBarkod = new Map<string, SozlukUrunu>();
  private readonly byId = new Map<number, SozlukUrunu>();
  private readonly stokKodlari: StokKoduEslemesi<SozlukUrunu>;

  constructor(satirlar: readonly SozlukSatiri[], kodlar: readonly SozlukSatiri[] = [], kapaliKodlar: readonly string[] = []) {
    for (const [id, barkod, ad, birim, nitelik, arsiv] of satirlar) {
      const u: SozlukUrunu = { id, barkod, ad, birim, nitelik, arsiv: arsiv === 1, adetli: adetleSayilir(birim) };
      this.byId.set(id, u);
      this.byBarkod.set(barkod, u);
    }
    this.stokKodlari = new StokKoduEslemesi(
      kodlar.map(([id, sku, ad, birim, nitelik, arsiv]) => {
        const urun: SozlukUrunu = { id, barkod: "", ad, birim, nitelik, arsiv: arsiv === 1, adetli: adetleSayilir(birim) };
        this.byId.set(id, urun);
        return { sku, urun };
      }),
      kapaliKodlar,
    );
  }

  get boyut(): number {
    return this.byId.size;
  }

  /**
   * Okutulan koddan ürün: sunucunun eşlemesiyle aynı normalleştirme (okutmaBarkodu) ve aynı kural (önce tam eşitlik, yoksa
   * denk biçimden yalnız tek ürün: `denkBul`; o da yoksa barkodsuz ürünün stok kodu)
   */
  bul(kod: string | null | undefined): SozlukUrunu | null {
    const k = okutmaBarkodu(kod);
    return k ? (denkBul(k, (x) => this.byBarkod.get(x)) ?? this.stokKodlari.bul(k)) : null;
  }

  urun(id: number | null | undefined): SozlukUrunu | null {
    return id == null ? null : (this.byId.get(id) ?? null);
  }
}

// ---------------------------------------------------------------- Kategori ağacı (kategori sayımı)

export interface KategoriDugumu {
  /** Tam yol ("Bedroom > Bed Linen"): kategori sayımının kapsamına bu gider */
  yol: string;
  /** Son seviyenin adı ("Bed Linen") */
  ad: string;
  /** 0: kök */
  derinlik: number;
  /** Kendisinde ve altındaki yollarda arşivlenmemiş ürün sayısı */
  urun: number;
}

/**
 * Katalogdaki yollardan ağaç (düz liste, ebeveyn çocuklarından önce, ada göre): ara seviyeler de seçilebilir ("Bedroom" seçilirse
 * altındaki her yol kapsamdadır, sunucunun kategoriOnekiTutar kuralı)
 */
export function kategoriAgaci(yollar: readonly { yol: string; urun: number }[]): KategoriDugumu[] {
  const dugumler = new Map<string, KategoriDugumu>();
  for (const { yol, urun } of yollar) {
    const seviyeler = yol.split(KATEGORI_AYRACI).map((x) => x.trim()).filter(Boolean);
    for (let i = 0; i < seviyeler.length; i++) {
      const y = seviyeler.slice(0, i + 1).join(KATEGORI_AYRACI);
      const d = dugumler.get(y) ?? { yol: y, ad: seviyeler[i], derinlik: i, urun: 0 };
      d.urun += urun;
      dugumler.set(y, d);
    }
  }
  return [...dugumler.values()].sort((a, b) => {
    const as = a.yol.split(KATEGORI_AYRACI);
    const bs = b.yol.split(KATEGORI_AYRACI);
    for (let i = 0; i < Math.min(as.length, bs.length); i++) {
      const c = as[i].localeCompare(bs[i], "tr");
      if (c) return c;
    }
    return as.length - bs.length;
  });
}

/**
 * Verilen işi en sık `araMs` arayla çalıştırır: arada gelen istek düşmez, sürenin sonunda bir kez çalışır (ikinci ürün ilk yenilemeden
 * hemen sonra tanıtıldıysa adı yine de gelir). `birak` bekleyen çalışmayı iptal eder
 */
export function seyreltici(araMs: number): { iste: (is: () => void) => void; birak: () => void } {
  let son = Number.NEGATIVE_INFINITY;
  let bekleyen: ReturnType<typeof setTimeout> | null = null;
  const calistir = (is: () => void) => {
    bekleyen = null;
    son = Date.now();
    is();
  };
  return {
    iste: (is) => {
      if (bekleyen) return;
      const kalan = son + araMs - Date.now();
      if (kalan <= 0) calistir(is);
      else bekleyen = setTimeout(() => calistir(is), kalan);
    },
    birak: () => {
      if (bekleyen) clearTimeout(bekleyen);
      bekleyen = null;
    },
  };
}

/**
 * Sözlük eskidi mi (KP-48a): sunucu bir olayı telefonun sözlüğünde olmayan bir ürünle eşledi (sayım sürerken bilinmeyen barkod
 * bir ürüne bağlandı ya da yeni ürün eklendi), telefonun "bilinmeyen" diye çizdiği kod ürünle yazıldı ya da telefonun tanıdığı
 * kod sunucuda bilinmeyen kaldı (barkod üründen alındı). Öyleyse telefon sözlüğü koşullu (ETag) yeniden ister: değişmediyse 304.
 * `barkodOf`: gönderilen olayın kimliğinden barkodu
 */
export function sozlukEskidiMi(
  sozluk: SayimSozlugu | null,
  sonuclar: readonly { id: string; durum: string; urunId?: number | null }[],
  barkodOf: (id: string) => string | null | undefined,
): boolean {
  if (!sozluk) return false;
  for (const x of sonuclar) {
    if (x.durum === "reddedildi") continue;
    if (x.urunId != null && !sozluk.urun(x.urunId)) return true;
    if (x.durum === "yinelenen") continue;
    const barkod = barkodOf(x.id);
    if (barkod == null) continue;
    const yerel = sozluk.bul(barkod);
    if (x.durum === "yazildi" && !yerel) return true;
    if (x.durum === "bilinmeyen" && yerel) return true;
  }
  return false;
}

/**
 * Sunucunun sayılanlar özetine göre sözlük eskidi mi: özette sözlüğün bilmediği bir ürün var ya da özetin bilinmeyen dediği kodu
 * sözlük tanıyor (ürün sonradan tanıtıldı ve bekleyen okutma ona bağlandı ya da barkod üründen alındı)
 */
export function sozlukToplamlaraGoreEskiMi(sozluk: SayimSozlugu | null, urunler: readonly { urunId: number }[], bilinmeyenler: readonly { barkod: string }[]): boolean {
  if (!sozluk) return false;
  return urunler.some((x) => !sozluk.urun(x.urunId)) || bilinmeyenler.some((x) => sozluk.bul(x.barkod) !== null);
}
