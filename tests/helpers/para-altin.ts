// Para altın testlerinin ortak araçları (docs: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1): bugünkü çıktı
// dosyada durur, test her koşuda üretim fonksiyonunun çıktısını o dosyayla BAYT BAYT karşılaştırır. Para birimi ayrımı
// (P2–P12) yapılırken Türkiye şubelerinde (Tuzla, Marina) ve "Tümü"de tek karakterin değişmediğini bu dosyalar kanıtlar:
// sonraki PR'lar beklenen dosyaları DEĞİŞTİRMEZ.
//
// PARA_ALTIN_YAZ=1 verilirse Türkiye altınları, PARA_KENYA_YAZ=1 verilirse yalnız Kenya dosyaları yazılır (yalnız ilk
// üretim ve bilinçli yenileme için; CI'da değişken yok, eksik dosya düşer). Dosyalar tests/fixtures/para-altin/ altında.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type ExcelJS from "exceljs";

export const ALTIN_DIZIN = join(process.cwd(), "tests/fixtures/para-altin");

/** İlk üretim ve bilinçli yenileme: Türkiye altınları yeniden yazılır (CI'da verilmez) */
export const ALTIN_YAZ = process.env.PARA_ALTIN_YAZ === "1";
/**
 * Yalnız "Kenya şubesi var" dosyaları (tests/fixtures/para-altin/kenya-*): P4/P6 kısmi düzeltmeden sonra onları yenilemek
 * Türkiye altınlarını yeniden yazmasın. Kenya testleri Türkiye altınını hiç yazmaz, yalnız okur
 */
export const KENYA_YAZ = process.env.PARA_KENYA_YAZ === "1";

/**
 * Kararlı metin: Map ve Set dizi (sırası korunur), tarih ISO, undefined ve işlev düşer, -0 "0". Sayılar JavaScript'in
 * kendi gösterimiyle (yuvarlama yok: bayt bayt). Nesne anahtarlarının sırası üretimin sırasıdır (o da çıktının parçası)
 */
export function kararli(v: unknown): string {
  return `${JSON.stringify(
    v,
    function (this: unknown, _k, x) {
      if (x instanceof Map) return { "<Map>": [...x] };
      if (x instanceof Set) return { "<Set>": [...x] };
      if (x instanceof Uint8Array) return { "<bayt>": x.length };
      if (typeof x === "bigint") return `${x}n`;
      if (typeof x === "number" && Object.is(x, -0)) return 0;
      if (typeof x === "number" && !Number.isFinite(x)) return `<${x}>`;
      return x;
    },
    1,
  )}\n`;
}

/** Beklenen dosyanın yolu (`ad` alt dizin içerebilir: "db/zil") */
export const altinYolu = (ad: string) => join(ALTIN_DIZIN, `${ad}.json`);

/** Beklenen dosyanın içeriği (yoksa null) */
export function altinOku(ad: string): string | null {
  const p = altinYolu(ad);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

/**
 * Çıktıyı beklenen dosyayla bayt bayt karşılaştırır. Yazma kipinde (ya da dosya yokken PARA_ALTIN_YAZ=1 ile) dosyayı
 * yazar. Fark varsa ilk farklı yerin çevresini gösterir.
 */
export function altin(ad: string, deger: unknown, yaz = ALTIN_YAZ): void {
  const metin = kararli(deger);
  const p = altinYolu(ad);
  if (yaz) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, metin);
    return;
  }
  const beklenen = altinOku(ad);
  assert.ok(beklenen !== null, `${ad}: beklenen dosya yok (${p}); ilk üretim için PARA_ALTIN_YAZ=1 (Kenya dosyaları: PARA_KENYA_YAZ=1)`);
  if (metin === beklenen) return;
  assert.fail(`${ad}: çıktı değişti. ${ilkFark(beklenen!, metin)}`);
}

/** İki metnin ilk farklı yerinin çevresi */
export function ilkFark(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const satir = a.slice(0, i).split("\n").length;
  return `${satir}. satır: beklenen …${a.slice(Math.max(0, i - 120), i + 160)}… bulunan …${b.slice(Math.max(0, i - 120), i + 160)}…`;
}

/** Bu boyuttan büyük sekme özetiyle saklanır (reçete kartları, ürün kârlılığı: dosya boyutu) */
const BUYUK_SEKME = 40_000;

/**
 * Çalışma kitabının dökümü: her sekmenin her hücresi "satır:sütun değer [biçim] {not}"; formülde formülün kendisi ve
 * önbellekteki sonucu, tarihte ISO (saat diliminden bağımsız). Büyük sekme bayt izi, hücre sayısı ve ilk 60 hücresiyle
 */
export function kitapDokumu(wb: ExcelJS.Workbook): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const metin = (x: unknown) => (x instanceof Date ? x.toISOString() : typeof x === "object" && x !== null ? JSON.stringify(x) : String(x ?? ""));
  for (const ws of wb.worksheets) {
    const cells: string[] = [];
    ws.eachRow((r, ri) =>
      r.eachCell((c, ci) => {
        const v = c.value;
        const text =
          typeof v === "object" && v && "result" in v
            ? `=${"formula" in v && v.formula ? v.formula : "sharedFormula" in v && v.sharedFormula ? `(paylaşılan ${v.sharedFormula})` : ""} → ${metin(v.result)}`
            : typeof v === "object" && v && "richText" in v
              ? v.richText.map((t) => t.text).join("")
              : metin(v);
        cells.push(`${ri}:${ci} ${text}${c.numFmt ? ` [${c.numFmt}]` : ""}${c.note ? ` {${typeof c.note === "string" ? c.note : JSON.stringify(c.note)}}` : ""}`);
      }),
    );
    const text = cells.join("\n");
    out[ws.name] = text.length > BUYUK_SEKME ? { sha256: createHash("sha256").update(text).digest("hex"), hucre: cells.length, ilk: cells.slice(0, 60) } : cells;
  }
  return out;
}
