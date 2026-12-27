// Yönetim konsolu › Genel durum (/yonetim; sayfa src/app/yonetim/(konsol)/page.tsx; docs/planlar/yonetim-konsolu.md ›
// 10 Aralık 2026). Saf: girdiler konsolun bugün okuduğu üç kaynağın çıktısıdır (Şubeler ve kasalar: subeEklemeVerisi;
// Yöneticiler: yoneticiHesaplariVerisi; Lisans ve güncelleme: kasaListesi). Burada yeni veri yok, yalnız özet: kaç kasa
// çevrimiçi, açık şube, kanalın son sürümünde kaç kasa, yönetici sayısı, "Dikkat isteyenler" ve şube kartları. Her madde
// düzeltildiği yere tek bağlantı verir. Testler: tests/konsol-durum.test.ts.
//
// Kasa maddeleri yalnız açık şubenin güncel kurulumundan (kapalı şubenin kasası kapalı olabilir; eski kurulum ve başka
// işletmenin kasası Lisans ve güncelleme'deki eşlemeyle aynı kuralla dışarıda). Uzaktan'a ulaşılamazsa kasa sayısı ve
// kasa maddeleri yok: tahmin edilmez, nedeni söylenir. Metinler okuyanın dilinde (konsol-durum-metin.ts); hangi maddenin
// çıktığı, sırası ve rengi dile bakmaz.

import { geride, kasaUcuIletisi, kurulumlariEsle, lisansAktif, type KasaKurulumu, type KasaListesi } from "./asilpos/kasa-guncelleme";
import type { IlkPersonelDurumu } from "./asilpos/kasa-acilis";
import type { KasaDurumu } from "./asilpos/kasa-durumu";
import { VARSAYILAN_DIL, type Dil } from "./dil";
import { konsolDurumMetin } from "./konsol-durum-metin";
import { konsolSihirbazAdlari } from "./konsol-sihirbaz-adlari-metin";
import { kimlikZorunlu } from "./sube-tipi";
import {
  KONSOL_ASILPOS_GECIS_YOLU,
  KONSOL_EPOSTA_YOLU,
  KONSOL_IKI_ADIM_YOLU,
  KONSOL_KASA_GUNCELLE_YOLU,
  KONSOL_KASA_TASI_YOLU,
  KONSOL_LISANS_YOLU,
  KONSOL_PAROLA_KODLARI_YOLU,
  KONSOL_SUBE_KAPAT_YOLU,
  KONSOL_SUBELER_YOLU,
  KONSOL_YENI_SUBE_YOLU,
  KONSOL_YONETICI_EKLE_YOLU,
  KONSOL_YONETICILER_YOLU,
  konsolSubeYolu,
} from "./yonetim-host";

/** Çevrimdışı kasa bu kadar saattir görülmüyorsa "Dikkat isteyenler"e girer (kısa kesinti, gece kapanışı sayılmaz) */
export const KASA_SESSIZ_SAAT = 24;
/** Kalan kurtarma kodu bu kadar ya da azsa uyarılır (Yöneticiler › Hesabınız'daki uyarıyla aynı eşik) */
export const KURTARMA_KODU_AZ = 2;

const SAAT_MS = 3_600_000;

export interface GenelDurumGirdisi {
  now: number;
  /** Oturumdaki asıl yönetici: kendi iki adımlı durumu ayrı madde (bağlantısı Yöneticiler'deki iki adımlı kartı) */
  meId: number;
  subeler: readonly { id: string; name: string; kind: string; posSource: string; active: boolean; country?: string | null; businessType?: string | null }[];
  /** Fiziksel şubelerin kasa durumu (subeEklemeVerisi) */
  kasa: Readonly<Record<string, KasaDurumu>>;
  /** Mağaza ve yurt dışı şubelerinin geçiş günü (subeEklemeVerisi); okunmayan şube burada yok, onun için madde yazılmaz */
  gecisGunleri?: Readonly<Record<string, string | null>>;
  /** Fiziksel şubelerin ilk personel durumu (subeEklemeVerisi) */
  personel: Readonly<Record<string, IlkPersonelDurumu>>;
  /** Yönetici hesapları (yoneticiHesaplariVerisi) */
  yoneticiler: readonly { id: number; name: string; active: boolean; twoFactor: boolean; anaAdmin?: boolean }[];
  /** `parolaKodu`: kalan parola kurtarma kodu (verilmezse madde yok) */
  benim: { ikiAdim: boolean; kalanKod: number; parolaKodu?: number };
  /** E-posta gönderimi açık mı (RESEND_API_KEY; verilmezse madde yok) */
  eposta?: boolean;
  /** AsilPOS Uzaktan'ın kasa listesi (kasaListesi); ulaşılamazsa nedeni */
  uzaktan: { ok: true; kurulumlar: readonly KasaKurulumu[]; enYeni: KasaListesi["enYeni"] } | { ok: false; error: string };
}

export type DikkatTuru =
  | "kasa-sessiz"
  | "kasa-lisans"
  | "kasa-eski-surum"
  | "sube-gecis-yok"
  | "sube-kasa-yok"
  | "sube-personel-yok"
  | "sube-kurulum-bekliyor"
  | "iki-adim-ben"
  | "iki-adim-yonetici"
  | "kurtarma-kodu"
  | "parola-kodu"
  | "eposta-kapali";

export type DikkatTonu = "bad" | "warn" | "info";

export interface DikkatMaddesi {
  tur: DikkatTuru;
  ton: DikkatTonu;
  baslik: string;
  metin: string;
  /** Düzeltildiği yer */
  href: string;
  /** Bağlantının metni (fiil) */
  eylem: string;
  /** Bağlantı Asil yönetim paneline gider (yeni sekmede değil, aynı sekmede; işaret için) */
  dis?: boolean;
}

export type KartTonu = "green" | "blue" | "gray" | "amber" | "red";

/** Kartın durumu; ekrandaki adı katalogda (`kart`), simgesi genel-durum.tsx KART_SIMGESI */
export type KartDurumu = keyof (typeof konsolDurumMetin.tr)["kart"];

export interface SubeKarti {
  id: string;
  ad: string;
  href: string;
  tur: KartDurumu;
  /** Durumun metni: renk tek başına anlam taşımaz */
  durum: string;
  ton: KartTonu;
  posSource: string;
  /** Kasadaki sürüm (Uzaktan'dan); bilinmiyorsa null */
  surum: string | null;
  /** Kasanın son görüldüğü an (ms); bilinmiyorsa null */
  sonGorulme: number | null;
  /** Son kabul edilen gün sonunun günü (YYYY-MM-DD); yoksa null */
  sonGun: string | null;
}

export interface GenelDurum {
  /** Açık şubelerin güncel kasaları: çevrimiçi / toplam; Uzaktan'a ulaşılamazsa null */
  kasalar: { cevrimici: number; toplam: number } | null;
  uzaktanHatasi: string | null;
  /** Açık fiziksel şubelerde kurulu kasa (panelin kendi kaydı; Uzaktan olmadan da bilinir) */
  kuruluKasa: number;
  acikSube: number;
  kapaliSube: number;
  /** Kanalın son sürümü ve o sürümdeki (ya da yenisindeki) kasa sayısı */
  surum: { surum: string; kasa: number; toplam: number } | null;
  /** Etkin yönetici hesapları */
  yoneticiSayisi: number;
  dikkat: DikkatMaddesi[];
  subeKartlari: SubeKarti[];
}

const TON_SIRASI: Record<DikkatTonu, number> = { bad: 0, warn: 1, info: 2 };

const subeCapasi = (id: string) => `${KONSOL_SUBELER_YOLU}#sube-${id}`;

export function genelDurum(g: GenelDurumGirdisi, dil: Dil = VARSAYILAN_DIL): GenelDurum {
  const t = konsolDurumMetin(dil);
  const acik = g.subeler.filter((b) => b.active);
  const fiziksel = g.subeler.filter((b) => b.kind === "fiziksel");
  const acikFiziksel = fiziksel.filter((b) => b.active);
  const acikMi = new Set(acikFiziksel.map((b) => b.id));
  const dikkat: DikkatMaddesi[] = [];

  // Şube başına güncel kurulum (Lisans ve güncelleme ile aynı eşleme); yalnız açık şubeler
  const guncel = new Map<string, KasaKurulumu>();
  if (g.uzaktan.ok) {
    for (const e of kurulumlariEsle(g.uzaktan.kurulumlar, fiziksel)) {
      if (e.subeId && !e.eski && acikMi.has(e.subeId)) guncel.set(e.subeId, e.kurulum);
    }
  }
  const sessiz = (k: KasaKurulumu) => !k.online && (k.lastSeen == null || g.now - k.lastSeen > KASA_SESSIZ_SAAT * SAAT_MS);
  const enYeni = g.uzaktan.ok ? g.uzaktan.enYeni : null;

  for (const b of acikFiziksel) {
    const k = guncel.get(b.id);
    if (!k) continue;
    if (sessiz(k)) {
      dikkat.push({
        tur: "kasa-sessiz",
        ton: "bad",
        baslik: t.madde.kasaSessiz.baslik(b.name, KASA_SESSIZ_SAAT),
        metin: t.madde.kasaSessiz.metin,
        href: konsolSubeYolu(b.id),
        eylem: t.madde.kasaSessiz.eylem,
      });
    }
    if (k.lisans && !lisansAktif(k)) {
      dikkat.push({
        tur: "kasa-lisans",
        ton: "bad",
        baslik: t.madde.kasaLisans.baslik(b.name),
        metin: t.madde.kasaLisans.metin,
        href: KONSOL_LISANS_YOLU,
        eylem: t.madde.kasaLisans.eylem,
      });
    }
    if (geride(k, enYeni)) {
      dikkat.push({
        tur: "kasa-eski-surum",
        ton: "warn",
        baslik: t.madde.kasaEskiSurum.baslik(b.name),
        metin: t.madde.kasaEskiSurum.metin(k.surum ?? null, enYeni?.version),
        href: KONSOL_LISANS_YOLU,
        eylem: t.madde.kasaEskiSurum.eylem,
      });
    }
  }

  // Kasası kurulu mağaza ya da yurt dışı şubesinde geçiş günü girilmemiş: günleri deneme sayılır, müdür boş ekran görür.
  // Kasa kurulum modundaki (eğitim) günü panele göndermez; bugünkü kurulumdan gelen gün bu yüzden gerçek gündür
  for (const b of acikFiziksel) {
    const d = g.kasa[b.id];
    if (b.posSource !== "asilpos" || !kimlikZorunlu(b) || d?.durum !== "kurulu" || g.gecisGunleri?.[b.id] !== null) continue;
    const gercekGun = d.sonGun !== null && (!d.kuruldu || !d.sonGunAt || Date.parse(d.sonGunAt) >= Date.parse(d.kuruldu));
    dikkat.push({
      tur: "sube-gecis-yok",
      ton: gercekGun ? "bad" : "warn",
      baslik: t.madde.gecisYok.baslik(b.name),
      metin: t.madde.gecisYok.metin(gercekGun),
      href: konsolSubeYolu(b.id),
      eylem: t.madde.gecisYok.eylem,
    });
  }

  // Kurulumu bitmemiş şube: açık, fiziksel, kasa programı AsilPOS
  for (const b of acikFiziksel) {
    if (b.posSource !== "asilpos") continue;
    const d = g.kasa[b.id] ?? { durum: "yok" as const };
    if (d.durum === "kurulu") continue;
    if (d.durum === "yok") {
      dikkat.push({
        tur: "sube-kasa-yok",
        ton: "warn",
        baslik: t.madde.kasaYok.baslik(b.name),
        metin: t.madde.kasaYok.metin,
        href: subeCapasi(b.id),
        eylem: t.madde.kasaYok.eylem,
      });
    } else {
      dikkat.push({
        tur: "sube-kurulum-bekliyor",
        ton: "info",
        baslik: t.madde.kurulumBekliyor.baslik(b.name),
        metin: t.madde.kurulumBekliyor.metin,
        href: subeCapasi(b.id),
        eylem: t.madde.kurulumBekliyor.eylem,
      });
    }
    if ((g.personel[b.id] ?? "yok") === "yok") {
      // Kurulum bekliyorken de ilk personel eksikse söylenir: sıralamada sarı, bekleyen kurulumun önünde
      dikkat.push({
        tur: "sube-personel-yok",
        ton: "warn",
        baslik: t.madde.personelYok.baslik(b.name),
        metin: t.madde.personelYok.metin,
        href: subeCapasi(b.id),
        eylem: t.madde.personelYok.eylem,
      });
    }
  }

  if (!g.benim.ikiAdim) {
    dikkat.push({
      tur: "iki-adim-ben",
      ton: "warn",
      baslik: t.madde.ikiAdimBen.baslik,
      metin: t.madde.ikiAdimBen.metin,
      href: KONSOL_IKI_ADIM_YOLU,
      eylem: t.madde.ikiAdimBen.eylem,
    });
  } else if (g.benim.kalanKod <= KURTARMA_KODU_AZ) {
    dikkat.push({
      tur: "kurtarma-kodu",
      ton: "warn",
      baslik: t.madde.kurtarmaKodu.baslik(g.benim.kalanKod),
      metin: t.madde.kurtarmaKodu.metin,
      href: KONSOL_IKI_ADIM_YOLU,
      eylem: t.madde.kurtarmaKodu.eylem,
    });
  }

  // Parola kurtarma kodu yoksa asıl yönetici parolasını unutunca e-postasız yenileyemez
  if (g.benim.parolaKodu === 0) {
    dikkat.push({
      tur: "parola-kodu",
      ton: "warn",
      baslik: t.madde.parolaKodu.baslik,
      metin: t.madde.parolaKodu.metin,
      href: KONSOL_PAROLA_KODLARI_YOLU,
      eylem: t.madde.parolaKodu.eylem,
    });
  }
  if (g.eposta === false) {
    dikkat.push({
      tur: "eposta-kapali",
      ton: "info",
      baslik: t.madde.epostaKapali.baslik,
      metin: t.madde.epostaKapali.metin,
      href: KONSOL_EPOSTA_YOLU,
      eylem: t.madde.epostaKapali.eylem,
    });
  }

  const etkin = g.yoneticiler.filter((y) => y.active);
  const ikiAdimsiz = etkin.filter((y) => y.id !== g.meId && !y.twoFactor).length;
  if (ikiAdimsiz > 0) {
    dikkat.push({
      tur: "iki-adim-yonetici",
      ton: "warn",
      baslik: t.madde.ikiAdimYonetici.baslik(ikiAdimsiz),
      metin: t.madde.ikiAdimYonetici.metin,
      href: KONSOL_YONETICILER_YOLU,
      eylem: t.madde.ikiAdimYonetici.eylem,
    });
  }

  dikkat.sort((a, b) => TON_SIRASI[a.ton] - TON_SIRASI[b.ton]);

  const kartlar: SubeKarti[] = acikFiziksel.map((b) => {
    const k = guncel.get(b.id) ?? null;
    const d = g.kasa[b.id] ?? { durum: "yok" as const };
    const temel = {
      id: b.id,
      ad: b.name,
      href: konsolSubeYolu(b.id),
      posSource: b.posSource,
      surum: k?.surum ?? null,
      sonGorulme: k?.lastSeen ?? null,
      sonGun: d.durum === "kurulu" ? d.sonGun : null,
    };
    const kart = (tur: KartDurumu, ton: KartTonu): SubeKarti => ({ ...temel, tur, durum: t.kart[tur], ton });
    if (k) {
      if (k.lisans && !lisansAktif(k)) return kart("lisans", "red");
      if (k.online) return kart("cevrimici", "green");
      return kart("cevrimdisi", sessiz(k) ? "amber" : "gray");
    }
    if (d.durum === "kurulu") return kart("kurulu", "green");
    if (d.durum === "bekliyor") return kart("bekliyor", "blue");
    return kart(b.posSource === "modpos" ? "eski-kasa" : b.posSource === "yok" ? "kasa-yok" : "kurulmadi", "gray");
  });

  const kurulumlar = [...guncel.values()];
  return {
    kasalar: g.uzaktan.ok ? { cevrimici: kurulumlar.filter((k) => k.online).length, toplam: kurulumlar.length } : null,
    uzaktanHatasi: g.uzaktan.ok ? null : kasaUcuIletisi(g.uzaktan.error)[dil],
    kuruluKasa: acikFiziksel.filter((b) => g.kasa[b.id]?.durum === "kurulu").length,
    acikSube: acik.length,
    kapaliSube: g.subeler.length - acik.length,
    surum: enYeni ? { surum: enYeni.version, kasa: kurulumlar.filter((k) => typeof k.build === "number" && k.build >= enYeni.build).length, toplam: kurulumlar.length } : null,
    yoneticiSayisi: etkin.length,
    dikkat,
    subeKartlari: kartlar,
  };
}

/** Konsolun sihirbazları; adları ve açıklamaları katalogda, `id` ile (konsol-sihirbaz-adlari-metin.ts) */
const SIHIRBAZLAR = [
  { id: "yeni-sube", href: KONSOL_YENI_SUBE_YOLU, simge: "sube" },
  { id: "hizli-ekle", href: `${KONSOL_SUBELER_YOLU}#hizli-ekle`, simge: "hizli" },
  { id: "kasa-tasi", href: KONSOL_KASA_TASI_YOLU, simge: "tasi" },
  { id: "yonetici-ekle", href: KONSOL_YONETICI_EKLE_YOLU, simge: "yonetici" },
  { id: "sube-kapat", href: KONSOL_SUBE_KAPAT_YOLU, simge: "kapat" },
  { id: "kasa-guncelle", href: KONSOL_KASA_GUNCELLE_YOLU, simge: "guncelle" },
  { id: "asilpos-gecis", href: KONSOL_ASILPOS_GECIS_YOLU, simge: "gecis" },
] as const satisfies readonly { id: keyof typeof konsolSihirbazAdlari.tr; href: string; simge: string }[];

export type KonsolSihirbazi = (typeof SIHIRBAZLAR)[number] & { baslik: string; aciklama: string };

/**
 * Genel durum › Sihirbazlar: konsolun adım adım akışları tek listeden, okuyanın dilinde (yeni sihirbaz buraya bir satır,
 * adıyla açıklamasını katalogda iki dile ekler; simge anahtarı sayfadaki eşlemede:
 * src/app/yonetim/(konsol)/genel-durum.tsx SIHIRBAZ_SIMGESI)
 */
export const konsolSihirbazlari = (dil: Dil = VARSAYILAN_DIL): KonsolSihirbazi[] => SIHIRBAZLAR.map((s) => ({ ...s, ...konsolSihirbazAdlari(dil)[s.id] }));

/** Listenin Türkçesi */
export const KONSOL_SIHIRBAZLARI = konsolSihirbazlari("tr");
