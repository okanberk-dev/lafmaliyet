# Muhasebeci paketi ve ay kapanış e-postası

Son güncelleme: 1 Aralık 2026. Yapılacaklar › Dalga 3: "Muhasebeciye aylık tek paket ve ay kapanış e-postası."

## 1. Paket

Ayın muhasebeye giden kayıtları **tek çalışma kitabında** (.xlsx; `laffogato-muhasebe-YYYY-MM.xlsx`), **bütün şubeler** (muhasebe
şirketindir). Aylık e-posta ve "Şimdi gönder" her zaman bütün şubelerdir. **Elle indirme** soldan bir şube seçiliyken o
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
`PackageData.branchFile`). Bütün şubelerin paketi ve aylık e-posta notsuz. Sekmeler:

| Sekme | İçerik |
|-------|--------|
| Özet | Ay, oluşturulma, dönemin panelde kapalı olup olmadığı; fatura adedi ve ödenecek toplamı, faturaların KDV'si, harcama adedi ve toplamı, kasa raporu olan gün, eski kasa ve yazarkasa Z toplamı, oran oran yazarkasa KDV'si, sabit giderlerin aylık karşılığı |
| Faturalar | Belge tarihi, tedarikçi, vergi no, fatura no, kategori, KDV hariç, iskonto, KDV, ödenecek, ödendi mi, şube, kaynak (Paraşüt / elle), dönem notu |
| Harcamalar | Aylık harcamalar (fatura dışı gider): tarih, kategori, açıklama, tutar, KDV, ödeme şekli, belge (fiş, e-Arşiv, fatura, belgesiz), şube, dönem notu |
| Kasa raporları | Gün ve şube başına: eski kasa Z no ve toplamı, nakit, kart, yemek kartı, online, diğer, kasadan çıkan, kasa farkı, yazarkasa Z no, toplamı ve KDV'si |
| Z KDV dökümü | Yazarkasa (banka POS) Z'lerinin oran oran satışı ve KDV'si (kasa raporuna girilen ya da fotoğraftan okunan), sonunda oran oran toplam |
| Sabit giderler | Ayın sabit gider kalemleri: tutar, dönem, ayın karşılığı, şube |

Her tablonun başlığı donuk ve süzgeçli, tarihler tablonun tarih biçiminde, tutarlar ₺ biçimli sayı, sonunda TOPLAM. Boş tablo
"Bu ay … yok" der.

**Dönem kapanışıyla ([DONEM-KAPANISI.md](DONEM-KAPANISI.md))**: faturalar ve harcamalar hesap gününe göre. Belgesi bu
aydaki ama başka aya alınmış kayıt, kapalı döneme düşüp karar bekleyen kayıt ve başka aydan bu aya alınmış kayıt
listede **dönem notuyla** durur; toplamlara yalnız bu ayda sayılanlar girer. Panelin hesaplarıyla aynı rakam.

### Faturaların KDV'si

Faturalar sekmesinin KDV sütunu, TOPLAM'ı, Özet'in **Faturaların KDV'si** satırı ve e-postadaki "(KDV …)" panelin ana dışa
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

Kod: `src/lib/muhasebe/paket.ts` (saf: ayarlar, gönderim günü, özet, çalışma kitabı; `tests/muhasebe-paketi.test.ts`),
`src/server/muhasebe/paket.ts` (veri, dosya, gönderim; `tests/donem-kapanisi-db.test.ts`), e-posta
`src/server/notify/muhasebe-template.ts`.

## 2. Nereden

- **Muhasebe** (`/panel/muhasebe`): **Muhasebeci** rolündeki hesabın ana ekranı ([ROLLER.md](ROLLER.md)); ay seçip
  **Paketi indir (.xlsx)** (`/api/muhasebe/paket`, yetenek `muhasebe.oku`). Salt okunur: gönderim ve ayarlar yok.
- **Ayarlar › Muhasebeci paketi** (`/panel/ayarlar#muhasebe`, yalnız yönetici): muhasebeci e-posta adresleri (en çok 5;
  boşsa e-posta gitmez; personel, müdür ya da pasif hesabın adresi kaydedilmez), "Ay kapanınca gönder" (varsayılan
  açık), ay seçimi, **Paketi indir (.xlsx)**, **Şimdi gönder** (onaylı; kaydedilmiş adreslere), son gönderim (ay, an,
  kim, kime). Listede kalıp gönderimde düşen adres (kayıttan sonra müdüre indirilen hesap) kartta "Bu adreslere paket
  gitmez" notuyla ve zilde görünür.
- İndirme ucu: `/api/muhasebe/paket?ay=YYYY-MM` (yalnız yönetici; ay verilmezse geçen ay).

## 3. Ay kapanış e-postası

- **Ne zaman:** günlük işte (`/api/cron/gunluk`), ayın **1'inde** geçen ayın paketi. Sabah işi o gün çalışmadıysa ya da
  e-posta gidemediyse **2'si ve 3'ünde** yeniden denenir; bir ay kendiliğinden bir kez gider (`autoMonth`; aynı ayın
  Resend anahtarı `muhasebe-paket-YYYY-MM` ikinci gönderimi de yutar).
- **Kime:** Ayarlar'daki muhasebeci adresleri. Adres yoksa ya da ayar kapalıysa **gönderilmez** (adım yazılmaz). Personel,
  **müdür** ya da pasif bir panel hesabının adresi düşer (kasa ve sabah e-postasıyla aynı kural; paket bütün şubelerin
  faturalarını, alış fiyatlarını, maaş ve kira harcamalarını taşır, müdür bunları görmez: [ROLLER.md](ROLLER.md)); hepsi
  düşerse hata. Kaydederken de reddedilir. Adresi listede olan personel ya da müdür Hesabım'da giriş e-postasını
  değiştiremez: eski kutusu hiçbir hesabın olmaz, gönderim onu hesabı olmayan muhasebeci adresi sayıp paketi yeniden
  gönderirdi ([BILDIRIMLER.md](BILDIRIMLER.md) › Alıcılar ve hesaplar).
- **Ne:** konu "Muhasebe paketi · Ekim 2026"; ayın özeti satır satır (fatura, bekleyen, harcama, kasa, oran oran
  yazarkasa KDV'si, sabit gider, dönemin kapalı olup olmadığı) ve paket **ekte**. Panel bağlantısı yok (muhasebecinin
  panel hesabı yok; her şey ekte).
- **Elle:** "Şimdi gönder" seçili ayı her basışta yeniden gönderir (kendiliğinden gönderimin ayını değiştirmez).
- Günlük işler (Ayarlar › Günlük işler): adım `muhasebe` yalnız gönderilince ("Muhasebe paketi gönderildi") ya da hata
  verince yazılır; hata işi "kısmen" yapar. Her gönderim ve hata işlem geçmişinde.

## 4. Kararlar

- Biçim: çok sekmeli çalışma kitabı (.xlsx; zip değil): tek dosya, muhasebecinin açtığı program; fatura belgelerinin PDF'leri pakete
  girmez (Paraşüt'te zaten muhasebecide).
- Paket dönem kapanışından bağımsız gider: ay kapatılmasa da 1'inde gönderilir, e-posta "Dönem panelde henüz kapatılmadı"
  der. Kapatmak yöneticinin kararıdır (beyandan sonra).
- Faturanın KDV'si ana dışa aktarımla tek kaynaktan (`roundedPurchaseVat`; 1 Aralık 2026, sahibin onayı): yazan KDV doluysa
  o, 0 ya da boşsa ve iadede ödenecek − net (yukarıda › Faturaların KDV'si). Tevkifat sütunu pakete eklenmedi (ayrı iş).
- Gönderim günü takvim günü değil iş günü (05:00'te döner); sabah işi 08:00'de çalıştığı için aynı gün.
