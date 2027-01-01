# Uyarı kodları

> Bu belge `src/lib/uyari/uyari-metin.ts`'ten üretilir (`npm run asistan:bilgi`), elle düzenlenmez. `tests/uyari-kodlari.test.ts` güncelliğini sınar.

Kişinin kendi düzeltemediği ya da sonucu belirsiz kalan her uyarının sonunda ayraç içinde bir kod yazar: (P-900, kayıt 483920). P-900 uyarının nedenini, kayıt numarası o olayı söyler. "Tutar girin" gibi, kişinin hemen düzelteceği uyarı kod almaz. P panelin, K kasanın (AsilPOS), U AsilPOS Uzaktan'ın kodudur; burada panelin kodları var. Kod dil değişince değişmez.

## Uyarı çıkınca ne yapılır

Kodlu bildirim süresi dolunca kaybolmaz. "Yapılmış olabilir" diyen ya da işin yarıda kaldığını söyleyen uyarı siz kapatana kadar durur; başka bir işi başarmanız ya da başka sayfaya geçmeniz onu kapatmaz. Aynı işi yeniden denediğinizde yeni deneme yapılamazsa da durur, çünkü ilk deneme yazılmış olabilir. İş sonradan olsa bile bazı ekranlarda durur: sayfayı yenileyip kaydın bir kez yazıldığına bakın, sonra uyarıyı kapatın. "Kaydedilmedi" diyen uyarı en az birkaç saniye durur, sonra söylediği geçerli değilse kendiliğinden kapanır: internet gelince "internet yok" uyarısı, siz ekranı kullanmaya devam edip bir işi başarınca veya başka sayfaya geçince ötekiler. Çıkış yapınca hepsi kapanır. Önce uyarının kendisini okuyun: ne olduğunu, nedenini ve ne yapacağınızı söyler. "Kaydedilmedi" yazıyorsa hiçbir şey yazılmamıştır, yeniden girebilirsiniz. "Yapılmış olabilir" yazıyorsa sayfayı yenileyip kaydın orada olup olmadığına bakın; bakmadan yeniden girmeyin, aynı kayıt iki kez yazılabilir. Mağazada belge açarken çıktıysa altındaki bağlantı belge listesini açar.

Çözemediğiniz uyarıyı personel yöneticisine gösterir; yönetici **Kopyala**'ya dokunup metni geliştiriciye gönderir. Kopyalanan metinde yalnız kodun başlığı, kayıt numarası, uyarının çıktığı ekranın yolu, saat, panelin sürümü, şubenin adı, cihazın türü ve kişinin rolü vardır; ad, tutar, telefon, adres ve parola yoktur. Başka sayfaya geçip sonra kopyalasanız da metin uyarının çıktığı yeri yazar. Metin panoya alınamazsa seçili bir kutuda gösterilir. Kopyalayamazsanız kodu ve kayıt numarasını söylemeniz ya da ekranın fotoğrafını göndermeniz yeter.

Yönetici aynı kodu ya da numarayı [Ayarlar › Hata kaydı](/panel/ayarlar#hatalar)'ndaki arama kutusuna yazar: kodun anlamı ve hatanın ayrıntısı çıkar, çözülmüş satırlar da bulunur. Bir satır son 5 numarasını tutar; numara bulunmazsa aynı kodlu satırlar gösterilir, saatine bakılır.

Müşterinin gördüğü ekranda (QR menü) kod ve neden yazmaz.

## Veritabanı (P-1xx)

### P-101 · Panel veritabanına ulaşamıyor: aylık kullanım hakkı doldu

- İngilizcesi: The panel can’t reach its database: monthly quota used up
- Anlamı: Veritabanı hizmetinin aylık kullanım hakkı bitti; hak yenilenene kadar panel kayıt okuyamaz ve yazamaz.
- Ne yapmalı: Panelin sahibi planı yükseltsin ya da yeni dönemi bekleyin; önceki kayıtlar duruyor.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Bağlantı reddi, sınıf kota (Postgres 53000 ya da barındırıcının kota iletisi)
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-102 · Panelin veritabanı şu an çok yoğun

- İngilizcesi: The panel’s database is very busy right now
- Anlamı: Aynı anda çok fazla bağlantı var; veritabanı yenisini kabul etmiyor.
- Ne yapmalı: Bir iki dakika bekleyip sayfayı yenileyin; sık oluyorsa panelin sahibine haber verin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Bağlantı reddi, sınıf dolu (Postgres 53300)
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-103 · Panel veritabanına ulaşamıyor: giriş bilgisi kabul edilmedi

- İngilizcesi: The panel can’t reach its database: sign-in refused
- Anlamı: Veritabanı panelin kullanıcı adını, parolasını ya da veritabanı adını kabul etmiyor.
- Ne yapmalı: Panelin sahibine haber verin; panelin veritabanı ayarı düzeltilmeli.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Bağlantı reddi, sınıf kimlik (Postgres 28P01, 28000, 3D000)
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-104 · Panel veritabanına ulaşamıyor: adresinde yanıt veren yok

- İngilizcesi: The panel can’t reach its database: nothing answers there
- Anlamı: Veritabanının kayıtlı adresi bulunamadı ya da orada çalışan bir sunucu yok.
- Ne yapmalı: Birkaç dakika bekleyin; açılmazsa panelin sahibine haber verin.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Bağlantı kurulamadı, sınıf adres (ENOTFOUND, ECONNREFUSED)
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-105 · Panel veritabanına ulaşamıyor: güvenli bağlantı kurulamadı

- İngilizcesi: The panel can’t reach its database: no secure connection
- Anlamı: Veritabanının sertifikası doğrulanamadı; panel güvenli olmayan bağlantıyı kullanmaz.
- Ne yapmalı: Panelin sahibine haber verin; bağlantı ayarı ya da sertifika düzeltilmeli.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: TLS el sıkışması düştü, sınıf sertifika
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-106 · Panel veritabanına ulaşamıyor: adresi tanımlı değil

- İngilizcesi: The panel can’t reach its database: no address set
- Anlamı: Panelin ayarlarında veritabanının adresi yok ya da okunamıyor.
- Ne yapmalı: Panelin sahibine haber verin; panelin kurulum ayarı tamamlanmalı.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Veritabanı adresi tanımlı değil ya da çözülemedi, sınıf ayar
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-107 · Panelin veritabanı zamanında yanıt vermedi

- İngilizcesi: The panel’s database didn’t answer in time
- Anlamı: Bağlantı kuruldu ya da kurulmak üzereydi ama yanıt gelmedi; son işlem yapılmış da olabilir.
- Ne yapmalı: Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın, yoksa yeniden deneyin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Bağlantı zamanında yanıt vermedi ya da koptu, sınıf yanit_yok; yeniden deneme de düştü
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-108 · Panelin veritabanı bağlantıyı kabul etmedi

- İngilizcesi: The panel’s database refused the connection
- Anlamı: Veritabanı yeniden başlıyor ya da kısa süre bağlantı almıyor; son işlem yapılmış da olabilir.
- Ne yapmalı: Birkaç dakika sonra sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Bağlantı başka bir nedenle kabul edilmedi, sınıf baska (Postgres 57P01, 57P03, XX000)
- Koddaki yeri: `src/lib/uyari/siniflandir.ts`

### P-109 · Panelin veritabanında yer kalmadı

- İngilizcesi: The panel’s database is full
- Anlamı: Veritabanının diski dolu; yeni kayıt girilemiyor, eski kayıtlar okunuyor.
- Ne yapmalı: Panelin sahibine haber verin; yer açılana kadar yeni kayıt girilemez.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Postgres 53100 (disk dolu)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-110 · İşlem çok uzun sürdü ve durduruldu

- İngilizcesi: This took too long and was stopped
- Anlamı: İş kendisine tanınan süreyi aştı; bir bölümü yapılmış olabilir.
- Ne yapmalı: Sayfayı yenileyip bakın; daha küçük parçayla (daha kısa dönem, daha az satır) yeniden deneyin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: evet
- Teknik nedeni: Postgres 57014 (süre sınırı) ya da sunucudaki isteğin zaman aşımı (TimeoutError, AbortError)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-111 · Panelin veritabanı henüz yeni sürüme geçmedi

- İngilizcesi: The panel’s database isn’t on the new version yet
- Anlamı: Panel güncellendi ama veritabanındaki tablolar eski sürümde kaldı.
- Ne yapmalı: Birkaç dakika sonra yeniden deneyin; sürerse panelin sahibine haber verin.
- Kim çözer: panelin sahibi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: evet
- Teknik nedeni: Postgres 42P01, 42703 (tablo ya da sütun yok): göç uygulanmamış
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-112 · Panel yeni sunucusuna taşınıyor

- İngilizcesi: The panel is moving to its new server
- Anlamı: Taşınma bitene kadar kayıtlar yalnız okunur: ekranlar açılır, yeni kayıt yazılamaz.
- Ne yapmalı: Birkaç dakika sonra sayfayı yenileyip yeniden deneyin; bir saatten uzun sürerse panelin sahibine haber verin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Postgres 25006 (salt okunur veritabanı): panel yeni sunucusuna taşınıyor, yazma geri çevrildi
- Koddaki yeri: `src/components/panel/assistant/kart-onay.ts`, `src/components/panel/error-view.tsx`, `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

## Bağlantı ve sürüm (P-2xx)

### P-201 · Bu cihazda internet yok

- İngilizcesi: This device is offline
- Anlamı: İstek cihazdan hiç çıkmadı; panelde hiçbir şey değişmedi.
- Ne yapmalı: Cihazın internetini açıp aynı işi yeniden yapın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Tarayıcı istek gitmeden önce ve düştüğünde çevrimdışıydı (navigator.onLine)
- Koddaki yeri: `src/components/ui/uyari-eslikcisi.tsx`, `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-202 · Panelden yanıt gelmedi

- İngilizcesi: No answer from the panel
- Anlamı: İstek yolda kaldı ya da yanıtı kayboldu; panel işi yapmış da olabilir.
- Ne yapmalı: Yeniden girmeden önce sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: İstek düştü (tarayıcının ağ hatası) ya da yanıtı panel değil aradaki sunucu verdi (502, 413, web sayfalı 504); işin yapılıp yapılmadığı bilinmez
- Koddaki yeri: `src/components/ui/action-error.ts`, `src/lib/perakende/barkod-duzeltme-metin.ts`, `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-203 · Panel zamanında yanıt vermedi

- İngilizcesi: The panel didn’t answer in time
- Anlamı: Panel yanıt veremeden süre doldu; iş yapılmış da olabilir.
- Ne yapmalı: Sayfayı yenileyip bakın, sonra yeniden deneyin; yavaşlık sürerse panelin sahibine haber verin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: İsteğin süresi doldu: barındırmanın süre sınırı (düz metinli 504) ya da tarayıcıda (TimeoutError, AbortError)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-204 · Açık sekme panelin eski sürümünde kaldı

- İngilizcesi: This tab is on an old version of the panel
- Anlamı: Panel güncellendi, bu sekme güncellemeden önce açılmıştı.
- Ne yapmalı: Sayfayı yenileyin, sonra aynı işi yeniden yapın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Sunucu eylemi tanımadı (UnrecognizedActionError) ya da ekranın dosyası yüklenemedi (ChunkLoadError)
- Koddaki yeri: `src/app/panel/sayim/kayit-hatasi.ts`, `src/components/magaza/bolum-onay-paneli.tsx`, `src/components/panel/error-view.tsx`, `src/components/ui/action-error.ts`, `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

## Kayıt kısıtı (P-3xx)

### P-301 · Aynı ad, numara ya da günle bir kayıt zaten var

- İngilizcesi: A record with the same name, number or day already exists
- Anlamı: Panel aynı adın, numaranın, günün ya da fotoğrafın iki kayda girilmesine izin vermiyor.
- Ne yapmalı: Var olan kaydı bulup düzenleyin ya da başka bir ad veya fotoğraf kullanın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Postgres 23505 (benzersizlik kısıtı)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-302 · Kayıt başka yerlerde kullanıldığı için silinemiyor

- İngilizcesi: The record can’t be deleted because it is used elsewhere
- Anlamı: Silmek istediğiniz kayda bağlı başka kayıtlar var.
- Ne yapmalı: Önce onu kullanan kayıtları değiştirin ya da silmek yerine pasif yapın.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Postgres 23503, silinen satır hâlâ kullanılıyor (still referenced)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-303 · Seçilen bir kayıt bu arada silinmiş

- İngilizcesi: Something you selected has been deleted since
- Anlamı: Formda seçtiğiniz ürün, tedarikçi ya da kişi başka bir ekranda silinmiş.
- Ne yapmalı: Sayfayı yenileyip yeniden seçin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: hayır
- Teknik nedeni: Postgres 23503, yazılan satırın gösterdiği kayıt yok (not present)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

### P-304 · Aynı kaydı o anda başka bir işlem de değiştiriyordu

- İngilizcesi: Something else was changing the same record
- Anlamı: İki işlem aynı kayda aynı anda yazmak istedi, panel birini geri çevirdi.
- Ne yapmalı: Birkaç saniye sonra yeniden deneyin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: evet
- Teknik nedeni: Postgres 40001, 40P01 (eşzamanlı değişiklik, kilitlenme)
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/lib/uyari/siniflandir.ts`

## Dosya (P-4xx)

### P-401 · Dosya hazırlanamadı

- İngilizcesi: The file couldn’t be prepared
- Anlamı: İndirilecek dosya hazırlanırken panel ya da veritabanı durdu; nedeni cümlede yazar.
- Ne yapmalı: Yeniden deneyin; yine olursa daha kısa dönem seçin ve kodu geliştiriciye gönderin.
- Kim çözer: uyarıyı gören kişi
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: İndirme ucu 500 döndü; neden cümlede, ayrıntı hata kaydında
- Koddaki yeri: `src/lib/uyari/cumle.ts`, `src/server/errors/dosya.ts`

## Tanınmayan hata (P-900, P-901)

### P-900 · Panelin içinde tanınmayan bir sorun oldu

- İngilizcesi: Something the panel doesn’t recognise failed
- Anlamı: Panel bu hatanın nedenini tanımıyor; ayrıntısı kayıt numarasıyla Ayarlar › Hata kaydı'nda aranır.
- Ne yapmalı: Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın; yine olursa Kopyala'ya dokunup geliştiriciye gönderin.
- Kim çözer: geliştirici (Kopyala'nın metniyle)
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: evet
- Teknik nedeni: Sunucuda tanınmayan hata (sayfa, eylem ya da uç)
- Koddaki yeri: `src/app/panel/ayarlar/hatalar-metin.ts`, `src/components/ui/action-error.ts`, `src/lib/uyari/cumle.ts`, `src/lib/uyari/hata-satiri.ts`, `src/lib/uyari/siniflandir.ts`

### P-901 · Ekran çizilirken tanınmayan bir sorun oldu

- İngilizcesi: Something unrecognised failed while drawing the screen
- Anlamı: Hata panelin sunucusunda değil, bu cihazdaki ekranda oluştu.
- Ne yapmalı: Sayfayı yenileyin; yine olursa Kopyala'ya dokunup geliştiriciye gönderin.
- Kim çözer: geliştirici (Kopyala'nın metniyle)
- Düzey: hata (iş yapılmadı ya da ekran açılamadı)
- Hata kaydına yazılır mı: denenir, veritabanına ya da panele ulaşılamıyorsa yazılamaz; o zaman tek iz kopyalanan metin ve sunucu günlüğüdür
- Teknik nedeni: Tarayıcıda tanınmayan hata; panel ekranındaysa hata kaydına gönderilir
- Koddaki yeri: `src/components/ui/action-error.ts`, `src/lib/uyari/hata-satiri.ts`, `src/lib/uyari/siniflandir.ts`
