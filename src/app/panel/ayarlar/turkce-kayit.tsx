import type { ReactNode } from "react";

import type { Dil } from "@/lib/dil";

/** Kayda Türkçe yazılmış metin: İngilizce ekranda dili işaretlenir (ekran okuyucu Türkçe okur), metin değişmez */
export function TurkceKayit({ dil, children }: { dil: Dil; children: ReactNode }) {
  return dil === "en" ? <span lang="tr">{children}</span> : children;
}
