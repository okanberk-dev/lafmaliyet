// Kafenin Yardım'ının kaydı (tests/fixtures/yardim-kafe.golden.json): mağazanın Yardım'ı eklenmeden önceki ana dalda ölçüldü.
// Yardım'ın ortak parçaları (soru araması, günün adımları, müdürün kartı, "Ekranlar") mağazayla paylaşılır; mağaza için yapılan
// değişiklik kafenin sayfasını değiştirirse tests/yonetici-kapsami-sizinti-db.test.ts düşer. Ölçülen: sayfanın yazıları,
// bağlantıları ve ekran okuyucu adları, istemciye giden arama metni dahil. Görünüm (sınıf, simge) ölçülmez.
//
// Kafenin Yardım'ı ya da menüsü bilerek değiştiyse kayıt yenilenir (fark önce okunur):
//   YARDIM_SABIT_YAZ=1 TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-sizinti-db.test.ts

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ALL_BRANCHES } from "../../src/lib/branches";
import type { Kisi } from "./panel-supurmesi";
import { yorumsuz } from "./yorumsuz";

const DOSYA = join(process.cwd(), "tests/fixtures/yardim-kafe.golden.json");
export const YARDIM_SABIT_YAZ = process.env.YARDIM_SABIT_YAZ === "1";

const YONETICI = "/panel/yardim";
const PERSONEL = "/panel/yardim/personel";
/** Mağaza seçili olmayan her okuyan: ad, kişi, sayfa, seçili şube */
export const YARDIM_GORUNUMLERI: readonly (readonly [string, Kisi, string, string | null])[] = [
  ["yönetici, seçim yok", "genel", YONETICI, null],
  ["yönetici, Tümü", "genel", YONETICI, ALL_BRANCHES],
  ["yönetici, Tuzla", "genel", YONETICI, "tuzla"],
  ["yönetici, Marina", "genel", YONETICI, "marina"],
  ["iki kafeyle sınırlı yönetici", "n", YONETICI, null],
  ["personelinki, yönetici, Tümü", "genel", PERSONEL, ALL_BRANCHES],
  ["personelinki, yönetici, Tuzla", "genel", PERSONEL, "tuzla"],
  ["personelinki, tek kafeyle sınırlı yönetici", "t", PERSONEL, null],
  ["personelinki, kafenin müdürü", "mudur", PERSONEL, null],
  ["personelinki, kafenin personeli", "personel", PERSONEL, null],
  ["personelinki, şubesiz personel", "subesiz", PERSONEL, null],
];

type Dugum = { props?: Record<string, unknown> };
/**
 * Dil altyapısı ölçülmez: ağacın en dışındaki Türkçe dil kökü (DilKoku ve yükleme iskeleti) ile Türkçe seçili `dil` prop'ları
 * atılır. Başka dil atılmaz; ekrandaki yazı HTML'de olduğu gibi karşılaştırılır (docs/DIL.md)
 */
function dilsiz(agac: string): string {
  let kok = JSON.parse(agac, (k, v: unknown) => (k === "dil" && v === "tr" ? undefined : v)) as Dugum;
  const ic = kok.props?.children as Dugum | undefined;
  if (kok.props?.fallback && ic?.props?.istek === "tr" && !("dil" in ic.props)) kok = ic.props.children as Dugum;
  return JSON.stringify(kok);
}

/** Ekrana yazılan her şey, görünüm atılmış: sınıflar, simgelerin çizimi ve React'in ürettiği kimlikler dışarıda */
function icerik({ agac, html }: { agac: string; html: string }): string {
  const duzHtml = yorumsuz(html.replace(/<svg[\s\S]*?<\/svg>/g, ""))
    .replace(/ (?:class|style)="[^"]*"/g, "")
    .replace(/ (?:id|for|name|aria-controls|aria-labelledby|aria-describedby)="[^"]*(?:_[rR]_|:[rR]|«)[^"]*"/g, "");
  const duzAgac = dilsiz(agac).replace(/"(?:className|strokeWidth|size|tone)":(?:"(?:[^"\\]|\\.)*"|[\d.]+),?/g, "");
  return `${duzAgac}\n${duzHtml}`;
}

export function yardimOzeti(sayfa: { agac: string; html: string }): string {
  const metin = icerik(sayfa);
  return `${metin.length} harf, sha256 ${createHash("sha256").update(metin).digest("hex")}`;
}

export const yardimSabiti = (): Record<string, string> => JSON.parse(readFileSync(DOSYA, "utf8")) as Record<string, string>;
export const yardimSabitiniYaz = (olcum: Record<string, string>) => writeFileSync(DOSYA, `${JSON.stringify(olcum, null, 2)}\n`);
