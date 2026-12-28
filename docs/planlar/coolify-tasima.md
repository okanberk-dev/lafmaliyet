# Veritabanının kendi sunucumuza taşınması

Panelin veritabanı Neon'da duruyordu; kullanım kotası dolunca Neon bağlantıları kapattı ve panel açılamadı. Bu belge
veritabanını kendi sunucumuza (Coolify) **eksiksiz** taşımanın yoludur. Panel şimdilik Vercel'de çalışmayı sürdürür; onun
taşınması sonraki adımdır (§ 7).

Belgede sunucu adresi, gerçek alan adı, kimlik, anahtar ya da parola yoktur; depo herkese açıktır. Örneklerdeki adlar
(`veri.deneme.test`) uydurmadır.

## 1. Kısaca

- Veriler kopyalanır, eski veritabanından **hiçbir şey silinmez**. Yeni kopyanın eskisiyle satır satır aynı olduğu
  kanıtlanmadan panel yeni yere geçmez.
- Taşıma sırasında panel birkaç dakika **yalnız okunur**: ekranlar açılır, kaydetmeye çalışan "Panel şu an yeni sunucusuna
  taşınıyor; birkaç dakika sonra yeniden deneyin" görür. Kasalar satışa devam eder; panele gönderecekleri her şey
  kendilerinde bekler ve sonra kendiliğinden gider.
- Parola hiçbir günlüğe, ekrana ya da mesaja yazılmaz. Adres de öyle; tek istisnası: veritabanına ulaşılamazsa sunucunun
  adı ya da adresi Vercel'in yalnız sahibin açabildiği çalışma günlüğündeki hata iletisinde görünebilir (Neon'da da böyleydi).
  Gerekenler, yalnız karşı tarafın açabildiği mühürlü kutularla gider.
- Bir şey ters giderse eski veritabanı olduğu yerde durur (§ 6).

## 2. Parçalar

| Parça | Nerede | Ömrü |
| --- | --- | --- |
| Yeni veritabanı | Coolify'da ayrı bir proje, Postgres 18, kendi iç ağında; dışarıya açılmaz | Kalıcı |
| Kapı | Coolify'da küçük bir aktarıcı (`scripts/tasima/compose.kapi.yml`): Vercel'deki panelin veritabanına şifreli ulaştığı tek yol. Sunucuda yeni port açılmaz, içeri yalnız panelin kullanıcısı girer | Panel de sunucuya taşınınca kaldırılır |
| Taşıma görevi | `scripts/tasima/gorev.mjs` (`compose.gorev.yml` ile): kopyalar, karşılaştırır, işaretler. Her başlatmada tek iş yapar (`KIP`) | Taşıma bitince kaldırılır |
| Panelin kodu | Hangi veritabanının kullanılacağı, yarım kopyaya geçmeme, taşınma sırasındaki yanıtlar (§ 3) | Kalıcı |

## 3. Panelin kodu

**Hangi veritabanı.** Karar tek yerdedir: `src/server/db/adres.ts`. Çalışan panel, göç (migration) ve bütün betikler oradan
sorar; adres değişkenlerini başka bir dosyanın okuması testle yasaktır (`tests/veritabani-adresi.test.ts`). Sıra:

1. `PANEL_DATABASE_URL`: yeni adres, açık yazılmış (panel de sunucuya taşındığında).
2. `PANEL_DATABASE_URL_SIFRELI`: yeni adres, mühürlü (panel Vercel'deyken). Yalnız panelin `AUTH_SECRET`'ı açar.
3. Bugünkü `DATABASE_URL` (yoksa `POSTGRES_URL`); göç ve betiklerde önce `DATABASE_URL_UNPOOLED`. `TASIMA_ALICI` tanımlıyken
   panelin kendisi de `DATABASE_URL_UNPOOLED` ile bağlanır: Neon'un önündeki havuz (PgBouncer) 1.26 sürümünden beri istemcinin eski
   `default_transaction_read_only` değerini geri kurar, havuzdan gelen panel donmuş veritabanına yazmayı sürdürebilirdi.

Boş değer verilmemiş sayılır. Yeni adres tanımlı ama açılamıyorsa (kutu bozuk, `AUTH_SECRET` başka) panel ve derleme açık bir
hatayla durur; **sessizce eskisine dönülmez**, yoksa kayıtlar iki veritabanına bölünürdü.

**Mühürlü kutu.** `src/lib/muhurlu-kutu.ts`: X25519, HKDF-SHA256, AES-256-GCM. Panelin anahtarı `AUTH_SECRET`'tan türer, ayrı
bir gizli saklanmaz. Görevin kendi kopyası `scripts/tasima/gorev.mjs`'dedir; ikisinin birbirini okuduğunu
`tests/muhurlu-kutu.test.ts` sınar. `AUTH_SECRET` değişirse mühürlü adres açılamaz: önce `scripts/adres-muhurle.ts` ile yeni kutu
hazırlanır (komut: [YEDEK.md](../YEDEK.md) § 15).

**Derleme** (`scripts/predeploy.ts`, `scripts/predeploy-tasima.ts`):

- `TASIMA_ALICI` tanımlıysa canlı derleme, veritabanına bağlanmadan önce iki satır yazar: `TAŞIMA panelin açık anahtarı: …` ve
  `TAŞIMA mühürlü eski adres: …`. Eski veritabanı kapalıyken de çalışır. İkisi de gizli değildir; kutuyu yalnız görev açar.
- Yeni adres tanımlıysa derleme önce bitmiş bir taşıma arar (yeni veritabanındaki `tasima.kayit`). Yoksa durur: yayındaki
  sürüm değişmez, hiçbir veritabanına yazılmaz. Varsa panelin geçişini bir kez işaretler (`tasima.kullanim`) ve göçü orada
  çalıştırır. O işaretten sonra taşıma görevi yeni veritabanına **bir daha yazamaz**.
- İlk geçişte iki şeye daha bakar: kopyada en az bir kullanıcı var mı (boş ya da yanlış bir veritabanının kusursuz kopyası da
  "eksiksiz" çıkar) ve eski veritabanı hâlâ salt okunur mu (kopyadan sonra yeniden açılmışsa oradaki yeni kayıtlar kopyada yoktur).
  İkisinden biri tutmazsa ya da eskisine bakılamazsa derleme durur. Eskisi `son`dan sonra temelli kapandıysa Vercel'e
  `TASIMA_ESKI_KAPALI=evet` yazılarak geçilir; o durumda eskisine kimsenin yazamadığından insan emin olmalıdır.
- İlk geçişi yalnız canlı derleme yapabilir; bilgisayardaki bir derleme işaret koyamaz.
- Günlükte yalnız `Veritabanı: eski` ya da `Veritabanı: yeni` görünür. Adres, kullanıcı ve parola, kütüphanelerin hata metinleri
  dahil, süzgeçten geçer (`scripts/gunluk-suzgeci.ts`).
- Eski veritabanı salt okunurken ona yayın yapılamaz; derleme nedenini düz yazıyla söyler. Yeni adresin yanlışlıkla silinmesi
  paneli bu yüzden eski veritabanına geri götüremez.

**Taşınırken** eski veritabanı salt okunurdur, her yazma Postgres'in `25006` koduyla düşer (`src/server/db/tasiniyor.ts`):

- Panelde kaydeden kişi yukarıdaki cümleyi görür (iki dilde: `src/lib/tasiniyor-metin.ts`). Yazdığı form açık kalır. Hata ekranına
  düşen sayfa da bunu söyler ve kendiliğinden yeniden dener; "Panel veritabanına ulaşamıyor" ekranı ve kota sözü çıkmaz.
- Dondurma anında açık bağlantılar kapatılır: tam o saniyede yüklenen bir ekran bir kez hata verebilir, yenileyince açılır.
- Kasaların, AsilPOS Uzaktan'ın ve sitenin yazdığı bütün uçlar `503` ve `Retry-After` döner; asla `4xx` ya da `200`. Kasa
  `503`'te kaydı saklar ve yeniden gönderir. Yeni eklenen uç bu kuralı atlayamaz (`tests/tasiniyor.test.ts`); gerçek salt okunur
  veritabanıyla denemesi `tests/tasiniyor-db.test.ts`.
- Sitenin üç haber ucu (`/api/orders/ping`, `/api/menu/ping`, `/api/karaoke/ping`) bunun dışındadır: veri taşımaz, "bir şey
  değişti" der ve veritabanına bakmadan `202` alır. Taşınırken gelen haberin işi düşer, site onu yinelemez. Kayıp olmaz: siparişler
  ve menü sitededir, ilgili ekran açılınca yeniden çekilir (§ 5, 3. madde).
- Önce dışarıya, sonra veritabanına yazan işler dışarıya hiç gitmez: sitenin menüsüne fiyat yazılmaz, Paraşüt'ün tek
  kullanımlık yenileme belirteci harcanmaz (harcanıp kaydedilemeseydi hesap yeniden bağlanmak zorunda kalırdı).

**Denetim.** `/api/health` hangi veritabanında çalışıldığını (`yer`: `eski` ya da `yeni`) ve sorgunun süresini (`ms`) söyler.
`DB_QUOTA_MB` yazılmamışsa kota yeni yerde 10 GB sayılır. Panelin kendi yedeği `tasima` şemasını taşımaz; yeni veritabanına yedek
yükleyen `npm run db:restore` geçiş işaretini kendisi koyar.

## 4. Günün sırası

Görev her adımda `KIP` ve **yeni bir** `KOSU` değeriyle başlatılır; aynı `KOSU` ikinci kez çalışmaz.

| # | Adım | Bitti sayılması için |
| --- | --- | --- |
| 1 | Panelin yeni kodu, yeni adres **olmadan**, canlıya çıkar | `/api/health` `yer: eski` der |
| 2 | Görev `anahtar` | Açık anahtar ve yeni veritabanının parola doğrulayıcısı yazıldı |
| 3 | Yeni veritabanı o doğrulayıcıyla açılır (aşağıdaki iki değişken **ilk açılıştan önce**) | Görev `kur` "tamam: yeni sunucu hazır" der; "healthy" tek başına kanıt değildir |
| 4 | Vercel'e `TASIMA_ALICI` (görevin açık anahtarı) eklenir, canlı derleme başlatılır **ve yayına çıkar** | Günlükte iki `TAŞIMA` satırı ve `✓ Taşıma günü: panel de havuzsuz adresle bağlanıyor` |
| 5 | Görev `kur` (panelin açık anahtarıyla), veritabanı bir kez yeniden başlatılır, `kur` bir kez daha, kapı açılır | Mühürlü yeni adres yazıldı; ikinci `kur` "Yeniden başlatma gerekmiyor" der |
| 6 | Görev `bak`, sonra `prova` | `bak` "ENGEL GÖRÜLMEDİ" der (bir kanıt değildir) ve saydığı notlar okunur; `prova` "EKSİKSİZ" der ve ne kadar sürdüğü bellidir |
| 7 | Mühürlü adres Vercel'e `PANEL_DATABASE_URL_SIFRELI` olarak, yalnız Production ortamına eklenir. **Yayın yapılmaz** | |
| 8 | Sakin bir anda görev `son` | `EKSİKSİZ: … birebir aynı` |
| 9 | Hemen canlı derleme | Günlükte `Veritabanı: yeni`; `/api/health` `yer: yeni` der |
| 10 | Görev `durum`, sonra § 5'teki denetimler | `durum` "`son`dan beri hiçbir şey yazılmamış" der; hepsi tamam |
| 11 | Ertesi sabah görev `durum` bir kez daha, sonra `kapat`; Coolify'da günlük yedek açılır, `TASIMA_ALICI` silinir | `durum` yine aynısını söyler |

Dikkat edilecekler:

- **3. adımda doğrulayıcı parola alanına yazılmaz.** Coolify oradaki `$` işaretlerini kabul etmez ya da değiştirir. Veritabanının ortam
  değişkenlerine, ikisi de "literal" (olduğu gibi) işaretli iki satır eklenir ve veritabanı ancak ondan sonra ilk kez başlatılır:
  `POSTGRES_PASSWORD` (doğrulayıcı) ve `POSTGRES_INITDB_ARGS=--locale-provider=builtin --locale=C.UTF-8`. Coolify'ın kendi "initdb"
  alanı kapsayıcıya geçmez. İkisi de yalnız boş diskte, ilk açılışta okunur; yanlış açılan veritabanının yerine yenisi açılır.
- **Eski veritabanı kapalıyken** 1. adım yapılamaz, sıra 2, 3, 4 (derleme düşer ama iki `TAŞIMA` satırını yazar), 5 olur. Eskisi
  açılınca yeni kod `TASIMA_ALICI` ile ve yeni adres **olmadan** canlıya çıkar (1. ve 4. adım birlikte), sonra 6'dan sürülür.
- **1. adım atlanmaz.** Taşınma cümlesi, kasalara `503` ve Paraşüt koruması yeni koddadır. Dondurma sırasında eski kod yayındaysa
  kasalar yine kayıt kaybetmez (`500` alıp saklarlar) ama panelde genel hata metni görünür ve Paraşüt bağlantısı kopabilir.
- **`son`, 4. adımın derlemesi yayında değilken başlatılmaz.** `TASIMA_ALICI`'sız derlenmiş panel havuzlu adresle bağlanır; havuz
  dondurmayı atlarsa `son` ile geçiş arasında yazılan kayıtlar eskisinde kalır, yenisinde olmaz.
- **Eski sekmeler.** Vercel'in Skew Protection'ı açıksa, açık kalmış bir sekme kendi açıldığı eski dağıtıma istek göndermeyi sürdürür; o
  dağıtım havuzlu adresle bağlanır ve dondurmayı atlayabilir. O gün kapatılır ya da 4. adımın yayınından sonra onun en uzun süresi
  kadar beklenir. 4. ve 9. adımdan sonra herkes panelin sekmesini yeniler; 9. adımdan sonra yenilenmemiş sekme "taşınıyor" demeyi
  sürdürür, kaydetmez. Yine de bir şey yazıldıysa `durum` bunu ve hangi tabloda olduğunu söyler: o kayıtlar yenisine elle girilir.
- **`bak` ve `prova` yanlış veritabanını reddeder:** göç kaydı, kullanıcısı, şubesi ya da hammaddesi olmayan bir veritabanı panelin
  sayılmaz. `bak` aynı sunucuda başka veritabanı varsa adını söyler; Neon'un öteki **dallarını** göremez, onlara Neon'un ekranından bakılır.
- **Sıralama farkı.** Yeni veritabanı bilerek `C.UTF-8` ile kurulur. Eskisininki başkaysa `bak` durur: satırlar ve sayaçlar bundan
  etkilenmez ama listelerin sırası ve harf araması değişebilir. Kabul ediliyorsa görev `YEREL_FARKI=kabul` ile yeniden başlatılır.
- **7 ile 9. adım arasında başka yayın yapılmaz.** Yeni adres tanımlı, taşıma bitmemişken her canlı derleme bilerek durur.
- **`son` sabah 07.15 ile 08.30 arasında başlatılmaz:** Paraşüt eşitlemesi 07.30'da, sabah işi 08.00'de çalışır; donmuş
  veritabanında ikisi de düşer ve o sabahın işi elle başlatılmak zorunda kalır. Gün sonlarının geldiği kapanış saatleri de uygun
  değildir.
- **Uzaklık baştan ölçülür.** Bir ekran veritabanına art arda çok kez sorar: panelin çalıştığı yer ile yeni sunucu arasındaki her 1 ms
  gidiş dönüş, olağan bir ekrana yaklaşık 50 ms, Genel bakış'a yaklaşık 140 ms ekler (provada 5 ve 20 ms uzaklıkla ölçüldü). Kapının
  kendisi ekran başına en çok 40 ms ekler. Panel de aynı sunucuya taşınınca bu bedel kalkar.
- Neon'un değişkenleri (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`) Vercel'de kalır. Önizleme dağıtımları onlarla eski veritabanına
  bağlanır; canlıya etkileri olmaz. Havuzlu adresle bağlandıkları için dondurmayı atlayıp eskisine yazabilirler: `kapat`a kadar önizleme
  açılmaz, yoksa `durum` onların yazdığını da gösterir.
- **Kapı** aynı adresten en çok 100 bağlantı geçirir: tek bir yabancı onu dolduramaz. Panelin bir örneği en çok 5 bağlantı açar; panel tek
  adresten çıksa bile 20 örneğe yeter, aşan istek hata alabilir. `DB_POOL_MAX` büyütülürse `compose.kapi.yml`'deki sayı da büyütülür. Sınır ancak Traefik gerçek
  istemci adresini görüyorsa işe yarar: komşu bir sitenin günlüğünde ziyaretçi adresleri birbirinden farklı olmalıdır (hepsi Docker'ın iç
  adresiyse sınır bütün dünyayı tek adres sayar ve paneli de kapatabilir; o zaman iki etiket silinir). Çok sayıda adresten gelen bir
  saldırıyı bu sınır durdurmaz; reddedilen her bağlantı kapının günlüğüne satır yazar, günlüğün döndüğünden emin olunur.

## 5. Geçişten sonraki denetim

1. `/api/health`: `ok: true`, `yer: yeni`. `ok: false` ise `neden` söyler: `ayar` mühürlü adres açılamadı, `kimlik` parola tutmadı,
   `adres` ya da `sertifika` kapıya ulaşılamadı ([BILDIRIMLER.md](../BILDIRIMLER.md) › Panel kapalıyken dış izleme). `ms` yeni veritabanının gecikmesidir; Neon'dakiyle karşılaştırılır.
2. Panelde giriş yapılır, bir deneme hatırlatıcısı eklenir ve silinir.
3. Ayarlar › AsilPOS: her şube son bağlantısını yeniler; bekleyen gün sonları gelir. Kasa beklemesini katlayarak uzatır, uzun
   süre kapalı kalan panele ilk gönderim birkaç saat sürebilir. Mağaza stoğu bildirimleri bir saate kadar gecikebilir. Siparişler, Karaoke
   ve Site menüsü ekranları birer kez açılır: taşınırken gelen haberler yinelenmez, ekran açılınca sitedeki güncel hâl çekilir.
4. Paraşüt ekranında elle eşitleme hata vermez.
5. Ayarlar › Yedek: elle yedek iner. Ertesi sabah otomatik yedek ve Ayarlar › Günlük işler yeşildir.
6. Coolify'da veritabanının ilk günlük yedeği alınmıştır.

Neon'daki eski veritabanı donuk ve dokunulmamış durur. En az bir ay sonra, yedekler görüldükten sonra ve yalnız sahibin
kararıyla kapatılır.

## 6. Geri dönüş

| An | Yapılacak | Kaybolan |
| --- | --- | --- |
| `son`'dan önce | Hiçbir şey; panel eski veritabanında çalışıyor. Yayın gerekiyorsa `PANEL_DATABASE_URL_SIFRELI` silinir | Yok |
| `son` yarıda kaldı | Görev dondurmayı kendisi çözer ve söyler; `durum` ile bakılır, donuk kaldıysa `geri`. O arada başka bir koşu dondurduysa ya da bitirdiyse eskisini açmaz, bunu yazar | Yok |
| `son` bitti, panel henüz geçmedi | Görev `geri`: işareti kaldırır, eskiyi yazmaya açar | Yok |
| Panel geçti, ilk dakikalar, yeni veritabanına hiçbir şey yazılmadı | **Önce** Vercel'de önceki dağıtıma dönülür, **sonra** görev `geri`. Görev yeni veritabanının değişmediğini kendisi denetler, değiştiyse durur; son denetimden önce panelin oraya yazmasını kapatır ki arada bir kayıt kaybolmasın | Yok |
| Yeni sunucu tamamen gitti, panel orada henüz kayıt tutmuyordu | Önceki dağıtıma dönülür, görev `YENI_SUNUCU_KAYIP=evet` ile `geri` | Yok |
| Panel yeni veritabanına yazmaya başladı | Eskiye **dönülmez**: yeni kayıtlar orada yok. Sorun yeni yerde çözülür; gerekirse yedekten yüklenir ([YEDEK.md](../YEDEK.md) § 8) | Yedekten sonraki kayıtlar |

Vercel'de önceki dağıtıma dönmek ortam değişkenlerini de o dağıtımın derlendiği hâline döndürür: eski dağıtım eski
veritabanına bağlanır. Dönülecek dağıtım 4. adımınkidir (`TASIMA_ALICI`'lı); daha eskisi havuzlu adresle bağlanır. Eski veritabanı donukken panel okunur, yazılamaz. `geri` önce, dağıtım sonra yapılırsa arada panel yeni
veritabanına yazmayı sürdürür: sıra bu yüzden değişmez. Geri dönüldükten sonra `PANEL_DATABASE_URL_SIFRELI` de silinir, yoksa sonraki
yayın durur.

## 7. Sonra: panelin tamamının taşınması

Veritabanı taşındıktan sonra panel Vercel'de çalışmayı sürdürebilir. Paneli de kendi sunucumuza almak için gerekenler aşağıda.
Değişkenlerin tam listesi [DEPLOY.md](../DEPLOY.md) § 9.1'dedir.

**Kodda eksik ya da Vercel'e bağlı olanlar**

| Konu | Bugün | Gereken | Dosyalar |
| --- | --- | --- | --- |
| Canlı mı, deneme mi | `VERCEL_ENV=production` arar. Tanımlı değilse uyarı e-postaları ve zildeki iş uyarıları sessizce kapanır, dal koruması ve göç kuralları çalışmaz | Coolify'da `VERCEL_ENV=production` ve `VERCEL_GIT_COMMIT_REF=main` tanımlanır; kalıcı çözüm ortamın kendi adı (ör. `PANEL_ORTAMI`) tek dosyadan okunur | `src/server/jobs/alerts.ts`, `src/lib/mcp/oauth.ts`, `scripts/predeploy.ts`, `scripts/predeploy-guard.ts`, `scripts/predeploy-tasima.ts` |
| Fotoğraf, belge ve yedek deposu | `BLOB_READ_WRITE_TOKEN` varsa Vercel Blob, yoksa klasör. Klasör sürücüsü çalışır | Kalıcı disk bağlanır, `PHOTO_DIR` ve `BACKUP_DIR` ona gösterilir. Blob'daki dosyaları klasöre indiren betik **yok**, yazılacak. Yedek aynı diskte kalmasın: sunucu dışına ikinci kopya da **yok** | `src/server/storage/drivers.ts`, `src/server/storage/photos.ts`, `src/server/backup/store.ts`, `src/server/staff-docs.ts` |
| Paket (image) | Vercel derler | `Dockerfile` **yok**. Derleme veritabanına ulaşmalı (göç derlemede çalışır) ya da göç başlangıç komutuna alınır; OCR dosyaları ve `drizzle/` pakete girmeli | `package.json`, `next.config.ts`, `scripts/predeploy.ts` |
| Zamanlanmış işler | Vercel Cron, iki iş | Coolify'ın zamanlanmış görevi: 04.30 UTC `/api/cron/parasut`, 05.00 UTC `/api/cron/gunluk`, `Authorization: Bearer <CRON_SECRET>`. Kontrol listesi işi GitHub'dadır, yalnız `PANEL_URL` değişir | `vercel.json`, `src/server/jobs/cron-auth.ts`, `.github/workflows/kontrol-hatirlatma.yml` |
| İstemcinin adresi | `x-forwarded-for`'un ilk değerine güvenir | Vekil (Traefik) dışarıdan gelen başlığı ezmeli; ezmezse herkes kendi adresini uydurup giriş ve istek sınırlarını aşar | `src/server/auth/rate-limit.ts` |
| Süre sınırı | Vercel uzun isteği 60. saniyede keser (`maxDuration`) | Kendi sunucumuzda kesen yoktur; işler kendi bütçesiyle biter. Vekilin zaman aşımı 60 sn'nin üstünde olmalı | `src/server/jobs/capped.ts`, `maxDuration` yazan yollar |
| Yanıttan sonraki işler | `after()` ve Vercel'in `waitUntil`'i | `next start`'ta `after()` çalışır; `waitUntil` yoksa kod kendini uyarlar. Kapanışta süren işlerin bitmesi için durdurma süresi en az 60 sn | `src/server/db/canli-tut.ts`, `src/server/errors/store.ts` |
| Bellekteki sınırlar ve önbellek | Örnek başına | Tek kapsayıcıda daha doğru çalışır. Birden çok kopya açılırsa istek sınırları ve Next'in önbelleği ortak değildir: tek kopya. Coolify yeni sürümü açarken eskisi kısa süre birlikte çalışır; `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` sabitlenir | `src/server/auth/rate-limit.ts`, `src/lib/ttl-cache.ts` |
| Sürüm | Hazır | `SOURCE_COMMIT`'i zaten okur | `src/lib/version.ts` |
| Yedekteki sürüm adı | `VERCEL_GIT_COMMIT_SHA` | `SOURCE_COMMIT` de okunmalı | `src/server/backup/core.ts`, `scripts/predeploy-tasima.ts` |

Neon'u uyutmak ve aylık kotasını korumak için kurulan seyrek yoklamalar (`src/lib/live-poll.ts`, `src/lib/ttl-cache.ts`) yeni
veritabanında gerekmez ama zarar da vermez; gevşetmek ayrı bir iştir.

**Sıra**

1. Yukarıdaki eksikler tamamlanır; panel Coolify'da aynı projede, deneme alan adıyla ve **ayrı, boş** bir veritabanıyla açılır. Deneme
   veritabanının adresi `DATABASE_URL`'e yazılır (sonunda `?sslmode=disable`), `PANEL_DATABASE_URL`'e **değil**: o ad yalnız taşınmış
   veritabanı içindir, bitmiş bir taşıma bulamayan derleme durur.
2. Değişkenler taşınır. `AUTH_SECRET` aynı kalır: değişirse Paraşüt bağlantısı, bildirim anahtarı ve iki adımlı doğrulama açılamaz.
3. Blob'daki dosyalar kalıcı diske indirilir, sayıları karşılaştırılır.
4. Sakin bir anda panel iç ağdan asıl veritabanına bağlanır. Parolayı kimsenin görmesi gerekmez: Vercel'deki kutu iç adrese çevrilir,
   çıkan değer yeni sunucudaki panele `PANEL_DATABASE_URL_SIFRELI` olarak girilir (`AUTH_SECRET` aynı kalır, `DATABASE_URL` silinir):

   ```bash
   PANEL_DATABASE_URL_SIFRELI='v1.…' AUTH_SECRET='…' IC_SUNUCU='<veritabanının iç adı>:5432' npx tsx scripts/adres-muhurle.ts
   ```

   İç ağda veritabanı TLS konuşmaz; betik adrese `sslmode=disable` yazar, elle yazılan adreste de o bulunmalıdır, yoksa panel
   bağlanamaz. `AUTH_SECRET` Vercel'den okunamıyorsa (Sensitive) kutu açılamaz: veritabanının kapsayıcısında `psql -U bakim -d panel` ile
   panele yeni parola verilir (`\password panel`), adres `PANEL_DATABASE_URL`'e açık yazılır
   (`postgres://panel:<parola>@<iç ad>:5432/panel?sslmode=disable`); Vercel'deki panel o anda bağlantısını kaybeder. Alan adları (`ladmin`, `yonetim`) yeni sunucuya çevrilir. Aynı anda iki panel
   çalışmasın diye Vercel'deki zamanlanmış işler kapatılır.
5. Kasalar, AsilPOS Uzaktan ve site alan adıyla bağlanır; alan adı değişmezse onlarda ayar gerekmez.
6. Denetim: § 5, ayrıca fotoğraf yükleme ve açma, sabah işi, telefon bildirimi.
7. **Kapı kaldırılır:** veritabanına artık yalnız iç ağdan ulaşılır. Vercel projesi bir süre durur, sonra sahibin kararıyla kapatılır.

Panelin sunucusu ile veritabanı aynı makinede olacağı için sunucu bozulursa ikisi birden gider: sunucu dışındaki yedek bu adımdan
**önce** kurulur.
