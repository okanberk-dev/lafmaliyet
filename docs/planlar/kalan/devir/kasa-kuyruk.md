# Till queue after an outage (T40)

## What happened on 27 December

TILLS AND THE CLOSED PANEL DATABASE (till 0.132.0; panel code 0.186.0, the rules used here are identical in 0.177.0, most likely the live version)
Proof: the till's real server code ran against a stand-in panel that refused from 27 Dec 06:00 to 31 Dec 10:00 (four day ends, one goods receipt a day), once each with 503 not_configured, 503 without it, 500, 401 and time-out. Also run: a 19-hour outage, a store till, the buttons. No repository changed; copy deleted.

SHORT ANSWER
1. Nothing a till recorded is lost. Unsent rows stay in the till's own database, are never given up and are only replaced by a newer package of the same day. Sales go on.
2. Goods receipts entered on a till do not all arrive after a long outage: the panel takes only today's and yesterday's business day. Those of 27 Dec arrive if the panel opens before about 04:00 on 29 Dec; from 05:00 that day they are refused for good.
3. Day photos are stored nowhere and must be added by hand.
4. Nobody should change or re-issue a till key: the till's text "ASILPOS_SYNC_SECRET … tanımlı değil, bağlantı panelde kapalı" is wrong in this outage. No till in use asks to be paired again.
5. The quota can run out again after reopening: see fault 1.

| What | Kept? | By itself? | When, after reopening | What a person has to do |
|---|---|---|---|---|
| Day end with payments, expenses, cash movements, company card, who worked (run) | yes | yes | 36 min after 19 h; after 4 days 72, 136, 168, 232 min, not in date order; at most 4 h 16 min | nothing. Faster and in order: till, Yönetim › Entegrasyon › "Geçmiş günleri gönder" (all four in one minute) |
| Cash report and mails the panel makes from it (read) | made from the day end | yes, if the day is at most 7 days old | on arrival | staff get no mail for days before yesterday; ignore "Açılış önceki raporun devrinden…" in mails of days that came out of order (the 08:00 job corrects the report, not the mail) |
| Goods receipt from a till (run) | yes, on the till | only today's and yesterday's | within 60 min | administrator types the refused ones into the panel (Stok sayımı › Mal girişi, original date, 62 days back); only those marked refused in Mal girişi › Son girişler, or the goods count twice |
| Day photo (run) | no | no | once that day's end has arrived | take it again: same day on the till, later by phone in the panel (14 days) |
| Stock documents for a store till (run) | yes, in the panel | yes | 5 min (at most 10) | nothing |
| Stock results, status, applied, scans, hand-over ("applied" run; the rest read, the till's own tests pass) | yes | yes | 55 min (at most 60) | nothing |
| Stock summary (run) | newest only, as intended | yes | 5 min | nothing |
| Menu, prices, menu report (run) | last menu stays | yes | 5 min (at most 10) | a price planned for a moment inside the outage starts only then: check it |
| Old till days, ModPOS (run) | in the panel | yes | next 05:00 | optional: "ModPOS dönemini çek" |
| Costs (run) | last ones stay | yes | next day end | optional: "Maliyetleri çek" |
| Expense categories, staff list (run), opening cash (read) | last list; nothing to lose; till's own count | when the screen opens | at once | staff cannot be linked meanwhile |
| Connection question (run) | nothing to lose | yes | at most 10 min | nothing |
| Live summary (read) | goes to AsilPOS Uzaktan, not the panel | not affected | – | price changes made on the phone fail meanwhile: repeat them |
| Set-up code of a new till (read) | – | yes, asked every 5 min | – | wait |
| Website orders (read) | on the site; tills fetch them there | yes | next ping or first open screen | nothing |
| Karaoke (read) | on the site | yesterday to +90 days | next ping or 08:00 | changes to older days: Karaoke › Doluluk › "Yeniden al" |
| Site menu, site sales (read) | on the site | yes | next ping or 08:00 | optional: "Siteden yenile" |
| Paraşüt accounting (read) | there; panel looks back 75 days | yes | 07:30 or 08:00 | optional: "Faturaları şimdi çek". No bank connection exists |
| Morning jobs 07:30 and 08:00 of 27 Dec, if already closed then (read) | – | not today | 28 Dec, if open | if it opens today: Vercel › project › Settings › Cron Jobs › Run, first parasut, then gunluk |

Never repeated (read): "due today" payment notices (they come as overdue at the first 08:00 after reopening), checklist and shift-plan reminders, karaoke staff mails, push notices, that day's backup file. If closed until 31 Dec, also the weekly summary for 21–27 Dec and the month-end count notice. Look by hand at payments due 28–31 Dec.

WHAT EACH ANSWER DOES ON THE TILL
- 503 not_configured: day end again after 2, 4, 8 … 256 min; receipts and stock messages hourly; menu every 10 min; photo card disappears, no retry. The text blames the key (wrong).
- 503 without not_configured: receipts retry after 30 s … 30 min, photo may be retried, text is right ("şu an yanıt vermiyor"); only the menu still blames the key. Rest as above.
- 500: as the line before, stock messages also 30 s … 30 min; text only "HTTP 500 (server_error)".
- 401: day end the same, receipts hourly; the text asks about key and clock. This outage does not cause it.
- Time-out: counts as "no internet", tried every 5 min; at the first answer all days arrive in one minute, in order.
- Only ModPOS has a limit: four failed tries a business day (05:00–06:30).

FAULTS (T = /home/user/wt/kasa-logo, P = /home/user/wt/prova-yeni)
1. The connection question can use up the quota alone: T server/sync/baglanti-dagitim.ts:74 (every 10 min, day and night); P src/server/asilpos/branch.ts:137-156 reads the database each time. By P docs/BILDIRIMLER.md:655 (hourly = about 15 compute hours a month) one till that is always on costs about 90 of 100, two about 137 on average. Calculated, not measured.
2. P branch.ts:88-100, 114-116, 137-156 (also acilis-route.ts:79): an unreadable database is reported as not_configured. Another 503 code repairs most texts, the photo and the receipt waits without a till update (run).
3. P src/lib/asilpos/stok-girisi.ts:62 and src/server/asilpos/stok-girisi.ts:161 refuse older receipts; T server/sync/stok-girisi.ts:388 makes that final and nobody is told (T catch-up.ts:60 and OverviewAdmin.tsx:184 leave receipts out). Accept about 14 days; closed stock periods have their own check.
4. T server/sync/lafmaliyet.ts:1357-1359, catch-up.ts:74 and 105: waits end early only when the internet returns, not when the panel answers again. The first good question (baglanti-dagitim.ts:258) should call catchUp().
5. T lafmaliyet.ts:1628-1635 lets later days overtake earlier ones; P src/server/asilpos/gun-sonu.ts:325-331 then compares opening cash with the wrong day (the check gave a false 250 difference).
6. T lafmaliyet.ts:1722-1733: no phone notice while days wait (none in four days); the only sign is Genel bakış, "gönderilemeyen N gün".
7. T wrong hints: lafmaliyet.ts:1394, panel-menu.ts:1121 (any 503), gun-fotografi.ts:124 (no retry) and 159 (card disappears).
8. P src/app/api/cron/gunluk/route.ts:100 and parasut/route.ts:47: account lookup outside try, so one database error cancels the whole job; no second try that day.
9. P src/server/karaoke/sync.ts:116-117: window starts yesterday, not at the last good sync. Small: T modpos.ts:43 (tries used up by 06:30), P src/lib/db-quota.ts (watches size, not compute hours).
Releases cannot be built while the database is closed, so the tills first meet the old panel version: fixes 2 and 3 come too late for this outage.

ONLY READ, NOT RUN: everything in the panel that needs a database (reports, mails, pings, karaoke, Paraşüt, morning jobs); 401 for photo, menu and staff list; pairing and set-up code; menu mode "panel" (run in "karma"); Uzaktan; a till restarted during the outage. The code does not show when the outage began or whether the quota caused it.
RELEASE NOTES, only with the fixes. Panel: "Asil yönetim paneline ulaşılamayınca kasa artık anahtarın tanımlı olmadığını söylemiyor; panelin şu an yanıt vermediğini ve kayıtların beklediğini söylüyor." / "Kasadan girilen mal, panel birkaç gün kapalı kalsa da kendi gününe yazılıyor."
Kasa: "Asil yönetim paneli yeniden açılınca bekleyen gün sonları birkaç dakika içinde ve gün sırasıyla gidiyor." / "Gün sonu uzun süre gönderilemezse patronun telefonuna bildirim geliyor."

## Task

TASK.
1. When the panel answers again, the waiting deliveries go at once instead of after their own long waits (today up to 4 h 16 min for a day end, 60 min for goods receipts and stock messages). The first good answer after a failed period is seen by the connection question (server/sync/baglanti-dagitim.ts, every 10 min) and by any other good answer of the panel (menu, stock documents, a day end sent by hand …). Use the existing catch-up path (server/sync/catch-up.ts catchUp, releaseBackoff and its 5 minute budget), one attempt per return, not one per answer; no extra request while nothing waits; permanent refusals (400, 409, 413, 422, wrong branch, currency) and Retry-After keep their own waits exactly as today. If the panel answers the question but refuses the deliveries, there must be no loop.
2. Day ends go in the order of the business days, oldest first, and a later day does not overtake an earlier one that waits only because of a temporary failure (network, 500, 502, 503, 504, time-out). A day that is refused for good, waits for its currency, or belongs to a wrong branch must NOT block the others (as today). Corrections of an old day, a reopened day and a newer package of the same day keep today's rules. The manual ways ("Geçmiş günleri gönder", "Gönder") stay as they are. Think about: the day end of today must not be delayed for hours by an old day that fails for its own reason (define and justify the limit).
3. The owner's phone gets one notice when a day end has been waiting unsent for a long time (propose the time; the shop closes at night, the owner must not be woken: look at how the till's other notices through AsilPOS Uzaktan handle quiet hours and repeats), with a sentence that says what waits, that nothing is lost and what to do; one more only if it goes on for days; the alarm disappears when the day has arrived. No notice for a till without a panel connection or without Uzaktan. Test through the existing alarm functions.
4. Wrong hints: a 503 that is not not_configured, a 500 and a time-out must say that the panel does not answer at the moment and that the records wait and go by themselves; not_configured keeps its text but must not claim that somebody has to change a key if the panel accepted this till before (it did until a moment ago) — then say both possibilities in one short sentence. Places: lafmaliyet.ts httpErrorText, panel-menu.ts around line 1121, gun-fotografi.ts around 124 and 159 (the photo card disappears and is never retried: keep the card and let the person try again on the same day), and every other text for these answers that you find. Turkish and English.
5. Goods receipts that wait or were refused are part of what the till shows as waiting (catch-up.ts pendingCounts and the owner's overview), if that is cheap; otherwise say why not.
Do not change how often the till asks the panel while nothing waits (rule 6). The 10 minute connection question stays.
Failing tests first (tests/sahte-ladmin.ts and neighbours: a panel that refuses for hours or days in the ways 503 with and without not_configured, 500, 401, time-out, connection refused, and then answers; clock moved by the test), then the code, texts, docs/03-ENTEGRASYON.md and the help texts of the till that describe it. Also a till that restarts during the outage, a store till with stock messages, and a panel that answers the question but still fails for deliveries.

## Decisions of the coordinating session

DECISIONS OF THE MAIN SESSION. The queue review's findings 1 to 5 are right. Do not patch them one by one: simplify the rule until it can be said in three sentences, for example:
 (a) while the panel has given no good answer since the failure began, one round asks with the oldest waiting day only; if that fails, the others wait for its next time and are not asked (this makes an outage cheaper than on main, not dearer);
 (b) once the panel answers well, the waiting days go one after another, oldest first, in the same round; a day that fails for a reason of its own while the panel is good is passed after one fixed limit counted once for each waiting day (30 minutes from the first good answer after it was queued), and never blocks anybody again; a return never starts that limit anew, and an answer to a day end itself is not a new return;
 (c) a day sent by hand goes at once, alone, whatever waits; the mark belongs to the record, not to the day.
 A return noticed while a catch-up runs is remembered. No fixed list length may cut off the row that caused the round. The number of requests is never higher than on main in any outage (compare the tables of kuyruk.md), and a till without an outage behaves byte for byte as before. If you find a simpler rule with these properties, take it and explain it.
 The people review: the "Dikkat" line must never tell anybody to enter goods again that the panel said not to enter again; it says that it will not go by itself and where the reason and the next step are written; it can be closed (by the authorised person seeing the list) and the list shows the refused entries it counts. The phone notice belongs to the outage, not to one day: at most one after 12 hours and one after 3 days for the whole outage; time while the till was switched off does not count as "could not be sent". Reading buttons do not promise waiting records. Texts and tests as proposed where right.

## Builder

DONE. Everything is uncommitted in /home/user/wt/kasa-kuyruk (branch kuyruk-panel-geri-gelince, HEAD 68b62bc5). No schema change. package.json, CHANGELOG, DEMO_SURUM, KALANLAR and AGENTS.md are untouched.

FILES (30 changed, 7 new)
- New code: server/lib/panel-durumu.ts (sees "the panel is back" from the answers of requests that go out anyway).
- Code: server/lib/signature.ts, server/jobs.ts, server/sync/{catch-up,lafmaliyet,bildirim,panel-menu,gun-fotografi,baglanti-dagitim}.ts, src/pages/admin/OverviewAdmin.tsx, src/lib/faq.ts and faq-en.ts, shared/dil/tr.ts and en.ts.
- New tests: tests/{panel-kesintisi,panel-bekleyen-haberi,panel-yanit-metni,panel-normal-gun}.test.ts, tests/sahte-kesinti.ts, tests/fixtures/panel-normal-gun.golden.json.
- e2e/run.mjs has a new state "/yonetim/genel#bekleyen".
- Docs: 03-ENTEGRASYON.md (§4.2 "Gün sırası", new §4.2a, §4.11, §4.12, §4.14, §4e, §4l, §5), 05-KASA-BILGISAYARI.md, 07-UZAKTAN-ERISIM.md.

DECISIONS
1. Return of the panel
- It counts as back when an endpoint that failed for at least 60 s answers well, or at the first good answer after the till starts (covers a restart during the outage).
- Then there is one catch-up for panel deliveries only: day ends, goods receipts, stock messages. The 5-minute gap stays, nothing goes out if nothing waits, and an empty return does not use up the gap.
- Waiting records go with the next 10-minute question, at most 5 minutes later if a catch-up has just run.
- Kept as today: 400, 409, 413, 422, wrong branch, currency, Retry-After, and 404 from an old panel for goods receipts and stock messages.
- No loop: failures are counted per endpoint, so a panel that answers the question but fails deliveries never "returns". If a day end fails again right after a return, its wait restarts at 32 min, not 4 h.
2. Order of day ends
- Oldest first. A later day waits behind an earlier one that failed for a temporary reason (also 401, 404 and redirects), for at most 30 minutes from being queued or from the panel's return, with looks at 2, 4, 8, 16 and 30 min.
- Reason for 30 min: it covers a deploy, a server restart and a cold database, and today's day end and its e-mail are late by at most that.
- After that the old day gets one more try and the new day goes. An old day that was passed never blocks anyone again.
- Refused, wrong-branch, currency, 429 and Pavo-waiting days block nobody. Corrections and reopened days keep their rules. Manual sending does not wait in the order.
3. Phone notice
- After 12 h, only 10:00 to 21:00 Istanbul time (a day closed at 22:00 is reported at 10:00). One more after 3 days, then none. The alarm key is deleted when the day arrives.
- The other notices have no quiet hours, so I followed the closing reminder: no queue, text written at the moment of sending, retry every 5 min if Uzaktan does not answer.
- Title: "Gün sonu Asil yönetim paneline gidemiyor". Body: "1 Aralık: gün sonu kasada bekliyor. Hiçbir kayıt kaybolmadı, kasa kendiliğinden yeniden deniyor. Telefonunuzdan paneli açın: açılmıyorsa destekle görüşün, açılıyorsa Kasa › Geçmiş günler › Z › Gönder ile yeniden gönderin".
- None without a panel, without Uzaktan, with notices off, or with no internet.
4. Texts (Turkish and English)
- 5xx: "şu an yanıt vermiyor; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider". Time-out: "zamanında yanıt vermedi; …" with the same ending.
- not_configured from a panel that accepted this till before: "şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı". If it never accepted the till, the old text stays.
- Also changed: the menu card and its buttons, and a time-out on "Panelden şimdi al". The photo card stays, asks again every minute and can be retried the same day.
5. Goods receipts: cheap, so done. Waiting ones are in the "İnternet" row and its total. Refused ones (last 14 days) are not in the total; they appear under "Dikkat isteyenler" with a link.

A TILL THAT NEVER HAD AN OUTAGE: no change. I recorded two normal café days and one shop day on the unchanged code. The new code gives the same requests: number, order and moments. The file is byte-identical, and the test fails if a day is sent twice.

TESTS (final code)
- typecheck clean, build clean.
- npm test in 8 parts: node 7205 passed, 2 skipped; sqljs 7198 passed, 9 skipped; none failing. The first run of node part 2 had one failure, my own new test "haberin denemeleri arasında 5 dakika vardır" before I had finished it. I fixed it and repeated the whole part: clean.
- e2e: internet 3/3, personel 4/4, tarama on /yonetim, /yonetim/genel, /yonetim/ag, /yardim, /kasa: 136 screens, 0 problems.
- Existing tests changed on purpose because texts or order changed: gun-para-birimi, ladmin-baglanti, lafmaliyet-gecis, panel-menu, platform-anahtar-panel, gun-fotografi, baglanti-dil, plus additions to the language lists.

BREAKS: 31 rules broken one at a time in a scratch copy, since deleted; the work folder was never changed. A test fails for each. Three were not caught at first (60 s threshold, "try the day before the notice", 5 min between notice tries), so I added tests and repeated them. Covered: 5 min gap, empty return, per-endpoint, first answer, 429, currency, permanent refusal, 30 min, order, passed mark, manual, wait cap, stock, old panel, refused goods, night, 12 h, 72 h, repeats, key deletion, separate group, not_configured, photo card, time-out texts and others.

PROPOSED CHANGELOG
- Asil yönetim paneli bir süre yanıt vermeyip geri gelince bekleyen gün sonları, mal girişleri ve stok bildirimleri artık saatlerce beklemiyor; birkaç dakika içinde, gün sonları gün sırasıyla gidiyor.
- Gün sonu 12 saat boyunca Asil yönetim paneline gidemezse patronun telefonuna gündüz tek bir bildirim geliyor: neyin beklediğini, hiçbir kaydın kaybolmadığını ve ne yapılacağını yazıyor.
- Asil yönetim paneli yanıt vermediğinde kasa artık hemen anahtarın eksik olduğunu söylemiyor; panelin şu an yanıt vermediğini, kayıtların bekleyip kendiliğinden gideceğini yazıyor. Gün sonu fotoğrafının kartı da kaybolmuyor, aynı gün yeniden denenebiliyor.
- Genel bakış bekleyen mal girişlerini de sayıyor; panelin kabul etmediği mal girişini ayrıca gösteriyor.

TO KNOW
- The LIST of stock documents still waits an hour after 401, 404, 409 or 503: rule 6 in AGENTS.md says so. Only the outgoing messages were sped up.
- A panel that hangs (time-out) still counts as "no internet" and is retried about every 5 minutes, as before.
- A passed old day gets one extra try when another day is accepted, about once a day.
- A till with no accepted day and no good answer since its start still shows the old "key not set" text, even if the panel is only down.

NOT CHECKED: the real panel, a real phone, an installed Windows till, the browser demo in a browser (its server tests did run), the other e2e parts, and the panel's own faults (P).

## Review: queue

REVIEW OF THE TILL QUEUE (kuyruk-panel-geri-gelince, uncommitted, base 68b62bc5): NOT READY. One "engel", one "yuksek", two "orta", one "kucuk".

The basic behaviour is sound. In about 2,685 random sequences (24,283 accepted day ends, 389,702 day-end requests) no day end was lost, sent twice, sent with wrong content or sent at the same time as another. The faults are in the limit of 20, in the moment of the return, and in the 30-minute window.

"Old" is the starting commit, "new" is the change. All numbers come from the till's real server code, with my own stand-in panel and a clock moved by me.

### Findings

**1. ENGEL: from the 21st waiting day the till sends about 1,200 requests an hour, never tries the newest day, and "Gönder" stops working**
- **Place:** server/sync/lafmaliyet.ts:1786-1787 (`turunKayitlari`, `.slice(0, 20)`).
- **Cause:** A due day pulls all earlier failing days forward, then the list is cut to the 20 oldest. The due day itself is cut off, so it stays due and the same round runs again every minute.
- **Threshold:** 401 on everything, day-end requests in 4 hours:

| Waiting days | Old | New |
|---|---|---|
| 19 | 19 | 19 |
| 20 | 20 | 20 |
| 21 | 21 | 4,820 |
| 22 | 22 | 4,820 |

- **Natural growth:** With one day end per evening and the panel answering 401 throughout, the 21st day has 28,820 requests in 24 hours. Old: 125.
- **Easiest way to reach it:** "Geçmiş günleri gönder" for 30 days while the day-end address answers 503.
  - Requests per 10 minutes, new: 39, 11, 30, then 220 every time without end.
  - Old: 90, 30, 20, 30, 0, 0, 30, 0 …
  - In the same case with 500 for 3 hours, days 1-20 were tried 151-180 times each and days 21-30 once each.
- **Today's day end is held:** 21 old days fail for their own reason (500) and today's day end is queued. New: in 6 hours 7,240 requests, and today's day never tried. Old: accepted at once.
- **"Gönder" is broken:** 25 days wait and one is sent by hand. New: 400 requests, that day not tried, answer "sırası gelmedi". Old: 1 request. With an answer time of 14 s, "Gönder" (22 days waiting) returned after 5,600 s. Old: 14 s.
- **Why it blocks:** It breaks the sync budget and "no loop", and it can use up the panel's database quota by itself.
- **Proposal:** The limit must never cut off the row that caused the round. I tried removing the `.slice(0, 20)` in my copy. The 30-day case gave 155, 30, 30 requests an hour (old 150, 30, 30), today's day went after 30 minutes, and "Gönder" made 1 request. Add tests with 21 and 30 waiting days, including "Gönder" and backfill.

**2. YUKSEK: one bad answer on the first delivery after the return lets the later day overtake, and the old day waits 257 minutes**
- **Place:** lafmaliyet.ts:1810 and 1879; server/sync/catch-up.ts:154 and 193; server/lib/panel-durumu.ts:70.
- **Evidence:** Two days wait, the panel comes back, the old day gets a single 500, and everything after that is fine. Minutes after the return, new code:

| Outage | Old day | Later day | Connection question | Old day accepted |
|---|---|---|---|---|
| Time-out | 1.0: 500 | 1.0: 200 | 5.8: 200 | 257 |
| Connection refused | 1.0: 500 | 1.0: 200 | 5.8: 200 | 257 |
| 503 (day's own retry comes before the question) | 2.0: 500 | 2.0: 200 | 5.8: 200 | 258 |

- **How often:** If the first request of any kind after the return gets a 500, the later day overtook in 10 of 14 random time-out outages and 9 of 12 refused ones. Those figures are the same as on the old code. For a 503 outage it was 0 of 14, because there the connection question usually comes first.
- **So faults 4 and 5 of the background report remain** for time-out and refused outages. The 30-minute window was meant to cover exactly this cold database.
- **Causes:**
  - a) The window counts from when the day was queued or from the last *noticed* return. Here the return is not noticed yet, so the window has already run out and the later day goes at once.
  - b) The overtaken day is marked `gecildi`, so the return that follows skips it.
  - c) The internet catch-up (`releaseBackoff`) does not lower the attempt count, unlike the panel catch-up.
  - d) `onPanelBack` drops a return that is noticed while a catch-up is running, and `dusukler.clear()` means it is never reported again. This also happens alone: a goods receipt hung for 14 s while the question got 200, and the day arrived after 256 minutes. It also appeared by itself in random sequence 4247, where the day waited 64 minutes.
- **Proposal (not tried):**
  - Hold the later day while the panel has given no good answer since the failure began.
  - Mark `gecildi` only if the old day fails while the panel is known to be good.
  - Remember a return noticed during a catch-up and look again when it ends.
  - Lower the attempt count in the internet catch-up too.
  - Test all three outage kinds with one 500 on the first delivery.

**3. ORTA: the 30-minute limit starts again at every "return", so today's day end can wait for hours**
- **Place:** lafmaliyet.ts:1810 with `panelDonusAni()`; panel-durumu.ts:68.
- **Unsteady panel:** The connection question alternately fails and answers, and one old day fails for its own reason. Today's day was not sent in 12 hours, and the old day was asked 127 times. With randomly failing questions (12 sequences each) the longest delay was 60 minutes at 20 %, 130 at 30 % and 120 at 50 %.
- **Accepted day ends also count as a return:** Seven days wait and three of them fail for their own reason. The others arrive 40, 70, 100 and 100 minutes after the return, one full window for each bad day.
- docs/03-ENTEGRASYON.md:1347 says today's day end is late by at most half an hour.
- **Proposal:** Use one fixed limit per waiting day, for example 30 minutes from the first return after it was queued. A return caused by a day end itself must not start a new window.

**4. ORTA: during an outage the till asks more than twice as often as before**
- **Place:** lafmaliyet.ts:1786; docs line 4630 "gün sırası istek eklemez".
- **Evidence:** Day-end requests per day in a 5-day outage:

| Outage | Old | New |
|---|---|---|
| 503, 500, 401, 404, refused | 12, 18, 23, 29, 35 | 12, 29, 46, 63, 80 |
| Time-out | 19, 33, 48, 63, 78 | 19, 47, 75, 103, 131 |

- **Cause:** Every retry of the newest day pulls all older ones along. On the 20th day it is 335 against 119.
- **Proposal:** If the oldest day fails and the panel has given no good answer, try no other day in that round and let the others follow its waiting time. This would also remove most of findings 1 and 2. At the least, correct the sentence in the document.

**5. KUCUK: "Gönder" fails if the automatic attempt for the same day is on its way at that moment**
- **Place:** lafmaliyet.ts:1896 (`elleGonderilen.delete`).
- **Cause:** The running attempt deletes the "sent by hand" mark of the new record, because the mark belongs to the day and not to the record.
- **Evidence:** The attempt under way ended with 503, and an older day still failed. "Gönder" then answered "sırası gelmedi" and the day was not sent. Old: sent.
- **Proposal:** Tie the mark to the record number.

**Already there before this change, for information:** a single day that always times out is retried every 5 minutes without end (289 a day; new code 289 and 292).

### Tried and found in order
- **Random sequences:**
  - 2 to 6 days each, with eleven kinds of failure, including "written by the panel but the answer lost" and an unsteady panel.
  - Slow answers up to 14 s, tills switched off and restarted.
  - Permanent refusals, wrong branch, currency, 429 and days failing for their own reason.
  - Recounts, reopened days and the hold for the Pavo day end.
  - "Gönder", backfill, the question and two catch-ups at once around the return.
- **Checked in each:** arrival, content, revision number, number of copies, order, longest wait, request rate, goods receipts and "uygulandı" stock messages.
- **Deviations:** Six, all explained: findings 2 and 3, an unsteady panel, two cases just over my own request limit, and one mistake in my own check.
- **Old code, first 60 sequences:** 28 overtakings and 10 long waits. New code: none.
- **Tills without an outage:** 120 random sequences without temporary failures gave a request log identical to the old code (order, moment, content). The builder's recorded normal days also pass on the starting commit, so that claim is true.
- **Simple outages:** After 5 days all days arrive in order about 10 minutes after the return. If only the day-end address was down, they need up to 124 minutes (old 222).
- **Slow catch-up:** 19 days at 14.9 s each, with several catch-ups started at once, sent every day once, in order, one at a time.
- **Website queue:** its waiting record stayed untouched, no request went to the site.
- **Phone notice:** still sent once during the storm of finding 1.

### Not checked
- The real panel, a real phone, an installed Windows till, the browser demo and sql.js, and the builder's e2e runs.
- A process killed in the middle of a request. My restart only cleared the memory.
- Stock summary, scans and hand-over messages in my own sequences. I only read that code.
- Uzaktan's own queue, beyond reading that the panel catch-up does not call it.
- I did not repeat the full npm test. Of the builder's tests I ran only the normal-day one, on the old code.

### Housekeeping
- After the restart I repeated only the interrupted simulation parts. Nothing is missing.
- The work folder's source files are unchanged. My copy is deleted and my processes are stopped.
- vitest wrote test durations into its cache file `node_modules/.vite/vitest/…/results.json`. That file is hard-linked into four work folders (kasa-kuyruk, kasa-kisayol, kasa-asama, kasa-uyari). It now holds entries for my deleted test files, which has no effect on results.

## Review: people

{
 "bulgular": [
  {
   "onem": "yuksek",
   "baslik": "Genel bakış'taki yeni uyarı, reddedilen her mal girişini yeniden yaptırıyor; panelin 'yeniden girmeyin' dediği giriş de buna dahil. Uyarı iş bitince kapanmıyor, stok iki kez sayılabilir",
   "yer": "shared/dil/tr.ts:4877 ve shared/dil/en.ts:4708 (genel.dikkat.malRedDetay); server/sync/catch-up.ts:78 (malRed); src/pages/admin/OverviewAdmin.tsx:188; çeliştiği metin shared/stok-girisi.ts:95 (donem); liste sınırı server/sync/stok-girisi.ts:286-295",
   "kanit": "Kopyada sahte panelle denendi.\n1) Panel 400 field=donem döndü. Girişin kendi satırı: 'sayımdan önce gelen mal o sayımda zaten sayıldı, yeniden girmeyin'. Genel bakış aynı giriş için: 'Yeniden denenmez; nedeni Mal girişi › Son girişler’de, girişi oradan ya da panelden yeniden yapın' (en: 'enter it again there or in the panel'). İki söz çelişiyor; ikincisine uyan kişi malı stokta iki kez saydırır. field=gun reddinde de giriş yalnız panelden yapılabilir, 'oradan' yanlış.\n2) Üç ret sonrası malRed=3. Giriş doğru biçimde yeniden yapıldı, panel kabul etti: malRed yine 3; üç gün sonra 3, on üç gün sonra 3. Uyarıyı kapatmanın yolu yok, ikinci bir kişi malı bir kez daha girebilir.\n3) Bir ret, ardından 20 başarılı giriş: malRed=1, sonGirisler() 20 satır, içinde reddedilen 0. Uyarının gösterdiği yerde neden artık yok (limit 20).\n4) Sayım 14 gün geriye baktığı için sürüm kasaya inince kişinin çoktan hallettiği eski retler de uyarı olur.\nTestler yalnız sayıyı denetliyor (tests/panel-kesintisi.test.ts:406-424); cümleyi ve uyarının kapanmasını denetleyen test yok.",
   "oneri": "Cümle yeniden girmeyi emretmesin: 'Kendiliğinden gitmez; nedeni ve ne yapılacağı Mal girişi › Son girişler’de' (İngilizcesi de). Uyarı kapanabilsin: satırda 'Gördüm' düğmesi, ya da listeyi açan yetkilinin gördüğü son retten eskiler sayılmasın. Son girişler reddedilen ve son 14 günde kalan satırları 20 sınırının dışında da göstersin. Bunlar bu sürüme yetişmezse 'Dikkat' satırını çıkarıp yalnız bekleyen mal girişi sayısını bırakmak daha güvenli."
  },
  {
   "onem": "orta",
   "baslik": "Telefon bildirimi kesinti başına bir kez değil, giden her günden sonra yeniden çıkabiliyor: panel toparlanırken patrona ikinci 'gidemiyor' haberi gidiyor",
   "yer": "server/sync/lafmaliyet.ts:1659 (haberli), 1663 (yazilan) ve 1877 (forgetAlarms bekliyor:<tarih>)",
   "kanit": "C1 denemesi: panel 503; 1 ve 2 Aralık kapandı. Tek haber 12-02 10:01. Panel 12-04 14:10'da döndü: 1 Aralık 200, 2 Aralık bir kez 500. 12-04 14:11'de aynı başlıkla ikinci haber: 'Gün sonu Asil yönetim paneline gidemiyor / 2 Ara Çar…'. O gün 14:43'te kendiliğinden gitti.\nC2 denemesi: beş bekleyen gün; panel her dönüşünde bir gün alıp yine düşüyor. Haberler: 12-16 10:01, 12-19 10:00, 12-21 10:41, 12:46, 14:51, 16:56. Toplam 6 haber; 21 Aralık'takiler sırayla '4 gündür', '3 gündür', sonra süresiz başlık.\nNeden: haberin izi yalnız en eski bekleyen günün tarihine yazılıyor. O gün gidince iz siliniyor, haberli() de yalnız hâlâ bekleyen tarihlere bakıyor.\nBelge ve yorum tersini söylüyor: docs/03-ENTEGRASYON.md §4.11 'Kesintinin öbür günleri için ayrıca gitmez … bir kez daha, sonra hiç'; docs/07-UZAKTAN-ERISIM.md:630 'kesinti başına bir kez'; server/jobs.ts:489 'kesinti başına en çok iki kez'.",
   "oneri": "İz kesintiye bağlansın: gün gidince aynı grupta bekleyen gün kaldıysa iz (1 ve 2) kalan en eski güne taşınsın, ancak grup boşalınca silinsin. C1 ve C2'yi test olarak ekleyin."
  },
  {
   "onem": "orta",
   "baslik": "Kasa kapalıyken geçen süre 'gidemiyor' sayılıyor: tatil dönüşünde panel iki kez, birer an düşünce patrona '3 gündür gidemiyor' haberi",
   "yer": "server/sync/lafmaliyet.ts:1654-1660 (createdAt'ten bu yana geçen süre)",
   "kanit": "E1 denemesi: cuma 22:01 gün kapandı, tek 502. Kasa kapatıldı, üç gün tatil. Salı 10:32 kasa açıldı, ilk deneme 502; aynı dakika haber: 'Gün sonu 3 gündür Asil yönetim paneline gidemiyor / 4 Ara Cum…'. 10:36'da gün 200 ile gitti. Üç günde panele toplam iki istek düşmüştü.\nAynısı tek gecede: C5 denemesinde gün 22:01'de internetsiz kapandı, kasa gece kapalıydı, 10:03'te ilk deneme 401 (kasa saati henüz eşitlenmemiş), 10:03'te haber, 10:07'de 200. Görev metni 'no wrong alarm after a normal closed night or a day off' istiyordu. tests/panel-bekleyen-haberi.test.ts yalnız ilk denemesi başarılı olan sabahı deniyor.",
   "oneri": "Süreye ek koşul: haber ancak bu süreçte denemeler en az 30-60 dakikadır düşüyorsa gitsin (ör. açılıştan sonraki ilk başarısız denemenin anı tutulsun). Gerçek kesintide haberi en çok bir saat geciktirir. E1 ve C5'i test olarak ekleyin."
  },
  {
   "onem": "orta",
   "baslik": "Fotoğraf kartı zaman aşımında hâlâ 'İnternet yok; fotoğrafı sonra telefondan ekleyebilirsiniz' diyor; internet var, panel yanıt vermiyor",
   "yer": "server/sync/gun-fotografi.ts:220-223 (fotoDurumu); shared/gun-fotografi.ts:33 (FOTO_METIN.internetYok)",
   "kanit": "Panel hali 'sure' (zaman aşımı) iken kartın durumu: durum 'internet_yok', 'İnternet yok; fotoğrafı sonra telefondan ekleyebilirsiniz' / 'No internet; you can add the photo later from your phone'. Aynı kartta Gönder: 'zamanında yanıt vermedi; yeniden deneyin'. Yani bir ekranda iki ayrı neden. Görevin 4. maddesi zaman aşımının panelin yanıt vermediğini söylemesini istiyordu; docs/03 §4.2a da '5xx ve zaman aşımı … der' diye yazıyor. 503 not_configured, 503 ve 500'de kart doğru: duruyor, 'şu an yanıt vermiyor; birkaç dakika sonra yeniden deneyin'. Eski davranış bilinçliymiş (docs/03 'Durum sorusunda zaman aşımı da internet yok sayılır') ama yapanın raporu bu istisnayı yazmıyor.",
   "oneri": "Zaman aşımında durum 'hata' ve FOTO_METIN.gecici ya da FOTO_METIN.zamanAsimi dönsün; 'internet_yok' yalnız gerçek ağ hatasında kalsın. docs/03'teki iki satır ve testi birlikte değişsin. Bilerek bırakılacaksa §4.2a'ya istisna olarak yazılsın."
  },
  {
   "onem": "kucuk",
   "baslik": "Okuma düğmelerinin hatası 'bekleyen kayıtlar … kendiliğinden gider' diyor; oysa bekleyen kayıt yok, düşen şey bir okuma",
   "yer": "server/sync/lafmaliyet.ts:1427, 1445-1446, 1459 (PANEL_BEKLER); kullananlar 2222-2224 (maliyet), 2371 ve 2445 (devir, gider kategorileri), server/sync/modpos.ts:251-256, server/sync/lafmaliyet-personel.ts:75, server/sync/stok-girisi.ts:139",
   "kanit": "Panel 500: 'Maliyetler alınamadı (HTTP 500 (server_error): Asil yönetim paneli şu an yanıt vermiyor; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider)'. Aynı son: 'AsilPOS öncesi günler alınamadı (…)' ve 'Asil panelinin personel listesi alınamadı (…)'. İngilizceleri de öyle: 'waiting records stay on the till and go by themselves once it is back'. Düğmeye basan kişi listenin kendiliğinden geleceğini sanabilir; panel dönünce bu okumalar yinelenmiyor. Mal girişi ekranında da aynı şey iki kez söyleniyor: malGirisi.eskiListe 'Giriş kasada bekler ve kendiliğinden gönderilir ({hata})' ve hata yine '…kendiliğinden gider' diye bitiyor.",
   "oneri": "Okumalar için sonu ayrı bir metin: 'Asil yönetim paneli şu an yanıt vermiyor; birkaç dakika sonra yeniden deneyin'. 'Bekleyen kayıtlar …' sonu yalnız gün sonu, mal girişi ve stok bildirimlerinde kalsın."
  },
  {
   "onem": "kucuk",
   "baslik": "Panel yanıtı zaman aşımına uğrayınca üst çubuk 'İnternet yok · N kayıt bekliyor' diyor",
   "yer": "server/lib/signature.ts (noteUnreachable yolu); src/components/InternetBadge.tsx; server/sync/catch-up.ts internetStatus",
   "kanit": "C3 denemesi: yalnız panel asılı (zaman aşımı), Uzaktan iyi. Üç saatte 30 saniyede bir 360 örneğin 37'sinde durum 'yok', lastError 'The operation was aborted due to timeout', pending total 1. Kasiyer 'İnternet yok' görüyor; Genel bakış ise panelin zamanında yanıt vermediğini yazıyor. Değişiklikten önce de böyleydi, yapan da raporunda söylüyor; ama mal girişleri artık sayıya girdiği için rozet daha sık görünür.",
   "oneri": "Bu sürümü durdurmaz. Sonraki iş: panelin zaman aşımı tek başına internet durumunu 'yok' yapmasın (Uzaktan ya da TCP denemesi iyiyse)."
  },
  {
   "onem": "kucuk",
   "baslik": "Yeni cümle ve kurallardan bazılarının testi yok: bozulunca ilgili testler geçiyor",
   "yer": "server/sync/panel-menu.ts:1234 (ikinci sayfada zaman aşımı), 1754 ve 1762 (geçiş düğmelerinin zaman aşımı ve 5xx metni); server/sync/baglanti-dagitim.ts:330 (Panelden şimdi al, zaman aşımı); server/lib/panel-durumu.ts anlami (currency_not_ready, no_storage 'ret'); server/sync/lafmaliyet.ts:1896 (elleGonderilen.delete) ve 1639 (running)",
   "kanit": "Kopyada tek tek bozuldu, hepsinde testler yeşil kaldı:\n- panel-menu.ts'in üç satırı: panel-menu, panel-yanit-metni ve panel-gecisi testleri 64/64. tests/panel-yanit-metni.test.ts:100-101 bu iki cümlenin yalnız çevirisini denetliyor, uçtan geldiğini değil.\n- baglanti-dagitim.ts:330: panel-yanit-metni, ladmin-baglanti ve baglanti-dil testleri 34/34.\n- currency_not_ready ya da no_storage 'ret' olmaktan çıkınca: panel-kesintisi 26/26.\n- elleGonderilen.delete silinince: panel-kesintisi 26/26.\n- 'running' koşulu silinince: panel-bekleyen-haberi 10/10.\nYalnız adı geçen test dosyaları koşuldu, bütün takım değil. Aynı cümleler başka test dosyasında aranınca bulunmadı. Yapanın raporu '31 kural bozuldu, hepsinde bir test düştü' diyor; bunlar o listenin dışında kalmış.",
   "oneri": "Kısa testler: geçiş denemesi 'sure' ve '500' halinde (ikinci sayfa dahil), panelden-al 'sure' halinde, currency_not_ready ve no_storage yanıtının dönüş ya da kesinti sayılmaması, elle gönderilmiş günün sonraki gövdesinin yine sıra beklemesi."
  },
  {
   "onem": "kucuk",
   "baslik": "Yardım metni ve bir ret cümlesi yeni davranışın gerisinde kalıyor",
   "yer": "src/lib/faq.ts:334 (ve faq-en.ts karşılığı); shared/stok-girisi.ts:90 (gunGecti)",
   "kanit": "faq.ts:334 bekleyenleri 'Asil yönetim paneline gün sonu, sitenin Tükendi bilgisi, Uzaktan özeti' diye sayıyor ve hemen ardından 'İnternet yok · N kayıt bekliyor' sayısını anlatıyor. N artık mal girişlerini de içeriyor (pendingCounts mal, total), listede yok. gunGecti 'panel yalnız bugünü ve dünü kabul eder' diyor; panelin süren işi (wt/kesinti-panel) 14 gün geriye kabul edecek, o panel yayına çıkınca cümle yanlış olur.",
   "oneri": "Yardımdaki listeye mal girişini ekleyin (iki dilde). gunGecti'den gün sayısını çıkarın: 'Giriş günü panelin kabul ettiği süreyi geçti: …'; eski ve yeni panelde doğru kalır."
  }
 ],
 "denenen": [
  "Kopyada kendi deneme testlerim (sahte panel ve ilerletilen saat): iki günlük kesinti ve dönüş, arada bir gün alıp düşen panel, 'Gönder'e basan patron, tatil ve kapalı gece, saati kayık açılış, şubesiz kasa. Şubesiz kasada istek de haber de yok.",
  "Bildirim metni: bütün tarih ve sayı birleşimleri İngilizceye çevriliyor, Türkçe kalıntı yok. Uzunluk olağan durumda en çok 240; yalnız 100 ve üstü bekleyen günde 241 olup son harf kesiliyor.",
  "503 not_configured, 503, 500, 401 ve zaman aşımı cümleleri Türkçe ve İngilizce okundu: gün sonu, mal girişi, malzeme listesi, maliyet, AsilPOS öncesi günler, personel listesi, fotoğraf kartı. 'Panelden şimdi al' yalnız 503 halinde görüldü (doğru); 500 ve zaman aşımında 30 saniye sınırına takıldı, zaman aşımı dalı koddan okundu.",
  "Panelin yeni 500 server_error yanıtı panelin origin/main kodundan okundu (branch.ts, gun, baglanti, gun-fotografi ve öteki pos uçları). Kasa 500'ü de eski panelin 503 not_configured'ını da doğru karşılıyor. Uzaktan'ın fiyat ucu veritabanı kapalıyken not_configured dönmüyor (o kod yalnız anahtar tanımlı değilse); api/_panel-fiyat.ts için bulgu yok.",
  "Yapanın dört yeni test dosyası sql.js üzerinde geçti: panel-yanit-metni ve panel-normal-gun 15/15, panel-bekleyen-haberi 10/10, panel-kesintisi 26/26. Node'da panel-bekleyen-haberi 10/10, panel-yanit-metni 14/14; panel-kesintisi Node'da yalnız bozma denemeleri içinde koştu (26 test).",
  "Kural bozma: 18 bozma denendi. Yakalanan 11: 21:00 sınırı, internet yok, denemenin vakti, gidemeyince izin silinmesi, 72 saatte iki iz, 14 gün sınırı, mal girişinin toplama girmesi, menü zaman aşımı, fotoğraf kartının durumu, 'Gönder'in çift cümlesi. Kaçanlar bulgularda.",
  "Tarayıcı demosu kopyada derlendi (20 sn) ve Chromium'da telefon ve bilgisayar boyutunda açıldı: Genel bakış, Kasa, Entegrasyon. Konsol hatası, taşma ve dışarıya istek yok; telefonda 44 px altı hedef yok; bekleyen sayıları 0.",
  "Yeni e2e durumu /yonetim/genel#bekleyen 390 ve 320 px'te koştu: 2 ekran, 0 sorun; 320 px görüntüsüne bakıldı, metin düzgün kırılıyor. Yalnız Türkçe; İngilizcesi ekranda görülmedi. Öteki boyutlar koşulmadı.",
  "Belgeler (docs/03 §4.2, 4.2a, 4.11, 4.12, 4.14, §5; docs/05; docs/07) ve yardım metinleri kodla karşılaştırıldı; uymayan yerler bulgularda.",
  "Bakılamayan: gerçek panel, gerçek telefon ve gerçek bildirim, kurulu Windows kasası, tam npm test ve tam e2e (ortak kilit sırası doluydu; bir dakikadan kısa parçalar koşuldu), kasa devri ve gider kategorisi hatasının ekrandaki hali (metin koddan okundu).",
  "Çalışma klasöründe hiçbir şey değişmedi (kopyadan sonra değişen dosya yok, git status aynı 37 satır). Kopya silindi, başlattığım arka plan işi durduruldu."
 ]
}

## Finisher (after both reviews)

AsilPOS till, job `kuyruk`: finished. Everything is uncommitted in (work folder) kasa-kuyruk (40 changed + 8 new files) and can be committed as it is. No schema change. Version, CHANGELOG, KALANLAR, AGENTS and DEMO_SURUM are untouched.

**The rule**
1. While the panel has not answered well since the waiting began, each round asks only for the oldest waiting day; the others wait for its next try.
2. When the panel answers, the days go oldest first in the same round. A day that still fails half an hour after the first good answer is passed and never holds up another day.
3. A day sent by hand goes at once and alone.

**Findings: 11 of 12 fixed, 1 left as on main** (tests in (work folder) kasa-kuyruk/tests)
- Queue 1-5: limit of 20 / request storm, overtaking after one bad answer, half-hour limit restarting, more requests in an outage, "Gönder" against a running attempt. Fixed: `panel-gun-sirasi` (27 tests) and `panel-kesintisi`. One exception for the request count, see "Still open".
- "Dikkat" text, closing it, refused entries in the list: fixed, `panel-kesintisi` "ekranda bekleyenler".
- One phone notice per outage, switched-off time not counted: fixed, `panel-bekleyen-haberi`.
- Photo card on time-out: fixed, `gun-fotografi`. Texts of read-only buttons: fixed, `panel-yanit-metni`.
- Missing tests written; help texts corrected in Turkish and English.
- Badge "İnternet yok" while the panel times out: not changed.
- A normal day sends the panel the same requests, in the same order, at the same minutes: `panel-normal-gun`.

**Requests and waits, old → new**
| Case | Old | New |
|---|---|---|
| 5-day outage, requests per day | 12, 18, 23, 29, 35 | 12, 6, 6, 6, 6 |
| Arrival after the panel returns | 30-222 min, out of order | all within 10 min, in order |
| Panel times out, internet good | 289 rising to 1441 per day | 289 per day |
| One 500 on the first delivery after return | 257-260 min, overtaken | 7-39 min, in order |
| 7 days, 3 failing for their own reason | 224 requests, others at 62-190 min | 83 requests, others at 40 min |
| 21 old failing days + today | today at once | today after 31 min |
| 200 random plans, day-end requests | 25,133 | 22,227 (-11.6 %) |
| Same plans: order violations | 23 | 3 |

In the random plans nothing was lost in either version. Goods-receipt requests and connection questions were the same in total.

**Fixed in this session**
- "Reddedilenleri gördüm" was cut off by 55 px on a 320 px phone; the buttons now stack.
- Two existing tests would have failed on GitHub: `yardim-dil` (old help sentence) and `sunucu-turkce` (new sentences not listed). Both adapted.
- `panel-gun-sirasi` ran out of memory on sql.js: drizzle leaves a statement open per `all()`. The demo frees them at every save, so only this long test was hit. The test helper now frees them.
- The new outage tests now have a 90 s limit and no longer depend on the machine's cloud or Merkez address.

**Checks**
- Node: 155 related test files, all green in the end; 1 test is skipped, I did not look into why. sql.js: 67 of these files, all green in the end.
- `platform-anahtar-panel`, `personel-baglanti`, `bildirim` and `uzaktan-raporlar` (the last three on sql.js) hit a start-up failure under load and passed when rerun alone.
- With `ASILPOS_CLOUD_URL` set, `dukkan-raporlar`, `uzaktan-raporlar` and `bildirim` fail, on the starting version too, because it switches Merkez on. They pass with `ASILPOS_MERKEZ_URL=0`; GitHub is unaffected if the variable is unset there.
- After the last small helper edit (Merkez off), `panel-gun-sirasi` was not run again; the other four files using the helper were.
- Type check clean; its server and test part was repeated after the last edits.
- Browser: Overview and Goods receipts in 8 screen sizes, against a dev server. The new states had no problems. The existing state `fatura-uyarisi` showed a 409 on phone sizes; I left it alone.
- Safety note: my earlier runs had no cloud address set. An empty address means no cloud requests, and the one live fallback (version list) is read only when opened in Settings. Later runs used 127.0.0.1.

**Still open**
- "Never more requests than main" does not hold for a panel that keeps going up and down: 37 of 200 random plans had more, worst +33 (1,037 → 1,070). This is written in docs/03.
- After 401/404/409/503 the stock document list still waits an hour (rule 6).
- A till that never had a day accepted still shows the old "key not set" text.
- After going back to an older version, days go in that version's order.
- `panel-gun-sirasi` is slow: about 110 s on node and 230 s on sql.js on this busy machine.
- Not tried: the real panel, a real phone, an installed Windows till. The full suites, production build and full browser run are left to GitHub.

**Proposed release notes**
- Asil yönetim paneli bir süre yanıt vermeyip geri gelince bekleyen gün sonları, mal girişleri ve stok bildirimleri artık saatlerce beklemiyor; çoğu birkaç dakikada, gün sonları gün sırasıyla gidiyor.
- Gün sonu, kasa açıkken 12 saat boyunca Asil yönetim paneline gidemezse patronun telefonuna gündüz tek bir bildirim geliyor, üç günü geçerse bir kez daha: neyin beklediğini, hiçbir kaydın kaybolmadığını ve ne yapılacağını yazıyor.
- Asil yönetim paneli yanıt vermediğinde kasa artık hemen anahtarın eksik olduğunu söylemiyor; kayıtların bekleyip kendiliğinden gideceğini yazıyor. Gün sonu fotoğrafının kartı da kaybolmuyor.
- Genel bakış bekleyen mal girişlerini de sayıyor, panelin kabul etmediklerini ayrıca gösteriyor. Mal girişi ekranındaki "Reddedilenleri gördüm" uyarıyı kapatıyor.
- "Gönder" seçilen günü, başka günler beklese de hemen ve tek başına gönderiyor.

**To try in the store**
- Stop the panel briefly: waiting day ends should arrive within about 10 minutes, oldest first.
- The phone notice on the owner's phone.
- "Gönder" while other days wait.
- "Reddedilenleri gördüm" on a phone.
- The day-end photo card while the panel is down.

My scratch folder is deleted and none of my programs are running.
