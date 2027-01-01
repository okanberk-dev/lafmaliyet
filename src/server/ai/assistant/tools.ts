import "server-only";

import { ToolInputError } from "@/lib/mcp/answers/common";
import { rememberMemory } from "@/server/asistan-hafiza";
import { planOp, planSteps } from "@/server/assistant-ops/plan";
import { assistantReads } from "@/server/assistant-reads";
import { currentBranchScope } from "@/server/branch-scope";
import { TOOLS, type ToolDef } from "@/server/mcp/tools";
import { unlinkedProducts } from "@/server/parasut/sync";

import type { OpToolDeps } from "./op-tools";
import { allAssistantTools, managerAssistantTools } from "./tool-defs";

/** Kart planı: seçili şubeyle (müdürde kilitli şubesi; plan.ts kütüğü de ona daraltır) */
const plan: OpToolDeps["plan"] = async (name, input, ctx) => {
  if (!ctx.user) throw new ToolInputError("Oturum bulunamadı.");
  return planOp(ctx.user, name, input, { scope: await currentBranchScope(), now: ctx.now, signal: ctx.signal, turns: ctx.turns, temiz: ctx.disMetin?.okundu === false, takip: ctx.takip, dil: ctx.dil, kanal: ctx.kanal, yalnizSube: ctx.yalnizSube });
};

/*
 * Panel asistanının araçları gerçek okuyucularla (liste ve kurallar src/server/ai/assistant/tool-defs.ts, read-tools.ts
 * ve op-tools.ts'te). Buradaki her @/server içe aktarımı tests/panel-asistani.test.ts'teki izin listesinde: okuyan
 * işlevler (AsilPOS ve operasyon okuyucuları src/server/assistant-reads; kendi izin listesi tests/asistan-okuma.test.ts),
 * kişinin hafızasının yazıcısı (rememberMemory: yalnız `assistant_prefs`, yalnız soranın kendi satırları) ve işlem kartının
 * planı (planOp: önizler, plan satırı yazar; hiçbir eylem çağırmaz). Plan uçta seçili şubeyle (withBranchScope) çalışır.
 */
export const ASSISTANT_TOOLS = allAssistantTools(TOOLS as unknown as readonly ToolDef[], {
  // Bekleyen ürünler seçili şubenin ve işletme genelinin faturalarından (Paraşüt ekranıyla aynı; şube ayrımı)
  unlinked: async (limit) => unlinkedProducts(limit, await currentBranchScope()),
  ...assistantReads,
  plan,
  // Çok adımlı plan (AS1-4): her adım tek kartın önizlemesinden; plan ve adım satırları yazılır, hiçbir eylem çağrılmaz
  planSteps: async (input, ctx) => {
    if (!ctx.user) throw new ToolInputError("Oturum bulunamadı.");
    return planSteps(ctx.user, input, { scope: await currentBranchScope(), now: ctx.now, signal: ctx.signal, turns: ctx.turns, dil: ctx.dil, kanal: ctx.kanal, yalnizSube: ctx.yalnizSube });
  },
  // Hafıza: ne zaman ve neyin yazılacağını hafiza-tool.ts denetler
  remember: (userId, key, value, opts) => rememberMemory(userId, key, value, opts),
});

/**
 * Müdürün araçları (AS1-6): stok okumaları (stockAccess oturumdaki gerçek rolden) ve müdüre açık işlem araçları. Plan aynı
 * işlevle; müdürün kartı yalnız kendi şubesinde (plan.ts)
 */
export const MANAGER_TOOLS = managerAssistantTools({ ...assistantReads, plan });
