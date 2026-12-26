# Kalan işlerin tarifleri

Sıra, son durum ve sahibin sözleri [KALANLAR.md](../../../KALANLAR.md) › "BURADAN DEVAM"da; burada yalnız her işin tarifi durur. Biten işin
bölümü buradan silinir. Yazıldığı gün: 25 Aralık 2026 (kasa 0.120.0, panel 0.161.0). PANEL = `okanberk-dev/lafmaliyet`, KASA =
`okanberk-dev/lafpos`.

Line numbers are from that date: find the function by name if a line moved. Points marked **[verify]** were not re-checked in code: check
them before writing, and drop the point if it is already done.

## 0. Rules for every task

- One branch and one PR per task. Branch name = the task name; it never starts with `claude/`. The merge title is one Turkish sentence a
  user understands.
- A user-facing PR raises the version in `package.json` and `package-lock.json` (feature: second digit; fix: third) and adds one plain
  Turkish line to `SURUM-NOTLARI.md` (panel) or `CHANGELOG.md` (kasa). In KASA every version bump also raises `DEMO_SURUM` in
  `api/_kontrol.ts` to the same value (`tests/kontrol-bulut.test.ts` requires it).
- "iz denetimi" must pass: no co-author line, no "generated with" line, no session link, no tool or model name in commits and PR text.
  `AGENTS.md` is not edited. Both repositories are public: no real names, addresses, prices or security details.
- Tests first, red before the fix. A reviewer who did not write the code reads the diff before the merge. Panel is not merged between 22:00
  and 03:00 (Istanbul).
- KASA: money is integer minor units through `shared/order-calc.ts` and `shared/money.ts` only; rights are enforced on the server and
  sensitive actions are audited; sync budget rule 6; texts through `shared/dil`; migrations only via `npm run db:generate`, additive only;
  new screens go into e2e `ROUTES`; touch targets at least 44 px, nothing overflows at 320 px; the demo (sql.js) keeps working; a behaviour
  change bound to the branch profile raises `PROFIL_SEVIYESI`.
- KASA documents are never merged alone: every commit on its main reinstalls the tills. Stale KASA notes travel with the task named in
  "Stale notes".
- PANEL: texts go into the bilingual catalogues ([docs/DIL.md](../../DIL.md)); run `npx tsx scripts/asistan-bilgi.ts` after every docs change
  and `npx tsx scripts/turkce-ascii.ts` after every Turkish text change; cafe menu bytes stay golden; cross-branch tables go through the
  existing backup, export and branch-delete lists.
- Blind count: staff never see an expected or stock quantity, not even through an error text, a count of rows or an id they can replay.
- **Always byte-identical unless the task says otherwise:** cafe screens, cafe menu feed and ETag, receipts, Z and tax figures, existing
  golden tests.
- Default migration line for a task without one: none; roll back by reverting the PR.

Tasks that share files go one after the other: T09 → T10; T12 → T13 → T14; T24 → T25 → T26 → T34 → T37 (T26 also after P5); T16 → T27;
T21 → T22. Only one task at a time takes the next migration number in a repository. T33, T35 and T36 last.

## 1. Tasks

### T03 `para-ve-sube-korumalari` (PANEL, large, risk high)
**Goal.** A write never lands in the wrong branch, and stale cards cannot mark an invoice paid.
**Files.** `src/server/assistant-ops/preview.ts:504,544` and `apply.ts:175-177`; `src/server/branch-scope.ts:582-587`; `src/lib/asilpos/day.ts` ~622-645; `src/server/data/daily-sales.ts:82-85`; `src/server/data/dataset.ts:361`; `src/app/panel/urunler/[id]/page.tsx` ~348-356 [verify].
**Behaviour.**
1. The invoice-paid card also stores the supplier account estimate it showed; if it changed, confirmation asks to open the card again.
2. Till, count, cash-out and goods-entry writes require an explicit branch. First list every caller and confirm that none omits it and that the server warning has stopped; otherwise fix the caller first.
3. `posDayTutarlari` includes refunds in the whole-unit check of a currency without decimals.
4. `pos_mappings.legacy` is read per branch.
5. The product card's foreign-currency row does not show the lira base price as that branch's own price.
**Tests first.** One per point, including two branches with the same legacy key and an old tab that sends no branch.
**Byte-identical.** Turkish day totals, month results and profit of existing data (compare a full month before and after).
**Docs.** docs/SUBE.md, docs/ASISTAN-ISLEMLER.md section 6.
**Risk and migration.** Point 2 can refuse a write that passes today: refuse with a sentence that says what to do. No migration.

### T09 `bolum-sayimi` (PANEL, very large, risk high)
Brief: [bolum-sayimi.md](bolum-sayimi.md) section 4 and slice 2. First prove the rule with the real code and database (the 1,000 random sequences against known stock), then write the screens. Additive migration on two tables. **Do not roll the panel back while a section count is open or approved but not applied.** Byte-identical: full count, category count, wire format, cafes. One test in KASA only: it travels with the next till job (T12), because every commit on the till's main reaches the live tills.

### T10 `bolum-sayimi-son` (PANEL, medium, risk high; after T09)
Brief: same file, slice 3 and "Found on the way, separate fix": a full stockroom count uses one moment per product and can end wrong (example 16: 17 instead of 12). The fix changes an existing count, so it gets its own commit and its own review. No migration.

### T12 `etiket-kendi-boyu` (KASA, medium, risk medium)
Brief: [etiket.md](etiket.md), G5. **First** look at the test that fails now and then, `tests/etiket-bekleme.test.ts` (KALANLAR.md › "Kasada ara sıra düşen test"): it may be a real race. The size lives in `shared/etiket.ts:28` (`RULO_HAZIR`), `server/routes/etiket.ts:100` (`z.enum(RULOLAR)`), `server/lib/etiket-ayar.ts:64-104`, `server/services/etiket-yazici.ts`, `shared/etiket-dil.ts:75-81` (single `^GFA`), `shared/etiket-cizim.ts:209`, `shared/etiket-ekrani.ts`, `src/components/etiket/{YaziciKarti,IcerikKarti,EtiketResmi}.tsx`, `e2e/perakende.mjs`. The four fixed sizes keep their picture hashes. No migration.

### T13 `fiyati-degisen-etiketler` (KASA, large, risk medium; after T12)
Brief: same file, K5. Additive migration `label_prints`. Includes one line for the PANEL hint text of T31 (the list's final name).

### T14 `etiket-adet-ve-belge` (KASA, medium, risk low; after T13)
Brief: same file, G6 and K6: one label per product on the shop floor, and "Etiketleri bas" on an applied goods receipt or transfer (`StokBelgeleri.tsx`, `MenuAdmin.tsx`, `server/routes/etiket.ts` source list). Default stays one label. No migration.

### T16 `telefon-bildirimleri` (PANEL, medium, risk medium)
**Goal.** Late checklists and new requests reach the right phone.
**Files.** `src/server/notify/checklist-alerts.ts:109`, `src/server/staff-requests/push.ts`, `src/server/notify/reachable.ts:66`, `src/server/push/send.ts`, `vercel.json`, `.github/workflows/kontrol-hatirlatma.yml`.
**Behaviour.** A checklist reminder also goes as push to people who switched it on; branch managers get a push for a new request of their own branch only if they may decide it. The checklist trigger moves to Vercel cron at the same hours; the workflow stays as a fallback for one week, and a send is recorded so that two triggers never send twice.
**Tests first.** Manager of another branch gets nothing; muted topic; both triggers in the same minute; closed day.
**Docs.** The reminder document and KALANLAR.md lines on the free plan.
**Migration.** Only if a new topic column is needed on the subscription table (additive).

### T17 `uzaktan-kucukler` (KASA cloud, small, risk medium)
**Goal.** Uzaktan › Geçmiş is complete, and the set-up script asks before it renews something.
**Files.** `api/_kontrol.ts` (`ikiAdimSifirla` 541, `uyeSubeleri` 596, `uyeIslemi` 620, `gecmiseYaz` 320); `scripts/vercel/baglanti-kur.sh`.
**Behaviour.** The member actions of the listed functions are written to Geçmiş with who and when, without the person's secret or link. `--yenile` stops with an explanation unless the operator types a confirmation.
**Tests first.** Each member action writes one row; the script refuses without confirmation (dry run).
**Byte-identical.** Existing history rows and command contract.
**Carries the stale notes of docs/06, docs/07, docs/UZAKTAN-YONETIM, DEMO, SKILLS, README, PRODUCT.** No migration.

### T18 `isletme-logosu` (KASA, medium, risk low)
**Goal.** A business uploads its own logo. Requested on 29 Nov 2026 (docs/KALANLAR.md, search "logo").
**Files.** `src/components/IsletmeLogosu.tsx`, `shared/urun-karti.ts:18`, `CustomerDisplayView`, `ProductPanel`, `src/pages/admin/DisplayAdmin.tsx`, `server/lib/settings.ts:74,310`; pattern to copy: `server/lib/musteri-gorselleri.ts`, `server/routes/admin.ts:1712`, `server/routes/display.ts:98`.
**Behaviour.** Upload, preview and remove under Yönetim › Müşteri ekranı. The logo replaces the centre mark of the welcome screen, the corner signature stays. Type and size checked on the server; SVG refused or cleaned. **Not included:** the wallpaper (its draft waits for the owner).
**Tests first.** No logo = today's picture; bad file refused; removal returns to the default; demo works.
**Byte-identical.** The two cafes' screens and all receipts.
**Carries the stale notes of docs/04 and docs/ASISTAN-SES.** Migration: none if stored like the display images.

### T19 `karaoke-gelmedi` (PANEL, small, risk low)
**Goal.** Mark a booking whose guests did not come. The decision is in docs/planlar/personel-yetki.md:1651.
**Files.** `src/server/actions/karaoke.ts`, `src/lib/karaoke/desk.ts`, `history.ts`, `occupancy.ts`, `src/app/panel/karaoke/karaoke-board.tsx`, `desk-dialog.tsx`, `karaoke-metin.ts`.
**Behaviour.** "Gelmedi" can be pressed without approval in the 30 minutes after the start; who and when is stored and administrators are notified; it can be undone in the same period. A session that has a timer cannot be marked. Occupancy counts it separately, not as used time.
**Tests first.** Minute 0, 30 and 31; second press; undo; site sync does not clear the mark.
**Docs.** docs/KARAOKE.md. **Migration.** Additive: `no_show_at`, who.

### T20 `ana-sube-zamanli-fiyat` (PANEL, medium, risk high)
**Goal.** A planned price of the home branch reaches the site like the other branches' prices.
**Files.** `src/lib/menu/site-aynasi.ts` ~95-118, `src/server/site-menu/sync.ts` (planned rows on unlink, ~404), docs/FIYATLAR.md:322-326 ("Açık işler, GEÇİŞ'ten önce").
**Behaviour.** The planned price of the home branch is sent with the same rules; the moment it takes effect, site, till and panel show one price. First confirm with the site contract that it accepts the row for the home branch; if not, stop and move this to the outside list.
**Tests first.** Plan added, changed, cancelled, reached; restart in between; 422 answer.
**Byte-identical.** Menu bytes when there is no plan. No migration.

### T21 `raporlar-disa-aktar` (PANEL, medium, risk medium)
**Goal.** Reports can be handed to the accountant.
**Files.** `src/app/panel/raporlar/**`, `src/app/api/export/` (route, `workbook.ts:1440` has the withholding column), `src/lib/muhasebe/paket.ts` ~318-338, `src/app/panel/raporlar/kacak`.
**Behaviour.** Download button (Excel) on each report with exactly the figures on screen, same filter and rights. Withholding column in the accounting pack's invoice sheet, from the same source as the workbook. Kaçak shows a "Toplamda yok" row for what the total leaves out.
**Tests first.** File totals equal screen totals; branch-limited user gets only their branches; formula-like text is escaped; pack without withholding has an empty column and the same sums.
**Docs.** MUHASEBE-PAKETI.md:128. **Risk.** Shows an existing figure only; changes no tax rule. No migration.

### T22 `icgoru-yeni-turler` (PANEL, medium, risk low; after T21)
**Files.** `src/lib/calc/icgoruler.ts:78` (nine kinds today), its data loader and texts.
**Behaviour.** Four kinds: expense jump by category, cash-flow warning, products sold out often, busy or quiet hours. Each has a minimum amount of data below which it says nothing, and the figures it was built from.
**Tests first.** One positive, one "too little data" and one closed-day case per kind; foreign-currency branch uses its own currency and threshold.
**Byte-identical.** The existing nine. **Docs.** ICGORULER.md:115. No migration.

### T24 `asistan-odeme-ve-cari-kartlari` (PANEL, large, risk high)
**Files.** docs/ASISTAN-ISLEMLER.md:675-699 (rows marked "henüz yok"), `src/lib/assistant/op-specs.ts`, `src/server/assistant-ops/*`.
**Behaviour.** The missing payment, reminder and supplier-account cards, each with old and new value, a staleness check on confirmation and one-hour undo; the supplier payment card also lists the estimated items it closes (:617, :992). Money cards ask twice where the catalogue says high risk.
**Tests first.** Per card: plan, stale confirmation, undo, other branch refused, delete branch unreachable.
**Risk and migration.** Money records; independent review. No migration.

### T25 `asistan-urun-kartlari` (PANEL, large, risk medium)
**Files.** Same as T24; catalogue rows :636-657.
**Behaviour.** The missing product, ingredient, price-suggestion and invoice-link cards (`urun_kapali_tut`, `zam_uyarisini_kapat`, `urun_ac`, `kasaya_islendi`, `hammadde_*`, `fiyat_*`, `fatura_okut`, `parasut_hammadde_degil`) with the limits in the table. The remaining cards (:707-758) are a later part of the same shape: cash plan and fixed cost first, checklists and karaoke next, view cards last.
**Tests first.** As T24. No migration.

### T26 `asistan-hafiza` (PANEL, medium, risk medium)
**Goal.** The assistant remembers what the user told it to; the user sees and deletes it.
**Files.** Remote branch `origin/as1-8-kalici-izin-hafiza` holds memory and standing permission together (55 files, last work 21 Dec). Take the memory half only.
**Behaviour.** docs/planlar/asistan-2.md section 4.10. Visible under Ayarlar, delete one or all, never secrets, not writable from the voice channel or from text inside documents. **Standing permission is not included: it lets the assistant write without a confirmation, which the owner decides.**
**Tests first.** Take the branch's memory tests; add: a document that says "remember this" writes nothing.
**Migration.** Additive. The branch's 0148 collides: generate the next free number, never reuse the file.

### T27 `mudur-ekibe-hatirlatici` (PANEL, small, risk medium)
**Files.** `src/server/actions/user-reminders.ts` ~95-108 (`assignTarget`), the reminder form.
**Behaviour.** A branch manager can set a money-free personal reminder for people of their own branch. The person sees who set it. Shared reminders stay with administrators, because they carry payments, tax and salaries.
**Tests first.** Other branch, inactive person, administrator as target, staff caller: refused on the server. No migration ([verify] that the author is stored).

### T28 `mal-girisi-fatura-ve-maliyet` (PANEL and KASA, two PRs, medium, risk high)
**Goal.** Goods entered at the till are not counted a second time with their invoice, and products not bound to the site get a cost.
**Files.** PANEL `src/server/asilpos/stok-girisi.ts` (only a general `faturali` flag), `src/lib/asilpos/costs.ts`; KASA `server/sync/lafmaliyet.ts:2024,2065`, `MalGirisiAdmin.tsx`. STOK-DEFTERI.md:332.
**Behaviour.** The panel answers which ingredient already has an invoice that day, and the till warns before saving. The till accepts cost rows keyed by its own product id. **Order: the till's release first; the panel sends the new rows only to a till that announced the new contract version**, because installed tills reject the whole list when a row is unknown.
**Tests first.** Old till + new panel and the reverse; one unknown row does not lose the others; no supplier or amount in the answer.
**Byte-identical.** The cost list for old tills. No migration.

### T29 `rapor-karsilastir` (KASA, medium, risk low)
**Files.** `src/pages/reports/ReportsPage.tsx:563-590`, `server/services/reports.ts:305,705,730`; docs/08-*.md 506-514 and 711-720.
**Behaviour.** "Karşılaştır" with the same day last week, the previous period or last year; tables then show period, comparison and percentage. The off-turnover report shows who approved complimentary and unpaid rows as well (today only voids). Where the approver was never stored the cell says so; nothing is guessed.
**Tests first.** Partial day against the same hour; no data; division by zero; approver for each kind.
**Byte-identical.** Report figures without comparison, CSV without comparison. **Carries the stale notes of docs/08.** No migration ([verify] `approver_id` in schema.ts:908, 1246, 1363 covers the kinds).

### T30 `paket-asama-yeniden-dene` (KASA, small, risk medium)
**Files.** `server/delivery/live.ts` ~579 (`notifyParkedAt`), the package order screen, docs/PAKET-PLATFORMLARI.md:288.
**Behaviour.** A stage the platform refused for good can be tried again from the till with one button; it is audited and rate-limited, and the alarm clears only when the platform accepts.
**Tests first.** Accepted, refused again, already passed, order closed meanwhile, two presses. Works only against the simulator until real platform keys exist. **Carries the stale notes of PAKET-PLATFORMLARI.** No migration.

### T31 `panel-metin-kucukler` (PANEL, medium, risk low)
Small independent corrections in one PR:
1. The cafe's name is written into prompts and account mails: `invoice-reading.ts:136`, `product-match-ai.ts:200`, `ai/assistant/prompt.ts:100,179`, `hesap-eposta-metin.ts:150,223,254`, `email-kit.ts`. Use the branch's or business's own name; for the two cafes the text stays byte-identical.
2. `src/app/not-found.tsx` always shows the old mark.
3. `src/components/magaza/toplu-islem.tsx`: hint to the till's label screen after a bulk price change ([etiket.md](etiket.md), P2). After T13 the list is called "Fiyatı değişenler".
4. The old address `/panel/tahmin` redirects [verify].
5. Month-end card says for how many days a report is missing [verify].
6. The weekly mail result shows a foreign branch's error (`src/server/weekly/send.ts:239-313`) [verify].
7. `LARGE_RECEIPT` in `src/lib/photo-read/receipt.ts:64,177` is a lira figure: use a limit by currency.
8. The scanner gives the low tone for an unknown barcode (`src/components/barkod/geri-bildirim.ts:64`): ask the screen before the tone. Try the scan screens with a simulated handheld (fast key presses ending in Enter) before and after.
**Tests first.** One per point. No migration.

### T32 `cevrimdisi-okutma-kabugu` (PANEL, large, risk medium)
**Files.** `public/sw.js`, the scan pages. Today: events are already safe offline, but the page cannot be opened or reloaded without a connection (service worker precache of the page, the camera chunk and the 0.9 MB WASM is missing).
**Behaviour.** The scan page opens and reloads without a connection; scans were already safe. Only that shell and its camera files are stored, no page with data, no answer of a signed-in request. A new release replaces the shell.
**Tests first.** Offline reload keeps the queue; sign-out clears it; an old shell against a new server; CSP test. No migration.

### T33 `belgeler-guncel` (PANEL docs, medium, risk low)
Correct every line of "Stale notes" below, print the day-close guide again with `scripts/gun-sonu-rehberi.ts` (step 7 changed with kasa PR 347), then `npm run asistan:bilgi`. No version, no code. Correct from the code, not from another document.

### T34 `asistan-degerlendirme-seti` (PANEL, medium, risk low)
AS1-9 in docs/planlar/asistan-2.md section 6 (wave list: section 9). A fixed set of questions with the expected tool, branch and refusal. The deterministic part runs in every CI; the part that calls the model runs by hand or on a schedule with a cost limit, and never blocks a merge. No personal or live data in the set. No migration.

### T35 `panel-ic-temizlik` (PANEL, medium, risk medium)
1. Time limit per step of the morning mail (`src/server/notify/digest.ts:659-683`), so one slow part does not lose the mail.
2. `tests/dil-katalog.test.ts:243` also checks the old shop catalogues for singular and plural.
3. `ci.yml:35` limit 40 to 60 minutes.
4. New branches and restore seed `asilpos`, not `modpos` (`src/lib/backup/format.ts:298`, `src/lib/branches.ts:116`); a restore of an old backup still works.
5. The `kasa-pos` photo path (`cash-form.tsx:927-929,977,1733`, `cash-photos.tsx:51`) [verify what still reads it].
6. Assistant SDK upgrade (0.132.1), alone in one commit.
7. `SHOW_INCLUDE` (`src/server/parasut/sync.ts:122`) lacks the supplier.
8. The site link check reports each part separately, and the site menu's side warnings P4 b, c, d [verify].
**Tests first.** One per point. No migration.

### T36 `kirilgan-testler` (PANEL, large, risk medium; last, with no PR open)
Remove time and order dependence from the tests that fail now and then, and split `createModel` in `src/lib/calc/engine/model.ts:166` (`engine.ts` itself is already only a re-export). Pure move: the calculation goldens stay byte-identical, no version.

### T37 `asistan-sube-kapsami` (PANEL, large, risk high; late)
**Goal.** Administrators limited to branches can use the assistant, voice and MCP for their own branches.
**Behaviour.** Every reader and card gets the person's branch list from the server; "Tümü" means their branches; business-wide figures (tax, salaries of others, cash plan) are refused with a sentence. Until all readers are covered the feature stays closed as today.
**Tests first.** A table test over all tools: no other branch in any answer; a new tool without a scope fails the test. Independent security review. No migration.

### P4, P5 (PANEL, İngilizce)
Brief: [ingilizce.md](ingilizce.md).

## 2. Stale notes

Found by reading on 25 December; read the line and the code before changing it, numbers move.

**KASA** (with the task in brackets, never alone)
- [T17] docs/06-TEK-SISTEM.md: 25, 29-34, 45-46; docs/07-UZAKTAN-ERISIM.md: 50-55, 498, 512-520, 539-544, 565, 656-658, 660-661; docs/UZAKTAN-YONETIM.md: 46-47, 96-97, 356-357, 519; docs/DEMO.md: 28; docs/SKILLS.md: 9; README.md: 16, 19, 73, 164; PRODUCT.md: 8, 21, 39
- [T29] docs/08: 260-261, 387-396, 506-508, 589, 623-626
- [T30] docs/PAKET-PLATFORMLARI.md: 109-111, 318-319
- [T18] docs/04-YAZARKASA.md: 885-886; docs/ASISTAN-SES.md: 144

**PANEL** (T33)
- README.md: 80; KALANLAR.md: every line below "BURADAN DEVAM" that says a finished job is open (read it once from top to bottom)
- docs: STOK-DEFTERI 13, 38, 142, 641-642; SITE-MENU 138-141; ASILPOS 1328 (first half), 2119-2121, 2772, 3495, 3518; FIYATLAR 325-326 (only the 422 sentence); PARA-BICIMI 431; PERAKENDE-KATALOG 89-91, 268-273; MAGAZA-STOK 265-271; PROMPT-VE-PLAN 300-305; STOK-TAHMINI 171
- docs/planlar: KALAN-ISLER 22-24, 62-81, 226, 622-656, 697; HIZ-OLCUMU 11-12; k5-p7-tasarim 71; L12-DARALTMA 11, 13; SADELESTIRME 46-47; DEVAM 54-56; surekli-stok 3-5, 780, 812, 911-915; kasa-acilis-ve-asil-yonetici 11-14; ks1-sube-sihirbazi 3-4; sube-urunleri 86, 89, 95, 96; disariya-satis 12, 120; kasa-menu-panelden 9; yonetim-konsolu 155, 226-234; denetim-listesi 48, 65, 77, 102; okc-z 4; personel-yetki 3, 1658; modpos-api 12; modpos-veri-aktarimi 289-323; senkron 213; tut-1-tutarlilik 121, 123, 124; DENETIM-21-KASIM 939-941

## 3. With the owner (sahibin kararları)

Security questions are not listed here (public repository); the owner is asked in the conversation.


- İki deponun çalışma kurallarına (AGENTS.md) eklenmesi beklenen cümleleri onaylamanız gerekir.
- İşi bitmiş eski uzak dalların silinmesine izin verip vermediğiniz.
- Hangi yöneticinin hangi şubeleri göreceği, bildirimlerin kime gideceği ve Uzaktan üyelerinin şubeleri.
- Kasanın sesli asistanı için hesap anahtarları, kurulum betiğinin çalıştırılması ve metin izni; bas-konuş, telaffuz ve asistanın kasa farkı ile yazarkasa araçları bunu bekliyor.
- Asistan size her seferinde sormadan, verdiğiniz sınırlar içinde iş yapabilsin mi; kodu hazır ama ana dala alınmadı.
- Asistan personele de açılsın mı.
- Mağazada iade yerine mağaza kredisi verilsin mi.
- Türkiye'de mağaza açılırsa fişin düzeni nasıl olsun.
- Alınmış ödemenin iptali kafelerde de açılsın mı.
- Kafe aramasında harfler sözcüğün ortasında da aransın mı.
- İkinci kafede çift görünen yerel ürünlerin birleştirilmesi ve menünün tamamen panelden yönetilmesi.
- Sitede kullanılmayan ürünlerin silinmesi.
- Kafelerin açılış ekranı ve simgesi değişsin mi; bekleyen duvar kâğıdı taslağı onaylanıyor mu.
- Kafe kasasında tek dokunuşla ürün ekleme, seçenekleri her seferinde gösterme ve kuruş yuvarlama istenip istenmediği.
- Yemek platformlarının gerçek komisyon oranları ve kapıda ödenen platform siparişinin komisyona girip girmeyeceği.
- Patronun yediği ödenmez mi sayılsın, açık hesaba mı yazılsın; personel yemeğine sınır konsun mu.
- Toplu ikram ve toplu iptal, sadakat ve kampanya, personelin kasada mesai açıp kapatması istenip istenmediği.
- Kasa hareketleri panele anında mı gitsin; gün sonu hangi saatte hatırlatılsın.
- Gün sonunda yazarkasaya Z komutu kasadan mı gönderilsin.
- Panele gitmiş deneme gününün silinmesi.
- Girilmiş zayi kaydı sonradan düzeltilebilsin mi.
- Yeni ürün iki şubeye birden açılınca ikinci şubenin fiyatı ne olsun.
- Ay kapanışı her şube için ayrı mı yapılsın; cari hesap kayıtlarında şube yazsın mı.
- Hangi para olayları yöneticinin telefonuna bildirim olarak gelsin.
- Şubesi yazılmamış işlem geçmişi ve şubesiz personelin bildirimleri kime görünsün.
- Panelde artık kullanılmayan eski parçalar kaldırılsın mı.
- Eski kasa tablolarının kaldırılması için canlı yedek ve prova onayı.
- Şube fiyatlarının siteye toplu yazılması.
- Kasalardaki eski anahtar adlarının değişmesi; kasalar bu sırada bir kez yeniden başlar.
- Gider ve vergi denetimindeki sorular: bahşiş, stopaj, ortak gider payı ve iadenin KDV'si nasıl hesaplansın.
- Kasa farkında kaç liraya kadar uyarı verilmesin; sayımda ürün grupları hangi sırayla gelsin.
- Satışlar'daki "Satır ekle" ve şube kıyas kartı kalsın mı, kalkacak mı.
- Yeni şube açma sihirbazındaki sorular ve programın başka işletmelere satış modeli.
- Ürün resimlerinin nerede saklanacağı, sistemin dışarıdan izlenmesi ve barındırma harcamasına sınır konması.
- Fotoğraf okumayı denemek için gerçek Z raporu ve fiş fotoğrafları.
- Uygulamanın telefondaki simgesi ve bekleyen tasarım kusurlarına birlikte bakılması.
- Mağazada metreyle ya da kiloyla satış yapılacak mı.

## 4. Outside (dışta)

- Etiket yazıcısı gerçek cihazda denenmeli: iki baskı yoğunluğu, kâğıt bitmesi, indirim barkodunun okunması ve A4 etiket.
- Barkod okuyucu, el terminali ve telefon kamerasıyla mağazada gerçek okutma denenmeli.
- Kasa bilgisayarında, Türkçe Windows'ta, telefonda ve tablette birer kez gözle bakılacak ekranlar var.
- Yazarkasa firmasından cihaz eşleştirme, bulut erişimi ve belge bekleniyor.
- Yazarkasada KDV ayarını yetkili servis yapmalı; yeni marka yazarkasalar için cihaz ve belge gerekiyor.
- Yemeksepeti, Getir ve Migros Yemek'ten anahtar ve belge bekleniyor.
- Kenya'da resmî fiş sistemi (eTIMS) için vergi idaresi başvurusu ve onayı gerekiyor.
- Kenya'da mobil ödemenin kendiliğinden onaylanması için M-Pesa hesabı ve anahtarı gerekiyor.
- Kenya'da kart cihazının modeli ve müşavirin KDV ile fiş örneği teyidi bekleniyor.
- 2027 asgari ücret, vergi ve prim rakamları açıklanınca maaş hesabına girilecek.
- SGK, geçici vergi ve yemek kartı metni için mali müşavir ve avukat teyidi gerekiyor.
- Kontrol listelerini bir gıda danışmanının okuması gerekiyor.
- Aralık sonu sayımı girilince açılacak işler: stok farkı raporu, mutabakat, geç gelen fatura satırı, ara sayım ve Kaçak raporunun yeni stoktan okunması.
- Site ve uygulama tarafında: Tükendi'nin şubeye göre tutulması, şube seçimi ve şube menüsü, damga ve veri tazeliği ayrı depoda yapılacak.
- Kasada ödenen site siparişinin adisyona geçmesi için sitede değişiklik gerekiyor.
- İkinci mağaza ya da ikinci işletme gelirse: şubeler arası transfer, koli barkodu, işletme kimliği ve birden çok yurt dışı şubesi.
