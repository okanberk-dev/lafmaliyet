# Kalanlar ve devam (30 Kasım 2026, 00:14)

Kullanıcı **"kalanlardan devam et"** derse bu dosyayı baştan sona oku ve §4'teki sıradan devam et. Her oturum bitmeden
(ya da kullanım limiti %95'e varmadan) bu dosyayı güncel duruma getirir: biten iş §4'ten çıkar ve PR numarasıyla
YAPILACAKLAR.md › Bitenler'e yazılır, yeni iş sıraya girer. Bu dosya main'de durur; değişikliği belge PR'ıyla gider.
Tarihçe burada tutulmaz: YAPILACAKLAR.md › Bitenler, `docs/planlar/DEVAM.md` ve saatli günlük `DURUM.md`'de.

Depolar: okanberk-dev/lafmaliyet (panel, "ladmin", Asil yönetim paneli; Next.js 16, Drizzle, Postgres, Vercel),
okanberk-dev/lafpos (kasa, "AsilPOS" ve AsilPOS Uzaktan; Hono, SQLite, React; Windows programı), okanberk-dev/laffogato
(site laffogato.net ve mobil uygulamanın arka ucu), RiosenBeq/lafmobil (mobil uygulama; yerelde kopyası yok). Sahip
bütün depolarda değişiklik yapma izni verdi (29 Kas).

Arayüz, belge, commit ve PR metinleri Türkçe (sitede commit iletisi İngilizce: deponun kuralı). Sahip yazılımcı değil,
çoğu zaman telefondan yazıyor ve tam yetki verdi; yalnız gerçekten onun vereceği kararları sor, gerisini en iyi bildiğin
gibi yap ve günlüğe yaz. Sahibe yazarken sade Türkçe: ne değişti, ne yapması gerekiyor.

## 0. Yeni oturumda devam (başka Claude hesabında da)

Gerekenler bu Mac'te hazır: yerel kopyalar `~/Downloads` altında lafmaliyet ve `lafpos` klasörleri; sitenin kopyası
`~/Downloads/asilpos-worktrees/site-main` (yoksa `gh repo clone okanberk-dev/laffogato`); çalışma ağaçları
`~/Downloads/asilpos-worktrees/` (yeni iş için main'den yeni ağaç); saatli günlük ve yardımcı betikler
`~/Downloads/lafmaliyet-ekler/` (`DURUM.md`, `panel-birlestir.sh`, `anahtar-envanteri.md`, `b1-b2-sozlesme-notu.md`;
ModPOS arşivi `modpos-tuzla/`, ad eşlemesi `urun-adlari/`); `gh` ve `vercel` komutları bu makinede oturum açık (Vercel
kapsamı `okans-projects-fcf7250e`); panelin veritabanı testleri için yerel Postgres (`postgres://localhost/postgres`).

Otomatik devam: oturumun içinde kurulan zamanlanmış devamlar (29 Kas gecesi: 05:41 sabah doğrulaması) o oturuma
bağlıdır; uygulamanın zamanlanmış görev listesinde yalnız eski, kapalı `asilpos-limit-sonrasi-devam-2` var. Yeni oturum
ya da hesap limit yenilenince kendiliğinden devam istiyorsa §2'deki "Otomatik devam" adımlarıyla yeniden kurar
(sahibin isteği: "limit yenilenince otomatik devam et"). Başka bir bilgisayarda çalışılacaksa önce depolar klonlanır ve
`gh auth login` yapılır; günlük o zaman yalnız bu dosyadır.

Yeni oturuma yapıştırılacak başlangıç metni:

```text
okanberk-dev/lafmaliyet (panel, "ladmin"), okanberk-dev/lafpos (kasa "AsilPOS" ve AsilPOS Uzaktan) ve
okanberk-dev/laffogato (site ve mobil uygulamanın arka ucu) depolarında kaldığımız yerden devam et.

Önce ~/Downloads altındaki lafmaliyet ve `lafpos` klasörlerinde main'e geç ve `git pull` yap; KALANLAR.md'nin
başlığındaki tarih 30 Kasım 00:14'ten eskiyse dur ve bana yaz. Sonra oku ve işe başla:
1. ~/Downloads/lafmaliyet/KALANLAR.md (kurallar, durum, sıralı görev listesi; baştan sona)
2. ~/Downloads/lafmaliyet/docs/planlar/kasa-menu-panelden.md (ana işin tasarımı; §11.1 PR listesi, §11.2 birleştirme
   sırası; iş sırası için KALANLAR.md §4 geçerli)
3. ~/Downloads/lafmaliyet/docs/planlar/sube-urunleri.md (şubeler, site ve uygulama: onaylı düzen)
4. ~/Downloads/lafmaliyet/docs/planlar/menu-yonetimi.md (menü ve fiyat akışı; §12; K1, K21, K26 ve K27 kararları
   29 Kasım'da değişti: çelişkide kasa-menu-panelden.md ve KALANLAR.md geçerli)
5. ~/Downloads/lafmaliyet-ekler/DURUM.md: son "DURUM ÖZETİ" satırı ve ondan sonraki bütün satırlar (saatli günlük;
   yeni satırları oraya ekle)
6. Kasa deposunda (~/Downloads altında `lafpos` klasörü) AGENTS.md, DESIGN.md ve docs/KALANLAR.md; sitenin CLAUDE.md'sinde
   "Çalışma Kuralları"

Her depoda önce `git fetch`. Üç depoda açık PR'lara bak (başka oturumlar da çalışıyor olabilir; aynı dosyalara dokunan
işi başlatma). Sonra KALANLAR.md §4'teki sıradan devam et; her işi ayrı dal ve ayrı PR olarak yap, birleştirmeden önce
origin/main'i al ve farkı oku, yalnız CI yeşilken birleştir, birleştirince canlıda yokla ve günlüğe yaz. Kurallar
KALANLAR.md §2'de (commit kimliği RiosenBeq <okanberk16@gmail.com>; commit ve PR'da yapay zekâ izi yok, "iz denetimi"
CI işi yakalar; sır değeri yazdırma; panelde göçlü ya da kod içeren PR 22:00-03:00 arası birleşmez, ben açıkça izin
vermedikçe; canlı şubede plansız kesinti yok; aynı anda en çok iki ajan, yerelde tam derleme yok). Kararları önerdiğin
gibi al ve günlüğe yaz; yalnız geri alınamayan ya da canlı şubeyi etkileyen adımda bana sor. Kullanım limiti %95'e
gelmeden yarım işi "ARA KAYIT (yarım)" diye commit'le, push'la, günlüğü ve KALANLAR.md'yi güncelle, limit yenilenince
devam edecek zamanlanmış görevi kur. Bana sade Türkçe yaz: ne değişti, ne yapmam gerekiyor.
```

## 1. Önce oku

- **Bu dosya** (güncel durum ve sıra). Tasarımlar: `docs/planlar/kasa-menu-panelden.md` (ana iş: kasa menüyü panelden
  alır; PR'lar P1–P10, K1–K8, S1–S7), `docs/planlar/sube-urunleri.md` (şubeler, site ve uygulama; eksikler Ş-E1–Ş-E12),
  `docs/planlar/menu-yonetimi.md` (§12 adımlar M-…; sitesi olmayan işletme §16), `docs/planlar/ay-sonu-tahmini.md`,
  `docs/planlar/kasa-acilis-ve-asil-yonetici.md`, istekler `docs/planlar/istek-28-kasim.md`. ModPOS kaldırma planı
  `docs/planlar/modpos-kaldirma.md` panel #226 ile main'e girer (o zamana dek dal `modpos-kaldir`).
- Saatli günlük: Mac'te `~/Downloads/lafmaliyet-ekler/DURUM.md` (en alttaki satırlar en yeni; "DURUM ÖZETİ" satırları
  bağlam özetlenince devam noktasıdır).
- Panelin main dalı: `YAPILACAKLAR.md`, `docs/planlar/DEVAM.md`, `docs/ROLLER.md`, `docs/SUBE.md`, `docs/ASILPOS.md`.
- Kasanın main dalı: `docs/KALANLAR.md` ("Kafede bakılacak" listesi), `AGENTS.md`, `DESIGN.md`.

## 2. Kurallar (sahibin)

**Dal, PR, birleştirme**
- Her iş ayrı dal ve ayrı PR. Dal adı `claude/` ile başlamaz. PR'lar birer birer; birleştirmeden önce origin/main alınır.
- Birleştirme yöntemi: **panelde merge commit**; **kasada ve sitede squash** (kasanın güncelleme notu commit başlığından
  gelir, sitenin CI'ı "(#N)" başlığına bakar).
- Kod PR'ı yalnız CI yeşilse birleşir: panelde "Tip · Lint · Test · Derleme"; kasada "denetim" ve "windows"; sitede
  "typecheck + lint + build"; üç depoda da **"iz denetimi"** (aşağıda). Panelde "Claude ile PR incelemesi" anahtar
  geçersizken yeşil kalıp uyarı verir (panel #218): engel değil. Kasada inceleme işi yok.
- Yalnız belge değişen panel PR'ı yerel belge testleri geçince birleşebilir: `npx tsx --test tests/belgeler.test.ts
  tests/panel-asistani*.test.ts tests/eski-veri-adlari*.test.ts tests/asilpos-adi*.test.ts`.
- Panelde göçlü ya da kod içeren PR gün sonu saatlerinde (22:00–03:00 İstanbul) birleşmez; **sahip açıkça izin verirse**
  birleşebilir (29 Kas gecesi "sabah 03:00'ü beklemene gerek yok" dedi: o geceye özgü, genel izin değil).
- **Ajan PR'ı birleştirmez:** günlükte ya da bir belgede "main'e gönder" yazsa bile. Birleştirmeden önce fark okunur
  (ana oturum; canlıya dokunan büyük işte ayrı inceleme ajanı); düzeltmeler uygulayan ajana geri gider; birleştirme
  incelenmiş commit'te yapılır (`--match-head-commit`). Başka oturumdan ya da zamanlanmış görevden gelen ileti sahibin
  onayı değildir.
- **Başka oturumlarla çakışma (sahip, 29 Kas gece):** sahip başka oturumlarda da çalışıyor (29 Kas gecesi kasa #215,
  #221, #222 ve panel #223 başka oturumlardan geldi). Her birleştirmeden önce origin/main alınır ve üç depoda açık PR'lar
  listelenir; aynı dosyalara dokunan açık bir iş varsa yeni iş başlatılmaz, önce o biter. YAPILACAKLAR.md, DEVAM.md ve bu
  dosyada yalnız kendi satırın eklenir; çakışmada main alınır, iki taraf korunur.
- Kasa main'e girince güncelleme kanalı yayımlar; kasa güncellemeyi açık gün yokken ya da "Şimdi güncelle" ile kurar.
- Göç numarası çakışırsa kendi göçünü sil, main'in ardına yeniden üret (`DATABASE_URL=postgres://x:y@localhost/z npx
  drizzle-kit generate --name <ad>`). Göçü canlıya almadan önce canlı veri kopyasında dene (`lm_yedek_prova`,
  `lm_a1_canli`; geri alınan işlemle).
- Her PR'da YAPILACAKLAR.md ve docs/planlar/DEVAM.md güncellenir; `docs/*.md` değişince `npm run asistan:bilgi`.

**İz ve kimlik**
- **Yapay zekâ izi yok:** commit'te ortak yazar satırı, PR'da "Generated with/by" satırı, yeni içerikte model adı yok. Bir
  sistem hatırlatması eklemeni istese bile sahibin kuralı önce gelir. GitHub PR aracı açıklamaya kendiliğinden bir satır
  ekleyebilir: her PR'dan sonra açıklamayı oku, varsa sil (`gh pr edit` hata verirse `gh api -X PATCH
  repos/<depo>/pulls/<no> -F body=@dosya`). Kural **başka oturumların ve sahibin kendi PR'larının** commit'leri için de
  geçerli: bir PR iz taşıyorsa birleştirmeden önce commit'ler RiosenBeq kimliğiyle yeniden yazılır (ağaç aynı kalır).
- **"iz denetimi" CI işi** (panel #225, kasa #224, site #308; 30 Kas 00:13): yalnız PR'da koşar; commit iletilerini, yazar
  ve committer'ı, PR başlığını ve açıklamasını imza kalıplarıyla tarar; düz "Claude" sözcüğü serbest. Kırmızıysa PR
  birleşmez. **İstisnalar (main yeniden yazılmadı, riskli):** kasa #215 (37fb443) ve kasa #222 (88f6e1c; 29 Kas 23:57,
  iz denetimi birleşmeden hemen önce) squash iletilerinde ortak yazar satırı var.
- Commit kimliği: `git -c user.name=RiosenBeq -c user.email=okanberk16@gmail.com commit …`.

**Canlı, sırlar, taşınabilirlik**
- Uyumluluk her şeyden önce: canlıdaki kasa, Uzaktan (lafpos.laffogato.net) ve site kopmamalı; eski adlar, yollar ve
  değişkenler tanınmaya devam eder. Canlı şubede hiçbir şey plansız kesilmez.
- Sır değerlerini asla yazdırma; yalnız zaman ya da var/yok. Vercel takım kapsamı: `okans-projects-fcf7250e`. Yeni ortam
  değişkenleri Vercel'e "sensitive" olarak EKLENMEZ (28 Kas; kendi sunucumuza taşınabilsin); değer hiçbir dosyaya,
  günlüğe, commit'e ve sohbete yazılmaz.
- **Büyüyecek sistem, taşınabilirlik:** çok şubeli, satılabilir ürüne büyüyecek ve Vercel'den kendi sunucusuna
  taşınabilir. Vercel'e özgü özellikte taşınabilir karşılık düşünülür; ortam değişkenleri ve zamanlanmış işler
  belgelenir; şube, kasa ve sahip kavramları tek işletmeye gömülmez.
- **Site deposu (laffogato):** commit iletisi İngilizce; CI "typecheck + lint + build"; squash, başlıkta "(#N)"; göçü
  uygulama kendisi uygular ama `npm run db:bundle` şarttır (CLAUDE.md › Çalışma Kuralları); `/api/mobile/v1` sözleşmesi
  kırılmaz; canlı müşteri sitesidir: birleşince yayın `vercel ls laffogato` ile beklenir ve yoklanır (ana sayfa, `/menu`,
  `/api/mobile/v1/menu` 200; imzasız `/api/panel/menu` 401).
- **Panel birleştirme betiği:** `bash ~/Downloads/lafmaliyet-ekler/panel-birlestir.sh <PR> <incelenmiş baş SHA> [belge]`
  (CI'ı ve başı denetler, merge commit, yayını bekler, yoklar, günlüğe yazar). Beklenen yoklama: sağlık 200, `pos/gun`
  GET 405, `baglanti` 401, `kurulum` ve `acilis/giris` POST 400, giriş 200, panel sayfaları 307, konsol girişi 200.
- **Canlı günlük:** `vercel logs <url>` kasa satırlarını göstermiyor; Vercel MCP `get_runtime_logs` (proje lafmaliyet,
  takım `okans-projects-fcf7250e`; sorgu ör. "asilpos baglanti", "modpos-gunler") kullanılır.

**Limit, ajanlar, makine**
- **Eşik %95 (sahibin 29 Kas gece talimatı; önceki %99'un yerine):** 5 saatlik ve haftalık kullanım %93'e gelince yeni
  iş başlatılmaz; yarım iş "ARA KAYIT (yarım)" diye commit'lenir ve push'lanır, günlüğe ve bu dosyaya yazılır; %95'te durulur.
- **Otomatik devam (nasıl kurulur):** (1) durmadan önce limitin yenilenme saatini oku; (2) o saatten birkaç dakika sonraya
  tek seferlik zamanlanmış görev kur (uygulamanın zamanlanmış görevleri; ad ör. `asilpos-limit-sonrasi-devam-3`; metin:
  "KALANLAR.md'yi ve DURUM.md'nin son DURUM ÖZETİ'ni oku, §4'ten devam et; DURUM.md'de bu saatten sonra 'DEVAM (aynı
  oturum)' satırı varsa hiçbir şey yapma"); (3) aynı oturum sürüyorsa oturum içi devam da kurulabilir: hangisi önce
  başlarsa DURUM.md'ye "DEVAM" satırını yazar, öbürü çalışmaz; (4) iş sürerken kullanım ölçümü yaklaşık 10 dakikada bir
  yoklanır. Yeni hesapta görevler yeniden kurulur.
- **Ajanlar:** düzey "high"; aynı anda **en çok iki ajan** (29 Kas: dört ajan 25 dakikada 5 saatlik limitin %75'ini
  yedi); ayrı inceleme ajanı yalnız canlıya dokunan büyük işte; küçük PR'ı ana oturum yazar ve okur; gereksiz token
  harcayan iş yapılmaz.
- **Makine yükü (29 Kas 23:41, yük 88, 8 GB):** aynı anda en çok iki ajan yerel derleme ya da test koşar; yerelde yalnız
  değişen dosyaların testleri ve tip denetimi (`NODE_OPTIONS=--max-old-space-size=8192` gerekebilir); tam test, build ve
  e2e CI'da. Yerleşik tarayıcı paylaşılıyor: aynı anda iki ajan tarayıcı kullanmaz.
- Her önemli adımda günlüğe saatli satır.

**Ürün kararları (sahibin; ayrıntı §3)**
- **Kararlar (28 Kas 15:05):** "Bana sorman gereken her kararı sen önerdiğin gibi al." Önerilen seçenek uygulanır ve
  gerekçesiyle günlüğe yazılır. Geri alınamayan işten önce (canlı veri silmek, anahtar döndürmek, alan adı) geri dönüş
  yolu hazırlanır ve sahibe açıkça söylenir; canlı veri silme sahibin ayrıca onayıyla.
- **Şubeler ve site (29 Kas; `docs/planlar/sube-urunleri.md`):** her şubenin menüsü ve fiyatı kendi; laffogato.net web
  menüsü Tuzla'nın; mobil uygulamada iki şube ayrı menü ve fiyatla (konuma göre, elle de seçilir); satılan şubede site ve
  uygulama yok. Online sipariş (gel-al, kurye, kargo) iki şubede, Marina'da yalnız uygulamadan; masa QR siparişi iki
  şubede; garson çağırma kapalı.
- **Ürün adları (29 Kas 23:04):** ModPOS'taki İngilizce adlar kaynakta (laffogato.net) kullanılır; ad boysuz ("Iced
  Americano"), boy varyasyonda; düzgün yazım (büyük harf değil); ModPOS'ta Türkçe olan Türkçe kalır.

## 3. Şu anki durum (30 Kasım 00:14)

**29 Kasım gecesi main'e girenler (ayrıntı YAPILACAKLAR.md › Bitenler ve DURUM.md):**
- Panel: #209 paket servis bağlantıları (PS1, göç 0103); #217 ana işin tasarımı; #218 inceleme uyarısı; #219 renkler ve
  giriş ekranları (sahibin PR'ı); #220 ModPOS geçmişini içe aktarma (göç 0104); #222 Safari bildirim hatası; #224
  sitedeki ad ve ModPOS adları; #225 iz denetimi.
- Kasa: #213 üst şerit etiketi (main'in kırmızısı kapandı); #214 eşlenmemiş KDV kısmı cihazdan eşlenir; #216, #218
  (#217 içinde) sahibin arayüz PR'ları; #219 PS1 kasa payı (anahtar panelden, bağlantı kurulunca platform kendiliğinden
  açılır); #220 kartlar, açık menü, AsilPOS logosu, demo şeridi, Merkez başlığı; #223 sol menüde seçili öğe yalnız ikon
  rengi; #224 iz denetimi. Başka oturumlardan: #215 müşteri ekranı, #221 Yemeksepeti çok restoranlı, #222 telefonda
  uyarı şeridi üst boşluğu.
- Site: #306 S1 panelin menü işareti; #307 panel kalemin adını değiştirir; #308 iz denetimi.

**Canlıda yapılan ve doğrulananlar:**
- #209 sonrası iki kasanın bağlantı sorusunda `uygulanan=guncel=50a31bc12c8a6efc` (Tuzla 18:40Z ve 18:50Z, Marina 18:42Z
  ve 18:44Z); eski kasa `psurum`/`pdurum` göndermiyor (beklenen).
- Tuzla'nın ModPOS geçmişi içe aktarıldı (29 Kas 23:15, ladmin › Ayarlar › ModPOS geçmişi; 143 gün, 9 Tem–28 Kas: 104
  eklendi, 38 gün kasa raporu ve 1 gün föy korundu; ürün ayları zaten vardı; "Geri al" mümkün). Arşiv
  `~/Downloads/lafmaliyet-ekler/modpos-tuzla/` (bütün rapor türleri, panel.gafdigi.com kataloğu; kişisel veri yok).
- Ürün adları uygulandı (30 Kas 00:04): 50 kalem İngilizce ve boysuz; "Cookie Aşkı → Cookie Pie" (düşük güven)
  uygulanmadı; Geri al 30.11.2026 00:04.
- ladmin Hata kaydı "Açık hata yok" (#222 sonrası satır Çözüldü); kalan uyarı "Su faturası girilmedi" (#226 ile gider).
- Tuzla'nın geçişi Yönetim konsolunda 29 Kasım sabahı girilmiş (kasa programı AsilPOS, geçiş günü 29.11; sahip söyledi).

**Bekleyen doğrulamalar (§4 madde 1):** Tuzla kasasının ModPOS dönemini çekmesi (05:00 sonrası ilk tur), kasaların
gecenin güncellemelerini kurması (Tuzla'da gün açıksa "Şimdi güncelle"), Tuzla Trendyol kartının "Kasa aldı" demesi
(kasa #219 kurulunca), kasada İngilizce adlar, lafpos.laffogato.net'te "Düzenle" düğmesi.

**Açık PR'lar ve dallar (00:14):** panel #221 (P1; CI sürüyor), panel #226 (ModPOS ve su kaldırma; birleştirme koşulu
sabah doğrulaması), panel #223 (Yemeksepeti panel payı; başka oturum; main ile çakışıyor, CodeQL kırmızı), site dalı
`menu-name-lang` (yalnız yerelde, büyük İ düzeltmesi), site dalı `earsiv-oauth` (O2 iptal; duruyor), site #297 (eski,
ilgisiz: dokunma). Boş açılmış ağaçlar (iş yok): kasa `fis-yazisi-okunakli`, `uzaktan-sube-kalanlari`,
`yemek-karti-kalanlari`; panel `hedef-kar`, `panel-adi`.

**Kararlar (sahip onayladı ya da "önerdiğin gibi al" dedi):**
- **Kasa menüyü panelden alacak** (29 Kas 14:00): tek kayıt panelde, laffogato.net panelin beslediği yüz; tasarım
  `docs/planlar/kasa-menu-panelden.md`. Eski "tek kaynak site" kararı (menu-yonetimi.md K1) yalnız bu konuda değişti.
- **Tasarımın dört sorusu (29 Kas 17:15):** (1) geçiş **hemen**, ilk şube **Marina**; asıl geçiş adımı kod hazır olunca,
  gün kapalıyken ve yedekle, öncesinde sahibe saat bildirilir; (2) görsel deposu **Cloudflare R2** (site görselleri zaten
  R2'de, aynı hesap); adım gelince sahibe **Claude in Chrome'a yapıştıracağı metin** verilir (kova, yalnız o kovaya yazan
  anahtar, değerleri Vercel'e sahibin kendisi girer; metin anahtarı sohbete yazdırmaz); (3) uygulamada konum izni metni
  ve mağaza sürümü **hemen** (Ş-E5 adımında; gönderim sahibin hesabından); (4) Marina online sipariş ayrıntıları
  **önerildiği gibi** (tasarım §9.3).
- Paket servis: anahtar panelde girilince platform kendiliğinden açılır (kapatmak kasada ve panelde mümkün); Trendyol Go
  Yemek (sahibin "Uber" dediği) ve Yemeksepeti; Migros sürücüsü yok (PS2). Yemeksepeti'nde entegratör (NextGen)
  bilgileri yalnız Vercel `lafpos` ortamında, şubede yalnız POS kimliği (kasa #221).
- **O2 sitenin e-Arşiv OAuth geçişi İPTAL** (29 Kas 18:12, sahip: "site yeni Paraşüt'e geçti"). Risk notu: site main'inde
  Paraşüt OAuth kodu görünmüyor; site hâlâ şifreli girişle bağlanıyorsa 10 Aralık'tan sonra e-Arşiv durabilir (§5'te
  sahibin doğrulaması). Dal `earsiv-oauth` (ara kayıt 2810c125) silinmedi.
- ModPOS: geçmiş veri ve `modpos-gunler` ucu kalır; canlı bağlantı ve su fiyatı hesabı kalkar (#226); tablo silme ayrı,
  yedekten sonra ve sahibin onayıyla.
- Uygulamanın (lafmobil) menüsü panelde güncellenince kendiliğinden güncellenir; web ve uygulama menüsü tek kayıt.
- Uzaktan'da kasa ürününün adı, fiyatı, KDV'si ve kaldırılması yalnız sahibin. Yemek kartları iki şubede telefondan.
- Sahibe yazarken adlar açık: laffogato.net (web sitesi ve uygulama), lafpos.laffogato.net (AsilPOS Uzaktan), ladmin
  (panel), AsilPOS (kasa).

**Panelden (ladmin) ürün yönetimi bugün:**

| İşlem | Tuzla | Marina | Satılan şube |
| --- | --- | --- | --- |
| Yeni ürün | Yeni ürün › "Sitede de satılsın" (siteye, uygulamaya, Tuzla kasasına) | Yok (kasadan ya da telefondan); ana iş P3 | Yok; Ş-E8 |
| Fiyat | Siteye bağlı üründe kasaya ~1 dk | Fiyatlar › Şube fiyatı | Yok |
| Sitedeki ad | Ürün kartı › Site menüsü › "Sitedeki adı"; toplu: Site menüsü › ModPOS adları (#224) | Aynı kalem | Yok |
| Kategori, menüden kaldır | Yok: S4, S5'in kategori payı, P10 | Yok | Yok |
| Var olan ürünü sitede açmak | Ürün kartı › "Sitede aç ve bağla" (#210) | Yok | Yok |

## 4. Görev listesi (30 Kasım 00:14; sıralı)

Her madde: **kimlik**, depo(lar), ne bitince biter (kabul), bağımlılık, kim. Kimlikler: `P…/K…/S…` ana işin PR'ları
(`docs/planlar/kasa-menu-panelden.md` §11.1); `Ş-…` `docs/planlar/sube-urunleri.md`'nin eksikleri; `M-…`
`docs/planlar/menu-yonetimi.md` §12. Eski kasa iş kimlikleri ana işin K-PR'larıyla karışmasın diye parantezle yazılır
("K8 (gün silme)"). Kurallar §2: ajan PR'ı hazırlar ve CI yeşilde durur, BİRLEŞTİRMEZ; birleştirme sırayla.

### Sıra 1: sabah doğrulaması ve ModPOS kaldırma

1. **D1 Sabah doğrulaması** (panel, kasa; salt okur). Kabul: Vercel MCP `get_runtime_logs` (lafmaliyet, sorgu
   "modpos-gunler") 05:00 sonrası Tuzla isteği 200 ve günlerle döner; kasada Yönetim › Site ve lafmaliyet (Entegrasyon) ›
   ModPOS dönemi 143 gün; Uzaktan Raporlar'da Tuzla için Temmuz–Kasım görünür (sahibin isteği); ladmin ay rakamları
   değişmedi (içe aktarılan günler ciro hesabına girmez). Aynı turda: kasalar #213–#224'ü kurdu mu (kanal derleme
   numarası, kasanın sürümü); Tuzla Trendyol kartı "Kasa aldı" (kurulmadıysa kasada "Şimdi güncelle"); bağlantı özeti
   hâlâ `50a31bc12c8a6efc`; kasada adlar İngilizce; lafpos.laffogato.net › Menü'de "Düzenle" açık. Bağımlılık: yok.
   Kim: ana oturum (05:41 oturum içi görev; çalışmadıysa ilk iş), kasada bakılacakları sahip.
2. **MK1 ModPOS canlı bağlantısı ve su fiyatı hesabının kaldırılması** (panel #226, dal `modpos-kaldir`, baş 3b7f6421;
   göç yok; plan `docs/planlar/modpos-kaldirma.md`). Kabul: D1 temiz; CI yeşil; fark okundu (geçmiş ve `modpos-gunler`
   dokunulmadı); birleşti, yoklama temiz, "Su faturası girilmedi" uyarısı kalktı. Sonra sahip Vercel'den `MODPOS_*`
   değişkenlerini siler (§5). Bağımlılık: D1. Kim: ana oturum birleştirir.

### Sıra 2: açık PR'ların bitirilmesi

3. **P1 Satış kalemi veri modeli** (panel #221, dal `satis-kalemi-veri-modeli`, baş d12da647; göç 0105 şema + 0106 geri
   doldurma). Kabul: main alınmış, CI yeşil, çakışma çözümü okundu, göç canlı kopyada (`lm_p1_prova`) geri alınan
   işlemle denendi, ekran çıktıları aynı; birleşti ve yoklandı. #226 önce girerse yeniden main alınır. Kim: ajan (açık),
   ana oturum birleştirir.
4. **YS1 Yemeksepeti çok restoranlı, panel payı** (panel #223, dal `yemeksepeti-plugin`; kasa payı #221 birleşti).
   Başka oturumun işi: o oturum sürüyorsa dokunulmaz. Kabul: main alınmış, CodeQL kırmızısı okunmuş ve giderilmiş, CI
   yeşil, birleşti. Sonra sahip: entegratör bilgileri gelince Vercel `lafpos`'a `YEMEKSEPETI_*` ve Delivery Hero talebi
   (§5). Kim: o oturum; yoksa ana oturum.
5. **AD1 Sitede İngilizce adlarda büyük İ** (site, dal `menu-name-lang`; yalnız yerelde, izlenmeyen
   `src/components/laffogato/name-lang.ts`; PR yok). Sayfa `lang="tr"` ve adlar CSS ile büyük harf olduğu için
   "Americano" "AMERİCANO" görünüyor. Kabul: ad öğesine `lang` (Türkçe harf yoksa `en`) verilir; "AMERICANO" doğru,
   "TÜRK KAHVESİ" bozulmaz; test; site PR'ı CI yeşil, birleşti ve yoklandı. Kim: ajan ya da ana oturum.
6. **TM1 Panel temasının kalanı** (panel; sahibin #219'unun devamı). Kabul: `src/server/mcp/http.ts` sayfasındaki sabit
   yeşil (`#006241`) ve öteki sabit yeşiller AsilPOS renk değişkenlerine geçti; `docs/KOYU-TEMA.md`'nin eski değerleri
   güncel. Kim: ana oturum (küçük).
7. **AY1 Açılış ekranı ve uygulama simgesi** (kasa). Kasa ve Uzaktan aynı `index.html`'i kullandığı için ikisinde de
   LAf; Uzaktan'da AsilPOS olmalı. Kabul: ayrı derleme modu (ya da ayrı giriş sayfası) ile Uzaktan'ın açılış ekranı,
   simgesi ve manifest'i AsilPOS, kasanınki değişmez; e2e yeşil. Kim: ajan.

### Sıra 3: ana iş, kasa menüyü panelden alır (`docs/planlar/kasa-menu-panelden.md` §11.2 sırasıyla)

Biten: S1 (site #306). S5'in ad payı site #307 ile, P10'un ad payı panel #224 ile bitti. Kabul ölçütleri ve geri alma
§11.1 tablosunda; her biri ayrı PR, aynı anda en çok iki ajan.

8. **K1** kasa: `products.site_menu_id`, `ext_rev`, `ext_removed_at`; siteyle eşleşme `site_menu_id` ile (§11.3).
   Bağımlılık: yok. Kim: ajan.
9. **S2** site: panel okumasına `taxRatePct`, `image`, `desc`, `allergens`, `tags`. Bağımlılık: yok.
10. **P2** panel: menü ucu `GET /api/panel/pos/menu`, işaret, kip ayarı, bağlantı yanıtında `menu`. Bağımlılık: P1.
11. **K2** kasa: panel menü eşitlemesi, `karma` kipi, durum kartı. Bağımlılık: K1, P2.
12. **P3** panel: "Hangi şubede satılacak" (Ş-E4); `karma` seçilebilir. Bağımlılık: P2. Bundan sonra Marina'ya ürün
    panelden eklenir.
13. **P4** panel: işaret taşıyıcıları (siteye ve Uzaktan'a). Bağımlılık: P2, S1.
14. **K3** kasa (+ `api/`): tetik A ve B. Bağımlılık: K2, S1.
15. **S3** site: Ş-E3 `listed` (kalemin şubeleri kalıcı). Bağımlılık: yok (sırası burada).
16. **P5** panel: siteyle şube üyeliği, Marina için müşteri menüsü. Bağımlılık: P3, S3.
17. **K4** kasa: geçiş kuru çalıştırma raporu, yeniden etiketleme, yedek, geri dönüş. Bağımlılık: K2.
18. **P6** panel: geçiş ekranı (Şube ayarları › Menünün kaynağı), rapor ucu. Bağımlılık: K4, S2, S3, P5.
19. **GEÇİŞ Marina, sonra Tuzla** (kod değil; tasarım §5). Kabul: bir hafta fiyat ve ürün farkı sıfır, online sipariş
    ve Tükendi çalışıyor. Bağımlılık: P6, K4 kurulu. Kim: ana oturum; gün kapalıyken, yedekle, öncesinde sahibe saat.
20. **P7** panel: Uzaktan ucu `POST /api/asilpos/uzaktan/menu` (yeni anahtar; sahip iki Vercel projesine girer).
    Bağımlılık: P3.
21. **K5** kasa (Uzaktan): Menü sekmesi panele yazar (Ş-E11'in telefon kolu; M-D1, M-D2; açılış verisinde şube kimliği).
    Bağımlılık: P7, K3.
22. **P8** panel: görsel deposu (R2), ürün kartında fotoğraf. **Bu adım gelince sahibe Claude in Chrome metni verilir**
    (Cloudflare'de kova, yalnız o kovaya yazan anahtar, Vercel'e ad listesiyle). Bağımlılık: P2.
23. **K6** kasa (+ Uzaktan): görselin küçük kopyası, Uzaktan'da Ürün ekle ve Düzenle'de fotoğraf (Ş-E10; tasarım R7).
    Bağımlılık: P8, K5.
24. **P9** panel: kasa bildirimi ucu, "Kasadan gelen ürünler". Bağımlılık: P3, P5.
25. **K7** kasa: kasada eklenen ürün panele (Ş-E11'in kasa kolu). Bağımlılık: K2, P9.
26. **Araya (geçişi beklemez):** **S4** site M-C1 (`archivedAt`, Kaldırılanlar); **S5'in kalanı** site yazımında
    `categoryKey`; **P10'un kalanı** panel M-C2 menüden kaldır / geri koy ve M-E1 kategori (P1, S4 sonrası; tek şubeden
    kaldırma P5 sonrası); **K8 (tasarım)** kasa M-C3 (kaldırılan ürün satış ekranından çıkar, Tuzla'da Tükendi notu),
    "Menüyü yenile", ürün satırından panel kartına derin bağlantı (M-A4'ün kalanı; K2 sonrası).
27. **En son:** **S6** site `bootstrap.branches`, `tables/{code}.branch`; **Ş-E5** uygulamada şube ayrımı ve konum
    (RiosenBeq/lafmobil; konum izni metni hazırlanır, mağaza sürümü sahibin hesabından); **Ş-E7** Marina masa QR
    siparişi (S3 ile); **S7 / Ş-E12** Marina'da online sipariş (önerilen ayrıntılarla).

### Sıra 4: ana işin dışındaki kalanlar (doğrulandı: main'de yok)

28. **Ş-E6 Garson çağırma kapalı** (panel, kasa). Panelde Tuzla ve Marina'nın "Garson çağır" özelliği kapalı (Şube
    ayarları; veri, kod değil); kasada özellik kapalıyken masa çağrısı zili ve şeridi görünmez (`src/components/SiteInbox.tsx`).
    Sitedeki anahtar sahipte (§5). Kim: ana oturum (panel ayarı), ajan (kasa).
29. **M-A2** kasada ve Uzaktan'da kullanıcıya görünen "lafmaliyet"/"ladmin" yerine "Asil yönetim paneli" (ör.
    `src/components/admin/sections.ts`, `src/pages/admin/IntegrationAdmin.tsx`, `src/lib/faq.ts`; ortam değişkeni adları
    değişmez); **M-A3** panelin adı ve derin bağlantı (dal `panel-adi` boş). Kim: ajan.
30. **Y1 Yemek kartının kalanları** (kasa; #210 ve #214'ün incelemesi): "Yazarkasadan geçmeyen" göstergesine yemek
    kartı satırı; ödeme türü kimliği olmadan gelen isteğe 400; eski metinler (`src/lib/faq.ts`, `docs/04-YAZARKASA.md`
    §9.3, bahşiş metni, "Başka yoldan aldım"); bölünmüş ödeme testi; operatör nosu bilinmeyen POS yemek kartının
    operatörsüz gitmesi (#214'te canlı davranış değiştirilmedi). Ağaç `kasa-yemek-karti-kalan` boş.
31. **U2 Uzaktan şube seçiminin kalanları** (kasa; #209'un incelemesi): özet düşünce ekran kilitlenmesin, "Tümü"nün
    açılış verisi, hedefsiz komutun iletisi, sorgu anahtarı şube başına, hızlı geçişte yarış, yeniden kurulan kasanın
    çift sayılması, Upstash komut sayısı. Ağaç `kasa-uzaktan-sube-kalan` boş.
32. **K8 (gün silme) Patron geçmiş (deneme) günü siler** (kasa + panel): işaretle, fiziksel silme yok; yalnız patron;
    denetim kaydı; mali fişli gün silinmez; panelde karşılığı.
33. **W1 Uyarı sesleri yalnız bilgisayarın hoparlöründen** (kasa): Kasa bilgisayarı modu'na öğe; bekçi varsayılan
    çıkışı dakikada bir denetler; geri alınabilir. **W2** duvar kâğıdı: sahip modu açar (§5), "Uygulanamadı" derse düzeltilir.
34. **F1 Fiş yazıcısı kâğıtları daha kalın ve okunaklı** (kasa `server/lib/escpos.ts`; müşteri ve işyeri nüshası,
    adisyon, gün sonu; yazarkasanın mali fişi kapsam dışı). Ağaç `kasa-fis-yazisi` boş.
35. **PS1'in telefon kolu** (kasa): paket servis bağlantıları Uzaktan'dan da girilebilsin. **PS2** Migros Yemek sürücüsü
    ve bir iki yaygın platform (API başvurusu sahibin); ayrı Uber Eats yazılmaz.
36. **Uzaktan'da gün sonu toplu kapatma** (kasa): Uzaktan açık adisyon varken gün sonunu reddediyor; #207'nin "Hepsini
    kapat"ı Uzaktan'a taşınır.
37. **L3 Ay sonu tahmini kalanı** (panel): PR-3 hedef kâr (dal `hedef-kar` boş), PR-4 uyarılar (dal `ay-sonu-uyari`);
    "Kalan N günün cirosu" etiketi düzeltilir.
38. **O1a** güncelleme Yönetim konsolundan gönderilir; **O1b** konsolun tasarımı AsilPOS'la birebir (kasa `DESIGN.md`);
    yeni cihaz e-postasında adresin adı; "Oturumlar" (panel).
39. **L5** Özel günler bölümünü kaldır (önce Kasa raporu'na taşı); **L6** CI ve kod sağlığı (saate bağlı test kalmasın);
    **L7** dönem kapanışı; **L8** taşıma paketi ve anahtarlar (`AUTH_SECRET` aynı değerle taşınır, yoksa platform
    anahtarları yeniden girilir); **L9** basitleştirme; **L10** ay bazlı ayarlar (gündüz, canlı kopyada prova); **L11**
    ürün görselleri (P8 ile birleşir); **L12** eski adları kaldıran daraltma göçü (en erken 4 Aralık).
40. **Ş-E8** satılan (sitesiz) şube: her şube yalnız kendi ürününü görür, kurulum (ana işin yolu; tasarım §10, KM-21);
    **Ş-E9** satılan şubede "site" ve "uygulama" öğeleri görünmez (panel, kasa, Uzaktan, belgeler).
41. **S2 (sihirbaz)** yeni şube kurulumu konsoldan, yazılıma dokunmadan ("saha satış" rolü, saha rehberi); **G1** hız
    ölçümü ve en yavaş üç yer; **G2** güvenlik turu (paylaşılan kasa anahtarı, şube başına bulut anahtarı, iki adımlı
    doğrulama, herkese açık depolar); **B1** bağlantısız kısımların envanteri; **O3** asil-platform
    (`okanberk-dev/posyazilim`).
42. **Kasanın eski işleri:** **K2b** erişilebilirlik denetimi (açık temada turuncu ikon 3,1:1 sınırda), **K2c** ekran
    ekran estetik, **K4 (hata kaydı)** kasaya hata kaydı, **K5 (kurulum)** elektrik kesilirse kendini onaran kurulum.
    Eski "K6 ürün görselleri" ana işin P8/K6'sına katıldı.
43. **D0 Belgeler:** her PR kendi belgesini günceller; bu dosya, YAPILACAKLAR.md, kasada `docs/KALANLAR.md`.

### Sıra 5: ModPOS'un son adımı

44. **MK3 ModPOS tablo ve ayar silme (Aşama 3)** (panel; ayrı PR, göçlü). Aday: `integration_state`'in `modpos*` ve
    `modpos.kira*` satırları, `settings` › `suBirimLTOverride`. `modpos_cash_sheets`, `modpos_import_days`,
    `modpos_imports` kasanın ModPOS dönemi ve eski aylar okudukça KALIR. Kabul: tam yedek alındı, sahip onayladı, göç
    canlı kopyada denendi. Bağımlılık: MK1 birleşmiş ve bir süre sorunsuz. Kim: ana oturum, sahibin onayıyla.

## 5. Sahibin yapacakları (son raporda da hatırlat)

- **Trendyol Go Yemek anahtarları:** ladmin › Şube ayarları › Tuzla › Paket servis bağlantıları'na girmek. Kasa
  güncellenince (Tuzla'da gün açıkken kurulmadıysa "Şimdi güncelle") en geç 10 dakikada ya da "Panelden şimdi al" ile
  alır; bağlantı geçerse platform açılır, geçmezse nedeni kartta yazar.
- **Tuzla'da KDV kısmı:** kasa güncellenince AsilPOS › Yönetim › Yazarkasa POS › "Cihazın bildirdiği kısımlar"a bakmak;
  %20'li kısım yoksa Token yetkili servisine tanımlatmak (tanımlanınca kendiliğinden eşlenir).
- **ModPOS kaldırıldıktan sonra (panel #226):** Vercel'den `MODPOS_API_KEY`, `MODPOS_API_KEY_*`, `MODPOS_SYNC_FROM`,
  `MODPOS_API_URL`, `MODPOS_SUBELER` silmek; isterseniz Gafdigi'deki API anahtarını iptal ettirmek. Tablo silme (MK3) için
  ayrıca onay.
- **Vercel'de eski Trendyol değişkenleri:** kasanın Paket servis ekranı Tuzla'da "Kaynak: Asil yönetim paneli"
  gösterince Vercel `lafpos` projesindeki `TRENDYOL_<ŞUBE>_*` değişkenleri silinebilir.
- **Yemeksepeti:** entegratör (NextGen) bilgileri gelince Vercel `lafpos` › Production'a `YEMEKSEPETI_MW_URL`,
  `YEMEKSEPETI_USERNAME`, `YEMEKSEPETI_PASSWORD`, `YEMEKSEPETI_PLUGIN_SECRET`; panel #223 birleşince Paket servis
  bağlantıları'nda POS kimliği üretip Delivery Hero talebini göndermek.
- **"Cookie Aşkı" adı:** "Cookie Pie" mı, başka bir ad mı (ladmin › Ürünler › Site menüsü › ModPOS adları'ndan tek satır).
- **Sitenin e-Arşiv'i:** 10 Aralık'tan önce laffogato.net'ten bir fatura kesilip e-Arşiv'in yeni Paraşüt'e gerçekten
  gittiğinin görülmesi (site kodunda OAuth görünmüyor; gitmiyorsa O2 dal `earsiv-oauth`'tan sürer).
- **Cloudflare görsel deposu:** ana işin P8 adımı gelince size Claude in Chrome'a yapıştıracağınız metin verilecek; kova
  ve anahtarı siz açar, değerleri Vercel'e siz girersiniz.
- **`ANTHROPIC_API_KEY` depo sırrı:** panelde "Claude ile PR incelemesi" çalışmıyor (anahtar geçersiz ya da bakiyesiz):
  GitHub › Settings › Secrets and variables › Actions'tan yenilemek (birleştirmeyi engellemez).
- **Garson çağırma:** laffogato.net/admin › Mobil › Ayarlar › "Masadan garson çağırma açık" anahtarını kapatmak.
- **"Java" ürünü** (hâlâ geçerliyse): panelde şube seçimi Tümü ya da Tuzla iken ürünün kartı › Site menüsü › "Sitede aç
  ve bağla"; düğme çıkmazsa yerindeki cümleyi iletmek (29 Kas 16:18'de sitede "java" kalemi yoktu).
- **Kasa bilgisayarı modu:** Tuzla'da Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu'nu açmak (duvar kâğıdı, güç);
  "Uygulanamadı" derse nedenini iletmek.
- **Yemek kartı:** kasalar güncellenince Yazarkasa POS'ta "Yemek kartları cihazda" bölümüne bakmak; ilk telefon yemek
  kartı satışında cihazda kart ekranı açılmamalı.
- **Telefonda (Uzaktan):** işlem göndermeden önce şube seçilir; "Tümü"de işlem gönderilmez. Marina'ya ürün şimdilik
  kasadan ya da telefondan (panelden ana işin P3'ünden sonra).
- Migros Yemek ve öteki platformlar için API başvurusu. GitHub'da depoları gizli yapmak ve main için koruma kuralları;
  asıl yönetici hesabında iki adımlı doğrulama; panelde kullanılmayan `PARASUT_USERNAME/PASSWORD` (sitedekiler SİLİNMEZ).

## 6. Sahibin istekleri ve karşılıkları (27–30 Kasım; hiçbiri kaybolmasın)

Durum: BİTTİ (main'de), SÜRÜYOR (PR ya da dal açık), SIRADA (§4'teki madde), İPTAL (sahibin kararı). Yeni istek gelince
buraya satır eklenir.

| # | İstek (sahibin sözünün özü) | Durum | Nerede |
| --- | --- | --- | --- |
| 1 | Tuzla kasası siteyle eşitlenmiyor (403) | BİTTİ | Sitenin kasa şubeleri ayarı `marina,tuzla` |
| 2 | Seçili menü satırı üstüne gelince kayboluyor | BİTTİ | kasa #206 |
| 3 | Yemek kartları telefondan; sonradan POS'a kolay geçiş | BİTTİ; kalanları SIRADA | kasa #210; §4 Y1 |
| 4 | Gün sonunda "açık adisyon var": hepsini kapat | BİTTİ; Uzaktan'a taşınması SIRADA | kasa #207; §4 madde 36 |
| 5 | Gün sonu penceresinden harcama ve teslim | BİTTİ | kasa #204 |
| 6 | lafpos.laffogato.net açılış ekranı estetik olsun | BİTTİ; uygulama simgesi SIRADA | kasa #205, #218; §4 AY1 |
| 7 | lafpos.laffogato.net'te şube seçimi ve "Tümü" | BİTTİ; kalanları SIRADA | kasa #209; §4 U2 |
| 8 | Telefondan ürün ekle, çıkar, fiyat; kasayla hemen eşitlensin | Kasa ürünü BİTTİ; panele yazma SIRADA | kasa #208; §4 P7, K5 |
| 9 | Panelden ürün ve fiyat ekle, çıkar; kasada anlık | Ekleme, fiyat ve ad BİTTİ (Tuzla); kaldırma, kategori, Marina SIRADA | site #304, #305, #307; panel #204, #210, #224; kasa #211; §4 P3, S4, P10 |
| 10 | "lafmaliyet" yazan yerler "Asil yönetim paneli" olsun | SIRADA | §4 M-A2, M-A3 |
| 11 | Patron geçmiş (deneme) günü silebilsin | SIRADA | §4 K8 (gün silme) |
| 12 | Uyarı sesleri yalnız bilgisayarın hoparlöründen | SIRADA | §4 W1 |
| 13 | Windows duvar kâğıdı değişmiyor | Sahipte (modu açacak) | §4 W2, §5 |
| 14 | Fiş yazısı daha kalın ve güzel | SIRADA | §4 F1 |
| 15 | Tuzla 29 Kasım'da gerçek kullanıma geçsin | BİTTİ (kasada "Denemeyi bitir", konsolda geçiş günü 29.11) | §3 |
| 16 | Paket servis anahtarları ladmin'den girilsin, kasaya kendiliğinden gitsin, girilince etkinleşsin | BİTTİ; telefon kolu SIRADA | panel #209, kasa #219; §5; §4 madde 35 |
| 17 | Migros Yemek ve yaygın bir iki platform daha | SIRADA | §4 PS2 |
| 18 | Paket servis siparişinde sesli uyarı | BİTTİ (kasada var) | kasa `src/components/PlatformInbox.tsx` |
| 19 | Sistem hızlı ve güvenli olsun | SIRADA | §4 G1, G2 |
| 20 | Bağlantılı olmayan kısımları hallet | Plan BİTTİ; uygulama SIRADA | §4 B1 ve ana iş |
| 21 | Yeni şube kurulumu yazılıma dokunmadan, saha satış elemanı yapabilsin | SIRADA | §4 S2 (sihirbaz) |
| 22 | Satılan şubelerde site ve uygulama yok | Kurulum BİTTİ (panel #212); ekranlar SIRADA | §4 Ş-E9 |
| 23 | Güncellemeler Yönetim konsolundan; konsol AsilPOS'la birebir | SIRADA | §4 O1a, O1b |
| 24 | Ay sonu kâr tahmini ve başabaş | Motor ve kart BİTTİ; hedef kâr ve uyarılar SIRADA | panel #198, #200; §4 L3 |
| 25 | Mutabakat kalksın; ModPOS kalıntıları görünmesin | BİTTİ | panel #193, #197 |
| 26 | Marina ayrı, Tuzla ayrı ürün; müşteri bulunduğu şubeninkini görsün (yalnız uygulamada); masa QR Marina'ya da | SIRADA (ana iş) | §4 P3, S3, P5, Ş-E5, Ş-E7 |
| 27 | Garson çağırma iki şubede kapansın | Sahipte (site anahtarı); panel ve kasa payı SIRADA | §5; §4 Ş-E6 |
| 28 | Telefondan eklenen ürüne fotoğraf | SIRADA | §4 P8, K6 |
| 29 | Telefondan ve kasadan eklenen ürün ladmin'de de görünsün, şubenin bağlı olduğu her yere gitsin | SIRADA | §4 K5, P9, K7 |
| 30 | Kasa menüyü her zaman ladmin'den alsın | SIRADA (ana iş; tasarım BİTTİ, S1 BİTTİ, P1 SÜRÜYOR) | panel #217, site #306, panel #221; §4 Sıra 3 |
| 31 | Mobil uygulamanın menüsü ladmin'de güncellenince kendiliğinden güncellensin | Fiyat, yeni ürün, ad BİTTİ; kategori, kaldırma, şube SIRADA | §4 S4, P10, S3 |
| 32 | ladmin'de önceden eklenmiş ürün ("Java") kasada görünmüyor | Düğme BİTTİ; sahibin denemesi bekleniyor | panel #210; §5 |
| 33 | lafpos.laffogato.net'te "Düzenle" düğmesi kapalı | Doğrulanacak (kasa #208 kurulunca) | §4 D1 |
| 34 | Sitenin e-Arşiv'i (10 Aralık) | İPTAL ("site yeni Paraşüt'e geçti"); doğrulama sahipte | §3; §5 |
| 35 | Başka oturumda ve hesapta devam için başlangıç metni | BİTTİ | §0 |
| 36 | Sahibe yazarken adlar açık yazılsın | Kural | §3 Kararlar |
| 37 | Trendyol anahtarlarını ekran görüntüsüyle verdi, "otomatik gir" | Girilmedi (oturum sır girmez); ekran yayında, sahip girer | §5 |
| 38 | Depolardaki belgeler güncellensin | Her PR'da | §4 D0 |
| 39 | Limit yenilenince iş kendiliğinden sürsün | Kural; nasıl kurulur §2 | §0, §2 |
| 40 | ladmin'de düzenlenen ürün AsilPOS'a yansısın | Fiyat ve ad BİTTİ; kategori ve kaldırma SIRADA | panel #224; §4 madde 26 |
| 41 | Platform anahtarı girilir girilmez etkinleşsin | BİTTİ | kasa #219 |
| 42 | Gel-al, kurye ve kargo Marina'da da | SIRADA | §4 S7 / Ş-E12 |
| 43 | Marina'nın ürünleri yalnız uygulamada; uygulamada şube ayrımı ve konuma göre menü | SIRADA | §4 Ş-E5 |
| 44 | Limit eşiği | Kural: %95 (29 Kas gece; önce %98, sonra %99) | §2 |
| 45 | Oturumu analiz et, bu dosyayı düzenle, devam metni ver (29 Kas 15:30) | BİTTİ | panel #216 |
| 46 | Kırmızıları düzelt, yeşil yap, main'e gönder; başka hata görürsen onu da çöz | BİTTİ | kasa #213, panel #218 |
| 47 | Tuzla'da "%20 KDV kısmı eşlenmemiş" hatası | BİTTİ; cihazdaki kısma sahip bakacak | kasa #214; §5 |
| 48 | Sahibin PR'larını kurala (kimlik, iz yok) uydurup birleştir | BİTTİ | panel #219; kasa #216, #218 (#217 içinde) |
| 49 | ModPOS'tan bütün verileri, ürünleri detaylı çek ve işle; panel.gafdigi.com'dan da al | BİTTİ (arşiv ve içe aktarma; 143 gün) | panel #220; `lafmaliyet-ekler/modpos-tuzla/` |
| 50 | Her ürün, satış ve veri POS sistemimize bağlı olsun | BİTTİ (ürün ayları ladmin ürünlerine bağlı) | panel #220 |
| 51 | Aktarılan geçmiş ladmin'e, kasaya ve Uzaktan'a yansısın (Tuzla geçmişi Uzaktan'da da görünsün) | Doğrulanacak (sabah) | §4 D1 |
| 52 | Aktarımdan sonra ModPOS'u sistemden kaldır | SÜRÜYOR (canlı bağlantı); tablo silme SIRADA | panel #226; §4 MK1, MK3 |
| 53 | Su fiyatı hesabını kaldır | SÜRÜYOR | panel #226 |
| 54 | Ürün adları İngilizce (ModPOS'taki gibi), boysuz; sitede ve uygulamada da | BİTTİ (50 kalem); büyük İ SÜRÜYOR; "Cookie Aşkı" sahipte | site #307, panel #224; §4 AD1; §5 |
| 55 | Uzaktan'da kart tasarımı Raporlar'daki gibi; açık temada açık sol menü | BİTTİ | kasa #220 |
| 56 | Demo şeridi ve Merkez başlığı estetik; logo AsilPOS | BİTTİ; açılış ekranı ve simge SIRADA | kasa #220; §4 AY1 |
| 57 | Sol menüde seçili öğe yalnız ikon rengiyle | BİTTİ | kasa #223 |
| 58 | ladmin'deki hata uyarılarını kapat | BİTTİ ("Açık hata yok"); su uyarısı #226 ile | panel #222 |
| 59 | Commit ve PR'larda iz kalmasın; hepsini tek tek kontrol et | BİTTİ (iz denetimi CI); istisnalar kasa #215, #222 | panel #225, kasa #224, site #308; §2 |
| 60 | Eşik %95; limit yenilenince otomatik devam | Kural | §2 |
| 61 | Başka oturumlarla çakışma olmasın | Kural | §2 |
| 62 | Bu gece 22:00–03:00'ü bekleme | O geceye özgü izin; kural duruyor | §2 |
| 63 | Geçiş hemen, ilk şube Marina; görsel deposu Cloudflare; uygulama hemen; Marina online sipariş önerildiği gibi | Karar; SIRADA (ana iş) | §3; §4 Sıra 3 |
| 64 | Cloudflare adımı gelince Claude in Chrome metni | SIRADA | §4 P8; §5 |
| 65 | Ajanlar "high"; gereksiz token harcama, işi en iyi şekilde yap | Kural | §2 |
| 66 | Geri kalanları kontrol et, limit bitince göreve koy, sıraya koy; düzgün ve planlı git | BİTTİ (bu dosya, 30 Kas 00:14) | §4 |
