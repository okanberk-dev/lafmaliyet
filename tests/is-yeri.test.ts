// Ekrandaki açıklama ve örneklerin sözü şubenin iş türüne bakar, dile değil (docs/DIL.md › Mağazanın sözü):
// src/lib/branch-features.ts kapsaminIsYeri. Uydurma şubeler.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createElement } from "react";

import { giderMetin } from "../src/app/panel/giderler/gider-metin";
import { harcamaMetin } from "../src/app/panel/harcamalar/harcama-metin";
import { hatirlaticiMetin } from "../src/app/panel/hatirlaticilarim/hatirlatici-metin";
import { hesapMetin } from "../src/app/panel/hesap/hesap-metin";
import { kasaCikanMetin } from "../src/app/panel/kasa/cikan-metin";
import { kasaFormMetin } from "../src/app/panel/kasa/form-metin";
import { kontrolMetin } from "../src/app/panel/kontrol/kontrol-metin";
import { kayipMetin } from "../src/app/panel/raporlar/kayip/kayip-metin";
import { ayBilgisiMetin } from "../src/app/panel/satislar/ay-bilgisi-metin";
import { vardiyaMetin } from "../src/app/panel/vardiya/vardiya-metin";
import { kabukMetin } from "../src/components/panel/kabuk-metin";
import { canliMetin } from "../src/components/panel/live/canli-metin";
import { kapsaminIsYeri } from "../src/lib/branch-features";
import { ALL_BRANCHES, kumeKapsami, type BranchRow } from "../src/lib/branches";
import { onayKasaMetin } from "../src/lib/onaylar-kasa-metin";
import { onayMetin } from "../src/lib/onaylar-metin";

import { KAFE_SOZU } from "./helpers/kafe-sozu";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const sube = (id: string, x: Partial<BranchRow> = {}): BranchRow =>
  ({ id, name: id, kind: "fiziksel", active: true, businessType: "kafe", sector: null, country: "TR", currency: "TRY", locale: "tr", features: {}, ...x }) as BranchRow;

const kafe1 = sube("uydurma-kafe");
const kafe2 = sube("obur-kafe");
const yurtDisiKafe = sube("yurt-disi-kafe", { country: "KE", currency: "KES", locale: "en" });
const magaza = sube("uydurma-magaza", { businessType: "perakende", country: "KE", currency: "KES", locale: "en" });
const turkceMagaza = sube("turkce-magaza", { businessType: "perakende" });

test("tek şube: perakendede mağaza, kafede kafe; ülkeye, para birimine ve dile bakmaz", () => {
  const kutuk = [kafe1, kafe2, yurtDisiKafe, magaza, turkceMagaza];
  assert.equal(kapsaminIsYeri(kafe1.id, kutuk), "kafe");
  assert.equal(kapsaminIsYeri(yurtDisiKafe.id, kutuk), "kafe", "İngilizce konuşan yurt dışı kafesi de kafe");
  assert.equal(kapsaminIsYeri(magaza.id, kutuk), "magaza");
  assert.equal(kapsaminIsYeri(turkceMagaza.id, kutuk), "magaza", "Türkçe konuşan Türkiye mağazası da mağaza");
});

test("Tümü: görünen açık şubeler arasında perakende varsa karma, yoksa kafe (bugünkü metin)", () => {
  assert.equal(kapsaminIsYeri(ALL_BRANCHES, [kafe1, kafe2]), "kafe");
  assert.equal(kapsaminIsYeri(ALL_BRANCHES, [kafe1, kafe2, yurtDisiKafe]), "kafe");
  assert.equal(kapsaminIsYeri(ALL_BRANCHES, [kafe1, kafe2, magaza]), "karma");
  assert.equal(kapsaminIsYeri(ALL_BRANCHES, [kafe1, kafe2, { ...magaza, active: false }]), "kafe", "kapalı mağaza sayılmaz");
  assert.equal(kapsaminIsYeri("bilinmeyen-sube", [kafe1, magaza]), "kafe", "tanınmayan seçim bugünkü gibi");
});

test("şubelerle sınırlı yönetici: Tümü'sü kendi şubeleri", () => {
  assert.equal(kapsaminIsYeri(kumeKapsami([kafe1.id, kafe2.id], false), [kafe1, kafe2, magaza]), "kafe");
  assert.equal(kapsaminIsYeri(kumeKapsami([kafe1.id, magaza.id], false), [kafe1, kafe2, magaza]), "karma");
  assert.equal(kapsaminIsYeri(kumeKapsami([magaza.id], false), [kafe1, kafe2, magaza]), "magaza");
});

// ---------------------------------------------------------------------------
// Sözler: kafenin metninin mağazaya yazılanı (iki dilde)
// ---------------------------------------------------------------------------

/** [katalog, kafenin anahtarı, mağazanınki]: kafeninki en az bir dilde kafeye özgü, mağazanınki hiçbir dilde değil */
const oku = (katalog: { tr: object; en: object }, dil: "tr" | "en", yol: string): string => {
  const v = yol.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], katalog[dil]);
  return typeof v === "function" ? String((v as (...a: string[]) => string)("X", "Y", "Z")) : String(v);
};

const CIFTLER: [string, { tr: object; en: object }, string, string][] = [
  ["arama", kabukMetin, "arama.kisaIpucu", "arama.magazaIpucu"],
  ["arama", kabukMetin, "arama.uzunIpucu", "arama.magazaIpucu"],
  ["onaylar", onayMetin, "personelinOnerileriVeIstekleri", "personelinIstekleriMagaza"],
  ["onaylar", onayMetin, "personelinOnerileriVeIstekleri", "personelinIstekleriKarma"],
  ["onaylar", onayMetin, "son30GundePersonel", "son30GundeMagaza"],
  ["onaylar", onayMetin, "son30GundePersonel", "son30GundeKarma"],
  ["kapalı gün", onayKasaMetin, "kasaRaporuKasadanCikan", "kasaRaporuKasadanCikanMagaza"],
  ["vardiya", vardiyaMetin, "gununKutusunaSaatleriYazin", "gununKutusunaMagaza"],
  ["vardiya", vardiyaMetin, "kutularaSaatleriYazin10", "kutularaSaatleriMagaza"],
  ["vardiya", vardiyaMetin, "saatleriYazin101818", "saatleriMagaza"],
  ["vardiya", vardiyaMetin, "saatleriYazin1018", "saatleriMagaza"],
  ["harcama", harcamaMetin, "orKahveseverStoryInstagram", "orMagazaHarcamasi"],
  ["gider", giderMetin, "orYatirim", "orYatirimMagaza"],
  ["hatırlatıcı", hatirlaticiMetin, "hizliOrnek", "hizliOrnekMagaza"],
  ["hatırlatıcı", hatirlaticiMetin, "form.neOrnek", "form.neOrnekMagaza"],
  ["kontrol", kontrolMetin, "orBarTezgahiHazir", "orVitrinHazir"],
  ["kontrol", kontrolMetin, "orBarBuzdolabiSicakligi", "orDepoSicakligi"],
  ["kontrol", kontrolMetin, "orEksikMalzeme", "orEksikUrun"],
  ["kontrol", kontrolMetin, "orBarSalonKaraoke", "orKasaReyonDepo"],
  ["kasadan çıkan", kasaCikanMetin, "cashOutDialog.orPatronaBankayaTedarikciye", "cashOutDialog.orKimeMagaza"],
  ["kasadan çıkan", kasaCikanMetin, "cashOutDialog.orMigros", "cashOutDialog.orYerMagaza"],
  ["kasadan çıkan", kasaCikanMetin, "cashOutDialog.orSutBuz", "cashOutDialog.orAciklamaMagaza"],
  ["kasa formu", kasaFormMetin, "cashForm.orBuzBozukPara", "cashForm.orBozukParaMagaza"],
  ["kasa formu", kasaFormMetin, "cashForm.orSutBuzIstege", "cashForm.orAciklamaMagaza"],
  ["ay bilgisi", ayBilgisiMetin, "odenmezIpucu", "odenmezIpucuMagaza"],
  ["kayıp önleme", kayipMetin, "kayipNasil", "kayipNasilMagaza"],
  ["hesap", hesapMetin, "parola.aciklama", "parola.aciklamaMagaza"],
  ["uyarılar", canliMetin, "ses.susturulduNeden", "magaza.susturulduNeden"],
  ["uyarılar", canliMetin, "bildirim.acildiNot", "magaza.acildiNot"],
  ["uyarılar", canliMetin, "bildirim.neden", "magaza.neden"],
  ["uyarılar", canliMetin, "cikis.sustu", "magaza.sustu"],
  ["uyarılar", canliMetin, "cikis.secilmedi", "magaza.secilmedi"],
  ["uyarılar", canliMetin, "cikis.yalnizNot", "magaza.yalnizNot"],
  ["uyarılar", canliMetin, "cikis.varsayilanNot", "magaza.varsayilanNot"],
];

test("mağazaya yazılan sözde kafeye özgü söz yok, iki dilde", () => {
  for (const [ad, katalog, kafe, magazanin] of CIFTLER)
    for (const dil of ["tr", "en"] as const) {
      const m = oku(katalog, dil, magazanin);
      assert.notEqual(m, "undefined", `${ad} ${magazanin} ${dil}`);
      assert.deepEqual(m.match(KAFE_SOZU), null, `${ad} ${magazanin} ${dil}: ${m}`);
      assert.notEqual(oku(katalog, dil, kafe), "undefined", `${ad} ${kafe} ${dil}`);
    }
});

test("kasadan çıkanın yer örneği: mağazada her ülkede geçerli söz, zincir adı yalnız kafede", () => {
  for (const dil of ["tr", "en"] as const) assert.doesNotMatch(oku(kasaCikanMetin, dil, "cashOutDialog.orYerMagaza"), /Migros/);
  // Pencere sunucu çiziminde açılmaz: seçimi kaynakta denetlenir
  const pencere = readFileSync("src/app/panel/kasa/cash-out-dialog.tsx", "utf8");
  assert.match(pencere, /harcama \? \(kafe \? m\.cashOutDialog\.orMigros : m\.cashOutDialog\.orYerMagaza\)/);
  assert.equal(pencere.split("orMigros").length, 2, "başka yerde kullanılmaz");
});

test("arama düğmesi: mağazada ekran arar, kafede bugünkü ipucu", async () => {
  istemciKancalari("/panel");
  const { SearchTrigger } = await import("../src/components/panel/command-palette");
  const { DilSaglayici } = await import("../src/components/dil/dil-saglayici");
  const dugme = async (dil: "tr" | "en", magaza: boolean) => metin(await ciz(createElement(DilSaglayici, { dil } as never, createElement(SearchTrigger, { onClick: () => {}, magaza })))).replace(/\s+/g, " ").trim();
  assert.match(await dugme("en", true), /^Search screens/);
  assert.match(await dugme("tr", true), /^Ekran ara/);
  assert.match(await dugme("en", false), /^Screens, products, ingredients/);
  assert.match(await dugme("tr", false), /^Ekran, ürün, hammadde/);
});
