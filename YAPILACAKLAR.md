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

## Bitenler

Şu an boş (5 Aralık 2026 belge turunda temizlendi).

Bitenler'de yalnız ana dala yeni girmiş işin satırı geçici olarak durur (açık PR'larla çakışmasın diye); bir sonraki belge
güncellemesinde silinir. Önceki kayıtlar git geçmişinde ve `SURUM-NOTLARI.md`'de.

## Açık işler

Sıra KALANLAR.md §4'teki gibidir. Yeni madde etiketle ve iş koduyla tek satır eklenir; ayrıntı bir plan belgesindeyse
bağlantı verilir, değilse DEVAM.md'ye yazılır.

- **[Ladmin] ST1-6 dilim 6-3b: Yeniden mühürle** ve "Sayım mühürden sonra değişti" kartı: **PR açık, inceleme bekliyor
  (0.55.0; göç 0122).** 6-3a (koruma) 0.54.0 ile ana dalda. İlk mühürden (en erken 1 Ocak 2027) önce canlıda olmalı: mühür anında girdilerin fotoğrafı tutulmazsa o dönemler
  yeniden mühürlenemez. Teknik notlar [DEVAM.md › ST1-6 dilim 6-3a](docs/planlar/DEVAM.md), [plan §18](docs/planlar/surekli-stok.md),
  sıra ve ilk adım KALANLAR.md §4.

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
