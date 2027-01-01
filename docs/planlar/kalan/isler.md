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
- "iz denetimi" must pass: no co-author line, no "generated with" line, no session link, no tool or model name in commits and PR titles. The signature line that
  the environment adds at the end of a PR description is allowed (owner, 27 December 2026).
  `AGENTS.md` is edited only when the owner changes a rule. Both repositories are public: no real names, addresses, prices or security details.
- Tests first, red before the fix. A reviewer who did not write the code reads the diff before the merge. Panel is not merged between 22:00
  and 03:00 (Istanbul).
- KASA: money is integer minor units through `shared/order-calc.ts` and `shared/money.ts` only; rights are enforced on the server and
  sensitive actions are audited; sync budget rule 6; texts through `shared/dil`; migrations only via `npm run db:generate`, additive only;
  new screens go into e2e `ROUTES`; touch targets at least 44 px, nothing overflows at 320 px; the demo (sql.js) keeps working; a behaviour
  change bound to the branch profile raises `PROFIL_SEVIYESI`.
- KASA documents are never merged alone: every commit on its main reinstalls the tills. A stale note travels with the next kasa task.
- PANEL: texts go into the bilingual catalogues ([docs/DIL.md](../../DIL.md)); run `npx tsx scripts/asistan-bilgi.ts` after every docs change
  and `npx tsx scripts/turkce-ascii.ts` after every Turkish text change; cafe menu bytes stay golden; cross-branch tables go through the
  existing backup, export and branch-delete lists.
- Blind count: staff never see an expected or stock quantity, not even through an error text, a count of rows or an id they can replay.
- **Always byte-identical unless the task says otherwise:** cafe screens, cafe menu feed and ETag, receipts, Z and tax figures, existing
  golden tests.
- Default migration line for a task without one: none; roll back by reverting the PR.

Tasks that share files go one after the other: T25 (done) → T37.
Only one task at a time takes the next migration number in a repository.

## 1. Tasks

### T25 second part `asistan-kalan-kartlar` (PANEL, large, risk medium)
Supplier (0.204.0) and product, ingredient, price-suggestion (0.206.0) cards are live. The nine § 2.6 cards (cash plan, month records, fixed cost, investment, till-report email) the five § 2.7 cards (critical stock level, invoice branch, no purchase, findings) and the thirteen § 2.8 cards (checklists, karaoke timer, own reminders) are written on this branch. `ozel_gun_kaydet` will not be written (MANTIKSIZLAR.md). The two § 2.9 cards (branch view, website sales refresh) closed the list: no row in docs/ASISTAN-ISLEMLER.md § 2 waits for a card.
**Shape to copy.** `urun-okuma.ts` / `cari-okuma.ts` read, `urun-kart-metin.ts` holds the texts, tests `asistan-urun-kartlari-db`, `asistan-odeme-kartlari*`, `asistan-netlestirme-db` CASES. What the card saw is compared again before the write, undo compares the record, cards of one family share one `is` field because the tool list has a size limit (§ 1.22; ceiling 96 000 bytes, not raised again: shorten descriptions before adding a tool).
**Tests first.** Per card: plan, stale confirmation, undo, undo after a later change, other branch refused, two people at once. No migration.

### T37 `asistan-sube-kapsami` (PANEL, large, risk high; after T25)
**Goal.** Administrators limited to branches (`users.branch_scoped`) can use the assistant, voice and MCP for their own branches.
**Behaviour.** Every reader and card gets the person's branch list from the server; "Tümü" means their branches (`kume:` token, never `hepsi`); business-wide figures (tax, salaries of others, cash plan, catalogue cost, suppliers) are refused with a sentence. Another branch and an unknown name get the same answer. Until all readers are covered the feature stays closed as today.
**State (1 January 2027).** Slices 1–4 are on main (#725), feature closed, no version bump: 27 of the 78 written tools can open for a limited administrator (9 cards, 18 readers), 51 stay closed; the card's branch is asked again at open, confirm,
undo and read; the chat history is keyed by the scope. The findings of two independent security readings are closed, and today's users get byte-identical answers.
**Before opening.** (1) Open the closed cards one by one: preview, confirm, undo and a difference test for each, and a gate for `src/server/actions/assistant-ops.ts`. (2) Separate gates for voice, MCP, suggestions and standing
permissions; the voice readers do not narrow their output yet. (3) An administrator demoted to manager keeps the old chat on the device: give managers a scope signature too (empties every manager's chat once).
(4) Owner: catalogue cost in the waste and stock answers, staff cards (both closed by default). (5) Settings › AsilPOS shows the business-wide count of unsigned requests to a limited administrator; draw Waste and Stock on
hand as one. (6) A real model, a real browser, a Vercel preview. Known limits: a person named nowhere in the branch ("Berk 5000"), shared records (app orders, unit approvals, catalogue price, Sold out).
**Slices (planned 31 December), closed until slice 6.**
1. A mandatory `kapsam` field on every tool, for cards derived from `KAPSAMLI_EYLEMLER`; a table test. No behaviour change.
2. Core: the scope also comes from the request holder, not only from the cookie; `=== ALL_BRANCHES` lines in the readers learn the cluster token (a cluster must add its branches up, not read the first one).
3. Readers. 4. A separate fixed prompt and tool schema without branch names (as `MANAGER_PROMPT`); the primary admin's prompt stays byte-identical.
5. Nine cards: waste, count, goods in, the four shift cards, cash out, expense. The scope is read again at confirm, undo and reading back.
6. Independent security review, then the written channel opens. 7. MCP. 8. Voice.
Closed in the first version: all business-wide tools, reminders, invoices, staff cards, multi-step plan, memory, suggestions, the two guides.
**Tests first.** Every tool × person × way of asking, with the seed of `tests/helpers/panel-supurmesi.ts`: no trace of another branch, and a difference test (change the other branch's rows, the answer stays byte-identical); totals of two branches; a tool without a scope fails the test; scope narrowed while a card is open. No migration.
**Default until the owner says otherwise:** the assistant never tells a person's wage to a limited administrator.

## 2. With the owner (sahibin kararları)

Security questions are not listed here (public repository); the owner is asked in the conversation.


- İki deponun çalışma kurallarına (AGENTS.md) eklenmesi beklenen cümleleri onaylamanız gerekir.
- İşi bitmiş eski uzak dalların silinmesine izin verip vermediğiniz.
- Hangi yöneticinin hangi şubeleri göreceği, bildirimlerin kime gideceği ve Uzaktan üyelerinin şubeleri.
- Kasanın sesli asistanı için hesap anahtarları, kurulum betiğinin çalıştırılması ve metin izni; bas-konuş, telaffuz ve asistanın kasa farkı ile yazarkasa araçları bunu bekliyor.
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
- Satışlar'daki "Satır ekle" kalsın mı, kalkacak mı.
- Yeni şube açma sihirbazındaki sorular ve programın başka işletmelere satış modeli.
- Ürün resimlerinin nerede saklanacağı, sistemin dışarıdan izlenmesi ve barındırma harcamasına sınır konması.
- Fotoğraf okumayı denemek için gerçek Z raporu ve fiş fotoğrafları.
- Uygulamanın telefondaki simgesi ve bekleyen tasarım kusurlarına birlikte bakılması.
- Mağazada metreyle ya da kiloyla satış yapılacak mı.

## 3. Outside (dışta)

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
