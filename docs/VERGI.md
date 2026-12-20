# Vergi (sade, tahmin)

Sahibin isteği (13 Aralık 2026): "daha önce muhasebe vergi vs. dilimini kaldırmıştık ya onu da şirket tipi ekleme yap ve o
da geri gelsin … doğru bilgilerle ve basit bir şekilde getir." Vergi bölümü 27 Kasım 2026'da kaldırılmıştı (vergiyi
muhasebeci yürütüyor; eski belge [arsiv/VERGI.md](arsiv/VERGI.md)). 14 Aralık 2026'da **tek ekran** olarak geri geldi;
eski modül geri gelmedi.

**Her rakam tahmindir.** Her kartın altında "Tahmin; kesin rakam muhasebecinizde." yazar; beyanı ve kesin tutarı
muhasebeci yürütür. Panel Ödemeler'e kendiliğinden tutar yazmaz; asistan vergi rakamı üretmez, bu ekrana yönlendirir.

## Ekran

**Vergi** (`/panel/vergi`): menüde Kâr & ödemeler'in son satırı, sekmesiz, **yalnız yönetici** (müdür ve personel ana
ekranına döner; [ROLLER.md](ROLLER.md)). Komut paletinde "Vergi", "KDV tahmini" (`#kdv`) ve "Geçici vergi" (`#gecici`).

- **Firma geneli:** Türk lirasıyla çalışan şubeler birlikte; şube seçimi hesabı değiştirmez (vergi şubeye bölünmez,
  [SUBE.md](SUBE.md)). Yurt dışı ya da para birimi Türk lirası olmayan şube seçiliyken ekran kapalıdır ("Bu şubede
  kullanılmıyor"), o şubenin verisi hiçbir karta girmez.
- **Şirket tipi:** Ayarlar › Şirket tipi ([AYARLAR.md §9](AYARLAR.md)). Seçilmemişse aynı seçim ekranın en üstünde durur;
  kâr vergisi ve geçici vergi kartları rakam göstermez ("Şirket tipini seçin"). KDV ve maaş kartları tipten bağımsızdır.
- Tutarlar 100 ₺'ye yuvarlanır. Her kartta tek satırlık "Nasıl hesaplandı" (açılır).

| Kart | Ne | Nasıl | Son gün |
| --- | --- | --- | --- |
| KDV (geçen ay) | Ödenecek KDV; eksiyse sonraki aya devreden | Satış KDV'si (kasa cirosu ve online satış) − faturaların ve harcamaların KDV'si − önceki aydan devreden; devreden yıl başından (ya da hesap döneminin başından) zincirlenir. KDV-2 ayrı satır: faturalardaki tevkifat ve doğrudan yurt dışına ödenen sabit giderin (stopaj profili "İnternet reklamı, doğrudan yurt dışına" ya da "Yurt dışı hizmet") KDV'si, aylık tutar × kalemin KDV oranı (boşsa bölümün varsayılanı); yurt dışı hizmetin KDV'si aynı ay alışa eklenip indirilir | KDV-1 izleyen ayın 28'i; KDV-2 25'i |
| Yılın kâr vergisi | Bugüne kadarki kârın vergisi; yıl sürerken "bu hızla yıl sonunda" (biten ayların ortalamasıyla) | Gelir-gider'in yıl kârı. Şahısta ücret dışı gelir vergisi tarifesi; limited ve anonimde %25 kurumlar vergisi, asgari %10 notu ve muafiyet durumu, kâr payı stopajı %15 notu. Yıl bitince geçici vergilerle ödenen (tahmini) düşülür: beyanda kalan, şahısta iki taksit | Şahıs: beyan Mart sonu, ödeme Mart ve Temmuz sonu; kurum: Nisan sonu |
| Geçici vergi | Son biten çeyreğin tahmini | Yıl başından çeyrek sonuna kâr × (%15 şahıs, %25 kurum) − önceki çeyreklerin tahmini; eksiye düşmez | Dönemi izleyen ikinci ayın 17'si |
| Maaş vergileri ve SGK (geçen ay) | Muhtasar ve SGK | Personel bordrosundan: ücretin gelir ve damga vergisi + sabit giderlerdeki stopaj; SGK dört pay (asgari ücret desteği açıksa düşülmüş) | Muhtasar ve prim hizmet 26'sı; SGK'nın günü yazılmaz (aşağıda) |
| Vergi takvimi | Önümüzdeki 60 gün | Kanundaki gün; hafta sonuna ya da resmî tatile düşerse izleyen iş günü (VUK 18). KDV-2 satırı yalnız tevkifatlı alışı ya da doğrudan yurt dışına ödenen hizmeti olan ayın satırıdır (bu ay ve sonrası için: o aya kaydedilmiş tevkifatlı fatura ya da o ay yürürlükte olan yurt dışı sabit gider; ay bitmediği için tutarsız). Ödemeler'de aynı türde, o ayı karşılayan etkin hatırlatıcı varsa "Ödemeler'de var" (muhtasarda: Ödemeler'deki muhtasar seçimi "Muhtasar" olan; seçilmemişse başlığında muhtasar ya da stopaj geçen, kira stopajı değil; [BILDIRIMLER.md](BILDIRIMLER.md)), yoksa "Ödemeler'e ekle" (ekleme formu türün şablonuyla dolu açılır, tutarı yönetici yazar; KDV-2 şablonu yalnız bu bağlantıyla açılır. Ödemeler'in şablon kartları şirket tipine göre: şahısta kurumlar vergisi kartı yok, yerine yıllık gelir vergisinin 1. ve 2. taksit kartları; limited ve anonimde kurumlar vergisi kartı var, gelir vergisi kartı yok; tip seçilmemişse panel tipi tahmin etmez, kartlar eskisi gibi kalır. Bağlantı her tipte açılır) | — |

Bilinen sapmalar (ekranda kartın notu): kâr Gelir-gider'in kârıdır (kasa cirosu, yönetim verisi); beyandaki matrah mali
Z'ye, demirbaşın amortismanına ve indirilemeyen giderlere göre farklı olabilir. Karaoke box ve ortak adına alınan faturalar
KDV'ye girmez. Şahıs şirketi tek sahip sayılır (ortaklıkta kâr ortaklara bölünür; hesaplanmaz, ekranda bir cümleyle
söylenir).

Kod: kurallar `src/lib/vergi/kurallar-2026.ts` (yıl etiketli; yıl değişince yeni dosya, bordronun `rules-2027.ts` emsali;
tablosu olmayan yıl son yılın değerleriyle hesaplanır ve ekran uyarır), hesap `hesap.ts`, takvim `takvim.ts`, şirket tipi
`sirket.ts`, kartlar `kartlar.ts`; veri `src/server/data/vergi.ts`; eylem `src/server/actions/sirket-tipi.ts`. Testler
`tests/vergi-sade.test.ts` (rakam tablosu, geçici vergi, KDV zinciri, takvim), `tests/vergi-sade-db.test.ts`,
`tests/vergi-kaldirildi.test.ts` (eski modülün geri gelmediği). Tarayıcı denemesi `scripts/vergi-e2e.ts` (320, 768 ve
1280 px; seçilmemiş, şahıs ve limited; müdür açamaz; taşma ve 44 px).

## 2026 değerleri ve kaynakları

| Konu | Değer | Dayanak ve kaynak | Durum |
| --- | --- | --- | --- |
| Gelir vergisi tarifesi (ücret dışı; şahıs) | 190.000'e kadar %15 · 400.000 %20 · 1.000.000 %27 · 5.300.000 %35 · üstü %40 | GVK 103; 332 Seri No GVGT (RG 31.12.2025); [GİB tarife 2026](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2Fgelir-vergisi-tarifeleri%2Fgelir-vergisi-tarifesi-2026.pdf) | doğrulandı |
| Kurumlar vergisi | %25 (7582 s. K.'nin %12,5'i yalnız sanayi sicilli üretim kazancına, 2027'den; kafeye uygulanmaz) | [GİB KV oranı 2026](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=DUYURU%2FUNIVERSAL%2F2026%2F2026_KurumlarVergisiOran.pdf); 7582 s. K. (RG 04.06.2026) | doğrulandı |
| Asgari kurumlar vergisi | İndirim ve istisnalardan önceki kurum kazancının %10'u; ilk kez faaliyete başlayan şirket başladığı dönem dahil 3 hesap dönemi muaf (devir, birleşme, tür değişikliği muaf değil); şahsa uygulanmaz | KVK 32/C (7524 s. K.); [GİB rehberi 2026](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fonceki-dokumanlar%2F2026_YurtIci_Asgari_KurumlarVergisiRehberi.pdf) | doğrulandı |
| Geçici vergi, kurum | %25 | GVK mük. 120 | doğrulandı |
| Geçici vergi, şahıs | %15 (tarifenin ilk dilim oranı, kümülatif kâra) | GVK mük. 120; ikincil kaynak | **muhtemel** |
| Kâr payı stopajı | %15 (gerçek kişi ortağa dağıtılan kâr) | 9286 s. CBK (RG 22.12.2024) | doğrulandı |
| KDV-1 | İzleyen ayın 28'i (beyan ve ödeme) | EY, PwC mali takvim | doğrulandı |
| KDV-2 | İzleyen ayın 25'i | EY, PwC mali takvim | doğrulandı |
| Muhtasar ve prim hizmet | İzleyen ayın 26'sı | GİB süreler, SGK SSS | doğrulandı |
| Geçici vergi günü | Dönemi izleyen ikinci ayın 17'si (17 Mayıs, Ağustos, Kasım, Şubat; 4. dönem 7566 s. K. ile yeniden) | GVK mük. 120 (7566 s. K. m.2); [GİB süreler](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FBeyannameVermeveOdemeSureleri.pdf) | doğrulandı |
| Kurumlar vergisi beyan ve ödeme | İzleyen yılın Nisan sonu | GİB süreler, KV beyan rehberi 2026 | doğrulandı |
| Yıllık gelir vergisi (şahıs) | Beyan Mart sonu; ödeme Mart ve Temmuz sonu iki taksit | GİB süreler, GİB duyurusu | doğrulandı |
| SGK prim ödemesi | İzleyen ayın son günü | 5510 m.88 (panelin şablonu); resmî teyit bulunamadı | **doğrulanamadı** |

Ücretin tarifesi, damga vergisi (binde 7,59), asgari ücret ve SGK oranları bordronun kural dosyasındadır
(`src/lib/bordro/rules-2026.ts`; [AYARLAR.md §4](AYARLAR.md)).

### Kaynak bekliyor

Ekranda kesin gibi yazılmayan ya da resmî metni açılmadan kullanılan değerler (`kaynakBekleyenler`):

- **Şahsın geçici vergi oranı %15** (muhtemel): hesapta kullanılır; resmî metin teyit edilince işaret "doğrulandı" olur.
- **SGK prim ödeme günü** (doğrulanamadı): ekran günü yazmaz, "muhasebecinize sorun" der; takvimde de yok.

## Geri gelmeyenler

Vergi kârı ekranı ve belge sınıflandırması, demirbaş ve amortisman, kurallar ekranı ve elle değerler, muhasebeci kayıtları
ve düzeltmeler, devreden zarar, beyanname damgaları, muhtasarın üç aylık seçeneği; nakit planına vergi beslemesi, KDV kartı
ve "Ödendi" kaydı; zil, Bugün görevleri, sabah ve haftalık e-postanın vergi bölümleri; asistanın vergi rehberleri ve MCP
vergi yanıtları; dışa aktarımın Vergi sekmesi; şube payı; muhasebeci rolü. Eski tablolar (`tax_assets`, `tax_filings`,
`tax_adjustments`) ve sütunlar yerinde; okunmaz, dokunulmaz.

Eski alt adresler (`/panel/vergi/gelir-gider`, `/demirbas`, `/kurallar` ve altları) Vergi'ye yönlenir. Eski
`/panel?kaldirildi=vergi` bağlantısı Genel bakış'ı notsuz açar.

## Sahibe sorulacaklar

1. Şirket hangi tipte: şahıs, limited ya da anonim? Şahıs ise tek sahip mi, ortaklık mı? Limited ya da anonim ise ilk
   kez mi kuruldu (asgari kurumlar vergisi 3 yıl muaf)? Eski bölüm kurumlar vergisi varsayıyordu; panel tipi uydurmaz.
2. Kâr ve KDV tahmini hangi ciroya dayansın: Gelir-gider'in kasa cirosuna (bugün) mi, yazarkasa Z'sine ya da AsilPOS'un KDV
   dökümüne mi?
3. Karaoke box ve ortak adına alınan faturalar aynı vergi numarasında mı, tahmine girsinler mi? (Bugün: girmez.)
4. Ödemeler'deki vergi hatırlatıcılarına panel tahmini tutarı kendisi yazsın mı? (Bugün: yazmaz, yalnız gösterir.)
5. Kâr vergisi kartı "bugüne kadarki kârla" mı, "bu hızla yıl sonuna" mı hesaplasın? (Bugün: ikisi de, ana rakam bugüne
   kadarki.)
