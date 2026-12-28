# Counts to sections: contract (T39)

# Contract: named sections in the shop, and adding up the earlier counts

Base 6583e2141 (panel 0.186.0), work folder `/home/user/wt/sayim-topla`; till read at 0.132.0 (`/home/user/wt/kasa-mal`). No repository file was changed.
"Shop" = Mağaza (`depo_id` null), "place" = the shop or one stockroom, "section" = bölüm. Screen texts are Turkish; the English twin goes into the same `katalog(...)`.
[read] = seen in the code, [run] = I ran it, [decide] = my choice. Checked pure code: `topla-dogrula/`
(`yer-toplami.ts` 222 lines, `ornekler.ts` 71 examples, `sim-son.ts`, `sim-karsilastir.ts`). It is not wired into the panel, no database or screen test exists yet.
**[inceleme]** = changed by the review of 27 December. Its independent simulation (real shelves, the till's own functions) is in `inceleme-topla-0/` (`dunya.ts`, `a.ts`, `b.ts`).

**What the review changed:** (1) a count that did not find a product now says so (§ 3.3): without it 2 to 5 % of the sums were wrong and not listed. (2) Same name twice, product missing in the newer count: the older
amount stays and is listed. (3) New `emin` and three doubt signs. (4) No new scan field (§ 2.3): the planned one would have lost scans on the previous panel version. (5) Fewer refusals for open goods documents (§ 5.1).
(6) Cut: the second hint of § 2.1, a second confirmation window, the `ret` rule. (7) Measured numbers replaced, more places in § 1.3, honest limits in § 3.2 and § 5.3. (8) One preview text stated an assumption as a fact (§ 4.3, goods received in between).

## 0. Decisions in one screen

1. **Answer to the owner's question:** the till sees 4. A later full count of the same place replaces the earlier one. Nothing he counted is lost: every old row
   still has the counted amount, its time and what the till expected at that moment. That is enough to compute 9.
2. **Shop sections = the existing table with `depo_id` null.** No pseudo stockroom, no second table. One migration (0163), only relaxing. No change in the till.
3. **Part A reuses the section count as it is** (document, rows, till answer, approval, ledger). Only the formula differs for the shop: today's formula was made for a
   stockroom, where goods move with a section. In the shop every sale and receipt has none, and it then invents differences (§ 3.2, measured). Stockrooms keep today's formula.
4. **The shop's rule is the owner's own:** total = last count of every section, plus or minus what moved since. One pure module `yer-toplami.ts` serves Part A and Part B.
5. **Part B writes one new section count document** whose rows are computed from the chosen old counts. It goes through the till's normal answer and approval. Old documents are only read.
6. **One confirmation:** the person confirms the differences in the preview; when the till has answered, the panel approves in that person's name, in the same transaction, if nothing changed.
7. **Doubt:** a sale between two counts cannot be assigned to a section. Default, always shown: the lower total. The product is listed with "en az … en çok …". **[inceleme]** This is true also for a product found
   in one section only: the piece sold in between may have stood where it was not found any more.

## 1. Data

### 1.1 Migration 0163 (generator; schema `src/server/db/schema/perakende.ts`)

| Change | Why |
| --- | --- |
| `magaza_depo_bolumleri.depo_id`: drop `not null` | null = section of the shop. `branch_id` stays required |
| new unique index `magaza_depo_bolumleri_magaza_ad_uq` on `(branch_id, lower(ad)) where depo_id is null` | `magaza_depo_bolumleri_ad_uq (depo_id, lower(ad))` treats nulls as different |
| check `magaza_stok_belgeleri_sayim_bolumleri_ck`: drop the part `depo_id is not null` | a section count of the shop. `tur='sayim' and kapsam='bolum'` and "is an object" stay |

`magaza_stok_belgeleri_bolum_ck` stays (goods documents of the shop never carry a section). No data is written. Test like `tests/magaza-depo-bolumleri-goc-db.test.ts`:
only these statements, all rows byte-identical before and after, second run does nothing.

**Additive JSON, no migration.** `bolum_hesabi.yer` (inputs, § 3.1). `sayim_bolumleri.toplanan: [{belge, bolum}]`, `.onay: {kisi, ad, an, ozet, kez}`, `.yoksay?: number[]` (Part B only).

**Compatible with the previous panel version:** it asks for sections with `depo_id = n` / `in (…)`, which never matches null [read]. **[inceleme]** Two readers do not filter (`bolumSayilari`, `tasimaDepolari` in `depo-bolumu.ts`); they get a group "null"
that nothing looks up: harmless [read].
**Rollback:** first finish and apply, or cancel, an open shop section count or sum document. The old version would read it as a category count and could write one section's amount as the
whole shop. Applied documents, ledger rows and names can stay. Same warning as the row "Paneli önceki sürüme döndürme" in KALANLAR.md (main session adds it).

**Lists:** no new table, so backup (`src/server/backup/core.ts`), export (`src/lib/sube-disa-aktarma.ts`) and branch delete (`src/server/sube-kalici-silme.ts`) need no new entry; all go by
`branch_id` [read]. Add one shop section with ledger rows to the test data of these three tests.

### 1.2 What the ledger means in the shop

`magaza_stok_bolum_hareketleri` is the same table. In a stockroom Σ ledger = what is in the section now. In the shop **Σ ledger = what the last count found in the section.**

| Event in the shop | Till total | Section ledger | Shown as |
| --- | --- | --- | --- |
| Sale | − | nothing | "Sayımdan sonra N adet çıktı, hangi bölümden olduğu bilinmiyor" |
| Return, cancelled sale | + | nothing | reduces the line above, or "N adet henüz bir bölümde sayılmadı" |
| Goods receipt, transfer into the shop | + | nothing | "N adet henüz bir bölümde sayılmadı" |
| Stock exit, transfer to a stockroom | − | nothing (the stockroom side as today) | like a sale |
| Section count, Part B document | corrected | the counted sections get what was found, at time T | the sections |
| Full or category count with sections scanned | corrected | all sections = scans, unseen ones 0 | the sections |
| Full or category count without sections | corrected | unchanged; a product in exactly one section takes the shortage (today's rule) | sections and the difference |
| Section archived | nothing | its amounts are written off (`islem_id`) | "henüz bir bölümde sayılmadı" |

Shop amount = till total − Σ stockrooms, as today. **Open amount = shop amount − Σ ledger**, never stored, never called "Bölümsüz" in the shop:
- open < 0, product in exactly one section: show the section already reduced: "Kasa arkası 3 (sayımda 5, sonra 2 adet çıktı)";
- open < 0, several sections: the sentence with "hangi bölümden olduğu bilinmiyor"; open > 0: "N adet henüz bir bölümde sayılmadı".
The till's summary is as old as its last message; keep the existing "Son: …" date next to it.

### 1.3 Reading and writing: `yer: number | null`

Every section function takes `yer` (null = shop) instead of `depoId: number`; compare with `is not distinct from`, never `=` or `inArray` alone. Places that must change [read]:
- `src/server/perakende/depo-bolumu.ts`: `depolarinBolumleri`, `bolumBakiyeleri`, `belgeBolumOzeti`, `okutmaBolumleri`, `secilenBolum`, `depoBolumleriniListele`, `bolumSecenekleri`, `bolumKaydet`,
  `bolumleriEkle`, `bolumuKilitle`, `bolumArsivle`, `bolumGeriAl`, `belgeBolumleriniIsle` (its query `inArray(depoId)`), `bolumlereAyir` (returns early when both places are null).
- `src/server/perakende/bolum-sayimi.ts`: `BolumluBelge` and line 86 `bolumSayimiMi` (drop the depot condition), `etkiler` (three comparisons), `urunHareketleri`, `secilenBolumler`,
  `bolumSayimiHareketleri`, `bolumSayimininYerleri`, `sayilanBolumleriOku`.
- `src/server/perakende/stok-belgesi.ts`: `belgeAc` (section names are checked only when `depo !== null`), `okutmaBolumuDegistir` (line 1402), `belgeninBolumleri`, `belgeleriListele`.
- `raf-yeri.ts` archived-section filter `t.depo_id = r.depo_id` (line 86); `raf-notlari.ts` line 220; `bolumAdiniTasi` (`raf-kaydi.ts` 113); `ozetYeri`, `urunDagilimi`, `kartYerleri`.
- **[inceleme]** Also readers of sections, missing in the first list: `bolumSayilari`, `tasimaDepolari` (must skip the shop: no move screen), `ic-depo.ts` 148, 177 and 180, `urun-bul.ts` 83 and 84, `sayilmayan-satir.ts` 240
  (`kismiSayimlar` returns nothing for the shop: forgotten-row hints would treat a section count as a full one), `stok-belgesi.ts` 2718 (goods documents of a stockroom: leave) and 3082 (`bosalacakBolumlerOf`), `bolum-sayimi.ts` 115, 378,
  652, 760, 817, 965, 1001, 1029. `tam-sayim.ts` (`bakilir`) stays for stockrooms only. The handover of training counts (`devriIsle`) must take the shop's section counts too.
- `src/lib/perakende/depo-bolumu.ts` `okutmaDeposu` returns null for "no sections" and also serves goods documents: leave it, add `sayimYeri(b): {yer: number | null} | null` for `tur = 'sayim'` only.
  Goods documents of the shop keep writing and asking nothing.

Gate: `yazimKapisi`/`subeyiKilitle` require the stockroom feature (icdepo). For `yer = null` use the `stok` gate only (A1). Stockrooms keep both.
Lock of a place: stockroom = its row `for update`; shop = `pg_advisory_xact_lock(4604, hashtext(sube))` (4601 to 4603 are taken [read]), at the same position in the order (§ 5.1).

**Trap [read]:** in rows of section counts the column `beklenen` is `sayilan − fark`, not the till's figure. The till's figure is always
`coalesce((bolum_hesabi->>'duzeltilen')::int, (bolum_hesabi->>'beklenen')::int, beklenen)`, the expression `onay-noktalari.ts` line 46 already uses. Put it in one shared `kasaBekledi`.
**[inceleme]** A row with `fark` null and `beklenen <> sayilan` was taken out of its count (`tam-sayim.ts`): fark 0 (the same line excludes it).

## 2. Part A: screens

Permissions: add a name, restore an archived name by typing it, open and count = `stok.say`. Rename, archive, sections page = `stok.onay`. Reason: a new name changes no stock and the
counter must not stop; renaming changes what others see. New rows in `src/lib/perakende/magaza-yetkileri.ts`: page `/panel/magaza/bolumler` (`stok.onay`), action "yeni bölüm adı eklemek" (`stok.say`).

### 2.1 Opening a count (`sayim/yeni`, `sayim-ac-formu.tsx`)

1. Place, only if the shop has stockrooms (default Mağaza, as today).
2. Kind: **Bölüm sayımı · Tam sayım · Kategori**. "Bölüm sayımı" is preselected when the place has an active section, otherwise "Tam sayım" as today.
   It is now offered in every store with stock, also without any section and without icdepo (A1, A3).
   A store that never uses sections sees exactly three new things: this option, the A8 hint, and from two applied counts on the button "Sayımları topla" (`stok.onay`). Its data, calculation and till
   messages stay byte-identical; cafés see nothing.
3. Under it the rule in one sentence (A2): **"Aynı adlı bölümü yeniden saymak yalnız o bölümün adedini değiştirir, yeni adlı bölüm toplama eklenir, saymadıklarınız olduğu gibi kalır"**.
4. Sections as buttons (at least 56 px, several can be on): name, below it "Son sayım: 24 Ara" or "Hiç sayılmadı". Never an amount. Order: the last 3 used on this device
   (`sonBolumleriOku`), then never counted, then oldest count first. Search field above 12.
5. First tile: **"+ Yeni bölüm"** (§ 2.2). With no section yet it is open at once: "Bu mağazada henüz bölüm yok. Saydığınız yere bir ad verin: Koridor 1, Kasa arkası".
6. "Sayımı başlat". One section chosen = every scan goes there (`varsayilan`, as today). `?depo=magaza&bolum=12` preselects; `bolumSayimiYolu(depo: number | null, …)`.

One hint, one sentence with one button, never blocking:
- **A8**, "Tam sayım" chosen and the place has an approved or applied full count of the last 14 days [decide]: "Mağaza 26 Aralık'ta tam sayıldı (#5): yeni tam sayım onun yerine geçer, toplanmaz.
  Bir kısmını sayacaksanız bölüm sayımını seçin" · [Bölüm sayımına geç].
- **[inceleme]** The second hint ("önce onları toplayın") is cut: nobody asked for it, and a section count made before the sum still adds up correctly (B32).

### 2.2 "Yeni bölüm", one component for form, count and camera window (`src/components/magaza/yeni-bolum.tsx`)

Field "Bölümün adı", buttons **"Ekle ve seç"** and "Vazgeç", below it at most 6 names "Önceki raf notlarından" (query of `rafNotuOnerileri` by place instead of by document).
Pure rule `bolumAdiKarari(yazilan, bolumler, taniyor)` in `src/lib/perakende/bolum-adi.ts`, first match wins:

| Typed name | Result |
| --- | --- |
| empty, over 40 characters, "Bölümsüz" and its reserved twins | the existing error |
| only digits (spaces and dashes ignored) and 6 or more, or a code the catalogue knows | "Bu bir barkoda benziyor. Bölümün adını yazın" |
| same as an active section (`depoAdlariAyni`: "KORİDOR 1", " koridor  1") | that section is selected: "“Koridor 1” zaten var, seçildi" |
| same as an archived section | "“Koridor 1” arşivde. Geri alıp seçelim mi?" · [Geri al ve seç] · [Vazgeç] |
| very similar (`rafAnahtari` equal, name not: R1 and R-1) | "Bunu mu demek istediniz: “R-1”?" · [Evet, “R-1”] · [Hayır, “R1” ayrı bölüm] |
| otherwise | created, selected, tappable at once |

The server applies the same rule again under the lock: `bolumBulYaDaEkle(tx, kisi, subeId, yer, ad)` finds, restores or creates, and is idempotent by name; the unique index is the last guard.
History: "Bölüm eklendi", "Bölüm arşivden geri alındı".

### 2.3 While counting (`sayim-ekrani.tsx`, `bolum-secici.tsx`)

- The bar with the current section stays at the top (exists). Tap = list; first entry "+ Yeni bölüm". The dark list in the camera window gets the same entry.
- "Ekle ve seç" makes the name the current section **on the device at once**, before the server answers. The next scan goes there.
- **[inceleme]** Every scan carries its section by itself, **without a new field**: until the device knows the number it sends `bolum: "Koridor 1"` with `bolumId: null`. No device sends this pair today [read]: "Bölümsüz" is null
  and null, a chosen section has name and number, a shelf note has no `bolumId`. Server rule in `olaylariYazIslemde`, only for `tur = 'sayim'` and scans without `geriAlinan`: `bolumId === null` and a non-empty `bolum` = the name of a section just made on the device →
  find, restore or create it, add it to the section count. The same name from two phones gives one section. `bolumId` must be sent as null, never left out (left out = the default section = the wrong one).
  Undo and amount corrections take the section from the scan they belong to, on the server [read]: nothing to copy, and an undone shelf note must not become a section (hence without `geriAlinan`). Scans from a file and from the till have no `bolumId` [read].
- Why no new field: `okutmaSemasi` is `.strict()`. A panel server of the previous version answers 400 to an unknown field, and `sayim-kuyruk.ts` then puts the whole batch (up to 200 scans) aside as rejected.
- Online, action `magazaBolumuEkle(sube, yer, ad, belge?)` runs at once so other devices see the name; offline the name in the scans does it later. Order and repetition do not matter.
- Reload while offline: the pending name is kept in `asilpos.sayim.yeni-bolum:<belge>` next to the existing `bolum-id` key.
- The previous panel version keeps such a scan with its text name and without a section; "Bitir" then asks for the section (existing). If creation is impossible (200 sections) the same happens.
  A scan that arrives after the count was closed never creates a section.
- **While the name field is open** a scan is refused with the error sound: "Yazılmadı: önce yeni bölümün adını kaydedin" (existing `almaz`), the camera waits (existing `kameraBekler`).
  Nothing enters the old section or the field. Refused aloud, as today when no section is chosen, because nobody can know which section was meant.
  **[inceleme]** From "Ekle ve seç" on nothing is refused, also while the name is being saved or the connection is gone.
- **Handheld [read]:** inside an element with `data-barkod-yok` the scanner's text is typed into the field. The list, the form's place select and the sections page carry this attribute, so the name field
  must stand outside it. The digit rule of § 2.2 is the second guard.
- Full count in a shop with sections: same bar and list (as stockrooms today). Without sections: the shelf note box stays, next to it "Yeni bölüm"; the first name switches the screen to sections.
- `stok.onay` sees a pencil next to each name: inline rename, same action as § 2.4.

### 2.4 Sections page of the shop: `/panel/magaza/bolumler` (`stok.onay`, no icdepo)

Reuses `depo-bolumleri.tsx` and `bolum-toplu-ekle.tsx`. Linked from the count list ("Bölümler", once the shop has a section) and the opening form ("Bölümleri düzenle"); no new menu item [decide], only
`match` on the count's entry in `nav.ts`. (`/bolumler` and `/bolumler-arasi` do not collide: matching is by whole path part [read].)
Row: name, "Son sayım: 24 Ara · 312 ürün, 1.204 adet", "Bu bölümü say", rename, archive. Two lines below, only if not zero: "Çıkan, bölümü bilinmeyen: 3 ürün, 5 adet" and
"Henüz bir bölümde sayılmayan: 12 ürün, 40 adet". No move screen for the shop.
- Rename: existing `bolumKaydet` (`depoAdlariAyni`, refused if the name exists: "Bu mağazada bu adla bölüm var"). Everything reads the name by number, so it changes everywhere; history and the old
  scans keep the old text; `bolumAdiniTasi` and `rafIsaretiniOynat` update the shelf text the till shows.
- Archive: allowed with recorded amounts, because sales never empty a shop section. Confirmation: "“Kasa arkası” arşivlensin mi? Kayıtlı 120 adet “henüz bir bölümde sayılmadı” olur; stok değişmez".
  Refused while an open count uses the section (as today). Stockrooms keep "önce boşaltın".
- **[inceleme]** "Henüz bir bölümde sayılmayan" opens the list of these products. It is the only place where a product shows that the till still has but nobody finds (§ 3.2).

### 2.5 Finish and approval (`bolum-onay-paneli.tsx`)

Finish is unchanged, also for several phones. For the shop the texts say "mağaza" instead of "depo", and:
- totals: "Fazla", "Eksik", "Bölümü bilinmeyen çıkış", "Henüz bir bölümde sayılmayan";
- question 1, only for the part the sales do not explain: "3 adet bulunamadı ve satışlar bunu açıklamıyor" · [Eksik say] · [Başka yerde olabilir, toplam değişmesin] · [Bu bölümün eski adedi kalsın]
  (existing answers `sifirla`, `bolumsuz`, `birak`);
- question 2 (`kalan`): "10 adet hiçbir bölümde bulunamadı" · [Eksik say] · [Beklesin]. In the shop it depends on the row (`eksikSorulur`), so `BolumOnayi.tamami` is sent as true for the shop;
- "sayarken satıldı" rows: "Sayılırken satıldı: eksik şimdi düşülmedi, sıradaki sayım kesinleştirir" (`hareket`, § 3.1).

### 2.6 Where sections show afterwards

"Ürün bul", product card and "Stok özeti" (list, section filter) show for the shop "Mağaza 7 · 1. bölüm 5 · 2. bölüm 4" plus the sentence of § 1.2. Hide the shop's shelf line when a named section is
shown (it repeats the names). `EksiBolumsuzNotu` links to the stockroom move screen: the shop gets its own sentence without a link. Who may see amounts stays as today.

## 3. Calculation

### 3.1 Times and movements of one product in a shop count

| Name | Definition |
| --- | --- |
| T | its first live scan in the sections of this count (min `zaman`); scanned nowhere: `bitti_at`. Sent to the till as first scan. (Stockrooms keep `sayimAni`.) |
| son | its last live scan; `bitti_at` if a counted section has it recorded but it was not found there. Sent as last scan, so the till's "hareket gördü" covers the whole search |
| E | the till's expected amount at T: its answer. Contains sales at the moment the order closed and goods documents at their approval, all with time ≤ T |
| kitap, T0 | the till's amount right after the last applied, real count of the product in this place (`kasaBekledi + fark`, § 1.3) and that row's time (`ilk_okutma`, for "Sıfırla" rows `bitti_at`); never counted: null. Order: time, `uygulandi_at`, id. Not `ret`, `uygulanmadi`, `kasada_yok`, training |
| giris, cikis | applied goods documents of the place with time in (T0, T]: receipts and transfers in, exits and transfers out |
| kasa | E − kitap − giris + cikis, what the till moved by itself: minus = sold, plus = returned. Never counted: E − Σ ledger |
| açık | list `[time, amount]`. Plus: came in, not found in any section yet. Minus: went out, section unknown. The time means "at the latest then" |
| gezildi | the earliest "last walk" among the active sections that are not in this count; all of them are in it: T; one was never walked: absent. **[inceleme]** The time of a walk is the start of that section's count (its first scan), not its end. In a sum document it is the start of the chosen count that became the section |
| hareket | the till reports movement and the row has two or more sections |
| adsiz | an applied goods document with time after T and up to its first scan in the last counted section (today's answer "baştan sayılır" stays) |
| adsizBastan | an applied goods document between the first scan of the count and its end |

State of a product (`YerDurumu`): `{kitap, bolumler: [id, adet, an][], acik}` with kitap = Σ sections + Σ açık. The next count derives it from the last row: section count or sum document →
`yerSonrasi(h, kitap)`; full or category count → sections from the ledger at T, the rest one açık entry at its time. **Section amounts are always read from the ledger**; if it differs (archived
section), the difference becomes an açık entry. Only the inputs are stored (`bolum_hesabi.yer = {durum, giris, cikis, gezildi?, hareket?, toplama?}`), the result is always computed, as today.

### 3.2 One count in the shop: `yerAdimi` (module `yer-toplami.ts`)

1. Add kasa, giris and cikis of the window to açık. 2. d = Σ (found − recorded) over the counted sections.
3. d > 0: first taken from açık plus (received goods, found now). The rest is a real surplus.
4. d < 0: first explained by açık minus that is newer than these sections' last count. The rest is "bulunamadı" (question 1). With `hareket` nothing is asked and nothing is deducted: the
   missing piece may be the one sold while counting. It stays as +açık and the next count of either section settles it.
5. The total is never below what was just counted.
6. If every section holding the product was counted after an exit, that exit is already inside the counts and disappears.
7. D = Σ sections + Σ açık − E. It goes to the till, the new total is E + D.

Wiring: `BolumHesabi.yer?` optional; in `bolumSonucu`, after the checks `disarida` and `beklenen === null`: `if (h.yer) return yerSonucu(h, cevap, bosSonuc)`. Copy the module, its import becomes
type-only from `./bolum-sayimi`. In the shop `mal` = scanned amount (T is before every scan) and `bolumUygula` gets only counts and archive rows as movements, because sales and goods never touched the ledger.
Rows for products found in no section are added only when all active sections are in the same count (`tamamiMi`, as today).
**[inceleme]** **Limit, must be said in the help:** a product that stands in no section any more, but which the till still has, is never brought to 0 by counting the sections one by one. It stays in "Henüz bir bölümde sayılmayan" (§ 2.4).
It is cleared by one section count with all sections in it (question 2) or by a full count with "Sıfırla".

- **One section:** T is the scan, E already contains earlier sales; a later sale is subtracted by the till itself.
- **Several sections while sales go on:** a sale after T is not in E, the till subtracts it. A18 shows the held back piece.
- **Several phones:** the server joins the scans; T is the earliest over all phones, `son` the latest. No other rule.

**[inceleme]** Second, independent check (21,000 random products, 184,000 counts, till's own code): with sales, receipts and transfers no correct stock was made wrong (0.0 %), unmarked wrong amounts 0.0 to 0.2 %. With returns 1.2 to 1.3 % of
the counts change a correct stock, with losses and moved goods 1.4 to 1.9 %, with 15 minutes between shelf and till 0.4 to 0.6 %. After one quiet round over all sections almost only the products of the limit above remain wrong.

Why not today's formula in the shop, both on the same random stores, 350,000 to 430,000 counts per line, person always answers "eksik say" [run, `sim-karsilastir.ts`]:

| Movements | mean error in pieces, today → new | counts that change a correct stock, today → new |
| --- | --- | --- |
| one section per count: sales only | 0.00 → 0.00 | 0.0 % → 0.0 % |
| sales and goods receipts | 0.69 → 0.00 | 16.8 % → 0.0 % |
| sales, receipts, returns | 0.56 → 0.07 | 16.4 % → 2.6 % |
| two sections, sales in between, receipts | 0.42 → 0.00 | 22.0 % → 0.0 % |
| two sections, sales in between, receipts, returns | 0.34 → 0.04 | 17.6 % → 1.1 % |
| with real losses, one / two sections | 0.74 → 0.46 / 0.38 → 0.18 | not measurable |

### 3.3 Part B: `toplamaHesabi(olaylar, sonDuzeltme)`

Per product of the chosen counts: all applied real count rows of the place and the chosen counts, by time. One event = `{an, beklenen: kasaBekledi, fark, giris, cikis, duzeltme, bulunan, supheli?}`;
`fark` = the correction the till really wrote (0 for `uygulanmadi` and never applied counts, −beklenen for "Sıfırla"); giris and cikis since the previous event.

| Row | What it says |
| --- | --- |
| chosen count, product counted | its section = `sayilan` |
| **[inceleme]** chosen count, product in its scope but not scanned | **its section = 0**, at `bitti_at`. The till reported every such product with what it expected then: row with `sayilmadi`; no such row = it expected 0 (or did not know the product yet, the same 0). "Sıfırla" or "Değiştirme" only decides `fark` (−beklenen or 0) |
| **[inceleme]** the same, but an earlier chosen count of the **same name** found it and the answer was "Değiştirme" | `bulunan: null, supheli`: the older amount stays and the product is listed. (The person said "do not change"; the second count may have covered only a part) |
| "yok say" count, earlier sum document | `bulunan: null`: only the till's figures |
| applied section count | its sections, with the stored answers |
| full count whose scans already carry sections | `yerlesim`: the state starts again there |

**[inceleme]** The second line is the most important one. The first version of this contract used it only for "Sıfırla" and only if the section already held the product. Towel 7 in the first count, not found in the second, one sold in between: it said
"6, certain", but the second section may have held one piece that was sold (B38: 6, at most 7). A category count says 0 only for `kapsam_urunler`. A `ret` row exists only in section counts [read, `bolum-sayimi.ts` 930]; met in a
chosen count anyway: product not added, listed.

Goods that were in the place before the first chosen count and were not counted by it are dropped (that count said what was there). Result: `D = Σ sections + Σ açık − kitap`.
**D does not contain today's stock.** So sales after the last count are neither lost nor counted twice, and the corrections the counts made cancel out. The till adds D to what it has at that moment.
**Default for doubt = the lower total:** every sale between the counts is deducted once, goods received between them are taken as part of the later count as far as they were found there.
`enCok` is the same walk with the opposite assumption. Example B3: written 8, possible 9.

**[inceleme]** **`emin`** (new result, decides what is listed): `fark = enCok` and no event is `supheli`. `supheli` = the scanned row has `hareket_gordu`; or a goods document of the place was approved between the first scan of the count and its end; or a goods
document approved before the count's time was applied by the till only after the count's answer; or the same-name line above.

**[inceleme]** Measured by the independent simulation, 20,000 random stores per line, "wrong and not listed" is the error that must not happen:

| Movements between the counts | first version | corrected |
| --- | --- | --- |
| none | 0.0 % | 0.0 % |
| sales; the same with "Sıfırla", with cancelled counts, with one area counted twice (whole or partly) | 2.3 to 2.5 % | 0.0 % |
| receipts and transfers, no sale | 1.8 % | 0.0 % |
| sales, receipts, transfers | 3.5 % | 0.0 % |
| a product scanned in two passes | 2.7 % | 0.1 % |
| returns too (few / many) | 4.1 / 3.8 % | 0.4 / 0.9 % |
| 15 minutes from shelf to till / goods shelved up to 60 minutes before or after approval | 3.1 / 4.0 % | 0.2 / 0.1 % |
| real losses / goods moved to another section | 4.7 / 3.6 % | 1.7 / 1.0 % |
| realistic speed, everything / only movements the documents show | 3.3 / 1.4 % | 1.1 / 0.0 % |

What remains cannot be seen in any document (§ 5.3). Written total exactly right at realistic speed: 93 %. Price of the honesty: 27 % of the products are listed there instead of 8 %. Of these, half stood in one section only, and what is written is
right for 86 %; of the others for 69 %. That is why the preview shows two groups (§ 4.3). In a shop that was closed between the counts nothing is listed.
Also run again with the corrected module (`sim-son.ts`, about 58,000 stores): a second sum with the same counts always writes 0, also after later section counts; one quiet round of section counts afterwards corrected every product, except where goods
were lost in between (3 % still wrong).

**Not added, listed with the reason, stock unchanged:** unknown barcode; not in the till or no till answer; metre or kilo; shared code (`ortakKodlular`); E + D below 0; order of the product's counts by time
differs from the order of the documents; in a stockroom: sections that already hold goods from receipts or moves. Archived products are added like others (their stock is real). Products in no chosen count (found nowhere, or nothing but zeros): untouched, the function returns null.
**[inceleme]** If such a product had an amount in the previous sum (its count was unticked now), it is listed: "Seçilen sayımlarda yok; önceki toplamadaki adedi duruyor".

### 3.4 Part B, the ways compared

| Way | Right total? | Verdict |
| --- | --- | --- |
| 1. Own section count document, rows from the chosen counts, normal till answer | yes, also with sales going on | **chosen**: same check, history, cancel, ledger as every count |
| 2. Write the old scans into the open count | no: the till compares at the oldest scan. Towel 5 and 4, no sale: at #4's scan it expected 5 (its correction carries that time), so 9 − 5 = +4; but #5's −1 came later: 4 + 4 = 8, not 9 | rejected |
| 3. Only sort into sections and write a receipt/exit for the difference | yes | rejected: looks like goods bought, two documents (plus and minus), nobody checks that the stock is still the one seen |

Within way 1: (a) the person approves again after the till answered: two visits, up to 20 minutes apart; kept as fallback. **(b) approval given in the preview, chosen.** (c) sent as already approved with an old
time: rejected, the till compares its own expected amount at that time and a small clock difference refuses the whole document.

### 3.5 Worked examples, all checked by `ornekler.ts` (these become the unit tests)

A: "sections before | till's expected E | counted | D → new total". "belge" = goods document the panel knows. Section numbers 1, 2, 3; "yok" = not found.

| No | Case | Before | E | Counted | D → new total |
| --- | --- | --- | --- | --- | --- |
| A1 | İlk bölüm; kasada 0; 1'de 5 | – | 0 | 1:5 | +5 → 5; bölümler 5 |
| A2 | İkinci bölüm; 2'de 4 | 1:5 | 5 | 2:4 | +4 → 9; bölümler 5+4 |
| A3 | 1 yeniden sayıldı, 6 | 1:5 2:4 | 9 | 1:6 | +1 → 10; bölümler 6+4 |
| A4 | 2 satıldı; 1'de 3 | 1:5 2:4 | 7 | 1:3 | 0 → 7; bölümler 3+4 |
| A5 | 2 satıldı; 1'de 5 (öbüründen satılmış) | 1:5 2:4 | 7 | 1:5 | 0 → 7; bölümler 5+4, bölümsüz −2 |
| A6 | 2 satıldı; 1'de 2 (1 eksik) | 1:5 2:4 | 7 | 1:2 | −1 → 6; bölümler 2+4 |
| A7 | A5'in devamı: 2'de 2 | 1:5 2:4 açık −2 | 7 | 2:2 | 0 → 7; bölümler 5+2 |
| A8 | 1 iade geldi; 1'de 6 | 1:5 2:4 | 10 | 1:6 | 0 → 10; bölümler 6+4 |
| A9 | 10 mal kabul; 2'de 14 | 1:5 2:4 | 19 (belge +10) | 2:14 | 0 → 19; bölümler 5+14 |
| A10 | 10 mal kabul; 2'de 4 | 1:5 2:4 | 19 (belge +10) | 2:4 | 0 → 19; bölümler 5+4, bölümsüz 10 |
| A11 | 10 geldi, 4 satıldı; 1'de 14 | 1:5 2:4 | 15 (belge +10) | 1:14 | 0 → 15; bölümler 14+4, bölümsüz −3 |
| A12 | 3'ü depoya transfer; 1'de 5 | 1:5 2:4 | 6 (belge −3) | 1:5 | 0 → 6; bölümler 5+4, bölümsüz −3 |
| A13 | 2 satıldı; yeni bölüm 3'te 3 | 1:5 2:4 | 7 | 3:3 | +3 → 10; bölümler 5+4+3, bölümsüz −2 |
| A14 | 5'i de satıldı; 1'de yok | 1:5 | 0 | 1:yok | 0 → 0; bölümler 0 |
| A15 | 2 satıldı; 1'de yok | 1:5 | 3 | 1:yok | soru: 3 bulunamadı |
| A15b | A15, yanıt "eksik say" | 1:5 | 3 | 1:yok | −3 → 0; bölümler 0 |
| A16 | Tek sayımda iki bölüm: 5 ve 4 | – | 0 | 1:5 2:4 | +9 → 9; bölümler 5+4 |
| A17 | İki bölüm; arada 1'den 1 satıldı: 5 ve 4 | 1:5 2:4 | 9, hareketli | 1:5 2:4 | 0 → 9; bölümler 5+4 |
| A18 | İki bölüm; arada 2'den 1 satıldı: 5 ve 3 | 1:5 2:4 | 9, hareketli | 1:5 2:3 | 0 → 9; bölümler 5+3, bölümsüz 1 |
| A19 | A18, arada satış olmasaydı | 1:5 2:4 | 9 | 1:5 2:3 | −1 → 8; bölümler 5+3 |
| A20 | Eksi stok −2; 1'de 4 | – | −2 | 1:4 | +6 → 4; bölümler 4 |
| A21 | Kasada 100, hiç bölüm yok; 1'de 30 | – | 100 | 1:30 | 0 → 100; bölümler 30, bölümsüz 70 |
| A22 | A21'in devamı: 2'de 60, bütün bölümler gezildi | 1:30 açık +70 | 100 | 2:60 | 0 → 100; bölümler 30+60, bölümsüz 10, kalan sorulur |
| A22b | A22, yanıt "eksik say" | 1:30 açık +70 | 100 | 2:60 | −10 → 90; bölümler 30+60, kalan sorulur |
| A22c | Bütün bölümler tek sayımda; kasada 12, 5 ve 4 bulundu | – | 12 | 1:5 2:4 | 0 → 12; bölümler 5+4, bölümsüz 3, kalan sorulur |
| A22d | A22c, yanıt "eksik say" | – | 12 | 1:5 2:4 | −3 → 9; bölümler 5+4, kalan sorulur |
| A23 | İki bölüm sayılırken 6 mal kabul; 5 ve 10 | 1:5 2:4 | 9 | 1:5 2:10 | baştan sayılır |
| A24 | Toplanmamış eski tam sayım (4); 1'de 5 | – açık +4 | 4 | 1:5 | +1 → 5; bölümler 5 |

B: each count is "till's expected / counted", `[n]` = section n, `g` = goods document since the count before, `f` = correction written (missing: counted − expected; f0 = "Değiştirme", nothing written), "–" = figures only. Then today's stock and D → new total; sections.

| No | Case | Counts | Today | D → new total; sections |
| --- | --- | --- | --- | --- |
| B1 | Satış yok | 0/5 · 5/4 | 4 | +5 → 9; 5+4 |
| B2 | İlk sayımdan önce satış (kasa −2 bekliyordu) | −2/5 · 5/4 | 4 | +5 → 9; 5+4 |
| B3 | İki sayım arasında 1 satış | 0/5 · 4/4 | 4 | +4 → 8, en çok 9; 5+4 |
| B4 | Son sayımdan sonra 1 satış | 0/5 · 5/4 | 3 | +5 → 8; 5+4 |
| B5 | Önce, arada 1, sonra 2 satış | −1/5 · 4/4 | 2 | +4 → 6, en çok 7; 5+4 |
| B6 | Arada 1 iade | 0/5 · 6/4 | 4 | +5 → 9, en çok 10; 5+4 |
| B7 | Sonra 1 iade | 0/5 · 5/4 | 5 | +5 → 10; 5+4 |
| B8 | Arada 3 mal kabul | 0/5 · 8/4 g+3 | 4 | +5 → 9, en çok 12; 5+4 |
| B9 | Arada 100 mal kabul, ikinci bölümde 104 | 0/5 · 105/104 g+100 | 104 | +5 → 109, en çok 209; 5+104 |
| B10 | Arada 100 mal kabul, ikinci bölümde 4 | 0/5 · 105/4 g+100 | 4 | +101 → 105, en çok 109; 5+4 |
| B11 | Arada 3 mal kabul ve 2 satış | 0/5 · 6/4 g+3 | 4 | +3 → 7, en çok 12; 5+4 |
| B12 | Arada depoya 2 transfer | 0/5 · 3/4 g−2 | 4 | +3 → 7, en çok 9; 5+4 |
| B13 | Arada depodan 6 transfer | 0/5 · 11/4 g+6 | 4 | +7 → 11, en çok 15; 5+4 |
| B14 | Sonra depoya 2 transfer | 0/5 · 5/4 | 2 | +5 → 7; 5+4 |
| B15 | Aynı yer iki kez, aynı ad | [1] 0/5 · [1] 5/4 | 4 | 0 → 4; 4 |
| B16 | Aynı yer iki kez, ayrı adlar (uyarı) | 0/5 · 5/5 | 5 | +5 → 10; 5+5 |
| B17 | Ürün yalnız ilk sayımda; sonra 1 satış | 0/7 | 6 | 0 → 6; 7 |
| B18 | İkinci sayımda Sıfırla denmiş (ürün orada yok) | 0/7 · 7/0 | 0 | +7 → 7; 7 |
| B19 | B18 ve sonra 2 satış (stok −2) | 0/7 · 7/0 | −2 | +7 → 5; 7 |
| B20 | Sayım #6 kasa yanıtladıktan sonra iptal, 3 | 0/5 · 5/4 · 4/3 f0 | 4 | +8 → 12; 5+4+3 |
| B21 | #6 onaylanıp uygulandı, 3 | 0/5 · 5/4 · 4/3 | 3 | +9 → 12; 5+4+3 |
| B22 | Sonra 5 elle düzeltme; 'sayımın yerine' | 0/5 · 5/4 | 9 (düzeltme +5) | 0 → 9; 5+4 |
| B23 | Aynısı; 'gelen maldı' | 0/5 · 5/4 | 9 | +5 → 14; 5+4 |
| B24 | Bugünkü stok −2 (sonra 6 satış) | 0/5 · 5/4 | −2 | +5 → 3; 5+4 |
| B25 | Sonra 12 satış | 0/5 · 5/4 | −8 | toplanmaz (−3) |
| B26 | İkinci kez, aynı sayımlar | 0/5 · 5/4 · 4/– f+5 | 9 | 0 → 9; 5+4 |
| B27 | Sonra unutulan #2 de seçildi (3) | 0/3 · 3/5 · 5/4 · 4/– f+5 | 9 | +3 → 12; 3+5+4 |
| B28 | Sonra #4 çıkarıldı | 0/– f+5 · [2] 5/4 · 4/– f+5 | 9 | −5 → 4; 4 |
| B29 | İlk bölüm satıştan sonra yeniden sayılmış: 5, satış, 4, 5 | [1] 0/5 · [2] 4/4 · [1] 4/5 | 5 | +4 → 9; 5+4 |
| B30 | 5, 4, satış, ilk bölüm yeniden 4 | [1] 0/5 · [2] 5/4 · [1] 3/4 | 4 | +4 → 8; 4+4 |
| B31 | Aradaki #5 'yanlıştı, yok say' (9) | [1] 0/5 · 5/– f+4 · [2] 9/4 | 4 | +5 → 9; 5+4 |
| B32 | Toplamadan önce bölüm 1 sayılmış (A 24) | [1] 0/5 · [2] 5/4 · [1] 4/5 f+1 | 5 | +4 → 9; 5+4 |
| B33 | Altı sayım: 5, 4, 3, 0, 2, 6; arada 1'er satış | 0/5 · 4/4 · 3/3 · [5] 2/2 · [6] 1/6 | 5 | +10 → 15, en çok 19; 5+4+3+2+6 |
| B34 | Arada 12 satış, ikinci bölümde 4 | 0/5 · −7/4 | 4 | 0 → 4, en çok 9; 5+4 |
| B35 | Sonra bölümlü tam sayım: 6 ve 2 (yenisi geçerli) | 0/5 · 5/4 · 4/1:6 2:2 f+4 | 8 | 0 → 8; 6+2 |
| B36 | Seçilmeyen sayım 'geçerli kalsın': kullanılmaz | [1] 0/5 | 5 | 0 → 5; 5 |
| B37 **[inceleme]** | Ürün yalnız ilk yerde; ikincisinde bulunmadı, satış yok | 0/7 · 7/0 f0 | 7 | 0 → 7; 7 |
| B38 | B37, arada 1 satış (hangi yerden belli değil) | 0/7 · 6/0 f0 | 6 | 0 → 6, en çok 7; 7 |
| B39 | İlk yerde bulunmadı, arada 1 satış, ikincide 4 | 5/0 f0 · 4/4 | 4 | 0 → 4; 4 |
| B40 | B38, ikincisinde Sıfırla denmiş | 0/7 · 6/0 | 0 | +6 → 6, en çok 7; 7 |
| B41 | B1, ikinci sayım sürerken kasada hareket | 0/5 · 5/4 | 4 | +5 → 9, emin değil; 5+4 |
| B42 | Üç yer: 5, yok, 4; ikinciyle üçüncü arasında 1 satış | 0/5 · 5/0 f0 · 4/4 | 4 | +4 → 8, en çok 9; 5+4 |
| B43 | Aynı ada iki sayım, ürün yenisinde bulunmadı (eskisi kalır, listelenir) | [1] 0/7 · 7/– f0 | 7 | 0 → 7, emin değil; 7 |

Not in the table because nothing is calculated: training count, count cancelled before the till answered: not selectable. #6 open, waiting or approved: § 4.3.

## 4. The till, and the person's steps

### 4.1 Fields (`stok-kasa-cikti.ts` already writes them, no contract change)

| Field | Shop section count | Sum document |
| --- | --- | --- |
| `tur, kapsam, kapsamUrunler, acilis, depo` | `sayim, bolum, [], false`, no `depo` (stockroom: `depo`, level 3 as today) | same |
| `durum: kasada`, row `[id, barkod, sku, sayilan, ilk, son]` | scanned total, T, son (§ 3.1) | Σ sections, T, T; T = the moment of confirmation; `bitti` = T |
| till answers `[id, beklenen, fark, hareketGordu]` | only `beklenen` and `hareketGordu` are used | only `beklenen`; movement around T does not matter, nothing was counted then |
| `durum: onaylandi`, `sayilmayanlar: degistirme`, row `[id, barkod, sku, sayilan, ilk, fark]` | E + D, T, D | same |

### 4.2 Why the till accepts it [read, `server/services/stok-belgesi.ts`]

- `belgeOku` accepts `bolum` with an empty `kapsamUrunler`; without `depo` no level is required. Read at 0.132.0; older tills were not checked.
- `uygulamaKarari` recomputes E' at T and compares `sayilan − E'` with `fark`: (E + D) − E' = D exactly if E' = E. E is its own answer for the same T; sales after T do not change it.
- A document with an earlier effective time that arrives in between changes E': the till refuses the whole document (`yeniden_hesap`). It returns to `kasada`, D stays, E is asked again. After the second refusal a person decides.
- The correction is written with effective time T on top of the present balance: new = present + D. Rows with D = 0 are sent too, so that the sections are written. A product missing in the till makes only that row `urun_yok`.
- Goods documents go first (`onceki_belge`), training mode must match (`egitim_degisti`): the panel refuses both cases before (§ 5.1).

### 4.3 Part B on the screen: `/panel/magaza/sayim/topla?yer=magaza|<depo>` (`stok.onay`), button "Sayımları topla" on the count list from two countable counts of one place on

**[inceleme]** **One page, one press:** the list of counts on top, the preview under it (recalculated after a change), the button at the end. No steps to click through, no second confirmation window: the sentence stands above the button.

1. **"Hangi sayımlar toplansın?"** One line per count of the place, oldest first: tick, "Sayım #4 · 24 Ara 14:10 · 312 ürün, 1.204 adet", name field with "1. bölüm", "2. bölüm" … (`Section 1` …), saved names and shelf
   notes offered. Ticked at the start: applied full and opening counts of the last 60 days [decide], also those taken over from training. Selectable, not ticked: category counts; counts cancelled or withdrawn after the till's
   answer ("İptal edilmişti, stoğa hiç yazılmadı"). Not selectable, with the reason: training ("Deneme kipinde sayıldı"), no till answer ("Kasa yanıtlamadan kapandı: o anki stok bilinmiyor"), section counts and earlier sums.
   Stockrooms: a place choice on top; counts of two places are never in one list. **[inceleme]** The default names are given once, by the order of the lines; unticking a line does not renumber the others. The sections are made when the button is pressed;
   if the sum is cancelled afterwards, only the names stay.
2. **Questions, only when they apply, no default, "Stoğu topla" waits for them:**
   - Same area? Two ticked counts with different names, at least 10 common products and 60 % of the smaller one: "#3 ile #5'te aynı ürünler var. Aynı yer iki kez mi sayıldı?" · [Aynı yer: yenisi geçerli] (both get
     the later one's name; a product found only in the earlier one keeps its amount **[inceleme]** and is listed: "#5'te bulunmadı, #3'teki adet kaldı", B43) · [Ayrı bölümler: topla]. At most one question per count, against the most similar later one.
   - Correction receipts (`kaynak_tur = 'duzeltme'`) of a chosen product after the first chosen count: "Bu fişlerle sayımda eksik kalan mal mı girildi?" · [Evet, toplama yerine girilmişti] (B22) · [Hayır, gelen maldı] (B23).
   - An unticked applied count later than the first ticked one that contains the product: "#5 seçilmedi" · [Geçerli kalsın: ürünleri toplanmaz] · [Yanlıştı: yok say] (B31).
3. **Preview:** "640 ürün · 212 üründe stok artar (+1.043) · 3 üründe azalır (−7) · 425 aynı kalır".
   **[inceleme]** Then what `emin` does not cover, in two groups: open at once **"12 ürün birden çok bölümde bulundu ve arada satıldı ya da mal geldi: az olan yazılır. Kesin olsun isterseniz o bölümleri sonra yeniden sayın"** (Ürün · en az · en çok · neden), and
   closed, one line, **"96 ürün tek bölümde bulundu ve arada satıldı: yazılan büyük olasılıkla doğru, en çok bir iki adet fazla olabilir"** (the last words computed from the largest difference). Reasons: "Arada satıldı", "Arada mal geldi", "Sayılırken satıldı",
   "Sayım sürerken mal girdi". Neither group stops the button. Never write "kesin" for the rest: "belgelere göre tam". Then "Toplanmayan 5 ürün" with reasons, then the table: Ürün · 1. bölüm · 2. bölüm · … · Sonra çıkan/gelen · Toplam · Bugünkü stok · Fark, so that the line adds up (B4: 5 · 4 · −1 · 8 · 3 · +5). "Bugünkü stok" is the till's last summary, with its time; Fark does not
   depend on it. Goods received in between: "Arada 100 adet geldi, sonraki sayımda sayıldığı kabul edildi; ilk bölüme konduysa en çok 209". **[inceleme]** (The first text stated the assumption as a fact and hid "en çok".)
4. Above the button: "Stok bu toplama göre yazılacak. Eski sayımlar olduğu gibi durur. Kasa uygulayana kadar iptal edebilirsiniz". **"Stoğu topla"** = the one confirmation. Then the document page: "Kasaya gidiyor: kasa açıksa en geç 20 dakikada biter. Hemen olsun isterseniz
   kasada Yönetim › Stok › “Panelden belgeleri al”a iki kez, yarım dakika arayla basın". (Two automatic questions of the till, 10 minutes each: first the answer, then the approved document.)

**Document #6.** The preview works without it, the button does not, until it is out of the way (one open count per store):

| #6 is | Sentence and link |
| --- | --- |
| being counted | "Sayım #6 sürüyor. Onu bitirip onaylayın; kasa uygulayınca burada seçilir" → #6 |
| at the till | "Kasa #6'nın yanıtını hazırlıyor, birkaç dakika sonra onaylayın" |
| waiting for approval | "Sayım #6 onay bekliyor. “Değiştirme” ile onaylayın: stok kısa süre yalnız #6'yı gösterir, toplama bunu düzeltir" → #6 |
| approved | "Kasa #6'yı birazdan uygulayacak; sonra toplayın" |

Approving is the shortest way the owner already knows; cancelling #6 after the till's answer also loses nothing (B20) but is not suggested. Steps when #6 is finished: open the screen, check names, look at the preview, press once.

## 5. Safety, tests, split

### 5.1 Staleness and locks

Order everywhere: branch row → till message lock (`bildirimSirasi`) → document → place (stockroom row or 4604) → names (`adKilidi` 4602) → shelf (4603) → summary → version (4601).
- Part A: `yer` (without `hareket`, which comes with the till's answer) joins `bolumGirdisi`. If a goods document or another count is applied meanwhile, today's paths "yeniden bakın" and "yeniden kasaya gitti" work unchanged.
- Part B preview returns `ozet` = sha256 over pairs, names, answers, versions of the source documents, and `[product, sections, D]` (pattern `sayimPlanOzu` in `sayim-dosya.ts`). Confirmation recomputes under the locks; different → "Sayımlar ya
  da belgeler değişti: yeniden bakın", nothing written. Second press or two people: the first creates the document, the second meets the open count and is sent to it.
- Confirmation refuses: training mode ("Kasa deneme kipinde: sayımlar kasa gerçek kullanıma geçince toplanır"), an open count, an approved goods document of this place that the till has not applied yet, **[inceleme]** **only if it lies before the last chosen count** and contains a chosen product ("Önce #12 uygulansın": its goods may already be in the counted amount; a later one
  does not matter, D does not contain it), nothing to write ("Bu sayımlar zaten toplanmış"), more than
  12,000 rows after leaving out products with D = 0 whose sections are already right: D ≠ 0 first, "kalan 800 ürün için bir kez daha toplayın". `kasayaSigmazMi` as for other counts.
- **Approval by the till's answer:** in `kasaSonucuYaz`, after the document became `incelemede`, same transaction: `if (b.sayimBolumleri?.toplanan) await toplamayiOnayla(tx, b)`. Conditions: `onay` present; that person still active, with
  `stok.onay` and this branch; not training; recomputed D equal to the stored rows; **[inceleme]** (the condition "no waiting goods document" is cut: the till applies goods first in the same round, and a changed E' is refused by the till itself, § 4.2); fewer than two automatic approvals so far (`onay.kez`, so a clock problem cannot loop). Rows with `kasada_yok` or E + D < 0 are left out and listed. Rows are written as `bolumOnayiniHazirla` does (`fark` = D, column `beklenen` = sayilan − D, the till's figure in `bolum_hesabi`), then `onaylandiYaz` in that person's name. If one
  condition fails the document stays "İncelemede" with the reason and one button "Onayla" (fallback a).
- Sum documents have no scans. These use the stored rows instead: `satirlariKur` (would delete them), `sayimiKasayaDondur` (clear only the till's figures), `satirlarDegisti`/`hesaplariKur`, `bitisEngeli`, counts in `belgeleriListele`.
  "Saymaya devam", "Baştan say", adding sections and scans from phones or the till are refused.

### 5.2 History, undo

History: "Bölüm eklendi / adı değişti / arşive alındı", "Sayıma bölüm eklendi" (exists), "Sayımlar bölümlere ayrılıp toplandı: #1 → 1. bölüm, …", "Toplama kendiliğinden onaylandı (Ayşe, 14:02'deki onayıyla)".
Until the till applied it: "İptal" or "Geri çek" (existing), nothing was written. After that there is no undo button; say so. Correcting: run it again without the wrong count or with another name; only the difference is written (B27, B28),
or recount the section. The screen starts with the pairs of the last sum. Names can change any time.
Loss report (`kacak.ts`): +D of the sum cancels the false losses of the old counts if both are in the same month; otherwise the earlier month keeps them. One sentence in the docs.

### 5.3 What stays unknown, and how it is said

Section of a sale (§ 1.2); a sale or receipt between two counts (range). **[inceleme]** Not visible in any document, so **not listed** and only sayable in general: a sale and a return that cancel; goods lost or broken between two counts; goods moved from one
section to another between two counts (seen as missing here and surplus there); a piece taken from the shelf before the count and paid after it; goods put on the shelf before their document was approved; a product standing somewhere that was never
counted. One sentence under the preview: "Belgesi olmayan hareketleri (kaybolan, yer değiştiren, belgesi sonra girilen mal) bu hesap göremez; bölümü yeniden saymak düzeltir". Words: "bilinmiyor", "en az … en çok …", never a silent guess.

### 5.4 Tests

- Pure: `tests/yer-toplami.test.ts` (71 examples; random stores with fixed seed, small: total = Σ, no negative section, second run 0, D independent of today's stock; **[inceleme]** the small world of `dunya.ts` + `b.ts` with sales, receipts and transfers: no wrong product with `emin`), `tests/bolum-adi.test.ts` (table § 2.2; İ/ı, double space, R1/R-1, barcode digits).
- Database (`dbt.sh`): migration 0163; `magaza-bolumu-db` (icdepo off; add, same name twice in parallel, archived name back, rename everywhere, archive write-off, other branch refused); shop section count through answer, approval, application,
  late goods document, handover from training; offline name twice and from two phones, **[inceleme]** name with `bolumId: null` becomes a section while a shelf note without `bolumId` stays a note, and the body still passes today's `okutmaGonderimiSemasi`; `sayim-topla-db` (towel 5 and 4 → 9; old documents, rows, scans, history byte-identical; digest; double press; #6 in four states; training; fallback;
  refused twice; forgotten count; **[inceleme]** product not scanned in one chosen count, with and without `sayilmadi` row, "Değiştirme" and "Sıfırla"; same name twice; the three doubt signs from real rows; sections later counted; stockroom). Stockroom tests stay unchanged and green: proof that today's formula did not move.
- Till side without changing it: feed the output of `stok-kasa-cikti.ts` to the rule as `tests/stok-kasa-depo-db.test.ts` does.
- Browser: extend `scripts/magaza-bolum-sayimi-e2e.ts` (shop, new name, handheld scan into the open name field, offline, camera list), new `scripts/magaza-sayim-topla-e2e.ts`; 320 px, dark, Turkish and English.
- `tests/magaza-yetkileri*.test.ts`, `tests/asistan-islemleri*.test.ts` need the new rows.

### 5.5 Documents and help

`docs/MAGAZA-STOK.md` § 16: "Mağaza'nın bölümleri" (the line that excludes them goes), "Bölüm sayımı" (shop rule), new "Önceki sayımları toplama", tables of who may do what; § 17 help; `src/lib/perakende/yardim-metin.ts`; `docs/ASISTAN-ISLEMLER.md`
(new actions the assistant does not use); one page answering the owner's question: "İki tam sayım toplanmaz, sonuncusu geçerlidir; bölüm bölüm saymak için Bölüm sayımı". Afterwards `scripts/turkce-ascii.ts` and `scripts/asistan-bilgi.ts`.

### 5.6 Split

**Builder A (first, can be released alone):** migration; `yer` everywhere (§ 1.3), lock 4604, `kasaBekledi`; `yer-toplami.ts` with the branch in `bolumSonucu` and the loader `yerGirdileri(tx, b, urunler, anlar)` in `src/server/perakende/yer-toplami.ts`;
names (`bolum-adi.ts`, `bolumBulYaDaEkle`, `magazaBolumuEkle`, the server rule of § 2.3); form, count screen, camera list, sections page, approval texts, displays; tests, docs.
**Builder B:** `src/lib/perakende/sayim-topla.ts` (eligibility, same area, events, texts in `sayim-topla-metin.ts`), `src/server/perakende/sayim-topla.ts` (`toplamaOnizle`, `toplamayiYaz`, `toplamayiOnayla`), action file, page, component, the hook in
`kasaSonucuYaz`, the exceptions of § 5.1; tests, docs.
**B needs from A:** migration, `bolumSayimiMi` and the ledger for the shop, lock 4604, `yer-toplami.ts`, `kasaBekledi`, `yerGirdileri` (last count, documents in a window), `bolumBulYaDaEkle` (takes `tx`), `yeni-bolum.tsx` name rule, displays.
Order: A complete and green, then B. Releasing A without B is safe. For the owner both should arrive together, or he should not start section counts in between (B32 still adds up correctly if he does).

## 6. Deviations of Part A (written by builder A after building; the code and `docs/MAGAZA-STOK.md` § 16 win)

Calculation (`src/lib/perakende/yer-toplami.ts`, loader `src/server/perakende/yer-toplami.ts`)
1. A row without any section (every section of the shop counted, product found nowhere) is treated as "counted": question 2 (`kalan`) is asked; a negative till stock becomes 0.
2. `hareket` (blocked, count again) = the till reports movement AND at least two sections of the count are counted. `son` = end of the count when a counted section did not have the product AND (it is recorded there OR a round is defined), else the last live scan (at least T).
3. `yerGirdileri(tx, b, anlar)` takes one Map product → T instead of `urunler, anlar`. Sections of an earlier full or category count without sections are dated 1 ms before that count.
4. `adsiz` window of a section that has the product recorded but not found runs to the end of the count.
5. The till's `hareketGordu` window also covers the 2 minutes before T (harmless: only ever asks more).

Names
6. A saved name that looks like a barcode can still be selected; new names of 6 or more digits are refused, catalogue codes through `taniyor` (online also by `yeniBolumEkle`). For names that arrive with scans (offline) the server applies only the digit rule and keeps the text without a section instead of refusing the scan.
7. Similar archived names are offered after similar active ones; `ayri` skips only the similarity question.
8. Late scans ("gec") with an offline name also create the section; a closed count never does.
9. A device keeps a list of pending names (not one). Saved sections that are not in the count can be picked by the same by-name path while offline.
10. The pair `bolum` text + `bolumId: null` is the wire form of a new name. The previous app sent this pair in one case ("+1" on an old shelf-note row in a stockroom with sections): such a scan still waiting on a phone at deployment time would create a section from the note (rare). The new client never sends it for a note.
11. Renaming inside a count first sends the device's own waiting scans, otherwise it refuses with the "bekleyen" sentence. Another phone's unsent scans with the old typed name could bring that name back (rare; in the docs as a known limit).

Screens
12. Shop shares are written with a colon ("Koridor 1: 5"); in a store without stockrooms "Mağaza N" is not repeated next to the total; the shelf of the shop is dropped from "Yer yaz" when a named section is shown; a product missing from the till's summary but recorded in a shop section shows 0.
13. Amounts on the sections page use the same rule as the Stok özeti filter (`magazaDagilimi`); ledger amounts only while there is no till summary.
14. Approval in the shop: answers in the order "Eksik say", "Başka yerde olabilir", "Eski adedi kalsın", without a "recommended" badge; the net open amount is "Bölümü bilinmeyen çıkış" (minus) or "Henüz bir bölümde sayılmayan" (plus).
15. In a FULL count of the shop the no-section choice for scans still reads "Bölümsüz" (a choice while scanning, never an amount shown to the owner).
16. Opening form: "Tam sayım" stays preselected while the opening count is missing, even when the shop has sections. The "unscanned sections" warning in the shop appears only when at least one section was scanned.

For Part B: `sonSayimlar` (`src/server/perakende/yer-bolumleri.ts`) dates a section by the document's `coalesce(bitti_at, onaylandi_at, uygulandi_at)`; a sum document may need the date of the chosen count instead. `sayim_bolumleri` accepts more keys (`toplanan`, `onay`, `yoksay`) without a migration.

17. A scan made while a name field is open is refused, and the reason is written INSIDE the form (`BolumAdlari.okutma`, `BolumAdiDuzelt okutma`), because the page's own warning is behind the dialog. A host that opens the form elsewhere passes `okutma` too. In the black camera window the form's main button uses the window's green.

## 7. Deviations of Part B (written by builder B after building; the code and `docs/MAGAZA-STOK.md` § 16 "Önceki sayımları toplama" win)

Calculation (`src/lib/perakende/sayim-topla.ts`, `yer-toplami.ts`)
1. A product the till did not know in one chosen count but knew later is treated as "expected 0" if no other till movement lies in between; otherwise "Kasada karşılığı yok". If an earlier sum already found it missing at the till and nothing shows the till knows it since, it stays listed.
2. New reason `karisti`: the till answered the count but could not work out the difference of that row.
3. A sum whose section was archived in the meantime: the amount moves to "henüz bir bölümde sayılmadı", the total does not change.
4. `eksi` (stock would go below 0) is decided twice: the preview lists it with the till's last summary, the document still carries the row and leaves it out when the till's answer confirms it.

Screen
5. Correction receipts are answered one by one (receipt number, products, pieces), not once for all.
6. The document closes the button in the preview already when a goods document is waiting for the till; a waiting correction receipt always does, because it could not be asked yet.
7. Sections stand in ONE column ("1. bölüm: 5 · 2. bölüm: 4"), not one column per section: with six counts a table would scroll sideways on a phone. The line still adds up: sections, out / in since, total, stock today, difference.
8. First 10 rows, then "Daha fazla göster" (50 each), so that the button at the end stays reachable. Default list "Değişenler".
9. The open count is explained at the button; its line in the list says why it cannot be ticked.
10. The way to hurry the till is written as "kasanın Stok ekranında", like the neighbouring sentences (a test only allows the café's names after "Yönetim ›").

Document
11. The document page of a sum has its own card: which count became which section, the reason when the approval did not pass, and one button "Onayla" (not for training mode and "none of the products can be written": there the way is to cancel). Its product list shows sections, since, total, difference instead of counted and expected; also before the approval.
12. `BelgeBasligi.toplanan` and `SayimBasligi.toplanan` carry the numbers of the counts; list rows read "Önceki sayımların toplamı: #4, #5".
13. The "last count" in Stok özeti ignores sums (nothing was counted that day); the date of a section is the date of the chosen count.
14. The note "forgotten scans" (counts cancelled with scans in them) no longer mentions a cancelled count whose scans were added up here.
15. Undo sentences: "Kasa uygulayana kadar iptal edebilirsiniz", afterwards "yanlış sayımı çıkarıp yeniden toplayın ya da o bölümü yeniden sayın".
16. Uncertain products have a fourth group, `sayarken`: moved or sold while they were being counted. No range can be computed for them (lowest and highest are the same figure), so the screen writes the figure and "birkaç adet şaşabilir" instead of "en az 30, en çok 30" (found in the browser run).
17. The count list shows no "0 ürün sayıldı" for a sum.

## 8. Corrections after the review (written by the fixer; the code and `docs/MAGAZA-STOK.md` § 16 win)

Where §§ 1 to 7 say something else, they are wrong in these points:

1. § 2.2, § 7.3 "same name": the key is not Postgres `lower(...)` alone. One shared function (`adAnahtari`, `ic-depo.ts`) also joins I, İ, ı, i; the server searches by it AND by the database's own `lower`, and the insert is `on conflict do nothing` + read again.
2. § 7.3: an archived section is EMPTY from that moment. Its amount goes to "henüz bir bölümde sayılmadı" with the archiving as an event (`ArsivOlayi`), so goods found later in another section are the same goods; a second sum writes 0 for it.
3. § 3.2: after a full or category count without sections the old section amounts are upper limits (`YerGirdisi.eski`); a shortage there is asked, never deducted. The section count of the STOCKROOM is unchanged and keeps its stated limits.
4. § 3.3 / § 5.1: at approval no new question is raised. Products changed while the till had not answered are left out one by one (`karar = ret`, "Yazılmadı"); a receipt into a section does not stop the sum. If nothing is left, the document closes itself (`iptal`, `onay.kapandi`).
5. § 3.3: goods that were ever put into a stockroom section by a document or a move stay `depo_bolumu`, also when the balance is 0 again.
6. § 4.3: "same area" is also asked for small counts: at least two common products and three quarters of the smaller one, or half with identical amounts. One common product stays quiet.
7. § 5.2: the till never confirms a withdrawal. A late "uygulandı" for a withdrawn sum with a newer sum is marked (`onay.gec`) and said on the screen and the document.
8. § 4.3: after a cancelled or withdrawn sum its names, ticks and answers are offered again.
9. § 2.2: a scanned code inside a typed name is cut out; the typed part stays. "Sayımı aç" finishes a half-typed name like its own button.
10. Times are shown in the shop's time zone (`DilKoku saatDilimi`, `useSaatDilimi`).
