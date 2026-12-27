# English: the later waves (build spec)

P1–P5 and the till slices K1–K3 are live. Normative: [docs/DIL.md](../../DIL.md). Numbers in brackets are Turkish lines counted on 25
December; `[A]` = reported by a reading, check before editing.

Rules for every slice:
- Turkish output stays byte for byte the same: the old Turkish sentence becomes the `tr` half unchanged.
- British English, sentence case, curly apostrophe, the glossary (`src/lib/dil/terimler.ts`, docs/DIL.md › Terimler). No Turkish letters in an `en` value except `KORUNAN_TERIMLER`.
- Data stays as typed (product, people, brand, notes). Stored text (audit rows, panel records) is not rewritten: it is read back.
- Write the failing test first; one commit per numbered group is fine; one PR per slice.

Pattern: `katalog("ad", { tr, en })` in a `*metin.ts`, `useMetin` / `istekDili()`, page name by `sayfaBasligi`, `<DilKoku>`, add the files to
`tests/helpers/dil-cevrilen.mjs`, move the row in `docs/DIL.md`.

## Later waves (not for the store; the store never opens these)
catalogue, cafe sales forms, recipes and ingredients, invoices and suppliers, Paraşüt, tax and commissions, MCP texts,
the cafe admin's own Help, the Turkish workbook (`buildWorkbook`). Gate `ekran.kapsam` opens only after all of
them; until then an owner limited to the store chooses English in My account.
