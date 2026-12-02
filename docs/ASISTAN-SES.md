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
   bütün alanlarda şube kipindedir (kişinin "firma" tercihi okumayı öteki şubelere açmaz); `gorunum: "firma"` ret.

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
| `ay_ozeti`, `tedarikci_ozeti`, `odemeler`, `ara` | muhasebe.oku | evet | hayır | evet | hayır |
| `urun_karliligi`, `zam_etkisi`, `asilpos_durumu` | yonetim | evet | hayır | hayır | hayır |
| Maaş, kişisel ücret, PIN, fiyat yazma, her yazma aracı | — | araç yok | araç yok | araç yok | araç yok |

Muhasebeci Bugün ekranını açamadığı için `bugun_ozeti` ona kapalıdır. Bu kanalda `bekleyen_isler` zilin satırlarını
okuyamaz (zil panel oturumuna bağlı); yalnız kişinin geciken ve bugünkü hatırlatıcılarının sayısı ve saati gelir.

## Veri ve gizlilik

- Araç sonuçlarındaki serbest metin (ürün adı, not, fatura metni) veridir: uzunluk sınırı ve bilinen istem enjeksiyonu
  kalıplarının kırpılması ("[kırpıldı]").
- Ücret, maaş, PIN, telefon, e-posta, kimlik ve banka numarası alanları yanıttan atılır (araçlar zaten döndürmez).
- Kişi başı ücret hiç gitmez: aşağıdaki "Kişisel ücret" izin listesi.
- Belirsiz ad eşleşmesinde yanıtta `adaylar` vardır; ajan kullanıcıya hangisi olduğunu sorar.

### Kişisel ücret

Sahibin kararı (EL1 planı §12 karar 3 ve 6; plan §3.6): kişi başı ücret verisi ElevenLabs'e ve LLM'ine **gitmez**. Sahip
maaşları zaten biliyor; korunan şey bu verinin üçüncü tarafa çıkmasıdır, ayrıntılı mali analiz Claude Panel asistanında
kalır. Sözcük ve ad avı (yasak listesi) yerine bu kanal **izin listesiyle** okur: yalnız işletme gideri olduğu açık olan
kalem adı ve tutarıyla görünür, gerisi yalnız sayıdır. Kural yalnız bu kanalda geçerlidir (`src/lib/kisisel-ucret.ts`;
araç bağlamında `sesKanali`); Claude bağlantısının (MCP) ve panel asistanının çıktısı aynen kalır, Ödemeler ekranındaki tür
ve ikon kuralı (`reminderCategory`) değişmez.

**Ödeme kalemi** (Ödemeler listesi ve Bugün'ün Ödemeler satırı) adı ve tutarıyla yalnız şu durumda görünür:

1. Paraşüt'ten gelen (`invoices.source = parasut`), tedarikçi kartı olan bir faturaysa (kalan borcu) ve tedarikçi adı bir
   personelin **tam** adı değilse (ad ve soyad birlikte; sıra, noktalama ve büyük / küçük harf serbest: "Ali Yıldız",
   "YILDIZ ALİ"; üç parçalı adda ad + soyad da). Soyad tek başına ("Kaya Un Değirmeni") ya da şirket adının parçası olan tam
   ad ("Mehmet Kaya Gıda Ltd") gizlemez. Personel tablosunun bütün şubeleri, etkin ve pasif okunur.
2. Bir hatırlatıcıysa ve şu üç koşul **birlikte** sağlanıyorsa (hatırlatıcının veritabanındaki kaydıyla):
   1. **kayıtlı türü** (`reminders.kind`) tam olarak Kira, Fatura ya da Abonelik (Abonelik bugün ayrı bir tür değil; hazır
      "Abonelik" şablonu Tür=Fatura yazar);
   2. **ham başlıkta** ("Tümü"de eklenen " · Şube" etiketi olmadan) ve **notta** bir personelin tam adı (ad + soyad birlikte,
      sıra ve araya giren sözcük serbest: "Elektrik Mehmet Kaya", "Kaya telefonu Mehmet") geçmiyor;
   3. ham başlıkta maaş kökü (maaş, bordro, avans) yok.

   Ekranın başlık sezgisi (`reminderCategory`) bu kararda **hiç kullanılmaz**: Tür=Ödeme "Elektrik", Tür=Diğer "İnternet
   aboneliği", Tür=Ödeme "Aidat" de, başlıktan kira, su, telefon ya da internet çıkan "Kiraz haftalığı", "Su yevmiye",
   "Ayşe telefon parası", "Garson haftalığı · Kirazlı" de yalnız sayıdır. Görünür: Tür=Kira "Dükkan kirası" (Tümü'de
   "Dükkan kirası · Kirazlı" da), Tür=Fatura "Elektrik", şablondan "Spotify"; gizli: Tür=Fatura "Elektrik Mehmet Kaya",
   Tür=Fatura "Telefon avansı", Tür=Kira "Kira avansı".

Başka her şey **adsız, tutarsız ve vadesiz yalnız sayıdır** ("N kalem bu kanalda gösterilmez (panelde görünür)"): Tür=Maaş,
Vergi / SGK, Ödeme ve Diğer hatırlatıcılar (başlığı ne olursa olsun), faturasız (cari) borç, elle girilen fatura, kartsız
fatura. Gizlenenlerin toplamı hiçbir alanda verilmez; görünen toplamlar yalnız görünen kalemlerden. Sigorta, kredi taksiti
gibi işletme giderleri Tür=Fatura ile girilirse görünür.

| Araç | Bu kanalda |
| --- | --- |
| `odemeler` | Liste ve `ozet` toplamları yalnız görünen kalemlerden; `gizliKalem.adet` ve `gizliKalem.not` gizlenenlerin sayısı (liste, işletme geneli ve şubesi seçilmemiş faturalar birlikte). `isletmeGeneli` yalnız görünenleri sayar; `nakitPlaniIsletmeGeneli` verilmez. `nakitPlani: true` iken yalnız haftalık `netTutar`, `haftaSonuBakiye` ve `eksiHaftaVar`; notlar, en sıkışık gün ve kalem adları yok. |
| `bugun_ozeti` | Ödemeler satırı yalnız görünen kalemlerle kurulur; gizlenenler satırın sonunda "N kalem bu kanalda gösterilmez (panelde görünür)." |
| `bekleyen_isler` | Kişinin geciken ve bugünkü hatırlatıcıları yalnız sayı ve saat (`hatirlaticilarim.adet`, `gecikmis`, `bugun`, `saatler`); başlık yok. Zilin satırları (bu kanalda okunmaz) yalnız başlık başlık sayı. |
| `tedarikci_ozeti` | Yalnız Paraşüt faturası olan ve adlarından hiçbiri personelin tam adı olmayan tedarikçiler, yalnız Paraşüt faturalarıyla (ad ve fatura toplamları); faturasız borç, hesaptaki ödeme ve ödeme kayıtları verilmez, `isletmeGeneli` yok. Öteki tedarikçiler (cari-only kartlar, yalnız elle girilen faturası olanlar, tam adlılar) `gizliKalem.adet` ile; adla sorulursa bulunamaz. |
| `ay_ozeti` | Yalnız `ciroKdvHaric`, `malMaliyeti`, `malMaliyetiOraniYuzde`, `toplamGider`, `kar`, `karMarjiYuzde`; süren ayda tek sayı `aySonuTahminiKar`. Personel, kira, genel, faturalar ve komisyon kırılımı, "Giderler =" ve öteki hesap satırları, reçeteye göre kâr, başabaş, tahmin notları, "Ayın kalan sabit gideri" ve "Tahmin edilen kalemler" hiç verilmez (personel sayısından bağımsız). Yıl özeti (`yil`) zaten yalnız ay ay ciro, gider ve kâr verir. |

Bilinen sınırlar:

- Tür=Kira ya da Tür=Fatura seçilmiş hatırlatıcı, başlığında ve notunda personelin tam adı ya da maaş kökü yoksa görünür;
  türü yanlış seçip yalnız ad ("Ayşe") ya da takma ad yazmak kalemi açar.
- Nakit planının haftalık neti ve toplam gider maaşı içerir (kalem adı ve kırılım yok).
- Görünen Paraşüt faturasının kategorisine bakılmaz.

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
