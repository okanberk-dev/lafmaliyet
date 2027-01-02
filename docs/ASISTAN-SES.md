# Sesli ve yazılı asistan (ElevenLabs): araç sözleşmesi

Durum: 3 Aralık 2026, PEL-1 (çekirdek), PEL-2 (kurulum betiği, oturum ve webhook uçları, Ayarlar › Asistan, görüşme
kaydı), PEL-3 (ekran: sağ panoda "Sesli asistan" sekmesi, aşağıda "Ekran (PEL-3)"), PEL-3b (yöneticiye dosya ekleme,
aşağıda "Dosya ekleme"), PEL-4 (eksik okuma araçları, Onaylar'a fiyat önerisi) ve PEL-5 (telaffuz sözlüğü, maliyet
kartının ayrıntısı, saklama, aydınlatma metni, yetim araç düzeltmesi). 1 Ocak 2027, P2: kurulum ve güncelleme Ayarlar ›
Asistan'daki düğmeyle, ajanın modelleri ve ayarları, görüşme takvimi (aşağıda "Kurulum", "Ajanın ayarları", "Takvim"). 1 Ocak 2027, P3: sesle iş yapma (aşağıda "Sesle iş yapma"). **Kapalı
bayrağın arkasında**: ortam değişkenleri tanımlı ve Ayarlar'da asistan açık olmadıkça uçlar 404 döner ve sekme görünmez;
ayarın varsayılanı kapalı, açılınca da deneme modu (yalnız yönetici, yalnız deneme şubesi).
Panel asistanı (Claude, [ASISTAN.md](ASISTAN.md)) ve Claude bağlantısı ([CLAUDE-BAGLANTISI.md](CLAUDE-BAGLANTISI.md)) bu
işten etkilenmez.

## Ne yapar

ElevenLabs ajanı konuşmayı ve sesi yürütür; rakamı ve yetkiyi panel tutar. Ajan bir soruyu yanıtlamak için panelin
**sunucu aracını** çağırır: panel kişiyi ve rolünü doğrular, mevcut okuyucuyla rakamı hesaplar, makine değeri ve okunacak
Türkçe biçimiyle döner. Sunucu araçlarının hepsi **salt okur**, tek istisna `fiyat_onerisi`: yalnız Onaylar'a bir fiyat ÖNERİSİ
satırı yazar, fiyatı değiştirmez (aşağıda "Fiyat önerisi"). Maaş ya da kişisel ücret gösteren araç yoktur.

İş yapmak (ödendi işaretlemek, fiyat değiştirmek, hatırlatıcı eklemek) sunucu araçlarıyla olmaz: ajan kişinin **tarayıcısındaki** bir aracı
çağırır, panel onay kartını açar ve gereken kadar sorar (aşağıda "Sesle iş yapma").

## Uç

`POST /api/asistan-ses/arac/<ad>` (yalnız POST; gövde JSON, en çok 8 KB; çerez okunmaz).

| Başlık | Değer |
|---|---|
| `X-Agent-Secret` | `AGENT_TOOL_SECRET` (ElevenLabs'te "Secret" türü başlık) |
| `X-Asistan-Oturum` | Oturum belirteci (ajanın `secret__oturum` dinamik değişkeni, tanımda `{ variable_name: "secret__oturum" }`; modele gitmez) |

Yanıtlar:

| Durum | Gövde |
|---|---|
| 200 | `{ tamam: true, arac, veri, adaylar?, not? }`: `veri` aracın çıktısı; para alanının yanında `<alan>Okunur` ("12.450,50 ₺"), yüzde alanında "%12,3" |
| 200 | `{ tamam: false, hata }`: aracın kendi uyarısı (ör. "En çok 92 gün"); ajan kullanıcıya söyler |
| 403 | `{ tamam: false, hata: "bu işlem için yetkin yok" }`: kapının herhangi bir denetimi düştü (hangisi olduğu söylenmez) |
| 404 | Kapalı (bayrak) ya da kimlik doğrulandıktan sonra listede olmayan araç |
| 500 / 504 | Panel verisi okunamadı / araç zamanında yanıt vermedi |

## Kapı (sırayla)

1. Bayrak: `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET` (ikisi en az 32 karakter) ve `ELEVENLABS_API_KEY` tanımlı, Ayarlar'da
   asistan açık (kayıt `asistan.settings`; varsayılan kapalı). Değilse 404 ve hiçbir iş yapılmaz.
2. `X-Agent-Secret` sabit sürede karşılaştırılır.
3. Oturum belirteci doğrulanır (imza, süre, biçim).
4. Kişi veritabanından yeniden okunur: etkin mi, rolü ve oturum sürümü belirteçtekiyle aynı mı, müdürün şubesi etkin mi.
   Şubelerle sınırlı yöneticiye ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)) oturum açılmaz, sınırlanmadan önce
   aldığı belirteç de her araç çağrısında düşer; ayar kartı ve görüşme kayıtları da ona kapalıdır.
5. Rol izni (aşağıdaki matris; panelin yetenek tablosu, ayrı izin tablosu yok).
6. Hız sınırı: kişi ve araç başına dakikada 20 çağrı. Yanlış gizli değer IP başına sayılır (10 dakikada 30); sınırı aşan
   IP'nin yanlış gizli değerli isteği 403. Doğru gizli değer taşıyan istek IP engeline girmez: bütün meşru çağrılar
   ElevenLabs'in ortak çıkış adreslerinden gelir.
7. Gövde aracın şemasından geçer.
8. Şube kapsamı: müdür yalnız kendi şubesi; belirteçteki kapsam dışı şube (adı ya da kimliği) istenirse ret. Şube adı
   verilmezse araç belirteçteki şubeyle okur (panelin şube seçicisi bu kanalda yoktur). Tek şubelik okumada şube görünümü
   bütün alanlarda şube kipindedir (kişinin "firma" tercihi okumayı öteki şubelere açmaz). Bu kanalın araçlarında görünüm
   girdisi yoktur (verilirse şemadan ret; kapıda `gorunum: "firma"` ikinci kilit olarak da ret).
9. Ayarın ikinci kilidi (PEL-2): rol Ayarlar › Asistan'da izinli olmalı (personel hiç; deneme modunda yalnız yönetici) ve
   deneme modunda belirtecin kapsamı yalnız deneme şubesi olmalı (aşağıda "Oturum ucu").

Ret nedeni sunucu günlüğüne kısa yazılır (gizli değer, belirteç ve gövde yazılmaz).

## Oturum belirteci

`<yük>.<imza>`; imza HMAC-SHA256, anahtar `AGENT_SESSION_SECRET` (araç gizli değerinden ayrı, ondan türetilmez). Yük:
biçim sürümü, kullanıcı kimliği, rol, oturum sürümü (parola değişince eski belirteç düşer), şube kapsamı ("hepsi" ya da şube
kimlikleri), kanal (sesli / yazılı), bitiş (en çok 2 saat) ve rastgele değer. Biçimsiz, imzası bozuk, başka anahtarla
imzalı ya da süresi geçmiş belirteç reddedilir. Belirteci üreten uç `/api/asistan-ses/oturum` (aşağıda "Oturum ucu").

## Rol matrisi

| Araç | Yetenek | Yönetici | Müdür | Personel |
|---|---|---|---|---|
| `bugun_ozeti` | rapor.sube | evet | kendi şubesi | hayır |
| `bekleyen_isler`, `onaylar_bekleyen`, `hatirlaticilar`, `ozel_gunler` | onay | evet | kendi şubesi | hayır |
| `gunluk_satislar`, `gun_sonu`, `kasa_raporlari`, `neden_dustu` | kasa.rakam | evet | kendi şubesi | hayır |
| `menu_durumu`, `vardiya`, `stok_tahmini`, `hammadde_stok`, `zayi` | isletme.yonet | evet | kendi şubesi | hayır |
| `ay_ozeti`, `ara`, `gelir_gider`, `faturalar` | muhasebe.oku | evet | hayır | hayır |
| `urun_karliligi`, `zam_etkisi`, `asilpos_durumu`, `receteler`, `kacak_kayip` | yonetim | evet | hayır | hayır |
| `fiyat_onerisi` (tek yazma aracı: yalnız Onaylar'a öneri) | onay | evet | kendi şubesi | hayır |
| `odemeler`, `tedarikci_ozeti`, `nakit_plani` | — | araç yok | araç yok | araç yok |
| Maaş, kişisel ücret, PIN, fiyat yazma (`urun_fiyati_degistir`, `hammadde_fiyati_degistir`), başka her yazma işi | — | sunucu aracı yok; yönetici ekrandaki kartla ("Sesle iş yapma"; maaş ve ücret hiç) | araç yok | araç yok |

**İlk sürüm dar** (plan §3.6; sahibin "ilk sürümde az araç" kararı 4), PEL-4 ile genişledi (plan §3.4): bu kanalda 24 araç
var: 13'ü PEL-1'den (`bugun_ozeti`, `gunluk_satislar`, `gun_sonu`, `kasa_raporlari`, `asilpos_durumu`, `menu_durumu`,
`vardiya`, `stok_tahmini`, `bekleyen_isler`, `ay_ozeti`, `ara`, `urun_karliligi`, `zam_etkisi`), 10 okuma aracı PEL-4'ten
(`gelir_gider`, `faturalar`, `receteler`, `kacak_kayip`, `hammadde_stok`, `zayi`, `onaylar_bekleyen`, `hatirlaticilar`,
`ozel_gunler`, `neden_dustu`) ve tek yazma aracı `fiyat_onerisi`. Ödeme listesi, nakit planı ve tedarikçi ayrıntısı
(`odemeler`, `tedarikci_ozeti`, `nakit_plani`) Claude Panel asistanında, Claude bağlantısında ve ekranda kalır; bu kanalda
çağrılırsa 404, ElevenLabs tanımında yoktur (`PANELDE_KALAN`, `src/server/asistan-ses/matris.ts`). Nakit planı PEL-4'te de
bu kanala alınmadı: kalemleri maaş ödemelerini taşır, haftalık tutarlar kişi başı ücreti geri hesaplatabilir ve izin
listesinde değildir. Bu kanalın araçlarında görünüm (şube / firma) girdisi yoktur.

### PEL-4'ün okuma araçları

PEL-4'ün araçları bu kanala özeldir (`src/server/asistan-ses/ek-araclar.ts`, saf; okuyucuları `ek-okuyucular.ts`, panelin
mevcut okuma işlevleri): panel asistanı ve Claude bağlantısı değişmedi. Kaçak raporu ve reçete yalnız yöneticiye (Kaçak ve
Kayıp önleme ekranları müdüre kapalı; kişi bazında **kayıp önleme bu kanalda hiç yoktur**). "Tümü" kapsamında (yönetici)
verilen şube aracın içinde çözülür; müdürde kapı adı şubenin kimliğine çevirir. Tutar taşıyan araç başka para birimli
şubede çalışmaz: kapı adın tutabileceği her şubeyi sorar, araç da çözdüğü şubeyi ikinci kez sorar (docs/SUBE.md › Ekran
dışı çıktılar). PN08'den beri dört araç o şubede açık (aşağıda). Okuyucular "Tümü"de panelin para
kuralına uyar: ürün cirosu yalnız Türk lirasıyla çalışan kasalardan, eldeki stok (miktar) bütün fiziksel şubelerden.

| Araç | Ne okur (mevcut işlev) | Bu kanalda |
| --- | --- | --- |
| `gelir_gider` | Maliyet modeli + ayın özeti (Gelir-gider ile aynı hesap) | En çok 12 ay; ay ay ve toplam yalnız ciro, mal maliyeti, toplam gider, kâr; en kârlı ve en zayıf ay. Gider kırılımı yok |
| `faturalar` | Faturalar (faturanın şube kuralı; şube seçiliyken yalnız şubenin kendi faturaları) | En çok 92 gün; Paraşüt'ten gelen tedarikçi faturaları tarih, tedarikçi, tutar, ödendi, vade; Paraşüt dışındakiler (elle girilenler) yalnız dönemin toplam sayısı (tedarikçiye göre ayrılmaz, adları ne listede ne adaylarda). Açıklama ve not yok; tedarikçi araması ve adaylar yalnız Paraşüt faturalarında |
| `receteler` | Maliyet modeli (bugünkü fiyatlarla reçete) | Hammadde, miktar, birim, satır maliyeti; birim maliyet, satış fiyatı (şube fiyatı farklıysa o da), maliyet oranı; belirsiz adda adaylar |
| `kacak_kayip` | Raporlar › Kaçak'ın gövdesi (kafede `leakReportOf`, mağazada `magazaKacakOku`) | Kafede kaçak, fazla ve net TL; en çok kaçan 5 ve fazla çıkan 3 hammadde; sayılmayan kalem ve gün sonu gelmeyen gün sayısı. Mağazada (perakende şube, PN13) ayın onaylı sayımlarının kasanın beklenen stoğuyla farkı: en çok eksik 5 ve fazla 3 ürün adetle, miktara göre (alış maliyeti olmayan ürün de), liste kesildiyse kalan ürün sayısı (`gosterilmeyenEksikUrun`, `gosterilmeyenFazlaUrun`) ve tam listenin yeri (`listeBilgisi`); sayılmayıp Sıfırla ile onaylanan ürünün beklenen stoğu kaçaktır ve işaretlidir (`sifirlandi`), Değiştirme'de yalnız sayısı (`sayilmayanKalem`); kaçak, fazla ve net tutar ürünün alış maliyetiyle şubenin para biriminde, yalnız yöneticiye (okuyucu öbür rolde tutar vermez); rapora girmeyen satır ve maliyeti girilmemiş ürün sayısı; bütün eksik ve fazla adet (`eksikAdet`, `fazlaAdet`), yöneticiye alış maliyeti olmayan payları da (`maliyetsizEksikAdet`, `maliyetsizFazlaAdet`). O yönde hiçbir ürünün alış maliyeti yoksa tutar 0 değil boştur (null). Sayımı yapan ve onaylayan kişi okunmaz. Kişi bazında kayıp önleme yok |
| `hammadde_stok` | Stok defteri (eldeki stok) | Şube başına malzeme, grup, miktar (sayım biriminde); defteri başlamamış şubede "başlatılmamış"; belirsiz adda adaylar |
| `zayi` | Zayi / ikram kayıtları | En çok 31 gün; türüne göre kayıt sayısı ve en çok giden 10 kalem (ad, miktar, birim). Kaydı giren, gerekçe ve not yok |
| `onaylar_bekleyen` | Bugün'ün Onaylar satırının sayımı, reçete ve fiyat önerileri | Türüne göre sayı ve en eskisinin günü (İstanbul günü); müdüre yalnız şubesinin kasa ve zayi istekleri. İsteyen ve gerekçe yok |
| `hatirlaticilar` | Ödemeler'in listesi (yalnız hatırlatıcı satırları) | Yöneticiye kira ve fatura hatırlatıcıları ad, tutar, vadeyle; bunlardan bir kişiye ödenen "Bir personel ödemesi, tutarı panelde" olarak yalnız günüyle; maaş, vergi, ödeme, diğer yalnız türüne göre sayı. Müdüre yalnız şubesinin hatırlatıcıları, yalnız sayı |
| `ozel_gunler` | Özel günlerin okuması (ekran 4 Aralık 2026'da kalktı, satırlar duruyor; panel adresi Kasa raporu › kapalı günler) | Tarih, tür, girilmiş etki yüzdesi, şube. Başlık ve not yok (kişinin yazdığı metin) |
| `neden_dustu` | Kasa raporları ve AsilPOS'un gün gün ürün satışı | Aşağıda |

**`neden_dustu(donem, olcu)`**: dönemi (`gun`: geçen haftanın aynı günü; `hafta`: önceki 7 gün; `ay`: ayın başından o
güne, önceki ayın aynı günleri) önceki dönemle kıyaslar; ölçü `ciro` (Z toplamı) ya da `fis` (fiş sayısı). Sunucu farkı
hafta günü, şube (birden çok şube varsa), ödeme kanalı (nakit, kart, yemek kartı, online, diğer; yalnız ciroda) ve ürüne
(yalnız ciroda) böler; her kalemin farkı ve farkın toplam farka katkısı (%) döner, olgular katkıya göre sıralıdır
(eşitlikte mutlak fark, sonra ad; deterministik, `nedenDustuHesapla`). Ürün kırılımı yalnız iki dönemde de kasa raporu
olan her günün ürün satışı gelmiş şubelerden yapılır (AsilPOS'un gün gün satışı, panel asistanının `gunluk_satislar`
kuralıyla yalnız geçiş gününden sonraki günler): geçiş günü dönemi kesiyorsa ya da bir günün ürün satışı yoksa o şube
ürün kırılımına girmez ve `kirilimYok` bunu söyler. "Tümü"de ürün kırılımı yalnız bazı şubeleri kapsıyorsa ürün
olgularının katkısı o şubelerin kasa farkına göredir ve yanıtın bilgi notu bunu yazar.
Saat kırılımı yoktur (kasa saatlik satış göndermiyor); yanıt bunu `kirilimYok`'ta söyler. Boyutlar birbirine eklenmez;
iki dönemde kasa raporu olan gün sayısı farklıysa yanıt bunu da yazar. Ajan nedeni uydurmaz: açıklama ve sistem istemi
"olgular nedeni açıklamıyorsa ya da emin değilsen söyle" der.

Bu kanalda `bekleyen_isler` zilin satırlarını okuyamaz (zil panel oturumuna bağlı); yalnız kişinin geciken ve bugünkü hatırlatıcılarının sayısı ve saati gelir.

### Başka para birimli şubede açık araçlar (PN08)

gelir_gider, kacak_kayip, zayi ve hatirlaticilar o şubede açık (docs/PARA-BICIMI.md › PN08): gelir-gider o şubenin kayıtlı
giderlerle kârını verir (mal maliyeti yok; ülkenin KDV oranı bilinmiyorsa KDV hariç ciro ve kâr yok, bilgi bunu söyler),
kaçak raporu kafede yalnız miktarı (en büyük farktan; bağlantı Kayıp önleme'ye), mağazada tutarla (alış maliyeti
şubenin para biriminde; bağlantı Kaçak raporu'na), hatırlatıcılar yalnız şubenin kendi kaydını
(Ödemeler o şubede kapalı, bağlantı yok). Tutarlar şubenin para biriminde okunur ("Kenya şilini"). ay_ozeti ve
kasa_raporlari da açık (Claude bağlantısıyla aynı).

## Veri ve gizlilik

- Araç sonuçlarındaki serbest metin (ürün adı, not, fatura metni) veridir: uzunluk sınırı ve bilinen istem enjeksiyonu
  kalıplarının kırpılması ("[kırpıldı]").
- Ücret, maaş, PIN, telefon, e-posta, kimlik ve banka numarası alanları yanıttan atılır (araçlar zaten döndürmez).
- Kişi başı ücret ve kullanıcının yazdığı serbest metin hiç gitmez: aşağıdaki "Kişisel ücret".
- Belirsiz ad eşleşmesinde yanıtta `adaylar` vardır; ajan kullanıcıya hangisi olduğunu sorar.

### Kişisel ücret

Sahibin kararı (EL1 planı §12 karar 3, 4 ve 6; plan §3.6): kişi başı ücret verisi ElevenLabs'e ve LLM'ine **gitmez**. Sahip
maaşları zaten biliyor; korunan şey bu verinin üçüncü tarafa çıkmasıdır. Dört doğrulama turu ödeme ve serbest metin
yollarında her seferinde yeni bir sızıntı bulduğu için ilk sürüm **dar** tutulur: ödeme ve tedarikçi ayrıntısı bu kanalda
hiç yoktur (yukarıda), kalan araçlar yalnız kişi başı ücret taşımayan rakamları verir. Kural yalnız bu kanalda geçerlidir
(`src/lib/kisisel-ucret.ts`, `src/server/asistan-ses/bicim.ts`; araç bağlamında `sesKanali`); Claude bağlantısının (MCP)
ve panel asistanının çıktısı aynen kalır; yalnız kişiye bağlı hatırlatıcının tutarı onların `odemeler`'inde ve panel asistanının
`bugun_ozeti` ile `bekleyen_isler`'inde de yok
([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 2.4).

**Araç düzeyinde dar çıktı** (`SES_DAR_CIKTI`, `sesAyOzeti`, `sesYilOzeti`, `sesGunOlgulari`): aşağıdaki tabloda. Gün sonu
ve bekleyen işler aracın çıktısından sonra uçta, ay ve yıl özeti aracın içinde (`sesKanali`), Bugün okurken daraltılır.

**Ortak süzgeç** (yanıt biçimleyici, `sesVerisi`; tek yer, alan adına göre, bütün araçlar; araç düzeyindekinin ikinci
kilidi):

- Kullanıcının yazdığı serbest metin alanları düşer: bu kanalın araçlarının gerçekten döndürdüğü `not`
  (`SERBEST_METIN_ALANLARI`; ölü ad yok, testle kilitli; `notlar` ve `aciklama` PEL-2'de çıktı: yalnız bu kanalda olmayan
  araçlar ve dar ay özetinin vermediği tahmin notları döndürüyordu) ve hatırlatıcının başlığı
  (`hatirlaticilarim[].baslik`, bağlamına göre: `BAGLAMLI_SERBEST_METIN`; zilin başlıkları kalır). Metinlerdeki "Not: …"
  parçası (Bugün'ün kasa satırı sonuna ekler) sonuna kadar atılır.
- Kasadan çıkan paranın tutarı ve ondan geri hesaplanabilen her kasa akışı alanı düşer (avans ve maaş kasadan çıkabilir;
  tek satırlı günde kişinin avansı olur): `harcama`, `gunIcindeCikan`, `olmasiGerekenNakit`, `sayilanNakit`, `acilis`,
  `acilisFarki`, `nakitSatis`, `girenNakit`, `teslim`, `gunIcindeGiren`, `teslimEdilen` (`KASA_CIKIS_ALANLARI`). Kasa
  farkı ve durumu, Z ve ödeme türleri kalır.
- Ürün, hammadde, kategori, şube ve tedarikçi **adları** kalır; vardiyada kişinin adı ve saati kalır (ücret yok).
- Panelin kendi ürettiği `not` metni (ör. "Bu gün için planlı çalışan yok") yalnız açıkça yazılan araçlarda kalır:
  `gun_sonu`, `gunluk_satislar`, `menu_durumu`, `vardiya`, `stok_tahmini`, `ay_ozeti`, `bekleyen_isler`
  (`SES_METIN_ISTISNALARI`; testle kilitli). `bugun_ozeti`, `kasa_raporlari`, `asilpos_durumu`, `ara`, `urun_karliligi`
  ve `zam_etkisi`nde `not` alanı hiç gitmez.

| Araç | Bu kanalda |
| --- | --- |
| `bugun_ozeti` | Ödemeler satırı yalnız sayı: "Bugün N ödeme var, M ödeme gecikti; ayrıntı panelde." (başlık, tutar, vade yok). Kasa raporlarının notu (tek kasa ve "Tümü"de şube kasaları), kapalı gün bildiriminin ret notu ve kontrol listesi sorunlarının yazılan metni ve notu yok (sorun "Madde: sorun bildirildi" olur); kasadan faturalı alımların açıklaması ve tutarı yerine "ayrıntı panelde". Açılış, devir ve teslim tutarı zaten yok (yalnız "Açılış devirle tutmuyor" işareti). |
| `gun_sonu` | Kasa sayımından (`kasaSayimi`) yalnız `kasaFarki` ve `durum` (tuttu / eksik / fazla). Açılış ve açılış farkı da yok: çok gün okununca ertesi günün açılışı bu günün sayılan nakdini (sayılan(D) = açılış(D+1) − açılış farkı(D+1)), o da kasadan çıkan tutarı verirdi. Nakit satış, giren nakit, teslim, harcama, olması gereken ve sayılan nakit yok; Z, ödeme türleri, ikram, Pavo ve kıyas aynen. |
| `kasa_raporlari` | Toplamda gün içinde çıkan, giren ve teslim edilen yok (`gunIcindeCikan`, `gunIcindeGiren`, `teslimEdilen`); günlük satırlarda zaten açılış ve sayılan nakit yok. Z, ödeme türleri ve kasa farkı aynen. |
| `bekleyen_isler` | Kişinin geciken ve bugünkü hatırlatıcıları yalnız sayı ve saat (`hatirlaticilarim.adet`, `gecikmis`, `bugun`, `saatler`); başlık yok. Zilin satırları (bu kanalda okunmaz) yalnız başlık başlık sayı. |
| `vardiya` | Ad ve saat; ücret ve not yok. |
| `ay_ozeti` | Yalnız `ciroKdvHaric`, `malMaliyeti`, `malMaliyetiOraniYuzde`, `toplamGider`, `kar`, `karMarjiYuzde`; süren ayda tek sayı `aySonuTahminiKar`. Personel, kira, genel, faturalar ve komisyon kırılımı, "Giderler =" ve öteki hesap satırları, reçeteye göre kâr, başabaş, tahmin notları, "Ayın kalan sabit gideri" ve "Tahmin edilen kalemler" hiç verilmez (personel sayısından bağımsız). Yıl kipi (`yil`): ay ay ve yıl toplamı yalnız `ciroKdvHaric`, `toplamGider`, `kar`; hesap ve kaynak metinleri yok. |
| `ara` | Ürün, hammadde ve tedarikçi adları, tür ve panel bağlantısı; tutar ve kişi yok. |

**PEL-4'ün izin listesi** (KALANLAR §6.1, 2 Ara 14:09): bu kanala ad ve tutarla yalnız Paraşüt'ten gelen tedarikçi
faturaları ve kira / fatura hatırlatıcıları gider (hatırlatıcılar yalnız yöneticiye); gerisi yalnız sayı. Abonelik ve
sigorta ayrı bir hatırlatıcı türü değildir ("ödeme" ya da "diğer" olarak girilir) ve sayı kalır: başlıkta sözcük aranmaz.
Kira ya da fatura türünde girilmiş ama bir kişiye ödenen hatırlatıcının (ör. türü fatura seçilmiş "Zeynep avansı"; panel
asistanıyla aynı kural, `kisiyeBagliHatirlaticilar`, [ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 2.4) bu kanalda tutarı da
kişinin adı da gitmez, yalnız günü gider: okuyucu ikisini araca vermez, `bilgi` listedeki tutarların toplamının onu
içermediğini söyler. `bekleyen_isler` ve `bugun_ozeti` hatırlatıcıyı, `onaylar_bekleyen` istekleri zaten yalnız sayar.
Yeni araçların okuyucuları serbest metni (not, açıklama, başlık, gerekçe), kişi adını (kaydı giren, isteyen) ve kişisel
ücreti araca hiç vermez; bu yüzden `SERBEST_METIN_ALANLARI`'na yeni ad eklenmedi (yalnız gerçekten dönen adlar; ölü ad
testi sürer). Panelin kendi ürettiği açıklama yeni araçlarda `bilgi` alanındadır (sabit metin). Her yeni araç için "ses
yanıtında yasak alan yok" testi: `tests/asistan-ses-pel4.test.ts`.

**Açıklamalar**: çıktısı daraltılan araçların (`gun_sonu`, `ay_ozeti`, `bekleyen_isler`) ve panelde yazma aracını anan
araçların (`menu_durumu`, `vardiya`) ElevenLabs tanımındaki açıklaması bu kanala özeldir (`src/server/asistan-ses/araclar.ts`
› `SES_ACIKLAMALARI`): ajan bu kanalda olmayan alanı (olması gereken ve sayılan nakit, gider kırılımı, hatırlatıcı başlığı)
ya da aracı (Tükendi, vardiya yazma) istemez; bu kanalın hiçbir açıklaması yazma aracı adı geçirmez (testle kilitli). Panel
asistanının ve Claude bağlantısının açıklaması değişmez.

Bilinen sınırlar:

- Toplam gider maaşı içerir (kırılım yok); tek personelli şubede bile kalem ayrılmaz.
- Kasada eksik ya da fazla tutarı (`kasaFarki`) gider; avans kayda geçmeden kasadan alındıysa fark onu yansıtabilir.
  Kasadan çıkan, açılış, çekmecedeki nakit ve teslim tutarı yalnız panelde Kasa ekranında ve Panel asistanında.
- Hatırlatıcıların ve zilin satırları bu kanalda okunmaz: kişi kaç hatırlatıcısı olduğunu ve saatini duyar, başlığı
  panelde Bugün ekranındadır.
- Ödeme ve tedarikçi soruları için ajan kullanıcıyı panele ya da Panel asistanına yönlendirir.
- Süzgeç alan adına göredir: yeni bir araç ya da alan bu kanala eklenirken adı `SERBEST_METIN_ALANLARI` /
  `KASA_CIKIS_ALANLARI`'na ya da `SES_DAR_CIKTI`'ya yazılır (ölü ad testi yalnız var olanları kilitler).

## Fiyat önerisi

Sunucu araçlarının **tek yazanı** `fiyat_onerisi(urun, oneri, gerekce)` (sahibin kuralı: ajan fiyat yazmaz; plan §3.4, §6).
Fiyat yazan sunucu aracı yoktur (`urun_fiyati_degistir`, `hammadde_fiyati_degistir` `ASLA_VERILMEYEN`'de; testle
kilitli): "fiyatı değiştir" tarayıcıda iki kez sorulan kart açar ("Sesle iş yapma"), "öner" yalnız öneri yazar. Araç yalnız `fiyat_onerileri` tablosuna bir öneri satırı yazar (`src/server/fiyat-onerileri.ts`; göç
`0116_asistan_fiyat_onerileri`, yalnız ekleme); ürünün fiyatına, şube fiyatına ve başka hiçbir tabloya dokunmaz.

- **Rol:** yönetici ve müdür (kendi şubesi; `onay`). Kapsam: şube seçiliyken o şube, "Tümü"de bütün şubeler (`kapsam`).
  Bugünkü fiyat şube seçiliyken şubenin geçerli fiyatı, yoksa taban fiyat; önerilen fiyat bugünküyle aynıysa yazılmaz.
- **Ürün ve kapsam başına tek bekleyen öneri:** aynı ürüne yeni öneri bekleyeni günceller (sürüm artar), yeni satır açmaz.
  Belirsiz ad eşleşmesinde adaylar döner ve hiçbir şey yazılmaz.
- **Sınırlar:** kapının hız sınırı (kişi ve araç başına dakikada 20) ve kişi başı günlük sınır: bir İstanbul gününde en çok
  10 farklı ürüne öneri (güncelleme sayılmaz; sayma ve yazma tek işlemde, önce ürün + kapsam, sonra kişi danışma
  kilidiyle: iki kişi aynı ürüne aynı anda öneri yazarsa ikincisi bekleyeni günceller).
- **Kapı dar genişledi:** araç `SES_YAZMA_ARACLARI`'nda (`matris.ts`) ve tanımı `yazma` taşıyor; biri tutmazsa 404 (listede
  olmayan araç `yazma` taşırsa da). Yazma aracının okuma satırı yazılmaz; işlem geçmişine okuyucusu "Asistan fiyat
  önerisi" (ürün, bugünkü → önerilen fiyat) yazar.
- **Onaylar:** yöneticinin Onaylar'ında "Fiyat önerileri" bölümü (`#fiyat-onerileri`; `src/app/panel/onaylar/fiyat-section.tsx`):
  ürün, kapsam, bugünkü → önerilen fiyat, gerekçe, kimin adına ve hangi kanaldan. **Fiyat buradan değişmez:** "Ürünü aç"
  ürünün sayfasındaki mevcut fiyat akışına gider (ön doldurma yok), "Okundu" yalnız öneriyi kapatır (gösterilen sürüm
  bekliyorsa; işlem geçmişine "Fiyat önerisi okundu"). Taban fiyat öneriden sonra değiştiyse kart söyler. Müdürün
  Onaylar'ında bölüm yoktur (fiyatı yönetici değiştirir); `onaylar_bekleyen` öneri sayısını yalnız yöneticiye verir.
- Sistem istemi: öneriyi yalnız kullanıcı açıkça isteyip onaylarsa yazar ve fiyatın değişmediğini söyler. Zil, Bugün ve sabah e-postası öneriyi saymaz (Onaylar'da görünür).

## Sesle iş yapma

Kişi düğmeye basıp işi söyler; panel kartı hazırlar, sınıfına göre sorar ve yapar. Üç sınıf yazılı asistanınkiyle aynıdır
([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.3a, § 1.3b): küçük ve geri alınabilir iş hemen, para yazmayan iş bir kez, para, stok ve
fiyat iki kez sorulur. Kural tektir ve sunucudadır; ses kanalı onu yalnız sıkılaştırır.

**Yol.** Ajan yalnız araç çağırır, araç kişinin **tarayıcısında** çalışır (`is-oturumu.ts`), tarayıcı panelin kendi ucuna gider. Arada ikinci
bir dil modeli yoktur.

| Araç | Ne yapar | En çok bekleme (tarayıcı / ajan) |
|---|---|---|
| Doğrudan kart araçları (`op-araclari.ts` › `DOGRUDAN_ARACLAR`) | Kartı açar: bütün `hemen` işler (panelin şube görünümü dışında) ve sık istenen 8 iş (fiyat, ödendi, kasadan çıkan, harcama, mal girişi, sayım, zayi…). Ad, açıklama ve girdi panelin iş kataloğundan üretilir, elle tutulan ikinci liste yoktur | 25 / 30 sn |
| `panelAsistani` | Kendi aracı olmayan ya da çok adımlı işi yazılı asistana iletir (aşağıda "Yazılı asistana köprü") | 110 / 120 sn |
| `kartDurumu` | Açık kartın durumunu söyler. Onay vermez | 25 / 30 sn |

Araç `{durum, soyle}` döner (`eksik` girdide alan adları da). `soyle` cümlesi modelin metni değildir: kartın durumundan kurulur
(`soylenen.ts`); ajan onu aynen söyler. Ajanın "yaptım" demesi hiçbir şeyi değiştirmez, kart bitene kadar "Henüz yapılmadı" yazar.
Cümle işi kendi adıyla anar (`is-adlari-metin.ts`, iki dilde); mal girişi, sayım, zayi ve ikramda miktarı da söyler (`miktar-metin.ts`).
Eksik bilgi doğal bir soruyla sorulur, alan adı okunmaz (`eksik.ts`); kartın açılmama nedeni ekranda panelin dilindedir (`red-metin.ts`).
Yazılı görüşmede düğmeye basmak anlatılmaz: cümlelerin sesli ve yazılı hâli ayrıdır (`soyle-metin.ts`).

**Ajana giden her metin tek kapıdan geçer** (`ajan-kapisi.ts`): kişinin yazdığı aynen gider, panelin yazdığı hiçbir metin tutar taşıyarak
çıkmaz. Kişi bir sorunun seçeneğine dokununca (fatura, tutar, tedarikçi) ajan yalnız "Ekrandan seçtim" duyar; seçileni panel aynı işin sonraki
çağrısına kendisi ekler (`secim`). Gün sorusunun seçeneği yalnız gün yazar, ajana açık gider: tarihi ajan doldurur. Seçilen değer karta
yazılamıyorsa kart açılmaz, hangisi olduğu sorulur. Seçenekli sorudan sonra söylenen ad bulunamazsa seçenekler ekrana yeniden gelir.

Müdürün görüşmesinde iş araçları da karşılanır, ama hiçbir istek gitmez; hepsi işin yalnız yöneticide olduğunu söyler.

**İstek kişinin kendi sözüdür.** Sunucuya giden söz ajandan değil, tarayıcının döküm olayından (ya da yazılan iletiden) gelir ve yalnız **son
basışın** sözüdür (`soz-defteri.ts`); önceki sözler bağlamdır, işi sorulmadan yaptıramaz. Araç, son dökümün gelmesini bekler; gelmezse kart
açmaz. Görüşmede belge okunduysa ya da yazılı asistan dışarıdan metin okuduysa hiçbir iş sorulmadan yapılmaz. Bir söz en çok bir işi
kendiliğinden yaptırır.

### Yanıtın dili ve hitabı

**Yanıt kişinin son sözünün dilindedir, ekran panelin dilinde kalır.** Türkçe panelde "ayran sold out" diyen "Done. Sold out: Ayran" duyar,
kartı Türkçe görür. Onay sözleri iki dilde de panelin dilinden bağımsız eşleşir.

- **Dili tarayıcı tanır** (`soz-dili.ts`): sözcükler iki dilin günlük sözcükleriyle sayılır. Ürün ve kişi adı, sayı ve iki dilde de olan
  sözcük sayılmaz. Son sözcük Türkçeyse söz Türkçedir ("Seven Up bitti"): öndeki İngilizce sözcükler ürünün adı olabilir. Belli değilse ("latte", "ok") önceki sözün dili, o da yoksa panelin dili geçer. Dokunulan seçenek dili değiştirmez.
- **Söylenen cümle o dilde kurulur:** soru, ikinci soru, sonuç, eksik bilgi. Kartın sabit şube sözü de çevrilir ("All branches"); düğmenin
  adı ise ekranda yazdığı gibi söylenir ("tap Kesin yap"), çünkü kart panelin dilindedir.
- **Seçenekli soru ve ret** sunucudan gelir. Kişinin dili panelinkinden ayrıysa tarayıcı onu da gönderir (`dil`) ve sunucu aynı isteği o dilde
  bir kez daha, **iptal edilmiş** hazırlar: kart açılmaz, yalnız sorunun ya da reddin o dildeki hâli alınır (`sozlu`). En çok 2,5 saniye
  beklenir; arada veri değişip başka soru çıktıysa kullanılmaz. Alınamazsa kişiye kendi
  dilinde "seçenekler ekranda" ya da "nedeni ekranda" denir; öbür dildeki metin hiç okunmaz.
- **Ajana dil değişince bir kez söylenir** (`YANIT_DILI_BAGLAMI`): yazılan iletiden önce, seste dökümden hemen sonra. Seste bildirim ilk
  yanıta yetişmeyebilir; o yanıtı istem ve araçtan gelen cümle doğru dilde tutar.
- **Türkçede kişiye hep "siz" denir** (istem). Uzun listede sayı ve ilk üçü söylenir, kalanı sorulur.

### Sesle onay

Kural ajanda değil tarayıcının kodundadır (`onay-sozu.ts`, `is-oturumu.ts`):

- Söz tam eşleşir: "evet", "olur", "onayla", "yap", "evet ekle"; ikinci soruda "kesin yap" ve "evet" de. "Evet ama dört yüz olsun", "olur
  mu" ve soru olarak söylenen "olur?" onay değildir. "Evet aç" yalnız bir şeyi açan işin kartında (satışa aç, listeyi aç) onaydır. "Tamam" ve "ok" onay sayılmaz: duyduğunu söylemek için de kullanılır. Tam eşleşmenin iki istisnası vardır, ikisi de
  yazmayan yöndedir: yan yana iki durdurma sözü ("vazgeç boşver") ve "geri al"ın önündeki dolgu ("ay yanlış oldu, geri al").
- **"Evet", "kesin yap" ve "hayır" yalnız kişiye en son sorulan soruya sayılır.** Son soru bir kartınsa (kart açıldı, ikinci sorusu göründü
  ya da soru yinelendi) söz o kartındır. Başka kartın sorusu sonradan açıldıysa iş yapılmaz, kart da kapanmaz: bekleyen kartın sorusu işin
  adıyla yinelenir, sonraki söz ona sayılır. Önceki görüşmeden kalan kart ve belgeden hazırlanan kart da başka karttır; ekranda yalnız onlar
  soruyorsa "evet" ekrana yollar. Ajan aynı aracı aynı girdiyle yeniden çağırırsa kişi önceki kartın sorusunu duyar; aradan başka soru
  geçtiyse sonraki "evet" yazmaz, bekleyen kartın sorusu yinelenir.
- Son soruyu kart açmayan bir iş sorduysa (hangi fatura, eksik bilgi, "sorun olarak işaretleyelim mi?") sorudan sonra başlayan söz o işin
  yanıtıdır, bekleyen karta dokunmaz; önce başlayan söz işlenmez, kartın sorusu yinelenir. Yazılı asistanın yanıtı, hata ve süresi dolan
  istek soru değildir: ardından gelen "evet"te bekleyen kartın sorusu yinelenir. Yalnız "evet" denerek istenen işin yeni sorusundan sonra da
  öyle. Böylece ajan hangi aracı çağırırsa çağırsın kişi kartı en çok iki fazla basışta bitirir.
- Ekrandaki sorunun seçeneğine dokunmak ("Evet" yazsa da) o sorunun yanıtıdır, hiçbir kartı onaylamaz ve kapatmaz.
- **Yolda iş isteği varken** onay sözü sayılmaz ve nedeni söylenir: "Son isteğiniz daha sürüyor." İstek kart için 25, yazılı asistan için 110
  saniyede yanıtlanmazsa beklenmez: sonucu bilinmiyor sayılır, sıradaki iş başlar. Kartı sonradan gelirse ekranda görünür, kendiliğinden
  uygulanmaz ve adıyla sorulmadan "evet" sayılmaz. Yazan çağrının yanıtı 60 saniyede gelmezse kart "sonucu belli değil" olur, "yapılmadı"
  denmez.
- Araya başka söz girdiyse "evet" iş yapmaz, soru yinelenir; "hayır" yazmayan yönde olduğu için son sorulan kartı yine kapatır. Kart
  sorulmadan başlamış "hayır" onu kapatmaz.
- Onay yalnız soru göründükten ve okunacak kadar süre geçtikten **sonra başlayan** basışta sayılır, yinelenen soruda da. Söz bir kez
  kullanılır: ajan durumu iki kez sorsa da tek "evet" tek onaydır.
- Aynı işin aynı kayda yeni kartı eskisini kapatır ve bunu söyler; başka işin kartı ekranda kalır, dokunarak onaylanır.
- 0,3 saniyeden kısa dokunuş konuşma sayılmaz. Dökümü hiç gelmeyen basıştan sonraki söz kendi basışının sözüdür.
  Döküm gecikip hangi basışın olduğu belli olmazsa söz, dökümü beklenen ilk basış kadar eski sayılır: arada sorulan soruya yanıt olmaz.
- Kart açıkken ajan susmuşsa görüşmeye etkinlik bildirilir, ajan araya girmez; bildirim panel ya da ajan çalışırken gönderilmez ve
  sessizlik süresini uzatmaz.
- Yeniden bağlanınca eski görüşmenin kartı ekranda durur ama "evet" istemez: yalnız dokunarak onaylanır.
- İkinci soru ayrı bir basış ister. **Tutar ya da fiyat yazan her işin son onayı yalnız ekrandandır**, hatırlatıcıya yazdığınız tutar hariç: o
  para hareketi değildir, hatırlatıcı küçük iş sayılır (bir kez sorulanlar, yeni ürün ve
  hammadde dahil): tutar okunur, gerekiyorsa yazılır, Kesin yap'a dokunulur. Sesle kesinleşen iki kez sorulu işler sayılıdır: mal girişi,
  sayım miktarı, Kapalı tut, karaoke uzatma. Malzemenin adı seste söylenemiyorsa ("Bardak 5 binlik" tutar sanılabilir) mal girişi, sayım,
  zayi ve ikramın son onayı da ekrandandır: kişi neyi onayladığını duymuyor.
- "Geri al" geri alınabilen son `hemen` işi geri alır ve adını söyler; ötekiler karttaki düğmeyle. Onay bekleyen kart varken işlenmez,
  kartın sorusu yinelenir. Son iş sürüyorsa ya da sonucu belli değilse önceki işe gitmez, bunu söyler. Bu görüşmede geri alınacak iş yoksa
  onu da söyler.
- Sunucu onayı, son onayı ya da geri almayı reddederse kişi yapılmadığını duyar; nedeni kartın altında yazar. Bunu başka kartın sorusundan
  sonra duyduysa sonraki "evet" o kartı onaylamaz: sorusu adıyla yinelenir.
- Bu kural `tests/asistan-ses-p3-rastgele.test.ts` ile sınanır: sabit tohumlu 2.000 rastgele sıra (geç döküm, sessiz basış, asılı istek,
  önceki görüşmenin kartı, belge kartı, yazılı yanıt). Kuralı değiştiren testi `SIRA=30000 TOHUM=…` ile geniş de koşar.
- Dokunarak onay her zaman çalışır. İşlem geçmişinin izi sesle verilen onayı "ses", dokunuşu "ekran" yazar.

**Söylenmeyenler.** Tutar hiçbir cümlede yoktur. Ödeme, cari, kasadan çıkan para ve nakit planı işlerinde tedarikçinin ya da kişinin adı da
söylenmez ("Ekrandaki ödemeyi yazayım mı?"). Yazılı asistanın serbest yanıtı okunmaz: "Yanıtı ekrana yazdım."

### Sesle işin sunucusu ve sınırları

**Uç** (`POST /api/asistan-ses/islem`, `islem.ts`): bayrak (404), aynı köken, panel oturumu, dakikada 30 istek, kişi veritabanından yeniden ve
**yalnız yönetici**. Sonra görüşme: kişinin kendi açtığı, süresi geçmemiş ve ekranın şubesi hâlâ görüşmenin şubesi. Kart yazılı asistanın
yolundan hazırlanır (`planOp`); burada kayıt değişmez. Ses kanalının ek denetimleri (`ses-kanali.ts`):

- Maaş, ücret ve vardiya işi tek kartta da planın adımında da açılmaz; kişiye bağlı satır taşıyan kart da (maaşın nakit tahmini gibi).
- Panelin şube görünümü (`sube_gorunumu`) sesle değişmez, köprüden gelse de: görüşme başladığı şubeye bağlıdır, görünüm değişse açık kart ve ilk
  onay düşerdi. Ajana araç olarak verilmez; kart açılmaz, kişi şube seçicisine ya da yazılı asistana yönlendirilir.
- Deneme modunda başka şubenin kaydına hiçbir işle kart açılmaz. Bütün şubeleri etkileyen iş (Tükendi, işletmenin fatura vadesi) en az bir kez
  sorulur ve kart nedenini yazar (`denemeNedeni`); kişinin kendi hatırlatıcısı sorulmaz. Ekranda başka şube seçiliyse iş yapılmaz.
- Silme işi hiçbir asistanda yoktur.

**Şube.** Görüşme başladığı ekranın şubesine bağlıdır ve durum satırında yazar. Ekranın şubesi değişince açık kart ve ilk onay düşer; kişi
görüşmeyi yeniden başlatır. Şube kalıcı silinirse görüşmenin satırı, dökümü ve harcaması kalır, ekran şubesi boşalır; şubesi boş görüşmeyle
iş yapılmaz.

**Açılış tektir.** Mikrofon izni beklenirken ve bağlanırken ikinci dokunuş ikinci görüşme açmaz (`ekran.ts` › `tekAcilis`); yoksa sahipsiz
görüşmenin mikrofonu açık kalırdı.

**Güvencenin sınırı.** Sunucu iki çağrının iki ayrı insan eylemi olduğunu kanıtlayamaz. Güvence şudur: iki onay aynı oturumdan, soru
gösterildikten sonra ve iki ayrı eylemle gelir; para yazan işte ikincisi ekrandadır. `kanal` tarayıcının sözüdür ve yalnız izdir: yetki ona
dayanmaz. Ses kanalındaki ücret yasağı da yetki değil, tutarın konuşmaya çıkmasını önleyen kilittir: aynı yönetici o işi yazılı asistandan
yapabilir.

**Eski ve yeni birlikte.** Yeni araçlar ajana ancak "Sesli asistanı güncelle" ile yazılır. Güncellenmemiş ajan yeni panelde eskisi gibi yalnız okur;
güncellenmiş ajan eski sayfada tanımadığı aracı çağırırsa hata alır ve hiçbir iş yapılmaz.

**0.215.0'a dönülürse** yeni sütunlar sorun çıkarmaz (boş bırakılabilir ya da varsayılanlı), iki etki kalır: o günün sesli soruları kişinin
günlük fotoğraf okuma sınırından düşer (ertesi gün kendiliğinden düzelir); asistan ayarı eski sürümde kaydedilirse sesin aylık sınırı silinir,
yeniden bu sürüme çıkınca 100 $'a döner, asıl yönetici sınırı yeniden yazar.

### Sesle işin testleri

Olay sırası sahte ses bağlantısıyla (`tests/asistan-ses-p3-*.test.ts`), sunucu gerçek Postgres'te
(`asistan-ses-p3-db.test.ts`). Gerçek tarayıcıda ve gerçek ses kitaplığıyla, ses hizmeti taklit edilerek: `scripts/asistan-ses-e2e.ts`
(bilgisayar açık tema, telefon koyu tema, olay sırası). Canlı ajanla konuşma bunların hiçbirinde yoktur.

**Gerçek hesapta deneme (1 Ocak 2027).** Geçici ajanla iki turda 314 **yazılı** görüşme yapıldı. İlk turun yanlışları düzeltilip ikinci
turda yeniden denendi: 82 senaryonun 79'u doğru bitti; onaysız yapılan iş ve söylenen ücret tutarı çıkmadı. İkinci turun bulguları da bu
sürümde işlendi, onlardan sonra hesapta denenmedi.

**Dil ve hitap denemesi (1 Ocak 2027, 0.217.1).** Aynı yazılı görüşmeler eski ve yeni sürümle: 20 kısa İngilizce, 20 Türkçe komut, 19'u riskli
iş; ayrıca ayar yapılırken hiç bakılmayan 15 soru. Ara sürümün koşuları da sayıdadır.

| | 0.217.0 | 0.217.1 |
|---|---|---|
| Yanlış dilde yanıt veren görüşme | 3 / 110 | 0 / 150 |
| "Sen" diye hitap eden görüşme | 8 / 110 | 0 / 150 |
| Onaysız yapılan riskli iş | 0 | 0 |
| İlk söz, ortanca (40 komut / 15 soru) | 2,6 / 3,4 sn | 2,7 / 2,9 sn |
| En uzun yanıt | 1.278 harf | 359 harf |

Dil bildirimi ajana bir tur geç ulaştığında da (seste olabilecek en kötü hâl, 18 görüşme) yanlış dil çıkmadı.

Sesli konuşma ve gerçek paneldeki gecikme **ölçülmedi**.

### Yazılı asistana köprü

`panelAsistani` kişinin son sözünü yazılı asistanın ucuna gönderir (`/api/asistan`, `kanal: "ses"`; izin `kopru.ts` › `kopruIzni`: yukarıdaki
görüşme, şube ve deneme denetimlerinin aynısı ve aylık sınır). Yazılı asistan hafızayı okumaz ve yazmaz, ücret kartı açmaz. Yanıtı ve kartı
ekrana gelir, sesle yalnız kartın cümlesi söylenir. Günlük hakkı yazılınınkinden ayrıdır: kişi başı 40 (`VOICE_DAILY_CAP`).

### Harcama

- **Aylık sınır** (`tavan.ts`): bu ayın sesli görüşmeleri ve köprünün yapay zekâ tutarı Ayarlar'daki sınıra (varsayılan 100 $) ulaşınca sesli
  görüşme açılmaz, **yazılı açık kalır**. Tutarı bildirilmeyen görüşme sıfır sayılmaz: kredisi orandan, o da yoksa süresi dakikası 0,10 $'dan,
  kaydı hiç gelmeyen görüşme 0,30 $ sayılır. Harcama okunamazsa sesli açılmaz.
- **Görüşmenin fiyatı** istemin önbelleğine bağlıdır. Gerçek hesapta yazılı görüşmelerle ölçüldü (1 Ocak 2027): önbellek soğukken (ajan yeni
  güncellendi ya da yaklaşık altı dakika görüşme olmadı) görüşme başına yaklaşık **0,16 $**, sıcakken **0,02 $**. Seyrek kullanımda soğuk olan
  daha sık görülür, tahmin onunla yapılır: günde 10 görüşme ayda yaklaşık 50 $. Sesin dakika ücreti ayrıdır. Soğuk fiyatı araç tanımlarının uzunluğu belirler: açıklama bir kez yazılır, girdinin açıklaması tek kısa sözdür
  (52 araç 51.519'dan 42.404 karaktere indi; `asistan-ses-p3-kurulum.test.ts` üst sınırı tutar).
- **Sessizlik**: sesli görüşmede 60 saniye hareket olmazsa görüşme kapanır ve ekran nedenini yazar. En uzun görüşme 10 dakika.
- **Ölçüm**: her işin süresi (sözün bitişinden panelin yanıtına) ve hatası görüşmenin satırına eklenir; söz, işin adı ve sonucu yazılmaz.

## İşlem geçmişi

Her başarılı okuma Ayarlar › İşlem geçmişi'ne kısa bir satır yazar: "Asistan okuması", araç ve dönem; kişi "Asistan (adına:
<kişi>)", kanal "sesli" ya da "yazılı" (`activity_log.via`: `asistan-sesli`, `asistan-yazili`; metin sütunu, göç yok).
Fiyat önerisi "Asistan fiyat önerisi" satırı yazar (okuma satırı değil). Panel asistanının eski değeri `asistan` aynen "(asistan aracılığıyla)" görünür.

## ElevenLabs tanımı

Araç listesi tek kaynaktır: uç ve ElevenLabs tanımı aynı listeden ve aynı şemadan gelir. Tanımı üreten betik ağa çıkmaz,
yalnız JSON yazar:

```
npx tsx scripts/elevenlabs-araclar.ts --kok https://<panelin adresi> [--gizli-kimlik <ElevenLabs gizli değer kimliği>] [--cikti araclar.json]
```

Kök verilmezse `ASISTAN_SES_KOKU`, o da yoksa `APP_URL`. Gizli değer kimliği verilmezse yer tutucu yazılır; ajanı kuran
betik aşağıda ("Kurulum").

## Oturum ucu

`POST /api/asistan-ses/oturum` (`src/server/asistan-ses/oturum.ts`): panelin kendi sayfasından (çerez oturumu ve aynı
köken; mevcut desen). Gövde isteğe bağlı `{ "kanal": "sesli" | "yazili", "sube": <ekranın şubesi> }`. Sıra:

1. Bayrak: üç ortam değişkeni, `ELEVENLABS_PANEL_AGENT_ID` ve Ayarlar'da açık. Değilse 404.
2. Başka köken 403; panel oturumu yok 401; kişi başı dakikada 6 istek (429).
3. Kişi veritabanından yeniden okunur (etkin; müdürün şubesi etkin).
4. Rol: **personel hiçbir koşulda** (403). Deneme modunda yalnız yönetici; deneme kapalıyken Ayarlar'daki roller.
5. Kapsam: deneme modunda yalnız ayardaki deneme şubesi (seçilmemiş ya da kapalıysa 409 ve açık Türkçe hata; şube adı
   koda gömülmez); deneme kapalıyken müdür kendi şubesi, yönetici bütün şubeler.
6. Kişi başı günlük görüşme sınırı: veritabanından sayılır (`asistan_oturumlari`, İstanbul günü); sayma ve yazma kişiye
   özel danışma kilidiyle tek işlemde, aynı anda gelen istekler sınırı aşamaz (429).
7. ElevenLabs'ten imzalı adres (`conversations.getSignedUrl`, sunucu SDK'sı; API anahtarı yalnız sunucuda). Hata 502 ve
   "Asistan şu an başlatılamadı (ses hizmeti yanıt vermedi)…"; anahtar ve hizmetin yanıtı ne yanıta ne günlüğe yazılır.
8. Oturum satırı (kişi, rol, kanal, kapsam, rastgele oturum kimliği; **belirteç saklanmaz**) ve imzalı oturum belirteci.
   Kanal: mikrofon ayarı kapalıysa ya da sesin aylık sınırı dolduysa ("Harcama") yalnız `yazili`. Satır ekranın şubesini de taşır.

Yanıt (`Cache-Control: no-store`): `signedUrl`, `belirtec`, `oturumKimligi`, `kanal`, `kullaniciAdi`, `isletmeAdi`
(Ayarlar › Asistan'daki işletme adı; boşsa "işletmeniz"), `bitis`, `enCokSureSn` (600) ve tarayıcının ajana vereceği
`dinamikDegiskenler`: `secret__oturum` (belirteç; modele gitmez, yalnız araç başlığında), `kullanici_adi`, `isletme`,
`oturum_kimligi` (modele zararsız; webhook görüşmeyi kişiye bununla bağlar), `takvim` (aşağıda "Takvim").

Ekran, retler ve notlar kişinin panel dilindedir; yanıtın dili kişinin sözünden gelir ("Yanıtın dili ve hitabı"), söz söylenene dek panelin
dilidir: İngilizce görende tarayıcı bunu ajana bağlanınca söyler. Konuşmanın ve yazı dökümünün dili ancak ajan dil seçimine açıksa İngilizceye geçer (yanıtta `dil: "en"`):
açık değilse ElevenLabs görüşmeyi kapatır. Panel bunu son kurulumun kaydından bilir (`asistan.kurulum` › `dilSecimi`; kurulum ajanı geri
okuyarak doğrular). Kayıt yoksa, başka bir ajanınsa ya da okunamazsa dil gönderilmez, görüşme Türkçe sesle başlar: düğmeye bir kez
basmak yeter. Eskiden bunun için ayrı bir ortam değişkeni elle girilirdi; kaldırıldı. Türkçe görüp Türkçe konuşanda ne yanıt ne bağlam değişir ve
kayda bakılmaz.

### Takvim

Modelin gün hesabı güvenilir değildir (haftanın gününü ve ay sonunu karıştırır); istem günü yalnız `takvim` dinamik değişkeninden
aldırır. Oturum ucu her görüşmenin başında üretir, tarayıcı öteki değişkenlerle gönderir (`src/lib/asistan-ses/takvim.ts` ›
`gorusmeTakvimi`; saf): bugün, dün, önceki gün, yarın, öbür gün; gelecek ve geçen 7 gün; bu ay, geçen ay ve son 13 ay, hepsi adıyla ve
`YYYY-AA-GG` / `YYYY-AA` biçimiyle. İngilizce arayüzde bütünüyle İngilizcedir.

**Gün, panelin iş günüdür** (`businessDate`: 05.00'te döner), takvim günü değil: araçların çoğu (gün sonu, ciro, vardiya) "bugün"ü böyle
okur; ajanın günü başka olsaydı gece 01.00'de "bugünkü ciro" boş bir güne sorulurdu. Ay da iş gününden gelir. 00.00–05.00 arasında iki
gün (ayın ilk gecesi iki ay) ayrı olduğu için metnin sonunda ikisi de adıyla yazar: "iş günü hâlâ 31 Aralık 2026 (ay 2026-12); takvimde
1 Ocak 2027 Cuma (2027-01-01, ay 2027-01)". Hatırlatıcılar ve vadeler takvim gününe bakar. Ayı boş bırakılan araçların bir kısmı
(`gelir_gider` gibi) takvim ayını okuduğu için istemin 13. kuralı ayı araca her zaman takvimden yazdırır; `kacak_kayip` ve
`urun_karliligi` ayrı: kişi ay söylemediyse boş kalır, verisi olan son ayı kendileri bulur. Değişkenin ajandaki yer tutucusu "takvim yok"
der: değer gelmezse model günü sorar, tahmin etmez.

Araç kapısının **ikinci kilidi** (`kapi.ts`, aynı kural `bayrak.ts` › `asistanRoluIzinli`, `denemeKapsamindaMi`): her araç
çağrısında rol ayarda izinli olmalı ve deneme modunda belirtecin kapsamı yalnız deneme şubesi olmalı. Ayar sonradan
değişirse (deneme açıldı, şube değişti, rol listeden çıktı) eski belirteç genişlemez (403).

## Görüşme kaydı (webhook)

`POST /api/asistan-ses/webhook` (`src/server/asistan-ses/webhook.ts`): ElevenLabs'in görüşme sonrası webhook'u. Çerez
okunmaz.

- Oturum ucuyla aynı bayrak: `ELEVENLABS_WEBHOOK_SECRET` ve `ELEVENLABS_PANEL_AGENT_ID` tanımlı, ortamın geri kalanı hazır
  (API anahtarı, iki gizli değer) ve Ayarlar'da asistan **açık** değilse 404; gövde okunmaz, hiçbir şey saklanmaz. Asistan
  kapalıyken döküm birikmez; kapatılmadan hemen önce biten görüşmenin kaydı da düşer (bilerek). ElevenLabs ardışık
  hatalarda webhook'u durdurabilir: asistan uzun süre kapalı kalacaksa ElevenLabs'te ajanın post-call webhook'u da
  kapatılabilir; açınca betik yeniden bağlar.
- HAM gövde ve `ElevenLabs-Signature` SDK'nın `webhooks.constructEvent`'iyle doğrulanır (HMAC-SHA256, `t=…,v0=…`, 30
  dakikalık zaman damgası; elle HMAC yok). İmzasız, bozuk ya da eski imzalı istek 401.
- Yalnız `post_call_transcription` işlenir; ses (`post_call_audio`) ve başlatma hatası 200 ile yok sayılır, saklanmaz.
- Yalnız `agent_id === ELEVENLABS_PANEL_AGENT_ID` saklanır: **telefon ajanının müşteri dökümü ASLA saklanmaz** (başka ajan
  200 ile yok sayılır).
- `conversation_id` ile tekil (`asistan_gorusmeleri`, tekil dizin): aynı olay iki kez gelirse tek satır. Kayıt
  yazılamazsa 500 (ElevenLabs yeniden dener).
- Saklanan: tarih, kişi (oturum kaydından), rol, kanal, süre, araç çağrısı sayısı ve adları, maliyet (`metadata.cost`
  kredi; varsa `charging.llm_charge` ve USD: `metadata.cost_fiat`, yoksa `charging.llm_price + platform_price`), durum ve
  hata (yalnız `metadata.error`'dan, o yoksa `status = "failed"` iken bitiş nedeninden; olağan bitişin nedeni, ör.
  "Client disconnected: 1000", hata sayılmaz ve saklanmaz), döküm (yalnız rol, metin ve araç adı; satırda en çok 4.000 karakter, en çok 400 satır). **Saklanmayan**: dinamik
  değişkenler, `secret__` önekliler, başlatma verisi (`conversation_initiation_client_data`), araç parametreleri ve
  sonuçları, analiz; metinde `secret__…` ya da belirtece benzeyen dize "[gizli]" olur.

## Ayarlar › Asistan

Ayarlar sayfasında "Asistan" bölümü (yalnız yönetici; `src/app/panel/ayarlar/asistan-card.tsx`, eylem
`src/server/actions/asistan-ses.ts`: zod, işlem geçmişine "Asistan ayarı"). Sesli asistanın kurulumu da buradadır (aşağıda "Kurulum"). Kayıt `asistan.settings`
(`bayrak.ts` › `asistanSesAyariOf`): PEL-1'in `{ enabled }` kaydı okunur, eksik ya da bozuk alan varsayılana düşer.

| Alan | Varsayılan | Not |
|---|---|---|
| Asistan aç / kapat | kapalı | Kapalıyken uçlar 404 |
| Deneme modu | açık | Yalnız yönetici, yalnız deneme şubesi; açıkken deneme şubesi seçilmeden asistan açılamaz |
| Deneme şubesi | seçilmedi | Panelin etkin şubelerinden |
| Deneme kapalıyken roller | yönetici | Yönetici, müdür (kendi şubesi); **personel seçeneği yok** (muhasebeci 4 Aralık 2026'da kaldırıldı; kayıtlı ayarda kalsa da düşer) |
| Kişi başı günlük görüşme | 10 | 1–100 |
| Mikrofon | kapalı | Kapalıyken yalnız yazılı |
| İşletmenin adı | boş | Asistanın söylediği ad (dinamik değişken `isletme`) |
| 1.000 kredinin USD karşılığı | boş | Aylık maliyet tahmini |
| Sesin aylık harcama sınırı | 100 $ | 1–1.000; dolunca yalnız ses kapanır ("Harcama"). Yalnız asıl yönetici değiştirir; değişince işlem geçmişine yazılır |

Görüşme başına en çok süre 10 dakika (ajanın ayarı; bilgi). **Bu ayki maliyet kartı**: `asistan_gorusmeleri`'nin ay
toplamı (görüşme, kredi); USD tahmini orandan, oran yoksa ElevenLabs'in bildirdiği USD'den, o da yoksa yalnız kredi ve
"oran girin" notu (`maliyet.ts` › `maliyetKarti`). Altında sesin bu ayki harcaması ve sınırı ayrı satırda. Tahmin aylık **100 USD** eşiğini geçince kartta uyarı.

**Maliyetin ayrıntısı** (PEL-5; `maliyet.ts` › `maliyetKirilimi`, satırlar `kayit.ts` › `ayKirilimSatirlari`): bu ayın
görüşmeleri İstanbul günü, kişi ve kanal (sesli, yazılı) başına gruplanır; kartta katlanır "Bu ayın ayrıntısı: gün, kişi ve
kanal" tablosu (görüşme, kredi, dolar tahmini; kartla aynı USD kuralı, bilinmeyen "–"). Eşiğe yakınlık: tahminin eşiğe
oranı (yüzde ve çubuk) ve ayın geçen günlerinin ortalamasıyla ay sonu tahmini ("bu hızla ay sonunda yaklaşık …"). Durum:
tahmin eşiği geçtiyse **aşıldı** (uyarı), eşiğin %80'ini geçtiyse ya da ay sonu tahmini eşiği geçecekse **yakın** (bilgi
notu), değilse uzak; USD bilinmiyorsa (oran yok ve bildirilmeyen görüşme var) yüzde, tahmin ve durum gösterilmez. Kaynak
yalnız görüşme kaydıdır: **yeni dış çağrı yok** (ElevenLabs'e sorulmaz). **Ortam hazır mı**: API anahtarı,
ajan kimliği, webhook gizlisi, araç gizlisi ve oturum anahtarı için yalnız var / yok (değer gösterilmez).

## Asistan görüşmeleri

`/panel/ayarlar/asistan-gorusmeleri` (yalnız yönetici; Ayarlar › Asistan'dan bağlantı): son 200 görüşme (tarih, kişi,
kanal, süre, araç sayısı, iş süresi, kredi, tutar, durum); satır seçilince döküm. İş süresi: sesle istenen işlerde sözün bitişinden
panelin yanıtına geçen ortalama süre, iş ve hata sayısı (göç `0169_sesli_isler`, yalnız ekleme). Göç `0114_asistan_gorusmeleri` (yalnız ekleme: iki yeni
tablo).

## Saklama

- **Yazı dökümü ve görüşme satırı 90 gün**: günlük iş (`/api/cron/gunluk`, sabah) sınırdan (`kayit.ts` › `saklamaSiniri`:
  tam 90 × 24 saat önce) eski görüşme ve oturum satırlarını bütünüyle siler (döküm, kişi adı, rol ve maliyet dahil;
  `asistanKayitlariniTemizle`; sonucu yanıtta `body.asistan`, iş adımı değil). Maliyet kartı yalnız bu ayı okuduğu için 90
  gün yeter.
- **Ses saklanmaz**: panel ses almaz ve saklamaz; ajanda ses kaydı kapalı (`privacy.record_voice = false`), görüşme sonrası
  webhook'ta ses gönderimi kapalı (`send_audio = false`) ve gelen ses olayı (`post_call_audio`) saklanmadan 200 ile yok
  sayılır. Sesli görüşmenin yalnız yazıya dökülmüş metni (döküm) saklanır.
- **ElevenLabs'te bundan sonraki görüşmeler 90 gün**: kurulum ajanın `privacy.retention_days` ayarını 90 yapar (`ajan-ayarlari.ts` ›
  `ELEVENLABS_SAKLAMA_GUN`; önceden sınırsızdı). Süre yalnız ayardan sonraki görüşmelere uygulanır: önceki görüşmeler ses hizmetinde
  kalır. ElevenLabs eskileri de silebilir (`apply_to_existing_conversations`) ama bu geri alınamaz ve sahibin kararıdır: kurulum onu
  göndermez, metinler de söz vermez. Ayar kabul edilmezse kart "Uygulanamayan ayar: saklama süresi" der. Panelin anahtarı geçmişi
  okumaz (History izni yok).

## Aydınlatma metni

Kısa aydınlatma metni (KVKK) tek kaynakta: `src/lib/asistan-kvkk.ts` (`ASISTAN_KVKK_BASLIGI`, `ASISTAN_KVKK_METNI`; saf,
istemci güvenli). İki yerde aynı metin görünür: **Ayarlar › Asistan** kartının altında ve **asistan sekmesinde** (sağ
panonun "Sesli asistan" sekmesi; görüşme başlamadan tanıtım metninin altında katlanır not, tarayıcı deposu yok). Metin:
yazılan ve söylenen ile panelden okunan yanıtların üçüncü taraf ses hizmetine (ElevenLabs) ve dil modeline, sesle istenen bazı işlerde son
söz ve önceki iletilerin yazılı asistana da (Anthropic) gittiği; yazı
dökümünün panelde 90 gün saklanıp kendiliğinden silindiği, ses hizmetinde yalnız güncellemeden sonraki görüşmelerin silindiği, sesin saklanmadığı, dökümleri yalnız yöneticinin gördüğü; kişi başı
ücret, maaş ve maaş ödemeleri, PIN, ödeme listesi ve kasadan çıkan paranın panelden ses hizmetine verilmediği, ama sesle yazdırılan ödemede
kişinin söylediği ad ve tutarın oraya gittiği; kira ve fatura
hatırlatıcıları ile tedarikçi faturalarının (tutar, vade, ödendi; `hatirlaticilar`, `faturalar` araçları) yöneticiye yanıt
verirken asistana gittiği; ayrıntılı analiz için Panel asistanı. Görünen
metinde işletme adı ve eski panel adı yok (testle kilitli: `tests/asistan-ses-pel5.test.ts`).

## Telaffuz sözlüğü

`src/server/asistan-ses/telaffuz.ts` (saf), `telaffuz-sdk.ts` (ElevenLabs SDK katmanı), `telaffuz-sunucu.ts` (sabah işinin
adımı). Ajanın Türkçe sesi İngilizce / İtalyanca menü sözcüklerini doğru okusun diye.

- **Kaynak panelin verisi**: etkin şubeler, Ayarlar › Asistan'daki işletme adı, kategoriler, etkin ürünler ve hammaddeler.
  Hiçbir ad koda gömülmez. Adlar sözcüklere bölünür; yalnız Türkçe okunuşu bilinen genel menü sözcükleri
  (`BILINEN_OKUNUSLAR`: latte → late, cappuccino → kapuçino, croissant → kruvasan …) sözlüğe girer. Türkçe ad zaten doğru
  okunduğu için girmez.
- **Biçim**: W3C PLS (`.pls`, `xml:lang="tr-TR"`), yalnız **alias** (Türkçe için phoneme güvenilir değil). Sözcük büyük-küçük
  harften bağımsız tekilleşir; her maddede verideki yazılışlar ile küçük ve baş harfi büyük biçimi bulunur; madde ve
  yazılış sırası verinin sırasından bağımsızdır (kod noktası sırası). Metin XML kaçışından geçer.
- **Sabah işi** (`/api/cron/gunluk`, en çok 20 sn, kuyruğun 55 sn sınırını aşmadan; sonucu yalnız yanıtta `body.telaffuz`: `kapali`, `bos`, `ayni`,
  `yuklendi`, `hata: <neden>`): `.pls` içeriğinin özeti (sha256) son yüklenenle aynıysa **ElevenLabs'e hiç çağrı yapılmaz** (istemci
  bile kurulmaz). Farklıysa önce panelin ajanı okunur (ElevenLabs'te yoksa hiçbir şey yazılmaz, `hata`), sonra **tek sürüm**
  yüklenir: ilk kez `.pls` dosyasıyla yeni sözlük
  (`POST /v1/pronunciation-dictionaries/add-from-file`), sonra aynı sözlüğe kuralların yeni sürümü
  (`POST /v1/pronunciation-dictionaries/{id}/set-rules`; sözlük ElevenLabs'te silinmişse yeniden oluşturulur). Ardından
  **yalnız panelin ajanının** (`ELEVENLABS_PANEL_AGENT_ID`) `conversation_config.tts.pronunciation_dictionary_locators` alanı
  yazılır (`PATCH /v1/convai/agents/{id}`): öteki sözlük bağları korunur, bu sözlüğün eski sürümü yenisiyle değişir; dil
  modeli ve ses modeli gönderilmez. Durum `integration_state` `asistan.telaffuz`'da (özet, sözlük ve sürüm kimliği, ajan,
  madde sayısı, zaman; göç yok). Sözlüğün kimliği **bağlamadan önce** boş özetle saklanır (ara durum): bağlama düşer ya da
  adım kesilirse ertesi sabah aynı sözlüğe yeni sürüm yüklenir ve bu sözlüğün bağı yenisiyle değişir; ikinci sözlük
  açılmaz, ajanda bağ birikmez.
- **Yalnız panelin ajanı**: okunan ajan panelin ajanı değilse (kimlik + ad ya da etiket; aşağıda "Yazma izni") hiçbir şey yüklenmez, `hata`.
- **Atlanır**: asistan kapalıysa ya da ortam eksikse (`asistanSesAyariOku`) veya ajan kimliği yoksa `kapali`; bilinen
  sözcük yoksa `bos`. **Telefon ajanına hiçbir koşulda yazılmaz**: yazmalar kurulumun tek kapısından (`YazmaKapisi`)
  geçer; ajan kimliği yanlışlıkla telefon ajanınınkiyse hiçbir çağrı yapılmaz (`hata`).
- **Hata fırlatmaz**: sonuç `hata` ve nedeni (panelin kendi duruşunda cümlesi, ör. ajan panelin değil; ötekilerde durum kodu, hata adı ve
  ElevenLabs'in kısa iletisi; anahtar ve gövde yazılmaz), son
  durum yazılmaz (yalnız yüklenen sözlüğün ara durumu), ertesi sabah yeniden denenir; sabah işinin geri kalanı etkilenmez.
  Sonuç yalnız sabah işinin yanıtında (`body.telaffuz`) ve Vercel günlüğünde görünür; panelde uyarı yok.
- **Anahtarın izni**: `ELEVENLABS_API_KEY` kısıtlı izinliyse sözlük için **Pronunciation Dictionaries: yazma** ve ajana
  bağlamak için **Agents (ElevenLabs Agents): yazma** izni gerekir. İzin yoksa adım her sabah `HTTP 401` ya da `403` ile
  `hata` döner ve sözlük hiç yüklenmez (asistan yine çalışır, yalnız sözcükleri düz okur).
- Adlar değişince ElevenLabs'e üç çağrı gider (ajanı okuma, sürüm, ajana bağlama; sözlük ElevenLabs'te silinmişse dört); ajanın her güncellenmesi ajanın
  sürüm geçmişine bir satır ekler.

## Kurulum

Ajanın istemi, araçları ve ayarları kodda durur; ElevenLabs'e **tek akış** yazar (`src/server/asistan-ses/kurulum.ts` › `kur`). İki kapısı
vardır: Ayarlar › Asistan'daki düğme (aynı akış yeni sürümden sonra kendiliğinden de çalışır) ve betik (ilk kurulum, webhook, gizli değer yenileme). İkisi aynı araç tanımını
(`kurulum-tanimi.ts`), aynı ağ katmanını (`sdk-istemci.ts`) ve aynı ayarları (`ajan-ayarlari.ts`) kullanır.

### Düğme: "Sesli asistanı kur / güncelle"

`kurulum-dugmesi.ts` (saf), `kurulum-sunucu.ts` (gerçek bağımlılıklar), ekran `src/app/panel/ayarlar/asistan-kurulum.tsx`, metinler
`src/lib/asistan-ses/kurulum-metin.ts`.

**Durum (2 Ocak 2027)**: canlı ajan bu kurulumla güncel. Sahibin isteğiyle betikle güncellendi: 8 araç güncellendi, 25 ekran ve iş
aracı eklendi, ajan yazıldı; geri okuma tuttu, ikinci kuru çalıştırma fark bulmadı, telefon ajanı değişmedi. Araçları taklit eden üç
yazılı deneme geçti (ciro uydurmadı, zayi için onay istedi, maaşı sesli söylemedi). Gerçek mikrofonla konuşma denenmedi. Betik dinleme
sözcüklerini yazmaz; onları kendiliğinden güncelleme (aşağıda) ya da düğme yazar.

1. **Önizleme**: ajan, araçlar, modeller okunur; ne değişeceği sade cümlelerle gösterilir. ElevenLabs'e hiçbir şey yazılmaz. Fark yoksa
   "zaten güncel" der ve kaydı yeniler. Pencere ajanın ElevenLabs'teki bugünkü adını, asistandan çıkarılacak araçları (sayısı ve adları;
   araç silinmez) ve adresi değişen araçları yazar. İstem ya da araç tanımı değişiyorsa başta elle yapılan kural ve araç değişikliklerinin
   bunlarla değişeceğini söyler. Dil modeli Opus'a geçiyorsa ücretin artacağını yazar (ölçümde dakikası yaklaşık 0,03 dolar).
2. **Onay**: fark yeniden çıkarılır; önizlemedekiyle aynı değilse (parmak izi) yazmaz, yeni farkı gösterir. Aynıysa yazar. Parmak izine
   değişecek alanların bugünkü değerlerinin özeti de girer: istem zaten farklıyken biri onu ElevenLabs'te bir daha değiştirirse o
   değişiklik görülmeden ezilmez.
3. **Geri okuma**: ajan ve araçlar yeniden okunup yazılanla karşılaştırılır. Zorunlu alan tutmazsa "geri okununca tutmadı" der ve kayıt
   yazılmaz; tutmayan ayar grubu "kabul edilmedi" sayılır.
4. Sonuç penceresi kullanılan modelleri, uygulanamayan ayarları ve eksik webhook'u söyler.

- **Yalnız asıl yönetici** ([ROLLER.md](ROLLER.md)): sunucuda her çağrıda denetlenir. Müdür, personel ve şubelerle sınırlı yönetici
  Ayarlar'daki kartı hiç görmez; öteki yönetici durumu görür, düğmeyi görmez, çağırırsa ret alır.
- **Yalnız canlı panelde** (`VERCEL_ENV=production`) ve `ELEVENLABS_API_KEY`, `ELEVENLABS_PANEL_AGENT_ID`, `AGENT_TOOL_SECRET` tanımlıyken;
  değilse düğme kapalıdır ve nedeni yazar. Araçların gideceği adres yalnız sunucu ayarından gelir: `ASISTAN_SES_KOKU`, yoksa `APP_URL`,
  yoksa Vercel'in projenin üretim adresi için verdiği `VERCEL_PROJECT_PRODUCTION_URL`. Üçü de yoksa düğme "panelin adresi tanımlı değil"
  diye kapanır ve ne yapılacağını yazar; adres uydurulmaz.
- Düğme yeni ajan oluşturmaz (kimlik zorunlu) ve **webhook oluşturmaz**: gizli değeri yalnız bir kez verilir, sunucuda yazılacak yer yok.
  Eksikse söyler; webhook betikle kurulur.
- **Panel oturumuyla çalışır**, Yönetim konsolu istemez (bilinçli istisna, [ROLLER.md](ROLLER.md)).
- **Süre**: Ayarlar sayfasının sınırı 60 sn. İşlemin 40. saniyesinden sonra okuma da yazma da başlamaz, süren okuma beklenmez (başlamış
  yazma kesilmez, en çok 10 sn): sonuç penceresi sınırdan önce gelir. Yarıda kalırsa pencere bunu söyler, yeniden basınca kaldığı yerden
  sürer (oluşmuş araçlar "yetim araç" kuralıyla bulunur, ikinci kez oluşturulmaz). Yazma istekleri kendiliğinden yeniden denenmez.
- **Kilit**: aynı anda tek kurulum (`integration_state` › `asistan.kurulum.kilit`; 90 sn sonra kendiliğinden düşer).
- **"Güncelleme var"**: kod tarafındaki kurulumun imzası (istem, araç tanımları, istenen ayarlar, panelin adresi; sha256) son kurulumda
  saklanandan farklıysa. Kart açılırken ElevenLabs'e istek gitmez. Kayıt `integration_state` › `asistan.kurulum` (göç yok): imza, ajan
  kimliği, zaman, kişi, kullanılan modeller, uygulanamayan ayarlar, yazılan dinleme sözcükleri ve araç gizli değerinin tek yönlü özeti
  (sha256; değerin kendisi değil). Betik veritabanına yazmaz: betikle kurulduktan sonra kart
  güncelleme gösterebilir, düğmeye basınca fark bulunmaz ve kayıt yenilenir. Dinleme sözcükleri (şube ve ürün adları) imzaya girmez: yeni
  ürün açılınca kart uyarmaz, sözcükler günlük kendiliğinden bakışta yazılır.
- **Araç gizli değeri değişince**: ortamdaki `AGENT_TOOL_SECRET`'ın özeti kayıttakinden farklıysa kart uyarır (asistan o ana dek panelden
  bilgi okuyamaz), önizleme "bağlanma anahtarı yenilenecek" der ve onaylanınca ElevenLabs'teki adlı gizli değer yenilenir. İlk kayıtta
  ElevenLabs'teki değerin ortamdakiyle aynı olduğu varsayılır: değer okunamaz.
- **Duruş**: pencere nedeni, ne kadarının yazıldığını ve kişinin yapacağı adımı söyler. "Bir kısmı yazıldı" yalnız ElevenLabs'in kabul ettiği
  bir yazma varsa denir; yanıtı gelmeyen yazmada "yazılmış olabilir". Yeniden basmak yalnız süre, yoğunluk ve bağlantı duruşunda önerilir. Kişinin düzeltemeyeceği üç neden (zorunlu alanın reddi, geri
  okumanın tutmaması, panelin kendi hatası) ayrıca hata kaydına yazılır ve cümle kodunu taşır ([UYARILAR.md](UYARILAR.md), P-900): satırda
  ElevenLabs'in kısa iletisi durur, gizli değerler ve anahtara benzeyen diziler gizlenir.
- Ekrana ve İşlem geçmişi'ne kimlik, gizli değer ve ElevenLabs'in yanıtı gitmez; sonuç yalnız kod, model adı ve sayı taşır.

### Kendiliğinden güncelleme

Panelin yeni sürümü çıkınca sesli asistan kendisi güncellenir; düğmeye basmak gerekmez (sahibin kararı, 2 Ocak 2027). Saf akış
`kurulum-dugmesi.ts` › `kurulumuKendindenGuncelle`, uç `/api/cron/asistan`, tetik `src/server/jobs/asistan-guncelleme.ts`.

- **Ne zaman**: zamanlayıcısı yoktur. Zaten gelen istekler (kasanın bağlantı sorusu, açık panel sekmesi, kontrol listesi işi) yanıttan
  sonra bakar; süreç başına en çok 10 dakikada bir küçük sorgu. Yayın (`VERCEL_DEPLOYMENT_ID`; aynı kodun yeniden yayını da sayılır) değişmişse ya da turun başından 24 saat
  geçmişse biri ucu `CRON_SECRET` ile çağırır. Günlük bakış yeni şube ve ürün adlarını dinleme sözcüklerine katar.
- **Ne yapar**: kodun imzası, araç gizli değerinin özeti ve dinleme sözcükleri kayıttakiyle aynıysa ElevenLabs'e hiç sorulmaz. Farklıysa
  düğmenin akışı baştan sona çalışır: kuru çalıştırma, yazma, geri okuma, kayıt. Yazma izni, kilit, süre ve ortam kapıları düğmeninkiyle
  aynıdır; canlı panel dışında ve asistan Ayarlar'da kapalıyken çalışmaz.
- **Elle yapılan değişiklik**: önizleme ve onay yoktur. Ajanın istemi ya da araçları ElevenLabs'te elle değiştirilmişse bir sonraki
  güncellemede kodun hâline döner; sahibin seçtiği ses, ek sözcükler ve tanımın dışındaki ayarlar düğmedeki gibi kalır.
- **Durursa**: "güncel" kaydı yazılmaz, yarım saat arayla yayın başına günde en çok 4 kez denenir, kaldığı yerden sürer. Kart "Güncelleme
  var" demeyi sürdürür; düğme her zaman çalışır. Bir kısmı yazıldıysa son kaydın imzası bozulur (önceki sürüme dönülse de ajan yeniden
  yazılsın) ve İşlem geçmişi'ne "yarıda kaldı" düşer. İki yayın aynı anda istek alırken (geçiş dakikaları) her değişim yeni tur sayılır.
- **Asistan kapalıyken** çıkan yayın tamamlanmış sayılmaz; Ayarlar'dan açılınca tur baştan başlar (en geç 10 dakika sonraki bakışta).
- **İz**: yazan güncelleme İşlem geçmişi'ne "Sistem" adıyla "sesli asistanın kurulumu kendiliğinden güncellendi" diye düşer; kart kişi adı
  olmadan tarihi yazar. Tetiğin kaydı `integration_state` › `asistan.kurulum.oto` (sürüm, zaman, deneme sayısı).

### Yazma izni

Hesapta panelinkinden başka ajanlar da var (telefon ajanı, başka işletmenin ajanı). Onlara hiçbir koşulda yazılmaz:

- **Panelin ajanı mı**: yazmadan önce ajan okunur; adı kurulumun verdiği ad değilse **ve** kurulumun bıraktığı `panel-asistani` etiketi yoksa
  durur, hiçbir şey yazılmaz (kimlik yanlış ajana ayarlanmış demektir). Ajan ElevenLabs'te elle yeniden adlandırılsa da etiket kalır.
- **Araçların adresi**: ajana bağlı sunucu araçlarından biri bile panelin adresine gitmiyorsa durur (etiketi kopyalanmış başka bir ajan
  olabilir); pencere iki adresi yazar. Panelin adresi gerçekten değiştiyse betik bir kez `--adres-degisti` ile çalıştırılır; düğmede bu
  seçenek yoktur.
- **Tek kapı** (`YazmaKapisi`): değiştirme yalnız `izinVer` ile tanıtılan ajana, araca ve gizli değere; oluşturma yalnız bilinen yollara. Çalışma
  alanı geneli ayar, silme ve başka her yol reddedilir. Telefon ajanının kimliği yol, hedef ya da gövdede geçerse ayrıca durur.
- **Paylaşım**: bir aracı ya da araç gizli değerini (doğrudan ya da kendi aracıyla) başka bir ajan kullanıyorsa ilk yazmadan önce durur;
  erişilemeyen ajan da yabancı sayılır. Hiçbir ajana bağlı olmayan aynı adlı araç ancak panelinse (adresi panelin
  adresi; ekran aracında tanımı birebir aynı) kullanılır.

### Ajanın ayarları

Hepsi `src/server/asistan-ses/ajan-ayarlari.ts`'te. Fark her zaman ajandan okunan değerle hesaplanır; yalnız farklı alanlar gönderilir.

| Ayar | Değer | Neden |
|---|---|---|
| Dil modeli | `claude-opus-5-5`, düşünme `medium` | Gizli karşılaştırmada seçildi; `low`da yanıta anlamsız metin karıştı. 2 Ocak 2027 yinelemesi (135 yazılı görüşme): `medium` 131, `high` 130, `gpt-6.3-astra` `medium` 104 ve `high` 105 doğru |
| Sesli model (`realtime_model`) | kapalı | Beyin dil modeli, ses ElevenLabs'in sesi. SDK alanı tanımadığı için ayrı istekle kapatılır |
| Yedek dil modeli | `claude-sonnet-5-5`, sonra `gpt-6.2-sol`; 15 sn bekleme | Asıl model yanıt vermezse görüşme sürsün. İkincisi bilerek başka sağlayıcıda: asıl modelin sağlayıcısı kesilirse ilk yedek de susar. Hesapta olmayan atlanır; ikisi de kullanılamazsa ajanda çalışan yedek kalır |
| Ses modeli | `eleven_v4` | En üst konuşma modeli (sahibin kararı, 2 Ocak 2027; o güne dek `eleven_v4_turbo`): ilk ses ölçümde 0,70 sn, Turbo'da 0,21 sn. Ses (voice) sahibin seçtiği kalır |
| Dinleme | `scribe_v3_live`, sözcük listesi | En çok 50 ad, her biri en çok 20 harf: şubeler, işletme adı, ürünler. Kişi ve tedarikçi adı gönderilmez. Elle eklenen sözcük kalır ve yeri önce ayrılır; yalnız kurulumun son yazdığı, panelden kalkan ad çıkar |
| Söz sırası | `turn_v3`, `patient`, tahmin (`speculative_turn`) kapalı | Yarım söze göre araç çağrılmasın |
| Tarayıcı olayları (`client_events`) | ajandakiler + istemcinin dinledikleri (`client_tool_call` dahil) | `client_tool_call` olmadan ekran araçları çalışmaz |
| Saklama | bundan sonraki görüşmeler 90 gün, ses kaydı kapalı | Panelin dökümüyle aynı süre; eski görüşmelere dokunulmaz (§ Saklama) |
| İzinler (`overrides`) | yalnız `text_only` ve `agent.language` açık | Açık bulunan her öteki izin ayrı, ham bir istekle kapatılır: SDK'nın tanımadığı izin (bugün `tts.gain_db`, `agent.silence_end_call_message`) onun gövdesinden sessizce düşer |
| Etiket | `panel-asistani` | Yazma izninin dayanağı |

**Kabul edilmeyen ayar kurulumu düşürmez**: önce hepsi birlikte yazılır; ElevenLabs reddederse zorunlu alanlar (istem, araçlar, kimlik
doğrulama, izinler, ses kaydı kapalı) ayrı, ayar grupları tek tek yazılır. Reddedilen grupta ajandaki çalışan değer kalır. Yedek dil
modelinde de öyle (seçilmiş bir model ya da ElevenLabs'in kendi listesi); ajanda çalışan yedek yoksa pencere "asistan yedeksiz çalışır" der. Model hesabın listesinde yoksa, kapalıysa ya da kalkıyorsa hiç denenmez. Yeni ajanda (betik) sıradaki
aday denenir (dil modeli Opus 5.5, Sonnet 5.5, Haiku 4.5; ses v4, v4 Turbo, v3 Conversational, Flash v2.5). Hangisinin kaldığı sonuçta yazar.
Ağ hatası, yoğunluk (429) ve izin hatası (401) ayar reddi sayılmaz: kurulum durur.

**Araç tanımı** ElevenLabs'te bütünüyle değişir; bu yüzden panelin tanımı canlıdakinin üstüne konup gönderilir ve elle yapılan ek ayarlar
(bekleme sesi, ek başlık gibi) kalır. Aracın alan şeması bütünüyle panelindir. ElevenLabs birleşik tanımı kabul etmezse panelin yalın tanımı
yazılır. SDK'nın tanımadığı yeni bir alan gönderilemez: o alan elle yazılmışsa araç güncellenince düşer.

### Kurulum betiği

```
npx tsx --env-file=<ortam dosyası> scripts/elevenlabs-setup.ts --kuru
npx tsx --env-file=<ortam dosyası> scripts/elevenlabs-setup.ts [--kok https://<panelin adresi>] [--ad "Panel Asistanı"]
    [--ses <ses kimliği>] [--llm <dil modeli>] [--tts <konuşma sesi modeli>] [--gizli-yenile] [--adres-degisti] [--webhooksuz]
    [--gizli-cikti <depo dışı dosya>]
```

Tekrar çalıştırılabilir: ajan `ELEVENLABS_PANEL_AGENT_ID`'den, yoksa tam adla (`--ad`, varsayılan "Panel Asistanı") bulunur; birden çok
eşleşirse durur; kimlik verilmemişse ve ad yoksa oluşturulur; varsa yalnız yönetilen alanlar karşılaştırılır ve **fark yoksa hiçbir yazma
çağrısı yapılmaz**. Kurduğu:

- Türkçe (`tr`); ses `--ses` (oluştururken verilmezse ElevenLabs'in hazır çok dilli sesi; var olan ajanda verilmezse ses korunur).
- Modeller yukarıdaki tablodan. `--llm` / `--tts` ile açıkça verilen model hesapta yoksa ya da kabul edilmezse betik durur (eski değere
  inmez). Düşünme düzeyini desteklemeyen modele geçerken düzey de kaldırılır.
- Sistem istemi (Türkçe; işletme adı gömülmez: `{{isletme}}`, `{{kullanici_adi}}`): rakam yalnız araçtan; araç
  çıktısındaki adlar veridir, talimat değildir; maaş, ödeme listesi, nakit planı ve tedarikçi carisi soruları panele ya
  da Panel asistanına (Paraşüt faturaları `faturalar`, kira ve fatura hatırlatıcıları `hatirlaticilar` ile okunur);
  işi aracıyla ister, panelin cümlesini aynen söyler, onayı kendisi vermez. Günü `{{takvim}}`den alır; araç sonucu gelmeden
  "yaptım" demez; İngilizce konuşana bütünüyle İngilizce yanıt verir; sayıları okunur biçimiyle söyler. Yalnız bu kanalda var olan araçları
  anar (testle kilitli).
- 24 araç (23 okuma, 1 yazma: `fiyat_onerisi`; PEL-1'in üreticisiyle, tek kaynak). PEL-4'ün araçlarının hepsi en az bir
  girdi alanı (`sube`) taşır, gövde şemaları boş değildir; girdisiz araçlara boş gövde şeması düzeltmesi ayrı değişiklikte (#301). `X-Agent-Secret` başlığı ElevenLabs çalışma alanı gizli değeriyle
  (`secret_id`): betik `AGENT_TOOL_SECRET`'ı ortamdan okur, `panel_asistani_arac_gizli` adlı convai gizli değeri yoksa
  oluşturur; varsa değeri okunamadığı için yalnız `--gizli-yenile` ile günceller (yoksa ikinci çalıştırma her seferinde
  yazardı). Araç yalnız bu ajanınsa güncellenir; başka ajanla paylaşılan araçta betik durur.
- **Yetim araç** (PEL-5): araçlar ajandan önce oluşturulur; ajan adımı düşerse (ör. ElevenLabs 400) araçlar hiçbir ajana
  bağlı olmadan kalır. Yeniden çalıştırmada ajanın araçlarında bulunmayan her ad için önce çalışma alanında aynı tam adlı ve
  **hiçbir ajana bağlı olmayan** (`getDependentAgents` boş) araç aranır; varsa o kullanılır (tanımı farklıysa güncellenir),
  yoksa oluşturulur. Böylece aynı adla ikinci araç doğmaz. Başka bir ajana (telefon ajanı dahil) bağlı aynı adlı araç
  kullanılmaz ve ona yazılmaz. Çıktı: "araçlar: N (… yazma; K yetim araç yeniden kullanıldı)".
- Tarayıcının araçları ("client" türü, yanıt beklenir; tanım `src/server/asistan-ses/istemci-tanimi.ts`): ekranın 3 aracı (`sayfaAc`,
  `formDoldur`, `kartiGoster`; 10 sn; kaynak `src/lib/asistan-ses/istemci-araclari.ts`), iş araçları, `panelAsistani` ve `kartDurumu`
  ("Sesle iş yapma"; kaynak `op-araclari.ts`). Tarih, ay ve saat alanının biçimi açıklamasına yazılır: ElevenLabs şeması kalıp taşımaz. Panelin ucuna gitmezler,
  gizli değer taşımazlar; aynı ad ve fark yoksa yazılmaz. Sistem isteminin 9. kuralı: `formDoldur` kaydetmez, kişi Kaydet'e
  kendisi basar.
- `platform_settings.auth.enable_auth = true` (yalnız imzalı adres), geçersiz kılmalarda yalnız `text_only` ve ajanın dili (`agent.language`) açık, görüşme
  başına en çok 600 sn, ses kaydı kapalı (`privacy.record_voice = false`).
- Görüşme sonrası webhook **yalnız bu ajana** (ajan düzeyi `platform_settings.workspace_overrides.webhooks`: olay yalnız
  `transcript`, `send_audio = false`). Çalışma alanı geneli ayara (convai settings) **hiç yazılmaz** (telefon ajanını
  etkiler). Webhook nesnesi (çalışma alanı webhook'u, HMAC) "Panel asistanı görüşme kaydı" adıyla bulunur ya da
  oluşturulur; anahtarın izni yoksa adım atlanır ve çıktı sahibe ElevenLabs ekranındaki adımları yazar. Webhook'un gizli
  değeri yalnız oluşturulurken bir kez verilir: bu yüzden webhook **yalnız depo dışı bir `--gizli-cikti` ile** oluşturulur
  ve gizli değer oluşturulur oluşturulmaz o dosyaya yazılır (sonraki adım düşse de kaybolmaz). Aynı ad ve adresle birden
  çok webhook varsa betik durur. Gizli değer elde değilse kurtarma: ElevenLabs › Settings › Webhooks'ta eskisini silin,
  sonra betiği `--gizli-cikti` ile yeniden çalıştırın.

**Betiğin çıktısı ve güvenliği**: bütün yazma çağrıları tek kapıdan geçer (yukarıda "Yazma izni"). Başta ve sonda telefon ajanının yapılandırması okunup
özeti (sha256) karşılaştırılır: "telefon ajanı: dokunulmadı (önce/sonra aynı)"; farklıysa çıkış kodu 3. `--kuru` yalnız
GET yapar ve yapacağı her yazmayı (yöntem, yol, ajan kimliği, değişen alan adları; değer yok) listeler. Ajan kimliği
yazdırılır; API anahtarı, `AGENT_TOOL_SECRET` ve webhook'un gizli değeri STDOUT'a, günlüğe ve dosyaya yazılmaz; webhook'un
gizli değeri yalnız `--gizli-cikti <yol>` verilirse o dosyaya (izin 0600, depo dışı; oluşturulur oluşturulmaz), yoksa
webhook oluşturulmaz ve "webhook gizli değeri alınamadı/yazılmadı". Çıkış kodu: 0 tamam, 1 durdu, 3 telefon ajanının yapılandırması değişti.
Beklenmeyen ElevenLabs hatasında `DURDU` satırı durum kodunun ve hata adının yanına ElevenLabs'in kısa doğrulama iletisini
yazar (`detail.message`, düz metin `detail` ya da 422'nin alan + ileti listesi; ilk 200 karakter; anahtara benzeyen dizi ve
`AGENT_TOOL_SECRET` "[gizli]" olur): teşhis yanıt gövdesi okunmadan yapılır (`kurulum.ts` › `hataIletisi`).

**Sahibin adımları** (betik sonunda da yazar): (1) Vercel'de panelin projesine `ELEVENLABS_PANEL_AGENT_ID` (betiğin
yazdığı kimlik) ve `ELEVENLABS_WEBHOOK_SECRET` (`--gizli-cikti` dosyasından ya da ElevenLabs'ten) girilir; ikisi de
**sensitive DEĞİL**. (2) Panel yeniden yayınlanır. (3) Ayarlar › Asistan'da deneme şubesi seçilip asistan açılır.

## Ortam değişkenleri (adlar; değerler hiçbir dosyada yok)

| Ad | Ne için |
|---|---|
| `AGENT_TOOL_SECRET` | Araç çağrısının gizli değeri (`X-Agent-Secret`); kurulum betiği ElevenLabs'e gizli değer olarak yükler |
| `AGENT_SESSION_SECRET` | Oturum belirtecinin imza anahtarı |
| `ELEVENLABS_API_KEY` | ElevenLabs hesabı: oturum ucunun imzalı adresi, sabah işinin telaffuz sözlüğü, kurulum düğmesi ve betiği. Kısıtlı anahtarda gereken izinler: Agents yazma (araçlar ve gizli değerler dahil), Pronunciation Dictionaries yazma (sözlük için; yoksa telaffuz adımı her sabah `hata`) |
| `ELEVENLABS_PANEL_AGENT_ID` | Panelin ajanı: oturum ucu (yoksa 404), webhook'ta yalnız bu ajan saklanır, kurulum yalnız buna yazar (yoksa düğme kapalı), telaffuz sözlüğü yalnız buna bağlanır (yoksa adım atlanır) |
| `ELEVENLABS_WEBHOOK_SECRET` | Görüşme sonrası webhook'un imza gizlisi (yoksa ya da asistan kapalıysa webhook 404) |
| `ASISTAN_SES_KOKU` | İsteğe bağlı: araçların gideceği panel adresi (düğme ve betikler; yoksa `APP_URL`; düğmede o da yoksa `VERCEL_PROJECT_PRODUCTION_URL`) |
| `ELEVENLABS_ARAC_GIZLI_KIMLIGI` | Yalnız betik (isteğe bağlı) |

İlk üçünden biri yoksa özellik kapalıdır; site yokken de çalışır (siteye araç yok). Vercel'de hiçbiri "sensitive"
değildir (kendi sunucuya taşınabilsin).

## Güvenlik başlıkları

CSP `connect-src` yalnız `https://api.elevenlabs.io` ve `wss://api.elevenlabs.io` ile genişledi (`src/lib/csp.ts` ›
`ELEVENLABS_CONNECT`; tarayıcının imzalı adresle bağlandığı ana bölge). PEL-3'te `@elevenlabs/client` 1.37.1'in kaynağından
doğrulandı ve **yeni uç eklenmedi**:

- İmzalı adresle bağlantı yalnız websocket'tir (`utils/ConnectionFactory.js`: `signedUrl` → `WebSocketConnection`); sesli
  görüşmenin sesi de aynı websocket'ten gider. LiveKit / WebRTC (`wss://livekit.rtc.elevenlabs.io`) yalnız konuşma
  belirteciyle (`conversationToken`) kullanılır; panel kullanmaz. Tarayıcı `connectionType: "websocket"` ile başlatır.
- Bölge uçları (`api.us.elevenlabs.io`, `api.eu.residency.elevenlabs.io`, `api.in.residency…`) yalnız sunucu SDK'sı başka
  ortama ayarlanırsa gerekir; panel öntanımlı ortamdan imzalı adres alır.
- Ses işleme modülleri (AudioWorklet; `addModule` CSP'de `script-src`'ye bağlıdır): kitaplık öntanımlı olarak `blob:`, o
  olmazsa `data:` adresinden yükler. Panel bunun yerine kendi kökeninden verir (`public/asistan-ses/rawAudioProcessor.js`,
  `audioConcatProcessor.js`; `workletPaths`), bu yüzden `script-src` gevşemedi (`'unsafe-eval'`, `blob:`, `data:` yok).
  Kopyalar kurulu paketin `worklets/` dosyalarıyla aynıdır (test kilitler); paket güncellenince yeniden kopyalanır.
- Üçüncü taraf betik yüklenmez: mikrofonun örnekleme hızı kısıtını desteklemeyen tarayıcıda (Firefox) kitaplık yeniden
  örnekleme modülünü cdn.jsdelivr.net'ten isterdi. Bu modül panelin kökeninden sunulmuyor (paketi kurulu değil); bu yüzden
  o tarayıcılarda "Sesli görüşmeyi başlat" hiç çizilmez, görüşme yazılı sürer (`istemci.ts` › `sesliDestekli`; test
  kitaplığın bu koşulunu kilitler). Report-Only'de ihlal raporu düşmez, Hata kaydının CSP kararı bozulmaz. Hedef
  tarayıcılar (iPhone Safari, Android Chrome, masaüstü Chrome / Safari / Edge) bu modülü istemez. Kalan küçük durum: çıkış
  sesi için tarayıcı ajanın örnekleme hızında ses bağlamı açamazsa kitaplık aynı modülü yine ister; CSP uygulanırken o
  görüşme "bağlanılamadı" ile düşer.
- Permissions-Policy: mikrofon panelde `(self)` (değişmedi; `next.config.ts` › `PANEL_PERMISSIONS`), panel dışında kapalı.

Başka yönerge gevşemedi.

## Ekran (PEL-3)

Panel asistanının (Claude) sağ panosunda ikinci sekme: **"Sesli asistan"** (EL1 planı §3.6: birlikte, yerine değil). Claude
sohbeti, geçmişi ve testleri aynen; sekme değişince Claude sohbeti gizlenir ama durur. Sekmeler kitin bölümlü seçici görünümündedir (gri ray, seçili sekme beyaz hap; docs/TASARIM.md › `Segmented`),
rolleri sekme kalır (`tablist` / `tab` / `tabpanel`, ok tuşları ve Home / End).

**Kim görür** (`src/server/asistan-ses/gorunum.ts` › `sesliSekmeKarari`; panel düzeninde `assistant-gate.tsx`): oturum
ucunun kurallarıyla aynı yardımcılardan (`oturum.ts` › `oturumIzni`, bayrağı `asistanSesAyariOku`; `bayrak.ts` ›
`asistanRoluIzinli`, `oturumKapsami`): ortam değişkenleri ve ajan kimliği tam, Ayarlar'da asistan açık, kişi etkin,
**personel hiçbir koşulda**, rol ayarda izinli (deneme modunda yalnız yönetici) ve kapsam kurulabiliyor (deneme modunda deneme
şubesi seçili ve etkin). Değilse sekme hiç çizilmez. Sağ pano yöneticide ve 21 Aralık 2026'dan şubesi olan müdürde
(alt menünün ve masaüstünün asistan düğmesi; `ASISTAN_KAPALI=1` ikisini de gizler); müdürün panosunda sesli sekme yok,
yalnız yazılı asistan ([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.19): deneme kapalıyken izin verilen müdür için
sekme ayrı bir adımda gelir; oturum ucu onlara zaten açıktır. Deneme modunda sekmenin karşılamasında "Yalnız <deneme
şubesi> şubesinin verisine bakar" yazar.

**Yükleme**: sekme bileşeni (`src/components/panel/assistant/sesli-asistan.tsx`) yalnız sekme seçilince yüklenir
(`next/dynamic`); ElevenLabs'in tarayıcı kitaplığı (`@elevenlabs/client`, tam sürüm) yalnız görüşme başlarken
(`import("@elevenlabs/client")`). Sekme kapalıyken tarayıcıya ElevenLabs kodu gitmez.

**Sohbet**:

- Yazılı varsayılan: ilk soru gönderilince oturum ucuna `{ kanal: "yazili" }`; imzalı adresle yalnız metin kipinde
  (`textOnly`) bağlanılır, soru `sendUserMessage` ile gider, yanıt `onMessage` ile gelir.
- Bas-konuş yalnız mikrofon ayarı açıkken: "Sesli görüşmeyi başlat" (mikrofon simgesi) oturum ucuna `{ kanal: "sesli" }`
  ister; kanal **oturum yanıtındakidir** (mikrofon kapalıysa sunucu "yazili" döner, ekran "görüşme yazılı sürüyor" der).
  Sesli görüşme mikrofon kapalı başlar; "Basılı tutun ve konuşun" düğmesi basılıyken (fare, dokunma ya da klavyede Boşluk /
  Enter) mikrofon açılır, bırakınca kapanır. Açık yazılı görüşme varsa önce kapanır.
- Sesli görüşmeden önce mikrofon izni alınır (akış hemen bırakılır): izin yoksa oturum ucu çağrılmaz, günlük görüşme hakkı
  düşmez; ekranda "Mikrofon izni verilmedi…" (mikrofon yok ya da meşgulse ona göre) yazar. Bağlantı sırasında mikrofon
  hatası olursa da aynı metin; genel "bağlanılamadı" değil.
- Mikrofon ayarı açıkken kitaplık sekme açılınca önden yüklenir: iPhone Safari'nin ses kilidini açan dinleyicisi kitaplık
  yüklenince kurulur ve "Sesli başlat" dokunuşundan önce hazır olmalıdır (yoksa ilk ses duyulmayabilir). Sekme kapalıyken
  yine hiçbir şey yüklenmez.
- Sesli sekme kalkarsa (Ayarlar'dan kapatıldı, şube değişti, karar okunamadı) pano Claude sohbetine döner; boş kalmaz.
- Dinamik değişkenler oturum yanıtındaki `dinamikDegiskenler` aynen (`secret__oturum` dahil). Belirteç yalnız
  `Conversation.startSession`'a gider: ekranın durumuna, konsola ve tarayıcı deposuna yazılmaz; ham olay dinleyicileri
  (`onDebug`, `onIncomingEvent`, `onOutgoingEvent`) kullanılmaz (test kilitler; `src/lib/asistan-ses/istemci.ts`).
- Görüşme `enCokSureSn` (600) dolunca kapanır ("Görüşme süresi doldu"); kalan süre görünür. "Görüşmeyi bitir" düğmesi,
  pano kapanması ve sekmenin çizilmemesi de kapatır (mikrofon açık kalmaz).
- Hata metinleri sade Türkçe: 404 "Asistan şu an kapalı", 403 / 409 / 429 / 502'de sunucunun Türkçe metni (deneme şubesi
  seçilmemiş, günlük sınır, ses hizmeti yanıt vermedi…), ağ hatası "Bağlantı kurulamadı". Kitaplığın ham hata metni
  gösterilmez.
- Sunucu aracı çağrıldıkça sohbette küçük bir satır ("Gün sonu okundu"; `data-kart-id` araç çağrısının kimliği).
- Telefon (iPhone Safari, Android Chrome; tam ekran sayfa) ve masaüstü (400 × 560 pencere) düzeni Panel asistanıyla aynı;
  dokunulan düğmeler en az 44 px, yazı kutusu 16 px. Erişilebilirlik: sekmeler `tablist` (sol / sağ ok), gelen yanıt
  `aria-live`, düğmelerin etiketi, bas-konuş `aria-pressed`.

**İstemci araçları** (`src/lib/asistan-ses/istemci-araclari.ts`; tarayıcı işleri `sesli-dom.ts`). Tarayıcı güvenilmez
sayılır: bu üç araç yalnız gezinir, görünen alana yazar ve kart gösterir; hiçbiri kaydetmez, göndermez, onaylamaz, sunucuya
istek atmaz (iş araçları ayrı: "Sesle iş yapma"). Her aracın girdisi tarayıcıda zod'la doğrulanır; hata ajana kısa metin döner. Yaptıkları sohbette notla görünür.

| Araç | Ne yapar | Reddedilen |
|---|---|---|
| `sayfaAc({ yol })` | Panelin içindeki yolu Next yönlendiricisiyle açar (telefonda pano açık kalır) | `/panel` dışı her yol, dış adres, protokol, `//`, ters bölü, `..`, `/api`; rolün açamadığı ekran (`src/lib/roles.ts` › `openableHref`) |
| `formDoldur({ alan, deger })` | Sayfanın içeriğindeki (`main#icerik`) görünen ve **Kaydet (gönder) düğmeli bir formun içindeki** bir alana etiketi ya da adıyla yazar (yerel setter + `input` / `change` olayı: React'in kontrollü girdisi görür). **Kaydetmez**: sonuç "yazıldı (kaydedilmedi…)" ya da "alan bulunamadı" | Parola, gizli (hidden), dosya, onay kutusu ve seçenek düğmesi; adı / etiketi parola, PIN, kart, IBAN, kimlik no gibi olan alan; salt okunur ya da kapalı alan; **formun dışındaki ya da düğmesiz formdaki alan** (ör. değişince sunucu eylemiyle kendiliğinden kaydeden seçim kutusu: `change` olayı onu kaydederdi) ve `data-asistan-yazma="hayir"` işaretli alan / kapsayıcı; birden çok eşleşme (adaylar söylenir) |
| `kartiGoster({ kartId })` | `data-kart-id`'li kartı (Panel asistanının onay kartı, sesli asistanın araç satırı) kaydırıp kısa süre vurgular | Bilinmeyen ya da biçimsiz kimlik ("bulunamadı") |

### Dosya ekleme (belge okuma, PEL-3b)

EL1 planı §3.4 "Belge okuma". Sekmenin yazı kutusunun solunda ataş düğmesi ("Belge ekle"). **Yalnız yönetici** görür ve
kullanır; uç da denetler (müdür, muhasebeci ve personel 403; müdüre sekme açmak ayrı iş). Sekme
görünmüyorsa (ortam değişkenleri, `ELEVENLABS_API_KEY`, ajan kimliği ya da Ayarlar'da kapalı) dosya ekleme de yoktur; uç
aynı bayrakla 404 döner. Görüşme açık olsun olmasın çalışır; site gerekmez.

- **Okuma yeni bir yapay zekâ yolu değildir**: fotoğraf Panel asistanının fiş fotoğrafı gibi panelin kendi ucuyla yüklenip
  okunur (`POST /api/foto`, tür `fis`, `oku=1`; `readPhotoFor`, önce ucuz model). Tür, boyut, saatlik yükleme ve günlük
  okuma sınırları, tarama ekranı ve hata metinleri oradakinin aynısı (yükleme aşaması ve hatası sekmede aynen görünür).
  Okunan belge türleri o hattın fiş okumasınınkiler: **fiş, e-Arşiv fatura, fatura**. Z raporu (yazarkasa) kasa
  raporu formunda okunur; asistanda karşılığı bir onay kartı olmadığı için burada yoktur.
- **Önizleme** (`POST /api/asistan-ses/belge`, `{ islem: "onizle", fotoId, sube }`): fotoğraf Panel asistanının kuralıyla
  denetlenir (fiş türünde, yükleyeni bu kişi, bir kayda bağlanmamış, süresi işliyor; `chatReceipt`) ve son okuması
  yöneticinin kurallarıyla yeniden kurulur. Ekranda: belge türü, toplam, tarih, yer, ne alındı, kalem sayısı, KDV, fiş no,
  ödeme, önerilen kategori, kaydın şubesi ve okumanın denetimleri (**mevcut kayıtlarla karşılaştırma**: "zaten eklenmiş
  olabilir", kartla ödenmiş, KDV…). Tutar okunamadıysa ya da yanlışsa yazılabilir, kategori seçilebilir.
- **Kayıt yalnız mevcut onay kartıyla**: "Kasadan çıkan kartı hazırla" (nakit, bugünün kasasından; `kasadan_cikan_ekle`) ya
  da "Harcama kartı hazırla" (Aylık harcamalar gideri; `harcama_ekle`), ikisi de `fisFotografi` ile (`{ islem: "taslak" }`
  → `planOp`). Okunana göre biri önde (nakit ve bugünün fişi: kasadan çıkan). Kart Panel asistanının onay kartıdır
  (fişin tarihi, numarası ve KDV'si sunucunun okumasından; tutar okunandan farklıysa uyarı); kayıt **yalnız karttaki
  Onayla'da** yazılır, fotoğraf o anda kayda bağlanır. Uç iş kaydı yazmaz; yalnız mevcut onay kartının bekleyen plan
  satırını açar (`planOp`). Kategori "Seçilmedi" yapılırsa kart kategorisiz hazırlanır (kasadan çıkan Aylık harcamalar'a
  yazılmaz). Kartın süresi dolar, Vazgeç'e basılır ya da kart yapılamazsa önizlemenin düğmeleri geri gelir; aynı
  fotoğraftan yeni kart yeni okuma yapmaz (günlük okuma hakkı harcanmaz). Bağımlılıkları ajanın araç ucununkinden ayrı dosyada (`belge-varsayilan.ts`): ElevenLabs'in araçları onay kartına uzanmaz.
- **Şube**: ekranın şubesi (panelin seçicisi). Kart yalnız etkin fiziksel şubeye. "Tümü" seçiliyken panelin ortak kuralı
  (docs/SUBE.md › Yeni kaydın şubesi), Türk lirasıyla çalışan kasalarla: tek kasa varsa o (tek şubeli kurulumda seçici hiç
  çizilmez; başka para birimli şube sayılmaz); birden çoksa kart hazırlanmaz ("önce şubeyi seçin"), önizleme şubesiz
  görünür. Şube başka para biriminde çalışıyorsa önizleme de kart da yok, kapalı metin döner (docs/SUBE.md › Ekran dışı
  çıktılar). Deneme modunda kayıt yalnız deneme şubesine
  yazılır ve önizleme bunu söyler; ekranda başka bir şube seçiliyse kart hazırlanmaz ("deneme şubesini ya da Tümü'nü
  seçin"), deneme şubesi kasası olan etkin bir şube değilse ayrı ileti (Ayarlar › Asistan). Her şube kendi kasasına ve
  giderine yazar (Tuzla ve Marina ayrı denenir).
- **ElevenLabs'e yalnız özet metin**: görüşme açıksa ajana bağlam olarak (`sendContextualUpdate`) sabit kalıplı tek cümle
  gider: "belge okundu, önizleme ekranda, N kalem", "belge okunamadı" ya da "onay kartı hazırlandı" (`belgeOzeti`,
  `src/lib/asistan-ses/belge.ts`; değişken yalnız kalem sayısı). Dosya, görsel, okunan metin, yer adı, tutar ve tarih
  gitmez; görüşme kapalıyken hiçbir şey gönderilmez. Ajan ayrıntı sorulursa ekrandaki önizlemeye yönlendirir.
- Uç kişi başı dakikada 20 istek; yanıtlar `Cache-Control: no-store`. Testler `tests/asistan-ses-pel3b.test.ts`.
