# Kalanlar ve devam (3 Aralık 2026, 09:30)

Kullanıcı **"kalanlardan devam et"** derse bu dosyayı baştan sona oku ve §4'teki sıradan devam et. Her oturum bitmeden
(ya da kullanım sayaçları §2'deki eşiğe varmadan) bu dosyayı güncel duruma getir: biten iş §4'ten çıkar ve PR numarasıyla
YAPILACAKLAR.md › Bitenler'e yazılır, yeni iş sıraya girer. Bu dosya main'de durur; değişikliği belge PR'ıyla gider.
Tarihçe burada tutulmaz: YAPILACAKLAR.md › Bitenler, `docs/planlar/DEVAM.md` ve saatli günlük `DURUM.md`'de.

Depolar: okanberk-dev/lafmaliyet (panel, "ladmin", Asil yönetim paneli; Next.js 16, Drizzle, Postgres, Vercel),
okanberk-dev/lafpos (kasa, "AsilPOS" ve AsilPOS Uzaktan; Hono, SQLite, React; Windows programı), okanberk-dev/laffogato
(site laffogato.net ve mobil uygulamanın arka ucu), RiosenBeq/lafmobil (mobil uygulama; yerelde kopyası yok). Sahip
bütün depolarda değişiklik yapma izni verdi (29 Kas).

Arayüz, belge, commit ve PR metinleri Türkçe (sitede commit iletisi İngilizce: deponun kuralı). Sahip yazılımcı değil,
çoğu zaman telefondan yazıyor ve tam yetki verdi: **önerinle devam et**, yalnız gerçekten onun vereceği kararı sor (§2).
Sahibe yazarken sade Türkçe: ne değişti, ne yapması gerekiyor.

## 0. Yeni oturumda devam (başka Claude hesabında da)

**3 Aralık 2026 ~09:30: sahip yeni bir Claude hesabına geçti.** Eski hesabın haftalık sayacı %95'te (3 Ara 17:00'de
yenilenir); iş yeni hesapta sürer. Eski hesapta alt oturumların hepsi arşivlendi (kasa-hatti-2, site-hatti, asistan-hatti,
05:05 yedeği); ana-oturum-5'in zamanlanmış işleri (saatlik sayaç, 09:13 denetimi, 17:04 "kalanlardan devam" tetiği) silindi;
uygulamanın zamanlanmış görev listesinde etkin görev yok. **Eski hesapta 17:04'te kendiliğinden iş açılmaz; iki hesap aynı
anda aynı depoda çalışmaz.** Bütün iş GitHub'da: 3 Ara 09:00 taramasında hiçbir yerel kopyada commit'lenmemiş ya da
itilmemiş iş yoktu (29 Kas'tan PR'sız kalmış kasa dalı `yeni-giris-ekranlari` yedek olarak itildi; gerekmedikçe dokunulmaz).

**Yeni hesapta oturum planı (ana oturum kurar; effort sahibin ilkesiyle, §2):**

| Oturum | Depo | Effort | İş sırası |
| --- | --- | --- | --- |
| ana oturum | hepsi (koordinasyon) | medium | Bu dosyayı ve DURUM.md'yi okur, alt oturumları başlatır, toplu birleştirme, sayaç ve zamanlanmış denetimler, durum e-postası, bu dosyanın güncellenmesi |
| kasa-hatti-3 | `lafpos` | high (inceleme xhigh) | TUT-1 kasa payı → K5 (P7'den sonra birleşir) → #260 Y1 bitir → U2, UG1, GS1 → DS-2 kalanları → KEL-1…3 → §4.7 kasa |
| panel-hatti | lafmaliyet | high (inceleme xhigh) | P7 → TUT-1 panel payı → #297 EA-9.4 bitir (para: xhigh doğrulama) → AI1-a küçükleri → Dependabot cross-spawn → MK4-b2 (taze tam yedek) → §4.1 tablosu ve panel küçükleri → §4.7 panel |
| site-hatti-2 | laffogato + lafmobil | medium | site #297 taslağı (RiosenBeq kimliğiyle yeniden yaz ya da kapat) → TUT-1 site ve uygulama payı → §4.7 site ve uygulama → GEÇİŞ sonrası Ş-E5, S7 |
| asistan-hatti-2 | lafmaliyet (EL1, kendi dalı) | medium | PEL-3 → PEL-4 → PEL-5 |

Panelde iki yazan oturum (panel-hatti, asistan-hatti-2) ayrı dallarda ve ayrı dosyalarda çalışır; aynı dosyaya dokunacak iş
sırayla yapılır; birleştirmeyi ana oturum toplu yapar. TUT-1 ve K5/P7'nin keşif notları depoda:
`docs/planlar/tut-1-tutarlilik.md` ve `docs/planlar/k5-p7-tasarim.md` (3 Ara sabahı salt okur keşif; uygulamadan önce
bağımsız inceleme gerekir).

**Yeni hesapta ilk kurulacaklar:** (1) sayaç zamanlayıcısı (20 dakikada bir, sessiz; eşikler §2); (2) GEÇİŞ Marina denetimi
(§4.5; 09:13 denetiminin sonucu §1'de; yapılmadıysa ilk iş); (3) durum e-postası için Claude in Chrome yeni hesapta bağlı
olmalı: bağlı değilse sahibe tek satır yazılır ("Chrome'daki Claude uzantısında yeni hesapla oturum açın"; Gmail sahibin
Chrome'unda açık, ajan parola girmez); (4) sahip çoğu zaman telefondan izliyor: ana oturum ve alt oturumlar Remote Control'de
açık olsun; (5) bu Mac'teki Claude belleği (`~/.claude/projects/-Users-okanberkmanavoglu-Downloads-lafmaliyet/memory/`)
kuralları da taşır; yoksa §2 yeter.

Gerekenler bu Mac'te hazır: yerel kopyalar `~/Downloads` altında lafmaliyet ve `lafpos` klasörleri; sitenin kopyası
`~/Downloads/asilpos-worktrees/site-main` (yoksa `gh repo clone okanberk-dev/laffogato`); çalışma ağaçları
`~/Downloads/asilpos-worktrees/` (yeni iş için main'den yeni ağaç; klasör silinmez); saatli günlük ve yardımcı betikler
`~/Downloads/lafmaliyet-ekler/` (`DURUM.md`, `PLAN-1-ARALIK.md`, `tamlik-denetimi-1-aralik.md`, `OZET-30-KASIM-1-ARALIK.md`,
iş tanımları `is-tanimi-*.md`, `ex1-plan.md`, `panel-birlestir.sh`, `asil-gorev.js`, `anahtar-envanteri.md`; ModPOS arşivi
`modpos-tuzla/`); `gh` ve `vercel` komutları bu makinede oturum açık (Vercel kapsamı `okans-projects-fcf7250e`); panelin
veritabanı testleri için yerel Postgres (`postgres://localhost/postgres`). Başka bilgisayarda önce depolar klonlanır ve
`gh auth login` yapılır; günlük o zaman yalnız bu dosyadır.

Otomatik devam: oturumun içinde kurulan zamanlanmış devamlar o oturuma bağlıdır; uygulamanın zamanlanmış görev
listesindeki yedek görevler (ör. `asil-devam-limit-1605`) her devamda kapatılır ya da metni güncellenir. Yeni oturum ya da
hesap, limit yenilenince kendiliğinden devam istiyorsa §2'deki "Otomatik devam" adımlarıyla yeniden kurar.

**İşler alt oturumlara bölünür (sahip, 2 Ara):** `kasa-hatti` (kasa deposu) ve `site-hatti` (site deposu ve uygulama) alt oturumlarında
yürür, panel işleri ana oturumda kalır; depo başına tek yazan, ayrıntı her deponun kendi belgesinde (kasada `docs/KALANLAR.md`, sitede
CLAUDE.md). **Uzaktan Denetim turundan yeni oturum başlatılamaz** (kart gösterilemez): alt oturumu sahip masaüstü uygulamasından başlatır;
o zamana dek ana oturum aynı hattı iş akışıyla kendisi yürütür. Ana oturum oturum içi **sayaç zamanlayıcısı** kurar (20 dakikada bir,
sessiz); **5 saatlik sayaç %90'a** (sahip, 3 Ara) gelince yeni iş başlatılmaz, alt oturumlara "güvenli noktada dur" yazılır, limit yenilendikten birkaç
dakika sonra **otomatik devam** eder ve alt oturumlara "devam" iletisi gider (§2).

Yeni oturuma yapıştırılacak başlangıç metni:

```text
okanberk-dev/lafmaliyet (panel, "ladmin"), okanberk-dev/lafpos (kasa "AsilPOS" ve AsilPOS Uzaktan) ve
okanberk-dev/laffogato (site ve mobil uygulamanın arka ucu) depolarında kaldığımız yerden devam et.

Önce ~/Downloads altındaki lafmaliyet ve `lafpos` klasörlerinde main'e geç ve `git pull` yap; KALANLAR.md'nin
başlığındaki tarih 3 Aralık 2026 09:30'dan eskiyse dur ve bana yaz. Sen bu hesaptaki ana oturumsun: KALANLAR.md §0'daki
oturum planını kur (alt oturumları tablodaki effort'la başlat, depo başına tek yazan). Sonra oku ve işe başla:
1. ~/Downloads/lafmaliyet/KALANLAR.md (kurallar, durum, sıralı görev listesi; baştan sona)
2. ~/Downloads/lafmaliyet-ekler/PLAN-1-ARALIK.md (güncel plan; KALANLAR §4 bunu izler, çelişkide KALANLAR geçerli)
3. Tasarımlar (~/Downloads/lafmaliyet/docs/planlar/): disariya-satis.md (DS-1…DS-13), surekli-stok.md (ST1-1…ST1-9),
   tut-1-tutarlilik.md ve k5-p7-tasarim.md (sıradaki ilk iki iş), kasa-menu-panelden.md (§10 sitesiz şube; §11 PR
   listesi), sube-urunleri.md, menu-yonetimi.md (çelişkide
   kasa-menu-panelden.md ve KALANLAR.md geçerli); EX1 için ~/Downloads/lafmaliyet-ekler/ex1-plan.md ve
   ex1-olcum-sonucu.md; iş tanımları ~/Downloads/lafmaliyet-ekler/is-tanimi-*.md (GERİ1, AI1, AS1, ST1, EX1, ÜE2,
   dışarıya satış)
4. ~/Downloads/lafmaliyet-ekler/DURUM.md: son "DURUM ÖZETİ" satırı ve ondan sonraki bütün satırlar (saatli günlük;
   yeni satırları oraya ekle); 30 Kas–1 Ara özeti OZET-30-KASIM-1-ARALIK.md; tamlık denetimi
   tamlik-denetimi-1-aralik.md (742 kayıt)
5. Kasa deposunda (~/Downloads altında `lafpos` klasörü) AGENTS.md, DESIGN.md ve docs/KALANLAR.md; sitenin CLAUDE.md'sinde
   "Çalışma Kuralları"

Her depoda önce `git fetch`. Üç depoda açık PR'lara bak (başka oturumlar da çalışıyor olabilir; aynı dosyalara dokunan
işi başlatma). Sonra KALANLAR.md §4'teki sıradan devam et; her işi ayrı dal ve ayrı PR olarak yap, birleştirmeden önce
origin/main'i al ve farkı oku, yalnız CI yeşilken birleştir, birleştirince canlıda yokla ve günlüğe yaz. Kurallar
KALANLAR.md §2'de (commit kimliği RiosenBeq <okanberk16@gmail.com>; commit ve PR'da yapay zekâ izi yok, "iz denetimi"
CI işi yakalar; sır değeri yazdırma; panelde göçlü ya da kod içeren PR 22:00-03:00 arası birleşmez, ben açıkça izin
vermedikçe; canlı şubede plansız kesinti yok; aynı anda en çok iki ajan, yerelde tam derleme yok; her iş "site yokken de
çalışır"; kullanıcıya dönük her PR sürümü artırır). Kararları önerdiğin gibi al ve günlüğe yaz; yalnız geri alınamayan,
canlı şubeyi kesen, para ya da parola gerektiren adımda bana sor. 5 saatlik sayaç %90'a (durup yenilenmeden sonra kendiliğinden
devam et, alt oturumlara da devam iletisi gönder), haftalık sayaç %98'e gelince KAPANIŞ: her işi PR'a aç, yeşil ve incelenmiş olanı birleştir, yarım işi "ARA KAYIT (yarım)" diye commit'le, push'la, günlüğü ve KALANLAR.md'yi eksiksiz güncelle, limit yenilenince devam edecek
zamanlanmış görevi kur. Bana sade Türkçe yaz: ne değişti, ne yapmam gerekiyor.
```

## 1. Güncel durum (3 Aralık 2026, 09:30)

**Sürümler:** panel (Asil yönetim paneli) **0.19.0**, kasa (AsilPOS) **0.12.0** (güncelleme kanalında), site **0.5.0**, uygulama
lafmobil #49'a kadar. Marina kasası **0.7.0** (2 Ara 21:47'den beri kapalı; açılınca gün kapalıyken 0.12.0'a güncellenmeli), Tuzla kasası 0.11.0.

**2 Ara 14:45 – 3 Ara 05:30 main'e girenler** (saatli kayıt `DURUM.md`; panel PR'ları canlıda yoklandı):

| Depo / iş | Ne |
| --- | --- |
| Panel #288 **GEÇ-Marina-b + c** (0.15.0) | Sitenin şube fiyatı ve adı her çekimde panele; panelde girilen fiyat ezilmez |
| Panel #292 **TERİM-1** (0.16.0) | Sade terimler ("Karma" → "Geçiş dönemi"), kalanlarda açıklama balonu; sözlük `src/lib/terimler.ts`, `docs/TERIMLER.md` |
| Panel #284 **EL1 PEL-1** | Ses kanalı araç çekirdeği (canlıda KAPALI; dar ilk sürüm: 13 araç, ödeme/tedarikçi yok; `docs/ASISTAN-SES.md`) |
| Panel #293 **P10** (0.17.0, göç 0114) | Ürün kartında Menüden kaldır / geri koy, Bu şubede satılmasın, görünen ad, menü kategorisi; son şubeden çıkarma yok; fiyat bağı kuralı |
| Panel #294 **M-A3** (0.17.1) | Görünen eski adlar kalktı; kasa menü yolları tek kaynak `src/lib/asilpos/kasa-yollari.ts`; derin bağlantı `?kalem=&site=&sube=`; sekme adı "Asil yönetim paneli" |
| Panel #298 (0.17.2) | Kasanın yeni düğme adları panelde (eski kasada parantezde eski ad; `KASA_MENU_DUGMELERI`); kart, kasanın raporu ve geçişi kendiliğinden yaptığını söyler |
| Panel #295 **EL1 PEL-2** (0.18.0, göç 0115) | Asistan kurulumu, oturum ve webhook uçları, Ayarlar › Asistan, asistan görüşmeleri (varsayılan KAPALI) |
| Panel #296 **AI1-a** (0.19.0) | Genel bakış'ta "İçgörüler" kartı (kurallı, yapay zekâsız, yalnız okur; kendi Suspense'inde; `docs/ICGORULER.md`) |
| Kasa #256, #257 (0.9.0), #258 **MERKEZ-SURUM** (0.10.0) | Açılış titremesi; fotoğrafsız kartta logo; Merkez penceresi + sürüm seçimi ve eski sürüme dönüş |
| Kasa #259 **TERİM-1 kasa** (0.11.0) | Kasa ve Uzaktan'da sade terimler; düğme adları "Menüyü panelden almayı dene", "Menüyü tamamen panelden al", "Menüyü yine siteden al" |
| Kasa #261 **GEÇ-OTO** (0.12.0) | Geçiş döneminde rapor kendiliğinden (gün açılınca ilk menü çekiminden sonra, işaret değişince, en geç 20 saatte bir); panel kipinde gün kapanınca engel yoksa kasa kendisi geçer; Uzaktan › Kasa › "Menünün kaynağı" (`menu.panel` komutu, sahip + yönetici) |
| Kasa #262 | Kasa `docs/KALANLAR.md` "Şu anki durum" |
| Uygulama lafmobil #49 **Ş-E7 + Ş-E5a** | Şube seçici ve masanın şube menüsü (`BUILD_FEATURES.branchMenus=false`; açan mağaza sürümü GEÇİŞ Marina + Tuzla sonrası, sahibin hesabı) |

**Açık PR ve yarım işler (3 Ara 05:30):**

| PR | Dal / ağaç | Durum | Ne kaldı |
| --- | --- | --- | --- |
| Panel **#297 EA-9.4** (gelen iade e-Faturası satış iadesi) | `ea-9-4-iade-efatura`, baş 00ec3b5d (GitHub'da) | Eski hesaptaki iş akışı sürdürülemez; CI kırmızı | panel-hatti: dalı al, CI'ı düzelt, ayrı salt okur xhigh doğrulama (para), sonra toplu birleştirme |
| Kasa **#260 Y1** (yemek kartı kalanları) | `y1-yemek-karti-kalanlari`, baş 475d743d (GitHub'da, tek commit) | Yarım, incelenmedi; eski hesaptaki iş akışı sürdürülemez | kasa-hatti-3: dalı al, eksikleri tamamla, bağımsız inceleme (para: xhigh), squash |
| Site **#297** (eski taslak, karaoke ciro) | `claude/amazing-ritchie-beq9h4` | "Claude" kimlikli commit + iz satırı + kırmızı CI | site-hatti-2: RiosenBeq kimliğiyle yeniden yaz ya da kapat |

**Oturumlar (3 Ara 09:0x):** eski hesabın oturumları arşivlendi (ana-oturum-5, kasa-hatti-2, site-hatti, asistan-hatti, 05:05 yedeği);
çalışan oturum ve zamanlanmış iş yok. Yeni hesapta oturum planı §0'da. Eski ortak not klasöründeki keşif notları depoya taşındı
(`docs/planlar/tut-1-tutarlilik.md`, `docs/planlar/k5-p7-tasarim.md`); oturumların devir ve kapanış notları
(`site-hatti-kapanis.md`, `site-hatti-devir.md`, `asistan-hatti.md`, `kasa-24s-tasarim.md`, `ana-oturum-devir-2ara-21.md`)
`~/Downloads/lafmaliyet-ekler/devir-notlari/` altında.

**GEÇİŞ Marina denetimi (3 Ara 09:06, Uzaktan › Merkez):** Marina kasası hâlâ kapalı (son görülme 2 Ara 21:47), sürüm 0.7.0,
"Güncelleme istendi · Kasa aldı · gün sonunda kurulacak". Tuzla 0.11.0, çevrimiçi, gün açık, güncelleme 08:52'de gönderildi (gün
sonunda kurulur). Yeni hesabın ana oturumu Marina kasası çevrimiçi olunca bakar (Merkez'de "Son görülme" bugünse): 0.12.0'a geçti mi;
Uzaktan › Menü › Marina'da Tea M 75 ₺ / L 100 ₺ (3 Ara 05:00'ten geçerli) görünüyor mu; kasanın geçiş raporu engelsiz ve 24 saatten
tazeyse panelde **"Menüyü tamamen panelden al"** (yalnız Marina; geri alma "Menüyü yine siteden al"). Marina bugün 0.7.0'da kalırsa
güncelleme bu gece gün kapanınca kurulur, rapor 4 Ara açılışında gelir, panel adımı 4 Ara'da; GEÇİŞ Tuzla en erken ≈ 6 Ara. Rapor
yoksa sahibe yazılmaz, 3 saat sonra yeniden bakılır. Eski hesabın haftalık sayacı 3 Ara 17:00'de yenilenir; eski hesapta iş açılmaz.

**Bilinen:** `tests/asistan-ses-db.test.ts` (#284'ten) tarih ve gece saatine bağlıydı (00:00–05:00 arası Bugün'ün ödeme sayısı;
ayın 2'sinden sonra ay özetinin hesap satırı boş): 3 Ara'da #294 ile tarihten bağımsız yapıldı. Dependabot #5 (cross-spawn 7.0.x,
yalnız Windows'ta) → 7.1.0 (küçük bağımlılık PR'ı).

### Önceki durum (2 Aralık 2026, 14:45)

**Sürümler** (her kullanıcıya dönük PR artırır; kural §2): kasa (AsilPOS) **0.8.0** (kasa-hatti'nin sonraki PR'ları 0.8.1 ve 0.9.0), Asil yönetim paneli **0.14.1**, site **0.5.0** (site hattı alt oturumu yürüttü). Sürüm kasada "AsilPOS 0.8.x (commit)"
ve Uzaktan'da "sürüm 0.8.x", panelde Ayarlar'ın altında, sitenin yönetim panelinde Ayarlar'ın altında görünür; notlar kasada
ve sitede `CHANGELOG.md`, panelde `SURUM-NOTLARI.md`.

**Açık PR ve koşan iş (2 Ara 14:45):** panelde **#284 EL1 PEL-1** (asistan araç arka ucu, canlıda kapalı; ses kanalında kişisel ücret için
izin listesi turu 3 sürüyor) ve **#288 GEÇ-Marina-b + c** (ikinci düzeltme turu; panelde girilen şube fiyatı ezilmeyecek); kasada **#256**
açılış titremesi (0.8.1) ve **#257** LOGO-KART (0.9.0); sitede **#297** taslak, dokunma (lafmobil #48 birleşti). Alt oturumlar (sahip: "alt
sohbetlere devrederek koordineli ilerle"; depo başına tek yazan): **site-hatti** işini bitirdi (aşağıda), **kasa-hatti** çalışıyor (kasa
deposunda `docs/KALANLAR.md`); panel işleri ana oturumda. Uzaktan Denetim turundan yeni alt oturum başlatılamaz (§0). Saatli kayıt
`DURUM.md` ("[site]", "[kasa]" önekli satırlar alt oturumların).

**2 Ara 04:45 – 14:45 arasında main'e girenler ve veri işleri** (hepsi canlıda yoklandı; kasalar yeni sürümü gün kapalıyken kurar):

| Depo / iş | Ne |
| --- | --- |
| Panel #280 **ŞA-2** (0.10.0) | Şube seçiliyken işletme geneli kayıtlar (Ödemeler, Faturalar, Tedarikçiler, nakit, stok değeri, komisyon, zil, e-posta) yalnız tek satır not; muhasebeci varsayılanları yalnız şube; seçici altında "firma geneli" işareti |
| Panel #281 **ST1-5a** (0.11.0, göç 0112) | Eldeki stok'ta ağırlıklı ortalama birim maliyet, Sayım notları, eksik geçmiş sayımda "kalanları 0 say", reçetesiz uyarı, "Faturaları şimdi çek", fatura → stok tarihli şube ayarı, Geçmiş dönem defter raporu |
| Panel #282 **ST1-AI** (0.12.0, göç 0113) | Eşleşmeyen fatura kalemine hammadde, paket çarpanı, birim fiyat önerisi (önce Haiku, emin değilse Opus medium; onaysız yazılmaz; günlük 80 çağrı sınırı; Ayarlar'dan kapanır). Canlıda Öner denendi: temizlik malzemesine "öneri yok" dedi (doğru), hiçbir şey yazılmadı |
| Panel #283 **Ş-E6 panel payı** | Kasa bağlantı yanıtına `ozellikler.garson` (yalnız ekleme; sürüm yok) |
| Panel #286 (0.12.1) | Hesap kuralı sürümü açıklamasında "paket bu kurala geçmedi" cümlesi kalktı |
| Panel #285 **EX1 PR 10** (0.13.0) | Sürüm 3: personel maliyeti yasal bordrodan (sürüm 1 ve 2 bit düzeyinde aynı) |
| Panel #287 **P4** (0.14.0) | Menü işareti siteye ve Uzaktan'a taşınır (iki Vercel anahtarı girildi; yoklama temiz) |
| Panel #289 **EX1 PR 10-b** (0.14.1) | Sürüm 3'te kapanmış ayın personeli korunur (kapanıştan sonra işe başlama ayı vb. değişikliği reddedilir), uyarı ve önizleme metinleri |
| Kasa #253 **KT1-PR2** (0.7.0) | Sayımsız günün sayımı kasiyerde, "Kasayı devret" |
| Kasa #254 **Ş-E6 kasa payı** (0.7.1) | Garson çağırma şubede kapalıyken kasada zil ve şerit gizli |
| Kasa #255 **KASA-24S** (0.8.0, göç 0029) | Kapanış ve otomatik gün sonu saati 24 saat (gece saatleri), Uzaktan'dan da (`ayar.kapanis`); yanlış yazılan açılış nakdi kasada ya da Uzaktan'dan (`gun.acilis`) düzeltilir (denetim kaydı). Panel payı SIRADA |
| Site #326–#333 (0.2.1 → **0.5.0**), lafmobil #43–#48 | AU-CIKIS (admin çıkışı sunucuda oturumu da kapatır), alkol doğrulaması, deleteMe kimlik yedeği, audit-log imhası, bootstrap `yesterdayClosesAt`, `/uygulama` karşılama ve davet, renk tonu tek liste, şube başına sipariş e-postası alıcıları (göçler uygulamada); uygulamada Marina masası Tuzla'nın anahtarıyla kapanmaz, Apple ile giriş (kapalı anahtarla), belge tazeleme. LM-S2 kanıtla ertelendi (cüzdan ve hediye kartı uçları sitede yok) |
| Veri (sahibin oturumu) | **Hesap kuralı sürümü 2** (08:06) ve **sürüm 3** (10:51) Aralık 2026'dan girildi, sahibin onayıyla (Tuzla Aralık personel 103.881 ₺, ölçümle aynı; kapalı aylar sürüm 1'de); **Kasım sayımında** 1.000 adet 8oz sıcak bardak "Bardak 8oz baskısız"dan reçetelerdeki "Karton bardak 8oz"a taşındı (Kasım stok değeri ≈ +4.290 ₺); **Vercel'e** `ASILPOS_UZAKTAN_PANEL_SECRET` (iki projede), `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET` (panelde) sahibin elinden girildi, `ELEVENLABS_API_KEY` panelde yenilendi ve kısıtlı izinli (`lafpos`'taki BOŞ, §5); Marina kasası 0.7.0 (güncel) |

**2 Ara 22:30 – 04:45 (gece) main'e girenler ve veri işleri** (hepsi canlıda yoklandı):

| Depo / iş | Ne |
| --- | --- |
| Panel #275 **MK4-b1** (0.8.2) | Görünen "ModPOS" metinleri "Eski kasa"; Kasa gün görünümünde karşılaştırma ve "farklı" uyarıları kalktı; muhasebe paketi "Kasa Z no / Kasa Z toplamı" |
| Panel #276 **EX1 PR 11c** (0.8.3) | Muhasebe paketi ve çalışma kitabı motorun yuvarlanmış değerinden (`money.ts` `ayKurus`/`ayToplam`/`aylarToplami`); sürüm 1 aylar bit düzeyinde aynı |
| Panel #277 **ŞA-1** (0.8.4) | Tümü + çok şubede yeni kaydın şubesi sorulur; tek şubeli Paraşüt hesabının faturası o şubeye (tedarikçi varsayılanı önce); Ayarlar › **Açılış öncesi kayıtlar** toplu atama aracı (önizleme, Geri al); göç 0111 kasadan çıkan şubesiz harcamalar |
| Panel #278 **MK4-c** (0.9.0) | Satışlar eski kasa listesi yükleme, Ayarlar Eski kasa geçmişi içe aktarma, Site menüsü Eski kasa adları aracı kalktı; `modpos-gunler` gövdesi aynı; MODPOS belgeleri `docs/arsiv/`. Aday liste (silinmedi) DURUM 2 Ara 04:37 |
| Kasa #252 **KASA-E2E** | Uzaktan e2e kimlik adımı olaya bağlı (açılış ekranı devri yarışı); yalnız test |
| Veri (sahibin oturumu) | **Tuzla Kasım ay sonu sayımı** girildi (106 kalem, 206.935 ₺; PDF + PDF'te olmayanlar Ekim + fatura − satış×reçete − zayi; ayrıntı `lafmaliyet-ekler/stok-sayim-kasim-girilen.md`); **Tuzla sürekli stok** 1 Aralık'tan başladı; **FA-2** 5 ve 8 Kasım Z'ye göre düzeltilip yeniden içe aktarıldı; **Marina açılış günü 13.11.2026**; şubesiz **131 fatura → Tuzla** (tedarikçi varsayılanları Tuzla); açılış öncesi **22 kayıt → Tuzla** (Muhasebeci ve Paraşüt işletme geneli); mükerrer "Güvenlik / alarm (Pronet) 3.500" Eylül sonunda durduruldu, Kasım elle hücresi silindi; **PRONET** Aralık'tan 6.000 ₺ KDV dahil (5.000 + %20), Tuzla; sahibin hesabında şube görünümü "Hepsi yalnız şube"; basılı gün sonu rehberi `~/Downloads/Gun-Sonu-Rehberi.html` yeniden üretildi (E5) |

**1 Ara 14:20 – 21:00 arasında main'e girenler** (saatli kayıt `DURUM.md`; hepsi canlıda yoklandı, kasalar yeni sürümü gün
kapalıyken kurar):

| Depo | Bitenler |
| --- | --- |
| Kasa (`lafpos` deposu) | #247 **GERİ1** önceki sürüme bilinçli dönüş (0.5.0): kasada ve Uzaktan'da sürüm listesi (`guncelleme/surumler.json`, en çok 10), gün kapalı + göç uyumu + menü kipi denetimi, dönüş öncesi yedek, sürüm sabitleme (kasa `sabit.json` + Merkez nabzı), Uzaktan `surum.donus` komutu yalnız sahip · #249 hesap sözleşmesi §12 kasa kopyası · #248 **DS-2** sitesiz kurulum (0.6.0): yanıt `site:false` ise tohum menü/köşk/karaoke silinir (yalnız deneme modu ve satışsız), kip panel, site öğeleri ve Uzaktan menü metinleri gizli · #250 **MK4-a** ModPOS'un görünen izleri kalktı (0.6.1; rakamlar aynen) · #251 hesap sözleşmesi §12 sürüm 2 kopyası |
| Panel | #265 **ST1-1** stok defteri (0.5.0) · #266 **DS-1** sitesiz şube (0.4.0) · #267 **EX1 PR 7** `money.ts` (0.5.1) · #268 **ST1-2** satış düşüşü (0.6.0) · #269 **EX1 PR 8** hesap kuralı sürümü (0.7.0) · #270 **ST1-3** fatura girişi ve Bekleyen girişler (0.8.0) · #271 **EX1 PR 9** sürüm 2 tek kuruş (0.8.1; hiçbir ayda seçilmedi) · #272 bu dosya · #273 **MK4-b tasarımı** (`docs/planlar/modpos-veri-aktarimi.md` ve envanteri) |
| Uygulama (lafmobil) | #42 **LM-HBC** Supabase yalnız auth: Hermes 6.617.456 → 6.329.227 bayt (tavan 6.570.000 aynı) |

**Daha önce, 30 Kas 21:00 – 1 Ara 14:08 arasında main'e girenler** (kısa; "önce / sonra" ayrıntısı `OZET-30-KASIM-1-ARALIK.md`,
saatli kayıt `DURUM.md`). Hepsi canlıda yoklandı; kasalar yeni sürümü gün kapalıyken kurar.

| Depo | Bitenler |
| --- | --- |
| Kasa (`lafpos` deposu) | #234 **K4** panele geçiş (kuru çalıştırma, yedek, geri dönüş) · #236 **K8** kaldırılan ürünler kasadan kalkar · #237 CI süresi 45 dk · #238 **YK1** yemek kartı onayı, Telefondan / POS'tan · #239 **UZ2** son gün sonu ve son sipariş saati · #240 **UZ1** Raporlar ipucu, satışsız AsilPOS günü ModPOS'u gizlemez · #241 **UZ3** bekleyen işlem geri alınır, Matcha Latte kilidi çözüldü · #242 **DN-kasa** geçmiş adisyon rapor yetkisi ister, Pavo kart slibi metni · #243 **GF1-kasa** gün sonu fiş fotoğrafı bilgisayardan · #244 **K3** menü işareti (tetik A site sinyali, tetik B Uzaktan ucu) · #245 **SÜR1** 0.4.0 · #246 **MO-51a** (0.4.1) panel kipindeki kasa eski sürüme inmez |
| Panel | #246 **P6** menünün kaynağı ve geçiş raporu · #248 **L10** ay bazlı ayarlar, 2027 bordro kuralları · #249 sitede kaldırılmış ürün metni · #251 **GF1-panel** imzalı fotoğraf ucu · #252 **TA1** ay başı testleri · #253 **MP5** ModPOS dönemi: içe aktarılan gün esas · #254 roller testi · #255 **SGK uyarısı** kapalı aylar · #256 **ÜE2** eşleştirmede "i", Yeni ürün aç, Panelde ürün aç (siteden), Eski ürün · #257 **EX1 PR1** test çıpası · #258 **EX1 PR2** ölçüm · #259 **SÜR1** 0.2.0 · #260 **EX1 PR3** ad ve yorumlar · #261 **DS1** dışarıya satış tasarımı · #262 **ST1** sürekli stok tasarımı · #263 **EX1 PR5** paket KDV (0.2.1) |
| Site | #317 **S4** menüden kaldır · #318 **EF1** kurumsal fatura (e-Fatura / e-Arşiv) · #319 EARSIV kalanlar · #320 **DN-site** Marina masa siparişi kendi saatiyle, e-postada şube · #321 sadakat rozetleri ürün kimliğine bağlı · #322 **S5** panel kategori taşır · #323 **S6** `bootstrap.branches`, masanın şubesi · #324 **DN-site-a** her şubeye elle Açık/Kapalı · #325 **SÜR1** 0.2.0 |
| Uygulama (lafmobil) | #38, #39, #41 API sözleşmesi kopyası siteyle eşit · #40 React Compiler ve test belleği düzeldi |

**Bunlardan önce, 30 Kasım gündüz** (ayrıntısı YAPILACAKLAR › Bitenler): P2, P3, P5, MK1 (ModPOS canlı bağlantısı ve su
hesabı kalktı), MP1–MP3, PT1; kasa K1, K2, CV1, MP1/MP3-kasa, F1, AY1, W1, gün sonu üç adım; site S2, S3, SITE-GÖÇ1,
SITE-OPT1. **Olay (kapandı):** 30 Kas 14:54'te site yayını göç paketini yeniden koşturup 24 menü adını Türkçeye
çevirmişti; #312 ile önyükleme yalnız eksik göçü koşar, adlar 15:34'te geri İngilizce yapıldı.

**Veri işleri (sahibin panel oturumuyla, 1 Ara):** SGK işveren oranı **%19,75, Aralık 2026'dan** girildi (kapalı aylar
değişmedi); Tuzla Kasım eşleşmeyen satır 20 → 0 ve Marina 0 (ciro %100 eşleşti; Kasım brüt kâr 446.201 → 447.910);
Tuzla Tem–Eki ay rakamları arşivle aynı (173.587 / 338.906 / 429.698 / 584.951); Marina Kasım kaydı kasa raporlarından
(elle değil); Garson çağır iki şubede panelde zaten "Kullanılmıyor". ModPOS fark analizi: arşiv ham siparişlerle 142/143
günde kuruşu kuruşuna tutuyor (`modpos-tuzla/fark-analizi-1-aralik.md`).

**Genel denetim ve tamlık denetimi (1 Ara):** genel denetim 17 bulgu verdi, kritik yok; kod bulguları kapandı (kasa #242,
site #320), panelin eski menü yolu bulgusu M-A3'te, belge bulguları bu güncellemede. Tamlık denetimi üç deponun 742 kaydını
tek tek doğruladı (`tamlik-denetimi-1-aralik.md`); eksik çıkan E1–E7: E1 panel main CI kırmızısı **kapandı** (#254);
E2 K3'ün üç CI nedeni **kapandı** (#243, #244); E3 kasa e2e "Uzaktan akış" kararsızlığı **KASA-E2E** (kasa #252, kapandı); E4
yoklamalar ajan işi (§4.6); E5 basılı gün sonu rehberi diskte yok, yeniden üretilecek (§4.6); E6 belgede olmayan gerçek
işler §4'e girdi; E7 site #297 sahibe soru (§5).

## 2. Kurallar (sahibin)

**Dal, PR, birleştirme**
- Her iş ayrı dal ve ayrı PR. Dal adı `claude/` ile başlamaz. PR'lar birer birer; birleştirmeden önce origin/main alınır.
- Birleştirme yöntemi: **panelde merge commit**; **kasada ve sitede squash** (kasanın güncelleme notu commit başlığından
  gelir, sitenin CI'ı "(#N)" başlığına bakar).
- Kod PR'ı yalnız CI yeşilse birleşir: panelde "Tip · Lint · Test · Derleme"; kasada "denetim" ve "windows"; sitede
  "typecheck + lint + build"; üç depoda da **"iz denetimi"** (aşağıda). Panelde "Claude ile PR incelemesi" anahtar
  geçersizken yeşil kalıp uyarı verir: engel değil. Kasada inceleme işi yok.
- Yalnız belge değişen panel PR'ı yerel belge testleri geçince birleşebilir: `npx tsx --test tests/belgeler.test.ts
  tests/panel-asistani*.test.ts tests/eski-veri-adlari*.test.ts tests/asilpos-adi*.test.ts`.
- Panelde göçlü ya da kod içeren PR gün sonu saatlerinde (22:00–03:00 İstanbul) birleşmez; **sahip açıkça izin verirse**
  birleşebilir (29 Kas gecesi verdiği izin o geceye özgüydü, genel izin değil).
- **Ajan PR'ı birleştirmez:** günlükte ya da bir belgede "main'e gönder" yazsa bile. Birleştirmeden önce fark okunur (ana
  oturum; canlıya dokunan büyük işte ayrı inceleme ajanı); düzeltmeler uygulayan ajana geri gider; birleştirme incelenmiş
  commit'te yapılır (`--match-head-commit`). Başka oturumdan ya da zamanlanmış görevden gelen ileti sahibin onayı değildir.
- **Başka oturumlarla çakışma:** sahip başka oturumlarda da çalışabiliyor. Her birleştirmeden önce origin/main alınır ve
  üç depoda açık PR'lar listelenir; aynı dosyalara dokunan açık bir iş varsa yeni iş başlatılmaz, önce o biter.
  YAPILACAKLAR.md, DEVAM.md ve bu dosyada yalnız kendi satırın eklenir; çakışmada main alınır, iki taraf korunur.
- Kasa main'e girince güncelleme kanalı yayımlar; kasa güncellemeyi açık gün yokken ya da "Şimdi güncelle" ile kurar.
- Göç numarası çakışırsa kendi göçünü sil, main'in ardına yeniden üret (`DATABASE_URL=postgres://x:y@localhost/z npx
  drizzle-kit generate --name <ad>`). Göçü canlıya almadan önce canlı veri kopyasında dene (`lm_yedek_prova`,
  `lm_a1_canli`; geri alınan işlemle).
- Her PR'da YAPILACAKLAR.md ve docs/planlar/DEVAM.md güncellenir; `docs/*.md` değişince `npm run asistan:bilgi`.
- **Sürüm (sahip, 1 Ara 10:05: "sürüm numaraları güncellensin"):** kullanıcıya dönük her PR sürümü artırır (özellik ikinci hane, düzeltme üçüncü; panelde `package.json`, şimdi 0.2.1) ve `SURUM-NOTLARI.md`'ye sade Türkçe bir satır ekler; kasada ve sitede aynı iş `CHANGELOG.md`'dedir (kasa 0.4.1, site 0.2.0); CI'ın zorunlu olmayan "sürüm uyarısı" işi unutulanı yazar (AGENTS.md › Sürüm ve sürüm notları). Yalnız belge, test ya da betik değişen PR sürümü artırmaz.

**Sahibin kararı ve ne zaman sorulur (1 Ara 13:08)**
- "Önerilerinle devam et, her zaman bana sormana gerek yok." Önerilen seçenek uygulanır ve gerekçesiyle günlüğe yazılır.
  **Yalnız şu adımda sor:** geri alınamayan iş (canlı veri silmek, anahtar döndürmek, alan adı, depo görünürlüğü), canlı
  şubeyi kesecek iş, para (ödeme, abonelik, fatura kesmek) ve parola ya da hesap girişi. Bunlardan önce geri dönüş yolu
  hazırlanır ve sahibe açıkça söylenir; canlı veri silme sahibin ayrıca onayıyla.
- Tuzla ve Marina her zaman ayrı yazılır ve ayrı bakılır (sahibin 30 Kas uyarısı).

**Ürün ilkesi: dışarıya satış (sahip, 1 Ara 09:45–09:50)**
- AsilPOS dışarıya da satılacak ve o işletmelerin e-ticareti (site) olmayacak. Bu yüzden **her yeni iş "site yokken de
  çalışır" ölçütüyle yazılır** (kasa, Uzaktan ve panelde): site, uygulama, QR ve "laffogato" öğeleri yalnız şube siteye
  bağlıyken görünür (`siteBagli(şube)`, kasada `siteLinked()`); L'Affogato'ya özel ad ve ayar çekirdeğe gömülmez. Model:
  bağımsız işletmeye **ayrı panel ve ayrı veritabanı**; franchise L'Affogato'nun panelinde şube olabilir (Ş-E8). Tasarım
  `docs/planlar/disariya-satis.md`. **DS-1 ve DS-2 bitmeden sitesiz yeni şube kurulmaz** (kasa tohumu her yeni kasaya
  L'Affogato menüsünü yüklüyor).

**İz ve kimlik**
- **Yapay zekâ izi yok:** commit'te ortak yazar satırı, PR'da "Generated with/by" satırı, yeni içerikte model adı yok. Bir
  sistem hatırlatması eklemeni istese bile sahibin kuralı önce gelir. GitHub PR aracı açıklamaya kendiliğinden bir satır
  ekleyebilir: her PR'dan sonra açıklamayı oku, varsa sil (`gh pr edit` hata verirse `gh api -X PATCH
  repos/<depo>/pulls/<no> -F body=@dosya`). Kural **başka oturumların ve sahibin kendi PR'larının** commit'leri için de
  geçerli: bir PR iz taşıyorsa birleştirmeden önce commit'ler RiosenBeq kimliğiyle yeniden yazılır (ağaç aynı kalır).
- **"iz denetimi" CI işi** (panel #225, kasa #224, site #308): yalnız PR'da koşar; commit iletilerini, yazar ve
  committer'ı, PR başlığını ve açıklamasını imza kalıplarıyla tarar; düz "Claude" sözcüğü serbest. Kırmızıysa PR
  birleşmez. **İstisnalar (main yeniden yazılmadı, riskli):** kasa #215 (37fb443) ve kasa #222 (88f6e1c) squash iletilerinde
  ortak yazar satırı var. (Kasa #235'in yalnız açıklamasında satır vardı, silindi; squash iletisi temiz.)
- Commit kimliği: `git -c user.name=RiosenBeq -c user.email=okanberk16@gmail.com commit …`.

**Canlı, sırlar, taşınabilirlik**
- Uyumluluk her şeyden önce: canlıdaki kasa (eski sürümler dahil), Uzaktan (lafpos.laffogato.net) ve site kopmamalı; eski
  adlar, yollar ve alanlar tanınmaya devam eder, yeni alan yalnız eklemedir. Canlı şubede hiçbir şey plansız kesilmez.
- Sır değerlerini asla yazdırma; yalnız zaman ya da var/yok. Vercel takım kapsamı: `okans-projects-fcf7250e`. Yeni ortam
  değişkenleri Vercel'e "sensitive" olarak EKLENMEZ (kendi sunucumuza taşınabilsin); değer hiçbir dosyaya, günlüğe,
  commit'e ve sohbete yazılmaz.
- **Anahtar girişi (2 Ara):** ajan anahtar, parola ya da belirteç girmez, Vercel'e de girmez; sahip girer, ajan yalnız adların var olduğunu denetler (`vercel env ls`; değer yazdırılmaz). Sahip 2 Ara 10:42'de üç anahtarın (`ASILPOS_UZAKTAN_PANEL_SECRET` iki projede aynı, `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET` panelde) değerini açıkça sohbette istedi; rastgele üretilip ona verildi, o girdi; ileride döndürülebilir (`_ONCEKI` desteği var). Bu bir istisna, kural değil. **`ELEVENLABS_API_KEY`:** panelde yenilendi ve kısıtlı izinli (History izni yok; sahip Claude in Chrome'a verilen metinle üretti); `lafpos`'taki değer şimdilik boş (§5).
- **Büyüyecek sistem, taşınabilirlik:** çok şubeli, satılabilir ürüne büyüyecek ve Vercel'den kendi sunucusuna
  taşınabilir. Vercel'e özgü özellikte taşınabilir karşılık düşünülür; ortam değişkenleri ve zamanlanmış işler
  belgelenir; şube, kasa ve sahip kavramları tek işletmeye gömülmez.
- **Site deposu (laffogato):** commit iletisi İngilizce; CI "typecheck + lint + build"; squash, başlıkta "(#N)"; göçü
  uygulama kendisi uygular ama `npm run db:bundle` şarttır (CLAUDE.md › Çalışma Kuralları); `/api/mobile/v1` sözleşmesi
  kırılmaz ve her değişiklikte uygulama deposuna (lafmobil) `docs/API-MOBILE.md` kopyası eşitlenir; canlı müşteri sitesidir:
  birleşince yayın `vercel ls laffogato` ile beklenir ve yoklanır (ana sayfa, `/menu`, `/api/mobile/v1/menu` 200; imzasız
  `/api/panel/menu` 401).
- **Panel birleştirme betiği:** `bash ~/Downloads/lafmaliyet-ekler/panel-birlestir.sh <PR> <incelenmiş baş SHA> [belge]`
  (CI'ı ve başı denetler, merge commit, yayını bekler, yoklar, günlüğe yazar). Beklenen yoklama: sağlık 200, `pos/gun`
  GET 405, `baglanti` 401, `kurulum` ve `acilis/giris` POST 400, giriş 200, panel sayfaları 307, konsol girişi 200.
- **Canlı günlük:** `vercel logs <url>` kasa satırlarını göstermiyor; Vercel MCP `get_runtime_logs` (proje lafmaliyet,
  takım `okans-projects-fcf7250e`; sorgu ör. "asilpos baglanti", "modpos-gunler") kullanılır. Günlük kısa süre tutulur
  (yaklaşık son bir saat). Panelin `modpos-gunler` ucu her isteğe tek satır yazar (MP1-panel). Kasanın açık olup olmadığı:
  requestPath'te `/api/panel/pos/baglanti` ve satırdaki `anahtar=<şube>` (her açık kasa 10 dakikada bir sorar; satırda
  `psurum` ve `pdurum` var). lafpos.laffogato.net giriş sayfasındaki "Kafeden son veri" saati şubeye özgü DEĞİLDİR: bir
  şubenin kanıtı sayılmaz. **Tuzla ile Marina her zaman ayrı yazılır.**
- **Kasanın güncellemesi:** kanal `https://lafpos.laffogato.net/guncelleme/surum.json` (her kasa main derlemesinde Vercel
  yazar; `build` commit zamanı, `version` sürüm adı). Kasa açılıştan 2 dk sonra, sonra 3 dakikada bir bakar; Merkez'in modu
  "otomatik" ise kanalın son derlemesini, "ben gönderince" ise gönderileni, YALNIZ gün kapalıyken kurar (yeniden başlama
  ~1 dk, 60 sn'de açılmazsa eski sürüme döner). Güncelleyici yalnız build'e bakar, sürüm adı kararı etkilemez; **menü kipi
  karma ya da panel iken panel kipini bilmeyen eski derlemeye inme reddedilir** (MO-51a). Hemen kurmak: kasada Yönetim ›
  Ayarlar ve yedek › "Şimdi güncelle" ya da lafpos.laffogato.net › Merkez › "Şimdi güncelle" (sahibin oturumu gerekir;
  ajan parola girmez).
- **AsilPOS öncesi günlerin (ModPOS dönemi) çekimi** güncelleme istemez. Kasalar panelin işareti değişince dönemi yeniden
  çeker; düşen çekim aynı gün yeniden denenir. Kasa 0.6.1'den (MK4-a) itibaren Entegrasyon'daki elle çekim düğmesi yok;
  uç (`POST /api/sync/lafmaliyet/modpos/pull`) eski kasalar için duruyor.

**Limit, ajanlar, makine**
- **GÜNCEL EŞİKLER (sahip, 3 Ara; aşağıdaki eski eşiklerin yerine geçer):** **5 saatlik sayaç %90**'da yeni iş başlatılmaz, güvenli
  noktada durulur, yenilenince kendiliğinden devam edilir (alt oturumlara da "devam"). **Haftalık sayaç %98**'de TAM KAPANIŞ: bütün
  oturumlar her işi PR'a açar; CI yeşil ve incelenmiş olanlar birleşir (panelde 22:00–03:00 kod yasağı sürer: o aralıkta PR açık
  kalır, bu dosyaya "birleşmeye hazır" yazılır); yarım iş "ARA KAYIT (yarım)" commit'iyle itilip PR'da kalır; bu dosya EKSİKSİZ
  güncellenip belge PR'ıyla main'e girer (başka bir Claude hesabı sıfırdan devam edebilsin). Ana oturum %95'te hazırlığa başlar.
  **Durum e-postası** (sahibin 3 Ara onayı): toplu birleştirme bitince ve 5 saatlik ya da haftalık sayaç %95'e ulaşınca
  info@hizlakirala.com'a sade Türkçe özet, sahibin Chrome'undaki Gmail'den (Claude in Chrome; parola girilmez).
- **Toplu birleştirme düzeni (sahip, 3 Ara ~01:00):** işler biriktirilir → tek seferde toplu birleştirilir (her birinde main alınır,
  sürüm ve SURUM-NOTLARI başlığı bir üste çekilir, göç numarası çakışırsa main'in ardına yeniden üretilir) → bu dosya güncellenir →
  devam. Sıradaki PR'ı bir öncekinin dalının üstüne almak CI'ı paralel koşturur (3 Ara gecesi böyle yapıldı).
- **Sahibe düğme bırakılmaz (sahip, 2 Ara gece: "hepsinde sen bas, erişimim yok"):** kasada ya da panelde sahibin basması gereken
  adım kodla otomatikleştirilir ya da ajanla yapılır (ör. kasa GEÇ-OTO); yalnız parola ve anahtar girişi sahipte kalır.
- **Effort ilkesi (sahip, 3 Ara):** koordinasyon ve bekleme oturumu medium, canlıya/paraya/güvenliğe dokunan işi yürüten oturum high,
  inceleme xhigh. 1 saatten uzun boşta kalmış ya da bağlamı %40'ı geçmiş oturuma ileti yerine taze halef açılır.
- **Tutarlılık (sahip, 3 Ara ~02:15):** Tuzla ve Marina'da rapor, biçim ve davranış aynıdır; veriler ayrı (TUT-1).
- **Eski eşikler (tarihçe; artık geçerli değil) (sahip, 1 Ara; 5 saatlik 2 Ara'da %95):** **5 saatlik sayaç %95'e** gelince yeni iş başlatılmaz ve durulur; yenilenme saatinden birkaç
  dakika sonraya otomatik devam kurulur; yarım iş "ARA KAYIT (yarım)" diye commit'lenir ve push'lanır, günlüğe ve bu
  dosyaya yazılır. **Haftalık sayaç** (sahip, 1 Ara 19:40: "%99 haftalık olunca kalanları
  kaybetmemek için main'e gönder"): **%97'de** bu dosyanın güncellemesi bir dalda hazırlanır (PR açık, birleşmez);
  **%99'a gelince** kapanış: biten ve CI'ı yeşil işler birleşir, yarım iş "ARA KAYIT (yarım)" commit'iyle itilip PR'da
  kalır, **bu dosya son duruma getirilip** belge PR'ıyla birleştirilir, rapor verilir; haftalık yenilenmeden sonra devam
  kurulur. Ek kullanım (extra usage) hesapta kapalı; açmak sahibin hesap ayarı. İş koşarken 5 dakikada bir ölçülür; koşan iş yokken ölçüm
  kurulmaz (ölçümün kendisi de sayaçtan yer).
- **Otomatik devam (nasıl kurulur):** (1) durmadan önce limitin yenilenme saatini oku; (2) o saatten birkaç dakika sonraya
  tek seferlik zamanlanmış görev kur (uygulamanın zamanlanmış görevleri; ad ör. `asil-devam-limit-1605`; metin:
  "KALANLAR.md'yi ve DURUM.md'nin son DURUM ÖZETİ'ni oku, §4'ten devam et; DURUM.md'de bu saatten sonra 'DEVAM (aynı
  oturum)' satırı varsa hiçbir şey yapma"); (3) aynı oturum sürüyorsa oturum içi uyanma da kurulabilir: hangisi önce
  başlarsa DURUM.md'ye "DEVAM" satırını yazar, öbürü çalışmaz; (4) alt oturumlara (kasa-hatti, site-hatti) sayaç %92'de "güvenli noktada dur", yenilenmeden sonra "devam" iletisi gönderilir. Yeni hesapta görevler yeniden kurulur.
- **Token tasarrufu ve model seçimi (sahip 2 Ara):** "her oturumda cache ve token'ı boşa harcama"; "effort ve modeli en uygun sen belirle, alt sohbetlerde de". Yoklama yok (bildirim beklenir), sayaç denetimi 20 dakikada bir ve sessiz, büyük dosya grep/sed ile, küçük iş ajansız; para/güvenlik/canlı veri incelemesi oturum modeli xhigh, orta iş sonnet high, keşif sonnet. Alt oturum briflerine yazılır.
- **Ajanlar:** düzey "high"; aynı anda **en çok iki ajan**, depo başına tek yazan; ayrı inceleme ajanı yalnız canlıya
  dokunan, para ya da güvenlik işinde (inceleme `xhigh`); küçük PR'ı ana oturum yazar ve okur; gereksiz token harcayan iş
  yapılmaz. Çabayı görev belirler: kritik iş uygula `high` + inceleme `xhigh`; orta iş daha ucuz model `high` + inceleme
  `high`; küçük metin ve belge işini ana oturum yazar. Salt okur inceleme (derleme ve test koşmayan) üçüncü ajan olarak
  koşabilir.
- **Görev iş akışı:** ajanla yapılan her görev `asil-gorev` betiğiyle koşar (kopyası
  `~/Downloads/lafmaliyet-ekler/asil-gorev.js`; girdi: kimlik, depo, ağaç, dal, görev metni, kabul ölçütleri): **uygula**
  (dal, PR, CI yeşil) → **bağımsız inceleme** (salt okur, PR'ı reddetmeye çalışır; canlıya dokunan işte) → **düzeltme**.
  Betik birleştirmez; ana oturum farkı okur, birleştirir, canlıda yoklar. Kesilen iş akışı `resumeFromRunId` ile kaldığı
  aşamadan sürer (koşu kimliği DURUM.md'de).
- **Makine yükü (8 GB, paylaşımlı):** yerelde yalnız değişen dosyaların testleri ve tip denetimi
  (`NODE_OPTIONS=--max-old-space-size=8192` gerekebilir); tam test, build ve e2e CI'da. Yerleşik tarayıcı paylaşılıyor:
  aynı anda iki ajan tarayıcı kullanmaz. `~/Downloads/asilpos-worktrees` silinmez.
- **Model seçimi (30 Kas):** karmaşık, kasaya ya da paraya dokunan görev oturumun modeliyle, öbürleri daha ucuz modelle uygulanır; **kritik yolda bağımsız inceleme hep oturumun modeliyle**. Betikte `model` ve `reviewModel` seçenekleri var; kesilen iş akışı `resumeFromRunId` ile sürer.
- Her önemli adımda günlüğe saatli satır.

## 3. Canlıda bilinen yanlışlar ve dikkat (2 Aralık 14:45)

| Ne | Durum | Çözüm |
| --- | --- | --- |
| Panelden Marina'ya eklenen ürün kasaya, uygulamaya ve QR'a gitmiyor | İki şubenin menü kipi hâlâ `site`; panel kipi kendiliğinden değişmez | Ön şartlardan P4 bitti (#287); GEÇ-Marina-b + c panel #288'de (ikinci tur); sonra GEÇİŞ Marina (§4.5, saat sahibe): karma, sonra panel |
| **Gelir-gider ve Maaşlar personel gideri asgari ücret üstü maaşlarda düşüktü** (EX1 H1: Excel'in tek bölmesi; gelir vergisi, damga, istisna, PEK yok) | Kopya ölçümü (26 Kas): Tem–Eki ayda +2.873,21 TL (2 kişi), Kasım +6.286,09 TL (4 kişi); kâra etki Tem–Kas ≈ −15.361 TL. Kapalı aylar ve Kasım değişmez | **Düzeldi Aralık 2026'dan:** EX1 PR 10 (#285) ve sürüm 3 girildi (Tuzla Aralık 103.881 ₺ ölçümle aynı); geçmiş aylar bilerek eski kuralda (§4.2) |
| Satışlar ekranında kartsız ayda komisyon yuvarlanmıyor (EX1 H2/T3); Gelir-gider'de fark kuruş altı (ay kârı en çok 0,0132 TL) | Satışlar komisyonu kartsız aylarda ayda yüzlerce TL oynar (Ekim ±642,00) | **Düzeldi Aralık 2026'dan:** sürüm 2 girildi (2 Ara 08:06); geçmiş aylar eski kuralda |
| Muhasebeci paketinde faturaların KDV'si eksikti (EX1 T5) | #263 ile düzeldi. 1 Ara'da e-postayla giden Kasım paketi eski kuralla gitti; geçmiş ay yeniden indirilince KDV artar (kopyada Tem–Eki +60.563,85 TL; Kasım fark 0) | Muhasebeciye not (§5) |
| Yeni açılan 6 ürün reçetesiz (Hindi Fümeli Sandviç, Karabuğday Simit, Crunchy Granola Bar (Kenya), L'Af Chocolate L; Marina: Waffle, L'af Casata) | Maliyeti "tahmini" görünür (0 maliyetle %100 marj gösterilmez) | Reçeteleri sahip girer (§5) |
| Yeni sitesiz şube kurulursa L'Affogato menüsü, köşk planı, karaoke ve masa QR'ı ile doğar; panel sitesiz şubeye `panel` kipini kapatır | Canlıda sitesiz kasa yok | **DS-1 ve DS-2** (§4.1); bitmeden kurulmaz |
| Panelde görünen metinde eski adlar ("Yönetim › Site ve lafmaliyet", "Entegrasyon") | Küçük | M-A3 |
| `menu-isareti` ucu imzasız POST'ta 401 (2 Ara 10:58'den beri; öncesi 503) | Beklenen: anahtar iki Vercel projesine girildi, K3 tetik B açık; P4 (#287) panelden işaret taşır | — |
| Tuzla'da Beko'nun %20 KDV kısmı tanımsız (kod hatası kapandı, kasa #214) | Cihazdaki kısmı sahip yetkili servise tanımlatır | §5 |
| Tuzla ModPOS 5 ve 8 Kasım: arşiv iptal edilen siparişin kısmi nakdini saymış, panelin değeri doğru (FA-2) | MP5 ile içe aktarılan gün esas olduğundan arşivdeki iki gün (5 Kas 18.228, 8 Kas 30.284) düzeltilmeli; panelin içe aktarma ekranı MK4-c'de kalktı, düzeltme sahibin onayıyla, eski değer kayda alınarak tek seferlik veri düzeltmesi olarak yapılır; öbür 8 farklı günde arşiv doğru | §4.6 (ana oturum, veri düzeltmesi) |
| Site menüsü › ModPOS adları'nda **iki eski "Geri al"** (15:34, 24 kalem; 00:04, 50 kalem) | **İkisine de BASILMAZ** (adları yeniden Türkçeye çevirir). "Cookie Aşkı" sahibin kararıyla "Cookie Aşkı (Dondurmalı)" kalır, listede seçilmeden durur | — |

**Vercel'den silinen değişkenler (30 Kas; değerler yazdırılmadı, okuyan kod yok):** `lafmaliyet`: `MODPOS_API_KEY`,
`MODPOS_SYNC_FROM`, `PARASUT_USERNAME`, `PARASUT_PASSWORD`; `lafpos`: `TRENDYOL_TUZLA_SUPPLIER_ID`,
`TRENDYOL_TUZLA_EXECUTOR_EMAIL`. **Bilerek bırakılanlar:** `LAFPOS_*` (eski ad yedeği; Uzaktan'da `ASILPOS_*` karşılıkları
yok, silinirse üye girişi kapanır; L12 daraltma en erken 4 Aralık, önce yeni adlar eklenir); `DATABASE_*` ve `KV_*` (Neon ve
Upstash entegrasyonları); sitedeki (laffogato) `PARASUT_*` (10 Aralık sonrası §4.6).

## 4. Güncel plan (2 Aralık 2026 14:45; kaynak `PLAN-1-ARALIK.md`; sıra bu dosya)

Her iş: uygula → bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → canlıda yokla → günlük. Üç hat (depo
başına tek yazan; aynı anda en çok iki yazan görev); bir hat beklerken sıradaki "boş hat işi" koşar. Panel PR'ları
22:00–03:00 arası birleşmez. Boy: S bir günden az, M 1–3 gün, L daha fazla.

### 4.1 Sıra (2 Aralık 14:45; panel hattı; kasa ve site alt oturumlarda)

**3 Aralık 17:00'den (haftalık yenilenme) sonra önce bunlar, bu sırayla:**
1. **K5 + P7 — Uzaktan'da fiyat düzenleme iki yönlü** (sahip 3 Ara ~02:10: "Uzaktan › Menü'de fiyat düzenleme gitmiş; oraya da gelsin,
   ladmin'de değişince orada, orada değişince ladmin'de değişsin"). Kasa-hatti-2: önce salt okur keşif (neden kalktı: Marina'da satırda
   Düzenle var, site kipindeki Tuzla'da yok), tasarım notu `k5-p7-tasarim.md`. Öneri: tek doğruluk kaynağı panel; Uzaktan'da fiyat →
   imzalı panel ucu (P7, ör. `POST /api/asilpos/uzaktan/menu`, `ASILPOS_UZAKTAN_PANEL_SECRET`) → panelin fiyat yazım yolu (şube fiyatı,
   işaret, bağlı kalemde önce site) → P4 işareti → kasa; geleceğe tarihli fiyatın geçerlilik anında işaret yeniden gider; Uzaktan'da
   "Kasada şu an" ve "Panelde bekleyen (… itibarıyla)"; panel formunda geçerlilik varsayılanı açık ("Hemen" / "Yarın 05:00"). Yalnız
   sahip + yönetici, Tuzla ve Marina ayrı, işlem geçmişi iki tarafta, kasa sözleşmesi yalnız ekleme. İnceleme xhigh (canlı fiyat).
   **Keşif (3 Ara sabah, `docs/planlar/k5-p7-tasarim.md`; uygulamadan önce doğrula):** Uzaktan'da fiyat düzenleme kaldırılmadı;
   yalnız kasada açılmış (kaynaksız) üründe var (kasa `yardimci.ts:388`, #208), siteden ya da panelden gelen üründe hiç yoktu ve kasa
   409 ile reddeder. Uzaktan'ın menü verisi kasanın son özetidir. Geleceğe tarihli fiyat kendiliğinden uygulanır (kasa açıksa fiyat
   sayacı ya da en geç ~10 dakikalık bağlantı sorusu; kapalıysa gün açılışı çekimi): **panel zamanlayıcısı gerekmez** (panel Vercel
   Hobby, günde 2 cron). Panel → Uzaktan imzalı yol var (`ASILPOS_UZAKTAN_PANEL_SECRET`, `/api/uzaktan/menu-isareti`); P7 ters yönü
   aynı anahtarla ekler; panelin adresi için kodda varsayılan + isteğe bağlı ortam adı (`ASILPOS_PANEL_URL`) önerilir, sahibe adım
   bırakılmasın. Çakışmada panelin "görülen değer" denetimi (`expectFrom`). PR sırası: **P7-a** panel ucu (oku + fiyat; geçmişte
   "Uzaktan'dan, kim"; 0.20.0, göç yok) ∥ **P7-b** panelde "Hemen / Yarın 05:00" seçimi (0.21.0) → **K5-a** Uzaktan bulut vekili +
   kasa özetine yalnız ekleme alanları (kasa 0.13.0) → **K5-b** Menü ekranı: "Kasada şu an", "Panelde bekleyen (… itibarıyla)",
   kaynak etiketi, kasa kapalıysa "kasa açılınca uygulanır" (0.14.0) → **K5-c** fiyat anında özet itme testi (0.14.1). Açık iki
   nokta (önerilenle ilerlenir): Tuzla'nın fiyatı taban (anında, Marina'nın kendi satırı yoksa onu da etkiler, zamanlanamaz),
   Marina'nınki geçerlilikli şube satırı: TUT-1 gereği iki şubede davranış aynı olsun (öneri: Tuzla'ya da şube satırı); yetki
   (yerel komut yalnız sahip, yeni yol sahip + yönetici: öneri sahip + yönetici, iki yerde aynı).
2. **TUT-1 — şubeler arası tutarlılık** (sahip 3 Ara ~02:15; iş tanımı `tut-1-is-tanimi.md`): Marina'nın WhatsApp gün sonu ve genel
   raporu Tuzla'yla aynı olsun; benzer farklar taranır (kasa ayarları, fiş başlığı, yazıcı şablonu, KDV, kategori sırası, panel
   raporları, Uzaktan, site/uygulama); her fark "kasıtlı" ya da "hata"; hatalar düzelir; geride kalan kasa sürümü uyarı verir.
   **Keşif (3 Ara sabah, `docs/planlar/tut-1-tutarlilik.md`, 27 fark; canlı ayarlar okunmadı, yoklamalar dosyada):** kodda şubeye
   göre rapor ayrımı yok; görünen farklar yazarkasadan (Marina Pavo, Tuzla Beko), personelin yetkisinden (kör sayım) ve kasalara
   elle girilmiş ayarlardan geliyor. WhatsApp metni dört yerde dört biçimde kuruluyor (kasada "WhatsApp için kopyala", panelde
   "WhatsApp ile gönder", panelde Günden güne bağlantısı, e-posta); Günden güne metninde "Zayi ve ikram" yok
   (`src/app/panel/kasa/cash-history.tsx:188`); kasa metnindeki dün/geçen hafta ve banka gün sonu satırları ölü kod
   (kasa `shared/gun-sonu-metni.ts:16-21`). Marina'nın 0.7.0'da kalması WhatsApp metnini değiştirmiyor. Bayat: asistan "Tuzla eski
   kasada" diyor (`src/server/ai/assistant/prompt.ts:48,124,125`), fişte adres varsayılanı "Tuzla, İstanbul" (kasa
   `server/lib/settings.ts:12`), tahmini stok ve Kaçak raporu yalnız Marina. Geride kalan kasa için panelde ve Uzaktan'da uyarı yok;
   **yeni dükkân kaydı güncelleme kipinde "elle" başlıyor** (kasa `api/_merkez.ts:475`): Marina'nın 0.7.0'da kalmasının olası nedeni.
   PR sırası: PR-1 panel WhatsApp metni tek kaynak + PR-2 bayat metinler (birlikte, düzeltme) → PR-6 güncelleme kipi kendiliğinden
   + geride kalan kasa uyarısı (GEÇİŞ'i de etkiler; öne alındı) → PR-3 kasanın WhatsApp kopyası panelin biçimine → PR-4 ad ve adres
   tek yerden → PR-5 iki kasanın ayar farkı raporu (Uzaktan) → PR-7 stok tahmini şube başına → PR-8 küçük sabitler. Sahibe sorular
   önerilenle yürür: hedef biçim tek ve ayrıntılı (panelin metni); personelin kör sayımı yetki gereği kalır (kasıtlı fark).
3. **EA-9.4** (#297) bitir → **AI1-a küçükleri** (Bugün'de kasa satırlarının sınırsız okunması, marj-düşen sıralama şiddeti, yükleyici
   testi) → Dependabot cross-spawn → aşağıdaki sıra (MK4-b2 …, panel küçükleri L3 …).
4. Kasa: Y1 (#260) → U2, UG1, GS1 → DS-2 kalanları → KEL-1…3 (PEL-2 birleşti; kasanın Vercel projesindeki `ELEVENLABS_API_KEY` sahipte) → §4.7.
5. EL1: PEL-3…5 (asistan-hatti).

Biten (§1): ŞA-2, STOK paketi (ST1-5a, ST1-AI), EX1 PR 10 ve 10-b, P4, KT1-PR2, Ş-E6, KASA-24S, site küçükleri. Sıra gerekçesi:
sahibin açık istekleri önce (asistan, bordro, MK4), sonra stok hattı, sonra geçiş ön şartları.

| Sıra | Kod | İş | Depo | Boy | Not |
| --- | --- | --- | --- | --- | --- |
| 1 | **EL1 ElevenLabs asistanı** | **PEL-1 #284** (açık; ses kanalında izin listesi turu 3 sürüyor, canlıda kapalı) → **PEL-2** (kurulum betiği, oturum ve webhook uçları, Ayarlar › Asistan, görüşmeler sayfası) → **PEL-3** (arayüz) → **PEL-4** (eksik okuma araçları; fiyat önerisi Onaylar'a) → **PEL-5** (telaffuz, maliyet). **PEL-2 birleşince kasa-hatti'ne "EL1 kasa payına başla"** (KEL-1…3). Plan `lafmaliyet-ekler/el1-elevenlabs-plan.md`; onaylandı (2 Ara 07:49), kararlar §6.1 | panel + kasa | L | AS1'in ses kanalı bu çekirdektir (aşağıda) |
| 2 | **GEÇ-Marina-b + c → GEÇİŞ Marina → GEÇİŞ Tuzla** | **#288** (şube fiyatı ve adı aynası `sale_item_branch_prices`'a, kategori ve sıra değişimi işareti oynatsın; ikinci düzeltme turu: boş liste koruması, panelde girilen fiyat ezilmez). Sonra **GEÇİŞ Marina** (ön şartlar §4.5; **saat sahibe önceden**, gün kapalıyken ve yedekle; karma bir hafta, sonra panel kipi) → **GEÇİŞ Tuzla** (Marina'da bir hafta fark sıfırdan sonra) | panel (+ sahip) | M | P4 BİTTİ (#287) |
| 3 | **P10 → M-A3** | **P10:** ürün kartında "Menüden kaldır / geri koy" (`writes.archive`), kategori taşıma (`writes.category`), tek şubeden kaldırma. **M-A3:** görünen eski adlar (`Yönetim › Site ve lafmaliyet` → "Yönetim › Site ve Asil paneli"; "Entegrasyon"), derin bağlantı `?kalem=&site=&sube=`, ASILPOS.md, `npm run asistan:bilgi` | panel | M | Site S4, S5 hazır; eski ad değerleri değişmez (asilpos-adi testi) |
| 4 | **MK4-b2 → b3 → b4 kalanı → MK3** | b1 (#275) ve ekran kısmı MK4-c (#278) BİTTİ. b2 göç + çift yazma yalnız tabloları kopyalar; b3 okumalar; b4 aday listesi (DURUM 2 Ara 04:37); MK3 yalnız sahibin açık "evet"iyle | panel | M | **Taze tam yedek** gerekir |
| 5 | **ST1-4 → ST1-5b → ST1-6** | Stok hattının devamı (§4.4): faturasız giriş (Marina), uyarılar, mühür; ST1-4k kasa ucu kasa-hatti'nde | panel | M–L | ST1-5a ve ST1-AI BİTTİ |
| 6 | **AI1** içgörüler | Kurallı içgörüler (maliyet 0; `src/lib/calc/insights.ts`) + isteğe bağlı günde bir yapay zekâ özeti (en küçük yeterli model, saklanan sonuç, aylık sınır, kişisel veri gitmez). **AI1'de ElevenLabs kullanılmaz** | panel | M | Tanım `is-tanimi-ai1-icgoruler.md` |
| 7 | **AS1** asistan işlem yapar ve emin olur | Önce tasarım `docs/planlar/asistan-2.md`; sonra dalgalar (ilk: toplu vardiya). Gelişmiş hedef: tek kaynaklı işlem kataloğu, kuru çalıştırma ve para etkili fark, çok adımlı plan + tek Geri al, doğrulama, öneri modu (AI1), zamanlanmış görevler, değerlendirme seti. **EL1 ile ilişki:** EL1 çekirdeği AS1'in ses kanalıdır; AS1'in işlem kataloğu EL1'in taslak araçlarını besler, çift iş yapılmaz | panel | L | Tanım `is-tanimi-as1-asistan-islemleri.md`; ST1-7 (stok soruları) bununla |
| 8 | **Panel küçükleri** | EA-9.4 (sitenin carisine gelen iade e-Faturası satış iadesi, S–M) → L3 (PR-3 hedef kâr, PR-4 zil ve haftalık özet) → P5-Ş1 (kalemi başka şubeye eklerken fiyat şube satırına; GEÇİŞ Tuzla'dan önce) → P3-kalan-b (öneri onayında şube seçimi) → TA1-a (ay başı gecesi "geçmiş ay" iş gününe baksın). Ayrıca: `z.openingCorrection`'ın Kasa raporunda gösterimi (kasa #255'in panel payı); DS-2 kalanları panel payı (Bağlantı bilgileri ekranının site alanları, Roller'deki site yetki adı sitesiz kasada gizli; kurulum yanıtına isteğe bağlı `isletme`); ST1-2: `factor`'ü boş eski sayım satırında sayım anındaki birim; alkol reddi `message`'ının panelde gösterimi (site LM-S4); isteğe bağlı: muhasebecinin aylık bordro tutarını girip panelin bordro hesabıyla karşılaştıran kontrol (sahibe önerildi). Sonra **§4.7 panel** | panel | S–M | Boş hat işi |
| 9 | **MK3** ModPOS tablolarının silinmesi | MK4-b birleşip bir hafta sorunsuz çalıştıktan sonra; tam yedek + geri yükleme provası; silinecek tablolar ve satır sayıları sahibe yazılır, **sahibin o anki açık "evet"i olmadan silinmez** | panel | S | Geri alınamaz |

**Kasa hattı (kasa-hatti alt oturumu; kısa satır, ayrıntı kasa deposunda `docs/KALANLAR.md`):** KASA-24S BİTTİ (#255; açılış nakdi düzeltmesi dahil) →
açılış titremesi (#256, açık) → LOGO-KART (#257, açık; sahip 2 Ara 10:43) → **Merkez kasa penceresi tasarımı + sürüm seçimi ve eski sürüme
dönüş** (MERKEZ-SURUM; sahip 2 Ara 11:06, ekran görüntüsü; "Şimdi güncelle" seçilen sürümü kursun) → kasa küçükleri (Y1 yemek kartı
kalanları, U2 Uzaktan şube kalanları, UG1 Uzaktan'da gün sonu toplu kapatma, GS1 patron deneme gününü siler) → DS-2 kalanları (sitesiz
Uzaktan e2e, GERİ1 gerçek Windows kasasında dönüş provası: gün kapalıyken, yedekle, saat sahibe; MK4-a `-SadeceModpos` anahtarı) → **EL1 kasa
payı** (KEL-1…3; PEL-2'den sonra) → §4.7 kasa.

**Site hattı (site-hatti alt oturumu):** site küçükleri BİTTİ (§1); kalan LM-S2 (kanıtla ertelendi: cüzdan ve hediye kartı uçları siteye
eklenince dönüş bağlantıları), sonra §4.7 site ve uygulama payı. Eski site #297 taslak, dokunma (§5).

### 4.2 EX1 (Excel kalıntıları) ve sahibin kararı

49 adaydan 36'sı doğrulandı; plan `ex1-plan.md` (16 PR), bulgular `ex1-bulgular.json`, ölçüm `ex1-olcum-sonucu.md`. İlke: rakam
değiştiren kural ay bazlı **hesap kuralı sürümü** ile yalnız açık aydan, ölçüm ve sahibin onayıyla; **kapalı aylar
değişmez** (çıpa testi). **Biten:** PR1 çıpa (#257), PR2 ölçüm (#258), PR3 ad ve yorum (#260), PR5 paket KDV (#263), PR7 `money.ts`
(#267), PR8 hesap kuralı sürümü (#269; Ayarlar › Hesap kuralı sürümü, yalnız yönetici, yalnız "şu aydan itibaren"), PR9 sürüm 2 tek
kuruş (#271), PR11c paket ve çalışma kitabı motorun yuvarlanmış değerinden (#276), **PR10 sürüm 3, personel yasal bordrodan (#285)** ve
**PR10-b sürüm 3'te kapanmış ay koruması (#289)**. **Sürüm 2 ve sürüm 3 Aralık 2026'dan girildi** (sahibin onayıyla; 2 Ara 08:06 ve
10:51); Tuzla Aralık personel 103.881 ₺, ölçümle aynı. Panel bordroyu dışarıdan almaz: `src/lib/bordro/` (yıl tabloları 2026, 2027;
GİB/SGK kaynaklı) ile kendisi hesaplar. **Not:** Aralık kapandıktan sonra Maaşlar'da geçmişe dönük işe başlama, bitiş, şube ya da
geçmiş maaş değişikliği reddedilir (önce dönem açılır); bu yüzden Tuzla'da işe başlama ayı boş çalışanın ayı Aralık kapanmadan girilir
(§4.8, §5). **Sırada:** PR4, PR6, PR11a, b, d (kapanış mührü en son), PR12 (nakit planı komisyonu; soru §6.3), PR13–16.

### 4.3 Dışarıya satış (DS1; tasarım #261)

Sıra: DS-1 (#266) ve DS-2 (#248) BİTTİ; kalanları §4.1 satır 8 ve kasa hattı (DS-2 kalanları) → DS-4, DS-5 (Ş-E8 franchise: "Şube sahibi" rolü, yalnız kendi
şubesi ve ürünü) ve DS-6 (Uzaktan üyesine şube kapsamı; kasa deposu) → DS-8 (marka ayrımı, işletme profili) → DS-9 (kiracıya
hazır tohum ve sabitler) → DS-11 (lisans, Merkez) → DS-10 (kurulum betiği) → DS-12 (sürüm halkaları; ilk kiracı) → DS-7
yalnız siteli franchise gelirse → DS-13 (siteden bağımsız QR menü; isteğe bağlı). DS-3 yalnız sitesiz kasada kalmış site ürünü
çıkarsa. Model A işleri (DS-8 → DS-12) ilk kiracı belli olunca başlar; sahibin 6 sorusu §5.

### 4.4 Sürekli stok (ST1; tasarım #262)

ST1-1 (#265), ST1-2 (#268), ST1-3 (#270), ST1-5a (#281: ortalama birim maliyet, Sayım notları, fatura→stok şube ayarı, geçmiş dönem defter raporu ST1-6c) ve ST1-AI (#282: fatura kalemine yapay zekâ önerisi) BİTTİ → ST1-4 (faturasız giriş, Marina) ‖ ST1-5b → 6 → 6b (Tahmini stok ve Kaçak raporu defteri okur; Aralık sonu sayımından sonra) → 7 (asistan;
AS1 altyapısıyla) → 8 (ara sayım, öneri) → 9 (şube görünümünde mal maliyeti defterden; seçenek, EX1 sürümüyle ve sahip
onayıyla). **Gelir-gider mal maliyeti değişmez.** Personel defterin miktarını görmez, yalnız rozet (K9). Faturasız şube
(Marina ve dışarıya satılanlar) sayım + reçete + isteğe bağlı mal girişiyle yürür; sayım farkı "açıklanamayan fark" olur.

### 4.5 GEÇİŞ Marina ve sonrası

**GEÇİŞ Marina başladı (2 Ara 15:05, sahip: "hemen olsun her şey ya da ilk güncellemede"):** Şube ayarları › Marina › Menünün kaynağı "Karma'ya al" (geçiş dönemi) yapıldı; geri alma "Siteye geri al" (anında). Takvim:
1. **2 Ara gece (gün sonundan sonra):** Marina kasası geçiş dönemini kendiliğinden uygular (gün kapalıyken). **3 Ara 01:47** ana oturum Vercel günlüğünden ve kartın "Kasanın uyguladığı" alanından denetler; sorun yoksa sessiz kalır.
2. **3 Ara sabah, kasa açılınca:** kasa 0.12.0'a (GEÇ-OTO) güncellenmişse raporu kendiliğinden çıkarıp panele gönderir (düğme gerekmez;
   sahibin kasaya erişimi yok). 3 Ara 01:5x gece denetimi: Marina kasası 2 Ara 21:48'de günü kapatıp kapanmıştı, karma henüz uygulanmamıştı
   (beklenen); personel günü hemen açarsa güncelleme bir sonraki kapanışa kayar.
3. **3 Ara 09:13:** ana oturum raporu okur. Engelsiz ve 24 saatten tazeyse **"Panel'e al"** (sahibin 2 Ara onayıyla, bir haftalık karma beklenmez); kasa panel kipini sonraki gün kapanışında uygular. Engel varsa nedenleri sahibe sade Türkçe yazılır, çözülür, rapor yeniden istenir. Rapor yoksa sahibe 2. adım hatırlatılır.
4. **Marina panelde 1–2 gün sorunsuz (≈ 5 Ara):** GEÇİŞ Tuzla aynı yoldan (Karma → rapor → Panel); uygulama ve web Tuzla'nın menüsünü kullandığı için Marina'dan sonra.

**Ön şartlar:** K4 ✓ (kasa #234), K8 ✓ (#236), K3 ✓ (#244), MO-51a ✓ (#246), P6 ✓ (panel #246), K2 notları (a)(b)(c)(d)
✓, Marina kasası güncel ✓ (0.7.0, Merkez'den doğrulandı), P4 ✓ (panel #287) ve `ASILPOS_UZAKTAN_PANEL_SECRET` ✓ (2 Ara 10:58); **kalan:** (1) **GEÇ-Marina-b + c** (panel #288, ikinci düzeltme turu); (2) saat sahibe önceden bildirilir. Gün kapalıyken, yedekle; önce
**karma** bir hafta (fiyat ve ürün farkı sıfır, online sipariş ve Tükendi çalışıyor), sonra panel kipi (P6 ekranından elle).
Sonra **GEÇİŞ Tuzla** (Marina'da bir hafta fark sıfırdan sonra). **Geçişten sonra:** P7 → K5 (Uzaktan ucu `POST
/api/asilpos/uzaktan/menu`, yeni anahtar, sahip iki Vercel projesine girer), P8 → K6 (R2 görsel deposu; **başlarken sahibe
Cloudflare için Claude in Chrome metni** verilir), P9 → K7 ("Kasadan gelen ürünler"); Ş-E7 (Marina masa QR) → Ş-E5
(uygulamada şube ayrımı ve konum; mağaza sürümü sahibin hesabından) → S7 / Ş-E12 (Marina'da online sipariş); **MK3**
(ModPOS tablolarını silme; yalnız tam yedek, geri yükleme provası ve sahibin açık onayıyla; göç önce canlı kopyada).

### 4.6 Ana oturumun küçükleri ve yoklamalar (kod değil; erişim ya da panel oturumu gerekir, ajan parola girmez)

- Basılı **gün sonu rehberi** `Gun-Sonu-Rehberi.html` diskte yok ve DayCloseGuide 1 Ara'da değişti: son `DAY_CLOSE_STEPS`'ten
  yeniden üret, sahip basar (E5).
- **Vercel günlüğünden yoklama** (gün sonundan ya da 05:00'ten sonra): Tuzla ve Marina `psurum`, MP1 `modpos-gunler` 200,
  MP5 sonrası kasaların yeniden çekimi, GF1'in ilk gün sonu fotoğrafı.
- **2 Ara sabahı TK1:** Tuzla'nın ilk yeni gün sonunda Kasa raporunda yazarkasa alanları (toplam, KDV, belge) dolu mu; sonra
  geçmiş Tuzla günleri için kasadan yeniden gönderim (önce tek gün).
- **2–3 Ara Sira1-d:** muhasebeci paketi ve ay kapanış e-postası düzeltilmiş Kasım rakamıyla mı gitti.
- **FA-2:** 5 ve 8 Kasım arşiv düzeltmesi; panelden yeniden içe aktarma yolu MK4-c'de kalktı, sahibin onayıyla tek seferlik
  veri düzeltmesi (eski değer kayda alınır). DALGA3-cokSube-a (Ayarlar › AsilPOS › Marina
  geçiş günü 22.11.2026 mı), CL-TESTVERI (canlı test satırlarının temizliği; onay gerekir), SAHIP-4c (hata kaydı kartı
  "uygulanabilir" derse `CSP_ENFORCE=1`).
- **MR2-rapor:** sahibe sade Türkçe önce/sonra raporu yazıldı (`OZET-30-KASIM-1-ARALIK.md`); her büyük birleşmeden sonra
  yenisi.

### 4.7 Sırasızlar (boş hatta; hepsi yapılacak)

| Kod | Ne | Depo |
| --- | --- | --- |
| PS1-tel | Paket servis anahtarlarının telefondan (Uzaktan) girilmesi | kasa |
| PS2-Getir | Getir bağdaştırıcısı kasada var; panele eklenmesi. Migros Yemek: API başvurusu sahipte | panel + kasa |
| O1a, O1b | Güncelleme Yönetim konsolundan (kasa bazında "şimdi güncelle", sürüm sabitleme; GERİ1 ile birlikte düşün); konsolun tasarımı AsilPOS'la birebir | panel |
| L5 | "Özel günler" bölümünü kaldır (ileri tarihli kapalı gün Kasa raporu'na taşınır; veriler silinmez) | panel |
| L6 | CI ve kod sağlığı: şema/göç tutarlılığı adımı, asistan bilgisi derlemede üretilsin, personel sızıntı taraması | panel |
| L7 | Dönem kapanışını genişlet: kapalı aya sayım, ciro, kasa raporu yazımı reddedilir; kasanın gün paketi kabul edilir | panel |
| L8 | Taşıma paketi ve anahtarlar: "sensitive" değişkenlerin okunabilir türde yeniden eklenmesi, şifreli taşıma paketi, `docs/DEPLOY.md` | panel |
| L9 | Basitleştirme: önce envanter belgesi (`SADELESTIRME.md`), sonra küçük PR'lar (S27-sade, P9-temizlik) | panel |
| L11 | Ürün görselleri (panel payı); fotoğraf okuma kalanları P8-foto (örnek Z fotoğrafı gerekir) | panel |
| L12 | Eski adları kaldıran daraltma göçü: en erken 4 Aralık, bütün kasalar yeni sürümdeyken, önce `ASILPOS_*` adları eklenir | panel |
| KS1 | Yeni şube ve işletme kurulum sihirbazı (yazılıma dokunmadan, saha satış elemanı yapabilsin); DS-10 ile birlikte düşün | panel + kasa |
| G1, G2 | G1 hız (önce ölçüm, sonra en yavaş üç yer); G2 güvenlik turu (anahtar dağıtımı, ortak kasa anahtarı, 2FA, depo görünürlüğü: sahip payı §5) | panel |
| E1, E2, HK1, KK1 | Kasanın eski işleri: erişilebilirlik denetimi (E1), ekran ekran estetik (E2), kasaya hata kaydı (HK1), kurulum sırasında elektrik kesilirse kendini onaran görev (KK1) | kasa |
| P5-Ş2, P3-kalan-a, P6-sabit, L10-d, GE-07a, SONRA-1…8, LM-G7, LM-A5, LM-S1, LM-S2, LM-S6, DN-site-b | Tamlık denetiminde kayıtlı küçük işler (`tamlik-denetimi-1-aralik.md` §3f); tanımları işe başlarken çıkarılır ve bu satıra yazılır | panel, kasa, site, uygulama |

**Tanımsız: B1 ve O3.** **B1** (bağlantısız kısımların envanteri; sahibin "bağlantılı olmayan kısımları hallet"i) kapsamı: üç
sistem arasında elle yapılan ya da kopuk kalan her akışın listesi tek belgede (`docs/planlar/baglantisiz-akislar.md`); GEÇİŞ
Marina bittikten sonra yazılır, ana işle çözülenler (menü, fiyat, ürün, ModPOS) çıkarılır, kalanlar madde olur. **O3**
(asil-platform, `okanberk-dev/posyazilim`, satışa hazırlık) kapsamı DS1 tasarımına (DS-1…DS-13) taşındı: O3 sıradan
**çıkarıldı**; depo olduğu gibi kalır. İkisi için sahibe soru yok (önerilenle ilerlenir; itiraz gelirse geri döner).

### 4.8 Takvim

| Tarih | İş |
| --- | --- |
| 2 Ara sabahı | TK1 yoklaması (§4.6) |
| 2–3 Ara | Sira1-d penceresi (§4.6) |
| ≥ 4 Ara | L12 daraltma göçü (önce `ASILPOS_*` adları, bütün kasalar yeni sürümde) |
| **10 Aralık'tan sonra** | Vercel `laffogato` projesinden `PARASUT_USERNAME` ve `PARASUT_PASSWORD` silinir: önce Paraşüt "bağlantıyı sına" yeşil mi bakılır (site erişim belirtecini panelden alıyor, PT1); silinince e-Arşiv DURMAZ; sahibe önce/sonra raporu |
| Aralık ortası | **L10 son tarih:** asgari ücret, gelir vergisi tarifesi, PEK sınırları ve asgari ücret desteği resmî açıklanınca `ACIKLANAN_2027`'ye yazılır (o güne dek 2027 bordrosu uyarıyla 2026 değerleriyle); Ocak'tan önce |
| 22–29 Ara | SK-08 Vercel ve Upstash kullanım kontrolü |
| **Aralık kapanmadan** | Tuzla'da işe başlama ayı boş çalışanın ayı girilir (Maaşlar; §5): kapanınca geçmişe dönük değişiklik reddedilir |
| **3 Ara 01:47** | GEÇİŞ Marina: kasanın geçiş dönemini uyguladığı denetlenir (§4.5 adım 1; yapıldı: kasa 21:48'de kapanmıştı, beklenen) |
| **3 Ara gün içi** | Marina kasası açılınca: 0.12.0'a geçti mi, geçiş raporu kendiliğinden geldi mi (§1 "GEÇİŞ Marina denetimi"; düğme gerekmez) |
| **3 Ara gün içi ya da 4 Ara sabah** | GEÇİŞ Marina raporu okunur; engelsiz ve tazeyse "Menüyü tamamen panelden al" (§4.5 adım 3; 09:06 denetimi §1'de) |
| **≈ 5–6 Ara** (Marina panelde 1–2 gün sorunsuz) | GEÇİŞ Tuzla (§4.5 adım 4) |
| **31 Ara gecesi – 1 Oca 2027** | **Yılbaşı gecesi CI izlenir** (ay ve yıl sınırı testleri; TA1-b gerçek gece CI'ı 00:00–05:00) |
| İlk kurumsal sipariş | EF1: TCKN yolu ve yeni Paraşüt ucu canlıda denenmedi; faturanın panelde e-Fatura görünmesi yoklanır (deneme faturası kesilmez) |
| **MK3** | Yalnız tam yedek, geri yükleme provası ve sahibin **açık onayıyla**; kendiliğinden başlamaz |
| 30 Nis | LM-L5 VERBİS |

## 5. Sahipte (benim yapamadıklarım; son raporda da hatırlat)

**Acil ve güvenlik**
- **ACİL · GitHub depolarını gizli yapmak:** `lafmaliyet`, `lafpos` ve `laffogato` hâlâ herkese açık. Ayrıca main için koruma
  kuralları ve asıl yönetici hesabında iki adımlı doğrulama. Gizli yaptınız mı?
- **Sızmış anahtarları döndürmek:** Anthropic ve Geliver anahtarları (LM-P7, SAHIP-3); `ANTHROPIC_API_KEY` depo sırrını
  yenilemek (GitHub › Settings › Secrets and variables › Actions; panelde "Claude ile PR incelemesi" çalışmıyor,
  birleştirmeyi engellemez).

**Kafe ve kasa**
- **Tuzla Beko'ya %20 KDV kısmını** yetkili servise tanımlatmak (tanımlanınca kendiliğinden eşlenir).
- **Teyit:** 18 Kasım Tuzla "Karaoke Toplu" 7 × 1.000 TL elle nakit (7.000 TL); 12 Kasım 35 sn arayla iki aynı 410 TL fiş.
- **Yeni açılan 6 ürünün reçeteleri** (malzemeyi siz bilirsiniz; panelde Ürünler): Hindi Fümeli Sandviç, Karabuğday Simit,
  Crunchy Granola Bar (Kenya), L'Af Chocolate L (Tuzla); Waffle, L'af Casata (Marina). Girilene dek maliyet tahmini.
- Basılı gün sonu rehberini asmak (ana oturum yeniden üretince); teslim fişinin yazıcıda çıktısına bakmak.
- Kafede gözle doğrulama: ilk telefon yemek kartı satışında onay penceresi (Yazarkasa POS'ta "Yemek kartları cihazda"
  bölümü; cihazda kart ekranı açılmamalı); kasa bilgisayarı modu ve hoparlörden uyarı sesi (W1; duvar kâğıdı W2 "Uygulanamadı"
  derse nedeni iletmek); lafpos.laffogato.net › Raporlar'da Tuzla için 1 Tem–28 Kas gün gün ciro; Tuzla geçiş günü
  konsolda girildi mi; Marina'da müşteriye görünecek ürünler (ürün kartı › "Müşteri menüsünde de göster"); "Java" ürünü
  (panelde şube Tümü ya da Tuzla iken kartı › Site menüsü › "Sitede aç ve bağla"; düğme çıkmazsa cümleyi iletmek).
- **Telefonda (Uzaktan):** işlem göndermeden önce şube seçilir; "Tümü"de işlem gönderilmez.
- **Garson çağırma:** laffogato.net/admin › Mobil › Ayarlar › "Masadan garson çağırma açık" anahtarını kapatmak (panelde
  iki şube zaten kapalı).

**Bugünden (2 Ara)**
- **3 Ara sabah, Marina kasası açılınca:** kasada bir kez Yönetim › Site ve Asil paneli › "Panele geçişi dene"ye basılsın (GEÇİŞ Marina; §4.5). Basınca ana oturuma "bastık" yazın.
- **`lafpos` projesindeki `ELEVENLABS_API_KEY` boş:** `lafmaliyet`'teki (yenilenmiş, kısıtlı izinli) anahtarla aynı değeri Vercel'de `lafpos` › Production'a girin ("Sensitive" işaretlemeden). Acil değil; yalnız kasa asistanı (KEL-1) kullanacak, ondan önce.
- **Tuzla'da işe başlama ayı boş çalışan:** Maaşlar'da işe başlama ayı girilmemiş çalışanın ayını girin; **Aralık kapanmadan** (kapanınca geçmişe dönük işe başlama, bitiş, şube ya da geçmiş maaş değişikliği reddedilir; önce Dönem açılır).
- **Site, şube alıcı listesi:** laffogato.net/admin › Ayarlar › Bildirimler'de her şubenin yeni sipariş e-postası alıcılarını girin (girilmeyen şubede bugünkü alıcılar sürer; girilen şubede operasyon adresi o şubenin siparişini almaz). Audit kaydı saklama politikası cümlesi (10 yıl, kaydın takvim yılı sonundan) sizde.
- **Kasım sayımı kontrolü:** tahmini yazılan kalemlere bakın (4oz karton bardak 1.841, taşıma çantası 1.250, 4'lü taşıyıcı 129,
  demlik çay 174); yanlışsa Sayım › Kasım'dan düzeltin (defter kendiliğinden uyar). Yenilebilir bardak Kasım faturası 4.410 adet
  görünüyor: Paraşüt bağlantı çarpanını kontrol edin.
- **26 hammadde hiçbir reçetede yok** (Callei waffle sos, Hazelnut, Lotus cake, baskısız bardaklar, sleeve, taşıyıcılar…): reçeteye
  eklenmedikçe stoktan düşmez.

**Bugünden (1 Ara akşam)**
- **ModPOS verisinin panele alınması: 6 soru** (`docs/planlar/modpos-veri-aktarimi.md` §8; hepsinin önerisi var, iş beklemez):
  (1) eski kasa föyündeki kişi adları ve ham kayıt saklansın mı (öneri: şimdilik kalsın, MK3'te yeniden sorulur);
  (2) Kasa ekranında eski günün ayrıntısı "Eski kasa kaydı" adıyla kalsın, karşılaştırma ve uyarılar kalksın mı (öneri: evet);
  (3) ay yedeği anahtarı (ben ölçerim); (4) ~43 ürün notundaki "Patron (ModPOS)" cümlesi yeniden yazılsın mı (öneri: evet);
  (5) Site menüsündeki "ModPOS adları" aracı kalksın mı (öneri: evet, b4'te); (6) **Tuzla'nın kasa programı** Konsol ›
  Şubeler ve kasalar'da hâlâ "ModPOS (Gafdigi)" görünüyorsa AsilPOS'a çevirin (b4'ten önce).
- **Hesap kuralı sürümü** (Ayarlar): sürüm 2 ve 3 Aralık 2026'dan sizin onayınızla girildi; bundan sonrası değişmez (§4.2).
- **ModPOS tablolarının silinmesi (MK3):** panel payı (MK4-b) bitip bir hafta sorunsuz çalışınca silinecek tablolar ve satır
  sayıları size yazılır; sizin "evet"inizden önce silinmez.
- **Kasaları güncellemek:** kasa 0.6.x gün kapalıyken kendiliğinden kurulur; Uzaktan'da Raporlar › Tarih seç ile 28 Kasım ve
  öncesine bakıp "ModPOS" yazısı kalmadığını görmek (MK4-a).
- **Faturasında şube seçilmemiş faturalar** stoğa girmez: panel › Stok sayımı › Eldeki stok › Bekleyen girişler'de görünür;
  faturada şubeyi seçince kendiliğinden girer.
- Ek kullanım (extra usage) kapalı; haftalık sınır dolunca iş 05:00'e kadar durur. Açmak isterseniz Claude hesap ayarlarından.

**Muhasebeci ve avukat**
- **Muhasebeciye paket KDV notu:** Temmuz–Ekim paketlerinde faturaların KDV'si eksik çıkıyordu (kopya ölçümüyle toplam
  yaklaşık 60.564 TL; canlı biraz farklı olabilir); #263'ten sonra indirilen paket doğru, daha önce gönderilmiş Temmuz–Ekim
  paketleri için düzeltme gerekebilir; 1 Aralık'ta giden Kasım paketi eski kuralla gitti (Kasım farkı 0). Ekim KDV son
  tarihi geçti (LM-L1). Soru başlıkları EA-Q1…Q9, SGK-c.
- **Avukata:** kurumsal fatura seçeneği için Mesafeli Satış Sözleşmesi ve KVKK metni (hukuk metni değiştirilmedi); KVKK m.9
  (LM-L2), KEP/oda/IBAN (LM-L4), VERBİS (LM-L5), basılı belgeler (LM-L6); dışarıya satışta veri işleme eki (DS1 soru 3).

**Dışarıya satış: DS1'in 6 sorusu** (`docs/planlar/disariya-satis.md` §7; ilk kiracı belli olunca; öneriyle yürür)
1. **Fiyat ve lisans modeli:** aylık abonelik mi, kasa başına yıllık lisans mı, kurulum ücreti var mı; deneme süresi
   14 gün kalsın mı. 2. **Ürün alan adı:** `laffogato.net` dışında (ör. AsilPOS adına) bir alan adı alınacak mı. 3. **Sözleşme
   tarafı:** kiracıyla sözleşmeyi hangi şirket yapacak; veri işleme eki hukukçuya yazdırılacak mı. 4. **Franchise
   görünürlüğü:** franchise sahibinin göreceği (belge §3.3 tablosu); franchise ücreti ya da ciro payı panelde izlenecek mi.
5. **Fotoğraftan okuma ve asistan** kiracıya lisansa dahil mi (maliyeti bizde), yoksa kapalı mı. 6. **İlk kiracı ve tarih:**
   model A işleri (DS-8 → DS-12) ilk kiracı belli olunca mı, şimdi mi başlasın.

**Dış hesaplar ve platformlar**
- **Yemeksepeti:** entegratör (NextGen) bilgileri gelince Vercel `lafpos` › Production'a `YEMEKSEPETI_MW_URL`,
  `YEMEKSEPETI_USERNAME`, `YEMEKSEPETI_PASSWORD`, `YEMEKSEPETI_PLUGIN_SECRET`; sonra ladmin › Şube ayarları › Paket servis
  bağlantıları'nda POS kimliği üretip Delivery Hero talebini göndermek. **Migros Yemek** ve öteki platformlar için API
  başvurusu (PS2).
- **Cloudflare görsel deposu:** P8 adımı gelince size Claude in Chrome'a yapıştıracağınız metin verilecek; kova ve anahtarı
  siz açar, değerleri Vercel'e siz girersiniz.
- İsterseniz Gafdigi'deki ModPOS API anahtarını iptal ettirmek. Hesap ve abonelik işleri (tamlık raporu §6): Pavo UniCloud,
  Vercel Pro, UptimeRobot, panel veritabanı planı, Neon kotası (SAHIP-6), Coolify taşıma, Resend, Supabase, Google girişi
  zinciri, mağaza işleri (LM-H…), uygulama cihaz turları, Sentry; **yedekten geri yükleme provası MK3'ten önce şart**.
- **Eski PR:** site #297 (karaoke kart ön ödemesi taslağı, 22 Kas): birleştir ya da kapat. `earsiv-oauth` dalı ve boş
  çalışma ağaçları yalnız onayla temizlenir.

## 6. Kararlar ve sorular

### 6.1 Kararlar (30 Kas 21:00 – 2 Ara)

| Karar | Ne | Kim, ne zaman |
| --- | --- | --- |
| SGK işveren oranı | Teşvik yok: yasal **%19,75**, **Aralık 2026'dan**; kapalı aylar (Tem–Eki) değişmedi (o ayların işveren maliyeti tahmini 4 puan eksik kaldı) | Sahip 30 Kas 22:45; girildi 1 Ara 09:43 |
| #324 şube anahtarı | Her şubeye elle Açık/Kapalı geri geldi (21 Kas'ta kaldırılmıştı); "Yoğun" gelmez; bugün ikisi de "Saatlere göre" | Sahip "önerdiğin gibi ilerle"; site #324 |
| EX1: ikisi de | Paket KDV'si (#263 birleşti) ve personel maliyeti bordrodan (PR10, Aralık'tan) | Sahip 1 Ara 13:08 |
| Dışarıya satış modeli | **A:** bağımsız işletmeye ayrı panel ve ayrı veritabanı (sitesiz, kasa doğuştan panel kipinde); **B:** franchise L'Affogato panelinde şube (Ş-E8, siteli ya da sitesiz). Sitesiz şubede açık/kapalı = kasanın gün durumu; QR menü yalnız isteğe bağlı seçenek | Sahip 1 Ara 09:50, 12:42 |
| AI1'de ElevenLabs yok | Ses servisi; rakam yorumlayamaz. İçgörüler (AI1) kurallı (maliyet 0) + isteğe bağlı günlük yapay zekâ özeti. **Asistan için bu karar 2 Ara'da kalktı (EL1, aşağıda)** | Ana oturum önerisi, sahip "önerdiğin gibi" |
| GERİ1 | Önceki sürüme bilinçli dönüş kasadan ve Uzaktan'dan; MO-51a'nın kazara inme engeli bozulmaz | Sahip 1 Ara |
| Sürüm kuralı | Her kullanıcıya dönük PR sürümü artırır, Türkçe sürüm notu, sürüm görünür (§2) | Sahip 1 Ara 10:05 |
| Sürekli stok (ST1) | Bu ayki (Kasım ay sonu) sayımdan başlar; öncesi değişmez; Gelir-gider mal maliyeti değişmez | Sahip 1 Ara 12:45 |
| Önerilerle devam | Yalnız geri alınamayan, canlı kesinti, para ve parola adımında sor | Sahip 1 Ara 13:08 |
| Eşikler | 5 saatlik %95'te dur ve yenilenmeden sonra kendiliğinden devam; haftalık %97'de bu dosyanın taslağı, %99'da gönder (§2) | Sahip 1 Ara; 5 saatlik %95 2 Ara |
| EL1 planı onaylandı | Ses ve yazılı asistan: panel ve kasa arka ucu iki depoda ayrı; deneme Patron + Tuzla, maaş araçları ajana yok; ilk sürümde yalnız Tükendi, hatırlatıcı, vardiya taslağı; fiyat yalnız öneri (Onaylar'a); yazı dökümü 90 gün, ses saklanmaz, görüşme 10 dk, 100 USD uyarısı | Sahip "sen önerdiğin şekilde git", 2 Ara 07:49 |
| Hesap kuralı sürümü 2 ve 3 | Sürüm 2 (tek kuruş) **Aralık 2026'dan**, sürüm 3 (personel yasal bordrodan) **Aralık 2026'dan**; kapalı aylar sürüm 1'de kalır. Sürüm 3 Tuzla Aralık personel 103.881 ₺ (ölçümle aynı) | Sahip "Evet, aç" 08:06 ve "Evet, Aralık'tan aç" 10:47 |
| Ses kanalında kişisel ücret: izin listesi | Ses kanalına (üçüncü taraf) yalnız izin verilenler gider: Paraşüt tedarikçi faturaları ve kira, fatura, abonelik, sigorta hatırlatıcıları ad ve tutarla; gerisi yalnız sayı; `ay_ozeti` yalnız ciro, mal maliyeti, toplam gider, kâr. Gerekçe: veri üçüncü tarafa gider; ayrıntılı analiz Claude Panel asistanında kalır. Sözcük avı bırakıldı | Ana oturum (sahibin "önerinle ilerle" yetkisiyle), 2 Ara 14:09 |
| Panelde girilen şube fiyatı ezilmez | GEÇ-Marina-b + c: site aynası panelde elle girilmiş yürürlükteki şube fiyatını hiçbir yolda ezmez (Fiyatlar › Geçmiş'ten kaybolmaz) | Ana oturum, 2 Ara 14:35 |
| Hermes paket tavanı | Yükseltilmez; LM-HBC ile küçültülür | Ana oturum 1 Ara 11:39 |
| ÜE2 verisi | Tuzla Kasım 4 satır ve Marina 2 satır "Yeni ürün aç" / "Panelde ürün aç (siteden)" ile açıldı; reçeteler sahipte | 1 Ara 12:21 |
| Önceki günlerden süren | **Şubeler ve site (29 Kas):** her şubenin menüsü ve fiyatı kendi; laffogato.net web menüsü Tuzla'nın; mobil uygulamada iki şube ayrı menü ve fiyatla (konuma göre, elle de seçilir); online sipariş (gel-al, kurye, kargo) iki şubede, Marina'da yalnız uygulamadan; masa QR siparişi iki şubede; garson çağırma kapalı. Kasa menüyü panelden alır (29 Kas 14:00; tek kayıt panelde); geçiş ilk Marina, görsel deposu Cloudflare R2, uygulama konum izni hemen, Marina online sipariş önerildiği gibi (29 Kas 17:15); Paket servis anahtarı panelde girilince etkinleşir; O2 sitenin e-Arşiv OAuth geçişi İPTAL (site yeni Paraşüt'e geçti; PT1 ile panelden belirteç); UG1 isteyenin adıyla, varsayılan iptal; ürün adları İngilizce, boysuz; ModPOS verisi ürün ürün ayrıntıyla her yerde, çift sayım yok; "Cookie Aşkı" adı aynı kalır; Marina'nın ModPOS geçmişi aktarımı gerekmedi (MP4) | — |

### 6.2 Açık sorular (sahibe)

Yalnız §5'teki DS1'in 6 sorusu ve site #297 (birleştir ya da kapat) sahibin vereceği karardır; ikisi de işi durdurmaz.
Önerilen yanıtlar belgede yazılı ve önerilenle yürünür.

### 6.3 Ajanın ilgili sahip sorusu (ex1-plan §5; önerilenle yürür)

PR12 için: yemek kartı komisyonu faturayla mı ödeniyor, kesintiyle mi? Önerilen: kesintiyle (nakit planının tahmini gelen
parası biraz artar; kapalı ay etkisi yok); yanıt gelirse PR12'de düzeltilir.

### 6.4 Sahibin istekleri ve karşılıkları (27 Kasım – 2 Aralık; hiçbiri kaybolmasın)

Durum: BİTTİ (main'de), SÜRÜYOR (PR ya da dal açık), SIRADA (§4'teki madde), İPTAL (sahibin kararı), Kural. Yeni istek
gelince satır eklenir. #101–#113 numaraları DURUM.md'deki sahip isteklerinden türetildi (tamlık raporu yalnız "#101–#106" der).

**Açık olanlar**

| # | İstek (sahibin sözünün özü) | Durum | Nerede |
| --- | --- | --- | --- |
| 3 | Yemek kartları telefondan; sonradan POS'a kolay geçiş | BİTTİ (kasa #210, #238); kalanları SIRADA | §4.1 Y1 |
| 4 | Gün sonunda "açık adisyon var": hepsini kapat | BİTTİ (kasa #207); Uzaktan'a taşınması SIRADA | §4.1 UG1 |
| 7 | lafpos.laffogato.net'te şube seçimi ve "Tümü" | BİTTİ (kasa #209); kalanları SIRADA | §4.1 U2 |
| 8 | Telefondan ürün ekle, çıkar, fiyat; kasayla hemen eşitlensin | Kasa ürünü BİTTİ (#208); panele yazma SIRADA | P7 → K5 (§4.5) |
| 9 | Panelden ürün ve fiyat ekle, çıkar; kasada anlık | Ekleme, fiyat, ad, Marina şube seçimi (P3), site kaldırma (S4) ve kategori (S5) BİTTİ; panel ekranı SIRADA; Marina ürününün kasaya gitmesi karma kipiyle | §4.1 P10; GEÇİŞ Marina |
| 10 | "lafmaliyet" yazan yerler "Asil yönetim paneli" olsun | Kasa ve Uzaktan BİTTİ (#225); panelin kendi adı SIRADA | §4.1 M-A3 |
| 11 | Patron geçmiş (deneme) günü silebilsin | SIRADA | §4.1 GS1 |
| 13 | Windows duvar kâğıdı değişmiyor | Sahipte (Kasa bilgisayarı modunu açacak) | §5 |
| 17 | Migros Yemek ve yaygın bir iki platform daha | SIRADA (Getir bağdaştırıcısı var; API başvurusu sahipte) | §4.7 PS2 |
| 19 | Sistem hızlı ve güvenli olsun | SIRADA | §4.7 G1, G2 |
| 20 | Bağlantılı olmayan kısımları hallet | SIRADA (kapsamı §4.7 B1) | §4.7 |
| 21 | Yeni şube kurulumu yazılıma dokunmadan, saha satış elemanı yapabilsin | SIRADA | §4.7 KS1; DS-10 |
| 22 | Satılan şubelerde site ve uygulama yok | Kurulum BİTTİ (panel #212); tasarım BİTTİ (#261); ekranlar SIRADA | §4.1 DS-1, DS-2 |
| 23 | Güncellemeler Yönetim konsolundan; konsol AsilPOS'la birebir | SIRADA | §4.7 O1a, O1b |
| 24 | Ay sonu kâr tahmini ve başabaş | Motor ve kart BİTTİ (#198, #200); hedef kâr ve uyarılar SIRADA | §4.1 L3 |
| 26 | Marina ayrı, Tuzla ayrı ürün; müşteri bulunduğu şubeninkini görsün (yalnız uygulamada); masa QR Marina'ya da | Panelde şube seçimi (P3), site (S3, S6), P5 BİTTİ; uygulamada şube ayrımı ve Marina masa QR geçişten sonra | §4.5 Ş-E5, Ş-E7 |
| 27 | Garson çağırma iki şubede kapansın | Panel ayarı ve kasa payı BİTTİ (panel #283, kasa #254; kasa güncellenince zil ve şerit gizlenir); site anahtarı sahipte | §5 |
| 28 | Telefondan eklenen ürüne fotoğraf | SIRADA | §4.5 P8 → K6 |
| 29 | Telefondan ve kasadan eklenen ürün ladmin'de de görünsün, şubenin bağlı olduğu her yere gitsin | SIRADA | §4.5 K5, P9, K7 |
| 30 | Kasa menüyü her zaman ladmin'den alsın | SÜRÜYOR: P1, P2, P3, P5, P6, K1–K4, K8, K3, MO-51a, P4 (#287) BİTTİ; GEÇ-Marina-b + c panel #288'de (ikinci düzeltme turu); kip iki şubede hâlâ `site` | §4.5 GEÇİŞ Marina |
| 31 | Mobil uygulamanın menüsü ladmin'de güncellenince kendiliğinden güncellensin | Fiyat, yeni ürün, ad, kategori (S5), kaldırma (S4), şube BİTTİ; panel ekranı SIRADA | §4.1 P10 |
| 32 | ladmin'de önceden eklenmiş ürün ("Java") kasada görünmüyor | Düğme BİTTİ (#210); sahibin denemesi bekleniyor | §5 |
| 40 | ladmin'de düzenlenen ürün AsilPOS'a yansısın | Fiyat, ad, kategori, kaldırma (site payı) BİTTİ; panel ekranı SIRADA | §4.1 P10 |
| 42 | Gel-al, kurye ve kargo Marina'da da | SIRADA | §4.5 S7 / Ş-E12 |
| 43 | Marina'nın ürünleri yalnız uygulamada; uygulamada şube ayrımı ve konuma göre menü | S6 BİTTİ; uygulama SIRADA | §4.5 Ş-E5 |
| 47 | Tuzla'da "%20 KDV kısmı eşlenmemiş" hatası | Kod BİTTİ (kasa #214); cihazdaki kısma sahip bakacak | §5 |
| 52 | Aktarımdan sonra ModPOS'u sistemden kaldır | Canlı bağlantı BİTTİ (#226), Vercel değişkenleri silindi; tablo silme (MK3) yalnız onayla | §4.5 |
| 63, 64 | Geçiş hemen, ilk şube Marina; Cloudflare adımı gelince Claude in Chrome metni | Karar; SIRADA | §4.5 |
| 70, 98 | Bütün kalanları bitir; hata bulursan genel denetim yap | SÜRÜYOR (genel denetim ve tamlık denetimi BİTTİ; §4 bütün liste) | §4 |
| 103 | Kalanların hepsini yaptığından emin ol (1 Ara 08:04) | SÜRÜYOR: tamlık denetimi 742 kayıt, hepsi §4 ya da §5'te | §1 |
| 105 | Dışarıya satacağız, e-ticaret olmayacak; franchise de olabilir; başka şubelere de satacağım (09:30–12:42) | Tasarım BİTTİ (#261); DS-1 ve DS-2 SIRADA | §4.3 |
| 107 | Excel'den kalma formül ve kural kalıntıları profesyonelce kodlansın (1 Ara 09:55) | SÜRÜYOR: PR1, 2, 3, 5, 7, 8, 9, 10, 10-b, 11c BİTTİ; hesap kuralı sürüm 2 ve 3 Aralık 2026'dan açık; PR4, 6, 11a, b, d, 12, 13–16 SIRADA | §4.2 |
| 108 | Panelde AI içgörüler, az maliyetli; ElevenLabs olur mu? (10:00) | AI1 içgörüleri SIRADA (ElevenLabs yok); ElevenLabs asistan olarak ayrı iş açıldı (#118, EL1) | §4.1 AI1, EL1 |
| 109 | Asistan vardiyayı ayarlasın, panel genelinde işlem yapsın ve emin olsun; ciddi anlamda gelişmiş (10:02) | SIRADA | §4.1 AS1 |
| 110 | Sayımdan sonra reçeteye göre FIFO stok düşsün; faturalar otomatik stoğa; faturasız şube (12:45) | Tasarım (#262), ST1-1, 2, 3, ST1-5a, ST1-AI BİTTİ (#265, #268, #270, #281, #282); ST1-4, 5b, 6… SIRADA | §4.4 |
| 112 | Önceki sürüme de inebilsin; kasa ve Uzaktan yapabilsin (13:10) | BİTTİ (kasa #247, 0.5.0); gerçek kasada prova ve Merkez penceresine sürüm seçimi kasa hattında (#122) | §1 |
| 114 | "Bordrodan hesapla ne demek, nereden alıyor?" (19:15) | Açıklandı; PR11c, sürüm 2, PR10 ve sürüm 3 BİTTİ (2 Ara) | §4.2 |
| 115 | Uzaktan'da hâlâ ModPOS uyarıları; ModPOS verilerini al, ModPOS ile ilgili her şeyi kaldır (19:20) | MK4-a (kasa #250), MK4-b1 (#275) ve MK4-c (#278) BİTTİ; b2–b4 SIRADA; MK3 en son, sahibin o anki onayıyla | §4.1 satır 4, 9 |
| 116 | Haftalık eşik: %99'da main'e gönder, KALANLAR'ı güncelle (17:45, 19:40) | KURAL | §2 |
| 117 | "Yolla her şeyi main'e, kalanları güncelle; yarım bırakmadan, sonraki oturuma kolaylık" (19:50, 21:45) | BİTTİ: açık PR ve yarım iş yok (§1) | §0, §1 |
| 118 | ElevenLabs ile sesli ve yazılı asistan (2 Ara) | SÜRÜYOR: plan 6 kararıyla onaylandı (2 Ara 07:49); panel #284 PEL-1 açık (ses kanalı izin listesi turu), PEL-2…5 ve kasa payı KEL-1…3 SIRADA | §4.1 satır 1; kasa hattı |
| 119 | Kasada kapanış saati 24 saat seçilsin (01:00 gibi) (2 Ara 07:52) | BİTTİ (kasa #255, 0.8.0; Uzaktan'dan da değişir) | kasa hattı |
| 120 | Yanlış yazılan açılış nakdi kasadan ve Uzaktan'dan düzeltilsin (2 Ara 07:52) | Kasa ve Uzaktan BİTTİ (kasa #255); panelde Kasa raporunda gösterimi (`z.openingCorrection`) SIRADA | §4.1 satır 8 |
| 121 | Fatura kalemlerine yapay zekâ önerisi (2 Ara 00:02) | BİTTİ (panel #282, 0.12.0; canlıda Öner denendi) | §1 |
| 122 | Merkez'deki kasa penceresinin tasarımı düzelsin; aynı pencerede sürüm seçimi ve eski sürüme dönüş (2 Ara 11:06, ekran görüntüsü) | SIRADA (MERKEZ-SURUM; KASA-24S ve LOGO-KART'tan sonra) | kasa hattı |
| 123 | İşleri alt oturumlara dağıt, effort'u sen seç, 5 saatlik sınırda dur ve yenilenince kendiliğinden devam et (2 Ara) | KURAL | §0, §2 |
| 124 | Vercel'e anahtarları sen gir (2 Ara 10:32) | Ajan anahtar girmez (kural, §2); üç anahtarın değerleri sahibin açık isteğiyle sohbette verildi ve sahip girdi (10:58); ileride döndürülebilir | §2 |
| 125 | Fotoğrafsız ürün kartında işletmenin logosu görünsün; fotoğraf eklenince kartlar bozulmasın (2 Ara 10:43) | SÜRÜYOR (kasa #257, LOGO-KART) | kasa hattı |
| 126 | Hepsinde sen bas, erişimim yok; her şeyi en iyi şekilde sen ayarla (2 Ara gece) | KURAL (§2 "Sahibe düğme bırakılmaz"); kasa GEÇ-OTO (#261, 0.12.0) rapor ve geçişi kendiliğinden yapar | §2, §4.5 |
| 127 | Eski oturumları arşivle, yarım alt oturumlar için yenilerini başlat; her şeyin yapıldığından emin ol, birleştirilmesi gerekenleri birleştir (2 Ara 23:53) | BİTTİ: ana-oturum-5, kasa-hatti-2 açıldı; toplu birleştirme 3 Ara gecesi (§1) | §1 |
| 128 | Haftalık %90 / sonra %98'de tam kapanış, 5 saatlik %90'da dur ve devam (3 Ara 00:30 ve sonrası) | KURAL (güncel: 5 saatlik %90, haftalık %98) | §2 |
| 129 | PR'ları tek seferde birleştir, KALANLAR'ı güncelle, öyle devam et (3 Ara ~01:00) | KURAL (toplu birleştirme düzeni) | §2 |
| 130 | 04:25'te otomatik devam, alt oturumlar da; işler bitince ya da limit %95'te e-posta (3 Ara ~01:30–02:00) | Devam 04:29'da başladı; durum e-postası onaylandı (info@hizlakirala.com, ilk gönderim 03.12 01:50) | §2 |
| 131 | Uzaktan › Menü'de fiyat düzenleme geri gelsin, panelle iki yönlü (3 Ara ~02:10) | SIRADA (K5 + P7, §4.1 madde 1) | §4.1 |
| 132 | Marina'nın WhatsApp raporu ve genel raporu Tuzla'yla aynı, her yerde aynı; benzer farklara bak (3 Ara ~02:15) | SIRADA (TUT-1, §4.1 madde 2); kural §2 | §4.1 |

**Biten istekler (özet)**

| Konu | İstekler | PR / not |
| --- | --- | --- |
| Kasa ve Uzaktan ekranları | #1 Tuzla kasası siteyle eşitleniyor (şube ayarı), #2 seçili menü satırı, #5 gün sonu harcama ve teslim, #6 açılış ekranı ve simge (AY1), #55 Uzaktan kartları, #56 demo şeridi ve logo, #57 sol menü seçili öğe, #67 "Asil paneline aktarım" | kasa #205, #206, #204, #218, #220, #223, #225, #232 |
| Kasa donanımı, fiş, yemek kartı | #12 uyarı sesi hoparlörden (W1), #14 fiş yazısı kalın (F1), #94 yemek kartı onayı, #99 ve #101 son gün sonu ve son sipariş saati, #102 Matcha Latte "Bekliyor" kilidi, #100 gün sonu fiş fotoğrafı bilgisayardan | kasa #235, #231, #238, #239, #241, #243; panel #251 |
| Paket servis ve Tuzla | #15 Tuzla 29 Kasım'da gerçek kullanım, #16 anahtarlar ladmin'den, #18 sesli uyarı, #37 Trendyol, #41 anahtar girilince etkinleşsin, #71 Tuzla'ya güncelleme | panel #209; kasa #219 |
| Site, uygulama, fatura | #34 e-Arşiv 10 Aralık (O2 İPTAL; PT1 ile çözüldü), #33 "Düzenle" düğmesi (bilerek yok; menünün nerede düzenlendiği metinleri kasa #240), #93 e-Fatura (kurumsal fatura), DN-site-a her şubeye elle Açık/Kapalı | panel #242; kasa #240; site #315, #318, #324 |
| Menü ve ürün adları | #54 adlar İngilizce, boysuz (50 kalem), #92 Cookie Aşkı aynı kalsın, #50 ve #51 her ürün ve satış POS'a bağlı, geçmiş yansısın (Tuzla Kasım ve Marina eşleşmeyen ürünler 0) | panel #220, #224, #256; site #307, #309 |
| ModPOS ve geçmiş veri | #25 mutabakat ve kalıntılar, #49 ModPOS verisi ürün ürün, #53 su fiyatı hesabı kalktı, #77–#82, #86, #89, #90 (ModPOS dönemi her yerde), #83 Marina Patron kıyası (MR1) | panel #193, #197, #226, #236, #238, #239, #253; kasa #228–#230, #240 |
| Paneldeki hata uyarıları ve tema | #58 hata uyarıları kapalı, #68 tema | panel #222, #226, #229 |
| Belge, iz, süreç | #35 başlangıç metni, #38 belgeler, #45 oturum analizi, #46 kırmızıları düzelt, #48 sahibin PR'ları, #59 iz kalmasın (iz denetimi), #66, #69, #72, #73 önce/sonra raporu, #75 K2, #76, #84, #85 Vercel değişkenleri, #87, #88, #91, #96, #97 SGK %19,75 (girildi), #104 eşleştirmede "i" ve eşleştirme (ÜE2, ÜE1), #106 sürüm numaraları | panel #216, #219, #225, #247, #250, bu dosya; kasa #213, #216, #218, #224; site #308 |
| Kurallar (iş değil, sürer) | #36 adlar açık yazılsın, #39, #44 ve #60 eşik (şimdi %96 / %98), #61 çakışma, #62 gece izni (o geceye özgü), #65 ajan düzeyi, #74 Tuzla ve Marina ayrı, #95, dışarıya satış ilkesi (#105, açık satırda), #111 önerilerle devam, #113 ve #116 eşik %96 (5 saatlik) / %99 (haftalık) | §2 |
| Gereksiz oldu | OKC1 (POS yeniden başlatılınca düzeldi), MP4 (Marina'nın ModPOS geçmişi aktarımı gerekmedi), KT2, SONRA-2, DALGA3-cokSube-c, MO-51b (PIN gerekmez), TA1-c, EA-9.5, SK-01 | tamlık raporu §10 |
