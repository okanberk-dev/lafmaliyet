import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

import { CEVRILEN } from "./tests/helpers/dil-cevrilen.mjs";

const TURKCE_HARF = "/[çğıöşüÇĞİÖŞÜ]/";
const GOMULU_METIN = "Çevrilmiş dosyada metin katalogdan gelir (docs/DIL.md)";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Çevrilmiş dosyalar: gömülü Türkçe metin yazarken görünsün (asıl denetim tests/dil-kapsam.test.ts). Resmî ad gibi
  // istisnada `dil-sabit: <neden>` yorumu test içindir; burada yalnız uyarı
  ...(CEVRILEN.length
    ? [
        {
          files: CEVRILEN.flatMap((o) => (/\.tsx?$/.test(o) ? [o] : [`${o}/**/*.{ts,tsx}`])).map((o) => o.replace(/([\\()[\]])/g, "\\$1")),
          ignores: ["**/*metin.ts"],
          rules: {
            "no-restricted-syntax": [
              "warn",
              { selector: `JSXText[value=${TURKCE_HARF}]`, message: GOMULU_METIN },
              { selector: `Literal[value=${TURKCE_HARF}]`, message: GOMULU_METIN },
            ],
          },
        },
      ]
    : []),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // AkmanOS kütüphanesinden olduğu gibi alınan kaynak (src/components/akmanos/README.md)
    "src/components/akmanos/**",
    // Arc UI'nin ücretsiz kayıtlarından elle kurulan kaynak (src/components/arc/README.md)
    "src/components/arc/**",
    // Design Lab beceri şablonları (.claude/skills/design-lab): kullanılırken src/app/design-lab/ altına kopyalanır
    ".claude/**",
    // Panel asistanının bilgi tabanı: docs/*.md'den üretilir (npm run asistan:bilgi)
    "src/lib/assistant/knowledge-data.ts",
  ]),
]);

export default eslintConfig;
