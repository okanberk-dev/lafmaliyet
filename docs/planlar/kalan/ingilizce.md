# P4, P5: English for the management console and Settings (build spec)

P1, P2, P3 and the till slices K1–K3 are live. Normative: [docs/DIL.md](../../DIL.md). Numbers in brackets are Turkish lines counted on 25
December; `[A]` = reported by a reading, check before editing. The till key, remote key, switch-over day and "Silinenler" cards are already
bilingual (0.174.0): move their `DilKoku` up to the page.

Rules for every slice:
- Turkish output stays byte for byte the same: the old Turkish sentence becomes the `tr` half unchanged.
- British English, sentence case, curly apostrophe, the glossary (`src/lib/dil/terimler.ts`, docs/DIL.md › Terimler). No Turkish letters in an `en` value except `KORUNAN_TERIMLER`.
- Data stays as typed (product, people, brand, notes). Stored text (audit rows, panel records) is not rewritten: it is read back.
- Write the failing test first; one commit per numbered group is fine; one PR per slice.

Pattern: `katalog("ad", { tr, en })` in a `*metin.ts`, `useMetin` / `istekDili()`, page name by `sayfaBasligi`, `<DilKoku>`, add the files to
`tests/helpers/dil-cevrilen.mjs`, move the row in `docs/DIL.md`.

## P4. W12 `dil-konsol`

Shell, menu, sign-in and password pages are bilingual; the pages are Turkish. The primary admin sees them, not the shop.
| # | Files (Turkish lines) | English samples |
|---|---|---|
| P4-01 | `src/app/yonetim/(konsol)/genel-durum.tsx` (37), `page.tsx`, `src/lib/konsol-durum.ts` (86) | "Tills online", "Open branches", "Latest version", "Admins"; "{ad}’s till hasn’t been seen for {n} hours", "Go to branch" |
| P4-02 | `subeler/page.tsx` (22), `sube/[id]/*` (123), `yeni-sube/page.tsx` | "Branches", "New branch", "Close branch" |
| P4-03 | `lisans/*` (68) | "Licence and updates" |
| P4-04 | `yoneticiler/*` (160), `src/lib/asil-yonetici.ts` (81), `src/server/actions/yonetici-kapsami.ts` (23) | "Admins", "Primary admin", "Branch scope" |
| P4-05 | `sihirbaz/*` (38), `src/components/konsol-sihirbaz/*` (279), `src/lib/konsol-sihirbazlari.ts` (109), branch wizard and `sube-ekleme` [A] | wizards: "Switch to AsilPOS", "Update a till", "Move a till", "Close a branch", "Add an admin" |
| P4-06 | `src/app/yonetim/sube-kayitlari/route.ts` | error texts; the exported file stays as it is |

**Tests first:** each console page rendered in `en`; wizard step names; Turkish snapshot. **Byte-identical:** activity log, exported branch
records, permanent-deletion confirmation word (if the person must type a Turkish word, English shows and accepts its own, Turkish unchanged).
**Docs:** DIL.md row "Yönetim konsolu", KALANLAR.

## P5. W5 `dil-ayarlar`, and the store Help's business-wide answers

Order inside the slice: what an owner of the store meets first.
| # | Files (Turkish lines) | Notes |
|---|---|---|
| P5-01 | `src/app/panel/ayarlar/page.tsx` (113), `section-card`, `section-nav`, `settings-client.tsx` (151) | "Settings", "Rates, units and connections; the effect shows right below when you change something." |
| P5-02 | `period-card`, `period-client` (36), `month-history` | "Close month", "{ay} closed", "{n} invoices, {m} expenses recorded at closing" |
| P5-03 | `jobs-card` (36), `errors-card`, `errors-client`, `backup-client`, `database-card` | "Ran", "Skipped", "Running", "Didn’t run", "Stopped halfway"; dates use `toLocaleDateString("tr-TR")` today: `bicim(dil)` |
| P5-04 | `activity-days`, `older-activity` (27; also `aria-label` :202) | frame only; stored activity rows stay Turkish (D13): one line on the English page, "Activity entries are kept in Turkish" |
| P5-05 | `asistan-*`, `photo-*`, `package-*`, `appearance-card`, `branch-settings-card`, `effective-picker`, `list-editor`, `invoice-categories-*`, `ingredient-lists-*`, `calc-version-card`, `stock-valuation`, `backfill-*`, `site-links-test`, `pos-elsewhere` | the settings actions' messages as well |
| P5-06 | `src/app/panel/yardim/page.tsx:1361-1388`: `magazadaGenel` answers (ids in `MAGAZADA_GENEL`), wrapped `lang="tr"` | the store admin's Help is English except these business-wide answers: translate just them, remove the `lang="tr"` wrapper in English |

`payroll-settings-card`, `sirket-tipi-card` (Turkish payroll and tax law) keep Turkish terms with a gloss (docs/DIL.md › Terimler).
**Tests first:** page render in `en`, month-closing messages, job states, `MAGAZADA_GENEL` answers. **Byte-identical:** Turkish Help
(`tests/helpers/yardim-sabit.ts`), settings data, jobs' stored messages.
**Docs:** DIL.md rows "Ayarlar", "Yardım", KALANLAR. If too big, cut after P5-03.

## Later waves (not for the store; the store never opens these)
W2 catalogue, W3 cafe sales forms, W4 recipes and ingredients, W9 invoices and suppliers, W10 Paraşüt, tax and commissions, W13b MCP texts,
the cafe admin's own Help (rest of W14), the Turkish workbook (`buildWorkbook`, rest of W15). Gate `ekran.kapsam` opens only after all of
them; until then an owner limited to the store chooses English in My account.
