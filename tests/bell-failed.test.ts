// Zilin okunamayan bölümleri (denetim bulgu 88): src/lib/bell-failed.ts failedBellRows. Düşen kaynak sessizce boş
// görünmez; grup başına tek "… yüklenemedi" satırı, okunmamış sayılmaz, kimliği grup ve günden.
import assert from "node:assert/strict";
import { test } from "node:test";

import { acikIsler } from "../src/app/panel/bugun/logic";
import { acikKaynaklar, failedBellRows, type BellPart } from "../src/lib/bell-failed";
import type { Role } from "../src/lib/constants";
import type { SubeTipi } from "../src/lib/sube-tipi";

const DAY = "2026-11-25";
const KAFE: SubeTipi = { businessType: "kafe", sector: null, country: "TR" };
const MAGAZA: SubeTipi = { businessType: "perakende", sector: "ev_yasam", country: "KE" };

test("hiçbir kaynak düşmediyse satır yok", () => {
  assert.deepEqual(failedBellRows([], "admin", DAY), []);
});

test("kasa düşünce Kasa grubunda tek satır; okunmamış sayılmaz", () => {
  assert.deepEqual(failedBellRows(["kasa"], "admin", DAY), [
    {
      id: `okunamadi-kasa-${DAY}`,
      kind: "warning",
      title: "Kasa yüklenemedi",
      body: "Kasa raporları şu an okunamadı; zili birazdan yeniden açın.",
      timeLabel: "",
      unread: false,
      href: "/panel/kasa",
      group: "kasa",
    },
  ]);
});

test("aynı gruptan birden çok kaynak tek satır; gövde okunamayanları sayar, bağlantı ilk düşeninki", () => {
  const rows = failedBellRows(["bekletme", "kontrol", "recete", "istek", "recete"], "admin", DAY);
  assert.deepEqual(
    rows.map((r) => [r.id, r.group, r.title, r.href]),
    [
      [`okunamadi-onay-${DAY}`, "onay", "Onaylar yüklenemedi", "/panel/onaylar"],
      [`okunamadi-kontrol-${DAY}`, "kontrol", "Kontrol listeleri yüklenemedi", "/panel/kontrol"],
    ],
  );
  assert.equal(rows[0].body, "Bekleyen fiyat onayları, reçete önerileri ve personel istekleri şu an okunamadı; zili birazdan yeniden açın.");
});

test("personelde onay grubu 'İstekleriniz yüklenemedi', kendi sayfasına götürür", () => {
  const [row] = failedBellRows(["istek"], "staff", DAY);
  assert.equal(row.title, "İstekleriniz yüklenemedi");
  assert.equal(row.body, "İsteklerinizin sonucu şu an okunamadı; zili birazdan yeniden açın.");
  assert.equal(row.href, "/panel/kasa#isteklerim");
});

test("AsilPOS retleri okunamazsa Sistem grubunda, Ayarlar › AsilPOS'a götürür", () => {
  const [row] = failedBellRows(["asilpos"], "admin", DAY);
  assert.deepEqual([row.group, row.title, row.href], ["sistem", "Sistem uyarıları yüklenemedi", "/panel/ayarlar#asilpos"]);
  assert.equal(row.body, "AsilPOS gün sonu retleri şu an okunamadı; zili birazdan yeniden açın.");
});

test("sistem kaynakları tek Sistem satırında", () => {
  const rows = failedBellRows(["sistem", "guvenlik", "alici"], "admin", DAY);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Sistem uyarıları yüklenemedi");
  assert.equal(rows[0].body, "Günlük işlerin durumu, yeni cihazdan girişler ve bildirim alıcıları şu an okunamadı; zili birazdan yeniden açın.");
});

test("mağazada kafenin kaynağı sayılmaz ve mağazanın kendi satırını düşürmez; kafede ve \"Tümü\"de satır aynı", () => {
  const satirlar = (parts: BellPart[], role: Role, tip: SubeTipi | null, para: string | null) =>
    failedBellRows(acikKaynaklar(parts, role, (href) => acikIsler([{ href }], tip, para).length > 0), role, DAY);
  // Mağazanın müdürü: reçete önerileri kafenin; bağlantı mağazanın sayımlarına gider, süzgeçten geçer
  const magaza = satirlar(["recete", "magaza"], "manager", MAGAZA, "KES");
  assert.deepEqual(magaza.map((r) => [r.href, r.body]), [["/panel/magaza/sayim", "Onay bekleyen mağaza belgeleri şu an okunamadı; zili birazdan yeniden açın."]]);
  assert.equal(acikIsler(magaza, MAGAZA, "KES").length, 1);
  assert.deepEqual(satirlar(["recete"], "manager", MAGAZA, "KES"), [], "yalnız kafenin kaynağı düştüyse mağazada satır yok");
  for (const [tip, para] of [[KAFE, "TRY"], [null, null]] as const) assert.deepEqual(satirlar(["recete", "kasa", "sistem"], "admin", tip, para), failedBellRows(["recete", "kasa", "sistem"], "admin", DAY));
});
