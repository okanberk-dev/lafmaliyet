# T12, T13, T14: till labels (build briefs)

All are KASA. "Product label" and "discount label", every Zebra model, 300 dpi, pace and paper-out handling and the label content (G1–G4) are
live; `shared/etiket.ts` holds the sizes and the layout. "Section 4.2", "Section 8" and "section 9" below are the background parts at the end
of this file. Real printers are only tried in the shop: never write "tested" for them.

### G5 `etiket-kendi-boyu` (KASA)

**Build.**
- "Başka boy / Another size" beside the four fixed sizes: width 30 to 104 mm, height 25 to 100 mm, whole numbers, `ayar.yonet`.
- `RuloBoyu` becomes `${number}x${number}`, with one `ruloOlcusu(boy)` for checking and measuring on both server and client.
- The layout rules of 4.2 apply by width and height; the print head width still limits the picture.
- Pictures over 99,999 bytes go out as several `^GFA` bands inside one label.
- TSPL sends the same size in mm.
- A size change raises `surum`.
- An unreadable or out-of-range stored value falls back to 50 x 30.
- G5 texts of section 9; docs and FAQ.

**Lens 1, layout.** Check the corners of the range (30 x 25, 30 x 100, 104 x 25, 104 x 100) and odd widths, both labels, 203 and 300. No overlap, no cut price. Barcodes read back, or the preview says they left. Bands join without a missing or doubled row. The four fixed sizes keep their hashes.

**Lens 2, input and rollback.** Empty, decimal, negative and out-of-range input gives a clear text and stores nothing. The server checks again. An old preview is refused after a change. An older version falls back to 50 x 30. The inputs work at 320 px with the phone keyboard open.

**Browser.** Manager at 320 px picks Another size and enters 70 x 50. The preview changes shape. Print one label: picture size and `^PW`/`^LL` match. Enter 200 x 50: refused with the allowed range, and the old size stays. Choose 50 x 30 again: the preview is as before.


### K5 `fiyati-degisen-etiketler` (KASA)

**Build.** Section 8:
- One add-only migration: `label_prints` keyed by `product_id` (cascades) and `tur` (`urun`, `indirim`), with `price`, `old_price`, `old_source`, `copies`, `user_id`, `at`. The baseline writes `urun` rows only.
- A row is written when its labels were sent.
- Lists: "Fiyatı değişenler / Prices changed", "İndirim etiketi rafta / Discount labels out", "İndirimi bitenler / Sale ended".
- Sale ended has two buttons: "Ürün etiketi bas" (same number of copies) and "Alttaki etiket duruyor" (only if the `urun` price is the till's; closes the row).
- Old price from the last label (`son`), used when the panel sends no list price: (1) if the `urun` row's `price` is above `products.price`, use
  that `price`; (2) if the `indirim` row's `price` equals `products.price` and its `old_price` is above it, use that `old_price`, so a second
  print of the same discount label stays possible; (3) otherwise there is none. `old_source` is `'panel'` or `'son'`: where the struck price
  came from.
- Baseline: the first time the gate is open, one transaction writes an `urun` row with `copies = 0` and today's price for every on-sale product
  with a price above 0, and sets `sync_state` `etiket.temel`. It runs once; products that arrive later get no row ("never printed").
- "Prices changed" compares prices, not dates: the row's price differs from `products.price`, or its struck price came from the panel and the
  panel's list price is now different or gone. Hidden and removed products and price 0 are left out.
- Rolling back to the previous version must keep working with the table present.

**Lens 1, correct lists.** Walk through: sale starts, sale price changes, sale ends, price returns to the old value, product deleted, label stopped halfway. A discounted product with a correct discount label is not in Prices changed. The old price shown is one the till really charged. No row is lost when both labels were printed.

**Lens 2, migration and cafes.** The migration only adds, runs twice without harm, and works on a full copy of an older database. Cafes: endpoints answer 403 and goldens are identical. No contract raise. The lists stay fast with several thousand products.

**Browser.** Print a product label, then discount the product and print a discount label: it appears in Discount labels out. End the discount: Sale ended lists it. Press Print product labels: the list empties. Repeat, and press "The old label is still underneath": the row closes and nothing prints.


### G6 `satis-alani-kadar-etiket` (KASA)

**Build.**
- Choice above the list, only with `magazaStok`: "Her üründen: 1 etiket / Satış alanındaki adet kadar".
- Quantity is stock minus the amounts in `stock_location_balances`, computed on the server.
- Metre, kg, zero, negative and unknown stock give 1. At most 100 per product.
- The existing limit of 2,000 labels per job stays and is explained before Print.
- The choice fills the row quantities once; a person can still change each row, and a hand-changed quantity is not overwritten.
- It is never remembered: a new list starts with 1.
- Texts in both languages.

**Lens 1, quantity.** Compare with the stock screen for a product with several locations, one without locations, a variant, one sold by the metre, and negative stock. Stock in the storeroom is not counted. A sale made between list and print does not break the job. The limits of 100 and 2,000 hold on the server too.

**Lens 2, no new step.** The default stays one label. Without `magazaStok` nothing appears. Scan and print is unchanged. The choice is not stored anywhere. The total number of labels is visible beside Print before printing. Works at 320 px in both languages.

**Browser.** Till with shop stock. Open the discounted list and choose As many as on the shop floor: rows show the shop-floor stock, and a fabric row shows 1. Change one row by hand and print. The number of labels equals the total shown. Open a new list: every row starts at 1.


### K6 `belgeden-etiket` (KASA, together with G6)

"Etiketleri bas / Print labels" on an applied goods receipt or transfer to the floor (`src/pages/admin/StokBelgeleri.tsx`) and in the product
drawer (`MenuAdmin.tsx`).

**Goods receipt source (K6):** `stock_moves` with `type = 'mal_kabul'`, or `transfer` with `qty > 0` and `location_id` null, and `ref` = the panel document id. Quantity is **1 per product**, with the panel's own choice "Kabul edilen adet kadar bas / Print as many as were received", off by default. Above 100 the row says it was limited to 100. Metre and kg products stay at 1. Needs `magazaStok` too, otherwise the source is hidden.

### P2 (PANEL, part of T31)

**P2. Pointing to the label printer**. After a bulk price operation in `toplu-islem.tsx`, below `kasayaSuresi`: "Etiket yazıcısı için: kasada Yönetim › Etiket › İndirimdekiler / For the label printer: on the till, Admin › Labels › Discounted" (K5 changes the last word to "Fiyatı değişenler / Prices changed"). Beside it a button named for what it is: "A4 etiket PDF'i / A4 label PDF". The same line in the label dialog, whose button stays "PDF'i indir".

# Background

### 4.2 Layout rules

Every length is `round(mm x d)` dots, d = 8 or 11.8. "At least" lengths round up.

| Part | mm | 203 | 300 |
|---|---|---|---|
| Side margin; top and bottom margin | 1.5; 1 | 12; 8 | 18; 12 |
| Between rows, at least; bars to digits, at least | 0.7; 0.6 | 6; 5 | 9; 8 |
| Between two name lines; strike overhang; badge top and bottom; badge sides | 0.25; sides 0.625 | 2; 5 | 3; 7 |
| Strike line: old price under 3.5 mm; from 3.5 mm, also the test label frame | 0.25; 0.375 | 2; 3 | 3; 4 |
| Bar module: largest that fits with both quiet zones, **0.25 to 0.375 mm** | | 3, 2 | 4, 3 |

Picture in dots; the width rounds down to a multiple of 8. A print head narrower than the roll sets the width.

| Roll | 203 | 300 |
|---|---|---|
| 40 x 30; 50 x 30 | 320 x 240; 400 x 240 | 472 x 354; 584 x 354 |
| 58 x 40; 60 x 40 | 464 x 320; 480 x 320 | 680 x 472; 704 x 472 |

EAN-13 module: 3 dots at 203 (2 on 40 mm), 4 at 300.

| Row | Size, both labels |
|---|---|
| Name (semibold) | Starts at 3.3 mm (2.8 up to 40 mm wide), shrinks to 2.3, then a second line, then shortened in the middle |
| Attributes | 2.3 mm on rolls up to 30 mm high, else 2.8 |
| Old price, badge (discount label) | 3 mm, else 3.6; badge text 85 % of it |
| Price | Em up to 14 mm; digits are 0.73 em; keep 0.21 em below for the comma |
| Bars | 6.5 mm up to 30 mm high, else 27 % of the height. **Discount label: 5 mm up to 35 mm high** |
| Digits | 2.5 mm, else 2.8; a code too wide by itself shrinks to 1.8 |

**When space is short.** Optional parts leave first: shop name, saved amount, percentage. Then, in order: attributes with two name lines; attributes with one; no attributes with two; no attributes with one. The first wins whose price em is at least **min(L, largest em that fits the width)**. L with two name lines is 7.5 mm on the product label (digits 5.5) and 7 mm on the discount label (digits 5.1); with one line 5 mm. The width part matters: on 40 x 30 the digits of KES 1,104,992 never pass 4.7 mm, so a second name line costs nothing (measured). Price, old price and bars never disappear silently; the preview names what did.

**Measured price digits** on 40 x 30, 50 x 30, 58 x 40, 60 x 40 (35-character name, KES 11,042, old 12,990; 300 differs by at most 0.2 mm): product 6.4, 8.1, 9.6, 9.9 mm; discount 5.6 with the full name, 7.5, 9.5, 9.5. K4's discount: 6.4 with the name cut, 6.4, 9.5, 9.5.

## 8. Data model

Only K5 needs a migration. `label_prints` is keyed by product **and label type**, because the product label stays underneath. Columns: `product_id` (cascades) and `tur` (`'urun'`, `'indirim'`) as primary key; `price`, `old_price`, `old_source`, `copies`, `user_id`, `at`, with the usual types of the till's tables (amounts in minor units). The baseline writes `urun` rows only.

- **Fiyatı değişenler / Prices changed:** the `urun` price differs from the till's, unless an `indirim` row shows exactly the current price and old price. An `indirim` row is listed too if its price or old price changed while the product is still discounted.
- **İndirim etiketi rafta / Discount labels out:** `indirim` rows with copies.
- **İndirimi bitenler / Sale ended:** `indirim` rows of products no longer discounted. Two buttons: "Ürün etiketi bas / Print product labels" (same number of copies) and "Alttaki etiket duruyor / The old label is still underneath" (only if the `urun` price is the till's; closes the row).
- Old price from the last label (`son`): the three rules in K5 above.

## 9. Texts

Keys under `etiket.*` in `shared/dil/tr.ts` and `en.ts`. Texts of finished parts are already in the code.

| Slice | Turkish | English |
|---|---|---|
| G1a | Bu yazıcı en çok {n} mm genişliğe basar, etiket biraz dar çizilir | This printer prints at most {n} mm wide, so the label is drawn a little narrower |
| G1a | Bu yazıcıyı başka bir program kullanıyor. Windows ayarlarında ZDesigner yazıcısını kaldırın, sonra kendiliğinden bağlanır | Another program is using this printer. Remove the ZDesigner printer in Windows settings; it then connects by itself |
| G1a | Yazıcı hazır değil: ayar yetkisi olan biri deneme etiketi basmalı (users without `ayar.yonet`) | The printer isn't ready: someone with the settings permission must print a test label |
| G1a | Etiket ayarı değişti. Önizlemeye bakıp yeniden basın (`rulo_degisti`) | The label settings changed. Check the preview and print again |
| G2 | {n} ürün indirimde. Hangi etiket basılsın? Reason beside Print: Önce etiketi seçin | {n} {n?product is:products are} discounted. Which label should print? First choose the label |
| G2 | {n} ürün indirimde değil, ürün etiketi basılır | {n} {n?product isn't:products aren't} discounted and {n?gets:get} a product label |
| G2 | İndirim etiketi yalnız indirimdeki ürüne basılır (under the preview of any other product) | A discount label prints only for a discounted product |
| G2 | Ürün okutun ya da arayın; ürün ya da indirim etiketi basın (empty list) | Scan or search for a product, then print a product or discount label |
| G2 | {ad}: eski fiyatla {n} etiket gönderildi, onları atın | {ad}: {n} {n?label was:labels were} sent with the old price. Throw {n?it:them} away |
| G2 | Bu boya sığmadı: {liste} | Didn't fit this size: {liste} |
| G1b | Çözünürlük: {n} dpi. Etiket nasıl çıktı? Çerçeve etiketin dört kenarına yakın olmalı | Resolution: {n} dpi. How did the label come out? The frame should be close to all four edges |
| G1b | Önce deneme etiketi basın: yazıcının çözünürlüğü bilinmiyor | Print a test label first: the printer's resolution isn't known yet |
| G1b | Bu yazıcının çözünürlüğü desteklenmiyor. 203 ya da 300 dpi bir yazıcı kullanın | This printer's resolution isn't supported. Use a 203 or 300 dpi printer |
| G3 | Yazıcıdaki son etiketler de çıkar | The labels already in the printer still come out |
| G3 | Fiyat değişince yazıcıdan silinenler, yeniden basın | Removed from the printer when a price changed, print them again |
| G4 | Renk ve ebat; Barkod; Stok kodu; İndirim yüzdesi; İndirim tutarı; Mağaza adı | Colour and size; Barcode; SKU; Discount percentage; Amount saved; Shop name |
| G5 | Başka boy; Genişlik; Yükseklik | Another size; Width; Height |
| G6 | Her üründen: 1 etiket; Satış alanındaki adet kadar | Of each product: 1 label; As many as on the shop floor |
