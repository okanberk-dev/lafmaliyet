// "Kenya şubesi var" durumlarının ortak denetimi (tests/para-altin-kenya-verisiz-db.test.ts ve
// tests/para-altin-kenya-verili-db.test.ts). Aynı veritabanı fikstürüne (tests/helpers/para-altin-db.ts) ülkesi KE, para
// birimi KES, etkin fiziksel bir şube satırı DOĞRUDAN yazılır (eylemle değil: şube açılış kapısı eylemi reddeder); verili
// durumda o şubenin işaretli tutarlı (777.777 KES) günü ve gideri de. Sonra Türkiye altınının bütün çıktıları yeniden okunur.
//
// Üç denetim:
// 1. Tuzla seçili ve Marina seçili çıktılar Türkiye altınıyla bayt bayt aynı (Kenya onlara hiç karışmaz; bugün de doğru).
//    İşletme geneli okuyan çıktıda (haftalık özet) seçicinin anahtarı kapsam değildir; orada yalnız bütün çıktı denetlenir.
// 2. Çıktının tamamı: `degisen`'de olmayan çıktı Türkiye altınıyla bayt bayt aynı. `degisen`'dekiler BUGÜN farklı (yanlış):
//    fark beklenir ve bugünkü hâli sabitlenir (tests/fixtures/para-altin/kenya-<durum>/: Türkiye altınından farkın özeti
//    ve bütün çıktının bayt izi). İlgili PR (P4 "Tümü" ana para, P6 e-posta, asistan, MCP) düzeltince o satır `degisen`'den
//    silinir ve çıktı Türkiye altınıyla aynı olmak zorunda kalır; sabitlenen dosya da silinir.
// 3. (verili) Kenya'nın işaretli tutarı Tuzla ve Marina kapsamındaki hiçbir çıktıda yok; "Tümü"de görünen yerler tam liste.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { altin, altinOku, ilkFark, kararli, KENYA_YAZ } from "./para-altin";
import { hepsiniOku, KATALOG, KENYA_IZ, kur, type KenyaDurumu, type Ortam } from "./para-altin-db";

/**
 * Üst düzey anahtar Tuzla'nın ya da Marina'nın tek şube kapsamı mı ("tuzla", "sabah:marina", `{"sube":"tuzla"}`,
 * "tuzla-personeli", "onizleme:tuzla", sabah e-postasında yalnız Tuzla'nın alıcısı "alici:tuzla:…"; iki şubenin alıcısı
 * "alici:tuzla+marina:…" değil)
 */
export const trKapsami = (key: string) => /(^|[:"])(tuzla|marina)([:"-]|$)/.test(key);

/** İki ağacın farklı yolları (en çok `max`); uzun metinde ilk farkın çevresi */
export function farkYollari(a: unknown, b: unknown, path = "", out: string[] = [], max = 40): string[] {
  if (out.length >= max) return out;
  if (kararli(a) === kararli(b)) return out;
  if (typeof a === "string" && typeof b === "string") {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    out.push(`${path || "."}: …${a.slice(Math.max(0, i - 60), i + 90)}… → …${b.slice(Math.max(0, i - 60), i + 90)}…`);
    return out;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
      out.push(`${path}: ${a.length} öğe → ${b.length} öğe`);
      return out;
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) farkYollari((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out, max);
    return out;
  }
  out.push(`${path || "."}: ${JSON.stringify(a)?.slice(0, 160)} → ${JSON.stringify(b)?.slice(0, 160)}`);
  return out;
}

const ust = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export interface KenyaBeklentisi {
  /** Bugün Türkiye altınından farklı çıkan çıktılar: ad → neden ve düzeltecek PR (BUGÜN YANLIŞ) */
  degisen: Record<string, string>;
  /** (verili) Kenya'nın işaretli tutarının göründüğü çıktılar ve üst düzey anahtarları (BUGÜN YANLIŞ) */
  isaretli?: Record<string, string[]>;
}

export function kenyaDenetle(durum: Exclude<KenyaDurumu, "yok">, serverUrl: string | undefined, dbName: string, beklenti: KenyaBeklentisi): void {
  const envAdi = durum === "verisiz" ? "PARA_KENYA_VERISIZ_TEST_DATABASE_URL" : "PARA_KENYA_VERILI_TEST_DATABASE_URL";
  describe(`para altın, Kenya şubesi var (${durum === "verisiz" ? "verisi yok" : "verisi var"})`, { skip: !serverUrl && `${envAdi} yok` }, () => {
    let o: Ortam;
    let cikti: Map<string, unknown>;

    before(async () => {
      o = await kur(serverUrl!, dbName, durum);
      cikti = await hepsiniOku(o);
    });
    after(async () => {
      await o?.kapat();
    });

    test("beklenti listesindeki adlar katalogda", () => {
      const adlar = new Set(KATALOG.map((c) => c.ad));
      for (const ad of [...Object.keys(beklenti.degisen), ...Object.keys(beklenti.isaretli ?? {})]) assert.ok(adlar.has(ad), `katalogda yok: ${ad}`);
    });

    for (const c of KATALOG) {
      if (!c.firmaGeneli) {
        test(`${c.ad}: Tuzla seçili ve Marina seçili çıktı Kenya'dan etkilenmez`, () => {
          const tr = ust(JSON.parse(altinOku(`db/${c.ad}`) ?? "null"));
          const ke = ust(JSON.parse(kararli(cikti.get(c.ad))));
          for (const key of Object.keys(tr).filter(trKapsami)) {
            const a = kararli(tr[key]);
            const b = kararli(ke[key]);
            assert.ok(a === b, `${c.ad} › ${key}: Kenya şubesi Türkiye şubesinin çıktısını değiştirdi. ${ilkFark(a, b)}`);
          }
        });
      }

      const neden = beklenti.degisen[c.ad];
      if (!neden) {
        test(`${c.ad}: çıktının tamamı Türkiye altınıyla aynı`, () => {
          const a = altinOku(`db/${c.ad}`);
          const b = kararli(cikti.get(c.ad));
          assert.ok(a === b, `${c.ad}: Kenya şubesi çıktıyı değiştirdi (beklenmiyordu). ${ilkFark(a ?? "", b)}`);
        });
      } else {
        // BUGÜN YANLIŞ: düzelince bu satır beklentiden silinir (yukarıdaki "aynı" denetimi geçerli olur)
        test(`${c.ad}: BUGÜN YANLIŞ, Kenya "Tümü"ye karışıyor (${neden})`, () => {
          const trMetin = altinOku(`db/${c.ad}`) ?? "";
          const keMetin = kararli(cikti.get(c.ad));
          assert.notEqual(keMetin, trMetin, `${c.ad}: artık Türkiye altınıyla aynı; düzelmiş: beklenti listesinden silin (${neden})`);
          altin(`kenya-${durum}/${c.ad}`, { sha256: createHash("sha256").update(keMetin).digest("hex"), farklar: farkYollari(JSON.parse(trMetin), JSON.parse(keMetin)) }, KENYA_YAZ);
        });
      }
    }

    if (durum === "verili") {
      test("Kenya'nın işaretli tutarı (777.777): Tuzla ve Marina kapsamında yok; Tümü'de görünen yerler tam liste (BUGÜN YANLIŞ)", () => {
        const bulunan: Record<string, string[]> = {};
        for (const c of KATALOG) {
          const v = ust(JSON.parse(kararli(cikti.get(c.ad))));
          const keys = Object.keys(v).filter((k) => KENYA_IZ.test(kararli(v[k])));
          if (!c.firmaGeneli) assert.deepEqual(keys.filter(trKapsami), [], `${c.ad}: Kenya'nın tutarı Türkiye şubesinin çıktısında`);
          if (keys.length) bulunan[c.ad] = keys;
        }
        assert.deepEqual(bulunan, beklenti.isaretli ?? {});
      });
    }
  });
}
