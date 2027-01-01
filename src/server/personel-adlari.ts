import "server-only";

import { and, eq, inArray, ne, or } from "drizzle-orm";

import { ALL_BRANCHES } from "@/lib/branches";
import { sozcukleri, vardiyaAdlari } from "@/lib/calc/kisi-kalemi";

import { listBranches } from "./branches";
import { getDb, schema as s } from "./db";
import { kapsamKosulu, kapsamKosuluOrtak } from "./kapsam-kosulu";

/**
 * Şubelerle sınırlı yöneticinin kendi şubelerinin personel, hesap ve vardiya adları ile personel bölümündeki harcama kategorileri:
 * yalnız asistanın kişisel kalemleri elemesi için (src/lib/assistant/kisisel-kalem.ts), hiçbir metne girmez. Seçili şubeye bakılmaz
 * (kişinin bütün şubeleri).
 *
 * Kişinin göremediği hiçbir ad okunmaz: kendi şubesine yazdığı bir adın elenip elenmediğine bakıp öbür şubede o adda biri olduğunu
 * öğrenemesin. Hesapta: şubeli personel ve müdür şubesiyle, şubesiz personel yalnız işletme geneli onunsa; sınırlı yöneticinin
 * `branch_id`si boştur, kapsamı onun şubelerinden birine değiyorsa. Kapatılmış hesap da aynı kuralla. Bütün şubeleri gören yöneticinin
 * (sahip) adı bilerek hep sayılır: o bu kişinin de yöneticisidir, yalnız daha çok satır gizler.
 *
 * Şube bilgisayarının hesabı "Tuzla şubesi" adıyla açılır: hesap adlarından kişinin şubelerinin adı ve "şube" sözü düşer, yoksa o
 * şubenin adını anan her kalem elenirdi. Vardiyanın adı serbest metindir, ayrıca iş sözü ("Temizlik", "Yedek") ve sayı düşer
 * (vardiyaAdlari). Personel adına dokunulmaz (soyadı bir şubenin adı olabilir)
 */
export async function kisiselElek(): Promise<{ adlar: string[]; personelKategorileri: ReadonlySet<number> }> {
  const db = getDb();
  const { users: u, userBranchScopes: ks } = s;
  const hesap = kapsamKosuluOrtak(u.branchId);
  const kapsami = db.select({ id: ks.userId }).from(ks).where(kapsamKosulu(ks.branchId, ALL_BRANCHES));
  const [personel, hesaplar, vardiya, kategoriler, subeler] = await Promise.all([
    db.select({ ad: s.staff.name }).from(s.staff).where(kapsamKosulu(s.staff.branchId, ALL_BRANCHES)),
    db
      .select({ ad: u.name })
      .from(u)
      .where(hesap && or(and(ne(u.role, "admin"), hesap), and(eq(u.role, "admin"), or(eq(u.branchScoped, false), inArray(u.id, kapsami))))),
    // Maaşlar'da satırı ve hesabı olmayan kişi yalnız vardiyada durur; ayrılanın alacağı sonra ödenir, gün sınırı yok
    // Vardiya kartı hesabı duran kişiyi bugünkü adıyla gösterir: o ad da sayılır
    db.selectDistinct({ ad: s.shifts.personName, hesap: u.name }).from(s.shifts).leftJoin(u, eq(u.id, s.shifts.userId)).where(kapsamKosulu(s.shifts.branchId, ALL_BRANCHES)),
    db.select({ id: s.expenseCategories.id, section: s.expenseCategories.section, panelGroup: s.expenseCategories.panelGroup }).from(s.expenseCategories),
    listBranches(),
  ]);
  const subeSozu = new Set(["sube", "subesi", ...subeler.flatMap((b) => sozcukleri(b.name))]);
  const subesiz = (ad: string) => sozcukleri(ad).filter((x) => !subeSozu.has(x)).join(" ");
  return {
    adlar: [...personel.map((r) => r.ad), ...vardiyaAdlari(vardiya.flatMap((r) => [r.ad, r.hesap ?? ""]), [...subeSozu]), ...hesaplar.map((r) => subesiz(r.ad))].filter(Boolean),
    personelKategorileri: new Set(kategoriler.filter((k) => k.section === "personel" || k.panelGroup === "personel").map((k) => k.id)),
  };
}
