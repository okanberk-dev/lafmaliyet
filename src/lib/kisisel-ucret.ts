/*
 * Asistanın sesli ve yazılı kanalının (ElevenLabs ajanı, src/server/asistan-ses; docs/ASISTAN-SES.md › Kişisel ücret)
 * "kişisel ücret" kuralı. Sahibin kararı (EL1 planı §12 karar 3 ve 6): maaş ve kişisel ücret ElevenLabs'e ve LLM'ine HİÇ
 * gitmez; işletme faturaları da gereksiz gizlenip yanlış etiketlenmez. Ekrandaki tür ve ikon kuralı
 * (src/lib/reminders.ts › reminderCategory) DEĞİŞMEZ; bu kural onu okur, ondan geniştir. Yalnız bu kanal kullanır:
 * Claude bağlantısı (MCP) ve panel asistanı bu modülü çağırmaz. Saf; tests/asistan-kisisel-ucret.test.ts.
 *
 * Hatırlatıcı (Ödemeler'in ve kişinin hatırlatıcıları) kişisel ücrettir, eğer:
 * - türü Maaş ya da ekrandaki kategorisi maaş ise (başlığı ne olursa olsun: "Barista", "Kasiyer", "Stajyer Elif"), ya da
 * - başlığında ya da notunda personelin (etkin ve pasif, bütün şubeler) adı ya da soyadı (en az 3 harf, tam sözcük,
 *   kesme işareti sınır: "Mehmet'e" evet, "Alize" hayır) geçiyorsa, ya da
 * - başlığında ya da notunda ücret sözcüklerinden biri geçiyorsa (sözcük başında, ekleriyle; Türkçe büyük / küçük harf ve
 *   şapkasız yazımlar dahil). SGK hatırlatıcısında "prim" ve "personel" sözcükleri kişisel ücret saymaz ("SGK primi").
 * SGK hatırlatıcısı (kategori sgk ya da başlıkta SGK) kişisel ücret değilse adı kalır, tutarı her zaman gizlidir.
 *
 * Fatura ve faturasız borç (başlık tedarikçinin adıdır, şirket adı) YALNIZ tedarikçi adı bir personelin TAM adı ise (ad ve
 * soyad birlikte, sıra serbest) ya da başlıkta veya kalemde maaş, bordro, avans sözcüğü geçiyorsa kişisel ücrettir. Soyad
 * tek başına ("Kaya Un Değirmeni") ve "ücret" / "prim" ("Kargo ücreti", "Prim Gıda") faturayı gizlemez.
 */

import type { CashPlan } from "./cash-plan";
import { tl } from "./mcp/answers/common";
import type { MonthSummary } from "./mcp/answers/month";
import { sumKurus } from "./money";
import { reminderCategory, type ReminderKind } from "./reminders";

/** Hatırlatıcının ücret sözcükleri (katlanmış: küçük harf, şapkasız, Türkçe harfler ASCII; düzenli ifade parçası) */
export const KISISEL_UCRET_SOZCUKLERI = [
  "maas",
  "bordro",
  "avans",
  "ucret",
  "yevmiye",
  "ikramiye",
  "prim",
  "harclik",
  "mesai",
  "tazminat",
  "personel",
  "elden",
  "bahsis",
  "hakedis",
  "harcirah",
  "yol\\s*paras",
  "stajyer",
] as const;

/** Faturanın ve faturasız borcun ücret sözcükleri (başlık ya da kalem) */
export const FATURA_UCRET_SOZCUKLERI = ["maas", "bordro", "avans"] as const;

/** SGK hatırlatıcısında kişisel ücret saymayan sözcükler ("SGK primi", "SGK personel bildirgesi") */
const SGK_DISI = new Set(["prim", "personel"]);

/** Bu kanalda gizlenen kalemin etiketi (bekleyen işler, nakit planının "Dahil değil" notu) */
export const GIZLI_KALEM = "Bu kanalda gösterilmeyen kalem";
/** Nakit planının "Dahil değil" notunda gizlenen adın yerine */
export const GIZLI_KALEM_ADI = "gösterilmeyen kalem";
/** bugun_ozeti'nin Ödemeler satırında gizlenen kalemin başlığı (ad ve tutar yok) */
export const GIZLI_ODEME = "gösterilmeyen ödeme";
/** SGK ödemesinin bu kanaldaki başlığı (bugun_ozeti; tutar yok) */
export const SGK_ODEMESI = "SGK ödemesi";

/** odemeler'in `gizliKalem` notu: kaç kalemin gizlendiği */
export const GIZLI_KALEM_NOTU =
  "Bu kanalda gösterilmeyen kalemler (maaş ve kişisel ücret içerebilenler ile SGK ödemelerinin tutarı) listeye ve özet toplamlarına girmedi, yalnız sayısı burada; SGK ödemelerinin adı ve vadesi `sgk`'de, tutarsız. Ayrıntı için panelde Ödemeler ekranı.";

/** tedarikci_ozeti'nin `gizliKalem` notu */
export const GIZLI_TEDARIKCI_NOTU =
  "Bu kanalda gösterilmeyen tedarikçiler (adı personelin tam adı ya da maaş, bordro, avans içeren) listeye ve toplamlara girmedi, yalnız sayısı burada. Ayrıntı için panelde Tedarikçiler ekranı.";

/** Nakit planının maaş ve SGK notlarının bu kanaldaki metni (tutar yok) */
export const NAKIT_MAAS_NOTU = "Maaşlar tahmine dahil; tutar bu kanalda verilmez.";
export const NAKIT_SGK_NOTU = "SGK primleri tahmine dahil; tutar bu kanalda verilmez.";

/** Ay özetinde kapsamdaki tam zamanlı personel en çok 1 iken giderlerin notu */
export const TEK_PERSONEL_NOTU =
  "Personel, kira ve genel giderler tek kalemde (isletmeGiderleri): kapsamda en çok bir tam zamanlı personel var, ayrı personel tutarı kişinin ücretini açığa çıkarırdı.";

/** Türkçe katlama: küçük harf (tr-TR), şapka ve noktalar atılır ("MAAŞ" ≡ "maas", "İkramiye" ≡ "ikramiye") */
export function katla(v: string): string {
  return v
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

const sozcukBasi = (words: readonly string[]) => new RegExp(`(?:^|[^a-z0-9])(${words.join("|")})`, "g");
const UCRET = sozcukBasi(KISISEL_UCRET_SOZCUKLERI);
const FATURA_UCRET = sozcukBasi(FATURA_UCRET_SOZCUKLERI);
const SGK = /(?:^|[^a-z0-9])sgk(?:[^a-z]|$)/;

/** Metindeki ücret sözcükleri (katlanmış kökleri: "prim", "yol paras") */
function ucretSozcukleri(t: string, re: RegExp): string[] {
  return [...t.matchAll(re)].map((m) => m[1].replace(/\s+/g, ""));
}

const parcalar = (ad: string) => katla(ad).split(/[^a-z0-9]+/).filter(Boolean);

/** Personel adlarının en az 3 harfli parçaları, katlanmış ve tekil ("Ali Can Yılmaz" → ali, can, yilmaz) */
export function adParcalari(adlar: readonly string[]): string[] {
  const out = new Set<string>();
  for (const ad of adlar) for (const p of parcalar(ad)) if (p.length >= 3 && /^[a-z]+$/.test(p)) out.add(p);
  return [...out];
}

/** Sınıf: kişisel ücret (ad ve tutar gitmez), SGK (ad kalır, tutar gitmez) ya da görünür (null) */
export type KalemSinifi = "kisisel" | "sgk" | null;

/** Kişisel ücret kuralı: personel adları bir kez derlenir */
export interface KisiselUcretKurali {
  /** Metinde ücret sözcüğü ya da personelin adı / soyadı var mı (hatırlatıcı kuralının metin kısmı) */
  metin: (v: string | null | undefined) => boolean;
  /** Ad personelin tam adı mı (ad ve soyad birlikte, sıra serbest; noktalama ve büyük / küçük harf fark etmez) */
  tamAd: (v: string | null | undefined) => boolean;
  /** Hatırlatıcı (Ödemeler'in: türüyle; kişinin hatırlatıcısı: türsüz) */
  hatirlatici: (r: { kind?: ReminderKind | null; title: string; note?: string | null }) => KalemSinifi;
  /** Fatura ya da faturasız borç: başlık tedarikçinin adı, `detail` kalem */
  fatura: (i: { title: string; detail?: string | null }) => boolean;
  /** Tedarikçi (tedarikci_ozeti): adlarından biri personelin tam adı ya da maaş, bordro, avans içeriyor */
  tedarikci: (g: { name: string; names?: readonly string[] }) => boolean;
  /** Ödemeler kalemi: kaynağına göre hatırlatıcı ya da fatura kuralı */
  kalem: (i: { source: "reminder" | "invoice" | "cari"; kind: ReminderKind; title: string; detail: string | null }) => KalemSinifi;
}

export function kisiselUcretKurali(personelAdlari: readonly string[]): KisiselUcretKurali {
  const adlar = adParcalari(personelAdlari);
  const AD = adlar.length ? new RegExp(`(?:^|[^a-z0-9])(?:${adlar.join("|")})(?:[^a-z0-9]|$)`) : null;
  // Tam adlar: bütün parçalar ya da ad + soyad (ilk ve son parça), sıralı anahtar olarak
  const anahtar = (p: readonly string[]) => [...new Set(p)].sort().join(" ");
  const tamlar = new Set<string>();
  for (const ad of personelAdlari) {
    const p = parcalar(ad);
    if (!p.length) continue;
    tamlar.add(anahtar(p));
    if (p.length > 2) tamlar.add(anahtar([p[0], p[p.length - 1]]));
  }
  const adVar = (t: string) => AD !== null && AD.test(t);
  const tamAd = (v: string | null | undefined) => Boolean(v) && tamlar.has(anahtar(parcalar(v!)));
  const faturaSozcugu = (v: string | null | undefined) => Boolean(v) && ucretSozcukleri(katla(v!), FATURA_UCRET).length > 0;
  const fatura = (i: { title: string; detail?: string | null }) => tamAd(i.title) || faturaSozcugu(i.title) || faturaSozcugu(i.detail);
  const hatirlatici: KisiselUcretKurali["hatirlatici"] = (r) => {
    if (r.kind && (r.kind === "maas" || reminderCategory(r.kind, r.title) === "maas")) return "kisisel";
    const metinler = [r.title, r.note ?? ""].map(katla);
    if (metinler.some(adVar)) return "kisisel";
    const sozcukler = metinler.flatMap((t) => ucretSozcukleri(t, UCRET));
    const sgk = (r.kind ? reminderCategory(r.kind, r.title) === "sgk" : false) || SGK.test(metinler[0]);
    if (sgk) return sozcukler.some((w) => !SGK_DISI.has(w)) ? "kisisel" : "sgk";
    return sozcukler.length ? "kisisel" : null;
  };
  return {
    metin: (v) => {
      if (!v) return false;
      const t = katla(v);
      return ucretSozcukleri(t, UCRET).length > 0 || adVar(t);
    },
    tamAd,
    hatirlatici,
    fatura,
    tedarikci: (g) => [g.name, ...(g.names ?? [])].some((n) => tamAd(n) || faturaSozcugu(n)),
    kalem: (i) => {
      switch (i.source) {
        case "reminder":
          return hatirlatici({ kind: i.kind, title: i.title, note: i.detail });
        case "invoice":
        case "cari":
          return fatura(i) ? "kisisel" : null;
      }
    },
  };
}

/** Kalemleri ayırır: görünenler, kişisel ücret sayısı ve SGK kalemleri (ikisi de listeden ve toplamdan çıkar) */
export function kalemleriAyir<T extends { source: "reminder" | "invoice" | "cari"; kind: ReminderKind; title: string; detail: string | null }>(
  kural: KisiselUcretKurali,
  items: readonly T[],
): { gorunen: T[]; kisisel: number; sgk: T[] } {
  const gorunen: T[] = [];
  const sgk: T[] = [];
  let kisisel = 0;
  for (const i of items) {
    const c = kural.kalem(i);
    if (c === "kisisel") kisisel++;
    else if (c === "sgk") sgk.push(i);
    else gorunen.push(i);
  }
  return { gorunen, kisisel, sgk };
}

/**
 * bugun_ozeti'nin Ödemeler satırındaki kalem: kişisel ücret "gösterilmeyen ödeme", SGK "SGK ödemesi"; ikisi de tutarsız
 * ve notsuz (tutarı satırın toplamına girmez). Öteki kalemler aynen
 */
export function odemeMaskele<T extends { source: "reminder" | "invoice" | "cari"; kind: ReminderKind; title: string; amount: number | null; detail: string | null }>(
  kural: KisiselUcretKurali,
  i: T,
): T {
  const c = kural.kalem(i);
  if (c === "kisisel") return { ...i, title: GIZLI_ODEME, amount: null, detail: null };
  if (c === "sgk") return { ...i, title: SGK_ODEMESI, amount: null, detail: null };
  return i;
}

/** Kişinin hatırlatıcısının başlığı bu kanalda (bekleyen_isler): kişisel ücretse "Bu kanalda gösterilmeyen kalem" */
export function hatirlaticiBasligi(kural: KisiselUcretKurali, r: { title: string; note?: string | null }): string {
  return kural.hatirlatici({ title: r.title, note: r.note }) === "kisisel" ? GIZLI_KALEM : r.title;
}

/**
 * Nakit planı bu kanalda (notlar planNotes'tan): "Dahil değil" notundaki yıllık giderin adı hatırlatıcı kuralına uyarsa
 * "gösterilmeyen kalem"; mal tahmininden düşülen faturası beklenen borç tedarikçisi fatura kuralına uyarsa nottan çıkar
 * (tutarı ve adı gitmez). Planın rakamları aynen
 */
export function nakitPlaniMaskele(kural: KisiselUcretKurali, plan: CashPlan): CashPlan {
  return {
    ...plan,
    notIncluded: plan.notIncluded.map((n) => (kural.hatirlatici({ title: n.title }) === "kisisel" ? { ...n, title: GIZLI_KALEM_ADI } : n)),
    basis: { ...plan.basis, goodsReduced: plan.basis.goodsReduced.filter((r) => !kural.fatura({ title: r.name })) },
  };
}

/**
 * Nakit planı notları bu kanalda (src/lib/cash-plan.ts › planNotes'un düz metni, "Başlık: metin"): maaş ve SGK notları
 * tutarsız metne çevrilir; tahmine katılmayan kalemin notu (tutarsız) aynen kalır
 */
export function nakitNotlariMaskele(notlar: readonly string[]): string[] {
  return notlar.map((n) => {
    if (/katılmıyor/.test(n)) return n;
    if (n.startsWith("Maaşlar:")) return `Maaşlar: ${NAKIT_MAAS_NOTU}`;
    if (n.startsWith("SGK:")) return `SGK: ${NAKIT_SGK_NOTU}`;
    return n;
  });
}

type Gerceklesen = NonNullable<MonthSummary["gerceklesen"]>;
/** Tek kişide gerçekleşen: personel, kira ve genel tek kovada (isletmeGiderleri) */
export type TekKovaGerceklesen = Omit<Gerceklesen, "personel" | "kira" | "genel"> & { isletmeGiderleri: number };
/** Asistan kanalının ay özeti: tek kişide giderler tek kovada, yanında not */
export type MaskeliAyOzeti = MonthSummary | (Omit<MonthSummary, "gerceklesen"> & { gerceklesen: TekKovaGerceklesen | null; personelNotu: string });

/**
 * Ay özeti bu kanalda (src/lib/mcp/answers/month.ts › monthSummary): kapsamdaki tam zamanlı personel 0 ya da 1 ise
 * personel tutarı o kişinin ücretidir. Personel, kira ve genel giderler tek kovada (`isletmeGiderleri`) verilir, ayrı ayrı
 * verilmez (öteki gider kalemleri toplamdan çıkarılınca personel kalmasın); "Giderler =" satırı da tek kovayla yazılır.
 * 2 ve üstü kişide aynen (kişi başı değil)
 */
export function ayOzetiMaskele(o: MonthSummary, tamZamanli: number): MaskeliAyOzeti {
  if (tamZamanli > 1) return o;
  const g = o.gerceklesen;
  let gerceklesen: TekKovaGerceklesen | null = null;
  if (g) {
    const { personel, kira, genel, faturalar, ...rest } = g;
    const { komisyon, toplamGider, kar, karMarjiYuzde, ...head } = rest;
    gerceklesen = { ...head, faturalar, isletmeGiderleri: sumKurus([personel, kira, genel]), komisyon, toplamGider, kar, karMarjiYuzde };
  }
  const kova = gerceklesen ? `işletme giderleri (personel, kira ve genel) ${tl(gerceklesen.isletmeGiderleri)}` : "işletme giderleri (personel, kira ve genel)";
  const hesap = o.hesap.map((h) =>
    h.startsWith("Giderler = ")
      ? h.replace(/ \+ personel [^+]+ \+ faturalar ([^+]+) \+ kira [^+]+ \+ genel [^+]+ \+ /, ` + faturalar $1 + ${kova.replace(/ /g, " ")} + `)
      : h,
  );
  return { ...o, gerceklesen, hesap, personelNotu: TEK_PERSONEL_NOTU };
}
