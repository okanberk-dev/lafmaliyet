# Devam notu: açık işlerin teknik ayrıntısı

> Bu dosyada yalnız AÇIK işlerin teknik notu, sonrakilere ipuçları ve bilinen açıklar durur; iş ana dala girince bölümü
> silinir (tarihçe git geçmişinde ve `SURUM-NOTLARI.md`'de). Güncel durum, sıra ve kurallar [KALANLAR.md](../../KALANLAR.md)'de,
> iş listesi [YAPILACAKLAR.md](../../YAPILACAKLAR.md)'de.

## G2: bekleyen kurulum kodlarının tek seferlik iptali ve iki ortam notu

`scripts/g2-kurulum-kodu-iptal.ts` bu bölümü anar. 0.42.1'den ÖNCE kasası açılışla kurulmuş, sonra yerine geçirme kodu
gönderilip aynı kasa açılışla yeniden bağlanmış şubede o kod hâlâ geçerli olabilir (`kayit.at` aynı kasada güncellenmiyor).
Tek seferlik çözüm: kaydı `yol: "acilis"` ve `durum: "kurulu"` olan şubelerin bekleyen (`used_at`, `revoked_at` boş) kurulum
kodlarını iptal etmek. Betik hazır, SAHİBİN ONAYIYLA çalışır: `DATABASE_URL=… npx tsx scripts/g2-kurulum-kodu-iptal.ts` (kuru;
`lm_a1_canli`'da 0 kod) → `--uygula`. Kodlar 14 günde kendiliğinden de düşer.

Doğrulanmadı (ortam): `ASILPOS_SITE_SECRET` ile `KARAOKE_SYNC_SECRET` aynı girilirse kasaya giden site anahtarı Paraşüt aracı
ucundan belirteç alabilir (Vercel'de ikisinin farklı olduğu sahipte denetlenir; ajan yalnız adları görür); `YONETIM_URL`
tanımsızsa konsol panel adresinden de açılır.

## Kod paketlerinin kalanı

### P4 artığı: kırılgan testler

Kaynak metnine bakan testler (`assert.match(src, /…/)`) yeni işlerde davranış testleriyle değiştirilir.

### P6. Excel'den kalan sabit listeler ekrandan düzenlenebilsin (orta)

KALANLAR §0'da üç dilim: DP5 fatura kategorileri (**yapıldı**, 0.102.0: `invoice_categories`, Ayarlar › Fatura
kategorileri; docs/PARASUT.md › 4a), DP6 hammadde kategorileri ve sayım grupları (**yapıldı**, 0.104.0: `ingredient_categories`
ve `count_groups`, Ayarlar'da iki kart; docs/AYARLAR.md § 10), DP7 sabit giderin grubu ve stopajı (**yazıldı**, 0.105.0,
PR #533: göç 0143 `fixed_expenses.panel_group` ve `rent_stopaj_item`; docs/PROMPT-VE-PLAN.md madde 3).

Sabit giderin "Para nereye gitti?" grubu ve kira stopajı kalemi işareti (stopaj çift sayım uyarısı) Giderler'in sabit gider
penceresinde seçilir; boş kalem bugünkü gibi adından bulunur, pencere addan önerir. Kalemin stopaj profili 27 Kasım'dan beri
pencerede seçiliyordu (KALANLAR "DP7 kararları").
Kafe dışı faturaların ortağın adını taşıyan kategorisi artık rolüyle ("ortak hesabı") tanınır; ad yalnız veritabanında ve göç
0141'in tohumunda (P2 denetimi, 26 Kasım; DP5).

### P8. Fotoğraf okuma doğruluğu (orta)

Yapay zekâ taranmış siyah-beyaz görüntüyü okuyor. Asıl fotoğraf da saklandığı için okuma asıl (ya da gri) hâlden yapılsın ya
da bir süre iki sonuç karşılaştırılsın. Gerçek (adları / tutarları gizlenmiş) 20–30 Z ve fiş fotoğrafından regresyon seti
(sahip fotoğrafları verince); istemler canlı modelle denenir (`FOTO_EVAL=1`), 24 Kasım'ın gerçek Z fotoğrafı değerlendirmeye
eklenir. Yazarkasa (banka POS) Z'sinin canlı değerlendirmesi ve doldurma kapısı ([okc-z.md](okc-z.md) § 17). Banka POS Z'sinin
ÖZET bölümündeki "Toplam KDV" okunmadı ("fotoğrafta yok"), fiş yanlışlıkla "farklı" çıktı: kodla okuma + istem örnekleri +
regresyon seti (27 Kasım gözlemi; düzeldiği doğrulanmadı).

### Sonra (değer düşük ya da büyük iş)

Ağır veri yolu ve Faturalar listesinin sayfalanması; asistanın ~60 işlem uyarlayıcısı (AS1 sözleşmesine geçiş,
[asistan-2.md](asistan-2.md)); şube başına kalan ayarlar (uyarı sesi / kontrol hatırlatma saatleri); Tükendi'nin şube başına
tutulması; karaoke "Gelmedi"; senkron Faz 2'nin panel tarafı; tedarikçi "Birleştir"; cari v2. Hangisinin hâlâ geçerli
olduğu iş başlamadan koddan bakılır.

## Bilinen açıklar ve doğrulanmamışlar (izleme)

- **Hesap kuralı sürümü 3** (personel maliyeti yasal bordrodan, Aralık 2026'dan): 5 Aralık 2026'da doğrulanan üç noktanın
  ikisi kapandı (bordro ayarının kapalı sürüm 3 ayını kaydırması 0.56.0, eski metinler 0.55.2; docs/AYARLAR.md §3, §7, §8).
  Bilinen, hata değil: süren ayda "Tümü" ile şube personel hücrelerinin toplamı hücre başına en çok 1 kuruş, personel
  bölümü ve kâr 2 kuruş ayrılabilir; ay bitince fark yok (tek kuruş politikası;
  `tests/personel-bordro-surum3.test.ts`).
- **Paraşüt'ten gelen İADE e-faturası:** ilk include reddedilirse (`active_e_document` yok) tedarikçi kartlı içeri alınmış
  İADE eksi gider yazılır (eski davranış). `cardOf` (Tedarikçiler kartı) adla eşleşince kartın vergi nosu gönderenin geçerli
  ve farklı vergi nosuyla çelişse de tedarikçi sayar (kural yalnız `invoicedFrom`'da). Tek eksi fatura eşleşen bütün kayıtları
  kapatır (aynı tedarikçi, ±31 gün, ±1 ₺); döviz iade e-faturası ham tutarıyla ₺ diye görünür; iadenin etiketi sonraki
  eşitlemede müşteri → tedarikçi değişebilir, özette duyurulmaz.
- **Paraşüt eşitlemesinin kapalı aya yazımı:** Paraşüt'te değişen fatura kapalı ayda kilitlenir ve onaya düşer (#411,
  0.57.2); e-faturadan açılmış kaydın e-fatura değişikliği ve tevkifatlı e-faturada boş KDV #418 ve #419 ile kilitli.
  Hâlâ kilitsiz iki yol (kapalı ay faturasının kalemlerinin yeniden okunması, bekleyen kaydın alış miktarları):
  `docs/DONEM-KAPANISI.md` §2 "Eşitlemenin henüz kilitlenmemiş yolları".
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
