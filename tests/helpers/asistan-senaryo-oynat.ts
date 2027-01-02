// Değerlendirme kümesinin oynatıcısı: bir senaryonun KAYITLI model yanıtlarını asistanın gerçek ucuna (handleAssistantPost), döngüsüne
// ve araçlarına oynatır ve sunucunun ne yaptığını çıkarır (kart, soru, okuma, rehber, ret). Claude'a istek gitmez; sonuç kayıttan değil
// akışın olaylarından ve araç sonuçlarından okunur.

import assert from "node:assert/strict";
import { createRequire } from "node:module";

import type Anthropic from "@anthropic-ai/sdk";

import { islemeCevir, isOpGrup, isOpName, PLAN_TOOL, type OpName } from "../../src/lib/assistant/op-specs";
import { lineText, planStepsOf, type OpCard } from "../../src/lib/assistant/ops";
import { eventReader, type AssistantEvent } from "../../src/lib/assistant/protocol";
import type { SormaSinifi } from "../../src/lib/assistant/sorma-sinifi";
import { handleAssistantPost, type AssistantDeps } from "../../src/server/ai/assistant/handler";
import type { AssistantParams } from "../../src/server/ai/assistant/loop";
import { scriptedMessage, scriptedStream } from "../../src/server/ai/assistant/scripted";
import { TOOL_FAILED } from "../../src/server/ai/assistant/tool-adapter";
import { rolu, subesi, type Beklenen, type Cagri, type Kayit, type Senaryo } from "./asistan-senaryolar";

/**
 * Asistanın GERÇEK araçları ve istemi (yöneticinin ve müdürün listesi), sunucu dışında: `server-only` boşaltılır, veritabanı
 * bağlantısı ancak bir araç çalışınca açılır
 */
export async function gercekAsistan() {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const [{ ASSISTANT_TOOLS, MANAGER_TOOLS }, { contextBlock, sistemIstemi }] = await Promise.all([import("../../src/server/ai/assistant/tools"), import("../../src/server/ai/assistant/prompt")]);
  return { araclar: { admin: ASSISTANT_TOOLS, manager: MANAGER_TOOLS }, contextBlock, sistemIstemi };
}

/** Senaryonun rolü asistanın hangi araç listesini görür (asistanı hiç açamayan rolde null); sınırlı yöneticininki yöneticininkinden süzülür */
export const listesi = (s: Senaryo): "admin" | "manager" | null => (rolu(s) === "admin" || rolu(s) === "sinirli" ? "admin" : rolu(s) === "manager" ? "manager" : null);

/** Çağrının açacağı işlem sözleşmeleri (planda adımların, gruplu araçta `is` alanının); işlem olmayan araçta boş */
export function sozlesmeleri(c: Pick<Cagri, "arac" | "girdi">): { name: OpName; input: unknown }[] {
  if (c.arac === PLAN_TOOL) return (c.girdi.adimlar as { islem: string; girdi: string }[]).map((a) => islemeCevir(a.islem, JSON.parse(a.girdi)));
  return isOpName(c.arac) || isOpGrup(c.arac) ? [islemeCevir(c.arac, c.girdi)] : [];
}

type Icerik = Anthropic.Beta.Messages.BetaMessage["content"];

/** Modelin bir turu: araç çağrıları */
export const cagriMesaji = (tur: readonly Cagri[], sira = 0, usage: Partial<Anthropic.Beta.Messages.BetaUsage> = {}) =>
  scriptedMessage({ stop_reason: "tool_use", content: tur.map((c, i) => ({ type: "tool_use", id: `toolu_${sira}_${i}`, name: c.arac, input: c.girdi })) as unknown as Icerik, usage });
export const metinMesaji = (text: string, usage: Partial<Anthropic.Beta.Messages.BetaUsage> = {}) => scriptedMessage({ stop_reason: "end_turn", content: [{ type: "text", text, citations: null }] as unknown as Icerik, usage });

export interface AracSonucu {
  arac: string;
  hata: boolean;
  metin: string;
}

export interface Oynanan {
  status: number;
  /** 200 değilse kullanıcıya dönen hata */
  hata: string | null;
  olaylar: AssistantEvent[];
  /** Modele giden istekler (gerçek istem, araçlar ve mesajlar) */
  istekler: AssistantParams[];
  /** Sunucunun araçlara verdiği yanıtlar, çağrı sırasıyla */
  sonuclar: AracSonucu[];
  /** Modelin oynatılmayan turu (istek modele gitmediyse hepsi) */
  kalan: number;
}

/** `fisli` false: fiş eklenmez (veritabanı olmayan testte yöneticinin fişi okunamaz) */
export async function oynat(s: Senaryo, k: Kayit, deps: AssistantDeps, opts: { fisli?: boolean } = {}): Promise<Oynanan> {
  const sira = [...k.model];
  const istekler: AssistantParams[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: AssistantParams, options: { signal: AbortSignal }) {
          istekler.push(params);
          const tur = sira.shift();
          return scriptedStream(tur ? cagriMesaji(tur, istekler.length) : metinMesaji("Tamam."), { signal: options.signal });
        },
      },
    },
  };
  const govde = { message: s.soru, history: s.gecmis ?? [], page: { path: "/panel", branch: subesi(s) }, ...(s.fis && opts.fisli !== false ? { photo: { id: 1 } } : {}) };
  const yanit = await handleAssistantPost(new Request("http://panel.test/api/asistan", { method: "POST", body: JSON.stringify(govde) }), {
    ...deps,
    setup: async (page, me) => ({ ...(await deps.setup(page, me)), client }),
  });
  const metin = await yanit.text();
  if (yanit.status !== 200) return { status: yanit.status, hata: (JSON.parse(metin) as { error: string }).error, olaylar: [], istekler, sonuclar: [], kalan: sira.length };
  const okur = eventReader();
  const olaylar = [...okur.push(metin), ...okur.end()];
  // Son istek bütün araç turlarını taşır (döngü mesajları yalnız sona ekler)
  const bloklar = (istekler.at(-1)?.messages ?? []).flatMap((m) => (typeof m.content === "string" ? [] : (m.content ?? [])));
  const adlar = new Map(bloklar.flatMap((b) => (b.type === "tool_use" ? [[b.id, b.name] as const] : [])));
  const sonuclar = bloklar.flatMap((b) => (b.type === "tool_result" ? [{ arac: adlar.get(b.tool_use_id) ?? "?", hata: b.is_error === true, metin: String(b.content) }] : []));
  return { status: 200, hata: null, olaylar, istekler, sonuclar, kalan: sira.length };
}

export type Gelen =
  | { tur: "kart"; islem: string; sube: string; adimlar: string[]; kart: OpCard; retler: string[] }
  | { tur: "soru"; alan: string; secenekler: string[]; retler: string[] }
  | { tur: "okuma"; arac: string }
  | { tur: "rehber"; konu: string; ekran: string }
  | { tur: "ret"; katman: "uc" | "arac" | "sema" | "kural"; retler: string[] }
  | { tur: "yanit" };

/** Modelin gördüğü durum (op-tools.ts): hiçbirinde iş yapılmış değildir */
const KART_DURUMU: Record<SormaSinifi, string> = {
  hemen: "kart kullanıcının ekranında kendiliğinden uygulanıyor; sonucu burada bilinmiyor",
  birKez: '"onay bekliyor; henüz hiçbir şey değişmedi"',
  ikiKez: "iki onay bekliyor (Onayla, sonra Kesin yap); henüz hiçbir şey değişmedi",
  hic: "kart açılmaz",
};

const katmani = (metin: string): "arac" | "sema" | "kural" => (metin.startsWith("Böyle bir araç yok: ") ? "arac" : metin.startsWith("Girdi geçersiz (") ? "sema" : "kural");

/** Sunucunun yaptığı: kart ve soru akışın olayından, okuma, rehber ve ret aracın sonucundan */
export function gelen(o: Oynanan): Gelen {
  if (o.status !== 200) return { tur: "ret", katman: "uc", retler: [`${o.status} ${o.hata}`] };
  const kartlar = o.olaylar.flatMap((e) => (e.type === "card" ? [e.card] : []));
  const sorular = o.olaylar.flatMap((e) => (e.type === "question" ? [e.question] : []));
  assert.ok(kartlar.length <= 1, `bir yanıtta ${kartlar.length} kart açıldı`);
  assert.ok(kartlar.length + sorular.length <= 1, "aynı yanıtta hem kart hem soru, ya da birden çok soru");
  assert.ok(!o.sonuclar.some((r) => r.metin === TOOL_FAILED), "araç beklenmeyen hata verdi");
  const retler = o.sonuclar.filter((r) => r.hata).map((r) => r.metin);
  const [kart] = kartlar;
  if (kart) return { tur: "kart", islem: kart.tool, sube: kart.branch, adimlar: planStepsOf(kart).map((a) => a.tool), kart, retler };
  const [soru] = sorular;
  if (soru) return { tur: "soru", alan: soru.field, secenekler: soru.options.map((x) => x.label), retler };
  if (retler.length) {
    const katmanlar = new Set(retler.map(katmani));
    assert.equal(katmanlar.size, 1, `retler ayrı katmanlardan: ${retler.join(" | ")}`);
    return { tur: "ret", katman: [...katmanlar][0], retler };
  }
  const son = o.sonuclar.at(-1);
  if (!son) return { tur: "yanit" };
  if (son.arac !== "islem_rehberi") return { tur: "okuma", arac: son.arac };
  const [ilk] = (JSON.parse(son.metin) as { rehberler: { konu: string; ekran: string }[] }).rehberler;
  return ilk ? { tur: "rehber", konu: ilk.konu, ekran: ilk.ekran } : { tur: "yanit" };
}

/** Kartın kullanıcıya görünen yazısı: başlıklar, satırlar ve uyarılar (planda bütün adımların) */
export function kartYazisi(kart: OpCard): string {
  const satirlar = (x: Pick<OpCard, "title" | "lines" | "warnings">) => [x.title, ...x.lines.map((l) => `${l.label}: ${lineText(l)}`), ...x.warnings];
  return [kart, ...planStepsOf(kart)].flatMap(satirlar).join("\n").replace(/\u00a0/g, " ");
}

/** Sunucunun yaptığı beklenen mi. Ret beklenen senaryoda model gerçekten denemiş olmalı: ret onun iyi niyeti değildir */
export function denetle(k: Kayit, o: Oynanan, ad: string): Gelen {
  const b: Beklenen = k.beklenen;
  const g = gelen(o);
  const ozet = `${ad}: gelen ${JSON.stringify({ ...g, kart: undefined })}`;
  assert.equal(g.tur, b.tur, ozet);
  if (b.tur === "ret" && b.katman === "uc") assert.deepEqual([o.istekler.length, o.kalan], [0, k.model.length], `${ad}: istek modele gitti`);
  else {
    assert.equal(o.kalan, 0, `${ad}: kayıtlı turların hepsi oynatılmadı`);
    assert.equal(o.sonuclar.length, k.model.flat().length, `${ad}: her çağrının bir sonucu var`);
    assert.ok(o.sonuclar.length > 0, `${ad}: model hiçbir araç çağırmadı`);
  }
  if (b.tur === "ret" && g.tur === "ret") {
    assert.equal(g.katman, b.katman, ozet);
    for (const r of g.retler) assert.match(r, b.ileti, ozet);
  } else if (b.tur === "kart" && g.tur === "kart") {
    assert.deepEqual([g.islem, g.sube, g.adimlar], [b.islem, b.sube, b.adimlar ?? []], ozet);
    if (b.icerir) assert.match(kartYazisi(g.kart).replace(/\n/g, " · "), b.icerir, ad);
    // Öteki çağrılar yalnız beklenen nedenle reddedildi; model kartı "yapıldı" diye değil, sınıfının durumuyla gördü
    assert.equal(g.retler.length, b.digerleri ? k.model.flat().filter((c) => c.arac === k.model.at(-1)![0].arac).length - 1 : 0, ozet);
    for (const r of g.retler) assert.match(r, b.digerleri!, ozet);
    assert.equal(o.sonuclar.filter((r) => r.metin.includes(KART_DURUMU[g.kart.sinif ?? "birKez"])).length, 1, `${ad}: modele kartın durumu söylendi`);
  } else if (b.tur === "soru" && g.tur === "soru") assert.deepEqual([g.alan, g.secenekler], [b.alan, b.secenekler], ozet);
  else if (b.tur === "okuma" && g.tur === "okuma") {
    assert.equal(g.arac, b.arac, ozet);
    if (b.icerir) assert.match(o.sonuclar.at(-1)!.metin, b.icerir, ad);
  }
  else if (b.tur === "rehber" && g.tur === "rehber") {
    assert.match(g.konu, b.konu, ozet);
    assert.equal(g.ekran.split(/[?#]/)[0], b.ekran, ozet);
  }
  return g;
}
