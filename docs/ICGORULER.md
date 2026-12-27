# İçgörüler

Kart: **İçgörüler** (Genel bakış'ta "Dikkat edilmesi gerekenler"in üstünde; Bugün'de yöneticinin sağ sütununda kısa hâli).
"Son günlerde dikkat edilecek ne var?" sorusunun cevabı: kasa rakamlarından ve hesap motorundan **kurallarla** çıkan kısa
notlar. **Yapay zekâ kullanılmaz, dış servis çağrılmaz, maliyeti sıfırdır** (AI1 Katman 1; yapay zekâlı sabah özeti Katman 2'dir,
ayrı iştir). Yalnız yönetici görür (tutar taşır). Kenara bir şey yazmaz: yalnız okur.

Dosyalar: `src/lib/calc/icgoruler.ts` (saf hesap ve eşikler), `src/server/data/icgoruler.ts` (yükleyici),
`src/app/panel/icgoruler-card.tsx` (kart), `src/lib/calc/gider-artisi.ts` (harcama artışının olgusu),
`src/lib/site-menu/sik-tukenen.ts` (sık tükenen ürünün), `src/lib/karaoke/bos-saat.ts` (karaokenin boş saatlerinin). Test:
`tests/icgoruler.test.ts`, `tests/icgoruler-yeni-turler.test.ts`, `tests/icgoruler-db.test.ts`.

## Her içgörü

Kısa **başlık**, **rakam**, **neden** (hesap tek cümle), **nereye bak** bağlantısı ve **önem** (Önemli, Dikkat, Bilgi). İyi haber
(ciro ya da fiş artışı) hep en düşük önemde ve sırada sonda. Veri yoksa içgörü **sessizce çıkmaz**: sıfır uydurulmaz, "veri yok"
gürültüsü yapılmaz. Metne **kişi adı ve maaş girmez**; personel yalnız cironun yüzdesi olarak anılır, bir kişiyle ya da ücretle
ilgili harcama kategorisi hiç yazılmaz (aşağıda).

Kartta en önemli **5** içgörü görünür, kalanı "Tümü (N not daha)" ile açılır; Bugün'de en önemli **3**, başlık ve rakamıyla
(neden ve bağlantı satırı olmadan), altında "Genel bakış'ta" bağlantısı. Kart seçili aydan bağımsızdır (bugünün tarihine bakar).

## Şube şube

Kapsam şube seçicisine uyar (`currentBranchScope`): tek şube seçiliyse yalnız o şube, **"Tümü"de her etkin fiziksel şube ayrı
hesaplanır** (Tuzla'nın rakamı Marina'nınkine, Marina'nın zayisi Tuzla'nın cirosuna karışmaz) ve başlıkta şube adı önek olur
("Tuzla: …"). Online kanal seçiliyken kasa olmadığından kart çizilmez. Başka para birimiyle çalışan şube (Kenya, KES;
0.90.0) seçiliyken Genel bakış'ın kartı kasa içgörülerini ve harcama artışını, şubenin para biriminde yazar ("KES'ten"); hesap motorunun
öbür içgörüleri (maliyet, zam), işletmenin nakit uyarısı ve o şubede kapalı ekrana götüren notlar (ör. ikram, Zayi henüz Türk lirasıyla;
İşlem geçmişi, Karaoke) çıkmaz. Mağazada (perakende) sık tükenen ürün ve karaoke notu yoktur: Tükenenler kartı ve karaoke kafenindir.
Sitesiz işletmede de çalışır: hiçbir içgörü siteye ya da `siteBagli`'ya dayanmaz (kasa raporları, hesap motoru ve panelin kendi
kayıtları).

Reçete ve hammadde şubeler arasında ortaktır: **ürün maliyeti içgörüleri** (maliyet oranı artışı, marjı düşen ürün) iki şubede de
aynı çıkarsa tek içgörü olur ("Tüm şubeler: …"); şubenin kendi fiyatıyla farklı çıkıyorsa her şubenin kendisi kalır.

**Nakit uyarısı** şubenin değil işletmenindir (bakiye tektir): birden çok şube varken başlığı "İşletme geneli: …" diye başlar.

**Bağlantının açtığı ekran notun rakamını gösterir.** Sık tükenen ürünün bağlantısı aramayı ve sayılan 28 günü de taşır
(`?ara=…&bas=…&bit=…`): İşlem geçmişi "Daha eski kayıtlar" görünümüyle, o ürünün "Tükendi" işaretleriyle açılır
([AYARLAR.md](AYARLAR.md) § 11). Arama sözcüğün içine de baktığı için liste notun gün sayısından uzun olabilir: adı başka
ürünün adında geçen ürün ("Latte" ve "Iced Latte") ve kapalı işaretli gün (notta sayılmaz) listede görünür. "Tümü"nden açılan harcama artışı ve sık tükenen ürün bağlantısı şubeyi de
taşır (`?sube=`), Gelir-gider ve İşlem geçmişi o şubeyle açılır; seçili şube de o olur. İki istisna: şube seçicisi çizilmeyen
işletmede (tek etkin şube) harcama artışı "Tümü"nün tablosundan hesaplanır ve bağlantı şube taşımaz (kişi "Tümü"ye dönemezdi);
"Tümü" seçiliyken yapılmış, şubesi olmayan "Tükendi" işaretleri sayıldıysa bağlantı yine şubesizdir (o kayıtlar yalnız "Tümü"de
görünür).

## İçgörüler ve eşikler

Bütün eşikler `ICGORU_ESIK`'tedir (başka yerde sayı yazılmaz); sıra `ONEM_SIRASI`, `TUR_SIRASI` ve `icgoruSirala`'dadır. Oranlar
yüzde. "Dikkat" = orta, "Önemli" = yüksek.

| İçgörü | Ne söyler | Kaynak ve hesap | Dikkat | Önemli | Veri yoksa |
|---|---|---|---|---|---|
| **Ciro, bu hafta ↔ geçen hafta** | "bu haftanın cirosu geçen haftaya göre %14 düştü" | Kasa satırlarının günlük cirosu ([KIYAS.md](KIYAS.md) kuralı: KDV dahil, ödenmez ve ikram hariç, benzerle benzer). Pencere: haftanın en az 3 günü geçtiyse pazartesiden gösterilen güne, değilse son 7 gün; geçen haftanın aynı günleriyle | düşüş ≥ %10 | düşüş ≥ %20 | İki tarafta da en az 3 açık gün bilinmiyorsa çıkmaz; bilinmeyen gün sıfır sayılmaz |
| **Ciro, geçen yılın aynı günleri** | "…geçen yılın aynı günlerine göre %50 düştü" | Aynı pencere, 364 gün (52 hafta) önceki günlerle | düşüş ≥ %15 | düşüş ≥ %30 | Geçen yıl verisi ya da şube yoksa (açılmamış) çıkmaz |
| **Fiş sayısı ve ortalama fiş** | "fiş sayısı %18 azaldı" / "ortalama fiş %12 düştü" | Aynı haftalık pencere; fiş sayısı kasa raporundan, AsilPOS gün sonundan; ortalama fiş = ciro ÷ fiş | fiş sayısı düşüşü ≥ %12 ya da ortalama fiş düşüşü ≥ %10 | fiş sayısı ≥ %20 ya da ortalama fiş ≥ %20 | Fiş girilmemişse çıkmaz (satış varken 0 fiş "bilinmiyor" sayılır) |
| **Ödenmez ve ikram oranı** | "ödenmez ve ikram oranı %4,2" | Son 14 günün kasa raporlarındaki ödenmez / ikram ÷ (ciro + ödenmez / ikram) | ≥ %3 | ≥ %6 | Tutarı girilmiş en az 5 gün yoksa çıkmaz; tutarı boş gün orana girmez |
| **Kasa farkı eğilimi** | "kasa 4 gün üst üste eksik çıktı" | Kasa raporlarında sayılan nakit olması gerekenden eksik (1 ₺'den fazla), son rapordan geriye art arda; rapor girilmeyen gün seriyi bozmaz, sıfır ya da fazla gün keser | art arda 3 gün | art arda 5 gün | Son rapor 7 günden eskiyse çıkmaz |
| **Zayi (fire) maliyeti** | "zayi maliyeti ciroya oranla %2,3" | Değerlendirilen ayın kayıtlı zayi malzeme maliyeti ÷ KDV hariç ciro (ay özeti: Zayi & ikram) | ≥ %1,5 | ≥ %3 | Ciro girilmemişse ya da zayi yoksa çıkmaz |
| **Personel gideri / ciro** | "personel gideri ciroya oranla %34" | Gelir-gider'in personel bölümü ÷ KDV hariç ciro (İşçilik / ciro raporundaki ayın oranı). **Yalnız oran; tutar, ad ve maaş yok** | hedef üstü: > %30 | ≥ %38 | Ciro ya da personel gideri yoksa çıkmaz |
| **Ürün maliyet oranı artışı** | "3 ürünün maliyet oranı arttı" | Son 30 günde hammadde zammı olan ürünlerin maliyet oranı, zamdan önceki hesapla (Ürünler › zamlar ile aynı kaynak); "Şimdilik böyle kalsın" denenler girmez | 3 puandan fazla artış (1 ürün: bilgi; 5 puan ya da 3 ürün: dikkat) | 8 puan ya da 5 ürün | Zam yoksa çıkmaz |
| **Marjı düşen ürün** | "2 ürünün kâr marjı hedefin altına indi" | Aynı kaynak: zamdan önce "İyi" olup şimdi "Dikkat" ya da "Düşük kâr" olanlar | "Dikkat"e inen | "Düşük kâr"a inen | Yoksa çıkmaz |
| **Nakit uyarısı** | "23 Aralık'ta para yetmeyebilir" | [Nakit planı](NAKIT-PLANI.md) kartının planındaki ilk eksi gün, o günün tahmini bakiyesi ve son girilen bakiye; ayrı hesap yok. O günün gider adları yazılmaz (maaş, kişi) | ilk eksi gün 14 gün içinde | 7 günden yakın | Bakiye girilmemiş ya da 7 günden eski, satış tahmini kurulamamış ya da satışlar plandan çıkarılmışsa çıkmaz; şubenin nakit akışında bakiye olmadığından çıkmaz |
| **Harcama artışı** | "“Reklam” harcaması önceki 3 ayın ortalamasının şimdiden %62 üstünde" | Gelir-gider'in o kategori hücresi, değerlendirilen ay ↔ önceki 3 ayın ortalaması. Şube başına en çok artan (tutarca) tek kategori; tutar üç ayın en yükseğinden de en az %20 fazla olmalı (bir ay düşük kalınca ortalama yanıltır). Şubenin işletme geneli kayıtları sayılmaz (neden söyler) | artış ≥ %30 ve ortalama aylık cironun ≥ %0,5'i | artış ≥ %60 ve cironun ≥ %1'i | Üç ayın birinde kategori ya da ciro boşsa, şube ilk kıyas ayından sonra açıldıysa, kıyaslanan bir ayda 7'den çok kapalı gün varsa çıkmaz |
| **Sık tükenen ürün** | "Tiramisu son 4 haftada 4 ayrı gün Tükendi yapıldı" | İşlem geçmişi'nin "Tükendi" kayıtları (Bugün › Tükenenler kartı), son 28 günde ayrı gün sayısı (ekranın takvim günü: gece yarısı döner, 05:00'te değil); şube başına en sık tükenen tek ürün. Kasada (AsilPOS) ve sitede yapılan kapatmanın panelde günlüğü yok (neden söyler) | 3 ayrı gün | 6 ayrı gün | 3 günden azsa çıkmaz; kapalı işaretli gün sayılmaz. "Tümü" seçiliyken yapılan işaret şubesizdir: tek kafe varsa onun, birden çok kafede hiçbirinin sayılmaz (neden söyler) |
| **Karaokenin boş saatleri** | "karaoke Pazartesi–Perşembe 12–16 arası %8 dolu" | [Doluluk](KARAOKE.md) ekranının "Son 4 hafta" hesabı ve en boş bloğu, ekrandaki yazılışıyla. Hep **Bilgi** (kötü haber değil, fırsat) | yok | yok | Ekranın öne çıkanlarına yetecek oturum yoksa, dört haftanın birinde hiç oturum yoksa, oda genelde %25'ten boşsa, en boş blok %25'ten doluysa ya da o günlerde kapalı işaretli gün varsa çıkmaz |

### Harcama artışında kişi ve ücret

Kategorinin adını kişi yazar: "Selin'e ödenen" diye bir kategori, tutarıyla birlikte o kişinin
ücretini söylerdi. Bu yüzden personel bölümündeki kategoriler, adında ücret sözcüğü ya da görev adı geçenler (maaş, ücret, avans, prim, yevmiye,
haftalık, wage…; müdür, şef, usta, komi…) ve bütün şubelerin personelinden ya da panel hesaplarından (ayrılanlar dahil) birinin adını ya da soyadını taşıyanlar
içgörüye girmez; sıradaki kategoriye bakılır. Ad cümledeki ekiyle de tanınır ("Ali'ye", "Aliye", "Mehmede", "Burağın", "Alibey"); adla
başlayan başka sözcük elenmez (Temiz adlı kişi varken "Temizlik", Ulaş varken "Ulaşım" yazılır). Kuşkulu ad da elenir ("Banka ücreti"
gibi masum bir kategori de susar; Su adlı kişi varken "Su" da). Kişi adları okunamazsa harcama artışı hiç çıkmaz.

**Yabancı ülkedeki şubede** Maaşlar ekranı kapalıdır, ücret Aylık harcamalar'a yazılır ve kişinin adı panelde yoktur: orada yalnız
panelin kendi açtığı kategorilere (Bakım & onarım, Temizlik & sarf malzemesi, Diğer fatura dışı) bakılır, kişinin açtığı ya da adını
değiştirdiği kategori hiç yazılmaz.

Türkiye'de panelde kaydı olmayan bir kişinin adını taşıyan kategori kartta görünebilir (yalnız yönetici görür); günlük yapay zekâ
özetine ise hiçbir kategori adı gitmez (aşağıda). Eşik lira değil cironun payıdır: küçük şubede de yabancı para biriminde de aynı ağırlıkta.

### Saat bilgisi yalnız karaokede

Panelde satışın saati yoktur (kasa satırları günlük): "şu saatler sakin" denebilecek tek veri karaoke
oturumlarıdır. Kafenin saat saat yoğunluğu [Sonraki](#sonraki-bu-belgenin-dışında) bölümünde.

### Değerlendirilen ay ve sıra

**Değerlendirilen ay** (zayi, personel / ciro ve harcama artışı): ayın 8. günü geçtiyse bu ay (bugüne kadar), değilse önceki ay; ayın ilk günlerinde
yarım rakam gürültü olmasın diye. **Hedef** personel / ciro için `ICGORU_ESIK.personelCiro.hedef`'tedir (şimdilik %30, Ayarlar'da
değildir); ileride ayar olacaksa tek yerden okunur.

**Sıra:** önem (Önemli, Dikkat, Bilgi), sonra şiddet (değerin ilgili "Dikkat" eşiğine oranı, büyük önce), sonra tür sırası (kasa farkı,
ciro, fiş, ödenmez / ikram, zayi, personel / ciro, geçen yıl, ürün maliyeti, marj, nakit, harcama artışı, sık tükenen, karaoke), sonra
şubenin ekrandaki sırası. Harcama artışının ve sık tükenenin şiddeti hep 1'dir: aynı önemdeki kasa, ciro,
fiş, ödenmez / ikram, zayi ve personel notları önce gelir (küçük tabanın on katı ya da her gün biten ürün kasa eksiğinin önüne geçmez); nakit uyarısınınki 14. günde 1, yaklaştıkça artar (bugün 2,9). Marjı düşen
ürünlerin şiddeti ürün sayısı değil, en çok düşen marj puanının maliyet oranının "Dikkat" puanına oranıdır (3 Aralık 2026; marjın
düşüşü maliyet oranının artışıdır): öbür içgörülerle aynı ölçek. Kasa satırları bütün geçmişten okunur: geçen yılın aynı günleri
(400 günlük pencere) kıyası için gereklidir. Yükleyicinin veritabanı testi `tests/icgoruler-db.test.ts`.

## Asistanın önerisi (Asistan 2, AS1-7; 21 Aralık 2026)

Ürün maliyeti içgörüleri (maliyet oranı artışı, marjı düşen ürün) bir **öneri** taşıyabilir: listenin sırasıyla fiyatı motorun
önerdiğinin altında kalan ilk ürün için ürün fiyatı kartının taslağı ("Latte M fiyatı 85 ₺ → 95 ₺"; önerilen fiyat Ürünler'deki
zam uyarısının önerdiği, burada hesaplanmaz). İçgörünün altında "Asistanın önerisi" şeridi çıkar: "Kartı aç" onay kartını asistanın
sohbetinde açar (yapay zekâ çağrılmaz; Onayla'ya basılmadıkça hiçbir şey değişmez; sayfa açıkken fiyat ya da maliyet değiştiyse
"Sayfayı yenileyin" der), "Kapat" öneriyi 7 gün susturur; kartı onaylanan ya da gösterildikten sonra ürünün fiyatı başka yoldan
(sohbette, Ürünler'de) değiştirilen öneri de 7 gün gelmez. Kişi başına günde en çok 3
öneri. Yalnız yönetici, yalnız asistan açıkken ve yalnız ana para birimindeki şubede; Bugün'ün kısa hâlinde şerit yok. Zayi içgörüsüne öneri bağlanmaz (bilgi). Öneri yokken içgörülerin metni ve sırası aynıdır. Kurallar ve kayıt
[ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 1.20.

## Kaynaklar ve maliyet

Yeni dış servis ve ortam değişkeni yok. Yükleyici yalnız okur (asistanın önerisinin kişi başı kaydı ayrı tablodadır, yukarıda): kasa satırları (`tillRows`; Genel bakış zaten
okuduğunu verir), kasa raporlarının fişi ve kasa farkı, kapalı günler (Kasa raporu'nda işaretlenen), ve (Genel bakış'ta) hesap motoru ile zam etkisi
(`loadPriceAlerts`; Genel bakış zaten okuduğunu verir). Dört yeni türün Genel bakış'taki ek yükü en çok dört küçük sorgudur
(şubelerle sınırlı yöneticide karaokenin şubesi için bir tane daha); her biri okunamazsa yalnız kendi notu çıkmaz:

| İçgörü | Ek sorgu | Nerede |
|---|---|---|
| Nakit uyarısı | yok: Nakit planı kartının okuduğu plan verilir | Genel bakış ve asistan (asistan planı kendisi okur); yalnız kartın kendisi firmanın planıyken ("Tümü" ya da Hesabım › Şube görünümü › Nakit planı "Firma geneli") |
| Harcama artışı | 1 (personelin ve panel hesaplarının adları, yalnız kategori elemek için; ücret okunmaz) | Genel bakış ve asistan; yabancı şubede de |
| Sık tükenen ürün | 1 (son 28 günün "Tükendi" kayıtları; işareti yapan okunmaz) | Genel bakış ve asistan; Türkiye'nin kafeleri |
| Karaokenin boş saatleri | 2 (son 4 haftanın oturumları, oda saatleri; ad ve not okunmaz) | Genel bakış ve asistan; yalnız karaokenin şubesi kapsamdaysa |

Tek şube seçiliyken Genel bakış'ın yüklü modeli kullanılır; **"Tümü"de her şubenin modeli ayrıca okunur** (istek başına bir kez) ve en çok 8 saniye beklenir: dolarsa ya da okunamazsa yalnız zayi, personel / ciro,
ürün maliyeti ve harcama artışı içgörüleri çıkmaz, kasa satırlarından çıkanlar ve sayfa etkilenmez. Bugün'ün kısa hâli hesap motorunu yüklemez
(hızlı açılsın): yalnız kasa satırlarından çıkan içgörüleri (ciro, fiş, ödenmez / ikram, kasa farkı) gösterir; ürün maliyeti, zayi,
personel / ciro ve yeni dört tür Genel bakış'ta. Bugün onlar için hiç sorgu yapmaz (`tests/icgoruler-db.test.ts` denetler).

## Günlük özet (yapay zekâ, AI1 Katman 2; 4 Aralık 2026)

- **Ne:** Genel bakış'taki İçgörüler kartının üstünde, gün ve kapsam ("Tümü", Tuzla, Marina) başına bir kez yazılan 3-4 cümlelik
  sade Türkçe sabah özeti ("Günün özeti · yapay zekâ, yalnız aşağıdaki notlardan yazdı"). Bugün'ün kısa kartında yoktur.
- **Nasıl:** kapsamın bugünkü özeti yoksa Genel bakış sayfası gönderildikten **sonra** (`after`) bir kez yazılır ve saklanır
  (`integration_state` › `icgoru.ozet`, kapsam → gün, metin); sonraki açılışta görünür. Gün içinde içgörüler değişse de yeniden
  yazılmaz; ertesi gün yenisi yazılır. Sayfa beklemez, hata sayfayı etkilemez (sunucu günlüğü `[icgoru-ozeti]`).
- **Model ve maliyet:** en küçük yeterli model, **Claude Haiku 5.5** (`claude-haiku-5-5`; girdi 0,10 $, çıktı 0,50 $ / milyon token).
  Bir özet ≈ 1.000 girdi + 150 çıktı token ≈ 0,0002 $; üç kapsam × 30 gün ≈ 0,02 $ / ay. **Aylık sınır 1 $** (`INSIGHT_SUMMARY_MONTHLY_USD`):
  dolunca o ay özet yazılmaz, kurallı içgörüler sürer. Günlük çağrı sınırı 8; ayrıca kapsam başına günde en çok **2 deneme**
  (`integration_state` › `icgoru.ozet.deneme`): bozuk yanıt her açılışta yeniden denenmez, "Tümü"nün hatası Tuzla'nın ve Marina'nın
  payını yemez. Başka sekmenin çağrısı sürerken gelen istek "meşgul" sayılır, denemesi geri verilir, günlüğe hata yazılmaz.
  600 karakterden uzun yanıt reddedilmez, son tam cümlede kesilir. Yanıt sınırı 3.000 token (düşünme ve yanıt birlikte). Her çağrı
  `ai_calls`'a `ozet` türüyle maliyet satırı olarak düşer (istem ve yanıt yazılmaz).
- **Dil:** notlar okuyanın dilindedir; özet her dilde ayrı yazılır ve saklanır (İngilizcesi `kapsam@en`), öbür dildeki kişiye
  gösterilmez. Deneme sayısı dil başına, günlük çağrı ve aylık tutar sınırı ortaktır ([DIL.md](DIL.md)).
- **Giden veri:** yalnız içgörülerin başlığı, rakamı, nedeni ve önemi (en çok 8 not) ve kapsamın adı; bağlantı, kimlik, kişi adı,
  maaş ya da ham kasa satırı gitmez. Harcama artışında kategorinin adını kişi yazdığı için adı da gitmez: özete giden başlık "bir harcama
  kategorisi önceki 3 ayın ortalamasının %62 üstünde" (`ozetBaslik`), tutar ve ay karttaki gibi. Nakit uyarısının tahmini ve son
  bakiyesi yalnız "Tümü"nün özetine gider (`ozetNotlari`), o günün gider adları gitmez: şube seçiliyken uyarı kişinin Hesabım › Şube
  görünümü seçimine bağlıdır, özet ise kapsamdaki bütün yöneticilere gösterilir. İstem modeli yalnız verilen rakamları kullanmaya bağlar. ElevenLabs kullanılmaz.
- **Kapatmak:** Ayarlar › Fotoğraftan okuma › **İçgörü özeti** (varsayılan açık; okuma kapalıyken de yazılmaz). Anahtar
  (`ANTHROPIC_API_KEY`) yoksa yazılmaz. Kapatınca o günün kayıtlı özeti de kartta görünmez.
- **Kod:** saf kurallar `src/lib/icgoru-ozeti.ts`, okuma/yazma `src/server/icgoru-ozeti.ts`, çağrı `src/server/ai/claude.ts ›
  extractSummary`; testler `tests/icgoru-ozeti.test.ts`, `tests/icgoru-ozeti-db.test.ts` (sahte istemci, ağ yok).

## Boş durumlar

- Kasa satırı var ama eşiği geçen bir şey yok: "Şu an öne çıkan bir değişiklik yok: son günler öncekilerle benzer."
- Kasa verisi henüz yok (yeni şube): "Karşılaştırma yapacak kadar kasa verisi henüz yok; birkaç hafta rapor girilince notlar burada görünür."
- Okunamayan kaynak ya da online kanal: kart çizilmez, sayfa açılır (hata sunucu günlüğüne yazılır).

## Sonraki (bu belgenin dışında)

Katman 2'nin günlük özeti yukarıda (4 Aralık 2026). Asistan "Bugünün içgörüleri" sorusunu 0.169.0'dan beri
kartın notlarıyla yanıtlar ([ASISTAN-ISLEMLER.md](ASISTAN-ISLEMLER.md) § 5.2 `bugunun_icgoruleri`). Nakit uyarısı, harcama artışı,
sık tükenen ürün ve karaokenin boş saatleri yukarıda (27 Aralık 2026). Kalan:

- **Kafenin saat saat yoğunluğu:** kasa satırları günlük, panele satışın saati gelmiyor. AsilPOS gün sonunda saat dökümü gönderirse
  "Salı 15–17 arası önceki haftalardan sakin" notu yazılabilir.
- **İşletme geneli harcamanın artışı:** şubesi seçilmemiş (işletme geneli) harcama hiçbir şubenin artışına girmez, kendisi de
  yazılmaz: Gelir-gider'in "Tümü" tablosu şubelerin toplamıyla birlikte gösterir, yalnız işletme genelinin tutarını gösteren bir ekran
  yok. Not, rakamının kontrol edileceği ekran gelince eklenebilir.
- **Kasada ve sitede tükenen ürün:** bu kapatmaların panelde günlüğü yok; sık tükenen not yalnız Tükenenler kartının işaretlerini sayar.
