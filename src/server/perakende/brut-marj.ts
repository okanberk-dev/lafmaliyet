import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import type { SalesLine } from "@/lib/calc/types";
import type { Role } from "@/lib/constants";
import { gecerliKdvKodu, kdvOrani } from "@/lib/perakende/vergi";
import { bolumTipteAcik, type SubeTipi } from "@/lib/sube-tipi";
import { yabanciBrutMarj, type BrutMarjUrunu, type YabanciBrutMarj } from "@/lib/yabanci-brut-marj";
import { getDb, schema as s, type DB } from "@/server/db";

import { kdvVarsayilaniOku, maliyetGorur } from "./katalog";

/**
 * Yabancı mağazanın brüt marjının ürün bilgisi (PN12, K-12a; src/lib/yabanci-brut-marj.ts, docs/PARA-BICIMI.md › PN12): satış
 * satırlarının bağlı olduğu katalog ürünlerinin alış maliyeti (alt birimde) ve geçerli KDV oranı (ürünün vergi kodu, boşsa
 * mağazanın kayıtlı varsayılanı, o da yoksa ülkenin varsayılanı: src/lib/perakende/vergi.ts gecerliKdvKodu; kasanın menüsüyle
 * aynı kural). Yalnız şubenin KENDİ kataloğu okunur (başka şubenin kimliği sonuçta yok: bilinmeyen sayılır).
 *
 * Alış maliyeti yalnız onu gören rolün (maliyetGorur; docs/PERAKENDE-KATALOG.md §4): öbür rolde null döner ve hiçbir okuma
 * yapılmaz. Bağlı satır yoksa (kafe, katalog bağı gelmemiş mağaza) da okuma yok: boş tablo. Yalnız yabancı şubenin Genel
 * bakış ve Gelir-gider görünümü çağırır; Türkiye şubeleri ve "Tümü" bu dosyaya inmez
 */
export async function brutMarjUrunleri(
  db: DB,
  role: Role | null | undefined,
  sube: { id: string; country: string | null },
  lines: readonly Pick<SalesLine, "perakendeBaglari">[],
): Promise<Map<number, BrutMarjUrunu> | null> {
  if (!maliyetGorur(role)) return null;
  const ids = [...new Set(lines.flatMap((l) => (l.perakendeBaglari ?? []).map((b) => b.id)))];
  if (!ids.length) return new Map();
  const t = s.perakendeUrunler;
  const [rows, varsayilan] = await Promise.all([
    db
      .select({ id: t.id, alis: t.alisMaliyeti, vergiKodu: t.vergiKodu })
      .from(t)
      .where(and(eq(t.branchId, sube.id), inArray(t.id, ids))),
    kdvVarsayilaniOku(db, sube.id),
  ]);
  return new Map(
    rows.map((r): [number, BrutMarjUrunu] => {
      const oran = kdvOrani(gecerliKdvKodu(r.vergiKodu, sube.country, varsayilan), sube.country);
      return [r.id, { alis: r.alis, kdv: oran ? oran.oran / 100 : null }];
    }),
  );
}

/**
 * Notta brüt marjın yeri söylenir mi (kdvHaricNotu `brut`): mağazada, alış maliyetini gören rolde. Satış satırı olmayan ayda
 * kart çizilmez ama not yine bunu söyler: "Türk lirası reçeteleriyle hesaplandığı için gösterilmez" mağazada doğru neden değil
 */
export function brutMarjNotta(role: Role | null | undefined, scope: string, branches: readonly (SubeTipi & { id: string })[]): boolean {
  const sube = branches.find((b) => b.id === scope);
  return maliyetGorur(role) && sube !== undefined && bolumTipteAcik("brutMarj", sube);
}

/**
 * Yabancı şubenin görünümündeki brüt marj, ay ay (Genel bakış bir ay, Gelir-gider yılın sütunları). Çizilmez (null): ülkenin
 * KDV oranı bilinmiyor (`ds.yabanciKdv.oran` boş: KDV hariç ciro yok, P11'in kapısı), seçili kapsam kütükte bir şube
 * değil, şubenin iş türü perakende değil (bolumTipteAcik "brutMarj"; kafenin maliyeti reçeteyle kurulur), görenin rolü
 * alış maliyetini görmüyor ya da verilen aylarda satış satırı yok. Satırlar motorun ayın satış satırları (`ds.salesLines`):
 * Satışlar ve aylık modelle aynı satırlar
 */
export async function yabanciBrutMarjlari(
  role: Role | null | undefined,
  scope: string,
  branches: readonly (SubeTipi & { id: string; country?: string | null })[],
  ds: { salesLines: readonly SalesLine[]; yabanciKdv?: { oran: number | null } },
  months: readonly string[],
): Promise<Map<string, YabanciBrutMarj> | null> {
  const sube = branches.find((b) => b.id === scope);
  if (ds.yabanciKdv?.oran == null || !sube || !bolumTipteAcik("brutMarj", sube)) return null;
  const aylar = new Set(months);
  const lines = ds.salesLines.filter((l) => aylar.has(l.month));
  if (!lines.length) return null;
  const urunler = await brutMarjUrunleri(getDb(), role, { id: sube.id, country: sube.country ?? null }, lines);
  if (!urunler) return null;
  const out = new Map<string, YabanciBrutMarj>();
  for (const m of months) {
    const ay = lines.filter((l) => l.month === m);
    if (ay.length) out.set(m, yabanciBrutMarj(ay, urunler));
  }
  return out;
}
