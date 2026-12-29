# Tasarım dili: L'Affogato yönetim paneli (ladmin.laffogato.net)

Panel, [AkmanOS](https://akmanos.com) kütüphanesinin (GFA Studio) açık teması ve bileşenleriyle kuruldu. Bileşenlerin
kaynağı `src/components/akmanos/` altında; her biri sitenin "Copy markdown" dışa aktarımından
(`https://akmanos.com/api/markdown/<id>`) olduğu gibi alındı (bkz. o klasördeki README). **Ürünün yüzü AsilPOS**
(7 Aralık 2026, sahibin isteği: "renkleri ve ikonları AsilPOS'taki gibi yap, iki program uyumlu"): kenar çubuğu, üst
çubuk, giriş ekranı, yardım sohbeti ve uygulama ikonu AsilPOS'un noktalı "A" işaretini taşır (`AsilPosTile`,
`AsilPosMark`, `src/components/brand.tsx`; noktalar kasa deposundaki `ASILPOS_ISARET` ile bayt bayt aynı; ikonlar
AsilPOS Uzaktan'ınkiler: `src/app/icon.png`, `apple-icon.png`, `public/favicon.ico`, `public/icons/`). Kafenin kimliği
yalnız işletmenin göründüğü yerlerde kalır: **L'Af logosu** (`LafMark`, `src/components/laf-paths.ts`) e-posta, fiş,
QR menü (`/menu` kendi L'Af ikonunu söyler: `src/app/menu/icon.png`, `apple-icon.png`) ve "L'Affogato" adı.

**Görünüm: AsilPOS yönetim kiti + AsilPOS renkleri (7 Aralık 2026).** Bileşenlerin yapısı AkmanOS'tan kaldı; köşe,
boşluk ve düğme biçimleri AsilPOS Admin Design Kit'in ölçüleriyle, renkler AsilPOS'un kendisinden (kasa deposunun
DESIGN.md "Renk sistemi" ve `keel.css`) alındı. İlke: **açık, sade, tek vurgu, idareli.** Sis beyazı sayfa, saç telli
beyaz kartlar, kartın içinde sıcak gri kuyular, yüzen beyaz kenar çubuğu, hap biçimli (tam yuvarlak) düğme / alan /
rozet / sekme, koyu mürekkep etkin durumlar ve **tek vurgu rengi AsilPOS turuncusu** (`#ff5a1f`). Geist yazı tipi,
yaylı (spring) küçük hareketler. Renk yalnızca anlam taşırken kullanılır; turuncu ana eylemin ikon halkası, etkin menü
ikonu, odak ve bir öne çıkan rakam içindir; geniş alanı boyamaz.

**Koyu tema** (Sistem / Açık / Koyu; AsilPOS'un gecesi): [KOYU-TEMA.md](KOYU-TEMA.md). Aşağıdaki tablo açık temanın
değerleridir; sınıflar aynı kalır, koyu değerler `html.dark` altında. Dolu `bg-ink` üstünde yazı `text-on-solid`, ana
eylem `bg-primary text-on-primary` (açıkta mürekkep zemin, beyaz yazı; koyuda ters: beyaz zemin, mürekkep yazı).

## 1. Renk (Tailwind sınıfı → değer)

| Rol | Sınıf | Değer | Not |
|-----|-------|-------|-----|
| Sayfa zemini | `bg-canvas` / `bg-background` | `#fcfcfa` | `--background`; AsilPOS sis beyazı |
| Kart, kenar çubuğu, kontrol | `bg-card`, `bg-sidebar`, `bg-surface` | `#ffffff` | kart saç teli `--color-card-line` `#e9e9ea` |
| Kart / panel (bağlama göre) | `bg-panel` | sayfada `#ffffff` (saç telli), kartın içinde `#f4f4f2` (telsiz) | aşağıda "İç içe panel" |
| Kuyu (kartın içi) | `bg-panel-nested` | `#f4f4f2` | |
| İz, ikon dairesi, segment rayı | `bg-sunken` | `#eef0ec` | |
| İz, şerit, kenar | `bg-panel-deep`, `border-line-strong` | `#e4e6e2`, `#dcdedb` | |
| Mürekkep | `text-ink` | `#0d1012` | etkin menü hapı `bg-ink` |
| İkincil metin | `text-ink-soft` | `#3b423e` | |
| Etiket, açıklama | `text-ink-mute` | `#5b6560` (beyazda 6,04; sayfada 5,88; kuyuda 5,49; izde 5,27) | |
| Yalnızca ikon/çizgi, yer tutucu | `text-ink-quiet` / `text-ink-faint` | `#9aa59f` / `#7f8682` | |
| Çizgi | `border-line` (`rgb(13 16 18 / .08)`) | | |
| **Vurgu (tek)** | `bg-accent`, `text-accent`, `bg-accent-soft text-accent-ink`, `text-on-accent` | `#ff5a1f` / üzerine gelince `#f04e14` / `#ffeee9` + `#bf3908` (beyazda 5,52) / turuncunun üstünde mürekkep `#0d1012` (6,12) | ana eylem `bg-primary` mürekkep, ikonu turuncu halkada |
| Olumlu | `text-good`, `bg-good-soft text-good-ink`, nokta ve ilerleme `bg-success` | `#0f7a45` (beyazda 5,4) / `#e7f2ec` + `#0b5e35` | `bg-lime` soluk yeşil `#a9d8bf` |
| Olumsuz | `text-bad`, `bg-bad-soft`, `text-bad-ink` | `#d11a3f` / `#fbeaee` / `#a8102f` (bad-soft üstünde 6,51) | |
| Uyarı | `text-warn`, `bg-warn-soft`, `text-warn-ink`, `brass-*` (kehribar ölçek, 500 = `#f5a524`) | `#8a5a00` / `#fdf2d5` / `#6b4600` (warn-soft üstünde 7,53) | |
| Bilgi | `text-info`, `bg-info-soft` | `#0b6f8a` / `#e7f1f3` (5,0) | AsilPOS camgöbeği |
| Ayrı tür (çevrim içi) | `bordo-*`, `Badge tone="violet"` | `#6d28d9`, rozet `#f1eafd` + `#5b21b6` | AsilPOS'un çevrim içi moru; vurgu değil |
| Nötr not zemini | `bg-note` | `rgb(13 16 18 / 0.045)` | |
| Gölge | `shadow-lift` / `shadow-float` / `shadow-glow` | kart düz (gölgesiz, saç telli); açılır menü, pencere; ana düğmenin yumuşak gölgesi | |
| Köşe | `rounded-card` / `rounded-modal` / `rounded-full` | 18px kart · 22px pencere · tam yuvarlak kontrol | |
| Grafik serileri | `SERIES` (`charts.tsx`, `--viz-*`) | turuncu `#ff5a1f` (ciro), mürekkep `#0d1012` (gider), yeşil `#0f7a45` (kâr); hedef çizgisi mürekkep | ızgara noktalı (`--viz-grid-dot`), yatay çubuğun rayı `--viz-track`, göstergenin izi `--gauge-track` (saydam: kuyuda da görünür) |
| Nokta matrisi | `AsilDots`, `AsilPosMatrix` (`brand.tsx`), `.asil-dots` | 8 px aralıklı 1 px noktalar, bir köşeden yayılan ışıkla söner; gece zemininde `tone="paper"` | yalnız kimlik yüzeyi ve tek öne çıkan rakam (aşağıda) |

- **Köşe rolü** (tablodaki Köşe satırı): kutu (kart, kuyu, liste ve bilgi kutusu, karo, katlanır bölüm ve özeti, çok
  satırlı yazı alanı) `rounded-card`; kontrol (tek satırlık düğme, alan, seçim, sekme, çip) `rounded-full`. Kitte
  karşılığı olmayanlar (tablo ve takvim hücresi, ikon karosu, küçük resim, menü satırı) kendi köşesinde kalır. 44 px'ten
  alçak, ikonsuz, tek satırlık bilgi kutusu da kendi köşesinde kalır: kart belirteci onu hapa çevirir ve düğmeye ya da
  alana benzetir (ikonlu, tonlu uyarının istisnası §4 "Uyarılar"da). Aynı kaptaki eş kutular aynı köşeyi alır.
  Çizgiyle ayrılan satırlar köşesizdir (§6). Tablo ya da listenin yerine çıkan boş durum kutusu, 44 px'ten alçak kalsa
  da kart kalır (Ödemeler'in "Henüz gönderim yok"u, Gelir-gider'in online satış kartındaki "henüz çekilmedi" kutusu).
  - `rounded-3xl` (20 px, kartla pencerenin arası) giriş ekranları dışında kullanılmaz (19 Aralık 2026): kart, bölüm,
    katlanır bölüm ve kuyu `rounded-card`; pencere ve alt sayfa `rounded-modal` (telefonda alttan açılan sayfa
    `rounded-t-modal`, genişte `sm:rounded-modal`). Katlanır bölümün özeti ya da açma düğmesi dış kabın köşesini alır
    (odak halkası ve üzerine gelme zemini kartın köşesinde kalır).
  - İskelet (`Skeleton`, varsayılanı `rounded-xl`) köşesini çağrıda, yerini tuttuğu gerçek öğeden alır: kart ve liste
    kutusu `rounded-card`; alan, düğme, sekme, çip şeridi ve kart başlığının ikon dairesi `rounded-full`. İkon karosu,
    menü ve liste satırı ve başlık yazısının yeri varsayılanda kalır. Varsayılan değiştirilmez: köşesiz çağrıların hepsini birden çevirirdi.
  - Giriş ekranları kendi dilindedir (giriş, iki adımlı doğrulama kurulumu, davet, bağlan, konsolun girişi ve parola
    kurtarması; sahibin 29 Kasım 2026 isteği, `giris/auth-ui.tsx`): kart (`authCard`) 20 px, içindeki 56 px'lik
    çerçeveli alanlar ve bilgi kutuları 8 px; kitin köşe kuralı bu ekranlara uygulanmaz. Ekranın yükleme iskeleti
    (`Suspense`) kartın köşesini alır. Giriş ekranındaki kurtarma kodu kuyusu (`iki-adim/setup.tsx`) bu dilde kalır;
    Hesabım'daki eşi panelde olduğu için kart. Konsolun sekmeleri menü satırıdır, kendi köşesinde kalır.
- **İç içe panel:** `globals.css` `bg-panel/bg-surface/bg-card/bg-sidebar` ve `dialog`'un çocuklarında `--color-panel`'i
  `--color-panel-nested`'e çevirir. Sayfadaki `bg-panel` kart beyaz, kartın içindeki `bg-panel` kuyu gri olur; sayfa
  kodu tonu kendisi seçmez. İskelet (`Skeleton`) ve `hover:bg-panel` de bağlamı izler.
- **Ana eylem mürekkep** (`Button variant="primary"`: `#0d1012` dolgu, beyaz yazı, `shadow-glow`; soldaki ikon turuncu
  halkada, AsilPOS'un `Button`'ı gibi; koyuda beyaz dolgu, mürekkep yazı); ekranda tek olur. İkincil eylemler beyaz (`secondary`/`outline`, ince kenar, ikon gri dairede), sayfa başının ikinci
  güçlü eylemi koyu (`dark`), satır içi hafif eylem `neutral`/`ghost`, tehlikeli eylem `danger`. Bütün düğmeler hap.
  Aynı görünümde iki `primary` olmaz: kartlarda yinelenen eylem `dark` (Komisyonlar'ın "Hakediş geldi"si), sayfa
  başında aynı eylem varken boş durumun düğmesi `secondary` (Ödemeler, Hatırlatıcılarım), seçili gün / çip `dark`
  (seçim, eylem değil: Zayi'nin gün şeridi), ana eylemi duruma göre değişen sayfada öteki `secondary` (Paraşüt: ayar
  kaydedilmemişken Kaydet, bağlı değilken "Paraşüt hesabını bağla", bağlıyken "Şimdi eşitle"). Uzun sayfada ayrı
  bölümlerin kendi kaydı (Ayarlar, Kasa'nın şube kartları) birer `primary` kalabilir.
- **Öne çıkan rakam:** `Stat accent` (Genel bakış'ta "Net satış") gece kartı (`#0d1012`; koyuda bir ton açık, saç
  telli); içinde mürekkep değişkenleri beyaza döner, ikon dairesi turuncu, "Döküm ›" beyaz; sağ üstten yayılan nokta
  matrisi ve sağ altta turuncu ışık (kasanın ciro bloğu). Ekranda en çok bir tane.
- **Nokta matrisi (asilpos.com'un zemini, 8 Aralık 2026):** `AsilDots` (`brand.tsx`, `.asil-dots` `globals.css`) kabın
  içinde mutlak konumlu süs katmanı (`aria-hidden`, kap `relative isolate`); `glow` ışığın köşesi. Yalnız kimlik
  yüzeylerinde (Hesabım'ın profil kartı, profil menüsünün başı, büyük avatar) ve `Stat accent`'te; tablo, form ve içerik
  alanına konmaz. `AsilPosMatrix` "A" işaretini matrisin yanan noktalarıyla çizer (göz 8 ya da 16 px; zemin ızgarası
  sağ üstten döşenir, işaret sağa ve üste 8'in katı uzaklıkta konunca noktalar üst üste oturur).
- **Avatar:** `AsilAvatar` (`brand.tsx`): gece karosunda açık baş harfler (`initialsOf`: iki sözcükten birer, tek
  sözcükte bir harf, `tr-TR`) ve altında "A"nın üç turuncu noktası; fotoğraf yok. Profil menüsü ve Hesabım aynı
  avatarı kullanır (sıvı metal avatar ve gölgelendirici paketi 8 Aralık 2026'da kaldırıldı).
- Odak halkası turuncu (`focus-visible:ring-accent/50`; düz öğelerde `outline` `rgb(240 78 20 / .6)`), seçim zemini
  `#ffe5db`, onay kutusu `accent-accent`.
- `brand-*` (yeşil) yalnız QR menü ve L'Af logosu içindir; panel ekranında kullanılmaz (ürünün işareti AsilPOS'unki). `coffee-*`, `crema`, `paper`
  adları eski; sayfalarda kullanılmaz. Tailwind'in `emerald/rose/amber/sky/violet` ölçekleri yalnızca paylaşılan
  bileşenlerin içinde (pastel karolar) kullanılır.
- Negatif tutar `text-bad` ya da `<Signed>`. Renk tek başına anlam taşımaz: yanında işaret, rozet metni ya da ikon.
- Uyarı kutusunda metin `text-bad` / `text-warn` ile yazılmaz (`text-bad` bad-soft üstünde 4,48); kutunun mürekkebi
  `text-bad-ink` / `text-warn-ink`, başlık `text-ink`.
- **Turuncu (`bg-accent-soft`) ve camgöbeği (`bg-info-soft`) uyarı rengi değildir**: yalnız seçim, hücre ve rozet. Bilgi notu nötr (`bg-note`).

## 2. Yazı

- **Geist Sans** her yerde (`font-sans`; `font-display` da Geist'e bağlı), rakamlar `tabular`. **Geist Mono** kod,
  kısayol (`kbd`) ve SKU gibi kimlikler için.
- Sayfa başlığı telefonda 24px, masaüstünde 28px `font-semibold tracking-tight`; bağlam satırı ve sayfa notu 12px;
  kart başlığı 16px semibold; gövde 14px; etiket 13–14px `text-ink-mute`; tablo başlığı 13px `font-medium
  text-ink-mute`; büyük rakam 26px (`Stat`, masaüstü) ya da 30px (`Gauge`) semibold; rozet 11px.
- Büyük harf yalnızca kenar çubuğundaki küçük "SAYFALAR" etiketi ve palet grup başlıklarında.

## 3. Kabuk (AkmanOS "App Shell" + "Sidebar")

- Solda **yüzen** 272px beyaz kenar çubuğu (kenarlardan 12px içeride, 20px köşe, karaoke şeridi varken onun altından
  başlar; içerik `lg:pl-[284px]`; saç telli): AsilPOS karosu + ad + **bildirim zili** (Ödemeler · Faturalar · Uyarılar
  başlıkları, altta Ödemeler ve Genel bakış düğmeleri; `notifications.tsx`), geniş **⌘K arama** (AkmanOS Command
  Palette: ekranlar, ürünler, hammaddeler; gri hap), kapsız menü: 40px hap satırlar, sade ikon, etkin satır koyu
  mürekkep hap (`bg-ink text-on-solid`), fareyi izleyen tek gri vurgu, yaylı açılan alt listeler; altta **profil menüsü** (`AsilAvatar`; menünün başında nokta matrisi; Hesabım, Ayarlar, Yardım, laffogato.net, QR menü önizleme,
  Çıkış). **Yöneticide masaüstünde** arama ve profil menüsü kenar çubuğunda değil, içeriğin **sağ üstünde** (`top-actions.tsx`;
  içeriğin sağ kenarıyla hizalı, sayfayla kayar; palet yine tek örnek); telefonda arama üst çubukta, profil çekmecenin
  altında; personelin kabuğu aynı (K19). **Hesabım'ın profil kartı** gece panelidir (`ACCENT_CARD`): nokta matrisi, turuncu ışık, matriste yanan büyük
  "A", büyük avatar, ad asilpos.com'un başlık yazısıyla (Space Grotesk 500, `font-asil`; kökte Geist gibi `next/font`
  ile, ön yüklemesiz: dosya yalnız bu ad çizilince iner), e-posta ve rol hapı (turuncu nokta).
- İçerik açık gri sayfa zemininde (`#f6f6f6`), `max-w-[1400px]`. **Kitin ızgarası (1440 px):** kenar çubuğu 12 + 272 px,
  20 px ara, içerik **1104 px** (12 sütun × 70 + 11 oluk × 24), sağda 32 px (`layout.tsx`: `lg:pl-[284px]` + `lg:pl-5
  lg:pr-8`). Kartlar arasındaki oluk masaüstünde **24 px** (yan yana ve alt alta; telefonda 12–16 px), sayfa başlığının
  altı 24 px, kart iç boşluğu 20 px (telefonda 16), tablo satırı en az 52 px. Telefonda yan boşluk 16 px (375'te içerik
  343 px). Boşluklar 4'ün katları: 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48. Araç çubuğundaki kontroller (arama, süzgeç
  çipi, Temizle, ay seçici, alanlar, düğmeler) masaüstünde 40 px hap, dokunmatikte 44 px. Telefonun üst
  çubuğundaki arama ve zil gri daire düğmeler.
- **Telefon ve tablet kabuğu (lg altı, `bottom-nav.tsx`, `sidebar.tsx`):** üstte 56px yapışkan çubuk (AsilPOS karosu →
  ana sayfa, sayfa başlığı, arama, zil), altta 64px + güvenli alan **alt menü**, beş öğe (`BOTTOM_NAV`; yönetici:
  Genel bakış · Bugün · Kasa · Ödemeler (gecikmiş sayısı rozeti) · **Tümü**, panel asistanı açıkken Bugün · Kasa ·
  **Asistan** · Ödemeler · Tümü (Genel bakış üst çubuğun AsilPOS karosunda ve çekmecede; docs/ASISTAN.md › Telefonda); personel: Bugün · Karaoke · Kasa · Zayi ·
  Reçeteler, öteki ekranları üst çubuktaki menü düğmesiyle açılan çekmecede). "Tümü" kenar çubuğunun içeriğini yaylı
  çekmecede açar (odak çekmecede döner, Esc kapatır; yalnız etkin grup açık gelir, etkin satır kutunun içine kayar). Ekran klavyesi açıkken alt menü gizlenir.
  Etkin öğe kitteki gibi koyu mürekkep hap içinde turuncu ikon (AsilPOS: seçili ikon turuncu; koyuda beyaz hapta
  mürekkep; yaylı kayar, `layoutId`); Asistan ikonu turuncu. Etkin
  sekmeye yeniden dokunmak sayfanın başına kaydırır (adresteki `?ay=` gibi parametreler korunur, sayfa yenilenmez).
  Öğeler ve sıraları değişmez (K19).
- Kabuk değişkenleri (`globals.css`): `--mobile-nav-h` alt menünün yüksekliği (güvenli alan dahil; lg ve üstünde ve
  klavye açıkken 0; yapılmamış hatırlatmaların köşe kartı açıkken kartın yüksekliği kadar fazlası, `--reminder-dock-h`,
  docs/HATIRLATICILAR.md): yüzen/yapışkan alt öğeler `bottom-[calc(var(--mobile-nav-h)+0.75rem)]`; `--mobile-nav-space`
  içeriğin altındaki boşluk (klavyeyle değişmez); `--mobile-top-h` üst çubuk (56px, lg ve üstünde 0): yapışkan araç
  çubukları `sticky top-(--mobile-top-h)`; `--vvh` görünür alanın yüksekliği, `--keyboard-inset` iOS'ta klavyenin
  düzenin altından örttüğü pay; `html[data-keyboard="open"]` klavye açık.
- Bildirimler (`TopLayerToaster`, `toast-layout.ts`) üst katmanda: telefonda alt menünün üstünde ("Geri al"
  başparmakta, dokunmatikte 44px); açık bir pencere varken pencerenin içinde ve ekranın üst kenarında (pencerenin
  başlığını örtmez, dokunulabilir); tablette üst çubuğun altında.
- Ana ekrana eklenebilir (`src/app/manifest.ts`, `public/icons/`); QR menü (`/menu`) bu bildirimi ve uygulama
  etiketlerini kapatır.
- Menü ağacı `src/components/panel/nav.ts` (`NAV_TREE`; konu başlıkları 26 Eki 2026, adlar 29 Eki 2026,
  [planlar/ux-sade.md](planlar/ux-sade.md) §3). Yönetici: en sık açılan dört ekran tek tıkla üst düzeyde, **Genel bakış
  · Bugün · Onaylar · Kasa raporu**; gerisi konu başlıkları altında: **Kafe** (Karaoke, Kontrol listeleri, Satış
  tahmini, Hatırlatıcılarım) · **Menü** (Ürünler & kârlılık, Fiyatlar, Hammaddeler, Reçete defteri) · **Stok** (Stok
  sayımı, Zayi & ikram, Tutarlılık) · **Satış** (Satışlar, Komisyon & hakediş, Analiz & senaryo) · **Alış & gider**
  (Faturalar, Tedarikçiler, Giderler & maaşlar) · **Kâr & ödemeler** (Gelir-gider, Ödemeler, Nakit planı, Vergi;
  Mutabakat 28 Kas 2026'da kaldırıldı, [arsiv/MUTABAKAT.md](arsiv/MUTABAKAT.md); Vergi 14 Ara 2026, yalnız yönetici,
  [VERGI.md](VERGI.md)) ·
  **Raporlar** (Şube karşılaştırma, İşçilik / ciro, Kaçak raporu, Kayıp önleme; 26 Kas 2026, [RAPORLAR.md](RAPORLAR.md)) ·
  **Ayarlar** (Genel ayarlar, Kullanıcılar & roller, Paraşüt entegrasyonu) · Yardım. "Kâr & ödemeler" kapalıyken de
  kesilmeden sığar. Önce işletme (Kafe, Menü, Stok), sonra para (gelen, giden, kâr). **Vergi, KDV, SGK** grubu 27 Kas
  2026'da kaldırıldı (sahibin kararı: vergiyi muhasebeci yürütüyor); 14 Ara 2026'da yerine sekmesiz tek Vergi ekranı
  Kâr & ödemeler'in son satırı oldu (kendi grubu geri gelmedi). Başlık satırı yalnız grubu açıp kapatır,
  kendisi bir ekran açmaz; etkin sayfanın grubu kendiliğinden açık (`activeGroupOf`; alt ekran ve sekme de: Aylık
  harcamalar ve Maaşlar Alış & gider'i açar), başka bölüme gidince önceki grup açık kalır (`keepGroupOpen`). Grup
  içinde aynı anda **tek alt öğe** yanar: adresle eşleşenlerden en uzun `href` (`activeChildOf`; Nakit planı'nda
  Ödemeler, Fiyatlar'da Ürünler yanmaz). Etkin satır kenar çubuğunun kaydırma kutusunun içine getirilir (`revealDelta`).
  Bir grup iki ile beş alt sayfa tutar; yeni ekran uygun başlığın altına girer, sık açılmıyorsa yeni üst düzey öğe
  açılmaz. Personelin ağacı: Bugün · Karaoke · Kasa raporu · Kontrol listeleri · Reçete defteri · Stok
  (Stok sayımı, Zayi & ikram) · Hatırlatıcılarım · Yardım; tek alt sayfası kalan grup o sayfanın bağlantısına döner
  (`navTreeFor`: personelde Menü → Reçete defteri), alt sayfası kalmayan başlık hiç çizilmez. Komut paleti
  (`NAV_GROUPS` + `NAV_FOOTER`) aynı başlıklarla aynı sırada; kare adresli kayıtlar ("Kâr / zarar", "SGK oranı", "KDV ve
  komisyon oranları", "KDV tahmini", "Geçici vergi", "İşlem geçmişi", "Yedek" …) var olan bir çapaya iner, eski adlar `keywords`'te
  (kas hafızası aramayla bulur); aksanlı sorgu ("kâr") aksanlı başlığı öne alır.
- **Bir ekran bir ad:** kenar çubuğu = H1 = ⌘K; sekme ve telefon üst çubuğu yalnız kısaltabilir ("Ürünler & kârlılık" →
  "Ürünler"). Grubun giriş ekranı ağaçta ve sekmede "Özet" olabilir, H1'i grubun adıdır.
  `metadata.title` H1'le aynı. `tests/sayfa-basligi.test.ts` tutar.
- **Bağlam satırı** (H1'in üstündeki küçük satır): elle yazılmaz, ağaçtan türer (`groupLabelOf(path, role)`: bu adresi
  açan grubun adı); üst düzey ekranda ve grubun adını taşıyan giriş ekranında çizilmez, telefonda hiç yok (üst çubuk
  adı yazıyor). Başlıklarda ve ⌘K'da eski hesap tablosunun sayfa adı yok; menüdeki ekranların listesi Yardım'ın "Ekranlar" kartında.
  `tests/kenar-cubugu.test.ts` iki ağacı, tek tıkla açılan ekranları, `src/app/panel` altındaki her ekranın menüden
  açıldığını ve paletin her ekranının rolünün ağacında da olduğunu sabitler.
  Bölüm sekmeleri (`SECTION_TABS`, sayfa başında): Giderler & maaşlar → Sabit giderler, Aylık harcamalar, Maaşlar, Belgeler, Avanslar
  (Sabit giderler dışındakilerin menüde ayrı öğesi yok; Belgeler ve Avanslar docs/PERSONEL-BELGE.md); Ödeme → Ödemeler, Nakit planı;
  Raporlar → Şubeler, İşçilik, Kaçak, Kayıp önleme (ağaçtan, kısaltılmış adla); Stok → Sayım, Zayi & ikram, Tutarlılık: kenar çubuğunun Stok grubundan türer
  (aynı sıra, aynı roller; denetim E-56), üç sayfada da çizilir, personel Sayım ve Zayi & ikram'ı görür (`sectionTabsFor`,
  tek sekme kalırsa çubuk çizilmez; sayfa yüklenirken iki rolün ortak sekmeleri, yükleme başlığı yüklenen başlıkla aynı
  boyda: açıklama ve ay seçicinin yeri iskeletle tutulur, sekme satırı içerik gelince kaymaz; Zayi & ikram, Tahmini stok ve Kaçak raporu
  yüklenirken sekme yerine aynı boyda gri hap çizer, `SectionTabsSkeleton`: üç ekran Kenya şubesinde de açık, tipsiz
  sekmeler orada bir an kapalı ekranları gösteriyordu). Kaldırılan ekranların eski adresleri
  (`/panel/hizli-sayim/**`, `/panel/mal-siparisi/**`) Stok sayımı'na yönlenir (`src/lib/roles.ts` › `retiredRedirect`,
  proxy); eski Vergi bölümünün alt sayfaları (`/panel/vergi/gelir-gider`, `/demirbas`, `/kurallar` ve altları; bölüm
  27 Kasım 2026'da kalktı) sade Vergi ekranına (`/panel/vergi`) gider, 404 vermez. Kontrol listeleri bölüm
  sekmesi yerine kendi sekmelerini taşır (`SegmentedLinks`: Bugün · Geçmiş · Listeler, yalnız yönetici). Personel
  yalnız kendi ekranlarını görür
  (`src/lib/roles.ts` STAFF_PATHS); ağacının ilk öğesi Bugün, girişte o açılır.

## 4. Bileşenler

Sayfalar önce `src/components/ui/*` ve `src/components/panel/*`'ı kullanır (bunlar AkmanOS'un görünümünü taşır);
özel bir AkmanOS bileşeni gerekiyorsa doğrudan `@/components/akmanos/<ad>`'dan alınır.

| Bileşen | AkmanOS kaynağı | Kullanım |
|---------|-----------------|----------|
| `PageHeader({ title, description, path, role, more, meta, actions, tabs })` | — | Her sayfanın başı. Bağlam satırı `path` ve `role`'den (ağaç); açıklama tek cümle, "ne yaparsınız", ≤ 100 harf; eski uzun metin `more` ile ⓘ "Nasıl çalışır?" içinde (yalnız yönetici ekranında); `meta` açıklamanın altında tek satır (satış kaynağı: `SalesSourceLine`, `src/lib/sales-source.ts`). |
| `SectionTabs({ section, current })`, `Segmented`, `SegmentedLinks` | sidebar vurgusu | Gri hap iz (`bg-sunken p-1`), beyaz hap seçili parça yaylı kayar (`layoutId`). Telefonda sığmayan parçalar alt satıra iner (iz `rounded-[26px]`), yatay kaydırma yok. Rolü radio / bağlantı olmayan seçici (asistanın "Panel asistanı / Sesli asistan" sekmeleri: `tablist` / `tab` / `aria-selected`) aynı görünümü `segmentedTrack`, `segmentedItem` ve `SegmentedHighlight` ile alır. |
| `Card`, `CardHeader({ icon, title, description, meta, actions })`, `CardContent`, `CardFooter`, `Well` | chart-card / list-table başlığı | `rounded-card bg-panel` (sayfada beyaz, gölgesiz); başlıkta gri ikon dairesi; `Well` kartın içinde gri kuyu. |
| `Stat({ icon, label, value, sub, tone, info, badge, children })`, `GrowthPill` | statistic-cards, growth-badge | `rounded-card bg-panel p-4 sm:p-5`, gri ikon dairesi, 26px rakam, yeşil/kırmızı hap rozet; `accent` gece rengi öne çıkan kart (ikon turuncu dairede). |
| `StatBreakdown({ title, description, groups, total, empty, children })` (`ui/stat-breakdown.tsx`) | — | Stat kartını görünümünü değiştirmeden tıklanır yapar (sağ üstte "Döküm ›"); dokununca o rakamın dökümü `Dialog`'da açılır (satırlar büyükten küçüğe, pay %, toplam satırı; kafe dışı ayrı grup). Faturalar, Tedarikçiler, Aylık harcamalar ve Gelir-gider kartlarında; veri sunucuda `src/lib/breakdown.ts` ile hazırlanır. |
| `TableWrap`, `Table`, `TH`, `TR`, `TD`, `TFootRow`, `SortButton` | user-list-table / product-list-table | 13px orta kalın gri başlık, ⇅ sıralama, ince satır çizgisi, üzerine gelince soluk gri satır. Telefonda (sm altı) iç hücreler 8 px, ilk ve son hücre 12 px; başlık satır kırabilir. Yapışkan ilk sütun telefonda kırılır (`sm:whitespace-nowrap`). |
| `useWizard`, `WizardLayout`, `WizardPanel`, `WizardSummary`, `isNextSubmit` (`ui/wizard.tsx`) | kit › Wizard | Çok adımlı oluşturma pencereleri (Kullanıcı ekle, Yeni ürün, Yeni tedarikçi): üstte numaralı adım şeridi (geçilen turuncu onaylı, etkin koyu; dörtten çok adımda telefonda yalnız etkin adımın adı), yanda canlı Özet ve "Zorunlu alanlar x/y" (telefonda formun altında katlı). Adımlar tek formdur: gizli adımın alanları yerinde kalır. Altbilgide "İleri" formun varsayılan düğmesi (`value="next"`, Enter bir sonraki adıma geçer), bitirme düğmesi her adımda; eksik alan `reveal` ile kendi adımında odaklanır. Adım değiştikten sonra 400 ms içinde gelen bitirme yok sayılır (`settling`: sondan bir önceki adımda "İleri" kalkınca telefonda altbilgi yeniden dizilir, çift dokunuşun ikincisi bitirmeye düşmesin); basılı tutulan Enter'in tekrarı formu göndermez. Görünür olan adım hafifçe belirir (`wizard-step-in`, hareket azaltılmışsa yok). Düzenleme pencereleri sihirbaz değildir (tek sayfa). |
| `Pagination`, `usePaged` | list-table/pagination | "Sayfa 1 / 6", hap sayfa düğmeleri (36px, dokunmatikte 44px), koyu etkin sayfa. |
| `IconButton({ label, tone })` | list-table/icon-action-button | Satır eylemleri: göz, kalem, kırmızı çöp. |
| `Badge({ tone, dot })`, `StatusBadge` | hap rozetler | 11px; yeşil / kehribar / kırmızı / gri / mor (AsilPOS çevrim içi) yumuşak zemin, `dot` ile renkli nokta. |
| `IconTile`, `Avatar`, `toneFor` | avatar karoları | %15 renkli zemin; ton sırası 0 yeşil · 1 turuncu · 2 mavi · 3 kırmızı · 4 mor · 5 gök. |
| `ActivityList`, `ActivityItem({ icon, tone, title, description, aside, href, dot })` | recent-activity | iOS doygun ikon kuyuları, mavi okunmamış noktası. |
| `TASK_STYLE`, `TASK_BAR` (`src/app/panel/task-style.tsx`) | — | İş listelerinin durum görünümü (Tamam, Yapılacak, Sorun var, Sonra: ikon, kuyu rengi, rozet, özet şeridi). Genel bakış'ın "Bu ayın işleri" ve Bugün'ün "Yapılacaklar" kartı ortak kullanır; sunucu ve istemci bileşenleri içe aktarır. |
| `Gauge({ value, target, label, display, tone })` | gauge | Turuncudan yumuşak turuncuya çubuklar (uyarıda kehribar, kötüde kırmızı), açılışta dolar; boş çubuklar saydam iz (`--gauge-track`), hedef mürekkep işaret (`--viz-target`). |
| `SegmentStrip({ segments })` | system-status-page | 12 aylık kâr/zarar şeridi. |
| Isı haritası (`karaoke/doluluk/heatmap.tsx`) | — | Tek renk (mürekkep) beş basamak: `ink/[.06]`, `/20`, `/40`, `/65`, `/90` (son ikisinde beyaz yazı); kapalı saat beyaz zeminde 45° tarama, oda saatleri dışında dolu hücrede nokta. Renk tek başına anlam taşımaz: rakam hücrede (boş hücre yazısız; sütun çoksa xl altında gizli), her hücre düğme, seçilenin ayrıntısı altta (`aria-live`; telefonda alt menünün üstünde asılı). Telefonda satırlar saat, sütunlar gün (yatay kaydırma yok). |
| `EmptyState({ title, description, action, icon })` | empty-state | Süzülen kayıt kartı yığını. |
| `Dialog` | — | `rounded-modal` (22px), `shadow-float`, perde `rgb(22 20 31 / .4)`, yuvarlak kapat düğmesi. Telefonda (sm altı) alttan açılan sayfa: tutamaçtan aşağı çekince kapanır, altbilgi düğmeleri 48px ve satırı eşit paylaşır; `footerStartOnPhone="body"` ikincil eylemleri (Sil, Durdur) formun sonuna alır. Dokunmatikte alan kendiliğinden odaklanmaz (`data-autofocus="always"` hariç). |
| `Fab` (`ui/fab.tsx`) | — | Telefon ve tabletin yüzen ekleme düğmesi: alt menünün üstünde, aşağı kaydırırken ve klavye açıkken gizlenir. |
| `FloatingBar` | — | Kaydedilmemiş değişiklik çubuğu; açıkken sayfanın sonuna çubuk kadar boşluk eklenir. |
| `@/components/akmanos/range-slider` | range-slider | Senaryo ve fiyat simülatöründe kaydırıcılar. |
| `FaqChat({ items, value, onValueChange, anchors })` (`ui/faq-chat.tsx`) | rare-ui faq (uyarlama) | Yardım'ın "Nasıl yapılır?" listesi (yönetici ve personel): soru solda beyaz balon (başında tek renk konu ikonu), açılınca siyah; cevap sağda `bg-accent-soft` (soluk turuncu) balonda AsilPOS karosuyla, bağlantılar balonun içinde. Kapalı cevap DOM'da yok, her soru sunucu HTML'inde; soru kimliği çapa (`/panel/yardim#claude`). ↑ ↓ Home End sorular arasında; `useCalmMotion`. |
| `NotificationBell({ count, badgeClassName })` (`ui/notification-bell.tsx`) | rare-ui notification-bell (uyarlama) | Kenar çubuğu ve üst çubuktaki zilin tetiği (`notifications.tsx`): lucide zil çizimi, okunmamış sayısı sayfa açıkken artınca tepesinden sallanır, dili gecikmeyle izler; rozet panelin siyah rozeti, rakamı kayan sayaçla döner, 9'dan fazlası "9+". İlk okuma (`count` null → sayı) çaldırmaz. Etiket "Bildirimler, N okunmamış"; `useCalmMotion`. |
| `ToastIcon`, `TOAST_ICONS` (`ui/toast-icon.tsx`) | rare-ui toast (uyarlama) | Bildirim kartının (sonner) 36 px yuvarlak ikon karosu; `TopLayerToaster` sonner'ın `icons`'ıyla verir, `toast.*` çağıranlar değişmedi. Karo rengi `TONE_TILE` (bilgi nötr), işaret kart oturunca çizilir; "yükleniyor"dan sonuca geçişte bir kez kabarır. Kart 28 px köşe (karoyla eş merkezli), `--shadow-lift`, eylem düğmesi gri hap (dokunmatikte 44 px), kapat farede üstüne gelince görünür (globals.css › "Bildirim kartı"); hareket azaltmada duruk. |
| `PasswordInput({ value, visible, onVisibleChange, toggle, strength, plain, after })` (`ui/password-input.tsx`), `FloatingPasswordField` (`giris/auth-ui.tsx`) | rare-ui password-input (uyarlama) | Paneldeki her parola alanı (giriş, Claude bağlantı onayı, davet / sıfırlama, Hesabım, kullanıcı ekle / düzenle, parola onay penceresi). Gizliyken karakterler DOM'a hiç yazılmaz (alan React'e `value` olarak verilmez, `value` özniteliği de yok); göster / gizle anında noktalar harfe dönüşür, göz kapağı açılır. "Parolayı göster" / "Parolayı gizle", 44 px. Parola gücü yalnız yeni parola alanında: "Parola gücü" Zayıf / Orta / İyi / Güçlü (`passwordProblem` ile uyumlu). |
| `@/components/akmanos/bouncy-accordion` | bouncy-accordion | Şu an kullanılmıyor (Yardım'ın SSS'i 24 Kas 2026'dan beri `FaqChat`). |
| `@/components/akmanos/bounce-sidebar` (`BounceSidebarNav`) | bounce-sidebar | Uzun ayar sayfalarında bölüm gezinmesi. |
| `@/components/akmanos/streak` | streak | Şu an kullanılmıyor (sayım yapılan aylar için ayrılmış desen). |
| `@/components/akmanos/capacity-allocation-card`, `agent-limits-card` | bölümlü kullanım çubuğu | Gider dağılımı gibi parçalı toplamlar için desen. |
| `charts.tsx` | — | Recharts; serileri `SERIES[i]` ile, grafikler `Well` içinde. Izgara noktalı (`DOTTED_GRID`); yatay çubuk soluk rayda, ucu yuvarlak, soldan sağa koyulaşan turuncu (ızgara ve eksen çizgisi yok); fiyat çizgisinin altında saydama inen alan; ipucu (`TipBox`) Arc'ınkiyle aynı kart. |
| `YearLineChart`, `DailyRevenueBars`, `MoneySparkline` (`panel/arc-charts.tsx`) | [Arc UI](https://uiarc.dev) ücretsiz `line-chart`, `bar-chart`, `sparkline` (`src/components/arc/`, README) | Genel bakış'ın yıllık gelir-gider çizgisi ve ayın günlük ciro çubukları (ortalama çizgisi, kasa raporlarından), Bugün'ün şube kartında son sekiz gün. İstemci sarmalayıcısı biçimleyiciyi (`tl`) ve renkleri taşır; sunucu yalnız düz veri verir. Arc belirteçleri yalnız `.arc` kabında (`arc/foundation.css`; renkleri panelin belirteçlerine bağlı: kart, ızgara, `--viz-1..4`, koyu temada kendiliğinden; panel düzeni içe aktarır); seriler turuncu ciro, mürekkep gider, yeşil kâr, çubuklar turuncu. Panelin dokunuşları: noktalı ızgara, çizgi ve kıvrım çizgisinin altında seriden saydama inen alan, çizim bitince ciro çizgisinin son noktasında nokta, çubuklarda tepeye doğru koyulaşan turuncu ve yuvarlak tepe. Dokunmatikte seri düğmeleri 44 px. CSS modülleri Tailwind yükleyicisinden geçmez (`next.config.ts`). |
| `Notice({ tone, title, text, children, tech, action, risk, size, live, defaultOpen })`, `NoticeGroup`, `NoticeLink`, `foldPlan`, `TONE_ICON`, `TONE_LABEL`, `TONE_TILE` (`ui/notice.tsx`) | — | Panelin **tek uyarı bileşeni** (ayrıntı aşağıda). Dört ton (bad · warn · neutral · good), üç boy (md sayfa, sm kart ve pencere içi, line kutusuz satır), başlık + isteğe bağlı ikinci satır + kapalı "Ayrıntı" + tek eylem. Sunucu bileşeni, `<details>` ile JavaScript'siz açılır. Zil, "Dikkat edilmesi gerekenler" kartı ve iş listeleri ikon ve kuyuyu `TONE_ICON` / `TONE_TILE`'dan alır. |

### Uyarılar (`Notice`)

Elle renkli kutu, elle uyarı ikonu ve elle `role="alert|status|note"` yazılmaz; uyarı `Notice`'tir
(`tests/uyari-goc.test.ts` bekçisi; izinli istisnalar orada: rozet, hap, form içi onay bloğu, başlık ikonu). Alanın
kendi hata satırı (`Field`), rozetler, toast'lar, `ErrorView` ve `ConfirmDialog` bileşenin dışındadır.

**Ton seçme kuralı** (yukarıdan aşağı, ilk "evet" kazanır):

| Soru | Ton | `risk` | Eylem |
|---|---|---|---|
| İşlem yapılamadı, kaydedilmedi, okunamadı | `bad` (kullanıcının eylemine cevapsa `live="assertive"`) | – | yeniden dene / düzelt |
| Para, yasal son gün ya da barın işleyişi **şimdi** bozuk (gecikmiş ödeme, kasa eksiği, sipariş gelmiyor, onaylanamaz istek) | `bad` | varsa yaz | varsa |
| Ay sonu rakamını bozan eksik veri, çift sayılma riski, geri alınamaz işlemden önceki dikkat, onay bekleyen istek, oran farkı | `warn` | para / hukuk / veri sonucu varsa **zorunlu** | **zorunlu**: `action` ya da `text`'te ne yapılacağı |
| Durum, kurulum, bağlantı, kaynak, tahmin kalitesi, nasıl çalışır | `neutral` | – | isteğe bağlı |
| Tutarlı, tamam, kaydedildi | `good` | – | – |

- **Kompakt hâl parayı, son günü, kaybı asla gizlemez**: tutar, gün ve sonuç başlıkta (≤ 10 sözcük, sonda nokta yok);
  ikinci satır (`text`, ≤ 18 sözcük) ne yapılacağı; "Ayrıntı"ya yalnız neden, varsayım, liste.
- `risk` (para · hukuk · veri · bar) taşıyan `warn` ve her `bad` **hiç katlanmaz**; aynı yerdeki birden çok uyarı
  `NoticeGroup`'ta, ötekilerden ilk ikisi görünür, kalanı "+{n} uyarı daha" (`foldPlan`).
- `<details>` kapalı başlar; açık başlar yalnız satır başına eylemi olan liste ve kullanıcının eylemine cevap veren
  hata dökümü (`defaultOpen`).
- Rol: `live` yoksa `note`, `polite` → `status`, `assertive` → `alert`; `live` yalnız istemcide sonradan beliren
  uyarıya, sayfayla sunucudan gelene hiç verilmez. Ayrıntısı olan canlı uyarıda rol kökten başlık + ikinci satır
  sarmalayıcısına iner: "Ayrıntı" ve eylem canlı bölgenin dışında (canlı bölge atomiktir; açıp kapamak bütün uyarıyı
  yeniden okuturdu). Her tonun kendi ikon şekli ve başlığın başında ekran okuyucu öneki ("Önemli: ", "Dikkat: ",
  "Bilgi: ", "Tamam: ") var.
- Yerleşim: eylem başlığın sağında, sığmazsa ikon hizasına iner; başlık ve eylem satırda dikeyde ortalı. Telefonda
  eylem ve "Ayrıntı" birlikteyse ikisi aynı (ikinci) satırda: solda "Ayrıntı ⌄", sağda eylem; açılınca gövde tam
  genişlikte, eylem onun altına iner, özet yerinde kalır. Eylemin görünmez dokunma kenarı komşu özetinkinin üstündedir.
  `NoticeLink` satır yüksekliğinde (20 px) + 12 px kenar = 44 px; "Teknik ayrıntı" özeti 16 + 2 × 14 = 44 px ve
  metni `text-ink-soft` (12 px'te `text-ink-mute` nötr kutunun panel zemininde 4,4:1).
- Köşe: md ve sm kutu kartın belirtecindedir (`rounded-card`, 18 px), bu yüzden tek satırlık sm (36 px) tam hap, md
  (40 px) hapa yakın görünür; bu bilinçli bir seçimdir, tonlu zemin, ikon ve geniş kutu onu düğmeden ve rozetten
  ayırır (geri dönmek isteyen için değişiklik `notice.tsx`'te iki yerdedir: kök ve katlanır özet, ikisi birlikte).
- Geliştirici dili (anahtar adı, Vercel, komut, `docs/…` yolu) yalnız `tech`'te ("Teknik ayrıntı (geliştirici
  için)", Ayrıntı'nın içinde kapalı); personelin açtığı ekranda `tech` hiç verilmez, yönetici talimatı yerine "sorun
  sürerse yöneticiye haber verin". Turuncu yalnız uyarıdır: iş listelerinin "Yapılacak" durumu gri.

## 5. Sadeleştirme ilkeleri

1. **Her şey kalır, gürültü gider.** Her alan, hesap ve eylem yerinde kalır; tekrar eden açıklamalar
   `InfoTip`'e, nadir ayrıntı sekmeye ya da `<details>`'e.
2. **Bir ekranda bir soru**: en üstte o ekranın asıl cevabı.
3. **Teknik terim: önce sade Türkçe, çevrilemeyen sözcük `Terim`le.** Ekranda iç ad ya da muhasebe/yazılım sözcüğü kullanılmaz
   (iç değer, API ve kasa sözleşmesi değişmez; yalnız görünen metin). Sade karşılığı bulunamayan ya da kısa kalması gereken
   sözcük `<Terim ad="…">` (`src/components/ui/terim.tsx`) ile kesik alt çizgili yazılır; açıklaması `src/lib/terimler.ts`'de
   (tek kaynak, 1–2 cümle) durur, masaüstünde üzerine gelince, telefonda dokununca, klavyeyle odaklanınca açılır, Esc kapatır.
   Etiketin, düğmenin ve bağlantının içine konmaz; bir ekranda ilk geçişi işaretlenir. Genel bilgi notu için `InfoTip`.
4. **Liste = AkmanOS tablosu**: başlıkta ikon + ad + sayaç, sağda küçük düğmeler, tek satır arama/filtre, satır sonu
   ikon eylemleri, sayfalama, boş durum.
5. **Hareket ölçülü**: yaylı vurgu, açılış dolması, sırayla belirme; `prefers-reduced-motion`'a uyulur.
6. **Erişilebilirlik**: ikon düğmelerinde `label`, alanlarda etiket, görünür odak (`ring-ink/30`).

## 6. Telefon desenleri

- **Dokunma alanı en az 44px** (`pointer-coarse:`): `Button`, `IconButton`, `Input`/`Select`, `SearchField`,
  `FilterChip`, `MonthPicker`, açılır `Notice` özeti, `InfoTip` (görünmez kenarla) bunu kendisi verir; sayfalar
  `pointer-coarse:h-10`/`size-10` geçmez. Satır onay kutusu 44 px'lik `<label>` içinde; metin içi bağlantı (satır içi)
  bu kuralın dışında.
- **Listeler:** sm (ya da tablo genişse md/lg) altında tablo yerine kart; kart her değeri tablo kadar gösterir.
  Sayfa değişince liste başı ekrana gelir (`Pagination`, `[data-page-top]`). Çizgiyle ayrılan satırlar köşesizdir
  (yuvarlak satırın alt çizgisi uçta kıvrılır); satırın oku tutarın yanında durur, kendi satırını açmaz. Yüzen
  düğmenin payı kartın içinde boşluk değil, kartın altında boşluktur. Uzun liste kutuları telefonda ilk birkaç
  satırı gösterir, gerisi "Tümünü göster" ile açılır.
- **Özet kutuları:** iki sütunlu ızgarada tek kalan son kutu tam genişlik olur.
- **Süzgeçler:** arama + "Süzgeç" düğmesi + etkin süzgeç çipleri; seçimler alttan açılan sayfada (Ürünler,
  Hammaddeler: `urunler/filter-sheet.tsx`; Faturalar, Satışlar, Gelir-gider: `ui/mobile-filters.tsx`).
- **Gelir-gider** telefonda tek ay görünümü (ay seçici yapışkan), hücre düzenleme alttan açılan sayfada.
- İstisna: Gelir-gider yıl şeridinin telefondaki ay düğmeleri 53 px yüksek ve 375 px'te 24 px'ten geniş; 360 px'te
  23, 320 px'te 19,67 px kalır, oralarda eşdeğeri aynı sayfadaki 44 px'lik yapışkan ay seçicisidir (WCAG 2.5.8'in
  eşdeğer denetim istisnası).
- Yazı alanları telefonda en az 16px (iOS yakınlaştırmasın); eksi değer girilebilecek alanlarda `inputMode="text"`
  (iOS ondalık klavyesinde eksi yok), gün sayısı gibi tam sayılarda `inputMode="numeric"`.
- Masaüstü yardım metni ("tıklayın", "Enter kaydeder") telefonda dokunmaya göre yazılır.
- **Uyarı bütçesi** (390×844): sayfanın asıl cevabından önce katlanabilir uyarı (`bad` ve `risk` taşıyanlar hariç)
  + iş listesi + ipucu toplamı ≤ 90 px (Genel bakış ≤ 300, Bugün ≤ 340); 1440×900'de ≤ 60 px. Katlanamayan uyarılar
  bütçeye girmez ama her biri Ayrıntı kapalıyken ≤ 60 px. Eylem başlığın yanına sığmazsa ikon hizasına iner; kutu
  iki satırı geçmez. Ölçü `[data-notice]` / `[data-risk]` öznitelikleriyle (docs/planlar/ux-sade.md §13).
- **Yüzen öğe içerik örtmez**: sesli uyarıların kilidi sayfanın içinde (`#ses-yuvasi`, `Notice` "Sesli uyarılar
  kapalı" + "Sesi aç"). Ses ilk dokunuşta açılır ama satır o anda kalkmaz: sayfa değişene kadar aynı yükseklikte
  "Sesli uyarılar açık" olarak kalır (`soundRow`, `src/lib/live-poll.ts`), içerik dokunuşun altında kaymaz. İş
  listelerinde telefonda sıradaki iş tam kart, ötekiler "Diğer {n} iş" arkasında (sıradaki iş yoksa hepsi tek satır,
  düğme yok); Bugün'de "Sonra (n)", "Tamamlananlar (n)" ve "Ayın işleri" bağlantısı en altta yan yana tek satır.

### Telefonda uygulama hissi (kontrol listesi)

- Görünüm: `viewport-fit=cover`, `interactive-widget=resizes-content` (`src/app/layout.tsx`); yakınlaştırma asla
  kapatılmaz (`user-scalable=no`, `maximum-scale` yok).
- Dokunma vurgusu yok (`-webkit-tap-highlight-color: transparent`); basılan düğme hafifçe küçülür (`active:scale-[0.98]`).
- Kontrollerde `touch-action: manipulation`: dokunuşa beklemeden tepki.
- Düğme, sekme, anahtar, seçenek, menü öğesi ve açılır başlığın yazısı seçilmez, uzun basınca balon açılmaz
  (`globals.css`); içerik (IBAN, fatura no, tutar) seçilebilir kalır, `body`'ye asla.
- `text-size-adjust: 100%`: iOS yan çevrilince yazıyı büyütmez.
- Kabuk ve pencere yükseklikleri `dvh`; `100vh` / `h-screen` yok.
- Güvenli alan payı (`env(safe-area-inset-*)`): alt menü, üst çubuk, çekmece, alttan açılan pencere, bildirim, yüzen
  çubuk.
- Pencere, zil, ⌘K, çekmece ve pencere içindeki kayan listeler `overscroll-contain`; tarayıcı sekmesinde sayfanın dikey
  yenilemesi kalır (kökte `overscroll-behavior-x: none`). Ana ekrandan açıkken sayfa hiç esnemez
  (`@media (display-mode: standalone)`), yenilemeyi panelin kendi aşağı çekişi yapar (aşağıda).
- Üzerine gelme yalnız `(hover: hover)` ile: Tailwind'in `hover:` öneki zaten öyle; elle yazılan `:hover` (ör.
  `has-[…:hover]`) `[@media(hover:hover)]:` ile sarılır.
- Sayı alanlarında `inputMode` (yukarıdaki kural); dokunmatikte yazı alanı en az 16px.
- **Uzun formda her tuş yalnız yazılan satırı çizer** (Stok sayımı, ~72 kalem; denetim E-21): satır `memo`'lu ve
  yalnız kendi değerini alır (`CountRow`), işleyiciler sabittir (`useCallback`, işlevsel `setState`); sayaçlar,
  toplamlar ve FIFO payı `useDeferredValue` ile tuşlar arasında boşta güncellenir, döküm yalnız penceresi açılınca
  kurulur (`StatBreakdown`'a işlev olarak). Ekranda olmayan sayaç ve tutar kaymaz; telefonda gizli kalacak parça
  (masaüstü kaydetme kapsülü, "Tümü / Sayılmayanlar" seçicisi) hiç kurulmaz. Kaydetme ve taslak ertelenmiş değeri
  değil, güncel değeri kullanır. Ölçü (27 Eki 2026, üretim derlemesi, 390 px, 4× yavaş işlemci, Playwright Event
  Timing, aynı makinede önce / sonra): tuş olayının ortancası yönetici 144-264 → 72-136 ms, personel 128-184 → 64-80
  ms; odaklandıktan sonraki ilk tuş 352-680 → 120-224 ms. Kalan süre çoğunlukla tarayıcının boyamasıdır.
- Açık tema: `themeColor` beyaz, `:root { color-scheme: light }`. Koyu tema (Ayarlar › Görünüm, profil menüsü):
  [KOYU-TEMA.md](KOYU-TEMA.md); `colorScheme: "light dark"`, betik koyuda çubuğu `#050302` yapar.
- **Son kontrol gerçek telefonda** (iPhone Safari, Android Chrome): yazı büyütme, uzun basma, kopyalama ve klavye
  tarayıcının telefon görünümünde denenemez.

### Ana ekrandan açılış (uygulama kipi)

Panel telefonun ya da bilgisayarın ana ekranına eklenince kendi penceresinde açılır (tarayıcı çubuğu yok):

- **Bildirim** (`src/app/manifest.ts`): `display: standalone`, AsilPOS ikonları, günün ekranlarına kısayollar;
  `launch_handler: navigate-existing` (ikinci açılışta açık pencere öne gelir), `prefer_related_applications: false`.
  Hizmet çalışanı (`public/sw.js`) yalnız bildirim içindir (kapsamı `/panel/`); çevrimdışı önbellek yok, panel her
  açılışta güncel veriyi sunucudan alır. Tek istisna mağazanın okutma sayfasıdır: bağlantı yokken verisiz kabuğuyla açılır
  (`public/okutma-sw.js`; [MAGAZA-STOK.md](MAGAZA-STOK.md) §10 › Bağlantı yokken açılış).
- **Açılış ekranı** (iPhone / iPad): iOS manifestten açılış ekranı çizmez, her ekran boyuna hazır görüntü ister.
  `src/lib/app-splash.ts` 18 ekranı (iPhone SE'den 17 Pro Max'e, iPad mini'den 12.9" iPad Pro'ya) ve görüntüleri
  (`public/splash/`, sis zemini ortasında AsilPOS karosu, paletli PNG, tanesi ~8 KB) panelin düzeninde
  `appleWebApp.startupImage` olarak verir. Next alt düzende `appleWebApp`'i bütün değiştirir: kökteki ayarlar
  panelde tekrar yazılıdır. Yeni bir iPhone boyu çıkınca listeye satır, klasöre görüntü eklenir
  (`tests/uygulama-modu.test.ts` dosyaları ve boylarını denetler).
- **Kabuk** (`AppMode`, `src/components/panel/app-mode.tsx`, iki rol): tarayıcının yükleme isteğini
  (`beforeinstallprompt`) sayfa açılır açılmaz yakalar (`src/lib/app-mode.ts`); ana ekrandan açıkken ve dokunmatikte
  sayfanın başında aşağı çekip bırakmak `router.refresh()` yapar (sayfa yeniden yüklenmez, yazılanlar kaybolmaz; 64 px
  eşik, eşikte kısa titreşim). Pencere, çekmece, palet açıkken, yazı alanında ya da kendi içinde kaymış alanda çekiş
  onlarındır; bir alanı dışarıda tutmak için `data-no-pull`. Gösterge yalnız simgedir (`aria-hidden`, yeni metin yok,
  K19); tarayıcı sekmesinde kabuk hiçbir şey çizmez.
- **Hesap › Telefona uygulama olarak ekle** (`hesap/install-app.tsx`, yalnız yönetici): Chrome ve Edge'de tek
  dokunuşla "Uygulamayı yükle", iPhone / iPad Safari'de Paylaş › Ana Ekrana Ekle adımları, ötekilerde tarayıcı menüsü;
  ana ekrandan açıksa yalnız "Bu cihazda uygulama olarak açık" rozeti.

## 7. Kodlama kuralları (Next.js 16)

- `cacheComponents` açık: veritabanı, çerez ya da `searchParams` okuyan her şey `<Suspense>` içinde; sayfa bileşeni
  senkron, içerik `async function …Content()` içinde.
- `PageProps<"/panel/...">` ve `LayoutProps` tipleri (`npx next typegen`).
- Sunucu eylemleri (`src/server/actions/*`) ve hesaplama motoru (`src/lib/calc/*`) görünüm işinde değişmez.
- `src/components/akmanos/**` ESLint dışında (olduğu gibi alınmış kaynak); TypeScript denetiminden geçer.

## 8. Tasarım denemesi: Design Lab becerisi

Yeni bir ekran ya da bileşen tasarlarken veya mevcut olanı yeniden düşünürken Claude Code'da `/design-lab [hedef]`
çalıştırılır (`.claude/skills/design-lab/`, kaynak [0xdesign/design-plugin](https://github.com/0xdesign/design-plugin),
MIT). Beceri kısa bir görüşme yapar, bu belgedeki dili ve `globals.css` belirteçlerini kullanarak beş farklı varyant
üretir, `http://localhost:3000/design-lab` adresinde yan yana gösterir; sayfadaki geri bildirim katmanıyla öğelere
yorum bırakılır, beğenilen yönler birleştirilip yinelenir.

- Geçici dosyalar `src/app/design-lab/`, `src/app/design-preview/` ve `.claude-design/` altında; hepsi `.gitignore`'da,
  depoya ve yayına girmez. Bu rotalar `src/proxy.ts` eşleşmesinin dışında (girişsiz açılır), bu yüzden yalnızca
  örnek veri kullanılır: veritabanı, sunucu eylemi, gerçek ciro ya da kişi verisi yok.
- Bitince geçici dosyalar silinir, uygulama planı `docs/planlar/<hedef>-tasarim-plani.md` olarak yazılır, kalıcı
  kararlar onayla bu belgeye eklenir. Yarıda kalırsa `/design-lab-cleanup`.
