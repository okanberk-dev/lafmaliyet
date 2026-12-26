# Muhasebe paketi

Son güncelleme: 4 Aralık 2026. Yapılacaklar › Dalga 3: "Muhasebeciye aylık tek paket ve ay kapanış e-postası." Ay kapanış
e-postası ve muhasebeci erişimi 4 Aralık 2026'da kaldırıldı (aşağıda § 3); paketi yönetici indirir.

## 1. Paket

Ayın muhasebeye giden kayıtları **tek çalışma kitabında** (.xlsx; `laffogato-muhasebe-YYYY-MM.xlsx`), **bütün şubeler** (muhasebe
şirketindir). **İndirme** soldan bir şube seçiliyken o
şubenin paketidir (şube ayrımı parça 6, 27 Kasım 2026; `?sube=`, dosya `laffogato-muhasebe-YYYY-MM-marina.xlsx`, kapsamı
"Marina"): şubenin kasa raporları ve yazarkasa KDV dökümü, şubeye seçilmiş faturalar, şubenin harcamaları ve sabit
giderleri; işletme geneli fatura, harcama ve sabit gider kişinin **İşletme geneli giderler** kipiyle ("Tutarla göster"de
şube sütunu "İşletme geneli", "Yalnız not"ta yok). Yanında **Bütün şubeler (.xlsx)** bağlantısı. **Şubenin paketinde KDV
durur** (sahibin açıklaması 27 Kasım 2026: ürün ve fatura KDV'si şubenin kayıtlarının gerçeği, yalnız beyan ve matrah
firma geneli; [SUBE.md › Vergi şubeye bölünmez](SUBE.md#vergi-şubeye-bölünmez-sahibin-kararı-27-kasım-2026)): sekmeler ve
sütunlar bütün şubelerin paketindekiyle aynı; KDV sütunları, Özet'in KDV satırları (faturaların KDV'si, yazarkasa KDV'si
oran oran) ve **Z KDV dökümü** paketin kendi faturalarından ve şubenin Z'lerinden, Tümü'deki gibi hesaplanır. Bu toplamlar
beyan rakamıyla karışmasın diye Özet'in, Faturalar'ın TOPLAM satırının ve Z KDV dökümünün oran oran toplamının altında
tek gri satır: **"KDV beyanı firma geneli: beyan için bütün şubelerin paketi"** (`BRANCH_PACKAGE_VAT_NOTE`,
`PackageData.branchFile`). Bütün şubelerin paketi notsuz. Sekmeler:

| Sekme | İçerik |
|-------|--------|
| Özet | Ay, oluşturulma, dönemin panelde kapalı olup olmadığı; fatura adedi ve ödenecek toplamı, faturaların KDV'si, harcama adedi ve toplamı, kasa raporu olan gün, kasa ve yazarkasa Z toplamı, oran oran yazarkasa KDV'si, sabit giderlerin aylık karşılığı |
| Faturalar | Belge tarihi, tedarikçi, vergi no, fatura no, kategori, KDV hariç, iskonto, KDV, ödenecek, ödendi mi, şube, kaynak (Paraşüt / elle), dönem notu, tevkifat (KDV-2) |
| Harcamalar | Aylık harcamalar (fatura dışı gider): tarih, kategori, açıklama, tutar, KDV, ödeme şekli, belge (fiş, e-Arşiv, fatura, belgesiz), şube, dönem notu |
| Kasa raporları | Gün ve şube başına: kasa Z no ve toplamı, nakit, kart, yemek kartı, online, diğer, kasadan çıkan, kasa farkı, yazarkasa Z no, toplamı ve KDV'si |
| Önceki gün iadeleri | Yalnız ayda mağaza kasasının önceki günlerin fişinden yaptığı iade varken (KP-17, AsilPOS'un gün yükündeki `iadeler`): gün ve şube başına iade belgesi sayısı, iade toplamı (KDV dahil), nakit iade, iade KDV'si ve oran (ve vergi kodu) başına döküm. Altında: iadeler ciroya ve Kasa Z toplamına girmez, nakit iade Kasa raporları'nın "Kasadan çıkan"ına dahildir. Kafenin paketinde sekme yok. İadenin ciroya ve KDV beyanına etkisi KP-17'nin sonraki adımında |
| Z KDV dökümü | Yazarkasa (banka POS) Z'lerinin oran oran satışı ve KDV'si (kasa raporuna girilen ya da fotoğraftan okunan), sonunda oran oran toplam |
| Sabit giderler | Ayın sabit gider kalemleri: tutar, dönem, ayın karşılığı, şube |

Her tablonun başlığı donuk ve süzgeçli, tarihler tablonun tarih biçiminde, tutarlar ₺ biçimli sayı, sonunda TOPLAM. Boş tablo
"Bu ay … yok" der.

**Dönem kapanışıyla ([DONEM-KAPANISI.md](DONEM-KAPANISI.md))**: faturalar ve harcamalar hesap gününe göre. Belgesi bu
aydaki ama başka aya alınmış kayıt, kapalı döneme düşüp karar bekleyen kayıt ve başka aydan bu aya alınmış kayıt
listede **dönem notuyla** durur; toplamlara yalnız bu ayda sayılanlar girer. Panelin hesaplarıyla aynı rakam.

### Faturaların KDV'si

Faturalar sekmesinin KDV sütunu, TOPLAM'ı ve Özet'in **Faturaların KDV'si** satırı panelin ana dışa
aktarımının (çalışma kitabı) Faturalar sekmesiyle **aynı fonksiyondan** gelir: `roundedPurchaseVat` (`src/lib/kdv.ts`,
`purchaseVat` kuruşa yuvarlı). Aynı faturanın KDV'si ve ayın toplamı iki dosyada kuruşu kuruşuna aynıdır. Kural:

- Faturada **yazan KDV toplamı** (Paraşüt'ün `vat`'ı, tevkifat düşülmemiş) artıysa ve net tutarın (tutar − iskonto) %20'sini
  (+1 ₺) aşmıyorsa **esas odur**; ödenecek − net ile farklı olsa da (tevkifatlı faturada ödenecek − net KDV'yi eksik,
  ÖİV/ÖTV'li faturada fazla gösterir).
- KDV **0 ya da boşsa** (içe aktarılmış fatura; Paraşüt bağı olmayan faturada tutarlar panelde değişince `vat` 0 yazılır) ya
  da net tutarın %20'sini aşıyorsa (tutarı sonradan düşürülmüş eski kayıt): **ödenecek − (tutar − iskonto)**.
- **İadede** (Paraşüt'ün iade faturası; tutarlar ve `vat` eksi) yazan KDV **kullanılmaz**, her zaman ödenecek − net (eksi).
  Tevkifatlı ya da ÖİV'li iadede bu, yazan KDV'den farklıdır: tevkifatlı iade (KDV −200, tevkifat 100, ödenecek −1.100,
  net −1.000) −100 çıkar, aynı fatura iade olmasa 200. Ana dışa aktarım da böyle yazar (iki dosya aynı); iadede yazan
  KDV'ye geçmek ana dışa aktarımı da değiştirir, ayrı iş ve sahibin kararı.

Kategori ya da ürün KDV oranından hesap yapılmaz: ödenecek ile net arasındaki fark faturanın gerçeğidir ve ana dışa aktarım
da bunu kullanır (ikinci bir hesap iki dosyayı ayırırdı). Özet'in açıklaması kuralı yazar: "Faturada yazan KDV toplamı
(Paraşüt); yoksa ve iadede ödenecek − KDV hariç net tutar" (`INVOICE_VAT_NOTE`). Testler `tests/muhasebe-paketi-kdv.test.ts`.

1 Aralık 2026'ya (sürüm 0.2.1) kadar paket ham `invoices.vat`'ı yazıyordu: `vat` 0 olan faturalarda paketin KDV'si 0
çıkıyordu (26 Kasım canlı kopyasında 75 fatura; Temmuz–Ekim 2026 paketlerinde toplam 60.563,85 ₺ eksik, Temmuz 49.521,97 ₺).
Paket kayıtlı bir dosya değil, her indirmede yeniden üretilir: kapalı bir ayın paketi yeniden indirilince yeni (doğru) KDV
çıkar; ayın 1'inde e-postayla gitmiş paketler eski rakamla kalır. Defter (Gelir-gider, kâr, kapanış sağlaması) ve ana dışa
aktarımın rakamları değişmedi. Veritabanına toplu `vat` yazılmadı (tevkifat bilgisini bozardı).

### Tevkifat sütunu

Faturalar sekmesinin son sütunu **Tevkifat (KDV-2)**: faturada yazan KDV'nin tedarikçiye ödenmeyen kısmı (0.177.0).
Rakam panelin ana dışa aktarımının aynı adlı sütunuyla **aynı fonksiyondan** gelir: `roundedPurchaseWithheld`
(`src/lib/kdv.ts`; belgenin ayının yuvarlama kuralıyla). Tevkifatı olmayan faturada ve iadede hücre boştur; ayın hiçbir
faturasında tevkifat yoksa TOPLAM'ın hücresi de boş kalır. Karar bekleyen fatura öbür tutarlardaki gibi TOPLAM'a girmez.
Sütun sondadır: öbür sütunların yeri ve toplamları değişmedi. Vergi kuralı değişmez, var olan rakam gösterilir. Testi
`tests/muhasebe-paketi-kdv.test.ts`.

Kod: `src/lib/muhasebe/paket.ts` (saf: özet, çalışma kitabı; `tests/muhasebe-paketi.test.ts`),
`src/server/muhasebe/paket.ts` (veri, dosya; `tests/donem-kapanisi-db.test.ts`), kart
`src/app/panel/ayarlar/package-card.tsx`.

## 2. Nereden

- **Ayarlar › Muhasebe paketi** (`/panel/ayarlar#muhasebe`, yalnız yönetici): ay seçimi ve **Paketi indir (.xlsx)**;
  şube seçiliyken yanında **Bütün şubeler (.xlsx)**. Dosyayı yönetici indirir, istediği kişiye kendisi verir.
- İndirme ucu: `/api/muhasebe/paket?ay=YYYY-MM` (yalnız yönetici, yetenek `muhasebe.oku`; ay verilmezse geçen ay).
- Eski **Muhasebe** ekranı (`/panel/muhasebe`, muhasebecinin ana ekranı) 4 Aralık 2026'da kalktı; eski adres Ayarlar ›
  Muhasebe paketi'ne yönlenir.

### Yabancı şubenin aylık dosyası (PN11, KP-50)

Para birimi Türk lirası olmayan şubenin (Nairobi) muhasebe paketi kapalıdır (P6); onun yerine muhasebeci için **aylık
çalışma kitabı** (.xlsx; sahibin kararı S-01: eTIMS'ten önce muhasebeciye aylık dosya; muhasebe yazılımı bağlantısı KP-54
ayrı). Şube ayarları › Fatura ve muhasebe bağlantısı kartında ay seçimi ve **Aylık çalışma kitabı (.xlsx)**; uç
`/api/muhasebe/yabanci-aylik?sube=<kimlik>&ay=YYYY-MM` (yalnız yönetici, `muhasebe.oku`; ay verilmezse geçen ay).

- Tek şube: "Tümü", şubesiz ve birden çok `sube` 400, kişinin göremediği şube 404, Türk lirası şubesi (Tuzla, Marina) 409
  (onların dosyası muhasebe paketidir, değişmedi). Dosyaya başka şubenin ve Türk lirasının tutarı giremez.
- Kaynak kasanın gün sonu Z'leri (`pos_day_reports`): her tutar Z'yle aynıdır; kasa raporu okunmaz.
- Sekmeler: **Özet** (satış, iade, net satış; vergi koduna göre matrah, vergi, iadesi ve neti; ödeme türlerine göre satış,
  iade ve net; stok çıkışlarının sayısı), **Günlük satış** (gün başına Z no, fiş, brüt satış, kod başına matrah ve vergi,
  ödeme türleri), **Önceki gün iadeleri** (iadenin yapıldığı gün ve ay; PN05'in kuralı), **Stok çıkışları** (tamamlanmış,
  deneme kipi dışı belgeler; ürün ve adet, tutar yok). Boş sekme boş olduğunu yazar (stok takibi kapalı, iade yok, Z yok).
- Profil temelli: vergi sütunları ülke tablosunun kodlarından (Kenya B %16, C %0, A muaf; verideki öteki kod ya da oran
  kendi sütununda), mobil para ayrı sütun (kasanın `kind: mobil` ödemeleri; Diğer ondan arta kalan, Diğer'i aşarsa
  ayrılmaz ve Not söyler), dil şubenin dili, tarih biçimi ülkenin yerelinden, para biçimi şubenin para biriminden (satış
  ve ödemeler şubenin kesriyle, matrah ve vergi iki ondalık). Kod: `src/lib/muhasebe/yabanci-aylik.ts` (saf;
  `tests/yabanci-aylik-excel.test.ts`), `src/server/muhasebe/yabanci-aylik.ts` (`tests/yabanci-aylik-excel-db.test.ts`); stok
  çıkışları stok belgesinin veri katmanından (`ayinStokCikislari`, yalnız perakende şubede).
- Varsayımlar (müşavirin istediği sütunlar bilinmiyor): brüt satış Z toplamıdır (KDV dahil, indirimler düşülmüş); vergi
  dökümü gelmeyen günün matrahı tahmin edilmez (boş, Not); stok çıkışının günü tamamlanma anının panel günü.

**Süren ay** da seçilebilir, listenin başında "(devam ediyor)" sözüyle; varsayılan yine son biten aydır. Süren ayın dosyası o
güne kadar gelen günleri taşır, başlık satırı "Ay bitmedi" ("Month not finished") der.

**Deneme günleri.** Şubenin AsilPOS'a geçiş gününden önceki gün denemedir ([ASILPOS.md](ASILPOS.md)): Kasa raporu ve Satışlar
gibi bu dosya da onu saymaz. Satışı, vergisi, ödemeleri ve o gün yapılan iade dosyada yoktur; Özet ve Günlük satış kaç günün
neden dışarıda kaldığını yazar. Geçiş günü boşken gelen her gün denemedir: dosya boş gelir ve geçiş gününün girilmediğini söyler.
Stok çıkışları bu kurala bağlı değildir: onlarda kasanın deneme kipi belgenin kendisinde yazılıdır. Denemede yapılan çıkış
deneme bitip gerçek stok olunca onaylandığı ayın dosyasına girer; o ayın dosyası daha önce indirildiyse yeniden indirilir.

**Dosyanın adı ve markası.** Yabancı para birimli şubenin dışa aktarım dosyası başlığında ve oluşturanında kafenin adını değil
"Asil yönetim paneli – şube"yi taşır (`epostaMarkasi`). İndirilen dosyanın adı da şubenin markasıyla başlar, indiren kim olursa
olsun. Kafelerin ve "Tümü"nün dosyaları aynıdır.

## 3. Muhasebeciye e-posta kaldırıldı (4 Aralık 2026)

Sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum, o tarz şeyleri kaldır." Ay kapanış e-postası (ayın 1'inde, 2'si
ya da 3'ünde geçen ayın paketi ekli e-posta), muhasebeci alıcıları, "Ay kapanınca gönder", **Şimdi gönder**, son gönderim
satırı ve günlük işin `muhasebe` adımı kalktı (`src/server/actions/muhasebe.ts`, `src/server/notify/muhasebe-template.ts`,
`src/lib/muhasebe/paket-ayar.ts` silindi). Kayıtlı ayar satırı (integration_state `muhasebe.paket`) silinmedi, okunmuyor.
Günlük işlerin geçmişinde eski "Muhasebe paketi gönderildi" satırları okunur kalır (adımın adı `src/lib/job-health.ts`'te).
Muhasebeci rolü de kaldırıldı ([ROLLER.md](ROLLER.md) › Muhasebeci rolü kaldırıldı).

## 4. Kararlar

- Biçim: çok sekmeli çalışma kitabı (.xlsx; zip değil): tek dosya, muhasebecinin açtığı program; fatura belgelerinin PDF'leri pakete
  girmez (Paraşüt'te zaten muhasebecide). Paraşüt'te olmayan ve panele dosyası yüklenmemiş faturalar Faturalar › **Belgesi
  yok** süzgecinde listelenir ([PARASUT.md](PARASUT.md) § 6a); paket bundan etkilenmez.
- Faturanın KDV'si ana dışa aktarımla tek kaynaktan (`roundedPurchaseVat`; 1 Aralık 2026, sahibin onayı): yazan KDV doluysa
  o, 0 ya da boşsa ve iadede ödenecek − net (yukarıda › Faturaların KDV'si). Tevkifat
  ayrı sütundadır (yukarıda › Tevkifat sütunu).
