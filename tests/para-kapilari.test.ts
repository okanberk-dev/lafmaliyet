// Para kapıları (P10c; docs/PARA-BICIMI.md › P10c), veritabanısız kısım:
// - menünün fiyatı ana para biriminde: para birimi ana para birimi olmayan şube kalemin menüsüne alınmaz, ona şube fiyatı
//   yazılmaz, sabitlenmez (yabanciMenuSubesiHatasi); ürün kartı ve Yeni ürün böyle şubeyi önermez (urunKartiSubeleri);
//   kartta kalan böyle şubenin fiyatı yalnız kendi fiyatıdır, lira tabanı değil (yabanciSubeFiyati);
// - açılış öncesi kayıtların toplu ataması yabancı para birimli şubeye yazmaz (backfillForeignTargetText);
// - metinler sade Türkçe, "₺" ya da " TL" yazmaz, para biriminin adını tablodan söyler (ülke ya da para birimi sabiti yok);
// - eylemlerin kapıları yerinde (kaynağın sırası): fiyat eylemleri ekran kapısından sonra, sabit gider durdurma ve silme,
//   yatırım silme kaydın şubesiyle; harcamanın KDV'sine yabancı şube kapısı yok (kasa yolu KDV'yi şubenin para biriminde
//   yazar, geri alma onu reddetmemeli); para kaydı kilidi tutarlı hatırlatıcıyı ve ömrü dolmamış içe aktarma taslağını
//   sayar (ömrü dolmuş taslağı saymaz).
// Veritabanıyla: tests/para-kapilari-db.test.ts. Bütün adlar uydurmadır.
// Çalıştırma: npx tsx --test tests/para-kapilari.test.ts

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { backfillForeignTargetText } from "../src/lib/branch-backfill";
import { urunKartiSubeleri, yabanciMenuSubesiHatasi, yabanciSubeFiyati } from "../src/lib/menu/branches";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const root = join(__dirname, "..");
const read = turkceKaynak;
const TL_IZI = /₺|\bTL\b/;

test("menünün fiyatı ana para biriminde: ana para birimindeki şube serbest, öteki şube adıyla ve para biriminin adıyla reddedilir", () => {
  assert.equal(yabanciMenuSubesiHatasi({ name: "Tuzla", currency: "TRY" }), null);
  // Para birimi okunmamış satır (eski okuyucu, tohum) ana para birimi sayılır (anaParaSubesi)
  assert.equal(yabanciMenuSubesiHatasi({ name: "Marina" }), null);
  const ke = yabanciMenuSubesiHatasi({ name: "Mombasa", currency: "KES" });
  assert.ok(ke, "KES şubesi reddedilir");
  assert.match(ke, /^Mombasa şubesi Kenya şilini ile çalışıyor;/);
  assert.match(ke, /ürünün fiyatı Türk lirasıyla tutulur/);
  assert.doesNotMatch(ke, TL_IZI);
  // Tabloda olmayan para birimi de reddedilir (kod adıyla): kural para biriminden, Kenya'ya özgü değil
  const usd = yabanciMenuSubesiHatasi({ name: "Lagos", currency: "USD" });
  assert.match(usd ?? "", /^Lagos şubesi USD ile çalışıyor;/);
});

test("ürün kartının şubeleri: yabancı para birimli şube yalnız kalem orada menüdeyse kalır; yabancı şube yokken liste aynı", () => {
  const sube = (id: string, currency?: string) => ({ id, name: id, currency });
  const tr = [sube("tuzla", "TRY"), sube("marina", "TRY"), sube("kadikoy")];
  // Yabancı şube yok: liste olduğu gibi, sırası aynı (üyelik ne olursa olsun)
  assert.deepEqual(urunKartiSubeleri(tr, []), tr);
  assert.deepEqual(urunKartiSubeleri(tr, [{ branchId: "marina", onMenu: false }]), tr);
  const hepsi = [sube("tuzla", "TRY"), sube("mombasa", "KES"), sube("marina", "TRY")];
  // Üye değil ya da menüden çıkarılmış: önerilmez (menüye alınmaz)
  assert.deepEqual(
    urunKartiSubeleri(hepsi, []).map((b) => b.id),
    ["tuzla", "marina"],
  );
  assert.deepEqual(
    urunKartiSubeleri(hepsi, [{ branchId: "mombasa", onMenu: false }]).map((b) => b.id),
    ["tuzla", "marina"],
  );
  // Menüde: kalır (çıkarılabilsin), yeri aynı
  assert.deepEqual(
    urunKartiSubeleri(hepsi, [{ branchId: "mombasa", onMenu: true }]).map((b) => b.id),
    ["tuzla", "mombasa", "marina"],
  );
});

test("ürün kartında yabancı şubenin fiyatı: yalnız yürürlükteki kendi fiyatı; yoksa null, kendi L'si yoksa tek boy", () => {
  const t = Date.parse("2026-12-01T10:00:00.000Z");
  const satir = (priceMinor: number | null, priceMinorL: number, effectiveFrom: string) => ({ priceMinor, priceMinorL, effectiveFrom });
  const dun = "2026-11-30T02:00:00.000Z";
  const yarin = "2026-12-02T02:00:00.000Z";
  // Kendi fiyatı yok: satır yok, anı gelmemiş, "tabana dön" yürürlükte (taban orada satılmaz)
  assert.equal(yabanciSubeFiyati(true, [], t), null);
  assert.equal(yabanciSubeFiyati(true, [satir(45_000, 52_000, yarin)], t), null);
  assert.equal(yabanciSubeFiyati(true, [satir(45_000, 52_000, "2026-11-29T02:00:00.000Z"), satir(null, 0, dun)], t), null);
  // Yürürlükteki satır, dönüşümsüz
  assert.deepEqual(yabanciSubeFiyati(true, [satir(45_000, 52_000, dun), satir(60_000, 70_000, yarin)], t), { M: 450, L: 520, from: dun });
  // Kendi L'si yok (0): lira tabanına düşmez; tek boylu kalemde L yok
  assert.deepEqual(yabanciSubeFiyati(true, [satir(45_000, 0, dun)], t), { M: 450, L: 0, from: dun });
  assert.deepEqual(yabanciSubeFiyati(false, [satir(45_000, 52_000, dun)], t), { M: 450, L: 0, from: dun });
});

test("toplu atama: metin para biriminin adını söyler, Türk lirası işareti yazmaz", () => {
  const t = backfillForeignTargetText("Mombasa", "KES");
  assert.equal(t, "Mombasa şubesi Kenya şilini ile çalışıyor; işletme geneli kayıtlar Türk lirasıyla tutulur, o şubeye atanmaz. Türk lirasıyla çalışan bir şube seçin.");
  assert.doesNotMatch(t, TL_IZI);
  assert.match(backfillForeignTargetText("Lagos", null), /^Lagos şubesi şubenin para birimi ile çalışıyor;/);
});

test("kaynak: kodda ülke ya da para birimi sabiti yok; ayrım şubenin para biriminden", () => {
  for (const p of ["src/lib/menu/branches.ts", "src/server/menu/sale-items.ts", "src/server/actions/prices.ts", "src/server/actions/sale-item-branches.ts", "src/server/branch-backfill.ts", "src/lib/branch-backfill.ts", "src/server/data/branch-prices.ts", "src/app/panel/urunler/[id]/page.tsx", "src/app/panel/urunler/[id]/branches-card.tsx"]) {
    const src = read(p)
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n");
    assert.doesNotMatch(src, /"KES"|'KES'|"KE"|'KE'|Kenya/, `${p}: ülke ya da para birimi sabiti`);
  }
});

test("kaynak: fiyat eylemleri ekran kapısından sonra, araya veritabanı işi girmeden para birimini denetler; şube üyeliği merkezde reddeder", () => {
  const prices = read("src/server/actions/prices.ts");
  for (const ad of ["setBranchPrice", "applyBranchPrices", "pinBranch"]) {
    const govde = prices.slice(prices.indexOf(`export async function ${ad}(`));
    const kapi = govde.indexOf('await paraAcikOlmali("/panel/urunler/fiyatlar", branch.id);');
    const para = govde.indexOf("tabanParasiOlmali(branch);");
    const son = govde.indexOf("\nexport async function ", 10);
    assert.ok(kapi > 0 && para > kapi && (son < 0 || para < son), `${ad}: para birimi denetimi ekran kapısından sonra, kendi gövdesinde`);
    // Ekran kapısıyla denetim arasında okuma ya da yazım yok (tek bekleme ekran kapısının kendisi)
    assert.doesNotMatch(govde.slice(kapi, para), /await [^p]/, `${ad}: denetimden önce veritabanı işi yok`);
  }
  const panel = read("src/server/actions/sale-item-branches.ts");
  const govde = panel.slice(panel.indexOf("export async function setPanelBranchPrice("));
  assert.ok(govde.indexOf("yabanciMenuSubesiHatasi(sube)") > govde.indexOf('await paraAcikOlmali("/panel/urunler", d.branchId);'), "setPanelBranchPrice: denetim ekran kapısından sonra");
  // Üyelik: setSaleItemBranches (ürün kartı, Yeni ürün, öneri onayı) açılan şubeyi denetler, yazımdan önce
  const sale = read("src/server/menu/sale-items.ts");
  const set = sale.slice(sale.indexOf("export async function setSaleItemBranches("));
  assert.ok(set.indexOf("yabanciMenuSubesiHatasi(") > 0 && set.indexOf("yabanciMenuSubesiHatasi(") < set.indexOf("tx.insert(s.saleItemBranches)"), "üyelik denetimi yazımdan önce");
  // Yeni ürün penceresi ve öneri onayı yalnız ana para birimindeki kasaları önerir
  assert.match(read("src/app/panel/urunler/page.tsx"), /const selling = tillBranches\(branchList\)\.filter\(anaParaSubesi\);/);
  assert.match(read("src/app/panel/onaylar/page.tsx"), /const selling = tillBranches\(branchRows\)\.filter\(anaParaSubesi\);/);
});

test("kaynak: sabit gider durdurma ve silme, yatırım silme kaydın şubesini denetler; harcamanın geri alınması kasa bağını para birimiyle kurar, KDV'yi reddetmez", () => {
  const costs = read("src/server/actions/costs.ts");
  const govde = (ad: string) => {
    const bas = costs.indexOf(`export async function ${ad}(`);
    return costs.slice(bas, costs.indexOf("\nexport async function ", bas + 10));
  };
  assert.match(govde("endFixedExpense"), /if \(!row\) throw new UserError\("Gider bulunamadı"\);\n(\s*\/\/.*\n)*\s*await ayniParaKaydi\(row\.branchId\);/);
  assert.match(govde("deleteFixedExpense"), /if \(once\) await ayniParaKaydi\(once\.branchId\);\n\s*const deleted = await db\.transaction/);
  assert.match(govde("deleteInvestment"), /if \(once\) await ayniParaKaydi\(once\.branchId\);\n\s*const \[d\] = await db\.delete\(s\.investments\)/);
  const exp = read("src/server/actions/expenses.ts");
  assert.match(exp, /if \(out && !taken && satirGorunur\(out\.branchId, me\) && kutukParasi\(kutuk, out\.branchId\)\.birim === para\.birim\) \{/);
  // Bağımsız inceleme: KDV kapısı Kenya kasasının KDV'li harcamasının geri alınmasını reddediyordu (kaldırıldı; davranışı
  // tests/para-kapilari-db.test.ts sınar). Yabancı şubenin harcaması Vergi'ye girmez: KDV zinciri paraBranchWhere ile okur
  assert.doesNotMatch(exp, /YABANCI_FIS_KDV|link\.vat != null &&/, "harcamanın KDV'sine yabancı şube kapısı yok");
  assert.match(read("src/server/data/vergi.ts"), /paraBranchWhereWithShared\(s\.expenseEntries\.branchId, ALL_BRANCHES, branches\)/, "Vergi'nin KDV zinciri yabancı şubeyi saymaz");
});

test("kaynak: para kaydı kilidi tutarlı hatırlatıcıyı ve ömrü dolmamış içe aktarma taslağını sayar", () => {
  const src = read("src/server/actions/branches.ts");
  const kilit = src.slice(src.indexOf("async function paraKaydiVar"));
  assert.match(kilit, /varMi\(s\.reminders, sql`\$\{s\.reminders\.amount\} is not null`\),/);
  assert.match(kilit, /varMi\(s\.perakendeIceAktarmalar, canliTaslakKosulu\(\)\),/);
  // Ömür kuralı tek yerde: uygulamanın ve yeniden önizlemenin bayat denetiminin tersi
  const ice = read("src/server/perakende/ice-aktarma.ts");
  assert.match(ice, /export const canliTaslakKosulu = \(\) => sql<boolean>`\$\{A\.durum\} = 'taslak' and not \(\$\{bayatKosulu\(\)\}\)`;/);
  assert.match(ice, /const bayatKosulu = \(\) => sql<boolean>`\$\{A\.onizlendiAt\} < now\(\) - make_interval\(hours => \$\{ICE_TASLAK_OMRU_SAAT\}::int\)`;/);
});
