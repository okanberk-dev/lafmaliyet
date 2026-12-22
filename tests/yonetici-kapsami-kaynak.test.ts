// Yöneticinin şube kapsamı, kaynak taramaları (docs/ROLLER.md › Şubelerle sınırlı yönetici; kapalı varsayılan K5):
// - T1: kayıt ile kod aynı: KAPSAMLI_EYLEMLER = sınıflı kapısı olan sunucu eylemleri, KAPSAMLI_YUZEYLER = sınıflı panel sayfaları;
// - T2, T3: yöneticiyi ya da şubesizi serbest okuyan deyim ve "Tümü" karşılaştırması işaretli ya da bekleyenler listesinde
//   (sayı yalnız azalır; yeni kod işaretsiz ekleyemez);
// - T4: DEFAULT_BRANCH_ID yeni dosyaya girmez; T5: getCurrentUser okuyan her dosyada rota kapısı ya da işaret;
// - T6: tam kütük okuması işaretli; T7: bayrağı kapatan yazım yalnız izinli yerde; T8: fırsatçı iş yapan sınıflı dosyada işaret;
// - T9: şubesi boş olabilen her sütunun sınıfı yazılı; T10: bütün şubelere uygulanan tabloya yazan eylem G reddini çağırır;
// - T11: oturum okuyan her rota işleyicisi isteğin tutucusunu kurar; eylemler attempt ya da tutucuyla ile (bekleyenler hariç).
// Çalıştırma: npx tsx --test tests/yonetici-kapsami-kaynak.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { KAPSAMLI_EYLEMLER, KAPSAMLI_YUZEYLER, SUBESIZ_SINIF } from "../src/lib/yonetici-kapsami";

import {
  BEKLEYEN_GENEL,
  BEKLEYEN_ISARETLER,
  BEKLEYEN_KISKAC,
  BEKLEYEN_SUBESIZ,
  BEKLEYEN_TUTUCU,
  BEKLEYEN_VARSAYILAN_SUBE,
} from "./helpers/yonetici-kapsami-bekleyen";
import {
  dosyalar,
  genelYazanDosyalar,
  ISARET,
  isaretsizSayim,
  KOKLER,
  sarilmamisRotalar,
  SERBEST_DEYIMLER,
  sinifliEylemler,
  sinifliSayfalar,
  subesizSutunlar,
  TUMU_DEYIMLERI,
  tutucusuzEylemler,
  varsayilanSubeDosyalari,
} from "./helpers/yonetici-kapsami-tarama";

const root = process.cwd();
const oku = (f: string) => readFileSync(f, "utf8");

/** Bekleyen sayım: her dosyanın bugünkü sayısı kayıttakinden büyük olamaz, kayıtsız dosyada sıfır */
function azalir(simdi: Record<string, number>, kayit: Readonly<Record<string, number>>, ne: string) {
  const fazla = Object.entries(simdi)
    .filter(([f, n]) => n > (kayit[f] ?? 0))
    .map(([f, n]) => `${f}: ${n} (bekleyen ${kayit[f] ?? 0})`);
  assert.deepEqual(fazla, [], `${ne}: işaretsiz yeni geçiş; satırın üstüne "// yönetici-kapsamı: <sınıf> <neden>" yazın ya da kuralı uygulayın`);
}

test("T1: kayıt ile kod aynı (sınıflı eylemler ve sayfalar)", () => {
  assert.deepEqual(sinifliEylemler(root), { ...KAPSAMLI_EYLEMLER });
  assert.deepEqual(sinifliSayfalar(root), { ...KAPSAMLI_YUZEYLER });
});

test("T2: yöneticiyi ya da şubesizi serbest okuyan deyimler işaretli ya da bekleyen", () => {
  azalir(isaretsizSayim(root, KOKLER, SERBEST_DEYIMLER), BEKLEYEN_ISARETLER, "T2");
});

test("T3: \"Tümü\" karşılaştırmaları işaretli ya da bekleyen (kapsamlı yönetici hepsi görmez)", () => {
  azalir(isaretsizSayim(root, KOKLER, TUMU_DEYIMLERI), BEKLEYEN_KISKAC, "T3");
});

test("T4: DEFAULT_BRANCH_ID yeni dosyaya girmez (kapsamlıda yazımın varsayılanı kapsamVarsayilani)", () => {
  const yeni = varsayilanSubeDosyalari(root).filter((f) => !BEKLEYEN_VARSAYILAN_SUBE.includes(f) && f !== "src/lib/yonetici-kapsami.ts");
  assert.deepEqual(yeni, []);
});

test("T5: getCurrentUser okuyan her dosyada rota kapısı ya da işaret", () => {
  const eksik = KOKLER.flatMap((k) => dosyalar(root, k))
    .filter((f) => f !== "src/server/auth/dal.ts" && /\bgetCurrentUser\(\)/.test(oku(f)))
    .filter((f) => !/\bkapsamKapisi\(/.test(oku(f)) && !ISARET.test(oku(f)));
  assert.deepEqual(eksik, []);
});

test("T6: tam kütük okuması (listBranchesTam) her çağrıda işaretli", () => {
  for (const f of KOKLER.flatMap((k) => dosyalar(root, k))) {
    const satirlar = oku(f).split("\n");
    satirlar.forEach((s, i) => {
      if (/\blistBranchesTam\(/.test(s) && !/function listBranchesTam/.test(s)) assert.match(`${satirlar[i - 1]}\n${s}`, /yönetici-kapsamı: tam-kutuk \S/, `${f}:${i + 1}`);
    });
  }
});

test("T7: bayrağı kapatan yazım (branchScoped: false) yalnız izinli yerde (I5)", () => {
  const IZINLI = new Set<string>(["src/server/db/schema/temel.ts"]);
  const yazan = KOKLER.flatMap((k) => dosyalar(root, k)).filter((f) => /branchScoped: false|branch_scoped = false/.test(oku(f)));
  assert.deepEqual(
    yazan.filter((f) => !IZINLI.has(f)),
    [],
  );
});

test("T8: sınıflı rota ya da eylem dosyasında yanıttan sonraki iş (after) işaretli", () => {
  const sinifli = new Set([...Object.keys(KAPSAMLI_EYLEMLER).map((k) => k.split("#")[0]!), ...dosyalar(root, "src/app").filter((f) => /kapsamKapisi\(\w+, "\w+"\)/.test(oku(f)))]);
  for (const f of sinifli) if (/\bafter\(/.test(oku(f))) assert.match(oku(f), /yönetici-kapsamı: kapali fırsatçı/, f);
});

test("T9: şubesi boş olabilen her sütunun sınıfı SUBESIZ_SINIF'te (kayıtsız G sayılır)", () => {
  const kayitsiz = subesizSutunlar(root).filter((k) => !SUBESIZ_SINIF[k]);
  assert.deepEqual(kayitsiz.filter((k) => !BEKLEYEN_SUBESIZ.includes(k)), []);
  for (const [k, v] of Object.entries(SUBESIZ_SINIF)) if (v.sinif === "T") assert.ok(v.kanit.trim().length > 10, `${k}: T'nin kanıtı`);
});

test("T10: bütün şubelere uygulanan tablolara yazan eylem genelYazimRet çağırır", () => {
  const eksik = genelYazanDosyalar(root).filter((f) => !oku(f).includes("genelYazimRet("));
  assert.deepEqual(eksik.filter((f) => !BEKLEYEN_GENEL.includes(f)), []);
});

test("T11: oturum okuyan her rota işleyicisi sarılı; eylemler isteğin tutucusunu kurar (bekleyenler hariç)", () => {
  assert.deepEqual(sarilmamisRotalar(root), []);
  assert.deepEqual(
    tutucusuzEylemler(root).filter((k) => !BEKLEYEN_TUTUCU.includes(k)),
    [],
    "yeni eylem attempt ya da tutucuyla ile sarılmalı (src/server/auth/istek-tutucusu.ts)",
  );
});

test("bekleyen listeleri gerçek: listedeki her dosya hâlâ var ve sayı güncel (liste yalnız küçülür)", () => {
  const simdi = isaretsizSayim(root, KOKLER, SERBEST_DEYIMLER);
  const eski = Object.keys(BEKLEYEN_ISARETLER).filter((f) => !(f in simdi));
  assert.deepEqual(eski, [], "işaretlenmiş ya da silinmiş dosyayı BEKLEYEN_ISARETLER'den çıkarın");
  const tutucu = tutucusuzEylemler(root);
  assert.deepEqual(
    BEKLEYEN_TUTUCU.filter((k) => !tutucu.includes(k)),
    [],
    "sarılmış eylemi BEKLEYEN_TUTUCU'dan çıkarın",
  );
});
