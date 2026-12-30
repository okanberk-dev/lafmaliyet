# Plan: her şubenin kendi menüsü ve fiyatı; site ve uygulama L'Affogato'nun şubelerinde, satılan şubelerde yok

Sahibin sözleri (29 Kasım 2026, sırasıyla; kelimesi kelimesine):

1. "Sitede satılsın sadece Tuzla için olacak, başka hiçbir şubede olmayacak."
2. "Marina ayrı ürün ekleyeceğim, Tuzla ayrı ürün ekleyeceğim. Sadece Tuzla Köşk kısmı laffogato.net site ile, Tuzla Köşk
   şube ve mobil uygulama ile uyumlu olacak ama Marina için uyumlu olmayacak. Bu programı satacağımız için başka hiçbir
   şube de site ve mobil uygulama ile uyumlu olmayacak ama panel (ladmin) ile uyumlu olacak, çünkü satarken ladmin ve
   AsilPOS olarak satıyoruz. Yönetim konsolu (yonetim.laffogato.net) ile zaten bağlı olacak. Bunları düşün: bağlantılı mı
   değil mi, olmayanları çöz, bir sorun olmasın; bundan sonra planlı programlı ilerleyelim."
3. "Garson çağırma ikisinde de yok, deaktif edebilirsin. QR ile sipariş Marina'ya da gelecek; bu yüzden Marina'daki
   müşteriye Marina fiyatlarını, Marina menüsünü göstermen lazım; farklı ürünler olabilecek iki yerde. Bunu konuma göre
   otomatik yap ama yine şube seçimi de fiyatlara girince uygulamada gösterilsin, seçilsin; sitede de aynı şekilde."

4. "lafpos.laffogato.net menü'den eklediğim ürüne foto ekleme de ekle ve buradakileri de ladmin ile bağlantılı yap; eğer
   Tuzla ise site ve uygulama ile de bağlantılı olsun, Marina da aynı şekilde (site hariç); sattığımız şubeler de sadece
   ladmin ile bağlantılı olacak."

5. "Kasa menüyü her zaman ladmin'den alsın, veya lafpos.laffogato.net kısmına da ekleyince oradan alsın; ama buraya eklenen
   ürün ladmin'de de gözüksün."

6. "laffogato.net e-ticaret sitesi için de ben ayrıca onun menüsüne ulaşayım, köprü yapmana gerek yok, menüyü girebileyim;
   daha iyi olursa böyle yap ve şu andaki gibi laffogato.net e-ticaret sitesini bırakabilirsin menü olarak. Ama lafmobil
   uygulaması için olan menüyü de ladmin'de güncelleyince güncellensin otomatik, unutma."

7. (Sorulara yanıt, 14:50) "Marina'nın ürünleri sadece uygulamada görünsün; ayrım yapılabilsin, Tuzla ya da Marina olarak;
   konuma göre otomatik doğru menü açılsın. Gel-al, kurye, kargo Marina'da da olsun. Şubeye göre fiyatlandırma önemli.
   'Uber' Trendyol Go Yemek. Fiş: fiş yazıcısı. Trendyol anahtarları Tuzla'nın."

Bu belge o sözlerin planıdır. Kod değişmedi; her adım ayrı PR. [menu-yonetimi.md](menu-yonetimi.md) menü akışını anlatır
ve geçerlidir. Belgenin ilk sürümü (29 Kasım 13:10) 2. sözü "Marina siteden ayrılır" diye okumuştu; 3. söz bunu
düzeltti: Marina sitede ve uygulamada kalır, kendi menüsü ve fiyatıyla. Marina'da hiçbir şey kesilmedi.

## 1. Anlaşılan düzen (sahip 29 Kasım'da onayladı: "Evet, doğru")

- L'Affogato'nun iki şubesi de mobil uygulamadadır, **ayrı menü ve ayrı fiyatla**; laffogato.net web sitesi Tuzla'nındır
  (7. söz): Tuzla'nın ürünü Marina'da,
  Marina'nın ürünü Tuzla'da kendiliğinden görünmez (2. sözdeki "Marina için uyumlu olmayacak": Tuzla'nın sitedeki
  menüsü Marina'ya uygulanmaz).
- Müşteri bulunduğu şubenin menüsünü ve fiyatını görür: konuma göre kendiliğinden; uygulamada menüye girerken
  şube seçimi de gösterilir ve değiştirilebilir.
- Masadaki QR ile sipariş iki şubede; garson çağırma ikisinde de kapalı.
- Online sipariş (gel-al, kurye, kargo) iki şubede (7. söz; ilk öneri "yalnız Tuzla" idi); Marina'nın menüsü ve siparişi
  yalnız uygulamada, web sitesi Tuzla'nın kalır. Karaoke rezervasyonu yalnız Tuzla'da.
- Satılan şubeler (başka işletmeler): yalnız panel ve kasa (telefonda Uzaktan), konsoldan kurulur; site ve uygulama
  yok, açılmaz.
- Ürün nereden eklenirse eklensin (panel, telefon, kasa) şubenin bağlı olduğu her yere gider (4. söz): her şubede
  panele; Tuzla'da siteye ve uygulamaya da; Marina'da uygulamaya ve masa QR menüsüne (4. sözdeki "site hariç": web
  sitesinde satışa çıkmaz diye okundu); satılan şubede yalnız panele.

| | Tuzla Köşk | Marina | Satılan her yeni şube |
| --- | --- | --- | --- |
| Asil yönetim paneli, AsilPOS kasa, Uzaktan, Yönetim konsolu | var | var | var |
| Site ve uygulamada menü ve fiyat | kendi | kendi | yok, açılmaz |
| Masadaki QR ile sipariş | var | gelecek | yok |
| Online sipariş (gel-al, kurye, kargo) | var (web ve uygulama) | gelecek (yalnız uygulama) | yok |
| Karaoke rezervasyonu | var | yok | yok |
| Garson çağırma | kapalı | kapalı | yok |

## 2. Bugün ne neye bağlı (29 Kasım, koddan)

| Bağlantı | Ne taşır | Durum |
| --- | --- | --- |
| Kasa → panel | Gün sonu paketi (satış, ödeme, Z, kasa raporu), kurulum kodu, açılış akışı | Her şubede var |
| Konsol → kasa | Şube, kasa anahtarı, kurulum, kasa programı ve geçiş günü | Her şubede var |
| Kasa ↔ Uzaktan | Özet, komutlar (personel, rol, Tükendi, kasa ürünü ekle / düzenle / kaldır, servis, gün sonu), güncelleme | Her şubede var |
| Kasa ↔ site | Menü ve fiyat (çeker), Tükendi (yazar), masa QR siparişi ve çağrısı; bugün online sipariş ve karaoke yalnız Tuzla (online sipariş Marina'ya da gelecek) | Tuzla ve Marina'da var; kurulum bağı her yeni kasaya da veriyor (kapatılacak) |
| Panel ↔ site | Menü okuma, fiyat ve şube fiyatı yazma, Tükendi (Tuzla), online satış, 29 Kasım'dan beri kalem açma | Var |
| Panel → kasa | Ürün ve fiyat | Yalnız site üzerinden; sitesiz şube için yol yok |

Koddaki dayanaklar:
- Sitede şubeye göre iki şey var: "Satışta / Tükendi" (`menu_item_availability`) ve fiyat (`menu_item_branch_prices`).
  "Bu ürün bu şubenin menüsünde hiç yok" kavramı yok: menü tektir, şube yalnız kapatabilir.
- Uygulamanın menü ucu şubeyi tanır (`/api/mobile/v1/menu?branch=`), masa QR'ı masanın şubesinin fiyatını gösterir; ama
  uygulamada ve web menüsünde şube seçimi ve konum yok, şubesiz menü Tuzla'nındır.
- Garson çağırma sitede tek anahtardır (sitenin paneli › Uygulama ayarları › "Masadan garson çağırma açık";
  `tableCallsEnabled`), iki şubeyi birlikte açar kapatır; panelde şubenin "Garson çağır" özelliği ayrıca durur.
- Panelde ürün şubeye ait değil (`products` tablosunda şube yok); Yeni ürün siteye yalnız ana şube için yazabilecek
  (panel "Sitede de satılsın", sürüyor).
- Kurulum kodu her kasaya site adresini ve anahtarını verir (`src/lib/asilpos/kurulum.ts` › `kurulumBaglantilari`).

## 3. Eksikler

| # | Eksik | Nerede | Boyut |
| --- | --- | --- | --- |
| E1 | Kurulum site bağını yalnız L'Affogato'nun iki şubesine (`tuzla`, `marina`) vermeli; satılan şubede kapalı doğar, arayüzde açma anahtarı yok | panel | bitti |
| E2 | Panelin sitede açtığı kalem yalnız kendi şubesinde açık doğmalı (bugün: ana şube; site #305 ile yapıldı) | site | bitti |
| E3 | Sitede şubenin menüsü: kalemin hangi şubelerde satıldığı kalıcı bir bilgi olmalı (bugün yalnız geçici "Tükendi" var). Uygulama, web, masa QR'ı, kasa ve panel onu okur; kasada "Tükenenler" listesi öteki şubenin ürünüyle dolmaz | site (göç), kasa, panel | orta |
| E4 | Panelde "hangi şubede satılacak": Yeni üründe şube seçimi (Tuzla, Marina ya da ikisi); Marina'nın ürünü panelden siteye Marina için açılır ve Marina kasasına gider; ürün listesi ve fiyat şube kapsamıyla | panel, site | bitti |
| E5 | Müşteri yüzünde şube (yalnız uygulama; 7. söz): konumdan kendiliğinden ve elle şube seçimi, seçilen şubenin menüsü ve fiyatı; web menüsü Tuzla'nın kalır (uygulama ayrı depo, mağaza sürümü gerekir) | site, uygulama | orta |
| E6 | Garson çağırma iki şubede kapatılır: sitede tek anahtar (sahip tek dokunuşla kapatabilir); panelde iki şubenin "Garson çağır" özelliği; kasada çağrı zili görünmez | site ayarı, panel | küçük |
| E7 | Marina'da masa QR siparişi: masa kartlarını Marina kasası basar, sipariş Marina kasasına düşer (21 Kasım'dan beri var); müşteriye Marina'nın menüsü ve fiyatı (E3) | site, kasa | E3'e bağlı |
| E8 | Satılan (sitesiz) şube için panelden kasaya ürün ve fiyat: panel → Uzaktan bulutu → kasa, var olan komutlarla; panelde her şube yalnız kendi ürününü görür | panel, Uzaktan bulutu, kasa | büyük |
| E9 | Ekranlarda ve belgelerde "site" ve "uygulama" yalnız L'Affogato'nun şubelerinde görünür | üç depo | küçük, her adımda |
| E10 | Telefondan (Uzaktan › Menü) eklenen ürüne fotoğraf: Ürün ekle ve Düzenle'de fotoğraf alanı. Kasada `urun.gorsel` komutu var, düğmesi yok ve yalnız sitenin adresini kabul ediyor; görselin siteden bağımsız duracağı yer (satılan şubede de çalışmalı) tasarımda | kasa, Uzaktan bulutu, panel | bitti |
| E11 | Telefondan ve kasadan eklenen ürün her yere bağlı: panelde de açılır (kimlikle eşleşir, adla değil); Tuzla'da siteye ve uygulamaya da; Marina'da uygulamaya ve QR menüye; satılan şubede yalnız panele | kasa, Uzaktan bulutu, panel, site | büyük |

## 4. Sıra

**Aşama 0 (29 Kasım, bitti: site #304 ve #305, panel #204 ve #210, kasa #211): Tuzla'nın yolu.** Sitede kalem açma ucu (site #304) ve yeni kalemin öteki şubede kapalı
doğması (site #305): canlıda. Panelde "Sitede de satılsın" (şube seçimi Tümü ya da Tuzla iken) ve kasada yeni ürünün
bir iki dakikada gelmesi (kasa #211): sürüyor. Bitince Tuzla'ya ürün panelden eklenir; siteye, uygulamaya ve Tuzla
kasasına gider, Marina'ya gitmez. Marina'ya ürün bu aşamada kasadan ya da telefondan eklenir (Uzaktan › Menü › Ürün
ekle): kasada satılır, masa QR menüsünde henüz görünmez.

**Aşama 1 (haftalık limit yenilenince): temel.** Önce tarihli iş (sitenin e-Arşiv'i, 10 Aralık; KALANLAR.md O2). Sonra
E6 (garson çağırma) ve E1; ardından E3, E4 ve E5'in ortak tasarımı (site, panel, kasa ve uygulama birlikte).

**Aşama 2: kasa menüyü panelden alır (§8) ve şubenin menüsü.** §8'in adımları 1–4, içinde E3 ve E4; sonra E11 ve E10. Bitti ölçütü: panelde Marina için eklenen ürün Marina kasasında bir iki dakikada
ve Marina'nın masa QR menüsünde görünür; Tuzla'da, webde ve uygulamanın Tuzla menüsünde görünmez.

**Aşama 3: müşteri yüzü.** E5 (uygulama sürümü; web menüsü Tuzla'nın kalır), E7 (Marina'da masa QR siparişi) ve Marina'da online sipariş
(KALANLAR.md Ş-E12).

**Aşama 4: satış.** E8 ve yeni şube kurulumu konsoldan, yazılıma dokunmadan (sihirbaz, saha rolü, rehber); satılan şube
sitesiz standart yolla doğar.

## 5. Kararlar

| # | Karar | Gerekçe |
| --- | --- | --- |
| P1 | Satılan ürün "Asil": panel ve kasa (telefonda Uzaktan), konsoldan kurulur. Site ve uygulama L'Affogato'nundur; satılan şubede yok | Sahibin 2. sözü |
| P2 | Site bağı yalnız `tuzla` ve `marina`; başka her kurulumda kapalı doğar, arayüzde anahtarı yok (menu-yonetimi.md K25) | 2. ve 3. söz |
| P3 | Her şubenin menüsü ve fiyatı kendi; sitede ve panelde ürün şubeye bağlanır. İki şubede de satılan ürün tek kayıt, şubeye göre fiyatla kalır | "Marina ayrı ürün, Tuzla ayrı"; "farklı ürünler olabilecek" |
| P4 | Müşteri yüzünde şube konumdan önerilir, elle her zaman seçilebilir; seçilmemişse ve konum yoksa Tuzla | 3. söz |
| P5 | Online sipariş iki şubede (Marina'da yalnız uygulamadan); karaoke yalnız Tuzla; masa QR siparişi iki şubede; garson çağırma kapalı; web menüsü Tuzla'nın | 3. ve 7. söz |
| P6 | Canlı şubede kesinti yok; her adım tek başına yayına çıkar ve geri alınabilir | "Bir sorun olmasın" |
| P7 | Sitesiz şubede ürünün işleyen kopyası kasadadır; kaynağı paneldir (§8 ile netleşti: kasa menüyü panelin ucundan alır, ayrı Uzaktan yolu kurulmaz) | Kasa internetsiz de satar |
| P8 | Her şubenin kasası menüyü ve fiyatı panelden alır; Uzaktan'dan ve kasadan eklenen ürün panelde de görünür; laffogato.net panelin beslediği yüzdür (§8). menu-yonetimi.md K1'i kasa için değiştirir; P6 aynen geçerli | Sahibin 5. sözü; satılan ürün panel ve kasa olduğu için tek yol |
| P9 | laffogato.net'in web menüsü ile uygulamanın menüsü tek kayıt olarak kalır ve panel onu besler; sitenin paneli elle giriş için açık kalır; uygulamaya ayrı menü açılmaz | Sahibin 6. sözü: uygulama panelle kendiliğinden güncellenmeli, web sitesi olduğu gibi kalabilir; iki ayrı menü ayrışırdı |

## 6. Bugün ürün nasıl eklenir

- **Tuzla:** Asil yönetim paneli › Ürünler › Yeni ürün › "Sitede de satılsın" (şube seçimi Tümü ya da Tuzla).
- **Marina:** kasadan ya da telefondan (Uzaktan › Menü › Ürün ekle; düzenle ve kaldır kasa #208 ile). Panelden Marina'ya
  ürün Aşama 2'de.
- **İki şubede de satılacak yeni ürün:** Tuzla için panelden açılır; Marina'ya Aşama 2'ye dek ayrıca kasadan ya da
  telefondan eklenir (Tuzla için açılan kalem Marina kasasında hiç oluşmaz).
- **Panelde daha önce açılmış, siteye bağlı olmayan ürün:** ürün kartı › Site menüsü › "Sitede aç ve bağla" (panel #210).

## 8. Kasa menüyü panelden alır (sahibin kararı, 29 Kasım 14:00; 5. söz)

**Onay (29 Kasım 14:25):** sahip "tek kayıt panelde, iki ekran (panel ve AsilPOS Uzaktan), kasa panelden alır" önerisini
onayladı: "bence bu şekilde önerdiğin gibi yap". Aynı ürünü iki yerden değiştirince son yazan geçerlidir; kimin ne zaman
değiştirdiği geçmişte görünür. Kasa çevrimdışıyken iki yerde değişen fiyatta panelinki geçer (tasarımda netleşir). Yeni
eklenen şubede site ve uygulama yok: kurulum site bağını vermez, şube uygulama siparişi ve masa çağrısı olmadan doğar
(E1; panel dalı `yeni-sube-sitesiz`).

**Karar (P8):** her şubenin kasası (AsilPOS) menüsünü ve fiyatını Asil yönetim panelinden (ladmin) alır. AsilPOS Uzaktan'dan
(lafpos.laffogato.net) ya da kasadan eklenen ürün de panelde görünür. laffogato.net (web sitesi ve uygulama) menünün
kaynağı olmaktan çıkar, panelin beslediği bir yüz olur: Tuzla'nın web ve uygulama menüsü, iki şubenin masa QR menüsü.
Bu, [menu-yonetimi.md](menu-yonetimi.md) K1'i ("tek kaynak site") kasa için değiştirir; §5'teki P6 (canlı şubede
kesinti yok) aynen geçerlidir; satılan
şubenin yolu (E8) ile L'Affogato'nun yolu tek yola iner.

**Bugün:** kasa menüyü laffogato.net'ten çeker (kasa deposu `server/sync/laffogato-menu.ts`); panelde açılan ürün ancak
laffogato.net'te de açılırsa kasaya gider (29 Kasım'da sahibin "Java" ürünü bu yüzden kasada görünmedi). Panelin kasaya
menü veren bir ucu yok; panelde ürün şubeye ait değil.

**Hedef akış:**

| Nereden | Nereye yazar | Kasa nasıl alır |
| --- | --- | --- |
| Panel (ladmin) | Panelin kendi kaydına; Tuzla ve Marina için laffogato.net'e de (web, uygulama, QR) | Panelden: şubenin menü ucu ve değişiklik işareti |
| AsilPOS Uzaktan | Panele (panel ucu; ürün panelde görünür) | Panelden, aynı yolla |
| Kasa (Yönetim › Ürünler) | Kasaya hemen; panele bildirilir (internet yoksa sıraya girer) | Zaten kasada |

**Adımlar (sırayla; her biri ayrı PR, canlı şubede kesinti yok):**

1. **Tasarım** (koda bakarak, kısa belge): panelde şubenin ürünü ve fiyatı (E3, E4 ile aynı model); kasanın menü ucu
   (`GET`, şubenin kasa anahtarıyla imzalı; ürün kimliği, ad, kategori, KDV, M ve L fiyatı, satılıyor mu, sıra, görsel
   adresi; laffogato.net'e bağlı üründe sitenin kalem kimliği de, online siparişi eşlemek için); değişiklik işareti ve
   hızı (hedef bir dakika; panelin ve bulutun istek bütçesi ölçülerek: kasa bugün panele 10 dakikada bir, Uzaktan'a 5
   dakikada bir soruyor); kasada ürünün kaynağı ve kimliği (`extSource`, `extId`; laffogato.net kimliği ayrı sütuna);
   çakışma kuralı (kasa çevrimdışıyken iki yerde değişen fiyat).
   **Yazıldı:** [kasa-menu-panelden.md](kasa-menu-panelden.md) (29 Kasım 2026; sonraki adımların PR listesi §11'de).
2. **Panel:** şubenin menü ucu ve işareti; ürünün şubesi ve şube fiyatı panelde.
3. **Kasa:** panelden menü eşitlemesi (yeni kaynak); önce yalnız panelden gelen yeni ürünler için, laffogato.net eşitlemesi
   yanında çalışır (iki kaynak çakışmaz: ürün hangi kaynaktansa ondan güncellenir).
4. **Geçiş, şube şube:** kasadaki laffogato.net kaynaklı ürünler panel ürünlerine eşlenir (panelde bağ zaten var:
   `siteMenuId`); kasa o şubede menüyü yalnız panelden alır; laffogato.net ile kasa arasında menü çekimi kapanır, sipariş,
   masa QR'ı ve Tükendi bağlantısı kalır. Önce Tuzla ya da Marina'dan biri, gün kapalıyken, yedekle.
5. **Uzaktan:** Menü sekmesinin ekle, düzenle, kaldır işlemleri panele yazar (panel ucu); fotoğraf (E10) aynı adımda.
6. **Kasa → panel:** kasada eklenen ürün panele bildirilir (E11).
7. **laffogato.net:** panelin beslediği yüz: kalem açma ucu var (site #304); kaldırma ve ad (menu-yonetimi.md C1, E1).

**Web sitesinin menüsü ve uygulamanın menüsü (sahibin 6. sözü; karar P9):** laffogato.net'in web menüsü, mobil
uygulamanın (lafmobil) menüsü ve masa QR menüsü bugün aynı kayıttan okunur (sitenin `menu_items` tablosu; uygulama
`/api/mobile/v1/menu`). Sahip web sitesinin menüsünün olduğu gibi kalabileceğini ve sitenin kendi panelinden
(laffogato.net/admin) elle girebileceğini, ama uygulamanın menüsünün panelde güncellenince kendiliğinden güncellenmesi
gerektiğini söyledi. Karar: **tek kayıt korunur ve panel onu besler**. Böylece panelde değişen ürün uygulamada
kendiliğinden değişir (uygulama sürümü gerekmez; birkaç dakika), web sitesi de aynı kaydı gösterir; sitenin paneli elle
giriş için açık kalır ve oradaki değişiklik panele haber olarak döner (var olan ping). Uygulamaya ayrı bir menü kaydı
açılmaz: iki menü zamanla ayrışırdı. Bugün panelden siteye giden: fiyat, şube fiyatı, Tuzla'nın Tükendi'si ve (29
Kasım'dan beri) yeni kalem. Eksikler: ad ve kategori (menu-yonetimi.md E1), menüden kaldırma (C1, C2), şubeye göre
menü (E3, E4). Kabul ölçütü: panelde fiyatı, adı ya da menüde olup olmadığı değişen ürün uygulamada birkaç dakika içinde
değişir.

**Geçişe dek (bugünkü köprü):** panelde Yeni ürün › "Sitede de satılsın" ve ürün kartında "Sitede aç ve bağla"
(panel #210): ürün laffogato.net'e açılır ve Tuzla kasasına oradan gider.

## 7. Onaylananlar ve öneriyle ilerleyenler

1. İki şube de sitede ve uygulamada, ayrı menü ve ayrı fiyatla (§1): **onaylandı** (sahip, 29 Kasım: "Evet, doğru").
2. Gel-al, kurye ve kargo siparişi Marina'da da olacak: **sahibin yanıtı** (7. söz); KALANLAR.md Ş-E12.
3. İki şubede de satılan ürün tek kayıt, fiyatı şubeye göre: **sahibin yanıtı** ("şubeye göre fiyatlandırma önemli").
4. Marina'nın ürünü yalnız uygulamada görünür; uygulamada şube ayrımı ve konuma göre menü; web menüsü Tuzla'nın:
   **sahibin yanıtı** (7. söz).
