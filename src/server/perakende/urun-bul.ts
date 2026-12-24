import "server-only";

import { eq } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { depoBolumDagilimi } from "@/lib/perakende/depo-bolumu";
import { depoBakiyeleriOku, urunDagilimi } from "@/lib/perakende/ic-depo";
import { stokGizli, type StokGorunumu } from "@/lib/perakende/urun-ekrani";
import { can, type Capability } from "@/lib/roles";
import { getDb, schema as s, type DB } from "@/server/db";

import { bolumBakiyeleri, depolarinBolumleri } from "./depo-bolumu";
import { ozetDepolari } from "./ic-depo";
import { adlaBul, bulmaKapisi, grupCesitleri, koduylaBul, urunGetirMaliyetsiz, type KatalogKisisi, type PerakendeUrunu } from "./katalog";
import { korSayimKapsamlari } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/**
 * Ürün bul ve Ürünler'in son bilinen stoğu (KP-23; docs/PERAKENDE-KATALOG.md §9). Rafta okutulan ürünün kartı: ürün (alış
 * maliyeti hiçbir rolde yok), aynı gruptaki çeşitler ve her birinin son bilinen stoğu.
 *
 * Stok kasanın GERÇEK özetinden okunur (stokOzeti().gercek; deneme özeti hiçbir zaman), kasanın bildirdiği anla. Kör sayım
 * sunucuda uygulanır: şubede açık bir sayım (sayılıyor, kasada, incelemede) ürünü kapsıyorsa `stok.onay`'ı olmayan kişinin
 * yanıtında adet HİÇ yoktur ("gizli"); yetkili adedi görür. Kapı katalogdaki gibi (bulmaKapisi: katalog.yonet ya da stok.say,
 * kişinin şubesi, "Tümü" ve kafe reddedilir).
 *
 * İç depolar (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): Ürün bul'un kartında adedin yanında yerlere dağılım
 * ("Mağaza 4 · Arka depo 12"); yalnız İç depolar açık, kasanın gerçek özeti dağılımı biliyor ve ürünün depo kaydı varken. Kör
 * sayımın "gizli" yanıtında dağılım da yoktur. Ürünler listesi dağılım istemez. Deponun bölümlerinde stok varsa miktarı
 * bölümlere de ayrılır ("Arka depo 12 (Raf A1 8, Bölümsüz 4)"); özette olmayan ürünün bölümünde stok görünüyorsa toplamı 0'dır.
 */

export interface UrunKarti {
  urun: PerakendeUrunu;
  stok: StokGorunumu;
  cesitler: { urun: PerakendeUrunu; stok: StokGorunumu }[];
}

const BULMA: readonly Capability[] = ["katalog.yonet", "stok.say"];

/**
 * Ürünlerin son bilinen stoğu (aynı kişinin aynı şubedeki görünümü): şubenin stok özelliği kapalıysa "kapali" (stok tablosuna
 * gidilmez); gerçek özet yoksa "bildirilmedi"; ürün özette yoksa "ozette_yok"; kör sayım kapsıyorsa ve kişi yetkili değilse
 * "gizli" (adet yanıta girmez); değilse adet ve an. `dagilim` istenirse (Ürün bul) adedin yerlere dağılımı da (iç depolar)
 */
export async function stokGorunumleri(
  kisi: KatalogKisisi,
  subeId: string,
  urunler: readonly Pick<PerakendeUrunu, "id" | "kategoriYolu">[],
  db: DB = getDb(),
  secenek: { dagilim?: boolean } = {},
): Promise<Map<number, StokGorunumu>> {
  const sube = await bulmaKapisi(kisi, subeId, db);
  const out = new Map<number, StokGorunumu>();
  if (!urunler.length) return out;
  const [b] = await db.select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features }).from(s.branches).where(eq(s.branches.id, sube.id));
  if (!b || !hasFeature(b, "stok")) {
    for (const u of urunler) out.set(u.id, { durum: "kapali" });
    return out;
  }
  const stokOnay = can(kisi.role, "stok.onay");
  const [ozet, sayimlar] = await Promise.all([stokOzeti(sube.id, db), stokOnay ? Promise.resolve([]) : korSayimKapsamlari(sube.id, db)]);
  const gercek = ozet.gercek;
  const bakiye = new Map<number, number>();
  if (gercek && Array.isArray(gercek.bakiyeler)) {
    for (const x of gercek.bakiyeler) if (Array.isArray(x) && typeof x[0] === "number" && typeof x[1] === "number") bakiye.set(x[0], x[1]);
  }
  // İç depolar: dağılım yalnız istenince, özellik açık ve özet dağılımı biliyorken (depo adları; miktar özetten)
  const dagilim = secenek.dagilim && gercek ? depoBakiyeleriOku(gercek.depoBakiyeleri) : null;
  const depolar = dagilim ? await ozetDepolari(db, b, dagilim) : null;
  const depoIds = depolar?.map((d) => d.id) ?? [];
  const bolumler = await depolarinBolumleri(db, sube.id, depoIds);
  const bolumStogu = bolumler.length ? await bolumBakiyeleri(db, sube.id, { depoIds, urunIds: urunler.map((u) => u.id) }) : null;
  for (const u of urunler) {
    if (stokGizli(stokOnay, sayimlar, u)) out.set(u.id, { durum: "gizli" });
    else if (!gercek) out.set(u.id, { durum: "bildirilmedi" });
    else {
      const bolumPaylari = (depoId: number, q: number) => depoBolumDagilimi(q, bolumler.filter((x) => x.depoId === depoId), bolumStogu?.get(depoId)?.get(u.id));
      // Özet sıfır miktarı saklamaz: bölümünde stok görünen ürün özette yoksa toplamı 0'dır
      const miktar = bakiye.get(u.id) ?? ([...(bolumStogu?.values() ?? [])].some((x) => x.has(u.id)) ? 0 : undefined);
      const an = gercek.an.toISOString();
      const yerler = miktar !== undefined && depolar ? urunDagilimi(u.id, miktar, dagilim, depolar, bolumPaylari) : null;
      out.set(u.id, miktar === undefined ? { durum: "ozette_yok", an } : yerler ? { durum: "adet", miktar, an, dagilim: yerler } : { durum: "adet", miktar, an });
    }
  }
  return out;
}

async function kartKur(kisi: KatalogKisisi, subeId: string, urun: PerakendeUrunu, db: DB): Promise<UrunKarti> {
  const cesitler = await grupCesitleri(kisi, subeId, urun.grupKodu, urun.id, db, BULMA);
  const stok = await stokGorunumleri(kisi, subeId, [urun, ...cesitler], db, { dagilim: true });
  return {
    urun,
    stok: stok.get(urun.id) ?? { durum: "bildirilmedi" },
    cesitler: cesitler.map((c) => ({ urun: c, stok: stok.get(c.id) ?? { durum: "bildirilmedi" } })),
  };
}

/** Okutulan ya da yazılan kodla ürün kartı (barkod tam, yoksa stok kodu tam; arşivdeki dahil); yoksa null */
export async function urunBul(kisi: KatalogKisisi, subeId: string, kod: string, db: DB = getDb()): Promise<UrunKarti | null> {
  const urun = await koduylaBul(kisi, subeId, kod, db, BULMA);
  return urun ? kartKur(kisi, subeId, urun, db) : null;
}

/** Kimlikle ürün kartı (Ürün bul'da çeşide ya da son okutulana dokunmak); maliyetsiz */
export async function urunKarti(kisi: KatalogKisisi, subeId: string, id: number, db: DB = getDb()): Promise<UrunKarti | null> {
  const urun = await urunGetirMaliyetsiz(kisi, subeId, id, db, BULMA);
  return urun ? kartKur(kisi, subeId, urun, db) : null;
}

/** Ad aramasının sonucu: ürünler (maliyetsiz) ve son bilinen stokları; `fazla`: listede gösterilenden fazlası var */
export interface AdlaBulunanlar {
  urunler: { urun: PerakendeUrunu; stok: StokGorunumu }[];
  fazla: boolean;
}

/** Ürün bul'un ad araması (ilk 20 ürün, `adlaBul`); stok kartla aynı kuralla: kör sayımda adet yanıta girmez */
export async function urunAdlaBul(kisi: KatalogKisisi, subeId: string, arama: string, db: DB = getDb()): Promise<AdlaBulunanlar> {
  const { urunler, fazla } = await adlaBul(kisi, subeId, arama, db, BULMA);
  const stok = await stokGorunumleri(kisi, subeId, urunler, db);
  return { urunler: urunler.map((urun) => ({ urun, stok: stok.get(urun.id) ?? { durum: "bildirilmedi" } })), fazla };
}
