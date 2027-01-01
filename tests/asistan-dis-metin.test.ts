// Dış metin izi (docs/ASISTAN-ISLEMLER.md § 1.3a; src/lib/assistant/dis-metin.ts): uç, yanıtta ve geçmişinde dış metin okunup
// okunmadığını araçların bağlamında taşır, akışın sonunda tarayıcıya söyler. Sahte modelle gerçek uç ve döngü.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { z } from "zod";

import { cardResult, type OpToolContext } from "../src/server/ai/assistant/op-tools";
import type { OpCard } from "../src/lib/assistant/ops";
import { assistantRequest, eventReader, takipIletisi, type ChatMessage } from "../src/lib/assistant/protocol";
import { restoreMessages } from "../src/lib/assistant/reply";
import type { SormaSinifi } from "../src/lib/assistant/sorma-sinifi";
import { handleAssistantPost, type AssistantDeps } from "../src/server/ai/assistant/handler";
import type { AssistantParams } from "../src/server/ai/assistant/loop";
import { MANAGER_PROMPT, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";
import { scriptedStream } from "../src/server/ai/assistant/scripted";
import type { AssistantTool } from "../src/server/ai/assistant/tool-adapter";
import { cagriMesaji, metinMesaji } from "./helpers/asistan-senaryo-oynat";

/** Modelin turları (araç adları) oynatılır; her araç çalışırken bağlamın izini yazar */
async function sor(turlar: string[][], govde: Record<string, unknown> = {}, over: Partial<AssistantDeps> = {}) {
  const izler: [string, boolean | undefined][] = [];
  const takipler: (true | undefined)[] = [];
  const arac = (name: string): AssistantTool => ({
    name,
    title: name,
    label: name,
    kapsam: "sube",
    description: name,
    inputSchema: z.object({}).strict(),
    run: async (_a, ctx) => {
      izler.push([name, (ctx as OpToolContext).disMetin?.okundu]);
      takipler.push((ctx as OpToolContext).takip);
      return {};
    },
  });
  const sira = [...turlar];
  let istek = 0;
  const client = {
    beta: {
      messages: {
        stream(_p: AssistantParams, o: { signal: AbortSignal }) {
          const tur = sira.shift();
          return scriptedStream(tur ? cagriMesaji(tur.map((a) => ({ arac: a, girdi: {} })), ++istek) : metinMesaji("Tamam."), { signal: o.signal });
        },
      },
    },
  };
  const res = await handleAssistantPost(new Request("http://panel.test/api/asistan", { method: "POST", body: JSON.stringify({ message: "Merhaba", ...govde }) }), {
    enabled: () => true,
    sameOrigin: () => true,
    user: async () => ({ id: 7, role: "admin" }),
    status: async () => ({ state: "on", usedToday: 0, cap: 60 }),
    start: async () => 1,
    finish: async () => {},
    setup: async () => ({ client, tools: [...new Set(turlar.flat())].map(arac), toolCtx: { base: "", now: new Date() }, context: "", scoped: (fn) => fn() }),
    ...over,
  });
  assert.equal(res.status, 200);
  const r = eventReader();
  const olaylar = [...r.push(await res.text()), ...r.end()];
  const son = olaylar.at(-1);
  assert.equal(son?.type, "done");
  return { izler, temiz: son.type === "done" ? son.temiz : undefined, takipler };
}

const GECMIS = [
  { role: "user", text: "Kaç hatırlatıcı var?" },
  { role: "assistant", text: "Üç." },
];

test("dış metin okuyan araç çalışmadıysa yanıt temizdir; çalıştıysa aynı turdaki ve sonraki kart kirlidir", async () => {
  assert.deepEqual(await sor([]), { izler: [], temiz: true, takipler: [] });
  assert.deepEqual(await sor([["hatirlatici_ekle"]]), { izler: [["hatirlatici_ekle", false]], temiz: true, takipler: [undefined] });
  assert.deepEqual(await sor([["odemeler"], ["hatirlatici_ekle"]]), { izler: [["odemeler", true], ["hatirlatici_ekle", true]], temiz: undefined, takipler: [undefined, undefined] });
  const ayni = await sor([["hatirlatici_ekle", "odemeler"]]);
  assert.deepEqual(ayni.izler, [["hatirlatici_ekle", true], ["odemeler", true]], "aynı turda çağrıldıysa sıra önemsiz");
});

test("faturalı işin kendi kartı temizdir, sonucu sonraki turu kirletir", async () => {
  const r = await sor([["fatura_vadesi_ertele"], ["hatirlatici_ekle"]]);
  assert.deepEqual([r.izler, r.temiz], [[["fatura_vadesi_ertele", false], ["hatirlatici_ekle", true]], undefined]);
});

test("asistanın önerdiği cümle: düğmeden, öneriyle başlayan sorunun yanıtından ve sekmeden gelen işaret araçlara taşınır", async () => {
  assert.deepEqual((await sor([["hatirlatici_ekle"]], { takip: true })).takipler, [true]);
  assert.deepEqual((await sor([["hatirlatici_ekle"]])).takipler, [undefined]);
  assert.equal(assistantRequest.safeParse({ message: "x", takip: false }).success, false);

  const soru = { role: "assistant", text: "", question: { text: "Hangisi?", options: [] } } as unknown as ChatMessage;
  const oneri: ChatMessage = { role: "user", text: "Latteyi kapat", takip: true };
  assert.equal(takipIletisi([], true), true);
  assert.equal(takipIletisi([], false), false);
  assert.equal(takipIletisi([oneri, soru], false), true, "öneriyle başlayan işin sorusu");
  assert.equal(takipIletisi([{ role: "user", text: "Latteyi kapat" }, soru], false), false);
  assert.equal(takipIletisi([oneri, { role: "assistant", text: "Kapandı." }], false), false, "öneriden sonra kişinin kendi sözü");
  assert.equal(restoreMessages([oneri, { role: "assistant", text: "Kapandı." }])[0].takip, true);
});

test("geçmiş yalnız işaretiyle temizdir; uzun ileti ve fiş baştan kirlidir", async () => {
  const iz = async (govde: Record<string, unknown>, over?: Partial<AssistantDeps>) => {
    const r = await sor([["hatirlatici_ekle"]], govde, over);
    return [r.izler[0][1], r.temiz];
  };
  assert.deepEqual(await iz({ history: GECMIS }), [true, undefined], "eski sekme işareti göndermez");
  assert.deepEqual(await iz({ history: GECMIS, gecmisTemiz: true }), [false, true]);
  assert.deepEqual(await iz({ gecmisTemiz: true, message: `Şunu ekle: ${"uzun ".repeat(80)}` }), [true, undefined]);
  assert.deepEqual(await iz({ gecmisTemiz: true, history: [{ role: "user", text: "uzun ".repeat(80) }, GECMIS[1]] }), [true, undefined]);
  assert.deepEqual(await iz({ photo: { id: 3 } }, { receipt: async () => ({ ok: true, text: "<fis_fotografi>…</fis_fotografi>" }) }), [true, undefined]);
});

test("modele dönen durum sınıfa göredir; hiçbiri işin yapıldığını söylemez", () => {
  const durum = (sinif?: SormaSinifi) =>
    String(cardResult({ id: "x", tool: "hatirlatici_ekle", title: "Kart", subject: "a", branch: "Marina", day: "", lines: [], effects: [], undo: "", undoable: true, warnings: [], note: null, expiresAt: "", sinif } as OpCard).durum);
  assert.match(durum("hemen"), /kendiliğinden uygulanıyor; sonucu burada bilinmiyor/);
  assert.match(durum("ikiKez"), /iki onay bekliyor.*hiçbir şey değişmedi/);
  // İki rolün istemi de üç durumu anlatır: müdürün de söyleyince yapılan işi var
  for (const [rol, istem] of [["yönetici", SYSTEM_PROMPT], ["müdür", MANAGER_PROMPT]] as const) {
    for (const d of ["kendiliğinden uygulanıyor", "onay bekliyor", "iki onay bekliyor"]) assert.ok(istem.includes(`- "${d}"`), `${rol}: ${d}`);
  }
  for (const s of ["birKez", undefined] as const) assert.match(durum(s), /^onay bekliyor; henüz hiçbir şey değişmedi$/);
  for (const s of ["hemen", "birKez", "ikiKez", undefined] as const) assert.doesNotMatch(durum(s), /yapıldı|tamamlandı/);
});

test("izi taşımayan bağlam okunmuş sayılır: kart yalnız açıkça temiz yanıtta temizdir", () => {
  const src = readFileSync(join(process.cwd(), "src/server/ai/assistant/tools.ts"), "utf8");
  assert.match(src, /planOp\(ctx\.user, name, input, \{[^}]*temiz: ctx\.disMetin\?\.okundu === false,/);
  assert.match(src, /planOp\(ctx\.user, name, input, \{[^}]*takip: ctx\.takip/);
});
