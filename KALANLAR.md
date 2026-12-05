# Kalanlar (5 Aralık 2026, 08:45)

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

## 1. Durum (5 Aralık 2026, 08:45)

**Sürümler:** panel main **0.50.5**; kasa main ve kanal **0.33.0**; site **0.8.1**; lafmobil #52. Birleşen panel işleri
yayında; ayrıntı `SURUM-NOTLARI.md` ve git geçmişinde.

**Kasalar (ayrı ayrı; Yönetim konsolundan son okuma 5 Ara 08:37; kanalın son sürümü 0.33.0):**

| Kasa | Sürüm | Güncelleme | Not |
| --- | --- | --- | --- |
| Tuzla | **0.33.0** | "Otomatik" · "Güncel" | Gün kapalı · çevrimdışı; son görülme 5 Ara 00:59. Bu sabah henüz görülmedi. 4 Aralık gün sonu panele ulaştı |
| Marina | **0.33.0** | "Otomatik" · "Güncel" | Gün kapalı · çevrimdışı; son görülme 4 Ara 21:58. Bu sabah henüz görülmedi. 4 Aralık gün sonu panele ulaştı. Gece kendiliğinden uygulanan ikiz düzeltmesinin **sonucu hâlâ okunamadı** (Uzaktan oturumu kapalı) |

**Açık PR'lar** (bu belge PR'ı dışında; devralan `gh pr view` ile doğrular):

| Depo | PR / dal | Ne | Durum |
| --- | --- | --- | --- |
| kasa | #291 `ikiz-elle-koruma` (0.33.1), baş `64c37a3eeeb40d36c26cb219199c44a7f54e4e87` | İKİZ-OTO onayı beklerken elle "Uygula" kapalı; elle yalnız ekranda görülen notsuz kesin satırlar | CI yeşil, fark okundu. İki kasa bu sabah Konsol'da (salt okur) 0.33.x ile görülünce squash; baş aynı olmalı |
| kasa | #292 `stok-donem-metni` (0.33.2), baş `187eb80f278f85d6c7cb497c9dad37f76e87ee74`, #291'in üstünde | Panelin 400 `field: "donem"` reddine kasada okunur metin (kuyruk davranışı aynı: kalıcı ret); ikiz "Uygula" denetim kaydına "artık uygun" sayısı; kasa `docs/KALANLAR.md` cümlesi | CI yeşil, farkı ana oturum okudu. #291 squash olunca dal ana dalın üstüne alınır (sürüm satırlarında dalın tarafı; ağaç karması 187eb80f ile aynı kalmalı), CI, squash. Kanal 0.33.2 gösterince Konsol'dan Tuzla'ya ve Marina'ya **ayrı ayrı** "Şimdi güncelle" (0.33.1 ayrıca gönderilmez) |
| panel | #383 ST1-6 dilim 2b (0.51.0), baş `d0fa5ef278f0d2c1cd058cc007bc381a59a825b4` | Günlük kendiliğinden mühür + "Dönemi mühürle" düğmesi | İki bağımsız inceleme ("engel yok"), üç düzeltme turu, CI yeşil: **birleştirmeye hazır**. Kasa 0.33.2 güncelleme kanalına girince birleşir; kasalarda kurulması beklenmez (MANTIKSIZLAR §1) |

**Sıra:** kasa #291 → kasa #292 → kanal 0.33.2 → panel #383 → akşam/yarın iki kasanın 0.33.2'yi kurduğu Konsol'dan okunur.

**Oturumlar:** AsilPOS Uzaktan oturumu **kapalı** (parola sahipte; ajan girmez). Marina İKİZ-OTO sonucu sahip girince Marina ›
Kasa › Yerel ikizler'den salt okur okunur. Yönetim konsolu oturumu açık (kasa güncellemesi oradan; konsol hesabının panele
girişi yok). Durum e-postası gönderilemedi (Chrome'da Gmail bağlı değil); sayaç %95'e varmadı. Oturuma bağlı kurulu görevler
oturum kapanınca ölür, halef yeniden kurar.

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
  Main önce aynı sürüme çıktıysa yeniden artırılır. Yalnız belge, test ya da betik değişen PR sürüm artırmaz.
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
- **Sayaç eşiği (sahip, 4 Ara 09:2x): 5 saatlik ya da haftalık sayaç %95** olunca: (1) bütün ajanlar güvenli noktada durur, yarım
  iş "ARA KAYIT (yarım)" commit'iyle PR'da kalır; (2) yeşil ve incelenmiş PR'lar birleşir (panelde 22:00–03:00 yasağı sürer);
  (3) iki şubeye kasa güncellemesi gönderilir; (4) bu dosya güncellenip main'e girer; (5) durum e-postası; (6) yenilenme
  saatinden ~3 dakika sonraya kendiliğinden devam görevi kurulur.
- **Durum e-postası:** toplu birleştirme bitince ve %95'te info@hizlakirala.com'a sade Türkçe özet, Chrome'daki Gmail'den;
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

Her iş: uygula → (gerekirse) bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → yokla → günlük. Boy: S < 1 gün, M 1–3, L daha fazla.
Ajan CI'ı beklemez, tek rapor verir; CI'ı ana oturum izler.

**Önce:** §1'deki sıra (kasa #291 → kasa #292 → kanal 0.33.2 → panel #383) → ST1-6 dilim 6-3 (aşağıda) → Marina İKİZ-OTO
sonucunu oku, notlu satırları ürün ürün düzelt.

**Panel, hat A** (fiyat, şube, eski adlar):

| İş | Boy | İnceleme | Not |
| --- | --- | --- | --- |
| MK4-b2 → b3 → b4: ModPOS tablolarının kopyası (göç + çift yazma), okumalar, aday temizlik | M | Evet (göç, canlı veri) | Ön adım: ana oturumun taze tam yedeği ve yerelde geri yükleme provası (MK3 için de şart). Göç önce `lm_yedek_prova`'da |
| L12 aşama 2: daraltma göçü; sonra telin daraltılması ve kasada `pos-env` yeni ada | M | Evet (göç, gün sonu) | Koşullar: iki kasa 0.33.x ✓ (5 Ara 03:16 okuması), aşama 1 (0.50.2) yayında ✓. Kalan: Vercel'de `ASILPOS_*` adları (yalnız ad bakılır), göçten önce taze tam yedek, iki eski adlı alanın kararı (banka POS'taki ve fotoğraf karşılaştırmasındaki alanlar planda yok). Aşama 2'ye dek `pos_source` üzerinde SQL süzmesi yazılmaz (test bekçisi var). Plan `docs/planlar/L12-DARALTMA.md` |

**Panel, hat B** (stok ve asistan):

| İş | Boy | İnceleme | Not |
| --- | --- | --- | --- |
| ST1-6 mühür: 2b (#383, §1), sonra **6-3 "Yeniden mühürle"** (#383'ten sonraki ilk panel işi), sonra 6-4 … 6-6 | L | Evet (stok değeri, kapalı ay) | 2b yayına girdiği sabah hiçbir şey yazılmaz (istisna: Kasım, Dönem kapanışı'ndan kapatılırsa ertesi sabah iki şubenin açılışı donar); açılış 11 Aralık 05:00'te donar. **İlk mühür en erken 1 Ocak 2027** (yönetici Aralık sayımı tamamken "Dönemi mühürle"ye basarsa ya da Aralık'ı Dönem kapanışı'ndan kapatırsa ertesi sabah), kimse dokunmazsa 11 Ocak 2027 sabahı. Bu yüzden **6-3 ilk mühürden önce, 1 Ocak 2027'den önce yayında olmalı**. 6-3'ün iki açık sorusu `docs/planlar/surekli-stok.md` §18'de. #383 birleşince küçük temizlik: DEVAM'ın başındaki eski paragraf + ST1-6 bölümü ve YAPILACAKLAR › Bitenler satırı silinir; `surekli-stok.md`'deki "her PR kendi satırı" cümlesi yeni kurala çevrilir (§2) |
| ST1-7: asistanın stok araçları (salt okur + onaylı mal girişi) | S–M | Okumada hayır, işlemde evet | AS1 altyapısıyla |
| AS1-3: asistan işlem dalgası (netleştirme ve doğrulama) | L | Evet | `docs/planlar/asistan-2.md`; AS1-1 ve AS1-2 bitti |
| PEL-3b: asistana dosya ekleme, yalnız yönetici | S–M | Evet (dosya üçüncü tarafa gider) | |

**Panel, sonra:** L9-b (ölü yollar ve metinler, `docs/planlar/SADELESTIRME.md` §A) → isteğe bağlı: nakit planının eski Vergi
ayarlarından okuduğu üç değeri Ayarlar › Personel'e taşımak (para, inceleme evet), ŞUBE-SABİTLE'nin siteye toplu yazımı → L9-d
büyük dosyaları bölme (`engine.ts`, `schema.ts`; en sona, çakışma çok).

**Bakılacak adaylar (panel):** "Sitede aç ve bağla" yolunda Marina panelde kendi fiyatını okumayı bırakıyor olabilir
(doğrulanmadı) · bağsız yeni ürün iki şubeyle açılınca ikisi de ürünün fiyatını izliyor (kasıt mı, bakılacak) · tarama
birleştirme testi ara sıra düşüyor (kök neden bilinmiyor); düşerse #379'un tanı çıktısı okunur.

**ST1-6 incelemesinden sonraya kalanlar (2b):** kapatan ayın sayımı eksik kalırsa dönem sessizce uzar (kart söyler, bildirim
yok) · iki şube aynı sabah engellenirse kısa satırlar birlikte 200 karakteri aşar · yazım tamamlanıp yanıt yolda koparsa mühür
yazılmış ama adım "hata" görünür ve bildirim gitmez (nadir) · sayım okuma ile yazım arasındaki çok kısa anda değişirse mühür
eski sayımla yazılır (6-1'den beri; 6-3 düzeltir) · boşta süre sınırı depoda testle değil deneyle doğrulandı · canlıdaki dönem
durumu okunamadı (konsol hesabının panele girişi yok).

**Kasa:** #291 ve #292 (§1) · sonra "Kısmen ödendi" tonu ve tasarım turu küçükleri (0.33.2'ye bilerek alınmadı) ·
`docs/hesap-sozlesmesi.md` iki depoda yeni adla (düşük öncelik). **Site ve mobil:** #340 ve lafmobil #52'den sonra şimdilik iş yok.

**Belge:** kasa `docs/KALANLAR.md` sadeleştirmesi; KS1 (yeni şube kurulum sihirbazı) tasarım belgesi.

**Ana oturumun canlı okumaları (kod değil, salt okur):** 5 Aralık akşamı Tuzla'nın ve Marina'nın gün sonu ayrı ayrı panele
düştü mü, iki kasa 0.33.2'yi kurdu mu (ayrı ayrı); Marina İKİZ-OTO sonucu (sahip Uzaktan'a girince), notlu satırlar ve KASA-TEMİZ ürün ürün; GEÇİŞ
ölçütü (c) ürünsüz POS satırı ≈ 0 (hiç ölçülmedi); Vercel'de `ASILPOS_*` adları var mı (yalnız ad); Hata kaydı "güvenlik politikası
uygulanabilir" diyor mu (öyleyse sahip `CSP_ENFORCE=1` girer); ModPOS ürünleri ay ay ve Tuzla geçmiş cirosu (Uzaktan › Raporlar).

**Ön koşul bekleyenler:**

| İş | Bekliyor |
| --- | --- |
| **GEÇİŞ Marina** ("Menüyü tamamen panelden al", yalnız Marina; geri alma "Menüyü yine siteden al") | Beş ölçüt: (a) "Yalnız sitede" 0 ✓, (b) "Şubesiz" 0 ✓, (e) fiyat iki kasada ≤ 5 dk ✓ (4 Ara 17:4x); (d) ikiz engeli yok: Marina İKİZ-OTO sonucu + 16 Kenya kopyası kararı (şube sayfası "99 engel"); (c) ölçülecek |
| GEÇİŞ Tuzla | Marina panelde 1–2 gün sorunsuz; P5-Ş1-b tamam (0.50.0) |
| Ş-E5 (uygulamada şube ayrımı), S7 / Ş-E12 (Marina'da online sipariş) | İki GEÇİŞ'ten sonra; mobilde şube menülü mağaza derlemesi sahibin hesabından |
| B1 bağlantısız akışlar envanteri (`docs/planlar/baglantisiz-akislar.md`, yazılacak) | GEÇİŞ Marina'dan sonra |
| ST1-6b (Tahmini stok ve Kaçak raporu defterden), ST1-8 ara sayım | ST1-6 + Aralık 2026 sonu sayımı |
| DS-4/5 (franchise "Şube sahibi"), DS-6 (Uzaktan üyesine şube kapsamı), DS-8 … DS-13, KS1 kodu | İlk kiracı ya da franchise belli olunca (DS1 soruları, §5) |
| P8 → K6 ve L11 (ürün görselleri, Cloudflare R2); P8-foto (örnek Z fotoğrafı) | Sahip (§5) |
| KEL-2b/3 (kasa asistanının sesli kısmı) | `lafpos`'ta `ELEVENLABS_API_KEY` (§5) |
| MK3 (ModPOS tablolarını silme) | MK4-b bitip bir hafta sorunsuz + yedek ve geri yükleme provası + sahibin o anki açık "evet"i |

## 5. Sahipte

**ACİL, güvenlik**
- **Üç depo herkese açık:** `lafmaliyet`, `lafpos`, `laffogato` 4 Ara akşamı hâlâ PUBLIC (`gh repo view … --json visibility` ile
  bakıldı; `lafmobil` gizli). GitHub › Settings › Change visibility › Private. Ayrıca main için koruma kuralları.
- **Sızmış anahtarları döndürmek:** Anthropic ve Geliver; depo sırrı `ANTHROPIC_API_KEY` (PR incelemesi işi çalışmıyor, engel değil).
- **İki adımlı doğrulama:** asıl yönetici hesabında; Vercel'de `ADMIN_2FA_REQUIRED=1`. G2: bekleyen eski kasa kurulum kodlarının
  iptali (`scripts/g2-kurulum-kodu-iptal.ts`; önce kuru çalıştırma çıktısı gösterilir, onaysız koşmaz).

**Anahtar ve hesap**
- MK4-b2 geri yükleme provası için canlı tam yedeğin bu Mac'e indirilmesine izin (soruldu; yanıt beklenir, yeniden düğme olarak sunulmaz).
- `lafpos` › Production'a `ELEVENLABS_API_KEY` (paneldekiyle aynı; "Sensitive" değil) ve o anahtara "Pronunciation Dictionaries" yazma izni.
- AsilPOS Uzaktan'a giriş (Marina İKİZ-OTO sonucunun okunması); Claude in Chrome'u yeni hesapla bağlamak (durum e-postası).
- `CSP_ENFORCE=1` (Hata kaydı "uygulanabilir" derse); Cloudflare R2 kovası ve anahtarı (P8/K6).
- Yemeksepeti (NextGen) bilgileri `lafpos`'a; Migros Yemek API başvurusu; Pavo UniCloud; Getir/Yemeksepeti canlı deneme.
- Hesaplar: Vercel planı (belgeler çelişkili, bkz. MANTIKSIZLAR), Neon kotası, UptimeRobot, Coolify taşıma, Resend, Supabase,
  Sentry, mağaza işleri; Gafdigi'deki ModPOS API anahtarının iptali. Kasa: kod imzası sertifikası; şube başına kafe anahtarı; Merkez TOTP.

**Kararlar (hepsinin önerisi var; işi durdurmaz)**
- Marina'daki 16 yerel Kenya kopyası satıştan kalksın mı (öneri: evet). Kenya ürünleri QR menüde ve uygulamada olsun mu.
- Sürüm kuralına "ekranda ya da davranışta değişiklik yoksa sürüm artmaz" cümlesi eklensin mi (MANTIKSIZLAR §3).
- Fiyatlar: Java House Cinnamon Cookies 150 mi 169 mu (Marina satırı 169); FİYAT-ONAY paketi (Lotus Magnolya Marina, Crunchy
  Granola, Cinnamon Cookies, Kış Çayı, Protein Shake L 270 ₺).
- Nakit planında yemek kartı komisyonu kesintiyle mi faturayla mı (şimdi %6 kesinti; "faturayla" → `MEAL_CARD_CUT=0`).
- EX1 PR12 kesinti sorusu; EX1 PR16 tahminde takvim günü (~%3 oynar); ST1-9 şube görünümünde mal maliyeti defterden.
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
| 22–29 Aralık | SK-08 Vercel ve Upstash kullanım kontrolü |
| 11 Aralık 05:00 | ST1-6: ilk dönemin açılışı donar (2b tercihen bundan önce yayında) |
| 1 Ocak 2027'den önce | ST1-6 dilim 6-3 "Yeniden mühürle" (ilk mühür en erken 1 Ocak sabahı) |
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
