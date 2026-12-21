import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import type { YerSecimi } from "@/lib/perakende/ic-depo";
import {
  bakiyeleriOku,
  STOK_ARAMA_EN_COK,
  stokOzetiHesapla,
  stokOzetiSuz,
  stokSayfasi,
  type StokKatalogSatiri,
  type StokOzetiEkranVerisi,
  type StokSuzgeci,
} from "@/lib/perakende/stok-ozeti";
import { can } from "@/lib/roles";
import { ulkeOf } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { ozetYeri } from "./ic-depo";
import { kapi, maliyetGorur, type KatalogKisisi } from "./katalog";
import { stokOzeti } from "./stok-kasa";

/**
 * Mağazanın Stok özeti ekranının okuması (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı). Kasanın son stok özeti
 * (stokOzeti: gerçek ya da, istenirse, deneme), şubenin kataloğu, son onaylı ya da uygulanmış sayım ve açılış sayımı yapıldı
 * mı. Süzgeç, arama ve sayfa sunucuda (saf hesap src/lib/perakende/stok-ozeti.ts): yanıtta yalnız sayfanın satırları.
 *
 * Kapı: `stok.onay` (yönetici, müdür; personel açmaz: kör sayım), sonra kataloğun kapısı (şubesiz kişi şube okunmadan, "Tümü",
 * kişinin şubesi, iş türü perakende) ve şubenin stok özelliği. Stoğun para değeri YALNIZ yöneticide hesaplanır ve döner
 * (KP-56 S5; `maliyetGorur`): müdürün sorgusu alış maliyetini okumaz, yanıtında değer ve maliyet anahtarı hiç yoktur.
 * Deneme özeti (kasanın eğitim kipi) gerçeğe karışmaz: ayrı istenir, yanıt hangisi olduğunu söyler.
 */

/** Kapının metinleri (kullanıcıya gider) */
export const STOK_OZETI_YETKI_YOK = "Stok özetini yalnız yönetici ve müdür açabilir";
export const STOK_OZETI_STOK_KAPALI = "Bu mağazada stok kapalı: şube ayarlarında Stok özelliğini açın";

export interface StokOzetiSecenekleri {
  suzgec?: StokSuzgeci;
  arama?: string;
  sayfa?: number;
  /** Kasanın deneme kipindeki özeti (yoksa boş özet döner; gerçek özete hiç bakılmaz) */
  deneme?: boolean;
  /** İç depolar: Tümü (varsayılan), Mağaza (null) ya da depo; yer seçimi yoksa ya da depo şubenin değilse Tümü */
  yer?: "tumu" | YerSecimi;
}

/** Gerçek stoğu değiştiren sayım durumları (deneme kipinde uygulanan hariç) */
const SAYIM_SONU = ["onaylandi", "uygulandi"] as const;

export async function stokOzetiEkrani(kisi: KatalogKisisi, subeId: string, secenek: StokOzetiSecenekleri = {}, db: DB = getDb()): Promise<StokOzetiEkranVerisi> {
  if (!can(kisi.role, "stok.onay")) throw new UserError(STOK_OZETI_YETKI_YOK);
  const sube = await kapi(db, kisi, subeId, false, ["stok.onay"]);
  const [f] = await db.select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features }).from(s.branches).where(eq(s.branches.id, sube.id));
  if (!f || !hasFeature(f, "stok")) throw new UserError(STOK_OZETI_STOK_KAPALI);
  const deger = maliyetGorur(kisi.role);
  const t = s.perakendeUrunler;
  const b = s.magazaStokBelgeleri;
  // Müdürün sorgusu alış maliyetini hiç seçmez (yöneticide seçilir)
  const urunSecimi = {
    id: t.id,
    ad: t.ad,
    sku: t.sku,
    barkod: t.barkod,
    nitelikler: t.nitelikler,
    satisBirimi: t.satisBirimi,
    arsivlendiAt: t.arsivlendiAt,
    ...(deger ? { alisMaliyeti: t.alisMaliyeti } : {}),
  };
  const sayimSonu = and(eq(b.branchId, sube.id), eq(b.tur, "sayim"), inArray(b.durum, [...SAYIM_SONU]), sql`${b.egitim} is distinct from true`);
  const [ozetler, urunler, [son], [acilis]] = await Promise.all([
    stokOzeti(sube.id, db),
    db.select(urunSecimi).from(t).where(eq(t.branchId, sube.id)),
    db
      .select({ id: b.id, bitti: b.bittiAt, onay: b.onaylandiAt, kapsam: b.kapsam })
      .from(b)
      .where(sayimSonu)
      .orderBy(desc(sql`coalesce(${b.bittiAt}, ${b.onaylandiAt}, ${b.acildiAt})`), desc(b.id))
      .limit(1),
    db.select({ id: b.id }).from(b).where(and(sayimSonu, eq(b.acilis, true))).limit(1),
  ]);
  const gosterilen = secenek.deneme ? ozetler.deneme : ozetler.gercek;
  const katalog: StokKatalogSatiri[] = urunler.map((u) => ({
    id: u.id,
    ad: u.ad,
    sku: u.sku,
    barkod: u.barkod,
    nitelikler: Array.isArray(u.nitelikler) ? u.nitelikler : [],
    satisBirimi: u.satisBirimi,
    arsiv: u.arsivlendiAt !== null,
    ...(deger ? { alisMaliyeti: (u as { alisMaliyeti?: number | null }).alisMaliyeti ?? null } : {}),
  }));
  // İç depolar: seçilen yerin bakiyeleri (Tümü toplam, Mağaza toplam − Σ depolar, depo kendi kaydı; ic-depo.ts › ozetYeri)
  const yer = await ozetYeri(db, f, gosterilen ? bakiyeleriOku(gosterilen.bakiyeler) : [], gosterilen ? gosterilen.depoBakiyeleri : undefined, secenek.yer);
  const hesap = stokOzetiHesapla(yer.bakiyeler, katalog, { deger, yerel: ulkeOf(sube.country).yerel });
  const suzulmus = stokOzetiSuz(hesap.satirlar, { suzgec: secenek.suzgec, arama: (secenek.arama ?? "").slice(0, STOK_ARAMA_EN_COK) });
  const sayfa = stokSayfasi(suzulmus, secenek.sayfa ?? 1);
  const sonAn = son ? (son.bitti ?? son.onay) : null;
  const out: StokOzetiEkranVerisi = {
    sube: { id: sube.id, name: sube.name, country: sube.country, currency: sube.currency },
    ozet: gosterilen ? { deneme: gosterilen.egitim, an: gosterilen.an.toISOString(), neden: gosterilen.neden, gun: gosterilen.gun, disarida: gosterilen.disarida } : null,
    gercekVar: ozetler.gercek !== null,
    denemeVar: ozetler.deneme !== null,
    sayaclar: hesap.sayaclar,
    // Özet yokken "özette olmayan" sayılmaz (ekran boş durum çizer); depoda olmayan ürün de sayılmaz
    ozetteOlmayan: gosterilen && typeof yer.yer !== "number" ? hesap.ozetteOlmayan : 0,
    toplam: sayfa.toplam,
    sayfa: sayfa.sayfa,
    sayfaSayisi: sayfa.sayfaSayisi,
    satirlar: sayfa.satirlar,
    sonSayim: son && sonAn ? { id: son.id, an: sonAn.toISOString(), bolum: son.kapsam === "bolum" } : null,
    acilisYapildi: !!acilis,
    yer: yer.yer,
    yerler: yer.yerler,
  };
  if (deger && hesap.deger) out.deger = hesap.deger;
  return out;
}
