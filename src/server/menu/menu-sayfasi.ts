import "server-only";

import { eq, inArray } from "drizzle-orm";

import { kalemGorunumu, type KalemGirdisi } from "@/lib/asilpos/uzaktan-fiyat";
import { engelSayisi, readKasaBildirimi } from "@/lib/menu/gecis-raporu";
import type { MenuKalemFiyati, MenuKalemi, MenuSayfasi } from "@/lib/menu/menu-sayfasi";
import { menuIsaret, posMenuKasaKey } from "@/lib/menu/pos-menu";
import { loadPosMenu, planliIcerik, readMenuDurumu } from "@/server/asilpos/menu";
import { readGecisRaporu } from "@/server/asilpos/menu-rapor";
import { subeKalemleri } from "@/server/asilpos/uzaktan-fiyat";
import { kasadaVarSayisi } from "@/server/asilpos/yerel-urunler";
import { getDb, schema as s, type DB } from "@/server/db";

/** Kalemin yazıma giden fiyat durumu: Uzaktan'ın gördüğüyle aynı (özet, fiyat, engel) */
function fiyatDurumu(k: KalemGirdisi, now: Date): MenuKalemFiyati & { kendi: boolean } {
  const g = kalemGorunumu(k, now);
  return {
    surum: g.surum,
    priceMinor: g.fiyat.priceMinor,
    priceMinorL: g.fiyat.priceMinorL,
    kendi: g.kendi,
    engel: g.can === true ? null : g.can,
    bekleyen: g.bekleyen.map(({ effectiveFrom, priceMinor, priceMinorL }) => ({ effectiveFrom, priceMinor, priceMinorL })),
  };
}

/**
 * Menü sayfasının verisi (`/panel/menu`; docs/ASILPOS.md › Menü sayfası): şubenin kasasına giden liste (menü ucunun okuduğu
 * yer: loadPosMenu; ana şubenin anı gelmiş planı dahil) ve her kalemin fiyatının düzeltilebilir hâli (Uzaktan'ın fiyat
 * ucunun okuduğu yer: subeKalemleri). `subeler`: aynı menüyü satan şubeler (sayfanın sekmeleri); kapsamı çağıran daraltır.
 * Yalnız okur. Kip `site` iken menü ucu kasaya kalem göndermez; liste yine gösterilir, durum satırı bunu söyler
 */
export async function loadMenuSayfasi(branchId: string, subeler: readonly { id: string; name: string }[], now: Date = new Date(), db: DB = getDb()): Promise<MenuSayfasi> {
  const obur = subeler.filter((b) => b.id !== branchId);
  const [durum, okuma, bu, oburKalemler, [kasaKaydi], rapor, kasadaVar] = await Promise.all([
    readMenuDurumu(db, branchId, now),
    loadPosMenu(db, branchId, now),
    subeKalemleri(db, branchId, undefined, now),
    Promise.all(obur.map(async (b) => new Map((await subeKalemleri(db, b.id, undefined, now)).map((k) => [k.saleItemId, k])))),
    db
      .select({ value: s.integrationState.value })
      .from(s.integrationState)
      .where(eq(s.integrationState.key, posMenuKasaKey(branchId))),
    readGecisRaporu(db, branchId),
    kasadaVarSayisi([branchId], db),
  ]);
  const content = planliIcerik(okuma.content, durum.ev);
  const kategoriler = [...content.categories].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "tr"));
  const kategoriSirasi = new Map(kategoriler.map((c, i) => [c.key, i]));
  const kayit = new Map(okuma.kalemler.map((k) => [String(k.id), k]));
  const fiyatlar = new Map(bu.map((k) => [k.saleItemId, k]));
  const ids = [...okuma.kalemler.map((k) => k.id), ...okuma.atlanan.map((a) => a.id)];
  const atlananIds = okuma.atlanan.map((a) => a.id);
  const [bilgiler, atlananSatirlar] = await Promise.all([
    ids.length
      ? db.select({ id: s.saleItems.id, name: s.saleItems.name, archivedAt: s.saleItems.archivedAt, menuRemovedAt: s.saleItems.menuRemovedAt }).from(s.saleItems).where(inArray(s.saleItems.id, ids))
      : [],
    atlananIds.length ? db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.saleItemId, atlananIds)) : [],
  ]);
  const bilgi = new Map(bilgiler.map((b) => [b.id, b]));

  const kalemler: MenuKalemi[] = [...content.items]
    .sort((a, b) => (kategoriSirasi.get(a.category) ?? 0) - (kategoriSirasi.get(b.category) ?? 0) || a.sort - b.sort || a.name.localeCompare(b.name, "tr") || Number(a.id) - Number(b.id))
    .flatMap((k) => {
      const satir = kayit.get(k.id);
      if (!satir) return [];
      const b = bilgi.get(satir.id);
      const fiyat = k.onMenu ? fiyatlar.get(satir.id) : undefined;
      return [
        {
          saleItemId: satir.id,
          productId: satir.productId,
          ad: k.name,
          kategori: k.category,
          gorsel: k.image,
          bagli: satir.siteMenuId !== null,
          priceMinor: k.priceMinor,
          priceMinorL: k.priceMinorL,
          onMenu: k.onMenu,
          kapali: k.onMenu ? null : b?.archivedAt ? "arsiv" : b?.menuRemovedAt ? "her-sube" : "bu-sube",
          fiyat: fiyat ? fiyatDurumu(fiyat, now) : null,
          digerleri: obur.flatMap((o, i) => {
            const d = oburKalemler[i]!.get(satir.id);
            if (!d) return [];
            return [{ id: o.id, ad: o.name, ...fiyatDurumu(d, now) }];
          }),
        } satisfies MenuKalemi,
      ];
    });

  return {
    branchId,
    kaynak: durum.kaynak,
    isaret: menuIsaret(durum.mark.n, durum.p),
    kasa: readKasaBildirimi(kasaKaydi?.value),
    raporEngeli: rapor ? engelSayisi(rapor) : null,
    kategoriler: kategoriler.filter((c) => content.items.some((k) => k.category === c.key)).map((c) => ({ key: c.key, ad: c.name })),
    kalemler,
    atlanan: okuma.atlanan.flatMap((a) =>
      // Kendi fiyatı olmayan kalem yabancı para birimli şubede beklenen bir durum (P9); o şubenin bu sayfası yok
      a.reason === "no_branch_price"
        ? []
        : [{ id: a.id, ad: bilgi.get(a.id)?.name ?? String(a.id), neden: a.reason, productId: atlananSatirlar.find((p) => p.saleItemId === a.id)?.id ?? null }],
    ),
    yalnizSitede: bu.filter((k) => k.saleItemId === null).length,
    kasadaVar,
  };
}
