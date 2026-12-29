# Raporlar

**Sahibe kısa özet.** Kenar çubuğunda Kâr & ödemeler'in altında **Raporlar** grubu var: dört ekran, hepsi yalnız
yöneticinin. **Şube karşılaştırma** şubeleri ay ay yan yana koyar (ciro, fiş, ortalama sepet, kasa farkı, ikram, zayi,
mal maliyeti, işçilik, gider, kâr). **İşçilik / ciro** personel maliyetinin ciroya oranını günlük, haftalık ve şube şube
verir. **Kaçak raporu** seçili şubenin (Tuzla ve Marina aynı kuralla) ay sonu sayımını tahmini stokla karşılaştırır, farkı TL olarak ve en çok kaçan
kalemlerle yazar; mağazada (Kenya dahil) ayın sayımlarını kasanın beklediği stokla karşılaştırır, farkı ürünün alış
maliyetiyle şubenin para biriminde yazar. **Kayıp önleme** kasa farkını, kör sayımın sonradan değişmesini, iptali, ikramı ve indirimi kişiye göre
gösterir. Hiçbir rapor yeni rakam
uydurmaz: her rakam başka bir ekranın rakamıdır ve veri yoksa "bilinmiyor" yazar, sıfır değil.

Dalga 2 (Şube karşılaştırma) ve Dalga 3'ün üç maddesi (İşçilik / ciro, Marina kaçak raporu, kişi bazında kayıp önleme);
26 Kasım 2026.

## Ortak kurallar

| Konu | Kural |
|---|---|
| Kim görür | Yalnız yönetici (`requireAdmin`; `src/lib/roles.ts`'te personel yolu değil, `tests/roller.test.ts`). Personelin ağacında grup yok |
| Menü | Kenar çubuğunda **Raporlar** grubu (Kâr & ödemeler'in ardından, Ayarlar'dan önce); komut paletinde aynı sırada. Sekmeler gruptan türer (`SECTION_TABS.raporlar`): Şubeler · İşçilik · Kaçak · Kayıp önleme (sekme yalnız kısaltır) |
| Şube seçimi | Şube karşılaştırma, İşçilik / ciro ve Bugün'ün "Şubelerde gün" kartı **Şubeleri yan yana** alanının kipiyle (şube ayrımı parça 6, 27 Kasım 2026; [SUBE.md](SUBE.md#alanlar-şubeleri-yan-yana-i̇şletme-geneli-giderler-dışa-aktarım-parça-6)): "Tümü"de ve **Yan yana** kipinde her açık fiziksel şube kendi görünümüyle (Gelir-gider'de o şube seçiliyken görünenler), **Yalnız seçili şube** kipinde (yöneticinin varsayılanı) yalnız seçili şube; kasa satırları ve raporlar alanın kapsamıyla (`areaScope("karsilastirma")`, `compareBranchesIn`). Ekranın çipi kipi gösterir ve değiştirir ("Marina görünümü · Şubeleri yan yana göster"); online kanal seçiliyken "Yalnız seçili şube" kipinde "kanalın kasası yok". Müdür hep kendi şubesini görür (İşçilik / ciro, Bugün). **Kayıp önleme** 27 Kasım 2026'dan beri seçimle okur (şube ayrımı, [SUBE.md](SUBE.md#şube-ayrımı-27-kasım-2026)): "Tümü"de açık fiziksel şubeler, tek şube seçiliyken yalnız o şube, online kanalda "Bu kanalın kasası ve stoğu yok". **Kaçak raporu** Marina'nındır: Marina ya da "Tümü" seçiliyken; başka şube seçiliyken "Bu şube için tahmini stok yok" |
| Dönem | `?ay=YYYY-MM` (seçilen son ay; bu aydan sonrası bu aya çekilir), Şube karşılaştırma ve Kayıp önleme'de `?sure=1|3|6|12` (ay; varsayılan 3). `?sube=` kullanılmaz: o, seçicinin bağlantı parametresidir |
| Süren ay | Rakamlar bugüne kadar (iş günü, 05:00 kuralı); giderler ve personel Gelir-gider gibi ayın geçen günleriyle |
| Bilinmeyen | Girilmemiş ciro, fiş, ödenmez, indirim, iptal "—" ya da "veri yok"; toplamda sıfır sayılmaz, orana girmez |
| Para birimi (P10b, 15 Aralık 2026) | **Kayıp önleme** yabancı para birimli şubede (Kenya) açık: kasa farkı, kör sayım, iptal, ikram ve indirim şubenin kasa raporlarından, şubenin para biriminde (KES kuruşsuz). Zayi ve ikramın malzeme maliyeti ve şubedeki payı (Türk lirası reçete) o şubede çizilmez, kayıt sayısı kalır; başta not neden düştüğünü söyler. **Şube karşılaştırma**, **İşçilik / ciro** ve **Kaçak raporu** o şubede kapalı ("para" sınıfı; menüde ve sekmede yok): şubeleri KDV hariç ciro, reçete maliyeti ve Türkiye bordrosuyla yan yana koyarlar, lira ile şilin aynı tabloda toplanamaz; İşçilik / ciro Türkiye bordrosuyla (ülkeye göre bordro yok); Kaçak raporu sayım ve reçete maliyetiyle (P12). Yabancı şubenin KDV hariç cirosu ve kayıtlı giderlerle kârı (P11, 0.92.0) Genel bakış'ta ve Gelir-gider'de; bu raporlar onunla da açılmaz (iki para birimi bir tabloda, bordro). Yabancı şube seçiliyken sekme çubuğunda yalnız Kayıp önleme kaldığı için sekme çizilmez. Ayrıntı [PARA-BICIMI.md › Dönüşen ekranlar](PARA-BICIMI.md#dönüşen-ekranlar) |

Kod: saf hesaplar `src/lib/sube-karsilastirma.ts`, `src/lib/iscilik.ts`, `src/lib/kacak.ts`, `src/lib/kayip-onleme.ts`;
yükleyiciler `src/server/data/` altında aynı adlarla (`kacak.ts`, `kayip-onleme.ts`, `iscilik.ts`,
`sube-karsilastirma.ts`); ekranlar `src/app/panel/raporlar/`. Testler: `tests/sube-karsilastirma.test.ts`,
`tests/iscilik.test.ts`, `tests/kacak.test.ts`, `tests/kayip-onleme.test.ts`, veritabanında
`tests/raporlar-db.test.ts` (dört yükleyici canlı şemayla; ay rakamları Gelir-gider'in şube görünümüyle aynı; kaçak
raporu AsilPOS'a geçmiş Marina'da sayım, satış ve fiyatla uçtan uca; kör sayımın değişikliği değiştirene).

### Dışa aktarma (0.177.0)

Dört raporun başlığında, ay seçicinin yanında **Dışa aktar** düğmesi var: ekrandaki raporu aynı ay, dönem, görünüm ve
şubeyle .xlsx dosyası olarak indirir. Yalnız ekranda rapor varken çizilir (şube sorulurken, sayım yokken düğme yok).

- **Rakamlar ekranınkidir.** Uç (`src/app/api/export/rapor/route.ts`) ekranın yükleyicisini çağırır, ikinci hesap yapmaz;
  ay ve görünüm ekranla aynı işlevden okunur (`src/lib/rapor-suzgec.ts`), notlar ekranla aynı yerden yazılır
  (`src/app/panel/raporlar/ortak.ts`). Sayılar sayı olarak yazılır, para birimi biçimdedir; yöneticinin dosyasında
  yuvarlanmaz, müdürünkinde ciro tam lira, oran binde birdir (ekranındaki yuvarlama). Ekranın "—" yazdığı yerde hücre boştur (bilinmiyor, sıfır değil); "ciro yok", "fiyat yok", "gelmiyor" gibi sözler olduğu gibi.
- **İçerik:** Şube karşılaştırma'nın bütün dönemleri tek sayfada; İşçilik / ciro'da ay ve seçili görünüm (haftalar ya da
  günler); Kaçak raporu'nda üç toplam ve bütün kalemler (satırın dökümü ayrı sütunlarda); Kayıp önleme'nin her tablosu bir
  sayfada, "Dikkat" sütunu ekranın işaretiyle, "AsilPOS'tan gelmeyenler" bildirimi başta. "Tümü"nün dosyası toplamın dışında kalan şubeyi de yazar ("Toplamda yok").
- **Yetki ekranınkiyle aynı, uçta denetlenir** (`rapor.sube`). Yönetici dört raporu; müdür yalnız İşçilik / ciro'yu alır:
  kendi şubesi, haftalık görünüm, işçiliğin tutarı olmadan. Personel hiçbirini almaz. Şubelerle sınırlı yönetici yalnız
  kendi şubelerini. Bilinmeyen rapor, bilinmeyen, kapalı ya da kişinin görmediği şube 404 alır; şubenin para biriminde kapalı
  rapor dosya olarak da kapalıdır (409).
- **Dil ve ad:** dosya indirenin dilindedir (mağazanın Kaçak raporu ekranı gibi mağaza ekranlarının dilinde). Ad marka,
  rapor, dönem ve şubedir (`laffogato-kayip-onleme-2026-09-2026-11-marina.xlsx`); dosyada birden çok şube varsa (Yan yana
  kipi, "Tümü") adında şube yoktur. Kişinin yazdığı ad "=" ile başlasa da
  metin hücresidir, formüle dönmez.

Testler: `tests/rapor-dosyasi.test.ts` ve veritabanında `tests/rapor-dosyasi-db.test.ts` (dosyanın her satırı ve toplamı
ekranın çizdiğiyle karşılaştırılır; yetkiler, şube reddi, dil, şilin).

## Şube karşılaştırma

`/panel/raporlar`. Birden çok ay seçiliyse önce dönemin toplamı, sonra aylar yeniden eskiye; her kartta satırlar,
sütunlarda şubeler. Oranlar toplamların oranıdır (ayların oranlarının ortalaması değil). Yönü olan satırda en iyi şube
"●" ile işaretli (ciro ve kârda en yüksek, gider ve oranda en düşük, kasa farkında sıfıra en yakın); en az iki şubenin
rakamı biliniyor ve eşit değilse.

| Satır | Kaynağı (aynı rakam) |
|---|---|
| Ciro (KDV dahil), Açık gün | Gelir-gider'in ay hücresi (şubenin görünümü; `pnlMonth.revenue`, ayın açık günü) |
| Açık gün başına ciro | Ciro ÷ açık gün |
| Fiş sayısı, Ortalama sepet | Kıyas'ın şube-gün hücresi (`src/lib/kiyas.ts` `cellReader`: kasa raporu > AsilPOS gün sonu > eski kasa kaydı; satış varken 0 fiş bilinmiyor). Sepet yalnız fişi bilinen günlerin cirosundan |
| Kasa farkı | Kasa raporlarının `cash_diff` toplamı (eksik eksi, fazla artı; AsilPOS'un yazdığı raporlar dahil) |
| Ödenmez / ikram (Z), İndirim (Z) | Ayın bilgisi (Gelir-gider / Satışlar); alan girilmemişse (kaynağı "none") bilinmiyor |
| Zayi, İkram (malzeme maliyeti) | Zayi & ikram'ın ay özeti (`wasteSummary`; KDV hariç) |
| Ciro (KDV hariç), Mal maliyeti, İşçilik, Giderler, Kâr ve oranları | Gelir-gider'in ay hesabı (şubenin görünümü): mal maliyeti şubenin satışından reçeteye göre, işçilik personel bölümü, giderler mal maliyeti dahil; işletme geneli giderler şubeye bölünmez ([SUBE.md › İşletme geneli payı](SUBE.md#işletme-geneli-payı-faz-5-23-kasım-2026)). Cirosu girilmemiş ayda kâr ve oran yazılmaz |

İşletmenin toplamı (sayımlı mal maliyeti, işletme geneli giderler, online satış) burada yok: Gelir-gider'de Tümü
seçiliyken ve onun Şube kırılımı kartında.

## İşçilik / ciro

`/panel/raporlar/iscilik`. Üstte ayın satırı şube şube (ve birden çok şubede **Şubelerin toplamı**): Gelir-gider'in
personel giderleri ÷ cirosu (KDV hariç). Altında her şube için **Haftalık** (pazartesiden pazara; ilk ve son hafta ayın
dışına taşan günleriyle) ya da **Günlük** (`?gorunum=gun`) tablo: ciro, işçilik, oran, not.

**Yöntem** (ekranda tek satır, `LABOR_METHOD`): Gelir-gider'in personel kuralı güne bölünür.

- Tam zamanlının aylık işveren maliyeti (net maaştan brüt, SGK ve işsizlik payları, ekler, yemek kartı; Maaşlar'daki
  "Size maliyeti") ayın **takvim günlerine** eşit bölünür: kapalı günde de maaş işler.
- Part-time'ın günlük ücreti (ve yemek kartı) Vardiya'da kendi şubesinde **çalıştığı güne** yazılır; aylık ek ödemesi
  günlere eşit dağılır.
- **Giderlerdeki maaş kalemleri kullanılmaz**: tarihleri ödeme günüdür, çalışılan güne düşmez. Vardiya saatleri (başlangıç
  / bitiş) ücreti saatlik olmadığı için tutarı değiştirmez; yalnız part-time'ın hangi gün çalıştığını söyler.
- **Ücret uydurulmaz.** Net maaşı ya da günlük ücreti yazılmamış kişi (`ucret-yok`) ve Vardiya bağlantısı olmayan
  part-time (`vardiya-yok`, çalıştığı gün bilinmez) adıyla uyarıda yazılır; tutarı hesaba girmez (işçilik olduğundan az
  görünür). Uyarı Maaşlar'a götürür.
- Günün cirosu kasa satırından (Kıyas'ın hücresi: KDV dahil, ödenmez hariç) ayın KDV hariç / KDV dahil oranıyla çevrilir;
  ayın günlerinin toplamı Gelir-gider'in cirosudur. Oranı bilinmeyen ayda satış KDV oranıyla.
- Verisi olmayan gün (kasa raporu, AsilPOS gün sonu, föy yok) orana girmez: satırın oranı yalnız cirosu bilinen günlerin
  işçiliği ÷ cirosudur, not "n gün veri yok" yazar. Satışı olmayan gün (kapalı ya da sıfır Z) cirosu 0 olarak girer.
- Şube açılmadan önceki gün sayılmaz. Şubelerin toplamında bir şubenin günü bilinmiyorsa günün cirosu da bilinmiyor.

Biten ayın günlerinin işçilik toplamı Gelir-gider'in personeline eşittir (`tests/raporlar-db.test.ts`). Ayrılırsa (süren
ay: Gelir-gider maaşı son kasa raporunun gününe kadar oranlar, bu tablo bugüne kadar; elle yazılan açık gün) kartın
altında iki rakam ve neden yazılır.

**Müdürün görünümü** ([ROLLER.md](ROLLER.md) › Kararlar; kişisel ücret yalnız yöneticinin, `can(rol, "maas")`):
yalnız kendi şubesi, haftalık satırlar ve ayın satırı, yalnız ciro ve oran. Günlük görünüm, işçiliğin tutarı (₺) ve
Gelir-gider'le farkın notu yok. Part-time'ın günlük ücreti (ve yemek kartı) Vardiya'daki günlerine yazılmaz, hiç
sayılmaz (`withoutDayWages`): oran tam zamanlının aylık işveren maliyeti ve part-time'ın aylık ek ödemesi ayın günlerine
eşit bölünerek; ayın satırı da Gelir-gider'den değil ayın cirosu bilinen günlerinden. Müdür Vardiya'ya yazdığı için
hafta part-time'ın günleriyle sayılsaydı tek hücrenin öncesi ve sonrası (ya da tek part-time'ın gün sayısı farklı iki
hafta) o kişinin günlük ücretini verirdi (`tests/iscilik-mudur-db.test.ts`). Ücreti yazılmamış tam zamanlı uyarıda
kalır; part-time'ın vardiya bağlantısı müdürün oranını değiştirmediği için sorulmaz.

## Kaçak raporu (şube başına)

`/panel/raporlar/kacak`. Ayın son günündeki tahmini stok ([STOK-TAHMINI.md](STOK-TAHMINI.md); `loadStockEstimate(şube, db,
now, { asOf })` ayın son günüyle: o ayın sayımı başlangıç sayılmaz, önceki ayların en yenisi sayılır) ile **ayın sayımı**
karşılaştırılır.

```
fark = ayın sayımı − tahmini stok
tahmini = önceki sayım + şubeye gelen faturalı alış − AsilPOS satışının reçeteye göre tüketimi × (1 + genel fire) − zayi ve ikram
TL = fark × malzemenin ay sonu birim maliyeti (Stok sayımı'nın fiyatı, `unitCostAtMonthEnd`, KDV hariç)
```

- Eksi fark **kaçaktır** (rafta olması gerekenden az); genel fire tahminin içinde olduğundan kaçak, olağan firenin
  üstündeki kayıptır. Artı fark **fazla**: çoğu kez şubeye işaretlenmemiş fatura ya da öbür şubeden getirilen mal.
- Ekranda kaçak, fazla ve net TL; **En çok kaçan kalemler** (ilk 10), **Fazla çıkanlar** ve bütün kalemler (açılır).
  Her satırda tahmini, sayılan, fark, birim maliyet, TL, tahmine oranı ve tahminin dökümü (hangi ayın sayımından, alış,
  satış, zayi / ikram).
- Rapora girmeyenler sayılır, uydurulmaz: bu ay sayılmayan malzeme, tahmini olmayan (sayımı yok ya da dönemi AsilPOS'tan
  önce başlıyor) ve fiyatı olmayan (fark miktarla yazılır, TL toplamına girmez).
- "Kaçak olduğundan büyük görünebilir" uyarısı: dönemde AsilPOS gün sonu gelmeyen gün (ayın son günü dahil; o günlerin
  satışı düşülmedi) ya da ürüne bağlanmamış / reçetesi boş satış ve zayi satırı (tüketimi düşülmedi).
- **Şube** (3 Aralık 2026, TUT-1 PR-7): rapor seçili şubenin sayımı, tahmini stoğu ve faturalarıyla; önceden yalnız
  Marina'nındı. "Tümü" ya da online kanal seçiliyken iki kasa açıksa önce şube sorulur (`sube-sec`, Stok sayımı gibi).
  "Tümü"de başlığın altında öbür raporlardaki "Toplamda yok: Nairobi (Kenya şilini)" satırı da var (0.177.0): sorulan
  şubelerde olmayan mağazanın kendi Kaçak raporuna götürür.
- Durumlar: şube AsilPOS'a geçmediyse (geçiş günü yok) rapor yok, "Bu şube için tahmini stok yok" (`asilpos-yok`); ay
  bitmediyse yok (ay sonu sayımı ay bitince); seçilen ay şubede sayılmadıysa "sayım yok" ve Stok sayımı'na bağlantı.
  Seçicide şubenin sayıldığı bitmiş aylar.
- **İlk rapor:** tahmin, AsilPOS satışlarının sayıldığı ilk günden sonra başlayan dönemde var. Marina 22 Kasım 2026'da
  AsilPOS'a geçtiği için Kasım sonu sayımı ilk başlangıçtır; ilk kaçak raporu **Aralık 2026** sonu sayımıyla çıkar.
- Yalnız okur: stok sayımına, tahmine, FIFO'ya ve mal maliyetine yazmaz.

### Mağazada (PN13, 17 Aralık 2026)

Mağaza şubesinde (iş türü perakende; Kenya'daki mağaza ve Türk lirasıyla çalışan bir mağaza da) reçete, hammadde ve genel
fire yoktur: rapor mağazanın sayımlarındandır (`src/app/panel/raporlar/kacak/magaza.tsx`, veri
`src/server/perakende/kacak.ts`, hesap `src/lib/perakende/kacak.ts`). Kafe şubesinde, "Tümü"de ve online kanalda rapor
yukarıdaki gibidir; Tuzla, Marina ve "Tümü"nün çizimi, sonradan eklenen "Toplamda yok" satırı ve Dışa aktar düğmesi dışında,
önceki sayfanınkiyle bayt bayt aynıdır (`tests/kacak-magaza-db.test.ts`).

```
fark = sayılan − beklenen (kasanın sayım sonucu: t*'daki stok = önceki sayım + mal kabul − satış − stok çıkışı)
değer = fark × ürünün bugünkü alış maliyeti (sayım ekranının farkın değeriyle aynı kural, satırda yuvarlanır)
```

- Ay, sayımın bitiş anının (yoksa onay anının) şubenin saat dilimindeki ayıdır. Onaylanmış ya da kasada uygulanmış sayımlar
  girer; açılış sayımı (beklenen stoğu yok: farkı kayıp değil başlangıç), deneme kipindeki, geri çekilen ve iptal
  edilen sayım girmez. Denemede yapılan sayım deneme bitip gerçek stok olunca rapora girer: denemenin bittiği aya
  değil, sayımın bittiği aya ve silinen deneme satışlarına göre düzeltilmiş beklenen miktarı ve farkıyla. Aynı ürün
  ayda iki sayımda geçerse beklenen, sayılan ve fark toplanır (önceki sayım stoğu düzelttiği için farklar ayrı
  kayıplardır). Seçicide rapora girecek sayımı olan aylar; ay bitmeden de seçilir (onaylı sayım kesindir).
- Tutarlar seçili şubenin para biriminde ve biçiminde (`seciliPara`; KES kuruşsuz); Türk lirası yazan biçimleyici yok. Para
  dönüşümü yok, şubeler toplanmaz: rapor tek şubenindir, "Tümü"de mağaza karışmaz (kafe raporunun şube sorusu ana para
  biriminin kasalarını sorar).
- Sayılmayan ürün onaydaki karara göre: **Sıfırla** seçildiyse ("rafta yoklar") kaçaktır, çünkü kasa stoğunu 0'a çeker ve
  kayıp sonraki sayımlarda görünmez; sayılan 0, fark −beklenen (yalnız beklenen > 0), satırda "sayılmadı, onayda
  sıfırlandı". Onay penceresinin "sıfırlama dahil net değer"iyle aynı kural (`sifirlamayaGirer`). **Değiştirme**'de stok
  olduğu gibi kalır, ürün rapora girmez.
- Rapora girmeyenler sayılır: sayılmayan (Sıfırla'nınkiler dışında), kasada karşılığı olmayan, onayda reddedilen, farkı bildirilmeyen satır.
- Alış maliyeti girilmemiş ürün rapora adediyle girer: [aşağıda](#mağazada-alış-maliyeti-girilmemiş-ürün).
- Her satırda beklenen, sayılan, fark, alış maliyeti, değer, beklenene oranı ve ayın hareketleri: mal kabul ve stok çıkışı
  (onaylanmış ya da uygulanmış, deneme kipinde olmayan ya da deneme bitince gerçek olmuş fişler) ile satış. Satış gün alımında kasanın perakende kimliğiyle
  şubenin kataloğuna bağlanan satırlardan (`pos_daily_sales.perakende_urun_id`, [ASILPOS.md](ASILPOS.md)); bağlanmamış satış
  satırı notta sayılır. Hareketler yalnız bilgidir: beklenen kasanın kendi kaydıdır, fark bundan etkilenmez.
- Kafeye özgü kavramlar mağazada yok ya da mağazanın karşılığıyla söylenir: reçete, genel fire, zayi ve ikram, "AsilPOS gün
  sonu gelmeyen gün" uyarısı (beklenen kasanın kaydı, panelin günlerinden hesaplanmaz), Tahmini stok ve Stok sayımı
  bağlantıları (mağazada Sayım'a gider). "Fazla çıkan" çoğu kez okutulmamış mal kabuldür (kafede işaretlenmemiş fatura).
- Stoğu kapalı mağazada "Bu mağazada stok kapalı". Ekranın para sınıfı kafede `para`, mağazada `hazir`
  (`src/lib/ekran-para.ts` `perakende`); rapor tipe bağlı değil (yabancı para birimli kafede kapalı kalır: Türk lirası reçete).
- Sesli asistanın `kacak_kayip` aracı mağazada kafenin raporunu okumaz, bu raporu okur ([ASISTAN-SES.md](ASISTAN-SES.md)):
  en çok eksik çıkan 5 ve fazla çıkan 3 ürün adetle (miktara göre: alış maliyeti olmayan ürün maliyetlilerin arkasına düşmez),
  kesildiyse kalan ürün sayısı ve tam tablonun yeri, Sıfırla'dan gelen kaybı işaretli; kaçak, fazla ve net tutar şubenin para biriminde (yalnız yönetici; araç da yalnız yöneticiye), hiçbir ürünün alış
  maliyeti yoksa tutar boş, yanında eksik, fazla ve maliyetsiz adet. Panel sohbet
  asistanında kaçak aracı yok (kafede de).

### Mağazada alış maliyeti girilmemiş ürün

Değeri bilinmez ama farkı bilinir; 0 girilmiş maliyet bilinen değerdir. Maliyet sonradan girilince değer de hesaplanır (bugünkü maliyet).

- **Listeler:** "En çok kaçan ürünler" ve "Fazla çıkanlar" yönü farktan okur. İki payın yeri ayrıdır: değeri en yüksek 10 ürün, ardından
  alış maliyeti olmayanlardan adedi en çok 10 ürün. Maliyetsiz ürünün alış maliyeti sütununda "maliyet yok", değerinde "—" yazar. Liste
  kesildiyse altında kaç ürünün daha olduğu ve hepsinin "Bütün ürünler" tablosunda olduğu yazar. "Ürün yok" yalnız o yönde hiç fark yokken.
- **Kutular:** bilinen değer, altında ürün, adet ve değere girmeyen pay ("1 ürünün (2 adet) alış maliyeti yok, değeri eklenmedi"). Yöndeki
  hiçbir ürünün alış maliyeti yoksa 0 yerine adet ve "alış maliyeti girilmediği için değeri hesaplanamadı".
- **Not:** bu ürünler raporda olduğu için "Rapora girmeyenler"de değil, kendi notunda ("Alış maliyeti girilmemiş ürünler") eksik ve fazla
  adediyle sayılır.
- **Dosya:** her zaman bütün ürünleri yazar; maliyetsiz ürünün değeri boş hücredir. Özette hesaplanamayan tutar boş hücredir, adedi ve
  nedeni açıklamasındadır.

## Kayıp önleme

`/panel/raporlar/kayip`. AsilPOS deposu değiştirilmeden, panelde var olan kişi bilgisiyle dört bölüm (`src/lib/kayip-onleme.ts`):

| Bölüm | Kişi | Nasıl |
|---|---|---|
| **Kasa farkı · kasayı sayana göre** (doğrudan) | Kasa raporunun "Kasayı sayan"ı; eski raporda gönderen | Rapor sayısı, toplam ve ortalama fark, eksik çıkan gün (1 ₺'den çok), en büyük eksik; **sapma** = kişinin ortalaması − aynı şubede başkalarının saydığı raporların ortalaması (iki tarafta da en az 3 rapor). "dikkat": sapma eksi yönde ve şubenin raporlarının standart sapmasından büyük |
| **Kör sayım · sayımı sonradan değiştirene göre** (doğrudan; yalnız kör sayım kaydı olan dönemde) | Sayımı kilitleyen ve kilitten sonra değiştiren (`cash_counts`; [KASA-RAPORU.md › Kör sayım](KASA-RAPORU.md#kör-sayım)) | Günün ilk satırı kör sayım (kilit), sonrakiler değişiklik: kişinin kilitlediği sayım, değişiklik sayısı ve günü, değişikliklerin toplamı (yeni − önceki; artı: sayılan arttı) ve en büyüğü. Değişiklik farkı gördükten sonra yapılır; nedeni günün kasa görünümünde. İşaret yok: sayı ve tutar yöneticinin okumasına |
| **Zayi & ikram · kaydı girene göre** (doğrudan) | Panelde kaydı giren | Kayıt sayısı, zayi ve ikramın malzeme maliyeti, şubedeki payı. Kaydı giren, ikramı yapan olmayabilir |
| **Çalıştığı günlere göre · kişiye yazılmaz** (dolaylı) | O gün çalışanlar: AsilPOS'un gün sonundaki çalışan listesi (personel bağlantısı, `worked_staff`), yoksa Vardiya planı | Kasa farkı, iptal (liste değeri), ikram / ödenmez (menü değeri; Tuzla'da Z'nin ödenmezi) ve indirim: kişinin çalıştığı günlerin günlük ortalaması ve aynı şubede çalışmadığı günlerinkinden sapması (iki tarafta da en az 3 gün). ▲: sapma kötü yönde ve şubenin günden güne oynamasından büyük |

**AsilPOS'tan gelmeyenler** (ekranda ve bu belgede açıkça): iptali yapan, ikramı ve ödenmezi veren (ödenmezde yalnız
kişinin türü: personel, müşteri, patron), indirimi yapan, AsilPOS'ta kasayı sayan (AsilPOS'un kendiliğinden yazdığı kasa
raporlarında `submitted_by` ve `counted_by` boş; vardiya devri sayımlarında da kişi yok). Eski kasa (föy ve kasa raporu)
iptal göndermez: Tuzla'nın iptal sütunu "gelmiyor". Bu yüzden iptal, ikram ve indirim kişiye **yazılmaz**; üçüncü bölüm
yalnız "bu kişinin çalıştığı günlerde ne oluyor" sorusunu cevaplar, tek başına kanıt değildir (aynı gün çalışanların
hepsi aynı sapmayı alır). AsilPOS'un otomatik kasa raporları birinci bölümde "kasayı sayan bilinmiyor" satırında,
üçüncüde günün değeri olarak sayılır.

Kişinin anahtarı: hesabı olan "u:<kullanıcı>", hesabı olmayan Vardiya adı "n:<ad>", bağlantısız personel "s:<kimlik>"
(AsilPOS'un `s:<personel>` kimliği personelin hesabına ya da Vardiya adına çevrilir: `staffPersonKey`); hesabı silinmiş
kişi adıyla. Geçiş gününden önceki AsilPOS gün sonları (deneme) sayılmaz.

Kişiye bağlı iptal / ikram / indirim için AsilPOS'un bunları kişiyle göndermesi gerekir ([İkisi]; AsilPOS deposunda
değişiklik, sahibin onayını bekler). Gelirse üçüncü bölüm doğrudan kişiye yazılır.

## Kararlar (26 Kasım 2026, tutucu varsayılan; geri alınabilir)

- Raporlar seçiciden bağımsızdı (şubeler hep yan yana); 27 Kasım 2026'dan beri kişinin Şube görünümüyle (sahibin isteği:
  "bir şube seçince sadece o şubeye ait bilgiler çıksın"): varsayılan yalnız seçili şube, yan yana görmek isteyen çipten ya
  da Hesabım › Şube görünümü › Şubeleri yan yana'dan "Yan yana"yı seçer.
- İşçilik günlüğe takvim günüyle bölünür (açık güne değil): maaş kapalı günde de işler. Giderlerdeki maaş ödemeleri
  kullanılmaz.
- Kaçak TL'si ay sonu birim maliyetiyle (FIFO katmanı değil): Stok sayımı'nın yeni miktar için kullandığı fiyat.
- Kayıp önlemede dolaylı bölüm gösterilir ama kişiye yazılmaz; eşik 3 gün / rapor, işaret şubenin standart sapması.
