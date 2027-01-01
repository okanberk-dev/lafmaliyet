import "server-only";

import { kisiKategorisi, personelKalemi } from "@/lib/calc/gider-artisi";
import { ayniOdeme } from "@/lib/cash-plan";
import { aramaKatla } from "@/lib/islem-gecmisi";
import { reminderCategory, type ReminderKind } from "@/lib/reminders";
import { getDb, schema as s } from "@/server/db";

import { kisiAdlariOku } from "./icgoruler";

/** Türü bunlardan biri seçilmiş hatırlatıcı ücret değildir: adına bakılmaz (dükkân sahibi bir çalışanın adaşı olabilir) */
const UCRET_DISI_TURLER: readonly ReminderKind[] = ["kira", "vergi", "fatura"];
/** Hizmetin sözcükleri (katlanmış): "Muhasebe ücreti" bir hizmetin bedelidir; "Muhasebeci ücreti" kişinindir */
const HIZMET = /^(muhasebe|musavirlik|yazilim|lisans|abonelik|danismanlik|internet|sigorta|reklam|ilaclama|kargo|banka)(?!c[iu])/;
const sozcukleri = (metin: string): string[] => aramaKatla(metin).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Tutarı bir kişinin ücreti olabilecek hatırlatıcılar: modele tutarı gitmez (docs/ASISTAN-ISLEMLER.md § 2.4). Türü maaş;
 * bağlanabileceği bir sabit gider personelin (ayniOdeme, personelKalemi; ayına bakılmaz); ya da türü ödeme veya diğer olup adı
 * ücreti ya da bir kişiyi anıyor (kisiKategorisi; kuşkulu ad gizlenir). Muhtasar ve öteki vergiler kişinin değildir. Adında
 * hizmet geçiyorsa "ücret" sözcüğü yetmez; "Muhasebe" adlı hesap da kişi adı sayılmaz. Yalnız okur
 */
export async function kisiyeBagliHatirlaticilar<T extends { title: string; kind: ReminderKind; branchId: string | null }>(kayitlar: readonly T[]): Promise<T[]> {
  if (kayitlar.every((h) => h.kind === "maas")) return [...kayitlar];
  const f = s.fixedExpenses;
  const [giderler, adlar] = await Promise.all([
    // para-kapsamı: küçük tablo, adla eşleşir; tutar okunmaz
    getDb().select({ name: f.name, branchId: f.branchId, section: f.section, panelGroup: f.panelGroup }).from(f),
    kisiAdlariOku(getDb()),
  ]);
  const personelinki = giderler.filter(personelKalemi);
  const kisiler = adlar.flatMap(sozcukleri).filter((x) => !HIZMET.test(x));
  return kayitlar.filter((h) => {
    if (h.kind === "maas" || personelinki.some((g) => ayniOdeme({ ad: h.title, branchId: h.branchId }, { ad: g.name, branchId: g.branchId }))) return true;
    if (UCRET_DISI_TURLER.includes(h.kind) || reminderCategory(h.kind, h.title) === "vergi") return false;
    const ad = sozcukleri(h.title);
    const name = (ad.some((x) => HIZMET.test(x)) ? ad.filter((x) => !x.startsWith("ucret")) : ad).join(" ");
    return kisiKategorisi({ name, section: "genel", panelGroup: "diger" }, kisiler);
  });
}
