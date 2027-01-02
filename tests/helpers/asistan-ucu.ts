// Yazılı asistanın ucu, uçtan uca (docs/ROLLER.md › Şubelerle sınırlı yönetici): gerçek oturum çerezi, gerçek kapılar, araçlar ve akış; yalnız
// model sahte (turları sınama yazar). Uç ve düğmeler üretimdeki gibi kendi tutucusunu kurar: çağrı sınamanın tutucusundan çıkar.
// Saat durur (`ileri` ilerletir): iki kez sorulan kartın ikinci onayı birinciden saniyeler sonradır.

import { createRequire } from "node:module";
import { mock } from "node:test";

import { eq, sql } from "drizzle-orm";

import type { OnayIstegi, OpCard, OpOutcome } from "../../src/lib/assistant/ops";
import type { AssistantEvent } from "../../src/lib/assistant/protocol";
import { scriptedMessage, scriptedStream } from "../../src/server/ai/assistant/scripted";
import * as s from "../../src/server/db/schema";
import type { Kisi, Supurme } from "./panel-supurmesi";

export interface Cagri {
  name: string;
  input?: unknown;
}

export interface AracSonucu {
  ad: string;
  hata: boolean;
  metin: string;
}

type Olay<T extends AssistantEvent["type"]> = Extract<AssistantEvent, { type: T }>;

export interface UcYaniti {
  status: number;
  /** Uç akış açmadıysa JSON gövdesi */
  govde: Record<string, unknown> | null;
  olaylar: AssistantEvent[];
  /** Modele giden istekler, sırayla */
  istekler: { system: { text: string }[]; messages: { content: unknown }[]; tools?: { name: string }[] }[];
  /** Modele dönen araç sonuçları (son turunkiler modele gitmediyse yok) */
  sonuclar: AracSonucu[];
  konsol: string;
}

type Ek = Record<string, unknown>;

export const ADRES = "https://panel.ornek.com/api/asistan";

/** Süpürmenin veritabanıyla uç; `kapat` saati geri verir (veritabanını süpürme kapatır) */
export async function asistanUcu(k: Supurme) {
  const require = createRequire(import.meta.url);
  const p = require.resolve("next/server");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...require("next/server"), connection: async () => {}, after: () => {} } } as unknown as NodeJS.Module;
  const eskiAnahtar = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "sahte-anahtar-istek-gitmez";
  const simdi = Date.now();
  mock.timers.enable({ apis: ["Date"], now: simdi });
  const { handleAssistantGet, handleAssistantPost } = await import("../../src/server/ai/assistant/handler");
  const { liveAssistantDeps } = await import("../../src/server/ai/assistant/service");
  const dugme = await import("../../src/server/actions/assistant-ops");

  const disarida = <T>(is: () => Promise<T>) => k.tutucu.kisiDeposu.exit(is);
  const istek = (govde: unknown) => new Request(ADRES, { method: "POST", headers: { origin: "https://panel.ornek.com", host: "panel.ornek.com", "content-type": "application/json" }, body: JSON.stringify(govde) });

  /** Uçtan soru. `turlar`: modelin araç çağrıları, tur tur; bitince "Tamam." der. `arada(n)`: n. istek modele gitmeden önce */
  const sor = async (turlar: readonly Cagri[][], ek: Ek = {}, arada?: (n: number) => Promise<unknown>): Promise<UcYaniti> => {
    const istekler: UcYaniti["istekler"] = [];
    const client = {
      beta: {
        messages: {
          stream: (params: unknown, o: { signal: AbortSignal }) => {
            const n = istekler.length;
            istekler.push(JSON.parse(JSON.stringify(params)));
            const tur = turlar[n];
            const akis = scriptedStream(
              tur
                ? scriptedMessage({ content: tur.map((c, i) => ({ type: "tool_use", id: `c${n}_${i}`, name: c.name, input: c.input ?? {} })) as never, stop_reason: "tool_use" })
                : scriptedMessage({ content: [{ type: "text", text: "Tamam.", citations: null }] as never, stop_reason: "end_turn" }),
              { signal: o.signal },
            );
            if (!arada) return akis;
            return {
              request_id: "deneme",
              async *[Symbol.asyncIterator]() {
                await arada(n);
                yield* akis;
              },
              finalMessage: () => akis.finalMessage(),
            };
          },
        },
      },
    };
    const POST = k.tutucu.kapsamliRota((r: Request) => handleAssistantPost(r, { ...liveAssistantDeps, setup: async (...a) => ({ ...(await liveAssistantDeps.setup(...a)), client: client as never }) }));
    const konsol: string[] = [];
    const eski = { warn: console.warn, error: console.error };
    for (const t of ["warn", "error"] as const) console[t] = (...a: unknown[]) => void konsol.push(a.map((x) => (x instanceof Error ? String(x.stack) : typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    try {
      const res = await disarida(() => POST(istek({ message: "Dün nasıldı?", history: [], ...ek })));
      const metin = await res.text();
      const akti = (res.headers.get("content-type") ?? "").includes("ndjson");
      const ad = new Map<string, string>(turlar.flatMap((t, n) => t.map((c, i) => [`c${n}_${i}`, c.name] as const)));
      type Blok = { type: string; tool_use_id: string; is_error?: boolean; content: unknown };
      const bloklar = (istekler.at(-1)?.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? (m.content as Blok[]) : [])).filter((b) => b.type === "tool_result");
      return {
        status: res.status,
        govde: akti ? null : JSON.parse(metin),
        olaylar: akti ? metin.split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [],
        istekler,
        sonuclar: bloklar.map((b) => ({ ad: ad.get(b.tool_use_id)!, hata: b.is_error === true, metin: String(b.content) })),
        konsol: konsol.join("\n"),
      };
    } finally {
      Object.assign(console, eski);
    }
  };

  const ileri = (ms: number) => mock.timers.setTime(simdi + ms);
  /** Kartın düğmeleri (sunucu eylemi); iki kez sorulan kartta `onayla` ikisine de basar */
  const dugmeler = {
    oku: (id: string): Promise<OpOutcome> => disarida(() => dugme.readAssistantOp(id)),
    vazgec: (id: string): Promise<OpOutcome> => disarida(() => dugme.cancelAssistantOp(id)),
    geriAl: (id: string): Promise<OpOutcome> => disarida(() => dugme.undoAssistantOp(id, true)),
    bas: (id: string, istegi: OnayIstegi = {}): Promise<OpOutcome> => disarida(() => dugme.confirmAssistantOp(id, [], istegi)),
    onayla: async (id: string): Promise<OpOutcome> => {
      const ilk = await dugmeler.bas(id);
      if (!ilk.ikinci) return ilk;
      ileri(8_000);
      try {
        return await dugmeler.bas(id, { anahtar: ilk.ikinci.anahtar });
      } finally {
        ileri(0);
      }
    },
  };

  /** Hesabın kapsamı: null bütün şubeler. `surum`: hesabın oturumları da düşer (konsoldan değişen kapsam gibi) */
  const kapsam = (kisi: Kisi, subeler: readonly string[] | null, surum = false) =>
    k.db.transaction(async (tx) => {
      await tx.update(s.users).set({ branchScoped: subeler !== null, ...(surum ? { sessionVersion: sql`${s.users.sessionVersion} + 1` } : {}) }).where(eq(s.users.id, k.ids[kisi]));
      await tx.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, k.ids[kisi]));
      if (subeler) await tx.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: k.ids[kisi], branchId })));
    });

  return {
    sor,
    kapsam,
    /** GET: pencerenin açılışta sorduğu durum */
    durum: () => disarida(() => k.tutucu.kapsamliRota(() => handleAssistantGet(liveAssistantDeps))()),
    /** Kişinin oturumuyla soru */
    kisi: (kisi: Kisi, turlar: readonly Cagri[][], o: { cerez?: string; ek?: Ek; arada?: (n: number) => Promise<unknown> } = {}) => k.kisiyle(kisi, { cerez: o.cerez ?? null }, () => sor(turlar, o.ek, o.arada)),
    dugmeler,
    kapat: () => {
      mock.timers.reset();
      if (eskiAnahtar === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = eskiAnahtar;
    },
  };
}

export type AsistanUcu = Awaited<ReturnType<typeof asistanUcu>>;

/** Yanıtın tek kartı; yoksa undefined */
export const kartOf = (y: UcYaniti): OpCard | undefined => y.olaylar.find((e): e is Olay<"card"> => e.type === "card")?.card;
/** Akışı bitiren olay */
export const sonOlay = (y: UcYaniti): AssistantEvent | undefined => y.olaylar.at(-1);
