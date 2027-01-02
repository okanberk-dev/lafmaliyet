import "server-only";

import { kalemGorunumu, type KalemGorunumu, UZAKTAN_BIRLIKTE_ROLU } from "@/lib/asilpos/uzaktan-fiyat";
import { HOME_BRANCH_ID } from "@/lib/prices/branch";
import { subeFiyatiYaz, subeKalemleri, type FiyatKanali } from "@/server/asilpos/uzaktan-fiyat";
import type { DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/** Menü sayfasının yazdığı fiyat, çekirdeğin sözleriyle (İşlem geçmişi, sabitleme kaydı, fiyat geçmişindeki kaynak) */
const MENU_KANALI: FiyatKanali = { islem: "Menüden fiyat", sabitlemeOnu: "Şube menülerinden ", kaynak: "manual" };

/** Fiyat yazılacak şube ve ekranda görülen fiyat durumunun özeti */
export interface MenuFiyatHedefi {
  id: string;
  name: string;
  surum: string;
}

const DEGISTI = "Fiyat bu arada değişti; güncel fiyata bakıp yeniden deneyin";

/**
 * Menü sayfasından fiyat (docs/ASILPOS.md › Menü sayfası). Kural yazmaz: her şubeyi Uzaktan'ın çekirdeği yazar
 * (src/server/asilpos/uzaktan-fiyat.ts › subeFiyatiYaz: siteli üründe önce site, bayat fiyat ezilmez, geçerlilik "Hemen").
 *
 * - `yalniz`: yalnız `sube`. Ana şubenin siteli ürününde fiyatı izleyen öbür şube önce bugünkü fiyatında sabitlenir.
 * - `hepsi`: `sube` ve `digerleri`. Önce hepsinin özeti ve engeli denetlenir (biri tutmazsa hiçbiri yazılmaz); ana şube
 *   önce yazılır (izleyen şube onunla geçer), sonra fiyatı hâlâ farklı olan şube. Bu arada başkasının değiştirdiği
 *   şube yazılmaz. Yarıda kalırsa hata hangisinin yazıldığını söyler.
 *
 * Yetkiyi, kapsamı ve para birimini çağıran denetler (src/server/actions/menu-sayfasi.ts)
 */
export async function menuFiyatiYaz(
  db: DB,
  kisi: { id: number; name: string },
  d: { saleItemId: number; set: { priceMinor?: number; priceMinorL?: number }; kapsam: "yalniz" | "hepsi"; sube: MenuFiyatHedefi; digerleri: readonly MenuFiyatHedefi[] },
): Promise<{ degisti: boolean; mesaj: string }> {
  const item = { id: String(d.saleItemId) };
  const oku = async (b: { id: string; name: string }): Promise<KalemGorunumu> => {
    const now = new Date();
    const k = (await subeKalemleri(db, b.id, item, now))[0];
    if (!k) throw new UserError(`Bu ürün artık ${b.name} menüsünde değil; liste yenilendi`);
    return kalemGorunumu(k, now);
  };
  const hedefler = d.kapsam === "hepsi" ? [d.sube, ...d.digerleri].sort((a, b) => Number(b.id === HOME_BRANCH_ID) - Number(a.id === HOME_BRANCH_ID)) : [d.sube];
  const gorulen = new Map<string, KalemGorunumu["fiyat"]>();
  for (const b of hedefler) {
    const g = await oku(b);
    gorulen.set(b.id, g.fiyat);
    if (g.surum !== b.surum) throw new UserError(DEGISTI);
    if (g.can !== true) throw new UserError(hedefler.length > 1 ? `${b.name}: ${g.can}` : g.can);
  }

  const yazilan: string[] = [];
  const mesajlar: string[] = [];
  for (const b of hedefler) {
    // Ana şubenin yazımı bu şubeyi de değiştirmiş olabilir: özet ve fark şimdiki hâlinden. Fiyat görülenden de yazılandan da
    // farklıysa site beklenirken başkası değiştirmiştir: üstüne yazılmaz
    const g = await oku(b);
    const once = gorulen.get(b.id)!;
    const baskasi = (["priceMinor", "priceMinorL"] as const).some((alan) => g.fiyat[alan] !== once[alan] && g.fiyat[alan] !== d.set[alan]);
    if (baskasi) throw new UserError(yazilan.length ? `${yazilan.join(", ")} fiyatı yazıldı, ${b.name} yazılmadı: ${DEGISTI}` : DEGISTI);
    const set = {
      ...(d.set.priceMinor !== undefined && d.set.priceMinor !== g.fiyat.priceMinor ? { priceMinor: d.set.priceMinor } : {}),
      ...(d.set.priceMinorL !== undefined && d.set.priceMinorL !== g.fiyat.priceMinorL ? { priceMinorL: d.set.priceMinorL } : {}),
    };
    if (!Object.keys(set).length) continue;
    const takipci = b.id !== HOME_BRANCH_ID ? undefined : d.kapsam === "hepsi" ? ("birlikte" as const) : ("sabitle" as const);
    const r = await subeFiyatiYaz(db, { item, set, effectiveFrom: null, surum: g.surum, takipci, actor: { role: UZAKTAN_BIRLIKTE_ROLU } }, b, kisi, new Date(), MENU_KANALI);
    if (r.status !== 200) {
      const neden = String(r.body.error ?? "fiyat yazılamadı");
      throw new UserError(yazilan.length ? `${yazilan.join(", ")} fiyatı yazıldı, ${b.name} yazılamadı: ${neden}` : neden);
    }
    yazilan.push(b.name);
    mesajlar.push(String(r.body.mesaj));
  }
  return { degisti: yazilan.length > 0, mesaj: mesajlar.join(" · ") };
}
