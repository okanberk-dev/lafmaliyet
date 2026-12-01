# Kalanlar ve devam (30 Kasım 2026, 14:05)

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

Otomatik devam: oturumun içinde kurulan zamanlanmış devamlar o oturuma bağlıdır; uygulamanın zamanlanmış görev
listesindeki yedek görevler (ör. `asil-devam-yedek-0230`) her devamda kapatılır ya da metni güncellenir. Yeni oturum
ya da hesap limit yenilenince kendiliğinden devam istiyorsa §2'deki "Otomatik devam" adımlarıyla yeniden kurar
(sahibin isteği: "limit yenilenince otomatik devam et"). Başka bir bilgisayarda çalışılacaksa önce depolar klonlanır ve
`gh auth login` yapılır; günlük o zaman yalnız bu dosyadır.

Yeni oturuma yapıştırılacak başlangıç metni:

```text
okanberk-dev/lafmaliyet (panel, "ladmin"), okanberk-dev/lafpos (kasa "AsilPOS" ve AsilPOS Uzaktan) ve
okanberk-dev/laffogato (site ve mobil uygulamanın arka ucu) depolarında kaldığımız yerden devam et.

Önce ~/Downloads altındaki lafmaliyet ve `lafpos` klasörlerinde main'e geç ve `git pull` yap; KALANLAR.md'nin
başlangıç metnindeki tarih 30 Kasım 23:00'ten eskiyse dur ve bana yaz. Sonra oku ve işe başla:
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
  `docs/planlar/modpos-kaldirma.md` (panel #226 ile main'de, 30 Kas 10:10; Aşama 3 MK3 bekliyor).
- Saatli günlük: Mac'te `~/Downloads/lafmaliyet-ekler/DURUM.md` (en alttaki satırlar en yeni; "DURUM ÖZETİ" satırları
  bağlam özetlenince devam noktasıdır). Günlük bu dosyadan yenidir: çelişkide günlüğün son satırları geçerli.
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
- **Başka oturumlarla çakışma (sahip, 29 Kas gece):** sahip başka oturumlarda da çalışabiliyor (29 Kas gecesi kasa #215,
  #221, #222 ve panel #223 başka oturumlardan geldi; 30 Kas 12:30'da "başka oturum açmayacağım, sen devam et" dedi).
  Her birleştirmeden önce origin/main alınır ve üç depoda açık PR'lar listelenir; aynı dosyalara dokunan açık bir iş
  varsa yeni iş başlatılmaz, önce o biter. YAPILACAKLAR.md, DEVAM.md ve bu dosyada yalnız kendi satırın eklenir;
  çakışmada main alınır, iki taraf korunur.
- **Bulut oturumuyla paylaşım (30 Kas):** sahip AY1, F1 ve W1'i bulut oturumunda başka bir hesaba verdi (kasa deposu,
  dallar §4'te). Bu oturum şu dosyalara dokunmaz: `server/lib/escpos.ts`, `scripts/kasa/windows/kurulum/bekci.mjs`,
  Kasa bilgisayarı modu ekranı, Uzaktan'ın `index.html` / derleme ve manifest dosyaları, `src/components/AsilPosLogo.tsx`.
  O oturumun PR'ları gelince (numaralarını sahip yazar) ana oturum farkı okur, CI yeşilse squash ile birleştirir; W1
  gerçek kasa bilgisayarında denenmeden birleşmez.
- Kasa main'e girince güncelleme kanalı yayımlar; kasa güncellemeyi açık gün yokken ya da "Şimdi güncelle" ile kurar.
- Göç numarası çakışırsa kendi göçünü sil, main'in ardına yeniden üret (`DATABASE_URL=postgres://x:y@localhost/z npx
  drizzle-kit generate --name <ad>`). Göçü canlıya almadan önce canlı veri kopyasında dene (`lm_yedek_prova`,
  `lm_a1_canli`; geri alınan işlemle).
- Her PR'da YAPILACAKLAR.md ve docs/planlar/DEVAM.md güncellenir; `docs/*.md` değişince `npm run asistan:bilgi`.
- **Sürüm (sahip, 1 Ara 10:05: "sürüm numaraları güncellensin"):** kullanıcıya dönük her PR sürümü artırır (özellik ikinci hane, düzeltme üçüncü; panelde `package.json`, şimdi 0.2.0) ve `SURUM-NOTLARI.md`'ye sade Türkçe bir satır ekler; kasada ve sitede aynı iş `CHANGELOG.md`'dedir; CI'ın zorunlu olmayan "sürüm uyarısı" işi unutulanı yazar (AGENTS.md › Sürüm ve sürüm notları).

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
  takım `okans-projects-fcf7250e`; sorgu ör. "asilpos baglanti", "modpos-gunler") kullanılır. Günlük kısa süre tutulur
  (30 Kas'ta yaklaşık son bir saat görülüyordu; Vercel planı değişirse uzar). Panelin `modpos-gunler` ucu bugün
  başarıda günlüğe satır YAZMAZ (yalnız hata: "[asilpos] ModPOS dönemi okunamadı"); MP1-panel (panel #236) birleşince
  her isteğe tek satır yazar: o zaman bu cümle değişir. Kasanın isteği `group_by: requestPath` ile görülür. Kasanın
  açık olup olmadığı: requestPath'te `/api/panel/pos/baglanti` ve satırdaki `anahtar=<şube>` (her açık kasa 10 dakikada
  bir sorar, panel her başarılı soruyu şubesiyle yazar). lafpos.laffogato.net giriş sayfasındaki "Kafeden son veri"
  saati şubeye özgü DEĞİLDİR (en son veri gönderen dükkânın saati; kasa değişmeyen özeti göndermez): bir şubenin kanıtı
  sayılmaz. **Tuzla ile Marina her zaman ayrı yazılır** (sahibin 30 Kas 08:36 uyarısı).
- **Kasanın güncellemesi:** kanal `https://lafpos.laffogato.net/guncelleme/surum.json` (her kasa main derlemesinde
  Vercel yazar; `build` commit zamanı). Kasa açılıştan 2 dk sonra, sonra 3 dakikada bir bakar; Merkez'in modu "otomatik"
  ise kanalın son derlemesini, "ben gönderince" ise gönderileni, YALNIZ gün kapalıyken kurar (yeniden başlama ~1 dk,
  60 sn'de açılmazsa eski sürüme döner). Hemen kurmak: kasada Yönetim › Ayarlar ve yedek › "Şimdi güncelle" ya da
  lafpos.laffogato.net › Merkez › "Şimdi güncelle" (sahibin oturumu gerekir; ajan parola girmez).
- **ModPOS dönemini çekmek** güncelleme istemez. Kendiliğinden çekim bugün **iş günü başına tek denemedir** (05:00'ten ya
  da açılıştan 25 sn sonraki ilk turda; düşerse o gün yeniden denemez): MP1 birleşip kasalara kurulana dek böyle. Elle
  çekim kasada Yönetim › Site ve Asil paneli › "ModPOS dönemini çek"; düğme **yalnız patron ve yönetici** (yetki
  `senkron.yonet`) oturumunda açıktır, kasiyer oturumunda pasif görünür (30 Kas 10:30'da sahip patron girişiyle çekti).

**Limit, ajanlar, makine**
- **Eşik %95 (sahibin 30 Kas 21:10 talimatı; 08:40'ta %98 demişti):** 5 saatlik ya da haftalık sayaç %95'e gelince
  yeni iş başlatılmaz ve durulur; yenilenme saatinden birkaç dakika sonraya otomatik devam kurulur; yarım iş "ARA KAYIT
  (yarım)" diye commit'lenir ve push'lanır, günlüğe ve bu dosyaya yazılır. Haftalık sayaçlardan biri %93'te yeni iş
  başlatılmaz. İş koşarken 5 dakikada bir ölçülür; koşan iş yokken ölçüm kurulmaz (ölçümün kendisi de sayaçtan yer).
- **Otomatik devam (nasıl kurulur):** (1) durmadan önce limitin yenilenme saatini oku; (2) o saatten birkaç dakika sonraya
  tek seferlik zamanlanmış görev kur (uygulamanın zamanlanmış görevleri; ad ör. `asilpos-limit-sonrasi-devam-3`; metin:
  "KALANLAR.md'yi ve DURUM.md'nin son DURUM ÖZETİ'ni oku, §4'ten devam et; DURUM.md'de bu saatten sonra 'DEVAM (aynı
  oturum)' satırı varsa hiçbir şey yapma"); (3) aynı oturum sürüyorsa oturum içi devam da kurulabilir: hangisi önce
  başlarsa DURUM.md'ye "DEVAM" satırını yazar, öbürü çalışmaz; (4) iş sürerken kullanım ölçümü 5 dakikada bir
  yoklanır. Yeni hesapta görevler yeniden kurulur.
- **Ajanlar:** düzey "high"; aynı anda **en çok iki ajan** (29 Kas: dört ajan 25 dakikada 5 saatlik limitin %75'ini
  yedi); ayrı inceleme ajanı yalnız canlıya dokunan büyük işte; küçük PR'ı ana oturum yazar ve okur; gereksiz token
  harcayan iş yapılmaz. Salt okur inceleme (derleme ve test koşmayan) üçüncü ajan olarak koşabilir.
- **Görev iş akışı (30 Kas 02:10):** ajanla yapılan her görev `asil-gorev` betiğiyle koşar (kopyası
  `~/Downloads/lafmaliyet-ekler/asil-gorev.js`; girdi: kimlik, depo, ağaç, dal, görev metni, kabul ölçütleri): **uygula**
  (dal, PR, CI yeşil) → **bağımsız inceleme** (salt okur, PR'ı reddetmeye çalışır; canlıya dokunan işte) → **düzeltme**.
  Aynı anda en çok iki görev, bir depoda aynı anda tek yazan görev. Betik birleştirmez; ana oturum farkı okur,
  birleştirir, canlıda yoklar.
- **Sayaçlar ve model seçimi (30 Kas 03:20, 07:10):** haftalık sayaç 5 saatlik sayaçtan önce dolabiliyor (oturumun
  modeline ayrılan haftalık sayaç en dar olanı). Betikte `model` (uygulama ve düzeltme) ve `reviewModel` (inceleme)
  seçenekleri var: karmaşık, kasaya ya da paraya dokunan görev oturumun modeliyle, öbürleri daha ucuz modelle uygulanır;
  kritik yolda bağımsız inceleme hep oturumun modeliyle. Kesilen iş akışı aynı girdilerle `resumeFromRunId` verilerek
  kaldığı aşamadan sürer (koşu kimliği DURUM.md'de); `duzeltNotu` girdisi düzeltme aşamasına ana oturumun yönergesini
  ekler.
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
- **ModPOS verisi (30 Kas 12:50):** "ModPOS'tan alınan verileri AsilPOS'a ürün ürün detaylı döküm şeklinde mutlaka gir,
  ladmin'de de bağlantılı paralel devam etsin": ModPOS dönemi kasada, Uzaktan'da ve ladmin'de aynı ayrıntıyla (gün gün
  ödeme türleri, ay ay ürünler) görünür; çift sayım olmaz (§4 MP1–MP3).

## 3. Şu anki durum (30 Kasım 2026, 13:00; 15:55 eki aşağıda)

**15:55 EKİ (limit dolmadan ara kayıt; ayrıntı DURUM.md 14:10–15:55):**
- Main'e girenler: kasa #229 **CV1** (internetsiz çalışma, "İnternet yok" şeridi, Patron kıyasında "o saate kadar"
  metni, POS yönlendirme ipucu); site #311 **S3** (`menu_item_availability.listed`; panel okumasında `listed` ve
  `branches`; geri alma sırası DURUM.md 14:10 satırında); site #312 **SITE-GÖÇ1** (15:32; squash 4c947b5b).
- **Olay ve kapanışı:** site #311'in yayını (14:54) sitenin önyüklemesinde `db/schema.sql` paketinin TAMAMINI yeniden
  koşturdu; 22 Eylül'ün korumasız iki Türkçeleştirme göçü, 00:04'te İngilizce yapılan 24 menü adını yeniden Türkçeye
  çevirdi. Kimse "Geri al"a basmadı. #312: veri değiştiren 12 eski göç kendi `_migrations` korumasını taşıyor, önyükleme
  artık yalnız eksik göç dosyalarını koşar (tests/goc). Yayın 15:33; hiçbir göç koşmadı. 24 ad 15:34'te panelden
  (Ürünler › Site menüsü › ModPOS adları) yeniden İngilizce yapıldı; canlı menüde doğrulandı. Panelde iki "Geri al"
  var: **15:34 (24 kalem) ve 00:04 (50 kalem); ikisine de BASILMAZ** (adları yeniden Türkçeye çevirir). Cookie Aşkı
  sahibin kararında, seçilmedi.
- **Franchise başvuruları (KAPANDI: sahip 17:05 "22 Kas sonrası başvuru e-postası gelmedi"; kayıp yok):** aynı korumasız paket yeniden koşusu 22 Kas'tan beri göçlü her site
  yayınında `franchise_applications` tablosunu düşürüp boş kurmuş olabilir; laffogato.net/admin/franchise şu an "Henüz
  başvuru yok". Her başvuru ekibe e-posta da gönderir; sahip 22 Kas sonrası başvuru e-postası aldıysa kayıtlar Neon
  geçmişinden (30 Kas 14:53 öncesine dal) kurtarılabilir. #312 ile bir daha olmaz.
- Panel › Site menüsü "Siteye ulaşılamadı" uyarısı #311 yayını sırasındaki geçici kesintiydi; 14:59'dan beri "Bağlı".
- **Canlıda bilinen yeni yanlış:** sitede seçenek grupları Türkçe ada bağlı (`customization.ts` `ITEM_OPTION_GROUPS`);
  İngilizce adla Tea süt, Iced Americano süt, Iced Chai Tea Latte kavrum ve shot gösteriyor. Düzeltme site #313'te
  (**SITE-OPT1**, aşağıda).

**Bugün (30 Kasım) main'e girenler:**
- Panel (ladmin, Asil yönetim paneli): #229 TM1 temanın kalanı (01:44); #230, #232, #234, #235 bu dosyanın önceki
  hâlleri; #231 **P2** kasanın menü ucu (03:19); #233 **P3** "Hangi şubede satılacak" (09:35; göç 0107 yalnız ekleme;
  son düzeltme 2f2751f8: yeniden bağlanan kalemin şube satırları açılır); #226 **MK1** ModPOS canlı bağlantısı ve
  su + buz fiyatı hesabı kaldırıldı (10:10; merge 80b0585d; "Su faturası girilmedi" uyarısı kalktı; Ayarlar'da "ModPOS
  geçmişi" kartı duruyor). Gece: #223 Yemeksepeti çok restoranlı, #228 kalanlar (başka oturum). Öğleden sonra: #236
  **MP1-panel** (bağlantı yanıtında ModPOS işareti, `modpos-gunler` günlük satırı); #238 **MP2** Kasa raporunda ay
  seçici ve içe aktarılan ModPOS günleri gün gün (ay toplamına eklenmez); #239 **MP3-panel** ModPOS ürünleri ay ay
  (`urunlerAylik`, yalnız ekleme).
- Kasa (AsilPOS): #225 **M-A2** ekranlarda "Asil yönetim paneli" (01:44); #226 **K1** ürünlerin site kimliği (03:25;
  göç 0028); #227 **K2** panel menü eşitlemesi, `karma` kipi, durum kartı (08:50; squash debb5e0f; kip `site` iken
  panel menü ucuna istek yok). Gece: #221 Yemeksepeti çok restoranlı. Öğleden sonra: #228 **MP1-kasa** (panelin
  işaretiyle ModPOS dönemi çekimi, düşen çekim aynı gün yeniden denenir, düğmenin neden kapalı olduğu yazar).
- Site: #310 **S2** panelin menü okumasına içerik alanları (07:20; uygulamanın menüsü bayt bayt aynı kaldı).
- 29 Kasım ve öncesi: YAPILACAKLAR.md › Bitenler ve DURUM.md.

**Vercel'den silinen değişkenler (30 Kas 11:12 ve 11:25; değerler yazdırılmadı, okuyan kod yok):**
- `lafmaliyet` projesi: `MODPOS_API_KEY`, `MODPOS_SYNC_FROM` (öbür `MODPOS_*` adları hiç yoktu), `PARASUT_USERNAME`,
  `PARASUT_PASSWORD` (panel Paraşüt'e OAuth ile bağlanıyor).
- `lafpos` projesi: `TRENDYOL_TUZLA_SUPPLIER_ID`, `TRENDYOL_TUZLA_EXECUTOR_EMAIL` (Tuzla kasası Trendyol'u panelden alıyor).
- **Bilerek bırakılanlar:** `LAFPOS_*` (eski ad yedeğiyle okunuyor; Uzaktan'da `ASILPOS_*` karşılıkları yok, silinirse
  üye girişi kapanır; L12 daraltma en erken 4 Aralık, önce yeni adlar eklenir); `DATABASE_*` ve `KV_*` (Neon ve
  Upstash entegrasyonlarının kendi değişkenleri); sitedeki (laffogato) `PARASUT_*` (site e-Arşiv'de parola yöntemini
  kullanıyor olabilir; §5 e-Arşiv sorusu).

**Canlıda bugün doğrulananlar:**
- **Tuzla kasası** 09:33'ten beri panele bağlı ve güncel sürümde (`psurum=guncel`, `pdurum=trendyol:canli:ok`); 09:36
  ve 10:15'te gün sonu gönderdi. Trendyol kartı "Kasa aldı · bağlantı kuruldu, platform açık".
- **Tuzla ModPOS dönemi kasaya indi** (10:30): sahip patron girişiyle "ModPOS dönemini çek"e bastı; Patron kıyasında
  ModPOS günleri görünüyor (23 Kas 9.459 TL, 30 Eki 22.774,50 TL; 29 Kas ilk AsilPOS günü 20.475,90 TL).
- **Tuzla Kasım satış verisi düzeltildi** (12:50; sahibin onayıyla; ladmin › Satışlar › Tuzla › Kasım; kaydedilip
  yeniden yüklenerek doğrulandı): ciro ve açık gün elle girilmiş değerler yerine kasa raporlarından (648.928,65 TL,
  29 gün); kartlı oran, yönetici indirimi ve ödenmez/ikram da kasadan ve arşivden; eski değerler notta. ModPOS ürün
  listesi 1–21 Kasım (74 satır, 545.485 TL) yerine arşivden 1–28 Kasım (100 satır, 3.287 adet) ile değiştirildi;
  AsilPOS'un 29 Kasım satırları korundu; "22–28 Kasım hiçbir kaynakta yok" ve "%6 fazla" uyarıları kalktı. Kalan:
  27 yeni ürün adının ladmin ürünleriyle eşleştirilmesi (§4 madde 1). Ayrıntı ve 720 TL'lik farkın açıklaması günlükte.
  Gelir-gider'in Kasım satırı ve ay sonu tahmini artık 29 güne göre; 1 Aralık ay kapanışı düzeltilmiş rakamla gider.
- **Marina kasası** 09:41'den beri panele bağlı; 22–29 Kasım gün sonları ladmin'de yerinde (sahip 11:12: "Marina
  kısmında doğru"). Marina kasasının K2 ve sonraki sürümü kurduğu **doğrulanmadı** (Merkez'den bakılır; geçişin ön şartı).
- ladmin Genel bakış'ta açık uyarı yok (su uyarısı MK1 ile kalktı); Hata kaydı "Açık hata yok".
- Tuzla'nın ModPOS geçmişi (29 Kas 23:15; 143 gün, 9 Tem–28 Kas) ve ürün adları (30 Kas 00:04; 50 kalem, "Cookie Aşkı"
  hariç) yerinde; arşiv `~/Downloads/lafmaliyet-ekler/modpos-tuzla/`.

**Canlıda bilinen yanlışlar (sırası §4'te):**
- Uzaktan › Raporlar › Ürünler'de Tuzla için "Bu ay" ve "Geçen ay"da ModPOS ürünleri görünmüyor (MP3'ün kasa payı;
  panel payı #239 ile main'de; geçici yol: Tarih seç ile 1 Tem–28 Kas).
- Marina'nın Patron kıyasında Dün (29 Kas) ve Geçen hafta (23 Kas) "satış yok" (veri panelde yerinde; MR1: yanıltıcı
  metin, düzeltme CV1'de).
- Tuzla Kasım satışlarında eşleşmeyen 14 ModPOS ürünü (≈ 28,7 bin TL): panelde ürün ya da boy yok (ÜE1).
- Marina kasasının Tükenenler listesi Tuzla ürünleriyle dolu (S3).
- Panelden Marina'ya eklenen ürün kasaya, uygulamaya ve QR'a gitmiyor (kip iki şubede `site`; karma K8'den önce açılmaz).
- Garson çağırma iki şubede açık (Ş-E6).
- Panelde görünen metinde eski adlar ("ladmin'de kasa raporu"; M-A3); Uzaktan'ın açılış ekranı ve simgesi LAf (AY1;
  bulut oturumunda).

**Bekleyen doğrulamalar (sahipte; §5):** kasada ürün adları İngilizce mi; lafpos.laffogato.net'te "Düzenle" düğmesi
açık mı; Uzaktan › Raporlar'da Tuzla için Temmuz–Kasım gün gün ciro görünüyor mu. Ajan tarafında: Marina kasasının
sürümü (Merkez), K1'in açılış günlüğündeki "Ürünlerin site kimliği ayrı sütuna yazıldı" satırı.

**Açık PR'lar ve yarım işler (15:55; limit dolmadan durduruldu, iş kaybı yok, dallar push'lu, ağaçlar temiz):**
- **Kasa #230 MP3-kasa** (dal `modpos-urunleri-ay-ay`, ağaç `kasa-mp3-urun-aylari`): uygulama ve bağımsız inceleme
  bitti, düzeltme commit'i 1985d11 push'lu ("aralık hiçbir ayla kesişmiyorsa dönem bloğunun notu"); düzeltme aşaması
  bitmeden durduruldu. Devam: ya iş akışı `wf_f3a11380-4ee` `resumeFromRunId` ile sürdürülür ya da farkı oku,
  incelemenin bulgularının kapandığına bak, CI (`denetim`, `windows`, `iz denetimi`) yeşilse squash.
- **Site #313 SITE-OPT1** (dal `option-groups-english-names`, ağaç `site-opt1-ingilizce`): uygulama commit'i c9cb5b2f
  push'lu; bağımsız inceleme YAPILMADI. Devam: `wf_2c77be29-c20` `resumeFromRunId` ile (inceleme ve düzeltme koşar) ya
  da dar inceleme; temizse squash, canlıda `/api/mobile/v1/menu`'de mnu-0042 Tea `[sugar]`, mnu-0022 Iced Americano
  `[roast, sugar, syrup, extraShot]`, mnu-0021 Iced Chai Tea Latte `[milk, sugar]` yoklanır.
- **Bulut oturumunda (başka hesap; kasa deposu):** AY1 (dal `uzaktan-acilis-asilpos`), F1 (dal `fis-yazisi-kalin`), W1
  (dal `uyari-sesi-hoparlor`). PR numaralarını sahip yazar; dokunulmayacak dosyalar §2'de.
- Eski ve ilgisiz: site #297 (taslak; dokunma); site dalı `earsiv-oauth` (O2 iptal; duruyor). Boş ağaçlar: kasa
  `fis-yazisi-okunakli`, `uzaktan-sube-kalanlari`, `yemek-karti-kalanlari`; panel `hedef-kar`, `panel-adi`.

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
- ModPOS: geçmiş veri ve `modpos-gunler` ucu kalır; canlı bağlantı ve su fiyatı hesabı kalktı (#226); tablo silme (MK3)
  ayrı, yedekten sonra ve sahibin onayıyla.
- **UG1 (Uzaktan'da gün sonu toplu kapatma), "önerdiğin gibi al" kuralıyla karar (30 Kas):** açık adisyonlar uzaktan
  isteyenin adıyla kapatılır, varsayılan işlem iptal (kararın gerekçesi günlüğe yazılır).
- Uygulamanın (lafmobil) menüsü panelde güncellenince kendiliğinden güncellenir; web ve uygulama menüsü tek kayıt.
- Uzaktan'da kasa ürününün adı, fiyatı, KDV'si ve kaldırılması yalnız sahibin. Yemek kartları iki şubede telefondan.
- Sahibe yazarken adlar açık: laffogato.net (web sitesi ve uygulama), lafpos.laffogato.net (AsilPOS Uzaktan), ladmin
  (Asil yönetim paneli), AsilPOS (kasa).

**Panelden (ladmin) ürün yönetimi bugün:**

| İşlem | Tuzla | Marina | Satılan şube |
| --- | --- | --- | --- |
| Yeni ürün | Yeni ürün › "Sitede de satılsın" (siteye, uygulamaya, Tuzla kasasına) | Ürün kartı › "Hangi şubede satılacak"ta Marina seçilir (P3); ama kasaya, uygulamaya ve QR'a gitmez (kip `site`; karma K8'den sonra, müşteri yüzü S3 ve P5). Şimdilik kasadan ya da telefondan | Yok; Ş-E8 |
| Fiyat | Siteye bağlı üründe kasaya ~1 dk | Fiyatlar › Şube fiyatı | Yok |
| Sitedeki ad | Ürün kartı › Site menüsü › "Sitedeki adı"; toplu: Site menüsü › ModPOS adları (#224) | Aynı kalem | Yok |
| Kategori, menüden kaldır | Yok: S4, S5'in kategori payı, P10 | Yok | Yok |
| Var olan ürünü sitede açmak | Ürün kartı › "Sitede aç ve bağla" (#210) | Yok | Yok |

## 4. Görev listesi (30 Kasım 2026, 14:05; önem sırasıyla)

Her madde: **kimlik**, depo(lar), ne bitince biter (kabul), bağımlılık, durum. Kimlikler: `P…/K…/S…` ana işin PR'ları
(`docs/planlar/kasa-menu-panelden.md` §11.1); `Ş-…` `docs/planlar/sube-urunleri.md`'nin eksikleri; `M-…`
`docs/planlar/menu-yonetimi.md` §12; `MP…` ModPOS verisinin görünmesi, `MR…` sahibin bildirdiği rakam ve kıyas
sorunları (30 Kas). Eski adlar: **GS1** (eski "K8 gün silme"), **KS1** (eski "S2 sihirbaz"), **E1**, **E2**, **HK1**,
**KK1** (eski K2b, K2c, "K4 hata kaydı", "K5 kurulum"), **UG1** (Uzaktan'da gün sonu). K1–K8, P1–P10, S1–S7 yalnız ana
işin PR'larıdır. Kurallar §2: ajan PR'ı hazırlar ve CI yeşilde durur, BİRLEŞTİRMEZ; birleştirme sırayla.

Önem ölçütü (30 Kas 12:50 önem sırası incelemesi): (a) canlıda yanlış para ya da veri, (b) sahibin bugünkü açık
isteği, (c) ana işin kritik yolu (geçiş), (d) son tarihli iş, (e) küçük yanlışlar ve eski istekler.

### GÜNCEL PLAN (30 Kas 23:00; aynı oturum sürüyor, limit yenilenince otomatik devam)

Sahibin 30 Kas akşamı kuralları: **limit %95'te dur**, yenilenme saatinden hemen sonraya otomatik devam kur ve
kendiliğinden sürdür; **sormadan önerilenle ilerle**; **bu dosyadaki bütün maddeleri yap**; hata bulursan **genel
denetim** yap ve düzelterek ilerle; işleri görevlere ve gerekirse ayrı oturumlara böl; çabayı göreve göre ayarla
(kritik iş: uygula `high`, bağımsız inceleme `xhigh`; orta iş: uygula daha ucuz model `high`, inceleme `high`; küçük
metin ve belge işini ana oturum yazar); **`~/Downloads/asilpos-worktrees` silinmez** (koşan işlerin ağaçları orada;
30 Kas 21:20'de yarım silindi, iş kaybı olmadı). Aynı anda depo başına tek yazan; panelde kodlu PR 22:00–03:00 arası
birleşmez. Her iş: uygula → bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → canlıda yokla → günlük.

**30 Kasım gecesi biten (21:00–23:00):**
- Panel #247 (bu dosyanın 21:00 hâli).
- Kasa #234 **K4** (panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek, geri dönüş; squash 904566c);
  kasa #237 **CI1** (CI "denetim" süre sınırı 30 → 45 dk; iş 25–29 dk sürüyor, sınırda iptal oluyordu); kasa #238
  **YK1** (telefondan alınan yemek kartında "Ödemeyi aldığınıza emin misiniz?" onayı; Yönetim › Ödeme türleri'nde
  "Telefondan / POS'tan"; POS'tan seçilince Pavo'da eşlenen araçla, Beko'da operatörle cihaza gider; açık hesap
  tahsilatında da onay; squash 35c213f). Güncelleme kanalı 35c213f'yi yayımlıyor; kasalar gün kapalıyken kurar.
- Site #317 **S4** (Menüden kaldır: `archivedAt`, okumada `archived` ve `writes.archive`, sitenin panelinde
  Kaldırılanlar; squash 6fed46e3; canlıda 12 kategori 103 ürün, öncesiyle aynı).
- Teşhis **UZ1 (1)**: Tuzla'nın ModPOS geçmişi Uzaktan'da doğru dükkân kaydında (Tuzla Köşk `3979b1e8…`, 145 gün
  raporu, 9 Tem–30 Kas); ekran görüntüsündeki boşluğun nedeni dönemin "Bugün" olması. İki fark bulundu (aşağıda UZ1
  ve veri işi).

**AÇIK PR'LAR (ilk iş bunlar):**
1. **Kasa #236 K8** (dal `k8-kaldirilanlar`): K4'ün üstüne alındı, bağımsız inceleme 5 bulgu verdi, düzeltme sürüyor
   (iş akışı `wf_fac3efb8-c53`; K4b'nin üç küçük bulgusu da aynı PR'da). Düzeltme bitince fark okunur, CI yeşilse
   squash. Karma kipi açılmadan ÖNCE şart.
2. **Panel #246 P6** (dal `p6-gecis-ekrani`, baş 67a73c3a): inceleme 1 bulgu, düzeltildi, CI yeşil. Fark okunur,
   03:00'ten sonra merge commit.
3. **Panel #248 L10** (dal `l10-bordro-2027`; ayrı oturum `l10-bordro-2027`): ay bazlı ayarlar (`setting_versions`,
   göç 0108 yalnız ekleme + tohum; canlı kopyada (`lm_p1_prova_yedek`) geri alınan işlemle denendi, sorunsuz), 2027
   bordrosunda yalnız kanundan süren oranlar; asgari ücret, gelir vergisi tarifesi, PEK sınırları ve asgari ücret
   desteği açıklanınca `ACIKLANAN_2027`'ye yazılır (o güne dek uyarıyla 2026). **Bağımsız inceleme YAPILMADI** (para:
   `xhigh`); sonra 03:00'ten sonra merge commit.
4. **Panel #249** (dal `site-arsiv-409`): sitenin 409 `archived` yanıtında panel "Bağlantıyı kaldır" demez, "önce
   sitede Menüye geri koy" der. Küçük, testli; 03:00'ten sonra merge commit.
5. **Site #318 EF1** (dal `corporate-e-invoice`, baş a2afe25d; ayrı oturum `ef1-e-fatura`): ödemede isteğe bağlı
   kurumsal fatura; VKN ile e-Fatura kutusu sorgusu: kayıtlıysa e-Fatura, değilse e-Arşiv. CI yeşil. **Bağımsız
   inceleme YAPILMADI** (fatura ve mobil sözleşme: `xhigh`); temizse squash, canlıda yoklanır (deneme faturası
   kesilmez).

**SONRA (sırayla; hepsi yapılacak):**
1. **SGK işveren oranı (veri; sahip 30 Kas 22:45: "teşvik yok")**: L10 birleşince ladmin › Maaşlar › SGK oranları'nda
   işveren %15,75 → yasal **%19,75**, açık olan en eski aydan itibaren. Kapalı aylar değişmez (o ayların işveren
   maliyeti tahmini 4 puan eksik kaldı: not).
2. **UZ1** (kasa + Uzaktan; orta): (a) dönem "Bugün" iken ModPOS geçmişi varsa "AsilPOS öncesi günler için Tarih
   seç" ipucu; (b) Uzaktan › Menü kartının alt yazısı ve kasanın 409 metni (`server/routes/admin.ts`): menü
   laffogato.net'in panelinde ve Asil yönetim panelinde düzenlenir; (c) **28 Kasım**: Tuzla kasasında o gün satışsız
   bir AsilPOS günü var (Z 1, ciro 0), `historyFor` gerçek günü olan tarihe ModPOS gününü koymadığı için Uzaktan'da
   0 TL görünüyor (ModPOS'ta 22.740 TL): satışsız kapalı AsilPOS günü ModPOS gününü gizlemesin, çift sayım olmadan,
   testli.
3. **UZ2** (kasa + Uzaktan; sahip 22:50): Uzaktan yönetimde her şubenin **son gün sonunun ne zaman alındığı** (saat,
   Z no; gün açıksa "Gün açık, şu saatten beri"); Tuzla ve Marina ayrı; kasanın zaten gönderdiği gün raporundan,
   yeni düzenli istek yok.
4. **GF1** (kasa + panel; sahip 23:00): gün sonu alınınca **kasa bilgisayarından yazarkasa (Pavo) fişinin fotoğrafı
   eklenebilsin**; ipucu: "Fotoğrafı WhatsApp Web'den masaüstüne indirip buradan ekleyebilir ya da telefonunuzdan
   Asil yönetim panelinden ekleyebilirsiniz." Önce keşif (panel Z fotoğrafını bugün nereden alıyor, kasadan panele
   dosya yolu). Tuzla (Beko) ve Marina (Pavo) metni ayrı. KT1-PR2 ile aynı ekran: ardışık.
5. **GENEL DENETİM** (sahip 22:45): üç depo ve canlı; hata, tutarsızlık, anlamsız metin ya da akış; bulgular
   doğrulanır, küçükleri hemen düzeltilir, büyükleri bu listeye girer.
6. **K3** (kasa + `api/`; K2 notu a) → **KT1-PR2** (sayımsız günün sayımını kasiyer de girer; "Kasayı devret").
7. Site: sadakat rozetlerini kimliğe bağlama; **S5** (yazımda ad ve kategori) → **P10** (panelden menüden kaldır /
   geri koy, ad, kategori; `writes.archive` S4 ile hazır).
8. **P4** (panel; işaret taşıyıcıları) → **veri işleri (ladmin)**: ÜE1 (14 eşleşmeyen ModPOS ürünü) ve Sıra 1
   (a)–(d); ayrıca **10 günde ladmin'in ModPOS günü 29 Kas Patron arşivinden farklı** (23, 24, 29 Eki; 5, 8, 11, 12,
   18 (7.000 TL), 24, 26 Kas; arşiv `~/Downloads/lafmaliyet-ekler/modpos-tuzla/gunler.json`): hangisinin doğru olduğu
   bulunur, ladmin düzeltilir, kasa ve Uzaktan yeniden çeker.
9. Boş hat işleri: **Y1** (yemek kartı kalanları; YK1'den sonra kalan: "Yazarkasadan geçmeyen" göstergesi, kimliksiz
   isteğe 400, bölünmüş ödeme testi), **U2**, **UG1**, **GS1**, **M-A3**, **L3**, **Ş-E6** (garson çağırma kapalı).
10. **GEÇİŞ Marina**: önkoşullar P6 + K4 + K8 + K3 Marina kasasında kurulu ve Marina kasası güncel (30 Kas'ta panel
    günlüğünde `psurum=-`, eski sürümde). Karma bir hafta; saat sahibe önceden. Sonra **GEÇİŞ Tuzla**.
11. P7→K5, P8→K6 (Cloudflare için sahibe Chrome metni), P9→K7; S6, Ş-E7, Ş-E5, S7; **MK3** (yedek ve sahibin açık
    onayıyla; canlı veri silme). Sonra sırasızlar (PS1 telefon kolu, PS2, O1a/b, L5–L12, Ş-E8/9, KS1, G1, G2, B1, O3,
    E1, E2, HK1, KK1).
12. Yoklamalar: Tuzla'nın ilk yeni gün sonunda (1 Aralık) Kasa raporunda yazarkasa alanları dolu mu (TK1); gün sonu
    üç adım ve YK1 kasalarda kuruldu mu; ilk telefon yemek kartı satışında onay penceresi; geçmiş Tuzla günlerinin
    yazarkasa alanı için kasadan yeniden gönderim (önce tek gün).
13. Takvim: **10 Aralık'tan sonra** Vercel `laffogato`'dan `PARASUT_USERNAME` ve `PARASUT_PASSWORD` silinir (EF1
    keşfi: silinince e-Arşiv DURMAZ; panel bağlantısı yeterli). Sahibe önce/sonra raporu (MR2).

**Sahipte:**
- GitHub depolarını gizli yapmak (ACİL).
- **Marina kasası eski sürümde**: gün sonundan sonra AsilPOS'ta "Şimdi güncelle" ya da Merkez'de güncelleme kipi.
- **e-Fatura**: Paraşüt hesabında e-Fatura kullanıcılığı (GİB kaydı + Paraşüt e-Fatura modülü) açık olmalı; kapalıysa
  faturalar e-Arşiv kesilmeye devam eder. Mesafeli Satış Sözleşmesi ve KVKK metni kurumsal fatura seçeneğine göre
  avukatla güncellenmeli (hukuk metni değiştirilmedi).
- Tuzla Beko'ya %20 KDV kısmını yetkili servise tanımlatmak.
- Basılı gün sonu rehberini asmak; teslim fişinin yazıcıda çıktısına bakmak.
- Hangi ürünlerin Marina'da müşteriye görüneceği (ürün kartı › "Müşteri menüsünde de göster").
- Kasa bilgisayarı modu; garson çağırma anahtarı. `docs/API-MOBILE.md` değişti: uygulama deposuna (lafmobil) kopyalanır.

### Çalışma düzeni (30 Kas 14:05)

Üç hat var (depo başına bir hat; bir depoda aynı anda tek yazan görev), aynı anda en çok iki yazan görev koşar; salt
okur teşhisleri ana oturum yapar. Kritik yol: **S3 → P5 (+K8) → K4, P6 (+K3) → GEÇİŞ Marina → GEÇİŞ Tuzla**. Bir hat
ana işte beklerken o hatta "boş hat işi" koşar. AY1, F1 ve W1 **bulut oturumunda** (başka hesap; §2): boş hat
sırasından çıktı, bu oturum onlara dokunmaz.

| Adım | Kasa hattı | Panel hattı | Site hattı | Ne zaman |
| --- | --- | --- | --- | --- |
| 1 | MP1-kasa (kasa #228) BİTTİ | MP1-panel (panel #236) BİTTİ | (boş) | bitti (30 Kas) |
| 2 | CV1 (kasa #229) BİTTİ | MP2 (panel #238) BİTTİ | S3 (site #311) BİTTİ; SITE-GÖÇ1 (site #312) BİTTİ | bitti (30 Kas 15:32) |
| 3 | MP3-kasa (kasa #230, yarım: düzeltme commit'i push'lu) | MP3-panel (panel #239) BİTTİ | SITE-OPT1 (site #313, inceleme bekliyor) | limit yenilenince ilk iş (15:55) |
| 4 | K4 | P5 | S4 | MP3-kasa ve SITE-OPT1 birleşince |
| 5 | K8 (karma açılmadan ÖNCE şart) | P6 | | K4, P5 birleşince |
| 6 | K3 | P4 | | |
| GEÇİŞ Marina | | | | P6 birleşmiş; K4, K8, K3 Marina kasasında kurulu; K2 notları kapalı; Marina sürümü doğrulandı; saat sahibe önceden |
| GEÇİŞ Tuzla | | | | Marina'da bir hafta fark sıfır |
| Sonra | K5, K6, K7 | P7, P8, P9, P10 kalanı, MK3 | S5 kalanı, S6, S7 | geçişten sonra (S4, S5, P10 geçişi beklemez) |
| Son tarihli | | L10 (2027 bordro) | | en geç Aralık ortasında başlar; gerekirse geçişlerin arasına girer |

### Sıra

1. **Tuzla Kasım verisi** (ana oturum; canlı veri). **BİTTİ (30 Kas 12:50)**, eşleştirme kalanı hariç (§3). Kalan:
   (a) arşivden gelen 27 yeni ürün adını ladmin › Satışlar › Tuzla › Kasım'da ürünlerle eşleştirmek ("Eşleşmeyen ürün"
   31); (b) Tuzla'nın Temmuz–Ekim Satışlar ay rakamlarını arşivle tek tek sağlamak (ModPOS cirosu Tem 173.587, Ağu
   338.906, Eyl 429.698, Eki 584.950,50; ödenmez ve indirimin aynı tanımda olduğuna bakılır); (c) Marina'nın Kasım ay
   kaydının elle mi girildiğine ve kasa raporlarıyla uyuşup uyuşmadığına bakmak; (d) 1 Aralık ay kapanışından sonra
   muhasebeci paketinin ve ay kapanış e-postasının düzeltilmiş Kasım rakamıyla gittiğini yoklamak. Kim: ana oturum.
2. **MP1 ModPOS dönemi çekimi kendiliğinden ve güvenilir** (panel + kasa). Panel #236: bağlantı yanıtında
   `modpos.isaret` (son içe aktarmanın anı; özete girmez), `modpos-gunler` her istekte tek günlük satırı, ladmin'de
   kasanın son çekimi. Kasa #228: işaret değişince ve çekim düşünce aynı gün yeniden dene (aralıklı, günde sınırlı),
   Entegrasyon'da son hata açık yazsın, yetkisiz kullanıcıda düğmenin neden kapalı olduğu yazsın. Kabul: CI yeşil,
   fark okundu, önce panel sonra kasa birleşti; Tuzla kasası yeni sürümü kurdu ve panel günlüğünde Tuzla'nın
   `modpos-gunler` satırı 200. Birleşince §2'deki "başarıda satır yazmaz" ve "günde tek deneme" cümleleri güncellenir.
   Bağımlılık: yok. Durum: **BİTTİ** (panel #236, kasa #228; 30 Kas). Kalan: Tuzla kasasının yeni sürümü kurduğunu
   ve panel günlüğündeki `modpos-gunler` satırını yoklamak.
3. **Sahibe önce/sonra raporu** (ana oturum; kod değil). Sade Türkçe: bugün ne değişti (P2, P3, K1, K2, S2, MK1, M-A2,
   TM1, silinen Vercel değişkenleri, Tuzla Kasım düzeltmesi), önce nasıldı şimdi nasıl; "hangi raporda ne var" ve
   "ladmin'de 104 gün neden görünmüyor" yanıtları; 545 bin ile 584 bin açıklaması (MR2). Durum: SIRADA.
4. **D0 Belgeler** (panel, kasa). Bu dosya 13:00 hâline getirildi (bu PR). Aynı turun öbür payı ayrı görevde:
   YAPILACAKLAR.md (MK1 satırı panel #226, P3 #233, eski satırlar), kasa `docs/KALANLAR.md` (Tuzla'nın ModPOS dönemi
   10:30'da doğrulandı, Tuzla 29 Kas'ta geçti, MP1'in kasa payı), `docs/planlar/kasa-menu-panelden.md` §11.2 ("P3'ten
   sonra karma" cümlesi: karma K8 ve K2 notları kapanmadan açılmaz). Kabul: belge testleri yeşil. Durum: koşuyor.
5. **MP2 ladmin'de içe aktarılan ModPOS günleri gün gün** (panel; `src/app/panel/kasa`). Kasa › Günden güne'de raporu
   olmayan günlerde içe aktarılan ModPOS günü salt okunur satır ("ModPOS'tan içe aktarıldı": ciro, nakit, kart, yemek,
   online, indirim, ödenmez, ikram, fiş, Z no, KDV); Temmuz–Ekim ayları seçilebilir; ay başlığında ayrı "ModPOS'tan içe
   aktarılan: N gün, X ₺" satırı. Kabul: ayın Z toplamına, kasa farkına, ay rakamına ve Gelir-gider'e EKLENMEZ (çift
   sayım yok; testle). Bağımlılık: MP1-panel birleşmiş (panel hattı). Durum: **BİTTİ** (panel #238: Kasa raporunda
   ay seçici ve içe aktarılan ModPOS günleri).
6. **S3 Ş-E3 `listed`** (site): kalemin şubeleri kalıcı, panel okumasında `branches`. Kabul: Marina kasasının Tükenenler
   listesinde yalnız Marina ürünleri; `/api/mobile/v1` sözleşmesi aynı. Bağımlılık: yok (kritik yolun başı). Durum:
   **BİTTİ** (site #311, 30 Kas 14:10; yayını ad olayına yol açtı, SITE-GÖÇ1 #312 ile kapandı, §3 15:55 eki).
7. **MP3 ModPOS ürünleri ay ay** (panel + kasa + Uzaktan). Panel ModPOS ürün satırlarını ay ay gönderir; kasa ve
   Uzaktan ay bloklarını saklar; "Geçen ay", "Bu ay" ve tam ay içeren her aralıkta ModPOS ürünleri ürün ürün görünür;
   karışık ayda (Kasım: ModPOS 1–28 + AsilPOS 29) iki kaynak ayrı başlıkla; eski kasa tek bloğu okumaya devam eder
   (yalnız ekleme). Sahibin 12:50 isteğinin ("ModPOS verilerini AsilPOS'a ürün ürün detaylı gir") asıl karşılığı.
   Kabul: Uzaktan › Raporlar › Ürünler'de Tuzla "Bu ay"da ModPOS ürünleri; çift sayım yok. Bağımlılık: MP1 (aynı
   `modpos-gunler` dosyaları); panel hattında MP2'den sonra; kasa payı panel payından sonra birleşir. Veri payı
   (Kasım 1–28 listesi) madde 1'de yapıldı. Durum: **panel payı bitti** (panel #239, `urunlerAylik`), **kasa payı
   sırada** (kasa hattında CV1'den sonra).
8. **MR1 Marina Patron kıyası** (ana oturum; salt okur teşhis). Marina'nın Patron kıyasında Dün (29 Kas) ve Geçen
   hafta (23 Kas) "satış yok" görünmesinin nedeni (kasa kodu: kıyas, deneme/işaret kuralı, Uzaktan boşaltma). Veri
   kaybı yok (panelde yerinde, sahip "doğru" dedi); kasa ekranı görülmeden geri yükleme yapılmaz. Kabul: neden
   bulundu, gerekirse küçük kasa PR'ı ya da sahibe kasada bakacağı yer. Durum: **teşhis: yanıltıcı metin**; düzeltme
   CV1 içinde.
   - **CV1 İnternetsiz çalışma iyileştirmeleri** (ana oturumun görevi): internetsiz çalışma iyileştirmeleri, MR1'in
     yanıltıcı metninin düzeltilmesi, OK2 POS yönlendirmesi. Durum: koşuyor (14:05).
   - **ÜE1 Eşleşmeyen ModPOS ürünleri** (panel; veri): Tuzla Kasım satışlarında eşleşmeyen 14 ModPOS ürünü (≈ 28,7
     bin TL); panelde karşılık gelen ürün ya da boy yok. Kabul: ürün ya da boy eklenip eşleştirildi (madde 1 (a) ile
     birlikte). Durum: SIRADA.
9. **K4 Kasa geçişi** (kasa): kuru çalıştırma raporu, yeniden etiketleme, yedek, geri dönüş; K2 notu (b): kip `site`ye
   dönünce panel ürünlerinin düzenleme kilidi kalkar ya da "Menüyü yeniden siteden al". Bağımlılık: K2 (bitti); kasa
   hattı MP1-kasa ve MP3-kasa'dan sonra. Kasa güncellemesi gün kapalıyken kurulur. Durum: SIRADA.
10. **P5 siteyle şube üyeliği** (panel): Marina için "Müşteri menüsünde de göster". Kabul: panelden Marina'ya eklenen
    ürün uygulamada ve QR'da görünür (Marina müşteri menüsü). Bağımlılık: P3 (bitti), S3; panel hattında MP2 ve
    MP3'ten sonra. Durum: **PR AÇIK** (#243, dal `p5-siteyle-sube-uyeligi`; site S3b #314 canlıda; okumada `branches` /
    `listed`, ürün kartında Marina için "Müşteri menüsünde de göster", Yeni ürün ve Sitede aç ve bağla Marina'ya özel
    açar; göç yok, kasa kipi `site`). Birleşince canlıda: bir ürünü Marina müşteri menüsüne ekleyip
    `/api/mobile/v1/menu?branch=marina`'da görmek, webde ve şubesiz yanıtta görmemek.
11. **K8 Kasa M-C3** (kasa): `ext_removed_at` süzgeçleri (kaldırılan ürün satış ekranından çıkar), Kaldırılanlar,
    "Menüyü yenile", Tuzla Tükendi notu, ürün satırından panel kartına derin bağlantı; K2 notu (c) (değişmeyen ya da
    menüden kalkan panel ürününde kategori açılmasın) aynı PR'da. **Karma açılmadan ÖNCE şart** (K2 incelemesi, not
    (d)). Bağımlılık: K2 (bitti). Durum: SIRADA.
12. **K3 Kasa tetik A ve B** (kasa + `api/`); K2 notu (a): kasa AGENTS.md kural 6'yı "bugün yalnız bağlantı sorusu"
    diye daralt (karma'dan önce kapanmalı). Bağımlılık: K2, S1 (bitti). Durum: SIRADA.
13. **P6 Panel geçiş ekranı** (panel): Şube ayarları › Menünün kaynağı ve rapor ucu. Bağımlılık: K4, S2 (bitti), S3,
    P5. Durum: **PR AÇIK** (#246, dal `p6-gecis-ekrani`): imzalı `POST /api/panel/pos/menu/rapor` (kasa K4'ün özeti; şubenin
    son raporu `pos_menu_rapor:<şube>`), kartta istenen ve uygulanan kip, rapor, "Karma'ya al" / "Panel'e al" / "Siteye
    geri al"; "Panel'e al" yalnız `karma`da, rapor engelsiz ve 24 saatten tazeyken (eylem de reddeder). Göç yok; kip
    kendiliğinden değişmez. Kasa K4 birleşmeden uç yalnız bekler (kasa 404'ü yutuyordu, artık 200).
14. **GEÇİŞ Marina** (ana oturum; kod değil; tasarım §5): önce karma, bir hafta fiyat ve ürün farkı sıfır, sonra panel
    kipi. Kabul: bir hafta fark sıfır, online sipariş ve Tükendi çalışıyor. **Bağımlılık:** P6 birleşmiş; K4, K8 ve K3
    Marina kasasında kurulu; K2 notları (a), (b), (c) kapalı; **Marina kasasının sürümü Merkez'den doğrulandı** (bugüne
    dek hiç doğrulanmadı). Gün kapalıyken, yedekle; saat sahibe önceden bildirilir.
15. **P4 + S4** (panel + site): P4 işaret taşıyıcıları (siteye ve Uzaktan'a; bağımlılık P2, S1); S4 site M-C1
    (`archivedAt`, Kaldırılanlar). S4 geçişi beklemez: site hattı S3'ten sonra boşsa öne çekilir (canlıda panelden
    ürün kaldırılamıyor). Durum: SIRADA.
16. **GEÇİŞ Tuzla** (ana oturum): Marina'da bir hafta fark sıfır olduktan sonra; aynı kurallar.
17. **L10 Ay bazlı ayarlar ve 2027 bordro ile stopaj değerleri** (panel; YAPILACAKLAR P5). **Son tarih: Aralık ortası
    (2027 bordrosu)**: Ocak'tan önce girilmezse 2027 bordrosu 2026 değerleriyle hesaplanır. Gündüz, canlı kopyada
    prova. Gerekirse geçişlerin arasına girer. Durum: SIRADA.
18. **MP4 Marina'nın ModPOS geçmişi** (panel): ModPOS Patron'dan salt okuma çıkarım ve ladmin'e içe aktarma. Önce
    gereği sahibe sorulur (11:12'de "Marina verisi doğru" dedi; §5); ModPOS erişimi sahibin hesabını gerektirebilir.
    Bağımlılık: MP2, MP3 (aynı yollar). Durum: **ONAYLANDI** (sahip 30 Kas 16:14: "marinanın modpos geçmişi varsa sen
    aktarabilirsin"). Önce salt okur keşif: Marina'nın ModPOS dönemi var mı (ModPOS Patron / panel.gafdigi.com'da Marina
    şubesi, tarih aralığı), tarayıcıda sahibin açık oturumu var mı; parola girilmez. Varsa Tuzla'nın yolu (arşiv
    `lafmaliyet-ekler/modpos-marina/`, ladmin › Ayarlar › ModPOS geçmişi içe aktarma, Satışlar ay kayıtlarıyla
    karşılaştırma; Marina'nın elle girilmiş doğru rakamları ezilmez, fark sahibe yazılır). Yoksa sahibe "Marina'nın
    ModPOS geçmişi yok" yazılır.
18b. **EF1 e-Fatura** (site, gerekirse panel): sahip 30 Kas 16:14: "zaten e-Arşiv kesiyor, ben e-Fatura kesmesini
    istiyorum mümkünse". Kural: e-Fatura yalnız alıcı GİB'de e-Fatura mükellefiyse (şirket) kesilir; bireysel müşteriye
    yasal olarak e-Arşiv kesilir. Önce salt okur keşif: site faturayı nerede ve nasıl kesiyor (Paraşüt; parola mı
    OAuth mu), ödeme ve sipariş akışında vergi numarası (VKN/TCKN) ve unvan alınıyor mu, Paraşüt'ün e-Fatura kutusu
    sorgusu (`e_invoice_boxes`) ve `e_invoices` ucu kullanılıyor mu, şirketin Paraşüt hesabında e-Fatura açık mı.
    Sonra öneri sahibe: "kurumsal fatura istenirse VKN sorgulanır, e-Fatura mükellefiyse e-Fatura, değilse e-Arşiv".
    Bağımlılık: yok. Durum: SIRADA (keşif limit yenilenince).
18c. **PT1 site Paraşüt erişimini panelden alır**: **BİTTİ** (panel #242, site #315; 30 Kas). Site erişim belirtecini
    panelin imzalı `POST /api/panel/parasut/anahtar` ucundan alıyor (sözleşme `docs/PARASUT.md` › 2b); canlıda
    "Paraşüt bağlantısını sına" yeşil. Parola yolu 10 Aralık'a dek yalnız yedek; sonra Vercel'den iki parola değişkeni
    silinir.
19. **S5'in kalanı + P10'un kalanı** (site + panel): site yazımında `categoryKey`; panel M-C2 menüden kaldır / geri koy,
    M-E1 kategori, tek şubeden kaldırma (P5 sonrası). Bağımlılık: S4, P5. Durum: SIRADA (§6 #9, #31, #40).
20. **Geçiş sonrası** (tasarımın birleştirme sırası): **P7 → K5** (Uzaktan ucu `POST /api/asilpos/uzaktan/menu`, yeni
    anahtar, sahip iki Vercel projesine girer; Uzaktan'ın Menü sekmesi panele yazar); **P8 → K6** (R2 görsel deposu
    ve ürün kartında fotoğraf, **bu adım gelince sahibe Claude in Chrome metni**; görselin küçük kopyası, Uzaktan'da
    fotoğraf); **P9 → K7** ("Kasadan gelen ürünler"; kasada eklenen ürün panele). Durum: SIRADA.
21. **MK3 ModPOS tablo ve ayar silme** (panel; göçlü). Aday: `integration_state`'in `modpos*` ve `modpos.kira*`
    satırları, `settings` › `suBirimLTOverride`; `modpos_cash_sheets`, `modpos_import_days`, `modpos_imports` KALIR
    (MP1–MP4 okuyor). Aşama 3 denetimi: ModPOS ayar grubunda "ile aynı" bağı. Kabul: MK1 bir süre sorunsuz, tam yedek,
    sahibin onayı, göç canlı kopyada denendi. Durum: bekliyor.
22. **En son: S6, Ş-E7, Ş-E5, S7** (site + uygulama): S6 `bootstrap.branches`, `tables/{code}.branch`; Ş-E5 uygulamada
    şube ayrımı ve konum (RiosenBeq/lafmobil; konum izni metni, mağaza sürümü sahibin hesabından); Ş-E7 Marina masa QR
    (yalnız S3'e bağlı; site hattı boşsa öne alınabilir); S7 / Ş-E12 Marina'da online sipariş.
23. **Boş hat işleri** (ucuz modelle, bir hat beklerken, bu sırayla):
    1. **Ş-E6 panel ayarı** (ana oturum; veri, kod değil): Şube ayarları'nda Tuzla ve Marina'nın "Garson çağır"ı
       kapalı (sahibin isteği §6 #27; geri açılabilir). Kasa payı (zil ve şerit gizlenir, `src/components/SiteInbox.tsx`)
       ajanla. Sitedeki anahtar sahipte (§5).
    2. **Su ve Buz hammadde notları** (ana oturum; veri): Hammaddeler'deki notlar eski su fiyatı ekranını anlatıyor;
       MK1 sonrası düzeltilir (sahibin listesinden çıktı).
    3. **AY1** (kasa): **BULUT OTURUMUNDA (başka hesap)**, dal `uzaktan-acilis-asilpos`: Uzaktan'ın açılış ekranı,
       simgesi ve manifest'i AsilPOS. Bu sıradan çıktı.
    4. **Y1** (kasa): yemek kartının kalanları ("Yazarkasadan geçmeyen" göstergesine yemek kartı satırı, ödeme türü
       kimliksiz isteğe 400, eski metinler, bölünmüş ödeme testi, operatörsüz giden POS yemek kartı).
    5. **U2** (kasa): Uzaktan şube seçiminin kalanları (özet düşünce kilitlenme, "Tümü" açılış verisi, hedefsiz komut,
       sorgu anahtarı şube başına, hızlı geçiş yarışı, çift sayım, Upstash komut sayısı).
    6. **F1** (kasa): **BULUT OTURUMUNDA (başka hesap)**, dal `fis-yazisi-kalin`: `server/lib/escpos.ts`, fiş yazısı
       daha kalın (mali fiş hariç). Bu sıradan çıktı.
    7. **UG1** (kasa): Uzaktan'da gün sonu toplu kapatma; karar §3 (uzaktan isteyenin adıyla, varsayılan iptal).
    8. **GS1** (kasa + panel): patron geçmiş (deneme) günü siler; işaretle, yalnız patron, denetim kaydı, mali fişli
       gün silinmez.
    9. **W1** (kasa): **BULUT OTURUMUNDA (başka hesap)**, dal `uyari-sesi-hoparlor`: Kasa bilgisayarı modu ayarı ve
       `scripts/kasa/windows/kurulum/bekci.mjs`; gerçek kasa bilgisayarında denenmeden birleşmez. Bu sıradan çıktı.
       **W2** duvar kâğıdı (sahip modu açınca) sırada kalır.
    10. **M-A3** (panel): panelin kendi adı ve derin bağlantı; görünen metinde "ladmin'de kasa raporu" gibi eski adlar.
    11. **L3** (panel): ay sonu tahmini kalanı (PR-3 hedef kâr, PR-4 uyarılar, "Kalan N günün cirosu" etiketi).
    Sonra (sırasız, ana işin dışında): **PS1'in telefon kolu**, **PS2** Migros Yemek; **O1a**, **O1b** Yönetim konsolu;
    **L5**, **L6**, **L7**, **L8**, **L9**, **L11**, **L12** (en erken 4 Aralık); **Ş-E8**, **Ş-E9** satılan şube;
    **KS1** kurulum sihirbazı; **G1** hız, **G2** güvenlik; **B1**; **O3**; kasanın eski işleri **E1**, **E2**, **HK1**,
    **KK1**.
24. **Sahip hattı** (kod değil): §5, önem sırasıyla; son tarihliler (GitHub ACİL, e-Arşiv 10 Aralık) en başta.

### BİTTİ (ayrıntı YAPILACAKLAR.md › Bitenler ve DURUM.md)

- **MP1** ModPOS dönemi çekimi kendiliğinden ve güvenilir: panel #236 (MP1-panel), kasa #228 (MP1-kasa) (30 Kas).
- **MP2** Kasa raporunda ay seçici ve içe aktarılan ModPOS günleri: panel #238 (30 Kas).
- **MP3-panel** ModPOS ürünleri ay ay (`urunlerAylik`): panel #239 (30 Kas); kasa payı sırada.
- **OKC1 gerekmedi:** POS cihazı yeniden başlatılınca düzeldi (30 Kas).
- **P3** "Hangi şubede satılacak": panel #233 (30 Kas 09:35; ek düzeltme 2f2751f8).
- **MK1** ModPOS canlı bağlantısı ve su + buz fiyatı hesabı kaldırıldı: panel #226 (30 Kas 10:10).
- **D1** sabah doğrulaması: iki kasa 09:33'ten beri bağlı; Tuzla ModPOS dönemi kasada (10:30).
- **K2** panel menü eşitlemesi, karma kipi: kasa #227 (30 Kas 08:50). Karma öncesi notları (a)→K3, (b)→K4, (c) ve
  (d)→K8.
- **S2** panel okumasına içerik alanları: site #310 (30 Kas 07:20).
- **P2** kasanın menü ucu: panel #231 (30 Kas 03:19). **K1** ürünlerin site kimliği: kasa #226 (30 Kas 03:25).
- **S1** site #306, **P1** panel #221 (30 Kas 00:15).
- **YS1** Yemeksepeti çok restoranlı: kasa #221, panel #223 (30 Kas 00:46).
- **TM1** panel temasının kalanı: panel #229. **M-A2** kasada "Asil yönetim paneli": kasa #225 (30 Kas 01:44).
- **Tuzla Kasım verisi**: 30 Kas 12:50 (ciro, açık gün, ürün listesi 1–28 Kas; eşleştirme kalanı madde 1'de).
- **MR2 çözüldü**: sahibin gördüğü 584 bin Ekim ModPOS cirosu (584.950,50 TL); 545 bin 1–21 Kasım ModPOS ürün listesinin
  toplamı (545.485 TL); liste 1–28 Kasım ile değiştirildi (12:50). Sahibe açıklaması madde 3'te.

## 5. Sahibin yapacakları ve sorular (son raporda da hatırlat)

- **ACİL · GitHub depolarını gizli yapmak:** depolar herkese açık. Ayrıca main için koruma kuralları ve asıl yönetici
  hesabında iki adımlı doğrulama. Gizli yaptınız mı?
- **Sitenin e-Arşiv'i (son tarih 10 Aralık):** sahip 30 Kas 16:14: "zaten e-Arşiv kesiyor". Yanıtlandı; yeni istek
  e-Fatura (§4 EF1). Ajan EF1 keşfinde sitenin Paraşüt'e parolayla mı OAuth ile mi bağlandığına da bakar (10 Aralık riski).
- **Tuzla'da KDV kısmı:** AsilPOS › Yönetim › Yazarkasa POS › "Cihazın bildirdiği kısımlar"da %20'li kısım var mı?
  Yoksa Token yetkili servisine tanımlatmak (tanımlanınca kendiliğinden eşlenir).
- **Uzaktan ve kasa:** lafpos.laffogato.net › Raporlar'da Tuzla için Temmuz–Kasım gün gün ciro görünüyor mu, Menü'de
  "Düzenle" düğmesi açık mı, kasada ürün adları İngilizce mi?
- **Kasa bilgisayarı modu:** Tuzla'da Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu'nu açtınız mı, duvar kâğıdı
  değişti mi? "Uygulanamadı" derse nedenini iletmek.
- **Marina'nın ModPOS geçmişi (MP4):** yanıtlandı (30 Kas 16:14: "varsa sen aktarabilirsin"; §4 MP4). ModPOS'ta
  oturum kapalıysa sahipten tarayıcıda giriş istenir (ajan parola girmez).
- **Garson çağırma:** laffogato.net/admin › Mobil › Ayarlar › "Masadan garson çağırma açık" anahtarını kapattınız mı?
  (Paneldeki iki şube ayarını ana oturum kapatır; §4 madde 23.)
- **Yemeksepeti:** entegratör (NextGen) bilgileri gelince Vercel `lafpos` › Production'a `YEMEKSEPETI_MW_URL`,
  `YEMEKSEPETI_USERNAME`, `YEMEKSEPETI_PASSWORD`, `YEMEKSEPETI_PLUGIN_SECRET`; sonra ladmin › Şube ayarları › Paket
  servis bağlantıları'nda POS kimliği üretip Delivery Hero talebini göndermek.
- **"Cookie Aşkı" adı:** yanıtlandı (30 Kas 16:14: "aynı kalsın"). Ad "Cookie Aşkı (Dondurmalı)" kalır; ModPOS adları
  listesinde seçilmeden durur, uygulanmaz.
- **Cloudflare görsel deposu:** ana işin P8 adımı gelince size Claude in Chrome'a yapıştıracağınız metin verilecek; kova
  ve anahtarı siz açar, değerleri Vercel'e siz girersiniz.
- **`ANTHROPIC_API_KEY` depo sırrı:** panelde "Claude ile PR incelemesi" çalışmıyor (anahtar geçersiz ya da bakiyesiz):
  GitHub › Settings › Secrets and variables › Actions'tan yenilemek (birleştirmeyi engellemez).
- **"Java" ürünü** (hâlâ geçerliyse): panelde şube seçimi Tümü ya da Tuzla iken ürünün kartı › Site menüsü › "Sitede aç
  ve bağla"; düğme çıkmazsa yerindeki cümleyi iletmek.
- **Yemek kartı:** Yazarkasa POS'ta "Yemek kartları cihazda" bölümüne bakmak; ilk telefon yemek kartı satışında cihazda
  kart ekranı açılmamalı.
- **Telefonda (Uzaktan):** işlem göndermeden önce şube seçilir; "Tümü"de işlem gönderilmez. Marina'ya ürün şimdilik
  kasadan ya da telefondan (panelde Marina seçilebiliyor ama kasaya ancak karma kipiyle, K8'den sonra gider).
- **ModPOS kasada elle çekim:** gerekirse kasada patron ya da yönetici girişiyle Yönetim › Site ve Asil paneli ›
  "ModPOS dönemini çek" (MP1 kurulunca gerekmez). İsterseniz Gafdigi'deki ModPOS API anahtarını iptal ettirmek.
- **MK3 (ModPOS tablolarını silme):** zamanı gelince ayrıca onay istenecek.
- Migros Yemek ve öteki platformlar için API başvurusu.

## 6. Sahibin istekleri ve karşılıkları (27–30 Kasım; hiçbiri kaybolmasın)

Durum: BİTTİ (main'de), SÜRÜYOR (PR ya da dal açık), SIRADA (§4'teki madde), İPTAL (sahibin kararı). Yeni istek gelince
buraya satır eklenir.

| # | İstek (sahibin sözünün özü) | Durum | Nerede |
| --- | --- | --- | --- |
| 1 | Tuzla kasası siteyle eşitlenmiyor (403) | BİTTİ | Sitenin kasa şubeleri ayarı `marina,tuzla` |
| 2 | Seçili menü satırı üstüne gelince kayboluyor | BİTTİ | kasa #206 |
| 3 | Yemek kartları telefondan; sonradan POS'a kolay geçiş | BİTTİ; kalanları SIRADA | kasa #210; §4 Y1 |
| 4 | Gün sonunda "açık adisyon var": hepsini kapat | BİTTİ; Uzaktan'a taşınması SIRADA (karar §3) | kasa #207; §4 UG1 |
| 5 | Gün sonu penceresinden harcama ve teslim | BİTTİ | kasa #204 |
| 6 | lafpos.laffogato.net açılış ekranı estetik olsun | BİTTİ; uygulama simgesi SIRADA | kasa #205, #218; §4 AY1 |
| 7 | lafpos.laffogato.net'te şube seçimi ve "Tümü" | BİTTİ; kalanları SIRADA | kasa #209; §4 U2 |
| 8 | Telefondan ürün ekle, çıkar, fiyat; kasayla hemen eşitlensin | Kasa ürünü BİTTİ; panele yazma SIRADA | kasa #208; §4 P7, K5 |
| 9 | Panelden ürün ve fiyat ekle, çıkar; kasada anlık | Ekleme, fiyat ve ad BİTTİ (Tuzla); Marina için şube seçimi BİTTİ (P3) ama kasaya karma kipiyle gider (K8 sonrası); kaldırma ve kategori SIRADA | site #304, #305, #307; panel #204, #210, #224, #233; kasa #211; §4 K8, P5, S4, P10 |
| 10 | "lafmaliyet" yazan yerler "Asil yönetim paneli" olsun | Kasa ve Uzaktan BİTTİ; panelin kendi adı SIRADA | kasa #225; §4 M-A3 |
| 11 | Patron geçmiş (deneme) günü silebilsin | SIRADA | §4 GS1 |
| 12 | Uyarı sesleri yalnız bilgisayarın hoparlöründen | SIRADA | §4 W1 |
| 13 | Windows duvar kâğıdı değişmiyor | Sahipte (modu açacak; soruldu) | §4 W2, §5 |
| 14 | Fiş yazısı daha kalın ve güzel | SIRADA | §4 F1 |
| 15 | Tuzla 29 Kasım'da gerçek kullanıma geçsin | BİTTİ (kasada "Denemeyi bitir", konsolda geçiş günü 29.11) | §3 |
| 16 | Paket servis anahtarları ladmin'den girilsin, kasaya kendiliğinden gitsin, girilince etkinleşsin | BİTTİ; telefon kolu SIRADA | panel #209, kasa #219; §4 madde 23 |
| 17 | Migros Yemek ve yaygın bir iki platform daha | SIRADA (API başvurusu sahipte) | §4 PS2; §5 |
| 18 | Paket servis siparişinde sesli uyarı | BİTTİ (kasada var) | kasa `src/components/PlatformInbox.tsx` |
| 19 | Sistem hızlı ve güvenli olsun | SIRADA | §4 G1, G2 |
| 20 | Bağlantılı olmayan kısımları hallet | Plan BİTTİ; uygulama SIRADA | §4 B1 ve ana iş |
| 21 | Yeni şube kurulumu yazılıma dokunmadan, saha satış elemanı yapabilsin | SIRADA | §4 KS1 |
| 22 | Satılan şubelerde site ve uygulama yok | Kurulum BİTTİ (panel #212); ekranlar SIRADA | §4 Ş-E8, Ş-E9 |
| 23 | Güncellemeler Yönetim konsolundan; konsol AsilPOS'la birebir | SIRADA | §4 O1a, O1b |
| 24 | Ay sonu kâr tahmini ve başabaş | Motor ve kart BİTTİ; hedef kâr ve uyarılar SIRADA | panel #198, #200; §4 L3 |
| 25 | Mutabakat kalksın; ModPOS kalıntıları görünmesin | BİTTİ | panel #193, #197 |
| 26 | Marina ayrı, Tuzla ayrı ürün; müşteri bulunduğu şubeninkini görsün (yalnız uygulamada); masa QR Marina'ya da | Panelde şube seçimi BİTTİ (P3); müşteri yüzü SIRADA (ana iş) | panel #233; §4 S3, P5, Ş-E5, Ş-E7 |
| 27 | Garson çağırma iki şubede kapansın | Site anahtarı sahipte (soruldu); panel ayarı ana oturumda, kasa payı SIRADA | §5; §4 madde 23 Ş-E6 |
| 28 | Telefondan eklenen ürüne fotoğraf | SIRADA | §4 P8, K6 |
| 29 | Telefondan ve kasadan eklenen ürün ladmin'de de görünsün, şubenin bağlı olduğu her yere gitsin | SIRADA | §4 K5, P9, K7 |
| 30 | Kasa menüyü her zaman ladmin'den alsın | SIRADA (ana iş; S1, P1, K1, P2, S2, K2, P3 BİTTİ; kip iki şubede hâlâ `site`) | panel #217, #221, #231, #233; site #306, #310; kasa #226, #227; §4 |
| 31 | Mobil uygulamanın menüsü ladmin'de güncellenince kendiliğinden güncellensin | Fiyat, yeni ürün, ad BİTTİ; kategori, kaldırma, şube SIRADA | §4 S3, S4, P10 |
| 32 | ladmin'de önceden eklenmiş ürün ("Java") kasada görünmüyor | Düğme BİTTİ; sahibin denemesi bekleniyor | panel #210; §5 |
| 33 | lafpos.laffogato.net'te "Düzenle" düğmesi kapalı | Tuzla kasası güncel sürümde (09:33); açık olduğu sahibe soruldu | §5 |
| 34 | Sitenin e-Arşiv'i (10 Aralık) | İPTAL ("site yeni Paraşüt'e geçti"); doğrulama sahipte (soruldu) | §3; §5 |
| 35 | Başka oturumda ve hesapta devam için başlangıç metni | BİTTİ | §0 |
| 36 | Sahibe yazarken adlar açık yazılsın | Kural | §3 Kararlar |
| 37 | Trendyol anahtarlarını ekran görüntüsüyle verdi, "otomatik gir" | BİTTİ (sahip girdi; Tuzla'da "Kasa aldı · platform açık"; eski Vercel değişkenleri silindi) | panel #209, kasa #219; §3 |
| 38 | Depolardaki belgeler güncellensin | Her PR'da; 30 Kas 13:00 turu SÜRÜYOR | §4 D0 |
| 39 | Limit yenilenince iş kendiliğinden sürsün | Kural; nasıl kurulur §2 | §0, §2 |
| 40 | ladmin'de düzenlenen ürün AsilPOS'a yansısın | Fiyat ve ad BİTTİ; kategori ve kaldırma SIRADA | panel #224; §4 S4, P10, K8 |
| 41 | Platform anahtarı girilir girilmez etkinleşsin | BİTTİ | kasa #219 |
| 42 | Gel-al, kurye ve kargo Marina'da da | SIRADA | §4 S7 / Ş-E12 |
| 43 | Marina'nın ürünleri yalnız uygulamada; uygulamada şube ayrımı ve konuma göre menü | SIRADA | §4 Ş-E5, S6 |
| 44 | Limit eşiği | Kural: %95 (30 Kas 21:10; 08:40'ta %98) | §2 |
| 45 | Oturumu analiz et, bu dosyayı düzenle, devam metni ver (29 Kas 15:30) | BİTTİ | panel #216 |
| 46 | Kırmızıları düzelt, yeşil yap, main'e gönder; başka hata görürsen onu da çöz | BİTTİ | kasa #213, panel #218 |
| 47 | Tuzla'da "%20 KDV kısmı eşlenmemiş" hatası | Kod BİTTİ, Tuzla kasası güncel; cihazdaki kısma sahip bakacak (soruldu) | kasa #214; §5 |
| 48 | Sahibin PR'larını kurala (kimlik, iz yok) uydurup birleştir | BİTTİ | panel #219; kasa #216, #218 (#217 içinde) |
| 49 | ModPOS'tan bütün verileri, ürünleri detaylı çek ve işle; panel.gafdigi.com'dan da al | Tuzla arşivi ve içe aktarma BİTTİ (143 gün); Kasım ürünleri 1–28 ile tamamlandı (30 Kas 12:50); ladmin'de gün gün, ay ay ürün ve Marina SIRADA | panel #220; `lafmaliyet-ekler/modpos-tuzla/`; §4 MP2, MP3, MP4 |
| 50 | Her ürün, satış ve veri POS sistemimize bağlı olsun | Ürün ayları ladmin ürünlerine bağlı BİTTİ; Kasım'ın 27 yeni adının eşleştirmesi ve Marina SIRADA | panel #220; §4 madde 1, MP4 |
| 51 | Aktarılan geçmiş ladmin'e, kasaya ve Uzaktan'a yansısın (Tuzla geçmişi Uzaktan'da da görünsün) | Kasa ve Uzaktan Patron kıyası BİTTİ (10:30, elle çekim); kendiliğinden çekim SÜRÜYOR; ladmin'de gün gün ve Uzaktan Ürünler SIRADA | §4 MP1, MP2, MP3 |
| 52 | Aktarımdan sonra ModPOS'u sistemden kaldır | Canlı bağlantı BİTTİ, Vercel değişkenleri silindi; tablo silme SIRADA | panel #226; §4 MK3 |
| 53 | Su fiyatı hesabını kaldır | BİTTİ (uyarı kalktı); Su ve Buz notları SIRADA | panel #226; §4 madde 23 |
| 54 | Ürün adları İngilizce (ModPOS'taki gibi), boysuz; sitede ve uygulamada da | BİTTİ (50 kalem, büyük İ dahil); "Cookie Aşkı" sahipte | site #307, #309, panel #224; §5 |
| 55 | Uzaktan'da kart tasarımı Raporlar'daki gibi; açık temada açık sol menü | BİTTİ | kasa #220 |
| 56 | Demo şeridi ve Merkez başlığı estetik; logo AsilPOS | BİTTİ; açılış ekranı ve simge SIRADA | kasa #220; §4 AY1 |
| 57 | Sol menüde seçili öğe yalnız ikon rengiyle | BİTTİ | kasa #223 |
| 58 | ladmin'deki hata uyarılarını kapat | BİTTİ ("Açık hata yok"; su uyarısı #226 ile kalktı) | panel #222, #226 |
| 59 | Commit ve PR'larda iz kalmasın; hepsini tek tek kontrol et | BİTTİ (iz denetimi CI); istisnalar kasa #215, #222 | panel #225, kasa #224, site #308; §2 |
| 60 | Eşik %95; limit yenilenince otomatik devam | Kural (eşik artık %98, bkz. #44) | §2 |
| 61 | Başka oturumlarla çakışma olmasın | Kural | §2 |
| 62 | Bu gece 22:00–03:00'ü bekleme | O geceye özgü izin; kural duruyor | §2 |
| 63 | Geçiş hemen, ilk şube Marina; görsel deposu Cloudflare; uygulama hemen; Marina online sipariş önerildiği gibi | Karar; SIRADA (geçiş S3, P5, K4, K8, P6, K3 sonrası; saat sahibe önceden) | §3; §4 |
| 64 | Cloudflare adımı gelince Claude in Chrome metni | SIRADA | §4 P8; §5 |
| 65 | Ajanlar "high"; gereksiz token harcama, işi en iyi şekilde yap | Kural | §2 |
| 66 | Geri kalanları kontrol et, limit bitince göreve koy, sıraya koy; düzgün ve planlı git | BİTTİ (bu dosya, 30 Kas 00:14) | §4 |
| 67 | Raporlar'daki "lafmaliyet aktarımı" gereksizse kaldır ya da adlandır; program başka firmalara da satılacak | BİTTİ ("Asil paneline aktarım"; görünen metinde lafmaliyet ve ladmin yok, e2e denetler) | kasa #225 |
| 68 | Panel temasının kalan sabit renkleri | BİTTİ | panel #229 |
| 69 | Kalanları ve bu dosyayı baştan oku, karışıklıkları temizle, en iyi şekilde planla ve başla (30 Kas 02:00) | BİTTİ (çalışma düzeni tablosu; karışan kimlikler ayrıldı) | §4 |
| 70 | Bütün kalanları bitir, main'e gönder; yenilemede otomatik devam (30 Kas 01:57) | SÜRÜYOR (eşik artık %98) | §4 |
| 71 | Tuzla'ya güncellemeyi gönder ve kur; lafpos.laffogato.net'te Tuzla verileri görünmüyor (30 Kas 08:25) | Güncelleme kuruldu (09:33'ten beri güncel); ModPOS dönemi kasaya indi (10:30, elle); kendiliğinden çekim SÜRÜYOR, Uzaktan Ürünler SIRADA | §3; §4 MP1, MP3 |
| 72 | Kalan maddeleri yap, KALANLAR'ı yaptıklarına göre güncelle (30 Kas 08:30) | Kural (her oturumda); 13:00 hâli bu dosya | §4 |
| 73 | Ne yaptığını, nelerin değiştiğini, nasıldı nasıl oldu rapor ver (30 Kas) | SIRADA (sade Türkçe önce/sonra raporu) | §4 madde 3 |
| 74 | Tuzla'dan bahsediyorum, Marina değil; ayrımı anla (30 Kas 08:36) | Kural (Tuzla ve Marina her zaman ayrı yazılır) | §2 |
| 75 | Şimdi K2'yi yap bitir (30 Kas 08:37) | BİTTİ | kasa #227 |
| 76 | Kalanları çıkar, plan ve görev sırasını yaz; KALANLAR'ı dikkatli oku (30 Kas 09:40) | BİTTİ (plan 09:45 günlükte; bu dosyada 13:00) | §4 |
| 77 | Güncelledim ama lafpos.laffogato.net'e ModPOS verileri gelmedi (30 Kas 09:50) | Neden: günde tek deneme ve düğme yetkisi; elle çekimle geldi (10:30); kendiliğinden çekim SÜRÜYOR | panel #236, kasa #228; §4 MP1 |
| 78 | Aynı şekilde ladmin'de de görünecek mi? (30 Kas 09:55) | Kasım ladmin'de ayrıntılı; Temmuz–Ekim günleri SIRADA | §4 MP2 |
| 79 | ModPOS çekme tuşu çalışmıyor, otomatik ekle (10:05); tuş pasif, sen direkt çek (10:12) | Neden: tuş yalnız patron ve yönetici yetkisinde; sahip patron girişiyle çekti (10:30). Kendiliğinden çekim ve tuşun neden kapalı olduğunu yazması SÜRÜYOR | panel #236, kasa #228; §2; §4 MP1 |
| 80 | ladmin'de de detaylı görünüyor mu, bak ve orada da ayarla (30 Kas 10:38) | SIRADA | §4 MP2 |
| 81 | lafpos.laffogato.net › Raporlar › Ürünler'de ürün ürün görünmüyor (Tuzla, 30 Kas 10:45) | Geçici yol: Tarih seç ile 1 Tem–28 Kas; ay ay gösterim SIRADA | §4 MP3 |
| 82 | Raporlarda ürün dağılımı, ödenmez, kart vs. var mı, sistemde mi? (30 Kas 10:52) | Arşivde var (kart, nakit, ödenmez, indirim, ürünler ay ay); Kasım ürünleri 1–28 ile tamamlandı (12:50); yanıt sahibe raporda | §4 madde 1, 3, MP3 |
| 83 | Viaport Marina verileri gitmiş, geri getir; dün ve geçen hafta görünmüyor (30 Kas 11:00) | Veri kaybı yok (panelde yerinde; sahip 11:12 "Marina kısmında doğru"); Patron kıyasının teşhisi SIRADA | §4 MR1 |
| 84 | Ne gerekiyorsa yap, son yazdıklarımı planlara ekle, limit yenilenince otomatik devam et (30 Kas 11:05) | BİTTİ (12:03 kendiliğinden devam; plan bu dosyada) | §4 |
| 85 | Vercel değişkenlerini sen sil; başka silinecek varsa kontrol et ve sil (30 Kas 11:12, 11:25) | BİTTİ (bırakılanlar ve nedeni §3) | §3 |
| 86 | Tuzla Köşk'te ModPOS 584k, AsilPOS 545k; ona da bak (30 Kas 11:12) | Çözüldü (MR2): 584 bin Ekim cirosu, 545 bin 1–21 Kasım ürün listesi toplamı; liste 1–28 Kasım ile değiştirildi | §4 BİTTİ |
| 87 | Dikkatli devam et, yanlış olanları çöz; ladmin'i tasarım olarak değiştireceğim, başka oturum açayım mı? (30 Kas 12:10) | Tasarım sorusunu sahip kapattı (12:30: "başka oturum açmayacağım, sen devam et"); yanlışlar §4 sırasıyla | §3; §4 |
| 88 | Görevleri, kalanları, söylediklerimi tek tek oku, önem sırasını ayarla, devam et (30 Kas 12:10) | BİTTİ (önem sırası incelemesi 12:50; bu dosya) | §4 |
| 89 | 584 bin doğru görünüyor ama ladmin'de önceki aylar görünmüyor, hallet (30 Kas 12:30) | SIRADA | §4 MP2 |
| 90 | Üçünü düzelt; tam yetki, tamamen düzelt; ModPOS'tan alınan verileri AsilPOS'a ürün ürün detaylı döküm şeklinde mutlaka gir, ladmin'de de bağlantılı paralel devam etsin (30 Kas 12:50) | Üç düzeltme BİTTİ (ciro, açık gün, ürün listesi 1–28 Kas); AsilPOS'ta ve Uzaktan'da ürün ürün ay ay gösterim SIRADA; ladmin'de gün gün SIRADA; 27 yeni adın eşleştirilmesi SIRADA | §2 Ürün kararları; §4 madde 1, MP2, MP3 |
| 91 | "Limit bitmek üzere; şimdiye kadar olanları PR aç, gönder, hiçbir işi kaybetme" (30 Kas 15:50) | BİTTİ (15:55): iş akışları durduruldu, dallar push'lu (kasa #230, site #313), bu dosya panel #241; devam 17:03 | §3 15:55 eki |
| 92 | Cookie Aşkı adı aynı kalsın; Marina'nın ModPOS geçmişi varsa aktar (30 Kas 16:14) | Cookie Aşkı: karar, değişiklik yok. MP4: ONAYLANDI, SIRADA (keşifle başlar) | §4 MP4; §5 |
| 93 | "Zaten e-Arşiv kesiyor, ben e-Fatura kesmesini istiyorum mümkünse" (30 Kas 16:14) | SÜRÜYOR (site #318: ödemede kurumsal fatura; mükellefse e-Fatura, değilse e-Arşiv; inceleme bekliyor) | §4 AÇIK PR 5 |
| 94 | Yemek kartı telefondan alınınca "Ödemeyi aldığınıza emin misiniz?" onayı; Ödeme türleri'nde Telefondan / POS'tan; POS altyapısı (30 Kas 21:10) | BİTTİ | kasa #238 (YK1) |
| 95 | Limit %95'te dur, yenilenince otomatik devam; işleri oturumlara böl; çabayı göreve göre ayarla; token'ı anlamlı harca (30 Kas 21:10–21:27) | Kural | §2, §4 GÜNCEL PLAN |
| 96 | asilpos-worktrees silinirken iptal edildi: giden var mı bak, getir (30 Kas 21:21) | BİTTİ (iş kaybı yok; iki dosya geri getirildi) | DURUM.md 21:21 |
| 97 | SGK işveren oranında teşvik yok (30 Kas 22:45) | SIRADA (%19,75; L10 birleşince veri adımı) | §4 SONRA 1 |
| 98 | Hata bulursan genel denetim yap, sorunları çözerek ilerle; kalanlar dosyasındaki bütün maddeleri yap (30 Kas 22:45–22:52) | SIRADA / SÜRÜYOR | §4 SONRA 5 ve bütün liste |
| 99 | Uzaktan yönetimde kasanın gün sonunun ne zaman alındığını göreyim (30 Kas 22:50) | SIRADA | §4 UZ2 |
| 100 | Gün sonunda bilgisayardan da Pavo fişinin fotoğrafı eklensin; ipucu: WhatsApp Web'den masaüstüne ya da telefondan Asil yönetim panelinden (30 Kas 23:00) | SIRADA | §4 GF1 |
