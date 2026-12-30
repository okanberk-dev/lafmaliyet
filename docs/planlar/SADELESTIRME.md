# Sadeleştirme envanteri (L9; 4 Aralık 2026)

KALANLAR §4.7 L9: "Basitleştirme: önce envanter belgesi, sonra küçük PR'lar (S27-sade, P9-temizlik)". Bu belge yalnız
envanterdir; hiçbir kod, tablo ya da ekran bu PR'da değişmez. Her satır ayrı, küçük ve geri alınabilir bir PR'a dönüşür.
Kaynaklar: eski DEVAM.md › "P9. Temizlik" ve "27 Kasım gece: durum ve sıra" madde 5 (5 Aralık'ta silindi, git geçmişinde; sahibin "kullanan ve satılacak işletmeler için
sade ekranlar" isteği), tamlık denetimi (`lafmaliyet-ekler/tamlik-denetimi-1-aralik.md`: L9 = S27-sade + P9-temizlik-a…d).
Tarama `origin/main` 0.32.3 üzerinden yapıldı.

**İlkeler (her PR için):** veri silinmez (tablo düşürmek ayrı, sahibin onaylı işi: MK3 gibi); eski adresler yönlenir; kasa,
Uzaktan ve site sözleşmeleri değişmez; Tuzla ve Marina'da aynı davranış; site yokken de çalışır; "rakam değişmez" testi
(EX1 çıpası) her temizlikte yeşil kalır.

## A. Kaldırılan özelliklerin kalıntıları (P9-temizlik-a)

| # | Kalıntı | Bugün nerede (tarama) | Öneri | Risk | Sonuç (6 Aralık, L9-b) |
| --- | --- | --- | --- | --- | --- |
| A1 | Satış tahmini (4 Kasım 2026'da kaldırıldı) | 13 kaynak dosyada ad olarak geçiyor (çoğu yorum ve geçmiş notu: `bugun/logic.ts`, `today-cafe.tsx`, `closed-days.ts`, `takvim.ts`, `job-health.ts`, `weekly/items.ts`, özel günler); şemada bir yorum | Yorum ve metinleri "tarihçe" cümlesine indir; çalışan kod yoksa dokunma | Düşük | **Bitti.** Çalışan kod yok; yorumlar tarihçe cümlesine indi (takvim, şema, haftalık özet, Kıyas). AsilPOS geçiş gününün onay penceresindeki "Satış tahmini … okur" maddesi silindi (kodun yapmadığını söylüyordu; görünür, 0.55.5). Günlük işlerin kullanılmayan `forecastStep`'i silindi; `forecast` adının adı ve metinleri eski çalışmalar için kalır. Asistanın `ozel_gunler` açıklaması "satış tahminine etkisi" yerine "girilmiş etki yüzdesi". Nakit planındaki "satış tahmini" ayrı ve canlı özellik (beklenen satış), dokunulmadı. Satış birleştirmesindeki "tatlı payı" anmaları tarihçeye indi; yalnız tatlı payının kullandığı, çağıranı kalmamış ay üst sınırı parametresi silindi (davranış aynı) |
| A2 | Hızlı sayım (`quick_counts` tablosu) | Şemada tablo; `bugun/logic.ts`, `job-health.ts`, `roles.ts`, `staff-requests.ts`, `notify/count-push.ts`'te ad | Okuyan/yazan kod kaldıysa ölü yolu sil; tablo kalır (MK3 benzeri ayrı onaylı iş) | Orta (personel istekleri türleriyle bağlı) | **Ölü yol yok.** Okuyan/yazan kod kalmamış: yalnız tarihçe yorumları, eski adreslerin yönlendirmesi (eski bağlantılar için kalır), şemadaki tablo ve tabloyu sınayan test. Personel isteklerinde `mal-taslak` türü yalnız yorumda; dokunulmadı |
| A3 | Mal siparişi (sipariş önerisi, WhatsApp siparişi) | Şemada tablo; Bugün, Onaylar (`ops-section.tsx`, `recent-decisions.tsx`), `staff-requests` çekirdeğinde istek türü | Önce sahibe sor: özellik canlıda kullanılıyor mu (plan `planlar/siparis.md` 27 Kasım'da güncellendi); kullanılmıyorsa ekran ve istek türü gizlenir, veri kalır | Orta–yüksek (onay kuyruğu) | Kapsam dışı (sahibin kararı) |
| A4 | Eski `kasa-pos` fotoğraf türü | 25 kaynak dosya; `ai_calls.feature` ve fotoğraf türlerinde değer | Değer veridir, kalır (eski kayıtlar okunur); yalnız yeni yazım yolu yoksa kod yolu "eski" diye işaretlenir | Düşük; değeri silmek veri bozar | **İşaretlendi.** Yeni yazım yolu yok: yükleme ve yeniden okuma `kasa-okc` yazar (eski sayfanın isteği de çevrilir). Kalan yollar (kayıtlı eski okumanın gösterimi, eski fotoğrafın rapora bağlanırken kendi türünü koruması, banka fişi okuyucusu) "eski kayıt" yorumuyla işaretlendi |
| A5 | Kıyas | `src/app/panel/kiyas-card.tsx` Genel bakış'ta **etkin** (son günün cirosu ve kıyası); DEVAM'daki "Kıyas kartı kalıntısı" ifadesi eski Kıyas ekranını anlatıyor olmalı | Kart kalır; eski ekranın yolu ve metinleri (`weekly/items.ts`, `weekly/collect.ts`) taranır | Düşük | **Ölü yol yok.** Eski Kıyas ekranının yolu ve metni kalmamış; `weekly/items.ts` ve `collect.ts`'teki anmalar etkin Kıyas kartının şube-gün eşlemesine (`src/lib/kiyas.ts`). Kartın yorumundaki "Özel günler › kapalı" Kasa raporu › kapalı günler oldu |
| A6 | Mutabakat bölümü (28 Kasım'da kaldırıldı, `docs/arsiv/MUTABAKAT.md`) | `src/server/mutabakat/` sabah işinde hâlâ adım (`body.mutabakat`) | Adımın hâlâ gerekli olup olmadığı (POS blok günleri) ayrıca doğrulanır | Orta | **Gerekli, dokunulmadı.** Kalan tek parça ekstrelerin 90 günlük KVKK saklama süresi (`purgeExpiredStatements`); 28 Kasım'a kadar yüklenenler en geç 27 Şubat 2027'de silinir. O tarihten sonra adım ve dosya kaldırılabilir (tablolar ayrı onaylı iş) |
| A7 | Özel günler bölümü | L5'te kaldırılıyor (ayrı PR) | — | — | L5'te yapıldı |

## B. Bayat plan belgeleri (P9-temizlik-b)

`docs/planlar/` altında 60 dosya. İlk dalgadan kalan ve bugünün kurallarıyla çelişebilecek olanlar (son değişiklik tarihi):
`BRIEF2.md`, `CRITIQUE.md`, `PROMPT.md`, `DIGER-OTURUM.md`, `today.md`, `insight.md` (23 Ekim), `CRITIQUE2.md`, `siparis.md`
(27 Kasım), `KALAN-ISLER.md` (26 Ekim başlıklı; 2 Aralık'ta dokunuldu, testler içinden cümle denetliyor).

- **Öneri:** her birinin başına tek satır "Tarihçe: bu belge {tarih} durumunu anlatır; güncel sıra KALANLAR.md" notu; içerik
  silinmez. `KALAN-ISLER.md` ve `ux-sade.md`'nin cümlelerini testler okuyor (`tests/predeploy.test.ts` vb.): not eklemek testleri
  kırmaz, metin silmek kırar.
- Arşive (`docs/arsiv/`) taşımak bağlantıları ve asistan bilgisini değiştirir; şimdilik önerilmez.

## C. Birleşmiş uzak dallar (P9-temizlik-c)

GitHub'da 348 uzak dal; 224'ü main'e birleşmiş (24'ü `wip/*`). Silmek geri alınabilir (dal SHA'sı PR'da durur) ama dışarıya
dönük bir işlem: **sahibin onayıyla**, toplu ve günlüğe SHA listesi yazılarak (`git push origin --delete …`). Açık PR'ı olan
ve kasa/site hattının kullandığı dallar dışarıda tutulur. Worktree'ler (`~/Downloads/asilpos-worktrees`) silinmez kuralı sürer.

## D. Çok büyümüş dosyalar (P9-temizlik-d)

| Dosya | Satır | Bölme önerisi |
| --- | --- | --- |
| `src/lib/calc/engine.ts` | 45 | **Bölündü** (`src/lib/calc/engine/`); kalan: `model.ts` (2.816 satır) içindeki `createModel` (T36). İlk öneri: Ürün ekonomisi, satış ayı, Gelir-gider satırları, stok/FIFO ayrı modüllere; `createModel` dışa açtığı API'yi korur (EX1 PR 6'nın `priceEconomics` / `pnlYearValue` çıkarımı ilk adımdı) |
| `src/server/db/schema.ts` | 175 | **Bölündü** (`src/server/db/schema/`, dokuz dosya). İlk öneri: Alan alan dosyalara (drizzle birden çok şema dosyasını okur); göç üretmediği `drizzle-kit generate` ile kanıtlanır (L6'nın CI adımı) |
| `src/app/panel/sayim/stock-form.tsx` | 2.462 | Satır, ek kalem, özet ve sıfırlama bileşenleri ayrı dosyalara |
| `src/app/panel/kasa/cash-form.tsx` | 2.140 | Bölüm bölüm (açılış, ödemeler, kasadan çıkanlar, ÖKC) |
| `src/server/parasut/sync.ts` | 2.129 | Fatura, kalem, bağlantı ve kapalı ay kuralları ayrı |
| `parasut-client.tsx`, `workbook.ts`, `expenses-client.tsx`, `invoices-client.tsx`, `sales-client.tsx`, `recipe-editor.tsx`, `supplier-client.tsx` | 1.750–2.010 | Sayfa başına "liste / pencere / mantık" üçlüsü |

Bölme davranış değiştirmez; her biri "tip + test + derleme aynı" kanıtıyla ayrı PR. Kaynağı metinle denetleyen testler (dosya yolu
okuyanlar) bölmeyle birlikte güncellenir.

## E. Sade ekranlar (S27-sade; sahibin "kullanan ve satılacak işletmeler için" isteği)

Az kullanılan alanların gizlenmesi ya da ayara taşınması. Envanter adayları (her biri sahibe göstermeden önce kullanım ölçülür:
işlem geçmişi ve sayfa günlüğü):

| Ekran | Aday | Öneri |
| --- | --- | --- |
| Kenar çubuğu | Yönetici menüsünde birbirine yakın girişler (ör. Faturalar, Paraşüt, Tedarikçiler; Analiz ve Genel bakış kartları) | "Gelişmiş" katlanır grup; arama ile hepsi bulunur (`ux-sade.md` §3'ün devamı) |
| Ayarlar | Fotoğraftan okuma modelleri, hesap kuralı sürümü, ay bazlı oranlar | "Gelişmiş ayarlar" altına; satılan işletmede varsayılanlar |
| Kasa raporu | ÖKC, banka POS, Pavo karşılaştırması alanları | Yalnız o donanım kurulu şubede (şube özelliği), satılan işletmede kapalı başlar |
| Genel bakış | Ay sonu tahmini, içgörüler, kıyas, nakit planı kartları | Kart sırası ve gizleme kullanıcı tercihi (hesap başına) |
| Site bağlı alanlar | Zaten `siteBagli(şube)` ile gizli | Satılan işletmede denetim: site izi kalan yer listesi (DS-1'in devamı) |

## İlerleme

- **4 Aralık, dal `l9-kucukler` (yalnız belge ve ölü kod; görünür değişiklik yok, sürüm artmaz):**
  - B yapıldı: dokuz bayat plan belgesinin başlığının altına "Tarihçe" notu (içerik silinmedi; testlerin okuduğu cümleler aynı).
  - A1'in ilk parçası yapıldı: Bugün › "Bugün kafede" kartında satış tahmininin yoğunluk ve tatlı satırlarının dalları ve tür
    adları kaldırıldı (bu satırları üreten kod 4 Kasım'dan beri yok; `tests/bugun.test.ts` artık yokluğunu denetler).
  - A1'in kalanı ertelendi: sabah e-postasındaki boş `forecast` kutu yuvası (onu dolduran kaynak yok) kaldırılabilir ama
    `tests/hatirlaticilar-digest.test.ts`'teki on kadar test kutu sırasını ve "haber sayılmayan kutu" kuralını bu yuva
    üzerinden sınıyor; kaldırmak o testleri haber sayılmayan başka bir kutuya taşımayı gerektirir (ayrı PR).
  - Not (davranış, bu PR'da değil): `src/server/notify/digest.ts` `branchGroupExtras` birden çok şubeli alıcı grubunda
    kutuları birleştirirken `staffDocs`'u listeye almıyor (yalnız commission, kontrol, forecast, approvals); üç ve daha çok
    kasalı grupta personel belgesi kutusu düşüyor olabilir. Bugün iki kasa var; ayrı düzeltme PR'ı.

- **4 Aralık, dal `l9-temizlik-a` (0.49.1):**
  - A1'in kalanı yapıldı: sabah e-postasının boş `forecast` yuvası kaldırıldı (şablonun türü, sıra, ton, metin ve düz metin
    satırı; "haber sayılmayan kutu" kuralı genel `news: false` ile sürüyor, testleri onay kutusu üzerinden). Haftalık
    özetin kullanılmayan `forecastLine`'ı ve testi silindi. `job-health.ts`'teki `forecast` adımı adı eski kayıtlar için
    kalır (o dosya açık muhasebeci PR'ında; ayrıca bakılır).
  - Yukarıdaki not düzeltildi: birden çok şubeli alıcı grubunun ek kutuları artık bütün kutularla birleşir
    (`mergeGroupExtras`, `DIGEST_EXTRA_KEYS`; personel belgeleri kutusu düşmez). Bugün iki kasa olduğu için görünür fark yok.
  - İnceleme düzeltmesi (sürüm 0.49.1, düzeltme): birleşen kutunun konu parçası ve başlığı ilk şubeden kopyalanıyordu,
    sayı ve tür eksik kalıyordu. Kaynak artık şubenin verisini (`regroup`) verir; grup kutusu toplamdan yeniden kurulur
    (personel belgeleri, kontrol, onay bekleyenler; komisyon firmanın olduğu için uyarılar bir kez). Satır sınırı ve
    "ve N … daha" satırı toplama, bir kez.
  - A2 tarandı: hızlı sayımın okuyan/yazan kodu kalmamış (yalnız tarihçe yorumları ve şemadaki tablo); tablo MK3 gibi
    ayrı onaylı iş.
  - **S27-sade (E) bu PR'da yok:** her aday için önce kullanım ölçülmeli ve sahibe ekran görüntüsüyle önerilmeli (yukarıdaki
    kural). Ölçüm: işlem geçmişi (`activity_log.action`) ve sayfa günlüğünden son 30 günde aday ekranların kullanımı;
    kenar çubuğu ve Ayarlar adayları açık muhasebeci PR'ının dosyalarında (`sidebar.tsx`, `nav.ts`, `sections.ts`), o
    birleşince.

- **6 Aralık, dal `l9b-olu-yollar` (0.55.5, düzeltme):** A1, A2, A4, A5 ve A6'nın sonucu yukarıdaki tabloda. Görünen tek
  değişiklik AsilPOS geçiş gününün onay penceresinden satış tahmini maddesinin kalkması. Ayrıca `src/lib/asilpos/eski-adlar.ts`
  hesap sözleşmesi yorumu düzeltildi (belge 5 Aralık'ta yeni ada geçti).

## Sıra önerisi

1. B (belge notları; yalnız belge, risksiz) → 2. A1 ve A5 (yorum/metin) → 3. A2 (ölü kod) → 4. D'den en büyük iki dosya
(`engine.ts`, `schema.ts`; L6 adımıyla korunur) → 5. E (sahibe ekran görüntüsüyle önerilir) → C ve A3 sahibin onayıyla.
