# Panel points after an outage (T41)

## Builder

**Job `kesinti` (Asil yönetim paneli) is finished.** All edits are uncommitted in /home/user/wt/kesinti-panel (HEAD 9b29a574c, 41 changed and 11 new files). There is no migration. package.json, SURUM-NOTLARI, KALANLAR and AGENTS are untouched. No rule was left broken: the rule breaks ran in a separate copy, which I compared with the work tree and then deleted.

**What is done** (failing test first in each part)
1. **Late goods receipts** (`src/lib/asilpos/stok-girisi.ts`, `src/server/asilpos/stok-girisi.ts`)
   - Accepted for their own business day, up to 14 days back. Future or older days still get 400 `gun`, counted (sealed) days 400 `donem`. Older tills need no update.
   - Same write path and checks as a receipt entered in the panel. Cash report and mails do not read these entries.
   - If the same item and amount was also entered in the panel meanwhile, the receipt is still written and the activity log says "iki kez sayılmış olabilir". They may be two real deliveries.
2. **Morning jobs** (`cron/gunluk`, `cron/parasut`; new `src/server/jobs/bir-daha.ts`, `src/server/jobs/telafi.ts`, `src/lib/gunluk-telafi.ts`, `src/server/notify/gunde-bir.ts`)
   - A failed account lookup now drops only the sync step.
   - Most steps are retried once after 3 s if time is left, but only for connection errors. Lookup and sync are retried on any error. Backup, quota, karaoke and the 3-second steps have no retry in the same run.
   - Catch-up: between 09:30 and 21:00 the till's 10-minute question, an open panel tab or the checklist job makes the panel call its own `/api/cron/gunluk`. It does so only if today's run is missing, was cut off, or lost a step to a database cut. At most 3 times a day, 30 minutes apart.
   - Reminder and month-end count pushes are now claimed once a day. The other mails already had their own once-only records.
   - I closed one gap: a cut that hit only the daily backup was not counted, so the backup was not made up that day (one line in `src/server/backup/auto.ts`).
3. **Karaoke:** the window starts one day before the last good sync, at most 60 days back. A reservation counts as deleted only if the site answered for its day. "Gelmedi" marks stay.
4. **Opening cash:** when the missing day arrives, the next report's note corrects itself. No second mail, and reports a person touched stay as they are. A lock per till keeps two days from being written at once.
5. **Failed queries** (new `src/server/db/degersiz-hata.ts`): values are removed where the error arises, for the panel and for migrations. Statement, code, table, column and constraint names stay; the 0.187.1 error classes still work.
6. **Sign-in "Geri" plus retry** now shows the reason. KARAOKE, YEDEK and DEPLOY say Launch plan since 27 December. ASILPOS, BILDIRIMLER, HATA-KAYDI and PARASUT are updated and the assistant knowledge regenerated.

**On a normal day**
- Unchanged: every morning step runs once with the same steps and results, and with the last good karaoke sync today the site request is identical. Tests pin both.
- New: one small query per server instance per day, two small claim writes when those pushes go out, and the first karaoke sync after midnight asks for one more day.

**Tests**
- Type check clean; eslint 0 errors.
- **Whole `npm test`** (lost helper, 02:15): 3 failures. Two were caused by this work and are fixed (KARAOKE.md section too long, a source check in `tests/saglamlik.test.ts`). The third is the known "KALAN-ISLER: başlıktaki main kaydı bu dalın geçmişinde".
- **139 related unit test files** (mine): 1809 tests, 1807 pass, 1 skipped, 1 fail (KALAN-ISLER). After the backup fix I reran 9 files: again only KALAN-ISLER.
- **Database tests:** part 1 of 6 ran green (56 files). Parts 2 to 6 never ran as a whole. I ran the 48 most closely related files instead, 47 green.
- The 48th, `tests/migration-kilidi-db.test.ts`, failed with "bigint out of range" while three parts ran side by side; alone it passes. Its query overflows when any other session on the server holds a lock with a negative key (reproduced). It is an old weakness of the test, not this change, but it can go red if CI runs several parts on one Postgres.
- **Rule breaks:** 23, spread over all six parts, each seen failing. One (a branch-limited manager starting the catch-up) first went unnoticed, so I added a test. The backup fix came later; its test was seen failing first.

**Not checked**
- **Production build:** the 05:23 attempt failed on the faked offline Google fonts, so it proves nothing either way. The two "pakette" ticks in that log are not proof.
- Browser tests, and what a real Next server prints for an unhandled error.
- The self-call on Vercel (tested only against a local address). It needs `APP_URL` and `CRON_SECRET` in production, and `APP_URL` must follow when the server moves.
- Backup and restore read the database directly, so their errors do not pass the new cleaning; the scripts print only the message.

**For you to know**
- Receipts the till already marked as finally refused do not come back; enter them in the panel. The till's text "panel yalnız bugünü ve dünü kabul eder" is now wrong (till side).
- `DB_QUOTA_MB` defaults to 512, the old free limit. Unless it is set, the size warning still tells the owner to move to a paid plan (`src/lib/bugun-ortak-metin.ts`, `src/lib/ozet-eposta-metin.ts`). I left those texts to the warning-text job.
- Comments in `live-poll.ts`, `alert-center.tsx`, `database-card.tsx`, `db-quota.ts` and `ttl-cache.ts` still mention the free plan.
- The branch `surucu-asili-kalmasin` may meet a small conflict in `src/server/backup/auto.ts`.

**Proposed release notes**
- Panel ya da internet kapalıyken kasada bekleyen mal girişleri artık 14 güne kadar kendi gününe yazılır; aynı mal panelden de girilmişse işlem geçmişi uyarır.
- Veritabanı sabah kapalıysa sabah e-postası, günlük yedek ve öteki sabah işleri açılınca aynı gün kendiliğinden yapılır; hiçbir ileti iki kez gitmez.
- Uzun bir kesintiden sonra karaoke rezervasyonlarının kaçan günleri de kendiliğinden gelir.
- Eksik bir günün kasa raporu sonradan gelince ertesi günün "açılış tutmuyor" notu kendiliğinden düzelir.
- Hata kayıtlarına artık ad, adres, tutar gibi bilgiler yazılmaz.
- Girişte "Geri" deyip yeniden denerken Asil yönetim paneline ulaşılamıyorsa nedeni görünür.

**To try in the store**
- Take one till offline, enter a goods receipt, reconnect after two or more days (or with the next real backlog), and check the day in the panel and the activity log line.
- The day after release: one morning mail, one reminder push, and Ayarlar › Günlük işler shows a single normal run.
- Karaoke screen: "Şimdi eşitle" works and existing "Gelmedi" marks are still there.

## Review: stock and money

Independent review, stock and money: /home/user/wt/kesinti-panel against 9b29a574c.
Verdict: no engel. One yuksek to fix before shipping: the new cash-chain lock can hang the panel. Late goods receipts gave the same stock and cost as receipts that arrived in time. A second morning-job run changed no money or stock.

FINDINGS

1. YUKSEK: the new branch lock can block the whole database pool (default 5 connections).
- Where: src/server/asilpos/gun-sonu.ts:317 takes `kasa-zinciri:<branch>` inside the transaction. The lock holder then needs a second pool connection, because `kayitParasi` reads the branch list through `getDb()`: src/server/cash/report-store.ts:607, src/server/asilpos/foto.ts:153, src/server/closed-days.ts:504. With 4 other day-ends waiting on the lock, none is free.
- I saw it only when the day carried the fiscal device's Z number and total (`okcZNo`, `okcTotal`). From the code, a report with photos (foto.ts:153) takes the same path; I did not run that.
- Input: a later day already has its report, then the till sends 7 older days one after another. This is the case the change is for. Each older day now runs two transactions (`sonrakiDevriDuzelt`, l.1197).
- Output: 4 connections waiting on the advisory lock, 1 "idle in transaction", nothing finished within 8 s.

| Version | Database delay | Extra gap between days | Result |
|---|---|---|---|
| new | 3 ms | 0 | hung in round 1 |
| new | 3 ms | 30 ms | hung in round 1 |
| new | 3 ms | 80 ms | 5 of 5 rounds finished |
| new | none | 0 | hung in round 2; in a repeat, round 1 |
| old | 3 ms | 0 | 5 of 5 finished |
| old | none | 0 | 8 of 8 finished |

- The weakness is older: the old code also hangs when 5 days start at the same moment. The lock makes it much easier to reach. With 8 evenly spaced starts, the old code finished at 60 ms and hung at 40 ms; the new code hung at 90 ms in one run and 80 ms in another.
- While hung, every other query in that process waits too. In the old-code hang a plain `select 1` got no answer in 3 s. src/server/db/index.ts sets no timeout for this; how long the live server would hold it is unknown.
- Proposal: read the branch list before the transaction, so the holder needs no second connection. I tried this in my copy (`tekKutukle` around `writeAutoReport`, with `listBranches()` called first): 8 of 8 rounds finished in the same scenario. Add a test with 7 days plus a later report.

2. ORTA (old behaviour, but the new text promises otherwise): the morning job still rewrites a report that a person corrected.
- docs/ASILPOS.md now says a report saved, approved or corrected by hand is not touched. That holds only for the daytime path (`yalnizDevir`). `catchUpAsilposDayEnds` calls the normal `writeAutoReport`.
- Input: the 22 Nov report is corrected by "Ali" (revision 2, counted 9300), then the missing 21 Nov arrives, then the 08:00 job runs.
- Output: revision 3, submitted by "AsilPOS (otomatik)", note changed. The counted 9300 stays. The old code gives the same result.
- Proposal: skip the rewrite when a person touched the report and the day's content is unchanged, or correct the text.

3. ORTA (same answer as before the change): a receipt for a day before the first open stock period gets `gun` instead of `donem`, and the till's text then leads to double counting.
- Where: src/server/stok-girisi-denetim.ts:43; text in /home/user/wt/kasa-kisayol/shared/stok-girisi.ts:90.
- Input: the 31 Dec count is 2000 g and the ledger opens on 1 Jan. A 2 kg receipt of 31 Dec arrives on 5 Jan.
- Output: 400 `gun`. The till says "enter it in the panel". The panel refuses 31 Dec, and entering it with today's date gives 4000 g, although the count already included it.
- Proposal: answer `donem` when the day is before the open period's start; that text already warns about counted goods. The `gun` text also still says the panel accepts only today and yesterday.

4. KUCUK: the "may be counted twice" warning is imprecise (`paneldeAyni`, src/server/asilpos/stok-girisi.ts).
- One 2 kg panel receipt flagged three separate late 2 kg receipts.
- If staff closed the gap with a +2 kg correction ("düzeltme") instead of a receipt, there is no warning, and stock showed 6000 g instead of 4000 g.
- Proposal: match each panel entry once, and include positive corrections.

5. KUCUK: cost depends on arrival order within one day. Same day, till receipt 1 kg without amount and panel receipt 1 kg for 900: 4000 g worth 2400 if the till's came first, 2800 if it came later. Quantity is the same. A panel entry typed with an old date should behave the same, since it uses the same code.

SUSPECTED, THEN DISPROVED
- Process dies after writing day D but before correcting the next day's note: re-sending D does not repair it, the next morning job does.
- A stored but unprocessed correction of the later day is not lost, and its mail still says "düzeltildi".

WHAT I RAN (real server code, real Postgres, my own simulations)
- Cash chain: about 250 random weeks with days in any order, corrections, two days at once, hand edits, hand-entered days, crashes and morning jobs. After the morning job every untouched automatic report's note matched the real previous report, and no day got more mails than it had contents. I checked notes against the actual previous report, not against a second in-order run. For the crash cases I checked only the state after the morning job.
- After a hand edit of the previous day, the next note stays wrong until the morning job (daytime behaviour for hand edits is not part of this change).
- Stock: 56 random months with two branches, late receipts in random order, repeats and simultaneous repeats, panel receipts, cancellations, corrections and transfers. All 56 were identical in quantity and value to the on-time run; 316 late receipts, 165 repeat answers, no double entry. 19 of the months were also counted and sealed, with identical sealed rows. Control: dropping one receipt was detected every time.
- 8 of those months had one branch in KES. The panel refuses its own goods receipts in that currency, so only till receipts were tested there.
- Morning job: run once, again 3 hours later, and three at once. Cash reports, stock periods and stock moves were identical, and no mail was repeated.

NOT CHECKED
- Paraşüt invoices, site sales and karaoke in the double run (not configured or stubbed to fail), and invoice lines in the stock simulation.
- Deleted reports in the random runs, hand saves at the same moment as a day-end, and real network timing between till and panel (finding 1 used simulated delays).
- Section counts: from reading only, they exist for retail shops, where this endpoint answers 409.
- 05:00 turn and time zones: read, not run. The business day is Istanbul time for every branch; I found no per-branch time zone.
- Full test suites, type check and build (left to GitHub).

NETWORK AND CLEANUP
- Before the safety note, my runs had `ASILPOS_CLOUD_URL` unset, and my test stub would have let unknown addresses through. Afterwards I set the local address and blocked and logged every non-local request. Repeats of the chain, stock and morning-job runs logged no attempt. I did not log the earlier runs, so for those this is an inference.
- My copy, script, logs and all `lm_kesinti_stok_para_*` databases are deleted. The work folder is unchanged.

## Review: jobs and privacy (all open, finding 1 must not ship)

Review of kesinti-panel (3bfec91d1), angle: jobs and privacy. Do not ship before finding 1 is fixed. Line numbers are from the work folder, which I did not change.

**1. engel: values still reach the log in production.** `src/server/db/degersiz-hata.ts:50` checks `cur.name === "PostgresError"`, but the production build minifies postgres.js and the name becomes "l", so `postgresHatasi` never runs.
- Evidence: a `next build` + `next start` of a mini app using the real `src/server/db` logged `Key (email)=(ayse@ornek.test) already exists.` and `Failing row contains (… scrypt$uydurma$ozet …)`, i.e. e-mail and password hash. `invalid input syntax for type numeric: "Ayşe Uydurma"` also reached `error_log`. Seen from page, route, transaction and `after()`.
- Drizzle's own params are removed. The builder's tests pass (8 + 3) because tsx does not minify. docs/HATA-KAYDI.md is therefore wrong today.
- Proposal: test `typeof cur.severity_local === "string"` instead. I rebuilt with this: no values left; code, constraint, table and statement remain. Add a test with a renamed class. `src/server/stok-defteri-gunluk.ts:211` has the same name check.

**2. orta: a connection cut during the daily backup hangs the backup step.** `src/server/backup/core.ts:170` sends ROLLBACK on the dead reserved connection and it never settles (old code).
- Evidence: in 4 of 4 mid-backup cuts of 3 s, `runAutoBackup` was unfinished after 50 s and the outage counter rose by 0, so the new `kapaliIsaretle` in `backup/auto.ts` is not reached. In the full job the step ends "süre doldu"; the catch-up then starts only if another query also failed.
- Proposal: do not send ROLLBACK or reuse that connection after a connection error. Skipping ROLLBACK alone is not enough: I tried it, the counter rose, but the step still hung.

**3. orta: a database that hangs, then answers, does not trigger the catch-up.** Capped steps end "süre doldu", and `cron/gunluk/route.ts` (`finally`) sets the mark only when the connection counter rose.
- Evidence: with a 12 s stall at 12 points, 8 runs ended partial with no catch-up. The day-end mail was missing in 6 of them, and once the weekly mail too (moved to Tuesday).
- Proposal: also mark the run when a step timed out.

**4. orta: a claimed notice can be lost for the day.** `gunde-bir.ts` claims before sending and never releases.
- Evidence: 3 s cut at query 410: one person's reminder push was never sent, the first run said "reminders ok", the catch-up "none". This is rare: 44 cuts of the push step alone lost none. The comment there accepts it, but the BILDIRIMLER.md section does not mention it.
- The karaoke staff mail has the same pattern in old code (`karaoke/staff-mail.ts:82`): missing once in a cut run and once in a hang run. I infer the cause from the code.
- Proposal: release the claim when nothing was sent and the result is not uncertain.

**5. kucuk: karaoke gaps over 60 days** are not fetched and nothing tells the user (`freshness.ts:35`). From code reading; the window itself is right for 0, 1, 5, 40, 60, 200 days, never synced, and clock ahead.

**No fault found**
- Two runs at once (12 offsets) and a rerun by hand: nothing sent twice or missing, with Resend's key handling imitated. No duplicates in any outage run either.
- Self-call (code reading): address from `APP_URL`, not the request; https only, no redirects; production only, so not on preview; at most 3 a day; no loop; unsigned or logged-out callers cannot start it.
- Sign-in "Geri" fix: correct by reading only.
- 6 related test files pass.

**Not checked:** sign-in in a browser; the closed-database screen and server actions in a production build; real Vercel, Neon or Resend; the remaining cut points (stopped on request). In early runs the harness patched postgres.js; findings 2 and 4 were confirmed with the original.

**Cleanup:** my copy and all `lm_kesinti_isler_*` databases are deleted. Caution: I removed logs with the pattern `isler-*.log` in the shared scratchpad, and another job uses the `isler-` prefix there, so some of its .log files may be gone. Its other files are still there. Until your note I ran without `ASILPOS_CLOUD_URL` set; the cron runs answered every non-local fetch themselves, and I saw no outside request.

## Builder: first review fixed (branch kesinti-sonrasi-panel)

First review, in (work folder) kesinti2. Nothing committed or pushed, no migration. Findings 1-4 and item 6 are fixed, 5 is only noted here.

**Fixed**
1. **Pool hang:** the lock holder reads branch and currency on its own connection (`kayitParasi(branchId, tx)` in para.ts, report-store.ts, closed-days.ts, foto.ts). Days of one branch queue inside the process before taking a connection (`kasaSirasinda`, gun-sonu.ts:335); the database lock stays for other servers. New tests/gun-sonu-havuz-db.test.ts: 0 of 6 before, 6 of 6 now (7 days at once with a later report, Z number and 3 ms delay; with photos; 5 at the same moment; lock held by another server). Removing either guard makes it fail again.
2. **Person's report:** the morning job changes only the note about the previous day. Submitter, revision and figures stay, and one activity line is written. New content behaves as before.
3. **Counted day:** the till gets `donem`, also when a counted day is older than 14 days (beyond your text: `gun` would tell staff to enter the goods in the panel).
4. **Double-entry warning:** each panel entry matches once, and positive corrections count.
6. **Migration lock test:** query fixed, and the same expression in scripts/migrate.ts:169, where it only hid the holder's name.

**Tests:** the new tests for 2, 3, 4 and 6 failed first. The 10 touched or related database test files pass; two old `gun` expectations are now `donem`. The branch-scope source test passes, eslint has 0 errors. docs/ASILPOS.md and the assistant knowledge file are updated. Type check, whole suites and build not run (GitHub).

**Still open**
- Finding 5: order inside one day still affects cost (2400 against 2800). Old behaviour, not written into docs/planlar.
- Paths started by a person still read the branch list through the request cache, possibly inside a transaction: src/server/cash/report-store.ts:456, cash/late.ts:121, cash/requests.ts:115, cash-outs/requests.ts:126, cash-outs/write.ts:236. I expect no second connection in a normal request, but did not test it. A wider single-connection run over older tests was stopped before it started.
- Second review not started. My databases are dropped.

**Release notes:** keep the six lines from the first report and add: "Sizin düzelttiğiniz kasa raporu, o güne kasadan yeni bilgi gelmedikçe sabah işinden sonra da sizin adınızla kalır." and "Uzun bir kesintiden sonra kasanın birçok günü aynı anda gelince Asil yönetim paneli takılmaz."
