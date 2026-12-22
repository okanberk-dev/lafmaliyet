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
//
// `secenek` (isteğe bağlı; tests/para-sizinti-gun-db.test.ts): `hazirla` kurulumdan sonra, çıktılar okunmadan önce veri
// ekler (P12: Kenya'nın kabul edilen günü ve otomatik kasa raporu); eklenen satırların damgaları da sabit ana çekilir. Aynı
// beklenti dosyası ve fikstürler kullanılır (altınlar yeniden üretilmez): Türkiye'nin çıktısı aynı kalmak zorundadır. `ek`
// aynı kurulumda ek denetimler tanımlar (çıktılar okunduktan sonra koşar).
//
// `parasiz`: para DIŞI bilginin "Tümü"de Kenya'yı göstermeye devam ettiği yerler (P4 kararı: vardiya, personel, kontrol
// listesi, denetim kaydı). Bunlar yanlış değil, doğrudur: o yolun Kenya değeri Nairobi'yi anar ve hiçbir tutar taşımaz
// (denetlenir); çıktının geri kalanı Türkiye altınıyla bayt bayt aynı olmak zorundadır.
//
// Sabah özetinin gönderimi (bilinçli tek fark; docs/BILDIRIMLER.md › "Türk lirası şubeleri" grubu): yurt dışı kasa varken şubeleri
// açıkça yazılmış [tuzla, marina] adresi firmaya giden e-postadan ayrılır, kendi kapsam notuyla. Karşılaştırma bu iki grubu geri
// birleştirir (turkLirasiGrubunuBirlestir): not ve gruplama dışında her bayt Türkiye altınıyla aynı kalmak zorundadır.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { para } from "../../src/lib/email-kit";
import { ANA_GRUP_NOTU } from "../../src/lib/notify-recipients";

import { altin, altinOku, ilkFark, kararli, KENYA_YAZ } from "./para-altin";
import { damgalariSabitle, hepsiniOku, KATALOG, KENYA_IZ, kur, type KenyaDurumu, type Ortam } from "./para-altin-db";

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

/** Anahtar dizisinin değeri (yoksa undefined) */
function yolDegeri(v: unknown, yol: readonly string[]): unknown {
  let cur: unknown = v;
  for (const k of yol) cur = cur && typeof cur === "object" ? (cur as Record<string, unknown>)[k] : undefined;
  return cur;
}

/** Anahtar dizisinin son anahtarını siler */
function yolSil(v: unknown, yol: readonly string[]): void {
  const ust = yolDegeri(v, yol.slice(0, -1));
  if (ust && typeof ust === "object") delete (ust as Record<string, unknown>)[yol[yol.length - 1]];
}

/** Sabah özetinin gönderim çıktısı */
interface GonderimCiktisi {
  epostaSayisi: number;
  [alici: string]: unknown;
}

/**
 * "Türk lirası şubeleri" grubunun e-postasını firmaya gidenle birleştirir: kapsam notu düşer, "birlikte" alanı ikisinin alıcıları,
 * e-posta sayısı bir eksik. Grup yoksa (kayıt değişti) düşer
 */
function turkLirasiGrubunuBirlestir(v: GonderimCiktisi): GonderimCiktisi {
  type Eposta = { birlikte: string[]; html: string; text: string };
  const epostalar = Object.entries(v).filter(([k, m]) => k.startsWith("alici:") && Array.isArray(m)) as [string, Eposta[]][];
  const ana = epostalar.flatMap(([, m]) => m).filter((m) => m.text.includes(ANA_GRUP_NOTU));
  assert.equal(ana.length, 1, "yurt dışı kasa varken Türk lirası şubeleri grubu tek alıcılı ve ayrı e-posta");
  const firma = epostalar.find(([k]) => k.startsWith("alici:isletme:"))![1][0];
  const birlikte = [...firma.birlikte, ...ana[0].birlikte];
  const notHtml = `\n${para(ANA_GRUP_NOTU, { top: 10, muted: true, size: 14 })}`;
  assert.ok(ana[0].html.includes(notHtml), "not kartın üstünde");
  Object.assign(ana[0], { birlikte, text: ana[0].text.replace(`${ANA_GRUP_NOTU}\n`, ""), html: ana[0].html.replace(notHtml, "") });
  firma.birlikte = birlikte;
  return { ...v, epostaSayisi: v.epostaSayisi - 1 };
}

export interface KenyaBeklentisi {
  /** Bugün Türkiye altınından farklı çıkan çıktılar: ad → neden ve düzeltecek PR (BUGÜN YANLIŞ) */
  degisen: Record<string, string>;
  /**
   * Para dışı bilgi "Tümü"de Kenya'yı da gösterir (DOĞRU; P4 kararı): ad → yollar (üst düzey anahtardan başlayan anahtar
   * dizisi). Yolun değeri Nairobi'yi anmalı ve tutar taşımamalı; yollar dışındaki çıktı Türkiye altınıyla aynı
   */
  parasiz?: Record<string, string[][]>;
  /** (verili) Kenya'nın işaretli tutarının göründüğü çıktılar ve üst düzey anahtarları (BUGÜN YANLIŞ) */
  isaretli?: Record<string, string[]>;
}

/** Aynı denetimin kurulumu genişleten kullanımı (tests/para-sizinti-gun-db.test.ts) */
export interface KenyaSecenegi {
  /** Testin ortam değişkeni (atlanma iletisinde) ve başlığı */
  envAdi: string;
  baslik: string;
  /** Kurulumdan sonra, çıktılar okunmadan önce: Kenya'ya veri ekler (Türkiye'nin verisine dokunmaz) */
  hazirla: (o: Ortam) => Promise<void>;
  /** Aynı kurulumda ek denetimler; `ortam()` before'dan sonra kurulu ortamı verir */
  ek?: (ortam: () => Ortam) => void;
}

export function kenyaDenetle(durum: Exclude<KenyaDurumu, "yok">, serverUrl: string | undefined, dbName: string, beklenti: KenyaBeklentisi, secenek?: KenyaSecenegi): void {
  const envAdi = secenek?.envAdi ?? (durum === "verisiz" ? "PARA_KENYA_VERISIZ_TEST_DATABASE_URL" : "PARA_KENYA_VERILI_TEST_DATABASE_URL");
  const baslik = secenek?.baslik ?? `para altın, Kenya şubesi var (${durum === "verisiz" ? "verisi yok" : "verisi var"})`;
  describe(baslik, { skip: !serverUrl && `${envAdi} yok` }, () => {
    let o: Ortam;
    let cikti: Map<string, unknown>;

    before(async () => {
      o = await kur(serverUrl!, dbName, durum);
      if (secenek) {
        await secenek.hazirla(o);
        await damgalariSabitle(o.db);
      }
      cikti = await hepsiniOku(o);
    });
    after(async () => {
      await o?.kapat();
    });

    test("beklenti listesindeki adlar katalogda", () => {
      const adlar = new Set(KATALOG.map((c) => c.ad));
      for (const ad of [...Object.keys(beklenti.degisen), ...Object.keys(beklenti.isaretli ?? {}), ...Object.keys(beklenti.parasiz ?? {})]) assert.ok(adlar.has(ad), `katalogda yok: ${ad}`);
      for (const ad of Object.keys(beklenti.parasiz ?? {})) assert.ok(!beklenti.degisen[ad], `${ad}: hem değişen hem para dışı listesinde`);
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
      const parasizYollar = beklenti.parasiz?.[c.ad];
      if (!neden && parasizYollar) {
        test(`${c.ad}: para dışı yollar Kenya'yı gösterir (P4 kararı), geri kalanı Türkiye altınıyla aynı`, () => {
          const tr = JSON.parse(altinOku(`db/${c.ad}`) ?? "null") as unknown;
          const ke = JSON.parse(kararli(cikti.get(c.ad))) as unknown;
          for (const yol of parasizYollar) {
            const a = yolDegeri(tr, yol);
            const b = yolDegeri(ke, yol);
            assert.ok(b !== undefined, `${c.ad} › ${yol.join(" › ")}: yol yok`);
            assert.notEqual(kararli(b), kararli(a), `${c.ad} › ${yol.join(" › ")}: Kenya'yı göstermiyor (para dışı bilgi "Tümü"de bütün şubeleri gösterir)`);
            assert.match(kararli(b), /Nairobi/, `${c.ad} › ${yol.join(" › ")}: Nairobi yok`);
            assert.doesNotMatch(kararli(b), KENYA_IZ, `${c.ad} › ${yol.join(" › ")}: para dışı yolda Kenya'nın tutarı`);
            yolSil(tr, yol);
            yolSil(ke, yol);
          }
          const a = kararli(tr);
          const b = kararli(ke);
          assert.ok(a === b, `${c.ad}: para dışı yollar dışında Kenya şubesi çıktıyı değiştirdi. ${ilkFark(a, b)}`);
        });
      } else if (!neden) {
        test(`${c.ad}: çıktının tamamı Türkiye altınıyla aynı`, () => {
          const a = altinOku(`db/${c.ad}`);
          const ham = kararli(cikti.get(c.ad));
          const b = c.ad === "sabah-ozeti-gonderim" ? kararli(turkLirasiGrubunuBirlestir(JSON.parse(ham) as GonderimCiktisi)) : ham;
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

    secenek?.ek?.(() => o);
  });
}
