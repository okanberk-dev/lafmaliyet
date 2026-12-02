/*
 * Asistanın sesli ve yazılı kanalının (ElevenLabs ajanı, src/server/asistan-ses; docs/ASISTAN-SES.md › Kişisel ücret)
 * "kişisel ücret" kuralı. Sahibin kararı (EL1 planı §12 karar 3 ve 6): maaş ve kişisel ücret ElevenLabs'e ve LLM'ine HİÇ
 * gitmez. Ekrandaki tür ve ikon kuralı (src/lib/reminders.ts › reminderCategory) DEĞİŞMEZ; bu kural ondan bağımsız ve daha
 * geniştir: yanlışlıkla gizlenen bir kira ödemesi sesli yanıttan düşer, yanlışlıkla gönderilen bir maaş geri alınamaz.
 * Yalnız bu kanal kullanır: Claude bağlantısı (MCP) ve panel asistanı bu modülü çağırmaz. Saf; tests/asistan-ses.test.ts.
 *
 * Kalem kişisel ücret sayılır, eğer başlığı ya da notu (türü ne olursa olsun; fatura, cari, hatırlatıcı):
 * - ücret sözcüklerinden birini içeriyorsa (sözcük başında, ekleriyle: "maaşı", "ücreti", "primi"), Türkçe büyük / küçük
 *   harf ve şapkasız yazımlar dahil ("MAAŞ", "maas", "Ucret"), ya da
 * - personelin (staff tablosu, etkin ve pasif) adından ya da soyadından biri (en az 3 harf) sözcük olarak geçiyorsa
 *   ("Mehmet'e", "Ali -" evet; "Alize" hayır).
 */

import type { MonthSummary } from "./mcp/answers/month";

/** Ücret sözcükleri (katlanmış: küçük harf, şapkasız, Türkçe harfler ASCII) */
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
] as const;

/** Odemeler'den çıkarılan kalemin yerine bugun_ozeti'nin Ödemeler satırında görünen başlık (ad ve tutar yok) */
export const PERSONEL_ODEMESI = "Personel ödemesi";

/** bekleyen_isler'de kişisel ücret taşıyan hatırlatıcının başlığı */
export const KISISEL_HATIRLATICI = "Kişisel hatırlatıcı (personel)";

/** odemeler'in `gizliKalem` notu: kaç kalemin gizlendiği (ad ve tutar yok) */
export const KISISEL_UCRET_NOTU =
  "Maaş ve kişisel ücret içeren ödemeler (kişi adı ve tutarı) bu kanalda verilmez: listeye ve özet toplamlarına girmedi, yalnız sayısı burada. Ayrıntı için panelde Ödemeler ekranı.";

/** Nakit planının maaş ve SGK notlarının bu kanaldaki metni (tutar yok) */
export const NAKIT_MAAS_NOTU = "Maaşlar tahmine dahil; tutar bu kanalda verilmez.";
export const NAKIT_SGK_NOTU = "SGK primleri tahmine dahil; tutar bu kanalda verilmez.";

/** Ay özetinde kapsamdaki tam zamanlı personel en çok 1 iken personel alanının notu */
export const TEK_PERSONEL_NOTU = "Personel gideri: tek kişi, tutar verilmez (kişinin ücretini açığa çıkarırdı).";

/** Türkçe katlama: küçük harf (tr-TR), şapka ve noktalar atılır ("MAAŞ" ≡ "maas", "İkramiye" ≡ "ikramiye") */
export function katla(v: string): string {
  return v
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

const SOZCUK = new RegExp(`(?:^|[^a-z0-9])(?:${KISISEL_UCRET_SOZCUKLERI.join("|")})`);

/** Personel adlarının en az 3 harfli parçaları, katlanmış ve tekil ("Ali Can Yılmaz" → ali, can, yilmaz) */
export function adParcalari(adlar: readonly string[]): string[] {
  const out = new Set<string>();
  for (const ad of adlar) for (const p of katla(ad).split(/[^a-z0-9]+/)) if (p.length >= 3 && /^[a-z]+$/.test(p)) out.add(p);
  return [...out];
}

/** Kişisel ücret kuralı: personel adları bir kez derlenir */
export interface KisiselUcretKurali {
  /** Metin (başlık ya da not) kişisel ücret içeriyor mu */
  metin: (v: string | null | undefined) => boolean;
}

export function kisiselUcretKurali(personelAdlari: readonly string[]): KisiselUcretKurali {
  const parcalar = adParcalari(personelAdlari);
  const ad = parcalar.length ? new RegExp(`(?:^|[^a-z0-9])(?:${parcalar.join("|")})(?:[^a-z0-9]|$)`) : null;
  return {
    metin: (v) => {
      if (!v) return false;
      const t = katla(v);
      return SOZCUK.test(t) || (ad !== null && ad.test(t));
    },
  };
}

/** Ödeme kalemi (Ödemeler listesi, Bugün'ün Ödemeler satırı) kişisel ücret mi: başlık ya da not (detail) */
export function kisiselUcretKalemi(kural: KisiselUcretKurali, i: { title: string; detail?: string | null }): boolean {
  return kural.metin(i.title) || kural.metin(i.detail);
}

/** Kalemi adsız ve tutarsız yapar ("Personel ödemesi"); öteki kalemler aynen */
export function personelOdemesiMaskele<T extends { title: string; amount: number | null; detail: string | null }>(kural: KisiselUcretKurali, i: T): T {
  return kisiselUcretKalemi(kural, i) ? { ...i, title: PERSONEL_ODEMESI, amount: null, detail: null } : i;
}

/** Kişinin hatırlatıcısının başlığı bu kanalda: kişisel ücret içeriyorsa "Kişisel hatırlatıcı (personel)" */
export function hatirlaticiBasligi(kural: KisiselUcretKurali, r: { title: string; note?: string | null }): string {
  return kural.metin(r.title) || kural.metin(r.note) ? KISISEL_HATIRLATICI : r.title;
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

/** Asistan kanalının ay özeti: personel tutarı tek kişide null, yanında not */
export type MaskeliAyOzeti = Omit<MonthSummary, "gerceklesen"> & {
  gerceklesen: (Omit<NonNullable<MonthSummary["gerceklesen"]>, "personel"> & { personel: number | null }) | null;
  personelNotu?: string;
};

/**
 * Ay özeti bu kanalda (src/lib/mcp/answers/month.ts › monthSummary): kapsamdaki tam zamanlı personel en çok 1 ise
 * personel tutarı o kişinin ücretidir. `gerceklesen.personel` null, giderler satırındaki personel tutarı yazılmaz,
 * `personelNotu` eklenir; 2 ve üstü kişide toplam kalır (kişi başı değil)
 */
export function tekPersonelMaskele(o: MonthSummary, tamZamanli: number): MaskeliAyOzeti {
  if (tamZamanli > 1) return o;
  return {
    ...o,
    gerceklesen: o.gerceklesen ? { ...o.gerceklesen, personel: null } : null,
    hesap: o.hesap.map((h) => (h.startsWith("Giderler = ") ? h.replace(/ \+ personel [^+]+ \+ /, " + personel (tutar verilmez) + ") : h)),
    personelNotu: TEK_PERSONEL_NOTU,
  };
}
