import type { Json } from "./kurulum";

/*
 * Panelin ElevenLabs ajanının ayarları: tek yerde (docs/ASISTAN-SES.md › Ajanın ayarları). Kurulum (kurulum.ts › kur; betik
 * ve Ayarlar › Asistan'daki düğme) buradan okur. Saf: ağ yok.
 *
 * Ayarlar iki türlüdür:
 * - Zorunlu olanlar kurulum.ts'te (istem, araçlar, kimlik doğrulama, ses kaydı kapalı, geçersiz kılma izinleri):
 *   ElevenLabs kabul etmezse kurulum durur.
 * - Gruplar (burada): hesapta olmayan model ya da planın izin vermediği ayar kurulumu düşürmez. Grup kabul edilmezse ajanda
 *   çalışan değer kalır (ajan yeni oluşturuluyorsa sıradaki aday denenir) ve sonuç bunu söyler.
 */

/** Kurulumun ajana bıraktığı etiket: ajan sonradan yeniden adlandırılsa da panelin ajanı olduğu anlaşılır */
export const AJAN_ETIKETI = "panel-asistani";

/** Dil modeli: ilki istenen; sonrakiler yalnız ajan yeni oluşturulurken, öncekisi hesapta yoksa ya da reddedilirse */
export const LLM_ADAYLARI = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-4-5"] as const;
/** Düşünme düzeyi: "low"da yanıta anlamsız metin karıştı, "medium"da karışmadı (1 Ocak 2027 denemesi) */
export const AKIL_YURUTME = "medium";
/**
 * Asıl model yanıt vermezse konuşmayı sürdüren modeller, sırayla. İkincisi bilerek başka sağlayıcıda: birincinin sağlayıcısı
 * kesilirse asıl model de susmuştur
 */
export const YEDEK_LLMLER = ["claude-sonnet-5-5", "gpt-6.2-sol"] as const;
/** Yedeğe geçmeden önce asıl modele tanınan süre (sn; ElevenLabs'in üst sınırı). Kısa kalırsa düşünen model yarıda kesilir */
export const YEDEK_BEKLEME_SN = 15;
/**
 * Konuşma sesi modeli: ilki istenen; sonrakiler yalnız ajan yeni oluşturulurken. En üst model (sahibin kararı, 2 Ocak 2027):
 * ilk sesi v4 Turbo'dan yarım saniye kadar geç gelir
 */
export const TTS_ADAYLARI = ["eleven_v4", "eleven_v4_turbo", "eleven_v3_conversational", "eleven_flash_v2_5"] as const;
/** Dinleme (konuşmayı yazıya çevirme) modeli */
export const DINLEME_MODELI = "scribe_v3_live";
/**
 * Söz sırası: kişi sözünü bitirene kadar beklenir ("patient"). Tahminle erken başlayan yanıt (`speculativeTurn`) kapalı:
 * yarım söze göre araç çağrılmasın
 */
export const SOZ_SIRASI = { turnModel: "turn_v3", turnEagerness: "patient", speculativeTurn: false, turnTimeout: 7 } as const;
/** ElevenLabs'in görüşme geçmişini saklama süresi (gün): panelin kendi dökümüyle aynı (kayit.ts › SAKLAMA_GUN) */
export const ELEVENLABS_SAKLAMA_GUN = 90;
/**
 * Tarayıcıya giden olaylar. `client_tool_call` olmadan ekran araçları (sayfaAc, formDoldur, kartiGoster) hiç çalışmaz; liste
 * yazılınca bütünüyle değiştiği için ajandaki öteki olaylar korunup bunlar eklenir
 */
export const ISTEMCI_OLAYLARI = ["audio", "interruption", "agent_response", "user_transcript", "agent_response_correction", "agent_tool_response", "client_tool_call"] as const;

/** Dinleme sözcükleri (şube, işletme ve ürün adları): en çok bu kadar, her biri en çok bu uzunlukta */
export const SOZCUK_EN_COK = 50;
export const SOZCUK_EN_UZUN = 20;

/** Adlardan dinleme sözcükleri: sırası korunur, tekilleşir, uzun ad atlanır (kişi ve tedarikçi adı çağıranda hiç verilmez) */
export function dinlemeSozcukleri(adlar: readonly (string | null | undefined)[]): string[] {
  const gorulen = new Set<string>();
  const out: string[] = [];
  for (const ham of adlar) {
    const ad = (ham ?? "").replace(/\s+/g, " ").trim();
    const anahtar = ad.toLocaleLowerCase("tr");
    if (ad.length < 2 || ad.length > SOZCUK_EN_UZUN || gorulen.has(anahtar)) continue;
    gorulen.add(anahtar);
    out.push(ad);
    if (out.length === SOZCUK_EN_COK) break;
  }
  return out;
}

/** ElevenLabs'in reddedebileceği ayar grupları */
export const AYAR_GRUPLARI = ["gercekZamanli", "llm", "yedek", "tts", "dinleme", "sozcukler", "sira", "olaylar", "saklama", "etiket"] as const;
export type AyarGrubu = (typeof AYAR_GRUPLARI)[number];

/** Ekranın ve sonucun konuştuğu değişiklikler (cümlesi src/lib/asistan-ses/kurulum-metin.ts'te) */
export type DegisiklikKodu =
  | AyarGrubu
  | "ajan"
  | "ad"
  | "istem"
  | "degiskenler"
  | "aracYeni"
  | "aracGuncelle"
  | "aracBagi"
  | "aracAdres"
  | "aracSokulecek"
  | "gizliDeger"
  | "gizliYenile"
  | "webhook"
  | "webhookYeni"
  | "sure"
  | "koruma"
  | "izinler"
  | "sesKaydi"
  | "sesKimligi"
  | "temel";

/** Ajan alanının yolu → değişiklik kodu (ilk eşleşen) */
const YOL_KODLARI: readonly [RegExp, DegisiklikKodu][] = [
  [/^name$/, "ad"],
  [/^tags$/, "etiket"],
  [/^conversationConfig\.agent\.prompt\.prompt$/, "istem"],
  [/^conversationConfig\.agent\.prompt\.toolIds$/, "aracBagi"],
  [/^conversationConfig\.agent\.prompt\.(backupLlmConfig|cascadeTimeoutSeconds)/, "yedek"],
  [/^conversationConfig\.agent\.prompt\.(llm|reasoningEffort|temperature|maxTokens|ignoreDefaultPersonality|enableParallelToolCalls)$/, "llm"],
  [/^conversationConfig\.agent\.dynamicVariables/, "degiskenler"],
  [/^conversationConfig\.tts\.modelId$/, "tts"],
  [/^conversationConfig\.tts\.voiceId$/, "sesKimligi"],
  [/^conversationConfig\.asr\.keywords/, "sozcukler"],
  [/^conversationConfig\.asr/, "dinleme"],
  [/^conversationConfig\.turn/, "sira"],
  [/^conversationConfig\.conversation\.clientEvents/, "olaylar"],
  [/^conversationConfig\.conversation\.maxDurationSeconds$/, "sure"],
  [/^conversationConfig\.realtime_?[mM]odel/, "gercekZamanli"],
  [/^platformSettings\.auth/, "koruma"],
  [/^platformSettings\.overrides/, "izinler"],
  [/^platformSettings\.privacy\.retentionDays$/, "saklama"],
  [/^platformSettings\.privacy/, "sesKaydi"],
  [/^platformSettings\.workspaceOverrides/, "webhook"],
];

/** Alan yollarının değişiklik kodları (tekil, sırası korunur) */
export function degisiklikKodlari(yollar: readonly string[]): DegisiklikKodu[] {
  return [...new Set(yollar.map((y) => YOL_KODLARI.find(([re]) => re.test(y))?.[1] ?? "temel"))];
}

const nesneMi = (v: unknown): v is Json => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** İç içe birleştirme (diziler bütünüyle değişir) */
export function birlestir(a: Json, b: Json): Json {
  const out: Json = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = nesneMi(v) && nesneMi(a[k]) ? birlestir(a[k], v) : v;
  return out;
}

/** Yoldaki değer ("conversationConfig.tts.modelId") */
export function yoldan(o: unknown, yol: string): unknown {
  return yol.split(".").reduce<unknown>((v, k) => (nesneMi(v) ? v[k] : undefined), o);
}

/** Ajanın sesli modeli etkin mi (`realtime_model`; SDK alanı tanımadığı için yanıtta API'nin adıyla kalır) */
export function gercekZamanliModel(ajan: Json | null): string | null {
  const v = yoldan(ajan, "conversationConfig.realtime_model") ?? yoldan(ajan, "conversationConfig.realtimeModel");
  if (v === null || v === undefined || v === "") return null;
  return typeof v === "string" ? v : "?";
}

export interface AyarGrubuTanimi {
  ad: AyarGrubu;
  /** Sırayla denenecek gövdeler (ajanın alanları); ilki istenen */
  adaylar: Json[];
  /** Komut satırından açıkça istendi: kabul edilmezse eski değere inilmez, kurulum durur */
  kesin?: boolean;
}

const prompt = (p: Json): Json => ({ conversationConfig: { agent: { prompt: p } } });

/** Dil modelinin gövdesi. `duzeyler`: modelin desteklediği düşünme düzeyleri (boş: desteklemez, null: bilinmiyor) */
export function llmGovdesi(llm: string, duzeyler: readonly string[] | null, canliDuzey: unknown): Json {
  const destekler = duzeyler === null ? (LLM_ADAYLARI.slice(0, 2) as readonly string[]).includes(llm) : duzeyler.includes(AKIL_YURUTME);
  return prompt({
    llm,
    // Düzeyi desteklemeyen modelde eski düzey kalırsa ElevenLabs gövdeyi reddeder
    ...(destekler ? { reasoningEffort: AKIL_YURUTME } : canliDuzey ? { reasoningEffort: null } : {}),
    temperature: 0,
    maxTokens: -1,
    ignoreDefaultPersonality: true,
    enableParallelToolCalls: true,
  });
}

/** Yedek modellerin gövdesi (sırayla denenir); boşsa yedek kapalı */
export const yedekGovdesi = (yedekler: readonly string[]): Json =>
  prompt({ backupLlmConfig: yedekler.length ? { preference: "override", order: [...yedekler] } : { preference: "disabled" }, cascadeTimeoutSeconds: YEDEK_BEKLEME_SN });

export const ttsGovdesi = (modelId: string): Json => ({ conversationConfig: { tts: { modelId } } });

/** Ajanın yedeği: kapalı, hizmetin kendi listesi (ayar "default" ya da hiç yok) ya da seçilmiş modeller */
export type YedekDurumu = { tur: "yok" } | { tur: "hizmet" } | { tur: "model"; modeller: string[] };
export function yedekDurumu(ajan: Json | null): YedekDurumu {
  const c = yoldan(ajan, "conversationConfig.agent.prompt.backupLlmConfig");
  const tercih = nesneMi(c) ? c.preference : undefined;
  if (!ajan || tercih === "disabled") return { tur: "yok" };
  if (tercih !== "override") return { tur: "hizmet" };
  const modeller = metinler((c as Json).order);
  return modeller.length ? { tur: "model", modeller } : { tur: "yok" };
}

const metinler = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const sozcukAnahtari = (x: string) => x.trim().toLocaleLowerCase("tr");

/**
 * Yazılacak dinleme sözcükleri: ajanda elle eklenmiş olanlar (kurulumun ne şimdi ne son kayıtta yazdığı sözcükler) önce ve
 * hep kalır, panelin adları sığdığı kadar eklenir. `eski`: son kurulumun yazdıkları; panelden kalkan ad listeden de kalkar
 */
export function sozcukleriBirlestir(canli: readonly string[], istenen: readonly string[], eski: readonly string[] = []): { sozcukler: string[]; elle: number } {
  const yazilan = new Set(eski.map(sozcukAnahtari));
  const elle = canli.filter((x) => !yazilan.has(sozcukAnahtari(x)));
  const var_ = new Set(elle.map(sozcukAnahtari));
  const ekle = istenen.filter((x) => !var_.has(sozcukAnahtari(x))).slice(0, Math.max(0, SOZCUK_EN_COK - elle.length));
  return { sozcukler: [...elle, ...ekle], elle: elle.length };
}

/**
 * Modele bağlı olmayan gruplar. `canli`: ajanın okunan hâli (listeler onun üstüne eklenir), yoksa null. `sozcukler`: panelin
 * adları (verilmezse ajandakine dokunulmaz); `eskiSozcukler`: son kurulumun yazdıkları
 */
export function sabitGruplar(canli: Json | null, sozcukler?: readonly string[], eskiSozcukler?: readonly string[]): AyarGrubuTanimi[] {
  const dizi = (yol: string) => metinler(yoldan(canli, yol));
  const ekle = (var_: string[], gerekli: readonly string[]) => [...new Set([...var_, ...gerekli])];
  return [
    { ad: "dinleme", adaylar: [{ conversationConfig: { asr: { provider: DINLEME_MODELI } } }] },
    ...(sozcukler?.length ? [{ ad: "sozcukler" as const, adaylar: [{ conversationConfig: { asr: { keywords: sozcukleriBirlestir(dizi("conversationConfig.asr.keywords"), sozcukler, eskiSozcukler).sozcukler } } }] }] : []),
    { ad: "sira", adaylar: [{ conversationConfig: { turn: { ...SOZ_SIRASI } } }] },
    { ad: "olaylar", adaylar: [{ conversationConfig: { conversation: { clientEvents: ekle(dizi("conversationConfig.conversation.clientEvents"), ISTEMCI_OLAYLARI) } } }] },
    // Ses kaydı kapalı kalsın diye ikisi birlikte yazılır
    { ad: "saklama", adaylar: [{ platformSettings: { privacy: { recordVoice: false, retentionDays: ELEVENLABS_SAKLAMA_GUN } } }] },
    { ad: "etiket", adaylar: [{ tags: ekle(dizi("tags"), [AJAN_ETIKETI]) }] },
  ];
}

/** Bütünüyle gönderilen alanlar: içleri tek bir seçim ya da sözlük olduğu için yarım yazılmaz */
const BUTUN_ALANLAR = new Set(["backupLlmConfig", "dynamicVariables", "overrides", "workspaceOverrides", "privacy", "auth"]);

/**
 * Yalnız farklı alanların gövdesi (ElevenLabs PATCH'i iç içe birleştirir; gönderilmeyen alan olduğu gibi kalır). `farkli`:
 * fark bulunan yollar (kurulum.ts › farklar)
 */
export function farkGovdesi(istenen: Json, farkli: readonly string[], yol = ""): Json {
  const out: Json = {};
  for (const [k, v] of Object.entries(istenen)) {
    const y = yol ? `${yol}.${k}` : k;
    const ic = farkli.filter((f) => f === y || f.startsWith(`${y}.`) || f.startsWith(`${y}[`));
    if (!ic.length) continue;
    out[k] = nesneMi(v) && !BUTUN_ALANLAR.has(k) && !ic.includes(y) ? farkGovdesi(v, ic, y) : v;
  }
  return out;
}
