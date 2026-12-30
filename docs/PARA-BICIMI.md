# Para biçimi: bir ekranı para birimine hazırlamak

Geliştirici kılavuzu (P5, 9 Aralık 2026; plan: AsilPOS deposunun `docs/09-KENYA-PERAKENDE.md` §5.1). Panel bugün her
tutarı Türk lirasıyla yazar (`src/lib/format.ts` `tl`, `money`, `tl2`, `tlUnit` ve elle yazılmış "₺"). Para birimi Türk
lirası olmayan şube (Kenya, KES) için ekranlar ve çıktılar tek tek dönüşecek (P8: Bugün, Kasa raporu, gün sonu e-postası,
zil ve asistanın tutar metinleri; P10: raporlar). E-posta, asistan, Claude bağlantısı ve dosyalar o şubede şimdilik
kapalıdır (P6, `src/lib/cikti-para.ts`): bir çıktıyı dönüştüren iş onun kaydını `hazir` yapar. Bu belge dönüştürürken kullanılacak araçları ve adımları anlatır. Temel
hiçbir ekranı dönüştürmez; Tuzla, Marina ve "Tümü"nün hiçbir çıktısı değişmez.

**Durum (15 Aralık 2026):** P8 bitti (aşağıda "Dönüşen ekranlar"), Kenya şubesi sihirbazla açılabilir (P9: şube açılış
kapısına KES; [SUBE.md › Kenya ve para birimi kapısı](SUBE.md#yeni-şube-kenya-ve-para-birimi-kapısı-p9-15-aralık-2026)). Açılan Kenya şubesinde
"hazır" ekranlar şilinle çalışır, "para" sınıfındaki ekranlar kapalı kalır. P10a (0.90.0: Genel bakış, Satışlar,
Gelir-gider) ve P10b (0.91.0: Sabit giderler, Aylık harcamalar, Zayi & ikram, Kayıp önleme) bitti; Şube karşılaştırma,
İşçilik / ciro ve Kaçak raporu "para"da kaldı (gerekçe P10b'de; Kaçak raporu mağazada PN13'te hazır oldu, aşağıda). P11 (0.92.0) bitti: yabancı şubenin Genel bakış ve
Gelir-gider'i KDV hariç ciroyu (ülkenin oranıyla) ve kayıtlı giderlerle kârı gösterir (aşağıda "KDV hariç ciro ve
kayıtlı giderlerle kâr"). P10c (0.92.2) para kapılarını tamamladı: menünün fiyatı, sabit gider durdurma ve silme, yatırım
silme, harcamanın kasa bağı, toplu atama, para kaydı kilidi (aşağıda "Para kapıları"). P12 (0.93.0, 16 Aralık 2026)
kasanın gününü kabul etti: şube açılabilen her para biriminin günü Türkiye'ninkiyle aynı yoldan yazılır (aşağıda "Kasanın
günü"). PN08 asistanın ve Claude bağlantısının hazır ekranlara ait okuma araçlarını açtı (aşağıda "Asistan ve Claude
bağlantısının okuma araçları"). Sıradaki dönüşüm bir ekranı bu belgedeki adımlarla "hazır"a alır.

## Araçlar

| Nerede | Araç | Ne verir |
| --- | --- | --- |
| Her yerde (saf) | `paraBicimi(birim)` (`src/lib/format.ts`) | `{ birim, bilinen, simge, kod, kesir, tl, money, tl2, tlUnit }` |
| Her yerde (saf) | `subeParasi(şube)`, `kapsamParasi(kapsam, kütük)` (`src/lib/para.ts`) | Şubenin ya da seçimin biçimi |
| Sunucu bileşeni, eylem, rota | `seciliPara(kapsam?)` (`src/server/para.ts`) | Seçili şubenin (ya da okumanın kapsamının) biçimi |
| Sayfa (sunucu) | `<SayfaParasi kapsam?>` (`src/components/panel/para-sayfasi.tsx`) | İstemci bileşenlerine sayfanın para birimi |
| İstemci bileşeni | `useParaBicimi()` (`src/components/panel/para-kapsami.tsx`) | Sayfanın para biriminin biçimi |

**Biçim.** Adlar bugünkü biçimleyicilerle aynıdır; dönüşüm çağrıları değiştirmez, yalnız biçimleyicinin nereden geldiğini
değiştirir.

- **TRY:** `paraBicimi("TRY")` bugünkü `tl`, `money`, `tl2`, `tlUnit` işlevlerinin **kendisini** verir (nesne kimliği
  eşit; `tests/para-bicimi.test.ts`). Var olan çağrılar ve çıktıları değişmez.
- **KES:** sayı panelin diliyle (tr-TR) gruplanır, kesir yoktur, kod sondadır, araya bölünmez boşluk girer: "5.260 KES".
  `tl(v, 2)`, `tl2` ve `money` de tam yazar. Birim fiyat (`tlUnit`) kesirli kalır: "0,1234 KES". Eksi ve sıfır Türk
  lirasındaki gibidir ("-5.260 KES", "0 KES"), eksik değer "–".
- **Intl'in para birimi stili kullanılmaz:** ICU sürümüne göre "Ksh" ya da "KES" yazar. Sayı ondalık biçimleyiciden,
  işaret koddaki tablodan gelir. Kesir ülke tablosuyla aynıdır (`ULKELER`: TRY 2, KES 0).
- **Boş ya da tanınmayan para birimi** fırlatmaz: her tutar "—" olur (`bilinen: false`, `simge` boş). Yanlış işaretle
  tutar gösterilmez. `paraBicimi`'nin varsayılanı yoktur. "Tümü" ve para birimi okunmamış şube satırı için ana para
  birimini `subeParasi` ve `kapsamParasi` verir.

**Hangi para birimi.** "Tümü" ana para biriminin (Türk lirası) toplamıdır (P4); biçimi de ana para birimindir.

- Tek şube seçiliyken şubenin para birimi (`branches.currency`); para birimi okunmamış satır Türk lirası sayılır
  (`anaParaSubesi` ile aynı kural).
- Alanın firma kipi ("Tümü" okur) ana para birimidir. Yabancı para birimli şubede firma kipi yoktur.
- Kütükte olmayan şube "bilinmiyor"dur: tutar "—" olur.

## Sunucu bileşeni

```tsx
const para = await seciliPara(); // ya da alanın kipiyle: await seciliPara(await areaScope("nakit"))
return <td>{para.money(toplam)}</td>;
```

- `seciliPara()` ek veritabanı okuması yapmaz. Kapsam isteğin seçiminden (`currentBranchScope`), kütük ve oturum isteğin
  çerez kabındaki bellekten gelir (`currentBranches`; seçimin kendisi de aynı bellekten okur). Sunucu eyleminde (zil)
  React `cache` çalışmaz; orada da isteğin ilk seçiminden sonra `seciliPara()` ne kütük ne oturum okur. "Tümü"de kütüğe
  hiç bakmaz (`tests/para-bicimi-db.test.ts` sayar).
- Sayfanın okuduğu kapsamla biçimin kapsamı aynı olmalı. Sayfa `withBranchScope(k, …)` ya da `areaScope(alan)` ile
  okuyorsa biçimi de `seciliPara(k)` ile alın (ya da okumanın içinde `seciliPara()`). Verilen kapsam okumayla aynı
  daraltmayı görür: müdürün kilidi `withBranchScope(k, …)` içindeki okumayı müdürün şubesine daraltır, `seciliPara(k)`
  de o şubenin biçimini verir (Kenya şubesinin müdürü "Tümü" ile okunan KES verisini "₺" ile görmez).
- Şube kütüğü okunamazsa seçim eski davranışla "Tümü"ye düşer; `seciliPara()` bunu bilir ve her tutara "—" yazar (Türk
  lirası varsaymaz).
- Biçimleyiciyi istemci bileşenine prop olarak geçirmeyin: işlev sunucudan istemciye geçmez. İstemci bileşeni kancayı
  kullanır. Kod gerekiyorsa `para.birim` metin olarak geçer.
- Önbellekli kapsamda (`"use cache"`) `seciliPara()` çağrılmaz, çünkü `cookies()` okunamaz. Orada biçimi çağıranın
  şubesiyle `subeParasi(şube)` verir.

## İstemci bileşeni

Sayfa, dönüşen istemci bileşenlerini kendi sağlayıcısıyla sarar:

```tsx
// page.tsx (sunucu)
import { SayfaParasi } from "@/components/panel/para-sayfasi";

export default function Sayfa() {
  return (
    <SayfaParasi>
      <Suspense fallback={<PageSkeleton />}>
        <Icerik />
      </Suspense>
    </SayfaParasi>
  );
}
```

```tsx
"use client";
const { money, tlUnit } = useParaBicimi();
```

- **Sağlayıcı sayfadadır, kabukta değil.** Next istemci tarafı gezinmede düzeni (`src/app/panel/layout.tsx`) yeniden
  çizmez, sayfayı o anki çerez ve kilitle çizer (Next belgesi: "On navigation, layouts preserve state, remain
  interactive, and do not rerender"). Kabuktaki bir sağlayıcı başka sekmede seçici değişince ya da yönetici personelin
  şubesini değiştirince eski şubede kalır, sayfanın verisi yenisiyle gelir: Kenya verisi "₺" ile, Tuzla verisi "KES" ile
  yazılır. Gerçek sunucuda (`next dev`, iki sekme, ortak çerez, kenar çubuğundan gezinme) iki yön de görüldü;
  `SayfaParasi` ile dört geçişte (Tuzla ↔ Mombasa, "Tümü" → Kisumu, Kisumu → Marina) istemcinin biçimi sunucunun
  verisiyle aynı çıktı. Geri gezinmede istemci önbelleğinden gelen sayfa da kendi değeriyle gelir.
- **Kural (testle):** kancaya ulaşan her `page.tsx` kendi dosyasında `<SayfaParasi` çizer. Sayfa olmayan rota dosyası
  (düzen, şablon, hata, yükleniyor, bulunamadı …) ne kancaya ne sağlayıcıya ulaşır. `ParaKapsami`'yi yalnız `SayfaParasi`
  kurar; değer hep sayfanın isteğindeki `seciliParaDurumu()`'ndan gelir (`tests/para-bicimi.test.ts` › "sağlayıcı
  sayfanın kendi çiziminde"). Panelin dışındaki bir sayfa da aynı kuralla kancayı kullanabilir.
- **Sayfa veriyi başka kapsamla okuyorsa** sağlayıcıya aynı kapsamı verin: `<SayfaParasi kapsam={k}>` (`seciliPara(k)`
  ile aynı; müdürün kilidi dahil). Kapsamı hesaplayan bileşen asenkronsa sağlayıcıyı onun içinde kurun.
- **Değer beklenmeden verilir:** `SayfaParasi` `seciliParaDurumu()`'nun sözünü başlatıp sağlayıcıya verir (Next'in
  "promise'i context ile paylaş" düzeni). Sayfanın durağan kabuğu şube okumasını beklemez; sözü yalnız değeri okuyan
  bileşen (`use`) çözer. Sunucudan istemciye yalnız `{ birim }` gider, biçimleyiciyi istemci `paraBicimi(birim)` ile kurar.
- **Değer gelene dek bileşen askıdadır:** en yakın Suspense'in yükleniyor görünümü çizilir, "—" ya da yanlış işaret
  çizilmez. Değer gelince Türkiye'de bugünkü Türk lirası işlevleri döner. Dönüşen bileşen bir Suspense'in içinde
  olmalıdır. Şube verisi gösteren bileşen zaten öyledir: sayfanın şube okuması da Suspense ister. Değilse `next build`
  durağan kabukta takılır.
- **Varsayılan yok (fail-closed):** sağlayıcının dışında ya da sunucu para birimini okuyamadıysa (kütük okunamadı ve seçim
  bu yüzden "Tümü"ye düştüyse de) her tutar "—" olur, Türk lirası varsayılmaz.
- **Kabuğun parçaları (zil, asistan, kenar çubuğu):** kancayı kullanmaz. Tutarı kendi sunucu eylemlerinde ya da
  rotalarında `seciliPara()` ile üretir (eylem o anki seçimi okur, kabuk bayat kalsa da tutar doğrudur) ya da eylem
  sonucu yanında `birim`'i döndürür ve istemci `paraBicimi(birim)` kurar. Bu, kabuğun eski çizimine güvenmez.

## Şubeden veren çıktılar: e-posta, MCP, asistan, dışa aktarım

Bu çıktılarda seçili şube yoktur ya da çıktı bir şube için üretilir. Biçimi işlenen şubeden **açıkça** alın:

```ts
const para = subeParasi(sube); // null: işletme geneli ya da "Tümü" (ana para birimi)
```

- Saf yardımcılar (`cash-report.ts`, `gun-sonu.ts`, `weekly/items.ts`, `mcp/answers/*`) biçimi **zorunlu** parametre olarak
  alır: `para: ParaBicimi`, varsayılansız. TypeScript her çağrıyı yakalar; unutulan tek argüman Kenya'da "₺" yazamaz.
  `para: ParaBicimi = ANA_PARA_BICIMI` gibi Türk lirasına düşen varsayılan yazılmaz.
- Yalnız Türkiye'ye özgü çağrı (işletme geneli kayıt, "Tümü") `ANA_PARA_BICIMI`'yi ya da `subeParasi(null)`'ı açıkça verir.
  Bugünkü çağrıların çıktısı böyle değişmeden kalır.
- "Tümü" yalnız ana para birimini toplar (P4, `toplamaSubeleri`). Yabancı şubenin çıktısı ayrı üretilir, Türk lirası
  toplamına girmez.

## Ekranı "hazır"a almak

1. Ekranın sayfasını ve kullandığı yerel kodu dönüştürün. Sunucuda `seciliPara`, istemcide `useParaBicimi` kullanın;
   istemci bileşeni varsa sayfa içeriğini `<SayfaParasi>` ile sarın (okuma kapsamı farklıysa `kapsam` ile). `tl`, `tl2`,
   `tlUnit` ya da `money`'yi `src/lib/format.ts`'ten doğrudan almayın; ortak yardımcıya biçimi açıkça verin.
2. Elle yazılmış "₺" ve " TL" metinlerini (ör. "Tutar (₺)") `para.simge` ile yazın.
3. Ekranı `src/lib/ekran-para.ts` › `EKRAN_PARA_SINIFI`'nde `sinif: "hazir"` yapın: `PARA_HAZIR`'a kendiliğinden girer.
   Yabancı para birimli şubede açılır. Sekme çubuğuna seçili şubenin para birimini verin.
4. Tarama testleri:
   - `tests/para-bicimi.test.ts` › "hazır ekran": listedeki ekranın simge düzeyindeki ağacında (ortak bileşenler dahil)
     tl ailesine doğrudan ulaşan kullanım, "₺" ya da kelime olarak "TL" ve Türk lirasına sabitlenmiş biçim yoktur
     (`hazirEkranBulgulari`). Sabit biçim: `ANA_PARA_BICIMI`'ye ulaşan kullanım (yardımcının varsayılanı dahil) ya da
     sabit değerli `paraBicimi("TRY")`. Para biçimi araçları (`seciliPara`, `seciliParaDurumu`, `subeParasi`,
     `kapsamParasi`, `useParaBicimi`, `SayfaParasi`) sınırdır. İstisna satır içi ve gerekçelidir
     (`// para-ağacı: <gerekçe>`).
   - Kancaya ulaşan sayfa `SayfaParasi` çizmezse ya da kabuk (düzen, yükleniyor …) kancaya ulaşırsa "sağlayıcı sayfanın
     kendi çiziminde" testi düşer.
   - `tests/ekran-para.test.ts` ve `tests/ekran-para-db.test.ts`: kayıt, kapı ve menü.
   - Türkiye altınları (`tests/para-altin*.test.ts`) bayt bayt aynı kalmalıdır.
5. `isletmeGeneli` ekranlar (Faturalar, Tedarikçiler, cari, Ödemeler) "hazır" olsa da yabancı şubede kapalı kalır.
   Açılmaları ayrı karar ister.

Kural `hazirEkranBulgulari` ile denetlenir: hazır ekran biçimi seçimden (`seciliPara`, `SayfaParasi` ile
`useParaBicimi`) ya da işlenen şubeden (`subeParasi`) alır; onlardan gelen değişken birimle `paraBicimi(birim)` serbesttir.

### Dönüşen ekranlar

- **Kasa raporu ve kasa raporu e-postası (P8a, 0.85.0).** Sayfa `seciliPara(view.till)` ve `<SayfaParasi kapsam>` ile
  kasanın şubesinin biçimini alır; istemci bileşenleri `useKasaParasi(birim?)` (`src/app/panel/kasa/kasa-parasi.ts`).
  Ortak kasa bileşenleri (form, döküm, fark listesi, fotoğraflar) isteğe bağlı `birim` alır: Onaylar'ın kartı isteğin
  şubesinin para birimini verir, verilmezse sayfanın seçimi. E-posta, işlem geçmişi ve zil satırı kaydın şubesinden
  (`kayitParasi`, `subeninParasi`, `subeParasi`); `cikti-para`'da kasa raporu e-postası ve bildirimi `hazir`. KES
  kesirsizdir: form ve sunucu küsuratı reddeder (`kesirAsar`, `KESIRSIZ_TUTAR`; yazarkasa bölümünün tutarları ve oran
  dökümü dahil). Personelin kasa istekleri ve "Kafe kapalıydı" bildirimi 0.136.0'dan beri Onaylar'a gider (aşağıda).
  WhatsApp metni yalnız Türkiye tipinde.
  Satır içi istisnalar (`// para-ağacı:`): ModPOS föyü, site satırı, AsilPOS fotoğraf e-postası ve okuma istemi, cari bağı.
  P12 (0.93.0) AsilPOS gününü ve gün sonu e-postasını açtı (aşağıda "Kasanın günü"); kalan borç: haftalık
  özetin kasa geçmişi Türk lirası. Fotoğraf okuma istemi şubenin para biriminden (aşağıda "Yabancı şubenin artıkları").
- **Onaylar ve Teslim defteri (M-P6, 0.136.0).** İki ekran `hazir` ve hiçbir yerde ayrı para birimlerini toplamaz.
  - **Onaylar:** her kart isteğin şubesinin para biriminde: `CashRequestCard.birim`, `CashOutRequestCard.birim`,
    `WasteRequestCard.birim` (kütükten, `kutukParasi`), istemcide `useKasaParasi(birim)`. "Tümü"de lira ve şilin kartları yan
    yanadır; sayfada toplam yoktur, sayılar istek sayısıdır. Karar ve isteğin işlem geçmişi `kayitParasi(şube)` ile.
    Personelin kasa, kasadan çıkan, kapalı gün ve zayi istekleri her para biriminde gönderilir; `paraAcikOlmali` kapısı ve
    "henüz gönderilemiyor" metinleri kalktı. Kesirsiz para biriminde istek de tam tutardır: düzeltme, geç rapor ve
    "Düzeltip onayla" `tamTutarOlmali`, kasadan çıkan `tamTutar` (`KESIRSIZ_TUTAR`; doğrudan kaydın kuralı).
  - Menünün bölümleri (reçete önerileri, Fiyat önerileri, Karaoke) Reçete defteri'nin kapalı olduğu şube
    seçiliyken çizilmez; reçete önerisi o şubede zilde, Bugün'de ve sayıda da yoktur (`oneriYokSubesi`). Bekleyen istek yoksa boş
    durum şubenin dilinde (`src/lib/perakende/onaylar-metin.ts`).
  - **Teslim defteri:** satır kaydın şubesinin para biriminde. "Tümü" kişinin gördüğü bütün şubelerdir, yabancı para birimli
    şube dahil (öbür para okumalarından bilinçli fark): toplam kartı para birimi başına ayrıdır (`ledgerByCurrency`, ana para
    birimi önce), alana göre toplam da kendi kartında. Tek para biriminde sayfa eskisi gibi tek karttır.
  - Testler: `tests/onaylar-para-db.test.ts`, `tests/teslim-defteri.test.ts`, `tests/kasa-para-birimi-db.test.ts`,
    `tests/yabanci-kayit-db.test.ts`, `tests/para-cikti-db.test.ts` (zil).
- **Bugün (P8, 0.86.0):** kafede `hazir`, mağazada parasız kalır. Sayfa `seciliPara()` ile `dayTasks(facts, para)` verir;
  şubelerin günü `seciliPara(await areaScope("karsilastirma"))` ile (verinin okunduğu kapsam), içgörüler şube başına
  `subeParasi(şube)` ile. İşletme geneli Türk lirası kayıtların satırları (ödeme, fatura, fiyat onayı, zam) biçimi açıkça
  `subeParasi(null)`'dan alır; yabancı şubede `acikIsler` onları düşürür (kapalı ekrana götürürler). Ödemeler kartı yalnız
  ana para biriminde (`bugunKartlari().odemeler`), "Ayın işleri Genel bakış'ta" bağlantısı da (`bugunKartlari().genelBakis`;
  Genel bakış P10a'dan beri yabancı şubede açık ama ayın işlerini çizmez). Yabancı şubede zam satırı
  için maliyet modeli kurulmaz. Kasa satırları seçili şubenin biçimiyle (Kasa raporu hazır).
- **Zil, asistan ve gün sonu e-postaları (P8b-3, 0.87.0).** Zilin satırları satırın şubesinin biçimiyle: kasa (P8a),
  kasa istekleri (`kutukParasi(kütük, şube)`; kütükte olmayan şubede "—"), sayım (`seciliPara()`). İşletme geneli Türk
  lirası satırlar (ödeme, kasadan tedarikçiye, fatura, menü önerisi) biçimi `subeParasi(null)`'dan alır; komisyon satırı
  satır içi istisnalı. `loadPanelNotifications` en sonda Bugün'ün süzgecinden geçer (`acikIsler`): yabancı şubede kapalı
  ekrana (Ödemeler, Faturalar …) giden satır düşer; kasa isteğinin satırı 0.136.0'dan beri kalır. Maliyet modelinin satırları yalnız ana para biriminde kurulur
  (`modelNotifications` yabancı şubede modeli okumaz). Asistanın `bugun_ozeti`'si Bugün'ün aynısı (`seciliPara()`,
  `acikIsler`, `bugunKartlari`), `bekleyen_isler` zilin aynısı, `gun_sonu` satır başına şubenin biçimiyle (`diffWord`,
  `pavoView`; kaynak metni Türk lirasında "TL", öbüründe kod). Sesli asistan okunuşu hedef şubenin biçimiyle
  (`sesParasi`; "Tümü" ana para birimi): "5.260 Kenya şilini" (ad para birimi tablosundan; aşağıda "Yabancı şubenin
  artıkları"). Gün sonu e-postaları (`DayEndMail.para`, personelin,
  Pavo ve fotoğraf e-postası) günün şubesinin biçimiyle (`loadStoredDay` şubenin para birimini okur). `cikti-para`'da
  `eposta:gun-sonu` ve üç araç `hazir`; tarama kök işlevden (`hazirEkranBulgulari(dosya, { kokAd })`). P12 (0.93.0) bu
  borcu kapattı: yabancı şubenin AsilPOS günü kabul edilir, otomatik raporun notu (`autoValuesOf`) ve düzeltmenin işlem
  geçmişi (`revisionChanges`) günün şubesinin biçimiyle (`day.para`).
- **Genel bakış, Satışlar ve Gelir-gider (P10a, 0.90.0).** Üçü `hazir`. Türkiye görünümü (Tuzla, Marina, online,
  "Tümü") değişmedi: sayfa `seciliPara()` verir, Türk lirasında biçim eskisiyle aynıdır (sunucu çizimi taban dalla bayt
  bayt karşılaştırıldı). Yabancı para birimli şube seçiliyken sayfa erken döner ve sade bir görünüm çizer
  (`YabanciGenelBakis`, `YabanciSatislar`, `YabanciGelirGider`; ortak metinler `src/lib/yabanci-rapor.ts`). Para
  dönüşümü yok: lira şilin diye gösterilmez, toplanmaz. Başta not: "Kenya şubesinde KDV hariç rakamlar henüz
  hesaplanmıyor" (`kdvHaricNotu`; neyin neden düştüğünü ekran ekran söyler). P11'den beri ülkenin oranı biliniyorsa
  not "Kenya şubesinde kâr kayıtlı giderlerle hesaplanır" olur ve Genel bakış ile Gelir-gider KDV hariç ciroyu ve
  kayıtlı giderlerle kârı çizer (aşağıda); bu bölümdeki "düşenler" P10a'nın listesidir.
  - **Genel bakış:** çizilenler: başlık, ay seçici, dışa aktarımın kapalı notu (dosya o para biriminde henüz yok), POS cirosu (KDV dahil) ve günlük
    ortalama ciro (kasa raporlarından; rozet aynı şubenin önceki ayıyla kıyaslar; dökümleri `genel-bakis-yabanci.ts`),
    günlük ciro grafiği (kaynak kasa ise), kasa ve harcama artışı içgörüleri (yalnız o şubede açık ekranlara giden). Düşenler: net satış
    ve net kâr (Türk KDV'siyle ve bordroyla; P11'de şubenin kendi kartları geldi), brüt kâr, başabaş, ay sonu tahmini ve
    kâr hedefi (bordro ve mal maliyeti; P11'de de kapalı), maliyet hedefi, reçete /
    fatura kartı, kategori marjları (Türk lirası fiyatlı ürün ve reçete, P7), "Para nereye gitti?", yıl grafiği ve yıl
    toplamları (KDV hariç), ödemeler, geciken ödeme, nakit planı ve cari uyarısı (işletme geneli Türk lirası), uyarılar,
    ayın işleri ve stok uyarısı (Türkiye'nin aylık işleri, Türkiye ekranlarına götürür), yapay zekâ özeti, satış kaynağı
    satırı (AsilPOS günü P12) ve ikram içgörüsü (Zayi P10b). Kâr hedefi eylemi (`saveProfitTarget`) yabancı şubeye
    `YABANCI_KAR_HEDEFI` ile reddeder.
  - **Satışlar:** çizilenler: ayın cirosu (KDV dahil) ve satılan ürün adedi, ay bilgisi formu (alanlar şubenin para
    birimiyle; kart payı ve ikram önerisi yok), elle girilen satış satırları (ekle, düzelt, sil; ad, adet, ciro) ve kart
    komisyonu (PN06; aşağıda "Kart komisyonu"). Düşenler: net ciro, brüt kâr, marj ve maliyet, eşleşmeyen satırlar
    kartı, ürünle eşleştirme, ürün seçici ve "Yeni ürün aç" (ürün kataloğu ve reçeteler Türk lirası fiyatlı, P7), AsilPOS bandı ve satış kaynağı
    satırı (P12), maliyet eksik notu. Eylemler: ay bilgisi ve satış satırı şubenin kendi satırına, şubenin para
    biriminde yazılır (KES'te küsurat `KESIRSIZ_TUTAR` ile reddedilir); Türkiye ürününe bağlayan (`setLineMatch`,
    `setLegacyMatch`, `applyLineMatches`), ürün açan (`createProductForSalesLine`) ve ad hafızasını uygulayan yollar
    P7'nin metniyle reddedilir; `saveLine` yabancı şubede hafızayı uygulamaz.
  - **Gelir-gider:** çizilenler: yılın etkin ayları sütunda, salt okunur: açık gün, aylık ciro (KDV dahil – POS), şubenin
    kendi sabit giderleri ve aylık harcamaları (`yabanciPnlSatiriMi`), yıl toplamı; ⌘K "Kâr / zarar" çapası (`#kar-zarar`)
    notun üstüne iner (P11'den beri kâr satırı olan tabloya). Düşenler: KDV hariç ciro (P11'de geldi) ve online satış, mal
    alışları, devir ve mal maliyeti, personel (bordro: SGK, gelir vergisi, yemek kartı), kira stopajı, komisyon
    faturaları, POS komisyonu (şubenin kart komisyonu Satışlar'da, kâra girmez; PN06), işletme geneli giderler ve elle yazılan hücreler (şubesiz, Türk lirası), motorun toplamları,
    kâr / zarar (P11'de kayıtlı giderlerle kâr geldi) ve oranlar, yıl kartları, ay sonu tahmini ve kâr hedefi (bordro ve
    mal maliyeti; P11'de de kapalı), şube kırılımı, faturası beklenen cari alımlar. Elle hücre (`setPnlCell`) yabancı şubede
    `YABANCI_PNL_HUCRESI` ile reddedilir; açık gün (`setMonthField`) şubenin satırına yazılır, KES'te küsurat reddedilir.
  - **Kapılar:** üç ekran "hazir" olduğu için para kapısı (`paraAcikOlmali`) bu ekranların eylemlerini reddetmez; P8a'daki
    gibi işe yaramayan kapı çağrıları kaldırıldı, ret eylemin kendisinde (yukarıdaki üç metin; `tests/ekran-para.test.ts`
    kaynakta, `tests/ekran-para-db.test.ts` ve `tests/yabanci-rapor-db.test.ts` veritabanında denetler). Bugün'ün "Ayın
    işleri Genel bakış'ta" bağlantısı yabancı şubede yok (ayın işleri orada çizilmez). Kenya mağazasının telefon alt
    çubuğunda Genel bakış görünür ([MAGAZA-STOK.md](MAGAZA-STOK.md)).
  - **İstisnalar (`// para-ağacı:`):** Türkiye görünümünün KDV hariç, bordrolu ya da işletme geneli kartları (Genel bakış
    25, Satışlar 5, Gelir-gider 9 satır); her biri yabancı şubede neden çizilmediğini söyler. Türkiye'nin satış ve
    gelir-gider tabloları (`SalesTable`, `PnlGrid`) Türk lirasıyla kalır. `setPnlCell` ve `createProductForSalesLine`'ın
    işlem geçmişi Türk lirası yazar (yabancı şubede reddedildikleri için oraya düşmez).
  - **Borçlar:** P10b (Giderler, Harcamalar, Zayi, Raporlar; ikram içgörüsü), P11 (KDV hariç ciro ve kâr: yapıldı,
    aşağıda; ay sonu tahmini ve kâr hedefi kapalı kaldı), P12 (yabancı şubenin AsilPOS günü, satış kaynağı satırı,
    AsilPOS bandı; gün kabulünün para birimleri `GUN_KABUL_PARA_BIRIMLERI`). Asistan ve Claude bağlantısının bu
    ekranlara ait araçları PN08'de açıldı (aşağıda).
- **Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme (P10b, 0.91.0).** Dördü `hazir`; Şube karşılaştırma,
  İşçilik / ciro ve Kaçak raporu `para`da kaldı. Türkiye görünümü (Tuzla, Marina, online, "Tümü") değişmedi: sayfa
  `<SayfaParasi>` ve `seciliPara()` verir, Türk lirasında biçim eskisiyle aynıdır (dokuz sayfanın 64 isteği dört rolle,
  Kenya verisi yokken ve varken: 2 × 320 sunucu çizimi taban dalla bayt bayt aynı; 125'i sayfa, 195'i rolün yönlendirmesi).
  Yabancı para birimli şubede sayfa şubenin **kendi** kayıtlarını şubenin para biriminde çizer (KES kuruşsuz); para
  dönüşümü yok. Başta not (`yabanciKayitNotu`, `src/lib/yabanci-rapor.ts`) neyin neden düştüğünü söyler; işletme geneli
  ekranlara (Faturalar, Tedarikçiler, Ödemeler) ve para birimine bağlı ekranlara (Maaşlar, Ayarlar) bağlantı
  çizilmez.
  - **Karar ve gerekçe:** Sabit giderler, Aylık harcamalar ve Zayi & ikram şubenin kendi kaydını yazar ve gösterir;
    Türk lirasına bağlı kısımları (maaş, stopaj, KDV, işletme geneli, fatura, reçete maliyeti) ayrılabiliyor: `hazir`.
    Kayıp önleme kişi başına kasa farkı, kör sayım, ikram ve indirimi şubenin kasa raporlarından okur (kasa P8a'dan
    beri şubenin para biriminde); yalnız zayi ve ikramın malzeme maliyeti Türk lirası reçeteden: `hazir`, maliyet düşer.
    Şube karşılaştırma şubeleri KDV hariç ciro, reçete maliyeti ve bordroyla yan yana koyar (lira ile şilin aynı
    tabloda toplanamaz; P11'den sonra da öyle); İşçilik / ciro Türkiye bordrosuyla (ülkeye göre bordro yok); Kaçak raporu
    Türk lirası reçete ve malzeme maliyetiyle, sayımı Stok sayımına bağlı (P12 ve stok): üçü `para`, sekme çubuğunda
    düşer.
  - **Sabit giderler:** çizilenler: şubenin kendi kalemleri (aylık karşılık, değişiklik geçmişi, ekle / düzelt / durdur /
    sil), aylık toplam ve gelecek ayın toplamı, bölüm kartları, şubenin kendi yatırımları. Düşenler: Maaşlar satırı ve
    "Personel (N kişi)" (Türkiye bordrosu), kira stopajı, başabaş ve aylık harcama dökümü (brüt marj Türk lirası mal
    maliyetiyle; P11'de de kapalı), işletme geneli kalemler ve yatırımlar, "KDV hariç" ibareleri. Formda ev sahibi türü, resmi kira, faturadaki KDV
    ve ödemeden kesilen stopaj sorulmaz; şube seçeneklerinde yalnız aynı para birimli şubeler, "İşletme geneli" yok.
  - **Aylık harcamalar:** çizilenler: şubenin kendi harcamaları (kategori kategori, reklam grubu, ekle / düzelt / taşı /
    sil / geri al), ayın toplamı. Düşenler: "Fatura dışı" ve "Faturadan" kartları, bağlı faturalar ve fatura cümleleri,
    cari borç bağlantısı, işletme geneli harcamalar (Türk lirası). Sabit gideri aylık harcamaya çevirme şubenin kendi
    kaleminde çalışır (KES'te tahmin tam sayıya yuvarlanır).
  - **Zayi & ikram** (kafede; mağazada tipte kapalı): çizilenler: kayıtlar adetle (ekle, düzelt, sil), ayın kalemleri
    kayıt sayısıyla sıralı, AsilPOS satırlarının menü değeri (kasanın gün sonundan, şubenin para biriminde) ve kasanın
    ödenmez tutarı. Düşenler: malzeme maliyeti ve panelde girilen ikramın menü değeri (Türk lirası reçete ve ürün
    fiyatı), Tutarlılık paragrafı ve Ayarlar bağlantısı. Personelin geç kayıt ve silme isteği 0.136.0'dan
    beri Onaylar'a gider; kartta Türk lirası maliyet yoktur.
  - **Kayıp önleme:** çizilenler: kasa farkı, kör sayım, iptal, ikram ve indirim kişi kişi ve gün gün, şubenin para
    biriminde. Düşenler: zayi ve ikramın malzeme maliyeti ve şubedeki payı; kayıt sayısı kalır.
  - **Eylemler (P10b'nin kapıları):** ana daldaki `paraAcikOlmali` / `paraYazilir` çağrıları kaldırıldı; yerlerine açık
    kapılar geldi (`tests/ekran-para.test.ts` kaynakta, `tests/yabanci-kayit-db.test.ts` ve `tests/ekran-para-db.test.ts`
    veritabanında denetler):
    - `ayniParaKaydi(...şubeler)` (`src/server/para.ts`): tutar seçili kapsamın para biriminde yazılır; kaydın şubesi
      (formdan, kayıttan ya da geri alma kopyasından) başka para birimindeyse `BASKA_PARA_KAYDI`, yabancı şube seçiliyken
      işletme geneli kayıt `YABANCI_ISLETME_GENELI`. Sabit gider (`saveFixedExpense`, `deleteFixedExpenseVersion`,
      `saveInvestment`) ve harcama (ekle, düzelt, taşı, sil, geri al, `convertFixedToMonthly`) bundan geçer; kuruşsuz para
      biriminde küsurat `KESIRSIZ_TUTAR`.
    - Sabit giderin Türkiye'ye özgü alanı yabancı şubenin kaydına `YABANCI_GIDER_ALANI` ile reddedilir; o kalem için
      Ödemeler'e hatırlatıcı açılmaz: aday listesinde yok, `addFixedExpenseReminder` Ödemeler'in para kapısıyla reddeder.
      Hatırlatıcının ada göre eşlenmesi (`followedAmount`, `loadFixedForReminders().all`) yalnız Türk lirası kalemlerine
      bakar: aynı adlı Kenya kalemi Türkiye hatırlatıcısının tutarını ya da kayma uyarısını değiştirmez.
    - Harcamayı faturaya bağlayan yol (`writeCashOutInvoiceExpense`) Faturalar'ın kapısına taşındı (aynı ret metni).
    - "Tümü" Türk lirası gösterir (P4): Aylık harcamalar'ın yazılmamış kart harcaması uyarısı
      (`loadUnwrittenCardExpenses`) ve Zayi'nin AsilPOS ikram araması (`loadDayAsilposIkram`) "Tümü"de yalnız ana para
      birimli şubelere bakar (Kenya günü P12'den beri kabul edilir; "Tümü" yine yalnız ana para birimli şubeler).
    - Zayi kaydı tutar taşımaz: zayi eyleminin para kapısı kaldırıldı (tipin kapısı sürer); geç kayıt ve silme isteği
      de para kapısından geçmez (0.136.0).
    - Gelir-gider'in elle hücresi (`setPnlCell`) yabancı para birimli şubenin sabit giderine (`fixed:<id>`,
      `stopaj:<id>`) hangi kapsamda olursa olsun `YABANCI_SABIT_HUCRESI` ile reddedilir (P10a'nın açığı).
    - Sabit gideri durdurma ve silme, yatırımı silme de P10c'den beri `ayniParaKaydi`'den geçer (aşağıda "Para kapıları").
    - Maaşlar'ın eylemleri (`saveStaff`, `endStaff`, `deleteStaffVersion`) `paraYazilir("/panel/personel")` ile kapalı
      kaldı.
  - **İstisnalar (`// para-ağacı:`, 11 satır):** maliyet modeli (`loadModel`) yalnız kalem, harcama ve zayi için okunur
    (Sabit giderler, Aylık harcamalar, Zayi & ikram, `convertFixedToMonthly`; Kayıp önleme yabancı şubede modeli hiç
    yüklemez: beş satır); kira stopajı oranı bordro kurallarından (üç satır); KDV alanının örnek tutarı yalnız
    Türkiye'de çizilir; sabit giderin hatırlatıcısı Ödemeler'in Türk lirası cümlesiyle, yabancı şubenin kaleminde
    hatırlatıcı yok (iki satır).
  - **Borçlar:** Genel bakış'ın ikram içgörüsü yabancı şubede hâlâ düşer (P10a'nın ekranı, bu işte değişmedi); zayi ve
    ikramın maliyeti şubenin para biriminde reçete fiyatı ister (P7). Şube karşılaştırma (iki para birimi bir tabloda)
    ve İşçilik / ciro (ülkeye göre bordro) P11'den sonra da kapalı; Kaçak raporu P12'yi ve stoğu bekler (mağazada PN13'te
    açıldı, aşağıda). Sesli asistanın bu ekranlara ait araçları (zayi; kaçak raporunun yalnız miktarı) PN08'de açıldı
    (aşağıda).
- **Kaçak raporu mağazada (PN13, K-13).** Kayıt kafede `para`, mağazada `hazir` (`perakende` sınıfı, Bugün'ün KP-56
  kuralı): yabancı para birimli mağazada rapor mağazanın sayımlarından, kasanın beklenen stoğuyla fark ürünün alış
  maliyetiyle, şubenin para biriminde (`seciliPara`; KES kuruşsuz; mağaza bileşeni tl ailesine ulaşmaz:
  `tests/kacak-magaza.test.ts`). Yabancı para birimli kafede kapalı kalır (Türk lirası reçete). Rapor tipe bağlı değil;
  bölüm sekmeleri de tipi verir (`sectionTabsFor`): mağazada Raporlar'ın sekmeleri Kaçak raporu ve Kayıp önleme. Türkiye
  görünümü (Tuzla, Marina, "Tümü") önceki sayfanın çizimiyle bayt bayt aynı (`tests/kacak-magaza-db.test.ts`). Yükleme
  iskeleti şubeyi bilmez: açıklaması iki ekranın ortak cümlesi ("Şubenin ay sonu sayımıyla beklenen stok arasındaki
  fark."), "Nasıl çalışır?" yok, sekmelerin yerinde aynı boyda iskelet (20 Aralık 2026; önce mağazada bir an kafenin "TL
  olarak"ı ve dört sekmesi görünüyordu). Ayrıntı
  [RAPORLAR.md › Mağazada](RAPORLAR.md#mağazada-pn13-17-aralık-2026).
- **KDV hariç ciro ve kayıtlı giderlerle kâr (P11, 0.92.0).** Genel bakış ve Gelir-gider yabancı para birimli şubede
  ayın KDV hariç cirosunu ve "kayıtlı giderlerle" kârı şubenin para biriminde çizer; Satışlar değişmedi (notu KDV hariç
  cironun nerede olduğunu söyler). Türkiye görünümü (Tuzla, Marina, online, "Tümü") ve motorun Türkiye yolu değişmedi
  (aşağıda "Türkiye").
  - **Kural (KDV hariç ciro):** oran Ayarlar'dan değil şubenin ülkesinden: `ulkeStandartKdv(country)`
    (`src/lib/sube-tipi.ts`; ülkenin vergi tablosundaki varsayılan kodun oranı, Kenya B → 0,16; Türkiye ve vergi tablosu
    olmayan ülke null). Veri kümesi yalnız yabancı kapsamda `Dataset.yabanciKdv = { oran }` verir
    (`src/server/data/dataset.ts`); motorun `posNet`'i onu görünce `yabanciPosNet`'e döner (`src/lib/calc/engine.ts`).
    Günün KDV'si kasanın dökümüdür (`z.vat[]`; kasa deposunun hesap sözleşmesi §6): dökümün Σ(matrah + KDV)'si günün
    cirosunu ±0,01 tutuyorsa matrah dökümden (Türkiye'deki `dayVatOf` kuralı). Dökümsüz ya da tutmayan gün
    `r2(gün cirosu ÷ (1 + oran))`; ay günlerin toplamıdır. Ciro ay bilgisinden (elle) geliyorsa ayın tamamı aynı oranla
    bir kez. Hesap iki ondalıkla (hesap kuralı sürümüne bakmadan; KES gösterimde kuruşsuz). Ülkenin oranı bilinmiyorsa
    KDV hariç ciro ve kâr hesaplanmaz (null), ekranlar P10a'nın notunu gösterir; Ayarlar'ın Türk oranı yabancı şubeye
    asla uygulanmaz.
  - **Hizmet (karaoke) ayrımı yok:** Türkiye'nin hizmet KDV'si (%20) yabancı şubeye uygulanmaz; hizmet tutarı da
    ülkenin standart oranıyla bölünür. Gerekçe: dökümü olan günde hizmet kendi kodunun oranıyla zaten dökümdedir; panelin
    o ülke için ayrı hizmet oranı yoktur; yabancı şubenin satış satırı HİZMET işaretlenemez (P7). 0 saymak KDV'yi eksik
    gösterirdi.
  - **Kasanın günleri:** fiziksel şubenin kasası AsilPOS'tur (yeni şube ModPOS seçemez), yani kasa raporlarının günleri
    gün gün yola girer (`tillMonths`'un kasaları); değilse veri kümesi yabancı şubeyi o listeye ekler (Türkiye ve "Tümü"
    için liste değişmez). Döküm (`vat`) yalnız AsilPOS'un gün sonundan gelir: geçiş günü yazılmış ve günü kabul edilmiş
    kasada. Kenya'nın günü P12'den beri kabul edilir: geçiş gününden sonraki günler kasanın dökümünden okunur (kod
    değişmedi), önceki günler oranla bölünür (testler dökümü fikstürle yazar).
  - **Kâr tanımı:** "Kâr / zarar (kayıtlı giderlerle)" = KDV hariç ciro − Gelir-gider tablosunda o şube için gösterilen
    gider satırlarının toplamı: şubenin kendi sabit giderleri (`fixed:<id>`, açık gün oranıyla) ve aylık harcamaları
    (`expense:<id>`, nakit malzeme alımı dahil). İşletme geneli kalem sayılmaz (yabancı şubenin verisine zaten gelmez).
    Not: "Mal stoğunun değişimi ve bordro dahil değil; maaşlar Aylık harcamalar'a yazıldıysa girer." Motorun `profit`'i
    kullanılmaz (Türk lirası mal maliyeti, Türkiye bordrosu, komisyon). Hesap tek yerde: `yabanciKar`
    (`src/lib/yabanci-rapor.ts`); Genel bakış'ın kartı ve Gelir-gider'in satırı onu çağırır, iki ekran aynı ayda aynı
    sayıyı verir. Ciro yok ama gider varsa kâr −gider (Türkiye tablosundaki gibi), ikisi de yoksa yazılmaz.
  - **Genel bakış:** "Net satış (KDV hariç)" kartı (alt yazısı KDV dahil ciro; dökümü POS cirosu, KDV ve "Nasıl bulundu":
    kaç gün kasanın dökümünden, kaç gün ülkenin oranıyla ya da ay bilgisinden) ve "Kâr / zarar (kayıtlı giderlerle)"
    kartı (dökümü KDV hariç ciro, sabit giderler, aylık harcamalar; Gelir-gider'in satırlarına bağlanır). Kartlar
    Türkiye kartlarının bileşenleri (`Stat`, `ParaStatBreakdown`, değişim rozeti); dökümler `genel-bakis-yabanci.ts`.
  - **Gelir-gider:** KDV dahil POS satırının altında "Aylık ciro (KDV hariç)", en altta "Kâr / zarar (kayıtlı
    giderlerle)" satırı (zarar kırmızı, kâr yeşil: Türkiye tablosunun biçimi), yıl sütunu toplamla. Başlık açıklaması,
    "Nasıl hesaplanır" metni ve not yeni duruma göre; ⌘K "Kâr / zarar" çapası (`#kar-zarar`) tabloya iner.
  - **Kapalı kalanlar (gerekçe):** ay sonu tahmini ve kâr hedefi (tahmin Türkiye bordrosu ve mal maliyetiyle kurulur;
    `YABANCI_KAR_HEDEFI`, `saveProfitTarget` reddeder); başabaş ve brüt marj (Genel bakış ve Sabit giderler; mal maliyeti
    Türk lirası reçete ve faturadan; mağazada brüt marj PN12'den beri alış fiyatıyla, aşağıda); Şube karşılaştırma (lira ile şilin aynı tabloda toplanamaz; "para"da); İşçilik /
    ciro (ülkeye göre bordro yok; "para"da). Özet e-postaları, dışa aktarım ve muhasebe paketi yabancı şubede bugünkü gibi kapalı (`cikti-para`); asistanın ve Claude bağlantısının ay özeti PN08'de bu kuralla açıldı (aşağıda).
    Sabah ve haftalık özet PN09'dan beri yabancı kasanın ayrı e-postasıyla, şubenin parasıyla açık (en sonda "PN09").
  - **Türkiye:** `posNet`'in Türkiye yolu satırı satırına aynı; yabancı yol yalnız `yabanciKdv` varken çalışır. Tuzla,
    Marina, online ve "Tümü"nün Genel bakış ve Gelir-gider çizimi taban dalla bayt bayt karşılaştırıldı (P10b'nin
    betiği, Kenya verisi yokken ve varken) ve para altını değişmedi.
  - **İstisnalar (`// para-ağacı:`):** sayı değişmedi; Türkiye görünümünün satırlarındaki "P11" ibareleri gerçek nedene
    çevrildi ("ülkeye göre bordro", "mal maliyeti", "Türk KDV'si").
  - **Testler:** `tests/yabanci-kdv.test.ts` (oran, gün gün yol, ay bilgisi, oranı bilinmeyen ülke, Türkiye yolu, kâr ve iki
    ekranın aynı sayısı) ve `tests/yabanci-kdv-db.test.ts` (sunucu çizimi: ay bilgisiyle ve kasanın gün dökümüyle elle
    hesaplanan sayılar, Tuzla ve "Tümü" bayt bayt aynı); P10a'nın `tests/yabanci-rapor-db.test.ts` beklentileri yeni
    nota göre.
- **Para kapıları (P10c, 0.92.2).** P9, P10b ve P11'in bıraktığı kapılar; ekran sınıfı değişmedi, göç yok. Kural her yerde
  şubenin para biriminden (`anaParaSubesi`, `yabanciParada`); ülke ya da para birimi sabiti yok, metin para biriminin adını
  tablodan söyler (`paraBirimiAdi`). Tuzla, Marina, online ve "Tümü"nün sunucu çıktısı ve eylem sonuçları taban dalla
  aynı (aşağıda "Türkiye").
  - **Menünün fiyatı ana para biriminde:** ürünün satış fiyatı (taban) ve panelin şube fiyatı satırları Türk lirasıdır;
    şubenin kasası yalnız kendi para birimindeki fiyatı satar (P9). `yabanciMenuSubesiHatasi` (`src/lib/menu/branches.ts`)
    para birimi ana para birimi olmayan şubeyi reddeder: `setSaleItemBranches` böyle şubeyi kalemin menüsüne almaz (ürün
    kartı, Yeni ürün, yeni ürün önerisinin onayı; P5-Ş1 tabanı o şubeye kendi fiyatı diye yazardı), çıkarmak serbest; şube
    fiyatı (`setBranchPrice`, `applyBranchPrices`, `setPanelBranchPrice`) ve sabitleme (`pinBranch`) ekranın para
    kapısından sonra aynı denetimden geçer: ekran sınıfı "hazir"a geçse de durur. Anı gelmemiş satırı iptal ve sabitlemeyi
    geri alma tutar yazmaz, serbest. Yeni ürün penceresi ve öneri onayı böyle şubeyi önermez; ürün kartının şube listeleri
    (`urunKartiSubeleri`) onu yalnız kalem orada menüdeyse gösterir (çıkarılabilsin). Kartta kalan böyle şubenin satırı
    lira tabanını göstermez: şubenin yürürlükteki kendi fiyatı kendi para biriminde (`yabanciSubeFiyati`, kasanın menüsüyle aynı
    kural), yoksa "fiyat girilmemiş"; "Şube fiyatı" düğmesi yok. Siteye bağlı kalemde sitenin satırı okunamadıysa ya da şube fiyatları henüz alınmadıysa "—". Toplu
    değiştir'in Şube listesinde de böyle şube yok (önceden lira tabanıyla önizleniyor, kayıt reddediliyordu).
  - **Sabit gider ve yatırım:** `endFixedExpense`, `deleteFixedExpense`, `deleteInvestment` kaydın şubesiyle
    `ayniParaKaydi`'den geçer: kaydın para birimi seçiminkiyle aynı olmalı (Tuzla ya da "Tümü" seçiliyken Marina'nın ve
    işletme genelinin kaydı bugünkü gibi; kaydı olmayan kimlik bugünkü gibi). Silmede kapı işlemden önce: arada kalemin para birimi
    değişmez (yalnız aynı para birimli şubeye taşınır, kalemi olan şubenin para birimi kilitli).
  - **Harcama:** geri almada kasadan çıkan satır yalnız aynı para birimli şubedeyse bağlanır, değilse kayıt bağsız döner
    (bağlı kaydın tutarı kasanın düzeltmesiyle yazılır). Harcamanın KDV'sine yabancı şube kapısı yok, bilerek: yabancı
    şubenin harcaması Vergi'nin KDV zincirine ve muhasebe paketine girmez (`paraBranchWhere`), Kasa raporu'nun "Kasadan
    çıkan" penceresi KDV'yi şubenin para biriminde (küsuratıyla) alır ve bağlı harcamaya yazar. İlk hâlde eklenen kapı
    (`YABANCI_FIS_KDV`) bağımsız incelemede kaldırıldı: Kenya kasasının KDV'li harcaması Aylık harcamalar'da silinince
    "Geri al"ı reddediyordu (`tests/para-kapilari-db.test.ts`).
  - **Toplu atama:** açılış öncesi kayıtlar (işletme geneli, Türk lirası) yabancı para birimli şubeye atanmaz
    (`applyBackfill`, `backfillForeignTargetText`). 20 Aralık 2026'dan beri önizlemenin hedef listesinde ve varsayılan
    hedefte de yabancı para birimli şube yok (`backfillHedefleri`; ilk açılan şube yabancıysa varsayılan listenin ilki);
    yabancı şube yokken liste ve varsayılan aynı (`tests/gerekceli-artiklar-db.test.ts`).
  - **Para kaydı kilidi (`paraKaydiVar`):** tutarlı ödeme hatırlatıcısı ve perakende içe aktarmanın ömrü dolmamış taslağı
    da sayılır (`canliTaslakKosulu`, `src/server/perakende/ice-aktarma.ts`: önizlemesi 24 saatten yeni, `bayatKosulu`'nun
    tersi). Sayılmayanlar ve gerekçesi kodun yorumunda: tutarsız hatırlatıcı, ömrü dolmuş taslak (uygulanamaz, yeniden
    önizlenemez, atılacak yolu yok; sayılsaydı önizlenip uygulanmamış dosyası olan kayıtsız şubenin ülkesi hiç
    düzeltilemezdi), uygulanmış ya da geri alınmış aktarma (ürünleri katalog kilidinde), kasa işaretleri (ürünün Türk lirası fiyatı), sürümlü ayarlar (şubeye bağlı tek sürümlü
    ayar POS oranı; şube ayarı grupları tutar taşımaz).
  - **Sabit giderler özeti:** yabancı şubede personel bölümünde kendi kalemi yoksa "Personel giderleri" parçası çizilmez
    (toplam aynı).
  - **Türkiye:** P10b'nin betiği P10c için genişletildi (ürünler, ürün kartı, fiyatlar, şubeler; menü, fiyat, toplu atama,
    kasa bağlı geri alma eylemleri): Kenya şubesi yokken 135 çıktı bayt bayt aynı; Kenya şubesi varken eylem sonuçları ve
    tablolar aynı, fark yalnız Onaylar'ın yeni ürün listesinden ve ürün kartının şube listelerinden Kenya şubesinin
    düşmesi. Para altınları ve fikstürler değişmedi.
  - **Testler:** `tests/para-kapilari.test.ts` (metinler, liste kuralı, kapıların kaynaktaki yeri) ve
    `tests/para-kapilari-db.test.ts` (eylemler gerçek veritabanında; fiyat eylemleri ekran sınıfı geçici "hazir"ken de;
    Kenya kasasının KDV'li harcaması silinip geri alınır); kilit `tests/sube-tipi-db.test.ts` (ömrü dolmuş taslak
    kilitlemez, 23 saatlik taslak kilitler).
  - **Bilerek kalanlar:** ülke kilidiyle yazım arasındaki pencere (kayıt yazan her yolun şube satırını kilitlemesi
    gerekir); kurulu kasada iş türü kilidi (para kapısı değil); KP-51'in (b) bilgi kartı.
- **Kasanın günü (P12, 0.93.0).** Kabul kapısı (`GUN_KABUL_PARA_BIRIMLERI`, `src/lib/asilpos/day.ts`) şube açılabilen para
  birimlerinin kendisidir (`SUBE_ACILABILIR_PARA_BIRIMLERI`; aynı dizi, ayrı liste yok). Ana para birimi olmayan her şube
  aynı yoldan geçer; ayrım şubenin para biriminden ve ülkesinden, Kenya sabiti yok, para dönüşümü yok, göç yok.
  - **Alım:** tanınmayan kod (USD) 503 `currency_not_ready`, şubeyle uyuşmayan (alansız, yani TRY sayılan gövde dahil) 409
    `currency_mismatch`, kesirsiz birimde küsuratlı tutar 400 `invalid` + alanın yolu (`posDayTutarlari`, `kesirAsar`; ödeme iptalleri ve önceki gün iadeleri dahil, KDV dökümü hariç). Ayrıntı [ASILPOS.md › Para birimi](ASILPOS.md#para-birimi-kp-8-9-aralık-2026).
  - **Otomatik kasa raporu:** notun tutarları (açılış farkı, kasa zinciri, mobil paranın notu), düzeltmenin ve elle
    girilmiş rapora yazılan cihaz alanlarının işlem geçmişi günün şubesinin biçimiyle (`day.para`; Türkiye'de bugünkü
    Türk lirası işlevleri). Ülkesi TR olmayan şubede (`turkiyeCihaziOf`, Şube ayarları'nın cihaz listesiyle aynı ayrım)
    gelmeyen Banka POS (Pavo) ve yazarkasa belgesi eksik sayılmaz, notta ve e-postada boşluk diye yazılmaz, gün sonu
    fotoğrafı istenmez (`AsilposPhotoNeed.istenmez`: fotoğrafsız gün tamam; Kasa raporu fotoğraf kartını çizmez); gelirse
    bugünkü kural işler. Mobil paralı şubede rapor mobil parayı ödemelerden doldurur ([KASA-RAPORU.md › Mobil para](KASA-RAPORU.md#mobil-para)).
    Türkiye'nin günü: cihaz bayrağı ve mobil para anahtarı hiç eklenmez, `auto_values` ve birleştirme bugünkü gibi.
  - **Gün sonu e-postası:** cihaz bölümü yabancı şubede yalnız gelen cihazı ve istenen ya da eklenen fotoğrafı yazar; hiçbiri
    yoksa bölüm yok (`DayEndMail.turkiyeCihazi`).
  - **Kasa raporu sayfası:** yabancı para birimli şube seçiliyken sayfa şube sormadan o şubenin kasasıyla açılır (e-postanın
    bağlantısı oraya gider). Önceden soru "Tümü"nün listesiyle (`toplamaSubeleri`, P4) kurulduğu için seçili Nairobi'de
    Tuzla ile Marina soruluyordu; şimdi soru yalnız seçim bir kasa değilken ("Tümü", online kanal) sorulur
    (`kapsamKasalari`), düğmeleri yine "Tümü"nün listesi. Türkiye şubelerinde ve "Tümü"de aynı.
  - **Satışlar:** AsilPOS'un ay satırları (kimliği eksi, `asilpos.days`) yabancı şubenin satır tablosunda salt okunur:
    Düzenle ve Sil yerine "AsilPOS · N gün" rozeti. Mağazada aşağıdaki görünüm çizilir.
  - **Ayarlar › AsilPOS kartı:** yabancı para birimli kasanın gün satırı Z tutarını yazmaz (kart Türk lirası biçimiyle
    çizer; "Tümü"de şilin lira diye görünmesin); bağlanmayan adlar listesi ve Bağla yerine tek satır: "Bu şubenin satırları
    ürüne bağlanmaz (<ülke> kataloğu ayrı)" (ülkenin adı tablodan). Türkiye kasalarının bölümü bugünkü gibi.
  - **Para sızıntısı taraması (CI):** `tests/para-sizinti-gun-db.test.ts`. Para altınının "verili" kurulumuna Kenya'nın
    gerçek imzalı günü alınır ve gün sonu işi koşar; Kenya denetimi aynı beklentiyle ve aynı fikstürlerle koşar (Tuzla,
    Marina ve "Tümü" Türkiye altınıyla bayt bayt aynı; altınlar yeniden üretilmedi). Nairobi seçiliyken kataloğun
    seçiciye bağlı her çıktısı (`kapsamdaCalistir`), Kasa raporu, Satışlar, Genel bakış ve Gelir-gider ekranları, kasa
    raporunun notu, eksikler, işlem geçmişi ve gün sonu e-postası "₺" ya da " TL" yazmaz. Genellik bekçisi: günü kabul
    edilen, ana para birimi olmayan her para biriminin fikstürü olmalı.
  - **Bilerek kalanlar:** haftalık özetin kasa geçmişi, ana sayfa görevleri, kıyas kartı ve yönetici
    raporu Türk lirası; zam bildirimi; kasa farkı toleransı (1 ana birim, sözleşmede "1 TL"); ay sonu tahmini,
    kâr hedefi, başabaş (kart komisyonu PN06'da geldi); ÖKC'siz şubede yazarkasadan geçmeyen satışın
    anlamı ve gün ayrıntısının "Yazarkasa ve KDV" başlığı; perakende kataloğuna bağlama. Taramanın izin listesi (gerekçeli,
    kullanılmayan girdi testi düşürür): motorun personel hücresinin notu ve Bugün'ün kasadan faturalı alım özeti; ikisi de
    ham sunucu verisi, yabancı şubenin ekranına ve yanıtına ulaşmaz.
  - **Yabancı şubenin artıkları (P12'den sonra):** (1) Fotoğraf okumasının sistem istemi `systemFor(para)`
    (`src/lib/photo-read/prompts.ts`): sayı kuralının para işareti cümlesi kasanın (fişte seçili fiziksel şubenin) para
    biriminden, fişte basılı işaretler tablosu `FISTEKI_PARA_ISARETLERI` (her para biriminin satırı tür kaydıyla
    zorunlu); okumanın denetim metinleri (`normalizeZ`, `normalizeOkc`, fişte `normalizeReceipt`) aynı şubenin biçimiyle
    (`subeParasi`). Ana para biriminde `SYSTEM`'in kendisi (SHA-256 testle sabit). Şube kütüğü yalnız gereken yerde okunur
    (`fotografParasi`, `src/server/photo-read/read.ts`): kasa fotoğrafında kasanın satırı (önceki Z'nin şubesi de; sorgu
    sayısı değişmedi), fişte kişinin şubesi (`kayitParasi`) ya da seçili şube (`seciliPara`; Panel asistanının yüklemesinde ekranın
    şubesi, aşağıda PN10 › Fiş fotoğrafı), kütük isteğin belleğinden.
    Fişin "alışılmadık büyük tutar" eşiği (`LARGE_RECEIPT`) para birimine göredir: Türk lirasında 20.000, Kenya şilininde
    60.000; tabloda olmayan para biriminde uyarı çıkmaz. Kalanlar: sayı biçimi kuralı (binlik ".", ondalık ",") Türkiye
    fişinindir; "KDV toplamın %20'sinden fazla" denetimi Türkiye'nindir. Sohbete eklenen fişin okunuşu (`src/server/assistant-ops/receipt.ts`) PN10'dan sonra şubenin
    parasında (aşağıda PN10 › Fiş fotoğrafı).
    (2) Sesli okunuş (`paraOkunur`) ana para birimi dışındaki tanınan para biriminde işaretin yerine adını
    `PARA_BIRIMI_GRUP_ADI`'ndan (`paraBirimiAdi`) okur; kodda para birimi sabiti yok. (3) "120 ₺ fazla / 30 ₺ az" yardımcısı
    tek: `moreLess` (`src/lib/okc-z.ts`; kasa raporunun kart satırı da onu kullanır). Gün sonu e-postasının `diffWord`'ü
    ("120,40 ₺ eksik", kuruşla, "tutuyor") ve asistanın `diffWord`'ü ("eksik 120,4 ₺", 1 birimin altı "tuttu") ayrı kalır:
    eşikleri ve söz dizimi bilerek farklı, ikisi de testle sabit. (4) "AsilPOS'tan doldur" mobil paralı şubede mobil parayı
    otomatik raporun kuralıyla (`autoMobileOf`, artık `src/lib/asilpos/prefill.ts`'te; gün sonu ondan alır) doldurur
    ([KASA-RAPORU.md › Mobil para](KASA-RAPORU.md#mobil-para)). Mobil para alanını çizmeyen form (özelliği kapalı
    şube) onu ne doldurur ne farklı sayar (`cizilenAlanlar`, `src/lib/photo-read/kasa.ts`). Testler
    `tests/para-artiklari.test.ts`, `tests/asilpos-doldur-mobil-db.test.ts`, `tests/foto-sube-parasi-db.test.ts`.
- **Yabancı şubenin dört küçük gösterim açığı (PN04).** Kural şubenin profilinden (vergi kodu, para birimi, ülke), Kenya
  sabiti yok; Türkiye şubelerinde ve "Tümü"de çizim değişmez.
  - **Gün ayrıntısında vergi kodu:** ayrıştırıcı `z.vat[].code`'u saklar (`vatLineSchema`; bozuk kod yok sayılır, satır
    kalır; kodsuz satırda anahtar eklenmez, döküm gün özetine girmez). Yöneticinin gün görünümünde ve gün sonu e-postasında
    kodlu satırın etiketi kodu orandan önce taşır ("KDV C %0", "KDV E %0": aynı orandaki iki satır ayırt edilir; önceki
    gün iadeleri bölümü ve muhasebe paketiyle aynı sıra); kodsuz satır "KDV %10". Bozuk kod düşer, yolu günlüğe yazılır
    ("z.vat.2.code"). PN04'ten önce kabul edilmiş günün dökümünde kod yoktur (kasa günü yeniden gönderince gelir); Kasa
    gün kartında satır anahtarı sıra numarasıyla (kodsuz eski günde iki "KDV %0" çakışmaz).
  - **Ayarlar › AsilPOS kartı:** "Tümü"de her kasa kendi bölümünde yalnız kendi bağlanmamış adlarını listeler
    (`loadAsilposCard` şubeye göre okur); yabancı kasanın bölümünde liste yerine P12'nin tek satırı. Kod gerekmedi.
  - **Gelir-gider ve Sabit giderler (yabancı şube):** kod gerekmedi. Satırı çizilmeyen personel gideri (eski kayıt; bugün
    yabancı şubeye personel yazılamaz) taban dalda da ay sütunu açmıyor (verisi olmayan ay sütun olmaz); Sabit
    giderler'in boş "Personel" parçası P10c'de kalkmıştı. İkisini de DB testi sabitler.
  - **Şube ayarları:** Paraşüt kartının açılmadığı şubede (`ayarKartiTipteAcik("parasut")`, ülkesi TR olmayan) yerinde
    eylemsiz "Fatura ve muhasebe bağlantısı: bağlı değil, isteğe bağlı" kartı (KP-51 b; sahibin kararı S-07); ülkenin adı
    ve para birimi şubenin profilinden.
  - **Testler:** `tests/gun-ayrinti-vergi-kodu.test.ts`, `tests/kenya-gosterim-db.test.ts` (Tuzla, Marina ve "Tümü"
    beklentileriyle).
- **Önceki gün iadeleri (PN05; KP-17'nin ciro ve KDV adımı).** Mağaza kasasının önceki günlerin fişinden yaptığı iade
  (gövdenin `iadeler` bloğu, [ASILPOS.md › Önceki gün iadeleri](ASILPOS.md#önceki-gün-iadeleri-iadeler-kp-17-12-aralık-2026))
  Gelir-gider'de ve Genel bakış'ta cirodan ve KDV'den düşülür. Kural ülkeden bağımsızdır; göç yok, para dönüşümü yok.
  - **Hangi ay:** iadenin yapıldığı günün ayı. Gerekçe: hesap sözleşmesi §5 (iki depoda SHA'lı, değişmedi) iadeyi
    iadenin yapıldığı günün gövdesine koyar ve "asıl günün cirosu ve gövdesi değişmez" der; kapanmış bir ayın Z'si ve
    beyanı sonradan değişmez. Satışlar'ın bandı ve muhasebe paketinin iade sekmesi de iadeyi o günün ayında sayar.
  - **Hangi günler:** Z'si ayın cirosuna giren günler (kasa raporu ya da AsilPOS'un yedek satırı; `tillRows`). Raporu
    olan günde iade AsilPOS gününden raporun satırına geçer (KDV dökümü gibi): rapor Z'yi düzeltse de iade o günündür ve
    bir kez sayılır. Okunamayan blok (`{ okunamadi }`) sayılmaz (gün sonu e-postası ve otomatik rapor bunu zaten söyler).
    Okuma belge listesi olmadan yapılır (`iadeler - 'docs'`; liste günde 2000 belgeye dek uzar ve model her yüklemede
    bütün geçmişi okur), blok yine gövdenin şemasıyla (`iadelerOf`) denetlenir.
  - **Ay bilgisi:** `TillMonth.iade` (`ayIadesiOf`, `src/lib/cash-month.ts`): belge sayısı, toplam, dökümü tutan günlerin
    matrahı ve KDV'si (`known`) ve dökümsüz günlerin toplamı (`days`). Günün KDV dökümüyle (`dayVatOf`) aynı kural: döküm
    iadenin toplamını ±0,01 tutuyorsa matrah ve KDV dökümden; tutmuyorsa ya da boşsa gün ayrı, günün oranıyla bölünür.
    `posRevenue` (AYLIK CİRO, Satışlar'ın ay bilgisi) değişmez: satışın cirosudur. İadesiz ayda alan hiç yok.
  - **Motor:** `iadeOf` (`src/lib/calc/engine.ts`) yalnız ciro kasadan geliyorsa iade verir; ay bilgisinin cirosu elle
    yazıldıysa iade düşülmez (elle yazılan her zaman geçerlidir ve iadeyi içerip içermediği bilinmez). Dökümsüz günün
    oranı satış gününün dökümsüz oranıyla aynıdır: Türkiye'de Ayarlar'ın satış KDV'si, yabancı şubede ülkenin oranı;
    ülkenin oranı bilinmiyorsa matrah yok (KDV hariç ciro zaten yok). `posNet` iadeli ayda net = kuruş(satışın neti −
    iadenin matrahı), KDV = kuruş(Z − iade − net): iki sayının toplamı net ciroyu tutar. Ülke dökümü (`ulke`) satışın
    günlerini anlatır, değişmez. KDV hariç ciroyu okuyan her yer bunu alır: Gelir-gider'in "AYLIK CİRO (KDV hariç)"'i,
    kâr, oranlar, yıl kartları, şube karşılaştırma ve Vergi'nin satış KDV'si (`src/server/data/vergi.ts` `posNet().vat`).
    Yuvarlama `money.ts`'in `kurus`'uyla; iadeli ay ancak hesap kuralı sürümü 2'de olabilir (blok 12 Aralık 2026'da geldi,
    kapanmış ayda iade yok), sürüm kapısı gerekmedi.
  - **Gelir-gider:** AYLIK CİRO (KDV dahil – POS) Z olarak kalır; gösterilen aylardan biri iadeliyse altında "NET CİRO
    (KDV dahil – önceki gün iadeleri düşülmüş)" satırı (`IADE_NET_KEY`; hücrenin notu Z, iade, belge sayısı ve net; yabancı
    şubede tutarlar para işaretsiz, motor şubenin para birimini bilmez). Ayrı satır seçildi, AYLIK CİRO'nun kendisi
    değiştirilmedi: o hücre Satışlar'ın ay bilgisidir, elle yazılır ve kasaya döner; net yazılsaydı iki sayfa ayrışırdı.
    Yabancı şubenin tablosunda aynı satır ("Net ciro (KDV dahil – önceki gün iadeleri düşülmüş)") ciro satırının altında.
  - **Genel bakış:** Türkiye'de POS cirosu kartı Z'dir; dökümü KDV hariç ciro + KDV + önceki gün iadeleri (satırların
    toplamı POS cirosu), iadenin alt yazısında net ciro; kâr Gelir-gider'in kârıdır (iade düşülmüş). Yabancı şubede net
    satış kartı iade düşülmüş, alt yazısı net ciro (KDV dahil); dökümü POS cirosu − iade − KDV. Not cümlesi (`IADE_CIRO_NOTU`)
    yalnız iadeli ayda (Genel bakış) ya da yılda (Gelir-gider).
  - **Türkiye (sahibin 16 Aralık yetkisiyle seçilen öneri):** blok yalnız mağaza kasasından gelir (kasada profil
    `perakende` ve `iade` özelliği; panel ev ve yaşam perakende şubesinde onu açık gönderir). Türkiye'de de mağaza şubesi
    açılabildiği için kural Türkiye'nin iadeli ayında da işler: AYLIK CİRO aynı, KDV hariç ciro, kâr ve Vergi'nin satış
    KDV'si iade düşülmüş. Ülkeye göre ayırmak net ciro sözleşmesini (§5) iki türlü uygulamak olurdu. Kafede (Tuzla, Marina)
    blok hiç gelmez: iadesiz ayın her çıktısı bayt bayt aynı (para altınları ve `iade-kafe-sabit` testleri değişmedi).
  - **"Tümü":** iade şube şube çözülür, yalnız cirosu kasadan gelen şubelerinki toplanır ("Tümü" = Σ şube; şube
    görünümü ve Vergi aynı iadeyi görür). Bir şube cirosunu elle yazınca birleşik ayın kaynağı "manual" olur, birleşik
    kasa ayı da Z'si toplama girmeyen (ay ortasında başlayan) şubenin iadesini taşır: ikisine bakılmaz.
  - **Satışlar bandı ve öteki metinler:** bant iadenin satışların cirosuna girmediğini ve Gelir-gider'de bu ayın
    cirosundan düşüldüğünü söyler; net ciro sayısı Gelir-gider'in NET CİRO satırından gelir (tek kaynak; ciro kasadan
    gelmiyorsa sayı yok, "Gelir-gider'de düşülmez" der). Muhasebe paketinin iade notu ve Kasa'nın iade kartı aynı sözle.
    Kasa raporu metni (kasanın metniyle bayt bayt aynı) günün Z'si için "ciroya girmez" demeye devam eder.
  - **Ay sonu tahmini:** kod değişmedi. Tahminin q oranı (KDV hariç ÷ KDV dahil kasa cirosu, `ay-sonu.ts`) iadeli ayda
    iadenin matrahı kadar düşer: KDV hariç ciro iade düşülmüş, KDV dahil kasa cirosu Z; kalan günlerin KDV hariç
    tahmini de o oranla, yani bu ayın iade payı kalan günlere de yansır.
  - **Değişmeyenler:** Satışlar'ın satırları, muhasebe paketinin iade sekmesi ve Kasa Z sayfası,
    satış listesine dayanan Genel bakış rakamları (ürün satışları, brüt kâr: iade ürüne bağlanmaz), günlük ortalama ciro
    (satış), banka POS komisyonu ve kartlı oran (kart işleminin komisyonu iadeden etkilenmez; aşağıda "Kart komisyonu").
  - **Testler:** `tests/iade-ciro.test.ts` (ay bilgisi, yabancı ve Türkiye yolu, elle ciro, oranı bilinmeyen ülke, iki
    dökümün toplamı) ve `tests/iade-ciro-db.test.ts` (sunucu çizimi: Nairobi'nin iadeli günü, elle hesaplanan sayılar,
    Tuzla ve "Tümü" bayt bayt aynı; Marina'nın iadesi modelde).
- **Kart komisyonu (PN06, K-09).** Yabancı para birimli şubenin Satışlar'ı "Kart komisyonu" kartını çizer, şubenin
  parasıyla; not artık "POS komisyonu bu şubede gösterilmez" demez, komisyonun kuralını söyler (`KART_KOMISYONU_NOTU`).
  Türkiye görünümü ve motor değişmedi; göç yok, para dönüşümü yok, ülke sabiti yok.
  - **Kural:** komisyon = kasa raporlarındaki banka kartı × şubenin POS oranı (Şubeler; o ayın sürümü), kuruşa
    (`yabanciKartKomisyonu`, `src/lib/yabanci-rapor.ts`). Hesap motorun banka POS komisyonudur (`posCommission`; hesap
    sözleşmesi §10): Türkiye'nin Gelir-gider ve Satışlar'ındaki kasa kartlı ay kuralı, ayrı formül yazılmadı. Kart yalnız
    banka kartıdır: mobil para (M-Pesa) Diğer'in içindedir, karta girmez.
  - **Kart tutarı bilinmiyorsa komisyon yok:** ayın cirosu ya da kartlı oranı elle yazıldıysa motor kasa kartını
    kullanmaz (Türkiye'deki kural) ve Türkiye'de kartsız ay formülüne döner: Ayarlar'ın Türk komisyon oranı × kartlı oran.
    Ayarlar'ın Türk oranları yabancı şubeye uygulanmaz (P11'in kuralı); kart "–" ve nedeni ("ciro ya da kartlı oran elle
    yazıldı ya da rapor yok") yazılır. Şube Şubeler'in oran tablosunda yoksa motor yine Ayarlar'ın oranına döner; o
    durumda da komisyon yok. Satışı olup kartı olmayan ayda kart 0, komisyon 0'dır (bilinmiyor değil).
  - **Önceki gün iadeleri:** kart tutarından düşülmez, Türkiye'de de düşülmüyor. Komisyon satışın kart işleminden kesilir;
    iadede bankanın komisyonu geri verip vermediği sözleşmeye bağlı. Kartlı oran da satışın oranıdır (kart ÷ Z; iade iki
    alana da girmez). Bu kuralı değiştirmek Türkiye mağazasının çıktısını da değiştirir: ürün kararı.
  - **Kapsam dışı:** komisyon yabancı şubenin kârına (kayıtlı giderlerle, P11) girmez; iki not da bunu söyler (Satışlar:
    "Kâr / zarara girmez."; Gelir-gider: "Kart komisyonu Satışlar'da; kâra girmez.", Türk kuralıyla gösterilmeyenlerin
    listesinden ayrı). Gelir-gider'in satırları değişmedi. Satırlara dağıtılmaz (yabancı satır tablosunda komisyon sütunu yok). Şubeler'in POS oranı ipucu ülkesi TR
    olmayan şubede yine nötr cümledir.
  - **Testler:** `tests/yabanci-kart-komisyonu.test.ts` (kural, şubenin oranı, kuruşlu tutar ve ekrandaki biçimi, yıl
    ortasında değişen oran sürümü, elle ciro, elle kartlı oran, kartsız ay, oran tablosunda olmayan şube, notlar) ve
    `tests/yabanci-kart-komisyonu-db.test.ts` (sunucu çizimi: elle ciroda "–", kasa kartıyla 70.000 × %1,5 = 1.050 KES,
    M-Pesa karta girmez, Tuzla ve "Tümü" Satışlar'ı bayt bayt aynı).
- **Mağazanın Satışlar'ı (0.128.0).** Yabancı para birimli şubenin iş türü perakendeyse P10a'nın satır tablosu yerine
  `MagazaSatislari` çizilir (`src/app/panel/satislar/magaza-satislari.tsx`, tablo `magaza-satis-tablosu.tsx`); yurt dışı kafesi
  ve Türk lirası mağazası bugünkü görünümde.
  - **Gruplama** (`src/lib/perakende/satis-gruplari.ts`, saf): satırın katalog ürününe bağlı günleri (`perakendeBaglari`)
    ürün kimliğiyle toplanır, kasanın gönderdiği ada bakılmaz ("ad" ve "ad · nitelikler" aynı çeşit). Ad, nitelik ve stok
    kodu katalogdan (`src/server/perakende/satis-urunleri.ts`; fiyat ve maliyet okunmaz). Kimliksiz kalan (birleşik eski
    satır, hizmet, katalogda olmayan kimlik, elle yazılmış eski satır) "Bağsız satırlar"da; iki bölümün toplamı ayın toplamı.
    Okuma sorgusu ve veri kümesi değişmedi.
  - **Elle satır yok:** geçiş günü boşken "kasa kurulup geçiş günü girilince dolar" boş durumu (asıl yöneticiye
    şubenin konsol sayfasının düğmesi, öbürüne kimden isteyeceği); `saveLine` da mağazanın yeni elle satırını reddeder. Önceden yazılmış satır sayılır, silinebilir (silinen
    yeniden yazılamaz). Geçiş günü boşken kart komisyonu ve ay bilgisi formu, kasa raporlarından (form elle de) değeri varsa
    yine çizilir; sıfır ciro ve adet sayacı çizilmez.
  - **Elle satırın notu** ayın durumuna göre (`elleSatirNotu`): geçiş günü yokken ve ondan önceki ayda "ayın cirosu yalnız bu
    satırlardan", silmek önerilmez; geçiş ayında iki kaynak birlikte sayılır, yalnız geçiş gününden sonraki satış iki kez
    sayılabilir. Geçiş ayında elle satırların son günü kayda bakılmadan geçiş gününden önceki gündür (`magazaKapsami`,
    `src/lib/sales-coverage.ts`): geçiş günü sonradan girilse de kasanın o günden sonraki günleri sayılır. Kafelerin ve
    Türkiye'deki mağazaların kapsamı değişmedi.
  - **Metin:** `src/lib/perakende/satislar-metin.ts`, şubenin dilinde; sayı ve tutar şubenin yerel biçimiyle. Ay bilgisi formu
    kafeyle ortaktır, dilini sayfanın dil kökünden alır (`ay-bilgisi-metin.ts`; sayı kutuları da o dilde okunur, [DIL.md](DIL.md)).
  - **Testler:** `tests/satislar-magaza-cesit.test.ts`, `tests/satislar-magaza-urunu-db.test.ts`, `tests/yabanci-rapor-db.test.ts`.
- **Asistan ve Claude bağlantısının okuma araçları (PN08).** Hazır ekranlara karşılık gelen araçlar yabancı para birimli
  şubede (seçili ya da `sube` ile adıyla sorulan) açık, tutarlar şubenin para biriminde; kayıtları `cikti-para`'da `hazir`:
  `ay_ozeti`, `kasa_raporlari` (Claude bağlantısı, panel asistanı ve sesli asistan), `gunluk_satislar`, `asilpos_durumu`
  (panel asistanı), sesli asistanın `gelir_gider`, `kacak_kayip`, `zayi` ve `hatirlaticilar`'ı. Kural şubenin profilinden
  (`kapsamParasi`, `yabanciParada`, `subeYeri`, `Dataset.yabanciKdv`); Kenya sabiti yok, para dönüşümü yok, toplamlar
  `sumKurus` ile. Sesli asistan tutarı kapının biçimiyle okur ("777.777 Kenya şilini", `sesParasi`).
  - **Kapı:** MCP'nin `scoped`'u açık araca kapsamın biçimini (`para`) ve şube kütüğünü verir; Türkiye ve "Tümü"de
    `ANA_PARA_BICIMI`. Kapalı kalan araçlar (ürün kârlılığı, zam etkisi, tedarikçi, ödemeler, stok değeri, reçeteler,
    faturalar, neden düştü, fiyat önerisi …) bugünkü gibi `{ kapsam, kapali }` döner.
  - **ay_ozeti:** yabancı şubede ayrı cevap (`src/lib/mcp/answers/yabanci-ay.ts`): Genel bakış ve Gelir-gider'in o
    şubedeki rakamları, aynı yoldan. Ay: POS cirosu (Z), önceki gün iadeleri ve net ciro (PN05, yalnız iadeli ayda), KDV
    hariç ciro ve KDV (`posNet`, ülkenin oranıyla; hesap satırı "nasıl bulundu"yu gün sayısıyla yazar, bölen oranın
    ondalığıyla: %16,5'te "÷ 1,165"; ne dökümlü ne oranla gün varsa ayın toplamı cümlesi), şubenin sabit giderleri ve
    aylık harcamaları, "Kâr / zarar (kayıtlı giderlerle)" (`yabanciKar`) ve marjı; `not` ekranın notudur (`kdvHaricNotu`).
    Ciro girilmemiş ama giderli ayda kâr yalnız giderlerle (eksi gider, Genel bakış'ın kartıyla aynı sayı) ve uyarı bunu
    söyler ("kâr yalnız kayıtlı giderlerle bulundu, ciro sıfır sayıldı"). Yıl (`yil`): Gelir-gider'in yabancı tablosunun
    sütunları (bu aya kadar, cirosu, gideri ya da açık günü olan aylar) ve toplamı (boş hücre sayılmaz, hepsi boşsa
    null). Türkiye'nin cevabındaki mal maliyeti, bordro, reçeteye göre kâr, ay sonu tahmini, başabaş, en çok
    kazandıranlar ve uyarılar yoktur (ekranlarda da yok; mağazanın alış fiyatıyla brüt marjı yalnız ekranda, PN12). Cevap ülkenin oranını taşır (`kdvOrani`); oran bilinmiyorsa
    (null) KDV hariç ciro ve kâr null, ciro girilmemiş ayda ve yılın toplamında da (Genel bakış kâr kartını, Gelir-gider
    kâr satırını o zaman çizmez), uyarı söyler. Sesli kanalın dar biçimi `sesYabanciAyOzeti` / `sesYabanciYilOzeti`
    (`src/lib/kisisel-ucret.ts`): aynı izinli alanlar, mal maliyeti null, ay sonu tahmini yok; oran bilinmiyorsa not
    "kâr kayıtlı giderlerle" yerine oranın bilinmediğini söyler (`YABANCI_AY_OZETI_ORANSIZ_NOTU`,
    `YABANCI_YIL_OZETI_ORANSIZ_NOTU`). Türkiye'nin `monthSummary` ve `yearSummary`'si değişmedi.
  - **kasa_raporlari:** `cashReportSummary` biçimi zorunlu `para` ile alır (yukarıdaki kural); hesap satırları kapsamın
    para biriminde, tolerans "1 KES'ten küçük fark tutuyor sayılır" (`paraEki`). Rakamlar para biriminden bağımsız.
  - **gunluk_satislar, asilpos_durumu:** şubenin kasasından (Nairobi seçiliyken Nairobi'nin AsilPOS'u); kaynak metninin
    sonuna yalnız Türk lirası dışında " Tutarlar KES." eklenir (`tutarlarEki`). Yabancı kasanın satırları ürüne
    bağlanmaz (P7): satır "bağlı değil" sayılmaz, eşleşmeyen adlar listelenmez; ürüne bağlanmamış satır varken yalnız
    Ayarlar › AsilPOS kartının o kasa için yazdığı tek satır (`urunBaglantisi`: "Bu şubenin satırları ürüne bağlanmaz
    (Kenya kataloğu ayrı)."; ülkenin adı tablodan). Asistan bağlamayı önermez.
    `asilpos_durumu` "Tümü"de ana para birimindeki bütün AsilPOS kasalarını okur (`toplamaSubeleri`; eskiden yalnız ilk
    kasayı, adı da ayrı seçtiği için yabancı kasa sırada öndeyken Nairobi'nin kartı Marina'nın adıyla anlatılabilirdi):
    tek kasa varken çıktı eskisiyle bayt bayt aynı; birden çoksa `kasalar` her kasayı şube adıyla ve kendi kartıyla ayrı
    yazar, tutarlar kasalar arasında toplanmaz. Yabancı para birimli kasa "Tümü"ye girmez (para dönüşümü yok); kasalar
    birden çokken `ayriKasalar` onu yalnız adıyla anar (tutarsız, okunmadığını söyler), tek kasa varken altın gereği
    anılmaz, araç açıklaması "Tümü"nün yalnız ana para birimli kasaları okuduğunu söyler; "Tümü"de ana para birimli
    AsilPOS kasası yoksa yanıt "AsilPOS yok" der ve yabancı kasayı adıyla, ayrı durduğunu söyler.
    Kartın adı ve verisi aynı kimlikten (`asilposCard(branchId)`). Sınama: `tests/asistan-asilpos-tumu.test.ts`.
  - **Sesli asistanın araçları:** `gelir_gider`'in okuyucusu yabancı şubede ayı `yabanciAySummary`'den okur ve ayı
    `kayitliGiderlerle` işaretler; araç o zaman mal maliyetinin toplamını vermez (null) ve bilgisi kârın kayıtlı
    giderlerle olduğunu söyler. Ülkenin oranı bilinmiyorsa ay `kdvOraniBilinmiyor` da işaretlenir: KDV hariç ciro ve kâr
    toplamı null (dolu değer yokken toplam 0 değil null), bilgi oranın bilinmediğini söyler. `kacak_kayip` yabancı
    şubede yalnız miktar verir (`tutarsiz`): kalemin tutarı hammaddenin ana para birimindeki fiyatıyla bulunur, şubenin
    parası değildir. Kalemlerin seçimi ve sırası da miktara göre (`miktaraGoreKacak`: raporun bütün satırlarından, en
    büyük farktan; fiyatı olmayan kalem de girer); raporun kendi listeleri (`leaks`, `surplus`) Türk lirası değerine göre
    seçilir, Türkiye yolu onları okur (`src/lib/kacak.ts` değişmedi). Bağlantısı o para biriminde açık olan Kayıp önleme
    ekranına (`/panel/raporlar/kayip`; Kaçak raporu "para"da). `zayi` zaten tutarsız. `hatirlaticilar` yabancı şubede
    işletme geneli (şubesiz) hatırlatıcıyı okumaz (tutarı ana para biriminde); şubenin kendi hatırlatıcısı tutarıyla.
    Ödemeler ekranı o para biriminde kapalı (işletme geneli): araç bağlantı vermez, bilgi Ödemeler'i göstermez.
  - **Türkiye:** Tuzla, Marina, online ve "Tümü"nün bütün cevapları bayt bayt aynı (para altını yeniden üretilmedi,
    `para-altin-db` ve Kenya altınları geçer). `kasa_raporlari` Türk lirasında `ANA_PARA_BICIMI` alır: metin aynı.
  - **Bilerek kalanlar:** Kaçak raporu ekranı kafede "para"da (araç yalnız miktarı verir, `panelAdresi` Kayıp önleme'ye
    gider; mağazada ekran PN13'ten beri açık; sesli asistanın aracı mağazanın raporunu okur: ürünlerin adet farkı, tutar
    şubenin para biriminde yalnız yöneticiye, `panelAdresi` Kaçak raporu);
    `kasa_raporlari`'nın kaynak ve uyarı metinlerinde Türkiye'ye özgü sözler ("laffogato.net", "kafe kapalı olabilir");
    Ödemeler ekranı "para"da (sesli asistanın hatırlatıcıları yalnız şubenin kendi kaydı, bağlantısız).
  - **Testler:** `tests/asistan-yabanci-para.test.ts` (yabancı ay ve yıl özeti, iadeli ay, oranı bilinmeyen ülke ve
    cirosuz giderli ay, kesirli oranın böleni, gün sayısız döküm, sesli kanal, kasa raporunun hesap satırları, sesli
    asistanın dört aracı: oransız toplam, miktara göre kaçak, bağlantılar; panel asistanının iki AsilPOS aracında kartın
    tek satırı) ve `tests/asistan-yabanci-para-db.test.ts` (Nairobi seçiliyken ve adıyla: dört Claude / asistan aracı ve
    dört sesli asistan aracı şilinle ya da tutarsız, Türk lirası izi yok; ürüne bağlanmamış satırda tek satır; "Tümü"de
    Nairobi yok; Tuzla ve Marina'nın metni aynı). `tests/para-cikti-db.test.ts`'in kapalı listeleri hâlâ "para" olan
    araçlarla; P12'nin taraması (`tests/para-sizinti-gun-db.test.ts`) açılan araçları da tarar: katalogdakileri
    kataloğuyla, sesli asistanın dört aracını (katalogda değiller) ayrı bir testle, ham çıktı ve kapının süzdüğü sesli veri,
    izin listesi yok (katalog değişmedi, Türkiye altını yeniden üretilmedi).
- **Brüt marj (PN12, K-12a).** Yabancı para birimli mağazanın (iş türü perakende) Genel bakış'ı "Brüt kâr (alış
  fiyatıyla)" kartını, Gelir-gider'i aynı adla yılın aylarında ayrı bir tablo çizer, şubenin parasıyla. Kural şubenin
  profilinden (`branches.currency`, iş türü, ülkenin vergi tablosu); ülke ya da para birimi sabiti yok, para dönüşümü yok,
  göç yok. Ay sonu tahmini, başabaş ve kâr hedefi (`YABANCI_KAR_HEDEFI`) kapalı kalır (K-12b, sahipte).
  - **Kural:** mal maliyeti = katalog ürününün alış fiyatı × satılan adet (`maliyetTutari`: alt birimde satırda
    yuvarlanır; Stok özeti ve sayım onayıyla aynı kural); KDV hariç satış = satırın cirosu ÷ (1 + ürünün KDV oranı: kendi
    vergi kodu, boşsa mağazanın kayıtlı varsayılanı, o da yoksa ülkenin varsayılanı; kasanın menüsüyle aynı kural). Brüt
    kâr = Σ KDV hariç satış − Σ mal maliyeti, yalnız maliyeti bilinen satışla; brüt marj = brüt kâr ÷ o satış. Hesap
    `yabanciBrutMarj` (`src/lib/yabanci-brut-marj.ts`), ürün bilgisi `brutMarjUrunleri` (`src/server/perakende/brut-marj.ts`;
    yalnız şubenin kendi kataloğu). Alış fiyatı ürünün bugünkü fiyatıdır (katalog fiyat geçmişi tutmaz); alış fiyatı KDV
    hariç sayılır.
  - **Satırlar:** motorun ayın satış satırları (`ds.salesLines`; Satışlar ve aylık modelle aynı: kasa raporunu bekleyen
    günler dışarıda). Gün satırının katalog bağı (PN07, `pos_daily_sales.perakende_urun_id`) ay okumasında satırın grup
    anahtarı değişmeden `SalesLine.perakendeBaglari`'na toplanır (`src/server/data/asilpos-sales.ts`: ürün başına adet ve
    ciro). Bağlı günü olmayan satırda (kafe satırı hep) alan hiç yoktur: kafenin veri kümesi, satırları ve sıraları bayt bayt
    aynı.
  - **Maliyeti bilinmeyen satış:** satırın bağsız kalanı (kimliksiz ya da reddedilen kimlikli gün, katalog bağı düşmüş gün,
    eski ModPOS listesi, hizmet), alış fiyatı girilmemiş ürün (0 girilmiş fiyat bilinir) ve vergi kodu ülkenin tablosunda
    olmayan ürün ayrı sayılır, brüt kâra maliyetsiz GİRMEZ (marjı şişirmesin). Kart ve tablo tutarını (KDV dahil) ve
    cirodaki payını yazar ("Maliyeti bilinmeyen satış 2.500 KES (KDV dahil, cirodaki payı %25,5; 1 kalem)").
  - **Kapı:** ülkenin KDV oranı bilinmeli (P11'in kapısı), şube perakende olmalı (`bolumTipteAcik("brutMarj")`; kafenin
    maliyeti reçeteyle kurulur), gören alış maliyetini görmeli (`maliyetGorur`: yönetici; öbür rolde ürün tablosu hiç
    okunmaz) ve ayda (Gelir-gider'de yılda) satış satırı olmalı. İki ekranın notu (`kdvHaricNotu`'nun
    `brut` bayrağı) mağazada, alış fiyatını gören rolde brüt marjın yerini söyler (`brutMarjNotta`, `YABANCI_BRUT_YERI`;
    satış satırı olmayan, kartsız ayda da); kafenin ve öbür rolün notu değişmedi. Brüt marjı kendisi vermeyen Satışlar,
    ay_ozeti cevabı (PN08) ve çalışma kitabı (PN10) mağazada hangi ekranda olduğunu söyler (`brutMarjEkranda`,
    `YABANCI_BRUT_EKRANDA`), "bu şubede gösterilmez" demez.
  - **Kapsam dışı:** brüt kâr "Kâr / zarar (kayıtlı giderlerle)"ya girmez (P11'in tanımı değişmedi). Önceki günlerin
    fişinden yapılan iadeler satış satırlarında olmadığı için brüt marja girmez (iadeli görünümde ipucu söyler). Satışlar'ın
    satır tablosu bütünüyle kimlikli AsilPOS satırını "Mağaza ürünü · AsilPOS · N gün" rozetiyle ayırır (PN07'nin kalanı;
    [ASILPOS.md](ASILPOS.md) › Gün sonu › Mağaza satırı); maliyet ve kâr sütunu bu tabloda yok.
  - **Testler:** `tests/yabanci-brut-marj.test.ts` (kural, bilinmeyenin ayrılması, 0 ve kuruşlu alış fiyatı, tanınmayan
    vergi kodu, yıl toplamı, metinler, not, tip koşulu, birleştirmenin bağı taşıması) ve `tests/yabanci-brut-marj-db.test.ts`
    (Kenya mağazasında brüt kâr 3.500 KES ve marj %53,8 iki ekranda; bilinmeyen 2.500 KES ayrı; rol kapısı; kafe ve oranı
    bilinmeyen görünümde kart yok; Tuzla, Marina ve "Tümü"nün Genel bakış ve Gelir-gider çizimi bayt bayt aynı, kafe
    satırında alan yok).
- **Türkçe ek:** para işaretinden sonraki ek `paraEki(para, "den" | "de")` (`src/lib/format.ts`): Türk lirasında bayt bayt
  "₺'den", KES'te "KES'ten". Elle "₺'den" yazmayın.
- **Ortak kartlar `birim` alır:** iki ekranda kullanılan istemci kartı (içgörü kartı `IcgoruKarti`, çizgi `MoneySparkline`)
  sunucudan `birim` metnini alır, biçimi içerde `paraBicimi(birim)` ile kurar. Kancaya geçmediği için kartı çizen sayfa
  sağlayıcı kurmak zorunda kalmaz; Genel bakış (P10a) `seciliPara().birim` verir. Kayan sayaç da öyle: `ParaCounter`
  (`birim`; Türk lirasında `TlCounter` ile bayt bayt aynı), grafikler (`arc-charts`) ve kart dökümü (`ParaStatBreakdown`).

## Kararlar

- **Açık biçimleyici, örtük durum yok.** Modül değişkeni eşzamanlı isteklerde güvensizdir. AsyncLocalStorage ve React
  `cache` kutusu sağlayıcısız yerde sessizce Türk lirasına düşer. Üçü de reddedildi.
- **Sağlayıcı sayfada, kabukta değil:** ilk tasarım tek sağlayıcıyı kabuğa koymuştu (zil ve asistan da içinde kalsın
  diye; eleştirinin 7. bulgusu). Bağımsız inceleme gerçek sunucuda gösterdi: Next gezinmede düzeni yeniden çizmediği için
  kabuğun değeri başka sekmede seçici ya da personelin şubesi değişince eski kalıyor, sayfanın verisi yeni şubeyle
  geliyordu. Sağlayıcı sayfaya alındı (`SayfaParasi`); veri ile biçim aynı çizimden gelir. Kabuğun parçaları tutarı kendi
  eylemlerinde üretir.
- **"Bilinmiyor" yalnız gerçekten bilinmediğinde:** okuma sürerken bileşen askıdadır ve yükleniyor görünümü çizilir.
  Okuma hatası (kütük okunamadığı için "Tümü"ye düşen seçim dahil: `currentBranchScopeDurumu` bunu söyler), tanınmayan
  para birimi ya da sağlayıcısızlıkta "—" yazılır. Okuma düzelince sonraki istekte Türkiye'de yine Türk lirası.
- **Okuma eklenmedi, azaldı:** isteğin seçimi (`requestBranchScope`) ve sayfanın seçimi (`branchScope`) kütüğü çerez
  kabındaki bellekten okur; şube seçiminin oturum okuması da (`requestUser`) çerez kabına ve oturum çerezinin değerine
  bağlıdır. Sunucu eyleminde (zil) seçim her çağrıda hesaplanır ama kütük ve oturum kap başına bir kez okunur; para
  biçimi ilk seçimden sonra hiçbir okuma eklemez. Gerçek sunucuda (`next start`, belge isteği) taban dalla ölçüldü: kütük
  okuması hiçbir sayfada artmadı, hepsinde azaldı (ör. "Tümü" Genel bakış 29 → 21, Tuzla Bugün 38 → 32). Zilin
  eylemlerinde de azaldı ("Tümü" 45 → 18).
- **Durağan kabukta değer yok:** derlemede sayfanın sözü bekler durumda kalır (ön üretimde çerez okunmaz). Değer her
  istekte çözülür. Sayfa türleri (kısmi ön üretim) taban dalla aynı.
- **"Tümü" eksik şubeyi söyler:** Genel bakış, Kasa raporu ve Raporlar "Toplamda yok: Nairobi (Kenya şilini)" yazar
  ([SUBE.md](SUBE.md) › Tümü ve para birimi); tutar yazmaz, çevirmez.

## PN09: Sabah ve haftalık özet yabancı para birimli şubede (K-10b, 17 Aralık 2026)

- **Önce:** iki özet de `cikti-para`'da "para"ydı. Türk lirası grupları ana para birimindeki kasalarla kuruluyordu (P4,
  P6: `toplamaSubeleri`); yabancı şubeye bağlı alıcı atlanıp bildirim günlüğüne yazılıyordu (`para-atlandi:`). Haftalık
  özet yalnız işletme geneliydi; kasa maddesinin düzeltme geçmişi `ANA_PARA_BICIMI` ile okunuyordu (P8 ve P12'nin "haftalık
  özetin kasa geçmişi" borcu).
- **Kural (`src/lib/ozet-para.ts`):** Türk lirası özetleri ("Tümü", Tuzla, Marina) değişmez. Para birimi ana para birimi
  olmayan her açık kasa (`yabanciKasalar`) için özet AYRI kurulur: kapsamı o şube, biçimi `subeParasi(şube)`, Türk lirası
  toplamına girmez. Para dönüşümü yok, ülke ya da para sabiti yok (şubenin `currency`'si ve tipi okunur). Özetin bölümü
  yalnız bağlandığı ekran o para biriminde açıksa yer alır (`ozetBolumuAcik` → `ekranParadaAcik`): ekran "hazir"a geçince
  bölüm açılır. İşletme geneli ekranın bölümü (Ödemeler, Faturalar) "hazir" olsa da açılmaz: `ekranParadaAcik` işletme
  geneli ekranı yabancı şubede kapalı sayar; bu bölümler ayrı karar ister.
  - Sabah özetinde bugün açık: dünkü kontrol listeleri, onay bekleyenler (0.136.0: yalnız o şubenin istekleri; şubesi
    bilinmeyen istek ve kafelerin "Tükendi" satırı yok) ve personel belgeleri (`DIGEST_EXTRA_EKRANI`,
    `loadForeignDigestExtras`). Kapalı: Ödemeler, faturalar, fiyat onayı, zam, günlük işler, komisyon
    (`SABAH_OZETI_EKRANLARI`). Ödemeler açılırsa yalnız şubenin kendi kalemleri girer (işletme geneli kalem Türk lirasıdır).
  - Haftalık özette bugün açık: kasa raporları (eksik maddesi, kasa cirosu satırı, ertesi gün düzeltilen rapor) ve kontrol
    listeleri (`HAFTALIK_KAYNAK_EKRANI`). Ay sonu tahmini (K-12b) ve zayi maliyeti (Türk lirası reçete) hiç okunmaz.
- **Sabah özeti (`src/server/notify/digest.ts`):** yabancı kasanın grubu ona açıkça bağlı adreslerdir
  (`yabanciOzetGruplari`; "bütün şubeler" adresi almaz). İçerik `foreignDigestContent`, çizim `renderForeignDigest` →
  `renderDigestPara({ para, … })` (biçim zorunlu, varsayılanı yok). `renderDigest` Türk lirası grupları için
  `ANA_PARA_BICIMI`'yi verir: `money` ve `tl` aynı işlevler, çıktı bayt bayt aynı. Konu şube adıyla, kapsam notu
  `yabanciOzetNotu`; tekil anahtarın tohumu şubeyi ve para birimini taşır. Şubesi yabancı kasa olan kalem Türk lirası
  e-postasına girmez (bugün böyle hatırlatıcı açılamaz). Atlama günlüğü artık yazılmaz. Adreslerin hepsi yabancı şubeye
  bağlıyken Türk lirası haberi için `FOREIGN_ONLY_REASON` ve `paraAtlandi` (Günlük işler "norecipient"; o şubenin özeti
  gittiyse de). Önizleme yabancı kasa seçiliyken o şubenin e-postası (haber yoksa örnek kontrol kutusu); kasası olmayan
  yabancı şubede metin.
- **Haftalık özet (`src/server/weekly/*`):** `collectForeignWeekly` / `buildForeignWeekly` (kapsam şube, `ctx.para`, tek
  kasa); `kasaItemPara` ve `salesLinePara` biçimi zorunlu `para` alanıyla alır (`kasaItem` ve `salesLine` işletme geneli
  özet için onları ana para biçimiyle çağırır; çıktı aynı). Kasa geçmişi `ctx.para` ile (işletme genelinde
  `subeParasi(null)`): borç kapandı. Gönderim `runForeignWeeklies`: işletme geneli özetten sonra, kalan süreyle, aynı
  alıcılar; kayıt `haftalik-sube:<hafta>:<şube>` (şubenin kaydı), geçmiş `haftalik.gecmis:<şube>`; `renderWeekly`'nin
  `sube` seçeneği konuyu ve üst satırı şube adıyla başlatır. Önizleme yabancı kasa seçiliyken o şubenin özeti.
- **Kayıt:** `eposta:sabah-ozeti` ve `eposta:haftalik-ozet` "hazir" (yalnız bu iki kayıt değişti).
- **Türkiye:** `tests/ozet-turkiye-ayni.test.ts` PN09'dan önceki kodla (taban f06e0067) alınan SHA-256'ları sabitler:
  firmaya giden ve Tuzla'ya bağlı alıcının bütün bölümlü sabah e-postası, yalnız kutulu Marina e-postası, yalnız zamlı
  e-posta, haftalık e-posta, kasa maddesi ve kasa cirosu satırı. Para altınları ve Kenya altınları yeniden üretilmedi.
- **Bilerek kalanlar:** haftalık adımın sonucu yalnız işletme geneli özetin (şubenin özetinin hatası Son gönderimler'de ve
  sunucu günlüğünde); "Örneği bana gönder" işletme geneli; Hatırlatıcılar ekranı yabancı şubede kapalı olduğundan
  önizlemeler o kapsamda ekrandan açılmaz (eylemler hazır); canlıda pazartesi–çarşamba haftalık adım şube kütüğünü bir kez
  daha okur. Komisyon, onaylar ve zam bölümleri ekranları "hazir"a geçince gelir; ödemeler ve faturalar ayrı karar ister.
  Şube özetleri kendi süre sınırıyla beklenir (`capped`): veritabanı yavaşlasa da işletme geneli özetin sonucu adımın
  sınırından önce döner.
- **Firmaya giden e-postanın para dışı kalemleri:** ek kutular (personel belgeleri, dünkü kontrol listeleri) firmaya giden
  e-postada "Tümü" kapsamıyla okunur; yabancı şubenin para dışı kalemi orada da yer alır (tutar yok; PN09'dan önce de
  böyleydi). Kapsamı Türk lirası kasalarına daraltmak, yabancı şubenin verisi olduğu gün Türkiye çıktısını değiştirir:
  bu dilimde yapılmadı (karar KALANLAR'da). `tests/para-cikti-db.test.ts` (a) firmaya giden e-postada adı açıkça bekler,
  Tuzla'nın e-postasında beklemez.
- **Haftalık taban (PN09-taban, 21 Aralık 2026):** yabancı şubenin özetinin iki tabanı şube ayarıdır (`ozet.taban`,
  `OZET_TABANI_GROUP`; Şube ayarları › Haftalık özetin tabanı, yalnız yönetici, `saveOzetTabani`). Sahip yabancı para
  birimi için taban vermedi ve para dönüşümü yasak: ülke ya da para birimi tablosuna (`ULKELER`, `PARA_GOSTERIMI`) taban
  sabiti **yazılmadı**. Girilmemişken bugünkü sayılar (`WEEKLY_MIN_TL` 100, stok 500), şubenin parasıyla: Nairobi'de 100 KES
  altı kasa eksiği madde olmaz, 100 KES ve üstü olur. Yönetici şubenin tabanını girince `buildForeignWeekly` onu kaynaklardan
  önce okur (`subeOzetTabani`) ve kasa eksiği (`kasaItemPara` `taban`), stok farkı (`stockItem` `taban`) ve seçim
  (`selectItems` `taban`) onunla kurulur; tutar ve başlık değişmez. Kart ve yazım yalnız para birimi ana para birimi
  olmayan şubede (`ozetTabaniKartiAcik`); stok farkı alanı yalnız stok kaynağı açıkken (`stokTabaniAcik`, bugün kapalı).
  Türk lirası özeti işletme genelidir, tabanı okumaz (`VARSAYILAN_OZET_TABANI`); Tuzla ve Marina'nın Şube ayarları
  sayfası taban dalla bayt bayt aynı. Göç yok (`branch_settings` satırı). Testler: `tests/ozet-tabani.test.ts` (saf),
  `tests/ozet-tabani-db.test.ts` (ayar girilmemişken Nairobi'nin özeti taban dalla SHA-256 ile aynı; 1.000 KES ve 150 KES
  tabanla kasa maddesi; Türk lirası özeti Nairobi'nin tabanından etkilenmez; sayfa), `tests/ozet-yabanci-para.test.ts` (c)
  girilmemiş taban.
- **Günlük anahtarları (PN09-eksik, 19 Aralık 2026):** yabancı şubenin e-postası ek kutuların anahtarını şube ekiyle
  okur ve yazar (`yabanciGunlukAnahtari`: `kontrol:<gün>:<şube>`, `belge:<id>:<bitiş>:30:<şube>`; kaynağa
  `DigestExtraCtx.logKey` ile verilir). Firmaya giden e-posta aynı kalemi eksiz anahtarla bildirir. İki e-posta birbirinin
  günlüğünü beklemez: yabancı şubenin e-postası düşerse firmaya giden e-posta kalemi ertesi gün yinelemez (adım o gün
  "error"; sonraki gönderim yalnız yabancı şubeye yeniden dener), firmaya giden düşerse yabancı şubeye ikinci kez gitmez.
  Türk lirası e-postalarının anahtarları ve tekil anahtarları değişmedi. Önceden anahtar ortaktı ve ancak kalemi taşıyan
  her e-posta gidince yazılıyordu.
  Geçiş: önceki sürümün yabancı şube e-postasıyla yazdığı eksiz kayıtlar şube ekli anahtarla eşleşmez; yayından sonraki
  ilk gönderimde yabancı şubeye bağlı adrese o şubenin hâlâ geçerli belge uyarıları (ve aynı gün yeniden gönderilirse
  dünkü kontrol kutusu) bir kez daha gider. Göç yazılmadı: tek seferlik, yalnız o şubenin alıcısına ve doğru uyarılar.
- **Haftalık özetin aynı gün denetimi (PN09-eksik):** yabancı şubenin haftalık özeti "sabah e-postası bunu bugün bildirdi"
  denetiminde şubenin olgusunu taşıyan e-postanın anahtarına bakar (`haftalikHaberAnahtari`, `buildForeignWeekly`):
  şubenin kendi sabah özeti varsa (şubeye açıkça bağlı etkin adres) şube ekli anahtar, yoksa firmaya giden e-postanın
  eksiz anahtarı. Kendi özeti olan şubede firmaya gidenin anahtarı sayılmaz: şubenin e-postası düştüyse madde haftalıkta
  kalır. İşletme geneli haftalık özet eksiz anahtarla, bugünkü gibi.
- **Türk lirası haberi (PN09-eksik):** Türk lirası grubu yokken (adreslerin hepsi yabancı şubeye bağlı) "Türk lirası
  şubelerinin haberi var mı" ek kutulardan, kendi e-postası olan yabancı kasaların kendi kayıtları çıkarılarak ölçülür
  (`extrasNewsWithout`; kutunun kaynağı `regroupable`'a kaydı şubeden çıkaran `drop` verir: kontrol listeleri
  `kontrolFactsWithout`, personel belgeleri `docAlertsWithout`). Yabancı şubenin kendi belge ya da kontrol uyarısı
  artık "Türk lirası özetine adres yok" doğurmaz; Türk lirası şubesinin gerçek haberi için uyarı ve "Kısmen" sürer
  (MANTIKSIZLAR'daki PN16 kararı). Kaydın şubesini bilmeyen kutu (komisyon, onay bekleyenler) olduğu gibi sayılır.
- **Hiçbir e-postaya girmeyen ödeme kalemi (PN09-eksik):** şubesi yabancı kasa olan kalem Türk lirası e-postasına girmez
  (P6) ve Ödemeler o şubede kapalı olduğundan şubenin özetine de girmez (bugün böyle kalem açılamaz; eski bir kayıt
  kalmış olabilir). Kalemi e-postaya almak yerine söylenir: sabah özetinin sonucu `epostasiz` notunu taşır
  (`epostasizKalemler`, `epostasizNotu`), Ayarlar › Günlük işler onu bilgi notu olarak yazar (iş sonucu değişmez);
  önizleme ("Tümü"de firmaya giden e-posta, yabancı şube seçiliyken o şubenin e-postası) aynı notu gösterir ve kalemi
  satır olarak göstermez. Ödemeler o şubede açılırsa kalem şubenin özetine girer, not düşer.
- **Testler:** `tests/ozet-yabanci-eksikler.test.ts` (PN09-eksik: kaydı şubeden çıkaran kutular, şube ekli anahtar,
  haftalık özetin anahtarı, hiçbir e-postaya girmeyen kalemin notu ve Günlük işler notu; veritabanında
  `tests/para-cikti-db.test.ts` › PN09-eksik: Türk lirası şubesinin yalnız ek kutudan gelen haberi için uyarının sürmesi ve
  haftalık özetin iki adres düzeni de),
  `tests/ozet-yabanci-para.test.ts` (bölüm kuralı, alıcı grupları, şablonların biçimi, kayıt),
  `tests/ozet-turkiye-ayni.test.ts`, `tests/para-cikti-db.test.ts` (a) (Nairobi'nin sabah ve haftalık e-postası, ikinci
  koşu, önizleme, hepsi Nairobi'ye bağlı adresler), `tests/cikti-para.test.ts`, `tests/gunluk-isler.test.ts`.

## PN10: işlem kartları ve dışa aktarım dosyası (K-10c)

Yabancı para birimli şubede hazır ekrana yazan işlem kartları ve dışa aktarım dosyası şubenin para biriminde açık;
kayıtları `cikti-para`'da `hazir`: `islem:kasadan_cikan_ekle` (Kasa raporu), `islem:harcama_ekle` (Aylık harcamalar),
`dosya:/api/export`. Kural şubenin profilinden (`subeParasi`, `kapsamParasi`, `yabanciParada`, `subeYeri`); Kenya sabiti
yok, para dönüşümü yok, toplamlar `sumKurus` ile. Türkiye'nin (Tuzla, Marina, online, "Tümü") kartları, kart özeti ve
dosyası bayt bayt aynı (değişiklikten önceki kodla alınmış sha256 özetleri: `tests/yabanci-kart-dosya-db.test.ts`).

- **Kartın parası kaydın şubesinden.** Önizleme tutarı `subeParasi(şube).tl` ile yazar (Türk lirasında bugünkü işlevin
  kendisi). Para etkisi satırı (`OpMoney`) yalnız ana para birimi olmayan şubede `birim` taşır; kart ve asistana dönen
  özet `signedPara(delta, birim)` ile yazar (birimsizse `signedTL`'in kendisi: "−2.500 KES"). Onayın yazımı zaten şubenin
  para birimiyle (`saveCashOut` › `kayitParasi`, `saveExpenseEntry` › `ayniParaKaydi`): kartın gösterdiği para birimi
  yazılanla aynı.
- **Reddedilenler (kart açılmaz, metinde tutar yok):** kesirsiz para biriminde küsurat (`KESIRSIZ_TUTAR`; kart yuvarlanmış
  tutarı gösterip başkasını yazmasın), yabancı şubenin görünümünden işletme geneli kayıt (`YABANCI_ISLETME_GENELI`:
  işletme geneli Türk lirasıyla), seçimin para biriminden başka şubenin kaydı (`BASKA_PARA_KAYDI`: Nairobi seçiliyken
  Tuzla, "Tümü"den ya da Tuzla'dan Nairobi; çözücüde `subeKapisi`, ekranın formuyla aynı kural). Fiş fotoğrafı da
  PN10'da reddediliyordu (sohbetteki fiş okuması ana para birimindeydi); aşağıdaki "Fiş fotoğrafı" maddesinden beri açık.
  Nairobi seçiliyken şubesiz harcama kartı Nairobi'ye yazılır ("Tümü"nün sorusu dönmez). Etkin kasası
  olmayan yabancı şube seçiliyken şubesiz kart işletme geneline (Türk lirası) düşmez, `BASKA_PARA_KAYDI` ile açılmaz.
  Panelin tanımadığı para birimli şubede tutarlı kart açılmaz (`PARA_TANINMIYOR`: biçimleyici tutarın yerine "—" yazardı).
- **Fiş fotoğrafı (PN10'dan sonra):** sohbetteki fiş okuması şubenin para biriminde
  (`src/server/assistant-ops/receipt.ts` › `chatReceipt(…, sube)`, `fisOkumaKapsami`): sohbetin veri bloğunda açık
  ekranın şubesi (`service.ts` › `ekranKapsami`, araçların kapsamıyla aynı; "Tümü"de ana para birimi), kartta kaydın
  şubesi (`preview.ts` › `receiptPart`; işletme geneli harcamada ana para birimi). Okuma kaydedilmiş ham sonuçtan
  (`ai_calls`) şubenin biçimiyle yeniden kurulur, para dönüşümü yok. Tekrar denetimi ana para birimindeki şubede ve
  "Tümü"de bugünkü gibi bütün şubelerin kayıtlarıyla (Türkiye çıktısı bayt bayt aynı), ana para birimi olmayan şubede
  yalnız o şubenin kayıtlarıyla (`ReceiptLookupScope.branchId`; başka para birimindeki tutarla eşleşmez, uyarının tutarı
  şubenin biçimiyle). Saf metinler (`src/lib/assistant/receipt.ts`: `receiptContextBlock`, `receiptChipText`,
  `receiptCardWarnings`) `para` alır; verilmezse ana para biriminin biçimi (Türk lirasında bugünkü işlevlerin kendisi).
  Panel asistanının çipi `POST /api/foto` yanıtının `paraBirimi`'siyle yazar (fişi okuyan yüklemenin para birimi,
  `fotografParasi`). Asistan yüklemede ekranının şubesini gönderir (form alanı `sube`); yöneticinin fiş okuması o şubenin
  parasıyla yapılır (`src/server/ekran-kapsami.ts` › `ekranKapsami`: sohbet ucuyla aynı kural; çerez sekmeler arasında
  ortak olduğu için çerezden değil ekrandan). `sube` yetki vermez: personelin ve müdürün okuması kendi şubesinin parasında
  kalır, tanınmayan değer yok sayılır. `paraBirimi` boş metinse (kütük okunamadı) ya da tanınmıyorsa çip tutarın yerine
  "—" yazar. Kesirsiz para biriminde küsuratlı okunan toplam yuvarlanıp gösterilmez (`KESIRLI_TOPLAM_BLOK`,
  `KESIRLI_TOPLAM_KART`, çipte "tutar küsuratlı okundu"; okumanın "alışılmadık büyük" ve "kalemlerin toplamı" denetimleri
  de tutarsız metinle: `normalizeReceipt`); kartın küsuratlı tutarı `KESIRSIZ_TUTAR` ile reddedilmeye devam eder. Fatura
  kuralı şubenin profilinden: Paraşüt'ün olmadığı şubede (`ayarKartiTipteAcik("parasut", şube)`; yukarıda Şube ayarları)
  fatura türü fişe "Paraşüt'e de gelecekse eklemeyin" denmez, veri bloğunun yönergesi fatura için de Aylık harcamalar'a
  yazdırır ve harcama kartı Paraşüt uyarısı vermez; Paraşüt'ün olduğu şubede, "Tümü"de ve işletme geneli kayıtta bugünkü
  metin. Bunlarla kasadan çıkan ve harcama kartının fiş kapısı (`YABANCI_FIS`) kaldırıldı: Nairobi'nin kartı fişle açılır
  (uyarılar, "KDV (fişten)" satırı şilinle), onay kaydı fotoğrafıyla Nairobi'ye yazar. Sesli asistanın fişli önizlemesi
  ve kartı yabancı şubede kapalı kalır (`belge.ts`; okuması ana para biriminde, metni değişmedi). Testler:
  `tests/asistan-fis-sube-parasi-db.test.ts` (Türkiye'nin veri bloğu, sohbet ucu ve fişli kartları değişiklikten önceki
  kodla alınmış sha256 özetleriyle aynı; Nairobi'nin veri bloğu, tekrar denetimi, küsurat, fatura türü fiş, sohbet ucu,
  kart ve onay), `tests/asistan-fis.test.ts`, `tests/foto-sube-parasi-db.test.ts` (`paraBirimi`, yüklemenin gönderdiği
  ekranın şubesi), `tests/yabanci-kart-dosya-db.test.ts`. Çipin ömrü: seçici aynı sekmede başka para
  birimli şubeye dönerse çip kalkar (`receiptChipStale`; ekranın para birimini asistanın kapısı `seciliParaDurumu` ile
  verir), aynı para birimli ekranlar arasında (Tuzla, Marina, "Tümü") kalır.
- **Vardiya kartının part-time farkı** (`vardiya_hucre_yaz`, `vardiya_hafta_yaz`, `vardiya_hafta_kopyala`,
  `vardiya_gun_bosalt`; vardiya kartı para dışı, yabancı şubede açık): Para etkisi satırı yabancı para birimli şubede
  çizilmez, kartın uyarısı "Bu şubede part-time ücreti hesaplanmaz (ülkeye göre bordro yok); maaşlar gider olarak
  girilir." der (`partTimeMoney`, şubenin profilinden `yabanciParada(subeParasi(şube).birim)`; `YABANCI_PART_TIME_NOTU`).
  Toplu kartların geçmiş gün uyarısı da o şubede yalnız "Geçmiş günler değişiyor." der (Türkiye'deki part-time ücreti,
  yemek kartı, Maaşlar ve Gelir-gider cümlesi yok: Maaşlar ekranı orada kapalı, Gelir-gider bordro çizmez).
  Fark Türkiye'nin ayarlarıyla (günlük ücret, yemek kartı) hesaplanır: şubenin para birimiyle yazmak yanlış rakamı
  şilinle etiketlerdi. Satır yalnız P10c'den önce yazılmış part-time kaydında doğardı (personel yazımı bugün ana para
  kilidinden geçer) ve birimsiz olduğu için "₺" ile yazılıyordu. Türkiye'nin kartı bayt bayt aynı (önceki kodla alınmış
  özetler: `tests/yabanci-kart-dosya-db.test.ts` (e)).
- **Kapalı kalanlar:** hatırlatıcı ve ödendi kartı (Ödemeler ekranı yabancı şubede kapalı; ödendi kartı artık
  hatırlatıcının şubesiyle de kapıdan geçer: "Tümü"den adıyla seçilen Nairobi hatırlatıcısı eskiden "₺" ile açılıyordu),
  zayi ve mal girişi kartı (Türkiye kataloğu ve maliyeti), fiyat, fatura, tedarikçi ve Paraşüt kartları (işletme geneli),
  muhasebe paketi (Türkiye muhasebesinin paketi; perakende şubede ekranda da gizli).
- **Dışa aktarım dosyası:** yabancı şubede ayrı kitap (`src/app/api/export/yabanci-kitap.ts`, saf; uç
  `route.ts › yabanciExport`), Türkiye'nin kitabı (`workbook.ts`) o yoldan geçmez. Sekmeler yalnız o şubede hazır
  ekranların: Nasıl Okunur, Özet (Genel bakış: `yabanciAySummary`), Gelir-Gider YYYY (`yabanciYilSummary`), Satış (ayın
  satırları ve kart komisyonu, `yabanciKartKomisyonu`), Sabit Giderler (şubenin kalemleri ve yatırımları), Aylık
  Harcamalar (şubenin kayıtları). Para hücresi şubenin biçimiyle (`#,##0 "KES"`); hiçbir hücre, biçim ve notta Türk
  lirası izi yok. Genel bakış'ın düğmesi aynı kapıyı sorar, kapı artık açık verir (yukarıda P10a'nın Genel bakış
  satırındaki "dışa aktarımın kapalı notu" ve "dışa aktarım … kapalı" cümlesi PN10'dan önceki durumu yazar).
- **Testler:** `tests/yabanci-kart-dosya.test.ts` (signedPara, çözücü, kitabın yazımı, vardiya kartının part-time farkı) ve
  `tests/yabanci-kart-dosya-db.test.ts` (Türkiye kimliği, Nairobi kartları ve onayın yazımı, reddedilenler, hatırlatıcı,
  Nairobi dosyası, muhasebe paketi 409, tanınmayan para birimi, vardiya kartı); `tests/para-cikti-db.test.ts` ve `tests/cikti-para.test.ts` yeni sınıflarla.
