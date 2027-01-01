# Ay bazlı ayarlar ve bordro kuralları

Son güncelleme: 17 Aralık 2026 (YAPILACAKLAR P5, KALANLAR L10; kapalı ay kavramı §5; hesap kuralı sürümü §7; Personel
bordrosu §8; hammadde kategorileri ve sayım grupları §10). Ekran: Ayarlar (/panel/ayarlar), Maaşlar › SGK oranları
(/panel/personel) ve Şubeler › POS oranı.

## 1. Ne değişti

Eski tablodan kalan "tek ayar" modelinde bir oran değişince geçmiş ayların rakamı da yeniden hesaplanıyordu. Artık parayı
etkileyen ayarlar **"şu aydan itibaren"** saklanır ve her ay kendi ayarıyla hesaplanır:

- Ayarlar › Oranlar: satış KDV'si, hizmet satışı KDV'si, POS komisyonu (kasa kartı olmayan ay), kartlı satış oranı, fire
  payı, ambalajın ve gıdanın alış KDV'si.
- Ayarlar › Personel yemek kartı: günlük tutar ve ayda gün.
- Maaşlar › SGK oranları: işçi SGK, işçi işsizlik, işveren SGK, işveren işsizlik.
- Şubeler: şubenin banka POS oranı (şube başına).
- Ayarlar › Hesap kuralı sürümü (yalnız yönetici; §7): rakam değiştiren kuralların ay ay hangi sürümle çalışacağı.

Ayarlar › Personel bordrosu (§8) ay bazlı değildir: yasal bordronun üç ayarı bütün aylara birden
uygulanır, kapanmış hesap kuralı sürümü 3 ayının rakamını değiştirecekse kayıt reddedilir.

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
satırı yasal bordroyla zaten %19,75'i kullanır. Hesap kuralı sürümü 3 aylarında (§7) Gelir-gider ve Maaşlar da yasal bordroyu
kullanır; o aylarda Maaşlar › SGK oranları salt okunurdur. Son kapalı aydan (§5: ekranın kapalı ayları) sonraki açık aylardan
birinin oranı yasal orandan farklıysa Ayarlar ve Maaşlar en eski o ayı ve farkı ("4 puan") yazar; sürüm 3 ayları
uyarıya girmez (o aylarda oran kullanılmaz ve girilemez). Kapalı aylar ve
öncesindeki açık aylar uyarıya girmez: o aylardan "şu aydan itibaren" girilen değişiklik kapalı ayların rakamını
değiştirirdi. Örnek (1 Aralık 2026): Temmuz–Kasım kapalı, Aralık %19,75 → uyarı yok; Aralık %15,75 kalsaydı "Açık Aralık
2026 ayında …" der.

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

Değer açıklanınca yalnız bir yere girilir: 2027 bordro kuralları dosyasındaki açıklanan değerler tablosuna (`ACIKLANAN_2027`: asgari ücret, gelir
vergisi tarifesi, asgari ücret desteği). PEK sınırları ve istisna oradan türer, uyarı kendiliğinden kalkar. Tablosu olmayan yıl en son yılın değerleriyle hesaplanır ve aynı biçimde uyarır.

## 5. "Kapalı ay" iki ayrı kavramdır

Panelde "kapalı ay" iki farklı kaynaktan gelir; ikisi karıştırılmasın:

| | Hesabı oturmuş ay | Dönem kapanışı |
|---|---|---|
| Kaynak | Veriden türer: bu aydan önce açık günü ya da Gelir-gider'de elle girişi olan ay (`closedDataMonths`, `src/app/panel/giderler/history-text.ts`); SGK uyarısında işletmenin ay bilgisinden (`sgkSettledMonths`: şube seçiliyken de Tümü'nün ayları, çünkü işveren SGK işletme geneli bir anahtardır ve sunucunun kuralı şubeden bağımsızdır) | Yönetici elle kapatır: Ayarlar › Dönem kapanışı (`loadClosedPeriods`, DONEM-KAPANISI.md) |
| Ekranda | Maaşlar'ın "kapalı aylar: Temmuz–Kasım 2026" cümlesi, Gelir-gider ve Maaşlar'ın kişi ve gider kilitleri | Ay seçicisinde "(kapalı)" ve seçilemez ay; Ay bazlı değişiklikler'de kilitli satır |
| Sunucuda ne kilitler | Kişinin maaşı ve sabit giderin geçmiş değişikliği (`dataMonths`, `src/server/data/data-months.ts`) | Ay bazlı ayarın değişikliği, kaldırılması ve geri alınması (`closedMonthIn`, `src/server/setting-versions.ts`); kapalı aya düşen fatura ve harcama |
| Açma | Açılmaz: veri oradadır | "Yeniden aç" (gerekçeli) |

Kurallar:

- **Uyarı ve açıklamalar ikisinin birleşimini okur** (`unionClosedMonths`, `src/lib/month-settings.ts`): Maaşlar › SGK
  oranları'nın "kapalı aylar" cümlesi ve Ayarlar ile Maaşlar'ın SGK yasal oran uyarısı (`sgkOffLegal`) aynı listeyi kullanır.
  Uyarının açık kuyruğu, birleşimdeki son kapalı aydan sonraki aylardır.
- **Sunucunun ay bazlı ayar kilidi yalnız dönem kapanışını okur; hesabı oturmuş aylar ay bazlı ayarda kilitli değildir.**
  Gerekçe: bu belgenin §1'i geçmiş bir ayın oranını düzeltmeyi bilerek sağlar (yanlış girilmiş KDV, POS komisyonu, SGK;
  seçici "o ayların rakamı yeniden hesaplanır" der) ve hesabı oturmuş ayın bir "yeniden aç" yolu yoktur: sunucuda kilitlemek
  geçmiş düzeltmeyi geri dönüşsüz kapatırdı. Rakamı kesin kalacak ayı korumanın yolu o ayı Dönem kapanışı'na almaktır:
  o zaman seçici de sunucu da reddeder. Bu yüzden Maaşlar'ın cümlesi "Bunlardan yalnız Dönem kapanışı'ndakiler
  seçilemez; öbür kapalı aylardan birini seçerseniz o ayın maliyeti yeni oranla yeniden hesaplanır" der.
- Uyarının önerdiği giriş (açık en eski aydan "şu aydan itibaren") hiçbir kapalı aya dokunmaz: kapalı ayların rakamı
  değişmez (`tests/ay-ayarlari.test.ts`).

## 6. Sürüm (1 Aralık 2026)

Ayarlar sayfasının en altında panelin sürümü ve yayına giren commit görünür ("Asil yönetim paneli 0.2.0 (6540111)"). Sürüm
`package.json`'daki `version`'dır (`src/lib/version.ts` onu okur; başka sürüm sabiti yok), commit Vercel'de
`VERCEL_GIT_COMMIT_SHA`, Coolify'da `SOURCE_COMMIT`'tir (ilk yedi hane); ikisi de yoksa yalnız sürüm yazılır. Satır yalnız
yönetici ekranındadır (Ayarlar'ı açabilen roller); kasa, site ve AsilPOS Uzaktan yanıtlarına eklenmez. Sürüm notları kökteki
`SURUM-NOTLARI.md`'de, Türkçe. Kullanıcıya dönük her değişiklik sürümü artırır (özellik ikinci hane, düzeltme üçüncü) ve oraya satır
ekler; CI'daki "sürüm uyarısı" işi `src/` değişip sürüm artmadıysa ya da notlar değişmediyse uyarır, işi düşürmez
(`scripts/ci/surum-uyarisi.mjs`, testi `tests/surum.test.ts`).

## 7. Hesap kuralı sürümü (EX1 PR 8, PR 9, PR 10; 1–2 Aralık 2026)

Rakam değiştiren her hesap kuralı (EX1 PR 9 ve 10) ay bazlı bir sürümle yürürlüğe girer: `hesapSurumu`, ay bazlı ayarlardan
biri (aynı `setting_versions` düzeneği; kod `src/lib/month-settings.ts` `CALC_VERSION_KEY`). **Sürüm 1 aylar (sürüm satırı
olmayan her ay, kapalı aylar dahil) bit düzeyinde bugünkü rakamlardır** (kapalı ay çıpası ve golden değişmeden geçer);
**sürüm 2 ve üstü aylarda tek kuruş politikası işler** (aşağıda). Kod değişikliği rakam değiştirmez: rakam yalnız sürüm 2 bir aydan
itibaren girilince değişir.

### Sürüm 2: tek kuruş politikası

- **Sürüm 2: tek kuruş politikası (EX1 PR 9; `tests/tek-kurus-surum2.test.ts`).** Yalnız ayın sürümü ≥ 2 ise (motorda tek
  kapı: `createModel › tekKurus`):
  - Gelir-gider'in hesaplanan her hücresi çıkışta kuruşa yuvarlanır, elle girilen değer olduğu gibi kalır. Bölüm toplamları,
    giderler ve ay kârı yuvarlanmış hücrelerden tamsayı kuruşta alınır (Σ hücre = bölüm, Σ bölüm = kâr, tam eşitlik).
  - Banka POS komisyonunun şube-ay parçası (kartsız ay dahil) kuruştur; "Tümü" şubelerin kuruşlarının toplamıdır.
  - Ciro KDV hariç kuruştur, KDV = ciro − net (`posNet`; gün gün olmayan dalda da). Online gelir satırları kuruştur.
  - Kasadan türeyen banka ve kartlı pay tutarlardan türetilir (Σ banka kartı ÷ Σ ciro), 4 ondalığa yuvarlanmaz; elle yazılan
    oran olduğu gibi kalır.
  - Satışlar'ın kartsız ay komisyonu Gelir-gider'in komisyonunu satırlara ciro payıyla bölür (`dagit`): Satışlar komisyonu =
    Gelir-gider komisyonu. Ayın cirosu girilmemişse satır formülünün toplamı kuruşa yuvarlanıp paylaştırılır. İki istisna,
    ikisi de kartlı dalın mevcut davranışıyla aynıdır: (1) süren ayda satış listesi kasa raporlarından kısaysa
    (`listPeriod`) ayın bugüne kadarki komisyonu listenin günlerine ait değildir, satır formülü (ciro × komisyon × kartlı oran)
    kalır ve Satışlar Gelir-gider'den ayrılır (liste kasaya yetişince eşitlenir); (2) Gelir-gider'de elle yazılmış
    `commission:pos` hücresi (ör. banka dekontu) Satışlar'a geçmez, Satışlar hesaplanan tutarı paylaştırır. Satışlar,
    Genel bakış ve açıklama metinleri bu eşitlik varken "Gelir-gider'in banka POS komisyonunun ciro payı (banka kartı payı,
    yemek kartı hariç)" der (`model.salesCommissionIsPnl`).
  - **Ara değerler ham kalır:** stok, devir, ürün maliyeti ve maliyet oranı zincirine yuvarlama sızmaz (yuvarlama yalnız çıktıda);
    "şube kırılımı" (`byBranch`) ve Genel bakış'ın reçeteye göre (teorik) sabit gider kırılımı bu değişikliğin kapsamı dışında ham.
  - Etki: hücre başına en çok yarım kuruş, ay kârında tipik olarak 0 – birkaç kuruş; Satışlar'da kartsız ayda komisyon ve brüt kâr
    Gelir-gider'e eşitlenmenin farkı kadar oynar (yüzlerce lira olabilir). Kasadan gelen payın yuvarlamasının payı
    ciro × oran × %0,005'i geçmez.
  - **Muhasebe paketi ve çalışma kitabının yıl sütunu da yuvarlanmadan sürüm 2 etkinleştirilmez** (`PR 11c`): bu ikisi
    burada değişmedi. Çalışma kitabının ay hücreleri ekranla aynı değerdir (motorun yuvarlanmış değeri); paketin kendi `r2`
    toplamıyla ve yıl sütununun kayan nokta toplamıyla olası kuruş farkları o işe kalır.
  - Geri alma: açık ayda sürüm satırı kaldırılınca rakamlar anında sürüm 1'e döner. Ay sürüm 2'de kapanırsa o ay sürüm 2'de
    sabittir; sürüm dalları kodda kalır, silinmez.
  - Etkinleştirme ayrı bir veri adımıdır (sahibin onayıyla, açık en eski aydan, günlüğe yazılarak); bu değişiklikte girilmedi.

### Sürüm 3: personel maliyeti yasal bordrodan

- **Sürüm 3: personel maliyeti yasal bordrodan (EX1 PR 10; `tests/personel-bordro-surum3.test.ts`).** Sürüm 2'nin bütün
  kurallarını taşır; yalnız ayın sürümü ≥ 3 ise (motorda tek kapı: `createModel › yasalBordro`) tam zamanlı kişinin maliyeti
  değişir:
  - Brüt, işçi kesintileri ve işveren payları Maaşlar › SGK oranları'yla değil, yılın bordro kuralıyla (§4) hesaplanır:
    `src/lib/bordro/payroll.ts` `legalPayslip` (netten brüt; gelir vergisi yıl içi kümülatif matrahla, asgari ücret istisnası,
    damga vergisi, PEK sınırı, işçi %14 + %1, işveren %19,75 + %2; SGK işveren payının elle değeri `tax.settings`'ten, nakit
    planı gibi; Ayarlar › Personel bordrosu, §8). Nakit planının bordrosuyla aynı işlev; işe başlama ayı girili kişide aynı tutar (boş kişide aşağıdaki fark). İşçi kesintileri = brüt − net (SGK, işsizlik, gelir ve
    damga vergisi); yol, prim ve yemek kartı brütleştirilmeden maliyete eklenir.
  - Tam ay bordrosu hesaplanır, Gelir-gider bugünkü gün oranıyla (açık gün ÷ ayın günü) ölçekler; Maaşlar tam ayı gösterir.
  - Kümülatif matrah (`legalCumPrev`) yılbaşında sıfırlanır ve kişinin ilk ayından başlar: işe başlama ayı, boşsa kişinin
    şubesinin ilk satış ayı (cirosu girilmiş ilk ay; "Tümü"de ve şube seçiliyken aynı ay), ikisi de hesap döneminin başından
    önce olamaz. Nakit planı aynı varsayımda görünümün ilk satış ayını kullanır ("Tümü"de işletmeninki): şube işletmeden sonra
    açıldıysa ve kişinin işe başlama ayı boşsa iki tutar ayrılabilir. İşletmenin ayı bilerek kullanılmaz: şube seçiliyken
    Marina'nın rakamı Tuzla'nın satışına bağlanırdı (şube ayrımı, `tests/sube-ayrimi-db.test.ts`). İşe başlama ayı boş kişide
    Gelir-gider'in personel hücresi yalnız varsayım rakamı etkiliyorsa uyarır (ilk satış ayı yılbaşından ve hesap döneminin
    başından sonraysa; ertesi yıl uyarı yok). Yılın bordro değerleri açıklanmadıysa (2027 gibi) aynı hücre "tahmin" uyarısı
    verir. Dikkat: işe başlama ayını, şubeyi ya da ilk satış ayını değiştirmek aynı yılın kapanmış sürüm 3 aylarının
    kümülatifini de değiştirir. Maaşlar'ın kaydı bunu reddeder (EX1 PR 10-b; `src/server/staff-legal-lock.ts`, kurallar
    `src/lib/calc/legal-lock.ts`, testler `tests/surum3-kapali-ay.test.ts` ve `tests/surum3-kapali-ay-db.test.ts`): kişi
    kaydı, bitiş ve maaş sürümü silme, Ayarlar › Dönem kapanışı'nda kapalı bir sürüm 3 ayının personel rakamını
    değiştirecekse geri alınır ve ileten "önce dönemi açın" der; rakam değişmiyorsa (ör. vergi dilimi aynı kalıyorsa) kayıt
    geçer. Bordro ayarları (hesap döneminin başı, SGK işveren payının elle değeri) da o ayların bordrosunu değiştirir;
    Ayarlar › Personel bordrosu'nun kaydı aynı kilitten geçer (§8). Önceki ayların (kapalı ve sürüm 1/2 aylar dahil) tam ay
    bordrosu yalnız kümülatif için hesaplanır; o ayların Gelir-gider'i kendi sürümünde kalır. Part-time ay matrahı artırmaz.
  - Maaşlar'ın Brüt, kesinti, işveren payı ve maliyet sütunları aynı işlevden (`model.legalInputOf`, `staffCost › legal`).
    Maaşlar › SGK oranları sürüm 3 aylarında salt okunur ve "Bordro kuralından" der; sürüm 1 ve 2 ayları için düzenlenebilir.
    Ayarlar › Personel yemek kartı'ndaki SGK cümlesi de bu ay sürüm 3'teyse bordro kuralını söyler; ikisinin "yasal orandan
    farklı" uyarısı sürüm 3 aylarını saymaz (aynı kural: `src/lib/month-settings.ts` `sgkRateMonths`).
    Varsayılan işveren SGK oranı (%15,75) değişmez.
  - Part-time (günlük ücret × gün) ve yemek kartı aynı kalır. "Tümü" şubelerin toplamıdır (her kişinin maliyeti iki görünümde
    aynı); personel hücreleri tam ayda kuruşu kuruşuna tutar, süren ayda Tümü'nün hücresi toplamın gün oranlı yuvarlaması
    olduğundan şube hücrelerinin toplamından 1 kuruş ayrılabilir (sürüm 2'den kalan durum); birkaç hücrenin toplamı olan
    personel bölümünde ve kârda fark 2 kuruşa çıkabilir. Hata değil, para hesabı aynıdır.
  - Ayarlar'ın etki önizlemesi (`src/app/panel/ayarlar/impact.ts`) bordro ayarlarını ve personelin şubelerinin ilk satış
    ayını (`firstSalesMonths`) taşır:
    sürüm 3 ayında da başabaşı Genel bakış'la aynıdır (`tests/ayni-rakam.test.ts`).
  - Etki: asgari ücret netinde fark yalnız SGK oranındandır (Maaşlar'daki oran %15,75 iken kişi başı ayda ~1.321 ₺); asgari
    ücretin üstündeki maaşlarda personel gideri yükselir, fark yıl içinde büyür (net 35.000: Ocak brüt 42.715,82, Aralık
    47.534,21). Etkinleştirme sahibin onayıyla, sürüm 2'den sonra, açık en eski aydan; bu değişiklikte girilmedi.

### Sürümün değeri, girilmesi ve kaldırılması

- **Değer:** tamsayı, en az 1, en çok 3. **Taban 1** = bugünkü kurallar: sürüm satırı olmayan her ay (kapalı aylar dahil) 1'dir.
  Yeni kurulum ve testler 1'de. `settings` tablosundaki bir `hesapSurumu` satırı okunmaz (taban hep 1; sürüm yalnız sürüm
  satırlarından gelir). 2 = motorda tek kuruş politikası (EX1 PR 9), 3 = sürüm 2 + personel maliyeti yasal bordrodan
  (EX1 PR 10).
- **Ekran:** Ayarlar › Hesap kuralı sürümü. Ayarlar sayfasının tamamı yöneticiye açıktır; müdür ve personel
  göremez ve eylem (`saveCalcRuleVersion`) `requireAdmin` ile başlar. Kart ve eylem genel ayar formunun (`saveSettings`) dışındadır.
  Açıklama metni sürüm 2'yi ve sürüm 3'ü sade dille anlatır (ne değişir, kapanmış aylar değişmez).
- **Yalnız "şu aydan itibaren":** "yalnız bu ay" kipi bu anahtar için kapalıdır (seçicide yok, sunucu da reddeder; `fromOnlyKey`).
- **Geriye dönmez:** önceki aydaki değerden küçük değer reddedilir; sonraki kayıtlı sürümden büyük değer de reddedilir (araya
  girince sonraki ay geriye dönerdi; önce o değişiklik kaldırılır). Saf denetim `versionChangeProblem`, sunucuda
  `applySettingChange` içinde; "Geri al" elle hazırlanmış düşen bir listeyle sürüm yazamaz.
- **Kapalı ay:** kapalı aya düşen giriş mevcut `closedMonthIn` ile reddedilir (§2, §5: yalnız Dönem kapanışı sunucuda kilitler).
  Açık en eski aydan "şu aydan itibaren" girilir; hesabı oturmuş ama Dönem kapanışına alınmamış ayları sunucu korumaz, bu
  yüzden etkinleştirme (PR 9, PR 10) bir veri adımıdır: sahibin onayıyla, önce kapanış kontrol edilerek girilir.
- **Kaldırma:** girilen sürüm Ay bazlı değişiklikler'den kaldırılır; o aylar tabana (1) döner. İşlem geçmişinde "Hesap kuralı
  sürümü sürüm 1 → sürüm 2 (Aralık 2026'dan itibaren)".
- **Motor:** `createModel` `stOf(ay).hesapSurumu`'nu `hesapSurumuAt(ay)` olarak dışarı verir; kural koduna iki bayraktan,
  `tekKurus(ay)` (sürüm ≥ 2) ve `yasalBordro(ay)` (sürüm ≥ 3; dışarıya `yasalBordroAt`) bakar (test, kaynakta kullanım yerlerini sayar ve src'de sürümü anan dosya listesini
  sabitler).
- Göç yoktur: `setting_versions.key` serbest metindir.

## 8. Personel bordrosu (6 Aralık 2026; kod `src/lib/bordro/settings.ts`, `src/server/actions/payroll-settings.ts`; testler `tests/bordro-ayarlari.test.ts`, `tests/bordro-ayarlari-db.test.ts`)

Yasal bordronun üç saklı ayarı Ayarlar › Personel bordrosu kartında (Personel yemek kartı ve QR menünün altında, kendi
Kaydet'iyle) düzenlenir. Kart bilerek ayrı bölüm: Oranlar, Reçete ölçüleri, Personel yemek kartı ve QR menü tek Kaydet'li
genel ayar formudur; bordro ayarları ay bazlı değildir ve kendi kilidiyle kaydedilir, formun ortasına girmez. Değerler eski Vergi bölümünün kaydında durur (`integration_state` › `tax.settings`; anahtar adı
uyumluluk için aynı kaldı). Vergi bölümü 27 Kasım 2026'da kalkınca bu üç alanı yazan ekran da gitmişti.

| Ayar | Ne değiştirir | Doğrulama |
|---|---|---|
| Hesap döneminin başı (işe başlama günü; varsayılan 25.06.2026) | Yasal bordronun yıl içi birikimli matrahı en erken bu aydan başlar: hesap kuralı sürümü 3 aylarının personel gideri (Gelir-gider, Maaşlar) ve nakit planının maaş ve SGK satırı | Takvimde olan gün; 2000'den önce ve gelecek yılın sonundan sonra olamaz |
| Asgari ücret desteği | Yalnız nakit planı: SGK priminden kişi başı günlük destek × 30 düşülür. Gelir-gider'e ve Maaşlar'a girmez | Evet / hayır |
| SGK işveren payı (%) | Boşsa kural tablosundan (%19,75). Elle değer sürüm 3 aylarının personel giderini ve nakit planını değiştirir; Maaşlar › SGK oranları'ndaki ay bazlı oranla ilgisi yoktur (o, sürüm 1 ve 2 aylarınındır) | Yalnız elle değiştirilebilen kural (`sgk.isverenOran`); %10 ile indirimsiz yasal oran (%21,75) arasında; %10'un altı büyük olasılıkla yüzde yerine kesir yazmaktır. Sınır yalnız değişen değere uygulanır: eski Vergi ekranının kabul ettiği (0 ile %21,75 arası) kayıtlı değer, alana dokunulmadıkça öbür alanların kaydını engellemez |

- **İşletme geneli:** ayar şube başına değildir; Tuzla ve Marina aynı değerleri kullanır, kart bunu söyler.
- **Yetki ve iz:** Ayarlar'ın öbür kayıtları gibi yalnız yönetici (`requireAdmin`; sayfa da yöneticiye açık). Değişiklik
  işlem geçmişine "Ayarlar" olarak "eski → yeni" düşer ("Hesap döneminin başı: 25.06.2026 → 01.07.2026", "SGK işveren payı
  (bordro): kural tablosundan → %18"); ayar işletme geneli olduğu için kayıt şubesizdir. Değişmeyen değer yazılmaz.
- **Birleştirerek yazım:** işlem anahtar başına danışma kilidiyle sıraya girer (kayıt satırı henüz yokken aynı anda gelen
  iki ilk kayıt da birbirini görür), kayıt satır kilidiyle okunur; eski Vergi kaydının bordroya ait olmayan alanları ve
  `overrides` içindeki öbür anahtarlar silinmez, yalnız üç alan değişir (`mergePayrollSettings`). SGK işveren payı
  değişmediyse kayıtlı girdi eski ekranın not, kim ve tarih alanlarıyla olduğu gibi kalır; kart dokunulmamış değeri hiç
  göndermez, 4 ondalıklı gösterimden geri gelen aynı değer de "değişmedi" sayılır (`keepsStoredRate`). Elle değer
  boşaltılınca yalnız `sgk.isverenOran` anahtarı çıkar.
- **Kapanmış ay kilidi (§7 sürüm 3):** motor hesap döneminin başını ve SGK işveren payını yalnız sürüm 3 ayında okur
  (`engine.ts` `legalInputOf`; sürüm 1 ve 2 aylarında okunmaz). Kayıt, yazımdan önce aynı işlemde her kişinin her kapanmış
  (Dönem kapanışı) sürüm 3 ayındaki maliyet anahtarını eski ve yeni ayarla karşılaştırır (`src/server/staff-legal-lock.ts`
  `assertPayrollSettingsKeepClosed`, Maaşlar'ın kilidiyle aynı `legalMonthKey`); bir kişinin rakamı değişecekse kayıt
  reddedilir, hiçbir şey yazılmaz ve ileti "önce dönemi açın" der. Asgari ücret desteği ve aynı ay içinde gün değişikliği
  motora girmediği için kapalı aya bakılmadan geçer.
- **Kapalı sürüm 1 ve 2 ayları değişmez** (motor o aylarda bu ayarları okumaz; Tuzla ve Marina ayrı denendi). Açık sürüm 3
  ayları ve nakit planı yeni ayarla hesaplanır.
- **Ekrandaki cümle:** kart, ayarın hangi aydan itibaren etkili olduğunu söyler: sürüm 3'teki ilk açık aydan itibaren
  personel gideri ve nakit planı ("Aralık 2026'dan itibaren …"); sürüm 3'te açık ay yoksa yalnız nakit planı; kapanmış
  sürüm 3 ayı varsa onu değiştirecek kaydın reddedileceği (`payrollEffectText`).

## 9. Şirket tipi (14 Aralık 2026; kod `src/lib/vergi/sirket.ts`, `src/server/actions/sirket-tipi.ts`; testler `tests/vergi-sade.test.ts`, `tests/vergi-sade-db.test.ts`)

Ayarlar › Şirket tipi (Personel bordrosu'nun üstünde, kendi Kaydet'iyle) Vergi ekranının kâr vergisi ve geçici vergi
kartlarını belirler ([VERGI.md](VERGI.md)). Seçenekler: Şahıs şirketi (gelir vergisi), Limited şirket (kurumlar vergisi),
Anonim şirket (kurumlar vergisi), Seçilmedi (varsayılan). Limited ve anonimde iki ek soru: şirket ilk kez mi kuruldu
(devir, birleşme ya da tür değişikliği değil) ve "evet"se kuruluş yılı; asgari kurumlar vergisi muafiyeti (ilk 3 hesap
dönemi) buna bakar. Tip seçilmemişken Vergi ekranında aynı seçim en üstte durur; kâr ve geçici vergi kartları rakam
göstermez. Seçim Ödemeler › Yeni hatırlatıcı'nın yıllık vergi kartlarını da belirler: şahısta gelir vergisinin iki
taksidi, limited ve anonimde kurumlar vergisi; seçilmemişse kartlar eskisi gibi ([BILDIRIMLER.md](BILDIRIMLER.md)).

- **Saklama:** bordronun kaydı (`integration_state` › `tax.settings`), alanlar `companyType` (`sahis`, `limited`,
  `anonim` ya da yok), `firstActivity` (`ilk` ya da `devir`; eski Vergi bölümünün alanı), `foundedYear`. Göç yok.
  Personel bordrosu'yla aynı yazım: danışma kilidi ve satır kilidi, bilinmeyen alanlar (bordro ayarları, eski Vergi
  alanları) korunur, yalnız üç alan değişir (`mergeSirketAyari`). Bozuk değer okurken "Seçilmedi"ye düşer.
- **Doğrulama:** kuruluş yılı 1900 ile bu yıl arasında; "ilk kez kuruldu" yanıtı yılsız kaydedilmez. Şahısta ya da
  Seçilmedi'de soru ve yıl kayıtlı hâliyle kalır (şirket yeniden kuruma dönerse yanıt kaybolmaz).
- **Yetki ve iz:** yalnız yönetici (`requireAdmin`); para birimi Türk lirası olmayan şube seçiliyken Ayarlar kapalı,
  eylem de reddeder. Değişiklik işlem geçmişine "Ayarlar" olarak şubesiz "eski → yeni" düşer. Değişmeyen değer yazılmaz.
- **Firma geneli:** tek değer, şube başına değil.

## 10. Hammadde kategorileri ve sayım grupları (17 Aralık 2026; kod `src/lib/ingredient-lists.ts`, `src/server/ingredient-lists.ts`, `src/server/actions/ingredient-lists.ts`; testler `tests/hammadde-kategorileri.test.ts`, `tests/hammadde-kategorileri-ekran.test.ts`, `tests/hammadde-kategorileri-db.test.ts`)

İki liste veritabanındadır (`ingredient_categories`, `count_groups`) ve Ayarlar'da iki kartta düzenlenir: ekleme, ad
değiştirme, sıralama, pasife alma, kullanılmayanı silme. Yalnız yönetici; her değişiklik işlem geçmişine şubesiz yazılır;
liste işletme genelidir. Göç `0142_hammadde_kategorileri` o güne kadar kodda duran on bir kategoriyi ve dokuz grubu aynı
sırayla yazar. Ekranın ve kaydın ortak kuralları fatura kategorileriyle aynıdır ([PARASUT.md](PARASUT.md) › 4a): bayat form
reddi, kaydın dönen listesi, ad temizliği, silme ile yazımın sıraya girmesi.

- **Kategori malzemenin türüdür** (Hammaddeler, reçete kartları, zayi, kasanın mal girişi); **sayım grubu** malzemenin Stok
  sayımı'ndaki başlığıdır. Aralarında kayıtlı bağ yoktur: ikisi de malzeme kartında ayrı seçilir. İlişkiyi malzemeler kurar:
  kart, kategorinin malzemelerinin hangi gruplarda, grubun malzemelerinin hangi kategorilerde olduğunu yazar; yeni malzemede
  kategori seçilince o kategorinin en sık kullanılan grubu önerilir, sayımda "Listeye ekle" de tersini yapar.
- **Anahtar ve ad ayrıdır.** Malzemede, stok defterinin dondurulmuş dönemlerinde ve bağlantı adreslerinde satırın anahtarı
  (`key`, ilk adı) durur ve değişmez; ekranda, çalışma kitabında (Gelir-gider'in tedarikçi açıklaması dahil), CSV'de ve
  kasanın mal girişi listesinde adı görünür. Ad değişince kayıtlara ve hesaba dokunulmaz. Stok sayımı'nın `?grup=` adresi ve
  süzgeci de anahtarladır: saklanan adres ad değişince aynı grubu açar; adresteki değer görünen ad ise süzgeç uygulanmaz.
- **Sıra** seçim listelerinin ve Hammaddeler'deki kategori dökümünün sırasıdır. Stok sayımı'nda ve çalışma kitabında gruplar
  malzemelerin sırasıyla gelir (önceki gibi): sayım kâğıdının sırası bu karttan oynamaz.
- **Pasif** satır yeni seçimde çıkmaz ve önerilmez; malzemesi olan pasif satır süzgeçte, sayımda ve raporlarda yerinde kalır,
  malzemenin bugünkü değeri düzenlerken korunur.
- **Silme** yalnız hiçbir malzemede kullanılmayan satırda; sayım grubu stok defterinin geçmiş bir döneminde (açılış ya da
  mühür) duruyorsa da silinmez. Deftere yazan işlemler (açılış dondurma, açılışa ekleme, mühür, yeniden mühür) listeyi
  paylaşımlı kilitler ve grubun durduğunu yeniden denetler: hesaptan sonra silinen grup deftere yazılmaz, işlem "biraz sonra"
  diye döner. Kodun anahtarıyla özel davrandığı satırlar silinmez: Ambalaj (ambalaj maliyeti ve alış
  KDV'si), Sos & Şurup ve Püre (pompa ölçüsü), AMBALAJ MALZEMELERİ (ambalajın önerilen grubu), Diğer ve DİĞER GIDA ÜRÜNLERİ
  (kategorisi ya da grubu bulunamayan yeni malzeme). Son ikisi pasife de alınmaz.
- **Hammadde formunda yazılan yeni kategori** aynı işlemde listenin sonuna eklenir ve işlem geçmişine ayrıca yazılır; aynı
  görünen ad (büyük/küçük harf, boşluk farkı) ya da satırın ilk adı var olan satıra gider, grup ve KDV önerisi de o satırla
  gelir; pasif satırı yeniden açmaz. Kurala uymayan ad ("=", "*", parantezle başlayan) kaydetmeden önce alanın altında yazar.
- Listede olmayan eski değer (elle yazılmış kayıt) kendi adıyla görünür ve çalışmaya devam eder (kategori Hammaddeler'de
  sonda, grup sayımda malzemelerinin sırasında); kart bunları ayrıca yazar, listedeki bir adın başka yazımı olduğu için
  eklenemeyenleri de ayırır. Aynı adla eklenen satır o değeri üstlenir, başka satır o adı alamaz. Değer kayıtlarda birkaç
  yazımla duruyorsa önce birebir yazılan, yoksa yalnız boşluğu farklı olan, yoksa sıralamada ilk gelen üstlenilir. Sayım grubuna "DİĞER" adı verilemez: grubu boş
  kalemlerin başlığıdır.
- Mağaza sayımı bu listeleri kullanmaz: orada başlık ürün kataloğunun kategorisidir ([MAGAZA-STOK.md](MAGAZA-STOK.md)).

## 11. İşlem geçmişi (21 Aralık 2026; kod `src/lib/islem-gecmisi.ts`, `src/server/data/islem-gecmisi.ts`, `src/server/actions/islem-gecmisi.ts`, `src/app/panel/ayarlar/older-activity.tsx`; testler `tests/islem-gecmisi.test.ts`, `tests/islem-gecmisi-db.test.ts`)

Ayarlar › İşlem geçmişi kartı (`#gecmis`) kim, ne zaman, neyi değiştirdi gösterir. Yalnız yönetici görür (Ayarlar
yöneticinindir; [ROLLER.md](ROLLER.md)). Kart açılışta sayfayla birlikte son 60 kaydı okur; arama, tür, kişi ve "Yalnız
asistanla" süzgeçleri bu 60 kayıt içinde, tarayıcıda çalışır. Kartın ilk açılışı (sorgu, satır, süzgeçler) bu bölümle
değişmedi.

- **Daha eski kayıtlar.** Kartın başlığındaki "Daha eski kayıtlar" düğmesi (ya da eşleşen işlem bulunamayınca "Daha eski
  kayıtlarda ara") kartı arşiv görünümüne geçirir; kartın arama metni ve türü yanında gelir. "Son işlemler" düğmesi kartın
  ilk hâline döner. Adreste aralığın iki ucu varsa (`?ara=…&bas=2026-11-23&bit=2026-12-20#gecmis`; İçgörüler'in "sık tükenen"
  bağlantısı) kart arşiv görünümü ve o özel aralıkla açılır. Arşivde süzgeçler sunucuda çalışır ve seçilen aralıktaki BÜTÜN kayıtlara bakar:
  - **Aralık:** bu hafta (pazartesiden bugüne), bu ay, geçen ay ya da özel (iki gün seçilir; en çok 366 gün, iki uç dahil).
    Günler kartın saat dilimindedir (Türkiye saati): günün ilk ve son anı dahil.
  - **Tür:** kartın tür listesiyle ve kartın kuralıyla (işlem adı küçük harfe çevrilir, türler sırayla denenir, ilk eşleşen
    kazanır, hiçbiri değilse "Diğer"). Liste tek yerdedir (`ACTIVITY_KINDS`): kart, süzgeç ve sunucu aynı listeyi okur.
  - **Kişi:** hesap seçilir; hesabın bütün kayıtları gelir, adını sonradan değiştirdiyse eski adla yazılanlar da. "Hesabı
    olmayan kayıtlar" sistemin ve hesap bağı tutulmadan önceki kayıtlardır.
  - **Ara:** işlem adında, ayrıntıda, kayıttaki adda ("Sistem" dahil), aracıda ("asistan") ve hesabın bugünkü adında ve
    e-postasında aranır. Büyük/küçük harf ve Türkçe harf duyarsızdır ("sut" "Süt"ü bulur); birden çok sözcükte hepsi geçmeli.
    `%` ve `_` harf olarak aranır. Kasanın eski adla yazılan satırları kartta göründüğü adla bulunur.
- **Sayfa ve sıra:** kayıtlar yeniden eskiye, 50'şer gelir; "Daha fazla" sonrakini ekler. Sıra (an, kimlik) azalan ve
  sayfalar son kaydın anı (mikrosaniyesiyle) ve kimliğiyle ilerler: aynı anda yazılan kayıtlar atlanmaz, iki kez gelmez.
- **Şube:** kartın kuralı. Şube seçiliyken yalnız o şubenin kayıtları; şubesiz kayıtlar (sistemin ve işletme geneli
  işlemler) yalnız "Tümü"de. Ayarlar'ın kapalı olduğu şubede (para birimi ya da şube tipi) eylem de reddeder.
- **CSV:** "Görünen listeyi CSV indir" yalnız o an yüklenmiş satırları indirir (aralığın hepsini değil; daha fazlası için
  "Daha fazla"). Sütunlar: Tarih, Kişi, Şube, İşlem, Ayrıntı. Şubesiz kaydın şubesi "İşletme geneli" yazılır. Dosya adı
  aralığın iki ucunu taşır.
- **Yalnız okur.** Kayıt silinmez, değiştirilmez; arama işlem geçmişine yazılmaz. Saklama süresi yoktur; yeni tablo, göç
  ya da dizin eklenmedi (sorgu `activity_log_at_idx` ile aralığı daraltır).

## 12. Dönem kapanışı: ayı kapatmadan önce açık işler (21 Aralık 2026; kod `src/lib/kapanis-oncesi.ts`, `src/server/actions/period-precheck.ts`, `src/app/panel/ayarlar/period-client.tsx`; testler `tests/kapanis-oncesi.test.ts`, `tests/kapanis-oncesi-db.test.ts`)

Ayarlar › Dönem kapanışı kartında (`#donem`) **Ayı kapat**'a basınca açılan pencere, seçilen ayın açık işlerini şube şube
gösterir: ay sonu stok sayımı (en üstte), satış raporu, açık gün ve POS cirosu, faturalar, aylık harcamalar ve su faturası
(işletme geneli, bir kez). Satırlar Genel bakış'ın "Bu ayın işleri" listesinin o şube seçiliyken görünen satırlarıdır,
her biri ilgili ekrana o ay ve şube seçili gider. Hiçbir şubenin görünümüne girmeyen faturalar (şubesi seçilmemiş ya da
"Yalnız not" kipinde işletme geneli; kontrol bekleyenler ve şubesi seçilmemişler) "İşletme geneli" başlığında bir kez,
"Tümü" seçili Faturalar bağlantısıyla. Açık iş varsa onay düğmesi **Yine de kapat** olur; yoksa pencere eskisi
gibidir. Okuma pencere açılınca ve yalnız seçilen ay için yapılır (sayfanın açılışı ağırlaşmaz); okunamazsa "Açık işler
okunamadı" notu çıkar, ay yine kapatılabilir. Kapanışın kuralları değişmedi; ayrıntı [DONEM-KAPANISI.md](DONEM-KAPANISI.md) § 4a.

## 13. Şubelerle sınırlı yöneticide Ayarlar (0.130.0; kod `src/app/panel/ayarlar/sections.ts`, `src/lib/yonetici-kapsami.ts`)

Kural [ROLLER.md › Şubelerle sınırlı yönetici](ROLLER.md#şubelerle-sınırlı-yönetici)'de. "İşletme geneli": bütün Türk lirası
şubeleri onun.

| Bölüm | Sınırlı yönetici |
| --- | --- |
| Görünüm, muhasebe paketi, işlem geçmişi, şubelerinin AsilPOS kartı, dışa aktarma (Yedek'in yerinde; yalnız kendi şubeleri), Kullanıcılar ve Şube ayarları bağlantıları | Açık |
| Oranlar, ölçüler, personel oranları, QR menü, şirket tipi, bordro, ay değişiklikleri, hesap kuralı, stok değerleme, kategoriler ve sayım grupları, site | Yalnız işletme geneliyle; değilse bölüm çizilmez |
| Gider kategorileri | İşletme geneliyle görünür, değiştirilmez: kategoriler her kasaya gider |
| Dönem kapanışı, günlük işler, hata kaydı, fotoğraftan okuma, asistan, veritabanı, yedek | Kapalı |

- **İşlem geçmişi:** kendi şubelerinin kayıtları ve kendi yaptığı şubesiz kayıtlar. Kişi seçicisinde yalnız bu kayıtları
  yazanlar vardır. "Daha eski kayıtlar" aynı kuralla çalışır.
- **Bildirim adresleri** Ödemeler ekranındadır: yalnız bütün şubeleri onun olan adres görünür ve yazılır
  ([BILDIRIMLER.md](BILDIRIMLER.md#şubelerle-sınırlı-yöneticinin-adresi)).

## 14. Asistanın hafızası (27 Aralık 2026; kod `src/app/panel/ayarlar/asistan-hafiza.tsx`, `src/server/actions/asistan-hafiza.ts`; testler `tests/asistan-hafiza.test.ts`, `tests/asistan-hafiza-db.test.ts`)

Ayarlar › Asistan kartının altında (`#asistan`), panel asistanına "Hatırla: …" diye yazdığınız kısa tercihler listelenir:
asistanın koyduğu kısa ad, sizin cümleniz (yazdığınız gibi) ve kaç kaydın dolu olduğu ("3 / 20 kayıt").

- **Sil** tek kaydı, **Hepsini sil** listenin tamamını siler; ikisi de onay ister, silinen kayıt geri gelmez.
- **Buradan eklenmez:** kaydetmek için panel asistanına tek satır olarak "Hatırla: raporlar kısa olsun" gibi yazılır
  ([ASISTAN.md](ASISTAN.md) › Hafıza).
- **Yalnız kendi kayıtlarınız:** başka bir yöneticinin listesi görünmez ve silinemez. Şubelerle sınırlı yöneticide kart yoktur (§ 13).
- Silme işlem geçmişine yazılmaz (kişisel tercih, işletme kaydı değil).

## 15. Asistanın kalıcı izinleri (kod `src/app/panel/ayarlar/asistan-izinleri.tsx`, `src/server/actions/asistan-izinleri.ts`; testler `tests/asistan-kalici-izin.test.ts`, `tests/asistan-kalici-izin-db.test.ts`)

Ayarlar › Asistan kartında, Hafıza'nın altında (`#asistan-izinleri`; bağlantı kapalı kartı açar ve bölüme iner), **yalnız asıl yöneticide**. Başta liste boştur ve asistan kendiliğinden hiçbir şey
yazmaz. Kuralları: [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.24.

- **Yeni izin:** iş (haftanın vardiyasını önceki haftadan kopyalamak, ürünü Tükendi yapmak, ürünü satışa açmak), vardiyada hangi hafta ve şube,
  üründe listeden ürün, haftanın günleri, vardiyada en çok kayıt (1–50) ve en çok para etkisi (₺), geçerlilik (7, 30, 60 ya da 90 gün).
  Aynı anda en çok 10 açık izin. 50'den çok boş hücre dolacaksa iş yazılmaz ve kart da açılmaz.
- **Çalışmadığı zaman:** Asistan anahtarı kapalıyken, Deneme modu açıkken, Fotoğraftan okuma kapalıyken ya da asistan sunucuda
  kapatılmışken izinler çalışmaz, yeni izin verilemez; bölümün başında nedeni yazar. Sunucuda kapatılmışken "Kartı aç" da çizilmez.
- **Listede** her iznin işi, şubesi, günleri, sınırları, son günü ve son çalışmasının sonucu yazar (Yapıldı, Onayınızı bekliyor, Yapılacak bir
  şey yok, Yapılamadı, Sonucu belirsiz; kartın sonraki hâli: Onayladınız, yapıldı; Vazgeçtiniz; Kartın süresi doldu; Geri alındı).
  **Kartı aç** o çalışmanın kartını asistana getirir: Onayla, Vazgeç ve 24 saat içinde Geri al oradadır.
- Parolanız ya da iki adımlı doğrulamanız değiştiyse ya da oturumlarınız kapatıldıysa satır bunu hemen yazar: izin artık çalışmaz, sabah işi
  kapatır. İsterseniz yeniden verirsiniz.
- **Kapat** hangi izni kapattığınızı yazıp onay sorar; kapanan izin bir daha açılmaz, yenisi verilir. Son kapananlar nedeniyle listenin altındadır.
- İzin vermek ve kapatmak işlem geçmişine yazılır.
