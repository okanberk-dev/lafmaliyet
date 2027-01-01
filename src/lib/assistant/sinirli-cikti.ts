/*
 * Şubelerle sınırlı yöneticinin asistanında araç çıktısının daraltılması (T37; docs/ROLLER.md), saf. Kapı (src/server/ai/arac-kapisi.ts)
 * aracı çalıştırdıktan sonra uygular. Kural tek: asistan ona bir kişinin ücretini hiçbir yoldan söylemez; ücretin geri hesaplanabildiği
 * toplam da (toplam gider, kâr, kasadan çıkan) verilmez. Ortak kataloğun maliyeti de gitmez: miktarla yan yana tutar hammaddenin fiyatını
 * söyler (zayi, eldeki stok); ayın toplam mal maliyeti bilerek kalır. Şubeye bağlanamayan kayıt da (imzasız istek sayacı, bütün
 * şubelerin geçiş günü) verilmez. Ses kanalının dar biçimleri (src/lib/kisisel-ucret.ts) uyduğu yerde aynen
 * kullanılır.
 *
 * TABLODA OLMAYAN ARAÇ KAPALIDIR: listeye (arac-kapsami.ts › SINIRLI_ARACLAR) giren her okuyucu burada da karar ister. Yalnız sesli
 * kanalın okuyucuları henüz yok (o kanal sınırlı yöneticiye açılırken yazılır).
 */

import type { DayFacts } from "@/app/panel/bugun/logic";
import { sesGunSonu } from "@/lib/kisisel-ucret";
import { pctNum } from "@/lib/mcp/answers/common";
import { acikAdres, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { KISISEL_CIKIS_NOTU, KISISEL_ODEME_NOTU } from "./kisisel-kalem";

type Cikti = Record<string, unknown>;
type Daralt = (out: Cikti) => Cikti | null;

const aynen: Daralt = (out) => out;
const nesne = (v: unknown): Cikti | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Cikti) : null);
const sayi = (v: unknown): number | null => (typeof v === "number" ? v : null);
const haric = (o: Cikti, ...alanlar: string[]): Cikti => Object.fromEntries(Object.entries(o).filter(([k]) => !alanlar.includes(k)));

export const AY_NOTU = "Ay özetinde bu hesaba yalnız ciro ve mal maliyeti verilir; gider, kâr ve personel tutarları burada yoktur, ekranı Gelir-gider.";
export const MALIYET_YOK_NOTU = "Mal maliyeti hesaplanamadı: ayın ürün satışı, reçetesi ya da hammadde fiyatı panelde eksik. Sıfır maliyet demek değildir.";
export const KASA_NOTU = "Gün içinde kasadan çıkan ve teslim edilen tutarların toplamı burada yoktur; kasadan çıkanlar için kasadan_cikanlar.";
export const ESKI_KASA_NOTU = "Bu şube eski kasada: gün gün ürün satışı yalnız AsilPOS'tan gelir.";
export const ISLER_NOTU = "Bekleyen işler bu hesaba yalnız başlık başlık sayıdır; satırları panelin zilinde, hatırlatıcılar Bugün ekranında.";

/**
 * Bugün'ün olguları: işletmenin ortak kataloğunu ve hesabını anlatan satırlar (hammadde zammı ve fiyatı, reçete önerisi, eşlenmemiş ürün,
 * geciken hakediş) düşer. Ekran bunları bütün Türk lirası şubeleri kişininse gösterir; asistanda ürün maliyeti ve kârı ona yine kapalıdır
 */
export function sinirliGunOlgulari(f: DayFacts): DayFacts {
  const a = f.approvals;
  return {
    ...f,
    prices: null,
    holds: null,
    unpriced: null,
    unlinked: null,
    commission: null,
    // En eski isteğin günü reçetenin olabilir
    ...(a ? { approvals: { ...a, changes: 0, newProducts: 0, names: [], ...(a.changes || a.newProducts ? { oldestAt: null } : {}) } } : {}),
  };
}

/** Ayın ya da yılın özeti: yalnız ciro ve mal maliyeti (izinli alanlar; tanınmayan biçim kapalı) */
const ayOzeti: Daralt = (o) => {
  const bas = o.kapsam === undefined ? {} : { kapsam: o.kapsam };
  if (Array.isArray(o.aylar)) {
    const t = nesne(o.toplam);
    return {
      ...bas,
      yil: o.yil,
      ...(o.paraBirimi === undefined ? {} : { paraBirimi: o.paraBirimi }),
      aylar: o.aylar.map((a: Cikti) => ({ ay: a.ay, ayAdi: a.ayAdi, ciroKdvHaric: sayi(a.ciroKdvHaric) })),
      toplam: { ciroKdvHaric: sayi(t?.ciroKdvHaric) },
      not: AY_NOTU,
      panelAdresi: o.panelAdresi,
    };
  }
  if (!("gerceklesen" in o)) return null;
  const g = nesne(o.gerceklesen);
  const ciro = sayi(g?.toplamCiroKdvHaric ?? g?.ciroKdvHaric);
  const mal = sayi(g?.malMaliyeti);
  return {
    ...bas,
    ay: o.ay,
    ayAdi: o.ayAdi,
    durum: o.durum,
    ...(o.paraBirimi === undefined ? {} : { paraBirimi: o.paraBirimi }),
    acikGun: o.acikGun,
    ciroKdvDahil: sayi(g?.ciroKdvDahil),
    ciroKdvHaric: ciro,
    // Motor hesaplayamadığı maliyeti sıfır verir: sıfır maliyet diye okunmasın
    malMaliyeti: mal || null,
    malMaliyetiOraniYuzde: mal && ciro ? pctNum(mal / ciro) : null,
    ...(mal ? {} : { malMaliyetiNotu: MALIYET_YOK_NOTU }),
    not: AY_NOTU,
    panelAdresi: o.gelirGiderAdresi,
  };
};

const bekleyenIsler: Daralt = (o) => {
  const basliklar = Array.isArray(o.basliklar) ? (o.basliklar as Cikti[]) : [];
  const hatirlaticilar = Array.isArray(o.hatirlaticilarim) ? (o.hatirlaticilarim as Cikti[]) : [];
  const bugunku = hatirlaticilar.filter((h) => !h.gecikti);
  return {
    toplam: o.toplam,
    ...(o.toplam === o.gosterilen ? {} : { sayilan: o.gosterilen }),
    basliklar: basliklar.map((b) => ({ baslik: b.baslik, adet: Array.isArray(b.satirlar) ? b.satirlar.length : 0 })),
    hatirlaticilarim: { adet: hatirlaticilar.length, gecikmis: hatirlaticilar.length - bugunku.length, bugun: bugunku.length, saatler: bugunku.flatMap((h) => (typeof h.saat === "string" ? [h.saat] : [])).sort() },
    not: ISLER_NOTU,
    panelAdresi: o.panelAdresi,
  };
};

/**
 * Kasanın AsilPOS kartı. Reddedilen günün onarımı ona kapalı bir işi (günün kaydını silmek) anlatır; imzası doğrulanamayan isteğin
 * hangi kasadan geldiği bilinmez, sayaç her kartta aynıdır
 */
const asilposKarti = (kart: Cikti): Cikti => {
  const k = haric(kart, "imzasizIstek");
  return Array.isArray(k.retler) ? { ...k, retler: (k.retler as Cikti[]).map((r) => haric(r, "onarim")) } : k;
};

/** Metindeki söz çıkarılır; söz aracın metninde değişirse tests/asistan-arac-kapisi.test.ts düşer */
const sozsuz = (metin: unknown, ...sozler: (readonly [string, string])[]) => (typeof metin === "string" ? sozler.reduce((t, [a, b]) => t.replace(a, () => b), metin) : metin);

/** Ayın zayi ve ikramı malzeme maliyetsiz. Araç satırları ona kayıt sayısıyla seçer (zayi.ts › kayitSirasi); eşitlikte ad: maliyet sırası da söylemesin. Günün satırlarında maliyet yok */
const zayiIkram: Daralt = (o) => {
  const [zayi, ikram] = [nesne(o.zayi), nesne(o.ikram)];
  if (!zayi || !ikram || !Array.isArray(o.kalemler)) return o;
  const kalemler = (o.kalemler as Cikti[]).map((k) => haric(k, "malzemeMaliyeti"));
  return {
    ...o,
    zayi: haric(zayi, "malzemeMaliyeti"),
    ikram: haric(ikram, "malzemeMaliyeti"),
    kalemler: kalemler.sort((a, b) => (sayi(b.kayit) ?? 0) - (sayi(a.kayit) ?? 0) || String(a.ad).localeCompare(String(b.ad), "tr")),
    kaynak: sozsuz(o.kaynak, ["Malzeme maliyeti KDV hariç ve bugünkü fiyatlarla, menü değeri", "Menü değeri"]),
  };
};

const stokDurumu: Daralt = (o) => ({
  ...haric(o, "toplamDegerKdvHaric"),
  ...(Array.isArray(o.malzemeler) ? { malzemeler: (o.malzemeler as Cikti[]).map((m) => haric(m, "degerKdvHaric")) } : {}),
  ...("kaynak" in o ? { kaynak: sozsuz(o.kaynak, ["; değer KDV hariç, FIFO ile", ""]) } : {}),
});

export const DARALTMALAR: Readonly<Record<string, Daralt>> = {
  // Onay kartları: kartı ve modele giden özeti kartın kendi kuralı daraltır (src/server/assistant-ops/plan.ts › forRole)
  zayi_ikram_ekle: aynen,
  sayim_miktari: aynen,
  mal_girisi_ekle: aynen,
  vardiya_hucre_yaz: aynen,
  vardiya_hafta_yaz: aynen,
  vardiya_hafta_kopyala: aynen,
  vardiya_gun_bosalt: aynen,
  kasadan_cikan_ekle: aynen,
  harcama_ekle: aynen,
  // Okumalar
  ay_ozeti: ayOzeti,
  // Kişisel kalemler okurken, toplamlardan önce düşer (kisisel-kalem.ts); düşen kalem olsun olmasın aynı not
  odemeler: (o) => ({ ...o, not: KISISEL_ODEME_NOTU }),
  kasadan_cikanlar: (o) => ({ ...o, not: [o.not, KISISEL_CIKIS_NOTU].filter(Boolean).join(" ") }),
  // Kasadan çıkanın toplamı, gösterilen satırlarla farkından kişisel satırı söylerdi. Kaynağın online satırı kafenin markasını ve
  // platformlarını sayar: yalnız mağazası olana yanlış
  kasa_raporlari: (o) => {
    const t = nesne(o.toplam);
    const kaynak = Array.isArray(o.kaynak) ? { kaynak: o.kaynak.filter((x) => typeof x !== "string" || !x.startsWith("Z'deki online")) } : {};
    return t ? { ...o, toplam: haric(t, "gunIcindeCikan", "teslimEdilen"), ...kaynak, not: KASA_NOTU } : null;
  },
  // Aracın tek uyarısı ("bütün şubeler eski kasada") görmediği şubelerin geçiş gününe bakar
  gun_sonu: (o) => haric(sesGunSonu(o), "uyarilar"),
  // Ödemeler satırı yalnız sayı (src/server/assistant-reads › todayFor)
  bugun_ozeti: aynen,
  bekleyen_isler: bekleyenIsler,
  asilpos_durumu: (o) => (Array.isArray(o.kasalar) ? { ...asilposKarti(o), kasalar: (o.kasalar as Cikti[]).map(asilposKarti) } : asilposKarti(o)),
  // Ortak menüyü başka şubenin çalışanı da kapatmış olabilir: adı yazılmaz
  menu_durumu: (o) => (Array.isArray(o.tukendi) ? { ...o, tukendi: (o.tukendi as Cikti[]).map((x) => haric(x, "kapatan")) } : null),
  zayi_ikram: zayiIkram,
  karaoke_ozeti: aynen,
  // Eski kasadaki şubenin notu ona kapalı bir araca (urun_karliligi) gönderir
  gunluk_satislar: (o) => (o.satislar === null && !o.subeler ? { ...o, not: ESKI_KASA_NOTU } : o),
  vardiya: aynen,
  stok_tahmini: aynen,
  stok_durumu: stokDurumu,
  stok_donemi: aynen,
  stok_hareketleri: aynen,
  gunluk_ciro_kiyas: aynen,
};

/** Aracın sınırlı yöneticiye giden çıktısı; tabloda yoksa ya da biçimi tanınmıyorsa null (araç kapalı). Şubenin kapalı metni aynen */
export function sinirliCikti(arac: string, out: Cikti): Cikti | null {
  if (!Object.hasOwn(DARALTMALAR, arac)) return null;
  if (typeof out.kapali === "string" && Object.keys(out).every((k) => k === "kapsam" || k === "kapali")) return out;
  return DARALTMALAR[arac](out);
}

/** Çıktının içindeki panel adreslerinden kişiye kapalı ekranınkiler düşer (alanı yazılmaz). `base`: adreslerin başı (Claude bağlantısında tam adres) */
export function acikAdresler(v: unknown, kisi: KapsamKisisi, base = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => acikAdresler(x, kisi, base)).filter((x) => x !== undefined);
  if (typeof v === "string") {
    const yol = base && v.startsWith(base) ? v.slice(base.length) : v;
    return /^\/panel(?=[/?#]|$)\S*$/.test(yol) && acikAdres(kisi, yol) === null ? undefined : v;
  }
  if (!nesne(v)) return v;
  return Object.fromEntries(Object.entries(v as Cikti).flatMap(([k, x]) => {
    const y = acikAdresler(x, kisi, base);
    return y === undefined && x !== undefined ? [] : [[k, y]];
  }));
}
