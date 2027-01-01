/**
 * Günlük hatırlatma e-postasının şablonu (saf; "server-only" yok, tests/hatirlaticilar-digest.test.ts sınar).
 * Veriyi okuyup gönderen kısım digest.ts'te. Ek kutuların (komisyon, kontrol, tahmin) toplanması da burada
 * (`collectDigestExtras`); kaynakların listesi src/server/notify/digest-extras.ts'te. E-postaların ortak kabuğu
 * (`emailLayout`, `esc`, `FONT`) öteki e-postalar için dışa açık.
 */

import type { BranchScope } from "@/lib/branches";
import { button, C, callout, divider, emailShell, esc, FONT, heading, para, pill, rows as kitRows, sectionTitle, TABLE, TONE, type Tone } from "@/lib/email-kit";
import { calismaIletisi } from "@/lib/calisma-iletisi";
import { CASH_OUT_INVOICES_HREF } from "@/lib/cash-outs";
import { markaAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { dilYereli, type Dil } from "@/lib/dil";
import { ortakBicim, paraDilde } from "@/lib/dil/ortak-bicim";
import { dateTR, type ParaBicimi } from "@/lib/format";
import { digestItemInGroup } from "@/lib/notify-recipients";
import { holdInScope, holdReasonSentence, holdsSummary, HOLDS_HREF } from "@/lib/price-hold";
import { DOCS_HREF } from "@/lib/staff-docs";
import { ozetEpostaMetin } from "@/lib/ozet-eposta-metin";
import { ANA_PARA_BICIMI } from "@/lib/para";
import { MAGAZA_STOK_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { boyAdi } from "@/lib/recipe-change";
import { daysLeftLabel, longDateTR, monthShortTR, type NotifyStage, type UpcomingItem } from "@/lib/reminders";
import type { InvoiceBranchRef } from "@/lib/upcoming-scope";
import { ayriBaglantiyla, okumaSuresiDoldu } from "@/server/db";
import { baglantiSinifi } from "@/server/db/kapali";

export const APP_URL = (process.env.APP_URL?.trim() || "https://ladmin.laffogato.net").replace(/\/+$/, "");

/** HTML'e giden her kullanıcı metni buradan geçer (email-kit'inki; eski içe aktarmalar için burada da) */
export { esc, FONT };

/** Aşamanın tonu (gecikmiş kırmızı, bugün turuncu, yaklaşan gri); adı, etiketi ve kelimesi ozet-eposta-metin.ts `asama` */
const STAGE_TONE: Record<NotifyStage, Tone> = { overdue: "bad", due: "warn", before: "neutral" };
const STAGE_ORDER: NotifyStage[] = ["overdue", "due", "before"];

/** Sabah e-postasının Paraşüt bölümü: son e-postadan bu yana gelen faturalar, kontrol bekleyenler, eşitleme hatası */
export interface DigestInvoices {
  /** unpaid + dueDate: e-faturadaki vadesi gelmemiş (Ödemeler'e düşen) fatura */
  items: { supplier: string; date: string; payable: number; category: string; needsReview: boolean; unpaid?: boolean; dueDate?: string | null }[];
  /** Kontrol bekleyen bütün faturalar (kategorisi tahminle yazılmış ya da mal alışı sayılmayan) */
  reviewCount: number;
  /**
   * Bunların kalemi hammaddeye bağlı ama kategorisi mal alışı olmayanları (E-07): kategorisi tahmin değil, mal alışı
   * sayılmıyor; yoksa 0
   */
  stockOnlyCount?: number;
  /**
   * Kasadan faturalı alımlar (denetim E-42): faturası Faturalar'da yok, Aylık harcamalar'a yazılmadı; sayı ve özet
   * ("Migros 2.400 ₺ ve 1 alım daha"); `duplicates`: Aylık harcamalar'a yazılmışken faturası sonradan gelenler (iki kez
   * sayılıyor, inceleme D2). Tek başına e-postayı göndermez; giden e-postanın Paraşüt bölümünde söylenir
   */
  cashOuts?: { count: number; summary: string; duplicates?: number } | null;
  /** Son eşitleme başarısızsa mesajı */
  syncError?: string | null;
  /**
   * Onay bekleyen hammadde fiyatları (Paraşüt faturasında şimdikinden %40'tan fazla farklı; docs/PARASUT.md 5b): hepsinin
   * sayısı, son Paraşüt bölümlü e-postadan beri gelenler (`fresh`: yalnız bunlar e-postayı gönderir ve konuya girer) ve
   * hammadde başına fark
   */
  priceHolds?: { count: number; fresh: number; items: { name: string; pct: number | null }[] } | null;
}

/** Paraşüt bölümünde e-postayı tek başına gönderen haber: yeni fatura, eşitleme hatası, yeni onaya düşen fiyat */
export function invoiceNewsOf(i: DigestInvoices): boolean {
  return i.items.length > 0 || Boolean(i.syncError) || (i.priceHolds?.fresh ?? 0) > 0;
}

/**
 * Fatura bölümünün kalemlerinin şubesi (şube ayrımı doğrulaması, 27 Kasım 2026): şubeye bağlı alıcı grubunun bölümü
 * bununla süzülür (`groupInvoiceSection`). Dizilerin sırası `DigestInvoices`'takiyle aynı
 */
export interface DigestInvoiceRefs {
  /** Yeni faturaların şubesi (`items` sırasıyla) */
  items: InvoiceBranchRef[];
  /** Kontrol bekleyen faturalar: şubesi ve mal alışı sayılmayan mı (E-07) */
  review: (InvoiceBranchRef & { stockOnly: boolean })[];
  /** Onay bekleyen fiyatlar: önerinin faturasının şubesi ve son Paraşüt bölümlü gönderimden beri mi geldi */
  holds: { name: string; pct: number | null; branch: string | null; fresh: boolean }[];
}

/** Onay bekleyen fiyatların satırı (yoksa null): hepsinin sayısı, son gönderimden beri gelenler, hammadde başına fark */
export function digestHoldsPart(holds: DigestInvoiceRefs["holds"]): DigestInvoices["priceHolds"] {
  return holds.length ? { count: holds.length, fresh: holds.filter((h) => h.fresh).length, items: holds.map(({ name, pct }) => ({ name, pct })) } : null;
}

/**
 * Şubeye bağlı alıcı grubunun fatura bölümü (şube ayrımı doğrulaması, 27 Kasım 2026): yeni faturalar ve kontrol
 * bekleyenler yalnız grubun şubelerinin (işletme geneli ve şubesi seçilmemiş fatura firmaya giden e-postada; şube ayrımı 3,
 * 2 Aralık 2026: `digestItemBranch` + `digestItemInGroup`), onay bekleyen fiyatlar önerinin faturasının şubesiyle (`holdInScope`:
 * şubesi boş faturanın önerisi her gruba). Eşitleme hatası hesabın (her grupta); kasadan faturalı alımları çağıran süzer.
 * Önceden yalnız kasadan faturalı alımlar süzülüyordu: Marina'ya bağlı alıcıların e-postası Tuzla'nın yeni faturasını
 * adıyla ve tutarıyla listeliyor, sayılara katıyordu. Boş grup (bütün şubeler) olduğu gibi
 */
export function groupInvoiceSection(invoices: DigestInvoices, refs: DigestInvoiceRefs, branchIds: readonly string[], hasFirmGroup = true): DigestInvoices {
  if (!branchIds.length) return invoices;
  const inGroup = (ref: InvoiceBranchRef | undefined) => digestItemInGroup(ref && ref.branchId && !ref.companyWide ? ref.branchId : null, branchIds, hasFirmGroup);
  const review = refs.review.filter(inGroup);
  return {
    ...invoices,
    items: invoices.items.filter((_, i) => inGroup(refs.items[i])),
    reviewCount: review.length,
    stockOnlyCount: review.filter((r) => r.stockOnly).length,
    priceHolds: digestHoldsPart(refs.holds.filter((h) => branchIds.some((id) => holdInScope(h.branch, id)))),
  };
}

/** Fiyat onayı kartı (Hammaddeler) */
const HOLDS_LINK = `${APP_URL}${HOLDS_HREF}`;

/**
 * Kontrol bekleyen faturaların cümlesi: kategorisi tahminle yazılanlar ve mal alışı sayılmayanlar (kalemi hammaddeye
 * bağlı, kategorisi mal alışı değil; E-07) ayrı söylenir
 */
function reviewSentence(inv: Pick<DigestInvoices, "reviewCount" | "stockOnlyCount">, dil: Dil): string {
  const m = ozetEpostaMetin(dil);
  const stockOnly = Math.min(inv.stockOnlyCount ?? 0, inv.reviewCount);
  const guessed = inv.reviewCount - stockOnly;
  return [
    guessed ? m.kategoriTahmin(guessed) : "",
    stockOnly ? m.malAlisiDegil(stockOnly) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Kasadan faturalı alımların cümlesi (E-42; zil ve Bugün'deki gibi) */
function cashOutSentence(c: { count: number; summary: string; duplicates?: number }, dil: Dil, html = true): string {
  const m = ozetEpostaMetin(dil);
  return [
    c.count ? m.kasadanAlim(c.count, html ? esc(c.summary) : c.summary) : "",
    c.duplicates ? m.ikiKez(c.duplicates) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** E-postada listelenen en fazla yeni fatura (kalanı "ve N fatura daha") */
const MAX_INVOICE_ROWS = 10;

/** Sabah e-postasının zam bölümü: son e-postadan bu yana zamlanan hammaddeler ve fiyatı hedefin altına düşen ürünler */
export interface DigestPrices {
  /**
   * Birim fiyatlar ₺/gr, ₺/ml ya da ₺/adet (e-postada kg, L, adet başına yazılır). `monthly`: zammın ayda götürdüğü kâr
   * (TL, price-loss.ts); satış ayı yoksa null ya da yok
   */
  changes: { name: string; unit: string; before: number; after: number; pct: number; monthly?: number | null }[];
  products: { name: string; size: string; price: number; suggestedPrice: number; basis: "target" | "keep"; ratioBefore: number; ratioAfter: number }[];
  /** Maliyet oranı hedefin üstüne çıkan, fiyatı önerilenin altındaki bütün ürünler (listede ilk MAX_PRICE_ROWS) */
  productCount: number;
  /** Bu zamların ayda toplam kâr kaybı (TL) ve dayanağı olan satış ayı (YYYY-MM); satış verisi yoksa null ya da yok */
  monthlyTotal?: number | null;
  basisMonth?: string | null;
}

const MAX_PRICE_ROWS = 6;
const pctText = (v: number, dil: Dil) => ozetEpostaMetin(dil).yuzde(Math.round(v * 100));
/** Zammın ayda götürdüğü kâr: "ayda ≈ 690 ₺" (1 ₺'den azsa ya da satış ayı yoksa boş) */
const monthlyText = (para: ParaBicimi, v: number | null | undefined, dil: Dil) => (v != null && v >= 1 ? ozetEpostaMetin(dil).aydaYaklasik(para.tl(v)) : "");
/** Zam bölümünün başlığının altındaki cümle (satış ayı yoksa ya da kayıp 1 ₺'den azsa boş) */
function lossSentence(para: ParaBicimi, p: DigestPrices, dil: Dil): string {
  if (p.monthlyTotal == null || p.monthlyTotal < 1 || !p.basisMonth) return "";
  return ozetEpostaMetin(dil).zamKaybi(para.tl(p.monthlyTotal), ortakBicim(dil).monthLabel(p.basisMonth));
}
/** Birim maliyet okunur birimle: ₺/gr → ₺/kg, ₺/ml → ₺/L */
function perUnit(para: ParaBicimi, v: number, unit: string, dil: Dil): string {
  if (unit === "gr") return `${para.money(v * 1000)}/kg`;
  if (unit === "ml") return `${para.money(v * 1000)}/L`;
  return `${para.money(v)}/${ozetEpostaMetin(dil).birim(unit)}`;
}

/**
 * Sabah e-postasının sistem bölümü: dün çalışmayan ya da hata veren sabah işi, bu sabah çalışmayan Paraşüt işi
 * (src/lib/job-health.ts › emailProblems). Gövdenin en üstünde durur.
 */
export interface DigestSystem {
  items: { title: string; body: string }[];
}
/** Sistem uyarılarının panelde açıldığı yer (Ayarlar › Günlük işler) */
const JOBS_LINK = `${APP_URL}/panel/ayarlar#isler`;

// ---------------------------------------------------------------- Ek kutular (docs/planlar/CRITIQUE2.md R11)

/**
 * Sabah e-postasının ek kutusu. Her grup kendi kutusunu kendi saf modülünde kurar ve sınar; kaynağını
 * src/server/notify/digest-extras.ts › DIGEST_EXTRA_SOURCES'a bir satırla ekler.
 */
export interface DigestBox {
  /** Kutunun başlığı, ör. "Komisyon ve hakediş" */
  title: string;
  /**
   * Satırlar: `strong` kalın ilk satır (varsa metin altına geçer); `tone` satırın rengi (kötü kırmızı, uyarı turuncu,
   * sönük gri ve küçük). Metin sarılır (telefonda taşmaz); tutarı money() / tl() ile yazın: sayı ile ₺ ayrılmaz. `href` ve
   * `link`: satırın kendi bağlantısı (kutununkiyle aynı kural)
   */
  lines: { strong?: string; text: string; tone?: "bad" | "warn" | "muted"; href?: string; link?: string }[];
  /** APP_URL'siz panel yolu (ör. "/panel/komisyonlar"); fotoğraf ya da Blob adresi asla: /panel dışı yol panelin girişine düşer */
  href: string;
  /** Bağlantı metni, ör. "Komisyon & hakediş'te aç" (sonuna "→" eklenir; düğme de bunu yazar) */
  link: string;
  /** Konuya eklenen parça; null: konuya girmez (konuya yazılacak başka hiçbir şey yoksa yerine kutunun adı, `title`) */
  subjectPart: string | null;
  /**
   * Ödeme, sistem uyarısı, fatura, kontrol bekleyen ya da fiyat onayı yoksa e-postanın başlığı; null: kutu başlığa aday
   * olmaz (sıra öteki kutuya, sonra zama geçer). Başlık olacak başka hiçbir şey yoksa kutunun konu parçası (ilk harfi
   * büyük), o da yoksa adı: kutulu e-posta "Bugün yeni bir şey yok" demez
   */
  headline: string | null;
}

/**
 * renderDigest'in 6. bağımsız değişkeni: komisyon (komisyon grubu), kontrol (kontrol), onay bekleyen personel istekleri
 * (dalga 10; docs/ONAYLAR.md) ve personel belgeleri. (Satış tahmininin `forecast` yuvası, 4 Kasım 2026'da tahminle
 * birlikte kaynağı kalkan boş kutu, L9'da kaldırıldı.)
 */
export interface DigestExtras {
  commission?: DigestBox | null;
  kontrol?: DigestBox | null;
  approvals?: DigestBox | null;
  /** Personel belgeleri: bitişe 30 gün kala ve bitince, her aşama bir kez (docs/PERSONEL-BELGE.md) */
  staffDocs?: DigestBox | null;
  /** Azalan ürünler: şube başına bir satır, her haber bir kez (src/lib/az-kalan-haberi.ts) */
  azKalan?: DigestBox | null;
}

/**
 * Birden çok şubeli alıcı grubunda kutuyu yeniden kurmak için (mergeGroupExtras): şubenin kutuyu kurduğu veri (`facts`)
 * ve bütün şubelerin verisinden tek kutu kuran saf işlev. Kutunun konu parçası ve başlığı sayı taşır ("3 personel
 * belgesinin süresi doldu"); satırları yan yana koymak yetmez. Satır sınırı ve "ve N … daha" satırı da böylece toplama
 * uygulanır. Gövdeye girmez; kurmak için regroupable()
 */
export interface DigestRegroup {
  facts: unknown;
  build(all: readonly unknown[]): DigestBox | null;
  /**
   * Kutu, verilen şubelerin kayıtları çıkarılınca (PN09-eksik): yabancı para birimli kasaların kendi kayıtları (o şubenin
   * belgesi, kontrol listesi) Türk lirası haberi sayılmasın diye (digest-extras.ts extrasNewsWithout). Kaynak şubeyi
   * bilmiyorsa yok: kutu olduğu gibi sayılır
   */
  without?(branchIds: ReadonlySet<string>): DigestBox | null;
}

/**
 * DigestRegroup'u türüyle kurar: `build` bütün şubelerin `facts`'ini grubun sırasıyla alır. `drop` verilirse (kaydın şubesi
 * biliniyorsa) verilen şubelerin kayıtlarını çıkarır; kutu onunla yeniden kurulur (`without`)
 */
export function regroupable<T>(facts: T, build: (all: readonly T[]) => DigestBox | null, drop?: (facts: T, branchIds: ReadonlySet<string>) => T): DigestRegroup {
  return {
    facts,
    build: build as (all: readonly unknown[]) => DigestBox | null,
    ...(drop ? { without: (ids: ReadonlySet<string>) => build([drop(facts, ids)]) } : {}),
  };
}

/** Kaynağın bulduğu kutu ve gönderimden sonra notification_log'a yazılacak anahtarlar (ör. "komisyon:<uyarı>", "kontrol:<gün>") */
export interface DigestExtraLoad {
  box: DigestBox;
  logKeys: string[];
  /** Birden çok şubeli grupta kutuyu bütün şubelerin verisinden yeniden kurmak için; yoksa satırlar yan yana eklenir */
  regroup?: DigestRegroup;
  /** Yeni ama kutuya sığmadığı için söylenmeyen kalemlerin günlük anahtarları (yalnız varsa) */
  sigmayan?: string[];
}

/**
 * Yükleyiciye: önizlemede (`preview`) hiçbir şey yazmaz (okuyan yol), gönderimde ilk kayıt gibi yazımlar serbest.
 * `scope`: şubeye bağlı alıcının e-postası (şube kapsamı C P1-11); kontrol listeleri ve onay bekleyenler yalnız o şubenin.
 * Verilmezse bütün şubeler
 */
export interface DigestExtraCtx {
  preview: boolean;
  scope?: BranchScope;
  /**
   * Günlük anahtarının bu e-postadaki adı (PN09-eksik): yabancı para birimli şubenin özeti anahtarı şube ekiyle okur ve döner
   * (yabanciGunlukAnahtari; digest-extras.ts loadForeignDigestExtras). Verilmezse anahtarın kendisi (Türk lirası e-postaları)
   */
  logKey?: (key: string) => string;
  /** Bu alıcıların daha önce aldığı günlük anahtarları (bir dili düşmüş gönderim; docs/BILDIRIMLER.md): bildirilmiş sayılır */
  gitmis?: ReadonlySet<string>;
  /** Kutunun dili (alıcının); verilmezse Türkçe. Kutunun olup olmayacağı ve günlük anahtarları dilden bağımsızdır */
  dil?: Dil;
}

/**
 * Ek kutu kaynağı (DIGEST_EXTRA_SOURCES'ın bir satırı). `news`: kutu varsa e-posta gider (yeni bir şey var sayılır);
 * `news: false` kutu yalnız zaten giden e-postaya eklenir (konuya ve başlığa da girmez). `load` boş dönerse (null) kutu yok.
 */
export interface DigestExtraSource {
  key: keyof DigestExtras;
  news: boolean;
  load(today: string, ctx: DigestExtraCtx): Promise<DigestExtraLoad | null>;
}

/** Ek kutuların anahtarları, e-postadaki sırayla (birden çok şubeli alıcı grubu bunlarla birleştirir: mergeGroupExtras) */
export const DIGEST_EXTRA_KEYS = ["commission", "kontrol", "approvals", "staffDocs", "azKalan"] as const satisfies readonly (keyof DigestExtras)[];

/**
 * Ek kutuların bağlandığı ekran (PN09; kutunun düğmesi oraya gider): yabancı para birimli şubenin özetinde kutu yalnız bu
 * ekran o şubenin para biriminde açıksa yüklenir (digest-extras.ts loadForeignDigestExtras, src/lib/ozet-para.ts
 * ozetBolumuAcik). Türk lirası özetinde her kutu bugünkü gibi. Yeni kutu buraya da girer (tip her anahtarı ister)
 */
export const DIGEST_EXTRA_EKRANI = {
  commission: "/panel/komisyonlar",
  kontrol: "/panel/kontrol/gecmis",
  approvals: "/panel/onaylar",
  staffDocs: DOCS_HREF,
  azKalan: MAGAZA_STOK_YOLU,
} as const satisfies Record<keyof DigestExtras, string>;

/**
 * Birden çok şubeli alıcı grubunun ek kutuları (digest.ts branchGroupExtras): şube şube yüklenen sonuçlarda aynı kutu
 * bütün şubelerin verisinden yeniden kurulur (kaynağın `regroup`'u): konu parçası, başlık ve ön başlık toplamı söyler,
 * satır sınırı ve "ve N … daha" satırı bir kez ve sonda. `regroup`'u olmayan kutunun satırları yan yana eklenir; başlık,
 * bağlantı ve konu parçası ilk şubeninki. Özet satırının (`parts`) şube parçaları birleşen kutunun parçasıyla değişir.
 * Bütün kutular (L9'a dek elle yazılmış listede personel belgeleri yoktu: üç ve daha çok kasalı işletmede o kutu düşüyordu)
 */
export function mergeGroupExtras(results: readonly DigestExtrasResult[]): DigestExtrasResult {
  if (results.length === 1) return results[0];
  const extras: DigestExtras = {};
  let parts = [...new Set(results.flatMap((r) => r.parts))];
  for (const key of DIGEST_EXTRA_KEYS) {
    const own = results.filter((r) => r.extras[key]);
    const boxes = own.map((r) => r.extras[key]!);
    if (!boxes.length) continue;
    if (boxes.length === 1) {
      extras[key] = boxes[0];
      continue;
    }
    const regroups = own.map((r) => r.regroup?.[key]);
    const rebuilt = regroups.every((g) => g) ? regroups[0]!.build(regroups.map((g) => g!.facts)) : null;
    const box = rebuilt ?? { ...boxes[0], lines: boxes.flatMap((b) => b.lines) };
    extras[key] = box;
    // Özet satırı: şubelerin parçaları yerine birleşen kutunun parçası (ilkinin yerinde)
    const old = new Set(boxes.map((b) => b.subjectPart || b.title));
    const at = parts.findIndex((p) => old.has(p));
    if (at >= 0) parts = [...parts.slice(0, at), box.subjectPart || box.title, ...parts.slice(at).filter((p) => !old.has(p))];
  }
  // Şubelerden birinde bile okunamayan kutu birleşen e-postada eksiktir
  const okunamayan = DIGEST_EXTRA_KEYS.filter((key) => results.some((r) => r.okunamayan?.includes(key)));
  const logKeys = [...new Set(results.flatMap((r) => r.logKeys))];
  const sigmayan = [...new Set(results.flatMap((r) => r.sigmayan ?? []))].filter((k) => !logKeys.includes(k));
  return {
    extras,
    news: results.some((r) => r.news),
    logKeys,
    parts: [...new Set(parts)],
    ...(sigmayan.length ? { sigmayan } : {}),
    ...(okunamayan.length ? { okunamayan, ...(results.some((r) => r.gecici) ? { gecici: true } : {}) } : {}),
  };
}

/** Kutunun günlük anahtarlarının başı: kutusu okunamayan gruba söylenmemiş kalem, öbür grubun gönderimiyle bitmiş sayılmasın */
export const DIGEST_EXTRA_ANAHTARI: Record<keyof DigestExtras, string | null> = { commission: "komisyon:", kontrol: "kontrol:", approvals: "onaylar:", staffDocs: "belge:", azKalan: "azkalan:" };

/** Kaynakların toplu sonucu: e-postanın kutuları, "yeni bir şey var mı"ya katkısı, tekil anahtara ve günlüğe giden anahtarlar */
export interface DigestExtrasResult {
  extras: DigestExtras;
  news: boolean;
  logKeys: string[];
  /** Haber olan kutuların konu parçaları, parçası olmayanın adı (bildirimdeki ve önizlemedeki özet satırı için) */
  parts: string[];
  /** Kutuyu yeniden kurmanın verisi (kaynak verdiyse; birden çok şubeli grup için, mergeGroupExtras) */
  regroup?: Partial<Record<keyof DigestExtras, DigestRegroup>>;
  /** Yeni ama kutusuna sığmayan kalemler (yalnız varsa): bu e-posta onları söylemez, öbür grubunki söylese de bitmezler */
  sigmayan?: string[];
  /** Okunamayan haber kutuları (hata ya da süre), yalnız varsa: kutunun olmaması "haber yok" demek değildir */
  okunamayan?: (keyof DigestExtras)[];
  /** Okunamayanlardan biri süre ya da veritabanı kesintisi yüzünden (yalnız öyleyse): yeniden denemek işe yarar */
  gecici?: true;
}

/** Okuma süre ya da veritabanı kesintisi yüzünden mi düştü: gün içinde yeniden denemek yalnız o zaman işe yarar */
export const yenidenDenenir = (e: unknown): boolean => okumaSuresiDoldu(e) || baglantiSinifi(e) !== null;

/** Bir kaynağın en çok bekletebileceği süre; aşan ya da hata veren kutu e-postaya girmez, e-postayı bozmaz */
export const DIGEST_EXTRA_MS = 4_000;

/**
 * Ek kutuları aynı anda yükler: her biri en çok `ms`, kendi bağlantısıyla (ayriBaglantiyla: takılan kutu ne ortak havuzu ne
 * öbür kutuyu bekletir); hata veren ya da süresi dolan kaynak atlanır, günlüğe ve `okunamayan`'a yazılır. Asla hata fırlatmaz.
 * Aynı anahtarda listede önce gelen kaynağın kutusu geçer. Kaynak yoksa sonuç boş: e-posta, konusu, tekil anahtarı ve günlük
 * satırları kutusuz hâliyle birebir aynı kalır.
 */
export async function collectDigestExtras(sources: readonly DigestExtraSource[], today: string, ctx: DigestExtraCtx, ms = DIGEST_EXTRA_MS): Promise<DigestExtrasResult> {
  const dusen = new Set<DigestExtraSource>();
  let gecici = false;
  const loaded = await Promise.all(
    sources.map(async (src) => {
      try {
        // Bir bağlantı: şube e-postalarında kutular şube başına yeniden yüklenir, sunucunun bağlantı sınırına yaklaşılmasın
        return await ayriBaglantiyla(ms, () => src.load(today, ctx), 1);
      } catch (e) {
        if (okumaSuresiDoldu(e)) console.error(`Sabah e-postası ek kutusu (${src.key}): ${ms / 1000} sn içinde yüklenemedi`);
        else console.error(`Sabah e-postası ek kutusu (${src.key})`, e);
        if (src.news) {
          dusen.add(src);
          gecici ||= yenidenDenenir(e);
        }
        return null;
      }
    }),
  );
  const extras: DigestExtras = {};
  const keys = new Set<string>();
  const parts: string[] = [];
  const sigmayan: string[] = [];
  let regroup: DigestExtrasResult["regroup"];
  let news = false;
  sources.forEach((src, i) => {
    const r = loaded[i];
    if (!r?.box || extras[src.key]) return;
    extras[src.key] = r.box;
    if (r.regroup) (regroup ??= {})[src.key] = r.regroup;
    for (const k of r.logKeys ?? []) if (k) keys.add(k);
    sigmayan.push(...(r.sigmayan ?? []));
    const isNews = src.news;
    news ||= isNews;
    // Konu parçası olmayan haber kutusu özet satırına adıyla girer (tek haberse özet boş kalmasın: "Bugün: .")
    const part = r.box.subjectPart || r.box.title;
    if (isNews && part) parts.push(part);
  });
  const okunamayan = sources.filter((src) => dusen.has(src)).map((src) => src.key);
  return { extras, news, logKeys: [...keys], parts, ...(regroup ? { regroup } : {}), ...(sigmayan.length ? { sigmayan } : {}), ...(okunamayan.length ? { okunamayan, ...(gecici ? { gecici: true as const } : {}) } : {}) };
}

/**
 * Kutu tonları (email-kit): komisyon, kontrol, onay bekleyenler, personel belgeleri ve azalan ürünler turuncu (fiyat onayı kutusu gibi),
 * tahmin gri (bilgi)
 */
const BOX_TONE: Record<keyof DigestExtras, Tone> = { commission: "warn", kontrol: "warn", approvals: "warn", staffDocs: "warn", azKalan: "warn" };
/** Kutu satırının rengi: kötü kırmızı, uyarı turuncu, sönük gri ve küçük (metin anlamı taşır, renk yalnız vurgu) */
const LINE_STYLE: Record<NonNullable<DigestBox["lines"][number]["tone"]>, string> = {
  bad: `color:${TONE.bad.fg}`,
  warn: `color:${TONE.warn.fg}`,
  muted: `color:${C.mute};font-size:13px;line-height:19px`,
};
/** İlk harf büyük, dilin kuralıyla (Türkçede "i" → "İ"): konu parçası küçük harfle başlayabilir ("dünkü kapanış listesi eksik") */
const upperFirst = (v: string, dil: Dil) => `${v.charAt(0).toLocaleUpperCase(dilYereli(dil))}${v.slice(1)}`;

/**
 * Kutunun bağlantısı: yalnız panelin bir yolu (harf, rakam, tire, alt çizgi; sorgu ve # serbest). Başka her adres
 * (fotoğraf, Blob, dış site, ".." ya da %2e ile yukarı çıkan yol) panelin girişine düşer.
 */
const PANEL_PATH = /^\/panel(?:\/[\w-]+)*\/?(?:[?#]\S*)?$/;
const boxUrl = (href: string) => `${APP_URL}${PANEL_PATH.test(href) ? href : "/panel"}`;

/**
 * Ek kutunun HTML'i: fiyat onayı kutusu gibi yumuşak renkli not kutusu (email-kit callout); kalın başlık, satırlar,
 * altta bağlantı. Uzun metin sarılır (telefonda taşmaz)
 */
function boxHtml(b: DigestBox, key: keyof DigestExtras, top: number): string {
  const lines = b.lines.map((l) => {
    const style = l.tone ? `;${LINE_STYLE[l.tone]}` : "";
    const body = l.strong ? `<strong>${esc(l.strong)}</strong>${l.text ? `<br>${esc(l.text)}` : ""}` : esc(l.text);
    const link = l.href && l.link ? `<br><a href="${esc(boxUrl(l.href))}" style="color:${TONE[BOX_TONE[key]].fg};font-weight:600;text-decoration:underline">${esc(l.link)} →</a>` : "";
    return `<div style="margin-top:8px${style}">${body}${link}</div>`;
  });
  return callout(BOX_TONE[key], [], { title: b.title, html: lines.join(""), linkHref: boxUrl(b.href), linkLabel: b.link, top });
}

// ---------------------------------------------------------------- Sabah e-postasının yerel parçaları

const NUM = "font-variant-numeric:tabular-nums";
/** Bölünmez boşluk (U+00A0; kaçış gerekmez): "faturalar · 3" telefonda bölünmesin, sayı tek başına alt satıra düşmesin */
const NB = "\u00a0";

/**
 * Liste satırı (ödeme, fatura, zam, ürün): solda isteğe bağlı karo, ortada kalın ad ve altında gri ayrıntı (sarılır),
 * sağda tutar (sarılmaz). email-kit'in rowHtml'i düz metin ve tek renkli alt satır aldığı için yerel; ölçü ve renk
 * kitten. Argümanlar hazır (kaçışlı) HTML
 */
function listRow(o: { lead?: string | null; titleHtml: string; metaHtml?: string | null; valueHtml: string; first: boolean }): string {
  const border = o.first ? "" : `border-top:1px solid ${C.hair};`;
  return `<tr>${o.lead ? `\n  <td width="44" style="${border}width:44px;padding:14px 14px 14px 0;vertical-align:top">${o.lead}</td>` : ""}
  <td style="${border}padding:14px 0;vertical-align:top;font-family:${FONT};word-break:break-word">
    <div style="font-size:15px;line-height:22px;font-weight:600;color:${C.ink}">${o.titleHtml}</div>${o.metaHtml ? `\n    <div style="font-size:13px;line-height:19px;color:${C.mute};margin-top:2px">${o.metaHtml}</div>` : ""}
  </td>
  <td align="right" style="${border}padding:14px 0 14px 16px;vertical-align:top;white-space:nowrap;font-family:${FONT};font-size:15px;line-height:22px;font-weight:600;color:${C.ink};${NUM}">${o.valueHtml}</td>
</tr>`;
}
const listTable = (list: string[]) => `<table ${TABLE} style="border-collapse:collapse">${list.join("\n")}</table>`;

/** Ödeme satırının tarih karosu: üstte ay (aşamanın tonuyla), altta gün */
function dateTile(dueDate: string, stage: NotifyStage, dil: Dil): string {
  const t = TONE[STAGE_TONE[stage]];
  return `<table role="presentation" width="44" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;width:44px;border-radius:12px;overflow:hidden;border:1px solid ${C.line}">
      <tr><td align="center" style="background:${t.bg};color:${t.fg};font-family:${FONT};font-size:11px;line-height:17px;font-weight:700;letter-spacing:0.02em">${esc(monthShortTR(dueDate, dil))}</td></tr>
      <tr><td align="center" style="background:${C.card};color:${C.ink};font-family:${FONT};font-size:18px;line-height:27px;font-weight:700;${NUM}">${Number(dueDate.slice(8, 10))}</td></tr>
    </table>`;
}

/** Satır içinde vurgulanan kısa öbek (vade, kontrol edin, yeni maliyet oranı): tonun mürekkebiyle kalın, bölünmez */
const toneSpan = (tone: Tone, html: string) => `<span style="color:${TONE[tone].fg};font-weight:600;white-space:nowrap">${html}</span>`;
/** Bölünmeyen kısa öbek ("şimdi 120 ₺") */
const keep = (html: string) => `<span style="white-space:nowrap">${html}</span>`;

/** Kart içi bağlantı satırı ("Önerilen fiyatlara bak →") */
const linkLine = (href: string, label: string, top = 14) =>
  `<p style="margin:${top}px 0 0;font-family:${FONT};font-size:14px;line-height:21px"><a href="${esc(href)}" style="color:${C.ink};font-weight:600;text-decoration:underline">${esc(label)} →</a></p>`;

/** Düğmenin altındaki ortalı küçük not (email-kit'in para'sı sola yaslı) */
const centerNote = (text: string) =>
  `<p style="margin:16px 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:${C.mute};text-align:center;word-break:break-word">${esc(text)}</p>`;

/** Ek kutunun düz metni: boş satır, başlık, satırlar, bağlantı */
const boxText = (b: DigestBox) => ["", b.title, ...b.lines.flatMap((l) => [`- ${l.strong ? `${l.strong}${l.text ? `: ${l.text}` : ""}` : l.text}`, ...(l.href && l.link ? [`  ${l.link}: ${boxUrl(l.href)}`] : [])]), `${b.link}: ${boxUrl(b.href)}`];

/**
 * E-postaların ortak kabuğu: üstte L'Af başlığı ve tarih, ortada beyaz kart (`card`), altta alıcı notu. `card` ve
 * `brandSub` hazır (kaçışlı) HTML; `footer` düz metin (kaçışı burada; verilmezse bildirim adresleri notu).
 */
export function emailLayout(o: { subject: string; preheader: string; brandSub: string; today: string; card: string; footer?: string; marka?: EpostaMarkasi; dil?: Dil }): string {
  // Tasarım tek yerde: src/lib/email-kit.ts (ferah kart, telefonda tek sütun)
  return emailShell({ subject: o.subject, preheader: o.preheader, brandSubHtml: o.brandSub, dateLabel: longDateTR(o.today, o.dil), cardHtml: o.card, footer: o.footer ?? ozetEpostaMetin(o.dil ?? "tr").altNot, marka: o.marka, dil: o.dil });
}

/** Şubeye bağlı alıcının e-postasında kapsam notu (renderDigest `branch`) */
export function branchDigestNote(branch: string, dil: Dil = "tr"): string {
  return ozetEpostaMetin(dil).subeNotu(branch);
}

/**
 * Günlük sabah e-postası, ortak e-posta tasarımıyla (src/lib/email-kit.ts: ferah kart, satır içi stiller ve tablolar,
 * telefonda tek sütun). Üstte kitin başlığı (h1) ve aşamaların rozetleri, varsa sistem uyarıları, aşamalara göre
 * ödemeler (tarih karosu, sağa hizalı tutar), Paraşüt'ten gelen yeni faturalar, renkli not kutuları (kırmızı sorun,
 * turuncu uyarı; kelime yanında), en altta tam genişlikte düğme. Ödeme yoksa yalnız
 * öteki bölümler. Gövde sırası: sistem, ödemeler, faturalar, kontrol bekleyen, fiyat onayı, ek kutular (komisyon,
 * kontrol, onay bekleyenler), zam, tahmin kutusu, düğme.
 *
 * Konu (öncelik sırasıyla; ötekiler " · " ile, hep aynı sırada eklenir: yeni fatura, yeni fiyat onayı, zam, komisyon,
 * kontrol, onay bekleyenler): ödeme varsa "Ödeme hatırlatması: …" (+ önce sistem uyarısı); yoksa sistem uyarısı varsa "Sistem uyarısı:
 * <ilk başlık>"; yoksa yeni faturasız eşitleme hatası "Paraşüt eşitlemesi başarısız"; yoksa yeni fatura, kontrol
 * bekleyen, yeni fiyat onayı, komisyon ya da kontrol kutusundan ilki "Sabah özeti: …"; yoksa zam, yoksa (konu parçası
 * olmayan) komisyon ya da kontrol kutusunun adı, yoksa "bugün yeni bir şey yok". Başlık da aynı sırayla (kutunun
 * `headline`'ı fiyat onayından sonra, zamdan önce; başlıksız kutu en sonda konu parçası ya da adıyla). Bölüm ve kutu
 * ekleyenler konuya yalnız kendi parçasını katar; sırayı burası belirler. Tahmin kutusu konuya, başlığa ve düğmeye hiç
 * girmez. `extras` verilmezse (ya da kutusuzsa) e-posta eskisiyle birebir aynı.
 *
 * `branch` (şube kapsamı C P1-11): adresi tek şubeye bağlı alıcının e-postası; konu şubenin adıyla başlar ("Marina:
 * Ödeme hatırlatması: …"), kartın üstü şubeyi ve kapsamı söyler. Verilmezse (bütün şubeler) e-posta eskisiyle aynı. `note`:
 * kartın üstündeki kapsam notu, şube adı olmadan da ("Türk lirası şubeleri" grubu; src/lib/notify-recipients.ts ANA_GRUP_NOTU).
 */
export function renderDigest(
  rows: { item: UpcomingItem; stage: NotifyStage }[],
  today: string,
  invoices?: DigestInvoices | null,
  prices?: DigestPrices | null,
  system?: DigestSystem | null,
  extras?: DigestExtras | null,
  branch?: string | null,
  note?: string,
  marka?: EpostaMarkasi,
  dil?: Dil,
) {
  // Türk lirası grupları (firmaya giden e-posta, Tuzla ve Marina'ya bağlı alıcılar, deneme): ana para biriminin işlevleri
  return renderDigestPara({ para: ANA_PARA_BICIMI, rows, today, invoices, prices, system, extras, branch, note, marka, dil });
}

/** Sabah özetinin girdisi: `para` zorunlu (varsayılanı yok); `note` kartın üstündeki kapsam notu (verilmezse şube grubunun notu) */
export interface DigestRender {
  para: ParaBicimi;
  rows: { item: UpcomingItem; stage: NotifyStage }[];
  today: string;
  invoices?: DigestInvoices | null;
  prices?: DigestPrices | null;
  system?: DigestSystem | null;
  extras?: DigestExtras | null;
  branch?: string | null;
  /** Kartın üstündeki kapsam notu; verilmezse şube grubununki, o da yoksa yok */
  note?: string;
  /** Kapsamdaki şubelerin markası (src/lib/eposta-marka.ts kapsaminMarkasi); verilmezse L'Affogato */
  marka?: EpostaMarkasi;
  /** Alıcının dili (docs/BILDIRIMLER.md › Alıcının dili); verilmezse Türkçe. Kutular ve kalemler bu dilde yüklenmiş gelir */
  dil?: Dil;
}

/**
 * Sabah özeti, biçim açıkça verilerek (PN09): tutarlar `para` ile yazılır. Türk lirasında `ANA_PARA_BICIMI` bugünkü
 * `money` ve `tl` işlevlerinin kendisidir (çıktı bayt bayt aynı; tests/ozet-turkiye-ayni.test.ts). Yabancı para birimli
 * şubenin e-postası şubenin biçimiyle ve kendi kapsam notuyla (src/lib/ozet-para.ts yabanciOzetNotu) kurulur
 */
export function renderDigestPara({ para: bicim, rows, today, invoices, prices, system, extras, branch, note: scopeNote, marka, dil = "tr" }: DigestRender) {
  const m = ozetEpostaMetin(dil);
  const pb = paraDilde(bicim, dil);
  const counts = { overdue: 0, due: 0, before: 0 };
  for (const r of rows) counts[r.stage]++;
  const parts = STAGE_ORDER.filter((st) => counts[st]).map((st) => m.parca.asama(counts[st], m.asama[st].word));
  const inv = invoices && (invoices.items.length || invoices.reviewCount || invoices.syncError || invoices.priceHolds?.count || invoices.cashOuts?.count || invoices.cashOuts?.duplicates) ? invoices : null;
  const cashOuts = inv?.cashOuts?.count || inv?.cashOuts?.duplicates ? inv.cashOuts : null;
  const invPart = inv?.items.length ? m.parca.fatura(inv.items.length) : null;
  const reviewPart = inv?.reviewCount ? m.parca.kontrol(inv.reviewCount) : null;
  // Onay bekleyen fiyatlar bölümde hep görünür; konuya ve başlığa yalnız son e-postadan beri yenisi geldiyse girer
  const holds = inv?.priceHolds?.count ? inv.priceHolds : null;
  const holdPart = holds?.fresh ? m.parca.onay(holds.count) : null;
  const zam = prices && prices.changes.length ? prices : null;
  const zamPart = zam ? (zam.productCount ? m.parca.zamUrun(zam.productCount) : m.parca.zamHammadde(zam.changes.length)) : null;
  const sys = system && system.items.length ? system : null;
  // Ek kutular: komisyon, kontrol ve onay bekleyenler haber (konu, başlık, düğme); tahmin yalnız gövdede
  const com = extras?.commission ?? null;
  const kon = extras?.kontrol ?? null;
  const apv = extras?.approvals ?? null;
  const doc = extras?.staffDocs ?? null;
  const azk = extras?.azKalan ?? null;
  const comPart = com?.subjectPart || null;
  const konPart = kon?.subjectPart || null;
  const apvPart = apv?.subjectPart || null;
  const docPart = doc?.subjectPart || null;
  const azkPart = azk?.subjectPart || null;
  // Konuya eklenen parçaların tek sırası
  const tail = [invPart, holdPart, zamPart, comPart, konPart, apvPart, docPart, azkPart];
  const extra = [sys ? m.parca.sistem : null, ...tail].filter(Boolean).join(" · ");
  const sysExtra = tail.filter(Boolean).join(" · ");
  const failExtra = [holdPart, zamPart, comPart, konPart, apvPart, docPart, azkPart].filter(Boolean).join(" · ");
  // "Sabah özeti: <ilk haber>": adayın kuyruktaki yeri (kontrol bekleyen kuyrukta yok); ilk haber kuyruktan çıkar
  const lead = ([[invPart, 0], [reviewPart, -1], [holdPart, 1], [comPart, 3], [konPart, 4], [apvPart, 5], [docPart, 6], [azkPart, 7]] as const).find(([p]) => p);
  // Başlığı ya da konu parçası olmayan kutu e-postanın tek içeriğiyse konu ve başlık "yeni bir şey yok" demesin: kutunun
  // parçası (başlıkta ilk harfi büyük), o da yoksa adı. Konunun son dalında parça zaten yoktur (varsa `lead` olurdu)
  const boxPart = comPart || konPart || apvPart || docPart || azkPart;
  const boxLast = boxPart ? upperFirst(boxPart, dil) : com?.title || kon?.title || apv?.title || doc?.title || azk?.title || null;
  const subjectOf = rows.length
    ? m.konu.odeme(`${parts.join(", ")}${extra ? ` · ${extra}` : ""}`)
    : sys
      ? m.konu.sistem(`${sys.items[0].title}${sysExtra ? ` · ${sysExtra}` : ""}`)
      : inv?.syncError && !invPart
        ? `${m.konu.esitleme}${failExtra ? ` · ${failExtra}` : ""}`
        : lead
          ? m.konu.ozet([lead[0], ...tail.filter((_, i) => i !== lead[1])].filter(Boolean).join(" · "))
          : m.konu.ozet(zamPart ?? boxLast ?? m.konu.bos);
  const subject = branch ? `${branch}: ${subjectOf}` : subjectOf;
  const kapsamNotu = scopeNote ?? (branch ? branchDigestNote(branch, dil) : null);
  const total = rows.reduce((a, r) => a + (r.item.amount ?? 0), 0);
  const link = `${APP_URL}/panel/hatirlaticilar`;
  const boxHeadline = com?.headline || kon?.headline || apv?.headline || doc?.headline || azk?.headline || null;
  const headline = rows.length
    ? m.baslik.odeme(rows.length)
    : sys
      ? sys.items[0].title
      : inv?.items.length
        ? m.baslik.fatura(inv.items.length)
        : inv?.syncError
          ? m.baslik.esitleme
          : inv?.reviewCount
            ? m.parca.kontrol(inv.reviewCount)
            : holdPart && holds
              ? m.baslik.onay(holds.count)
              : boxHeadline
                ? boxHeadline
                : zam
                  ? zam.productCount
                    ? m.baslik.zamUrun(zam.productCount)
                    : m.baslik.zamHammadde(zam.changes.length)
                  : (boxLast ?? m.baslik.bos);
  const preheader = rows.length ? `${parts.join(", ")} · ${m.toplamKucuk(pb.money(total))}${extra ? ` · ${extra}` : ""}` : headline;

  // Aşamaların rozetleri (kelime yanında: renk tek başına anlam taşımaz). Aralarında boşluk: inline-block'u ve span
  // dolgusunu tanımayan Outlook'ta da "1 gecikmiş 1 bugün" ayrı okunur ("gecikmiş1" değil)
  const pills = STAGE_ORDER.filter((st) => counts[st])
    .map((st) => `<span style="display:inline-block;margin:0 2px 6px 0">${pill(m.parca.asama(counts[st], m.asama[st].word), STAGE_TONE[st])}</span>`)
    .join(" ");

  const row = ({ item, stage }: { item: UpcomingItem; stage: NotifyStage }, i: number) => {
    const tone = STAGE_TONE[stage];
    const days = esc(daysLeftLabel(item.daysLeft, dil));
    const meta = [esc(dateTR(item.dueDate)), tone === "neutral" ? days : toneSpan(tone, days), item.detail ? esc(String(item.detail)) : null].filter(Boolean).join(" · ");
    return listRow({
      lead: dateTile(item.dueDate, stage, dil),
      titleHtml: esc(item.title),
      metaHtml: meta,
      valueHtml: item.amount !== null ? esc(pb.money(item.amount)) : `<span style="color:${C.quiet}">–</span>`,
      first: i === 0,
    });
  };

  const sections = STAGE_ORDER.filter((st) => counts[st])
    .map((st, i) => {
      const group = rows.filter((r) => r.stage === st);
      const sum = group.reduce((a, r) => a + (r.item.amount ?? 0), 0);
      return `${sectionTitle(`${m.asama[st].title} · ${group.length}`, { aside: pb.money(sum), dot: STAGE_TONE[st], top: i === 0 ? 24 : 32 })}
${listTable(group.map(row))}`;
    })
    .join("\n");
  const totalHtml = rows.length ? `${divider(2)}${kitRows([{ label: m.toplam, value: pb.money(total), strong: true }])}` : "";

  const invoiceTotal = inv ? inv.items.reduce((a, i) => a + i.payable, 0) : 0;
  const invoiceRow = (i: DigestInvoices["items"][number], n: number) =>
    listRow({
      titleHtml: esc(i.supplier),
      metaHtml: `${esc(dateTR(i.date))} · ${esc(i.category)}${i.unpaid && i.dueDate ? ` · ${toneSpan("warn", m.vade(esc(dateTR(i.dueDate))))}` : ""}${i.needsReview ? ` · ${toneSpan("warn", m.kontrolEdin)}` : ""}`,
      valueHtml: esc(pb.money(i.payable)),
      first: n === 0,
    });
  // Paraşüt bölümünün not kutuları: kontrol bekleyen, kasadan faturalı alım, fiyat onayı. Bağlantı cümlenin arkasında;
  // ilki bölümden ayrık, ötekiler ona yakın durur
  const invNotes: string[] = inv
    ? [
        inv.reviewCount ? `${reviewSentence(inv, dil)} <a href="${APP_URL}/panel/faturalar?durum=kontrol" style="color:${TONE.warn.fg};font-weight:600;text-decoration:underline">${m.kontrolEdinBag} →</a>` : "",
        cashOuts ? `${cashOutSentence(cashOuts, dil)} <a href="${APP_URL}${CASH_OUT_INVOICES_HREF}" style="color:${TONE.warn.fg};font-weight:600;text-decoration:underline">${m.bakin} →</a>` : "",
        holds
          ? `${m.onayNotu(holds.count, esc(holdsSummary(holds.items, 3, dil)))}. ${holdReasonSentence(holds.items, dil)}. <a href="${HOLDS_LINK}" style="color:${TONE.warn.fg};font-weight:600;text-decoration:underline">${m.bakin} →</a>`
          : "",
      ].filter(Boolean)
    : [];
  const invoiceSection = inv
    ? [
        inv.syncError ? callout("bad", [calismaIletisi(inv.syncError, dil)], { title: m.esitlemeBasarisiz, linkHref: `${APP_URL}/panel/parasut`, linkLabel: m.parasutAc, top: 22 }) : "",
        inv.items.length
          ? `${sectionTitle(`${m.yeniFaturalar}${NB}·${NB}${inv.items.length}`, { aside: pb.money(invoiceTotal), dot: "info", top: rows.length || sys || inv.syncError ? 32 : 24 })}
${listTable(inv.items.slice(0, MAX_INVOICE_ROWS).map(invoiceRow))}${inv.items.length > MAX_INVOICE_ROWS ? `\n${para(m.faturaDaha(inv.items.length - MAX_INVOICE_ROWS), { top: 2, muted: true, size: 13 })}` : ""}`
          : "",
        ...invNotes.map((html, i) => callout("warn", [], { html, top: i === 0 && (inv.items.length || !inv.syncError) ? 22 : 12 })),
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  // Tek boyun adı İngilizcede yazılır ("Tek" veritabanının sözü); Türkçe e-posta ürünün boyunu bugünkü gibi yazar
  const boy = (size: string) => (dil === "en" && size === "Tek" ? boyAdi("Tek", dil) : size);
  const priceRow = (p: DigestPrices["products"][number], n: number) =>
    listRow({
      titleHtml: `${esc(p.name)} · ${esc(boy(p.size))}`,
      metaHtml: `${m.maliyetOrani} ${esc(pctText(p.ratioBefore, dil))} → ${toneSpan("warn", esc(pctText(p.ratioAfter, dil)))} · ${keep(m.simdi(esc(pb.money(p.price))))}`,
      valueHtml: `<div style="font-size:12px;line-height:17px;font-weight:400;color:${C.mute}">${p.basis === "keep" ? m.zamminPayi : m.onerilen}</div><div>${esc(pb.money(p.suggestedPrice))}</div>`,
      first: n === 0,
    });
  const zamLoss = zam ? lossSentence(pb, zam, dil) : "";
  // Zam satırı: ad ve fiyatın eski → yeni hâli solda (sarılır), artış rozeti ve aylık tutar sağda alt alta (telefonda
  // aynı satırda kaydırmasız uzun hücre e-postayı taşırırdı); tutar yoksa yalnız rozet
  const zamRow = (c: DigestPrices["changes"][number], n: number) => {
    const monthly = monthlyText(pb, c.monthly, dil);
    return listRow({
      titleHtml: esc(c.name),
      metaHtml: `${esc(perUnit(pb, c.before, c.unit, dil))} → <strong style="color:${C.ink};font-weight:600">${esc(perUnit(pb, c.after, c.unit, dil))}</strong>`,
      valueHtml: `${pill(`+${pctText(c.pct, dil)}`, "warn")}${monthly ? `<div style="font-size:12px;line-height:18px;font-weight:600;color:${TONE.warn.fg};margin-top:6px">${esc(monthly)}</div>` : ""}`,
      first: n === 0,
    });
  };
  const priceSection = zam
    ? `${sectionTitle(`${m.zamlar} · ${zam.changes.length}`, { dot: "warn" })}${zamLoss ? `\n${callout("warn", [zamLoss], { top: 14 })}` : ""}
${listTable(zam.changes.slice(0, MAX_PRICE_ROWS).map(zamRow))}${
        zam.products.length
          ? `\n${sectionTitle(`${m.bakilacak} · ${zam.productCount}`, { top: 22 })}
${listTable(zam.products.slice(0, MAX_PRICE_ROWS).map(priceRow))}${zam.productCount > MAX_PRICE_ROWS ? `\n${para(m.urunDaha(zam.productCount - MAX_PRICE_ROWS), { top: 2, muted: true, size: 13 })}` : ""}`
          : `\n${para(m.hedefte, { top: 8, muted: true, size: 14 })}`
      }
${linkLine(`${APP_URL}/panel/urunler#zamlar`, m.onerilenBak)}`
    : "";
  // Düğme kutunun bağlantısına: fiyat onayından sonra, zamdan önce (komisyon, sonra kontrol, sonra onay bekleyenler)
  const actionBox = com ?? kon ?? apv ?? doc ?? azk;
  const action = rows.length
    ? { href: link, label: m.dugme.panel }
    : inv && (inv.items.length || inv.reviewCount || inv.syncError || cashOuts)
      ? { href: `${APP_URL}/panel/faturalar${inv?.reviewCount || cashOuts ? "?durum=kontrol" : "?kaynak=parasut"}`, label: m.dugme.faturalar }
      : holdPart
        ? { href: HOLDS_LINK, label: m.dugme.hammaddeler }
        : actionBox
          ? { href: boxUrl(actionBox.href), label: actionBox.link }
          : zam || !sys
            ? { href: `${APP_URL}/panel/urunler#zamlar`, label: m.dugme.urunler }
            : { href: JOBS_LINK, label: m.dugme.isler };
  // Ek kutular Paraşüt bölümünden ayrık, birbirine yakın
  const boxes = [com ? ["commission", com] : null, kon ? ["kontrol", kon] : null, apv ? ["approvals", apv] : null, doc ? ["staffDocs", doc] : null, azk ? ["azKalan", azk] : null]
    .filter((b): b is [keyof DigestExtras, DigestBox] => b !== null)
    .map(([key, b], i) => boxHtml(b, key, i === 0 ? 22 : 12))
    .join("\n");
  // Kapanış notu gövdenin asıl bölümüne göre; yalnız ek kutu varsa not yok (kutular kendi bağlantısını taşır)
  const note = rows.length
    ? m.kapanis.odeme
    : inv || zam || (!sys && !actionBox)
      ? m.kapanis.fatura
      : sys
        ? m.kapanis.sistem
        : "";
  const systemSection = sys
    ? callout("bad", [], {
        title: `${m.sistemUyarilari} · ${sys.items.length}`,
        html: sys.items.map((i) => `<div style="margin-top:10px"><strong>${esc(i.title)}</strong><br>${esc(i.body)}</div>`).join(""),
        linkHref: JOBS_LINK,
        linkLabel: m.dugme.isler,
        top: rows.length ? 18 : 22,
      })
    : "";

  const html = emailLayout({
    subject,
    preheader,
    brandSub: esc(rows.length ? m.markaAltOdeme : m.markaAltOzet),
    today,
    marka,
    dil,
    card: [
      heading(headline, { eyebrow: `${rows.length ? m.ustOdeme : m.ustOzet}${branch ? ` · ${branch}` : ""}` }),
      kapsamNotu ? para(kapsamNotu, { top: 10, muted: true, size: 14 }) : "",
      pills ? `<div style="margin-top:16px">${pills}</div>` : "",
      systemSection,
      sections,
      totalHtml,
      invoiceSection,
      boxes,
      priceSection,
      button(action.href, action.label, { top: 32 }),
      note ? centerNote(note) : "",
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const text = [
    `${markaAdi(marka ?? "laffogato", dil)} · ${dateTR(today)}`,
    subject,
    ...(kapsamNotu ? [kapsamNotu] : []),
    ...(rows.length ? [`${m.toplam} ${pb.money(total)}`] : []),
    ...(sys ? ["", `${m.sistemUyarilari} (${sys.items.length})`, ...sys.items.map((i) => `- ${i.title}: ${i.body}`), `${m.gunlukIsler}: ${JOBS_LINK}`] : []),
    ...STAGE_ORDER.filter((st) => counts[st]).flatMap((st) => [
      "",
      `${m.asama[st].title} (${counts[st]})`,
      ...rows
        .filter((r) => r.stage === st)
        .map(({ item }) => `- ${item.title} · ${dateTR(item.dueDate)} (${daysLeftLabel(item.daysLeft, dil)}) · ${item.amount !== null ? pb.money(item.amount) : "–"} · ${m.asama[st].label}`),
    ]),
    ...(inv?.syncError ? ["", m.esitlemeMetni(calismaIletisi(inv.syncError, dil))] : []),
    ...(inv?.items.length
      ? ["", `${m.yeniFaturalar} (${inv.items.length}) · ${pb.money(invoiceTotal)}`, ...inv.items.slice(0, MAX_INVOICE_ROWS).map((i) => `- ${i.supplier} · ${dateTR(i.date)} · ${i.category} · ${pb.money(i.payable)}${i.unpaid && i.dueDate ? ` · ${m.vade(dateTR(i.dueDate))}` : ""}${i.needsReview ? ` · ${m.kontrolEdin}` : ""}`), ...(inv.items.length > MAX_INVOICE_ROWS ? [m.faturaDaha(inv.items.length - MAX_INVOICE_ROWS)] : [])]
      : []),
    ...(inv?.reviewCount ? ["", `${m.parca.kontrol(inv.reviewCount)}: ${APP_URL}/panel/faturalar?durum=kontrol`] : []),
    ...(cashOuts ? ["", `${cashOutSentence(cashOuts, dil, false)} ${APP_URL}${CASH_OUT_INVOICES_HREF}`] : []),
    ...(holds ? ["", `${m.onayNotu(holds.count, holdsSummary(holds.items, 3, dil))}: ${HOLDS_LINK}`] : []),
    ...(com ? boxText(com) : []),
    ...(kon ? boxText(kon) : []),
    ...(apv ? boxText(apv) : []),
    ...(doc ? boxText(doc) : []),
    ...(azk ? boxText(azk) : []),
    ...(zam
      ? [
          "",
          `${m.zamlar} (${zam.changes.length})`,
          ...(zamLoss ? [zamLoss] : []),
          ...zam.changes.slice(0, MAX_PRICE_ROWS).map((c) => `- ${c.name}: ${perUnit(pb, c.before, c.unit, dil)} → ${perUnit(pb, c.after, c.unit, dil)} (+${pctText(c.pct, dil)})${monthlyText(pb, c.monthly, dil) ? ` · ${monthlyText(pb, c.monthly, dil)}` : ""}`),
          ...(zam.products.length
            ? [
                `${m.bakilacak} (${zam.productCount})`,
                ...zam.products
                  .slice(0, MAX_PRICE_ROWS)
                  .map((p) => `- ${p.name} ${boy(p.size)}: ${m.maliyetOraniKucuk} ${pctText(p.ratioBefore, dil)} → ${pctText(p.ratioAfter, dil)} · ${m.simdi(pb.money(p.price))} · ${p.basis === "keep" ? m.zamminPayi : m.onerilen} ${pb.money(p.suggestedPrice)}`),
              ]
            : [m.hedefte]),
          `${m.onerilenler}: ${APP_URL}/panel/urunler#zamlar`,
        ]
      : []),
    "",
    `${action.label}: ${action.href}`,
  ].join("\n");

  return { subject, html, text };
}

/** Sistem uyarısı e-postasının konusu: üst etiket, "ne yapmalı" kutusu ve düğme, alıcının dilinde (varsayılan: günlük işler) */
export type SystemAlertAbout = (dil: Dil) => { label: string; help: string; link: { href: string; label: string } };
const JOBS_ABOUT: SystemAlertAbout = (dil) => {
  const m = ozetEpostaMetin(dil);
  return { label: m.gunlukIsler, help: m.sistem.isler, link: { href: JOBS_LINK, label: m.dugme.isler } };
};
/** Veritabanı kotası uyarısı (src/server/db-quota/check.ts; docs/YEDEK.md › Veritabanı kotası) */
export const DB_QUOTA_ABOUT: SystemAlertAbout = (dil) => {
  const m = ozetEpostaMetin(dil).sistem;
  return { label: m.veritabani, help: m.veritabaniYardim, link: { href: `${APP_URL}/panel/ayarlar#veritabani`, label: m.veritabaniAc } };
};
/** Panelde kritik hata (src/server/errors/alert.ts; docs/HATA-KAYDI.md): günde en çok bir e-posta */
export const ERROR_LOG_ABOUT: SystemAlertAbout = (dil) => {
  const m = ozetEpostaMetin(dil).sistem;
  return { label: m.hata, help: m.hataYardim, link: { href: `${APP_URL}/panel/ayarlar#hatalar`, label: m.hataAc } };
};

/**
 * Bekçi e-postası (Paraşüt işi, 07:00–08:00): dünkü sabah işi çalışmadıysa ya da hata verdiyse kısa uyarı. Sabah
 * e-postasını gönderen iş bozulunca bunu ancak öteki iş söyleyebilir. Sabah e-postasıyla aynı kabuk.
 * `about` verilirse aynı kabuk başka bir sistem uyarısını taşır (veritabanı kotası).
 */
export function renderSystemAlert(items: DigestSystem["items"], today: string, konu: SystemAlertAbout = JOBS_ABOUT, dil: Dil = "tr") {
  const m = ozetEpostaMetin(dil).sistem;
  const about = konu(dil);
  const first = items[0]?.title ?? m.uyari;
  const subject = `${markaAdi("laffogato", dil)} · ${first}${items.length > 1 ? ` (+${items.length - 1})` : ""}`;
  const headline = items.length > 1 ? m.sayili(items.length) : first;
  // Tek uyarıda başlık zaten h1: yalnız açıklaması; birden çoksa her biri başlığı ve açıklamasıyla ayrı satır
  const list =
    items.length > 1
      ? `<table ${TABLE} style="border-collapse:collapse;margin-top:18px">${items
          .map(
            (i, n) => `<tr><td style="${n ? `border-top:1px solid ${C.hair};` : ""}padding:14px 0;font-family:${FONT};word-break:break-word">
  <div style="font-size:15px;line-height:22px;font-weight:600;color:${C.ink}">${esc(i.title)}</div>
  <div style="font-size:14px;line-height:21px;color:${C.soft};margin-top:2px">${esc(i.body)}</div>
</td></tr>`,
          )
          .join("\n")}</table>`
      : items.map((i) => para(i.body, { top: 12 })).join("");
  const html = emailLayout({
    subject,
    preheader: items.map((i) => i.title).join(" · "),
    brandSub: m.uyari,
    today,
    dil,
    card: [heading(headline, { eyebrow: about.label }), list, callout("bad", [about.help], { top: 20 }), button(about.link.href, about.link.label)].join("\n"),
  });
  const text = [
    `${markaAdi("laffogato", dil)} · ${dateTR(today)}`,
    subject,
    "",
    ...items.flatMap((i) => [`- ${i.title}`, `  ${i.body}`]),
    "",
    about.help,
    "",
    `${about.link.label}: ${about.link.href}`,
  ].join("\n");
  return { subject, html, text };
}
