// Ekranın altına yapışan ya da orada yüzen öğelerin kaynak taraması (tests/toast-layout.test.ts): TypeScript ağacıyla, `className`'i
// hem fixed / sticky hem bottom-… taşıyan her JSX öğesi. Bildirim telefonda altta çıkar; altta düğmeli çubuk varsa üste geçer
// (src/components/ui/toast-layout.ts), bunun için çubuk `data-bottom-bar` ya da `data-floating-bar` taşır.

import { readFileSync } from "node:fs";

import ts from "typescript";

import { tsDosyalari } from "./dil-katalog";

/** Çubuk değil ya da bildirimi zaten etkilemiyor: dosya → nedeni (kodlu uyarı telefonda hep üstte durur) */
const DEGIL: Record<string, string> = {
  "src/components/panel/sidebar.tsx": "kenar çubuğu ve çekmece: yan kenarda",
  "src/components/panel/bottom-nav.tsx": "alt menü: bildirim onun üstünde durur (ABOVE_NAV_OFFSET)",
  "src/components/panel/command-palette.tsx": "komut paleti: ekranın üstünde",
  "src/components/panel/assistant/panel-assistant.tsx": "asistanın yuvarlak düğmesi, telefonda yok",
  "src/components/panel/live/reminder-alerts.tsx": "hatırlatma kartı: sıradan bildirim üstünden birkaç saniyede geçer",
  "src/components/ui/fab.tsx": "tek yuvarlak düğme: sıradan bildirim birkaç saniyede geçer",
  "src/app/yonetim/(konsol)/sekmeler.tsx": "konsolun alt sekmeleri: konsolda bildirim telefonda da üstte",
  "src/app/menu/category-nav.tsx": "müşterinin QR menüsü: panelin bildirimi yok",
  "src/app/panel/analiz/analysis-client.tsx": "özet satırı: düğmesi yok",
  "src/app/panel/karaoke/doluluk/heatmap.tsx": "açıklama satırı: düğmesi yok",
};

export interface AltCubuk {
  dosya: string;
  sinif: string;
  isaretli: boolean;
  muaf: string | null;
}

export function altCubuklari(): AltCubuk[] {
  const out: AltCubuk[] = [];
  for (const f of tsDosyalari("src")) {
    if (!f.endsWith(".tsx")) continue;
    const kaynak = readFileSync(f, "utf8");
    if (!/\bbottom-/.test(kaynak)) continue;
    const agac = ts.createSourceFile(f, kaynak, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const gez = (n: ts.Node): void => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const alan = (ad: string) => n.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(agac) === ad);
        const sinif = alan("className")?.initializer?.getText(agac) ?? "";
        if (/\b(?:fixed|sticky)\b/.test(sinif) && /(?:^|[\s"'`:])bottom-/.test(sinif)) out.push({ dosya: f, sinif, isaretli: Boolean(alan("data-bottom-bar") ?? alan("data-floating-bar")), muaf: DEGIL[f] ?? null });
      }
      ts.forEachChild(n, gez);
    };
    gez(agac);
  }
  return out;
}
