// Sağlayıcı kuralını çiğneyen düzen örneği (tests/para-bicimi.test.ts): kabuk sağlayıcı kurar. Next gezinmede düzeni
// yeniden çizmez, değer eski şubede kalırdı
import type { ReactNode } from "react";

import { SayfaParasi } from "@/components/panel/para-sayfasi";

export default function KabukSaglayicili({ children }: { children: ReactNode }) {
  return <SayfaParasi>{children}</SayfaParasi>;
}
