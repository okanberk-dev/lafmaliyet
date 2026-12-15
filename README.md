AsilPOS (26 Kasım 2026'ya kadar adı LafPOS)

# L'Affogato — Maliyet & Kârlılık Paneli

L'Affogato'nun maliyet, kârlılık ve işletme yönetim paneli: reçete maliyeti, satış ve kârlılık, gelir-gider, stok
sayımı, faturalar ve tedarikçiler, kasa raporu ve nakit planı tek veritabanında. Panel ilk kurulumda eski bir hesap
tablosunun verisiyle başladı (tohum verisi); hesaplama motorunun her rakamı o verinin değerleriyle otomatik testlerde
doğrulanır. Ayrıca: ay bazlı çalışma, POS eşleştirme hafızası, fiyat geçmişi, uyarılar, menü mühendisliği,
senaryo simülatörü, biçimli dışa aktarım (.xlsx çalışma kitabı ve CSV, [docs/YEDEK.md](docs/YEDEK.md) § 12), QR menü, aylık harcamalar, Paraşüt'ten her sabah otomatik fatura eşitlemesi
([docs/PARASUT.md](docs/PARASUT.md)), tedarikçilerin bilgileri (unvan, IBAN, iletişim), borç ve ödeme takibi, Paraşüt'ten geçmiş faturaları, ödeme talebi
([docs/TEDARIKCILER.md](docs/TEDARIKCILER.md)), ödemeler ve hatırlatıcılar ile sabah e-postası
([docs/BILDIRIMLER.md](docs/BILDIRIMLER.md)), yöneticilere pazartesi haftalık özet ([docs/HAFTALIK-OZET.md](docs/HAFTALIK-OZET.md)), 6 haftalık nakit planı ([docs/NAKIT-PLANI.md](docs/NAKIT-PLANI.md)),
hammadde zamlarının ayda kaç lira kâr götürdüğü, laffogato.net'e bağlı karaoke sayacı ve rezervasyon zili
([docs/KARAOKE.md](docs/KARAOKE.md)), laffogato.net menüsüne bağlı ürünlerde iki yönlü fiyat ve Satışta / Tükendi
eşitlemesi ([docs/SITE-MENU.md](docs/SITE-MENU.md); siteyle bütün bağlantıların kısa haritası ve çakışma kuralları
[docs/SENKRON.md](docs/SENKRON.md)), menü fiyatlarının toplu değişikliği, kasada (eski kasa; AsilPOS'a geçiş gününden
itibaren yalnız siteye bağlı olmayan ürünler) elle değişecek fiyatların listesi ve satış fiyatı geçmişi
([docs/FIYATLAR.md](docs/FIYATLAR.md)), kendi Siparişler ekranına düşen
uygulama siparişleri ve masa çağrıları ("Garson çağır"), sipariş zili ve
tek dokunuşla aşama: Hazır, Masaya götürüldü, Teslim edildi ([docs/SITE-SIPARIS.md](docs/SITE-SIPARIS.md)), sitenin
online satışlarının kâr-zarara, tüketime ve kasa raporuna girmesi ([docs/SITE-SATIS.md](docs/SITE-SATIS.md)),
personelin reçete değişikliği önerip yöneticinin önce / sonra farkıyla onayladığı akış, herkesin kendi
hatırlatıcıları, e-posta ve WhatsApp'la giden gün sonu kasa raporu ([docs/KASA-RAPORU.md](docs/KASA-RAPORU.md)),
stok farkını açıklayan zayi / ikram kaydı ([docs/ZAYI-IKRAM.md](docs/ZAYI-IKRAM.md)), günün işlerini rol rol tek
ekranda toplayan Bugün ([docs/BUGUN.md](docs/BUGUN.md)), Claude uygulamasından panele salt okunur soru
([docs/CLAUDE-BAGLANTISI.md](docs/CLAUDE-BAGLANTISI.md)) ve her sayfanın sağ altında yöneticiye panelin verisine bakan
asistan ([docs/ASISTAN.md](docs/ASISTAN.md)).

- **Adres:** https://ladmin.laffogato.net (kafenin sitesi laffogato.net ayrı projede kalır)
- **Frontend:** Next.js 16 (App Router, Cache Components), React 19, Tailwind CSS 4, Recharts, Motion
- **Arayüz:** [AkmanOS](https://akmanos.com) bileşen kütüphanesinin açık teması (`src/components/akmanos/`), L'Af logosu
  laffogato deposundan. Tasarım kuralları [docs/TASARIM.md](docs/TASARIM.md)
- **Backend:** Next.js Server Actions + Route Handlers (Vercel Functions), Postgres (Neon), Drizzle ORM
- **Oturum:** imzalı JWT çerezi (jose) ve scrypt parola özeti. Roller: yönetici, müdür ve personel (muhasebeci 4 Aralık 2026'da kaldırıldı)
  (**Ayarlar › Kullanıcılar & roller**; [docs/ROLLER.md](docs/ROLLER.md)). İki adımlı doğrulama (TOTP,
  Google/Microsoft Authenticator) ve kurtarma kodları (**Hesabım**): herkeste isteğe bağlı (`ADMIN_2FA_REQUIRED=1`
  yönetici ve müdür hesaplarında zorunlu yapar: kurmamış kişi girişten sonra kurulum ekranına gider;
  personelde her zaman isteğe bağlı); bu iki rolün yeni bir cihazdan girişi e-posta ve zille bildirilir
  ([docs/DEPLOY.md](docs/DEPLOY.md) › 6a); 5 hatalı denemede 15 dakika kilit; parola, rol ya da erişim değişince eski oturumlar kapanır;
  yönetici hesaplarını etkileyen işlemler (yönetici ekleme ya da yapma, bir yöneticinin parolası, e-postası, iki
  adımlısı, bağlantısı, pasif yapma, silme) işlemi yapanın kendi parolasıyla onaylanır
- **Gizlilik:** arama motorlarında görünmez (her yanıtta `X-Robots-Tag: noindex`, sayfalarda `noindex`; `robots.txt` taramayı açık bırakır ki Google noindex'i görsün), güvenlik
  başlıkları `next.config.ts`'te; `lafmaliyet.vercel.app` panelin tek adresine (`ladmin.laffogato.net`) yönlenir

İlk kurulumun prompt'u, görev planı, eski tablonun analizi ve bulunan tutarsızlıklar (tarihî belge) [docs/PROMPT-VE-PLAN.md](docs/PROMPT-VE-PLAN.md)
dosyasında. Vercel kurulumu için [docs/DEPLOY.md](docs/DEPLOY.md).

## Ekranlar

| Ekran | Adres |
|-------|-------|
| Genel bakış (reçeteye göre net satış, brüt kâr ve net kâr eski kasa + laffogato.net online; başabaş online brüt kârı düşer; süren ayda kısa satış listesi kendi günleriyle; üstte Kıyas kartı: son kapanmış günün cirosu önceki gün, geçen hafta ve geçen ay ile, hafta / ay başından ve son 7 gün toplamları, seçili şubeyle, yalnız yönetici, [docs/KIYAS.md](docs/KIYAS.md); Kenya şubesinde şilinle ve sade: KDV hariç rakamlar, kâr ve Türkiye'ye özgü kartlar yok, [docs/PARA-BICIMI.md](docs/PARA-BICIMI.md#dönüşen-ekranlar)) | `/panel` |
| Bugün: günün işleri ve durumu (dünkü / bugünkü kasa raporu, açılış ve kapanış listeleri, zayi / ikram, ay sonu sayımı; yöneticiye günlük işlerin sorunları, dünkü eksik ya da sorunlu kontrol listeleri, ödemeler, geciken hakedişler, fatura kontrolü, ürün bağlantıları, fiyatı girilmemiş hammaddeler, onaylar (reçete önerileri ve personel istekleri), fiyat onayları, hammadde zammı, kasada değişecek fiyatlar; kasa farkı, açılış ↔ devir ve ertesi gün düzeltme), Hatırlatıcılarım (tamamlandı), Yaklaşan ödemeler (yönetici), Satış tahmini (yönetici: bugünün tahmini, kaç kişi, kaç tatlı, 7 gün), Bugün kafede (personelde önce bugünün yoğunluğu ve tatlı sayısı; karaoke, uygulama siparişleri (Siparişler'e götürür); tutar yok). Personel girişte burada açılır ([docs/BUGUN.md](docs/BUGUN.md)) | `/panel/bugun` |
| Ürünler, reçete kartı (Hammadde zamları: önerilen fiyat ve zammın ayda kaç lira kâr götürdüğü; Reçete geçmişi: reçeteyi değiştiren her kayıt, kim, ne zaman, nereden, dokununca önce / sonra farkı, [docs/DONEM-KAPANISI.md](docs/DONEM-KAPANISI.md) § 5) | `/panel/urunler`, `/panel/urunler/[id]` |
| Site menüsü: ürünleri laffogato.net menüsündeki kalemlere bağlama (öneriler), bağlantının durumu, Siteyle eşitle ([docs/SITE-MENU.md](docs/SITE-MENU.md)) | `/panel/urunler/site` |
| Fiyatlar: toplu değiştir (yüzde, tutar ya da önerilen fiyat; önizleme ve aylık etki), kasaya (eski kasa) işle (AsilPOS'a geçiş gününden itibaren siteye bağlı ürünlerin fiyatını AsilPOS siteden alır, liste yalnız bağlı olmayanlar için), fiyat geçmişi ve toplu değişikliği geri alma ([docs/FIYATLAR.md](docs/FIYATLAR.md)) | `/panel/urunler/fiyatlar` |
| Hammaddeler: onay bekleyen fiyatlar (Paraşüt faturasında %40'tan büyük değişim onaylanınca uygulanır; çarpan önerisi kanıttan: kalemin adındaki paket boyu ya da Claude Haiku'nun okuduğu fatura, [docs/FATURA-OKUMA.md](docs/FATURA-OKUMA.md)), tedarikçilere göre fiyat ([docs/PARASUT.md](docs/PARASUT.md) 5b, 5c) | `/panel/hammaddeler` |
| Reçete defteri (barista; personel değişiklik ya da reçetesiyle yeni ürün önerir, yönetici onaylayınca uygulanır; yeni üründe boy başına satış fiyatı yazabilir, listede olmayan malzemeyi formdan çıkmadan ekler) | `/panel/receteler` |
| Onaylar (yönetici; menüde Bugün'ün altında): personelin onaya giden istekleri bölüm bölüm (kasa: düzeltme ve silme, geç rapor, kasadan çıkan, fotoğraf kaldırma, kapalı gün; geç zayi / ikram ve zayi silme), yönetici yalnız ekranda gördüğü sürümü onaylar, kimse kendi isteğini onaylayamaz, son 30 günün kararları ([docs/ONAYLAR.md](docs/ONAYLAR.md)); reçete önerileri: önce / sonra farkı, maliyet etkisi, onayla ya da gerekçeyle reddet; yeni ürün önerisinde satır maliyeti, tahmini fiyatlı malzeme işareti (değişiklik önerisinde de not), personelin önerdiği fiyatla dolu gelen satış fiyatı ve canlı kâr marjı, "Onayla ve ürünü ekle" | `/panel/onaylar` |
| Siparişler (barın ekranı): laffogato.net'ten ödenmiş uygulama siparişleri (masa ve gel-al'da müşterinin notu), sipariş zili ve tek dokunuşla aşama (sitenin aşama ucuna gider; iade ve iptal sitede, başlıkta "laffogato.net'te aç"), masa çağrıları ("Garson çağır": garson, su, peçete; ayrı zil, tek dokunuşla Gördüm), Tükenenler (biten ürünü Tükendi yapmak ve Satışa aç; yönetici "Kapalı tut"; 22 Kasım 2026'da Karaoke ekranından buraya taşındı), menüde açık sayısı ([docs/SITE-SIPARIS.md](docs/SITE-SIPARIS.md)) | `/panel/siparisler` |
| Karaoke (barın ekranı): açık uygulama siparişlerinin tek satırı (Siparişler'e git), oda sayacı (rezervasyon saatinde kendiliğinden başlar; karaoke uyarıları iki rolde varsayılan açık, kapalı cihazda ekran söyler), yeni rezervasyon zili, süre dolunca alarm, sitedeki rezervasyonla ya da kapatılan saatle çakışma uyarısı, **Elle ekle**: telefonla / kasada gelen rezervasyon ya da saati kapatma laffogato.net'in takvimine yazılır, sitede, uygulamada ve kasada hemen dolu görünür (personel kendi eklediğini ilk 10 dakikada kaldırır; kapatılan saat rezervasyon, ciro ve doluluk sayılmaz), **karaoke e-postaları**: e-posta yazılan elle rezervasyona bir gün kala misafire hatırlatma (adres yalnız e-posta gidene kadar şifreli durur), rezervasyon günü sabah ve 3 saat kala vardiyadaki personele e-posta (ödemesi alınmamış rezervasyon kırmızıyla: ücret misafir odaya girmeden önce kasada alınır); yöneticiye ay özeti, doluluk haritası ve bağlantı durumu ([docs/KARAOKE.md](docs/KARAOKE.md)) | `/panel/karaoke` |
| Karaoke doluluğu (yönetici): gün × saat ısı haritası, doluluk %, saat başına gelir, uzatma oranı, son dakika iptal, kaç gün önceden; son 4 / 12 hafta ya da ay; ay ay karşılaştırma; oda saatleri ve geçmişi siteden alma (ad ve not olmadan) ([docs/KARAOKE.md](docs/KARAOKE.md)) | `/panel/karaoke/doluluk` |
| Vardiya ayarlama: haftalık vardiya planı (Pazartesi–Pazar, şube şube). Yönetici kişi × gün kutularına yazar ("10-18", "18-02 bar", "izin"; kutudan çıkınca biçimlenir, okunamayan kutu kaydı kapatır), Kaydet bütün haftayı yazar, plan sonradan aynı ekranda düzenlenir; **PDF'i kendiliğinden hazır** (A4 yatay, her açılışta kaydedilen plandan çizilir); **Yazarak doldur**: hafta düz cümleyle yazılır ("Ayşe hafta içi sabahçı, Zeynep Salı izinli"), Claude kutuları taslak olarak doldurur, plan Kaydet'le yazılır; Geçen haftayı kopyala, hesabı olmayan çalışanı adıyla ekleme, haftalık saat ve gün gün çalışan sayısı; telefonda gün gün yazılır. Personel planı ve kendi haftasını görür, PDF'ini alır (yazamaz). Bugün'de "Vardiyada: …" satırı; karaoke personel e-postaları o gün vardiyada olanlara gider; vardiyası değişen kişiye bildirim (yoksa e-posta), gelecek haftanın planı Perşembe akşamına kadar yazılmadıysa yöneticiye zil ve bildirim ([docs/VARDIYA.md](docs/VARDIYA.md)) | `/panel/vardiya`, `/api/vardiya/pdf` |
| Hatırlatıcılarım (herkesin kendi hatırlatıcıları; saatinde uyarı, tekrar, erteleme) | `/panel/hatirlaticilarim` |
| Personele açılanlar (dalga 10, [docs/planlar/personel-yetki.md](docs/planlar/personel-yetki.md)): Kasadaki fiyatlar (eski kasada değişecek satış fiyatları, tek tek işaret, 30 dakika geri alma), personelin Yardım'ı (Özel günler 4 Aralık 2026'da kaldırıldı; kapalı günler Kasa raporu'nda); Siparişler ekranında biten ürünü sitede, uygulamada ve QR menüde onaysız "Tükendi" yapmak ve "Satışa aç" (M ve L birlikte, yöneticinin kapattığını açamaz; [docs/SITE-MENU.md](docs/SITE-MENU.md) › Personel: Tükendi / Satışa aç); önemli düzeltmeler isteğe döner ve Onaylar'a düşer ([docs/ONAYLAR.md](docs/ONAYLAR.md)) | `/panel/kasa/fiyatlar`, `/panel/yardim/personel`, `/panel/siparisler#tukenenler` |
| Kasa raporu: her akşam Z raporu ve kasa, eksik / fazla, e-posta ve WhatsApp, günün online satışı (bilgi, kasadan geçmez); eski kasa ve banka POS (yazarkasa, mali) Z raporu ayrı; banka POS Z'si oran oran KDV ile, kendi içinde ve eski kasayla karşılaştırılır (toplam ve nakit farkı, kümülatif yalnız yöneticide; [docs/YAZARKASA-Z.md](docs/YAZARKASA-Z.md)); eski kasa Z'si, banka POS Z'si ve kasadan çıkan fişler fotoğraftan okunur (onaylayınca kaydedilir; banka POS Z'sinin rakamları canlı değerlendirmeye kadar yalnız öneri, [docs/FOTOGRAF.md](docs/FOTOGRAF.md)); açılış ↔ önceki devir denetimi, kasayı sayan, düzeltme geçmişi; yöneticiye günden güne; ayın açık günü, POS cirosu, indirimi, ödenmezi ve kartlı oranı (boş bırakılırsa) kasa raporlarından; **ödenmez / ikram ciroya girmez** (Z toplamının içindeyse düşülür, ciro eski kasanın Patron › Ciro rakamıyla aynı kalır) ([docs/KASA-RAPORU.md](docs/KASA-RAPORU.md)) | `/panel/kasa` |
| Kontrol listeleri: fotoğraflı açılış ve kapanış listeleri (tamam / sorun var, fotoğraf, sıcaklık aralığı, kısa not; gün 05:00'te döner, sonradan doldurulmaz), Bugün'de satır, zilde ve sabah e-postasında; yöneticiye geçmiş (kim, ne zaman, eksik, aralık dışı, fotoğraf; fotoğraflar 60 gün), denetime hazır **aylık PDF** (ay ve şube seçilir; gün gün madde madde yanıt, işaretleyen, saat, fotoğraf, eksik günler) ve liste düzenleme ([docs/KONTROL-LISTELERI.md](docs/KONTROL-LISTELERI.md)) | `/panel/kontrol`, `/panel/kontrol/[id]`, `/panel/kontrol/gecmis`, `/panel/kontrol/duzenle`, `/api/kontrol/foto` (fotoğraflı madde), `/api/kontrol/pdf` (aylık PDF) |
| Zayi & ikram: atılan ve ödenmeden verilen ürün / malzeme; tutarlılık ve kasa raporuna bağlı ([docs/ZAYI-IKRAM.md](docs/ZAYI-IKRAM.md)) | `/panel/zayi` |
| Satışlar (eski kasa ürün listesi artık yüklenmez, yüklenmiş aylar salt okunur durur: MK4-c; AsilPOS'a geçiş gününden itibaren AsilPOS'un ürün satışları ay toplamı olarak, salt okunur, eşleşmeyen adlar buradan bağlanır; geçiş ayında eski kasa ürün listesi geçiş gününden önceki günler için, [docs/ASILPOS.md](docs/ASILPOS.md) › Günlük satış; Kenya şubesinde şilinle ve sade: KDV hariç rakamlar, kâr ve Türkiye'ye özgü kartlar yok, [docs/PARA-BICIMI.md](docs/PARA-BICIMI.md#dönüşen-ekranlar)) | `/panel/satislar` |
| Faturalar (Paraşüt'ten her sabah gelir; karaoke box ve Alp Koç kafe dışı, toplama girmez) | `/panel/faturalar` |
| Tedarikçiler: bilgiler (unvan, vergi no, IBAN, iletişim, vade), kalan borç, ödendi / talep edildi işareti, ödeme talebi, düzenle / sil (faturalıysa listeden kaldır), Paraşüt'ten geçmiş faturalar, vergi noyla eşleşme (farklı adla gelen aynı firma tek tedarikçi) ([docs/TEDARIKCILER.md](docs/TEDARIKCILER.md)) | `/panel/tedarikciler`, `/panel/tedarikciler/[cari]` |
| Komisyon & hakediş (yönetici): yemek kartı ve platformların ay ay gerçek oranı, faturadaki ücretler kalem kalem (%6 sınırı, komisyon dışı ücret, erken ödeme; platformda sipariş / ödeme altyapısı ücreti, reklam), satış Z'den (ayda tek kanal) ya da kanalın ekstresinden (elle), hakediş beklenen / son gün / geldi işareti (banka bağlı değil); zil, Bugün ve sabah e-postası ([docs/KOMISYON.md](docs/KOMISYON.md)) | `/panel/komisyonlar` |
| Gelir-gider (laffogato.net online satışları: ayrı, KDV hariç gelir satırları ve toplam ciro; her gün bu ay ve önceki iki ay çekilir (geç iadeler), Siteden yenile; kasada ödenen uygulama siparişi ve iadesi bekleyen karaoke bilgi olarak, [docs/SITE-SATIS.md](docs/SITE-SATIS.md); Kenya şubesinde şilinle ve sade: KDV hariç rakamlar, kâr ve Türkiye'ye özgü kartlar yok, [docs/PARA-BICIMI.md](docs/PARA-BICIMI.md#dönüşen-ekranlar)) | `/panel/gelir-gider` |
| Vergi bölümü 27 Kasım 2026'da kaldırıldı (vergiyi muhasebeci yürütüyor; veriler silinmedi): eski adresler Genel bakış'a kısa notla yönlenir ([docs/arsiv/VERGI.md](docs/arsiv/VERGI.md)) | `/panel/vergi` → `/panel?kaldirildi=vergi` |
| Giderler & maaşlar (beş sekme: Sabit giderler, Aylık harcamalar, Maaşlar, Belgeler, Avanslar); kasadan çıkan fişler Aylık harcamalar'a fotoğrafıyla yazılır. Personel belgeleri: hijyen eğitimi, sağlık raporu, SGK ve öteki belgeler geçerlilik bitişi ve dosyasıyla (özel depo), bitişe 30 gün kala ve bitince zilde ve sabah e-postasında; Personel avansları: verilen, maaştan düşülen, kişi başı kalan ve bu ay ele geçecek (avans gider değildir) ([docs/PERSONEL-BELGE.md](docs/PERSONEL-BELGE.md)) | `/panel/giderler`, `/panel/harcamalar`, `/panel/personel`, `/panel/personel/belgeler`, `/panel/personel/avans`, `/api/personel/belge/[id]` |
| Ödemeler & hatırlatıcılar (Son ödenenler: 30 gün içinde geri alma; e-posta bildirimleri ve pazartesi haftalık özet) | `/panel/hatirlaticilar` |
| Nakit planı: önümüzdeki 6 hafta gelen, ödenecek, kalan; en sıkışık gün (vergi tahmini yok; vergi ödemeleri Ödemeler'e tutarıyla yazılınca girer) ([docs/NAKIT-PLANI.md](docs/NAKIT-PLANI.md)) | `/panel/hatirlaticilar/nakit` |
| Mutabakat bölümü 28 Kasım 2026'da kaldırıldı (sahibin isteği; yüklenen ekstreler silinmedi, 90 günlük saklama süresi işler; Nakit planı, Ödemeler ve Gelir-gider aynı): eski adresler Gelir-gider'e kısa notla yönlenir ([docs/arsiv/MUTABAKAT.md](docs/arsiv/MUTABAKAT.md)) | `/panel/mutabakat` → `/panel/gelir-gider?kaldirildi=mutabakat` |
| Stok sayımı, tutarlılık (iki sekme; beklenen kullanım eski kasa + online kafe siparişleri). Sayım Ayarlar › Stok değerleme'deki başlangıç ayından (Ekim 2026) itibaren ilk giren ilk çıkar (FIFO) ile değerlenir: sayılan miktar en yeni Paraşüt faturalarından geriye, her parça kendi faturasının fiyatıyla, faturası bulunamayan kısım ay sonu fiyatıyla; önceki aylar ay sonunda geçerli hammadde fiyatıyla (fiyat geçmişinden), sonraki zam kapanmış ayın devreden malını ve kârını değiştirmez. Reçete maliyeti son alış fiyatıyla kalır ([docs/STOK-DEGERLEME.md](docs/STOK-DEGERLEME.md)). "Listeye ekle": yönetici ve personel sayım listesine kalem ekler (paket fiyatı isteğe bağlı: yazılırsa o fiyatla, yazılmazsa 0 ile Tahmini açılır, yönetici Hammaddeler'den doğrular; fiyatsızlar zilde "Fiyatı girilmemiş N hammadde") | `/panel/sayim`, `/panel/tutarlilik` |
| Tahmini stok (yalnız Marina, AsilPOS'a geçildiyse): son sayım + Marina'ya gelen faturalı mal − AsilPOS satışının reçeteye göre tüketimi − zayi ve ikram; malzeme başına kritik eşik, Genel bakış ve Bugün'de kritik stok kartı; sayım, FIFO ve mal maliyeti değişmez ([docs/STOK-TAHMINI.md](docs/STOK-TAHMINI.md)) | `/panel/sayim/tahmini` |
| Eldeki stok (sürekli stok, yönetici): şube başına "Sürekli stoğu başlat" yalnız şubenin en son tam sayımından (öncesi değişmez; açılış değeri şubenin Stok sayımı tutarı), Durdur; eldeki stok başlangıç − satış düşüşü (satış günündeki reçeteyle, fire, zayi, ikram, iptal, online; bekleyen satış listesi; malzemenin hareket geçmişi), fatura girişi (şube ayarı "Faturayla stok girişi": tarihli, kapalıyken "Stoğa ekle bekliyor"), ortalama maliyet, "Kalan kalemleri 0 say", "Faturaları şimdi çek"; Gelir-gider ve Stok sayımı değişmez ([docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md)) | `/panel/sayim/eldeki` |
| Geçmiş dönem (yönetici, salt okur): iki tam sayım arası beklenen / sayılan / fark (açılış + faturayla giren − satış × reçete − zayi), satış ay ay ([docs/STOK-DEFTERI.md](docs/STOK-DEFTERI.md#10-geçmiş-dönem-raporu)) | `/panel/sayim/gecmis-donem` |
| Analiz & senaryo | `/panel/analiz` |
| Ayarlar, işlem geçmişi, günlük işlerin son çalışması, **hata kaydı** (sunucu, işlem, tarayıcı hataları ve CSP raporları 30 gün, aynı hata tek satır; sunucu hatasında günde bir e-posta; CSP_ENFORCE kararı, [docs/HATA-KAYDI.md](docs/HATA-KAYDI.md)), laffogato.net bağlantılarının durumu (karaoke, menü, siparişler, online satışlar), fotoğraftan okuma (aç / kapat, günlük sınır, aylık tutar), veritabanının kullanımı (Neon kotası; %70 ve %90'da zil ve e-posta, [docs/YEDEK.md](docs/YEDEK.md) § 14), yedek: paneldeki bütün verinin tek dosyası (parolayla iner; geri yükleme bilgisayardan, [docs/YEDEK.md](docs/YEDEK.md)), her pazartesi kendiliğinden alınan ve son 8 haftası saklanan otomatik yedekler (parolayla iner, § 13) ve dışa aktarım (.xlsx; [docs/YEDEK.md](docs/YEDEK.md) § 12); **Dönem kapanışı**: beyan edilmiş ay kapanır, kapanıştan sonra kapalı aya düşen fatura ve harcama hesaplara girmez, "Kapalı döneme düşenler" kutusunda karar bekler (Bu aya al / Kapalı aya işle), kapalı ayın kaydı düzeltilemez ([docs/DONEM-KAPANISI.md](docs/DONEM-KAPANISI.md)); **Muhasebe paketi**: ayın faturaları, harcamaları, kasa raporları, yazarkasa Z KDV dökümü ve sabit giderleri tek .xlsx, yönetici indirir ([docs/MUHASEBE-PAKETI.md](docs/MUHASEBE-PAKETI.md)) | `/panel/ayarlar`, `/api/muhasebe/paket` |
| Kullanıcılar & roller | `/panel/kullanicilar` |
| Şubeler ve Şube ayarları (yönetici): şube kütüğü (açılış günü, POS oranı, AsilPOS / eski kasa), şube özellikleri (karaoke, uygulama siparişleri, garson çağır, yemek kartı) ve şube başına ayarlar (kasa raporu alıcıları, çalışanların gün sonu e-postası, Paraşüt hesabı; "Tuzla ile aynı" seçeneği) ([docs/SUBE.md](docs/SUBE.md)) | `/panel/subeler`, `/panel/subeler/[id]` |
| Paraşüt entegrasyonu (eşitleme, ürün → hammadde bağlantıları ve kontrol edilecekleri, faturadan çarpan okuma, kategori kuralları) | `/panel/parasut` |
| Hesabım (profil menüsü; yöneticide Bağlı uygulamalar) | `/panel/hesap` |
| Claude bağlantısı: Claude uygulamalarından panele soru (salt okunur, yalnız yönetici; onay ekranı, Hesabım › Bağlı uygulamalar) ([docs/CLAUDE-BAGLANTISI.md](docs/CLAUDE-BAGLANTISI.md)) | `/api/mcp`, `/baglan`, `/oauth/*`, `/.well-known/*` |
| Panel asistanı: her sayfanın sağ altında, yalnız yönetici; Claude Sonnet 5.5 panelin verisine Claude bağlantısının salt okunur araçlarıyla bakar (ve panelin belgelerinde arar, Paraşüt'te bağlanmayı bekleyen ürünleri listeler), yanıt akarak gelir; sohbet yalnız sekmede, sunucuda yalnız maliyet satırı; günde 60 soru; fiş fotoğrafı eklenince okunur, asistan kasadan çıkan ya da harcama kartı hazırlar, fotoğraf onayda kayda bağlanır ([docs/ASISTAN.md](docs/ASISTAN.md), [docs/ASISTAN-ISLEMLER.md](docs/ASISTAN-ISLEMLER.md) › 1.13) | `/api/asistan` |
| Sesli ve yazılı asistan (ElevenLabs) araç ucu: yalnız okuma araçları, kapalı bayrağın arkasında (ortam değişkenleri ve Ayarlar açık değilse 404); imzalı oturum belirteci, rol matrisi, müdür yalnız kendi şubesi ([docs/ASISTAN-SES.md](docs/ASISTAN-SES.md)) | `/api/asistan-ses/arac/[ad]` |
| Sesli ve yazılı asistanın oturumu: panel oturumu ve aynı köken; imzalı adres (ElevenLabs) ve oturum belirteci; deneme modu, roller, kişi başı günlük sınır ([docs/ASISTAN-SES.md](docs/ASISTAN-SES.md)) | `/api/asistan-ses/oturum` |
| Sesli asistan sekmesinde dosya ekleme (yalnız yönetici): fotoğraf `/api/foto` ile okunur, bu uç önizlemeyi kurar ve mevcut onay kartını hazırlar; kayıt yazmaz, ElevenLabs'e belge gitmez ([docs/ASISTAN-SES.md](docs/ASISTAN-SES.md)) | `/api/asistan-ses/belge` |
| ElevenLabs'in görüşme sonrası webhook'u: imza (SDK) ve zaman damgası, yalnız panelin ajanının dökümü, conversation_id ile tekil ([docs/ASISTAN-SES.md](docs/ASISTAN-SES.md)) | `/api/asistan-ses/webhook` |
| Yardım | `/panel/yardim` |
| Giriş, davetle parola belirleme, QR menü (`/` panele yönlendirir) | `/giris`, `/davet`, `/menu` |
| Dışa aktar (.xlsx) / tam yedek / sağlık / menü JSON / fatura belgesi ve kalemleri / fotoğraflar / fatura okuma | `/api/export`, `/api/yedek` (parola onayından sonra verilen iki dakikalık bağlantıyla, yalnız yönetici), `/api/yedek/kayitli` (saklanan otomatik yedek; aynı kalıp), `/api/health` (`?isler=1`: günlük işlerin durumu, sorun varsa 503; yanıtlar 5–10 dakika önbellekte, docs/BILDIRIMLER.md), `/api/menu`, `/api/faturalar/[id]/belge`, `/api/faturalar/[id]/kalemler`, `/api/hammaddeler/[id]/fiyatlar` (tedarikçilere göre fiyat), `/api/foto` (fotoğraf yükleme; taranan belgede asıl fotoğraf da), `/api/foto/[id]` (fotoğrafın kendisi; her açılışta yetki denetlenir; `?v=asil` taranan belgenin asıl fotoğrafı), `/api/foto/[id]/oku` (fotoğraftan okuma, [docs/FOTOGRAF.md](docs/FOTOGRAF.md)), `/api/foto/kenar` (belge taramada yapay zekânın köşe ipucu; FOTOGRAF.md › Belge tarama), `/api/fiyat-onerileri/[id]/oku` (onay bekleyen fiyatın faturasını Claude Haiku ile okuma, yalnız yönetici; [docs/FATURA-OKUMA.md](docs/FATURA-OKUMA.md)) |
| Günlük işler (Vercel Cron): Paraşüt eşitlemesi, sabah e-postası, hatırlatıcı özeti, karaoke (3 × 366 günden eski oturum kayıtlarındaki misafir adı ve notu silinir; işlem geçmişi hariç) ve site menüsü eşitlemesi, online satışlar, ayın son günü ay sonu sayım bildirimi (sayım tamamlanmadıysa), satış tahmini (hava durumu ve günün tahmin kaydı), pazartesi yöneticilere haftalık özet (docs/HAFTALIK-OZET.md), süresi dolan personel isteklerinin kapanması (docs/ONAYLAR.md), saklama süresi (90 gün) dolan mutabakat ekstrelerinin silinmesi (Mutabakat ekranı 28 Kasım 2026'da kaldırıldı, tablolar ve süre işler; docs/arsiv/MUTABAKAT.md), 30 gündür görülmeyen hata kaydı satırlarının silinmesi (docs/HATA-KAYDI.md), Cuma–Pazar gelecek haftanın vardiyası yazılmadıysa yöneticilere bildirim (docs/VARDIYA.md), haftalık otomatik tam yedek (son 8 hafta) ve veritabanı kotası %70 / %90 uyarısı (docs/YEDEK.md); her çalışma `job_runs`'a yazılır, çalışmayan ya da hata veren iş zil, Genel bakış, Bugün ve e-postayla bildirilir (docs/BILDIRIMLER.md › Sistem uyarıları) | `/api/cron/parasut`, `/api/cron/gunluk` |
| Kontrol listesi hatırlatmaları: günde 4 kez (10:00, 14:00, 18:00, 22:00; 10:00 öncesi ve 01:00 sonrası hiç) personele "zamanı geldi" ve "gecikti" e-postası (Tuvalet çizelgesi, açılış ve kapanış); tetikleyici GitHub Actions, depo sırrı `CRON_SECRET` (docs/KONTROL-LISTELERI.md § 6) | `/api/cron/kontrol` |
| Kasanın menü ucu: AsilPOS kasası şubesinin ürünlerini, o an geçerli fiyatını, kategorisini ve KDV'sini buradan okur (yalnız şubenin kasa anahtarıyla imzalı istek; koşullu, ETag menü işaretidir; şube başına dakikada 12 istek). Şubenin menü kaynağı (kip) `site` iken liste boştur ve kasa bugünkü gibi çalışır. Varsayılan `site`; yönetici Şube ayarları › AsilPOS › "Menünün kaynağı"ndan `karma`'ya alabilir (`panel` yalnız kasanın engelsiz ve taze geçiş raporuyla): o zaman şubenin menüsüne üye ürünler (Ürünler › Yeni ürün ve ürün kartı › "Hangi şubede satılacak", [docs/SUBE.md](docs/SUBE.md#hangi-şubede-satılacak-ş-e4-30-kasım-2026)) yanıtta gelir. Bağlantı sorusunun yanıtı şubenin menü işaretini ve kipini de taşır ([docs/ASILPOS.md](docs/ASILPOS.md#kasanın-menü-ucu-30-kasım-2026)) | `/api/panel/pos/menu` |
| Kasanın geçiş raporu: kasa "Panele geçişi dene"nin özetini (eşleşen, engelleyen satırlar, genel engeller) buraya gönderir (yalnız şubenin kasa anahtarıyla imzalı `POST`, gövde en çok 64 KB, şube başına dakikada 12). Panel şubenin son raporunu saklar ve Şube ayarları › AsilPOS › "Menünün kaynağı"nda gösterir; uç kipi değiştirmez. Şubeyi `panel` kipine almanın şartı bu rapordur: engelleyen satır varken, rapor yokken ya da 24 saatten eskiyken eylem reddeder ([docs/ASILPOS.md](docs/ASILPOS.md#kasanın-geçiş-raporu-30-kasım-2026)) | `/api/panel/pos/menu/rapor` |
| Kasanın gün sonu fotoğrafı: gün sonu alındıktan sonra kasa bilgisayarı yazarkasanın gün sonu fişinin fotoğrafını (Marina'da Pavo, Tuzla'da Beko) şubenin kasa anahtarıyla imzalı gönderir; fotoğraf panelin Kasa sayfasından eklenenle aynı depoya ve okumaya girer, günün otomatik raporuna "AsilPOS'tan" etiketiyle bağlanır. Aynı istek kimliği ikinci kayıt açmaz; gün başına kasadan en çok 6 fotoğraf. GET günün fotoğraf durumunu verir ([docs/ASILPOS.md](docs/ASILPOS.md#kasanın-gün-sonu-fotoğrafı-1-aralık-2026)) | `/api/panel/pos/gun-fotografi` |
| Sitenin Paraşüt aracı ucu: laffogato.net e-Arşiv ve e-Fatura için Paraşüt erişim belirtecini buradan alır (yalnız POST, panel ↔ site imzası, gövde `{companyId}`, dakikada 30 istek, önbelleksiz); yenilemeyi yalnız panel yapar ([docs/PARASUT.md](docs/PARASUT.md#2b-site-laffogatonet-erişimi-panelden-alır)) | `/api/panel/parasut/anahtar` |
| Açık sekmenin canlı verisi (ETag / 304; siparişler ve masa çağrıları dahil), laffogato.net'in karaoke, menü ve sipariş pingleri, Siparişler ekranının yeniden çekme isteği | `/api/canli`, `/api/karaoke/ping`, `/api/menu/ping`, `/api/orders/ping`, `/api/siparisler` |
| Telefonun mağaza sayımı (yalnız perakende şubede, oturumla; [docs/MAGAZA-STOK.md › Telefonun okutma ucu](docs/MAGAZA-STOK.md#telefonun-okutma-ucu-kp-48a)): okutma ve adet düzeltmesi, sayım ekranının verisi, sayım sözlüğü | `/api/magaza/sayim/olaylar`, `/api/magaza/sayim/belge`, `/api/magaza/sayim/sozluk` |
| AsilPOS bağlantısı (kafenin kasası): gün sonunda günün ürün satışı ve Z özeti imzalı gelir (aynı gün yeniden gelirse öncekinin yerine geçer); "AsilPOS'a geçiş günü"nden itibaren Kasa raporunda "AsilPOS'tan doldur" ve ürün satışları aylık modelde (her gün tek kaynak; boşken hiçbir hesaba girmez); AsilPOS'a siteye bağlı ürünlerin reçete maliyeti ve Marina'nın geçiş gününden önceki eski kasa günleri ile ürün listesi (yalnız imzayla; AsilPOS Uzaktan ve kasanın Raporlar'ı "Eski kasa" günlerini buradan doldurur); kasa zinciri: günün devri (ertesi günün beklenen açılışı) gün sonu yanıtında ve imzalı okumada, personelin harcama kategorileri, kasa hareketleri satır satır Kasadan çıkanlar'a; personel bağlantısı: şubenin maaş satırları AsilPOS'un seçicisine, o gün çalışanların kimlikleri (ad değil) yemek kartının gününe ([docs/ASILPOS.md](docs/ASILPOS.md)) | `/api/pos/gun`, `/api/panel/pos/urunler`, `/api/panel/pos/modpos-gunler`, `/api/panel/pos/devir`, `/api/panel/pos/gider-kategorileri`, `/api/panel/pos/personel`, `/api/panel/pos/baglanti` (kasaların Uzaktan ve site bağlantısı; kasa gün kapanınca uygular), `/api/panel/pos/stok/malzemeler` ve `/api/panel/pos/stok/giris` (kasadan faturasız mal girişi: fiyatsız malzeme listesi ve imzalı, tekrar güvenli giriş; tutar alınmaz; [docs/ASILPOS.md › Kasadan mal girişi](docs/ASILPOS.md#kasadan-mal-girişi-st1-4b)), mağaza şubesinin stok belgesi (sayım, mal kabul, stok çıkışı; yalnız perakende şubede, imzalı ve tekrar güvenli): `/api/panel/pos/stok/belgeler` (kasaya düşen belgeler, sayfalı), `/api/panel/pos/stok/belge/sonuc`, `/api/panel/pos/stok/belge/durum`, `/api/panel/pos/stok/belge/uygulandi`, `/api/panel/pos/stok/belge/olaylar` (kasanın bildirimleri) ve `/api/panel/pos/stok/ozet` (gün sonu bakiye özeti) ([docs/MAGAZA-STOK.md › Kasa uçları](docs/MAGAZA-STOK.md#9-kasa-uçları-kp-46b)), `/api/asilpos/kurulum` (şube kurulumu: yeni kasa tek kullanımlık kodla şubesini ve bağlantılarını alır; indirme `/asilpos/indir/<kod>`; kurulu kasaların ve gönderilmiş e-postaların eski yolları `/api/lafpos/kurulum` ve `/lafpos/indir/<kod>` aynı işleyiciyle kalıcı), kasa açılışı ([docs/ASILPOS.md › Kasa açılışı](docs/ASILPOS.md#kasa-açılışı-28-kasım-2026)): `/api/asilpos/acilis/giris` (yeni kasa gerçek kullanıma geçerken asıl yöneticinin Asil yönetim paneli girişi; çerezsiz, 15 dakikalık belirteç ve seçilebilir şubeler), `/api/asilpos/acilis/bagla` (boş şubeye bağlanır, yanıt kurulum koduyla aynı biçimde; kurulu şube 409), `/api/asilpos/acilis/teslim` (kasa ilk personelin PIN'lerini aldığını şube anahtarıyla imzalı onaylar), `/api/asilpos/uzaktan/menu` (AsilPOS Uzaktan'ın fiyat ucu: telefondan sahip ya da yönetici şubenin fiyatını Hemen ya da Yarın 05:00'ten yazar; yalnız Uzaktan'ın anahtarıyla imzalı, kasa giremez; [docs/ASILPOS.md › Uzaktan'ın fiyat ucu](docs/ASILPOS.md#uzaktanın-fiyat-ucu-p7-a)) |
| Eski kasa föyü (geçmiş): eski kasayla canlı bağlantı (Gafdigi API, sabah çekimi, Ayarlar › eski kasa kaydı, eski kasa zilleri) 29 Kasım 2026'da kaldırıldı ([docs/planlar/modpos-kaldirma.md](docs/planlar/modpos-kaldirma.md)); saklanan föyler eski günlerde Kasa'da raporla yan yana görünür, ay rakamına yedek ayarı olduğu gibi okunur; kasanın eski kasa dönemi `/api/panel/pos/modpos-gunler`'den ([docs/arsiv/MODPOS-API.md](docs/arsiv/MODPOS-API.md)) | `/panel/kasa?gun=` |
| Content-Security-Policy ihlal raporları: tarayıcı, sayfanın politikasının engellediği (Report-Only'de engelleyeceği) kaynağı bildirir; oturumsuz, hep 204, IP başına dakikada 20, günlüğe `[csp]` satırı ve hata kaydına (tarayıcı eklentisininki yalnız günlüğe; adres köken + yol; [docs/DEPLOY.md](docs/DEPLOY.md) › Güvenlik başlıkları, [docs/HATA-KAYDI.md](docs/HATA-KAYDI.md)) | `/api/csp-rapor` |
| Tarayıcı hataları: panelde yakalanmayan hata ve hata ekranına düşen çizim hatası hata kaydına (yalnız aynı köken ve oturumla, en çok 8 KB, hep gövdesiz; [docs/HATA-KAYDI.md](docs/HATA-KAYDI.md)) | `/api/hata` |

Kenar çubuğunda en sık açılan dört ekran tek tıkla üst düzeyde, gerisi konu başlıkları altında (yöneticide; [docs/TASARIM.md](docs/TASARIM.md) "Menü ağacı"):
Genel bakış · Bugün · Onaylar · Kasa raporu · Kafe (Karaoke, Kontrol listeleri, Satış tahmini, Hatırlatıcılarım) · Menü (Ürünler, Hammaddeler, Reçete defteri)
· Stok (Stok sayımı, Zayi & ikram, Tutarlılık) · Satış (Satışlar, Komisyon & hakediş, Analiz & senaryo) · Alış & gider (Faturalar,
Tedarikçiler, Giderler & personel) · Finans (Gelir-gider, Ödemeler & hatırlatıcılar) · Ayarlar (Genel ayarlar, Kullanıcılar & roller, Paraşüt entegrasyonu)
· Yardım. Başlığa dokununca altı açılır; açık olan sayfanın başlığı kendiliğinden açık durur. Telefonda altta Genel bakış · Bugün · Kasa · Ödemeler · Menü çubuğu var (Satışlar ve
Faturalar Menü'de). ⌘K
(Ctrl+K) ile ekran, ürün, hammadde ve tedarikçi aranır; zil ödemeleri (gecikmiş, bugün, yakında), fatura bildirimlerini (Paraşüt
eşitlemesi, yeni ve kontrol bekleyen faturalar, bağlanmayı bekleyen ürünler, geciken hakedişler, komisyon uyarıları), onay bekleyen reçete önerilerini ve fiyat onaylarını, geciken ve eksik kontrol listelerini ve aralık dışı değerleri, kişisel
hatırlatıcıları ve uyarıları (kasada değişecek fiyatlar, zammın aylık kâr etkisiyle hammadde zammı, fiyatı girilmemiş hammaddeler, son satış ayının uyarıları) gösterir; profil menüsünde Hesabım ve çıkış
var.

Personel rolü yalnızca **Bugün** (günün işleri: kasa raporu, açılış / kapanış listeleri, zayi / ikram, ay sonu sayımı; yönetici bilgisi yüklenmez),
**Karaoke**, **Kasa raporu**, **Kontrol listeleri** (açılış ve kapanış; yalnız yöneticinin doldurduğu listeler hariç), **Zayi & ikram**, **Reçete defteri** (değişiklik ya da yeni ürün
önerir; yönetici onaylayınca uygulanır), **Stok sayımı** (yalnız bu ay ve geçen ay; listeye kalem de ekler), **Hatırlatıcılarım** ve **Hesabım**
ekranlarını görür; girişte Bugün açılır. Telefonda altta Bugün · Karaoke · Kasa · Zayi · Reçeteler çubuğu var (Kontrol listeleri, Stok sayımı
ve Hatırlatıcılarım üst çubuktaki menüde; açılış / kapanış listesi ve ay sonu sayımı gerektiği gün Bugün'de satır olarak çıkar). Personelin zili yalnız kendi hatırlatıcılarını, önerilerinin sonucunu, akşam bekleyen kasa raporunu ve bekleyen ya da geciken kontrol listesini gösterir.
Maliyet, maaş, kâr ve karaoke tutarları personele gösterilmez. Hangi rolün hangi ekranı açtığı tek yerde:
`src/lib/roles.ts` (proxy, giriş sonrası yönlendirme ve menü bunu kullanır).

## Yerelde çalıştırma

Gerekenler: Node.js 24.x (Vercel'deki sürüm, `package.json` › `engines`; 20.19+ ve 22 de çalışır ama npm
`EBADENGINE` uyarısı verir) ve PostgreSQL 14+.

```bash
npm install
```

`.env.example` dosyasını `.env.local` adıyla kopyalayıp değerleri doldurun (`DATABASE_URL`, `AUTH_SECRET`,
`ADMIN_EMAIL`, `ADMIN_PASSWORD`; laffogato.net bağlantısı (karaoke, menü, siparişler ve online satışlar) için isteğe
bağlı `KARAOKE_SYNC_SECRET`). Sonra:

```bash
createdb laffogato
```

```bash
npm run db:migrate && npm run db:seed
```

```bash
npm run dev
```

Uygulama http://localhost:3000 adresinde açılır. Panel girişi `/giris` sayfasında; ilk yönetici hesabı
`.env.local` dosyasındaki `ADMIN_EMAIL` ve `ADMIN_PASSWORD` ile oluşturulur.

## Komutlar

| Komut | Ne yapar |
|-------|----------|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Migration'ları uygular, ardından production build alır. Boş veritabanına başlangıç verisini (`tests/fixtures/baslangic/veri.json`) yalnız yerelde (bu bilgisayardaki Postgres) yükler; canlı derleme ve uzak veritabanı yüklemez, uyarıyla sürer (bilerek yüklemek için o derlemeye `SEED_ON_EMPTY=1`, [DEPLOY.md](docs/DEPLOY.md) § 5). Vercel önizlemesinde bu hazırlık hiç çalışmaz ( önizleme canlının veritabanını kullanır, [DEPLOY.md](docs/DEPLOY.md) § 3; bekçiyi içeren commit'lerde `main` dışındaki bir dalın Production derlemesi veritabanına dokunmadan durur; ondan önce açılmış eski dallar durmaz, onların dağıtımları yeniden derlenmez, § 7) |
| `npm test` | Bütün testleri çalıştırır (`tests/*.test.ts`): hesaplama motorunu tohum verisinin değerlerine karşı (129 ürün, 125 satış satırı, panel, gelir-gider, tutarlılık) ve ekran kurallarını. `YEDEK_TEST_DATABASE_URL=postgres://…/postgres` verilirse yedeğin gerçek bir veritabanında alınıp geri yüklenmesi de sınanır ([docs/YEDEK.md](docs/YEDEK.md) § 10); `MCP_TEST_DATABASE_URL=postgres://…/laffogato_…` verilirse Claude bağlantısının veritabanındaki akışı ([docs/CLAUDE-BAGLANTISI.md](docs/CLAUDE-BAGLANTISI.md) § 8); `KONTROL_TEST_DATABASE_URL=postgres://…/laffogato_…` verilirse kontrol listelerinin yanıt yazımı ([docs/KONTROL-LISTELERI.md](docs/KONTROL-LISTELERI.md) § 8); `BAGLANTI_TEST_DATABASE_URL=postgres://…/laffogato_…` verilirse eşzamanlı yazımlar (bilinen cihazın giriş kilidi, iki adımlı kodun ve kurtarma kodunun tek kullanımı, karaoke uzatması, kasadan çıkanın tek geri alınışı); `ONAY_TEST_DATABASE_URL=postgres://…/laffogato_…` verilirse ortak onay kuyruğu (kişi başına tek bekleyen istek, istemci anahtarı, sürüm, kendi isteğini onaylama, geri çekme ile onay yarışı, sınırlar, süre dolması; [docs/ONAYLAR.md](docs/ONAYLAR.md)); `KASA_OKC_TEST_DATABASE_URL=postgres://…/laffogato_…` (yoksa `KASA_GEC_TEST_DATABASE_URL`) verilirse banka POS Z'sinin sunucu sütunları, kümülatifin temizlenmesi, geç rapor onayı ve fotoğraf kaldırma ([docs/KASA-RAPORU.md](docs/KASA-RAPORU.md)); `ASISTAN_TEST_DATABASE_URL=postgres://…/laffogato_…` verilirse panel asistanının günlük sınırı, maliyet satırı ve Paraşüt'te bekleyen ürünler aracı ([docs/ASISTAN.md](docs/ASISTAN.md)) |
| `npm run lint` | ESLint |
| `npm run db:generate` | Şema değişince yeni migration üretir (`drizzle/`) |
| `npm run db:migrate` | Migration'ları uygular ve hepsinin uygulandığını doğrular (atlanan varsa hata; docs/DEPLOY.md § 7). Hedefi yazar (`Hedef: localhost/laffogato (bu bilgisayar)`); komut satırında verilen adres `.env.local`'dakinden önce gelir (`DATABASE_URL=postgres://…/laffogato_prova npm run db:migrate`), boş `DATABASE_URL_UNPOOLED` yok sayılır. `db:seed`, `db:reset`, `db:backup` ve `db:restore` da aynı |
| `npm run db:seed` | Veritabanı boşsa başlangıç verisini (`tests/fixtures/baslangic/veri.json`; ilk kurulumda eski hesap tablosundan bir kez aktarıldı, kişisel veri: [DEPLOY.md](docs/DEPLOY.md) § 1) ve sayıma sonradan eklenen sekiz kalemi (`sayim_yeni_kalemler`; reçetelere bağlı değil) yükler; hazır kontrol listelerini (Açılış, Kapanış) bir kez ekler (dolu veritabanında da) |
| `npm run db:reset` | Tohum verisini yeniden yükler. Bu bilgisayarda olmayan veritabanında sunucu adıyla onay ister (`-- --onay=<sunucu>` ya da terminalde sorar) ve silmeden önce bütün verinin yedeğini ev klasörüne yazar (`laffogato-yedek-once-<sunucu>-….json.gz`). Ürünler zayi oranlarını kategorilerinden alır. Önce ürünleri (laffogato.net menü bağlantıları, reçete önerileri, fiyat geçmişi ve kasaya işlenecek fiyatlarla), hammaddeleri (sayımda “Listeye ekle” ile eklenenler dahil: tohum verisindekiler ve `sayim_yeni_kalemler` migration'ının sekiz kalemi geri gelir), satışları, faturaları (belge, kalem ve fatura okumalarıyla), sabit giderleri, personeli, gelir-gider düzeltmelerini, sayımları, ay bilgilerini, ayarları, POS eşleştirmelerini, işlem geçmişini, Paraşüt eşitleme geçmişini ve ürün bağlantılarını, fiyat onaylarını, aylık harcama kayıtlarını, bildirim günlüğünü, nakit planının bakiyesini, tahmin ayarlarını (devreden KDV dahil), kaldırılan hızlı sayım ve mal siparişinin eski kayıtlarını, kasaya işle işaretlerini, AsilPOS'un günlük ürün satışlarını ve faturalara bağlı vergi demirbaş listesini (silmeden önce kaç varlık olduğunu yazar; sabit giderlerin vergi sınıflandırması da sabit giderlerle gider) siler; personelin bekleyen isteklerini geri çeker ("Veritabanı sıfırlandı"; kaldırılan mal siparişi taslağının onaylanmış eski satırı süresi dolmuş sayılır, istekler kaydıyla kalır). **Silmedikleri:** kullanıcılar, aylık harcama kategorileri, hatırlatıcılar, bildirim alıcıları ve e-posta ayarları, Paraşüt kategori kuralları, laffogato.net'ten çekilen online satış ayları ve açık sipariş listesinin kopyası (sitenin verisi), tedarikçi cari kartları (faturaların ödendi / talep edildi işaretleri faturalarla birlikte silinir); fotoğraflar, kasadan çıkanlar ve okuma kayıtları; zayi ve ikram kayıtları (tohum verisinde aynı kimlik ve adla geri gelen ürüne ya da hammaddeye bağlı kalır); Claude bağlantıları; kontrol listeleri ve kayıtları; karaoke oturumları, oda saatleri ve siteden alınan geçmişin durumu; komisyon hakediş işaretleri ve kanal ayarları; kaldırılan mal siparişinin eski ayarı; satış tahmini (özel günler, kayıtlı tahminler, hava durumu, ayarlar); haftalık özetin ayarı ve geçmişi; AsilPOS'un gün sonu özetleri; Vergi'nin muhasebeci rakamları, düzeltmeleri ve ayarları (aylık harcama kategorilerinin vergi belgesi dahil). **Cari hareketleri** (Tedarikçiler'de elle girilen borç ve ödeme) varsa yedeği aldıktan sonra durur: silmek onları da silerdi, Kasa satırları kalır ve faturalar ödenmemiş geri gelir; yine de silmek için `-- --cari-sil` |
| `npm run db:backup` | Tam yedeği bilgisayara alır (`~/laffogato-yedek-….json.gz`; `--belgeler` panelden yüklenen belgelerle, `--cikti <dosya>` başka bir yere). Panelin Ayarlar › Yedek dosyasıyla aynı biçim ([docs/YEDEK.md](docs/YEDEK.md)) |
| `npm run db:restore -- <dosya>` | Yedeği boş bir veritabanına yükler; `--sil` ile dolu bir veritabanının yerine (önce onun yedeğini dosyanın yanına alır; Neon'da `--onay=<sunucu>`). Parolalar dosyada yok: aynı e-postalı kişi hedefteki parolasını korur, ötekiler davet bekler ([docs/YEDEK.md](docs/YEDEK.md)) |
| `npm run asistan:bilgi` | Panel asistanının bilgi tabanını `docs/*.md`'den yeniden yazar (`src/lib/assistant/knowledge-data.ts`); belge değişince çalıştırılır, unutulursa test düşer ([docs/ASISTAN.md](docs/ASISTAN.md) › Bilgi tabanı) |

## Klasör yapısı

```
src/
  app/                 sayfalar (panel/*, giris, menu) ve API uçları (api/*)
  components/          arayüz bileşenleri: ui/* (paylaşılan), panel/* (kabuk), akmanos/* (AkmanOS kaynağı), grafikler;
                       panel/live/* uyarı motoru (canlı veri, sesler, cihaz tercihleri, bildirim aboneliği)
  lib/roles.ts         personelin açabildiği ekranlar (tek kaynak)
  lib/karaoke/         karaoke: imza, oturum evreleri, uyarı planı, sitenin yanıtı (saf, testli)
  lib/site-menu/       laffogato.net menü bağlantısı: yanıt şeması, yuva ↔ fiyat, çekme planı, öneriler (saf, testli)
  lib/site-orders/     laffogato.net siparişleri ve masa çağrıları: yanıt şeması, yeni sipariş, sıralama, kart metinleri, zil kuralı, aşama düğmeleri, Gördüm (saf)
  lib/site-sales/      laffogato.net online satışları: yanıt şeması, KDV hariç gelir, ürün eşlemesi, kasa satırı (saf)
  lib/prices/          menü fiyatları: toplu kural ve yuvarlama, önizleme, kasanın (eski kasa) durumu, fiyat geçmişi ve geri alma planı (saf, testli; docs/FIYATLAR.md)
  lib/backup/          tam yedek: dosya biçimi, yazılmayanlar, şema sürümü, yükleme sırası, giriş bilgileri; otomatik haftalık yedeğin kuralları (saf, testli)
  lib/db-quota.ts      veritabanı kotası: yüzde, %70 / %90 eşiğinin ilk geçişi, uyarı metinleri (saf, testli; docs/YEDEK.md § 14)
  lib/error-log.ts     hata kaydı: kişisel veri ve anahtar temizliği, aynı hatanın özeti, sınırlar, CSP kararı (saf, testli; docs/HATA-KAYDI.md)
  lib/cash-plan.ts     nakit planı: 6 haftanın gelen, ödenecek ve kalan parası, hatırlatıcı eşleşmesi (saf, testli; docs/NAKIT-PLANI.md)
  lib/cash-month.ts    kasa raporlarından ay bilgisi: açık gün, POS cirosu, indirim, ödenmez, kartlı oran, eksik günler (saf, testli)
  lib/kdv.ts           alış faturasının KDV'si ve tevkifatı (dışa aktarım; saf, testli)
  lib/bordro/          yasal bordro (nakit planının maaş ve SGK'sı), kural tablosu, saklı bordro ayarı, stopaj oranı (saf, testli)
  lib/photo-read/      fotoğraftan okunanın kontrolü: şemalar, istemler, Z / POS / fiş okumasının forma gidecek hâli (saf, testli)
  lib/photo-rules.ts   fotoğraf türleri, boyut ve ölçü sınırları, saklama süreleri, kim görür (saf, testli)
  lib/photo-compress.ts  fotoğrafı telefonda JPEG'e küçültme (en çok 2576 px / ~3,7 MP, 1,8 MB)
  lib/mcp/             Claude bağlantısı: OAuth kuralları, araç girdileri, araç cevapları (saf, testli; docs/CLAUDE-BAGLANTISI.md)
  lib/assistant/       panel asistanı: istek ve akış sözleşmesi, güvenli markdown, belgelerden bilgi tabanı (saf, testli; docs/ASISTAN.md)
  lib/checklists.ts    kontrol listeleri: gün ve saat aralığı, durum, yanıt özeti, kim doldurur ve kim görür, zil ve e-posta kutusu (saf, testli; docs/KONTROL-LISTELERI.md)
  lib/checklist-seed.ts  hazır açılış ve kapanış listeleri
  lib/commission/      komisyon ve hakediş: kanallar, kalemin sınıfı, satış, gerçek oran, uyarılar, hakediş, zil ve e-posta kutusu (saf, testli; docs/KOMISYON.md)
  lib/weekly/          haftalık özet: hafta, sıralama, maddeler, metinler (saf, testli; docs/HAFTALIK-OZET.md)
  lib/calc/            hesaplama motoru (saf TypeScript)
    engine.ts          hammadde → reçete → ürün → satış → gelir-gider → stok
    insights.ts        panel, uyarılar, tutarlılık, menü mühendisliği, senaryo
    expr.ts            reçete miktar formülleri (2*ShotCift …) ve Türkçe sayı çözümleme
  server/
    db/                Drizzle şeması ve bağlantı
    auth/              oturum (JWT), parola (scrypt), yetki kontrolü
    actions/           sunucu eylemleri (her biri yetki kontrolü yapar)
    data/              veritabanından hesaplama modelini yükleyen katman
    parasut/           Paraşüt API istemcisi, eşitleme, e-fatura kalemleri (docs/PARASUT.md)
    notify/            sabah e-postası, haftalık özet ve Resend gönderimi (docs/BILDIRIMLER.md)
    weekly/            haftalık özet: kaynaklar ve gönderim (docs/HAFTALIK-OZET.md)
    jobs/              günlük işler: anahtar denetimi, çalışma kayıtları (job_runs), sistem uyarıları ve bekçi e-postası
    backup/            tam yedek: dışa aktarım, geri yükleme, indirme bağlantısı ve son yedek kaydı; otomatik haftalık yedek ve deposu (docs/YEDEK.md)
    db-quota/          veritabanının boyutu (pg_database_size), kota durumu, sabah işinin denetimi ve e-postası (docs/YEDEK.md § 14)
    errors/            hata kaydı: yazma (gruplama, günlük sınır, kapı), okuma, Çözüldü, saklama, günde bir e-posta (docs/HATA-KAYDI.md)
    karaoke/           laffogato.net ile eşitleme ve karaoke panosu (docs/KARAOKE.md)
    site-menu/         laffogato.net menüsü: çekme, panel → site yazımı, bağlama (docs/SITE-MENU.md); site-link.ts ortak imzalı istek
    site-orders/       laffogato.net'in açık siparişleri: çekme, son listenin kopyası, bildirim (docs/SITE-SIPARIS.md)
    site-sales/        laffogato.net'in online satışları: ay ay çekme ve saklama, kasa satırı (docs/SITE-SATIS.md)
    mutabakat/         kaldırılan Mutabakat'ın kalan tek parçası: ekstrelerin 90 günlük saklama süresi (günlük iş; docs/arsiv/MUTABAKAT.md)
    prices/            satış fiyatı yazımı: geçmiş ve kasa durumu, tek fiyat (önce site), toplu değişiklik ve geri alması (docs/FIYATLAR.md)
    push/              Web Push: VAPID, içerik şifrelemesi (RFC 8291), aboneliklere gönderim
    storage/           fotoğraf deposu: özel Vercel Blob (yerelde .data/photos), erişim kuralları (docs/FOTOGRAF.md)
    ai/                Claude istemcisi: fotoğraftan okuma, günlük sınır, maliyet günlüğü (ai_calls)
    photo-read/        fotoğrafı okuyup forma hazırlama, kimin hangi güne fotoğraf ekleyebileceği
    mcp/               Claude bağlantısı: istemciler, kodlar, anahtarlar (yalnız özet), MCP sunucusu ve salt okunur araçlar
    checklists/        kontrol listelerinin veritabanı tarafı: günün listeleri, doldurma, geçmiş, yanıt yazımı
  proxy.ts             panel sayfaları için oturum kontrolü (Next 16'da middleware'in yeni adı)
  instrumentation.ts   sunucu hata kancası (onRequestError): yakalanmayan hata hata kaydına (docs/HATA-KAYDI.md)
scripts/               migrate (ve migration doğrulaması), seed, predeploy, tam yedek ve geri yükleme betikleri
tests/                 hesap, altın değer karşılaştırma ve ekran kuralı testleri
  fixtures/baslangic/  başlangıç verisi (veri.json; kişisel veri, docs/DEPLOY.md § 1) ve yükleyicisi: tohum betiği ve testler okur
drizzle/               SQL migration'ları
```

## Hesaplamaların doğruluğu

`tests/golden.json`, ilk kurulumdaki eski tablonun kendi hesapladığı değerlerden bir kez üretildi; girdisi başlangıç
verisidir (`tests/fixtures/baslangic/veri.json`). İkisi de donmuştur: kaynak tablo ve çıkarma betiği depoda yok (betik
26 Kasım 2026'da kaldırıldı), rakamları elle değiştirilmez. Başlangıç verisindeki kişi adları aynı gün uydurma adlarla
değiştirildi; karşılaştırmalar adlara değil rakamlara bağlı. `npm test` şunları karşılaştırır: 129 ürün
kartının maliyet, kâr, marj, önerilen fiyat ve durumu; 125 satış satırının maliyeti ve brüt kârı; Panel'deki Eylül
kâr/zararı, başabaş ve kategori ortalamaları; Temmuz–Ekim gelir-gider tablosu; personel ve sabit gider toplamları;
tutarlılık kontrolündeki kullanım ve fark tutarları. Hepsi o değerlerle aynıdır.
