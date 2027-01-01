import { createHash } from "node:crypto";

import { hataIletisi, KurulumDurdu, TELEFON_AJANI, TelefonAjaniHatasi, YazmaKapisi, type Json } from "./kurulum";

/*
 * Asistanın telaffuz sözlüğü (docs/ASISTAN-SES.md › Telaffuz sözlüğü). Saf: ağ ve veritabanı dışarıdan verilir (sunucu
 * tarafı src/server/asistan-ses/telaffuz-sunucu.ts, SDK katmanı telaffuz-sdk.ts); testler doğrudan çağırır.
 *
 * - Sözlük panelin verisinden üretilir: şube adları, işletme adı, ürün ve kategori adları. Hiçbir işletme adı koda
 *   gömülmez (hammadde adları da okunur). Adlar sözcüklere bölünür; yalnız aşağıdaki listede Türkçe okunuşu bilinen İngilizce / İtalyanca menü
 *   sözcükleri sözlüğe girer (alias). Bilinmeyen sözcük sözlüğe girmez (Türkçe ad zaten doğru okunur; phoneme yok:
 *   Türkçe için ElevenLabs'te yalnız alias güvenilir, EL1 planı §2).
 * - Çıktı kararlıdır: sözcükler tekilleşir (büyük-küçük harf farkı tek madde), madde ve yazılış sırası verinin sırasından
 *   bağımsızdır. Özet (sha256) .pls içeriğinin özetidir: bilinmeyen bir ad eklenince özet değişmez, yükleme olmaz.
 * - Sabah işi (`telaffuzEsitle`): özet son yüklenenle aynıysa ElevenLabs'e HİÇ çağrı yapılmaz; farklıysa tek sürüm yüklenir
 *   (ilk kez .pls dosyasıyla yeni sözlük, sonra aynı sözlüğe kuralların yeni sürümü), yalnız panelin ajanının
 *   (ELEVENLABS_PANEL_AGENT_ID) `conversation_config.tts.pronunciation_dictionary_locators` alanı güncellenir ve özet
 *   saklanır. Ajan önce okunur (yoksa hiçbir şey yazılmaz); sözlüğün kimliği bağlamadan önce boş özetle saklanır, böylece
 *   yarıda kalan bir yükleme ertesi sabah yeni sözlük açmaz ve ajanda bağ biriktirmez. Telefon ajanına (TELEFON_AJANI) hiçbir koşulda yazılmaz: kurulum betiğinin yazma kapısı (YazmaKapisi).
 */

/** ElevenLabs'teki sözlüğün adı (işletmeye özel değil) */
export const SOZLUK_ADI = "Panel asistanı telaffuz";
/** Yüklenen .pls dosyasının adı */
export const PLS_DOSYA_ADI = "panel-asistani.pls";
/** Sözlük durumunun integration_state anahtarı (son yüklenenin özeti, sözlük ve sürüm kimliği) */
export const TELAFFUZ_DURUM_ANAHTARI = "asistan.telaffuz";

/**
 * Türkçe okunuşu bilinen menü sözcükleri (küçük harf → Türkçe okunuş). Yalnız genel menü sözcükleri: işletme ya da şube adı
 * yok. Okunuşu yazılışıyla aynı olan sözcük listeye girmez (sözlükte boşuna madde olurdu; testle kilitli)
 */
export const BILINEN_OKUNUSLAR: Readonly<Record<string, string>> = Object.freeze({
  affogato: "afogato",
  americano: "amerikano",
  bagel: "beygıl",
  brew: "bru",
  brownie: "brauni",
  caffe: "kafe",
  cappuccino: "kapuçino",
  caramel: "karamel",
  chai: "çay",
  cheesecake: "çizkeyk",
  cinnamon: "sinamın",
  coffee: "kofi",
  cold: "kold",
  cookie: "kuki",
  cortado: "kortado",
  cotta: "kota",
  croissant: "kruvasan",
  doppio: "dopyo",
  espresso: "espreso",
  flat: "flet",
  frappe: "frape",
  frappuccino: "frapuçino",
  gelato: "celato",
  hazelnut: "heyzılnat",
  iced: "ayst",
  latte: "late",
  lemonade: "lemoneyd",
  macchiato: "makiyato",
  matcha: "maça",
  milkshake: "milkşeyk",
  mocha: "moka",
  mojito: "mohito",
  muffin: "mafin",
  pancake: "penkeyk",
  panna: "pana",
  ristretto: "ristreto",
  sebastian: "sebastiyan",
  smoothie: "smuti",
  vanilla: "vanilya",
  waffle: "vofıl",
  white: "vayt",
});

export interface TelaffuzMaddesi {
  /** Küçük harfli sözcük (sıralama ve tekilleşme anahtarı) */
  anahtar: string;
  /** Verideki yazılışlar ve küçük / baş harfi büyük biçimi (sıralı, tekil) */
  yazilislar: string[];
  /** Türkçe okunuş (alias) */
  okunus: string;
}

/** Kod noktası sırası (yerel ayardan bağımsız: her makinede aynı sıra) */
const sirala = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Addaki sözcükler (harf dizileri; kesme işareti, rakam ve boşluk böler) */
export function sozcukler(ad: string): string[] {
  return ad.normalize("NFC").match(/\p{L}+/gu) ?? [];
}

/** Adlardan sözlük maddeleri: yalnız bilinen sözcükler, tekil ve kararlı sırada */
export function telaffuzMaddeleri(adlar: readonly (string | null | undefined)[]): TelaffuzMaddesi[] {
  const bulunan = new Map<string, Set<string>>();
  for (const ad of adlar) {
    if (typeof ad !== "string") continue;
    for (const s of sozcukler(ad)) {
      const anahtar = s.toLowerCase();
      if (!Object.hasOwn(BILINEN_OKUNUSLAR, anahtar)) continue;
      const set = bulunan.get(anahtar) ?? new Set<string>([anahtar, anahtar[0].toUpperCase() + anahtar.slice(1)]);
      set.add(s);
      bulunan.set(anahtar, set);
    }
  }
  return [...bulunan.entries()]
    .sort(([a], [b]) => sirala(a, b))
    .map(([anahtar, set]) => ({ anahtar, yazilislar: [...set].sort(sirala), okunus: BILINEN_OKUNUSLAR[anahtar] }));
}

/** XML metin ve öznitelik kaçışı */
export function xmlKacis(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** W3C PLS 1.0 sözlüğü (yalnız alias; dil tr-TR) */
export function plsUret(maddeler: readonly TelaffuzMaddesi[]): string {
  const satirlar = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<lexicon version="1.0" xmlns="http://www.w3.org/2005/01/pronunciation-lexicon" alphabet="ipa" xml:lang="tr-TR">`,
  ];
  for (const m of maddeler) {
    satirlar.push("  <lexeme>");
    for (const y of m.yazilislar) satirlar.push(`    <grapheme>${xmlKacis(y)}</grapheme>`);
    satirlar.push(`    <alias>${xmlKacis(m.okunus)}</alias>`);
    satirlar.push("  </lexeme>");
  }
  satirlar.push("</lexicon>", "");
  return satirlar.join("\n");
}

/** İçeriğin özeti (sha256, onaltılık) */
export function sozlukOzeti(pls: string): string {
  return createHash("sha256").update(pls, "utf8").digest("hex");
}

export interface AliasKurali {
  type: "alias";
  stringToReplace: string;
  alias: string;
  caseSensitive: boolean;
  wordBoundaries: boolean;
}

/** Aynı maddelerin ElevenLabs kural listesi (sözlüğün yeni sürümü için; .pls'teki her yazılış bir kural) */
export function aliasKurallari(maddeler: readonly TelaffuzMaddesi[]): AliasKurali[] {
  return maddeler.flatMap((m) => m.yazilislar.map((y) => ({ type: "alias" as const, stringToReplace: y, alias: m.okunus, caseSensitive: true, wordBoundaries: true })));
}

/** Saklanan durum (integration_state `asistan.telaffuz`) */
export interface TelaffuzDurumu {
  /** Son bağlanan .pls'in özeti; boşsa ara durum (sözlük yüklendi, ajana bağlama bitmedi) */
  ozet: string;
  sozlukId: string;
  surumId: string;
  ajanKimligi: string;
  adet: number;
  /** ISO zaman */
  yuklendi: string;
}

/** Kayıttaki değerden durum; bozuksa null (ilk yükleme gibi davranılır) */
export function telaffuzDurumuOf(v: unknown): TelaffuzDurumu | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const metin = (x: unknown) => typeof x === "string" && x.length > 0 && x.length <= 200;
  // Özet boş olabilir: ara durum (sözlük yüklendi, bağlama bitmedi)
  const ozetGecerli = typeof r.ozet === "string" && r.ozet.length <= 200;
  if (!ozetGecerli || !metin(r.sozlukId) || !metin(r.surumId) || !metin(r.ajanKimligi) || !metin(r.yuklendi)) return null;
  return { ozet: r.ozet as string, sozlukId: r.sozlukId as string, surumId: r.surumId as string, ajanKimligi: r.ajanKimligi as string, adet: typeof r.adet === "number" ? r.adet : 0, yuklendi: r.yuklendi as string };
}

/** Kimliği verilen ajan panelin ajanı değil (kurulum.ts › panelinAjaniMi): hesaptaki başka bir ajana sözlük bağlanmaz */
export class YabanciAjanHatasi extends Error {
  constructor() {
    super("ELEVENLABS_PANEL_AGENT_ID panelin ajanı değil: sözlük yüklenmedi");
    this.name = "YabanciAjanHatasi";
  }
}

/** Ağ katmanı (gerçeği telaffuz-sdk.ts, sahtesi testlerde). Yazmalar yalnız YazmaKapisi'ndan */
export interface TelaffuzIstemcisi {
  /** .pls dosyasıyla yeni sözlük */
  sozlukOlustur(ad: string, pls: string): Promise<{ sozlukId: string; surumId: string }>;
  /** Sözlüğün kurallarını değiştirir (yeni sürüm); sözlük yoksa null */
  kurallariYaz(sozlukId: string, kurallar: AliasKurali[]): Promise<{ sozlukId: string; surumId: string } | null>;
  /** Ajanın tts ayarındaki sözlük bağları; ajan yoksa null. Ajan panelinki değilse YabanciAjanHatasi (hiçbir şey yazılmaz) */
  ajaninSozlukleri(agentId: string): Promise<{ pronunciationDictionaryId: string; versionId?: string }[] | null>;
  /** Ajanın yalnız `conversationConfig.tts.pronunciationDictionaryLocators` alanını yazar */
  ajanaBagla(agentId: string, govde: Json): Promise<void>;
}

export interface TelaffuzDeps {
  /** Asistan açık mı ve ortam hazır mı (asistanSesAyariOku); kapalıysa adım atlanır */
  acik: () => Promise<boolean>;
  /** ELEVENLABS_PANEL_AGENT_ID */
  agentId: string | undefined;
  /** Panelin adları (şube, işletme, ürün, kategori) */
  adlar: () => Promise<(string | null | undefined)[]>;
  durumOku: () => Promise<TelaffuzDurumu | null>;
  durumYaz: (d: TelaffuzDurumu) => Promise<void>;
  /** İstemci yalnız yükleme gerekince kurulur (özet aynıysa hiç kurulmaz) */
  istemci: () => TelaffuzIstemcisi;
  now: () => Date;
}

export type TelaffuzSonucu =
  | { durum: "kapali" }
  | { durum: "bos" }
  | { durum: "ayni"; adet: number }
  | { durum: "yuklendi"; adet: number; yeniSozluk: boolean }
  | { durum: "hata"; hata: string };

/**
 * Hata özeti: panelin kendi duruşunda nedenini söyleyen cümle; ötekilerde durum kodu, kısa ad ve varsa ElevenLabs'in kısa
 * doğrulama iletisi (yanıt gövdesinin geri kalanı ve anahtar yazılmaz)
 */
function hataOzeti(e: unknown): string {
  if (e instanceof YabanciAjanHatasi || e instanceof KurulumDurdu || e instanceof TelefonAjaniHatasi) return e.message;
  const kod = (e as { statusCode?: unknown })?.statusCode;
  const ozet = [typeof kod === "number" ? `HTTP ${kod}` : null, e instanceof Error ? e.name : "hata"].filter(Boolean).join(" ");
  const ileti = hataIletisi(e);
  return ileti ? `${ozet}: ${ileti}` : ozet;
}

/**
 * Sabah işinin adımı: adlar değiştiyse sözlüğün tek sürümünü yükler ve panelin ajanına bağlar. Kapalıysa ya da ajan
 * kimliği yoksa sessizce atlanır; hata fırlatmaz (sonuç `hata`), günlük işin geri kalanını bozmaz
 */
export async function telaffuzEsitle(d: TelaffuzDeps): Promise<TelaffuzSonucu> {
  const agentId = d.agentId?.trim();
  try {
    if (!agentId || !(await d.acik())) return { durum: "kapali" };
    // Telefon ajanı hiçbir koşulda: kimlik yanlışlıkla ona ayarlanmışsa hiçbir çağrı yapılmaz
    if (agentId === TELEFON_AJANI) return { durum: "hata", hata: "ajan kimliği telefon ajanının kimliği: sözlük yüklenmedi" };
    const maddeler = telaffuzMaddeleri(await d.adlar());
    if (!maddeler.length) return { durum: "bos" };
    const pls = plsUret(maddeler);
    const ozet = sozlukOzeti(pls);
    const onceki = await d.durumOku();
    if (onceki && onceki.ozet === ozet && onceki.ajanKimligi === agentId) return { durum: "ayni", adet: maddeler.length };

    const istemci = d.istemci();
    const kapi = new YazmaKapisi(false);
    // Önce ajan (okuma): yoksa hiçbir şey yazılmaz; yoksa her sabah yeni bir sözlük açılırdı
    const mevcut = await istemci.ajaninSozlukleri(agentId);
    if (!mevcut) return { durum: "hata", hata: "panelin ajanı bulunamadı (ELEVENLABS_PANEL_AGENT_ID)" };
    kapi.izinVer("agents", agentId);

    // Tek sürüm: sözlük varsa kuralların yeni sürümü; yoksa (ya da ElevenLabs'te silinmişse) .pls ile yeni sözlük
    let surum: { sozlukId: string; surumId: string } | null = null;
    let yeniSozluk = false;
    if (onceki?.sozlukId) {
      const kurallar = aliasKurallari(maddeler);
      surum = await kapi.yaz(
        { yontem: "POST", yol: `/v1/pronunciation-dictionaries/${onceki.sozlukId}/set-rules`, ajanKimligi: null, alanlar: ["rules"], govde: kurallar },
        () => istemci.kurallariYaz(onceki.sozlukId, kurallar),
        null,
      );
    }
    if (!surum) {
      surum = await kapi.yaz(
        { yontem: "POST", yol: "/v1/pronunciation-dictionaries/add-from-file", ajanKimligi: null, alanlar: ["name", "file"], govde: { name: SOZLUK_ADI, pls } },
        () => istemci.sozlukOlustur(SOZLUK_ADI, pls),
        { sozlukId: "", surumId: "" },
      );
      yeniSozluk = true;
    }
    // Ara durum: sözlüğün kimliği bağlamadan ÖNCE saklanır (özet boş: sonraki sabah "aynı" sayılmaz). Bağlama düşer ya da
    // adım kesilirse ertesi sabah aynı sözlüğe yeni sürüm yüklenir ve bu sözlüğün bağı yenisiyle değişir: ikinci sözlük ve
    // biriken bağ olmaz
    await d.durumYaz({ ozet: "", sozlukId: surum.sozlukId, surumId: surum.surumId, ajanKimligi: agentId, adet: maddeler.length, yuklendi: d.now().toISOString() });

    // Yalnız panelin ajanı: öteki sözlük bağları korunur, bu sözlüğün eski sürümü yenisiyle değişir
    const eskiKimlikler = new Set([surum.sozlukId, onceki?.sozlukId].filter(Boolean));
    const baglar = [
      ...mevcut.filter((x) => !eskiKimlikler.has(x.pronunciationDictionaryId)).map((x) => ({ pronunciationDictionaryId: x.pronunciationDictionaryId, ...(x.versionId ? { versionId: x.versionId } : {}) })),
      { pronunciationDictionaryId: surum.sozlukId, versionId: surum.surumId },
    ];
    const govde = { conversationConfig: { tts: { pronunciationDictionaryLocators: baglar } } };
    await kapi.yaz(
      { yontem: "PATCH", yol: `/v1/convai/agents/${agentId}`, ajanKimligi: agentId, alanlar: ["conversationConfig.tts.pronunciationDictionaryLocators"], govde },
      () => istemci.ajanaBagla(agentId, govde),
      undefined,
    );
    await d.durumYaz({ ozet, sozlukId: surum.sozlukId, surumId: surum.surumId, ajanKimligi: agentId, adet: maddeler.length, yuklendi: d.now().toISOString() });
    return { durum: "yuklendi", adet: maddeler.length, yeniSozluk };
  } catch (e) {
    return { durum: "hata", hata: hataOzeti(e) };
  }
}
