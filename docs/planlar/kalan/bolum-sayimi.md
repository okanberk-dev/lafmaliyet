# T09, T10: counting by section (build spec)

Slice 1 (sorting stock into sections) is live since panel 0.173.0: [docs/MAGAZA-STOK.md](../../MAGAZA-STOK.md) §16 › Hızlı ayırma. Section
numbers are those of the original document; missing numbers were finished work. RAF-YERI (shelf notes, `raf-yeri.ts`) is live since 0.169.0.

Slice 2 (T09, section count) is live since panel 0.178.0: rules, known limits and rollback warning in docs/MAGAZA-STOK.md §16 › Bölüm
sayımı. What is left is section 8 (T10). Section 4 stays as the reason behind the rule.

25 December 2026, revised after review. Read at PANEL (`lafmaliyet`) origin/main 1487240c2 (0.161.0, last migration 0157) and KASA (`lafpos`) origin/main 8cfe963b (0.115.0). No product code was written. Both repositories are public: use invented names and numbers in code, tests and screenshots.

Short names: **SB** PANEL `src/server/perakende/stok-belgesi.ts` · **DB** `src/server/perakende/depo-bolumu.ts` · **LB** `src/lib/perakende/depo-bolumu.ts` · **CK** `src/server/perakende/stok-kasa-cikti.ts` · **SO** `src/lib/perakende/sayim-onay.ts` · **POS** KASA `server/services/stok-belgesi.ts`. If a line has moved, find the function by name.

## 3. Decisions between the two first designs
| Question | Chosen | Why (checked in the code) |
|---|---|---|
| Hide the section count from the till's document list? | **No** | The till hides stock numbers because an open count is in that list (`stokSayimiAcik`) |
| Default section in the document's `bolum_id`? | **No** | `magaza_stok_belgeleri_bolum_ck` forbids it on counts; it goes into the new column |
| Which moment for "No section"? | **One moment T per product** | Counted goods are brought forward to T using the documents' own scans, then everything is compared at T (4.3). Goods moved without a section in between: ask for a recount of that product |
| Count "No section" as if it were a section? | **No** | A full count of the stockroom does this already |
| Surplus while the product is recorded elsewhere | **A required tick** | Otherwise an unrecorded move is counted twice unnoticed (18b) |
| Sections nobody scanned | **"Empty, or not counted?" per section** | Asked whether or not stock is recorded, so the question tells staff nothing |

## 4. A. Section count
### 4.1 Why the till needs no change
- The till compares `sayilan − expected at that time` with the approved `fark` and writes nothing if one row does not match (POS `uygulamaKarari`). The approved `sayilan` may differ from the first one, so the panel can send a target for the whole stockroom.
- `kapsam:"bolum"` with an empty `kapsamUrunler` is valid, and the till then reports no uncounted products (POS `belgeOku`, `sayimSonucu`).
- `sifirla` empties the product in the **whole** stockroom, so a section count never sends it.
- An old till shows such a document as "Category count". Only a label. Sales and returns never touch a stockroom.

### 4.2 Names
For one product. A product belongs to the count if it was scanned, or if a counted section has stock of it on record at Finish.

- `C` = scanned in section *s*. `t` = first live scan of the product in *s*. If it was not scanned there: the first scan of **any** product in *s* (the walk began); if *s* was declared empty without a scan: the moment of that answer. Undone scans count as the walk's start too.
- `T` = the latest `t` of a scanned section; if a counted section has stock on record but no scan of the product, or goods left it by name after its walk began: Finish. If goods left the stockroom before an unscanned section was walked: at least that walk's start.
- `moved(s, a, b)` = units that applied documents and section moves brought into or took out of *s* after `a` until `b`. **Read from the document's own live scans that name *s*, not from the section ledger.** Reason: a removal that names a section takes from it at most what the ledger holds there; the rest falls on "No section" and leaves no row (LB `belgeBolumHareketleri`, `cikis`). Before sorting every ledger is 0, so every such removal is of this kind.
- `L` = ledger of *s* at `T`. `E` = what the till expects in the stockroom at `T`. `U` = `E` minus all named sections at `T`; may be negative.
- `A` = goods in *s* at `T`: `max(0, C + moved(s, t, T))`. If not scanned: only what arrived in *s* after `t`, at most `L`. The rest, `R = L − A`, is "on record, not found".

### 4.3 The rule
0. For every "not found" amount `R` the manager has chosen (4.8). *Leave*: the section drops out of the calculation. *No section*: `U` grows by `R`, and the section does not enter `d`. *Zero*: the section enters `d` with `A`.
1. `d = sum of (A − L)` over the counted sections. An unrecorded move between two counted sections cancels.
2. "No section" absorbs what it can. `d > 0` and `U > 0`: `m = min(d, U)`. `d < 0` and `U < 0`: `m = max(d, U)`. Otherwise `m = 0`.
3. `D = d − m` is the real stock change.
4. The stockroom cannot hold less than was just counted: `D ≥ sum of A − E`.
5. If **any single** applied document moved units of this product without naming a section of this stockroom, dated after the first and up to the last `t`:
   - `d = 0`: `D = 0`, step 4 is skipped.
   - `d ≠ 0`: no figure. The row says "goods moved while counting, count this product again".

   Never compare only the two ends: +5 and −5 leave `U` unchanged (example 25). A transfer from this stockroom to another one never names the section it takes from (`okutmaDeposu`), so it counts as unnamed here.
6. If `E + D` is negative, also "count again": the till refuses a whole document that holds a negative row.

**Applied.** Every counted section becomes `max(0, C + moved(s, t, now))`; for a "not found" product, `A` plus what moved after `T`. Sections that were left stay untouched. Removals after `t` that named no section follow today's rule: if the sections then hold more than the till and the product lies in exactly one section, the excess comes out of it; otherwise "No section" shows a minus. The order in which the till's messages arrive must not change the result.

**Leftovers.** If the count holds **every** active section, the manager also answers whether the goods left in "No section" are missing. "Missing" lowers `D` by the leftover. It is not offered for a product that an unnamed document moved since the first scan of the count: those goods may simply not be on a shelf yet.

### 4.4 Worked examples
Sections A and B, one product. "Before" is A / B / No section. "Sent" is the approved total of the stockroom.

| # | Case | Before | Counted | D | Sent | After: A / B / No section, total |
|---|---|---|---|---|---|---|
| 1 | Everything unsorted | 0/0/10 | A 10 | 0 | 10 | 10/0/0, 10 |
| 2 | Two shelves, first one | 0/0/10 | A 6 | 0 | 10 | 6/0/4, 10 |
| 3 | then the second, all there | 6/0/4 | B 4 | 0 | 10 | 6/4/0, 10 |
| 4 | then the second, one extra | 6/0/4 | B 5 | +1 | 11 | 6/5/0, 11 |
| 5 | then the second, one missing | 6/0/4 | B 3 | 0 | 10 | 6/3/1, 10 (1 stays visible) |
| 5b | both sections counted, "missing" | 6/0/4 | A 6, B 3 | −1 | 9 | 6/3/0, 9 (as a full count) |
| 6 | Both shelves in one document | 0/0/10 | A 6, B 4 | 0 | 10 | 6/4/0, 10 |
| 7 | Short; B not in the count | 5/4/0 | A 3 | −2 | 7 | 3/4/0, 7 |
| 8a | B in the count, product not found there: leave | 6/4/0 | A 4 | −2 | 8 | 4/4/0, 8 |
| 8b | the same: zero | 6/4/0 | A 4 | −6 | 4 | 4/0/0, 4 |
| 8c | the same: No section | 6/4/0 | A 4 | −2 | 8 | 4/0/4, 8 |
| 9a | On record in A, not found: leave | 5/4/0 | | (not sent) | | 5/4/0, 9 |
| 9b | the same: zero | 5/4/0 | | −5 | 4 | 0/4/0, 4 |
| 9c | the same: No section | 5/4/0 | | 0 | 9 | 0/4/5, 9 |
| 10a | A later full count had replaced 7 by 4 | 0/0/4 | A 7 | +3 | 7 | 7/0/0, 7 |
| 10b | then the second shelf | 7/0/0 | B 4 | +4 | 11 | 7/4/0, 11 (correct; tick of 4.8) |
| 11 | 2 had left without a section | 5/4/−2 | A 3 | 0 | 7 | 3/4/0, 7 (not deducted twice) |
| 12a | 3 had left without a section | 8/0/−3 | A 5 | 0 | 5 | 5/0/0, 5 |
| 12b | the same, but 8 are really there | 8/0/−3 | A 8 | +3 | 8 | 8/0/0, 8 (step 4) |
| 13a | Negative, both in one document | 2/5/−3 | A 2, B 5 | +3 | 7 | 2/5/0, 7 |
| 13b | Negative, A alone and then B alone | 2/5/−3 | A 2, later B 5 | 0, +1 | 4, 5 | 2/5/−2, 5 (short by 2, visible) |
| 18a | 4 moved A to B, not recorded; both counted | 10/0/0 | A 6, B 4 | 0 | 10 | 6/4/0, 10 |
| 18b | the same, only B counted | 10/0/0 | B 4 | +4 | 14 | 10/4/0, 14: **needs the tick** |
| 18c | 4 moved B to A; both picked, missed in B: leave | 0/10/0 | A 4 | +4 | 14 | 4/10/0, 14: **needs the tick** |
| 18d | the same: No section | 0/10/0 | A 4 | 0 | 10 | 4/0/6, 10 |
| 18e | the same, after scanning B too | 0/10/0 | A 4, B 6 | 0 | 10 | 4/6/0, 10 |
| 20 | 10 wrongly sorted into A, really on B: A counted, "No section" (9c), then B counted | 0/0/10 | B 10 (or 8) | 0 | 10 | 0/10/0 (or 0/8/2), 10 |

With movements:

| # | Case | D | Sent | After |
|---|---|---|---|---|
| 14 | 5/4/0. A counted 3 at 10:00. Receipt of 5 into A at 11:00, approved at 12:00 | −2 | 7 | 8/4/0, 12 |
| 15 | 5/4/0. A counted 3 at 10:00. 2 leave A at 11:00 | −2 | 7 | 1/4/0, 5 |
| 16 | 3/4/0. A counted 3 at 10:00, receipt of 5 into B at 12:00, B counted 9 at 15:00 | 0 | 12 | 3/9/0, 12 |
| 17 | As 16, but the receipt names no section | none | nothing | "count again". Rescanned from zero, A 3 and B 9: D 0, 3/9/0, 12 |
| 19 | As 17, but the new goods are not on a shelf yet: B counted 4 | 0 | 12 | 3/4/5, 12 |
| 22 | 0/0/10. A counted 6 at 10:00; 2 leave, **naming A** (ledger of A is 0); B counted 4 at 12:00 | 0 | 8 | 4/4/0, 8 |
| 23 | 0/0/10. A counted 10 at 10:00; 4 leave naming A before approval | 0 | 10 | 6/0/0, 6 |
| 24 | As 22, but A and B in two documents | 0, 0 | 10, 8 | 4/0/4, then 4/4/0, 8 |
| 25 | 6/4/0. A counted 6; +5 and −5 without a section; B counted 9 | none | nothing | "count again" (otherwise 15 instead of 10) |
| 26 | 5/0/0. B walked at 09:00, nothing there; A counted 5 at 10:00; receipt of 5 into B at 11:00; "zero" for the whole count | 0 | 10 | 5/5/0, 10. No "not found" row for B: the 5 arrived after the walk |

### 4.5 What is sent
| Moment | To the till |
|---|---|
| Finish (`kasada`) | `kapsam:"bolum"`, `kapsamUrunler:[]`; per product `[id, barcode, sku, sum of C, T, T]`, also with 0 for recorded but unscanned products. If every active section is in the count, also products that are only in "No section" |
| Result | The till answers `E`. Its own difference is ignored and never shown |
| Approval (`onaylandi`) | `[id, barcode, sku, E + D, T, D]`, always `sayilmayanlar:"degistirme"`. "No section" sends `D = 0`, so the same confirmation writes the section. Rows where nothing changes ("leave", nothing scanned) are omitted |

Checks at approval, under the branch, document and stockroom locks:

- **Waiting documents.** Refused while an approved document for that stockroom, dated up to `T` and holding the same product, is not yet applied (`kasayiBekleyenler`, DB).
- **A document dated up to `T` was applied after the till's answer:** `E` is old. The count goes back to the till (`sayimiKasayaDondur`).
- **Other changes** (a section move, a new product on record): compute again, save, and ask the manager to look again. Pattern: `ACILIS_DUZE_DONDU` in `sayimiOnayla`.
- **Every live scan of a known product is inside a counted section** (4.6).
- **Training.** Opening is refused while the till is in training, and approval if the result came from training.

### 4.6 Late scans and scans without a section
- Every scan needs a section of the count. "No section" from an older page or the till means "none named".
- **Default section:** only if the count was opened with exactly one section. It is written into the scan on arrival, and it ends for good when a second section is added. It never comes into being because other sections were removed.
- **After Finish**, if a live scan arrives, or a waiting barcode is connected, without a section or with a section outside the count, the document goes back to "sayılıyor" through the existing `engel` branch of `bitmisSayimiYenile`. The reason names the section, or "bölümü yazılmamış okutma", never a quantity.
- **A section answered "Not counted"** is put back into the count when scans for it arrive, and Finish asks again.
- Late scans of a section inside the count take today's path: new rows, new result from the till.

### 4.7 "Count this product again"
`saymayaDevam` deletes only the rows. Every scan stays live and scans add up, so scanning again would double the product. Therefore one new server action (`stok.onay`), under the branch and document locks, for one or more rows:

- It writes undo events for **all** live scans of these products in this document, in all sections and from all devices, reopens the count, and writes one history line. The scans stay readable. The device text of these events has a reserved prefix, like files (`DOSYA_CIHAZ_ONEKI`), and is left out of the device list.
- Staff see a list "Baştan sayılacak ürünler / Count again from zero": product names and "in all sections of this count". Do not name the sections where the product is recorded: that would reveal expected stock.
- Finish is refused, by product name only, while a listed product has neither a new scan nor the answer "Hiçbirinde yok / Not found in any".
- A scan of a listed product made **before** the reopening but arriving later is stored together with its undo event: history, not counted. The manager sees how many.
- **Second way out, "Bu ürünü sayımdan çıkar / Leave this product out":** the row gets `karar = 'ret'`, which the approval, the till output and the section writer already respect. The rest can be approved.

### 4.8 Screens
**Open** (`sayim-ac-formu.tsx`). Third choice "Bölüm sayımı / Section count" as soon as **any** active stockroom has sections (today the place field starts at "Mağaza" and stands below, so a choice that depends on it would never be seen). Choosing it sets the place, directly if there is only one such stockroom, and opens the list with "Hepsini seç". Names only, no quantities. Text: "Bugün sayacağınız bütün bölümleri işaretleyin; bu sayım kasaya işlenmeden yenisi açılamaz." With a stockroom selected, one line under each choice states its scope: full "Deponun bütün rafları", category "Bu kategorilerin bütün bölümleri", section "Yalnız seçtiğiniz bölümler, öteki bölümler değişmez". Under a full count also: "Aynı ürün iki raftaysa ikisini de bu sayımda okutun; sonraki sayım bu yerdeki adedin yerine geçer." Each row of the stockroom's sections page gets "Bu bölümü say", which opens the form with that section ticked.

**Scan** (`sayim-ekrani.tsx`).
- One count is open per store, as today. Several phones join it, each in its own section. So one count with many sections is the normal case.
- With several sections nothing is preselected. Scan box and camera stay closed behind large buttons "Hangi bölümü sayıyorsunuz?". A handheld read before that gets the error tone and is not recorded. The list holds only the counted sections and "Bölüm ekle", never "Bölümsüz". Asked again when this phone's last scan in the count is more than 30 minutes old (same time as `RAF_NOTU_ARASI_MS`, `src/lib/perakende/raf-notu.ts`).
- A section can be marked "Bitti". Everybody sees bitti / sayılıyor / başlanmadı, no quantities.
- Scans without a section (till, older page) are listed and given one with today's `okutmaBolumuDegistir`.
- The warning `sayim.uyari` ("okutmadığınız bölümlerde sıfır sayılır") is false here and is not shown.

**Finish.** For each section without a scan: "Boş mu, sayılmadı mı?". "Not counted" takes it out. If nothing was scanned at all, staff can still finish when all sections are declared empty, whether or not stock is on record; the till accepts a document without rows.

**Refusal of a second count** names the step being waited for: still counting, the till's result, approval, or the till applying it.

**Approve** (`stok.onay` only). One line per product, for example `Raf A: kayıtlı 0 · sayılan 10 · Bölümsüz'den 10 · depo toplamı değişmez`. Above it **four sums**: placed from No section, extra, missing, and "Bölümsüz'de kalan: N ürün, M adet" with its product list, minus first.

- **On record, not found:** a mandatory answer, no default, for all rows at once and changeable per product. First and marked as recommended: "Burada yok, Bölümsüz'e al (depo toplamı değişmez)". Then "Olduğu gibi bırak" and "Yalnız bu bölümlerde sıfırla". Both sums, with and without zero, are shown before the choice. A row shows "sayım sürerken gelen: n" if part of the stock arrived after the walk.
- **All active sections counted:** "Bütün bölümler sayıldı. Bölümsüz'de kalanlar eksik mi?" with "Eksik say" or "Bölümsüz'de bırak", no default. Otherwise the text "Öteki bölümler sayılınca netleşir".
- **"Also recorded elsewhere":** products with `D > 0` that have recorded stock in any named section that did not enter `d`: outside the count, or in it but left. A tick is required. Button for the first kind "Add that section to this count", for the second "Count this product in that section"; both reopen the count.
- "Count again" rows come first, with the two actions of 4.7.

### 4.9 Data (one additive migration)
| Column | Content |
|---|---|
| `magaza_stok_belgeleri.sayim_bolumleri` jsonb, null | null = not a section count. Sections with their state (counting, done, empty, not counted), the default section, the products to count again and since when, the figures the till last refused |
| `magaza_stok_belge_satirlari.bolum_hesabi` jsonb, null | `T`, `E`, `U`, unnamed movement yes/no; per section `C`, `t`, `A`, `L`; the manager's answers. **Only sections where the product was scanned or `L ≠ 0`**: 1,500 products × 200 sections would be megabytes per late batch |

- The **inputs** are stored, and one pure function gives the result for every answer. Storing a single difference is not enough: 8a, 8b and 8c are the same document.
- At approval, in one transaction and before `belgeCikti` and the history line, each sent row gets its final `fark = D`, `beklenen = sum of C − D` and `sayilmadi = false`. Rows not sent keep `sayilmadi = true`. Then `farkOzeti`, the loss report and `uygulananDegisimler` read section counts correctly without a new branch. **Before** approval the panel takes its sums from the pure function, not from `farkOzeti`.
- `kapsam` stays `'bolum'`, because the database check and the till know only `tam` and `bolum`. Every place that reads it as "category" checks the new column first.
- `belgeGetir` reads whole rows today, also for staff: select columns by name, without `bolum_hesabi`.
- `bolumStoklari` (one moment per product) gives `L` at `T`. New reader for `moved`: (section, product, t) triples in one `unnest` query over the scans of applied documents and the section moves, used by Finish, approval and application.
- `bolumArsivle` refuses (`BOLUM_ACIK_BELGE`) while an open count holds the section; opening a count and adding a section check each one with `secilenBolum` under the stockroom lock.
- **Location:** when a section count is applied, `raflariYaz` writes one row per product whose sections changed, with the named sections that hold it then (source `bolum`; `raflariYaz` is in `src/server/perakende/raf-kaydi.ts`), and the menu marker moves once. The shelf-note scan query (`raf-yeri.ts`) leaves section counts out. So after counting A and later B the till shows both.

### 4.10 Blind counting
- While a section count is open, staff see no quantity of **any** product (`korSayimKapsamlari` returns the full scope). Hiding only products on record would reveal what belongs there.
- Answers and refusals for staff must be identical whether or not a section has stock on record. Two places need care when this is built: the refusals of `sayimiBitir`, and `satirlariKur` with an empty category list. Staff messages use scanned rows only. The counts list counts scans, not rows; keep a test that it stays so.
- "Also recorded elsewhere", the four sums and the reason for "count again" exist only on the manager's screen.

### 4.11 Known limits (each needs a test and a line in the docs)
| Case | What happens |
|---|---|
| Two panel products are one product at the till | The till puts the whole difference on the smaller id and answers "expected = counted" for the others (`sayimGrubu`). The figures **can** match, and an extra or missing unit disappears. So before figures are shown, products whose barcode (any equivalent form) or stock code belongs to another product of the branch are left out and listed for the manager: "count these in a full stockroom count". Fallback: the same figures refused twice stop the loop |
| 10 unsorted elsewhere, and 3 unknown extra ones on A | Counting A gives total 10 (truth 13), No section 7. Counting the rest as 10 gives +3. Until then the 7 are visible |
| Negative "No section", sections counted in separate documents (13b) | The total can stay too low; usually the minus is visible. Count the sections together, or do a full count |
| A document without a section **between** two section counts | The next count may see its goods as extra. In almost all cases the tick appears. Help text: always choose the section |
| "No section" holds units that do not exist, and goods leave a section without the section being named | The exit is covered by those units; the section keeps the old number until it is counted. The total stays right |
| Recorded product that the till no longer knows, or that became a weight or length product | No figure. Left out and shown to the manager only |
| Goods carried out before the scan, their document completed after it | Deducted twice. True of every count today. Text at opening: "Complete open transfers first" |

### 4.12 Mixed versions
- Tills from level 3 work as they are; stockrooms need that level already. Full count, category count and cafe output stay byte-identical.
- **Do not roll the panel back while a section count is open or approved but not applied.** Old code would treat the counted number as the quantity of the whole stockroom. Finish or cancel it first. Write this into docs/MAGAZA-STOK.md and KALANLAR.md › "Son durum" with the release.

## 8. Build slices
### Slice 2. Section count (PANEL; one test only in KASA)
**Files.** Migration, `src/server/db/schema/perakende.ts`; LB: one pure function for 4.3 and a new branch in `belgeBolumHareketleri` that touches only counted sections; SB: `belgeAc`, `olaylariYazIslemde`, `satirlariKur`, `bitmisSayimiYenile`, `sayimiBitir`, `saymayaDevam` and the action of 4.7, `kasaSonucuYaz`, `sayimiKasayaDondur` (deletes unscanned rows today; rebuild them), `sayimiOnayla`, `farkListesi`, `bosalacakBolumlerOf`, `sayimCihazlari`, `korSayimKapsamlari`, `belgeGetir`; DB: `sayimHareketleri`, the new reader, `bolumArsivle`; CK (rows, archive); RAF-YERI's `raf-yeri.ts` (query, one call); `src/lib/perakende/stok-belgesi.ts`; `sayim-ac-formu.tsx`, `sayim-ekrani.tsx`, `sayim-bitir.tsx`, `sayim-onay-paneli.tsx`, `depo-bolumleri.tsx`; texts, help, MAGAZA-STOK.md sections 4, 11, 16, contract document (wording only).

**Tests that fail first**
- Every row of 4.4, pure and through the database; 8a, 8b and 8c from the same stored document, checking screen sums, wire rows, history line and loss report.
- 1,000 seeded random sequences of receipts, removals (also naming a section that holds too little), transfers, moves and counts, **compared with the known true stock**: "sections + No section = total" alone cannot find such an error. Each result is right, "count again", ticked, or a limit of 4.11.
- Both message orders: removal applied before and after the count.
- Example 17 through the real actions ends at 12, not 24, with old scans from two phones and one late old scan; the second Finish is accepted.
- Late scans: section answered "not counted"; no section after one section was removed; no section with two sections; a waiting barcode connected after Finish. Never dropped, never in the wrong section.
- All sections counted with "missing" gives the same total as a full count with the same scans.
- Two panel products, one till product: 15 with 13 + 1 counted, and 10 with 6 + 3 counted, against the real till function: no figure is approved.
- KASA, test only: empty scope accepted; zero row and target row applied; one wrong row writes nothing.
- `sifirla` is never sent. A document applied between the till's answer and approval. The same refusal twice stops the loop. Archiving against opening, as a race.
- Staff answers with and without stock on record are equal byte for byte, including Finish and its refusals.
- Location: A counted, then B: the till text shows both; a receipt during an open count does not change the menu bytes.
- 1,500 products, 50,000 scans, 200 sections: measured for Finish, the till's result and a late batch.
- Existing fixtures for full count, category count, wire format and cafes unchanged.

**Review lenses.** (1) Arithmetic and timing against POS. (2) Blind counting and rights. (3) Compatibility: old till, cafe, loss report, rollback, migration.

**Browser.** Open from "Bu bölümü say"; two phones in two sections, one offline for a while; Finish with an unscanned section, both answers; simulated till result; approval with all four sums, the three answers, the tick and "count again"; the uncounted section is untouched. Extend `scripts/magaza-depo-bolumu-e2e.ts`.

**Release note.** "Artık deponun yalnız seçtiğiniz bölümlerini sayabilirsiniz. Öteki bölümler değişmez. Bölümü yazılmamış ürün sayıldığı bölüme yerleşir, toplamı iki kez artmaz. Yerleşmeyen ürünler onayda ayrı görünür. Tam sayım ve kategori sayımı aynen duruyor."

**Left out:** several open counts at once; one count limited to a category *and* a section; sections on the shop floor; a stored usual section per product (a second answer to "where is it"); quantities per section or live section names at the till; a setting for any of this.

## 8. What is left of T10: one moment per product in a full stockroom count (PANEL)

Moving goods while a section count is open is live since panel 0.179.0 (docs/MAGAZA-STOK.md §16 › Bölümler arası taşıma). This part changes an
existing count, so it gets its own pull request and its own review. Decided after two designs and a simulation: the panel finds the products
whose single moment gives a wrong figure and leaves them out of the count; it never sends a corrected figure. No migration, no wire change,
no till release. More short names: **BS** `src/server/perakende/bolum-sayimi.ts`, **ON** `src/lib/perakende/onay-noktalari.ts`. Line numbers
are those of 0.178.0.

### B1. What is wrong
The till compares **all** scans of a product with its stock at the **first** scan. Goods booked onto a shelf before that shelf is scanned are then added twice. Example 16: 3 + 9 = 12 against 7, so +5, and with the receipt 17.

### B2. Rule
**Runs only when all of these hold:**
- `kapsam = 'tam'`, a stockroom that has sections, `sayimBolumleri` null, and the till's answer is not training;
- the row is scanned, is not `kasadaYok`, has at least one live scan with a named section, and its code is not shared (`ortakKodlular`, BS:342).

**When:** in `kasaSonucuYaz` (SB:3321), after the rows are written and before the status becomes `incelemede`.

**Cheap gate first.** Is there a goods document (mal_kabul, cikis, transfer; `onaylandi` or `uygulandi`; `egitim is distinct from true`) in this stockroom, dated after the count's first scan and up to Finish, holding a scanned product whose row is not `uygulanmadi`? If not, stop: nothing is computed or written. Shelves walked before the product's own first scan are covered, because the window starts at the count's first scan.

**Then, per product:**
- `E0` = the till's expected figure, `C` = counted, `D = C − E0` (today's difference).
- `hareket` = named movement that some shelf saw and `E0` did not. Each scanned shelf uses its own first scan; an unscanned shelf uses the start of its walk.
- `D' = C − E0 − hareket`.
- *Needed*: such named movement exists. *Uncertain*: unnamed movement in the window. *Between scans*: a movement falls between two scans of the same shelf.

| Case | Outcome |
|---|---|
| not needed and not uncertain, or `D' = 0` without being needed; and not "between scans with D ≠ 0" | **As today.** Row untouched, sent as today |
| needed and `D' = 0` | **Confirmed.** Not sent; shown as counted = expected, difference 0; no tick |
| needed and `D' ≠ 0`; or uncertain and `D' ≠ 0`; or between scans with `D ≠ 0` and not needed | **Left out.** Not sent, stock unchanged, manager must tick |

**Storage, no new column.** For the last two outcomes write `fark = null` and `beklenen = E0 + hareket`.
- `fark` null and `beklenen = sayilan` means confirmed.
- `fark` null and `beklenen` set but different means left out.
- `fark` null and `beklenen` null stays today's "Kasa hesaplamadı".
- `sayilan` and `ilk_okutma` never change.

CK:92 already omits rows with `fark` null, so the output code is not touched.

**Why not send the corrected figure.** It would need a second meaning for `bolum_hesabi`, a new path in the section writer, and safety across rollback and message order. Leaving a product out changes no stock and cannot make a right record wrong.

**The price is more questions.** My simulation, 3,500 seeds, right / silently wrong / asked in %:

| World | Today | Send corrected | This rule |
|---|---|---|---|
| Calm, every error, records right | 93.5 / 6.5 / 0 | 96.8 / 1.2 / 2.1 | 96.8 / 1.1 / 2.1 |
| Calm, every error, records wrong | 94.4 / 5.6 / 0 | 94.9 / 1.3 / 3.8 | 93.0 / 1.3 / 5.7 |
| Busy, every error, records right | 65.3 / 34.7 / 0 | 80.4 / 6.7 / 13.0 | 80.4 / 5.4 / 14.3 |
| Busy, every error, records wrong | 65.9 / 34.1 / 0 | 68.1 / 7.5 / 24.4 | 58.6 / 5.9 / 35.5 |
| Busy, all sections named, records wrong | 70.2 / 29.8 / 0 | 94.4 / 0 / 5.6 | 73.2 / 0 / 26.8 |

- A product that is right today became silently wrong in at most 0.18% of cases, and in none when the records were right.
- With right records, leaving an asked product alone was correct in 100% of cases.
- The simulator also asks about products scanned without any section, which the rule above leaves alone.

### B3. Files
1. **New src/lib/perakende/tam-sayim.ts** (pure). One function returning `null` (as today) or `{ beklenen }`, with the between-scans check. Export one helper, `sayilanFark(x)`: `fark`, or 0 when `fark` is null and `beklenen === sayilan`.
2. **New src/server/perakende/tam-sayim.ts** (reader). Its own query for documents in `onaylandi` and `uygulandi`, with the same effective date as `etkiler` (BS:216). Approved documents take their sections from live scans, applied ones from the ledger. Read state and rows in one statement, so an apply running at the same time cannot be missed. **Do not loosen `etkiler` or `urunHareketleri`** (BS:215, :232): section counts depend on them.
3. **`kasaSonucuYaz`** (SB:3321): call it; one update for the marked rows.
4. **`sayimiOnayla`** (SB:1616), before `onayNoktalariOku`, only if marked rows exist. Check whether a document of the window touching a marked product was withdrawn after `sonucAt`, or applied after it with that product's row `uygulanmadi`. If so: `sayimiKasayaDondur(tx, b, "kasada", …)`, a history line, and return `{ hata }`, so the message is thrown outside the transaction like `ACILIS_DUZE_DONDU`. It cannot loop, because the next `sonucAt` is later.
5. **ON:** new point and mark `karisik` in `ONAY_ISARETLERI` (:13), `OnayNoktalari` (:37), `onayBulgulari` (:139-167), the mark (:186) and the history text (:215). Narrow `hesapsiz` (:146) to `beklenen === null`. The mark carries the product count, like `hesapsiz`.
6. **src/lib/perakende/sayim-onay.ts:215 and :218:** filter `karisik`. Also farkListesi (SB:2940, :2951, the filter SQL near :2986), onay-noktalari.tsx:96, and `suzgecle` in bolum-onay-paneli.tsx:541 (a new case that returns nothing).
7. **Use `sayilanFark` where a confirmed row must read as 0:** `satirdakiFark` in src/lib/perakende/sayilmayan-satir.ts (a left-out row still shows "—"), fark-listesi.tsx:207, kacak.ts:139 (left-out rows stay "fark bilinmiyor").
8. **src/server/perakende/onay-noktalari.ts:46** (`oncekiKayitlar`): exclude left-out rows, since they never reached the stock.
9. **`bosalacakBolumlerOf`** (called from farkListesi, SB:3049): pass only rows that will be sent, or it warns about sections that will not be cleared.

### B4. Texts

| Where | TR | EN |
|---|---|---|
| Point | Sayım sürerken N ürüne mal geldi ya da üründen mal çıktı, sayılan beklenenle tutmuyor. Bu ürünler sayımın dışında kalacak, stokları değişmez. | Stock came in or went out while N products were being counted, and the figures don't match. These products are left out of the count and their stock doesn't change. |
| Advice | Onaydan sonra bu ürünlerin raflarını bölüm sayımıyla sayın. Burada yeniden okutmayın: okutmalar eskisinin üstüne eklenir. | After approving, count their shelves with a section count. Don't scan them again here: new scans are added to the old ones. |
| Link | Bu ürünleri gör | See these products |
| Tick | Bu N ürün olmadan onayla | Approve without these N products |
| Filter | Sayılırken hareket olmuş | Moved while counting |
| Sent back at approval | Sayım sürerken tamamlanan bir belge geri çekildi ya da bir ürünü uygulanmadı: sayım yeniden kasaya gitti, kasanın yanıtı gelince onaylayın | A document completed during the count was withdrawn or not fully applied: the count went back to the till, approve it once the till answers |

For n = 1 use the singular forms the other points use ("Bu ürün olmadan onayla" / "Approve without this product"). All of this needs `stok.onay`; staff responses do not change.

### B5. Tests that must fail first
New tests/tam-sayim.test.ts (pure) and tests/tam-sayim-db.test.ts (with tests/helpers/zamanli-kasa.ts). Sections are A/B/No section. They were run through a scratch version of the rule.

| Case | Today | Must be |
|---|---|---|
| **16:** 3/4/0, A 3 at 10:00, +5 B at 12:00, B 9 at 15:00 | 17 | **12**, confirmed, sections 3/9/0, no tick |
| 16, receipt still `onaylandi` in the panel when the till answers | 17 | 12, confirmed |
| 16 as a transfer in | 17 | 12, confirmed |
| Mirror: 5/4/0, A 5, −2 B, B 2 | 5 | 7, confirmed |
| 3/4/0, −2 A at 11:00, +5 B at 12:00, A 3, B 9 | 15 | 10, confirmed |
| Unnamed +2 at 11:00 and named +5 B at 12:00, A 3, B 9 | 19 | 14, confirmed |
| 5/0/0, B walked empty 09:00, +5 B 09:30, A 5 at 10:00 | 5 | 10, confirmed |
| 3/4/0, A 3, −4 B by name before B is walked | −1 | 3, confirmed |
| Same, exit without a section | −1 | tick, stays 3 |
| 17: 16 with an unnamed receipt | 17 | tick, stays 12 |
| 25: 6/4/0, unnamed +5 and −5, A 6, B 9 | 15 | tick, stays 10 |
| 16 with 1 lost: B 8 | 16 | tick, stays 12 (truth 11) |
| 2/0/0, receipt of 50 named B, only 45 there | 97 | tick, stays 52 (truth 47) |
| One shelf: 4 at 10:00, +5, 5 more at 13:00 | 14 | tick, stays 9 |
| B 4 at 10:00, A 3 at 11:00, +5 B, B 5 at 13:00 | 17 | tick, stays 12 |
| A 3 named, 9 scanned without section | 17 | tick, stays 12 |

**Must stay as today:** 14 ⇒ 12, 15 ⇒ 5, 19 ⇒ 12, 22 ⇒ 8, 23 ⇒ 6, 26 ⇒ 10; no movement and 1 lost ⇒ 6.

**Also:**
- Approval without the `karisik` mark is refused.
- Document withdrawn after the answer ⇒ approval sends the count back once; the next approval passes.
- `yeniden_hesap` clears the marks and the rule runs again.
- "Sıfırla" neither zeroes a left-out product nor loops.
- A count with only left-out products sends an empty `satirlar` list and ends as applied.
- A left-out row is not an earlier record in the next count.
- The loss report shows 0 for confirmed and unknown for left out.
- tests/magaza-sayim-onay.test.ts:433 (filter list), tests/onay-noktalari.test.ts (mark list) and tests/sayim-onay-uyarilari-db.test.ts:365-373 are extended on purpose.

### B6. Must stay byte-identical
- **Category, section, shop-floor, opening and training counts; stockrooms without sections; products scanned only without a section; shared codes:** saved rows and `belgeCikti` compared before and after, on one world played twice (function on and stubbed out).
- **The `kasada` wire of every count**, and every row of the `onaylandi` wire that is not marked.
- **Staff `belgeGetir`:** deep-equal for a marked and an unmarked product, in all states.
- **Section counts:** bolum-sayimi-db.test.ts and bolum-sayimi.test.ts unedited.
- **Cafes:** no code path reached.

### B7. Docs
- docs/MAGAZA-STOK.md:
  - :1702 (Sayım): one paragraph with example 16 and the three outcomes.
  - The table under "Onaylamadan önce bakın" (:738): row "Sayılırken hareket olmuş | tam depo sayımında, sayım sürerken giren ya da çıkan mal yüzünden rakamı tutmayan ürün: sayım dışında kalır | ister".
  - Filter list (:645); limits below.
- docs/MAGAZA-STOK-SOZLESME.md :246-257: "onaylı tam sayımda bazı okutulan ürünler listede olmayabilir; alanlar aynıdır".
- SURUM-NOTLARI.md, second line: "Bölümlere ayrılmış depoda tam sayım sürerken mal girip çıktıysa ve ürünün rakamı tutmuyorsa o ürün sayımın dışında kalır, stoğu değişmez. Onay ekranı hangileri olduğunu yazar."
- Rerun `npx tsx scripts/asistan-bilgi.ts` and `npx tsx scripts/turkce-ascii.ts`.

**Limits to write down:**
- No section named on any scan of the product: today's rule (16 without sections still gives 17).
- Category counts are not covered.
- Documents completed after Finish, and documents naming the wrong section (example: exit booked from A but taken from B still gives 5, not 7).
- A confirmed product is not sorted into sections by that count: 16 with an unsorted ledger 0/0/7 ends 0/5/7.
- Goods booked but still on the floor cause a tick although today's total would also be right.
- The till's detail screen lists left-out products as rejected in the panel.

### B8. Browser (extend scripts/magaza-sayim-onay-e2e.ts)
1. Example 16, 1280 px: row shows 12, 12, difference 0; no new point; after apply the stock is 12.
2. Case 17: point, link to the filter with one row, Onayla closed until ticked; after apply the stock is still 12.
3. Both in one count, in English at 320 px and Turkish at 390 px: singular and plural, targets ≥ 44 px, no sideways scroll.
4. Withdraw the receipt while the approval screen is open, then approve: the "sent back" sentence shows once.
5. Staff phone on the same count: only "Sayım bitti, yetkili onaylayacak".

### B9. Counts open during the update
- **Still counting, or waiting for the till's answer:** the rule applies when the answer arrives. Scans and the wire before that are unchanged.
- **Already in review or approved:** rows have no mark, so they are approved and applied exactly as today, including the old mistake. To get the rule: Saymaya devam, then Bitir.
- **Going back to 0.178.0:** marked rows look like "Kasa hesaplamadı" and are not sent. Safe.
- The owner does not want the store's open count disturbed. Simplest is to deploy after it closes. If that is not possible, the only visible effect on a full count is the new point.

### Do not build
- **Part B, design 1** (a later single moment sent at Finish): 14.3% silent errors when a third of the goods have no section, and it changes the wire.
- **Part B, design 2's writing path** (send the corrected figure): fewer questions, but more readers to change plus rollback and message-order risk. Reconsider only if managers complain about too many ticks.
- **Full counts through `bolumSonucu`:** changes every full count.
- **A warning without leaving the product out:** the wrong stock is still written.
- **The last shelf's first scan as the single moment:** breaks 14, 15, 19 and 22.
- **The same rule for category counts:** T10 says they stay identical.

### Check by hand before writing
4. Every reader of `fark` null: BS:226, BS:586, BS:952, CK:92, depo-bolumu.ts (lib) :384, sayim-onay.ts:368, ON:146, kacak.ts:139, fark-listesi.tsx:207, bolum-onayi.ts:48. Search again for SQL and exports my patterns may have missed.
5. `kasaUygulandiYaz` (SB:3426) and `sayimHareketleri` (DB:998) when an approved row is missing from the till's list: neither written nor zeroed, as I read it.
6. Is `onaylandiAt` always set for `onaylandi` documents, and are their rows always built by then?
7. A phone sending late scans while the count is `kasada`: rows are rebuilt and the rule must run on the new answer.
8. Training hand-over (stok-devir.ts:313-321) for a count answered in training and later made real: the rule was skipped there.
9. Archived sections: a scan on a section archived during the count must still count as a named shelf.
10. Speed of the new query on a count of several thousand products.
11. The till with an empty approved list: run its real `satirlar()` (server/services/stok-belgesi.ts:111) and `uygulamaKarari` (:463) once.

## 9. What was checked, and what was not
- **Code:** statements about existing behaviour were read at the two commits named at the top.
- **Arithmetic:** the examples of 4.4 were run through a small script of the rule (9a sends nothing). Random runs with three sections, known true stock and removals naming sections with too small a ledger: 200,000 counts of all sections in one document, sections named everywhere: 0 wrong; 200,000 more with 30 % unnamed movements: 0 wrong, about a third "count again" (movements far more frequent than in a store). Section after section in separate counts: 0 wrong in 100,000 from unsorted stock with sections named; with sections recorded wrongly at the start 98.4 % right, the others ticked or visible, 0.06 % silent (4.11). With unnamed movements between the counts and wrong records together, up to 1.4 % silent. With the answer "No section" for goods not found, 200,000 runs: every wrong total was ticked, none silent.
- **Not checked:** the real panel or till code with this rule, the database, any screen, the live store.

## 10. Changed after review
**Accepted:** removals that name a section can still change "No section" (examples 22 to 25); goods that leave a section after its scan; late scans and "not counted"; "count again" as one action with undo events, and leaving a product out; goods that arrived after the walk are not zeroed; the wider tick; the third answer "No section"; the fourth sum and "missing"; inputs instead of one stored difference; two panel products as one till product can match; archiving a counted section; staff columns, size and the new reader; count files exist only for opening counts, and the counts list does not leak (both statements removed); no preselected section; "Section count" visible at once and "Bu bölümü say"; one count with many sections; all points on the move screen; showroom counts do not qualify; a way to settle products with several places; no live section names at the till, instead an applied section count writes the location.
**Changed:** the correction per section is not added to the ledger; everything is compared at `T` with the documents' own scans, which gives the same results with fewer steps. The recount list names all sections of the count, not those on record. Repeated filters: a stricter preselection instead of a new column. "No section" is sent with difference 0 instead of not at all, so the section is written by the same confirmation. Removals without a section keep today's one-section rule, otherwise the order of messages would matter. Moves during a section count are their own slice. The product page line moved to slice 1; the old slice 3 is gone (leftovers now in slice 2, the till part belongs to RAF-YERI).
