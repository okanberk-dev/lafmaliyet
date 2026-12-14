# Kalanlar (10 Aralık 2026, sabah)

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

## 1. Durum (10 Aralık 2026, sabah)

**9–10 Aralık gece (sahibin açık izniyle: "taslakta main'e atılması gereken varsa gönderebilirsin", "her şeyi yap"):**
- **Kasa:** 10 PR main'e girdi, squash, tarayıcıdan: #310 (0.43.0, başka POS'tan çekilen kart), #309 (Kenya planı, belge),
  #312 (0.44.0, TR | EN dil), #311, #313, #314, #315 (0.45.0), #316, #317 (0.45.1), #318 (0.46.0). Main ve güncelleme
  kanalı **0.46.0** (profil seviyesi 6). Sürüm satırı çakışmaları dalda çözüldü (CHANGELOG'da bölümler ayrı); zincir
  #311→#318 squash sonrası her adımda `git merge -s ours main` ile güncellendi: her adımda main ağacı = önceki dalın
  ağacı ve yeni birleşme ağacı = CI'ın yeşil verdiği ağaç (karma ile doğrulandı); son ağaç (c3cdab9) yerelde de tam
  `npm test`'ten geçti (572 dosya, 7.050 test). vergi-oranlari'nın "windows" işi bir kez "kasa penceresi önceki sürümle
  açılmadı: 180 sn" ile düştü, yeniden koşunca geçti (zamanlama oynaklığı). **Tuzla 0.46.0'ı 10 Ara 01:03'te kurdu**;
  Marina çevrimdışı (9 Ara 21:4x'ten beri), açılınca alır. Sabah ilk açılışta ikisinin de 0.46.0 ile çevrimiçi olduğu
  Uzaktan › Merkez'den okunur.
- **Panel:** #437 (0.66.0, göç 0127) 23:36'da birleşti ama **Vercel derlemesi düştü**: göç `branches` tablosunun kilidini
  4 denemede de alamadı (iki postgres.js işlemi 5+ dk açıktı; 55P03). Koruma işlemi geri aldı, şema ve yayındaki sürüm
  değişmedi, canlı 0.65.0'da sorunsuz. **Ders: gece yasağı (22:00–03:00) bu yüzden var; izin olsa da göçlü PR gece
  birleşmez.** Göç provası yerel Postgres 16'da yapıldı (0000–0127; var olan şubeler TR/TRY/kafe/tr/kendi, CHECK'ler
  çalışıyor). **10 Ara sabahı (08:4x–09:1x) #438, #439, #440, #441, #442, #443 ve #444 sırayla birleşti** (merge commit,
  tarayıcıdan); her birinden sonra Vercel yayını "Ready". İlk yayın (#438) 0127'yi 2 sn'de uyguladı ("Veritabanı şeması
  güncel (128 migration)"). Panel main **0.68.2**. #444: Sabit giderler'de kira stopajı kira satırının altında yazar,
  kart ve liste toplamı başlıkla aynı (Tuzla 325.669 ₺; kira kartı 180.000 ₺), canlıda doğrulandı. 03:10'daki plan
  Chrome bağlantısı koptuğu için sabaha kaldı (API'den birleştirme commit iletisine iz ekleyebileceği için yapılmadı).
- **Veri düzeltmesi (Faturalar, Tuzla):** sınıflanmamış ("Diğer") faturalar Gelir-gider'de "Sarf malzemesi"ne düşüyordu.
  Enerjisa'nın 16.332 ₺'lik elektrik faturası hem sabit gider "Elektrik" hem Sarf olarak iki kez sayılıyordu → "Hizmet"
  yapıldı (sabit elektrik kalır). Bitki çayları (MİM Çay, Deniz Aydoğan, Hasan Kesgin, İsmail Tarık Sırma, Atlas ıhlamur,
  İlmi Şifa) → Hammadde & İçecek; DSM kargo ücretleri ve MÜ-YAP damga vergisi → Hizmet; çay bardağı, soba demiri, tezgâh
  standı → Kuruluş & Demirbaş. Kontrol bekleyen fatura kalmadı. Aralık net (Gelir-gider): −48.945 → −29.986 ₺; ay sonu
  tahmini ≈ −25.500 → ≈ −6.600 ₺; "Aynı gider iki kez" uyarısı kalktı. Not: bu sırada 8 fatura önce tahmini kategorisiyle
  yanlışlıkla onaylandı, hepsi hemen doğru kategoriye çekildi (VIA PERAKENDE "Kira & AVM" olarak onaylı kaldı).
- **PR açıklamaları:** bu bulut ortamının GitHub API'si her PR gövdesine "Generated by Claude Code" ekliyor (iz denetimi
  düşer). Sahibin kararı (9 Ara): imza "Generated by [NextGen Craft](https://nextgencraft.com)". Gövde tarayıcıdan
  (GitHub sayfası) düzenlenir; birleştirme de tarayıcıdan yapılır (commit iletisine iz girmesin).


**Sürümler:** panel main **0.65.0** (göç 0126); kasa main ve güncelleme kanalı **0.42.0** (#304 0.38.0, #305 0.39.0, #306 0.40.0, #307 0.41.0, #308 0.42.0; 7–8 Ara gece; kasalar gün kapalıyken kurar, "Şimdi güncelle" sahip isterse Uzaktan'dan); site **0.8.1**;
lafmobil #52. Ayrıntı `SURUM-NOTLARI.md` ve git geçmişinde; saatli kayıt DURUM.md'de.

**6 Aralık birleşenler (hepsi incelenmiş başta, CI yeşil, yayın yoklandı):** panel #407 (stok mührünün veritabanı düzeyinde
ikinci güvencesi, 0.55.5, göç 0123), #406 (ölü yollar L9-b, 0.55.6), #408 (vergi ve bordro ayarları Ayarlar › Personel
bordrosu'nda, 0.56.0), #409 (asistana fiş ya da fatura fotoğrafı, yalnız yönetici, 0.57.0), #410 (siteye bağlamada fiyat
hataları, 0.57.1), #411 (Paraşüt'te kapalı aydaki fatura değişikliği kilitlenir ve onaya düşer, 0.57.2; soru 12), #412
(Uzaktan'dan Tuzla fiyatı değişince Marina o günkü fiyatında sabitlenir, "birlikte" yalnız sahip, 0.58.0), #413 (belge), #414
(Paraşüt kapalı ay notları kısalır, işlem geçmişi sığar, sahibin notu korunur, 0.58.1), #415 (bağlamada şube fiyatı küçükleri
N1–N4, iki boyun adı değişince L'nin şube fiyatı yeni kaleme yazılır, 0.58.2). Kasa #298 (0.34.0): AsilPOS Uzaktan'da menüden
fiyat düzenleme (ürüne dokununca fiyat penceresi, yalnız kasadaki ürünler de; Tuzla için "Yalnız Tuzla" ya da "Marina'da da")
ve hızlı komut yolu (Uzaktan açıkken komut ~10–25 sn'de kasada). İki kasa 0.34.0'da (Tuzla 6 Ara 09:47'de kurdu; Marina da 6 Ara).

**6–7 Aralık gece birleşenler (hepsi incelenmiş başta, CI yeşil, yayın yoklandı):** panel #416 (belge), #417 (bağ çözülünce
sitenin ileri tarihli şube fiyatları panelde kalır, günü gelince uygulanır, Fiyatlar'dan iptal edilebilir, 0.58.3), #418
(Paraşüt'te yalnız e-faturadan açılmış kaydın e-fatura değişikliği kapalı ayda kilitlenir, onaya düşer, 0.58.4), #419
(tevkifatlı e-faturada boş KDV doldurma kapalı ayda kilitlenir, 0.58.5), #420 (kasada şirket kartıyla ödenen harcama Aylık
harcamalar'a "Kart ödemesi" ile yazılır, 0.59.0, göç 0124), #421 (Uzaktan dalga 2'nin panel tarafı: Tuzla'nın zamanlı fiyatı ve
bekleyen fiyatın iptali, 0.60.0). Kasa #299 (0.34.1, yerel ikiz listesi Uzaktan'a kesilmeden gider), #300 (0.35.0, harcamada
"Şirket kartı" ödeme türü; kasadan nakit düşmez, gün sonunda ayrı toplam), #301 (0.36.0, Uzaktan dalga 2: Tuzla'nın zamanlı
fiyatı ve iptali, şubeler yan yana, ürün görseli, toplu % değişikliği; seri sınırı yalnız gerçekten değişen yazımı sayar).

**Gece ve sabah temizlikleri (sahibin yetkisiyle):** yerel Postgres'te 38 deneme veritabanı silindi (`lm_yedek_prova`,
`lm_a1_canli`, `lm_p1_prova`, `lm_p1_prova_yedek` korunur); panelde main'e girmiş 307 uzak dal silindi (421 → 144); sitede 2
yanlış sır alarmı kapatıldı; Vercel Production'a `CSP_ENFORCE=1` girdi (uygulanan güvenlik politikası, ihlal yok, 6 Ara 04:0x
doğrulandı). **Sahip kararı:** üç depo (`lafmaliyet`, `lafpos`, `laffogato`) şimdilik açık kalır (gizlenince Actions dakikaları
paralı olur).

**7 Aralık gündüz birleşenler (CI yeşil, yayın yoklandı):** panel #422 (belge), #425 (şirket kartı kalanları: kategorisiz
kart harcaması "yazılamadı" diye görünür, aynı gün/tutar/kategoride elle kayıt varsa "Çift olabilir", pasif kategori
işaretlenir, gün görünümü ve gün sonu e-postasında ayrı "Şirket kartı" bölümü, Tuzla ve Marina testi; 0.60.1, göç 0125),
#423 (Paraşüt başı silinmiş bağlanış notu erken "yazıldı" demez; bağ kalkınca M'nin fiyatı sitenin yuva sütunundan; 0.60.2),
#424 (ürün görseli: siteden çekilen fotoğraf adresi panel ürününe yazılır ve menüyü panelden alan kasaya gider, ürün kartında
"Kasadaki görsel" ile laffogato.net adresi verilir/kaldırılır, elle konanı site ezmez; 0.61.0, göç 0126; bağımsız inceleme).
Kasa #303 (yalnız test: tarihe bağlı iki rapor testi sabit saatle), #302 (panelden gelen ürünün görseli kasada, 0.37.0;
bağımsız inceleme).

**7 Aralık akşam birleşen:** panel #427 (`tasarim-kiti`, 0.62.0, 21:43'te merge commit e6d61cfd; bağımsız inceleme
engel bulmadı, önerdiği düzeltme aynı PR'a girdi: sihirbazda sondan bir önceki adımda "İleri"ye çift dokunuşun ikincisi
yeniden dizilen altbilgide bitirmeye düşüp Kullanıcı ekle'de parola adımını görmeden kullanıcı açıyordu; adım değişiminden
sonra 400 ms içinde gelen bitirme yok sayılır, basılı Enter tekrarı göndermez, `tests/sihirbaz-cift-dokunus.test.ts`).
İçeriği aşağıda "#427" paragrafında.

**Kasalar (Uzaktan › Merkez, 8 Ara 10:2x):**

| Kasa | Sürüm | Not |
| --- | --- | --- |
| Tuzla Köşk | **0.39.0** (8 Ara 01:05'te kurdu) | Gün açık, çevrimiçi; 0.42.0 istendi, gün sonunda kurulur. Tuzla'ya ikiz işlemi yapılmaz |
| Tuzla Viaport Marina | **0.42.0** (8 Ara 10:11'de kurdu) | Gün açık, çevrimiçi. **İKİZ:** 7 Ara 21:42'de 27 satır uygulandı ✓. 8 Ara sabah Uzaktan'dan düzeltildi: Bardak grubu (Yenilebilir bardak +80 ₺) 38 siteli kopyaya, Latte çeşidi 2 siteli kopyaya bağlandı; 18 ürünün siteli/panelli kopyasının fiş yeri Mutfak yapıldı (yerel kopyayla aynı); 11 elle eşlenen yerel kopya siteli adla adlandırıldı. Kuru çalıştırma 10:21: 70 notsuz satır; **"Onay ver (70 satır)" 10:2x'te verildi**, kasa gün kapanınca uygular (yedekli, "Geri al" çalışır). Dışarıda: L'AF CHOCOLATE (sahibin kaldırdığı), Burger Yiyelim MEDIUM TEA (temizlenecek), LOTUS MAGNOLYA (fiyat: kasada 290 ₺, siteli 330 ₺) |

**7–8 Ara gece birleşenler (CI yeşil):** panel #428 (0.63.0, 22:07, ana ekrandan uygulama gibi açılış; ayrıntı
docs/TASARIM.md §6; gerçek iPhone'da denenmesi gereken: açılış ekranı, çekip yenileme, esnemenin kalkması) ve panel #431
(0.64.0, 8 Ara 01:12, sahibin 7 Ara gece "admin panelde gönder" izniyle): grafiklerde noktalı ızgara, yumuşak dolgu,
yuvarlak çubuk, ortak ipucu, göstergenin izi; Genel bakış'ın "Net satış" kartında nokta matrisi; Hesabım'da koyu AsilPOS
profil kartı (nokta matrisinde "A", baş harf avatarı, rol, ad Space Grotesk); kenar çubuğu ve profil menüsünde aynı avatar
(`src/components/brand.tsx`), sıvı metal avatar ve `@paper-design/shaders-react` kaldırıldı. Yalnız görünüm; K19 (personelin
ağacı, menüsü, paleti, ekranları) değişmedi. Vercel'de yoklandı (CSS'te `font-asil`, `asil-dots`). Kasa #304 (0.38.0):
Yönetim › Müşteri ekranı'ndan en çok 5 görsel, boştayken tam ekran döner, sağ altta "Asil Pos" filigranı. Kasa #305 (0.39.0,
sahibin "Tuzla gibi ikisi bir olsun", "Hep açık kalsın" seçimi): müşteri ekranı kasa penceresi kapalıyken de açık (bekçi 11);
yenilenmeyen adisyon görüntüsü 90 sn'de karşılamaya döner. **Donanım notu:** ikinci monitör kapatılır ya da çıkarılırsa
Windows müşteri penceresini ana ekrana taşıyabilir. Duvar kâğıdının hâlâ eski simgeyi göstermesi küçük iş (artık nadiren
görünür; `kasa-bilgisayari.ps1` `New-AsilPosGorseli`).

**Panel #433 (birleşti, 8 Ara 09:57, 0.65.0):** sahibin 8 Ara "açıklamaları kısalt, gereksiz özelliği kaldır, ModPOS'la ilgili
ne varsa kaldır; AsilPOS'a geçtik" ve "ay işleri sade ve aşağıda, kâr/zarar estetik ve tıklayınca pencere, ikon
kütüphanesi" istekleri. Yönetici ekranlarının açıklamaları kısaldı, eski kasa yönergeleri kalktı (`hasModpos` gizlemesi ve
geçmiş veri duruyor). Genel bakış: ayın işleri kartı sade (konu ikonu, tek satır, yalnız sıradaki iş öne çıkar) ve
rakamların ve uyarıların altında; ay sonu tahmini özet (koyu kâr/zarar paneli, aralık şeridi, üç kutu; panele dokununca
bloklar pencerede; zarar uyarısı kartta kalır), docs/AY-SONU-TAHMINI.md. İkonlar: `@phosphor-icons/react` (MIT; çift ton
yalnız bu iki kartta, `src/components/icons.ts` tek giriş; panelin geri kalanı lucide). Sahibin ikinci isteğiyle aynı PR'da yöneticide
masaüstünde ⌘K araması ve profil menüsü kenar çubuğundan içeriğin sağ üstüne taşındı (`top-actions.tsx`, `profile-menu.tsx`;
telefonda ve personelde yerleri aynı, K19). Bağımsız gözden geçirme yapıldı.
**Kalanlar:** personelin gördüğü eski kasa metinleri K19 yüzünden durdu (kasa/fiyatlar yedek metni, kasa formunun Z
metinleri, Bugün'deki cümle, fiyat hatırlatması, personel zili); sunucu metinleri `server/asilpos/admin.ts` "yok (eski kasa
geçerli)" ve `lib/asilpos/status.ts`. Sahibe sorulacak kaldırılabilecekler §5 soru 10.

**Kenya perakende (Madame Coco), 8 Ara akşamı:** plan kasa deposunda `docs/09-KENYA-PERAKENDE.md` (okanberk-dev/lafpos#309).
Panelde dal `sube-tipi-sihirbazi` (şube tipi, şube profili, Yeni şube sihirbazı; sürüm 0.66.0; göç 0127:
`lm_yedek_prova`'da **DENENMEDİ**, birleşmeden önce prova gerekir; PR okanberk-dev/lafmaliyet#437). Kasada açık PR'lar: okanberk-dev/lafpos#310
(kart başka POS'tan) ve şube profili dalı (`sube-profili`). Panelde iş türüne göre ekranlar ve örtük Tuzla bağı
(KP-10) yazıldı (aşağıda); sırada para birimine göre gösterim (KP-9). **Para birimi kapısı (9 Ara):** panel iki para birimini ayıramadığı için
yeni şube yalnız TRY'de açılır (`src/lib/sube-tipi.ts` `SUBE_ACILABILIR_PARA_BIRIMLERI`, kod sabiti, ayar değil); sihirbazda
Kenya "Yakında", `createBranch` Kenya'yı ve `updateBranch` ülkeyi Kenya'ya çevirmeyi hiçbir şey yazmadan reddeder. Neden: etkin
bir KES şubesi yalnız var olarak Tuzla ve Marina'nın çıktısını değiştirirdi ("Tümü" toplamı, `notify-recipients.ts`
`digestGroups`'ta firma grubu, zil ve asistanın şube listeleri). KES'i listeye KP-9 ekler ("Tümü" yalnız ana para birimli
şubeler, özet e-postası gruplaması para birimine göre); o güne dek Kenya şubesi açılmaz (docs/SUBE.md › Yeni şube: sihirbaz). Sahipte: PR açıklamalarındaki araç satırını silmek (iz denetimi), göç provası,
birleştirme.

**KP-45 mağaza stok belgesi sözleşmesi (11 Ara; dal `stok-belgesi`, yalnız belge, sürüm artmaz):** [docs/MAGAZA-STOK-SOZLESME.md](docs/MAGAZA-STOK-SOZLESME.md)
(geliştirici belgesi, asistanın bilgisine girmez; `knowledge-data.ts` değişmedi), `docs/ASILPOS.md`'de tek cümlelik
bağlantı. Kasadaki eşi AsilPOS deposunda `docs/03-ENTEGRASYON.md` §4l (dal `stok-belgesi`); iki belgenin ortak bölümü
birebir aynı. Defter kasada; sayım, mal kabul ve çıkış panelde belge; kasa bağlantı sorusundaki `stok` işaretiyle çeker,
sonucu, durumu, uygulandığını ve stok özetini imzalı uçlarla yollar. Tuzla ve Marina'nın bağlantı yanıtı değişmez. Sırada:
KP-46a (model ve eylemler, KP-20'den sonra), KP-46b (kasa uçları ve altın test).

**KP-8 panel payı (P2, 9 Ara):** dal `kp8-gun-para-birimi` (`para-altin-testleri`'nin ucundan, sürüm 0.67.1; göç yok). Gün
yükünde isteğe bağlı `currency` (yoksa TRY; biçim bozuksa 400), `PAYMENT_KINDS`'e `mobil`; kabul kapısı
`GUN_KABUL_PARA_BIRIMLERI = ["TRY"]` (`src/lib/asilpos/day.ts`, kod sabiti; KES'i plan §5.1 P12 ekler). Şubenin para birimi
kapıda değilse ya da kod tanınmıyorsa 503 `currency_not_ready` + `Retry-After: 3600` (kasa 503'ü üstel beklemeyle kendiliğinden
yeniden dener, 400/409'u 365 gün park eder: bu yüzden 503), kapı açıkken uyuşmazlık 409 `currency_mismatch`; ikisinde de
hiçbir şey yazılmaz (`src/server/asilpos/ingest.ts`). Para kaydı olan şubenin (kasa, gelir-gider, sabit gider, personel, yatırım,
stok ve şube fiyatı kayıtları) ülkesi ve para birimi değişmez (`src/server/actions/branches.ts` `paraKaydiVar`). Hesap sözleşmesi §1, §5, §6 değişti, yeni SHA `f523070a…`: kasa deposunun
kopyası ve sabiti eş PR'la (K4) aynı gün güncellenmeli (testler yalnız kendi deposunun SHA'sına bakar, iki depoyu
karşılaştıran test yok). Kasanın payı K1–K3 (alanı yalnız TRY dışı profilde göndermek, iki yeni kodu `wrong_branch` gibi
bekletmek, `kind: mobil`) bundan sonra.

**Para birimine hazır olmayan ekranlar (P3, 9 Ara):** dal `para-hazir-ekranlar` (`kp8-gun-para-birimi`'nin ucundan, sürüm
0.67.2; göç yok). Her panel ekranı tek kayıtta üç sınıftan birinde (`src/lib/ekran-para.ts` `EKRAN_PARA_SINIFI`): parasız
(17 ekran, her şubede açık), para (42 ekran, para birimi Türk lirası olmayan şubede kapalı), hazır (bugün boş; P8, P10a,
P10b dolduracak). Faturalar, Tedarikçiler, cari ve Ödemeler sınıftan bağımsız yabancı şubede kapalı (işletme geneli kayıt
Türk lirası). KP-10'un düzeninin üstünde: menü, palet ve kayıt araması, alt menü, sekmeler, sayfa kapısı (`EkranKapisi`,
`tipKapisi`), tutar yazan eylemler (`paraAcikOlmali`), Şube ayarları'nda deneme e-postası. Tuzla, Marina ve "Tümü"de değişiklik
yok (KP-10 altını, para altın testleri). Testler `tests/ekran-para.test.ts` (sınıfsız sayfa, parasız ekranın simge düzeyinde
içe aktarma ağacı taraması) ve `tests/ekran-para-db.test.ts`. Kapsam dışı ve açık: zil, asistan (P8), MCP, dışa aktarım
(P6), "Tümü"nün yabancı şubeyi toplaması (P4), Karaoke'nin seans eylemleri ve firma geneli yazımlar (ürün, fiyat tabanı,
Ayarlar) para kapısı olmadan (yalnız ekranları kapalı); docs/SUBE.md › Şube tipine göre ekranlar: para birimi. İnceleme
düzeltmeleri (2. tur): kapı kaydın şubesine de bakar (mal girişi, transferin iki ucu ve iptali, stok defteri, sayımın ek
kalemleri, Maaşlar; Tuzla ya da "Tümü" seçiliyken de); yabancı para birimli şube faturanın şubesi olamaz (seçicide yok,
tedarikçi kartı ve toplu atama reddeder, eski kart varsayılanı ve Paraşüt hesabının şubesi yok sayılır); tedarikçi kartı ve
geçmişi, harcamanın ve faturanın geri alınması kapıdan geçer; tarama "(TL)" ve biçimleyicinin ad alanını da bulur; Tahmini
stok'un sekmeleri ve Onaylar'ın "Reçete defteri" düğmesi kapalı ekrana götürmez. Hâlâ açık: zilin "Ödendi"si
(`markReminderDone`) ve onun geri alması (`restoreReminder`) zil gibi P5/P8'e kalır; sayfa yüklenirken (iskelet) Tahmini
stok'un ve Zayi'nin sekmeleri tipsiz çizilir (KP-10'daki gibi, içerik gelince düzelir).

**"Tümü" yalnız ana para birimini toplar (P4, 9 Ara):** dal `tumu-ana-para` (`para-hazir-ekranlar`'ın ucundan, sürüm 0.68.0;
göç yok; itilmedi, PR yok). Para tabloları yeni `paraBranchWhere` / `paraBranchWhereWithShared` / `currentParaBranchWhere`'den
okur (`src/server/branch-scope.ts`): "Tümü"de şubesiz kayıtlar ve Türk lirası şubeleri (pasif dahil), yabancı para birimli
şube hariç; yabancı şube seçiliyken işletme geneli yok, firma kipi yok (`areaScope`, `viewScope`, `sharedShownFor`,
`companyWideScreens`, çip). `branchWhere` değişmedi: denetim kaydı, bildirim günlüğü, personel listesi, vardiya ve özel
günler "Tümü"de Kenya'yı gösterir. Şube listesi üstünden toplayanlar `toplamaSubeleri()` / `kapsamKasalari()`'ndan
(`src/lib/branches.ts`). Şube seçicide yabancı şube ayrı grupta ("Kenya şilini › Nairobi · KES"); yokken çizim aynı.
Yabancı şube yokken SQL aynı: taban dalla 762 veri sorgusu karşılaştırıldı, fark yalnız şube kütüğü okuması. Kenya
altınlarından P4'ün satırları silindi; ortak yükleyicilerle haftalık özet ve dışa aktarım da düzeldi. Kalan satırları P6
kapattı (aşağıda). Ad eşlemesindeki satır bağlamayı P7 kapattı (aşağıda; işaret kalktı). "Tümü"nün sayım
listesi ana para biriminin; ay sonu sayım bildirimi ve şubeye bağlı alıcının satırı bütün kasalarla (yabancı şube kendi
bildirimini alır, alıcı eşlemesi bozulmaz).
Testler: `tests/para-kapsami.test.ts` (kaynak taraması ve saf kurallar), `tests/para-kapsami-db.test.ts`,
`tests/para-kapsami-yok-db.test.ts`; docs/SUBE.md › Tümü ve para birimi.

**Para biçiminin temeli (P5, 9 Ara):** dal `para-bicimi-temel` (`tumu-ana-para`'nın ucundan, sürüm 0.68.1; göç yok;
itilmedi, PR yok). Hiçbir ekran dönüşmedi; araçlar sonraki işler (P6, P8, P10) için: `paraBicimi(birim)`
(`src/lib/format.ts`; TRY'de bugünkü `tl`/`money`/`tl2`/`tlUnit`'in kendisi, KES'te "5.260 KES", birim fiyat kesirli,
tanınmayan birimde "—"), `subeParasi` / `kapsamParasi` (`src/lib/para.ts`), `seciliPara(kapsam?)` (`src/server/para.ts`;
verilen kapsam okumayla aynı daraltmayı görür, müdürün kilidi dahil) ve istemci için sayfanın sağlayıcısı `SayfaParasi`
(`src/components/panel/para-sayfasi.tsx`, kanca `useParaBicimi`): sağlayıcı sayfadadır, kabukta değil (Next gezinmede
düzeni yeniden çizmez; kabuktaki ilk tasarım başka sekmede seçici değişince eski şubede kalıyordu, bağımsız inceleme
gerçek sunucuda gösterdi, düzeltme `next dev`'de iki sekmeyle doğrulandı). Zil ve asistan tutarı kendi eylemlerinde
`seciliPara()` ile üretir. Varsayılan yok (sağlayıcısız, okunamadı ya da kütük okunamadığı için "Tümü"ye düşen seçimde
"—"), değer gelene dek bileşen askıda. İsteğin ve sayfanın şube seçimi kütüğü ve oturumu istekteki çerez kabından okur:
gerçek sunucuda kütük okuması hiçbir sayfada artmadı, hepsinde azaldı; eylemde para biçimi ilk seçimden sonra okuma
eklemez. Hazır ekran kuralı taramada (`hazirEkranBulgulari`: tl ailesi, "₺" / " TL" ve Türk lirasına sabit biçim, ör.
yardımcının `= ANA_PARA_BICIMI` varsayılanı; örnek ağaçla sınanır); ortak yardımcının biçim parametresi zorunlu. Adımlar
docs/PARA-BICIMI.md. Testler `tests/para-bicimi.test.ts`, `tests/para-bicimi-db.test.ts`.

**Ekran dışı çıktılarda para birimi (P6, 9 Ara):** dal `tumu-eposta-asistan-mcp` (`para-bicimi-temel`'in ucundan, sürüm
0.70.3 (ana dal 0.70.1'e çıktığı için 13 Ara'da 0.70.2'ye, konsol çerezi düzeltmesi #466 0.70.2'yi aldığı için 0.70.3'e artırıldı); göç yok; okanberk-dev/lafmaliyet#445). Ekranların P3 kaydının karşılığı `src/lib/cikti-para.ts`: her e-posta, Claude bağlantısının,
panel ve sesli asistanın aracı, işlem kartı, belge döndüren uç ve gönderen dosya `parasiz` / `para` / `hazir`; tek okuma
noktası `yabanciKapsamKapali(çıktı, kapsam, şubeler)` (P8 ve P10 bir çıktıyı açarken kaydını `hazir` yapar). "Tümü" ve
işletme geneli çıktılar `toplamaSubeleri` / `paraBranchWhere` ile; yabancı şubenin kapsamında tutar taşıyan çıktı kapalı
metni verir (MCP ve asistan `{ kapsam, kapali }`, işlem kartı ToolInputError, dışa aktarım ve muhasebe paketi 409 düz
metin). Sabah özetinin alıcı grupları ana para birimindeki kasalarla; yabancı şubeye bağlı alıcı bildirim günlüğüne
"Atlandı" satırıyla yazılır (günde bir, `para-atlandi:<gün>:<adres>`), Hatırlatıcılar'daki satırda not. Kenya altınlarının
iki listesi boş (vardiyanın "Tümü"de Nairobi'yi göstermesi para dışı ve doğru: `parasiz` yoluyla denetlenir); kaynakta
`para-kapsamı: P6` kalmadı. Yabancı şube yokken SQL taban dalla aynı (katalog, 12.529 sorgu küme olarak). Testler
`tests/cikti-para.test.ts`, `tests/para-cikti-db.test.ts`; docs/SUBE.md › Ekran dışı çıktılar, docs/BILDIRIMLER.md ›
Başka para birimli şubenin alıcısı. Bağımsız incelemenin beş bulgusu kapandı: sesli asistanın kapısı adın tutabileceği her
şubeyi sorar ve kendi araçları çözdükleri şubeyi ikinci kez sorar; Günlük işler "adres yok" yerine nedeni yazar; indirme
bağlantıları (`download`) kapalıyken ekranda metin çizer (`KapaliDosya`); sesli asistanın okuyucuları ve fiş kartı taramada
ve para kuralında; stok araçlarının kapısı yalnız yöneticinin görünümünde.

**Ad eşlemesinin şube ayrımı (P7, 11 Ara):** dal `ad-esleme-sube` (okanberk-dev/lafmaliyet#451; `tumu-eposta-asistan-mcp`'nin ucundan, sürüm
0.70.4: #445 0.70.3'e çıktığı için artırıldı; göç yok). Dalın "Sürüm 0.69.2 ve sürüm notu" commit'i taban dal
birleşmeden önceydi, sürüm sonraki birleştirmelerde 0.70.4 oldu (geçmiş yeniden yazılmadı). Değişmez kural: ana para biriminde (TRY) olmayan şubenin satış satırı perakende kataloğu
(KP-20b) gelene dek hiçbir yoldan `products` satırına bağlanmaz. Gün sonu gelişinde kalem, site ve ad adımı yabancı şubede
atlanır (üçü de Türkiye ürününe ve reçetesine götürür; kasanın hizmet işareti korunur, satırın kalem ve menü kimliği yine
saklanır). Türkiye satırından öğrenilen ad hafızası ve site bağı geriye dönük uygulanırken yabancı şubenin satırları hariç
(`rematchPosSalesByName`, `rematchPosSalesBySite`, `applyAsilposMatches`, Kasada var'ın "öbür şube" yayılması). Elle
bağlama doğal Türkçe UserError ile reddedilir (satıra ürün, HİZMET, eşleşmeyi kaldırma, eski ürün, yalnız yabancı şubede
geçen adı eşleme, ürün açarak bağlama, siteden ürün açma, Kasada var'dan panele alma ve yerel ürüne bağlama); ret metni
rakamsız. Okurken çözenler (kasa ikramı, stok defteri) yabancı şubede çözmez: Türkiye reçetesiyle stok düşmez. Kasada var
"Tümü"de `kapsamKasalari` ile. `pos_mappings` işletme geneli kaldı. Kapılar `urunBaglanir` (`src/lib/ad-esleme.ts`) ve
`yabanciSubeler` / `yabanciHaric` / `yabanciSatirReddi` (`src/server/asilpos/ad-esleme.ts`); yabancı şube yokken eklenen
koşul `undefined` (SQL taban dalla aynı; eklenen yalnız şube kütüğü okumaları: bağlayan her işlemde bir, "Panelde ürün aç
(siteden)" üç işlemde üç, Kasada var işlemden önceki kapıda bir daha, gün alımında para birimi bir, kütüksüz ikram okumasında
tek kasada da bir; `tests/ad-esleme-sorgu-db.test.ts` sayar). "Eski ürün" istekteki adı satırın adından farklı olsa da Tuzla
ve Marina'da önceki gibi kabul eder; yalnız yabancı şubede geçen ad Türkiye satırının kimliğiyle reddedilir (`yalnizYabancidaGecen`;
ilk sürümde her ad farkı reddediliyordu, incelemede düzeltildi). Kaynakta `para-kapsamı: P7` kalmadı.
Testler: `tests/ad-esleme-db.test.ts` (bugünkü Tuzla ve Marina davranışı; ayrı commit, taban dalın son ucunda da 12/12
geçti), `tests/ad-esleme-yabanci-db.test.ts` (Nairobi, KES, "Espresso" örneği; 14 sınama, taban dalda 13'ü düşer),
`tests/ad-esleme-sorgu-db.test.ts` (yabancı şube yokken kütük okuma sayıları; toplu öneride satır başına değil; ikram okuması
veri kümesinin kütüğünü kullanır), `tests/ad-esleme.test.ts` (saf kural ve kaynak taraması: ürüne bağ yazan her
dosya ve işlev kapıdan geçer, okurken çözen her dosya `urunBaglanir`'ı sorar). ModPOS'un hafızadan bağlayan içe aktarması
artık yok (ModPOS geçmişi gün toplamı yazar, ürün bağlamaz); yapay zekâ ürün eşleştirmesi fatura kalemi içindir, satış
satırına dokunmaz. docs/SUBE.md › Ad eşlemesi ve yabancı şube, docs/ASILPOS.md › Günlük satış. Bilerek bırakılan: Ayarlar › AsilPOS
kartı "Tümü"de yabancı şubenin eşleşmemiş adlarını yine listeler (bağla düğmesi yalnız o şubede geçen adda reddeder); eski
ürün (`legacy`) işaretinin okuyucuları şubeye ayrılmadı; yabancı satırın saklı `productId`'si okurken sıfırlanmaz (bugün
yazan yol yok); yeni satır yazımındaki kural (`saveLine`) bugün P3'ün kapısının arkasında, P10a açınca işler.

**KP-10 (9 Ara):** panelde dal `is-turu-ekranlari` (sürüm 0.67.0), `sube-tipi-sihirbazi`'nın (okanberk-dev/lafmaliyet#437)
üstüne kurulu; yazıldı, incelendi, inceleme düzeltmeleri ve kalan küçük açıklar (yabancı kafede yemek kartı yok, "bu şubede
kullanılmıyor" düğmeleri, yabancı şubede banka POS kartı, WhatsApp numarası alanı, komut paletinin kayıt araması) kapandı.
PR açılacak; #437 birleşince hedefi main olur. Göç yok. Ülkeye göre bordro sonraki iş (YAPILACAKLAR).

**Kasa #307 (birleşti, 8 Ara 02:28, 0.41.0):** sahibin 7 Ara "kasayı kapatırken açık az çıksın" isteği; gün sonunda
sayılan nakit beklenenden ≥ 100 ₺ farklıysa "Farkın olası nedeni" notu: fark kart/nakit bahşiş toplamına yakınsa bahşişi
kasadan çıkan olarak girme ("Teslim ekle", Kime: Başka, bahşiş), kart slibi o kadar fazla ve nakit o kadar eksikse (ya da
tersi) yanlış ödeme türü. Adım 1'de ve özette ("Sayıma dön"); kör sayımda görünmez. **Beklenen tutar ve fark hesabı
değişmedi**, yalnız öneri (açığı gizleyen ayar yapılmaz). Kasalar gün kapalıyken kurar. Açık PR yok.
**Sahibe sorulacak:** bahşişin "Teslim ekle › Başka" ile kasadan çıkan girilmesi işletmenin kuralına uyuyor mu (bahşiş
personele nakit mi dağıtılıyor)?

**#427 (birleşti, 0.62.0):** panelin görünümü AsilPOS Admin Design Kit'e göre (sahibin 7 Ara isteği,
zip ekte geldi). Yalnız görünüm: işleyiş, veri ve göç yok. Belirteçler `globals.css`'te (ilk turda menekşe; üçüncü turda
AsilPOS'un renkleri, aşağıda; beyaz kart, kartın içinde kuyu "iç içe panel" kuralıyla, 18/22 px köşe), ortak bileşenler hap biçimli
(`ui/button`, `form`, `badge`, `segmented`, `switch`, `pagination`, `dialog`, `stat` + `accent`), kenar çubuğu yüzen 272 px
kart. Kitin ızgarası (1440'ta içerik 1104 px, kartlar arası 24 px oluk, tablo satırı 52 px,
araç çubuğu kontrolleri 40 px hap) ve telefonda 44 px dokunma alanı uygulandı; Arc grafikleri panelin belirteçlerine
bağlandı. Aynı PR iki hata düzeltir: ay sonu notlarında iki şubenin "veri yok" notu aynı anahtarla tek şube gibi
çiziliyordu (`ay-sonu-card.tsx`), Yardım'ın SSS süzgeci anahtar uyarısı veriyordu (`yardim/kasa-metni.tsx`). Ayrıntı
docs/TASARIM.md §1, §3, §6, docs/KOYU-TEMA.md başı. Yerelde 39 ekran 1440 ve 375 px'te Playwright ile ölçüldü (yatay
taşma yok, konsol hatası yok); birleşince Vercel'de yoklanır (devralan `gh pr list` ile doğrular). Aynı PR'ın ikinci
turu (sahibin 7 Ara "alt menüyü kullanışlı yap, sihirbazı gerekli yerlere ekle, bütün sayfalar telefona uysun"):
alt menüde koyu hap ve etkin sekmeye yeniden dokununca başa kayma (öğeler aynı, K19); kitin sihirbazı
`ui/wizard.tsx` Kullanıcı ekle, Yeni ürün ve Yeni tedarikçide (düzenleme pencereleri tek sayfa kaldı); telefonda
tablo hücre payı, sekmelerin alt satıra inmesi, Raporlar / İşçilik / Gelir-gider şube dağılımı / Kullanıcılar rolleri
telefona sığar, liste satırları ve küçük düzeltmeler (TASARIM.md §4 Wizard satırı, §6 Listeler). Bilinçli bırakılan:
satış eşleşme adının telefonda kırılması; giderler ve tedarikçi faturasındaki simge düğmeler (erişilebilir adları var). Üçüncü tur (sahibin 7 Ara
"renkleri ve ikonları AsilPOS'tan al, iki program uyumlu"): menekşe kalktı, renkler AsilPOS'un kendisinden (kasa
deposunun DESIGN.md "Renk sistemi", `keel.css`): sayfa `#fcfcfa`, saç telli beyaz kart (`--card-edge`, `#e9e9ea`),
kuyu `#f4f4f2`, mürekkep `#0d1012`, tek vurgu turuncu `#ff5a1f` idareli (ana düğme mürekkep, ikonu turuncu halkada;
seçili menü ikonu, odak, ciro serisi, gösterge), durumlar AsilPOS'un; `Badge tone="violet"` AsilPOS'un çevrim içi moru
(`bordo-*`). Logo: `AsilPosTile` / `AsilPosMark` (`brand.tsx`, noktalar kasadaki `ASILPOS_ISARET` ile aynı) kenar
çubuğu, üst çubuk, giriş, yardım sohbeti ve AkmanOS logo yuvasında; uygulama ikonları AsilPOS Uzaktan'ınkiler (RGBA'ya
çevrildi: Next RGB PNG'li ICO'da derleme hatası verir), `favicon.ico` `public/`'te (kökte olsa QR menüye de yazılırdı),
QR menü `src/app/menu/icon.png` ile L'Af'ta kaldı (`tests/uygulama-ikonu.test.ts`). Koyuda düşüş mercan kaldı
(AsilPOS kırmızısı 280-355° kuralına girer). "L'Affogato · Yönetim paneli" yazısı kenar çubuğunda duruyor (işletmenin
adı, K19). Aynı turda aynı görünümdeki ikinci ana düğmeler `secondary` / `dark` oldu (Hatırlatıcılarım, Ödemeler,
Komisyonlar, Paraşüt, Hesap, tedarikçi sayfası; Zayi'nin seçili günü `dark`). Telefonda panel ve AsilPOS Uzaktan ana
ekranda aynı simgeyle durur (adları farklı); sahip ayırt etmek isterse panelin simgesine küçük bir fark eklenir.

**Oturumlar:** sahip yerleşik tarayıcıda Yönetim konsoluna, Asil yönetim paneline ve AsilPOS Uzaktan'a girdi (parola sahipte;
ajan girmez). Durum e-postası Gmail bağlantısı olmadan gönderilemiyor. Oturuma bağlı kurulu görevler oturum kapanınca ölür,
halef yeniden kurar.

## Kenya perakende (Madame Coco): ana dalda olanlar ve kalanlar (10 Aralık 2026)

Plan ve görev tanımları kasa deposunda: `docs/09-KENYA-PERAKENDE.md` (§4 görevler, §5.1 panelde para birimi sırası,
Durum tablosu); kasanın kalanları orada `docs/KALANLAR.md` › "Kenya perakende". Bu bölüm yalnız panelin "ne ana dalda, ne
kaldı" kaydıdır; ayrıntılar yukarıda §1'in Kenya kayıtlarında ve `docs/SUBE.md`, `docs/PARA-BICIMI.md`, `docs/ASILPOS.md`'de.

**Ana dalda (merge commit ile; Tuzla, Marina ve "Tümü" çıktıları sabitleyen testlerle aynı):**

| PR | İş | Sürüm |
| --- | --- | --- |
| #437 | Şubeye ülke, para birimi, iş türü; profil yanıtları; Yeni şube sihirbazı; sahiplik (KP-2, KP-3, KP-42 … KP-44; göç 0127); P0 açılış kapısı | 0.66.0 |
| #438 | İş türüne göre ekranlar, örtük Tuzla bağı (KP-10) | 0.67.0 |
| #439 | P1: Tuzla ve Marina çıktılarını sabitleyen testler; "Kenya şubesi var" ölçümü | test |
| #440 | P2: gün yükünde para birimi ve mobil para, kabul kapısı, para birimi kilidi, hesap sözleşmesi | 0.67.1 |
| #441 | P3: dönüşmemiş para ekranları yabancı para birimli şubede kapalı | 0.67.2 |
| #442 | P4: "Tümü" yalnız ana para birimini toplar; seçicide ayrı grup | 0.68.0 |
| #443 | P5: para biçimleyicisinin temeli (`paraBicimi`, `seciliPara`, `SayfaParasi`, `useParaBicimi`) | 0.68.1 |
| #445 | P6: ekran dışı çıktılar (özet e-postaları, asistan, MCP, dışa aktarım, muhasebe paketi) farklı para birimlerini toplamaz | 0.70.3 |

**Durum (11 Aralık 2026):** P7 dalda (P6'nın dalı `tumu-eposta-asistan-mcp`'nin üstünde), PR bekliyor; sıradaki P8.

**İki kapı hâlâ kapalı (kod sabiti, ikisi de `["TRY"]`):** `SUBE_ACILABILIR_PARA_BIRIMLERI` (yabancı para birimli şube
açılamaz; sihirbazda Kenya "Yakında") ve `GUN_KABUL_PARA_BIRIMLERI` (o şubenin günü kabul edilmez; kasa günü bekletir).
İlki P9'da, ikincisi P12'de açılır.

**Kalanlar, sırayla (her biri ayrı dal ve PR):**

1. **P7 ad eşlemesinin şube ayrımı:** dalda yazıldı (`ad-esleme-sube`, okanberk-dev/lafmaliyet#451, 0.70.4, göç yok; §1'de
   kaydı): yabancı şubenin satırı hiçbir ad, kalem ya da site yolundan Türkiye ürününe bağlanmaz, elle bağlama reddedilir,
   ad hafızası işletme geneli kalır. PR açılıp ana dala girince yukarıdaki tabloya eklenir. P12'nin koşulu.
2. **P8:** Bugün, Kasa raporu (mobil ödeme ayrı satır), gün sonu e-postası, zil ve asistanın tutar metinleri şubenin para
   biriminde (`src/lib/ekran-para.ts` ve `src/lib/cikti-para.ts` kayıtları "hazir" yapılarak; kılavuz `docs/PARA-BICIMI.md`).
3. **P9:** açılış kapısına KES (koşul: P3, P4, P6 yayında; kasada K1, K2 yayında: ikisi de yayında).
4. **P10a, P10b:** Genel bakış, Satışlar, Gelir-gider; Giderler, Harcamalar, Zayi, Raporlar. **P11:** yabancı şubede KDV
   hariç ciro ve kâr. **P12:** para sızıntısı taraması CI'da, sonra kabul kapısına KES.
5. **KP-51** (yurt dışı şubede fatura ve muhasebe bağlantısı isteğe bağlı; P9'dan önce) ve **KP-47** (barkod okuyucu
   bileşeni) araya alınabilir. **Perakende kataloğu** KP-20'den başlar (KP-20b, KP-21, KP-23); **mağaza stoğu** (Dalga 2b:
   KP-45 … KP-56) KP-20'den sonra.

**Bilinen küçük açıklar:** şube seçici başka sekmede değişince gezinmede eski değerini gösterir (para biçimini
etkilemez); adreslerin hepsi öbür şubeye bağlıyken sabah işi "kısmen" sayılır; zil eyleminde şube seçimi kütüğü her
çağrıda okur (eski davranış); yurt dışı şubenin çalışanı Türkiye'nin SGK oranlarıyla hesaplanır (ülkeye göre bordro ayrı iş).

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
| **Marina yerel ikizlerinde tam yetki (sahip, 8 Ara 00:0x)** | Elle "Uygula", onay ve ürün ürün düzeltme sormadan yapılır. Ücret değiştiren satırda önce neden giderilir (seçenek bağlanır, fiyat eşitlenir), sonra uygulanır; her uygulama yedekli. Tuzla'ya ikiz işlemi yapılmaz |
| **Marina'da Kenya ürünleri iki kez satışta** | Uzaktan'dan eklenen 16 yerel kopya + panelden gelen aynıları. Yerel kopyalara sahibin açık "evet"i olmadan dokunulmaz (§5); geri alınır (Kasada gizli › Geri koy) |
| Panelden Marina'ya eklenen ürün kasaya, uygulamaya ve QR'a gitmez | Marina karma kipte; GEÇİŞ Marina'ya dek (§4) |
| `lafpos` projesinde `ELEVENLABS_API_KEY` boş | Kasa asistanının sesli kısmı kapalı ve zararsız; sahip girer (§5) |
| Telefonda (Uzaktan) "Tümü" seçiliyken işlem gönderilmez | Önce şube seçilir |
| Uzaktan'da Marina'yı da değiştirecek Tuzla fiyatı (#412 + kasa #298, 0.34.0) | Pencere sorar: "Yalnız Tuzla (Marina bugünkü fiyatında kalsın)" herkes, "Marina'da da değişsin" yalnız sahip |
| Güvenlik politikası uygulanıyor (`CSP_ENFORCE=1`, Production, 6 Ara) | Bir sayfa bozulursa değişken silinip yeniden yayınlanır (sahip ya da sahibin yetkisiyle ana oturum) |
| Vercel'de bilerek bırakılanlar | `LAFPOS_*` (Uzaktan'da `ASILPOS_*` karşılığı yoksa silinince üye girişi kapanır), `DATABASE_*`, `KV_*`, sitedeki `PARASUT_*` (10 Aralık sonrası, §6) |

## 4. Sıra

Her iş: uygula → (gerekirse) bağımsız inceleme → düzelt → fark okunur → CI yeşil → birleştir → yokla → günlük. Ajan CI'ı
beklemez, tek rapor verir; CI'ı ana oturum izler. Effort: koordinasyon ve salt okuma medium, canlıya/paraya/stok değerine
dokunan iş high, inceleme xhigh.

**Şimdi sürenler:** Marina'nın 0.46.0'ı açılınca kurması. Panel zinciri ve #444 birleşti (§1). Kenya programının sıradaki
PR'ları başka oturumda: panel #445, kasa #319, #320 (taslak).

**Önce bu (10 Ara):** 1 ve 4 tamam (9 Ara 22:5x okundu: 70 satır 8 Ara 22:05'te yedekle uygulandı; Tuzla 0.42.0 kurdu).
2 ve 3 Marina kasası çevrimiçiyken yapılır (9 Ara gece kapalıydı).

1. ✓ **Marina İKİZ sonucu oku.** Uzaktan › Merkez'den tarayıcıyla `https://lafpos.laffogato.net/uzaktan-yonetim?sube=3b37a1336329fb02aa492892&sekme=kasa`;
   `GET /api/kontrol/durum` (Bearer `localStorage['asilpos.token']`, başlık `x-laf-dukkan: 3b37a1336329fb02aa492892`) →
   `durum.ikiz.uygulama` / `oto`. Beklenen: 8 Ara gün kapanınca 70 satır kendiliğinden uygulandı (yedekli). Uygulanmadıysa
   nedenini oku (liste değiştiyse yeniden Kuru çalıştır → notsuz satırlara yeniden onay ya da gün kapalıysa Uygula).
2. **LOTUS MAGNOLYA 330 ₺ (sahibin kararı, 8 Ara 10:3x).** 70 satır uygulandıktan **sonra** (önce yapılırsa liste değişir,
   onay geçersiz olur): plandaki `fiyat-farki` satırının `yerelId`'sine `POST /api/kontrol/komut`
   `{tur:'urun.duzenle', veri:{id: yerelId, fiyat: 33000}, hedef:'3b37a1336329fb02aa492892'}` (fiyat kuruş). Sonra Kuru
   çalıştır; satır notsuz "Uygulanır" olunca gün kapalıysa Uygula, açıksa yalnız o satıra "Onay ver".
3. **Kalan iki satır:** L'AF CHOCOLATE (sahibin kaldırdığı) ve Burger Yiyelim MEDIUM TEA (temizlenecek): toplu uygulanmaz,
   ürün ürün gizlenir (`urun.gorunum {id, gorunur:false}`); yerel L'Af Chocolate için önce siteli kopyanın satışta olduğunu doğrula.
4. ✓ **Tuzla 0.42.0'ı kurdu mu** (`GET /api/merkez/kurulumlar`, hedef 0.42.0). Tuzla'ya ikiz işlemi yapılmaz.
5. Sonuç DURUM.md'ye ve buraya; sahibe kısa Türkçe rapor.

Sahibin bu konudaki yetkisi §2'de ("Marina yerel ikizlerinde tam yetki"): sormadan yapılır.

**Sıradaki:** aşağıdaki tablodaki ilk açık satır.

**Sırayla (alt ajana verilir):**

| # | İş | Boy | Effort | Not |
| --- | --- | --- | --- | --- |
| 1b | 6-3b'den kalan küçük artıklar | — | — | **#407 birleşti, 0.55.5, göç 0123, 6 Ara** ✓: (a) geri yükleme istisnası işlem-yerel ayarla değil, aynı işlemin kimliğiyle (`created_txid`); (b) "yalnız son mühürlü dönem" ve "fotoğraf şart" veritabanında da denetleniyor. (c) #402 ve (d) #404 önceden birleşti |
| 2 | "Eksik sayımda dönem sessizce uzar" + 2b küçükleri | — | — | **#399 birleşti, 0.55.1, 5 Ara** ✓ |
| 3 | Paraşüt: kapalı ayda değişen fatura kilitlenir, onaya düşer (soru 12) | — | — | **#411 birleşti, 0.57.2, 6 Ara** ✓. Kalan açıklar (ayrı iş): Paraşüt gider faturası olmadan e-faturadan açılmış kaydın e-faturası değişince kapalı ayda hâlâ yazılır; tevkifatlı e-faturada boş KDV doldurma (DONEM-KAPANISI §2) |
| 3b | #411'in üçüncü incelemesinden kalan 4 küçük not (para yanlış yazılmaz): İşlem geçmişi satırı 500 karakterde kesiliyor; bekleyen not birikince 1000 karakteri aşabilir; eski bir kayıttaki sahibin elle yazdığı not metninin silinme riski; "bekleyen değişiklik kalmadı / yazıldı" sözlerinin hangi durumda çıktığı | — | — | **#414 birleşti, 0.58.1, 6 Ara** ✓: işlem geçmişi satırı dönem ve tutarlarla başlar, kalemler sonda ve 500 karaktere sığdığı kadar ("ve N kalem daha"); sonuçlanan söz kısalır (değişenler ve "yazılması için …" çıkar), aynı kısa söz bir kez kalır (dört kapan-aç döngüsünde not 1000'in altında, pencere kaydeder); bekleyenin başı silinmişse eski sonuçlanmış sözden başlanmaz, sahibin metni kalır; ürün bilgisi gelmeyen çalışmada geri alınan değişiklik "kalmadı" der. Testler `tests/parasut-esitleme-db.test.ts` |
| 5 | **Hesap kuralı sürüm 3'ün üç noktası doğrulandı ✓** (5 Aralık; DEVAM › Bilinen açıklar): (1) bordro ayarı kapalı sürüm 3 ayını kaydırabilir ama bugün yazan kod yok, #7 kilidi de eklemeli; (2) Ayarlar cümlesi, AYARLAR §7 ve SUBE kayıt tablosu eski (düzeltmesi 5b); (3) süren ayda Tümü − Σ şube hücre başına en çok 1 kuruş, personel bölümü ve kârda 2 kuruşa çıkabilir; hata değil | — | — | Kalanı 5b ve #7'de |
| 5b | Sürüm 3 metinleri | küçük | medium | **#401 birleşti, 0.55.2, 5 Ara** ✓ (para hesabı değişmez). Yapılanlar: Ayarlar › Personel yemek kartı'nın SGK cümlesi bu ay sürüm 3'teyse "tam zamanlı personeli bu oranlarla değil, yılın bordro kuralıyla" der, değilse "her ayı kendi oranıyla" (sürüm 3 ayı varsa parantezle); "yasal orandan farklı" uyarısı Maaşlar'la aynı yardımcıyla (`src/lib/month-settings.ts` `sgkRateMonths`) sürüm 3 aylarını saymaz, ay listesi motordan (`model.yasalBordroAt`, Maaşlar sayfasıyla aynı kaynak); `docs/AYARLAR.md` §3/§7 (kayıt reddeder, bordro ayarı #7'de, bölüm/kâr 2 kuruş), `docs/SUBE.md` Personel satırı, DEVAM › Bilinen açıklar 2, asistan bilgisi yenilendi. Testler `tests/ay-ayarlari.test.ts` (sürüm 3 ayında uyarı yok, sürüm 2 ayında var), `tests/surum3-kapali-ay.test.ts` |
| 6 | Kasanın panelden beklediği paylar: **salt okunur denetim 5 Aralık, altısı da ana dalda yapılmış ✓** (aşağıda 6a–6f); kalan iş yok | — | — | Kasa deposunun KALANLAR §4 "Panelin bekleyen payları" ve K7 maddesi eski ("panel alanı atar", "doğrulanamadı" diyor): kasa oturumu kapatır, bu depodan yazılmaz |
| 6a | K7 gün sonu satış kalemi kimliği (POS-KİMLİK `saleItemId` + `slot`) ve kasada açılmış ürünler (`localProducts`, Ürünler › Kasada var) | — | — | ✓ `src/server/asilpos/ingest.ts` (`buildSaleItemIndex`), `src/lib/asilpos/yerel-urunler.ts`; testler `tests/asilpos-satis-db.test.ts` "POS-KİMLİK: …", `tests/her-urun.test.ts`, `tests/kasada-var-db.test.ts`. K7'nin öbür yarısı (kasada ürün değişikliğini bildirmek) panel payı değil: panel ürününün adı ve fiyatı kasada kapalı, yerel ürünler her gün sonunda listeyle gelir |
| 6b | A3 "Asil yönetim panelinde aç" (`?kalem=`, `?site=`, `?sube=`) ürün kartına | — | — | ✓ `src/app/panel/urunler/page.tsx` (`redirect`), `src/lib/urun-baglantisi.ts`; testler `tests/urun-baglantisi.test.ts`, `tests/urun-baglantisi-db.test.ts` |
| 6c | Ş-E6 bağlantı yanıtında `ozellikler: { garson }` | — | — | ✓ `src/app/api/panel/pos/baglanti/route.ts`, `src/lib/asilpos/baglanti-ozellikler.ts`; testler `tests/asilpos-baglanti-ozellikler.test.ts`, `tests/kasa-baglanti-ozellikler-db.test.ts` |
| 6d | KASA-24S `z.openingCorrection` | — | — | ✓ okunur (`src/lib/asilpos/day.ts`), Kasa raporu notunda "Düzeltme (AsilPOS): …" (`src/lib/asilpos/gun-sonu.ts` `openingCorrectionNote`), gün görünümünde ve e-postada "Açılış düzeltmesi" (`src/lib/asilpos/gun-ayrinti.ts`); test `tests/kasa-zinciri.test.ts` "açılış nakdi düzeltmesi (kasa KASA-24S, …)" |
| 6e | KT1 gün sonu fotoğrafı eksik notu | — | — | ✓ eksik fotoğraf `asilpos_day_ends.missing` "photo" (`src/lib/asilpos/gun-sonu.ts`), Günden güne'de "Gün sonu fotoğrafı yok" rozeti (`src/app/panel/kasa/cash-history.tsx`), Bugün'de personelin işi, e-postada fotoğraf durumu; testler `tests/asilpos-gun-sonu-tam.test.ts` "Eksikler: … fotoğraf …", "Bugün: AsilPOS gününün raporu fotoğraf bekliyorsa …" |
| 6f | TERİM-1 kasa düğmelerinin yeni adları | — | — | ✓ `src/lib/asilpos/kasa-yollari.ts` `KASA_MENU_DUGMELERI` (yeni ad, parantezde eski kasanın adı); test `tests/gorunen-adlar.test.ts` "kasa yolu sabitleri …". İsteğe bağlı küçük artık (para yok): iki kasa 0.33.x'te olduğundan "eski kasada …" ekleri (Şube › Menünün kaynağı kartı, `src/lib/menu/pos-menu.ts`) ileride sadeleşebilir; sahip istemedikçe sıraya girmez |
| 7 | Nakit planının üç eski Vergi ayarı Ayarlar › Personel'e | — | — | **#408 birleşti, 0.56.0, 6 Ara** ✓ (Ayarlar › Personel bordrosu kartı; kapanmış sürüm 3 aylarının kilidi; Tuzla ve Marina kişileri birlikte) |
| 8 | P6: sabit listeler ekrandan düzenlenebilsin (DEVAM › P6) | orta | medium | Göçlü |
| 9 | AS1-3 asistan işlem dalgası (`docs/planlar/asistan-2.md`) | büyük | high | PEL-3b (**#409, 0.57.0** ✓) ve L9-b ölü yollar (**#406, 0.55.6** ✓) 6 Ara birleşti |
| 10 | ŞUBE-SABİTLE'nin siteye toplu yazımı | orta | high | #392 girdikten sonra (aynı fiyat alanı) |
| 11 | Siteye bağlamada fiyat işleri (a) Tuzla'nın elle fiyatı, (b) kalem bölünmesinde kalan boyun fiyatı, (c) ileri tarihli satırların sessizce silinmesi | — | — | **#410 birleşti, 0.57.1, 6 Ara** ✓ (üç bağımsız inceleme; sahibin 10. ve 11. soru yanıtıyla) |
| 11b | #410'dan kalan küçükler (üçüncü incelemenin notları; canlıda seyrek): N1 bağı kalkan M sonra iki boyuyla başka bir site kalemine bağlanırsa sitenin ileri tarihli M satırı (`source='site'`) kalır, ertesi gün kasada eski planlı fiyat satılabilir (bir sonraki tam çekme siler; birleşme satırları `source='panel'` yazılsın ya da bağ alırken ileri tarihli bütün satırlar silinip önizlemede sayılsın); N3 M'nin adı ya da boyu değişip yeni kaleme çıkıp geri dönünce şube M fiyatı tabana düşer (yeni kalem açılınca M'nin satırları taşınsın); N4 aynı anda silme ve ad değişikliğinde L iki kez çevrilebilir (`deleteProduct` işlem içindeki `delete … returning` değerini kullansın); N2 yalnız metin (sitenin kendi "tabana dön" planı için yersiz "uygulanmayacak" uyarısı). Ayrıca kapsam dışı, ana dalda da var: bağsız iki boylu üründe yalnız bir boyun adı değişince o boy şube üyeliği olmayan yeni kaleme geçip kasa menüsünden düşüyor | küçük–orta | high | **#415 birleşti, 0.58.2, 6 Ara** ✓ (inceleme bulgusu da düzeldi: iki boyun adı önce M değişince L'nin şube fiyatı yeni kaleme yazılır): N1 birleşme satırı `panel` yazılır, bağ alırken ileri tarihli bütün satırlar silinir ve önizlemede sayılır; N2 sitenin aynı anda aynı fiyatlı kendi planı söylenmez; N3 yeni kaleme çıkan boyun şube fiyatları taşınır; N4 silme kalemi ve boyu `delete … returning`'den okur. Testler `tests/marina-bagla-fiyat-db.test.ts` "11b". Kapsam dışı madde (yeni kalemin şube üyeliği) duruyor. **#415 incelemesinin kalan bulgusu #417 ile kapandı (0.58.3, 7 Ara)** ✓. **#417'den kapsam dışı kalan (M'nin fiyatı L yuvasında M sütunundan okunuyordu) #423 ile kapandı (0.60.2, 7 Ara)** ✓. Para; bağımsız inceleme. `src/server/menu/sale-items.ts`, `src/server/actions/products.ts`. Eski bölünmüş tek L'li kalemler için tek seferlik göç sahibin kararında (§5 soru 13) |
| 12 | **Uzaktan'da menüden fiyat düzenleme (sahibin 5 Ara isteği: menüye dokununca fiyat değişsin, kasada en geç 2 dakikada).** P1 panel **#412 birleşti, 0.58.0, 6 Ara** ✓ (Tuzla değişince Marina sabitlenir; "birlikte" yalnız sahip; `oku` yanıtında `takipci` yetenek alanı). K1 kasa **#298 birleşti, kasa 0.34.0, 6 Ara, iki kasada kurulu** ✓: menüde dokun-düzenle (siteye ya da panele bağlı ürün ve yalnız kasadaki ürün), büyük değişiklik uyarısı, Tuzla için iki seçenek, "Kasaya geçti" kanıtı, hızlı komut yolu (kasa 20–30 sn'de bir Uzaktan'a sorar; Uzaktan açıkken komut ~10–25 sn'de kasada), panel yazım süresi 45 sn. **Dalga 2 birleşti (panel #421 0.60.0, kasa #301 0.36.0, 7 Ara)** ✓: Tuzla'da zamanlı fiyat ve bekleyen fiyatı iptal, iki şubeyi tek pencereden, ürün görseli düğmesi, toplu % değişikliği. Not: Marina'da kasada görünen 119 ürün kasada açılmış yerel kopya (siteye bağlı 101'i gizli; İKİZ bekliyor), Tuzla'da 28 yerel ürün: bunların fiyatı yalnız komutla gider | büyük | high | Tasarım ve haritalar oturum scratch'indeydi (kalıcı değil); kasa deposunun `docs/UZAKTAN-YONETIM.md`'si K1 ile güncellendi |
| 12b | **Marina İKİZ-OTO onayı** (yalnız Marina; Tuzla'ya verilmez). Kasa 0.34.1 Marina'da kurulunca Uzaktan › Kasa › Yerel ikizler'de önce "Kuru çalıştır" (sonuçta "gösterilemedi" uyarısı olmamalı), sonra "Gün kapalıyken kendiliğinden uygula › Onay ver"; kasa sonraki gün kapanışında uygular. **Elle "Uygula"ya basılmaz.** Ertesi sabah sonuç okunur, DURUM.md'ye yazılır; sonra notlu satırlar ve KASA-TEMİZ ürün ürün (§3) | küçük | medium | 7 Ara: 27 satır uygulandı ✓. 8 Ara: notlar Uzaktan'dan giderildi, 70 satıra onay verildi ✓; sonuç gün kapanışından sonra okunur. Kalan: L'AF CHOCOLATE, Burger Yiyelim MEDIUM TEA, LOTUS MAGNOLYA fiyatı |
| 13 | Panelde "gelecek hafta vardiya çizelgesi yazılmadı" uyarısı (6 Ara sabah işi): çizelge yazılır ya da uyarının yerinde olup olmadığı okunur | küçük | medium | Veri işi olabilir (sahip/yönetici yazar) |
| 14 | Görünüm: AsilPOS yönetim kiti (0.62.0) | büyük | medium | #427 birleşti (7 Ara 21:43); uygulama kipi #428 birleşti (22:07, 0.63.0); grafikler ve profil kartı #431 birleşti (8 Ara 01:12, 0.64.0). Kalan küçükler (sırası gelince): sayfa kodunda elle yazılmış ~430 köşe sınıfı (`rounded-lg/xl/2xl`; iç karolar, satırlar, fotoğraflar) kite tek tek bakılmadı, ortak bileşenler ve kabuk kitte; aynı görünümde iki ana düğme 39 ekranda Playwright ile sayıldı ve düzeldi (TASARIM.md §1 kuralı); uzun sayfalarda ayrı bölümlerin kendi kaydı (Ayarlar, Kasa'nın şube kartları, Tutarlılık) bilerek birer ana düğme; Gelir-gider'in telefondaki ay çubukları 23 px genişlikte (12 ay 343 px'e sığsın diye, 24'ün 1 px altı) |
| son | L9-d büyük dosyaları bölme (`engine.ts`, `schema.ts`) | büyük | medium | En sona; çakışma çok |

**Sahibin yanıtını bekleyen işler** (soru §5 › Sahibe sorular): MK4-b2 → b3 → b4 (ModPOS tablolarının kopyası; ön adım taze tam
yedek ve yerelde geri yükleme provası, göç önce `lm_yedek_prova`'da); L12 aşama 2 (daraltma göçü, sonra kasada `pos-env` yeni
ada; koşullar: iki kasa 0.33.x ✓, aşama 1 ✓; Vercel'de `ASILPOS_*` adlarına ajan yalnız ad olarak bakabilir; plan
`docs/planlar/L12-DARALTMA.md`; aşama 2'ye dek `pos_source` üzerinde SQL süzmesi yazılmaz); G2 kurulum kodlarının iptali (ajanca
çalıştırılamadı: Vercel'deki veritabanı değişkenleri Sensitive; kodlar 14 günde kendiliğinden düşer, en geç ~18 Aralık); eski
bölünmüş tek L'li ürünlerin bir kerelik çevrimi (soru 13; önce etkilenen ürünlerin salt okunur sayımı).

**İzleme:** tarama birleştirme testi ara sıra düşüyor (kök neden bilinmiyor); düşerse #379'un tanı çıktısı okunur. Boşta
süre sınırı depoda testle değil deneyle doğrulandı. Canlıdaki stok dönemi durumu okunamadı (konsol hesabının panele girişi yok).

**Okumalar (5 Ara 23:40, ana oturum, salt okur; sonuçlar §1'de):** kasa sürümleri ve gün sonları iki şubede ayrı ayrı okundu;
Hata kaydı "güvenlik politikası uygulanabilir" dedi, `CSP_ENFORCE=1` sahibin yetkisiyle girildi ve 6 Ara'da doğrulandı. **Sıradaki
okumalar:** kasa 0.36.0'ın iki kasada kurulumu (Uzaktan › Merkez; akşam ve sabah birer kez, yoklama yok); Marina İKİZ-OTO
(#12b); sonra notlu satırlar ve KASA-TEMİZ ürün ürün; GEÇİŞ ölçütü (c) ürünsüz POS satırı ≈ 0 (hiç ölçülmedi); ModPOS ürünleri ay ay ve Tuzla geçmiş
cirosu (Uzaktan › Raporlar).

**Ön koşul bekleyenler:**

| İş | Bekliyor |
| --- | --- |
| **GEÇİŞ Marina** ("Menüyü tamamen panelden al", yalnız Marina; geri alma "Menüyü yine siteden al") | Marina fiyat düzeltmesi ✓ (#392, 0.54.1). Beş ölçüt: (a) "Yalnız sitede" 0 ✓, (b) "Şubesiz" 0 ✓, (e) fiyat iki kasada ≤ 5 dk ✓ (4 Ara 17:4x); (d) ikiz engeli yok: Marina İKİZ-OTO uygulandı ✓ (27 satır), kalan 72 notlu satır + 16 Kenya kopyası kararı (şube sayfası "99 engel"); (c) ölçülecek |
| GEÇİŞ Tuzla | Marina panelde 1–2 gün sorunsuz; P5-Ş1-b tamam (0.50.0) |
| Ş-E5 (uygulamada şube ayrımı), S7 / Ş-E12 (Marina'da online sipariş) | İki GEÇİŞ'ten sonra; mobilde şube menülü mağaza derlemesi sahibin hesabından |
| B1 bağlantısız akışlar envanteri (`docs/planlar/baglantisiz-akislar.md`, yazılacak) | GEÇİŞ Marina'dan sonra |
| ST1-6 6-4 … 6-6, ST1-6b (Tahmini stok ve Kaçak raporu defterden), ST1-8 ara sayım | Aralık 2026 sonu sayımı (6-3b ✓ #398) |
| DS-4/5 (franchise "Şube sahibi"), DS-6 (Uzaktan üyesine şube kapsamı), DS-8 … DS-13, KS1 kodu (`docs/planlar/ks1-sube-sihirbazi.md`) | İlk kiracı ya da franchise belli olunca; KS1'in 9 sorusu ve DS1 soruları (§5) |
| P8 fotoğraf okuma doğruluğu; P8 → K6 ve L11 (ürün görselleri, Cloudflare R2) | Sahibin Z ve fiş fotoğrafları; R2 kovası ve anahtarı (§5) |
| KEL-2b/3 (kasa asistanının sesli kısmı) | `lafpos`'ta `ELEVENLABS_API_KEY` (§5) |
| MK3 (ModPOS tablolarını silme) | MK4-b bitip bir hafta sorunsuz + yedek ve geri yükleme provası + sahibin o anki açık "evet"i |

**Küçük artıklar:**
- **Paraşüt kapalı ay boşlukları #418, #419 ve #423 ile kapandı** ✓. Küçük iz: başı silinmiş eski söz notta kesik kalır,
  yeni söz arkasına eklenir (yalnız metin).
- **Şirket kartı kalanları #425 ile kapandı** ✓. Kalan: kasa kart harcaması yokken alanı hiç göndermiyor; kasada günün tek
  kart harcaması silinirse panel o kaydı kaldırmaz (kasada alan bir kez gönderildiyse sonra `[]` gönderilmeli; kasa işi,
  küçük). Kategorisiz harcama Aylık harcamalar'da ayrıca uyarılmıyor (gün görünümü, e-posta, işlem geçmişinde var).
- **Ürün görseli (#424, kasa #302):** kalan: fotoğraf yükleme için Cloudflare R2 kovası ve anahtarı sahipte (gelince panele
  `URUN_GORSEL_S3_*` değişkenleri ve yükleme ekranı); sitede R2'ye (`pub-….r2.dev`) taşınmış fotoğraflar laffogato.net
  kökünde olmadığı için kasaya gitmez (bugün de gitmiyordu); kasa 0.37.0'ı kurmadan önce panelin gönderdiği görsel,
  şubede menü değişmezse (304) sonraki menü değişikliğine kadar görünmez; kasada "Ürün kartlarında görsel" ayarı kapalıysa
  görünmez. Raporlar'da ayın 1'i Pazartesi olan haftada "Bu hafta" kıyası önceki ayla yapılır (patron panelinden farklı
  görünür; ürün kararı).
- **Başlanmadı:** P6 ve ŞUBE-SABİTLE'nin siteye toplu yazımı (§4 #10); temiz bir oturumda ele alınması önerilir. AS1–3 yapılmadı.
- `src/lib/asilpos/eski-adlar.ts:142` yorumu hesap sözleşmesinin "eski adla kaldığını" söylüyor; belge yeni ada geçti. Bir
  sonraki kod PR'ında düzeltilir.
- Hobby döneminden kalan anmalar (plan artık Pro; davranışı anlattıkları için dokunulmadı, Pro'da sınırın gevşeyip gevşemediği
  doğrulanmadı): `docs/DEPLOY.md:81` (26 Ekim dağıtım sınırı olayı) ve `:784` ("Hobby esnek"), `docs/BILDIRIMLER.md:161` ve
  `:426`, `docs/HAFTALIK-OZET.md:17`, `docs/KONTROL-LISTELERI.md:274`, `docs/PARASUT.md:986`; `docs/planlar/` altındaki eski
  plan ve denetim belgeleri (BRIEF2, CRITIQUE2, HIZ-OLCUMU, fotograf, haftalik, k5-p7-tasarim, mcp, modpos-api, ops, siparis,
  denetim-2026-10-26) tarihsel kayıt olarak kaldı.

## 5. Sahipte

**Gider denetiminden sorular (9 Ara gece; tutar değiştirilmedi, yalnız soruldu)**
- Kira stopajı Temmuz–Kasım Gelir-gider'de 25.000 ₺, Aralık'ta 20.000 ₺ (resmi 100.000 brütün %20'si; sabit giderin notu ve
  testler 20.000 diyor). Geçmiş aylardaki 25.000 doğru mu (net 100.000'in brüte çevrilmiş hâli)? Yanlışsa 5 ayda 25.000 ₺ fazla.
- "İnternet / telefon / diğer" Temmuz–Kasım 1.600 ₺, Aralık'tan 0 ("DOLDURUN"). Gider bitti mi?
- Eylül'de influencer iki yoldan sayılıyor olabilir: sabit "Influencer" hücresine 35.000 ₺ elle yazılı (kalem Ağustos'ta
  bitmiş) ve Aylık harcamalar'da Influencer 42.000 ₺. İkisi ayrı ödeme mi?
- VIA PERAKENDE 150.000 ₺ "16.12.2026–15.03.2027 STAND KİRA BEDELİ" faturası Tuzla'ya bağlı; Viaport Marina'nınki mi, yeni
  bir stand mı? (Kira & AVM Gelir-gider'e girmez; şubesi Faturalar ve ödemeler görünümünü etkiler.)
- Instagram reklamı ve Influencer Kasım ve Aralık için girilmedi; su faturası Kasım için girilmedi.
- Gecikmiş 4 ödeme (24.507 ₺; en büyüğü AEM Lojistik 16.764 ₺).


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
8. Marina'daki 16 yerel Kenya kopyası satıştan kalksın mı (öneri: evet). İkiz düzeltmesinin sonucu #12b'den sonra okunur.
9. Kasada gözünüze batan somut bir tasarım kusuru var mı? Varsa gösterin, düzeltilir.
10. (8 Ara, #433) Şunlar kaldırılsın mı? Kullanılmayan kıyas kartı (`kiyas-card.tsx`), kör sayım kartı (geçiş öncesi için),
    `/panel/sube-ekleme` yönlendirmesi, Ayarlar'daki geriye dönük şube atama kartı, Yardım'daki `ModposOnly` düzeneği,
    "modpos-baglanti" satış kaynağı türü, Satışlar'da eski aylar için "Satır ekle", Fiyatlar metninin karma/eski kasa
    sürümleri, Yardım'daki ÖKC geliştirici metni. Ayrıca Ayarlar'da Tuzla'nın kasa programı ve geçiş günü AsilPOS mu
    (öyleyse eski kasa bölümleri zaten gizlenir)?
10. Bir ürün siteye bağlanınca Marina kendi fiyatında kalır, Tuzla sitedeki fiyatı alır. Sitedeki fiyat ile paneldeki ana fiyat
    farklıysa iki şube ayrışır (örnek: Tuzla 100, Marina 95). İstenen bu mu? **Yanıtlandı: öneri kabul** (#410'da uygulandı).
11. Marina'nın bir boyda kendi fiyatı varsa, ürün bağlanınca öbür boyu da o günkü fiyatında sabitlenir ve artık Tuzla'yı
    izlemez. İstenen bu mu? **Yanıtlandı: öneri kabul** (#410'da uygulandı).
12. ~~Paraşüt'te kapalı bir aydaki fatura sonradan değişirse (tutar, tarih, satır) o ayın rakamı kendiliğinden değişiyor; şu an
    yalnız uyarı çıkıyor. Kapalı aydaki fatura değişikliği kilitlensin ve onaya mı düşsün?~~ **Yanıtlandı: kilitlenir, onaya
    düşer** (#411, 0.57.2, 6 Ara birleşti).
13. Siteye bağlamada kalem bölünmesi düzeltmesinden (#410) önce bölünmüş, panelde tek L'si kalmış ürünlerde L hâlâ eski M'nin
    şube fiyatından satıyor olabilir (örnek: Marina'da L 140 yerine 120 ₺). Bu ürünler bir kerelik taranıp L'nin kendi fiyatına
    çevrilsin mi? Çevrilirse canlıdaki L fiyatları değişir; önce etkilenen ürün listesi gösterilir. (Öneri: evet, listeyi görüp.)

**ACİL, güvenlik**
- **Üç depo herkese açık:** `lafmaliyet`, `lafpos`, `laffogato` PUBLIC (`lafmobil` gizli). **Sahip kararı (5 Ara 23:43): şimdilik
  açık kalır** (gizlenince GitHub Actions dakikaları paralı olur: ayda brüt ~500–1050 $, dahil 300 $). Main için koruma kuralları
  ayrıca.
- **Sızmış anahtarları döndürmek (sahipte):** Anthropic ve Geliver; depo sırrı `ANTHROPIC_API_KEY` (PR incelemesi işi çalışmıyor, engel değil).
- **İki adımlı doğrulama (sahipte):** asıl yönetici hesabında; Vercel'de `ADMIN_2FA_REQUIRED=1`. G2 (soru 4):
  `scripts/g2-kurulum-kodu-iptal.ts`, onaysız koşmaz.

**Anahtar ve hesap**
- `lafpos` › Production'a `ELEVENLABS_API_KEY` (sahipte) (paneldekiyle aynı; "Sensitive" değil) ve o anahtara "Pronunciation Dictionaries" yazma izni.
- Claude in Chrome'u yeni hesapla bağlamak (durum e-postası).
- Cloudflare R2 kovası ve anahtarı (P8/K6). (`CSP_ENFORCE=1` 5 Ara 23:40'ta girildi, 6 Ara'da doğrulandı.)
- Yemeksepeti (NextGen) bilgileri `lafpos`'a; Migros Yemek API başvurusu; Pavo UniCloud; Getir/Yemeksepeti canlı deneme.
- Hesaplar: Neon kotası, UptimeRobot, Coolify taşıma, Resend, Supabase,
  Sentry, mağaza işleri; Gafdigi'deki ModPOS API anahtarının iptali. Kasa: kod imzası sertifikası; şube başına kafe anahtarı; Merkez TOTP.

**Kararlar (hepsinin önerisi var; işi durdurmaz)**
- Kenya ürünleri QR menüde ve uygulamada olsun mu.
- Fiyatlar: Java House Cinnamon Cookies 150 mi 169 mu (Marina satırı 169); FİYAT-ONAY paketi (Lotus Magnolya Marina, Crunchy
  Granola, Cinnamon Cookies, Kış Çayı, Protein Shake L 270 ₺).
- Nakit planında yemek kartı komisyonu kesintiyle mi faturayla mı (şimdi %6 kesinti; "faturayla" → `MEAL_CARD_CUT=0`).
- İptal ve ikram eden kişi AsilPOS'tan panele gitsin mi. Kasa: işletme logosu alanı; harcama ve teslim panele anında mı.
- Sadeleştirme: az kullanılan ekranların gizlenmesi (önce kullanım ölçülür); mal siparişi canlıda kullanılıyor mu; sitedeki
  `earsiv-oauth` dalı silinsin mi (panelde main'e girmiş 307 uzak dal 5 Ara 23:39'da silindi, 421 → 144).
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
