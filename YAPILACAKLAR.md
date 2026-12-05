# Yapılacaklar (ladmin)

Bu dosyada yalnız AÇIK iş ve o işin notu durur; iş ana dala girince satırı silinir (tarihçe git geçmişinde ve
`SURUM-NOTLARI.md`'de). Güncel durum ve sıra [KALANLAR.md](KALANLAR.md)'de (tek doğruluk kaynağı): orada yazan burada
yinelenmez, yalnız oradaki işin başka yerde olmayan ayrıntısı durur. Teknik notlar ve bilinen açıklar:
[docs/planlar/DEVAM.md](docs/planlar/DEVAM.md).

Etiketler:
- **[Ladmin]**: yalnız panelde değişiklik.
- **[İkisi]**: panelle birlikte AsilPOS'ta da değişiklik gerekir.
- **[Sahip]**: kodla değil, ayarla ya da hesapla çözülür.

AsilPOS deposunda değişiklik gerektiren her madde sahibin onayını bekler.

## Bitenler (25 Kasım – 4 Aralık 2026)

- **ST1-6 dilim 2b (6-2): günlük işte kesinleşme, Dönemi mühürle, mühürlü dönemin notu** (5 Aralık; dal `st1-6-2b`; 0.51.0; göç
  yok): sabah işi açık dönemi olan her şubede (kimlik sırasıyla, birbirinden yalıtık) kesinleşen açılışı dondurur ve kesinleşen
  dönemi `otomatik` mühürler (`src/server/stok-defteri-gunluk.ts`); `bekliyor` hata değil, nedeni iş satırında, aynı koşuda yeniden
  denenmez; birikmiş dönemler aynı koşuda yetişir, ikinci koşu yazmaz. Eldeki stok'ta Dönem mührü kartı: yalnız yönetici, kapatan tam
  sayım yoksa basılamaz (neden kartta), onay penceresi şube, günler, yazım ve iptal yasağı, personelin sayımı ve geri alınamazlığı
  söyler; düğme açık dönemin kimliğini gönderir (çift tıklama ikinci dönemi mühürlemez); son mühürlü dönemin notu (elle /
  kendiliğinden). İş sağlığında yeni `stokDefteri` adımı ve adım notu. **Birleştirme koşulu:** kasanın `donem` metni (kasa
  0.33.2) iki şubede kurulu ve bağımsız inceleme. [plan §18](docs/planlar/surekli-stok.md), [docs/STOK-DEFTERI.md › 10d](docs/STOK-DEFTERI.md).
- **ST1-6: mührün dördüncü ön koşulu, transfer değerleme farkı** (5 Aralık; dal `st1-6-transfer-farki`; sürüm artmaz, göç yok;
  düğme ve günlük işin mühür adımı dilim 2b): alıcı gönderenden önce mühürlendiyse gönderen mühürlenirken transfer çıkışını
  alıcının saklı girişine sabitler, kendi FIFO değeriyle farkı aynı türde (`transfer_cikis`), miktarsız, `transfer-farki:` kaynaklı
  ayrı satıra ve özetin `transferDiff`'ine (sürüm 2) yazar (fark eksi ya da artı); iki şubede çıkış + giriş = 0 (istisnalar: malzeme
  bir şubede izlenmiyor ya da yeniden sayılmalı; miktarı tutmayan eş, sunucuda uyarı; yuvarlama), yürüyüş ve özdeşlikler aynı. Kesim
  seçimi yok: alıcının mührü açık gönderenin yürüyüşünü her zaman kendi kesimiyle okur (bağımsız inceleme: seçim sonucu düğmeye
  basılan güne ve karşı şubenin sayımına bağlıyordu). Fark satırı zincirde, iki mühür arasında gönderenin dönemine geç kayıtta,
  gönderenin dönemi daha uzunsa ya da sayımı sonradan silinirse ve tahmini fiyatla dondurulan girişte doğar. Mühür transfer ettiği
  şubelerin kilitlerini de alır, kilidin içinde karşı şubenin saklı satırlarına bakar. Sonrakilere: 2b'nin günlük işi okunamayan
  transferin `bekliyor`'unu döngüde denemez; 6-4/6-5 "Transfer (giden)" = `transfer_cikis − transferDiff`, fark ayrı; 6-3'e açık
  soru (yeniden mühürlenen alıcı). [plan §9.3, §18 madde 4](docs/planlar/surekli-stok.md).

Bitenler'de yalnız ana dala yeni girmiş işin satırı geçici olarak durur (açık PR'larla çakışmasın diye); bir sonraki belge
güncellemesinde silinir. Önceki kayıtlar git geçmişinde ve `SURUM-NOTLARI.md`'de.

## Açık işler

Sıra KALANLAR.md §4'teki gibidir. Yeni madde etiketle ve iş koduyla tek satır eklenir; ayrıntı bir plan belgesindeyse
bağlantı verilir, değilse DEVAM.md'ye yazılır.

- **[Ladmin] ST1-6 dilim 6-3a: mühür koruması** (5 Aralık; dal `st1-6-3a`; 0.54.0; göç 0121, para hesabı yok): mühürlü dönemi
  koruyan tetikler ve yeniden mühür geçişi, boş `stock_ledger_reseals`, sayım yazımının paylaşımlı defter kilidi ve mührün sayım
  damgası, açılışın değer denetimi, açık soru 1 (personel herhangi bir şubede mühürlü aya kalem eklemez), Stok sayımı'nda yöneticiye
  mühürlü ay uyarısı. Sonra **6-3b**: Yeniden mühürle ve "Sayım mühürden sonra değişti" kartı (ilk mühürden, en erken 1 Ocak 2027,
  önce). [plan §18](docs/planlar/surekli-stok.md), [docs/STOK-DEFTERI.md › 10d](docs/STOK-DEFTERI.md).

- **[Ladmin] L10 (P5'in kalanı): 2027 bordro değerleri.** Asgari ücret, gelir vergisi tarifesi, istisna, PEK sınırları ve
  asgari ücret desteği açıklanınca `src/lib/bordro/rules-2027.ts` › `ACIKLANAN_2027`'ye girilir; o güne dek 2026 değerleri
  panelde uyarıyla ([docs/AYARLAR.md](docs/AYARLAR.md)). Şubeler › POS oranı formunda ay seçicisi yok: bu aydan itibaren
  yazar, yanlış ay Ayarlar › Ay bazlı değişiklikler'den kaldırılır.
- **[Ladmin] Nakit planının üç eski Vergi ayarı.** Nakit planının bordrosu eski Vergi ayarlarından üç değeri okur (hesap
  döneminin başı, asgari ücret desteği, SGK işveren payının elle değeri; `integration_state` › `tax.settings`); Vergi bölümü
  kalkınca ekranları da gitti, değerler son girildiği gibi. Değiştirmek gerekirse Ayarlar › Personel'e taşınır
  (`src/lib/bordro/settings.ts`). Para; bağımsız inceleme gerekir.
- **[Ladmin] P6: Excel'den kalan sabit listeler ekrandan düzenlenebilsin** (orta; ayrıntı DEVAM.md › P6).
- **[Ladmin] P8: fotoğraf okuma doğruluğu** (orta; ayrıntı DEVAM.md › P8). Regresyon seti sahibin gerçek (adları gizlenmiş)
  Z ve fiş fotoğraflarını bekler (KALANLAR P8-foto).
- **[Ladmin] EX1 PR 16** (tahminde takvim günü): isteğe bağlı, sahibe sorulmadan yapılmaz (soru KALANLAR §5'te).

## Dalga 3 (sonra)

- [x] [Ladmin] "Müdür" rolü (27 Kasım, #163; docs/ROLLER.md'nin andığı madde). Aynı PR'ın salt okunur Muhasebeci rolü
  4 Aralık'ta kaldırıldı.
- [ ] [İkisi] Kişi bazında kayıp önleme özeti: panel tarafı bitti (Raporlar › Kayıp önleme; kasa farkı sayana, zayi / ikram
  girene göre). Kalan: AsilPOS'un iptali yapanı ve ikram edeni panele göndermesi; sahibin kararını bekler (KALANLAR §5).
- [ ] [Sahip] Çok şubeli kasa: Ayarlar › AsilPOS › Marina bölümünde geçiş günü 22 Kasım 2026 mı bakılır; Marina dışındaki
  şubede Marina'nın anahtarını almış kasa varsa yeni kurulum kodu gönderilir (doğrulanmadı).

## Sahibin tarafında (kod değil)

Asıl liste KALANLAR.md §5'tedir; burada yalnız orada olmayanlar.

- [ ] Belge tarayıcı gerçek iPhone ve Android'de bir kez denensin (vizör, otomatik çekim, tarama ekranı).
- [ ] Marina'nın gün sonu e-postasını almak isteyen adres Kasa › Rapor alıcıları'nda olmalı (25 Kasım'dan beri sabah
  e-postasının adresleri almaz).
