import "server-only";

import { desc, isNotNull } from "drizzle-orm";

import { anaAdminEmail } from "@/lib/asil-yonetici";
import { uzaktanDurumu, type UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";
import { silinmemisler } from "@/lib/branches";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { ilkPersonelDurumlari } from "@/server/asilpos/ilk-personel";
import { loadKasaDurumlari, loadSerbestBilgileri } from "@/server/asilpos/kasa-durumu";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadSwitchDays } from "@/server/pos/tills";

/**
 * Şube ekleme ekranının verisi (docs/SUBE.md › Şube ekleme): Yönetim konsolu › "Şubeler ve kasalar" (/yonetim; bileşen
 * src/components/sube-ekleme). Şubeler, kayıtlı e-postaları, fiziksel şubelerin kasa durumu, ilk personel durumu
 * (PIN'siz), kurulu kasaların serbest bırakma bilgisi, mağaza ve yurt dışı şubelerinin geçiş günleri (Genel durum; öyle bir
 * şube yoksa okunmaz) ve fiziksel şubelerin Uzaktan anahtarının durumu (değeri değil). Yetki denetimi burada değil: çağıran sayfa requireYonetim ister
 */
export async function subeEklemeVerisi(db: DB = getDb()) {
  const [kutuk, emailRows] = await Promise.all([listBranches(db), db.select({ id: s.branches.id, email: s.branches.email }).from(s.branches)]);
  // Silinenler'deki şube listelerde yok (sayfanın altındaki katlanır "Silinenler" bölümü: subeSilinenler)
  const rows = silinmemisler(kutuk);
  const fiziksel = rows.filter((b) => b.kind === "fiziksel").map((b) => b.id);
  const durum = await loadKasaDurumlari(fiziksel, db);
  const gecisli = rows.filter((b) => b.kind === "fiziksel" && b.posSource === "asilpos" && kimlikZorunlu(b)).map((b) => b.id);
  const [personel, serbest, gunler] = await Promise.all([
    ilkPersonelDurumlari(fiziksel, db),
    loadSerbestBilgileri(
      fiziksel.filter((id) => durum[id]?.durum === "kurulu"),
      db,
    ),
    gecisli.length ? loadSwitchDays(db) : {},
  ]);
  return {
    rows,
    emails: Object.fromEntries(emailRows.map((r) => [r.id, r.email])) as Record<string, string | null>,
    durum,
    personel,
    serbest,
    gecisGunleri: Object.fromEntries(gecisli.map((id) => [id, (gunler as Record<string, string | null>)[id] ?? null])) as Record<string, string | null>,
    uzaktan: Object.fromEntries(
      rows.filter((b) => b.kind === "fiziksel").map((b) => [b.id, uzaktanDurumu({ id: b.id, country: b.country, businessType: b.businessType })]),
    ) as Record<string, UzaktanDurumu>,
    girisHesabi: anaAdminEmail(),
  };
}

/** Silinenler satırı (Şubeler ve kasalar › Silinenler) */
export interface SilinenSube {
  id: string;
  name: string;
  deletedAt: Date;
  deletedBy: string | null;
}

/** Silinenler'deki şubeler, en son silinen önce (docs/SUBE.md › Şube işlemleri › Silme) */
export async function subeSilinenler(db: DB = getDb()): Promise<SilinenSube[]> {
  const rows = await db
    .select({ id: s.branches.id, name: s.branches.name, deletedAt: s.branches.deletedAt, deletedBy: s.branches.deletedBy })
    .from(s.branches)
    .where(isNotNull(s.branches.deletedAt))
    .orderBy(desc(s.branches.deletedAt));
  return rows.map((r) => ({ ...r, deletedAt: r.deletedAt! }));
}
