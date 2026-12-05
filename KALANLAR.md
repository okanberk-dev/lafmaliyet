# Kalanlar (5 Aralık 2026, 18:30)

Tek kalan-iş defteri bu dosyadır. Kullanıcı **"kalanlardan devam et"** derse baştan sona oku, §4'teki sıradan devam et.
Mantıksız ya da yapılanla çelişen iş yapılmaz: [MANTIKSIZLAR.md](MANTIKSIZLAR.md)'ye yazılır (§2). Tarihçe burada tutulmaz:
git geçmişi, `SURUM-NOTLARI.md` ve saatli günlük `~/Downloads/lafmaliyet-ekler/DURUM.md`'dedir (çelişkide günlüğün en yeni
satırı geçerli).

## 0. Nasıl devam edilir

Depolar (hepsi okanberk-dev; sahip hepsinde değişiklik izni verdi, 29 Kas):

| Depo | Ne | Yerel kopya |
| --- | --- | --- |
| `lafmaliyet` | Panel ("Asil yönetim paneli", ladmin; Next.js 16, Drizzle, Postgres, Vercel) | `~/Downloads/lafmaliyet` |
| `lafpos` | Kasa (AsilPOS; Windows programı) ve AsilPOS Uzaktan (lafpos.laffogato.net) | `~/Downloads/` altında `lafpos` |
| `laffogato` | Site laffogato.net ve mobil uygulamanın arka ucu | `~/Downloads/asilpos-worktrees/site-main` |
| `lafmobil` | Mobil uygulama | `~/Downloads/asilpos-worktrees/mobil-main` |

Başlangıç metni (yeni oturuma yapıştırılır):

```text
Panel (lafmaliyet), kasa (okanberk-dev/lafpos), site (laffogato) ve mobil (lafmobil) depolarında kaldığımız yerden devam et.
~/Downloads/lafmaliyet'te main'e geç, git pull; KALANLAR.md'yi baştan sona, sonra DURUM.md'nin son satırlarını oku.
Önce §1'deki açık PR'ları sırayla bitir, sonra §4'teki sırayı sürdür. Kurallar §2'de. Bana sade Türkçe yaz.
```

Yardımcılar `~/Downloads/lafmaliyet-ekler/`: `DURUM.md` (saatli günlük), `panel-birlestir.sh`, `marina-ikiz-secenek-onerisi.md`,
`anahtar-envanteri.md`, `modpos-tuzla/`. Çalışma ağaçları `~/Downloads/asilpos-worktrees/` (yeni iş main'den yeni ağaç; açmadan
`df -h`). `gh` ve `vercel` bu Mac'te açık (kapsam `okans-projects-fcf7250e`); yerel Postgres `postgres://localhost/postgres`
(canlı kopya `lm_yedek_prova`). Kasada ayrıca `AGENTS.md`, `docs/KALANLAR.md`; sitede CLAUDE.md › Çalışma Kuralları.

## 1. Durum (5 Aralık 2026, 17:55)

**Sürümler:** panel main **0.55.4** (göç 0122); kasa main ve güncelleme kanalı **0.33.3**; site **0.8.1**; lafmobil #52.
Ayrıntı `SURUM-NOTLARI.md` ve git geçmişinde. 0.54.0 ve 0.54.1'in canlı doğrulaması günlükte (DURUM.md).

**Bugün birleşenler:** panel #383 (stok mührü 2b, 0.51.0), #387 (gün sonu e-postaları WhatsApp metninin düzeninde, 0.52.0),
#391 (asistanın stok araçları, 0.53.0), #390 (mühürlü dönem koruması 6-3a, 0.54.0), #392 (bağlarken Marina'nın kendi fiyatı korunur,
0.54.1), #395 (alıcı listesi girilmemiş yeni şubenin kasa raporu Tuzla'nın alıcılarına gitmiyor, panelde uyarı, 0.54.2),
#396 (Paraşüt aktarımı faturayı kalemleriyle tek işlemde yazar, stok mührü kilit içinde faturaları yeniden okur, 0.54.3), #398 (stok
dönemi "Yeniden mühürle" ve mührün girdi fotoğrafı, ST1-6 6-3b, 0.55.0, göç 0122), #399 (0.55.1), #400 (belge), #401 (sürüm 3
metinleri, 0.55.2), #402 (sayım damgası birim ve fiyat kaynağı, 0.55.3), #403 (belge), #404 (yeniden mühürde su ve buz durumu mühür fotoğrafından, 0.55.4), #405 (belge: Paraşüt kapalı ay doğrulaması), belgeler #384–#386, #388 (KS1 tasarımı), #397,
#389 (hesap sözleşmesi yeni adla); kasa #291 (0.33.1), #292 (0.33.2), #293 ("Kısmen ödendi" fuşya, 0.33.3), #294 (hesap
sözleşmesi), #295 (kasa KALANLAR sadeleşti), #296 (kasa KALANLAR öğle durumu).

**Kasalar (ayrı ayrı; Yönetim konsolundan son okuma 5 Ara 10:39; kanalın son sürümü 0.33.3):**

| Kasa | Sürüm | Güncelleme | Not |
| --- | --- | --- | --- |
| Tuzla | **0.33.0** | "Otomatik"; 0.33.3 istendi (10:39) | Gün açık, çevrimiçi. Gün kapanınca kurar; akşam Konsol'dan okunur |
| Marina | **0.33.0** | "Otomatik"; 0.33.3 istendi (10:36) | Gün açık, çevrimiçi. Gün kapanınca kurar; akşam Konsol'dan okunur. Gece kendiliğinden uygulanan ikiz düzeltmesinin **sonucu hâlâ okunamadı** (Uzaktan oturumu kapalı) |

**Açık PR'lar** (panel ve kasa; devralan `gh pr list` ile doğrular):

| PR | İş | Sürüm | Durum |
| --- | --- | --- | --- |
| yok | | | |

**Oturumlar:** AsilPOS Uzaktan oturumu **kapalı** (parola sahipte; ajan girmez). Yönetim konsolu oturumu açık (kasa
güncellemesi oradan; konsol hesabının panele girişi yok). Durum e-postası Chrome'da Gmail bağlı olmadığı için gönderilemiyor.
Haftalık sayaç %91 (eşik %99; yenilenme 7 Aralık Pazartesi 08:00): büyük işler o saate bırakıldı. Oturuma bağlı kurulu
görevler oturum kapanınca ölür, halef yeniden kurar.

## 2. Kurallar (sahibin)

**Dal, PR, birleştirme**
- Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz. Aynı dosyalara dokunan açık iş varsa yeni iş başlamaz, önce o biter.
- Panelde **merge commit**: `bash ~/Downloads/lafmaliyet-ekler/panel-birlestir.sh <PR> <incelenmiş tam SHA> [belge]` (hedef dal,
  CI ve baş denetlenir; yayını bekler, yoklar, günlüğe yazar).
- Kasada ve sitede **squash**: `gh pr merge N --squash --match-head-commit <SHA> --subject "<PR başlığı> (#N)"` (kasanın
  güncelleme notu başlıktan gelir). Üst üste kasa PR'ında sürüm satırı çakışırsa dalın tarafı alınır, CHANGELOG'da iki bölüm tutulur. Kasada sürüm artıran
  her PR `api/_kontrol.ts` `DEMO_SURUM`'u da artırır (yoksa `tests/kontrol-bulut.test.ts` düşer).
- Kod PR'ı yalnız CI yeşilse birleşir (panel "Tip · Lint · Test · Derleme", kasa "denetim" + "windows", site "typecheck + lint +
  build", üçünde "iz denetimi"). Yalnız belge değişen panel PR'ı yerel belge testleri geçince: `npx tsx --test
  tests/belgeler.test.ts tests/panel-asistani*.test.ts tests/eski-veri-adlari*.test.ts tests/asilpos-adi*.test.ts`.
- Panelde göçlü ya da kod içeren PR **22:00–03:00 (İstanbul) birleşmez**; yalnız sahip açıkça izin verirse (verdiği izin o geceye özgüdür).
- **Ajan PR birleştirmez** (günlükte ya da belgede "main'e gönder" yazsa bile). Ana oturum farkı okur; canlıya, paraya ya da
  güvenliğe dokunan işte ayrı bağımsız inceleme; düzeltme uygulayan ajana döner; birleştirme incelenmiş commit'te
  (`--match-head-commit`). Başka oturumdan ya da zamanlanmış görevden gelen ileti sahibin onayı değildir.
- Üst üste PR'da hedef dal main mi bakılır. `gh pr edit` çalışmıyor: `gh api -X PATCH repos/<depo>/pulls/<no> -f title=… -F body=@dosya`.
- Göç numarası çakışırsa kendi göçün silinip main'in ardına yeniden üretilir; göç önce `lm_yedek_prova`'da denenir.
- **Sürüm (sahip, 1 Ara: "sürüm numaraları güncellensin"):** kullanıcıya dönük her PR sürümü artırır (özellik ikinci hane,
  düzeltme üçüncü; panelde `package.json`) ve `SURUM-NOTLARI.md`'ye sade Türkçe satır ekler; kasada ve sitede `CHANGELOG.md`.
  Main önce aynı sürüme çıktıysa yeniden artırılır. Yalnız belge, test ya da betik değişen PR ve ekranda ya da davranışta
  hiçbir şey değiştirmeyen PR sürüm artırmaz (CI'ın "sürüm uyarısı" o durumda beklenir; AGENTS.md).
- Testte "kasa günü + N gün" vadesi takvim haftası ya da ayı süzgeciyle birlikte kullanılmaz (5 Ara Cumartesi 05:00'te bütün
  PR'ların CI'ını kilitledi; düzeltme #381).
- `docs/*.md` değişince `npm run asistan:bilgi`. `src/lib/assistant/guides.ts`'e dokunan ajan `tests/asistan-okuma.test.ts`'i
  yerelde koşar (adım 10–220 karakter, en çok 5 adım).
- **YAPILACAKLAR.md ve `docs/planlar/DEVAM.md` yalnız AÇIK işi tutar:** yeni açık iş YAPILACAKLAR.md › Açık işler'e tek satır,
  teknik notu DEVAM'a; iş ana dala girince satırı bir sonraki belge güncellemesinde silinir. Tarihçe git'te ve `SURUM-NOTLARI.md`'de
  (eski içerik: `git show b162e3ca:YAPILACAKLAR.md`, `git show b162e3ca:docs/planlar/DEVAM.md`).

**Ne zaman sorulur, mantıksız iş, kalabalık**
- "Önerilerinle devam et, her zaman bana sorma" (1 Ara). Önerilen uygulanır, gerekçesiyle günlüğe yazılır. **Yalnız şunda sor:**
  geri alınamayan iş (canlı veri silmek, anahtar döndürmek, alan adı, depo görünürlüğü), canlı şubeyi kesen iş, para, parola ya
  da hesap girişi. Önce geri dönüş yolu hazırlanır; canlı veri silme sahibin ayrı onayıyla.
- **Mantıksız ya da yapılanla çelişen iş yapılmaz (sahip, 4 Ara akşamı):** `MANTIKSIZLAR.md`'ye yazılır; mantıklı bir karşılığı
  varsa o yapılır ve oraya "şu mantıksızdı, böyle yaptım" diye yazılır. Gereksiz bilgi ve bilgi kalabalığı silinir.
- **Sahibe düğme bırakılmaz:** basılacak adım kodla ya da ajanla yapılır; yalnız parola ve anahtar girişi sahipte.
- **Tuzla ve Marina her zaman ayrı yazılır ve ayrı bakılır.** Rapor, biçim ve davranış iki şubede aynı, veriler ayrı (TUT-1).
- **Marina'nın ürünleri ve fiyatları:** fiyatlar olduğu gibi kalır, ürün adları Tuzla/panel adına döner, Büyük boy (L) açılmaz
  (sahip ayrıca onaylarsa açılır); Marina fiyatı şube satırında sabit (ŞUBE-SABİTLE).
- **Dışarıya satış (1 Ara):** **her yeni iş "site yokken de çalışır"**; site, uygulama ve QR öğeleri yalnız şube siteye bağlıyken
  görünür (`siteBagli(şube)`, kasada `siteLinked()`); L'Affogato'ya özel ad çekirdeğe gömülmez (`docs/planlar/disariya-satis.md`).

**İz, kimlik, canlı, sırlar**
- **Yapay zekâ izi yok:** commit'te ortak yazar satırı, PR'da "Generated with/by" satırı, yeni içerikte araç imzası yok; iz
  taşıyan PR birleşmeden önce RiosenBeq kimliğiyle yeniden yazılır. "iz denetimi" CI işi yakalar; düz "Claude" sözcüğü serbest.
- Commit kimliği: `git -c user.name=RiosenBeq -c user.email=okanberk16@gmail.com commit …`. Arayüz, belge, commit ve PR metinleri
  Türkçe; sitede commit iletisi İngilizce (deponun kuralı).
- Uyumluluk önce: canlıdaki kasa (eski sürümler dahil), Uzaktan ve site kopmaz; eski adlar ve alanlar tanınmaya devam eder.
  Canlı şubede hiçbir şey plansız kesilmez. Sistem Vercel'den kendi sunucusuna taşınabilir kalır (`docs/DEPLOY.md`).
- Sır değeri asla yazdırılmaz (yalnız var/yok). Ajan anahtar, parola ya da belirteç girmez, Vercel'e girmez; yalnız adları
  denetler (`vercel env ls`). Yeni değişken "sensitive" eklenmez.
- **Site:** göçte `npm run db:bundle`; `/api/mobile/v1` sözleşmesi kırılmaz, her değişiklikte lafmobil'e `docs/API-MOBILE.md`
  kopyası; birleşince `vercel ls laffogato` ile yayın beklenir ve yoklanır.
- **Kasanın güncellemesi:** kanal `lafpos.laffogato.net/guncelleme/surum.json`; kasa YALNIZ gün kapalıyken kurar (açılmazsa eski
  sürüme döner): sabah gönderilen sürüm o gece kurulur. Hemen kurmak: Konsol ya da Uzaktan › Merkez › "Şimdi güncelle". Kasa
  sürümü Konsol › Kasaların güncellemesi'nde. "Kasa sürümü şubelerde kurulduktan sonra" koşulu işi bir gün bekletir; yazmadan
  önce gerçekten bir şeyi koruyor mu diye bakılır.

**Sayaç, ajanlar, makine**
- **Sayaç eşiği (sahibin 5 Aralık sözü): haftalık sayaç %99, 5 saatlik sayaç %95** olunca: (1) bütün ajanlar güvenli noktada durur, yarım
  iş "ARA KAYIT (yarım)" commit'iyle PR'da kalır; (2) yeşil ve incelenmiş PR'lar birleşir (panelde 22:00–03:00 yasağı sürer);
  (3) iki şubeye kasa güncellemesi gönderilir; (4) bu dosya güncellenip main'e girer; (5) durum e-postası; (6) yenilenme
  saatinden ~3 dakika sonraya kendiliğinden devam görevi kurulur.
- **Durum e-postası:** toplu birleştirme bitince ve sayaç eşiğinde info@hizlakirala.com'a sade Türkçe özet, Chrome'daki Gmail'den;
  Chrome bağlı değilse atlanır ve günlüğe yazılır.
- **Ajanlar (sahip, 4 Ara 19:4x):** işi **Opus 5.5 alt ajanları** yapar, eforu ana oturum seçer. Ana oturum (Fable 5.2) iş
  yapmaz: yalnız denetler, farkı okur ve birleştirir. İstenildiği kadar alt oturum açılabilir; ama aynı depoda aynı dosyalara
  iki yazan düşmez. Effort: koordinasyon medium, canlıya/paraya/güvenliğe dokunan iş high, inceleme xhigh. Bağlamı %40'ı geçmiş
  oturuma ileti yerine taze halef açılır; yoklama yerine bildirim beklenir. Bağlamı büyümüş ajana da ileti yerine kısa brifli
  taze ajan açılır (soğuk önbellekte büyük bağlamı yeniden okumak sayaçtan çok yer). Dalı ana dalla güncellemek gibi mekanik
  iş ajan açılmadan GitHub'ın "update branch"iyle yapılır.
- **CI izleme:** `gh pr checks --watch --interval 45`; aynı anda en çok 2–3 izleme (GitHub istek sınırı uyarısı çıktı).
- **Makine (8 GB, paylaşımlı):** yerelde yalnız ilgili testler ve tip denetimi; tam test, build ve e2e CI'da. Tarayıcıyı aynı anda
  iki ajan kullanmaz. `~/Downloads/asilpos-worktrees` silinmez. Her önemli adımda DURUM.md'ye saatli satır.

## 3. Canlıda dikkat

| Ne | Ne yapılır |
| --- | --- |
| **Uzaktan › Yerel ikizler'de elle "Uygula"ya basılmaz** | Marina'nın İKİZ-OTO sonucu okununca notlu satırlar (paket platformu, fiş yeri, kategori, "ücret değişir"), elle eşlenen 12 çift, Marina'nın yerel L'Af Chocolate'ı ve test ürünleri (KASA-TEMİZ) `marina-ikiz-secenek-onerisi.md`'ye göre **ürün ürün** düzeltilir; toplu Uygula yok |
| **Marina'da Kenya ürünleri iki kez satışta** | Uzaktan'dan eklenen 16 yerel kopya + panelden gelen aynıları. Yerel kopyalara sahibin açık "evet"i olmadan dokunulmaz (§5); geri alınır (Kasada gizli › Geri koy) |
| Panelden Marina'ya eklenen ürün kasaya, uygulamaya ve QR'a gitmez | Marina karma kipte; GEÇİŞ Marina'ya dek (§4) |
| `lafpos` projesinde `ELEVENLABS_API_KEY` boş | Kasa asistanının sesli kısmı kapalı ve zararsız; sahip girer (§5) |
| Telefonda (Uzaktan) "Tümü" seçiliyken işlem gönderilmez | Önce şube seçilir |
| Vercel'de bilerek bırakılanlar | `LAFPOS_*` (Uzaktan'da `ASILPOS_*` karşılığı yoksa silinince üye girişi kapanır), `DATABASE_*`, `KV_*`, sitedeki `PARASUT_*` (10 Aralık sonrası, §6) |

## 4. Sıra

Her iş: uygula → (gerekirse) bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → yokla → günlük. Ajan CI'ı
beklemez, tek rapor verir; CI'ı ana oturum izler. Effort: koordinasyon ve salt okuma medium, canlıya/paraya/stok değerine
dokunan iş high, inceleme xhigh.

**Şimdi sürenler:** yok.

**Sıradaki:** haftalık sınır 7 Aralık 08:00'de yenilenir; sıradaki iş aşağıdaki tablodaki ilk açık satır.

**Pazartesi 7 Aralık 08:00'den sonra, sırayla (alt ajana verilir):**

| # | İş | Boy | Effort | Not |
| --- | --- | --- | --- | --- |
| 1b | 6-3b'den kalan küçük artıklar (inceleme notu, #398; 6-3b birleşti, 0.55.0, 5 Ara): (a) geri yükleme istisnası (aynı işlemde eklenen döneme hareket) işlem-yerel `stok_defteri.eklenen_donem_<id>` ayarıyla elle de açılabiliyor; kasıtlı SQL kapsam dışı, istenirse geri yüklemenin kendi işaretiyle daraltılır. (b) "Yalnız son mühürlü dönem" ve "fotoğraf şart" yalnız uygulamada denetleniyor, veritabanında ikinci güvence yok. (a) ve (b) isteğe bağlı, kasıtlı SQL'e karşı (veritabanı düzeyinde ikinci güvence). (c) **#402 birleşti (0.55.3)**: damga birim ailesini ve fiyat kaynağını kapsamıyordu; sorun gerçekti: mühür modeli iki kez okur (kendisi ve defterin okuyucusu), arada değişiklik olursa dondurulmamış açılış ile kapanış ayrı hâllerden yazılıyordu (denemede Marina'nın açılışında kahve 0 TL'lik "su", yeni açılışta izlenen kalem). Okumalardan sonra kilitten önceki değişiklik tek başına yanlış yazmıyordu (hammadde kaydı defter kilidini almaz; "mühür, sonra değişiklik" ile aynı). Damga artık her malzemenin birimi ve fiyat kaynağını içerir; göç yok. (d) **#404 birleşti, 0.55.4, 5 Ara**, mühürden SONRA su ve buz / birim ailesi: denendi (taze geçici veritabanı, Tuzla ve Marina ayrı), su ve buz sorunu gerçekti: çekirdek su yapılınca (sayım aynı) kart onu "sayılmadı" diye listeliyordu (Tuzla 150 → yok, Marina 300 → yok) ve yeniden mühür farkı ters satırla geri alıyordu (Tuzla `sayim:2026-12#2` +50 gr / +20 TL, Marina +200 gr / +80 TL), açılışta çekirdek izlenen kalemden su ve buza geçiyordu. Artık fotoğraf mühür anının su ve buzunu tutar (`seal_inputs.water`), kart ve yeniden mühür kalemin su ve buz durumunu oradan alır (iki yön); alanı olmayan fotoğrafta özette sayılmış kalem su değildi sayılır, fotoğrafsızda bugünkü davranış; göç yok. Birim ailesi sonradan değişince (bardak adet → gr) kart çıkmıyor, yeniden mühür "değişmedi" diyor: sorun yok (sayımın çarpanı mühür anının birimini verir) | küçük | medium | Stok defteri dosyaları; satır 2'nin PR'ı birleştikten sonra |
| 2 | "Eksik sayımda dönem sessizce uzar" + 2b küçükleri | — | — | **#399 birleşti, 0.55.1, 5 Ara** ✓ |
| 3 | **Paraşüt: kapalı ayda değişen fatura kilitlenir, onaya düşer — yapıldı, birleşme bekliyor (şube `parasut-kapali-ay-kilidi`, 0.57.2).** Sahibin yanıtı (§5 › Sahibe sorular 12): "kilitlenir, onaya düşer". `applyDraft`'ın güncelleme dalı kaydın sayıldığı ay ya da yeni tarihle sayılacağı ay kapalıysa (giren de çıkan da) tarih, tutar ve kalemleri yazmaz; bağ, numara, vade, ödeme ipucu yazılır. Not (değişenler değerleriyle: "Paraşüt'te değişti (tutar … → …, KDV …, kalemler: çıkan …, giren …); … dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor") + kontrol + işlem geçmişi; notun son bekleyeniyle aynı değişiklik çoğalmaz, Paraşüt'te başka değere geçen (ya da ay açılıp yazıldıktan sonra yeniden değişen) yeniden düşer; onay ayı yeniden açmak, sonraki eşitleme yazar ("Paraşüt'te bekleyen değişiklik yazıldı", yalnız kalem / KDV değişikliğinde de); Paraşüt'te geri alınırsa "bekleyen değişiklik kalmadı". Elle kaydın kapalı ayda Paraşüt faturasına ilk bağlanışı "Paraşüt'teki faturasına bağlandı, kayıttan farklı" der; e-faturaya farklı tutarla ilk bağlanışı da bekler (bağ dahil). Karar bekleyen kayıt kilitli değil. Kapalı aylar güncellemenin işleminde paylaşımlı kilitle, kayıt satır kilidiyle okunur (`closedPeriodsLocked`, `refreshForUpdate`: eşitleme sürerken verilen "Kapalı aya işle" kararı görülür); #396'nın tek işlem yapısı korunur. Tuzla ve Marina aynı. Testler `tests/parasut-esitleme-db.test.ts` (taze geçici veritabanı; bağımsız incelemenin bulgularıyla kapanma-açılma-kapanma, gidip gelen tutar, yalnız kalem / KDV, elle kaydın bağlanışı, e-fatura ilk bağlanışı ve yarış senaryosu eklendi). Kalan açık (ayrı iş): Paraşüt gider faturası olmadan e-faturadan açılmış kaydın e-faturası değişince kapalı ayda hâlâ yazılır; tevkifatlı e-faturada boş KDV doldurma (DONEM-KAPANISI §2) | orta | high | Bağımsız inceleme, sonra birleştirme (sahip) |
| 5 | **Hesap kuralı sürüm 3'ün üç noktası doğrulandı ✓** (5 Aralık; DEVAM › Bilinen açıklar): (1) bordro ayarı kapalı sürüm 3 ayını kaydırabilir ama bugün yazan kod yok, #7 kilidi de eklemeli; (2) Ayarlar cümlesi, AYARLAR §7 ve SUBE kayıt tablosu eski (düzeltmesi 5b); (3) süren ayda Tümü − Σ şube hücre başına en çok 1 kuruş, personel bölümü ve kârda 2 kuruşa çıkabilir; hata değil | — | — | Kalanı 5b ve #7'de |
| 5b | Sürüm 3 metinleri | küçük | medium | **#401 birleşti, 0.55.2, 5 Ara** ✓ (para hesabı değişmez). Yapılanlar: Ayarlar › Personel yemek kartı'nın SGK cümlesi bu ay sürüm 3'teyse "tam zamanlı personeli bu oranlarla değil, yılın bordro kuralıyla" der, değilse "her ayı kendi oranıyla" (sürüm 3 ayı varsa parantezle); "yasal orandan farklı" uyarısı Maaşlar'la aynı yardımcıyla (`src/lib/month-settings.ts` `sgkRateMonths`) sürüm 3 aylarını saymaz, ay listesi motordan (`model.yasalBordroAt`, Maaşlar sayfasıyla aynı kaynak); `docs/AYARLAR.md` §3/§7 (kayıt reddeder, bordro ayarı #7'de, bölüm/kâr 2 kuruş), `docs/SUBE.md` Personel satırı, DEVAM › Bilinen açıklar 2, asistan bilgisi yenilendi. Testler `tests/ay-ayarlari.test.ts` (sürüm 3 ayında uyarı yok, sürüm 2 ayında var), `tests/surum3-kapali-ay.test.ts` |
| 6 | Kasanın panelden beklediği paylar: **salt okunur denetim 5 Aralık, altısı da ana dalda yapılmış ✓** (aşağıda 6a–6f); kalan iş yok | — | — | Kasa deposunun KALANLAR §4 "Panelin bekleyen payları" ve K7 maddesi eski ("panel alanı atar", "doğrulanamadı" diyor): kasa oturumu kapatır, bu depodan yazılmaz |
| 6a | K7 gün sonu satış kalemi kimliği (POS-KİMLİK `saleItemId` + `slot`) ve kasada açılmış ürünler (`localProducts`, Ürünler › Kasada var) | — | — | ✓ `src/server/asilpos/ingest.ts` (`buildSaleItemIndex`), `src/lib/asilpos/yerel-urunler.ts`; testler `tests/asilpos-satis-db.test.ts` "POS-KİMLİK: …", `tests/her-urun.test.ts`, `tests/kasada-var-db.test.ts`. K7'nin öbür yarısı (kasada ürün değişikliğini bildirmek) panel payı değil: panel ürününün adı ve fiyatı kasada kapalı, yerel ürünler her gün sonunda listeyle gelir |
| 6b | A3 "Asil yönetim panelinde aç" (`?kalem=`, `?site=`, `?sube=`) ürün kartına | — | — | ✓ `src/app/panel/urunler/page.tsx` (`redirect`), `src/lib/urun-baglantisi.ts`; testler `tests/urun-baglantisi.test.ts`, `tests/urun-baglantisi-db.test.ts` |
| 6c | Ş-E6 bağlantı yanıtında `ozellikler: { garson }` | — | — | ✓ `src/app/api/panel/pos/baglanti/route.ts`, `src/lib/asilpos/baglanti-ozellikler.ts`; testler `tests/asilpos-baglanti-ozellikler.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts` |
| 6d | KASA-24S `z.openingCorrection` | — | — | ✓ okunur (`src/lib/asilpos/day.ts`), Kasa raporu notunda "Düzeltme (AsilPOS): …" (`src/lib/asilpos/gun-sonu.ts` `openingCorrectionNote`), gün görünümünde ve e-postada "Açılış düzeltmesi" (`src/lib/asilpos/gun-ayrinti.ts`); test `tests/kasa-zinciri.test.ts` "açılış nakdi düzeltmesi (kasa KASA-24S, …)" |
| 6e | KT1 gün sonu fotoğrafı eksik notu | — | — | ✓ eksik fotoğraf `asilpos_day_ends.missing` "photo" (`src/lib/asilpos/gun-sonu.ts`), Günden güne'de "Gün sonu fotoğrafı yok" rozeti (`src/app/panel/kasa/cash-history.tsx`), Bugün'de personelin işi, e-postada fotoğraf durumu; testler `tests/asilpos-gun-sonu-tam.test.ts` "Eksikler: … fotoğraf …", "Bugün: AsilPOS gününün raporu fotoğraf bekliyorsa …" |
| 6f | TERİM-1 kasa düğmelerinin yeni adları | — | — | ✓ `src/lib/asilpos/kasa-yollari.ts` `KASA_MENU_DUGMELERI` (yeni ad, parantezde eski kasanın adı); test `tests/gorunen-adlar.test.ts` "kasa yolu sabitleri …". İsteğe bağlı küçük artık (para yok): iki kasa 0.33.x'te olduğundan "eski kasada …" ekleri (Şube › Menünün kaynağı kartı, `src/lib/menu/pos-menu.ts`) ileride sadeleşebilir; sahip istemedikçe sıraya girmez |
| 7 | Nakit planının üç eski Vergi ayarını Ayarlar › Personel'e taşımak (YAPILACAKLAR) | küçük–orta | high | Para; bağımsız inceleme. Yazan eklenince kapanmış sürüm 3 aylarının kilidi de (hesap dönemi başı ve SGK elle değeri o ayların bordrosunu değiştirir; DEVAM › Bilinen açıklar) |
| 8 | P6: sabit listeler ekrandan düzenlenebilsin (DEVAM › P6) | orta | medium | Göçlü |
| 9 | AS1-3 asistan işlem dalgası (`docs/planlar/asistan-2.md`) · PEL-3b asistana dosya ekleme, yalnız yönetici · L9-b ölü yollar (`docs/planlar/SADELESTIRME.md` §A) | büyük · küçük–orta · orta | high · high · medium | PEL-3b'de dosya üçüncü tarafa gider: bağımsız inceleme |
| 10 | ŞUBE-SABİTLE'nin siteye toplu yazımı | orta | high | #392 girdikten sonra (aynı fiyat alanı) |
| 11 | Siteye bağlamada fiyat işleri (#392'nin kapsamı dışı, ana dalda da var): (a) bağsız üründe Tuzla'nın panelde kendi fiyatı varsa bağlanınca Tuzla sitenin tabanını alıyor (örnek: 90 ₺ → 95 ₺); (b) iki boylu üründe yalnız bir boy bağlanınca panelde kalan boy Marina'da yanlış fiyattan satıyor (örnek: 140 yerine 120 ₺; kalem bölünmesi); (c) bağlanınca ileri tarihli panel fiyat satırları kullanıcıya söylenmeden siliniyor | orta | high | Para; bağımsız inceleme. #392 girdikten sonra; sahibe sorular 10–11'in yanıtına bakar |
| son | L9-d büyük dosyaları bölme (`engine.ts`, `schema.ts`) | büyük | medium | En sona; çakışma çok |

**Sahibin yanıtını bekleyen işler** (soru §5 › Sahibe sorular): MK4-b2 → b3 → b4 (ModPOS tablolarının kopyası; ön adım taze tam
yedek ve yerelde geri yükleme provası, göç önce `lm_yedek_prova`'da); L12 aşama 2 (daraltma göçü, sonra kasada `pos-env` yeni
ada; koşullar: iki kasa 0.33.x ✓, aşama 1 ✓; Vercel'de `ASILPOS_*` adlarına ajan yalnız ad olarak bakabilir; plan
`docs/planlar/L12-DARALTMA.md`; aşama 2'ye dek `pos_source` üzerinde SQL süzmesi yazılmaz); G2 kurulum kodlarının iptali.

**İzleme:** tarama birleştirme testi ara sıra düşüyor (kök neden bilinmiyor); düşerse #379'un tanı çıktısı okunur. Boşta
süre sınırı depoda testle değil deneyle doğrulandı. Canlıdaki stok dönemi durumu okunamadı (konsol hesabının panele girişi yok).

**Akşam okumaları (5 Aralık, ana oturum, salt okur):** Tuzla'nın ve Marina'nın gün sonu panele ulaştı mı; yeni düzenli gün
sonu e-postaları Tuzla ve Marina için **ayrı ayrı** (0.52.0'ın ilk gerçek sınaması); iki kasa 0.33.3'ü kurdu mu (ayrı ayrı).
Sonra: Marina İKİZ-OTO sonucu (sahip Uzaktan'a girince), notlu satırlar ve KASA-TEMİZ ürün ürün; GEÇİŞ ölçütü (c) ürünsüz POS
satırı ≈ 0 (hiç ölçülmedi); Hata kaydı "güvenlik politikası uygulanabilir" diyor mu (öyleyse sahip `CSP_ENFORCE=1` girer);
ModPOS ürünleri ay ay ve Tuzla geçmiş cirosu (Uzaktan › Raporlar).

**Ön koşul bekleyenler:**

| İş | Bekliyor |
| --- | --- |
| **GEÇİŞ Marina** ("Menüyü tamamen panelden al", yalnız Marina; geri alma "Menüyü yine siteden al") | Marina fiyat düzeltmesi ✓ (#392, 0.54.1). Beş ölçüt: (a) "Yalnız sitede" 0 ✓, (b) "Şubesiz" 0 ✓, (e) fiyat iki kasada ≤ 5 dk ✓ (4 Ara 17:4x); (d) ikiz engeli yok: Marina İKİZ-OTO sonucu + 16 Kenya kopyası kararı (şube sayfası "99 engel"); (c) ölçülecek |
| GEÇİŞ Tuzla | Marina panelde 1–2 gün sorunsuz; P5-Ş1-b tamam (0.50.0) |
| Ş-E5 (uygulamada şube ayrımı), S7 / Ş-E12 (Marina'da online sipariş) | İki GEÇİŞ'ten sonra; mobilde şube menülü mağaza derlemesi sahibin hesabından |
| B1 bağlantısız akışlar envanteri (`docs/planlar/baglantisiz-akislar.md`, yazılacak) | GEÇİŞ Marina'dan sonra |
| ST1-6 6-4 … 6-6, ST1-6b (Tahmini stok ve Kaçak raporu defterden), ST1-8 ara sayım | Aralık 2026 sonu sayımı (6-3b ✓ #398) |
| DS-4/5 (franchise "Şube sahibi"), DS-6 (Uzaktan üyesine şube kapsamı), DS-8 … DS-13, KS1 kodu (`docs/planlar/ks1-sube-sihirbazi.md`) | İlk kiracı ya da franchise belli olunca; KS1'in 9 sorusu ve DS1 soruları (§5) |
| P8 fotoğraf okuma doğruluğu; P8 → K6 ve L11 (ürün görselleri, Cloudflare R2) | Sahibin Z ve fiş fotoğrafları; R2 kovası ve anahtarı (§5) |
| KEL-2b/3 (kasa asistanının sesli kısmı) | `lafpos`'ta `ELEVENLABS_API_KEY` (§5) |
| MK3 (ModPOS tablolarını silme) | MK4-b bitip bir hafta sorunsuz + yedek ve geri yükleme provası + sahibin o anki açık "evet"i |

**Küçük artıklar:**
- `src/lib/asilpos/eski-adlar.ts:142` yorumu hesap sözleşmesinin "eski adla kaldığını" söylüyor; belge yeni ada geçti. Bir
  sonraki kod PR'ında düzeltilir.
- Yerel Postgres'te ~10 `laffogato_*` ve ~40 `lm_*` deneme veritabanı. Silmeden önce liste ana oturuma ve sahibe gösterilir;
  `lm_yedek_prova` ve `lm_a1_canli` korunur.
- Hobby döneminden kalan anmalar (plan artık Pro; davranışı anlattıkları için dokunulmadı, Pro'da sınırın gevşeyip gevşemediği
  doğrulanmadı): `docs/DEPLOY.md:81` (26 Ekim dağıtım sınırı olayı) ve `:784` ("Hobby esnek"), `docs/BILDIRIMLER.md:161` ve
  `:426`, `docs/HAFTALIK-OZET.md:17`, `docs/KONTROL-LISTELERI.md:274`, `docs/PARASUT.md:986`; `docs/planlar/` altındaki eski
  plan ve denetim belgeleri (BRIEF2, CRITIQUE2, HIZ-OLCUMU, fotograf, haftalik, k5-p7-tasarim, mcp, modpos-api, ops, siparis,
  denetim-2026-10-26) tarihsel kayıt olarak kaldı.

## 5. Sahipte

**Sahibe sorular (5 Aralık; ana oturum sorar, sade Türkçe)**
1. Yeni bir ürün iki şubeye birlikte açılınca Marina kendi açılış fiyatını korusun mu? Bugün iki şube de ana fiyatı izliyor
   (öneri: evet, siteye bağlı üründeki gibi).
2. MK4-b2 için canlı veritabanının tam yedeği bu bilgisayara indirilsin mi (geri yükleme provası için)?
3. L12 aşama 2: taze tam yedek alınsın mı; plan dışında kalan iki eski adlı alan (banka POS'taki ve fotoğraf karşılaştırmasındaki)
   ne olsun?
4. Eski kasa kurulum kodlarının iptali (G2): önce kuru çalıştırma çıktısı gösterilir; onay?
5. Yeni şube kurulum sihirbazının (KS1) 9 sorusu (`docs/planlar/ks1-sube-sihirbazi.md`).
6. Sitedeki e-Arşiv belgesinde muhasebeciye yazılmış 11 soru kalsın mı (MANTIKSIZLAR §3)?
7. EX1 PR12 kesinti sorusu; EX1 PR16 tahminde takvim günü (~%3 oynar); ST1-9 şube görünümünde mal maliyeti defterden.
8. AsilPOS Uzaktan'a giriş: Marina'nın gece ikiz düzeltmesinin sonucu okunacak; Marina'daki 16 yerel Kenya kopyası satıştan
   kalksın mı (öneri: evet).
9. Kasada gözünüze batan somut bir tasarım kusuru var mı? Varsa gösterin, düzeltilir.
10. Bir ürün siteye bağlanınca Marina kendi fiyatında kalır, Tuzla sitedeki fiyatı alır. Sitedeki fiyat ile paneldeki ana fiyat
    farklıysa iki şube ayrışır (örnek: Tuzla 100, Marina 95). İstenen bu mu? (Öneri: evet; "Marina fiyatları şimdiki gibi
    kalsın" kuralıyla tutarlı.)
11. Marina'nın bir boyda kendi fiyatı varsa, ürün bağlanınca öbür boyu da o günkü fiyatında sabitlenir ve artık Tuzla'yı
    izlemez. İstenen bu mu? (Öneri: evet, aynı kural.)
12. ~~Paraşüt'te kapalı bir aydaki fatura sonradan değişirse (tutar, tarih, satır) o ayın rakamı kendiliğinden değişiyor; şu an
    yalnız uyarı çıkıyor. Kapalı aydaki fatura değişikliği kilitlensin ve onaya mı düşsün?~~ **Yanıtlandı: kilitlenir, onaya
    düşer** (§4 satır 3; 0.57.2, birleşme bekliyor).

**ACİL, güvenlik**
- **Üç depo herkese açık:** `lafmaliyet`, `lafpos`, `laffogato` 4 Ara akşamı hâlâ PUBLIC (`gh repo view … --json visibility` ile
  bakıldı; `lafmobil` gizli). GitHub › Settings › Change visibility › Private. Ayrıca main için koruma kuralları.
- **Sızmış anahtarları döndürmek:** Anthropic ve Geliver; depo sırrı `ANTHROPIC_API_KEY` (PR incelemesi işi çalışmıyor, engel değil).
- **İki adımlı doğrulama:** asıl yönetici hesabında; Vercel'de `ADMIN_2FA_REQUIRED=1`. G2 (soru 4):
  `scripts/g2-kurulum-kodu-iptal.ts`, onaysız koşmaz.

**Anahtar ve hesap**
- `lafpos` › Production'a `ELEVENLABS_API_KEY` (paneldekiyle aynı; "Sensitive" değil) ve o anahtara "Pronunciation Dictionaries" yazma izni.
- Claude in Chrome'u yeni hesapla bağlamak (durum e-postası).
- `CSP_ENFORCE=1` (Hata kaydı "uygulanabilir" derse); Cloudflare R2 kovası ve anahtarı (P8/K6).
- Yemeksepeti (NextGen) bilgileri `lafpos`'a; Migros Yemek API başvurusu; Pavo UniCloud; Getir/Yemeksepeti canlı deneme.
- Hesaplar: Neon kotası, UptimeRobot, Coolify taşıma, Resend, Supabase,
  Sentry, mağaza işleri; Gafdigi'deki ModPOS API anahtarının iptali. Kasa: kod imzası sertifikası; şube başına kafe anahtarı; Merkez TOTP.

**Kararlar (hepsinin önerisi var; işi durdurmaz)**
- Kenya ürünleri QR menüde ve uygulamada olsun mu.
- Fiyatlar: Java House Cinnamon Cookies 150 mi 169 mu (Marina satırı 169); FİYAT-ONAY paketi (Lotus Magnolya Marina, Crunchy
  Granola, Cinnamon Cookies, Kış Çayı, Protein Shake L 270 ₺).
- Nakit planında yemek kartı komisyonu kesintiyle mi faturayla mı (şimdi %6 kesinti; "faturayla" → `MEAL_CARD_CUT=0`).
- İptal ve ikram eden kişi AsilPOS'tan panele gitsin mi. Kasa: işletme logosu alanı; harcama ve teslim panele anında mı.
- Sadeleştirme: az kullanılan ekranların gizlenmesi (önce kullanım ölçülür); mal siparişi canlıda kullanılıyor mu; GitHub'da
  main'e birleşmiş 224 eski dal ve `earsiv-oauth` silinsin mi.
- ModPOS: eski föydeki kişi adları (MK3'te yeniden sorulur); ~43 ürün notundaki "Patron (ModPOS)" cümlesi.
- Dışarıya satış, DS1'in 6 sorusu (`docs/planlar/disariya-satis.md` §7). Canlı test satırlarının temizliği (CL-TESTVERI).

**Veri (panelde)**
- **Tuzla'da işe başlama ayı boş çalışanın ayı, Aralık kapanmadan** (Maaşlar).
- Reçetesiz ürünler: Ürünler › Reçete yok süzgecindeki her ürün (sayı oradan okunur). Girilene dek maliyet "tahmini".
- Kasım sayımında tahmini kalemler (4oz karton bardak, taşıma çantası, 4'lü taşıyıcı, demlik çay); yenilebilir bardak Kasım
  faturası 4.410 adet; 26 hammadde hiçbir reçetede yok. Şubesiz faturalar stoğa girmez (Stok sayımı › Bekleyen girişler).

**Kafede ve teyit**
- Tuzla Beko'ya %20 KDV kısmını servise tanımlatmak. Teyit: 18 Kasım Tuzla "Karaoke Toplu" 7 × 1.000 TL; 12 Kasım iki aynı
  410 TL fiş; Tuzla 1 Aralık kasa farkı 2.066,15 ₺ eksik.
- Gün sonu rehberini asmak; teslim fişi çıktısı; ilk telefon yemek kartı satışında onay penceresi; kasa uyarı sesi ve duvar
  kâğıdı; "Java" ürünü kasada görünüyor mu; Marina'da müşteriye görünecek ürünler; logo görünüşü.
- Site yönetimi (laffogato.net/admin): "Masadan garson çağırma açık"ı kapatmak; şube sipariş e-postası alıcıları; audit saklama (10 yıl).

**Avukat:** Mesafeli Satış ve KVKK metni; KVKK m.9 (LM-L2), KEP/oda/IBAN (LM-L4), VERBİS (LM-L5), basılı belgeler (LM-L6); veri işleme eki.

## 6. Takvim

| Ne zaman | İş |
| --- | --- |
| 10 Aralık'tan sonra | Vercel `laffogato` projesinden `PARASUT_USERNAME` ve `PARASUT_PASSWORD` silinir: önce Paraşüt "bağlantıyı sına" yeşil mi; e-Arşiv durmaz; sahibe önce/sonra notu |
| Aralık ortası (Ocak'tan önce) | L10: 2027 asgari ücret, gelir vergisi tarifesi, PEK sınırları, asgari ücret desteği açıklanınca `ACIKLANAN_2027`'ye |
| 22–29 Aralık | SK-08 Vercel (Pro) ve Upstash kullanım kontrolü |
| 11 Aralık 05:00 | ST1-6: ilk dönemin açılışı donar (2b yayında) |
| 1 Ocak 2027'den önce | ST1-6 dilim 6-3b "Yeniden mühürle" canlıda ✓ (#398, 0.55.0, 5 Ara); ilk mühür en erken 1 Ocak sabahı |
| Aralık sonu sayımından sonra | ST1-6 kalan dilimler; ST1-6b ve ST1-8 |
| 31 Aralık gecesi – 1 Ocak | Yılbaşı gecesi CI izlenir (ay ve yıl sınırı testleri, 00:00–05:00) |
| İlk kurumsal sipariş | EF1: faturanın panelde e-Fatura görünmesi yoklanır (deneme faturası kesilmez) |
| Marina panelde 1–2 gün sorunsuz | GEÇİŞ Tuzla |
| 30 Nisan 2027 | VERBİS (LM-L5) |

## 7. Geçerli kararlar

| Karar | Ne |
| --- | --- |
| Muhasebeci erişimi kaldırıldı (4 Ara, #362) | Rol verilemez, giriş yok; var olan hesaplar silinmedi, pasif. Muhasebe paketi Ayarlar › Muhasebe paketi'nden indirilir; paket e-postası yok |
| İkiz eşleme (kasa #291 ile) | İKİZ-OTO onayı beklerken ve eski sürümlü kasada elle uygulama kapalı; açıkken yalnız ekranda görülen (seçilen) notsuz kesin satırlar yazılır, arada değişen satır atlanır; gerisi (elle eşlenen çiftler, L'Af Chocolate gizleme, test ürünleri) ürün ürün |
| Şubeler ve site (29 Kas) | Her şubenin menüsü ve fiyatı kendi; web menüsü Tuzla'nın; uygulamada iki şube ayrı (konuma göre, elle de seçilir); online sipariş iki şubede, Marina'da yalnız uygulamadan; masa QR iki şubede; garson çağırma kapalı; kasa menüyü panelden alır; görsel deposu Cloudflare R2; ürün adları İngilizce, boysuz; "Cookie Aşkı (Dondurmalı)" adı kalır |
| SGK işveren oranı | Teşvik yok, %19,75, Aralık 2026'dan; kapalı aylar değişmedi |
| Hesap kuralı sürümü | Sürüm 2 (tek kuruş) ve sürüm 3 (personel yasal bordrodan) Aralık 2026'dan; kapalı aylar sürüm 1'de kalır; bundan sonrası değişmez |
| Dışarıya satış modeli | A: bağımsız işletmeye ayrı panel ve veritabanı (sitesiz); B: franchise L'Affogato panelinde şube. Sitesiz şubede açık/kapalı = kasanın günü |
| Sürekli stok (ST1) | Kasım ay sonu sayımından başlar; öncesi değişmez; Gelir-gider mal maliyeti değişmez |
| Stok mührü (5 Ara, sahip adına; itirazın varsa söyle) | Mühürlü döneme tarihli yazım reddedilir. Ret metni: "o dönemin sayımı o günkü hareketi zaten içerir, yeniden girmeyin; hareket sayımdan sonra olduysa bugünün tarihiyle girin"; transfer ve iptal için ayrı metin. Kasaya ret 400 `field: "donem"` ile döner (kasadaki okunur metin kasa 0.33.2'de). Gönderen alıcıdan sonra mühürlenirse çıkışını alıcının saklı girişine sabitler, farkı ayrı "transfer değerleme farkı" satırına yazar; alıcı her zaman kendi kesimiyle okur (MANTIKSIZLAR §2). Stok farkı raporu sayım farkını ve değerleme farkını ayrı gösterir |
| Mühürleme işleyişi (5 Ara, sahip adına; itirazın varsa söyle) | Günlük iş bir sabahta şube başına en çok bir dönem mühürler (birikmiş dönem sonraki sabahlara). Mühür üç nedenle bekler: sayım kesinleşmedi (olağan, sessiz); geçici (yarış ya da kilit; not, ertesi sabah yeniden); engel (maliyeti okunamayan gelen transfer; kendiliğinden çözülmez). Engel günlük işi "kısmen" yapar, yöneticiye zilde ve sabah e-postasında ne yapılacağını söyleyen kısa satır gider; engel varken kart ve pencere "kendiliğinden mühürlenir" demez, düğme kapalıdır. Kendiliğinden açılış dondurma ve mühür yöneticilere telefon bildirimi ve Son gönderimler kaydı düşer (zilde görünmez; elle mühür bildirim göndermez). Düğme ekrandaki dönemi ve ayı gönderir, uyuşmazsa yazılmaz. Onay penceresi dönemde bekleyen giriş, satış ve gelmeyen gün sonu sayılarını söyler; "Ayı kapat" penceresi ertesi sabah stok açılışının/döneminin kesinleşeceğini söyler |
| Asistan (EL1) | Ses kanalına yalnız izin listesi gider (tedarikçi faturaları ve kira/fatura/abonelik/sigorta hatırlatıcıları ad ve tutarla, gerisi sayı); fiyat yalnız öneri (Onaylar'a); yazı dökümü 90 gün, ses saklanmaz, görüşme 10 dk, 100 USD uyarısı. İçgörüler (AI1) ElevenLabs kullanmaz |
| Panelde girilen şube fiyatı ezilmez | Site aynası elle girilmiş yürürlükteki şube fiyatını hiçbir yolda ezmez |
| Diğer | GERİ1 önceki sürüme dönüş kasadan ve Uzaktan'dan; sitenin e-Arşiv OAuth geçişi (O2) iptal (PT1); mobil paket tavanı yükseltilmez; Marina'nın ModPOS geçmişi aktarılmadı (MP4); şube başına elle Açık/Kapalı (site #324) |
