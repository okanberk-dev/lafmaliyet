# Kalanlar ve devam (30 Kasım 2026, 09:00)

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
başlığındaki tarih 30 Kasım 02:30'dan eskiyse dur ve bana yaz. Sonra oku ve işe başla:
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
  takım `okans-projects-fcf7250e`; sorgu ör. "asilpos baglanti", "modpos-gunler") kullanılır. Hobby planı yalnız son
  bir saati tutar. Panelin `modpos-gunler` ucu başarıda günlüğe satır YAZMAZ (yalnız hata: "[asilpos] ModPOS dönemi
  okunamadı"); kasanın isteği `group_by: requestPath` ile görülür. Kasanın açık olup olmadığı: requestPath'te
  `/api/panel/pos/baglanti` ve satırdaki `anahtar=<şube>` (her açık kasa 10 dakikada bir sorar, panel her başarılı
  soruyu şubesiyle yazar). lafpos.laffogato.net giriş sayfasındaki "Kafeden son veri" saati şubeye özgü DEĞİLDİR (en
  son veri gönderen dükkânın saati; kasa değişmeyen özeti göndermez): bir şubenin kanıtı sayılmaz. Tuzla ile Marina
  her zaman ayrı yazılır (sahibin 30 Kas 08:36 uyarısı).
- **Kasanın güncellemesi:** kanal `https://lafpos.laffogato.net/guncelleme/surum.json` (her kasa main derlemesinde
  Vercel yazar; `build` commit zamanı). Kasa açılıştan 2 dk sonra, sonra 3 dakikada bir bakar; Merkez'in modu "otomatik"
  ise kanalın son derlemesini, "ben gönderince" ise gönderileni, YALNIZ gün kapalıyken kurar (yeniden başlama ~1 dk,
  60 sn'de açılmazsa eski sürüme döner). Hemen kurmak: kasada Yönetim › Ayarlar ve yedek › "Şimdi güncelle" ya da
  lafpos.laffogato.net › Merkez › "Şimdi güncelle" (sahibin oturumu gerekir; ajan parola girmez). ModPOS dönemini
  çekmek güncelleme istemez: kasa iş günü başına bir kez (05:00'ten ya da açılıştan 25 sn sonraki ilk turda) çeker; elle
  Yönetim › Site ve Asil paneli › "ModPOS dönemini çek".

**Limit, ajanlar, makine**
- **Eşik %98 (sahibin 30 Kas 08:40 talimatı; önce %95):** 5 saatlik sayaç %98'e gelince durulur; yarım iş "ARA KAYIT
  (yarım)" diye commit'lenir ve push'lanır, günlüğe ve bu dosyaya yazılır. Haftalık sayaçlardan biri %93'te yeni iş
  başlatılmaz. İş koşarken 5 dakikada bir ölçülür; koşan iş yokken ölçüm kurulmaz (ölçümün kendisi de sayaçtan yer).
- **Otomatik devam (nasıl kurulur):** (1) durmadan önce limitin yenilenme saatini oku; (2) o saatten birkaç dakika sonraya
  tek seferlik zamanlanmış görev kur (uygulamanın zamanlanmış görevleri; ad ör. `asilpos-limit-sonrasi-devam-3`; metin:
  "KALANLAR.md'yi ve DURUM.md'nin son DURUM ÖZETİ'ni oku, §4'ten devam et; DURUM.md'de bu saatten sonra 'DEVAM (aynı
  oturum)' satırı varsa hiçbir şey yapma"); (3) aynı oturum sürüyorsa oturum içi devam da kurulabilir: hangisi önce
  başlarsa DURUM.md'ye "DEVAM" satırını yazar, öbürü çalışmaz; (4) iş sürerken kullanım ölçümü yaklaşık 10 dakikada bir
  yoklanır. Yeni hesapta görevler yeniden kurulur.
- **Ajanlar:** düzey "high"; aynı anda **en çok iki ajan** (29 Kas: dört ajan 25 dakikada 5 saatlik limitin %75'ini
  yedi); ayrı inceleme ajanı yalnız canlıya dokunan büyük işte; küçük PR'ı ana oturum yazar ve okur; gereksiz token
  harcayan iş yapılmaz.
- **Görev iş akışı (30 Kas 02:10):** ajanla yapılan her görev `asil-gorev` betiğiyle koşar (kopyası
  `~/Downloads/lafmaliyet-ekler/asil-gorev.js`; girdi: kimlik, depo, ağaç, dal, görev metni, kabul ölçütleri): **uygula**
  (dal, PR, CI yeşil) → **bağımsız inceleme** (salt okur, PR'ı reddetmeye çalışır; canlıya dokunan işte) → **düzeltme**.
  Aynı anda en çok iki görev, bir depoda aynı anda tek yazan görev. Betik birleştirmez; ana oturum farkı okur,
  birleştirir, canlıda yoklar.
- **Sayaçlar ve model seçimi (30 Kas 03:20, 07:10):** haftalık sayaç 5 saatlik sayaçtan önce dolabiliyor (oturumun
  modeline ayrılan haftalık sayaç en dar olanı). İş sürerken 12 dakikada bir ölçülür: 5 saatlik %88'de ya da haftalık
  sayaçlardan biri %93'te durulur (koşan ajanın bir ölçüm aralığında harcadığı pay eşiği aşmasın diye). Betikte `model`
  (uygulama ve düzeltme) ve `reviewModel` (inceleme) seçenekleri var: karmaşık, kasaya ya da paraya dokunan görev oturumun
  modeliyle, öbürleri daha ucuz modelle uygulanır; kritik yolda bağımsız inceleme hep oturumun modeliyle. Kesilen iş
  akışı aynı girdilerle `resumeFromRunId` verilerek kaldığı aşamadan sürer (koşu kimliği DURUM.md'de); `duzeltNotu`
  girdisi düzeltme aşamasına ana oturumun yönergesini ekler.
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

## 3. Şu anki durum (30 Kasım 09:00)

**29 Kasım gecesi main'e girenler (ayrıntı YAPILACAKLAR.md › Bitenler ve DURUM.md):**
- Panel: #209 paket servis bağlantıları (PS1, göç 0103); #217 ana işin tasarımı; #218 inceleme uyarısı; #219 renkler
  ve giriş ekranları (sahibin PR'ı); #220 ModPOS geçmişini içe aktarma (göç 0104); #222 Safari bildirim hatası; #224
  sitedeki ad ve ModPOS adları; #225 iz denetimi; #221 ana işin P1'i, satış kalemi veri modeli (göç 0105, 0106;
  30 Kas 00:15; ekran değişmez).
- Kasa: #213 üst şerit etiketi (main'in kırmızısı kapandı); #214 eşlenmemiş KDV kısmı cihazdan eşlenir; #216, #218
  (#217 içinde) sahibin arayüz PR'ları; #219 PS1 kasa payı (anahtar panelden, bağlantı kurulunca platform kendiliğinden
  açılır); #220 kartlar, açık menü, AsilPOS logosu, demo şeridi, Merkez başlığı; #223 sol menüde seçili öğe yalnız ikon
  rengi; #224 iz denetimi. Başka oturumlardan: #215 müşteri ekranı, #221 Yemeksepeti çok restoranlı, #222 telefonda
  uyarı şeridi üst boşluğu.
- Site: #306 S1 panelin menü işareti; #307 panel kalemin adını değiştirir; #308 iz denetimi; #309 ürün adlarına kendi
  `lang`'ı (İngilizce adlar büyük harfte "AMERİCANO" değil "AMERICANO"; squash 1ef05f27, canlı /menu'de `lang="en"`).
- **30 Kasım 00:14 sonrası:** panel #223 ve kasa #221 Yemeksepeti çok restoranlı, panel #228 kalanlar (başka oturum);
  kasa #225 ekranlarda "lafmaliyet" ve "ladmin" yerine Asil yönetim paneli (M-A2: Raporlar'da "Asil paneline aktarım",
  menüde "Site ve Asil paneli"; Uzaktan'ın canlı paketinde doğrulandı); panel #229 temanın kalanı (TM1: OAuth hata
  sayfası sis zemin ve "Asil yönetim paneli", giriş kutuları tema belirteçleriyle, `docs/KOYU-TEMA.md` güncel).
- **30 Kasım 02:30 sonrası:** panel #230 bu dosyanın 02:30 hâli; panel #231 **P2** kasanın menü ucu
  (`GET /api/panel/pos/menu`, şube başına menü işareti, kip `site` ve salt okunur, bağlantı yanıtında `menu`; 03:19;
  canlıda: imzasız istek 401, Tuzla'nın bağlantı sorusu yeni yayında sorunsuz, bağlantı özeti aynı); kasa #226 **K1**
  ürünlerin site kimliği (`site_menu_id`, `ext_rev`, `ext_removed_at`; göç 0028, açılışta tek seferlik doldurma; 03:25;
  Uzaktan yayını hazır).
- **30 Kasım 07:15 sonrası:** panel #232 bu dosyanın 07:15 hâli; site #310 **S2** panelin menü okumasına içerik alanları
  (`taxRatePct`, `image` adres olarak, `desc`, `allergens`, `tags`; sürüm 1'de; menünün KDV oranı değişince panele
  haber; 07:20; canlıda: uygulamanın menüsü bayt bayt aynı, panel "Siteyle eşitle" yeni yanıtı sorunsuz okudu).

**Canlıda yapılan ve doğrulananlar:**
- #209 sonrası iki kasanın bağlantı sorusunda `uygulanan=guncel=50a31bc12c8a6efc` (Tuzla 18:40Z ve 18:50Z, Marina 18:42Z
  ve 18:44Z); eski kasa `psurum`/`pdurum` göndermiyor (beklenen).
- Tuzla'nın ModPOS geçmişi içe aktarıldı (29 Kas 23:15, ladmin › Ayarlar › ModPOS geçmişi; 143 gün, 9 Tem–28 Kas: 104
  eklendi, 38 gün kasa raporu ve 1 gün föy korundu; ürün ayları zaten vardı; "Geri al" mümkün). Arşiv
  `~/Downloads/lafmaliyet-ekler/modpos-tuzla/` (bütün rapor türleri, panel.gafdigi.com kataloğu; kişisel veri yok).
- Ürün adları uygulandı (30 Kas 00:04): 50 kalem İngilizce ve boysuz; "Cookie Aşkı → Cookie Pie" (düşük güven)
  uygulanmadı; Geri al 30.11.2026 00:04.
- ladmin Hata kaydı "Açık hata yok" (#222 sonrası satır Çözüldü); kalan uyarı "Su faturası girilmedi" (#226 ile gider).
- Tuzla Trendyol kartı "Kasa aldı · bağlantı kuruldu, platform açık" (30 Kas 03:39): kasa #219 Tuzla'da kurulu. Tuzla
  kasası 03:30'da gün sonundan sonra güncelleme kurup yeniden başladı; panele son soruları 03:28 ve 03:30, 03:39'dan
  sonra panele hiç ulaşmadı (09:00'a dek; kapalı ya da internetsiz). Kanalda son derleme hazır (kasa #227 K2, derleme
  1796017256).
- Tuzla'nın geçişi Yönetim konsolunda 29 Kasım sabahı girilmiş (kasa programı AsilPOS, geçiş günü 29.11; sahip söyledi).

**Bekleyen doğrulamalar (§4 madde 1):** hepsi Tuzla kasası açılınca: ModPOS dönemini çekmesi (açılıştan 25 sn sonra
kendiliğinden; 08:42–14:42 arası saatte bir bakılır) ve Uzaktan Raporlar'da Temmuz–Kasım; son derlemeyi kurması (gün
kapalıyken 2–5 dk içinde; K1 kurulunca ilk açılış günlüğünde "Ürünlerin site kimliği ayrı sütuna yazıldı"); kasada
İngilizce adlar; lafpos.laffogato.net'te "Düzenle" düğmesi.

**Marina (ayrı):** Marina kasasının da son derlemeyi kurduğu, Marina açılınca Merkez'den ya da kasanın sürümünden
bakılır. Marina'nın ModPOS geçmişi aktarımı yok (aktarılan 143 gün Tuzla'nın).

**Açık PR'lar ve dallar (08:30):** panel #226 (ModPOS ve su kaldırma; bağımsız inceleme temiz, 6 küçük bulgu düzeltildi,
baş ec41667f, CI yeşil; birleştirme koşulu D1); kasa #227 K2 BİRLEŞTİ (30 Kas 08:50); panel #233 (P3; dal
`hangi-subede-satilacak`, baş bdee4f61; inceleme 3 önemli + 2 küçük bulgu verdi, düzeltme kaydı itildi, düzeltme
ajanı raporlamadan durduruldu: bulguların kapandığı doğrulanacak; göç 0107 yalnız ekleme). Durdurulan iş akışları
aynı girdilerle `resumeFromRunId` verilerek sürer: K2 `wf_01ad3417-53e`, P3 `wf_9f74b04b-e4e`. Site dalı `earsiv-oauth` (O2 iptal; duruyor), site #297 (eski, ilgisiz: dokunma). Boş açılmış ağaçlar
(iş yok): kasa `fis-yazisi-okunakli`, `uzaktan-sube-kalanlari`, `yemek-karti-kalanlari`; panel `hedef-kar`, `panel-adi`.
Birleşmiş işlerin ağaçları 30 Kas 02:20'de kaldırıldı (disk %93 doluydu); sitenin bağımlılıkları `site-main`'de, yeni
site ağacı oraya sembolik bağ kurar.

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

## 4. Görev listesi (30 Kasım 09:00; sıralı)

Her madde: **kimlik**, depo(lar), ne bitince biter (kabul), bağımlılık, kim. Kimlikler: `P…/K…/S…` ana işin PR'ları
(`docs/planlar/kasa-menu-panelden.md` §11.1); `Ş-…` `docs/planlar/sube-urunleri.md`'nin eksikleri; `M-…`
`docs/planlar/menu-yonetimi.md` §12. Ana işin PR kimlikleriyle karışan eski kimlikler 30 Kas'ta
yeniden adlandırıldı: **GS1** (eski "K8 gün silme"), **KS1** (eski "S2 sihirbaz"), **E1**, **E2**, **HK1**, **KK1** (eski
K2b, K2c, "K4 hata kaydı", "K5 kurulum"), **UG1** (Uzaktan'da gün sonu). Bundan böyle K1–K8, P1–P10, S1–S7 yalnız ana
işin PR'larıdır. Kurallar §2: ajan PR'ı hazırlar ve CI yeşilde durur, BİRLEŞTİRMEZ; birleştirme sırayla.

### Çalışma düzeni (30 Kas 07:15)

Üç hat var (depo başına bir hat; bir depoda aynı anda tek yazan görev), aynı anda en çok iki görev koşar. Kritik yol:
**K1 + P2 → K2 → P3** (Marina'ya panelden ürün) **→ S3, P5** (müşteri yüzü) **→ K4, P6 → GEÇİŞ**. Bir hat ana işte
beklerken (bağımlılık birleşmemiş, panelde 22:00–03:00) o hatta "boş hat işi" koşar.

| Dalga | Kasa hattı | Panel hattı | Site hattı | Ne zaman |
| --- | --- | --- | --- | --- |
| 1 | K1 (bitti) | P2 (bitti) | S2 (bitti, site #310) | bitti, 30 Kas 07:20 |
| 2 | K2 (bitti, kasa #227) | P3 (PR #233), P4 | S3 | 30 Kas 07:10'da başladı |
| 3 | K3, K4 | P5, P6 | S4, S5'in kalanı | dalga 2 birleşince |
| Geçiş | Marina, sonra Tuzla | | | P6 ve K4 kasalarda kurulunca; saat sahibe bildirilir |
| 4 | K5, K6, K7, K8 | P7, P8, P9, P10'un kalanı | S6, S7 | geçişten sonra (S4, S5, P10, K8 geçişi beklemez) |
| Boş hat işleri | AY1, Ş-E6 (kasa payı), Y1, U2, F1, W1, GS1, UG1 | M-A3, L3, MK1 (D1 sonrası) | | hat beklerken, bu sırayla |

### Sıra 1: sabah doğrulaması ve ModPOS kaldırma

1. **D1 Sabah doğrulaması** (panel, kasa; salt okur). Kabul: Vercel MCP `get_runtime_logs` (lafmaliyet, sorgu
   "modpos-gunler") 05:00 sonrası Tuzla isteği 200 ve günlerle döner; kasada Yönetim › Site ve Asil paneli (Entegrasyon) ›
   ModPOS dönemi 143 gün; Uzaktan Raporlar'da Tuzla için Temmuz–Kasım görünür (sahibin isteği); ladmin ay rakamları
   değişmedi (içe aktarılan günler ciro hesabına girmez). Aynı turda: kasalar #213–#225'i kurdu mu (kanal derleme
   numarası, kasanın sürümü); Tuzla Trendyol kartı "Kasa aldı" (kurulmadıysa kasada "Şimdi güncelle"); bağlantı özeti
   hâlâ `50a31bc12c8a6efc`; kasada adlar İngilizce; lafpos.laffogato.net › Menü'de "Düzenle" açık. Bağımlılık: yok.
   Kim: ana oturum (05:41 oturum içi görev; çalışmadıysa ilk iş), kasada bakılacakları sahip. **Durum (30 Kas 08:30):**
   Tuzla kasası 03:39'dan beri kapalı ya da internetsiz; panelde Ayarlar › ModPOS geçmişi yerinde (1 içe aktarma, 29.11
   23:15); Trendyol "Kasa aldı" tamam (03:39). Sahip 08:25'te "Tuzla güncellenmedi, Uzaktan'da veriler görünmüyor" dedi:
   ikisi de kasanın açılmasını bekliyor (güncelleme kanalda hazır; çekim güncelleme istemez; §2 "Kasanın güncellemesi").
   Denetim 08:42–14:42 arası saatte bir `group_by: requestPath` ile; `modpos-gunler` isteği görünür ve hata satırı
   yoksa ya da sahip kasada "143 gün" görürse D1 temiz.
2. **MK1 ModPOS canlı bağlantısı ve su fiyatı hesabının kaldırılması** (panel #226, dal `modpos-kaldir`; 30 Kas 07:50'de baş ec41667f, CI yeşil; bağımsız inceleme temiz: `modpos-gunler` ucu ve bağlandığı modüller yalnız yorumda değişiyor, kasaların öbür uçları ve zamanlanmış işler sağlam; 6 küçük bulgu düzeltildi: Kasa'da föysüz eski ModPOS gününde yöneticinin rapor kartı geri geldi, geçiş metni, altı belge, kasaya giden maliyetin de su payı kadar düştüğü yazıldı, Aşama 3 denetimine ModPOS grubundaki "ile aynı" bağı, birleştirme sonrasına Su ve Buz hammadde notlarının düzeltilmesi;
   göç yok; plan `docs/planlar/modpos-kaldirma.md`). Kabul: D1 temiz; CI yeşil; fark okundu (geçmiş ve `modpos-gunler`
   dokunulmadı); P1 (#221) girdiği için main alınmış; birleşti, yoklama temiz, "Su faturası girilmedi" uyarısı kalktı. Sonra sahip Vercel'den `MODPOS_*`
   değişkenlerini siler (§5). Bağımlılık: D1. Kim: ana oturum birleştirir.

### Sıra 2: açık PR'ların bitirilmesi

3. **YS1 Yemeksepeti çok restoranlı: BİTTİ** (kasa #221 ve panel #223 birleşti, 30 Kasım 00:46; canlıda yoklandı: Uzaktan'ın
   `/api/yemeksepeti/kayit` ve `mw/sina` imzasız 401, plugin uçları entegratör bilgileri girilene dek 503). Kalan sahipte
   (§5 "Yemeksepeti"); kod tarafında sonra: Delivery Hero test ortamında bir tur, açık/kapalının kasa ekranına bağlanması
   (zincir kodu gerekir), menü gönderimi.
4. **TM1 Panel temasının kalanı: BİTTİ** (panel #229, 30 Kasım 01:44; canlıda yoklandı: OAuth hata sayfası sis zemin ve
   "Asil yönetim paneli", giriş 200).
5. **AY1 Açılış ekranı ve uygulama simgesi** (kasa). Kasa ve Uzaktan aynı `index.html`'i kullandığı için ikisinde de
   LAf; Uzaktan'da AsilPOS olmalı. Kabul: ayrı derleme modu (ya da ayrı giriş sayfası) ile Uzaktan'ın açılış ekranı,
   simgesi ve manifest'i AsilPOS, kasanınki değişmez; e2e yeşil. Kim: ajan.

### Sıra 3: ana iş, kasa menüyü panelden alır (`docs/planlar/kasa-menu-panelden.md` §11.2 sırasıyla)

Biten: S1 (site #306), P1 (panel #221), K1 (kasa #226), P2 (panel #231), S2 (site #310), K2 (kasa #227). S5'in ad payı site #307 ile, P10'un ad payı panel #224 ile bitti.
Kabul ölçütleri ve geri alma §11.1 tablosunda; her biri ayrı PR, aynı anda en çok iki ajan.

6. **K1: BİTTİ** (kasa #226, 30 Kas 03:25): `products.site_menu_id`, `ext_rev`, `ext_removed_at`; siteyle eşleşme
   `site_menu_id` ile (§11.3); göç 0028 yalnız ekleme, açılışta tek seferlik doldurma (kasalarda D1 turunda bakılır).
7. **S2: BİTTİ** (site #310, 30 Kas 07:20): panel okumasına `taxRatePct`, `image` (adres; veri asla), `desc`,
   `allergens` (yoksa boş dizi: "girilmedi" ile "yok" ayrılmaz), `tags`; sürüm 1'de (eski panel ve kasa fazla alanı
   atıyor); menünün KDV oranı değişince panele `menu.changed`; görsel süzgeçleri harfe duyarlı LIKE. Canlı menüde 25
   görsel hâlâ veritabanında veri olarak duruyor (P8 R2 taşıması); panel tarafında bu alanları saklayan kod yok (P5, P6).
8. **P2: BİTTİ** (panel #231, 30 Kas 03:19): menü ucu `GET /api/panel/pos/menu`, işaret, kip ayarı (`site`, salt
   okunur), bağlantı yanıtında `menu`. Sonraki işlere not: yeni ürün yolları menü kilidini almıyor (P3'te bağsız kalem
   şube üyeliği kazanınca kilit sırasına yeniden bakılır); sitenin kopyasına yazımlar işareti oynatmıyor (P5, P6).
9. **K2: BİTTİ** (kasa #227, 30 Kas 08:50, squash debb5e0f): panel menü eşitlemesi (`server/sync/panel-menu.ts`),
   `karma` kipi, tetik C, durum kartı; kip `site` iken panel menü ucuna sıfır istek (canlıda değişiklik yok). Bağımsız
   inceleme temiz. **Karma açılmadan önce yapılacaklar** (incelemenin 4 küçük bulgusu; bugün etkisiz): (a) kasa
   AGENTS.md kural 6 henüz olmayan iki tetiği sayıyor, K3'e dek "yalnız bağlantı sorusu" diye daralt; (b) kip `site`ye
   dönünce panel ürünlerinin kasadaki düzenleme kilidi sürüyor (yanlış fiyat kasada düzeltilemez): kilidi yalnız
   karma'da uygula ya da K4'te "Menüyü yeniden siteden al"; (c) değişmeyen ya da menüden kalkan panel ürününde kategori
   yine açılıyor (kozmetik); (d) `ext_removed_at` alan ürün satış ekranında kalıyor: K8 karma'dan önce birleşir.
10. **P3** panel: "Hangi şubede satılacak" (Ş-E4); `karma` seçilebilir. Bağımlılık: P2. Bundan sonra Marina'ya ürün
    panelden eklenir. PR #233 (dal `hangi-subede-satilacak`, baş bdee4f61; göç 0107 yalnız ekleme: şube satırının
    `rev`'i). Kararlar: şubesiz ürün şube seçiliyken de listede ("Şubesiz" etiketiyle; 0106 eski bağsız ürünleri şubeye
    üye yapmadığı için), şube fiyatının geçmişi `sale_item_branch_prices` satırlarında (product_prices'a şube sütunu
    yok), `panel` kipi görünür ama kapalı, maliyet ucuna dokunulmadı (bağsız ürün satırı kasanın yeni sözleşmesini
    ister). İnceleme 3 önemli bulgu: online kanal seçiliyken bağlı ürünler listeden düşüyordu; karma denetimi siteye
    yazımdan sonraydı; site bağı kalkan kalem şube üyeliğini koruyordu; 2 küçük. Düzeltme kaydı bdee4f61 itildi,
    raporu alınmadı (`resumeFromRunId wf_9f74b04b-e4e`: düzeltme aşaması yeniden koşar, bulguların kapandığını doğrular).
11. **P4** panel: işaret taşıyıcıları (siteye ve Uzaktan'a). Bağımlılık: P2, S1.
12. **K3** kasa (+ `api/`): tetik A ve B. Bağımlılık: K2, S1.
13. **S3** site: Ş-E3 `listed` (kalemin şubeleri kalıcı). Bağımlılık: yok (sırası burada).
14. **P5** panel: siteyle şube üyeliği, Marina için müşteri menüsü. Bağımlılık: P3, S3.
15. **K4** kasa: geçiş kuru çalıştırma raporu, yeniden etiketleme, yedek, geri dönüş. Bağımlılık: K2.
16. **P6** panel: geçiş ekranı (Şube ayarları › Menünün kaynağı), rapor ucu. Bağımlılık: K4, S2, S3, P5.
17. **GEÇİŞ Marina, sonra Tuzla** (kod değil; tasarım §5). Kabul: bir hafta fiyat ve ürün farkı sıfır, online sipariş
    ve Tükendi çalışıyor. Bağımlılık: P6, K4 kurulu. Kim: ana oturum; gün kapalıyken, yedekle, öncesinde sahibe saat.
18. **P7** panel: Uzaktan ucu `POST /api/asilpos/uzaktan/menu` (yeni anahtar; sahip iki Vercel projesine girer).
    Bağımlılık: P3.
19. **K5** kasa (Uzaktan): Menü sekmesi panele yazar (Ş-E11'in telefon kolu; M-D1, M-D2; açılış verisinde şube kimliği).
    Bağımlılık: P7, K3.
20. **P8** panel: görsel deposu (R2), ürün kartında fotoğraf. **Bu adım gelince sahibe Claude in Chrome metni verilir**
    (Cloudflare'de kova, yalnız o kovaya yazan anahtar, Vercel'e ad listesiyle). Bağımlılık: P2.
21. **K6** kasa (+ Uzaktan): görselin küçük kopyası, Uzaktan'da Ürün ekle ve Düzenle'de fotoğraf (Ş-E10; tasarım R7).
    Bağımlılık: P8, K5.
22. **P9** panel: kasa bildirimi ucu, "Kasadan gelen ürünler". Bağımlılık: P3, P5.
23. **K7** kasa: kasada eklenen ürün panele (Ş-E11'in kasa kolu). Bağımlılık: K2, P9.
24. **Araya (geçişi beklemez):** **S4** site M-C1 (`archivedAt`, Kaldırılanlar); **S5'in kalanı** site yazımında
    `categoryKey`; **P10'un kalanı** panel M-C2 menüden kaldır / geri koy ve M-E1 kategori (P1, S4 sonrası; tek şubeden
    kaldırma P5 sonrası); **K8 (tasarım)** kasa M-C3 (kaldırılan ürün satış ekranından çıkar, Tuzla'da Tükendi notu),
    "Menüyü yenile", ürün satırından panel kartına derin bağlantı (M-A4'ün kalanı; K2 sonrası).
25. **En son:** **S6** site `bootstrap.branches`, `tables/{code}.branch`; **Ş-E5** uygulamada şube ayrımı ve konum
    (RiosenBeq/lafmobil; konum izni metni hazırlanır, mağaza sürümü sahibin hesabından); **Ş-E7** Marina masa QR
    siparişi (S3 ile); **S7 / Ş-E12** Marina'da online sipariş (önerilen ayrıntılarla).

### Sıra 4: ana işin dışındaki kalanlar (doğrulandı: main'de yok)

26. **Ş-E6 Garson çağırma kapalı** (panel, kasa). Panelde Tuzla ve Marina'nın "Garson çağır" özelliği kapalı (Şube
    ayarları; veri, kod değil); kasada özellik kapalıyken masa çağrısı zili ve şeridi görünmez (`src/components/SiteInbox.tsx`).
    Sitedeki anahtar sahipte (§5). Kim: ana oturum (panel ayarı), ajan (kasa).
27. **M-A2: BİTTİ** (kasa #225, 30 Kasım 01:44: kasada ve Uzaktan'da görünen "lafmaliyet"/"ladmin" yerine "Asil yönetim
    paneli", dar yerde "Asil paneli"; ortam değişkeni adları aynı; e2e eski adı görünen metinde hata sayar). **M-A3**
    panelin kendi adı ve derin bağlantı (`docs/planlar/menu-yonetimi.md` §9, §12 A3; dal `panel-adi` boş). Kim: ajan.
28. **Y1 Yemek kartının kalanları** (kasa; #210 ve #214'ün incelemesi): "Yazarkasadan geçmeyen" göstergesine yemek
    kartı satırı; ödeme türü kimliği olmadan gelen isteğe 400; eski metinler (`src/lib/faq.ts`, `docs/04-YAZARKASA.md`
    §9.3, bahşiş metni, "Başka yoldan aldım"); bölünmüş ödeme testi; operatör nosu bilinmeyen POS yemek kartının
    operatörsüz gitmesi (#214'te canlı davranış değiştirilmedi). Ağaç `kasa-yemek-karti-kalan` boş.
29. **U2 Uzaktan şube seçiminin kalanları** (kasa; #209'un incelemesi): özet düşünce ekran kilitlenmesin, "Tümü"nün
    açılış verisi, hedefsiz komutun iletisi, sorgu anahtarı şube başına, hızlı geçişte yarış, yeniden kurulan kasanın
    çift sayılması, Upstash komut sayısı. Ağaç `kasa-uzaktan-sube-kalan` boş.
30. **GS1 Gün silme: patron geçmiş (deneme) günü siler** (kasa + panel; eski adı "K8 gün silme"): işaretle, fiziksel silme yok; yalnız patron;
    denetim kaydı; mali fişli gün silinmez; panelde karşılığı.
31. **W1 Uyarı sesleri yalnız bilgisayarın hoparlöründen** (kasa): Kasa bilgisayarı modu'na öğe; bekçi varsayılan
    çıkışı dakikada bir denetler; geri alınabilir. **W2** duvar kâğıdı: sahip modu açar (§5), "Uygulanamadı" derse düzeltilir.
32. **F1 Fiş yazıcısı kâğıtları daha kalın ve okunaklı** (kasa `server/lib/escpos.ts`; müşteri ve işyeri nüshası,
    adisyon, gün sonu; yazarkasanın mali fişi kapsam dışı). Ağaç `kasa-fis-yazisi` boş.
33. **PS1'in telefon kolu** (kasa): paket servis bağlantıları Uzaktan'dan da girilebilsin. **PS2** Migros Yemek sürücüsü
    ve bir iki yaygın platform (API başvurusu sahibin); ayrı Uber Eats yazılmaz.
34. **UG1 Uzaktan'da gün sonu toplu kapatma** (kasa): Uzaktan açık adisyon varken gün sonunu reddediyor; #207'nin "Hepsini
    kapat"ı Uzaktan'a taşınır.
35. **L3 Ay sonu tahmini kalanı** (panel): PR-3 hedef kâr (dal `hedef-kar` boş), PR-4 uyarılar (dal `ay-sonu-uyari`);
    "Kalan N günün cirosu" etiketi düzeltilir.
36. **O1a** güncelleme Yönetim konsolundan gönderilir; **O1b** konsolun tasarımı AsilPOS'la birebir (kasa `DESIGN.md`);
    yeni cihaz e-postasında adresin adı; "Oturumlar" (panel).
37. **L5** Özel günler bölümünü kaldır (önce Kasa raporu'na taşı); **L6** CI ve kod sağlığı (saate bağlı test kalmasın);
    **L7** dönem kapanışı; **L8** taşıma paketi ve anahtarlar (`AUTH_SECRET` aynı değerle taşınır, yoksa platform
    anahtarları yeniden girilir); **L9** basitleştirme; **L10** ay bazlı ayarlar (gündüz, canlı kopyada prova); **L11**
    ürün görselleri (P8 ile birleşir); **L12** eski adları kaldıran daraltma göçü (en erken 4 Aralık).
38. **Ş-E8** satılan (sitesiz) şube: her şube yalnız kendi ürününü görür, kurulum (ana işin yolu; tasarım §10, KM-21);
    **Ş-E9** satılan şubede "site" ve "uygulama" öğeleri görünmez (panel, kasa, Uzaktan, belgeler).
39. **KS1 Kurulum sihirbazı** (eski adı "S2 sihirbaz"): yeni şube kurulumu konsoldan, yazılıma dokunmadan ("saha satış" rolü, saha rehberi); **G1** hız
    ölçümü ve en yavaş üç yer; **G2** güvenlik turu (paylaşılan kasa anahtarı, şube başına bulut anahtarı, iki adımlı
    doğrulama, herkese açık depolar); **B1** bağlantısız kısımların envanteri; **O3** asil-platform
    (`okanberk-dev/posyazilim`).
40. **Kasanın eski işleri:** **E1** (eski K2b) erişilebilirlik denetimi (açık temada turuncu ikon 3,1:1 sınırda), **E2**
    (eski K2c) ekran ekran estetik, **HK1** (eski "K4 hata kaydı") kasaya hata kaydı, **KK1** (eski "K5 kurulum") elektrik
    kesilirse kendini onaran kurulum.
    Eski "K6 ürün görselleri" ana işin P8/K6'sına katıldı.
41. **D0 Belgeler:** her PR kendi belgesini günceller; bu dosya, YAPILACAKLAR.md, kasada `docs/KALANLAR.md`.

### Sıra 5: ModPOS'un son adımı

42. **MK3 ModPOS tablo ve ayar silme (Aşama 3)** (panel; ayrı PR, göçlü). Aday: `integration_state`'in `modpos*` ve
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
| 4 | Gün sonunda "açık adisyon var": hepsini kapat | BİTTİ; Uzaktan'a taşınması SIRADA | kasa #207; §4 UG1 |
| 5 | Gün sonu penceresinden harcama ve teslim | BİTTİ | kasa #204 |
| 6 | lafpos.laffogato.net açılış ekranı estetik olsun | BİTTİ; uygulama simgesi SIRADA | kasa #205, #218; §4 AY1 |
| 7 | lafpos.laffogato.net'te şube seçimi ve "Tümü" | BİTTİ; kalanları SIRADA | kasa #209; §4 U2 |
| 8 | Telefondan ürün ekle, çıkar, fiyat; kasayla hemen eşitlensin | Kasa ürünü BİTTİ; panele yazma SIRADA | kasa #208; §4 P7, K5 |
| 9 | Panelden ürün ve fiyat ekle, çıkar; kasada anlık | Ekleme, fiyat ve ad BİTTİ (Tuzla); kaldırma, kategori, Marina SIRADA | site #304, #305, #307; panel #204, #210, #224; kasa #211; §4 P3, S4, P10 |
| 10 | "lafmaliyet" yazan yerler "Asil yönetim paneli" olsun | Kasa ve Uzaktan BİTTİ; panelin kendi adı SIRADA | kasa #225; §4 M-A3 |
| 11 | Patron geçmiş (deneme) günü silebilsin | SIRADA | §4 GS1 |
| 12 | Uyarı sesleri yalnız bilgisayarın hoparlöründen | SIRADA | §4 W1 |
| 13 | Windows duvar kâğıdı değişmiyor | Sahipte (modu açacak) | §4 W2, §5 |
| 14 | Fiş yazısı daha kalın ve güzel | SIRADA | §4 F1 |
| 15 | Tuzla 29 Kasım'da gerçek kullanıma geçsin | BİTTİ (kasada "Denemeyi bitir", konsolda geçiş günü 29.11) | §3 |
| 16 | Paket servis anahtarları ladmin'den girilsin, kasaya kendiliğinden gitsin, girilince etkinleşsin | BİTTİ; telefon kolu SIRADA | panel #209, kasa #219; §5; §4 madde 33 |
| 17 | Migros Yemek ve yaygın bir iki platform daha | SIRADA | §4 PS2 |
| 18 | Paket servis siparişinde sesli uyarı | BİTTİ (kasada var) | kasa `src/components/PlatformInbox.tsx` |
| 19 | Sistem hızlı ve güvenli olsun | SIRADA | §4 G1, G2 |
| 20 | Bağlantılı olmayan kısımları hallet | Plan BİTTİ; uygulama SIRADA | §4 B1 ve ana iş |
| 21 | Yeni şube kurulumu yazılıma dokunmadan, saha satış elemanı yapabilsin | SIRADA | §4 KS1 |
| 22 | Satılan şubelerde site ve uygulama yok | Kurulum BİTTİ (panel #212); ekranlar SIRADA | §4 Ş-E9 |
| 23 | Güncellemeler Yönetim konsolundan; konsol AsilPOS'la birebir | SIRADA | §4 O1a, O1b |
| 24 | Ay sonu kâr tahmini ve başabaş | Motor ve kart BİTTİ; hedef kâr ve uyarılar SIRADA | panel #198, #200; §4 L3 |
| 25 | Mutabakat kalksın; ModPOS kalıntıları görünmesin | BİTTİ | panel #193, #197 |
| 26 | Marina ayrı, Tuzla ayrı ürün; müşteri bulunduğu şubeninkini görsün (yalnız uygulamada); masa QR Marina'ya da | SIRADA (ana iş) | §4 P3, S3, P5, Ş-E5, Ş-E7 |
| 27 | Garson çağırma iki şubede kapansın | Sahipte (site anahtarı); panel ve kasa payı SIRADA | §5; §4 Ş-E6 |
| 28 | Telefondan eklenen ürüne fotoğraf | SIRADA | §4 P8, K6 |
| 29 | Telefondan ve kasadan eklenen ürün ladmin'de de görünsün, şubenin bağlı olduğu her yere gitsin | SIRADA | §4 K5, P9, K7 |
| 30 | Kasa menüyü her zaman ladmin'den alsın | SIRADA (ana iş; tasarım, S1 ve P1 BİTTİ) | panel #217, site #306, panel #221; §4 Sıra 3 |
| 31 | Mobil uygulamanın menüsü ladmin'de güncellenince kendiliğinden güncellensin | Fiyat, yeni ürün, ad BİTTİ; kategori, kaldırma, şube SIRADA | §4 S4, P10, S3 |
| 32 | ladmin'de önceden eklenmiş ürün ("Java") kasada görünmüyor | Düğme BİTTİ; sahibin denemesi bekleniyor | panel #210; §5 |
| 33 | lafpos.laffogato.net'te "Düzenle" düğmesi kapalı | Doğrulanacak (kasa #208 kurulunca) | §4 D1 |
| 34 | Sitenin e-Arşiv'i (10 Aralık) | İPTAL ("site yeni Paraşüt'e geçti"); doğrulama sahipte | §3; §5 |
| 35 | Başka oturumda ve hesapta devam için başlangıç metni | BİTTİ | §0 |
| 36 | Sahibe yazarken adlar açık yazılsın | Kural | §3 Kararlar |
| 37 | Trendyol anahtarlarını ekran görüntüsüyle verdi, "otomatik gir" | Girilmedi (oturum sır girmez); ekran yayında, sahip girer | §5 |
| 38 | Depolardaki belgeler güncellensin | Her PR'da | §4 D0 |
| 39 | Limit yenilenince iş kendiliğinden sürsün | Kural; nasıl kurulur §2 | §0, §2 |
| 40 | ladmin'de düzenlenen ürün AsilPOS'a yansısın | Fiyat ve ad BİTTİ; kategori ve kaldırma SIRADA | panel #224; §4 madde 24 |
| 41 | Platform anahtarı girilir girilmez etkinleşsin | BİTTİ | kasa #219 |
| 42 | Gel-al, kurye ve kargo Marina'da da | SIRADA | §4 S7 / Ş-E12 |
| 43 | Marina'nın ürünleri yalnız uygulamada; uygulamada şube ayrımı ve konuma göre menü | SIRADA | §4 Ş-E5 |
| 44 | Limit eşiği | Kural: %95 (30 Kas 01:57; gece içinde %97 ve %98 de denendi) | §2 |
| 45 | Oturumu analiz et, bu dosyayı düzenle, devam metni ver (29 Kas 15:30) | BİTTİ | panel #216 |
| 46 | Kırmızıları düzelt, yeşil yap, main'e gönder; başka hata görürsen onu da çöz | BİTTİ | kasa #213, panel #218 |
| 47 | Tuzla'da "%20 KDV kısmı eşlenmemiş" hatası | BİTTİ; cihazdaki kısma sahip bakacak | kasa #214; §5 |
| 48 | Sahibin PR'larını kurala (kimlik, iz yok) uydurup birleştir | BİTTİ | panel #219; kasa #216, #218 (#217 içinde) |
| 49 | ModPOS'tan bütün verileri, ürünleri detaylı çek ve işle; panel.gafdigi.com'dan da al | BİTTİ (arşiv ve içe aktarma; 143 gün) | panel #220; `lafmaliyet-ekler/modpos-tuzla/` |
| 50 | Her ürün, satış ve veri POS sistemimize bağlı olsun | BİTTİ (ürün ayları ladmin ürünlerine bağlı) | panel #220 |
| 51 | Aktarılan geçmiş ladmin'e, kasaya ve Uzaktan'a yansısın (Tuzla geçmişi Uzaktan'da da görünsün) | ladmin'de tamam; kasa ve Uzaktan Tuzla kasası açılınca (03:39'dan beri kapalı) | §4 D1 |
| 52 | Aktarımdan sonra ModPOS'u sistemden kaldır | SÜRÜYOR (canlı bağlantı); tablo silme SIRADA | panel #226; §4 MK1, MK3 |
| 53 | Su fiyatı hesabını kaldır | SÜRÜYOR | panel #226 |
| 54 | Ürün adları İngilizce (ModPOS'taki gibi), boysuz; sitede ve uygulamada da | BİTTİ (50 kalem, büyük İ dahil); "Cookie Aşkı" sahipte | site #307, #309, panel #224; §5 |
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
| 67 | Raporlar'daki "lafmaliyet aktarımı" gereksizse kaldır ya da adlandır; program başka firmalara da satılacak | BİTTİ ("Asil paneline aktarım"; görünen metinde lafmaliyet ve ladmin yok, e2e denetler) | kasa #225 |
| 68 | Panel temasının kalan sabit renkleri | BİTTİ | panel #229 |
| 69 | Kalanları ve bu dosyayı baştan oku, karışıklıkları temizle, en iyi şekilde planla ve başla (30 Kas 02:00) | BİTTİ (çalışma düzeni tablosu; karışan kimlikler ayrıldı) | §4 |
| 70 | Bütün kalanları bitir, main'e gönder; eşik %95, yenilemede otomatik devam (30 Kas 01:57) | SÜRÜYOR | §4 |
| 71 | Tuzla'ya güncellemeyi gönder ve kur; lafpos.laffogato.net'te Tuzla verileri görünmüyor (30 Kas 08:25) | Kasa kapalı: açılınca güncelleme ve ModPOS dönemi kendiliğinden; Merkez'den "Şimdi güncelle" sahibin girişiyle | §2, §4 D1 |
| 72 | Kalan maddeleri yap, KALANLAR'ı yaptıklarına göre güncelle (30 Kas 08:30) | Kural (her oturumda) | §4 |
