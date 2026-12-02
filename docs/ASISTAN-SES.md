# Sesli ve yazılı asistan (ElevenLabs): araç sözleşmesi

Durum: 2 Aralık 2026, PEL-1 (çekirdek). **Kapalı bayrağın arkasında**: ortam değişkenleri tanımlı ve Ayarlar'da asistan açık
olmadıkça uçlar 404 döner. Ekran, oturum ucu, kurulum betiği ve Ayarlar › Asistan bölümü sonraki adımlarda (PEL-2, PEL-3).
Panel asistanı (Claude, [ASISTAN.md](ASISTAN.md)) ve Claude bağlantısı ([CLAUDE-BAGLANTISI.md](CLAUDE-BAGLANTISI.md)) bu
işten etkilenmez.

## Ne yapar

ElevenLabs ajanı konuşmayı ve sesi yürütür; rakamı ve yetkiyi panel tutar. Ajan bir soruyu yanıtlamak için panelin
**sunucu aracını** çağırır: panel kişiyi ve rolünü doğrular, mevcut okuyucuyla rakamı hesaplar, makine değeri ve okunacak
Türkçe biçimiyle döner. Bu adımdaki araçların hepsi **salt okur**; yazan, fiyat değiştiren, maaş ya da kişisel ücret
gösteren araç yoktur.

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
5. Rol izni (aşağıdaki matris; panelin yetenek tablosu, ayrı izin tablosu yok).
6. Hız sınırı: kişi ve araç başına dakikada 20 çağrı. Yanlış gizli değer IP başına sayılır (10 dakikada 30); sınırı aşan
   IP'nin yanlış gizli değerli isteği 403. Doğru gizli değer taşıyan istek IP engeline girmez: bütün meşru çağrılar
   ElevenLabs'in ortak çıkış adreslerinden gelir.
7. Gövde aracın şemasından geçer.
8. Şube kapsamı: müdür yalnız kendi şubesi; belirteçteki kapsam dışı şube (adı ya da kimliği) istenirse ret. Şube adı
   verilmezse araç belirteçteki şubeyle okur (panelin şube seçicisi bu kanalda yoktur). Tek şubelik okumada şube görünümü
   bütün alanlarda şube kipindedir (kişinin "firma" tercihi okumayı öteki şubelere açmaz). Bu kanalın araçlarında görünüm
   girdisi yoktur (verilirse şemadan ret; kapıda `gorunum: "firma"` ikinci kilit olarak da ret).

Ret nedeni sunucu günlüğüne kısa yazılır (gizli değer, belirteç ve gövde yazılmaz).

## Oturum belirteci

`<yük>.<imza>`; imza HMAC-SHA256, anahtar `AGENT_SESSION_SECRET` (araç gizli değerinden ayrı, ondan türetilmez). Yük:
biçim sürümü, kullanıcı kimliği, rol, oturum sürümü (parola değişince eski belirteç düşer), şube kapsamı ("hepsi" ya da şube
kimlikleri), kanal (sesli / yazılı), bitiş (en çok 2 saat) ve rastgele değer. Biçimsiz, imzası bozuk, başka anahtarla
imzalı ya da süresi geçmiş belirteç reddedilir. Belirteci üreten uç (`/api/asistan-ses/oturum`) PEL-2'de.

## Rol matrisi

| Araç | Yetenek | Yönetici | Müdür | Muhasebeci | Personel |
|---|---|---|---|---|---|
| `bugun_ozeti` | rapor.sube | evet | kendi şubesi | hayır | hayır |
| `bekleyen_isler` | onay | evet | kendi şubesi | hayır | hayır |
| `gunluk_satislar`, `gun_sonu`, `kasa_raporlari` | kasa.rakam | evet | kendi şubesi | evet | hayır |
| `menu_durumu`, `vardiya`, `stok_tahmini` | isletme.yonet | evet | kendi şubesi | hayır | hayır |
| `ay_ozeti`, `ara` | muhasebe.oku | evet | hayır | evet | hayır |
| `urun_karliligi`, `zam_etkisi`, `asilpos_durumu` | yonetim | evet | hayır | hayır | hayır |
| `odemeler`, `tedarikci_ozeti` (nakit planı dahil) | — | araç yok | araç yok | araç yok | araç yok |
| Maaş, kişisel ücret, PIN, fiyat yazma, her yazma aracı | — | araç yok | araç yok | araç yok | araç yok |

**İlk sürüm dar** (plan §3.6; sahibin "ilk sürümde az araç" kararı 4): bu kanalda 13 araç var (`bugun_ozeti`,
`gunluk_satislar`, `gun_sonu`, `kasa_raporlari`, `asilpos_durumu`, `menu_durumu`, `vardiya`, `stok_tahmini`,
`bekleyen_isler`, `ay_ozeti`, `ara`, `urun_karliligi`, `zam_etkisi`). Ödeme listesi, nakit planı ve tedarikçi ayrıntısı
(`odemeler`, `tedarikci_ozeti`) Claude Panel asistanında, Claude bağlantısında ve ekranda kalır; bu kanalda çağrılırsa 404,
ElevenLabs tanımında yoktur (`PANELDE_KALAN`, `src/server/asistan-ses/matris.ts`). Bu kanalın araçlarında görünüm (şube /
firma) girdisi yoktur.

Muhasebeci Bugün ekranını açamadığı için `bugun_ozeti` ona kapalıdır. Bu kanalda `bekleyen_isler` zilin satırlarını
okuyamaz (zil panel oturumuna bağlı); yalnız kişinin geciken ve bugünkü hatırlatıcılarının sayısı ve saati gelir.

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
ve panel asistanının çıktısı aynen kalır.

**Araç düzeyinde dar çıktı** (`SES_DAR_CIKTI`, `sesAyOzeti`, `sesYilOzeti`, `sesGunOlgulari`): aşağıdaki tabloda. Gün sonu
ve bekleyen işler aracın çıktısından sonra uçta, ay ve yıl özeti aracın içinde (`sesKanali`), Bugün okurken daraltılır.

**Ortak süzgeç** (yanıt biçimleyici, `sesVerisi`; tek yer, alan adına göre, bütün araçlar; araç düzeyindekinin ikinci
kilidi):

- Kullanıcının yazdığı serbest metin alanları düşer: panelin okuma araçlarının gerçekten döndürdüğü `not`, `notlar`,
  `aciklama` / `açıklama` (`SERBEST_METIN_ALANLARI`; ölü ad yok, testle kilitli) ve hatırlatıcının başlığı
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

**Açıklamalar**: çıktısı daraltılan araçların (`gun_sonu`, `ay_ozeti`, `bekleyen_isler`) ElevenLabs tanımındaki açıklaması
bu kanala özeldir (`src/server/asistan-ses/araclar.ts` › `SES_ACIKLAMALARI`): ajan bu kanalda olmayan alanı (olması
gereken ve sayılan nakit, gider kırılımı, hatırlatıcı başlığı) istemez. Panel asistanının ve Claude bağlantısının
açıklaması değişmez.

Bilinen sınırlar:

- Toplam gider maaşı içerir (kırılım yok); tek personelli şubede bile kalem ayrılmaz.
- Kasada eksik ya da fazla tutarı (`kasaFarki`) gider; avans kayda geçmeden kasadan alındıysa fark onu yansıtabilir.
  Kasadan çıkan, açılış, çekmecedeki nakit ve teslim tutarı yalnız panelde Kasa ekranında ve Panel asistanında.
- Hatırlatıcıların ve zilin satırları bu kanalda okunmaz: kişi kaç hatırlatıcısı olduğunu ve saatini duyar, başlığı
  panelde Bugün ekranındadır.
- Ödeme ve tedarikçi soruları için ajan kullanıcıyı panele ya da Panel asistanına yönlendirir.
- Süzgeç alan adına göredir: yeni bir araç ya da alan bu kanala eklenirken adı `SERBEST_METIN_ALANLARI` /
  `KASA_CIKIS_ALANLARI`'na ya da `SES_DAR_CIKTI`'ya yazılır (ölü ad testi yalnız var olanları kilitler).

## İşlem geçmişi

Her başarılı okuma Ayarlar › İşlem geçmişi'ne kısa bir satır yazar: "Asistan okuması", araç ve dönem; kişi "Asistan (adına:
<kişi>)", kanal "sesli" ya da "yazılı" (`activity_log.via`: `asistan-sesli`, `asistan-yazili`; metin sütunu, göç yok).
Panel asistanının eski değeri `asistan` aynen "(asistan aracılığıyla)" görünür.

## ElevenLabs tanımı

Araç listesi tek kaynaktır: uç ve ElevenLabs tanımı aynı listeden ve aynı şemadan gelir. Tanımı üreten betik ağa çıkmaz,
yalnız JSON yazar:

```
npx tsx scripts/elevenlabs-araclar.ts --kok https://<panelin adresi> [--gizli-kimlik <ElevenLabs gizli değer kimliği>] [--cikti araclar.json]
```

Kök verilmezse `ASISTAN_SES_KOKU`, o da yoksa `APP_URL`. Gizli değer kimliği verilmezse yer tutucu yazılır; ajanı kuran
betik PEL-2'de.

## Ortam değişkenleri (adlar; değerler hiçbir dosyada yok)

| Ad | Ne için |
|---|---|
| `AGENT_TOOL_SECRET` | Araç çağrısının gizli değeri (`X-Agent-Secret`) |
| `AGENT_SESSION_SECRET` | Oturum belirtecinin imza anahtarı |
| `ELEVENLABS_API_KEY` | ElevenLabs hesabı (bu adımda yalnız bayrak; oturum ucu PEL-2'de kullanır) |
| `ASISTAN_SES_KOKU`, `ELEVENLABS_ARAC_GIZLI_KIMLIGI` | Yalnız tanım betiği (isteğe bağlı) |

Üçünden biri yoksa özellik kapalıdır; site yokken de çalışır (siteye araç yok).
