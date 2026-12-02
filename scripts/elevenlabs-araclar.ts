// Asistanın (ElevenLabs ajanı) sunucu araçlarının tanımını JSON olarak üretir (docs/ASISTAN-SES.md › ElevenLabs
// tanımı). AĞ ÇAĞRISI YOK, gizli değer okumaz ve yazmaz: yalnız araç listesini (src/server/asistan-ses/araclar.ts) ve
// zod şemalarını ElevenLabs'in webhook aracı biçimine çevirir. Ajanı kuran ve araçları ElevenLabs'e yükleyen betik PEL-2'de.
//
// Kullanım:
//   npx tsx scripts/elevenlabs-araclar.ts --kok https://panel.ornek.com [--gizli-kimlik <ElevenLabs gizli değer kimliği>] [--cikti araclar.json]
// Kök verilmezse ASISTAN_SES_KOKU, o da yoksa APP_URL ortam değişkeni. Gizli değer kimliği verilmezse
// ELEVENLABS_ARAC_GIZLI_KIMLIGI, o da yoksa yer tutucu ("AGENT_TOOL_SECRET"; kurulum betiği gerçeğiyle değiştirir).

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

function arg(ad: string): string | undefined {
  const i = process.argv.indexOf(ad);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const kok = arg("--kok") ?? process.env.ASISTAN_SES_KOKU ?? process.env.APP_URL;
  if (!kok) {
    console.error("Kök adres gerekli: --kok https://… (ya da ASISTAN_SES_KOKU / APP_URL)");
    process.exit(2);
  }
  const gizliKimlik = arg("--gizli-kimlik") ?? process.env.ELEVENLABS_ARAC_GIZLI_KIMLIGI;
  const cikti = arg("--cikti");

  // Araç tanımları sunucu modüllerinde ("server-only" Next dışında hata fırlatır); okuyucular hiç çağrılmaz
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { TOOLS } = await import("../src/server/mcp/tools");
  const { sesAraclari } = await import("../src/server/asistan-ses/araclar");
  const { elevenLabsAraclari } = await import("../src/server/asistan-ses/elevenlabs");

  const cagrilmaz = () => {
    throw new Error("Tanım üretilirken okuyucu çağrılmaz");
  };
  const deps = new Proxy({}, { get: () => cagrilmaz }) as Parameters<typeof sesAraclari>[0];
  const tanimlar = elevenLabsAraclari(sesAraclari(deps, TOOLS as unknown as Parameters<typeof sesAraclari>[1]), { kok, gizliKimlik });
  const json = `${JSON.stringify(tanimlar, null, 2)}\n`;
  if (cikti) {
    writeFileSync(cikti, json);
    console.error(`${tanimlar.length} araç yazıldı: ${cikti}`);
  } else process.stdout.write(json);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
