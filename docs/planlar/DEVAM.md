# Devam notu (26 Kasım 2026 akşamı)

> **Güncel durum, sıra ve devam istemi:** [KALANLAR.md](../../KALANLAR.md) (1 Aralık 2026). Kullanıcı "kalanlardan devam et"
> derse oradan başlanır; bu not tarihçe ve paketlerin ayrıntısı için kalır.

Bu oturum (session_01Qdyb35Fked3nYaVSW3owcj) kullanım limitine yaklaştığı için kalan işleri, önerileri ve sırayı burada
bırakıyor. Bütün dallar GitHub'da. Bugün main'e girenler: #151 (Z raporu e-postası, ucuz modelle okuma, faturanın şubesi,
Tuzla kasa, bildirim/güvenlik, yedek/kota, mutabakat; #120 dahil), #153 (raporlar, stok/asistan, muhasebe, personel,
Paraşüt güvenliği ve CSP, tarayıcı çekirdeği), #160 (belge tarayıcı: ekran, canlı vizör, kalite / yön / uzun fiş),
#161 (bu not). Başka oturumlardan: #149, #150, #154–#159.

## ST1-6 dilim 2b (5 Aralık 2026): günlük işte kesinleşme, Dönemi mühürle, mühürlü dönemin notu (dal st1-6-2b)

Sürüm 0.51.0, göç yok. Günlük iş: `src/server/stok-defteri-gunluk.ts` `runLedgerDailyStep` (açık dönemi olan şubeler kimlik
sırasıyla, ucuz ön bakış `ledgerWorkByDate`; `finalizeLedgerOpening`, sonra `sealLedgerPeriod` `otomatik`, koşu başına şube başına
en çok bir mühür (birikmiş dönem sonraki koşuda); `bekliyor` türleri `SealWait`: `gecici` not, `engel` adım hatası; şube başına `try`), `/api/cron/gunluk` Paraşüt'ten sonra bir kez başlatır (son başlama
jobStart + 40 sn). İş sağlığı: `stokDefteriStep`, `StepResult.note` (`dailyOutcome` notları iletiye ekler, Günlük işler tamam
biten işin iletisini gösterir). Ekran: `LedgerView.seal`, Eldeki stok'ta `SealCard` + `SealLedgerButton` (yalnız yönetici; tek
şube; `periodId` ve `closingMonth` zorunlu, sunucu ağır hesaptan önce karşılaştırır, kilidin içinde dönemin açık kaldığına bakar; engel
varsa basılamaz; mühür durumu yalnız `{ seal: true }` ile), saf `sealConfirmText`, `sealStateText`, `sealButtonIssue`, `lastSealedNote`,
`LEDGER_AUTO_SEALER`. Asistan rehberi düğmeyi anlatır, `sealStockLedger` "haric" kalır. Testler:
`tests/stok-defteri-muhur-gunluk-db.test.ts`, `tests/stok-defteri-muhur-dugme.test.ts`. Birleştirme koşulu: kasanın `donem`
metni (kasa 0.33.2) iki şubede kurulu ve bağımsız inceleme. Sonrakiler: 6-3 (yeniden mühürle), 6-4, 6-5.

## ST1-6 dördüncü ön koşul (5 Aralık 2026): transfer değerleme farkı (dal st1-6-transfer-farki)

Sürüm artmaz (canlıda mühürlü dönem yok), göç yok; dilim 2b'nin düğmesi ve günlük işi ayrı PR. Gönderen alıcıdan sonra
mühürlenirken `loadSealedTransferIns` alıcının saklı girişlerini okur, `sealLedger` `transferPins` / `pinTransferOuts` çıkışı o
değere sabitler; fark aynı türde (`transfer_cikis`), miktarsız, `transfer-farki:giris:<kimlik>` kaynaklı satır, özette `transferDiff`
(sürüm 2; türler ve özdeşlikler aynen; fark eksi ya da artı). Kesim seçimi YOK (bağımsız inceleme kaldırdı): alıcının mührü açık
gönderenin yürüyüşünü her zaman kendi kesimiyle okur, ana daldaki gibi. Fark satırı: zincir, iki mühür arasında gönderenin dönemine
geç kayıt, gönderenin dönemi daha uzun ya da sayımı sonradan silindi, tahmini fiyatla dondurulan giriş. Miktarı tutmayan eş
sabitlenmez, mühür `unpinnedTransferPeers` ile `console.warn` yazar. Fark satırının adı `moveSourceText`'te "Transfer değerleme
farkı". Mühür karşı şubelerin kilitlerini kimlik sırasıyla alır, kilidin içinde `transferCounterparts` damgasına bakar. Testler:
`tests/stok-defteri-muhur-transfer-db.test.ts` (E1, E4, E5), `tests/stok-defteri-muhur-transfer-farki-db.test.ts` (S1 geç fatura,
S2 geç mal girişi ve düzeltme, S3 eşzamanlı mühür, S4 sayım sonradan silinir, S5 artı fark), `tests/stok-defteri-muhur-transfer-farki.test.ts`
(saf, uyarı, okunur ad, 400 senaryoluk tarama). Sonrakilere: 2b'nin günlük işi okunamayan transferin `bekliyor`'unu döngüde
denemez; 6-4/6-5 "Transfer (giden)" = `kinds.transfer_cikis − transferDiff`, fark ayrı; 6-3: "Yeniden mühürle" alıcının saklı
girişini değiştirirse gönderenin sabitlediği değer eskide kalır (açık soru). Plan §9.3 ve §18 madde 4.

## ST1-6 dilim 2a (5 Aralık 2026): dilim 2'nin üç ön koşulu, dördüncüsünün kararı (dal st1-6-2a)

Sürüm artmaz (canlıda mühürlü dönem yok, görünen bir şey değişmez), göç yok. Dilim 2'nin günlük iş adımı ve "Dönemi mühürle" düğmesi
bu birleşince ayrı PR. (1) Gelen transferin maliyeti: okuyucu (`loadLedger`) önce gönderenin mühürde saklanan çıkışını
(`loadSealedTransferOuts`; şube + malzeme + gün dizininden), yoksa güncel döneminin yürüyüşünü okur; mühürde (`through`) o
yürüyüş alıcının kesimine kadar, `transferCosts: false` iç görünüm de gönderenin gelen transferini saklı kayıttan okur; kesimsiz
canlı okuma değişmedi. `unreadableSourceTransfers` mühürlü günü artık engellemez, yalnız durdurulup yeniden başlatılan gönderende
(ve saklı kayıtta olmayan izlenen malzemede) bekletir. (2) Mühürlü döneme yazım: tek tanım `sealedPeriodOn` / `sealedWriteCheck`;
`writeStockEntries`, `writeStockTransfer` (iki şube) ve `voidStockEntry` önce bir kez, sonra yazımla aynı işlemde şubenin defter
kilidinin içinde (`lockLedgerBranches`, kimlik sırası) denetler; ret iletisi o dönemin sayımının o günkü hareketi zaten
içerdiğini, yeniden girilmemesini söyler (iki yön tek metin; transferde mühürlü şube ve öbür şubede mal girişi ya da eksi
düzeltme: `sealedTransferIssue`); kasa ucu yeni kayda 400 `field: "donem"` (kasanın `stokYaniti`si her 400'ü kalıcı ret sayar),
mühürden önce kabul edilenin tekrarına 200 `tekrar: true`. Mühür hesaptan önce ve kilidin içinde `ledgerEntriesStamp`'e bakar.
(3) `staffSealedCountIssue`: sayım, ek kalemler, listeye ekleme (çekirdekte, `createCountItem`: reçete önerisinin Yeni
malzemesi de); sayfa `sealedCountMonths`. Test: `tests/stok-defteri-muhur-yazim.test.ts`, `tests/stok-defteri-muhur-yazim-db.test.ts`,
`tests/stok-defteri-muhur-transfer-db.test.ts`. Kalan: **dördüncü ön koşul** (plan §18: alıcı gönderenden önce mühürlenince
transferin değeri, kapanış ayları farklı şubeler dahil, test E4; "transfer değerleme farkı" satırı; yapıldı, yukarıda) ve kasanın `donem` metni
(plan §18 madde 5) dilim 2b'den önce; sayım yazımının mühürle yarışı ve yöneticinin
mühürden sonraki sayım değişikliği dilim 6-3'te.

## ST1-6 dilim 1 (5 Aralık 2026): sayımın kesinleşmesi ve dönem mührü (dal st1-6-muhur, PR #373)

Sürüm artmaz (kullanıcıya görünen bir şey yok), göç yok. Saf `muhur.ts` (kesinleşme, kapanış sayımı, sayım farkı, özet, yeni açılış),
sunucu `stok-defteri-muhur.ts` (`sealLedgerPeriod`, `finalizeLedgerOpening`, `loadSealedPeriod`), eylem `sealStockLedger` (düğmesiz).
Bağımsız inceleme düzeltmeleri: (1) özetin türleri ve saklanan hareket satırları farksız yürüyüşten, tek `sayim_farki` satırı = özetteki
fark (kapanış − beklenen); eksiyle kapanan kalemde yeniden değerleme iki kez sayılıyordu; kimlik testi saf ve veritabanı yolunda. (2) Gönderen
şubenin o günü mühürlü olan gelen transfer varken mühür `bekliyor` (maliyet bugün gönderen şubenin açık döneminden okunuyor). (3) Açılış
hesaptan sonra kilitten önce dondurulduysa yazmaz. (4) Mühür sonrası şube adı / işlem geçmişi hatası kullanıcıya dönmez. (5) `through`
sınırının okuyucularda kestiği Ocak hareketleriyle kanıtlandı. "Yeniden sayılmalı" kararı bugünkü birimle kaldı (birim geçmişi yok; plan
dilim 1 notu (9)). Dilim 2'nin düğmesi ve kendiliğinden mührü plan §18'deki üç şart olmadan yayına çıkmaz.

## A12 + L6 kalanı: asistan bilgisinin kalıntıları ve CI'da tazelik (4 Aralık 2026; dal a12-asistan-bilgi, 0.49.3)

**A12.** `src/lib/assistant/knowledge-data.ts` (üretilen asistan bilgisi) ~216 satırda kod alıntısı düşünce kalan kırıntı taşıyordu: "( )",
"(,; ,)", ",,", "ile değişir;,;", yalnız etiketi kalan "sözleşme, sitedeki belge", "'ından" gibi öksüz ekler, düşmeyen `docs/…md` yolları ve
`POST /api/…` adresleri. Neden: `plainDoc` kodu satır satır siliyor, ayraç ve virgül paragraf birleşince bölünüyor, temizlik yalnız boş ayraca bakıyordu.
Çözüm (`src/lib/assistant/knowledge-build.ts`): düşen parçanın yerine geçici işaret (DROP, `\uE000`) konur; paragraf birleştikten sonra
`devDetail` (dosya, belge yolu, uç adresi) ve `tidyDropped` çalışır: art arda düşenler tek olur; yalnız koddan ya da etiket + koddan oluşan ayraç,
düşenle başlayıp onu anlatan ayraç ("(X = bu, 25 sn)": özneyi kaybeden parça yanıltır) bütünüyle düşer; ayraç içinde kod ve gerçek metin birlikteyse
yalnız kod gider; "; etiket X" parçaları ve öksüz ekler gider; özü düşen satır (üç sözcükten az ya da düşen parça başına 5 sözcükten az: alan
listeleri, durum kodu tabloları) düşer, başlık hiç düşmez. Belgeden belgeye gönderme ("KASA-RAPORU.md › Yönetici") dosya adıyla değil
belgenin başlığıyla yazılır (`"Gün sonu kasa raporu" belgesi › Yönetici`); bilgi tabanında olmayan belge ya da dizinli yol (`docs/arsiv/…`,
`planlar/…`) düşer. **Sade ad bırakma değerlendirmesi:** işlev, alan, tablo ve ortam değişkeni adı (camelCase, snake_case, BÜYÜK_HARF) kullanıcıya
anlamlı bir sade ada çevrilemez ve teknik ad göstermeme kuralıyla çelişir; bu yüzden kod silinmeye devam eder, ama artık çevresiyle birlikte
temizlenir. Belge adı tek istisna (okunur başlığa çevrilir). İnceleme düzeltmeleri: özne kaybeden ayraçta
yalnız ilk yan cümle düşer (ayracın geri kalan bilgisi kalır); iki sözcüklü bilgi ayracı ("(İstanbul günü)") kalır; düşen kodun ardından gelen ilgeç
("ile", "olarak", "yerine"…) gider; düşen özneyle başlayan yan cümle ("…; yazılmaz") ve olumsuz yüklemli cümle parçası düşer (ekli kod nesnedir, düşürmez);
satır aşan ters tırnak ve bağlantı birleştirilir (ortam değişkeni ve `](X.md#…)` sızıntısı kapandı); kullanıcıya görünen Türkçe ileti kodu kalır;
belge başlığındaki kod düşer, yalnız sayı kalan başlık "N. adım" olur; gönderme başlığı kısaltılır (uzun bölüm 4 parça sınırını aşmasın).
Sınırı: kodun yerini tuttuğu özne ya da nesne bazı cümlelerden eksik kalabilir; bu belge yazarının işi (geliştirici ayrıntısını ayrı cümleye almak).
`knowledge-data.ts` yeniden üretildi (1099 → 1095 bölüm).
Test: `tests/asistan-bilgi-temiz.test.ts` (üretilmiş KNOWLEDGE'da kalıntı kalıpları yok, üretici davranışı örneklerle).

**L6 kalanı: "asistan bilgisi derlemede üretilsin" → CI'da tazelik denetimi (derlemede üretmek yerine).** Bulgu: tazelik denetimi zaten vardı
(`tests/panel-asistani.test.ts` "bilgi tabanı: docs/*.md'den güncel": `compileKnowledge(docs)` == `KNOWLEDGE`) ve `npm test` ile CI'da koşuyor; yalnız
geç düşüyor (uzun testlerin içinde), hata iletisi dolaylı ve `docs/TERIMLER.md`'nin tazeliği ayrıca `tests/terimler.test.ts`'e bağlı. Seçim:
CI'a "Asistan bilgisi güncel mi" adımı (`npm run asistan:bilgi` yeniden üretir, `git status --porcelain` ile `knowledge-data.ts` ve
`docs/TERIMLER.md` farkı varsa düşer; "Şema ve göç tutarlılığı"nın yanında, testlerden önce, birkaç saniye). Gerekçe: Vercel derlemesinde
üretmek (`predeploy`'a ya da `build`'e eklemek) derlemeyi kırabilir (derleme ortamında `docs/` ve `tsx` varlığı, kaynak ağacına yazma, `docs/TERIMLER.md`'nin
de yazılması) ve yayına giren bilgi commit'tekinden farklı olabilir; CI denetimi yayın yoluna dokunmaz, bayat bilgiyi PR'da yakalar. Testler yerinde kalır
(ikinci kat). Üretim derleme komutu dal bekçisiyle bağlı olduğu için değişmedi.

## Açılış saatleri: saatin tek yazanı panel (4 Aralık 2026; dal saat-tek-yazan, 0.49.2)

Site #340 sitenin Ayarlar › Saatler sekmesini salt okunur yaptı. Kartın Tuzla kaynak cümlesi (`hoursSourceText` "settings")
artık saatin buradan değiştiğini söyler; "Sitenin varsayılanına dön" kuralı `canResetToSiteDefault` (yalnız `panel`), testi
`tests/site-saatler.test.ts`. 0.42.0 notundaki "geri alabilirsiniz" Tuzla için geçmez; düzeltmesi 0.49.2 notunda.

## Muhasebeci kaldırıldı (4 Aralık 2026): dal muhasebeci-kaldir, 0.49.0, göç 0120

Sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum, o tarz şeyleri kaldır." Rol değeri (`accountant`) veritabanında ve
`users_role_ck`'de kalır; `src/lib/roles.ts` › `RETIRED_ROLES` / `isRetiredRole` / `ASSIGNABLE_ROLES` / `RETIRED_ROLE_REFUSAL`.
`isRole("accountant")` hayır (çerez geçmez), `dal.ts` satırı reddeder, `loginAction` kayıtsız e-posta gibi reddeder; hiçbir
yetenek ve ekran yok, `homeFor` `/giris`. `zRole` = `ASSIGNABLE_ROLES` (pencere hâli `zSeenRole` dört rol), `setUserActive`
eski hesabı yeniden aktif yapmaz. Göç `drizzle/0120_muhasebeci_kaldir.sql`: `active=false`, `session_version+1`, bekleyen
`user_tokens` süresi doldu; DELETE / DDL yok, tekrar çalışınca değişmez (lm_yedek_prova'da BEGIN…ROLLBACK ile denendi; yedekte
muhasebeci hesabı 0). Silinenler: `/panel/muhasebe` (RETIRED_PATHS → Ayarlar #muhasebe), `src/server/actions/muhasebe.ts`,
`src/server/notify/muhasebe-template.ts`, `src/lib/muhasebe/paket-ayar.ts`, Ayarlar'daki paket alıcıları ve "Şimdi gönder",
günlük işin `muhasebe` adımı (adı `job-health.ts`'te eski çalışmalar için kalır), alıcı listesi türü "package". Asistan:
`ASISTAN_ROLLERI` yalnız yönetici + müdür, `asistanRoluIzinli` kaldırılan rolü reddeder, belirteç şeması rolü almaz.
Testler: `tests/muhasebeci-kaldirildi.test.ts`, `tests/muhasebeci-kaldirildi-db.test.ts` (`MUHASEBECI_TEST_DATABASE_URL`);
`muhasebeci-salt-okunur` ve `muhasebeci-ekran-db` silindi. Ekranlardaki `isReadOnly` / `readOnly` dalları 0.49.4'te silindi
(dal `muhasebeci-kalinti`; yetki tablosu aynı). Kasa deposunda muhasebeci yok.

## P5-Ş1-b: bağlı ürünü başka şubeye eklerken fiyat sabitlenir (4 Aralık 2026; dal p5-s1-b, 0.50.0, göç yok)

P5-Ş1'in açık notu ("bağlı üründe Tuzla satarken eklenen şubenin kendiliğinden sabitlenmesi yapılmadı"). `setProductCustomerMenu`
site üyeliği kabul ettikten sonra (`writeSiteListed`, artık `siteMenuId` döner) `pinAddedBranch`'i çağırır (`src/server/prices/pin.ts`):
`pinsOnAdd` (ana şube değil, başka şubede satılıyor; `homeBranch` sitenin), `siteBagli`, sonra Sabitleme'nin `writeBranchRow` +
`sitePinRow` (`pinRow` + `homeAhead`; `pinBranchPrices` ile ortak) yolu (Kim `pinOnAddActor`, kayda girmez). İnceleme (K1): satır
kopyadan kurulur; `writeSiteListed` sitenin üyelik yanıtındaki şube görünümünü (`parseBranchView`: `basePriceMinor(L)`,
`priceMinor(L)`, `priceFrom`; sitenin `withBranchPrice`'ı) döndürür, `pinFreshness` kopyayla karşılaştırır: farklıysa ya da yoksa,
`homeAhead`'de ve 409 `stale`'de yazılmaz, `pullSoon`. Hata atmaz: `pinned` ya da `pinError` (`pinFailedOnAddText`, nedene göre:
`stale`, `unsure`, `unsupported`, `error`); İşlem geçmişi `pinOnAddLogText` (yol başta). Üyelik geri alınmaz (ikinci site yazımı
aynı nedenle düşerdi). Sabitleme'nin "Geri al" metni "sabitlemeden önceki hâline döndü". Test `tests/sube-ekle-sabitle.test.ts`
(saf), `urun-karti-menu-db` (sahte site sitenin görünümüyle yanıtlar; 500/ağ/uzun ret, eski site, zaman aşımı, iki tazelik, homeAhead,
409, iki boy, seçenek), `sube-uyeligi-db` ikinci POST. Açık: P5-Ş1-c (yeni ürün Tuzla + Marina birlikte).

## P5-Ş1: başka şubeye eklerken fiyat şube satırına (4 Aralık 2026; dal p5-s1-sube-fiyati, 0.48.0)

`kasa-guncelleme-kucukler`'in üstünde. #319 "P10 fiyat bağı kuralı bunu karşılıyor" demişti: bağlı üründe doğru (Tuzla satmazken
ekleme öbür şubelerin kendi fiyatını ister), ama **bağsız üründe** kural yoktu: başka şubede satılan bağsız ürünü bir şubeye eklemek
(`setSaleItemBranches`: Satıldığı şubeler, Menüde "Bu şubede satılsın", yeni boyun var olan kaleme girmesi) şubeyi tabana bağlıyordu;
GEÇİŞ Tuzla'dan sonra Tuzla'nın panel ürünleri böyle çoğalacaktı. Şimdi `pinOpenedBranches` aynı işlemde açılan şubeye `pinRow` satırı
yazar (an eklemenin anı, `source = 'panel'`, Kim `pinOnAddActor`); ilk şubeye ve kendi fiyatı olan şubeye yazmaz. Siteye istek yok,
fiyat değişmez. Eylem `pinned` döner (bildirim, işlem geçmişi). Bağlı üründe Tuzla satarken eklenen şubenin kendiliğinden
sabitlenmesi bilerek yapılmadı (siteye şube fiyatı yazımı olurdu); yolu Fiyatlar › Şube fiyatı › Sabitleme. Test
`tests/hangi-subede-db.test.ts` (P5-Ş1), sonuç biçimi `urun-karti-menu-db`.

## #358/#359 incelemesinin küçükleri (4 Aralık 2026; dal kasa-guncelleme-kucukler, 0.47.0)

main'den (0.46.0 başka oturumda). Saf `src/lib/asilpos/kasa-guncelleme.ts`: `kurulumlariEsle` (şube başına en son görülen güncel,
eşitlikte küçük kimlik; öbürleri `eski`), `islemHedefi` (listede + şubeyle eşleşmiş + güncel; değilse cümle), `sabitlenebilirSurumler`
(kasadakinden eski yok: kasa `api/_kontrol.ts` "eski sürüme bu yoldan inilmez"), `simdiGuncelleMetni().baslik`, `yenilemeli` (409, 404,
zaman aşımı), kodsuz 404 → `UC_YOK_METNI`. Eylemler `hedefKasa` ile önce Merkez'in listesini okur (yalnız `kind === "fiziksel"` şubeler,
sayfayla aynı), istemcinin `ad`/`surum`'u kalktı (günlükteki ad sunucudan). Bilinen sınır: eşleme yalnız şube koduyla; başka işletme
Merkez'de aynı kodu kullanırsa bizim şubeye eşlenir (dışarıya satışta kod öneki gerekir; ASILPOS.md). Getir: 0.28 → 0.29 (kasa #285),
karta "kasadaki değerin yerine geçer", ASILPOS.md'ye ayrı panel notu. Test `tests/kasa-guncelleme.test.ts`.

## PS2-Getir panel payı (4 Aralık 2026; dal ps2-getir-panel, 0.45.0)

#358'in (o1-kasa-guncelleme) dalından. Kasa önkoşulu kasa main'inde (`PANEL_PLATFORMLARI` ve `CLOUD_KEY_GROUPS`'ta getir; #286
kapatıldı, içerik kasa #285 ile girdi). `src/lib/asilpos/paket-servis.ts` platform listesine `getir` (iki `secret` alan, adlar kasayla
aynı; `GETIR_API_URL` bilerek yok); `PDURUM_OGESI` listeden türediği için `getir:<mod>:<sonuç>` tanınır; `kasaRaporuSatiri` Getir'i
bildirmeyen kasada sarı "almıyor olabilir". Göç yok (`pos_platform_keys.platform` serbest metin). Testler `tests/paket-servis.test.ts`,
`tests/paket-servis-db.test.ts` (bilinmeyen platform örneği artık `uber`). Canlı kasaların bağlantı özeti (`surum`) değişmez: Getir
değeri girilmedikçe platform bölümü aynı.

## O1 (4 Aralık 2026): Yönetim konsolundan kasa güncellemesi (dal o1-kasa-guncelleme, 0.44.0)

#357'nin (as1-2-toplu-vardiya) dalından; kasa ucu kasa deposunun #284 (`api/_panel-kasa.ts`). Saf `src/lib/asilpos/kasa-guncelleme.ts`
(yanıt okuma: bozuk satır atlanır; `kurulumSubesi` `sube` ile; `lisansAktif`, `geride`, metinler, hata kodları), istek
`src/server/asilpos/kasa-guncelleme.ts` (`signedRequest` + `uzaktanPanelAnahtari` + `uzaktanKoku`; 8 sn; her çağrı yeni imza: kasada
imza tek kullanımlık), eylemler `src/server/actions/kasa-guncelleme.ts` (`requireAnaAdmin("kasaGuncelleme")`, işlem geçmişi, refresh),
ekran `src/app/yonetim/(konsol)/lisans/kasa-guncelleme.tsx` + sayfada ayrı Suspense. Asıl yönetici işi `kasaGuncelleme`
(`src/lib/asil-yonetici.ts`, ROLLER.md tablosu). Test `tests/kasa-guncelleme.test.ts` (imza vektörü panelin doğrulayıcısıyla).
Canlıda yoklanmadı: liste canlı Uzaktan'dan ilk kez konsol açılınca gelir.

## AS1-2 (4 Aralık 2026): asistanın toplu vardiya kartı (dal as1-2-toplu-vardiya, 0.43.0)

#355'in (g2-guvenlik) dalından. Üç sözleşme `vardiya_hafta_yaz`, `vardiya_hafta_kopyala`, `vardiya_gun_bosalt` (op-specs, op-contract:
orta risk, şube, kartla geri alma, para etkisi). Ortak salt okur yardımcı `src/server/assistant-ops/shift-week.ts` (`weekCellsByRef`,
`batchDiff`, `closedMonthRefusal`, `partTimeMoney`: motorun `calledDaysOf({planned})` + `staffAtMonth` + `settingsAt` + `staffCost`,
`batchPlan`: en çok `SHIFT_BATCH_MAX` = 50 hücre). Önizlemeler preview.ts'te (args: kişi başına yazılacak yedi hücre, before: kartın
gördüğü hafta; `batchStale` haftayı ve kapalı ayı yeniden denetler). Uygulayıcı apply.ts `shiftBatch`: bütün kişiler TEK
`saveShiftWeekAction` çağrısı (`seen` ile; tek işlem), sonra kayıttan doğrulama; Geri al aynı yolla, arada değişen hücre varsa hiç
yazmaz. Kapalı ay preview, onay, uygulama ve Geri al'da (`assertPeriodOpen`; eylemin işlemi içinde değil: Vardiya ekranının kaydı
zaten kapalı ay kilidine bağlı değil). `vardiya_hucre_yaz` da kapalı ay ve part-time farkı aldı; kartın "bildirim gitmez" uyarısı
düzeltildi (eylem bildirim gönderiyor). Kart 20 satırdan sonrasını "N değişiklik daha" altında açar. **Bağımsız inceleme (DÜZELT) düzeltmeleri:** (1) part-time tutarı modele
gitmez (`OP_META.moneyPersonal`, op-tools `cardResult`); (2) kapalı ay `saveShiftWeek`'in işleminde (`assertMonthOpen`, haftanın
kilidinden sonra değişen günlerin ayları; Vardiya ekranını da kilitler, L7 ile tutarlı); (3) kopyalamada hesap etkin ve
`shiftCandidate` olmalı (planlanmış ama pasif hesap kopyalanmaz, kartta yazılır); (4) 50 hücre sınırında kopyalama "Geçen haftayı
kopyala"ya yönlendirir; (5) gün boşaltmanın bayatlığı o günün dolu kişi listesini de karşılaştırır (`before.gun`); (6) Geri al'ın
anlık görüntüsü ve doğrulama kaydın işleminden (`SaveWeekResult.after`). Test: `tests/asistan-islemleri-db.test.ts`
› "toplu vardiya (AS1-2)", şema `tests/asistan-islemleri.test.ts`.

## G2 (4 Aralık 2026): güvenlik turunun kod payı (dal g2-guvenlik, 0.42.1)

Salt okur denetim (xhigh): bütün API uçları ve sunucu eylemleri rol/oturum denetimli (bilerek açık olanlar: sağlık, kurulum,
giriş/parola, OAuth, CSP raporu, menü); kasa/site/Uzaktan/cron/ses/MCP imzalı, karşılaştırma sabit süreli, pencere 300 sn, anahtarsız
uç kapalı; konsol ve panel oturumu ayrı; sır sızıntısı yok. Düzeltilen: (1) `acilisBagla` bekleyen kodları iptal eder,
`redeemInstallCode` kurulumdan önce verilmiş kodu başka kasaya 410 `zaten_kurulu` ile reddeder (kurulumdan sonraki yerine geçirme
kodu çalışır); (2) Paraşüt `baglan/geri` adrese metin yazmaz (sabit `neden`, ayrıntı işlem geçmişine). Doğrulanmadı (ortam):
`ASILPOS_SITE_SECRET` ile `KARAOKE_SYNC_SECRET` aynı girilirse kasaya giden site anahtarı Paraşüt aracı ucundan belirteç alabilir
(Vercel'de ikisinin farklı olduğu sahipte denetlenmeli); `YONETIM_URL` tanımsızsa konsol panel adresinden de açılır. Testler:
`tests/guvenlik-turu.test.ts`, `tests/kasa-acilis-db.test.ts` › "kurulum kodu (G2)". Bağımsız inceleme (DÜZELT) düzeltildi: bağlanma ucu da `mesaj`
yerine `neden` + işlem geçmişi; açılışla iptal edilen kod "kurulu kasa var" der (sonunda nokta yok, kasa kendi cümlesini ekler);
`createdAt` uygulamanın saatiyle yazılır; doğrulanmamış Paraşüt açıklaması işlem geçmişine yazılmaz. **Kalan (canlı veri, sahip/ana
oturum kararı):** bu düzeltmeden ÖNCE kasası açılışla kurulmuş ve sonra yerine geçirme kodu gönderilip aynı kasa açılışla yeniden
bağlanmış şubede o kod hâlâ geçerli olabilir (`kayit.at` aynı kasada güncellenmiyor). Tek seferlik çözüm: kaydı `yol: "acilis"` ve
`durum: "kurulu"` olan şubelerin bekleyen (`used_at`, `revoked_at` boş) kurulum kodlarını iptal etmek; betik hazır, SAHİBİN
ONAYIYLA çalışır: `DATABASE_URL=… npx tsx scripts/g2-kurulum-kodu-iptal.ts` (kuru; `lm_a1_canli`'da 0 kod) → `--uygula`.
Kodlar 14 günde kendiliğinden de düşer.

## Şube açılış saatleri (4 Aralık 2026, dal sube-saatleri, 0.42.0)

Sözleşme `lafmaliyet-ekler/site-saatler-sozlesmesi.md` (site #339). Yeni: `src/lib/site-hours.ts` (saf), `src/server/site-hours.ts`
(imzalı okuma/yazım), `src/server/actions/branch-hours.ts` (`saveBranchHours`: requireAdmin, site özelliği, sunucuda denetim, işlem
geçmişi), `src/app/panel/subeler/[id]/hours-card.tsx` ve `hours-section.tsx` (Suspense). Test `tests/site-saatler.test.ts` (sahte site).
Asistan kataloğunda hariç.

## ST1-5b (4 Aralık 2026): azalan ve biten stok uyarısı (dal st1-5b-uyarilar)

#348'in (st1-4c-transfer) dalından; sürüm 0.41.1 (özellik, ama 0.42.0 başka oturuma ayrıldığı için
üçüncü hane; main 0.39.3, #342 0.40.0, #348 0.41.0 üstüne). Asgari seviye = `stock_thresholds` (Tahmini stok eşiği). Saf `uyari.ts`; okuyucu `loadLedgerView` (`alerts`,
`thresholds`); `loadStockAlert` açık dönemli şubede defterden (`amounts: false` personelde). Personel Eldeki stok'u: yalnız ad + durum.
Testler `tests/stok-defteri-uyari.test.ts`, `tests/stok-defteri-transfer-db.test.ts` (uyarı satırları).

## ST1-4c (4 Aralık 2026): transfer, elle faturaya bağlama, kip (dal st1-4c-transfer)

#343'ün (l6b-sizinti-ci) dalından; sürüm 0.41.0; göç 0119 (`stock_entries.transfer_key`, `invoice_id`, kind'a `transfer`, iki kısıt,
iki dizin; yalnız ekleme). Saf: `src/lib/stok-defteri/mal-girisi.ts` (`entryMoves` transfer ve §8.4 süzgeci, `transferCostsFrom`,
`effectiveKip`, `negativeBalanceBadge`). Yazım: `src/server/stok-girisi.ts` (`writeStockTransfer`, `linkableInvoiceIssue`,
`entryInvoiceWarning`). Okuma: `loadIncomingTransfers` + `loadLedgerView` (çıkan şubenin görünümü `transferCosts: false` ile bir kez),
`loadLinkableInvoices`. Eylemler: `addStockTransfer` (yönetici), `addStockEntries.invoiceId` (yönetici), `voidStockEntry` çifti kapatır,
`saveStockLedgerKip`. Ekranlar: Mal girişi (Transfer türü, fatura seçimi, `?fatura=`), Eldeki stok (kip rozeti, `elle` bağlantısı),
Şubeler › Stok kipi. Testler `tests/stok-defteri-transfer.test.ts`, `tests/stok-defteri-transfer-db.test.ts`.

## L6-b (4 Aralık 2026): CI'da personel sızıntı taraması (dal l6b-sizinti-ci)

#342'nin (l7-l5-kucukler) dalından; sürüm artmaz. CI'da `next build`'den sonra `npx tsx scripts/ci/personel-sizinti-ci.ts`
(`SIZINTI_DATABASE_URL=postgres://ci:ci@localhost:5432/sizinti`): veritabanı silinip açılır (yalnız localhost), `runMigrations` +
`runSeed`, `users`'a personel, `signSession` ile `__Host-laf_session` (ve öneksiz) çerez, `next start -p 3199` (NODE_ENV production,
yalnız geçici veritabanı), `/api/health` beklenir (90 sn), `scanStaffLeaks`; sorun varsa 1. Elle tarama betiği değişmedi.

## L7 ve L5 küçükleri (4 Aralık 2026; dal l7-l5-kucukler)

#340'ın (ai1-ozet-kucukler) dalından. `src/server/closed-period.ts`: `assertMonthOpen(tx, ay)` artık işlem ister; önce
`pg_advisory_xact_lock_shared(hashtext('donem.kapali'))`, sonra kapalı ayları okur. `closePeriod`, `reopenPeriod`, `decideHeldRecord`
`lockClosedPeriodsForChange` ile özel kilidi alır. Bütün panel yolları (sayım, ek kalemler, kalanları 0 say ve geri alma, Satışlar'ın
ay bilgisi / satırları / eşleştirmeleri / ürün açma, kasa raporu yazma-silme-sayım-banka POS-ÖKC, kasa istekleri ve onayı, kapalı gün
bildirimi / işareti / onayı, özel gün ve ileri tarihli kapalı gün) kilidi yazımla aynı işlemde alır; işlemsiz yazımlar işleme alındı
(ay satırı açma dahil). Kasa çekirdekleri (`saveCashReport`, `lockCashCountCore`, `proposeCash*`, `proposeLateReport`,
`reviewCashRequestCore`, `clearOkcCumulativeCore`, `setAsilposBankPosCore`, kapalı gün çekirdekleri) son argüman `WriteHooks`
(`beforeWrite(tx)`) alır, kilit kendi işlemlerinin başında. İnceleme düzeltmesi: kapatma kilidi `lock_timeout` 5 sn (55P03 →
UserError), `rematchPosSalesBy*` kapalı ayları dışarıda bırakır (`closedMonthsLocked`), `markClosedDayCore` şubeyi işlemden önce çözer,
`openSiteProductForSalesLine` ara kapanışta "ürün açıldı; satır bağlanmadı". Kasanın imzalı gün paketi kilide bağlı değil (değişmedi). L5: personel dalında bildirim yokken `<span
id="kapali-gunler">`. Sürüm 0.40.0.

## G1-3 (4 Aralık 2026): Ayarlar hızı (dal g1-ayarlar, 0.39.3)

`src/app/panel/ayarlar/page.tsx`: `CardSlot` (Suspense + kart iskeleti) JobsCard+ErrorLogCard ve DatabaseCard+BackupCard çevresinde;
`company` ve `loadEffectiveMonths` `Promise.all`'da (`tests/sube-su-maliyeti.test.ts` kalıbı güncellendi). Davranış aynı.

## G1-2 (4 Aralık 2026): ürün kartı hızı (dal g1-urun-karti, 0.39.2)

`src/app/panel/urunler/[id]/page.tsx`: `listBranches` modelle birlikte (404'te işlenmemiş ret olmasın diye `.catch`), `loadBranchPrices`
ve `readBranchPrices` model biter bitmez, `productBranchesInfo` ve `productMenuInfo` `Promise.all`'da. Davranış aynı.

## G1-1 (4 Aralık 2026): Genel bakış hızı (dal g1-genel-bakis, 0.39.1)

`src/app/panel/page.tsx`: `loadStockAlert` ve `pendingHoldSummary` baştan başlar; nakit planına `own: { scope, model, upcoming }`
(yalnız alan seçili şubeyse; ödemeler yalnız Ödemeler alanı da aynıysa). `loadAreaCashPlan` `own.scope === area` ise yeniden
okumaz. Testler: `nakit-plani`, `sube-rapor` kaynak kalıpları, `sube-ayrimi-db` eşitlik. Sıradaki: ürün kartı, Ayarlar.

## G1 (4 Aralık 2026): hız ölçümü (dal g1-hiz-olcumu)

Yalnız belge: [HIZ-OLCUMU.md](HIZ-OLCUMU.md). Vercel Observability'den (27 Kas – 4 Ara) rota başına p50/p95 ve sayı; soğuk başlangıç
p95'te, rotaya özgü yavaşlık p50'de. Sıra: Genel bakış → ürün kartı → Ayarlar (Fiyatlar'ın p95'i dördüncü aday).

## E5 (4 Aralık 2026): basılı gün sonu rehberi (dal e5-gun-sonu-rehberi)

`scripts/gun-sonu-rehberi.ts` kasa deposunun `origin/main`'indeki `src/pages/cash/DayCloseGuide.tsx` › `DAY_CLOSE_STEPS`'i okur (kasa
deposuna yazmaz) ve A4 HTML üretir: `docs/Gun-Sonu-Rehberi.html` ve `--kopya` ile `~/Downloads/`. 4 Aralık: 8 adım, kasa 0.24.0; metin 1
Aralık'taki basılı sürümle aynı, eklenen şube/tarih/kapatan satırı ve güncel kaynak satırı. Test `tests/gun-sonu-rehberi.test.ts`.
Adımlar kasada değişince betik yeniden çalıştırılır.

## L8 (4 Aralık 2026): taşıma paketi ve anahtarlar belgesi (dal l8-deploy-belgesi)

Yalnız belge: [DEPLOY.md](../DEPLOY.md) § 9 (ad listesi, Vercel'de var/yok, zamanlanmış işler, Vercel'e özgü özelliklerin karşılığı,
taşıma adımları). Değer yazılmadı, Vercel'e anahtar girilmedi. Sahibe: sensitive girilmiş değişkenlerin okunabilir türde yeniden
girilmesi ve şifreli taşıma paketi (§ 9.4); `resend_api_key` büyük harfli adla; `ASILPOS_*` yeni adları (L12 öncesi).

## L9 küçükleri (4 Aralık 2026, dal l9-kucukler)

SADELESTIRME B (dokuz bayat belgeye tarihçe notu) ve A1'in ilk parçası (`today-cafe.tsx` / `CafeLine`'dan yoğunluk ve tatlı
dalları). Sürüm artmaz (görünür değişiklik yok). E-postanın boş `forecast` yuvası ve `branchGroupExtras`'ın `staffDocs`
eksiği SADELESTIRME › İlerleme'de not edildi (ayrı PR'lar).

## AS1-1 (4 Aralık 2026): Asistan 2 sözleşme çekirdeği (dal as1-1-sozlesme)

Sürüm 0.39.0; göç yok. [asistan-2.md](asistan-2.md) §9 dalga 1. Bugünkü 13 işlemin davranışı aynı (var olan veritabanlı test
değişmeden geçer); eklenenler: `OP_META` (risk, kapsam, roller, eylem, geri alma, para etkisi; ASISTAN-ISLEMLER.md § 2 ile eşleşir),
`CONTRACTS` (onay tarafı; sohbet ucu uzanmaz, kaynak testi), kartın `money` alanı ve "Para etkisi" bölümü (aracın çıktısında
`paraEtkisi`), `plan-steps.ts` (runPlan/undoPlan/checkPlan), `tests/asistan-sozlesme.test.ts` ve sınıflandırılmamış eylem tabanı
`tests/fixtures/asistan-siniflanmamis.json` (117; yalnız kısalır). Toplu işlem kuralı sahibin kararına dek önerilen biçimde. Sıradaki:
AS1-2 vardiya haftası (`vardiya_hafta_yaz`, `payrollFromModel` ile maliyet farkı, `runPlan` üstünde tek Geri al).

## L5 (4 Aralık 2026): Özel günler bölümü kaldırıldı, ileri tarihli kapalı günler Kasa raporu'nda (dal l5-ozel-gunler-kaldir)

KALANLAR §4.7 L5; sürüm 0.33.0; göç yok, hiçbir satır silinmedi. Menüden (kenar çubuğu, palet, alt menü, yetki tablosu)
Özel günler kalktı; ⌘K'da "kafe kapalı" Kasa raporu'nu bulur. `/panel/ozel-gunler` proxy'de `RETIRED_PATHS` ile, sayfa da
`redirect` ile `/panel/kasa#kapali-gunler`'e gider. Yeni: `src/app/panel/kasa/closed-ahead.tsx` (yönetici ve müdür, günden
güne görünümü), `closed-requests.tsx` (personelin Kapalı gün bildirimlerim), `loadClosedDaysAhead`, eylemler
`saveClosedDayAhead` ve `deleteClosedDayAhead` (`isletme.yonet`, `formBranch(…, "till", { requireExplicit })`, işlem
geçmişi "Kapalı gün eklendi" / "silindi"). Belge [KASA-RAPORU.md](../KASA-RAPORU.md) › İleri tarihli kapalı günler; test
`tests/ozel-gunler-kaldirildi.test.ts`. Bağımsız inceleme (DÜZELT) düzeltildi: başlamış ya da bitmiş aralığın silinmesi kapalı
ayda reddedilir (`assertMonthOpen(row.dateFrom)`); son 60 günde bitmiş çok günlük aralık kartta "bitti" ile görünür ve silinebilir
(`closedRangeEditable`; önce bitmiş aralık hiçbir yerden düzeltilemiyordu). Özel günler'in eski eylemleri (`saveSpecialDay`,
`deleteSpecialDay`) ekransız kaldı, kapalı gün için L7'nin kilidi onlarda da var. Kalan küçük: personelde `#kapali-gunler` çapası
bildirim yoksa bölüme kaydırmaz.

## AS1 (4 Aralık 2026): Asistan 2 tasarımı (dal as1-tasarim)

Yalnız belge: [asistan-2.md](asistan-2.md). Sıra §9: AS1-1 sözleşme çekirdeği (bugünkü 13 işlem davranış değişmeden `OpContract`'a) →
AS1-2 vardiya haftası (sahibin toplu işlem onayıyla) → netleştirme/doğrulama → çok adımlı plan → personel/ürün → stok/ay ayarı/müdür →
öneri modu → kalıcı izinler/hafıza → değerlendirme seti CI'da.
## L9 (4 Aralık 2026): sadeleştirme envanteri (dal l9-sadelestirme-envanter)

Yalnız belge: [SADELESTIRME.md](SADELESTIRME.md). Sıra: B (bayat belgelere tarihçe notu) → A1/A5 (metin) → A2 (ölü kod) → D (`engine.ts`,
`schema.ts` bölme) → E (sade ekranlar, sahibe görsel öneri) → C ve A3 sahibin onayıyla.
## L6 (4 Aralık 2026): CI ve kod sağlığı (dal l6-ci-saglik)

KALANLAR §4.7 L6'nın üç maddesinden: (1) şema/göç tutarlılığı CI'a girdi (`.github/workflows/ci.yml`, test `tests/ci-saglik.test.ts`;
yereldeki karşılığı `scripts/ci-yerel.ts` ile aynı ölçüt `schemaUpToDate`); (2) asistan bilgisi derlemeden önce testle denetleniyor, derleme
komutu (`tsx scripts/predeploy.ts && next build`, dal bekçisi ve DEPLOY.md §7 testleri) bilerek değişmedi; (3) personel sızıntı taraması CI'da
çalışan sunucu ister, L6-b olarak YAPILACAKLAR'da.
## L7 (4 Aralık 2026): dönem kapanışı genişledi (dal l7-donem-kapanisi-genis)

KALANLAR §4.7 L7. Kilit panel eylemlerinde (`src/server/actions/stock.ts`, `sales.ts`, `cash-report.ts`, `closed-days.ts`), çekirdekte değil:
kasanın ucu (`/api/pos/gun`, `src/server/cash/report-store.ts`) kilide bağlı kalmasın diye. Satır eşleştirmesinin "aynı adlı
satırlara da uygula"sı yalnız aynı ay ve şubedeki satırları günceller (`writeMatch`), kilit o ayı denetler. Test
`tests/donem-kapanisi-genis-db.test.ts`.
Bağımsız inceleme (DÜZELT) düzeltildi: kilit atlayan yollar kapandı (Onaylar › Kasa'nın üç önerisi ve onayı, personelin ek
kalemleri, "kalanları 0 say" ve geri alması, Satışlar'dan ürün açma, Özel günler'in kapalı gün ekleme/silmesi); dönemi yeniden
açma testi eklendi. Kalan küçük: kilit yazım işleminin dışında (kapanış tam yazım anında olursa arada geçebilir; olasılık düşük).

## ST1-4a (4 Aralık 2026): faturasız mal girişi ve düzeltme (dal st1-4-mal-girisi)

Tasarım [surekli-stok.md](surekli-stok.md) §9.2, §9.4; kullanıcı belgesi [docs/STOK-DEFTERI.md](../STOK-DEFTERI.md) §10a; göç 0118.
Yeni: `src/lib/stok-defteri/mal-girisi.ts` (saf: satır şeması, `entryMoves`, `withEntryCosts`), `src/server/data/stok-girisleri.ts`,
`src/server/actions/stok-girisi.ts` (`addStockEntries`, `voidStockEntry`), `src/app/panel/sayim/mal-girisi/`. `onHand` tutarsız
girişe son alış fiyatını yürüyüşten önce yazar; `loadLedgerView` ve `loadPeriodReport` girişleri birleştirir. Testler
`tests/stok-defteri-mal-girisi.test.ts`, `tests/stok-defteri-mal-girisi-db.test.ts`. Göç `lm_yedek_prova`'da geri alınan işlemle
denendi. Sırada ST1-4b.
## AI1 Katman 2 (4 Aralık 2026): günlük özet (dal ai1-gunluk-ozet)

Tanım `~/Downloads/lafmaliyet-ekler/is-tanimi-ai1-icgoruler.md`; belge [docs/ICGORULER.md](../ICGORULER.md) › Günlük özet. Model seçimi:
en küçük yeterli (Haiku 5.5, var olan `AI_INVOICE_MODEL`; efor modelin varsayılanı "medium", run.ts'in MODEL_REQUEST'i); ai_calls türü
`ozet`, kendi günlük sınırı (`OWN_CAP` ayrı satırda: iki eski kaynak denetimi tek satır biçimini bekliyor). Sabah işine eklenmedi
(55 sn'lik kuyruk dolu ve içgörüler yönetici oturumuyla okunuyor); Genel bakış'ın `after`'ı yeter. Testler `tests/icgoru-ozeti*.test.ts`.
## L3 PR-3 ve PR-4 (4 Aralık 2026): hedef kâr, zil ve haftalık özet (dal l3-hedef-kar-zil)

Plan [ay-sonu-tahmini.md](ay-sonu-tahmini.md) §9, §11, §19; kullanıcı belgesi [docs/AY-SONU-TAHMINI.md](../AY-SONU-TAHMINI.md);
sürüm 0.31.0, göç yok. Yeni: `src/lib/ay-sonu-hedef.ts` (saf), `src/server/actions/ay-sonu.ts` › `saveProfitTarget` (yalnız
yönetici), `src/app/panel/ay-sonu-hedef.tsx` (pencere; kart `actions` yuvasıyla alır), `loadProfitTarget` ve `aySonuScopeOf`
(`src/server/data/ay-sonu.ts`); zil `modelNotifications`'ta, haftalık özet kaynağı `ay-sonu`. Testler
`tests/ay-sonu-hedef.test.ts`, `tests/ay-sonu-db.test.ts` (hedefin kaydı, roller). Doğrulanmadı: canlıda pencerenin telefonda
görünümü (390 px), ilk gerçek zarar uyarısı.
## EX1 PR 12 (4 Aralık 2026): nakit planı komisyonu (dal ex1-pr12-nakit-komisyon)

Plan `ex1-plan.md` §3 PR 12. `CashPlanInput.posRates` (şube|ay → oran, `fallback` Ayarlar'daki genel oran) `planInputFromModel`
içinde `posRatesOf` ile kurulur; verilmezse (eski testler) eski formül. `basis.sales.commission` { bank, meal, share } notta yazılır.
Yemek kartı: sahibin yanıtı gelene dek önerilen "hakedişten kesinti" (%6 = `MEAL_LIMIT`, testle bağlı). Kapalı ay etkisi yok (plan
tahmin; Gelir-gider, dışa aktarım, paket değişmez). Testler `tests/nakit-plani.test.ts` (iki yeni test).
## EX1 PR 11d (4 Aralık 2026): kapanış mührü (dal ex1-pr11d-kapanis-muhru)

Plan `ex1-plan.md` §3 PR 11 (11d, en son). `periodCheckOf(db, ay, p, yuvarlama = 2)`; Ayarlar › Dönem kapanışı kartı eski mührü
`sealRounding(check)` ile kendi kuralında okur, yani eski mühürlü kapalı ayların `checkDrift` sonucu önce ve sonra bit düzeyinde
aynı (`surum1Kurus` = eski `Math.round(v × 100) / 100`). "Kapalı aya işle" kararı mührü yeniden yazarken yeni kurala geçer.
## EX1 PR 13 (4 Aralık 2026): maliyet eksik bayrağı (dal ex1-pr13-maliyet-eksik)

Plan `ex1-plan.md` §3 PR 13. Bayrak `!(matchedNet > 0)` ve maliyeti ortalama oranla tahmin edilen (birim maliyeti yok, hizmet
değil, net > 0) satır varken; satışsız ayda yok. Metin tek yerde (`insights.ts › COST_INCOMPLETE_TITLE / TEXT`). Test
`tests/ex1-maliyet-eksik.test.ts` (başlangıç verisinin Eylül'ü Ekim'e kopyalanır, Eylül ürünsüzleştirilir).
## EX1 PR 11b (4 Aralık 2026): satış, AsilPOS, ModPOS, MCP yuvarlamaları money.ts'e (dal ex1-pr11b-satis-asilpos)

11a'nın dalının üstünde (izin listesi aynı dosyada). Aynı betik; ek olarak yerel tamsayı kuruş yardımcıları `toKurus`'a geçti
(`modpos-gunler`'de eksi değeri 0'a çeken `kurusOf` kaldı), `modpos/z.ts`'in −0 düzelten `round2`'si silindi (`kurus` −0'ı zaten
0 yapar). Karakterizasyon `tests/ex1-pr11-karakterizasyon.test.ts` (11a ile ortak).

## EX1 PR 11a (4 Aralık 2026): kasa, cari, harcama yuvarlamaları money.ts'e (dal ex1-pr11a-kasa-cari)

Plan `ex1-plan.md` §3 PR 11 (11a grubu). Dönüşüm betikle yapıldı (iç içe parantez sayılarak `Math.round(X * 100) / 100` →
`kurus(X)`; yerel `r2`/`round2` tanımları silinip çağrılar `kurus`'a); kaynak denetimi yapan dört test (asilpos-kasa, modpos-ay,
odenmez-ciro) yeni biçime göre güncellendi. Kalan: 11b (satış, asilpos, modpos, mcp), 11d (kapanış mührü, en son).
## EX1 PR 14 (4 Aralık 2026): Aylık Alımlar iç denetimi (dal ex1-pr14-alimlar-denetim)

Plan `ex1-plan.md` §3 PR 14. Eski denetim (`|panel − goodsVal| ≥ 0,01`) cebirsel olarak hiç tetiklenmiyordu. Yeni: `rawGap` (motor −
mal kategorilerinin faturaları, ham) ile `expectedGap` (aynı faturaların `goodsPart − mal kategorisindeki net`) karşılaştırılır.
Negatif test motoru bilerek bozar (`tests/ex1-alimlar-denetim.test.ts`). Sırada EX1 PR 15, 16, en son 11d.
## EX1 PR 6 (4 Aralık 2026): tek kaynak, bit düzeyinde aynı (dal ex1-pr6-tek-kaynak)

Plan `~/Downloads/lafmaliyet-ekler/ex1-plan.md` §3 PR 6. Rakam değişmez: eski kopyaların formülleri
`tests/ex1-tek-kaynak.test.ts`'te birebir saklanır ve yenisiyle `assert.equal` (Object.is) karşılaştırılır (1.000 rastgele
girdi + başlangıç ürünleri; her Gelir-gider satırının yıl toplamı). Planın adı `LEGACY_IMPORT_SOURCE` yerine
`ESKI_AKTARIM_KAYNAGI` (Paraşüt dosyalarında "legacy" sözcüğü testle yasak). `drizzle-kit generate` göç üretmedi. Sırada
EX1 PR 11a.
## EX1 PR 15 (4 Aralık 2026): tohum kodunun yeri (dal ex1-pr15-tohum-yeri)

Plan `ex1-plan.md` §3 PR 15. `scripts/fire-defaults.ts` (git mv), `scripts/seed.ts` içe aktarma ve yorumu, `docs/DEPLOY.md`
§ tohum, `tests/zayi-oranlari.test.ts` yolu; `tests/parse.test.ts` eski biçimi sabit örneklerle ("LATTE MEDİUM") gösterir.
Disk notu: makinede disk doldu (4 Ara); bitmiş çalışma kopyalarının `node_modules`'ü silindi, `npm ci` ile geri gelir.
## EX1 PR4 (4 Aralık 2026): test adları davranışı söyler (dal ex1-pr4-test-adlari)

Plan: `ex1-plan.md` › PR 4. Yalnız `tests/` ve `docs/YEDEK.md`: test adları, assert mesajları ve yorumlar eski tablonun hücre adreslerini ve adını
anmaz; yerel değişkenler `baslangic` / `malzemeler` / `model` / `kayit`; `tests/fixtures/baslangic`'e `baslangicVeriKumesi()` (her çağrıda yeni
nesne); `docs/YEDEK.md` § 12'ye dışa aktarım sözleşmesi. `tests/eski-veri-adlari.test.ts`'in bekleyen-dosya listesi boşaldı: testlerin yorumunda
artık hiç izin yok. Sürüm artmadı. Dokunulmadı: `golden.json`, veri değeri olan "Excel" dizgeleri, `assert.match` kalıpları.

## AI1 özet küçükleri (4 Aralık 2026; dal ai1-ozet-kucukler)

#333'ün (ai1-gunluk-ozet) bağımsız incelemesinin küçük bulguları; dal #333'ün başından açıldı (main'de henüz yok), PR tabanı main:
#333 birleşince fark yalnız bu değişikliğe iner. `page.tsx` IcgoruBolumu ayar kapalıysa özeti okumaz; `src/server/icgoru-ozeti.ts`
`takeTry` (kapsam başına günde `INSIGHT_SUMMARY_SCOPE_TRIES` = 2, `icgoru.ozet.deneme`, meşgulde geri verilir); `clipSummary`
(şema yapılandırılmış çıktıya gittiği için dönüşüm şemada değil, kayıtta); `maxTokens` 3000. Sürüm 0.37.1: yığın (#338, 0.37.0)
birleşince main'i alıp sürüm çakışması çözülür.

## ST1-4b (4 Aralık 2026): kasadan mal girişinin panel uçları (dal st1-4b-kasa-ucu)

#332 (ST1-4a) dalının üstünde. Sözleşme docs/ASILPOS.md › Kasadan mal girişi; çekirdek `writeStockEntries` (eylem ve uç aynı denetim:
açık dönem, malzeme, birim/çarpan, tekrar anahtarı). Kasanın anahtarı `kasa:<şube>:<anahtar>` olarak saklanır; panel `kasa:` önekli form anahtarını
reddeder. Bağımsız inceleme (DÜZELT) düzeltildi: tekrar her denetimden önce (eski günün yeniden denemesi 200 tekrar), pasif malzeme
reddi, aynı anahtarla yarım yazım geri alınır, boş metin null, malzeme listesinde `faturali`, KVKK notu. Sürüm artmaz (makine ucu). `tests/sube-ayarlari-2.test.ts`'in imzalı uç taraması iç içe rotaları da kapsayacak biçimde genişledi. Kasa payı kasa hattına.

## EL1 PEL-5 (3 Aralık 2026): telaffuz sözlüğü, maliyet ayrıntısı, saklama, aydınlatma metni, kurulum betiği (dal el1-pel5-telaffuz)

Plan §7, §8, §10 madde 5; sözleşme [docs/ASISTAN-SES.md](../ASISTAN-SES.md) › Telaffuz sözlüğü, Saklama, Aydınlatma metni,
Ayarlar › Asistan, Kurulum betiği; sürüm 0.27.0. Yeni: `src/server/asistan-ses/telaffuz.ts` (saf: `BILINEN_OKUNUSLAR`,
`telaffuzMaddeleri`, `plsUret`, `sozlukOzeti`, `aliasKurallari`, `telaffuzEsitle`), `telaffuz-sdk.ts` (SDK 2.80.0:
`pronunciationDictionaries.createFromFile`, `rules.set`, `conversationalAi.agents.get` / `update`), `telaffuz-sunucu.ts`
(sabah işinin adımı, en çok 20 sn, `body.telaffuz`), `src/lib/asistan-kvkk.ts`; `kayit.ts` › `ayKirilimSatirlari`,
`saklamaSiniri`; `maliyet.ts` › `maliyetKirilimi`. Kurulum (`kurulum.ts` › `kur`): `llm` / `tts` isteğe bağlı (var olan
ajanda bayraksız korunur; sahibin claude-haiku-5-5 + akıl yürütme ve eleven_v4_turbo seçimi betiğin eski varsayılanıyla 400
vermişti), istemciye `adliAraclar` (yetim araç araması), `hataIletisi`. Kararlar: hammadde adları da sözlüğe kaynak (plan
§7); yalnız bilinen menü sözcükleri sözlüğe girer, Türkçe adlar girmez (bilinmeyen ad eklenince özet değişmez, yükleme
olmaz); aydınlatma notu sekmede tarayıcı deposu olmadan katlanır (PEL-3'ün "depo yok" kuralı). Testler
`tests/asistan-ses-pel5.test.ts`, `asistan-ses-pel2.test.ts` (kurulum), `asistan-ses-kayit-db.test.ts` (kırılım, sınır).
Doğrulanmadı: canlı ElevenLabs'te sözlük yükleme ve ajana bağlama (ilk sabah işi gösterir), Türkçe sesin alias'ları
okuyuşu; kurulum betiği canlıya karşı çalıştırılmadı.

## EL1 PEL-4 (3 Aralık 2026): asistanın eksik okuma araçları ve Onaylar'a fiyat önerisi (dal el1-pel4-araclar)

Plan §3.4, §5, §6, §10 madde 4; sözleşme [docs/ASISTAN-SES.md](../ASISTAN-SES.md) (Rol matrisi, Veri ve gizlilik, Fiyat
önerisi). Saf araçlar `src/server/asistan-ses/ek-araclar.ts` (`EkOkuyucular`; `nedenDustuHesapla` deterministik), gerçek
okuyucular `ek-okuyucular.ts` (mevcut işlevler: `loadModel` + `monthSummary` + `sesAyOzeti`, faturalar `invoiceScopeWhere`,
`leakReportOf` (kacak.ts'ten oturumsuz gövde ayrıldı), `loadLedgerView`, `wasteEntriesBetween`, `pendingByKindInScope`,
`loadUpcoming`, `loadSpecialDays`, `cashReportsBetween`, panel asistanının `dailySales`). Matris `SES_YAZMA_ARACLARI`
(yalnız `fiyat_onerisi`; kapı `yazma` bayrağıyla eşleşmezse 404). Yazıcı `src/server/fiyat-onerileri.ts` (ürün + kapsam başına tek
bekleyen, kişi başı günde 10 farklı ürün, danışma kilidi); göç 0116. Kararlar: `nakit_plani` alınmadı (maaş ödemeleri, izin
listesi dışı); `kacak_kayip` yalnız yönetici ve yalnız kaçak (kişi bazında kayıp önleme yok; ekranları müdüre kapalı);
hatırlatıcılarda tutar yalnız yöneticiye, müdüre yalnız şubesinin sayısı; Onaylar'da "Ürünü aç" (ön doldurma yok) + "Okundu";
özel günlerin başlığı gitmez. Testler `tests/asistan-ses-pel4.test.ts`, `tests/asistan-ses-fiyat-db.test.ts`.

## EL1 PEL-3 (3 Aralık 2026): sağ panoda sesli ve yazılı asistan sekmesi (dal el1-pel3-arayuz)

Plan §3.4, §3.6, §4, §10 madde 3; sözleşme [docs/ASISTAN-SES.md](../ASISTAN-SES.md) › Ekran (PEL-3) ve Güvenlik başlıkları.
Bağımlılık `@elevenlabs/client` 1.37.1 (tam sürüm; 18 Kasım). Yeni: `src/lib/asistan-ses/istemci.ts` (oturum yanıtı, hata
metinleri, başlatma seçenekleri; belirteç yalnız `startSession`'a), `istemci-araclari.ts` (zod'lu `sayfaAc`, `formDoldur`,
`kartiGoster`; saf), `src/components/panel/assistant/sesli-asistan.tsx` (next/dynamic; paket `import()` ile), `sesli-dom.ts`,
`src/server/asistan-ses/gorunum.ts` (sekme kararı), `istemci-tanimi.ts` (ElevenLabs "client" araç tanımı), `kisi.ts`
(`kullanici` okuyucusu `varsayilan.ts`'ten taşındı). `oturum.ts`'te 4–6. adımlar `oturumIzni`'ye ayrıldı (davranış aynı;
PEL-2 testleri geçer). Kararlar: sekme bugün yalnız yöneticinin panosunda (alt menü ve masaüstü düğmesi yöneticiye özel,
ortak dosyalara dokunulmadı); deneme kapalıyken müdür / muhasebeci panosu ve dosya ekleme PEL-3b; CSP `connect-src`
değişmedi (kaynak: `ConnectionFactory.js`, imzalı adres yalnız websocket; LiveKit yalnız conversationToken'la), AudioWorklet
modülleri `public/asistan-ses/`'te kendi kökenimizden (`workletPaths`; kopyalar kurulu paketle aynı, test kilitler);
Firefox'ta (örnekleme kısıtı yok) yeniden örnekleme modülü CDN'den istenir: CSP uygulanınca orada yalnız yazılı. Sistem
istemine 9. kural (istemci araçları, formDoldur kaydetmez). Doğrulanmadı: gerçek tarayıcıda mikrofon (iPhone Safari,
Android Chrome) ve canlı ajanla uçtan uca görüşme.

## TUT-1 PR-7 (3 Aralık 2026): tahmini stok ve Kaçak raporu şube başına (dal tut1-pr7-stok-sube-basina)

Plan [tut-1-tutarlilik.md](tut-1-tutarlilik.md) F13 ve PR-7; belge [docs/STOK-TAHMINI.md](../STOK-TAHMINI.md); sürüm 0.24.0. `STOCK_ESTIMATE_BRANCH` ve
`showsStockEstimate` kalktı: `loadStockEstimate(şube, db, now, opts)`, şube seçimi `pickStockBranch` (seçili şube; tek kasa açıksa o; "Tümü" ya da online kanalda
iki kasa varsa `ask` → `BranchChooser`, Stok sayımı gibi). Tahmini stok ekranı, Kaçak raporu (`sube-sec`, `asilpos-yok`; `baska-sube` kalktı), kart
(`loadStockAlert`: şube seçiliyse onun, "Tümü"de tahmini olan şubelerin kritik kalemleri şube adıyla), asistan `stok_tahmini` (`sube` parametresi, "Tümü"de şube
istenir), eşik (`saveStockThreshold`/`refreshStockOnline` formun şubesini alır, `formBranch(…, "count", { requireExplicit })`), günlük site çekimi
(`syncSiteSales` geçiş günü seçilmiş her kasanın ay kaydını çeker). Göç yok. Karar notları: Tuzla'nın stok defteriyle birleşmesi (ST1 hattı) bu PR'da
yok; Tuzla'nın online siparişi site `branch=tuzla` demezse eski site kuralıyla (hepsi Tuzla'nın) sayılır. Testler: `tests/stok-tahmini-sube-db.test.ts` (yeni),
`stok-tahmini.test.ts`, `kacak.test.ts`, `raporlar-db.test.ts` (Marina kapsamında), `asistan-okuma.test.ts`, `sube-ayrimi-*` güncellendi.

## EA-9.4 (3 Aralık 2026): gelen İADE e-faturası, satış carisi ve tedarikçi ayrımı (dal ea-9-4-iade-efatura)

Tamlık denetimi S-19 (sitenin #318'i: kurumsal alıcıya TEMELFATURA). Bugünkü davranış kodla doğrulandı: gelen İADE / TEVKIFATIADE
e-faturası iki yolda da gider değildir (`isSalesReturn` bağlı e-belgenin türüyle, `shouldImportEInvoice` `refund` ile; neden "satış
iadesi"), `parasut.returns`'e yazılır, Paraşüt sayfasında bilgi olarak sayılır; panelde "sitenin carisi" Paraşüt'ün müşteri kartıdır
(site her cariyi `account_type: customer` açar). Ciro ve satış KDV'si sitenin satış dökümünden (`/api/panel/sales`, iade düşülmüş)
gelir; panel iadeyi ayrıca düşmez. **Değişen:** `salesReturnSender` (mapping.ts) göndereni ayırır (tedarikçi: Tedarikçiler kartı ya da
panelde faturası, `invoicedFrom`; iadenin kendi kaydı sayılmaz), `salesReturnEntry` / `preferBillSender` (returns.ts) kaydı yazar,
gider faturası yolunun göndereni (`senderBy: "bill"`) aynı çalışmada ve sonraki çalışmalarda e-fatura yolunca ezilmez, `mergeReturns`
içeri alınan belgenin `ei:<kimlik>` girdisini gider faturasının girdisine katar (`eInvoiceId`; ilk görülme anı korunur, yeniden yeni
sayılmaz), özet tedarikçiden geleni ayrı sayar, Paraşüt sayfası ayrı uyarı (warn, para) gösterir. **Kararlar:** Paraşüt'ün tedarikçi kartı tek başına tedarikçi yapmaz
("içeri al" şirket müşterisine tedarikçi kartı seçtirebilir); tedarikçiden gelen İADE'nin muhasebesi bugünkü gibi (gider değil), yalnız
elle incelenir; satış carisinin iadesi için tutar tahmin edilip ciroya yazılmaz, siparişin sitede iade edildiği kontrol edilir.
**Açık kalan:** ilk include reddedilirse (`active_e_document` yok) tedarikçi kartlı içeri alınmış İADE eksi gider yazılır (eski
davranış; içeri alınmamışsa e-fatura yolu yakalar). Var olan kayıtlara dokunulmadı; PR açıklamasında salt okur tespit sorgusu.
docs/PARASUT.md notu #294'ten sonra. Testler `tests/parasut-iade.test.ts`, `tests/parasut-esitleme-db.test.ts`.

**Bağımsız inceleme sonrası (sürüm 0.20.0, yeni uyarı özellik sayıldı):** (1) tedarikçiden gelen iade uyarısı yalnız eksi faturayla
kapanıyordu (gideri ve indirilecek KDV'yi eksik gösteren girişe iterdi): satıra "Kapat" eklendi (`dismissSupplierReturn`, yönetici,
`logActivity`; `parasut.returns` girdisinde `dismissedAt` / `dismissedBy`, `mergeReturns` korur, göç yok), metin eksi faturanın yalnız
mal gerçekten tedarikçiye geri verildiyse girileceğini söyler; reddedilen (`answered`) ve içeri alınmadan arşivlenen İADE e-faturası
listelenmez, saklanan `ei:` girdisi `drop` ile çıkar (`shouldImportEInvoice`'ın sırası değişmedi; muhasebe aynı). (2) `invoicedFrom`:
iki yanda geçerli ve farklı vergi no (taxKey) varken ad eşleşmesi sayılmaz, "Paraşüt tedarikçisi" adından eşleşmez, eksi tutarlı kayıt
alış sayılmaz. (3) `returnKeys`: aynı belge e-fatura kimliği ya da tam numara + tarih + tutarla (GİB portalı numarası hariç) tek
girdi; yeniden içeri alınan gider faturası iki kat tutar göstermez. (5) satış iadesi notu: site satışında siparişin sitede iade
edildiği kontrol edilir, kafe satışında ciro bu belgeyle değişmez; içeri alınmamış e-fatura için "gider listesine düşer" denmez.
Liste yazımı satır kilidiyle (`updateReturnLog`; eşitleme ile "Kapat" birbirini ezmez).
**Açık kalan (izleme):** `cardOf` (Tedarikçiler kartı) adla eşleşince kartın vergi nosu gönderenin geçerli ve farklı vergi nosuyla
çelişse de tedarikçi sayar (yalnız `invoicedFrom`'a kural kondu); kartın vergi nosunu `CardOf` döndürmüyor, ayrı iş. Satış carisi
girdisinde gönderen saklanmadığı için yinelenen belge kimliği gönderensiz (numara + tarih + tutar). İncelemenin düzeltilmeyen maddeleri (izleme):
(4) tek eksi fatura eşleşen bütün kayıtları kapatır (aynı tedarikçi, ±31 gün, ±1 ₺; eşleşen fatura tüketilmiyor; kural eskiden vardı);
(6) döviz iade e-faturası ham tutarıyla ₺ diye gösterilir ve ±1 ₺ kuralıyla kapanmaz (eskiden vardı);
(7) iadenin etiketi sonraki eşitlemede müşteri → tedarikçi değişebilir, özette duyurulmaz;
(8) bu PR'dan değil: `sync.ts` kapalı ayı denetlemiyor, eskiden gider olarak alınmış İADE'nin kaldırılması (`retire`) kapalı ayı
değiştirebilir (ayrı iş, para).

## AI1-a küçükleri (3 Aralık 2026; dal ai1a-kucukler)

İncelemede bırakılan üç küçükten ikisi yapıldı: marj-düşen şiddeti eşik ölçeğinde, yükleyici testi. "Bugün'de kasa satırlarının
sınırsız okunması" bilerek kaldı: 400 günlük pencere (geçen yılın aynı günleri) bütün satırları ister; istek içi önbellek şube
kapsamına bağlı olduğu ve yazım sonrası okumayı bayatlatabileceği için eklenmedi.

## TUT-1 PR-6 panel payı (3 Aralık 2026): geride kalan kasa sürümü (dal tut1-pr6-geride-kalan-kasa)

Kasa bağlantı sorusunda `ksurum` gönderir (kasa-hatti-3, yalnız ekleme); panel saklar ve güncelleme kanalının sürümü bir
günden eskiyken geride kalan kasayı zilde söyler. Merkez'de güncelleme modunun "otomatik" olması kasa payıdır.

## TUT-1 panel PR-1 + PR-2 (3 Aralık 2026): WhatsApp metni tek kaynak, bayat bilgiler (dal tut1-panel-whatsapp-bayat)

Kayıtlı raporun WhatsApp metni sunucuda tek işlevden (`src/server/cash/whatsapp.ts`; Günden güne istemcide kendi kopyasını
kuruyordu, Zayi & ikram eksikti). Hedef biçim panelin ayrıntılı metni (sahibe soru önerilenle: tek ve ayrıntılı); kasanın
"WhatsApp için kopyala"sı kasa deposunda bu biçime eşitlenir (kasa-hatti-3'e örnek metin ortak notlarda
`tut1-whatsapp-bicimi.md`). Asistanın ve belgelerin "Tuzla eski kasada" bilgisi düzeldi. Sıradaki panel payı: PR-6 (geride
kalan kasa sürümü uyarısı), PR-7 (tahmini stok ve Kaçak raporu şube başına).

## P7-b (3 Aralık 2026): şube fiyatı formlarında Geçerlilik seçimi (dal p7b-gecerlilik-secimi)

Gece 01:50'de yazılan fiyatın "sonraki iş günü 05:00" varsayılanıyla aynı sabah geçmesi (3 Aralık gözlemi) anlaşılmıyordu:
Geçerlilik artık üç düğmeli (Hemen, Yarın 05:00 ya da gece "Bugün 05:00", Başka an), seçim görünür; varsayılan aynı.
Uzaktan'ın penceresi (K5-b) aynı iki düğmeyi ve etiketi kullanır (panel `oku`'su `yarin0500Etiket` verir, P7-a).

## P7-a (3 Aralık 2026): AsilPOS Uzaktan'ın fiyat ucu (dal p7a-uzaktan-fiyat-ucu)

Uzaktan'ın bulutu telefondan girilen fiyatı panele yazar (`POST /api/asilpos/uzaktan/menu`, `oku` ve `fiyat`); panel
bugünkü yazım çekirdeklerinden geçirir, kasa bugünkü yollarla alır. Sözleşme docs/ASILPOS.md › Uzaktan'ın fiyat ucu;
tasarım docs/planlar/k5-p7-tasarim.md. Kararlar (önerilenle): yetki sahip + yönetici (panelde etkin yönetici şart);
sitesiz kalemde Tuzla da Marina gibi zamanlı satır alır; Tuzla'da siteli kalem tabandır ve yalnız Hemen (site ana şubeye
şube fiyatı yazdırmaz: zamanlı taban için sitede ayrı iş); taban başka şubeyi etkilerse onay (`tabanOnay`). Göç yok
(`product_prices.source`'a `uzaktan`, veritabanında kısıt yok). Sıradaki: P7-b, kasa K5-a/b.

## AI1-a (2 Aralık 2026): Genel bakış'ta kurallı içgörüler, yapay zekâsız (dal ai1-icgoruler)

Tanım `lafmaliyet-ekler/is-tanimi-ai1-icgoruler.md` (Katman 1); belge [docs/ICGORULER.md](../ICGORULER.md); sürüm 0.18.0. Envanter: `insights.ts` Genel
bakış'ın hesap motoru (`alerts` uyarıları, `dashboard`); Kıyas kartı kalktı ama `src/lib/kiyas.ts` (şube-gün hücreleri, `comparePairs`) duruyor ve ciro
kıyasının kaynağı oldu. Yeni: `src/lib/calc/icgoruler.ts` (saf; eşikler `ICGORU_ESIK`, sıra `ONEM_SIRASI` / `TUR_SIRASI` / `icgoruSirala`,
şubeler arası birleştirme `icgoruBirlestir`), `src/server/data/icgoruler.ts` (`loadIcgoruler`; kasa satırları, kasa raporlarının fişi ve farkı, kapalı
günler; Genel bakış hesap motoru ve zam etkisi verir; "Tümü"de şube modelleri `loadBranchModelOnce` ile, 8 sn sınırlı), `src/app/panel/icgoruler-card.tsx`.
Kararlar: pencere haftanın ≥ 3. gününden sonra pazartesiden, değilse son 7 gün; geçen yıl = 364 gün önce; zayi ve personel / ciro için ayın 8'inden önce
önceki ay; personel / ciro hedefi %30 (Ayarlar'da değil, sabit); ürün maliyeti içgörüsü iki şubede aynıysa "Tüm şubeler" olur; Bugün'ün kısa hâli
hesap motorunu yüklemez (yalnız kasa satırlarından çıkanlar). Göç, ortam değişkeni, dış servis yok. Katman 2 ayrı iş.
## EL1 PEL-2 (2 Aralık 2026): asistan kurulumu, oturum ve görüşme kaydı, varsayılan kapalı (dal el1-pel2-kurulum)

Plan §10 PEL-2; sözleşme [docs/ASISTAN-SES.md](../ASISTAN-SES.md) (Oturum ucu, Görüşme kaydı, Ayarlar › Asistan, Kurulum
betiği). Bağımlılık `@elevenlabs/elevenlabs-js` 2.80.0 (tam sürüm). Saf modüller: `oturum.ts`, `webhook.ts`, `kurulum.ts`
(tek yazma kapısı `YazmaKapisi`, `TELEFON_AJANI` sabit, alt küme karşılaştırması, telefon ajanının sha256 özeti), `maliyet.ts`;
veritabanı `kayit.ts` (danışma kilidiyle günlük sınır, tekil görüşme, 90 gün temizliği); SDK `elevenlabs-istemci.ts` (imzalı
adres, `webhooks.constructEvent`) ve `scripts/elevenlabs-sdk-istemci.ts`. Ayar `bayrak.ts` genişledi (deneme modu varsayılan
açık; eski `{ enabled }` okunur), ikinci kilit `kapi.ts`'te. Kararlar: dil modeli `claude-haiku-4-5`, ses modeli
`eleven_flash_v2_5`; gizli değer varsa yalnız `--gizli-yenile` ile güncellenir (değeri okunamaz; ikinci çalıştırma yazmasın);
işletme adı Ayarlar › Asistan'da (işletme profili yok). Testler `tests/asistan-ses-pel2.test.ts` (gerçek SDK + sahte fetch
dahil), `tests/asistan-ses-kayit-db.test.ts`. Betik canlı hesapta çalıştırılmadı (ana oturum birleştirmeden sonra).
## P10 (2 Aralık 2026): ürün kartında menüden kaldır, menü kategorisi ve görünen ad (dal p10-menuden-kaldir-kategori)

Tasarım `kasa-menu-panelden.md` §8.3 (M-C2, M-E1), §2.4; site S4 (#317) ve S5 (#322) canlı. Saf kurallar
`src/lib/site-menu/item-writes.ts`; sunucu `src/server/site-menu/item-writes.ts` (önce site, yanıtla `storeAnsweredItem`);
eylemler `src/server/actions/urun-menusu.ts`; kart `src/app/panel/urunler/[id]/menu-card.tsx`. Satış kalemine yine yalnız
`src/server/menu/sale-items.ts` yazar (`mirrorSiteArchived`, `setSaleItemMenuRemoved`). Göç 0114 (`menu_removed_at`, yalnız
ekleme). Sürüm 0.17.0. **Kararlar:** `archived_at` emekli kalem anlamında kaldığı için ayrı sütun; "Bu şubede
satılmasın" Menüde kartında, bağlı üründe Tuzla dahil; son şubede reddedilir; fiyat bağı kuralı (Tuzla dışındaki şube
kendi geçerli fiyatı yoksa tabanla satar: Tuzla'dan çıkarma ve Tuzla satmazken ekleme öbür şubelerin kendi fiyatı varken;
panelin Tuzla satırı kanıt değil, göç 0106 her kaleme açtı; şube fiyatı hep o şubenin satırına); "Sitedeki adı" düğmesi "Menüde" kartına
taşındı ("Müşteriye görünen ad"); Site menüsü › Kaldırılanlar sekmesi bu PR'da yok (kapsam ürün kartı). Belge
[SITE-MENU.md › Ürün kartı › Menüde](../SITE-MENU.md).

## EL1 PEL-1 (2 Aralık 2026): asistan (ElevenLabs) araç arka ucu çekirdeği, kapalı (dal el1-pel1-cekirdek)

Plan `lafmaliyet-ekler/el1-elevenlabs-plan.md` (sahip 2 Aralık'ta 6 kararla onayladı) §10 PEL-1; sözleşme
[docs/ASISTAN-SES.md](../ASISTAN-SES.md). Saf: `src/server/asistan-ses/belirtec.ts` (HMAC-SHA256 belirteç, 2 saat, nonce, sürüm),
`matris.ts` (araç → yetenek; ayrı izin tablosu yok), `bicim.ts` (okunur para, enjeksiyon kırpma, kişisel alan atma, adaylar, dönem),
`bayrak.ts`, `elevenlabs.ts` (zod → ElevenLabs webhook aracı), `kapi.ts` (kapı ve çalıştırıcı; bağımlılıklar dışarıdan). Sunucu:
`varsayilan.ts` (kişi yeniden okunur; `withBranchScope` + `withBranchView`; Bugün ve bekleyen işler kişiyle: `todayFor`,
`pendingFor` src/server/assistant-reads), `ayar.ts`, `araclar.ts` (tek kaynak). Uç `src/app/api/asistan-ses/arac/[ad]/route.ts`.
İşlem geçmişi: `runViaAsistanSes`, görünüş `src/lib/activity-via.ts`. Kararlar: muhasebeci Bugün'ü açamadığı için `bugun_ozeti`
ona kapalı; `asilpos_durumu`, `urun_karliligi`, `zam_etkisi` yalnız yönetici; `ara` muhasebe.oku; çok şubeli daraltılmış kapsamda
şube adı zorunlu; bu kanalda zil okunmaz. Kişisel ücret (dört doğrulama turu ödeme ve serbest metin yollarında her seferinde
yeni sızıntı buldu; beşinci turda DAR İLK SÜRÜM, sözleşmede "Kişisel ücret"): `odemeler` ve `tedarikci_ozeti` (nakit planı
dahil) bu kanalda yok (`PANELDE_KALAN`; uç 404, ElevenLabs JSON'unda yok), Panel asistanında ve ekranda kalır; önceki turların
izin listesi (tam ad, Paraşüt, hatırlatıcı türü) ölü kod olarak kaldırıldı. `src/lib/kisisel-ucret.ts` yalnız bu kanalda: Bugün'ün
Ödemeler satırı yalnız sayı, kasa raporu ve kapalı gün notu, kontrol listesi sorun metni ve kasa çıkışının açıklaması yok
(`sesGunOlgulari`, `sesOdemeSatiri`); `ay_ozeti` yalnız ciro, mal maliyeti, toplam gider, kâr, marj ve ay sonu kâr tahmini;
`bekleyen_isler` yalnız sayı ve saat. Ortak süzgeç `bicim.ts` › `sesVerisi`: serbest metin alanları (not, açıklama, cashOutNote…),
"Not: …" parçası ve kasadan çıkan tutar (harcama, gunIcindeCikan, olması gereken ve sayılan nakit) her araçta düşer; panelin
kendi `not` metni yalnız `SES_METIN_ISTISNALARI`'ndaki araçlarda kalır (testle kilitli). MCP ve panel asistanının çıktısı ve
ekrandaki `reminderCategory` aynen (`isPayrollItem` / `maskPayroll` kalktı). Sürüm artmadı. Testler `tests/asistan-ses.test.ts`,
`tests/asistan-kisisel-ucret.test.ts`, `tests/asistan-ses-db.test.ts`.
## M-A3 (2 Aralık 2026): görünen eski adlar, kasa menü yolları ve derin bağlantı (dal m-a3-gorunen-eski-adlar)

Sahibin isteği #10 ve menü yönetimi A3: panelde "lafmaliyet" ve "ladmin" görünmez, AsilPOS'ta anılan menü yolları kasanın bugünkü ekran adlarıyla aynı olur. Sürüm 0.16.1, göç yok.
**Kararlar:** (1) yalnız görünen metin ve belge değişti; adresler (ladmin.laffogato.net), ortam değişkenleri (`LAFMALIYET_*`), tarayıcıdaki tema anahtarı, `yer: "ladmin"` gibi iç değerler,
günlük satırları ve kasa sözleşmesi aynen. (2) Kasa yolları tek yerde (`src/lib/asilpos/kasa-yollari.ts`), kasanın `sections.ts`, `IntegrationAdmin` ve `OkcAdmin` adlarından: Entegrasyon →
"Site ve Asil paneli", Şube → "Şube kimliği", Doğrula ve Cihazda gün sonu al → "Yazarkasa POS › Gün sonu (banka)". Kasada MK4-a'dan beri olmayan "Eski kasa dönemini çek" düğmesi
anlatımdan çıktı (çekim kendiliğinden). (3) Vercel'deki projenin gerçek adı eskisi gibi kalsa da metinler "Asil yönetim panelinin projesi" der. (4) Derin bağlantı kasanın
`panelUrunAdresi` sözleşmesine göre okunur (`kalem` = satış kalemi kimliği, `site` = site kalemi, `sube`); kalemin iki boyundan M boyu açılır; panelde olmayan kalem Ürünler listesinde
nota düşer; eski Uzaktan'ın `site-kalemi/<id>` yolu kasadan hiç gönderilmediği için eklenmedi. (5) Sabah e-postasının HTML alt notu değişti (konu ve düz metin aynı; test özetleri yenilendi).
(6) İnceleme düzeltmeleri: giden kutusu yolu iki adı birlikte söyler (kasa o ekranı siteye bağlı olmayan şubede "Asil paneli" diye gösterir; geçiş raporu ve "Panele geç" yalnız siteli şubede olduğundan "Site ve Asil paneli" kalır); siteye bağlı olmayan iki boylu kalemde M boyu `products.size` ile seçilir (slot yoksa boy belirler); bulunamadı notu çıkınca adresteki `kalem` ve `site` sorgusu düşer (`baglanti-temizle.tsx`, `history.replaceState`); sekme, uygulama ve manifest adı "Asil yönetim paneli" (tasarım A3; giriş ekranı ve e-posta konularındaki "L'Affogato" işletmenin adı olarak kaldı).
Koruma: `tests/gorunen-adlar.test.ts` (görünen metinde eski ad ve eski kasa yolu yok; her "Yönetim › …" yolu kasadaki bölümlerden biri), derin bağlantı testleri.


## TERİM-1 (2 Aralık 2026): sade adlar ve terim açıklaması (dal terim-1-sade-adlar)

Sahibin isteği: panelde "Karma nedir bu?" gibi teknik terimler sadeleşir, kalanlar üzerine gelince (telefonda dokununca) açıklanır. Sürüm 0.16.0, göç yok.
`src/lib/terimler.ts` (tek kaynak sözlük; `docs/TERIMLER.md` ondan üretilir), `src/components/ui/terim.tsx` (balon) ve `terim-core.ts` (yerleşim). **Kararlar:**
yalnız görünen metin değişti, iç değerler ve kasa sözleşmesi aynen (kasadaki "Panele geç", "Panele geçişi dene" adları tırnakta anılır); açıklama balonu sayfaya yalnız
açıkken yazılır (kapalıyken etiket adı ve sayfa metni kirlenmez; kapalıyken `aria-describedby` yok, klavyeyle odaklanınca balon açıldığı için okunur); `InfoTip`'e
dokunulmadı (simge balonu; `Terim` sözcüğün kendisi); EL1 (#284) ile aynı dosya olan `settings-client.tsx`'te yalnız İşlem geçmişi kartının açıklama satırı ve
içe aktarma satırı değişti. Sonraki: Z no, kümülatif, zayi/ikram ve KDV'li alt başlıklar gibi kalan terimler (PR açıklamasındaki envanter).

## GEÇ-Marina-b + c (2 Aralık 2026): şube fiyatı aynası ve sitenin kopyasının işareti (dal gec-marina-bc-ayna-isaret)

Tasarım `kasa-menu-panelden.md` §2.2 (ayna `source = 'site'`, her çekmede ve yazımın yanıtıyla), §2.3 madde 5, §5.3; P2'den ve P6'dan
devreden "GEÇİŞ Marina'dan önce kalanlar"ın iki kod maddesi. Saf kurallar `src/lib/menu/site-aynasi.ts` (`planSiteFiyatAynasi`,
`siteKopyaFarki`, `siteAdi`); sunucu `src/server/menu/sale-items.ts` (`mirrorSiteBranchPrices`, `mirrorSiteNames`, `touchSiteCopy`;
satış kalemi tablolarına yine yalnız bu dosya yazar); çağıran `applySiteList`, `replaceBranchRows`, `replaceSnapshotItem`
(hepsi menü kilidi altında). Belge [ASILPOS.md › Sitenin kopyasının aynası](../ASILPOS.md). Göç yok; kip değişmez; sürüm 0.15.0.
**Kararlar:** sitenin listesi tamdır, listede olmayan sitenin satırı (iptal) anı geçmiş olsa da silinir (inceleme: anı arada
geçen iptal aynada kalıp Marina'ya sitenin vermediği fiyatı veriyordu); boş liste koruması bütün yollarda tek yardımcıyla
(`aynaSilebilir`: tam çekmede liste boş, yazımın yanıtında ve bağlamada kopyada kalemin satırı yoksa hiçbir şey silinmez;
doğrulama: boş liste kopyayı boşaltınca yeniden bağlanan kalemin geçmiş satırları siliniyordu); panelin satırı hiçbir yolda
ezilmez ve silinmez (doğrulama: eski `devral` yürürlüğe girmiş panel satırını sitenin satırına çevirip Fiyatlar › Geçmiş'ten
siliyordu), aynı anda panel satırı varsa sitenin satırı bir milisaniye sonrasına yazılır (`AYNA_YAN_AN_MS`; birincil anahtar
iki satıra izin vermez; bağlı kalemin okuyucusu yalnız sitenin satırlarını okur, kasanın raporunda fark kalmaz; kasaya
yalnız o anki fiyat gider, göç ve okuyucu değişikliği gerekmedi; birincil anahtara `source` eklemek göç ve bağsız kalemde
eşitlik kuralı isterdi); yazımların yanıtı site saatini ilerletir (`advanceSiteClock`: kalem, ad ve şube fiyatı; ad
yazımında kalemin zamanı da), yazımdan önce alınmış liste aynadan yeni satırı silmez, adı geri almaz (iptalin yanıtı ve
site listesinin zamanını okumadan sonra alması dar pencere olarak belgelendi); bağlanan kalemin
satırları `syncSaleItems`'ta kopyadan aynı işlemde (`mirrorBoundItemPrices`); işaret yalnız kalemin satırı olan değişen şubede (`bumpBranchRevs`: şubeye özgü yazım, kalemin `rev`'i artmaz);
ad ve sitedeki kategori ya da sıra kalemin kendi alanıdır (`rev` + şubeler), kategori adı ve sitenin kategorileri yalnız
şubeler; ilk çekmede (kopya yokken) bütün bağlı kalemler bir kez işaretlenir (canlıda kopya var); `syncSiteMenu`'nün "daha
yeni liste uygulanmış" dalı sitenin kategorilerini artık yazmaz (sonraki uygulanan çekme yazar ve işaretler). **Kalan:**
Marina kasası güncel ve doğrulandı, saat sahibe (KALANLAR §4.5).

## KALANLAR güncellemesi (2 Aralık 2026 öğleden sonra)

[KALANLAR.md](../../KALANLAR.md) 2 Aralık 14:45 durumuna getirildi (yalnız belge); sıra, açık işler ve sahibin istekleri orada.

## P4 (2 Aralık 2026): menü işaretinin taşıyıcıları (dal p4-menu-isaret-tasiyicilari)

Tasarım `kasa-menu-panelden.md` §3.5 A ve B, §6.1, §11.1 P4. Saf kurallar `src/lib/menu/isaret-tasiyici.ts` (anahtar, hedefler, gövdeler,
günlük satırı), sunucu `src/server/asilpos/menu-isareti-tasiyici.ts` (`menuIsaretiniTasi` → `after`; şube başına birleştirme döngüsü,
hedef başına son başarılı işaret), çağıran `touchBranchMenu`. Sözleşme iki depodan doğrulandı: site `src/app/api/panel/menu/mark/route.ts`
(`{branch}`, panel anahtarı, 503/401/403/400/413), kasa `api/_menu-isareti.ts` (`{sube, isaret}`, `verifyPush`, 503 `not_configured`,
kasanın anahtarı 403). Uzaktan'ın kökü Merkez'inkiyle aynı kural (`uzaktanKoku`, `src/lib/yonetim-host.ts`). Sürüm 0.14.0 (main EX1 PR 10 ile 0.13.0'a çıktı).
İnceleme düzeltmeleri: her yazımın `after`'ı yalnız kendi dokunuşunu taşıyan turu bekler (tur başına söz, en çok 15 sn); sitenin
çekmesinin işlemi `isaretleriIslemdenSonraTasi` ile sarılı (iç içe `after`daki dokunuşlar işlem bitince kurulur, tur işlenmiş işareti okur).

## EX1-PR10b (2 Aralık 2026): sürüm 3 kapalı ay koruması ve metinler (dal ex1-pr10b-surum3-koruma)

PR 10 incelemesinde açık kalanlar, Aralık kapanmadan. Kural `src/lib/calc/legal-lock.ts`: kişinin bir aydaki anahtarı aralık, şube,
tür, ayın net / ek / yemek kartı / günlük ücreti (part-time'da bağlantı) ve tam zamanlıda ayın yasal bordrosunun yalnız maliyete giren
alanları (brüt, işveren SGK ve işsizlik, maliyet, tahmin işareti; asgari ücret istisnasında `gvHesap` değişse de rakam aynıysa kayıt
geçer; matrah başlangıcı motorun `legalFromOf`'u). Kaba anahtar (motorsuz: yılbaşından önceki aylar ve işe başlama ayı) kesininin üst kümesi.
Sunucu `src/server/staff-legal-lock.ts`: `legalLockBefore(tx, kimlikler)` (kapalı ay yoksa null) ve `assertLegalClosedKept(tx,
snap, kimlikler)` (yazdıktan sonra; şüphelide `loadModel({ scope: ALL_BRANCHES })`, sürüm 3 kapalı aylar `model.yasalBordroAt`).
Bağlı eylemler `saveStaff` (yeni kişi dahil), `endStaff`, `deleteStaffVersion`. Kapalı ay hesap kuralı tek yerde kaldı
(`hesap-kurali-surumu.test.ts`'in izin listesi değişmedi). Metinler: Ayarlar kartı `LEGAL_PREVIEW` (sonu kayıtlı sürüme göre:
sürüm 2'den geçişte "öteki tutarlar değişmez"), Maaşlar `nowLegal` (bu ay sürüm 3) notları, SGK oranı yönlendirmesi (`sgkOffLegal`)
sürüm 3 aylarını saymaz, Gelir-gider'in `legalStartAssumedText` uyarısı önce dönemin açılmasını söyler. Sürüm 0.14.1. Açık: Bordro ayarının (hesap dönemi başı, SGK işveren elle değeri) değişmesi kapalı sürüm 3
ayını hâlâ kaydırabilir; Ayarlar'daki "o oranla hesaplar" cümlesi (#284'ün dosyası) ve `docs/AYARLAR.md` §7 / `docs/SUBE.md`
kayıt tablosu sonra.

## EX1-PR10 (2 Aralık 2026): hesap kuralı sürümü 3, personel maliyeti yasal bordrodan (dal ex1-pr10-personel-bordrodan)

Plan §3 PR 10 (H1, H9). Sürüm 3 = sürüm 2 + personel maliyeti yasal bordrodan. `src/lib/bordro/payroll.ts`: `legalPayslip(net, ay,
cumPrev, { extras, overrides })` (yılın kural tablosuyla `payslipFromNet`; oranlar yıl ve elle değer başına önbellekte) ve
`legalCumPrev(önceki aylar, ay)` (aynı yılın tam ay bordroları sırayla). Motor: `yasalBordro(ay) = calcVersionOf(ay) >= 3`;
`legalInputOf(kişi, ay)` sürüm 3 ayında tam zamanlıya `{ ay, cumPrev, overrides }` verir, `personnelSummary` ve `staffCost`
`legal` seçeneğiyle brütü, kesintiyi (brüt − net), işveren paylarını ve maliyeti (`slip.cost`, ek ödeme ve yemek kartı dahil)
bordrodan alır; sürüm 1/2 nesnesi bit düzeyinde aynı (`legal` alanı yok). Kümülatifin ilk ayı: yılbaşı, hesap dönemi başı
(`tax.settings` › periodStart; veri kümesine `payrollSettings`) ve kişinin işe başlama ayından en geç olanı; işe başlama ayı boşsa
şubesinin ilk satış ayı (Tümü'de `byBranch`, şubede şubenin ayı: Tümü = Σ şube; işletmenin ayı şube ayrımını bozardı) ve varsayım rakamı
etkiliyorsa `personnel:employer` hücresine uyarı (`legalStartAssumed`; yılın bordro değerleri açıklanmadıysa "tahmin" uyarısı da). Gelir-gider hücre bileşimi sürüm 3'te "gelir ve damga vergisi kesintisi" ve kural notunu yazar. Maaşlar:
satıra `legal` bağlamı, ekran `staffCost`'u aynı bağlamla çağırır; SGK oranları sürüm 3 ayında salt okunur; çalışma kitabının
Personel sekmesi notu sürüm 3'te kuralı söyler. Ayarlar kartı ve PAST_NOTE sürüm 3'ü anlatır (muhasebe paketi cümlesi #286'nın
metniyle kaldı). Testler: `tests/personel-bordro-surum3.test.ts` (planın referans tutarları, gün oranı,
yıl ortası başlama, Maaşlar Brüt = motor brüt, sürüm 1/2 bit düzeyinde aynı, Tümü = Σ şube); `hesap-kurali-surumu.test.ts`
(calcVersionOf dört kullanım; "yalnız sürüm 2 ve üstü değişir" testi sürüm 2'yle), `tek-kurus-surum2.test.ts` (sürüm 3 personel
dışı sürüm 2'yle aynı ve kuruş kuralları). Ölçüm (salt okur) `scripts/olcum/ex1-pr10-personel.ts`; sonuç depo dışında. Göç yok;
hesap sözleşmesi değişmedi. Sürüm 0.13.0. Etkinleştirme (Aralık'tan `hesapSurumu = 3`) sahibin onayıyla ayrı veri adımı.
İnceleme düzeltmeleri: Ayarlar önizlemesi (`impact.ts`) `payrollSettings` ve şubelerin `firstSalesMonths`'unu taşır, sürüm 3'te Genel bakış'la
aynı (`tests/ayni-rakam.test.ts`); Maaşlar'ın kesinti etiketi ve ipuçları ile çalışma kitabının Personel sütun başlıkları sürüm 3'e
göre. Açık kalan (etkinleştirmeden önce sahibe söylenecek): işe başlama ayı, şube ya da ilk satış ayı değişince aynı yılın kapanmış
sürüm 3 aylarının kümülatifi değişir, kayıt bunu reddetmiyor (ayrı PR); Tümü = Σ şube personel hücrelerinde tam ayda kuruşu
kuruşuna, süren ayda 1 kuruş ayrılabilir (sürüm 2'den kalan; ayrı PR'da `sumKurus`).

## Hesap kuralı sürümü metni (2 Aralık 2026; dal hesap-kurali-metni)

`src/app/panel/ayarlar/calc-version-card.tsx` açıklamasından "Muhasebe paketi bu kurala henüz geçmedi" kalktı (EX1 PR 11c, #276);
`tests/hesap-kurali-surumu.test.ts` yeni cümleyi ve eskisinin yokluğunu denetler. Sürüm 0.12.1; rakam değişmez.

## ST1-AI (2 Aralık 2026): stok paketi 2, fatura kalemine yapay zekâ önerisi (dal st1-ai-fatura-kalemi-onerisi)

Sahibin 2 Aralık isteği ("sistem faturaları tarayıp fiyatları falan bulsun"); model seçimi ana oturumun: önce `claude-haiku-5-5`,
gerekirse bir kez `claude-opus-5-5` efor medium. Saf: `src/lib/invoice-line-ai.ts` (istem: yalnız kalem adı, miktar, birim, birim fiyat,
tedarikçi ve hammadde listesi; kalemin metni veri, istem enjeksiyonu kuralı; şema `LineAiRaw`; `validateLineAnswer`, `lineProblems`,
`lineSuggestionView`). Sunucu: `src/server/invoice-line-ai.ts` (`suggestInvoiceLine`: kapılar, "soruluyor" satırıyla kalem başına bir kez,
`cheapFirst` ile Haiku → Opus, `extractLine` üzerinden `ai_calls`; `applicableLink`), eylemler `src/server/actions/invoice-line-ai.ts`
(Uygula = Paraşüt `saveProductLink`), ekran `src/components/panel/line-ai.tsx` (Eldeki stok › Bekleyen girişler, Paraşüt bekleyen
ürünler), Ayarlar anahtarı `ai.settings.invoiceLineAi`. Göç 0113 (`invoice_line_suggestions`). Sürüm 0.12.0. Kararlar: Paraşüt'te
"Hepsini tara" yok (oradaki "AI ile öner" toplu işi var), yalnız satır başına Öner ve kart; ret ve geçersiz yanıt saklanır (ücretlendi,
yeniden sorulmaz), geçici hata ve sınır saklanmaz.

## SE6-panel (2 Aralık 2026): kasa bağlantı yanıtına şube özellikleri, garson (dal se6-baglanti-ozellikler)

Kasa hattı Ş-E6 için panel payı. `src/lib/asilpos/baglanti-ozellikler.ts` › `baglantiOzellikler(şube)` (saf; `hasFeature(şube, "garson")`,
şube null ise null) ve `src/app/api/panel/pos/baglanti/route.ts`: yanıta `ozellikler: { garson }` yalnız eklenir; değer imzadaki anahtarın
şubesinin (`caller.branchId`; sorgudaki `sube` değil), uçta zaten okunan `getBranch` sonucundan (yeni sorgu ve yeni hata yolu yok); `surum`
özeti, `platform`, `menu`, `modpos` ve günlük satırı aynen. Testler: `tests/asilpos-baglanti-ozellikler.test.ts`,
`tests/kasa-baglanti-ozellikler-db.test.ts`; yanıt anahtarlarını sayan dört veritabanı testi ve üç kaynak denetimi `ozellikler`i kabul etti.
Sürüm artmadı (kullanıcıya dönük etki kasa PR'ıyla). Belge: docs/ASILPOS.md › Şube özellikleri (2 Aralık 2026).

## ST1-5a (2 Aralık 2026): stok paketi 1, ortalama maliyet, fatura→stok şube ayarı, geçmiş dönem raporu (dal st1-5a-stok-paketi)

Kaynak: `lafmaliyet-ekler/stok-sayim-kasim-kesif.md` §3.3, §4.2, §6 (PR-1 + PR-2 + ST1-6c). Saf: `src/lib/stok-defteri/kabul.ts` (ayarın
tarihli kuralı, kabul ayrımı), `donem.ts` (rapor çekirdeği), `eldeki.ts` (`weightedAvgUnitCost`, `lastEntryCost`, `recipelessCounted`),
`baslangic.ts` (`sheetCounts`, `incompleteCountOf`, eksik sayım iletisi). Okuyucu: `stok-defteri-giris.ts` (ayar + kabul; ayar hiç
kapanmadıysa satırlar aynı dizi), `stok-defteri-donem.ts` (rapor; modelin ay satışı + reçete + zayi), `stok-defteri.ts` (görünüm
alanları). Eylemler `src/server/actions/stok-defteri.ts` (`zeroRemainingCounts`, `undoZeroFill`, `acceptInvoicesToStock`,
`pullInvoicesNow`) ve `branch-settings.ts` (`saveInvoiceToStock`). Kararlar: kabul edilen fatura **kabul gününden** girer (geçmiş zıplamaz);
ayar tarihi **faturanın tarihine** bakar; ayar kartı "şubeye fatura geliyor" (`invoiceSourceOf`: hesap ayarlı VE hesap şubenin kendisi ya da
şubeye seçilmiş fatura var) olunca görünür, bugünkü canlıda Marina'da görünmez; geçmiş dönem raporunda faturayla giren ayara bağlı değil.
Göç 0112 (`stock_invoice_accepts`, `stock_count_zero_fills`; yalnız ekleme). Sürüm 0.11.0. Gelir-gider ve kapalı aylar değişmedi.
Testler `tests/stok-defteri-paket.test.ts`, `tests/stok-defteri-paket-db.test.ts`.

## KALANLAR 1 Aralık (1 Aralık 2026): durum belgesi (dal kalanlar-1-aralik)

Yalnız belge: [KALANLAR.md](../../KALANLAR.md) 1 Aralık 14:20 durumuna getirildi (30 Kasım 21:00'den beri birleşenler, açık PR yok,
`PLAN-1-ARALIK.md` sırası, tamlık denetiminin eksikleri, sahipte, bugünkü kararlar, takvim). Eşikler: 5 saatlik %96, haftalık %98
(KALANLAR güncellenir); sahip "önerilerinle devam" der, yalnız geri alınamayan, canlı kesinti, para ve parola adımında sorulur.
Bu notta ve YAPILACAKLAR.md'de biten işlerin "Sıradaki" cümleleri düzeltildi. Sıradaki: ST1-1 (panel), GERİ1 (kasa), DS-1, DS-2,
EX1 PR7/8/10. Kod, göç ve rakam değişmedi.

## SA-1 (2 Aralık 2026): şube ayrımı 1, yeni kaydın şubesi ve açılış öncesi kayıtların toplu ataması (dal sa1-yeni-kaydin-subesi)

Denetim `lafmaliyet-ekler/sube-ayrimi-denetim-2-aralik.md` PR-1. Saf kural `costBranchDefault` / `costBranchFormDefault`
(`src/lib/branches.ts`): şube seçiliyken o, "Tümü"de tek etkin fiziksel şube o, birden çoksa sorulur; işletme geneli yalnız açık
seçimle (`isletme`). Sunucu: `checkedBranch(…, fresh)` (sabit gider, yatırım), `saveReminder`, `currentExpenseBranch` /
`formBranch` (harcama, cari), asistan `expenseBranch` + onay kartı `branchId`. Formlar: Giderler (sabit gider, yatırım), Ödemeler
(hatırlatıcı), Aylık harcamalar, Tedarikçiler (gider yaz). `newInvoiceBranch`: tedarikçi varsayılanı önce, tek şubeye bağlı hesap sonra.
Araç: `src/lib/branch-backfill.ts` (saf), `src/server/branch-backfill.ts` (önizleme, uygula, geri al; toplu kimlik
`integration_state` › `sube.toplu-atama:<kimlik>`), `src/server/actions/branch-backfill.ts` (yalnız yönetici), Ayarlar kartı
`backfill-card.tsx` + `backfill-client.tsx`. Göç 0111 `kasa_gider_sube`. Düzenle penceresi: `src/lib/editor-key.ts` anahtarı; canlıdaki
karışıklık gerçek ekranda yeniden üretilemedi, önlem olarak `useId` alan kimlikleri ve sayfa gizlenirken pencereleri kapatma (kök neden doğrulanmadı).
İnceleme düzeltmesi: belirsiz adaylar işaretsiz gelir (`review`). Sürüm 0.8.4. Sıradaki: PR-2 (0.9.0), PR-3 (0.9.1).

## SA-2 (2 Aralık 2026): şube ayrımı 2 ve 3, işletme geneli kayıtlar yalnız not (dal sa2-sube-secili-yalniz-sube)

Denetim `lafmaliyet-ekler/sube-ayrimi-denetim-2-aralik.md` PR-2 ve PR-3. `src/lib/branch-view.ts`: `ortak_gider` etiketi "İşletme geneli
kayıtlar", bütün varsayılanlar `sube`, `sharedRecordsShown`, `sharedRecordsNote`, `companyWideScreens` / `companyWideMarkText` (seçici
altındaki işaret). `src/server/branch-scope.ts` › `sharedShownFor(kapsam)`: "Tümü"de ve tek şube açıkken evet, tek şubede alanın
kipiyle. `invoiceScopeWhere(kapsam, işletmeGeneli = true)`, `invoiceInScope(…, işletmeGeneli)`, `isCompanyWide`. Okuyanlar: `loadUpcoming`
(`sharedHidden`; `scopeUpcoming`/`upcomingPlace` yeni "not" yeri), `loadModel` (faturalar), `loadSupplierLedger` (`sharedHidden`,
`sharedCariHidden`, `branchAccountOf(…, { sharedInvoices })`), `loadAreaCashPlan` (`hideSharedFlow`), `loadPurchaseLots`,
`loadRecentPaid`, `heldCounts`/`loadHeldRecords`, `loadInvestments`, `loadFixedForReminders`, `loadCariExport`, `unlinkedProducts` /
`countUnlinkedProducts` / `countStockOnlyReview`, komisyon sayfası (`COMPANY_REPORT_NOTE`), Faturalar (`sharedInvoiceCount`, çip),
bağlantı cevapları (`sharedPaymentsAnswer`, `sharedCariAnswer`: yalnız sayı). Kayıt defterleri: `recentNotifications`, `closedInfoRows`,
`loadStaffLateEdits`, Ayarlar › İşlem geçmişi şube kipinde yalnız şubenin; bulgular notu (Tutarlılık, dışa aktarım); `digestItemInGroup`
şubesiz kalemi şube grubuna vermez. Kararlar: harcama kayıtları veri kümesine gelmeye devam eder (motor bilgi satırı için okur, ekranlar
listelemez); kip tek alanda (`ortak_gider`) tutuldu, ekranın kendi alanı firma kipindeyse okuma zaten "Tümü". Göç yok. Sürüm 0.10.0.

## EX1-PR11c (2 Aralık 2026): muhasebe paketi ve çalışma kitabı motorun yuvarlanmış değerinden (dal ex1-pr11c-paket-motor)

Plan §1 madde 5: dışa aktarım ve muhasebe paketi kendi yuvarlamasını yapmaz. `money.ts`'e `surum1Kurus` (sürüm 1 dalı, düz
`Math.round(v × 100) / 100`, −0 korunur), `ayKurus(tek, v)` ve `ayToplam(tek, liste)` eklendi; motor `tekKurusAt` (= `tekKurus`)
dışa verir (`hesap-kurali-surumu.test.ts`'in src listesi genişlemedi). Paket: `PackageData.tekKurus` (yükleyici
`model.tekKurusAt(month)`), özet ve sekme toplamları `ayToplam`; satır tutarları geldiği gibi. Çalışma kitabı: `subtotal`
(Ürün Kârlılık, Cari hareketleri, Faturalar TOPLAM'ı) `ayToplam`; Faturalar satırının Net / tevkifat / ödenen KDV / panelde
ödenen hücresi faturanın ayının kuralıyla `ayKurus`; Aylık Alımlar ay sütunu ayın kuralıyla, satır toplamı (bir ay bile sürüm 2 ise)
yazılan hücrelerin `sumKurus`'u; Gelir-Gider yıl sütunu `aylarToplami` (sürüm 1 ayları ham, sürüm 2 ayları `sumKurus`); yatırım
toplamı dosyanın ayının kuralıyla. İnceleme bulguları: (1) Aylık Alımlar'ın kalem kalem farkı ve mal maliyeti tek kuruş ayında
motorun yuvarlanmış mal alımından (`purchase:*` hücrelerinin `sumKurus`'u), ham `goodsPurchases`'tan değil; (2) `aylarToplami`
`money.ts`'e taşındı, ekranın Gelir-gider yıl sütunu (`page.tsx` `totalOf`) da onu kullanır: kuruş altı elle girişte ekran ile
kitap ayrışmaz (sürüm 1'de ham toplam, bit düzeyinde aynı). Gelir-gider kartlarının yıl toplamı (`insights.ts` `yearTotals`) ham
kaldı. Karakterizasyon: `tests/fixtures/paket-kitap-surum1.json` bu PR'dan
önceki kodla üretildi (tohum ve yarım kuruşlu sınır kayıtları, dört ay; bütün sayı hücrelerinin sha-256'sı ve değişen sekmelerin
hücreleri `String(v)` ile); eski `packageSummary` testte referans. Kapalı ay çıpası ve golden değişmedi. `surum.test.ts`'in sabit
"1 Aralık 2026" beklentisi biçim denetimine çevrildi. Sürüm 0.8.3. Göç yok. Sıradaki: EX1 PR 10; sürüm 2'nin etkinleştirilmesi
sahibin onayıyla.

## MK4-c (2 Aralık 2026): eski kasa veri yükleme ekranları kalktı (dal mk4c-eski-kasa-yukleme-kaldir)

Sürüm 0.9.0 (kaldırılan ekranlar kullanıcıya dönük). Tasarım: [modpos-veri-aktarimi.md](modpos-veri-aktarimi.md) §1.2 (R/W tablosu),
§5.4 (b4'ün yalnız ekran kısmı öne alındı), §8-5. Kalkanlar: Satışlar › dosya yükleme / yapıştırma / "Ayı temizle" (`importSales`,
`parseSalesFile`, `clearMonthSales`, `ImportCard`, `previewMatches`, `replaceConfirm`, `salesFileProblem`; yerine salt okunur
`LegacyListNote`), Ayarlar › Eski kasa geçmişi (`modpos-gecmis-card/-client`, `actions/modpos-gecmis.ts`, `parseModposImport` ve
yazma/geri alma işlevleri, `modposKasaSatiri`, `loadModposKasaDurumlari`), Site menüsü › Eski kasa adları (`site-names.tsx`,
`applySiteNames`, `undoSiteNames`, toplu kayıt okuyucusu ve geri alma; tek kalemlik `renameSiteItem` kaldı). Kalanlar: veri ve
okumalar (`loadImportedDays`, `listModposImports`), uç, Kasa ekranı, Komisyonlar, ay yedeği ayarı, Günlük işler'in eski adımı.
Testler: yazıcı yardımcıları `tests/helpers/eski-liste.ts` ve `eski-gun.ts` (DB testleri eski eylem yerine veriyi doğrudan kurar),
`tests/mk4c-yukleme-kalkti.test.ts` (kaynak taraması), `tests/mk4c-modpos-gunler-bayt-db.test.ts` (uç gövdesi SHA-256, kaldırma
öncesi kodla alınmış). Karar: sözleşme gereği `MODPOS_NAME_LIST` ve `planRenames` yerinde (çağıranı yok; sitenin menü sözleşmesinde
`modpos` alanı yok, kod doğrulandı: yalnız bu liste taşıyor). Göç yok. Sıradaki: MK4-b2.

## MK4-b1 (2 Aralık 2026): panelde eski kasa metinleri (dal mk4b1-eski-kasa-metinleri)

Yalnız metin, sürüm 0.8.2: [modpos-veri-aktarimi.md](modpos-veri-aktarimi.md) §5.1 ve [envanter](modpos-veri-aktarimi-envanter.md) §1–§2.
Kasa adı değişmezi `src/lib/asilpos/kasa-adi.ts`'te tek yerde ("Eski kasa"); kodu okuyarak doğrulandı: değer veritabanına yazılmıyor,
kasaya, siteye, mobil uygulamaya, e-postaya ya da dışa aktarım dosyasına yapısal alan olarak gitmiyor (yalnız okunacak metin olarak
e-posta, WhatsApp, Excel ve asistan cevabına giriyor), karşılaştırması yalnız `kasaNameFilter` ve `combineTillPos`'ta; bu yüzden iç
değer de değişti, saklanan değerler (`pos_source = 'modpos'`, `source: "modpos"`, `kaynak` değerleri) olduğu gibi. Kalkanlar: Kasa gün
görünümünün Karşılaştırma bölümü, "farklı" rozeti ve uyarısı, föy uyarı / belgede olmayan alan / ham XML / gün açıkken alındı kartları,
Ayarlar'daki "dönemini çek" yönlendirmesi. Ölü kalan saf yardımcılar (`compare.ts`, `cash-modpos.ts`) b4'te silinir. Sıradaki: MK4-b2.

## MK4-b tasarımı (1 Aralık 2026): ModPOS'un görünen izleri ve verisinin panele alınması (dal mk4b-modpos-veri-tasarim)

Yalnız belge: [modpos-veri-aktarimi.md](modpos-veri-aktarimi.md) ve [envanter eki](modpos-veri-aktarimi-envanter.md);
[modpos-kaldirma.md](modpos-kaldirma.md)'ye "Aşama 2b" bölümü eklendi. Sahibin sözü (1 Ara 19:20): "ModPOS ile ilgili verileri al ve
tamamını, ModPOS ile ilgili ne varsa kaldır." Koddan çıkanlar: ModPOS tablolarını yalnız kasaya giden `modpos-gunler` ucu, Kasa ekranının eski
günleri, Komisyonlar ve (ay yedeği açıkken) ay rakamı ile Bugün kartı okuyor; Gelir-gider/Satışlar/Analiz okumuyor; kapalı ay çıpası tohumla
çalıştığı için tablo taşımasını göremez (canlı kopyada ayrı rakam dökümü şart). Hedef `cash_reports` değil üç yeni `legacy_till_*` tablosu.
Plan: MK4-b1 metinler, b2 tablolar ve kopya (çift yazma), b3 okumalar, b4 eski okumalar ve içe aktarma ekranı; MK3 tablo silme sahibin
"evet"iyle. Sahibe 6 soru §8'de. Sıradaki: MK4-b1.

## ST1-3 (1 Aralık 2026): sürekli stok, fatura girişi (dal st1-3-fatura-girisi)

Saf `src/lib/stok-defteri/giris.ts`: `invoiceMoves` (fatura + malzeme başına birleşir, bedava satır birim maliyeti düşürür,
eksi miktar `iade`, tutarı eksi satır girmez; stok değerlemesinin `buildLots`'uyla aynı kural), `mergeMoves`, `supersedeManual`
(§8.4), `buildPendingEntries` (yedi bekleyen türü). Okuyucu `src/server/data/stok-defteri-giris.ts` (`loadLedgerInflows`):
giriş satırları `queryLotRows` ile, stok değerlemesinin `queryPurchaseLots`'uyla aynı sorgu ve `stockLotLineWhere` süzgeci
(ikisi `purchase-lots-query.ts`'te tek yerde); kapsam yalnız şubenin faturaları ve dönemin günleri. `loadLedgerView` çıkış ve girişi
tek hareket kümesinde yürütür; eldeki stok = başlangıç + giren − düşen, hareket geçmişinde fatura kaynağı (tedarikçi, numara,
Faturalar'a bağlantı), Bekleyen girişler kartı. Göç yok; Gelir-gider, `engine.ts`, `stock-estimate.ts`, Tahmini stok ve kapalı ay
çıpası değişmedi. Sürüm 0.8.0. Sıradaki: ST1-4 (faturasız giriş: Mal girişi, Transfer, Düzeltme).

## ST1-2 (1 Aralık 2026): sürekli stok, satış düşüşü (dal st1-2-satis-dususu)

Saf `src/lib/stok-defteri/cikis.ts`: `recipeOnDay` (§5.7: önceki son sürümün `after`'ı, yoksa sonraki ilk sürümün
`before`'u, o `create` ise `after`'ı, hiç sürüm yoksa bugünkü reçete; seçilen boşsa sonradan yazılan ilk dolu reçete; sürümün
günü iş günü, 05:00) ve `ledgerOutflows`
(satış × reçete + `fire` hareketi, ürüne özel fire ve Ambalaj istisnası satışın ayıyla; zayi / ikram / iptal
`panelWasteCounts` ile; online ay kaydı kapsadığı günlere bölünür; HİZMET ve eski ürün düşmez; bekleyen satış). Okuyucu
`loadLedgerOutflows` (kaynaklar `src/server/data/stock-sources.ts`; ürün okuma anında bağlanır), eldeki stok başlangıç −
düşüş, hareket geçmişi `?malzeme=`. Birimi değişen malzemenin hareketleri bakiyeye katılmaz. Tahmini stok (K10) ve
Gelir-gider değişmedi; göç yok. Sürüm 0.6.0. Sıradaki: ST1-3 (fatura girişi).

## EX1-PR7 (1 Aralık 2026): para yuvarlaması tek yerde, money.ts (dal ex1-money-ts)

`src/lib/money.ts` para yuvarlamasının tek yeri: `kurus`, `toKurus`/`fromKurus`, `sumKurus` (tamsayı kuruşta toplar),
`ayniTutar` (|a − b| < 0,005), `dagit` (en büyük kalan). Kural §12 "Yuvarlama yeri" ([hesap-sozlesmesi.md](../hesap-sozlesmesi.md)):
kuruş, yarım kuruş sıfırdan uzağa, tolerans `max(1e-6, |v| × 100 × 1e-14)` (1 milyon TL'ye dek bordronun `r2`'siyle bit düzeyinde
aynı), −0 → 0. Taşınanlar: `calc/engine.ts` `kurus` (eski +1e-7; ayrışma yalnız ×100'ü yarım kuruşun 1e-6..1e-7 altında kalan
değerde, 2 ondalıklı kart × en çok 4 ondalıklı POS oranında hiç oluşmaz, testli), `bordro/rules.ts` `r2` (yeniden dışa
aktarım), `rules-2027.ts` `r2`, `cari/balance.ts` `EPS`. **Taşınmayanlar ve neden:** `staff-advances.ts` `round2`
(`Number.EPSILON`; yalnız ≈2 TL altında tolerans gibi davranır, büyük tutarda düz Math.round'a döner: 2,135 → 2,13, `kurus` 2,14) ve `modpos/z.ts` `round2` (düz) PR 11'de, karakterizasyonla.
`tests/para-yuvarlama-yasagi.test.ts` yeni yerel kopyayı (r2/round2/kurus tanımı, satır içi `Math.round(x * 100) / 100`,
toleranslı biçim) kırmızı yapar; izin listesi 150 satır (PR 11a/11b/11c/11d, "PR 11", "dış sistem", "para değil" etiketli) ve
yalnız küçülür. Sürüm 0.5.1. Kasa deposunda `docs/hesap-sozlesmesi.md` ve SHA sabiti eş PR ister. Sıradaki: EX1 PR 8.

## EX1-PR9 (1 Aralık 2026): sürüm 2, motorda tek kuruş politikası (dal ex1-surum2-tek-kurus)

Motor yalnız `tekKurus(ay)` (= `hesapSurumuAt(ay) >= 2`) ile dallanır; sürüm 1 dalları (bugünkü ham yol) silinmez. `pnlMonth`:
`auto()` ve öteki hesaplanan hücreler (`purchase:*`, `expense:*`, `commission:*`, `site:*`, devir) çıkışta `kurus`, elle değer aynen;
bölüm toplamları `addSection` ile biriken parçalardan `sumKurus`; `cogs`, `expenses`, `profit`, `revenueTotalNet`, `shared.total`
`sumKurus`. `kartsizAyPosOf` kuruş, `posCommission` ve `kartsizAyPos` `sumKurus` ("Tümü" = Σ şube). `posNet` byDay olmayan
dalı `net = kurus(…)`, `vat = ciro − net` (byDay dalında `r2` yerine `kurus`). H7: `exactTillShare` ile kasadan gelen banka ve
kartlı pay tutarlardan (Σ banka ÷ Σ ciro; `cash-month.ts` 4 ondalıkla üretmeye devam eder, sürüm 1 ve gösterim için), elle oran
aynen. Satışlar `monthSales`: kasa kartı olmayan ayda `dagit(kartsizAyPos(ay), satır cirosu)`; ciro girilmemişse satır formülünün
toplamı kuruşa yuvarlanıp paylaşılır. Karar: `hesap-kurali-surumu.test.ts`'in src dosya listesi genişlemedi (sürüm yalnız `engine.ts`'ten okunur). Satışlar'ın kartlı dalı (`pos × ciro ÷ liste`) ve Genel bakış'ın teorik sabit gider
kırılımı ile `byBranch` ham bırakıldı (görev kapsamı: kartsız dal). Muhasebe paketi ve çalışma kitabı yıl sütunu değişmedi
(PR 11c); ay hücreleri ekranla aynı değer. Ayarlar kartının metni sürüm 2'yi anlatır. Testler: çıpa ve golden DEĞİŞMEDEN;
`kart-komisyonu-tumu` ve `hesap-uyumu-faz1` eski beklentileri "sürüm 1"; yeni `tek-kurus-surum2.test.ts`; `hesap-kurali-surumu.test.ts`
güncellendi; `hesap-sozlesmesi.test.ts` SHA sabiti yeni (kasa eş PR'ı gerekli, ana oturum açar). Sürüm 0.8.1. Etkinleştirme
(Aralık 2026'dan itibaren `hesapSurumu = 2`) sahibin onayıyla ve PR 11c'den sonra. Sıradaki: EX1 PR 10.

## EX1-PR8 (1 Aralık 2026): hesap kuralı sürümü altyapısı (dal ex1-hesap-kurali-surumu)

`hesapSurumu` ay bazlı ayar anahtarı (`MONTH_SETTING_KEYS`; tamsayı 1..3, taban `BASE_MONTH`'ta 1, `DEFAULT_SETTINGS` 1;
`VERSION_KEY_INFO` etiketi "Hesap kuralı sürümü"; metin "sürüm N"). Kurallar `versionChangeProblem` (saf) ve `applySettingChange`:
yalnız "şu aydan itibaren", önceki aydan küçük ve sonraki kayıtlı sürümden büyük değer reddedilir, kapalı aya düşen giriş
mevcut `closedMonthIn` ile reddedilir; "Geri al" düşen listeyle sürüm yazamaz (`nonDecreasing`). Ekran: Ayarlar › Hesap kuralı
sürümü (`calc-version-card.tsx`, `EffectivePicker modes={["from"]}`; eylem `saveCalcRuleVersion` `requireAdmin`); genel ayar
formunun şemasında ve `fields.ts`'te yok. `settingsFromRows` `settings` tablosundaki bir `hesapSurumu` satırını okumaz (taban
hep 1). Motor `stOf(ay).hesapSurumu`'nu `hesapSurumuAt(ay)` ile dışarı verir; hiçbir kural dallanmaz (test kaynaktaki
kullanımları sayar ve dosya listesini sabitler: PR 9 listeyi bilerek genişletir). Göç yok (`setting_versions.key` serbest
metin). **Kapalı ay çıpası ve golden değişmedi.** `docs/hesap-sozlesmesi.md`'ye dokunulmadı (kasa ile SHA eşitliği). Sürüm 0.7.0.
Etkinleştirme (PR 9) hesabı oturmuş ama Dönem kapanışına alınmamış ayları sunucuda korumaz (docs/AYARLAR.md §5, §7): veri adımında
önce kapanış kontrol edilir. Sıradaki: EX1 PR 9.

## ST1-1 (1 Aralık 2026): sürekli stok, defter ve başlangıç (dal st1-1-stok-defteri)

Saf çekirdek `src/lib/stok-defteri/` (türler, FIFO yürüyüşü: en eski önce, aynı gün giriş önce, eksik parti ve sonraki
girişin kapatması, iade en yeniden; birimler; başlangıç sayımı; eldeki stok), göç 0110 (`stock_ledger_periods`,
`stock_ledger_moves`; yalnız ekleme; daha eski dönem eklenmesini ve başlangıcın değişmesini tetik reddeder), okuyucu
`src/server/data/stok-defteri.ts`, eylemler `startStockLedger` / `stopStockLedger` (yalnız yönetici), ekran
`/panel/sayim/eldeki` (Stok sayımı başlığında "Eldeki stok"; yalnız başlangıç bakiyesi). Açılış Stok sayımı'nın şube
kipindeki FIFO katmanları: açılış değeri = şubenin Stok sayımı tutarı. Rakam üreten tablolara yazılmaz; kapalı ay çıpası
ve golden değişmedi. Sürüm 0.3.0, [STOK-DEFTERI.md](../STOK-DEFTERI.md). Sıradaki: ST1-2 (satış düşüşü).

## ST1-tasarım (1 Aralık 2026): sürekli stok (dal surekli-stok-tasarimi)

Yalnız belge: [surekli-stok.md](surekli-stok.md). Kararlar K1–K10 (başlangıç Kasım 2026 ay sonu sayımı, türetilen defter +
sayımda mühür, FIFO, beklenen stokta genel fire, eksi stoğa izin, Gelir-gider değişmez, şube başına, kör sayım, Tahmini stok
ve Kaçak raporu bir paralel ay yerinde). Yeni tablolar (ST1-1 ve ST1-4'te): `stock_ledger_periods`, `stock_ledger_moves`,
`stock_entries`; `stock_receipts` adı kullanılmaz (0089'da kalktı). Satış günündeki reçete: önceki son sürümün `after`'ı,
yoksa sonraki ilk sürümün `before`'u (§5.7). Personel defterin miktarını görmez, yalnız rozet (K9). Sıradaki: ST1-1 (defter
ve başlangıç); bağımlılığı EX1 PR 2 (#258) birleşti. Sahibe sorulacaklar belgenin §19'unda (varsayılanla yürür).
## DS1 (1 Aralık 2026): dışarıya satış tasarımı (dal disariya-satis-tasarimi)

Yalnız belge: [disariya-satis.md](disariya-satis.md). Sahibin kararı (1 Ara 09:50): bağımsız işletmeye ayrı panel ve ayrı
veritabanı (model A), franchise bizim panelde şube (model B, Ş-E8); 13:30 sorusu ("başka şubelere de satacağım, e-ticaret
olmayacak") §2'de yanıtlandı. Koddan çıkan açık: kasanın tohumu (`server/db/seed.ts`) her yeni kasaya L'Affogato menüsünü,
köşk planını ve karaokeyi yüklüyor, o ürünler sitesiz kasada düzenlenemiyor; masa QR'ı `laffogato.net/masa/`; panel sitesiz
şubeye `panel` kipini kapatıyor (tasarımdaki "doğuştan panel" koda geçmemiş). Sıradaki: DS-1 (panel, Ş-E9) ve DS-2 (kasa,
Ş-E9); sonra DS-4/5/6 (franchise), model A işleri ilk kiracı belli olunca (DS-8 → DS-12). Sahibe 6 soru §7'de.

## DS-1 (1 Aralık 2026): sitesiz şube, panel payı (dal ds1-sitesiz-panel)

Ş-E9'un panel payı ([disariya-satis.md](disariya-satis.md) §5 › Durum; panel 0.4.0). `siteScopeVisible(kapsam, şubeler)`
(`src/lib/branch-features.ts`) tek soru: sitesiz şube seçiliyken site öğeleri ve site sözü yok (Ürünler, ürün kartı, Yeni ürün,
Site menüsü, Siparişler; fiyat bildirimi `priceReminder(…, { siteVisible })`). Kip: yeni sitesiz şube `panel` ile doğar
(`yeniSubeKipiniYaz`, şube ekleme işleminin içinde); kasası kurulu olmayan sitesiz şube raporsuz `panel` (`panelRaporsuz`,
eylem ve kart); kurulu kasalı sitesiz şube bugünkü gibi reddedilir. Kurulum kodu ve kasa açılışı yanıtına üst düzeyde `site`
ve `kip` (`kurulumKipi`; yalnız ekleme). Göç yok. Testler: `tests/sitesiz-sube.test.ts` (tarama), `tests/kasa-menu-ucu.test.ts`,
`tests/menu-gecis-raporu-db.test.ts`, `tests/kasa-acilis-db.test.ts`. Sıradaki: DS-2 (kasa payı: menüsüz tohum, kurulumda `panel`).

## SÜR1 panel (1 Aralık 2026): sürüm 0.2.0 ve sürüm notları (dal surum-0-2-0)

Sahibin 1 Aralık 10:05 isteği ("sürüm numaraları güncellensin"); kasa (0.4.0) ve site (0.2.0) aynı
deseni uyguladı. Panelde: `package.json` 0.2.0, kullanıcıya dönük `SURUM-NOTLARI.md`, Ayarlar sayfasının altında "Asil yönetim
paneli 0.2.0 (commit)" (`src/lib/version.ts`; commit `VERCEL_GIT_COMMIT_SHA` ya da `SOURCE_COMMIT`), CI'da zorunlu olmayan
"sürüm uyarısı" işi (`scripts/ci/surum-uyarisi.mjs`), AGENTS.md ve KALANLAR §2'de kural. Sıradaki PR'lar sürümü kurala göre artırır
(özellik 0.3.0, düzeltme 0.2.1) ve notlara satır yazar.

## ÜE2 (1 Aralık 2026): Satışlar › eşleştirme: i açıklaması, yeni ürün aç, eski ürün (dal ue2-eslestirme-acikla-ve-urun-ac)

Eşleştirme penceresine i açıklaması (`match-info.ts`; sitesiz şubede "site" sözü yok), "Yeni ürün aç" (`createProductForSalesLine`; her
şubede, reçetesiz, şubesiz), "Panelde ürün aç (siteden)" (`openSiteProductForSalesLine`; yalnız `siteBagli` şubede ve satır site
kaleminden geliyorsa; var olan `createLinkedProducts` çekirdeği) ve "Eski ürün: tahmini maliyetle bırak" (`setLegacyMatch`;
`pos_mappings.legacy`, göç 0109, yalnız ekleme; motorda `SalesLine.legacy`, eşleşmeyen sayısından düşer). AsilPOS satırının site
kalemi kimliğiyle ad değişse de eşleşmesi zaten vardı (`resolvePosLine`); yeni olan, siteden ürün açılınca eski ürünsüz günlerin
kimlikle bağlanması ve testi. Veri adımı yapıldı (1 Aralık, sahibin panel oturumuyla): Hindi Fümeli Sandviç ve Karabuğday Simit "Panelde ürün aç (siteden)" ile; Crunchy Granola Bar (Kenya) ve L'Af Chocolate L (ModPOS'taki L'AF CHOCOLATE LARGE) "Yeni ürün aç" ile; Marina'da Waffle ve L'af Casata "Yeni ürün aç" ile açıldı, eşleşmeyen satır 0. Reçeteleri sahip girer. Ayarlar › AsilPOS kartının, asistanın günlük satış okumasının ve Genel bakış net satış dökümünün "eşleşmeyen" sayımı
eski ürün bırakılan adı sayar saymaz (döküm ayrı "Eski ürünler" bölümü, `?durum=eski`). İnceleme düzeltmeleri: aynı adın öbür
boyu bir şubenin menüsündeyse "Yeni ürün aç" açmaz (yeni boy o kalemin menüsüne girerdi; `refuseJoinedMenuItem`), siteden
açmada ad hafızası yalnız aynı ay ve şubenin ModPOS satırlarını bağlar ve satır bu arada eşleştirilmişse ürün açılmaz, uzun
"i" balonunun yüksekliği ölçülür (telefonda üstten taşmaz).

## SGK-UYARI (1 Aralık 2026): uyarı ekranın kapalı aylarını okur (dal sgk-uyarisi-kapali-aylar)

Canlıda (L10 sonrası, Aralık'tan %19,75 girilince) Maaşlar "kapalı aylar: Temmuz–Kasım 2026" derken uyarı "Açık Temmuz 2026"
diyordu: iki ayrı kapalı ay kaynağı (hesabı oturmuş aylar, `closedDataMonths`; Dönem kapanışı, `loadClosedPeriods`). Uyarı
(`sgkOffLegal`) ve Maaşlar'ın cümlesi artık ikisinin birleşimini (`unionClosedMonths`) okur. Sunucu kilidi değişmedi: ay
bazlı ayarda yalnız Dönem kapanışı kilitler (geçmiş düzeltme belgeli özellik, hesabı oturmuş ayın "yeniden aç" yolu yok);
Maaşlar'ın cümlesi bunu söyler. İki kavramın tablosu ve gerekçe docs/AYARLAR.md §5. Göç yok, rakam değişmedi.

## EX1-PR1 (1 Aralık 2026): kapalı ay test çıpası (dal ex1-kapali-ay-cipasi)

Yalnız `tests/`: `tests/kapali-ay-cipasi.test.ts` başlangıç verisinin bütün aylarını bugünkü motor çıktısıyla (golden.json'dan
değil) tamsayı kuruşa sabitler; beklenen değerler `tests/fixtures/kapali-ay-cipasi.json`. Bilerek rakam değiştiren bir kural
(hesap kuralı sürümü) gelirse kapalı aylar eski değerde KALMALI; dosya `KAPALI_AY_CIPASI_YAZ=1 npx tsx --test
tests/kapali-ay-cipasi.test.ts` ile yalnız farkı okuyarak yeniden üretilir. `close()` (calc ve export-workbook testleri)
para mutlak 0,005 ₺ ve eski göreli eşik birlikte / oran göreli olarak ayrıldı. PR 2 ölçüm betiği bitti (#258).

## EX1-PR3 (1 Aralık 2026): Excel izlerinin yorum, ad ve kullanıcı metni temizliği (dal ex1-yorum-ad)

Davranış ve rakam değişmedi (diff'te ifade ve çarpan yok). Motorda `kartsizAyPosOf` / `kartsizAyPos` (eski `legacyPosOf` /
`legacyPos`; `legacyPosKeys` başka bir kavram, eski POS ürün adları, ve kalır) ile "eski formül" yorumları tek tanıma bağlandı;
ürün ekonomisi yorumları ve Ayarlar ipuçları fiyat varsayımını söyler; `constants.ts` SGK yorumu veri adımını anlatır (değer
aynı). `tests/eski-veri-adlari.test.ts` ikinci geçişle yorumları tarar: `src`'de izin listesi import-labels, muhasebe paketi ve
dışa aktarım; `tests/` altındaki ~54 dosyanın yorumları EX1 PR 4'e kadar `TEST_YORUMU_BEKLEYEN` listesinde (PR 4 listeyi boşaltır).
Revenue ipucuna (engine.ts AYLIK CİRO) listesiz ay cümlesi eklenmedi (isteğe bağlıydı; bilgi sözlüğünü ve calc.test.ts regex'ini
oynatmamak için).
## EX1-PR2 (1 Aralık 2026): ölçüm betiği (dal ex1-olcum-betigi)

`scripts/olcum/ex1-fark.ts`: yerel canlı kopyada Excel kalıntısı düzeltmelerinin ay ay rakam etkisi, SALT OKUR. Bağlantı
`default_transaction_read_only` ile açılır ve `show transaction_read_only` ile doğrulanır; adres localhost / 127.0.0.1 / ::1
değilse bağlanmadan durur; betikte yazan SQL deyimi yok (test tarar). Kopya `lm_yedek_prova` 7 göç geride olduğundan kopyanın
kopyası (`createdb -T lm_yedek_prova lm_ex1_olcum`) `npm run db:migrate` ile güncellenip ölçüldü; asıl kopyaya dokunulmadı.
Ölçüm bugünkü motoru çalıştırır, sürüm 2 ve 3'ü kendi hesabıyla taklit eder (hücre hücre kuruşlama; `payrollFromModel`):
`src/` değişmedi. Çıktı kişi adı yazmaz. Rakamlar ve sahibe söylenecek tutarlar `~/Downloads/lafmaliyet-ekler/ex1-olcum-sonucu.md`
ve PR açıklamasında; PR 5, 9, 10 ve 12'nin "sahibe söylenecek" kısmı oradan alınır. Kopya 26 Kasım tarihli: canlı rakamlar biraz
farklı olabilir; canlı yedek yenilenince betik aynı komutla yeniden koşar.

## EX1-PR5 (1 Aralık 2026): muhasebeci paketinde fatura KDV'si tek kaynaktan (dal ex1-paket-kdv)

`src/server/muhasebe/paket.ts` faturanın KDV'sini `roundedPurchaseVat(i)` ile yazar (`src/lib/kdv.ts`: `purchaseVat` kuruşa
yuvarlı); çalışma kitabının Faturalar satırı ve TOPLAM'ı aynı fonksiyonu kullanır (önceki `round2(purchaseVat)` ile aynı
değer, ana dışa aktarımın rakamı değişmedi). `packageSummary` satırlardan topladığı için kendiliğinden düzeldi; Özet notu
`INVOICE_VAT_NOTE`. Kural: yazan KDV artıysa (ve net × %20 + 1'i aşmıyorsa) o, 0 ya da boşsa ve iadede (eksi `vat`)
ödenecek − net; kategori oranından hesap yok (tek kaynak). Tevkifatlı/ÖİV'li iadede yazan KDV'den farklı (testli, belgede);
iadede yazan KDV'ye geçmek ana dışa aktarımı da değiştirir, ayrı iş. Veri düzeltmesi yok. Çıpada değişen yollar yalnız `2026-07..10|paket|invoiceVat` (iki kipte 8 yol).
Testler `tests/muhasebe-paketi-kdv.test.ts`. Sürüm 0.2.1.

## MP5 (1 Aralık 2026): ModPOS dönemi beslemesinde içe aktarılan gün esas (dal mp5-modpos-ice-aktarim-esas)

`modpos-gunler` ucunda kaynak sırası içe aktarılan > kasa raporu > föy (`MODPOS_UC_SIRASI`); Kasa raporu › Günden güne
ve ay rakamı değişmedi; işaret kural sürümü 2 (kasalar bir kez yeniden çeker). Göç yok. Sıradaki: 5 ve 8 Kasım'ın
Patron rakamı (+300, +110) içe aktarılan dosyada Z'ye göre düzeltilip yeniden içe aktarılır (sahip / veri).

## GF1-panel (1 Aralık 2026): kasa bilgisayarından gün sonu fotoğrafı

Dal `gf1-gun-sonu-fotografi`: imzalı `POST` ve `GET /api/panel/pos/gun-fotografi` (sözleşme docs/ASILPOS.md › Kasanın gün
sonu fotoğrafı). Fotoğraf panelden eklenenle aynı depo, bağlama ve okuma hattına girer; göç yok (tekrar güvenliği ve
kaynak işareti depodaki yolda). Kasa payı bu sözleşmeyle yazıldı (kasa #243); eski panelde 404 = düğme
gizli, ipucu metni.

## P6 (30 Kasım 2026): geçiş ekranı ve kasanın geçiş raporu (dal p6-gecis-ekrani)

Uç `POST /api/panel/pos/menu/rapor` (kasa K4'ün "Panele geçişi dene" özeti; imza şubenin kasa anahtarıyla, şubenin son
raporu `pos_menu_rapor:<şube>`), Şube ayarları › AsilPOS › "Menünün kaynağı" kartı (istenen ve uygulanan kip, rapor,
"Karma'ya al" / "Panel'e al" / "Siteye geri al"). "Panel'e al" şartı `panelKipiEngeli` (`src/lib/menu/gecis-raporu.ts`):
kip `karma`, rapor var, 24 saatten taze, engelsiz; eylem menü kilidinin altında yeniden denetler. Göç yok; kip kendiliğinden
değişmez. Tasarım §4.2 madde 4'ün ikiz engeli kasa `panel`'i bildirene dek sürer
(`sale-items.ts` › `KASA_SITEYI_DE_ESITLER`). **GEÇİŞ Marina'dan önce kalanlar** (bu PR'ın dışında): K4, K8 ve K3 Marina kasasında kurulu; sitenin şube
fiyatı aynasının her çekmede yazılması (yoksa kasanın raporu fiyat farkını engel sayar); sitenin kopyasını yazan
yolların işareti oynatması; sitesiz şubenin `panel` geçişi (tasarım §10).

## TK1 (30 Kasım 2026): Tuzla'nın Beko'su panelde tanınır

Dal `tk1-beko-tokenkablo`: `okc.provider` şeması `tokenkablo`'yu kabul eder (bilinmeyen sağlayıcı `diger` + `providerRaw`),
Beko'ya özel Z fotoğrafı ve gün sonu notu metinleri, düşen `okc` için neden satırı, gün sonundan önceki akşam metni (Bugün, Kasa, zil) ve asistanın eksik adı. Geçmiş Tuzla günlerinin yazarkasa alanı
panelde yok: kasadan yeniden gönderim gerekir (docs/ASILPOS.md › Sorun giderme). P6 bitti (#246).

## 0. ACİL — sahibin yapması gereken

**Depo herkese açık (public).** `tests/fixtures/baslangic/` (eski adıyla `src/server/db/seed/excel-data.json`) maaş, kira,
fatura, satış ve kişi adları taşıyor; git geçmişinde de duruyor. GitHub › okanberk-dev/lafmaliyet › Settings › General ›
Danger Zone › Change visibility › **Private**. Sonra: sohbete ya da depoya hiç düşmüş anahtar varsa (denetim D-06:
sohbete yapıştırılmış Anthropic anahtarı) iptal edilip yenisi verilsin. Gizli yapmak geçmişte kopyalanmış olanı geri
almaz; güncel ağaçtaki kişi adları P2'de uydurma adlarla değiştirildi (geçmişte gerçekleri duruyor).

## Çalışma kuralları (sahibin)

- "Sen yap her şeyi": PR aç; kontrollerden eminsen main'e birleştir (merge commit). Kod değişikliğinde CI'daki
  "Tip · Lint · Test · Derleme" yeşil olmalı; yalnız belge değişen PR'ı yerel belge testleriyle (tests/belgeler,
  panel-asistani, eski-veri-adlari) birleştirebilirsin.
- Başka oturumların PR'larıyla çakışma olmasın: birleştirmeden önce `origin/main`'i al. Göç numarası çakışırsa kendi
  göçünü sil, main'in `_journal.json` / snapshot'ını koru ve `DATABASE_URL=postgres://x:y@localhost/z npx drizzle-kit generate
  --name <ad>` ile main'in ardına yeniden üret ("No schema changes" görülmeli). PR'ları birer birer birleştir.
- Gereksiz yerel test koşma: tip (`npx next typegen && npx tsc --noEmit`), değişen dosyalarda `npx eslint`, etkilenen
  testler. Tam `npm test` / `npm run test:db` CI'da.
- CI'daki "inceleme" (Claude ile PR incelemesi) `ANTHROPIC_API_KEY` sırrı yüzünden her PR'da kırmızı; engel sayma.
- Belge değişince `npm run asistan:bilgi`. Arayüz, belge ve commit iletileri Türkçe.
- Her PR'da YAPILACAKLAR.md güncellenir: biten madde PR numarasıyla "Bitenler"e (açık listede üstü çizili bırakılmaz),
  önemsiz / geçersiz olan silinir, yeni iş eklenir. Bu dosya (DEVAM.md) da güncel tutulur; iş bitince silinir.

## 27 Kasım: sahibin yeni kararları ve sıra

- **CI incelemesi:** sahip 27 Kasım'da CI için Anthropic anahtarını ekledi. Yeniden koşturulan inceleme yine düştü
  (`is_error`); depo düzeyindeki `ANTHROPIC_API_KEY` sırrının tarihi 23 Ekim: anahtar kuruluş düzeyinde eklendiyse depo
  sırrı onu gölgeler, depo sırrı yeni anahtarla güncellenmeli. Çalışınca "inceleme" engel sayılmaz ama yorumları okunur.
- **Kasa programının adı AsilPOS** (yazılış "AsilPOS"; 26 Kasım 2026'ya kadar adı LafPOS): panelde ve kasa deposunda
  her yerde (metin, kod, dosya, tablo, ortam değişkeni); kurulu kasa ve Vercel bozulmasın diye eski adlar
  (ASILPOS_* yerine LAFPOS_* değişkenleri, kasanın çağırdığı yollar, kasa bilgisayarındaki klasör ve görev) bir süre
  daha tanınır. GitHub deposunun adı `lafpos` kalır.
- **Marina yalnız AsilPOS:** Marina'da ModPOS tamamen bitti (kütükte kaynak AsilPOS, föy çekilmez).
- **Her şubenin kendi AsilPOS kasası** olabilir (panel + kasa deposu; "AsilPOS yalnız bir şubenin kasası" sınırı kalkar).
- **Şube ayrımı:** şube seçiliyken her ekranda yalnız o şubenin bilgisi. Bugün firma geneli olan ekranlar (Nakit
  planı, Tutarlılık, Mutabakat, tedarikçi bakiyeleri, stok değeri, yedek) her kullanıcının kendi ayarıyla seçilsin.
  (Mutabakat bölümü ve alanı 28 Kasım 2026'da sahibin isteğiyle kaldırıldı; veriler duruyor.)
  **Durum (27 Kasım):** `sube-ayrimi` dalında hazır (#167'nin üstünde; göçler 0100, 0101): altı parça, bağımsız doğrulama
  testi (`tests/sube-ayrimi-db.test.ts`) ve doğrulamanın sekiz sızıntısının düzeltmesi. Dal gönderilmedi, PR açılmadı:
  açıklaması `~/Downloads/lafmaliyet-ekler/sube-ayrimi-pr.md`; #167'den sonra birleşir. Sahibin kararına kalanlar
  (nakit planının işletme geneli satırı, "Ciroya göre pay et"; Vergi'ninkiler bölüm kaldırılınca düştü) YAPILACAKLAR.md ›
  Bitenler'de ve docs/SUBE.md › Doğrulama düzeltmeleri'nde. Tam yedek ayarsız firma geneli kaldı (geri yüklenebilir
  yedek bütün veritabanını ister).
- **P8'e ek:** banka POS Z'sinin ÖZET bölümündeki "Toplam KDV" okunmadı ("fotoğrafta yok"), fiş yanlışlıkla "farklı"
  çıktı: kodla okuma + istem örnekleri + regresyon seti.
- **Sıra:** P1 (bitti) → AsilPOS (panel adı, kasa adı, çoklu şube + Marina) → P2 → şube ayrımı → P3–P9. P2 (#165) hazır ve
  main'in #164'ten beri düşen iki testini düzeltiyor: önce o birleşir.
- **Durum (27 Kasım gece):** P1'in 12 bulgusu ve iki ek maddesi testleriyle düzeltildi (`wip/entegre3-fix`, #163);
  ikinci bağımsız inceleme yarıda (kullanım limiti). Kasa deposunda ad değişikliği `asilpos-adi` dalında, incelemesi kaldı.
- **AsilPOS ilerleme:** panelin ad değişikliği #166 (P1'in üstünde), kasa deposunda ad değişikliği #187 ve çoklu şube
  kasa tarafı #188 hazır. Panel çoklu şube (B1) + Marina yalnız AsilPOS `cok-sube-kasa` dalında hazır (#166'nın üstünde;
  göç 0099): üç bağımsız incelemenin (para, anahtar, geçiş) doğrulanan bulguları testleriyle düzeltildi (süren ayın
  kasa raporu beklemesi kasa başına, geçiş günü sonra olan kasanın komisyonu föyün markasıyla, komisyonun günleri takvim
  günü, Marina dışı anahtar metinleri, anahtarın başka şubenin kasa hareketini yazmaması, kurulum kodunun kilidi). Dal
  gönderilmedi, PR açılmadı: #166'dan sonra birleşir, gün sonu penceresinin (22:00–03:00) dışında. Sonra sahip:
  YAPILACAKLAR.md › Dalga 3'teki [Sahip] maddesi. Şube ayrımı (plan B adım 9) ayrı paket. Daraltma (A3) ≥ 7 gün sonra.

- **Anahtar değişimi uyumu (27 Kasım öğleden sonra; dal `uyum-anahtar`, gönderilmedi):** sabahki olaydan sonra (iki
  anahtar yalnız panelde değişti, Uzaktan perşembe dondu) üç depoda uyum: panelde anahtar uyumu denetimi (Uzaktan ve
  site panelin anahtarını kabul ediyor mu; Ayarlar › AsilPOS ve zil), kasa deposunda Uzaktan'ın `_ONCEKI` anahtarı
  (`uyum-1`, #189'un üstünde), sitede `LAFPOS_SYNC_SECRET_ONCEKI`. Sıra: kasa ve site PR'ları yayına çıkmadan yeni
  anahtar sırası (docs/ASILPOS.md › Anahtar değişimi) kullanılmaz; panelin denetimi tek başına da güvenli (yalnız uyarır).
  Sahibe söylenecek: sonraki değişimde önce Uzaktan ve site (`_ONCEKI` ile), sonra panel, sonra Ayarlar › AsilPOS ›
  Anahtarları sına. İnceleme düzeltmeleri aynı dalda ("Uyum: inceleme düzeltmeleri"): panelin uyarısı uç `_ONCEKI`'yi
  tanıdığını yanıt başlığıyla (`x-laf-anahtar`) söylemedikçe uçtaki değeri değiştirtmez; kasa sorunca saatte bir sınanır;
  Uzaktan'ın `/api/health` › `onceki` bayrağı okunur. Başlık ve bayrak kasa ve site dallarından gelir (onlarsız panel
  "önceki anahtarı tanımıyor" der, belge değişimi başlatmaz). Yayın sırası DEPLOY.md § 7.

## 27 Kasım gece: durum ve sıra (bu PR)

Bugün main'e girenler (hepsi canlıda): #163 roller, #165 başlangıç verisi, #166 AsilPOS adı (0098), #167 çok şubeli kasa ve
Marina yalnız AsilPOS (0099), #168 hata kaydı (0100), #169 anahtar değişimi uyumu, #170 şube ayrımı (0101), #171 Vergi bölümü
kaldırıldı (muhasebeci yürütüyor; veriler silinmedi). Kasa deposunda #187–#191 (ad, çok şube, bağımlılıklar, iki anahtar,
masaüstü programı); sitede #302.

Sıra:
1. ACİL site: Next.js 16.4.6'ya (açıklı 16.3.8), zod ≥ 4.6.6. Next.js 16.4.6 bitti (laffogato #303, 28 Kasım).
2. SON TARİH 10 Aralık: sitenin e-Arşiv'i Paraşüt'e eski şifreli girişle bağlanıyor, o gün duruyor; Paraşüt OAuth'a
   geçmeli. Sahibin kararı (28 Kasım): şimdilik sıradan çıktı. Şart: bağlantı şube başına olacak, her şube kendi Paraşüt
   hesabını kendisi ekleyebilecek, biri ötekini düşürmeyecek. DevHub uygulaması açıldı. Sitenin Vercel'indeki
   PARASUT_USERNAME / PASSWORD geçişe dek silinmez.
3. Denetimin küçük hataları (tek PR): satış yapıştırmada ReDoS, muhasebeciye yazma düğmeleri, yüklemede yönetici sekmeleri,
   kapalı şubenin müdürüne bildirim, "Tümü"de kart komisyonu. (bitti, bu PR)
4. Özel günler bölümü panelden kaldırılır (sahibin isteği; veriler silinmez). Dikkat: "kafe kapalı" günleri
   `special_days` tablosunda `kind = 'kapali'` satırıdır ve komisyon, eksik rapor, kontrol listesi, Z sürekliliği bunu okur.
   Kapalı gün akışı (Kasa raporu › Kafe kapalıydı, Onaylar, yöneticinin ileri tarihli kapalı günü) başka ekranda yaşamaya
   devam eder; yalnız maç, AVM etkinliği ve kampanya notları ve menüdeki üç giriş kalkar.
5. Basitleştirme: kullanan için ve satılacak işletmeler için sade ekranlar (az kullanılan alanlar gizlenir ya da ayara taşınır,
   metinler kısalır, ilk kurulum kolaylaşır).
6. P5 (dal p5-ay-ayarlari, yarım): ay bazlı ayarlar + 2027 bordro ve stopaj değerleri; bordro ayarları Ayarlar › Personel'e.
7. ModPOS API anahtarı girme ekranları kalkar (Tuzla'nın otomatik çekimi kalır).
8. Ürün görselleri: siteden alınır, kasada ortalı, ladmin'den yüklenip kasaya anında gider.
9. Kasa: Giderler "Günü kapat" içinde; kasaya hata kaydı.
10. P8 fotoğraf okuma (+ banka POS Z ÖZET'inde Toplam KDV), P7 dönem kapanışı, P6 sabit listeler (ortağın adı koddan çıkar),
    P4 CI, P9 temizlik, A3 eski adlar (en erken 4 Aralık), asil-platform satışa hazırlık.

28 Kasım'da eklenen kalanlar (sıraya girecek):
- Kasada gerçek açılış (sahibin isteği): önce ladmin kullanıcı adı ve şifresi, sonra hangi şubenin açılacağı; şube zaten
  kuruluysa "emin misin / başka şube" sorusu.
- Panelde asıl yöneticinin şube açma, kapatma, silme ve kasa kurma yetkisi: bitti (P-B1, dal
  `asil-yonetici-sube-ekleme`; aşağıda "28 Kasım: asıl yönetici ve Şube ekleme").
- Kasa: "Kurulumu yap" fiş yazıcısını da bulup denetebilsin (sahibin isteği).
- Kasa deposunun PR'ları: #192 Token sürücüsünün sessiz kurulumu, #193 müşteri ekranında çeviri balonu, yenileme simgesi
  PR'ı.

## 28 Kasım: personele kör sayımlı WhatsApp metni (dal whatsapp-kor-metin)

Sahibin bildirimi: "WhatsApp kopyala gitmiş ladmin'de, o olsun". Marina'da (AsilPOS günü, kör kasa) personelin Kasa raporu
kartında WhatsApp ile gönder ve Metni kopyala geri geldi; metin sayımsız (`whatsappText(…, { blind: true })`; açılış,
sayılan, teslim, olması gereken, fark ve devir yok), sunucunun eylemi reddetmek yerine aynı metni verir. Yönetici ve Tuzla
değişmedi. Göç yok. Yukarıdaki sıra değişmedi.

## 28 Kasım: asıl yönetici ve Şube ekleme (dal asil-yonetici-sube-ekleme; P-B1)

Tasarım [kasa-acilis-ve-asil-yonetici.md](kasa-acilis-ve-asil-yonetici.md) › P-B1, istek
[istek-28-kasim.md](istek-28-kasim.md) › B. Şube açma, kapatma, silme, kasa programı, kasa kurma, kasa anahtarı ve geçiş
günü yalnız asıl yöneticide (`requireAnaAdmin`, `src/lib/asil-yonetici.ts`); asıl yöneticinin hesabı öteki yöneticilere
karşı korunur (adres boştayken hesap açılabilir: kilitlenme olmasın); kapanan şubenin bekleyen kurulum kodları iptal,
kapalı şubenin kodu 410. Yeni sayfa Ayarlar › Şube ekleme (`/panel/sube-ekleme`): yeni şube, kasa durumu, "Bilgisayara
kur". Göç yok; yeni uç yok; `resolvePosCaller`, `readKeys`, `ensurePosKey` değişmedi. Sıradaki: P-B2 (açılış uçları,
ilk personel, "Kasayı serbest bırak", kasa kaydı), sonra kasada K5. Canlıya almadan önce: `info@nextgenlab.com.tr`
hesabı canlıda var, etkin ve yönetici mi (değilse hesap koruması onu da kilitler; docs/ROLLER.md › Asıl yönetici).

## 28 Kasım: kasa açılışı uçları, ilk personel, Kasayı serbest bırak (dal kasa-acilis-uclari; P-B2)

Tasarım [kasa-acilis-ve-asil-yonetici.md](kasa-acilis-ve-asil-yonetici.md) › P-B2 (devralma kalktı), istek
[istek-28-kasim.md](istek-28-kasim.md) › B ve C. Üç uç: `POST /api/asilpos/acilis/giris` (asıl yöneticinin girişi;
panelin giriş korumaları ortak modülde, `src/server/auth/giris-korumalari.ts`, davranış aynı), `.../bagla` (boş şubeye
bağlar; kurulu şube her zaman 409, anahtar dönmez), `.../teslim` (ilk personelin teslim onayı, şube anahtarıyla imzalı).
Kasa kaydı ve hazırlık `integration_state`'te; ilk personel mühürlü, yedek dışı. Şube ekleme'de "İlk personeli ayarla" ve
"Kasayı serbest bırak". Göç yok; var olan uçlar, `resolvePosCaller`, `readKeys`, `ensurePosKey` ve
`/api/panel/pos/baglanti` değişmedi. Tam sözleşme docs/ASILPOS.md › Kasa açılışı. Sıradaki: kasada K5 (P-B2 canlıya
girdikten sonra).

## 28 Kasım: Yönetim konsolu, ayrı oturum ve giriş (dal yonetim-konsolu-oturum; K-A ilk yarı)

- Konsol: `src/lib/yonetim-host.ts` (adres, izin listesi, bağlantılar), `src/server/auth/session.ts` (`typ: "yonetim"`,
  ayrı çerez ve iki adım belirteci), `src/server/auth/dal.ts` (`getYonetimUser`, `requireYonetim`; `requireAnaAdmin`
  şimdilik iki oturumu da kabul eder), `src/server/actions/yonetim-giris.ts`, `src/app/yonetim/**`.
- Alan adı kuralı proxy'de, yalnız konsolun alan adına bağlı eşleşmelerle; panel adresindeki kapsam testle aynı.
- Sıradaki: kod canlıya çıkınca alan adını Vercel'e eklemek (sahip), sonra K-A'nın ikinci yarısı (kalan şube düğmeleri).

## 28 Kasım: Yönetim konsolunda şube işlemleri (dal konsol-sube-islemleri; K-A ikinci yarı)

- Konsol: `src/app/yonetim/(konsol)/sube/[id]/` (Şube işlemleri sayfası: açık / kapalı, tür ve kasa programı, geçiş
  günü, kasa anahtarı, eski anahtar, silme), veri `src/server/sube-islemleri.ts` (anahtarın değeri dönmez), Şubeler ve
  kasalar'da satır düğmesi ve "Online kanallar" listesi (`yer="konsol"`).
- Ortak bileşenler `src/components/sube-islemleri/` (`kasa-anahtari.tsx` ladmin'in `pos-card.tsx`'inden,
  `gecis-gunu.tsx` `asilpos-client.tsx`'ten taşındı); ladmin'deki metinler aynı.
- `updateBranch`: kimlikten başka her alan isteğe bağlı (verilmezse eskisi kalır), önce konsol oturumuna bakar; ladmin'in
  penceresi `changedGuardedFields` ile yalnız değişeni gönderir. Kasaya giden metinler (`KURULU_NEDEN`,
  `zatenKuruluMesaji`, `hazirDegilMesaji`, bağlandı e-postası) "Yönetim konsolu" der.
- Test: `tests/konsol-sube-db.test.ts` (`KONSOL_SUBE_TEST_DATABASE_URL`). Göç yok; kasanın uçları ve anahtar çözümü
  değişmedi.
- Sıradaki: K-B (yönetici hesapları kuralı ve Yöneticiler sekmesi), sonra K-C (ladmin'den ayırma; konsol canlıda
  denendikten sonra).

## 28 Kasım: yönetici hesaplarını yalnız asıl yönetici yönetir (dal yonetici-hesaplari; K-B)

- Kural (`src/lib/asil-yonetici.ts` › `yoneticiHesabi`, `yoneticiDuzenlemeIsi`, `yonetici…` işleri): kullanıcı
  eylemlerinde (`settings.ts`, `invites.ts › createAccessLink`) önceki ya da sonraki rol yöneticiyse
  `requireAnaAdmin(yonetici…)`, hedef okunduktan hemen sonra, parola sorusundan önce; yalnız ad serbest. Eylemler konsol
  oturumunu da kabul eder. `asilAdresRet` istisnası kapandı. Hesabım (`auth.ts`) değişmedi.
- Konsol › Yöneticiler: `src/app/yonetim/(konsol)/yoneticiler/` (sayfa ve küçük istemci bileşeni), veri
  `src/server/yonetici-hesaplari.ts`; sekme `src/lib/yonetim-host.ts › KONSOL_SEKMELERI`. ladmin'in ortak parçaları
  (`access-sheet`, `password-field`, `step-up-text`, `close-guard`) yeniden kullanıldı; `users-client.tsx` taşınmadı.
- ladmin › Kullanıcılar: yönetici satırları herkese salt okunur (`AdminAccountDialog`), Yönetici rolü kapalı,
  asıl yöneticiye konsol bağlantısı (`panelden`).
- Kurtarma: `scripts/asil-yonetici-kurtar.ts` (kuru çalışma, `--uygula`), docs/DEPLOY.md › Asıl yönetici kilitlenirse.
- Testler: `tests/yonetici-hesaplari-db.test.ts`, `tests/asil-yonetici-kurtar-db.test.ts`; bilerek güncellenenler
  `hesap-yetki-db`, `bildirim-alicilari-db`, `personel-baglanti-db`, `asil-yonetici-db`, `asil-yonetici`, `roller`,
  `yonetim-host`. Göç yok; kasanın uçları ve anahtar çözümü değişmedi.
- Sıradaki: K-C (ladmin'den ayırma; konsol canlıda denendikten sonra).

## 28 Kasım: ladmin'den ayırma (dal ladminden-ayirma; K-C)

- Kapı: `src/server/auth/dal.ts` › `requireAnaAdmin` yalnız `getYonetimUser` (konsol oturumu) kabul eder; panel
  oturumuyla asıl yönetici `KONSOLDA_YAPILIR` ("Bu iş Yönetim konsolunda yapılır", `src/lib/asil-yonetici.ts`), öteki
  yönetici `yalnizAsilYonetici(iş)`. Karışık eylemler (`updateBranch`, kullanıcı eylemleri, `createAccessLink`,
  `emailAccess`) iki oturumu da kabul eder; korunan kısım için `requireAnaAdmin` ister. Sahip konsola girebildiğini
  doğruladı (28 Kasım).
- ladmin: `src/components/panel/konsol-notu.tsx` (tek cümle, asıl yöneticiye `panelden(...)` bağlantısı); Şubeler
  (`branches-admin.tsx`; pencere tür, kasa programı ve açık / kapalı göndermez, `changedGuardedFields` kalktı),
  Şubeler › şube › AsilPOS bağlantısı (`kasa-anahtari.tsx`, `yer="ladmin"` salt okunur), Ayarlar › AsilPOS (geçiş günü
  salt okunur; `gecis-gunu.tsx`'in kilit seçeneği kalktı). Menü ve palet: "Şube ekleme" ve asıl yönetici bayrağı
  (`anaAdmin`) kabuktan kalktı. `/panel/sube-ekleme` → `icerik.tsx` (asıl yönetici konsola yönlenir, öteki tek cümle).
- Konsol: Şube ekleme bileşeninin `yer` seçeneği kalktı (yalnız konsolda); Yöneticiler › İşlemler'e "Adı ve giriş
  e-postası" (e-posta değişikliği parolayla).
- Yardım, asistan kılavuzu (`guides.ts`: yeni `kasa-anahtari` konusu; yollar `/panel/subeler`, adımlar konsolu anar),
  docs/ASISTAN-ISLEMLER.md, docs/ROLLER.md, docs/SUBE.md, docs/ASILPOS.md, plan (K-C bitti); `npm run asistan:bilgi`.
- Test: `tests/ladmin-ayirma-db.test.ts` (`LADMIN_AYIRMA_TEST_DATABASE_URL`); bilerek güncellenenler `asil-yonetici`,
  `asil-yonetici-db`, `hesap-yetki-db`, `kasa-acilis-db`, `roller-db`, `yonetici-hesaplari-db`, `kenar-cubugu`,
  `asilpos-kurulum`, `asilpos-sube`, `sube-ayarlari-2`, `subeler`, `yonetim-host`. Göç yok, yeni uç yok; kasanın uçları,
  anahtar çözümü ve kasa açılışının e-posta ve parolalı uçları değişmedi.
- Sıradaki: KALANLAR.md › §4 (taşıma paketi ve anahtarlar).

## 28 Kasım: AsilPOS'a geçen şubede ModPOS kalıntıları (dal modpos-kalintilari; L4)

- Tek kural: `src/lib/modpos/kapsam.ts` (`hasModpos`, `modposBranches`, `modposNames`, `modposForText`, `modposInScope`,
  `isModposDay`, `hasModposDaysFrom`). `modposBranchIds` (sube.ts) ve föy karşılaştırmasının gün süzgeci
  (`modposMismatches`) ondan okur; Şube ayarları'nın ModPOS kartı `hasModpos(branch)` ile.
- Sabah işi zaten yalnız ModPOS'lu şubeleri çekiyordu (`syncModposAll` › `modposBranchIds`); `syncModpos` artık kasası
  ModPOS olmayan şube için de `off` döner (anahtar ortamda dursa da istek yok). Tuzla'nın çekimi değişmedi
  (`tests/modpos-db`, `modpos-sube-db` aynen geçer).
- Ayarlar › ModPOS API: `modposCardView` hiçbir şube ModPOS'ta değilken `none` (kart null, `SettingsNav hide`), açıklama
  "ModPOS API'den Tuzla için kasa verisi …". Kütük okunamazsa eski kural (Tuzla'nın bölümü).
- Yardım: `src/app/panel/yardim/kasa-metni.tsx` (`ModposOnly`, `ModposNames`, `forKasa`); yöneticinin Yardım'ı firma
  geneli (kütükten ad), Personelin Yardım'ı şubesine kilitli kişide kendi şubesinin kasasıyla. Personel sayfasının kaynak
  yalıtımı testi şube kütüğüne (`@/server/branches`) izin verir.
- Asistanın kılavuzu: `guides.ts` yeni `modpos-api` konusu (`kasa: "modpos"`), `guidesFor`; `islemRehberiFor(deps)`
  kütüğü okuma araçlarının `branches` okuyucusundan alır (`islemRehberi` testler için kütüksüz).
- Kayıp önleme `LossData.modpos`; haftalık özetin kaynak adı "kasadaki fiyatlar".
- Testler: `tests/modpos-kapsam.test.ts` (saf), `tests/modpos-asilpos-sube-db.test.ts` (`MODPOS_TEST_DATABASE_URL`);
  bilerek güncellenenler `sube-ayarlari-2`, `yardim-personel`. Göç yok; ModPOS istemcisi, `MODPOS_API_KEY`, kasanın
  uçları ve konsol kuralları değişmedi.
- Bakılmadı / sonraya: Genel bakış ve Kıyas'ın ⓘ metinleri ("AsilPOS gün sonu ya da ModPOS föyü") genel; "Tümü"nün ay
  satırı Aralık'tan itibaren en erken geçiş gününe göre "AsilPOS" diyebilir (Tuzla ModPOS'ta) — ayrı iş.

## 28 Kasım: ay sonu kâr tahmini ve başabaş, tasarım (dal ay-sonu-tahmini-tasarim; L3 adım 1)

- Belge: [ay-sonu-tahmini.md](ay-sonu-tahmini.md). Yalnız belge; kod değişmedi. Sahibin isteği: "böyle giderse ay sonu
  kâr yazsın; zarar etmemek için minimum ne gerekiyor yazsın" (KALANLAR.md › §4 › L3).
- Kararlar belgenin §18'inde (K1–K19). En önemlileri: kart Genel bakış'ın eski ay sonu tahmininin yerine geçer; başabaş
  KPI'ı kalır, adı "Olağan bir ayda günlük başabaş" olur; "Bugüne kadar" Gelir-gider'in bu ayki sütunudur; kalan günler
  haftanın aynı gününün son 4 gözleminin ortancasıyla; motora tek ekleme (`pnlMonth(ay, { monthEnd })`); hedef kâr
  `settings` tablosunda (`aySonuHedef`); göç yok.
- Uygulama dört PR (belgenin §16'sı): PR-1 motor ve saf modül, PR-2 kart (eski tahmin, dışa aktarım ve Claude'un ay özeti
  yeni modüle döner), PR-3 hedef kâr, PR-4 zil ve Haftalık özet. Tasarım ana oturumda okunduktan sonra başlanır.

## 28 Kasım: ay sonu tahmini, motor ve saf modül (dal ay-sonu-motor; L3 adım 2, PR-1)

- Motor: `pnlMonth(ay, { monthEnd })` (`src/lib/calc/engine.ts` › `MonthEndDays`); `monthEnd` verilmeyen çağrı aynı kod
  yolundan geçer ve aynı önbelleği kullanır. Ay sonu görünümü ayrı anahtarla önbellekte durur ve "aynı gider iki kez"
  bulgularını yazmaz. Kanıt: `tests/ay-sonu-motor.test.ts` (biten ayda hücre hücre özdeşlik; önce ay sonu görünümü
  çağrılan modelde Gelir-gider ve bulgular aynı), var olan testlerin hepsi değişmeden geçti; canlı verinin yerel
  kopyasında main'deki motorla salt okur karşılaştırma (dört kapsam, iki rol) "aynı".
- Veri kümesi: `tillRecent`, `viewBranches`, `closedByBranch` (`src/server/data/dataset.ts`), zaten okunan kasa
  satırlarından, şube kütüğünden ve kapalı satırlardan; yeni sorgu yok; başka hiçbir hesap okumaz.
- Saf modül: `src/lib/calc/ay-sonu.ts` (`AY_SONU`, `revenueOutlook`, `aySonu`, `aySonuOf`), metinler
  `src/lib/calc/ay-sonu-text.ts` (kartın blokları ve uyarıları, gün gün liste, zil, haftalık özet, döküm, bilgi
  metinleri); hiçbir ekrana bağlı değil. Altın örnekler `tests/ay-sonu.test.ts`.
- Belgeden ayrılan ve belgeye eklenenler: [ay-sonu-tahmini.md](ay-sonu-tahmini.md) › §19 Uygulama notları.
- Sıradaki: PR-2 (kart; dal `ay-sonu-kart`). Kart `aySonuOf(model, { today: businessDate(), target: null })` ile kurulur;
  metinler `ay-sonu-text.ts`'ten. Genel bakış'ın eski tahmini (`dashboard().forecast`) PR-2'de kalkar.

## 29 Kasım: ay sonu tahmini, kart (dal ay-sonu-kart; L3 adım 2, PR-2)

- Sunucu: `src/server/data/ay-sonu.ts` › `loadAySonu(model)` (sayfanın modelinden, hedefsiz; ek sorgu yok). Kart
  `src/app/panel/ay-sonu-card.tsx` (sunucu bileşeni; metinler `ay-sonu-text.ts`'ten, bağlantılar `openableHref` ile).
- Genel bakış: kart KPI ızgarasının altında (`#ay-sonu-tahmini`); "Ay sonu tahmini kâr/zarar" KPI'ı kartın orta
  tahmini, dökümü `aySonuBreakdown`. Silinen: `dashboard().forecast`, `forecastMonthOf`, `ForecastCard`,
  `forecastBreakdown`; yıl grafiği tam genişlik. Gelir-gider: seçili yıl süren ayı içeriyorsa yıl kartlarının altında.
- Excel Özet (`aySonuLines`) ve Claude `ay_ozeti` › `tahmin` aynı hesaptan; başabaş KPI'ının adı
  `src/lib/calc/break-even-label.ts`'ten ("Olağan bir ayda günlük başabaş"), bütün ekranlarda.
- Kullanıcı belgesi [AY-SONU-TAHMINI.md](../AY-SONU-TAHMINI.md); Yardım'da "Ay sonu tahmini nasıl hesaplanıyor?".
- Testler: `tests/ay-sonu-kart.test.ts` (kart, Excel, Claude, eski adlar), `tests/ay-sonu-db.test.ts` (gerçek veritabanı:
  iki sayfa, "Bugüne kadar net" = Gelir-gider hücresi, roller).
- Sıradaki: PR-3 hedef kâr (dal `hedef-kar`; `loadAySonu`'ya `loadProfitTarget` eklenir, kartın başlığına düğme), PR-4
  uyarılar (dal `ay-sonu-uyari`).

## 29 Kasım: menü ve fiyat yönetimi her yerden, tasarım (dal menu-yonetimi-tasarim)

- Belge: [menu-yonetimi.md](menu-yonetimi.md). Yalnız belge; kod değişmedi. Sahibin 28 Kasım gece üç isteği: Uzaktan'dan
  ürün ekle / çıkar / fiyat, "lafmaliyet" yerine "Asil yönetim paneli", panelden ürün ve fiyat ekle / çıkar, kasada
  anlık ya da Yenile ile.
- Kararlar belgenin §15'inde (K1–K27). En önemlileri: tek kaynak site; kasanın site anahtarı fiyat yazamaz kuralı kalır;
  Uzaktan site ürününde paneli kullanır (önce derin bağlantı, sonra ayrı anahtarlı yeni panel ucu); kaldırmak "menüden
  kaldır"dır (sitede yeni durum), silme değil; kasa herkese açık menüyü şubesiyle ve işarete bağlı adresle okur (yeni
  ürün 15 dk beklemez; kural 6'ya istisna gerekmez).
- Uygulama 12 PR (belgenin §12'si): A1 kasa ürünü Uzaktan'dan düzenle / kaldır (S, ilk), A2 kasada ad değişikliği,
  A3 panelin adı ve derin bağlantı, A4 kasa yansıması ve bağlantılar, B1–B2 panelden ürün ekleme (site ucu), C1–C3
  menüden kaldır, D1–D2 Uzaktan'da yerinde düzenleme, E1 sitedeki ad. A1 kasada yapıldı (kasa #208).
- Sitesi olmayan işletme (yeni müşteriler; sahibin 29 Kasım notu, belgenin §16'sı): site bağı yalnız `tuzla` ve
  `marina`'da; başka her kurulumda kapalı doğar. Panelin ön adımı **S1**: `kurulumBaglantilari` site çiftini yalnız bağı
  açık şubeye verir (bugün her kasaya veriyor), bağlantı yanıtı da; arayüzde anahtarı yok. Sitesiz işletmede menünün
  kaynağı kasa, Uzaktan komutla yönetir; panelden kasaya yazım çok işletmeli panelle.

## 29 Kasım: Yeni şube site ve uygulama olmadan doğar (dal yeni-sube-sitesiz; E1, P2)

- Sahibin sözü: "Başka şubelerde lafmobil uygulaması ve e-ticaret sitesi olmayacak; yeni eklenen şubelerde bu davranışa
  göre değiştirmen gereken bir şey varsa değiştir." Plan [sube-urunleri.md](sube-urunleri.md) E1, P2 (menu-yonetimi.md
  S1, K25).
- Şube özelliği `site` (`src/lib/branch-features.ts`: `LOCKED_FEATURES`, `siteBagli`): Şube ayarları'nın listesinde yok,
  `featureChangeError` açmayı ve kapatmayı reddeder; göç `drizzle/0102_yeni_sube_sitesiz.sql` yalnız `tuzla` ve
  `marina`'ya ekler ve sütunun varsayılanını `{yemek_karti}` yapar (`NEW_BRANCH_FEATURES`).
- `kurulumBaglantilari` `site` alır; kurulum kodu ve kasa açılışı şubeyi özellikleriyle okuyup `siteBagli` geçirir.
  `/api/panel/pos/baglanti` şubeyi okur, `dagitilanBaglantilar(env, { site })`; anahtar sınamasının sürümü değişmez,
  site bağı olmayan kasanın raporu `baglantiRaporu` ile eşlenir.
- Tuzla ve Marina'nın özeti main'in eski hesabıyla sabit (`tests/asilpos-kurulum.test.ts` `SITE_SUBESI_SURUMU`).
- Göç numarası: açık PR #209 da `0102_…` taşıyor; ikinci birleşen kendi göçünü yeniden üretir.


- Sahibin sözü: "ladmin'den ürün ekleyince yansımadı AsilPOS'a; anlık yansısın, güncelleme ihtiyacı olmadan." Tasarım
  [menu-yonetimi.md](menu-yonetimi.md) §4.3, §6.2; site ile sözleşme: sitede göç yok, 409 `duplicate_name` sonucu
  bilinmeyen denemeden sonra "ilk denemede açılmış" sayılır.
- Okuma: `src/lib/site-menu/schema.ts` `homeBranch`, `categories`, `writes.create` (isteğe bağlı); `menu_sync`'te
  `writesCreate`, `homeBranch`, `siteCategories`. Göç yok.
- Sunucu: `src/server/site-menu/create.ts` › `createOnSite` (sitenin üç yanıtı, deneme izi `menu_create_attempts`) ve
  `createSiteProduct` (panelin denetimleri → site → `createLinkedProducts`); eylem `createProductOnSite`
  (`src/server/actions/site-menu.ts`, `requireAdmin`). `createLinkedProducts` işlem adı, not ve reçete kopyalamayı alır.
- Ekran: `src/app/panel/urunler/new-product.tsx` (anahtar, sitenin alanları, kilit ve Tekrar dene); Site menüsü
  `?sekme=site` ile Yalnız sitede açılır.
- Sahibin sözü (29 Kasım): "Marina ayrı ürün ekleyeceğim, Tuzla ayrı". Bu adımda seçenek yalnız ana şube için ürün
  açar: şube seçimi Tümü ya da sitenin `homeBranch`'ıyken görünür; başka şubede yerinde tek cümle ("şimdilik yalnız
  <ana şube> için"), eylem de reddeder (`siteScopeAllowed`). Tasarım belgesine K28 ve §16'ya sahibin sözü. Öteki
  şubenin ürününü panelden açmak sonraki adım ([sube-urunleri.md](sube-urunleri.md)).
- Testler: `tests/site-urun-ekle.test.ts`, `tests/site-urun-ekle-db.test.ts` (sahte siteyle).
- Sıra: sitenin ucu (B1, laffogato) yayına çıkmadan bu PR birleşmez; çıkınca site `writes.create` duyurur, panel ilk
  çekmede seçeneği gösterir. Sonra C2 (Menüden kaldır), E1 (sitedeki ad ve kategori).

## 29 Kasım: var olan ürünü sitede açıp bağlama (dal var-olan-urunu-sitede-ac)

- Sahibin sözü: "ladminden … ürünü ekledim Tuzla şubeye ama lafpos.laffogato.net'te gözükmüyor … lütfen bu tarz
  hataları kontrol et düzelt." Ürün seçenek görünmeden önce eklenmişti.
- Sunucu: `src/server/site-menu/create.ts` › `openExistingSiteProduct` (ortak koşullar `siteCreateContext`'te;
  `createOnSite` → `linkAllOrNothing`, `src/server/site-menu/link.ts`); eylem `openExistingOnSite`. Satırlar
  `src/lib/site-menu/create.ts` › `existingSiteRows`.
- Ekran: `src/app/panel/urunler/[id]/site-menu-card.tsx` ve `open-on-site-dialog.tsx`; sayfa
  `src/app/panel/urunler/[id]/page.tsx` seçeneği `siteCreateOption` ile hesaplar.
- İlk açılış: `src/server/site-menu/sync.ts` › `syncSiteMenuForPage` (bayrak yokken bekler) iki sayfada `after` yerine.
- Göç yok. Sonra: Site menüsü sayfası (`/panel/urunler/site`) hâlâ `after` ile eşitler (bayrağa bakmaz).

## 29 Kasım gece: Yemeksepeti çok restoranlı yapı (dal yemeksepeti-plugin; kasa deposunda aynı adlı dal)

- Sahibin istekleri: Yemeksepeti POS entegrasyonu (Indirect Flow, ilk şube Tuzla, Yemeksepeti kodu a83x, entegratör NextGen
  Yazılım) ve "kullanıcı adı, parola ve Secret restorana değil NextGen'e verilir: merkezde tut, şubede yalnız remoteId".
- Panel (bu PR): Yemeksepeti alanları POS kimliği (remoteId, görünür) ve restoran kodu; "POS kimliği üret"
  (`ASILPOS-<ŞUBE>-<6>`), tek plugin adresi, Delivery Hero talep metni (pos-tr-support@deliveryhero.com); `merkez` ve
  `kayit` sonuçları. Göç yok. Ayrıntı [ASILPOS.md › Yemeksepeti: çok restoranlı yapı](../ASILPOS.md).
- Kasa ve AsilPOS Uzaktan (kasa deposu, ayrı PR): plugin uçları Uzaktan'da (`/api/yemeksepeti/*`; remoteId kaydı, tekrar
  koruması, açık/kapalı, menü, katalog, maskeli günlük); kabul/ret/hazır/alındı kasadan Uzaktan üzerinden entegratörün
  jetonuyla; kasada eski middleware alanları kalktı.
- Önce kasa PR'ı birleşir (panelin yeni alanını eski kasa yok sayar, zarar yok); sonra panel. Entegratör bilgileri gelince
  Vercel'de `lafpos` projesine girilir ve yeniden yayınlanır.

## 29 Kasım: paket servis bağlantıları panelden, girilince kendiliğinden açılır (PS1; dal paket-servis-baglantilari, panel #209)

- Sahibin sözleri: "Yemeksepeti, Uber ve Migros gibi API key, client secret vs. yazabileceklerimizi ladmin üzerinden
  yazalım, bağlantı kursun, otomatik yansısın" ve "API'sini girer girmez aktifleştir" ("Uber" = Trendyol Go Yemek).
  Ayrıntı ve sözleşme [ASILPOS.md › Paket servis bağlantıları](../ASILPOS.md).
- Panel (bu PR): `pos_platform_keys` (şifreli değerler; `secret-box` amaç `paket-servis`) ve `pos_platform_state` (şubenin
  "kendiliğinden aç" işareti, kasanın son raporu), tek göç `0103_paket_servis_anahtarlari`. Şube ayarları kartı: alanlar,
  "Anahtar gelince platformu kendiliğinden aç" anahtarı (varsayılan açık), platform başına kasanın raporu.
  `GET /api/panel/pos/baglanti` yanıtına `platform: { sube, surum, anahtarlar, otomatik }` (yalnız imzadaki kasanın şubesi;
  değer yoksa alan yok); sorgudaki `psurum` ve `pdurum` katı desenle çözülür, yanıttan sonra şubenin satırına yazılır.
  Testler `tests/paket-servis.test.ts`, `tests/paket-servis-db.test.ts`.
- Kasa (ayrı PR, AsilPOS deposunun dalı `platform-anahtari-panelden`): panelin değeri platform başına Uzaktan'dan önce,
  hemen uygulanır; bağlantı sınanır, geçerse ve `otomatik` açıksa kapalı platform açılır; sonuç `pdurum` ile panele gider;
  "Panelden şimdi al" düğmesi. Sözleşme iki PR'da aynı adlarla.
- Sıra: önce bu PR, sonra kasa PR'ı birleşir; kasa programı güncellenir; sahip Tuzla'nın Trendyol Go Yemek bilgilerini
  Şube ayarları'ndan girer; kasa en geç 10 dakikada alır, sınar ve platformu açar; kartta "Kasa aldı · bağlantı kuruldu,
  platform açık" görülür. Vercel'deki `TRENDYOL_<ŞUBE>_*` değişkenleri kasanın ekranında "Kaynak: Asil yönetim paneli"
  görüldükten sonra silinebilir.
- Dikkat (L8): değerler `AUTH_SECRET`'tan türeyen anahtarla şifreli. `AUTH_SECRET` değişirse okunamaz, kasaya gitmez
  (kasa "panelden silindi" sayar) ve yeniden girilir; taşımada `AUTH_SECRET` aynı değerle taşınır.
- Sonra: PS2 Getir (kasada `CLOUD_KEY_GROUPS`'a girmesi ve sürücünün `platformVars`'tan okuması), Migros (sürücü yok);
  PS1'in telefon kolu (Uzaktan'dan girme). Yetkiyi asıl yöneticiye sınırlamak ayrı karar.

## 29 Kasım: kasa menüyü panelden alır, tasarım (dal kasa-menu-panelden-tasarim)

- Belge: [kasa-menu-panelden.md](kasa-menu-panelden.md). Yalnız belge; kod değişmedi. Sahibin kararı (29 Kasım 14:00,
  onay 14:25): "tek kayıt panelde, iki ekran (panel ve AsilPOS Uzaktan), kasa panelden alır"; plan
  [sube-urunleri.md](sube-urunleri.md) §8'in 1. adımı. Ş-E3, Ş-E4, Ş-E5, Ş-E7–Ş-E12, M-C1–M-C3 ve M-E1 aynı modelde.
- Kararlar belgenin §12.1'inde (KM-1–KM-22). En önemlileri: panele satış kalemi (`sale_items`; `products` satırları boy
  olarak kalır), şubeler ve şube fiyatı ayrı tabloda; bağlı olmayan var olan ürün hiçbir şubeye kendiliğinden üye
  yapılmaz; bağlı kalemde yazım sırası değişmez (önce site); menü işareti var olan yoklamalara biner, ayrı yoklama yok;
  kasada üç kip (`site`, `karma`, `panel`) ve geçiş yalnız etiket değiştirir; Tükendi ve Gizle kasada kalır; kasa
  müşteri yüzündeki ürünün fiyatını değiştiremez ve yalnız kendi şubesini değiştirir (KM-22); kasada eklenen ürün
  sitesi olan şubede müşteri yüzüne de çıkar (sahibin 4. sözü, KM-13); görsel S3 uyumlu depoda.
- Uygulama 25 PR (belgenin §11'i). Hemen ve paralel: **P1** panelde veri modeli ve göç (ekran değişmez; göç önce
  `lm_yedek_prova`'da), **K1** kasada `site_menu_id` sütunu (davranış aynı), **S1** sitede menü işareti. Sonra P2 (menü
  ucu) → K2 (kasada `karma` kipi) → P3 (panelde şube seçimi): bu noktada Marina'ya ürün panelden eklenir.
- Menü yönetimi planından ([menu-yonetimi.md](menu-yonetimi.md) §12) bu plana taşınanlar: B2'nin şubeli hâli (P3,
  P5), C1 (S4), C2 ve E1 (P10), D1 (P7), D2 (K5), C3 ve A4'ün "Menüyü yenile"si (K8). O belgenin K1, K21, K26 ve K27
  kararları 29 Kasım'da değişmişti; yerlerine geçen tasarım bu belgededir, geri kalanı geçerli.
- Sahibe kalanlar (belgenin §12.3'ü): geçiş günü ve ilk şube (öneri Marina), görsel deposu ve Uzaktan ↔ panel
  anahtarı, uygulamanın mağaza sürümü, Marina'da online siparişin ayrıntıları.
- **P1 (dal satis-kalemi-veri-modeli, 29 Kasım):** üç tablo ve `products.sale_item_id`; göç `0105_satis_kalemi` +
  `0106_satis_kalemi_veri` (geri doldurma, tekrar güvenli); `src/lib/menu/sale-items.ts` (saf), `src/server/menu/sale-items.ts`
  (`loadBranchMenu`, `syncSaleItems`, `retireEmptySaleItems`). Prova iki yerel kopyada (`lm_a1_canli`, `lm_yedek_prova`'nın
  kopyaları): her satırın kalemi var, bağlı kalem = farklı site kimliği, ikiden çok satırlı kalem yok, var olan tablolarda
  değişen değer yok, maliyet ucunun gövdesi aynı. **P2'ye kalanlar (P1'de bilerek yok):** `touchBranchMenu` ve `rev`'in
  artması (§11.1'de P2); sitenin şube fiyatı ve adının her çekmede aynaya yazılması (P1 yalnız göçte kopyaladı; okuyucu
  P2'de kullanılmadan önce); P1'in derlemesiyle yayına girmesi arasında eski sürümün açtığı ürünün kalemi (0106'in veri
  adımı tekrar güvenli: P2'nin göçünde yeniden koşar ya da ürün ilk düzenlemede eşitlenir); seed'in ürünleri kalemsizdir
  (yalnız geliştirme verisi).
- **P2 (dal kasa-menu-ucu, 30 Kasım):** kasanın menü ucu `GET /api/panel/pos/menu` (`src/lib/menu/pos-menu.ts` saf,
  `src/server/asilpos/menu.ts` çekirdek), menü işareti (`touchBranchMenu`, `touchSaleItems`, `touchProductMenus`,
  `touchCategoryMenus`; `integration_state` › `pos_menu:<şube>`), kip `pos.menu` (varsayılan `site`, salt okunur satır),
  bağlantı yanıtında `menu`, maliyet ucunda `id`; belge [docs/ASILPOS.md › Kasanın menü ucu](../ASILPOS.md#kasanın-menü-ucu-30-kasım-2026).
  Göç yok. **Tasarımdan ayrılan kararlar:** özet her istekte denetlenir (304'ten önce de; tasarım "200 üretilirken"
  diyordu: koşullu istek de kaçan yazımı yakalasın); kalemler telde kimlik sırasıyla, `after` kalem kimliği; `site`
  kipinde `categories` de boş; `imageBase` ve `image` görsel deposuna (P8) dek `null`; maliyet ucunda `id` yalnız bağlı
  satırlara eklendi, **bağsız ürünün satırı eklenmedi** (kurulu kasanın ayrıştırıcısı `siteMenuId`'siz satırda listeyi
  reddeder; K2 sözleşmesiyle); kasanın raporu ayrı satırda (`pos_menu_kasa:<şube>`). **İncelemeden sonra (30 Kasım):**
  kalemi değiştirmeyen eşitleme (her reçete kaydı) kalemi artık yazmıyor (`updated_at` yenilenince uç bunu kaçan yazım
  sanıp sayacı artırıyor, 304 yerine 200 dönüyordu); var olan kaleme boy eklenince `rev` de artıyor; panelin kategori
  adı, sırası ve silinmesi işareti oynatıyor; işareti oynatan yazım (bağsız fiyat, reçete kaydı, ürün silme,
  kategoriler) önce menü kilidini alıyor (fiyat yazımı kalemi ve sayaç satırlarını kilitlediği için toplu yazımla ters
  sırada kilitlenme penceresi açılmıştı; bu, kipten bağımsız, canlıda da geçerliydi). **P3'e ve sonrasına kalanlar:**
  sitenin kopyasını yazan yollar (çekme, ad ve fiyat yazımının yanıtı: `menu_site_items`, `menu_sync.siteCategories`)
  bağlı kalemin kategorisini ve sırasını değiştirince işareti oynatmıyor (bağlı kalem kasaya yalnız `panel` kipinde
  panelden gider: P5/P6'dan önce şart; o güne dek uç kendini onarır ama kasa değişikliği bağlantı sorusundan
  öğrenemez); yeni ürün açan yollar (`insertProduct`: Yeni ürün, öneri onayı) menü kilidini almıyor (bugün döngü yok:
  bağsız kalemin şubesi yok; P3'te şube üyeliği gelince kilit sırası yeniden kurulur, öneri onayının "menü kilidini
  almaz" kuralıyla birlikte); kilitlenme eşzamanlı testle denenmedi (kaynaktan sabit);
  sitenin şube fiyatı ve adının aynaya her çekmede yazılması (P1'den devreden; `panel` kipinden önce şart), 0106'nın veri
  adımının yeniden koşması (yapılmadı: kalemsiz ürün ilk düzenlemede eşitlenir), kipin ekranı ve `writeMenuKaynagi`'nin
  eyleme bağlanması (P3 `karma`, P6 `panel`), kasanın raporunun ekranı (P6), işaret taşıyıcıları (P4).

## 30 Kasım: P5 siteyle şube üyeliği (dal p5-siteyle-sube-uyeligi)

- Site tarafı canlıda: S3 (#311, kalemin şubeleri okumada) ve S3b (#314, `POST /api/panel/menu {id, branch, listed}`,
  kalem açmada `branches`, `writes.listed` / `writes.createBranches`). Panel: okuma, şube satırlarının sitenin
  `branches`'ını izlemesi, ürün kartında Marina için "Müşteri menüsünde de göster", Yeni ürün ve Sitede aç ve bağla'da
  Marina'ya özel açılış, tek şubeli kalemde fiyat tabanda, ana şubede listesiz kalemin panelde Tükendi sayılmaması.
  Belge: [docs/SITE-MENU.md › Kalemin şubeleri](../SITE-MENU.md). Göç yok; kasa kipi `site` kalır.
- Bilerek sonraya: ana şube dışındaki tek şubenin kalemini başka şubeye eklerken fiyatın şube satırına taşınması (bugün
  çıkmaz: Tuzla panelden değişmez; panel reddeder); Marina'ya özel kalemde Marina'nın Tükendi'sinin panelde görünmesi
  (panelin okuması Tuzla'nın; Tükendi Marina kasasından).

## 29 Kasım: Tuzla'nın ModPOS geçmişi, içe aktarma (dal modpos-gecmis-ice-aktar)

- Sahibin istekleri: Tuzla (29 Kasım'da AsilPOS'a geçti) için ModPOS'taki geçmiş (ciro, ödeme türleri, KDV, fiş,
  ödenmez, indirim, ürün bazlı satış) kasaya gelsin; ürünler POS sistemimizle bağlantılı olsun; ModPOS ileride
  kapatılacağı için bütün veri arşivlensin. Panelin föyü 1 Kasım'dan beri çekiliyor; 9 Temmuz – 31 Ekim panelde yoktu.
- Ayarlar › **ModPOS geçmişi** (yalnız yönetici): tek dosya (`modpos-gecmis.json`) önizlenir, onaylanınca günler
  `modpos_import_days`'e, aylık ürün listeleri Satışlar'a (`sales_lines.import_batch`) yazılır (göç 0104), içe aktarma
  `modpos_imports`'ta, geri alınabilir, işlem geçmişine düşer. AsilPOS'un ModPOS dönemi ucu içe aktarılan günü en düşük
  öncelikle verir (kasa raporu > kapanmış föy > içe aktarılan, `kaynak: "ice_aktarim"`); kasa sürümü gerekmez (kasa
  bilmediği `kaynak`'ı yok sayar). Ürünler POS adı hafızası ya da ad ve boyla panelin ürününe bağlanır; listesi olan ay
  değişmez. Belge: [docs/ASILPOS.md › ModPOS geçmişini içe aktarma](../ASILPOS.md).
- Veri ve arşiv (depoya girmez): `lafmaliyet-ekler/modpos-tuzla/` (`modpos-gecmis.json`, gunler.json,
  urunler-aylik.json, satislar-csv/, arsiv/, kaynak-notu.md, arsiv-dizini.md).
- Sahibe kalan: Ayarlar › ModPOS geçmişi'nde Tuzla + modpos-gecmis.json → Önizle → İçe aktar; önizlemedeki bağlanmayan
  adları Satışlar'da bağlamak; kasada "ModPOS dönemini çek". "ModPOS'u kaldırma" ayrı iş (henüz hiçbir şey silinmedi).

## 29 Kasım: ModPOS adları sitede, uygulamada ve kasada (dal sitedeki-ad; site #307 önce)

- Sahibin sözleri: "laffogato.net'ten çektiğin için ürün isimleri Türkçe olmuş; ModPOS'ta eskiden İngilizce idi",
  "laffogato.net ve mobil uygulamada da değişebilir, böylelikle uyumlu olur", "Iced Americano Medium yerine Iced
  Americano görünsün". Ad kaynakta (sitede) değişir; kasa adı siteden aldığı için kendiliğinden gelir. Kasa deposunda
  kod değişmedi.
- Site #307 (`POST /api/panel/menu` `name`, `expect.name`, yalnız panelin anahtarı, aynı ad 409, `writes.name`) önce
  birleşir. Panel: ürün kartı › Site menüsü › "Sitedeki adı" ve Site menüsü › **ModPOS adları** (51 kalemlik liste;
  önizleme, satır satır düzeltme, onay, işlem geçmişi, geri al). Göç yok (geri alma kaydı `integration_state`'te).
  Belge: [docs/SITE-MENU.md › Sitedeki ad](../SITE-MENU.md).
- Eşleme listesi ve kaynakları (depoya girmez): `lafmaliyet-ekler/urun-adlari/` (`urun-adlari.csv` 103 kalem,
  `emin-olunmayanlar.csv`).
- Sahibe kalan: iki PR birleşince Ürünler › Site menüsü › ModPOS adları: listeye bak, "Yazımı seç" ve "Emin değil"
  satırlarını düzelt ya da seçimi kaldır, Önizle ve uygula → Onayla.

## 30 Kasım gece: KALANLAR.md gerçek durumla (dal kalanlar-30-kasim)

- KALANLAR.md'nin §4'ü üç depodaki PR'lar ve kodla karşılaştırılıp yeniden sıralandı: (1) sabah doğrulaması (Tuzla
  kasasının ModPOS dönemi) ve ModPOS / su fiyatı kaldırma (#226); (2) açık işler (Yemeksepeti #223, panel temasının
  kalanı, Uzaktan açılış ekranı; sitede büyük İ site #309 ile bitti); (3) ana iş tasarımın §11.2 sırasıyla (P1 #221 bitti; K1, S2, P2, K2 …
  Marina geçişi); (4) öteki kalanlar (Ş-E6, M-A2, Y1, U2, K8, W1, F1, PS2, L3, O1, L5–L12, Ş-E8/9, S2, G1, G2, B1, O3);
  (5) ModPOS tablo silme. Kurallara eşik %95, otomatik devamın kurulması, başka oturumlarla çakışma, makine yükü ve iz
  denetimi eklendi. Biten iş YAPILACAKLAR.md › Bitenler'de tek satırda.

## 30 Kasım gece: temanın kalanı ve KALANLAR.md'nin çalışma düzeni (dallar panel-tema-kalani, kalanlar-30-kasim-0230)

- Panel #229 (TM1): sabit yeşiller tema belirteçlerine geçti (OAuth hata sayfası, giriş ve davet kutuları, bağlan onay
  düğmesi); `docs/KOYU-TEMA.md` › Belirteçler `globals.css`'in bugünkü koyu değerleriyle. Davranış aynı, göç yok.
- KALANLAR.md: 00:14 sonrası birleşenler işlendi; §4'e "Çalışma düzeni" tablosu (üç hat, dalgalar, kritik yol, boş hat
  işleri); ana işin PR kimlikleriyle karışan eski kimlikler yeniden adlandırıldı (GS1, KS1, E1, E2, HK1, KK1, UG1); §2'ye
  görev iş akışı (uygula → bağımsız inceleme → düzeltme).

## 30 Kasım: kasa menüsü P3, hangi şubede satılacak (dal hangi-subede-satilacak; Ş-E4)

- Yeni ürün'de şube seçimi, ürün kartında "Satıldığı şubeler", Ürünler listesinin şube kapsamı ("Şubesiz"), Fiyatlar ›
  Şube fiyatı'nda bağsız ürünler, Şube ayarları'nda kip site ↔ karma; belge [SUBE.md › Hangi şubede
  satılacak](../SUBE.md#hangi-şubede-satılacak-ş-e4-30-kasım-2026), [ASILPOS.md › Kip](../ASILPOS.md#kip-menünün-kaynağı).
  Göç `0107_sube_kalem_rev` (yalnız ekleme: `sale_item_branches.rev`). **Tasarımdan ayrılan kararlar:** Şubesiz ürün
  şube seçiliyken de etiketiyle listede (tasarım yalnız "Tümü" ve süzgeç diyordu; 0106 bağsız ürünleri şubesiz bıraktığı
  için şube seçiliyken bugünkü ürünler düşerdi); şubeye özgü yazım kalemin `rev`'ini değil şubenin satırının `rev`'ini
  artırır (kasaya giden rev toplamdır; kalemin rev'i bütün şubelerin yanıtına girdiği için Tuzla'nın yanıtı değişir ve uç
  kendini onarırken Tuzla'nın işaretini de oynatırdı); şube fiyatının geçmişi `sale_item_branch_prices` satırlarıdır,
  `product_prices`'a yazılmaz (orası taban fiyatın çizgisi: Kasaya işle, Eski fiyattan satılanlar ve geri alma okur);
  "Müşteri menüsünde de göster" açıkken ürünün şubeleri sitenin kuralıyla (öbür seçilen şubeler eklenmez); `karma`
  şubesinin menüsündeki bağsız ürün siteye bağlanmaz (§4.2 madde 4). Yeni ürün yolları (Yeni ürün, öneri onayı, sitede de
  aç) önce menü kilidini, sonra öneri kilidini alır (P2'den devreden not kapandı; eşzamanlı test
  `tests/hangi-subede-db.test.ts`). **İnceleme düzeltmeleri:** Ürünler listesi yalnız açık fiziksel şubede süzer (online
  kanalda hepsi; sitesiz şubede siteye bağlılar da); karma denetimi siteye istek gitmeden ("Sitede aç ve bağla", "Müşteri
  menüsünde de göster"; kartta seçenek kapalı, nedeni yazılı); site bağı kalkınca kalem Şubesiz (karma kasasında ikiz
  açılmasın); bağlanınca panelin anı gelmemiş şube fiyatı silinir, yürürlükteki bağlı kalemde okunmaz; "Ürünü kopyala"
  var olan kalemin şubelerini devralır. **Kalan:** bağlı kalemin şubeleri ve Marina'nın müşteri menüsü (P5, S3'ten sonra);
  sitenin şube fiyatı aynasının her çekmede yazılması (P1'den devreden, `panel` kipinden önce); bağsız ürünün maliyet
  satırı (kasanın yeni sözleşmesiyle); öneri onayında şube seçimi (onaylanan ürün şubesiz açılır, kartından seçilir).

## 30 Kasım: ModPOS dönemi kasaya kendiliğinden (dal modpos-donemi-isaret; MP1, panel tarafı)

- Sorun (sahip, 30 Kas): Tuzla kasası 29 Kas 23:15'te içe aktarılan 143 günü kendiliğinden almadı; kasiyer oturumunda
  "ModPOS dönemini çek" pasifti; `modpos-gunler` başarıda ve 4xx'te günlüğe yazmadığı için alıp almadığı görülemedi.
  Panel tarafı: `modpos-gunler` her istekte tek satır (`[asilpos modpos] anahtar=… sube=… durum=… gun=… kaynak=…
  gecis=… urun=…`); bağlantı yanıtına isteğe bağlı `modpos: { isaret }` (geçiş günü olan şubede; özete girmez, okunamazsa
  gitmez); 200'den sonra `pos_modpos_kasa:<şube>` = `{ at, gun, isaret }`; Ayarlar › ModPOS geçmişi kartında şube başına
  kasanın son alımı. Belge [ASILPOS.md › Kasanın son çekimi](../ASILPOS.md#kasanın-son-çekimi-işaret-ve-günlük-30-kasım-2026).
  Göç yok. **Kararlar:** işaretin rapor girdisi güncellenme anına ek olarak ucun okuduğu sütunların özetini de taşır
  (rapor yazımlarının hepsi `updated_at`'i yazmıyor); dönemin Satışlar satırları, bağlı ürünlerin adı ve boyu ve
  şubenin kendi kapsamının yalnız dönem ayları da girer (ürün bloğu onlardan; öteki şubenin yüklemesi işareti oynatmaz).
  Anahtar okuma düşerse de günlükte `durum=500` satırı (route'un catch'i, `modposHataGunlugu`). **Kalan:** kasa tarafı (işareti okuyup çekmek) ayrı PR'da; birleşince kart "en geç 10 dakika" der.

## 30 Kasım: Kasa raporunda içe aktarılan ModPOS günleri (dal kasa-sayfasinda-modpos-gunleri; MP2)

- Sorun (sahip, 30 Kas): "ladmin'de önceki aylar görünmüyor" ve "ladmin'de de detaylı içerikleri görünsün". Tuzla'nın
  içe aktarılan 143 ModPOS gününden raporu ve kapanmış föyü olmayan 104'ü (çoğu 9 Temmuz – Ekim) Kasa raporu › Günden
  güne'de hiç görünmüyordu (sayfa içe aktarılan günleri okumuyordu; önceki aya yalnız okla gidiliyordu).
- Yapılan: kartın başlığında ay seçici (`kasaMonthOptions`, şubenin en eski verisi `loadKasaFirstDay`); raporsuz ve
  kapanmış föysüz günde salt okunur içe aktarılan satırı (`loadKasaImportedDays`: ucun girdileri `loadModposDayInputs` ve
  önceliği `modposDays`, yalnız `ice_aktarim`); ay başlığında ayrı satır. Ay özeti ve ay rakamı değişmez (`monthTotals`
  yalnız raporlardan, `tillRows` içe aktarılanı okumaz; testle). Belge [KASA-RAPORU.md › Yönetici](../KASA-RAPORU.md#yönetici).
  Göç yok. **Kararlar:** geçiş günü olmayan şubede (ModPOS'ta kalan) her gün ModPOS günü sayılır (uç o şubeye gün
  vermese de Kasa'da görünür); bekleyen geç rapor olan günde o satır önce gelir; ödenmez ile ikram tek tutar
  ("ödenmez / ikram"). İnceleme düzeltmeleri: ay seçici panelin ortak `MonthPicker`'ı (telefon kuralları); KDV dökümü
  yoksa ya da ciroyu tutmuyorsa satır %10 varsayımını söyler (`kdvVarsayim`); en eski gün okunamazsa önceki ay oku
  sınırsız (`kasaPrevMonth`); başlığın sayısı bekleyen geç raporlu günü saymaz (`shownImportedDays`). **Kalan:** yok
  (MP3: Uzaktan'da ay ay ürünler ayrı iş).

## 30 Kasım: ModPOS dönemi ucunda ürünler ay ay (dal modpos-urunleri-ay-ay; MP3, panel tarafı)

- Sorun (sahip, 30 Kas): "ModPOS'tan alınan verileri AsilPOS'a ürün ürün detaylı döküm şeklinde mutlaka gir". Uç
  ürünleri tek dönem bloğu (`urunler`) veriyordu; kasa bloğu yalnız seçilen aralık bloğun tamamını kapsayınca gösterdiği
  için Uzaktan › Raporlar › Ürünler'de Tuzla "Bu ay" / "Geçen ay" boş kalıyordu.
- Yapılan: yanıtın sonuna `urunlerAylik: [{ ay, from, to, tam, rows }]` (`modposProductsMonthly`; satır kuralı dönem
  bloğuyla ortak `productRows`, ay başına en çok 500 satır). `to` = min(ayın kapsamı, geçişten önceki gün); `from` ayın
  ilk ModPOS günü; `tam` ayın bütün ModPOS günleri [from, to] içinde mi. `urunler`, `days`, `switchDay`, `sube`,
  `version` ve günlük satırı aynı. Belge [ASILPOS.md › ModPOS dönemi](../ASILPOS.md). Göç yok.
  **Kararlar:** dönem bloğundan farklı olarak boşluklu aylar da ayrı ayrı gelir; geçiş günü boşken boş dizi (alan hep
  var); tipte isteğe bağlı (`ModposDaysData.urunlerAylik?`; yükleyici hep verir). Gövdenin anahtar kümesini sabitleyen
  üç eski iddiaya yalnız yeni anahtar eklendi. Boyut: en kötü durum (13 ay × 500 satır) ~610 KB, gerçekçi ~47 KB.
  **Kalan:** kasa ve Uzaktan tarafı (ay seçilince o ayın bloğu, "kismi" aralıkta ay bloklarını toplamak) ayrı PR'da.

## 30 Kasım: site Paraşüt erişimini panelden alır (dal pt1-parasut-anahtar-araci; PT1, panel tarafı)

- Sorun: Paraşüt 10 Aralık 2026'da kullanıcı adı ve parolayla belirteç almayı kapatıyor; laffogato.net e-Arşiv ve
  e-Fatura'yı bu yolla kesiyor. Panelin DevHub uygulamasının dönüş adresi panele sabit; site kendi OAuth'unu yapamaz.
  İki projenin firma numarası aynı.
- Yapılan: imzalı `POST /api/panel/parasut/anahtar` (`src/app/api/panel/parasut/anahtar/route.ts`, çekirdek
  `src/server/parasut/araci.ts`, saf `src/lib/parasut/araci.ts`). İmza pinglerin denetimi (`checkSitePing`). Belirteç
  `brokerAccessToken` ile: bitişe ≥ 5 dk ise olduğu gibi, değilse eşitleme istemcisiyle ortak `refreshUnderLock`
  (aynı danışma kilidi). Hız sınırı dakikada 30, imzadan sonra. Günlükte tek satır, belirteç ve firma numarası yok.
  Göç yok. Sözleşme [PARASUT.md › 2b](../PARASUT.md).
  **Kararlar:** uç adı görevdeki gibi (`/api/panel/pos/*` kasanınki; çakışmaz). `expiresAt` ISO 8601. Günlük satırına
  hatada `neden=<kod>` eklendi. Eşitleme istemcisinin kilitli yenilemesi ortak fonksiyona taşındı (davranış aynı);
  `tests/parasut-hesap.test.ts`'teki kaynak iddiası yeni yere göre güncellendi.
  **Kalan:** site tarafı (laffogato deposu) ayrı PR; birleşince sitede parola yolu kalkar.

## Kod paketleri (sırayla; her biri ayrı dal ve PR)

### P1. Roller + vardiya şube ayarları — BİTTİ (#163)
İlk incelemenin 12 bulgusu ve ikinci bağımsız yetki incelemesinin (eylemler, okuma sızıntısı, API uçları, e-posta / zil)
doğruladığı 6 bulgu testleriyle düzeltildi; göç 0097_roller. Ayrıntı: YAPILACAKLAR.md › Bitenler.

### P2. Excel'den tam bağımsızlık — BİTTİ (#164 ve bu PR)

### P3. Hata izleme ve kayıt — BİTTİ (bu PR)
`src/instrumentation.ts` › `onRequestError`, `attempt()`, tarayıcı (`/api/hata`) ve CSP raporları `error_log`'a (30 gün,
aynı hata tek satır); ekran Ayarlar › Hata kaydı ("Sistem" yerine adı bu); kritik hatada günde bir sistem uyarısı
e-postası; CSP_ENFORCE kararı kartta (7 gün kanıt). Göç `0100_hata_kaydi`: main ilerlediyse birleştirmede yeniden
üretilir. Sentry eklenmedi (docs/HATA-KAYDI.md § 7). İnceleme düzeltmeleri (aynı PR): sorgu parametresi hiç alınmaz,
kapı kaynak başına (CSP yağmuru sunucu hatasını düşürmez), NUL ve uzun girdi, eklentinin CSP ihlali kayda girmez,
Çözüldü 7 günü atlatmaz, son beş hata kodu, takılan e-postanın anahtarı yeniden alınır. Ayrıntı docs/HATA-KAYDI.md.

### P4. CI ve kod sağlığı (yüksek)
28 Kasım (dal ci-sure-siniri): CI işinin süre sınırı 15 dakikadan 25 dakikaya çıktı (son koşular 14-15 dakikaydı; sınıra
takılan koşu yarıda iptal oluyordu). Aşağıdaki maddeler duruyor.
- CI'da şema–göç tutarlılığı: `drizzle-kit generate` değişiklik üretirse CI düşsün.
- Asistanın bilgi tabanı (`src/lib/assistant/knowledge-data.ts`, ~900 KB) elle üretilip depoya ekleniyor ve her
  belge değişikliğinde çakışıyor: derlemede (`prebuild`/predeploy) ya da CI'da üretilsin; depodan çıkarılsın ya da
  CI "güncel mi" diye baksın (bugünkü test).
- Rol × ekran duman testi: `scripts/personel-sizinti.ts` CI'da çalışan sunucuya karşı koşsun (personel, müdür,
  muhasebeci için maliyet / maaş sızıntısı).
- Kaynak metnine bakan kırılgan testleri (assert.match(src, /…/)) yeni işlerde davranış testleriyle değiştir.

### P5. Ayarlar ay bazlı + 2027 bordro ve stopaj değerleri (PR açık, dal `l10-bordro-2027`; KALANLAR L10)
**30 Kasım 2026:** yarım dal `p5-ay-ayarlari` main'e taşındı (kaldırılan Vergi ve Mutabakat dosyaları düştü). Ayarlar'ın
oranları, yemek kartı, Maaşlar › SGK oranları ve şubenin POS oranı `setting_versions`'ta "şu aydan itibaren" (göç 0108;
bugünkü değerler ilk sürüm, rakam değişmez); kaydederken ay seçilir, geçmiş aylar değişmez, kapalı ay reddedilir.
`src/lib/bordro/rules-2027.ts`: kanundan süren oranlar kaynaklı; açıklanmamış asgari ücret, GV tarifesi, istisna, PEK
sınırları ve asgari ücret desteği 2026 ile ve panelde uyarıyla; açıklanınca `ACIKLANAN_2027`'ye girilir. Bir ayın her
rakamı ve metni o ayın ayarıyla (Genel bakış, Satışlar, Sayım, Excel dahil); "Geri al" sürümleri tam önceki hâline döndürür;
Ayarlar › Ay bazlı değişiklikler listeler ve kaldırır. SGK işveren: sahip "teşvik yok" dedi (30 Kasım), yasal %19,75.
Belge: docs/AYARLAR.md.
**Kalan:** birleşince Maaşlar › SGK oranları'ndan açık en eski aydan itibaren %19,75 (veri adımı; kapalı aylar %15,75);
Aralık sonunda 2027 asgari ücreti ve GV tarifesi açıklanınca `ACIKLANAN_2027`; Şubeler › POS oranı formunda ay seçicisi
yok (bu aydan itibaren yazar; yanlış ay Ayarlar › Ay bazlı değişiklikler'den kaldırılır).

### P6. Excel'den kalan sabit listeler ekrandan düzenlenebilsin (orta)
Fatura kategorileri (mal / kafe dışı / demirbaş… rolüyle), hammadde kategorileri ve sayım grupları `src/lib/constants.ts`'te
sabit (eski tablonun sütunları). `invoice_categories` gibi tablolar + Ayarlar'da düzenleme; mevcut değerler göçle
tohumlanır. Sabit giderin "Para nereye gitti?" grubu ve stopaj tahmini kalemin adından bulunuyor: kalem kartında
seçilsin. (Muhasebeciye sorulacaklar listesi Vergi bölümüyle 27 Kasım 2026'da kalktı.)
Kafe dışı faturaların ortağın adını taşıyan kategorisi (koddaki sabit liste, `SEPARATE_CATEGORIES`, belgeler ve testler)
bir kişi adıdır: kategoriler tabloya taşınınca kod ve belgeler adı değil rolü ("ortak hesabı", kafe dışı) kullansın; ad
yalnız veritabanında, sahibin yazdığı kategori adı olarak kalsın (P2 denetimi, 26 Kasım).

### P7. Dönem kapanışını genişlet (orta)
Kapanış yalnız fatura ve harcamayı kilitliyor; sayım, ciro, gelir-gider hücresi ve kasa raporu kapalı ayı hâlâ
değiştirebiliyor. `src/server/closed-period.ts`'e `assertMonthOpen` ve bu eylemlerde kullanımı.

### P8. Fotoğraf okuma doğruluğu (orta)
Yapay zekâ artık taranmış siyah-beyaz görüntüyü okuyor. Asıl fotoğraf da saklandığı için okuma asıl (ya da gri) hâlden
yapılsın ya da bir süre iki sonuç karşılaştırılsın. Gerçek (adları/tutarları gizlenmiş) 20–30 Z ve fiş fotoğrafından
regresyon seti (sahip fotoğrafları verince). Yazarkasa (banka POS) Z'sinin canlı değerlendirmesi ve doldurma kapısı
(docs/planlar/okc-z.md § 17).

### P9. Temizlik (düşük)
Kaldırılan özelliklerin kalıntıları (Kıyas kartı, Satış tahmini, hızlı sayım, mal siparişi tabloları, eski `kasa-pos`
foto türü), bayat plan belgeleri (docs/planlar/KALAN-ISLER.md vb. başına "tarihî" notu ya da arşiv), birleşmiş `wip/*`
dalları (GitHub'da silinsin), çok büyümüş dosyaların bölünmesi.

### Sonra (değer düşük ya da büyük iş)
Ağır veri yolu ve Faturalar listesinin sayfalanması; ModPOS föyünden kasa formunu doldurma; asistanın eksik okuma
araçları (kasadan_cikanlar, zayi_ikram, komisyon_kanallari) ve ~60 işlem uyarlayıcısı; ~~mutabakatta resmi tatiller
("Geç geldi" yanlış uyarısı)~~ düştü (Mutabakat bölümü 28 Kasım 2026'da kaldırıldı, docs/arsiv/MUTABAKAT.md); şube başına kalan ayarlar (uyarı sesi / kontrol hatırlatma saatleri); Tükendi'nin şube
başına tutulması; karaoke "Gelmedi"; senkron Faz 2'nin panel tarafı; tedarikçi "Birleştir"; cari v2.
AsilPOS deposu gerektirenler (sahip onayı): kayıp önleme için iptal / ikramı yapan kişi; çok şubeli kasanın kasa tarafı
(#188, ikinci kasa açılmadan önce); `bankPosPending` değişikliğinin AsilPOS'ta birleşmesi.

## 29 Kasım: ModPOS'un canlı bağlantısı ve su fiyatı hesabı kaldırıldı (dal modpos-kaldir)

Plan ve envanter: [modpos-kaldirma.md](modpos-kaldirma.md). Geçmiş (kasanın ModPOS dönemi ucu, saklanan föyler, içe
aktarılan günler) kalır; veritabanı göçü yok. Birleştirme koşulu: Tuzla kasasının ModPOS dönemini ladmin'den aldığı
doğrulanınca. Sonra Vercel'den `MODPOS_*` değişkenleri silinir; Aşama 3 (tablo silme) yedekten sonra, sahibin onayıyla.

## Sahibin tarafında (kod değil)

1. **Depoyu gizli yap** (yukarıda, acil) ve açığa düşmüş anahtarları yenile.
2. GitHub › Settings › Branches: main için "Require status checks" ("Tip · Lint · Test · Derleme") — #157 kırmızı CI'yla
   birleşti, main saatlerce kırmızı kaldı.
3. GitHub sırrı `ANTHROPIC_API_KEY` (ve Anthropic Console bakiyesi): PR incelemesi bir kez bile çalışmadı. 29 Kasım'dan
   beri düşen inceleme PR'ı kırmızı göstermez, "İnceleme çalışmadı" uyarısı verir; sır yenilenince PR'a "@claude" yazılır.
4. Vercel planı: Hobby ticari kullanıma izin vermiyor ve günlükler 1 saat; Pro kararı (docs/DEPLOY.md § 8). Neon:
   laffogato.net veritabanının kotası dolu (online sipariş / karaoke / menü eşitlemesi duruyor), panelinki ücretsiz planda.
5. Vercel: iki adımlı doğrulama zorunlu olsun → `ADMIN_2FA_REQUIRED=1`; Ayarlar › Hata kaydı CSP'yi "uygulanabilir"
   deyince `CSP_ENFORCE=1`;
   kullanılmayan `PARASUT_USERNAME` / `PARASUT_PASSWORD` silinsin.
6. Yayından sonra el kontrolü (10 dk): kasa raporu, fatura, Z e-postası, raporlar; belge tarayıcı gerçek iPhone ve
   Android'de (vizör, otomatik çekim, tarama ekranı).
7. Ayarlar › Muhasebeci paketi'ne muhasebecinin adresi; Marina gün sonu e-postası alıcıları Kasa › Rapor alıcıları'nda.
8. SGK işveren oranı: karar verildi (30 Kasım, teşvik yok): %19,75. L10 birleşince veri adımı: Maaşlar › SGK oranları'nda
   açık en eski ay seçilip "şu aydan itibaren" %19,75 girilir (docs/AYARLAR.md §3).
9. Yedekten geri yükleme provası (docs/YEDEK.md § 9) ve dış sağlık izleyicisi (`/api/health?isler=1`, ör. UptimeRobot).
10. Gerçek Z / fiş fotoğrafları (adları gizlenmiş) — tarayıcı ve okuma regresyon seti için.
11. ModPOS kaldırıldıktan sonra Vercel'den `MODPOS_API_KEY`, `MODPOS_API_KEY_*`, `MODPOS_SYNC_FROM`, `MODPOS_API_URL`,
    `MODPOS_SUBELER` silinsin ([modpos-kaldirma.md](modpos-kaldirma.md) › Sahibin yapacakları).
