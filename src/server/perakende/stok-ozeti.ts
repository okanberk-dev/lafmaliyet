import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import type { BolumSuzgeci } from "@/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { magazaHata } from "@/lib/perakende/hata-metin";
import type { YerSecimi } from "@/lib/perakende/ic-depo";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { magazaEsanlamlari } from "@/lib/perakende/magaza-arama";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import {
  bakiyeleriOku,
  STOK_ARAMA_EN_COK,
  STOK_DOSYA_EN_COK,
  stokOzetiHesapla,
  stokSayfasi,
  type StokKatalogSatiri,
  type StokOzetiEkranVerisi,
  type StokSuzgeci,
} from "@/lib/perakende/stok-ozeti";
import { stokOzetiSuz } from "@/lib/perakende/stok-ozeti-suz";
import { kitapBaytlari } from "@/lib/perakende/ice-aktarma-kitap";
import { stokDosyasinaSigar, stokOzetiDosyaAdi, stokOzetiKitabi } from "@/lib/perakende/stok-ozeti-kitap";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { can } from "@/lib/roles";
import { ulkeOf } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import { magazaDili } from "@/server/dil";
import { UserError } from "@/server/user-error";

import { azVarsayilaniOku } from "./az-kalan";
import { sayimBolumAdetleri, toplamaDegil } from "./bolum-sayimi";
import { ozetYeri } from "./ic-depo";
import { kapi, maliyetGorur, type KatalogKisisi } from "./katalog";
import { eksiVeBekleyenler } from "./magaza-eksi";
import { denemedeUygulananKalir } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/**
 * Mağazanın Stok özeti ekranının okuması (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı). Kasanın son stok özeti
 * (stokOzeti: gerçek ya da, istenirse, deneme), şubenin kataloğu, son onaylı ya da uygulanmış sayım ve açılış sayımı yapıldı
 * mı. Süzgeç, arama ve sayfa sunucuda (saf hesap src/lib/perakende/stok-ozeti.ts): yanıtta yalnız sayfanın satırları.
 *
 * Kapı: `stok.onay` (yönetici, müdür; personel açmaz: kör sayım), sonra kataloğun kapısı (şubesiz kişi şube okunmadan, "Tümü",
 * kişinin şubesi, iş türü perakende) ve şubenin stok özelliği. Stoğun para değeri YALNIZ yöneticide hesaplanır ve döner
 * (KP-56 S5; `maliyetGorur`): müdürün sorgusu alış maliyetini okumaz, yanıtında değer ve maliyet anahtarı hiç yoktur.
 * Az kalan ürüne geçen eşikle: ürünün kendi eşiği ya da mağazanın varsayılanı (./az-kalan.ts); ikisi de maliyet ya da fiyat söylemez.
 * Deneme özeti (kasanın eğitim kipi) gerçeğe karışmaz: ayrı istenir, yanıt hangisi olduğunu söyler.
 *
 * Listeyi indirme (stokOzetiDosyasi): aynı kapı, aynı okuma, aynı hesap ve süzgeç (`stokOzetiOku`); yalnız sayfaya bölünmez.
 * En çok `STOK_DOSYA_EN_COK` satır: aşan liste kesilmez, "süzgeçle daraltın" diye reddedilir. Değer ve alış maliyeti
 * sütunları yalnız yöneticinin dosyasında: müdürün sorgusu maliyeti yine okumaz.
 */

/** Kapının metinleri (kullanıcıya gider) */
export const STOK_OZETI_YETKI_YOK = magazaHata.tr.ozet.yetkiYok;
export const STOK_OZETI_STOK_KAPALI = magazaHata.tr.ortak.stokKapali;
/** İndirmenin retleri (eylem bunları ekranın diline çevirir: src/server/actions/magaza-stok-ozeti.ts) */
export const STOK_DOSYA_COK_BUYUK = magazaHata.tr.ozet.dosyaCok(STOK_DOSYA_EN_COK);
export const STOK_DOSYA_OZET_YOK = magazaHata.tr.ozet.dosyaYok;

export interface StokOzetiSecenekleri {
  suzgec?: StokSuzgeci;
  arama?: string;
  sayfa?: number;
  /** Kasanın deneme kipindeki özeti (yoksa boş özet döner; gerçek özete hiç bakılmaz) */
  deneme?: boolean;
  /** İç depolar: Tümü (varsayılan), Mağaza (null) ya da depo; yer seçimi yoksa ya da depo şubenin değilse Tümü */
  yer?: "tumu" | YerSecimi;
  /** Seçilen deponun bölümü (null: Bölümsüz); depo seçili değilse ya da bölüm onun değilse hepsi */
  bolum?: BolumSuzgeci;
}

/** Gerçek stoğu değiştiren sayım durumları (deneme kipinde uygulanan hariç) */
const SAYIM_SONU = ["onaylandi", "uygulandi"] as const;

/**
 * Ekranın ve indirilen listenin ortak okuması: kapı, kasanın özeti, şubenin kataloğu (alış maliyeti yalnız yöneticide
 * seçilir), hesap ve süzgeç. Sayfa yok; son sayım ve açılış yalnız ekranda (`sayimlar`)
 */
async function stokOzetiOku(kisi: KatalogKisisi, subeId: string, secenek: Omit<StokOzetiSecenekleri, "sayfa">, db: DB, sayimlar: boolean) {
  if (!can(kisi.role, "stok.onay")) throw new UserError(STOK_OZETI_YETKI_YOK);
  const sube = await kapi(db, kisi, subeId, false, ["stok.onay"]);
  const [f] = await db.select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, sube.id));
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
    azEsigi: t.azEsigi,
    arsivlendiAt: t.arsivlendiAt,
    ...(deger ? { alisMaliyeti: t.alisMaliyeti } : {}),
  };
  const sayimSonu = and(eq(b.branchId, sube.id), eq(b.tur, "sayim"), inArray(b.durum, [...SAYIM_SONU]), sql`${b.egitim} is distinct from true`);
  const [ozetler, urunler, azVarsayilani, [son], [acilis]] = await Promise.all([
    stokOzeti(sube.id, db),
    db.select(urunSecimi).from(t).where(eq(t.branchId, sube.id)),
    azVarsayilaniOku(db, sube.id),
    sayimlar
      ? db
          .select({ id: b.id, bitti: b.bittiAt, onay: b.onaylandiAt, kapsam: b.kapsam, sayimBolumleri: b.sayimBolumleri })
          .from(b)
          // Önceki sayımların toplaması o gün sayılmış değildir
          .where(and(sayimSonu, toplamaDegil))
          .orderBy(desc(sql`coalesce(${b.bittiAt}, ${b.onaylandiAt}, ${b.acildiAt})`), desc(b.id))
          .limit(1)
      : [],
    sayimlar ? db.select({ id: b.id }).from(b).where(and(sayimSonu, eq(b.acilis, true))).limit(1) : [],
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
    azEsigi: u.azEsigi,
    ...(deger ? { alisMaliyeti: (u as { alisMaliyeti?: number | null }).alisMaliyeti ?? null } : {}),
  }));
  // İç depolar: seçilen yerin bakiyeleri (Tümü toplam, Mağaza toplam − Σ depolar, depo kendi kaydı; ic-depo.ts › ozetYeri)
  const yer = await ozetYeri(db, f, gosterilen ? bakiyeleriOku(gosterilen.bakiyeler) : [], gosterilen ? gosterilen.depoBakiyeleri : undefined, secenek.yer, {
    bolum: secenek.bolum,
    deneme: gosterilen?.egitim,
    dil: f.locale,
  });
  const hesap = stokOzetiHesapla(yer.bakiyeler, katalog, { deger, yerel: ulkeOf(sube.country).yerel, azEsigi: azVarsayilani.esik });
  const suzulmus = stokOzetiSuz(hesap.satirlar, { suzgec: secenek.suzgec, arama: (secenek.arama ?? "").slice(0, STOK_ARAMA_EN_COK), esanlamli: magazaEsanlamlari(f) });
  // Denemede uygulanmış açılış sayımı deneme bitince kalacaksa yapılmıştır (Sayım aç ekranının kuralı)
  const acilisYapildi = !!acilis || (sayimlar && (await denemedeUygulananKalir(db, sube.id, and(eq(b.tur, "sayim"), eq(b.acilis, true)))));
  return { sube, dil: await magazaDili(f), deger, ozetler, gosterilen, katalog, azVarsayilani, yer, hesap, suzulmus, son, acilisYapildi };
}

export async function stokOzetiEkrani(kisi: KatalogKisisi, subeId: string, secenek: StokOzetiSecenekleri = {}, db: DB = getDb()): Promise<StokOzetiEkranVerisi> {
  const { sube, deger, ozetler, gosterilen, azVarsayilani, yer, hesap, suzulmus, son, acilisYapildi } = await stokOzetiOku(kisi, subeId, secenek, db, true);
  const sayfa = stokSayfasi(suzulmus, secenek.sayfa ?? 1);
  const sonAn = son ? (son.bitti ?? son.onay) : null;
  const sonBolumler = son ? (await sayimBolumAdetleri(db, [son])).get(son.id)?.map(({ ad, adet }) => ({ ad, adet })) : undefined;
  const out: StokOzetiEkranVerisi = {
    sube: { id: sube.id, name: sube.name, country: sube.country, currency: sube.currency },
    ozet: gosterilen ? { deneme: gosterilen.egitim, an: gosterilen.an.toISOString(), neden: gosterilen.neden, gun: gosterilen.gun, disarida: gosterilen.disarida } : null,
    gercekVar: ozetler.gercek !== null,
    denemeVar: ozetler.deneme !== null,
    sayaclar: hesap.sayaclar,
    azVarsayilani,
    // Özet yokken "özette olmayan" sayılmaz (ekran boş durum çizer); depoda olmayan ürün de sayılmaz
    ozetteOlmayan: gosterilen && typeof yer.yer !== "number" && (yer.bolum?.secili ?? "tumu") === "tumu" ? hesap.ozetteOlmayan : 0,
    toplam: sayfa.toplam,
    sayfa: sayfa.sayfa,
    sayfaSayisi: sayfa.sayfaSayisi,
    satirlar: yer.bolum
      ? sayfa.satirlar.map((x) => {
          const bolumler = yer.bolum!.paylar(x.id, x.miktar);
          const magaza = yer.bolum!.magaza?.(x.id, x.miktar);
          return bolumler.length ? { ...x, bolumler } : magaza ? { ...x, magaza } : x;
        })
      : sayfa.satirlar,
    sonSayim: son && sonAn ? { id: son.id, an: sonAn.toISOString(), bolum: son.kapsam === "bolum" && !son.sayimBolumleri, ...(sonBolumler ? { bolumler: sonBolumler } : {}) } : null,
    acilisYapildi,
    yer: yer.yer,
    yerler: yer.yerler,
  };
  // Yer seçimi yoksa liste toplamı gösterir: sayı da
  const eksi = gosterilen && (await eksiVeBekleyenler(sube.id, gosterilen, yer.yerler.length > 0, db));
  if (eksi) out.eksi = eksi;
  if (yer.bolum) out.bolum = { secili: yer.bolum.secili, bolumler: yer.bolum.bolumler, ...(yer.bolum.magaza ? { magaza: true as const } : {}), ...(yer.bolum.deneme ? { deneme: true as const } : {}) };
  if (deger && hesap.deger) out.deger = hesap.deger;
  return out;
}

/** Dosyanın ilk satırındaki yer, bölüm seçiliyse bölümüyle ("Arka depo, Raf A1"); yer seçimi olmayan mağazada yalnız bölüm */
function yerVeBolum(yer: Awaited<ReturnType<typeof stokOzetiOku>>["yer"], dil: string): string | null {
  const ad = yer.yer === "tumu" ? null : yer.yer === null ? icDepoMetinleri(dil).yer.magaza : (yer.yerler.find((y) => y.id === yer.yer)?.ad ?? null);
  const secili = yer.bolum ? yer.bolum.secili : "tumu";
  if (secili === "tumu") return ad;
  const bolum = secili !== null ? (yer.bolum!.bolumler.find((b) => b.id === secili)?.ad ?? "") : yer.bolum!.magaza ? magazaBolumleriMetinleri(dil).sayilmayan : depoBolumuMetinleri(dil).bolumsuz;
  return ad === null ? bolum : `${ad}, ${bolum}`;
}

/**
 * Listeyi indir (.xlsx): ekranın süzgeci, araması ve seçili yeriyle (İç depolar) bütün satırlar, sayfasız. Kapı ve okuma
 * ekranla aynı (`stokOzetiOku`); yer seçiliyse adı dosyanın ilk satırında yazar. Özet yoksa ve liste `STOK_DOSYA_EN_COK` satırdan uzunsa reddedilir (kesilmez). Değer ve alış maliyeti
 * sütunları yalnız yöneticide (`maliyetGorur`); müdürün sorgusu alış maliyetini okumaz, dosyasında bu sütunlar hiç yoktur.
 * Dosya adı şube ve bugünün tarihi (şubenin saat diliminde); deneme özetinde adda ve ilk satırda "deneme"
 */
export async function stokOzetiDosyasi(
  kisi: KatalogKisisi,
  subeId: string,
  secenek: Omit<StokOzetiSecenekleri, "sayfa"> = {},
  db: DB = getDb(),
  simdi: Date = new Date(),
): Promise<{ ad: string; bayt: Uint8Array }> {
  const { sube, dil, deger, gosterilen, katalog, yer, suzulmus } = await stokOzetiOku(kisi, subeId, secenek, db, false);
  if (!gosterilen) throw new UserError(STOK_DOSYA_OZET_YOK);
  if (!stokDosyasinaSigar(suzulmus.length)) throw new UserError(STOK_DOSYA_COK_BUYUK);
  const saatDilimi = saatDilimiOf(sube.country);
  const deneme = gosterilen.egitim;
  const wb = stokOzetiKitabi(suzulmus, {
    dil,
    subeAdi: sube.name,
    currency: sube.currency,
    kesir: ulkeOf(sube.country).kesir,
    saatDilimi,
    ozet: { an: gosterilen.an.toISOString(), deneme },
    suzgec: secenek.suzgec ?? "tumu",
    arama: (secenek.arama ?? "").slice(0, STOK_ARAMA_EN_COK),
    yer: yerVeBolum(yer, dil),
    // Yalnız yöneticide: müdürün kataloğunda alış maliyeti hiç okunmadı
    maliyetler: deger ? new Map(katalog.map((u) => [u.id, u.alisMaliyeti ?? null] as const)) : null,
  });
  return { ad: stokOzetiDosyaAdi(sube.name, dil, saatDilimi, deneme, simdi), bayt: await kitapBaytlari(wb) };
}
