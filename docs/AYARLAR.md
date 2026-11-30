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

Kaydederken "Şu aydan itibaren" ya da "Yalnız bu ay" ve ay seçilir; varsayılan bu aydan itibaren (geçmiş aylar
değişmez). Geçmiş bir ay seçilirse o ay ve sonrası yeniden hesaplanır. Kapalı aya dokunan değişiklik reddedilir
(DONEM-KAPANISI.md). Şubeler ekranı şubenin bu ayki oranını gösterir.

## 2. Kurallar (kod: `src/lib/month-settings.ts`, `src/server/setting-versions.ts`; testler `tests/ay-ayarlari.test.ts`, `tests/ay-ayarlari-db.test.ts`)

- Sürümler `setting_versions` tablosunda: anahtar, şube (genel ayarda boş), başlangıç ayı (`from_month`), değer. Bir ayda
  geçerli değer başlangıcı o aydan önce ya da o ay olan en son sürümdür.
- Göç 0108 bugünkü değerleri ilk aydan (2000-01) geçerli ilk sürüm olarak yazdı: hiçbir ayın rakamı değişmedi. Kaydı
  olmayan anahtar varsayılanı okur; ilk değişikliği başlangıç değerini de sürüm olarak yazar.
- "Yalnız bu ay": ertesi aya eski değer yazılır. Önceki sürümle aynı değeri taşıyan gereksiz sürüm silinir.
- Değişiklik işlem geçmişine "İşveren SGK %15,75 → %19,75 (Ocak 2027'den itibaren)" biçiminde yazılır.

## 3. SGK işveren oranı (sahibin kararı, 30 Kasım 2026)

Maaşlar'daki işveren SGK oranı %15,75 kalır (eski tablodan; Gelir-gider ve Maaşlar bununla hesaplar). Yasal oran %19,75'tir
(%21,75 − imalat dışı işyerinde 2 puan Hazine indirimi); nakit planının SGK satırı yasal bordroyla bu oranı kullanır.
Fark Ayarlar'da ve Maaşlar'da açıklama satırı olarak görünür; **muhasebeciyle doğrulanacak** (ek teşvik olabilir).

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

Değer açıklanınca yalnız `src/lib/bordro/rules-2027.ts` › `ACIKLANAN_2027`'ye girilir (tek yer); PEK sınırları ve istisna
oradan türer, uyarı kendiliğinden kalkar. Tablosu olmayan yıl en son yılın değerleriyle hesaplanır ve aynı biçimde uyarır.
