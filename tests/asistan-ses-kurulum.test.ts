// Asistanın kurulumu: ajanın ayarları, güvenli yazma, geri okuma ve Ayarlar › Asistan'daki düğme (docs/ASISTAN-SES.md ›
// Kurulum). Ağ sahte (tests/helpers/sahte-elevenlabs.ts); gerçek SDK yalnız sahte `fetch` ile.

import "./helpers/server-only-yok";

import assert from "node:assert/strict";
import { test } from "node:test";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import { AJAN_ETIKETI, dinlemeSozcukleri } from "../src/server/asistan-ses/ajan-ayarlari";
import { kurulumEngeli, kurulumuOnizle, kurulumuUygula, kurulumYetkisi, KurulumKapali, KURULUM_YAZMA_SURESI_MS, type DugmeDeps, type KurulumKisisi } from "../src/server/asistan-ses/kurulum-dugmesi";
import { kurulumDurumuOf, kurulumKaydiOf, type KurulumKaydi } from "../src/server/asistan-ses/kurulum-kaydi";
import { kurulumTanimi } from "../src/server/asistan-ses/kurulum-tanimi";
import { ARAC_GIZLI_ADI, kur, KurulumDurdu, SISTEM_ISTEMI, TELEFON_AJANI, VARSAYILAN_AJAN_ADI, YazmaKapisi, type Json, type KurulumSecenekleri } from "../src/server/asistan-ses/kurulum";
import { sdkIstemcisi } from "../src/server/asistan-ses/sdk-istemci";
import { SahteElevenLabs } from "./helpers/sahte-elevenlabs";

const KOK = "https://panel.ornek.test";
const ARAC_GIZLI = "arac-gizli-degeri-0123456789-abcdefghijklmnop-SIZMAMALI";
const API_ANAHTARI = "sk_sahte_api_anahtari_SIZMAMALI";
const AJAN = "agent_panel";
const TANIM = kurulumTanimi(KOK);

/** Hesaptaki panel ajanı: istem eski, söz sırası tahminli, sesli model ve saklama ayarsız; ses ve sözlük sahibin */
function canli(over: { cc?: Json; ek?: Json } = {}): SahteElevenLabs {
  const el = new SahteElevenLabs();
  el.gizliler.set("sec_var", { secretId: "sec_var", name: ARAC_GIZLI_ADI, deger: "eski" });
  el.ajanEkle(
    AJAN,
    VARSAYILAN_AJAN_ADI,
    {
      agent: { language: "tr", firstMessage: "", prompt: { prompt: "eski istem", llm: "claude-sonnet-5-5", reasoningEffort: null, temperature: 0, maxTokens: -1, toolIds: [] }, dynamicVariables: { dynamic_variable_placeholders: { ozel: "x" } } },
      tts: { modelId: "eleven_v4_turbo", voiceId: "sahibin-sesi", expressiveMode: false, pronunciationDictionaryLocators: [{ pronunciationDictionaryId: "sozluk", versionId: "1" }] },
      asr: { quality: "high", provider: "scribe_v3_live", keywords: [] },
      turn: { turnTimeout: 7, turnEagerness: "normal", speculativeTurn: true, turnModel: "turn_v3" },
      conversation: { maxDurationSeconds: 600, clientEvents: ["audio", "interruption", "agent_response", "user_transcript", "ozel_olay"] },
      ...over.cc,
    },
    { platformSettings: { auth: { enableAuth: true }, privacy: { recordVoice: false, retentionDays: -1 }, overrides: { conversationConfigOverride: { agent: { firstMessage: false } } } }, ...over.ek },
  );
  return el;
}

function secenek(over: Partial<KurulumSecenekleri> = {}): KurulumSecenekleri & { satirlar: string[] } {
  const satirlar: string[] = [];
  return {
    kuru: false,
    agentId: AJAN,
    ad: VARSAYILAN_AJAN_ADI,
    kok: KOK,
    aracGizlisi: ARAC_GIZLI,
    gizliYenile: false,
    araclar: TANIM.araclar,
    istemciAraclari: TANIM.istemciAraclari,
    depoIcinde: () => true,
    dosyaYaz: () => assert.fail("dosya yazılmaz"),
    cikti: (x) => void satirlar.push(x),
    satirlar,
    ...over,
  };
}

const cc = (el: SahteElevenLabs, id = AJAN) => el.ajanlar.get(id)!.conversationConfig as Record<string, Json>;
const istemAyari = (el: SahteElevenLabs, id = AJAN) => cc(el, id).agent.prompt as Json;
const ADET = TANIM.araclar("x").length + TANIM.istemciAraclari.length;

// ---------------------------------------------------------------- Ajanın ayarları

test("kurulum var olan ajana istenen ayarları yazar; sahibin sesi, telaffuz sözlüğü ve kendi değişkeni kalır", async () => {
  const el = canli();
  const s = secenek({ sozcukler: ["Merkez", "Flat White"] });
  const r = await kur(el, s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  const p = istemAyari(el);
  assert.equal(p.prompt, SISTEM_ISTEMI);
  assert.deepEqual([p.llm, p.reasoningEffort, p.backupLlmConfig, p.cascadeTimeoutSeconds], ["claude-opus-5-5", "medium", { preference: "override", order: ["claude-sonnet-5-5"] }, 15]);
  assert.equal((p.toolIds as string[]).length, ADET);
  const c = cc(el);
  assert.deepEqual(c.tts, { modelId: "eleven_v4_turbo", voiceId: "sahibin-sesi", expressiveMode: false, pronunciationDictionaryLocators: [{ pronunciationDictionaryId: "sozluk", versionId: "1" }] });
  assert.deepEqual(c.asr, { quality: "high", provider: "scribe_v3_live", keywords: ["Merkez", "Flat White"] });
  assert.deepEqual(c.turn, { turnTimeout: 7, turnEagerness: "patient", speculativeTurn: false, turnModel: "turn_v3" });
  const olaylar = c.conversation.clientEvents as string[];
  assert.ok(olaylar.includes("client_tool_call") && olaylar.includes("ozel_olay"), "ekran araçlarının olayı eklenir, sahibin olayı kalır");
  const tutucular = (c.agent.dynamicVariables as Json).dynamic_variable_placeholders as Json;
  assert.equal(tutucular.ozel, "x");
  assert.ok(typeof tutucular.takvim === "string" && tutucular.takvim);
  const ajan = el.ajanlar.get(AJAN)!;
  assert.deepEqual((ajan.platformSettings as Json).privacy, { recordVoice: false, retentionDays: 90 });
  assert.deepEqual(ajan.tags, [AJAN_ETIKETI]);
  assert.deepEqual(r.uygulanamayanlar, []);
  assert.deepEqual(r.kullanilan, { llm: "claude-opus-5-5", yedek: "claude-sonnet-5-5", tts: "eleven_v4_turbo", dinleme: "scribe_v3_live", saklamaGun: 90 });
  // Fark canlıdan okunan değerle: zaten doğru olan (ses modeli, dinleme modeli, süre, kimlik doğrulama) değişiklik değil
  const kodlar = r.degisiklikler.map((d) => d.kod);
  for (const k of ["istem", "llm", "yedek", "sira", "olaylar", "saklama", "etiket", "aracYeni", "aracBagi", "sozcukler"] as const) assert.ok(kodlar.includes(k), k);
  for (const k of ["tts", "dinleme", "sure", "koruma", "ad"] as const) assert.ok(!kodlar.includes(k), k);
  assert.deepEqual(r.degisiklikler.find((d) => d.kod === "llm"), { kod: "llm", eski: "claude-sonnet-5-5", yeni: "claude-opus-5-5" });
  // İkinci çalıştırma fark bulmaz
  const once = el.yazmaSayisi;
  const r2 = await kur(el, secenek({ sozcukler: ["Merkez", "Flat White"] }));
  assert.deepEqual([r2.kod, r2.yazmalar, r2.degisiklikler], [0, [], []]);
  assert.equal(el.yazmaSayisi, once);
  assert.ok(!el.yazilanAjanlar.includes(TELEFON_AJANI));
});

test("sesli model açıksa kapatılır; kapalıysa istek gitmez", async () => {
  const el = canli();
  cc(el).realtime_model = "sesli-model" as unknown as Json;
  const r = await kur(el, secenek());
  assert.equal(r.kod, 0);
  assert.deepEqual(r.degisiklikler[0].kod === "aracYeni" ? r.degisiklikler[1] : r.degisiklikler[0], { kod: "gercekZamanli", eski: "sesli-model", yeni: null });
  assert.equal(cc(el).realtime_model, null);
  assert.ok(!(await kur(el, secenek())).yazmalar.length);
});

// ---------------------------------------------------------------- Kabul edilmeyen ayar ve eksik model

test("hesapta olmayan, kapalı ya da kalkan dil modeli: ajanda çalışan model kalır, kurulum sürer ve söylenir", async () => {
  for (const satir of [null, { llm: "claude-opus-5-5", eskiyor: false, kapali: true }, { llm: "claude-opus-5-5", eskiyor: true }]) {
    const el = canli();
    el.llmListesi = [...el.llmListesi.filter((x) => x.llm !== "claude-opus-5-5"), ...(satir ? [satir] : [])];
    const r = await kur(el, secenek());
    assert.equal(r.kod, 0);
    assert.equal(istemAyari(el).llm, "claude-sonnet-5-5");
    assert.equal(istemAyari(el).prompt, SISTEM_ISTEMI, "öteki değişiklikler yazılır");
    assert.deepEqual(r.uygulanamayanlar, [{ grup: "llm", neden: "hesaptaYok", istenen: "claude-opus-5-5" }]);
    assert.equal(r.kullanilan!.llm, "claude-sonnet-5-5");
    assert.equal(r.kullanilan!.yedek, null, "asıl model zaten yedeğin kendisi");
  }
});

test("yedek model hesapta yoksa ya da reddedilirse yedeksiz kurulur ve söylenir", async () => {
  const yok = canli();
  yok.llmListesi = yok.llmListesi.filter((x) => x.llm !== "claude-sonnet-5-5");
  const r = await kur(yok, secenek());
  assert.equal(r.kod, 0);
  assert.deepEqual(istemAyari(yok).backupLlmConfig, { preference: "disabled" });
  assert.deepEqual(r.uygulanamayanlar, [{ grup: "yedek", neden: "hesaptaYok", istenen: "claude-sonnet-5-5" }]);
  const red = canli();
  red.reddet = (g) => (JSON.stringify(g).includes('"preference":"override"') ? 400 : null);
  const r2 = await kur(red, secenek());
  assert.equal(r2.kod, 0);
  assert.deepEqual(istemAyari(red).backupLlmConfig, { preference: "disabled" });
  assert.equal(istemAyari(red).llm, "claude-opus-5-5");
  assert.deepEqual(r2.uygulanamayanlar, [{ grup: "yedek", neden: "kabulEdilmedi", istenen: "claude-sonnet-5-5" }]);
});

test("reddedilen ayar kurulumu düşürmez: yalnız o ayar eski değerinde kalır, ötekiler yazılır", async () => {
  const el = canli();
  el.reddet = (g) => (JSON.stringify(g).includes('"retentionDays":90') ? 403 : JSON.stringify(g).includes('"patient"') ? 400 : null);
  const s = secenek();
  const r = await kur(el, s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  assert.deepEqual(r.uygulanamayanlar.map((x) => x.grup).sort(), ["saklama", "sira"]);
  assert.equal(istemAyari(el).llm, "claude-opus-5-5");
  assert.equal(istemAyari(el).prompt, SISTEM_ISTEMI);
  assert.equal(cc(el).turn.turnEagerness, "normal");
  assert.equal(r.kullanilan!.saklamaGun, -1);
});

test("zorunlu alan (istem) reddedilirse ya da hizmet hata verirse kurulum durur; ağ hatası ayar reddi sayılmaz", async () => {
  for (const [kod, durma] of [
    [422, "reddedildi"],
    [500, "baglanti"],
    [429, "yogun"],
    [401, "izinYok"],
  ] as const) {
    const el = canli();
    el.reddet = () => kod;
    const r = await kur(el, secenek());
    assert.deepEqual([r.kod, r.durma], [1, durma], String(kod));
    assert.equal(istemAyari(el).prompt, "eski istem");
    if (kod !== 422) assert.equal(el.ajanGovdeleri.length, 1, "aynı istek ayar ayar yeniden denenmez");
  }
});

test("yeni ajan (betik): istenen ayarlar reddedilirse yalın kurulur, sonra sıradaki aday denenir", async () => {
  const el = new SahteElevenLabs();
  el.reddet = (g) => (/claude-opus-5-5|eleven_v4_turbo/.test(JSON.stringify(g)) ? 400 : null);
  const s = secenek({ agentId: undefined });
  const r = await kur(el, s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  const id = r.agentId!;
  assert.equal(istemAyari(el, id).llm, "claude-sonnet-5-5");
  assert.equal(cc(el, id).tts.modelId, "eleven_v3_conversational");
  assert.deepEqual(r.uygulanamayanlar.map((x) => [x.grup, x.istenen]), [
    ["llm", "claude-opus-5-5"],
    ["tts", "eleven_v4_turbo"],
  ]);
  assert.equal([...el.ajanlar.keys()].length, 2, "tek panel ajanı oluştu");
  assert.ok((el.ajanlar.get(id)!.tags as string[]).includes(AJAN_ETIKETI));
});

// ---------------------------------------------------------------- Yazma izni

test("kimlik başka bir ajana aitse hiçbir şey yazılmadan durur; etiketi olan ajan adı değişse de panelindir", async () => {
  const el = canli();
  el.ajanEkle("agent_komsu", "Komşu İşletme", { agent: { prompt: { prompt: "komşunun istemi", toolIds: [] } } }, { tags: ["magaza"] });
  const once = JSON.stringify([...el.ajanlar.values()]);
  const s = secenek({ agentId: "agent_komsu" });
  const r = await kur(el, s);
  assert.deepEqual([r.kod, r.durma, r.yazmalar, el.yazmaSayisi], [1, "yabanciAjan", [], 0]);
  assert.equal(JSON.stringify([...el.ajanlar.values()]), once);
  // Verilen kimlik hesapta yoksa yeni ajan oluşturulmaz
  const r2 = await kur(el, secenek({ agentId: "agent_yok" }));
  assert.deepEqual([r2.kod, r2.durma, el.yazmaSayisi], [1, "ajanYok", 0]);
  // Etiketli ajan, adı elle değiştirilmiş
  const e2 = canli({ ek: { name: "Sahibin verdiği ad", tags: [AJAN_ETIKETI] } });
  const r3 = await kur(e2, secenek());
  assert.equal(r3.kod, 0);
  assert.deepEqual(r3.degisiklikler.find((d) => d.kod === "ad"), { kod: "ad", eski: "Sahibin verdiği ad", yeni: VARSAYILAN_AJAN_ADI });
});

test("yazma kapısı: tanıtılmamış ajana, araca ve gizli değere ya da bilinmeyen yola yazma çağrılmaz", async () => {
  const kapi = new YazmaKapisi(false);
  kapi.izinVer("agents", AJAN);
  let n = 0;
  const cagir = async () => void n++;
  const c = (yontem: "PATCH" | "POST", yol: string, ajanKimligi: string | null = null) => ({ yontem, yol, ajanKimligi, alanlar: [], govde: {} });
  await kapi.yaz(c("PATCH", `/v1/convai/agents/${AJAN}`, AJAN), cagir, undefined);
  assert.equal(n, 1);
  for (const x of [
    c("PATCH", "/v1/convai/agents/agent_komsu", "agent_komsu"),
    c("PATCH", `/v1/convai/agents/${AJAN}`, "agent_komsu"),
    c("PATCH", `/v1/convai/agents/${AJAN}/x`, AJAN),
    c("PATCH", "/v1/convai/tools/tool_komsu", AJAN),
    c("PATCH", "/v1/convai/secrets/sec_komsu"),
    c("PATCH", "/v1/convai/settings"),
    c("POST", "/v1/convai/settings"),
    c("POST", "/v1/convai/agents/agent_komsu/duplicate"),
  ]) {
    await assert.rejects(kapi.yaz(x, cagir, undefined), KurulumDurdu, x.yol);
  }
  assert.equal(n, 1);
  assert.equal(kapi.yazmalar.length, 1);
});

test("aynı adlı araç başka birininse (adresi panelin değil) yetim sanılıp değiştirilmez: yenisi oluşturulur", async () => {
  const el = canli();
  const ad = TANIM.araclar("x")[0].name;
  el.araclar.set("tool_komsu", { id: "tool_komsu", toolConfig: { type: "webhook", name: ad, description: "komşunun", apiSchema: { url: `https://komsu.test/${ad}` } }, ajanlar: [] });
  const r = await kur(el, secenek());
  assert.equal(r.kod, 0);
  assert.equal(el.araclar.get("tool_komsu")!.toolConfig.description, "komşunun");
  assert.ok(!(istemAyari(el).toolIds as string[]).includes("tool_komsu"));
});

// ---------------------------------------------------------------- Süre sınırı ve geri okuma

test("süre dolunca yazmadan durur; yeniden çalıştırınca kaldığı yerden sürer, ikinci araç oluşmaz", async () => {
  const el = canli();
  const r = await kur(el, secenek({ sureVar: () => el.yazmaSayisi < 5 }));
  assert.deepEqual([r.kod, r.durma, el.yazmaSayisi], [1, "sure", 5]);
  assert.equal(istemAyari(el).prompt, "eski istem");
  const r2 = await kur(el, secenek());
  assert.equal(r2.kod, 0);
  const adlar = [...el.araclar.values()].filter((t) => t.id !== "tool_tel").map((t) => t.toolConfig.name);
  assert.equal(adlar.length, ADET);
  assert.equal(new Set(adlar).size, ADET);
  assert.equal(r2.degisiklikler.find((d) => d.kod === "aracYeni")!.adet, ADET - 5);
});

test("geri okuma: sessizce uygulanmayan zorunlu alan 'doğrulanamadı', uygulanmayan ayar grubu 'kabul edilmedi' olur", async () => {
  const el = canli();
  (el.ajanlar.get(AJAN)!.platformSettings as Json).auth = { enableAuth: false };
  el.yokSay = (g) => {
    const k = structuredClone(g);
    delete (k.platformSettings as Json | undefined)?.auth;
    return k;
  };
  const r = await kur(el, secenek());
  assert.deepEqual([r.kod, r.durma, r.dogrulanmayan], [1, "dogrulanamadi", ["koruma"]]);
  const e2 = canli();
  e2.yokSay = (g) => {
    const k = structuredClone(g);
    delete ((k.conversationConfig as Json | undefined)?.agent as { prompt?: Json } | undefined)?.prompt?.reasoningEffort;
    return k;
  };
  const r2 = await kur(e2, secenek());
  assert.equal(r2.kod, 0);
  assert.deepEqual(r2.uygulanamayanlar, [{ grup: "llm", neden: "kabulEdilmedi", istenen: "claude-opus-5-5" }]);
});

// ---------------------------------------------------------------- İstem, sözcükler, imza

test("istem yalnız bu kanalda var olan araçları anar; dil, sayı, takvim ve 'yaptım' kuralları var", () => {
  const adlar = new Set([...TANIM.araclar("x").map((t) => t.name), ...TANIM.istemciAraclari.map((t) => t.name)] as string[]);
  const anilan = [...SISTEM_ISTEMI.replace(/\{\{\w+\}\}/g, "").matchAll(/\b([a-zçğıöşü]+_[a-zçğıöşü_]+|[a-z]+[A-ZÇĞİÖŞÜ]\w+)\b/g)].map((m) => m[1]);
  assert.ok(anilan.includes("fiyat_onerisi"));
  for (const a of new Set(anilan)) assert.ok(adlar.has(a), `istemdeki ${a} bu kanalda yok`);
  assert.doesNotMatch(SISTEM_ISTEMI, /gider_ekle|fiyat_degistir/);
  assert.match(SISTEM_ISTEMI, /\{\{takvim\}\}/);
  assert.match(SISTEM_ISTEMI, /İngilizce/);
});

test("dinleme sözcükleri: en çok 50, uzun ad atlanır, büyük-küçük harf tekilleşir", () => {
  assert.deepEqual(dinlemeSozcukleri(["Merkez", " MERKEZ ", "x", "", null, "Çok çok uzun bir ürün adı burada", "Flat  White"]), ["Merkez", "Flat White"]);
  assert.equal(dinlemeSozcukleri(Array.from({ length: 80 }, (_, i) => `Ürün ${i}`)).length, 50);
});

test("imza: aynı kodda aynı, adres değişince farklı; kart kaydı ve ajan kimliğini karşılaştırır", () => {
  assert.equal(kurulumTanimi(KOK).imza(), TANIM.imza());
  assert.notEqual(kurulumTanimi("https://baska.ornek.test").imza(), TANIM.imza());
  const kayit: KurulumKaydi = { imza: TANIM.imza(), ajanKimligi: AJAN, zaman: "2027-01-01T09:00:00.000Z", kisi: "Ada", dilSecimi: true, kullanilan: null, uygulanamayan: ["saklama"] };
  assert.equal(kurulumDurumuOf(kayit, TANIM.imza(), AJAN), "guncel");
  assert.equal(kurulumDurumuOf({ ...kayit, imza: "eski" }, TANIM.imza(), AJAN), "guncellemeVar");
  assert.equal(kurulumDurumuOf(kayit, TANIM.imza(), "agent_baska"), "kurulmadi");
  assert.equal(kurulumDurumuOf(null, TANIM.imza(), AJAN), "kurulmadi");
  assert.deepEqual(kurulumKaydiOf(JSON.parse(JSON.stringify(kayit))), kayit);
  for (const bozuk of [null, [], "x", { ...kayit, imza: "" }, { ...kayit, zaman: "dün" }]) assert.equal(kurulumKaydiOf(bozuk), null);
  assert.deepEqual(kurulumKaydiOf({ ...kayit, uygulanamayan: ["saklama", "uydurma"], dilSecimi: "evet" }), { ...kayit, dilSecimi: false });
});

// ---------------------------------------------------------------- Düğme

const ASIL: KurulumKisisi = { name: "Ada", email: "sahip@ornek.test", role: "admin", subeKapsami: null, anaIsletme: false };
const ORTAM = { VERCEL_ENV: "production", ELEVENLABS_API_KEY: API_ANAHTARI, ELEVENLABS_PANEL_AGENT_ID: AJAN, AGENT_TOOL_SECRET: ARAC_GIZLI, LADMIN_ANA_ADMIN: ASIL.email };

function dugme(el: SahteElevenLabs, over: Partial<DugmeDeps> = {}) {
  const d = {
    kayitlar: [] as KurulumKaydi[],
    hatalar: [] as string[],
    kilit: false,
    saat: Date.parse("2027-01-01T09:00:00Z"),
    deps: null as unknown as DugmeDeps,
  };
  d.deps = {
    env: ORTAM,
    kok: KOK,
    tanim: kurulumTanimi,
    istemci: () => el,
    sozcukler: async () => ["Merkez"],
    kayitYaz: async (k) => void d.kayitlar.push(k),
    kilitle: async () => {
      if (d.kilit) return null;
      d.kilit = true;
      return async () => void (d.kilit = false);
    },
    hataYaz: (ayrinti) => (d.hatalar.push(ayrinti), { kod: "P-900", kayit: "483920" }),
    now: () => d.saat,
    ...over,
  };
  return d;
}

test("düğme: kişinin düzeltemeyeceği duruş hata kaydına gizli değersiz yazılır, ekrana yalnız kodu gider", async () => {
  const el = canli();
  const d = dugme(el);
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark", o.durum);
  // Zorunlu alanı reddeden hizmet: neden, teşhis ve kayıt numarası
  el.ajanGuncelle = async () => {
    throw Object.assign(new Error("red"), { name: "UnprocessableEntityError", statusCode: 422, body: { detail: `bad prompt ${ARAC_GIZLI} ${API_ANAHTARI}` } });
  };
  const r = await kurulumuUygula(ASIL, o.parmakIzi, d.deps);
  assert.deepEqual({ ...r, yarida: null }, { durum: "durdu", neden: "reddedildi", yarida: null, uyari: { kod: "P-900", kayit: "483920" } });
  assert.equal(d.hatalar.length, 1);
  assert.match(d.hatalar[0], /^Sesli asistanın kurulumu durdu \(reddedildi\): HTTP 422 .*bad prompt \[gizli\] \[gizli\]/);
  // Kod hatası: kendi iletisiyle, kısaltılmış
  const kirik = canli();
  kirik.ajanGetir = async () => {
    throw new TypeError(`x is undefined ${ARAC_GIZLI}`);
  };
  const b = await kurulumuOnizle(ASIL, { ...d.deps, istemci: () => kirik });
  assert.ok(b.durum === "durdu" && b.neden === "beklenmeyen" && !b.yarida, JSON.stringify(b));
  assert.match(d.hatalar[1], /TypeError: x is undefined \[gizli\]/);
  // Kişinin düzeltebileceği ya da beklemesi yeten duruş kaydedilmez, kod almaz
  const yogun = canli();
  yogun.ajanGetir = async () => {
    throw Object.assign(new Error("x"), { statusCode: 429 });
  };
  assert.deepEqual(await kurulumuOnizle(ASIL, { ...d.deps, istemci: () => yogun }), { durum: "durdu", neden: "yogun", yarida: false });
  assert.equal(d.hatalar.length, 2);
  assert.equal(d.kilit, false);
});

test("düğme: önizleme ElevenLabs'e yazmaz; onayla yazar, geri okur ve imzayı saklar; sonra fark kalmaz", async () => {
  const el = canli();
  const d = dugme(el);
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark");
  assert.equal(el.yazmaSayisi, 0);
  assert.equal(d.kayitlar.length, 0);
  assert.ok(o.notlar.includes("webhookYok"), "webhook eksikse söylenir");
  const u = await kurulumuUygula(ASIL, o.parmakIzi, d.deps);
  assert.ok(u.durum === "tamam", JSON.stringify(u));
  assert.equal(u.kullanilan!.llm, "claude-opus-5-5");
  assert.equal(el.webhooklarListesi.length, 0, "webhook'u düğme oluşturmaz");
  assert.deepEqual(d.kayitlar.map((k) => [k.imza, k.ajanKimligi, k.kisi, k.dilSecimi, k.uygulanamayan]), [[TANIM.imza(), AJAN, "Ada", true, []]]);
  assert.equal(d.kilit, false);
  const once = el.yazmaSayisi;
  const o2 = await kurulumuOnizle(ASIL, d.deps);
  assert.equal(o2.durum, "guncel");
  assert.equal(el.yazmaSayisi, once);
  assert.equal(d.kayitlar.length, 2, "fark yoksa imza yine saklanır: betikle kurulan ajan da güncel görünür");
  // Gizli değer, anahtar ve kimlik hiçbir sonuçta yok
  const hepsi = JSON.stringify([o, u, o2]);
  for (const g of [ARAC_GIZLI, API_ANAHTARI, AJAN, TELEFON_AJANI, "sec_var"]) assert.ok(!hepsi.includes(g));
  assert.ok(!JSON.stringify(d.kayitlar).includes(ARAC_GIZLI) && !JSON.stringify(d.kayitlar).includes(API_ANAHTARI));
});

test("düğme: müdür, personel, şubelerle sınırlı ve öteki yöneticiler çağıramaz; hiçbir istek gitmez", async () => {
  const el = canli();
  const d = dugme(el, { kilitle: async () => assert.fail("kilit alınmaz") });
  for (const me of [
    { ...ASIL, role: "manager" },
    { ...ASIL, role: "staff" },
    { ...ASIL, role: "accountant" },
    { ...ASIL, subeKapsami: ["merkez"] },
    { ...ASIL, email: "oteki@ornek.test" },
  ] as KurulumKisisi[]) {
    assert.equal(kurulumYetkisi(me, ORTAM), false);
    for (const is of [() => kurulumuOnizle(me, d.deps), () => kurulumuUygula(me, "x", d.deps)]) await assert.rejects(is, (e) => e instanceof KurulumKapali && e.neden === "yetki");
  }
  assert.equal(kurulumYetkisi(ASIL, ORTAM), true);
  assert.deepEqual(el.cagrilar, []);
});

test("düğme: önizleme dağıtımında ve ortam eksikken kapalı, nedeni belli", async () => {
  const e = (over: Record<string, string | undefined>) => kurulumEngeli({ ...ORTAM, ...over }, KOK);
  assert.equal(e({}), null);
  assert.equal(e({ VERCEL_ENV: "preview" }), "onizleme");
  assert.equal(e({ VERCEL_ENV: undefined }), "onizleme");
  assert.equal(e({ ELEVENLABS_API_KEY: " " }), "apiAnahtari");
  assert.equal(e({ ELEVENLABS_PANEL_AGENT_ID: undefined }), "ajanKimligi");
  assert.equal(e({ AGENT_TOOL_SECRET: "kisa" }), "aracGizlisi");
  for (const kok of ["http://panel.ornek.test", "https://panel.ornek.test/yol", ""]) assert.equal(kurulumEngeli(ORTAM, kok), "kok");
  const el = canli();
  await assert.rejects(kurulumuOnizle(ASIL, dugme(el, { env: { ...ORTAM, VERCEL_ENV: "preview" } }).deps), KurulumKapali);
  assert.deepEqual(el.cagrilar, []);
});

test("düğme: önizlemeden sonra ajan değiştiyse yazmaz, yeni önizlemeyi gösterir; ikinci kurulum sürerken beklemeye alır", async () => {
  const el = canli();
  const d = dugme(el);
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark");
  cc(el).tts.modelId = "eleven_flash_v2_5";
  const u = await kurulumuUygula(ASIL, o.parmakIzi, d.deps);
  assert.ok(u.durum === "degisti" && u.onizleme.durum === "fark");
  assert.ok(u.onizleme.degisiklikler.some((x) => x.kod === "tts"));
  assert.equal(el.yazmaSayisi, 0);
  d.kilit = true;
  assert.deepEqual(await kurulumuUygula(ASIL, u.onizleme.parmakIzi, d.deps), { durum: "mesgul" });
  assert.equal(el.yazmaSayisi, 0);
  d.kilit = false;
  assert.equal((await kurulumuUygula(ASIL, u.onizleme.parmakIzi, d.deps)).durum, "tamam");
});

test("düğme: yarıda kalınca söyler, imzayı saklamaz ve kilidi bırakır; yeniden basınca tamamlanır", async () => {
  const el = canli();
  const d = dugme(el);
  const yaz = el.aracOlustur.bind(el);
  el.aracOlustur = async (g) => {
    d.saat += KURULUM_YAZMA_SURESI_MS / 4;
    return yaz(g);
  };
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark");
  assert.deepEqual(await kurulumuUygula(ASIL, o.parmakIzi, d.deps), { durum: "durdu", neden: "sure", yarida: true });
  assert.deepEqual([d.kayitlar.length, d.kilit], [0, false]);
  el.aracOlustur = yaz;
  const o2 = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o2.durum === "fark");
  assert.equal((await kurulumuUygula(ASIL, o2.parmakIzi, d.deps)).durum, "tamam");
  assert.equal(el.araclar.size, 1 + ADET);
});

// ---------------------------------------------------------------- Gerçek SDK

test("gerçek SDK: bütün ayarlar API'ye doğru adla gider; sesli model ayrı istekle null yazılır", async () => {
  const istekler: { yontem: string; yol: string; govde: Json | null; anahtar: boolean; host: string }[] = [];
  const yanit = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const sahteFetch = (async (girdi: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
    istekler.push({ yontem: (init?.method ?? "GET").toUpperCase(), yol: url.pathname, govde: typeof init?.body === "string" ? (JSON.parse(init.body) as Json) : null, anahtar: new Headers(init?.headers).get("xi-api-key") === API_ANAHTARI, host: url.host });
    return yanit({ agent_id: AJAN, name: VARSAYILAN_AJAN_ADI, conversation_config: { realtime_model: "sesli-model" }, metadata: { created_at_unix_secs: 1, updated_at_unix_secs: 1 } });
  }) as typeof fetch;
  const ist = sdkIstemcisi(new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: sahteFetch, maxRetries: 0 }));
  // Gövdeyi kurulumun kendisi üretir
  const el = canli();
  cc(el).conversation.clientEvents = ["audio"];
  await kur(el, secenek({ sozcukler: ["Merkez"] }));
  await ist.ajanGuncelle(AJAN, el.ajanGovdeleri[0]);
  await ist.gercekZamanliKapat(AJAN);
  const [g, k] = istekler;
  assert.deepEqual([g.yontem, g.yol], ["PATCH", `/v1/convai/agents/${AJAN}`]);
  const c = g.govde!.conversation_config as Record<string, Json>;
  const p = c.agent.prompt as Json;
  assert.deepEqual([p.llm, p.reasoning_effort, p.backup_llm_config, p.cascade_timeout_seconds], ["claude-opus-5-5", "medium", { preference: "override", order: ["claude-sonnet-5-5"] }, 15]);
  assert.deepEqual([p.ignore_default_personality, p.enable_parallel_tool_calls], [true, true]);
  assert.deepEqual(c.turn, { turn_eagerness: "patient", speculative_turn: false });
  assert.deepEqual(c.asr, { keywords: ["Merkez"] });
  assert.ok((c.conversation.client_events as string[]).includes("client_tool_call"));
  assert.deepEqual((g.govde!.platform_settings as Json).privacy, { record_voice: false, retention_days: 90 });
  assert.deepEqual(g.govde!.tags, [AJAN_ETIKETI]);
  assert.deepEqual([k.yontem, k.yol, k.govde], ["PATCH", `/v1/convai/agents/${AJAN}`, { conversation_config: { realtime_model: null } }]);
  assert.deepEqual([k.anahtar, k.host], [true, g.host], "ayrı istek de aynı adrese, anahtarla");
  // Modellerin adı SDK'nın bilinen listesinde olmasa da gider; okunan sesli model görünür
  await ist.ajanGuncelle(AJAN, { conversationConfig: { tts: { modelId: "eleven_v4_turbo" }, asr: { provider: "scribe_v3_live" }, turn: { turnModel: "turn_v3" }, agent: { prompt: { reasoningEffort: null } } } });
  assert.deepEqual(istekler[2].govde, { conversation_config: { tts: { model_id: "eleven_v4_turbo" }, asr: { provider: "scribe_v3_live" }, turn: { turn_model: "turn_v3" }, agent: { prompt: { reasoning_effort: null } } } });
  // SDK'nın bilmediği değer istek çıkmadan reddedilir ve ayar reddi sayılır (kurulum düşmez)
  await assert.rejects(ist.ajanGuncelle(AJAN, { conversationConfig: { conversation: { clientEvents: ["ozel_olay"] } } }), { statusCode: 422 });
  assert.equal(istekler.length, 3);
  assert.equal(((await ist.ajanGetir(AJAN))!.conversationConfig as Json).realtime_model, "sesli-model");
});
