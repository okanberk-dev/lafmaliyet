# ModPOS envanteri: görünen metinler, kasa adı değişmezi, belge ve test etkisi (MK4-b)

Bu dosya [modpos-veri-aktarimi.md](modpos-veri-aktarimi.md)'nin ekidir: MK4-b1'in (görünen metinler) iş listesi ve her PR'ın
"ModPOS kalmadı" denetiminin başlangıç noktası. Kaynak: `main` @ `005f9bc3` (1 Aralık 2026). Yalnız belge; kod değişmedi.

Nasıl üretildi (yenilemek için):

```text
git grep -n -I "ModPOS" -- src        # tam yazımlı "ModPOS": yorum olmayan satırlar bu listedir
git grep -n -I '"ModPOS"' -- src      # kasa adı değişmezi (tırnaklı)
git grep -c -i "modpos" -- docs *.md  # belgeler
git grep -l "ModPOS" -- tests         # test beklentileri
```

Ölçüt: `src/` altında, `//`, `*` ve `/*` ile başlayan yorum satırları dışında "ModPOS" (bu yazımla; `MODPOS_` sabitleri ve
`modpos…` tanımlayıcıları değil) geçen satır: **304** (95 dosya; bunlara üretilmiş `src/lib/assistant/knowledge-data.ts`'in 185 satırı eklenince
toplam 489, aşağıda). Yorum içindeki anmalar ekrana çıkmaz; b1 bitince bu liste boş olmalıdır (yorumlar b4'te temizlenir).
Tür sütunu: **E** ekranda görünen metin · **B** bildirim, e-posta, WhatsApp ya da zil metni · **D** dışa aktarım
(Excel çalışma kitabı, muhasebe paketi) · **A** yapay zekâ istemi ya da asistan yanıtı · **K** kasa adı değişmezi
(`"ModPOS" | "AsilPOS"`; aşağıda) · **G** yalnız sunucu günlüğü (kullanıcıya görünmez). Satır numaraları `main` @ `005f9bc3`'e
göredir; b1 başlarken yeniden üretilir.

## 1. Görünen metinler (dosya:satır)

| Dosya | Satırlar | Yüzey | Tür |
| --- | --- | --- | --- |
| `src/app/api/export/workbook.ts` | 659, 838 | Çalışma kitabı (Excel) etiketleri | D |
| `src/app/api/panel/pos/modpos-gunler/route.ts` | 37 | Sunucu günlüğü | G |
| `src/app/panel/analiz/analysis-client.tsx` | 846 | Analiz (varsayılan kasa adı) | K |
| `src/app/panel/ayarlar/asilpos-card.tsx` | 108, 256 | Ayarlar › AsilPOS kartı | E |
| `src/app/panel/ayarlar/branch-settings-card.tsx` | 58 | Ayarlar › Şube ayarları açıklaması | E |
| `src/app/panel/ayarlar/modpos-gecmis-card.tsx` | 37, 44, 55, 59, 60 | Ayarlar › ModPOS geçmişi kartı | E |
| `src/app/panel/ayarlar/modpos-gecmis-client.tsx` | 51, 111 | Ayarlar › ModPOS geçmişi (içe aktarma formu) | E |
| `src/app/panel/ayarlar/sections.ts` | 40 | Ayarlar gezinmesi | E |
| `src/app/panel/bugun/logic.ts` | 496 | Bugün › akşam kasa satırı | E |
| `src/app/panel/bugun/rows-ops.ts` | 54, 71 | Bugün › Kasadaki fiyatlar satırı | E |
| `src/app/panel/bugun/today-branches.tsx` | 57 | Bugün › şube kartı kaynak etiketi | E |
| `src/app/panel/dashboard-breakdowns.ts` | 389 | Genel bakış › POS cirosu açıklaması | E |
| `src/app/panel/dashboard-tasks.tsx` | 337 | Genel bakış › Satış raporu işi | E |
| `src/app/panel/gelir-gider/breakdowns.ts` | 114 | Gelir-gider (varsayılan kasa adı) | K |
| `src/app/panel/karaoke/doluluk/page.tsx` | 318 | Karaoke doluluk bilgi metni | E |
| `src/app/panel/kasa/cash-form.tsx` | 1228, 1333, 1621, 1626, 1755, 1765, 1965, 2137 | Kasa › rapor formu | E |
| `src/app/panel/kasa/cash-history.tsx` | 288, 357 | Kasa › Günden güne | E |
| `src/app/panel/kasa/cash-photos.tsx` | 49 | Kasa › fotoğraf bölümleri | E |
| `src/app/panel/kasa/cash-summary.tsx` | 126, 141, 253, 296 | Kasa › özet (kasa adı) | K |
| `src/app/panel/kasa/fiyatlar/page.tsx` | 17 | Kasa › Kasadaki fiyatlar | E |
| `src/app/panel/kasa/modpos-diffs.tsx` | 17 | Kasa › "ModPOS API'den farklı" uyarısı | E |
| `src/app/panel/kasa/modpos-sheet.tsx` | 80, 86, 117, 118, 123, 125, 126, 129, 131, 135, 149, 169, 193, 233, 239, 241, 246, 248, 260, 261, 265, 266, 279, 298, 302, 328, 338, 349, 414 | Kasa › gün görünümü: ModPOS ve Karşılaştırma bölümleri | E |
| `src/app/panel/kasa/okc-card.tsx` | 70, 92 | Kasa › yazarkasa kartı (kasa adı) | K |
| `src/app/panel/kasa/page.tsx` | 148, 531, 904 | Kasa sayfası | E |
| `src/app/panel/kasa/report-sheet.tsx` | 30, 47 | Kasa › kayıtlı rapor (kasa adı) | K |
| `src/app/panel/kiyas-card.tsx` | 213 | Kıyas açıklaması | E |
| `src/app/panel/komisyonlar/channel-month-dialog.tsx` | 157 | Komisyonlar › kanal ayı penceresi | E |
| `src/app/panel/komisyonlar/texts.ts` | 22, 171 | Komisyonlar › metinler | E |
| `src/app/panel/onaylar/kasa-cards.tsx` | 365, 369 | Onaylar › kasa kartları | E |
| `src/app/panel/page.tsx` | 864 | Genel bakış › günlük ciro açıklaması | E |
| `src/app/panel/raporlar/kayip/page.tsx` | 104 | Raporlar › Kayıp notu | E |
| `src/app/panel/satislar/page.tsx` | 48, 50, 51, 56, 58, 59, 363, 388 | Satışlar › kaynak açıklamaları | E |
| `src/app/panel/satislar/sales-client.tsx` | 435, 1276, 1286, 1377, 1428, 1496, 2061, 2083, 2154, 2156, 2315, 2334, 2411, 2415, 2420 | Satışlar › liste, yükleme ve silme metinleri | E |
| `src/app/panel/satislar/sales-logic.ts` | 160, 165 | Satışlar › ay özeti metni | E |
| `src/app/panel/subeler/[id]/blind-count-card.tsx` | 36, 38 | Şube ayarları › Kör sayım | E |
| `src/app/panel/tutarlilik/breakdowns.ts` | 191 | Tutarlılık › dökümler | E |
| `src/app/panel/tutarlilik/consistency-client.tsx` | 503 | Tutarlılık (varsayılan kasa adı) | K |
| `src/app/panel/tutarlilik/page.tsx` | 128 | Tutarlılık sayfası | E |
| `src/app/panel/urunler/fiyatlar/bulk-editor.tsx` | 123, 707 | Fiyatlar › toplu düzenleme | E |
| `src/app/panel/urunler/fiyatlar/page.tsx` | 43, 48, 99 | Fiyatlar sayfası | E |
| `src/app/panel/urunler/fiyatlar/price-history.tsx` | 54 | Fiyatlar › geçmiş (kasa adı) | K |
| `src/app/panel/urunler/products-table.tsx` | 471 | Ürünler tablosu (kasa adı) | K |
| `src/app/panel/urunler/site/page.tsx` | 151 | Site menüsü sayfası (kasa adı) | K |
| `src/app/panel/urunler/site/site-menu-matching.tsx` | 84, 597 | Site menüsü › eşleştirme | E |
| `src/app/panel/urunler/site/site-names.tsx` | 97, 98, 162 | Site menüsü › "ModPOS adları" aracı | E |
| `src/app/panel/yardim/page.tsx` | 119, 208, 209, 444, 445, 483, 486, 848, 853 | Yardım | E |
| `src/app/panel/yardim/personel/content.tsx` | 122, 179, 208, 331, 332 | Personel yardımı | E |
| `src/app/panel/zayi/page.tsx` | 237 | Zayi / ikram etiketi | E |
| `src/components/panel/pos-checklist.tsx` | 155, 173 | Kasaya işle listesi | E |
| `src/components/sube-ekleme/sube-ekleme-client.tsx` | 83 | Konsol › şube ekleme | E |
| `src/components/sube-islemleri/gecis-gunu.tsx` | 74, 131 | Konsol › geçiş günü | E |
| `src/components/sube-islemleri/kasa-anahtari.tsx` | 72, 76, 146, 164 | Konsol › kasa anahtarı | E |
| `src/lib/asilpos/kasa-acilis.ts` | 148 | Kasa açılışı hata metni | E |
| `src/lib/asilpos/kasa.ts` | 20, 22, 29, 45, 48, 54, 68, 70, 91 | Kasa adı ve ay etiketleri (Gelir-gider, Satışlar, Analiz, dışa aktarım) | K |
| `src/lib/asilpos/modpos-ice-aktarim.ts` | 141 | İçe aktarma hata metni | E |
| `src/lib/asilpos/sales.ts` | 392, 417, 461, 465, 472, 482, 483, 503 | Satışlar › durum cümleleri | E |
| `src/lib/asilpos/status.ts` | 428, 439, 445 | Ayarlar › AsilPOS durum cümleleri | E |
| `src/lib/asilpos/switch.ts` | 48, 49, 135, 146, 149, 154, 155 | Kasa adı değişmezi ve geçiş günü etkileri (Konsol) | K |
| `src/lib/assistant/ops.ts` | 22 | Asistan işlemleri | A |
| `src/lib/branch-settings/groups.ts` | 205, 206 | Şube ayarları › "ModPOS ay yedeği" | E |
| `src/lib/branches.ts` | 36, 138 | Şube kütüğü etiketi ve hata | E |
| `src/lib/cash-attention.ts` | 24, 45 | Kasa raporu uyarıları | E |
| `src/lib/cash-modpos.ts` | 207, 229, 293, 324, 337, 362, 365, 381, 388, 392, 428, 443, 479 | Kasa gün görünümü metinleri | E |
| `src/lib/cash-month.ts` | 623, 625, 655, 669, 670, 679 | Kasa ay satırı cümleleri | E |
| `src/lib/cash-report-checks.ts` | 27, 37, 62 | Kasa raporu denetim satırları | E |
| `src/lib/cash-report.ts` | 742, 766, 804, 810, 912, 914 | Kasa raporu, WhatsApp ve e-posta metni | B |
| `src/lib/commission/report.ts` | 1004 | Komisyonlar › satış bilinmiyor cümlesi | E |
| `src/lib/job-health.ts` | 159, 191, 192, 193, 194, 195, 196 | Ayarlar › Günlük işler (eski adım etiketleri) | E |
| `src/lib/kasa-gunden-gune.ts` | 18, 101 | Kasa › Günden güne etiketi | E |
| `src/lib/mcp/answers/products.ts` | 165 | Claude bağlantısı yanıtı | A |
| `src/lib/modpos/compare.ts` | 77, 88, 108, 113, 164, 169 | Kasa karşılaştırma etiketleri | E |
| `src/lib/muhasebe/paket.ts` | 303, 383, 384, 465 | Muhasebe paketi sütun başlıkları ve özet | D |
| `src/lib/okc-z.ts` | 821 | Yazarkasa Z karşılaştırması (kasa adı) | K |
| `src/lib/photo-read/common.ts` | 69 | Fotoğraf okuma etiketi | E |
| `src/lib/photo-read/kasa.ts` | 194, 197, 201 | Fotoğraf okuma hata iletileri | E |
| `src/lib/photo-read/okc.ts` | 37 | Fotoğraf okuma hata iletisi | E |
| `src/lib/photo-read/prompts.ts` | 34, 39, 45, 72 | Fotoğraf okuma modeli istemi (İngilizce) | A |
| `src/lib/photo-read/scan-hint.ts` | 15 | Tarayıcı modeli istemi | A |
| `src/lib/prices/pos.ts` | 57, 114, 118, 203, 316, 344, 348, 353 | Kasaya işle ve zil metinleri | B |
| `src/lib/roles.ts` | 397 | Rol açıklaması | E |
| `src/lib/sales-source.ts` | 42, 43, 44, 56, 58, 64, 65 | Satışlar kaynak etiketi | E |
| `src/lib/site-menu/push.ts` | 264 | Site menüsü fiyat uyarısı | E |
| `src/lib/site-menu/rename.ts` | 38, 42, 43, 44, 45, 46, 55, 60, 62, 80, 81 | Site menüsü › "ModPOS adları" notları | E |
| `src/lib/weekly/items.ts` | 355 | Haftalık özet (kasa adı) | K |
| `src/server/actions/modpos-gecmis.ts` | 96, 119 | Ayarlar › Etkinlik günlüğü satırları | E |
| `src/server/actions/sales.ts` | 754 | Satışlar hata metni | E |
| `src/server/ai/assistant/prompt.ts` | 45, 46, 48, 81, 95, 105, 125 | Panel asistanı sistem istemi | A |
| `src/server/ai/assistant/read-tools.ts` | 86, 295, 317, 319, 341, 387, 392, 473, 520, 549 | Panel asistanı okuma araçları | A |
| `src/server/asilpos/admin.ts` | 29 | Konsol › geçiş günü metni | E |
| `src/server/asilpos/modpos-isaret.ts` | 73 | Sunucu günlüğü | G |
| `src/server/assistant-ops/preview.ts` | 680, 685 | Asistan işlem önizlemesi | A |
| `src/server/bell/kasa.ts` | 184 | Zil › akşam kasa satırı | B |
| `src/server/data/pos-staff.ts` | 46 | Kasa adı dalı (mantık) | K |
| `src/server/data/prices.ts` | 340 | Kasadaki fiyatlar (kasa adı) | K |
| `src/server/notify/cash-report-template.ts` | 167 | Kasa raporu e-postası (kasa adı) | B |

`src/lib/assistant/knowledge-data.ts` 185 satır: panel asistanının bilgi tabanı `docs/*.md`'den üretilir (`npm run
asistan:bilgi`); elle düzenlenmez. Kaynağı bölüm 3'teki belgelerdir.

## 2. Kasa adı değişmezi: tırnaklı `"ModPOS"` (67 satır, 37 dosya)

Kasanın adı `KasaName` / `"ModPOS" | "AsilPOS"` olarak hem **tür hem etiket** taşır (`kasaName`, `periodKasa`, `monthKasa`,
`MonthKasa.short/both/long/report`). Ekrana, e-postaya ve asistana yayılmasının nedeni bu: tek değişmez ~25 dosyaya akar.
b1'in ilk işi bu değişmezi yeni adla tek yerde tanımlamaktır (öneri: `"Eski kasa"`; sözlük ana belgenin §5.1'inde).

- `src/app/api/export/workbook.ts`: 659
- `src/app/panel/analiz/analysis-client.tsx`: 846, 853
- `src/app/panel/bugun/logic.ts`: 158
- `src/app/panel/gelir-gider/breakdowns.ts`: 114
- `src/app/panel/karaoke/doluluk/page.tsx`: 318
- `src/app/panel/kasa/cash-form.tsx`: 1228, 1333, 1965
- `src/app/panel/kasa/cash-summary.tsx`: 126, 141, 253, 296
- `src/app/panel/kasa/modpos-sheet.tsx`: 103
- `src/app/panel/kasa/okc-card.tsx`: 70, 92
- `src/app/panel/kasa/page.tsx`: 531, 904
- `src/app/panel/kasa/report-sheet.tsx`: 30, 47
- `src/app/panel/onaylar/kasa-cards.tsx`: 369
- `src/app/panel/page.tsx`: 276
- `src/app/panel/satislar/sales-client.tsx`: 2415
- `src/app/panel/tutarlilik/consistency-client.tsx`: 503, 511
- `src/app/panel/tutarlilik/page.tsx`: 112
- `src/app/panel/urunler/fiyatlar/bulk-editor.tsx`: 123
- `src/app/panel/urunler/fiyatlar/page.tsx`: 48, 99
- `src/app/panel/urunler/fiyatlar/price-history.tsx`: 54
- `src/app/panel/urunler/page.tsx`: 101
- `src/app/panel/urunler/products-table.tsx`: 471, 491
- `src/app/panel/urunler/site/page.tsx`: 151
- `src/app/panel/urunler/site/site-menu-matching.tsx`: 84
- `src/lib/asilpos/kasa.ts`: 9, 19, 20, 21, 22, 23, 29, 68, 91
- `src/lib/asilpos/modpos-gunler.ts`: 12
- `src/lib/asilpos/switch.ts`: 48, 49
- `src/lib/calc/engine.ts`: 3359
- `src/lib/cash-attention.ts`: 24
- `src/lib/cash-report-checks.ts`: 27, 37
- `src/lib/cash-report.ts`: 742, 766, 912, 914
- `src/lib/okc-z.ts`: 821
- `src/lib/prices/pos.ts`: 12, 114, 203, 316, 344
- `src/lib/weekly/items.ts`: 355
- `src/server/ai/assistant/read-tools.ts`: 86, 317
- `src/server/data/pos-staff.ts`: 46
- `src/server/data/prices.ts`: 340
- `src/server/notify/cash-report-template.ts`: 167

## 3. Belgeler (`git grep -c -i modpos`)

Asistanın bilgi tabanına giren `docs/*.md` (değişince `npm run asistan:bilgi` şart): `docs/ASILPOS.md` 190 · `docs/MODPOS-API.md`
120 · `docs/KASA-RAPORU.md` 68 · `docs/SUBE.md` 41 · `docs/FOTOGRAF.md` 25 · `docs/SITE-SATIS.md` 24 · `docs/FIYATLAR.md` 19 ·
`docs/KOMISYON.md` 16 · `docs/SITE-MENU.md` 11 · `docs/ASISTAN-ISLEMLER.md` 11 · `docs/BILDIRIMLER.md` 10 (+ daha az
anan: `docs/modpos-kasa-foyu-api.md`, `docs/YAZARKASA-Z.md` …). Planlar ve tarihçe (`docs/planlar/*`, `YAPILACAKLAR.md`,
`SURUM-NOTLARI.md`, `README.md`) tarih belgesidir: sürüm notları ve biten iş kayıtları yeniden yazılmaz; yalnız
`README.md`'deki anlatım ve `docs/*.md` güncellenir. `docs/MODPOS-API.md` ve `docs/modpos-kasa-foyu-api.md` üçüncü tarafın
API belgesidir: b4'te `docs/arsiv/`'e taşınır (asistanın bilgisinden çıkar).

## 4. Testler

`git grep -l "ModPOS" -- tests`: **117 dosya, 835 geçiş** (2'si fikstür: `tests/fixtures/baslangic/veri.json`,
`tests/fixtures/whatsapp-metni.golden.json`). Büyük kısmı kasa adı beklentisi ya da bu envanterdeki metnin kendisidir; b1'de
birlikte güncellenir. Tabloya dokunan testler (b3'te yeni tabloya çevrilir): `asilpos-modpos-db`, `kasa-modpos-gunleri-db`,
`modpos-ay-db`, `modpos-gecmis-db`, `modpos-isaret-db`, `modpos-kasa-db`, `hesap-uyumu-faz1-db`, `sube-kasa-ay-db`
(+ yardımcı `tests/helpers/modpos-foy.ts`).

## 5. Veride duran ModPOS metinleri (kodla bulunmaz)

Yerel kopyada (`lm_p1_prova_yedek`, 107 göç, 26 Kasım; **canlı sayılar farklı olabilir**, b1'in veri adımından önce canlı
kopyada yeniden sayılır) metin sütunlarında "modpos" geçenler: `products.note` 43 (kurulum metni: "fiyat Patron (ModPOS)
Eylül raporundaki ortalama satış fiyatından alındı") · `cash_reports.note` 14 (iki şube, 21 Ekim–26 Kasım: personelin
yazdığı notlar) · `job_runs.steps` 21 (eski sabah işi adımı; 90 gün tutulur, son satır 26 Kasım) · `activity_log` (`action` 1,
`detail` 4: "ModPOS geçmişi içe aktarıldı" ve benzeri) · `cash_report_revisions.data` 1 · `fixed_expenses.name` 1 · `investments.name`
1 · `invoices.description` 1 · `parasut_bill_lines` 3 (tedarikçi faturasının satırı) · `integration_state.key` 2 (`modpos`,
`modpos.kira`) · `branches.pos_source` 1 (Tuzla: `modpos`) · `branch_settings.grp` 1 (Marina: `modpos`). Karar ve sahibe soru
ana belgenin §5.1 ve §8'inde.
