# Devam notu: açık işlerin teknik ayrıntısı

> Bu dosyada yalnız AÇIK işlerin teknik notu, sonrakilere ipuçları ve bilinen açıklar durur; iş ana dala girince bölümü
> silinir (tarihçe git geçmişinde ve `SURUM-NOTLARI.md`'de). Güncel durum, sıra ve kurallar [KALANLAR.md](../../KALANLAR.md)'de,
> iş listesi [YAPILACAKLAR.md](../../YAPILACAKLAR.md)'de.

## Kod paketlerinin kalanı

### P4 artığı: kırılgan testler

Kaynak metnine bakan testler (`assert.match(src, /…/)`) yeni işlerde davranış testleriyle değiştirilir. İlk on dosya çevrildi
(21 Aralık 2026): `grep -rn "assert.match(src" tests` 94 dosyada 353 eşleşmeden 85 dosyada 227'ye indi. Çevrilen her
denetimin eski testin yakaladığı hatayı yakaladığı kodu bozarak (mutasyon; bozma geri alındı) gösterildi. Sahne
yardımcıları: `tests/helpers/kanca-sahnesi.ts` (istemci bileşenini kancalarıyla tarayıcısız çizer; sahte pencere / belge /
dokunma, React 19 geçiş ertelemesi), `tests/helpers/canli-sahnesi.ts` (uyarı motorunun sahteleri). Bilinçli mimari kaynak
denetimleri kalır (aşağıda "kalır").

| Dosya | Önce → kalan | Davranış testi | Kalır (bilinçli) |
| --- | --- | --- | --- |
| terimler | 18 → 1 | Terim bileşeni ve menü kartı kanca sahnesinde | ekranlardaki kullanım taraması (`at`), FACTOR_TIP tek kaynak |
| hatirlaticilarim | 16 → 0 | çapa/atama eylemleri `hatirlaticilarim-db`; uyarı merkezi sahnede | göç SQL'i, CSS (başka değişkende) |
| canli-yoklama | 16 → 0 | uyarı merkezi sahne + sahte saat; sağlık ucu; hata sayfaları; tercihler | `"use client"` (Next kuralı), kabukta `awaiting` yok |
| arayuz-duzeltmeleri | 15 → 0 | karaoke alarmı ve kasaya işle sahnede; Bugün / Yardım / Sayım `arayuz-duzeltmeleri-db` | — |
| uygulama-modu | 12 → 0 | düzen metadata'sı, AppMode dokunma sahnesi, kurulum kartı; Hesap kartı `uygulama-modu-db` | standalone CSS |
| sube-rapor | 11 → 0 | ızgara sahnede; eylemler, Gelir-gider, Bugün ve zil `sube-rapor-db` | ModPOS föy karşılaştırmasının geri gelmemesi |
| stok-kasa | 11 → 0 | altı imzalı uç yol işleyicisiyle; hammadde uçları `stok-kasa-db` | makine ucu oturum kullanmaz, içe aktarma yasağı |
| kasa-ay-bilgisi | 11 → 0 | boş ay satırı, veri ayları, yükleyici `kasa-ay-bilgisi-db` | saat okumalardan sonra (Next cacheComponents) |
| veritabani-baglanti | 10 → 0 | havuz ayarları createDb'den; $client ve süre satırı `veritabani-baglanti-db`; para günlüğü `para-bicimi-db` | — |
| recete-onay | 7 → 0 | öneri, geri çekme, karar `recete-onay-db` (gerçek oturum, eşzamanlı karar) | — |

Davranışla yakalanamayan üç bozma: kasanın özel gün süzgeci (`kind = 'kapali'`; `closedDaysIn` yeniden süzer, eşdeğer),
dünkü kasa devrinin kasa şubesi (`kasaSubesi` zaten kasanın şubesi, eşdeğer), reçete önerisinin bekleyen araması
(durum koşulu kalksa Postgres yine bekleyeni önce verdi; bekleyenlere tekil dizin ve güncellemenin koşulu zaten korur).

Kalan dosyalar (eşleşme sayısına göre; ad `tests/<ad>.test.ts`). Bir kısmı bilinçli mimari denetimdir ve çevrilirken kalır
(ör. yonetici-guvenlik'te "başka yerde kullanılmaz", sohbet ucunun uygulama / geri alma eylemlerini içe aktarmaması,
içe aktarma ağacı taramaları):

| Eşleşme | Dosya | Dosyalar |
| --- | --- | --- |
| 7 | 2 | bugun, giris-cihaz |
| 6 | 5 | bordro-ayarlari, magaza-mal-kabul, site-urun-ekle, uyari, yonetici-guvenlik |
| 5 | 7 | pompa, satis-eslestirme-ue2, sayim-sube, sihirbaz-cift-dokunus, sube-gorunumu, sube-okuma, sube-yayini |
| 4 | 13 | foto-ucuz-once, kacak, konsol-sihirbazlari, kontrol-listeleri, odenmez-ciro, onay-kuyrugu, perakende-katalog, perakende-vergi, stok-defteri-fatura-db, sube-ayrimi-alanlar-6, tukendi, uyari-sesi-saatleri, zil-odemeler |
| 3 | 9 | asistan-ses-pel5, bildirim-alicilari, karaoke-doluluk, kenar-cubugu, migrations, mk4c-yukleme-kalkti, panel-hiz, satis-kaynagi, sube-secici |
| 2 | 20 | asil-yonetici, asilpos-baglanti-kimlik, asilpos-metin, cari-sayfa, claude-guvenlik, fatura-sube, hizli-siparis-kaldirildi, kasa-guncelleme, kasa-raporu, modpos-kasa, para-kapsami, parola-kurtarma, reminders, sayfa-basligi, sayim-hiz, stok-belgesi, stok-defteri-paket-db, sube-ayrimi-alanlar, veritabani-canli-tut, zil-bildirim-sifre |
| 1 | 29 | ai-istemci, asilpos, asilpos-tokenkablo, cari-ay, cari-kasa-sube, donem-kapanisi-genis-db, fiyatlar, gelir-gider-baglanti, gerekceli-artiklar, hatirlaticilar-digest, iade-karti-metni, kacak-magaza, karaoke-istek, kasa-duzeltme-istegi, kasa-istek, kullanicilar-erisim, magaza-urun, paket-kitap-yuvarlama, predeploy, roller, satis-sube-form-db, sayim-ekle, site-ping-isi, stok-defteri-satis, sube-ayarlari-2, terimler, whatsapp-tek-kaynak, yonetici-onayi, zayi-ikram |

### P8. Fotoğraf okuma doğruluğu (orta)

Yapay zekâ taranmış siyah-beyaz görüntüyü okuyor. Asıl fotoğraf da saklandığı için okuma asıl (ya da gri) hâlden yapılsın ya
da bir süre iki sonuç karşılaştırılsın. Gerçek (adları / tutarları gizlenmiş) 20–30 Z ve fiş fotoğrafından regresyon seti
(sahip fotoğrafları verince); istemler canlı modelle denenir (`FOTO_EVAL=1`), 24 Kasım'ın gerçek Z fotoğrafı değerlendirmeye
eklenir. Yazarkasa (banka POS) Z'sinin canlı değerlendirmesi ve doldurma kapısı ([okc-z.md](okc-z.md) § 17). Banka POS Z'sinin
ÖZET bölümündeki "Toplam KDV" okunmadı ("fotoğrafta yok"), fiş yanlışlıkla "farklı" çıktı (27 Kasım gözlemi): istem ve kodla okuma
artık bu satırı tanıyor (`src/lib/photo-read/prompts.ts`, `tests/okc-ozet-kdv.test.ts`); gerçek fotoğrafla canlı modelde denenmedi.

### Sonra (değer düşük ya da büyük iş)

Ağır veri yolu ve Faturalar listesinin sayfalanması; asistanın ~60 işlem uyarlayıcısı (AS1 sözleşmesine geçiş,
[asistan-2.md](asistan-2.md)); şube başına kalan ayarlar (uyarı sesi / kontrol hatırlatma saatleri); Tükendi'nin şube başına
tutulması; karaoke "Gelmedi"; senkron Faz 2'nin panel tarafı; tedarikçi "Birleştir"; cari v2. Hangisinin hâlâ geçerli
olduğu iş başlamadan koddan bakılır.

## Bilinen açıklar ve doğrulanmamışlar (izleme)

- **Ortam anahtarları (G2'den, doğrulanmadı):** `ASILPOS_SITE_SECRET` ile `KARAOKE_SYNC_SECRET` aynı girilirse kasaya
  giden site anahtarı Paraşüt aracı ucundan belirteç alabilir (Vercel'de ikisinin farklı olduğu sahipte denetlenir; ajan
  yalnız adları görür); `YONETIM_URL` tanımsızsa konsol panel adresinden de açılır.
- **Hesap kuralı sürümü 3** (personel maliyeti yasal bordrodan, Aralık 2026'dan): 5 Aralık 2026'da doğrulanan üç noktanın
  ikisi kapandı (bordro ayarının kapalı sürüm 3 ayını kaydırması 0.56.0, eski metinler 0.55.2; docs/AYARLAR.md §3, §7, §8).
  Bilinen, hata değil: süren ayda "Tümü" ile şube personel hücrelerinin toplamı hücre başına en çok 1 kuruş, personel
  bölümü ve kâr 2 kuruş ayrılabilir; ay bitince fark yok (tek kuruş politikası;
  `tests/personel-bordro-surum3.test.ts`).
- **Paraşüt'ten gelen İADE e-faturası:** bilinen beş açığın beşi de kapandı (PARASUT-IADE 1–5; docs/PARASUT.md §2a).
  Kalan: geçmişte yanlış yazılmış kayıtlara toplu düzeltme yapılmadı (yalnız bundan sonraki eşitleme doğru davranır;
  pencerede yeniden görülen fatura eşitlemenin olağan kuralıyla düzelir); döviz tedarikçiye iadesi (e-fatura listesi kur
  vermez) Faturalar'daki eksi faturayla kendiliğinden eşleşmez; ilk include reddedilip iade faturasının türü tek okumayla
  da hiç okunamazsa (Paraşüt `active_e_document`'ı tek okumada da reddeder ya da bağlı e-faturayı vermezse) yeni iade
  faturası eksi gider yazılmaz, özet her eşitlemede söyler; panelde kaydı olan iade faturası eskisi gibi eşitlenir.
- **Sesli asistan (EL1):** canlı ElevenLabs'te telaffuz sözlüğünün yüklenmesi ve ajana bağlanması, Türkçe sesin alias'ları
  okuyuşu, gerçek tarayıcıda mikrofon (iPhone Safari, Android Chrome) ve canlı ajanla uçtan uca görüşme doğrulanmadı;
  kurulum betiğinin (`scripts/elevenlabs-setup.ts`, önce `--kuru`) PEL-3 ve PEL-4'ten sonra canlıya karşı çalıştırıldığı
  belgelenmedi. Firefox'ta yeniden örnekleme modülü CDN'den istenir: CSP uygulanınca orada yalnız yazılı asistan çalışır.
  PEL-3b (yöneticiye dosya ekleme) gerçek tarayıcıda denenmedi: telefonda kamera / galeri, önizleme → kart → Onayla ve
  açık görüşmede ajanın "belge okundu" bağlamını nasıl söylediği (`sendContextualUpdate`) canlı ajanla doğrulanmalı.
- **Yeni kaydın şubesi (SA-1):** formda şube karışıklığı gerçek ekranda yeniden üretilemedi, önlem alındı (`useId` alan
  kimlikleri, sayfa gizlenirken pencereler kapanır); kök neden doğrulanmadı. Canlıda yeniden görülürse tarayıcıda
  `document.querySelectorAll('input')` ve Activity ağacına bakılır.
- **Ay sonu tahmini (L3):** hedef kâr penceresinin telefonda görünümü (390 px) ve ilk gerçek zarar uyarısı canlıda görülmedi.
