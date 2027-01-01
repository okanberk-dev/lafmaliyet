// Asistanın (ElevenLabs ajanı) kurulum betiği (docs/ASISTAN-SES.md › Kurulum). Olağan güncelleme Ayarlar › Asistan'daki
// düğmeyle yapılır; betik ilk kurulum, webhook ve gizli değer yenilemek içindir. İkisi aynı mantığı çağırır
// (src/server/asistan-ses/kurulum.ts): burada yalnız komut satırı.
//
// Kullanım (ortam değişkenleri: ELEVENLABS_API_KEY, AGENT_TOOL_SECRET; isteğe bağlı ELEVENLABS_PANEL_AGENT_ID,
// ASISTAN_SES_KOKU / APP_URL):
//   npx tsx --env-file=<ortam dosyası> scripts/elevenlabs-setup.ts --kuru
//   npx tsx --env-file=<ortam dosyası> scripts/elevenlabs-setup.ts [--kok https://…] [--ad "Panel Asistanı"] [--ses <ses kimliği>]
//       [--llm <dil modeli>] [--tts <konuşma sesi modeli>] [--gizli-yenile] [--adres-degisti] [--webhooksuz]
//       [--gizli-cikti <depo dışı dosya>]
//
// --adres-degisti: panelin adresi gerçekten değiştiğinde bir kez. Verilmezse araçlarından biri başka adrese giden ajan
// panelin sayılmaz ve betik hiçbir şey yazmadan durur.
// --llm / --tts: verilmezse src/server/asistan-ses/ajan-ayarlari.ts'teki modeller; hesapta yoksa ajandaki çalışan model kalır.
// Açıkça verilen model hesapta yoksa betik durur. --ses verilmezse var olan ajanın sesi korunur.
//
// --kuru: hiçbir yazma çağrısı yapmaz (yalnız GET), yapacağı her yazmayı (yöntem, yol, ajan kimliği, alan adları) listeler.
// Gizli değerler (API anahtarı, AGENT_TOOL_SECRET, webhook'un gizli değeri) STDOUT'a, günlüğe ve dosyaya yazılmaz; webhook'un
// gizli değeri yalnız --gizli-cikti verilirse o dosyaya (0600, depo dışı; verilmezse webhook oluşturulmaz). Çıkış kodu: 0 tamam, 1 durdu, 3 telefon
// ajanının yapılandırması önce/sonra farklı.

import { chmodSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import { sdkIstemcisi } from "../src/server/asistan-ses/sdk-istemci";

const KOK_DIZIN = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function arg(ad: string): string | undefined {
  const i = process.argv.indexOf(ad);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const bayrak = (ad: string) => process.argv.includes(ad);

async function main() {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    console.error("ElevenLabs API anahtarı ortamda yok (değer hiçbir yere yazılmaz).");
    process.exit(1);
  }
  const kok = arg("--kok") ?? process.env.ASISTAN_SES_KOKU ?? process.env.APP_URL ?? "";

  // Araç tanımları sunucu modüllerinde ("server-only" Next dışında hata fırlatır); okuyucular hiç çağrılmaz
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { kurulumTanimi } = await import("../src/server/asistan-ses/kurulum-tanimi");
  const { kur, VARSAYILAN_AJAN_ADI } = await import("../src/server/asistan-ses/kurulum");
  const tanim = kurulumTanimi(kok);

  const sonuc = await kur(sdkIstemcisi(new ElevenLabsClient({ apiKey, timeoutInSeconds: 30, maxRetries: 1 })), {
    kuru: bayrak("--kuru"),
    agentId: process.env.ELEVENLABS_PANEL_AGENT_ID,
    ad: arg("--ad") ?? VARSAYILAN_AJAN_ADI,
    kok,
    aracGizlisi: process.env.AGENT_TOOL_SECRET,
    gizliYenile: bayrak("--gizli-yenile"),
    ses: arg("--ses"),
    llm: arg("--llm"),
    tts: arg("--tts"),
    adresDegisti: bayrak("--adres-degisti"),
    webhooksuz: bayrak("--webhooksuz"),
    araclar: tanim.araclar,
    istemciAraclari: tanim.istemciAraclari,
    gizliCikti: arg("--gizli-cikti"),
    depoIcinde: (yol) => {
      const tam = resolve(yol);
      return tam === KOK_DIZIN || tam.startsWith(KOK_DIZIN + sep);
    },
    dosyaYaz: (yol, icerik) => {
      writeFileSync(yol, icerik, { mode: 0o600 });
      chmodSync(yol, 0o600);
    },
    cikti: (satir) => console.log(satir),
  });
  process.exit(sonuc.kod);
}

main().catch((e) => {
  // Yalnız hata türü ve durum kodu: SDK'nın hata metni yanıt gövdesini taşıyabilir
  const kod = (e as { statusCode?: unknown })?.statusCode;
  console.error(`Kurulum durdu: ${e instanceof Error ? e.name : "hata"}${typeof kod === "number" ? ` (HTTP ${kod})` : ""}`);
  process.exit(1);
});
