import "server-only";

import type { AssistantPage } from "@/lib/assistant/page-context";

import { kopruIzni } from "./islem";
import { islemDeps } from "./islem-varsayilan";
import { sesTavaniDolduMu } from "./tavan-varsayilan";

/** Sesten yazılı asistana giden isteğin izni, gerçek bağımlılıklarla (src/server/ai/assistant/service.ts) */
export const sesKoprusu = (me: { id: number }, oturum: string, page?: AssistantPage) => kopruIzni(me.id, oturum, page?.branch ?? null, { ...islemDeps, tavanDolduMu: sesTavaniDolduMu });
