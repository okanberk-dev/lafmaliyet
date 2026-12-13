// Yönetim konsolunun sihirbazları (Genel durum › Sihirbazlar; sayfalar src/app/yonetim/(konsol)/sihirbaz/*, bileşenler
// src/components/konsol-sihirbaz/*): kasayı yeni bilgisayara taşıma, yönetici ekleme, şubeyi kapatma, kasaları
// güncelleme ve şubeyi AsilPOS'a geçirme. Sihirbazlar var olan sunucu eylemlerinin üstünde arayüzdür: her eylem kendi
// denetimini (asıl yönetici, konsol oturumu, parola onayı) yapar. Bu dosya saf: ekranın kuralları (adım sırası, adla
// onay, kapatmanın sonuçları, güncellenebilen kasalar, AsilPOS'a geçişin kontrol listesi, yönetici taslağı). Kurallar
// sunucunun kullandığı saf işlevlerden okunur (branchChangeError, geride, lisansAktif, passwordProblem); ekran sunucuyla
// aynı şeyi önceden söyler, sunucu yine denetler. Testler: tests/konsol-sihirbazlari.test.ts.

import { canliBaslik, type IlkPersonelDurumu } from "./asilpos/kasa-acilis";
import { geride, lisansAktif, sabitlenebilirSurumler, type KanalSurumu, type KasaKurulumu, type KasaListesi } from "./asilpos/kasa-guncelleme";
import type { KasaDurumu } from "./asilpos/kasa-durumu";
import { dayMonthYearTR } from "./asilpos/switch";
import { hasFeature } from "./branch-features";
import { branchChangeError, type BranchKind, type BranchPosSource, type BranchRow } from "./branches";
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
  /** Başka şube bu şubenin ayarını kullanıyorsa sunucunun ret metni (branchSettingsCloseError); yoksa null */
  ayarBagi: string | null;
}

/**
 * Şubeyi kapatmanın engeli ve sonuçları. Engel sunucunun kurallarıyla aynı (updateBranch: branchChangeError ve ayar bağı).
 * Sonuçlar yalnız eldeki veriden, tahminsiz: canlı kasa, kurulu kasa, bekleyen kurulum, site bağı, şubeye kilitli müdür ve
 * personel hesapları, tek şubelik karaoke ve kayıtların durduğu
 */
export function kapatmaDurumu(g: KapatmaGirdisi): { engel: string | null; sonuclar: KapatmaSonucu[] } {
  const { sube } = g;
  const engel = !sube.active
    ? "Bu şube zaten kapalı"
    : (branchChangeError(sube, { kind: sube.kind, posSource: sube.posSource, active: false }, g.digerleri) ?? g.ayarBagi);
  const sonuclar: KapatmaSonucu[] = [];
  if (g.canli) {
    sonuclar.push({
      tur: "canli",
      ton: "bad",
      baslik: canliBaslik(sube.name),
      metin: "Bu şubenin kasası çalışıyor. Gün açıkken kapatmayın; önce kasada günü kapatın.",
    });
  }
  if (g.kasa?.durum === "kurulu") {
    sonuclar.push({
      tur: "kasa",
      ton: "warn",
      baslik: "Kasa kendiliğinden durmaz",
      metin: "Kurulu kasanın anahtarı değişmez. Kasa bilgisayarı kullanılmayacaksa son gün sonunu alıp kapatın ya da Şubeler ve kasalar'da kasayı serbest bırakın.",
    });
  } else if (g.kasa?.durum === "bekliyor") {
    sonuclar.push({
      tur: "kurulum",
      ton: "neutral",
      baslik: "Bekleyen kurulum bağlantısı iptal olur",
      metin: "Gönderilmiş kasa kurulum bağlantısı artık çalışmaz; şube yeniden açılırsa yeni bağlantı gönderilir.",
    });
  }
  if (sube.kind === "fiziksel" && hasFeature(sube, "site")) {
    sonuclar.push({
      tur: "site",
      ton: "warn",
      baslik: "Şube siteye bağlı",
      metin: "Kapalı şubeye panelden siteye yeni ürün ve şube fiyatı gitmez. Sitedeki şube sayfasını ve online siparişi sitenin kendi yönetiminden kapatın.",
    });
  }
  const bu = g.hesaplar.filter((h) => h.active && h.branchId === sube.id);
  const mudur = bu.filter((h) => h.role === "manager").length;
  const personel = bu.filter((h) => h.role === "staff").length;
  if (mudur) {
    sonuclar.push({
      tur: "mudur",
      ton: "warn",
      baslik: `${mudur} müdür hesabı kullanılamaz olur`,
      metin: "Şubesi kapalı müdür giriş yapamaz ve bildirim almaz; şube yeniden açılınca hesabı geri gelir. Başka şubeye almak Asil yönetim paneli › Kullanıcılar'da.",
    });
  }
  if (personel) {
    sonuclar.push({
      tur: "personel",
      ton: "warn",
      baslik: `${personel} personel hesabının şube kilidi kalkar`,
      metin: "Kapalı şubeye bağlı personel bütün şubeleri seçebilir. İstemiyorsanız önce Asil yönetim paneli › Kullanıcılar'da başka şubeye alın ya da pasif yapın.",
    });
  }
  if (hasFeature(sube, "karaoke")) {
    sonuclar.push({
      tur: "karaoke",
      ton: "neutral",
      baslik: "Karaoke bu şubede kapanır",
      metin: "Karaoke tek şubede açık olabilir; kapanınca başka şubede açılabilir. Şube yeniden açılırsa karaoke kendiliğinden açılmaz.",
    });
  }
  sonuclar.push({
    tur: "kayit",
    ton: "neutral",
    baslik: "Kayıtlar silinmez",
    metin: "Şube seçicide ve toplamlarda görünmez, kayıtları olduğu gibi durur. İstediğiniz zaman Şube işlemleri'nden yeniden açılır.",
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

const surumAdi = (k: Pick<KasaKurulumu, "surum" | "build">) => k.surum || (k.build ? `derleme ${k.build}` : "bilinmiyor");

/**
 * Kasaların güncellemesi sihirbazının satırları (Lisans ve güncelleme'deki satırla aynı eşleme: panel şubesiyle eşleşen,
 * o şubenin güncel kurulumu). Seçilebilen kasa: şubesi belli, eski kurulum değil, lisansı etkin, sürümü sabitlenmemiş
 * (sabit kasanın sabitlemesi Lisans ve güncelleme'de kaldırılır). Sunucu her eylemde aynı hedefi yeniden denetler
 */
export function guncellemeSatirlari(satirlar: readonly { kurulum: KasaKurulumu; sube: string | null; eski: boolean }[], enYeni: KasaListesi["enYeni"]): GuncellemeSatiri[] {
  return satirlar.map(({ kurulum: k, sube, eski }) => {
    const neden =
      sube === null
        ? "Şube kodu panelde bir şubeyle eşleşmiyor"
        : eski
          ? "Bu şubede daha yeni bir kurulum var"
          : !lisansAktif(k)
            ? "Lisansı etkin değil"
            : k.sabit
              ? `Sürümü sabit (${surumAdi(k.sabit)}); sabitlemeyi Lisans ve güncelleme'de kaldırın`
              : null;
    return {
      id: k.id,
      etiket: [sube, k.ad].filter(Boolean).join(" · ") || k.kod || "Adsız kasa",
      uygun: neden === null,
      neden,
      geride: geride(k, enYeni),
      surum: surumAdi(k),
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
  /** Kasa anahtarının sorunu (bağlantı kurulmadı); yoksa null */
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
export function gecisKontrolListesi(g: GecisGirdisi): { engel: string | null; maddeler: GecisMaddesi[]; siradaki: GecisMaddesi["id"] | null; tamam: boolean } {
  const engel =
    g.sube.kind !== "fiziksel" ? "Online kanalın kasası olmaz; yalnız fiziksel şube AsilPOS'a geçer" : !g.sube.active ? "Şube kapalı: önce şubeyi yeniden açın" : null;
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
    baslik: "AsilPOS kasası kurulu",
    durum: kasaTamam ? "tamam" : g.kasa.durum === "bekliyor" ? "bekliyor" : "sirada",
    metin: kasaTamam
      ? "Kasa bu şubeye bağlı."
      : g.kasa.durum === "bekliyor"
        ? "Kurulum bağlantısı gönderildi, kasa henüz bağlanmadı. Bağlantı kaybolduysa yenisini gönderin."
        : "Kasa bilgisayarına kurulum bağlantısı gönderin. Kasa deneme modunda açılır; satışları henüz hesaba girmez.",
  });
  maddeler.push({
    id: "gunsonu",
    baslik: "Kasadan deneme gün sonu geldi",
    durum: gunTamam ? "tamam" : kasaTamam ? "bekliyor" : "kapali",
    metin: gunTamam
      ? `Son gün sonu ${dayMonthYearTR((g.kasa as { sonGun: string }).sonGun)}: kasa panele yazabiliyor.`
      : eskiGun
        ? "Yeni kasadan gün sonu bekleniyor: son gelen gün kasa bağlanmadan önceydi. Kasada bir deneme günü açıp kapatın."
        : kasaTamam
          ? "Kasada bir deneme günü açıp kapatın. Gün sonu gelince kasanın panele yazabildiği görülür."
        : "Önce kasa kurulur.",
  });
  maddeler.push({
    id: "personel",
    baslik: "İlk personel",
    durum: g.personel === "yok" ? "istege-bagli" : "tamam",
    metin:
      g.personel === "yok"
        ? "İsteğe bağlı: patron, müdür ve baristanın adı ve PIN'i kasaya ilk açılışta gelir. Boş kalırsa kasa PIN'leri kendisi sorar."
        : g.personel === "teslim"
          ? "Kasa ilk personeli aldı."
          : "İlk personel ayarlı; kasa bağlanınca alır.",
  });
  maddeler.push({
    id: "program",
    baslik: "Kasa programı AsilPOS",
    durum: programTamam ? "tamam" : gunTamam ? "sirada" : "kapali",
    metin: programTamam
      ? "Şubenin gün sonu AsilPOS'tan gelir."
      : gunTamam
        ? "Eski kasa (Gafdigi) yerine AsilPOS seçilir. Geri alınmaz: eski kasa yeniden seçilemez."
        : "Önce kasa kurulur ve kasadan deneme gün sonu gelir.",
  });
  maddeler.push({
    id: "gecisGunu",
    baslik: "AsilPOS'a geçiş günü",
    durum: gunuTamam ? "tamam" : programTamam && g.gecisFormu ? "sirada" : "kapali",
    metin: gunuTamam
      ? `${dayMonthYearTR(g.gecisGunu!)}'den itibaren gün sonu AsilPOS'tan sayılır.${g.anahtarSorunu ? " Kasa bağlantısında sorun var: Şube işlemleri'nde kasa anahtarına bakın." : ""}`
      : programTamam && g.gecisFormu
        ? `Kasada AsilPOS'u kullanmaya başladığınız ilk iş günü. O güne dek gelen günler deneme sayılır.${g.anahtarSorunu ? " Kasa bağlantısı kurulmadı: anahtar girilene dek AsilPOS günleri gelmez." : ""}`
        : programTamam
          ? "Şubenin kasa anahtarı yok: kasa bağlanınca seçilir."
          : "Önce kasa programı AsilPOS olur.",
  });
  maddeler.push({
    id: "menu",
    baslik: "Menünün kaynağı",
    durum: "elle",
    metin: `Kasa ürünleri ve fiyatları bugün buradan alıyor: ${menuKaynagiMetni(g.menuKaynagi, g.site)}. Değiştirmek Asil yönetim paneli › Şubeler › şube › AsilPOS › Menünün kaynağı'nda.`,
  });
  maddeler.push({
    id: "modpos",
    baslik: "Eski kasanın günleri",
    durum: "bilgi",
    metin: "Geçiş gününden önceki eski kasa günleri kasanın raporlarına kendiliğinden gelir. Geçiş gününden sonra eski kasanın gün sonu sayılmaz.",
  });

  const siradaki = engel ? null : (maddeler.find((m) => m.durum === "sirada" || m.durum === "bekliyor")?.id ?? null);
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
export function yoneticiTaslakHatalari(adim: YoneticiAdimi, t: YoneticiTaslagi, o: { adayVar?: boolean; adayPasif?: boolean } = {}): YoneticiHatalari {
  const h: YoneticiHatalari = {};
  const eposta = t.eposta.trim().toLowerCase();
  if (adim === "kisi") {
    if (t.kaynak === "var") {
      if (!EPOSTA.test(eposta)) h.eposta = "Geçerli bir e-posta girin";
      else if (!o.adayVar) h.eposta = "Bu e-postayla müdür ya da personel hesabı yok";
      // Pasif hesap yöneticiliği alır ama giremez; sihirbaz sessizce etkinleştirmez
      else if (o.adayPasif) h.eposta = "Bu hesap pasif; önce Kullanıcılar'da etkinleştirin";
      return h;
    }
    if (!t.ad.trim()) h.ad = "Adı yazın";
    if (!EPOSTA.test(eposta)) h.eposta = "Geçerli bir e-posta girin";
  }
  if (adim === "giris" && t.kaynak === "yeni" && t.giris === "parola") {
    const p = passwordProblem(t.parola, eposta);
    if (p) h.parola = p;
  }
  return h;
}
