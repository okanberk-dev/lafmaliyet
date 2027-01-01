import { createHash } from "node:crypto";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import type { UyariKodu } from "@/lib/uyari/uyari-metin";
import { kapsamliMi, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import type { AyarGrubu } from "./ajan-ayarlari";
import { anahtarHazir } from "./belirtec";
import type { KurulumKaydi } from "./kurulum-kaydi";
import type { KurulumTanimi } from "./kurulum-tanimi";
import { kur, sabitJson, VARSAYILAN_AJAN_ADI, type Degisiklik, type DurmaKodu, type KullanilanModeller, type KurulumIstemcisi, type KurulumNotu, type KurulumSonucu, type Uygulanamayan } from "./kurulum";

/*
 * Ayarlar › Asistan'daki "Sesli asistanı kur / güncelle" düğmesinin sunucu tarafı (docs/ASISTAN-SES.md › Kurulum). Saf: ağ,
 * veritabanı ve ortam dışarıdan verilir (gerçekleri kurulum-sunucu.ts). Kurulum mantığı burada YOK: `kur` (kurulum.ts).
 *
 * - Yalnız asıl yönetici: müdür, personel, şubelerle sınırlı ve öteki yöneticiler çağıramaz (her çağrıda denetlenir).
 * - Yalnız canlı panelde (VERCEL_ENV "production") ve ortam tamsa. Panelin adresi yalnız sunucu ayarından.
 * - İki adım: `onizle` yazmadan farkı çıkarır ve parmak izini verir; `uygula` farkı yeniden çıkarır, parmak izi değişmişse
 *   yazmaz ve yeni önizlemeyi döndürür. Yazma bitince ajan geri okunur (kurulum.ts); tutarsa imza saklanır.
 * - Ekrana giden sonuçta kimlik, gizli değer ve ElevenLabs'in yanıt gövdesi yoktur: yalnız kodlar, model adları ve sayılar.
 */

/** Yazmaların başlayabileceği en geç an (işlemin başından, ms): Ayarlar sayfasının 60 sn sınırına pay kalır */
export const KURULUM_YAZMA_SURESI_MS = 40_000;
/** Kilit kendiliğinden bu kadar sonra düşer (kesilen istek) */
export const KURULUM_KILIDI_MS = 90_000;

export type KurulumEngeli = "onizleme" | "apiAnahtari" | "ajanKimligi" | "aracGizlisi" | "kok";

type Env = Record<string, string | undefined>;

/** Düğme neden kapalı; açıksa null. Değerler hiçbir yere yazılmaz */
export function kurulumEngeli(env: Env, kok: string): KurulumEngeli | null {
  if (env.VERCEL_ENV !== "production") return "onizleme";
  if (!env.ELEVENLABS_API_KEY?.trim()) return "apiAnahtari";
  if (!env.ELEVENLABS_PANEL_AGENT_ID?.trim()) return "ajanKimligi";
  if (!anahtarHazir(env.AGENT_TOOL_SECRET)) return "aracGizlisi";
  if (!/^https:\/\/[^\s/]+$/.test(kok)) return "kok";
  return null;
}

export type KurulumKisisi = KapsamKisisi & { name: string; email: string };

/** Kurulumu yalnız asıl yönetici yapar; şubelerle sınırlı yönetici adresi tutsa da yapamaz */
export function kurulumYetkisi(me: KurulumKisisi, env: Env): boolean {
  return isAnaAdmin(me, env) && !kapsamliMi(me);
}

export interface DugmeDeps {
  env: Env;
  /** Panelin adresi: yalnız sunucu ayarından */
  kok: string;
  tanim: (kok: string) => KurulumTanimi;
  istemci: () => KurulumIstemcisi;
  /** Dinleme sözcükleri (şube, işletme ve ürün adları) */
  sozcukler: () => Promise<string[]>;
  kayitYaz: (k: KurulumKaydi) => Promise<void>;
  /** Kilidi alır; başka bir kurulum sürüyorsa null. Dönen işlev bırakır, hata fırlatmaz */
  kilitle: () => Promise<(() => Promise<void>) | null>;
  /** Kişinin düzeltemeyeceği duruşu hata kaydına yazar; penceredeki cümlenin kodunu döndürür (docs/UYARILAR.md) */
  hataYaz: (ayrinti: string) => DurmaUyarisi;
  now: () => number;
}

export interface KurulumOnizlemesi {
  durum: "fark";
  parmakIzi: string;
  degisiklikler: Degisiklik[];
  uygulanamayanlar: Uygulanamayan[];
  notlar: KurulumNotu[];
}
interface Guncel {
  durum: "guncel";
  kullanilan: KullanilanModeller | null;
  uygulanamayanlar: Uygulanamayan[];
  notlar: KurulumNotu[];
}
export interface DurmaUyarisi {
  kod: UyariKodu;
  kayit: string | null;
}
interface Durdu {
  durum: "durdu";
  neden: DurmaKodu;
  /** Bir kısmı yazıldı: yeniden basınca kaldığı yerden sürer */
  yarida: boolean;
  /** Kişinin düzeltemeyeceği duruşta: hata kaydındaki satırın kodu ve numarası */
  uyari?: DurmaUyarisi;
}
export type OnizlemeSonucu = KurulumOnizlemesi | Guncel | Durdu;
export type UygulamaSonucu = { durum: "tamam"; kullanilan: KullanilanModeller | null; uygulanamayanlar: Uygulanamayan[]; notlar: KurulumNotu[] } | { durum: "degisti"; onizleme: OnizlemeSonucu } | { durum: "mesgul" } | Durdu;

/** Yetki ya da ortam uygun değil: eylem bunu kişinin dilinde cümleye çevirir */
export class KurulumKapali extends Error {
  constructor(readonly neden: KurulumEngeli | "yetki") {
    super(`kurulum kapalı: ${neden}`);
    this.name = "KurulumKapali";
  }
}

function kapi(me: KurulumKisisi, d: DugmeDeps): void {
  if (!kurulumYetkisi(me, d.env)) throw new KurulumKapali("yetki");
  const engel = kurulumEngeli(d.env, d.kok);
  if (engel) throw new KurulumKapali(engel);
}

async function calistir(d: DugmeDeps, tanim: KurulumTanimi, sozcukler: string[], kuru: boolean, basladi: number): Promise<KurulumSonucu> {
  return kur(d.istemci(), {
    kuru,
    agentId: d.env.ELEVENLABS_PANEL_AGENT_ID!.trim(),
    ad: VARSAYILAN_AJAN_ADI,
    kok: d.kok,
    aracGizlisi: d.env.AGENT_TOOL_SECRET,
    gizliYenile: false,
    araclar: tanim.araclar,
    istemciAraclari: tanim.istemciAraclari,
    sozcukler,
    sureVar: () => d.now() - basladi < KURULUM_YAZMA_SURESI_MS,
    // Webhook'u düğme oluşturmaz: gizli değeri yalnız bir kez verilir, sunucuda yazılacak dosya yok
    depoIcinde: () => true,
    dosyaYaz: () => {},
    // Betiğin satırları kimlik ve ElevenLabs'in iletisini taşır: ekrana ve günlüğe gitmez
    cikti: () => {},
  });
}

const parmakIziOf = (r: KurulumSonucu, imza: string) =>
  createHash("sha256")
    .update(sabitJson({ imza, degisiklikler: r.degisiklikler, uygulanamayanlar: r.uygulanamayanlar, yazmalar: r.yazmalar }))
    .digest("hex");

/** Telefon ajanını o sırada başkası değiştirmiş olabilir (kod 3): kurulum ona yazmadı, sonuç geçerlidir */
const oldu = (r: KurulumSonucu) => r.kod === 0 || (r.kod === 3 && !r.durma);

/** Kişinin düzeltemeyeceği duruşlar: hizmetin reti, geri okumanın tutmaması ve kod hatası. Ötekilerde cümle ne yapılacağını söyler */
const KAYDA: ReadonlySet<DurmaKodu> = new Set(["reddedildi", "dogrulanamadi", "beklenmeyen"]);

function durdu(d: DugmeDeps, r: KurulumSonucu, yazdi: boolean): Durdu {
  const neden = r.durma ?? "beklenmeyen";
  return {
    durum: "durdu",
    neden,
    yarida: yazdi && r.yazmalar.length > 0,
    ...(KAYDA.has(neden) ? { uyari: d.hataYaz(`Sesli asistanın kurulumu durdu (${neden}): ${r.ayrinti ?? "ayrıntı yok"}`) } : {}),
  };
}

const kayitOf = (d: DugmeDeps, me: KurulumKisisi, imza: string, r: KurulumSonucu): KurulumKaydi => ({
  imza,
  ajanKimligi: d.env.ELEVENLABS_PANEL_AGENT_ID!.trim(),
  zaman: new Date(d.now()).toISOString(),
  kisi: me.name,
  // Zorunlu alanlar (geçersiz kılma izinleri dahil) okunarak doğrulandı
  dilSecimi: true,
  kullanilan: r.kullanilan,
  uygulanamayan: [...new Set(r.uygulanamayanlar.map((x) => x.grup as AyarGrubu))],
});

/** Kuru çalıştırmanın sonucu; fark yoksa ajan zaten güncel: imza saklanır (ElevenLabs'e yazılmaz) */
async function onizlemeOf(me: KurulumKisisi, d: DugmeDeps, imza: string, r: KurulumSonucu): Promise<OnizlemeSonucu> {
  if (!oldu(r)) return durdu(d, r, false);
  if (r.yazmalar.length) return { durum: "fark", parmakIzi: parmakIziOf(r, imza), degisiklikler: r.degisiklikler, uygulanamayanlar: r.uygulanamayanlar, notlar: r.notlar };
  await d.kayitYaz(kayitOf(d, me, imza, r));
  return { durum: "guncel", kullanilan: r.kullanilan, uygulanamayanlar: r.uygulanamayanlar, notlar: r.notlar };
}

/** Fark önizlemesi: ElevenLabs'e hiçbir şey yazmaz */
export async function kurulumuOnizle(me: KurulumKisisi, d: DugmeDeps): Promise<OnizlemeSonucu> {
  kapi(me, d);
  const tanim = d.tanim(d.kok);
  const r = await calistir(d, tanim, await d.sozcukler(), true, d.now());
  return onizlemeOf(me, d, tanim.imza(), r);
}

/** Onaylanan önizlemeyi uygular: fark değişmişse yazmaz, yeni önizlemeyi döndürür */
export async function kurulumuUygula(me: KurulumKisisi, parmakIzi: string, d: DugmeDeps): Promise<UygulamaSonucu> {
  kapi(me, d);
  const basladi = d.now();
  const birak = await d.kilitle();
  if (!birak) return { durum: "mesgul" };
  try {
    const tanim = d.tanim(d.kok);
    const sozcukler = await d.sozcukler();
    const plan = await calistir(d, tanim, sozcukler, true, basladi);
    const onizleme = await onizlemeOf(me, d, tanim.imza(), plan);
    if (onizleme.durum === "durdu") return onizleme;
    if (onizleme.durum === "guncel") return { ...onizleme, durum: "tamam" };
    if (onizleme.parmakIzi !== parmakIzi) return { durum: "degisti", onizleme };
    const r = await calistir(d, tanim, sozcukler, false, basladi);
    if (!oldu(r)) return durdu(d, r, true);
    await d.kayitYaz(kayitOf(d, me, tanim.imza(), r));
    return { durum: "tamam", kullanilan: r.kullanilan, uygulanamayanlar: r.uygulanamayanlar, notlar: r.notlar };
  } finally {
    await birak();
  }
}
