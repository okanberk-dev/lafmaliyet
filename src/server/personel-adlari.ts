import "server-only";

import { isNull, or } from "drizzle-orm";

import { ALL_BRANCHES } from "@/lib/branches";

import { getDb, schema as s } from "./db";
import { kapsamKosulu } from "./kapsam-kosulu";

/**
 * Şubelerle sınırlı yöneticinin kendi şubelerinin personel ve hesap adları ile personel bölümündeki harcama kategorileri: yalnız
 * asistanın kişisel kalemleri elemesi için (src/lib/assistant/kisisel-kalem.ts), hiçbir metne girmez. Başka şubenin personeli
 * okunmaz: orada değişen ad onun yanıtını değiştirmez. Şubesiz hesap (yönetici, sahip) hiçbir şubenin değildir, adı hep sayılır: yalnız
 * daha çok satır gizler. Seçili şubeye bakılmaz (kişinin bütün şubeleri)
 */
export async function kisiselElek(): Promise<{ adlar: string[]; personelKategorileri: ReadonlySet<number> }> {
  const db = getDb();
  const hesap = kapsamKosulu(s.users.branchId, ALL_BRANCHES);
  const [personel, hesaplar, kategoriler] = await Promise.all([
    db.select({ ad: s.staff.name }).from(s.staff).where(kapsamKosulu(s.staff.branchId, ALL_BRANCHES)),
    db.select({ ad: s.users.name }).from(s.users).where(hesap && or(hesap, isNull(s.users.branchId))),
    db.select({ id: s.expenseCategories.id, section: s.expenseCategories.section, panelGroup: s.expenseCategories.panelGroup }).from(s.expenseCategories),
  ]);
  return {
    adlar: [...personel, ...hesaplar].map((r) => r.ad),
    personelKategorileri: new Set(kategoriler.filter((k) => k.section === "personel" || k.panelGroup === "personel").map((k) => k.id)),
  };
}
