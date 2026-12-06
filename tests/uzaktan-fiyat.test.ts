// AsilPOS Uzaktan'ın fiyat ucu, saf kurallar (P7-a; src/lib/asilpos/uzaktan-fiyat.ts): gövdenin biçimi, "Yarın 05:00"ın
// etiketi (gece "Bugün"), geçerlilik sınırları, kalemin görünümü ve özeti; öteki şubeler (`takipci`, eski `tabanOnay`) ve
// isteğin özeti; bekleyen satırın iptali (dalga 2). Veritabanıyla uç tests/uzaktan-fiyat-db.test.ts.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";

import {
  fiyatHatasi,
  fiyatOzeti,
  fiyatSurumu,
  gecerlilik,
  govdeOzeti,
  iptalOzeti,
  KASAYA_ULASMAZ_ENGELI,
  kalemGorunumu,
  kalemTutar,
  parseUzaktanIstek,
  sabitlemeNotu,
  sabitlenenHataEki,
  takipciKipi,
  yarin0500,
  type UzaktanFiyat,
  type UzaktanIptal,
} from "../src/lib/asilpos/uzaktan-fiyat";

const actor = { email: "Selin@Ornek.Test", name: "Selin", role: "sahip" };

describe("Uzaktan'ın fiyat ucu: saf kurallar", () => {
  test("gövde: oku ve fiyat; bozuk JSON, bilinmeyen işlem, eksik alan", () => {
    const oku = parseUzaktanIstek(JSON.stringify({ v: 1, op: "oku", branch: "marina", actor }));
    assert.ok(oku.ok, "oku geçer");
    assert.equal(oku.ok && oku.istek.actor.email, "selin@ornek.test", "e-posta küçük harfe");
    assert.deepEqual(parseUzaktanIstek("{x").ok ? null : parseUzaktanIstek("{x"), { ok: false, hata: { status: 400, body: { error: "Gövde okunamadı", code: "bad_body" } } });
    const op = parseUzaktanIstek(JSON.stringify({ v: 1, op: "sil" }));
    assert.equal(!op.ok && op.hata.body.field, "op");
    const base = { v: 1, op: "fiyat", requestId: "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", branch: "marina", actor, item: { id: "211" }, set: { priceMinor: 7500 }, surum: "a1b2c3d4e5f6" };
    assert.ok(parseUzaktanIstek(JSON.stringify(base)).ok);
    assert.ok(parseUzaktanIstek(JSON.stringify({ ...base, item: { siteMenuId: "mnu-0001" }, effectiveFrom: "2026-12-04T05:00:00+03:00" })).ok);
    for (const [bad, field] of [
      [{ ...base, requestId: "x" }, "requestId"],
      [{ ...base, set: { priceMinor: 0 } }, "set"],
      [{ ...base, set: { priceMinor: 12.5 } }, "set"],
      [{ ...base, surum: "kisa" }, "surum"],
      [{ ...base, item: {} }, "item"],
      [{ ...base, effectiveFrom: "yarin" }, "effectiveFrom"],
      [{ ...base, branch: "Marina!" }, "branch"],
    ] as const) {
      const r = parseUzaktanIstek(JSON.stringify(bad));
      assert.equal(!r.ok && r.hata.body.field, field, JSON.stringify(bad));
    }
  });

  test("Yarın 05:00: gece 05:00'ten önce aynı sabah (Bugün), gündüz ertesi sabah (Yarın)", () => {
    assert.deepEqual(yarin0500(new Date("2026-12-02T22:50:00Z")), { iso: "2026-12-03T05:00:00+03:00", etiket: "Bugün 05:00 (3 Ara)" });
    assert.deepEqual(yarin0500(new Date("2026-12-03T09:00:00Z")), { iso: "2026-12-04T05:00:00+03:00", etiket: "Yarın 05:00 (4 Ara)" });
    assert.equal(yarin0500(new Date("2026-12-31T12:00:00Z")).etiket, "Yarın 05:00 (1 Oca)");
  });

  test("geçerlilik: yok Hemen (saniyeye yuvarlı), 5 dakika geçmiş ve 90 gün sınırı", () => {
    const now = new Date("2026-12-03T09:00:00.700Z");
    assert.deepEqual(gecerlilik(null, now), { ok: true, iso: "2026-12-03T09:00:00.000Z", hemen: true });
    assert.deepEqual(gecerlilik("2026-12-04T05:00:00+03:00", now), { ok: true, iso: "2026-12-04T02:00:00.000Z", hemen: false });
    assert.equal(gecerlilik("2026-12-03T08:56:00Z", now).ok, true, "4 dakika geçmiş: saat farkı payı");
    assert.equal(gecerlilik("2026-12-03T08:54:00Z", now).ok, false);
    assert.equal(gecerlilik("2027-03-10T00:00:00Z", now).ok, false);
  });

  test("kalemin görünümü: taban, kendi satırı, bekleyen, özet; özet satır sırasından bağımsız, değişince değişir", () => {
    const now = new Date("2026-12-03T09:00:00Z");
    const rows = [
      { priceMinor: 6_000, priceMinorL: 0, effectiveFrom: "2026-12-01T02:00:00Z", createdBy: "Ali" },
      { priceMinor: 7_500, priceMinorL: 10_000, effectiveFrom: "2026-12-04T02:00:00Z", createdBy: "Selin (Uzaktan)" },
    ];
    const k = { saleItemId: 211, siteMenuId: null, ad: "Tea", base: { priceMinor: 5_000, priceMinorL: 7_500 }, rows, engel: null, zamanEngeli: null };
    const g = kalemGorunumu(k, now);
    assert.deepEqual(
      { ...g, surum: g.surum.length },
      {
        id: "211",
        siteMenuId: null,
        ad: "Tea",
        kaynak: "panel",
        tekBoy: false,
        fiyat: { priceMinor: 6_000, priceMinorL: 7_500 },
        kendi: true,
        bekleyen: [{ effectiveFrom: "2026-12-04T02:00:00.000Z", priceMinor: 7_500, priceMinorL: 10_000, kim: "Selin (Uzaktan)" }],
        surum: 12,
        can: true,
        zamanli: true,
      },
    );
    assert.equal(fiyatSurumu(k.base, [...rows].reverse()), g.surum);
    assert.notEqual(fiyatSurumu({ priceMinor: 5_100, priceMinorL: 7_500 }, rows), g.surum);
    assert.notEqual(fiyatSurumu(k.base, rows.slice(0, 1)), g.surum);
    const engelli = kalemGorunumu({ ...k, siteMenuId: "mnu-0080", engel: "Seçenek", zamanEngeli: "Ana" }, now);
    assert.deepEqual([engelli.kaynak, engelli.can, engelli.zamanli], ["site", "Seçenek", "Seçenek"]);
    assert.equal(kalemGorunumu({ ...k, zamanEngeli: "Ana" }, now).zamanli, "Ana");
    // Dalga 2: Tuzla'da zamanlı yazım açıkken de `zamanli` eski kasa için nedeni korur; yeni kasa `anaZamanli` okur
    const ana = kalemGorunumu({ ...k, zamanEngeli: "Ana", anaZamanli: true }, now);
    assert.deepEqual([ana.zamanli, ana.anaZamanli], ["Ana", true]);
    assert.equal("anaZamanli" in kalemGorunumu({ ...k, zamanEngeli: "Ana", anaZamanli: false }, now), false);
    assert.equal("anaZamanli" in kalemGorunumu({ ...k, engel: "Seçenek", anaZamanli: true }, now), false);
  });

  test("kalem eşleşmesi, fiyat hatası ve özet metni", () => {
    assert.equal(kalemTutar({ id: "211" }, { saleItemId: 211, siteMenuId: null }), true);
    assert.equal(kalemTutar({ siteMenuId: "mnu-0001" }, { saleItemId: 5, siteMenuId: "mnu-0001" }), true);
    assert.equal(kalemTutar({ siteMenuId: "mnu-0001", id: "5" }, { saleItemId: 5, siteMenuId: "mnu-0002" }), false, "site kimliği önce");
    assert.equal(fiyatHatasi({}, false), "Yeni fiyatı girin");
    assert.equal(fiyatHatasi({ priceMinorL: 100 }, true), "Ürün tek boy: L fiyatı yok");
    assert.equal(fiyatHatasi({ priceMinor: 100 }, true), null);
    const ozet = fiyatOzeti({ sube: "Marina", ad: "Tea", hemen: false, iso: "2026-12-04T02:00:00.000Z", onceki: { priceMinor: 5_000, priceMinorL: 7_500 }, sonraki: { priceMinor: 7_500, priceMinorL: 10_000 } });
    assert.match(ozet, /^Marina · Tea: 4\sAralık 05:00'ten 50\s₺ \/ 75\s₺ → 75\s₺ \/ 100\s₺$/u);
  });

  test("öteki şubeler: takipci sabitle/birlikte, eski tabanOnay birlikte, ikisi yoksa sor; bilinmeyen değer 400", () => {
    const base = { v: 1, op: "fiyat", requestId: "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", branch: "tuzla", actor, item: { siteMenuId: "mnu-0001" }, set: { priceMinor: 7500 }, surum: "a1b2c3d4e5f6" };
    const parse = (o: Record<string, unknown>) => {
      const r = parseUzaktanIstek(JSON.stringify({ ...base, ...o }));
      assert.ok(r.ok && r.istek.op === "fiyat", JSON.stringify(o));
      return r.istek as UzaktanFiyat;
    };
    assert.equal(takipciKipi(parse({})), "sor", "bugünkü gibi: etkilenen şube varsa 409 taban_etkiler");
    assert.equal(takipciKipi(parse({ tabanOnay: true })), "birlikte", "bugün kurulu Uzaktan");
    assert.equal(takipciKipi(parse({ tabanOnay: false })), "sor");
    assert.equal(takipciKipi(parse({ takipci: "sabitle" })), "sabitle");
    assert.equal(takipciKipi(parse({ takipci: "birlikte" })), "birlikte");
    // Sözleşme: ikisi birlikte gönderilmez (eski panel takipci'yi düşürür, tabanOnay'ı birlikte sayardı). Gelirse takipci geçerli
    assert.equal(takipciKipi(parse({ takipci: "sabitle", tabanOnay: true })), "sabitle", "takipci eski alanı ezer");
    const bad = parseUzaktanIstek(JSON.stringify({ ...base, takipci: "hepsi" }));
    assert.deepEqual(bad.ok ? null : [bad.hata.status, bad.hata.body.field, bad.hata.body.error], [400, "takipci", "Öteki şubeler anlaşılamadı"]);
  });

  test("isteğin özeti: takipci özeti değiştirir; alan yoksa özet eski biçimle aynı (bugün kurulu Uzaktan'ın yeniden gönderimi)", () => {
    const istek = { v: 1, op: "fiyat", requestId: "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", branch: "tuzla", actor: { email: "selin@ornek.test", name: "Selin", role: "sahip" }, item: { siteMenuId: "mnu-0001" }, set: { priceMinor: 7500 }, surum: "a1b2c3d4e5f6" } as UzaktanFiyat;
    // Dağıtımdan önceki özet (src/server/asilpos/uzaktan-fiyat.ts'teki eski govdeOzeti)
    const eski = (i: UzaktanFiyat) => createHash("sha256").update(JSON.stringify([i.branch, i.actor.email, i.item, i.set, i.effectiveFrom ?? null, i.surum, i.tabanOnay ?? false])).digest("hex");
    assert.equal(govdeOzeti(istek), eski(istek));
    assert.equal(govdeOzeti({ ...istek, tabanOnay: true }), eski({ ...istek, tabanOnay: true }));
    const sabitle = govdeOzeti({ ...istek, takipci: "sabitle" });
    const birlikte = govdeOzeti({ ...istek, takipci: "birlikte" });
    assert.notEqual(sabitle, govdeOzeti(istek));
    assert.notEqual(sabitle, birlikte);
  });

  test("sabitleme notu ve kasaya ulaşmayan kalemin metni", () => {
    assert.equal(sabitlemeNotu([]), "");
    assert.equal(sabitlemeNotu([{ ad: "Marina" }]), " · Marina bugünkü fiyatında kaldı");
    assert.equal(sabitlemeNotu([{ ad: "Marina" }, { ad: "Kadıköy" }]), " · Marina, Kadıköy bugünkü fiyatında kaldı");
    assert.equal(sabitlenenHataEki([]), "");
    assert.equal(sabitlenenHataEki([{ ad: "Marina" }]), " (Marina bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir)");
    assert.doesNotMatch(KASAYA_ULASMAZ_ENGELI, /site|laffogato/i, "sitesiz şubede de aynı metin");
    assert.match(KASAYA_ULASMAZ_ENGELI, /Asil yönetim paneli/);
  });
  test("dalga 2 iptal: gövde (an zorunlu), özeti fiyat yazımınınkinden ayrı, İşlem geçmişi metni", () => {
    const base = { v: 1, op: "iptal", requestId: "0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c", branch: "tuzla", actor, item: { siteMenuId: "mnu-0001" }, effectiveFrom: "2026-12-07T05:00:00+03:00", surum: "a1b2c3d4e5f6" };
    const ok = parseUzaktanIstek(JSON.stringify(base));
    assert.ok(ok.ok, "iptal geçer");
    const yok = parseUzaktanIstek(JSON.stringify({ ...base, effectiveFrom: undefined }));
    assert.equal(!yok.ok && yok.hata.body.field, "effectiveFrom");
    const iptal = (ok.ok ? ok.istek : null) as UzaktanIptal;
    const fiyat = { ...iptal, op: "fiyat", set: { priceMinor: 7500 } } as unknown as UzaktanFiyat;
    assert.notEqual(govdeOzeti(iptal), govdeOzeti(fiyat), "aynı kimlik iptalde yeniden kullanılmaz");
    assert.equal(govdeOzeti(iptal), govdeOzeti({ ...iptal }));
    assert.match(iptalOzeti({ sube: "Tuzla", ad: "Latte", iso: "2026-12-07T02:00:00.000Z", satir: { priceMinor: 13_500, priceMinorL: 15_000 } }), /^Tuzla · Latte: 7\sAralık 05:00'ten bekleyen 135\s₺ \/ 150\s₺ iptal edildi$/u);
    assert.match(iptalOzeti({ sube: "Marina", ad: "Tea", iso: "2026-12-07T02:00:00.000Z", satir: { priceMinor: null, priceMinorL: 0 } }), /bekleyen ana şubenin fiyatına dönüş iptal edildi$/);
  });
});
