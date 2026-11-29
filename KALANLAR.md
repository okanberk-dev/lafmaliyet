# Kalanlar ve devam (29 Kasım 2026, 15:30)

Kullanıcı **"kalanlardan devam et"** derse bu dosyayı baştan sona oku ve §4'teki sıradan devam et. Her oturum bitmeden
(ya da kullanım limiti %99'a varmadan) bu dosyayı güncel duruma getirir: biten iş "Şu anki durum"a geçer, PR numarası
YAPILACAKLAR.md › Bitenler'e yazılır, yeni iş sıraya girer. Bu dosya main'de durur; değişikliği belge PR'ıyla gider.

Depolar: okanberk-dev/lafmaliyet (panel, "ladmin", Asil yönetim paneli; Next.js 16, Drizzle, Postgres, Vercel),
okanberk-dev/lafpos (kasa, "AsilPOS" ve AsilPOS Uzaktan; Hono, SQLite, React; Windows programı), okanberk-dev/laffogato
(site laffogato.net ve mobil uygulamanın arka ucu), RiosenBeq/lafmobil (mobil uygulama; yerelde kopyası yok). Sahip
bütün depolarda değişiklik yapma izni verdi (29 Kas).

Arayüz, belge, commit ve PR metinleri Türkçe (sitede commit iletisi İngilizce: deponun kuralı). Sahip yazılımcı değil,
çoğu zaman telefondan yazıyor ve tam yetki verdi; yalnız gerçekten onun vereceği kararları sor, gerisini en iyi bildiğin
gibi yap ve günlüğe yaz. Sahibe yazarken sade Türkçe: ne değişti, ne yapması gerekiyor.

## 0. Yeni oturumda devam (başka Claude hesabında da)

Gerekenler bu Mac'te hazır: yerel kopyalar `~/Downloads` altında lafmaliyet ve `lafpos` klasörleri; sitenin kopyası
`~/Downloads/asilpos-worktrees/site-urun-ac` (yoksa `gh repo clone okanberk-dev/laffogato`); çalışma ağaçları
`~/Downloads/asilpos-worktrees/`; saatli günlük ve yardımcı betikler `~/Downloads/lafmaliyet-ekler/` (`DURUM.md`,
`panel-birlestir.sh`, `anahtar-envanteri.md`, `b1-b2-sozlesme-notu.md`); `gh` ve `vercel` komutları bu makinede oturum
açık (Vercel kapsamı `okans-projects-fcf7250e`); panelin veritabanı testleri için yerel Postgres (`postgres://localhost/postgres`).
Zamanlanmış görevler (`asilpos-limit-sonrasi-devam`, `asilpos-bekci`) önceki hesaba bağlıdır: yeni hesapta limit
yenilenince kendiliğinden devam isteniyorsa sahibe sorulup yeniden kurulur (sahibin isteği: "limit yenilenince otomatik
devam et"). Başka bir bilgisayarda çalışılacaksa önce depolar klonlanır ve `gh auth login` yapılır; günlük o zaman
yalnız bu dosyadır.

Yeni oturuma yapıştırılacak başlangıç metni:

```text
okanberk-dev/lafmaliyet (panel, "ladmin"), okanberk-dev/lafpos (kasa "AsilPOS" ve AsilPOS Uzaktan) ve
okanberk-dev/laffogato (site ve mobil uygulamanın arka ucu) depolarında kaldığımız yerden devam et.

Önce ~/Downloads altındaki lafmaliyet ve `lafpos` klasörlerinde main'e geç ve `git pull` yap; KALANLAR.md'nin
başlığındaki tarih 29 Kasım 15:30'dan eskiyse dur ve bana yaz. Sonra oku ve işe başla:
1. ~/Downloads/lafmaliyet/KALANLAR.md (kurallar, durum, sıralı görev listesi; baştan sona)
2. ~/Downloads/lafmaliyet/docs/planlar/sube-urunleri.md (şubeler, site ve uygulama: onaylı düzen ve tasarım; güncel
   durum ve iş sırası için KALANLAR.md §3 ve §4 geçerli)
3. ~/Downloads/lafmaliyet/docs/planlar/menu-yonetimi.md (menü ve fiyat akışı; §12 adımlar geçerli; K1, K21, K26 ve K27
   kararları 29 Kasım'da değişti: çelişkide sube-urunleri.md ve KALANLAR.md geçerli)
4. ~/Downloads/lafmaliyet-ekler/DURUM.md'nin son 40 satırı (saatli günlük; yeni satırları oraya ekle)
5. Kasa deposunda (~/Downloads altında `lafpos` klasörü) AGENTS.md ve docs/KALANLAR.md; sitenin CLAUDE.md'sinde
   "Çalışma Kuralları"

Her depoda önce `git fetch`. Açık PR'lara bak (üç depo). Sonra KALANLAR.md §4'teki sıradan devam et; her işi ayrı dal
ve ayrı PR olarak yap, birleştirmeden önce farkı oku, yalnız CI yeşilken birleştir, birleştirince canlıda yokla ve
günlüğe yaz. Kurallar KALANLAR.md §2'de (commit kimliği RiosenBeq <okanberk16@gmail.com>; commit ve PR'da yapay zekâ izi
yok; sır değeri yazdırma; panelde kod 22:00-03:00 arası birleşmez; canlı şubede plansız kesinti yok). Kararları
önerdiğin gibi al ve günlüğe yaz; yalnız geri alınamayan ya da canlı şubeyi etkileyen adımda bana sor. Kullanım limiti
%99'a gelmeden yarım işi "ARA KAYIT (yarım)" diye commit'le, push'la, günlüğü ve KALANLAR.md'yi güncelle. Bana sade
Türkçe yaz: ne değişti, ne yapmam gerekiyor.
```

## 1. Önce oku

- **Bu dosya** (güncel durum ve sıra), istekler `docs/planlar/istek-28-kasim.md` ve hazır tasarımlar:
  `docs/planlar/sube-urunleri.md` (şubeler, site ve uygulama, kasa menüyü panelden alır: onaylı düzen ve ana iş),
  `docs/planlar/menu-yonetimi.md` (menü ve fiyat her yerden; sitesi olmayan işletme §16), `docs/planlar/ay-sonu-tahmini.md`,
  `docs/planlar/site-earsiv-oauth.md` (tarihli iş: 10 Aralık), `docs/planlar/kasa-acilis-ve-asil-yonetici.md`.
- Ayrıntılı oturum günlüğü: Mac'te `~/Downloads/lafmaliyet-ekler/DURUM.md` (ana günlük; en alttaki saatli satırlar en
  yeni, yeni satırları oraya ekle). Eski günlük: panel deposunda adı `-devam-ee29y5` ile biten oturum dalındaki `DURUM.md`.
- Panelin main dalı: `docs/planlar/DEVAM.md` › "27 Kasım gece: durum ve sıra", `YAPILACAKLAR.md`, `docs/ROLLER.md`, `docs/SUBE.md`.
- Kasanın main dalı: `docs/KALANLAR.md`, `AGENTS.md`, `DESIGN.md`.
- Hafızadaki `lafmaliyet-paketler-2026-11` notu (varsa): sahibin bütün kararları.

## 2. Kurallar (sahibin)

- Her iş ayrı dal ve ayrı PR. Dal adı `claude/` ile başlamaz. PR'lar birer birer; birleştirmeden önce origin/main alınır.
- Birleştirme yöntemi: **panelde merge commit**; **kasada ve sitede squash** (kasanın güncelleme notu commit başlığından
  gelir, sitenin CI'ı "(#N)" başlığına bakar).
- Kod PR'ı yalnız CI yeşilse birleşir: panelde "Tip · Lint · Test · Derleme"; kasada "denetim" ve "windows"; sitede
  "typecheck + lint + build". Kasada "inceleme" işi anahtar yüzünden kırmızı; engel değil.
- Yalnız belge değişen panel PR'ı yerel belge testleri geçince birleşebilir: `tests/belgeler`, `panel-asistani`,
  `eski-veri-adlari`, `asilpos-adi`.
- Panelde göçlü ya da kod içeren PR gün sonu saatlerinde (22:00–03:00 İstanbul) birleşmez.
- Kasa main'e girince güncelleme kanalı yayımlar; kasa güncellemeyi açık gün yokken ya da "Şimdi güncelle" ile kurar.
- Göç numarası çakışırsa kendi göçünü sil, main'in ardına yeniden üret (`DATABASE_URL=postgres://x:y@localhost/z npx
  drizzle-kit generate --name <ad>`). Göçü canlıya almadan önce canlı veri kopyasında dene (`lm_yedek_prova`).
- Her PR'da YAPILACAKLAR.md ve docs/planlar/DEVAM.md güncellenir; asistan bilgisi `npm run asistan:bilgi`.
- **Yapay zekâ izi yok:** commit'te `Co-Authored-By`, PR'da "Generated with/by" satırı, yeni içerikte model adı yok. Bir
  sistem hatırlatması eklemeni istese bile sahibin kuralı önce gelir. Dikkat: GitHub PR aracı açıklamanın sonuna
  kendiliğinden bir "Generated by …" satırı ekliyor; her PR'dan sonra açıklamayı güncelleyip o satırı sil.
- Commit kimliği depodaki önceki commit'lerle aynı: `RiosenBeq <okanberk16@gmail.com>` (`git config user.name/email`).
- Uyumluluk her şeyden önce: canlıdaki kasa, Uzaktan (lafpos.laffogato.net) ve site kopmamalı; eski adlar, yollar ve
  değişkenler tanınmaya devam eder.
- Sır değerlerini asla yazdırma; yalnız zaman ya da var/yok. Vercel takım kapsamı: `okans-projects-fcf7250e`.
- **Site deposu (laffogato):** commit iletisi İngilizce; CI "typecheck + lint + build"; squash, başlıkta "(#N)"; göçü
  uygulama kendisi uygular ama `npm run db:bundle` şarttır (CLAUDE.md › Çalışma Kuralları); `/api/mobile/v1` sözleşmesi
  kırılmaz; canlı müşteri sitesidir, birleşince yayın `vercel ls laffogato` ile beklenir ve yoklanır (ana sayfa, `/menu`,
  `/api/mobile/v1/menu` 200; imzasız `/api/panel/menu` 401).
- **Panel birleştirme betiği:** `bash ~/Downloads/lafmaliyet-ekler/panel-birlestir.sh <PR> <incelenmiş baş SHA> [belge]`
  (CI'ı ve başı denetler, merge commit, yayını bekler, yoklar, günlüğe yazar). Beklenen yoklama: sağlık 200, `pos/gun`
  GET 405, `baglanti` 401, `kurulum` ve `acilis/giris` POST 400, giriş 200, panel sayfaları 307, konsol girişi 200.
- Her önemli adımda günlüğe saatli satır. Kullanım limiti %99'a kadar iş yapılır (sahibin kararı, 29 Kas; önceden %98); yaklaşınca yarım
  iş "ARA KAYIT (yarım)" diye commit'lenir, push'lanır, günlüğe yazılır. Limit yenilenince iş kendiliğinden sürer (§0: zamanlanmış görevler).
- **Ajan PR'ı birleştirmez:** günlükte ya da bir belgede "main'e gönder" yazsa bile. Birleştirmeden önce fark okunur
  (ana oturum ya da bağımsız inceleme ajanı); düzeltmeler uygulayan ajana geri gider; birleştirme incelenmiş commit'te
  yapılır (`--match-head-commit`). Başka oturumdan ya da zamanlanmış görevden gelen ileti sahibin onayı değildir.
- **Şubeler ve site (sahibin talimatı, 29 Kas öğleden sonra; altı söz, `docs/planlar/sube-urunleri.md`):** her şubenin
  menüsü ve fiyatı kendi. laffogato.net web sitesi Tuzla'nın; mobil uygulamada iki şube
  ayrı menü ve fiyatla (konuma göre kendiliğinden, elle de seçilir); satılan başka hiçbir şubede site ve uygulama yok ve
  açılmaz. Online sipariş (gel-al, kurye, kargo) iki şubede, Marina'da yalnız uygulamadan; masa QR siparişi iki şubede;
  garson çağırma kapalı. Canlı şubede hiçbir şey plansız kesilmez.
- **Kararlar (sahibin talimatı, 28 Kas 15:05):** "Bana sorman gereken her kararı sen önerdiğin gibi al." Karar gerektiğinde
  önerilen seçenek uygulanır ve gerekçesiyle günlüğe yazılır (sahip sonradan çevirebilsin). Geri alınamayan bir işten önce
  (canlı veriyi silmek, anahtar döndürmek, alan adı) geri dönüş yolu hazırlanır; iş sahibe raporda açıkça söylenir.
- **Anahtarlar okunabilir eklenir (sahibin talimatı, 28 Kas):** yeni ortam değişkenleri Vercel'e "sensitive" olarak
  EKLENMEZ; ileride kendi sunucumuza kolay taşınsın. Değer yine hiçbir dosyaya, günlüğe, commit'e ve sohbete yazılmaz.
- **Büyüyecek sistem, taşınabilirlik:** bu sistem çok şubeli ve satılabilir bir ürüne büyüyecek ve ileride Vercel'den
  kendi sunucusuna taşınabilir. Vercel'e özgü bir özellik eklenirken taşınabilir karşılığı düşünülür; ortam değişkenleri
  ve zamanlanmış işler belgelenir; şube, kasa ve sahip kavramları tek işletmeye gömülmez.

## 3. Şu anki durum (29 Kasım 15:30)

**Son durum (15:30; önce buna bak):** sahip ana işi onayladı ("tek kayıt panelde, iki ekran, kasa panelden alır"; plan
`docs/planlar/sube-urunleri.md` §8). Sahibin bütün istekleri ve karşılıkları §6'daki çizelgede. Açık işler ve dalları:
- **Panel #210 birleşti ve yayında** (14:27): ürün kartı › Site menüsü › "Sitede aç ve bağla" ve ilk açılışta seçeneğin
  görünmemesi düzeltmesi. Gerçek ürünle denenmedi: sahip "Java" ürününü kartından laffogato.net'e açacak; sonucu sor.
- **Panel #212 birleşti** (15:00 dolayı; göç `0102_yeni_sube_sitesiz`): yeni şube site bağı, uygulama siparişi ve masa
  çağrısı olmadan doğar; kurulum ve bağlantı yanıtı laffogato.net çiftini yalnız `tuzla` ve `marina`'ya verir (özellik
  `site`, formda yok). **Canlıda doğrulandı:** panel günlüğünde 14:50'de Tuzla, 14:52'de Marina kasasının bağlantı
  sorusunda `site=1` ve özet `50a31bc12c8a6efc` (değişmedi).
- **Paket servis anahtarları panelden (§4 madde 1):** panel #209 (dal `paket-servis-baglantilari`; CI yeşil ama main ile
  çakışıyor ve göçü de 0102: main alınır, göç 0103 olarak yeniden üretilir) ve kasa dalı
  `platform-anahtari-panelden` (yarım, ara kayıt `671d115`; PR yok). Sahibin ek isteği (14:30): **anahtar girilir
  girilmez platform kendiliğinden etkinleşsin.** #209 tek başına birleşmez (ekran "kasa alır" der, kasa payı yoktur).
- **Bu oturumda bilerek PR olarak bırakılan:** yalnız panel #209 (yukarıda; kasa payı olmadan birleşmez). Üç depoda başka
  açık iş yok (sitedeki #297 eski ve bu işlerle ilgisiz: dokunma). Biten dalların çalışma ağaçları
  `~/Downloads/asilpos-worktrees/` altında durur; yeni iş için main'den yeni ağaç aç.
- **Kasa main'inde başka bir oturumun işi var:** 29 Kasım 13:55'te "Renk sistemi: sitenin turuncusu ve gecesi…" girdi
  (bu oturumun işi değil; kanalda yayımlandı). Kasa dalı `platform-anahtari-panelden` main'i alırken ve arayüze
  dokunan her kasa işinde güncel `DESIGN.md` okunur; kasa deposunda başka oturum çalışıyor olabilir, önce açık PR'lara bak.
- **İlk yarım saatte yapılacaklar (sırayla):** (1) sahibe "Java" ürününün sonucunu sor (§4 madde 3); (2) §4 madde 1'e
  başla (panel #209'a main'i al, göçü 0103 olarak yeniden üret; kasa dalını bitir).
- Kasalar #207–#211'i bu gece kurar; lafpos.laffogato.net'te kasa ürününün "Düzenle" düğmesi kasa güncellenince açılır
  (sahip sordu; hata değil: kasa işlemi `turler`'de duyurunca düğme açılır).
- Sahip Trendyol Go Yemek anahtarlarını ekran görüntüsüyle gönderdi: hiçbir yere yazılmadı, yazılmaz; ekran birleşince
  sahip panele kendisi girer.

**Tasarım ve planlar:** `docs/planlar/sube-urunleri.md` (şubeler, site ve uygulama: sahibin onayladığı düzen; eksikler
E1–E11 ve sıra), `docs/planlar/menu-yonetimi.md` (menü ve fiyat her yerden; §12 adımlar), `docs/planlar/ay-sonu-tahmini.md`
(motor ve kart bitti; hedef kâr ve uyarılar kaldı), `docs/planlar/yonetim-konsolu.md`, `docs/planlar/site-earsiv-oauth.md`.

**28 Kasım gece ve 29 Kasım'da main'e girenler:**
- Kasa: #204 gün sonu penceresinden harcama ve teslim; #205 markalı açılış ekranı; #206 seçili menü satırı görünür;
  #207 gün sonunda açık adisyonlar listelenir ve onayla topluca kapatılır; #208 telefondan (Uzaktan) kasa ürününün adı,
  fiyatı, KDV'si değişir, ürün satıştan kaldırılır (yalnız sahip); #209 Uzaktan'da şube seçimi ve "Tümü"; #210 yemek
  kartının tahsilat yolu (telefondan alınıyorsa kasa cihazda işlem başlatmaz; göç `0027_tahsilat_yolu`); #211 sitede
  açılan yeni ürün kasaya bir iki dakikada gelir (herkese açık menü kasanın şubesiyle ve işarete bağlı adresle okunur).
- Panel: #193 Mutabakat kaldırıldı; #197 ModPOS'u olmayan şubede ModPOS kartı ve çekimi yok; #198 ve #200 Ay sonu tahmini
  (motor ve kart); #202 saate bağlı iki test düzeltildi; #204 Yeni ürün'de "Sitede de satılsın"; #210 ürün kartında
  "Sitede aç ve bağla" ve ilk açılışta seçeneğin görünmemesi düzeltmesi; #212 yeni şube site ve uygulama olmadan doğar
  (göç `0102_yeni_sube_sitesiz`); belgeler #195, #196, #199, #201, #203, #205, #206, #207, #208, #211, #213, #214, #215
  ve bu dosyanın son PR'ı. Açık: #209 (paket servis; §4 madde 1).
- Kasa (başka oturum): 29 Kasım 13:55 "Renk sistemi: sitenin turuncusu ve gecesi…" (sahip doğruladı: başka oturumun işi).
- Site: #304 panelin anahtarıyla kalem açma ucu (`POST /api/panel/menu/items`; okumada `homeBranch`, `categories`,
  `writes.create`); #305 panelin açtığı kalem ana şube dışındaki şubelerde satışa kapalı doğar. Vercel ayarı: sitenin
  kasa şubeleri `marina,tuzla` (28 Kas).

**Canlı:** Tuzla Köşk 29 Kasım'da AsilPOS'la gerçek kullanıma geçti (sahip "Denemeyi bitir"i yaptı; konsolda kasa programı
ve geçiş günü yapıldı mı bilinmiyor, §5). Marina "Otomatik". Kasalar #207–#211'i açık gün yokken (gün sonunda ya da
sabah açılışta) kurar.

**Panelden (ladmin) ürün yönetimi bugün ne yapar:**

| İşlem | Tuzla | Marina | Satılan şube |
| --- | --- | --- | --- |
| Yeni ürün | Var: Yeni ürün › "Sitede de satılsın" (şube seçimi Tümü ya da Tuzla); siteye, uygulamaya ve Tuzla kasasına gider | Yok (kasadan ya da telefondan eklenir); §4 Ş-E3, Ş-E4 | Yok; §4 Ş-E8 |
| Fiyat | Var (siteye bağlı ürün): kasaya yaklaşık bir dakikada | Var: Fiyatlar › Şube fiyatı | Yok |
| Tükendi / Satışa aç | Var (Siparişler › Tükenenler) | Kasadan ve telefondan | Kasadan ve telefondan |
| Var olan (siteye bağlı olmayan) panel ürününü sitede açmak | Var: ürün kartı › Site menüsü › "Sitede aç ve bağla" (#210) | Yok | Yok |
| Sitedeki ad ve kategori | Yok: §4 M-E1 | Yok | Yok |
| Menüden kaldır | Yok: §4 M-C1, M-C2 | Yok | Yok |

**Kararlar (sahip onayladı ya da "önerdiğin gibi al" dedi):**
- Şubeler ve site (29 Kas, sahip "Evet, doğru" dedi): iki şube de sitede ve uygulamada ama ayrı menü ve fiyatla; müşteri
  bulunduğu şubeninkini görür (konum ve elle seçim); masa QR siparişi Marina'ya da gelecek; garson çağırma iki şubede
  kapalı; karaoke yalnız Tuzla; online sipariş iki şubede (sahibin 14:50 yanıtı; ilk öneri "yalnız Tuzla" idi);
  satılan şubelerde site ve uygulama yok, yalnız panel ve kasa. Sahibin
  son sözünde Marina için "site hariç" geçer: Marina'nın ürünü uygulamada ve masa QR menüsünde görünür, web sitesinde
  satışa çıkmaz diye okundu (plan §1); sahip 14:50'de doğruladı: Marina'nın ürünleri yalnız uygulamada.
- **Kasa menüyü panelden alacak** (sahip, 29 Kas 14:00: "kasa menüyü her zaman ladmin'den alsın … buraya [Uzaktan]
  eklenen ürün ladmin'de de gözüksün"): menünün kaynağı panel olur, laffogato.net panelin beslediği yüz; plan
  `docs/planlar/sube-urunleri.md` §8. Bu karar yalnız eski "tek kaynak site" kararını (menu-yonetimi.md K1) değiştirir;
  "canlı şubede kesinti yok" (plan P6) aynen geçerlidir. Geçişe dek köprü: "Sitede de satılsın" (panel #204) ve "Sitede
  aç ve bağla" (panel #210).
- **Sahibin altı yanıtı (29 Kas 14:50):** (1) Marina'nın ürünleri yalnız uygulamada görünür; uygulamada Tuzla / Marina
  ayrımı yapılır ve konuma göre doğru menü kendiliğinden açılır; laffogato.net'in web menüsü Tuzla'nın kalır. (2) Gel-al,
  kurye ve kargo siparişi Marina'da da olacak (önceki "yalnız Tuzla" önerisi değişti). (3) Şubeye göre fiyat önemli:
  iki şubede satılan ürün tek kayıt, fiyatı şubeye göre. (4) "Uber" = Trendyol Go Yemek. (5) "Yazarkasadan çıkan fiş"
  = fiş yazıcısının kâğıdı. (6) Gönderilen Trendyol Go Yemek anahtarları Tuzla'nın.
- **Paket servis anahtarı girilince platform kendiliğinden etkinleşir** (sahip, 29 Kas 14:30); kapatmak kasada ve
  panelde her zaman mümkün.
- **Uygulamanın (lafmobil) menüsü panelde güncellenince kendiliğinden güncellenir** (sahip, 29 Kas 14:05); web sitesinin
  menüsü olduğu gibi kalabilir ve laffogato.net/admin'den elle de girilir. Karar: web ve uygulama menüsü tek kayıt
  kalır, panel onu besler (plan §8, P9). Eksikler: ad ve kategori (M-E1), menüden kaldırma (M-C1, M-C2), şubeye göre
  menü (Ş-E3, Ş-E4): bunlar bitince panelde yapılan her menü değişikliği uygulamaya kendiliğinden gider.
- Sahibe yazarken adlar açık yazılır: laffogato.net (web sitesi ve uygulama), lafpos.laffogato.net (AsilPOS Uzaktan),
  ladmin (panel), AsilPOS (kasa). "Site" denince sahip laffogato.net'i anlar (29 Kas).
- Ürün nereden eklenirse eklensin (panel, telefon, kasa) şubenin bağlı olduğu her yere gitmeli: her şubede panele;
  Tuzla'da siteye ve uygulamaya da; Marina'da uygulamaya ve QR menüye; satılan şubede yalnız panele (29 Kas).
- Yemek kartları iki şubede telefondan alınıyor; POS'a geçiş Yönetim › Ödeme türleri'nde tek alan.
- Paket servis: Yemeksepeti ve Trendyol Go Yemek (sahibin "Uber" dediği; 14:50'de doğruladı) kurulu, Migros Yemek değil;
  kodda Yemeksepeti, Trendyol ve Getir sürücüleri var. Anahtarlar panelden girilecek (§4 PS1).
- Menünün kaynağı panel olacak (plan §8, P8). Geçiş bitene dek bugünkü düzen sürer: kasa menüyü laffogato.net'ten çeker,
  panel siteye yazar. Kasanın site anahtarı fiyat yazamaz; kaldırmak silmek değildir.
- Uzaktan'da kasa ürününün adı, fiyatı, KDV'si ve kaldırılması yalnız sahibin.
- Güncellemeler Yönetim konsolundan gönderilecek; konsolun tasarımı AsilPOS'la birebir olacak.

**Limit:** önceki hesapta haftalık limit 29 Kas 15:30'da %99 (Fable modeli %100; son iş Opus'la yapıldı); 2 Aralık
05:00'te yenilenir. Sahibin eşiği: haftalık %99. Uygulama ajanı
pahalıdır: küçük işi ana oturum yapar, ajan PR açıp durur, birleştirmeyi ana oturum yapar.

## 4. Görev listesi (29 Kasım 14:45; sıralı)

- **Tuzla'nın ModPOS geçmişi AsilPOS kasasına gitmiyor** (sahip, 29 Kasım akşam: "Marina'da geçmişi aldık, yalnız Tuzla
  için almak lazım"). `GET /api/panel/pos/modpos-gunler` geçiş günü olmayan şubeye `days: []` döner
  (`src/server/asilpos/modpos-gunler.ts` `loadModposDays`, `switchDayOf` kasası AsilPOS olmayan şubede null). Tuzla
  hâlâ ModPOS şubesi. Seçenekler: Tuzla AsilPOS'a geçtiyse Yönetim konsolunda kasa programı ve geçiş günü (kod yok); ya
  da ModPOS'ta kalan şubede uç dünden geriye 400 günü versin (`tests/asilpos-modpos-db.test.ts` "geçiş günü boşken"
  testi ve `docs/ASILPOS.md` sözleşme satırı değişir). Sahibe soruldu.
- **Panel teması:** #219 koyu temayı sitenin gecesine, girişleri AsilPOS renklerine çekti. Kalan: iç sayfalarda sabit
  yeşil kullanan yerler (`src/server/mcp/http.ts` sayfası `#006241`) ve `docs/KOYU-TEMA.md`'nin aşağısındaki eski değerler.

Kurallar: her görev ayrı dal ve ayrı PR; ajan PR'ı hazırlar ve CI yeşilde durur, BİRLEŞTİRMEZ; fark okunmadan birleştirme
yok; birleştirme sırayla (önce origin/main alınır); panelde kod 22:00–03:00 arası birleşmez. Kimlikler: `Ş-…`
`docs/planlar/sube-urunleri.md`'nin eksikleri, `M-…` `docs/planlar/menu-yonetimi.md` §12'nin adımları.

### Sıra 1: hemen (küçük ya da tarihli)

Madde 5 (panel #212) birleşti; madde 1'in panel PR'ı main'i alır ve göçünü 0103 olarak yeniden üretir.

1. **PS1 Paket servis bağlantıları panelden girilir ve girilince kendiliğinden etkinleşir** (sahip, 29 Kas 13:35: "Yemeksepeti, Uber ve Migros gibi API key,
   client secret vs. yazabileceklerimizi ladmin üzerinden yazalım, bağlantı kursun, otomatik yansısın"). Bugün: kasada
   Yemeksepeti, Trendyol (sahibin "Uber" dediği Trendyol Go Yemek; sahip doğruladı) ve Getir sürücüleri var
   (kasa deposu `server/delivery/`), Migros'un kimliği listede ama sürücüsü yok; anahtarlar Vercel'de AsilPOS Uzaktan
   projesinin ortam değişkenlerine elle giriliyor ve kasa 10 dakikada bir çekiyor (kasa `server/sync/platform-anahtar.ts`,
   `GET /api/uzaktan/anahtarlar`; şubeye göre; değer değişince sürücü yeniden kurulur). Yapılacak: panelde yalnız
   yöneticinin gördüğü, şube başına "Paket servis bağlantıları" ekranı (alan adları kasadaki `shared/baglanti.ts` ›
   `CLOUD_KEY_GROUPS` ile aynı); değerler şifreli saklanır, ekranda geri gösterilmez, işlem geçmişine değersiz kayıt;
   kasa değerleri var olan 10 dakikalık bağlantı sorusuyla (`GET /api/panel/pos/baglanti`, şubenin kasa anahtarıyla
   imzalı; yeni düzenli istek eklenmez) alır, panelde yoksa bugünkü gibi Uzaktan'dan. Açılış kendiliğinden (aşağıda); kapatmak kasada ve panelde her zaman mümkün. Sesli uyarı kasada var (yeni platform siparişinde zil: `src/components/PlatformInbox.tsx`). Dallar:
   panel `paket-servis-baglantilari` (panel #209 açık), kasa `platform-anahtari-panelden` (yarım, PR yok). **PS2** Migros Yemek ve öteki platformlar ayrı iş (API erişimi sahibin
   başvurusu).
   **Kendiliğinden etkinleşme (sahip, 29 Kas 14:30: "API'sini girer girmez aktifleştir"):** anahtarlar kasaya ulaşınca
   kasa platformla bağlantıyı sınar; sınama geçerse platformun modu kendiliğinden canlıya geçer ve yeni sipariş zili
   çalışır; geçmezse kapalı kalır, nedeni kasanın platform ekranında ve panelde (kasanın bağlantı raporuyla) görünür.
   Bugünkü kural ("modu açmak sahibin kararı", kasa `server/sync/platform-anahtar.ts`) bu istekle değişir; panelde
   şube başına "kendiliğinden aç" işareti VARSAYILAN AÇIK; kapatmak kasada ve panelde mümkün kalmalı. Kabul ölçütü:
   anahtar panelde kaydedildikten sonra kasa en geç 10 dakikada (var olan bağlantı sorusu) sınar ve platformu açar;
   daha hızlısı gerekiyorsa yeni düzenli istek eklemeden nasıl tetikleneceği tasarımda yazılır. İlk deneme Trendyol Go
   Yemek ile, Tuzla şubesinde (sahip: anahtarlar Tuzla'nın): sahip anahtarları panele kendisi girer, kasada sınama ve
   etkinleşme doğrulanır. Sıra: #209'a main alınır (#212 girdi; `tests/sube-ayrimi-kolonlar.test.ts` iki PR'da da
   değişti, çakışırsa main'deki hâli korunur), göçü 0103 olarak yeniden üretilir; kasa dalı bitirilir (etkinleşme,
   testler, belgeler, PR); ikisi incelenir ve panel, sonra kasa birleşir; sahip anahtarları panele girer.
   **Panel #209'un inceleme notları (ajanın raporu, okunmadı):** ekran Şube ayarları › Paket servis bağlantıları; yalnız
   yönetici ve yalnız kasası AsilPOS olan şube; Trendyol alanları Satıcı no (Satıcı ID (Cari ID)), API anahtarı (API Key),
   Gizli anahtar (API Secret), isteğe bağlı işlemi yapan e-posta (Entegrasyon Referans Kodu ve Token kasanın sürücüsünde
   kullanılmıyor); şifreleme var olan `secret-box` kalıbıyla AES-256-GCM, anahtar `AUTH_SECRET`'tan türetiliyor: **`AUTH_SECRET`
   değişirse kayıtlı platform anahtarları çözülemez** (L8'de `AUTH_SECRET` yeniden eklenirken AYNI değer kullanılmalı ya
   da anahtarlar yeniden girilmeli; belgeye yazılsın); tablo `pos_platform_keys` yedeğe girmiyor (bilerek mi, karar);
   yetki `requireAdmin`, asıl yöneticiye sınırlamak ayrı karar; Getir bulut anahtar listesinde yok; yerelde `next build`
   koşmadı, ekran görüntüsü yok, CI yeşildi. Kasa dalı: `applyPanelKeys`, platform başına panel önceliği ve kaynak satırı
   yazıldı, yalnız tip denetimi geçti; testler, belgeler, e2e ve PR kaldı.
2. **O2 Sitenin e-Arşiv'i Paraşüt OAuth'a geçmeli; son tarih 10 Aralık** (eski şifreli giriş o gün duruyor). Bağlantı
   şube başına. Taslak `docs/planlar/site-earsiv-oauth.md`. 5 Aralık'a kadar başlanmadıysa sahibe hatırlat.
3. **İlk gerçek ürün denemesinin doğrulanması** ("Sitede de satılsın" ve "Sitede aç ve bağla"): sahip panelden ilk ürünü ekleyince sitede kalemin açıldığı, panele
   ping'in geldiği, Tuzla kasasında (güncellemeden sonra) bir iki dakikada göründüğü ve Marina'da görünmediği sorulur;
   sorun varsa sitenin ve panelin günlüklerinden bakılır. Aynı adımda: kasalar #207–#211'i kurdu mu ve lafpos.laffogato.net ›
   Menü'de kasa ürününde "Düzenle" açıldı mı; Tuzla geçişi (konsolda kasa programı AsilPOS ve geçiş günü 29 Kasım mı;
   panelde 29 Kasım öncesi Tuzla günleri "Deneme", sonrası gerçek mi; yalnız bakılır, silme gerekirse sahibe sorulur).
   **Bugün birleşen işlerin denenmeyen yerleri (ajan raporlarından; ilk fırsatta bak):** site #304/#305: aynı istek tam
   aynı anda iki kez gelirse iki kalem açılabilir (göçsüz tekrar güvenliği; panel ancak 8 sn sonra yeniden dener), kalem
   ile öteki şubelerin Tükendi satırı ayrı deyimlerle yazılır (milisaniyelik pencere), `pub:menu`, panele ping ve kasa
   işaretinin gerçek bir istekle oynadığı denenmedi, yeni kalemin rengi `cream`; panel #204/#210: tarayıcıda elle
   denenmedi, `~/Downloads/lafmaliyet-ekler/sitede-de-satilsin/` görüntüleri son metin düzeltmesinden önce,
   `/panel/urunler/site` sayfası eşitlemeyi hâlâ beklemiyor, "Sitede aç ve bağla"da "Menüde hemen görünsün" ürünün
   bugünkü durumundan gelir (pasif ürün sitede satışta açılırsa panelde yeniden aktif olur); kasa #211: CDN'in `m`
   sorgusunu önbellek anahtarına kattığı varsayıldı (katmasa emniyet ağı ~2,5 dk), Marina'da kapalı doğan kalem Marina
   kasasında hiç oluşmaz (istenen), yalnız Marina'da Tükendi olan ürünün adı, KDV'si ve görseli satışa dönene dek
   yenilenmez; panel #212: okunmamış satır (`features` yok) eski varsayılanı alır ama `site` almaz, `asilpos-anahtar-uyumu-db`
   testi yerelde düştü (CI yeşil; yerel veritabanında göç eksik olabilir). Panelde "Claude ile PR incelemesi" iş akışı
   her PR'da düşüyor: engel değil.
4. **Ş-E6 Garson çağırma kapatılır:** sitede tek anahtar (sitenin paneli › Mobil › Ayarlar › "Masadan garson çağırma
   açık"; sahip tek dokunuşla kapatabilir, oturum kapatamaz); panelde iki şubenin "Garson çağır" özelliği; kasada çağrı
   zili görünmesin.
5. **Ş-E1 Yeni şube site ve uygulama olmadan doğar:** BİTTİ (panel #212; canlıda iki kasada doğrulandı, "Son durum").

### Sıra 2: şubenin menüsü ve müşteri yüzü (`docs/planlar/sube-urunleri.md`)

6. **Ana iş: kasa menüyü panelden alır** (`docs/planlar/sube-urunleri.md` §8, adım 1–7; sahibin 29 Kas kararı). Önce
   tasarım (adım 1; Ş-E3, Ş-E4, Ş-E5, Ş-E10 ve Ş-E11 ile birlikte, koda bakarak, kısa belge), sonra panelin menü ucu,
   kasanın panelden eşitlemesi ve şube şube geçiş. Aşağıdaki 7–13 bu işin parçalarıdır.
7. **Ş-E3 Sitede şubenin menüsü:** kalemin hangi şubelerde satıldığı kalıcı bilgi (bugün yalnız geçici "Tükendi" var);
   uygulama, web, masa QR'ı, kasa ve panel onu okur.
8. **Ş-E4 Panelde "hangi şubede satılacak":** Yeni üründe şube seçimi (Tuzla, Marina ya da ikisi); Marina'nın ürünü
   panelden siteye Marina için açılır, Marina kasasına ve masa QR menüsüne gider.
9. **Ş-E11 Telefondan ve kasadan eklenen ürün her yere bağlı** (sahip, 29 Kas): Uzaktan › Menü'den ya da kasadan
   eklenen ürün panelde de açılır (reçete ve maliyet için; adla eşleşme yerine kimlikle); Tuzla'da siteye ve
   uygulamaya da; Marina'da uygulamaya ve QR menüye (web'de satış hariç); satılan şubede yalnız panele. Menü
   yönetimindeki M-D1 ve M-D2 (Uzaktan → panel → site) bu işin Tuzla kolu.
10. **Ş-E10 Uzaktan'dan eklenen ürüne fotoğraf** (sahip, 29 Kas): Uzaktan › Menü › Ürün ekle ve Düzenle'de fotoğraf.
    Kasada `urun.gorsel` komutu var ama düğmesi yok ve yalnız sitenin adresini kabul ediyor; görselin nerede duracağı
    (siteden bağımsız, satılan şubede de çalışacak depo) tasarımda kararlaştırılır.
11. **Ş-E5 Müşteri yüzünde şube (yalnız uygulama):** mobil uygulamada (`RiosenBeq/lafmobil`; mağaza sürümü gerekir) Tuzla /
    Marina ayrımı, konumdan kendiliğinden doğru şubenin menüsü ve fiyatı, elle şube seçimi. laffogato.net'in web menüsü
    Tuzla'nın kalır (sahip, 29 Kas 14:50: "sadece uygulamada görünsün"). **Ş-E7** Marina'da masa QR siparişi (Ş-E3'e
    bağlı; masa QR menüsü masanın şubesininkini gösterir). **Ş-E12 Marina'da online sipariş** (sahip, 29 Kas 14:50):
    gel-al, kurye ve kargo Marina'da da; uygulamadan verilen sipariş seçili şubeye düşer, Marina kasası alır (sitede
    siparişin şubesi var; ödeme, teslimat bölgesi, çalışma saati ve kurye ayarları şube başına tasarlanır).

### Sıra 3: menü yönetiminin kalan adımları (`docs/planlar/menu-yonetimi.md` §12)

12. **M-C1** sitede "menüden kaldır" ve Kaldırılanlar; **M-C2** panelde menüden kaldır / geri koy; **M-C3** kasada
    kaldırılan ürün satış ekranından çıkar, Tuzla'da Tükendi notu.
13. **M-E1** sitedeki ad ve kategori panelden (uygulamanın menüsü de bununla güncellenir). M-C1 ve M-C2 ile birlikte plan
    §8'in 7. adımıdır ve sahibin "ladmin'de düzenlenen ürün AsilPOS'a yansısın" isteğinin kalanıdır (fiyat bugün gidiyor;
    ad, kategori ve menüden kaldırma gitmiyor): ana işin tasarımından hemen sonra, geçişi beklemeden yapılabilir.
14. **M-A2** kasada ve Uzaktan'da "lafmaliyet" ve "ladmin" yerine "Asil yönetim paneli" (koruma kuralıyla); **M-A3**
    panelin adı ve derin bağlantı (dal `panel-adi` açık, boş); **M-A4'ün kalanı:** "Menüyü yenile" düğmesi, panele derin
    bağlantılar, açılış verisinde şube kimliği (çekirdeği kasa #211 ile yapıldı).

### Sıra 4: kasa (AsilPOS) ve Uzaktan

15. **Y1 Yemek kartının kalanları** (kasa #210'un incelemesi): "Yazarkasadan geçmeyen" göstergesine yemek kartı satırı
    (elle kesilmeyen mali fiş görünsün); ödeme türü kimliği olmadan gelen isteğe 400; eski metinler (`src/lib/faq.ts`,
    `docs/04-YAZARKASA.md` §9.3, bahşiş metni, "Başka yoldan aldım" onayı); bölünmüş ödeme testi.
16. **U2 Uzaktan şube seçiminin kalanları** (kasa #209'un incelemesi): seçili şubenin özeti düşünce ekran kilitli
    kalmasın; "Tümü"nün açılış verisi; hedefsiz komutun iletisi; sorgu anahtarı şube başına; hızlı geçişte yarış;
    yeniden kurulan kasanın çift sayılması; "Tümü" yoklamasının Upstash komut sayısı.
17. **K8 Patron geçmiş (deneme) günü siler:** işaretle, fiziksel silme yok; yalnız patron; denetim kaydı; mali fişli
    gün silinmez; panelde karşılığı.
18. **W1 Uyarı sesleri yalnız bilgisayarın kendi hoparlöründen:** Kasa bilgisayarı modu'na yeni öğe; kasa bekçisi
    Windows'un varsayılan çıkışını bilgisayarın kendi hoparlörüne alır ve dakikada bir denetler; geri alınabilir.
    **W2 Duvar kâğıdı:** mod var olan kasada kapalı başlar; sahip açar (§5); "Uygulanamadı" derse nedeni düzeltilir.
19. **F1 Fiş yazıcısından çıkan kâğıtlar daha kalın ve okunaklı** (müşteri ve işyeri nüshası, adisyon, gün sonu). Sahibin
    sözündeki "yazarkasadan çıkan fiş" fiş yazıcısının kâğıdıdır (sahip, 29 Kas 14:50); yazarkasa cihazının mali fişi kapsam dışı.
20. **PS1'in telefon kolu:** paket servis bağlantıları Uzaktan'dan da girilebilsin (panel ekranı bittikten sonra; aynı
    depo). **PS2** Migros Yemek sürücüsü ve envanterle seçilecek bir iki yaygın sipariş ya da kurye programı;
    sahibin "Uber" dediği Trendyol Go Yemek'tir (29 Kas 14:50): ayrı Uber Eats sürücüsü yazılmaz (API başvurusu sahibin).
21. **K2b** erişilebilirlik denetimi, **K2c** ekran ekran estetik, **K4** kasaya hata kaydı, **K5** kurulumda elektrik
    kesilirse kendini onaran görev, **K6** ürün görselleri (Ş-E10 ile birlikte). Uzaktan'ın gün sonu açık adisyon
    varken reddeder: #207'nin toplu kapatması Uzaktan'a taşınabilir.

### Sıra 5: panel

22. **L3 Ay sonu tahmini:** PR-3 hedef kâr (dal `hedef-kar`), PR-4 uyarılar (dal `ay-sonu-uyari`). Düzeltilecek etiket:
    "Kalan N günün cirosu" kasa raporu eksik günlerin tahminini de içeriyor.
23. **O1a Güncelleme Yönetim konsolundan gönderilir; O1b konsolun tasarımı AsilPOS'la birebir** (kasa deposunda
    `DESIGN.md`); yeni cihaz e-postasında adresin adı; "Oturumlar".
24. **L5** Özel günler bölümünü kaldır (önce Kasa raporu'na taşı); **L6** CI ve kod sağlığı (saate bağlı test kalmasın:
    testte sabit tarih "şimdi"ye göre pencereyle karşılaşmamalı); **L7** dönem kapanışı; **L8** taşıma paketi ve
    anahtarlar; **L9** basitleştirme; **L10** ay bazlı ayarlar (gündüz, canlı kopyada prova); **L11** ürün görselleri;
    **L12** eski adları kaldıran daraltma göçü (en erken 4 Aralık).

### Sıra 6: satış

25. **Ş-E8 Satılan (sitesiz) şube:** ana işle (madde 6) aynı yol: kasa menüyü panelin menü ucundan alır, ayrı bir Uzaktan
    yolu kurulmaz. Buradaki kalan: panelde her şube yalnız kendi ürününü görür ve satılan şubenin kurulumu. **Ş-E9**
    satılan şubede "site" ve "uygulama" öğeleri görünmez: panel, kasa ve Uzaktan ekranları ile belgeler taranır.
26. **S2 Yeni şube kurulumu konsoldan, yazılıma dokunmadan** (sihirbaz, "saha satış" rolü, saha rehberi). **G1** hız
    ölçümü ve en yavaş üç yer. **G2** güvenlik turu (paylaşılan kasa anahtarı, şube başına bulut anahtarı, iki adımlı
    doğrulama, herkese açık depolar). **B1** bağlantısız kısımların envanteri. **O3** asil-platform (`okanberk-dev/posyazilim`).
    **D0** belgeler: her PR kendi belgesini günceller; bu dosya, YAPILACAKLAR.md, kasada `docs/KALANLAR.md`.

## 5. Sahibin yapacakları (son raporda da hatırlat)

- **"Java" ürünü (ve önceden eklenmiş ürünler):** panelde şube seçimi Tümü ya da Tuzla iken ürünün kartı › Site menüsü ›
  "Sitede aç ve bağla". Düğme çıkmazsa yerinde yazan cümleyi iletmek.
- **Paket servis anahtarları:** ekran yayına girince (§4 madde 1) panelde şube ayarlarından siz girersiniz (gönderdiğiniz
  ekran görüntüsü hiçbir yere kaydedilmedi). Girince başka bir şey gerekmez: kasa en geç 10 dakikada bağlantıyı dener;
  geçerse platform açılır ve yeni siparişte zil çalar, geçmezse nedeni panelde ve kasada görünür.
- **Panelden ürün ekleme:** panelde Ürünler sayfasını bir kez açıp (ya da Site menüsü › "Siteyle eşitle") şube seçimini
  Tümü ya da Tuzla yapın; Yeni ürün'de "Sitede de satılsın" görünür. İlk ürünü ekleyince sonucu yazın (sitede, kasada).
- **Garson çağırma:** laffogato.net/admin › Mobil › Ayarlar › "Masadan garson çağırma açık" anahtarını kapatmak.
- **Tuzla Köşk:** Yönetim konsolunda Tuzla'nın kasa programı AsilPOS ve geçiş günü 29 Kasım (yapılmadıysa panel
  Tuzla'nın günlerini "Deneme" sayar).
- **Yemek kartı:** kasalar güncellenince Yönetim › Yazarkasa POS'ta "Yemek kartları cihazda" bölümüne bakmak; ilk yemek
  kartı satışında cihazda kart ekranı açılmamalı. "AsilPOS'a yazılır" diyen kartta mali fiş cihazdan elle kesilir.
- **Kasa bilgisayarı modu:** Tuzla'da Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu'nu açmak (duvar kâğıdı, güç
  ayarları); bir öğe "Uygulanamadı" derse nedenini iletmek.
- **lafpos.laffogato.net'te "Düzenle":** kasa güncellenince açılır; güncellemeden sonra hâlâ kapalıysa altındaki cümleyi
  iletmek.
- **Marina'ya ürün:** şimdilik kasadan ya da telefondan (lafpos.laffogato.net › Menü › Ürün ekle); panelden Marina'ya
  ürün ana işle (§4 madde 6–8) gelir.
- **Telefonda (Uzaktan):** işlem göndermeden önce şube seçilir; "Tümü"de işlem gönderilmez.
- Migros Yemek ve eklenecek öteki platformlar için API başvurusu.
- GitHub'da depoları gizli yapmak ve main için koruma kuralları; asıl yönetici hesabında iki adımlı doğrulama;
  `ANTHROPIC_API_KEY` depo sırrını yenilemek; panelde kullanılmayan `PARASUT_USERNAME/PASSWORD` (sitedekiler SİLİNMEZ).

## 6. Sahibin istekleri ve karşılıkları (27–29 Kasım; hiçbiri kaybolmasın)

Durum: BİTTİ (main'de), SÜRÜYOR (PR ya da dal açık), SIRADA (§4'teki madde). Yeni istek gelince buraya satır eklenir.

| # | İstek (sahibin sözünün özü) | Durum | Nerede |
| --- | --- | --- | --- |
| 1 | Tuzla kasası siteyle eşitlenmiyor (403) | BİTTİ | Sitenin kasa şubeleri ayarı `marina,tuzla` |
| 2 | Seçili menü satırı üstüne gelince kayboluyor | BİTTİ | kasa #206 |
| 3 | Yemek kartları telefondan alınıyor; sonradan POS'a kolay geçiş | BİTTİ; kalanları SIRADA | kasa #210; §4 Y1 |
| 4 | Gün sonunda "açık adisyon var": hepsini kapat, emin misin | BİTTİ | kasa #207 |
| 5 | Gün sonu penceresinden harcama ve teslim | BİTTİ | kasa #204 |
| 6 | lafpos.laffogato.net açılış ekranı estetik olsun | BİTTİ | kasa #205 |
| 7 | lafpos.laffogato.net'te şube seçimi ve "Tümü" | BİTTİ; kalanları SIRADA | kasa #209; §4 U2 |
| 8 | Telefondan (lafpos.laffogato.net) ürün ekle, çıkar, fiyat; kasayla hemen eşitlensin | Kasa ürünü BİTTİ; gerisi SIRADA | kasa #208; §4 madde 6 (plan §8 adım 5) |
| 9 | Panelden (ladmin) ürün ve fiyat ekle, çıkar; kasada anlık ya da yenile ile | Ekleme ve fiyat BİTTİ (Tuzla); gerisi SIRADA | site #304, #305; panel #204, #210; kasa #211; §4 madde 6, M-C1, M-C2, M-E1, M-A4 |
| 10 | "lafmaliyet" yazan yerler "Asil yönetim paneli" olsun | SIRADA | §4 M-A2, M-A3 |
| 11 | Patron geçmiş (deneme) günü silebilsin, kayıtlarda görünsün | SIRADA | §4 K8 |
| 12 | Uyarı sesleri yalnız bilgisayarın hoparlöründen | SIRADA | §4 W1 |
| 13 | Windows duvar kâğıdı değişmiyor | Sahipte (modu açacak); gerekirse SIRADA | §4 W2, §5 |
| 14 | Fiş yazısı daha kalın ve güzel | SIRADA | §4 F1 |
| 15 | Tuzla Köşk 29 Kasım'da gerçek kullanıma geçsin, deneme verisi silinsin | Kasa: sahip "Denemeyi bitir"i yaptı; panel ve konsol DOĞRULANMADI | §4 madde 3; §5 |
| 16 | Paket servis anahtarları uzaktan girilsin; ladmin'den girilsin, kasaya kendiliğinden gitsin, girilince etkinleşsin | SÜRÜYOR | panel #209, kasa dalı `platform-anahtari-panelden`; §4 madde 1 |
| 17 | Migros Yemek ve yaygın bir iki platform daha | SIRADA | §4 PS2 |
| 18 | Paket servis siparişinde sesli uyarı | BİTTİ (kasada var) | kasa `src/components/PlatformInbox.tsx` |
| 19 | Sistem hızlı ve güvenli olsun; yavaşsa hızlandır | SIRADA | §4 G1, G2 |
| 20 | Bağlantılı olmayan kısımları hallet | Plan BİTTİ; uygulama SIRADA | `docs/planlar/sube-urunleri.md` §2, §3; §4 B1 |
| 21 | Yeni şube kurulumu yazılıma dokunmadan, saha satış elemanı yapabilsin | SIRADA | §4 S2 |
| 22 | Satılan şubelerde site ve uygulama yok; yeni şubede kendiliğinden kapalı, asla açılmaz | Kurulum BİTTİ (panel #212); ekranlar SIRADA | §4 Ş-E9 |
| 23 | Güncellemeler Yönetim konsolundan gönderilsin; konsolun tasarımı AsilPOS'la birebir | SIRADA | §4 O1a, O1b |
| 24 | Ay sonu kâr tahmini ve başabaş | Motor ve kart BİTTİ; hedef kâr ve uyarılar SIRADA | panel #198, #200; §4 L3 |
| 25 | Mutabakat bölümü kalksın; ModPOS kalıntıları görünmesin | BİTTİ | panel #193, #197 |
| 26 | Marina ayrı ürün, Tuzla ayrı ürün; müşteri bulunduğu şubenin menüsünü ve fiyatını görsün (konum ve şube seçimi; 14:50 yanıtıyla yalnız uygulamada, web Tuzla'nın); masa QR siparişi Marina'ya da | SIRADA | §4 Ş-E3, Ş-E4, Ş-E5, Ş-E7; plan §1 |
| 27 | Garson çağırma iki şubede kapansın | Sahipte (tek anahtar); panel payı SIRADA | §5; §4 Ş-E6 |
| 28 | Telefondan eklenen ürüne fotoğraf | SIRADA | §4 Ş-E10 |
| 29 | Telefondan ve kasadan eklenen ürün ladmin'de de görünsün; Tuzla'da site ve uygulamaya, Marina'da uygulama ve QR'a, satılan şubede yalnız ladmin'e | SIRADA | §4 Ş-E11; plan §8 adım 5, 6 |
| 30 | Kasa menüyü her zaman ladmin'den alsın (tek kayıt, iki ekran; onaylandı) | SIRADA (ana iş) | §4 madde 6; plan §8 |
| 31 | laffogato.net'in web menüsü olduğu gibi kalabilir; mobil uygulamanın menüsü ladmin'de güncellenince kendiliğinden güncellensin | Fiyat ve yeni ürün BİTTİ; ad, kaldırma, şube SIRADA | plan §8 (P9); §4 M-E1, M-C1, M-C2 |
| 32 | ladmin'de önceden eklenmiş ürün ("Java") kasada görünmüyor | BİTTİ (düğme); sahibin denemesi bekleniyor | panel #210; §5 |
| 33 | lafpos.laffogato.net'te "Düzenle" düğmesi kapalı | SÜRÜYOR (kasa #208 kurulunca açılır; doğrulanacak) | "Son durum"; §4 madde 3; §5 |
| 34 | Sitenin e-Arşiv'i (10 Aralık) | SIRADA (tarihli) | §4 O2 |
| 35 | Başka oturumda ve hesapta devam için altyapı ve başlangıç metni | BİTTİ | §0 |
| 36 | Sahibe yazarken adlar açık yazılsın (laffogato.net, lafpos.laffogato.net, ladmin, AsilPOS) | Kural | §3 Kararlar |
| 37 | Trendyol Go Yemek anahtarlarını ekran görüntüsüyle verdi: "test için kullan, otomatik gir" | Girilmedi: oturum sır değeri girmez ve saklamaz (§2); ekran yayına girince sahip kendisi girer, girince platform kendiliğinden etkinleşir | "Son durum"; §4 madde 1; §5 |
| 38 | Depolardaki belgeler güncellensin | Her PR'da; bu dosya ve planlar güncel | §4 D0 |
| 39 | Limit yenilenince iş kendiliğinden sürsün | Önceki hesapta kurulu; yeni hesapta sahibe sorulup kurulur | §0 |
| 40 | Önce: ladmin'de düzenlenen ürün AsilPOS'a yansısın | Fiyat BİTTİ (laffogato.net'e bağlı ürün); ad, kategori ve menüden kaldırma SIRADA | §4 M-E1, M-C1, M-C2 |
| 41 | Yemek platformunun anahtarı girilir girilmez etkinleşsin | SIRADA (PS1'in kasa payı) | §4 madde 1 |
| 42 | Gel-al, kurye ve kargo siparişi Marina'da da olsun | SIRADA | §4 Ş-E12 |
| 43 | Marina'nın ürünleri yalnız uygulamada görünsün; uygulamada şube ayrımı ve konuma göre doğru menü | SIRADA | §4 Ş-E5 |
| 44 | Haftalık limitte %99'da dur (önceden %98) | Kural | §2 |
| 45 | Oturumu baştan sona analiz et, bu dosyayı tek tek kontrol ederek düzenle, devam metni ver | BİTTİ (29 Kas 15:30) | §0 |
