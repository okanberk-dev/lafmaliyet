import "server-only";

import { and, eq, inArray, or, sql } from "drizzle-orm";

import { branchFeatures } from "@/lib/branch-features";
import { type BranchRow, kapsamIcerir } from "@/lib/branches";
import { magazaDiliCoz, type KisiDiliGirdisi } from "@/lib/dil";
import { magazaEkraniAcik } from "@/lib/perakende/magaza-ekranlari";
import { magazaZilSatirlari, type MagazaBekleyenleri } from "@/lib/perakende/magaza-bildirim";
import { can, isAdmin } from "@/lib/roles";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { currentBranchScope, currentBranches } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";
import { okutmasiVar } from "@/server/perakende/stok-belgesi";

/**
 * Zilin mağaza satırları (docs/BILDIRIMLER.md › Mağaza belgeleri): onay bekleyen sayım ve tamamlanmayı bekleyen stok
 * çıkışı (yalnız geri alınmamış okutması olan taslak: `okutmasiVar`), Onaylar başlığında, mağaza başına (metin
 * src/lib/perakende/magaza-bildirim.ts, şubenin dilinde). Kimin zilinde:
 * - yönetici: seçili kapsamın mağazaları ("Tümü"de bütün açık mağazalar, tek mağaza seçiliyken yalnız o; kafe şubesi ya da
 *   online kanal seçiliyken hiçbiri);
 * - şubelerle sınırlı yönetici: aynı kural kendi şubelerinde ("Tümü" onun kümesi; kütük zaten yalnız onun şubeleri);
 * - müdür: yalnız kilitli olduğu kendi mağazası;
 * - personel: hiçbiri (sayımı onaylayamaz, çıkışı tamamlayamaz; kör sayım). Şubesiz personel ve `gorunurSubeler`'in gizlediği
 *   mağaza da böylece hiç çıkmaz.
 * Mağaza: açık, perakende ve stoğu açık şube (menünün kuralı, `magazaEkraniAcik`). Kapsamda mağaza yoksa (Tuzla, Marina, kafe
 * şubesi, personel) mağaza tablolarına sorgu gitmez: kafenin zili bayt bayt aynı kalır; şube kütüğü okunamazsa da mağaza
 * satırı (yüklenemedi dahil) çıkmaz. Tek sorgu: şube ve tür başına sayı, en büyük kimlik ve en yeni sürüm. Para, beklenen,
 * fark ve adet okunmaz.
 */
export async function magazaBell(
  user: Pick<CurrentUser, "role" | "branchId" | "locale">,
  db: DB = getDb(),
  kutukOku: () => Promise<BranchRow[]> = currentBranches,
): Promise<PanelNotification[]> {
  if (!can(user.role, "stok.onay")) return [];
  // yönetici-kapsamı: sube yönetici isteğin kapsamını okur (sınırlıda kendi kümesi), müdür kendi şubesini
  const admin = isAdmin(user.role);
  // yönetici-kapsamı: muaf şubesiz personelin kuralı
  if (!admin && !user.branchId) return [];
  // Kütük isteğin belleğinden (`currentBranches`; kapsam seçimi ve para biçimi aynı okumayı paylaşır, ayrı sorgu yok).
  // Okunamazsa (Neon uyanırken zaman aşımı) mağaza satırları atlanır ve günlüğe yazılır, "yüklenemedi" satırı konmaz:
  // kapsamda mağaza olup olmadığı bilinemez, kafe kullanıcısının ziline (Tuzla, Marina) mağaza satırı düşmemeli. Kapsamda
  // mağaza varken mağaza tablosunun okuması düşerse hata yükselir, zil "yüklenemedi" satırını koyar (bulgu 88)
  let kutuk: BranchRow[];
  try {
    kutuk = await kutukOku();
  } catch (e) {
    console.error("Zil: şube kütüğü okunamadı, mağaza satırları atlandı", e);
    return [];
  }
  const magazalar = kutuk.filter((b) => b.active && magazaEkraniAcik(branchFeatures(b), b));
  if (!magazalar.length) return [];
  const scope = admin ? await currentBranchScope() : user.branchId;
  const gorunen = scope ? magazalar.filter((b) => kapsamIcerir(scope, b.id)) : [];
  if (!gorunen.length) return [];
  return magazaZilSatirlari(await bekleyenler(db, gorunen, user));
}

/** Mağazaların bekleyen belgeleri (kütüğün sırasıyla); satırın dili bakan kişinin, seçmemişse mağazanın */
async function bekleyenler(db: DB, magazalar: readonly BranchRow[], kisi: KisiDiliGirdisi): Promise<MagazaBekleyenleri[]> {
  const t = s.magazaStokBelgeleri;
  const rows = await db
    .select({ subeId: t.branchId, tur: t.tur, n: sql<number>`count(*)::int`, son: sql<number>`max(${t.id})::int`, surum: sql<number>`max(${t.surum})::int` })
    .from(s.magazaStokBelgeleri)
    .where(
      and(
        inArray(s.magazaStokBelgeleri.branchId, magazalar.map((b) => b.id)),
        or(and(eq(t.tur, "sayim"), eq(t.durum, "incelemede")), and(eq(t.tur, "cikis"), eq(t.durum, "taslak"), okutmasiVar())),
      ),
    )
    .groupBy(t.branchId, t.tur);
  const bul = (subeId: string, tur: "sayim" | "cikis") => {
    const r = rows.find((x) => x.subeId === subeId && x.tur === tur);
    const sayi = Number(r?.n ?? 0);
    return { sayi, id: sayi === 1 ? Number(r!.son) : null, surum: Number(r?.surum ?? 0) };
  };
  return magazalar.map((b) => ({ subeId: b.id, subeAdi: b.name, dil: magazaDiliCoz(kisi, b.locale), sayim: bul(b.id, "sayim"), cikis: bul(b.id, "cikis") }));
}
