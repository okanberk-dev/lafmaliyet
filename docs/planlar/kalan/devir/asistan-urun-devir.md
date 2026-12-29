# T25 handover: the assistant's product, ingredient and price cards

Branch `asistan-urun-kartlari` (contains `asistan-cari-kartlari`, 0.202.0). Written 30 December 2026. Half done, not to be merged.

## On the branch

| Part | State |
| --- | --- |
| `op-specs.ts`, `op-contract.ts`, `cikti-para.ts`, `asistan-ses/matris.ts`, `arac-metin.ts`, `plan-card.ts` stepKeys | written; `plan-card.ts` uses a helper `plainName` that does not exist yet (trimmed `toLocaleLowerCase("tr")`), and has no `ELLE_GERI` rows for the cards without undo |
| `src/lib/assistant/urun-kart-metin.ts` | all texts, tr and en |
| `preview.ts` | 12 previews with `stale`, `ONIZLEMELER` rows, shared `bagliSiteKalemi` |
| `src/server/data/price-holds.ts` `staleHold` | taken out of `approvePriceHold`; the action and the cards use the same check |

The previews were written before their test: write the test first now and watch each card fail before correcting it.

## Still to write

1. `tests/asistan-urun-kartlari-db.test.ts`, same table as `asistan-cari-kartlari-db` (set up, card, stale, undo, undo after a later change, two people at once, other branch refused).
2. `apply.ts` and `verify.ts` for the 12 cards.
3. `prompt.ts` card sentence with the `is` values, guides, ASISTAN-ISLEMLER § 1.22, 2.1, 2.2 and the counts (52 cards, 67 tools), ASISTAN.md, the count tests (`asistan-islemleri`, `asistan-odeme-kartlari`, `asistan-netlestirme-db`, `asistan-personel`), golden outputs `para-altin*`.
4. Version 0.203.0, notes, a reader who did not write it, then remove this file and the T25 section of `isler.md`.

## Decisions

- `kasaya_islendi` is not built: it concerns the old till that AsilPOS replaces and the assistant cannot check it. Add it to MANTIKSIZLAR.md and mark the row.
- `fatura_okut` only for a waiting price suggestion (`readHoldInvoice`); `busy` and `error` are failures, not success.
- A stale suggestion is never closed by a card: `staleHold` refuses first.
- `urun_kapali_tut`: undo (`setSoldOut` false) only when the product was on sale.
- `zam_uyarisini_kapat`: undo only while the `prices.ack` entry is the card's own; already gone counts as undone.
- `urun_ac`, `hammadde_ac`, `fiyat_kararini_geri_al`, `fatura_okut` have no undo on the card; the card names the screen.
- `hammadde_bilgisi_duzenle` writes the whole row through `saveIngredient`: compare `updatedAt` under the row lock. `hammadde_aktiflik` set back to active joins the count from the current month.
- Approve and reject undo through `undoPriceHold`, only while the decision is still the card's own.
