import "server-only";

import { planOp } from "@/server/assistant-ops/plan";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db";

import { belgeDeps } from "./belge-varsayilan";
import { islemOlc, sesGorusmesi } from "./kayit";
import { ISLEM_SINIRI, type IslemDeps } from "./islem";

/*
 * Sesli asistanın iş ucunun gerçek bağımlılıkları (kurallar islem.ts). Kapının parçaları dosya ekleme ucununkiyle aynı; kart
 * planOp'la hazırlanır. Ajanın sunucu araçlarının bağımlılıklarından (varsayilan.ts) AYRI dosya: oradan onay kartına
 * yol yoktur (test kilitler).
 */

const { env, ayar, sameOrigin, oturum, kullanici, subeler, ekranSubesi, dil } = belgeDeps;

export const islemDeps: IslemDeps = {
  env,
  ayar,
  sameOrigin,
  oturum,
  kullanici,
  subeler,
  ekranSubesi,
  dil,
  gorusme: (kimlik) => sesGorusmesi(getDb(), kimlik),
  planla: planOp,
  olc: (id, ms, hata) => islemOlc(getDb(), id, ms, hata),
  sinir: createLimiter(ISLEM_SINIRI),
  now: () => Date.now(),
};
