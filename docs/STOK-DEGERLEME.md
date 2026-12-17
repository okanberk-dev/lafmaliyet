# Stok değerleme: ilk giren ilk çıkar (FIFO)

Sahibin isteği (26 Ekim 2026): "maliyeti stoktan düşerken önce giren önce çıkar gibi mantıkla yap". Bu belge ay sonu
stoğunun ve kâr-zararın mal maliyetinin nasıl değerlendiğini anlatır. Plan ve karar: [planlar/stok-fifo.md](planlar/stok-fifo.md).

## 1. Ne değişti, ne değişmedi

| Hesap | Yöntem |
| --- | --- |
| Ay sonu stoğu (Stok sayımı toplamı, Gelir-gider "Sonraki aya devreden mal") | **FIFO**, Ayarlar › Stok değerleme'deki başlangıç ayından itibaren (varsayılan Ekim 2026) |
| Kâr-zararın mal maliyeti (SMM) | açılış + alınan − kapanış; kapanış FIFO ile, sonraki ayın açılışı bu kapanış |
| Başlangıçtan önceki aylar | eskisi gibi: sayılan miktar × ay sonunda geçerli fiyat |
| Reçete, menü maliyeti, önerilen fiyat, zam uyarısı, fiyat etkisi, teorik maliyet, zayi, Tutarlılık tutarları | **değişmedi**: son alış fiyatı (yenileme maliyeti; fiyat kararı için) |

Stok satış satış düşülmez: ayda bir sayım yapılır (dönemsel envanter). FIFO bu yüzden **dönemsel** uygulanır: ayın
sonunda rafta kalan miktar sayılır, değeri faturaların sırasından bulunur.

Marina'nın **tahmini stoğu** ve kritik stok uyarısı ([STOK-TAHMINI.md](STOK-TAHMINI.md)) bu hesaplara girmez: yalnız
okur, sayımı, değerlemeyi ve mal maliyetini değiştirmez.

## 2. Yöntem

Önce giren önce çıktığı için rafta kalan mal **en son alınandır**. Her sayılan malzeme için:

1. **Havuz**: bu ayın faturaları en yeniden eskiye (fatura tarihi, aynı günde sonra girilen önce), ardından
   - son 12 ay içinde bu malzemenin en son sayıldığı aydan sonraki (boş bırakılmış) ayların faturaları ve o sayımın
     katmanları (o ay tükenmiş eski parti yeniden sayılmaz; arada bir ayın boş bırakılması bunu bozmaz);
   - 12 ayda hiç sayılmadıysa son 12 ayın faturaları (en yeniden eskiye).
   - O sayım FIFO başlangıcından önceki bir aydaysa katmanları yerine sayılan miktarın tamamı **tek parça, o ayın ay
     sonu fiyatıyla** taşınır (§5 "Başlangıç ayı"). Bu ayda ve aradaki boş aylarda fatura yoksa havuz kurulmaz:
     malzeme faturasız malzeme gibi bu ayın ay sonu fiyatıyla değerlenir.
2. Sayılan miktar (malzemenin kendi biriminde: gr, ml, adet) havuzun başından alınır; her parça kendi faturasının
   birim fiyatıyla (KDV hariç, iskonto düşülmüş) değerlenir.
3. Havuz yetmezse kalan miktar **ay sonunda geçerli fiyatla** (eski yöntemin fiyatı; "fallback").
4. Bu ayın katmanları (fallback hariç) sonraki ayın havuzuna taşınır.

Fatura tarihi esastır, eşitleme zamanı değil: 31 Ekim tarihli fatura Ekim'e girer, Kasım'da eşitlense de; 1 Kasım tarihli
fatura girmez.

**Partiler** (`src/server/data/purchase-lots-query.ts`): Paraşüt faturalarının hammaddeye bağlı kalemleri, fatura +
hammadde başına toplanır (miktar × bağlantı çarpanı, net tutar). Aynı faturadaki bedava satır birim maliyeti düşürür,
iade satırı netleşir. Miktarı eksi kalan ayrı bir iade faturası, tarihinde ya da öncesinde alınmış en yeni partilerden
düşer (her biri kendi birim maliyetiyle). "Fiyatı güncelle" kapalı ("Fiyat elle") bağlantının faturası gerçek alıştır,
partiye girer. Dışarıda kalanlar: kafe dışı fatura (Karaoke box, ortak hesabı) ve çarpanı şüpheli kalem (docs/PARASUT.md
5b). Çarpan şüphesi bağlantıyı ve bugünkü çarpanı izler: bağlantının bugünkü çarpanıyla onay bekleyen bir fiyat varsa
o ürünün bütün faturaları dışarıda (eşitleme yalnız en yeni faturayı değerlendirir; yenisi gelince eskinin önerisi
geçersiz kalır ama aynı yanlış çarpanı taşır), bugünkü çarpanla reddedilmiş fiyatın yalnız kendi faturası. Çarpan
düzeltilince eski çarpanla açılmış öneriler bir şey dışlamaz, faturalar yeni çarpanla girer. Su ve buz eski yöntemle
(faturası yoktur). Süzgeç ve toplama sorgusu tek yerdedir (`stockLotLineWhere`, `queryLotRows`); sürekli stok defterinin
fatura girişi ([STOK-DEFTERI.md](STOK-DEFTERI.md) §5) aynı sorgudan okur, kapsamı yalnız şubenin kendi faturalarıdır.

Aynı yüklem (`suspectFactorLine`, ortak SQL parçası) Paraşüt eşitlemesinin yazdığı **alınan miktarı** da (Tutarlılık;
`recomputePurchaseQuantities`) belirler (denetim 26 Eki, E-27): stok partileri ile "alınan" aynı kalemleri sayar.
Çarpanı onay bekleyen faturası olan malzeme Tutarlılık'ta "Fiyat onayı bekliyor" olur; o ayın oranı, farkı ve sapması
fiyat onayı karara bağlanınca hesaplanır (onay, red ve geri alma alınan miktarı hemen yeniden hesaplar). Eskiden bekleyen
koli / adet çarpanı (×150) "alınan"ı şişirip sapmayı dev bir zayi gibi gösteriyordu.

Mal alışı sayılmayan kategorideki ("Diğer", "Hizmet"…) faturanın hammaddeye bağlı kalemi de partiye ve "alınan"a girer
(denetim 26 Eki, E-07): sayılan stok o malı zaten içerir; partiden çıkarmak kâr-zararı düzeltmez, yalnız sayılan
miktarı ay sonu fiyatına iter. Eksik olan gelir-giderin mal alışıdır: böyle fatura Faturalar'da kontrol bekler ("Mal
alışı sayılmıyor"), kategorisi mal alışı yapılınca gelir-gider de onu sayar (docs/PARASUT.md 6b).

Faturası olmayan alım (elle girilen ya da içe aktarılmış fatura, nakit / market alımı, bağlanmamış Paraşüt ürünü) havuzda
görünmez: havuz yettiği sürece sayılan miktar eski faturalara dağılır, yalnız havuzun karşılamadığı kalan ay sonu
fiyatıyla. Tedarikçiye iade panele yalnız Faturalar'da elle girilmiş, kalemsiz eksi fatura olarak geldiyse (Paraşüt'te
giden iade e-faturası satış faturasıdır, eşitlemeye girmez; `src/server/parasut/returns.ts`) partiden düşülmez: iade
edilen mal havuzda kalır.

## 3. Örnek

Espresso çekirdeği, ay sonu fiyatı 450 ₺/KG; FIFO başlangıcı Eylül (ya da daha önce).

| Fatura | Miktar | Birim fiyat |
| --- | --- | --- |
| 2 Eylül | 10 KG | 250 ₺/KG |
| 20 Eylül | 5 KG | 300 ₺/KG |
| 15 Ekim | 3 KG | 400 ₺/KG |

- **Eylül sayımı 5 KG**: en yeni 20 Eylül faturası karşılar: 5 × 300 = 1.500 ₺. (2 Eylül partisi tükendi.)
- **Ekim sayımı 9 KG**: havuz = 15 Ekim (3 KG) + Eylül'den taşınan 5 KG @300. 3 × 400 + 5 × 300 = 2.700 ₺; kalan 1 KG
  faturası bulunamadı: 1 × 450 = 450 ₺. Toplam **3.150 ₺**. 2 Eylül'ün 250 ₺'lik partisi kullanılmaz.
- Eylül sayılmasaydı: havuz son 12 ayın faturaları; 9 KG = 3 × 400 + 5 × 300 + 1 × 250 = **2.950 ₺**.
- Eski yöntemle Ekim: 9 × 450 = 4.050 ₺.

Ekim'in mal maliyeti = açılış (Eylül kapanışı) + Ekim alışları − 3.150 ₺; Kasım'ın açılışı 3.150 ₺.

Başlangıç **Ekim** olsaydı Eylül eski yöntemle 5 × 450 = 2.250 ₺ kapanır ve Ekim'in havuzuna "5 KG · Eyl sayımından
450,00 ₺/KG" tek parça olarak girer: Ekim 9 KG = 3 × 400 + 5 × 450 + 1 × 450 = 3.900 ₺.

## 4. Ekranlar

- **Stok sayımı** (yönetici): toplam kartında "Değerleme: FIFO" rozeti, kapsam satırı ("Stok değerinin %86'sı
  faturalardan (FIFO), %14'ü ay sonu fiyatıyla."; iki pay 100'e tamamlanır, listede olmayan ek kalem varsa kalan "ay
  sonu fiyatıyla ya da ek kalemde elle girilen fiyatla"), satırın ⓘ işaretinde katmanlar ("2 KG · 18 Eki faturası 412,00 ₺/KG
  + 0,5 KG · 29 Eyl faturası 380,00 ₺/KG · 0,3 KG faturası bulunamadı: ay sonu fiyatıyla."). Birim fiyat tutar ÷ miktar.
  Formda değişen miktar sunucunun kuralıyla havuzdan değerlenir (`src/app/panel/sayim/logic.ts` `lineAmount`): kaydedince
  toplam değişmez. Sayılmamış ya da 0 sayılmış satırın birim fiyatı ay sonu fiyatıdır (ekran ve boş sayım formu aynı).
  Personele fiyat, tutar, katman ve havuz gitmez.
- **Ayarlar › Stok değerleme**: yöntem ve başlangıç ayı; sayımı olan her ay için şimdiki ve seçilen yöntemle kapanış,
  kâr etkisi ve faturadan gelen pay (önce / sonra önizleme). "Değişen ay" bütün sayımlı ayları kapsar (tablo son 12'yi
  gösterir); sayımı olmayan sonraki ayın açılışı da yazılır (o ayın kârı ters yönde), Gelir-giderde açılışı elle girilmiş
  ay etkilenmez. Telefonda "Faturadan" sütunu gizlenir. Kaydet işlem geçmişine "Stok değerleme: eski → yeni" yazar.
  Kapalı seçilirse her ay ay sonu fiyatıyla. Önizleme "Tümü"de ve Stok değeri alanının firma geneli kipinde işletme
  genelidir ("Tümü"nün sayımları ve Gelir-giderde elle girilmiş devirleri): ayar "Tümü"nün kâr-zararını değiştirir, şube
  görünümünün mal maliyeti sayıma bağlı değildir (denetim 21 Kasım #32). Şube seçili ve alan **Yalnız şube** kipindeyken
  (şube ayrımı parça 5) önizleme şubenin sayımları ve havuzuyla; kart bunu yazar, ayar yine firmanın.
- **Şube görünümü** (şube ayrımı parça 5, [SUBE.md › Alanlar: Tutarlılık, Mutabakat, Stok değeri](SUBE.md#alanlar-tutarlılık-mutabakat-stok-değeri-parça-5)):
  Stok değeri alanı **Yalnız şube** kipindeyken FIFO havuzu şubenin ve işletme genelinin faturalarıdır
  (`queryPurchaseLots(db, kapsam)`, `invoiceScopeWhere`); öbür şubenin ve şubesi seçilmemiş faturanın partisi yoktur,
  karşılanmayan miktar ay sonu fiyatıyla. Sayım kartı kapsamı yazar, faturalardan karşılanan pay %50'nin altındaysa
  uyarır. Firma geneli kipinde ve "Tümü"de havuz bütün faturalar (bugünkü gibi; şube tutarları aynı faturaları paylaşır).
- **Gelir-gider**: "Sonraki aya devreden mal" ipucu yöntemi söyler; elle girilen tutar her yöntemin önüne geçer. Yıl
  kartları (ciro, giderler, kâr / zarar, mal maliyeti oranı) bu aya kadar, POS cirosu girilmiş ayların toplamıdır
  (`yearTotals`, src/lib/calc/insights.ts; Genel bakış'ın yıl toplamı ve Claude'un yıl özeti aynı): bu ay sayılınca
  sonraki ayın açılış stoğu, ay başlamadan onun gideri gibi yıla girmez (denetim E-16). Cirosu girilmemiş ayın gideri
  ve ay sonu sayımı olmayan ay (mal maliyeti tahmini; yöntemiyle, §5) kartların altında not olarak yazılır. Tablonun yıl
  sütunu ve dışa aktarımın yıl sütunu aynı ayları toplar (inceleme B02-D4): cirosu girilmemiş ay tabloda kendi sütununda
  görünür ama yıla girmez; öyle bir ay varsa yıl sütununun başlığı "cirosu girilmiş N ay" der, dışa aktarımda başlık notu
  toplanmayan ayları sayar.
- **Sayımın KDV dahil değeri**: her malzeme Hammaddeler'deki kendi Alış KDV'siyle; listede olmayan kalemin malzeme
  kaydı yok, **gıdanın alış KDV'si**yle. Grupların olağan alış KDV'si Ayarlar › Oranlar'da: **Ambalajın alış KDV'si**
  (%20, sayımın Ambalaj grubu) ve **Gıdanın alış KDV'si** (%1, öteki gruplar; `alisKdvAmbalaj`, `alisKdvGida`,
  `groupVatRate`). Hammaddeler yeni malzemeye rafının oranını önerir; Alış KDV'si grubun oranından ayrılan malzeme
  (ör. Yenilebilir bardak %10) grubun başlığındaki ipucunda "faturasını kontrol edin" diye yazılır. Kodda gömülü olan bu
  iki oran 25 Kasım 2026'da ayara taşındı; varsayılan aynı (göç yok, satırı olmayan veritabanı varsayılanı okur), sayım
  tutarları değişmedi. Eskiden sayımın altında grup oranıyla ikinci bir "KDV dahil" satırı vardı; kaldırıldı.
- **Sayım listesi**: sayım birimi olan aktif malzemeler ve pasif olup aktif bir ürünün reçetesinde geçenler ("Pasif ·
  reçetede"; satıldıkça tüketilir, listeden düşse kalan stoğu 0 sayılırdı). Aktif ürünün reçetesindeki malzeme pasif
  yapılamaz (Hammaddeler önce reçetelerden çıkarılmasını ister, ürünleri listeler); kural `isCountable`
  (src/lib/ingredient-usage.ts), motor, sayım kaydı ve sayım ilerlemesi (Bugün, zil, ay sonu bildirimi, sabah e-postası:
  `countProgress`, aynı kuralın SQL'i `countableSql`) aynı kuralı kullanır (denetim E-04, inceleme B02-D1). Pasif
  malzeme bir yazımla aktif bir reçeteye girerse (ürün reçete kartından ya da sitenin "Satışta"sıyla yeniden aktif
  oldu, reçeteye yazıldı, öneri onaylandı, ürün kopyalandı) listeye bu aydan girer (`count_from` bu ay; Hammaddeler'de
  yeniden aktif yapılan kalem gibi), sayımı bitmiş geçmiş aylar "yarım" olmaz; migration 0043 eski satırlara aynısını
  yapar (B02-U2). Personel formunda bu kalemde "Pasif" yazmaz, "Satışta kullanılıyor, sayın" yazar. Sayımı, alımı, Paraşüt
  bağlantısı ya da zayi / ikram kaydı olan malzeme silinmez, pasif yapılır (E-28). Fiyatı girilmemiş ek kalem ("Listede
  olmayanlar") yöneticinin zilinde ve Bugün'de söylenir: kapanış stoğuna 0 ₺ girer (E-22).
- **Dışa aktarım (.xlsx)**: Sayım sekmesinin Not sütununda FIFO katmanları, Sayım Kayıtları'nda "Değerleme" sütunu.
- **Satışlar, Ürünler, reçete kartı**: "Reçete maliyeti son alış fiyatıyla (yenileme maliyeti): fiyat kararı için.
  Kâr-zararın mal maliyeti FIFO ile değerlenen sayımdan."

## 5. Dikkat

- **Başlangıç ayı** (denetim E-05): başlangıçtan önceki ayın kapanışı ay sonu fiyatıyla değerlenir ve başlangıç ayının
  açılışı odur. O sayım başlangıç ayının havuzuna eski fatura fiyatlarıyla (katmanlarıyla) girseydi, hiç tüketilmemiş
  malın son fiyat ile eski fatura fiyatı arasındaki farkı başlangıç ayının mal maliyetine bir kez yazılırdı (Ayarlar'da
  başlangıç her değiştiğinde yeniden). Bu yüzden önceki ayın sayımı tek parça, kendi ay sonu fiyatıyla taşınır: alımı
  ve kullanımı olmayan kalemde başlangıç ayının stok değişimi 0'dır. Bu parça "faturalardan" payına girmez (kapsam
  satırında ay sonu fiyatıyla kalan payda), ipucunda "Eyl sayımından … (FIFO başlangıcından önce: ay sonu fiyatı)"
  yazar. Ayarlar önizlemesi her başlangıç seçeneği için bu kuralla hesaplar (`valuationPreview(ay, başlangıç)`).
  Taşınan parça tek başına havuz kurmaz: başlangıç ayında ve aradaki boş aylarda faturası olmayan malzeme ay sonu
  fiyatıyla değerlenir. Karar yalnız pencerenin içindeki veriden verilir; malzemenin sonraki bir aydaki ilk faturası
  ya da 12 aydan eski bir fatura (sonradan kurulan Paraşüt bağlantısıyla gelenler de) kapanmış ayın değerini
  değiştirmez (inceleme B02-D2).
- **Kapanmış aylar**: başlangıç ayını geriye almak o aylardan itibaren stok değerini ve kârı değiştirir (önizleme
  gösterir). Başlangıçtan sonra gelen geç bir fatura, sonradan düzeltilen bağlantı çarpanı ya da onaylanan fiyat da
  FIFO'lu bir ayın değerini değiştirebilir: partiler her açılışta faturalardan yeniden türetilir.
- **Yanlış çarpan**: koli ↔ adet karışıklığı partinin birim fiyatını bozar. Onay bekleyen fiyatlar zaten dışarıda;
  Paraşüt › "Kontrol edilecek bağlantılar"ı gözden geçirin.
- **Kısmi kapsam**: faturası olmayan alımın payı kapsam satırında görünür; yüksekse bağlanmamış ürünleri bağlayın.

## 6. Vergi notu

VUK m.274: emtia maliyet bedeliyle değerlenir; maliyet bedelinin tespitinde **ilk giren ilk çıkar (FIFO)** ve
**ağırlıklı ortalama** kabul edilir, **son giren ilk çıkar (LIFO) kabul edilmez**. Bu panelin hesabı yönetim
amaçlıdır: **resmi defterler muhasebecinin yöntemini izler**. Muhasebeci ağırlıklı ortalama kullanıyorsa iki rakam
ayrışabilir (Vergi bölümünün SMM'si bu ayarı izliyordu; bölüm 27 Kasım 2026'da kaldırıldı). Yöntem bir kez seçilince tutarlı
uygulanmalıdır; değiştirmeden önce muhasebeciye danışın.

## 7. Kod

- Saf çekirdek: `src/lib/calc/fifo.ts` (`buildLots`, `takeNewestFirst`, `closingLayers`, `layersValue`, `valuationFor`,
  `openingLayer` ve `invoiceLayer`: başlangıçtan önceki sayımdan taşınan parça)
- Yükleyici: `src/server/data/purchase-lots.ts` → `loadDataset` (`Dataset.purchaseLots`, isteğe bağlı: tohum verisi ve
  golden testler partisiz, eski yöntemle)
- Motor: `src/lib/calc/engine.ts` `fifoLayersFrom` (başlangıç + ay + malzeme başına bellekli; `fifoLayers` Ayarlar'daki
  başlangıçla), `stockSheet` (`StockLine.valuation`,
  `layers`, `uncoveredQty`, `pool`, `fallbackUnit`), `valuationPreview`; `closingStock`, `pnlMonth`, Genel bakış, MCP
  ve dışa aktarım kendiliğinden izler
- Ayar: `Settings.stokFifoBaslangic` (`DEFAULT_SETTINGS` "2026-10"; veritabanında kapalı = "kapali"),
  `saveStockValuationStart` (src/server/actions/settings.ts)
- Testler: `tests/stok-fifo.test.ts`

## 5. Sayımı olmayan ayın mal maliyeti (sahibin kararı, 4 Kasım 2026)

Kâr-zararın (Gelir-gider) mal maliyeti sayımsız ayda artık "kapanış 0" değildir (`src/lib/calc/engine.ts` `stockFlow`,
`cogsConsumption`; tests/mal-maliyeti.test.ts):

- **Sayım aralığı**: iki bilinen kapanış (sayım ya da Gelir-gider'de elle yazılan devreden mal / sonraki ayın elle
  yazılan açılışı) arasındaki aylar, ya da verisi olan ilk aydan ilk sayıma kadarki aylar. Aralığın toplam mal maliyeti
  = açılış (yoksa 0) + aralıktaki alınan − aralığın sonundaki kapanış; aylara o ayın reçeteye göre tüketimi oranında
  dağıtılır. Ara ayların devri tahminidir: açılış + alınan − dağıtılan maliyet. Tüketim yoksa alınan mal oranında, o da
  yoksa hepsi aralığın son ayına. Önceki ayı da sayılmış ay eski hesapla (açılış + alınan − sayım) aynen çıkar.
- **Son sayımdan sonraki ay** (şu an süren ay): reçeteye göre tahmini = fire hariç tüketim × (1 + genel fire, Ayarlar
  %5) + ödenmezlerin tahmini malzeme maliyeti. Satışlar'daki "Malzeme + ambalaj" ürün fire payını içerir: fire bir kez
  sayılsın diye ürün fire payı çıkarılır (eşleşen reçeteli satırların malzeme toplamı ÷ maliyeti), genel fire eklenir.
  Satış listesi yoksa KDV hariç ciro × son satış ayının maliyet oranı. Tahmini kapanış = açılış + alınan − tahmini
  maliyet. Ay sonu sayımı girilince aralık dağıtımına döner.
- **Reçeteye göre tüketim**: malzeme + ambalaj (eski kasa satış listesi + laffogato.net online) + ödenmezlerin tahmini
  malzeme maliyeti (ödenmez ÷ (1 + KDV) × ortalama maliyet oranı; Tutarlılık'taki gibi). Ödenmezler ciro dışıdır:
  ciroya yazılmaz, yalnız malzeme maliyeti olarak tüketime girer.
- **Hiç bilinen kapanış yokken** (ilk aktarılan veri) ve bu aydan sonraki aylarda eski kural: kapanış 0.
- **Gösterim**: Gelir-gider'de mal maliyeti satırının altında ayın yöntemi ("sayım", "sayım aralığına dağıtıldı
  (tahmini)", "reçeteye göre tahmini"), hücrenin ipucunda hesabı; devreden malın altında "sayım" ya da "tahmini". Uyarı
  metinleri yönteme göre (`uncountedCogsText`).
- Vergi bölümü (yalnız sayımı kullanan vergi köprüsü) 27 Kasım 2026'da kaldırıldı ([arsiv/VERGI.md](arsiv/VERGI.md)).

