// Mağaza belgelerinin "onay bekliyor" bildirimi (src/lib/perakende/magaza-bildirim.ts): zilin satırları ve telefon
// bildiriminin metni, iki dilde; satırın kimliği sayıdan ve en yeni sürümden; para, beklenen, fark ve adet yok. Zilin
// "yüklenemedi" satırı (src/lib/bell-failed.ts) ve ince katmanların bağlantısı kaynağıyla.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { failedBellRows } from "../src/lib/bell-failed";
import { gunSonuRetSatirlari, MAGAZA_BILDIRIM_METINLERI, magazaPushMetni, magazaZilSatirlari, onayGrubuBasligi, subeliYol, type MagazaBekleyenleri } from "../src/lib/perakende/magaza-bildirim";
import { MAGAZA_GUNU_METINLERI } from "../src/lib/perakende/magaza-gunu";

const read = (f: string) => readFileSync(f, "utf8");
const bos = { sayi: 0, id: null, surum: 0 };
const nairobi = (o: Partial<MagazaBekleyenleri> = {}): MagazaBekleyenleri => ({ subeId: "nairobi", subeAdi: "Nairobi", dil: "en", sayim: bos, cikis: bos, ...o });

test("bekleyeni olmayan mağaza satır vermez", () => {
  assert.deepEqual(magazaZilSatirlari([]), []);
  assert.deepEqual(magazaZilSatirlari([nairobi(), nairobi({ subeId: "kadikoy", subeAdi: "Kadıköy", dil: "tr" })]), []);
});

test("sayım ve çıkış: Onaylar başlığında, şubenin dilinde, mağazanın adıyla; tek belge doğrudan belgeye, mağaza seçimiyle", () => {
  const rows = magazaZilSatirlari([nairobi({ sayim: { sayi: 1, id: 12, surum: 40 }, cikis: { sayi: 1, id: 15, surum: 41 } })]);
  assert.deepEqual(rows, [
    {
      id: "magaza-sayim-nairobi-1-40",
      kind: "warning",
      title: "A count is waiting for your approval · Nairobi",
      body: "The till has worked out the differences; review and approve them.",
      timeLabel: "",
      unread: true,
      href: "/panel/magaza/sayim/12?sube=nairobi",
      group: "onay",
    },
    {
      id: "magaza-cikis-nairobi-1-41",
      kind: "warning",
      title: "1 stock removal waiting to be completed · Nairobi",
      body: "Check the scanned items and complete it.",
      timeLabel: "",
      unread: true,
      href: "/panel/magaza/stok-cikisi/15?sube=nairobi",
      group: "onay",
    },
  ]);
});

test("Türkçe mağaza: Bugün kartıyla aynı cümleler; birden çok çıkış listeye götürür", () => {
  const rows = magazaZilSatirlari([nairobi({ subeId: "kadikoy", subeAdi: "Kadıköy", dil: "tr", sayim: { sayi: 1, id: 3, surum: 9 }, cikis: { sayi: 3, id: null, surum: 11 } })]);
  assert.deepEqual(
    rows.map((r) => [r.title, r.body, r.href]),
    [
      ["Sayım onayınızı bekliyor · Kadıköy", "Kasa farkı hesapladı; farkı inceleyip onaylayın.", "/panel/magaza/sayim/3?sube=kadikoy"],
      ["3 stok çıkışı tamamlanmayı bekliyor · Kadıköy", "Okutulan ürünleri denetleyip tamamlayın.", "/panel/magaza/stok-cikisi?sube=kadikoy"],
    ],
  );
  assert.equal(rows[0].title.startsWith(MAGAZA_GUNU_METINLERI.tr.onay(1)), true);
  assert.equal(rows[1].title.startsWith(MAGAZA_GUNU_METINLERI.tr.cikis(3)), true);
  assert.equal(magazaZilSatirlari([nairobi({ cikis: { sayi: 2, id: null, surum: 5 } })])[0].body, "Check the scanned items and complete them.");
});

test("depo transferi: tamamlanmayı bekleyen taslak, tek belge doğrudan belgeye; İç depolar kapalı mağazada (alan yok) satır yok", () => {
  const [r] = magazaZilSatirlari([nairobi({ transfer: { sayi: 1, id: 21, surum: 44 } })]);
  assert.deepEqual([r.id, r.title, r.body, r.href, r.group], ["magaza-transfer-nairobi-1-44", "1 stock transfer waiting to be completed · Nairobi", "Check the scanned items and complete it.", "/panel/magaza/depo-transferi/21?sube=nairobi", "onay"]);
  const [t] = magazaZilSatirlari([nairobi({ dil: "tr", transfer: { sayi: 2, id: null, surum: 45 } })]);
  assert.deepEqual([t.title, t.href], ["2 depo transferi tamamlanmayı bekliyor · Nairobi", "/panel/magaza/depo-transferi?sube=nairobi"]);
  assert.deepEqual(magazaZilSatirlari([nairobi({ transfer: bos }), nairobi()]), []);
});

test("kimlik: sayı ya da en yeni sürüm değişince yeni satır (yeniden okunmamış), aynı durumda aynı", () => {
  const id = (sayi: number, surum: number) => magazaZilSatirlari([nairobi({ cikis: { sayi, id: sayi === 1 ? 7 : null, surum } })])[0].id;
  assert.equal(id(1, 5), id(1, 5));
  assert.notEqual(id(1, 5), id(2, 6), "yeni çıkış");
  assert.notEqual(id(1, 5), id(1, 8), "biri tamamlandı, yenisi açıldı");
  // İki mağaza: kimlikler ayrı, sıra mağazaların sırası
  const iki = magazaZilSatirlari([nairobi({ cikis: { sayi: 1, id: 7, surum: 5 } }), nairobi({ subeId: "mombasa", subeAdi: "Mombasa", cikis: { sayi: 1, id: 8, surum: 5 } })]);
  assert.deepEqual(
    iki.map((r) => r.id),
    ["magaza-cikis-nairobi-1-5", "magaza-cikis-mombasa-1-5"],
  );
});

test("bilinmeyen dil Türkçe; mağaza kimliği bağlantıda kaçışlı", () => {
  assert.equal(magazaPushMetni({ tur: "sayim", belgeId: 1, subeId: "x", subeAdi: "X", dil: "de" }).title, "Sayım onayınızı bekliyor · X");
  assert.equal(subeliYol("/panel/magaza/sayim", "a b&c"), "/panel/magaza/sayim?sube=a%20b%26c");
});

test("telefon bildirimi: başlıkta mağaza, belgeye götürür, etiket belgeden (aynı belgenin bildirimi öncekinin yerine geçer)", () => {
  assert.deepEqual(magazaPushMetni({ tur: "sayim", belgeId: 12, subeId: "nairobi", subeAdi: "Nairobi", dil: "en" }), {
    title: "A count is waiting for your approval · Nairobi",
    body: "The till has worked out the differences; review and approve them.",
    url: "/panel/magaza/sayim/12?sube=nairobi",
    tag: "magaza-belge-12",
  });
  assert.deepEqual(magazaPushMetni({ tur: "cikis", belgeId: 15, subeId: "kadikoy", subeAdi: "Kadıköy", dil: "tr" }), {
    title: "Stok çıkışı tamamlanmanızı bekliyor · Kadıköy",
    body: "Okutulan ürünleri denetleyip tamamlayın.",
    url: "/panel/magaza/stok-cikisi/15?sube=kadikoy",
    tag: "magaza-belge-15",
  });
});

test("metinlerde para, beklenen, fark ve adet yok; iki dil aynı anahtarlarla", () => {
  assert.deepEqual(Object.keys(MAGAZA_BILDIRIM_METINLERI.tr).sort(), Object.keys(MAGAZA_BILDIRIM_METINLERI.en).sort());
  const metinler = [
    ...magazaZilSatirlari([nairobi({ sayim: { sayi: 1, id: 1, surum: 1 }, cikis: { sayi: 2, id: null, surum: 2 } }), nairobi({ dil: "tr", sayim: { sayi: 1, id: 1, surum: 1 }, cikis: { sayi: 1, id: 2, surum: 2 } })]).flatMap((r) => [r.title, r.body]),
    ...(["tr", "en"] as const).flatMap((dil) => (["sayim", "cikis"] as const).flatMap((tur) => Object.values(magazaPushMetni({ tur, belgeId: 1, subeId: "s", subeAdi: "S", dil })))),
  ];
  for (const m of metinler) assert.doesNotMatch(m, /₺|TL\b|KES|tutar|amount|beklenen|expected|fiyat|price|maliyet|cost|\badet\b|units?\b/i, m);
});

test("zilin Onaylar başlığı: yöneticide hep Onaylar; müdürde karar bekleyen satır varken Onaylar, yokken İsteklerim", () => {
  const magaza = magazaZilSatirlari([nairobi({ sayim: { sayi: 1, id: 12, surum: 40 } })]);
  const istek = { id: "istek-sonuc-7", group: "onay" as const };
  const recete = { id: "recete-sonuc-3", group: "onay" as const };
  const kasa = { id: "kasa-eksik-2026-12-14", group: "kasa" as const };
  assert.equal(onayGrubuBasligi("admin", []), "Onaylar");
  assert.equal(onayGrubuBasligi("admin", [istek]), "Onaylar");
  // Kafe şubesinin müdürü ve personel: bugünkü gibi
  for (const rol of ["manager", "staff", "accountant"]) {
    assert.equal(onayGrubuBasligi(rol, []), "İsteklerim", rol);
    assert.equal(onayGrubuBasligi(rol, [istek, recete, kasa]), "İsteklerim", rol);
  }
  // Mağaza müdürü: onay bekleyen belge onun işi
  assert.equal(onayGrubuBasligi("manager", [...magaza, istek]), "Onaylar");
  // Şubenin müdürü: Onaylar'da karar bekleyen istek de onun işi; kendi isteğinin sonucu Kasa'ya götürür, başlık değişmez
  const bekleyen = { id: "istek-9-1766480000000", group: "onay" as const, href: "/panel/onaylar#istek-9" };
  assert.equal(onayGrubuBasligi("manager", [istek, bekleyen]), "Onaylar");
  assert.equal(onayGrubuBasligi("manager", [bekleyen], "en"), "Approvals");
  assert.equal(onayGrubuBasligi("manager", [{ ...istek, href: "/panel/kasa#isteklerim" }]), "İsteklerim");
  // Mağaza okunamadıysa satır yok: başlık İsteklerim, yüklenemedi satırı da "İstekleriniz yüklenemedi" (ikisi uyumlu)
  const [dusen] = failedBellRows(["magaza"], "manager", "2026-12-14");
  assert.equal(onayGrubuBasligi("manager", [dusen, istek]), "İsteklerim");
  assert.equal(dusen.title, "İstekleriniz yüklenemedi");
  // Zil bileşeni başlığı bu işlevle koyar
  assert.match(read("src/components/panel/notifications.tsx"), /\{ id: "onay", label: onayGrubuBasligi\(role, list, dil\), items: visible\.filter\(\(n\) => n\.group === "onay"\) \}/);
});

test("zilin 'yüklenemedi' satırı: Onaylar grubunda, mağaza sayımlarına götürür", () => {
  const [row] = failedBellRows(["magaza"], "admin", "2026-12-14");
  assert.deepEqual([row.group, row.title, row.href], ["onay", "Onaylar yüklenemedi", "/panel/magaza/sayim"]);
  assert.equal(row.body, "Onay bekleyen mağaza belgeleri şu an okunamadı; zili birazdan yeniden açın.");
  assert.equal(failedBellRows(["magaza"], "manager", "2026-12-14")[0].href, "/panel/magaza/sayim");
});

test("reddedilen gün sonu mağaza müdürüne tek satır: ayrıntısız, iki dilde, Kasa raporu'na götürür", () => {
  assert.deepEqual(gunSonuRetSatirlari([], "en"), []);
  const [en, ...baska] = gunSonuRetSatirlari([{ id: "ret-2" }, { id: "ret-1" }], "en");
  assert.equal(baska.length, 0, "kaç ret olursa olsun tek satır");
  assert.deepEqual(en, {
    id: "mudur-ret-2",
    kind: "danger",
    title: "The till’s end of day was not accepted by the panel",
    body: "Tell the administrator; you can go on selling",
    timeLabel: "",
    unread: true,
    href: "/panel/kasa",
    group: "kasa",
  });
  const [tr] = gunSonuRetSatirlari([{ id: "ret-2" }], "tr");
  assert.deepEqual([tr.title, tr.body], ["Kasanın gün sonu panele yazılamadı", "Yöneticiye haber verin; satış sürer"]);
});

test("bağlantı: zilin iki rol dalında; itme ince katmanda, işlemden sonra ve yalnız yeni kasa sonucunda", () => {
  const zil = read("src/server/actions/notifications.ts");
  assert.match(zil, /safe\("magaza", magazaBell\(user\)\)/);
  assert.match(zil, /if \(user\.role !== "admin"\) return \[[^\]]*\.\.\.magaza,/);
  assert.match(zil, /\.\.\.recipes, \.\.\.magaza, \.\.\.holds,/);
  // Kasanın sonucu: yalnız yeni (tekrar değil) sonuçta
  assert.match(read("src/server/asilpos/stok-belgesi.ts"), /\(\{ tekrar \} = await kasaSonucuYaz\([^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(!tekrar\) magazaBelgesiniBildir\(\{ tur: "sayim", belgeId: d\.belge, subeId: branchId \}\);/);
  // Okutma: eylem ve telefonun ucu, veri katmanı yazdıktan sonra
  assert.match(read("src/server/actions/stok-belgesi.ts"), /const r = await okutmalariYaz\(me, id, [^\n]*\n\s*okutmaSonrasiBildir\(me, id, r\);/);
  assert.match(read("src/server/perakende/sayim-telefon.ts"), /const r = await okutmalariYaz\(kisi, z\.belge, [^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*okutmaSonrasiBildir\(kisi, z\.belge, r\);/);
  // Veri katmanı (iş kuralı) bildirimi bilmez
  assert.doesNotMatch(read("src/server/perakende/stok-belgesi.ts"), /magaza-belge-push|sendPush|magazaBelgesiniBildir/);
  // İtme hata fırlatmaz ve yanıttan sonra gider
  const push = read("src/server/notify/magaza-belge-push.ts");
  assert.match(push, /after\(\(\) =>\s*magazaBelgePush\(getDb\(\), o\)\.catch\(/);
});
