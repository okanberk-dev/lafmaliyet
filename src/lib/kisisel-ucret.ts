/*
 * Asistanın sesli ve yazılı kanalının (ElevenLabs ajanı, src/server/asistan-ses; docs/ASISTAN-SES.md › Kişisel ücret)
 * İZİN LİSTESİ. Sahibin kararı (EL1 planı §12 karar 3 ve 6; plan §3.6): kişi başı ücret verisi ElevenLabs'e ve LLM'ine
 * gitmez; ayrıntılı mali analiz Claude Panel asistanında kalır. Sözcük ve ad avı (yasak listesi) yerine bu kanalda yalnız
 * işletme gideri olduğu açık olan kalem adı ve tutarıyla görünür, gerisi yalnız sayıdır:
 *
 * - Ödeme kalemi (odemeler, bugun_ozeti'nin Ödemeler satırı) görünür, eğer:
 *   (a) Paraşüt'ten gelen, tedarikçi kartı olan bir faturaysa ve tedarikçi adı bir personelin TAM adı değilse; ya da
 *   (b) bir hatırlatıcıysa ve şu üçü birlikte sağlanıyorsa (veritabanındaki kayıtla, `SesIzinleri.hatirlaticilar`):
 *       (1) KAYITLI türü (reminders.kind) Kira, Fatura ya da Abonelik (Abonelik ayrı tür değil; hazır "Abonelik" şablonu
 *       Tür=Fatura yazar); (2) ham başlıkta ("Tümü"de eklenen " · Şube" etiketi olmadan) ve notta bir personelin tam adı
 *       (ad + soyad birlikte, sıra serbest) geçmiyor; (3) ham başlıkta maaş kökü (maaş, bordro, avans) yok. Ekranın
 *       başlık sezgisi (reminderCategory) burada HİÇ kullanılmaz: Tür=Ödeme "Elektrik" de, Tür=Diğer "İnternet" de sayıdır.
 *   Gerisi (Tür maaş, vergi / SGK, ödeme ve diğer, faturasız borç, elle girilen fatura) adsız, tutarsız ve
 *   vadesiz yalnız sayıdır; görünen toplam yalnız görünen kalemlerden.
 * - Tedarikçi (tedarikci_ozeti) görünür, eğer Paraşüt faturası varsa ve adlarından hiçbiri personelin tam adı değilse;
 *   görünen tedarikçide yalnız Paraşüt faturaları sayılır, faturasız borç ve hesap hareketi verilmez.
 * - Ay özeti yalnız ciro, mal maliyeti (tutar ve oran), toplam gider, kâr ve marj; süren ayda tek sayı ay sonu kâr tahmini.
 * - Nakit planı yalnız haftalık net ve hafta sonu bakiyesi, eksi hafta var mı; not ve kalem adı yok.
 * - Kişinin hatırlatıcıları yalnız sayı ve saat (başlık yok); zilin satırları yalnız başlık başlık sayı.
 *
 * Yalnız bu kanal kullanır: Claude bağlantısı (MCP) ve panel asistanı bu modülü çağırmaz, çıktıları aynen kalır. Ekrandaki
 * tür ve ikon kuralı değişmez. Saf; tests/asistan-kisisel-ucret.test.ts.
 */

import { summarize as ledgerSummary } from "../app/panel/tedarikciler/logic";
import type { PaymentsAnswer } from "./mcp/answers/payments";
import type { LedgerGroupLike } from "./mcp/answers/suppliers";
import type { MonthSummary } from "./mcp/answers/month";
import { pctNum, r2 } from "./mcp/answers/common";
import type { ReminderKind, UpcomingItem } from "./reminders";

/**
 * Adı ve tutarıyla görünebilen hatırlatıcı türleri (kayıtlı tür; işletme gideri olduğu açık olanlar). "abonelik" bugün
 * kayıtlı bir tür değil (şablonu Tür=Fatura yazar); tür eklenirse izin listesinde olsun diye burada
 */
export const IZINLI_TURLER: readonly (ReminderKind | "abonelik")[] = ["kira", "fatura", "abonelik"];

/** Hatırlatıcının veritabanındaki kaydı: tür, ham başlık (şube etiketi yok) ve not */
export interface HamHatirlatici {
  kind: string;
  title: string;
  note: string | null;
}

/** Bu kanalın izin listesi için okunanlar (src/server/asistan-ses/varsayilan.ts › sesIzinleri) */
export interface SesIzinleri {
  /** Personelin adları (staff, etkin ve pasif, bütün şubeler) */
  personelAdlari: readonly string[];
  /** Paraşüt'ten gelen (invoices.source = "parasut") ödenmemiş faturaların kimlikleri */
  parasutFaturalari: ReadonlySet<number>;
  /** Etkin hatırlatıcıların kaydı (kimlikle): kalemin başlığı "Tümü"de şubeyle birleşik olduğu için kural buradan okur */
  hatirlaticilar: ReadonlyMap<number, HamHatirlatici>;
}

/** Gizlenen kalemlerin tek notu: yalnız sayı, toplam ve vade yok */
export const gizliNotu = (adet: number): string => `${adet} kalem bu kanalda gösterilmez (panelde görünür).`;

export const GIZLI_TEDARIKCI_NOTU =
  "Bu kanalda yalnız Paraşüt faturası olan tedarikçiler, yalnız Paraşüt faturalarıyla görünür; faturasız borç, hesaptaki ödeme ve öteki tedarikçiler (adet) panelde Tedarikçiler ekranında.";
export const AY_OZETI_NOTU =
  "Bu kanalda yalnız ciro, mal maliyeti, toplam gider, kâr ve marj (süren ayda ay sonu kâr tahmini) verilir; gider kırılımı panelde Gelir-gider'de ve Panel asistanında.";
export const NAKIT_PLANI_NOTU = "Bu kanalda yalnız haftalık net ve hafta sonu bakiyesi; kalemler ve notlar panelde Ödemeler › Nakit planı'nda.";

/** Türkçe katlama: küçük harf (tr-TR), şapka ve noktalar atılır ("MAAŞ" ≡ "maas") */
export function katla(v: string): string {
  return v
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

const parcalar = (ad: string) => katla(ad).split(/[^a-z0-9]+/).filter(Boolean);
const anahtar = (p: readonly string[]) => [...new Set(p)].sort().join(" ");

/**
 * Ad personelin tam adı mı: bütün parçalar ya da ad + soyad (üç parçalı adda ilk ve son), sıra, noktalama ve büyük / küçük
 * harf serbest ("YILDIZ ALİ" ≡ "Ali Yıldız"). Soyad tek başına ("Kaya Un Değirmeni") ve şirket adının parçası olan tam ad
 * ("Mehmet Kaya Gıda Ltd") tam ad değildir
 */
export function tamAdDenetimi(personelAdlari: readonly string[]): (v: string | null | undefined) => boolean {
  const tamlar = new Set<string>();
  for (const ad of personelAdlari) {
    const p = parcalar(ad);
    if (!p.length) continue;
    tamlar.add(anahtar(p));
    if (p.length > 2) tamlar.add(anahtar([p[0], p[p.length - 1]]));
  }
  return (v) => Boolean(v) && tamlar.has(anahtar(parcalar(v!)));
}

/**
 * Metin bir personelin tam adını içeriyor mu: adın bütün parçaları ya da ad + soyad (üç parçalı adda ilk ve son) metnin
 * sözcükleri arasında, sıra, araya giren sözcük, noktalama ve büyük / küçük harf serbest ("Kira - Kaya Mehmet" ≡ Mehmet
 * Kaya). Tek parçalı kayıtlı ad tek başına tam addır. Soyad tek başına ("Kaya Un") tam ad değildir
 */
export function tamAdIcerikDenetimi(personelAdlari: readonly string[]): (v: string | null | undefined) => boolean {
  const adlar: string[][] = [];
  for (const ad of personelAdlari) {
    const p = [...new Set(parcalar(ad))];
    if (!p.length) continue;
    adlar.push(p);
    if (p.length > 2) adlar.push([p[0], p[p.length - 1]]);
  }
  return (v) => {
    if (!v) return false;
    const sozcukler = new Set(parcalar(v));
    return adlar.some((p) => p.every((x) => sozcukler.has(x)));
  };
}

/** Maaş kökleri: ham başlıkta geçen hatırlatıcı türü ne olursa olsun sayıdır */
const MAAS_KOKU = /maas|bordro|avans/;

/**
 * Hatırlatıcı adı ve tutarıyla görünür mü (kural (b)): kayıtlı tür izin listesinde, ham başlıkta ve notta personelin tam adı
 * yok, ham başlıkta maaş kökü yok. Başlıktan tür ya da kategori çıkarılmaz
 */
export function hatirlaticiGorunur(h: HamHatirlatici, tamAdIcerir: (v: string | null | undefined) => boolean): boolean {
  if (!(IZINLI_TURLER as readonly string[]).includes(h.kind)) return false;
  if (MAAS_KOKU.test(katla(h.title))) return false;
  return !tamAdIcerir(h.title) && !tamAdIcerir(h.note);
}

export interface SesKurali {
  /** Ödeme kalemi adı ve tutarıyla görünür mü */
  odeme: (i: Pick<UpcomingItem, "source" | "sourceId" | "title" | "supplierId">) => boolean;
  /** Tedarikçi görünür mü: Paraşüt faturası var, adlarından hiçbiri personelin tam adı değil */
  tedarikci: (g: { name: string; names: readonly string[]; invoices: readonly { source?: string | null }[] }) => boolean;
}

export function sesKurali(iz: SesIzinleri): SesKurali {
  const tamAd = tamAdDenetimi(iz.personelAdlari);
  const tamAdIcerir = tamAdIcerikDenetimi(iz.personelAdlari);
  return {
    odeme: (i) => {
      switch (i.source) {
        case "invoice":
          return i.supplierId !== undefined && iz.parasutFaturalari.has(i.sourceId) && !tamAd(i.title);
        case "reminder": {
          // Kalemin başlığı ve türü değil, kaydın kendisi (başlık "Tümü"de şubeyle birleşik); kaydı bulunmayan gizli
          const h = iz.hatirlaticilar.get(i.sourceId);
          return h !== undefined && hatirlaticiGorunur(h, tamAdIcerir);
        }
        case "cari":
          return false;
      }
    },
    tedarikci: (g) => g.invoices.some((x) => x.source === "parasut") && ![g.name, ...g.names].some(tamAd),
  };
}

/** Görünen kalemler ve gizlenenlerin sayısı */
export function gorunenOdemeler<T extends Parameters<SesKurali["odeme"]>[0]>(kural: SesKurali, items: readonly T[]): { gorunen: T[]; gizli: number } {
  const gorunen = items.filter((i) => kural.odeme(i));
  return { gorunen, gizli: items.length - gorunen.length };
}

type SesLedgerGroup = Omit<LedgerGroupLike, "invoices"> & { invoices: (LedgerGroupLike["invoices"][number] & { source?: string | null })[] };

/**
 * Tedarikçiler bu kanalda: görünenlerde yalnız Paraşüt faturaları (özet onlardan), cari hesap ve ödeme kayıtları yok;
 * gizlenenlerin sayısı
 */
export function sesTedarikcileri(kural: SesKurali, groups: readonly SesLedgerGroup[], today: string): { gorunen: LedgerGroupLike[]; gizli: number } {
  const gorunen = groups.filter((g) => kural.tedarikci(g)).map((g): LedgerGroupLike => {
    const invoices = g.invoices.filter((i) => i.source === "parasut");
    return { ...g, invoices, summary: { open: ledgerSummary(invoices, { today, termDays: g.termDays }).open }, account: undefined, cariPayments: undefined };
  });
  return { gorunen, gizli: groups.length - gorunen.length };
}

export interface SesAyOzeti {
  ay: string;
  ayAdi: string;
  durum: MonthSummary["durum"];
  /** KDV hariç toplam ciro (kasa + online); POS cirosu girilmemişse null */
  ciroKdvHaric: number | null;
  malMaliyeti: number | null;
  malMaliyetiOraniYuzde: number | null;
  toplamGider: number | null;
  kar: number | null;
  karMarjiYuzde: number | null;
  /** Yalnız süren ay: ay sonu kâr tahmini (orta; 100 ₺'ye yuvarlı); erken ya da hesaplanamazsa null */
  aySonuTahminiKar?: number | null;
  not: string;
  panelAdresi: string;
}

/** Ay özeti bu kanalda: izinli alanlar dışında hiçbir şey (kırılım, hesap satırı, tahmin notu yok) */
export function sesAyOzeti(o: MonthSummary): SesAyOzeti {
  const g = o.gerceklesen;
  const ciro = g?.toplamCiroKdvHaric ?? null;
  return {
    ay: o.ay,
    ayAdi: o.ayAdi,
    durum: o.durum,
    ciroKdvHaric: ciro,
    malMaliyeti: g ? g.malMaliyeti : null,
    malMaliyetiOraniYuzde: g && ciro ? pctNum(g.malMaliyeti / ciro) : null,
    toplamGider: g ? g.toplamGider : null,
    kar: g?.kar ?? null,
    karMarjiYuzde: g?.karMarjiYuzde ?? null,
    ...(o.durum === "suruyor" ? { aySonuTahminiKar: o.tahmin?.aySonuKar?.orta ?? null } : {}),
    not: AY_OZETI_NOTU,
    panelAdresi: o.gelirGiderAdresi,
  };
}

type NakitPlani = NonNullable<PaymentsAnswer["nakitPlani"]>;
export interface SesNakitPlani {
  haftalar: { baslik: string; aralik: string; netTutar: number; haftaSonuBakiye: number | null }[];
  /** Bakiye girildiyse bir haftanın sonu eksi mi; girilmediyse bugünden birikimli net bir hafta sonunda eksi mi */
  eksiHaftaVar: boolean;
  not: string;
}

/** Nakit planı bu kanalda: haftalık net ve hafta sonu bakiyesi, eksi hafta var mı */
export function sesNakitPlani(p: NakitPlani | null): SesNakitPlani | null {
  if (!p) return null;
  let birikimli = 0;
  let eksi = false;
  const haftalar = p.haftalar.map((w) => {
    const net = r2(w.gelen - w.giden);
    birikimli += net;
    if ((w.haftaSonu ?? birikimli) < 0) eksi = true;
    return { baslik: w.baslik, aralik: w.aralik, netTutar: net, haftaSonuBakiye: w.haftaSonu };
  });
  return { haftalar, eksiHaftaVar: eksi, not: NAKIT_PLANI_NOTU };
}

/** bekleyen_isler'in çıktısı (src/server/ai/assistant/read-tools.ts) */
interface BekleyenIsler {
  basliklar: { baslik: string; satirlar: readonly unknown[] }[];
  hatirlaticilarim: { gun: string; saat: string | null }[];
}

/** Bekleyen işler bu kanalda: zil başlık başlık sayı, kişinin hatırlatıcıları sayı ve saat (başlık yok) */
export function sesBekleyenIsler(out: BekleyenIsler, today: string) {
  const r = out.hatirlaticilarim;
  return {
    zil: out.basliklar.map((b) => ({ baslik: b.baslik, adet: b.satirlar.length })),
    hatirlaticilarim: {
      adet: r.length,
      gecikmis: r.filter((x) => x.gun < today).length,
      bugun: r.filter((x) => x.gun >= today).length,
      saatler: r.flatMap((x) => (x.saat ? [x.saat] : [])).sort(),
    },
  };
}
