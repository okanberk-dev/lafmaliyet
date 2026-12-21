/**
 * Sürekli stok defterinin saf çekirdeği (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md): türler, FIFO
 * yürüyüşü, birimler, başlangıç sayımı, çıkışlar (satış düşüşü), girişler (fatura) ve eldeki stok. Veritabanı yok: okuyucu
 * src/server/data/stok-defteri.ts, eylemler src/server/actions/stok-defteri.ts, testler tests/stok-defteri.test.ts,
 * tests/stok-defteri-satis.test.ts, tests/stok-defteri-fatura.test.ts, tests/stok-defteri-db.test.ts ve
 * tests/stok-defteri-fatura-db.test.ts; ST1-5a: tests/stok-defteri-paket.test.ts ve tests/stok-defteri-paket-db.test.ts; ST1-4 (mal girişi, düzeltme):
 * tests/stok-defteri-mal-girisi.test.ts (formun bu cihazdaki taslağı da; çıktısı tests/stok-defteri-mal-girisi-ekran.test.ts) ve
 * tests/stok-defteri-mal-girisi-db.test.ts; ST1-6 (kesinleşme ve mühür): tests/stok-defteri-muhur.test.ts
 * ve tests/stok-defteri-muhur-db.test.ts; açılışa eksik kalem ekleme: tests/stok-defteri-acilis-ekle.test.ts ve
 * tests/stok-defteri-acilis-ekle-db.test.ts.
 */
export * from "./turler";
export * from "./fifo";
export * from "./birim";
export * from "./baslangic";
export * from "./eldeki";
export * from "./cikis";
export * from "./giris";
export * from "./kabul";
export * from "./donem";
export * from "./uyari";
export * from "./mal-girisi";
export * from "./mal-girisi-taslak";
export * from "./muhur";
export * from "./acilis-ekle";
