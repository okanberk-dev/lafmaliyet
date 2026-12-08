# Koyu tema: finans paneli görsel dili

> **7 Aralık 2026 (ikinci tur), AsilPOS'un renkleri** (sahibin isteği: "renkleri AsilPOS'taki gibi yap, iki program
> uyumlu"): menekşe kalktı, vurgu AsilPOS turuncusu `#FF5A1F` (üzerine gelince ve yazıda `#FF7A47`, yumuşak zemin
> `#341C14`). Ana eylem yine gecede ters dolgu: beyaz zemin, mürekkep yazı; soldaki ikonu turuncu halkada. Olumlu
> `#3EE08A`, uyarı `#F5C542`, bilgi AsilPOS camgöbeği `#2FD6FF`; düşüş mercan `#FF8278` kalır (AsilPOS'un kırmızısı
> pembeye kayar, 280-355° kuralı). Kart saç telli (`#212828`), ciro serisi ve gösterge turuncu, odak çizgisi ve seçim
> turuncu. Kenar çubuğu, üst çubuk ve giriş ekranındaki karo AsilPOS'un noktalı "A"sı. Aşağıdaki "Belirteçler" tablosu
> güncel değerleri gösterir; menekşeli notlar tarihçedir.

> **7 Aralık 2026, AsilPOS yönetim kiti:** koyu zeminler aynı kaldı; vurgu kitin menekşesi oldu. Ana eylem düz mor
> `#7A55FF` üstünde beyaz (açıktaki degrade ve hâle koyuda yok), vurgu `#8B6CFF` (yumuşak zemin `#221A3D`, yazı
> `#CFC2FF`), bilgi `#A58BFF`, ciro serisi ve gösterge mor, odak çizgisi ve seçim mor. Kartın içindeki kuyu `#15181A`
> (açıktaki "iç içe panel" kuralı koyuda da işler). Aşağıdaki "Belirteçler" tablosu güncel değerleri gösterir; 29 Kasım
> notundaki camgöbeği / beyaz ana eylem tarihçedir.

> **29 Kasım 2026, AsilPOS'un renkleri** (sahibin isteği: "yonetim.laffogato.net de aynı dark ve light mode'da çalışsın"):
> koyu zeminler sitenin gecesi (sayfa `#050607`, kart `#0D1012`, yükseltilmiş `#181B1D`, iz `#212426`), metin kâğıt
> beyazı `#EEF0EC`, ikincil adaçayı `#BCBFBC` / `#9AA59F`; ana eylem beyaz dolgu üstünde mürekkep; bilgi ve ciro serisi
> sitenin camgöbeği `#2FD6FF`; gösterge turuncu `#FF5A1F`. Açık temada sayfa sis beyazı `#FCFCFA`, mürekkep `#0D1012`.
> Olumlu değerler yeşil kalır. Giriş ekranları yeşil zemin yerine sis zemin, gece karosunda L'Af ve saç telli kart
> (src/app/giris/auth-shell.tsx, auth-ui.tsx). "Renkler" bölümündeki sıcak gri değerler tarihçedir; "Belirteçler"
> tablosu güncel değerleri gösterir (30 Kasım 2026).

Kaynak: Dribbble "Finance Dashboard - Fintech Web App" (Ronas IT). Yalnız görsel dil alındı: renk, düzen, bileşen
biçimi, grafik gösterimi. Marka adı, logo, illüstrasyon, kişi fotoğrafları ve örnek metinler alınmadı; veri ve metin
bizim (Türkçe, TL). İncelenen: dört görsel (ana panel düz, eğik görünüm, tipografi + palet sayfası, kapanış).

## Renkler (görseldeki paletten ve ekrandan ölçülen)
| Rol | Değer | Not |
| --- | --- | --- |
| Sayfa zemini | `#050302` | Saf siyaha çok yakın, hafif sıcak |
| Kart yüzeyi | `#1E1C1B` | Sıcak nötr koyu gri; kenarlık ve gölge yok, ayrım ton farkıyla |
| Yükseltilmiş / ikon kutusu / yuvarlak düğme | `#2B2928` civarı | Kartın bir ton açığı |
| Segment rayı (sekme kabı) | `#2B2928` civarı | İçinde etkin seçenek beyaz hap |
| Ayraç | `#2E2C2B` civarı, 1 px | Liste satırları arasında, kart kenarına değmeden |
| Ana metin | `#FFFFFF` | Başlık ve rakam |
| İkincil metin | `#A3A09D` civarı | Tarih/saat, eksen, alt etiket |
| Soluk metin | `#6F6C69` civarı | Kuruş kısmı, "/$3,400" gibi ek |
| Vurgu (buz mavisi) | `#BCE1FF` | Ana kart degradesi, grafik tepesi, gösterge yayı |
| Vurgu degradesi | `#BCE1FF → #EAF5FF → #8EC3F5` | Tek "kahraman" kartta; üstünde siyah metin |
| Grafik ikincil tonlar | `#7E8FA3`, `#58616B`, `#3C4045` | Yığılmış çubuğun alt katmanları (mavi-gri) |
| Gösterge renkleri | camgöbeği `#19C6D1`, pembe `#F08BE6`, beyaz | Kategori yayları ve nokta lejant |

Bizim uyarlamamızda vurgu: L'Affogato yeşili (marka) + buz mavisinin yerini alan sakin yeşil-nane degrade yerine **buz
mavisi bilgi/grafik rengi korunur**, ana eylem yeşil kalır. Bordo hiç yok. (7 Aralık 2026'dan beri vurgu ve ana eylem
AsilPOS kitinin menekşesiydi; aynı gün ikinci turda AsilPOS turuncusu oldu. Bordo ve pembe-mor yine yok.)

## Tipografi
- Yazı: Google Sans Flex (geometrik grotesk). Bizde Inter kalır; ağırlık ve ölçek taklit edilir.
- Başlıklar normal ağırlık (400), büyük: kart başlığı ~22 px, beyaz. Kalın başlık yok; hiyerarşi boyutla.
- Rakamlar çok büyük ve ince-normal (400): kahraman ~64 px, KPI ~34 px. **Ondalık kısım küçük ve soluk** ("2.436" büyük
  beyaz, ",00" yarı boyda gri). Para işareti rakamla aynı boyda.
- Etiketler küçük (12-13 px), ikincil gri. Tablo sayıları sağa hizalı, tabular.

## Kart yapısı
- Köşe yarıçapı ~24 px (kartlar), ~32 px dış çerçeve. Kartlar arası 12 px boşluk; iç boşluk 24 px.
- Kart başlığı solda; sağ üstte 44 px yuvarlak "↗" düğmesi (`#2B2928` zemin, beyaz ikon): ayrıntıya git.
- KPI kartı: üstte başlık (sol) + değişim hapı (sağ: koyu hap, küçük ▲/▼ üçgen + "10%"); altta büyük rakam.
- Kahraman kart: buz mavisi degrade, siyah metin; altta beyaz haplar ("▲ 10%", "+ $2,780.00"); sağ altta ince dikey
  çubuklardan mini grafik (siyah, 2 px).
- Hedef kartı: arka planda ilerlemeyi gösteren açık ton dolgu bloğu (yüzde kadar genişlik).

## Haplar ve rozetler
- Tam yuvarlak, 24-28 px yükseklik, 12 px yazı. Koyu kartta hap zemini `#2B2928`, yazı beyaz/açık gri; renk yalnız
  üçgende değil, işaret ve okla da (▲ artış, ▼ düşüş).
- Açık zeminde (kahraman kart) hap beyaz, yazı siyah.

## Sekmeler ve gezinme
- Üst çubuk: solda marka, ortada hap biçimli gezinme rayı (koyu zemin, etkin sekme beyaz hap + siyah yazı + ikon,
  ötekiler beyaz yazı + ince çizgi ikon), sağda 44-56 px yuvarlak ikon düğmeleri ve avatar.
- Kart içi segment (Tümü / Gelir / Gider): koyu ray, etkin seçenek beyaz hap.

## Grafikler
- Yığılmış çubuk: geniş, köşeleri 6-8 px yuvarlak, katmanlar arasında 3-4 px boşluk; en üst katman buz mavisi, alt
  katmanlar mavi-gri tonlar. Izgara çizgisi yok; yalnız solda küçük gri eksen etiketleri (6K, 4K, 2K, 0) ve altta ay
  adları. Lejant altta, küçük nokta + gri metin.
- Yarım daire gösterge: kalın olmayan (4-6 px) renkli yaylar, ortada büyük rakam; altında nokta lejant + sağa hizalı yüzde.
- Mini grafik: ince dikey çubuklar (sparkline yerine), artan yoğunluk.

## Liste satırları (işlem geçmişi)
- 44 px yuvarlatılmış kare ikon kutusu (`#2B2928`, 12 px köşe), yanında başlık (beyaz, 500) ve alt satır (gri, tarih ·
  saat). Tutar sağda beyaz; satırlar arası 1 px ayraç. Satır yüksekliği ~80 px.

## İkonlar
- İnce çizgi (1.5 px), yuvarlak uçlu; beyaz. Lucide ile uyumlu.

## Boşluk ritmi
- 4'ün katları: 8 / 12 / 16 / 24 / 32. Kartlar arası 12, kart içi 24, satır içi 16.

---

## Uyarlama: ladmin (bu depo)

Yukarıdaki not görsel dilin kaynağıdır (AsilPOS için yazıldı). ladmin'de şöyle uygulandı:

- **Yazı tipi:** Geist kalır (notta Inter yazıyor; ladmin'in yazısı baştan Geist). Ağırlık ve ölçü taklit edilir.
- **Seçim:** Ayarlar › Görünüm ve profil menüsünde (yöneticide masaüstünde sağ üst, personelde kenar çubuğunun altı, telefonda "Tümü" çekmecesinin altı)
  **Sistem · Açık · Koyu**. Varsayılan Sistem: cihaz koyuysa panel koyu açılır. Seçim bu tarayıcıda saklanır
  (`localStorage` › `ladmin-tema`), hesaba bağlı değildir. QR menü (`/menu`) müşterinin ekranı olduğu için hep açık.
- **Beyaz parlama yok:** kök düzende (`src/app/layout.tsx`) `<head>` içindeki küçük betik (`THEME_SCRIPT`,
  `src/lib/theme.ts`) sayfa boyanmadan önce `<html class="dark" data-theme="dark">` yapar; sistem tercihi ve başka
  sekmedeki seçim değişince de günceller. Panelin CSP'si (`src/lib/csp.ts`, [DEPLOY.md](DEPLOY.md) › Güvenlik
  başlıkları) satır içi betiklere `'unsafe-inline'` ile izin verir (önceden çizilmiş kabuklar nonce alamaz); betik
  değişirse CSP'ye dokunmak gerekmez.
- **Açık tema değişmez.** Bütün koyu kurallar `html.dark` altında ya da `dark:` önekiyle. `dark:` öneki işletim
  sisteminin tercihine değil `html.dark`'a bağlı (`@custom-variant dark`, globals.css) ve yalnız ekranda: baskı hep açık.

### Belirteçler (globals.css › "Koyu tema")

| Rol | Sınıf | Koyu değer |
|---|---|---|
| Sayfa | `bg-canvas`, `bg-background` | `#050607` |
| Kart / panel, kenar çubuğu | `bg-panel`, `bg-card`, `bg-sidebar`, `bg-chart-card-bg` | `#0D1012`, saç teli `#212828` |
| Kartın içindeki panel (iç içe) | `bg-panel` kartın içinde, `bg-panel-nested` | `#15181A` |
| Yükseltilmiş: kontrol, kuyu, ikon dairesi, menü | `bg-surface`, `bg-sunken`, `bg-chart-metric-bg` | `#181B1D` |
| İz / şerit | `bg-panel-deep` | `#212426` |
| Ayraç | `border-line` | beyaz %8 (kartta ≈ `#202325`) |
| Metin | `text-ink` · `text-ink-soft` · `text-ink-mute` · `text-ink-quiet` | `#EEF0EC` · `#BCBFBC` · `#9AA59F` · `#8F9A94` |
| Kuruş / ek (yalnız büyük rakamda) | `text-ink-faint` | `#6B756F` |
| Ana eylem (Button primary, Fab) | `bg-primary text-on-primary` | `#FFFFFF` / `#0D1012` (ikon turuncu halkada) |
| Öne çıkan kart (`Stat accent`) | — | `#181B1D`, saç teli `#2A3130`, ikon turuncu dairede |
| Vurgu | `bg-accent` · `bg-accent-soft text-accent-ink` · `text-on-accent` | `#FF5A1F` · `#341C14` + `#FF7A47` · `#0D1012` |
| Dolu zeminde yazı (`bg-ink`, `bg-bad`, `bg-warn`, `bg-good`) | `text-on-solid` | `#0D1012` |
| Olumlu · düşüş · uyarı · bilgi | `text-good` · `text-bad` · `text-warn` · `text-info` | `#3EE08A` · `#FF8278` · `#F5C542` · `#2FD6FF` |
| Grafik serileri | `SERIES` (`charts.tsx`), Arc `--series-*` | `--viz-1..3`: turuncu `#FF5A1F` (ciro), mavi-gri `#7E8FA3`, yeşil `#3EE08A` |
| "Bordo" adı (çevrim içi, `Badge tone="violet"`) | `bordo-*` | lavanta-mavi aile (`#231C38` / `#C9B8FF` / `#DDD2FF`, ~254°) |
| Odak çizgisi, seçim | — | `rgb(255 90 31 / .75)`, seçim `rgb(255 90 31 / .35)` |

Gövde metni olan her belirteç üç zeminde (sayfa, kart, yükseltilmiş) en az 4,5:1, arayüz öğeleri (ana eylem, grafik
serisi, kuruş, odak çizgisi) en az 3:1; koyu belirteçlerde ton 280-355° arası doygun renk (pembe-mor / bordo) yok
(turuncu ~16°, bordo ailesi ~254°: aralığın dışında). `tests/koyu-tema.test.ts` bunları globals.css'i okuyarak ölçer,
açık temanın AsilPOS değerlerini de sabitler.

### Kod yazarken

- Renk belirteçle verilir (`bg-panel`, `text-ink-mute`, `text-bad`…); bunlar iki temada da doğru çalışır. `bg-white`,
  `text-black/…`, `#hex` yazılmaz; zorunluysa yanına `dark:` karşılığı eklenir.
- `bg-ink` (seçili hap, etkin sayfa) üstündeki yazı `text-on-solid`'dir, `text-white` değil: koyuda `bg-ink` beyaz hap
  olur, yazısı koyulaşır. Test (`bg-ink` + `text-white`) bunu yakalar.
- Sayfanın ana eylemi `Button variant="primary"` (açıkta mürekkep, koyuda beyaz; ikonu turuncu halkada); ekranda bir
  tane olur, ikinci güçlü eylem `variant="dark"`. Elle `bg-ink` ya da `bg-accent` düğme yazılmaz.
- Büyük rakam `Stat` ile ya da `Figure` (`ui/misc.tsx`) içinde: koyuda kuruş küçük ve soluk, açıkta aynı. `text-xl` ve
  üstü `tabular` + `font-semibold` rakamlar koyuda kendiliğinden normal ağırlığa iner (globals.css).
- Büyüme hapı `GrowthPill`: koyuda koyu hap + renkli ▲ / ▼; metin zaten ok taşıyorsa (Kıyas) `marker={false}`.
- Grafik rengi `SERIES` / `var(--viz-*)` ile; SVG özniteliğine sabit renk yazılmaz. Göstergede (`ui/gauge.tsx`) açık
  renk öznitelikte kalır, koyu renk `dark:stroke-…` sınıfıyla ezilir.
- Arka plan perdesi (pencere, çekmece, palet) koyuda `bg-black/60`: `bg-ink/20` koyuda sayfayı açardı.

### Bilerek bırakılanlar

- QR menü (`/menu`) ve e-posta şablonları (`src/server/notify/*`) koyu temaya girmez.
- Kahraman kart (buz mavisi degrade) ve sağ üstteki "↗" yuvarlak düğme notta var, ladmin'de karşılığı olan bir kart
  yok; eklenmedi (işlev ve düzen değişmesin).
- AkmanOS'tan alınıp panelde kullanılmayan bileşenler (`src/components/akmanos/**`'ın çoğu) koyu tema için gözden
  geçirilmedi; panelde kullanılanlar (profil menüsü, palet, gösterge kapsamları) belirteçlerle koyulaşır.
