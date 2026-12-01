# Ay bazlı ayarlar ve bordro kuralları

Son güncelleme: 30 Kasım 2026 (YAPILACAKLAR P5, KALANLAR L10). Ekran: Ayarlar (/panel/ayarlar), Maaşlar › SGK oranları
(/panel/personel) ve Şubeler › POS oranı.

## 1. Ne değişti

Eski tablodan kalan "tek ayar" modelinde bir oran değişince geçmiş ayların rakamı da yeniden hesaplanıyordu. Artık parayı
etkileyen ayarlar **"şu aydan itibaren"** saklanır ve her ay kendi ayarıyla hesaplanır:

- Ayarlar › Oranlar: satış KDV'si, hizmet satışı KDV'si, POS komisyonu (kasa kartı olmayan ay), kartlı satış oranı, fire
  payı, ambalajın ve gıdanın alış KDV'si.
- Ayarlar › Personel yemek kartı: günlük tutar ve ayda gün.
- Maaşlar › SGK oranları: işçi SGK, işçi işsizlik, işveren SGK, işveren işsizlik.
- Şubeler: şubenin banka POS oranı (şube başına).

Ayarlar'ın üstünde ve Maaşlar › SGK oranları'nda "Şu aydan itibaren" ya da "Yalnız bu ay" ve ay seçilir; varsayılan bu
aydan itibaren (geçmiş aylar değişmez). Alanlar seçilen ayın kayıtlı değerini gösterir ve yeni değer onunla karşılaştırılır
(ör. Aralık'ta zaten %19,75 iken Kasım seçilip %19,75 yazılabilir). Geçmiş bir ay seçilirse o ay ve sonrası yeniden
hesaplanır. Kapalı aya dokunan değişiklik reddedilir (DONEM-KAPANISI.md). Şubeler ekranı şubenin bu ayki oranını gösterir.

Kayıttan sonraki "Geri al" sürümleri kayıttan önceki hâline döndürür (seçilen ayın eski değeri geri gelir); anahtar bu
arada yeniden değiştiyse ya da değeri değişecek bir ay kapandıysa reddedilir (değişecek aylar sunucuda önceki ve sonraki
sürümlerin farkından bulunur). Yalnız eklenen, silinen ya da değeri değişen sürüm yazılır; öbürlerinin kimin girdiği ve
notu korunur, değişikliğin sildiği ya da üzerine yazdığı sürüm asıl giren, not ve tarihle geri gelir (bunlar sunucunun
mührüyle taşınır; elle hazırlanmış istek başkasının adıyla sürüm yazamaz). Geri al iki adımdır (ay bazlı ayarlar, sonra öbürleri); ikinci adım düşerse ekran bunu söyler. Ayarlar › Ay bazlı değişiklikler kayıtlı her değişikliği listeler
(başlangıç değeri hariç); yanlış aya yazılan değişiklik oradan kaldırılır, o aylar önceki değere döner. Şubenin POS
oranı kaldırılınca ya da geri alınınca şubenin sütunu bu ayın oranına çekilir (Şubeler listesi ve formu onu gösterir);
şube formu POS oranını yalnız değiştiyse gönderir. Tek şube seçiliyken liste yalnız o şubenin POS oranını taşır (öbür
şubeler Tümü'nde); birden çok fiziksel şube varken fiziksel şube görünümü bunu yazar.

## 2. Kurallar (kod: `src/lib/month-settings.ts`, `src/server/setting-versions.ts`; testler `tests/ay-ayarlari.test.ts`, `tests/ay-ayarlari-db.test.ts`)

- Sürümler `setting_versions` tablosunda: anahtar, şube (genel ayarda boş), başlangıç ayı (`from_month`), değer. Bir ayda
  geçerli değer başlangıcı o aydan önce ya da o ay olan en son sürümdür.
- Göç 0108 bugünkü değerleri ilk aydan (2000-01) geçerli ilk sürüm olarak yazdı: hiçbir ayın rakamı değişmedi. Kaydı
  olmayan anahtar varsayılanı okur; ilk değişikliği başlangıç değerini de sürüm olarak yazar.
- "Yalnız bu ay": ertesi aya eski değer yazılır. Önceki sürümle aynı değeri taşıyan gereksiz sürüm silinir.
- Değişiklik işlem geçmişine "İşveren SGK %15,75 → %19,75 (Ocak 2027'den itibaren)" biçiminde yazılır.
- Bir ayın her rakamı ve metni o ayın ayarıyla okunur: Gelir-gider, Genel bakış ve
  kırılımları, Satışlar'ın maliyeti ve brüt kârı (ürünün maliyeti ayın fire'ıyla; ürüne özel fire korunur), online
  satışın malzemesi, reçeteye göre mal tüketimi (satış listesi olmayan ayda oran son satış ayından gelse de malzemenin
  her parçası, online'ın tahmini kısmı ve ciroya göre yol dahil, tek tabanda ayın fire ve KDV'siyle; fire bir kez; oran
  ayının "yalnız bu ay" değişikliği listesiz ayı değiştirmez),
  Sayım'ın KDV özeti, Maaşlar, Tutarlılık, asistanın ay özeti ve dışa aktarılan ay dosyasının Personel, Sayım ve
  Ayarlar sayfaları (Ayarlar sayfası "<ay> ayında geçerli" der). Gösterilen aylarda oran farklıysa açıklama "ay ay %10 /
  %20" yazar.
- Bu ayın ayarı yalnız bugüne ait şeylerde: ürün kartı, reçete maliyeti, önerilen fiyat, fiyat onayları ve ürün
  sıralamaları (en çok satanlar, kategori marjı: ürünün bugünkü fiyatı ve ayarıyla, geçmiş ayın yalnız adedi), yeni
  malzemeye önerilen alış KDV'si, kasa fiyat listesi, Ayarlar formu ve ileriye dönük nakit planı. Genel bakış'ın "En
  kârlı ürünler" ve Kategoriler sekmesi ile dışa aktarılan dosyanın Ürün Kârlılık sayfası ve Özet'in kategori sütunları
  bunu yazar ("bugünkü ürün kartı ve ayarlarıyla"; ayın ayarıyla brüt kâr Özet › Brüt kâr (indirim öncesi)).
- Tek şube görünümü genel ayarların sürümlerini ve yalnız o şubenin POS oranı geçmişini alır (şube ayrımı).

## 3. SGK işveren oranı (sahibin kararı, 30 Kasım 2026)

Ek teşvik yok: işveren SGK oranı yasal **%19,75**'tir (%21,75 − imalat dışı işyerinde 2 puan Hazine indirimi). Eski
tablodan gelen oran %15,75'ti. Kodun varsayılanı değişmez; bu bir veri adımıdır: birleşmeden sonra Maaşlar › SGK
oranları'nda açık en eski ay seçilip "şu aydan itibaren" %19,75 girilir. Kapalı aylar %15,75 ile kalır. Nakit planının SGK
satırı yasal bordroyla zaten %19,75'i kullanır. Son kapalı aydan sonraki açık aylardan birinin oranı yasal orandan
farklıysa Ayarlar ve Maaşlar en eski o ayı ve farkı ("4 puan") yazar. Kapalı bir aydan önceki açık aylar uyarıya girmez:
oradan "şu aydan itibaren" girilen değişiklik kapalı aya dokunur, reddedilir.

## 4. Bordro ve stopaj kuralları (kod: `src/lib/bordro/rules-2026.ts`, `rules-2027.ts`; testler `tests/bordro.test.ts`, `tests/bordro-2027.test.ts`)

Nakit planının maaş ve SGK satırı ile stopajlı sabit giderin net ödemesi yılın kural tablosunu kullanır. 2027 tablosunda
kanundan süren oranlar kaynaklarıyla yazılı: SGK işçi %14 + %1, işveren %19,75 + %2, ücretin damga vergisi binde 7,59,
kira ve serbest meslek stopajı %20, internet reklamı stopajı %15.

30 Kasım 2026 itibarıyla açıklanmamış değerler **tahmin edilmez**; 2026 değeriyle hesaplanır ve Ayarlar, Maaşlar ve Nakit
planı "2027 değeri henüz girilmedi (2026 ile hesaplanıyor)" uyarısını gösterir:

- asgari ücret (Asgari Ücret Tespit Komisyonu, Aralık sonu),
- ücretin gelir vergisi tarifesi (Gelir Vergisi Genel Tebliği, Aralık sonu; 2027 yeniden değerleme oranı %27,83),
- asgari ücret gelir vergisi istisnası (asgari ücret ve tarifeden türer),
- SGK prime esas kazanç alt ve üst sınırı (alt sınır asgari ücret, üst sınır 9 katı),
- asgari ücret desteği (2027 için kanun ya da karar gerekir).

Değer açıklanınca yalnız bir yere girilir: 2027 bordro kuralları dosyasındaki ACIKLANAN_2027 tablosuna (asgari ücret, gelir
vergisi tarifesi, asgari ücret desteği). PEK sınırları ve istisna oradan türer, uyarı kendiliğinden kalkar. Tablosu olmayan yıl en son yılın değerleriyle hesaplanır ve aynı biçimde uyarır.
