// Panel asistanının sohbet geçmişi kişinin şube kapsamına bağlı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici): kapsam
// değişince (bütün şubelerden sınırlıya, bir şubeden öbürüne) eski sohbetin rakamları ne ekrana gelir ne modele gider.
// - Cihazda: anahtarın sonunda kapsamın imzası. Bütün şubeleri gören yöneticinin ve müdürün anahtarı bugünkü baytlarıyla aynı.
// - Sunucuda: sınırlı yöneticinin gönderdiği geçmiş yalnız bugünkü kapsamının imzasıyla modele gider (açık kalmış eski sekme).
// Çalıştırma: npx tsx --test tests/asistan-gecmis-kapsami.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { forgetAssistantData, gecmisSahibi, historyKey, type KeyValueStore, loadHistory, saveHistory, sohbetAnahtari, upsertConversation } from "../src/lib/assistant/history";
import { eventReader } from "../src/lib/assistant/protocol";
import { kapsamImzasi, type KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { type AssistantDeps, handleAssistantPost } from "../src/server/ai/assistant/handler";
import type { AssistantParams } from "../src/server/ai/assistant/loop";
import { scriptedMessage, scriptedStream } from "../src/server/ai/assistant/scripted";
import { type IstekTutucusu, kisiDeposu } from "../src/server/auth/istek-tutucusu";

const ASIL: KapsamKisisi = { role: "admin", subeKapsami: null, anaIsletme: false };
const MUDUR: KapsamKisisi = { role: "manager", subeKapsami: null, anaIsletme: false };
const sinirli = (subeler: string[], anaIsletme = false): KapsamKisisi => ({ role: "admin", subeKapsami: subeler, anaIsletme });
const TUZLA = sinirli(["tuzla"]);
const IKI = sinirli(["tuzla", "marina"]);

/** Tarayıcının deposu gibi: anahtarları sıralanabilir */
function depo(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

test("imza: bütün şubeleri gören yöneticide, müdürde ve kişisizde yok; sınırlıda şubeleri ve işletme geneliyle değişir, sırasıyla değişmez", () => {
  for (const k of [ASIL, MUDUR, null, undefined]) assert.equal(kapsamImzasi(k), undefined);
  assert.equal(kapsamImzasi(sinirli(["marina", "tuzla"])), kapsamImzasi(IKI));
  const hepsi = [TUZLA, sinirli(["marina"]), IKI, sinirli(["tuzla", "marina"], true), sinirli([])].map(kapsamImzasi);
  assert.ok(hepsi.every((x) => typeof x === "string" && x.length > 0), JSON.stringify(hepsi));
  assert.equal(new Set(hepsi).size, hepsi.length, "her kapsamın imzası ayrı");
});

test("cihazdaki anahtar: asıl yöneticinin ve müdürün bugünkü baytları; sınırlının kapsamına özel", () => {
  for (const k of [ASIL, MUDUR]) {
    const sahip = gecmisSahibi(7, kapsamImzasi(k));
    assert.equal(sahip, 7);
    assert.equal(historyKey(sahip), "lafm.asistan.gecmis.v1.7");
    assert.equal(sohbetAnahtari(sahip), "lafm.asistan.v1.7");
  }
  const anahtarlar = [ASIL, TUZLA, IKI, sinirli(["tuzla", "marina"], true)].flatMap((k) => [historyKey(gecmisSahibi(7, kapsamImzasi(k))), sohbetAnahtari(gecmisSahibi(7, kapsamImzasi(k)))]);
  assert.equal(new Set(anahtarlar).size, anahtarlar.length);
});

test("kapsam değişince eski sohbet listeye gelmez; eski kapsama dönünce yerindedir; çıkışta hepsi silinir, başka kişininki kalır", () => {
  const [liste, sekme] = [depo(), depo()];
  const yaz = (id: number, k: KapsamKisisi, soru: string) => {
    const sahip = gecmisSahibi(id, kapsamImzasi(k));
    saveHistory(liste, sahip, upsertConversation([], "a1", [{ role: "user", text: soru }, { role: "assistant", text: "412.000 ₺" }]));
    sekme.setItem(sohbetAnahtari(sahip), "[]");
    sekme.setItem(`${sohbetAnahtari(sahip)}.id`, "a1");
  };
  const oku = (id: number, k: KapsamKisisi) => loadHistory(liste, gecmisSahibi(id, kapsamImzasi(k))).map((c) => c.title);
  yaz(7, ASIL, "Bütün şubelerin cirosu");
  for (const k of [TUZLA, IKI, sinirli([])]) assert.deepEqual(oku(7, k), []);
  yaz(7, IKI, "İki şubenin cirosu");
  assert.deepEqual(oku(7, TUZLA), []);
  assert.deepEqual(oku(7, sinirli(["tuzla", "marina"], true)), []);
  assert.deepEqual(oku(7, IKI), ["İki şubenin cirosu"]);
  assert.deepEqual(oku(7, ASIL), ["Bütün şubelerin cirosu"], "asıl yöneticinin geçmişine dokunulmaz");
  yaz(7, TUZLA, "Tuzla");
  yaz(70, IKI, "Başkası");
  forgetAssistantData(7, [liste, sekme, null]);
  for (const k of [ASIL, TUZLA, IKI]) assert.deepEqual(oku(7, k), []);
  assert.ok([...liste.data.keys(), ...sekme.data.keys()].every((k) => k.includes(".v1.70")), JSON.stringify([...sekme.data.keys()]));
  assert.deepEqual(oku(70, IKI), ["Başkası"]);
});

// ---------------------------------------------------------------- Uç

const GECMIS = [
  { role: "user" as const, text: "Marina'nın cirosu ne?" },
  { role: "assistant" as const, text: "Marina Kasım'da 412.000 ₺ yaptı." },
];

/** Uca bir soru: modele giden mesajlar ve araç bağlamının konuşması. `tutucu`: isteğin tutucusu (oturumun yazdığı) */
async function sor(tutucu: IstekTutucusu | null, govde: Record<string, unknown>) {
  const giden: AssistantParams[] = [];
  const deps = {
    enabled: () => true,
    sameOrigin: () => true,
    user: async () => ({ id: 7, role: "admin" as const }),
    status: async () => ({ state: "on" as const, usedToday: 0, cap: 60 }),
    start: async () => 1,
    finish: async () => {},
    setup: async () => ({
      client: {
        beta: {
          messages: {
            stream(p: AssistantParams, o: { signal: AbortSignal }) {
              giden.push(structuredClone(p));
              return scriptedStream(scriptedMessage({ content: [{ type: "text", text: "Tamam.", citations: null }], stop_reason: "end_turn" }), { signal: o.signal });
            },
          },
        },
      },
      // Yöneticinin istemi şube adları taşır: burada yalnız konuşma aranır
      system: "istem",
      tools: [],
      toolCtx: { base: "", now: new Date(Date.UTC(2027, 0, 1, 9)) },
      context: "Bugün 1 Ocak 2027.",
      scoped: <T>(fn: () => Promise<T>) => fn(),
    }),
  } as unknown as AssistantDeps;
  const istek = async () => {
    const res = await handleAssistantPost(new Request("http://panel.test/api/asistan", { method: "POST", body: JSON.stringify({ message: "Peki Tuzla?", ...govde }) }), deps);
    assert.equal(res.status, 200);
    const r = eventReader();
    return [...r.push(await res.text()), ...r.end()];
  };
  const olaylar = await (tutucu ? kisiDeposu.run(tutucu, istek) : istek());
  assert.equal(olaylar.at(-1)?.type, "done");
  assert.equal(giden.length, 1);
  return JSON.stringify(giden[0]);
}

test("uç: sınırlı yöneticinin geçmişi yalnız bugünkü kapsamının imzasıyla modele gider; imzasız ya da eski kapsamın geçmişi düşer, soru yanıtlanır", async () => {
  const kisi = { kisi: TUZLA };
  assert.match(await sor(kisi, { history: GECMIS, kapsam: kapsamImzasi(TUZLA) }), /412\.000/, "olumlu denetim");
  for (const kapsam of [undefined, kapsamImzasi(IKI), kapsamImzasi(sinirli(["tuzla"], true)), "", "x".repeat(50_000)]) {
    const giden = await sor(kisi, { history: GECMIS, ...(kapsam === undefined ? {} : { kapsam }) });
    assert.doesNotMatch(giden, /412\.000|Marina/, String(kapsam).slice(0, 40));
    assert.match(giden, /Peki Tuzla\?/);
  }
  // Oturumu okunmamış istek: kim olduğu bilinmiyor, geçmiş gitmez
  assert.doesNotMatch(await sor({}, { history: GECMIS, kapsam: kapsamImzasi(TUZLA) }), /412\.000/);
});

test("uç: asıl yöneticinin ve müdürün modele giden isteği bayt bayt aynı: geçmişi imzasız gider, eski sekmenin imzasına bakılmaz", async () => {
  const bugun = await sor(null, { history: GECMIS });
  assert.match(bugun, /412\.000/);
  assert.equal(await sor({ okundu: true }, { history: GECMIS }), bugun);
  assert.equal(await sor({ okundu: true }, { history: GECMIS, kapsam: kapsamImzasi(TUZLA) }), bugun);
});

test("ekran: kapsam kapıdan gelir, anahtarların hepsi ve istek ondan; kapsam değişince pencere yeniden kurulur", () => {
  const kapi = readFileSync("src/components/panel/assistant/assistant-gate.tsx", "utf8");
  const pencere = readFileSync("src/components/panel/assistant/panel-assistant.tsx", "utf8");
  const cizimler = kapi.match(/<PanelAssistant [^>]*>/g) ?? [];
  assert.equal(cizimler.length, 2);
  for (const c of cizimler) assert.match(c, /key=\{kapsam\}.* kapsam=\{kapsam\}/);
  assert.match(kapi, /const kapsam = kapsamImzasi\(user\);/);
  // Kişinin kimliği yalnız sahibin yapımında: bütün anahtarlar `userId`den (gecmisSahibi) türer
  assert.match(pencere, /const userId = gecmisSahibi\(kisiId, kapsam\);/);
  assert.equal(pencere.match(/\bkisiId\b/g)?.length, 2);
  assert.doesNotMatch(pencere, /lafm\.asistan/);
  assert.match(pencere, /\.\.\.\(kapsam \? \{ kapsam \} : \{\}\)/);
});
