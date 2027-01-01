import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { assistantEnabled } from "@/lib/assistant/protocol";
import { ALL_BRANCHES } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { todayTR } from "@/lib/reminders";
import { adminLevel } from "@/lib/roles";
import { getCurrentUser } from "@/server/auth/dal";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { chatReceiptBlock } from "@/server/assistant-ops/receipt";
import { memoryBlockFor } from "@/server/asistan-hafiza";
import { sesKoprusu } from "@/server/asistan-ses/kopru";
import { withBranchScope } from "@/server/branch-scope";
import { istekDili } from "@/server/dil";
import { ekranKapsami } from "@/server/ekran-kapsami";
import { sameOrigin } from "@/server/same-origin";

import { assistantClient, assistantStatus, finishAssistantCall, startAssistantCall } from "../claude";
import { HAFIZA_TOOL } from "./hafiza-tool";
import type { AssistantDeps } from "./handler";
import { contextBlock, sistemIstemi } from "./prompt";
import { ASSISTANT_TOOLS, MANAGER_TOOLS } from "./tools";

/*
 * Panel asistanının gerçek bağımlılıkları (uç: src/app/api/asistan/route.ts; kurallar handler.ts'te). Araçlar AÇIK
 * EKRANIN şubesiyle okur (Claude bağlantısında istek şube seçmez, "Tümü"dür; asistan yöneticinin ekranda gördüğü şubeyi
 * görür): tarayıcı soruyla birlikte ekranın çizildiği şubeyi gönderir (`page.branch`; panelin seçicisiyle aynı, kabuğun
 * çiziminden). Çerez sekmeler arasında ortaktır: başka sekmede seçici değişse de bu sekmenin ekranı neyse asistan onu
 * okur. Şube gelmezse, tanınmıyorsa ya da kapalıysa çerezdeki seçim. Kapsam istekte bir kez çözülür, bütün araç
 * turları ve işlem kartlarının planı withBranchScope içinde çalışır. "Bugün" iş günüdür (05:00'te döner; businessDate).
 * Araçların bağlantıları göreli (/panel/...) kurulur: asistan panelin içinde. Sohbete eklenen fişin okuması da aynı
 * şubenin parasıyla (`ekranKapsami`, src/server/ekran-kapsami.ts; "Tümü"de ana para birimi).
 */

// dil-sabit: model okur
const SES_BAGLAMI =
  "Bu istek sesli asistandan geldi: son ileti kişinin konuşmasının dökümüdür, yanlış yazılmış sözcük olabilir. Yanıtın ekrana yazılır, sesle okunmaz: en çok üç kısa cümle. İstek bir işse kartını aç. Maaş, ücret ve vardiya kartı sesle açılmaz: ekranından yapılacağını söyle.";

export const liveAssistantDeps: AssistantDeps = {
  enabled: () => assistantEnabled(),
  sameOrigin,
  dil: istekDili,
  user: async () => {
    // yönetici-kapsamı: kapali panel asistanı şubelerle sınırlı yöneticiye kapalı (K12); oturum kendi tutucusuyla okunur (uç
    // kapsamlı yöneticiye kapalı, kıskaç okuması yok)
    const u = await tutucuyla(getCurrentUser);
    if (!u || kapsamliMi(u)) return null;
    // Müdür kendi şubesiyle (AS1-6; handler şubesiz müdürü reddeder); öteki roller "staff" düzeyinde reddedilir
    if (u.role === "manager") return { id: u.id, role: "manager", branchId: u.branchId ?? null };
    return { id: u.id, role: adminLevel(u.role) };
  },
  status: (userId, opts) => assistantStatus(userId, undefined, opts),
  sesIzni: sesKoprusu,
  start: (userId, opts) => startAssistantCall(userId, undefined, undefined, opts),
  finish: (callId, outcome, ms) => finishAssistantCall(callId, outcome, ms),
  receipt: async (userId, photoId, page) => {
    const { scope, branches } = await ekranKapsami(page?.branch);
    return chatReceiptBlock(userId, photoId, scope === ALL_BRANCHES ? null : (branches.find((b) => b.id === scope) ?? null), await istekDili());
  },
  setup: async (page, me, ses) => {
    // Hafıza yalnız yöneticinin (Ayarlar'ı o açar: orada görür ve siler); rolü değişenin eski kayıtları okunmaz. Sesten gelen
    // istekte ne okunur ne yazılır
    const hafiza = me?.role === "admin" && !ses ? memoryBlockFor(me.id) : null;
    // Müdürün kapsamı kilitli şubesi (branchScope ve withBranchScope müdürün kilidini uygular); araçları ve istemi kendi (AS1-6)
    const [branch, dil] = await Promise.all([ekranKapsami(page?.branch), istekDili()]);
    const manager = me?.role === "manager";
    const now = new Date();
    return {
      client: assistantClient(),
      // Yanıt soranın dilinde; bilgi tabanı ve araç sonuçları Türkçe (docs/ASISTAN.md › Yanıtın dili). Mağazanın müdüründe
      // istem kafeyi anmaz (docs/DIL.md › Panelin adı)
      system: sistemIstemi(manager ? "manager" : "admin", dil, hesapMarkasiOf(branch.branches, { branchId: me?.branchId })),
      tools: manager ? MANAGER_TOOLS : ses ? ASSISTANT_TOOLS.filter((t) => t.name !== HAFIZA_TOOL) : ASSISTANT_TOOLS,
      toolCtx: { base: "", now },
      context: [contextBlock({ today: businessDate(now), calendarDay: todayTR(now), branchLabel: branch.branches.find((b) => b.id === ses?.yalnizSube)?.name ?? branch.label }), ses ? SES_BAGLAMI : ""].filter(Boolean).join("\n"),
      memory: await hafiza,
      scoped: (fn) => withBranchScope(ses?.yalnizSube ?? branch.scope, fn),
    };
  },
};
