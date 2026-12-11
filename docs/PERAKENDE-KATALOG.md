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

Kafe tablolarına sütun ya da bağ eklenmedi. Gün alımında perakende satırını bu kataloğa bağlamak KP-20b'nin, kasaya göndermek
KP-22'nin, ekran KP-23'ün, toplu içe aktarma KP-21'in işi.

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
| kategori yolu | `kategori_yolu` | hayır | `"Bedroom > Bed Linen > Duvet Covers"`; en çok 6 seviye, seviye 80 karakter; dizi de verilebilir |
| satış birimi | `satis_birimi` | `adet` | `adet`, `cift`, `takim`, `paket`, `metre`, `kg` (kasayla aynı kodlar; kod kalıcıdır, yeni birim sona eklenir) |
| satış fiyatı | `fiyat` | evet | KDV dahil, alt birimde, ≥ 0 |
| liste fiyatı | `liste_fiyati` | hayır | Üstü çizili fiyat: satış fiyatından küçük olamaz (eşit ya da boşsa indirim yok) |
| vergi kodu | `vergi_kodu` | hayır | Şubenin ülkesinin kodlarından biri (Kenya: B %16, C %0, A muaf); boşsa şubenin varsayılanı (B). Türkiye şubesinde boş |
| alış maliyeti | `alis_maliyeti` | hayır | Alt birimde; yalnız yönetici okur ve yazar (§4) |
| menşe ülke | `mense_ulke` | hayır | KRA alanı; ISO 3166-1 alfa-2 biçimi (`TR`, `CN`) |
| ambalaj birimi | `ambalaj_birimi` | hayır | KRA alanı; bugün yalnız biçim (1–5 harf ya da rakam), KRA listesi eTIMS dalgasında |
| miktar birimi | `miktar_birimi` | hayır | KRA alanı; ambalaj birimi gibi |
| sınıflandırma kodu | `siniflandirma_kodu` | hayır | KRA ürün sınıflandırma kodu; bugün yalnız biçim |
| satışta | `aktif` | `true` | Satış dışı ürün listede kalır, kasaya gitmez (KP-22) |
| arşiv | `arsivlendi_at` | — | Silme yok, arşiv var (§3) |
| sürüm | `rev` | 1 | Her yazımda 1 artar; değişiklik yoksa artmaz. KP-22'de kasaya değişikliği bildirir |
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

Dizinler: `(branch_id, barkod)` ve `(branch_id, sku)` tekil (boş olanlar hariç, arşivdekiler dahil); `(branch_id, grup_kodu)`
ve kategori öneki araması için `(branch_id, kategori_yolu text_pattern_ops)`. Veritabanı kısıtları uygulamanın kurallarını
ikinci kez denetler (ad, kod uzunlukları, nitelikler dizi, fiyat ≥ 0 ve liste ≥ satış, maliyet ≥ 0, vergi ve KRA biçimleri).

**Kenya şilini tam şilin:** KES ondalıksız gösterilir (şube profilinde `kesir` 0) ve kasa tam birim ister; satış ve liste
fiyatı tam şilin olmalıdır ("Fiyat tam KES olmalı (bu para biriminde kuruş yok)").

**Barkodun sağlaması:** EAN-13, EAN-8, UPC-A ve UPC-E biçimindeki barkodun sağlama hanesi denetlenir; tutmuyorsa ürün yine
yazılır, yanıta uyarı eklenir ("… barkodunun sağlama hanesi tutmuyor (EAN-13): yanlış yazılmış olabilir, etiketiyle
karşılaştırın"). Başka biçimler (mağazanın kendi kodu, Code 128) olduğu gibi kabul edilir. Bu yardımcı geçici olarak
`src/lib/perakende/katalog.ts`'tedir; okuyucu bileşeni (KP-47a) ana dala girince onunkiyle birleştirilir.

## 3. Tekillik ve arşiv

Barkod ve stok kodu şubede tekildir; başka mağazada aynı barkod serbesttir (aynı ürün iki mağazada farklı fiyatla satılır).
Çakışmada cümle çakışan ürünü adıyla söyler: "Bu barkod bu şubede başka bir üründe: Duvet Cover Set", "Bu stok kodu (SKU) bu
şubede başka bir üründe: …". Yazım önce denetler; iki yazım aynı anda denetimi geçerse veritabanının tekil dizini ikinciyi
durdurur ve aynı cümle döner (ham veritabanı hatası kullanıcıya gitmez).

Ürün silinmez, arşivlenir: yakında stok belgeleri (KP-46a) ve günün satırları (KP-20b) ürüne bağlanacak. Arşivdeki ürün
listede görünmez (süzgeçle görünür), barkodla bulunur, düzenlenemez ("Ürün arşivde: önce arşivden geri alın") ve barkodunu
ve stok kodunu tutar: aynı barkodla yeni ürün açılmaz, geri alınca çakışma çıkmaz. Arşivlemek ve geri almak `rev`'i artırır.

## 4. Kim ne yapar

Yetenek `katalog.yonet` (`src/lib/roles.ts`, [ROLLER.md](ROLLER.md)): yönetici ve müdür. Personel kataloğu açamaz.
Mağaza şubesinde kimin ne gördüğünün tam tablosu KP-56'da gelir; o zamana dek geçici kural:

- **Müdür** yalnız kendi şubesinin kataloğunu okur ve yazar. Başka şubenin kataloğunu hiçbir yoldan okuyamaz: liste, barkod,
  tek ürün ve yazım "Bu katalog Mombasa şubesinin; hesabınız Nairobi şubesinde" der; kendi şubesinin adresiyle başka şubenin
  ürün kimliği de bulunmaz.
- **Fiyat:** müdür kendi mağazasının satış ve liste fiyatını yazar. Kafede fiyat değiştirmek yalnız yöneticinin işidir
  (Kullanıcılar ve roller tablosu); mağazada bu fark bilinçli ve geçicidir, KP-56'nın açık sorusudur (müdür fiyatı yazsın mı,
  yoksa yalnız önersin mi).
- **Alış maliyeti** yalnız yöneticinin yanıtındadır (panelde ürün maliyeti ve kâr yöneticinin); müdürün yanıtında alan hiç
  yoktur ve müdür maliyet yazamaz ("Alış maliyetini yalnız yönetici yazar").
- **"Tümü"** ve **kafe şubesi** reddedilir ("Perakende kataloğu tek mağazada açılır: önce şubeyi seçin", "Bu şube perakende
  şubesi değil: …"). **Kapalı şube**nin kataloğu okunur, yazılmaz.

Kişi oturumdan gelir; şube kimliği istemciden gelse de kişinin şubesiyle denetlenir. Bu adımda sunucu eylemi ve ekran yok
(KP-23 ekleyecek, kapısını `requireCan("katalog.yonet")` ile alıp kişiyi bu katmana verecek).

## 5. Veri katmanı

`src/server/perakende/katalog.ts` (yalnız sunucu): `katalogListele` (ad içinde, barkod tam, stok kodu başı, grup kodu tam
arama; kategori öneki: "Bedroom" kendisini ve "Bedroom > …"yı bulur, "Bedrooms"u bulmaz; durum: açık, satışta, satış dışı,
arşiv, hepsi; sayfa 50, en çok 200; ada göre sıralı), `barkodlaBul` (okutulan metin kasanın kuralıyla çevrilir), `urunGetir`,
`urunOlustur`, `urunGuncelle` (yama: gönderilmeyen alan değişmez, birleşmiş hâlin kuralı denetlenir), `urunArsivle` (arşiv ve
geri alma). Girdi `src/lib/perakende/katalog.ts`'teki Zod şemasıyla doğrulanır (tanınmayan alan reddedilir; düzenleme şeması
varsayılan uygulamaz).

Her yazım tek veritabanı işlemidir: satır, `rev` + 1 ve işlem geçmişi satırı birlikte. İşlem geçmişi (şubenin):
"Perakende ürünü eklendi", "Perakende fiyatı değişti" (eski → yeni, liste fiyatı dahil), "Perakende ürünü güncellendi" (değişen
alanların adı), "Perakende ürünü arşivlendi", "Perakende ürünü arşivden alındı".

## 6. Kafeyi koruyanlar

- **Tarama testi** (`tests/perakende-katalog.test.ts`): `src/` ve `scripts/` altında tabloyu ve veri katmanını yalnız izinli
  dosyalar anar (şema, veri katmanı, şube düzenlemesi, şube silme sayacı). İçe aktarmalar çözülerek bakılır: takma adlı
  (`@/server/perakende/…`), göreli (`../perakende/katalog`) ve dinamik içe aktarma aynı yakalanır; saf kurallar
  (`src/lib/perakende/`) her yerden içe aktarılabilir; kafenin okuyucuları (Ürünler, Fiyatlar,
  Satışlar, menü ucu, bağlantı, ürün maliyetleri ucu, dışa aktarım, muhasebe paketi, asistan, MCP) dokunmaz.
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

## 7. Kasaya giden alanlar (KP-22 için)

KP-22 menü ucunda perakende kalemini bu tablodan kurar; alanlar kasanın mağaza ürün alanlarıyla (AsilPOS deposu
`shared/urun-alanlari.ts`, KP-13; vergi kodu KP-6) aynı anlamda ve aynı sınırlardadır. Uçtaki adlar KP-22'nin sözleşmesinde
(`docs/03-ENTEGRASYON.md`) yazılır.

| Katalog | Kasadaki ürün alanı |
| --- | --- |
| `ad` | ad |
| `barkod` | barkod |
| `sku` | stok kodu |
| `grup_kodu` | grup kodu |
| `nitelikler` | nitelikler |
| `satis_birimi` | satış birimi |
| `fiyat` | fiyat |
| `liste_fiyati` | liste fiyatı |
| `vergi_kodu` | vergi kodu (boşsa profilin varsayılanı) |
| `kategori_yolu` | kategori |
| `aktif`, `arsivlendi_at` | satışta mı (arşivdeki ve satış dışı kasaya gitmez) |
| `rev` | değişiklik işareti |
| `mense_ulke`, `ambalaj_birimi`, `miktar_birimi`, `siniflandirma_kodu` | KRA alanları (eTIMS dalgası) |
| `alis_maliyeti` | gitmez |

## 8. Sıradakiler

KP-20b (gün alımında perakende satırını bu kataloğa bağlamak), KP-21 (toplu içe aktarma), KP-22 (menü ucunda perakende
kalemi), KP-23 (ürün ekranı ve sunucu eylemleri), KP-46a (stok belgesi ürüne bağlanır; [MAGAZA-STOK.md](MAGAZA-STOK.md)), KP-56 (rol tablosu; alış maliyetini
kimin gördüğü orada kesinleşir).
