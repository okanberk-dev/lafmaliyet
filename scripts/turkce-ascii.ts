// Türkçe harfsiz Türkçe sözcüklerin listesi (src/lib/dil/turkce-ascii.ts): "Kaydet", "Masa", "Tutar" gibi sözcükler İngilizce
// metinde kalırsa harf denetimi yakalamaz. Liste bütün katalogların Türkçe yarısından üretilir; İngilizcede de sözcük
// olanlar src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR ile düşer. Liste yalnız büyür: eldeki sözcükler kalır.
//
// Kullanım:
//   npx tsx scripts/turkce-ascii.ts                       # katalog değişince
//   npx tsx scripts/turkce-ascii.ts --ek <dosya.ts>       # kasanın Türkçe sözlüğü gibi, tırnak içi metinleri de alınacak dosya

import { readFileSync, writeFileSync } from "node:fs";

import { INGILIZCEDE_DE_VAR, KORUNAN_TERIMLER, MARKALAR } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { asciiSozcukler, kataloglar, metinleri } from "../tests/helpers/dil-katalog";

async function main() {
  const dus = new Set([...INGILIZCEDE_DE_VAR, ...KORUNAN_TERIMLER, ...MARKALAR].map((s) => s.toLowerCase()));
  const hepsi = new Set<string>(TURKCE_ASCII);
  for (const { katalog } of await kataloglar()) for (const m of metinleri(katalog.tr)) for (const s of asciiSozcukler(m.metin)) hepsi.add(s);
  const ek = process.argv.indexOf("--ek");
  if (ek > 0) for (const m of readFileSync(process.argv[ek + 1], "utf8").matchAll(/:\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) for (const s of asciiSozcukler(m[2].replace(/\{\w+\}|\$\{[^}]*\}/g, " "))) hepsi.add(s);
  const liste = [...hepsi].filter((s) => !dus.has(s)).sort();
  const yeni = liste.filter((s) => !TURKCE_ASCII.has(s));
  const satirlar: string[] = [];
  for (const s of liste) {
    if (!satirlar.length || satirlar[satirlar.length - 1].length + s.length > 110) satirlar.push(s);
    else satirlar[satirlar.length - 1] += ` ${s}`;
  }
  writeFileSync(
    "src/lib/dil/turkce-ascii.ts",
    `// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)\n\n/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */\nexport const TURKCE_ASCII: ReadonlySet<string> = new Set(\n  \`\n${satirlar.join("\n")}\n\`\n    .split(/\\s+/)\n    .filter(Boolean),\n);\n`,
  );
  console.log(`${liste.length} sözcük, yeni: ${yeni.join(" ") || "yok"}`);
}

void main();
