import "server-only";

import { inArray } from "drizzle-orm";

import { personelKalemi } from "@/lib/calc/gider-artisi";
import { hatirlaticiKisinin, kisiSozcukleri, vardiyaAdlari } from "@/lib/calc/kisi-kalemi";
import { ayniOdeme } from "@/lib/cash-plan";
import { reminderCategory, type ReminderKind } from "@/lib/reminders";
import { listBranchesTam } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf, satirGorunur } from "@/server/kapsam-kosulu";
import { kisiselElek } from "@/server/personel-adlari";

import { kisiAdlariOku } from "./icgoruler";

/** Bütün şubelerin kişi adları: personel, hesaplar ve vardiya. Şubelerle sınırlı yöneticide hiç okunmaz (kisiselElek) */
async function butunKisiler(): Promise<string[]> {
  const [adlar, vardiyadakiler, subeler] = await Promise.all([
    kisiAdlariOku(getDb()),
    // Maaşlar'da ve hesaplarda olmayan, yalnız vardiyaya elle yazılmış çalışan (ayrılan da: alacağı sonra ödenir)
    // yönetici-kapsamı: muaf bütün şubelerin adları; yalnız ad eşleştirmek için, kişiye gösterilmez
    // şube-ayrımı: icgoru.kisi-adlari
    getDb().selectDistinct({ ad: s.shifts.personName }).from(s.shifts),
    // yönetici-kapsamı: tam-kutuk yalnız adın içindeki şube adını ayıklamak için, kişiye gösterilmez
    listBranchesTam(),
  ]);
  return [...adlar, ...vardiyaAdlari(vardiyadakiler.map((v) => v.ad), subeler.map((b) => b.name))];
}

/**
 * Tutarı bir kişinin ücreti olabilecek hatırlatıcılar: modele tutarı gitmez (docs/ASISTAN-ISLEMLER.md § 2.4). Türü maaş;
 * bağlanabileceği bir sabit gider personelin (ayniOdeme, personelKalemi; ayına bakılmaz); türü ödeme veya diğer olup adı ücreti
 * ya da bir kişiyi anıyor (kisiKategorisi; kuşkulu ad gizlenir); ya da türü fatura olup adında açıkça kişi ödemesi yazıyor. Muhtasar ve öteki vergiler kişinin değildir. Adında
 * hizmet geçiyorsa "ücret" sözcüğü yetmez; "Muhasebe" adlı hesap da kişi adı sayılmaz. Şubelerle sınırlı yöneticide yalnız kendi
 * şubelerinin gideri ve personeliyle karar verilir (öbür şubede değişen ad onun yanıtını değiştirmez). Yalnız okur
 */
export async function kisiyeBagliHatirlaticilar<T extends { title: string; kind: ReminderKind; branchId: string | null }>(kayitlar: readonly T[]): Promise<T[]> {
  if (kayitlar.every((h) => h.kind === "maas")) return [...kayitlar];
  const f = s.fixedExpenses;
  const [giderler, adlar] = await Promise.all([
    // para-kapsamı: küçük tablo, adla eşleşir; tutar okunmaz
    getDb().select({ name: f.name, branchId: f.branchId, section: f.section, panelGroup: f.panelGroup }).from(f),
    kapsamliKisiOf() ? kisiselElek().then((e) => e.adlar) : butunKisiler(),
  ]);
  // yönetici-kapsamı: sube öbür şubenin gideri satirGorunur ile düşer; şubesiz gider eşleşmede kalır (yalnız daha çok satır gizler)
  const personelinki = giderler.filter((g) => personelKalemi(g) && (g.branchId === null || satirGorunur(g.branchId)));
  const kisiler = kisiSozcukleri(adlar);
  return kayitlar.filter((h) => {
    if (h.kind === "maas" || personelinki.some((g) => ayniOdeme({ ad: h.title, branchId: h.branchId }, { ad: g.name, branchId: g.branchId }))) return true;
    return reminderCategory(h.kind, h.title) !== "vergi" && hatirlaticiKisinin(h, kisiler);
  });
}

/** Verilen kimliklerden kişiye bağlı olanların kayıtları (Bugün özeti ve bekleyen işler: kalemde şube yok) */
export async function kisiyeBagliKayitlar(kimlikler: readonly number[]) {
  if (!kimlikler.length) return [];
  const r = s.reminders;
  return kisiyeBagliHatirlaticilar(await getDb().select({ id: r.id, title: r.title, kind: r.kind, branchId: r.branchId, amount: r.amount, note: r.note }).from(r).where(inArray(r.id, [...new Set(kimlikler)])));
}
