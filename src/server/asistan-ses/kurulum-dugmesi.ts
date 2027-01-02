import { createHash } from "node:crypto";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import type { UyariKodu } from "@/lib/uyari/uyari-metin";
import { kapsamliMi, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { LLM_ADAYLARI, type AyarGrubu } from "./ajan-ayarlari";
import { anahtarHazir } from "./belirtec";
import { gizliDegistiMi, gizliOzetiOf, kurulumDurumuOf, type KurulumKaydi } from "./kurulum-kaydi";
import type { KurulumTanimi } from "./kurulum-tanimi";
import { kur, sabitJson, VARSAYILAN_AJAN_ADI, type Degisiklik, type DurmaEki, type DurmaKodu, type KullanilanModeller, type KurulumIstemcisi, type KurulumNotu, type KurulumSonucu, type Uygulanamayan, type YazimDurumu } from "./kurulum";

/*
 * Ayarlar › Asistan'daki "Sesli asistanı kur / güncelle" düğmesinin sunucu tarafı (docs/ASISTAN-SES.md › Kurulum). Saf: ağ,
 * veritabanı ve ortam dışarıdan verilir (gerçekleri kurulum-sunucu.ts). Kurulum mantığı burada YOK: `kur` (kurulum.ts).
 *
 * - Yalnız asıl yönetici: müdür, personel, şubelerle sınırlı ve öteki yöneticiler çağıramaz (her çağrıda denetlenir).
 * - Yalnız canlı panelde (VERCEL_ENV "production") ve ortam tamsa. Panelin adresi yalnız sunucu ayarından.
 * - İki adım: `onizle` yazmadan farkı çıkarır ve parmak izini verir; `uygula` farkı yeniden çıkarır, parmak izi değişmişse
 *   yazmaz ve yeni önizlemeyi döndürür. Yazma bitince ajan geri okunur (kurulum.ts); tutarsa imza saklanır.
 * - Kendiliğinden güncelleme (`kurulumuKendindenGuncelle`): panelin yeni sürümünden sonra aynı akış kişisiz ve önizlemesiz çalışır
 *   (sahibin kararı, 2 Ocak 2027). Aynı kapılar geçerli; güncelse hizmete hiç istek gitmez.
 * - Ekrana giden sonuçta kimlik, gizli değer ve ElevenLabs'in yanıt gövdesi yoktur: yalnız kodlar, model adları ve sayılar.
 */

/**
 * Yazmaların ve okumaların başlayabileceği en geç an (işlemin başından, ms); süren okuma da burada bırakılır. Başlamış son
 * yazmaya (tek istek en çok 10 sn) ve sonucun ekrana dönmesine Ayarlar sayfasının 60 sn sınırına kadar pay kalır
 */
export const KURULUM_YAZMA_SURESI_MS = 40_000;
/** Kilit kendiliğinden bu kadar sonra düşer (kesilen istek) */
export const KURULUM_KILIDI_MS = 90_000;

export type KurulumEngeli = "onizleme" | "apiAnahtari" | "ajanKimligi" | "aracGizlisi" | "kok";

type Env = Record<string, string | undefined>;

/**
 * Asistan araçlarının gideceği panel adresi: yalnız sunucu ayarından (istekten ve Host başlığından asla). Ayar yoksa Vercel'in
 * projenin üretim adresi için verdiği değişken; o da yoksa boş döner ve düğme nedeniyle kapanır: adres uydurulmaz
 */
export function kurulumKoku(env: Env): string {
  const uretim = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return (env.ASISTAN_SES_KOKU?.trim() || env.APP_URL?.trim() || (uretim ? `https://${uretim}` : "")).replace(/\/+$/, "");
}

/** Adres araç tanımında kullanılabilir mi: https ve yolsuz */
export const kokGecerli = (kok: string): boolean => /^https:\/\/[^\s/]+$/.test(kok);

/** Düğme neden kapalı; açıksa null. Değerler hiçbir yere yazılmaz */
export function kurulumEngeli(env: Env, kok: string): KurulumEngeli | null {
  if (env.VERCEL_ENV !== "production") return "onizleme";
  if (!env.ELEVENLABS_API_KEY?.trim()) return "apiAnahtari";
  if (!env.ELEVENLABS_PANEL_AGENT_ID?.trim()) return "ajanKimligi";
  if (!anahtarHazir(env.AGENT_TOOL_SECRET)) return "aracGizlisi";
  if (!kokGecerli(kok)) return "kok";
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
  /** Son kurulumun kaydı; yoksa null */
  kayitOku: () => Promise<KurulumKaydi | null>;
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
  /** Yazılacak ajanın ses hizmetindeki bugünkü adı */
  ajanAdi: string | null;
  /** Dil modeli daha pahalı modele geçiyor */
  ucretArtar: boolean;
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
  /** Duruşun cümlesine giren ad ya da adres */
  ek?: DurmaEki;
  /** Ne kadarı yazıldı; yazılan kısım yeniden basınca yinelenmez */
  yazim: YazimDurumu;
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

/** Bir basışın girdileri: önizleme ve uygulama aynı girdiyle çalışır */
interface Girdi {
  basladi: number;
  tanim: KurulumTanimi;
  sozcukler: string[];
  /** Bu ajanın son kurulum kaydı */
  eski: KurulumKaydi | null;
}

async function girdiOf(d: DugmeDeps, basladi: number): Promise<Girdi> {
  const [sozcukler, kayit] = await Promise.all([d.sozcukler(), d.kayitOku()]);
  return { basladi, tanim: d.tanim(d.kok), sozcukler, eski: kayit?.ajanKimligi === d.env.ELEVENLABS_PANEL_AGENT_ID!.trim() ? kayit : null };
}

async function calistir(d: DugmeDeps, g: Girdi, kuru: boolean): Promise<KurulumSonucu> {
  return kur(d.istemci(), {
    kuru,
    agentId: d.env.ELEVENLABS_PANEL_AGENT_ID!.trim(),
    ad: VARSAYILAN_AJAN_ADI,
    kok: d.kok,
    aracGizlisi: d.env.AGENT_TOOL_SECRET,
    // Ortamdaki değer son kurulumdan sonra değiştiyse araçlar panele bağlanamaz: önizleme söyler, onaylanınca yenilenir
    gizliYenile: gizliDegistiMi(g.eski, gizliOzetiOf(d.env.AGENT_TOOL_SECRET)),
    araclar: g.tanim.araclar,
    istemciAraclari: g.tanim.istemciAraclari,
    sozcukler: g.sozcukler,
    eskiSozcukler: g.eski?.sozcukler,
    kalanMs: () => KURULUM_YAZMA_SURESI_MS - (d.now() - g.basladi),
    // Webhook'u düğme oluşturmaz: gizli değeri yalnız bir kez verilir, sunucuda yazılacak dosya yok
    depoIcinde: () => true,
    dosyaYaz: () => {},
    // Betiğin satırları kimlik ve ElevenLabs'in iletisini taşır: ekrana ve günlüğe gitmez
    cikti: () => {},
  });
}

const parmakIziOf = (r: KurulumSonucu, imza: string) =>
  createHash("sha256")
    .update(sabitJson({ imza, degisiklikler: r.degisiklikler, uygulanamayanlar: r.uygulanamayanlar, yazmalar: r.yazmalar, canli: r.canliOzeti }))
    .digest("hex");

/** Telefon ajanını o sırada başkası değiştirmiş olabilir (kod 3): kurulum ona yazmadı, sonuç geçerlidir */
const oldu = (r: KurulumSonucu) => r.kod === 0 || (r.kod === 3 && !r.durma);

/** Kişinin düzeltemeyeceği duruşlar: hizmetin reti, geri okumanın tutmaması ve kod hatası. Ötekilerde cümle ne yapılacağını söyler */
const KAYDA: ReadonlySet<DurmaKodu> = new Set(["reddedildi", "dogrulanamadi", "beklenmeyen"]);

function durdu(d: DugmeDeps, r: KurulumSonucu): Durdu {
  const neden = r.durma ?? "beklenmeyen";
  return {
    durum: "durdu",
    neden,
    ...(r.durmaEki ? { ek: r.durmaEki } : {}),
    yazim: r.yazim,
    ...(KAYDA.has(neden) ? { uyari: d.hataYaz(`Sesli asistanın kurulumu durdu (${neden}): ${r.ayrinti ?? "ayrıntı yok"}`) } : {}),
  };
}

const kayitOf = (d: DugmeDeps, me: Pick<KurulumKisisi, "name">, g: Girdi, r: KurulumSonucu): KurulumKaydi => ({
  imza: g.tanim.imza(),
  ajanKimligi: d.env.ELEVENLABS_PANEL_AGENT_ID!.trim(),
  zaman: new Date(d.now()).toISOString(),
  kisi: me.name,
  // Zorunlu alanlar (geçersiz kılma izinleri dahil) okunarak doğrulandı
  dilSecimi: true,
  kullanilan: r.kullanilan,
  uygulanamayan: [...new Set(r.uygulanamayanlar.map((x) => x.grup as AyarGrubu))],
  gizliOzeti: gizliOzetiOf(d.env.AGENT_TOOL_SECRET),
  sozcukler: g.sozcukler,
});

/** Kuru çalıştırmanın sonucu; fark yoksa ajan zaten güncel: imza saklanır (ElevenLabs'e yazılmaz) */
async function onizlemeOf(me: Pick<KurulumKisisi, "name">, d: DugmeDeps, g: Girdi, r: KurulumSonucu): Promise<OnizlemeSonucu> {
  if (!oldu(r)) return durdu(d, r);
  if (r.yazmalar.length) {
    return {
      durum: "fark",
      parmakIzi: parmakIziOf(r, g.tanim.imza()),
      ajanAdi: r.ajanAdi,
      ucretArtar: r.degisiklikler.some((x) => x.kod === "llm" && x.yeni === LLM_ADAYLARI[0] && x.eski !== x.yeni),
      degisiklikler: r.degisiklikler,
      uygulanamayanlar: r.uygulanamayanlar,
      notlar: r.notlar,
    };
  }
  await d.kayitYaz(kayitOf(d, me, g, r));
  return { durum: "guncel", kullanilan: r.kullanilan, uygulanamayanlar: r.uygulanamayanlar, notlar: r.notlar };
}

/** Fark önizlemesi: ElevenLabs'e hiçbir şey yazmaz */
export async function kurulumuOnizle(me: KurulumKisisi, d: DugmeDeps): Promise<OnizlemeSonucu> {
  kapi(me, d);
  const g = await girdiOf(d, d.now());
  return onizlemeOf(me, d, g, await calistir(d, g, true));
}

/** Onaylanan önizlemeyi uygular: fark değişmişse yazmaz, yeni önizlemeyi döndürür */
export async function kurulumuUygula(me: KurulumKisisi, parmakIzi: string, d: DugmeDeps): Promise<UygulamaSonucu> {
  kapi(me, d);
  const basladi = d.now();
  const birak = await d.kilitle();
  if (!birak) return { durum: "mesgul" };
  try {
    const g = await girdiOf(d, basladi);
    const onizleme = await onizlemeOf(me, d, g, await calistir(d, g, true));
    if (onizleme.durum === "durdu") return onizleme;
    if (onizleme.durum === "guncel") return { ...onizleme, durum: "tamam" };
    if (onizleme.parmakIzi !== parmakIzi) return { durum: "degisti", onizleme };
    const r = await calistir(d, g, false);
    if (!oldu(r)) return durdu(d, r);
    await d.kayitYaz(kayitOf(d, me, g, r));
    return { durum: "tamam", kullanilan: r.kullanilan, uygulanamayanlar: r.uygulanamayanlar, notlar: r.notlar };
  } finally {
    await birak();
  }
}

export type KendindenSonuc = { durum: "kapali" } | { durum: "guncel" } | { durum: "mesgul" } | { durum: "guncellendi"; kullanilan: KullanilanModeller | null; uygulanamayanlar: Uygulanamayan[] } | Durdu;

/** Kendiliğinden güncellemenin kaydı kişi adı taşımaz: kart yalnız tarihi yazar */
const PANEL = { name: "" };
/** Yarıda kalan güncellemenin imzası (ve yenilenirken kalan anahtarın özeti): hiçbir gerçek değerle aynı değildir */
const YARIDA = "yarida";

/**
 * Panelin kendiliğinden güncellemesi: kodun imzası, araç gizli değeri ya da dinleme sözcükleri (şube ve ürün adları) son
 * kurulumdakinden farklıysa düğmenin akışını baştan sona çalıştırır. Güncelse hizmete istek gitmez. Duran güncelleme
 * "güncel" kaydı yazmaz: sonraki deneme kaldığı yerden sürer
 */
export async function kurulumuKendindenGuncelle(d: DugmeDeps): Promise<KendindenSonuc> {
  if (kurulumEngeli(d.env, d.kok)) return { durum: "kapali" };
  const basladi = d.now();
  const birak = await d.kilitle();
  if (!birak) return { durum: "mesgul" };
  try {
    const g = await girdiOf(d, basladi);
    const guncel = kurulumDurumuOf(g.eski, g.tanim.imza(), d.env.ELEVENLABS_PANEL_AGENT_ID, gizliOzetiOf(d.env.AGENT_TOOL_SECRET)) === "guncel";
    if (guncel && sabitJson(g.eski!.sozcukler) === sabitJson(g.sozcukler)) return { durum: "guncel" };
    const onizleme = await onizlemeOf(PANEL, d, g, await calistir(d, g, true));
    if (onizleme.durum === "durdu") return onizleme;
    if (onizleme.durum === "guncel") return { durum: "guncel" };
    const r = await calistir(d, g, false);
    if (!oldu(r)) {
      // Bir kısmı yazıldı: önceki sürüme dönülürse eski kayıt "güncel" görünmesin, ajan yeniden yazılsın
      if (r.yazim !== "yok" && g.eski) await d.kayitYaz({ ...g.eski, imza: YARIDA, gizliOzeti: gizliDegistiMi(g.eski, gizliOzetiOf(d.env.AGENT_TOOL_SECRET)) ? YARIDA : g.eski.gizliOzeti });
      return durdu(d, r);
    }
    await d.kayitYaz(kayitOf(d, PANEL, g, r));
    return { durum: "guncellendi", kullanilan: r.kullanilan, uygulanamayanlar: r.uygulanamayanlar };
  } finally {
    await birak();
  }
}
