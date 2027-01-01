# Hız ölçümü (G1; 4 Aralık 2026)

KALANLAR § 4.7 G1: "önce ölçüm, sonra en yavaş üç yer". Bu belge ölçümdür; her iyileştirme ayrı PR'la gelir ve aynı ölçümle
sınanır. Sahibin isteği (§ 6.4 madde 19): "sistem hızlı ve güvenli olsun".

## Kaynak ve yöntem

- **Canlı veri:** Vercel Observability, proje `lafmaliyet`, Production, **27 Kasım 00:00 – 4 Aralık 09:00 (UTC)**, sunucu
  işlevlerinin süresi (`function_duration_ms`: isteğin sunucuda geçen süresi; ağ ve tarayıcı hariç), rota başına p50 (ortanca)
  ve p95, istek sayısı (27 Kasım – 4 Aralık). Salt okunur sorgu; değer ya da kişisel veri okunmadı.
- **Yorum:** p95'in hemen her rotada 1–1,5 sn olması büyük ölçüde **soğuk başlangıçtır** (ölçüm Hobby planında yapıldı, 5 Aralık 2026'dan beri plan Pro: [DEPLOY.md](../DEPLOY.md) § 8; işlev bir süre
  çağrılmayınca kapanır; ilk istek modülleri yeniden yükler). Rotaya özgü yavaşlık **p50**'de görünür. Önem = sayı × p50.
- **Tekrar:** aynı sorgu (Vercel MCP `create_observability_query`, metrik `vercel.function_invocation.function_duration_ms`,
  `groupBy: ["route"]`, `aggregation: "p50"` / `"p95"`) ya da Vercel › Observability › Functions.

## Sonuç (rota, istek sayısı, p50, p95; ms)

| Rota | Ne | İstek | p50 | p95 |
| --- | --- | ---: | ---: | ---: |
| `/api/canli` | Panelin canlı yoklaması | 4.682 | 132 | 1.596 |
| `/api/panel/pos/baglanti` | Kasaların 10 dk'lık yoklaması | 1.295 | 135 | 1.382 |
| `/panel/kasa` | Kasa raporu | 1.237 | 107 | 1.558 |
| `/panel/kontrol/[id]` | Kontrol listesi | 1.235 | 114 | 1.209 |
| `/panel/bugun` | Bugün | 913 | 80 | 1.363 |
| **`/panel`** | **Genel bakış** | **898** | **477** | **3.016** |
| `/panel/vardiya` | Vardiya | 751 | 118 | 1.160 |
| `/panel/siparisler` | Siparişler | 429 | 94 | 1.029 |
| `/panel/karaoke` | Karaoke | 425 | 78 | 1.226 |
| **`/panel/urunler/[id]`** | **Ürün kartı** | **423** | **446** | **2.870** |
| `/panel/receteler` | Reçeteler | 410 | 44 | 972 |
| `/panel/satislar` | Satışlar | 381 | 172 | 1.135 |
| `/panel/onaylar` | Onaylar | 343 | 61 | 1.218 |
| `/panel/urunler` | Ürünler | 258 | 84 | 1.943 |
| `/panel/hatirlaticilar` | Ödemeler | 256 | 121 | 1.295 |
| `/panel/urunler/fiyatlar` | Fiyatlar | 217 | 156 | **4.329** |
| **`/panel/ayarlar`** | **Ayarlar** | **203** | **692** | **3.479** |
| `/api/pos/gun` | Kasanın gün sonu paketi | 200 | **937** | 1.629 |
| `/api/foto/[id]` | Fotoğraf | 192 | 188 | 1.156 |
| `/panel/urunler/site` | Site menüsü | — | 709 | — |
| `/yonetim/giris` | Konsol girişi | — | 862 | 959 |
| `/api/menu/ping` | Siteden menü işareti | — | 1.336 | — |
| `/api/health` | Sağlık | 139 | 692 | — |

(— : ilk 30 rotanın dışında; p50 ayrı sorguda.)

## En yavaş üç yer (iyileştirme sırası)

1. **Genel bakış (`/panel`)** — en çok açılan yönetici ekranı, p50 477 ms (öteki panel sayfalarının 4–6 katı). Sayfa
   `loadModel` (bütün hesap modeli), yaklaşan ödemeler, şube ödemeleri, Paraşüt durumu, kasadan çıkanlar, kasa ve şube
   satırlarını bekliyor; ardından zam uyarıları, nakit planı, stok ve ay sonu ikinci bir `Promise.all`'da (iki tur bekleme).
   İçgörüler zaten kendi Suspense'inde. Bakılacak: ikinci turu birinciyle birleştirmek ya da Suspense'e almak, modelin
   tekrar kurulduğu yerler (aynı istekte `cache`), ölçüm `console.time` yerine sunucu zamanlama başlığıyla.
2. **Ürün kartı (`/panel/urunler/[id]`)** — p50 446 ms, p95 2,9 sn. Tek ürün için büyük olasılıkla bütün model ve satış
   geçmişi kuruluyor. Bakılacak: ürüne gerekenden fazla okunanlar, sıralı bekleyen okumalar.
3. **Ayarlar (`/panel/ayarlar`)** — p50 692 ms. Birçok kart (Paraşüt, AsilPOS, veritabanı boyutu, yedek, fotoğraf) aynı
   sayfada; veritabanı boyutu ve dış servis durumları sayfayı bekletiyor olabilir. Bakılacak: yavaş kartları Suspense'e
   almak (sayfa iskeleti hemen gelir).

Ayrı not (kullanıcı ekranı değil, sırada değil): `/api/pos/gun` p50 937 ms kasanın gün sonu paketidir, kasa arka planda
bekler; `/api/menu/ping` siteye giden çağrıyı bekler; `/yonetim/giris` parola özeti bilerek yavaştır. Fiyatlar'ın p95'i
(4,3 sn) site okumasından olabilir: Fiyatlar sayfası dördüncü aday.

## İlerleme

- **1. Genel bakış (0.39.1, dal `g1-genel-bakis`):** (a) şube seçiliyken nakit planı kartı şubenin modelini ve ödemelerini
  sayfanın okuduğunun üstüne bir kez daha okuyordu; `loadAreaCashPlan` artık sayfanın okuduğunu alır (`own`, yalnız kapsam aynıysa);
  şube kipinde bir tam veri okuması (`loadDataset`: bütün tablolar) eksildi. (b) Kritik stok ve onay bekleyen fiyatlar
  modelden önce başlar (önceden modelden sonra, ikincisi en sonda tek başına bekleniyordu). Firma kipinde ve "Tümü"de (a)
  zaten yoktu, (b) geçerli. Kanıt: aynı sonuç (`tests/sube-ayrimi-db.test.ts`: yeniden kullanılan model aynı planı verir,
  başka şubenin modeli yok sayılır); hız: yayından bir hafta sonra bu belgedeki canlı sorgu (yerelde `next build` makine
  yükü yüzünden koşulmadı).

- **2. Ürün kartı (0.39.2, dal `g1-urun-karti`):** sayfa altı sıralı beklemeyle açılıyordu (model → şubenin fiyatı → ürünün
  okumaları → şube listesi → Satıldığı şubeler → sitenin şube fiyatları → Menüde). Şube listesi modelle, şubenin fiyatı ve
  sitenin şube fiyatları model biter bitmez, Satıldığı şubeler ve Menüde kartları birlikte okunuyor: üç tur bekleme eksildi.
  Okunan veri ve kartın içeriği aynı (yalnız sıra). Hız: canlı sorgu.

- **3. Ayarlar (0.39.3, dal `g1-ayarlar`):** sayfa tek yükleme sınırındaydı: en yavaş kart (Yedek: Blob'daki otomatik
  yedeklerin listesi, dış istek; Veritabanı: boyut sorgusu; Günlük işler; Hata kaydı) bitmeden hiçbir şey görünmüyordu.
  Bu dört kart kendi sınırlarında (iki `CardSlot`); şube kipinde firmanın modeli ve ay listesi birlikte okunuyor. Kartların
  içeriği aynı. Hız: canlı sorgu (sunucu süresi değil, ilk görünüş öne gelir: Speed Insights'ın TTFB/FCP'si de bakılacak).

### Sağlık ucu (A13, 4 Aralık 2026; dal `a13-health`)

Akşam denetimi `/api/health`'i 1,9 sn ve `{"ms":1532,"cached":true}` gördü. Ölçüm (4 Aralık 17:4x, Frankfurt'tan dört
ardışık istek): ısınmış ucun yanıtı 0,21–0,39 sn (TLS ve bağlantı dahil), `select 1` 31 ms. Neden:

- **1,5 sn soğuk başlangıçtır, veritabanının gecikmesi değil:** yeni işlev örneğinin ilk bağlantısı ve beş dakika boşta
  kalınca uyuyan Neon'un uyanması. Neon bilerek uyanık tutulmaz (ücretsiz planın kotası; [BILDIRIMLER.md](../BILDIRIMLER.md)
  › İki iş birden durursa), bu bedel kalır. Yalnız ilk istek öder; sık yoklayan izleme onu hiç görmez ama kotayı yer.
- **Yanıt yanıltıcıydı:** önbellek beş dakika boyunca o ilk (soğuk) ölçümü `ms` diye yineliyordu. Şimdi `ms` ikinci,
  ısınmış `select 1`'in süresi; `ilkMs` ilk sorgununki (bağlantı ve uyanma dahil); önbellekten dönen yanıtta ölçümün yaşı
  `yasSn`. Yanıtın `ok` / `db` / `cached` alanları ve durum kodları aynı (dış izleme etkilenmez).
- **Soğuk başlangıcın modül payı:** düz yoklama günlük işlerin modülünü (`loadJobsOverview`: e-posta, alıcılar, yedek,
  kota) de yüklüyordu; artık yalnız `?isler=1`'de (`await import`). Kazancı canlıda ölçülmedi (soğuk örnek isteyerek
  üretilemiyor); sonraki G1 sorgusunda `/api/health`'in p95'i ve yanıttaki `ilkMs` bakılır.
- Pahalı ve yapılmayan: Neon'u uyanık tutmak (kota), uçu Edge'e taşımak (Neon sürücüsü ve `connection()` değişir).

## Her iyileştirme PR'ının kanıtı

- Önce/sonra aynı yerel ölçüm (canlı verinin kopyası `lm_yedek_prova` üzerinde `next build && next start`, sayfa başına 20
  istek, sıcak süreç, p50) ve yayından bir hafta sonra bu belgedeki canlı sorgu.
- Davranış aynı: sayfanın testleri ve "rakam değişmez" çıpası yeşil; Tuzla ve Marina'da aynı.

## Genel bakış gerilemesi ve hızlandırma (10 Aralık 2026; dal `panel-hiz`, 0.69.1)

**Canlıda görülen (Vercel Observability, sunucu işlevi p50, ms; 30 Kasım haftası → 7 Aralık haftası):** `/panel` 153 →
1.357, `/api/siparisler` 1.713 → 1.345, `/panel/faturalar` 200 → 334, `/api/foto/[id]` 194 → 270, `/api/canli` 129 → 132.

**Kök neden: yerelde üretilemedi, kanıtlı değil.** Aynı yöntemle (aşağıda) 5 Aralık'taki ana dal (`0280ff1`) ile bugünkü
ana dal (`8ac5ebe`) Genel bakış'ı aynı sürede ve aynı sorgu sayısıyla çiziyor: 1.021 ms / 440 SQL ve 1.002 ms / 440 SQL.
Yani sayfanın tam çizimi bu aralıkta pahalılaşmadı; sığ geçmiş (`f4f0645`, 2 Aralık) yüzünden daha eskisi denenemedi.
Rotanın p50'si tek tür isteğin değil, karışımın ortancasıdır: aynı rotaya tam sayfa (yerelde ~1.000 ms), istemci geçişi
(RSC, ~960 ms) ve uygulama kabuğu ön getirmesi (~51 ms) düşer. Ucuz ön getirmelerin payı düşerse ya da tam açılışlar artarsa
(ör. 7 Aralık'ta gelen "ana ekrandan uygulama gibi açılır", aşağı çekip yenileme) ortanca, çizim pahalılaşmadan sıçrar. Bu
bir **varsayımdır**; doğrulamak için canlıda `/panel`'in istek sayısı ve p50'si gün gün (6–8 Aralık) karşılaştırılmalı.
Ayrıca bu PR'dan sonra Next uygulama kabuğu ön getirmesini derlenmiş dosyadan deneyebilir (aşağıda 1): ucuz istekler rotanın
sayımından çıkarsa rota p50'si düşmeyebilir; karşılaştırmada p50 yanında toplam süre ve CPU'ya da bakılır.

**Yöntem:** `next build && next start` (yerel, 4 çekirdek, makine boşta), yerel Postgres `lm_hiz` (gerçekçi hacim: iki
şube, Temmuz–Aralık kasa raporları, ~3.600 fatura, 18 personel), yönetici oturumu (Tümü), yol başına 1 ısınma + 15 istek,
ortanca; SQL sayısı Postgres günlüğünden (`log_min_duration_statement = 0`), CPU sunucu sürecinin `/proc` sayacından.
`/api/siparisler` yerelde siteye bağlı değil (site adresi yok): ölçülen yalnız uçun kendi işi; canlıdaki süresi siteyi
beklemekten.

| İstek | main `8ac5ebe` | dal `panel-hiz` |
| --- | ---: | ---: |
| `GET /panel` (tam sayfa) | 1.002 ms, 440 SQL, CPU 1.180 ms | **492 ms**, 278 SQL, CPU 610 ms |
| `/panel` istemci geçişi (RSC) | 961 ms, 440 SQL | **448 ms**, 278 SQL |
| `/panel` uygulama kabuğu ön getirmesi | 51 ms, 28 SQL | **18 ms**, 0 SQL |
| `GET /panel/faturalar` | 553 ms, 119 SQL | **481 ms**, 93 SQL |
| `GET /api/canli` | 17 ms, 13 SQL | 17 ms, 12 SQL |
| `POST /api/siparisler` | 10 ms, 1 SQL | 8 ms, 1 SQL |
| İlk istek (sunucu yeni açılmış, `/panel`) | — | 1,36 sn (paketlenmiş drizzle-orm ile 1,48 sn) |

Ekranın içeriği aynı: Genel bakış'ın görünen metni main ile birebir (2.571 sözcük), ön getirme yanıtı yalnız ön getirme
ipucu bitleri ve derleme kimlikleriyle ayrılıyor. Pasifleşen kullanıcı ve oturum sürümü artınca: sayfa giriş ekranına
yönlenir (main ile aynı biçimde), canlı uç 401, eylem boş döner.

**Ne yapıldı, payı (her biri ayrı derlemeyle ölçüldü):**

1. **Ön getirme çizimi oturumdan önce durur** (`src/server/istek-ani.ts`, `connection()`): Partial Prefetching açıkken Next
   her sayfa çiziminde, aynı istekte bir de "çalışma anı ön getirmesi" çizip yanıta gömer (`app-render.js` ›
   `spawnRuntimePrefetchWithFilledCaches`). Önbelleksiz okumalar o çizimde zaten yanıta giremez; ama sayfanın sorguları
   yine atılıyordu. `connection()` o çizimde askıda kalır, gerçek istekte geçer. Pay: 411 → 278 SQL, 765 → 492 ms.
   Yan etki: derlemede oturum çerezi okunmadığı için Next rotaya "kabuğu derlenmiş dosyadan dene" ipucu koyar.
2. **drizzle-orm paketlenmez** (`serverExternalPackages`): node_modules'tan tek kopya; dosya izleme onu tesseract.js gibi
   işleve ekler (`.next/node_modules/drizzle-orm-*` ve `page.js.nft.json`'da 108 dosya). Pay: 678 → 492 ms (sıcak), ilk
   istek ~0,1 sn kısa.
3. **Oturum ve şube kütüğü çizimde bir kez okunur** (React `cache`): yalnız sunucu bileşeni çiziminde bellekler; eylemde,
   uçta ve betikte her çağrı yeniden okur (`tests/panel-hiz.test.ts` bunu Next'in Flight sunucusuyla dener). Pay: 440 → 411
   SQL.
4. **"Aynı gider iki kez" sadeleştirmesi bellekli** (sınır 5.000 ad): 7.163 fatura adı ×10'da 275 → 3 ms.
5. **Canlı uç** şube kapsamını ve kütüğü ilk turda okur: bir sorgu ve bir bekleme turu eksik.
