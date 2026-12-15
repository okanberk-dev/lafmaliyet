# Para biçimi: bir ekranı para birimine hazırlamak

Geliştirici kılavuzu (P5, 9 Aralık 2026; plan: AsilPOS deposunun `docs/09-KENYA-PERAKENDE.md` §5.1). Panel bugün her
tutarı Türk lirasıyla yazar (`src/lib/format.ts` `tl`, `money`, `tl2`, `tlUnit` ve elle yazılmış "₺"). Para birimi Türk
lirası olmayan şube (Kenya, KES) için ekranlar ve çıktılar tek tek dönüşecek (P8: Bugün, Kasa raporu, gün sonu e-postası,
zil ve asistanın tutar metinleri; P10: raporlar). E-posta, asistan, Claude bağlantısı ve dosyalar o şubede şimdilik
kapalıdır (P6, `src/lib/cikti-para.ts`): bir çıktıyı dönüştüren iş onun kaydını `hazir` yapar. Bu belge dönüştürürken kullanılacak araçları ve adımları anlatır. Temel
hiçbir ekranı dönüştürmez; Tuzla, Marina ve "Tümü"nün hiçbir çıktısı değişmez.

**Durum (15 Aralık 2026):** P8 bitti (aşağıda "Dönüşen ekranlar"), Kenya şubesi sihirbazla açılabilir (P9: şube açılış
kapısına KES; [SUBE.md › Kenya ve para birimi kapısı](SUBE.md#yeni-şube-kenya-ve-para-birimi-kapısı-p9-15-aralık-2026)). Açılan Kenya şubesinde
"hazır" ekranlar şilinle çalışır, "para" sınıfındaki ekranlar kapalı kalır (P10a, P10b); kasanın gününün kabulü hâlâ
yalnız Türk lirası (P12). Sıradaki dönüşüm bir ekranı bu belgedeki adımlarla "hazır"a alır.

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
  dökümü dahil). Onaylar "para" kalır: yabancı şubede kasa istekleri (düzeltme, silme, geç rapor, kasadan çıkan
  değişikliği, fotoğraf kaldırma) sunucuda `CASH_REQUEST_TEXT.foreignCurrency`, "Kafe kapalıydı" bildirimi
  `CLOSED_TEXT.foreignCurrency` ile reddedilir, ekran düğmelerini gizler (yönetici günü Kasa raporundan doğrudan
  işaretler). WhatsApp metni yalnız Türkiye tipinde.
  Satır içi istisnalar (`// para-ağacı:`): ModPOS föyü, site satırı, AsilPOS fotoğraf e-postası ve okuma istemi, cari bağı.
  P12 borcu: AsilPOS günü, fotoğraf okuma ve gün sonu e-postası yabancı şubede yok; Onaylar ve haftalık özetin kasa
  geçmişi Türk lirası.
- **Bugün (P8, 0.86.0):** kafede `hazir`, mağazada parasız kalır. Sayfa `seciliPara()` ile `dayTasks(facts, para)` verir;
  şubelerin günü `seciliPara(await areaScope("karsilastirma"))` ile (verinin okunduğu kapsam), içgörüler şube başına
  `subeParasi(şube)` ile. İşletme geneli Türk lirası kayıtların satırları (ödeme, fatura, fiyat onayı, zam) biçimi açıkça
  `subeParasi(null)`'dan alır; yabancı şubede `acikIsler` onları düşürür (kapalı ekrana götürürler). Ödemeler kartı yalnız
  ana para biriminde (`bugunKartlari().odemeler`), Genel bakış bağlantısı Genel bakış açıkken. Yabancı şubede zam satırı
  için maliyet modeli kurulmaz. Kasa satırları seçili şubenin biçimiyle (Kasa raporu hazır).
- **Zil, asistan ve gün sonu e-postaları (P8b-3, 0.87.0).** Zilin satırları satırın şubesinin biçimiyle: kasa (P8a),
  kasa istekleri (`kutukParasi(kütük, şube)`; kütükte olmayan şubede "—"), sayım (`seciliPara()`). İşletme geneli Türk
  lirası satırlar (ödeme, kasadan tedarikçiye, fatura, menü önerisi) biçimi `subeParasi(null)`'dan alır; komisyon satırı
  satır içi istisnalı. `loadPanelNotifications` en sonda Bugün'ün süzgecinden geçer (`acikIsler`): yabancı şubede kapalı
  ekrana (Ödemeler, Faturalar, Onaylar …) giden satır düşer. Maliyet modelinin satırları yalnız ana para biriminde kurulur
  (`modelNotifications` yabancı şubede modeli okumaz). Asistanın `bugun_ozeti`'si Bugün'ün aynısı (`seciliPara()`,
  `acikIsler`, `bugunKartlari`), `bekleyen_isler` zilin aynısı, `gun_sonu` satır başına şubenin biçimiyle (`diffWord`,
  `pavoView`; kaynak metni Türk lirasında "TL", öbüründe kod). Sesli asistan okunuşu hedef şubenin biçimiyle
  (`sesParasi`; "Tümü" ana para birimi): "5.260 Kenya şilini". Gün sonu e-postaları (`DayEndMail.para`, personelin,
  Pavo ve fotoğraf e-postası) günün şubesinin biçimiyle (`loadStoredDay` şubenin para birimini okur). `cikti-para`'da
  `eposta:gun-sonu` ve üç araç `hazir`; tarama kök işlevden (`hazirEkranBulgulari(dosya, { kokAd })`). P12 borcu:
  yabancı şubenin AsilPOS günü kabul edilmez (gün sonu e-postası oluşmaz); otomatik raporun notu (`autoValuesOf`)
  Türk lirasıyla yazılır.
- **Türkçe ek:** para işaretinden sonraki ek `paraEki(para, "den" | "de")` (`src/lib/format.ts`): Türk lirasında bayt bayt
  "₺'den", KES'te "KES'ten". Elle "₺'den" yazmayın.
- **Ortak kartlar `birim` alır:** iki ekranda kullanılan istemci kartı (içgörü kartı `IcgoruKarti`, çizgi `MoneySparkline`)
  sunucudan `birim` metnini alır, biçimi içerde `paraBicimi(birim)` ile kurar. Kancaya geçmediği için kartı çizen henüz
  dönüşmemiş sayfa (Genel bakış) sağlayıcı kurmak zorunda kalmaz; o sayfa `ANA_PARA_BICIMI.birim` verir.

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
