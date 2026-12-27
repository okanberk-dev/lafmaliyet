// Yönetim konsolunun sihirbazları (Genel durum › Sihirbazlar; sayfalar src/app/yonetim/(konsol)/sihirbaz/*, bileşenler
// src/components/konsol-sihirbaz/*): kasayı yeni bilgisayara taşıma, yönetici ekleme, şubeyi kapatma, kasaları
// güncelleme ve şubeyi AsilPOS'a geçirme. Sihirbazlar var olan sunucu eylemlerinin üstünde arayüzdür: her eylem kendi
// denetimini (asıl yönetici, konsol oturumu, parola onayı) yapar. Bu dosya saf: ekranın kuralları (adım sırası, adla
// onay, kapatmanın sonuçları, güncellenebilen kasalar, AsilPOS'a geçişin kontrol listesi, yönetici taslağı). Kurallar
// sunucunun kullandığı saf işlevlerden okunur (branchChangeError, geride, lisansAktif, passwordProblem); ekran sunucuyla
// aynı şeyi önceden söyler, sunucu yine denetler. Cümle kuran işlevler dili son parametre alır, verilmezse Türkçedir
// (sözleri konsol-sihirbazlari-metin.ts; docs/DIL.md). Testler: tests/konsol-sihirbazlari.test.ts,
// tests/dil-konsol-sihirbaz.test.ts.

import "./auth-metin";

import { canliBaslik, type IlkPersonelDurumu } from "./asilpos/kasa-acilis";
import { geride, lisansAktif, sabitlenebilirSurumler, type KanalSurumu, type KasaKurulumu, type KasaListesi } from "./asilpos/kasa-guncelleme";
import type { KasaDurumu } from "./asilpos/kasa-durumu";
import { dayMonthYearTR } from "./asilpos/switch";
import { hasFeature } from "./branch-features";
import { branchChangeError, type BranchKind, type BranchPosSource, type BranchRow } from "./branches";
import { VARSAYILAN_DIL, type Dil } from "./dil";
import { cozHata } from "./dil/hata";
import { sihirbazKuralMetin } from "./konsol-sihirbazlari-metin";
import { menuKaynagiMetni, type MenuKaynagi } from "./menu/pos-menu";
import { passwordProblem } from "./password-rules";

// ---------------------------------------------------------------- Ortak

/**
 * Adım sırası: kapılar adım adım (kapı i, i+1'inci adıma geçmek için gereken). İlk kapanmamış kapıya kadar gidilir,
 * ötesine (adım şeridine dokunarak da) atlanmaz. Dönen: gidilebilecek en ileri adımın sırası
 */
export function izinliAdim(kapilar: readonly boolean[]): number {
  const i = kapilar.indexOf(false);
  return i < 0 ? kapilar.length : i;
}

/**
 * Adla onay: yazılan şubenin adı mı (büyük-küçük harf ve baştaki, sondaki boşluk fark etmez; Türkçe harflerle).
 * "Kasayı serbest bırak"ın sunucudaki kuralıyla aynı (releaseBranchTill). Boş ad hiçbir zaman tutmaz
 */
export function adOnayiTutar(yazilan: string, ad: string): boolean {
  const hedef = ad.trim().toLocaleLowerCase("tr-TR");
  return hedef.length > 0 && yazilan.trim().toLocaleLowerCase("tr-TR") === hedef;
}

// ---------------------------------------------------------------- Kasayı yeni bilgisayara taşı

/** Bu oturumda serbest bırakılan kasa: bırakmadan önceki kaydın anı ve bırakmanın etkisi sunucunun verisinde görüldü mü */
export interface Birakma {
  kuruldu: string | null;
  etkiGoruldu: boolean;
}

/**
 * Taşıma sihirbazında kasanın görünen durumu. Serbest bırakılan kasa, yenilenen sunucu verisi gelene dek (aynı kayıt)
 * boş görünür; veri kasanın boşaldığını gösterince maske kalkar (`etkiGoruldu`) ve bundan sonra kurulu görünen kasa yeni
 * kasadır. Kaydın anı bırakmadan öncekinden farklıysa da yeni kasa (bırakmadan sonra yazılmış kayıt)
 */
export function tasimaKasaDurumu(d: KasaDurumu, b: Birakma | null): { gorunen: KasaDurumu; yeniKasa: boolean; etkiGoruldu: boolean } {
  if (!b) return { gorunen: d, yeniKasa: false, etkiGoruldu: false };
  if (d.durum !== "kurulu") return { gorunen: d, yeniKasa: false, etkiGoruldu: true };
  if (b.etkiGoruldu || (!!d.kuruldu && d.kuruldu !== b.kuruldu)) return { gorunen: d, yeniKasa: true, etkiGoruldu: true };
  return { gorunen: { durum: "yok" }, yeniKasa: false, etkiGoruldu: false };
}

// ---------------------------------------------------------------- Şubeyi kapat

export type SonucTonu = "bad" | "warn" | "neutral";

export interface KapatmaSonucu {
  tur: "canli" | "kasa" | "kurulum" | "site" | "mudur" | "personel" | "karaoke" | "kayit";
  ton: SonucTonu;
  baslik: string;
  metin: string;
}

export interface KapatmaGirdisi {
  sube: BranchRow;
  /** Öteki şubeler (son açık şube kuralı) */
  digerleri: readonly BranchRow[];
  /** Fiziksel şubenin kasa durumu; online kanalda null */
  kasa: KasaDurumu | null;
  /** Son günlerde kasadan gün sonu geldi (canlı şube) */
  canli: boolean;
  /** Panel hesapları (rol, etkin mi, şubesi): müdür ve personelin erişimi */
  hesaplar: readonly { role: string; active: boolean; branchId: string | null }[];
  /** Başka şube bu şubenin ayarını kullanıyorsa sunucunun ret metni (branchSettingsCloseError; sayfa okuyanın diline çevirir); yoksa null */
  ayarBagi: string | null;
}

/**
 * Şubeyi kapatmanın engeli ve sonuçları. Engel sunucunun kurallarıyla aynı (updateBranch: branchChangeError ve ayar bağı).
 * Sonuçlar yalnız eldeki veriden, tahminsiz: canlı kasa, kurulu kasa, bekleyen kurulum, site bağı, şubeye kilitli müdür ve
 * personel hesapları, tek şubelik karaoke ve kayıtların durduğu
 */
export function kapatmaDurumu(g: KapatmaGirdisi, dil: Dil = VARSAYILAN_DIL): { engel: string | null; sonuclar: KapatmaSonucu[] } {
  const { sube } = g;
  const m = sihirbazKuralMetin(dil).kapatma;
  const kural = branchChangeError(sube, { kind: sube.kind, posSource: sube.posSource, active: false }, g.digerleri);
  const engel = !sube.active ? m.zatenKapali : kural ? cozHata(kural, dil) : g.ayarBagi;
  const sonuclar: KapatmaSonucu[] = [];
  if (g.canli) {
    sonuclar.push({
      tur: "canli",
      ton: "bad",
      baslik: canliBaslik(sube.name, dil),
      metin: m.canli,
    });
  }
  if (g.kasa?.durum === "kurulu") {
    sonuclar.push({
      tur: "kasa",
      ton: "warn",
      ...m.kasa,
    });
  } else if (g.kasa?.durum === "bekliyor") {
    sonuclar.push({
      tur: "kurulum",
      ton: "neutral",
      ...m.kurulum,
    });
  }
  if (sube.kind === "fiziksel" && hasFeature(sube, "site")) {
    sonuclar.push({
      tur: "site",
      ton: "warn",
      ...m.site,
    });
  }
  const bu = g.hesaplar.filter((h) => h.active && h.branchId === sube.id);
  const mudur = bu.filter((h) => h.role === "manager").length;
  const personel = bu.filter((h) => h.role === "staff").length;
  if (mudur) {
    sonuclar.push({
      tur: "mudur",
      ton: "warn",
      baslik: m.mudur.baslik(mudur),
      metin: m.mudur.metin,
    });
  }
  if (personel) {
    sonuclar.push({
      tur: "personel",
      ton: "warn",
      baslik: m.personel.baslik(personel),
      metin: m.personel.metin,
    });
  }
  if (hasFeature(sube, "karaoke")) {
    sonuclar.push({
      tur: "karaoke",
      ton: "neutral",
      ...m.karaoke,
    });
  }
  sonuclar.push({
    tur: "kayit",
    ton: "neutral",
    ...m.kayit,
  });
  return { engel, sonuclar };
}

// ---------------------------------------------------------------- Kasaları güncelle

export interface GuncellemeSatiri {
  /** Kurulumun kimliği (eylemin hedefi) */
  id: string;
  /** Şube ve kasa adı */
  etiket: string;
  /** Sihirbazda seçilebilir mi */
  uygun: boolean;
  /** Seçilemiyorsa nedeni (tek cümle) */
  neden: string | null;
  /** Kanalın son sürümünün gerisinde */
  geride: boolean;
  surum: string;
  build: number | null;
  online: boolean;
  gunAcik: boolean | null;
  kurulum: KasaKurulumu;
}

function surumAdi(k: Pick<KasaKurulumu, "surum" | "build">, dil: Dil): string {
  const m = sihirbazKuralMetin(dil).guncelleme;
  return k.surum || (k.build ? m.derleme(k.build) : m.bilinmiyor);
}

/**
 * Kasaların güncellemesi sihirbazının satırları (Lisans ve güncelleme'deki satırla aynı eşleme: panel şubesiyle eşleşen,
 * o şubenin güncel kurulumu). Seçilebilen kasa: şubesi belli, eski kurulum değil, lisansı etkin, sürümü sabitlenmemiş
 * (sabit kasanın sabitlemesi Lisans ve güncelleme'de kaldırılır). Sunucu her eylemde aynı hedefi yeniden denetler
 */
export function guncellemeSatirlari(
  satirlar: readonly { kurulum: KasaKurulumu; sube: string | null; eski: boolean }[],
  enYeni: KasaListesi["enYeni"],
  dil: Dil = VARSAYILAN_DIL,
): GuncellemeSatiri[] {
  const m = sihirbazKuralMetin(dil).guncelleme;
  return satirlar.map(({ kurulum: k, sube, eski }) => {
    const neden =
      sube === null
        ? m.eslesmiyor
        : eski
          ? m.eski
          : !lisansAktif(k)
            ? m.lisans
            : k.sabit
              ? m.sabit(surumAdi(k.sabit, dil))
              : null;
    return {
      id: k.id,
      etiket: [sube, k.ad].filter(Boolean).join(" · ") || k.kod || m.adsiz,
      uygun: neden === null,
      neden,
      geride: geride(k, enYeni),
      surum: surumAdi(k, dil),
      build: k.build ?? null,
      online: k.online,
      gunAcik: k.gunAcik ?? null,
      kurulum: k,
    };
  });
}

/** Seçilen bütün kasalara uyan sabitleme sürümleri: hiçbir kasa kendi sürümünün gerisine inmez (sabitlenebilirSurumler) */
/**
 * Gönderimin sonuçları hangi işleme aitse ona bağlı: şimdi güncelle ya da seçilen sürüme sabitle. İşlem ya da sabitlenen
 * sürüm değişince eski sonuçlar gösterilmez (başka sürüme gönderilmiş kasa "gönderildi" sayılmaz)
 */
export const guncellemeAnahtari = (islem: "guncelle" | "sabitle", build: number | null) => (islem === "sabitle" ? `sabitle:${build ?? ""}` : "guncelle");

export interface GuncellemeSonuclari {
  anahtar: string;
  kasalar: Record<string, { ok: boolean; metin: string }>;
}

export const gecerliSonuclar = (s: GuncellemeSonuclari, anahtar: string): GuncellemeSonuclari["kasalar"] => (s.anahtar === anahtar ? s.kasalar : {});

export function ortakSabitSurumler(kurulumlar: readonly Pick<KasaKurulumu, "build">[], surumler: readonly KanalSurumu[]): KanalSurumu[] {
  if (!kurulumlar.length) return [];
  return kurulumlar.reduce<KanalSurumu[]>((ortak, k) => {
    const izin = new Set(sabitlenebilirSurumler(k, surumler).map((v) => v.build));
    return ortak.filter((v) => izin.has(v.build));
  }, [...surumler]);
}

// ---------------------------------------------------------------- Şubeyi AsilPOS'a geçir

export type GecisMaddesiDurumu = "tamam" | "sirada" | "bekliyor" | "kapali" | "istege-bagli" | "elle" | "bilgi";

export interface GecisMaddesi {
  id: "kasa" | "gunsonu" | "personel" | "program" | "gecisGunu" | "menu" | "modpos";
  baslik: string;
  durum: GecisMaddesiDurumu;
  metin: string;
}

export interface GecisGirdisi {
  sube: { active: boolean; kind: BranchKind; posSource: BranchPosSource };
  /** Şube siteye bağlı (menünün kaynağının metni) */
  site: boolean;
  kasa: KasaDurumu;
  personel: IlkPersonelDurumu;
  /** Kayıtlı geçiş günü (YYYY-MM-DD); yoksa null */
  gecisGunu: string | null;
  /** Geçiş günü formu açılabilir mi (kasa programı AsilPOS ve şubenin kasa anahtarı var; sunucunun ölçütü) */
  gecisFormu: boolean;
  /** Kasa anahtarının sorununun kodu (bağlantı kurulmadı); yoksa null */
  anahtarSorunu: string | null;
  menuKaynagi: MenuKaynagi;
}

/**
 * AsilPOS'a geçişin kontrol listesi, güvenli sırayla (docs/SUBE.md › AsilPOS'a geçiş günü; docs/ASILPOS.md › Şube
 * kurulumu, › Kasa açılışı): 1) AsilPOS kasası kurulur, 2) kasadan deneme gün sonu gelir (kasa panele yazabiliyor),
 * 3) ilk personel (isteğe bağlı), 4) kasa programı AsilPOS olur (geri alınmaz: eski kasa yeniden seçilemez), 5) geçiş günü
 * seçilir (o günden itibaren gün sonu AsilPOS'tan sayılır). Kasa kurulmadan ve deneme günü gelmeden kasa programı
 * değişmez: arada şubenin gün sonu hiçbir kasadan sayılmazdı. Menünün kaynağı Asil yönetim panelinde (elle); eski kasanın
 * günleri (ModPOS dönemi) kasaya kendiliğinden gelir
 */
export function gecisKontrolListesi(g: GecisGirdisi, dil: Dil = VARSAYILAN_DIL): { engel: string | null; maddeler: GecisMaddesi[]; siradaki: GecisMaddesi["id"] | null; tamam: boolean } {
  const m = sihirbazKuralMetin(dil).gecis;
  const engel = g.sube.kind !== "fiziksel" ? m.online : !g.sube.active ? m.kapali : null;
  const kasaTamam = g.kasa.durum === "kurulu";
  // Deneme günü bu kasadan olmalı: kurulum anı biliniyorsa son gün sonu ondan sonra gelmiş olmalı (Tuzla'nın aylar önceki
  // deneme günü yeni kurulan kasanın günü sayılmaz). Kurulum anı bilinmiyorsa (kayıtsız eski kasa) bugünkü ölçüt
  const eskiGun = g.kasa.durum === "kurulu" && g.kasa.sonGun !== null && !!g.kasa.kuruldu && !(Date.parse(g.kasa.sonGunAt ?? "") > Date.parse(g.kasa.kuruldu));
  const gunTamam = g.kasa.durum === "kurulu" && g.kasa.sonGun !== null && !eskiGun;
  const programTamam = g.sube.posSource === "asilpos";
  const gunuTamam = programTamam && g.gecisGunu !== null;
  const maddeler: GecisMaddesi[] = [];

  maddeler.push({
    id: "kasa",
    baslik: m.kasa.baslik,
    durum: kasaTamam ? "tamam" : g.kasa.durum === "bekliyor" ? "bekliyor" : "sirada",
    metin: kasaTamam ? m.kasa.tamam : g.kasa.durum === "bekliyor" ? m.kasa.bekliyor : m.kasa.sirada,
  });
  maddeler.push({
    id: "gunsonu",
    baslik: m.gunsonu.baslik,
    durum: gunTamam ? "tamam" : kasaTamam ? "bekliyor" : "kapali",
    metin: gunTamam
      ? m.gunsonu.tamam(dayMonthYearTR((g.kasa as { sonGun: string }).sonGun, dil))
      : eskiGun
        ? m.gunsonu.eskiGun
        : kasaTamam
          ? m.gunsonu.bekliyor
        : m.gunsonu.kapali,
  });
  maddeler.push({
    id: "personel",
    baslik: m.personel.baslik,
    durum: g.personel === "yok" ? "istege-bagli" : "tamam",
    metin: g.personel === "yok" ? m.personel.yok : g.personel === "teslim" ? m.personel.teslim : m.personel.bekliyor,
  });
  maddeler.push({
    id: "program",
    baslik: m.program.baslik,
    durum: programTamam ? "tamam" : gunTamam ? "sirada" : "kapali",
    metin: programTamam ? m.program.tamam : gunTamam ? m.program.sirada : m.program.kapali,
  });
  maddeler.push({
    id: "gecisGunu",
    baslik: m.gun.baslik,
    durum: gunuTamam ? "tamam" : programTamam && g.gecisFormu ? "sirada" : "kapali",
    metin: gunuTamam
      ? `${m.gun.tamam(dayMonthYearTR(g.gecisGunu!, dil))}${g.anahtarSorunu ? m.gun.tamamSorunlu : ""}`
      : programTamam && g.gecisFormu
        ? `${m.gun.sirada}${g.anahtarSorunu ? m.gun.siradaSorunlu : ""}`
        : programTamam
          ? m.gun.anahtarYok
          : m.gun.kapali,
  });
  maddeler.push({
    id: "menu",
    baslik: m.menu.baslik,
    durum: "elle",
    metin: m.menu.metin(menuKaynagiMetni(g.menuKaynagi, g.site, dil)),
  });
  maddeler.push({
    id: "modpos",
    baslik: m.modpos.baslik,
    durum: "bilgi",
    metin: m.modpos.metin,
  });

  const siradaki = engel ? null : (maddeler.find((x) => x.durum === "sirada" || x.durum === "bekliyor")?.id ?? null);
  return { engel, maddeler, siradaki, tamam: !engel && kasaTamam && programTamam && gunuTamam };
}

// ---------------------------------------------------------------- Yönetici ekle

export interface YoneticiTaslagi {
  /** Yeni hesap ya da var olan müdür / personel hesabına yöneticilik */
  kaynak: "yeni" | "var";
  ad: string;
  eposta: string;
  /** Yeni hesapta giriş: parolayı siz belirleyin ya da davet bağlantısı */
  giris: "parola" | "davet";
  parola: string;
}

export type YoneticiAdimi = "kisi" | "rol" | "giris" | "ozet";
export type YoneticiHatalari = Partial<Record<"ad" | "eposta" | "parola", string>>;

const EPOSTA = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Yönetici ekle sihirbazının adım denetimi (sunucu createUser / saveUser aynısını yeniden denetler). Var olan hesapta ad
 * ve parola sorulmaz; e-posta bir müdür ya da personel hesabına denk gelmeli (adayı çağıran bulur)
 */
export function yoneticiTaslakHatalari(adim: YoneticiAdimi, t: YoneticiTaslagi, o: { adayVar?: boolean; adayPasif?: boolean } = {}, dil: Dil = VARSAYILAN_DIL): YoneticiHatalari {
  const m = sihirbazKuralMetin(dil).yonetici;
  const h: YoneticiHatalari = {};
  const eposta = t.eposta.trim().toLowerCase();
  if (adim === "kisi") {
    if (t.kaynak === "var") {
      if (!EPOSTA.test(eposta)) h.eposta = m.eposta;
      else if (!o.adayVar) h.eposta = m.adayYok;
      // Pasif hesap yöneticiliği alır ama giremez; sihirbaz sessizce etkinleştirmez
      else if (o.adayPasif) h.eposta = m.adayPasif;
      return h;
    }
    if (!t.ad.trim()) h.ad = m.ad;
    if (!EPOSTA.test(eposta)) h.eposta = m.eposta;
  }
  if (adim === "giris" && t.kaynak === "yeni" && t.giris === "parola") {
    const p = passwordProblem(t.parola, eposta);
    if (p) h.parola = cozHata(p, dil);
  }
  return h;
}
