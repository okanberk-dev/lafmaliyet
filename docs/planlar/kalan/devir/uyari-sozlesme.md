# Warnings: contract (T38)

# Uyarı sözleşmesi: çıkan uyarıdan ne olduğu anlaşılsın (28 Aralık 2026)

Sahibin isteği: "uyarılar kapsamlı olsun, çıkan uyarıdan ne olduğunu anlayalım, ona göre sana söylerim." Uyarı telefonda, kasada ya da panelde görülür; fotoğrafla ya da sözle, canlı veriyi görmeyen geliştiriciye iletilir. İki yapımcı: **panel** (`/home/user/wt/kucuk-kusur`,
0.187.2) ve **kasa + Uzaktan** (`/home/user/wt/kasa-kisayol`, 0.135.1). Dallar ve sürümler ayrı; hangisi önce çıkarsa çıksın öteki bozulmaz. Satır numaraları bugünkü ağacındır. [O] = bu sözleşme yazılırken kodda okundu, [D] = dökümden alındı; yapımcı başlarken yerini doğrular.

## 0. Kararlar

1. Her uyarı dört soruya bu sırayla yanıt verir: ne oldu, neden, ne güvende, ne yapmalı. Bilinmeyen parça **uydurulmaz**, yazılmaz.
2. Kod yalnız kişinin kendi düzeltemediği ya da sonucu belirsiz olan uyarıya verilir ("Tutar sıfırdan büyük olmalı" kod almaz). Böylece liste yaklaşık iki bin değil yüz satır olur ve elle bakılabilir kalır.
3. Kod biçimi bir harf ve üç rakam: `P-101` panel, `K-301` kasa, `U-102` Uzaktan. Kod **nedeni** söyler; `kayıt 483920` ise **o olayı** söyler.
4. Kod metnin sonunda parantezle yazılır: fotoğrafta, sözde ve "Kopyala" düğmesi henüz gelmemiş ekranda da görünür.
5. Kopyalanan metin ekrandaki cümle **değildir**: kodun listedeki sabit başlığı ve izinli birkaç alan. Ekrandaki cümlede tutar ya da ad olabilir.
6. Göç yok, yeni düzenli istek yok, yanıtların `error`, `code` ve HTTP durumu değişmez; yalnız yeni alan eklenir.
7. Eski uyarılar "yalnız kısalan liste" ile izlenir; yeni kodsuz teknik uyarı testte düşer.

## 1. Uyarının biçimi

**Kalıp.** `[Ne oldu]: [neden]. [Ne güvende / ne belirsiz]. [Ne yapmalı]. (KOD, kayıt NO)`. Bildirimde en çok 2 kısa cümle (kod hariç 160 harf), tam ekranda başlık + en çok 3 cümle + küçük kod satırı. Eylemle başlanmaz; "Lütfen", "Hata!", "beklenmeyen", "ters gitti" yazılmaz.

**Doğruluk kuralı (en önemlisi).** "Kaydedilmedi" yalnız hiçbir şey yazılmadığı kesinse yazılır (istek gitmedi, eylem bulunamadı, kısıt reddi, veritabanına bağlantı hiç kurulamadı: kota, kimlik, adres, sertifika, ayar). Öteki her durumda "yapılmış olabilir; yenileyip bakın" yazılır. Bugünkü en zararlı yanlış budur: panel "Kaydedilemedi" der, kayıt yapılmıştır, kişi ikinci kez girer.

| Düzey | Ne zaman | Renk, rol | Ne zaman gider |
|---|---|---|---|
| bilgi | iş oldu, haber | nötr/yeşil, `status` | 4 sn (bugünkü) |
| uyarı | iş sürüyor ama bir şey eksik (fiş basılmadı, belge bekliyor) | sarı, `status` | olaysa 6 sn; **durumsa** (bağlantı yok, gün gönderilemedi) durum bitince kendiliğinden |
| hata | iş yapılmadı ya da ekran açılamadı | kırmızı, `alert` | kodsuz: 10 sn (bugünkü). Kodlu: panelde kapatılana kadar; kasada 20 sn, dokununca sayaç durur, "Son uyarılar"da kalır |
| dur | para ya da kaydın sonucu belirsiz (K-301, K-302, K-303, K-306) | kırmızı kutu, `alert` | kendiliğinden **gitmez**: "Anladım" ya da sonuç belli olunca; ayrıca denetim kaydında |

Kasada kodlu hatanın süresiz kalmaması bilinçli: sıra varken dört kırmızı kart satış düğmelerini örter. Karşılığı "Son uyarılar"dır (§3).

**Kime ne gösterilir**

| Kişi | Görür | Görmez |
|---|---|---|
| Müşteri, misafir (QR menü, müşteri ekranı, sıra ekranı) | "Menü şu an açılamıyor. Birazdan yeniden deneyin." | neden, kod, kayıt no, sürüm, panel sözü, Kopyala |
| Kasiyer, garson, personel | ne oldu, ne yapmalı, kod, Kopyala; neden sade sözle | maliyet, adres (IP, URL), anahtar adı, ortam değişkeni, ham İngilizce ileti |
| Müdür | kasiyerinki + bağlantının adı (Asil yönetim paneli, site, Paraşüt) | anahtar adı ve değeri |
| Patron, yönetici | hepsi + neden ayrıntısı, HTTP durumu, gidilecek ayar ekranı, Hata kaydı bağlantısı | anahtar **değeri**, başkasının kişisel verisi |

Personelde son cümle "yöneticinize gösterin", yöneticide "Kopyala'ya dokunup geliştiriciye gönderin" olur. Rol bilinmiyorsa (hata ekranı, giriş) personel metni kullanılır. PIN reddi bilerek tek cümledir (hangi kişi olduğu söylenmez): değişmez.

## 2. Kısa kod

**Biçim.** `P-101`: Türkçede "pe yüz bir", İngilizcede "P one-oh-one"; dil değişince değişmez. Arama `p101`, `P 101`, `P-101` hepsini bulur. İlk rakam alandır:

| | 1xx | 2xx | 3xx | 4xx | 5xx | 6xx | 7xx | 900 / 901 |
|---|---|---|---|---|---|---|---|---|
| P | veritabanı | bağlantı, oturum, sürüm | kayıt kısıtı | dosya, foto, asistan | kasadan gelenler | site, Paraşüt, platform, e-posta | günlük iş, zil | tanınmayan: sunucu / ekran |
| K | kasa bilgisayarı | cihaz ile kasa arası, oturum | ödeme, yazarkasa | yazıcı | internet, site | Asil yönetim paneli | güncelleme, kurulum | tanınmayan: sunucu / ekran |
| U | bulut, telefon | bildirim | - | - | - | - | - | tanınmayan |

**Listenin yeri (depo başına tek dosya).**
- Panel `src/lib/uyari/uyari-metin.ts`: `katalog("Uyarı kodları", {tr, en})` içinde kod başına `baslik`, `neden`, `yap`; yanında `KODLAR`: kod → `{ duzey, kim, teknik }`. Dosya adı `metin.ts` ile bittiği için dil testleri onu kendisi bulur.
- Kasa `shared/uyari-kodlari.ts`: K ve U birlikte, `{ duzey, kim, teknik }`; metinler `shared/dil/tr.ts` ve `en.ts`'te `uyariKod.K301.baslik/.neden/.yap`.
- `teknik`: geliştiriciye tek cümle (ör. "Postgres 53100"). Adres, anahtar değeri, müşteri adı yazılmaz: dosya tarayıcıya da gider. Kod **silinmez ve başka anlama verilmez**: kullanılmayan `emekli: true` olur, numarası boş kalır.

**`docs/UYARILAR.md` (üretilir, commit'lenir).** Sütunlar: kod · başlık (TR/EN) · anlamı · neden (teknik) · ne yapmalı · düzey · Hata kaydına yazılır mı · koddaki yeri. Yer elle yazılmaz: üretici kaynakta kodu arar ve **dosya adlarını** yazar (satır numarası yazmaz, belge her düzenlemede değişmesin). Panelde `npm run asistan:bilgi` üretir (`docs/TERIMLER.md` aynı yoldan [O]) ve böylece panel asistanının bilgisine girer. Kasada `npm run uyari:belge`. Panel asistanı K ve U kodlarını da bilsin: kasa belgesinin kopyası panelde `docs/UYARILAR-KASA.md`; panel sürümünde elle tazelenir, ilk satırında kasa sürümü yazar (depolar birbirini okumaz, CI bağı kurulmaz).

**Bugünkü hata numarasıyla ilişkisi.**
- Panelde sayfa hatası: Next'in numarası (`2801426190`) **kayıt no** olur, önüne kod gelir: "Kod P-900 · kayıt 2801426190". Numara zaten Hata kaydı satırında.
- Kapalı veritabanı: `kota-2871234567` biçimi ve `KAPALI_SINIFLARI` aynen kalır (ekranın kendiliğinden denemesi ona bakar); kod sınıftan türetilir: kota P-101, dolu P-102, kimlik P-103, adres P-104, sertifika P-105, ayar P-106, yanit_yok P-107, baska P-108.
- Panelde eylem hatası (`attempt()`; bugün numarasız): 6 haneli numara üretilir, kayda `digest` olarak `P-900.483920` yazılır. Sütunun süzgeci (`/^[\w;:.-]{1,64}$/`) bunu kabul eder [O]; göç gerekmez, uyarı e-postasında da görünür. Satır yalnız son 5 numarayı tutar (`DIGEST_KEEP`): eskisi bulunmazsa kod ve saatle aranır.
- Kasada `hataKaydet()` bugün yalnız `true` döner; `number | null` (satırın `id`'si) döndürür, 500 gövdesine `kayit` girer. Kod ve sürüm `ayrinti`nın ilk satırına yazılır ("K-101 · 0.136.0"); sütun eklenmez. `toBe(true)` bekleyen testler bilerek güncellenir.
- Hata kaydına **yazılamayan** kodlar belgede işaretlidir: P-101, P-103, P-105, P-106 (veritabanı kapalı) ve K-101…K-103'te yazım düşebilir. O zaman tek iz kopyalanan metin ve sunucu günlüğüdür; geliştirici günlükte kayıt numarasını arar.

**Hata kaydı sayfası.** Panel: kod ya da numara yazılan arama kutusu (`?kod=P-900` ya da `?kod=483920`; çözülmüş satırları da bulur, bugün gizli) ve satırda Kopyala. Kasa: Kopyala satır yokken de vardır; başına sürüm, derleme, şube, panel/site/Uzaktan bağlantı durumu yazılır (veri `/sync/status`'ta hazır [D]).

## 3. "Kopyala"

Tek dokunuş, düğme "Kopyala" → 2 sn "Kopyalandı". Metin hep Türkçedir (kasadaki destek metninin KS37 kuralı), düz satırlar:

```
Asil yönetim paneli uyarısı            (kasada: AsilPOS uyarısı / AsilPOS Uzaktan uyarısı)
P-101 · Panel veritabanına ulaşamıyor: aylık kullanım hakkı doldu
Kayıt no: 2871234567
Ekran: /panel/kasa
Saat: 28.12.2026 14:32
Sürüm: 0.188.0 (a1b2c3d)
Şube: Merkez
Cihaz: iPhone · Safari
Kişi: yönetici
```

- **Bilinmeyen satır yazılmaz** ("bilinmiyor" denmez). İzinli ek alanlar yalnız: adisyon no, Z no, iş günü, cihaz türü (Pavo, Token), HTTP durumu, panelin kodu (`Panel: P-101`). İşlev yalnız bu alanları alır; serbest metin, hata iletisi ya da ekrandaki cümle parametresi **yoktur** (tipte engellenir).
- **Yazılmaz:** ad, e-posta, telefon, tutar, ürün ve müşteri adı, IP, URL'nin alan adı ve sorgusu, anahtar, yığın. Ekran yolundaki kimlikler `…` olur (`/panel/urunler/…`). Kişi yerine rol yazılır. Cihaz, tarayıcı bilgisinden yalnız işletim sistemi ve tarayıcı adıdır.
- **Sürüm sekmenindir**, sunucunun değil (eski sekme böyle anlaşılır): derlemede gömülür (panel `next.config.ts` `env`, kasa `vite.config.ts` `define`; kasanın istemcisi bugün kendi sürümünü bilmiyor [O]). Commit derlemede bilinmiyorsa yalnız sürüm yazılır.
- **Her yerde çalışması:** kasadaki `src/lib/clipboard.ts` `copyText` hazır (https yoksa gizli alan + `execCommand`) [O]. Panelde ortak yardımcı yok, 9 dosya `navigator.clipboard`'ı doğrudan çağırıyor [O]: aynısı `src/lib/pano.ts` olarak yazılır. İkisi de düşerse metin seçili, salt okunur bir kutuda gösterilir. İnternet gerekmez: metin tarayıcıda kurulur, istek gitmez.
- **Nerede:** tam ekran hata (ErrorView; kasada yeni hata sınırı, `ErrorState`, açılış ve giriş ekranı), kodlu her bildirim, bağlantı kartları (AsilPOS, site, Paraşüt, platform, günlük iş; kasada Entegrasyon ve Bağlantılar), Hata kaydı satırı. En az 44 px. Müşteri ekranlarında yok.
- **Panel bildirimi 174 dosyaya dokunmadan:** `sonner` 2.0.8'in `useSonner()`'ı açık bildirimleri verir [O]. Toaster'ın yanındaki tek bileşen, metninin sonunda kod bulunan bildirimi aynı `id` ile günceller: süresiz + "Kopyala" eylemi (eylem yuvası doluysa, ör. "Yenile", `cancel` yuvası; `preventDefault` ile kart açık kalır). Süresiz bildirimde kapatma düğmesi görünür. **Kasada** `ToastOptions`'a `kod`, `kayit` eklenir; `toast.tsx` kodu ve Kopyala'yı ikinci düğme olarak çizer ("Geri al" yuvası değişmez).
- **Son uyarılar (kasa):** bu cihazdaki son 20 kodlu uyarı (kod, saat, ekran, kayıt no; metin ve tutar yok), `localStorage`, 24 saat. Yer: Yardım sayfasının üstü (`/yardim` zaten ROUTES'ta [O]); satırda Kopyala. Kaçan uyarı böyle bulunur.

## 4. Tanınmayan hata

"Bir şeyler ters gitti" kalkar. Saf bir sınıflandırıcı önce nedeni arar (panel `src/lib/uyari/siniflandir.ts`, kasa `server/lib/uyari-sinifi.ts` ve `src/lib/uyari-sinifi.ts`); hatanın **koduna, adına ve türüne** bakar, iletisini ekrana hiç taşımaz. İlk tutan kazanır:

| Neden | Nasıl anlaşılır | Panel | Kasa / Uzaktan |
|---|---|---|---|
| Veritabanı kapalı | `kapaliSinifi(digest)`; bulutta depo hatası | P-101…P-108 | U-101; kota iletisi U-102; depo bağlı değil U-106 |
| Yer kalmadı | PG 53100; `SQLITE_FULL`, `ENOSPC` | P-109 | K-101 |
| Veritabanı kilitli, salt okunur | PG 40001, 40P01; `SQLITE_BUSY`, `SQLITE_READONLY` | P-304 | K-102 |
| Veritabanı bozuk | `SQLITE_CORRUPT`, `SQLITE_NOTADB`, `SQLITE_IOERR*` | - | K-103 |
| Süre doldu | PG 57014; `TimeoutError`, `AbortError` | P-110; istek P-203 | K-202 |
| Veritabanı eski sürümde | PG 42P01, 42703 | P-111 | - |
| Ağ | istek gitmeden çevrimdışı / yanıt gelmedi | P-201 / P-202 | K-201; dışarıya K-501; telefonda U-105 |
| Başka sürüm açık | "Failed to find Server Action", `ChunkLoadError`, "dynamically imported module"; kasada `/api` için 404 "uç yok" | P-204 | K-105 |
| Oturum, yetki | 401 / 403 | P-205 / P-206 | K-203 / K-204 |
| Yazıcı / yazarkasa | yazıcı ya da cihaz yolundan gelen hata | - | K-401, K-402 / K-301…K-306 |
| Hiçbiri | geri kalan | P-900, ekranda P-901 | K-900, ekranda K-901; U-900 |

- Tanınmayanın metni bilinmediğini açıkça söyler: "panelin (kasa programının) içinde bir sorun oldu" + kaydı kontrol et + kod ve kayıt no. "Kaydedildi" ya da "nedeni kaydedildi" denmez: kayıt beklenmez, düşebilir.
- Neden Hata kaydına **bugünkü süzgeçlerden** geçerek gider (panel `redactText`/`sanitizeEntry`, kasa `maskele`); süzgeç gevşetilmez, yeni alan olarak yalnız kod ve sürüm yazılır.
- Bugün yalnız `console.error` olan yerler de aynı kayda bağlanır: dışa aktarım yolları, 21 kasa ucu yanıtı, kartlar; bulutta `safe()` bugün hiçbir yere yazmıyor [O], en az `console.error(kod, ad, ileti)` (adres maskeli) yazar. Kapılar (dakika ve gün sınırı) değişmez.

## 5. Paketler

Döküm: 194 satır (panel ekran 48, panel bildirim 41, kasa ekran 47, kasa yönetim + Uzaktan 58). Boylar tahmindir. İngilizcede kesme işareti her deponun kendi biçimindedir (panel `'`, kasa `’`). `{n}` = kayıt no.

### P1 · Panel: omurga ve en çok görülenler (≈25 dosya, ≈900 satır + test; tek yapımcı, tek sürüm)

| Yer | Bugün | Yeni Türkçe | Yeni İngilizce | Kod |
|---|---|---|---|---|
| kit-metin.ts:92 `hata.baslik/metin` (ErrorView, 4 hata sayfası) | Bir şeyler ters gitti / Sayfa yüklenirken hata oluştu… | **Bu ekran açılamadı** / Panelin içinde bir sorun oldu; verileriniz duruyor. Yeniden deneyin. Yine olursa Kopyala'ya dokunup gönderin. | **This screen couldn't open** / Something failed inside the panel; your data is safe. Try again. If it happens again, tap Copy and send it. | P-900, P-901 |
| ErrorView, eski sekme (yeni dal) | aynı genel metin, kodsuz | **Panel güncellendi** / Bu sekme eski sürümde kaldı. Sayfayı yenileyin. | **The panel was updated** / This tab is on the old version. Reload the page. | P-204 |
| kit-metin.ts:86 sekme adı | Bir şeyler ters gitti · … | Ekran açılamadı · … | Screen couldn't open · … | - |
| `kapali.neden.*` (8 metin, giriş kutusu dahil) | iyi; kod ve Kopyala yok | metin aynı, kod satırı ve Kopyala eklenir | aynı | P-101…P-108 |
| actions/util.ts `attempt()`, bağlantı kurulamadı | İşlem tamamlanamadı. Lütfen tekrar deneyin. | Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101) | Not saved: the panel can't reach its database (monthly quota used up). Your earlier records are safe. (P-101) | P-101, 103…106 |
| aynı yer; dolu, yanıt yok, başka | aynı | Veritabanı yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin. (P-107) | The database didn't answer; it may have been saved. Reload and check, then try again if it's missing. (P-107) | P-102, 107, 108 |
| aynı yer, tanınmayan | aynı | İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın. (P-900, kayıt {n}) | Couldn't finish: something failed inside the panel. Reload and check whether it was saved. (P-900, record {n}) | P-900 |
| aynı yer, 53100 | aynı | Panelin veritabanında yer kalmadı: yeni kayıt girilemiyor, eskiler duruyor. Panelin sahibine haber verin. (P-109) | The panel's database is full: nothing new can be saved, existing records are safe. Tell the panel's owner. (P-109) | P-109 |
| aynı yer, 57014 | aynı | İşlem çok uzun sürdü ve durduruldu. Sayfayı yenileyip bakın; daha küçük parçayla yeniden deneyin. (P-110) | This took too long and was stopped. Reload and check; try again with a smaller part. (P-110) | P-110 |
| aynı yer, 42P01/42703 | aynı | Panel yeni sürüme geçti, veritabanı henüz geçmedi. Birkaç dakika sonra deneyin; sürerse sahibine haber verin. (P-111) | The panel was updated but its database isn't yet. Try in a few minutes; if it continues, tell the owner. (P-111) | P-111 |
| aynı yer, 23505 | Bu kayıt zaten var (aynı isim kullanılıyor) | Kaydedilmedi: aynı ad, numara ya da günle bir kayıt zaten var. (P-301) | Not saved: a record with the same name, number or day already exists. (P-301) | P-301 |
| aynı yer, 23503 (silme; "still referenced") | Bu kayıt başka yerlerde kullanıldığı için silinemez | metin aynı + (P-302) | aynı + (P-302) | P-302 |
| aynı yer, 23503 (yazma; "not present") | aynı "silinemez" (yanlış) | Kaydedilmedi: seçtiğiniz kayıtlardan biri bu arada silinmiş. Sayfayı yenileyin. (P-303) | Not saved: something you selected has been deleted since. Reload the page. (P-303) | P-303 |
| aynı yer, 40001/40P01 | aynı | Aynı kaydı o anda başkası da değiştiriyordu; hiçbir şey yazılmadı. Yeniden deneyin. (P-304) | Someone else was changing the same record; nothing was saved. Try again. (P-304) | P-304 |
| aynı yer, zod'un kendi iletisi | İngilizce cümle, alan adı yok | {Alan}: en çok {n} karakter olabilir. (kurala göre) | {Field}: at most {n} characters. | kodsuz |
| action-error.ts, istek gitmeden çevrimdışı | Kaydedilemedi: bağlantı kurulamadı; … | Kaydedilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin. (P-201) | Not saved: this device is offline. Try again when you're connected. (P-201) | P-201 |
| action-error.ts, yanıt gelmedi | aynı (oysa kayıt yapılmış olabilir) | Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin. (P-202) | No answer from the panel; it may have been saved. Reload and check before trying again. (P-202) | P-202 |
| action-error.ts `tamamlanamadi` | İşlem tamamlanamadı; sayfayı yenileyip… (`digest` okunmuyor [O]) | `attempt()` ile aynı işlev: `digest`'ten sınıf ve kod | aynı | P-101…P-900 |
| action-error.ts `guncellendi` | Panel güncellendi; sayfayı yenileyip yeniden deneyin. | Kaydedilmedi: panel güncellendi, bu sekme eski. Sayfayı yenileyip yeniden deneyin. (P-204) | Not saved: the panel was updated and this tab is old. Reload and try again. (P-204) | P-204 |
| cikti-hata-metin.ts:13-24 (4 yol) | …sorun sürerse hata kaydına bakın (oraya yazılmıyor) | {Dosya} hazırlanamadı: {neden}. Verileriniz duruyor; yeniden deneyin. (P-401, kayıt {n}) ve gerçekten kayda yazılır | Couldn't prepare {file}: {reason}. Your data is safe; try again. (P-401, record {n}) | P-401 |

Ayrıca: `docs/UYARILAR.md`, `src/lib/pano.ts`, Toaster bileşeni, Hata kaydı araması ve satır Kopyala'sı, §7 testleri. `Result` tipine isteğe bağlı `kod`, `kayit` eklenir; kod **metnin de içindedir**: `toast.error(res.error)` yazan ≈340 yer [O] hiç değişmeden kodu gösterir ve Kopyala'yı kazanır.

### K1 · Kasa: omurga, para, ağ, tanınmayan (≈30 dosya, ≈1.100 satır + test + e2e; tek yapımcı, tek sürüm)

| Yer | Bugün | Yeni Türkçe | Yeni İngilizce | Kod |
|---|---|---|---|---|
| okc/service.ts:710, 891 `okc.error`; OkcPanel:102, PaymentModal:179 | veritabanının ham iletisi, 6 sn sarı bildirimde [O] | Ödeme cihazda ALINDI, adisyona yazılamadı. Yeniden almayın; yöneticiyi çağırın. (K-301) (:891'de ilk cümle "Cihaz fişi kesti, adisyona yazılamadı.") | The payment WAS taken on the device but isn’t on the bill. Don’t take it again; call the manager. (K-301) (:891 "The device printed the receipt, but it isn’t on the bill.") | K-301 |
| okc/service.ts:884 | Yazarkasada {tutar} ödemesiz kapandı; adisyonu kontrol edin | Cihazdaki fiş kapandı ama {tutar} için ödeme yok. Kalanı kasadan alın ya da fişi cihazdan iptal edin. (K-302) | The device closed the receipt but {tutar} has no payment. Take it at the till or void the receipt on the device. (K-302) | K-302 |
| PaymentModal `payOnDevice`, yanıt gelmedi | Sunucuya ulaşılamadı… | Cihazın sonucu öğrenilemedi. Önce cihazın ekranına bakın: onaylandıysa yeniden çekmeyin. (K-303) | We couldn’t get the device’s result. Check its screen first: if approved, don’t charge again. (K-303) | K-303 |
| PaymentModal:453 ödeme kaydı, yanıt gelmedi | Sunucuya ulaşılamadı… | Ödemenin yazılıp yazılmadığı belli değil. Pencereyi kapatmadan yeniden Öde'ye dokunun; aynı ödeme iki kez yazılmaz. (K-306) | We don’t know if the payment was recorded. Keep this window open and tap Pay again; it won’t be recorded twice. (K-306) | K-306 |
| after-payment.tsx:60,82 (88 değişim kâğıdı, aynı kod); store-copies.ts:66,72 | hiç (`catch(() => undefined)`) | Ödeme alındı, fiş basılamadı. Yazıcının kâğıdına ve kablosuna bakın; fişi adisyondan yeniden basın. (K-402) | Payment taken, but the receipt didn’t print. Check the printer’s paper and cable, then reprint from the bill. (K-402) | K-402 |
| app.ts:294 `printer_unreachable` (502) [O] | Fiş yazıcısına ulaşılamadı | Basılamadı: kasa fiş yazıcısına ulaşamadı. Yazıcı açık mı, kablosu takılı mı bakın, sonra yeniden basın. (K-401) | Not printed: the till can’t reach the receipt printer. Check it’s on and connected, then print again. (K-401) | K-401 |
| app.ts:143 `onError` 500 → `hata.internal` | Beklenmeyen bir hata oluştu | İşlem tamamlanamadı: kasa programında bir sorun oldu. Ekranı yenileyip kaydın yapılıp yapılmadığına bakın. (K-900, kayıt {n}) | Couldn’t finish: the till program had a problem. Reload and check whether it was recorded. (K-900, record {n}) | K-900 |
| aynı yer, disk dolu | aynı | Kaydedilmedi: kasa bilgisayarının diski dolu. Yöneticiye haber verin; yer açılmadan satış yazılamaz. (K-101) | Not saved: the till computer’s disk is full. Tell the manager; sales can’t be recorded until space is freed. (K-101) | K-101 |
| aynı yer, kilitli / bozuk veritabanı | aynı | Kasanın kayıt dosyası şu an yazılamıyor. AsilPOS'u yeniden başlatın; sürerse satışı durdurup destek isteyin. (K-102 / K-103) | The till’s data file can’t be written right now. Restart AsilPOS; if it continues, stop selling and ask for support. | K-102, K-103 |
| `hata.network` (tr.ts:1552), başka cihazda | Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin | Bu cihaz kasaya ulaşamıyor. Wi-Fi'yi ve kasa bilgisayarının açık olduğunu kontrol edin. (K-201) | This device can’t reach the till. Check the Wi-Fi and that the till computer is on. (K-201) | K-201 |
| aynı, kasa bilgisayarının kendisinde (`KASA_PC`, src/lib/display.ts:41) | aynı (Wi-Fi'ye baktırır) | Kasa programı yanıt vermiyor; çoğu zaman bir dakikada kendiliğinden açılır. Açılmazsa bilgisayarı yeniden başlatın. (K-104) | The till program isn’t answering; it usually comes back within a minute. If not, restart the computer. (K-104) | K-104 |
| aynı, Uzaktan'da | aynı (kafe ağına baktırır) | Telefonunuz AsilPOS Uzaktan'a ulaşamıyor. İnternetinizi kontrol edin; kasadaki satış etkilenmez. (U-105) | Your phone can’t reach AsilPOS Remote. Check your internet; sales at the till aren’t affected. (U-105) | U-105 |
| App.tsx:143 açılış, LoginPage:187, KitchenPage:358 | her hatada "Sunucuya bağlanılamadı", "Kasaya bağlanılamıyor" | başlık hatanın sınıfından: K-201 / K-104 / K-900 / K-105 metni | aynı | sınıfa göre |
| hiç yok (boş beyaz ekran) → yeni hata sınırı | - | **Bu ekran açılamadı** / Kayıtlı satışlar duruyor. Ekranı yenileyin; yine olursa Kopyala'ya dokunup gönderin. (K-901) | **This screen couldn’t open** / Recorded sales are safe. Reload; if it happens again, tap Copy and send it. (K-901) | K-901 |
| app.ts:326 (404, olmayan uç) [O] | Böyle bir uç yok | Bu ekran ile kasa programının sürümü farklı. Ekranı yenileyin; sürerse kasayı güncelleyin. (K-105) | This screen and the till program are on different versions. Reload; if it continues, update the till. (K-105) | K-105 |
| outbox.ts:41 | Bekleyen sipariş kasada kabul edilmedi; ürünler… | Bekleyen sipariş kabul edilmedi: {neden}. Ürünler adisyonun sepetine geri kondu. (K-205) | The waiting order wasn’t accepted: {neden}. The items are back in the bill’s basket. (K-205) | K-205 |
| 401 → sessizce giriş ekranı | hiç | Oturumunuz kapandı; yeniden giriş yapın. (K-203) | You’ve been signed out; sign in again. (K-203) | K-203 |

**Para uyarıları için iki zorunluluk.** (a) K-301 ve K-302 bugün yalnız o adisyonun ekranı açıksa görünüyor [O]: olay `kod` ve adisyon no taşır, `dur` kutusu uygulamanın her sayfasında, adisyona giden düğmeyle durur ve adisyonda fişin yanında da yazar. (b) K-306'nın "iki kez yazılmaz" sözü denemenin kimliğine dayanır ve kimlik pencere kapanınca kaybolur [O]: söz yalnız pencere açıkken geçerlidir, metin bunu söyler.

Ayrıca: Hata kaydı Kopyala başlığı (§2), Son uyarılar, `docs/UYARILAR.md`, "Rol bulunamadı bulunamadı" (routes/admin.ts:1218) ve "Görsel bulunamadı bulunamadı" (routes/display.ts:107) düzelir. Küçük davranış düzeltmesi: `auth.ts` `init()` ağ hatası ya da 500'de oturumu düşürüyor [D]; yalnız 401'de düşsün (ayrı test).

### Sonraki paketler (yer · kod · ne yazacak; tam metni yapımcı §1 kalıbıyla yazar, inceleyen bu satırla karşılaştırır)

**P2 · Panel: kasaya verilen yanıt ve kendiliğinden gelen uyarılar (≈35 dosya, ≈800 satır).** #17 birleştikten sonra.
- 20 dosyada 21 `server_error` yanıtı [O]: gövde `{ error: "server_error", kod: "P-101" }`, durum 500 kalır; `reportError` çağrılır.
- **Veritabanı kapanınca hiçbir haber gitmiyor** (alıcılar da veritabanında): sahibin adresi ortam değişkeninden (soru 1), Resend ile günde en çok bir e-posta (gün + sınıf anahtarlı tekrar engeli). Yeni zamanlayıcı yok: sabah işi ve kasanın zaten sorduğu bağlantı ucu veritabanına ulaşamayınca tetikler. "Panel veritabanına ulaşamıyor: {neden}. Kasalar satışı sürdürüyor, günler kasada bekliyor. (P-101)"
- Zil "… yüklenemedi" ve "Bildirimler okunamadı; bağlantıyı kontrol edip…": neden sınıfı ve kod (P-701); internet suçlanmaz.
- "Dünkü kasa raporu girilmedi": kasanın günü geldi ama reddedildiyse öyle yazılır (P-501 gelmedi, P-502 para birimi, P-503 alan). `currency_mismatch` ve `lines.3.qty` ham yazılmaz.
- Günlük iş (P-711 çalışmadı, P-712 hata, P-713 yarıda) ham ileti yerine sınıf; kota kartı yalnız depolamayı ölçtüğünü söyler, çalışma saatini ölçmediğini gizlemez; durum-metin.ts:34-41 "AsilPOS yeniden denemez" yanlışı düzelir; Paraşüt P-621, site P-601, platform P-631, e-posta P-641.

**P3 · Panel: dosya, fotoğraf, mağaza, asistan (≈40 dosya, ≈700 satır).** ≈12 dosya ucu P-401, foto depolama P-402 (bugün fotoğrafı suçluyor), yapay zekâ okuması P-403, asistan P-404; mağazada 13 dosyanın nedensiz `catch`'i `tryAction`'a geçer; "sunucu kaydında", "Vercel günlüğünde" sözleri kalkar; `kapali.sahip` yolu Coolify'a taşınınca kalkar (taşıma işiyle eşgüdüm).

**P4 · Panel: kalan kartlar ve listeyi kısaltma (≈45 dosya, parça parça).** Yalnız `console.error` yapan ≈17 kart, oturum ve yetki metinleri (P-205, P-206), "Bilinmeyen hata" ×4.

**K2 · Kasa: yönetim, kuyruklar, Uzaktan, bildirim, yedek (≈35 dosya, ≈900 satır).** #18 (`kasa-kuyruk`: lafmaliyet.ts, panel-menu.ts, gun-fotografi.ts, bildirim.ts metinleri) birleştikten **sonra**; o cümleler yeniden yazılmaz, yalnız kod alır: K-601 panel yanıt vermiyor (+ `Panel: P-101`), K-602 imza/saat, K-603 adreste panel yok, K-604 panel reddetti, K-605 gün bekliyor.
- api/uzaktan.ts `safe()`: U-101 "Uzaktan'ın bulutu yanıt vermiyor; kasadaki satış etkilenmez", U-102 "bulutun aylık hakkı doldu"; U-103 kasa çevrimdışı, U-104 kasadan veri gelmedi.
- 9 yerde ham "fetch failed" → K-501 internet yok / K-502 karşı taraf yanıt vermiyor. Ham HTML gövde hiçbir yerde ekrana yazılmaz.
- Yalancı başarılar: deneme bildirimi hiçbir telefona gitmediyse U-201 (NotifyCard:41 bugün yeşil [O]); StokBelgeleri:55 alınamayınca yeşil [O] → K-606.
- Günlük yedek alınamadı (jobs.ts:293, bugün yalnız günlükte [O]) → K-106, Genel bakış + var olan Uzaktan uyarı kanalı, günde bir. Siteden sipariş gelmiyor K-503. "gövdesi kurulamadı" → K-607 "gün özeti hazırlanamadı".

**K3 · Kasa: kurulum, güncelleme, Merkez, cihaz ayrıntısı (≈25 dosya, ≈600 satır).** "Sunucu bekleniyor…" 60 sn sonra K-104 ve ne yapılacağı (ps1, bekci.mjs); guncelle.mjs ≈25 metin K-7xx; Token teknik metinleri ve Pavo "Cihaz hata döndürdü" K-304/K-305; ortam değişkeni adları yalnız patron ekranında. Kurulum betikleri her canlı kasada çalışır: en son ve tek başına çıkar.

**Bilerek değişmeyenler.** Zaten açıklayan 1.586 panel ve 843 kasa iletisi; PIN reddi; müşteri ekranları ve kâğıtlar; denetim kaydı cümleleri; `kapali.neden.*`, `belkiKaydedildi`, kapsam dışı sayfası, `sunucu.panelMenu.*`, iade ve etiket yazıcısı metinleri (örnek alınır); yanıtların `error` ve `code` değerleri. Personel belgesi süresinin kime gösterildiği bu işin dışıdır.

## 6. Bozulmayacaklar

1. **Metin yolu.** Panelde `katalog` + `dilli` (aynı Türkçeye iki İngilizce verilirse hata atılır); kasada `shared/dil/tr.ts` + `en.ts`. İki dilde kod aynı.
2. **Kasanın yanıt gövdeleri.** `{ error: 'Beklenmeyen bir hata oluştu', code: 'internal' }` kalır, `kod` ve `kayit` **eklenir**. Bilerek güncellenecek testler: `internetsiz-calisma.test.ts:148` (`toEqual`), `kisi-dili-istemci.test.ts`, `hata-kaydi.test.ts:100` (kaynakta arar), docs/05. HttpError gövdeleri `hata-dili.test.ts`'te bayt bayt aynı kalır: orada `kod` yalnız yeni, kodlu iletide.
3. **Çift taraflı uyum.** Yeni panel + eski kasa: kasa yanıttan yalnız `error` ve `field` okur [O], `kod`u görmez. Eski panel + yeni kasa: `kod` yoksa yalnız kasanın kodu yazılır. Tanınmayan `P-xxx` biçimi doğruysa olduğu gibi gösterilir, değilse atılır. Kasa **yeniden denemeye `kod`a bakarak karar vermez** (durum ve `error` belirler). Alan docs/03-ENTEGRASYON.md'ye ve panelin docs/ASILPOS.md'sine yazılır.
4. **Panelin kasada olduğu gibi görünen cümleleri** (`tests/panel-cumleleri.ts`, fiyat yanıtları) değişmez: kasa onları kalıpla İngilizceye çeviriyor. Kod cümleye değil `kod` alanına girer; `attempt()`in sonuna kod eklenen metnin bu yanıtlara karışmadığı testle gösterilir.
5. **Senkron bütçesi (AGENTS kural 6).** Kopyala, Son uyarılar ve sınıflandırma istek atmaz. Yeni yoklama, yeni Upstash komutu yok.
6. **Göç yok** (GERİ1 açık kalır). `demo/` çalışır; sql.js hata kodu vermediği için orada K-900 beklenir. Dokunma hedefi 44 px, yatay taşma yok; K1 `npm run e2e` ile.
7. **Panelde metin arayan testler** (P1'de bilerek güncellenir): veritabani-kapali.test.ts:265,267 · dil-ayarlar-isler-db.test.ts:216 · dil-konsol-durum.test.ts:170 · hesap-markasi.test.ts:114,189 · fis-tamamla-ekran.test.ts:79 · dil-eylem, uyari-goc, hata-kaydi, bell-failed · yardim altın dosyaları. `error-log`un parmak izi değişmez (eski satırlar ikiye bölünmesin).
8. **Koşut işler.** Dallar #17, #18, #19, #20, #21 birleştikten sonraki `main`den açılır. P1 ve K1 hemen, P2 #17'den, K2 #18'den sonra başlar. Yayın panelde ve kasada ayrı; sıra serbest. Her PR'da sürüm ikinci hane, sürüm notu sade Türkçe; `data/`, `.env` ve yapay zekâ izi commit'lenmez.

## 7. Böyle kalmasını sağlayan testler (her depoda)

1. **Liste:** biçim `^[PKU]-\d{3}$`, tek, iki dilde başlık ve "ne yapmalı" dolu, başlık 60 harfi geçmez, yasak söz yok (ters gitti, beklenmeyen, Something went wrong), adres ya da anahtar adı yok.
2. **Yeniden kullanılmaz:** `tests/fixtures/uyari-kodlari.json` verilmiş her kodu ve Türkçe başlığını tutar. Kod eksilirse ya da başlığı değişirse test düşer; yeni kod eklenir, eskisi `emekli` olur.
3. **Belge güncel:** `docs/UYARILAR.md` yeniden üretilip karşılaştırılır; listede olup kaynakta geçmeyen kod (emekli değilse) ve kaynakta olup listede olmayan kod düşürür.
4. **Kaynak taraması (TypeScript ağacı, düzenli ifade değil):** kodsuz `toast.error`/`toast.err` (sabit metinle), `ErrorState` ve `ErrorView`'a hatasız çağrı, boş `catch` / `.catch(() => undefined)`, `{ error: "server_error" }` `kod`suz, "ters gitti". Var olanlar `tests/uyari-kalan.ts`'te **dosya → sayı** (satır numarası yok, kaymaz). Sayı artarsa "yeni uyarıya kod verin", **azalırsa "listeyi küçültün"** diye düşer: liste yalnız kısalır (kasadaki `KODSUZ_KALAN` alışkanlığı [O]). Kişinin düzeltebildiği form iletisi `// uyari-kodsuz: form` ile muaf; muafların sayısı da listededir.
5. **Sınıflandırıcı:** §4 tablosunun her satırı gerçek hata nesnesiyle (postgres.js, better-sqlite3, `fetch`); tanınmayanın iletisi (içine sahte anahtar, adres, telefon konur) ekranda ve kopyada **geçmez**.
6. **Kopyala:** altın metin; bütün alanlara ad, tutar, IP, URL, belirteç konur, hiçbiri çıkmaz; https'siz ortamda yedek yol; iki yol da kapalıyken kutu.
7. **Doğruluk:** "Kaydedilmedi" yazan her dal için hiçbir satır yazılmadığını gösteren test; yanıtı kaybolan istekte (yazılmış, yanıt düşmüş) metin "yapılmış olabilir" der.
8. **Uyum:** eski panel/yeni kasa ve yeni panel/eski kasa gövdeleri (`sahte-ladmin.ts`, `sozlesme-uyumu.test.ts`): deneme aralıkları ve istek sayısı bugünküyle aynı.

## 8. Yalnız sahibin yanıtlayabileceği

1. Panel kapanınca haberin gideceği e-posta (panelin dışında, sunucu ayarında durur). Öneri: sahibin kendi adresi; yanıt gelene kadar P2'nin bu maddesi ayar boşken hiçbir şey göndermez. **Yanıtlandı (28 Aralık):** adres Vercel'de `KESINTI_EPOSTA` değişkeninde; herkese açık depoya yazılmaz.
2. Personel de Kopyala'yı görsün mü. Öneri: evet; metinde kişisel ve gizli bir şey yok, uyarıyı çoğu zaman ilk onlar görür. Yanıt beklenmez, böyle yapılır.
