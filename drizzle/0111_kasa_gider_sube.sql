-- Kasadan çıkan harcamanın şubesi (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Yeni kaydın şubesi). Kasadan çıkan para o
-- kasanın şubesinin gideridir; yazarken (src/server/cash-outs/write.ts) bu hep böyleydi, ama şube ayrımından (0101) önce
-- yazılmış kayıtlar şubesiz kaldı: şubenin kârında yoktu ve ekrandan da düzeltilemiyordu ("şubesi o kasanın şubesidir,
-- değiştirilemez"). Şubesiz ve kasa satırına bağlı harcamayı bağlı kasa satırının şubesine eşitler.
--
-- Yalnız ekleme ve güncelleme: hiçbir veri silinmez. Yalnız `branch_id IS NULL` satırlar değişir; şubesi olan harcamaya ve
-- kasa satırı olmayan harcamaya dokunulmaz. Göç iki kez koşsa da aynı sonuç (ikinci koşuda şubesiz satır kalmaz).
UPDATE "expense_entries" AS e
SET "branch_id" = c."branch_id"
FROM "cash_outs" AS c
WHERE e."cash_out_id" = c."id"
  AND e."branch_id" IS NULL
  AND c."branch_id" IS NOT NULL;
