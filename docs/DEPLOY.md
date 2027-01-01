# Vercel'e kurulum

Uygulama tek bir Next.js projesi: frontend ve backend (Server Actions + API uçları) birlikte Vercel Functions
olarak çalışıyor. Veritabanı olarak Vercel Marketplace'teki Neon Postgres önerilir.

## 1. Kodu bir Git deposuna koyun

```bash
git init && git add . && git commit -m "L'Affogato paneli"
```

GitHub'da **gizli (private)** bir depo açıp kodu oraya gönderin. Depo kökü `lafmaliyet` klasörüyse Vercel'de
**Root Directory** olarak `laffogato` seçeceksiniz.

**Depo gizli kalmalı: kişisel veri taşır.** `tests/fixtures/baslangic/veri.json` panelin ilk kurulumundaki başlangıç
verisidir (Ekim 2026'da eski hesap tablosundan bir kez aktarıldı): maaşlar, kira, faturalar, tedarikçiler, satışlar.
Kişi adı taşımaz: personel "Personel 1", "Personel 2" diye geçer; şahıs tedarikçilerin ve açıklamalardaki kişilerin
adları 26 Kasım 2026'da uydurma adlarla değiştirildi, rakamlar aynı kaldı. Uygulama bu dosyayı kullanmaz (`src/` onu içe aktarmaz; `tests/eski-veri-adlari.test.ts`
tutar), canlıda boş veritabanına da kendiliğinden yüklenmez (§ 5). Yalnız yerel ve test veritabanını dolduran tohum
betiği (`npm run db:seed`, `scripts/seed.ts`) ve hesap motorunun altın testleri okur; rakamları değiştirilmez (testlerin
beklenen rakamları onlardan gelir). Depoyu herkese açık yapmayın. Dosyanın eski sürümleri git geçmişinde durur (26 Kasım
2026'ya kadar `src/server/db/seed/excel-data.json` adıyla): depo bir gün açılacaksa ya da dışarıyla paylaşılacaksa önce
geçmişten de silinmeli (ör. `git filter-repo`) ve testler kişisel olmayan bir veriye taşınmalıdır.

> Vercel CLI ile Git'siz de deploy edebilirsiniz: `laffogato` klasöründe `vercel` komutu.

## 2. Vercel projesi

1. vercel.com → **Add New… → Project** → depoyu seçin.
2. Framework: **Next.js** (otomatik). Root Directory: `laffogato` (gerekiyorsa).
3. Build komutu değişmez (`npm run build`). Bu komut önce migration'ları uygular ve hepsinin gerçekten uygulandığını
   doğrular (§ 7), ilk yöneticiyi, şube kütüğünü ve hazır kontrol listelerini bir kez yazar, sonra derler. Canlı
   derleme boş veritabanına başlangıç verisi **yüklemez**, uyarıyla sürer (§ 5). Önizleme derlemesi migration ve seed
   çalıştırmaz (§ 3); bekçiyi içeren commit'lerde `main` dışındaki bir dalın Production derlemesi hiç başlamadan durur
   (§ 7, "Production yalnız main'den"; bekçiden önce açılmış eski dallar durmaz, onların dağıtımları yeniden
   derlenmez).

## 3. Veritabanı (Neon)

1. Proje → **Storage → Create Database → Neon (Postgres)**.
2. Bölge: **Frankfurt (aws-eu-central-1)**. Fonksiyonlar `vercel.json` ile Frankfurt'ta (`fra1`) çalışıyor;
   Türkiye'ye en yakın seçenek bu.
3. Veritabanını projeye bağlayın. `DATABASE_URL` ve `DATABASE_URL_UNPOOLED` değişkenleri otomatik eklenir.

Veritabanı kendi sunucumuzdaki Postgres'e taşınıyor: sıra, denetimler ve geri dönüş
[planlar/coolify-tasima.md](planlar/coolify-tasima.md); hangi adresin geçerli olduğu § 4 › **Veritabanının adresi**. Aşağıdaki
Neon'a özgü davranışlar taşınınca kalkar, kod ikisinde de çalışır.

**Uyuyan bağlantı ve Neon'un uyanışı.** Neon boşta kalan veritabanını uyutur; Vercel işlevi de istekler arasında
askıya alınır. Uyanıştaki ilk sorgu ölü sokete yazılabilir (`CONNECTION_CLOSED`, `ECONNRESET`), bağlantı hiç
kurulamayabilir (`CONNECT_TIMEOUT`) ya da Neon kimlik doğrulamada zaman aşımı verir (`08P01` "Authentication timed out";
canlıda 24 Eki 2026). Panel bu hatalarda sorguyu bir kez daha gönderir (`src/server/db/retry.ts`): okumayı her bağlantı
hatasında; yazımı ve işlemi (transaction) yalnız hiçbir şey gönderilmeden düştüyse (bağlantı kurulamadı, Neon'un zaman
aşımı, gövdesi çalışmamış işlemin BEGIN'i). Günlükte `[db] bağlantı yenilendi (AUTH_TIMEOUT), sorgu yeniden gönderildi: …`
satırı olağandır; aynı istekte ikinci deneme de düşerse hata sayfaya ya da işe gider.

**İşlev askıya alınmadan önce havuzun kapanması (17 Ara 2026).** Canlıda 15–17 Aralık 2026'da tıklamalar arasında ~10
sn'den uzun bir ara olunca sayfanın ilk sorguları isteğin ilk 50–120 ms'inde `CONNECT_TIMEOUT`, Neon'un "Authentication
timed out"u ya da `ETIMEDOUT` ile düştü (bağlantı süresi 10 sn iken); yeniden deneme çoğunu örttü, ama iki günde 17 istekte
şube seçimi "Tümü"ye düştü. En olası sebep (kanıtlanmadı, canlıda doğrulanmayı bekliyor; `KALANLAR.md`) yanıttan uzun
yaşayan veritabanı işi (Next'in aynı istekte yarıda bıraktığı prefetch çizimi, iptal edilen gezinme, `after` içindeki iş):
Vercel işlevi yanıt bitince ve bekleyen `waitUntil` kalmayınca askıya alır, askıda zamanlayıcı ve soket durur; açılmakta
olan bağlantı uyanışta hemen düşüyor olmalı. Artık her drizzle sorgusu ve işlemi gönderildiği anda isteğin `waitUntil`'ine
eklenir (`src/server/db/canli-tut.ts`): kayıt sorgu sonuçlanınca idle_timeout + 0,5 sn (5,5 sn) daha sürer, o arada
postgres.js boştaki bağlantıyı kapatır; bu sorguların bağlantısı askıya alınan işlevde açık ya da yarım el sıkışmasında
kalmaz. İstemcinin doğrudan kullanıldığı iş (`$client`; yedeğin `reserve()`'ü, `/api/yedek` ve otomatik yedek) tutulmaz:
yarıda kesilen ya da hatayla düşen uzun bir yedek indirmesinden sonra bağlantı boşta kalabilir, onu yeniden deneme örter.
Bekleme işlevin son anına (maxDuration) 1 sn kala biter; son an bilinmiyorsa bitmeyen sorgu en çok 30 sn tutar. Bu yüzden
son sorgusu maxDuration'a ~6,5 sn'den yakın biten istekte (derin `/api/asistan`: 55 sn'ye karşı 60) boştaki bağlantı açık
kalabilir; onu da yeniden deneme örter. Vercel'in
`attachDatabasePool`'unun yaptığı budur, ama o postgres.js v4 ister; bağımlılık eklenmedi, aynı istek bağlamı doğrudan
okunur. Next'in `after` işlevi bilerek kullanılmaz: sayfa çiziminden çağrılınca yanıt kapanırken o çizimin evresini
değiştirir ve yarıda bırakılan prefetch devamlarında `connection()` / `cookies()` başka davranır. Sorgu gönderilirken saat
yalnız `performance` ile okunur, `Date` okunmaz: Next `cacheComponents`'ta `Date.now()`'ı eşzamanlı G/Ç sayar ve
prefetch çizimini yarıda keser. Bedeli: günlükteki istek süresi yaklaşık 5,5 sn uzar (bellek süresi, işlemci değil;
fazladan çağrı yok). Yayından sonra günlükte örnek başına bir kez `[db] sorgular işlevin ömrüne ekleniyor (` ile
başlayan bir satır görünmelidir; günlükte bu başlangıçla aranır. Beklenen `(vercel, son an biliniyor)`dır; `next`
Next'in bağlamının kullanıldığını, `son an bilinmiyor` son an yerine 30 sn'lik sınırın geçerli olduğunu söyler. Dört
biçimden biri görünüyorsa koruma çalışıyordur; hiçbiri görünmüyorsa çalışmıyordur (yeniden deneme yine korur). Her yeniden denemeden sonra `[db] düşen deneme … ms sürdü; işlevin ömrü …`
bilgi satırı gelir: `CONNECT_TIMEOUT`'la ~10 sn Neon'un gerçek uyanışıdır; ≥5 sn öteki hatalarda askıdan önce başlamış
bir sorgudur; 9 sn'den kısa `CONNECT_TIMEOUT` saat sıçramasıdır. Uyarı satırı (`[db] bağlantı yenilendi …`) değişmedi.

**Ön getirme çizimi şube kütüğünü okumaz (19 Ara 2026).** Oturum okuması Next'in aynı istekteki ön getirme çiziminde
baştan duruyordu (`istekAni`, `src/server/istek-ani.ts`), şube seçimi durmuyordu: o çizim şube kütüğünü veritabanından
okuyor, çizim yarıda bırakılınca bağlantısı yanıttan sonra kalabiliyordu. Artık şube seçimi de çerezden ve kütükten önce
durur (`src/server/branch-scope.ts` › `istekSecimiOkumasi`); ekranın gördüğü çizim, eylemler ve rota işleyicileri
etkilenmez. Çizim bitince Next o sözü `HANGING_PROMISE_REJECTION` ile reddeder; seçimi okuyan iki yer
(`requestBranchScope`, `currentBranchScopeDurumu`) ve para biçimi (`seciliParaDurumu`) bu reddi yutmaz, yeniden fırlatır:
yutsaydı ön getirme çizimi "Tümü"ye düşer ya da "kütük okunamadı" sayılırdı. Kütüğün kendi okuma hatası bugünkü gibi
"Tümü"ye düşer ve "okunamadı" sayılır. Yayından sonra günlükte `[db] şube kütüğü okunamadı (` ve `[para] seçili şubenin para birimi
okunamadı` ile başlayan satırlar azalabilir; `digest HANGING_PROMISE_REJECTION` içeren `[para]` satırı artık
görünmemelidir. Geri dönüş Vercel'in anında geri alması ya da değişikliği geri alan PR'dır
(testler: `tests/sube-kutugu-istek-ani-db.test.ts`, `tests/panel-hiz.test.ts`).

**İşlemin ortasında kopan bağlantı (28 Eki 2026).** Havuz bir işlemin bağlantısını gövde çalışırken de kapatabilir
(BEGIN geçti; canlıda 20 ve 28 Ekim 2026, `/panel`'den gönderilen bir eylemde). postgres.js 3.4.9 işlemi
`write CONNECTION_CLOSED …-pooler…:5432` ile hemen reddeder (drizzle'ın "Failed query"si olmadan), ama kendisi ölü
bağlantıya ROLLBACK ya da COMMIT yazmayı sürdürür: hemen ardından günlüğe yakalanmamış
`TypeError: Cannot read properties of null (reading 'write')` düşer ve o havuz yuvası işlev ölene kadar bozulur
(sonraki istekler `connect_timeout`'u, 10 sn, bekleyip `CONNECT_TIMEOUT` alır; RST'de sonraki işlem hiç bitmez).
`src/server/db/retry.ts` bu yüzden işlem gövdesine korumalı bir istemci verir: bağlantı kapandıktan ya da işlemin bir
sorgusu bağlantı hatasıyla düştükten sonra gövdenin sorguları gönderilmez, aynı hatayla reddedilir; gövde bittiğinde
ROLLBACK da COMMIT de yazılmaz. İşlem yeniden denenmez (gövde çalıştı, dışarıya yazmış olabilir: Paraşüt belirtecinin
yenilenmesi işlemin içindedir): eylem bir kez hata verir. Kayıt yazılmamıştır (COMMIT gönderilmeden kopan bağlantının
işlemini Postgres geri alır); bağlantı tam COMMIT yoldayken koptuysa yazılmış olabilir, yeniden denemeden önce sayfa
yenilenip bakılır. Günlükte yalnız `write CONNECTION_CLOSED` satırı kalır; `reading 'write'` TypeError'ı yeniden
görünürse bu koruma aşılmış demektir (testler: `tests/veritabani-baglanti.test.ts`, sahte Neon'la
`tests/veritabani-baglanti-db.test.ts`). 28 Ara 2026'dan beri kusur sürücünün kendisinde de düzeltilir (aşağıda);
koruma ikinci kat olarak kalır, yedeğin ve geri yüklemenin doğrudan kullandığı istemciyi (`$client`) sürücü düzeltmesi
korur.

**İşin ortasında kapanan veritabanı (28 Ara 2026).** Bağlantı sorgu sürerken koparsa ya da sunucu bağlantıyı tek söz
söylemeden kapatırsa (arkasındaki veritabanı kapalı bir geçit) postgres.js 3.4.9 işi hiç sonuçlandırmıyor, saniyede
yüzlerce kez yeniden bağlanıyordu: istek işlevin süresi dolana kadar asılı kalıyordu; aynı anda kopan migration ise 0 çıkış
koduyla bitiyor, derleme bitmemiş migration'la sürebiliyordu. Sürücü artık kurulumda düzeltilir (aşağıda):

- Bağlantısı kopan sorgu ve işlem hemen düşer; hiçbir yazım ikinci kez gönderilmez. Okuma ve hiç açılamayan işlem bir kez
  yeniden denenir (`retry.ts`); sunucu ret nedeni söylüyorsa (kota, parola) hata o nedeni taşır.
- Sunucu tek söz söylemeden kapatıyorsa iş gönderilmemiştir: 0,1 saniyede bir yeniden bağlanılır, sunucu 5 saniye içinde
  dönerse iş geçer. Dönmezse iş `CONNECTION_CLOSED` ile düşer; o kesintide sonraki işler 5 saniyeyi baştan beklemez, ilk
  denemede düşer. Bir bağlantı açılınca ya da yarım dakika boyunca böyle bir kapanış olmayınca kesinti bitmiş sayılır,
  sonraki kesintide 5 saniye baştan başlar.
- Sunucu dinlemiyorsa (`ECONNREFUSED`) iş hemen düşer.
- İki durumda da art arda denemelerin arası en çok 5 saniyedir (sürücünün kendi sınırı 20 saniye;
  `src/server/db/index.ts`): uzun kesintide açılan sayfa kapalı ekranını birkaç saniye geç gösterebilir.
- Yarıda kalan yedekte kopan bağlantıya ROLLBACK gönderilmez, yanıtsız ROLLBACK en çok 5 saniye beklenir
  (`src/server/backup/core.ts`); günlük iş hatayı öbür hatalar gibi yazar.

Bağlantı sessizce yok olursa (ağ kesildi, kapanış iletisi hiç gelmedi) sürücü bunu bilemez: süren sorgu işlevin süresi
dolana kadar bekler. Testler: `tests/surucu-kopma.test.ts`, gerçek Postgres'le `tests/veritabani-baglanti-db.test.ts`.

**Sürücü düzeltmesi.** `scripts/surucu-yamasi.mjs`, `npm ci` ve `npm install`'ın sonunda kendiliğinden çalışır
(`package.json` › `postinstall`; CI, Vercel ve geliştiricinin bilgisayarı) ve `node_modules/postgres`'in iki
biçimindeki dört dosyayı düzeltir; her parçanın nedeni betikte yazılıdır. `postgres` bu yüzden tam sürümle (`3.4.9`)
sabittir. Kurulum betikleri kapalıysa (`--ignore-scripts`) ya da tek paket adıyla kurulduysa (`npm install <paket>`
projenin kendi betiğini çalıştırmaz) elle çalıştırılır: `node scripts/surucu-yamasi.mjs`; bağımlılıkları ayrı bir
adımda kuran bir Dockerfile, `npm ci`'dan önce bu dosyayı da kopyalamalıdır. Düzeltilmemiş sürücü canlıya çıkamaz:
`npm run build` en başta, veritabanına gitmeden `✗ Veritabanı sürücüsü düzeltilmemiş …` der ve durur; `next build`den
sonra derlemenin içindeki sürücüye de bakılır (CI'da "Yayın paketi" adımı).
`✗ Derlemede düzeltilmemiş veritabanı sürücüsü var …` çıkarsa saklanan derleme önbelleği eskidir: Vercel'de Redeploy
penceresinde "Use existing Build Cache" kapatılır, yerelde `.next` silinir.

Düzeltmeyi geri alan PR tek başına yetmez: saklanan `node_modules`'te düzeltilmiş dosyalar kalır (npm "up to date" der).
Birleştikten sonra Vercel'de önbelleksiz yeniden yayınlanır (Redeploy, "Use existing Build Cache" kapalı), yerelde
`npm ci` çalıştırılır. Instant Rollback eski derlemeyi olduğu gibi açtığı için bundan etkilenmez.

Sürücüyü bir gün güncellemek: `package.json`'da yeni tam sürüm yazılıp düz `npm install` çalıştırılınca kurulum
`✗ Veritabanı sürücüsünün düzeltmesi postgres 3.4.9 için yazıldı, kurulu olan …` diye durur; bu beklenir.

1. Yeni sürüm kusuru kendisi düzeltmiş mi: `package.json`'daki `postinstall` satırı ve `scripts/predeploy.ts`'teki
   `surucuHatasi()` denetimi (kalırsa testlerden biri yalnız sürüm numarası yüzünden düşer) bu deneme için silinir, `npm install`
   ve `npx tsx --test tests/surucu-kopma.test.ts` çalıştırılır. Geçerse düzeltmeye gerek kalmamıştır: betik,
   `postinstall`, `build`'in sonundaki denetim, `scripts/predeploy.ts` ve `scripts/ci/paket-denetimi.ts`'teki çağrılar
   ve `tests/surucu-yamasi.test.ts` kaldırılır. (3.4.12'de kusur duruyor; 4.x baştan yazıldı, ayrıca denenmeli.)
2. Düşerse betikteki parçalar yeni sürümün metnine göre gözden geçirilir, `SURUM` değiştirilir, silinen iki satır geri konur.
3. İki durumda da `npm test` ve veritabanı testleri (`npm run test:db`) geçmeden birleştirilmez.

**Önizlemeler ve migration.** `DATABASE_URL` hem Production hem Preview ortamında aynı veritabanını gösteriyor:
önizleme (PR) dağıtımları canlının verisini kullanır. Bu yüzden derleme öncesi hazırlık (`scripts/predeploy.ts`)
önizlemede **migration ve seed çalıştırmaz** (`! Önizleme dağıtımı …: migration ve seed atlandı`); migration yalnız
canlı dağıtımda, kod yayına çıkarken uygulanır. 21 Eki 2026'da bir önizleme, birleşmemiş bir dalın migration'ını
canlıya uygulamıştı. Sonucu: yeni sütun isteyen bir PR'ın önizlemesi o sütun canlıya gelene kadar hata verebilir;
canlı veri korunur. Önizlemelere ayrı veritabanı vermek için Vercel › Storage › Neon'da önizleme dalları açılır ve
Preview ortamına `MIGRATE_ON_PREVIEW=1` eklenir; o zaman her önizleme kendi dalına migration uygular.

**`claude/**` dallarında önizleme yok (26 Eki 2026).** O gün plan Hobby'ydi: ekip başına 24 saatte en çok 100 dağıtım
(`api-deployments-free-per-day`); 26 Ekim akşamı bu sınır doldu ve canlı dağıtımlar da reddedildi. Pro'da sınır günde
6000, saatte 450 dağıtım (Vercel › Limits, 17 Ara 2026'da okundu); kural yine de durur: her push bir derleme dakikası
harcar ve gereksiz önizleme CI'ı yeniden koşturur. Bu yüzden
`vercel.json` `git.deploymentEnabled` ile `claude/**` dallarına önizleme açılmaz; yalnız `main` (canlı) dağıtılır.
Bu dallardaki değişiklik yerelde `npm run build` ile derlenir. Bir dalda önizleme gerekirse dal `claude/` dışında bir
adla açılır (ör. `onizleme/<konu>`); `vercel.json`'daki satır **çıkarılmaz**: dal birleşince kural main'den de
düşer, her `claude/**` push'u yine önizleme açar ve günlük sınır sessizce dolar (`tests/predeploy.test.ts` kuralı
tutar).

## 4. Ortam değişkenleri

Proje → **Settings → Environment Variables**. Önizlemeler canlının veritabanını kullandığı sürece (§ 3) gizli değerler
**yalnız Production**'a eklenir: `AUTH_SECRET`, `ADMIN_PASSWORD`, `CRON_SECRET`, `KARAOKE_SYNC_SECRET`,
`ASILPOS_SYNC_SECRET` (eski adı `LAFPOS_SYNC_SECRET`; ASILPOS_SYNC_SECRET önce), `PARASUT_*`, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `APP_URL`,
`CASH_REPORT_RECIPIENTS`. Önizlemeye giriş yapılamaz (`AUTH_SECRET` yok); bu bilerek böyle:

- Aynı `AUTH_SECRET` önizlemede olsaydı incelenmemiş dal kodu canlının verisiyle gerçek oturum açardı.
- Farklı bir `AUTH_SECRET`'la önizleme ortak veritabanındaki şifreli değerleri okuyamaz: bildirim anahtarını (VAPID)
  "okunamıyor" diye yenisiyle değiştirir, canlının cihaz bildirimleri durur; iki adımlı doğrulama da açılmaz.

Önizlemelere kendi Neon dalı verilince (§ 3) `AUTH_SECRET` önizlemeye `MIGRATE_ON_PREVIEW=1` ile birlikte eklenir.
`ADMIN_EMAIL` ve `ADMIN_NAME` önizlemede kullanılmaz (yalnız ilk kurulumda, boş veritabanında okunur).

| Değişken | Değer |
|----------|-------|
| `AUTH_SECRET` | En az 32 karakterlik rastgele değer: `openssl rand -base64 48`. Sonradan değişirse veritabanındaki şifreli değerler açılamaz ve yeniden girilir (şubelerin paket servis bilgileri dahil: [ASILPOS.md](ASILPOS.md) › Paket servis bağlantıları); taşımada aynı değer kullanılır |
| `ADMIN_EMAIL` | İlk yönetici hesabının e-postası |
| `ADMIN_PASSWORD` | İlk yönetici parolası (en az 8 karakter; ilk girişten sonra **Hesabım** sayfasından değiştirin) |
| `ADMIN_NAME` | Görünecek ad (ör. Okan) |
| `CRON_SECRET` | Günlük işlerin anahtarı (Paraşüt eşitlemesi + sabah e-postası): `openssl rand -hex 32`. Yoksa iki iş de çalışmaz; Paraşüt ekranı "CRON_SECRET eksik", zil ve Genel bakış "Günlük işler kapalı" der. Aynı değer GitHub deposuna da **Actions sırrı** olarak girilir (Settings › Secrets and variables › Actions › `CRON_SECRET`): saatlik kontrol listesi hatırlatmalarını o tetikler ([KONTROL-LISTELERI.md](KONTROL-LISTELERI.md) § 6) |
| `RESEND_API_KEY` | (isteğe bağlı) E-posta gönderimi: sabah e-postası, davet ve parola sıfırlama. Nasıl açılır: aşağıda **E-posta gönderimini açmak**; ayrıntı [BILDIRIMLER.md](BILDIRIMLER.md) |
| `KESINTI_EPOSTA` | (isteğe bağlı, yalnız Production) Panel veritabanına ulaşamayınca haber verilecek tek e-posta adresi; boşsa haber gitmez ([BILDIRIMLER.md](BILDIRIMLER.md) › Veritabanı kapanınca haber) |
| `EMAIL_FROM` | (isteğe bağlı) Gönderen, ör. `L'Affogato Panel <bildirim@laffogato.net>`; panelden de değiştirilir |
| `APP_URL` | (isteğe bağlı) E-posta ve davet bağlantılarındaki adres; yoksa `https://ladmin.laffogato.net` |
| `KARAOKE_SYNC_SECRET` | (isteğe bağlı) laffogato.net ile karaoke **ve menü** bağlantısı: `openssl rand -base64 48`; **sitedeki değerle aynı** olmalı. Yoksa bağlantı kapalı: hızlı sayaç çalışır, ürünler yalnız panelde. Ayrıntı [KARAOKE.md](KARAOKE.md), [SITE-MENU.md](SITE-MENU.md) (bağlı ürünün fiyatı ve Satışta / Tükendi durumu iki yerde aynı) |
| `LAFFOGATO_URL` | (isteğe bağlı) Sitenin adresi (karaoke ve menü); yoksa `https://laffogato.net` |
| `ASILPOS_SYNC_SECRET` | (isteğe bağlı; eski adı `LAFPOS_SYNC_SECRET` da okunur, ASILPOS_SYNC_SECRET önce) AsilPOS (kafenin kasası) bağlantısı: gün sonunu iter, ürün maliyetlerini, kasa zincirini (devir, gider kategorileri), eski kasa dönemini (şubenin geçiş gününden önceki eski kasa günleri ve ürün listesi; AsilPOS Uzaktan'daki eski kasa günleri buradan gelir) ve personel bağlantısının listesini okur. `openssl rand -base64 48`; **AsilPOS'taki `LAFMALIYET_SYNC_SECRET` ile aynı**, sitenin anahtarından (`KARAOKE_SYNC_SECRET`) ve sitenin kendi `LAFPOS_SYNC_SECRET`'ından ayrı (sitede eski adla kalır); `KARAOKE_SYNC_SECRET`'la aynıysa bağlantı açılmaz. Yoksa altı uç da 503 döner: `POST /api/pos/gun`, `GET /api/panel/pos/urunler`, `GET /api/panel/pos/modpos-gunler`, `GET /api/panel/pos/devir`, `GET /api/panel/pos/gider-kategorileri` ve `GET /api/panel/pos/personel`. Açma sırası ve geçiş günü [ASILPOS.md](ASILPOS.md) › Açılış sırası |
| `ASILPOS_CLOUD_URL`, `ASILPOS_CLOUD_SECRET` | (isteğe bağlı; eski adları `LAFPOS_CLOUD_URL`, `LAFPOS_CLOUD_SECRET` da okunur, ASILPOS_CLOUD_* önce) AsilPOS Uzaktan'ın (Merkez, uzaktan yönetim) adresi ve anahtarı (en az 32 karakter): kurulumda ve `GET /api/panel/pos/baglanti` ile kafelerin kasalarına gider ([ASILPOS.md](ASILPOS.md) › Şube kurulumu); mağaza ve yurt dışı şubesi kendi anahtarıyla bağlanır (alttaki satır). Değiştirirken önce Uzaktan (`_ONCEKI` ile; Ayarlar › AsilPOS'ta Uzaktan "önceki anahtarı da tanır" demeli), sonra panel: [ASILPOS.md](ASILPOS.md) › Anahtar değişimi |
| `ASILPOS_CLOUD_SECRET_<ŞUBE>` | (isteğe bağlı) Mağaza ya da yurt dışı şubesinin kendi AsilPOS Uzaktan anahtarı; ŞUBE şube kimliğinin büyük harflisi, yalnız harf ve rakam (`nairobi-1` → `NAIROBI1`). Uzaktan projesindekiyle **aynı ad ve değer**, en az 32 karakter, başka hiçbir anahtarla aynı değil. Tanımlı değilse o kasa Uzaktan'sız çalışır. Kafeler için eklenmez. Sıra: [ASILPOS.md](ASILPOS.md) › Şubenin Uzaktan anahtarı |
| `ASILPOS_SITE_URL`, `ASILPOS_SITE_SECRET` | (isteğe bağlı; eski adları `LAFPOS_SITE_URL`, `LAFPOS_SITE_SECRET` da okunur, ASILPOS_SITE_* önce) Kasanın site bağlantısı (kasaya `LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET` olarak gider; anahtar en az 32 karakter). Değiştirirken önce site (`_ONCEKI` ile; Ayarlar › AsilPOS'ta laffogato.net "önceki anahtarı da tanır" demeli), sonra panel: [ASILPOS.md](ASILPOS.md) › Anahtar değişimi |
| `ASILPOS_KURUCU_URL` | (isteğe bağlı; eski adı `LAFPOS_KURUCU_URL` da okunur, ASILPOS_KURUCU_URL önce) Şube kurulumunun indirdiği genel kurucunun adresi; yoksa kanaldaki `AsilPOS-Kur.cmd`, kanal yayımlamıyorsa `LafPOS-Kur.cmd` |
| `MODPOS_API_KEY`, `MODPOS_API_KEY_<ŞUBE>`, `MODPOS_SUBELER`, `MODPOS_SYNC_FROM`, `MODPOS_API_URL` | **Kullanılmıyor (29 Kasım 2026):** Eski kasayla canlı bağlantı kaldırıldı ([planlar/modpos-kaldirma.md](planlar/modpos-kaldirma.md)); Vercel'den silinebilir |
| `CASH_REPORT_RECIPIENTS` | (isteğe bağlı, yalnız Production) Kasa raporunun alıcıları, yönetici panelden hiç kaydetmediyse: virgülle ayrılmış e-postalar. Panelde kaydedilen liste her zaman önce gelir ([KASA-RAPORU.md](KASA-RAPORU.md)). Yalnız eski genel kaydın sahibi şubeye ve ayarı ona bağlı şubelere uygulanır; kendi listesi olan şubeye karışmaz |
| `MIGRATE_ON_PREVIEW` | (yalnız Preview, isteğe bağlı) `1`: önizlemelerin **kendi** veritabanı varsa (Neon önizleme dalları) önizleme derlemesi de migration uygular. Önizleme canlının veritabanını kullanıyorsa tanımlamayın (§ 3) |
| `ALLOW_BRANCH_PRODUCTION` | (yalnız acil durumda, tek derleme için) `1`: `main` dışındaki bir dalın Production derlemesine bilerek izin verir; derleme günlüğüne uyarı yazılır. Proje ayarlarına **eklemeyin**: `vercel deploy --prod --build-env ALLOW_BRANCH_PRODUCTION=1` ile yalnız o derlemeye verilir (§ 7, "Production yalnız main'den") |
| `SEED_ON_EMPTY` | (yalnız bilerek, tek derleme için) `1`: veritabanı boşsa derleme başlangıç verisini (maaşlar, kira, faturalar, satışlar) canlıda da yükler, günlüğe uyarı yazılır; `0`: yerelde de yüklemez. Yoksa canlı, önizleme ve bu bilgisayarda olmayan veritabanı yüklemez, yerel yükler (§ 5, "Boş veritabanı"). Proje ayarlarına **eklemeyin**: `vercel deploy --prod --build-env SEED_ON_EMPTY=1` ile yalnız o derlemeye verilir; ayarda kalırsa yanlış adrese bağlanan bir derleme kişisel veriyi oraya yazar |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | (isteğe bağlı) Web Push anahtarları; yoksa ilk kullanımda üretilip veritabanında şifreli saklanır |
| `ANTHROPIC_API_KEY` | (isteğe bağlı, **yalnız Production**) Fotoğraftan okuma (Claude): kasa raporunda Z raporu, banka POS fişi ve kasadan çıkan fişler. Yoksa fotoğraf yine eklenir, rakamlar elle yazılır; AsilPOS gününün gün sonu fotoğrafı (Pavo'nun detaylı Z'si) anahtarsız da kodla (OCR) okunur, öteki fotoğraflar okunmaz. Aynı anahtar Vardiya'daki **Yazarak doldur**u da çalıştırır ([VARDIYA.md](VARDIYA.md) › Yazarak doldurma); yoksa kutular elle doldurulur. Ayrıntı [FOTOGRAF.md](FOTOGRAF.md) |
| `BLOB_READ_WRITE_TOKEN` | (isteğe bağlı, **yalnız Production**) Fotoğraf deposu: Vercel › Storage › Blob, erişim **Private**, bölge Frankfurt (fra1). Depoyu projeye bağlayınca kendiliğinden eklenir (yeni bağlantı anahtar yerine `BLOB_STORE_ID` verirse o da yeter). Yoksa fotoğraf düğmeleri görünmez ([FOTOGRAF.md](FOTOGRAF.md)) |
| `PHOTO_DIR` | (yalnız yerel, isteğe bağlı) Fotoğrafların yerel klasörü; yoksa `.data/photos` |
| `DB_QUOTA_MB` | (isteğe bağlı) Haber verilecek veritabanı boyutu, MB: sabah işi boyutu buna göre ölçer, %70 ve %90'da zil ve e-postayla uyarır. Yoksa 10240 (10 GB). [YEDEK.md](YEDEK.md) § 14 |
| `BACKUP_DIR` | (yalnız yerel, isteğe bağlı) Otomatik günlük yedeklerin yerel klasörü; yoksa `.data/backups`. Canlıda yedekler fotoğraflarla aynı özel Blob deposunda (`yedek/haftalik/`); depo bağlı değilse otomatik yedek kapalı ([YEDEK.md](YEDEK.md) § 13) |
| `MCP_DISABLED` | (isteğe bağlı) `1` ise Claude bağlantısı kapalı (bütün uçlar 404, verilmiş anahtarlar çalışmaz). Önizlemelerde zaten kapalı ([CLAUDE-BAGLANTISI.md](CLAUDE-BAGLANTISI.md)) |
| `MCP_ALLOW_LOCALHOST` | (isteğe bağlı) `1` ise Claude Code / MCP Inspector'ın localhost dönüş adresine canlıda da izin verilir; varsayılan kapalı |
| `CSP_ENFORCE` | (isteğe bağlı) `1`: Content-Security-Policy'nin kaynak politikası **uygulanır**; yoksa Report-Only (yalnız raporlar). Derlemede okunur: değiştirince yeniden deploy. Ne zaman açılacağını **Ayarlar › Hata kaydı** söyler (7 gün temiz kayıt; § 6 › Güvenlik başlıkları) |
| `ERROR_LOG_DISABLED` | (isteğe bağlı, yalnız acil durumda) `1`: hata kaydı veritabanına yazılmaz, kritik hata e-postası gitmez; hatalar yalnız Vercel günlüğüne düşer. Yoksa açık ([HATA-KAYDI.md](HATA-KAYDI.md)) |
| `DATABASE_SSL` | (isteğe bağlı, yalnız acil durumda) `require`: veritabanı sunucusunun sertifikası doğrulanmaz. Varsayılan doğrulamalı bağlantıdır (`verify-full`; Neon'un sertifikası Let's Encrypt'ten, Node tanır): şifreli ama sertifikası denetlenmeyen bağlantıda araya giren biri kendi sertifikasıyla bütün veriyi okuyabilirdi. Canlı derleme önce havuzlu adresi, sonra migration için doğrudan adresi doğrulamalı açar; biri açılmazsa derleme migration'dan önce durur, ne veritabanı ne yayındaki sürüm değişir. Neon sertifikasını değiştirdiği için derleme durursa geçici olarak `require` yazılır |

### Veritabanının adresi

Panel, göç (migration) ve bütün betikler hangi veritabanını kullanacağını tek yerden sorar: `src/server/db/adres.ts`. Dolu olan ilk
adres geçer:

| Sıra | Değişken | Ne zaman |
|------|----------|----------|
| 1 | `PANEL_DATABASE_URL` | Kendi sunucumuzdaki veritabanı, açık yazılmış adres: panel de o sunucuya taşındığında |
| 2 | `PANEL_DATABASE_URL_SIFRELI` | Aynı veritabanı, mühürlü adres (`v1.…`): panel Vercel'deyken. Taşıma görevi yazar, yalnız bu projenin `AUTH_SECRET`'ı açar; değeri gizli değildir |
| 3 | `DATABASE_URL`, yoksa `POSTGRES_URL` | Bugünkü (Neon) veritabanı. Göç ve betikler önce havuzsuz `DATABASE_URL_UNPOOLED`'a bakar |

- Yeni adres (1 ya da 2) varken Neon'un üç adı **hiç okunmaz**. Yeni adres açılamıyorsa derleme ve panel açık hatayla durur,
  eskisine dönülmez. `AUTH_SECRET` değişecekse önce mühürlü adres yenilenir (`scripts/adres-muhurle.ts`, [YEDEK.md](YEDEK.md) § 15).
- Komut satırında verilen adres `.env.local`'dakinden önce gelir (`DATABASE_URL=… npm run db:migrate`), oradaki yeni adresten de.
- İki yeni değişken Vercel'de yalnız **Production** ortamına girilir. Önizleme dağıtımları eski veritabanında kalır; orası taşındıktan
  sonra salt okunur olduğu için canlı veriye dokunamazlar.
- **Taşındıktan sonra** bu belgede ve [YEDEK.md](YEDEK.md)'de `DATABASE_URL="<neon …>"` ile verilen komutlar
  `PANEL_DATABASE_URL_SIFRELI='v1.…' AUTH_SECRET='…'` ile çalıştırılır (ikisi de Vercel'deki değerler). Neon'un adresiyle çalıştırılan
  komut eski, donuk veritabanına gider: okur, yazamaz.
- Derleme yeni adrese yalnız taşıma eksiksiz bittiyse çıkar; bitmediyse, kopya boşsa ya da eski veritabanı o arada yeniden yazmaya
  açıldıysa durur, yayındaki sürüm değişmez. Günlükte yalnız
  `Veritabanı: eski` ya da `Veritabanı: yeni` yazar; `/api/health` de aynısını söyler (`yer`).
- `TASIMA_ALICI` (yalnız taşıma günlerinde): görevin açık anahtarı. Canlı derleme günlüğe `TAŞIMA` ile başlayan iki satır yazar
  ve panel eski veritabanına havuzsuz adresle (`DATABASE_URL_UNPOOLED`) bağlanır: Neon'un havuzu dondurmayı atlayabilir. İş
  bitince silinir.
- Adres değişkenlerini `src/server/db/adres.ts` dışında bir dosya okuyamaz (`tests/veritabani-adresi.test.ts`). Kendi deneme
  veritabanını açan betik ortamını `yalnizBuAdres(url)` ile kurar: yalnız `DATABASE_URL` yazmak, yeni adres tanımlıyken canlıya
  bağlanırdı.

`DATABASE_URL` / `DATABASE_URL_UNPOOLED` Neon entegrasyonundan gelir. Paraşüt değişkenleri (`PARASUT_*`; istemci
bilgileri ve firma numarası panelden de girilebilir) için [PARASUT.md](PARASUT.md) § 1.

### E-posta gönderimini açmak

`RESEND_API_KEY` yoksa panel e-posta gönderemez. Durum Yönetim konsolu › Yöneticiler › **E-posta gönderimi** kartında
görünür (yalnız açık / kapalı ve `EMAIL_FROM` tanımlı mı; değerler hiçbir ekrana yazılmaz; metin
`src/lib/eposta-durumu.ts`). Kapalıyken kart ve Genel durum söyler; şunlar çalışmaz:

- "Parolamı unuttum" ile e-postayla parola sıfırlama bağlantısı
- Giriş bilgilerini, davet ve sıfırlama bağlantısını e-postayla gönderme (kopyala ve WhatsApp çalışır)
- Yeni cihazdan giriş, hesap kilidi ve parola kurtarma kodu kullanıldı uyarıları
- Sabah e-postası ve haftalık özet
- Kasa raporu ve gün sonu e-postaları
- Ödeme, kontrol listesi ve karaoke hatırlatma e-postaları
- Kasa kurulum bağlantısını e-postayla gönderme
- Vardiya, kasa açılışı ve Claude bağlantısı e-posta bildirimleri

Açmak için (sahibin adımları; ajan anahtar girmez, Vercel'e girmez):

1. Resend hesabına girin (resend.com; laffogato.net sitesinin kullandığı hesap varsa o, yoksa yeni hesap açın).
2. Resend › Domains: laffogato.net "Verified" değilse Add Domain ile ekleyin; verilen DNS kayıtlarını alan adının DNS yönetimine girin ve doğrulanmasını bekleyin.
3. Resend › API Keys › Create API Key: yalnız gönderme izniyle bir anahtar oluşturun ve kopyalayın (bir kez gösterilir).
4. Vercel › proje › Settings › Environment Variables: Production için RESEND_API_KEY (anahtar) ve EMAIL_FROM (ör. L'Affogato Panel <bildirim@laffogato.net>) ekleyin.
5. Vercel › Deployments › son Production yayını › ⋯ › Redeploy: değişkenler yeniden yayından sonra geçerli olur.
6. Yönetim konsolu › Yöneticiler › E-posta gönderimi "Açık" der; giriş sayfasındaki "Parolamı unuttum" ile kendinize bir sıfırlama e-postası göndererek deneyin.

Kopyala ve WhatsApp düğmeleri, zil ve telefon bildirimleri e-postasız da çalışır. E-posta kapalıyken asıl yönetici
parolasını konsolun "Parolamı unuttum" sayfasında parola kurtarma koduyla yeniler (aşağıda **Asıl yönetici kilitlenirse**).

İki günlük iş `vercel.json`'da tanımlı (Vercel Cron, Türkiye saatiyle): `/api/cron/parasut` 07:00–08:00 arasında
Paraşüt'ü eşitler, `/api/cron/gunluk` 08:00–09:00 arasında sabah e-postasını gönderir (eski kasa föy çekimi 29 Kasım 2026'da
kaldırıldı; [MODPOS-API.md](arsiv/MODPOS-API.md)). Vercel → Settings → Cron Jobs
ekranında görünür, **Run** ile elle çalıştırılır. Her çalışma panelde **Ayarlar › Günlük işler**'de görünür; çalışmayan
ya da hata veren iş zilde, Genel bakış'ta ve e-postayla bildirilir ([BILDIRIMLER.md](BILDIRIMLER.md) › Sistem
uyarıları; iki iş birden durursa diye isteğe bağlı dış izleme: `/api/health?isler=1`). Veritabanı kapalıyken çalışamayan sabah
işi, veritabanı açılınca aynı gün kendiliğinden yeniden çalışır ([BILDIRIMLER.md](BILDIRIMLER.md) › Sabah işi yarım kaldıysa;
panel kendi adresini `APP_URL`'den bulur).

## 5. Deploy

**Deploy** düğmesine basın. Yeni (boş) bir veritabanında build günlüğünde şunları görmelisiniz:

```
✓ 21 migration uygulandı (2,4 sn)
✓ Veritabanı şeması güncel (21 migration)
! Veritabanı boş; başlangıç verisi yüklenmedi: canlı derleme (VERCEL_ENV=production). Panel boş açılır: …
✓ Yönetici hesabı oluşturuldu: …
✓ Kontrol listeleri eklendi: Açılış, Kapanış
✓ Şubeler eklendi: Marina, laffogato.net
```

Dolu veritabanında (sonraki her yayın) `✓ Veritabanında veri var, seed atlandı` yazar.

**Boş veritabanı ve başlangıç verisi (26 Kasım 2026).** Canlı derleme boş bir veritabanına başlangıç verisini
(`tests/fixtures/baslangic/veri.json`: maaşlar, kira, faturalar, satışlar; § 1) **kendiliğinden yüklemez**. Önceden
"veritabanı boşsa yükle" kuralı vardı: Vercel'e yanlış ya da yeni açılmış boş bir veritabanının adresi verilse ilk
derleme kişisel veriyi oraya yazardı. Şimdi boş veritabanında derleme migration'ları uygular, ilk yöneticiyi
(`ADMIN_*`), şube kütüğünü ve hazır kontrol listelerini yazar ve şu uyarıyla **sürer** (derleme düşmez):
`! Veritabanı boş; başlangıç verisi yüklenmedi: canlı derleme (VERCEL_ENV=production). Panel boş açılır: veri yedekten
(npm run db:restore) gelir ya da panelden girilir. …`. Yeni canlı veritabanının verisi yedekten gelir
([YEDEK.md](YEDEK.md) § 8). Karar `scripts/predeploy-guard.ts` › `emptySeedSkipReason`'da (deneme
`tests/predeploy.test.ts`, betiğin kendisiyle gerçek Postgres'te `tests/predeploy-db.test.ts`):

| Derleme | Boş veritabanına başlangıç verisi |
|---------|-----------------------------------|
| Canlı (`VERCEL_ENV=production` ya da `NODE_ENV=production`) | Yüklenmez, uyarı |
| Vercel önizlemesi (`MIGRATE_ON_PREVIEW=1` ile kendi veritabanı varsa; § 3) | Yüklenmez, uyarı |
| Bu bilgisayarda olmayan veritabanı (Neon, uzak sunucu; `.env.local` canlının adresini gösterebilir) | Yüklenmez, uyarı |
| Yerel geliştirme (bu bilgisayardaki Postgres, canlı değil) | Yüklenir (önceki gibi) |
| `SEED_ON_EMPTY=1` (her yerde, canlıda da) | Yüklenir; canlıda ve uzak veritabanında günlüğe `! SEED_ON_EMPTY=1: …` uyarısı |
| `SEED_ON_EMPTY=0` (her yerde) | Yüklenmez |

Bilerek yüklemek (deneme amaçlı ayrı bir canlı kopya) tek derleme için yapılır:
`vercel deploy --prod --build-env SEED_ON_EMPTY=1`; değişken proje ayarlarına eklenmez (§ 4). `npm run db:seed` ve
`npm run db:reset` açıkça çağrıldıkları için bu kurala bağlı değildir (hedefi `Hedef: …` diye yazar; uzak
veritabanında `db:reset` sunucu adıyla onay ister, § 7); `npm run test:db` de geçici test veritabanını her zaman
doldurur. Dolu veritabanında hiçbir şey değişmez: veri varsa (hammadde tablosu boş değilse) tohum atlanır, yalnız
eksik yönetici, şube ve hazır listeler bir kez eklenir.

**Kodla okuma (OCR):** AsilPOS gününün gün sonu fotoğrafı yapay zekâ yokken panelin içinde okunur (tesseract.js). Dil
verisi (`@tesseract.js-data/tur`) ve çekirdek (`tesseract.js-core`, WebAssembly) paketle gelir: ortam değişkeni yok, ağ
isteği yok. `next.config.ts` bunları fotoğrafı okuyan yollara (`OCR_ROUTES`) ekler (`outputFileTracingIncludes`,
`serverExternalPackages`). Denetim: `tests/kodla-okuma-paketi.test.ts` yalnız bu dosyalarla okur; derlemede de bakmak için
yerelde `npx next build`, sonra `.next/server/app/api/foto/route.js.nft.json` içinde `tur.traineddata.gz` ve
`tesseract-core-relaxedsimd.wasm` geçmeli; canlıda kodla okuma düşerse sunucu günlüğü "[foto] kodla okuma" ve nedeni yazar
([FOTOGRAF.md](FOTOGRAF.md) › AsilPOS gününün fotoğrafı).

Önizleme derlemesinde bunların yerine `! Önizleme dağıtımı …: migration ve seed atlandı` yazar. Bekçiyi içeren bir
commit'te `main` dışındaki bir dal Production'a derlenirse derleme `✗ Production derlemesi yalnız main dalından yapılır;
bu derlemenin dalı: …` diye durur (§ 7; bekçiden önce açılmış eski dalların dağıtımları durmaz, onlar yeniden
derlenmez). Sonra
`https://<proje>.vercel.app/giris` adresinden giriş yapın. Sağlık kontrolü: `/api/health` (günlük işlerle birlikte:
`/api/health?isler=1`); veritabanına ulaşılamıyorsa 503 ve nedeni (`neden`; [BILDIRIMLER.md](BILDIRIMLER.md) › Panel
kapalıyken dış izleme ve veritabanı kotası).

## 6. Alan adı (ladmin.laffogato.net)

Panel `ladmin.laffogato.net` alt alan adında çalışıyor; kafenin sitesi `laffogato.net` / `www.laffogato.net` ayrı
`laffogato` projesinde kalıyor. `laffogato.net`'in ad sunucuları Vercel'de olduğu için ek DNS kaydı gerekmedi:
alan adı `lafmaliyet` projesine eklendi (`vercel domains add ladmin.laffogato.net`), sertifika otomatik çıktı.
`/` adresi panele (giriş yapılmamışsa giriş sayfasına) yönlendirir; QR menü `ladmin.laffogato.net/menu`.

Panel arama motorlarında görünmez: her yanıtta `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex`
başlığı ve sayfalarda `noindex` etiketi vardır. `robots.txt` taramayı bilerek açık bırakır: her şeyi engelleseydi
Google sayfaları açamaz, noindex'i göremez ve başka yerden bağlantı alan adresi "açıklama yok" diye listeleyebilirdi.
Adres daha önce dizine girdiyse Search Console › Kaldırmalar'dan hemen gizlenir; noindex kalıcı olarak çıkarır. `lafmaliyet.vercel.app` adresi sayfalar için `ladmin.laffogato.net`'e
yönlenir (`/api` hariç; zamanlanmış işler yönlendirme izlemez).

### Yönetim konsolu alan adı (yonetim.laffogato.net)

Yönetim konsolu (yalnız asıl yönetici; [ROLLER.md › Asıl yönetici](ROLLER.md#asıl-yönetici)) panelle aynı projede, aynı
veritabanıyla, ayrı alan adında çalışır. Sıra önemli: **önce kod canlıya, sonra alan adı Vercel'e** (`vercel domains add
yonetim.laffogato.net`, takım kapsamı `okans-projects-fcf7250e`). Tersi olursa alan adı, konsolun kuralları canlıya
çıkmadan tam paneli sunardı.

- Konsol adresinde yalnız `/yonetim/*`, Next'in dosyaları, simgeler, `robots.txt`, CSP raporu ve hata bildirimi açılır.
  Kök ve `/panel/*` `/yonetim`'e, `/giris` konsolun girişine yönlenir; `/api/*` 404 ve `{"error":"yanlis_adres"}` (kasa
  yanlışlıkla bu adrese ayarlanırsa anlaşılır hata); kurucu indirme, `/davet`, `/baglan`, `/menu`, OAuth ve manifest 404.
  Kural proxy'de (`src/proxy.ts`), yalnız konsolun alan adına bağlı eşleşmelerle: panel adresinde proxy'nin kapsamı aynı.
- `YONETIM_URL` (isteğe bağlı): yalnız `https://yonetim.laffogato.net` (yerelde `http://yonetim.localhost:3000`) olabilir.
  Tanımlıysa panel adresindeki `/yonetim` buraya yönlenir; derlemede okunur, değişince yeniden deploy. Alan adı eklenmeden
  önce boş bırakın: konsol panel adresinde de kendi girişiyle açılır.
- Konsolun oturumu ayrı çerezdedir (`__Host-laf_yonetim`); panelin oturumunu açmaz, panelinki de konsolu açmaz.
- Canlıda denenecekler: konsolda giriş, başka bir yöneticiyle giriş (kayıtsız e-posta gibi yanıt), iki adımlı, çıkış,
  üç sekme (Yöneticiler dahil), `yonetim.laffogato.net/api/pos/gun` 404; Marina'nın kasası panel adresinde çalışmaya devam eder.

### Güvenlik başlıkları

`next.config.ts` her yanıta `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`,
`Permissions-Policy` (panelde mikrofon ve kamera yalnız bu site; aşağıda) ve `Strict-Transport-Security` ekler. **Content-Security-Policy**
(26 Kasım 2026, güvenlik notu; kurallar `src/lib/csp.ts`, deneme `tests/csp.test.ts`) yalnız sayfalara gider (API
yanıtları kendi başlığını taşır: fotoğrafın `default-src 'none'; sandbox`'ı ezilmez, PDF açılır):

- **Uygulanan çekirdek** (her zaman): `frame-ancestors 'none'` (panel başka sitede çerçeveye alınamaz),
  `base-uri 'self'` (sayfaya sokulan `<base>` bağlantıları kaçıramaz), `form-action 'self'` + Paraşüt'ün kimlik
  sunucusu (`https://id.parasut.com`, `https://*.parasut.com`, ortamda verilmişse `PARASUT_ISSUER` /
  `PARASUT_AUTHORIZE_URL` kökeni): "Paraşüt hesabını bağla" formu POST'tan sonra Paraşüt'ün onay ekranına 303 ile
  gider ve tarayıcılar form hedefini yönlendirmede de denetler. Bu üçü hiçbir kaynak yüklemesine dokunmaz.
- **Tam politika** (kaynaklar): her şey kendi kökeninden; `script-src 'self' 'unsafe-inline'`, `style-src 'self'
  'unsafe-inline'`, `img-src 'self' blob: data:`, `connect-src 'self'`, `frame-src 'self' blob:` (fatura belgesinin
  PDF önizlemesi), `worker-src 'self' blob:` (servis çalışanları `/sw.js` ve `/okutma-sw.js`), `object-src 'none'`. `CSP_ENFORCE=1`
  değilken **Report-Only** gider: tarayıcı hiçbir şeyi engellemez, engelleyeceği her kaynağı `/api/csp-rapor`'a
  bildirir (oturumsuz, hep 204, örnek başına dakikada en çok 30, IP başına 20 satır; adresler köken + yola indirilir). Vercel › Logs'ta `[csp]`
  ile aranır: `[csp] report img-src https://… · /panel/kasa`. Chrome raporu Reporting API ile (`report-to`,
  `Reporting-Endpoints`; yalnız HTTPS'te, birkaç saniye içinde) gönderir, Firefox ve Safari `report-uri` ile; uç iki
  biçimi de okur. Yerelde `http://localhost`'ta Chrome `Reporting-Endpoints`'i yok sayar, `report-to` varken
  `report-uri`'ye de göndermez: yerel denetimde ihlal tarayıcı konsolunda görülür (sunucu günlüğünde değil).
- **Tek sayfa eki: kamerayla barkod okutma** (KP-47b; [BARKOD.md](BARKOD.md) › Kamerayla okutma): tarayıcının kendi
  barkod algılayıcısı olmayan telefon ve bilgisayarda (iPhone Safari, masaüstü Linux ve Windows Chrome) okuyucu
  WebAssembly'dir; panelin kendi kökeninden iner (`public/barkod/`, CDN yok) ve derlenmesi `script-src`'de
  `'wasm-unsafe-eval'` ister. Bu ek **yalnız** kamerayı açabilen on bir mağaza sayfasının başlığındadır (sayım, mal kabul,
  stok çıkışı ve depo transferi belgesi, bölümler arası taşıma, Ürün bul, Etiketler, Ürünler, yeni ürün ve ürün sayfası, bağlantı yokken açılan okutma sayfası `/okutma-kabugu`; içe aktarma sayfası değil; `src/lib/csp.ts` ›
  `WASM_YOLLARI`); başka hiçbir yönerge değişmez (`'unsafe-eval'`, `blob:`, başka köken yok). Öbür bütün adreslerin
  başlığı önceki gibidir; iki kipte de `tests/csp.test.ts` bütün sayfa
  yollarını Next'in eşleyicisiyle dener. İzin **adrese** bağlıdır, şubeye değil (başlık derlemede kurulur): bu on bir adres
  kafe (Tuzla, Marina) ya da "Tümü" seçiliyken de izinli başlığı alır, orada yalnız kapıyı gösterir ve kod yüklemez.
  İzin **belgeye** de bağlıdır (başlık belgeyle gelir, Next'in yumuşak geçişi belgeyi değiştirmez): mağaza sayfasında
  açılan belgede, oradan yumuşak geçişle gidilen öbür ekranlarda da (kafelerinkiler dahil) sekme yenilenene dek sürer;
  ek yalnız WebAssembly derlemesine izin verir (`'unsafe-inline'` zaten var), kafenin ekranları WebAssembly yüklemez.
  Tersi yönde mağaza sayfasına panelin başka bir yerinden geçilmişse belgenin başlığı ilk açılan sayfanınkidir; kamera
  düğmesi o zaman sayfayı bir kez yeniler, izinsiz belgede WebAssembly derlenmez (ihlal raporu da çıkmaz).
- **Paketlere dair iki kural** (CSP'de `'unsafe-eval'` yok): tarayıcıya giden kod `eval` / `new Function` kullanmaz.
  zod 4 nesne şemalarını hızlandırmak için ilk ayrıştırmada `Function("")` dener; `src/instrumentation-client.ts`
  React canlanmadan önce zod'u `jitless` yapar, deneme hiç yapılmaz. Tarayıcı bileşeni (`"use client"`) `node:crypto`'ya
  ulaşan bir modülü içe aktarmaz: paketleyici sayfaya crypto-browserify (~0,5 MB) koyar, onunla gelen `Function(...)`
  denemesi de ihlal ürettirir (sınır `tests/csp.test.ts`; ör. AsilPOS anahtarının uzunluğu
  `src/lib/asilpos/secret-rules.ts`'te, imza denetimi `request.ts`'te).
- **Neden nonce yok:** panel `cacheComponents` ve `partialPrefetching` ile önceden çizilmiş kabuklar sunar; Next'in CSP
  kılavuzuna göre nonce her sayfayı her istekte çizmeye zorlar ve önceden çizilmiş kabukla (PPR) bağdaşmaz. Next'in
  sayfaya gömdüğü satır içi betikler (RSC verisi) ve koyu tema betiği bu yüzden `'unsafe-inline'` ile çalışır; motion,
  Recharts ve Sonner satır içi stil yazar. Kazanç yine de: başka kökenden betik, istek, görsel, çerçeve ve eklenti
  yüklenemez, sızdırılan veri başka bir sunucuya `fetch` ya da görselle gönderilemez.
- **Karar: tam politika Report-Only ile başlar.** Panel her gün kasa raporu, sayım ve faturalar için kullanılıyor;
  yerelde denenemeyen yollar var (personelin telefonundaki Safari, kamerayla çekilen fotoğrafın küçültülmesi, gerçek
  push servisiyle cihaz bildirimi, Safari/Firefox'un PDF önizlemesi, başka dallarda süren işler: belge tarayıcı işçi
  ya da WebAssembly isteyebilir). Uygulanan bir CSP'de bunlardan biri sessizce bozulur ve sahibin fark etmesi günler
  sürebilir; Report-Only'de hiçbir şey bozulmaz, aynı ihlaller günlüğe düşer. Çekirdek ise hiçbir yüklemeye
  dokunmadığı için baştan uygulanır.
- **Yerel denetim** (26 Kasım 2026, `next build` + `next start`, Playwright'la Chromium, yönetici oturumu): giriş,
  davet, Claude bağlantısı, 404, QR menünün yönetici önizlemesi ve panelin 50 ekranı (şube, ürün ve kontrol listesi
  sayfaları dahil); koyu tema (satır içi betik), Recharts grafiği, profil menüsündeki gölgelendirici (WebGL), servis
  çalışanının kaydı ve canlı akış, fotoğraf yükleme ve `/api/foto` görseli (kendi `sandbox` politikası yerinde),
  `blob:` / `data:` görsel ve `blob:` çerçeve, fatura PDF'inin `blob:` çerçevede Chromium PDF görüntüleyicisiyle açılması
  (uygulanan tam politikayla da), "Paraşüt hesabını bağla" formunun Paraşüt'e 303 ile gitmesi (form hedefi). İlk
  turda iki ihlal çıktı, ikisi de düzeltildi (yukarıdaki iki kural): her sayfada zod'un eval denemesi, Şube
  ayarları'nda crypto-browserify. Son turda ihlal yok; kasıtlı ihlal (başka kökenden görsel) HTTPS'te Chrome'dan
  `/api/csp-rapor`'a ulaşıp `[csp] report img-src https://iz.example.com/p.gif · /giris` olarak günlüğe düştü
  (sorgu dizgesi atıldı). `CSP_ENFORCE=1` derlemesiyle de giriş, 12 ekran (grafik, şube ayarları, Paraşüt dahil),
  koyu tema, servis çalışanı, fotoğraf ve Paraşüt formu çalıştı; kasıtlı görsel engellendi.
- **Uygulamaya geçiş (karar kanıtla, 27 Kasım 2026):** raporlar Vercel'in bir saatlik günlüğünün yanında panelin hata
  kaydına da yazılır (aynı ihlal tek satır, sayısıyla; [HATA-KAYDI.md](HATA-KAYDI.md)). **Ayarlar › Hata kaydı** kartının
  üstü kararı söyler (`src/lib/error-log.ts` › `cspVerdict`): kayıt en az 7 gündür tutuluyorsa ve son 7 günde panelin
  kendi kodundan hiç ihlal görülmediyse "uygulanabilir"; açık ihlal varsa "henüz uygulanmasın"; 7 gün dolmadıysa ya da
  son ihlal Çözüldü işaretlenmiş ama 7 gün geçmemişse "kanıt toplanıyor" (Çözüldü bekleme süresini atlatmaz). Tarayıcı
  eklentilerinin ihlali (`chrome-extension://` …) yalnız günlüğe düşer, kayda ve karara girmez. Karar
  "uygulanabilir" deyince Vercel'de `CSP_ENFORCE=1` eklenip yeniden deploy edilir. Bir şey bozulursa değişkeni silip
  yeniden deploy etmek geri alır. Yeni bir dış kaynak (CDN, analiz, harita) eklenecekse önce `src/lib/csp.ts`'e yazılır.


**Kamera izni** (26 Kasım 2026, güvenlik notu): `Permissions-Policy` her yanıtta `camera=(), microphone=()` ile
kapalıdır; yalnız `/panel` sayfalarında `camera=(self), microphone=(self)` olur (`next.config.ts`
`PANEL_PERMISSIONS`, deneme `tests/ses-cikisi.test.ts`). **Neden:** belge tarayıcının canlı vizörü
([FOTOGRAF.md](FOTOGRAF.md) › Canlı vizör) kâğıdın kenarlarını kamerada canlı gösterip sabit tutulunca kendiliğinden
çeker; bunun için `getUserMedia` gerekir, `camera=()` onu tarayıcıda engeller. **Kapsam:** `self` yalnız panelin
kendi kökeni demek; başka kökenden bir çerçeve (zaten `frame-ancestors 'none'` ve `X-Frame-Options: DENY` ile yok) ya
da panelin dışındaki sayfalar (giriş, davet, QR menü) kamerayı açamaz. Kamera yalnız kullanıcı **Fotoğraf çek**'e
bastığında açılır; tarayıcı izin sorar ve açıkken kendi göstergesini gösterir. Görüntü telefonda işlenir, hiçbir
kare sunucuya gitmez (yalnız kullanıcının **Kullan** dediği fotoğraf eskisi gibi yüklenir); vizör kapanınca ya da
sekme gizlenince akış durur. İzin verilmezse telefonun kendi kamerası (`<input capture>`, sayfaya izin gerektirmez)
kullanılır. CSP ile uyum: video `srcObject` ile oynar (`media-src` devreye girmez), vizörün Worker'ı kendi kökeninden
derlenmiş dosyadır (`worker-src 'self' blob:`); tam politika uygulanınca da değişiklik gerekmez. Geri almak:
`PANEL_PERMISSIONS`'ta `camera=()` (vizör kendiliğinden eski yola döner). Aynı izni mağaza ekranlarının **Kamerayla
okut** düğmesi kullanır (KP-47b; [BARKOD.md](BARKOD.md) › Kamerayla okutma): kamera yalnız düğmeye basılınca açılır,
görüntü telefonda işlenir, hiçbir kare sunucuya gitmez; pencere kapanınca, sekme gizlenince ve sayfadan çıkınca akış
durur. `Permissions-Policy` bu işle değişmedi.

## 6a. Kullanıcılar ve iki adımlı doğrulama

- **Ayarlar › Kullanıcılar & roller** (`/panel/kullanicilar`; Ayarlar sayfasının en üstündeki kart da oraya gider):
  **Kullanıcı ekle** → ad, giriş e-postası, rol (Personel, Müdür; Yönetici burada kapalı, aşağıda
  **Yönetici hesapları**) ve parola adımı:
  - **Parolayı ben belirleyeyim:** hazır gelen okunur güçlü parola (12 karakter, karışan harf yok; "Güçlü parola
    oluştur" ile yenisi), göster/gizle ve kopyala.
  - **Davet bağlantısı gönder:** kişi tek kullanımlık bağlantıdan (`/davet?t=…`, **72 saat**) parolasını kendisi
    belirler. O zamana kadar hesabın parola alanında hiçbir parolayla eşleşmeyen bir işaret durur, listede
    **Davet bekliyor** yazar; "Bağlantıyı yeniden oluştur / gönder" eskisini geçersiz yapıp yenisini verir.
- Ekledikten sonra **Giriş bilgileri** penceresi açılır: panel adresi (`APP_URL` + `/giris`), e-posta, parola ya da
  bağlantı. **Kopyala** hepsini tek Türkçe mesaj yapar, **WhatsApp'ta paylaş** `wa.me` ile açar, **E-postayla gönder**
  Resend ile hoş geldin e-postası yollar (gönderen: Ödemeler & hatırlatıcılar › Gönderim ayarları → `EMAIL_FROM` →
  varsayılan). `RESEND_API_KEY` yoksa e-posta düğmesi kapalıdır, kopyala ve WhatsApp çalışır. Parola ve bağlantı bu
  pencereden sonra bir daha gösterilmez. Parola e-postası 15 dakika içinde gönderilebilir: düğme parolayı değil
  kaydederken verilen mühürlü kopyayı yollar (`src/server/auth/access-handle.ts`; eylem parola tahmini için
  kullanılamasın).
- **Parola kuralı** (her yerde aynı: Hesabım, kullanıcı ekleme / düzenleme, davet ve sıfırlama;
  `src/lib/password-rules.ts`): en az 8 karakter; yaygın parolalar (`12345678`, `parola123`, `qwerty…`), kafenin adı
  (`laffogato`), e-posta adresi ve düz diziler kabul edilmez. Yazarken alanın altında söylenir. Var olan parolalar
  etkilenmez.
- Kullanıcıyı düzenle › **Güvenlik:** parola sıfırlama bağlantısı (24 saat, kişinin mevcut parolası bağlantı
  kullanılana kadar çalışır), kilit açma, iki adımlı doğrulamayı sıfırlama, bütün oturumları kapatma. Ayrıca pasif
  yapma ve (kendiniz ve son aktif yönetici hariç) kalıcı silme. Listedeki aktif / pasif anahtarı yalnız erişimi
  değiştirir; ad, e-posta ve rol olduğu gibi kalır (liste açıkken başka sekmede yapılan değişiklik geri yazılmaz, bu
  arada yönetici yapılan kişi için parola sorulur). Düzenleme penceresi açıldığından beri kişi başka bir yerde
  değiştiyse Kaydet reddedilir ("Bu kullanıcı bu arada değişti"), liste yenilenir; pencereyi kapatıp yeniden açın.
  **Kendi satırınızda** e-posta, parola, iki adımlı sıfırlama ve sıfırlama bağlantısı yoktur: bunlar Hesabım'da mevcut
  parolayla değişir (oradaki parola onayı buradan atlanamasın). Ortak cihazda işiniz bitince çıkış yapın;
  unuttuysanız başka bir cihazdan Hesabım › Oturumlar › Diğer cihazlardaki oturumları kapat.
- **Çıkış** oturumu sunucuda da kapatır: oturum çerezi rastgele bir kimlik taşır, çıkışta bu kimlik
  `revoked_sessions` tablosuna yazılır. Çerezin bir kopyası alınmış olsa da (ortak bilgisayarda eklenti, kaydedilmiş
  HAR) çıkıştan sonra geçmez; kişinin öteki cihazlarındaki oturumlar açık kalır. Aynı tarayıcıda yerine yeni oturum
  açılınca (ad değişikliği, sıradaki kişinin girişi) eskisi de kapanır. Satır çerezin süresi (30 gün) dolunca
  gereksizleşir, sonraki çıkışta silinir.
  Bu sürümden önce açılmış oturumlarda kimlik yoktur: onlarda çıkış eskisi gibi yalnız çerezi siler, kendi süreleriyle
  (en geç 30 günde) düşerler; yayından sonra kimse oturumdan düşmez.
- **Oturum düşünce** (parola değişti, hesap pasif, oturumlar kapatıldı, çıkış yapıldı) sunucu giriş sayfasına
  `?oturum=bitti&s=…` ile gönderir; `s` reddedilen çerezin kısa özetidir (sha256'nın ilk 16 hanesi). Proxy çerezi yalnız
  özet tutarsa siler: yeniden girişten sonra Geri düğmesi ya da önbellekteki eski yönlendirme yeni oturumu, başka bir
  siteden gelen `?oturum=bitti` bağlantısı geçerli oturumu silemez (geçerli oturumla açılan giriş sayfası ana sayfaya
  gider). Açık panel sekmesi oturumun düştüğünü canlı uçtan (`/api/canli` 401) anlar: canlı veriyi (hatırlatıcılar,
  karaoke, siparişler) bellekten siler ve sayfayı sunucudan yeniden ister, sunucu giriş sayfasına gönderir; panelden
  çıkınca çalan alarm (sürekli sesli hatırlatma, karaoke) da susar. Ortak tablette sıradaki kişi önceki kişinin
  hatırlatıcısını ya da karaoke tutarını görmez; yeniden giren kişinin canlı verisi baştan istenir.
- **Yönetici hesapları (28 Kasım 2026; [ROLLER.md › Yönetici hesapları](ROLLER.md#yönetici-hesapları)):** bir yönetici
  hesabına dokunan işi (yönetici açmak, yöneticilik vermek ve almak, yöneticinin e-postası, parolası ve erişimi, silmek,
  iki adımlıyı sıfırlamak, kilidi açmak, oturumları kapatmak, giriş bağlantısı) yalnız asıl yönetici yapar, Yönetim
  konsolu › **Yöneticiler**'de (`/yonetim/yoneticiler`). Kullanıcılar'da yönetici satırları herkese salt okunurdur,
  rol seçiminde Yönetici kapalıdır. Öteki yöneticiler müdür ve personel hesaplarını aşağıdaki gibi yönetir,
  başka bir yöneticinin yalnız adını değiştirebilir; kendi hesabı Hesabım'da. Ret parola sorusundan önce gelir.
- **Parolayla onay (yönetici işlemleri):** yönetici gücü veren ya da bir yönetici hesabına dokunan işlemler, işlemi
  yapan yöneticinin **kendi parolasını** ister: yönetici ekleme (parolalı ya da davetli, aktif ya da pasif),
  personeli yönetici yapma ve yöneticiyi personel yapma; bir yöneticiyi pasif ya da yeniden aktif yapma; bir
  yöneticinin giriş e-postasını ya da parolasını değiştirme (davetliye parola verme dahil); yöneticiye parola
  sıfırlama / davet bağlantısı; yöneticinin iki adımlı doğrulamasını sıfırlama; yönetici silme. Açık kalmış bir
  yönetici oturumuyla yeni yönetici açılamaz, başka bir yöneticinin hesabı ele geçirilemez. Personeli yönetici
  yapınca bekleyen davet / sıfırlama bağlantısı iptal olur (personelken parola sorulmadan oluşturulmuştu; yöneticiye
  yenisi parolayla oluşturulur). Personelin parolası ve e-postası ise parola sorulmadan değişir: birini yönetici
  yapmadan önce kendi parolasıyla girebildiğinden emin olun. Personel işleri, ad değişikliği, kilit açma ve "Tüm
  oturumlarını kapat" sormaz (savunma araçları hızlı kalır). Kural tek yerde
  (`src/lib/step-up.ts`); sunucu her eylemde veritabanındaki önceki hâlle yeniden denetler, parolayı ilk yazımdan
  önce ister. Sınır Hesabım'la ortaktır: kişi başına 15 dakikada 5 hatalı parola (Hesabım ve Kullanıcılar birlikte
  sayılır); hatalar işlem geçmişine "Hatalı parola onayı (Kullanıcılar)" diye, neyin denendiğiyle yazılır. Ortak
  bilgisayarda tarayıcıya parolanızı kaydettirmeyin; kaydedilmiş parola bu onayı da doldurur. Personel hesabı açmak
  bilerek parola istemez (işlem geçmişine yazılır).
- **Giriş kilidi:** 5 hatalı denemede hesap 15 dakika kilitlenir (parola ve iki adımlı kod birlikte sayılır).
  Asıl yöneticinin kilidi art arda büyür: 15 dakika, 1 saat, sonra 6 saat; önceki kilit 24 saatten eskiyse ya da
  başarılı giriş, parola sıfırlama veya kilit açma araya girdiyse yeniden 15 dakika. Her kilitte asıl yöneticiye
  e-posta gider (saatte en çok bir, Resend kuruluysa).
  Her deneme doğrulanmadan **önce** sayılır: aynı anda gönderilen yüzlerce istek de 5'i aşamaz. Kilit işlem
  geçmişine "Hesap kilitlendi" diye yazılır. Daha önce bu hesapla giriş yapılmış tarayıcı bu kilide takılmaz
  (başkası adresinizi bilip hesabı kilitleyerek sizi dışarıda bırakamasın); o tarayıcının kendi 10 deneme hakkı
  vardır; o kilit dolunca Kullanıcılar'da kişinin satırında **Bir cihazda kilitli** yazar, **Kilidi aç** hesabın
  kilidiyle birlikte cihazların kilitlerini de açar. Bu "bilinen cihaz" kaydı kişinin oturum sürümüne bağlıdır: parola
  değişince, iki adımlı açılıp kapanınca ya da oturumlar kapatılınca öteki tarayıcılar için geçmez, bir sonraki
  başarılı girişte yeniden tanınır. Önceki sürümün cihaz kaydı (oturum sürümsüz) 25 Kasım 2026'ya kadar tanınır
  (`LEGACY_DEVICE_UNTIL`): o zamana kadar herkes en az bir kez girer (oturum en çok 30 gün) ve kayıt yeni biçimde
  yazılır. Bir IP adresinden 15 dakikada en çok 20 deneme yapılabilir (başarılı giriş sayılmaz).
- **Çerezler:** üretimde `__Host-laf_session` (oturum, 30 gün), `__Host-laf_2fa` (kod adımı, 10 dakika) ve
  `__Host-laf_cihaz` (bilinen cihaz, 1 yıl; yeni cihaz uyarısı da buna bakar): `__Host-` öneki sayesinde laffogato.net ya da başka bir alt alan adı bu
  çerezleri yerine koyamaz. Önceki sürümün öneksiz çerezleri (`laf_session`…) bir süre okunur, yenisi yazılınca
  silinir; kimsenin oturumu düşmez.
- **Fatura belgesi yükleme** (`POST /api/faturalar/<id>/belge`) yalnız panelin kendi sayfasından gelen isteği kabul
  eder (Origin = Host).
- **Giriş sayfası › Parolamı unuttum:** e-posta istenir, yanıt her durumda aynıdır ("kayıtlıysa bağlantı
  gönderildi"). Resend kuruluysa 2 saatlik sıfırlama bağlantısı gider. Kurulu değilse form gösterilmez, iki yol
  söylenir: asıl yönetici Yönetim konsolunun "Parolamı unuttum" sayfasında (`/yonetim/parola`) parola kurtarma koduyla
  yeniler; öteki hesaplara yöneticisi Kullanıcılar › Giriş bağlantısı ile tek kullanımlık bağlantı iletir. Sınırlar: aynı IP'den 15 dakikada 10, aynı e-postaya saatte 3 istek, kişi başına saatte en
  fazla 3 bağlantı.
- **/davet** sayfası herkese açıktır (oturum gerektirmez, oturum açmaz): ad ve e-postayı gösterir, yeni parola +
  tekrarı (parola kuralıyla) ister, kaydedince bağlantıyı kullanılmış sayar, kişinin açık oturumlarını kapatır ve
  "Parolanız kaydedildi" mesajıyla `/giris`'e geçer. Sayfayı açmak bağlantıyı tüketmez (WhatsApp önizlemesi de
  açar); bir bağlantıyla en fazla 10 deneme yapılır. Parola kuralına (e-posta adresini içermesin dahil) ya da tekrar
  alanına takılan deneme sayılmaz: sayfa bunları yazarken alanın altında söyler, düğme kapalı kalır.
- Bağlantılar `user_tokens` tablosunda durur: yalnızca anahtarın sha256 özeti, son geçerlilik, kullanım anı ve deneme
  sayısı. Ham anahtar (32 rastgele bayt, base64url) yalnızca oluşturulduğu anda bir kez gösterilir, günlüğe yazılmaz.
  Bir kişinin aynı anda tek geçerli bağlantısı olur; 30 günden eski satırlar kendiliğinden silinir. Tablo
  `drizzle/0008_kullanici_davet.sql` ile gelir (deploy'da `npm run build` öncesi migration çalışır).
- `APP_URL` bağlantılardaki adrestir (yoksa `https://ladmin.laffogato.net`); önizleme ortamında kendi adresini yazın.
- **Hesabım:** ad ve giriş e-postası (parolayla onay), parola değiştirme, iki adımlı doğrulama (açmak, kapatmak ve
  yeni kurtarma kodu parola ister): QR kodu Google Authenticator / Microsoft Authenticator / 1Password ile okutulur,
  8 tek seferlik kurtarma kodu verilir. Kurulum başladıktan sonra 15 dakika içinde onaylanmalıdır; uygulamanın kodu
  5 kez tutmazsa kurulum durur (işlem geçmişine "İki adımlı kurulum durduruldu" yazılır), bekleyen anahtar silinir ve
  kurulum parolayla yeniden başlar; pencereden Vazgeç'le çıkınca da anahtar silinir. İki adımlıyı açmak ve kapatmak,
  parola değiştirmek ve diğer cihazlardaki oturumları kapatmak öteki cihazların oturumlarını ve yöneticinin Claude
  bağlantısını kapatır; pencereler bunu önceden söyler. Telefon kaybolursa girişte "Telefonum yanımda değil" ile
  kurtarma kodu kullanılır ya da bir yönetici sıfırlar (yöneticininkini yalnız asıl yönetici); yanlış ya da daha önce kullanılmış kurtarma kodunda ekran her
  kodun bir kez çalıştığını söyler. **Oturumlar › Diğer cihazlardaki oturumları kapat** (parolayla): kasa
  bilgisayarında ya da kaybolan telefonda açık kalan oturumları parolayı değiştirmeden kapatır. Hesabım'daki parola
  onayları kişi başına 15 dakikada 5 hatayla sınırlıdır (Kullanıcılar'daki yönetici onaylarıyla aynı pay;
  `src/server/auth/step-up.ts`); hatalar işlem geçmişine yazılır. Asıl yönetici parolasını Yönetim konsolu ›
  Yöneticiler › Hesabınız › **Parolamı değiştir**'den de değiştirebilir (aynı kural ve gövde; konsol oturumu yenilenir,
  panel ve öteki cihazlardaki oturumlar kapanır).
- **Yönetici ve müdür hesaplarında zorunlu iki adımlı doğrulama: varsayılan kapalı** (Dalga 2, 26 Kasım
  2026; sahibin isteği "Yönetici hesaplarında iki adımlı doğrulama zorunlu olsun; yeni cihazdan girişte uyarı"; aynı gün
  sahip zorunlulukla panele giremedi ve "2FA isteğe bağlı olsun" dedi, PR #154). İki adımlı herkeste isteğe bağlıdır
  (Hesabım'dan açılır; açık hesabın girişinde kod adımı her zaman vardır). Vercel'de `ADMIN_2FA_REQUIRED=1` (yeniden
  yayın gerekir) zorunluluğu açar: iki adımlısı kapalı yönetici ya da müdür (`TWO_FACTOR_ROLES`) girişten
  sonra panel yerine **İki adımlı doğrulamayı kurun** ekranına (`/giris/iki-adim`) gider: parola → QR'ı okut, kodu gir → kurtarma kodlarını sakla (indir / kopyala, "kaydettim"
  işaretlenmeden geçilmez) → **Panele geç** (giriş adresindeki hedefe, Claude bağlantısının onay ekranı dahil). Kurulum Hesabım'dakiyle aynı eylemler ve
  sınırlardır (15 dakika, 5 hatalı kod; `src/lib/two-factor-setup.ts`); ekranda **Çıkış yap** da vardır. Kurana kadar
  panelin hiçbir ekranı ve eylemi açılmaz (`requireUser` kurulum ekranına gönderir), veri uçları (canlı veri, dışa
  aktarma, fotoğraflar, yedek…) ona oturumsuz gibi 401 verir (`getCurrentUser`); yalnız kurulum ekranı ve kurulumun üç
  eylemi `requireSignedIn`'den geçer (`tests/yonetici-guvenlik.test.ts` tutar). Personelde iki adımlı her zaman isteğe
  bağlı kalır.
  - **Kilitlenme olmasın:** kurulum hemen, aynı ekranda yapılır (telefona doğrulama uygulaması yeter). Telefonunu
    kaybeden kişi (yönetici, müdür) kurtarma koduyla girer; kodu da yoksa bir yönetici Kullanıcılar ›
    Güvenlik › **İki adımlıyı sıfırla** der (hedef yöneticiyse yalnız asıl yönetici, Yönetim konsolu › Yöneticiler'de,
    kendi parolasıyla; asıl yöneticinin kendisi için aşağıda **Asıl yönetici kilitlenirse**): kişi parolasıyla girer,
    kurulum ekranı açılır, yeni telefonuyla kurar. Hesabım'da kapatmak da serbesttir (telefon değiştirirken), pencere kurulum
    ekranının açılacağını söyler.
  - **Acil durum (zorunluluk açıkken):** başka yönetici de yoksa Vercel'de `ADMIN_2FA_OPTIONAL=1` (yeniden yayın
    gerekir) ya da `ADMIN_2FA_REQUIRED`'ı silmek zorunluluğu kapatır; iki adımlı yeniden isteğe bağlı olur. İki
    adımlısı **açık** hesabın girişte kod adımı bununla kalkmaz: o hesabın iki adımlısını sıfırlamak gerekir. İş bitince
    değişkeni silin. Kural `src/lib/admin-security.ts` (`adminTwoFactorRequired`; ikisinde de yalnız tam `1` sayılır).
  - Zorunluluk açılınca iki adımlısı olmayan bu üç roldeki hesaplar ilk sayfa açılışında kurulum ekranına düşer (açık
    oturumları kapanmaz; kurulum öteki cihazlardaki oturumları, iki adımlıyı açmak gibi, kapatır). Önceden kurulmuş bir Claude
    bağlantısı salt okunurdur ve kurulumla (oturum sürümü artınca) kapanır; kurulumdan önce yenisi kurulamaz.
- **Yeni cihazdan giriş uyarısı** (yönetici ve müdür hesapları, iki adımlı zorunluluğundan bağımsız;
  personel ortak tablette sırayla girer, her biri ilk girişinde uyarı alırdı): bu tarayıcıdan bu hesapla daha önce hiç giriş
  yapılmadıysa (bilinen cihaz çerezi `__Host-laf_cihaz`; oturum sürümü fark etmez, parola değişince aynı tarayıcı
  yeniden "yeni" sayılmaz) başarılı girişte (iki adımlı kodla ya da kurtarma koduyla girişte de):
  - İşlem geçmişine **Yeni cihazdan giriş** yazılır ("Chrome · Windows · IP 85.105.12.x");
  - kişinin zilinde Sistem başlığında 7 gün "Yeni cihazdan giriş: …" durur, Hesabım › Oturumlar'a götürür;
  - Resend kuruluysa hesabın kendi adresine **"Hesabınıza yeni bir cihazdan giriş yapıldı"** e-postası gider (ne
    zaman, hangi tarayıcı, kısaltılmış IP; "Giriş sizinse bir şey yapmanız gerekmez"; değilse parolanızı değiştirin ve
    diğer cihazlardaki oturumları kapatın; **Oturumlarım** düğmesi). Güvenlik bildirimidir: hatırlatma e-postalarının
    açık / kapalı ayarına bağlı değildir. Yanıttan sonra gider, girişi bekletmez; hiçbir hatası girişi bozmaz.
  - Hesabın ilk girişi (davetten sonra) uyarı değildir. Çerezleri silinen, gizli sekmede açılan tarayıcı yeni sayılır.
  - **KVKK:** saklanan yalnız tarayıcı ve işletim sisteminin adı ile kısaltılmış IP (IPv4'te son hane "x", IPv6'da ilk
    üç blok "/48"); tam IP ve tarayıcı kimliği (user-agent) hiçbir yere yazılmaz. Kod `src/server/auth/new-device.ts`,
    e-posta `src/server/auth/new-device-notice.ts`, kurallar `src/lib/admin-security.ts`; testler
    `tests/yonetici-guvenlik.test.ts`, `tests/hesap-yetki-db.test.ts` ve (müdür) `tests/roller-db.test.ts`.
- Kurtarma kodları kişiye özel tuzlu, yavaş bir özetle (scrypt) saklanır; veritabanı sızsa bile kodlar denenerek
  bulunamaz. Önceki biçimde saklanmış kodlar yenilenene kadar çalışır. Yönetim konsolu › Yöneticiler asıl yöneticinin
  kalan kurtarma kodu sayısını gösterir (iki adımlı kapalıysa açmasını önerir).
- Doğrulama anahtarı veritabanında `AUTH_SECRET`'tan türetilen anahtarla şifrelidir; `AUTH_SECRET` değişirse iki
  adımlı doğrulama yeniden kurulmalıdır.
- **Claude bağlantısı:** yalnız yönetici, parolayla onay; Hesabım › Bağlı uygulamalar'dan kaldırılır; parola değişince
  ya da oturumlar kapatılınca kapanır. Kurulum ve güvenlik ayrıntısı [CLAUDE-BAGLANTISI.md](CLAUDE-BAGLANTISI.md).

### Asıl yönetici kilitlenirse

Yönetici hesaplarını yalnız asıl yönetici yönettiği için onun hesabını başka bir yönetici açamaz, parolasını
sıfırlayamaz, iki adımlısını kapatamaz. Sırayla:

1. **Bekleyin ya da bilinen tarayıcıdan girin.** 5 hatalı denemede hesap kilitlenir ve süre dolunca kendiliğinden
   açılır; asıl yöneticide süre art arda büyür (15 dakika, 1 saat, 6 saat; kilit e-postası ve giriş sayfası kalan
   süreyi söyler). Daha önce girilmiş tarayıcı bu kilide takılmaz (onun kendi 10 deneme hakkı vardır) ve oradan
   başarılı giriş kilidi kaldırır; mümkünse o tarayıcıdan deneyin. Beklemek istemezseniz e-postayla sıfırlama (3. adım)
   kilidi kaldırır; parola kurtarma kodu (2. adım) kilit sürerken yalnız bilinen tarayıcıdan denenebilir (hatalı
   denemeler aynı kilide sayılır), başarılı olunca kilidi kaldırır.
2. **Parola kurtarma kodu** (e-posta gönderimi kapalıyken de çalışır). Yönetim konsolunun giriş sayfasındaki
   "Parolamı unuttum" (`/yonetim/parola`): e-posta, sekiz parola kurtarma kodundan biri, iki adımlı açıksa uygulamanın
   6 haneli kodu (ya da iki adımlı kurtarma kodlarından biri), yeni parola iki kez. Başarıda kod düşer (her kod bir
   kez), parola yazılır, hesap kilidi kalkar, panelde ve konsolda açık bütün oturumlar kapanır, işlem geçmişine
   "Parola kurtarma koduyla yenilendi" yazılır, e-posta açıksa hesabın adresine bildirim gider; sayfa konsol girişine
   "Parolanız yenilendi, giriş yapın" ile döner.
   - Kodlar önceden Yönetim konsolu › Yöneticiler › **Parola kurtarma kodları**'ndan oluşturulur (mevcut parolayla;
     kalan sayı kartta, kod yoksa Genel durum söyler). Kodlar bir kez gösterilir: kopyalayın, indirin ya da yazdırın,
     güvenli bir yerde saklayın. Yenileyince eskilerin hepsi geçersiz olur.
   - Parola kurtarma kodu iki adımlı kurtarma kodunun yerine geçmez, iki adımlının kurtarma kodu da parola kodunun
     yerine geçmez (ayrı tuzla, ayrı alanda: `users.password_recovery_codes`). İki adımlı açıksa telefon ya da iki
     adımlı kurtarma kodu yine gerekir: kodu çalınan biri tek başına parolayı değiştiremez.
   - Yalnız asıl yöneticinin etkin hesabında çalışır; başka her adreste, yanlış kodda ya da eksik iki adımlı kodda
     sayfa aynı tek sözü söyler (hesabın var olup olmadığı, neyin yanlış olduğu sızmaz). Sınırlar: aynı IP'den 15
     dakikada 10 deneme; hatalı denemeler girişle aynı hesap kilidine sayılır (5 hatada kilit, asıl yöneticide 15
     dakika, 1 saat, 6 saat; bilinen tarayıcının kendi payı). Her hatalı deneme işlem geçmişine yazılır.
   - Kod `src/server/actions/yonetim-parola.ts`, `src/server/auth/parola-kurtarma.ts`; testi
     `tests/parola-kurtarma-db.test.ts`.
3. **E-postayla sıfırlama** (Resend kurulu olmalı: yukarıda **E-posta gönderimini açmak**). Panelin giriş sayfasındaki
   "Parolamı unuttum" asıl yöneticinin adresine 2 saatlik sıfırlama bağlantısı gönderir (konsolun "Parolamı unuttum"
   sayfası e-posta açıkken buraya da yol verir). Bağlantıyla yeni parola belirlenir, açık oturumlar kapanır.
4. **İki adımlı kurtarma kodları.** İki adımlı açıksa ve telefon yoksa girişte "Telefonum yanımda değil" ile sekiz
   kurtarma kodundan biri girilir (her kod bir kez). Girince Hesabım'dan iki adımlıyı kapatıp yeni telefonla yeniden
   kurun ya da yeni kodlar alın.
5. **En son: kurtarma betiği** (yalnız yazılımcı, komut satırından; `scripts/asil-yonetici-kurtar.ts`). Telefon ve
   kurtarma kodları birlikte kaybolduysa (ya da hesap başka nedenle açılamıyorsa) asıl yöneticinin adresindeki hesabın
   iki adımlısını sıfırlar (anahtar ve kurtarma kodları silinir), hesap ve cihaz kilitlerini açar, oturum sürümünü
   artırır (panelde ve Yönetim konsolunda açık bütün oturumlar kapanır) ve işlem geçmişine "Asıl yönetici hesabı
   kurtarıldı (komut satırı)" yazar. **Parolaya dokunmaz**: parola 2. ya da 3. adımla, ikisi de olmuyorsa
   `--sifirlama-baglantisi` ile yenilenir. Hesap yoksa ya da yönetici değilse açık bir iletiyle durur, hiçbir şey
   yazmaz; hesap pasifse etkinleştirmez (söyler).

   ```bash
   # Önce kuru çalışma: ne yapılacağını yazar, veritabanına dokunmaz
   DATABASE_URL='<Neon bağlantı adresi>' npx tsx scripts/asil-yonetici-kurtar.ts
   # Doğruysa uygula (--uygula her kipte LADMIN_ANA_ADMIN ister)
   LADMIN_ANA_ADMIN='<bugünkü adres>' DATABASE_URL='<Neon bağlantı adresi>' npx tsx scripts/asil-yonetici-kurtar.ts --uygula
   # Parola kurtarma kodu yok ve e-posta kapalıysa: 2 saatlik tek kullanımlık sıfırlama bağlantısı (yalnız terminale)
   LADMIN_ANA_ADMIN='<bugünkü adres>' DATABASE_URL='<Neon bağlantı adresi>' npx tsx scripts/asil-yonetici-kurtar.ts --sifirlama-baglantisi --uygula
   ```

   - Adres `LADMIN_ANA_ADMIN`'dir (yoksa koddaki varsayılan adres). `--uygula` her kipte değişkeni komut satırında ister
     (canlıdaki değer; `LADMIN_ANA_ADMIN=… DATABASE_URL=… npx tsx …`): canlıdaki değer kodun varsayılanından farklıysa
     değişkensiz `--uygula` yanlış hesaba yazardı. Değişken yoksa betik hiçbir şey yazmadan durur; kuru çalışma değişkensiz de olur. Betik `.env.local`'ı okumaz; hedef yalnız komut satırından.
   - Ekrana yalnız hedefin sunucu ve veritabanı adı, hesabın adı ve adresi yazılır; parola, anahtar ve kod yazılmaz.
   - `--sifirlama-baglantisi`: kuru çalışmada bağlantı üretilmez. `--uygula` ile panelin "Parolamı unuttum"
     bağlantısıyla aynı türde 2 saatlik, tek kullanımlık bağlantı üretir (önceki bağlantıların süresi biter), bağlantıyı
     **yalnız terminale** yazar (günlüğe ve işlem geçmişine yazılmaz; işlem geçmişine yalnız "Parola sıfırlama
     bağlantısı oluşturuldu (komut satırı)"). Bağlantıyı yalnız asıl yönetici açsın; kimseyle paylaşmayın. Adres
     `APP_URL`'den (yoksa `https://ladmin.laffogato.net`). Pasif hesapta durur. İki adımlıya dokunmaz.
   - Sonra: yeni parola, giriş, Hesabım › İki adımlı doğrulama'yı yeniden kurun ve kurtarma kodlarını saklayın;
     Yönetim konsolu › Yöneticiler'den yeni parola kurtarma kodları oluşturun.
   - `ADMIN_2FA_OPTIONAL=1` bunun yerine geçmez: iki adımlısı açık hesabın girişindeki kod adımını kaldırmaz.
   - Betiğin testi `tests/asil-yonetici-kurtar-db.test.ts` (kuru çalışma yazmaz, `--uygula` yazar, yanlış hesapta durur,
     değişkensiz `--uygula` yazmaz, bağlantı ve e-posta seçenekleri).

### Asıl yöneticinin e-postasını değiştirmek

Asıl yönetici yetkisi `LADMIN_ANA_ADMIN`'deki adrese bağlıdır; bu yüzden asıl yöneticinin e-postası panelden
(Hesabım) ya da konsoldan (Yöneticiler) değişmez, alan kilitli görünür ve nedenini söyler. Değiştirmek iki adımdır
(yalnız yazılımcı ve sahip). Asıl yöneticilik **başka bir hesaba** geçecekse bu yol değil, kesintisiz olan aşağıdaki
[iki hesaplı devir](#asıl-yöneticiyi-başka-hesaba-devretmek-iki-hesapla-kesintisiz) kullanılır:

1. **Hesabın adresi, komut satırından** (önce kuru çalışma; yeni adres başka bir hesapta kayıtlıysa durur):

   ```bash
   LADMIN_ANA_ADMIN='<bugünkü adres>' DATABASE_URL='<Neon bağlantı adresi>' npx tsx scripts/asil-yonetici-kurtar.ts --eposta yeni@ornek.com
   LADMIN_ANA_ADMIN='<bugünkü adres>' DATABASE_URL='<Neon bağlantı adresi>' npx tsx scripts/asil-yonetici-kurtar.ts --eposta yeni@ornek.com --uygula
   ```

   Adres değişir, bekleyen davet ve sıfırlama bağlantılarının süresi biter, açık bütün oturumlar kapanır, işlem
   geçmişine "Asıl yöneticinin e-postası değiştirildi (komut satırı)" yazılır. Parola, iki adımlı ve kurtarma kodları
   aynı kalır.
2. **Vercel › proje › Settings › Environment Variables:** Production `LADMIN_ANA_ADMIN` = yeni adres, sonra
   Deployments › son Production yayını › Redeploy. Yeni adresle girin.

**Arada geçen sürede asıl yönetici işleri kapalıdır:** hesabın adresi değişip `LADMIN_ANA_ADMIN` henüz eski adresi
gösterirken hesap asıl yönetici sayılmaz (Yönetim konsolu açılmaz, yönetici hesapları yönetilemez, parola kurtarma
kodu çalışmaz). İki adımı art arda, birkaç dakikada yapın. Geri almak aynı yol: betiği `LADMIN_ANA_ADMIN`'in o anki
değeriyle eski adrese çalıştırın.

### Asıl yöneticiyi başka hesaba devretmek (iki hesapla, kesintisiz)

Adımları yalnız sahip yapar. Hiçbir parola yazılmaz, söylenmez ya da paylaşılmaz: her parolayı hesabın sahibi kendi davet
bağlantısından kurar. Örnek adresler: bugünkü asıl yönetici `eski-asil@ornek.com`, yenisi `yeni-asil@ornek.com`. Canlıda
0.130.0 ya da sonrası yayında olmalı. Arada asıl yöneticisiz an yoktur.

1. **Bugünkü adresi sabitleyin.** Konsol › Yöneticiler'deki kaynak satırı "kodun varsayılanından" diyorsa Vercel ›
   Production'da `LADMIN_ANA_ADMIN = eski-asil@ornek.com` girip Redeploy yapın. Asıl yönetici değişmez. "Vercel ayarından"
   diyorsa adımı atlayın.
2. **Yeni hesabı açın.** Eski asıl yönetici konsolda Yöneticiler › **Yönetici ekle**: ad, `yeni-asil@ornek.com`, **"Bütün
   şubeler"**, kendi parolasıyla onay. Davet e-postayla ya da bağlantıyla gider.
3. **Hesabı hazırlayın.** Yeni kişi davet bağlantısından parolasını kendisi kurar, panele girer, iki adımlı doğrulamayı kurar.
4. **Doğrulayın.** Konsolda yeni hesabın satırı "Etkin", davet kabul edilmiş, "İki adımlı açık" ve "Bütün şubeler" olmalı.
   Biri eksikse durun.
5. **Devredin.** Vercel › Production'da `LADMIN_ANA_ADMIN = yeni-asil@ornek.com`, sonra Redeploy. Yayın açıldığı an yeni
   hesap asıl yöneticidir; eskisinin konsol oturumu kendiliğinden düşer. Eski asıl yönetici 7. adıma kadar bütün şubeleri
   gören yöneticidir.
6. **Kurtarma kodları.** Yeni asıl yönetici konsola girer, **parola kurtarma kodlarını** üretip çevrimdışı saklar.
7. **Eski asıl yöneticiyi (ve gerekirse öbür yöneticileri) sınırlayın.** Konsol › Yöneticiler › kişi › İşlemler › Gördüğü
   şubeler › **"Seçili şubeler"**: işlettiği şubeler, **"Şubeleri kaydet"** ve asıl yöneticinin kendi parolası. Kafeleri
   işleten yöneticide bütün Türk lirası şubeleri, online kanal dahil, seçilir: kapsama satırı "İşletme geneli ekranlar …
   açık" demelidir. Aynı iş şubelerin sayfasından da yapılır (Şubenin yöneticileri).
8. Aşağıdaki [sınırlamadan sonraki temizliği](#yöneticiyi-sınırladıktan-sonra-adresler-kimlik-bilgileri-uzaktan) yapın.
9. **Doğrulayın.** Sınırlanan yönetici yeniden girer: seçicide yalnız şubeleri ve "Tümü"; Kullanıcılar, Onaylar, zil ve
   İşlem geçmişinde öbür şubenin satırı yok; Ayarlar'da Yedek yok; öbür şubenin sayfası "Bu ekran hesabınıza kapalı" ya da
   bulunamadı der. Ertesi sabahki e-postasında öbür şubenin adı geçmez. Yeni asıl yöneticinin seçicisinde bütün şubeler var.
10. **Başka işletmenin yöneticisi.** Konsol › Şubeler ve kasalar › şube › Şubenin yöneticileri › **Yönetici ekle**: davet
    baştan o şubeyle sınırlıdır. Bütün şubeleri gören bir yöneticisi varsa o satırda **"Yalnız bu şubeyle sınırla"**.

Kasa açılışı, şube açma ve kapama artık yeni asıl yöneticinin işidir. Dönem kapanışı, Yedek, Claude bağlantısı, şubesiz kapalı
gün, ortak kontrol listeleri ve gider kategorileri bütün şubeleri gören yöneticide kalır
([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)).

### Yöneticiyi sınırladıktan sonra: adresler, kimlik bilgileri, Uzaktan

Sınır panelin ekranlarını ve bildirimlerini hemen kapatır; önceden dağıtılmış adres ve anahtarları asıl yönetici elden
geçirir.

**E-posta adresleri** (seçici "Tümü"deyken):

- Ödemeler › Bildirim adresleri: "bütün şubeler" yazan her adres için karar verin. Yalnız kafelerle ilgili adrese (muhasebeci,
  ortak kutu) Türk lirası şubelerinin hepsi tek tek seçilir; yurt dışı şubesinin kaydı o e-postaya girmez. "Bütün şubeler"de
  yalnız her şubeyi görmesi gereken adres kalır.
- Şubeler › şube › **Kasa raporu e-postası**, gün sonu ve vardiya e-postası ayarları: başka işletmenin şubesiyle "aynı" bağı
  varsa kaldırın, her listede yalnız o işletmenin adresleri kalsın.
- `CASH_REPORT_RECIPIENTS` yalnız eski genel kaydın sahibi şubeye ve ona bağlı şubelere uygulanır: kendi listesi olan şube
  ona bağlı değildir.

**Kimlik bilgileri** (sınırlanan yönetici öbür şubeyi eskiden kurduysa ya da yönettiyse):

- Konsol › Şubeler ve kasalar › şube › AsilPOS bağlantısı: kasa anahtarını yenileyin, kasayı yeniden bağlayın. Kısa kesinti
  olur, dükkân kapalıyken yapın.
- Kasadaki ilk personel PIN'lerini şubenin müdürü kasada yeniler.
- Parolasını yöneticinin yazdığı hesaplarda: Kullanıcılar › hesap › **Her yerden çıkış** ve kişiye parola sıfırlama
  bağlantısı. Parolayı kişi kendisi kurar. Bekleyen davetler sınırlamayla kapandı; gerekiyorsa yenisi gönderilir.

**AsilPOS Uzaktan:** üyelik panelin sınırından ayrıdır. Üye listesinde (Uzaktan yönetim › Panel
erişimi) ve kasa projesinin `ASILPOS_UYE_EPOSTA` değişkeninde yalnız bütün şubeleri görmesi gereken kişiler kalır. Panelin
Uzaktan fiyat ucu sınırlı yöneticiye yalnız kendi şubelerini açar.

### Devri ve sınırı geri almak

- **Devirden önce** (5. adım): geri alınacak bir şey yok; yeni hesap yalnız bir yöneticidir, istenirse "Erişimi kapat".
- **Devirden sonra:** `LADMIN_ANA_ADMIN = eski-asil@ornek.com` ve Redeploy. Eski hesap yeniden asıl yöneticidir ve şube
  satırları dursa da sınırsızdır; yeni hesap bütün şubeleri gören yönetici olarak kalır.
- **Yalnız sınırı kaldırmak:** Konsol › Yöneticiler › kişi › "Bütün şubeler" (onay ister). Adres bağları, yenilenen anahtar
  ve kapanan Uzaktan üyeliği kendiliğinden geri gelmez.
- **Kodu 0.130.0 öncesine döndürmek:** göç yalnız ekleme yaptığı için eski kod çalışır, ama eski kod sınırı bilmez:
  **sınırlı yöneticiler bütün şubeleri görür.** Kodu döndürmeden önce başka işletmenin sınırlı yöneticilerini konsolda
  "Erişimi kapat" ile pasif yapın.

**QR menü.** Müşterinin tam menüsü `https://laffogato.net/menu`'dedir: alerjenler (Gıda Etiketleme Yönetmeliği) ve
fiyat listesinin tarihi (Fiyat Etiketi Yönetmeliği) oradadır, panelin menüsünde yoktur. Yeni QR basılacaksa
`https://laffogato.net/menu` için oluşturun (masalardaki QR kartları zaten sitenin masa sayfasını açar). Panelin kendi
menüsü (`ladmin.laffogato.net/menu`) **Ayarlar → QR menü → Menüyü yayınla** ile açılır; yayında değilken ya da
gösterilecek ürün yokken müşteriyi `laffogato.net/menu`'ye yönlendirir (yönetici önizlemesi `?onizleme=1` hariç),
yayındayken de alerjen bilgisi için oraya bağlantı verir. Sitenin adresi `LAFFOGATO_URL`'den gelir.

## 7. Güncelleme ve yedek

- Kodda değişiklik yapıp Git'e gönderdiğinizde Vercel yeniden deploy eder. Şema değiştiyse `npm run db:generate`
  ile migration üretip onu da gönderin; canlı derlemede otomatik uygulanır (önizlemede uygulanmaz, § 3).
- **Production yalnız main'den.** Bir dalın önizlemesi **asla** Production'a terfi ettirilmez ("Promote to
  Production") ve Production'a yeniden derlenmez ("Redeploy" → Production): Vercel ikisinde de dalı canlının ortam
  değişkenleriyle (`VERCEL_ENV=production`) yeniden derler; dalın incelenmemiş migration'ı canlı veritabanına uygulanır,
  dalın kodu bütün canlı sırlarıyla (`AUTH_SECRET`, `PARASUT_*`, `RESEND_API_KEY`, `CRON_SECRET`) ladmin'de çalışır.
  21 ve 26 Eki 2026'da iki kez oldu; ikincisinde PR'ın migration'ı sonra yeniden üretildi, sonraki main derlemesi
  `relation "pos_daily_sales" already exists` ile düştü (aşağıda, 0040). Bu yüzden derleme öncesi hazırlık
  (`scripts/predeploy-guard.ts` › `productionBranchRefusal`) Production derlemesinin dalına (`VERCEL_GIT_COMMIT_REF`)
  bakar: `main` değilse derleme veritabanına hiç bağlanmadan `✗ Production derlemesi yalnız main dalından yapılır; bu
  derlemenin dalı: …` diye durur, yayındaki sürüm ve şema değişmez. Değişiklik canlıya PR'la main'e birleşerek gider.
  - Dalı bilinmeyen derleme (yerel `npm run build`, Git'siz CLI dağıtımı) denetlenmez; Instant Rollback yeniden
    derlemediği için etkilenmez.
  - **Bekçi yalnız onu içeren commit'te çalışır.** Derleme komutu (`tsx scripts/predeploy.ts && next build && …`) derlenen
    commit'in kendi dosyalarını çalıştırır; bekçi main'e 27 Eki 2026'da (Denetim B05) geldi. Ondan önce açılmış ve
    main'le birleştirilmemiş dallar (eski `claude/*` dalları; 26 Ekim'in `claude/lafpos-baglantisi` dağıtımı
    `dpl_4pdszt…`, commit `593c536` dahil) Production'a yeniden derlenir ya da terfi ettirilirse **durmaz**:
    - dalın birleşmemiş migration'ı canlının en yeni migration'ından eskiyse drizzle onu atlar ve `verifyMigrations`
      derlemeyi `Migration uygulanmadı: …` diye durdurur (bu denetim de 22 Eki 2026'dan, #7'den önce açılmış dallarda
      yoktur); daha yeniyse canlı veritabanına uygulanır;
    - migration'ı olmasa da dalın eski kodu bütün canlı sırlarıyla ladmin'de yayına çıkar.

    Bu yüzden eski dal dağıtımları **hiçbir zaman** yeniden derlenmez ("Redeploy") ve terfi ettirilmez. Eski bir dalda
    yeniden çalışmadan önce dal main'le birleştirilir; böylece hem bekçiyi hem `vercel.json` › `git.deploymentEnabled`'ı
    (§ 3) alır. Birleştirmeden önce eski dala gönderilen bir commit yeni bir önizleme açar ve o önizlemede de bekçi
    yoktur. Bekçiyi eski commit'lere de yaymanın yolu Vercel › Project Settings › Build & Development › **Build
    Command**'dır (hiçbir commit'in `vercel.json`'ı `buildCommand` koymaz, ayar her derlemede geçerli olur); bu ayar
    sahibin kararıdır ve yapılana kadar yukarıdaki kural geçerlidir ([KALAN-ISLER.md](planlar/KALAN-ISLER.md),
    soru 10).
  - Bilerek yapılan acil dağıtım (main bozuk, düzeltme dalda) yalnız o derlemeye anahtar verilerek yapılır:
    dal çalışma kopyasında `vercel deploy --prod --build-env ALLOW_BRANCH_PRODUCTION=1`. Derleme günlüğüne
    `! Production derlemesi <dal> dalından (ALLOW_BRANCH_PRODUCTION=1 ile bilerek)` yazılır. Değişkeni proje ayarlarına
    eklemeyin (ekleyen olursa işi bitince silin): ayarda kalırsa bekçi her dal için kapanır. Dalın migration'ı canlıya
    uygulanmış olur; dal sonra main'e birleşirken migration **yeniden üretilmez** (aşağıdaki kural).
- **Anahtar uyumu üç depoda (27 Kasım 2026; [ASILPOS.md](ASILPOS.md) › Anahtar değişimi).** Yayın sırası: önce AsilPOS
  Uzaktan (kasa deposunun `uyum-1` dalı: `_ONCEKI`'yi tanır, imzalı yanıtta `x-laf-anahtar` başlığı, `/api/health`'te
  `onceki`) ve site (`uyum-anahtar`: `LAFPOS_SYNC_SECRET_ONCEKI`, aynı başlık), sonra panel. Panel önce çıkarsa da
  güvenli: uyarının adımları uçta `_ONCEKI` desteğini görmedikçe uçtaki değeri değiştirtmez (paneli eskiye döndürtür),
  kart "önceki anahtarı da tanır" demedikçe belge değişime başlatmaz. Panelden geriye Instant Rollback güvenli
  (`integration_state` satırındaki yeni alanları eski kod yok sayar). Uzaktan ya da site eski sürüme dönerse ilk başlıksız
  2xx yanıtla kart "önceki anahtarı tanımıyor" der; değişimin ortasında dönülmez.
- **Migration kuralları.** Drizzle bir migration'ı yalnız günlükteki zamanı (`drizzle/meta/_journal.json` › `when`,
  üretildiği an) veritabanındaki en yeni kayıttan sonraysa uygular; daha yeni tarihli bir migration önce uygulandıysa
  eskisi **hata vermeden atlanır**. Bu yüzden:
  - Migration'ı dalı main'le birleştirdikten hemen sonra üretin (`npm run db:generate -- --name <ad>`). Önce
    üretilmiş bir migration'ı olan dal main'e geç kalırsa: dalı main'le birleştirin, `drizzle/meta/_journal.json`'ı
    main'dekiyle değiştirin, dalın kendi `drizzle/00NN_*.sql` ve `drizzle/meta/00NN_snapshot.json` dosyalarını silin,
    yeniden üretin. Migration'lı dallar birer birer birleştirilir. `tests/migrations.test.ts` günlükteki zamanlar
    sırayla artmıyorsa düşer.
  - Uygulanmış bir migration elle değiştirilmez (tek istisna: 0018'deki gibi `IF NOT EXISTS` onarımı, inceleyen
    isterse) ve **yeniden üretilmez**: canlıya hangi yoldan gittiği önemli değildir (main, önizleme ya da Production'a
    alınmış bir dal yayını). 26 Eki 2026: `0040_lafpos_baglantisi` 12:19'da bir dal yayınıyla canlıya uygulanmıştı; PR
    birleşmeden önce yeni sütunla yeniden üretilince drizzle onu yeni migration saydı, `pos_daily_sales`'ı yeniden
    kurmaya çalıştı ve canlı derleme durdu (yayındaki sürüm değişmedi). Düzeltme: 0040 canlıdaki hâline döndü, sütun
    `0041_kasaya_giren` ile eklendi. Birleşmemiş bir dalın migration'ını yeniden üretmeden önce canlıda kaydı var mı
    bakın (`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 3`).
  - Eski bir yedeğin verisiyle takılan migration (boş veritabanında ve canlıda geçmiş) yine değiştirilmez: geri
    yüklemenin ondan hemen önce çalıştırdığı ek adım `src/lib/backup/format.ts` › `BEFORE_MIGRATION_SQL`'e yazılır
    ([YEDEK.md](YEDEK.md) § 4). Örnek: `0056_sube_kirilimi` eski satırları 'tuzla'ya bağlar, kayıt ancak 0057'de
    yazılır. Aynı nedenle şubelerden (0053) önceki, verisi olan bir veritabanında `npm run db:migrate` 0056'da yabancı
    anahtar hatası verir (drizzle bekleyenlerin hepsini tek işlemde uygular, hiçbir şey değişmez): böyle bir veritabanı
    `npm run db:backup` ile alınıp boş bir veritabanına `npm run db:restore` ile yüklenir.
  - Migration'lar eklemeli ya da geriye uyumlu olsun: Vercel'in Instant Rollback'i yeniden derlemez, eski kod yeni
    şemada çalışır (sütun silmek, adını değiştirmek, NOT NULL varsayılansız sütun eklemek eski kodu bozar). Geriye
    uyumsuz bir migration'dan sonra Instant Rollback yapmayın; düzeltmeyi ileri yayınlayın.
  - Geri dönüşte migration'ın eklediği tablo ya da sütun yerinde bırakılır; düşürülecekse `drizzle.__drizzle_migrations`'taki
    kaydı da (`created_at` = günlükteki `when`) aynı işlemde silinir, yoksa yeniden yayında migration atlanır ve tablo geri
    gelmez.
  - **kasa_ay_bilgisi_butunluk** (kasa bütünlüğü ve kasa raporlarından ay bilgisi): ay bilgisinin indirim ve ödenmezi
    artık boş olabilir (boş = kasa raporlarından), eski kod boş beklemez. Bu sürümden geriye Instant Rollback
    yapmayın; düzeltmeyi ileri yayınlayın.
  - **istemci_anahtari** (`waste_entries`, `invoices`, `findings` › `client_key`, denetim UI-01 ve UI-03): boş
    olabilen sütunlar ve benzersiz dizinler, eklemeli; geri doldurulacak satır yok. Bu sürümden geriye Instant Rollback
    yapılırsa eski kod sütuna bakmaz: zayi formu, Fatura ekle ve Bulgu ekle yeniden çift basışta iki kayıt açabilir;
    yazılmış anahtarlar zarar vermez.
  - **fatura_kaynagi_onarimi** (yalnız veri, denetim FC-02; [PARASUT.md](PARASUT.md) § 3): hiçbir Paraşüt belgesine
    bağlı olmayan elle girilmiş / içe aktarılmış faturanın kaynağını (`source`) bir kez eskisine döndürür; şema değişmez, eski kod da
    çalışır. Bu sürümden geriye Instant Rollback yapılırsa eski eşitleme e-faturası reddedilen kaydı yine Paraşüt'e bağlı
    bırakır (tutarı kilitli); migration yeniden çalışmaz, o kayıtlar ileri yayınla gelen eşitlemede de düzelmez.
  - **Paraşüt alınan miktarı hesap gününe geçti** (yalnız veri, migration yok; [DONEM-KAPANISI.md](DONEM-KAPANISI.md) §2
    "Kurala geçiş"): yayından sonraki ilk hesap kapalı ayları bir kez yeniden yazar ve `integration_state`'e
    `parasut.purchaseQuantityRule` işaretini koyar. Yayını Paraşüt eşitlemesi sürmüyorken yapın. Bu sürümden geriye
    Instant Rollback yapılırsa eski kod kapalı ayları yine belgenin tarihiyle yazar; yeniden ileri almadan önce işareti
    silin (`delete from integration_state where key = 'parasut.purchaseQuantityRule'`), sonraki ilk hesap geçişi yineler.
    Silinmezse kapalı ayların alınanı eski kuralla donar.
  - **cikista_oturum_kapanir** (`revoked_sessions`, § 6a Çıkış): yalnız yeni tablo, eklemeli. Bu sürümden geriye
    Instant Rollback yapılırsa eski kod tabloya bakmaz: çıkışta kapatılmış oturumların kopyaları yeniden geçer (yalnız
    çerezi kopyalanmış oturumlar için önemli).
  - **kapali_gun_subesi** (`special_days.branch_id`; docs/SUBE.md › Kapalı gün): boş sütun, eklemeli; var olan kapalı
    günler işletme geneli kalır (geri doldurma yok). Geriye Instant Rollback yapılırsa eski kod sütuna bakmaz: şubeli
    kapalı günler bütün şubelerde kapalı sayılır.
  - **satis_tahmini** (satış tahmini: `special_days`, `weather_days`, `forecast_snapshots`): yalnız yeni tablolar,
    eklemeli; eski kod onlara dokunmaz. Satış tahmini 4 Kasım 2026'da kalktı: `special_days` (Özel günler) kullanılıyor,
    hava durumu isteği ve `WEATHER_CONTACT` artık yok.
  - **asilpos_adi** (0098, ad değişikliği; [ASILPOS.md](ASILPOS.md) başı): yalnız genişletme, eski sürüm yeni şemada
    çalışır (eski adlı görünümler, tetikleyiciler; saklanan değerler eski adla yazılır), Instant Rollback yapılabilir.
    İki fark kalır:
    - Yedek: 0098'den önceki sürüm kurulum kodlarının tablosunu yeni adıyla (`asilpos_installs`) tanımaz ve yedeğe
      döker (özet ve mühürlü kod). Yeni sürümün derlemesi sürerken ve geri dönülmüş eski sürüm yayındayken **elle yedek
      alınmaz**; o sırada alınmış (otomatik ya da elle) bir dosya paylaşılmaz. Geri yükleme bu tabloyu dosyada olsa da
      yüklemez ([YEDEK.md](YEDEK.md) § 4).
    - Kör kasa: yeni sürümün yazdığı otomatik kasa raporu notunda ürünün yeni adı geçer; geri dönülürse eski sürüm bu
      notlardaki açılış cümlesini (beklenen açılış) personelden gizlemez. Yalnız yeni sürümün yazdığı günler; ileri
      yayınla düzelir.
  - **Mağaza stoğunun seviye 4 duyurusu** (0.158.0; migration yok): bu sürümden geriye, 0.158.0'dan önceki bir dağıtıma Instant
    Rollback yapmayın. Önceki sürümler kasanın 4 numaralı bildirimini 400 ile reddeder, kasa da onu kalıcı ret sayıp bekletir. Duyuru
    `STOK_SOZLESME_SEVIYESI` 3 yazılıp ileri yayınla geri alınır ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Seviye duyurusunu geri almak).
    Seviye 5 duyurusu için de aynı (0.202.1; göç 0167 yalnız bir denetimi genişletir): seviye 5 bilen kasa sürümü kurulduktan sonra
    0.202.1'den önceki dağıtıma Instant Rollback yapmayın; duyuru 4 yazılıp ileri yayınla geri alınır.
- **Aynı anda iki canlı derleme (26 Kas 2026).** Migration bir danışma kilidi altında çalışır
  (`scripts/migrate.ts`): ikinci derleme `… Başka bir migration sürüyor (pid …); bitmesi bekleniyor, en çok 10 dk`
  yazar, öteki bitince uygulanmış migration'ları **kilidi aldıktan sonra** okur ve `✓ Veritabanı şeması güncel` der.
  Önceden ikisi birden uygulamaya kalkıyordu: #151'in derlemesi 0087–0092'yi uygularken (11:27–11:46 UTC) başlayan
  #152'ninki kaydı ilk işlem commit olmadan okudu ve `column "company_wide" of relation "invoices" already exists`
  ile düştü. Kilit oturum kilididir, tek bağlantıda tutulur; bu yüzden migration yalnız havuzsuz adrese
  (`DATABASE_URL_UNPOOLED`) gider, havuzlu (Neon `-pooler`, PgBouncer) adreste derleme şemaya dokunmadan durur. Öteki
  migration 10 dakikada bitmezse derleme `Migration kilidi … içinde alınamadı` diye durur ve kilidi tutan oturumu
  (pid, uygulama adı) yazar; şema ve yayındaki sürüm değişmez.
- **Tablo kilidi beklemesi.** `ALTER TABLE` tabloyu tutan her açık işlemin bitmesini bekler; beklerken canlı
  uygulamanın o tabloya her sorgusu da onun arkasında sıraya girer. #151'in migration'ının 18 dakikası büyük olasılıkla
  buydu (tutan işlem kaydedilmemişti). Artık her tablo kilidi en çok 15 sn beklenir (`lock_timeout`); süre dolunca
  işlem geri alınır, hiçbir şey değişmez, 15 sn sonra yeniden denenir (en çok 4 deneme; `MIGRATION_LIMITS`). Denemeler
  biterse derleme `Migration 4 denemede de tablo kilidini alamadı …` diye durur ve uzun süredir açık işlemleri yazar
  (pid, durum, süre, tuttuğu tablolar, son sorgu). Açık işlem bitince yeniden dağıtılır; `idle in transaction` bir
  oturum takılı kaldıysa Neon'un SQL Editor'ünde `select pg_terminate_backend(<pid>)` ile kapatılır.
- **"veritabanına ulaşılamadı" hatası.** Canlı derleme ve `npm run db:migrate` önce veritabanına bağlanır. Bağlanamazsa
  tek satır yazar ve çıkış kodu 1 ile durur: `Veritabanı hazırlığı başarısız: veritabanına ulaşılamadı (<sınıf>:
  <neden>; kod <kod>); yayındaki sürüm değişmedi. <ne yapılacağı>` (`db:migrate`'te başı `Migration uygulanamadı:`;
  `scripts/baglanti-hatasi.ts`). Sınıflar `/api/health`'in `neden`iyle aynıdır ([BILDIRIMLER.md](BILDIRIMLER.md) › Panel
  kapalıyken dış izleme). Satırda sunucunun iletisi, adresi ve kullanıcısı yoktur; yapılacak iş, bağlanılan veritabanınındır:
  yeni adres (§ 4) tanımlıyken `PANEL_DATABASE_URL_SIFRELI`'yi ve Coolify'daki kapıyı söyler, Neon'un değişkenlerini
  değil. `kota`da planı yükseltin (Vercel › Storage › Settings › Change Configuration) ya da yeni dönemi bekleyin; veritabanı açılınca son Production yayınını
  yeniden derleyin (Deployments › ⋯ › Redeploy; yalnız `main`'den). Kapalıyken gönderilen her sürüm böyle düşer, eskisi
  yayında kalır; açılınca yalnız en sonuncusunu yayınlamak yeter, migration'lar sırayla uygulanır.
- **"Migration uygulanmadı" hatası.** Canlı derleme (ve `npm run db:migrate`) migration'dan sonra günlükteki her
  girdinin `drizzle.__drizzle_migrations`'ta kaydını arar (`scripts/migration-check.ts`). Eksik varsa derleme
  `Migration uygulanmadı: 0021_x … (sıra bozuk)` diye durur ve yayındaki sürüm değişmez. Çözüm: yukarıdaki gibi
  migration'ı main'in ardına yeniden üretip gönderin. Şema değişikliği canlıda zaten varsa (ör. bir önizleme uyguladı),
  eksik satır elle eklenir: `insert into drizzle.__drizzle_migrations (hash, created_at) values ('<sha256>', <when>)`
  (değerler günlükten; yalnız şemanın gerçekten aynı olduğu doğrulandıktan sonra).
- **"Veritabanında depoda olmayan N migration kaydı var" uyarısı** derlemeyi durdurmaz: günlükte olmayan bir kayıt
  (bir önizlemenin ya da birleşmemiş bir dalın uyguladığı). Canlıda bir tane bilinen kayıt var: 21 Eki 2026'da bir
  önizlemenin erken uyguladığı menü migration'ı (created_at 1792621679613); aynı değişiklik 0018 olarak
  `IF NOT EXISTS` ile yeniden uygulandı. Bu kayıt için uyarı artık yazılmaz (`scripts/migration-check.ts` ›
  `KNOWN_ORPHANS`): her derlemede çıkan uyarıya alışılıp yeni bir kayıt gözden kaçmasın. Uyarı görünürse yenidir: hangi
  dalın uyguladığına ve şemanın koddakiyle aynı olduğuna bakın
  (`select created_at, hash from drizzle.__drizzle_migrations order by created_at`).
- Derleme günlüğündeki iki npm uyarısı zararsızdır: `npm warn install-scripts … esbuild, unrs-resolver` (geliştirme
  araçlarının kurulum betikleri; esbuild platform paketinden yine çalışır) ve `npm warn Unknown env config "cache-dir"`
  (Vercel'in derleme ortamından).
- `package.json` › `overrides`: `@vercel/blob`'un zinciri (`@vercel/oidc` 3.x › `@vercel/cli-config` 0.3.1) zod'u
  4.1.11'e sabitliyor; bu sürümde yüksek önemli bir açık var (GHSA-mrhx-c7xc-m3w5, 4.6.6'da kapandı). Zincirdeki zod
  projenin kendi zod'una bağlanır (`"zod": "$zod"`, aynı ana sürüm). `@vercel/blob` `@vercel/oidc` 4.0.6 ya da
  üstünü kullanmaya başlayınca (`npm ls zod` iç içe zod göstermez) bu satır silinebilir.
- **Bağımlılık açıkları (26 Kasım 2026): `npm audit` geliştirme araçları dahil 0 açık.** Önceden bilerek bırakılan
  ikisi ve Dependabot'un öbür ikisi kapandı:
  - `overrides` › `exceljs` › `uuid` `^11.1.1`: exceljs 4.4.0 (son kararlı sürüm, 2023; 4.4.1 yalnız ön sürüm) uuid'i
    `^8.3.0`'a bağlıyor; 11.1.1'den önceki uuid'de orta önemli bir açık var (GHSA-w5hq-g745-h8pq: `buf` verilen
    v3/v5/v6'da sınır denetimi yok). exceljs yalnız `v4()`'ü `buf`'sız çağırır (genişletilmiş koşullu biçimin kimliği),
    açık bu yola dokunmaz; yine de düzeltmenin geldiği 11.1.1'e zorlanır (CommonJS'i olan son ana sürüm; 12 ve sonrası
    yalnız ESM, exceljs `require` eder). `npm audit fix --force`'un önerdiği exceljs 3.4.0'a inmek dışa aktarımı
    geriletirdi. exceljs uuid'i 11.1.1 ya da üstüne bağlayan bir sürüm çıkarınca satır silinir. Deneme: dışa aktarım
    testleri (`tests/export-*.test.ts`, `tests/muhasebe-paketi.test.ts`, `tests/eski-veri-adlari.test.ts`).
  - `overrides` › `@esbuild-kit/core-utils` › `esbuild` `^0.25.0`: drizzle-kit 0.31 kullanmadığı
    `@esbuild-kit/esm-loader`'a hâlâ bağımlı; onun zinciri esbuild 0.18.20'yi getiriyordu (GHSA-67mh-4wv8-2f99, orta;
    esbuild'in geliştirme sunucusunda, yalnız geliştirme aracı). Zincir drizzle-kit'in kendi esbuild'ine (0.25.x) bağlanır;
    drizzle-kit bu paketi hiç yüklemez (`drizzle-kit check` aynı sonucu verir). Bağımlılık drizzle-kit'ten kalkınca satır
    silinir.
  - `fast-xml-parser` `^5.12.1` (GHSA-474x-hrwr-fgx4, düşük: kapanmamış durdurma düğümünde ikinci dereceden işlemci
    tüketimi; 5.12.0'da kapandı; Paraşüt e-faturası ve eski kasa kaydı okuması, `tests/ubl.test.ts`, `tests/modpos-*.test.ts`)
    yükseltildi. Geliştirme araçlarında `typescript-eslint` 8.71.2 → 8.74.0 (içindeki `minimatch` 10.2.6 → 11.0.9;
    GHSA-g3hv-75wg-m249, orta) yalnız kilit dosyasında yükseltildi (`eslint-config-next`'in aralığı içinde).
- **Bağımlılık açıkları (21 Aralık 2026): `npm audit` geliştirme araçları dahil yine 0 açık.** 18 Aralık'ta kilit
  dosyasıyla kapanmayıp bilerek bırakılan exceljs zincirinin iki açığı (üst paketlerin aralığı yamalı sürüme izin
  vermiyor) override ile kapandı; üst paketlerin kullandığı API'nin yeni sürümlerde aynı kaldığı denendi:
  - `overrides` › `exceljs` › `unzipper` `0.12.5`: exceljs 4.4.0 `^0.10.11` ister (kendi 4.4.1 ön sürümü `^0.11.2`).
    0.12.4 ve öncesinde zip diske açılırken hedef dizinle aynı önekli kardeş yol (`hedef` için `../hedef-kotu/…`)
    denetimden geçip dışarı yazılabiliyordu (GHSA-2756-j7rr-9464, yüksek: Zip Slip). exceljs unzipper'dan yalnız akışlı
    okuyucuda (`stream.xlsx.WorkbookReader`) `Parse`'ı kullanır ve hiçbir şeyi diske açmaz; panel o okuyucuyu da
    çağırmaz (içe aktarma `xlsx.load` ile, JSZip), yani açık panele ulaşmıyordu. Yine de düzeltmenin geldiği sürüme
    zorlanır: `Parse` aynı, unzipper'ın `fstream`/`rimraf` zinciri yerine `fs-extra` gelir. 0.12'nin S3'ten okuyan
    işlevi (`Open.s3_v3`) kurulu olmayan `@aws-sdk/client-s3`'ü işlevin içinde `require` eder: paketlenince Turbopack onu
    çözemiyor, `next build` "Module not found" ile düşüyordu. Bu yüzden unzipper paketlenmez (`next.config.ts` ›
    `serverExternalPackages`): Node'un require'ıyla yüklenir, iz sürme onu ve alt paketlerini işleve ekler (drizzle-orm
    gibi; `.next/server/app/api/export/route.js.nft.json` içinde `node_modules/unzipper/` geçer). O `require` yalnız işlev
    çağrılınca çalışır; exceljs de panel de çağırmaz. Derlenmiş panelde (`next start`) dışa aktarım indirildi, Ürünleri
    içe aktar sayfası açıldı.
  - `overrides` › `archiver-utils` › `glob` `14.0.6`: archiver-utils 2.1.0 (archiver 5) ve 3.0.4 (zip-stream 4) glob
    `^7` ister. 14.0.5 ve öncesinde kök ya da `cwd` yolunda süslü parantez varken mutlak `ignore` deseni sessizce
    atlanıyordu (GHSA-c6wh-w8c3-cv3g, orta). archiver-utils glob'dan yalnız `glob.sync`'i (`file.expand`) kullanır; glob
    9'dan beri geri çağırmalı `glob()` yok ama `sync` duruyor ve CommonJS'le yüklenir. exceljs `file.expand`'i hiç
    çağırmaz: archiver'ı yalnız akışlı yazıcıda (`stream.xlsx.WorkbookWriter`) kullanır, panel o yazıcıyı da çağırmaz
    (`xlsx.writeBuffer`, JSZip); modüller exceljs yüklenince yalnız yüklenir. Geri çağırmalı API'yi kullanan `rimraf` 2
    yalnız unzipper 0.10'un `fstream`'i içindi; unzipper 0.12'yle ağaçtan çıktı. Kural `exceljs`'in değil
    `archiver-utils`'in altında: npm 10.9 `exceljs` altındaki kuralı kökte duran archiver-utils 2.1.0'ın glob'una
    uygulamıyor (7.2.3'te kalıyordu).
  - İki sürüm de bilerek tam sabit (en küçük yamalı sürüm). Kilit dosyasında bu iki paket ve alt bağımlılıkları dışında
    sürüm değişmedi (unzipper'ın kendi `bluebird`'ü 3.4.7 → 3.7.2). Eski zincirle (unzipper 0.10'un
    `typedarray.prototype.slice`'ı, glob 7'nin `minimatch` 3'ü) çalışma zamanına sayılan 95 paket artık yalnız geliştirme
    aracı olarak işaretli, sürümleri aynı; geliştirme araçlarının `@isaacs/nonrecursive-glob-match`'i 1.1.0'da kaldı
    (glob'un kendi kopyası 1.1.9). Deneme: `tests/bagimlilik-guvenlik.test.ts` (kilit ve kurulu sürümler, akışlı okuyucu,
    iki archiver-utils'in `file.expand`'i ve iki açığın kendisi: kardeş önekli yol hedef dizinin dışına yazılmaz, kökü
    süslü parantezli dizinde mutlak `ignore` deseni uygulanır; ikisi de tabandaki sürümlerde düşer), içe aktarma
    (`tests/perakende-ice-aktarma*.test.ts`) ve dışa aktarım testleri, `npx next build`. exceljs bu paketleri yamalı
    sürüme bağlayınca ya da bırakınca override satırları, unzipper'ın `serverExternalPackages` girdisi ve test birlikte
    silinir.

- **Bağımlılık açıkları (1 Ocak 2027): `npm audit` yine 0 açık.** 21 Aralık'tan sonra yayımlanan 14 uyarı kapandı. `glob`
  override'ı `15.0.14` oldu (en küçük yamalı sürüm; Node 18'i bıraktı, `sync` aynı). Yalnız kilit dosyasında yükselenler:
  `ws` 8.23.4 (dördü yüksek: bozuk çerçeveyle belleği ya da işlemciyi tüketme; panelde yalnız ElevenLabs kütüphanesinin
  dışarıya açtığı ses bağlantısı kullanır, dışarıdan bağlantı kabul eden bir `ws` sunucusu yok), `minimatch`,
  `@isaacs/nonrecursive-glob-match` ve geliştirme aracı `js-yaml`. Denetim aynı dosyada: `tests/bagimlilik-guvenlik.test.ts`.

  Yeni bir açık bilerek bırakılırsa gerekçesiyle buraya yazılır.
- Veri yedeği: Neon'un otomatik nokta-zaman geri yüklemesi (point-in-time restore) küçük planlarda yalnız birkaç saat
  ya da gün geriye gider. Uzun süreli yedek: **Ayarlar › Yedek › Yedeği indir** (parolayla) paneldeki bütün veriyi tek
  `.json.gz` dosyasında indirir; ayda bir alınır, 30 günü geçince zil hatırlatır. Sabah işi her gün aynı yedeği
  özel Blob deposuna da yazar, son 14 yedeği ve son 8 haftanın birer yedeğini saklar (Ayarlar › Yedek'te parolayla iner; [YEDEK.md](YEDEK.md) § 13);
  veritabanının boyutu her sabah ölçülür, `DB_QUOTA_MB`'nin %70 ve %90'ında uyarılır (§ 14). Geri yükleme yalnız bilgisayardan:
  `npm run db:restore -- <dosya>` (dolu veritabanına `--sil`, önce onun yedeğini alır). Biçim, adımlar, prova ve geri
  yüklemeden sonra olanlar: [YEDEK.md](YEDEK.md). Kasa ve fiş fotoğraflarının dosyaları yedekte yoktur (yalnız
  kayıtları); dosyalar özel Vercel Blob deposunda kalır ([FOTOGRAF.md](FOTOGRAF.md)). Aynı karttaki **Dışa aktar (.xlsx)** okunabilir bir çalışma kitabıdır ([YEDEK.md](YEDEK.md) § 12): panel
  sekmeleri ve bütün ayların satış, ay bilgisi, gelir-gider, sayım ve alım miktarı kayıtları. Aylık harcamaların tek
  tek kayıtları (yalnız Gelir-Gider'de ay toplamı), hatırlatıcılar, kullanıcılar ve Paraşüt bağlantıları o dosyada
  yoktur; dışa aktarım panele geri yüklenmez.
- Veriyi ilk kurulumdaki başlangıç verisine (`tests/fixtures/baslangic/veri.json`, § 1) döndürmek için yerel makineden production veritabanı adresiyle şunu çalıştırın:

```bash
DATABASE_URL="<neon bağlantı adresi>" npm run db:reset -- --onay=<sunucu adı>
```

  Komut satırında verilen adres `.env.local`'dakinden önce gelir (`db:migrate`, `db:seed`, `db:backup` ve
  `db:restore`'da da; denetim AL-02); komut hedefi `Hedef: <sunucu>/<veritabanı>` diye yazar. Bu bilgisayarda olmayan
  veritabanında komut sunucu adıyla onay ister (`--onay=` yoksa terminalde sorar; adı yanlışsa hiçbir şey silinmez):
  `.env.local` canlının adresini gösteriyorsa yerel sanılan bir sıfırlama canlıyı silmesin. Silmeden önce bütün verinin
  yedeği ev klasörüne yazılır (`laffogato-yedek-once-<sunucu>-….json.gz`, yüklenen belgeler dahil); yanlışlıkla
  sıfırlandıysa `npm run db:restore -- <o dosya> --sil --onay=<sunucu>` ile geri gelir ([YEDEK.md](YEDEK.md)).

  Dikkat: ürünler, hammaddeler, satışlar, faturalar (belge ve kalemleriyle), sabit giderler, personel, gelir-gider
  düzeltmeleri, sayımlar, ay bilgileri, ayarlar, POS eşleştirmeleri, aylık harcama kayıtları, işlem geçmişi, Paraşüt
  eşitleme geçmişi, imleci ve ürün bağlantıları, ürünlerin laffogato.net menü bağlantıları ve eşitleme durumu,
  Ödemeler › Son ödenenler listesi ile bildirim günlüğü silinip başlangıç verisi yeniden yüklenir. Faturaların ödendi / talep edildi işaretleri de gider; ödeme takibinin başlangıcı
  sıfırlanır. Ürünler zayi oranlarını kategorilerinden alır (kahve %5, tatlı %20, çay %40…; `scripts/fire-defaults.ts`).
  **Silinmeyenler:** kullanıcılar, aylık harcama kategorileri (kayıtları silinir), hatırlatıcılar,
  bildirim alıcıları ve e-posta ayarları, Paraşüt kategori kuralları, tedarikçi cari kartları, günlük işlerin çalışma kayıtları,
  fotoğraflar, kasadan çıkanlar ve okuma kayıtları, zayi ve ikram kayıtları (başlangıç verisinde aynı kimlik ve adla geri gelen ürüne
  ya da hammaddeye bağlı kalır, gerisi yalnız adıyla). Sonraki eşitleme
  Paraşüt faturalarını baştan alır: son 30 günün faturaları "ödenmedi", daha eskileri Paraşüt'teki durumuyla gelir.

## 8. Plan ve günlükler (Vercel Pro)

Ekip Vercel'in ücretli **Pro** planında (5 Aralık 2026'da Vercel'in faturalama kaydından okundu; 26 Ekim 2026 denetiminde
(E-67) plan Hobby'ydi; Hobby kişisel ve ticari olmayan kullanım içindir, bu sorun Pro ile kalktı; sahibe soru 10 böylece
yanıtlandı, `docs/planlar/KALAN-ISLER.md`). Panel Hobby döneminin sınırlarına göre kuruldu; Pro'daki değerler
17 Aralık 2026'da Vercel'in belgelerinden (Limits, Runtime Logs, Cron Jobs, Drains, Instant Rollback) okundu ve aşağıya
yazıldı. Panelin davranışı plana bağlı değil: sınır gevşese de aynı çalışır.

- **Çalışma günlüğü bir gün.** Vercel › Logs (sunucunun `console.error` / `console.warn` satırları dahil) Pro'da son bir
  günü tutar (Hobby'de bir saatti; Observability Plus ile 30 gün, açık değil). "Dün akşam kasa raporu kaydedilmedi" gibi
  bir sorunun satırı ertesi gün akşama kalmayabilir: sorun bildirilince günlüğe hemen bakın. Uzun ömürlü olanlar:
  - Vercel › Observability'deki hata kümeleri (son 7 gün; aynı hatanın sayısı, ilk ve son görülüşü, yolu);
  - panelin kendi kayıtları: **Ayarlar › Hata kaydı** (sunucu, işlem, tarayıcı hataları ve CSP raporları, 30 gün;
    [HATA-KAYDI.md](HATA-KAYDI.md)), Ayarlar › Günlük işler (her cron çalışması ve adımları), işlem geçmişi, Paraşüt
    eşitleme geçmişi, AsilPOS ve site bağlantılarının durumu.
- **Log drain kurulu değil.** Günlükleri dışarıya (bir günlük servisine) akıtmak Hobby'de yoktu; Pro'da açılabilir (ücretli),
  kurulmadı.
- **Hata kancası var (27 Kasım 2026).** `src/instrumentation.ts` (Next'in `onRequestError` kancası), `attempt()`'in
  beklenmeyen hataları, tarayıcı hataları (`/api/hata`) ve CSP raporları panelin veritabanına (`error_log`) yazılır:
  kişisel veri taşımayan satır (hatanın adı, temizlenmiş iletisi, yığının ilk satırları, Next'in hata kodu, yol; istek
  gövdesi, çerez, başlık ve sorgu dizgesi yok), aynı hata tek satırda sayısıyla, 30 gün. Sunucudaki hata yöneticilere
  günde en çok bir e-posta gönderir. Log drain kurulmadıkça günlüklerin tek kalıcı kaydı budur ([HATA-KAYDI.md](HATA-KAYDI.md)).
- **Cron dakikasında.** Pro'da cron dakikada bir kez çalışabilir ve planlanan dakikada başlar (Hobby'de günde bir kez ve
  planlanan saatin herhangi bir dakikasında). Panelin işleri günde bir kez kaldı: `/api/cron/parasut` 07:30,
  `/api/cron/gunluk` 08:00 (Türkiye; § 4). Pencereler Hobby'ye göre yazıldı ve zararsız olduğu için kaldı:
  "çalışmadı" uyarısı pencerenin sonundan 30 dakika sonra (`src/lib/job-health.ts` › `GRACE_MIN`), sabah işi
  kendi zaman bütçesiyle (`src/server/jobs/capped.ts`).
- **Günde en çok 6000 dağıtım** (saatte 450; Hobby'de günde 100'dü, § 3) ve **geri alma daha önce canlıda olmuş herhangi bir
  dağıtıma** (Instant Rollback Pro'da canlı alana bağlanmış her dağıtıma döner, silinmemişse; Hobby'de yalnız hemen
  öncekine dönerdi, § 7).

### Sayfanın süresi

Vercel, `export const maxDuration` yazan sayfayı süre yazmayan sayfalardan ayrı bir işlevde yayınlar. O işlev öbür sayfaların sıcak örneğini
paylaşmaz: sayfa seyrek açılıyorsa ilk istek soğuk başlangıca denk gelir (canlıda 2–3 saniye; paylaşan sayfalar bir saniyenin altında).

- **Panel sayfası kendi süresini yazmaz.** Süre yazılmayınca projenin varsayılanı geçerlidir (300 saniye; 31 Aralık 2026'da canlı ayardan okundu),
  sunucu eylemleri de onu kullanır. Uzun süren eylem kendi sınırını taşır: siteye toplu yazımda 40 saniyeden sonra yeni kaleme başlanmaz, karaoke
  geçmişi ve vardiya planını okuma 45 saniyede biter, siteye giden her istek en çok 8 saniye bekler.
- **Beş sayfa süresini korur** (60 saniye). Paraşüt, Hammaddeler, Eldeki sayımı ve tedarikçinin hesabında başlayan iş kesilmeye göre hesap yapar
  ("70–120 saniyeden eski iş yarıda kalmıştır"); süre uzarsa iki iş üst üste binebilir. Ayarlar'da site eşitlemeleri ve yedek çalışır, süresi
  değiştirilmedi.
- Listeyi `tests/sayfa-suresi.test.ts` korur: başka bir sayfaya süre yazılırsa ya da listedekinin süresi değişirse test düşer. API uçları bu kurala
  girmez, her birinin süresi kendi işine göredir.

## 9. Taşıma paketi ve anahtarlar (L8, 4 Aralık 2026)

Panelin Vercel'den kendi sunucusuna (ya da başka bir barındırmaya) taşınması için gerekenler tek yerde: ortam
değişkenlerinin **adları** ve nerede kullanıldıkları, zamanlanmış işler ve Vercel'e özgü özelliklerin taşınabilir
karşılığı. **Bu belgeye hiçbir değer yazılmaz**; değerler yalnız sahipte ve barındırmanın gizli ayarlarındadır.
"Vercel'de" sütunu 4 Aralık 2026'daki `vercel env ls` (proje `lafmaliyet`, takım kapsamı) çıktısından yalnız ad ve
ortamdır; değer okunmadı.

### 9.1 Ortam değişkenleri: tam ad listesi

Kural (KALANLAR § 2): yeni değişken Vercel'e **"sensitive" türünde eklenmez** (sensitive değer sonradan okunamaz,
taşınamaz). Eskiden sensitive eklenmiş olanlar taşımadan önce sahip tarafından okunabilir türde yeniden girilir ya da
taşınırken yenisi üretilir (anahtar döndürme: `_ONCEKI` desteği olanlarda kesintisiz).

**Zorunlu çekirdek**

| Ad | Ne için (kodda nerede) | Vercel'de | Taşınırken |
| --- | --- | --- | --- |
| `PANEL_DATABASE_URL` ya da `PANEL_DATABASE_URL_SIFRELI` | Kendi sunucumuzdaki veritabanı (`src/server/db/adres.ts`; § 4 › Veritabanının adresi) | Taşınınca `PANEL_DATABASE_URL_SIFRELI` | Panel aynı sunucudaysa iç ağdaki adres `PANEL_DATABASE_URL`'e açık yazılır; `DB_POOL_MAX` (varsayılan 5) isteğe bağlı |
| `DATABASE_URL` (yoksa `POSTGRES_URL`) | Bugünkü Postgres bağlantısı (aynı dosya) | Var (Neon entegrasyonu; Preview, Production) | Yeni adres varken okunmaz, gerekmez |
| `DATABASE_URL_UNPOOLED` | Göç ve geri yüklemede havuzsuz adres (aynı dosya) | Var (Neon) | Yeni adres varken okunmaz, gerekmez |
| `AUTH_SECRET` | Oturum imzası ve veritabanındaki şifreli değerler (`src/server/secret-box.ts`) | Var (Production) | **Aynı değer taşınmalı**: değişirse şifreli değerler (Paraşüt, VAPID, iki adımlı doğrulama) açılamaz |
| `CRON_SECRET` | Zamanlanmış işlerin anahtarı (`src/server/jobs/cron-auth.ts`; GitHub'da da gizli değer) | Var (Production) | Aynı ya da yeni (GitHub gizlisi de güncellenir) |
| `APP_URL` | E-posta, davet ve bağlantılardaki adres | Var (Production) | Yeni alan adı |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Yalnız boş veritabanında ilk yönetici (`scripts/seed.ts`, `restore.ts`) | Var | Veri yedekten geliyorsa gerekmez |

**AsilPOS (kasa), Uzaktan ve site** (yeni ad `ASILPOS_*`; eski `LAFPOS_*` adları da okunur, yeni önce: `src/lib/asilpos/env.ts`)

| Ad | Ne için | Vercel'de | Not |
| --- | --- | --- | --- |
| `ASILPOS_SYNC_SECRET` (eski `LAFPOS_SYNC_SECRET`) | Kasanın panel uçları (`src/app/api/panel/pos/*`) | Eski adla var | Yeni adla eklenip eskisi L12'de silinir |
| `ASILPOS_CLOUD_URL`, `ASILPOS_CLOUD_SECRET` (eski `LAFPOS_CLOUD_URL`, `LAFPOS_CLOUD_SECRET`) | Uzaktan'ın adresi ve kasa kurulumu (`src/lib/asilpos/kurulum.ts`, `src/lib/yonetim-host.ts`) | Eski adla var | Aynı |
| `ASILPOS_CLOUD_SECRET_<ŞUBE>` | Mağaza ve yurt dışı şubesinin kendi Uzaktan anahtarı (`src/lib/asilpos/uzaktan-anahtari.ts`) | Şube başına | **Uzaktan projesindeki değerle aynı** olmalı |
| `ASILPOS_SITE_URL`, `ASILPOS_SITE_SECRET` (eski `LAFPOS_SITE_URL`, `LAFPOS_SITE_SECRET`) | Kasanın sitesi | Eski adla var | Aynı |
| `ASILPOS_KURUCU_URL` | Kurucunun indirme adresi | Yok (varsayılan) | İsteğe bağlı |
| `ASILPOS_UZAKTAN_PANEL_SECRET` (+ `_ONCEKI`) | Uzaktan ↔ panel menü işareti ve fiyat ucu (`src/lib/menu/isaret-tasiyici.ts`, `src/app/api/asilpos/uzaktan/menu`) | Var (Production) | **Uzaktan projesindeki değerle aynı** olmalı |
| `ASILPOS_GUNCELLEME_URL` | Kasanın güncelleme kanalı (`src/server/asilpos/kasa-surum.ts`) | Yok (varsayılan kanal) | İsteğe bağlı |
| `KARAOKE_SYNC_SECRET`, `LAFFOGATO_URL` | Site (karaoke ve menü) bağlantısı | Anahtar var, adres yok (varsayılan) | Sitedeki değerle aynı; sitesiz işletmede yok |
| `YONETIM_URL`, `LADMIN_ANA_ADMIN` | Yönetim konsolunun alan adı (`src/lib/yonetim-host.ts`), ana yönetici (`src/lib/asilpos/kurulum.ts`) | `YONETIM_URL` var | Yeni alan adı |

**Dış servisler**

| Ad | Ne için | Vercel'de | Not |
| --- | --- | --- | --- |
| `PARASUT_CLIENT_ID`, `PARASUT_CLIENT_SECRET`, `PARASUT_COMPANY_ID` | Paraşüt (panelden de girilebilir; `src/lib/parasut/settings.ts`) | Var (Production) | — |
| `PARASUT_AUTHORIZE_URL`, `PARASUT_TOKEN_URL`, `PARASUT_ISSUER`, `PARASUT_BASE_URL`, `PARASUT_SCOPE` | Paraşüt'ün adresleri (`src/server/parasut/config.ts`) | İlk ikisi var, ötekiler varsayılan | Açık adres, gizli değil |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-posta (`src/server/notify/resend.ts`) | **Küçük harfle `resend_api_key`** var (kod ikisini de okur); `EMAIL_FROM` yok | Taşırken büyük harfli adla girilmesi önerilir |
| `KESINTI_EPOSTA` | Veritabanı kapanınca haberin adresi (`src/server/notify/kesinti-haberi.ts`) | Yalnız Production'da var | Taşırken yeni ortama da girilir |
| `CASH_REPORT_RECIPIENTS` | Kasa raporu alıcıları (panelde kayıt yoksa) | Var | — |
| `ANTHROPIC_API_KEY` | Fotoğraftan okuma, asistan, içgörü özeti | Var (Production) | — |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_PANEL_AGENT_ID`, `ELEVENLABS_WEBHOOK_SECRET` | Sesli asistan (`src/server/asistan-ses/*`) | Var (Production, Development) | — |
| `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET` (+ `_ONCEKI`) | Sesli asistanın araç ve oturum imzası | Var (Production) | ElevenLabs'taki araç ayarıyla aynı |
| `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID` | Fotoğraf ve otomatik yedek deposu (`src/server/storage/photos.ts`, `src/server/backup/store.ts`) | Anahtar var | Taşınırken § 9.3 |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Telefon bildirimi | Yok (veritabanında şifreli üretilmiş) | `AUTH_SECRET` aynı kaldıkça gerekmez |

**Davranış anahtarları (hepsi isteğe bağlı, yoksa varsayılan):** `DB_QUOTA_MB`, `MCP_DISABLED`, `MCP_ALLOW_LOCALHOST`,
`CSP_ENFORCE`, `ERROR_LOG_DISABLED`, `ASISTAN_KAPALI`, `MIGRATE_ON_PREVIEW`, `ALLOW_BRANCH_PRODUCTION`, `SEED_ON_EMPTY`,
`PHOTO_DIR`, `BACKUP_DIR` (§ 4'teki tablo), `ASISTAN_SES_KOKU` (sesli asistanın araçlarının gideceği panel adresi; yoksa
`APP_URL`, o da yoksa `VERCEL_PROJECT_PRODUCTION_URL`). Yalnız geliştirme ve betik: `AI_REPLAY`, `ELEVENLABS_ARAC_GIZLI_KIMLIGI`, `TEST_DATABASE_URL`, `PERSONEL_COOKIE`,
`BASE_URL`, `CI_YEREL_SERVER_URL`. Barındırmanın kendi verdiği: `VERCEL`, `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_GIT_COMMIT_REF`, `VERCEL_PROJECT_PRODUCTION_URL`, `NODE_ENV` (§ 9.3).

Kullanılmayan, Vercel'de durabilir: eski `MODPOS_*` (§ 4) ve Neon entegrasyonunun öteki `DATABASE_*` adları
(`DATABASE_PGHOST` vb.; kod onlardan yalnız `DATABASE_URL` ve `DATABASE_URL_UNPOOLED`'ı okur). Kasa ayarı olan `TRENDYOL_*` ve
`YEMEKSEPETI_REMOTE_ID` ortam değişkeni değildir (veritabanında şube başına, `pos_platform_keys`).

### 9.2 Zamanlanmış işler

| İş | Bugün | Saat (Türkiye) | Taşınırken |
| --- | --- | --- | --- |
| Paraşüt eşitlemesi `GET /api/cron/parasut` | Vercel Cron (`vercel.json`, `30 4 * * *` UTC) | 07:30 (Pro'da dakikasında) | Herhangi bir zamanlayıcı (crontab, systemd timer): `Authorization: Bearer <CRON_SECRET>` başlığıyla çağırır |
| Sabah işi ve e-postası `GET /api/cron/gunluk` | Vercel Cron (`0 5 * * *` UTC) | 08:00–09:00 | Aynı; iş en çok 60 sn sürer (`maxDuration`) |
| Kontrol listesi hatırlatması `GET /api/cron/kontrol` | GitHub Actions (`.github/workflows/kontrol-hatirlatma.yml`, `7,37 7,11,15,19 * * *` UTC; GitHub gizlisi `CRON_SECRET`, değişken `PANEL_URL`) | 10:07, 14:07, 18:07, 22:07 (+ :37 ikinci deneme) | Barındırmadan bağımsız; yalnız `PANEL_URL` yeni adrese çevrilir |

Her çalışma panelde Ayarlar › Günlük işler'de görünür; çalışmayan iş zilde ve e-postada uyarılır (`src/lib/job-health.ts`).
Dış izleme isteğe bağlı: `/api/health?isler=1`.

### 9.3 Vercel'e özgü özellikler ve taşınabilir karşılığı

| Özellik | Bugün | Taşınabilir karşılık |
| --- | --- | --- |
| Derleme ve yayın | Git'e gönderince Vercel derler; `npm run build` içinde göç (`scripts/predeploy.ts`) | `npm ci && npm run build && npm start` (Next.js `next start`); göç aynı betikle. Bölge Frankfurt (`vercel.json` `regions`) |
| Zamanlanmış işler | Vercel Cron | § 9.2 |
| Fotoğraf ve yedek deposu | `@vercel/blob` (özel depo) | Sürücü katmanı var (`src/server/storage/drivers.ts`): yerelde dosya sistemi (`PHOTO_DIR`, `BACKUP_DIR`). Başka nesne deposu (S3 uyumlu) için yeni sürücü yazılır; dosyalar Blob'dan indirilip taşınır |
| İstek sonrası iş | Next.js `after()` ve hata kaydının `waitUntil`'i (`src/server/errors/store.ts`) | `next start`'ta `after()` çalışır; `waitUntil` yoksa kayıt isteğin içinde yazılır (kod ikisini de kaldırır) |
| Sürüm ve commit | `VERCEL_GIT_COMMIT_SHA` (Ayarlar'ın altındaki sürüm, yedek) | `SOURCE_COMMIT` (`src/lib/version.ts` ikisini de okur) |
| Ortam ayrımı | `VERCEL_ENV` (production / preview: uyarılar, MCP, göç koruması) | Canlıda `VERCEL_ENV=production` ya da eşdeğeri tanımlanır; yoksa önizleme korumaları devreye girmez, bilerek ayarlanmalı |
| İstemci adresi | `x-forwarded-for`'un ilk değeri (`src/server/auth/rate-limit.ts`) | Ters vekil (nginx/Caddy) bu başlığı yazmalı ve dışarıdan geleni ezmeli |
| Günlükler | Vercel Logs (1 saat), Observability | Sunucunun kendi günlüğü; panelin `error_log` kaydı zaten taşınabilir (§ 8) |
| Önizleme dağıtımları | Dal başına önizleme (`claude/**` kapalı) | İsteğe bağlı; önizleme canlının veritabanını kullanmamalı (§ 3) |
| Veritabanı | Neon (Vercel entegrasyonu); kendi sunucumuzdaki Postgres 18'e taşınıyor | [planlar/coolify-tasima.md](planlar/coolify-tasima.md): eksiksizliği kanıtlanan tam kopya. Yedekten yükleme ([YEDEK.md](YEDEK.md)) parolaları, Paraşüt oturumunu ve bildirim anahtarlarını taşımaz |

Panelin kendisi taşınırken kodda eksik olanlar (depodaki dosyaları indiren betik, `Dockerfile`, `VERCEL_ENV`'e bağlı yerler) ve
sırası dosya adlarıyla: [planlar/coolify-tasima.md](planlar/coolify-tasima.md) § 7.

### 9.4 Taşıma paketi (sahibin adımları; ajan anahtar girmez)

1. Yedek: Ayarlar › Yedek'ten tam yedek indirilir (veritabanı + fotoğraf listesi) ve Blob'daki fotoğraflar indirilir.
2. Anahtarlar: § 9.1'deki zorunlu ve kullanılan adların değerleri parola yöneticisinde tek kayıtta toplanır (şifreli
   taşıma paketi; dosyaya düz metin yazılmaz). Sensitive girilmiş olanların değeri Vercel'den okunamaz: ya önceden
   okunabilir türde yeniden girilir ya da taşırken yenisi üretilir (`AUTH_SECRET` hariç: o aynı kalmalı; bilinmiyorsa
   şifreli ayarlar panelden yeniden girilir).
3. Yeni sunucuda değişkenler girilir (veritabanı zaten taşındıysa yalnız adresi; yoksa `npm run db:restore` ile veri yüklenir), § 9.2'deki zamanlayıcılar kurulur, alan
   adları (`ladmin`, `yonetim`) yeni sunucuya çevrilir; Uzaktan'ın ve sitenin panel adresi (`ASILPOS_PANEL_URL` vb.)
   güncellenir.
4. Denetim: `/api/health` 200, kasa bağlantısı (`/api/panel/pos/baglanti` imzasız 401), Ayarlar › Günlük işler'de ilk
   çalışma.
