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
okuyamaz (zil panel oturumuna bağlı); yalnız kişinin geciken ve bugünkü hatırlatıcıları gelir.

## Veri ve gizlilik

- Araç sonuçlarındaki serbest metin (ürün adı, not, fatura metni) veridir: uzunluk sınırı ve bilinen istem enjeksiyonu
  kalıplarının kırpılması ("[kırpıldı]").
- Ücret, maaş, PIN, telefon, e-posta, kimlik ve banka numarası alanları yanıttan atılır (araçlar zaten döndürmez).
- Maaş ve kişisel ücret hiç gitmez: aşağıdaki "Kişisel ücret" kuralı.
- Belirsiz ad eşleşmesinde yanıtta `adaylar` vardır; ajan kullanıcıya hangisi olduğunu sorar.

### Kişisel ücret

Sahibin kararı (EL1 planı §12 karar 3 ve 6): maaş ve kişisel ücret ElevenLabs'e ve LLM'ine **hiç** gitmez; işletme
faturaları da gereksiz gizlenip yanlış etiketlenmez. Kural yalnız bu kanalda geçerlidir (`src/lib/kisisel-ucret.ts`; araç
bağlamında `maasGizli`); Claude bağlantısının (MCP) ve panel asistanının çıktısı aynen kalır, Ödemeler ekranındaki tür ve
ikon kuralı (`reminderCategory`) değişmez (kural onu okur, ondan geniştir).

**Hatırlatıcı** (Ödemeler'in ve kişinin hatırlatıcıları) kişisel ücret sayılır, eğer:

- türü Maaş ya da ekrandaki kategorisi maaş ise, başlığı ne olursa olsun ("Barista", "Kasiyer", "Stajyer Elif"); ya da
- başlığında ya da notunda personelin (Personel tablosu, etkin ve pasif, bütün şubeler) adı ya da soyadı geçiyorsa (en az
  3 harf, tam sözcük, kesme işareti sınır: "Mehmet'e 3.000 ₺" evet, "Alize su" hayır); ya da
- başlığında ya da notunda şu sözcüklerden biri geçiyorsa (sözcük başında, ekleriyle; Türkçe büyük / küçük harf ve şapkasız
  yazımlar dahil: "MAAŞ", "maas", "Ücreti"): maaş, bordro, avans, ücret, yevmiye, ikramiye, prim, harçlık, mesai,
  tazminat, personel, elden, bahşiş, hakediş, harcırah, yol parası, stajyer.

**SGK hatırlatıcısı** (ekrandaki kategorisi SGK ya da başlıkta SGK): tutarı bu kanalda her zaman gizlidir, adı kalır;
toplamlardan çıkar ve gizli sayısına girer. SGK hatırlatıcısında "prim" ve "personel" sözcükleri kişisel ücret saymaz
("SGK primi"); maaş sözcüğü, kişi adı ya da Tür=Maaş saydırır ("Ahmet maaş + SGK" kişisel ücret).

**Fatura ve faturasız borç** (başlık tedarikçinin adıdır, şirket adı) YALNIZ şu durumda kişisel ücrettir: tedarikçi adı
bir personelin tam adı ise (ad ve soyad birlikte, sıra, noktalama ve büyük / küçük harf serbest: "Ali Yıldız", "YILDIZ
ALİ"; üç parçalı adda ad + soyad da) ya da başlıkta veya kalemde maaş, bordro, avans geçiyorsa. Soyad tek başına ("Kaya Un
Değirmeni", "Demir Hırdavat"), tam adın şirket adının parçası olması ("Mehmet Kaya Gıda Ltd") ve "ücret" / "prim" ("Kargo
ücreti", "Prim Gıda", "POS hizmet ücreti", "Muhtasar (ücret stopajı)") faturayı gizlemez.

Bütün şubelerin personeli okunur (kapsamdakinden geniş): şube görünümünde işletme geneli kalemler de listelenir ve öteki
şubenin kişisinin adını taşıyabilir. Gizlenen kalemin etiketi ne olduğunu söylemez ("Bu kanalda gösterilmeyen kalem";
"Personel ödemesi" denmez).

| Araç | Bu kanalda |
| --- | --- |
| `odemeler` | Kişisel ücret ve SGK kalemleri listeye ve özet toplamlarına girmez; yalnız sayısı `gizliKalem.adet` ile, SGK'nın adı ve vadesi `gizliKalem.sgk`'de (tutarsız). Şube görünümünün `isletmeGeneli` bölümünde de: faturasız borç (`faturasizBorc`) ve şubesi seçilmemiş faturalar (`subesiSecilmemisFatura`) gizlenen kalemi saymaz ve toplamaz (sayısı `gizliKalem`'e girer). `nakitPlani: true` iken maaş ve SGK notları tutarsız ("Maaşlar tahmine dahil; tutar bu kanalda verilmez"; tahmine katılmıyorsa o not aynen); "Dahil değil" notunda hatırlatıcı kuralına uyan yıllık gider adı "gösterilmeyen kalem"; mal tahmininden düşülen ve fatura kuralına uyan borç nottan çıkar. Haftalık toplamlar kişi başı değildir, kalır. |
| `bugun_ozeti` | Ödemeler satırında kişisel ücret kalemi adsız ve tutarsız "gösterilmeyen ödeme", SGK "SGK ödemesi" (tutarsız); tutarları satırın toplamına girmez. |
| `bekleyen_isler` | Kişinin hatırlatıcısı kişisel ücretse başlığı "Bu kanalda gösterilmeyen kalem" (hatırlatıcının tutarı yoktur; SGK başlığı kalır). |
| `tedarikci_ozeti` | Adı personelin tam adı olan (ya da maaş, bordro, avans içeren) tedarikçi listeye, toplamlara ve `isletmeGeneli`'ne girmez; yalnız sayısı `gizliKalem` ile. Adla sorulursa bulunamaz. |
| `ay_ozeti` | Kapsamdaki tam zamanlı personel o ay 0 ya da 1 ise personel, kira ve genel giderler tek kovada verilir: `gerceklesen.isletmeGiderleri` (personel dahil), ayrı `personel`, `kira`, `genel` alanı yok; "Giderler =" satırı da tek kovayla ("işletme giderleri (personel, kira ve genel)"); `personelNotu`. Öteki gider kalemleri toplamdan çıkarılınca personel kalmaz. 2 ve üstünde aynen (kişi başı değil). |

Bilinen sınırlar:

- Tek kişide kira ve genel gider o ay sıfırsa tek kova personel tutarına eşittir (ayrıca bölünecek bir şey yok).
- Ücret sözcükleri sözcük başından eşleşir: "Primus servis", "Personel yemeği", "Kasko primi" ve "Muhtasar (ücret stopajı)"
  hatırlatıcı olarak gizlenir (fatura ve faturasız borç olarak görünür). Fazladan gizlenen kalem yalnız bu kanaldan düşer.
- Nakit planının haftalık rakamları ve `isletmeGeneli.nakitPlaniIsletmeGeneli` toplamı maaş ve gizlenen kalemleri içerir
  (kalem adı ve tutarı ayrıca yok); `tedarikci_ozeti`'nde görünen bir tedarikçinin faturasının kategorisine bakılmaz.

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
