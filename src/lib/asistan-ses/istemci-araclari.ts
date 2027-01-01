import { z } from "zod";

import type { AracKapsami } from "@/lib/assistant/arac-kapsami";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { openableHref } from "@/lib/roles";

import { sesMetin } from "./ses-metin";

/*
 * Sesli asistanın istemci araçları (ElevenLabs "client tools"; docs/ASISTAN-SES.md › Ekran, EL1 planı §3.4). Ajan bu
 * araçları kullanıcının tarayıcısında çağırır: tarayıcı güvenilmez sayılır, bu yüzden araçlar yalnız gezinir, görünen
 * bir alana yazar ve bir kartı gösterir. HİÇBİRİ kaydetmez, göndermez, onaylamaz; sunucuya istek atmaz.
 *
 * - `sayfaAc({ yol })`: yalnız panelin içindeki ve o rolün açabildiği yol (src/lib/roles.ts › openableHref). Dış adres,
 *   protokol, "//" ile başlayan, ters bölü, "..", /api ve /panel dışı her yol reddedilir. Gezinti Next yönlendiricisiyle.
 * - `formDoldur({ alan, deger })`: o an görünen sayfadaki bir form alanına adı ya da etiketiyle yazar; Kaydet'e basmaz,
 *   formu göndermez. Parola, PIN, gizli (hidden), dosya, onay kutusu ve salt okunur alanlar ve adı/etiketi parola, PIN,
 *   kart ya da IBAN gibi olan alanlar reddedilir. Yalnız Kaydet (gönder) düğmesiyle kaydedilen bir formun alanına yazar:
 *   formun dışındaki alanlar (ör. değişince kendiliğinden kaydeden seçim kutuları) ve `data-asistan-yazma="hayir"`
 *   işaretli alanlar reddedilir, çünkü yazınca giden değişiklik olayı onları kaydedebilir. Birden çok alan eşleşirse
 *   yazmaz, adayları söyler.
 * - `kartiGoster({ kartId })`: panodaki ya da sayfadaki bilinen bir kartı (onay kartı, araç sonucu kartı;
 *   `data-kart-id`) kaydırıp vurgular.
 *
 * Girdi her araçta zod'la doğrulanır; hata ajana kısa Türkçe metin olarak döner (fırlatılmaz). DOM işleri dışarıdan
 * verilir (`IstemciOrtami`; gerçeği src/components/panel/assistant/sesli-dom.ts): bu dosya saf, testler doğrudan sınar.
 */

export const ISTEMCI_ARAC_ADLARI = ["sayfaAc", "formDoldur", "kartiGoster"] as const;
export type IstemciAracAdi = (typeof ISTEMCI_ARAC_ADLARI)[number];

export const SAYFA_AC_SEMASI = z.object({
  yol: z.string().min(1).max(300).describe("Panelin içindeki yol, ör. /panel/kasa ya da /panel/harcamalar?ay=2026-11"),
});
export const FORM_DOLDUR_SEMASI = z.object({
  alan: z.string().min(1).max(80).describe("Alanın ekrandaki etiketi ya da adı, ör. Tutar"),
  deger: z.string().max(500).describe("Alana yazılacak değer"),
});
export const KARTI_GOSTER_SEMASI = z.object({
  kartId: z.string().min(1).max(80).describe("Kartın kimliği"),
});

/**
 * ElevenLabs tanımının kaynağı (src/server/asistan-ses/istemci-tanimi.ts): ad, açıklama ve şema tek yerde. `kapsam`: sesli kanal
 * şubelerle sınırlı yöneticiye kapalı (arac-kapsami.ts); hizmete gitmez
 */
export const ISTEMCI_ARAC_TANIMLARI: readonly { name: IstemciAracAdi; kapsam: AracKapsami; description: string; inputSchema: z.ZodObject }[] = [
  {
    name: "sayfaAc",
    kapsam: "kapali",
    description:
      "Panelde bir ekranı açar (yalnız panelin içindeki yollar, ör. /panel/kasa). Kişinin rolünün açamadığı ekran ve dış adres reddedilir. Sonuç: 'açıldı' ya da kısa hata.",
    inputSchema: SAYFA_AC_SEMASI,
  },
  {
    name: "formDoldur",
    kapsam: "kapali",
    description:
      "O an ekranda görünen ve Kaydet düğmeli bir formdaki alana (etiketi ya da adıyla) değer yazar. KAYDETMEZ ve göndermez: kaydetmek için kişi Kaydet'e kendisi basar. Parola, PIN ve gizli alanlara, formun dışındaki (kendiliğinden kaydeden) seçimlere yazmaz. Sonuç: 'yazıldı' ya da 'alan bulunamadı'.",
    inputSchema: FORM_DOLDUR_SEMASI,
  },
  {
    name: "kartiGoster",
    kapsam: "kapali",
    description: "Ekrandaki bilinen bir kartı (onay kartı ya da araç sonucu kartı) kimliğiyle bulur, kaydırıp vurgular. Sonuç: 'gösterildi' ya da 'bulunamadı'.",
    inputSchema: KARTI_GOSTER_SEMASI,
  },
];

export const ARAC_METINLERI = {
  acildi: "açıldı",
  yolGecersiz: "bu yol açılamaz: yalnız panelin içindeki ekranlar (ör. /panel/kasa)",
  yolIzinsiz: "bu ekranı açma yetkin yok",
  yazildi: "yazıldı (kaydedilmedi; kaydetmek için kişi Kaydet'e basar)",
  alanYok: "alan bulunamadı",
  alanYasak: "bu alana yazılamaz (parola, PIN, gizli ya da dosya alanı)",
  alanSalt: "bu alan değiştirilemiyor (salt okunur ya da kapalı)",
  alanFormDisi: "bu alan değişince kendiliğinden kaydedilebilir (Kaydet düğmeli bir formun içinde değil); yazılmadı, kişi kendisi seçsin",
  alanBirdenCok: (adlar: string[]) => `birden çok alan eşleşti: ${adlar.join(", ")}; hangisi olduğunu sor`,
  gosterildi: "gösterildi",
  kartYok: "bulunamadı",
  girdi: "girdi geçersiz",
} as const;

// ---------------------------------------------------------------- sayfaAc

/** Yol kararı: geçerliyse gidilecek yol (yol + sorgu + çapa), değilse kısa metin */
export function sayfaAcKarari(rol: Role, yol: string): { ok: true; yol: string } | { ok: false; metin: string } {
  const ham = yol.trim();
  // Yalnız "/panel" ile başlayan göreli yol: protokol, "//", ters bölü, denetim karakteri ve ".." yok
  if (!/^\/panel(?:[/?#]|$)/.test(ham) || /\\|[\u0000-\u001F\u007F]|\/\/|(^|\/)\.\.?(\/|$|[?#])|%2e|%2f|%5c/i.test(ham)) {
    return { ok: false, metin: ARAC_METINLERI.yolGecersiz };
  }
  let u: URL;
  try {
    u = new URL(ham, "https://panel.invalid");
  } catch {
    return { ok: false, metin: ARAC_METINLERI.yolGecersiz };
  }
  if (u.origin !== "https://panel.invalid" || !/^\/panel(?:\/|$)/.test(u.pathname)) return { ok: false, metin: ARAC_METINLERI.yolGecersiz };
  const hedef = `${u.pathname}${u.search}${u.hash}`;
  if (!openableHref(rol, hedef)) return { ok: false, metin: ARAC_METINLERI.yolIzinsiz };
  return { ok: true, yol: hedef };
}

// ---------------------------------------------------------------- formDoldur

/** Ekrandaki bir form alanının özeti (DOM'dan; değer yok) */
export interface FormAlani {
  /** Ortamın alanı bulacağı kimlik */
  kimlik: number;
  /** input türü (text, number, password, hidden…) ya da "textarea" / "select" */
  tur: string;
  /** name ya da id */
  ad: string;
  /** label, aria-label ya da yer tutucu */
  etiket: string;
  /** readonly ya da disabled */
  salt: boolean;
  /**
   * Kaydet (gönder) düğmeli bir formun içinde mi. Değilse (formun dışındaki alan, düğmesiz form ya da
   * `data-asistan-yazma="hayir"`) yazılmaz: değişiklik olayı alanı kendiliğinden kaydedebilir
   */
  formda: boolean;
}

/** Yazılamayan alan türleri */
const YASAK_TURLER = new Set(["password", "hidden", "file", "checkbox", "radio", "submit", "button", "reset", "image", "color", "range"]);
/** Adı ya da etiketi gizli bilgi olan alan (parola, PIN, kart, IBAN, kimlik numarası…) */
const YASAK_AD = /parola|sifre|password|passwd|\bpin\b|pin[_-]?kod|kart\s*no|kart\s*numara|card|cvv|cvc|iban|tckn|tc\s*kimlik|kimlik\s*no|secret|token|otp/;

/** Türkçe harfleri sadeleştirip küçültür (eşleştirme için) */
export function sadeMetin(s: string): string {
  return s
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Alana yazılabilir mi (tür ve ad) */
export function alanYasakMi(a: Pick<FormAlani, "tur" | "ad" | "etiket">): boolean {
  if (YASAK_TURLER.has(a.tur.toLowerCase())) return true;
  return YASAK_AD.test(sadeMetin(`${a.ad} ${a.etiket}`));
}

/**
 * İstenen alanı seçer: önce etiket ya da ad tam eşleşir, yoksa etiket/ad istenenle başlar ya da onu içerir. Birden çok
 * aday varsa seçmez. Yasak alanlar hiç aday sayılmaz ama tek eşleşen yasaksa "yasak" döner (ajan nedenini bilsin)
 */
export function alanSec(
  alanlar: readonly FormAlani[],
  istenen: string,
): { tur: "bulundu"; alan: FormAlani } | { tur: "yok" } | { tur: "yasak" } | { tur: "form-disi" } | { tur: "salt" } | { tur: "birden-cok"; adlar: string[] } {
  const q = sadeMetin(istenen);
  if (!q) return { tur: "yok" };
  const adlari = (a: FormAlani) => [sadeMetin(a.etiket), sadeMetin(a.ad)].filter(Boolean);
  const tam = alanlar.filter((a) => adlari(a).some((x) => x === q));
  const yakin = tam.length ? tam : alanlar.filter((a) => adlari(a).some((x) => x.startsWith(q) || x.includes(q)));
  if (!yakin.length) return { tur: "yok" };
  const izinli = yakin.filter((a) => !alanYasakMi(a));
  if (!izinli.length) return { tur: "yasak" };
  // Kaydet düğmeli formun dışındaki alan kendiliğinden kaydedebilir: hiç aday sayılmaz
  const yazilabilir = izinli.filter((a) => a.formda);
  if (!yazilabilir.length) return { tur: "form-disi" };
  if (yazilabilir.length > 1) return { tur: "birden-cok", adlar: yazilabilir.slice(0, 5).map((a) => a.etiket || a.ad) };
  const secilen = yazilabilir[0];
  if (secilen.salt) return { tur: "salt" };
  return { tur: "bulundu", alan: secilen };
}

// ---------------------------------------------------------------- kartiGoster

export const KART_KIMLIGI = /^[A-Za-z0-9_.:-]{1,80}$/;

// ---------------------------------------------------------------- araçlar

/** Araçların ihtiyacı olan tarayıcı işleri (gerçeği sesli-dom.ts; testte sahte). Kaydetme / gönderme işi YOK */
export interface IstemciOrtami {
  rol: Role;
  /** Next yönlendiricisiyle gider */
  git: (yol: string) => void;
  /** Görünen sayfadaki form alanları (asistanın kendi penceresi hariç; `formda` Kaydet düğmeli formda mı) */
  alanlar: () => FormAlani[];
  /** Alana değeri yazar (React'in kontrollü girdisi için doğru olayla); yazamazsa false */
  yaz: (kimlik: number, deger: string) => boolean;
  /** Kartı bulup kaydırır ve vurgular; yoksa false */
  kartiGoster: (kartId: string) => boolean;
  /** Ekranda kısa not (ör. "Tutar alanına yazıldı; kaydedilmedi") */
  bildir?: (metin: string) => void;
  /** Notun dili (ajana dönen metin hep Türkçe) */
  dil?: Dil;
}

type AracIslevi = (girdi: unknown) => Promise<string>;

/** `clientTools` nesnesi: her araç girdisini zod'la doğrular, hata ajana kısa metin olarak döner */
export function istemciAraclari(o: IstemciOrtami): Record<IstemciAracAdi, AracIslevi> {
  const not = sesMetin(o.dil ?? "tr").not;
  const sarmala =
    <S extends z.ZodType>(sema: S, fn: (g: z.infer<S>) => string): AracIslevi =>
    async (girdi) => {
      const p = sema.safeParse(girdi ?? {});
      if (!p.success) return ARAC_METINLERI.girdi;
      try {
        return fn(p.data);
      } catch {
        return ARAC_METINLERI.alanYok;
      }
    };
  return {
    sayfaAc: sarmala(SAYFA_AC_SEMASI, ({ yol }) => {
      const k = sayfaAcKarari(o.rol, yol);
      if (!k.ok) return k.metin;
      o.git(k.yol);
      o.bildir?.(not.ekranActi(k.yol));
      return ARAC_METINLERI.acildi;
    }),
    formDoldur: sarmala(FORM_DOLDUR_SEMASI, ({ alan, deger }) => {
      const s = alanSec(o.alanlar(), alan);
      if (s.tur === "yok") return ARAC_METINLERI.alanYok;
      if (s.tur === "yasak") return ARAC_METINLERI.alanYasak;
      if (s.tur === "form-disi") return ARAC_METINLERI.alanFormDisi;
      if (s.tur === "salt") return ARAC_METINLERI.alanSalt;
      if (s.tur === "birden-cok") return ARAC_METINLERI.alanBirdenCok(s.adlar);
      if (!o.yaz(s.alan.kimlik, deger)) return ARAC_METINLERI.alanYok;
      o.bildir?.(not.alanaYazdi(s.alan.etiket || s.alan.ad));
      return ARAC_METINLERI.yazildi;
    }),
    kartiGoster: sarmala(KARTI_GOSTER_SEMASI, ({ kartId }) => {
      if (!KART_KIMLIGI.test(kartId)) return ARAC_METINLERI.kartYok;
      return o.kartiGoster(kartId) ? ARAC_METINLERI.gosterildi : ARAC_METINLERI.kartYok;
    }),
  };
}
