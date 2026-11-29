# Plan: her şubenin kendi ürünü; site ve mobil uygulama yalnız Tuzla Köşk

Sahibin tarifi (29 Kasım 2026, öğleden sonra; kelimesi kelimesine):

> "Marina ayrı ürün ekleyeceğim, Tuzla ayrı ürün ekleyeceğim. Sadece Tuzla Köşk kısmı laffogato.net site ile, Tuzla Köşk
> şube ve mobil uygulama ile uyumlu olacak ama Marina için uyumlu olmayacak. Bu programı satacağımız için başka hiçbir
> şube de site ve mobil uygulama ile uyumlu olmayacak ama panel (ladmin) ile uyumlu olacak, çünkü satarken ladmin ve
> AsilPOS olarak satıyoruz. Yönetim konsolu (yonetim.laffogato.net) ile zaten bağlı olacak. Bunları düşün: bağlantılı mı
> değil mi, olmayanları çöz, bir sorun olmasın; bundan sonra planlı programlı ilerleyelim."

Aynı gün daha önce: "Sitede satılsın sadece Tuzla için olacak, başka hiçbir şubede olmayacak."

Bu belge o tarifin planıdır: hedef düzen, bugünkü bağlantılar, eksikler ve sırası. Kod değişmedi; her adım ayrı PR.
[menu-yonetimi.md](menu-yonetimi.md) Tuzla'nın (siteli şubenin) menü akışını anlatır ve geçerlidir; onun §16'sındaki
"site bağı `tuzla` ve `marina`'da" kararı (K25) bu belgeyle **yalnız `tuzla`** oldu, Marina planlı bir geçişle ayrılır.

## 1. Hedef düzen

| | Tuzla Köşk | Marina | Satılan her yeni şube |
| --- | --- | --- | --- |
| Asil yönetim paneli (ladmin) | var | var | var |
| AsilPOS kasa | var | var | var |
| AsilPOS Uzaktan (telefon) | var | var | var |
| Yönetim konsolu (kurulum, lisans, güncelleme) | var | var | var |
| Site (laffogato.net) ve mobil uygulama | **var** | **yok** | **yok, açılmaz** |
| Ürünler ve fiyatlar | kendi (siteyle ortak) | kendi | kendi |

Satılan ürün "Asil"dir: panel ve kasa (telefonda Uzaktan), konsoldan kurulur. Site ve uygulama Tuzla Köşk'e özel bir
ektir; ürünün parçası değildir.

## 2. Bugün ne neye bağlı (29 Kasım, koddan)

| Bağlantı | Ne taşır | Tuzla | Marina | Yeni şube |
| --- | --- | --- | --- | --- |
| Kasa → panel | Gün sonu paketi (satış, ödeme, Z, kasa raporu), kurulum kodu, açılış akışı | var | var | kurulumla gelir |
| Konsol → kasa | Şube, kasa anahtarı, kurulum, kasa programı ve geçiş günü | var | var | var |
| Kasa ↔ Uzaktan | Özet (5 dk), komutlar (personel, rol, Tükendi, kasa ürünü ekle / düzenle / kaldır, servis, gün sonu), güncelleme | var | var | var |
| Kasa ↔ site | Menü ve fiyat (çeker), Tükendi (yazar), masa QR siparişi ve garson çağrısı; online sipariş ve karaoke yalnız Tuzla | var, kalacak | **var, kalkacak** | **kurulum yanlışlıkla veriyor** |
| Panel ↔ site | Menü okuma, fiyat ve şube fiyatı yazma, Tükendi (Tuzla), online satış, 29 Kasım'dan beri kalem açma | var | şube fiyatı | yok |
| Panel → kasa | Ürün ve fiyat | yalnız site üzerinden | yalnız site üzerinden | **yok** |

Koddaki dayanaklar:
- Panelde ürün şubeye ait değil: `products` tablosunda şube yok (`src/server/db/schema.ts`); şubeye göre değişen tek şey
  sitede tutulan şube fiyatıdır.
- Panelin kasaya giden yolu yok; ürün ve fiyat kasaya yalnız siteden gelir (kasa deposu `server/sync/laffogato-menu.ts`).
- Kasada siteden gelen ürün (`extSource = 'laffogato'`) site bağı kapansa da kasada düzenlenemez (kasa deposu
  `server/routes/admin.ts`: `synced = p.extSource === 'laffogato'`).
- Kurulum kodu her kasaya site adresini ve anahtarını verir (`src/lib/asilpos/kurulum.ts` › `kurulumBaglantilari`).
- Marina'nın siteyle paylaştıkları: ortak menü ve fiyat, Marina'nın şube fiyatı satırları, Marina'nın Satışta / Tükendi
  satırları, Marina kasasının bastığı masa kartlarındaki QR (o masadan verilen sipariş ve garson çağrısı sitededir),
  sitenin Ziyaret sayfasındaki tanıtım kartı.

## 3. Eksikler

| # | Eksik | Nerede | Boyut |
| --- | --- | --- | --- |
| E1 | Kurulum site bağını yalnız Tuzla'ya vermeli; bağlantı yanıtı da. Arayüzde açma anahtarı yok | panel | küçük |
| E2 | Panelin sitede açtığı kalem Tuzla'nındır: öteki şubelerde satışa kapalı doğmalı (Marina kasasına gitmesin) | site | küçük |
| E3 | Panelde ürünün şubesi: her şubenin kendi ürün listesi ve fiyatı; liste, reçete, maliyet ve raporlar şube kapsamıyla; bir şube öbürünün ürününü görmez | panel | büyük, göç var |
| E4 | Panelden kasaya ürün ve fiyat (sitesiz şube): panel → Uzaktan bulutu → kasa, var olan komutlarla (`urun.ekle`, `urun.duzenle`, `urun.kaldir`); panel ürünü kasa ürününün kimliğiyle eşleşir; panelde "Bekliyor → Uygulandı"; hedef bir dakika | panel, Uzaktan bulutu, kasa | büyük |
| E5 | Kasada "siteden ayır": siteden gelen ürünleri yerel ürüne çevirir (ad, fiyat, KDV, kategori ve satış geçmişi korunur), site bağını kapatır; tek işlem, önce yedek, denetim kaydı, gün kapalıyken | kasa | orta |
| E6 | Sitede Marina'nın izleri: kasa yetkisi (yalnız `tuzla` kalır), şube fiyatı ve Satışta satırları, masa kodları. Ziyaret sayfasındaki tanıtım kartı kalır | site | küçük |
| E7 | Panelin "Şube fiyatı" ekranı siteye yazar: Marina için kalkar, Marina'nın fiyatı E3 ve E4 yolundan | panel | orta |
| E8 | Ekranlarda ve belgelerde "site" ve "uygulama" yalnız Tuzla kapsamında görünür | üç depo | küçük, her adımda |

## 4. Sıra

**Aşama 0 (29 Kasım, sürüyor): Tuzla'nın yolu.** Sitede kalem açma ucu (site #304, canlıda); panelde "Sitede de
satılsın" (yalnız şube seçimi Tümü ya da Tuzla iken görünür); kasada yeni ürün bir iki dakikada (kasa #211); E2.
Bitince: Tuzla'ya ürün panelden eklenir; siteye, uygulamaya ve Tuzla kasasına kendiliğinden gider, Marina kasasına
gitmez. Marina'ya ürün bu aşamada kasadan ya da telefondan eklenir (Uzaktan › Menü › Ürün ekle; düzenle ve kaldır kasa
#208 ile); panelde aynı adla açılan ürün maliyet için eşleşir.

**Aşama 1 (haftalık limit yenilenince): temel.** Önce tarihli iş (sitenin e-Arşiv'i, 10 Aralık; KALANLAR.md O2). Sonra
E1 ve E3–E5'in kısa tasarımı (koda bakarak: panelin ürün modeli, kasa ürünüyle eşleme, komutların hızı ve bulutun
bütçesi).

**Aşama 2: standart yol.** E3 → E4. Marina'da denenir: site bağı açıkken, yalnız Marina'nın kendi (kasa) ürünlerinde.
Bitti ölçütü: panelde Marina kapsamında eklenen ürün Marina kasasında bir dakikada görünür, Tuzla'da ve sitede görünmez.

**Aşama 3: Marina'nın siteden ayrılması** (E5, E6, E7). Sahibin açık onayıyla, gün kapalıyken, yedek alınarak; geri
dönüş yolu yedekten. Öncesinde Marina'da hiçbir şey kesilmez.

**Aşama 4: satış.** Yeni şube kurulumu konsoldan, yazılıma dokunmadan (sihirbaz, saha rolü, rehber); yeni şube sitesiz
standart yolla doğar.

## 5. Marina ayrılınca ne değişir

- **Kalır:** bütün ürünler ve fiyatlar (kasada yerel ürüne çevrilir), satış geçmişi ve raporlar, panele gün sonu,
  Uzaktan, konsol.
- **Gider:** masa kartlarındaki QR ile sipariş ve garson çağrısı (Marina'nın masaları sitededir); siteden kendiliğinden
  gelen menü ve fiyat (yerine panel ve kasa); panelin "Şube fiyatı" ekranı; Marina'nın Tükendi'sinin siteye yazılması.
- **Karar sahibin:** Marina'da masa QR'ı kullanılıyorsa ayrılmadan önce ne olacağı (bkz. §7).

## 6. Kararlar

| # | Karar | Gerekçe |
| --- | --- | --- |
| P1 | Ürün "Asil": panel ve kasa (telefonda Uzaktan), konsoldan kurulur. Site ve uygulama Tuzla Köşk'e özel ek | Sahibin tarifi |
| P2 | Site bağı yalnız `tuzla`; Marina planlı geçişle ayrılır; yeni şubede hiç açılmaz, arayüzde anahtarı yok | Sahibin tarifi; menu-yonetimi.md K25'i değiştirir |
| P3 | Her şubenin ürünü ve fiyatı kendi; panelde ürün şubeye aittir | "Marina ayrı ürün, Tuzla ayrı ürün"; satılan şubeler birbirinin verisini görmemeli |
| P4 | Sitesiz şubede ürünün işleyen kopyası kasadadır; panel uzaktan yazar (komut), kasa uygular ve listesini panele bildirir. İki ayrı ana kopya tutulmaz | Kasa internetsiz de satar; var olan komut yolu yetkiyi ve denetim kaydını taşır |
| P5 | Canlı şubede kesinti yok: Marina'da sıra E3 → E4 → deneme → ayrılma | "Bir sorun olmasın" |
| P6 | Tuzla'da bugünkü düzen kalır: tek kaynak site, panel siteye yazar, kasa siteden alır | Uygulama ve web siteden satar |

## 7. Açık sorular (önerilen yanıtla; yanıt gelene dek öneri geçerli)

1. **Marina'da masa QR siparişi ve garson çağrısı kullanılıyor mu?** Öneri: kullanılmıyorsa Aşama 3'te kalkar;
   kullanılıyorsa ayrılma, yerine konacak çözüm kararlaştırılana dek bekler.
2. **İki şubede de satılan ürün** (aynı kahve) panelde nasıl durur? Öneri: reçete ve maliyet tek "ürün kartı"nda ortak,
   satış ve fiyat şube başına; E3'ün tasarımında netleşir.
3. **Yeni müşteriler aynı panelde şube olarak mı açılır?** Bugünkü yön bu (şube hesabı, şube ayrımı testleri). E3 bunun
   da önkoşuludur: müşteriler birbirinin ürününü, fiyatını ve maliyetini görmemeli.
