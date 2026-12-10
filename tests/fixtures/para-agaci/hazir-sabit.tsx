// Hazır ekran kuralını çiğneyen örnek (tests/para-bicimi.test.ts): sayfa tl ailesini almaz, "₺" yazmaz; ama ortak
// yardımcıyı biçim vermeden çağırır (varsayılanı ANA_PARA_BICIMI) ve bir yerde Türk lirasını sabitler
import { paraBicimi } from "@/lib/format";

import { ozet } from "./hazir-sabit-yardimci";

export default function HazirSabit() {
  return (
    <div>
      <span>{ozet(5260)}</span>
      <span>{paraBicimi("TRY").money(1)}</span>
    </div>
  );
}
