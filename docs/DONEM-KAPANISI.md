# Dönem kapanışı ve reçete geçmişi

Son güncelleme: 21 Aralık 2026 (§ 4a: "Ayı kapat" penceresinde ayın açık işleri). Yapılacaklar › Dalga 3: "Dönem
kapanışı: beyan edilmiş aya sonradan fatura girmesin. Reçete geçmişi tutulsun."

## 1. Ne işe yarar

Muhasebeci bir ayın beyannamesini verdikten sonra o aya tarihli yeni bir fatura (Paraşüt'e geç girilen, elle eklenen) ya
da harcama gelirse panelin o ayki rakamı beyandan ayrılırdı. Dönem kapanışıyla yönetici beyan edilmiş ayı **kapatır**:

- Kapalı aya kapanıştan **sonra** düşen fatura ve harcama **reddedilmez** (Paraşüt eşitlemesi de kayıt açar) ama
  **hiçbir hesaba girmez**: Genel bakış, Gelir-gider, stok değerlemesi (FIFO partileri), dışa aktarım, muhasebe paketi. Kayıt
  Ayarlar › Dönem kapanışı'ndaki **"Kapalı döneme düşenler"** kutusunda kararı bekler; zil ("Kapalı döneme düşen kayıt
  var") oraya götürür.
- Kapalı ayda sayılan kaydın **tarihi, tutarları ve kategorisi düzeltilemez, kaydın kendisi silinemez**; başka bir
  kayıt kapalı aya taşınamaz. Ödeme, vade, açıklama ve not serbesttir; faturanın şubesi de seçilebilir (eski faturayı
  ödemek, şubesini seçmek olağan iş). Harcamanın şubesi kilitlidir (şubenin o ayki gideri değişmesin).
- Kapalı ayın rakamı yalnız yöneticinin bilerek verdiği kararla ya da ayı yeniden açmakla değişir.

## 2. Kurallar (kod: `src/lib/closed-period.ts`, testler `tests/donem-kapanisi.test.ts`, `tests/donem-kapanisi-db.test.ts`)

- **Hangi ay kapanır:** yalnız bitmiş ay (iş günü 05:00'te döner; içinde bulunulan ay ve sonrası kapanmaz). Kapalı aylar
  `integration_state`'te (`donem.kapali`): ay → kapanış anı, kapatan, kapanıştaki **sağlama** (ayın fatura sayısı ve
  ödenecek toplamı, harcama sayısı ve toplamı). 4 Aralık 2026'dan (EX1 PR 11d) yeni mühürde toplamlar `money.ts › kurus` ile
  yuvarlanır ve mühür `yuvarlama: 2` taşır; alanı olmayan eski mühür bugün de eski düz yuvarlamayla hesaplanıp karşılaştırılır,
  böylece yalnız kural değişti diye "Kapanıştan sonra değişti" uyarısı çıkmaz.
- **Bekleyen kayıt:** belgenin tarihi kapalı aydaysa ve kayıt panelde kapanış anından sonra açıldıysa (`created_at`),
  karar verilene kadar bekler. Kapanıştan önce açılmış kayıt ayın rakamındadır. Anı okunamayan kayıt tutucu davranır
  (bekler). Yabancı para birimli şubenin harcaması da bekler: kutuda ve "Tümü"nün zilinde şubesinin adı ve kendi parasıyla
  görünür (`loadHeldBox`), Türk lirası toplamlarına ve ayın sağlamasına girmez.
- **Kim:** yalnız bütün şubeleri gören yönetici. Kapanış ayı bütün şubeler için kilitlediği için şubelerle sınırlı yöneticiye
  ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)) kapalıdır; kapalı aya yazım kuralı ona da uygulanır.
- **Karar** (`invoices.period_date`, `expense_entries.period_date`: kaydın hesaplarda sayıldığı gün):
  - **Bu aya al:** kayıt kararın verildiği iş gününde sayılır (açık ay); belgenin tarihi (`date`) değişmez.
  - **Kapalı aya işle:** kayıt kendi tarihinde, kapalı ayda sayılır; beyan edilmiş rakam bilerek değişir, kapanışın
    sağlaması yenilenir (uyarı vermesin). Muhasebeciye haber verilmeli.
  - Karar bir kez verilir; dönem yeniden açılsa da yerinde kalır.
- **Yeniden açma:** gerekçe ister (işlem geçmişine yazılır). Açılınca bekleyen kayıtlar kendiliğinden kendi aylarına
  girer, kayıtlar yeniden düzeltilebilir.
- **Sürekli stok:** ay kapanınca o ayın stok sayımı da kesinleşir: sürekli stok açık şubelerde ertesi sabahki günlük iş stok
  defterinin açılışını dondurur ya da dönemi mühürler. Ay yeniden açılsa da bu geri alınmaz. "Ayı kapat" penceresi bunu söyler
  ([STOK-DEFTERI.md](STOK-DEFTERI.md) › Dönem mührü).
- **Sağlama:** Ayarlar kapalı ayın bugünkü sayısını ve toplamını kapanıştakiyle karşılaştırır; tutmuyorsa "Kapanıştan
  sonra değişti: …" uyarısı. Kilidin yakalayamadığı yollar bununla görünür: e-fatura eşitlemesinin kapalı aydaki kayda
  yazdıkları (aşağıda), kasadan çıkan fişin kasada düzeltilmesi, tedarikçi borcunun gideri.

### Paraşüt eşitlemesi ve kapalı ay

- **Paraşüt'te değişen fatura** (sahibin kararı, Aralık 2026: "kilitlenir, onaya düşer"; kod `src/server/parasut/sync.ts ›
  applyDraft`, `figureChanges`): kaydın sayıldığı ay **ya da** Paraşüt'teki yeni tarihle sayılacağı ay kapalıysa
  (kapalı aya giren de kapalı aydan çıkan da) eşitleme Paraşüt'te değişen **tarihi, tutarları** (ödenecek, KDV, matrah,
  iskonto) **ve kalemleri yazmaz**; ayın rakamı ve stok partileri değişmez, Paraşüt'ün kalanı da (tutar değiştiyse) eski
  tutara göre kalır, cari yeniden dengelenmez. Paraşüt bağı, fatura numarası, vade ve Paraşüt'ün ödeme ipucu ("Paraşüt'te
  ödendi") her zamanki gibi yazılır (kapalı ayda da serbest alanlar). Kayda not düşülür, kayıt kontrol bekler ve işlem
  geçmişine "Kapalı aydaki fatura korundu" yazılır. Not değişenleri değerleriyle söyler: "Paraşüt'te değişti (tutar
  1.100,00 ₺ → 1.320,00 ₺, KDV 100,00 ₺ → 120,00 ₺, kalemler: çıkan Süt 1 L 10 Adet × 100,00 ₺ %10 KDV, giren Süt 1 L 12
  Adet × 100,00 ₺ %10 KDV); Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor, kayıt ve ayın rakamı
  değişmedi; yazılması için ayı Ayarlar › Dönem kapanışı'ndan açın, sonraki eşitleme yazar (eski faturada Paraşüt ›
  Tarihten eşitle)". KDV iki yanda da faturanın KDV'si olarak karşılaştırılır (KDV sütunu boş ya da 0 olan elle ve içe
  aktarılmış kayıtta ödenecek − net; dışa aktarımdaki gibi), ham sütun değil: fatura penceresinden açılmış kaydın KDV'si
  Paraşüt'tekiyle aynıysa "KDV değişti" denmez. Not kısa tutulur (fatura penceresinin not sınırı 1000 karakter): kalemlerden
  yalnız ilk çıkan ve ilk giren yazılır ("ve 4 kalem daha"). İşlem geçmişi satırı da sınırlıdır (500 karakter): önce
  nereden geldiği, tarih ve tutarlar ve kapalı dönem, kalemler en sonda ve sığdığı kadar yazılır (sığmayanlar "ve N kalem
  daha"; ad tam sığmazsa kısaltılır); kalemlerin tamamı Paraşüt'tedir. Yeni bir bekleyen değişiklik notta öncekinin
  yerine yazılır (önceki değerler işlem geçmişinde kalır). Değişiklik sonuçlanınca nottaki söz kısalır: değişenler ve
  "yazılması için …" kısmı çıkar, nereden geldiği, kapalı dönem ve sonuç kalır ("Paraşüt'te değişti; Ekim 2026 dönemi
  kapalı olduğu için Paraşüt'teki değişiklik bekliyor · Paraşüt'te bekleyen değişiklik yazıldı"); aynı kısa söz notta
  zaten varsa eskisi çıkar, ay her açılıp kapandığında not büyümez. Bekleyen söz nottan elle silinirse ve değişiklik
  hâlâ bekliyorsa sonraki eşitleme onu bir kez yeniden yazar. Yönetici bekleyen sözün başını ("Paraşüt'te değişti …")
  silmişse eşitleme önceki bir sözün başından başlamaz: yöneticinin yazdığına dokunmaz, yalnız "yazılması için …" kısmını
  çıkarır. Yeni bir bekleyen değişiklik yazılırken notta kalan kesik parça da çıkar, ama yalnız panelin yazdığının harfi
  harfine bir sonuysa: nottaki " · " ile ayrılmış kendi parçasında, nereden geldiği sözünün herhangi bir harfinden kesilmiş
  sonu ve parantezli değişenler ("değişti (tutar …); Ekim 2026 dönemi kapalı …") ya da değişenlerden sonrası ("Ekim 2026
  dönemi kapalı …", "kapalı olduğu için …"). Parçada yöneticinin bir sözü, satır sonu ya da başka bir ay adı varsa ya da
  kesik değişenlerin (parantezin) içinden başlıyorsa (değerler serbest metin, yöneticinin yazdığından ayrılamaz) parça
  kalır, yalnız "yazılması için …" çıkar (`src/server/parasut/pending-note.ts`). Paraşüt fatura listesini ürün bilgisi olmadan verdiği çalışmada (geri çekilen include) kapalı aydaki kalemler
  karşılaştırılmaz ve yazılmaz: ürün anahtarı ada dayanacağı için her fatura hayalî bir kalem değişikliğiyle
  bekletilirdi. Eşitleme sürerken silinmiş kayda hiçbir şey yazılmaz. Elle girilmiş kayıt kapalı ayda Paraşüt faturasına ilk kez bağlanırken farklı çıkarsa
  (çoğu zaman yalnız kalemler: muhasebeci faturayı Paraşüt'e ay kapandıktan sonra girer) not "Paraşüt'teki faturasına
  bağlandı, kayıttan farklı (…)" diye başlar; bağ yazılır, kalemler (ve stok girişleri) ay açılınca yazılır.
  Notun son bekleyen değişikliğiyle aynı değişiklik sonraki eşitlemelerde yeniden not, kontrol ya da işlem geçmişi satırı
  açmaz. Paraşüt'te başka bir değere geçerse (ya da önceki bir değere dönerse) yeni değişiklik sayılır, yeniden not düşülür
  ve kontrole düşer. **Onay ayı yeniden açmaktır:** ay açılınca eşitleme faturayı yeniden gördüğünde (son 75 gün,
  ödenmemiş eski fatura ya da "Tarihten eşitle") değişikliği yazar, nota "Paraşüt'te bekleyen değişiklik yazıldı" eklenir
  (yalnız kalem ya da yalnız KDV değişikliğinde de). Değişiklik yazılmadan Paraşüt'te geri alınırsa nota "kayıt
  Paraşüt'teki ile aynı, bekleyen değişiklik kalmadı" eklenir. Paraşüt'ün ürün bilgisi vermediği çalışmada bu ayrım
  kalemlere bakılmadan, yalnız tarih ve tutarlardan yapılır. Ay yeniden kapanınca gelen yeni değişiklik yine onaya düşer.
  Kapanıştan sonra düşmüş, karar bekleyen kayıt hiçbir hesapta olmadığı için kilitli değildir: Paraşüt'teki değişiklik her
  zamanki gibi yazılır, karar kutusunda güncel hâli görünür. Kapalı aylar ve kayıt güncellemenin kendi işleminde,
  kapanışla sıraya girerek okunur (`closedPeriodsLocked`, kayıt satır kilidiyle): eşitleme sürerken kayda "Kapalı aya
  işle" kararı verilirse değişiklik yine bekler.

### E-fatura yolu ve kapalı ay

- **E-faturaya ilk bağlanış** (aynı kural, `applyEInvoice`): elle girilmiş ya da içe aktarılmış kayıt gelen e-faturaya
  ilk kez bağlanırken tutarı ya da tarihi farklıysa ve kaydın ayı ya da e-faturanın tarihiyle sayılacağı ay kapalıysa
  tutar ve tarih yazılmaz, **bağ da kurulmaz**: not "Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı (…)" der,
  kayıt kontrol bekler. Ay açılınca sonraki eşitleme kayda yine denk gelir, bağlar ve e-faturadaki tutarı yazar; nota
  "Paraşüt'te bekleyen değişiklik yazıldı" eklenir. Kapalı aylar ve kayıt bu yolda da kapanışla sıraya girerek, satır
  kilidiyle okunur: bağlanırken kayda "Kapalı aya işle" kararı verilirse bağ ve tutar bekler.
- **E-faturadan açılmış kaydın e-faturası değişince** (aynı kural, `applyEInvoice`): Paraşüt gider faturası olmadan
  e-faturadan açılmış kaydın e-faturasında tarih ya da tutar değişirse ve kaydın ayı ya da e-faturanın yeni tarihiyle
  sayılacağı ay kapalıysa tarih ve tutarlar yazılmaz, kalemler belgeden yeniden okunmaz: not "Paraşüt'te e-faturası
  değişti (…)" der, kayıt kontrol bekler, işlem geçmişine bir kez yazılır. Ay açılınca sonraki eşitleme yazar, kalemler
  sıradaki okumada yenilenir, nota "Paraşüt'te bekleyen değişiklik yazıldı" eklenir; değişiklik Paraşüt'te geri alınırsa
  "kayıt Paraşüt'teki ile aynı, bekleyen değişiklik kalmadı".
- **Tevkifatlı e-faturada boş KDV** (aynı kural, `applyEInvoice`): tevkifatlı e-faturaya bağlı elle girilmiş ya da içe
  aktarılmış kaydın boş KDV'si belgedeki KDV'yle dolar (indirilecek KDV tevkifatı ancak böyle görür). Kaydın ayı
  kapalıysa ve doldurma ayın KDV'sini değiştirecekse KDV yazılmaz: not "Tevkifatlı e-faturasındaki KDV kayda yazılacak
  (KDV 100,00 ₺ → 200,00 ₺); … dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor …" der, kayıt kontrol bekler,
  işlem geçmişine bir kez yazılır; e-fatura bağı yine kurulur (tarih ve tutar aynıysa). Ay açılınca sonraki eşitleme
  KDV'yi yazar, nota "Paraşüt'te bekleyen değişiklik yazıldı" eklenir (yönetici sözün başını silmiş olsa da; kayıt ilk
  kez bağlanacakken tarihi farklıysa başı silinmiş söz bağlanışındır: bağ beklerken "yazıldı" denmez, bağlanınca denir); KDV ay
  açıkken elle girildiyse "bekleyen değişiklik kalmadı". KDV hâlâ boşken doldurma yapılamıyorsa (e-faturanın tutarı
  değişti) söz bekler. Kayıt ilk kez bağlanırken tarihi ya da tutarı da farklıysa bağlanışın kuralı bekletir, onun notu
  KDV'yi de söyler; ay açılınca bağ ve tutar yazılır, KDV de dolar.

### Paraşüt'te kalkan fatura ve kapalı ay

- **Paraşüt'te kalkan fatura** (iptal edilen, silinen, sonradan satış iadesi olduğu anlaşılan, iade e-faturası
  reddedilen): kayıt kapalı ayda sayılıyorsa eşitleme ona **hiç dokunmaz**: silmez, Paraşüt bağını çözmez, kalemlerine
  ve ödeme durumuna dokunmaz; ayın rakamı değişmez. Kayda bir kez not düşülür, işlem geçmişine bir kez "Kapalı aydaki
  fatura korundu" yazılır. Not, ay açık olsaydı ne olacağına göre üç türlüdür:
  - **Panelde silinecek kayıt** (Paraşüt'ten açılmış, başka belgeye bağlı değil): "Paraşüt'te iptal edildi; Ekim 2026
    dönemi kapalı olduğu için panelde silinmedi, ayın rakamı değişmedi. Kaldırmak için Ayarlar › Dönem kapanışı'ndan
    ayı açıp kaydı silin"; kayıt kontrol bekler. Ödenmemiş görünüyorsa nota "Ödenecekler listesinde görünse de
    ödemeyin" eklenir: kayıt silinmediği için ödenecekler listesinde (Hatırlatıcılar, günlük özet, Tedarikçiler'in
    açık borcu) **görünmeye devam eder**, ayrıca işaretlenmez. Ay açılınca kayıt elle silinir; eşitleme faturayı yeniden
    görürse (son 75 gün içindeyse ya da ödenmemiş eski faturaysa) kendisi de kaldırır, görmezse (eski ve ödenmiş) kayıt
    elle silinmeli.
  - **E-faturası duran kayıt** (gider faturası içeri alınmış bir e-faturadan; yalnız gider faturası silindi ya da
    iptal edildi): ay açıkken de silinmez, e-fatura duruyor, borç da duruyor. Not: "Paraşüt'te gider faturası silindi;
    e-fatura duruyor, kayıt kalıyor. Ekim 2026 dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı"
    (silme öğüdü yok, kontrol istenmez). Ay açılınca eşitleme yalnız gider faturasının bağını çözer; e-fatura yeniden
    içeri alınırsa kayıt yeni gider faturasına bağlanır.
  - **Elle girilmiş ya da içe aktarılmış kayıt**: ay açıkken de silinmez. Not: "Paraşüt'te iptal edildi — kontrol edin
    (Ekim 2026 dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı)"; kayıt kontrol bekler. Ay açılınca
    eşitleme yalnız bağı çözer.

  Kapanıştan sonra düşmüş, karar bekleyen kayıt ve "Bu aya al" kararıyla açık aya alınmış kayıt kapalı ayın hesabında
  olmadığı için her zamanki gibi kalkar; "Kapalı aya işle" kararı verilmiş kayıt korunur. Kapalı aylar her kalkışta
  yeniden okunur: eşitleme sürerken kapatılan ay da korunur.

### E-fatura belgesinden kalem okuması

- **E-fatura belgesinden kalem okuması** (aynı kural, `src/server/parasut/lines.ts` › `readEInvoiceLines`): e-faturaya bağlı,
  Paraşüt gider faturası olmayan kaydın kalemleri imzalı belgeden okunur (e-faturadan açılmış kayıt, e-faturaya bağlanan elle
  girilmiş ya da içe aktarılmış kayıt, belgesi geçici hatayla yeniden denenen kayıt). Kaydın sayıldığı ay kapalıysa ve belge
  kaydın kalemlerini (stok partileri, alınan miktar), tevkifatla KDV hariç tutarını ya da kalemlerden seçilen kategorisini
  değiştirecekse hiçbiri yazılmaz, kayıt okunmamış kalır: not "E-fatura belgesindeki kalemler kayıttan farklı (KDV hariç
  28.200,00 ₺ → 30.000,00 ₺, kalemler: giren …); Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor …"
  der, kayıt kontrol bekler, işlem geçmişine bir kez "Kapalı aydaki fatura korundu" yazılır. Belge ay açılana dek yeniden
  istenmez; Paraşüt sayfasının "sırada" sayısına da girmez, öbür faturaların okunmasını bekletmez. Ay açılınca sonraki okuma
  (eşitleme ya da **Kalemleri şimdi oku**) kalemleri ve tutarı yazar, nota "Paraşüt'te bekleyen değişiklik yazıldı" eklenir;
  kayıt bu arada belgeyle aynı olduysa ya da Paraşüt belgeyi artık vermiyorsa (kalem yazılmaz) "kayıt Paraşüt'teki ile
  aynı, bekleyen değişiklik kalmadı". Yönetici sözün başını silmişse de ay açılınca okuma sözü sonuçlandırır. Belge kayıttakiyle aynıysa
  (ayın rakamı değişmeyecekse) kapalı ayda da okunur: vade, vergi no gibi ayın rakamına girmeyen alanlar yazılır. Kapanıştan
  sonra düşmüş, karar bekleyen kayıt kilitli değildir; okunan kalemleri ürün bağlantılarını (fiyat önerisi, "mal alışı
  sayılmıyor" işareti) yine uygulatır. Kapalı aylar ve kayıt yazımın işleminde okunur; kilit sırası kapalı ay, kategori
  listesi, kaydın satırı.
  **Tek bekleyen söz**: kayıt notunda bir anda tek bekleyen değişiklik durur. Kayıtta eşitlemenin öbür yolunun bekleyen
  değişikliği varsa (tevkifatlı e-faturada boş KDV, e-faturadan açılmış kaydın e-fatura değişikliği) kalem okuması onun
  sözünü ezmez, ayrıca not düşmez: kayıt zaten bekliyor ve kontrolde, belge söz sonuçlanana ya da ay açılana dek istenmez.
  Tersi de geçerli: kalem okumasının bekleyen sözünü e-fatura eşitlemesi "bekleyen değişiklik kalmadı" diye sonuçlandırmaz
  (e-fatura listesi kalemleri göremez), onu okuma sonuçlandırır. Böylece art arda eşitleme aynı kayıtta notu değiştirmez,
  kaydı yeniden kontrole düşürmez, işlem geçmişine yeniden yazmaz (`tests/parasut-esitleme-db.test.ts`).

### Alınan miktar ve kapalı ay

- **Alınan miktar** (Tutarlılık'ın "alınan"ı, `src/server/parasut/sync.ts` › `recomputePurchaseQuantities`): fatura kalemi
  faturanın hesap gününün ayında sayılır. Kapanıştan sonra kapalı aya düşmüş, karar bekleyen faturanın kalemi hiçbir aya
  girmez; "Bu aya al" denenin kalemi karar gününün ayına girer (karar verilince hemen yeniden hesaplanır). Kapalı ayın alınan
  miktarı **donar**: eşitleme, bağlantı ya da çarpan değişikliği tek başına onu silmez, yeniden yazmaz; bağlantı kalmayınca
  da kapalı ayın satırları durur (tek istisna aşağıda: hammaddenin fiyat önerisinin kalkması). "Kapalı aya işle" kararı kapalı ayın alınan miktarına yalnız o faturanın kalemlerini ekler
  (elle yazılmış satıra dokunulmaz, "Alım yok (0)" satırının yerine faturadaki miktar yazılır). Ay yeniden açılınca o
  ayın alınan miktarı bugünkü bağlantılarla yeniden hesaplanır. Kapalı ay yokken sonuç eskisiyle aynıdır.
  **Fiyat önerisinin kalkması**: fiyatı onay bekleyen bağlantının bütün kalemleri her ayda alınanın dışında kalır
  ([PARASUT.md](PARASUT.md) 5b, "Fiyat onayı bekliyor"). Ay öneri beklerken kapandıysa (ya da kurala geçiş o sırada
  yapıldıysa) kapalı ayın donmuş satırında o kalemler yoktur. Bu yüzden öneri kalkınca (onay, red, geçersiz kalma,
  faturasının Faturalar'dan silinmesi ya da Paraşüt'te kalkıp eşitlemeyle silinmesi) o hammaddenin kapalı ay satırları da
  bir kez yeniden yazılır; ayın öbür hammaddeleri değişmez. Bu yazım o hammadde için ayı yeniden açmaya eştir: bugünkü
  bağlantılarıyla hesaplanır, kapanıştan beri silinen, çarpanı değişen ya da eklenen bağlantıları da kapalı aya yansır;
  öneri ayın kapanışından sonra açılmış olsa da. Yazılan, kapalı ayın donmuş rakamıyla ancak bağlantılar kapanıştan beri
  değişmediyse ve öneri kapanıştan sonra açıldıysa aynıdır. Hammaddenin yine bekleyen bir önerisi varsa (kararın geri
  alınması, daha yeni faturanın önerisi) ya da önerinin ürünü artık o hammaddeye bağlı değilse (bağlantı silinmiş,
  başka hammaddeye taşınmış) kapalı ay değişmez. Önerisi bekleyen hammaddeler her hesabın sonunda `integration_state`'te
  `parasut.purchaseHeld` ile tutulur; öneri nasıl kalkarsa kalksın sonraki hesap bunu görür, karardan sonraki hesap düşse
  de sonraki eşitleme yazar (`tests/parasut-kapali-ay-kalem-db.test.ts`).
  **Kurala geçiş (bir kez)**: bu kuraldan önce kapalı ayın satırı da her eşitlemede belgenin tarihiyle yeniden yazılıyordu;
  kapanıştan sonra düşmüş, karar bekleyen ya da "Bu aya al" denmiş faturanın kalemleri kapalı ayın satırında duruyor
  olabilir. Yayından sonraki ilk hesapta (eşitleme, bağlama, fiyat kararı ya da kapalı döneme düşen faturanın kararı) kapalı
  aylar dahil bütün aylar bir kez hesap günüyle yeniden hesaplanır, kapalı aylar ondan sonra donar; yoksa "Kapalı aya işle"
  aynı kalemi ikinci kez ekler, "Bu aya al" faturayı iki ayda sayardı. Yapıldığı `integration_state`'te
  `parasut.purchaseQuantityRule` ile işaretlenir ("Oturumu sıfırla" silmez). Elle yazılmış satırlara bu geçişte de
  dokunulmaz. İşaret tek yönlüdür: bu sürümden geri dönülür ve eski sürüm bir kez yeniden hesap koşarsa kapalı ayları
  yine belgenin tarihiyle yazar, yeni sürüm işareti görüp geçişi yinelemez. Bu yüzden geri dönülmüşse yeniden ileri
  alınmadan önce işaret silinir (`delete from integration_state where key = 'parasut.purchaseQuantityRule'`); sonraki
  ilk hesap geçişi yineler. Yayın Paraşüt eşitlemesi sürmüyorken yapılır ([DEPLOY.md](DEPLOY.md), geri dönüş).
  Bilinen: Tutarlılık'ın şube kipindeki alınan miktar (yalnız o şubenin faturaları) kayıtlı değil, her açılışta belgenin
  tarihiyle hesaplanır; dondurma ona uygulanmadı.

Paraşüt gider faturasından gelen değişiklik (ilk bağlanış ve yeniden içeri alınan e-faturanın yeni gider faturasına
bağlanması dahil), elle kaydın e-faturaya ilk bağlanışı, e-faturadan açılmış kaydın e-fatura değişikliği (kalemlerinin
yeniden okunması dahil), tevkifatlı e-faturada boş KDV'nin doldurulması, e-fatura belgesinden kalem okuması ve alınan
miktar yukarıdaki kuralla kilitlidir; eşitlemenin kapalı ayın rakamına kilitsiz yazdığı bilinen bir yol kalmadı.

### 2a. Kapalı aya yazım (L7, 4 Aralık 2026)

Faturaların ve harcamaların kilidine ek olarak kapalı aya **panelden** şu yazımlar reddedilir (ileti: "{Ay} dönemi kapalı; bu ayın
kayıtları değiştirilemez. Değiştirmek için Ayarlar › Dönem kapanışı'ndan dönemi açın."):

- **Stok sayımı:** sayım satırları ve ek kalemler (Stok sayımı ekranı, `saveStockCounts`, `saveStockExtras`; personelin ek kalemleri
  `saveStaffStockExtras`), sürekli stoğun "kalanları 0 say" işlemi ve geri alınması.
- **Ciro:** Satışlar'ın ay bilgisi (açık gün, POS cirosu, indirim, ödenmez), satış satırı ekleme / düzeltme / silme, satırın ve AsilPOS
  adının ürün eşleştirmesi, satırdan yeni ürün açma (panelde ya da siteden), eski ürün işareti (o ayın satırında).
- **Kasa raporu:** raporun yazılması ve silinmesi, kasa sayımının kilitlenmesi, AsilPOS gününün banka POS'u, ÖKC kümülatifinin
  temizlenmesi. Onaylar › Kasa: personelin düzeltme, silme ve geç rapor isteği kapalı ay için açılmaz; istek açıldıktan sonra ay
  kapandıysa onay reddedilir (ret ve kapatma serbest).
- **Kapalı gün:** "Kafe kapalıydı" işareti, personelin bildirimi ve bildirimin onayı; Özel günler'den kapalı gün ekleme ve silme
  (aralığın ilk günü kapalı aydaysa).
- **Vardiya planı (AS1-2, 4 Aralık 2026):** değişen hücresi kapalı aya düşen hafta kaydı bütünüyle reddedilir (Vardiya ekranı ve
  asistanın vardiya kartları; `saveShiftWeek`, haftanın kilidinden sonra aynı işlemde). Part-time ücreti Vardiya'dan sayılır:
  kapanmış ayın planı değişirse kapanıştaki rakamlar değişirdi.

**Kasanın gün paketi kabul edilir:** AsilPOS'un imzalı gün sonu ucu (`/api/pos/gun`) ve eski kasa döneminin çekimi bu kilide bağlı değildir;
kasa kapalı aya düşen günü yine gönderir ve panel kaydeder (eski sürüm kasalar da kopmaz). Kodda tek yardımcı:
`src/server/closed-period.ts › assertMonthOpen`; test `tests/donem-kapanisi-genis-db.test.ts`.

**Kilit yazımla aynı işlemde (4 Aralık 2026):** `assertMonthOpen(tx, ay)` yazımın kendi veritabanı işleminde çağrılır (ilk argümanı
işlemdir; tip başka türlü çağrıya izin vermez). Önce `donem.kapali` anahtarında paylaşımlı danışma kilidi alır, kapalı ayları ondan
sonra okur; ayı kapatan, yeniden açan ve kapalı aya karar yazan işlem aynı anahtarda özel kilidi alır (`lockClosedPeriodsForChange`).
Böylece okuma ile yazım arasında ay kapanamaz: kapanış, açık yazımların bitmesini bekler; kapanış sürerken başlayan yazım onu bekler
ve kapanmış ayı görüp reddedilir. Yazımlar birbirini beklemez. Kapatan işlem kilidi en çok 5 saniye bekler (`lock_timeout`;
Postgres'te bekleyen özel kilidin arkasına bütün yazımlar dizildiği için sınırsız beklese uzun bir yazım iki şubenin bütün
kayıtlarını durdururdu); süre dolarsa "Şu an panelde kayıt yazılıyor; birkaç saniye sonra yeniden deneyin". Kasa çekirdekleri
(`saveCashReport`, istekler, geç rapor, kör sayım, banka POS'u, ÖKC, kapalı gün) kilidi panelin verdiği `beforeWrite` kancasıyla
kendi işlemlerinin başında alır (dış işlem yok: işlem açıkken havuzdan ikinci bağlantı istenmez); kasanın imzalı yolu kanca
vermez. Ürünsüz AsilPOS satırlarının sonradan bağlanması (Satışlar'da eşleştirme, site kalemine bağlama) kapalı ayların
satırlarına dokunmaz (aynı işlemde, kapanışla sıraya girerek okunur). Yarış ve kilit süresi testleri aynı dosyada.

## 3. Hesaplar nerede okur

`src/server/data/dataset.ts` faturaları ve harcamaları `countedRecords` ile okur (bekleyen çıkar, alınan karar gününe
taşınır), FIFO partilerini `redateLots` ile. Modeli okuyan her ekran (Genel bakış, Gelir-gider, Analiz, Nakit planının
mal tahmini, dışa aktarım, muhasebe paketi) aynı kuralı görür. **Ödemeler** (vade, nakit planının fatura
satırları, Tedarikçiler'in kalan borcu) faturayı kendi tablosundan okur: bekleyen faturanın borcu ödeme listesinden
kaybolmaz. Faturalar listesi faturayı belgenin tarihiyle gösterir.

## 4. Ekranlar

- **Ayarlar › Dönem kapanışı** (`/panel/ayarlar#donem`, yalnız yönetici): kapalı döneme düşenler (Bu aya al, Kapalı aya
  işle), kapatılacak ay ve "Ayı kapat" (onaylı; pencere o ayın açık işlerini de söyler, § 4a), kapalı aylar (kim, ne
  zaman, bugünkü sağlama, değiştiyse uyarı, "Yeniden aç").
- **Zil** (yönetici, Fatura grubu): "Kapalı döneme düşen kayıt var: 2 fatura ve 1 harcama kapalı döneme düştü; hesaplara
  girmedi, kararınızı bekliyor."
- Kilitli düzeltmenin hatası: "Ekim 2026 dönemi kapalı; bu ayın kayıtları değiştirilemez. Değiştirmek için Ayarlar ›
  Dönem kapanışı'ndan dönemi açın."

## 4a. Ayı kapatmadan önce: ayın açık işleri (21 Aralık 2026; kod `src/lib/kapanis-oncesi.ts`, `src/server/actions/period-precheck.ts`; testler `tests/kapanis-oncesi.test.ts`, `tests/kapanis-oncesi-db.test.ts`)

Ay kapanınca o ayın kayıtları düzeltilemez ve stok sayımı kesinleşir (ay yeniden açılsa da geri alınmaz). Eksik bir
sayım ya da kontrol bekleyen fatura ay kilitlendikten sonra fark edilmesin diye **Ayı kapat** penceresi seçilen ayın açık
işlerini de söyler. Kapanışı engellemez.

- **Ne zaman okunur:** "Ayı kapat"a basınca pencere açılır ve yalnız seçilen ay için okuma istenir ("Kontrol ediliyor").
  Ayarlar sayfası açılırken okunmaz. Okuma sürerken onay düğmesi bekler; Vazgeç her zaman açıktır.
- **Hangi işler:** Genel bakış'ın "Bu ayın işleri" listesinden ayın rakamını değiştirenler: ay sonu stok sayımı, satış
  raporu, açık gün ve POS cirosu, faturalar (kontrol bekleyen fatura; Faturalar'da olmayan ya da iki kez sayılan kasa
  alımları), aylık harcamalar ve su faturası. Yalnız "Yapılacak" ve "Sorun var" durumundakiler gösterilir. Ödemeler bugüne
  bağlıdır, ayın rakamını değiştirmez: pencereye girmez. Paraşüt'ün son eşitleme durumu da bugüne aittir, pencere onu
  yazmaz (Paraşüt ekranı ve zil söyler). İşlerin metni ve kuralı Genel bakış'takiyle aynıdır; bu özellikle değişmedi.
- **Şube şube:** her açık, ana para birimli fiziksel şube (bugün Tuzla ve Marina) ayrı okunur ve kendi adının altında
  listelenir; satır, Genel bakış'ta o şube seçiliyken görünen satırın aynısıdır. Şubenin içinde sayım en üsttedir. Su
  faturası işletme genelidir (Gelir-gider'in SU GİDERİ satırı yalnız "Tümü"de yazılır): bir kez, "İşletme geneli"
  başlığıyla. Başka para birimli şube (Kenya) ve online kanal girmez.
- **Hiçbir şubenin görünümüne girmeyen faturalar:** şubesi seçilmemiş faturalar tek şube seçiliyken görünmez; işletme
  geneli faturalar da İşletme geneli kayıtlar "Yalnız not" kipindeyken (varsayılan) şubenin görünümüne girmez
  ([SUBE.md](SUBE.md) › Faturanın şubesi). Bunlar ayrıca, hafif bir sayımla okunur ve "İşletme geneli" başlığında bir
  **Faturalar** satırı olur: "N fatura kontrol bekliyor (şubesi seçilmemiş ya da işletme geneli)" ve "N faturanın şubesi
  seçilmemiş: şube seçiliyken hiçbir şubede görünmüyor". Bağlantı "Tümü" seçili Faturalar'ı o ayın kontrol süzgeciyle (kontrol bekleyen
  yoksa şubesi seçilmemişler süzgeciyle) açar. "Tutarla göster" kipinde işletme geneli fatura şubelerin görünümündedir,
  kontrol bekleyeni şube satırlarında söylenir (Genel bakış'taki gibi); işletme geneli satırı onu bir daha saymaz. Ay,
  faturanın hesaplarda sayıldığı gündür (kapalı dönem kararı varsa o gün). Ayda şubesi seçilmemiş fatura varken şubeye
  "fatura yok" satırı yazılmaz (fatura vardır, açık iş şubesini seçmektir); şubesi seçilince işletme geneli satırı
  kalkar, faturası olmayan şubede "fatura yok" yine yazılır.
- **Aylık harcamalar şube başınadır:** her ay girilmesi beklenen kategori, Genel bakış'ta o şube seçiliyken olduğu gibi,
  şubenin kendi kaydıyla ya da işletme geneli (şubesiz) kayıtla girilmiş sayılır. Bir şubeye yazılan kayıt öbür şubenin
  satırını kapatmaz; işletmenin tek gideriyse (ör. iki şubenin ortak reklamı) "İşletme geneli" olarak girilir, iki satır
  da kalkar. Kategorinin şubeye bakmadan tek satırla sayılması sahibin kararına bırakıldı (21 Aralık 2026).
- **Bağlantı:** her satırın bağlantısı ilgili ekranı o ay ve o şube seçili açar (su satırında "Tümü"); bağlantıya basınca
  pencere kapanır. Bağlantı dokunmatikte 44 piksel yüksekliğindedir.
- **Açık iş varsa** pencerenin bugünkü açıklamasının altında "Kapatmadan önce: N açık iş" listesi çıkar ve onay düğmesi
  **Yine de kapat** olur. **Açık iş yoksa** pencere bugünkü gibidir: aynı açıklama, **Ayı kapat**.
- **Okunamazsa:** bir şubenin okuması 8 saniyede bitmezse ya da düşerse not o şubeyi adıyla söyler ("Açık işler
  okunamadı: Marina"), öbür şubenin listesi yine gösterilir; işletme geneli faturaların sayımı okunamazsa not "İşletme
  geneli faturalar" der. İstek 15 saniyede dönmezse ya da düşerse "Açık işler
  okunamadı" yazar. İki durumda da ay yine kapatılabilir.
- **Yalnız okur:** kapanışın kendisi, sağlaması, yazdığı kayıt ve işlem geçmişi satırı değişmedi. Okuma hiçbir şey yazmaz,
  işlem geçmişine de yazılmaz. Yalnız yönetici; göç yok.

## 5. Reçete geçmişi

Reçeteyi (satırlar ya da hazırlama notu) değiştiren her kayıt `recipe_versions`'a bir sürüm yazar: kim, ne zaman,
nereden (Ürün kartı, Öneri onayı, Yeni ürün), önceki ve sonraki reçete (satır adları ve birimleriyle; malzeme sonra
silinse de okunur) ve tek satırlık özet ("Süt 200 ml → 220 ml; Karamel eklendi (10 ml)"). Reçete değişmediyse (yalnız
fiyat, ad, fire kaydedildi) sürüm yazılmaz. Yazanlar: `saveProduct` (ürün kartı), reçete önerisinin onayı (onaylayan ve
öneren), `insertProduct` (yeni ürün, kopya ve onaylanan yeni ürün önerisi; reçetesiz yeni ürün yazmaz).

Ürün kartında (`/panel/urunler/[id]`, yalnız yönetici) **Reçete geçmişi** kartı son 30 değişikliği gösterir; satıra
dokununca önce / sonra farkı açılır (Onaylar'daki fark tablosu). Geçmiş bu özellikten sonraki değişikliklerle başlar;
eski değişiklikler yalnız işlem geçmişinde (Ayarlar › İşlem geçmişi).

## 6. Kararlar (en tutucu, geri alınabilir)

- Kapalı aya düşen kayıt reddedilmez, beklemeye alınır (veri kaybolmaz; karar yöneticinin).
- Bekleyen kayıt hiçbir hesaba girmez (kapalı ayın rakamı değişmez, açık ayın rakamı da karar verilmeden şişmez).
- Faturanın şube seçimi kilitli değil: şirketin toplamı ve vergi değişmez; eski faturaların şubesini seçme işi sürüyor.
  Harcamanın şubesi kapalı ayda kilitli (seçme işi yok; tutucu olan).
- Paraşüt'te değişen eski fatura kapalı ayda **kilitlenir, onaya düşer** (sahibin kararı, Aralık 2026; önceden yalnız
  sağlama uyarısı çıkardı): tarih, tutar ve kalemler yazılmaz, notla kontrole düşer (yeni bir değişiklik yeniden düşer);
  onay ayı yeniden açmaktır, sonraki eşitleme yazar. İkinci bir onay kutusu açılmadı (kapalı ay kararları tek yerde: Ayarlar › Dönem kapanışı). Paraşüt'te
  kalkan fatura kapalı ayda silinmez, notla kontrole düşer (kaydı kaldırmak yöneticinin kararı); ödenmemişse ödenecekler
  listesinde kalır, not ödenmemesini söyler.
- Kapanış geri alınabilir (yeniden aç); kararlar işlem geçmişinde.
