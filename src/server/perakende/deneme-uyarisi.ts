import "server-only";

import { and, eq, isNotNull, sql } from "drizzle-orm";

import { denemeUyarisiOf, kasaDenemede, type DenemeUyarisi } from "@/lib/perakende/deneme-uyarisi";
import { readKasaKaydi } from "@/server/asilpos/kasa-durumu";
import { getDb, schema as s, type DB } from "@/server/db";

import { kasaStokDestegi } from "./stok-belgesi";
import { stokSubesi } from "./stok-kasa";

/**
 * Şubenin kasası denemedeyken yazılacak stok uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı; kural
 * src/lib/perakende/deneme-uyarisi.ts). Kapısız iç okuma: sayfa mağaza kapısından geçirdiği şubeyi verir (kapi.tsx). Kafede ve
 * stoğu kapalı mağazada sorgu yok. Yalnız okur; onayı ve belgeyi değiştirmez.
 *
 * Kanıt, kasanın bildirimleri: stok özetinin panele geldiği an (`updated_at`), sayım sonucunun geldiği an ve belgenin uygulandığı
 * an. Bakiyesi silinmiş deneme özeti, satırdaki kasanın denemesinin bittiğini söyler (gerçek özet ya da `deneme_bitti` siler).
 * Aynı şubede iki kasa sunucusu olabilir: şubenin kasa kaydında kimlik varsa yalnız o kasanın bildirimleri sayılır, yoksa hepsi.
 * Özetin kip başına tek satırını öteki kasa da yazar; belgeler bu yüzden ayrıca kanıttır. Seviye yalnız kasa denemedeyken okunur
 */
export async function denemeUyarisiOku(sube: Parameters<typeof stokSubesi>[0] & { id: string }, db: DB = getDb()): Promise<DenemeUyarisi | null> {
  if (!stokSubesi(sube)) return null;
  const o = s.magazaStokOzetleri;
  const b = s.magazaStokBelgeleri;
  const [kayit, ozetler, belgeler] = await Promise.all([
    readKasaKaydi(sube.id, db),
    db.select({ kasa: o.kasaKimligi, deneme: sql<boolean>`${o.egitim} and ${o.bakiyeler} is not null`, an: o.updatedAt }).from(o).where(eq(o.branchId, sube.id)),
    db
      .select({ kasa: b.kasaKimligi, deneme: sql<boolean>`${b.egitim}`, an: sql<Date | null>`max(greatest(${b.sonucAt}, ${b.uygulandiAt}))`.mapWith(b.uygulandiAt) })
      .from(b)
      .where(and(eq(b.branchId, sube.id), isNotNull(b.egitim)))
      .groupBy(b.kasaKimligi, b.egitim),
  ]);
  const bildirimler = [...ozetler, ...belgeler].filter((r) => !kayit?.kimlik || r.kasa === kayit.kimlik);
  const son = (deneme: boolean): Date | null => bildirimler.reduce<Date | null>((en, r) => (r.deneme === deneme && r.an && (!en || r.an > en) ? r.an : en), null);
  const kanit = { sonDeneme: son(true), sonGercek: son(false) };
  if (!kasaDenemede(kanit)) return null;
  return denemeUyarisiOf({ stokVar: true, ...kanit, seviye: (await kasaStokDestegi(sube.id, db)).seviye });
}
