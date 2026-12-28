# Assistant cards for the supplier account: contract (T24)

# T24 contract: payment, reminder, invoice and supplier-account cards of the panel assistant

Base commit 891be1e3c, work folder /home/user/wt/odeme-cari. Nothing in the repository was changed while writing this.
Paths are relative to the work folder. "Adapter" = preview.ts + apply.ts + verify.ts of one card. Card texts are Turkish; the
English twin goes into the same `katalog(...)` file. Measured = I ran it; estimated = marked so.

## 0. Decisions in one screen

1. One catalogue card stays one `OpName` with its own OP_INPUTS, OP_META, preview, applier, verifier. Only what the MODEL sees is grouped:
   a tool with a required `is` ("do") field forwards to the op. `assistant_ops.tool` stores the op name, never the group name.
2. Part 1: 5 new model tools for 10 cards. Part 2: 3 new model tools for 7 cards. High-risk cards (double confirmation) are never in a group.
3. No undo calls a delete path and no undo writes `null` over a date. Where only that would restore the old state, the card has no
   "Geri al" and says where to do it (`undoable` false, undo data `null`; precedent: `parasut_urun_bagla` with a new link).
4. Four places where the action is too weak for a card: two actions get an optional, backward compatible "what the card saw" argument
   (`saveReminder.gorulen`, `payDebt(debtId, beklenen)`), the rest is checked by the adapter. No other action changes, no migration.
5. The supplier payment card CAN show the items it closes. The catalogue sentence that says it cannot is outdated (§ 5.8).

## 1. Common rules (all 17 cards)

- **Who.** OP_META.roles = ADMIN for all. Every action here starts with `requireAdmin("sube")` (reminders, invoices, cash-out invoices) or
  `requireAdmin("isletme")` (cari). Manager's list (§ 1.19) does not grow; branch-limited admins cannot open the assistant at all (K12,
  confirm.ts/plan.ts/service.ts `kapsamliMi`). The actions keep their own `kapsamKayitlariKapisi`, so opening K12 later stays safe.
- **Branch and currency.** Resolved record's branch → `paraKartiKapisi("islem:<op>", row.branchId, ctx.branches)` as in `reminderPaid`
  (preview.ts ~456). Needed because four actions have no currency gate: `postponeReminder`, `setReminderActive`, `postponeInvoice`,
  `setInvoiceDueDate`; and `saveReminder` checks only a branch that is SENT. Every op gets an `islem:<op>` row in src/lib/cikti-para.ts.
  Amounts are written with the record's currency; for the ones above only Turkish lira branches open a card.
- **Finding.** `pickByName` or the shared pickers of § 2.3; two matches = QuestionError with options, none = ToolInputError. The model never gives an id.
- **Stale.** `before` holds every value the card shows as "old" plus the values the undo needs. `stale()` reads the same rows again; any
  difference → nothing written, text "<Kayıt> bu arada değişti; kartı yeniden isteyin." Missing record → "<Kayıt> bulunamadı; silinmiş olabilir."
- **No change** (new value = old value) → ToolInputError "Zaten böyle: … Kart açılmadı."
- **Undo.** 1 hour, once (confirm.ts `undoOp`). Condition everywhere: the fields we wrote still hold the value the verifier read after our
  write (`after` in the undo data); otherwise "… bu arada değişmiş; geri alınmadı."
- **History.** Actions log by themselves with "asistan aracılığıyla". Where the action writes no line (closing a reminder; the `undo: true`
  branches of `confirmInvoices`, `dismissCashOutInvoices`, `dismissLinkCandidate`, `dismissCashOut`) the applier writes its own `logActivity`
  "Asistan: …", like `reminderAdd.undo` does today.
- **Never imported by apply.ts:** `deleteReminder`, `undoCashOutInvoiceExpense`, `dropCashOutInvoiceExpense`, `deleteSupplierEntry`, `removeAllocations`,
  `unlinkDebts`, `undoRecentPaid`; never passed: third argument of `restoreReminder`, `acceptStockOnly`, `null` as a due date.

## 2. Tools, grouping, size

### 2.1 What the model sees

| Tool | Part | Cards behind it |
|---|---|---|
| `hatirlatici_duzenle` | 1 | itself (many fields of its own) |
| `hatirlatici_islemi` | 1 | is=`ertele` → hatirlatici_ertele, `kapat` → hatirlatici_kapat |
| `sabit_giderden_hatirlatici` | 1 | itself |
| `fatura_islemi` | 1 | is=`vade_ertele`, `vade_ayarla`, `kategori`, `kontrol_edildi` → fatura_vadesi_ertele, fatura_vadesi_ayarla, fatura_kategorisi, fatura_kontrol_edildi |
| `kasa_satiri_islemi` | 1, 2 | is=`gidere_yaz`, `listeden_cikar` → kasadan_alim_*; part 2 adds `ayri_tut` → kasa_satiri_ayri_tut |
| `tedarikci_borcu_ekle` | 2 | itself, high risk |
| `faturasiz_alim_odendi` | 2 | itself, high risk |
| `faturasiz_alim_islemi` | 2 | is=`ertele`, `vade`, `bekle`, `ayri_alim` → faturasiz_alim_ertele, _vadesi, _bekle, aday_fatura_ayri_alim |

Why grouped: cards that find the same record with the same fields differ in one field; each separate tool repeats those fields and
OP_TAIL (~290 bytes). Why not one big tool: edit and debt have their own long field lists, and a money card behind an `is` value is easier to
pick by mistake. Rejected alternative: one tool per card (numbers below).

### 2.2 Size (measured with the drafts in t24-olcum.ts, `JSON.stringify(toolParams(...))`)

| | tools | bytes | strict set |
|---|---|---|---|
| today | 53 | 65 323 | 8 tools, 8 optional parameters, full |
| part 1 grouped | 58 | 71 587 (+6 264, +9,6 %) | unchanged |
| parts 1+2 grouped | 61 | 75 343 (+10 020, +15,3 %) | unchanged |
| part 1, one tool per card | 63 | 74 940 (+9 617) | CHANGES |
| all, one tool per card | 70 | 81 941 (+16 618, +25,4 %) | CHANGES |

- System prompt: today 26 642 bytes; the tool sentence grows by about 380 bytes (part 1) and 260 bytes (part 2). Manager list (8 tools, 11 749 bytes) and
  manager prompt stay byte-identical.
- Price (src/server/ai/pricing.ts: cache write 2,50 $, cache read 0,10 $ per million tokens). Estimated at 3 bytes per token: part 1 adds ~2 200 tokens, i.e.
  ~0,0002 $ per question from cache and ~0,006 $ per cache write. The list changes once per release, so each part rebuilds the cache once.
- **Strict budget rule (§ 6 note 11).** The budget is full. A new tool with fewer than 2 optional parameters would push
  `tedarikci_odemesi_ekle` or `hammadde_fiyati_degistir` out of strict. All eight new tools have ≥ 2 optional parameters and come after the
  existing op tools, so the strict set stays exactly: ara, asilpos_durumu, urun_tukendi_yap, urun_satisa_ac, parasut_urun_bagla,
  hatirlatici_odendi, tedarikci_odemesi_ekle, hammadde_fiyati_degistir. `faturasiz_alim_odendi`: tedarikci + 3 optional + not = 4, safe.
  Lock this with a test (list of names, before/after). New tools go without strict; their input is still parsed by zod.

### 2.3 Code shape

- `op-specs.ts`: new ops appended to OP_SPECS / OP_INPUTS after `aylik_ayar_degistir`. New `OP_GRUPLARI`:
  `{ [tool]: { title, label, description, input: z.strictObject({ is: enum, … }), isler: Record<isValue, OpName> } }`. Exported helpers:
  `ARAC_ADLARI` (ops that are in no group + groups, order of § 2.1), `islemeCevir(name, raw): { name: OpName; input } `.
  A field that the chosen op does not know must be an error, not ignored: strip `is`, drop `undefined`, let the op's own `.strict()`
  schema answer; message to the model "“vade” bu işte kullanılmaz (is=vade_ertele: tedarikci, faturaNo, faturaTarihi, tutar, sure, not)."
- `op-tools.ts › opTools`: ungrouped specs, then groups; a group is listed only if every op behind it is allowed for the role.
- `PLAN_INPUT.islem` enum = `ARAC_ADLARI` (today `Object.keys(OP_INPUTS)`). `planSteps` first runs `islemeCevir`, THEN `opAllowed(a.islem, me.role)`; it keeps accepting
  a raw op name. The step row and the stored plan input carry the op name. Keep both regexes of tests/asistan-sozlesme.test.ts:183 true.
- Shared resolvers extracted without changing results: `pickInvoice(filter, input, ctx)` out of `invoicePaid` (~560), `pickSupplierCard(name, ctx)` out of
  `supplierPayment` (~691), new `pickDebt`, `pickCashLine`. The receipt hash test (asistan-fis-sube-parasi-db) and existing card texts must not move.
- `plan-card.ts › stepKeys`: reminder ops `hatirlatici:<id>`; invoice ops `fatura:<id>`; cash line ops `kasa-satiri:<id>`; debt ops `borc:<id>`; plus
  `cari:<cardId>` from the preview's `keys` for payDebt, saveSupplierDebt and the payment card (already there). `ELLE_GERI` gets every op of § 3 and § 4
  that can be without a card undo.
- Source tests read the text of the adapters: every op needs its own `const x: OpApplier` / `const y: OpVerifier` (no factory call in the table; the shared
  part goes into plain functions), `undoable: false` and `money:` must stand literally and once per op, verify.ts may only read.

### 2.4 OP_META of the new ops

| Op | risk | scope | action | undo | money |
|---|---|---|---|---|---|
| hatirlatici_duzenle | orta | sube | reminders.ts:saveReminder | kart | true (only if amount or month changes, else `[]`) |
| hatirlatici_ertele | dusuk | sube | reminders.ts:postponeReminder | kart | false |
| hatirlatici_kapat | orta | sube | reminders.ts:setReminderActive | kart | true (−amount, "Bekleyen ödemeler") |
| sabit_giderden_hatirlatici | dusuk | sube | reminders.ts:addFixedExpenseReminder | kart | false |
| fatura_vadesi_ertele | dusuk | isletme | reminders.ts:postponeInvoice | kart | false |
| fatura_vadesi_ayarla | dusuk | isletme | reminders.ts:setInvoiceDueDate | kart | false |
| fatura_kategorisi | orta | isletme | invoices.ts:setInvoiceCategory | kart | false (moves an amount between report lines; said as a warning) |
| fatura_kontrol_edildi | dusuk | isletme | invoices.ts:confirmInvoices | kart | false |
| kasadan_alim_gidere_yaz | orta | sube | cash-out-invoices.ts:writeCashOutInvoiceExpense | ekran | true (+amount, "Aylık harcamalar") |
| kasadan_alim_listeden_cikar | dusuk | sube | cash-out-invoices.ts:dismissCashOutInvoices | kart | false |
| tedarikci_borcu_ekle | yuksek | isletme | cari.ts:saveSupplierDebt | ekran | true |
| faturasiz_alim_odendi | yuksek | isletme | cari.ts:payDebt | ekran | true |
| faturasiz_alim_ertele | dusuk | isletme | cari.ts:postponeSupplierDebt | kart | false |
| faturasiz_alim_vadesi | dusuk | isletme | cari.ts:setSupplierDebtDueDate | kart | false |
| faturasiz_alim_bekle | dusuk | isletme | cari.ts:snoozeDebt | ekran (text: no early undo) | false |
| aday_fatura_ayri_alim | dusuk | isletme | cari.ts:dismissLinkCandidate | kart | false |
| kasa_satiri_ayri_tut | dusuk | sube | cari.ts:dismissCashOut | kart | false |

## 3. Part 1, card by card

Common optional field `not` (assistant's note, ≤ 200) is not repeated. `zDay`, `zName`, `zSube` are the existing helpers. ✎ = required.

### 3.1 hatirlatici_duzenle
- **Input:** `hatirlatici` ✎ name 2–160; at least one of `yeniBaslik` 2–120, `tur` (6 kinds), `tutar` > 0 ≤ 100 000 000, `tarih` zDay, `tekrar` (5), `kacGunOnce` 0–60, `aciklama` 2–300.
  None given → "Neyin değişeceğini söyleyin."
- **Action:** `saveReminder(input)` src/server/actions/reminders.ts ~125, `requireAdmin("sube")`. It overwrites the whole row; the adapter sends
  every old field merged with the new ones, `active: true`, and omits `branchId`, `muhtasarRolu`, `endOfMonth` (then the action leaves them alone).
- **Action change (needed):** optional `gorulen` {title, kind, amount, dueDate, repeat, remindDaysBefore, note, active}: when sent with `id`, the row
  is read `for update` inside the write transaction and compared; different → UserError. The screen does not send it. Reason: the full overwrite would wipe a
  change made between our read and the write (precedents: `seenPrice`, `hesaptan`).
- **Finding:** active reminders by title (as `reminderPaid`: options "ad · şube · gün"; amounts never in the question). A closed one → guide `hatirlatici-yeniden-ac`.
- **Note:** prefixes `FIXED_REMINDER_NOTE` and "Ertelendi · asıl tarih gg.aa.yyyy" stay; `aciklama` replaces only the person's own part; total > 500 → refuse.
- **Card:** "“Kira” hatırlatıcısı değişecek"; one line per CHANGED field `from → to` (Başlık, Tür, Tutar, Sıradaki gün, Tekrar, Hatırlatma, Açıklama), branch, effects eposta + nakit.
- **Warnings:** date of a repeating one: "Sonraki dönemlerin günü de yeni tarihe göre kayar; yalnız bu dönem için erteleme kartı isteyin." · new date is a month end: "Tekrar ayın bu gününde kalır; 'Her ayın son günü' için Ödemeler › Düzenle." · past date: "Yeni gün geçmişte: gecikmiş görünür." ·
  follower of a fixed expense (`fixedReminderFollows`) with new title or amount: "Bu hatırlatıcı “Kira” sabit giderini izliyordu; bundan sonra giderin tutarı değişince kendiliğinden değişmez." · tax reminder
  (`kind: vergi`) with new title: "Vergi takvimi bu hatırlatıcıyı başlığından tanır; yeni başlıkla tanımayabilir."
- **Undo:** `saveReminder(old values, gorulen: after)`. A date change moves `anchorDate`, and the action has no field for it: when the resulting anchor
  differs from the old one (month-end 31, clamped 30/28) a second call `restoreReminder(id, {old dueDate, old anchorDate, active, lastDoneAt, amount, note})`
  WITHOUT the third argument. If the second fails: "Eski değerler geri yazıldı ama ay sonu günü geri konamadı; Ödemeler'den günü kontrol edin."
- **Verify:** every changed field, and that branch, anchor (if the date was unchanged) and repeat of untouched fields kept their value.
- **Refused:** clearing amount or note, changing branch or tax role, closing: "Bunu asistan değiştirmez: Ödemeler › hatırlatıcı › Düzenle."

### 3.2 hatirlatici_ertele
- **Input:** `hatirlatici` ✎, `sure` ✎ hafta | ay. **Action:** `postponeReminder(id, "week" | "month")` reminders.ts ~478 → {dueDate, next, createdId, prev}. Preview uses the same `postponePlan` (src/lib/reminders.ts 1033).
- **Card:** "“Kira” bir hafta ertelenecek"; Tutar; "Bu dönem: 01.11.2027 → 08.11.2027"; repeating: "Seri: 01.12.2027 tarihinden sürer", "Nasıl: bu dönem tek seferlik ayrı bir hatırlatıcıya taşınır".
- **Warnings:** overdue: "Gecikmiş gün bugünden sayılır." · `taxAmountTravels`: "Tutar ertelenen döneme aittir; sonraki dönemin tutarı boşalır." · follower: as in § 3.1.
- **Refused:** `conflict` → the action's sentence ("sıradaki döneme … denk gelir").
- **Stale:** dueDate, anchorDate, amount, repeat, active, note; plus the computed target/next (day changed since preview → stale).
- **Undo — catalogue is wrong.** `restoreReminder(id, prev, createdId)` DELETES the copy. Instead: check the series still stands at `next` untouched and the copy is
  open, unpaid (`lastDoneAt` null) and unchanged. One-off: `restoreReminder(id, prev)`. Repeating: first `restoreReminder(id, prev)`, then `setReminderActive(createdId, false)` + own
  history line. This order on purpose: if the second call fails the payment shows twice, never zero times. Success: "Erteleme geri alındı. Ertelenen kopya kapatıldı; isterseniz Ödemeler › Tüm hatırlatıcılar'dan silin."
  Second call failed: "Erteleme geri alındı ama 08.11.2027 tarihli kopya kapatılamadı: aynı ödeme iki kez görünür; Ödemeler'den kapatın."
- **Verify:** series dueDate = next (or target), copy exists with target day, amount and branch; copy id kept in undo data.

### 3.3 hatirlatici_kapat
- **Input:** `hatirlatici` ✎. **Action:** `setReminderActive(id, false)` reminders.ts ~208. It writes NO history line → applier logs "Asistan: hatırlatıcı kapatıldı · Kira".
- **Card:** "“Kira” kapatılacak"; Durum: Etkin → Kapalı; Tutar; Sıradaki gün; Tekrar.
- **Warnings:** always "Kapatmak ödemek değildir: Ödemeler'den, nakit planından ve sabah e-postasından çıkar." · overdue or due within 7 days: "Bu dönemin ödemesi hâlâ bekliyor (05.11.2027)." · tax: "Vergi takvimi bu ödemeyi göstermez."
- **Undo — catalogue is wrong.** `(id, true)` moves an overdue repeating reminder past today (the unpaid period disappears) and removes the paid record of a one-off. Use
  `restoreReminder(id, snapshot before closing)` for both kinds, two arguments. Condition: still closed, other fields as before.
- **Verify:** active = false, dueDate unchanged. **Refused:** already closed; opening ("Yeniden açmak: Ödemeler › Tüm hatırlatıcılar › anahtar").

### 3.4 sabit_giderden_hatirlatici
- **Input:** `gider` ✎ name, `ilkTarih` ✎ zDay ≥ today, `sube`. **Action:** `addFixedExpenseReminder(fixedExpenseId, firstDate)` reminders.ts ~587 → {dueDate, amount, changesFrom, endMonth}, no id.
- **Finding:** fixed expenses by name in the chosen scope, expenses that have ended excluded.
- **The action has no duplicate check.** Adapter: an ACTIVE reminder with the same folded title in the same branch → refuse "“Kira” için açık bir hatırlatıcı zaten var (sıradaki 01.12.2027). Değiştirmek için düzenleme kartı isteyin."
  A closed one → warning "Aynı adla kapalı bir hatırlatıcı var."
- **Card:** "“Kira” sabit gideri için hatırlatıcı"; Tutar (from `fixedReminderAt`, the same function), Tekrar, İlk gün, Tür, Şube; if `changesFrom`: "Tutar 2028 Ocak'ta değişiyor; hatırlatıcı değişikliği izler."
- **Refused in preview with the action's sentences:** daily expense, first day after the end month, foreign currency branch.
- **Stale:** expense name, versions (amount/period), endMonth, `maxId`, no duplicate meanwhile. **New id:** `createdReminderId({title, dueDate}, maxId)`.
- **Undo:** `setReminderActive(newId, false)` + own line; "Hatırlatıcı kapatıldı (silinmedi)". Condition: unchanged, not paid. **Verify:** the new row's title, amount, day, repeat, branch.

### 3.5 fatura_vadesi_ertele, 3.6 fatura_vadesi_ayarla
- **Input:** `tedarikci` ✎, `faturaNo` ≤ 60, `faturaTarihi`, `tutar` (finding only); then `sure` ✎ hafta | ay, or `vade` ✎ zDay (≥ invoice day, ≤ today + 2 years).
- **Actions:** `postponeInvoice(id, by)` reminders.ts ~545 → {dueDate, prev}; `setInvoiceDueDate(id, date | null)` ~573 → null. The second checks neither "unpaid" nor "exists": adapter does both, and never sends null.
- **Finding:** `pickInvoice` over unpaid invoices. Paid → "Bu fatura ödenmiş görünüyor; vadesi değişmez."
- **Card:** "Kuzey Süt faturasının vadesi"; Fatura (no · day), Ödenecek, "Vade: 10.11.2027 → 17.11.2027"; without a written due date "Vade: 10.11.2027 (tahmini) → 17.11.2027".
- **Warnings:** "Yalnız panelde değişir, Paraşüt'e yazılmaz. Paraşüt'teki vade sonradan değişirse oradaki geçerli olur." (`syncedDueDate`, src/lib/reminders.ts 1077; only for invoices from Paraşüt) · new day in the past.
- **Stale:** dueDate, unpaid, date; for ertele also the computed target.
- **Undo:** `setInvoiceDueDate(id, prev)` if the due date is still ours and the invoice unpaid. If `prev` is null (only an estimate existed) there is no card undo:
  "Kartla geri alınmaz: faturanın yazılı vadesi yoktu. Değiştirmek için Faturalar › fatura › Vade." The catalogue does not mention this case.
- **Verify:** dueDate = target, unpaid still true.

### 3.7 fatura_kategorisi
- **Input:** finding fields of § 3.5 + `kategori` ✎ name of an ACTIVE row of `invoice_categories` (the action also accepts passive ones; the adapter does not).
- **Action:** `setInvoiceCategory([{ id, category }])` src/server/actions/invoices.ts 484 → {previous, changed, missing, stockOnly}. It locks, checks closed months, refuses a linked purchase (E-45).
- **Finding:** `pickInvoice` over all invoices of the supplier, paid or not; more than 8 left → "Faturanın numarasını ya da gününü söyleyin."
- **Card:** "Kuzey Süt faturasının kategorisi"; Fatura, Tutar, "Kategori: Diğer → Hammadde & İçecek"; "Kontrol: bekliyor → kontrol edildi" when it was waiting.
- **Warnings by role of old/new category:** into or out of kafe dışı / ortak hesabı: "Stok miktarları bu fatura için yeniden hesaplanır." · any role change: "Tutar gelir-giderde yer değiştirir: Gider → Mal alışı." · accepted "mal alışı sayılmasın" decision: "Bu fatura için verdiğiniz karar düşer; Geri al kararı geri getirmez."
- **Refused in preview** (same sentences as the action): closed month, linked purchase, same category (if it is only waiting: "Kategorisi zaten böyle; kontrol edildi yapayım mı?").
- **Undo:** `setInvoiceCategory([{ id, category: old }])`, then `confirmInvoices([id], true)` if it was waiting for review before (the action always clears the flag; the catalogue misses this). Condition: category is still ours.
- **Result text** tells `stockOnly`: "Kategori değişti ama fatura kontrolde kaldı: kalemi hammaddeye bağlı, kategorisi mal alışı değil." `changed: 0` is not success. **Verify:** category and needsReview.

### 3.8 fatura_kontrol_edildi
- **Input:** finding fields. **Action:** `confirmInvoices([id])` invoices.ts 671 → {changed, ids, kept}. Never the third argument.
- **Finding:** `pickInvoice` over `needsReview = true` only.
- **Card:** "Kuzey Süt faturası kontrol edildi sayılacak"; Fatura, Tutar, "Kategori: Hammadde & İçecek (tahmin)", "Kontrol: bekliyor → kontrol edildi".
- **Refused:** `stockOnlyIds` contains it and it is not accepted: "Kalemi hammaddeye bağlı ama kategorisi mal alışı değil: önce kategoriyi değiştirin." The same if `kept` comes back filled at confirmation; `changed: 0` is not success.
- **Stale:** category, needsReview, amount. **Undo:** `confirmInvoices([id], true)` (no history line → own line); condition: still checked, category unchanged. **Verify:** needsReview = false.

### 3.9 kasadan_alim_gidere_yaz
- **Input:** `gun` ✎ zDay, `yer`, `tutar`, `sube`, `kategori` ✎ name of an active expense category. **Action:** `writeCashOutInvoiceExpense({ id, categoryId })` src/server/actions/cash-out-invoices.ts 37 → {expenseId}. Locks the line, checks currency and "still pending".
- **Finding:** `loadPendingCashOutInvoices` for the scope, same day, then amount, place. The shop name is kept from the model today (isletme-tools.ts 226): option buttons and the card show it, the
  model's text gets day · amount · branch, the line carries `personal: true`, the title has no shop name.
- **Card:** "Kasadan alım Aylık harcamalar'a yazılacak"; Kasa günü, Yer, Tutar, Şube, Kategori, "Harcama günü: …" (`expenseDateFor(gun, receiptDate)`), "Ödeme: nakit". Money: "Aylık harcamalar +1.250,00 ₺ (Kasım 2027)".
- **Warnings:** "Faturası sonradan gelirse alım iki kez sayılır; Faturalar bunu gösterir." · line younger than 7 days: "Fatura birkaç gün içinde gelebilir."
- **Closed month: neither the action nor `writeCashOut` looks at it.** The entry would be "held": in no report until someone decides in Ayarlar › Dönem kapanışı. Adapter refuses (preview, stale and right before writing):
  "Ekim 2027 kapalı: yazılan harcama hesaba girmez, karar bekler. Faturalar ekranından yazıp Ayarlar › Dönem kapanışı'nda karar verin."
- **Stale:** still pending, amount, date, branch, category active. **Verify:** expense entry of this line: amount, category, day, branch.
- **Undo:** none on the card. The catalogue's "bildirimdeki Geri al" does not exist after a card and the action's undo deletes. Text: "Kartla geri alınmaz: Aylık harcamalar › kayıt › Sil; satır yeniden faturasını bekler."

### 3.10 kasadan_alim_listeden_cikar
- **Input:** `gun` ✎, `yer`, `tutar`, `sube`. **Action:** `dismissCashOutInvoices({ ids: [id] })` cash-out-invoices.ts 105 → {ids}. It also accepts lines counted twice; the card opens only for PENDING ones.
- **Card:** "Kasadan alım listeden çıkarılacak"; Kasa günü, Yer, Tutar, Şube; "Liste: fatura bekliyor → çıkarıldı".
- **Warnings:** "Gelir-gidere hiçbir şey yazılmaz: faturası girilmediyse bu alım hiçbir hesapta görünmez." · "Bir saatten sonra ekranda geri almanın yolu yok."
- **Undo:** `dismissCashOutInvoices({ ids: [id], undo: true })`. It removes the mark without looking and writes no line. Adapter first reads `loadHandledCashOuts`: our entry must exist and have NO `invoiceId`
  (an adopted invoice's link would be cut and the purchase counted twice). Own history line. **Verify:** line not pending, handled mark present; after undo pending again.

## 4. Part 2, card by card

Supplier by `pickSupplierCard` (only suppliers that have a card). All actions `requireAdmin("isletme")`; screen gate `/panel/tedarikciler` is Turkish lira only.
Debt finding `pickDebt(pool, { alim ≤ 160, alimGunu, tutar })`: label "ne alındı · gün · tutar"; several → question.

### 4.1 tedarikci_borcu_ekle (high risk)
- **Input:** `tedarikci` ✎, `tutar` ✎ > 0, `alimGunu` ✎ (this month, ≤ today), `neAlindi` ✎ 2–200, `gider` ✎ faturasi_gelecek | gidere_yaz, `kategori` (required and only for gidere_yaz), `sube` (only gidere_yaz), `vade` ≥ alimGunu, `aciklama` ≤ 500.
- **Action:** `saveSupplierDebt(input)` src/server/actions/cari.ts 170 with target {cardId}, id/paid/photoId/adoptExpenseId/kasaChoice null, confirmPast [], `applyCredit: false`, `expenseBranch` ALWAYS explicit in gidere_yaz.
- **`ok: true` is not success:** `needs: "kasa"`, `"past"` or `"skipped"` = nothing or something else was written → report as not done with the path. Preview runs the same read (`kasaCheck`, src/server/cari/kasa.ts 70, ±3 days):
  match → refuse "Kasada bu tedarikçinin adıyla yakın günde bir satır var (12.11.2027, 1.250,00 ₺); hangisi olduğunu Tedarikçiler › Borç ekle penceresinde seçin."
- **Card:** "Kuzey Süt hesabına borç: 1.250,00 ₺"; Alım günü, Ne alındı, Vade (or "tahmini 12.12.2027"), Gider ("Faturası gelince yazılır" / "Aylık harcamalar'a yazılır: Hammadde · Tuzla"). `confirmAmounts` = the amount.
- **Warnings:** same supplier, amount and day already a debt; unpaid invoice of the supplier within linkTolerance: "Bu alımın faturası gelmiş olabilir: KS-104, 1.250,00 ₺."; account money: "Hesaptaki 300,00 ₺ bu borca sayılmaz; saymak için Tedarikçiler › Borçlara say."
- **Stale:** card exists, no new kasa line, no equal debt meanwhile, category active. **Verify:** entry by returned id: amount, day, due, mode, and the expense entry in gidere_yaz (or none).
- **Undo:** screen: "Tedarikçiler › Kuzey Süt › Hesap hareketleri › kayıt › Sil (15 dakika içinde geri alınır)."

### 4.2 faturasiz_alim_odendi (high risk)
- **Input:** `tedarikci` ✎, `alim`, `alimGunu`, `tutar`. **Action:** `payDebt(debtId)` cari.ts 605 → {paymentId, creditAllocationIds, credited, amount, method}. Pool: `loadCariIndex().openDebts`.
- **Action change (needed):** `payDebt(debtId, beklenen?: { kalan, hesaptan, sekil })`; `payDebtTx` (src/server/cari/entries.ts 906) compares under the account lock before it writes. Different → "Tedarikçinin hesabı bu arada değişti; kartı yeniden isteyin." Money rule same as `hesaptan` in fatura_odendi. Screen call unchanged.
- **Card:** "Kuzey Süt · süt alımı ödendi: 1.250,00 ₺"; Alım, Kalan, "Hesaptan sayılacak: 300,00 ₺", "Kayda geçecek ödeme: 950,00 ₺ · Havale · bugün" (`netCredit` over the same items; `methodFromCard`). `confirmAmounts` = Kalan.
- **Warnings:** "Yalnız kayıttır; banka ödemesi yapmaz, kasayı kullanmaz." · strong invoice candidate of this debt: "Bu alımın faturası gelmiş görünüyor (KS-104); önce Faturası geldi'ye bakın: aynı mal iki kez ödenebilir."
- **Undo:** screen, and the catalogue is only half right: Son ödenenler lists it only if a payment row was written. With payment: "Ödemeler › Son ödenenler › Geri al (30 gün); hesaptan sayılan 300,00 ₺ sayılı kalır." Covered fully by account money: "Son ödenenler'de görünmez: Tedarikçiler › Kuzey Süt › ödeme › Neye sayıldı."
- **Verify:** debt remaining = 0, payment row (amount, method, day) or none, credited sum.

### 4.3 faturasiz_alim_ertele, 4.4 faturasiz_alim_vadesi
- **Input:** finding + `sure` ✎ or `vade` ✎ (≥ purchase day, ≤ today + 2 years). **Actions:** `postponeSupplierDebt(debtId, by)` cari.ts 631 → {previous, dueDate}; `setSupplierDebtDueDate(debtId, due)` 650. Neither checks "open" or "linked to an invoice"; the pool (openDebts) and `stale` do.
- **Card, stale, null rule, verify:** as § 3.5 ("Vade: 01.12.2027 (tahmini) → 08.12.2027"). **Undo:** `setSupplierDebtDueDate(id, previous)` only if previous is not null; else "Kartla geri alınmaz: alımın yazılı vadesi yoktu; Tedarikçiler › Kuzey Süt › alım › Düzenle."

### 4.5 faturasiz_alim_bekle
- **Input:** finding. **Action:** `snoozeDebt({ debtId })` cari.ts 586 → {until}. It takes any debt; the adapter only those in `loadCariIndex().lateDebts`, else "Bu alım için gelmeyen fatura uyarısı yok."
- **Card:** "Fatura uyarısı 45 gün ertelenecek"; Alım, "Yeniden uyarır: 28.12.2027". Undo text: "Erken geri almanın yolu yok; borç ve vadesi değişmez." **Stale:** still in lateDebts, same `until`. **Verify:** remindAfter = until.

### 4.6 aday_fatura_ayri_alim
- **Input:** finding + `faturaNo` ✎. **Action:** `dismissLinkCandidate({ debtIds: [id], invoiceId })` cari.ts 562. Pool: `loadCariIndex().strong` and `.weak`. A candidate that covers several purchases → refuse (one record per card): "Bu aday birden çok alımı karşılıyor; Tedarikçiler'den seçin."
- **Card:** "KS-104 bu alımın faturası sayılmayacak"; Alım, Aday fatura (no, day, amount), "Öneri: gösteriliyor → gösterilmez". Warning for strong ones: "Fatura Ödemeler'de yeniden ödenecek görünür."
- **Undo:** same action with `undo: true`, only if the invoice is still in `dismissedInvoiceIds` and the purchase unlinked; own history line. **Verify:** `dismissedInvoiceIds` contains it.

### 4.7 kasa_satiri_ayri_tut (is=ayri_tut)
- **Input:** `gun` ✎, `yer`, `tutar`, `sube`. **Action:** `dismissCashOut({ cashOutId })` cari.ts 674. The action does not check that the line is in the strip or free; the adapter requires it in `loadCariIndex().kasaPending`.
- **Card:** "Kasa satırı tedarikçi hesabına işlenmeyecek"; Kasa günü, Yer (personal), Tutar, Şube, Tedarikçi. Warning: "Bu para tedarikçiye ödemeyse hesabı eksik kalır; o zaman Ödemeye çevir'i kullanın."
- **Undo:** `undo: true` if the id is still in the KASA_AYRI list and no payment took the line; own history line. **Verify:** `loadKasaHandled` contains it, kasaPending does not.

### 4.8 tedarikci_odemesi_ekle: the items it is expected to close
- The reading half of `lockAccount` (src/server/cari/entries.ts 134) is pure once the rows are there: `openItems` + `linkCandidates` (strong → `quiet: "link"`, skipped) + `allocateFifo(items not quiet, amount)`; the lock only protects the write.
  Move that half into one shared function used by `lockAccount` and by the preview, so estimate and write cannot drift. The preview must not call `startTracking` (it writes; it does not change open balances).
- **Card** (only `dagitim = otomatik`): lines "Kapanacak (beklenen): KS-104 8.450,50 ₺, süt alımı 1.200,00 ₺", "Kısmen: KS-140 1.549,50 / 1.800,00 ₺", "Hesapta kalacak: 0,00 ₺"; at most 6 names, then "+3 kalem". Skipped strong candidate → warning "KS-151 atlandı: hesaptaki bir alımın faturası olabilir."
- **`before`:** today `z.object({}).strict()`. New: `{ beklenen?: { satirlar: { tur, id, tutar }[] ; hesapta: number } }`, field optional → an old card (`{}`) parses, is not compared and confirms as before.
- **Stale:** recomputed estimate differs in items, amounts or rest → "Tedarikçinin açık kalemleri bu arada değişti; kartı yeniden isteyin." The gap between this check and the lock stays (milliseconds): the result message already says what was really counted, and verify compares the allocations with `beklenen` and reports a difference.

## 5. Stored plans, old and new

- No migration. New op names have no old rows. Never rename an op later: `assistant_ops.tool` is the key at confirmation.
- Existing ops: args schemas unchanged; the only `before` that changes is the optional one in § 4.8. Test: a row with `before: {}` made by hand confirms.
- Open plan cards from before the update hold op names → same path. The 10 minute lifetime closes everything else: expired → "Süresi doldu".
- Going back to the older version: a waiting card with a new name is refused by `partsOf` ("Kartın verisi geçersiz"), nothing is written; a done card loses its Geri al button. Both acceptable.
- Groups are not stored, so regrouping later needs nothing.

## 6. Voice and MCP

- src/server/asistan-ses/matris.ts `ASLA_VERILMEYEN`: part 1 adds the 10 op names + `hatirlatici_islemi`, `fatura_islemi`, `kasa_satiri_islemi`; part 2 the 7 op names + `faturasiz_alim_islemi`. The ElevenLabs definition does not change.
- MCP (src/server/mcp/tools.ts) gets nothing; tests/claude-baglanti.test.ts ~514 stays as it is and proves it.

## 7. Tests

Change deliberately (each with the reason in the diff):
- tests/asistan-sozlesme.test.ts: `undoable: false` literal count (+1 part 1, +3 part 2; the conditional ones are written `undoable: prev !== null`), money count (+3, +2), row checks follow the catalogue. tests/fixtures/asistan-siniflanmamis.json must NOT grow.
- tests/asistan-islemleri.test.ts: action import list of apply.ts; `opTools` names = `ARAC_ADLARI` (today OP_NAMES); prompt contains every model-visible name and every `is` value; the document still contains "henüz yok" elsewhere.
- tests/asistan-okuma.test.ts 509–535 (op tool slice); tests/asistan-plan.test.ts (enum, stepKeys); tests/cikti-para.test.ts (names); tests/asistan-ses*.test.ts (list).
- tests/asistan-personel.test.ts 250/252/279 use `OP_NAMES.slice(-n)`: rewrite to names, new ops go at the end. Line 95, the "yuksek" list, grows in part 2 by tedarikci_borcu_ekle and faturasiz_alim_odendi.
- tests/asistan-netlestirme-db.test.ts: a CASES entry per op (setup, input, tamper, diff, undo).
Must stay green untouched: tests/asistan-fis-sube-parasi-db.test.ts (fixed hashes), manager list and MANAGER_PROMPT in tests/asistan-sayim-ayar.test.ts.

New files tests/asistan-odeme-kartlari-db.test.ts (part 1), tests/asistan-cari-kartlari-db.test.ts (part 2); per card:
1. card shows old and new, nothing written; 2. confirm writes exactly once, verify = match, history line names the assistant; 3. each `before` field changed → nothing written, sentence; 4. undo restores every column (compare whole rows);
5. undo refused after a change, after 1 hour, and the second time; 6. two equal names ask, unknown name refuses; 7. manager, staff and branch-limited admin refused; foreign currency branch refused; 8. row count of the touched tables never drops.
Special: month-end anchor 31 in a 30 day month (3.1); postponed repeating reminder undone: both rows present, copy closed, exactly one open (3.2); overdue period still there after closing + undo (3.3); second fixed-expense card refused (3.4); null previous due date → no button,
due date never null (3.5, 4.3); needsReview back to true (3.7); `kept` (3.8); closed month refused, also when closed between card and confirmation (3.9); adopted invoice link survives (3.10); `needs: kasa` / `skipped` not success (4.1); two cards on the same account money at once, the second writes nothing (4.2);
candidate with two purchases refused (4.6); estimate = real allocation for exact, partial, surplus, strong candidate, several due dates (4.8).
Source tests: apply.ts contains none of the names in § 1 "Never imported", no `restoreReminder(` with three arguments, no `DueDate(…, null)`. Strict set list; byte ceiling 72 500 after part 1 and 76 500 after part 2; group field error; group + plan with raw and grouped names.

## 8. Documents (same pull request)

- docs/ASISTAN-ISLEMLER.md: line 13 and 687–691 (item estimate, part 2), 15–20 (count and list), § 1.17 (screen-only undo ops), § 1.18 (high-risk list, part 2), new short § on grouped tools, tables § 2.4 (744–760) and § 2.5 (762–773): "var" + the corrected undo column, § 6 notes 3, 8, 11 (new counts).
- docs/ASISTAN.md (tool count and size), docs/ASISTAN-SES.md (never-given list), src/lib/assistant/guides.ts: `instead` of `hatirlatici-yeniden-ac`, `fatura`, `cari-kasa-dagitim`. Then `npx tsx scripts/asistan-bilgi.ts` and `npx tsx scripts/turkce-ascii.ts`.
- Labels for op names (cards) AND group names (progress line) in src/components/panel/assistant/arac-metin.ts, tr + en.

## 9. Where the catalogue is wrong or silent

1. hatirlatici_duzenle undo "anchorDate dahil": `saveReminder` cannot write anchorDate. → § 3.1.
2. hatirlatici_ertele undo with createdId deletes a row. → § 3.2.
3. hatirlatici_kapat undo `(id, true)` skips an unpaid period or drops a paid record; closing leaves no history line. → § 3.3.
4. Due date undo for an invoice or purchase that only had an estimate would clear the date. → § 3.5, 4.3.
5. fatura_kategorisi undo leaves the invoice marked as checked. → § 3.7.
6. kasadan_alim_gidere_yaz: no "bildirimdeki Geri al" after a card; closed month not checked anywhere. → § 3.9.
7. kasadan_alim_listeden_cikar / kasa_satiri_ayri_tut / aday_fatura: undo is blind and unlogged. → adapter checks.
8. faturasiz_alim_odendi: not always in Son ödenenler. → § 4.2.
9. tedarikci_borcu_ekle: three `ok: true` answers that wrote no debt. → § 4.1.
10. Supplier payment "aynısı kurulamaz": it can. → § 4.8.

## 10. Risks for money records

| Risk | Guard |
|---|---|
| A due payment disappears (closing, undo of closing, undo of a postponed series) | warning on the card, snapshot restore, order of the two undo calls, test "exactly one open" |
| The same cost counted twice (cash purchase written, invoice arrives; second reminder for the same fixed expense) | warning, duplicate refusal, existing "iki kez sayılıyor" list |
| The same goods paid twice (purchase marked paid while its invoice is there) | strong-candidate warning; quiet items skipped in the estimate |
| Account money used by two cards at once | expected values checked under the lock in `payDebt`; estimate compared for payments |
| Cost in a closed month ends in no report | card refused, checked three times |
| A purchase leaves the list and is in no report | plain warning, 1 hour undo; after that no way back on any screen (existing behaviour) |
| Reports or stock shift because of a category | role change named on the card; closed month and linked purchase refused by the action |
| Tax amount emptied in the series after postponing | warning; undo writes it back |
| Whole-row overwrite of a reminder | `gorulen` checked inside the transaction |
| Undo is two calls, second may fail (3.1, 3.2, 3.7) | the safer half first, truthful sentence, history line for each |
| Model picks the wrong `is` | no money card in a group except kasadan_alim_gidere_yaz (orta); card title names the act; confirmation by a person |

Part 1 is complete by itself (catalogue says "var" for ten rows). Part 2 depends on part 1 only for `OP_GRUPLARI` and `kasa_satiri_islemi`. Both need the independent review that isler.md asks for.

## 11. As built, part 1 (differences from §§ 1–8; the code is right, the sections above are not rewritten)

1. **Where branch-limited administrators are stopped (§ 1 "Who").** Not in confirm.ts / plan.ts: those carry only the scan marker. The real refusals are
   `src/server/ai/assistant/service.ts` (`user()` returns null through `kapsamliMi`, no chat) and `src/server/actions/assistant-ops.ts`
   (`requireRole("admin", "manager")` without a surface class redirects). Test: tests/yonetici-kapsami-bildirim-db.test.ts (a card opened before the
   account was limited cannot be confirmed either). The actions refuse a second time by themselves.
2. **Plan schema is two schemas (§ 2.3).** `PLAN_INPUT` = what the model sees (tool names, groups included, grouped cards excluded); `PLAN_KAYDI` = what the
   server parses (card names and tool names). `confirm.ts › stepsOf` reads stored plans with `PLAN_KAYDI`. The stored plan input is rewritten to card names.
3. **Group → card happens once, in plan.ts** (`islemeCevir`), not in op-tools.ts: chat, suggestion and plan steps share it. Errors are `IslemHatasi` → `ToolInputError`.
4. **Texts** live in their own catalogue `src/lib/assistant/odeme-kart-metin.ts`, shared readers in `src/server/assistant-ops/odemeler.ts` (read only).
5. **Shop name (§ 3.9):** the line flag is `yalnizKart`, not `personal`; `personal` also hides the money effect and its text says "tutar".
6. **Invoice finding:** the finder of the existing `invoicePaid` card moved into the shared `uyanFaturalar` + `tekFatura` (same order, same sentences: `FATURA_SOZU.odendi`); the four new
   invoice cards use the same functions with their own words.
7. **Fixed-expense candidates** are read for the chosen scope and the business-wide ones; the option text never carries the amount (salary items).
8. **Extra warnings:** due date cards always say "Yalnız vade değişir: ödeme yapılmaz, talep edilmez."; the Paraşüt sentence only for Paraşüt invoices.
9. **Follower warning (§ 3.1, 3.2)** is computed (`izlenenSabitGider`: does the reminder follow before, does it follow after), not guessed from title/amount.
10. **Undo of an edit** also sends `gorulen` (the state after our write). **Undo of a category** says when the dropped "mal alışı sayılmasın" decision did not come
    back and the invoice waits for review; it is refused when the category OR the review state changed after the card (§ 3.7 says category only: "Kalsın" pressed in between would be lost). **Undo of "kontrol edildi"** answers ok without writing if the invoice is still waiting.
11. **Category verify** does not count "still waiting for review" as a difference: the action keeps a stock-linked invoice there on purpose and the message says so.
12. **Closed month (§ 3.9)** is asked in the preview, in `stale` and again right before the write (`kapaliAyaGider`, `assertPeriodOpen`).
13. **Size, measured with `toolParams`:** 58 tools, 71 669 bytes (planned 71 587; before 53 / 65 323). Strict set the same 8 names. Manager: 8 tools, 11 749 bytes,
    unchanged. System prompt 26 933 bytes (before 26 642). Ceiling in the test: 72 500.
14. **Remaining gap:** for actions without an expected-value argument (postpone, close, due date, category, check, cash lines) the time between the stale check and the write is
    milliseconds, the same as on the screens. Only `saveReminder` overwrites a whole row, so only it got the locked comparison.
15. **For part 2:** `kasa_satiri_islemi` takes `ayri_tut` by one more line in `OP_GRUPLARI`; `OP_GRUPLARI` values must have a card in every role of the tool (a group is listed only if every
    card behind it is allowed). `cari-kasa-dagitim` in guides.ts (§ 8) is about the supplier account and was left for part 2.
16. **Refusals of the called actions now have an English half** (an English user would have read Turkish): the three sentences of cash-out-invoices.ts that the two cash cards can reach and
    `linkedInvoiceProblem` / `linkedInvoiceRefusal` (src/lib/cari/match.ts) moved into `kararHata` (src/lib/karar-hata-metin.ts), Turkish unchanged letter by letter. With that the linked
    purchase refusal of § 3.7 is a `KartReddi` in the person's language instead of a Turkish model text. The other sentences of cash-out-invoices.ts stay as they are until the Invoices screen is translated.
17. **Golden file** tests/fixtures/para-altin/dil-magaza/notlar.json got ten added lines (the closed-output sentence of each new card); nothing else in it changed.
18. **Missing input is not a question:** four model texts of the first draft said "kullanıcıya … sor"; tests/asistan-netlestirme.test.ts forbids that (doubt = `QuestionError`), so they now only state what is wrong.
19. **Listing check right before the write (§ 3.10):** `cashOutDismiss.apply` reads "still pending" again, because the action itself also accepts a purchase counted twice.
20. **docs/ASISTAN.md › Model ve maliyet** carried an old count (52 tools, 83 000 characters); it now says 58 tools and about 92 000 characters (measured: 67 078 + 24 904). Tokens and prices there stay estimates.
