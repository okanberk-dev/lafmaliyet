# Warnings: review findings (T38)

## Till: people and screens

REVIEW: till warnings (kasa-uyari, uncommitted on d1ddd86f). Angle: people, interface, rules.
Verdict: no "engel". Four "yuksek" to fix before shipping, all about money warnings. My copy, pictures and saved diff are deleted; the work folder's diff was unchanged when I finished.

YUKSEK
1. After "Anladım" on K-301, the bill can be sent to the device again in full.
   - Case: basket cancelled in AsilPOS, device then reports "paid" (K-301), manager taps Anladım, cashier sends to device.
   - Result in a throwaway test: before Anladım 409 `okc_alindi`; after it 200, receipts `gonderildi 13000` + `silindi 13000`, bill total 13000. The customer can pay twice.
   - Cause: `fiscalHeldQty` (server/services/orders.ts:180-192) holds the items of `iptal`/`silindi` receipts only while K-301 is unacknowledged. By reading, HEAD did not hold them either, but Anladım is now the step we tell managers to take.
   - Proposal: keep these items held after Anladım, as for `hata` receipts; allow only payment by hand. Add a test.
2. After "Anladım" on an ordinary K-301, the screen tells staff to collect again.
   - Seen as patron with automatic sending on: Öde > Kredi kartı > main button gives 409 `okc_unresolved`: "...Kalanı kasadan alın..." next to "Yeniden dene". The full amount was already taken.
   - The builder avoided this sentence in `unresolvedReceipt`, but `sendOrderToDevice` (server/okc/service.ts, about line 305-317; tr.ts:4418) still uses it.
   - Proposal: for a receipt with K-301, open or closed, say "Bu ödeme cihazda alındı; Başka yoldan aldım ile işleyin" and make that the main button.
3. "Anladım" on K-301 removes the double-payment guard in one tap, without saying so.
   - As patron: one tap, no question, then a 4 s note "Uyarı kapatıldı; ödeme adisyona elle işlenebilir".
   - The cashier's PIN window says only "Cihazda alınan ödemenin uyarısını kapatma".
   - The box tells patron and müdür "yöneticiyi çağırın". The real steps (check the device receipt, then enter the same amount) are only on the help page, and the amount is not shown (`tutar: null`).
   - Proposal: manager text in the box, the receipt amount, and a confirmation: "Cihazın fişini gördüm, ₺… elle işlenecek".
4. A newer K-302 hides an open K-301.
   - `ParaUyarisiSeridi` draws only `liste[0]`. With both open, only K-302 "Kalanı kasadan alın" showed, plus "1 para uyarısı daha var", which cannot be tapped.
   - Proposal: K-301 always first, and make the count open the list.

ORTA
5. K-306 is lost when the payment window closes.
   - Half of ₺490 in cash, reply cut: the server had recorded ₺245. The X closed the window with no question, the box was gone on reopening, and a further ₺122,50 was accepted. The remaining amount had refreshed correctly here; I did not test it stale.
   - The contract says a "dur" box stays until Anladım or the result. Proposal: ask before closing, or keep the request per bill.
6. K-303 is lost when you leave the bill. Öde > Masalar > back: no box. The send id is also component state (PaymentModal.tsx about 183-194), so a retry would carry a new id. The builder claims only close/reopen, which I did not retest. I did not produce a double charge. Proposal: keep both per bill outside the component.
7. Several coded warnings at once cover the screen for up to 20 s.
   - Four toasts need 700 px on a 320×568 phone: the first is off the top (-309 px) and its text cannot be read. On 390×844 they cover the back button and products; on 844×390 they run off the bottom.
   - Öde stayed free on the till PC and tablet; the Sepet bar stayed free on phones. Proposal: at most 2 (phone 1) plus "n uyarı daha", since "Son uyarılar" keeps the rest.
8. Help page: search is buried under "Son uyarılar". With 12 entries the box starts at 1,678 px on an 844 px phone and 1,066 px on a 768 px till PC. Proposal: search first, or 3 rows plus "Tümü".
9. Code search is too strict. `K-301`, `k301`, `K 301` work; `301`, `K-301 nedir`, `K-401)` and the text exactly as shown, `(K-900, kayıt 12)`, give "Soru bulunamadı". The placeholder "Sorularda ara" does not mention codes. Proposal: find the code anywhere in the text and accept bare numbers.
10. The source scan is easy to pass by accident. These breaks were NOT caught: fixed-text `toast.warn`, `useToasts…push({tone:'err'})`, `toast.err(variable)`, `toast.err(x ? 'Olmadı' : errorMessage(e))`, an empty catch with any comment (66 today), `.catch(() => null)` and similar (62 today), a new 500 reply without `kod` (named in contract §7.4). `api/` and `shared/` are not scanned. Proposal: at least cover push/warn and 500 without kod, and count commented catches.

KUCUK
11. A repeated same-code toast gets a new id: an open copy box disappears and focus drops to the page (seen with K-201). Keep the old id.
12. P codes: the till says "Panelde Yardım bölümünde açıklaması var". The panel branch's Help only explains the pattern; codes are looked up in Ayarlar › Hata kaydı. Correct the sentence.
13. `duzey` in the code list changes nothing on screen: K-301 set to "bilgi" with the document regenerated passes the tests I ran. Use it, or test it against the screen.
14. Also not caught: a text over 160 letters (K402.degisim, English), removing Kopyala's box from the strip, copy failure not opening the box, removing the toast button's touch size.
15. K-103 (damaged file) shows the same toast as K-102 (locked file). The contract allows it, but "restart" is weak advice for a damaged disk.
16. English mixes "AsilPOS Uzaktan" with "The Remote page failed" (U900.neden). docs/UYARILAR.md says any code can be looked up in Yardım, but Uzaktan has no /yardim.
17. `uyari-kalan.ts`: counts match the source and were not inflated in the two files compared with HEAD. But form hints (ClosedOrders "kalemi seçin", "neden yazın") sit there as debt; the `uyari-kodsuz: form` mark is used 0 times.

GOOD
- Copying: the exact text reaches the clipboard; with both ways blocked, a selected read-only box opens. No names, amounts or addresses in it.
- No sideways overflow and no touch target under 44 px on the touch screens measured. Dark and English are readable. Turkish and English match for all codes apart from 16.
- Tests caught: deleted code, changed title, missing English, stale document, unlisted code, "ters gitti", fixed `toast.err`, silent catch, ErrorState without error, strip removed, 20 s changed, touch-hold removed.
- By reading: no new request to site or panel; the start-up retry and Hata kaydı ask only the till's own server.

TRIED: six uyari test files on Node and sql.js (all pass, 2 skipped), 27 rule breaks, real server and Chromium with the training device.
SAFETY: my first server (about 06:11-06:17 UTC) ran before your note, without ASILPOS_CLOUD_URL, as did my earlier test runs. Jobs were off, an unset address is empty in env-config.ts, and I never opened the update page (the one live fallback I found, surum-donusu.ts:67). I saw no sign of an outside request but had no network capture. Everything after used http://127.0.0.1:9.
NOT CHECKED: production build, demo build, type check, whole suites and e2e (heavy lock busy), real devices, a real screen reader (roles only), a real old till or old tab, Hata kaydı page and Uzaktan in my own browser, shop wording on screen.

## Till: money

**Review of kasa-uyari (truth of the warnings, and money): do not ship yet, 1 engel**

The central K-303 promise fails in the most ordinary case: Wi-Fi drops and comes back.
Paths are under /home/user/wt/kasa-uyari/. PM = src/pages/order/PaymentModal.tsx, SVC = server/okc/service.ts. All runs used the training device.

**1. ENGEL: after a Wi-Fi drop and return, the next tap sends a second basket**
- Run in a real browser on touch PC and phone, twice each:
  - Bill with 2 identical items, choose 1, card, send. The connection is cut before the reply; K-303 appears with "Yeniden dene aynı tutarı ikinci kez çekmez".
  - The device is paid and Wi-Fi returns. About 4 s later the red box vanishes silently, with no "Ödeme alındı".
  - The main button in the same place now reads "₺245,00 Kredi kartı al". One tap sends a new request id, giving receipts [tamamlandi 24500, gonderildi 24500].
- If the connection drops just after the basket became visible, K-303 never appears and the end is the same (one run, PC).
- When the whole bill was paid, the window stays on "Kalandan fazla: en çok ₺0,00 alınır" with no success message.
- Cause: PM:191 hides the box once the receipt is visible, PM:472 then issues a new id, and live.ts:69 refetches but does not replay the missed `okc.paid`.
- 0.135.1 had no request id at all, so this is not a regression. But the release note ("ilk denemenin sonucunu gösterir") is untrue, and the builder's shop test ("reconnect, tap Yeniden dene") fails.
- e2e/uyarilar.mjs misses it because it blocks events and the receipt list for the whole test.
- Proposal: when the running id shows up in the receipt list with a final status, call `yinelemeSonucu(receipt, order)` instead of only hiding the box. I tried this in my copy: "Ödeme alındı" and exactly one basket in all three runs. Add this case to e2e.

**2. YUKSEK: K-302 keeps asking for money that was already taken**
- Bill with other open items; the device closes 10,00 short. Taking 10,00 cash leaves K-302 showing "tutar 1000". A second 10,00 was accepted (paid 26000, then 27000).
- It also returns when a fully paid bill is reopened (paid 26000 = total 26000, K-302 1000 open again).
- Cause: server/okc/para-uyarisi.ts:76 only checks that the bill is open.
- Proposal: close it once payments taken after the warning cover the gap, and store that so reopening does not revive it.

**3. YUKSEK: K-301 advice cannot be followed, because the bill can still change while K-301 is open**
- Only payment, sending, comping and moving items are blocked. Discount, voiding an item and cancelling the bill all returned 200 (server/services/orders.ts:759, 1088, 1149, 2009).
- After a 50% discount, "aynı tutarı elle işlesin" gives 400 "En fazla ₺130,00 alınabilir" for the 260,00 the device took.
- After cancelling the bill, the box stays with the same advice.
- Proposal: refuse these with `okc_alindi`, as for payments.

**4. ORTA: wrong K-301 advice when the bill was already paid another way**
- Basket cancelled in the till, bill paid in cash, then the device reports paid. K-301 says to enter the amount on the bill; the server answers 409 `order_closed`.
- The customer has paid twice; the device receipt should be voided or refunded.
- Proposal: a different text when the bill is closed or cancelled.

**5. ORTA: "adisyona yazılamadı" although it was written**
- SVC:729-732: event sending runs inside the same `try` as the write. With an event listener that throws (I forced this), the bill was closed and paid 13000, yet the receipt became `hata` with K-301. On a part-paid bill a manager would enter it twice.
- The catch is old; the new red text makes it harmful.
- Proposal: end the `try` right after the transaction.

**6. ORTA: "Kaydedilmedi" (K-101) although the basket is on the device**
- With the database really full after the send, the audit write at SVC:474 fails: 500 with `yazilmadi: true`, while the receipt is `gonderildi`.
- Cause: server/lib/uyari-sinifi.ts:33 assumes one write per request.
- Proposal: write the audit row together with the receipt, or send `yazilmadi` only from single-transaction routes.

**7. ORTA: another payment type wipes K-303**
- With K-303 showing, choose Havale and tap: PM:568 removes K-303, and K-306 "aynı ödeme iki kez yazılmaz" appears.
- Server check: the repeated Havale request is refused while the basket waits. Once the card is paid it is accepted, so the bill closes with card 13000 + Havale 13000.
- Proposal: keep K-303 until its result is known, and block other payment types meanwhile.

**8. ORTA: K-201 does not say the action may have been saved**
- A lost reply to any write says only "Bu cihaz kasaya ulaşamıyor" (src/lib/uyari-sinifi.ts:55). Cash movements have no request id: the same entry sent twice was stored twice (200, 200).
- Proposal: for writes add "işlem yapılmış olabilir, önce kaydına bakın".

**9. KUCUK**
- Guests can see a staff warning: /musteri-ekrani and /cagri opened with an expired session show "Oturumunuz kapandı… (K-203)" and Kopyala (set to 6 s). The contract forbids both. A normal lock, or a session ending while the screen is open, does not show it. Fix at src/lib/auth.ts:118.
- Late "paid" on a cancelled basket while the database cannot write: no warning at all, and payment is accepted again. This path lacks the in-memory fallback.
- K-301 held in memory, then the basket is cancelled: "Anladım" always answers 409 while payment is allowed. From the code, only a restart clears it.
- Raw device error text still reaches the reply, the event and the receipt (names, addresses, tokens). The send-error code is unchanged by this branch.

**What held**
- Request id: after a cancelled basket, a deliberate new attempt works with one tap. From the code, same id with other items, other bill or an awaited section read is safe, the id is not sent to Pavo or Token, and I found no way for a second payment to be silently swallowed.
- Secrets (name, phone, e-mail, address, password, token, card, amount) planted in a database error: none in the 500 reply, events, receipt, list or audit. The error record masks all but name, IP and amount; cashier and waiter get 403, manager and owner can read it. The copy function takes only listed fields (read, not run with planted values).
- The K-302 box disappears when the bill closes (browser; I wrote that receipt row by hand).

**Not checked**
- Real Pavo or Token hardware and their timing, paper printing (K-401, K-402), Uzaktan, an old tab against the new server, two tills in the browser. No whole suites, type check or build.

**Network note:** my till server ran about 10 minutes, and my first two test files ran, before your message, without `ASILPOS_CLOUD_URL`. By reading the code, the only live fallback is the update list on the admin page (server/sync/surum-donusu.ts:67), which I never opened; background jobs were off. I did not capture traffic. Everything I started afterwards used http://127.0.0.1:9.

My programs are stopped and the copy is deleted. I changed nothing in the work folder.

## Panel: truth and secrets

**Review: panel warnings, truth and safety (a9bf5c950). No "engel", 1 "yuksek", 3 "orta", 4 "kucuk".**
Within the panel's own database the "Kaydedilmedi" rule held in every case I ran. It breaks when an action first writes to laffogato.net.

**1. YUKSEK: "Kaydedilmedi / hiçbir şey yazılmadı" although customers already see the change**
- **Cause:** `src/server/db/yazim-izi.ts` only sees the shared database client. These actions post to the site first and write the panel database second. If the second step fails, the trace is empty.
- **Evidence:** real actions on real Postgres, with a fake site that accepted the post:

| Case | Site now | Panel | Text shown |
|---|---|---|---|
| `saveRecipe`, price 200→245; the chosen category was deleted in another tab (**no outage needed**) | 245 | 200 | "Kaydedilmedi: seçtiğiniz kayıtlardan biri bu arada silinmiş…" (P-303) |
| `updateProductPrice` 200→251, forced deadlock error 40P01 | 251 | 200 | "…hiçbir şey yazılmadı. Yeniden deneyin." (P-304) |
| `updateProductPrice` 200→252, database refuses connections after the post | 252 | 200 | "Kaydedilmedi: … Önceki kayıtlarınız duruyor." (P-104) |
| `setBranchPrice` Marina 260/290, same failure | plan stored | not stored | same P-104 text |

- **Where:** `src/server/prices/write.ts:51`, `src/server/actions/products.ts:284`, `src/server/prices/branch-write.ts:173,238`.
- **Same order, from reading only:** `site-menu/listed.ts`, `rename.ts`, `item-writes.ts`, `create.ts`. For `create.ts`, the request id and the site's duplicate-name check prevent a second item.
- **Why before shipping:** main's old texts never claimed that nothing was written. The proposed release note ("Kaydedilmedi yalnız gerçekten hiçbir şey yazılmadıysa çıkıyor") is false in these cases.
- **Proposal:** export `isaretle()` from `yazim-izi.ts` and call it in `callSite` (`src/server/site-menu/sync.ts:378`) when the method is POST. I tried this in my copy: all four cases then say "bir bölümü / son işleminiz yapılmış olabilir". A site that refuses a post would also mark the trace, which is only over-cautious. Add the first row as a test.

**2. ORTA: a server time-out is blamed on "this screen"**
- **Cause:** if the answer is not a Next action answer (504 time-out, 502, 413), Next throws a plain `Error("An unexpected response was received from the server.")` without a number (`server-action-reducer.js`, the `!isRscResponse` branch). `istekHatasi` (`src/lib/uyari/siniflandir.ts`) turns that into P-901.
- **Shown:** "İşlem tamamlanamadı: bu ekranda bir sorun oldu…". The code's explanation says "Hata panelin sunucusunda değil, bu cihazdaki ekranda oluştu", which is the opposite of the truth.
- **How likely:** Ayarlar, Fiyatlar, Paraşüt and other pages have a 60-second limit, so this can happen. P-203 ("zamanında yanıt vermedi") needs a TimeoutError or AbortError, and I found no place where Next's action client throws one.
- **Risk:** the advice itself (reload and check) is safe; only the cause is wrong.
- **Proposal:** map that message, and text bodies such as `FUNCTION_INVOCATION_TIMEOUT`, to P-203 or P-202.
- **Evidence limit:** I ran `istekHatasi` with these errors. The Next part is from reading, not from a real 504.

**3. ORTA: screens that call several actions show only the last one's "Kaydedilmedi"** (from reading, not run)
- **`tedarikciler/[cari]/debt-dialog.tsx`, "Geri al":** it deletes the payment, then the debt. If the second call fails on a closed database, it says "Kaydedilmedi … Önceki kayıtlarınız duruyor", but the payment is gone. The undo of an edit has the same problem (`removeAllocations`, then `saveSupplierDebt`).
- **`faturalar/unassigned-box.tsx:37-45`:** a loop over groups. If the third group fails, the first two are saved and not mentioned.
- **Same pattern:** `receteler/change-editor.tsx` (send, then withdraw; sending again updates the same proposal, so no duplicate) and `supplier-client.tsx`, `setSupplierIgnoreRule`.
- **Already correct:** `stock-form.tsx`, `settings-client.tsx` and `site-menu-matching.tsx` name what was saved.
- **Proposal:** use the same "first part saved" sentence, at least in the debt dialog because it is money.

**4. ORTA: staff checklist still says "Kaydedilemedi: bağlantı kurulamadı"**
- **Where:** `src/app/panel/kontrol/[id]/run-form.tsx:125` shows this for every thrown error, including a lost answer after a save and a server error.
- **Documents are wrong:** `docs/KONTROL-LISTELERI.md` was changed in this branch to say the new texts appear there. The comment in `action-error.ts:18` says the same.
- **Proposal:** use `toastUnreachable(e, { id: "kontrol-kayit" })`, or undo the document change.

**5. KUCUK**
- **P-302** ("…silinemez") ignores the write trace (`cumle.ts`, `islemGovdesi`). If the action had already written something, nothing says so.
- **P-301** always names "aynı ad, numara ya da gün", but photo keys are unique too (`supplier_entries_photo_uq`, `cash_outs_photo_uq`), so the reason can be wrong.
- **Toasts with P-901** are never sent to the error log, so searching the code finds nothing for them. Only the full error screen reports.
- **Older gap, not from this change:** two people gave two products the same name at once. One got "Aynı isim ve boyda başka bir ürün var", but its new price (210) was already on the site while the panel kept 200.

**Before merging:** main has moved to 0.188.1 (#670) and the branch is still at 0.188.0. A trial merge has no conflict, but both sides touch the site-price code from finding 1, so repeat that test after merging.

**Tried and fine**
- **Lost answer after COMMIT:** "kayıt yapılmış olabilir" (P-107), and the row was indeed saved.
- **Refresh error after a commit:** no false "Kaydedilmedi".
- **Offline, lost network, cut answer, old tab after a release:** the sentences are correct. The two "add item" dialogs that say "try again" are safe, because the server returns the existing item.
- **Secrets:** I put a name, amount, IBAN, key, token, password, phone number and address into a database error. None reached the answer or the download text. The copied text has no free-text field (read, not run).
- **Error log:** IBAN, key, token, password and phone were masked; a plain name, amount and host name stayed. That masking is older and unchanged.
- **Who sees what (read):** `/menu` guests see no code, cause or Copy. The error log and its search are not rendered for limited managers, and staff cannot open the page.
- **Till answers (read):** no file under the till's routes or `src/server/asilpos` changed, and the new sentences are not used there.

**Not checked:** a real browser, real Vercel 504s, Safari, English wording in depth, voice assistant output, whole suites, type check and build.

**Clean-up:** my copy, logs and `lm_uyari_dogruluk_*` databases are deleted. The work folder is unchanged.

## Panel: people, screens and rules (all open, 3 yuksek)

Review of uyarilar-ne-oldugunu-soylesin (a9bf5c950), people/interface/rules angle, stopped early on your request. No "engel" found. 3 yuksek, 5 orta, 4 kucuk.
Pictures: ekran-uyari-panel-insan/. Browser results come from `next dev` with fallback fonts.

**YUKSEK**
1. **A coded card covers the save bar on phones and stays.** On /panel/sayim (phone), a forced P-900 on Kaydet puts the card (y 614-768) over the Kaydet button (y 702-746). elementFromPoint hits the card, and it is still there 12 s later. Cause: the bar at src/app/panel/sayim/stock-form.tsx:~2439 has no `data-bottom-bar`, so toast-layout.ts puts the card at the bottom. Fix: add the attribute, and check bulk-selection-bar.tsx:62 and bolumler-arasi.tsx:1171, which also lack it (not tried). Pictures 3-sayim-dolu, 3-sayim-uyari.
2. **"Kaydedilmedi … (P-201)" stays after the record was saved.** Offline add gives P-201; online again, the same add succeeds (1 row in the database). The red card is still there 9 s later and after moving to /panel/kasa, which invites a second entry. The contract says a no-connection state warning ends with the state. Fix: close P-201 on the `online` event, and close older coded cards on a later success or page change. Pictures 1-basaridan-sonra-9sn, 2-gezinince.
3. **The checklist says "not saved" when it was saved.** Server wrote the tick, reply was dropped: the screen says "Kaydedilemedi: bağlantı kurulamadı; internetinizi kontrol edip yeniden deneyin.", rows 0 → 1. No code. Source: src/app/panel/kontrol/[id]/run-form.tsx:125. The text is old, but it breaks the contract's main accuracy rule and the builder's report does not name it. stock-form.tsx:1863 ("bağlantı yok gibi") has the same wording; the builder left that one for P4. Fix: use actionErrorText in both. Picture 6-kontrol-yanit-kayip.

**ORTA**
4. **Copied text names the wrong screen.** P-201 raised on /panel/hatirlaticilarim and copied after moving says "Ekran: /panel/kasa". src/lib/uyari/baglam.ts reads path, role and branch at the tap; only the time is fixed at creation. Fix: capture all of them when the card is made.
5. **Cards survive logout.** Two coded cards were still on /giris after signing out, partly over the TR/EN switch, so the next person on a shared device sees them. Fix: dismiss on logout. Picture 5-cikis-sonrasi.
6. **Phone dialogs: the card covers the title and Kapat ✕** until closed (card y 8-122, dialog starts at 68). Vazgeç and Kaydet stay free. The comment in toast-layout.ts promises the opposite. With the copy box open it also covers the first two fields. Picture 8-tel-pencere.
7. **The source scan misses easy cases.** Each of these, added to a copy, passed uyari-kalan and uyari-kodlari: codeless `toast.warning(...)`, `toast(...)`, `toast.error(error)` from a variable, `toast.error(r.error ?? "sabit")`, an alias of toast.error, `catch { return null }`, `.catch(() => [])`, `{error:"internal_error"}`, and an unlisted code in mid-sentence ("Olmadı (P-555)"). Fix: cover at least toast.warning, the `??` fallback and mid-sentence codes.
8. **"Never reused" protects only the Turkish title.** Changing P-109's meaning and action to "printer out of paper", or only its English title, passed once the document was regenerated. Fix: record the English title too, and ideally the meaning.

**KUCUK**
9. "Bağlantı koptu; kayıt yapılmış olabilir" (action-error.ts:140) has no code or Kopyala and leaves after 30 s, although its outcome is uncertain. The contract lists this text as deliberately unchanged, so this is a question for its owner.
10. From reading: staff and admins get the same last sentence, though the contract separates them; error toasts have no `role="alert"` (the region is aria-live polite). Neither is in the builder's report.
11. The exemption list `muaf` is empty, so plain form messages (e.g. in cash-form.tsx, 14 entries) count as "remaining". The list is stricter than reality, not dishonest, but its totals overstate the work.
12. Search rejects "P–900" with a long dash and "483 920" with a space. Export with the database closed returns an empty 500 without P-401: it fails at the session check, which this change did not touch.

**Worked:** rule breaks caught: changed TR title, removed code or record line, stale document, banned word, unlisted code at the start of a string, new fixed-text toast.error, empty catch, codeless server_error, unlisted exemption, padded count. Copy with both ways blocked shows a selected, focused box on phone, tablet and desktop, also over a dialog, without losing the form. Mouse selection, Alt+T/Tab/Enter, Kopyala 44 px high, five cards at once (closed in 5 taps), and search by number and code (TR phone, EN dark tablet) all work. A manager is redirected away from Ayarlar. 72 tests in 9 related files passed.
**Server load:** from reading only, no new read per page or poll; the search reads up to 2000 rows, only with `?kod=`.
**Not checked:** real iPhone/Safari, a real non-https address, a screen reader, branch-limited admin rights in the browser, whether that admin can follow the help text, full TR/EN wording comparison, QR menu in the same tab, whole suites, type check, production build.
**Cleanup:** my server is stopped, databases and copy deleted, yayin3 is clean; only the pictures remain.

## Panel builder: first review fixed; the second review (3 yuksek, 5 orta, 4 kucuk) is still open

All five review findings and the CodeQL item are fixed in (work folder) uyari2, uncommitted. Two tests are still missing (see Open).

**Fixed**
1. **False "Kaydedilmedi" after a site write:** every POST to laffogato.net now marks the write trace. I put this in `signedSiteFetch` (`src/server/site-link.ts`), one level below `callSite`, so opening hours and karaoke are covered too. All four review cases failed first on the merged code and now pass. They are permanent in the new `tests/uyari-site-yazimi-db.test.ts`, which also checks that a site never contacted still gives "Kaydedilmedi".
2. **504/502/413 blamed on "this screen":** I proved this in Chromium against a small production Next app behind a faulty proxy. Readable plain-text time-outs become P-203, all other foreign answers P-202. A 504 sent as HTML or as `text/plain; charset=utf-8` can only be P-202, because Next hides the status. The new `tests/uyari-yabanci-yanit.test.ts` runs Next's own code against a local server; it failed before.
3. **What was already saved is now named:** the toast title says it, e.g. "Ödeme silindi, borç silinirken sorun çıktı", with cause and code below. This covers both debt undos, the unassigned-box loop, change-editor and the supplier rule. `parasut-client.tsx` also claimed the supplier rule was saved when it had failed; fixed.
4. **Staff checklist:** uses `tryAction` with id `kontrol-kayit`, which calls `toastUnreachable` and also detects offline.
5. **Small ones:** P-302 respects the write trace. The P-301 sentence now includes "fotoğraf"; its fixed title does not. P-901 toasts reach the error log with their number: the same error once, at most 5 reports per page view.
6. **CodeQL** (`tests/uyari-ekran.test.ts`): uses the looping `htmlText` helper, and the dynamic regex is gone. I found neither pattern in the branch's other changed files.

**Tests:** the touched unit files pass (last run 269 pass, 0 fail). The new database test, `sube-fiyat-db` and `site-urun-ekle-db` pass. ESLint is clean. Type check shows only the missing generated Next types (`PageProps` etc.). `docs/UYARILAR.md`, the knowledge data and the word list are regenerated; help texts are unchanged.

**Open**
- The step helper is tested, but no test clicks the real screens: `debt-dialog.tsx:264`, `unassigned-box.tsx:40`, `change-editor.tsx`, `supplier-client.tsx` (`IgnoreRuleRow`).
- Not tested: a real Vercel 504, Safari.
- Older gap, unchanged: if two people give two products the same name at once, one save is refused although its new price is already on the site.

**Release note:** "'Kaydedilmedi' yalnız gerçekten hiçbir şey yazılmadıysa çıkıyor" now also holds for site prices. Suggested extra line: "Birkaç adımlı bir iş yarıda kalırsa uyarı, o ana kadar neyin yapıldığını da söylüyor."

## Till builder: failing GitHub checks (open)

GitHub checks of the till branch at interim commit 9547be9d (all must be green before the branch may merge; the shared type error may be gone in later commits):

- **`GET /api/cash/open-orders` answers 500 (K-900)** on every device, so the day-end window (`/kasa?gunsonu=1`: harcama-ekle, hepsini-kapat, pencere) is broken. Live main has no such error: it comes from this branch.
- `GET /api/okc/para-uyarilari` answers 403 in shop mode for till, manager and second till ("perakende · beklet"): the screen asks without the permission, or the permission is too narrow.
- Type error in `src/components/ParaUyarisi.tsx:42` (`tutar: null` against `ParaUyarisiDTO`).

## Till builder: money findings and the failing checks above fixed (needs a separate second look before merging)

All money findings, both CI faults (403 and picture test) and the three GitHub faults are fixed in (work folder) kasa-yayin. İ7–İ17 and most of P8 stay open. The folder compiles; nothing is committed. Take the whole working tree, including the untracked server/lib/tek-islem.ts, server/okc/cihaz-metni.ts and tests/uyari-para-akis.test.ts.

**Fixed**
- **P1, İ5, İ6 (second basket):** unresolved sends (K-303) and payments (K-306) are kept per bill outside the payment window, in memory only. The id changes only once the result has been handled. A result missed offline is picked up from the receipt list. New e2e sequence, whole and part bill on till PC and phone: one basket each, "Ödeme alındı" / "Adisyon kapandı" shown.
- **P7:** another payment type during K-303 first asks "Cihaz bu parayı almış olabilir".
- **P2:** K-302 closes itself for good once the gap is paid.
- **P3, P4, İ1–İ3 (K-301):** while open, payment, sending, discount, comp, void, cancel, merge and item transfer give 409 `okc_alindi`. "Anladım" asks once; then the amount can only be entered with "Başka yoldan aldım: ₺…". Closed bills and staff get their own sentences. I added 409 `okc_elle`: the bill cannot shrink before that amount is entered. Moving tables stays free.
- **İ4:** K-301 comes first; "n para uyarısı daha" opens the list.
- **P5, P6, P9:** done. "Kaydedilmedi" is sent only by routes whose whole write is one transaction (`tekIslem`); bulk close, device sends and platform routes never send it.
- **GitHub 1 (open-orders 500):** the interim commit caught a half-written file (`elleToplami` used without its import). It now answers 200; test added.
- **GitHub 2 (403):** the strip does not ask when the fiscal module is off, unless a warning is still open.
- **GitHub 3 (type error):** gone. The picture test now waits for the start-up screen.

**Test results**
- Type check passes. Last runs of the touched tests: node 157 passed, sqljs 86 passed and 3 skipped.
- An earlier run of 78 server test files had 9 failures; all 9 pass now, but I did not repeat the full set.
- All 11 warning e2e steps passed at least once, on a dev server. `uyari-para-akis` had 15 failures before the fix; I did not run the new Wi-Fi e2e against the old code.
- **Not run:** build, e2e `perakende` and `akis`, demo, whole suites. The 403 fix is proven only by a unit test of its rule, so check `perakende` on GitHub.

**Open**
- `src/lib/kasa-asistan.ts:441`: the assistant sends to the device without a request id, so a lost reply there is not protected like P1. Do this first.
- P8, `src/lib/uyari-sinifi.ts:38`: K-201 after a write does not yet say the work may have been done.
- İ7 `src/lib/toastStore.ts`; İ8, İ9 `src/pages/HelpPage.tsx`, `src/components/SonUyarilar.tsx`; İ10, İ17 `tests/uyari-tarama.ts`, `tests/uyari-kalan.ts`; İ11 `src/lib/son-uyarilar.ts`; İ12–İ16 `shared/uyari-kodlari.ts`, `shared/dil/tr.ts`, `shared/dil/en.ts`.
- K-303 and K-306 have no "Anladım"; they end when "Yeniden dene" gets the result. docs/04-YAZARKASA.md and DESIGN.md are not updated.

**Try in the store:** with the real device, cut Wi-Fi after sending, pay, reconnect, tap once.

CHANGELOG 0.136.0 lines on K-301 and dropped connections are corrected; docs/UYARILAR.md is regenerated.

## Last GitHub checks of both warning branches (open)

GitHub checks on the last interim commits (28 Dec 2026, 07:12 UTC):
- "e2e (bilgisayar ve akışlar)" fails too on 980a4a07: eight browser-demo steps, all from one cause. The demo's first tab answers `page.evaluate: Error: Demo başka bir sekmede açık ama yanıt vermiyor` (at "Demo PIN sormadan self servis satış ekranında açılır", then the following demo steps time out). Find out first whether the new warning code breaks the demo's start (`demo/`); the other checks of the job passed.

- Panel branch, commit 9a75410f, "Tip · Lint · Test · Derleme": one failing test, "kodsuz uyarı listesi güncel: artmaz; azalınca liste de küçülür". The stored list of messages without a code does not match the code any more; if the number fell, regenerate the list, if it rose, give the new message a code.
- Till branch, commit 980a4a07, "e2e (mağaza)": only "perakende · ekran dili · giriş" and "· kabuk" fail (locator.waitFor, 8 s). The 403 and the 500 of the earlier commit are gone. Cause not read yet.

## Panel: count opening form (open, small)

- `src/components/magaza/sayim-ac-formu.tsx`, `dustu` inside `gonder`: a section count is opened with one section ticked and a new name still in the name box. The section is added, the answer to opening the count is lost, and the line says "yapılmış olabilir (P-202)". Trying again offline turns it into "Kaydedilmedi (P-201)", although the count may already be open.
- Cause: the new section moves to the front of the recently used ones, so the retry sends the same sections in another order. The line is tied to `JSON.stringify(girdi)`, which depends on that order, and the retry counts as another job.
- Harm: only the sentence. The server refuses a second open count.
- Proposal: sort the section (and category) ids in the text used for `is`; keep the order sent to the server, `sonBolumuYaz` needs it. Add a test with one ticked section plus a new name.
- Not fixed here on purpose: the form belongs to the session that adds choosing sections from a list.
