// Ekrandan seçilen yanıt karta ulaşır (docs/ASISTAN-SES.md › Sesle iş yapma): ajan gizli seçeneği görmez, seçileni girdiye panel yazar.
// Sorunun alanı işin girdi şemasında yoksa seçim yitip kart ajanın eski değeriyle açılabilirdi; her iş ve her soru kaynaktan taranır.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DOGRUDAN_ARACLAR } from "../src/lib/asistan-ses/op-araclari";
import { secenekGizli } from "../src/lib/asistan-ses/soylenen";
import { OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import { secimiYaz } from "../src/server/asistan-ses/islem";
import { soruAlanlari } from "./helpers/soru-alani-tarama";

/** Sorunun düğmesi ajana açık gider: seçenekleri panelin yazdığı gün, dönem ya da boydur, hiçbirinde tutar yoktur */
const AJANA_ACIK = ["gun", "tekrar", "boy"];
/** Tarama adla iner, fazlasını bulur: bu işlerde o soru çıkmaz */
const SORULMAZ: Partial<Record<OpName, readonly string[]>> = {
  // Kapsam sorusu yalnız ücrette ve ay bazlı ayarda (monthAmbiguity `topic`); hatırlatıcı "tekrar" sorar
  hatirlatici_ekle: ["kapsam"],
};

describe("sorunun alanı", () => {
  const alanlar = soruAlanlari();

  test("tarama her işin önizlemesini bulur", () => {
    assert.deepEqual([...alanlar.keys()].sort(), [...OP_NAMES].sort());
    assert.ok(alanlar.get("faturasiz_alim_vadesi")?.has("gun"));
    assert.ok(alanlar.get("faturasiz_alim_ertele")?.has("tedarikci"));
    assert.ok(alanlar.get("hammadde_bilgisi_duzenle")?.has("sayimGrubu"));
  });

  test("sesle doğrudan istenen her işte: seçim ya ajana açık gider ya da girdiye yazılır", () => {
    const yiten: string[] = [];
    for (const is of DOGRUDAN_ARACLAR) {
      for (const alan of alanlar.get(is) ?? []) {
        if (SORULMAZ[is]?.includes(alan)) continue;
        const gizli = secenekGizli({ field: alan, options: [{ label: "13 Ocak 2027", value: "13 Ocak 2027" }] }, is);
        if (AJANA_ACIK.includes(alan) ? gizli : secimiYaz(is, {}, { [alan]: "13 Ocak 2027" }).yazilmayan.length) yiten.push(`${is}: ${alan}`);
      }
    }
    assert.deepEqual(yiten, []);
  });
});
