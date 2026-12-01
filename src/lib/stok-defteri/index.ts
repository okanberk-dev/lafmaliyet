/**
 * Sürekli stok defterinin saf çekirdeği (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md): türler, FIFO
 * yürüyüşü, birimler, başlangıç sayımı ve eldeki stok. Veritabanı yok: okuyucu src/server/data/stok-defteri.ts, eylemler
 * src/server/actions/stok-defteri.ts, testler tests/stok-defteri.test.ts ve tests/stok-defteri-db.test.ts.
 */
export * from "./turler";
export * from "./fifo";
export * from "./birim";
export * from "./baslangic";
export * from "./eldeki";
