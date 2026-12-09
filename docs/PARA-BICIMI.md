# Para biçimi: bir ekranı para birimine hazırlamak

Geliştirici kılavuzu (P5, 9 Aralık 2026; plan: AsilPOS deposunun `docs/09-KENYA-PERAKENDE.md` §5.1). Panel bugün her
tutarı Türk lirasıyla yazar (`src/lib/format.ts` `tl`, `money`, `tl2`, `tlUnit` ve elle yazılmış "₺"). Para birimi Türk
lirası olmayan şube (Kenya, KES) için ekranlar ve çıktılar tek tek dönüşecek (P6: e-posta, asistan, MCP, dışa aktarım;
P8: Bugün, Kasa raporu, zil; P10: raporlar). Bu belge dönüştürürken kullanılacak araçları ve adımları anlatır. Temel
hiçbir ekranı dönüştürmez; Tuzla, Marina ve "Tümü"nün hiçbir çıktısı değişmez.

## Araçlar

| Nerede | Araç | Ne verir |
| --- | --- | --- |
| Her yerde (saf) | `paraBicimi(birim)` (`src/lib/format.ts`) | `{ birim, bilinen, simge, kod, kesir, tl, money, tl2, tlUnit }` |
| Her yerde (saf) | `subeParasi(şube)`, `kapsamParasi(kapsam, kütük)` (`src/lib/para.ts`) | Şubenin ya da seçimin biçimi |
| Sunucu bileşeni, eylem, rota | `seciliPara(kapsam?)` (`src/server/para.ts`) | Seçili şubenin biçimi |
| İstemci bileşeni | `useParaBicimi()` (`src/components/panel/para-kapsami.tsx`) | Seçili şubenin biçimi |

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

- `seciliPara()` ek veritabanı okuması yapmaz. Kapsam isteğin seçiminden (`currentBranchScope`), kütük isteğin çerez
  kabındaki bellekten gelir (`currentBranches`; seçimin kendisi de aynı bellekten okur). "Tümü"de kütüğe hiç bakmaz
  (`tests/para-bicimi-db.test.ts` sayar).
- Sayfanın okuduğu kapsamla biçimin kapsamı aynı olmalı. Sayfa `withBranchScope(k, …)` ya da `areaScope(alan)` ile
  okuyorsa biçimi de `seciliPara(k)` ile alın.
- Biçimleyiciyi istemci bileşenine prop olarak geçirmeyin: işlev sunucudan istemciye geçmez. İstemci bileşeni kancayı
  kullanır. Kod gerekiyorsa `para.birim` metin olarak geçer.
- Önbellekli kapsamda (`"use cache"`) `seciliPara()` çağrılmaz, çünkü `cookies()` okunamaz. Orada biçimi çağıranın
  şubesiyle `subeParasi(şube)` verir.

## İstemci bileşeni

```tsx
"use client";
const { money, tlUnit } = useParaBicimi();
```

- **Tek sağlayıcı panelin kabuğundadır** (`src/app/panel/layout.tsx` › `ParaKapsami`). Kenar çubuğu, zil (TopActions),
  bütün sayfalar ve asistan (PanelAssistantGate) aynı değeri görür. Sayfa başına sağlayıcı gerekmez, kurulmaz da
  (`tests/para-bicimi.test.ts` tek sağlayıcıyı denetler).
- **Neden kabukta olabiliyor:** cacheComponents'te çerez okuması Suspense içinde çözülmelidir, layout ile sayfa da
  paralel çizilir. Bu yüzden kabuk değeri **beklemez**: `seciliParaDurumu()`'nun sözünü başlatıp sağlayıcıya verir
  (Next'in "promise'i context ile paylaş" düzeni). Kabuk ve sayfanın durağan kabuğu şube okumasını beklemez. Sözü yalnız
  değeri okuyan bileşen (`use`) çözer.
- Sunucudan istemciye yalnız `{ birim }` gider. Biçimleyiciyi istemci `paraBicimi(birim)` ile kendisi kurar.
- **Değer gelene dek bileşen askıdadır:** en yakın Suspense'in yükleniyor görünümü çizilir, "—" ya da yanlış işaret
  çizilmez. Değer gelince Türkiye'de bugünkü Türk lirası işlevleri döner. Dönüşen bileşen bir Suspense'in içinde
  olmalıdır. Şube verisi gösteren bileşen zaten öyledir: sayfanın şube okuması da Suspense ister. Değilse
  `next build` durağan kabukta takılır.
- Şube seçimi değişince seçicinin eylemi çerezi yazar ve sayfayı yeniler. Kabuk yeniden çizilir, söz yenilenir.
- **Varsayılan yok (fail-closed):** sağlayıcının dışında (panelin kabuğu dışındaki bir sayfa) ya da sunucu para birimini
  okuyamadıysa her tutar "—" olur, Türk lirası varsayılmaz. Kancayı kullanan bileşene panelin dışındaki hiçbir sayfadan
  ulaşılamaz: `tests/para-bicimi.test.ts` her rota dosyasının simge ağacını tarar. Oradan gerekiyorsa sunucuda
  `paraBicimi` ya da `subeParasi` ile biçimleyin.

## Şubeden veren çıktılar: e-posta, MCP, asistan, dışa aktarım

Bu çıktılarda seçili şube yoktur ya da çıktı bir şube için üretilir. Biçimi işlenen şubeden **açıkça** alın:

```ts
const para = subeParasi(sube); // null: işletme geneli ya da "Tümü" (ana para birimi)
```

- Saf yardımcılar (`cash-report.ts`, `gun-sonu.ts`, `weekly/items.ts`, `mcp/answers/*`) biçimi son parametre olarak alır:
  `para: ParaBicimi = ANA_PARA_BICIMI`. Varsayılan bugünkü çıktıyı korur.
- Yabancı şube için üreten çağıran biçimi mutlaka verir.
- "Tümü" yalnız ana para birimini toplar (P4, `toplamaSubeleri`). Yabancı şubenin çıktısı ayrı üretilir, Türk lirası
  toplamına girmez.

## Ekranı "hazır"a almak

1. Ekranın sayfasını ve kullandığı yerel kodu dönüştürün. Sunucuda `seciliPara`, istemcide `useParaBicimi` kullanın.
   `tl`, `tl2`, `tlUnit` ya da `money`'yi `src/lib/format.ts`'ten doğrudan almayın.
2. Elle yazılmış "₺" ve " TL" metinlerini (ör. "Tutar (₺)") `para.simge` ile yazın.
3. Ekranı `src/lib/ekran-para.ts` › `EKRAN_PARA_SINIFI`'nde `sinif: "hazir"` yapın: `PARA_HAZIR`'a kendiliğinden girer.
   Yabancı para birimli şubede açılır. Sekme çubuğuna seçili şubenin para birimini verin.
4. Tarama testleri:
   - `tests/para-bicimi.test.ts` › "hazır ekran": listedeki ekranın simge düzeyindeki ağacında (ortak bileşenler dahil)
     tl ailesine doğrudan ulaşan kullanım, "₺" ya da kelime olarak "TL" yoktur (`hazirEkranBulgulari`). İstisna satır içi
     ve gerekçelidir (`// para-ağacı: <gerekçe>`).
   - Kancayı kullanan yeni bileşen panelin dışındaki bir sayfaya girerse "kanca panelin kabuğunun dışında" testi düşer.
   - `tests/ekran-para.test.ts` ve `tests/ekran-para-db.test.ts`: kayıt, kapı ve menü.
   - Türkiye altınları (`tests/para-altin*.test.ts`) bayt bayt aynı kalmalıdır.
5. `isletmeGeneli` ekranlar (Faturalar, Tedarikçiler, cari, Ödemeler) "hazır" olsa da yabancı şubede kapalı kalır.
   Açılmaları ayrı karar ister.

Kural `hazirEkranBulgulari` ile denetlenir. `paraBicimi("TRY")` ya da `ANA_PARA_BICIMI` ile Türk lirasını sabitlemek
taramaya takılmaz ama kuralı çiğner: hazır ekran biçimi seçimden (`seciliPara`, `useParaBicimi`) ya da işlenen şubeden
(`subeParasi`) alır.

## Kararlar

- **Açık biçimleyici, örtük durum yok.** Modül değişkeni eşzamanlı isteklerde güvensizdir. AsyncLocalStorage ve React
  `cache` kutusu sağlayıcısız yerde sessizce Türk lirasına düşer. Üçü de reddedildi.
- **Tek sağlayıcı kabukta, sayfa başına değil:** zil ve asistan da kabuktadır ve sayfanın sağlayıcısının dışında
  kalırdı (eleştirinin 7. bulgusu). Söz beklenmeden verildiği için kabuk durağan kalır. Değer yalnız okuyan bileşende ve
  kendi Suspense'inde çözülür.
- **"Bilinmiyor" yalnız gerçekten bilinmediğinde:** okuma sürerken bileşen askıdadır ve yükleniyor görünümü çizilir.
  Okuma hatası, tanınmayan para birimi ya da sağlayıcısızlıkta "—" yazılır.
- **Kütük okuması eklenmedi, azaldı:** isteğin seçimi (`requestBranchScope`) ve sayfanın seçimi (`branchScope`) de kütüğü
  çerez kabındaki bellekten okur. Sunucu eyleminde (zil) seçim her çağrıda hesaplanır ama kütük kap başına bir kez okunur.
  Gerçek sunucuda (`next start`, belge isteği) taban dalla ölçüldü: hiçbir sayfada artmadı, hepsinde azaldı (ör. "Tümü"
  Genel bakış 29 → 21, Tuzla Bugün 38 → 32). Zilin eylemlerinde de azaldı ("Tümü" 45 → 18).
- **Durağan kabukta değer yok:** derlemede kabuğun sözü bekler durumda kalır (ön üretimde çerez okunmaz). Değer her
  istekte çözülür. Sayfa türleri (kısmi ön üretim) taban dalla aynı.
