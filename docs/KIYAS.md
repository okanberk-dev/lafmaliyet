# Kıyas

"Dün ne kadar sattık, geçen haftaya, geçen aya göre nasıl?" sorusunun cevabı: son kapanmış iş gününün cirosu ve önceki
gün, geçen hafta aynı gün, geçen ay aynı tarih ile kıyası; altında dönem kıyasları. Her kıyas: tutar, ₺ fark ve yüzde
hapı ("↑ +%12,4" / "↓ %8,1" / "→ %0,0"); fiş (adisyon) sayısı ve ortalama fiş, veri varsa.

**Kıyas kartı panelin hiçbir ekranında çizilmez.** Genel bakış'taki ve Bugün'deki kart sahibin isteğiyle kaldırıldı (22
Kasım 2026): kıyaslar AsilPOS'un patron panelindedir. Hesap duruyor; bugün nerede kullanıldığı aşağıda **Hesap nerede
kullanılır**'da. Bu belgede "kart" denen yerler hesabın sonucunun nasıl yazıldığını anlatır.

Dosyalar: `src/lib/kiyas.ts` (saf hesap), `src/lib/kiyas-metin.ts` (cümleler, Türkçe ve İngilizce),
`src/server/data/kiyas.ts` (yükleyici), `src/app/panel/kiyas-card.tsx` (kart; yalnız testlerde çizilir). Test:
`tests/kiyas.test.ts` (hesap ve kartın sunucuda çizilen metni).

## Kural

- **Ciro** ay rakamınınki (`src/lib/cash-revenue.ts` `dayRevenue`): KDV dahil, ödenmez / ikram hariç; TL, kuruşa
  yuvarlanır. Bir günün rakamı Genel bakış'ın günlük ciro kartındakiyle aynıdır (test denetler).
- **"Veri yok" asla sıfır değildir.** Gün sonu gelmeyen gün kıyasa girmez, toplamda 0 ₺ sayılmaz, kartta "0 ₺" yazılmaz.
- **"Satış yok" da sıfır gibi yazılmaz.** Kart satışsız tarafın yerine "satış yok" yazar ve bunu doğru güne bağlar.
- **Benzerle benzer.** Yüzde ve ₺ fark şube şube, gün gün eşlenerek hesaplanır: bir şubenin bir günü ancak eşi olan
  gün de biliniyorsa (satış ya da satış yok) kıyasa girer. Satırda yazan tutar ise günün ya da dönemin bilinen bütün
  cirosudur; ikisi ayrıldığında (bir şube ya da gün kıyas dışı kaldıysa) kart yüzdenin dayandığı tutarları ayrıca
  yazar: "Kıyaslanan (iki günü de bilinenler): 6.000 ₺ ↔ 3.000 ₺ · +3.000 ₺".

## Kaynak

Ay bilgisinin okuduğu kasa satırları (`src/server/data/cash-reports.ts` `tillRows`), şube başına günde bir satır: **kasa
raporu > AsilPOS gün sonu > eski kasa kaydı** (föy yalnız ay rakamına yedek ayarı açıkken; Ayarlar'daki anahtarı 29
Kasım 2026'da kaldırıldı, kayıtlı değer okunur). Fiş sayısı kasa raporundan (rapor satırı), AsilPOS gün sonundan ya da
föyden. Satış varken fiş sayısı 0 ise "bilinmiyor" sayılır (girilmemiştir): "Fiş 40 → 0" ve şişkin ortalama yazılmaz.
Yükleyici satırları kendisi okur (`tillRows`'un tarih aralığı yok, geçmişin tamamı gelir) ve son 70 güne bakar. Kapalı
günler özel günlerin `kapali` satırlarından (Kasa raporu'nda işaretlenir) (şubenin kendi ve işletme geneli işareti;
`closedDaysBetween`).

## Durumlar

Şube-gün: Z'si sıfırdan büyükse **satış**; satırı var ama Z'si sıfırsa ya da satırı yok ama kapalı işaretliyse
**satış yok**; ikisi de değilse **veri yok**; şubenin açılış gününden (`opened_on`) önceyse **açılmamış** (beklenmez,
veri yok sayılmaz).

Bir taraf (gösterilen ya da kıyaslanan gün / dönem):

| Taraf | Kural |
|---|---|
| Satış var | En az bir şube-günde satış |
| Satış yok | Beklenen **bütün** şube-günler biliniyor ve hiçbirinde satış yok |
| Bilinmiyor | Satış yok, ama verisi gelmeyen beklenen şube-gün var ("Tümü"de Tuzla kapalıyken Marina'nın gün sonu gelmediyse o gün satışsız denemez) |

Satırın durumu:

| Durum | Ne zaman | Kartta |
|---|---|---|
| `ok` | İki taraf da satışlı, kıyaslananların iki tarafında da satış var | Tutar, hap, ₺ fark |
| `satis-yok` | Gösterilen gün / dönem satışsız | Gün satırında sağda kıyaslanan günün cirosu ve notta "21 Kasım'da satış yok"; dönemde "satış yok" ve altta kıyaslanan dönemin tutarı |
| `onceki-satis-yok` | Kıyaslanan gün / dönem satışsız | Gün satırında "o gün satış yok" (satır o günündür, tarihi alt yazıda); dönemde tutar ve "geçen hafta satış yok" |
| `veri-yok` | Kıyaslanacak bilinen şube-gün yok, bir taraf bilinmiyor ya da kıyaslananların bir tarafı satışsız kalıyor | "veri yok" (dönemde tutar biliniyorsa "kıyas için veri yok") |
| `acilmamis` | Kıyaslanan tarafta şube henüz açılmamıştı (ve verisi olmayan yok) | "o gün açılmamıştı" / "geçen hafta açılmamıştı" |
| `tarih-yok` | Geçen ayda o tarih yok (31 → 30) | "bu tarih yok", alt yazıda "Kasım'da 30 gün var" |

Gösterilen günün kutusu: satışta tutar, fiş ve ortalama ("3.150 fiş · ortalama 128 ₺"); bir şubenin gün sonu yoksa
"Marina: gün sonu yok, toplama girmedi". Satış yok yalnız beklenen bütün şubeler biliniyorsa; bir şubenin verisi
yokken öteki kapalıysa "Veri yok · Marina: gün sonu yok · Tuzla: satış yok".

## Şube eşleme

Hesap seçili şubeye uyar (`currentBranchScope`): tek şube seçiliyse o şube, "Tümü"de Türk lirasıyla çalışan etkin
fiziksel şubelerin toplamı (başka para birimiyle çalışan şube toplama girmez, yalnız kendisi seçiliyken hesaplanır:
`kapsamKasalari`). Online kanal seçiliyken kasa satırı olmadığından sonuç yoktur. "Tümü"de her şube kendi eşiyle
eşlenir: önceki gün Marina'nın verisi yoksa kıyas yalnız Tuzla'yla yapılır, not "Marina: 20 Kasım veri yok, kıyas dışı"
der; dönemde "Marina: veri yok (bu hafta 1 gün, geçen hafta 2 gün), kıyas dışı". Açık gün (en az bir şubede satış olan
gün) "Tümü"de bir kez sayılır.

Kıyaslanan tarafta henüz açılmamış şube veri yok sayılmaz: kıyas yine öteki şubelerle yapılır ve not "Marina 14
Kasım'da henüz açılmamıştı, kıyas dışı" (dönemde "Marina geçen hafta 4 gün henüz açılmamıştı, kıyas dışı") der.
Gösterilen günde açılmamış şube kıyasın konusu değildir (notta yok).

## Geçiş günü

Geçiş günü şube başınadır: bir şubenin kasası kendi geçiş gününden itibaren AsilPOS'tur (Marina'da 22 Kasım 2026;
[ASILPOS.md › Geçiş günü](ASILPOS.md#geçiş-günü)). O günden önceki AsilPOS gün sonları deneme günüdür, hiç sayılmaz
(`tillRows` zaten süzer; hesap da ayrıca süzer); o günler şubenin eski kasa kaydıyla sayılır. Geçiş günü boş olan
şubenin AsilPOS günleri hiç sayılmaz. Bir şubenin geçiş günü öteki şubenin günlerini etkilemez.

## Gösterilen gün

İş günü 05:00'te döner (`businessDate`): gece 00:00–05:00 arası hâlâ önceki takvim günüdür. Kapsamdaki bütün açık
şubeler bugünün gün sonunu verdiyse (ya da kapalı işaretliyse, en az birinin satırı varken) gösterilen gün **bugün**,
yoksa **dün**. Akşam bir şube kapattı diye yarım günün toplamı gösterilmez (Bugün'ün şube kartıyla aynı kural).
Önceden işaretlenmiş kapalı gün tek başına gün sonu sayılmaz.

## Dönemler

| Satır | Gösterilen | Kıyaslanan |
|---|---|---|
| Hafta | Gösterilen günün haftasının pazartesisinden o güne | Bir önceki haftanın aynı günleri |
| Ay | Gösterilen günün ayının 1'inden o güne | Geçen ayın aynı tarihleri; geçen ayda olmayan gün (31 Aralık ↔ Kasım) eşsiz kalır: ayın tutarına girer, kıyasa girmez, notta "Kasım'da olmayan 1 gün kıyas dışı" |
| Son 7 gün | Gösterilen gün ve önceki 6 gün | Ondan önceki 7 gün |

Üçü de **ciro toplamıdır**: satırın tutarı dönemin bilinen cirosu, yüzde ve ₺ fark kıyaslananlarla. Altında
kıyaslanan dönemin tutarı ve tarihleri ("Geçen hafta: 199.000 ₺ (9 Kasım – 14 Kasım)"). Son 7 gün satırının altında
açık gün başına ortalama: "Açık gün başına: günde 30.714 ₺ (7 gün) ↔ 34.071 ₺ (7 gün)" (kapalı gün ortalamayı
düşürmez).

## Etiketler

Etiketler gösterilen güne göre kurulur (`src/lib/kiyas.ts`):

- Gün satırları: gösterilen gün bugünse "Dün", "Geçen hafta bugün", "Geçen ay bugün"; dünse "Önceki gün", "Geçen
  hafta aynı gün", "Geçen ay aynı gün". Kutunun başlığı "Bugün · 22 Kasım Pazar" ya da "Dün · …".
- Hafta: gösterilen günün haftası bugünün haftasıysa "Bu hafta" ↔ "Geçen hafta"; değilse (pazartesi, gösterilen gün
  pazar) "Geçen hafta" ↔ "Önceki hafta".
- Ay: gösterilen günün ayı bugünün ayıysa "Bu ay" ↔ "Geçen ay"; değilse (ayın 1'inde) ayın adı: "Kasım" ↔ "Ekim".
- Son 7 gün: "Son 7 gün" ↔ "Önceki 7 gün".

Hap ok, işaret ve yüzdeyle yazar (renk tek başına anlam taşımaz); ekran okuyucuya "Geçen hafta ile kıyasla artış
%12,4" der. %0,05'ten küçük değişim hapta "→ %0,0", ekran okuyucuda "değişim yok" (aynı eşik, `changeSpeech`). Fiş
sayıları Türkçe biçimde: "Fiş 2.800 → 3.150 (↑ +%12,5)".

## Hesap nerede kullanılır

- **Panel asistanı:** günlük cironun kıyası sorulduğunda özetin tamamını okur (`loadKiyas`; [ASISTAN.md](ASISTAN.md)).
- **İçgörüler** kartındaki "bu hafta ↔ geçen hafta" ve pazartesi e-postası, ay sonu tahmini, Şube karşılaştırma ile
  İşçilik / ciro raporları aynı şube-gün okumasını kullanır (`cellReader`): "veri yok" ile "satış yok" ayrımı orada da
  geçerlidir. Haftaları kıyaslayan ilk ikisinde benzerle benzer kuralı da aynıdır (`comparePairs`;
  [ICGORULER.md](ICGORULER.md), [HAFTALIK-OZET.md](HAFTALIK-OZET.md)).
- Kasa raporu hiç kullanılmadıysa (gösterilen gün ve bütün kıyaslar veri yok) sonuç boştur.

## Yetki

**Yalnız yönetici.** Sonuç tutar taşır. Yükleyici yönetici denetimiyle başlar (`requireAdmin`); asistan onu yalnız bütün
şubeleri gören yöneticiye açar. Genel bakış ve Bugün yükleyiciyi hiç çağırmaz (test kaynaktan denetler).
