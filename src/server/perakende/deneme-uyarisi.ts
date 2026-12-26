import "server-only";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { bildirimKaniti, denemeUyarisiOf, kasaDenemede, type DenemeNotu, type DenemeUyarisi } from "@/lib/perakende/deneme-uyarisi";
import { kasaDevirli } from "@/lib/perakende/stok-kasa";
import { readKasaKaydi } from "@/server/asilpos/kasa-durumu";
import { getDb, schema as s } from "@/server/db";

import { denemeBelgeleriKasada, denemeBelgesiKasada, kasaStokDestegi, type Exec } from "./stok-belgesi";
import { stokSubesi } from "./stok-kasa";

/**
 * Şubenin kasası denemedeyken yazılacak stok uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı; kural
 * src/lib/perakende/deneme-uyarisi.ts). Kapısız iç okuma: sayfa mağaza kapısından geçirdiği şubeyi verir (kapi.tsx). Kafede ve
 * stoğu kapalı mağazada sorgu yok. Yalnız okur; onayı ve belgeyi değiştirmez.
 *
 * Kanıt, kasanın bildirimleri: stok özetinin panele geldiği an (`updated_at`), sayım sonucunun geldiği an ve belgenin uygulandığı
 * an. Bakiyesi silinmiş deneme özeti, satırdaki kasanın denemesinin bittiğini söyler (gerçek özet ya da `deneme_bitti` siler).
 * Aynı şubede iki kasa sunucusu olabilir ve stok kimliği kasa kaydındakinden farklı olabilir: hangi bildirimin sayılacağı
 * `bildirimKaniti`'nde. Özetin kip başına tek satırını öteki kasa da yazar; belgeler bu yüzden ayrıca kanıttır. Seviye yalnız kasa denemedeyken okunur
 */
export async function denemeUyarisiOku(sube: Parameters<typeof stokSubesi>[0] & { id: string }, db: Exec = getDb()): Promise<DenemeUyarisi | null> {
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
  const kanit = bildirimKaniti([...ozetler, ...belgeler], kayit);
  if (!kasaDenemede(kanit)) return null;
  return denemeUyarisiOf({ stokVar: true, ...kanit, seviye: (await kasaStokDestegi(sube.id, db)).seviye });
}

/**
 * Denemede uygulanmış belgenin notu. Belgenin malı bugünkü kasada değilse (temiz başlangıç, kasa değişti) null: "yeniden girmeyin"
 * denmez. Kasa denemedeyse uyarının kendisi. Gerçek kullanımdaysa kasanın kendi seviyesi belirler, panelin duyurusu değil: devri
 * bilen kasada `yolda` (bildirimi gelince belge gerçek stok olur), eskisinde null
 */
export async function denemeNotuOku(sube: Parameters<typeof denemeUyarisiOku>[0], belgeId: number, db: Exec = getDb()): Promise<DenemeNotu | null> {
  if (!stokSubesi(sube) || !(await denemeBelgesiKasada(db, sube.id, eq(s.magazaStokBelgeleri.id, belgeId)))) return null;
  return kasadakininNotu(sube, db);
}

/** Malı bugünkü kasada duran deneme belgesinin notu */
const kasadakininNotu = async (sube: Parameters<typeof denemeUyarisiOku>[0], db: Exec): Promise<DenemeNotu | null> =>
  (await denemeUyarisiOku(sube, db)) ?? (kasaDevirli((await kasaStokDestegi(sube.id, db)).seviye) ? "yolda" : null);

/**
 * Denemede uygulanmış belgelerden (`belgeler`) gerçek stoğa girmeyenler: `denemeNotuOku`'nun null dedikleri. Deneme sürerken ve devir
 * bildirimi yoldayken belge bunlardan değildir. Aday yoksa sorgu yok; sorgu sayısı belge sayısıyla artmaz
 */
export async function denemedeKalanlar(subeId: string, belgeler: readonly number[], db: Exec = getDb()): Promise<Set<number>> {
  if (!belgeler.length) return new Set();
  const b = s.branches;
  const [sube] = await db.select({ id: b.id, kind: b.kind, active: b.active, businessType: b.businessType, features: b.features }).from(b).where(eq(b.id, subeId));
  if (!sube || !stokSubesi(sube)) return new Set();
  const kasada = await denemeBelgeleriKasada(db, subeId, inArray(s.magazaStokBelgeleri.id, [...belgeler]));
  const kalir = kasada.size > 0 && (await kasadakininNotu(sube, db)) !== null;
  return new Set(belgeler.filter((id) => !(kalir && kasada.has(id))));
}
