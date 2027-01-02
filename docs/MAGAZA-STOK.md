# Mağaza stok belgesi (KP-46a, 11 Aralık 2026)

**Sahibe kısa özet.** Mağaza şubesinde (bugün Kenya'daki perakende şubesi) stok üç belgeyle değişir: **sayım** (raflar barkodla
okutulur, fark kasada hesaplanır, müdür onaylar), **mal kabul** (gelen koli okutulur, tamamlanınca kasa stoğa ekler) ve **stok
çıkışı** (hasarlı, kayıp, tedarikçiye iade ya da mağaza kullanımı). Bu adımda belgenin tabloları, kuralları ve panelin işlemleri
yazıldı; kasanın imzalı uçları KP-46b'de eklendi (§9); telefonla okutma ekranı ve ucu KP-48a'da (§10); bitirme ve onay ekranı
KP-48b'de (§11); mal kabul ve stok çıkışı ekranları KP-49'da (§12); dosyadan açılış sayımı KP-48c'de (§13); kimin ne gördüğü
ve yaptığı KP-56'da (§14); iç depolar ve depo transferi 21 Aralık 2026'da (§16). Tuzla'nın ve
Marina'nın stok sayımı, hammadde stoğu, Zayi, menüsü ve raporları hiç değişmez. Planın bütünü kasa deposunda
`docs/09-KENYA-PERAKENDE.md` (KP-46a satırı); panel ile kasa arasındaki sözleşme `docs/MAGAZA-STOK-SOZLESME.md` (KP-45; o
belge bu notun üstündedir, ayrıldığı yerde o geçerlidir).

## 1. Tablolar

Göç `drizzle/0130_magaza_stok_belgesi.sql`: yalnız ekleme (üç yeni tablo, kısıtlar, dizinler; önceki sürüme dönüş açık
kalır). Şema `src/server/db/schema.ts` `magazaStokBelgeleri`, `magazaStokOkutmalari`, `magazaStokBelgeSatirlari`. Kafe
tablolarına sütun ya da bağ eklenmedi.

**`magaza_stok_belgeleri`** (belge): şube (`on delete restrict`), tür (`sayim`, `mal_kabul`, `cikis`), durum, sürüm; sayımda
kapsam (`tam` ya da `bolum` ve kategori yolları, ya da yerin seçilen bölümleri: §16 › Bölüm sayımı; bitişte kategorilerin ürünleri `kapsam_urunler`'e donar), açılış sayımı işareti,
sayılmayanlar kararı (`degistirme`, `sifirla`); mal kabulde kaynak (`ithalat`, `tedarikci`, `duzeltme`), belge numarası,
tedarikçi adı; çıkışta neden (`hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`, `numune`, `diger`; `numune` göç 0144'ten); not; kasanın alanları (kasa
kimliği, eğitim kipi, listenin son verildiği an, son "bekliyor" bildirimi, dışarıda kalan, sonucun ve uygulamanın anı, tekrar
anahtarları); açma isteğinin numarası (`acma_islemi`, göç 0166, yalnız ekleme; §12 › Açma isteğinin numarası); asıl yöneticinin sildiği sayımda silinme anı ve silen (`silindi_at`, `silen_id`,
`silen_adi`, göç 0168, yalnız ekleme; §11 › Sayımı silme); kim ve ne zaman (açan,
bitiren, onaylayan ve adı, iptal eden ve nedeni, geri çeken ve nedeni). Kısıtlar türe göre durumu ve alanları sınırlar. **Yerde tek açık sayım:** `(branch_id, coalesce(depo_id, 0))` üzerinde kısmi tekil dizin (`tur = 'sayim' and durum in
('sayiliyor', 'kasada', 'incelemede', 'onaylandi')`, göç 0172): Mağaza ve her depo aynı anda ayrı sayılır (§10 › Birlikte sayım).
Onaylı ama kasada uygulanmamış sayım da yeri tutar; geri çekilince bırakır.

**`magaza_stok_okutmalari`** (okutma olayı): kimlik istemcinin ürettiği uuid ve birincil anahtar (iki kez gelen olay bir kez
yazılır), belge, ürün (perakende ürününe `restrict` bağ; bilinmeyen barkodda boş), ham ve normalleştirilmiş barkod, adet (sıfır
olamaz, eksi yalnız geri almada), geri alınan olay, bölüm, not, kişi ve adı, cihaz ve adı, olayın anı (cihazın saat farkı
düzeltilmiş), cihazın gönderdiği an, varış anı, geç gelen işareti, ürüne sonradan bağlandığı an (`baglandi_at`, göç 0151,
yalnız ekleme; §4 › Bekleyen barkod), elle barkod düzeltmesi (`duzeltme_id`, göç 0165; §4 › Barkodu düzeltme). Olay silinmez: elle düzeltme ve geri alma, geri alınan olayın
eksi eşini yazar. "Bu okutma geri alındı mı" `geri_alinan`'ın kısmi dizininden aranır (göç 0152, yalnız ekleme): sorguya yalnız
`g.geri_alinan = o.id` yazılır, belge koşulu eklenmez (planlayıcı belgenin dizinini seçip satır başına belgeyi tarayabilir).

**`magaza_stok_belge_satirlari`** (belgenin satırı, belge ve ürün başına): sayılan (olayların toplamı), ilk okutma (t*: geri
alınmamış en eski olay; geri alınan ve geri alan olay girmez), son okutma, kapsam dışı (kategori sayımında kategorilerin dışındaki
ürün), kasanın sonucu (beklenen, fark, hareket gördü, sayılmayan, kasada yok), satırın onay kararı ve kasada uygulanmama
nedeni. Satırlar bitişte, tamamlamada ve geç okutmada olaylardan yeniden kurulur; sayılırken ekran olaylardan canlı toplar.

Kasanın bildirimleri ayrı tabloya yazılmaz: her bildirimin tekrar anahtarı ve özü belgenin kasa sütunlarında (KP-46a'nın
hazırladığı) durur. KP-46b'nin tek göçü `drizzle/0131_magaza_stok_ozeti.sql` (yalnız ekleme): şube ve kip başına kasanın son
stok özeti, **`magaza_stok_ozetleri`** (birincil anahtar şube ve eğitim; an, neden, iş günü, `[ürün, adet]` bakiyeleri,
perakende kimliksiz ürün sayısı, kasa kimliği, tekrar anahtarı; şubeye `restrict` bağ). Kasanın bildirdiği stok seviyesi
tabloya değil, bağlantı bilgilerinin anahtar-değer deposuna (`integration_state`, `pos_kasa_stok:<şube>`) yazılır; kasaların
stok kimlikleri de orada durur (`pos_kasa_stok_kimlik:<şube>`: kimlik başına son belge çekimi ve denemenin temiz başlangıçla
bittiği an). Özete sonradan işlenen bakiyelerin anları da orada (`pos_kasa_stok_anlar:<şube>`; §9 › Eski bakiye yenisini ezmez).
Göç `drizzle/0157_deneme_devri.sql` (yalnız ekleme) belgeye `gercek_oldu_at`'i ekler: denemede uygulanan belgenin gerçek stok
sayıldığı an (§9 › Denemenin devri).

## 2. Durumlar

Saf durum makinesi `src/lib/perakende/stok-belgesi.ts` (`GECISLER`, `gecis`, `eylemYetkisi`, `okutmaKabulu`):

| Eylem | Tür | Kaynak durum | Hedef | Sürüm | Yetki |
| --- | --- | --- | --- | --- | --- |
| bitir | sayım | sayılıyor | kasada | artar | `stok.say` |
| tamamla | mal kabul, çıkış | taslak | onaylandı | artar | mal kabulde `stok.say`, çıkışta `stok.onay` |
| saymaya devam | sayım | kasada, incelemede | sayılıyor | artar | `stok.onay` |
| onayla | sayım | incelemede | onaylandı | artar | `stok.onay` |
| iptal | hepsi | sayılıyor, taslak, kasada, incelemede | iptal | artar | `stok.onay` |
| geri çek | hepsi | onaylandı | geri çekildi | artar | `stok.onay` |
| kasanın sonucu | sayım | kasada | incelemede | aynı | kasa |
| kasanın yeniden hesabı (`yeniden_hesap`, `egitim_degisti`) | sayım | onaylandı | kasada | artar | kasa |
| denemenin bitişi (`gecis`, `deneme_bitti`; yalnız denemede hesaplanmış sayım) | sayım | incelemede, onaylandı | kasada | artar | kasa |
| kasa uyguladı | hepsi | onaylandı, geri çekildi | uygulandı | aynı | kasa |

Okutma: açık belgede (sayılıyor, taslak) yazılır. **Geç okutma:** bitirilmiş ama onaylanmamış sayıma (kasada, incelemede) gelen
olay atılmaz, "geç gelen" diye yazılır, belge yeni sürümle kasaya döner ve kasanın farkı silinir (fark yeniden hesaplanır).
Satırlar yeniden kurulunca belge 12.000 satırı aşıyorsa ya da birimi okutmadan sonra metreye, kiloya çevrilmiş ürün içeriyorsa
kasaya gitmez: yeni sürümle **sayılıyor**'a döner ("Stok sayımı yeniden okutmaya açıldı" ve nedeni), Bitir'in denetimi yeniden
işler ("bölüm bölüm sayın", "okutmasını geri alın"). Onaydan sonra (onaylandı, uygulandı, iptal, geri çekildi) okutma
reddedilir: kişiye "Belge okutmaya kapalı (onaylandı, uygulandı ya da iptal edildi): bu okutmalar yazılmadı", işlem geçmişine
"Kapalı stok belgesine okutma geldi" (belge, durumu, cihaz; barkodların ve adetlerin belgenin sayfasında olduğu). Kuyruğu boşalmayan cihaz aynı gönderimi yeniden
dener: satır belge ve cihaz başına 24 saatte bir yazılır, gerçek kayıtları örtmez.

**Yazılmayan okutmalar** (0.163.0): kapalı belgeye gelen okutmalar artık yalnız sayıyla değil, barkoduyla saklanır
(`kasa_bildirimleri.yazilmayan`, göç yok; `yazilmayanlariYaz`, saf kural `src/lib/perakende/yazilmayan-okutma.ts`):

- Cihaz başına bir küme; kümede her ürün ya da bilinmeyen barkod **bir kez**, reddedilen okutmaların toplam adediyle. Geri alma
  eksi yazar, toplam sıfıra inebilir.
- Aynı gönderimin yeniden denemesi toplamı artırmaz: sayılan okutmaların kısa izi, satırı ve adedi kümede durur (cihaz başına en
  çok `YAZILMAYAN_IZ_EN_COK`, 1.000). Sınır yalnız izlere uygulanır, barkod hiçbir zaman atılmaz; sınırı aşan cihazın çok eski
  gönderimi yeniden gelirse adet bir daha eklenebilir, satır sayısı değişmez.
- **Elle adet düzeltmesi** (`adetDuzelt`): düzeltilen okutma da yazılmamışsa kayıttaki adedi düzeltilir (1 okutuldu, 50 yapıldı:
  kart 50 yazar; 0 yapıldı: satır kalkar). Telefona `belge_kapali` döner.
- **Geri alma açık belgenin kurallarıyla** sayılır: bir okutma belgede ve kayıtta toplam bir kez geri alınır, adedi tutmalıdır;
  asılı hiçbir yerde olmayan geri alma sayılmaz. Aynı okutmanın ikinci düzeltmesi bütünüyle düşer.
- **Belgeye giren işlem yazılmayanın yerine geçer:** yazılmayan bir düzeltmenin okutması, sayım yeniden açılınca belgede geri
  alınır ya da düzeltilirse eski düzeltme bütünüyle kayıttan kalkar (geri alması, yeni adedi ve o adedin sonraki düzeltmeleri).
  Yeni adedin izi bunun için düzelttiği okutmayı da tutar.
- **Sonradan belgeye giren okutma kayıttan düşer:** sayım kasaya ya da saymaya dönünce yanıtı kaybolmuş gönderim yeniden gelip
  yazılırsa aynı adet hem belgede hem kartta görünmez (`yazilmayanCikar`, belgenin kilidi altında).
- **Kasanın sınırı:** kasa okutmaları 100'erli parçalarla yollar ve `belge_kapali` yanıtından sonra kalan parçaları yollamaz; onların
  yalnız sayısı kasanın Denetim kaydındadır. Kasadan tam parça gelmişse kart yetkiliyi oraya yönlendirir (`KASA_OLAY_PARCASI`).
  Telefon bütün parçalarını yollar.
- Kişi adı yok; cihaz, telefonun ya da kasanın kendi adıdır. Belgenin durumu, sürümü, satırları ve toplamları değişmez, kasaya
  bir şey gitmez: kayıt yalnız bilgidir, düzeltmeyi yetkili yapar.
- Yalnız `stok.onay` görür: kapanmış belgenin sayfasında "Belgeye yazılmayan okutmalar" kartı (cihaz başına ürün, barkod, adet; ne
  yapılacağı `yazilmayanYolu`: artı ve eksi satırlar için ayrı cümle, belgenin türüne ve durumuna göre; iptal edilen ve geri
  çekilen belgenin eksi satırı için iş yoktur). Yeniden okutmaya açılan sayımda kart okutma ekranının üstünde, listesi katlı durur
  ve eksiklerin şimdi okutulmasını söyler. Belge listesinde "Yazılmayan okutma var" (`yazilmayanVar`). Personelin yanıtında anahtar hiç yoktur.
- Dosyadan eklenen satırlar girmez: onların reddi ekranda satır satır yazar, dosya elde durur.
- Bu sürümden önce reddedilenler geri getirilemez; o belgelerde kart çıkmaz.

**Kasanın "bekliyor" durumu** (`kasaDurumuYaz`; sözleşme › Panelde): yalnız kasaya giden belgeye (kasada, onaylandı) yazılır,
öbür durumda `belge_degisti`. Tekrar ölçüsü belge, sürüm, neden ve sayı: başka neden öncekinin yerine geçer; aynı nedenin yeni
sayısı (bekleyen ürünlerin bir kısmı indi) sayıyı yeniler, işlem geçmişine yazılmaz (`yeniden_hesap` ve `egitim_degisti`'de sayıya bakılmaz). Sürümü değiştiren her yazım (`yeniSurumle`: tamamlama,
bitirme, devam, onay, iptal, geri çekme, geç okutma, yeniden hesap) bildirimi siler; geri çekilmiş belgede "Kasa bekliyor"
kalmaz. Durum bildirimi belgeyi kasaya bağlamaz (kasa kimliğini liste yazar, KP-46b).

**Sürüm:** şubenin artan dizisidir; şube başına danışma kilidi (`pg_advisory_xact_lock`) altında şubenin en büyük sürümü + 1.
Kilit olmasaydı iki işlem aynı değeri alabilir ya da küçük değer büyükten sonra kaydedilebilirdi ve kasa, işaretini "işlendi"
saydıktan sonra gelen değişikliği kaçırırdı. Genel bir veritabanı dizisi aynı nedenle (işlemlerin kayıt sırası) ve yedekten
dönüşte geri gidebildiği için seçilmedi. Şubenin işareti en büyük sürümdür.

## 3. Kim ne yapar

Ekran ve eylem başına kesin tablo, şubesiz kişi, Bugün'ün mağaza kartı ve telefon alt menüsü: §14 (KP-56). Burada
yeteneklerin özeti:

| Yetenek | Kim | Ne |
| --- | --- | --- |
| `stok.say` | yönetici, müdür, personel | belge açmak, okutmak, elle adet düzeltmek, sayımı bitirmek, mal kabulü tamamlamak, liste ve belge |
| `stok.onay` | yönetici, müdür | onay ve sayılmayanlar kararı, saymaya devam, iptal, geri çekme, stok çıkışını tamamlamak; beklenen ve fark |

- Şubelerle sınırlı yönetici ([ROLLER.md](ROLLER.md#şubelerle-sınırlı-yönetici)) kendi mağazasında ikisini de taşır (onay,
  iç depolar ve maliyet dahil); başka mağazanın belgesi kimliğiyle de "Belge bulunamadı".
- Şubesiz personel hiçbir belgeye erişmez ("Hesabınızda şube yok…"); muhasebeci hiçbir yetenek almaz.
- Şube kapsamı tek mağazadır: "Tümü", kafe şubesi, stoğu kapalı mağaza reddedilir; kapalı şubenin belgesi okunur, yazılmaz.
- Mağazanın eylemleri şubeyi **belgeden** alır; müdür ve personel başka şubenin belgesini kimliğiyle de alamaz: yanıt belgesi
  hiç olmayanla aynı ("Belge bulunamadı").
- **Kör sayım:** beklenen miktar, fark, hareket gördü ve sayılmayan satırlar yalnız `stok.onay` sahibinin yanıtında; sayanın
  yanıtında anahtar hiç yoktur (`belgeGetir`). Liste hiçbirine beklenen vermez.
- **Onay:** sayılmayanlar kararı zorunlu, varsayılan yok ("Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla").
  Onaylanan ve sıfırlanacak satırlar birlikte en çok 12.000. Kasanın reddettiği (`ret`) sayılmayan satır kasanın sıfırlama
  listesinde olmadığı gibi sayılmayanlara, sıfırlanacaklara, değere ve işlem geçmişine de girmez (`sifirlamayaGirer`). Birimi sonradan metreye, kiloya çevrilmiş ürünlü sayım onaylanmaz
  (yetkili saymaya devam edip okutmasını geri alır).

## 4. Okutma kuralları

- Toplu gönderim en çok 200 olay; aynı kimlik gönderimde iki kez olamaz; daha önce yazılmış kimlik "yinelenen" sayılır.
- Barkod okutulan metinden kasanın kuralıyla normalleştirilir ve **belgenin şubesinin** kataloğuyla eşlenir (başka şubenin aynı
  barkodlu ürünü eşlenmez): önce tam eşitlik, yoksa aynı barkodun başka yazımı (12 haneli UPC-A ↔ 13 hane, 14 haneli koli
  kodu, UPC-E ↔ UPC-A; [BARKOD.md](BARKOD.md) › Aynı barkodun başka yazımı) yalnız tek ürün çıkarsa. O da yoksa **stok
  kodu**: barkodu olmayan, arşivde olmayan ürünün stok kodu (boşluk ve büyük-küçük harf ayırmaz; ekranda görünen, sondaki
  noktasız yazımı da bulunur) yalnız tek ürün çıkarsa. Barkodu olan ürün stok koduyla bulunmaz; teklik şubenin bütün ürünleri
  arasında aranır: yazılan kod barkodlu ya da arşivdeki bir ürününse benzer kodlu başka ürüne yazılmaz. İki ürün çıkarsa ya da
  hiçbiri bulunmazsa olay ürünsüz yazılır (bilinmeyen barkod); okunan ham kod olduğu gibi saklanır; sayımda bitişi durdurmaz (belgede listelenir),
  mal kabulde ve çıkışta tamamlamayı durdurur (o adet stoğa giremezdi). Ürün kataloğa eklenince ya da barkodu tanıtılınca okutma
  kendiliğinden eşleşir, yeniden okutulmaz (aşağıda, Bekleyen barkod); yanlış okutulduysa
  geri alınır ya da doğru ürüne geçirilir (aşağıda, Barkodu düzeltme).
- **Arşivdeki ürün** (kasada satılmayan) sayımda eşlenir ve sayılır (rafta durduğu bilgidir; kasa karşılığı yoksa satırı "kasada
  yok" işaretler, yetkili geri çeker ya da onaylar); mal kabulde ve çıkışta tamamlamayı durdurur. İçe aktarmanın geri alınmasıyla
  arşivlenen ürün bunun dışında: tanınmaz, okutması ürününü bekler (aşağıda, Bekleyen barkod).
- Metre ve kilo gibi kesirli birimli ürün belgeye girmez: olay başına "Bu ürün adetle sayılmıyor…" ile reddedilir, gönderimin
  kalanı yazılır. Birim okutmadan sonra katalogda değişirse Bitir, Tamamla ve onay ürünün adıyla durur ("…adetle sayılmayan ürün
  var (ad): okutmasını geri alın"); birim güncel katalogdan okunur.
- **Yerin bölümü** (`bolum_id`; §16 › Depo bölümleri, Mağaza'nın bölümleri): okutmaların anlattığı deponun, sayımda Mağaza'nın da bölümüdür. Okutmada numara varsa o deponun
  o bölümü (arşivdeki de; bulunamazsa bölümsüz), `null` ise bilerek Bölümsüz (sayımda `bolum` metni doluysa o adla bölüm: §16 › Bölüm adları), alan yoksa belgenin varsayılan bölümü. Geri alma ve
  elle düzeltme, düzelttiği okutmanın bölümünü taşır. Bozuk değer okutmayı düşürmez. Bölüm sayımında her okutma sayılan bir bölümündür. Bölümü olmayan yerde serbest "Raf notu" kalır.
- Barkod en çok 80 karakter; Unicode düzeltmesinde uzayan barkod yalnız o okutmayı düşürür ("Barkod çok uzun…").
- Bir ürünün (bilinmeyen barkodda barkodun) belgedeki toplamı en çok 1.000.000: aşan okutma reddedilir ("Bu ürünün belgedeki
  toplamı … aşıyor"), geri alma yer açar. Satırın sayılanı ve okumadaki toplamlar tam sayı sütununa sığar; bilinmeyen barkodun
  toplamı yine de bigint okunur.
- Geri alma: geri alınan olay bu belgede olmalı, bir kez geri alınır, adet onun eksisi olmalı; geri alma geri alınmaz. Elle
  düzeltme (`adetDuzelt`) geri alma ve yeni adetli olayı birlikte yazar ya da hiçbirini.
- Olayın anı `zaman + (varış − gönderim)`, varıştan sonraya ve **belgenin açılışından önceye** düşmez (sözleşme › Saat ve
  sıra; dosyadan yüklenen açılış sayımı, KP-48c, bu sınıra bağlı değil: dosya yolu alt sınır uygulamaz, olayın anı dosyadaki an, §13). Saati kuyruktayken düzelen cihazın eski olayı (yanlış saatle kuyruğa girdi, doğru
  saatle gönderildi) yoksa yıllar geriye gider, t*'ı belgeden önceye çeker ve kasa beklenen(t*)'ı o anda hesaplardı (fark sayılanın
  tamamı çıkardı). Açılışa çekilen olay işlem geçmişine düşer ("Okutmanın anı belgeden önceydi"); cihazın saati
  `istemci_zamani`'nda saklanır.

**Şubeyi kilitlemeyen belge:** kasada karşılığı olmayan ürünlü sayım kasada "kasada yok" ve "bekliyor" bildirimiyle kalır;
yetkili geri çeker, sayım şubeyi bırakır ve yeni sayım açılır (test: "kasada karşılığı olmayan ürünlü belge şubeyi
kilitlemez").

### Bekleyen barkod

Katalogda olmayan barkodla yazılmış okutma ürününü bekler. Ürün sonradan tanıtılınca (yeni ürün, ürünün Barkod ya da Stok kodu alanı,
satış birimi, arşivden alma, içe aktarma) okutma **aynı işlemde** ona bağlanır; yeniden okutmak gerekmez. Eşleme okutmanınkidir
(`barkodlariEsle`: tam eşitlik, yoksa tek ürüne çıkan başka yazım), yalnız aynı şubede. Elle yazılmış **stok kodu** da böyle bekler ve
barkodsuz ürüne bağlanır; kodun sonundaki nokta sayılmaz ("X" ile "X." aynı koddur). Barkodu olan ürün stok koduyla bulunmaz. Stok kodunu
değiştirmek barkodu değiştirmek gibidir: sonradan bağlanmış okutma yeni sahibine geçer ya da yeniden bekler.

| Belgenin durumu | Ürün tanıtılınca |
| --- | --- |
| sayılıyor, taslak | okutma ürüne bağlanır; mal kabulde ve çıkışta Tamamla'nın engeli kalkar |
| kasada, incelemede | bağlanır; geç okutmanın yolu işler (`bitmisSayimiYenile`): satırlar yeniden kurulur, belge yeni sürümle kasaya döner, kasanın farkı silinir; sınır ya da birim engeli varsa sayım yeniden okutmaya açılır |
| onaylandı, uygulandı | dokunulmaz; ürünü tanıtan kişiye kodun hangi belgede kaldığı ve stoğa girmediği yazılır. Uygulanmış tam ya da kategori sayımındaysa adedi **Sayımları topla** ile stoğa alınır (aşağıda, Önceki sayımları toplama) |
| iptal, geri çekildi | dokunulmaz, söylenmez |

- Okutmanın yalnız ürünü ve `baglandi_at`'i değişir: adet, an, barkod, kişi, cihaz ve "geç gelen" işareti aynı kalır. Okutma ile
  geri alması birlikte bağlanır; okutmalarının hepsi geri alınmış kod bitmiş sayımı kasaya geri göndermez.
- **Bekler:** metre ve kilo gibi adetle satılmayan ürünün okutması (birim adede çevrilince bağlanır) ve ürünün belgedeki toplamını
  1.000.000'un üstüne çıkaracak kod. Birim yüzünden bekleyen kod, ürünü kaydedene ve içe aktarana nedeniyle söylenir: okutma geri
  alınır ya da yanlışsa birim düzeltilir.
- **Elle adet düzeltmesi** okutmanın bugünkü ürününde kalır: barkodu bu arada üründen alınmış ya da başka ürüne geçmiş olsa da
  (bitmiş sayımda okutmalar barkodla taşınmaz). Yalnız ürününü bekleyen okutma barkoduyla yeniden eşlenir.
- **Yanlış tanıtma:** barkod üründen alınır ya da başka ürüne geçerse, okutmaya açık belgede sonradan bağlanmış okutmalar yeni
  sahibine geçer ya da yeniden bekler. Okutulurken eşleşmiş okutmaya dokunulmaz. İçe aktarma geri alınınca eklediği ya da
  arşivden aldığı ürünün stok kullanımı yalnız böyle okutmalarsa ve belgeleri hâlâ okutmaya açıksa okutmalar yeniden bekler, ürün arşivlenir (önizleme aynı
  kararı verir); başka kullanımı olan ürün bugünkü gibi atlanır.
- **Geri alınan içe aktarmanın ürünü tanınmaz** (`geriArsivlenenOku`: geri almayla arşivlenmiş ve o günden beri dokunulmamış):
  her belgede, içe aktarma hiç yapılmamış gibi. Aynı kodun eski okutması da yenisi de, adet düzeltmesi de bekler; bir kod aynı
  belgede arşivdeki ürünle bekleyen okutma arasında bölünmez ve ürün stoğa sessizce girmez. Telefonun sözlüğünde yoktur, dosyadan
  açılış sayımında satırı bilinmeyen sayılır. Ürün yeniden içe aktarılınca ya da elle arşivden alınınca bekleyenlerin hepsi
  birlikte bağlanır. Kasanın ürün kimliğiyle ama stok koduyla ya da barkodsuz gönderdiği okutma beklemez, arşivdeki ürününde
  kalır (barkodla yeniden bağlanamazdı; mal kabulde "arşivde" engeli görünür). Okutulan kod artık başka bir ürünün barkoduysa
  (içe aktarma arşivdeki kopyanın barkodunu satıştaki ürüne geçirdi: [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §10.15) okutma,
  kasa hâlâ kopyanın kimliğini gönderse de o ürüne yazılır. Elle arşivlenen ürünün okutması ürüne yazılır (§4 › Arşivdeki ürün).
- **Son eşleme:** Bitir ve Tamamla kendi belgesinin bekleyenlerini denetimlerinden önce aynı kuralla bir kez daha eşler
  (Tamamla'nın önizlemesi de aynı sonucu gösterir).
- **Sonuç:** ürünün sayfasında (kayıttan ve arşivden almadan sonra) ve içe aktarmanın sonucunda "Bekleyen 12 okutma 2 belgede bu
  ürüne eşleşti" (şubenin dilinde). Barkodu değiştiği ya da silindiği için ürününü yitiren okutmalar da sayısıyla: "Daha önce
  eşleşmiş 3 okutma ürününü yitirdi ve yeniden beklemeye döndü".
  İşlem geçmişine belge başına bir satır: "Bekleyen okutmalar ürüne eşleşti" ya da "Eşleşen okutmalar yeniden bekliyor". Hiçbir
  cümlede beklenen, stok ve maliyet yoktur. Bekleyen yoksa yanıt ve ekran aynıdır.
- **Bitmiş sayımın bilinmeyen barkod listesi** ürünü eklemenin o sayımda ne yapacağını durumuna göre söyler (`BilinmeyenHali`): onaydan önce
  kendiliğinden eşleşir; onaylanmışsa sayım değişmez, adet Sayımları topla ile ya da yeniden sayarak alınır (toplamada seçilemeyen
  sayımda yalnız yeniden sayarak); iptal ya da geri çekilmiş sayımda stoğa hiç yazılmamıştır, kasa yanıtladıysa o da toplamada seçilir; deneme sayımı toplanmaz. Ürünü sonradan eklenen
  barkodun altında "Artık ürünlerde: …" yazar, üstünde kaç barkodun ürünlerde olduğu.
- **Ürün ekle:** belgenin bilinmeyen barkod satırında (ürünü hâlâ yoksa) kataloğu yönetebilen kişiye barkodu dolu yeni ürün formu.
- **Kilit sırası** her yolda: şube (paylaşımlı) → (kasanın bildirimi, geri çekme, mal belgesinin tamamlanması ve sayımın onayı) bildirim sırası → açık belgeler (kimlik
  sırasıyla) → ürünler → sürümün danışma kilidi. Tanıtma,
  bekleyen olmasa da açık belgeleri ürün satırından önce kilitler: o anda yazılan okutma kaçmaz. Barkodu, stok kodunu ve birimi değiştirmeyen
  kayıt (ör. fiyat) belge kilitlemez. Yazılacak ürün satırı `for no key update` ile kilitlenir (`URUN_KILIDI`): `for update`
  olsaydı kasadaki sayımın satırlarını yeniden kuran tanıtma ile başka ürünün fiyatını yazan işlem birbirini kilitlerdi. İçe
  aktarmayı geri alma şubeyi `for no key update` ile kilitler: o sırada belge açılmaz ve okutma yazılmaz, stok kullanımı kesindir.

### Barkodu düzeltme

Kutunun üstündeki başka bir etiket (koli ya da kargo kodu) okutulduysa doğru ürün katalogdadır, kod değildir. Ürünü yeniden eklemek
ya da kodu ürüne barkod diye yazmak yanlış olur; okutmayı geri almak da yalnız okutan cihazdan yapılabiliyordu (29 Aralık 2026,
sahip). "Barkodu düzelt" o kodun belgedeki okutmalarını doğru ürüne geçirir (`src/server/perakende/barkod-duzeltme.ts`,
eylemler `src/server/actions/magaza-barkod-duzeltme.ts`, pencere `src/components/magaza/barkod-duzelt-penceresi.tsx`).

- **Nerede:** okutma ekranında, "Okutulan ürünler"in (sayımda "Sayılan ürünler"in) her bilinmeyen barkod satırında ve Son okutmalar'daki
  bilinmeyen okutmada. Sayım, mal kabul, stok çıkışı ve depo transferi; yalnız belge okutmaya açıkken (sayılıyor, taslak). Kasada, incelemede,
  onaylı, uygulanmış, iptal ve geri çekilmiş belgede düğme yoktur, sunucu da reddeder. Farkı incelenen sayımda bilinmeyen barkod listesinin
  üstünde önce "Saymaya devam"a basılması gerektiği yazar. Yetki elle adet düzeltmesininki: `stok.say`, o şubenin kişisi.
- **Ürünü seçme:** okutarak (el terminali, okuyucu, kamera), barkodunu ya da stok kodunu yazarak veya adıyla arayarak. Pencere açıkken
  okuyucuyu pencere dinler, ekranınki kapalıdır: okutulan barkod belgeye yazılmaz. Pencerenin kamerası sayfayı yenilemek zorundaysa
  (docs/BARKOD.md › Kamerayla okutma) aynı pencere kendi kamerasıyla yeniden açılır, ekranın kamerası açılmaz. Koduyla bulunan ürün
  doğrudan önizlenir. Arşivdeki ve adetle satılmayan (metre, kilo) ürün nedeniyle görünür, seçilemez; adla aramada arşivdekiler sondadır.
- **Önizleme:** ürünün adı, rengi, barkodu ve "7 adet bu ürüne geçer: 3 yerine 10". Sayılar yalnız bu belgede okutulanlardır; stok, beklenen ve
  fiyat yoktur (kör sayım). Onayda aynı sayılar gönderilir: arada okutma gelmiş ya da geri alınmışsa yazılmaz, yeni sayı gösterilir.
- **Ne değişir:** kodun belgedeki bekleyen okutmalarının hepsinde (bütün cihazların; geri alınmış olanlar geri almalarıyla birlikte) yalnız
  `urun_id` ve `duzeltme_id`. Adet, bölüm, an, kişi, cihaz ve okutulan kod aynı kalır; belgenin toplamı ve sürümü değişmez, kasaya bir şey
  gitmez (kasanın sözleşmesi aynı). Bilinmeyen satır kalkar, Tamamla açılır. Katalog değişmez.
- **Sonradan:** aynı kod yeniden okutulursa (bağlantısı kopuk telefondan geç gelse de) yeni bir bilinmeyen satırdır, ürüne kendiliğinden
  yazılmaz; yeniden düzeltilebilir. Kod sonradan bir ürüne tanıtılırsa düzeltilmiş okutma yerinde kalır (`baglandi_at` boş, `urun_id` dolu: Bekleyen
  barkod ona dokunmaz). Düzeltilmiş okutma tek tek geri alınabilir, adedi değiştirilebilir, bölümü değişebilir: işareti yeni satırlara taşınır.
- **Geri alma:** belge açıkken okutma ekranındaki "Düzeltilen barkodlar" listesinden (kod, adet, yapan). Okutmalar yeniden bilinmeyen olur; kod
  o arada bir ürüne tanıtıldıysa ona bağlanır ve bu söylenir. Düzeltmeden sonra yapılmış geri almalar ve yeni adetler de birlikte döner.
- **Belge kapanınca:** "Düzeltilen barkodlar" belgenin sayfasında salt okunur kalır (`duzeltilen-barkodlar.tsx`, `duzeltmeleriOku`): ilk
  okutulan kod, ürün, adet, yapan.
- **İki kez sayılmaz:** düzeltmenin ve geri almasının kimliğini istemci üretir. Yanıtı kaybolan istek aynı kimlikle yinelenir, ilkinin sonucu
  döner. İki kişi aynı anda düzeltirse belge kilidinde biri yazar, öteki kimin hangi ürüne geçirdiğini okur. Telefonda bekleyen okutma
  varsa önce o gider; gidemezse düzeltme de geri alma da başlamaz.
- **Baştan sayılan ürün** (§16 › Bölüm sayımı): "baştan say" denmiş ürüne, o andan önce okutulmuş kod geçirilemez (geçen adet
  kendiliğinden geri alınırdı); nedeni yazar.
- **Kayıt:** belgenin `barkod_duzeltmeleri`'nde (kimlik, kod, ürün, okutma, adet, kişi, an; geri alındıysa onu yapan) ve işlem geçmişinde: "Okutulan
  barkod düzeltildi" (eski kod → yeni ürün, adet) ve "Barkod düzeltmesi geri alındı". Belge başına en çok 200 düzeltme. Göç
  `drizzle/0165_barkod_duzeltmeleri.sql`: boş bırakılabilen iki sütun, hiçbir satır yazılmaz. Telefonun durum yanıtına iki isteğe bağlı alan
  eklendi: `duzeltmeler` ve son okutmada `duzeltildi`.
- **Testler:** `tests/barkod-duzeltme-db.test.ts` (`BARKOD_DUZELTME_TEST_DATABASE_URL`), `tests/yanlis-urun-db.test.ts`
  (`YANLIS_URUN_TEST_DATABASE_URL`), `tests/barkod-duzeltme.test.ts` ve `tests/bolunen-okutma.test.ts` (veritabanısız), tarayıcı denemesi
  `scripts/magaza-barkod-duzeltme-e2e.ts` (320, 390 ve 1280 px, iki dil, klavye gibi okuyucu, sahte kamera, kesik bağlantı).

**Yanlış okutulan ürün** (sahip, 29 Aralık 2026). Okutulan ürün katalogdadır ama yanlış üründür: okutmaları, istenirse bir kısmı ("10'un
4'ü"), doğru ürüne geçer. Aynı pencere, aynı yetki, aynı belgeler, aynı geri alma; yukarıdakilerin hepsi geçerlidir. Farkları:

- **Nerede:** "Okutulan ürünler"in ("Sayılan ürünler"in) her ürün satırında ve Son okutmalar'da tanınan okutmada "Ürünü düzelt". Son
  okutmalar'dan açılınca o okutmanın adedi ve bölümü hazır gelir. İncelemedeki sayımın fark listesinde önce "Saymaya devam"a basılması gerektiği
  yazar.
- **Adet:** kutuda hepsi yazar, azaltılabilir. Önizleme "4 adet geçer: bu üründe 10 yerine 6, öbüründe 3 yerine 7". Adet ya da bölüm değişince
  önizleme kalkar ve yenilenir. Belgenin toplamı hiç değişmez.
- **Hangi okutmalar geçer:** en yeni okutulandan başlanır. Geriye kalanın ilk okutma anı böylece aynı kalır (sayımda beklenen stok o ana
  bakar). Geri alınmış okutmalar geri almalarıyla eski üründe kalır.
- **Bölünen okutma** (`src/lib/perakende/bolunen-okutma.ts`): dosyadan ya da elle yazılan 10 adet tek satırdır. Bir kısmı geçecekse satır geri
  alınır ve yerine 6 + 4 yazılır: bölüm, not, barkod, kişi, cihaz ve anlar aynı. Geri alma satırının cihazı `duzeltme:<belge>`dir, cihaz
  listelerinde ve Son okutmalar'da görünmez. Bir düzeltme en çok bir okutmayı böler. Hangi okutmanın hangi parçalara ayrıldığı düzeltmenin
  kaydındadır (`bolunen`).
- **Birden çok bölüm:** bir kısmı geçecekse hangi bölümden geçeceği sorulur (Bölümsüz de bir seçenektir), sunucu bölümsüz isteği reddeder.
  Hepsi geçecekse sorulmaz: her okutma kendi bölümünde kalır. Bölüm sayımında bölümün adedi yazmaz; bölüm
  adetsiz sorulamaz.
- **İkinci kez geçmez:** düzeltmeyle gelmiş okutma yeniden düzeltilmez; pencere kaçının geçirilebileceğini yazar. Önce ilk düzeltme geri alınır.
- **Başka telefonda bekleyen geri alma:** bölünen okutmanın geri alması duran bütün parçalarını, her birini kendi ürününden geri alır; telefon tek
  yanıt ve iki ürünün toplamını alır. Bekleyen yeni adet 0 ise aynıdır; başka bir sayıysa hangi parçanın olduğu bilinemez, "bölündü" nedeniyle
  reddedilir ve telefonda görünür. Kameranın listesinde değişen adet geri alma ve ekleme olarak, ikisi aynı anla gider: aynı kural onda da
  işler, ikisi birlikte reddedilir (geri alıp sonra yeniden okutmak adet değişikliği sayılmaz); telefon ikisini ayrı gönderimlere bölmez.
  Reddedilen yeni adedin üstüne yapılan değişiklik sonraki gönderimle gelse de reddedilir, yoksa belgenin toplamı şişerdi. Belge kapandıysa
  ikisi de "yazılmayan okutmalar"a geçer; yeni adedin farkı duran parçaların toplamına göredir (kameradan gelende fark iki ürüne ayrı
  yazılır, toplamı aynıdır). Bölümü değiştirme parçalara uygulanır.
- **Dosyadan eklenen satır:** bölünse de dosyanın bir satırı sayılır. Dosya yeniden yüklenince yazılmaz; dosya geri alınınca parçaları da gider
  ve dosya yeniden yüklenebilir. Bir parçasını telefon geri aldıysa satır elle değişmiş sayılır.
- **İçe aktarmayı geri alma** (KP-21): okutmaları doğru ürüne geçmiş yanlış ürün, düzeltme durdukça belgede kullanılmış sayılır ve arşivlenmez;
  düzeltme geri alınınca okutmalar satıştaki ürüne döner.
- **Geri alma:** o düzeltmeyle geçen okutmalar eski ürününe döner. Sonradan okutulanlar yerinde kalır; bölünen satır birleştirilmez (toplam aynı).
- **Baştan say** (§16 › Bölüm sayımı): doğru ürüne "baştan say" dendiyse o andan önce okutulan geçirilemez; yanlış ürüne sonradan "baştan say"
  dendiyse eski okutmalarını geri getirecek geri alma yapılamaz. Nedeni yazar.
- **Kayıt:** düzeltmenin `kaynakUrunId`'si ve varsa `bolunen`'i aynı sütundadır, göç yoktur. İşlem geçmişinde "Yanlış okutulan ürün düzeltildi" ve
  "Yanlış ürün düzeltmesi geri alındı". Ürünün kodu sonradan başkasına verilse de düzeltilmiş okutma yerinde kalır.
- **Önceki sürüme dönüş:** 0.196.0'dan öncesi bölünen okutmayı bilmez: başka telefonda bekleyen geri alması "zaten geri alındı" diye reddedilir,
  yanlış ürünün düzeltmesi geri alınırsa okutmalar kodun sahibine (aynı ürüne) bağlanır. Toplam bozulmaz.

## 5. Veri katmanı ve eylemler

`src/server/perakende/stok-belgesi.ts` (yalnız sunucu): `belgeAc`, `okutmalariYaz`, `adetDuzelt`, `sayimiBitir`,
`belgeyiTamamla`, `saymayaDevam`, `acilisaCevir`, `sayimiOnayla`, `belgeyiIptalEt`, `belgeyiGeriCek`, `belgeleriListele`, `belgeGetir`,
`stokBelgesiVar`; kasanın bildirimlerinin belgeye yazımı `kasaSonucuYaz`, `kasaDurumuYaz`, `kasaUygulandiYaz` (imzalı uçları
KP-46b'de, §9; hataları `KasaBelgeHatasi` kodlarıyla: `perakende_degil`, `belge_yok`, `belge_degisti`, `baska_kasa`,
`belge_kapali`). Kasanın geç
"uygulandı"sı geri çekmeden sonra da yazılır ve "Geri çekme geç kaldı" düşer.

Her yazım tek işlem: şubenin satırı `for share` ile okunup iş türü, açıklık ve stok yeniden denetlenir (şube profilinin
kilidiyle yarışmasın), belge satırı `for update` ile kilitlenir (eşzamanlı iki onay ya da onay ile okutma sırayla işler,
ikincisi birincinin sonucunu görür), sürüm en son alınır, işlem geçmişi aynı işlemde yazılır. İşlem geçmişi (şubenin): "Sayım
açıldı", "Mal kabul açıldı", "Stok çıkışı açıldı", "Stok sayımı bitirildi", "Mal kabul tamamlandı", "Stok çıkışı tamamlandı",
"Stok sayımına devam edildi", "Stok sayımı açılış sayımına çevrildi", "Stok sayımı onaylandı", "Stok belgesi iptal edildi", "Stok belgesi geri çekildi",
"Stok sayımı silindi", "Silinen sayım geri alındı", "Stok
sayımına geç okutma geldi", "Stok sayımı yeniden okutmaya açıldı", "Kapalı stok belgesine okutma geldi", "Okutmanın anı
belgeden önceydi", "Bekleyen okutmalar ürüne eşleşti", "Eşleşen okutmalar yeniden bekliyor"; kasanınkiler "AsilPOS" adıyla.

Sunucu eylemleri `src/server/actions/stok-belgesi.ts`: ince sarmalayıcı, kapı `requireCan("stok.say")` ya da
`requireCan("stok.onay")`, `attempt` ile doğal hata. Telefonun sabit sözleşmeli okutma ucu KP-48a'da.

## 6. Kafeyi koruyanlar

- **Tarama testi** (`tests/stok-belgesi.test.ts`): tabloları ve veri katmanını yalnız şema, veri katmanı, eylemleri, şube
  düzenlemesi ve şube silme sayacı anar; kafenin stok sayımı ekranı, Zayi, hammadde stoğu, menü, bağlantı, dışa aktarım,
  muhasebe paketi, asistan ve MCP okumaz.
- **Altın test** (`tests/stok-belgesi-sabit-db.test.ts`): Tuzla, Marina ve "Tümü"nün menü ağacı (kenar çubuğu, palet, alt menü,
  sekmeler; üç rol), kafe stok sayımı ekranının verisi ve KP-20'nin dört dosyası (ürün listesi, menü ucu, bağlantı, profil
  kilidi) belge yokken üretilen dosyalarla aynı; Nairobi'ye katalog, sayım (geç okutma ve onay dahil), mal kabul ve çıkış
  yazılınca da aynı. Dosyalar taban dalda üretildi ve geçti.
- **Şube profili kilidi:** stok belgesi olan (iptal ve geri çekilmiş dahil) şubenin ülkesi, para birimi ve iş türü değişmez
  ("Şubede mağaza stok belgesi var: ülke, para birimi ve iş türü değişmez"); kataloğun kilidiyle aynı koşulla ve ondan sonra,
  yazım işleminde yeniden. Belgesi olmayan şubenin (Tuzla, Marina) yanıtı aynı.
- **Şube silme:** belgesi olan şube silinmez (bağlı kayıt sayısına girer).
- **Yedek:** üç tablo tam yedeğe kendiliğinden girer; kafenin dışa aktarımına ve muhasebe paketine girmez.
- **Asistan:** bu not geliştirici belgesidir, panel asistanının bilgi tabanına girmez. `docs/ROLLER.md`'deki `stok.say` ve
  `stok.onay` satırları ekran gelene dek (KP-48, KP-49) HTML yorumundadır: bilgi tabanı (`knowledge-data.ts`) taban daldakiyle
  aynı kalır, kafenin "barkod", "sayım" sorusunun yanıtı değişmez (`tests/stok-belgesi.test.ts` denetler).
- **Bağlantı sorusu ve hammadde uçları** (KP-46b, §9): kafe şubesinin bağlantı sorusunda mağaza stok tablosu hiç okunmaz,
  yanıt bayt bayt aynı; kafenin "Kasadan mal girişi" (`stok/malzemeler`, `stok/giris`) yalnız perakende şubeye 409
  `perakende_sube` döner, kafede yanıtı ve işlem geçmişi aynı (`tests/stok-kasa-sabit-db.test.ts`, taban dalda üretilip geçti).
- **Tarama testinin yol çözücüsü** uzantılı (`stok-belgesi.js`, `.ts`) ve `/index` içe aktarmayı da yakalar (tip denetimi
  `.js`'i kabul eder).

## 7. Testler

`tests/stok-belgesi.test.ts` (veritabanısız: her geçiş, yetki, şemalar, tarama, göç), `tests/stok-belgesi-db.test.ts`
(`STOK_BELGESI_TEST_DATABASE_URL`: kapı, yerde tek açık sayım ve yarışı, tekrar olay, bilinmeyen barkod, arşivdeki ürün, kesirli
birim, elle düzeltme, kör sayım, geç okutma, onay, onaydan sonra okutma, iptal ve geri çekme, iki onay, onay ile okutma, sürüm
yarışı, mal kabul ve çıkış, kasanın yeniden hesabı, şube kilidi, işlem geçmişi), `tests/stok-belgesi-inceleme-db.test.ts`
(`STOK_BELGESI_INCELEME_TEST_DATABASE_URL`: kasanın "bekliyor" durumu ve sürümle silinmesi, t*'ın alt sınırı, sonradan metreye
çevrilen ürün, geç okutmada 12.000 sınırı, uzayan barkod, toplam sınırı ve bigint okuma, listedeki bilinmeyen sayısı, kapalı
belgeye yinelenen gönderim), `tests/stok-belgesi-sabit-db.test.ts`. KP-46b: `tests/stok-kasa.test.ts` (veritabanısız: gövde
şemaları, imleç, seviye, uç kaynakları, senkron bütçesi, göç), `tests/stok-kasa-db.test.ts` (`STOK_KASA_TEST_DATABASE_URL`: her
uç, imza, şube, tekrar, sayfalama, sınırlar, eğitim, özet, bağlantı alanı, hammadde uçları, kasayı serbest bırakma),
`tests/stok-belgesi-korumalari-db.test.ts` (`STOK_KORUMA_TEST_DATABASE_URL`: yazılmayan okutmalar, ters sırada gelen bakiyeler,
personelin kaynak uyarısı, geri çekilen transfer), `tests/yazilmayan-okutma.test.ts` ve `tests/stok-ani.test.ts` (saf kuralları),
`tests/stok-kasa-sabit-db.test.ts` (`STOK_KASA_SABIT_TEST_DATABASE_URL`: kafenin bağlantı ve hammadde yanıtları, sorgu
günlüğü). KP-48a: `tests/magaza-sayim.test.ts` (veritabanısız: kuyruk, olay ve zarf denetimi, sözlük, kategori ağacı,
metinler, menü, kör sayım), `tests/magaza-sayim-db.test.ts` (`MAGAZA_SAYIM_TEST_DATABASE_URL`: uçların kapısı, kafe dalında sorgu
günlüğü, okutma, iki telefon, elle adet, sözlük ve ETag, kapalı sayım, açılış sayımı) ve tarayıcı denemesi
`scripts/magaza-sayim-e2e.ts` (§10 › Ölçüm). KP-48b: `tests/magaza-sayim-onay.test.ts` (veritabanısız: iki kez sayılmış olabilir,
geride kalan cihaz, cihaz adı, `kuyrukta`, sürüm, fark özeti, onay düğmesi, süzgeç ve sayfa, eylemlerin geçişlerle eşliği, hata
eşlemesi, metinlerin iki dilde eşliği, kör sayım kaynak taraması; KP-24b: farkın değeri, kesirli adet ve yuvarlama, Stok
özeti'yle aynı kural, para biçimi, fark listesinin değerli ve değersiz çizimi, ekranın para sınıfı),
`tests/magaza-sayim-onay-db.test.ts` (`MAGAZA_SAYIM_ONAY_TEST_DATABASE_URL`: Bitir'in cihaz listesi ve eski sürüm, fark
listesinin süzgeçleri, araması, sayfası, başka şube ve kafe, kör sayım değerle, onay ve yarışı, kasanın uygulaması, saymaya
devam, geri çekme, iptal, iptalden sonra gelen okutma; KP-24b: yöneticinin değeri, müdürün yanıtında ve sorgusunda maliyet
yok, onayın kaydında para yok, uygulanmış sayımda bugünkü maliyet, Türk lirası mağaza; açılış sayımı olmayan ilk sayımın uyarısı
ve çevrilmesi, uyarının çizimi `tests/magaza-acilis-uyarisi.test.ts`'te) ve tarayıcı denemesi `scripts/magaza-sayim-onay-e2e.ts` (§11 › Tarayıcı denemesi). KP-48c:
`tests/magaza-sayim-dosya.test.ts` (veritabanısız: başlık eşleme, zaman, adet, plan, kimlik, özet, metinler, yol, sayfanın
kapısı, sayım ekranındaki bağlantı, ekranın düzeni, kör sayım taraması), `tests/magaza-sayim-dosya-db.test.ts`
(`MAGAZA_SAYIM_DOSYA_TEST_DATABASE_URL`: yetki ve kafe, yazma, özet, geri alma, Bitir'in cihaz listesi, ölçüm) ve tarayıcı
denemesi `scripts/magaza-sayim-dosya-e2e.ts` (§13 › Testler). Sayılmayan ürünün satırı ve unutulan okutma:
`tests/sayilmayan-satir.test.ts` (veritabanısız: kural, iki dilde çizim, dokunma alanı) ve `tests/sayilmayan-satir-db.test.ts`
(`SAYILMAYAN_SATIR_TEST_DATABASE_URL`: iptal, deneme, Değiştirme ve Sıfırla baştan sona gerçek işlevlerle, özet ve kayıtlar öncesiyle
aynı, başka yer ve şube, sorgu sayısı, sıra ve sayfalar, iptal penceresi, sayanın ekranı). Onaylamadan önce bakılacaklar:
`tests/onay-noktalari.test.ts` (veritabanısız: kural, işaret, işlem geçmişinin eki, iki dilde çizim, Bitir'in kartı) ve
`tests/sayim-onay-uyarilari-db.test.ts` (`SAYIM_UYARILARI_TEST_DATABASE_URL`: her nokta iki yönüyle, prova senaryosu baştan sona,
rastgele geçmişler, deneme, yetki, eski sekme ve aynı anda iki onay; gerçek işlevler ve stok tutan benzetim kasası
`tests/helpers/sayim-kasasi.ts` ile).

## 8. Gelenler

Sayım onayı bildirimi (mağaza belgeleri: "onay bekliyor") geldi: zil ve telefon bildirimi [BILDIRIMLER.md › Mağaza
belgeleri](BILDIRIMLER.md#mağaza-belgeleri-onay-bekliyor-14-aralık-2026). KP-24b (farkın para değeri sayım onayında,
yalnız yöneticide) geldi: §11 › Fark listesi. Kasada KP-17 (iade ve değişim) geldi. KP-24a (Stok özeti ekranı) geldi: §15. KP-49 (mal kabul ve
stok çıkışı ekranları) geldi: §12. KP-48c (dosyadan açılış sayımı) geldi: §13. KP-56 (rol tablosu) geldi: §14; sahibin
yanıtını bekleyen sorular orada (müdür ürün ve fiyat yönetsin mi, kasiyer stok adedini görsün mü).

## 9. Kasa uçları (KP-46b)

Sözleşme `docs/MAGAZA-STOK-SOZLESME.md` (KP-45; alanlar, hata kodları, sınırlar orada; burada yalnız panelin uyguladığı biçim).
Uçlar yalnız AsilPOS'un imzasıyla (şubenin kasa anahtarı, sorgu imzaya girer) açılır, oturum ve önbellek yok. **Şube imzanın
şubesidir:** sorgudaki ve gövdedeki `sube` yalnız denetlenir (`wrong_branch`); başka şubenin belgesi kimliği bilinse de
`belge_yok`, listesi boş değil `perakende_degil` ya da kendi belgeleri.

| Uç | Dosya | İş |
| --- | --- | --- |
| `GET /api/panel/pos/stok/isaret?sube=` | `src/app/api/panel/pos/stok/isaret/route.ts` | Kısa stok sorusu: belgelerin işareti ve kasanın kaç saniye sonra yeniden soracağı (iş sürerken 3, durunca 15, iş yokken 60); belge vermez, yazmaz. Biten sayım ve onay kasaya birkaç saniyede bununla iner |
| `GET /api/panel/pos/stok/belgeler?sube=&kasa=&v=1&devam=` | `src/app/api/panel/pos/stok/belgeler/route.ts` | Kasaya düşen belgeler: `kasada` sayımlar ve `onaylandi` belgeler (önce mal kabul ve çıkış, onay anına göre; sonra sayım), açık sayım, mal kabul ve taslak stok çıkışlarının yalnız başlığı (depodaki belgede deponun adı `yer`; depo transferi girmez), şubenin işareti; 1 MB'ı aşacak sayfada `devam` imleci, her sayfada en az bir belge. Verilen belgeye ilk çeken kasanın kimliği ve çekildiği an yazılır; başka kasanın çektiği belge görünmez (adaylar kilitlenir: aynı anda çeken iki kasadan yalnız biri alır) |
| `POST …/stok/belge/sonuc` | `…/stok/belge/sonuc/route.ts` | Sayımın kasada hesaplanan farkı (beklenen, fark, sayılmayan, kasada yok); belge incelemeye geçer |
| `POST …/stok/belge/durum` | `…/stok/belge/durum/route.ts` | Kasa sayımı bekletiyor ya da yeniden hesaplatıyor (`yeniden_hesap`, `egitim_degisti`) |
| `POST …/stok/belge/uygulandi` | `…/stok/belge/uygulandi/route.ts` | Kasa belgeyi stoğa uyguladı (uygulanmayan satırlar nedenleriyle); gelen bakiyeler aynı kipin özetine işlenir |
| `POST …/stok/belge/olaylar` | `…/stok/belge/olaylar/route.ts` | Kasa bilgisayarında okutulan barkodlar panelin aynı belgesine (aynı olay kimliği bir kez); yanıt `yazilan`, `yinelenen` |
| `POST /api/panel/pos/stok/ozet` | `src/app/api/panel/pos/stok/ozet/route.ts` | Kasanın stok bakiye özeti (gün sonu, belge, deneme bitti): şube başına son gerçek ve son deneme |
| `GET /api/panel/pos/stok/uygulananlar` | `src/app/api/panel/pos/stok/uygulananlar/route.ts` | Bu kasanın uyguladığı belgeler, sayfalı; `belge` ile onaylı ve geri çekilmiş olanlar da (yalnız okur) |
| `POST /api/panel/pos/stok/gecis` | `src/app/api/panel/pos/stok/gecis/route.ts` | Denemenin devri: belgeler gerçek olur, sayımların beklenen miktarı ve farkı düzelir |

İş katmanı `src/server/asilpos/stok-belgesi.ts` (imza, sınır, hız, gövde; günlüğe tek satır: anahtarın şubesi, uç, belge, sürüm,
sonuç; gövde ve anahtar yazılmaz), veri katmanı `src/server/perakende/stok-kasa.ts` (liste, özet, bağlantı alanı) ve
`src/server/perakende/stok-belgesi.ts` (belgeye yazan bildirimler), saf kurallar `src/lib/perakende/stok-kasa.ts` (gövde şemaları
katı: sözleşmede olmayan alan `invalid`; imleç; seviye; sınırlar).

- **Denetim sırası:** anahtar yok 503, gövde sınırı 413 (liste 1 MB yanıt; sonuç, uygulandı, özet 1 MB; durum 4 KB; olaylar 64 KB
  ve 200 olay), imza 401, sorgudaki şube 409 `wrong_branch`, hız 429 ve `Retry-After` (liste ve bildirimler şube başına dakikada
  30; olaylar kasa kimliği başına dakikada 60), gövde 400 `invalid` ve `field`, gövdedeki şube 409 `wrong_branch`; sonra veri
  katmanı: şubenin iş türü perakende değilse mağaza tablolarına hiç gidilmeden 409 `perakende_degil` (kafe şubesinde sorgu
  yok), **tekrar anahtarı her öbür denetimden önce** (aynı anahtar ikinci kayıt açmaz, `tekrar: true`; durumda öncekilerin
  anahtarları da saklanır: eski anahtarın yeniden denemesi son nedeni geri çevirmez), stoğu kapalı 409 `perakende_degil`, belge yok 404, sürüm ya da durum değişti 409 `belge_degisti` (`durum`, `surum` ile), başka kasa
  409 `baska_kasa`, okutmaya kapalı 409 `belge_kapali`. Her bildirim tek işlem; işlem geçmişine "AsilPOS" adıyla.
- **Bağlantı sorusu:** yanıta `stok: { isaret, v }` yalnız şube perakende ve stoğu açıkken eklenir (belgelerin en büyük sürümü;
  belge yokken "0"). Karar şubenin zaten okunan satırından: kafede sorgu yok, alan yok, yanıt bayt bayt aynı. İşaret okunamazsa
  alan gitmez, yanıtın gerisi döner. Kasanın sorguda bildirdiği `stok` seviyesi (yoksa eski kasa) yanıttan sonra saklanır.
  Yeni zamanlayıcı ve itme yok: kasa listeyi işaret değişince çeker.
- **Kasanın stok desteği:** Bitir, tamamla ve onay kasanın son seviyesine bakar (`kasaStokDestegi`): kasa seviyesi düşükse
  "Kasanın sürümü stok belgesini desteklemiyor; kasa güncellenince kendiliğinden alır", seviye 0 ise "Kasada stok kapalı (şube
  profili kasaya henüz ulaşmadı)", kasa hiç bağlanmadıysa "Kasa panele henüz bağlanmadı: belgeyi kasa bağlanınca alır" uyarısı
  eylemin sonucuyla döner (`kasaUyarisi`); eylemi engellemez. Ekran KP-48 ve KP-49'da gösterir.
- **Numune (S-14, sözleşme seviyesi 2):** panelin seviyesi 2'dir (`STOK_SOZLESME_SEVIYESI`; bağlantı yanıtında `stok.v`). Çıkış
  nedeni `numune` yalnız kasanın son bildirdiği seviye 2 ve üstüyken açma formunda görünür ve `belgeAc`'ta kabul edilir
  (`numuneSeviyede`); değilse form "Kasa numuneyi henüz tanımıyor" der, sunucu reddeder. Belge listesi konuşulan seviyesi 1
  olan kasaya (`v=1`) numune çıkışını vermez ve kasa kimliğini yazmaz; kasa güncellenince seviye değişir, kasa listeyi bir kez
  çeker ve alır. Tamamlanmış numune çıkışı varken kasa seviye 1'e düşerse belge ekranı aynı uyarıyı gösterir. Kafe şubesinde
  hiçbir şey değişmez (bağlantı yanıtında `stok` yok).
- **Eğitim:** sonuç ve uygulandı belgenin eğitim kipini taşır; deneme özeti gerçek özetin yerine geçmez, her gerçek özet ve
  `deneme_bitti` deneme bakiyelerini siler. Özetin anı saklanandan yeni değilse yok sayılır (`tekrar`).
- **Eski bakiye yenisini ezmez** (0.163.0; `src/lib/perakende/stok-ani.ts`, `ozeteBakiyeIsle`, `ozeteDepoBakiyeIsle`): "uygulandı"
  bildirimi yolda bekleyip daha yeni bir bakiyeden sonra gelebilir. Belge yine uygulandı yazılır, bakiyesi özete girmez.
  - **Karşılaştırılan an:** bildirimin `an`'ı (kasanın belgeyi uyguladığı an; kasa yazar ve bağlantıda öğrendiği saat farkıyla
    panel saatine çevirir) ile o ürünün, depoda o depo ve ürünün, özete en son işlenen bildiriminin anı. Ürün özetten beri hiç
    bildirilmediyse özetin anı geçer. Ürün ve yer başına ayrı ayrı: bir bildirimin bir ürünü eski, öbürü yeni olabilir. Gerçek
    ve deneme özetinin anları ayrıdır.
  - **Eski** (kesinlikle küçük an): yok sayılır. **Eşit an:** yazılır, bugüne kadarki gibi (kasa aynı milisaniyede iki belge
    uygularsa sonra gelen geçerlidir).
  - **Saat farkı:** panelin saatinden ileri an şimdiye çekilerek saklanır; 10 dakikadan çok ileri an ve okunamayan an
    karşılaştırılmaz, bakiye yazılır, anı saklanmaz. Saklanan an panelin saatine göre gelecekteyse o da karşılaştırılmaz:
    bozuk saat sonraki doğru bakiyeleri durduramaz.
  - **Yinelenen bildirim** (aynı tekrar anahtarı) buraya hiç gelmez: `tekrar`, hiçbir şey yazılmaz.
  - **Anı olmayan bakiye** (bu sürümden önce işlenmiş, kaydı okunamayan) özetin anıyla karşılaştırılır; özetin anı da yoksa yazılır.
  - **Özetin anı ileriyse** (kasanın saati yeni düzeltilmiş): özetin panele geldiği an da saklanır (`varis`) ve kıyasta o geçer;
    özetten sonra uygulanan belgenin bakiyesi durmaz.
  - **Özet de geç gelebilir:** aynı kasanın, gelen özetin anından sonra bildirdiği ürün ve depo çifti saklanan miktarında kalır, anı
    yeni özete taşınır (`yeniBildirimleriKoru`); öbür bakiyeler özetten yenilenir.
  - Kasanın yeni özeti kalan bütün anları düşürür. Depodaki miktarı sıfırlanan ürünün anı durur: silinmiş çift eski bildirimle geri gelmez.
  - **Bildirim bu yüzden hiç reddedilmez:** kasanın yanıtı aynıdır; anların okunması ya da yazılması aksarsa bakiye eskisi gibi
    işlenir, günlüğe satır düşer.
- **Denemenin devri** (sözleşme seviyesi 4, `DEVIR_SEVIYESI`). Veri katmanı
  `src/server/perakende/stok-devir.ts`, arşivin biçimi `stok-kasa-cikti.ts` `arsivCikti`. `gecisiIsle` şubeyi ve ilgili bütün
  belgeleri kimlik sırasıyla kilitler; kasanın öbür bildirimleri bekler. Aynı mesaj yeniden, ters sırada, parça parça ya da
  iki istekle birden gelse de sonuç aynıdır: belge bir kez gerçek olur, ürünün düzeltmesini yalnız anı daha yeni mesaj korur
  (`duzeltmeleriIsle`), bir parçanın kasaya döndürdüğü sayımı onu anan parça önceki onayıyla geri alır (`devirdenGeriAl`);
  araya giren geç okutma ve barkod eşleşmesi saklanan onayı düşürmez (`devriTasi`), yalnız kişinin eylemi düşürür.
  İşlem geçmişine mesaj başına en çok bir satır, değişen bir şey yoksa hiç; adetler yazılmaz.
  **Bölümler:** gerçek olan depo belgesi aynı işlemde bölümlerine ayrılır (§16 › Depo bölümleri, "Deneme bitince"); ayrımdaki
  hata devri geri almaz. Testler `tests/deneme-devri-db.test.ts` (`DENEME_DEVRI_TEST_DATABASE_URL`), `tests/devir-bolumleri-db.test.ts`
  (`DEVIR_BOLUMLERI_TEST_DATABASE_URL`) ve `tests/stok-kasa.test.ts`.
- **Ortak kod** (sözleşme seviyesi 5, `ORTAK_KOD_SEVIYESI`; bağlantı yanıtı 5 der, `STOK_SOZLESME_SEVIYESI`): kodu iki panel ürününde
  olan kasa ürününün farkı yazılamazsa satırları "Uygulanmadı: kasada başka bir ürünle aynı" der (göç 0167 denetimi genişletir).
  Eski kasa `urun_yok` göndermeyi sürdürür, saklanmış satırlar değişmez. Duyuru 4'e indirilebilir; uçlar 5'i kabul etmeyi sürdürür.
- **Seviye duyurusunu geri almak:** `STOK_SOZLESME_SEVIYESI` 3 yazılıp yayımlanır, başka değişiklik gerekmez: testler duyurulan seviyeyi
  bu sabitten alır, sözleşme metni uçların kabul ettiği en yüksek seviyeyi (5) söylemeyi sürdürür. Yeni yazılan test de seviyeyi elle
  yazmaz (`STOK_SOZLESME_SEVIYESI`, `devirSeviyesinde`). Kasa sonraki bağlantı
  yanıtında seviye 3 konuşur; liste aynı biçimdedir. Uçlar 4 numaralı gövdeyi kabul etmeyi sürdürür (`seviyeGecerli`): kasanın
  bekleyen bildirimleri yazılır, `gecis` kasada 4 yeniden duyurulana kadar bekler. Hiçbir belge silinmez, gerçek olmuş belge gerçek
  kalır.
  - Denemesi süren kasada ekranlar "denemeyi henüz bitirmeyin"e döner (`devirSeviyesinde`: kasanın ve panelin küçüğü).
  - Denemeyi bitirmiş ya da denemede belge uygulamış kasanın belgelerine kasanın **kendi** seviyesi karar verir (`kasaDevirli`):
    seviye 4 bilen kasa stoğu korur, sıfırlayarak başlarsa `deneme_bitti` ile söyler. Devri bekleyen belge "yeniden girmeyin" demeyi
    sürdürür, açılış sayımı kapalı kalır. Test `tests/devir-geri-alma-db.test.ts` (`DEVIR_GERI_ALMA_TEST_DATABASE_URL`).
  - **Instant Rollback ile 0.158.0'dan önceki bir dağıtıma dönülmez.** O sürümler gövdede ve listede yalnız 1–3'ü tanır. Kasa konuşulan
    seviyeyi bağlantı yanıtından öğrenir (yaklaşık 10 dakikada bir) ve kuyruktaki gövdede saklar: 4 numaralı bildirim 400 alır,
    kasa 400'ü kalıcı sayıp o bildirimi bekletir. Sayım kasa adımında, uygulanmış belge "Kasaya gidiyor"da kalırdı ([DEPLOY.md](DEPLOY.md) §7).
- **Özet:** şube başına kilitle yazılır (ilk özette de: aynı anahtarla eşzamanlı yeniden deneme tek kayıt); bakiyelere ve
  uygulandının bakiyelerine yalnız şubenin kataloğundaki ürünler girer. Özetin anı panelin saatinden 10 dakikadan çok ilerideyse
  400 `invalid` (`an`): kasanın saati bozuktur, kabul edilse sonraki özetler "eski an" sayılıp özet donardı. Uygulandının ileri
  anı reddedilmez (uygulama her zaman yazılır), şimdiye çekilir.
- **Anlar ve sınırlar:** kasanın kendi saatiyle yazdığı anlar (özet, uygulandı) UTC'de 2000–2100 yılları arasında olmalı;
  cihazın saatiyle gelenler (telefon ve kasa olayının `zaman`'ı, `gonderim`) yalnız saklanabilir aralıkta (1–9999): saati
  sıfırlanmış telefonun (1970) okutması reddedilmez, panel saatine çevrilir. Dışı 400 `invalid` (veritabanına gitmez).
  Sayılmayanların kimlikleri tek dizi parametresiyle süzülür (yinelenenler dahil 65.534 bağ sınırına takılmaz). Sonuçta
  `sayilmayanlar`'ın sınırı yok (büyük katalogda 12.000'i aşar; belgenin 12.000
  satırı `satirlar` ve `sifirla` toplamıdır, onay denetler: aşarsa yalnız Değiştirme). Bitir, tamamla ve onay belgenin kasaya
  giden biçimini de ölçer (`src/server/perakende/stok-kasa-cikti.ts`): 1 MB'dan zarf payı (32 KB) düşülünce sığmıyorsa
  ("kasaya tek parça gidemeyecek kadar büyük") eylem geri alınır; uzun barkod ve stok koduyla 12.000 satır 1 MB'ı aşabilir.
- **Günlük:** uçların ve veri katmanının hata satırı sorgunun parametrelerini (kişi adı, barkod, kimlikler) taşımaz
  (`gunlukHatasi`: `describeError` ve `redactText`).
- **Kasayı serbest bırak** (kasa açılışı, `releaseTill`): perakende şubede uygulanmamış belgelerin kasa kimliği silinir, yeni
  kasa listeyi baştan alır; işlem geçmişine "Stok belgelerinin kasası bırakıldı". Kafede hiçbir şey yapmaz.
- **Hammadde uçları:** kafenin "Kasadan mal girişi" (`/api/panel/pos/stok/malzemeler`, `/api/panel/pos/stok/giris`) perakende
  şubeye 409 `perakende_sube` döner (sözleşme); kafede yanıtı aynı.

## 10. Telefonun okutma ucu (KP-48a)

Mağaza şubesinde (perakende, stok açık) kenar çubuğunda **Stok › Sayım**, telefonun alt çubuğunda ilk sırada **Sayım**
(`/panel/magaza/sayim`). Tuzla, Marina, "Tümü", yabancı kafe ve stoğu kapalı mağazada menüde yok, adres açılırsa tek cümlelik
boş durum çizilir ve mağaza tablolarına gidilmez (bilinçli: yönetici mağaza sayımındayken şubeyi Tuzla'ya çevirince 404 yerine
neden açılmadığını okur; kafe menülerinin hiçbiri bu adrese götürmez). Ekranlar ve sekme başlığı (`generateMetadata`,
`sayimSayfaBasligi`: "Stock count", "Start a count", "Count #7") kişinin dilinde, seçmemişse şubenin dilinde (`locale`; Kenya'da İngilizce); panelin
çerçevesi (kenar çubuğu, telefonun üst çubuğu ve alt menüsü, başlığın üstündeki grup adı) panelin ortak menü adlarını kullanır ve
kişinin seçtiği dildedir, seçmemişse Türkçe ("Sayım", "Kontrol", "Vardiya" gibi). Komut paletine, Yardım'ın ekran listesine ve asistana girmez (palet
`NAV_GROUPS`'tan kurulur; KP-48b ve KP-49'dan sonra, kafe paleti aynı kalacak biçimde `screenFeatureOn` kapısıyla).

- **Sayımlar:** durum, tür (tam, kategori, açılış), açan, açılış anı, sayılan ürün; "Start a count"; açık sayımı olan her yer
  için "Join count: <yer>" (depo yoksa "Continue counting"; sayılmıyorsa "Go to open count"). Her yerin açık sayımı varsa yenisi yok. Satırın Bitir, İncele, saymaya devam, iptal ve geri çekme düğmeleri
  KP-48b'de (§11).
- **Sayım aç:** tam ya da kategori (katalogdaki kategori yollarından ağaç; ara seviye seçilebilir, altındaki her yol kapsamdadır).
  **Açılış sayımı** yalnız `stok.onay` sahibine (yönetici, müdür) ve mağazada uygulanmış sayım yokken görünür; veri katmanı da
  denetler (`belgeAc`: "Açılış sayımını yalnız yönetici ve müdür açar", "Bu mağazada uygulanmış bir sayım var…"). Açık
  sayımı olan yer seçilince form yerine o sayıma katılma düğmesi durur; tek yer varsa sayfa doğrudan ona gider.
- **Sayım ekranı:** okutma kutusu ve klavye gibi okuyucu (KP-47a; aynı kodun tekrarı susturulmaz: aynı ürün art arda sayılır),
  son okutmalar (ürün adı sözlükten, bilinmeyen barkod ayrı işaretli, gönderilemeyen kendi nedeniyle), sayılan ürün ve adet,
  raf notu (telefonda hatırlanır, okutmaya `bolum` olarak gider), "Undo last scan", satırda elle adet (geri alma + yeni
  olay tek gönderimde; 0 okutmayı siler), bekleyen kuyruğun durumu. Metre ve kilo gibi kesirli birimli ürün telefonda uyarılır,
  kuyruğa girmez (sunucu da reddeder). Raf notu, sayım kasada uygulanınca ürünün son bilinen yeri olur
  ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §9.4); kutunun altındaki satır bunu ve başka rafa geçince değiştirmeyi söyler, son
  raflar düğmedir (§16 › Raf notları). Raf notu ve adet kutusu odaktayken DataWedge'in dize biçimiyle gelen kod da okutmadır
  (KP-47a kuralı: yazı kutusunda 8, 12 ya da 13 haneli sayı, adet kutusunda en az 6 karakter): kutuya yazılmaz, sayılır; bu
  kutular `data-barkod-yok` taşımaz. Okutma kutusunun yanındaki "Scan with camera" ("Kamerayla okut") düğmesi telefonun
  kamerasıyla okutur (KP-47b; [BARKOD.md](BARKOD.md) › Kamerayla okutma): okutma aynı yoldan sayılır, pencere açık kalır;
  aynı ürün karede kaldıkça bir kez, çekilip yeniden gösterilince yeniden sayılır. Mal kabul ve stok çıkışı ekranında da var.
- **Kör sayım:** sayfanın istemciye verdiği veri yalnız başlıktır; uçların yanıtında ve sözlükte beklenen, fark, stok, kasanın
  sonucu, maliyet ve fiyat **hiç yok** (yetkili için de: beklenen ve fark KP-48b'nin onay ekranında). Yasak anahtarlar
  `KOR_SAYIM_YASAK_ANAHTARLAR` (`src/lib/perakende/sayim-ucu.ts`); testler yanıtların bütün anahtarlarını tarar.

### Uçlar

Oturumla açılır (yol işleyicisi; proxy'nin dışında, oturumu kendisi okur), `stok.say` ister, önbelleğe alınmaz. POST yalnız
panelin sayfasından (Origin = Host). Sözleşme sürümü `v: 1` (`SAYIM_SOZLESME_SURUMU`). İş kuralı veri katmanında
(`okutmalariYaz`, `adetDuzelt`, §4); uç yalnız zarfı, kapıyı ve yanıtın biçimini yazar (`src/server/perakende/sayim-telefon.ts`).

| Uç | Dosya | İş |
| --- | --- | --- |
| `POST /api/magaza/sayim/olaylar` | `src/app/api/magaza/sayim/olaylar/route.ts` | Okutmalar (en çok 200) ya da tek elle düzeltme; olay başına sonuç ve gönderimin ürünlerinin güncel toplamı |
| `GET /api/magaza/sayim/belge?sube=&belge=&cihaz=` | `src/app/api/magaza/sayim/belge/route.ts` | Ekranın verisi: başlık, sayılan toplamlar, kategori sayımında kapsamdaki ürün sayısı, bu cihazın ve kişinin son 30 okutması |
| `GET /api/magaza/sayim/durum?sube=&belge=` | `src/app/api/magaza/sayim/durum/route.ts` | Belgenin yalnız durumu, sürümü ve kasanın son bekleme bildiriminin anı (mal kabul, çıkış ve transfer de); kasayı bekleyen sayfa kendini bununla yeniler. `&cihaz=` ile (okutma ekranı) belgede şu an okutan öbür cihazlar: kişi, cihaz, bölüm (Birlikte sayım) |
| `GET /api/magaza/sayim/sozluk?sube=` | `src/app/api/magaza/sayim/sozluk/route.ts` | Sayım sözlüğü: `[kimlik, barkod, ad, satış birimi, nitelik özeti, arşivde mi]`; ETag ile 304, `private, no-cache` |

**Gönderim (POST gövdesi):** `v`, `sube`, `belge`, `kisi` (telefonda kuyruğu yazan kişinin kimliği), `cihaz`
(`^[A-Za-z0-9_-]{8,64}$`, telefonda bir kez üretilir), `cihazAdi` (KP-48b'den beri tarayıcının tanıtımından model ya da
işletim sistemi, ör. "SM-A515F", "iPhone"; yoksa uç `User-Agent`'tan çıkarır), `gonderim` (telefonun saati, ISO), isteğe bağlı
`kuyrukta` (KP-48b: bu gönderimden sonra telefonda kalan okutma ve düzeltme sayısı; eski ekran göndermez, tanınmayan değer
atılır), ve `olaylar` ya da `duzeltme`:

- Olay: `id` (uuid, telefonda üretilir), `barkod` (zorunlu; geri almada geri alınanınki), `adet` (sıfırdan farklı tam sayı,
  mutlak değeri en çok 100.000; eksi yalnız `geriAlinan` ile), `geriAlinan` (uuid ya da null), `bolum` (en çok 40 karakter ya da
  null), `zaman` (telefonun saati, ISO).
- Düzeltme: `olayId` (düzeltilen okutma), `yeniAdet` (0 ya da artı tam sayı), `geriAlmaId`, `yeniOlayId` (yeniAdet 0 ise null),
  `zaman`.

**Yanıt (200):** `v`, `sonuclar[]` (`id`, `durum`: `yazildi` | `yinelenen` | `bilinmeyen` | `reddedildi`, `kod`, `metin`,
`urunId`), `ozet` (`urun`, `adet`, `okutma`, `bilinmeyen`), `urunler[]` (`urunId`, `sayilan`; yalnız bu gönderimin ürünleri,
**yinelenen olayınkiler dahil**), `bilinmeyenler[]` (`barkod`, `sayilan`), `belge` (`id`, `durum`, `okutmayaAcik`), `simdi`.
Bozuk olay yalnız kendisini düşürür; gönderimin kalanı yazılır. `urunId` olayın eşlendiği ürün (yazıldı ve yinelenende; bilinmeyen
barkodda null, reddedilende yok; sonradan eklendi, geriye uyumlu). Yinelenen olay da ürününü söyler ve o ürünün toplamı yanıta
girer: yanıtı kaybolan gönderimi yeniden yollayan (ya da kuyruğu başka sekmesi boşaltan) telefon ekrandaki toplamı ve ilerlemeyi
sunucuyla aynı tutar (`tests/magaza-sayim-db.test.ts`). İlerleme (farklı ürün, adet) her yanıtta ve ekranın her okunuşunda sunucunun
`ozet`'inden gelir, yani bütün cihazların saydığını gösterir; telefonda bekleyen okutmalar üstüne eklenir (`sayimIlerlemesi`).
Başka cihazın saydığı ve bu telefonun hiç görmediği ürün, sayılanlar listesine ekranın yeniden okunmasıyla gelir: yanıtın özeti
telefonun bildiği ürün ya da bilinmeyen barkod sayısını tutmuyorsa ekran en sık 30 saniyede bir yeniden okunur (`toplamlarEskiMi`).

**Olay başına red kodları** (`SAYIM_OLAY_REDLERI`): veri katmanınınkiler (`adetle_sayilmiyor`, `urun_yok`, `geri_alinan_yok`,
`geri_alinan_tutmuyor`, `zaten_geri_alindi`, `geri_alma_geri_alinmaz`, `barkod_uzun`, `toplam_cok`) ve uçta denetlenenler
(`belge_kapali`, `kimlik_gecersiz`, `barkod_yok`, `adet_gecersiz`, `bolum_uzun`, `zaman_gecersiz`, `gecersiz`). Kapalı sayıma
(onaylandı, uygulandı, iptal, geri çekildi) gelen okutma 200 ile `belge_kapali` reddedilir (telefon gönderilemeyenlere taşır);
bitirilmiş ama onaylanmamış sayıma gelen okutma "geç gelen" yazılır (§4).

**İstek hataları** (`SAYIM_ISTEK_HATALARI`; gövde `{ hata, metin }`):

| Kod | HTTP | Ne zaman | Telefon |
| --- | --- | --- | --- |
| `oturum_yok` | 401 | oturum yok ya da süresi doldu | kuyruk bekler, girişten sonra sürer |
| `yetki_yok` | 403 | `stok.say` yok, şubesiz personel, başka siteden POST | yeniden dener |
| `gecersiz` | 400 | JSON değil, zarf eksik ya da türü yanlış | partiyi gönderilemeyenlere taşır |
| `cok_buyuk` | 413 | gövde 256 KB'tan ya da 200 olaydan büyük | partiyi gönderilemeyenlere taşır |
| `sube_yok` | 400 | şube yok ya da "Tümü" | partiyi gönderilemeyenlere taşır |
| `perakende_degil` | 409 | şube kafe: mağaza tablolarına hiç gidilmez | yeniden dener |
| `stok_kapali` | 409 | mağazada stok kapalı | yeniden dener |
| `sube_kapali` | 409 | şube kapalı (yazılmaz; okunur) | yeniden dener |
| `belge_yok` | 404 | belge yok, sayım değil, başka şubenin (kimliğiyle de) | partiyi gönderilemeyenlere taşır |
| `baska_kullanici` | 409 | gövdedeki `kisi` oturumun kişisi değil | yeniden dener (o hesapla girilince gider) |

Kapı sırası: köken, gövde sınırı, JSON, zarf, oturum, yetki, şube (yalnız şubeler tablosu), kişi, belge. Sunucu hatası 500
`sunucu` (telefon yeniden dener); günlüğe yalnız hatanın türü yazılır.

**Sürümler arası uyum:** alan **eklemek** uyumludur (zarf tanınmayan alanı atar, olay yalnız sözleşmenin alanlarını alır; telefon
yanıttaki tanımadığı alanı yok sayar, tanımadığı red kodunu "Not recorded" (Türkçede "Yazılmadı") diye gösterir). Alan **silmek, adını ya da anlamını
değiştirmek yasaktır**: yeni sürüm yayına çıkınca açık sekmedeki eski ekran kuyruğunu eski biçimle gönderir (kuyrukta günlerce
kalmış okutma da). Kuyruğun saklama biçimi `KUYRUK_SURUMU` taşır; red kodu ve istek hatası silinmez, yenisi eklenir. Kırıcı
değişiklik gerekirse `v: 2` ile yeni biçim eklenir, `v: 1` en az bir sürüm boyunca kabul edilir.

### Kuyruk (telefonda)

Her okutma önce telefona yazılır, satır hemen çizilir, sonra gönderilir (`src/lib/perakende/sayim-kuyruk.ts`, depo
`src/components/magaza/sayim-depo.ts`). Depo IndexedDB (`asilpos-sayim`), açılamazsa localStorage; kayıt **kişi ve belge
başına** (`asilpos.sayim.kuyruk:<kişi>:<belge>`): aynı telefonda başka hesapla girilirse önceki kişinin okutmaları onun adına
kalır. Gönderim sırayı korur: önden en çok 200 okutma; elle düzeltme tek başına ve kendisinden önceki okutmalar yazılmadan
gitmez. Yanıt kimliğe göre işlenir (gönderim sürerken eklenen kaybolmaz; iki sekme aynı kuyruğu boşaltırsa uç aynı kimliği bir
kez yazar). Ağ hatası, zaman aşımı (15 sn), 5xx, 403, 409 ve 429 üstel geri çekilmeyle (2 sn'den en çok 5 dakikaya, rastgele
payla) yeniden denenir; 401'de bekler; 400, 404 ve 413'te parti "gönderilemeyenler" listesine kodu ve nedeniyle taşınır, bir
daha denenmez. Bağlantı gelince, sekme öne gelince ve her okutmada boşaltma yeniden başlar. Sayfa yenilense, sunucu yeni sürüme
geçse de kuyruk telefonda kalır ve açılışta gönderilir. Aynı kuyruğu başka sekme boşalttıysa (bu sekmenin bildiği bekleyen
depoda yok: `baskaSekmeIsledi`) ekran toplamları sunucudan yeniden okur.

**Sayfa hazır olmadan okutulan kaybolmaz:** kutu sunucunun HTML'iyle hemen görünür, ekran betikler inince dinlemeye başlar.
Aradaki tuşları ve dize biçimindeki metni `<head>`deki küçük betik (`src/lib/perakende/erken-okutma.ts`; yalnız okutma
belgesinin adresinde) tutar, ekran saklanan bölümü ve rafı geri getirince sırayla ve birer kez yazar; kabukta da böyledir. Bu
sırada kutuya basılan karakter, silme ve Enter ile okutmanın son eki (Enter, Tab) yalnız o betiğindir: kutunun ya da React'in
dinleyicisi de görürse okutma iki kez sayılır. Sağlaması tutmayan kod katalogda olabilir: sözlük okunana kadar, en çok 3 saniye
bekler, arkasındakiler de sırasını; kişi o arada bölüm listesini açar, bölüm değiştirir, bölümü bitirir ya da sayfadan çıkarsa
bekleyenler önce okutuldukları bölüme yazılır (sekme kapanırsa ya da sayfa yenilenirse yazılmaz). Başka belgeye geçilince tutulanlar
atılır. Sayfa hazır olmadan raf notuna dokunulmuşsa okutulan o kutuya yazılır, okutma sayılmaz.

**Telefonda kalan öbür kuyruklar** (`TelefondakiKuyruklar`, `src/components/magaza/telefondaki-kuyruklar.tsx`): kayıt belgenin
şubesini ve dilini de taşır (`sube`, `dil`; sonradan eklenen alanlar). Sayımlar listesi ve sayım ekranı telefondaki bütün
`asilpos.sayim.kuyruk:*` kayıtlarını tarar:

- Kişinin **kendi öbür sayımlarındaki** kuyruklar (sekme kapanmış, sayım iptal edilmiş ya da yenisi açılmış) açılışta, bağlantı
  gelince ve sayfa öne gelince arka planda aynı kurallarla gönderilir (yalnız aynı mağazanınkiler; başka mağazanın sayımı "o
  mağazayı seçin" der). Kapanmış sayıma giden okutma `belge_kapali` ile "yazılamadı" olur: kutuda "Count #13: 4 scans not
  recorded" ve sayımın ekranına bağlantı (orada nedeniyle listelenir, "Listeden kaldır" ile silinir). Kapalı belgeye okutma
  sessizce kaybolmaz, sessizce de yazılmaz.
- **Başka hesabın** bekleyen okutmaları gönderilmez (o kişinin adına yazılmaz: uç da `baska_kullanici` der); yalnız sayısı
  görünür: "N scans from another account are waiting on this phone: sign in with that account and open the count". O hesapla
  girilince Sayımlar ya da sayım ekranı gönderir.
- **Çıkış:** kişinin bu telefonda bekleyen sayım okutması varsa profil menüsünden çıkışta, kaydın dilinde sorulur (kuyruk
  silinmez; o hesapla yeniden girilince gider). Bekleyen yoksa soru yok: kafe hesaplarının çıkışı bugünkü gibi. Sorgu sayımın
  veritabanını açmaz (`varsaTara`: veritabanı hiç kurulmamışsa yalnız localStorage), 1,5 sn'de yanıt yoksa çıkış engellenmez;
  modül tembel yüklenir (kafe paketine girmez).

Sözlük sayım açılınca bir kez iner ve telefonda saklanır (ETag ile; değişmediyse 304): okutma satırı sunucuyu beklemeden çizilir,
eşleşmeyen barkod "bilinmeyen" görünür ve yine olay olarak gönderilir. Sözlükte arşivdeki ürün de var (rafta kalmış olabilir).
Sayım sürerken sözlük eskiyebilir (müdür bilinmeyen barkodu yeni ürüne bağlar): yanıt telefonun sözlüğünde olmayan bir `urunId`
söylerse, "bilinmeyen" diye çizilen kod ürünle yazılırsa ya da tanınan kod sunucuda bilinmeyen kalırsa (`sozlukEskidiMi`) sözlük
ETag ile yeniden istenir (en sık 30 sn'de bir); satır ve sayılanlar ürünün adıyla görünür. Belgenin okunan özeti sözlüğün
bilmediği bir ürün söylerse de (`sozlukToplamlaraGoreEskiMi`: bekleyen okutma ürüne bağlandı) aynısı olur; ekrana geri dönünce
özet yeniden okunur.
Sözlük sunucunun kuralıyla eşler (`okutmaBarkodu`, sonra `denkBul`): önce tam eşitlik, yoksa aynı barkodun başka yazımı
(12 haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E ↔ UPC-A) yalnız tek ürün çıkarsa; iki ürün çıkarsa "bilinmeyen".
Barkodu olmayan ürünler sözlükte ayrı bir isteğe bağlı listededir (`kodlar`; eski telefon okumaz): barkodla bulunmayan kod
orada stok koduyla aranır. Barkodlu ve arşivdeki ürünlerin bu listedeki bir kodla karışabilecek stok kodları da gider
(`kapaliKodlar`; yalnız kod, ürünü ve adı yok): telefon da onları başka ürüne eşlemez. Okutma kutusunun altında "Barkodu olmayan ürünün stok kodunu yazın" durur. Adı sözlükte olmayan
barkodsuz ürünün (arşivdeki) adı belgenin yanıtında gelir (`adlar`), o da yoksa "Ürün #…".
Telefon ve sunucu aynı ürünü söyler, sözlük boşuna yeniden istenmez. Katalogdaki barkod ve okunan kod değiştirilmez.

### Birlikte sayım (2 Ocak 2027)

Birden çok kişi aynı anda sayar, sayımlar karışmaz:

- **Aynı yer, tek sayım.** Mağaza'yı (ya da bir depoyu) sayan herkes o yerin açık sayımına katılır: "Join count: <yer>". Her telefonun okutması
  kendi kimliğiyle gider, iki kez gelen bir kez yazılır, toplam herkesinkidir. Kişi kendi bölümünü seçer; okutma seçilen bölüme yazılır.
- **Başka yer, ayrı sayım.** Mağaza ve her depo aynı anda ayrı sayılır, ayrı biter, ayrı onaylanır. Aynı yere ikinci sayımı sunucu ve
  veritabanı dizini durdurur. Açılış sayımı tek başınadır: başka yerin sayımı açıkken açılmaz ve çevrilmez, o açıkken başka yer açılmaz
  (`ACILIS_TEK`; başka yerin sayımı önce uygulansaydı açılış sayımı ilk sayım olmaktan çıkardı).
- **Kim nerede.** Okutma ekranı, son on dakikada okutan öbür kişileri bölümleriyle yazar ("Counting with you: Otieno (Section 2)"); bölüm
  düğmesinin altında da durur. Seçili bölümü başkası da okutuyorsa uyarır: okutmalar toplandığı için aynı raf iki kez okutulursa iki kez
  sayılır. Engellemez (uzun rafı iki kişi bölüşebilir). Ürün ve adet yazmaz (kör sayım).
- **Soru.** `GET /api/magaza/sayim/durum?…&cihaz=`; ekran görünürken, son okutmadan sonra ilk beş dakika 10 saniyede bir, yarım saate kadar
  dakikada bir, sonra hiç (`sayanlarArasi`). Başka telefon sayımı bitirdiyse ekran bunu aynı soruyla görür ve kapanır; o ana kadar
  okutulanlar geç gelen okutma kuralıyla yazılır.
- **Bitir** herkes için bitirir: pencere son dakikalarda okutan ya da kuyruğu boşalmamış telefonu yazar ve ayrıca onay ister. İki kişi aynı
  anda bitirirse biri bitirir, öbürüne bittiği söylenir.

Kod: `src/lib/perakende/birlikte-sayim.ts`, `src/components/magaza/birlikte-sayanlar.tsx`, `belgeDurumu`, `acikSayimlar` ve `acilisCakisir`
(`src/server/perakende/stok-belgesi.ts`). Testler: `tests/birlikte-sayim.test.ts`, `tests/magaza-sayim-db.test.ts` (üç kişi aynı anda, üç yere
altı istek aynı anda), `tests/sayim-ac-formu.test.ts`. İki gerçek telefonla **mağazada denenecek**.

### Bağlantı yokken açılış

Okutmaya açık bir belge telefonda bir kez açıldıysa okutma sayfası (sayım, mal kabul, stok çıkışı, depo transferi) bağlantı yokken
de açılır ve yenilenir. Yeni okutmalar aynı kuyruğa yazılır, önceden bekleyenler durur, bağlantı gelince hepsi gider.

- **Ne açılır:** aynı okutma ekranı, belgenin adresinde. Üstte "Bağlantı yok, okutmaya devam edebilirsiniz" yazar. Belgede daha önce
  okutulanlar bilinmediği için ürün ve adet toplamları, "Okutulan ürünler", bölümlerin sayım durumu, Bitir ve Tamamla görünmez; son
  okutmaların yanında "Bu telefonda 3" yazar. Bağlantı gelince okutmalar gider, toplamlar gelir ve "Sayfanın tamamını aç" çıkar; sayfa
  kendiliğinden yenilenmez (okuturken ekran elden gitmesin). Oturum bu arada kapandıysa aynı düğme girişe götürür.
- **Telefonda ne durur** (tarayıcı deposu `laf-okutma-kabugu`): kabuğun kişisiz ve verisiz HTML'i (`/okutma-kabugu`, önceden çizilir),
  onun derlenmiş dosyaları, gerekiyorsa kameranın WebAssembly okuyucusu ve açılan belgenin açılış bilgisi (`KabukKaydi`: belgenin
  numarası, türü, durumu, kişinin numarası, mağaza, dil, bölüm adları, mal kabulde dosyadan eklenmiş satır olduğu: "yeniden
  okutmayın" uyarısı burada da çıkar). Panelin sayfası, uçların ve sunucu eylemlerinin yanıtı, adet,
  stok, fiyat, ürün ve kategori saklanmaz. Kabuk ve dosyalar çerezsiz istenir.
- **Ne zaman yazılır:** okutmaya açık belge açıldıktan 3 saniye sonra ve bağlantı gelince arka planda. Dosya adları içeriğe göre olduğu
  için var olan yeniden inmez; yarıda kalan hazırlık sayfaya dönülünce yeniden denenir. Belge okutmaya kapanınca açılış bilgisi silinir; telefonda başka kişininki kalmaz.
- **Çıkış:** depoyu giriş sayfası siler; çıkış, süresi dolan ve başka yerden kapatılan oturum hep oraya düşer. Bağlantı yokken basılan
  Çıkış çıkamaz ve hiçbir şey silmez. Kuyruktaki okutmalar bu depoda değildir, silinmez.
- **Yeni sürüm:** bağlantı varken sayfa her zaman sunucudan gelir. Kabuk değiştiyse yeni dosyalar iner, hepsi tamamlanınca kabuk
  değişir, eskiler silinir; yarıda kesilirse eski kabuk bütün dosyalarıyla kalır. Eski kabuğun gönderimi `v: 1` sözleşmesindedir.
- **İşçi:** `public/okutma-sw.js`, kapsamı `/panel/magaza/`; yalnız bu dört belge adresini ve depodaki dosyaları karşılar, hiçbir yanıtı
  saklamaz. Sunucunun verdiği hata ve giriş yönlendirmesi olduğu gibi görünür; kabuk yalnız sunucuya ulaşılamazsa ya da 10 saniye
  yanıt başlamazsa açılır (yanıt yarıda kesilirse sayfa yenilenmeli). Bildirimler `/sw.js`'te kalır; dokunulan bildirim açık mağaza
  sayfasını iletiyle götürür (`laf:git`), kabuk öndeyken gelen bildirimi kendisi gösterir.
- **Sınırlar:** panelin kendisi, listeler ve belge açma yine bağlantı ister; ana ekrandaki simgeden açılış da öyle (`/panel`). Belge o
  telefonda hiç açılmadıysa sayfa bunu yazar. Bağlantı yokken ürün eklenmez, barkod düzeltilmez.

Kod: `src/lib/perakende/okutma-kabugu.ts` (saf), `src/components/magaza/okutma-kabugu-deposu.ts` (depo), `use-okutma-kabugu.ts`,
`kabuk-ekrani.tsx`, `kabuk-sil.tsx`, `src/app/okutma-kabugu/page.tsx`. Testler: `tests/okutma-kabugu.test.ts`,
`tests/okutma-kabugu-ekrani.test.ts`; tarayıcı denemesi
`scripts/magaza-okutma-kabugu-e2e.ts`.

### Ölçüm

`scripts/magaza-sayim-e2e.ts` panelin derlenmiş halini kendi portunda ve kendi veritabanında açar, 3.500 ürünlük mağazada
Chromium ile iki telefonla sayar: okutmadan satıra süre (Enter'ın keydown anından satırın çizildiği ana; ekranın
`__sayimCizim` damgası, useLayoutEffect), 320 px telefon, klavye gibi okuyucu öykünmesi (5 ms tuş aralığı ve Enter), 80
okutma, 4x CPU yavaşlatmalı ve yavaşlatmasız; iki telefon aynı ürün; çevrimdışı okutma, sunucunun yeniden açılması ve
sayfanın yenilenmesi (tek gönderim, her okutma bir kez); 320, 390 ve 1280 px'te taşma ve 44 px hedefler; kör sayım (kasanın stok
özeti ayırt edici bakiyelerle veritabanındayken personelin ve müdürün sayım sayfası, HTML ve RSC yükü, ekranın verisi ve sözlük
o sayıları ve `beklenen`/`fark` anahtarını taşımaz). İncelemeden sonra eklenen adım (7): yazılan gönderimin yanıtı düşürülür,
telefon yeniden gönderir ("yinelenen"): ekrandaki ürün toplamı ve ilerleme sunucuyla aynı; Raf notu ve adet kutusu odaktayken dize
biçimiyle okutma sayılır, kutuya yazılmaz; sayım sürerken katalogda karşılığı oluşan barkod adıyla görünür; çevrimdışı okutulup
sekmesi kapanan, sonra iptal edilen sayımın okutmaları Sayımlar'da "yazılamadı" görünür; aynı telefonda müdür girince personelin
bekleyen okutmaları sayısıyla görünür, kimsenin adına yazılmaz, personel yeniden girince onun adıyla gider; sekme başlığı
İngilizce; iki cihaz farklı ürün sayar ve sayfa yenilenmez: telefonun ilerlemesi sunucunun özetiyle (bütün cihazlar) aynı.

**Sonuç (12 Ara 2026; 4 çekirdekli Linux, Chromium 158, `next build` + `next start`, 3.500 ürünlük sözlük, 320 px telefon,
80 okutma; 1–3 ardışık, 4 aynı gün ayrı derlemeyle tam denetimlerden sonra; hedef p95 ≤ 100 ms):**

| Koşu | Yavaşlatmasız p50 / p95 / en çok | 4x CPU p50 / p95 / en çok | 4x CPU'da en uzun iş |
| --- | --- | --- | --- |
| 1 | 2,7 / 5,1 / 7,4 ms | 12,1 / 18,7 / 54,8 ms | 74 ms |
| 2 | 2,1 / 3,3 / 4,9 ms | 10,7 / 17,3 / 33,0 ms | 59 ms |
| 3 | 2,1 / 2,9 / 4,1 ms | 9,9 / 13,2 / 16,1 ms | yok (50 ms'yi aşan iş yok) |
| 4 | 2,4 / 5,4 / 6,1 ms | 13,0 / 25,6 / 57,7 ms | 68 ms |
| 5 (inceleme düzeltmeleri) | 2,2 / 3,2 / 6,3 ms | 11,3 / 21,7 / 29,3 ms | 50 ms |
| 6 (inceleme düzeltmeleri) | 2,4 / 4,0 / 10,2 ms | 10,6 / 20,6 / 31,3 ms | 57 ms |

Koşu 5 ve 6 inceleme düzeltmelerinden sonra (12 Ara, 7. adım dahil bütün denetimler geçti). Aynı gün makine başka bir işin testleriyle
yüklüyken (4 çekirdekte yük ortalaması ~5,8) bir koşuda 4x yavaşlatmada okuyucunun iki kodu bölündü (tuş aralığı gerçek zamanla
ölçülür; yük düşünce yeniden koşulan üç denemede hiç bölünme yok): ölçüm boş makinede koşulmalı.

Satır sözlükten yerelde çözülür, sunucuyu beklemez: süre ağdan bağımsızdır. Uzun işler (50 ms üstü) arka plan güncellemesidir
(gönderimin yanıtı, kuyruğun yeniden okunması; `startTransition`), okuyucunun tuşlarını bölmez: 4 × 163 okutmada hiçbir kod
bölünmedi. Her koşuda öbür denetimlerin hepsi geçti (iki telefon 3 + 2 = 5; çevrimdışı 5 okutma yenilemeden ve sunucunun
yeniden açılmasından sonra tek gönderimle, her biri bir kez; 320, 390 ve 1280 px'te taşma yok, telefonda 44 px altı hedef yok;
ekranlar İngilizce, Türkçe harf yok; kör sayım).

Yeniden koşmak için: `DATABASE_URL=postgres://…/<boş yerel veritabanı> npm run build` (göçler ve başlangıç verisi), sonra
`NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=… npx tsx scripts/magaza-sayim-e2e.ts`.

## 11. Bitiş ve onay ekranı (KP-48b)

Sayımın bitişi ve onayı, KP-48a'nın sayfalarında (`/panel/magaza/sayim`, `/panel/magaza/sayim/[id]`); yeni adres yok. Ekranlar
ekranın dilinde (kişinin, seçmemişse şubenin; [DIL.md](DIL.md); `src/lib/perakende/sayim-onay-metin.ts`, Türkçe ve İngilizce), yeni ekran metni yalnız orada. Kafe sayfaları
mağaza tablolarını okumaz (tarama: `tests/stok-belgesi.test.ts`); Tuzla, Marina ve "Tümü" değişmez.

**Sürüm.** Her eylem belgenin sürümünü taşır (Bitir, saymaya devam, onay, iptal, geri çekme). Sayfa açıldıktan sonra belge
değiştiyse (geç gelen okutma, kasanın sonucu, başka yetkilinin eylemi) eylem yapılmaz: "Belge değişti, yeniden yükleyin"
(`BELGE_DEGISTI`; pencerede "Yeniden yükle" düğmesi). Veri katmanı `gecisDenetle` kilitli satırda karşılaştırır; sürüm verilmezse
(eski sekme) denetim yok, geçiş kuralları yine geçerli.

**Bitir** (`stok.say`; sayım ekranında ve Sayımlar satırında). Pencere okutan cihazları listeler: kişi, cihaz ("SM-A515F · 3F9A":
model ya da işletim sistemi ve cihaz kimliğinin son dört karakteri; kasa "Till"), okutma sayısı, son gönderim ve telefonda
bekleyen (telefonun son gönderimde bildirdiği `kuyrukta`; bu telefonunki yerel kuyruktan). Başka cihaz son 5 dakikada okuttuysa
ya da telefonunda gönderilmemiş okutma varsa uyarır: "Kamau (SM-A515F · 3F9A) may still be scanning: their phone has scans that
haven't been sent" (Türkçede "… hâlâ okutuyor olabilir"); **engellemez**. Kasanın stok desteği yoksa (`kasaStokDurumu`) o da
yazılır. Bitirince okutma kutusu kapanır, sayan "Sayım bitti, yetkili onaylayacak" görür; aynı sayımı okutan öbür telefonların
ekranı da sonraki gönderimde duruma döner. Telefonda kalan okutma durum ekranında arka planda gönderilir ve "geç gelen" yazılır
(sürüm artar, sayım yeniden kasaya gider; §4). Pencere önce bu telefonun okutmalarını gönderir; gönderim zaten sürüyorsa onu bekler
(`tekGonderim`): az önceki okutma varmadan "Henüz okutma yok" yazmaz.

Kasadan okutulan sayımda (KP-55) kişi, kasanın son okutmasındaki addır (varışa göre en son; kasa adı göndermediyse kişi yok,
ekran şubenin dilinde yalnız "Till"/"Kasa" yazar). Kasanın cihaz satırına ad yazılmaz; okutmaya yazılan "Kasa" yer tutucusu
(işlem geçmişi için) ekranda kişi adı sayılmaz.

**Sınır: çevrimdışı telefon.** Yeni zamanlayıcı yok: telefon kuyruğunu yalnız gönderebildiğinde bildirir. Son gönderimden sonra
çevrimdışı okutulanlar pencerede görünmez; bu yüzden başka cihazın boş kuyruğu o anla yazılır ("All sent as of 08:19",
"Son gönderimde (08:19) hepsi gönderilmişti") ve pencerede not durur: "Çevrimdışı telefondaki okutmalar burada görünmez;
bitirmeden önce okutanlara sorun." O okutmalar bağlantı gelince geç okutma olarak yazılır (§4).

**Cihazlar tablosu** (göç 0132, yalnız ekleme): `magaza_stok_cihazlari` (`belge_id`, `cihaz`, `kisi_id`: 0 kasa, `kisi_adi`,
`cihaz_adi`, `son_temas`, `kuyrukta`); birincil anahtar (belge, cihaz, kişi): aynı telefonu iki hesap kullanırsa iki satır.
Her gönderim satırı günceller (aynı işlemde); okutma sayısı okutmalardan sayılır.

**Depo bölümleri** (§16). Bitir penceresi bu sayımda okutulmayan bölümlerin yalnız adını yazar (stok yok, sayım kör kalır). Onay kartı
sıfırlanacak bölümleri ürün ve adediyle sayar ("Raf A2: 14 ürün, 31 adet sıfırlanacak"); "Bu bölümler gerçekten boş"
işaretlenmeden **Onayla** kapalıdır.

**Durum metinleri** (sayan sayı görmez): kasada ve incelemede sayana "Sayım bitti, yetkili onaylayacak"; yetkiliye "Kasa farkı
hesaplıyor", "Fark hazır: inceleyip onaylayın"; herkese "Onaylandı, kasaya gidiyor", "Kasa uyguladı" (eğitimde "… gerçek stok
değişmedi"), "İptal edildi", "Geri çekildi" (nedeniyle). Kasanın bekleme nedeni (`kasaBekliyor`), eğitim kipi ve uygulanmayan
satır sayısı yalnız yetkiliye. Uygulanmış sayımda "Kasa uyguladı: geri çekilemez".

**Fark listesi** (`stok.onay`; `farkListesi`, `src/components/magaza/fark-listesi.tsx`). Süzgeçler: hepsi, fark olan, sayılmayan,
stok azalıyor, önce sayılmış, artıyor ve sayılırken hareket olmuş (yalnız incelemede; aşağıda Onaylamadan önce bakın), iki kez sayılmış olabilir (aynı bölümde aynı ürün iki ayrı cihazdan; bölümsüz okutma sayılmaz; bölüm adında boşluk, büyük-küçük
harf ve Türkçe I'lar ayırmaz: "İç Raf" = "iç raf" = "IÇ RAF"; deponun bölümünü kimliği ayırır, adı arada değişse de), bilinmeyen barkod, kasada yok,
uygulanmayan (kasa uyguladıktan sonra). Arama adda ve nitelikte Ürünler'in kuralıyla (harf
katlanmış, eşanlamlılarıyla), barkod ve SKU'nun içinde (en çok 80 karakter). Süzgeç, arama ve sayfa adreste
(`?suzgec=&ara=&sayfa=`); sunucuda süzülür, sayfa başına 50 satır. Hepsi'nde sayılan ürünler önce, sayılmayanlar sonra gelir (ikisi de
ada göre); öbür süzgeçlerin sırası değişmedi. Telefonda (sm altı) kart, bilgisayarda tablo. Özet: fark olan
ürün, eksik adet, fazla adet.

**Sayılmayan ürünün satırı** (`stok.onay`; saf kural `src/lib/perakende/sayilmayan-satir.ts`, metinler
`sayilmayan-satir-metin.ts`, okumalar `src/server/perakende/sayilmayan-satir.ts`). Yalnız gösterim ve bilgi: saklanan `beklenen` ve
`fark`, özetler, süzgeçlerin sayıları, onayın sonucu, kasaya giden belge ve işlem geçmişi değişmez; hiçbiri karar önermez.

- **Fark.** Karar verilmemişken ve Değiştirme'de "—" (stok değişmeyecektir), Sıfırla'da kasanın sıfırladığı satırda uygulanan fark.
- **Beklenen eksiyse** kısa not: kasaya göre stok sıfırın altında. Neden olarak sayılmadan satıldığı ancak bilinince yazılır:
  Mağaza'nın sayımında, ürün daha önce uygulanan hiçbir Mağaza sayımında sayılmadıysa ve kasanın sonucundan önce onaylanan bir stok
  çıkışı ya da transferle Mağaza'dan çıkmadıysa. Öbür durumda not yalnız durumu ve sayınca düzeleceğini söyler; deponun sayımında hep
  böyledir (satış yalnız Mağaza'dan düşer, deponun eksisi belgedendir). **Sıfırla** ile onaylandıysa uygulanan farkın yanında stoğun sıfırın
  altında olduğu ve sıfırlandığı (kasa henüz uygulamadıysa sıfırlanacağı) yazar, "sayınca düzelir" yazmaz; deneme bittiyse aşağıdaki
  deneme cümlesine eklenir. Belge
  denemede hesaplanıp deneme bittiyse eksinin deneme döneminden kaldığı ve şu anki stok yazılır. Şu anki stok da eksiyse o eksi gerçek
  satıştandır (denemenin satışı silinmiştir): not "bu sayımdaki eksi deneme dönemindendi" der, stoğu yazar ve ürün aynı yerde sonra
  sayılmadıysa sayınca düzeleceğini ekler. Şimdiki zaman ("sıfırın altında
  görünüyor") yalnız saklanan stok hâlâ eksiyken, onay beklerken bir de sonuçtan yeni stok yokken kullanılır; öbür durumda "Bu
  sayımda stok sıfırın altındaydı". Ürün aynı yerde sonradan uygulanan bir sayımda sayıldıysa stok yeniden eksi olsa da böyle yazar:
  bugünkü eksi o sayımdan sonraki satıştandır. Değiştirme stoğu düzeltmez: belge kapanıp yeni stok bilinmiyorken geçmiş zamana
  "sayınca düzelir" eklenir; stok sıfır ya da üstündeyse, ürün sonra sayıldıysa ya da belge gerçek olmadan denemesi geride kaldıysa
  eklenmez. Saklanan stok ancak kasanın sonucundan yeniyse kullanılır: özet sonuçtan sonra
  alınmıştır ya da ürünün stoğunu sonra uygulanan bir belge (mal kabul, sayım) yenilemiştir. Stok
  kasanın son özetinden okunur (sayımın yerinde; deneme sürerken denemenin belgesinde denemenin özetinden); özet yoksa ya da ürün
  özette yoksa sayı yazılmaz. Mağazanın deposu varsa cümle, unutulan okutmanınki gibi, bu yerin stoğunu anlattığını söyler ("buradaki
  stok"); başka yerde sayım yapılmış olması gerekmez.
- **Başka sayımda okutulduysa** hangisinde, kaç adet ve bağlantısı: iptal edilen ("stoğa girmedi"), geri çekilen, süren ya da
  sayılmış sayım; yenisi önce, en çok iki. Şubenin bütün yerlerine bakılır: belgenin yerindeki (aynı depo ya da Mağaza) son 20 ve öbür
  yerlerdeki son 20 sayım; yer başkaysa adı yazılır ("Sayım #11 (Arka depo): 30 adet sayıldı"). Geri alınan okutma düşülür.
  Okutulduğunda tanınmayan kod bugün bir ürünün barkoduysa o üründen sayılır; onaylanan ve uygulanan sayımda sayılmaz, çünkü orada
  kalan kod ürüne bağlanmaz ve adedi stoğa girmez. Sorgu sayısı satırla artmaz.
- **Denemede kalan sayım.** Denemede uygulanıp gerçek stok olmayan sayım (kasa stoğu sıfırdan başlattı, stoğu korumayan sürümdeydi ya da
  değişti) stoğa girmemiştir: satırda "O sayım denemedeydi, gerçek stoğa girmedi" yazar ve aşağıdaki unutulan okutmada ürünü sayılmış
  yapmaz. Kural belgenin deneme notununkidir (`denemedeKalanlar`, `src/server/perakende/deneme-uyarisi.ts`): deneme sürerken ve devir
  bildirimi yoldayken sayım, sayılmış sayılır.

**Okutması olan sayımın iptali.** Sayım ekranındaki ve Sayımlar satırındaki iptal penceresi açılınca `stokIptalOzeti` okunur: "Bu
sayımda 33 ürün (66 adet) okutuldu. İptal ederseniz stoğa girmez, yeniden okutulması gerekir." Bilinmeyen barkodlar ayrı sayıdır; yalnız onlar okutulduysa da aynı cümle yazılır.
Okutma yoksa ya da sayılar okunamadıysa pencere eskisi gibidir.

**Unutulan okutma** (`unutulanOkutmalar`, kural `unutulanAramasi`; `stok.onay`). İptal edilen sayımda okutulup ondan sonra
hiç sayılmayan ürünler, adetleri ve açılır listesiyle (ad, nitelik, barkod, adet; kendi içinde kayar, en çok 2.000 ürün, kalanı
sayıyla) iki yerde yazılır: o sayımın kendi sayfasında ve sonraki tam sayımın onay kartında (incelemedeyken). Ürün daha eski bir
sayımda ya da iptal edilen başka bir sayımda da okutulmuş olabilir; cümle bu yüzden "yalnız" demez. Yalnız aynı yerin sayımlarına
bakılır: ürün başka yerde sayıldıysa buradaki adedi yine sayılmamıştır. Mağazanın deposu varsa cümle bu yüzden yeri de yazar
("o zamandan beri burada (Mağaza) sayılmadı"); deposu yoksa yazmaz. Onay kartında ne yapılacağı da
yazar: saymaya devam etmek ya da yeni sayımda okutmak. Bilinmeyen barkodda iki yerde de önce ürünün kataloğa eklenmesi, sonra yeni
sayımda okutulması yazar. Bilgidir: onayı durdurmaz, stoğa yazmaz.

- Onay kartında katılan sayımlar: aynı şubenin aynı yerindeki son 20 sayımdan, o sayımdan önce açılıp iptal edilenler ve geri
  çekilenler (onun okutması da stoğa girmez). Sayımın kendi sayfasında yalnız o sayım; ardından kaç sayım açıldığına bakılmaz, not
  ürünler sayılana dek kalır (sorgu o sayımın ürünleriyle sınırlı).
- Ürün, o sayımdan **sonra** açılmış ve iptal edilmemiş, geri çekilmemiş bir sayımda (sürende de) okutulduysa çıkar; daha eski
  sayımda sayılmış olması çıkarmaz. Denemede kalan sayım da çıkarmaz; ürün onda okutulduysa cümle "deneme dışında sayılmadı" der. Sıfırla okutma sayılmaz. Bildirim ürün okutulunca kendiliğinden kalkar.
- Ürün birkaç iptal edilen sayımda okutulduysa bir kez, son okutulduğu sayımdaki adediyle yazılır.
- Ürünü olmayan barkodlar ayrı bir sayıdır; kod sonradan bir ürüne verildiyse ürün sayılır. Onaylanan ya da
  uygulanan sayımda tanınmadan kalan kod o ürünü sayılmış yapmaz.

Kategori sayımının onayında yazılmaz (sayılmayanlar kategorinin dışında olabilir). Asistanın mağaza sayımı önizlemesi yoktur
(`onizleme-metin.ts`'teki sayım kafenin hammadde sayımıdır), bu yüzden orada değişen bir şey yok; eklenirse aynı kural kullanılır.

**Farkın değeri** (KP-24b; yalnız yönetici, §14). Özette eksiğin değeri Σ (−fark) × alış maliyeti, fazlanın değeri
Σ fark × alış maliyeti ve net değer (fazla − eksik); satırlar `farkOzeti`'ninkiler (onaya giren, farkı sıfır olmayan:
sayılmayan, kasada olmayan ve reddedilen satır girmez). Tabloda "Değer" sütunu, telefonda kartta bir satır (işaretli tutar,
maliyeti girilmemiş üründe "Maliyet yok", değere girmeyen satırda "—"). Alış maliyeti girilmemiş ürün değere katılmaz ve
sayılır: "N ürünün (M adet) alış maliyeti yok, değere katılmadı"; eksiğin, fazlanın ya da netin hiçbir ürününün alış maliyeti
yoksa orada 0 yerine "hesaplanamadı" yazar (kutularda ve onay penceresinde; `farkDegeriniYaz`). Kural ve yuvarlama Stok özeti'yle ortak
(`src/lib/perakende/maliyet-tutari.ts`): alt birimde, satırda `Math.round`, eksikte de artı miktarla; maliyeti 0 olan ürün
girilmiş sayılır (tutarı 0). Kesirli adetin satırda yuvarlanması ortak kuraldandır ve Stok özeti içindir: sayım belgesine
yalnız adetli birim girer (MAGAZA-STOK-SOZLESME.md › Birim; okutmada "adetle sayılmıyor"), fark tam sayıdır. Kasa uyguladıktan
sonra kasanın uygulamadığı satırlar ("uygulanmadı" rozetli) adet özetinde olduğu gibi değerde de kalır: değer onaylanan farkın
değeridir, stokta gerçekleşen değişimin değil. Maliyet ürün kartındaki **bugünkü** alış maliyetidir:
onaylanmış ve kasanın uyguladığı eski sayımda da bugünkü maliyetle hesaplanır ("Bugünkü alış maliyetiyle"); belgeye ve
işlem geçmişine para yazılmaz (geçmiş müdüre de açık). Tutar şubenin para birimiyle (`degerYaz` › `fiyatMetni` ›
`paraBicimi`; KES tam şilin), metinler iki dilde. Veri katmanı (`farkListesi`) değeri yalnız `maliyetGorur` (yönetici) ise
hesaplar: hafif sorgu bugünkü maliyeti tek seferde seçer, özetin değeri bütün belgenin satırlarından (`farkDegeri`), sayfanın
satırlarına satırın değeri (`farkSatirDegeri`). Müdürün sorgusu `alis_maliyeti`'ni seçmez, yanıtında `deger` anahtarı yoktur;
müdürün ve personelin ekranı değişmedi. Sayım ekranı (`/panel/magaza/sayim/[id]`) bu yüzden para sınıfında `hazir`dır
(`src/lib/ekran-para.ts`): yabancı para birimli mağazada da açık.

**Bilinmeyen kodlar** Bitir ve Tamamla pencerelerinde adıyla yazılır (onayda sayısı "Onaylamadan önce bakın"dadır): ilk beşi ve kalanın sayısı ("Bilinmeyen kodlar
(stoğa girmez): …"; `bilinmeyenKodOzeti`). Kapanışta kendiliğinden eşlenecek kod bu satıra girmez.

**Kasada karşılığı olmayan sayım.** Sayılan ürünlerin hepsi kasada yoksa (kasa ürünleri henüz çekmemiş) mağazanın ilk sayımında da sonrakilerde de onay kapalıdır, sunucu
da reddeder (`hicbiriKasadaYok`): sayılan hiçbir adet yazılmazdı; ilk sayımda mağazanın tek açılış hakkı boşa gider, sonrakilerde Sıfırla yalnız sayılmayanları sıfırlardı. Ekran kasada günün
açılmasını, birkaç dakika beklenmesini ve sayımın yeniden açılıp bitirilmesini söyler, "Saymaya devam" düğmesi yanındadır. Bir
kısmı kasada yoksa onaylanır; sayısını ve ne yapılacağını "Onaylamadan önce bakın" yazar.

**Onaylamadan önce bakın** (`stok.onay`, incelemede; saf kural `src/lib/perakende/onay-noktalari.ts`, metinler
`onay-noktalari-metin.ts`, okumalar `src/server/perakende/onay-noktalari.ts`, çizim `src/components/magaza/onay-noktalari.tsx`). Onay
kartında, kararın altında ve Onayla'nın üstünde tek bir bölüm. Yalnız belgede olan noktalar yazılır; hiçbiri yoksa bölüm de ek bir
dokunuş da yoktur. Her nokta tek cümle, sayısı, ne yapılacağı ve fark listesinde kendi satırlarının bağlantısıdır; cümledeki sayı
süzgeçteki satır sayısıdır.

| Nokta | Ne zaman | İşaret |
| --- | --- | --- |
| Sayımdan sonra tamamlanan belge | sayılan ürünler okutulduktan sonra aynı yere mal getiren ya da oradan mal çıkaran belge tamamlanmış (aşağıda) | yanıt ister |
| Stoğu azalacak | sayılan üründe fark eksi, kasanın beklediği artı ve ürünün önceki kaydı var | ister |
| Stoğu artacak | fark artı ve ürün aynı yerin önceki sayımında sayılmış: yeni sayı eskisinin yerine geçer | istemez |
| Bilinmeyen barkod | ürünü olmayan, adedi artı kalan kod | ister |
| Kasada yok | sayılan ürün kasada henüz yok | ister |
| Kasa hesaplamadı | sayılan ürün kasanın sonucunda hiç geçmiyor (kasadaki birimi metre ya da kilo): farkı yok, adedi yazılmaz | ister |
| Sayılırken hareket olmuş | bölümlere ayrılmış deponun tam sayımında, sayım sürerken giren ya da çıkan mal yüzünden rakamı tutmayan ürün: sayımın dışında kalır, stoğu değişmez (§16 › Bölümler) | ister |
| Sıfırla | yalnız Sıfırla seçiliyken ve silinecek adet varken; hangi sayımlarda sayıldıkları en çok beş bağlantıyla | ister |
| Telefonda bekleyen | telefon son temasında gönderilmemiş okutma bildirmiş (`kuyrukta` > 0) | ister |
| Yoldaki belge | aynı yerin onaylanmış, kasanın henüz uygulamadığı belgesi | istemez |

- **Önceki kayıt**: ürünün uygulanmış başka bir sayımdaki adedi, yoksa bu yere mal kabul ya da transferle gelen adedi; satırda bağlantısı
  ve tarihiyle ("Sayım #5: 18 adet"). Sayım belgeden, aynı yer başka yerden önce gelir; aralarında en son uygulanan. Denemede kalan
  belge, kasanın yazmadığı satır, iptal ve geri çekilen belge kayıt sayılmaz. Stoğu eksi olan satırı sayımın düzeltmesi uyarı değildir.
  Önceki kaydı olmayan ürünün eksiği bugünkü gibi yalnız listededir.
- **Süzgeçler** "Stok azalıyor", "Önce sayılmış, artıyor", "Kasa hesaplamadı" ve "Sayılırken hareket olmuş" yalnız satırı olan belgede görünür. Belge onaylanınca noktalar kalkar; o
  süzgeçle açılmış eski adres "Hepsi"ni gösterir.
- **İşaret sunucuda denetlenir** (`sayimiOnayla`, kilitli satırda): onay isteği işaretleri taşır (`bakilan`), sunucu noktaları yeniden
  hesaplar, biri eksikse onaylamaz ve neye bakılacağını yazar (`bakilmadi`; "Yeniden yükle" düğmesi). İşaret gördüğü sayıyı taşır
  ("azalan:2:15") ve belgenin sürümüne aittir: belge ya da sayı değişirse yeniden sorulur, sürümsüz istekte (eski sekme) geçmez. Hangi
  noktanın işaret istediğini sunucu bilir; ekran yalnız gösterir. Hiçbir kutu işaretli gelmez, Sıfırla'nın işareti seçim değişince kalkar.
- **Onayı kilitlemez**: her nokta işaretlenince onaylanır. Onayın sonucu, kasaya giden belge ve toplamlar aynıdır; işlem geçmişinin onay
  satırına yalnız işaretlenen noktalar eklenir ("; bakıldı: stoğu azalan 2 ürün (15 adet)").
- **Telefon**: panel yalnız telefonun son bildirdiğini bilir. Bitişten sonra temas etmeyen ama bekleyen bildirmemiş telefon yazılmaz:
  biten sayımda telefonların çoğu öyledir, her sayım işaret isterdi. Yerine kart, telefonla sayılan her belgede tek sakin satır yazar:
  "Telefon çevrimdışıyken okutulanlar, o telefon internete bağlanana kadar burada görünmez. Sayanlara sorun." Nokta değildir: bölümü
  açmaz, işaret istemez (`telefonlaSayildi`; yalnız kasada ya da dosyadan sayılan belgede yazmaz).
- **Bitir penceresi** onaylayana kısa hâlini yazar (`bitirNoktalari`): stoğu azalacak ürünler (en çok beş örnek), artacakların sayısı,
  yoldaki belgeler. Kasa farkı henüz hesaplamadığı için kasanın son özetiyledir ve anı yazar. Bilgidir, işaret istemez. Kasada olmayanlar
  ve Sıfırla ancak bitince bilinir. Okutulup geri alınan ürün burada da sayılmamıştır (`satirOzeti`'nin kuralı). Sayanın yanıtında bu
  alan yoktur (kör sayım).
- Sayımı onaylayan başka bir yol eklenirse (bugün asistanda yok) aynı işlevden, aynı denetimden geçer. Göç yok.

**Sayımdan sonra tamamlanan belge** (saf kural `src/lib/perakende/sayim-belgeleri.ts`, okuma ve yazım
`src/server/perakende/sayim-belgeleri.ts`). Kasa sayılan adedi yazmaz, farkı ekler: fark = sayılan − ürünün **ilk okutulduğu andaki**
stok; o andan sonraki hareket stokta kalır. Mal belgesinin anı tamamlandığı andır. Malı rafa ya da depoya çoktan taşınmış ama
belgesi ürünler okutulduktan sonra tamamlanmış transferde kasa bu yüzden eski stoğu bekler ve onaydan sonra çıkanı bir kez daha
düşer: 18 adet depoya gitmiş, 30 sayılmış, sonuç 12. Belge sayılırken doğruydu mu, yalnız sayan bilir; panel tahmin etmez, sorar.

- **Soru:** "Bu mal sayılan adetlerin içinde mi?" Belge başına bir kez; mal kabul, stok çıkışı, transferin iki ucu; kasayı bekleyen
  belge de sorulur. Cümlede ürün ve adet, altında en çok beş ürünün iki yanıttaki sonucu yazar. Sonuç kasaya gidecek rakamla aynı kuraldandır:
  ürünün yanıtlanmış öbür belgeleri katılır, yanıtsızı varsa rakamın değişebileceği, ürün sayımın dışında kalacaksa bu yazar. Seçili yanıt
  gelmez, yanıtsız soru varken Onayla kapalıdır ve sunucu da reddeder (`belge_yaniti`). Yazılamayan yanıtın nedeni o sorunun içinde çıkar.
- **Yanıt hemen yazılır** (`stokSayimBelgesiniYanitla`, `stok.onay`; belge yeni sürüm alır, işlem geçmişine bir satır): fark listesi,
  özet, değer ve öbür noktalar yanıtlı rakamı gösterir. Onaya kadar değiştirilebilir.
- **Kasa belgeyi uygulamadan onaylanmaz:** yanıt kasaya giden adedi değiştiriyorsa ve kasa belgeyi henüz uygulamadıysa Onayla kapalı
  durur, sunucu da reddeder (`belge_kasada`). Belge o arada geri çekilir ya da kasa ürünün satırını yazmazsa sayılan adet kasada
  tutmazdı. Kasanın kendi davranışını seçen yanıt (tablodaki "kasanın yaptığı") beklemez. Belge yanlışsa geri çekilir, soru kalkar.
- Belgenin tamamlanması ile sayımın onayı aynı sıraya girer (`bildirimSirasi`): onay sürerken tamamlanan belge atlanmaz.

| Belge | Evet, içinde | Hayır, değil |
| --- | --- | --- |
| mal çıkmış | sayıldı, sonra çıktı: kasanın yaptığı, çıkan düşer | sayılırken yoktu: beklenen çıkan kadar azalır, sayılan kalır |
| mal gelmiş | sayılırken buradaydı: beklenen gelen kadar artar, sayılan kalır | sonra geldi: kasanın yaptığı, gelen eklenir |

- Yanıtlı satırda `beklenen` ve `fark` düzeltilmiş olandır (fark = sayılan − beklenen hep tutar); kasanın beklediği ve belgelerin
  yanıtları `bolum_hesabi`'nda durur (`{ beklenen, belgeler: [belge, işaretli adet, 0 | 1][] }`). Kasaya giden sayı
  kasanın beklediği + farktır, kasanın sözleşmesi ve sürümü değişmez.
- Kasa eksi sayı kabul etmez: yanıtla kasaya gidecek sayı sıfırın altına düşen ürün (mal belgeden önce satılmış) sayımın dışında kalır,
  "Sayılırken hareket olmuş" noktasında listelenir, stoğu değişmez.
- Yanıtlanan belge geri çekilir ya da kasaya hiç yazılmazsa onay durur, rakam kasanınkine döner ve "Belge değişti, yeniden yükleyin"
  denir. Kasa yeniden hesaplatırsa ya da sayım yeniden açılırsa yanıtlar silinir, yeniden sorulur.
- **Bölümlere ayrılmış deponun tam sayımı:** kural aynıdır; §16'nın sayımın dışında bıraktığı ürün sorulmaz. Sorulmayan tek belge: gelen
  malın hepsi, ürünün bulunmadığı ve belgeden önce gezilmiş bölümlere yazılmışsa mal sayımdan sonra gelmiştir. Ürünün o sayımda bölümsüz
  okutması varsa bu söylenemez (okutma o bölümde yapılmış olabilir), sorulur. Sorulmayan belge de kasada sayılanın üstüne işler: sorudaki
  iki rakam onu da sayar ve söyler.
- **Sayılmayan ürün ve Sıfırla.** Kasa sıfırlamayı sayımın bitiş anına yazar; bitişten sonra belgeyle çıkan mal o an buradaydı, belge onu
  ayrıca düşer. Sıfırla bu yüzden o kadarını bırakır (`bitisteKalan`, `sifirlamaRakamlari`): satırın `fark`ı kalan − beklenen olur,
  kasaya ürün bitiş anında o adetle sayılmış gibi gider (`satirlar`), sonuç sıfırdır. "Sıfırlanacak adet", değeri ve kayıp raporu yalnız
  gerçekten silinecek olandır (`silinecekAdet`): depoya giden mal kayıp yazılmaz. Rakam kasanın uygulamadığı bir belgeye bağlıysa Sıfırla
  da bekler, Değiştirme beklemez. "Sıfırlanacak ürün" sayısına stoğu zaten 0 kalacak ürün girmez. Bölümlü depoda kalan mal,
  bitişte durduğu bölümde bırakılır: her bölümün payı kendi sonraki hareketlerinin sırasından çıkar (`BolumStogu.kalan`), bitişten sonra
  girip çıkan mal sayılmaz; bölümü yazılmamış çıkış Bölümsüz'den sayılır. Mal bitişten sonra hem geldi hem çıktıysa bölümlü depoda rakam da
  bölüm bölüm çıkar (`bolumdeKalanlar`): 3. bölüme gelen, 2. bölümden çıkanın yerini tutmaz. Bir belgenin adedi bölümlere tam yazılmamışsa,
  yazılan bölüm okutulan değil tahminse ya da ürün bitişten sonra taşınmış veya sayılmışsa bütün depo birlikte hesaplanır; bekleyen belge
  varsa Sıfırla onu bekler. Bölüm sayımında "Sıfırla" yoktur; bulunamayanın kuralı §16'dadır.
- **Bölüm sayımında da sorulur** (0.198.0): kurallar aynıdır, rakam yerin toplamıdır, yanıt bölümün malını da değiştirir. Çıkan malın sorusu
  orada başkadır, çünkü mal sayılmayan bir bölümden de çıkmış olabilir. Ayrıntısı §16 › Bölüm sayımı › Okutulduktan sonra tamamlanan belge.
- **Eski iki sınır kasa 0.139.1 ile kapandı** (daha eski kasada sürer):
  - Kasadaki tek ürün panelde iki ayrı ürünün barkoduyla stok kodunu taşıyorsa sayım yine onaylanır; yalnız farkı yazılamayan ürünün
    satırları uygulanmaz ve ürünün kodu düzeltilip yeniden sayılır. Nedeni ("kasada başka bir ürünle aynı") panel 0.202.1 ve kasa 0.141.2 yazar.
  - Kasanın saati belge ile sayımın yanıtı arasında değişse de belgenin "sayımdan önce mi" bilgisi doğru kalır; çok seyrek kalan hâller
    kasanın `docs/KALANLAR.md`'sindedir.
- **Sayım onaylandıktan sonra tamamlanan belge** sorulmaz: kasa malı o anda girmiş ya da çıkmış sayar. **Tamamla penceresi uyarır**
  (`sayilanYerler`, `src/server/perakende/stok-belgesi.ts`): belge açıldıktan sonra ürünleri aynı yerde sayıldıysa ve sayım onaylandıysa kaç
  ürün olduğunu, yeri ve sayımın numarasını yazar; sayılırken mal oradaydıysa tamamlayınca iki kez gireceğini (çıkış ucunda iki kez
  düşeceğini) ve o ürünlerin sonra yeniden sayılmasını söyler. Mal kabul, stok çıkışı ve transferin iki ucu; engellemez. Personel de
  görür: ürün adları yazar, adet ve stok yazmaz. Malı çoktan taşınmış belgeler sayım onaylanmadan tamamlanmalıdır.
- Göç yok.

**Onay** (`stok.onay`). Kasa sayılmayan ürün bildirdiyse Değiştirme ya da Sıfırla seçilir; **varsayılan yok**, seçmeden Onayla
kapalı (sunucu da reddeder). Değiştirme'nin cümlesi, mağaza birkaç sayımda sayılıyorsa güvenli seçimin o olduğunu söyler; Sıfırla hiçbir yerde önerilmez. Sayılmayan yoksa soru çıkmaz (Değiştirme gönderilir). Pencere: "Onay geri alınmaz; kasa
uygulamadan önce geri çekebilirsiniz", değişecek ürün, sıfırlanacak ürün, eksik ve fazla adet; kasa eğitimdeyse uyarı (§15 ›
Deneme sürerken uyarı).
Yöneticinin penceresinde ayrıca eksiğin ve fazlanın değeri, net değer (yalnız fark: fazla − eksik; sıfırlanacakları
içermez), Sıfırla seçiliyse sıfırlanacakların değeri (Σ silinecek adet × alış maliyeti; kayıp) ve "sıfırlama dahil net
değer" (fazla − eksik − sıfırlanacaklar; işlem geçmişinin Sıfırla'da sayılmayanları eksiye katan "net"iyle aynı anlam) ve
maliyeti girilmemiş ürün sayısı (fark tarafındakiler, Sıfırla seçiliyse
sıfırlanacaklardakiler de); ikisi de önceden hesaplı, seçim istemcide. Hatalar
koduyla eşlenir ve ekranın dilinde yazılır (`sayimEylemHatasi`).

**Açılış sayımı olmayan ilk sayım.** Mağazada uygulanmış sayım yokken açılış sayımı olmayan her sayım (tam, kategori ya da depo)
uygulanınca açılış sayımını ve dosyadan yüklemeyi (§13) kapatır; bu yüzden uyarılır: "Bu açılış sayımı değil. Onaylanınca
açılış sayımı ve dosyadan yükleme kapanır." (`sayimMetinleri › acilisDegil`, iki dilde). Yerleri:

- Sayım aç formu (`acilisBekleniyor`, `stok.say`): Açılış sayımı işaretli değilken herkese; yetkiliye nasıl işaretleneceği,
  sayana kimin açacağı yazılır. Uyarır, engellemez.
- Sayımın sayfası (`acilisUyarisi`, `stok.onay`; `src/components/magaza/acilis-uyarisi.tsx`): sayılırken, kasadayken ve
  incelemedeyken yalnız yetkiliye; onay penceresi de aynı cümleyle başlar.

Yetkili sayfadaki **Açılış sayımına çevir** ile (onay penceresiyle) sayımı açılış sayımı yapar: `stokSayiminiAcilisaCevir` →
`acilisaCevir`. Kural açılış sayımı açarkenkiyle aynı (`acilisaCevirmeHatasi`): onaylanmamış (sayılıyor, kasada, incelemede)
tam sayım, yalnız Mağaza'da, mağazada uygulanmış sayım yokken ve başka yerin açık sayımı yokken (`ACILIS_TEK`). Kategori ve depo
sayımında uyarı var, düğme yok. Okutmalar, durum ve kasanın hesapladığı fark kalır; belge yeni sürüm alır (eski sayfada "Belge
değişti", kasadaysa kasa yeniden çeker), kasaya `acilis: true` diye gider. Sayım sürüyorsa dosyadan yükleme açılır; bitmişse
önce Saymaya devam. Elle geri çevrilmez. İşlem geçmişi: "Stok sayımı açılış sayımına çevrildi". Göç yok (sütun zaten vardı).

**Deneme kipi, kasa seviye 4'te** (kasanın kendi bildirdiği seviye; panelin duyurusu 3'e inse de aynı). Denemede uygulanan sayım deneme bitince kalır; bu yüzden "uygulanmış sayım"dır
(`uygulanmisSayimVar`, `denemedeUygulananKalir`): ikinci açılış sayımı açılmaz, denemede hesaplanan düz ilk sayım (`egitim`)
gerçek sayım gibi uyarılır ve açılış sayımına çevrilir. Stok özeti de açılışı yapılmış yazar. **Temiz başlangıç:** kasa stoğu
sıfırlayarak başlarsa `deneme_bitti` özetini gönderir; o kasanın özetten önce uygulanmış deneme sayımları artık sayılmaz, yeni açılış
sayımı ve dosyadan yükleme açılır. Eski sayımlar panelde olduğu gibi durur. Bitiş kasa kimliği başına saklanır: sonraki deneme özeti
unutturmaz. **Denemede değişen kasa:** yeni kasanın stok defteri boştur ve eski kasanın belgelerini devralamaz. Yeni kasa ilk kez belge
çekince eski kasanın deneme belgeleri kalıcı sayılmaz (`denemeBelgesiKasada`): açılış sayımı açılır, belgelerin notu eskisidir.

**Deneme kipi, kasa seviye 4'ün altında (ya da seviyesi bilinmiyor).** Denemede uygulanan sayım "uygulanmış sayım" sayılmaz:
deneme bitince açılış sayımı ve dosyadan yükleme açıktır, uyarı gerçek ilk sayımda çıkar. Kasanın deneme kipinde hesapladığı
sayımda uyarı ve çevirme yok, sunucu da çevirmez. Böyle iki açılış sayımı uygulanmışken kasa seviye 4'e geçip denemeyi
bitirirse en eskisi açılış kalır, sonraki düz sayım olur ve farkı kayıp raporuna girer.

**Açılış sayımı olarak işaretleme (yalnız yönetici).** Mağazanın açılış sayımı yoksa yönetici, Mağaza'nın uygulanmış ilk gerçek
tam sayımını kendi sayfasından açılış sayımı olarak işaretler: `stokSayiminiAcilisIsaretle` → `acilisOlarakIsaretle`
(`acilisIsaretiHatasi`). Kart yalnız bu sayımda ve yalnız yöneticide çıkar (`acilisIsaretlenebilir`). Kategori ve depo sayımı,
deneme sayımı ve daha sonraki sayımlar işaretlenmez. Süren bir açılış sayımı varken, denemede uygulanmış açılış sayımı ya da daha eski
tam sayım bugünkü kasanın stoğunda dururken de işaretlenmez; burada kasanın seviyesine bakılmaz (`denemeBelgesiKasada`): stok kasada
durdukça kasa güncellenip devri bildirebilir, ilk sayım o olur. Temiz başlangıç ve kasa değişimi işaretlemeyi açar. Stok ve belgenin
sürümü değişmez (belge kasaya yeniden gitmez); sayımın farkı kayıp raporundan çıkar. Elle geri alınmaz. İşlem geçmişi:
"Stok sayımı açılış sayımı olarak işaretlendi".

İşaret belgede saklanır (`kasa_bildirimleri.isaret`). Kasa sonradan daha eski bir tam sayımı gerçek yaparsa (`gecis`, ör. geri getirilen
deneme belgeleri) işaret aynı işlemde kalkar (`tekAcilisBirak`): sayımın farkı rapora döner, geçiş satırı "açılış işareti kaldırıldı"
der, yönetici ilk sayımı işaretleyebilir. Açılış sayımı olarak açılmış ya da çevrilmiş sayım bu yolla değişmez.

**İkinci açılış sayımı olmaz.** Geri çekilen sayımın geç "uygulandı"sı, bu arada açılan ya da çevrilen açılış sayımından sonra
gelebilir. Onay (`sayimiOnayla`) uygulanmış sayımı yeniden denetler: varsa belge kasaya gitmez, düz sayıma döner (yeni sürüm;
okutmalar ve kasanın farkı kalır) ve yetkiliye söylenir (`ACILIS_DUZE_DONDU`); sayfayı yenileyip yeniden onaylar. İşlem geçmişi:
"Açılış sayımı düz sayıma döndü".

**Saymaya devam, iptal, geri çekme** (`stok.onay`; ekranda ve Sayımlar satırında, durumun izin verdiği kadar:
`sayimEylemleriOf`, geçiş tablosundan). İptal ve geri çekmede neden zorunlu (en az 3 karakter; hazır nedenler tek dokunuşla).
Kasa uyguladıysa geri çekme yok: "Kasa uyguladı: geri çekilemez".

**Kör sayım.** Sayan için sayfanın HTML'i, RSC yükü, eylemlerin yanıtı ve uçlar beklenen, fark, kasanın durumu, eğitim ve
sayılmayan bilgisi taşımaz (`sayimSonrasi` yetkili alanını yalnız `stok.onay`'a koyar; `farkListesi` `stok.onay` ister).

**Geçmiş** işlem kaydından (bitir, onay, iptal, geri çekme; onay satırı fark özetini yazar). "Onay bekliyor" bildirimi
(sayım onayı bildirimi): kasa farkı yazınca zilde ve yetkilinin telefonunda ([BILDIRIMLER.md › Mağaza belgeleri](BILDIRIMLER.md#mağaza-belgeleri-onay-bekliyor-14-aralık-2026)).

### Sayımı silme (31 Aralık 2026)

Sahibin kararı. Asıl yönetici (docs/ROLLER.md › Asıl yönetici) biten sayımı Sayımlar sayfasındaki satırından siler, `SILINENLER_GUN`
(30) gün içinde listenin altındaki **Silinenler**'den geri alır. Kod `src/server/perakende/sayim-silme.ts` (`sayimiSil`, `sayimiGeriAl`,
`silinenSayimlar`), kurallar `src/lib/perakende/sayim-silme.ts`, düğmeler `src/components/magaza/sayim-sil.tsx`.

- **Kim:** yalnız asıl yönetici; hesabın bugünkü rolü, adresi ve açıklığı veritabanından okunur. Öteki yönetici, müdür ve personel ne
  düğmeyi görür ne eylemden geçer. İş geri alınabildiği ve mağaza ekranlarında olduğu için panel oturumuyla yapılır, Yönetim konsolu
  istenmez.
- **Hangi sayım:** uygulandı, iptal ya da geri çekildi. Süren sayım önce iptal edilir, kasayı bekleyen önce geri çekilir. Mal kabul,
  çıkış ve transfer silinmez (veritabanı kısıtı da böyle).
- **Toplanan sayım** (`engelleriOku`): süren "Sayımları topla"daki sayım toplama bitene dek silinmez. Yerinin stoğa yazılmış **son**
  toplamasındaki sayım da silinmez, toplamanın kendisi silinmiş olsa bile: sonraki toplama onu bulamaz, mallarını sormadan stoktan
  düşürürdü. Pencere nedenini ve yolunu yazar: Sayımları topla'da işareti kaldırılıp yeniden toplanınca (adetleri o zaman, görülerek
  stoktan çıkar) silinir. Denemede yazılan toplama da böyledir: deneme bitince gerçek stok olur.
- **Pencerenin gördüğü durum** eylemle gider (`uygulandi`): "stoğa yazılmamıştı" diye onaylanırken kasanın geç "uygulandı" haberi
  gelmişse silinmez, pencere yeni durumu yazar.
- **Yazılan yalnız işarettir** (`silindi_at`, silen). Okutmalar, satırlar, durum, sürüm ve stok değişmez; kasa hiçbir şey görmez. Geri
  alınca satır öncekiyle bayt bayt aynıdır. Satırı silen yol yoktur: 30 gün dolunca sayım ekrandan kalkar ve geri alınmaz, kaydı
  veritabanında durur.
- **Silinen sayım** listede, "Sayımları topla"da (seçim, önceki toplama, toplanacak yer) ve öbür sayımların unutulan okutma ve "başka
  sayımda" notlarında yoktur. Sayfası bağlantısıyla ve Silinenler'den açılır, üstünde silindiği yazar; açılış sayımı olarak işaretlenmez.
- **Kasanın uyguladığı sayım** silinse de stok hesaplarında, toplamada ve kayıp raporunda sayılır: kasa o farkı gerçekten yazdı. Onay
  penceresi bunu söyler; yanlış stok yeni sayımla düzelir. "Başka sayımda" notu da bu yüzden kalır. Toplama ekranında stoğu
  sonradan değiştiren sayım olarak sorulursa "Silinen Sayım #…" yazar. Denemede uygulanıp silinen sayım deneme bitince gerçek stok
  olur ama silinmiş kalır.
- **Geri alma** şube kapalıyken de çalışır, çünkü 30 gün işlemeyi sürdürür; silmek için şube açık olmalıdır.
- **Geç gelen "uygulandı":** geri çekilip silinen sayımı kasa önceden uygulamışsa (`kasaUygulandiYaz`, denemenin devri `gecisiIsle`)
  silinme işareti kalkar, sayım listeye döner, geçmişe "Silinen sayım geri geldi" yazılır.
- **Yarış:** kilit sırası toplamanınki (şube, bildirim sırası, belge): aynı anda basılan "Sil" ile "Topla"dan yalnız biri olur.
- **Önceki sürüme dönüş:** 0.207.0'dan öncesi işareti bilmez, silinen sayımlar listede yeniden görünür; kayıp olmaz.
- **Testler:** `tests/sayim-silme-db.test.ts` (`SAYIM_SILME_TEST_DATABASE_URL`); hata cümleleri `tests/uyari-magaza-ekranlari.test.ts`.

### Ölçüm

12.000 sayılan ve 3.000 sayılmayan ürün, 24.300 okutma (yerel Postgres, `farkListesi`, 7 koşunun ortancası): hepsi 1. sayfa
90 ms (en kötü 172 ms, yük 12,2 KB), son sayfa 73 ms, fark olan 76 ms, sayılmayan 67 ms, iki kez 62 ms (240 satır), bilinmeyen
49 ms, adla arama 69 ms, barkodla arama 74 ms. Aynı belgenin bütün satırları (`belgeGetir`) 4,04 MB JSON: liste bu yüzden
sunucuda süzülür ve sayfalanır.

Farkın değeri (KP-24b; 12.000 sayılan ve 3.000 sayılmayan satır, okutmasız, 14 Ara, 7 koşunun ortancası): hepsi 1. sayfa
yönetici (değerle) 59 ms, müdür (değersiz) 44 ms; fark olan 58 / 40 ms; yanıt 13,5 / 11,6 KB. Maliyet hafif sorguyla aynı
seferde okunur (ayrı sorguyla ilk denemede yönetici 105 / müdür 78 ms idi).

### Tarayıcı denemesi

`scripts/magaza-sayim-onay-e2e.ts` (derlenmiş panel kendi portunda ve veritabanında; Chromium): personel 320 px telefonda sayar,
ikinci telefon aynı rafta aynı ürünü okutur ve gönderimin ortasında bağlantısı kopar; Bitir onu adıyla uyarır, bitirince okutma
kutusu kapanır; geç gelen okutmalar yazılır; kasa imzalı uçla sonucu gönderir (KP-46b); müdür fark listesini 1280 px tabloda ve
320 px kartta görür, süzgeçler ve arama; seçimsiz onay kapalı, Sıfırla ile onay; kasa "uygulandı" bildirir, uygulanmayan satır
görünür, geri çekme yok; ikinci sayımda geri çekme (hazır neden), üçüncüde listeden iptal; personelin sayfası, RSC yükü, listesi
ve uçları kasanın ayırt edici sayılarını taşımaz; taşma, 44 px ve İngilizce. KP-24b: yönetici (şube çereziyle) fark özetinde,
tabloda, kartta ve onay penceresinde (Değiştirme ve Sıfırla) değeri KES ile görür, uygulanmış sayımda da; müdürün sayfası,
RSC yükü ve penceresi değer ve maliyet taşımaz; yöneticinin ekranı 320, 768 ve 1280 px'te taşmaz. Son koşu (14 Ara): 84
denetimin hepsi geçti.

Yeniden koşmak için: boş yerel veritabanı, `DATABASE_URL=… npx tsx scripts/predeploy.ts`, `npx next build` (Turbopack;
Tailwind yalnız onunla işler), sonra `NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=… E2E_PORT=… npx tsx
scripts/magaza-sayim-onay-e2e.ts`.

`scripts/magaza-acilis-e2e.ts` mağazanın açılışından önceki dört adımı dener: girilmemiş geçiş günü (konsol, Satışlar, kapalı
Ayarlar), reddedilen gün sonu (yöneticinin ve müdürün zili), stok koduyla sayım, mobil paralı kasa raporu. Koşma yolu dosyanın
başındadır.

**Kasayı bekleyen belge:** kasa iş sürerken panele 3 saniyede bir kısa bir soru sorar (sözleşme › Kısa stok sorusu), biten sayımı
ve onaylanan belgeyi birkaç saniyede alır. Sayfa da kendini yeniler (`src/components/magaza/kasayi-bekle.tsx`): belgenin durumunu
ilk dakika 1,5 saniyede bir, sonra seyrelterek sorar, değişince yeniden çizilir; ekran görünmezken ve 35 dakikadır dokunulmamışken sormaz (açık unutulan ekran veritabanını uyanık tutmaz),
dönünce ya da dokununca sürer. "Kasa farkı hesaplıyor"
ve "Kasaya gidiyor" durumlarının altında süre yazar: önce "Kasa açıksa birkaç saniye sürer, sayfa kendiliğinden yenilenir", iki
dakikayı geçince kasadan henüz yanıt gelmediği (eski sürümlü kasa 10 dakikada bir sorar), 30 dakikayı geçince kasa bilgisayarının
kapalı ya da çevrimdışı olabileceği.

## 12. Mal kabul ve stok çıkışı ekranları (KP-49)

Mağazada gelen ürün (mal kabul) ve stoktan düşen ürün (stok çıkışı) sayımın okutma ekranıyla okutulur (§10, §11): aynı telefon
ucu, aynı çevrimdışı kuyruk, aynı sözleşme (`v: 1`). Ekranlar perakende şubede açık; kafede (Tuzla, Marina) ve "Tümü"de kafenin
"bu şubede kullanılmıyor" kartı. Göç yok.

### Adresler

| Adres | Ne |
|---|---|
| `/panel/magaza/mal-kabul` | Mal kabul listesi (durum rozeti, kaynak, belge no, tedarikçi, açan, ürün ve adet; telefonda bekleyen okutmalar) |
| `/panel/magaza/mal-kabul/yeni` | Açma formu: kaynak (ithalat, tedarikçi, düzeltme), belge no, tedarikçi adı (serbest), not |
| `/panel/magaza/mal-kabul/[id]` | Taslakta okutma ekranı (Tamamla); sonra durum kartı, eylemler, "Etiket bas" (`katalog.yonet`; [PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §9.10) ve ürünler |
| `/panel/magaza/mal-kabul/[id]/dosya` | Mal kabule dosyadan ekleme (okutma ekranının "Dosyadan ekle" bağlantısı; aşağıda) |
| `/panel/magaza/stok-cikisi` | Stok çıkışı listesi (neden, açan, ürün ve adet; "Onay bekliyor") |
| `/panel/magaza/stok-cikisi/yeni` | Açma formu: neden (hasar, kayıp, tedarikçiye iade, mağaza kullanımı, numune, diğer), not |
| `/panel/magaza/stok-cikisi/[id]` | Taslakta okutma ekranı; yetkiliye Tamamla, personele "Yetkili tamamlar" |

Sayfalar `src/app/panel/magaza/{mal-kabul,stok-cikisi}/` altında ince birer dosya; ortak gövde `src/app/panel/magaza/_fis/`
(liste, yeni, belge). Bileşenler `src/components/magaza/fis-ac-formu.tsx`, `fis-tamamla.tsx`, `fis-eylemleri.tsx`; metinler
`src/lib/perakende/mal-kabul-metin.ts` (kişinin, seçmemişse şubenin dilinde, tr ve en); kurallar `src/lib/perakende/mal-kabul.ts` (saf).

### Açma isteğinin numarası

Belge açılıp yanıt yolda kaybolursa (bağlantı koptu, telefon uyudu) kişi "Başlat"a yeniden basar. Mal belgesi böyle iki kez açılıyordu; sayımda
yerde tek açık sayım kuralı ikinciyi zaten durduruyor ama kişiyi kendi açtığı sayıma götürmüyordu.

- Form isteğe bir numara verir (`src/lib/perakende/acma-islemi.ts`; mal belgesi, transfer ve sayım formu). Yanıtı gelmemiş istek **aynı bilgilerle**
  yinelenirse aynı numarayla gider; bilgi değiştiyse ya da yanıt geldiyse yeni numara alır. Aynı faturanın ikinci kolisi için bilerek açılan
  belge bu yüzden yeni belgedir.
- Sunucu o numarayla açılmış belge varsa yenisini açmaz, onu döndürür (`acilmisBelge`); işlem geçmişine ikinci "açıldı" satırı düşmez. Aynı anda gelen iki
  istek numaranın kilidinde sıraya girer, veritabanında da şube ve numara tekildir. Yeni bölümle açılan sayımda ("Bölüm 3") bölüm de ikinci kez açılmaz.
- Numara kişiye ve belgenin türüne bağlıdır: başkasının ya da başka türün numarası "bilgi geçersiz" ile reddedilir. Numarasız istek (eski sekme) eskisi gibi açar.
- Mal belgesinde ve transferde yanıtı gelmeyen istek telefonda bir gün saklanır (şube, kişi ve tür başına en son bir tanesi): formdan çıkılıp
  dönülse, sayfa yenilense ya da uygulama kapansa da aynı bilgilerle yineleyen kişi ilk belgesini bulur. Belge gelince ya da kural reddedince
  silinir; sonucu belirsiz hatada (`kesinSonuc`) kalır. Telefon kayda izin vermiyorsa numara yalnız açık formda durur. Sayım formu
  saklamaz: yerin açık sayımı tektir, ikinci istek onu söyler.
- Formdan çıkıp dönenin mal belgesi bu arada okutulmuş, bitirilmiş ya da iptal edilmişse sunucu bunu söyler (`kullanildi`): kişi onu
  bulmuştur, form yeni numarayla baştan başlar ve yeni belge açılır. Açık formda yineleyen ise ilk belgeyi görmemiştir, hep ona gider.
- "Bu numarayla belge var" uyarısı isteğin kendi açtığı belgeyi saymaz, başkasınınkini sayar. Açık formda yinelenen istekte bir daha sorulmaz.
- Yeni seçilen bölüm adıyla karşılaştırılır: kaybolan istek "1. bölüm"ü kaydettiyse yenilenen listeden seçilince de istek aynıdır.

Testler: `tests/acma-islemi.test.ts`, `tests/belge-acma-islemi-db.test.ts`, formlar `tests/mal-kabul-bolum-secimi.test.ts` ve `tests/sayim-ac-formu.test.ts`.

### Kurallar (veri katmanında)

- **Açma:** ithalat ve tedarikçi belge numarası ister; tedarikçi ayrıca tedarikçinin adını; düzeltme not ister. Stok çıkışında
  neden zorunlu; kayıp ve diğer için not zorunlu (`NOT_ZORUNLU_NEDENLER`). Numune ayrı neden (S-14, 19 Aralık 2026; göç 0144
  yalnız denetimi genişletir): "Mağaza kullanımı" (`ic_kullanim`) vitrinde ya da mağazada kullanılan, "Numune" (`numune`)
  numune verilen ürün; numune yalnız kasa onu tanıyorsa seçilir (Kasa uçları › Numune). Eski "iç kullanım" belgeleri olduğu
  gibi kalır. Yabancı şubenin aylık dosyasında numune ayrı satır, ayrı adla ("Numune" / "Sample").
  Form aynı şemayla denetler (`fisFormEksigi`), sunucu yeniden denetler. Belge numarasının örneği (yer tutucu) şubenin
  ülkesine göredir, dilinden değil (15 Aralık 2026; İngilizce dilli Türkiye mağazası da Türkiye örneğini görür): Türkiye'de
  ithalat "Örn. 26341300IM000123" (gümrük beyannamesi), tedarikçi "Örn. ABC2026000000042" (e-Fatura); Kenya'da "Örn.
  24KE0001234" ve "Örn. INV-0042" (İngilizcede "e.g. …"). Yalnız örnektir: sunucu numaranın biçimini denetlemez.
- **Aynı belge numarası:** bu şubede aynı numarayla açılmış (iptal ve geri çekilmiş hariç) mal kabul varsa form ve belge uyarır,
  engellemez ("Yine de aç"; `ayniBelgeNoluMalKabuller`; numara yalnız harf ve rakamlarıyla karşılaştırılır, büyük küçük harf
  duyarsız).
- **Tamamla:** mal kabulde `stok.say` (sayan tamamlar), stok çıkışında `stok.onay` (personel açar ve okutur, yetkili tamamlar).
  Bilinmeyen barkodlu okutma (ürün tanıtılınca kendiliğinden eşleşir, §4 › Bekleyen barkod; yanlış koddaysa "Barkodu düzelt" ile doğru ürüne geçer, §4 › Barkodu düzeltme) ya da arşivdeki ürün varsa Tamamla durur ve nedeni yazılır (`tamamlamaEngelleri`; ekran da aynı
  kuralla gösterir); hiç ürün yoksa, satır sınırı aşılırsa ya da adetle sayılmayan ürün varsa da tamamlanmaz. Pencere özeti (ürün, adet) ve "Tamamlanan mal kabul kasaya gider; kasa
  uygulamadan önce yetkili geri çekebilir" der; kasanın stok desteği yoksa uyarısı da orada.
- **Geç gelen okutma:** Tamamla belgeyi kapatır; sonradan gelen okutma `belge_kapali` ile reddedilir, belgeye yazılmaz (sayımdan
  farklı: orada geç gelen yazılır ve sayım yeniden kasaya gider). Bu yüzden başka telefon hâlâ okutuyor olabilirse ya da bu
  telefonda gönderilmemiş okutma varsa pencere "Tamamlarsanız henüz gönderilmemiş okutmalar bu belgeye yazılmaz: önce okutanların
  bitirmesini bekleyin" der ve onay kutusu işaretlenmeden Tamamla kapalıdır, nedeni düğmenin üstünde yazar ve kutuya götürür (`gecKalanOnayiGerekir`; sayımın "yine de
  bitirebilirsiniz" notu fişte yok). Reddedilen okutmalar kapanmış belgenin ekranında nedeniyle ("Mal kabul kapandı") listelenir
  ve "Listeden kaldır" ile telefondan silinir; telefondaki kuyruk uyarısı bulunulan belgeye bağlantı vermez (`TelefondakiKuyruklar`
  `bu`; kapanmış sayımın ekranı da aynı).
- **Sürüm:** Tamamla, iptal ve geri çekme belgenin sürümünü taşır; arada değişmişse "Belge değişti, yeniden yükleyin". İki
  Tamamla yarışında biri yazar, işlem geçmişinde tek satır.
- **Taslakken iptal edilen fişin okutmaları durur** (24 Aralık 2026): mal kabul, stok çıkışı ve transfer sayfası onları salt okunur
  gösterir (`belgeGetir`); ürün tanıtma bağlantısı ve etiket yoktur, stok hareketi yazılmaz.
- **İptal ve geri çekme:** yalnız `stok.onay`; neden zorunlu (hazır nedenler ya da serbest). Geri çekme tamamlanmış ve kasanın
  henüz uygulamadığı belgede; uygulanmışta "Kasa uyguladı: geri çekilemez". Depo transferinde düzeltme her yerde ters yönde yeni
  transferdir (pencere, durum kartı, ret cümlesi, işlem geçmişi): sayım ya da stok çıkışı mağazanın toplamını bozardı. Geri çekilen ve iptal edilen kasanın listesine
  girmez.
- **Kapı:** belge bu şubenin ve bu türün olmalı; başka şube, başka tür, kafe ve "Tümü" reddedilir. Telefon ucu üç türü de
  kabul eder; GET belge yanıtının başlığına yalnız `tur` eklendi (ek alan, sözleşme aynı).

- **Yanıtı kaybolan istek iki kez sayılmaz:** okutmanın, geri almanın ve adet düzeltmesinin kimliğini istemci üretir (uuid,
  telefonun kuyruğunda saklanır), yazım kimliğe göre etkisiz yinelenir (`olaylariYazIslemde`). Sayım, mal kabul, stok çıkışı ve
  depo transferi aynı yoldadır: ağ sunucu yazdıktan sonra koparsa aynı istek yeniden gider ve "yinelenen" yanıtını alır,
  belge o arada kapanmış olsa da. Geri alınmış okutmayı yeni kimlikle ikinci kez geri alma `zaten_geri_alindi` ile
  reddedilir. Dört tür için `tests/magaza-mal-kabul-db.test.ts`.

### Mal kabule dosyadan ekleme (22 Aralık 2026)

Tedarikçinin çeki listesi (barkod ya da stok kodu, adet) açık mal kabule dosyayla eklenir. Dosyadan açılış sayımının (§13)
okuyucusu, planı, ekranı ve yazma yolu ortaktır (`DosyaBelgesi` "mal_kabul"; `src/server/perakende/sayim-dosya.ts` › `DosyaIsi`);
burada yalnız ayrılanlar yazılıdır. Binlerce satırlık belge için göç 0152 geri alma dizinini ekler.

- **Kim, ne zaman:** `stok.say` (okutan ekler ve geri alır), yalnız mal kabul açıkken (taslak). Kapanmış belgede eklenmiş
  dosyalar okunur. Eylemler `src/server/actions/magaza-mal-kabul-dosya.ts`.
- **Sütunlar:** Barcode, SKU, Quantity (Barkod, Stok kodu, Adet; barkod ve stok kodundan biri yeter). Sayım zamanı ve bölüm
  okunmaz; olayın anı yükleme anıdır. Adet tam sayıdır: küsuratlı, eksi ve metin adet yazılmaz ve nedeniyle listelenir.
- **Bilinmeyen barkod okutmanın kuralındadır** (§4 › Bekleyen barkod): uyarıyla yazılır, ürününü bekler, ürün tanıtılınca
  kendiliğinden bağlanır; o güne kadar Tamamla'yı durdurur. Önizleme ve sonuç kaç barkodun beklediğini söyler, satırları
  sorunlulardan hemen sonra gösterir. **Bilinmeyen stok kodu** yazılmaz (telefon stok koduyla okutmaz, bekleyecek barkod yok):
  sorunlu satır olarak listelenir; ürün eklenince aynı dosya yeniden yüklenir ve yalnız eksik satırlar yazılır.
- **Yalnız okutulabilir kod bekler** (`okutulabilirKod`): toplam satırı, `#N/A`, `-`, `8680001000017.0` ya da `="…"` gibi hücre
  sorunlu satırdır, yazılmaz ve toplam adede girmez. Sayı hücresinden okunan bilinmeyen kod da ancak boyu ve sağlaması tutan bir
  barkodsa bekler (baştaki sıfır gitmiş olabilir). Katalogdaki kod biçimine bakılmadan tanınır.
- **Barkod ve stok kodu birlikteyse:** barkod tanınmazsa satır stok koduyla eşlenir ve uyarır (olay ürünün kimliğiyle, barkodsuz
  yazılır); barkod bir ürünün, stok kodu başka ürününse barkodunki yazılır ve uyarır. Açılış sayımında dolu barkodun yanındaki stok
  koduna bakılmaz.
- **Dosyadaki adet alınmış sayılır:** satırlar okutma olayıdır, sonradan okutulan üstüne eklenir. Bunu dosya sayfası, sonuç
  kartı ve dosyadan satırı olan mal kabulün okutma ekranı yazar (belge yanıtında `dosyadan`, yalnız mal kabulde). Eksik gelen
  mal ya da yanlış satır dosyadan düzeltilir: geri al, düzelt, yeniden ekle.
- **Üstüne ekleme görülmeden olmaz:** dosyadaki ürünün ya da bekleyen barkodun bu mal kabulde başka kaynaktan (telefon, başka
  dosya) duran adedi önizlemede uyarıdır ve planın özetine girer (`ustune`): önizlemeden sonra değiştiyse dosya yazılmaz, yeniden
  önizletilir. Dosyada olmayan ürünün okutması önizlemeyi bayatlatmaz. Açılış sayımında öze girmez (§13).
- **Tamamla penceresi ve dosya:** pencere belgedeki dosya olaylarının sayısını da taşır (`dosyaOlayi`; ekleme ve geri alma
  artırır, telefonun okutması girmez). Pencere açıkken dosya eklenir ya da geri alınırsa Tamamla "Belge değişti, yeniden yükleyin"
  der: kapanan belge pencerede görülen dosyalarla kapanır.
- **Arşivdeki ürün** uyarıyla yazılır; Tamamla okutmadaki gibi durur.
- **Aynı dosya:** bu mal kabule ikinci kez eklenirse uyarır ve yazılmış satırları yazmaz. Aynı içerik şubenin başka mal kabulüne
  (iptal ve geri çekilmiş hariç, geri alınmamış) eklenmişse belge numaralarıyla uyarır, engellemez. Öbür belgeler planın özetine girer ve aynı dosyanın yüklemeleri şube içinde
  sıraya girer: önizlemeden sonra (ya da aynı anda) başka belgeye eklenen dosya yazılmaz, yeniden önizletilir ve uyarı görülür.
- **Eklenmiş satır belgedeki hâliyle anlatılır** (`oncedenYazilmis`; açılış sayımında da): aynı dosyanın önizlemesi yazılmış satırı
  bugünkü katalogla yeniden eşlemez, okutma olayının ürününü ve barkodunu gösterir. Hâlâ ürününü bekleyen satır (ürün yalnız stok
  koduyla eklenmiş olsa da) ve ürünü artık adetle sayılmayan satır nedeniyle uyarır; bekleyen barkod sayısı Tamamla'nınkiyle aynıdır.
- **Elle değişen satır:** dosyanın bir satırı tek başına geri alınmış ya da adedi düzeltilmişse aynı dosya onu yeniden yazmaz ve
  bunu satırında söyler; yeni kuşak kimlik yalnız dosyayla birlikte geri alınan satıra verilir (açılış sayımında da).
- **Geri alma** §13'teki gibi: dosyanın her satırının geri alma olayı; telefonların okuttuğu değişmez.
- **Yer:** satırlar belgenin yerine (Mağaza ya da depo) girer; ekranın alt satırı depoyu yazar.
- İşlem geçmişi: "Mal kabule dosyadan eklendi", "Mal kabule dosyadan eklenen satırlar geri alındı".
- Testler: `tests/magaza-sayim-dosya.test.ts` (okuma, plan, metinler, sayfa), `tests/magaza-mal-kabul-db.test.ts` (yazım, bekleyen
  barkodun bağlanması, ikinci yükleme, başka mal kabul, geri alma, kapanmış belge, yetki, kafe).
- Tarayıcı denemesi: `scripts/magaza-mal-kabul-dosya-e2e.ts` (Chrome; müdür, 390 ve 1280 px): .xlsx ve .csv çeki listesi, bilinmeyen
  barkod ve stok kodu, küsuratlı adet, yinelenen satır, aynı dosyanın uyarısı, tek okutmanın ve dosyanın geri alınması, düzeltilmiş dosya,
  Tamamla; yatay taşma yok, dokunmatik hedefler en az 44 px.

### Durumlar

| Belge | Listede |
|---|---|
| taslak mal kabul | Okutuluyor |
| taslak çıkış, okutması var | yetkiliye Onay bekliyor, personele Hazırlanıyor |
| onaylandı | Kasaya gidiyor (kasa uygulayana dek yetkili geri çekebilir) |
| uygulandı | Uygulandı (belgede "Kasa uyguladı: stok güncellendi"; uygulanmayan satırlar belgede) |
| uygulandı, denemede girildi ve gerçek stok oldu (`gercek_oldu_at`) | Uygulandı ve "Deneme sırasında girildi, {an} tarihinden beri gerçek stok" (listede de; sayımda yalnız `stok.onay` sahibine) |
| uygulandı, kasa deneme kipinde (`egitim`) | Eğitimde uygulandı (Sayımlar listesinde, sayımın ve dosya sayfasının başlığında da, yalnız `stok.onay` sahibine: sayan "Uygulandı" görür; belgede "Kasa eğitimde uyguladı: gerçek stok değişmedi" ve deneme notu, §15 › Deneme sürerken uyarı; sözleşme › Eğitim) |
| iptal, geri çekildi | nedeniyle |

İptal düğmesi belgenin türüyle: "Mal kabulü iptal et" / "Cancel receipt", "Çıkışı iptal et" / "Cancel removal". Uzun belge
numarası ve tedarikçi adı (şemanın sınırı 60 ve 120 karakter, boşluksuz da) her yerde satır kırar: 320 px'te taşmaz.

Belge ekranı en çok 300 ürün satırı gösterir ("ve N ürün daha"); tamamı kasaya gider.

### Ürünü kasaya inmemiş belge (29 Aralık 2026)

Mal kabul, stok çıkışı ya da transferin bir ürünü kasada yoksa kasa belgeyi bekletir (sözleşme › `urun_yok`) ve o belge beklerken
sayımlar da uygulanmaz (`onceki_belge`). Kasa 0.139.2'den beri böyle bir belge beklerken yeni ürünleri gün kapalıyken de kendisi
çeker, belge kendiliğinden işlenir; ekran da bunu söyler, mağazadan iş istemez. Kasa 0.139.3'ten beri biten sayımda da sonuçtan önce
ürünleri alır; yine olmayan ürün sonuca `kasadaYok` ile girer, sayım yeniden bitirilince kasa bir daha bakar.

- **Belgede ve listesinde:** kaç ürünün kasada olmadığı (bir kısmı inince kasanın yeni sayısı), bilinen adları ve sırayla ne olacağı; acelesi olan için kasanın düğmesi
  (Yönetim › Ürünler › Menüyü yenile, İngilizcesi Refresh products). Bekleyen sayımın durum kartında beklenen belgeye bağlantı.
- **Adlar tahmin değildir:** kasa yalnız sayı bildirir. Ad, kasanın son stok bildiriminden bulunur (`stok/ozet`; stoğu tutulan her
  ürün sıfırıyla oradadır, olmayan ürün o an kasada yoktur). Bildirim eskiyse adaylar kasanın sayısından çok olabilir: ürün listesini
  son aldığından beri değişmemiş olanlar elenir, yine çoksa "son stok bildiriminde olmayan ürünler" diye yazar. Bildirimin anı yazılır. Kasa hiç stok bildirmediyse yalnız
  aşağıdaki, kasaya gönderilmeyen ürünler bilinir; önce inmiş, sonra satıştan kalkmış olabilirler, kesin denmez.
- **Kasaya hiç gitmeyecek ürün** (fiyatı yok, satışta değil, arşivde, KDV'si eksik ya da geçersiz) nedeniyle yazılır: onu beklemek
  çözmez, önce Ürünler ekranında düzeltilir. Listenin başında durur, uzun listede katlanmaz. Personele "müdüre haber verin" yazar.
- **Tamamla penceresi** aynı kartı önceden gösterir, engellemez; okunamazsa kart çıkmaz, pencere açılır. Kasa hiç stok bildirmediyse bir şey söylemez.
- Adet yazılmaz (kör sayım). Bekleyen belge yokken listede ek sorgu yoktur.

Kural `src/lib/perakende/kasada-yok.ts`, metinler `kasada-yok-metin.ts`, okuma `src/server/perakende/kasada-yok.ts`, kart
`src/components/magaza/kasada-yok.tsx`. Testler: `tests/kasada-yok.test.ts`, `tests/kasada-yok-db.test.ts`,
`tests/fis-tamamla-ekran.test.ts`, `scripts/magaza-mal-kabul-e2e.ts`.

### Menü

Mağazanın Stok grubu: Sayım, Mal kabul, Stok çıkışı (`NAV_TREE`; komut paleti `MAGAZA_PALETI`, `screenFeatureOn` ile şubenin
tipine göre). Telefonun alt çubuğu: personel ve müdürde Sayım, Mal kabul ve ardından eski hücreler (boş hücre yok); yönetici
yalnız Sayım; Stok çıkışı çekmecede ve palette. Zayi perakende şubede kapalı (`TIPLI_EKRANLAR`, kafede açık; eylemleri de
`ekranAcikOlmali` ile reddeder). Kafenin menüsü, paleti ve alt çubuğu aynı (`tests/ekran-para.test.ts`,
`tests/is-turu-ekranlari.test.ts`).

### Testler

`tests/magaza-mal-kabul.test.ts` (veritabanısız: engeller ve metni, belge no, durum, eylem ve hata, form ile şema, iki dilde
metinler, kuyruğun türü, palet, Zayi, katalog, sayfalarda kör sayım), `tests/magaza-mal-kabul-db.test.ts`
(`MAL_KABUL_TEST_DATABASE_URL`: telefon ucuyla mal kabul, bilinmeyen barkod, geri alma, sürüm, kasanın listesi ve uygulaması,
uygulanandan sonra geri çekme, aynı belge no, arşivdeki ürün; çıkışta personel tamamlayamaz ve iptal edemez, müdür tamamlar;
eşzamanlı Tamamla; geri çekme ve iptal; başka şube, tür, kafe ve "Tümü"). Değişen eski testler: tedarikçi mal kabulüne ad
(`tests/stok-belgesi-db.test.ts`, `tests/stok-belgesi-inceleme-db.test.ts`, `tests/stok-kasa-db.test.ts`), menü beklentileri
(`tests/ekran-para.test.ts`, `tests/is-turu-ekranlari.test.ts`), tarama izinleri (`tests/stok-belgesi.test.ts`,
`tests/perakende-katalog.test.ts`).

### Tarayıcı denemesi

`scripts/magaza-mal-kabul-e2e.ts` (derlenmiş panel kendi portunda ve veritabanında; Chromium; İngilizce mağaza): personel 320 px
telefonda mal kabul açar (form denetimi), okutur, bilinmeyen barkod Tamamla'yı durdurur, geri alır; ikinci telefon gönderimin
ortasında bağlantısını kaybeder; Tamamla penceresi uyarısıyla; kasa imzalı uçla listeyi alır ve "uygulandı" bildirir; aynı belge
numarası uyarısı; çıkışı personel hazırlar, müdür "Onay bekliyor" görür ve tamamlar; geri çekme ("Wrong document") ve listeden
iptal; Zayi mağazada kapalı, Tuzla'da açık; menüler; taşma, 44 px ve İngilizce. İnceleme düzeltmeleriyle eklenenler: Tamamla
penceresinin geç okutma uyarısı ve onay kutusu, kapanmış fişte reddedilen okutmalar ve "Clear list", eğitimde uygulanan çıkış
("Applied in training"), iptal düğmesinin adı, en uzun belge numarası ve tedarikçi adıyla 320 px. Son koşu (12 Ara): 107 denetimin hepsi geçti;
aynı derlemeyle KP-48b denemesi (`scripts/magaza-sayim-onay-e2e.ts`, kapanmış sayımın ekranı da `bu` ile) 62 denetimin hepsi geçti.
Ekran görüntüsüyle (`E2E_EKRAN`) koşulursa Playwright'ın tam sayfa görüntüsü telefonun dokunmatik öykünmesini (pointer: coarse)
düşürür ve sonraki 44 px denetimleri fareli boyutu ölçer: 44 px için görüntüsüz koşun (denetim düşerse iletisi `pointer:coarse`
durumunu yazar).
Aynı derlemeyle KP-48b denemesi (`scripts/magaza-sayim-onay-e2e.ts`) hepsi geçti. KP-48a denemesinde (`scripts/magaza-sayim-e2e.ts`)
4x CPU yavaşlatmalı ölçümde okuyucunun bir kodu ikiye bölündü (üç denetim: bir kez yazıldı, bölünmedi, bilinmeyen barkod); taban
dal (KP-48b) aynı makinede, aynı yükte aynı üç denetimle düştü: bu ekranların değişikliği değil, makinenin yükü (yük ortalaması
3–9, başka testler koşarken).

Yeniden koşmak için: `DATABASE_URL=postgres://…/<boş yerel veritabanı> npm run build`, sonra
`NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=… E2E_PORT=… npx tsx scripts/magaza-mal-kabul-e2e.ts`.

## 13. Dosyadan açılış sayımı (KP-48c)

Kâğıtta ya da el okuyucusuyla yapılmış açılış sayımı bir dosyayla sayıma eklenir. Yalnız açılış sayımında (`acilis = true`),
yalnız `stok.onay` sahibine (yönetici, müdür) ve yalnız sayım sürerken (`sayiliyor`). Göç yok: dosyanın satırları sıradan
okutma olaylarıdır; Bitir, onay ve kasanın uygulaması değişmez (t* dosyadaki en erken an olabilir). Kafe (Tuzla, Marina) ve
telefonun, kasanın okutma davranışı değişmez.

### Adres ve ekran

- Sayım ekranında yalnız bu üç koşulda "Load counts from a file" bağlantısı (Türkçede "Dosyadan sayım yükle"); sayfa istemciye
  yalnız bir bayrak verir (`dosyadan`, kör sayım). Sayfa `/panel/magaza/sayim/[id]/dosya` (`sayimDosyaYolu`); menüye,
  palete, Yardım'a ve asistana girmez. Kapı sayım sayfalarınınki (`magazaKapisi("stok.onay")`): personel kendi ana ekranına
  döner, kafede ve "Tümü"de tek cümle (mağaza tablolarına inilmez). Olağan sayımda "Only an opening count can be loaded from a
  file."; bitmiş sayımda yüklenmiş dosyalar okunur, yükleme ve geri alma yok.
- Ekran `src/components/magaza/sayim-dosyasi.tsx` (KP-21'in düzeni), metinler `src/lib/perakende/sayim-dosya-metin.ts`
  (Türkçe ve İngilizce eş). Sırasıyla: açıklama ve zaman kuralı; "Download template" (başlıklı, BOM'lu boş CSV, şubenin dilinde);
  dosya seçimi (.xlsx ya da .csv, en çok 4 MB); önizleme: sayaçlar (geçerli, uyarılı, sorunlu satır, ürün, toplam adet), en
  erken ve en geç an şubenin saatiyle, birden çok satırdaki ürünler, önceden yüklenmiş satırlar, dosyanın notları; satırlar önce
  sorunlu, sonra uyarılı, sonra geçerli; ilk 200 satır çizilir, "Show more" 200 satır daha. Sorunlu satır varsa "Skip the M rows
  with problems and load the rest" işaretlenmeden "Load N rows into the count" kapalı; yazılacak satır yoksa (hepsi önceden
  yüklenmiş) düğme kapalı ve nedenini söyler. Sonuç (yazılan, önceden yüklenmiş, atlanan) görünür alana kayar, odak onda,
  `aria-live` bölgede de okunur; "Back to the count". Hata ("The count or the file changed: preview again" gibi) görünür alana
  kayar, odak "Preview again"e geçer. Bu sayıma yüklenmiş dosyalar listesi (ad, yükleyen, an, satır, durum: Loaded / Undone)
  ve her yüklü dosyada onay pencereli "Undo this file". Çift tıklama tek istek gönderir; yükleme ve geri alma sürerken sayfadan
  çıkış sorulur.
- Hata durumları: dosyanın baytları seçilince belleğe alınır, yükleme önizlenen baytları gönderir (dosya tablo programında
  düzeltilip diske kaydedilse de istek düşmez; düzeltilmiş dosya yeniden seçilip önizlenir); seçimle okuma arasında değişen ya
  da okunamayan dosyada "The file changed or can't be read: choose it again." ve dosya seçme düğmesi. Geri alma isteği yolda
  düşerse pencere kapanır, uyarının kodlu cümlesi (yanıt gelmediyse "it may have been saved…", P-202) görünür alana kayar ve
  odak onda; yüklemede de böyle. Yazımdan
  sonraki okuma (liste, geri almadan sonraki önizleme) düşerse başarı yerinde ve odakta kalır, genel hata kurulmaz: listede
  "This list couldn't be refreshed…" notu ve "Refresh the list" (önizleme okunamazsa eski önizleme kalkar). Sayım başka yerden
  kapanırsa (telefonda Bitir) yükleme "kapalı" yanıtı alır; dosya seçme düğmeleri ve atla kutusu kalkar.

### Dosya biçimi

Sütunlar başlıkla bulunur (büyük-küçük harf, boşluk ve noktalama ayırmaz; İngilizce ve Türkçe eş adlar): `Barcode` (`Barkod`,
`EAN`, `GTIN`), `SKU` (`Stock code`, `Stok kodu`; barkod hücresi boşsa ya da yalnız görünmeyen karakter taşıyorsa ürün stok
koduyla eşlenir, önce tam, yoksa sondaki noktası sayılmadan ve yalnız tek ürün tutuyorsa; ikisinden biri zorunlu), `Quantity` (`Qty`, `Count`, `Adet`, `Miktar`; zorunlu), `Counted at` (`Count time`,
`Date`, `Time`, `Sayım zamanı`, `Tarih`; zorunlu, tarih ve saat tek hücrede), `Section` (`Location`, `Bölüm`, `Raf`; isteğe
bağlı, olayın bölümü). Tanınmayan sütun yok sayılır ve notta söylenir; zorunlu sütun eksikse dosya hatası (satır önizlemesi
yok). .xlsx'te "Count" ya da "Sayım" adlı sayfa, yoksa görünen ilk sayfa okunur. En çok 20.000 veri satırı; boş satır atlanır.
Okuyucu KP-21'inki (`ice-aktarma-dosya.ts`, `xlsx-oku.ts`: ayırıcı, BOM, kodlama, zip sınırları, bilimsel gösterim); KP-21'in
davranışı değişmedi.

### Zaman kuralı

Ofsetli ya da `Z`'li ISO an olduğu gibi okunur. Ofsetsiz `YYYY-MM-DD HH:MM[:SS]`, `DD/MM/YYYY HH:MM[:SS]`, `DD.MM.YYYY
HH:MM[:SS]` ve .xlsx'in tarih hücresi şubenin saat diliminde (`saatDilimiOf`; Kenya Africa/Nairobi). Gün önce yazılır (ay 12'den
büyükse hata), saatsiz tarih hata. Gelecek an (sunucunun şimdisinden 5 dakika sonrası) hata; **alt sınır yok**: belgenin
açılışından önceki an kırpılmaz (kâğıtta sayılıp sonra girilen sayım; sözleşme › Saat ve sıra, §4). Bir yıldan eski an uyarı
(yazılır). Olayın `zaman`'ı ve `istemci_zamani`'ı dosyadaki an, `varis_at` yükleme anı.

### Doğrulama

Önizleme ve yükleme aynı saf planı kurar (`sayimDosyaPlani`, `src/lib/perakende/sayim-dosya.ts`). Satır geçerli, uyarılı ya da
sorunlu; nedeni kodla, metni şubenin dilinde, satır başına en çok 5 neden.

- Barkod sayım ekranıyla aynı normalleştirmeyle ve aynı kuralla eşlenir (arşivdeki ürün de; tam tutmazsa aynı barkodun başka
  yazımı yalnız tek ürün çıkarsa). Katalogda yoksa sorun: "Unknown barcode: not in
  this shop's catalogue" (stok kodunda "Unknown SKU…"); satır yazılmaz ve beklemez. Ürün eklendikten sonra aynı dosya yeniden
  yüklenince yalnız eksik kalan satırlar yazılır. Tablo programının sayıya çevirdiği kod (bilimsel gösterim) ve 80
  karakterden uzun barkod sorun.
- Adetle sayılmayan ürün (metre, kilo) sorun.
- Adet tam sayı: kesirli ("2.5", "2,5"), eksi, binlik ayırıcılı ("1,200": belirsiz) ve metin sorun; `0` uyarı ve yazılmaz
  (sayılmayan ürün onayda karara bağlanır). .xlsx'te birleştirilmiş adet hücresi bir kez yazılmış adettir: birleşimin öbür
  satırları sorunlu ("Quantity is in a merged cell…"), ayrı kodları örtüyorsa ilk satır da; birleştirilmiş barkod satır satır
  yinelenir. Mal kabul dosyasında da böyle; ürün içe aktarmanın okuması değişmez (`xlsxOku` › `birlesik` seçeneği).
- Aynı ürün birden çok satırda olabilir (bölüm bölüm sayılmış): toplanır. Ürünün belgedeki toplamı 1.000.000'u aşarsa aşan satır
  sorun. Başka kaynaktan (telefon, kasa, başka dosya) zaten sayılmış ürün uyarı: "Already counted in this count: N. The file
  adds to it".
- Yükleme belgenin ürün sayısını 12.000'in üstüne çıkarırsa dosya hatası.
- Açılış sayımı hep tam sayım olduğundan "kategorilerin dışında" uyarısı (kural telefonla aynı: yazılır, onayda işaretlenir) bugün
  çıkmaz.

### Yazma

Önizleme hiçbir şey yazmaz; yanıtı planın özetini taşır (sha256: belge, sürümü, dosyanın sha256'sı ve satır sonuçları).
Yükleme aynı dosyayı yeniden gönderir; sunucu dosyayı yeniden okur, `subeKilitle` → `belgeKilitle` altında planı yeniden kurar,
özet tutmazsa hiçbir şey yazmaz ("The count or the file changed: preview again"; telefonun araya giren okutması yalnız uyarıyı
değiştirdiğinden özeti bozmaz, katalogdaki değişiklik bozar). Sorunlu satır varken atlama seçilmeden yazılmaz. Olaylar mevcut
çekirdekle tek işlemde yazılır (`olaylariYazIslemde`, dosya seçeneği: alt sınır yok, 200'lük gönderim sınırı yok):

- kimlik sha256(belge, dosyanın sha256'sı, satır no) → uuid: aynı dosya ikinci kez yüklenirse olaylar "yinelenen" olur, yazılan
  0 ("This file was already loaded into this count");
- `cihaz` `dosya:<dosyanın sha256'sının ilk 16 hanesi>`, `cihaz_adi` dosyanın adı (80 karakter), kişi yükleyen, `bolum`
  Section sütunu;
- cihaz satırının `kuyrukta`'sı 0: dosya Bitir'in "geride kalan cihaz" uyarısına girmez, cihaz listesinde "File: stock.xlsx"
  ("Dosya: …") diye görünür;
- işlem geçmişi: "Açılış sayımı dosyadan yüklendi" (belge, dosya adı, yazılan, atlanan, önceden yüklenmiş).

### Geri alma

"Undo this file": dosyanın (cihaz anahtarı) geri alınmamış her olayı için mevcut geri alma olayı (`adet = −asıl`,
`geri_alinan = asıl`, belirleyici kimlik) tek işlemde; yalnız `stok.onay`, yalnız sayım sürerken. İkinci geri alma etkisiz;
telefonların ve kasanın okutmaları değişmez; t* geri alınmamış en eski olaydan. İşlem geçmişi: "Dosyadan yüklenen açılış sayımı
geri alındı". Geri alınan dosya yeniden yüklenebilir (olay kimliği bir sonraki kuşaktan).

### Testler

`tests/magaza-sayim-dosya.test.ts` (veritabanısız: başlık eşleme, zamanın her biçimi ve saat dilimi, gelecek, alt sınırın
yokluğu, yıl uyarısı, adet, plan, kimlik ve özet, sorun ve ekran metinlerinin iki dilde eşliği, ret kodları, yol ve sayfanın
kapısı, sayfanın bileşene verdiği alanlar, sayım ekranındaki bağlantının bayrağı, ekranın düzeni ve hata durumları, kör sayım
taraması); `tests/magaza-sayim-dosya-db.test.ts` (`MAGAZA_SAYIM_DOSYA_TEST_DATABASE_URL`: yetki, başka şube, "Tümü" ve kafe
şubesi (kafede mağaza sorgusu yok), önizleme yazmaz, atlama ve özet, dosyanın anıyla kırpmadan yazma, telefon yolunun hâlâ
kırpması, gelecek an, aynı dosya ikinci kez, yalnız görünmeyen karakterli barkod hücresinin stok koduna düşmesi, geri alma ve
yeniden yükleme, Bitir'in cihaz listesi ve t*, olağan sayımın reddi, 3.500 satırlık .xlsx ve .csv ölçümü).

**Ölçüm** (yerel Postgres, 3.500 satır; ortanca / p95 ms): .xlsx önizleme 203 / 355, .csv önizleme 113 / 156, .xlsx yükleme
809 / 1.092, .csv yükleme 828 / 862 (hedefler önizlemede 1,5 sn, yüklemede 3 sn; dizin gerekmedi). Tarayıcıda 320 px telefonda
3.500 satırlık .xlsx dosyanın seçiminden önizlemenin çizimine 308 ms (50 ms'yi aşan iş yok), yükleme 865 ms.

Tarayıcı denemesi `scripts/magaza-sayim-dosya-e2e.ts` (derlenmiş panel kendi portunda ve veritabanında; Chromium; İngilizce
mağaza, 3.500 ürün): müdür 320 px telefonda açılış sayımını açar, bağlantıyı görür ve bir ürünü telefonla okutur; personel
bağlantıyı görmez ve sayfayı açamaz, Tuzla tek cümle görür; şablon indirilir; 3.500 satırlık .xlsx önizlenir (sayaçlar,
bilinmeyen barkod nedeniyle, metre ve kesirli adet, zaten sayılmış ve sıfır uyarısı, şubenin saatiyle an, 200 ve "Show more" ile
400 satır), atla kutusu işaretlenmeden düğme kapalı, çift tıklamayla tek yükleme (3.496 olay, anı dosyadaki an ve belgenin
açılışından önce), sonuç görünür alanda ve odakta, sayım ekranının ilerlemesi; aynı dosya yeniden "already loaded"; onay
penceresiyle geri alma (dosyanın toplamı 0, telefonunki değişmez); 20 satırlık sorunlu dosya 320, 1280 ve 768 px'te; 768 px'te
katalog önizlemeden sonra değişir, yükleme "preview again" der, hata görünür alanda, odak "Preview again"te, yeniden önizlenip
yüklenir; ağ ve disk (320 px): önizlemeden sonra diskte değişen dosya önizlenen baytlarla yüklenir, yüklemeden sonra düşen liste
isteğinde sonuç odakta kalır ve listede "Refresh the list" notu çıkar, düşen geri alma isteğinde pencere kapanır ve "Couldn't
undo…" görünür alanda ve odakta (hiçbir şey geri alınmaz), sayım başka yerden kapanınca dosya seçme düğmeleri ve atla kutusu
kalkar; taşma, 44 px ve İngilizce. İlk koşu (13 Ara): 64 denetimin hepsi geçti (ekran görüntüsüz ve `E2E_EKRAN` ile ayrı ayrı);
aynı derlemeyle KP-48a (`scripts/magaza-sayim-e2e.ts`, 53 denetim) ve KP-48b (`scripts/magaza-sayim-onay-e2e.ts`, 62 denetim)
denemeleri geçti. KP-48a'nın ilk koşusunda çevrimdışı adımın bir denetimi (kapanan sayımın dört okutmasından biri bağlantı
kesilmeden gitti) düştü, yeniden koşuda geçti: o adım sayım ekranının kuyruğuna bağlı, bu işin değişikliği değil. İncelemenin
düzeltmelerinden sonra (ağ ve disk adımı eklendi): 77 denetimin hepsi geçti (ekran görüntüsüz).

Yeniden koşmak için: `createdb <boş yerel veritabanı>`, `DATABASE_URL=… npx tsx scripts/predeploy.ts`, `npx next build`, sonra
`NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=… npx tsx scripts/magaza-sayim-dosya-e2e.ts` (port 3923).

## 14. Kim ne görür, ne yapar (KP-56)

**Sahibe kısa özet.** Mağazada yönetici her şeyi yapar; müdür kendi mağazasında sayımı onaylar, farkı görür, ürün ve fiyatı
yönetir (alış maliyeti hariç); personel sayar, mal kabul eder, stok çıkışı açar, ürün bulur ama beklenen miktarı ve farkı
görmez. Hesabında şube olmayan personel mağaza ekranlarının hiçbirini açamaz. Mağazanın Bugün ekranında kafe kartı yerine
"Bugün mağazada" kartı var (yalnız sayılar ve bağlantılar). Telefonun alt menüsü mağazada Sayım'la başlar. Kafenin ekranları,
menüsü, Bugün'ü ve Kullanıcılar & roller ekranı değişmedi.

Tablo kodda tek kaynaktır (`src/lib/perakende/magaza-yetkileri.ts` › `MAGAZA_YETKI_TABLOSU`): her satır yalnız hangi yeteneğe
(ve ekransa hangi yola) bağlı olduğunu söyler, hücreler yetenek eşlemesinden (`src/lib/roles.ts` › `can`, `canOpen`) türetilir.
Eşleme değişince tablo da değişir: sahip "ürün ve fiyatı yalnız yönetici yönetsin" derse `katalog.yonet`'ten müdür çıkar, ürün
ve fiyat satırları müdürde ✗ olur. Aşağıdaki iki tablo kodun ürettiğiyle birebir aynıdır (`yetkiTablosuMarkdown`,
`altMenuTablosuMarkdown`; `tests/magaza-yetkileri.test.ts` denetler): kod değişince çıktısı buraya kopyalanır.

### Tablo

Satırın ilk harfi: E ekran (sayfa kapısı; yol proxy'nin `canOpen`'ı), A eylem (sunucu eylemi ve veri katmanı), K kayıt
kuralı. Müdür ve personel yalnız kendi şubesinde; başka mağazanın belgesi ve kataloğu hiçbir yoldan açılmaz. Not sütunu sahibin
kararını bekleyen ya da başka işe kalan satırları söyler.

| Satır | Yönetici | Müdür (kendi şubesi) | Personel (kendi şubesi) | Şubesiz personel | Not |
| --- | --- | --- | --- | --- | --- |
| E Sayımlar, sayım aç, sayım ekranı | ✓ | ✓ | ✓ kör sayım | ✗ |  |
| E Dosyadan açılış sayımı | ✓ | ✓ | ✗ | ✗ |  |
| E Mal kabul: liste, aç, belge | ✓ | ✓ | ✓ | ✗ |  |
| E Stok çıkışı: liste, aç, belge | ✓ | ✓ | ✓ tamamlayamaz | ✗ |  |
| E Depo transferi: liste, aç, belge | ✓ | ✓ | ✓ | ✗ |  |
| E Bölümler arası taşıma: bölümdeki ürünler ve adetleri, geçmiş taşımalar | ✓ | ✓ | ✓ açık sayımın kapsamındaki üründe gizli | ✗ |  |
| E Ürünler: liste, yeni ürün, ürün ve geçmişi | ✓ alış maliyetiyle | ✓ alış maliyetsiz | ✗ | ✗ | S13: müdür kendi mağazasının ürününü yönetsin mi (bugün evet) |
| E Ürünleri içe aktar | ✓ | ✓ alış maliyeti sütunu yazılmaz | ✗ | ✗ | S13: müdür maliyetsiz içe aktarsın mı (bugün evet) |
| E Ürün bul | ✓ | ✓ | ✓ | ✗ |  |
| E Etiketler: okut ya da bul, kaç etiket, bas | ✓ | ✓ | ✗ | ✗ |  |
| E Stok özeti: kalan, tükenen, eksiye düşen, son sayım | ✓ değerle | ✓ değersiz | ✗ | ✗ |  |
| E Depolar: liste, yeni depo, arşiv | ✓ | ✓ | ✗ | ✗ |  |
| E Bölümler: üç boyutlu görünüm; mağazanın bölümleri, son sayım, ürün ve adet | ✓ | ✓ | ✗ | ✗ |  |
| E Önceki sayımları toplama: bölümler ve toplam, stoğu toplama getirmek | ✓ | ✓ | ✗ | ✗ |  |
| E Bölümler: deponun bölümleri, ürün ve adet | ✓ | ✓ | ✗ | ✗ |  |
| E Bugün: mağaza kartı (süren sayım, taslak mal kabul; onay bekleyen sayım ve stok çıkışı, az kalan ürünler) | ✓ onay bekleyenlerle | ✓ onay bekleyenlerle | ✓ yalnız kendi işleri (kör) | ✗ kart yok |  |
| A Sayım aç (tam, kategori, bölüm), okut, elle adet, sayımı bitir | ✓ | ✓ | ✓ | ✗ |  |
| A Yanlış okutulan barkodu ya da ürünü açık belgede doğru ürüne geçir, düzeltmeyi geri al | ✓ | ✓ | ✓ | ✗ |  |
| A Açılış sayımı aç, sayımı açılış sayımına çevir | ✓ | ✓ | ✗ | ✗ |  |
| A Uygulanmış ilk tam sayımı açılış sayımı olarak işaretle | ✓ | ✗ | ✗ | ✗ |  |
| A Beklenen miktar, fark listesi, kasanın bekleme nedeni | ✓ | ✓ | ✗ | ✗ |  |
| A Sayımı onayla (sayılmayanlar kararı), saymaya devam, iptal, geri çek | ✓ | ✓ | ✗ | ✗ |  |
| A Biten sayımı sil, 30 gün içinde geri al | ✓ yalnız asıl yönetici | ✗ | ✗ | ✗ |  |
| A Açılış sayımını dosyadan yükle, geri al | ✓ | ✓ | ✗ | ✗ |  |
| A Mal kabul aç, okut, dosyadan ekle ve geri al, tamamla | ✓ | ✓ | ✓ | ✗ |  |
| A Stok çıkışı aç, okut | ✓ | ✓ | ✓ | ✗ |  |
| A Stok çıkışını tamamla | ✓ | ✓ | ✗ | ✗ |  |
| A Depo transferi aç, okut, tamamla | ✓ | ✓ | ✓ kaynak uyarısını görmez | ✗ |  |
| A Mal kabulde, çıkışta ve sayımda yer seçmek | ✓ | ✓ | ✓ | ✗ |  |
| A Depo ekle, düzenle, arşivle, arşivden çıkar | ✓ | ✓ | ✗ | ✗ |  |
| A Okuturken deponun bölümünü seçmek ve belgede değiştirmek | ✓ | ✓ | ✓ bölümde kaç adet olduğunu görmez | ✗ |  |
| A Stoğu deponun bölümleri arasında taşımak | ✓ | ✓ | ✓ açık sayımın kapsamındaki ürünü taşıyamaz | ✗ |  |
| A Bölüm sayımına bölüm eklemek, bölümün bittiğini, boş olduğunu ya da sayılmadığını yazmak | ✓ | ✓ | ✓ kayıtlı adedi görmez | ✗ |  |
| A Bölüm sayımında ürünü baştan saydırmak, sayımdan çıkarmak | ✓ | ✓ | ✗ | ✗ |  |
| A Sayımda ve depoya mal kabulde listeden yeni bölüm eklemek (adı sistem verir) | ✓ | ✓ | ✓ adını değiştiremez, arşivleyemez | ✗ |  |
| A Mağaza ya da depo bölümü ekle, adını değiştir, arşivle, arşivden çıkar | ✓ | ✓ | ✗ | ✗ |  |
| A Ürün ekle, düzenle, arşivle; kategori, vergi kodu, mağazanın KDV'si ve az kalan eşiği | ✓ | ✓ kendi mağazasının | ✗ | ✗ | S13: plan varsayımı "bugün Asil'in yöneticisi"; kod müdüre açık |
| A Satış ve liste fiyatı, indirim, toplu fiyat | ✓ | ✓ kendi mağazasının (kafede fiyat yalnız yöneticinin) | ✗ | ✗ | S13: müdür fiyat yazsın mı, yalnız önersin mi |
| A Etiket bas, barkodsuz ürüne mağaza içi kod ver | ✓ | ✓ | ✗ | ✗ |  |
| A Ürünleri dosyadan içe aktar, aktarmayı geri al | ✓ | ✓ alış maliyeti sütunu yazılmaz | ✗ | ✗ |  |
| A Alış maliyetini görmek ve yazmak | ✓ | ✗ | ✗ | ✗ |  |
| A Son bilinen stok adedi (Ürün bul, Ürünler) | ✓ | ✓ | ✓ açık sayımın kapsamındaki üründe gizli | ✗ | S16: kör sayımda kapsam dışındaki ürünün adedi personele açık (bugün açık) |
| A Stoğun yerlere dağılımı (Stok özeti, Ürün bul) | ✓ | ✓ | ✓ açık sayımın kapsamındaki üründe gizli | ✗ |  |
| A Ürünün son bilinen yeri (Ürün bul'un kartı) | ✓ | ✓ | ✓ kör sayımda da görünür, miktar yok | ✗ |  |
| A Transferden sonra raf notlarını taşımak, uygulanmış sayımda yanlış raf notunu değiştirmek | ✓ | ✓ | ✗ | ✗ |  |
| A Ürünün yerini düzeltmek ve yazmak (Ürün bul) | ✓ | ✓ | ✓ sayım sürerken de; stok değişmez | ✗ |  |
| A Farkın ve stoğun para değeri | ✓ alış maliyetiyle; stoğunki Stok özeti'nde, farkınki sayım onayında | ✗ | ✗ | ✗ |  |
| A Kasiyerin satış ekranında stok adedi (S16) | kasa (AsilPOS rolleri) | kasa (AsilPOS rolleri) | kasa (AsilPOS rolleri) | kasa (AsilPOS rolleri) |  |
| K Mağaza ya da yurt dışı şubenin hesabını şubesiz kaydetmek, şubesini boşaltmak | ✗ eylem reddeder | ✗ | ✗ | ✗ |  |

### Telefon alt menüsü

Telefonda (lg altı) alt menünün hücreleri; mağaza seçiliyken ilk hücre Sayım. Hücre sayısı rolün kafedeki hücre sayısıyla aynı,
boş hücre yok (KP-49 kuralı). Yabancı para birimli mağazada kapalı bir para ekranının yerine parasız yedek
(Vardiya) gelir; Bugün, Kasa raporu (şubenin para biriminde, 0.85.0), Genel bakış (0.90.0) ve Onaylar (0.136.0) orada da açık (aşağıda).
Yöneticide asistan açıkken Asistan sekmesi eklenir, hücre sayısı aynı kalır (Genel bakış ya da yedek düşer). Kafede ve
"Tümü"de alt menü bugünkü gibi.

| Kişi | Türk lirası mağaza | Yabancı para birimli mağaza (KES) |
| --- | --- | --- |
| Yönetici | Sayım, Genel bakış, Bugün, Kasa, Tümü (asistanla: Sayım, Bugün, Asistan, Kasa, Tümü) | Sayım, Genel bakış, Bugün, Kasa, Tümü (asistanla: Sayım, Bugün, Asistan, Kasa, Tümü) |
| Müdür (kendi şubesi) | Sayım, Ürün bul, Mal kabul, Bugün, Onaylar | Sayım, Ürün bul, Mal kabul, Bugün, Onaylar |
| Personel (kendi şubesi) | Sayım, Ürün bul, Mal kabul, Bugün, Kasa | Sayım, Ürün bul, Mal kabul, Bugün, Kasa |
| Şubesiz personel | mağaza hücresi yok (mağazayı seçemez) | mağaza hücresi yok (mağazayı seçemez) |

### Bugün'ün mağaza kartı

Perakende şubede Bugün'de "Bugün kafede" kartı ve Bar ekranı düğmesi yok; sağ sütunun başında **Bugün mağazada** kartı
(şubenin dilinde) ve Sayım düğmesi: süren sayım (personelin işi), taslak mal kabul sayısı; yalnız `stok.onay` sahibine onay
bekleyen sayım ve tamamlanmayı bekleyen stok çıkışı sayısı (yalnız geri alınmamış en az bir okutması olan taslak; boş açılıp
bırakılan çıkış sayılmaz: `okutmasiVar`, zille aynı koşul) ve az kalan (§15 › Az kalan haberi) ve Mağaza'da eksiye düşen (§15) ürün sayısı, kasanın son özetinin anıyla. Tek belge varsa satır doğrudan belgeye, birden çoksa listeye
götürür; iş yoksa "Süren sayım ya da taslak belge yok". Sonda bugünün vardiyası. Para, beklenen ve fark yok. Veri katmanının
`magazaGunu`'su yalnız sayı ve kimlik döner (okutmanın yalnız varlığına bakar; fiyat yok); sayanın yanıtında yetkilinin alanları ve sorgusu
yok. Şubesiz kişide, "Tümü"de, kafede ve stoğu kapalı mağazada kart yok ve mağaza tablosuna sorgu gitmez. Yabancı para birimli
mağazada Bugün açılır ama para biçimleyen kart çizilmez (şubelerin günü, içgörüler, kritik stok, ödemeler; kayıt
`src/lib/ekran-para.ts` › Bugün `perakende: "parasiz"`) ve iş listesinde yalnız parasız ekrana götüren satırlar kalır.
Ayrıntı [BUGUN.md › Mağaza şubesinde](BUGUN.md#mağaza-şubesinde).

### Şubesiz personel

Mağaza ve yurt dışı şubesinin (`kimlikZorunlu`) personeli hep kendi şubesine kilitlidir; şubesiz personel mağazayı göremez:

- **a.** Personel ve müdür hesabının şubesi mağaza ya da yurt dışı şubesinden boşaltılamaz ("Nairobi mağaza ya da yurt dışı
  şubesi: hesabı şubesiz kalamaz…"); açık fiziksel şubelerin hepsi mağaza ya da yurt dışıysa yeni hesap şubesiz açılmaz.
- **b.** Şubesiz personelin şube seçicisi mağaza ve yurt dışı şubesini göstermez, seçimi kabul etmez ("Tümü"ye döner).
  "Tümü"de de görmez (kontrol listesinin şube satırı, şubenin kendi listesi, şube sorusunun düğmesi) ve o şubeye yazamaz,
  kaydını açamaz (formun şubesi, kimlikle açılan kayıt; `gorunurSubeler`, src/server/branch-scope.ts).
- **c.** Şubesi pasife alınan mağazanın personeli oturumsuz (girişte nedeni söylenir), bildirim almaz; "Tümü"ye düşüp kafenin
  verisini görmez. Kafe şubesinin personeli bugünkü gibi.
- **d.** Şube kurulumu şubesiz hesabı mağazanın hesabı olarak kullanırsa hesabı şubeye bağlar.
- **e.** Mağaza ekranlarının kapısı şubesiz kişiye veri katmanına inmeden boş durum verir (şubenin dilinde); menü, komut
  paleti ve alt menü ona mağaza öğesi göstermez.

- **f.** Tersi de geçerli (0.132.0): mağazanın hesapları kafelerin adını, kaydını, kişilerini ve kataloğunu görmez; kafelerin
  ortak kontrol listesi mağazada yoktur, mağazanın vardiyasına yalnız mağazanın hesapları yazılır
  ([ROLLER.md › Mağaza ile kafelerin ayrılığı](ROLLER.md#mağaza-ile-kafelerin-ayrılığı)).

Ayrıntı [SUBE.md › Personel hesabının şubesi](SUBE.md#personel-hesabının-şubesi-16-kasım-2026).

### Sahibin kararını bekleyenler

Uygulama varsayımla ilerledi; yanıt yetenek eşlemesini ya da tek satırı değiştirir.

1. **S13:** müdür kendi mağazasının ürününü, satış ve liste fiyatını yönetsin mi, yalnız önersin mi? *Varsayım:* bugünkü gibi
   yönetir (kafede fiyat yalnız yöneticinin; mağazada fark bilinçli). Müdür maliyetsiz içe aktarır.
2. **S16:** kör sayım sürerken kapsam dışındaki ürünün son bilinen adedi personele açık kalsın mı? *Varsayım:* evet. Kasiyerin
   satış ekranında stok adedi kasanın işi (AsilPOS rolleri).
3. **Pasif şube:** şubesi pasife alınan mağazanın personeli oturumsuz kalsın mı (müdürün emsali)? *Varsayım:* evet.
4. **Yeni hesap:** "böyle şubeye bağlı yeni hesap şubesiz açılamaz" kuralı, açık şubelerin hepsi mağaza ya da yurt dışıyken
   şubesiz yeni hesabı reddeder; kafe şubesi açıkken şubesiz personel bugünkü gibi açılır. *Varsayım:* bu okuma doğru.
5. **Farkın ve stoğun para değeri:** yalnız yönetici, alış maliyetiyle. Stoğun değeri Stok özeti'nde (§15); farkın değeri
   sayım ekranında ve onay penceresinde (KP-24b geldi; §11 › Farkın değeri). Müdür ekranı açar ama tutarı görmez. Sahibin
   kararı (KP-56 S5) uygulandı; açık soru kalmadı.

### Testler

`tests/magaza-yetkileri.test.ts` (veritabanısız: tablonun her hücresi `can`/`canOpen`'la, sayfa kapılarının argümanı, sunucu
eylemlerinin `requireCan`'ı, veri katmanının kapısı, menü, palet ve alt menü (Türk lirası, KES, şubesiz), şubesiz kuralının
saf parçaları, belgedeki iki tablonun kodla aynılığı); `tests/magaza-gunu.test.ts` (Bugün'ün mağaza kartı: satırlar, iki dil,
çizim, para izi yok, Bugün'ün kart kuralı, iş süzgeci, kapının sırası); `tests/ekran-para.test.ts` (Bugün'ün mağaza sınıfı,
kapıların tipi vermesi, kartların para taraması); `tests/magaza-yetkileri-db.test.ts` (`MAGAZA_YETKI_TEST_DATABASE_URL`:
yönetici, Nairobi müdürü, Nairobi personeli, şubesiz personel ve başka mağazanın müdürü; her eylem satırı veri katmanında,
sayfa kapıları oturumla, Bugün'ün mağaza kartı (veri katmanı ve yükleyici; şubesizde, kafede, "Tümü"de ve stoğu kapalı
mağazada sorgu yok), kayıt kuralları, şube kurulumu, şube seçimi, şubesiz personelin "Tümü"de kontrol listeleri ve mağazaya
yazımı (kasa raporu, sayım, liste, kimlikle açılan kayıt), pasif şube).

Tarayıcı denemesi `scripts/magaza-yetkileri-e2e.ts` (derlenmiş panel kendi portunda ve veritabanında; Chromium): yabancı para
birimli (KES, İngilizce) ve Türk lirası mağaza, personel, müdür ve yönetici; Bugün'ün mağaza kartı satırları ve bağlantılarıyla
(sayım satırı sayımı açar), "Bugün kafede" ve Bar ekranı yok, KES'te tutar yok ve sayfadaki her bağlantı KES'te açık ekrana,
"Ayın işleri Genel bakış'ta" yalnız Türk lirasıyla; alt menü tablonun satırı (yöneticide asistanlı); şubesiz personel (çerezle
mağaza seçmiş olsa da) Bugün'de kart, alt menüde ve menüde mağaza öğesi görmez, Sayım, Mal kabul ve Ürün bul boş durum verir,
Kontrol listelerinde mağazanın satırı ve listesi yok, şube sorusunda yalnız kafe şubeleri;
Tuzla bugünkü gibi ("Bugün kafede" vardiya satırı ve Bar ekranıyla, kafenin alt menüsü); 320, 768 ve 1280 px'te taşma yok, kartın
ve alt menünün dokunmatik hedefleri en az 44 px. İlk koşu (13 Ara): 68 denetimin hepsi geçti (ekran görüntüsüz ve `E2E_EKRAN`
ile ayrı ayrı). Yeniden koşmak için: `createdb <boş yerel veritabanı>`, `DATABASE_URL=… npx tsx scripts/predeploy.ts`,
`npx next build`, sonra `NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=… npx tsx scripts/magaza-yetkileri-e2e.ts`
(port 3925).

## 15. Stok özeti ekranı (KP-24a)

**Sahibe kısa özet.** Mağazada yönetici ve müdür, menüde Stok'un altındaki **Stok özeti**'nden kasanın en son bildirdiği stoğu
görür: kaç ürün kaldı, hangileri tükendi, hangileri eksiye düştü, son sayım ne zaman yapıldı, açılış sayımı yapıldı mı. Stoğun
alış maliyetiyle değeri yalnız yöneticiye görünür. Başlıktaki **Listeyi indir** ekrandaki listeyi (seçili süzgeç ve aramayla,
bütün sayfalar) tablo dosyası (.xlsx) olarak indirir: tükenenler tedarikçiye ya da merkeze gönderilir, eksiye düşenler rafta denetlenir;
değer ve alış maliyeti sütunları yalnız yöneticinin dosyasındadır. Personel ekranı açamaz (sayım kör kalır). Kafede ve "Tümü"de
ekran yok; Tuzla ve Marina değişmedi.

### Adres ve kapı

`/panel/magaza/stok` (`MAGAZA_STOK_YOLU`; `src/app/panel/magaza/stok/page.tsx`). Sayfa kapısı `magazaKapisi("stok.onay")`:
yönetici ve müdür; personel proxy'de kendi ana ekranına döner (`MAGAZA_YONETIM_PATHS`'te; sayfa da `requireCan` ister).
"Tümü", kafe şubesi, stoğu kapalı mağaza ve şubesiz hesap tek cümlelik boş durum alır; bu durumlarda mağaza tablolarına sorgu
gitmez. Veri katmanı `stokOzetiEkrani` (`src/server/perakende/stok-ozeti.ts`) aynı kapıyı yeniden kurar: `stok.onay`, katalog
kapısı (müdür yalnız kendi mağazası), şubede `stok` özelliği. Ekran yalnız okur; tek sunucu eylemi listeyi indirmektir
(`magazaStokOzetiDosyasi`, aşağıda) ve o da yazmaz.

### Ne gösterir

- **Kasanın özeti** (`magaza_stok_ozetleri`, §9): ne zaman ve neden gönderildiği (gün sonu, belge, deneme bitti);
  perakende kimliği olmayan, özete girmeyen stoklu kasa ürünü sayısı (`disarida`). Özet yoksa "Kasa henüz stok özeti
  göndermedi"; son sayım ve açılış bilgisi yine görünür.
- **Sayaçlar:** ürün, kalan (> 0), tükenen (= 0), eksi (< 0). Az kalan (> 0 ve ürüne geçen eşikten küçük ya da eşit; aşağıda) kalanın içindedir, sayısı süzgecinde. Özette olup katalogda olmayan ürün "Bilinmeyen ürün #kimlik"
  olarak listelenir; arşivdeki ürün "Arşivde" işaretiyle. Katalogda olup özette olmayan (arşivde olmayan) ürün sayısı ayrıca
  yazılır.
- **Son sayım:** onaylanmış ya da kasanın uyguladığı son sayım (kategori ya da tam), anı bitiş anı (yoksa onay anı); deneme
  kipinde uygulanan sayım sayılmaz. Bağlantı sayımın kendi ekranını açar. **Açılış sayımı** yapıldı mı (aynı kural; kasa
  seviye 4'teyken denemede uygulanan açılış sayımı da yapılmış sayılır, çünkü deneme bitince kalır).
- **Stoğun değeri (yalnız yönetici):** Σ miktar × alış maliyeti, şubenin para birimiyle (`paraBicimi`; ekran sınıfı
  `hazir`, `src/lib/ekran-para.ts`). Tükenen ürün 0, eksi bakiye değere katılmaz (ayrıca sayılır), alış maliyeti girilmemiş ürün
  değere katılmaz (ayrıca sayılır). Stokta ürün varken hiçbirinin alış maliyeti girilmemişse 0 yerine "Hesaplanamadı", altında
  ürün sayısı ve adedi (metre ya da kg'lı ürün varsa yalnız ürün sayısı); 0 girilmiş maliyet bilinen değerdir. Satırda da yalnız yöneticide tutar. Müdürün sorgusu `alis_maliyeti`'ni okumaz, yanıtında
  değer anahtarı yoktur (`maliyetGorur`).
- **Deneme özeti:** kasa eğitim kipindeyken gönderdiği özet ayrı sekmede (`?ozet=deneme`), gerçeğe karışmaz; sekme yalnız
  deneme özeti varken görünür, sarı uyarıyla. Gerçek özet gelince kasa deneme bakiyelerini siler; deneme sekmesinde kalan
  sayfa yenilenince genel "özet yok" yerine "Kasanın deneme kipinde özeti yok" der ve Gerçek stok sekmesini gösterir
  (`ozetYokDurumu`). Gerçek özet yok ama deneme özeti varsa Gerçek stok sekmesi "Kasa henüz gerçek stok özeti göndermedi" der.

### Deneme sürerken uyarı

**Kasa seviye 4 konuşuyorsa** (deneme bitince stoğu koruyan sürüm) sayımın onay adımında, kartta ve pencerede yazar: "Deneme
bitince bu sayım kalır; yalnız deneme satışları silinir" / "This count stays when the trial ends; only trial sales are deleted".
Denemede uygulanmış mal kabul, çıkış ve transfer aynı şeyi kendisi için söyler; Stok özeti'nde uyarı yoktur. Cümleler deneme
sürerken de doğrudur ve denemeyi bitirmeye çağırmaz. Kasa gerçek kullanıma geçmiş ama devir bildirimi henüz gelmemişse
(`yolda`) belgenin yeniden girilmemesi yazılır. Bildirim gelince belge "Uygulandı" olur ve notu "Deneme sırasında girildi, {an}
tarihinden beri gerçek stok"tur.

**Seviye 4'ün altında** kasa denemedeyken Stok özeti'nin üstünde ve sayımın onay adımında (kartta ve pencerede) yazar: "Denemeyi henüz bitirmeyin: stoğu
koruyan kasa sürümünü bekleyin" / "Don't finish the trial yet: wait for the till version that keeps the stock". Yalnız metindir:
onay, düğmeler ve belgeler bugünkü gibi çalışır.

- **Kural** (`src/lib/perakende/deneme-uyarisi.ts`, `denemeUyarisiOf`; saf): şubenin mağaza stoğu açık, kasanın son bildirimi
  deneme kipinden. Kasanın son bildirdiği sözleşme seviyesi 4 ve üstüyse `kalir`, altındaysa ya da bilinmiyorsa `bekle`
  (`devirSeviyesinde`). Belgenin notu `denemeNotuOku`: ikisi, yoksa `yolda` (kasanın kendi seviyesiyle, `kasaDevirli`), o da değilse
  bugünkü not. Malı bugünkü kasada olmayan belgede (temiz başlangıç, değişen kasa) hep bugünkü not.
- **Deneme nereden bilinir** (`denemeUyarisiOku`, `src/server/perakende/deneme-uyarisi.ts`): yeni alan yok. Panelin sakladığı stok
  özetleri, sayım sonuçları ve uygulanmış belgelerin deneme işareti; en yenisi geçer. Gerçek kullanımın ilk bildirimi (gün sonu
  özeti ya da uygulanan belge) ve `deneme_bitti` uyarıyı kaldırır. Yeni kasa denemede bildirince uyarı yeniden çıkar.
- **Hangi kasa** (`bildirimKaniti`, `src/lib/perakende/deneme-uyarisi.ts`): aynı şubede iki kasa sunucusu bildirim gönderebilir.
  Şubenin kasa kaydındaki kimlik (`readKasaKaydi`) kasanın bağlanırken gönderdiğidir; stok bildirimlerinin kimliğini kasa ilk belge
  çekiminde ayrıca sabitler. İkisi farklı olabilir: kayıtla eşleşmeyen bildirim başka kasadan geldi sayılmaz.
  - Kayıttaki kimlikle en az bir bildirim varsa yalnız o kasanın özetleri ve belgeleri sayılır: öteki kasanın gün sonu uyarıyı ne
    açar ne kapatır. Kimliği serbest bırakmayla silinen belge de sayılır.
  - Yoksa (kimlikler farklı, kasa serbest ya da kimliğini bildirmemiş) bütün bildirimler sayılır. Kasa kaydının anından sonra gelen
    deneme bildirimini yalnız aynı kasanın gerçek bildirimi ya da bitişi kapatır; kayıttan öncekini herhangi bir kasanınki (yerine
    yeni kasa bağlanmıştır). Kayıt yokken en yeni bildirim geçer.
  - Kural uyarıdan yana yanılır: bağlandıktan sonra denemede bildirip kapatılan ikinci kasanın uyarısı, kasa yeniden bağlanıp
    gerçek kullanımda bildirene kadar kalabilir.
  - Belgenin malı hangi kasada (`bugunkuKasalar`, `src/lib/perakende/stok-kasa.ts`): belge çekimi de sayılır. Kayıttaki
    kimlik (konuştuysa) ve bağlandıktan sonra konuşan her kasa: şubede iki kasa olabilir, yerine başkası geçen kasa o andan sonra susar.
    İkisi de yoksa hepsi (aynı kasa yeniden bağlanmış olabilir). Kayıt yokken en son konuşan.

  Özet tablosunda kip başına tek satır vardır, öteki kasa üstüne yazabilir;
  belgeler bu yüzden ayrıca kanıttır. Silinen deneme özetinin satırı, silen kasanın kimliğini taşır. Seviye şube başınadır
  (bağlantı sorusu kasa kimliği taşımaz).
- Kafede ve stoğu kapalı mağazada sorgu yok. Onay adımındaki uyarıyı yalnız `stok.onay` sahibi görür.
- Denemede uygulanmış mal kabul, çıkış ve transferin notu, seviye 4'ün altındaki kasa hâlâ denemedeyken belgeyi yeniden girmemeyi
  ve beklemeyi söyler; kasa gerçek kullanımdayken (temiz başlangıç, eski kasa) eski not kalır. Seviye 4'ün altında deneme kipinde hesaplanan sayımın notu ve açılış sayımının reddi denemenin
  bitmesinden söz etmez.
- Testler: `tests/deneme-uyarisi.test.ts`, `tests/deneme-uyarisi-db.test.ts`, `tests/devir-seviyesi-db.test.ts`,
  `tests/devir-geri-alma-db.test.ts`, sayfaların çizimi `tests/devir-ekranlari-db.test.ts`.

### Süzgeç, arama, sayfa

Süzgeç (tümü, az kalan, tükenen, eksi), arama ve sayfa adreste (`?durum=&q=&sayfa=`); sunucuda süzülür, sayfa başına 50
satır, yanıtta yalnız sayfanın satırları. **Az kalan** (`?durum=az`, `azKalan`) kasanın Yönetim › Stok kuralıdır: miktarı
sıfırdan büyük, ürüne geçen eşik ya da daha az (aşağıda, Az kalan eşiği; hiç seçilmemişken 3, kasanın varsayılanı). Haftalık
e-posta yok. Eşik kasaya menü kalemiyle gider (aşağıda); kasa onu okuyan sürümü alana dek Yönetim › Stok listesini kendi eşiğiyle
süzer, iki liste o güne kadar ayrışabilir. Yer
seçiliyse o yerin miktarına bakar (toplamda 10 olan ürün Mağaza'da 3 kaldıysa orada az kalandır); satırın durumu "Stokta" kalır. Arama Ürünler'in
kuralıyla (PERAKENDE-KATALOG.md §9.2; `src/lib/perakende/stok-ozeti-suz.ts`): adda ve nitelik değerlerinde (harf katlanmış, dili
Türkçe olmayan mağazada eşanlamlılarıyla), barkodda tam ya da aynı barkodun başka yazımıyla
(12 haneli UPC-A 13 haneli kaydı bulur), stok kodunda baştan eşleşir;
bilinmeyen ürün kimliğiyle (`#123`) bulunur. Sıra: ada göre (şubenin dili), bilinmeyen ürünler sonda. Telefonda (320 px) satırlar
kart, sayaçlar iki sütun; 768 px ve üstünde dört sütun. Metinler iki dilde (`src/lib/perakende/stok-ozeti-metin.ts`).

### Az kalan eşiği

Her ürünün kendi eşiği olabilir (`perakende_urunler.az_esigi`, göç 0154): boşsa mağazanın eşiği geçer, 0 ise ürün hiç az kalan
sayılmaz, 1 … 9999 ise miktarı sıfırdan büyük ve eşikten küçük ya da eşitken az kalandır. Mağazanın eşiği seçilmemişse 3'tür
(`STOK_AZ_ESIGI`; kasa deposu `shared/stok-listesi.ts` › `STOK_ESIK_VARSAYILAN` ile aynı sayı). Katalogda olmayan ürün mağazanın
eşiğini kullanır; arşivdeki ürün bugünkü gibi listede kalır.

- **Tek kural:** `src/lib/perakende/az-kalan.ts` (`gecerliAzEsigi`, `azKalan`; saf). Az kalanı sayan ya da adlandıran yerler
  Stok özetinin sayacı, süzgeci ve indirilen listesi ile az kalan haberidir (Bugün, zil, sabah e-postası, asistan; aşağıda):
  haber Stok özetinin hesabını ve az kalan süzgecini çağırır, ikinci kural yazılmaz (`tests/az-kalan.test.ts` kaynak taraması).
- **Ürünün eşiği** ürünleri yazanın (`katalog.yonet`) üç yolundan yazılır: ürün formunda **Az kalan eşiği** (Low-stock
  threshold; boşken örneği mağazanın eşiği), Ürünler'de **Toplu işlem** › **Az kalan eşiği ver** (Bulk change › Set the low-stock
  threshold) ve içe aktarma dosyasının sütunu ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §9.3, §9.5, §10.2). Ürünün geçmişine
  ve işlem geçmişine düşer.
- **Mağazanın eşiği** (1 … 999; şube ayarı `magaza.az-kalan`) Stok özetinde Az kalan süzgeci seçiliyken **Mağazanın az kalan
  eşiği** kutusundan değişir (`magazaAzVarsayilaniKaydet`; kapı `katalog.yonet`). İşlem geçmişine "Şube ayarı" satırı düşer, aynı
  değer yazılmaz. Ayar [SUBE.md](SUBE.md)'nin tablosunda değil burada anlatılır: o belge asistanın bilgi tabanındadır, kafenin
  stok sorularına mağazanın eşiği karışmasın.
- **Görünüm:** Stok özetini gören eşiği de görür: Az kalan süzgecinde her satırda, öbür süzgeçlerde yalnız eşiği mağazanınkinden
  farklı üründe. Maliyet ya da fiyat söylemez. Ürün bul'un yanıtında eşik yoktur.
- **Kasaya gider:** menü kaleminin isteğe bağlı `azEsigi` alanı ([ASILPOS.md](ASILPOS.md) › Mağaza kalemi): ürünün eşiği, yoksa
  mağazanın seçtiği; ikisi de yoksa alan yoktur. Yalnız eşik değişince (form, toplu işlem, içe aktarma ve geri alması, mağazanın
  eşiği) menü işareti aynı işlemde oynar ve kasa listeyi yeniden çeker; ürünün `rev`'i ve `updated_at`'i artmaz. Başka bir alan da
  değiştiyse yazım her zamanki gibidir. `rev` artmadığından form, açıldığı eşiği de gönderir (`beklenenAzEsigi`): arada
  değişen eşik "Ürün siz düzenlerken değişti" alır. Toplu işlemin önizlemesi de her ürünün o anki
  eşiğini hedefe yazar: uygulamaya kadar eşiği değişen ürün atlanır ve öbür toplu işlemlerdeki gibi adıyla bildirilir.
- **Kafe** eşiği görmez, kafenin okumaları ne eşiği ne ayarını sorar. "Tümü" görünümü aynı.
- **Testler:** `tests/az-kalan.test.ts` (kural, sınırlar, sayaç ve süzgeç, toplu işlem, dosya sütunu, metinler),
  `tests/az-kalan-db.test.ts` (`AZ_KALAN_TEST_DATABASE_URL`: karışık eşiklerle ekran ve dosya, üç yazım yolu ve geri alma, kasanın
  yanıtında yalnız `azEsigi` değişir, şube sınırı ve kapılar, kafe).

### Az kalan haberi

Az kalan ürün Stok özeti açılmadan da söylenir (0.166.0): yönetici ve müdürde Bugün'ün mağaza kartında ve zilin **Uyarılar**
başlığında, firmaya ya da mağazaya bağlı adreste sabah e-postasının **Azalan ürünler** kutusunda, asistanın stok yanıtında.
Mağaza başına **bir** satır ("3 ürün az kaldı · Nairobi"), ürün başına satır yok; bağlantı Stok özetinin az kalan süzgecidir.

- **Sayı ekranınkidir:** kasanın son **gerçek** özetinden, aynı hesap ve aynı süzgeçle (`stokOzetiHesapla`, `stokOzetiSuz`;
  `src/server/perakende/az-kalan-haberi.ts`). Eşiği 0 olan, tükenen (miktarı 0) ve eksiye düşen ürün sayılmaz; deneme özeti haber olmaz.
- **Rakamın yaşı** her yerde yazılır: "Kasanın 14 Ara 21:05 özetine göre" (mağazanın saatiyle). Zilin gövdesi iki satırda
  kesildiği için yaş satırın köşesinde de durur ("14 Ara 21:05"; kafede son gün sonunun günü). Zilde ve e-postada en çok üç ürün
  adı vardır, miktar ve para yoktur; miktarı yalnız asistan söyler (yönetici ve müdüre, özetin anıyla).
- **Aynı haber yinelenmez.** Az kalanlara katılan ürün bir **haber numarası** alır (birlikte katılanlar aynı numarayı) ve az kaldığı
  sürece onu taşır; düzelince numarası düşer, yeniden azalınca yenisini alır, düşen numara bir daha verilmez
  (`src/lib/az-kalan-haberi.ts`). Zil satırının kimliği şimdi az kalanların en yeni numarasıdır, okununca eski numaralar da
  okunmuş sayılır; e-posta yalnız gitmemiş numara varsa gider (`azkalan:<şube>:<numara>`, `notification_log`). Bu yüzden başka bir
  ürün azalıp düzelince değişmeyen ürün yeniden haber olmaz, düzelip yeniden azalan ürün ise yeniden haberdir.
- **Kayıt** mağaza başına `integration_state`'te durur (`az_kalan:<şube>`: ürün kimlikleri ve numaraları; göç yok). Kasanın özeti
  yazılırken aynı işlemde ilerler, haberi söyleyen zil ve giden e-posta da ilerletir (eşik iki özet arasında değişmiş olabilir);
  e-postanın önizlemesi yazmaz. Aynı anda söyleyenler karşılaştırıp yazar, aynı numarayı söyler (`src/server/az-kalan-durumu.ts`).
  Şube kalıcı silinince kayıt da, e-posta günlüğündeki gitmiş numaraları da silinir: aynı kimlikle açılan şubenin numaraları 1'den
  başlar, ilk haberleri gider.
- **Okuma** kasanın özetinin tek satırıdır; katalogdan yalnız kendi eşiği olan ürünler ve en çok üç ad okunur. Bugün'ün kartı yalnız
  sayıyı okur (`magazaAzSayisi`).
- **Kör sayım:** personel ne sayıyı ne satırı görür, onun için özete sorgu gitmez. Stoğu kapalı mağazada, kafede ve kapsamda
  mağaza yokken de sorgu yok. Şubelerle sınırlı yönetici yalnız kendi şubelerininkini duyar.
- **Kafe:** aynı satır ve aynı yinelenmeme kuralı sürekli stok defterinin uyarılarıyla çalışır
  ([STOK-DEFTERI.md](STOK-DEFTERI.md) › Azalan stok).
- **Testler:** `tests/az-kalan-haberi.test.ts` (numara, sözler, kutu), `tests/az-kalan-haberi-db.test.ts`
  (`AZ_KALAN_TEST_DATABASE_URL`: kasanın özeti gerçek yolundan; Bugün, zil, e-posta, asistan, kafe, sorgu günlüğü).

### Mağaza'da eksiye düşen ürün

Satış hep Mağaza'dan düşer: kasa satış hareketine yer yazmaz. Stoğu yalnız iç depoda olan ürün satılınca Mağaza eksiye iner, kasa
satışı durdurmaz. Toplam artı kaldığı için "Tümü" görünümünün "Eksiye düşen" sayacı ve az kalan haberi bunu göstermez. Söyleyen yerler:

- **Bugün'ün mağaza kartı**, yalnız `stok.onay` sahibine: kaç ürün, kaçı iç depoda (`src/server/perakende/magaza-eksi.ts`), kasanın son
  **gerçek** özetinin anıyla; Stok özeti'nin Mağaza ve "Eksiye düşen" listesini açar. Deneme özeti haber olmaz (deneme satışları silinir).
- **Stok özeti**, hangi yer seçili olursa olsun sarı uyarı: aynı liste ve iç depoda adedi olan ürün varsa Depo transferi bağlantısı. Deneme
  sekmesinde kendi özetinin sayısı.

Eksiye düşenlerin yalnız bir kısmı iç depodaysa ikisi de öbürlerine ne yapılacağını ayrıca yazar: "Kalan 2 ürün için gelen malın mal kabulünü
tamamlayın ya da ürünleri sayın." Hiçbiri iç depoda değilse Bugün'ün satırı da bunu ister.

**Kasayı bekleyen belge.** Kasanın özeti, tamamlanmış ama kasanın henüz uygulamadığı belgeyi içermez. Uyarı bu yüzden Mağaza'ya mal getirecek
`onaylandi` belgeleri de okur (iç depodan transfer, mal kabul, onaylı sayımın farkı) ve "Transfer #12 tamamlandı, kasanın uygulaması bekleniyor" der,
belgeyi açar. Belgenin tam karşıladığı üründe yeniden transfer istenmez; adedi yetmeyen ya da belgede olmayan ürün için çare yine yazılır. Ürün sayısı değişmez:
liste kasanın özetidir. Bugün'ün satırı, eksiye düşenlerin hepsi düzelecekse listeyi değil belgeyi açar.

İç depolar açıkken iç depoya mal kabul ve iç deponun onaylı sayımı da okunur ve yeriyle yazılır: "Mal kabul #13 (Arka depo) tamamlandı, kasanın
uygulaması bekleniyor. Kasa uygulayınca depo transferiyle Mağaza'ya taşıyın." Adetleri Mağaza'ya değil iç depoda olacağa sayılır; o ürün için yeniden mal
kabul ya da sayım istenmez, belgede olmayan ürün için çare yine yazılır. Mal iç depoda şimdiden varsa uyarı bugünkü gibi hemen transfer ister.

Geçiş günü penceresi aynı belgeleri, ayrıca kasanın farkını hesapladığı (`kasada`) sayımı da söyler ([ASILPOS.md › Geçiş günü ve mağazanın stoğu](ASILPOS.md#geçiş-günü-ve-mağazanın-stoğu)). Kural ve cümle
`src/lib/perakende/bekleyen-belge.ts`, okuyan `src/server/perakende/bekleyen-belge.ts` (yalnız uyarı çıkacakken okunur). Transferi tamamlama penceresinin
kaynak uyarısı da bekleyen belgeleri hesaba katar (§16 › Kurallar, Kaynakta bilinenden fazlası).

Kural tek yerde: `src/lib/perakende/magaza-eksi.ts` (Mağaza = toplam − iç depolar). İç depolar kapalıysa ya da dağılım bilinmiyorsa toplamla,
listenin gösterdiği gibi. Kasadan yeni istek yok; zil satırı yok. Testler: `tests/magaza-eksi.test.ts`, `tests/gecis-stok-db.test.ts`.

### Listeyi indir

Başlıkta **Listeyi indir** / **Download list** (`src/components/magaza/stok-ozeti-indir.tsx`; 44 px düğme). Özet varken ve
süzgeçte en az bir ürün varken görünür. Ekranın o anki süzgecini (tümü, az kalan, tükenen, eksi), aramasını, yerini (İç depolar açıksa;
§16) ve sekmesini (gerçek ya da deneme) alır; sayfalara bölünmez, bütün satırlar tek dosyada.

- **Bölüm** (§16 › Depo bölümleri): depo seçiliyken seçilen bölümün listesi iner; adı ilk satırda deponun yanında yazar. Yeni sütun
  yok.
- **Yol:** sunucu eylemi `magazaStokOzetiDosyasi` (`src/server/actions/magaza-stok-ozeti.ts`; kapı `requireCan("stok.onay")`,
  kişi oturumdan) → veri katmanı `stokOzetiDosyasi` (`src/server/perakende/stok-ozeti.ts`). Kapı, okuma, hesap ve süzgeç
  ekranla ortaktır (`stokOzetiOku`; süzgeç kodu tek yerde): yalnız sayfa sınırı kalkar, son sayım ve açılış okunmaz. Dosyayı
  sunucu yazar (`src/lib/perakende/stok-ozeti-kitap.ts`, exceljs), eylem base64 döndürür, düğme tarayıcıda indirir (içe
  aktarmanın indirmesiyle aynı kalıp; dosya yazıcısı istemciye gitmez). Uç (`route.ts`) yok; bu yüzden
  `src/lib/cikti-para.ts`'te `dosya:` kaydı da yok.
- **Kapı:** personel ve şubesiz hesap, başka mağazanın müdürü, "Tümü", kafe şubesi (mağaza tablosuna sorgu gitmez) ve stoğu
  kapalı mağaza ekrandaki cümleyle reddedilir. Özet yoksa "Kasa henüz stok özeti göndermedi: indirilecek liste yok".
- **Sınır:** en çok 20.000 satır (`STOK_DOSYA_EN_COK`). Süzgeç ve aramadan sonra liste daha uzunsa dosya kesilmez, indirme
  "Liste 20.000 satırdan uzun: indirmek için süzgeçle ya da aramayla daraltın" diye reddedilir.
- **Sayfa düzeni:** tek sayfa ("Stok özeti" / "Stock summary"). İlk satır neyin listesi olduğunu söyler (şube, seçiliyse yer,
  süzgeç, arama, ürün sayısı); deneme sekmesinde "DENEME KİPİ: kasanın deneme kipindeki özeti, gerçek stok değildir" diye
  başlar (İngilizce mağazada "TRAINING MODE"). İkinci satır başlıklar (kalın, dondurulmuş, süzgeçli), sonra ürünler ekrandaki sırayla.
- **Sütunlar:** ürün (bilinmeyen ürün "Bilinmeyen ürün (#kimlik)"), nitelikler, barkod, stok kodu (ikisi Metin biçiminde),
  miktar (sayı), birim, durum (Stokta, Tükendi, Eksiye düştü), az kalan eşiği (ürüne geçen), özetin anı (şubenin saat diliminde `YYYY-AA-GG SS:DD`).
  Yalnız yöneticide ayrıca **Değer (para birimi)** ve **Alış maliyeti (para birimi)**: ekrandaki değerle aynı (tükenen 0,
  eksi "Değere katılmaz", maliyetsiz "Maliyet yok"), sayı hücresi, şubenin para biriminde ve kesriyle (KES tam şilin); para
  dönüşümü yok. Müdürün dosyasında bu iki sütunun başlığı da hücresi de yoktur ve müdürün sorgusu `alis_maliyeti`'ni okumaz
  (`maliyetGorur`; ekranla aynı yol).
- **Dil ve ad:** başlıklar indirenin dilinde, seçmemişse şubenin dilinde (`src/lib/perakende/stok-ozeti-metin.ts`). Dosya adı şube ve bugünün tarihi
  (şubenin saat diliminde): `<şube>-stok-ozeti-YYYY-AA-GG.xlsx` (İngilizce `-stock-summary-`); deneme sekmesinde
  `-stok-ozeti-deneme-` (`-stock-summary-training-`).
- **Ölçüm** (yerel Postgres, paylaşılan makine, 21 Ara): 20.001 ürünlü mağazada eksi süzgecinin 4.617 satırlık dosyası
  (yönetici, değerle) okuma dahil ~0,75 sn, ~200 KB. Sınırdaki 20.000 satırlık dosyanın yazımı ~3,4 sn, ~1 MB (eylemin
  yanıtı base64 ile ~1,4 MB; Vercel'in 4,5 MB yanıt sınırının altında).

### Menü

Mağazada Stok grubunun sonunda "Stok özeti" (yönetici ve müdür), komut paletinde Stok çıkışı'ndan sonra. Kafenin ve "Tümü"nün
menüsünde yok, alt menüde yok. Yetki tablosunun (§14) "E Stok özeti" satırı: yönetici ✓ değerle, müdür ✓ değersiz, personel ✗,
şubesiz ✗.

### Ölçüm

10.000 ürünlü mağaza, 10.000 satırlı özet, yerel Postgres (14 Ara): tümü sayfa 1 (yönetici, değerle) ~40 ms, eksi süzgeci
sayfa 3 ~43 ms, ada göre arama ~53 ms; yanıt (sayfanın 50 satırı) ~9,5 KB. Katalog ve özet bellekte birleştirilir; süzgeç ve
sayfa saf hesapta (`src/lib/perakende/stok-ozeti.ts`; saf hesabın kendisi 10.000 üründe ~25 ms).

### Testler

`tests/magaza-stok-ozeti.test.ts` (veritabanısız: durum, sayaçlar, bilinmeyen ve arşiv, değer yalnız istenince ve yuvarlama,
süzgeç ve arama, bozuk bakiyeler, sayfa ve adres, 10.000 ürünlük ölçüm, iki dilin metinleri, sayfa kapısı, bileşenin veri
katmanını içe aktarmaması, menü ve para sınıfı); `tests/magaza-stok-ozeti-db.test.ts` (`MAGAZA_STOK_OZETI_TEST_DATABASE_URL`:
özet yokken, kapı (personel, şubesiz, başka mağazanın müdürü, "Tümü", kafe şubelerinde mağaza tablosuna sorgu yok, stoğu
kapalı mağaza), gerçek özet, bilinmeyen ürün, değer yalnız yöneticide ve müdürün sorgusunda alış maliyeti yok, deneme özeti,
son sayım ve açılış, 10.000 ürünlük ölçüm). Yetki tablosu, menü ve para sınıfı testleri (`magaza-yetkileri`, `ekran-para`,
`is-turu-ekranlari`, `hesap-yetki`) yeni satırı içerir. Tarayıcı denemesi bu işte yazılmadı.

Listeyi indir: `tests/magaza-stok-ozeti.test.ts` (yöneticinin dosyasının sütunları ve hücreleri iki dilde, müdürün dosyasında
değer ve maliyet başlığı ve hücresi yok, süzgeçli ve aramalı liste sayfasız, 20.000 satır sınırı, deneme sekmesinde dosya adı ve
ilk satır, dosya adının günü şubenin saat diliminde, eylemin kapısı ve düğmenin dosya yazıcısını taşımaması);
`tests/magaza-stok-ozeti-db.test.ts` (aynı kapılar: personel, şubesiz, başka mağazanın müdürü, "Tümü", kafe şubelerinde mağaza
tablosuna sorgu yok, stoğu kapalı mağaza; dosyanın satırları ekranın bütün sayfalarının satırları; müdürün sorgusunda alış
maliyeti yok; özet yokken ret; deneme sekmesinin dosyası; 20.001 satırda ret ve süzgeçle daraltılmış dosyanın ölçümü).

### Varsayımlar

- Eksi bakiye değere katılmaz, ayrıca sayılır; tükenen ürünün değeri 0.
- Son sayım ve açılış: onaylanmış ya da uygulanmış, deneme kipinde uygulanmamış sayım.
- Kasanın stok yarısı (özet gönderimi) henüz canlıda değilse ekran boş durumu gösterir.
- Ekran yalnız okur; barkod okuyucuyla arama ayrıca bağlanmadı (okuyucu klavye gibi yazar; barkod tam ya da aynı barkodun
  başka yazımıyla eşleşir).
- İndirilen listenin adındaki tarih indirme günüdür (özetin anı sütunda); dosyada toplam satırı yok (değer sütunu toplanabilir).

## 16. İç depolar ve depo transferi (21 Aralık 2026)

**Sahibe kısa özet.** Mağazada arka depo, üst kat gibi ayrı izlenen yerler açılabilir (Stok › **Depolar**). Mal kabulde "Giriş
yeri", stok çıkışında "Çıkış yeri", sayımda "Sayılan yer" seçilir; sayım yalnız seçilen yeri sayar. Yeni **Depo transferi**
belgesiyle ürün Mağaza ile depolar (ya da iki depo) arasında barkod okutarak (telefon kamerasıyla ya da okuyucuyla) taşınır;
ürünün toplam stoğu değişmez. Stok özeti yere göre süzülür (Tümü, Mağaza, depolar), Ürün bul ürünün yerlere dağılımını
gösterir ("Mağaza 4 · Arka depo 12"). Satış, iade ve iptal her zaman Mağaza'dan düşer; kasiyerin ekranı değişmez. Özellik şube
ayarlarında **İç depolar** ile açılır (varsayılan kapalı) ve kasanın güncel sürümünü ister. Tuzla ve Marina hiç değişmez.

### Terimler

"Mağaza" (Shop floor) satış alanıdır: her mağazada kendiliğinden vardır, açılmaz, silinmez; telde ve kasada boş yer
(`null`). "Depo" (Stockroom) yöneticinin açtığı adlı yerdir. "Tümü" (All locations) bütün yerlerin toplamıdır. Transferde
"Nereden" (From) ve "Nereye" (To). Ham kimlikler (`icdepo`, `transfer`, `depo_yok`) hiçbir ekranda ve cümlede görünmez.

### Model ve göç

- **`magaza_depolari`** (göç `drizzle/*_magaza_ic_depo.sql`; yalnız ekleme): şube (`restrict`), ad (1–60 karakter, kırpılmış;
  şubede büyük-küçük harf ayrımsız tekil, arşivdekiler dahil; "Mağaza", "Magaza" ve "Shop floor" ayrılmış), isteğe bağlı kod
  (büyük harf, rakam, tire, alt çizgi; en çok 20; şubede tekil), isteğe bağlı not (en çok 500), arşiv anı, açan ve son
  düzenleyen. Bir mağazada en çok 50 depo (arşiv dahil). Satır silinmez, kimlik yeniden kullanılmaz; kimlik kasada
  `stock_locations.id` olur. Ad tekilliği uygulamada da denetlenir: veritabanının `lower(ad)` dizini sunucunun yerel ayarı C
  iken ASCII dışı harfleri küçültmez ("ÜST RAF" ile "üst raf"), Türkçe I/ı'yı hiçbir yerel ayarda eşlemez. Bu denetim şube
  başına bir danışma kilidi altında sırayla işler: iki deponun aynı anda yeniden adlandırılması adları yalnız büyük-küçük
  harfle ayrılan iki depo bırakmaz.
- **`magaza_stok_belgeleri`**: `depo_id` (belgenin yeri: mal kabulde giriş, çıkışta çıkış, sayımda sayılan yer, transferde
  kaynak; boşsa Mağaza) ve `hedef_depo_id` (yalnız transferde hedef). Tür listesine `transfer`, kasanın bekleme nedenlerine
  `depo_yok` eklendi. Kısıt: transferde kaynak ile hedef farklı, öbür türde hedef boş, açılış sayımı yalnız Mağaza'da.
  Göçten önceki belgeler aynen kalır (yeni sütunlar boş).
- **`magaza_stok_ozetleri.depo_bakiyeleri`**: kasanın bildirdiği `[depo, ürün, miktar]` listesi (sıfırsız); boşsa (NULL)
  dağılım bilinmiyor (kasa seviye 3'ten eski ya da deneme özeti silindi). `bakiyeler` ürünün toplamı kalır; Mağaza'nın miktarı
  toplam eksi o ürünün depo miktarları.
- **Şube kayıtları:** dışa aktarma `magaza_depolari`'nı yazar; kalıcı silme depoları stok belgelerinden sonra siler ve başka
  şubenin belgesi bu şubenin deposuna bağlıysa durur; deposu olan şube silinmez (`branchUsageCount`).

### Kurallar

- **Özellik:** `icdepo` ("İç depolar", Stok grubunda, seçimli, varsayılan kapalı). Depo ekranları ve yer seçimleri `stok` ve
  `icdepo` açıkken. Kapatılırsa ekranlar menüden düşer, yeni depolu belge açılmaz ve depolu belge tamamlanmaz ("Bu mağazada
  iç depolar kapalı…"); iptal ve geri çekme açık kalır. Panel kasaya depo listesini göndermeye devam eder.
- **Kasa eskiyse:** yer seçimi ve transfer yalnız kasanın son bağlantı sorusundaki sözleşme seviyesi 3 ve üstüyken açılır;
  değilse "Kasanın sürümü depoları bilmiyor: kasa güncellenince depo seçilebilir ve depo transferi açılabilir". Depolar yine
  açılıp adlandırılır. Seviye 3'ün altındaki kasanın listesinde transfer ve depolu belge geri tutulur
  ([MAGAZA-STOK-SOZLESME.md](MAGAZA-STOK-SOZLESME.md) › Sürüm uyumu).
- **Transfer:** `taslak` → Tamamla (`stok.say`; mal kabulün kuralı, toplam stok değişmez) → `onaylandi` → kasa uygulayınca
  `uygulandi`. İptal (taslakta) ve geri çekme (kasa uygulamadan önce) `stok.onay`, nedenli. Tamamla engelleri mal kabulünkiyle
  aynı. Kasa transferi tek işlemde uygular: kaynaktan düşer, hedefe ekler; yolda mal yoktur.
- **Kaynakta bilinenden fazlası:** yetkili (yönetici, müdür) Tamamla penceresinde, kasanın son gerçek özetine göre kaynağın
  bildiği adedi aşan ürünlerin **hepsini** ve özetin anını görür ("Kaynakta bilinen adetten fazlası aktarılıyor (N ürün)…"): cümle özetin
  hemen altındadır, ürünler onun altında katlı durur; engel değildir. Bilinen adet, özete kasanın **henüz uygulamadığı** tamamlanmış mal
  belgeleri eklenerek bulunur (`yerinBekleyenleri`): kaynaktan çıkan transfer ve stok çıkışı düşer, kaynağa giren transfer ve mal kabul
  eklenir; aynı mal arka arkaya iki transferle götürülünce ikincisi uyarır. Sayım girmez. Uyaran ürünlerden birinin adedi böyle değiştiyse cümle
  "… bildirimine ve henüz uygulamadığı belgelere göre" der: sayı Stok özeti'ndekinden farklıdır.
  Personelin yanıtında bu liste hiç yoktur (kör sayım): aynı durumda yalnız `kaynagaBak: true` gider, pencere "Kaynağı kontrol edin"
  der; ürün adı, adet ve ürün sayısı yazmaz. Açık bir kör sayımın kapsamındaki ürün bu işareti doğurmaz. Kaynak depo ve dağılım
  bilinmiyorsa uyarı hesaplanmaz.
- **Sayım:** yalnız seçilen yeri sayar (beklenen o yerin miktarı, fark o yere yazılır, "Sıfırla" yalnız o yerde). Her yerin
  açık sayımı ayrıdır. Açılış sayımı yalnız Mağaza'da ve tek başına.
- **Arşiv:** içinde stok olan (kasanın son gerçek özetine göre) ya da açık belgesi olan (sayılıyor, kasada, incelemede, taslak,
  onaylandı) depo arşivlenmez. Arşivdeki depo yeni belgede seçilmez, geçmiş belgelerde adıyla görünür, "Arşivden çıkar" ile
  geri gelir. Arşivle belge açma ve tamamlama yarışında ya belge arşivi görür ya arşiv açık belgeyi. Özet bayat olabilir:
  arşiv yalnız panelin yeni belge kapısıdır, kasa hareketleri kabul etmeye devam eder.
- **Kilit sırası:** şube satırı → (kasanın bildirimi, geri çekme, mal belgesinin tamamlanması ve sayımın onayı) bildirim sırasının danışma kilidi → belge satırı → depo satırı → sürümün danışma kilidi. İşlem geçmişi: "Depo eklendi", "Depo
  güncellendi", "Depo arşivlendi", "Depo arşivden çıkarıldı"; depolu belgede "; yer <ad>", transferde "<kaynak> → <hedef>".

### Ekranlar

| Adres | Ne | Kim |
|---|---|---|
| `/panel/magaza/depolar` | Depo listesi (ad, kod, not, "Arşivde"; kasanın son özetine göre ürün ve adet, dağılım bilinmiyorsa "Kasadan henüz gelmedi"), "Yeni depo", düzenle, arşivle, arşivden çıkar; kasa eskiyse üstte uyarı şeridi | yönetici, müdür |
| `/panel/magaza/depo-transferi` | Transfer listesi ("Kaynak → Hedef", durum, kalem ve adet, açan) | yönetici, müdür, personel |
| `/panel/magaza/depo-transferi/yeni` | "Nereden", "Nereye" (Mağaza ve arşivde olmayan depolar), not; depo yoksa "Önce Depolar'dan bir depo açın" | yönetici, müdür, personel |
| `/panel/magaza/depo-transferi/[id]` | Mal kabulün belge ekranı: kamerayla ya da okuyucuyla okutma, satırlar, Tamamla, durum kartı; yetkiliye iptal ve geri çekme, uygulanınca "Raf notlarını da taşı" | yönetici, müdür, personel |

- **Yer seçimleri:** mal kabul, stok çıkışı ve sayım açma formlarında seçim yalnız depo seçenekleri varken çizilir (özellik
  açık, kasa seviye 3, en az bir etkin depo); yoksa form bugünküyle aynı. İlk seçenek "Mağaza". Sayımda "Açılış sayımı"
  işaretliyken yer Mağaza'ya kilitlenir. Listelerde ve belge ekranlarında depodaki belgenin yeri rozetle yazılır.
- **Stok özeti** (§15): "Yer" süzgeci (Tümü, Mağaza, depolar; adreste `?yer=magaza` ya da `?yer=<depo kimliği>`). Yalnız İç
  depolar açık, şubede depo var ve gösterilen özet dağılımı biliyorken çizilir; değilse ekran bugünkü gibi. Sayaçlar, durum
  süzgeci, arama, sayfa ve yöneticinin değeri seçilen yerin miktarlarıyla hesaplanır (Mağaza = toplam − depolar; depo yalnız
  kendi kayıtları). Depo seçiliyken "özette olmayan ürün" notu yazılmaz. Arşivdeki depo yalnız özette stoğu kalmışsa
  "(Arşivde)" işaretiyle listelenir. Başka şubenin deposu ya da bilinmeyen kimlik Tümü'ye düşer. Deneme sekmesi kendi
  özetinin dağılımıyla. **Listeyi indir** ekrandaki yerin listesini indirir; yerin adı dosyanın ilk satırında yazar (Tümü'de
  yazmaz).
- **Ürün bul:** adedi görebilen kişiye (kör sayımın dışında) adedin altında yerlere dağılım; yalnız İç depolar açık, mağazanın
  deposu var ve gösterilen özet dağılımı biliyorken. Hiçbir depoda kaydı olmayan ürünün hepsi Mağaza'dadır ("Mağaza 8"). Kör sayımda
  personelin yanıtında adet de dağılım da yoktur. Ürünler listesi dağılım istemez. Deneme stoğunun dağılımı bölümsüzdür. Mağaza'nın
  sayısı satış alanı sayılınca doğrudur: bütün mal depoya aktarıldıysa o güne dek 0, satış oldukça eksidir.
- **Menü:** Stok grubunda Stok çıkışı'ndan sonra "Depo transferi" (yönetici, müdür, personel), Stok özeti'nden sonra "Depolar"
  (yönetici, müdür); komut paletinde ikisi. Telefonun alt menüsü değişmez. Kafenin ve "Tümü"nün menüsü aynı. Kamera yeni
  okutma ekranında da açılır (içerik güvenliği politikasının WebAssembly yolları listesinde).
- **Metinler** iki dilde: `src/lib/perakende/ic-depo-metin.ts` (Depolar, hata cümleleri, yer süzgeci ve dağılım),
  `mal-kabul-metin.ts` (transfer), `sayim-metin.ts` ("Sayılan yer").

### Kod

Saf kurallar `src/lib/perakende/ic-depo.ts` (şema, ayrılmış ad, dağılım, yerin bakiyeleri, kaynakta fazlası, yer sorgusu);
veri katmanı `src/server/perakende/ic-depo.ts` (depo tablosuna yazan tek yer; belgenin depolarını kilitler, Stok özeti'nin ve
Ürün bul'un depolarını okur); eylemler `src/server/actions/magaza-depo.ts`; belge kuralları `src/server/perakende/stok-belgesi.ts`;
tel seviye 3 `src/lib/perakende/stok-kasa.ts`, `src/server/perakende/stok-kasa.ts`, `stok-kasa-cikti.ts`.

### Testler

`tests/ic-depo.test.ts` (veritabanısız: şema, ayrılmış ad, ad karşılaştırması, dağılım ve yerin bakiyeleri, kaynakta fazlası,
seviye kapısı, hata cümlelerinin iki dili, yer sorgusu ve adres, Ürün bul'un dağılımı ve metni); `tests/ic-depo-db.test.ts`
(kapı, ekleme ve tekillik, eşzamanlı yeniden adlandırma, 50 sınırı, depolu belgeler, transfer ve uyarısı, arşiv kuralı ve
yarışı, başlıklar);
`tests/ic-depo-ekran-db.test.ts` (Stok özeti'nin yer süzgeci, indirilen listenin yeri, Ürün bul'un dağılımı, kör sayımda
gizli, özellik kapalıyken ve dağılım bilinmezken seçim yok); `tests/magaza-ic-depo-goc-db.test.ts` (göçün izinli deyimleri, eski satırlar aynen, kısıtlar);
`tests/stok-kasa-depo-db.test.ts` (tel seviye 3); `stok-belgesi`, `stok-kasa`, `magaza-mal-kabul*`, `magaza-sayim*`,
`magaza-yetkileri*`, `ekran-para`, `is-turu-ekranlari`, `sube-tipi` testlerinin yeni satırları. Kafe sabitleri
(`stok-belgesi-sabit-db`, `menu-agaci.json`, `stok-sayimi.json`) yeniden üretilmeden yeşil.

### Depo bölümleri (24 Aralık 2026)

**Sahibe kısa özet.** Deponun içindeki raf, dolap gibi yerler adıyla açılır (**Bölümler** ekranında üstten depo seçilir). Mal kabul, stok çıkışı, depo
transferi ve depo sayımında okuturken bölüm seçilir; seçim sayfada ve kamera penceresinde her zaman görünür. Ürün bul ve Stok
özeti ürünün hangi bölümde kaç adet olduğunu yazar. Deponun toplamı kasadan gelir ve hiç değişmez: bölümler onu yalnız ayırır.
Bölüm açılmamış depoda ve kafelerde hiçbir şey değişmez.

**Değişmez kural:** bölümler ile **Bölümsüz**'ün toplamı her an deponun kasadaki miktarına eşittir. Bölümsüz saklanmaz, hesaplanır
(deponun miktarı − bölümler); eksi olabilir ve kırmızı yazılır. Adlı bölüm eksiye düşmez.

**Model** (göç `drizzle/*_magaza_depo_bolumleri.sql`; yalnız ekleme):

- `magaza_depo_bolumleri`: şube ve depo (`restrict`), adı değişen numaralı bölümün eski numaraları (`eski_numaralar`), ad (1–40 karakter, kırpılmış; depoda büyük-küçük harf ayrımsız tekil,
  arşivdekiler dahil; "Bölümsüz" ve "No section" ayrılmış), arşiv anı. Bir depoda en çok 200 bölüm. Silinmez.
- `magaza_stok_bolum_hareketleri`: yalnız eklenen defter; bölüm, ürün, sıfırdan farklı miktar, belge ve geçerli olduğu an. Bir belge
  bir bölümün bir ürününe tek satır yazar. Bölümün miktarı satırların toplamıdır. Tek istisna denemenin devridir: kendi satırlarını,
  bölünmüş mesajın parçası sonradan gelince yeniden yazar (aşağıda).
- `magaza_stok_okutmalari.bolum_id` ve `magaza_stok_belgeleri.bolum_id` (varsayılan bölüm; sayımda ve deposuz belgede boş).
  Okutmanın serbest metni (`bolum`) bölüm seçilince bölümün o günkü adıyla dolar; "iki kez sayılmış olabilir" süzgeci ada değil kimliğe bakar.
  Yalnız adla gelen okutma (eski sayfa, çevrimdışı telefon), o üründe tek bölümün adıysa o bölümden sayılır.

**Okutmanın bölümü hangi yerin:** mal kabulde, çıkışta ve sayımda belgenin deposu; transferde hedef depo, hedef Mağaza ise kaynak depo.
İki depo arasındaki transferde kaynaktan bölüm söylenmeden alınır.

**Bölümlere yazım.** Defter yalnız kasa belgeyi **uyguladığını** bildirince yazılır; geri alınmamış okutmalar ve kasanın uyguladığı ürünler
sayılır.

- **Giriş** (mal kabul, transferin hedefi): adlı bölüme eklenir, bölümsüz okutma Bölümsüz'de kalır.
- **Çıkış** (stok çıkışı, transferin kaynağı): adlı bölümden en çok orada olan kadar düşer. Kalan Bölümsüz'den karşılanır; Bölümsüz
  yetmezse ve ürün tek bölümdeyse oradan. Birden çok bölümdeyse Bölümsüz eksi görünür.
- **Sayım** (tam ve kategori; yalnız seçilen bölümlerin sayımı aşağıda, Bölüm sayımı): ürün bir bölüm adıyla sayıldıysa bütün bölümleri sayılanla değişir (okutulmayan bölümde sıfır). Bölümsüz sayıldıysa ve
  sayılan bölümlerin toplamından azsa eksik, yalnız tek bölüm doluyken oradan düşer. İlk okutmadan sonraki hareketler korunur.
  "Sayılmayanları sıfırla" kararı kapsamdaki sayılmayan ürünün bölümlerini de sıfırlar; "değiştirme" dokunmaz.
- **Tam sayım sürerken giren ve çıkan mal:** kasa ürünün bütün okutmalarını ilk okutmanın anındaki stokla karşılaştırır. Raf A 10:00'da
  3 sayıldı, 12:00'de Raf B'ye 5 geldi, Raf B 15:00'te 9 sayıldı (önceki 4 ve gelen 5): kasa 12'yi 7 ile karşılaştırır, 5 fazla bulur,
  gelen malla stok 17 olurdu. Panel böyle ürünü kasanın yanıtı gelince ayırır ve kasaya göndermez; stoğu belgelerin yazdığı gibi kalır:
  - fark hareketle açıklanıyorsa (örnekteki 12) kayıt doğrudur: fark 0 görünür, bir şey sorulmaz;
  - açıklanmıyorsa ya da malın hangi bölüme girdiği yazılmadığı için bilinemiyorsa ürün **sayımın dışında kalır**: onayda "Sayılırken
    hareket olmuş" diye yazılır ve işaret ister. Onaydan sonra o rafları bölüm sayımıyla sayın;
  - hareketi okutmalara karışmayan ürün eskisi gibi yazılır; ilk okutmasından sonra tamamlanan belgesi onayda sorulur (§11).

  Düzeltilmiş rakam hiçbir zaman gönderilmez. Kasanın yanıtından sonra böyle bir ürünün belgesi geri çekilir, kasada uygulanmaz ya
  da ilk okutmadan önceki belgesi kasada yeni uygulanırsa sayım onayda bir kez yeniden kasaya gider; geri çekilmiş belgeyi kasanın
  uyguladığı ya da denemede uygulanmış belgenin gerçek olduğu sonradan öğrenilirse de. Kasanın bildirimleri, geri çekme ve onay şube
  içinde sırayla yazılır, anları da o sırayla büyür (sunucuların saati farklı olsa da): hangisinin önce olduğu kesindir. Kural yalnız
  bölümlere ayrılmış deponun tam sayımındadır; Mağaza, kategori, bölüm, açılış ve eğitim sayımları aynıdır. Kod: `src/lib/perakende/tam-sayim.ts` (saf), `src/server/perakende/tam-sayim.ts`; testler
  `tests/tam-sayim.test.ts`, `tests/tam-sayim-db.test.ts`, tarayıcıda `scripts/magaza-bolum-sayimi-e2e.ts` 7. adım.

  Sınırları: ürünün hiçbir okutmasında bölüm yazılmadıysa eski kural geçerlidir (örnek yine 17 olur). Sayım bittikten sonra tamamlanan
  ya da yanlış bölüm yazılmış belge anlaşılmaz. Kasanın uyguladığı ama haberi gelmeden geri çekilen belge, haber onaydan sonra
  gelirse görülmez: eski kural geçerlidir. Bu depodan başka depoya giden transferde malın çıktığı bölüm yazılamaz: arada böyle
  transfer varsa ve rakam tutmuyorsa ürün dışarıda kalır. Tamamlanmış ama rafa konmamış mal da sorulur. Kaydı doğrulanan ürün bu
  sayımla bölümlere yerleşmez. Kasanın belge ayrıntısı bu ürünleri panelde reddedilmiş gösterir.
- **Sayım sürerken çıkan mal:** ilk yerleştirmede defterde bölüm henüz boştur, çıkan mal bölümünden düşemez. Sayım uygulanınca
  bölümler kasanın bildirdiği miktarı aşıyorsa ve ürün tek bölümdeyse fazlası oradan düşer (çıkışın kuralı). En çok, uygulandığı
  bildirilmiş çıkışların bölümlerinden düşemediği kadar: bildirimi sayımınkinden sonra gelen çıkış kendi adedini kendisi düşer.
- **Onaydaki uyarı** ("sıfırlanacak") aynı kuralla hesaplanır: ürünün ilk okutmasından sonra bölüme giren mal sayılmaz.
- **Hata belgeyi durdurmaz:** yazım iç işlemdedir. Hata verirse yalnız bölümlere yazım geri alınır; belge uygulanır, deponun toplamı
  yazılır, ürün Bölümsüz'de görünür ve işlem geçmişine "Belge bölümlere ayrılamadı" düşer. Bildirim yeniden gelirse ikinci kez yazılmaz.
- **Deneme kipi** bölümlere ayrılmaz: deneme sürerken bölümler boştur, okutulan bölüm belgede durur.
- **Deneme bitince** gerçek stok olan depo belgeleri (§9 › Denemenin devri) aynı işlemde bölümlerine ayrılır (`devriBolumlereAyir`):
  - Sonuç, belgeler denemede değil canlıda girilmiş olsa ne olacaksa odur: uygulama sırasıyla (an, eşitse kimlik), yukarıdaki kurallarla.
    Kasa bu mesajda depo miktarı bildirmez; panel her belgeden sonraki miktarı o kasanın o depoda uyguladığı gerçek belgelerden toplar
    (mal kabul, çıkış, transfer, sayımın farkı; satış depoya dokunmaz). Reddedilen ve kasanın uygulamadığı satır girmez.
  - Bölünmüş mesaj tek mesajla aynı sonucu verir: sırada önce duran belge ya da sayım düzeltmesi sonraki parçayla gelirse aynı devrin
    (aynı an, aynı kasa) o depoda ondan sonraki belgeleri yeniden ayrılır. Yinelenen mesaj bir şey yazmaz.
  - Depoya devrin dışından dokunulmuşsa o depoda ayrım yapılmaz (`disaridanDokunulan`). İki hâli vardır: bölümlerinde başka belgenin
    satırı var (deneme bittikten sonra girilen gerçek mal kabul gibi), ya da devrin o depodaki ilk belgesinden sonra gerçek bir çıkış,
    transfer ya da sayım oradan mal almış ya da orayı saymış. İkincisi bölümler boşken satır yazmaz ama malın yerini değiştirmiştir.
    Bölümsüz giren mal ve denemeden önceki belge ayrımı durdurmaz. "İlk belge" aranırken kasanın hâlâ denemede duran uygulanmış
    belgesi de sayılır: bölünmüş mesajın sonraki parçasıyla gelebilir, depo parçaların sırasından bağımsız kapanır.
    Yazılmış olan yerinde kalır, ayrılmayanın etkisi "Bölümsüz"de görünür (eksi de olabilir), işlem geçmişine depo başına devirde bir
    kez "Deneme malları bölümlere tam ayrılmadı" düşer; işlenmeyen düzeltmede de. Depo bölüm bölüm sayılınca oturur. Öbür depolar
    ayrılır; transferin iki ucu birbirinden bağımsızdır.
  - Kasada uygulanmış sayıma onaydan sonra gelen okutma (§9) bölümlere de katılmaz. Bu arada arşivlenen bölümün malı o bölüme yazılır.

**Belge açıkken düzeltme** (`okutmaBolumuDegistir`, `stok.say`; yanlış okutulan barkod §4 › Barkodu düzeltme, okutmanın bölümü orada değişmez): satırda "Bölümü değiştir" tek okutmayı, "Bu belgede bölümler"
listesindeki "Başka bölüme al" o bölümde okutulanların hepsini (bütün telefonların) taşır. Telefonda bekleyen okutma varken önce
gönderilir, gönderilemezse "Önce bekleyen okutmalar gitmeli". Reddin nedeni her zaman ekranın dilindedir. Adet ve belgenin sürümü değişmez. Stok çıkışını ve depodan Mağaza'ya
transferi tamamlarken, bölümü söylenmeden okutulup birden çok bölümde duran ürünler için "Hangi bölümden aldınız?" sorulur (yalnız
bölüm adları). Her ürün yanıt ister: bölümlerden biri ya da "Bilmiyorum" (çok ürün için "Kalan N ürün: Bilmiyorum"); Bilmiyorum
denenin çıkışı Bölümsüz'den düşer, sayısı işlem geçmişine yazılır. Yanıtsız soru varken Tamamla kapalıdır, sunucu da reddeder
(`belgeyiTamamla`, `bolumuBilinmeyen`); güncellemeden önce açılmış sekme nedenini okur, sayfa yenilenince soru gelir. Sayımı
süren ürün personele sorulmaz, onu durdurmaz da. Pencere açıkken başka düğme yanıtı düzeltir ve yalnız o yanıtın değiştirdiği okutmaları taşır.
Bağlantı koptuğu için yanıtın yazıldığı bilinmiyorsa ya da ürünü bu arada başka telefon yanıtladıysa sorular yeniden okunur: hâlâ
sorulan ürün yeniden yanıt ister, yanıtlanmış ürün listeden çıkar ve adı "artık yanıt gerekmiyor" diye yazar. Düzeltmenin yanıtı
gelmediyse seçim gösterilmez, yeniden seçilene dek Tamamla kapalıdır (`tests/fis-tamamla-ekran.test.ts`).

**Kim ne görür:** bölümleri yönetici ve müdür düzenler (`stok.onay`), okuturken herkes seçer (`stok.say`). Okutma ekranında bölümün
yanındaki sayı yalnız **o belgede** okutulandır. Kör sayımda personele hiçbir yanıt bölümde kaç adet olduğunu söylemez.

**Okuyan ekranlar:** Ürün bul'un dağılımında deponun altında bölümler; Stok özeti'nde depo seçiliyken "Bölüm" süzgeci (Tümü, bölümler,
Bölümsüz; adreste `?yer=<depo>&bolum=<kimlik|yok>`) ve indirilen liste. Deponun miktarı sıfırken bölümlerinde stok kaldıysa ürün
yine listelenir (Bölümsüz eksi). Bölümü olan depoda hiçbir bölüme konmamış ürün "Bölümsüz" yazılır. Bölümler sayfası bir ürünün
Bölümsüz'ü eksiyse, başka ürünün yerleştirilmemiş stoğu toplamı artı yapsa da uyarır. Stok özeti çözümü "Bölümsüz" seçiliyken de yazar; cümle,
ürünle açılan bölümler arası taşımanın bağlantısıdır. Bölümler sayfasında kaydedilemeyen adlar eklenene ya da çıkarılana kadar listede durur; "Yeniden dene" hepsini gönderir. Arşivdeki bölüm yalnız stoğu varken "(Arşivde)" ile yazılır. Kasa dağılımı bildirmediyse bölüm de
yazılmaz.

**Arşiv:** içinde stok olan ya da açık belgenin kullandığı bölüm arşivlenmez; stok nedeniyle reddedilince "Hepsini başka bölüme taşı"
taşıma ekranını o bölümle açar. Çevrimdışı telefonun arşivdeki bölüme okutması kaybolmaz,
o bölüme yazılır.

**Ayrım ne zaman kayar, nasıl düzelir** (deponun toplamı etkilenmez): bölümü söylenmeyen çıkışta Bölümsüz eksiye düşebilir; sayım
sürerken çıkan ve sayımda birden çok bölümde bulunan üründe de öyle (sayım bitmeden o depodan mal çıkarmayın); kasa
değiştirilip bakiyeleri baştan başlarsa bölümler toplamı aşabilir, ayrılamayan belgenin ürünü Bölümsüz'de kalır. Bölümsüz'ü eksiye düşen
ürünü, adını ve eksik adedi dolu açılan **bölümler arası taşıma** ile doğru bölümden Bölümsüz'e alın; hepsi deponun bölüm bölüm
sayımıyla da düzelir. Kasanın tam özeti belgenin bildiriminden önce gelirse fark dakikalar içinde kendiliğinden kapanır.

**Bölümler arası taşıma** (25 Aralık 2026; `/panel/magaza/bolumler-arasi`, `stok.say`): stoğu aynı deponun bir bölümünden (ya da
Bölümsüz'den) ötekine alır. Belge ve sayım açılmaz, kasaya bir şey gitmez; deftere yalnız toplamı sıfır olan satırlar yazılır, eski
satırlar değişmez. Menüde yok: depo transferi listesinden, Ürün bul'dan, ürünün sayfasından, Stok özeti'ndeki eksi Bölümsüz'den ve
deponun bölümlerinden açılır. Mağaza ile depo arası için depo transferi kullanılır.

- **Ekran:** Nereden ve Nereye seçilir; kaynaktaki ürünler taşınabilecek adetleriyle listelenir. Arama, süzgeç, satırda adet ve
  "Tümü", "Görünenlerin hepsini seç"; okutma seçer (aşağıda, Hızlı ayırma). Okutulan ürün kaynakta yoksa nerede olduğu yazılır; satış
  alanındaysa bu depo ve bölüm dolu depo transferine (`/yeni?hedefDepo=&bolum=`) bağlantı çıkar. Adres:
  `?depo=&kaynak=&hedef=&urun=&adet=&not=` (bölüm yerine `yok`: Bölümsüz; `not`: raf notu, yalnız Bölümsüz'den). Adresteki depo seçilemiyorsa ekran bunu yazar ve hiçbir yer
  seçmez; seçilemeyen bölüm Bölümsüz'e çevrilmez (`tasimaBaslangici`).
- **Geri al:** başarı satırı nereden nereye taşındığını yazar; "Geri al" aynı listeyi ters yönde, yeni kimlikle gönderir ve aynı
  denetimlerden geçer; reddedilirse ekran geri alınmadığını yazar. Arşivdeki yere dönen taşımada ve eksi Bölümsüz'ün eksiğini kapatan taşımada yok (aynı ekrandaki sonraki
  taşımalarda var); yeni seçim başlayınca kalkar.
- **`bolumTasi`:** tek kaynak, tek hedef, 1–2.000 ürün, her ürün bir kez; hepsi ya da hiçbiri. Sıra: kilitler (şube, depo, ürünün
  yeri, kasanın gerçek özeti); yinelenen `islemId`; kaynak, hedef ve ürünler; açık sayım; kasayı bekleyen belge; düzeltmede o anki eksik; yeten
  miktar. Sayım miktardan önce denetlenir: ret, sayan kişiye adet söylemez.
- **Yinelenen istek:** listenin kimliği (`islemId`) gönderilmeden cihaza yazılır. Yanıt gelmezse ekran yalnız "Yeniden dene" sunar ve
  aynı listeyi gönderir; sunucu kayıtlı satırlarla karşılaştırır: aynıysa başarı (ikinci kez yazılmaz), değilse ret.
- **Sayım sürerken:** tam ve kategori sayımında kimse taşıyamaz. Bölüm sayımında yetkili (`stok.onay`), sayımda olmayan iki bölüm arasında
  taşır; sayılan bölüme (sayılmadı denen de), sayılan bölümden ve Bölümsüz'le taşınmaz, sayılan bölümler listede "(sayımda)"
  yazar, onlar ve Bölümsüz seçilemez. Sayım uygulanana ya da iptal edilene dek böyledir. Sayan kişi (`stok.say`) taşıyamaz ve hangi yerin açık kaldığını görmez; ürün
  başka yerin açık sayımının kapsamındaysa da taşıyamaz, o ürünler listede yoktur, ekran yalnız sayım sürdüğünü yazar.
- **Seçiliyken sayılan yer:** seçilen yerlerden biri bir bölüm sayımına girdiyse seçim ve cihazdaki kaydı silinir, ekran bunu yazar: sayım
  malı yeni yerinde bulmuşsa sonra gönderilen seçim onu ikinci kez taşırdı. Sayım sürerken liste okununca ya da "Taşı" denince, sayım
  uygulandıktan sonra "Taşı" ya da "Geri al" denince olur: istek, seçimin başladığı listenin anını taşır (`okundu`), sunucu o yer sonradan
  sayılıp uygulandıysa reddeder ("sayılmadı" denen bölüm sayılmaz). Mal hâlâ eski yerindeyse yeniden okutulur; sayım sürerken malı elle
  taşımış olan öteki bölümü de sayıma ekler. Yalnız eksi Bölümsüz'ü kapatan düzeltme geçer: eksiği sunucu o anki stoktan denetler; eksiğin üstünde
  adet ya da başka ürün varsa geçmez.
- **Sayım bitince:** açık duran ekranın şeridindeki "Yenile" sayımı yeniden sorar, kapanan yerler açılır.
- **Kasayı bekleyen belge:** onaylanmış ve kasanın henüz uygulamadığı belgedeki ürün taşınmaz (belgenin bölümleri uygulanınca yazılır);
  şerit kaç belgenin beklediğini yazar, öteki ürünler taşınır. Onaylanmış bölüm sayımı kendi ürünlerini bekletmez: yalnız kendi
  bölümlerine yazar, onlara taşıma zaten kapalıdır.
- **Eksi Bölümsüz:** bağlantı ürünü ve hedef Bölümsüz'ü dolu açar; kişi yalnız hangi bölümden alındığını seçer. Eksik adet adresten
  değil sunucudan okunur (`urununBolumleri` › `eksik`) ve her kaynak seçiminde, her taşımadan sonra yenilenir: birden çok bölüme
  yayılan eksik parça parça düzelir, kalan yoksa ekran bunu yazar ve ürünü kendiliğinden seçmez. Taşıma, kapattığı eksik adedi de
  gönderir (`duzeltme`): o anki eksik daha azsa sunucu "düzeltilecek adet kalmadı" ya da kalan adedi söyleyerek reddeder, aynı eksik
  iki bölümden düşmez; seçim kalan eksiğe iner.
- **Yeniden açılış:** bağlantıyla her gelişte ekran o anki stokla baştan kurulur (`src/components/panel/her-geliste.tsx`), depo ve
  bölümü dolu gelen transfer formu da; tarayıcının geri düğmesiyle dönünce seçim durur, liste ve eksik adet yeniden okunur.
- Arşivdeki bölüm yalnız kaynak olur; arşivdeki depodan yalnız Bölümsüz'e taşınır, o deponun
  Bölümsüz satırında taşıma bağlantısı yoktur.

**Hızlı ayırma** (26 Aralık 2026): deponun içindeki malı sayım açmadan bölümlerine dağıtmak. Stoğu yalnız `bolumTasi` yazar, kuralları
yukarıdakilerdir; aşağıdakilerin hiçbiri belge, okutma, sayım ya da kasaya giden bir şey yazmaz.

- **Birden çok bölüm** (deponun bölüm sayfası, `stok.onay`): her satıra bir ad yazılır ya da numaralı adlar üretilir ("Raf A" 1–10).
  `bolumleriEkle` hepsini tek işlemde açar ya da hiçbirini; depoda aynı adla olan (arşivdeki de) atlanır ve yazar, yinelenen istek ikinci
  kez açmaz. Kilitler tek bölüm eklemeninkidir. Bölümün satırındaki **Ürün yerleştir** taşımayı Bölümsüz'den o bölüme açar.
- **Her okutma:** "Ürünün hepsi" ya da "1 adet". Bölümsüz'den başlayınca hepsi, bölümden başlayınca bir adet; son seçim cihazda durur.
  Hepsi seçiliyken okutma, zaten seçili ya da elle yazılmış adedi değiştirmez ("zaten seçili", hata sesi yok). Adet kutusuna okutma düşmez.
  Taşıma giderken, liste yenilenirken ya da bir soru yanıt beklerken okutulan ürün seçilmez: hata sesi çalar ve ekran "Eklenmedi: ürünü
  yeniden okutun" (ya da o soruyu) yazar.
- **Başka bölümde duran ürün** okutulunca kart, durduğu yerden seçili Nereye'ye almayı adediyle önerir (**Buraya al**). Bu ve birden çok
  yere yerleştirme kendi taşımalarıdır; ekrandaki seçim durur.
- **Yer değişikliği:** seçim varken Nereye, Nereden ya da depo değişirse sorulur: eski hedefe taşınıp geçilir ya da seçim silinir.
  Taşıma reddedilirse yer değişmez.
- **Yarım kalan seçim** nereden, nereye ve ürünleriyle cihazda (kişi ve şube başına) durur; ekran yeniden açılınca **Sürdür** ya da
  **Seçimi sil** denir, o arada okutulan seçilmez. Sürdürülünce o anki stoğa kısılır; yedi günden eskisi önerilmez.
  Ürünleri o an kör sayım gizliyorsa seçim silinmez, sayım bitince yeniden önerilir.
- **Süz:** kategori, raf notu ve sayım ("24 Aralık · Ayşe · 45 ürün (Sayım #12)"). Not ve sayım yalnız Bölümsüz'de ve listedeki bir
  ürüne uyuyorsa vardır. Sayılan sayımlar: kasada gerçekten uygulanmış olanlar (devirde gerçek olan deneme sayımı da); deponun kendi
  sayımı her zaman, satış alanının sayımı yalnız ürünü ondan sonra uygulanan bir transfer bu depoya getirdiyse. Geri alınan okutma,
  reddedilen ve uygulanmayan satır girmez.
- **Kendiliğinden seçilen:** ürün bu sayımların hepsinde tek yerde (raf notu; notsuzsa sayımın kendisi) okutulduysa ve bu deponun bölüm
  defteri onu henüz tanımıyorsa min(Bölümsüz, okutulan). Taşıma ve geri alınması birbirini götürür. Sonradan düzeltilen raf okutulanın
  yerine geçer, adedi bilinmez, seçilmez. Kişinin yaptığı seçim süzgeçle değişmez; sayılanlar **Sayılanı seç** ile eklenir.
- **Birden çok yerde sayıldı:** her yer için bölüm ve adet; bölüm başına bir taşıma, sırayla gider (yanıt gelmeden
  sayfa yenilenirse kalan yerler cihazda durur, **Yeniden dene** hepsini gönderir). Okutulanların toplamı Bölümsüz'ü
  aşıyorsa taşıma önerilmez, yeniden sayım söylenir. **Daha önce yerleştirilmiş:** defterin tanıdığı ürünün kalanı, adedi boş.
- **Sayımda yazılan raflar** (deponun bölüm sayfası): Bölümsüz ürünlerin notları ürün sayısıyla; bölüm yapılır, aynı sayılan bölüme ya da
  başkasına yerleştirilir. Üçü de taşıma ekranını o rafla dolu açar; taşıyan kişidir.
- **Bilinen sınır:** iki kişi aynı raf notunu aynı anda açarsa ikisinde de aynı adet seçili gelir. Bölümsüz'de yeterince mal varsa
  iki taşıma da yazılır ve o rafta fazla görünür; toplam doğru kalır, biri geri alınarak düzelir.
- **Geçmiş taşımalar** (`stok.say`): deponun taşımaları en yenisi üstte, yirmişer; an, kişi, bölümlerin bugünkü adı (arşivdeyse yazar),
  ürün ve adet. Geri alma ayrı satırdır, listeden geri alınmaz. Satırın anahtarı defterin sırasıdır; isteğin kimliği ekrana gitmez
  (kör sayan kişi onunla yinelenen istekten gizli adedi tahmin edebilirdi). Bölüm sayımı sürerken yetkilinin yaptığı taşımalar sayan
  kişiye sayım onaylanınca ya da kapanınca görünür.
- **Arama** dili Türkçe olmayan mağazada eşanlamlıları da bulur ("towel" → Havlu): tablo sunucudadır, ekran yalnız kimlik ister
  (`esanlamliUrunler`); bağlantı yoksa ad, kod ve nitelik araması çalışır.
- **Kör sayım:** açık sayımın gizlediği ürün personelin listesinde, raflarında, sayımlarında ve geçmişinde yoktur; kaç ürün olduğu da
  yazmaz, yalnız sayım sürdüğü söylenir (bu depoda gizlenen ürün olmasa da aynı). Depo sayımdayken not ve sayım süzgeci çıkmaz.

**Kod:** saf kurallar `src/lib/perakende/depo-bolumu.ts`, metinler `depo-bolumu-metin.ts`, tabloların tek yazarı
`src/server/perakende/depo-bolumu.ts`, eylemler `src/server/actions/magaza-depo-bolumu.ts`; ekran `/panel/magaza/bolumler?yer=<depo>`
(aşağıda "Depo görünümü"), ortak seçici `src/components/magaza/bolum-secici.tsx`, taşıma
`src/components/magaza/bolumler-arasi.tsx`. Hızlı ayırma: `src/lib/perakende/bolum-yerlesim.ts` (saf), `bolum-toplu-ekle.tsx`,
`bolum-notlari.tsx`, `cok-yerli-urun.tsx`, `bolum-gecmisi.tsx`. Kilit sırası: şube → belge → depo → ad
kilidi → ürünün yeri (`rafKilidi`) → özet → sürüm. Bölümler kasa sözleşmesinde yoktur: kasanın uçları bölümlü ve bölümsüz belgede bayt bayt aynıdır.

**Testler:** `tests/depo-bolumu.test.ts` (kurallar; tohumlu 1.000 rastgele dizi her adımda değişmez kuralı denetler),
`tests/depo-bolumu-db.test.ts` (belgeler, sayım, düzeltme, kör sayım, arşiv, zorla düşürülen yazım),
`tests/depo-bolumu-tasima-db.test.ts` (bölümler arası taşıma: yarış, yinelenen istek, sayım, kasayı bekleyen belge),
`tests/bolumler-arasi-ekran.test.ts` (taşıma ekranı: düzeltme, yeniden deneme, kategori, geri alma, yeniden açılış),
`tests/bolum-yerlesim.test.ts`, `tests/bolum-yerlesim-db.test.ts` (hızlı ayırma: toplu bölüm, süzgeçler, geçmiş, aynı anda taşıyan iki
kişi), `tests/bolum-ayirma-ekran.test.ts` (okutma kipi, yer değişikliği, yarım kalan seçim, buraya al), tarayıcıda
`scripts/magaza-bolum-ayirma-e2e.ts` (3.000 bölümsüz ürün, üç rol, sayım açıkken, iki dil),
`tests/devir-bolumleri-db.test.ts` (deneme bitince: aynı belgeleri canlı giren mağazayla karşılaştırma, bölünmüş mesaj),
`tests/magaza-depo-bolumleri-goc-db.test.ts`, `tests/stok-kasa-depo-db.test.ts` (hat aynı), tarayıcıda
`scripts/magaza-depo-bolumu-e2e.ts`.

**Dışarıda kalanlar:** Mağaza'nın içinde bölüm, bölüm kapasitesi ve önerisi,
bölüm etiketi, mal kabul dosyasında bölüm sütunu (dosya belgenin varsayılan bölümüne girer), eski raf notlarının kendiliğinden bölüme
çevrilmesi (Hızlı ayırma'da kişi onaylar).

### Bölüm sayımı (27 Aralık 2026)

**Sahibe kısa özet.** Deponun yalnız seçilen bölümleri sayılır (Sayım aç › **Bölüm sayımı**, ya da bölümün yanındaki **Bu bölümü say**);
öteki bölümler değişmez. Bölümü yazılmamış mal önce sayıldığı bölüme yerleşir, deponun toplamı iki kez artmaz: yalnız gerçekten fazla ya
da eksik çıkan kadar değişir. Tam sayım, kategori sayımı ve kafeler olduğu gibi durur.

**Belge.** `kapsam` `bolum`, `sayim_bolumleri` dolu (göç `drizzle/0160_bolum_sayimi.sql`, yalnız iki boş bırakılabilir sütun); kategori sayımı
aynı kapsamın `sayim_bolumleri` boş olanıdır. Depo ya da Mağaza sayılır (Mağaza'nın hesabı ve sözleri aşağıda, Mağaza'nın bölümleri);
açılış sayımı olamaz, kasa denemedeyken açılmaz. Yerde tek açık sayım kuralı aynıdır: birkaç bölüm tek sayımda, birkaç telefonla sayılır (Birlikte sayım).
Açık ya da kasada bekleyen sayım varken Sayım listesi aynı yere yenisinin neden açılamadığını, hangi sayımın beklediğini ve bölümün yeni sayımı açarken
seçileceğini yazar.

**Hesap** (`src/lib/perakende/bolum-sayimi.ts`, saf). Ürün başına `T` hesabın anı, `E` kasanın o andaki beklediği, `U` = `E` − adlı
bölümler (Bölümsüz, eksi olabilir). Sayılan bölümde bulunan ile kayıtlı arasındaki farkların toplamı önce Bölümsüz'den karşılanır; kalan `D`
deponun gerçek farkıdır. Kasaya `E + D` gider, kasa bunu bugünkü sayım gibi uygular. Okutmadan sonra bölümü yazılarak giren ve çıkan mal
hesaba katılır. Sayım sürerken bölümü yazılmadan mal girip çıktıysa rakam çıkarılamaz, ürün **baştan sayılır** ya da sayımdan çıkarılır.

- **Hesabın anı** (`sayimAni`): ürünün okutulduğu bölümlerin ilk okutmalarının en sonu. Sayılan bir bölümde kaydı olup orada okutulmadıysa
  sayımın bitişi. Okutulmadığı bölümden sayım sürerken mal çıktıysa hesap o bölümün gezildiği ana, gezilirken çıktıysa bitişe uzar:
  çıkan mal bir kez "bulunamadı", bir kez de çıkış diye düşmez.
- **Bölümün gezilmeye başlandığı an:** o bölümdeki ilk okutma (geri alınanlar ve baştan sayılanlar dahil) ya da "Boş" denmesi
  (`sayim_bolumleri`'nde `bakildi`); hangisi önceyse. İkisi de yoksa bitiş. "Boş" geri alınırsa ya da o bölümde okutma çıkarsa `bakildi`
  silinir: bölüm o zaman gezilmiştir.
- **Bölüm defterine yazım** (`bolumUygula`): sayımın kendi rakamından başlayıp o andan sonraki hareketler yeniden yürütülür; kasanın
  bildirimlerinin sırası sonucu değiştirmez. Daha yeni bir sayımın gezdiği bölüme geç gelen eski sayım (geri çekilmiş ama kasa uygulamış)
  dokunmaz; ürün yeni sayımda o bölümde ya da hiçbir bölümde bulunmadıysa da.
- Kasa beklediğini sonradan düzeltirse (devir) düzeltilen rakam `duzeltilen`'de durur, onaylanan hesap değişmez; sayılan bölümler
  yine yazılır.

Saklanan yalnız girdilerdir (`magaza_stok_belge_satirlari.bolum_hesabi`): onaylayan yanıtını değiştirince sonuç aynı saf işlevden gelir.

**Okutma.** Her okutma sayımdaki bir bölüme yazılır. Birden çok bölümde önce "Hangi bölümü sayıyorsunuz?" sorulur; yanıtsız okutma yazılmaz
ve hata sesi verir. Aradan yarım saat geçince yeniden sorulur. Bölümü yazılmamış okutma (kasa, eski sayfa) listelenir, bölümü seçilir;
tek bölümlü sayımda o bölüme yazılır, ikinci bölüm eklenince bu biter. "Bitti" ve bölümlerin durumu herkese görünür, adet hiç kimseye.

**Bitir.** Okutma olmayan her bölüm için "Boş" ya da "Sayılmadı" denir; sayılmayan bölüm hesaba girmez. Bitişten sonra bölümü yazılmamış ya
da sayım dışı bir bölümden okutma gelirse sayım nedeniyle birlikte okutmaya döner.

**Onay** (`stok.onay`). Dört toplam: Bölümsüz'den yerleşen, fazla, eksik, Bölümsüz'de kalan. Kendiliğinden yanıt yoktur:

- **Kayıtlı ama bulunamayan** ürün: "Burada yok, Bölümsüz'e al" (önerilen), "Olduğu gibi bırak", "Yalnız bu bölümlerde sıfırla".
- **Bütün bölümler sayıldıysa** Bölümsüz'de kalan: "Eksik say" ya da "Bölümsüz'de bırak".
- **Başka bölümde de kayıtlı olup artan** ürün: o bölüm sayıma eklenir ya da "Baktım" işaretlenir. Mal öbür bölümden taşınmış
  olabilir, o zaman iki kez sayılır.
- **Okutulup sayıma girmeyen** ürün (kasada başka ürünle aynı ya da adetle sayılmıyor): listelenir ve "Baktım" işareti ister, okutulan
  adedi yazılmaz.

Azalan, başka bölümde kayıtlı ve sayıma girmeyen ürünlerin işareti bakılan ürünlere ve adetlerine bağlıdır: yanıt değişip aynı sayıda
başka ürün azalırsa yeniden istenir. Öteki sayımların işaretleri olduğu gibidir.

Kasa rakamları kabul etmezse sayım yeniden onaya döner; aynı rakamlar iki kez dönerse bir daha
onaylanmaz: farkı olan ürünler sayımdan çıkarılır, tam depo sayımında sayılır.

**Okutulduktan sonra tamamlanan belge** (29 Aralık 2026; saf kural `src/lib/perakende/bolum-belgeleri.ts`). Ürün okutulduktan sonra aynı yere
mal getiren ya da oradan mal çıkaran belge tamamlandıysa onay, toplamlardan **önce** belge belge sorar (§11 › Sayımdan sonra tamamlanan belge).
Yanıtsız soru ya da yanıtı kasanın uygulamadığı bir belgeye bağlı soru varken Onayla kapalıdır,
sunucu da reddeder. Yanıt hemen yazılır; alttaki rakamlar onunla değiştiği için öbür seçimler yeniden sorulur.

| Mal | Soru | Evet | Hayır |
| --- | --- | --- | --- |
| çıkmış | "Bu mal, sayılan bölümlerden sayılmadan önce mi çıktı?" | sayılırken çıkmıştı: sayılan kalır | sonra çıktı ya da sayılmayan bir yerdeydi: çıkan toplamdan düşer |
| gelmiş | "Bu mal sayılan adetlerin içinde mi?" | sayılırken buradaydı: sayılan kalır | sonra geldi ya da sayılmayan bir yere kondu: gelen toplama eklenir |

- Çıkanın sorusu tam sayımdakinden bilerek ayrıdır: sayılmayan bölümden çıkan mal "sayılanların içinde" değildir ama sayılan bölümün eksiğini
  de açıklamaz. "İçinde mi?" diye sorulsaydı "Hayır" o eksiği örterdi. Saklanan yanıt aynı kalır: çıkanın "Evet"i `0` (sayımdan önce) yazılır.
- Satırın yazacağı adet yerin toplamıdır: Mağaza'da kasa 48, 18 depoya gitmiş, 30 sayılmış, transfer sonra tamamlanmışsa "Evet derseniz toplam
  30, Hayır derseniz toplam 12 kalır". Depoda 5 sayılıp mal kabulü sonra tamamlanmışsa Evet 5, Hayır 10.
- Yanıt "sayımdan önce olmuş" diyorsa belge hem kasanın beklediğine hem bölümün malına sayımdan önceki yerinde katılır (`bolum_hesabi` ›
  `once`, `yanitlar`, `icinde`). Bölümü yazılmamış mal çıkanda sayılan bölümlerin eksiği, girende okutulan bölümün malıdır. Kasaya giden sayı
  kasanın beklediği + farktır; bölüm defterine o belge ikinci kez yazılmaz.
- Sorulmayan iki durum: sayılmayan bölümden çıkan ya da ürünün bulunmadığı bölüme gelen mal sayımdan sonra olmuştur (kasanın yaptığı doğru);
  ürünün bulunmadığı, gezilmiş bölümden çıkan mal sayımdan önce olmuştur. İkincisi ancak başka açıklama yoksa sorulmaz (`bulunmayanCikisi`):
  bölüm gezildikten sonra o kadar mal geldiyse, sayılmayan bölümlerde o kadar mal varsa ya da çıkanın bölümünde o kadar mal kayıtlı değilse
  çıkan başka mal olabilir, sorulur. Sorulmazsa sayılan bölümdeki kayıp görünmezdi. Gelen mal çıkana yetiyorsa ve gezilmeden çıkabilecek
  mal hiç kayıtlı değilse (ne o bölümde ne Bölümsüz'de) sorulmaz, sonra çıkmıştır.
- Sorulmadan yazılan yanıt onaylayanın değildir (`yanitlar`'da dördüncü alan `1`): belge sonradan sorulur olursa yanıtsız sorulur.
- Aynı ürünün hem gelen hem çıkan belgesi soruluyorsa gelenin "Evet"i, malın gelip sayılmadan yine çıkmış olabileceğini de yazar: iki belge
  de sayımdan öncedir, ikisine de Evet denir. Tam sayımda da böyledir. Öbür belge yanıtlanmadan rakamı çıkmayan yanıtın yanında "baştan
  sayın" değil "sonuç bu ürünün öbür belgesine bağlıdır" yazar: doğru yanıt o olabilir.
- Kasa ürünü eksi bilirken, sayılanların içinde olmayan bir giriş bölüm gezildikten sonra işlendiyse (sayım sürerken de, "Hayır" denmiş
  olsa da) eksi o girişin olabilir. Sayım eksiyi kapatsaydı giriş malı ikinci kez eklerdi: ürün baştan sayılır (`gecGelen`), yeniden
  okutulunca onaylanır. Böyle bir giriş yoksa eksi eskisi gibi kapanır.
- Bir belge yüzünden (yukarıdaki eksi, ya da "Evet" yanıtı) "baştan sayın" denen ürün, o belge geri çekilince baştan sayılmadan onaylanabilir:
  rakamlar geri çekerken yenilenir, kasanın yanıtı da eskidiyse sayım kasaya döner (`geriCekileniSayimdanCikar`; sayım, belgenin sürüm
  kilidinden önce kilitlenir). Kasaya dönen sayımda öbür belgelerin sorusu yeniden sorulur. Takılmayan üründe rakama onay bakar ve değiştiğini söyler. Sınır: belge geri çekilmez de kasa o ürünün satırını
  yazmazsa ürün baştan sayılır ya da "Saymaya devam" denip sayım yeniden bitirilir.
- Bölümü yazılmadan önce çıkmış mal, boş bulunan bölümün kaydını da boşaltır (`cikan`; satırda "2 adet sayılmadan önce çıkmış").
  Bölümü yazılarak çıkan mal Bölümsüz'de kayıtlıysa Bölümsüz'den düşer, başka bölümün eksiğini açıklamaz.
- Sayılandan ve sonradan gelenden çoğu, adıyla ya da bölümü yazılmadan, sonra çıktıysa Bölümsüz'de kalan "eksik say" diye sorulmaz: çıkan odur, iki kez düşerdi.
- Kasanın henüz uygulamadığı belge, uygulanınca hesabın anını kaydıracaksa onay onu bekler.
- Belge geri çekilir, adedi değişir ya da kasa ürünün satırını yazmazsa yanıt düşer, sayım onaya geri döner ve yeniden sorulur. Yeni okutma,
  ürünü baştan sayma ve sayımın kasaya dönmesi de rakamları yeniler.
- Yanıtla rakamı çıkmayan ürün (kasaya gidecek sayı eksiye düşer) sayımın dışında kalmaz, baştan sayılır; seçenek bunu önceden yazar.
- "Sayımları topla" yanıtı ürün ürün kullanır: "sayımdan önce" denen belge o bölüm sayımından önce tamamlanmış gibi hesaplanır. Sayımda
  bulunmayan ürünün sorulmadan önce sayılan çıkışı, aynı belgenin öbür ürünlerinin yanıtını değiştirmez.

**Hangi bölümde kaç adet** (`src/components/magaza/bolum-adetleri.tsx`): "1. bölüm: 5 adet · 2. bölüm: 4 adet · Toplam: 9 adet". Sayım listesinde,
sayımın ayrıntısında, onayda ve Stok özeti'nin "Son sayım"ında yazar; fark listesi de ürünün hangi bölümde kaç sayıldığını gösterir. Adet o bölümde
okutulan tanınan ürünlerin toplamıdır; sayımdan çıkarılan ürün girmez, sayılmadı denen bölümde adet yazmaz. **Kör sayım:** adetleri yalnız yetkili (`stok.onay`) görür, sayan
yalnız bölümlerin adını; sayarken okutma ekranında bölümün adedi yetkiliye de yazılmaz.

**Bilinen sınırlar:**

- Kasada tek ürün olan iki panel ürünü (aynı barkod ya da stok kodu) bölüm sayımına girmez, onayda yazılır: tam sayımda sayılır.
- Bölümsüz'deki malın bir kısmı aslında yoksa, bir bölümde sayılan fazlalık öteki bölümler sayılana dek Bölümsüz'den karşılanmış
  görünür. Kalan Bölümsüz'de durur ve görünür.
- Bölümsüz eksideyken bölümler ayrı ayrı sayımlarda sayılırsa toplam düşük kalabilir; eksi görünür. Birlikte sayın ya da tam sayım yapın.
- Bölümsüz'de aslında olmayan mal görünürken bir bölümden bölümü yazılmadan mal çıkarsa, eksik o bölüm sayılana dek Bölümsüz'den
  karşılanmış görünür. Deponun toplamı doğrudur. Çıkan malda bölümü hep seçin.
- İki bölüm sayımının **arasında** bölümü yazılmadan giren mal ikincisinde fazla görünebilir. Çoğunda "başka bölümde de kayıtlı"
  uyarısı çıkar. Giren malda bölümü hep seçin.
- Başka yere giden transferde malın hangi bölümden alındığı seçilemez: sayılan üründen sayım sürerken transfer çıktıysa ve fark varsa
  ürün baştan sayılır. Fark yoksa olduğu gibi onaylanır.
- Gelen mal belgede sayılmayan bir bölüme yazıldıysa ve sayılanlarda net fazla yoksa sorulmaz: mal aslında sayılan bölüme konduysa ve orada
  aynı kadar kayıp varsa kayıp görünmez. O bölüm sayılınca düzelir. Her mal kabulde sormamak için bilerek böyledir.
- Malın girişi geç, çıkışı ya da satışı zamanında işlendiyse ve ürünün o yerde başka malı varsa kasanın eksiği görünmez: çıkış öbür malın
  üstüne yazılmıştır. Kayıp o kadar az görünebilir; kayıp yoksa stok o kadar fazla kalabilir (rafa konan 5'in 1'i mal kabulü
  tamamlanmadan satıldıysa 1 fazla). Mal gelip sayılmadan yine çıktıysa, iki belge de geç kaldıysa ve aynı bölümün kayıtlı
  malı da kaybolduysa kayıp yine görünmez. Mal kabulü mal gelir gelmez tamamlayın.
- Bir kısmı bölümüyle, bir kısmı bölümsüz yazılmış tek belgenin malı kısmen sayımdan önce, kısmen sonra çıktıysa tek yanıt ikisine uymaz.
- Bu sayım yalnız sayılan bölümleri düzeltir: sayılmayan bir bölümün eski yanlışı o bölüm sayılana dek durur.
- Kasada eksik kalmış eski bir belge ("Eksik stok belgelerini geri getir") bölüm sayımından **önce** geri getirilir. Sonra getirilirse adedi
  sayılmayan bölümlerden düşebilir.
- Geri çekilen ama kasanın uyguladığı bir sayımın bildirimi yeni sayım onaylandıktan sonra gelir ve o yeni sayım da geri çekilirse, iki
  sayımın ortak bölümündeki mal Bölümsüz'de görünür. Belge sınırına sığmayan ürünlerde de böyle bir bildirim yeni sayımın boş bulduğu
  bölüme yazılabilir. Deponun toplamı doğrudur; o bölüm yeniden sayılınca düzelir.
- Ürün bul, sayım sürerken de ürünün yerini (bölümün adını, adetsiz) söyler: sayan, ürünün başka hangi bölümde olduğunu görebilir.
- Ürün okutulduktan sonra taşındıysa onay ekranının "başka bölümde de kayıtlı" satırı eski bölümü yazabilir, ekran yeniden
  açılınca da değişmez. Rakamlar değişmez.
- Tam ve kategori sayımında seçim durur: sayımdan önce seçilip elle taşınan ama "Taşı" denmeyen mal sayımdan sonra gönderilirse ikinci
  kez taşınır. Yarım kalan seçimi sayımdan sonra sürdürmeden önce malın hâlâ eski yerinde olduğuna bakın.
- Bölümü yazılmadan çıkan mal, ürün tek bölümde kayıtlıysa o bölümden düşer: sayım sürerken yapılan taşıma ürünün kayıtlı olduğu bölümleri
  değiştirdiği için düştüğü yer de değişebilir. Toplam doğrudur.
- Raftan alınmış malın transferi sayım **onaylandıktan** sonra tamamlanırsa mal iki kez düşer. Sayımı açarken yazar: önce açık transferleri
  tamamlayın; Tamamla penceresi de uyarır (§11). Onaydan önce tamamlanan belge onayda sorulur.
- Kasanın artık tanımadığı ya da adetle sayılmayan ürünün adedi yazılmaz, yalnız onaylayana söylenir.

**Sürüm.** Kasa bölüm bilmez; depoları bilen kasa (seviye 3) olduğu gibi çalışır, gönderilen alanlar aynıdır.
**Bölüm sayımı açıkken ya da onaylanıp kasada uygulanmamışken panel 0.178.0'dan önceki sürüme döndürülmez:** eski sürüm sayılan bölümün adedini deponun
tamamı sanardı. Önce sayımı bitirip kasada uygulatın ya da iptal edin. Yine de döndürüldüyse:

| Sayımın o andaki adımı | 0.178.0'dan önceki sürümde ne olur | Yapılacak |
| --- | --- | --- |
| Sayılıyor ya da kasa farkı hesaplıyor | Sayılan adet deponun tamamı sanılır | Onaylamayın, iptal edin. Yeni sürüme dönülünce eski sürümün bitirdiği sayım baştan yapılır |
| Onay bekliyor | Onaylanırsa stok değişmeden "uygulandı" yazar | Onaylamayın, iptal edin |
| Onaylandı, kasa uygulamadı | Kasa reddeder, sayım yanlış farkla onaya döner | Onaylamayın, iptal edin |
| Uygulandı | Hiçbir şey | |

**Kod:** saf kurallar `src/lib/perakende/bolum-sayimi.ts` ve `bolum-onayi.ts`, metinler `bolum-sayimi-metin.ts`, veri katmanı
`src/server/perakende/bolum-sayimi.ts` (açma, bitirme, onay ve kasa çıktısı `stok-belgesi.ts` ve `stok-kasa-cikti.ts` içinde), eylemler
`src/server/actions/bolum-sayimi.ts`, ekranlar `src/components/magaza/bolum-sayimi-okut.tsx` ve `bolum-onay-paneli.tsx`.

**Testler:** `tests/bolum-sayimi.test.ts` (tarifteki örnekler; tohumlu rastgele depolar), `tests/bolum-onayi.test.ts` (onay işaretleri),
`tests/bolum-sayimi-belgeleri.test.ts` ve `tests/bolum-sayimi-belgeleri-db.test.ts` (okutulduktan sonra tamamlanan belge),
`tests/toplama-benzetimi-db.test.ts` (rastgele mağaza: belgesi geç tamamlanan mal gerçeğe göre yanıtlanınca doğru stok bozulmaz), `tests/bolum-sayimi-db.test.ts` (açılıştan kasanın
uygulamasına; geç okutma, baştan sayma, kör sayım, aynı anda onay, 1.500 ürün ve 50.000 okutma), `tests/bolum-sayimi-ekran.test.ts`, `tests/bolum-sayimi-okutma-ekrani.test.ts`, `tests/sayim-bolum-ekranlari-db.test.ts` (liste, ayrıntı, Stok özeti; sayan adet görmez), tarayıcıda
`scripts/magaza-bolum-sayimi-e2e.ts` (iki telefon, çevrimdışı okutma, bitirme, onay, iki dil; 320, 390 ve 1280 piksel).

### Bölüm adları (27 Aralık 2026)

**Sahibe kısa özet.** Sayan bölüm adı yazmaz, listeden seçer: bölümü olmayan yerde **1. bölüm**, **2. bölüm**, **3. bölüm** hazır
gelir; bölümü olan yerde kayıtlılar ve altlarında **Yeni bölüm ekle: 4. bölüm** gibi tek düğme durur. Farklı bölümler toplanır (5 ve 4,
toplam 9), aynı bölüm yeniden sayılınca yenisi geçerlidir, sayılmayan bölümler olduğu gibi kalır. Adı isterseniz bölümler sayfasında
değiştirirsiniz, her yerde yenisi görünür. (Seçim 28 Aralık 2026'da geldi; önce ad yazılıyordu.)

**Numara** (`src/lib/perakende/bolum-numarasi.ts`, saf; telefon ve sunucu aynı kuralı uygular):

- Sıradaki numara, o yerin **bütün** bölümlerine bakar: etkin, arşivdeki, öteki dilde açılmış ("Section 2") ve adı sonradan değişmiş
  olanlar. Verilmiş numara bir daha önerilmez ve bölümler sayfasında başka bölüme elle de yazılamaz (listeyle eklerken numaranın bölümü "zaten var"
  sayılır): "1. bölüm" diye bekleyen okutma hep aynı bölüme gider. Ad değişince eski numarası `magaza_depo_bolumleri.eski_numaralar`'a yazılır (göç
  `drizzle/0164_bolum_numaralari.sql`: boş bırakılabilen tek sütun, hiçbir satır yazılmaz).
- **Seçilmeyen öneri kaydedilmez:** hazır duran üç bölüm yalnız seçilince açılır.
- **Aynı numara tek bölümdür:** iki telefon ya da çevrimdışı iki kişi "4. bölüm" eklerse sunucu ikincisinde ilkini bulur, okutmalar aynı
  bölüme yazılır. Bölümün adı bu arada değişmişse (4. bölüm → Vitrin) telefonda bekleyen "4. bölüm" okutmaları Vitrin'e yazılır, yeni bölüm açılmaz.
- **Toplanmamış eski sayımlar** (aşağıda, Önceki sayımları toplama) toplanınca "1. bölüm", "2. bölüm" adını alır. Bir yerde böyle en az iki sayım
  varsa onların alacağı numaralar yeni sayımda önerilmez ve ekran nedenini yazar ("1. ve 2. bölüm henüz toplanmamış önceki sayımlara ayrıldı"); yoksa
  yeni "1. bölüm" ile eski sayımın "1. bölüm"ü aynı bölüm olur, adetler toplanmak yerine birbirinin yerine geçerdi.

**Nerede seçilir:**

- **Sayım açarken** (`sayim-ac-formu.tsx`): form **Bölüm sayımı** seçili açılır; tam ve kategori sayımı da seçilebilir. Açılış sayımı bekleyen mağazada
  kural ve uyarı eskisi gibidir. Yerin bölümleri büyük düğmedir; önce bu cihazda son kullanılanlar, sonra hiç sayılmayanlar ve en eski sayılanlar.
  Yanında son sayımın günü yazar, adet yazmaz (kör sayım). 12'den çok bölümde arama kutusu çıkar. Bölüm seçilmeden sayım açılmaz.
  Seçilen yeni bölümler sayımla tek işlemde açılır (`yeniBolumluSayimAc`): sayım açılamazsa bölüm de kalmaz. Form açıkken aynı numarayı başkası
  açtıysa sayım açılmaz, liste yenilenir ve bölüm yeniden seçilir: boş sanılan bölüm başkasının saydığı olabilir, sayılsaydı adedi değişirdi.
- **Sayarken** (`bolum-secici.tsx`, `bolum-sayimi-okut.tsx`): şimdiki bölümün düğmesi listeyi açar, kamera penceresinde de. Seçilen yeni bölüm hemen
  şimdiki bölüm olur; kayıtlı olup sayımda olmayan bölüm de aynı listeden katılır ve okutması kimliğiyle gider: adı bu arada değişse de aynı bölümdür.
  Okutma bölümünü sayıma da katar (`sayimaKat`; arşivlendiyse geri alınır): çevrimdışı telefonun okutması bitmiş sayımı yeniden açmaz; aynı
  gönderimde geri alınan ya da reddedilen okutma bölümünü katmaz. Bölüm
  seçilmeden okutulan yazılmaz, hata sesi çalar; bölüm listesi açıkken de (sayfada, kamera penceresinde, Bölüm ekle'de).
- **İç depoya mal kabulde** (`fis-ac-formu.tsx` ve aynı okutma ekranı): deponun hiç bölümü yokken de aynı seçim. Bölüm burada zorunlu değildir (Bölümsüz
  kalabilir) ve malın stoğa eklenmesi değişmez. Mağaza'ya mal kabulde, stok çıkışında ve transferde yeni bölüm açılmaz.
- **Önceki sayımları toplarken** (`sayim-topla.tsx`): her sayımın bölümü aynı listeden; ayrıntısı aşağıda, Önceki sayımları toplama › Bölüm seçimi.
- **Raf notu** kutusu bölümü olmayan tam ve kategori sayımında durur: ürünün yerini anlatan serbest nottur, bölüm açmaz.

**Ad eşleşmesi** (`src/lib/perakende/bolum-adi.ts`, saf). Yetkilinin bölümler sayfasında yazdığı ad, önceki sayımların hazır gelen numarası ile eski
sayfadan ve çevrimdışı telefondan gelen ad için geçerlidir:

| Yazılan ya da gelen | Ne olur |
| --- | --- |
| Kayıtlı adla aynı ("KORİDOR 1", " koridor  1"; büyük küçük harf, I, İ, ı, i ve boşluk ayırmaz) | O bölümdür |
| Arşivdeki adla aynı | Okutmada bölüm geri alınır |
| Verilmiş bir numara ("4. bölüm", "Section 4"), bölümün adı değişmiş olsa da | O numaranın bölümü |
| Barkod ya da katalogdaki bir kod, tek başına ya da yazılanın içinde | Ad olmaz; ekranda kod kutudan çıkar, yazılan kalır, nedeni yazar |
| Başka | Yeni bölüm |

- **Tek karşılaştırma, veritabanının dizininden ince değil:** telefon, sunucu ve toplama aynı anahtarı kullanır (`adAnahtari`, `src/lib/perakende/ic-depo.ts`); sunucu ayrıca veritabanının
  kendi küçük harfiyle de arar. Dizin yine de reddederse ekleme sessizce geçilir ve var olan bölüm okunur: ad yüzünden okutma paketi düşmez.
  Eskiden yalnız I'yla ayrılmış iki bölüm varsa harfi harfine yazılan seçilir.
- **Okutulan ürün ad olmaz:** ad yalnız bölümler sayfasında yazılır (tek tek, listeyle, ad değiştirirken). El terminalinin
  oradaki kutuya yazdığı kod kutudan çıkar, ondan önce yazılan kalır (`src/components/magaza/ad-okutmasi.ts`); sunucu da kodlu yeni adı almaz.
- **İnternet yokken** seçilen yeni bölüm telefonda durur (`src/lib/perakende/yeni-bolumler.ts`) ve okutmalar adla gider: okutmada `bolum` dolu, `bolumId` boş
  (`null`). Sunucu bölümü bulur, arşivdeyse geri alır, yoksa ekler ve sayıma katar (`belgeyeAdlaEkle`); iki telefonun aynı adı tek bölümdür.
  `bolumId` alanı hiç olmayan okutmanın metni bugünkü gibi raf notudur. Ad olamayan metin okutmanın notunda kalır, okutma düşmez.
- **Adı değiştirme** (`stok.onay`): yalnız bölümler sayfasında. Okutmalar bölümü kimliğiyle tutar: açık ve kapanmış
  sayımlarda, Ürün bul'da ve Stok özeti'nde yeni ad görünür, işlem geçmişi eski ve yeni adı yazar.
  Sayım sürerken ve telefonda okutma beklerken de değişebilir.
- **Kim:** sıradaki bölümü sayan herkes ekler (`stok.say`); ad değiştirme ve arşiv yetkilidedir (`stok.onay`).

**Bilinen sınır:** bu sürümden önce açılıp adı değişmiş numaralı bölümün eski numarası kayıtlı değildir; o numara yeniden önerilebilir.

Testler: `tests/bolum-numarasi.test.ts`, `tests/bolum-secimi-db.test.ts` (kabul denemesi iç depoda ve Mağaza'da: 5 ve 4 toplam 9, yeniden 3 ile 8; iki telefon,
ad değişince eşleşme, eski sayımla çakışma), `tests/mal-kabul-bolum-secimi.test.ts`, `tests/bolum-adi.test.ts` ve veritabanında `tests/magaza-bolumu-db.test.ts`, `tests/yeni-bolum-ekran.test.ts`, `tests/sayim-ac-formu.test.ts`, `tests/bolum-sayimi-okutma-ekrani.test.ts`,
`tests/magaza-bolum-sayimi-db.test.ts` (iki telefonun yalnız I'da ayrılan adları).

### Mağazanın saati (28 Aralık 2026)

Mağaza sayfalarındaki her gün ve saat şubenin saat dilimiyle yazılır, sunucununkiyle değil: canlı sunucu UTC'de çalışır, gece yarısından
sonraki sayım bir önceki günün tarihiyle görünürdü. Dilim ülkeden gelir (`saatDilimiOf`), sayfa onu `DilKoku saatDilimi` ile verir,
ekranlar `useSaatDilimi()` ile okur; `Zaman` bileşeni ve `anMetni` bu dilimle yazar. `tests/magaza-saati.test.ts` dilimi vermeyen sayfayı ve
dilimsiz biçimlenen anı bulur.

### Mağaza'nın bölümleri (27 Aralık 2026)

**Sahibe kısa özet.** Satış alanı da koridor, vitrin, kasa arkası diye bölümlere ayrılır ve parça parça sayılır; İç depolar kapalıyken de.
**İki tam sayım toplanmaz, sonuncusu geçerlidir; bölüm bölüm saymak için Bölüm sayımı.** Ayrı ayrı yapılmış eski tam sayımlar
sonradan toplanabilir (aşağıda, Önceki sayımları toplama). Mağazanın toplamı bölümlerin toplamıdır: son
sayımdan bu yana satılan, iade edilen ve gelen mal hesaba katılır. Satış hangi bölümden olduğunu söylemez; ekran bunu olduğu gibi yazar.

**Model.** Mağaza'nın bölümü `magaza_depo_bolumleri`'nde `depo_id`'si boş satırdır (göç `drizzle/0163_magaza_bolumleri.sql`: sütunun boş bırakılabilmesi,
şubede tekil ad dizini, bölüm sayımının depo şartının kalkması; hiçbir satır yazılmaz). Kilidi `pg_advisory_xact_lock(4604, …)` (`src/server/perakende/yer.ts`),
deponun satır kilidinin sırasında alınır.

**Defterin anlamı başkadır.** Depoda bölüm defterinin toplamı bölümde **şu an** duran adettir; Mağaza'da **son sayımda bulunan** adettir:

| Mağaza'da olan | Bölüm defteri | Ekranda |
| --- | --- | --- |
| Satış, stok çıkışı, depoya transfer | yazmaz | "Sayımdan sonra 3 adet çıktı, hangi bölümden olduğu bilinmiyor"; ürün tek bölümdeyse "Kasa arkası: 3 (sayımda 5, sonra 2 adet çıktı)" |
| İade, mal kabul, depodan transfer | yazmaz | "4 adet henüz bir bölümde sayılmadı" |
| Bölüm sayımı | yalnız sayılan bölümler, sayıldıkları andaki adetle | bölümler |
| Bölüm seçilerek yapılan tam ya da kategori sayımı | bütün bölümler okutulanla değişir, okutulmayan 0 olur | bölümler |
| Bölümsüz tam ya da kategori sayımı | değişmez; eksik, ürün tek bölümdeyse oradan düşer | bölümler ve fark |
| Bölüm arşivlendi | bölümün adedi düşülür | "henüz bir bölümde sayılmadı" |

Mağaza'nın miktarı ile bölümlerin toplamı arasındaki fark hiç saklanmaz ve Mağaza'da "Bölümsüz" diye yazılmaz. Mal kabulde ve çıkışta Mağaza için
bölüm sorulmaz; Mağaza'nın bölümleri arasında taşıma yoktur, yeniden sayılır.

**Hesap** (`src/lib/perakende/yer-toplami.ts`, saf; girdiler satırın `bolum_hesabi`'nda `yer`). Kasanın toplamı ile bölümlerin son sayımları
arasındaki her hareket "açık" durur: gelen mal artı, çıkan mal eksi. Bir bölüm yeniden sayılınca o bölümün farkını önce açık hareketler karşılar:

- 5 havlu sayıldı, 2'si satıldı, yeniden sayımda 3 çıktı: fark satışla açıklanır, toplam değişmez, soru sorulmaz.
- 5 havlu sayıldı, satış yok, yeniden sayımda 3 çıktı: 2'si açıklanmaz, onaylayana sorulur.
- Kasa arkası 5, vitrin 4 sayıldı: toplam 9. Vitrin yeniden sayılıp 6 çıkarsa toplam 11.

Belirsizlikte toplamın azı yazılır: her satış bir kez düşülür. Sayım sürerken birden çok bölümde aranan ürün satıldıysa bulunamayanı o satış
olabilir: sorulmaz ve düşülmez, satış kasadan gelince kapanır. Depoların hesabı (`bolum-sayimi.ts`) değişmedi.

- **Bölümsüz tam ya da kategori sayımından sonra** bölümlerin eski adedi yalnız üst sınırdır (`eski`): o sayım aradaki satışı ve malı tek rakamda
  birleştirmiştir. Böyle bir bölüm eksik çıkarsa eksik sessizce düşülmez, onaylayana sorulur.
- **Arşivlenen bölümün malı** o andan sonra hiçbir bölümde değildir, toplamda durur; sonra başka bölümde bulununca toplam artmaz.

**Onay** (`stok.onay`) deponunkiyle aynı ekrandır, sözleri Mağaza'nındır (`magaza-bolum-sayimi-metin.ts`). Satışların açıklamadığı eksik için "Eksik
say", "Başka yerde olabilir, toplam değişmesin" ya da "Bu bölümün eski adedi kalsın"; hiçbiri hazır seçili değildir. Bütün bölümler sayıldıysa hiçbir
bölümde bulunmayan mal ayrıca sorulur.

**Ekranlar.** `/panel/magaza/bolumler` (`stok.onay`): bölümler, son sayımın günü, ürün ve adet, ad değiştirme, "Bu bölümü say", arşiv; altta bölümü
bilinmeyen çıkış ve henüz sayılmayan mal. Stok menüsündedir (aşağıda "Depo görünümü"); Sayım listesindeki **Bölümler** düğmesinden (mağazanın bölümü
olunca çıkar) ve sayım açarken **Bölümleri düzenle** ile de açılır. Stok özeti'nde yer Mağaza iken ya da İç depolar kapalıyken Bölüm süzgeci, Ürün bul'da ve ürünün sayfasında dağılım vardır.

**Yakın tarihli tam sayım.** Bir yer son 14 günde tam sayıldıysa yeni **tam** sayım açılırken onun yerine geçeceği ve toplanmayacağı tek cümleyle
yazar, bölüm sayımına geçiş önerilir. Engel değildir; kategori ve bölüm sayımında görünmez.

**Bilinen sınırlar:**

- Artık hiçbir bölümde durmayan ürünün kalan ya da eksiye düşmüş stoğu, bölümler ayrı ayrı sayılarak 0 olmaz: bütün bölümler tek sayımda sayılınca ya da
  tam sayımın onayında "Sıfırla" denince olur (Yardım'da da yazar).
- Müşteri iadesi ile satış iki sayımın arasında tek rakam görünür: biri öbürünü götürürse iade edilen malın yeni bölümünde fazla çıkabilir.
- Kasanın bildirimi eskiyse satış da eskidir: adetler "Son: …" tarihindekidir.
- Ürün iki bölümdeyse ve satıldıysa hangi bölümün azaldığı o bölümler yeniden sayılana dek bilinmez. Mağaza'nın toplamı doğrudur.
- Çevrimdışı telefonda bekleyen okutma eski adla geldiyse ve bölümün adı bu arada değiştiyse: numaralı bölümde ("4. bölüm") adet yine o bölüme yazılır; elle
  verilmiş özel adda (Koridor 1) eski adla yeni bir bölüm açılabilir, arşivleyin.

**Önceki sürüme dönüş:** Mağaza'nın bölüm sayımı açıkken ya da onaylanıp kasada uygulanmamışken panel bu sürümden öncesine döndürülmez: eski sürüm onu kategori
sayımı sanır ve bir bölümün adedini bütün mağazanın sayabilir. Önce sayımı bitirip kasada uygulatın ya da iptal edin. Uygulanmış sayımlar, bölüm adları ve defter
yerinde kalır; eski sürüm Mağaza'nın bölümlerini göstermez. Göç geri alınmaz.

Kod: `src/lib/perakende/{yer-toplami,magaza-bolumleri,sayim-acma}.ts`, `src/server/perakende/{yer,yer-toplami,yer-bolumleri}.ts`, sayfa
`src/app/panel/magaza/bolumler/page.tsx`. Testler: `tests/yer-toplami.test.ts` (tarifteki örnekler; tohumlu rastgele mağazalar), `tests/magaza-bolumleri.test.ts`,
`tests/magaza-bolum-sayimi-db.test.ts` (kasanın gerçek kuralıyla açılıştan uygulamaya), `tests/magaza-bolumleri-goc-db.test.ts`; tarayıcıda
`scripts/magaza-bolumleri-e2e.ts` (İç depolar kapalı mağaza, bölümü olmayan iç depo ve oraya mal kabul; 320, 390 ve 1280 piksel, iki dil, açık ve koyu).

### Depo görünümü: tek Bölümler ekranı (31 Aralık 2026)

**Sahibe kısa özet.** Mağazanın bölümleri ile depoların bölümleri iki ayrı ekrandaydı; artık Stok menüsünde tek **Bölümler** ekranı var. Üstten yer seçilir
(Mağaza ve depolar, yanında bölüm sayısı), altında o yerin üç boyutlu görünümü durur: her bölüm bir raf, raftaki koliler adedi. Rafa ya da adına
dokununca bölüm seçilir; yanında (telefonda altında) son sayımı, adedi, sayma, taşıma, ad değiştirme, arşivleme ve "İçindeki ürünler" açılır.

- **Adres:** `/panel/magaza/bolumler`, depo için `?yer=<depo>`, seçili açmak için `&bolum=<bölüm>` (`yok`: bölümü olmayan mal). Seçim adrese yazılır ve adresten okunur: sayfa
  yenilenince ve geri dönünce durur, menüden gelince seçim yoktur. Eski `/panel/magaza/depolar/<depo>` buraya yönlenir (`next.config.ts`). Depolar ekranı depoların kendisi için kalır (ad, kod, arşiv); "Bölümler
  (n)" bağlantısı bu ekranı o depoyla açar. Ekran menüde olduğu için geri bağlantısı yoktur.
- **Kapı:** `stok.onay`. Mağaza'nın bölümleri İç depolar özelliği istemez; depo ister. Arşivdeki depo yalnız kendisi açıkken üst sırada görünür.
- **Koliler:** en dolu bölüm tam doludur (12 koli), ötekiler ona göre; malı olan bölümde en az bir koli durur, stoksuz bölümün rafı boştur. Yerdeki palet bölümü
  olmayan maldır: depoda Bölümsüz, Mağaza'da henüz bir bölümde sayılmayan. Paletin yığını rafların ölçüsünü değiştirmez.
- **Yer:** raflar adlarının sırasıyla kendiliğinden dizilir; mağazadaki gerçek yeri göstermez ve bir yere kaydedilmez (göç yok).
- **Kullanım:** yana sürükleyince döner, dikey kaydırma sayfanındır; düğmelerle döner, seçili rafa yakınlaşır, başa alınır. Klavyede Tab görünüme bir kez girer,
  ok tuşları raflar arasında gezer (yakınken görünüm odağın arkasından gider), Enter seçer. Adlar üst üste binmez: 16 rafa dek sığmayan ad yukarı kaldırılır,
  fazlasında yakınlaşınca görünür; tamamı her zaman alttaki listededir. İki parmakla yakınlaştırma sayfanındır. Hareketi azalt açıksa geçişler anidir.
- **Liste:** altta eskisi gibi durur; ada dokununca bölüm yukarıda açılır, listede yeri "Yukarıda açık" yazar.

Kod: hesap `src/lib/perakende/depo-maketi.ts` (saf: yerleşim, kamera, çizim sırası, etiketler), metinler `depo-maketi-metin.ts`, çizim
`src/components/magaza/depo-maketi.tsx` (SVG; üç boyut kütüphanesi yok), ekran `depo-bolumleri.tsx`, yerler `bolumYerleri` (`yer-bolumleri.ts`). 36 bölümden sonra
koliler, 80'den sonra raflar sadeleşir. Testler: `tests/depo-maketi.test.ts`, `tests/depo-maketi-ekran.test.ts`.

### Önceki sayımları toplama (27 Aralık 2026)

**Sahibe kısa özet.** Mağazayı ayrı ayrı tam sayımlarla parça parça saydıysanız kasa yalnız sonuncusunu bilir: havlu #4'te 5, #5'te 4 çıktıysa
stok 4 görünür. Sayım listesindeki **Sayımları topla** her eski sayımı bir bölüm yapar ("1. bölüm" 5, "2. bölüm" 4) ve stoğu toplama, 9'a getirir. Eski
sayımlar olduğu gibi durur (toplanana dek numaraları yeni sayımlarda önerilmez), ad sonra da değişir, aynı sayımları ikinci kez toplamak hiçbir şey eklemez. Kendiliğinden hiçbir şey olmaz.

**Ekran** `/panel/magaza/sayim/topla?yer=magaza|<depo>` (`stok.onay`): tek sayfa, tek basış. Düğmesi bir yerde en az iki toplanabilir sayım olunca sayım
listesinde çıkar. Üstte sayımlar ve bölümleri, gerekiyorsa sorular, altta önizleme ve **Stoğu topla**.
Yerler hiç karışmaz: her yerin kendi listesi vardır.

**Bölüm seçimi** (28 Aralık 2026). Bölüm yazılmaz, sayımdaki listeden seçilir (`bolum-secici.tsx`):

- **Numara hazır gelir:** eskiden yeniye "1. bölüm", "2. bölüm"; daha önce toplanmış sayımda onun bölümü. Listede yerin kayıtlı bölümleri, hazır gelen
  numaralar ve tek düğmede sıradaki numara ("Yeni bölüm ekle: 4. bölüm") durur; bir sayımın aldığı bölümün altında o sayım yazar ("Sayım #4").
  Kendi adı olan bölüm (Vitrin) Bölümler sayfasında açılır, sonra bu listede çıkar. Raf notları burada önerilmez.
- **İki sayıma aynı bölüm, aynı yer iki kez sayıldı demektir:** toplanmaz, yenisi geçerlidir ve bu iki sayımın altında yazar. "Aynı yer iki kez mi
  sayıldı?" sorusuna "aynı yer" denince de böyle yazar; eskisinin düğmesi kapanır, bölüm yenisinden seçilir.
- **Bölüm sayımında sayılmış bölümü eski sayıma seçmek de aynı yerdir:** listede bölümün altında o sayım da yazar ("Sayım #8"); seçilince yeni olanın
  geçerli olduğu yazar, eskisinin adedi toplanmaz.
- **Ekran açıkken başka yer için açılan numara o yerindir:** yeni bölüm diye seçilen "3. bölüm"ü bu arada başkası açıp saydıysa sayım sıradaki numarayı
  alır ve bu altında yazar; yoksa birinin adedi öbürünün yerine geçerdi. Liste kendiliğinden yenilenir.
- **Adı değişmiş bölümün numarası yeni bölüm açmaz:** "1. bölüm" Vitrin olduysa hazır gelen "1. bölüm" Vitrin'dir ("Section 1" de). Kayıtlı bölüm
  kimliğiyle gider: ekran açıkken adı değişse de o bölümdür. Başka yerin bölümü reddedilir.
- **Okutma bir şey yazmaz ve seçmez:** hata sesi çalar.

| Sayım | Seçilir mi |
| --- | --- |
| Uygulanmış tam ve açılış sayımı | Evet; son 60 gündekiler işaretli gelir. Önceki toplama varsa onun seçimleri gelir |
| Kategori sayımı | Evet, işaretsiz gelir; yalnız kapsamındaki ürüne "burada yok" der |
| Kasa yanıtladıktan sonra iptal edilmiş ya da geri çekilmiş sayım | Evet, işaretsiz gelir: stoğa hiç yazılmamıştır |
| Deneme sayımı, kasa yanıtlamadan kapanan sayım | Hayır: o anki gerçek stok bilinmez |
| Bölüm sayımı, bölümleriyle sayılmış tam sayım, önceki toplama | Hayır: bölümleri zaten kayıtlı |
| Süren, kasada bekleyen, onay bekleyen, onaylanıp uygulanmamış sayım | Kasa uygulayınca |

**Hesap** (`src/lib/perakende/sayim-topla.ts` olayları kurar, `yer-toplami.ts` › `toplamaHesabi` hesaplar; ikisi de saf). Her sayımın satırında o an kasanın
beklediği adet (`beklenen`) ve kasanın yaptığı düzeltme durur. Bir sayımın bulduğu ile sonrakinin beklediği arasındaki fark arada satılan ve gelen maldır;
sayımların kendi düzeltmeleri birbirini götürür. Sonuç, kasanın elindekine eklenecek farktır (`D`): bugünkü stok hesaba girmez, bu yüzden sayımdan sonraki
satışlar ne kaybolur ne iki kez düşülür. Seçilen sayımın okutulmayan ürünü o bölümde 0'dır; hiçbir seçilen sayımda bulunmayan ürünün stoğu değişmez.

**Kesin olmayan rakam gizlenmez.** Birden çok bölümde sayılan ürün arada satıldıysa satışın hangi bölümden olduğu bilinmez. **Varsayılan az olandır:** aradaki
her satış bir kez düşülür, arada gelen mal sonraki sayımda sayılmış kabul edilir. Böyle ürünler nedeniyle, en az ve en çok rakamıyla listelenir: birden çok
bölümde bulunanlar açık, tek bölümde bulunanlar kapalı durur. Sayılırken satılan, satılmış olabilecek ya da taşınan ürünün aralığı hesaplanamaz: kendi grubunda, yazılacak
rakamla ve "birkaç adet şaşabilir" uyarısıyla durur. Sayım sürerken malı gelen ya da çıkan ürün de öyledir: malın sayılıp sayılmadığı bilinmediği
için "en çok" yazılmaz. O bölümü yeniden saymak rakamı düzeltir. Belgesi olmayan hareketi (kaybolan, bölümden bölüme
taşınan, belgesi sonra girilen mal) ve iki sayım arasında aynı ürünün hem satılıp hem iade edildiğini hesap göremez; ekran bunu yazar.

**Sorular** yanıtlanmadan toplanmaz, hiçbirinin yanıtı hazır gelmez:

- **Aynı yer iki kez mi sayıldı?** İki sayımın en az 10 ortak ürünü varsa ve bu, küçüğünün beşte üçüyse. Daha az ortak üründe: en az iki ortak ürün küçüğünün dörtte
  üçüyse, ya da adetleri de aynı olup yarısıysa. Tek ortak ürün (havlu 5, sonra 4) sorulmaz. Benzeyen her çift ayrı
  sorulur; aynı yer denen sayımlar birbirine bağlanır. Eşiğin altındaki küçük tekrar sorulmaz: ekran, aynı raf iki kez sayıldıysa iki sayıma aynı bölümün seçilmesini
  söyler. "Aynı yer" denirse yenisi geçerlidir; yalnız eskisinde
  bulunan ürünün adedi kalır ve listelenir. Onayda, önizlemede sorulmamış yeni bir soru çıkmaz.
- **Düzeltme girişi:** ilk seçilen sayımdan sonra seçilen ürünlere "Düzeltme" kaynağıyla mal kabul girildiyse eksik kalan mal mı, yeni gelen mal mı.
- **Sayılmış mal sonradan girildiyse:** seçilen sayımlarda bulunup kasaya hiç yazılmamış ürün (barkodu sonradan eklenen; iptal edilen ya da geri çekilen
  sayımda bulunan; uygulanmış sayımda kasanın yazmadığı) sayımdan sonra mal kabulle ya da transferle bu yere girdiyse, giren mal sayılan malın kendisi
  olabilir. "Evet, sayılan adetlerin içinde" denirse ikinci kez eklenmez, "Hayır, sayımdan sonra geldi" denirse sayılanın üstünedir. Yanıt, belgenin soruyu
  doğuran sayımda ve sonraki sayımlarda bulunan ürünlerine geçer; yalnız daha önceki sayımda bulunan ürünün malı sonra gelmiş olabilir, ona dokunulmaz ve sorunun
  sayısına girmez. Sayımın onayında o ürüne verilmiş yanıt (§11) burada da geçerlidir, yeniden sorulmaz: "sayılanın içinde değil" denmiş sayımda
  bulunmak ürünü sorunun kapsamına sokmaz. Onayın sorusunun göstermediği ürün (o sayımda kasada olmayan, kodu sonradan tanınan, bulunmayan) başka
  ürüne verilen yanıtı almaz (0.202.0): ilk ikisi burada sorulur, bulunmayanın malı sayımdan sonra gelmiş sayılır. Bulunmayan ürün
  o sayımda kasada eksideyse malı belgesi girilmeden gelip satılmıştır: belgenin "Evet"i onu da kapsar. Kasanın, ürünün sayıldığı son sayımda da tanımadığı ürünün malı sorulmaz: ürün iki yanıtta da
  toplanmaz. Aynı belgenin toplanan, sayılmış başka ürünü varsa belge onun için sorulur ve yalnız o sayılır (yeni ürünlü teslimat).
  **Ürün ürün yanıt (0.202.0):** yanıt bütün belgenindir, ama teslimatın bir kısmı sayılmış, bir kısmı sayılmamış rafa konmuş olabilir. Belge
  yanıtlanınca altında ürünlerinin listesi açılır (kaç geldi, kaç sayıldı; geleninden az sayılan önce) ve yanıtı ayrılan ürünler işaretlenir:
  "Evet" denmiş belgede sayımdan sonra gelenler, "Hayır" denmişte sayılanın içinde olanlar. Belgenin yanıtı değişince işaretler silinir. Rakamı yalnız
  sorulan ürünün işareti değiştirir. İşaretler belgede (`cevaplar.istisna`) durur, o an sorulmayan ürününki de: sayım listeden çıkarılıp geri
  alınınca ürün belgenin yanıtına dönmez. Düzeltme girişinde de vardır.
  **Yanıt, verildiği ürünlerin ve sayımlarındır:** "mal sayılırken burada mıydı" sorusunun yanıtı hangi sayımların seçildiğine bağlıdır. Yanıtla
  birlikte o an sorulan ürünler, bulundukları sayımlar ve adetleri de saklanır (`cevaplar.sorulan`). Listeye sonradan ürün girer ya da ürünün
  bulunduğu sayımlardan biri eklenip çıkarılırsa belge ürünün adıyla yeniden sorulur, yanıtlanmadan toplanmaz; aynı yanıt verilince öbür
  ürünlerin işaretleri durur, sorusu değişenin işareti kalkar. 0.202.0'dan önce verilmiş yanıtın ürünleri bilinmediğinden belge bir kez yeniden sorulur.
  **Artışı belirsiz bölüm (0.202.0):** aynı bölüm yeniden sayıldı ve adedi arttıysa, artış "Evet" denen maldan da aradaki başka belgeli girişten de
  gelmiş olabilir. Azı yazılır, ürün "kesin değil" diye en azı ve en çoğuyla listelenir.
  **Sınır:** tek ürünün kendi adedi iki rafa bölündüyse (10'un 4'ü sayılan, 6'sı sayılmayan rafta) iki yanıt da tutmaz; o rafı yeniden sayın.
- **Seçilmeyen sayım:** ilk seçilenden sonraki uygulanmış bir sayım seçilmediyse geçerli mi (ürünleri toplanmaz) yanlış mı (yok sayılır).

**Sonradan eklenen barkod.** Sayımda ürünsüz okutulmuş barkodun ürünü sayımdan sonra kataloğa eklendiyse adedi, okutulduğu sayımın bölümüne katılır
(`bekleyenKodlar`; eşleme okutmanınkidir). Eski sayımın satırı ve okutması değişmez. Ürün o sayımda başka barkoduyla da sayılmışsa üstüne eklenir;
kasanın o sayımda beklediği adet düşülür, sayımda satırı olmayan yeni ürününki 0'dır. Kategori sayımının kapsamında olmayan eski üründe
beklenen bilinmez: "Toplanmayanlar"da durur. Kasa, tanımadığı kodun okutulduğu anı bilmediği için o ara satış olup olmadığını söyleyemez: sayım
bittiğinde katalogda olan ürün "sayılırken satılmış olabilir" grubunda, kuşkulu yazılır; sayımdan sonra eklenen ürün satılmış olamaz. Daha önce toplanmış sayımlar yeniden toplanınca yalnız yeni tanınanların farkı yazılır. Sayım
satırında kaç barkodun gireceği ve kaçının hâlâ beklediği, önizlemede toplamı ve ürün satırındaki payı yazar; metreyle satılan, kodu ortak, kategorinin
dışındaki ve aynı yerin eski sayımında kalan kod bu sayılara girmez.

**Yazılacak yer** önizlemenin en üstünde adıyla yazar ("Yazılacak yer: Mağaza"): yalnız o yerin stoğu değişir. Arada başka yere giden ya da oradan gelen
transfer hesaba bir kez katılır, öbür yerin stoğuna dokunulmaz. Sayımdan sonra tamamlanan belgeye onayda verilen yanıt (§11) toplamada da geçer:
"sayımdan önce" denen belge o sayımdan önce tamamlanmış gibi hesaplanır (gelen malda yalnız onayda sorulan ürün için, çıkan malda belgenin tamamı için). Belge geri çekildiyse ya da kasa ürünü yazmadıysa yanıtı sayılmaz.

**Girişi başka yere yapılan sayılmış mal (0.222.1).** Mağaza'da sayılıp kasaya yazılmamış ürün sonradan doğrudan depoya mal kabulle girildiyse (ya da
depoda sayılan Mağaza'ya), toplama aynı malı ikinci kez yazardı: yalnız kendi yerinin belgelerine bakıyordu. Artık o mal kabul de, yerinin adıyla
sorulur. "Evet" malın buradan oraya taşınmış gibi sayılmasıdır: burada sayılandan o kadarı düşer (sayılandan çoğu düşmez), öbür yere dokunulmaz.
"Hayır" denen belge hesaba hiç girmez. Ürün oradan buraya transfer edildiyse yalnız transfer sorulur. Sorulmadan toplanmış mağazada aynı sayımlar
yeniden toplanıp "Evet" denince fazla yazılan geri alınır. Tamamlanmamış ve kasayı bekleyen mal kabulde de öbür yer hesaba katılır.

**Tamamlanmamış mal kabul ya da transfer.** Bu yere mal getiren açık belgede, sayılıp kasaya hiç yazılmamış ürün de okutulduysa önizleme bunu yazar:
önce o belgeyi tamamlayın. Tamamlanınca yukarıdaki soru çıkar; önce toplanırsa aynı mal ikinci kez girebilir. Uyarır, engellemez.

**Geç tamamlanan çıkış.** Stok çıkışının ya da transferin malı belgeye okutulduğu an ile tamamlandığı an ("çoktan çıkmıştı" denen sayımda o sayımın
anı) arasında ürünü arayan seçili bir sayım ya da bölüm sayımı varsa mal o sayımda çoktan çıkmış olabilir. Tam sayımda "sayılanın içinde" dendiyse o sayımdan önceye
gidilmez; bölüm sayımının "Hayır"ı malın sayılmayan yerde olduğunu da söyler, sınır değildir. Ürün yeniden hesaplanır (mal tamamlandığı an, okutulduğu an ya da
aradaki bir sayımın hemen ardında çıktı); rakamlar ayrıysa azı yazılır, çoğu gösterilir, ürün kesin denmeyenler arasındadır. Belge sayımdan sonra hazırlandıysa ya da bölümler sonradan yeniden sayılıp rakam
belli olduysa kesindir.

**Onayda görünmeyen ürünün çıkışı (0.206.1).** Sayımın onayında "çoktan çıkmıştı" denen belgenin yanıtı, orada görünmeyen ürüne de
(kodu sonradan tanınan) geçer, ama onaylayan o ürünü görmedi: malı sayımdan sonra da çıkmış olabilir. İki hesap yapılır, öteki belirsiz
çıkışlar ikisinde de sınanır; azı yazılır, ürün "kesin değil" diye en çoğuyla listelenir. Elde kalanı eksiye düşüren çıkış sayımdan sonra
olamaz, önce sayılır (Köşe'de 2 bulunduysa 3'lük çıkış öncedir). Onayda görünen ürünün yanıtı kesindir. Son sayımdan sonraki satışla az
olan hesap stoğu sıfırın altına düşürürse ürün yazılmaz, "Toplanmayanlar"da kalır; bölümü yeniden saymak düzeltir.

**Hangisi olduğu bilinemeyen çıkış.** Bir ürünün iki sayımı arasında hem gelen hem çıkan mal "sayılanların dışında" denmişse çıkanın hangisinden
olduğu bilinmez: rakam kesin denmez, en azı yazılır. Kasanın o sayımda yazdığı düzeltme değişmez.

**Toplanmayanlar** nedeniyle listelenir, stokları değişmez: tanınmayan barkod, kasada olmayan ürün, metre ve kilo, barkodu başka ürünle aynı olan, stoğu
sıfırın altına düşecek ya da bugün eksi olan, okutma saati sayımların sırasına uymayan, deponun bölümüne girişle ya da taşımayla yazılmış mal (sonradan
çıkmış olsa da: bölümlere geri gelmez). Arşivdeki ürün toplanır.

**Arşivlenen bölüm** o andan sonra boştur: aynı sayımlar yeniden toplanınca o bölüm 0 yazılır, malı başka bölümde sayılmışsa iki kez eklenmez. Barkodu
arşivden sonra eklenen ürün için de böyledir. Sınır: iç deponun arşivlenip geri alınmış bölümünde arşivin anı kayıtlı değildir, o bölüm hiç
kapanmamış gibi hesaplanır.

**Bitmemiş sayım varken** önizleme çalışır, düğme çalışmaz; hiçbir sayım kendiliğinden bitirilmez, onaylanmaz, iptal edilmez. Ekran en kısa yolu yazar: sürüyorsa
bitirip onaylayın, onay bekliyorsa **Değiştirme** ile onaylayın (stok kısa süre yalnız o sayımı gösterir, toplama düzeltir). Kasa denemedeyken ve son seçilen sayımdan
önceki bir mal belgesi kasayı beklerken de toplanmaz.

**Belge.** Toplama yeni bir sayım belgesidir (`kapsam` `bolum`, `sayim_bolumleri` içinde `toplanan`, yanıtlar ve `onay`): okutması yoktur, satırları bölümlerin
toplamıdır. Doğrudan kasaya gider; kasanın yanıtı gelince önizlemede verilen onay o kişinin adıyla geçer (`toplamayiOnayla`), sonra kasa uygular. Kasa açıksa en geç 20
dakika, "Panelden belgeleri al" ile hemen. Kasada değişen bir şey yoktur. Onay şu durumlarda geçmez ve belgenin ekranı nedenini yazar: kişinin yetkisi alındıysa,
kasa denemeye geçtiyse, kasa iki kez geri çevirdiyse. Saymaya devam, baştan say ve okutma bu belgede yoktur.

- **Kasa yanıtlayana kadar bir ürün değiştiyse** (başka sayımı uygulandı, stoğu eksiye düşerdi) yalnız o ürün dışarıda kalır, gerisi yazılır; belge kaç ürünün yazılmadığını
  söyler, listede "Yazılmadı" durur. Bölümüne giren mal toplamayı durdurmaz, o bölümün adedine eklenir.
- **Yazılacak ürün kalmadıysa** belge kendiliğinden kapanır ve nedenini yazar: stok değişmez, yer yeni sayıma açıktır.
- **İptal edilen ya da geri çekilen toplama:** ekran yeniden açılınca ondaki seçimler, bölümler ve yanıtlar geri gelir, ikinci bir bölüm takımı açılmaz.
- **Arşivden geri gelen bölüm:** toplama iptal edilir ya da kendiliğinden kapanırsa, onun için arşivden çıkan bölüm ilk arşivlendiği anla arşive döner
  (`geriGelen`). O arada malı olan ya da başka belgenin kullandığı bölüm açık kalır; o yerde tamamlanmamış bir belge varsa hepsi açık kalır
  (telefonda bölüm seçilmiş olabilir). Geri çekilen toplamada bölüm açık kalır: kasa onu önceden
  uygulamış olabilir, mal o bölüme yazılır.
- **Aynı sayılan iki eski ad** ("Altı" ile "Alti" eskiden ayrı açılabiliyordu): her sayım kendi bölümünde kalır, tam yazılan ad geçerlidir.
- **Geri çekilen toplamayı kasa önceden uyguladıysa** haberi sonradan gelir. Arada yenisi yapıldıysa stok iki kez düzeltilmiş olabilir: Sayımları topla ekranı ve o belge
  bunu yazar, sayımlar yeniden toplanınca düzelir (`onay.gec`).
- **Aynı anda iki kişi, ikinci basış, eskimiş önizleme:** basınca hesap kilitlerin altında yeniden yapılır, görülenden başkaysa hiçbir şey yazılmaz.
- **12.000 satır:** stoğu değişenler önce yazılır, ekran kaç ürünün kaldığını yazar; kasa uygulayınca bir kez daha toplanır.
- **Geri alma:** kasa uygulayana dek "İptal et" ya da "Geri çek", hiçbir şey yazılmamıştır (eklenen bölümler kalır, yeniden toplanınca onlar kullanılır). Sonra geri alma düğmesi yoktur: yanlış
  sayım çıkarılıp yeniden toplanır, yalnız farkı yazılır, ya da o bölüm yeniden sayılır.
- **Stok özeti'nin "son sayım"ı** toplama değil, gerçekten sayılan gündür; bölümün son sayım günü de toplanan sayımınkidir.
- **Kaçak raporu:** eski sayımların yazdığı yalancı kayıp, toplama aynı aydaysa onunla kapanır; başka aydaysa eski ayın kaybı olduğu gibi kalır.

**Önceki sürüme dönüş:** Mağaza'nın bölüm sayımıyla aynı kural: toplama kasada uygulanmadan panel önceki sürüme döndürülmez, önce uygulatın ya da iptal edin.
Uygulanmış toplama, bölümler ve stok yerinde kalır. Göçü yoktur.

Kod: `src/lib/perakende/sayim-topla.ts`, `sayim-topla-metin.ts`, veri katmanı `src/server/perakende/sayim-topla.ts`, eylemler `src/server/actions/magaza-sayim-topla.ts`,
ekranlar `src/components/magaza/sayim-topla.tsx` ve `toplama-belgesi.tsx`. Testler: `tests/sayim-topla.test.ts`, `tests/sayim-topla-db.test.ts` (kasanın gerçek kuralıyla;
eski belgelerin bayt bayt aynı kaldığı, rastgele mağaza), `tests/sayim-topla-ekran.test.ts`; tarayıcıda `scripts/magaza-sayim-topla-e2e.ts`.
`tests/toplama-benzetimi-db.test.ts` rastgele mağaza ve depoların günlerini birkaç sabit tohumla yürütür (satış, mal, yanlış ve yinelenen sayım, iptal, geri çekme, arşiv, ikinci
toplama, bölümsüz tam sayım, sayımdan önce hazırlanıp sonra tamamlanan çıkış) ve üç sözü denetler: kesin denen rakam gerçeği tutar, doğru stok sorulmadan bozulmaz, toplama asılı kalmaz. Aynı benzetim
(`tests/helpers/toplama-benzetimi.ts`) kasanın gerçek koduyla yüzlerce tohumda elle koşuldu.

### Raf notları (26 Aralık 2026)

Sayımda yazılan raf notu ürünün son bilinen yeridir ([PERAKENDE-KATALOG.md](PERAKENDE-KATALOG.md) §9.4). Aşağıdakilerin hiçbiri okutmayı,
belgeyi, belge satırını ve stoğu değiştirmez; yazılan yer kendi tablosunda durur.

- **Transferden sonra notları taşıma** (`stok.onay`): kasada uygulanmış transferin sayfasında "Raf notlarını da taşı (N ürün)". Transferin,
  kasa uygularken kaynakta rafı bilinen ürünleri listelenir; kaynakta kasanın bildirdiği stoğu kalan ürün işaretsiz gelir ("Çıktığı yerde
  hâlâ stok var"). Taşınan raflar hedefin bilinen raflarına **eklenir** (ikinci transfer ikinci rafı ekler), en çok 10: fazlaysa en
  yenileri kalır ve listede yazar. Hedefte transfer tamamlandıktan sonra bir yer söylendiyse o kalır. Kaynakta yalnız taşınan not kalkar:
  daha sonra uygulanan sayımın notu durur. Ürün bir transferde bir kez taşınır (tekil dizin); iki kişi aynı anda bassa da. Ters yönde
  transferde de çalışır. Kasanın uygulamadığı satır listede yoktur. Depolardan biri arşivdeyse ya da İç depolar kapalıysa düğme çıkmaz.
- **Yanlış raf notunu değiştirme** (`stok.onay`): uygulanmış sayımın sayfasında. Sayımda yazılmış raflardan biri seçilir, yeri **bugün hâlâ o
  sayımdan** bilinen ürünler hepsi işaretli listelenir, doğru raf yazılır: yalnız o raf değişir, ürünün öbür rafları durur. Notu transferle
  taşınmış ürün artık bu sayımın değildir: önce burada düzeltin, sonra taşıyın. Deponun bölümü olan ad burada değişmez.
- **Sayım ekranında son raflar:** raf notu kutusunun altında en çok dört düğme: bu telefonda son kullanılanlar, sonra bu sayımın ve aynı
  yerde uygulanmış son üç sayımın rafları (yalnız ad). Dokununca kutuya yazılır, odak okutma kutusuna döner; kutuda silme düğmesi vardır.
  Okutulan raf düğmelerdeyse düğmelerin yeri değişmez. Telefonda durur, internet istemez. Bölümlü depoda kutu da düğme de yoktur.
- **Uzun ara:** ekran açılırken bu telefonun o sayımdaki son okutmasından 30 dakikadan çok geçmişse kutu boş gelir, eski raf ilk düğmedir.
  Son okutmanın anı bilinmiyorsa kutu olduğu gibi kalır.

Kod: `src/server/perakende/raf-notlari.ts` (yazan yalnız `raf-kaydi.ts` › `raflariYaz`), saf `src/lib/perakende/raf-notu.ts`, ekran
`src/components/magaza/raf-notu-listesi.tsx`, `sayim-raf-notu.tsx`, `sayim-ekrani.tsx`. Testler `tests/raf-yeri-db.test.ts`,
`tests/raf-notu-ekran.test.ts`; tarayıcı `scripts/magaza-urun-e2e.ts`.

### Bilerek dışarıda kalanlar

Şubeler arası aktarım (KP-38; özellik kimliği `transfer` ayrılmış kalır), yolda mal, depodan satış ve depoya iade, depoda
açılış sayımı, iki yerin aynı anda sayımı, kasadan transfere okutma. Kaynakta yetersiz stok engellenmez (depo eksiye
düşebilir). İki kasalı mağazada depolar da tek kasanın defterindedir.

## 17. Mağazanın Yardım'ı (22 Aralık 2026)

`/panel/yardim` (yönetici) mağaza seçiliyken, `/panel/yardim/personel` okuyanın şubesi mağazayken kafenin adımları ve soruları
yerine mağazanınkini çizer. Kafede, "Tümü"de ve online kanalında iki sayfa da eskisiyle aynı.

| Kim | Ne görür |
| --- | --- |
| Personel | Mağazanın günü (açılış, okutma, gelen ve çıkan ürün, kasada gün sonu, çıkmadan önce) ve soruları: kasada, barkod okutmak, sayım, mal kabul ve stok çıkışı, günlük işler |
| Müdür | Aynısı ve yetkilinin işleri: sayım onayı, açılış sayımı, dosyadan yükleme, stok çıkışını tamamlama, stok özeti, depolar, ürünler, toplu fiyat, etiket basmak (şubede özelliği açıksa), KDV, içe aktarma. Vardiyada personelin sorusu yerine planı yazmak |
| Şubelerle sınırlı yönetici | Müdürünki ve yöneticininki: kaçak raporu, mağazanın kontrol listesi, hesap açma. "Tümü"de şubelerinin hepsi mağazaysa ilk mağazasınınki |
| Yönetici | `/panel/yardim`'da hepsi, altında işletme genelinin mağazada da geçerli soruları (Türkçe) ve mağazanın ekran listesi. `/personel`'de personelin gördüğü |

- **Metin** `src/lib/perakende/yardim-metin.ts`: Türkçe ve İngilizce, aynı anahtarlarla; dil kişinin seçimi, seçmemişse şubenin
  `locale`'i ([DIL.md](DIL.md)). Menüdeki adlar menünün dilinde yazılır; menüsü İngilizce olan kişiye "menü adları" sorusu
  çıkmaz. Hangi sorunun
  kime, hangi ekran, özellik ve ülke için çıktığı aynı dosyada (`YARDIM_GRUPLARI`). Yeni bir mağaza ekranı gelince sorusu ve
  `ekranAdi` satırı buraya eklenir (İngilizce adı olmayan menü ekranı testi düşürür).
- **Yazım:** `**ad**` ekrandaki düğme ya da alan, `{yol:/panel/…}` okuyanın kendi menüsündeki yol. Koyu her ad mağaza
  ekranlarının metninde, kasanın sözlüğünde ya da panelin Türkçe ekranında aynen geçmelidir: ekranın adı değişip Yardım'daki
  kalırsa `tests/yardim-magaza.test.ts` düşer. Kasanın adları başka depodadır, testteki liste elle güncellenir. Yazısı
  görünmeyen düğme simgesiyle söylenir ("klavye simgesine (**Klavyeyle yaz**) dokunun"); aynı test bunu da arar.
- **Kapalı olan anlatılmaz:** soru ve bağlantı menünün süzgecinden geçer (`magazadaAcik`: rol, özellik, iş türü, para birimi,
  yöneticinin kapsamı). İç depolar kapalıysa depo ve transfer, stok kapalıysa bütün stok soruları çıkmaz.
- **Ekranı role göre başka çizilen iş** (vardiya) iki soruya ayrılır: personelinki `kime: "personel"`, müdüre ve yöneticiye çıkmaz.
- **Kafenin Yardım'ı sabittir:** iki sayfanın kafedeki ve "Tümü"deki içeriği (şube kütüğü okunamadığında da)
  `tests/fixtures/yardim-kafe.golden.json`'daki kayıtla karşılaştırılır. Kafenin Yardım'ı ya da menüsü bilerek değişince kayıt
  yenilenir (`tests/helpers/yardim-sabit.ts`).
- **Personele** alış maliyeti, stoğun değeri, beklenen miktar ve sayım farkı anlatılmaz.
- Türkiye mağazasında kasa raporunun soruları (yazarkasa, geç rapor, istekler) ve müdürün kartı mağazanın metninin altında durur,
  mağazanın sözcüğüyle: "kafe" yerine "mağaza", zayi, reçete ve karaoke isteği yok (`personel/magaza-kasa.tsx`). Kafenin
  metnine yeni bir kafe işi yazılırsa test mağazanın karşılığını ister.
- Sayılar koddan gelir (dosya sınırları, az kalan eşiği, günün döndüğü saat). Çizim `src/app/panel/yardim/magaza-yardim.tsx`.
