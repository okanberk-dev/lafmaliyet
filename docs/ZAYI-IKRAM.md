# Zayi ve ikram

Ekran: **Zayi & ikram** (`/panel/zayi`, Stok altında; telefonda alt menüde **Zayi**). Personel gün içinde şunları girer:

- **Zayi:** atılan, bozulan, dökülen, yanlış hazırlanan.
- **İkram:** ödenmeden verilen; müşteriye, personele ya da tadım için.

Uygulamadaki ödülle (damga kartı, kilometre taşı, davet kuponu) verilen içecek **ikram değildir**. Ödül kuponu yalnız
uygulama ve web siparişinde kullanılır (kasada bozdurulmaz): sipariş bar ekranına düşer, Gelir-gider'de ve Tutarlılık'ta
online satış olarak sayılır ([SITE-SATIS.md](SITE-SATIS.md), [SITE-SIPARIS.md](SITE-SIPARIS.md)). Buraya da girilirse
malzemesi tutarlılıkta iki kez düşülür. Form ikram seçilince bunu hatırlatır.

Eski kasada bunlar ödenmez ya da hiç girilmez, bu yüzden satış raporunda görünmezler. Panele girilmeleri gerekir.

**Yabancı para birimli kafede** (Kenya, P10b, 15 Aralık 2026; mağazada ekran tipte kapalı): kayıtlar aynen adetle
girilir, düzeltilir ve silinir. Yöneticinin ay özetinde kayıt sayısı ve miktar, en çok giden kalemler (kayıt sayısıyla
sıralı), AsilPOS satırlarının menü değeri (kasanın gün sonundan, şubenin para biriminde) ve kasanın ödenmez tutarı
görünür. Malzeme maliyeti ve panelde girilen ikramın menü değeri Türk lirası reçete ve ürün fiyatıyla hesaplandığı için
o şubede çizilmez; başta not bunu söyler. Personelin geç kayıt ve silme isteği o şubede gönderilmez (Onaylar o para
biriminde kapalı; sunucu "Bu şubede zayi isteği henüz gönderilemiyor; kaydı yöneticiniz girer ya da siler." ile
reddeder): kaydı yönetici girer ya da siler. Ayrıntı [PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar).

## AsilPOS'a geçildikten sonra: ürün ikramı AsilPOS'tan (denetim E-38)

Ayarlar › AsilPOS › **AsilPOS'a geçiş günü** seçilince ([ASILPOS.md](ASILPOS.md) › İkram) o günden itibaren ürün ikramı
kasada, AsilPOS'ta işaretlenir ve gün sonuyla gelir (`pos_day_reports.ikram`). Her gün tek kaynak
(`src/lib/asilpos/ikram.ts`). Geçiş günü yalnız AsilPOS'un kurulu olduğu şubenin (Marina) kasasınındır: Tuzla'da (eski kasa) ürün
ikramı panelde girilmeye ve sayılmaya devam eder; Marina'nın gün sonu yalnız Marina'ya girilmiş ürün ikramını düşürür
(kaydın şubesiyle; denetim 21 Kasım #5, [ASILPOS.md](ASILPOS.md) › Şubeler):

- **AsilPOS'un gün sonu gelen günde** ikram satırları Tutarlılık'ın kayıtlı tüketimine (reçeteden, ürün satırlarıyla
  aynı bağla: sitenin kalemi ve boyu, sonra POS adı eşleştirmesi), ay özetine (adın yanında "AsilPOS"), haftalık özete ve
  kasa raporunun özetine bir kez girer. O güne panelde girilmiş **ürün ikramı silinmez ama sayılmaz**: listede
  "Sayılmıyor: AsilPOS'taki ikram sayılıyor", ay özetinin altında "Panele girilen N ürün ikramı sayılmıyor". Ürüne
  bağlanamayan AsilPOS satırı tüketime girmez, ay özetinde sayılır (yöneticide "ürüne bağlı değil").
- **Yeni ürün ikramı panele girilmez** (iki rol), AsilPOS'un o günün sonu geldiyse ya da gün bugünse (gün sonu
  bekleniyor): "Ürün ikramı 10 Kasım'dan beri AsilPOS'ta işaretlenir, panele girilmez. Burada hammadde ikramı ve zayi
  girilir." Form İkram'da yalnız hammadde arar ("Hammadde" alanı) ve bunu mavi notla söyler. Geç kayıt isteği de
  reddedilir; geçiş günü ya da gün sonu istekten sonra geldiyse Onaylar'daki kart onay düğmesini göstermez:
  "… panele girilmez. Hammadde ikramı ve zayi Zayi & ikram'da girilir. Bu isteği reddedin." (sunucu da onaylamaz).
- **Gün sonu gelmeyen geçmiş AsilPOS günü** (kasa bilgisayarı bozuldu, gün hiç gönderilmedi): ürün ikramı panele girilir,
  geç kayıt isteği onaylanır; o günün ikramı paneldekidir. Gün sonu sonradan gelirse AsilPOS'unki sayılır, panelinki
  "sayılmıyor" olur. Yazma kuralı okuma kuralıyla aynı (`productIkramClosed`, `panelWasteCounts`).
- **Hammadde ikramı** (ör. personele süt) ve **zayi** panelde kalır, her zaman sayılır.

### AsilPOS'ta zayi ve iptal, gün listesi ve öteki ekranlar

- **AsilPOS'ta zayi yazılan kalem** (kasada "Zayi yaz" / "Zayi kapat") aynı listede gelir, nedeni "Zayi: " ile başlar
  (AsilPOS `compReasonText`): **zayi** olarak sayılır, ikram değil (Tutarlılık'ın zayi sütunu, ay özetinin Zayi'si, kasa
  özetinin zayi satırı). "Ödenmez: …" (personel yemeği, patron hesabı) ikramdır. Panelde de aynı gün aynı ürün zayi
  girildiyse ikisi de sayılır, panel satırı "AsilPOS'ta da zayi yazıldı: aynı zayiyse bu kayıt silinmeli" der; Zayi formu
  AsilPOS gününde "AsilPOS'ta “Zayi yaz” ile işaretlenen ürün gün sonuyla buraya gelir; panele ayrıca girmeyin" hatırlatır
  (sahibin sorusu: ürün zayisi de gün sonu gelen günde yalnız AsilPOS'tan mı sayılsın).
- **Hazırlanmış iptal** (Faz 2, 23 Kasım 2026; [ASILPOS.md](ASILPOS.md) › Faz 2 alanları): AsilPOS'ta bar ya da mutfak
  başladıktan (ya da hazır olduktan) sonra iptal edilen kalem malzemesi harcanmış, satılmamış kalemdir: gün sonundaki
  `iptal[]`'den **zayi** olarak gelir (neden "İptal (hazırlanmıştı)", yöneticide iptal nedeniyle), Tutarlılık'a, Tahmini
  stoğa ve gün listesine girer; `waste_entries`'e yazılmaz, ödenmez tutarına girmez. Hazırlanmamış iptal tüketim değildir,
  yalnız kasa e-postasında ve Kasa gün görünümünde bilgi. AsilPOS türü (`kind`) yolladığında ön ek yerine o okunur;
  ödenmezin kişi türü (personel, müşteri, patron) yöneticide parantezde.
- **Gün listesi** AsilPOS'un o günkü ikram ve zayi satırlarını salt okunur gösterir ("AsilPOS'ta işaretlenen ikram ve
  zayi"): personele ad ve adet; yöneticiye ayrıca nedeni ve menü değeri. Ürüne bağlanamayan satır yöneticide "ürüne
  bağlı değil: tüketime girmez · Ayarlar › AsilPOS'ta bağlayın" der (müdürde not kalır, bağlantı yok: Ayarlar
  yöneticinin); Ayarlar › AsilPOS'un "İkramda ürüne bağlanamayan POS adları" listesinden bağlanır (yalnız ikram edilen
  kalem satış listesine düşmez). Bugünün gün sonu henüz gelmediyse "AsilPOS'un bu günün sonu gelmedi; ikram ve zayi gün
  sonuyla gelir."; geçmiş günse ürün ikramının panele girilebileceğini söyler.
- **Kasa e-postası** AsilPOS gününde "Panelde kayıtlı ikram" yerine "AsilPOS'taki ikram" (ve varsa "AsilPOS'ta zayi
  yazılan") yazar ve eski kasanın uyarısı ("ödenmez tutarı panelde kayıtlı ikramdan fazla") yerine AsilPOS'un iki rakamını
  karşılaştırır: Z'deki ödenmez tutarı (AsilPOS'ta zayi yazılanı da kapsar) ile listenin tamamının menü değeri ayrıysa
  bilgi satırı (Z fazlaysa listeye girmeyen ödenmez satır, azsa listede kalmış iptal edilen adisyonun ikramı); panele
  girilip sayılmayan ürün ikramı varsa o da yazılır.
- **Onaylar**'daki geç ikram kartı AsilPOS'un gün sonu gelen gününde Z'nin ödenmez tutarını AsilPOS'un ikram ve zayi
  listesiyle karşılaştırır (paneldeki kayıtla değil).
- **Personelin metinleri** AsilPOS gününde ürün ikramını anmaz: Bugün'ün Zayi & ikram satırı, Zayi'nin başlığı ve boş
  listesi, Kasa'nın özeti "Atılan bir şey ya da hammadde ikramı olduysa … girin; ürün ikramı AsilPOS'ta işaretlenir" der;
  personelin Yardım'ı aynı cümleyi koşullu yazar.
- Ay özetindeki ödenmez tutarının etiketi ayın kasasına göre: "Eski kasa ödenmez / ikram", geçiş ayında "Kasa ödenmez /
  ikram", sonra "AsilPOS ödenmez / ikram".

Geçiş günü boşken bunların hiçbiri yoktur: ekran, kayıt, Tutarlılık ve e-posta bugünkü gibi yalnız panelden çalışır.

## Kayıt

- **Menü ürünü** adetle girilir (ör. 2× Latte M). Malzemesi reçeteden hesaplanır, fire payı eklenmez.
- **Hammadde** sayım biriminde girilir (ör. Süt 1,5 LT). Sayım birimi yoksa kendi biriminde girilir (gr, ml, adet).
- **Neden** tek dokunuşla seçilir:
  - Zayi: bozuldu / tarihi geçti, döküldü / kırıldı, yanlış hazırlandı, müşteri geri gönderdi.
  - İkram: müşteri, personel, tadım.
- Not isteğe bağlıdır. Son girilen kalemler tek dokunuşla yeniden seçilir.
- Kayıt sürerken ikinci gönderim yoktur: miktar alanındaki Enter (telefonda klavyenin "Bitti"si) düğme gibi kilide
  uyar. Form her kayda bir anahtar gönderir (başarılı kayıttan sonra yenilenir): aynı anahtarla gelen ikinci istek
  (yavaş ağda yeniden basmak, yanıtı yolda kalan isteğin tekrarı) yeni kayıt açmaz, ilki döner ("Zaten
  kaydedilmişti"; denetim UI-01). Tüketim, zayi maliyeti ve kasa raporunun zayi satırı iki kez sayılmaz.
- Personel doğrudan bugüne ve düne girer; dün, o günün kasa raporu kilitlenene kadar (dünün raporu da bugünün raporu
  da girildiyse dün kapanır; kasanın kuralı `staffDayEditable`, unutulan dünün raporu yoksa dün açık kalır). Kendi
  kaydını aynı pencerede siler. Yönetici her günü açar, her kaydı siler. Kilit şube başınadır (`wasteLock`; denetim
  21 Kasım #13, [SUBE.md](SUBE.md) › Kasa raporu "Tümü"de): raporlar yeni kayıtta kaydın ineceği şubenin, silmede
  kaydın kendi şubesinin kasasından; başka şubenin raporu günü açmaz ya da kapatmaz.
- Kapalı işaretli güne (kapalı gün işareti, `special_days.kind = 'kapali'`; [KASA-RAPORU.md](KASA-RAPORU.md) › Kafe kapalıydı)
  personel kayıt giremez, istek de açamaz; yönetici girer.

## Geç kayıt ve silme isteği (dalga 10 §2.8)

Geçmiş güne yazılan kayıt stok açığını "açıklanmış" gösterir, silinen kayıt iz siler: ikisi de yöneticinin onayına
gider (ortak kuyruk, [ONAYLAR.md](ONAYLAR.md); türler `zayi-gec` ve `zayi-sil`). Kayıt onaya kadar hiç değişmez.
Personel hiçbir yerde tutar görmez.

**Personel** (`/panel/zayi`):

- Gün şeridi: "Bugün · 24 Eki", "Dün · 23 Eki" ve "Önceki gün" seçicisi. Seçici tarih alanı değil, izin verilen 13 günü
  ("22 Eki Per" … "10 Eki Cmt") listeleyen bir seçim kutusudur; seçince o güne gider.
- Günün kipi sunucuda hesaplanır (`staffWasteMode`):
  - **doğrudan:** bugün; dün kilitlenene kadar;
  - **istek:** kilitli dün ve dünden önceki 14 güne kadar (`LATE_WINDOW_DAYS`): kart "Geç kayıt isteği", zorunlu
    "Yöneticiye açıklama" (3–300), "Onaya gönder", bildirim "Onaya gönderildi: Latte M 2 adet". Kişinin aynı gün,
    tür, kalem ve miktarda bekleyen isteği varsa yenisi açılmaz ("Aynı istek bekliyor; miktarı birleştirmek için
    geri çekip yeniden gönderin");
  - **kapalı:** 14 günden eski ya da ileri gün: form yok, "Bu gün 14 günden eski; yalnız yönetici girer" ve "Bugüne
    dön" (sessizce bugüne düşmez).
- Satırın silme düğmesi sunucuda hesaplanır (`staffDeleteMode`) ve satıra prop olarak gelir: kendi kaydı doğrudan
  yolda çöp kutusu; başkasının kaydı ya da kilitli günün kaydı "Silinmesini iste" (zorunlu "Neden?"); 14 günden eski
  kayıtta düğme yok.
- Silinmesi istenen satırda herkese "Ayşe silinmesini istedi" rozeti (yalnız ad); isteyene "Geri çek".
- Bekleyen kendi geç kayıt isteği listenin başında soluk satır: "Onay bekliyor" ve "Geri çek". Onayla giren kaydın
  rozeti "Geç kayıt · Mehmet onayladı 24 Eki".
- Zil ("İsteklerim"): "Geç kayıt onaylandı: 2× Latte M (15 Eki)", "Silme reddedildi: …" (yöneticinin notuyla),
  "İstek kapandı: … · Kayıt silindi". Kaydın sahibine ayrıca: "Kaydınız silindi: Süt 1,5 LT (15 Eki) · Ayşe istedi".
  Onay ve ret bildirimi açık telefona da gider (aynı başlık; not yerine "Nedeni panelde"; [ONAYLAR.md](ONAYLAR.md) ›
  Bildirimler › İsteğin sonucu).

**Yönetici:**

- **Onaylar › Zayi ve ikram**, istek başına kart (`#istek-<id>`), en eski gün önce:
  - Geç kayıt: "2× Latte M · 15 Ekim Perşembe", neden, not ve açıklama, isteyen ve ne zamandır beklediği; "Malzeme
    maliyeti 38 ₺ (KDV hariç, bugünkü fiyatlarla)" (yalnız yönetici; müdürde yok: kartında `cost` gitmez, ikramda
    yalnız "Menü değeri 170 ₺"; `wasteCardsFor`), ikramda "· menü değeri 170 ₺" (maliyet ay özetiyle aynı
    fonksiyondan, `model.wasteCost`). Bağlam: o gün aynı kalemden kayıt, aynı gün ve kalem için başka bekleyen istek,
    ikramda "Z ödenmez … · kayıtlı ikram menü değeri … → bu kayıtla …", günün kasa raporu (yok ya da gönderilmiş,
    özetinde bu kayıt yok), ayın sayımı girildiyse "onaylanırsa tutarlılık değişir". "Onayla ve ekle" / "Reddet".
  - Silme: önce ve belirgin "Mehmet girdi · 15 Eki 21:40", sonra isteyen ve neden; kayıt o günün kasa raporu
    e-postasına girdiyse uyarı. Kayıt yoksa ya da istekten sonra değiştiyse "Kayıt zaten silinmiş" ve tek düğme
    "Kapat". "Onayla ve sil" / "Reddet".
  - Bağlam isteğin şubesinden (denetim 21 Kasım #28): geç kayıtta isteği açanın, silmede kaydın şubesi. Kasa raporu,
    Z ödenmez, o günün kayıtları, bekleyen öteki istekler ve kayıtlı ikram o şubenin; yöneticinin şube seçimi kartı
    değiştirmez. Birden çok şube açıkken kart şubeyi adıyla yazar, "Günü aç" o şubenin gününü açar.
- Zil: "3 zayi / ikram isteği onay bekliyor" (tek satır, en yeni istek yeniden okunmamış yapar).
- Zayi sayfası: "Bu gün için 1 istek onay bekliyor · Onaylar". Tutarlılık: "Bu ay için onay bekleyen N zayi / ikram
  isteği · Onaylar".

**Kurallar** (`src/server/waste/core.ts`):

- Geç kaydın onayı yöneticinin yazım yolundan geçer, kaydı isteyenin adıyla yazar (`created_by` isteyen); kalem hâlâ
  var ve adı istekteki adla aynı olmalı (etkin olması aranmaz: istek anında etkindi). Süre dolmaz: 10 gün bekleyen
  istek yine onaylanır.
- Silme onayı satırı kilitleyip istekteki hâliyle karşılaştırır (gün, tür, ad, miktar, birim, giren, an). Tutmazsa ya
  da satır yoksa istek "Kayıt zaten silinmişti" diye kapanır, hiçbir şey silinmez.
- Her silmeden sonra (doğrudan ya da onaylı) aynı kaydın öteki bekleyen silme istekleri kapanır ("Kayıt silindi").
- Kimse kendi isteğini onaylayamaz; yönetici yalnız ekranda gördüğü sürümü onaylar; eşzamanlı iki onaydan biri kalır.
- İşlem geçmişi: "Geç zayi / ikram kaydı istendi", "Zayi kaydının silinmesi istendi", "Geç zayi / ikram isteği geri
  çekildi", "Zayi silme isteği geri çekildi"; "Geç kayıt onaylandı / reddedildi", "Silme onaylandı / reddedildi",
  "Silme isteği kapandı" (başlık, "Ayşe istedi" ve not; nedenin ilk 200 karakteri).

## Bağlantılar

| Yer | Ne olur |
|-----|---------|
| Tutarlılık (`/panel/tutarlilik`) | Her malzemenin sayım sapmasından kayıtlı zayi ve ikram düşülür. Satırda "zayi + ikram … · kalan …", özette "kayıtlı zayi + ikram … · açıklanamayan …" görünür. Sapma, kullanım ve fatura farkının kendisi değişmez |
| Kasa raporu (`/panel/kasa`) | Günün zayi ve ikramı ekrana, e-postaya ve WhatsApp metnine eklenir. E-postada kayıtlı ikramın menü değeri, Z raporundaki ödenmez tutarıyla karşılaştırılır (AsilPOS gününde AsilPOS'un ikramı ve kendi ödenmez tutarı, yukarıda) |
| Bugün (`/panel/bugun`, personel) | Günün kayıt sayısı ve özeti. Akşam (20:00'den sonra) kasa raporu gönderilmeden "Rapordan önce" der: özet rapora geçtiği için eksik kayıt rapordan önce girilir; rapor gönderilince tamam ([BUGUN.md](BUGUN.md)) |
| Satışlar (`/panel/satislar`) | Ayın "Ödenmez / ikram" alanının altında panelde kayıtlı ikram ve menü değeri görünür; "Bunu yaz" ile alana yazılır. Eski kasanın rakamı esastır, kendiliğinden değişmez |
| Yönetici ay özeti (`/panel/zayi`) | (Yalnız yönetici; müdürde yok.) Zayi ve ikramın malzeme maliyeti (KDV hariç), ikramın menü değeri, kasanın ödenmez tutarı ve en çok giden kalemler (geçiş gününden itibaren AsilPOS'un ikramı da) |

**Çift sayım yok.** Gelir-giderdeki mal maliyeti stok farkından gelir (geçen ay sayımı + alınan − bu ay sayımı). Zayi
ve ikramın malzemesi bu tutarın zaten içindedir. Bu yüzden ayrıca gider yazılmaz; kayıtlar yalnız farkın nereye
gittiğini açıklar.

Dosyalar:

- `src/lib/waste.ts`, `src/lib/waste-requests.ts` (kipler, metinler, isteklerin yükü)
- `src/lib/calc/engine.ts` (`recordedUsage`, `countedWaste`, `wasteCost`, `wasteSummary`)
- `src/lib/asilpos/ikram.ts` (AsilPOS'un ikramının kuralı ve metinleri), `src/server/data/asilpos-ikram.ts` (okuyucusu)
- `src/lib/calc/insights.ts` (`consistency`)
- `src/server/waste/core.ts` (doğrudan kayıt ve silme, istek, karar)
- `src/server/actions/waste.ts`, `src/server/actions/waste-requests.ts`
- `src/server/data/waste.ts`, `src/server/data/waste-requests.ts` (personelin okuyucuları beyaz listeyle, yöneticinin kartları)
- `src/app/panel/zayi/`, `src/app/panel/onaylar/ops-section.tsx` ve `ops-cards.tsx`
- Testler: `tests/zayi-ikram.test.ts`, `tests/zayi-istek.test.ts`, `tests/zayi-istek-db.test.ts`
  (`ZAYI_ISTEK_TEST_DATABASE_URL`), `tests/asilpos-ikram.test.ts`, `tests/asilpos-komisyon-ikram-db.test.ts`
  (`ASILPOS_TEST_DATABASE_URL`)
