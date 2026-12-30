// Kayıtlı stok kodlarının sonundaki noktayı temizler (docs/PERAKENDE-KATALOG.md §10.17). Yalnız elle, komut satırından ve
// yalnız sahibin onayından sonra yazar; panelde, zamanlayıcıda, göçte karşılığı yok. Varsayılan KURU ÇALIŞMA: salt okunur
// işlemde kaç kodun temizleneceğini, çakışanları ve kasaya giden ürün sayısını yazar, veritabanına dokunmaz.
//
// Kullanım:
//   DATABASE_URL=postgres://… npx tsx scripts/stok-kodu-noktasi.ts --sube <şube kimliği>
//     -> kuru çalışma; sonunda planın özeti (64 hane)
//   … --sube <şube kimliği> --uygula <özet> --liste <dosya.json>
//     -> özet aynıysa tek işlemde yazar. Geri alma listesi yazımdan ÖNCE dosyaya konur (dosya varsa durur, üstüne yazmaz).
//        Yazılmadığı kesinse dosya geri silinir, aynı komut yeniden çalışır; sonuç belli değilse dosya durur
//   … --geri-al <dosya.json>             -> geri almanın kuru çalışması (kaç satır)
//   … --geri-al <dosya.json> --uygula    -> listedeki kodların noktasını geri koyar; sonradan değişen ürünü atlar
//
// Ekrana veritabanı parolası yazılmaz.

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

import { databaseTarget } from "../src/lib/backup/format";
import { geriListesiOku } from "../src/lib/perakende/stok-kodu-duzeltme";
import { createDb } from "../src/server/db";
import { islemAdresi } from "../src/server/db/adres";
import type { KodDuzeltmeOnizlemesi } from "../src/server/perakende/stok-kodu-duzeltme";
import { UserError } from "../src/server/user-error";

const USAGE = "Kullanım: --sube <kimlik> [--uygula <özet> --liste <dosya.json>] ya da --geri-al <dosya.json> [--uygula]";

export type NoktaArgs = { tur: "onizle"; sube: string } | { tur: "uygula"; sube: string; ozet: string; liste: string } | { tur: "geri-al"; dosya: string; uygula: boolean };

export function parseNoktaArgs(argv: readonly string[]): NoktaArgs {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!["--sube", "--uygula", "--liste", "--geri-al"].includes(a)) throw new Error(`Bilinmeyen seçenek: ${a}. ${USAGE}`);
    if (a in o) throw new Error(`${a} iki kez verilmiş. ${USAGE}`);
    const deger = argv[i + 1];
    if (deger === undefined || deger.startsWith("--")) o[a] = true;
    else {
      o[a] = deger;
      i++;
    }
  }
  const metin = (a: string) => (typeof o[a] === "string" ? (o[a] as string) : null);
  if ("--geri-al" in o) {
    const dosya = metin("--geri-al");
    if (!dosya || "--sube" in o || "--liste" in o || typeof o["--uygula"] === "string") throw new Error(`--geri-al yalnız liste dosyasını ve istenirse --uygula'yı alır. ${USAGE}`);
    return { tur: "geri-al", dosya, uygula: o["--uygula"] === true };
  }
  const sube = metin("--sube");
  if (!sube) throw new Error(`--sube gerekli. ${USAGE}`);
  if (!("--uygula" in o)) {
    if ("--liste" in o) throw new Error(`--liste yalnız --uygula ile verilir. ${USAGE}`);
    return { tur: "onizle", sube };
  }
  const [ozet, liste] = [metin("--uygula"), metin("--liste")];
  if (!ozet || !/^[0-9a-f]{64}$/.test(ozet)) throw new Error(`--uygula kuru çalışmanın yazdığı 64 haneli özeti ister. ${USAGE}`);
  if (!liste) throw new Error(`--uygula ile --liste <dosya.json> gerekli: geri alma listesi oraya yazılır. ${USAGE}`);
  return { tur: "uygula", sube, ozet, liste };
}

/** Yazımın veri katmanı: "server-only" Next dışında hata fırlatır, betik onu boşaltıp öyle yükler (elevenlabs-setup.ts gibi) */
async function veriKatmani(): Promise<typeof import("../src/server/perakende/stok-kodu-duzeltme")> {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  return import("../src/server/perakende/stok-kodu-duzeltme");
}

/** Geri alma listesini yeni dosyaya yazar; var olan dosya başka bir çalışmanın listesi olabilir, üstüne yazılmaz */
function listeyiYaz(dosya: string, icerik: unknown): void {
  try {
    writeFileSync(dosya, `${JSON.stringify(icerik, null, 2)}\n`, { flag: "wx" });
  } catch (e) {
    if ((e as { code?: unknown }).code === "EEXIST") throw new UserError(`${dosya} zaten var, başka bir çalışmanın geri alma listesi olabilir: üstüne yazılmaz. Hiçbir şey yazılmadı, --liste için başka bir ad verin.`);
    throw e;
  }
}

/** Sürücünün hatası sorgunun tamamını taşır: veritabanının kendi iletisi yazılır */
const asilIleti = (e: unknown) => ((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error).message);

/** Kuru çalışmanın satırları */
export function onizlemeSatirlari({ sube, plan, ozet, kasada }: KodDuzeltmeOnizlemesi): string[] {
  const cikti = [
    `Mağaza: ${sube.name} (${sube.id}) · ${plan.urun} ürün`,
    `- Temizlenecek stok kodu: ${plan.duzeltilecek.length} (${kasada} ürün kasaya gidiyor: kasada yalnız stok kodu yenilenir)`,
    `- Çakışan, dokunulmayacak: ${plan.cakisan.length}`,
    `- Arşivde nokta ile biten, dokunulmayacak: ${plan.arsivdeNoktali}`,
  ];
  if (plan.duzeltilecek.length) cikti.push("Yazılacaklar (eski → yeni):", ...plan.duzeltilecek.map((x) => `  #${x.id} ${x.ad}: ${x.eski} → ${x.yeni}`));
  if (plan.cakisan.length) {
    cikti.push(
      "Çakışanlar (önce elle karar verin):",
      ...plan.cakisan.map(
        (x) => `  #${x.id} ${x.ad}: ${x.eski}; ${x.neden === "barkod" ? "noktasız kod başka ürünün barkodu" : "aynı kod başka üründe"}: ${x.digerleri.map((d) => `#${d.id} ${d.ad} (${d.sku ?? d.barkod})${d.arsivde ? " arşivde" : ""}`).join(", ")}`,
      ),
    );
  }
  cikti.push(`Planın özeti: ${ozet}`, "Kuru çalışma: hiçbir şey yazılmadı.");
  return cikti;
}

if (process.argv[1]?.endsWith("stok-kodu-noktasi.ts")) {
  const main = async () => {
    const a = parseNoktaArgs(process.argv.slice(2));
    // Hedef yalnız komut satırından (.env.local okunmaz: yerel ayar canlıya ya da tersi karışmasın)
    const url = islemAdresi(process.env)?.url;
    if (!url) throw new Error(`DATABASE_URL tanımlı değil. ${USAGE}`);
    const target = databaseTarget(url);
    const yazar = a.tur === "uygula" || (a.tur === "geri-al" && a.uygula);
    console.log(`Hedef: ${target.label}${target.local ? " (bu bilgisayar)" : ""} · ${yazar ? "UYGULA (yazar)" : "kuru çalışma (yazmaz)"}`);
    const { DUZELTME_DEGISTI, stokKoduDuzeltmeGeriAl, stokKoduDuzeltmeOnizle, stokKoduDuzeltmeUygula } = await veriKatmani();
    const db = createDb(url, 1);
    try {
      if (a.tur === "geri-al") {
        const liste = geriListesiOku(JSON.parse(readFileSync(a.dosya, "utf8")));
        if (!liste) throw new Error(`${a.dosya} geri alma listesi değil. Hiçbir şey yazılmadı.`);
        if (!a.uygula) return console.log(`${liste.sube}: ${liste.satirlar.length} stok kodunun noktası geri konur. Kuru çalışma: hiçbir şey yazılmadı.`);
        const r = await stokKoduDuzeltmeGeriAl(liste.sube, liste.satirlar, db);
        return console.log(`✓ Geri kondu: ${r.yazilan} stok kodu. Sonradan değiştiği için atlanan: ${r.atlanan}.`);
      }
      const on = await stokKoduDuzeltmeOnizle(a.sube, db);
      if (a.tur === "onizle") return console.log(onizlemeSatirlari(on).join("\n"));
      if (on.ozet !== a.ozet) throw new Error(DUZELTME_DEGISTI);
      // Liste yazımdan önce diske: bağlantı yazımdan hemen sonra koparsa da geri alınabilir
      listeyiYaz(a.liste, { sube: a.sube, satirlar: on.plan.duzeltilecek.map(({ id, eski, yeni }) => ({ id, eski, yeni })) });
      const yazilan = await stokKoduDuzeltmeUygula(a.sube, a.ozet, db).catch((e: unknown) => {
        // Yazılmadığı kesin: bu çalışmanın açtığı liste kalırsa aynı komut "dosya var" diye dururdu
        if (e instanceof UserError) {
          rmSync(a.liste);
          throw e;
        }
        throw new Error(`${asilIleti(e)}\nYazılıp yazılmadığı belli değil: yeniden kuru çalıştırın. Temizlenecek kod sayısı aynıysa hiçbir şey yazılmamıştır. Yazıldıysa geri alma listesi: ${a.liste}`);
      });
      console.log(`✓ Temizlendi: ${yazilan.length} stok kodu. Geri alma listesi: ${a.liste}`);
    } finally {
      await db.$client.end();
    }
  };
  main().catch((e) => {
    console.error(`✗ ${asilIleti(e)}`);
    process.exit(1);
  });
}
