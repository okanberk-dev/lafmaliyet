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

- **[Ladmin] L10 (P5'in kalanı): 2027 bordro değerleri.** Asgari ücret, gelir vergisi tarifesi, istisna, PEK sınırları ve
  asgari ücret desteği açıklanınca `src/lib/bordro/rules-2027.ts` › `ACIKLANAN_2027`'ye girilir; o güne dek 2026 değerleri
  panelde uyarıyla ([docs/AYARLAR.md](docs/AYARLAR.md)). Şubeler › POS oranı formunda ay seçicisi yok: bu aydan itibaren
  yazar, yanlış ay Ayarlar › Ay bazlı değişiklikler'den kaldırılır.
- **[Ladmin] P6: Excel'den kalan sabit listeler ekrandan düzenlenebilsin** (orta; ayrıntı DEVAM.md › P6).
- **[Ladmin] P8: fotoğraf okuma doğruluğu** (orta; ayrıntı DEVAM.md › P8). Regresyon seti sahibin gerçek (adları gizlenmiş)
  Z ve fiş fotoğraflarını bekler (KALANLAR P8-foto).
- **[Ladmin] EX1 PR 16** (tahminde takvim günü): isteğe bağlı, sahibe sorulmadan yapılmaz (soru KALANLAR §5'te).
- **[İkisi] Uzaktan'da menüden fiyat düzenleme: K1'in birleşmesi ve dalga 2** (KALANLAR §4 satır 12).
- **[Ladmin] Siteye bağlamada fiyat: #410'dan kalan küçükler** (KALANLAR §4 satır 11b; eski bölünmüş ürünlerin çevrimi sahibin
  kararında, §5 soru 13).
- **[Ladmin] Paraşüt kapalı ay kilidi: #411'den kalan küçük notlar** (KALANLAR §4 satır 3b).
- **[İkisi] KP: Kenya perakende (Madame Coco).** Panelde dal `sube-tipi-sihirbazi` (göç 0127 provası bekliyor), sırada KP-10 ve
  KP-9; Kenya şubesi açılışı KP-9'u bekler (para birimi kapısı; KALANLAR §1; plan kasa deposunda `docs/09-KENYA-PERAKENDE.md`).
- **[Ladmin] KP: ülkeye göre bordro:** yabancı şubenin çalışanı bugün Türkiye'nin SGK oranlarıyla hesaplanıyor
  ([docs/SUBE.md](docs/SUBE.md) › Şube tipine göre ekranlar).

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
