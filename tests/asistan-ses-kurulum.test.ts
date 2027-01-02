// Asistanın kurulumu: ajanın ayarları, güvenli yazma, geri okuma ve Ayarlar › Asistan'daki düğme (docs/ASISTAN-SES.md ›
// Kurulum). Ağ sahte (tests/helpers/sahte-elevenlabs.ts); gerçek SDK yalnız sahte `fetch` ile.

import "./helpers/server-only-yok";

import assert from "node:assert/strict";
import { test } from "node:test";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import { AJAN_ETIKETI, dinlemeSozcukleri, YEDEK_LLMLER as YEDEKLER } from "../src/server/asistan-ses/ajan-ayarlari";
import { asistanKurulumMetin } from "../src/lib/asistan-ses/kurulum-metin";
import { kurulumEngeli, kurulumKoku, kurulumuKendindenGuncelle, kurulumuOnizle, kurulumuUygula, kurulumYetkisi, KurulumKapali, KURULUM_YAZMA_SURESI_MS, type DugmeDeps, type KurulumKisisi } from "../src/server/asistan-ses/kurulum-dugmesi";
import { gizliOzetiOf, kurulumDurumuOf, kurulumKaydiOf, type KurulumKaydi } from "../src/server/asistan-ses/kurulum-kaydi";
import { kurulumTanimi } from "../src/server/asistan-ses/kurulum-tanimi";
import { ARAC_GIZLI_ADI, kur, KurulumDurdu, SISTEM_ISTEMI, TELEFON_AJANI, VARSAYILAN_AJAN_ADI, YazmaKapisi, type Json, type KurulumSecenekleri } from "../src/server/asistan-ses/kurulum";
import { sdkIstemcisi } from "../src/server/asistan-ses/sdk-istemci";
import { SahteElevenLabs } from "./helpers/sahte-elevenlabs";
import { SahteElevenLabsHttp } from "./helpers/sahte-elevenlabs-http";

const KOK = "https://panel.ornek.test";
const ARAC_GIZLI = "arac-gizli-degeri-0123456789-abcdefghijklmnop-SIZMAMALI";
const API_ANAHTARI = "sk_sahte_api_anahtari_SIZMAMALI";
const AJAN = "agent_panel";
const TANIM = kurulumTanimi(KOK);
const YEDEK_LLMLER: readonly string[] = YEDEKLER;

/** Hesaptaki panel ajanı: istem eski, söz sırası tahminli, sesli model ve saklama ayarsız; ses ve sözlük sahibin */
function canli(over: { cc?: Json; ek?: Json } = {}): SahteElevenLabs {
  const el = new SahteElevenLabs();
  el.gizliler.set("sec_var", { secretId: "sec_var", name: ARAC_GIZLI_ADI, deger: "eski" });
  el.ajanEkle(
    AJAN,
    VARSAYILAN_AJAN_ADI,
    {
      agent: { language: "tr", firstMessage: "", prompt: { prompt: "eski istem", llm: "claude-sonnet-5-5", reasoningEffort: null, temperature: 0, maxTokens: -1, toolIds: [] }, dynamicVariables: { dynamic_variable_placeholders: { ozel: "x" } } },
      tts: { modelId: "eleven_v4", voiceId: "sahibin-sesi", expressiveMode: false, pronunciationDictionaryLocators: [{ pronunciationDictionaryId: "sozluk", versionId: "1" }] },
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
  assert.deepEqual([p.llm, p.reasoningEffort, p.backupLlmConfig, p.cascadeTimeoutSeconds], ["claude-opus-5-5", "medium", { preference: "override", order: ["claude-sonnet-5-5", "gpt-6.2-sol"] }, 15]);
  assert.equal((p.toolIds as string[]).length, ADET);
  const c = cc(el);
  assert.deepEqual(c.tts, { modelId: "eleven_v4", voiceId: "sahibin-sesi", expressiveMode: false, pronunciationDictionaryLocators: [{ pronunciationDictionaryId: "sozluk", versionId: "1" }] });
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
  assert.deepEqual(r.kullanilan, { llm: "claude-opus-5-5", yedek: "claude-sonnet-5-5, gpt-6.2-sol", tts: "eleven_v4", dinleme: "scribe_v3_live", saklamaGun: 90 });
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
    assert.equal(r.kullanilan!.yedek, "gpt-6.2-sol", "asıl model zaten ilk yedek: öteki sağlayıcı kalır");
  }
});

test("yedek model kullanılamazsa ajandaki çalışan yedek kalır; çalışan yedek yoksa yedeksiz kalır ve öyle söylenir", async () => {
  const calisan = { preference: "override", order: ["claude-haiku-4-5"] };
  const kur_ = async (yedek: Json | undefined, hesaptaYok: boolean) => {
    const el = canli();
    if (yedek) istemAyari(el).backupLlmConfig = yedek;
    if (hesaptaYok) el.llmListesi = el.llmListesi.filter((x) => !YEDEK_LLMLER.includes(x.llm));
    else el.reddet = (g) => (YEDEK_LLMLER.some((y) => JSON.stringify(g).includes(y)) ? 400 : null);
    const r = await kur(el, secenek());
    assert.equal(r.kod, 0);
    assert.equal(istemAyari(el).llm, "claude-opus-5-5");
    return { r, yedek: istemAyari(el).backupLlmConfig as Json | undefined };
  };
  for (const hesaptaYok of [true, false]) {
    const neden = hesaptaYok ? "hesaptaYok" : "kabulEdilmedi";
    const temel = { grup: "yedek", neden, istenen: YEDEK_LLMLER.join(", ") };
    // Ajanda çalışan başka bir yedek var: dokunulmaz
    const a = await kur_(calisan, hesaptaYok);
    assert.deepEqual([a.yedek, a.r.uygulanamayanlar, a.r.kullanilan!.yedek], [calisan, [temel], "claude-haiku-4-5"], neden);
    // Hizmetin kendi yedeği ("default" ya da hiç yazılmamış) da çalışan yedektir
    for (const v of [{ preference: "default" }, undefined]) {
      const b = await kur_(v, hesaptaYok);
      assert.deepEqual([b.yedek, b.r.uygulanamayanlar, b.r.kullanilan!.yedek, b.r.kullanilan!.yedekHizmetin], [v, [temel], null, true], neden);
    }
    // Yedek kapalıydı ya da hesapta olmayan bir modele bağlıydı: asistan yedeksiz çalışır
    for (const v of [{ preference: "disabled" }, { preference: "override", order: ["kalkan-model"] }]) {
      const c = await kur_(v, hesaptaYok);
      assert.deepEqual([c.yedek!.preference, c.r.uygulanamayanlar], ["disabled", [{ ...temel, yedeksiz: true }]], neden);
      assert.equal(c.r.kullanilan!.yedekHizmetin, undefined);
    }
  }
});

test("yedek iki sağlayıcıdan: biri hesapta yoksa ya da reddedilirse öteki kalır, yedeksiz denmez", async () => {
  assert.deepEqual(YEDEK_LLMLER, ["claude-sonnet-5-5", "gpt-6.2-sol"]);
  for (const eksik of YEDEK_LLMLER) {
    const kalan: string[] = YEDEK_LLMLER.filter((x) => x !== eksik);
    for (const hesaptaYok of [true, false]) {
      const el = canli();
      istemAyari(el).backupLlmConfig = { preference: "disabled" };
      if (hesaptaYok) el.llmListesi = el.llmListesi.filter((x) => x.llm !== eksik);
      else el.reddet = (g) => (JSON.stringify(g).includes(`"${eksik}"`) ? 400 : null);
      const r = await kur(el, secenek());
      assert.equal(r.kod, 0);
      assert.deepEqual([(istemAyari(el).backupLlmConfig as Json).order, r.uygulanamayanlar, r.kullanilan!.yedek], [kalan, [], kalan[0]], `${eksik} ${hesaptaYok}`);
      assert.deepEqual((await kur(el, secenek({ kuru: true }))).yazmalar.length, hesaptaYok ? 0 : 1, "hesapta olmayan yedek fark sayılmaz");
    }
  }
  assert.equal(asistanKurulumMetin.tr.degisiklik.yedek(null, YEDEK_LLMLER.join(", ")), "Yedek dil modeli: Claude Sonnet 5.5, GPT 6.2 Sol");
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
  el.reddet = (g) => (/claude-opus-5-5|"eleven_v4"/.test(JSON.stringify(g)) ? 400 : null);
  const s = secenek({ agentId: undefined });
  const r = await kur(el, s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  const id = r.agentId!;
  assert.equal(istemAyari(el, id).llm, "claude-sonnet-5-5");
  assert.equal(cc(el, id).tts.modelId, "eleven_v4_turbo");
  assert.deepEqual(r.uygulanamayanlar.map((x) => [x.grup, x.istenen]), [
    ["llm", "claude-opus-5-5"],
    ["tts", "eleven_v4"],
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
  const r = await kur(el, secenek({ kalanMs: () => (el.yazmaSayisi < 5 ? 5_000 : 0) }));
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
  // Araç yanıtının durum adları (is-oturumu.ts)
  for (const d of ["onay_bekliyor", "ikinci_onay_bekliyor"]) adlar.add(d);
  for (const a of new Set(anilan)) assert.ok(adlar.has(a), `istemdeki ${a} bu kanalda yok`);
  assert.doesNotMatch(SISTEM_ISTEMI, /gider_ekle|\bfiyat_degistir/);
  assert.match(SISTEM_ISTEMI, /\{\{takvim\}\}/);
  assert.match(SISTEM_ISTEMI, /İngilizce/);
  // Ayın ilk gecesi araçların bir kısmı boş ayı takvim ayından okur: ay hep yazılır. İki araç boş ayda son dolu ayı bulur
  assert.match(SISTEM_ISTEMI, /ayı HER ZAMAN takvimden yaz.*yalnız kacak_kayip ve urun_karliligi'nde boş bırak/);
});

test("dinleme sözcükleri: en çok 50, uzun ad atlanır, büyük-küçük harf tekilleşir", () => {
  assert.deepEqual(dinlemeSozcukleri(["Merkez", " MERKEZ ", "x", "", null, "Çok çok uzun bir ürün adı burada", "Flat  White"]), ["Merkez", "Flat White"]);
  assert.equal(dinlemeSozcukleri(Array.from({ length: 80 }, (_, i) => `Ürün ${i}`)).length, 50);
});

test("imza: aynı kodda aynı, adres değişince farklı; kart kaydı ve ajan kimliğini karşılaştırır", () => {
  assert.equal(kurulumTanimi(KOK).imza(), TANIM.imza());
  assert.notEqual(kurulumTanimi("https://baska.ornek.test").imza(), TANIM.imza());
  const kayit: KurulumKaydi = { imza: TANIM.imza(), ajanKimligi: AJAN, zaman: "2027-01-01T09:00:00.000Z", kisi: "Ada", dilSecimi: true, kullanilan: null, uygulanamayan: ["saklama"], gizliOzeti: gizliOzetiOf(ARAC_GIZLI), sozcukler: ["Merkez"] };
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
    kayitOku: async () => d.kayitlar.at(-1) ?? null,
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
  assert.deepEqual(r, { durum: "durdu", neden: "reddedildi", yazim: "kismen", uyari: { kod: "P-900", kayit: "483920" } });
  assert.equal(d.hatalar.length, 1);
  assert.match(d.hatalar[0], /^Sesli asistanın kurulumu durdu \(reddedildi\): HTTP 422 .*bad prompt \[gizli\] \[gizli\]/);
  // Kod hatası: kendi iletisiyle, kısaltılmış
  const kirik = canli();
  kirik.ajanGetir = async () => {
    throw new TypeError(`x is undefined ${ARAC_GIZLI}`);
  };
  const b = await kurulumuOnizle(ASIL, { ...d.deps, istemci: () => kirik });
  assert.ok(b.durum === "durdu" && b.neden === "beklenmeyen" && b.yazim === "yok", JSON.stringify(b));
  assert.match(d.hatalar[1], /TypeError: x is undefined \[gizli\]/);
  // Kişinin düzeltebileceği ya da beklemesi yeten duruş kaydedilmez, kod almaz
  const yogun = canli();
  yogun.ajanGetir = async () => {
    throw Object.assign(new Error("x"), { statusCode: 429 });
  };
  assert.deepEqual(await kurulumuOnizle(ASIL, { ...d.deps, istemci: () => yogun }), { durum: "durdu", neden: "yogun", yazim: "yok" });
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

test("kendiliğinden güncelleme: fark varsa yazar ve geri okur; güncelse hizmete hiç sormaz; yeni ad ve değişen anahtar yeniden yazdırır", async () => {
  const el = canli();
  const d = dugme(el);
  const r = await kurulumuKendindenGuncelle(d.deps);
  assert.ok(r.durum === "guncellendi", JSON.stringify(r));
  assert.equal(r.kullanilan!.llm, "claude-opus-5-5");
  assert.deepEqual(d.kayitlar.map((k) => [k.imza, k.ajanKimligi, k.kisi, k.sozcukler]), [[TANIM.imza(), AJAN, "", ["Merkez"]]]);
  assert.equal(d.kilit, false);
  // Güncel: okuma bile yok
  const [cagri, yazma] = [el.cagrilar.length, el.yazmaSayisi];
  assert.deepEqual(await kurulumuKendindenGuncelle({ ...d.deps, istemci: () => assert.fail("hizmete sorulmaz") }), { durum: "guncel" });
  assert.deepEqual([el.cagrilar.length, el.yazmaSayisi, d.kayitlar.length], [cagri, yazma, 1]);
  // Yeni şube ya da ürün adı: yalnız ajan yazılır
  const ad = await kurulumuKendindenGuncelle({ ...d.deps, sozcukler: async () => ["Merkez", "Marina"] });
  assert.equal(ad.durum, "guncellendi");
  assert.equal(el.yazmaSayisi, yazma + 1);
  assert.deepEqual(d.kayitlar.at(-1)!.sozcukler, ["Merkez", "Marina"]);
  // Araç gizli değeri değişti: yenilenir
  const gizli = "yeni-arac-gizli-degeri-0123456789-abcdefghijklmnop";
  const g = await kurulumuKendindenGuncelle({ ...d.deps, sozcukler: async () => ["Merkez", "Marina"], env: { ...ORTAM, AGENT_TOOL_SECRET: gizli } });
  assert.equal(g.durum, "guncellendi");
  assert.equal(el.gizliler.get("sec_var")!.deger, gizli);
});

test("kendiliğinden güncelleme: yazma yarıda kalırsa son kayıt güncel sayılmaz; önceki sürüme dönülse de ajan yeniden yazılır", async () => {
  const el = canli();
  const d = dugme(el);
  await kurulumuKendindenGuncelle(d.deps);
  const iyi = d.kayitlar.at(-1)!;
  // Yeni sözcükle başlayan güncelleme ajan yazılırken düşer; önceki sürümün sözcükleri ve imzası aynı kalır
  const gizli = "yeni-arac-gizli-degeri-0123456789-abcdefghijklmnop";
  el.reddet = () => 500;
  const r = await kurulumuKendindenGuncelle({ ...d.deps, sozcukler: async () => ["Merkez", "Marina"], env: { ...ORTAM, AGENT_TOOL_SECRET: gizli } });
  assert.ok(r.durum === "durdu" && r.yazim !== "yok", JSON.stringify(r));
  const son = d.kayitlar.at(-1)!;
  assert.notEqual(son.imza, iyi.imza);
  assert.deepEqual([son.ajanKimligi, son.sozcukler, son.zaman, son.kisi], [iyi.ajanKimligi, iyi.sozcukler, iyi.zaman, iyi.kisi]);
  assert.ok(kurulumKaydiOf(son), "kayıt okunabilir kalır");
  el.reddet = undefined as never;
  const yazma = el.yazmaSayisi;
  assert.equal((await kurulumuKendindenGuncelle(d.deps)).durum, "guncellendi");
  assert.ok(el.yazmaSayisi > yazma);
});

test("kendiliğinden güncelleme: betikle güncellenmiş ajana yazmaz, yalnız kaydını tutar", async () => {
  const el = canli();
  const d = dugme(el);
  await kurulumuKendindenGuncelle(d.deps);
  d.kayitlar.length = 0;
  const yazma = el.yazmaSayisi;
  assert.deepEqual(await kurulumuKendindenGuncelle(d.deps), { durum: "guncel" });
  assert.equal(el.yazmaSayisi, yazma);
  assert.equal(d.kayitlar.length, 1);
});

test("kendiliğinden güncelleme: canlı panel dışında, eksik ortamda ve kurulum sürerken hiçbir istek gitmez; başka ajana yazılmaz", async () => {
  const el = canli();
  const d = dugme(el);
  for (const env of [{ ...ORTAM, VERCEL_ENV: "preview" }, { ...ORTAM, ELEVENLABS_PANEL_AGENT_ID: "" }, { ...ORTAM, AGENT_TOOL_SECRET: "kisa" }]) assert.equal((await kurulumuKendindenGuncelle({ ...d.deps, env })).durum, "kapali");
  d.kilit = true;
  assert.deepEqual(await kurulumuKendindenGuncelle(d.deps), { durum: "mesgul" });
  assert.deepEqual(el.cagrilar, []);
  d.kilit = false;
  el.ajanEkle("agent_baska", "Telefon", {});
  const r = await kurulumuKendindenGuncelle({ ...d.deps, env: { ...ORTAM, ELEVENLABS_PANEL_AGENT_ID: "agent_baska" } });
  assert.ok(r.durum === "durdu" && r.yazim === "yok", JSON.stringify(r));
  assert.equal(el.yazmaSayisi, 0);
  assert.equal(d.kilit, false);
  assert.equal(d.kayitlar.length, 0, "duran güncelleme yeniden denensin");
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

test("düğme: önizlemeden sonra zaten farklı olan alan elle bir daha değiştiyse yazmaz; parmak izi canlı değeri taşır, değeri göstermez", async () => {
  const el = await kurulu({ sozcukler: ["Merkez"] });
  const d = dugme(el);
  const arac = aracOf(el, ILK_ARAC).toolConfig;
  istemAyari(el).prompt = "elle bir GIZLI-METIN";
  arac.description = "elle bir";
  const bak = async () => {
    const o = await kurulumuOnizle(ASIL, d.deps);
    assert.ok(o.durum === "fark", o.durum);
    return o;
  };
  const o = await bak();
  assert.equal((await bak()).parmakIzi, o.parmakIzi, "değişmeyen ajanda aynı");
  assert.ok(!JSON.stringify(o).includes("GIZLI-METIN"));
  const once = el.yazmaSayisi;
  for (const degistir of [() => (istemAyari(el).prompt = "elle iki"), () => (arac.description = "elle iki")]) {
    const eski = await bak();
    degistir();
    const u = await kurulumuUygula(ASIL, eski.parmakIzi, d.deps);
    assert.ok(u.durum === "degisti" && u.onizleme.durum === "fark", u.durum);
    assert.deepEqual(u.onizleme.degisiklikler, eski.degisiklikler, "cümleler aynı, canlı değer farklı");
    assert.equal(el.yazmaSayisi, once);
  }
  assert.equal((await kurulumuUygula(ASIL, (await bak()).parmakIzi, d.deps)).durum, "tamam");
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
  assert.deepEqual(await kurulumuUygula(ASIL, o.parmakIzi, d.deps), { durum: "durdu", neden: "sure", yazim: "kismen" });
  assert.deepEqual([d.kayitlar.length, d.kilit], [0, false]);
  el.aracOlustur = yaz;
  const o2 = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o2.durum === "fark");
  assert.equal((await kurulumuUygula(ASIL, o2.parmakIzi, d.deps)).durum, "tamam");
  assert.equal(el.araclar.size, 1 + ADET);
});

// ---------------------------------------------------------------- Sahiplik, paylaşım ve elle yapılan değişiklikler

/** Kurulmuş, güncel bir ajan (kurulumun kendisi kurar) */
async function kurulu(over: Partial<KurulumSecenekleri> = {}): Promise<SahteElevenLabs> {
  const el = canli();
  assert.equal((await kur(el, secenek(over))).kod, 0);
  return el;
}
const aracOf = (el: SahteElevenLabs, ad: string) => [...el.araclar.values()].find((t) => t.toolConfig.name === ad)!;
const ILK_ARAC = TANIM.araclar("x")[0].name;
const adresi = (el: SahteElevenLabs, ad: string) => (aracOf(el, ad).toolConfig.apiSchema as Json).url;
const kodu = (r: { degisiklikler: { kod: string }[] }, kod: string) => r.degisiklikler.find((d) => d.kod === kod);

test("ajana bağlı sunucu aracının adresi panelin değilse hiçbir şey yazmadan durur (adı ya da etiketi tutsa da); adres değişikliği yalnız açık bayrakla", async () => {
  // Etiketi kopyalanmış başka ajan: araçları başka panele gidiyor
  const el = canli({ ek: { name: "Komşunun asistanı", tags: [AJAN_ETIKETI] } });
  el.araclar.set("tool_k", { id: "tool_k", toolConfig: { type: "webhook", name: "stok", description: "k", apiSchema: { url: "https://komsu.ornek.test/api/arac/stok" } }, ajanlar: [] });
  istemAyari(el).toolIds = ["tool_k"];
  const s = secenek();
  const r = await kur(el, s);
  assert.deepEqual([r.kod, r.durma, r.durmaEki, el.yazmaSayisi], [1, "yabanciAjan", { eskiAdres: "https://komsu.ornek.test", yeniAdres: KOK }, 0]);
  assert.match(s.satirlar.join("\n"), /--adres-degisti/);
  // Adresin başı benziyor ama başka site
  (el.araclar.get("tool_k")!.toolConfig.apiSchema as Json).url = `${KOK}.komsu.test/x`;
  assert.equal((await kur(el, secenek())).durma, "yabanciAjan");
  // Panelin adresi gerçekten değişti: bayraksız durur, bayrakla araçlar yeni adrese taşınır ve kaç aracın taşındığı söylenir
  const YENI = "https://yeni.ornek.test";
  const tanim = kurulumTanimi(YENI);
  const e2 = await kurulu();
  const once = e2.yazmaSayisi;
  const yeni = { kok: YENI, araclar: tanim.araclar, istemciAraclari: tanim.istemciAraclari };
  assert.deepEqual([(await kur(e2, secenek(yeni))).durma, e2.yazmaSayisi], ["yabanciAjan", once]);
  const r2 = await kur(e2, secenek({ ...yeni, adresDegisti: true }));
  assert.equal(r2.kod, 0);
  assert.deepEqual(kodu(r2, "aracAdres"), { kod: "aracAdres", eski: KOK, yeni: YENI, adet: TANIM.araclar("x").length });
  assert.ok(String(adresi(e2, ILK_ARAC)).startsWith(`${YENI}/`));
  // Bayrak yabancı ajana yazdırmaz
  const e3 = canli();
  e3.ajanEkle("agent_komsu", "Komşu İşletme", { agent: { prompt: { prompt: "x", toolIds: [] } } });
  assert.deepEqual([(await kur(e3, secenek({ agentId: "agent_komsu", adresDegisti: true }))).durma, e3.yazmaSayisi], ["yabanciAjan", 0]);
});

test("önizleme: ajanın bugünkü adı, asistandan çıkarılacak araçlar (adlarıyla) ve aracın değişen adresi görünür", async () => {
  const el = await kurulu();
  el.ajanlar.get(AJAN)!.name = "Başka ad";
  el.araclar.set("tool_elle", { id: "tool_elle", toolConfig: { type: "client", name: "elleEklenen", description: "x" }, ajanlar: [] });
  (istemAyari(el).toolIds as string[]).push("tool_elle");
  (aracOf(el, ILK_ARAC).toolConfig.apiSchema as Json).url = `${KOK}/eski/yol`;
  const d = dugme(el);
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark", o.durum);
  assert.equal(o.ajanAdi, "Başka ad");
  assert.deepEqual(kodu(o, "ad"), { kod: "ad", eski: "Başka ad", yeni: VARSAYILAN_AJAN_ADI });
  assert.deepEqual(kodu(o, "aracSokulecek"), { kod: "aracSokulecek", adet: 1, adlar: ["elleEklenen"] });
  assert.deepEqual(kodu(o, "aracAdres"), { kod: "aracAdres", eski: KOK, yeni: KOK, adet: 1 });
  const { tr, en } = asistanKurulumMetin;
  for (const m of [tr, en]) {
    assert.match(m.degisiklik.ad("Başka ad", VARSAYILAN_AJAN_ADI), /Başka ad.*Panel Asistanı|Panel Asistanı.*Başka ad/);
    assert.match(m.degisiklik.aracSokulecek(null, null, 1, ["elleEklenen"]), /1 .*elleEklenen/);
    assert.match(m.degisiklik.aracSokulecek(null, null, 12, Array.from({ length: 12 }, (_, i) => `arac${i}`)), /arac0/);
  }
  assert.equal((await kurulumuUygula(ASIL, o.parmakIzi, d.deps)).durum, "tamam");
  assert.ok(el.araclar.has("tool_elle"), "araç silinmez, yalnız asistandan çıkar");
});

test("paylaşılan araç ve paylaşılan gizli değer: ilk yazmadan önce durur", async () => {
  // Son sıradaki araç başka ajanla paylaşılıyor, ilk aracın tanımı farklı: ilki de yazılmaz
  const el = await kurulu();
  const son = TANIM.istemciAraclari.at(-1)!.name;
  aracOf(el, ILK_ARAC).toolConfig.description = "eski";
  el.ajanEkle("agent_komsu", "Komşu", { agent: { prompt: { toolIds: [aracOf(el, son).id] } } });
  let once = el.yazmaSayisi;
  const r = await kur(el, secenek());
  assert.deepEqual([r.durma, r.durmaEki, el.yazmaSayisi], ["aracPaylasim", { arac: son }, once]);
  // Gizli değeri başka bir ajanın aracı kullanıyor
  const e2 = await kurulu();
  const gizli = [...e2.gizliler.keys()][0];
  e2.araclar.set("tool_k", { id: "tool_k", toolConfig: { type: "webhook", name: "k", apiSchema: { url: "https://k.test/x", requestHeaders: { a: { secretId: gizli } } } }, ajanlar: [] });
  once = e2.yazmaSayisi;
  assert.equal((await kur(e2, secenek())).durma, null, "hiçbir ajana bağlı olmayan araç engel değil");
  e2.ajanEkle("agent_komsu", "Komşu", { agent: { prompt: { toolIds: ["tool_k"] } } });
  assert.deepEqual([(await kur(e2, secenek({ kuru: true }))).durma, (await kur(e2, secenek())).durma, e2.yazmaSayisi], ["gizliPaylasim", "gizliPaylasim", once]);
  // Gizli değeri doğrudan kullanan (ya da erişilemeyen) ajan
  for (const a of ["agent_komsu", "?"]) {
    const e3 = await kurulu();
    e3.gizliAjanlari = [AJAN, a];
    assert.equal((await kur(e3, secenek())).durma, "gizliPaylasim", a);
    e3.gizliAjanlari = [AJAN];
    assert.equal((await kur(e3, secenek())).kod, 0);
  }
});

test("araç güncellenirken canlıda elle yapılan ek ayarlar kalır; panelin yönettiği alan şemasında eski alan kalmaz; ek ayar reddedilirse panelin tanımı yalın yazılır", async () => {
  const el = await kurulu();
  const t = aracOf(el, ILK_ARAC);
  const api = t.toolConfig.apiSchema as Json;
  Object.assign(t.toolConfig, { description: "elle yazılmış", toolCallSound: "typing" });
  (api.requestHeaders as Json)["X-Ek"] = "sahibin";
  ((api.requestBodySchema as Json).properties as Json).kalkan_alan = { type: "string", description: "x" };
  assert.equal((await kur(el, secenek())).kod, 0);
  const y = aracOf(el, ILK_ARAC).toolConfig;
  assert.equal(y.description, TANIM.araclar("x")[0].description);
  assert.equal(y.toolCallSound, "typing");
  assert.equal(((y.apiSchema as Json).requestHeaders as Json)["X-Ek"], "sahibin");
  assert.equal((y.apiSchema as Json).contentType, "application/json");
  assert.ok(!Object.hasOwn(((y.apiSchema as Json).requestBodySchema as Json).properties as Json, "kalkan_alan"));
  // Ekran aracında da
  const ekran = aracOf(el, "sayfaAc");
  Object.assign(ekran.toolConfig, { description: "elle", disableInterruptions: true });
  assert.equal((await kur(el, secenek())).kod, 0);
  assert.equal(aracOf(el, "sayfaAc").toolConfig.disableInterruptions, true);
  // Hizmet ek ayarı geri kabul etmezse
  Object.assign(aracOf(el, ILK_ARAC).toolConfig, { description: "elle", toolCallSound: "kalkan-ses" });
  const guncelle = el.aracGuncelle.bind(el);
  el.aracGuncelle = async (id, g) => {
    if (JSON.stringify(g).includes("kalkan-ses")) throw Object.assign(new Error("red"), { statusCode: 422 });
    return guncelle(id, g);
  };
  const r = await kur(el, secenek());
  assert.equal(r.kod, 0);
  assert.equal(aracOf(el, ILK_ARAC).toolConfig.toolCallSound, undefined);
});

test("dinleme sözcükleri: elle eklenen kalır, kurulumun eski sözcüğü çıkar; 50 sınırında elle eklenen önce gelir", async () => {
  const sozcukleri = (el: SahteElevenLabs) => cc(el).asr.keywords as string[];
  const el = canli();
  cc(el).asr.keywords = ["Elle Bir", "merkez"];
  const r = await kur(el, secenek({ sozcukler: ["Merkez", "Latte"] }));
  assert.deepEqual(sozcukleri(el), ["Elle Bir", "merkez", "Latte"], "büyük-küçük harf farkı ikinci sözcük olmaz");
  assert.deepEqual(kodu(r, "sozcukler"), { kod: "sozcukler", adet: 2 });
  // Kurulumun kendi yazdığı ad (son kayıttan bilinir) panelden kalkınca listeden de kalkar
  await kur(el, secenek({ sozcukler: ["Merkez"], eskiSozcukler: ["Merkez", "Latte"] }));
  assert.deepEqual(sozcukleri(el), ["Elle Bir", "Merkez"]);
  const e2 = canli();
  cc(e2).asr.keywords = ["Elle"];
  await kur(e2, secenek({ sozcukler: Array.from({ length: 50 }, (_, i) => `Ürün ${i}`) }));
  assert.equal(sozcukleri(e2).length, 50);
  assert.equal(sozcukleri(e2)[0], "Elle");
  // Düğme yazdığı sözcükleri kayda koyar ve sonraki kuruluma verir
  const e3 = canli();
  const d = dugme(e3, { sozcukler: async () => ["Merkez", "Latte"] });
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark");
  await kurulumuUygula(ASIL, o.parmakIzi, d.deps);
  assert.deepEqual(d.kayitlar.at(-1)!.sozcukler, ["Merkez", "Latte"]);
  cc(e3).asr.keywords = ["Merkez", "Latte", "Elle"];
  const o2 = await kurulumuOnizle(ASIL, { ...d.deps, sozcukler: async () => ["Merkez"] });
  assert.ok(o2.durum === "fark");
  assert.deepEqual(kodu(o2, "sozcukler"), { kod: "sozcukler", adet: 1 });
});

test("düğme: araç gizli değeri son kurulumdan sonra değiştiyse önizleme söyler, onaylanınca yeniler; kayıtta yalnız tek yönlü özeti durur", async () => {
  const el = canli();
  const d = dugme(el);
  const bas = async (deps: DugmeDeps) => {
    const o = await kurulumuOnizle(ASIL, deps);
    assert.ok(o.durum === "fark", o.durum);
    return { o, u: await kurulumuUygula(ASIL, o.parmakIzi, deps) };
  };
  const ilk = await bas(d.deps);
  assert.ok(!kodu(ilk.o, "gizliYenile"), "ilk kurulumda değişti denmez");
  const kayit = d.kayitlar.at(-1)!;
  assert.equal(kayit.gizliOzeti, gizliOzetiOf(ARAC_GIZLI));
  assert.ok(!JSON.stringify(kayit).includes(ARAC_GIZLI));
  const YENI = `${ARAC_GIZLI}-yeni`;
  assert.equal(kurulumDurumuOf(kayit, kayit.imza, AJAN, gizliOzetiOf(ARAC_GIZLI)), "guncel");
  assert.equal(kurulumDurumuOf(kayit, kayit.imza, AJAN, gizliOzetiOf(YENI)), "guncellemeVar");
  assert.equal(kurulumDurumuOf({ ...kayit, gizliOzeti: null }, kayit.imza, AJAN, gizliOzetiOf(YENI)), "guncel", "özeti olmayan eski kayıt uyarmaz");
  const yeni = { ...d.deps, env: { ...ORTAM, AGENT_TOOL_SECRET: YENI } };
  const { o, u } = await bas(yeni);
  assert.deepEqual(o.degisiklikler, [{ kod: "gizliYenile" }]);
  assert.equal(u.durum, "tamam");
  assert.equal(el.gizliler.get("sec_var")!.deger, YENI);
  assert.equal(d.kayitlar.at(-1)!.gizliOzeti, gizliOzetiOf(YENI));
  assert.equal((await kurulumuOnizle(ASIL, yeni)).durum, "guncel");
});

// ---------------------------------------------------------------- Duruşun sözü

test("düğme: başarılı yazma yoksa 'bir kısmı yazıldı' denmez; yanıtı gelmeyen yazma belirsiz sayılır", async () => {
  const dene = async (hata: object, kacinci: number) => {
    const el = await kurulu({ sozcukler: ["Merkez"] });
    aracOf(el, ILK_ARAC).toolConfig.description = "eski";
    aracOf(el, "sayfaAc").toolConfig.description = "eski";
    const d = dugme(el);
    const o = await kurulumuOnizle(ASIL, d.deps);
    assert.ok(o.durum === "fark", o.durum);
    let n = 0;
    const guncelle = el.aracGuncelle.bind(el);
    el.aracGuncelle = async (id, g) => {
      if (++n >= kacinci) throw Object.assign(new Error("x"), hata);
      return guncelle(id, g);
    };
    const r = await kurulumuUygula(ASIL, o.parmakIzi, d.deps);
    assert.ok(r.durum === "durdu", r.durum);
    return [r.neden, r.yazim];
  };
  assert.deepEqual(await dene({ statusCode: 403 }, 1), ["izinYok", "yok"]);
  assert.deepEqual(await dene({ statusCode: 422 }, 1), ["reddedildi", "yok"]);
  assert.deepEqual(await dene({ statusCode: 403 }, 2), ["izinYok", "kismen"]);
  assert.deepEqual(await dene({ statusCode: 503 }, 1), ["baglanti", "belirsiz"]);
  assert.deepEqual(await dene({ name: "TimeoutError" }, 1), ["baglanti", "belirsiz"]);
});

test("her duruşun kısa adımı iki dilde var; yeniden basmanın düzeltmeyeceği duruşta 'yeniden bas' denmez", () => {
  for (const m of [asistanKurulumMetin.tr, asistanKurulumMetin.en]) {
    assert.deepEqual(Object.keys(m.adim).sort(), Object.keys(m.durma).sort());
    for (const [kod, adim] of Object.entries(m.adim)) assert.match(adim, /^\S.{15,260}\.$/, kod);
    for (const kod of ["reddedildi", "izinYok", "dogrulanamadi"] as const) assert.doesNotMatch(`${m.durma[kod]} ${m.adim[kod]}`, /yeniden (bas|dene)|try again|press .*again/i, kod);
    for (const kod of ["sure", "yogun", "baglanti"] as const) assert.match(m.adim[kod], /yeniden bas|again/i, kod);
    for (const x of Object.values(m.sonuc.yazim)) assert.doesNotMatch(x, /yeniden bas|again/i);
    assert.match(m.durmaAdres("https://a.test", "https://b.test"), /a\.test.*b\.test/);
    assert.match(m.adimAdres.adres, /kurulum betiğini|set-up script/);
    assert.match(m.engel.kok, /APP_URL/);
  }
});

// ---------------------------------------------------------------- Süre ve eşzamanlı okuma

test("yetim araçların bağlı olduğu ajanlar eşzamanlı sorulur (en çok 5)", async () => {
  const el = canli();
  // Araçlar oluştu, ajan adımı düştü: hepsi yetim
  const guncelle = el.ajanGuncelle.bind(el);
  el.ajanGuncelle = async () => Promise.reject(Object.assign(new Error("x"), { statusCode: 500 }));
  assert.equal((await kur(el, secenek())).durma, "baglanti");
  el.ajanGuncelle = guncelle;
  el.sorgu.enCok = 0;
  const r = await kur(el, secenek());
  assert.equal(r.kod, 0);
  assert.equal(el.araclar.size, 1 + ADET, "yetimler yeniden kullanıldı");
  assert.equal(el.sorgu.enCok, 5);
});

test("süre sınırı okumaları da keser: yanıt vermeyen okuma beklenmez, sonuç süre dolunca gelir", async () => {
  for (const kuru of [true, false]) {
    const el = canli();
    el.gizliDegerler = () => new Promise(() => {});
    const basladi = Date.now();
    const r = await kur(el, secenek({ kuru, kalanMs: () => 120 - (Date.now() - basladi) }));
    assert.deepEqual([r.kod, r.durma, el.yazmaSayisi], [1, "sure", 0]);
    assert.ok(Date.now() - basladi < 2_000, `${Date.now() - basladi} ms`);
  }
  // Süre dolduktan sonra yeni okuma da başlamaz (sondaki telefon ajanı denetimi dahil)
  const el = canli();
  const r = await kur(el, secenek({ kalanMs: () => 0 }));
  assert.deepEqual([r.durma, el.cagrilar], ["sure", []]);
  // Düğmenin önizlemesi de aynı sınırla çalışır
  const e2 = canli();
  const d = dugme(e2);
  const getir = e2.ajanGetir.bind(e2);
  e2.ajanGetir = async (id) => {
    d.saat += KURULUM_YAZMA_SURESI_MS;
    return getir(id);
  };
  assert.deepEqual(await kurulumuOnizle(ASIL, d.deps), { durum: "durdu", neden: "sure", yazim: "yok" });
});

// ---------------------------------------------------------------- Ücret ve adres

test("önizleme: dil modeli daha pahalı modele geçiyorsa ücretin artacağını söyler; geçmiyorsa söylemez", async () => {
  const el = canli();
  const d = dugme(el);
  const o = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o.durum === "fark" && o.ucretArtar);
  istemAyari(el).llm = "claude-opus-5-5";
  const o2 = await kurulumuOnizle(ASIL, d.deps);
  assert.ok(o2.durum === "fark" && !o2.ucretArtar);
  assert.match(Object.values(asistanKurulumMetin.tr.onizleme.ucret).join(". "), /dil modeli ücreti artar.*0,03 dolar/);
  assert.match(Object.values(asistanKurulumMetin.en.onizleme.ucret).join(". "), /0\.03/);
});

test("panelin adresi: ayar, yoksa APP_URL, yoksa Vercel'in üretim adresi; hiçbiri yoksa düğme kapanır, adres uydurulmaz", () => {
  assert.equal(kurulumKoku({ ASISTAN_SES_KOKU: " https://a.test/ ", APP_URL: "https://b.test", VERCEL_PROJECT_PRODUCTION_URL: "c.test" }), "https://a.test");
  assert.equal(kurulumKoku({ ASISTAN_SES_KOKU: "", APP_URL: "https://b.test//", VERCEL_PROJECT_PRODUCTION_URL: "c.test" }), "https://b.test");
  assert.equal(kurulumKoku({ VERCEL_PROJECT_PRODUCTION_URL: "c.test" }), "https://c.test");
  assert.equal(kurulumKoku({}), "");
  assert.equal(kurulumEngeli(ORTAM, kurulumKoku({})), "kok");
});

test("saklama: eski görüşmeleri silen seçenek gönderilmez; metinler yalnız bundan sonrakiler için söz verir", async () => {
  const el = canli();
  await kur(el, secenek());
  assert.ok(!JSON.stringify(el.ajanGovdeleri).includes("applyToExisting"));
  const { tr, en } = asistanKurulumMetin;
  for (const x of [tr.degisiklik.saklama(-1, 90), tr.sonuc.saklama(90)]) assert.match(x, /[Bb]undan sonraki.*90 gün sonra silin.*(önceki|eski).*kalır/, x);
  for (const x of [en.degisiklik.saklama(-1, 90), en.sonuc.saklama(90)]) assert.match(x, /from now on.*after 90 days.*earlier.*stay/i, x);
  assert.doesNotMatch(tr.sonuc.saklama(-1), /silin/);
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
  assert.deepEqual([p.llm, p.reasoning_effort, p.backup_llm_config, p.cascade_timeout_seconds], ["claude-opus-5-5", "medium", { preference: "override", order: ["claude-sonnet-5-5", "gpt-6.2-sol"] }, 15]);
  assert.deepEqual([p.ignore_default_personality, p.enable_parallel_tool_calls], [true, true]);
  assert.deepEqual(c.turn, { turn_eagerness: "patient", speculative_turn: false });
  assert.deepEqual(c.asr, { keywords: ["Merkez"] });
  assert.ok((c.conversation.client_events as string[]).includes("client_tool_call"));
  assert.deepEqual((g.govde!.platform_settings as Json).privacy, { record_voice: false, retention_days: 90 });
  assert.deepEqual(g.govde!.tags, [AJAN_ETIKETI]);
  assert.deepEqual([k.yontem, k.yol, k.govde], ["PATCH", `/v1/convai/agents/${AJAN}`, { conversation_config: { realtime_model: null } }]);
  assert.deepEqual([k.anahtar, k.host], [true, g.host], "ayrı istek de aynı adrese, anahtarla");
  // Modellerin adı SDK'nın bilinen listesinde olmasa da gider; okunan sesli model görünür
  await ist.ajanGuncelle(AJAN, { conversationConfig: { tts: { modelId: "eleven_v4" }, asr: { provider: "scribe_v3_live" }, turn: { turnModel: "turn_v3" }, agent: { prompt: { reasoningEffort: null } } } });
  assert.deepEqual(istekler[2].govde, { conversation_config: { tts: { model_id: "eleven_v4" }, asr: { provider: "scribe_v3_live" }, turn: { turn_model: "turn_v3" }, agent: { prompt: { reasoning_effort: null } } } });
  // SDK'nın bilmediği değer istek çıkmadan reddedilir ve ayar reddi sayılır (kurulum düşmez)
  await assert.rejects(ist.ajanGuncelle(AJAN, { conversationConfig: { conversation: { clientEvents: ["ozel_olay"] } } }), { statusCode: 422 });
  assert.equal(istekler.length, 3);
  assert.equal(((await ist.ajanGetir(AJAN))!.conversationConfig as Json).realtime_model, "sesli-model");
});

test("gerçek SDK: araç güncellemesi canlıdaki ek ayarlarla birlikte API'nin adlarıyla gider", async () => {
  const api = new SahteElevenLabsHttp();
  api.ajanEkle(AJAN, VARSAYILAN_AJAN_ADI, { agent: { language: "tr", prompt: { prompt: "x", llm: "claude-sonnet-5-5", tool_ids: [] } }, tts: { model_id: "eleven_v4", voice_id: "ses" } });
  const ist = () => sdkIstemcisi(new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: api.fetch, maxRetries: 0 }));
  const s = secenek();
  assert.equal((await kur(ist(), s)).kod, 0, s.satirlar.join("\n"));
  const [id, arac] = [...api.araclar.entries()].find(([, t]) => t.name === ILK_ARAC)!;
  Object.assign(arac, { description: "elle", tool_call_sound: "typing", assignments: [{ source: "response", dynamic_variable: "d", value_path: "a.b" }] });
  (arac.api_schema as Json).path_params_schema = {};
  const once = api.yazmalar.length;
  const s2 = secenek();
  assert.equal((await kur(ist(), s2)).kod, 0, s2.satirlar.join("\n"));
  const yeni = api.yazmalar.slice(once);
  assert.deepEqual(yeni.map((y) => `${y.yontem} ${y.yol}`), [`PATCH /v1/convai/tools/${id}`]);
  const t = yeni[0].govde!.tool_config as Json;
  assert.equal(t.tool_call_sound, "typing");
  assert.deepEqual((t.assignments as Json[]).map((a) => [a.dynamic_variable, a.value_path]), [["d", "a.b"]]);
  assert.equal(t.description, TANIM.araclar("x")[0].description);
  assert.deepEqual(Object.keys((t.api_schema as Json).request_headers as Json).sort(), ["X-Agent-Secret", "X-Asistan-Oturum"]);
});

test("gerçek SDK: SDK'nın tanımadığı açık izin ham gövdeyle kapanır; kapalıyken ayrı istek gitmez", async () => {
  const api = new SahteElevenLabsHttp();
  const izinler = { agent: { language: true, first_message: false, silence_end_call_message: false }, tts: { voice_id: false, gain_db: false }, conversation: { text_only: true } };
  api.ajanEkle(AJAN, VARSAYILAN_AJAN_ADI, { agent: { language: "tr", prompt: { prompt: "x", llm: "claude-sonnet-5-5", tool_ids: [] } }, tts: { model_id: "eleven_v4", voice_id: "ses" } }, { overrides: { conversation_config_override: structuredClone(izinler) } });
  const calistir = async () => {
    const once = api.yazmalar.length;
    const s = secenek();
    const r = await kur(sdkIstemcisi(new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: api.fetch, maxRetries: 0 })), s);
    assert.equal(r.kod, 0, s.satirlar.join("\n"));
    return { r, yeni: api.yazmalar.slice(once).filter((y) => y.yol.includes("/agents/")) };
  };
  assert.equal((await calistir()).yeni.length, 1, "açık izin yokken ham istek yok");
  const acik = () => (api.ajanlar.get(AJAN)!.platform_settings as { overrides: { conversation_config_override: typeof izinler } }).overrides.conversation_config_override;
  acik().tts.gain_db = true;
  acik().agent.silence_end_call_message = true;
  acik().agent.first_message = true;
  const { r, yeni } = await calistir();
  assert.deepEqual(r.degisiklikler, [{ kod: "izinler" }]);
  assert.deepEqual(yeni[0].govde, { platform_settings: { overrides: { conversation_config_override: { agent: { first_message: false, silence_end_call_message: false }, tts: { gain_db: false } } } } });
  assert.deepEqual(acik(), izinler);
  assert.deepEqual([(await calistir()).yeni.length, r.dogrulanmayan], [0, []]);
});
