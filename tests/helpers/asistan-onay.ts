// İki kez sorulan kartın iki onayı (docs/ASISTAN-ISLEMLER.md § 1.3a): uygulamayı sınayan testler kartı "onaylanmış" ister,
// aşamaların kendisi tests/asistan-iki-onay-db.test.ts'te sınanır. Birinci çağrı bir anahtar dönerse ikinci çağrı onunla,
// sunucunun alt sınırı kadar sonra gelir; öteki kartlarda tek çağrıdır.

import { OP_IKINCI_EN_AZ_MS, type OnayIstegi } from "../../src/lib/assistant/ops";

type ConfirmModule = typeof import("../../src/server/assistant-ops/confirm");

/** `confirmOp`'u iki aşamayı birlikte yürüten onay modülü; ötekiler aynı */
export function ikiOnayli<M extends Pick<ConfirmModule, "confirmOp">>(m: M): M {
  const confirmOp: ConfirmModule["confirmOp"] = async (me, id, now, typed, dil, istek: OnayIstegi = {}) => {
    const ilk = await m.confirmOp(me, id, now, typed, dil, istek);
    if (!ilk.ikinci) return ilk;
    return m.confirmOp(me, id, new Date((now ?? new Date()).getTime() + OP_IKINCI_EN_AZ_MS), typed, dil, { ...istek, anahtar: ilk.ikinci.anahtar });
  };
  return { ...m, confirmOp };
}
