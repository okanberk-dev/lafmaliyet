# Perakende kataloğu (KP-20, 11 Aralık 2026)

**Sahibe kısa özet.** Mağaza şubesinin (bugün Kenya'daki perakende şubesi) ürünleri panelde kafenin ürünlerinden ayrı bir
listede tutulur: barkod, stok kodu, ad, renk ve ebat gibi çeşitler, kategori, satış ve liste fiyatı, vergi kodu, alış maliyeti
ve Kenya vergi dairesinin (KRA) istediği alanlar. Bu liste yalnız o şubenindir: Tuzla'nın ve Marina'nın ürünleri, fiyatları,
menüleri ve raporları hiç değişmez, kafe ekranlarında tek perakende ürünü görünmez. Bu adımda ekran yoktur; ürünleri girme
ekranı, toplu içe aktarma ve kasaya gönderme sonraki adımlardır. Planın bütünü kasa deposunda `docs/09-KENYA-PERAKENDE.md`
(KP-20 satırı).

## 1. Neden ayrı tablo

Kafenin ürünü (`products`) reçete, hammadde, maliyet hesabı, satış kalemi, site eşitlemesi ve şube menüsüyle bağlıdır; mağaza
ürününde bunların hiçbiri yok, onun yerine barkod, çeşit ve vergi kodu var. Aynı tabloya konsaydı kafenin her okuyucusu
(Ürünler & kârlılık, Fiyatlar, menü ucu, asistan, dışa aktarım, muhasebe paketi) perakende satırını süzmek zorunda kalırdı ve
bir süzgeci unutan ekran Madame Coco'nun ürününü L'Affogato'nun listesinde gösterirdi. Ayrı tabloda unutulacak süzgeç yok:
kafenin okuyucusu tabloyu hiç bilmez (§6 tarama testi).

Kafe tablolarına (ürün, kategori, hammadde, satış listesi) sütun ya da bağ eklenmedi. Tek bağ kasanın günlük satır tablosundan
gelir: gün alımında mağaza satırı kasanın gönderdiği perakende kimliğiyle bu kataloğa bağlanır (KP-20b, 17 Aralık 2026;
`pos_daily_sales.perakende_urun_id`, yalnız satırın kendi şubesinin ürünü; kasanın kimliği reddedilse de
`perakende_kimligi`'nde saklanır ve kimlikli satırda panelin ürünü hep boş; ayrıntı
[ASILPOS.md](ASILPOS.md) › Gün sonu › Mağaza satırı). Kasaya göndermek KP-22'nin, ekran KP-23'ün, toplu içe aktarma KP-21'in
işi.

## 2. Tablo: `perakende_urunler`

Göç `drizzle/0129_perakende_katalogu.sql` (yalnız ekleme: yeni tablo, dizinler, bağlar; önceki sürüme dönüş açık kalır).
Şema `src/server/db/schema.ts` `perakendeUrunler`. Tutarlar kafedeki gibi alt birimde tam sayıdır (ana birimin yüzde biri:
1.990 KES = 199000).

| Alan | Sütun | Zorunlu | Kural |
| --- | --- | --- | --- |
| şube | `branch_id` | evet | Şubeye bağ (`on delete restrict`: kataloğu olan şube silinemez); yalnız perakende şube |
| ad | `ad` | evet | 1–200 karakter; boşluklar sadeleşir |
| barkod | `barkod` | hayır | Boşluklar atılır, büyük harf (kasanın `barkodYaz`'ı); en çok 40; **şubede tekil** |
| stok kodu (SKU) | `sku` | hayır | Baş ve son boşluk atılır, iç boşluk teke iner, büyük harf (kasanın `urunKoduYaz`'ı); en çok 40; **şubede tekil** |
| grup kodu | `grup_kodu` | hayır | Aynı ürünün çeşitlerini bağlar (Beige ve Grey nevresim aynı grup); SKU gibi yazılır |
| nitelikler | `nitelikler` | boş dizi | `[{ name: "Colour", value: "Beige" }, { name: "Size", value: "200x220" }]`; en çok 8 çift, ad 30, değer 60; ad tekil (büyük-küçük harf ve Türkçe İ/ı ayrımı yok) |
| kategori yolu | `kategori_yolu` | hayır | `"Bedroom > Bed Linen > Duvet Covers"`; en çok 6 seviye, seviye 80 karakter; dizi de verilebilir; mağazada büyük-küçük harfi başka yazılmış aynı seviye varsa onun yazımıyla saklanır (aşağıda) |
| satış birimi | `satis_birimi` | `adet` | `adet`, `cift`, `takim`, `paket`, `metre`, `kg` (kasayla aynı kodlar; kod kalıcıdır, yeni birim sona eklenir) |
| satış fiyatı | `fiyat` | evet | KDV dahil, alt birimde, ≥ 0 |
| liste fiyatı | `liste_fiyati` | hayır | Üstü çizili fiyat: satış fiyatından küçük olamaz (eşit ya da boşsa indirim yok) |
| vergi kodu | `vergi_kodu` | hayır | Şubenin ülkesinin oranlarından biri (§7.1; Kenya: B %16, C %0, A muaf; Türkiye: oranın kendisi, 20, 10, 1 ya da 0); boşsa mağazanın KDV'si, o da seçilmemişse Kenya'da B, Türkiye'de ürün kasaya gitmez |
| alış maliyeti | `alis_maliyeti` | hayır | Alt birimde; yalnız yönetici okur ve yazar (§4) |
| menşe ülke | `mense_ulke` | hayır | KRA alanı; ISO 3166-1 alfa-2 biçimi (`TR`, `CN`) |
| ambalaj birimi | `ambalaj_birimi` | hayır | KRA alanı; bugün yalnız biçim (1–5 harf ya da rakam), KRA listesi eTIMS dalgasında |
| miktar birimi | `miktar_birimi` | hayır | KRA alanı; ambalaj birimi gibi |
| sınıflandırma kodu | `siniflandirma_kodu` | hayır | KRA ürün sınıflandırma kodu; bugün yalnız biçim |
| satışta | `aktif` | `true` | Satış dışı ürün listede kalır; kasaya satış dışı iner (`onMenu: false`, KP-22) |
| az kalan eşiği | `az_esigi` | hayır | 0–9999 tam sayı: ürün stokta bu kadar ya da daha az kalınca Stok özetinde az kalan sayılır; 0 hiç sayılmaz, boşsa mağazanın eşiği ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Az kalan eşiği). Kasaya gitmez |
| arşiv | `arsivlendi_at` | — | Silme yok, arşiv var (§3) |
| sürüm | `rev` | 1 | Her yazımda 1 artar; değişiklik yoksa ya da yalnız az kalan eşiği değiştiyse artmaz. KP-22'de kasaya değişikliği bildirir |
| kim, ne zaman | `olusturan_id`, `guncelleyen_id`, `created_at`, `updated_at` | — | Kullanıcı silinirse boşalır |

**Görünmeyen ve tam genişlikli karakter:** barkod, stok kodu ve grup kodunda görünmeyen karakter (sıfır genişlikli boşluk,
yumuşak tire, yön işareti, NUL gibi denetim karakterleri, varyasyon seçici ve Hangul dolgu harfi gibi göz ardı edilebilir
karakterler, braille boşluğu, birleştirici işaret, eşi olmayan vekil karakter) ve tam genişlikli ya da Latin olmayan harf ve
rakam ("８６８…", Kiril "О") reddedilir ("Barkodda görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden
yazın"). Barkod ayrıca yalnız yazdırılabilir ASCII alır (Code 128 ve EAN başka karakter taşımaz; Türkçe harf stok kodunda
serbest). Kopyalanan veride olur ve aynı görünen iki barkodu ayrı sayardı. Saklanan hâl kasanınkiyle aynı kalır (kasa bu
değerleri hiç almaz); kasanın normalleştirmesi değişmedi. Ad, nitelik ve kategoride yalnız denetim karakteri ve eşi olmayan
vekil karakter reddedilir (emoji serbest). Arama ve barkodla bulma metni
görünmeyen karakterlerden ayıklanır; sayfa numarası ve ürün kimliği sınır dışıysa (sonsuz, kesirli, çok büyük) ham veritabanı
hatası yerine varsayılan sayfa ya da "Ürün bu şubenin kataloğunda yok" döner; denetim karakterli şube kimliği "Şube
bulunamadı" alır.

**Kategorinin tek yazımı** (`KategoriYazimi`): yeni ürün, düzenleme ve içe aktarma yazılan yolu seviye seviye mağazanın yollarıyla
karşılaştırır (boşluk ve büyük-küçük harf ayırmaz; Türkiye'deki mağazada Türkçe harf kuralıyla) ve var olan yazımı saklar:
"bedroom > towels" kasada ikinci bir "Bedroom" grubu açmaz. Eski çift kategoriler birleştirilmez; iki yazım varsa birebir aynı
olan, yoksa ürünü çok olan alınır. Tek ürünü olan kategorinin yazımı o ürünün formundan düzeltilebilir.

Dizinler: `(branch_id, barkod)` ve `(branch_id, sku)` tekil (boş olanlar hariç, arşivdekiler dahil); `(branch_id, grup_kodu)`
ve kategori öneki araması için `(branch_id, kategori_yolu text_pattern_ops)`. Veritabanı kısıtları uygulamanın kurallarını
ikinci kez denetler (ad, kod uzunlukları, nitelikler dizi, fiyat ≥ 0 ve liste ≥ satış, maliyet ≥ 0, vergi ve KRA biçimleri).

**Kenya şilini tam şilin:** KES ondalıksız gösterilir (şube profilinde `kesir` 0) ve kasa tam birim ister; satış ve liste
fiyatı tam şilin olmalıdır ("Fiyat tam KES olmalı (bu para biriminde kuruş yok)").

**KRA alanları yalnız Kenya'da** (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya mağazaları ayrı): menşe ülke, ambalaj
ve miktar birimi ve sınıflandırma kodu Kenya vergi dairesinindir; Türkiye mağazasında karşılıkları yok. Koşul şubenin
ülkesinden (`branches.country`), arayüz dilinden değil; tek kural `kraAlanlariVar` (`src/lib/perakende/vergi.ts`): ürün
formu, Ürünler listesi, toplu işlem, içe aktarma, katalog dosyası ve veri katmanı ona bakar. Türkiye'de yeni ürüne ya da
düzenlemenin değişen alanına boş olmayan KRA değeri yazılmaz ("Vergi dairesi (KRA) alanları yalnız Kenya mağazasında
kullanılır"; `kraAlanHatasi`). Birleşmiş satıra değil yalnız değişen alanlara bakılır: boşaltmak serbest, gönderilmeyen
alan yerinde kalır, kayıtlı KRA değeri olan eski ürün kaydedilebilir. Gizlenen alanın kayıtlı değeri silinmez.

**Barkodun sağlaması:** EAN-13, EAN-8, UPC-A ve UPC-E biçimindeki barkodun sağlama hanesi denetlenir; tutmuyorsa ürün yine
yazılır, yanıta uyarı eklenir ("… barkodunun sağlama hanesi tutmuyor (EAN-13): yanlış yazılmış olabilir, etiketiyle
karşılaştırın"). Başka biçimler (mağazanın kendi kodu, Code 128) olduğu gibi kabul edilir. Bu yardımcı tek kopyadır
(`src/lib/gs1.ts`); okuyucu bileşeni de ([BARKOD.md](BARKOD.md) › Biçim ve sağlama hanesi) onu kullanır.

## 3. Tekillik ve arşiv

Barkod ve stok kodu şubede tekildir; başka mağazada aynı barkod serbesttir (aynı ürün iki mağazada farklı fiyatla satılır).
Çakışmada cümle çakışan ürünü adıyla söyler: "Bu barkod bu şubede başka bir üründe: Duvet Cover Set", "Bu stok kodu (SKU) bu
şubede başka bir üründe: …". Barkodun başka yazımı da çakışmadır (kasanın kuralı; [BARKOD.md](BARKOD.md) › Aynı barkodun
başka yazımı): 12 haneli `036000291452` ile 13 haneli `0036000291452`, 14 haneli koli kodu, UPC-E ile UPC-A karşılığı; cümle
öbür ürünün barkodunu da söyler ("…: Imported UPC Item (0036000291452)"). Ürün kendi barkodunu başka yazımına çevirebilir.
Yazım önce denetler; iki yazım aynı anda denetimi geçerse veritabanının tekil dizini (yalnız aynı yazım) ikinciyi durdurur ve
aynı cümle döner (ham veritabanı hatası kullanıcıya gitmez). Bu denetimden önce yazılmış iki yazımlı eski kayıtlar
değiştirilmez; okutmada ikisi birden tutarsa ürün bulunamadı sayılır, listede ikisi de görünür.

Ürün silinmez, arşivlenir: stok belgeleri (KP-46a) ve günün satırları (KP-20b; arşivdeki ürünün satırı da) ürüne bağlanır. Arşivdeki ürün
listede görünmez (süzgeçle görünür), barkodla bulunur, düzenlenemez ("Ürün arşivde: önce arşivden geri alın") ve barkodunu
ve stok kodunu tutar: aynı barkodla yeni ürün açılmaz, geri alınca çakışma çıkmaz. Arşivlemek ve geri almak `rev`'i artırır.
İçe aktarmanın geri alınması eklediği ürünü silmez, arşivler; sonraki içe aktarma geri almayla arşivlenmiş ve dokunulmamış
ürünü arşivden alır (§10.7).

## 4. Kim ne yapar

Yetenek `katalog.yonet` (`src/lib/roles.ts`, [ROLLER.md](ROLLER.md)): yönetici ve müdür. Personel kataloğu açamaz (Ürün bul'u
açar). Mağaza şubesinde kimin ne gördüğünün tam tablosu [MAGAZA-STOK.md › Kim ne görür, ne yapar](MAGAZA-STOK.md#14-kim-ne-görür-ne-yapar-kp-56)'da
(KP-56; tek kaynağı `src/lib/perakende/magaza-yetkileri.ts`). Katalogdaki kural:

- **Müdür** yalnız kendi şubesinin kataloğunu okur ve yazar. Başka şubenin kataloğunu hiçbir yoldan okuyamaz: liste, barkod,
  tek ürün ve yazım "Bu katalog Mombasa şubesinin; hesabınız Nairobi şubesinde" der; kendi şubesinin adresiyle başka şubenin
  ürün kimliği de bulunmaz.
- **Şubelerle sınırlı yönetici** ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)) kendi mağazasında yöneticinin bütün
  yetkisini taşır: dosyadan içe aktarır ve geri alır, alış maliyetini görür ve yazar. Başka mağazanın kataloğu adıyla ya da
  kimliğiyle açılmaz, ret mağazanın adını söylemez.
- **Fiyat:** müdür kendi mağazasının satış ve liste fiyatını yazar. Kafede fiyat değiştirmek yalnız yöneticinin işidir
  (Kullanıcılar ve roller tablosu); mağazada bu fark bilinçlidir ve sahibin yanıtını bekler (S13: müdür fiyatı yazsın mı,
  yoksa yalnız önersin mi; "yalnız yönetici" yanıtı `katalog.yonet`'ten müdürü çıkarır, tablo kendiliğinden değişir).
- **Alış maliyeti** yalnız yöneticinin yanıtındadır (panelde ürün maliyeti ve kâr yöneticinin); müdürün yanıtında alan hiç
  yoktur ve müdür maliyet yazamaz ("Alış maliyetini yalnız yönetici yazar").
- **"Tümü"** ve **kafe şubesi** reddedilir ("Perakende kataloğu tek mağazada açılır: önce şubeyi seçin", "Bu şube perakende
  şubesi değil: …"; mağazanın hesabında ret kafenin adını söylemez). **Kapalı şube**nin kataloğu okunur, yazılmaz.

Kişi oturumdan gelir; şube kimliği istemciden gelse de kişinin şubesiyle denetlenir. Bu adımda sunucu eylemi ve ekran yok
(KP-23 ekleyecek, kapısını `requireCan("katalog.yonet")` ile alıp kişiyi bu katmana verecek).

## 5. Veri katmanı

`src/server/perakende/katalog.ts` (yalnız sunucu): `katalogListele` (arama: ad ve nitelik değerleri içinde, harf
katlanmış ve eşanlamlılarıyla (§9.2), barkod tam ya da başka yazımı, stok kodu başı, grup kodu tam; kategori öneki: "Bedroom" kendisini ve "Bedroom > …"yı bulur, "Bedrooms"u bulmaz; durum: açık, satışta,
satış dışı, arşiv, hepsi; sayfa 50, en çok 200; ada göre Türkçe
harmanlamayla sıralı, aramada önce yakın eşleşme), `katalogAgaclari` (kategori ağacı: aramasız ve aramaya uyan sayılar), `adlaBul` (Ürün bul'un ad
araması; Barkodu düzelt arşivdekileri de ister, en sonda), `barkodlaBul` (okutulan metin kasanın kuralıyla çevrilir;
önce tam eşitlik, yoksa başka yazımdan yalnız tek ürün: `denkBul`, `src/lib/gs1.ts`), `urunGetir`,
`urunOlustur`, `urunGuncelle` (yama: gönderilmeyen alan değişmez, birleşmiş hâlin kuralı denetlenir), `urunArsivle` (arşiv ve
geri alma). Girdi `src/lib/perakende/katalog.ts`'teki Zod şemasıyla doğrulanır (tanınmayan alan reddedilir; düzenleme şeması
varsayılan uygulamaz).

**Bekleyen okutmalar:** yeni ürün, barkodu ya da satış birimi değişen ürün, arşivden alınan ürün ve içe aktarma, stok
belgelerinde ürününü bekleyen okutmaları aynı işlemde bağlar ve sonucu yanıtta söyler (`eslesme`; yoksa anahtar yok). Kural, kilit sırası ve geri alma
[MAGAZA-STOK.md](MAGAZA-STOK.md) › Bekleyen barkod'da.

Her yazım tek veritabanı işlemidir: satır, `rev` + 1 ve işlem geçmişi satırı birlikte. İşlem geçmişi (şubenin):
"Perakende ürünü eklendi", "Perakende fiyatı değişti" (eski → yeni, liste fiyatı dahil), "Perakende ürünü güncellendi" (değişen
alanların adı; Türkiye'de vergi kodu "KDV oranı" diye yazılır, `alanAdiMetni`), "Perakende ürünü arşivlendi", "Perakende
ürünü arşivden alındı"; içe aktarmanın özet satırları "Perakende içe aktarma" ve
"Perakende içe aktarma geri alındı" (§10.8).

## 6. Kafeyi koruyanlar

- **Tarama testi** (`tests/perakende-katalog.test.ts`): `src/` ve `scripts/` altında tabloyu ve veri katmanını yalnız izinli
  dosyalar anar (şema, veri katmanı, şube düzenlemesi, şube silme sayacı). İçe aktarmalar çözülerek bakılır: takma adlı
  (`@/server/perakende/…`), göreli (`../perakende/katalog`) ve dinamik içe aktarma aynı yakalanır; saf kurallar
  (`src/lib/perakende/`) her yerden içe aktarılabilir; kafenin okuyucuları (Ürünler, Fiyatlar,
  Satışlar, menü ucu, bağlantı, ürün maliyetleri ucu, dışa aktarım, muhasebe paketi, asistan, MCP) dokunmaz. Tek ayrım (0.166.0):
  asistanın okumaları mağazanın az kalan ürünlerinin listesini alır (ad, miktar, eşik; fiyat ve maliyet yok, yalnız stoğu açık
  mağazada). Menü ucunun
  çekirdeği (`src/server/asilpos/menu.ts`) KP-22'den beri izinli listededir: kataloğu yalnız iş türü perakende olan şubede
  okur; kafe dalında perakende tablolarına sorgu gitmediğini `tests/perakende-kasa-menu-db.test.ts` sorgu günlüğüyle denetler.
- **Altın test** (`tests/perakende-katalog-sabit-db.test.ts`): Tuzla'nın ve Marina'nın ürün listesi ("Tümü" dahil), kasaya
  giden menü ucu, bağlantı yanıtı ve profil düzenlemesinin kilit metinleri katalog yokken üretilen dosyalarla bayt bayt aynı;
  Nairobi'nin kataloğu doldurulunca da aynı. Siteye bağlı olmayan Türkiye şubesinin (Kapalı Şube) iş türü değişikliği de
  dosyada: katalog kilidi yalnız kataloğu olan şubeye bakar.
- **Şube profili kilidi:** kataloğunda ürünü olan (arşivdeki dahil) şubenin ülkesi, para birimi ve iş türü değişmez ("Şubenin
  perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez"; `src/server/actions/branches.ts`). Fiyatlar o para
  biriminde ve vergi kodları o ülkenindir. Ülkesi aynı kalıp perakendeye dönen şube kilitlenmez. Kilit yazım işleminde
  yeniden sorulur: şube düzenlemesi şube satırını `for update` ile kilitleyip kataloğa bakar, katalog yazımı aynı satırı
  `for share` ile okuyup iş türünü ve açıklığı yeniden denetler. Böylece iş türü kafeye dönerken kataloğa ilk ürün aynı anda
  yazılamaz (yarışta biri bekler ve öbürünün sonucunu görür).
- **Şube silme:** kataloğu olan şube silinmez, kapatılır (bağlı kayıt sayısına katalog da girer).
- **Yedek:** tablo tam yedeğe kendiliğinden girer (alış maliyeti dahil); kafenin dışa aktarımına ve muhasebe paketine girmez.
- **Asistan:** bu not geliştirici belgesidir, panel asistanının bilgi tabanına girmez (kafe sorularının yanıtı değişmesin);
  kullanıcıya dönük kısa paragraf [SUBE.md](SUBE.md)'de.

## 7. Kasaya giden alanlar (KP-22, 14 Aralık 2026)

Menü ucu (`GET /api/panel/pos/menu`) mağaza şubesinde kalemi bu tablodan kurar: uçtaki biçim ve kurallar
[ASILPOS.md › Mağaza kalemi](ASILPOS.md#mağaza-kalemi-kp-22-14-aralık-2026). Alanlar kasanın mağaza ürün alanlarıyla (AsilPOS
deposu `shared/urun-alanlari.ts`, KP-13; vergi kodu KP-6) aynı anlamda ve aynı sınırlardadır. Saf eşleme
`src/lib/perakende/kasa-menu.ts`, okuma `src/server/perakende/kasa-menu.ts`.

| Katalog | Uçtaki alan | Kasadaki ürün alanı |
| --- | --- | --- |
| `id` | `id` = `r<id>` | panel kimliği (kafenin rakamlı kimliklerinden ayrı) |
| `ad` | `name` | ad |
| `barkod` | `barcode` (boşsa yok) | barkod |
| `sku` | `sku` (boşsa yok) | stok kodu |
| `grup_kodu` | `grup` (boşsa yok) | grup kodu |
| `nitelikler` | `nitelikler` (boşsa yok) | nitelikler |
| `satis_birimi` | `birim` | satış birimi |
| `fiyat` | `priceMinor` (0 ise ürün gitmez) | fiyat |
| `liste_fiyati` | `listPriceMinor` (boşsa yok) | liste fiyatı |
| `vergi_kodu` | Kenya `taxCode` ve `kdv`; Türkiye yalnız `kdv` (boşsa mağazanın KDV'si; §7.1) | vergi kodu ve KDV |
| `kategori_yolu` | `category` (`rk-<yolun özeti>`; adı yolun kendisi, kategorisiz "Diğer" / "Other") | kategori |
| `aktif`, `arsivlendi_at` | `onMenu` (satışta ve arşivde değil) | satışta mı (arşivdeki ve satış dışı `false` ile iner) |
| `rev`, `updated_at` | `rev`, `updatedAt` | değişiklik işareti |
| `mense_ulke`, `ambalaj_birimi`, `miktar_birimi`, `siniflandirma_kodu` | gitmez | KRA alanları (eTIMS dalgası) |
| `alis_maliyeti` | gitmez (okunmaz bile) | — |
| `az_esigi` | `azEsigi` (ürününki; boşsa mağazanın seçtiği eşik; ikisi de yoksa alan yok) | kasa 0.103.0'dan beri okur; bilmeyen kasa yok sayar |

Kataloğa yazan her yol (ekle, düzenle, arşivle, arşivden al, toplu işlem, içe aktarmanın uygulanması ve geri alınması) ve
mağazanın KDV seçimi aynı işlemde şubenin menü işaretini oynatır; yazım yoksa oynatmaz. Yalnız az kalan eşiği yazıldıysa ürünün
`rev`'i ve `updated_at`'i artmaz ama işaret oynar: eşik kasaya kalemin `azEsigi` alanıyla gider. Kasa değişikliği bağlantı
sorusundan ve işaretin taşıyıcılarından öğrenir.

### 7.1 Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026)

Sahibin kararı (14 Aralık 2026): "KDV'yi şubeler kendi belirleyebilsinler. ve ülkeye göre de sen en güncel olanını
çekebilirsin". Kasa her kalemde bir KDV oranı ister; oran bundan sonra şöyle bulunur:

1. **Ürünün kendi oranı** (`vergi_kodu`; ürün formu, toplu işlem, içe aktarma). Göç yok: sütun zaten vardı.
2. Boşsa **mağazanın KDV'si**: mağaza şubesi (iş türü perakende) varsayılan oranını ülkesinin tablosundan seçer (şube ayarı
   `magaza.kdv`; Ürünler ekranının başındaki "Mağazanın KDV'si" kutusu ve Şube ayarları'nda aynı adlı kart). Yazan:
   Ürünler ekranında yönetici ve o mağazanın müdürü (`katalog.yonet`; başka şubenin müdürü, personel ve kafe şubesi
   reddedilir), Şube ayarları'nda yalnız yönetici (sayfa yalnız yöneticinin). Seçim işlem geçmişine "Şube ayarı" olarak
   yazılır ve aynı işlemde mağazanın menü işaretini oynatır (kasa ürünleri yeni oranla yeniden çeker); aynı seçim
   yazılmaz. Kafe şubelerine kart da ayar da yok, işaretleri oynamaz.
3. O da yoksa **ülkenin varsayılanı**: Kenya'da B (%16; kasanın da varsayılanı). Türkiye'de ülkenin varsayılanı yok: oran
   tahmin edilmez, kendi oranı olmayan ürün kasaya **gitmez** (günlükte `kdv_yok`). Ürünler ekranı bunu sayıyla söyler
   ("KDV oranı seçilmedi: kendi oranı olmayan N ürün kasaya gönderilmiyor") ve seçimi orada sunar; ev ve yaşam ürünlerinde
   genellikle kullanılan %20 genel oran listede ilk sıradadır.

Kayıtlı oran ülkenin tablosunda değilse (eski ya da elle yazılmış kayıt) kullanılmaz ve ekran yeniden seçtirir. Mağaza
kasanın kendi varsayılanından (Kenya B, Türkiye %10; AsilPOS deposu `shared/vergi.ts` `TR_VARSAYILAN_KDV`) başka bir oran
seçerse ekran şunu da söyler: kasada doğrudan açılan ürünler yine kasanın varsayılanıyla başlar, onların oranı kasada
seçilir. Türkiye'de kasanın kendi ürün formunda %1 yoktur (yalnız 0, 10, 20): mağaza %1 seçtiyse ekran %1'li ürünlerin
panelde açılmasını söyler. Kural `kdvGorunumu`nün `kasaVarsayilani` ve `kasaFormundaYok` alanları (`kasaNotu`).

**Kasaya giden:** Türkiye kalemi yalnız `kdv` taşır (0, 1, 10 ya da 20; kasanın Türkiye listesi), `taxCode` gitmez. Kenya
kalemi bugünkü gibi `kdv` ve `taxCode` taşır. Kural `src/lib/perakende/vergi.ts` (`gecerliKdvKodu`) ve
`src/lib/perakende/kasa-menu.ts` (`perakendeKdv`).

**Yazarkasa (Türkiye):** mağazanın ÖKC'sinde kullanılan her KDV oranı için bir departman tanımlı olmalı (özellikle %1;
çoğu kurulumda yalnız %10 ve %20 departmanı vardır). Bu, kasa tarafında kurulur; panel yalnız oranı gönderir.

**Oran tablosu** (yalnız panelin; kasanın profiline giden ülke tablosu `src/lib/sube-tipi.ts` › `ULKELER` değişmedi).
Oranlar **14 Aralık 2026** itibarıyla resmî kaynaktan denetlendi. Tablo kendiliğinden güncellenmez: oran değişirse
`src/lib/perakende/vergi.ts` elle güncellenir, bu bölümün tarihi de.

| Ülke | Kod | Oran | Ekrandaki adı | Dayanak |
| --- | --- | --- | --- | --- |
| Türkiye | `20` | %20 | %20 genel oran | KDV Kanunu md. 28; Cumhurbaşkanı Kararı 7346, Resmî Gazete 07.07.2023 sayı 32241, yürürlük 10.07.2023 |
| Türkiye | `10` | %10 | %10 indirimli oran | (II) sayılı liste; aynı Karar 7346; listenin kapsamı en son Karar 9126 ile değişti (Resmî Gazete 14.11.2024 sayı 32722) |
| Türkiye | `1` | %1 | %1 indirimli oran | (I) sayılı liste; 2007/13033 sayılı Karar (Resmî Gazete 30.12.2007 sayı 26742, yürürlük 31.12.2007) |
| Türkiye | `0` | %0 | %0 istisna | KDV Kanunu md. 13 ve 17 istisnaları (ör. 13/1-n basılı kitap, Kanun 7166, Resmî Gazete 22.02.2019) |
| Kenya | `B` | %16 | B · %16 genel oran | VAT Act 2013 s.5; 01.01.2021'den beri %16 (KRA duyurusu 1042) |
| Kenya | `C` | %0 | C · %0 sıfır oranlı | VAT Act Second Schedule; eTIMS vergi türü C (KRA OSCU/VSCU Specification v2.0) |
| Kenya | `A` | %0 | A · muaf | VAT Act First Schedule; eTIMS vergi türü A |

Kenya'nın E (%8, akaryakıt) ve D (KDV dışı) kodları bilerek sunulmaz: ev ve yaşam mağazasının satışında yeri yok.
Kaynak adresleri:

- https://www.resmigazete.gov.tr/eskiler/2023/07/20230707-11.pdf (Karar 7346)
- https://www.resmigazete.gov.tr/eskiler/2024/11/20241114-4.pdf (Karar 9126)
- https://www.resmigazete.gov.tr/eskiler/2007/12/20071230-4.htm (2007/13033 sayılı Karar)
- https://www.resmigazete.gov.tr/eskiler/2019/02/20190222-1.htm (Kanun 7166) ve https://gib.gov.tr/mevzuat/kanun/436 (KDV
  Kanunu'nun güncel metni)
- https://www.kra.go.ke/news-center/public-notices/1042-change-of-tax-rates (KRA duyurusu 1042)
- https://www.kra.go.ke/images/publications/OSCU_Specification_Document_v2.0.pdf (eTIMS vergi türü kodları)

14 Aralık 2026'ya dek Türkiye'de bu oranları değiştiren yeni bir karar yok (Resmî Gazete dizinleri 10.11.2024–14.12.2026
tarandı). Bir ürünün hangi orana girdiği (ör. ev tekstilinin bir kısmı) ürünün kendisine bağlıdır: mağazanın oranı
yalnız kendi oranı seçilmemiş ürünlere geçer; ayrık ürün formdan, toplu işlemle ya da içe aktarmayla kendi oranını alır.

## 8. Gelenler (hepsi ana dalda)

KP-20b (gün alımında perakende satırını bu kataloğa bağlamak; geldi, §1 ve [ASILPOS.md](ASILPOS.md) › Mağaza satırı), KP-21 (toplu içe aktarma; geldi, §10; KP-21b tedarikçi dökümü geldi, §10.14), KP-22 (menü ucunda perakende
kalemi; panel payı §7; kasa payı da geldi, kasa deposu `server/sync/panel-menu.ts`), KP-23 (ürün ekranı ve sunucu eylemleri; geldi, §9), KP-46a (stok belgesi ürüne bağlanır; [MAGAZA-STOK.md](MAGAZA-STOK.md)), KP-56 (rol tablosu; alış maliyetini
kimin gördüğü orada kesinleşti: yalnız yönetici; geldi, [MAGAZA-STOK.md](MAGAZA-STOK.md) §14), KP-52 (raf ve ürün etiketi; geldi, §9.10).

## 9. Ürün ekranı (KP-23)

Madame Coco'nun (ev tekstili, Kenya, KES, İngilizce) yaklaşık 3.500 ürünü bu ekranla yönetilir; mağaza çalışanı raftaki ürünü
okutup fiyatını, öbür renk ve ebatlarını ve son bilinen stoğunu görür. Okutma Zebra TC21'in DataWedge'iyle (klavye gibi
okuyucu, KP-47a) ya da telefonun kamerasıyla (Ürün bul'un okutma kutusunun yanındaki "Kamerayla okut" düğmesi, KP-47b;
[BARKOD.md](BARKOD.md) › Kamerayla okutma). Okutma kutusu elle yazmayı da alır.

### 9.1 İki ekran

| Ekran | Yol | Kim | Ne yapar |
| --- | --- | --- | --- |
| Ürünler | `/panel/magaza/urunler` (`/yeni`, `/[id]`) | `katalog.yonet`: yönetici, müdür | Liste, arama, kategori ağacı, yeni ürün, düzenleme, arşiv, toplu işlem, çeşitler, ürün geçmişi |
| Ürün bul | `/panel/magaza/urun-bul` | `katalog.yonet` ya da `stok.say`: yönetici, müdür, personel | Okut ya da adıyla ara, fiyat, çeşitler, son bilinen stok ve yer, son okutulanlar; düzenleme yok |

İkisi de mağaza ekranlarının kapısının arkasında (tek perakende şubesi, stok özelliği açık; `magazaKapisi`): kafede ve
"Tümü"de tek cümlelik boş durum, katalog tablosuna gidilmez. Personel Ürünler'e giremez (`canOpen`: `MAGAZA_YONETIM_PATHS`;
sayfa `requireCan("katalog.yonet")` ile ana ekranına yönler). Ekran kişinin dilinde, seçmemişse şubenin dilinde ([DIL.md](DIL.md); `src/lib/perakende/urun-metin.ts`;
İngilizcede Türkçe harf yok), fiyat şubenin para biriminde ve kesrinde (KES tam şilin), an şubenin saat diliminde
(Nairobi).

Kural veri katmanında (`src/server/perakende/katalog.ts`, `urun-bul.ts`) ve saf kuralda (`src/lib/perakende/urun-ekrani.ts`);
eylemler (`src/server/actions/magaza-urun.ts`) incedir: `requireCan`, kişi oturumdan, şube kişinin şubesiyle veri katmanında
denetlenir. Ret cümlesi Türkçe döner, ekran kendi dilinde yazar (`useHataMetni`; tablo kataloglardan kurulur, [DIL.md](DIL.md) › Hata iletileri).

### 9.2 Liste, arama ve ağaç

- **Arama** tek kutu: ad ve nitelik değerleri (renk, ebat; sözcüklerin her biri içinde geçmeli), barkod (tam ya da aynı barkodun başka yazımı: 12 haneli UPC-A
  13 haneli kaydı da bulur), stok kodu (başı) ya da grup kodu (tam). Okutulan ya da yazılıp Enter'a basılan kod bir ürünün
  barkoduyla tam tutarsa, tutmazsa başka yazımıyla yalnız tek ürün tutarsa ürün doğrudan açılır; yoksa liste aranır. Stok kodu
  burada doğrudan açmaz, listede başıyla aranır: "MC-01" MC-010 ve MC-011'i de getirir (Ürün bul'da stok kodunun tam eşleşmesi
  de açar; hiçbir şey tam tutmazsa stok kodunun ekrandaki yazımı, yani sondaki noktası olmadan, yalnız tek ürün tutuyorsa).
  Okuyucunun tuş patlaması kutu odakta değilken de yakalanır (`useBarkodOkuyucu`).
- **Harf katlaması:** arama Türkçe harf, büyük küçük harf ve aksan farkına bakmaz: "cift kisilik" "Çift Kişilik"i bulur.
  Ürünün adı ve rengi hiçbir yerde değişmez, tedarikçi dosyasındaki gibi yazılır.
- **Eşanlamlılar:** dili Türkçe olmayan mağazada İngilizce sözcük Türkçe adı ve rengi bulur ("duvet cover" → Nevresim,
  "blue mug" → rengi Mavi olan Kupa). Tablo (ev tekstili, sofra, renk) ve kural AsilPOS kasasınınkinin kopyasıdır:
  `src/lib/perakende/magaza-arama.ts`; `tests/magaza-arama.test.ts` özetini sabitler, elle değişen ya da kasadakinden ayrılan
  tablo testi düşürür. Kasadaki değişince yeniden kopyalanır. Arama veritabanında yapılır
  (`src/server/perakende/urun-arama.ts`); saf kuralla aynı sonucu verdiğini `tests/magaza-urun-db.test.ts` sınar. Toplu
  işlemin "süzgecin tamamı" aynı koşulu kullanır. Stok özeti'nin ve sayım farkları listesinin araması da ada bu kuralla bakar.
- **Aramada sıra** Ürün bul'unkiyle aynı: kodu tutan ya da adı böyle başlayan, adında ya da niteliğinde geçen, eşanlamlısı
  tutan ("towel" önce "Towel Ring"i, sonra havluları getirir). Bütün sözcükler tablodaysa yalnız sözcüğün ortasında kalan
  yazılışlar en sonda ("bag" önce çantayı, sonra "Tabağı"yı getirir). Her öbeğin içinde ada göre.
- **Sıra** ada göre, iki dilde de Türkçe harmanlamayla (veritabanında `tr-x-icu`, ekranda `localeCompare(…, "tr")`): "Alıcı"
  "Alvin"den önce, "Çınar" "Cam"dan sonra. Çeşitler ve kategori ağacı da öyle.
- **Durum süzgeci:** açık (arşiv dışı), satışta, satış dışı, arşiv, hepsi. İngilizcesi "Active / Inactive" ("On sale"
  indirimli diye okunuyordu); içe aktarma dosyasının sütun adı "On sale" kalır (§10: elde dolaşan dosyalar okunur; "Active" de
  tanınır).
- **Kategori ağacı** `kategori_yolu`'ndan: her düğümde kendisinin ve altının ürün sayısı; arama varken aramaya uyanların
  sayısı (eşleşmesi olmayan kategori çizilmez, seçili kategori 0 ile kalır), başlıktaki ürün sayısı ve kategorinin toplu işlemi
  aramadan bağımsızdır; düğüme tıklamak önek süzgecidir
  (seviyeyle: "Bedroom > Bed" "Bedroom > Bed Linen"i kapsamaz). Telefonda ağacın yerine açılır liste.
- **Stok kodunun** sonunda kalan nokta (tedarikçi dosyasından) ekranda yazılmaz (`skuGosterimi`); saklanan kod, form, dosya
  ve kasaya giden değer aynıdır. İçe aktarma 28 Aralık 2026'dan beri yeni ürünü noktasız yazar (§10.15).
- **Sayfa** sunucuda, 50'lik. Satırda ad, nitelikler, stok kodu, barkod, fiyat (liste fiyatı üstü çizili), vergi kodu
  (Türkiye'de "KDV %20"), satış dışı ve arşiv rozeti, son bilinen stok. Listenin üstünde mağazanın KDV'si (§7.1).

**Ürün bul'da adıyla arama** (`urunAdlaBul`, `magazaUrunAdlaBul`): okutma kutusunun altında ayrı bir kutu, "Ara"ya basınca
(en az 2 harf). Aynı arama kuralı, arşivdeki ürünler olmadan; en çok 20 ürün, fazlası varsa söylenir. Sıra: adı böyle
başlayan, adında ya da niteliğinde geçen, eşanlamlısı tutan. Satırda ad, nitelikler, barkod, fiyat ve son bilinen stok; alış
maliyeti hiçbir rolde yok, kör sayımda stok kartla aynı kuralla gizli (§9.4). Dokununca ürünün kartı açılır, "Sonuçlara dön"
listeyi geri getirir. Barkod okutmanın yolu ayrıdır ve değişmez: okutulan kod ad aramasına düşmez.

### 9.3 Form ve sürüm

Yeni ürün ve düzenleme bütün katalog alanlarıyla. KRA alanları (Kenya'da vergi kodu, menşe, ambalaj ve miktar birimi,
sınıflandırma kodu) kapanır bir bölümde ("Tax authority (KRA) fields"); dolu alan varsa açık gelir. Bölüm yalnız Kenya
mağazasında: Türkiye'de çizilmez ve kayıt KRA alanlarını hiç göndermez, kayıtlı değer yerinde kalır (§2). Türkiye'de vergi kodu
"KDV oranı" adıyla fiyatların yanında ayrı alandır (§7.1): boş seçenek "Mağaza oranı (%20)"; mağaza oran seçmediyse
seçenek "Mağaza oranı (seçilmedi)" der ve alanın altında "KDV oranı boş kalan ürün kasaya gitmez" uyarısı durur
(seçeneğin yazısı kısa, 320 px telefonda kutuya sığar; Kenya'da "Branch default (B)"; uyarı sarılır). Nitelikler satır satır eklenir ve
kaldırılır (adı boş nitelik "Niteliğin adını yazın (ör. Renk)" alır); kategori yolu var olan yollardan önerilir (ipucunun
Türkçe örneği "Yatak odası > Ev tekstili > Nevresim takımı", İngilizcesi "Bedroom > Bed Linen > Duvet Covers"); barkodun
sağlama hanesi tutmazsa uyarı çıkar, kayıt engellenmez.
Ürün bul'un "Ürün ekle"si barkodu forma getirir (`?barkod=`).

Form okuyucu katmanına bağlıdır (mağaza şubesinde): formdayken okutulan kod hangi kutu odakta olursa olsun (ad, kategori,
nitelik) o kutuya yazılmaz, Barkod alanına gider ve altında söylenir ("Scanned … was put in the Barcode field"); okuyucunun
Enter son eki yutulur, kayıt yapılmaz. Yazı kutularında Enter formu göndermez (dize biçiminde harfli kod kutuya düşebilir):
yalnız Kaydet düğmesi kaydeder. Okuyucunun dışında tutulan (`data-barkod-yok`) yalnız Barkod kutusudur: oraya yapıştırılan
barkod, sağlaması tutmasa da kutuya yazılır. Tutar kutuları (satış, liste fiyatı, alış maliyeti) işaretsizdir: DataWedge'in
varsayılan dize biçiminde fiyat kutusundayken okutulan kod fiyatın sonuna eklenmez, Barkod alanına gider (işaretli olsaydı
boş fiyat kutusuna okutulan 8 haneli bir kod 21 milyon KES'in altında kaldığından fiyat diye kaydedilebilirdi). Bedeli: tutar
kutusuna 6 karakterden uzun bir tutar pano önerisiyle ya da sesle yazılamaz, elle tuşlanır.

Düzenleme formu ürünün açıldığı sürümü (`rev`) taşır; arada değiştiyse kayıt "Ürün siz düzenlerken değişti: yeniden
yükleyin" ile reddedilir (yalnız ekleme: `urunGuncelle` ve `urunArsivle`'ye isteğe bağlı `beklenenRev`; eski çağıranlar
aynı çalışır). Arşiv ve arşivden alma onay penceresiyle, aynı sürüm denetimiyle.

**Az kalan eşiği** satış biriminin yanında isteğe bağlı bir sayıdır; boşken kutunun örneği mağazanın eşiğidir. Yalnız değiştiyse
gönderilir, yanında formun açıldığı eşikle: yalnız eşik değişince `rev` artmadığından arada değişmiş eşiği bu yakalar
([MAGAZA-STOK.md](MAGAZA-STOK.md) › Az kalan eşiği).

**Eski fiyatı koruma.** Düzenlenen ürünün fiyatı düşürülür ve liste fiyatı boşsa liste fiyatının altında "Eski fiyatı (1,500 KES)
üstü çizili göster" düğmesi çıkar: ürünün kayıtlı fiyatını liste fiyatı alanına yazar ve odağı o alana taşır. Kaydet'e basılana
dek hiçbir şey kaydedilmez; istemeyen düğmeye basmaz ya da alanı boşaltır. Eski fiyat kayıtlı satış biriminin fiyatıdır: birim de
değiştiyse öneri çıkmaz, öneriden sonra değişirse önerinin yazdığı fiyat kalkar, elle yazılan kalır
(`tests/magaza-urun-formu.test.ts`).

**Klavyenin odağı.** Basılan düğme kapanınca ya da kalkınca odak sayfanın gövdesine düşmez: nitelik satırı kalkınca "Nitelik ekle"ye,
o düğme son satırla kalkınca yeni satırın adına, kayıttan sonra (form baştan kurulsa da) Kaydet'e ya da yerine gelen "Yeniden yükle"ye
geçer. Etiket penceresinde kod verilirken ilerleme ve sonucu, PDF'ten sonra indirme düğmesi odağı alır. Kişi başka yere geçtiyse odak
oynamaz (`dusenOdagiKoy`, `src/components/magaza/odak.ts`).

**Alış maliyeti** yalnız yöneticinin formunda çizilir ve gönderilir. Müdürün sayfasına, yanıtına ve HTML'ine girmez (anahtar
hiç yok: `maliyetsiz`); listede kimseye gösterilmez, Ürün bul'da hiçbir rolde yok.

**Fiyatı 0 olan ürün** kaydedilir ama kasaya gitmez: formda fiyat kutusunun altında ve ürünün ayrıntısında uyarı durur. Ürün ya
da fiyat kaydedilince bir satır kasaya kendiliğinden ne zaman gideceğini (gün açıkken ya da ürünü bekleyen belge varken 10 dakika
içinde, yoksa gün açılınca) ve acele varsa kasadaki "Menüyü yenile"nin hemen getireceğini söyler.

### 9.4 Son bilinen stok ve kör sayım

Stok kasanın **gerçek** özetinden okunur (`stokOzeti(subeId).gercek`): adet ve "Kasanın bildirdiği: <an>" (şubenin saat
diliminde). Gerçek özet hiç yoksa (mağaza denemede) deneme özetinden okunur ve yanıt `deneme` taşır: ekran her yerde, kısa satırlarda ve
Ürünler'de de "Deneme stoğu" yazar. Gerçek özet varken deneme daha yeni olsa da okunmaz: gerçekten satan mağaza deneme rakamı görmez.
İkisi de yoksa "Kasa henüz stok bildirmedi", ürün özette yoksa "Kasanın stok bildiriminde yok".

**Kör sayım:** şubede açık bir sayım (sayılıyor, kasada, incelemede) ürünü kapsıyorsa (tam sayım her ürünü; kategori sayımı
kategorisini, bitişte dondurduğu ürünü ve kendisine okutulmuş her ürünü) `stok.onay`'ı olmayan kişi "Sayım sürüyor: stok
gizli" görür. Kategori sayımı kapsam dışı okutmayı reddetmez (satırı "kapsam dışı" işaretiyle yazılır, yetkili onaylarsa kasada
uygulanır); bu yüzden sayıma okutulan kapsam dışı ürünün adedi de sayana gizlenir. Kısıt: kategorilerin dışındaki bir ürünün adedi,
sayıma okutulmadan önce Ürün bul'da görülebilir (plan §9 soru 16 yalnız kapsamdaki ürünü gizler; sayım sürerken bütün
stoğu gizlemek öbür bölümlerin çalışanını da kör ederdi). Karar sunucuda
verilir (`stokGorunumleri`); adet yanıta hiç girmez. Aynı kural Ürünler'de de geçerli. Sayımın kapsamı belge katmanından
kapısız ve adetsiz okunur (`korSayimKapsamlari`). Deneme stoğu da aynı kuralla gizlenir; son bilinen yer (aşağıda) gizlenmez.

**Son bilinen yer** (26 Aralık 2026). Ürün bul'un kartı ürünün ve çeşitlerinin son bilinen yerini yazar: "Raf 3 · son bilgi: 24 Ara",
depoda "Arka depo: R1, R4". Kaynağı sayımın okutmalarıdır (raf notu ya da deponun bölümü, bölümün bugünkü adıyla) ve sonradan yazılan
yerdir (aşağıda › Yerin yazılması). Sayım, okutma ve stok yalnız okunur, yanıtta miktar yoktur.

- **Yalnız kasada uygulanmış sayım**; geri alınan okutma, süren, bekleyen, onaylı, iptal edilen ve geri çekilen sayım sayılmaz. Açık
  sayımda sayan kişi başkasının ne okuttuğunu buradan göremez. Sayımın deneme işareti okunmaz: denemenin devri yeri değiştirmez.
- **Yer başına en son söz** (Mağaza ve her depo ayrı; sayımınki son notlu okutmanın anı, eşitse yazılan yer sayımı geçer, sonra kimlik).
  Bir sayımda birden çok raf varsa
  hepsi yazılır, ada göre (R2, R10'dan önce): miktara göre sıra stoğu ele verirdi. Kartta yer başına en çok üç raf, gerisi "+2". Notsuz
  sayım eski notu ve tarihini bırakır; yerin süresi dolmaz, günü yanında yazar (başka yılınkinde yılıyla).
- **Yazım farkları** birleşir: büyük-küçük harf, boşluk, harfle sayının arasındaki boşluk, nokta ve tire (R1 = "r 1" = R-1); en son
  yazılan görünür. "Raf 1" ile "R1" ayrı kalır. Saklanan metin değişmez, sayımın "iki kez sayılmış olabilir" denetimi kendi
  kuralını kullanır (`rafAnahtari`, `bolumAnahtari`).
- **Mağaza'nın notunda yer adı yazmaz**: iç depolar açılmadan sayılan ürün arka odada da duruyor olabilir. Arşivdeki depo ve bölüm
  atlanır, yerine daha eski not dönmez. İç depolar kapalıyken deponun yeri, stok kapalıyken hiçbir yer okunmaz.
- Kart deponun **adlı** bir bölümünü zaten yazıyorsa o deponun yeri tekrarlanmaz; yalnız "Bölümsüz" yazıyorsa, stok gizliyse ya da deneme
  stoğuysa yazılır.
- Ad aramasının listesinde yer yoktur, kartta vardır. Kasadan okutulan sayım satırı raf taşımaz.
- **Kasaya** menü kaleminin `raf` alanıyla gider ([ASILPOS.md](ASILPOS.md) › Mağaza kalemi).

**Yerin yazılması.** Dört iş yeri yazar: Ürün bul'da düzeltme, bölümler arası taşıma, transferden sonra raf notlarını taşıma ve uygulanmış
sayımda yanlış raf notunu değiştirme (son ikisi [MAGAZA-STOK.md](MAGAZA-STOK.md) › Raf notları). Hepsi `magaza_stok_raf_kayitlari`
tablosuna satır ekler (göç `drizzle/0158_magaza_raf_kayitlari.sql`, yalnız yeni tablo; önceki sürüm onu okumadan çalışır): ürün, yer
(boş: Mağaza), o yerdeki rafların **tamamı** (en çok 10, raf başına 40 harf), kaynak, geldiği belge, sözün tarihi, yazan. Sayımın
okutması, belgesi, satırı ve stok hiç değişmez; satır silinmez, yenisi eskisinin yerine geçer.

- **Düzelt / Yer yaz:** kartta her yerin yanında **Düzelt**; yeri yazmayan yer kalmışsa **Yer yaz** (birden çoksa yer seçilir). Raf başına bir
  kutu, hepsi dolu gelir; kaydedilen liste yerin tamamıdır, boş liste "yeri bilinmiyor" demektir ve daha eski not geri gelmez. Yetki
  `stok.say` (raf notunu yazabilen yeri de düzeltir), sayım sürerken de açık. Aynı liste yeniden yazılmaz. Pencere açıkken okutulan
  barkod kutuya yazılmaz, başka ürünü açmaz. Kartta deponun adlı bölümü yazıyorsa o yer burada değişmez, taşımayla değişir.
- **Bölümler arası taşıma** ürünün taşımadan sonra durduğu adlı bölümleri yazar (hepsi Bölümsüz'e gittiyse boş). Bölüm sayımı sürerken yapılan
  taşımada yalnız iki bölümün adı değişir, öbür adlar durur: sayılan bölümü yazmak ya da silmek sayana orada kayıt olup olmadığını
  söylerdi. Sayım kapanınca (uygulandı, iptal, geri çekildi) o sırada taşınan ürünlerin yeri bölümlerin son halinden yeniden yazılır; sonradan
  elle yazılan yer kalır. Bölümün adı değişince
  yazılmış satırdaki adı da değişir (elle yazılmış aynı raf da: R1 = "r 1"; o depoda aynı sayılan iki bölüm varsa yalnız harfi
  harfine aynısı); arşivlenen bölümün adı okunurken düşer.
- **Tarih:** elle yazılanınki o andır, taşınan ve toplu değiştirilen notunki notun kendi tarihidir: daha sonra uygulanan ya da okutulan söz
  yine geçer.
- **Kilit:** yazan işlem şubenin ve deponun satırını paylaşımlı kilitler, süren sayımın okutması beklemez; yazanlar kendi aralarında
  şubenin danışma kilidiyle sırada. Kasaya giden menünün işareti aynı işlemde bir kez oynar.
- İşlem geçmişinde eski ve yeni rafıyla bir satır.

Saf kural `src/lib/perakende/raf-yeri.ts`, okuma `src/server/perakende/raf-yeri.ts`, yazma `src/server/perakende/raf-kaydi.ts`, pencere
`src/components/magaza/urun-yeri.tsx`; testler `tests/raf-yeri.test.ts`, `tests/raf-yeri-db.test.ts`, `tests/urun-yeri-ekran.test.ts`,
`tests/magaza-raf-kayitlari-goc-db.test.ts`.

### 9.5 Toplu işlemler

Ürünler'de seçilen ürünlere ya da süzgecin tamamına (en çok 5.000), `katalog.yonet` ile:

| Tür | Ne olur |
| --- | --- |
| Fiyat | Satış fiyatı verilen tutar; liste fiyatı yerinde |
| Yüzde | Satış fiyatı ± yüzde (iki ondalığa kadar, -90 ile 500 arası) |
| İndirim | Liste fiyatı korunur (boşsa bugünkü fiyat liste fiyatı olur); satış fiyatı liste fiyatının yüzde eksiği. Yuvarlanınca indirim kalmıyorsa (1 KES'e %15: 0,85 → 1) ürün atlanır |
| İndirimi kaldır | Satış fiyatı liste fiyatına döner, liste fiyatı boşalır |
| Vergi kodu (Türkiye'de "KDV oranı ata", değer alanı "KDV oranı") | Ülkenin oranlarından biri ya da boş (mağazanın KDV'si; §7.1). Mağaza oran seçmediyse ürün formundaki uyarı burada da çıkar |
| Sınıflandırma kodu | Kod ya da boş; ağaç düğümünden "Bu kategoriye sınıflandırma kodu ata". Yalnız Kenya mağazasında (KRA alanı, §2): Türkiye'de tür listede ve düğme ekranda yok, sunucu toplu sınıflandırmayı (boşaltma dahil) "Sınıflandırma kodu yalnız Kenya mağazasında kullanılır" ile reddeder |
| Az kalan eşiği ("Az kalan eşiği ver") | 0–9999 ya da boş (mağazanın eşiği). Satış kurallarına bakılmaz, `rev` artmaz, menü işareti oynar (eşik kasaya kalemle gider); işlem geçmişine yalnız özet satırı ("Toplu az kalan eşiği: 120 ürün, 10"), ürünün kendi geçmişine satır düşer |

**Yuvarlama yönü:** yüzdeli fiyat şubenin en küçük adımına (KES 1 şilin, TRY 1 kuruş) en yakına, tam yarıda **yukarı**
yuvarlanır (1.234,50 → 1.235; 1.234,49 → 1.234). Hesap tam sayıyla yapılır (yüzde baz puanla), kayan nokta yarıyı kaçırmaz.

Önce **önizleme**: kaç ürün, değişecek ilk 50 ürünün eski → yeni hali, atlananlar nedeniyle (arşivde, liste fiyatı satış
fiyatından küçük kalırdı, değişmeyen, indirim yuvarlamada kayboluyor, başka kural). Aramayla süzülen "süzgecin tamamı"nda
yalnız bir sözcüğün içinde geçen eşleşmeler ("bag" → "Tabağı") aranan ürün olmayabilir: önizlemede başta durur, sayıları
sarı notta yazar (`sozcukIci`). Ürün başına sonuç önizleme ve uygulamada aynı saf işlevle
(`topluSonucu`): önizleme = uygulama. **Uygulama** tek veritabanı işlemi: önizlemenin hedefi (`[kimlik, rev]`; az kalan
eşiğinde bir de önizlemedeki eşik) satır kilidiyle okunur; önizlemeden sonra sürümü ya da o eşiği değişen ürün atlanır ve
adıyla bildirilir; değişen üründe rev + 1, değişmeyende aynı. İşlem geçmişine ürün başına satır ("Perakende fiyatı değişti" eski → yeni, ya da "Perakende ürünü güncellendi") ve bir
özet satırı ("Toplu fiyat: 120 ürün, %10 artış"); ürünün kendi geçmişine de, "toplu" işaretiyle. Vergide özet Kenya'da
"Toplu vergi kodu: 12 ürün, B", Türkiye'de "Toplu KDV oranı: 12 ürün, %20" (boşsa "mağazanın oranı"); ürün başına satır da
Türkiye'de "KDV oranı (toplu)" der.

Fiyat işleminin sonucunda, şubede etiket açıksa, etiketin iki yolu yazar: "Kasaya bağlı etiket yazıcısı için: kasada Yönetim › Etiket ›
Fiyatı değişenler" ve yanında "Etiket PDF'i" düğmesi. Düğme etiket penceresini (§9.10) yalnız fiyatı değişen ürünlerle açar
(`TopluUygulama.kimlikler`); atlananlar ve değişmeyenler basılmaz. Kasanın etiket yazıcısını anlatan satır etiket penceresinde de var.

Fiyatı bugün olduğu gibi yönetici ve müdür (yalnız kendi şubesinin) yazar; işlem geçmişine adıyla düşer. Rol tablosu (KP-56)
bunu varsayımla korur; sahibin yanıtı bekleniyor (S13, §4).

### 9.6 Ürün geçmişi

`perakende_urun_gecmisi` (göç 0133, yalnız ekleme): şube, ürün, tür (eklendi, fiyat, güncellendi, arşivlendi, arşivden
alındı), değişim (fiyat ve liste fiyatı eski → yeni, öbür alanların adları; maliyetin değeri yok), toplu mu, kişi ve an.
Ürün sayfası en yeni 50 satırı şubenin dilinde yazar; Türkiye'de vergi kodu alanı "KDV oranı" diye yazılır (Kenya'da "vergi
kodu"). Denetim kaydı (`activity_log`) aynı yazımda ayrıca yazılır.

### 9.7 Ölçüm

`OLCUM_SUNUCU_URL=postgres://…/postgres npx tsx scripts/perakende-urun-olcum.ts`: betik kendi geçici veritabanında 3.500
ürünlük katalog kurar (600 grup × 2–8 çeşit, 4 seviyeli kategori, renk ve ebat, her ürünün stok özeti) ve veri katmanını
ölçer (3 ısınma, 20 tekrar). 12 Aralık 2026, 4 çekirdekli geliştirme makinesi (başka derleme yanında), Postgres 16, Node 24:

| Ölçüm | Ortanca (ms) | p95 (ms) | Hedef |
| --- | ---: | ---: | --- |
| Liste: ilk sayfa (50) | 4,3 | 12,5 | < 300 ms |
| Liste: ad araması ("duvet") | 5,0 | 8,6 | < 300 ms |
| Liste: barkod araması | 5,3 | 8,1 | < 300 ms |
| Liste: stok kodu öneki | 5,7 | 8,5 | < 300 ms |
| Liste: kategori süzgeci (2. seviye) | 3,4 | 4,3 | < 300 ms |
| Liste: son sayfa (70.) | 5,4 | 9,4 | < 300 ms |
| Kategori ağacı | 10,0 | 12,1 | < 300 ms |
| Ürünler sayfasının verisi (liste + ağaç + 50 stok) | 16,2 | 30,7 | < 300 ms |
| Barkodla ürün (Ürünler'in okutması) | 1,9 | 3,0 | < 100 ms |
| Ürün bul kartı (ürün, çeşitler, stok) | 7,8 | 11,6 | < 100 ms |
| Toplu önizleme: 3.500 ürün | 26,1 | 54,5 | – |
| Toplu uygulama: 3.464 ürün (tek işlem) | 630,6 | 688,1 | – |

Hedefler bugünkü dizinlerle (barkod ve stok kodu tekil dizinleri, grup ve kategori dizinleri) rahatça tutuyor: yeni dizin
göçü gerekmedi.

Harf katlaması ve eşanlamlılarla (22 Aralık 2026, geliştirme makinesi, 3.500 ürün, ortanca): ad araması 30 ms, eşanlamlı
arama ("blue mug") 50 ms, aramalı kategori ağacı 26 ms, Ürün bul'un ad araması 30 ms.

### 9.8 Menü

Mağaza şubesinde yan menünün Katalog grubunda Ürünler (yönetici, müdür), Ürün bul (üçü de) ve şubede Raf ve ürün etiketi
açıkken Etiketler (yönetici, müdür; §9.10); personelin menüsünde yalnız
Ürün bul. Komut paleti mağaza ekranlarını `screenFeatureOn` ile gösterir. Telefonun alt menüsünde personel ve müdürde Sayım,
Ürün bul, Mal kabul ilk üç hücrede: rafta fiyat ve stok sorusu günün en sık işi. Hücre sayısı rolünkini aşmaz; aşarsa yedek
öğe çıkar, boş hücre kalmaz (ızgara öğe sayısı kadar). Kafenin (Tuzla, Marina) ve "Tümü"nün menüsü, paleti ve alt menüsü
her rolde aynı kaldı (`tests/is-turu-ekranlari.test.ts`, `tests/ekran-para.test.ts`).

### 9.9 Kafeyi koruyanlar ve denemeler

Kafenin sayfaları perakende tablolarını okumaz (sızıntı taraması: `tests/perakende-katalog.test.ts`,
`tests/stok-belgesi.test.ts`; yeni dosyalar izin listesine bilerek eklendi). Saf kurallar `tests/magaza-urun.test.ts`,
veritabanıyla akış `tests/magaza-urun-db.test.ts` (liste, kapı, maliyet, kör sayım, önizleme = uygulama, yarışlar, geçmiş),
tarayıcıda `scripts/magaza-urun-e2e.ts` (320, 768 ve 1280 px; yatay taşma, 44 px hedef, İngilizcede Türkçe harf); Türkiye
ve Kenya mağazalarının ayrımı (KRA alanları, KDV oranı adı, mal kabulün belge numarası örneği) `scripts/magaza-tr-ke-e2e.ts`. Tarayıcı
denemesi Turbopack derlemesiyle koşar: Tailwind yalnız Turbopack'in yükleyicisinde, `--webpack` derlemesi biçimsiz çizer.

### 9.10 Etiket (KP-52)

Dört yerden basılır:

| Yer | Hangi ürünler | Kaç etiket |
| --- | --- | --- |
| Ürünler | seçilenler, seçim yoksa süzgecin tamamı | ürün başına aynı kopya |
| Ürünün kendi sayfası | o ürün (arşivdeyse ya da fiyatı 0 ise düğme yok) | kopya |
| Tamamlanmış mal kabulün sayfası | fişin ürünleri | aynı kopya ya da kabul edilen adet kadar |
| Etiketler (`/panel/magaza/etiket`, Katalog menüsünde) | okutulan ya da adıyla bulunup seçilenler, en çok 200 | her ürünün yanında yazan sayı |

**Etiketler sayfası** (31 Aralık 2026): okutulan ürün listenin başına girer, yeniden okutulunca bir artar (en çok 100); arşivdeki
ve fiyatı 0 olan ürün girmez, nedeni yazar. Liste yalnız o sekmede durur (`sessionStorage`, şube ve kişi başına;
`src/lib/perakende/etiket-listesi.ts`), sunucuya yazılmaz; fiyat listede değil etikette, basılırken okunur.

Düğme `katalog.yonet` ile (yönetici, müdür) ve şubede "Raf ve ürün etiketi"
(`etiket`) açıkken görünür; veri katmanı aynı kapıyı yeniden denetler. Arşivdeki ürünün etiketi basılmaz, sayısı yazar. Fiyatı 0 olan ürünün etiketi de basılmaz (kasa da o ürünü
almaz); pencere bu ürünleri adıyla yazar. Satış dışı ürünün etiketi basılır, kaç ürün olduğu yazar.
Pencere ekranın dilindedir (kişinin seçimi, yoksa şubenin; [DIL.md](DIL.md)); basılan etiket ve dosyanın adı fiş gibi şubenin
dilinde kalır, kimin bastığına göre değişmez.

**Etikette:** ürünün adı (dosyadaki gibi: çevrilmez, harfi büyütülmez; satırlara bölünür), renk
ve ebat, satış fiyatı (`fiyatMetni`: KES tam şilin, TRY kuruşlu; sığmazsa yazısı küçülür, kısalmaz), barkod ve haneleri.
İndirim seçiliyse eski fiyat ve yüzdesi de (aşağıda). Metre ve kilogramla satılanda birim fiyatın hemen yanında yazar ("1,250 KES / metre") ve o da kısalmaz. Sığmayan renk ve
ebatta önce en uzun değer "…" ile kısalır, ebat gibi kısa değer bütün kalır. Küçük etikette fiyatın yanına sığmayan renk ve
ebat adın ikinci satırına geçer. **Sığmayan ad:** yazısı küçülür (küçük etikette 5, ortada 7, rafta 9 puntoya kadar; küçük etikette
gerekirse iki sık satır ad, altında nitelik), yine sığmazsa ortasından "…" ile kısalır: "… Tek Kişilik" ile "… Çift Kişilik" gibi
yalnız sonu farklı adlar ayrı kalır. Adı ya da niteliği seçilen boyda kısalan ürünler pencerede, tam sığdığı boyla birlikte
yazar (`etiketKisalir`; pencere ve PDF aynı harf genişlikleriyle ölçer, `src/lib/perakende/etiket-yazi.ts`). Yazı tipi vardiya PDF'ininki (Inter'in Türkçe alt kümesi, `src/server/vardiya/fonts`):
içinde olmayan karakterin yerine "?" basılır ve pencere hangi ürünler olduğunu söyler.

**İndirim etiketi.** Penceredeki "Eski fiyatı üstü çizili yaz" seçeneği (altında "38 ürün indirimde") yalnız basılacaklarda indirimde ürün
varsa çıkar, kapalı başlar ve saklanmaz. Eski fiyat ürünün liste fiyatıdır, elle yazılmaz: liste fiyatı satış fiyatından büyük
olan ürünün etiketinde üstü çizili durur, satış fiyatı büyük yazılır (`indirimdeMi`). Öbür ürünlerin etiketi olağandır.
Yanındaki yüzde (siyah zeminde "-16%") aşağı yuvarlanır, %1'in altındaysa yazmaz (`etiketYuzdesi`): etiket indirimi olduğundan
büyük göstermez. Fiyat, indirim yüzdesinin şubenin adımına yuvarlanmışıysa o yüzde yazar (12.990 KES'e %15 → 11.042 KES, "-15%";
fark en çok çeyrek puan). Raf etiketinde eski fiyat satış fiyatının üstünde, öbür iki boyda aynı satırdadır. Yer dar kalırsa önce yüzde
düşer, küçük etikette renk ve ebat adın altına geçer; iki fiyat da kısalmaz, sığmazsa yazıları küçülür. Barkod ve adın sığma
kuralı indirimsiz etiketinkiyle aynıdır. Seçenek kapalıyken dosya bu seçenekten önceki sürümünkiyle bayt bayt aynıdır
(`tests/magaza-etiket.test.ts` dosyaların özetini sabit tutar).

**Kasa ile etiket.** Panelin etiketi panelin fiyatını basar; kasa yeni fiyatı ürünleri yenileyince alır (§7). Pencere bunu her
zaman yazar: "Kasa yeni fiyatı ürünleri yenileyince alır; etiketi ondan önce rafa koymayın".

| Boy | Ölçü | Sayfada | Çizgi (EAN-13) |
| --- | --- | --- | --- |
| Küçük ürün etiketi | 38,1 × 21,2 mm | 65 (5 × 13) | 0,30 mm |
| Ürün ve küçük raf etiketi | 63,5 × 38,1 mm | 21 (3 × 7) | 0,34 mm |
| Raf etiketi | 99,1 × 38,1 mm | 14 (2 × 7) | 0,34 mm |

**Etiket yazıcısının rulosu** (31 Aralık 2026): 40 × 30, 50 × 30, 58 × 40 ve 60 × 40 mm; rulo bunlardan biri değilse "Kendi
ölçünüz"e en 30-104, boy 25-100 mm (tam milimetre) yazılır. PDF'in her sayfası bir etikettir ve sayfanın ölçüsü etiketinkidir;
"ilk boş etiket" sorulmaz. Ad ve nitelik 6 puntonun altına inmez, dar ruloda eski fiyata yer
kalmazsa yalnız satış fiyatı yazar; çubukların genişliği 203 nokta/inç yazıcının tam noktasıdır
(3 ya da 2 nokta; en incesi 0,25 mm): çubuklar o çözünürlükte de okunur (`tests/etiket-rulo.test.ts`). Bilgisayara bağlı her
etiket yazıcısı sürücüsüyle basar; yazdırırken kâğıt boyu olarak rulonun ölçüsü seçilir, ölçek %100. Kasaya bağlı yazıcı kasadan
basar (Yönetim › Etiket).

Ölçüler ve yerleşim `src/lib/perakende/etiket.ts`'te (saf); pencere sayfa sayısını ve etiketin örneğini PDF'in kullandığı aynı
kurallarla çizer (örnek: basılacak ilk ürün; `etiket-onizleme.tsx`). Ürün başına 1-100 kopya, A4'te ilk boş etiketin sırası (yarım
kalan kâğıt), bir dosyada en çok 5.000 etiket. Tarayıcı yalnız son basılan boyu hatırlar (şube başına, `etiket-hafizasi.ts`): yazıcıdaki
rulo her gün aynıdır. Öbür seçimler sunucuda ve tarayıcıda saklanmaz. Yazdırma ölçeği %100 olmalı; PDF yazdırma penceresinden ölçeklenmeden açılmayı ister.
Pencere açıkken barkod okuyucu pencerenindir (`pencere-okuyucusu.ts`): basılan ilk etiket okutulunca okunan kod orada yazar, kod
sayfaya gitmez. Ürünün kendi sayfasında formda kaydedilmemiş değişiklik varsa pencere bunların etikete girmediğini yazar ve
mağaza içi kod vermez (kod verilince sayfa yenilenir, yazılanlar silinirdi).

**Barkodun simgesi** (`barkodCizimi`): 13 hane EAN-13, 12 hane UPC-A, 8 hane EAN-8; UPC-E numarası ve başka her kod Code 128
(kodun kendisi). Çizgi genişliği yazıcının tam noktasıdır (600 nokta/inçte 8, 7 ya da 6 nokta; en incesi 0,25 mm), sığan en
kalını seçilir; iki yanda simgenin sessiz alanı boş kalır. Şu kodlar **çizilmez**, etikette yalnız yazıyla durur ve pencere
ürünü nedeniyle yazar: sağlama hanesi tutmayan 8, 12 ve 13 hane (okuyucu reddeder), boşluk ya da ASCII dışı karakter
taşıyan, `]` ile başlayan, seçilen etikete en ince çizgiyle sığmayan. Çizilen her simge testte kameranın kendi okuyucusuyla
okunur: çıkan kod kayıtlı kod ya da denk yazımı olmalı (`tests/magaza-etiket.test.ts`).

**Mağaza içi kod** (`magazaIciKodVer`): barkodsuz ürüne GS1'in dükkâna ayırdığı 20-29 önekinden EAN-13: `2000`, sekiz haneli
sıra, sağlama hanesi (blok dolarsa `2100`, `2200` …). **Verilen kod başka ürüne geçmez:** ürünün barkodu sonradan değişse ya da
silinse de etiketi rafta kalmış olabilir. Şubenin verilmiş en büyük sırası `branch_settings`'te durur (`magaza.ici-kod`; ayar
değil sayaç, ekranı yok) ve sıra ondan, ürünlerin (arşiv dahil) ve bütün okutmaların kodlarından sonrakidir. Parti başlarken
kodları sayaçtan ayrılır, yazılmayan sıra boş kalır (sırada atlama olağandır). Yazım ürün düzenlemenin yoludur (`urunGuncelle`): tekillik, sürüm, kasanın ürün
listesi ve bekleyen okutmaların bağlanması elle yazılan barkoddaki gibi işler; işlem geçmişine "Perakende ürünü güncellendi"
satırında "barkod, mağaza içi kod" diye yazılır. Var olan barkodun üstüne yazılmaz: ürün barkodsuz okunduğu andaki sürümüyle
yazılır, arada barkodu yazıldıysa olduğu gibi kalır ve pencere söyler. Birkaç kişi aynı anda kod verirse sayaç onları
sıraya sokar, her biri kendi ayırdığı kodları yazar. Pencere 25'erli partilerle ilerler; yarıda kalırsa verilen kodlar geçerlidir, yeniden basınca kalanlara verilir. Kod
yalnız bu şubede geçerlidir: başka mağaza aynı kodu başka ürüne verebilir.

**PDF ucu** `POST /api/magaza/etiket` (`{ sube, hedef, boy, kopya, baslangic, indirim? }`; `indirim` yalnız seçilince `true`): oturum, `katalog.yonet`, panelin kendi sayfası
(Origin = Host); ret `{ metin }`.

**Ölçüm (geliştirme bilgisayarı, 22 Aralık 2026):** 5.000 ayrı ürünün etiketi boşta 2,5-3,6, yük altında 4-7 saniyede çizilir,
dosya 0,9-1,0 MB (tek yanıtın sınırı 4,5 MB, ucun süresi 60 saniye); kataloğun tamamı (1.400 ürün) küçük etikette 22 sayfa.

**Yapılmadı:** yazıcının kendi diliyle (ZPL, TSPL) doğrudan baskı; panelin rulo etiketi PDF'tir. **Mağazada denenecek:** rulo etiketi
gerçek etiket yazıcısında ve barkodunun mağazanın okuyucusuyla okunması.

## 10. Toplu içe aktarma (KP-21)

Madame Coco'nun yaklaşık 3.500 ürünü tek tek girilmez: bugünkü katalog bir tablo dosyası (.xlsx) olarak indirilir, Excel'de
ya da başka bir tablo programında düzenlenir ve geri yüklenir; yeni satırlar ürün olarak eklenir, değişen hücreler ürünü
günceller. Kafenin (Tuzla, Marina) hiçbir ekranı, tablosu ve dosyası değişmez.

### 10.1 Akış

Ürünler başlığındaki **Import / İçe aktar** düğmesi `/panel/magaza/urunler/ice-aktar` sayfasını açar (`katalog.yonet`;
menüye ve palete girmez). Akış:

1. **İndir.** "Download catalogue (.xlsx)": şubenin arşivde olmayan bütün ürünleri, Panel ID sütunuyla. Katalog boşsa yalnız
   başlıklar ve varsayılan nitelik sütunları gelir. İkinci sayfa (Instructions / Açıklama) kuralları ve örnek bir satırı
   anlatır; okurken yok sayılır.
2. **Düzenle.** Satır eklenir, hücre değiştirilir; sütun silmek ya da sırasını değiştirmek serbesttir (sütun başlığından
   tanınır). Site ya da tedarikçi dosyası da yüklenebilir: tanınan sütunlar okunur, öbürleri adıyla listelenip yok sayılır.
   Kütükte kaydı olan tedarikçinin ürün dökümü (bugün Madame Coco'nun barkod listesi) **olduğu gibi** yüklenir: biçimi
   başlıklarından tanınır ve sütunları kaydın eşlemesiyle okunur (§10.14). Sayfa bunu dosya seçiminin altında bir satırla
   söyler.
3. **Yükle.** .xlsx ya da .csv (en çok 4 MB). Dosya sunucuda okunur; hiçbir şey yazılmadan **önizleme** gelir: sayaçlar (yeni,
   değişen, değişmeyen, arşivden alınacak, uygulanmayacak, uyarılı, dosyada olmayan), dosya notları, ilk 100 hata, ilk 50 uyarı
   ve ilk 50 değişiklik (alan alan eski → yeni). "Hatalı satırları indir" ve "Tam raporu indir" önizlemede de çalışır.
   Adres önizlenen taslağı gösterir (`?aktarma=<id>`): sayfa yenilenince önizleme kalır; "Choose another file" her
   görünümde yeni dosyayı önizler.
4. **Uygula.** Onay penceresi kaç satırın yazılacağını, kaç hatalı satırın atlanacağını ve uyarıların sayısını söyler.
   Uygulama tek veritabanı işlemidir; sonuç sayfası `?aktarma=<id>` adresinde yeniden açılır (bağlantı koparsa da sonuç
   bulunur).
5. **Geri al.** Son içe aktarma 7 gün içinde, önce neyin geri döneceği gösterilerek geri alınır (§10.7).

Sayfanın altında son 10 içe aktarma (dosya, kişi, an, sayılar, durum) listelenir; her birinin sonucu açılır.

### 10.2 Sütunlar

Başlık 1. satırdadır. Şablonun başlıkları indiren kişinin seçtiği dilde, seçmediyse şubenin dilindedir (Madame Coco'da
İngilizce); boş katalogda önerilen nitelik adları hep şubenin dilindedir, çünkü kataloğa yazılır; okurken Türkçe ve İngilizce adların
ve yaygın eş adların (Shopify ve WooCommerce'in "Variant SKU", "EAN", "GTIN, UPC, EAN, or ISBN", "Compare-at price" gibi)
hepsi tanınır. Büyük/küçük harf, Türkçe harf, boşluk ve noktalama fark etmez.

| Alan | Şablon (EN / TR) | Kural |
| --- | --- | --- |
| Panel no | Panel ID / Panel no | Ürünün paneldeki numarası; ürün bu şubede olmalı. Yeni satırda boş bırakılır |
| SKU | SKU / Stok kodu (SKU) | En çok 40; şubede tekil (arşiv dahil); sondaki nokta alınmaz (§10.15) |
| Barkod | Barcode / Barkod | En çok 40; şubede tekil; barkod numarasına benzemeyen kod uyarı alır, yazılır (§10.16) |
| Ad | Name / Ürün adı | 1–200; yeni üründe zorunlu |
| Fiyat | Price (KES) / Fiyat (KES) | Tutar; KES tam şilin; yeni üründe zorunlu |
| Liste fiyatı | List price (KES) / Liste fiyatı (KES) | Fiyattan küçük olamaz |
| Vergi kodu | Tax code / Vergi kodu; Türkiye mağazasında VAT rate / KDV oranı | Ülkenin kodu (KE: B %16, C %0, A muaf; TR: oranın kendisi, 20, 10, 1, 0); boş = mağazanın KDV'si (§7.1) |
| Satış birimi | Unit / Satış birimi | pcs, pair, set, pack, m, kg ve Türkçe adları; yeni üründe varsayılan adet |
| Kategori | Category / Kategori | Seviyeler " > " ile |
| Grup kodu | Group code / Grup kodu | Çeşitleri bir araya toplar |
| Nitelik | Attribute: Colour / Nitelik: Renk | Her nitelik ayrı sütun; ürün başına en çok 8 |
| Satışta | On sale / Satışta | Yes/No, Y/N, True/False, Evet/Hayır, 1/0; yeni üründe Yes |
| Az kalan eşiği | Low-stock threshold / Az kalan eşiği | 0–9999 tam sayı, 0 hiç az kalan sayılmaz; "-" mağazanın eşiğine bırakır. Yalnız bu sütunun değiştirdiği ürünün sürümü artmaz ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Az kalan eşiği) |
| KRA alanları | Country of origin, Packaging unit, Quantity unit, Classification code (KRA) | Kasanın KRA alanları (§7); yalnız Kenya mağazasında (§2) |
| Alış maliyeti | Cost (KES) / Alış maliyeti (KES) | Yalnız yönetici (§10.9) |

Para sütununun ayracı şubenin para birimi olmalı ("Price (KES)", "Price (KSh)" ya da ayraçsız); "Price (USD)" dosyayı durdurur.
Tanınmayan başlıklar (düz "ID", "Regular price", "Sale price", "Categories", "Stock", "Images", "Description" ve
WooCommerce'in "Attribute 1 name/value" çiftleri) okunmaz ve önizlemenin notunda adıyla listelenir. Hata dosyasının "Error"
ve "Row" sütunları sessizce yok sayılır. Türkiye dosyasında "Vergi kodu" (ya da eş adı) ile "KDV oranı" / "VAT rate"
birlikte varsa vergi kodu sütunu okunur, KDV oranı sütunu "Yok sayılan sütunlar" notuna düşer. Aynı alana iki sütun, hiç tanınan sütun olmaması ya da Panel ID, SKU ve barkodun
üçünün de olmaması dosya hatasıdır.

Başlıkları bir tedarikçi dökümünün imzasını taşıyan dosya bu tablodan değil, kaydın kendi eşlemesinden okunur (§10.14).

**Türkiye ve Kenya ayrı** (15 Aralık 2026; koşul şubenin ülkesinden, dilinden değil): Türkiye mağazasının katalog dosyasında
KRA sütunları yok (örnek satırda da), vergi sütununun başlığı "KDV oranı" / "VAT rate". Eski "Vergi kodu" / "Tax code"
başlığı ve eş adları okunmaya devam eder; "KDV oranı" / "VAT rate" yalnız Türkiye'de vergi sütunu sayılır, Kenya'da yok
sayılır. Çıplak "KDV" / "VAT" sayılmaz: tedarikçi dosyasında KDV tutarı olabilir. Türkiye'de önceden yok sayılan "KDV
oranı" sütunu artık okunur: orada eski bir oran (ör. 18) varsa o satırlar hata alır. Yüklenen Türkiye dosyasındaki KRA
sütunları (şablon adı, "(KRA)" eki, eş adlar) "Yok sayılan sütunlar" notuna düşer ve hiçbir alanı değiştirmez; indirilen
dosya geri yüklenince KRA değerine dokunulmaz. Türkiye'de ekran ve rapor dosyası vergi sütununu "KDV oranı", değerini "%20"
(İngilizcede "20%") diye yazar. Hatalı satır dosyası sütunları dosyanın kendi başlıklarıyla, hücreleri yazıldığı gibi taşır;
yalnız Hata sütunundaki neden "KDV oranı: …" diye başlar. Bu değişiklikten önce önizlenmiş, KRA sütunlu bir Türkiye taslağı
uygulanırken KRA sütunu boş sayılır, plan değiştiği için "yeniden önizleyin" denir (aşağıda, "Önizleme = uygulama").

### 10.3 Boş hücre ve "-"

- Dosyada sütunu olmayan alan değişmez; **boş hücre de değişmez.** Site dışa aktarımındaki boş sütun kataloğu silmez.
- **"-"** (ya da "–", "—") alanı temizler: liste fiyatı (indirim biter), vergi kodu (mağazanın KDV'si), kategori, grup
  kodu, az kalan eşiği (mağazanınki geçer), KRA alanları (yalnız Kenya'da; Türkiye'de KRA sütunu okunmaz), maliyet; nitelik sütununda o niteliği kaldırır.
- **Vergi kodu olduğu gibi yazılır** (ürün formu ve toplu işlem gibi): hücredeki oran mağazanın bugünkü oranıyla aynı olsa
  da ürünün kendi oranı olur ve mağaza oranını sonra değiştirirse o ürün değişmez; "-" ürünün kendi oranını siler, ürün
  mağazanın oranını izler. Mağaza oranını değiştirebildiğinden (§7.1) boş kod ile o orana eşit kod aynı şey değildir.
- Türkiye'de vergi kodu hücresi KDV oranıdır (% işaretsiz yazılır; ekrandaki gibi "%20" ya da "20%", tablonun sıfır
  ondalığı "20,00" ya da "%20.00" yazılırsa da 20 okunur; yüzde biçimli hücreyi tablo 0,2 diye saklar, o da 20 okunur).
  Oranlardan biri olmayan değer "KDV oranı %20, %10, %1 ya da %0 olmalı" ile reddedilir. Şablonun açıklama sayfası da
  ("KDV oranı (% işaretsiz): …") boş hücrenin var olan ürünü değiştirmediğini, yeni üründe mağazanın oranı olduğunu ve
  "-"nin ürünü mağazanın oranına bıraktığını söyler; silinebilenler listesinde "vergi kodu" yerine "KDV oranı" yazar, KRA
  kodlarını anmaz. Kenya'nın vergi kodu hücresi bugünkü gibi okunur.
- Panel no, SKU, barkod, ad, fiyat, satış birimi ve satışta alanında "-" hatadır (temizlenemez).

### 10.4 Eşleme

- Satırda **Panel no** varsa ürün odur. Yoksa **barkod ve SKU birlikte** aranır: biri bulunursa o ürün güncellenir, ikisi
  farklı ürünleri gösterirse satır hatalıdır, hiçbiri bulunmazsa yeni ürün açılır. Üçü de boşsa satır hatalıdır (anahtarsız
  ürün ikinci aktarımda çoğalırdı).
- Rakamdan oluşan barkod ve SKU'da tam eşleşme yoksa baştaki sıfırları atılmış hâline bakılır: tek ürün bulunursa eşleşir,
  saklı değer değişmez ve satıra "sıfır farkı" uyarısı yazılır (tablo programının düşürdüğü sıfır yeni ürün açtırmaz).
  Sıfır onarılmaz.
- SKU'nun **sondaki noktası** eşlemede sayılmaz: "X" ile "X." aynı koddur, dosyanın içinde de (§10.15).
- Barkod ya da SKU değiştirilebilir; yeni değer başka bir üründeyse satır hatalıdır (**takas yok**). Barkodun değişmesi
  uyarıdır. Tek ayrık: barkod hücresindeki harfli ya da işaretli kod ("K…") kayıtlı **geçerli** barkodun yerine geçmez (§10.16).
- Dosyada iki satır aynı ürünü ya da aynı anahtarı gösterirse ikisi de hatalıdır.
- Arşivdeki ürün içe aktarmayla değişmez ("ürün arşivde"); tek ayrık geri almanın arşivlediği ve o günden beri
  dokunulmamış üründür: arşivden alınır (§10.7) ya da satıştaki eşinin kopyasıysa barkodunu ona bırakır (§10.15). İki ürünlü
  hata cümlelerinde arşivdeki ürün "arşivde" diye yazar. Dosyada olmayan ürün arşivlenmez, yalnız sayısı gösterilir.

### 10.5 Biçim

- **Dosya türü** içeriğinden anlaşılır: .xlsx ya da CSV (.csv, .txt, .tsv). Eski .xls, .ods ve Numbers "save as .xlsx or
  CSV" der. XLSX'te "Products"/"Ürünler" adlı sayfa, yoksa görünen ilk sayfa okunur; başka dolu sayfa varsa not düşülür.
  Gizli satır okunur ve sayısı notta yazar.
- **Tarih hücresi** her sütunda hatadır (Excel'in tarihe çevirdiği "1-2" gibi kodlar geri getirilemez).
- **Formül:** saklı sonucu okunur ve sayısı notta yazar; sonucu olmayan formül hatadır.
- **Bilimsel gösterim** ("8.68E+12", virgüllü "8,68E+12" de) kod sütununda hatadır; sayı hücresindeki kod yalnız tam sayı
  ve 15 haneden kısaysa alınır ("000123" biçimli hücrenin sıfırları korunur). Ayrık: katalogda birebir kayıtlı stok kodu ya da
  grup kodu öyle görünüyorsa ("9E0001015") kabul edilir, indirilen katalog geri yüklenir; barkodda bu ayrık yoktur. Barkodu sayı olarak saklanmış satırların
  sayısı notta yazar.
- **Tutar** yerelden bağımsız okunur: "1,990", "1.990", "1 990", "KES 1,990", "Ksh 1,990/=" aynı; "1,990.50" ve "1.990,50"
  ondalıklı. Eksi tutar ve iki anlamlı yazım hatadır. KES'te kuruş kabul edilmez.
- **CSV kodlaması:** BOM'a bakılır (UTF-8, UTF-16); BOM'suz dosya UTF-8 değilse Windows-1252 sayılır ve not düşülür (Mac'in
  eski CSV'sinde harf yanlış okunabilir). **Ayıraç** ilk satırın "sep=" satırından ya da virgül, noktalı virgül ve sekmeden
  hangisiyle en çok başlık tanınıyorsa odur.

### 10.6 Hatalı satır ve önizleme = uygulama

- Satır başına en çok 5 sorun toplanır; son kapı ürün formunun kurallarıdır (aynı şema ve aynı fiyat kuralı).
- **Hatasız satırlar yazılır, hatalılar nedenleriyle listelenir.** Tek hatalı satır öbür 3.499 satırı bekletmez. "Hatalı
  satırları indir" dosyası (Error, Row ve özgün sütunlar) düzeltilip olduğu gibi yeniden yüklenir: yalnız düzeltilen satırlar
  işlenir.
- **Uyarılar** satırı durdurmaz: barkod numarası değil, hane sayısı ya da son hanesi tutmuyor, kayıtlı barkod yerinde kaldı (§10.16), fiyat 0, fiyat yarıdan
  çok değişiyor, barkod değişti, barkod arşivdeki kopyadan geçiyor (§10.15), sıfır farkı, en yeni fatura seçildi (§10.14). Onay
  penceresi fiyatı 0 olanların, yarıdan çok değişen fiyatların, kayıtlı barkodu değişen ürünlerin, (varsa) ilk kez barkod alan
  kayıtlı ürünlerin ve (varsa) geçersiz görünen barkodların sayısını yazar; öbürleri uyarı listesindedir.
- "Dosyada olmayan" ürün sayısı satırı uygulanmayan ürünü saymaz: barkod hücresi okunamayan satırın ürünü stok kodundan ya da Panel
  no'dan bellidir, dosyadadır.
- **Önizleme = uygulama.** Önizleme veritabanına bir taslak yazar (okunan hücreler, hedef ürünler, planın karması). Uygulama
  aynı planı kilit altında güncel katalogla yeniden kurar; karma önizlenenle aynı değilse hiçbir şey yazılmaz ("The catalogue
  changed after the preview: preview again"; ekranda "Preview again" düğmesi dosyayı yeniden seçtirmeden önizler).
  Kullanıcının onayladığı fark ile yazılan fark birebir aynıdır.
- Taslağı yalnız açan kişi uygular, taslak 24 saat yaşar; aynı taslağın ikinci uygulaması aynı sonucu döner, ikinci kez
  yazmaz. Aynı dosya daha önce uygulandıysa önizleme bunu söyler.
- **Aynı dosya yeniden yüklenirse 0 işlem** (indir → yükle gidiş-dönüşü testle sabit; nitelik sırası fark sayılmaz; kendi
  oranı olmayan ürünün vergi kodu hücresi indirilen dosyada boştur ve boş hücre değiştirmez).
- Kilit sırası: şubenin içe aktarma kilidi → şube satırı (`for share`) → taslak → ürünler (artan id). Ürün formu aynı sırayla
  kilitler, döngü yoktur. Kilit 10 saniyede alınamazsa "Katalogda başka bir yazım sürüyor"; aynı anda başka ürüne aynı barkod
  yazılırsa bütün işlem geri sarılır.

Önizlemenin ilk 50 satırında adın yanında varyant ve satış fiyatı, yeni üründe yazılacak stok kodu ve barkod da yazar.
Satırların grup grup gösterimi §10.16'da.

### 10.7 Geri alma

- Yalnız şubenin **en son uygulanmış** içe aktarması, **7 gün** içinde geri alınır. Kim geri alırsa alsın (`katalog.yonet`);
  alış maliyeti yazmış içe aktarmayı yalnız yönetici geri alır. Önce önizleme gösterilir; uygulamadaki karma kuralı burada da
  geçerlidir. Geri almanın geri alınması yoktur: düzeltilmiş dosya yeniden yüklenir.
- Güncellenen ürünün **yalnız içe aktarmanın değiştirdiği alanları** eski değerine döner. KRA alanları yalnız şubenin bugünkü
  ülkesinde KRA alanları varsa (Kenya) geri yazılır; Türkiye mağazasında (ülkesi sonradan değişmiş mağaza, kural öncesi
  günlük) günlükteki KRA değerine dokunulmaz, öbür alanlar eski haline döner.
- Eklenen ürün **silinmez, arşivlenir** (§3; ürün geçmişi ürüne bağlıdır, KP-22'de arşiv kasaya iner). Arşivden alınan ürün
  yeniden arşivlenir.
- **Atlananlar** (sayısı ve nedeni sonuçta): içe aktarmadan sonra elle ya da başka bir yazımla değişmiş ürün; eski barkodu ya
  da SKU'su bu arada başka bir ürüne geçmiş ürün (çakışma, aşağıda); eklenmiş ya da arşivden alınmış ve bir stok belgesine ya da
  sayım okutmasına girmiş ürün (arşivlenmez). Ayrık: girdiği okutmaların hepsi ürüne sonradan bağlanmış ve belgeleri hâlâ
  okutmaya açıksa ürün arşivlenir, okutmalar yeniden ürününü bekler ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Bekleyen barkod).
- **Çakışma:** eski kod **aynen** başka bir üründeyse, o ürün arşivde olsa da (kod şubede tekildir). Kodun **öbür yazımı** (stok
  kodunda "X" ile "X.", barkodda 12, 13 ve 14 hane gibi denk biçimler) başka üründeyse yalnız geri almadan sonra ikisi birden
  satışta kalacaksa. Ayrık: ikizlik içe aktarmadan önce de vardıysa çakışma değildir, ürün o günkü hâline döner. "Önce de vardı"
  ikizin ürün geçmişinden okunur: içe aktarmadan beri eklenmemiş, arşivden alınmamış ve o kodu değişmemiş olmalı. Sınır: kodunun
  yalnız sondaki noktası sonradan silinen ikiz (§10.17) kodu değişmiş sayılır, ürün atlanır. Barkodunu bu içe aktarmada
  kopyadan devralan ürün çakışma değildir (§10.15). Öbür yazımı taşıyan ürünü **bu geri alma arşive kaldırıyorsa** da çakışma değildir: ikisi birden
  satışta kalmaz (denk barkodlu iki ürünün kaydedilebildiği dönemden kalan çift; içe aktarma birini arşivden almış, öbürünün barkodunu
  değiştirmişti). O ürün stokta kullanıldığı ya da sonradan değiştiği için satışta kalıyorsa çakışma sürer.
- **Geri gelme:** geri almanın arşivlediği ürün, o günden beri hiç değişmediyse (sürümü geri almanın yazdığı sürümse) sonraki
  içe aktarmada dosyadaki satırıyla **arşivden alınır**; elle değiştirilmiş ya da elle arşivlenmişse satır "ürün arşivde"
  hatası alır. Aynı stok kodu (sondaki nokta sayılmadan) satıştaki bir üründeyse arşivden alınmaz: ikisi birden satışa çıkardı.
  Aynı kodun iki yazımı da arşivdeyse ve dosya ikisini de gösteriyorsa **ikisi de döner**, satırları uyarı alır: hangisinin fazla
  olduğu dosyadan bilinmez, fazlası ürün sayfasından arşivlenir.
- Barkodu kopyadan satıştaki ürüne geçiren aktarma (§10.15) geri alınınca **ikisi birlikte** eski hâline döner; biri sonradan
  değiştiyse ikisi de olduğu gibi kalır.

### 10.8 Kayıt

- Göç 0134 (yalnız ekleme): `perakende_ice_aktarmalar` (dosya adı, biçim, dosya ve plan karması, durum: taslak, uygulandı,
  geri alındı; sayılar; kim ve ne zaman; rapor 30 gün saklanır) ve `perakende_ice_aktarma_urunleri` (ürün başına işlem, eski
  ve yeni değerler, sonraki sürüm; geri almanın tek kaynağı). Var olan tablolara sütun eklenmedi.
- Ürün geçmişine (§9.6) var olan türler toplu olarak yazılır; satır "içe aktarma" ya da "içe aktarma geri alındı" rozetini
  taşır.
- İşlem geçmişi: ürün başına "Perakende ürünü eklendi", "Perakende fiyatı değişti", "Perakende ürünü güncellendi",
  "Perakende ürünü arşivden alındı", "Perakende ürünü arşivlendi" (detayın sonunda "(içe aktarma)" ya da "(içe aktarma geri
  alındı)") ve bir özet satırı: "Perakende içe aktarma" (`{dosya}: n eklendi, m güncellendi, k arşivden alındı; h satır
  uygulanmadı`), "Perakende içe aktarma geri alındı" (`{dosya}: n ürün eski değerine döndü, m arşivlendi, k atlandı`).

### 10.9 Yetki ve maliyet

- Eylemler `requireCan("katalog.yonet")` (yönetici, müdür), veri katmanı §4'teki kapıyla: müdür yalnız kendi şubesinde;
  "Tümü", kafe ve kapalı şube reddedilir. Personel sayfayı açamaz.
- **Alış maliyetini yalnız yönetici içe aktarır.** Müdürün dosyasındaki Cost sütunu okunmaz ve önizlemede notla söylenir;
  müdürün indirdiği katalogda, hata dosyasında ve raporda Cost sütunu, değişiklik listesinde maliyet satırı yoktur
  (yöneticinin maliyetli içe aktarmasının raporunu müdür indirse de).
- İndirmeler eylemden base64 olarak gelir (yeni dosya ucu yok); dosyanın dili şubenin dilidir.

### 10.10 Sınırlar

| Ne | Sınır |
| --- | --- |
| Dosya | 4 MB (gönderilmeden ve sunucuda denetlenir) |
| Satır | 10.000 dolu veri satırı |
| Sütun | 250 |
| Hücre (tanınan sütunda) | 1.000 karakter |
| .xlsx'in içi | 500 parça, açılınca 40 MB (sıkıştırma bombası açılmadan durur; parça listesi iki türlü okunabilen zip, ZIP64 ve çok diskli zip açılmaz) |
| Taslak | 24 saat |
| Geri alma | 7 gün, yalnız son içe aktarma |
| Rapor | 30 gün |
| Ekranda | ilk 100 hata, ilk 50 uyarı, ilk 50 değişiklik, son 10 içe aktarma |

Sayfa ve eylemleri 60 saniyelik süreyle çalışır (`maxDuration`).

### 10.11 Ölçüm

`OLCUM_SUNUCU_URL=postgres://…/postgres npx tsx scripts/perakende-urun-olcum.ts`, 13 Aralık 2026, 4 çekirdekli geliştirme
makinesi, Postgres 16, Node 22. 3.500 satırlık ölçümler 5 tekrar (ilki ısınma), 10.000 satırlıklar bir kez:

| Ölçüm | Ortanca (ms) | p95 (ms) | Hedef (p95) |
| --- | ---: | ---: | --- |
| 3.500 satır önizleme (okuma + plan + taslak) | 342,1 | 368,6 | < 2 sn |
| 3.500 güncellemenin uygulanması | 978,5 | 1.016,0 | < 3 sn |
| Aynı dosyanın ikinci önizlemesi (0 işlem) | 292,0 | 343,8 | < 2 sn |
| 3.500 güncellemenin geri alınması | 646,3 | 664,0 | < 3 sn |
| 3.500 yeni ürünün uygulanması | 1.231,2 | 1.344,1 | < 3 sn |
| 3.500 yeni ürünün geri alınması (arşiv) | 694,1 | 743,1 | < 3 sn |
| 10.000 satır önizleme | 724,4 | – | – |
| 10.000 yeni ürünün uygulanması | 3.789,3 | – | (beklenen < 8 sn) |
| 10.000 ürünün katalog dosyası | 1.385,6 | – | – |
| 10.000 satırlık rapor dosyası | 564,7 | – | – |

Boyutlar: 10.000 ürünün katalog dosyası 0,68 MB (base64 0,90 MB), raporu 0,42 MB (base64 0,56 MB); hedef < 3 MB. 10.000
satırlık taslak girdisi 1,28 MB, fark raporu 1,31 MB JSON. Sürecin en yüksek belleği (rss) 499 MB. Aynı koşuda §9.7'nin
ölçümleri değişmedi (toplu uygulama 3.464 ürün 615 / 636 ms). Yeni dizin gerekmedi.

**Tedarikçi dökümü (KP-21b, 20 Aralık 2026).** `OLCUM_SUNUCU_URL=postgres://…/postgres DOKUM_DOSYASI=<döküm.xlsx> npx tsx
scripts/perakende-dokum-olcum.ts`; aynı makine, Postgres 16. Betik kendi geçici veritabanını kurar ve siler, yalnız sayı yazar
(ürün adı, fiyat ve dosyadaki başka bilgi yazılmaz). Gerçek döküm depoya konmadı, yalnız yerelde ölçüldü: 176 KB, 2.021 veri
satırı → **1.403 ürün** (618 birebir aynı satır birleşti, 0 hatalı, 0 uyarılı), 1.335 satırda kategori bulundu (56 kategori), 68
satır kategorisiz (tabloya bilerek alınmayan önekler; 21 Aralık'tan beri 2 ürün, 58 kategori: aşağıda "Kategori"). Önizleme 5 tur (ilki ısınma), uygulama üç boş şubede birer kez:

| Ölçüm | Ortanca (ms) | p95 (ms) |
| --- | ---: | ---: |
| Önizleme (okuma + ön geçiş + plan + taslak) | 209,2 | 255,6 |
| 1.403 yeni ürünün uygulanması | 456,0 | 482,6 |
| Aynı dosyanın ikinci önizlemesi | 175,4 | 197,9 |
| Geri alma (bir kez; 1.403 ürün arşivlenir) | 238,6 | – |

İkinci önizleme **0 işlem** (0 yeni, 0 güncel, 1.403 değişmeyen).

**Kasaya giden liste (KP-22) gerçek katalogla:** 1.403 kalem, 57 kategori (56 ve kategorisizlerin "Other" grubu), tek
sayfa; JSON 549,1 KB, gzip ile 46,2 KB (21 Aralık, karışık önekler adla ayrıldıktan sonra: 59 kategori, 46,3 KB; 1.403
barkodun her biri kasanın GTIN denkleriyle tek ürüne düşer). Ölçüm menü ucunun okumasıyla (`loadPosMenuContent`) yapıldı.

### 10.12 Kafeyi koruyanlar

- Kafenin dizinleri (menü, veri, fiyatlar, MCP, asistan, dışa aktarım, muhasebe paketi) içe aktarmanın dosyalarını ve yeni
  tabloları anmaz: sızıntı taraması (`tests/perakende-katalog.test.ts`) yeni tablo adlarını da yakalar; yeni sayfa izin
  listesine bilerek eklendi.
- Kapı kafe şubesini durdurur; sayfa kafede açılmaz. Menü, palet ve asistan değişmedi; bilgi tabanı yeniden üretilince fark
  yok. Kafenin tablo yazıcıları (`workbook.ts`, `csv.ts`) değişmedi; yeni dosyalar exceljs'i doğrudan kullanır ve hiçbir
  hücreye formül yazmaz (adı "=1+1" olan ürün metin kalır).
- Göç yalnız iki yeni tablo; şube silme sayacı içe aktarma kaydını da sayar (kaydı olan şube silinmez, kapatılır).
- Dosya kullanıcıdan gelir, dışarıya istek yoktur (site yokken de çalışır).
- Veritabanı testi Tuzla ve Marina'nın verisini önce ve sonra karşılaştırır; `tests/perakende-katalog-sabit-db.test.ts`
  değişmeden geçer.
- Denemeler: saf kurallar `tests/perakende-ice-aktarma.test.ts` (ayrıştırma, eşleme, plan, kitaplar) ve
  `tests/perakende-ice-aktarma-dokum.test.ts` (tedarikçi dökümü, §10.14), veritabanıyla akış
  `tests/perakende-ice-aktarma-db.test.ts` (önizleme = uygulama, yarışlar, geri alma, maliyet, indirmeler, tedarikçi dökümü
  Kenya ve Türkiye şubesinde, kafe),
  tarayıcıda `scripts/magaza-urun-e2e.ts`'in 10. adımı (320, 768 ve 1280 px; 3.500 satırlık dosyayla uygula ve geri al).

### 10.13 Açık sorular (sahibe)

Uygulama varsayımla ilerledi; yanıtlar yalnız sabit ve metin değiştirir.

1. madamecoco.co.ke'nin gerçek ürün dışa aktarımı ve platformu nedir; kasanın fiyatı "Sale" mi "Regular" mı? *Varsayım:*
   ilk sürüm şablon ve tartışmasız eş adlarla çıktı; site profili örnek gelince KP-21b'de eklenir. *20 Aralık 2026:* gelen
   örnek sitenin değil tedarikçinin ürün dökümü; kasanın fiyatı KASA, liste fiyatı ETİKET sütunudur (§10.14). Site profili
   hâlâ açık.
2. Hatalı satırlar atlanıp geçerliler yazılsın mı? *Varsayım:* evet, sayı onay penceresinde.
3. "Boş = değiştirme, - = kaldır" uygun mu? *Varsayım:* evet.
4. Geri alma 7 gün ve yalnız son içe aktarma; eklenen ürün silinmez, arşivlenir. *Varsayım:* evet.
5. Müdür içe aktarabilsin mi (maliyetsiz)? *Varsayım:* evet (KP-56'nın tablosunda böyle; sahibin yanıtı S13'le birlikte).
6. Fiyat 0 ve yarıdan çok değişim uyarı mı, ret mi? *Varsayım:* uyarı, sayı onay penceresinde.
7. İlk içe aktarma işlem geçmişine yaklaşık 3.500 satır yazar. *Varsayım:* toplu işlemin emsaliyle evet; istenirse yalnız özet
   ve fiyat satırına iner.

Kapsam dışı: sütun eşleme ekranı, site dışa aktarımının platform profili, dosyada olmayanı arşivlemek, stok miktarı ("Stock"
yok sayılır), görsel ve açıklama, çok şubeli dosya, URL'den çekme ve zamanlanmış eşitleme, KRA kod listesiyle doğrulama
(eTIMS dalgası), .xls/.ods/Numbers, barkod takası, sıfır onarımı, CSV indirme, açılır listeler.

### 10.14 Tedarikçi dökümü (KP-21b, 20 Aralık 2026)

Sahibin kararı (20 Aralık 2026): Madame Coco'nun kendi ürün dökümü (barkod listesi; fatura satırlarından çıkan .xlsx) İçe
aktar sayfasına **olduğu gibi** yüklenir, sütunları elle değiştirilmez. Tasarım bir **tedarikçi biçimleri kütüğü**dür
(`TEDARIKCI_BICIMLERI`, `src/lib/perakende/ice-aktarma-dokum.ts`); bugün tek kaydı var. Yeni tedarikçi kütüğe bir kayıt
(sütun rolleri, imza, boş sayılan değerler, kategori tablosu, notun açıklaması) ekler; plan, uygulama ve geri alma değişmez.

**İmza.** Başlıklar §10.2'deki gibi normalleştirilir (büyük/küçük harf, Türkçe harf, boşluk, satır sonu, noktalama fark etmez).
Madde Kodu, Madde Açıklaması, SKU, BARKOD, ETİKET ve KASA'nın **hepsi** varsa dosya Madame Coco dökümüdür. İmza tutmayan dosya
bugünkü yoldan okunur ve **bayt bayt aynı** sonucu verir (şablon ve şablona yakın dosyaların taslak, plan ve karması değişmeden
önceki koddaki gibi; testte sabit karmalarla). 28 Aralık 2026'dan beri tek fark SKU'nun sondaki noktasıdır (§10.15); test noktayı
geri koyup aynı karmaları bulur.

**Eşleme.**

| Döküm sütunu | Alan | Kural |
| --- | --- | --- |
| BARKOD | Barkod | Olduğu gibi (§10.5'in kod kuralları) |
| SKU | SKU | Sondaki "." alınmaz (§10.15): bedensiz ürünün beden işaretidir |
| Madde Kodu | Grup kodu | Çeşitleri bir araya toplar; kategorinin de kaynağı |
| Madde Açıklaması | Ad | |
| Renk Açıklaması | Nitelik "Colour" (İngilizce şube) / "Renk" (Türkçe şube) | "Standart" yazılmaz |
| Beden | Nitelik "Size" / "Beden" | "." ya da boş yazılmaz |
| KASA | Fiyat (kasanın satış fiyatı) | Şubenin para biriminde |
| ETİKET | Liste fiyatı | KASA'ya eşitse liste fiyatı yok: yeni üründe boş kalır, var olan ürünün eski liste fiyatı silinir (şablondaki "-" gibi); KASA'dan küçükse bugünkü kural (satır hatalı) |
| Renk Kodu | okunmaz | Renk kodu SKU'nun içinde |
| Fatura Tarihi | okunmaz (yalnız yinelenen satırın en yenisini seçmek için) | Tarih hücresi satırı hataya düşürmez |
| E-Fatura Seri Numarası, Müşteri Firma Adı | okunmaz | Tarih hücresi de olsa satırı hataya düşürmez |

Tutarlar şubenin para biriminde okunur: para dönüşümü, ölçekleme, ülke ya da para sabiti yok; KES'in tam şilin kuralı aynı.
Dökümde vergi, satış birimi, satışta ve maliyet sütunu yok: yeni ürün bunların varsayılanını alır (mağazanın KDV'si, adet,
satışta), var olan ürünün bu alanları değişmez. Personel içe aktaramaz, maliyet okunmaz.

**Yinelenen satırlar.** Döküm fatura satırlarından çıktığından aynı ürün birden çok kez geçer.

- Okunan alanları birebir aynı satırlar tek satıra iner (ilk satır kalır); sayısı dosya notunda yazar. Fiyat ve liste fiyatı okunan
  tutarla karşılaştırılır: bir satırda 1250 sayısı, öbüründe "1,250.00" metni aynı fiyattır.
- Aynı barkodun (barkodsuzda SKU'nun) satırları **yalnız fiyatta** ayrışıyor ve fatura tarihleri farklıysa en yeni faturanın
  satırı alınır; o satıra uyarı yazılır (eski ve yeni tutarlar, iki faturanın tarihi, eski satırın numarası). Tutarlar şubenin
  para biriminde, tarihler şubenin dilinde yazar.
- Başka her farkta (ad, renk, beden ayrı; tarih aynı ya da okunamıyor; tutar okunamıyor) satırlar olduğu gibi kalır ve bugünkü
  kural işler: aynı anahtarı gösteren iki satırın ikisi de hatalıdır (§10.4).

**Kategori.** Madde Kodu'nun önekinden (baştaki rakam ve harfler, ör. "1KNTFM") kütükteki tabloyla, şubenin dilinde ve iki
seviyede ("Ev tekstili > Nevresim takımı" / "Home textiles > Duvet cover sets"). Tablo kütüğün verisidir ve gerçek dökümün 113
önekinden kuruldu; anlamı ürün adlarından açıkça çıkmayan önek tabloda yoktur, o ürünler kategorisiz kalır. 21 Aralık 2026'da (sahip: "en
profesyonel şekilde hallet") önceden bırakılan önekler yerleşti: 1KSUPL (supla) amerikan servis; 1KBNYO (banyo seti) ve 1KMSRP
(maşrapa) yeni "Banyo aksesuarı / Bath accessories"; 1KALTA (şap taşı) yeni "Kişisel bakım / Personal care". **Karışık önek
ürünün adıyla ayrılır** (alt kategorinin `adla` kuralı: önek tutar ve adında sözcüklerden biri geçerse, Türkçe büyük-küçük
harfe duyarsız; önekin kendi alt kategorisinden önce denenir): 1KKASE kase, adında "tabak" geçen tabak, "tepsi" ya da "sufle"
geçen fırın kabı; 1KMGRC'de "sabunluk" banyo aksesuarı, "şişe" sürahi ve şişe, öbürü kategorisiz. Tabloda olmayan tek önek
1KRYLS ("royal set": ne olduğu adından çıkmıyor); o ürünlere kategori ürünün sayfasından elle verilir.
Kategori **yalnız yeni ürüne** yazılır; var olan ürünün kategorisi (elle seçilmiş olsun olmasın) hiç değişmez. Dökümde
kategori sütunu yoktur, bu yüzden "boş hücre değişmez" kuralı (§10.3) korunur ve aynı dosyanın ikinci yüklemesi 0 işlemdir.

**Notlar ve akış.** Önizlemenin dosya notu biçimin tanındığını ve neyin nereden okunduğunu sade dille söyler; birleşen satırların
ve kategorisi bulunan / bulunmayan satırların sayısı da notta yazar. Ön geçiş dosya okunurken çalışır: taslak dökümün kendisini
değil kanonik hücreleri saklar (`girdi.dokum` biçimin kodu, `yeniKategoriler` satır başına yeni ürünün kategorisi), bu yüzden
önizleme = uygulama (plan karması), geri alma, "aynı dosya yeniden = 0 işlem" ve tam rapor şablon dosyasındaki gibi çalışır.
**Hatalı satır dosyası** dökümün okunan sütunlarını **dökümün kendi başlıklarıyla** taşır (Error ve Row ile Madde Kodu, Madde
Açıklaması, Renk Açıklaması, Beden, SKU, BARKOD, ETİKET, KASA; okunmayan sütunlar dosyada yok, "Standart" renk ve "." beden boş
hücre, ETİKET'i KASA'ya eşit satırda ETİKET "-"): düzeltilip yüklenince yine döküm olarak tanınır. Kararın izin verdiği şablon
başlıklarına gerek kalmadı.

**Gizlilik.** Gerçek döküm yalnız yerelde ölçüm ve doğrulama için kullanıldı; depoya konmaz. Testler, belgeler ve kayıtlar
dosyadaki müşteri adını, fatura numaralarını ve gerçek fiyatları taşımaz. Testler aynı biçimde **sentetik** çalışma kitabı
kurar (uydurma barkodlar, sağlama haneleri geçerli).

**Kafe.** Tuzla ve Marina'nın hiçbir ekranı, tablosu ve dosyası değişmedi; göç yok. Kural `src/lib/perakende/ice-aktarma-dokum.ts`
(saf), okuma `src/server/perakende/ice-aktarma.ts` (`iceAktarmaOnizle`, şubenin dili ve para birimiyle), metinler
`src/lib/perakende/ice-aktarma-metin.ts`. Denemeler: `tests/perakende-ice-aktarma-dokum.test.ts` (imza, imzasız dosyanın
değişmeyen karmaları, eşleme, birleşme, en yeni fatura, kategori, notlar, hata dosyasının gidiş-dönüşü) ve
`tests/perakende-ice-aktarma-db.test.ts`'in döküm senaryoları (Kenya ve Türkiye şubesi; uygula, ikinci yükleme 0 işlem, elle
değişen kategori korunur, hata dosyası, rapor, geri alma). Ölçüm §10.11.

### 10.15 Stok kodunun sondaki noktası (28 Aralık 2026)

**Nereden geliyor.** Tedarikçi stok kodunu bir formülle birleştirir: madde kodu + renk kodu + beden. Bedensiz üründe beden
hücresi "." olduğundan kod nokta ile biter ("9XTST0001015."). Nokta kodun parçası değildir. 20 Aralık'ta kod olduğu gibi
alınmıştı; listeler noktayı göstermiyordu ama içe aktarma "X" ile "X."yi iki ayrı kod sayıyor, noktasız gelen satır **ikinci
ürün** açıyordu.

**Bugünkü kural** (`noktasizStokKodu`, `src/lib/perakende/katalog.ts`):

- Yalnız sondaki nokta ve boşluk atılır. İç nokta, tire, eğik çizgi, virgül ve yalnız noktadan oluşan kod aynen kalır; barkod ve
  grup koduna dokunulmaz (örneklerde ve dökümde yalnız sondaki noktanın kaynağı belli).
- Yeni ürün noktasız kodla yazılır. Dosyadan kaç kodun noktası alınmadığı dosya notunda yazar.
- Noktalı ve noktasız kod iki yönde de aynı ürünü bulur; dosyada iki satır yalnız noktayla ayrışıyorsa aynı koddur (tekrar).
- **Kayıtlı ürünün kodu içe aktarmayla değişmez.** Fark yalnız noktaysa satır "değişen" sayılmaz; kayıtlı kodu hâlâ noktalı
  olan ürün sayısı ayrı notta yazar. Kayıtlı kodların temizliği §10.17.
- Katalogda "X" ve "X." **iki ayrı üründeyse** satır hiçbirine yazılmaz: "Bu stok kodu iki ayrı üründe…" hatası iki ürünün adını
  yazar. Satırda doğru ürünün barkodu ya da Panel no'su varsa ona yazılır. Biri arşivdeyse satışta olan alınır. İndirilen katalog
  bu durumda da olduğu gibi geri yüklenir (0 işlem).

**Hangi mağazada.** Bu kural ve §10.16'nın barkod uyarıları içe aktarma kullanan **her mağazada** geçerlidir, tek bir mağazaya ya da
tedarikçiye bağlı değildir. Kodunun sonuna bilerek nokta koyan mağazada da nokta içe aktarmada atılır. Kafelerin ürün içe aktarması
yoktur, onlarda hiçbir şey değişmez.

**Geri alınmış aktarmanın kopyası.** Bu değişiklikten önce noktasız gelen satır ikinci ürün açtıysa ve o aktarma geri alındıysa kopya
arşivde durur, **barkod hâlâ ondadır**. Aynı dosya yeniden yüklenince barkod kopyayı, stok kodu satıştaki ürünü gösterir. Kopya geri
almadan beri hiç değişmediyse, aynı kodu taşıyan satışta **tek** ürün varsa ve o ürünün barkodu yoksa satır satıştaki ürüne yazılır:
barkod ona geçer, kopya barkodsuz arşivde kalır, satır uyarı alır ("Barkod … bu ürüne geçiyor"). Kasada satıştaki ürün ve kimliği
değişmez, yalnız barkodu gelir; geri alma ikisini birlikte eski hâline döndürür. Koşullardan biri tutmazsa satır hiçbir
ürüne yazılmaz: satışta aynı kodlu iki ürün varsa ya da ürünün kendi barkodu varsa hata bunun geri alınan aktarmadan kalan kopya
olduğunu ve ne yapılacağını söyler; kopya geri almadan sonra elle değiştiyse iki ürünün adını yazar, arşivdekini belirtir. Kopya stok kodunu korur: §10.17'nin listesinde o çift çakışma olarak kalır.

Satıştaki ürünün kendi barkodu varken dosyadaki doğruysa: o ürünün barkodu ürün sayfasından silinir, aynı dosya yeniden yüklenir; barkod
kopyadan ona geçer ve kopyanın koduyla bekleyen okutmalar (bitmiş sayımınkiler de) ona bağlanır. Kopya arşivden **alınmaz**: alınsaydı
bekleyen okutmalar kopyaya bağlanır, bitmiş sayımda da onda kalırdı.

Ürün formu değişmedi: elle yazılan kod olduğu gibi saklanır, "X" varken "X." ayrı ürün olarak girilebilir.

Bu değişiklikten önce önizlenip uygulanmamış taslakta plan farklı çıkarsa uygulama "yeniden önizleyin" der; hiçbir şey yazılmaz.

### 10.16 Önizlemede satır grupları ve barkod uyarıları (28 Aralık 2026)

Sayaçların altında dosyanın satır dağılımı bir cümleyle yazar, altında grup düğmeleri durur. "Hepsi" alışılmış listelerdir; bir
grup seçilince yalnız onun ilk 50 satırı görünür. Hepsi tam rapordadır: işaretli satırlar "Gruplar" sayfasında (işaret başına bir
sütun, süzülebilir), yeni, değişen ve arşivden dönen satırlar "Değişiklikler" sayfasında.

**Sonuç: her satır tam bir yerde.** Yeni + değişen + arşivden dönen + değişmeyen + uygulanmayan = okunan satır; tedarikçi
dökümünde bunlara aynı ürünün satırıyla **birleşenler** eklenir. Toplam dosyanın dolu satır sayısıdır.

**İşaret: ayrıca sayılır**, bir satır birden çoğunu taşıyabilir, toplamları satır sayısını vermez (kural ekranda da yazar):

| İşaret | Hangi satır | Satıra ne olur |
| --- | --- | --- |
| Tekrar eden | Aynı barkod, stok kodu ya da ürün dosyada birden çok satırda (aynı barkod iki ayrı stok kodunda da) | Hiçbiri uygulanmaz. Tedarikçi dökümünde birebir aynı satırlar tek satırda birleşir; yalnız fiyat ayrışıyor ve fatura tarihleri farklıysa en yeni fatura alınır |
| Geçersiz barkod | Barkod hücresi okunamadı, yazan kod barkod numarası değil ya da son hanesi tutmuyor | Aşağıda |
| Fiyatsız | Aktarmadan **sonra** fiyatı olmayacak ya da 0 olacak ürün | Fiyatı boş yeni ürün eklenmez; fiyat 0 uyarıdır |
| Kategorisiz | Aktarmadan **sonra** kategorisi olmayacak ürün | Yazılır; kategori sonra verilir |

Kayıtlı ürünün boş fiyat ya da kategori hücresi eski değeri korur (§10.3), o yüzden işaretlenmez. Uygulanmayan satırda kayıtlı ürünün
bugünkü fiyatına ve kategorisine bakılır (dosyadaki yazılmayacak). Hangi ürün olduğu anlaşılamayan satır (barkodu, stok kodu ya da
Panel no'su okunamadı, iki ayrı ürünü gösteriyor) fiyatsız ve kategorisiz sayılmaz.

Dökümde birleşen satırlardan **kalan satır** "Tekrar eden" grubundadır ve birleşenlerin numaralarını yazar ("Aynı ürünün 2 satırı daha
var, bununla birleştirildi: 3, 7"; en çok 20 numara, sayı tam). Düğmenin sayısı kalan satırlarındır, birleşen satır sayısı dağılım
cümlesindedir. Birleşme uyarı sayılmaz.

**Barkod yerine gelen kod.** Üç uyarı da satırı durdurmaz; cümle ne bulunduğunu, satıra ne olacağını ve ne yapılacağını söyler. Ürünün
kayıtlı barkodu zaten oysa cümle bunu yazar, satır başka nedenle uygulanmıyorsa "yazılır" demez:

- Harf ya da işaret var ("K0012345678" gibi, tedarikçinin iç kodu olabilir): barkod numarası değil. Ürünün **kayıtlı geçerli barkodu varsa kod
  yazılmaz**, barkod yerinde kalır, satırın öbür hücreleri uygulanır (sahip, 29 Aralık 2026). Önizleme bunu ayrı uyarıyla söyler (`barkod_korundu`; satır
  "Geçersiz barkod" grubundadır, "Barkod değişiyor" yazmaz). Kod gerçekten barkodsa ürün sayfasından yazılır. Yeni üründe, barkodsuz üründe ya da kayıtlı
  barkodu da geçersiz olan üründe kod barkod olarak yazılır, ürün ancak etiketinde bu kod basılıysa okutulunca bulunur; etikette rakamlı barkod
  varsa hücreye o yazılmalı. Kod başka bir üründeyse satır yine hatalıdır.
- Yalnız rakam ama 8, 12, 13 ya da 14 hane değil: rakam eksik ya da fazla olabilir.
- Son hanesi (sağlama) tutmuyor: bir rakam yanlış olabilir. 14 haneli koli kodunda da bakılır.
- Yalnız rakamdan oluşan sorunlu numara, ürünün **kayıtlı geçerli barkodunun yerine geçiyorsa** cümle bunu açıkça söyler (eski barkod okutulunca ürün artık
  bulunmaz; kalsın isteniyorsa hücre boşaltılır) ve grupta "Barkod değişiyor: eski → yeni" de yazar. Dolu hücre
  yazılır (§10.4): etiketin kendisi hatalı basılmış olabilir. Bu yüzden ürününü yitirip yeniden bekleyen okutmaların sayısı içe aktarmanın sonucunda yazar
  ([MAGAZA-STOK.md](MAGAZA-STOK.md) › Bekleyen barkod).

Reddedilmez, çünkü okuyucular, kamera ve kasa Code 128 etiketi okur ve mağazanın kendi bastığı kod harfli ya da kısa olabilir
([BARKOD.md](BARKOD.md)). Ürün formunun uyarısı değişmedi. "8.68E+12" ve sayıya dönüp bozulmuş kod bugünkü gibi satır hatasıdır:
rakamları kayıp olduğundan yazılamaz.

Kural `src/lib/perakende/ice-aktarma-plan.ts` › `planla`, gruplar `ice-aktarma.ts` › `gruplariKur`, ekran
`src/components/magaza/ice-aktarma-gruplar.tsx`. İşaretler plana, karmaya ve sayılara girmez; bundan önceki aktarmaların
raporunda yoktur, onlarda düğmeler çizilmez. Denemeler: `tests/perakende-ice-aktarma-gruplar.test.ts` (denklik 300 rastgele
dosyayla) ve `tests/perakende-ice-aktarma-nokta.test.ts`.

### 10.17 Kayıtlı kodların noktasını temizleme planı (sahibin onayını bekliyor)

Canlıda **çalıştırılmadı**. Panelde düğmesi yok, kendiliğinden çalışmaz; betik `scripts/stok-kodu-noktasi.ts`.

1. **Önce bakılır:** kuru çalışma hiçbir şey yazmaz; kaç kodun temizleneceğini, kaçının kasaya giden ürün olduğunu, çakışanları ve
   her satırın eski → yeni halini listeler. Onay bu listeyle istenir.
2. **Çakışana dokunulmaz:** noktasız kod başka bir üründeyse (arşivde de olsa) ya da başka ürünün barkoduysa (baştaki sıfırla yazılmış
   12, 13 ve 14 haneli denkleri dahil) ikisi de olduğu gibi kalır ve listelenir; hangisinin doğru olduğuna siz karar verirsiniz. Arşivdeki ürüne de dokunulmaz.
3. **Sonra uygulanır:** yalnız onaylanan liste, tek seferde. Arada katalog değiştiyse hiçbir şey yazılmaz, 1. adıma dönülür. Katalog o
   anda başka bir işlemde kilitliyse de hiçbir şey yazılmaz, aynı komut biraz sonra yeniden çalıştırılır.
4. **Yazılan yalnız stok kodudur.** Ad, fiyat, barkod, kategori ve stok değişmez; ürünün geçmişine ve işlem geçmişine eski → yeni
   yazılır.
5. **Geri alınabilir:** eski kodların listesi yazımdan önce dosyaya konur; aynı betik noktaları geri koyar, sonradan elle değişen
   ürünü atlar. Yazılmadığı kesin olan denemenin listesi silinir; sonuç belli değilse (bağlantı koptu) liste durur ve betik nasıl
   anlaşılacağını söyler. Var olan bir dosyanın üstüne yazılmaz.
6. **Kasada:** kasa ürünü panelin ürün numarasıyla tanır; ikinci ürün açılmaz, fiyat, stok ve satış geçmişi değişmez. Kasa listeyi
   sıradaki eşitlemede bir kez yeniden alır ve kayıtlarında o kadar üründe "mağaza bilgisi" değişti diye görünür.

**Riskler.** Kasada stok kodu elle yazılarak aranıyorsa bugün noktalı, temizlikten sonra noktasız yazılmalı (barkod okutma
etkilenmez). Noktasız kod kasanın panelden gelmeyen bir ürünündeyse kasa bu ürünün stok kodunu boş bırakır ve uyarır; bunu kuru
çalışma göremez. Son içe aktarma geri alınacaksa **önce** o yapılmalı: kodu temizlenen ürün "sonradan değişti" sayılıp atlanır.
Önizlenmiş ama uygulanmamış içe aktarma yeniden önizleme ister. Gün içinde değil, kasa kapalıyken yapılması iyidir.

**Şart değil:** içe aktarma, sayım ve okutma noktayı zaten saymaz; temizlik kasada elle arama, dışa aktarım ve düzen içindir. Sık
gerekecekse doğal yeri Ürünler › Toplu işlem'dir (önizle ve uygula orada hazır); yapılmadı.

```
DATABASE_URL=… npx tsx scripts/stok-kodu-noktasi.ts --sube <kimlik>
… --sube <kimlik> --uygula <kuru çalışmanın özeti> --liste <dosya.json>
… --geri-al <dosya.json> [--uygula]
```

Denemeler: `tests/stok-kodu-duzeltme.test.ts` ve `tests/stok-kodu-duzeltme-db.test.ts` (betik kendi sürecinde, geçici
veritabanında).
