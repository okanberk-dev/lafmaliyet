/**
 * Para yuvarlamasının tek yeri (EX1 PR 7). Saf; istemci ve sunucu birlikte kullanır (tests/money.test.ts).
 *
 * Kural:
 * - Birim kuruştur (2 ondalık). Yarım kuruş sıfırdan uzağa yuvarlanır: 1,005 → 1,01; −0,125 → −0,13 (bordronun r2'si,
 *   GİB hesabı ve tablo programlarının ROUND'u böyledir).
 * - Kayan nokta artığı yarım kuruşu aşağı düşürmesin diye kuruş cinsinden bir tolerans eklenir (işaret yönünde):
 *   tolerans = max(1e-6, |v| × 100 × 1e-14). 1 milyon TL'nin altında bu hep 1e-6'dır, yani bordronun kanıtlı r2'siyle
 *   aynıdır (beyan edilmiş bordro tutarları değişmez); büyük tutarlarda göreli terim devreye girer (sabit bir tolerans
 *   1 milyon TL'nin üstünde etkisizdir).
 * - −0 her zaman 0'a çevrilir.
 *
 * Nerede yuvarlanır: motorun ürettiği çıktı tutarı (hücre, şube-ay POS komisyonu, ciro KDV ayrımı), bordronun yasal ara
 * yuvarlama noktaları ve yazma sınırı. Nerede yuvarlanmaz: ara hesaplar (stok, FIFO, ürün maliyeti, devir), oranlar ve
 * paylar, elle girilmiş değer. Toplamlar yuvarlanmış tutarlardan `sumKurus` ile alınır; paylaştırma `dagit` iledir.
 * Politikanın belge hâli: docs/hesap-sozlesmesi.md "Yuvarlama yeri".
 *
 * Bu modülün dışında yeni bir yerel yuvarlama yardımcısı (r2, round2, kurus ya da satır içi Math.round(x * 100) / 100)
 * tanımlanmaz: tests/para-yuvarlama-yasagi.test.ts bunu denetler. Henüz taşınmamış düz Math.round kopyaları o testin izin
 * listesindedir ve EX1 PR 11 ile birer birer buraya taşınır.
 */

/** Kuruş cinsinden en küçük tolerans (1e-6 kuruş) */
const TOLERANS_TABAN = 1e-6;
/** Göreli terim: kuruş cinsinden değerin 1e-14'ü (≈ 1e8 kuruşta, yani 1 milyon TL'de, tabanı geçer) */
const TOLERANS_GORELI = 1e-14;

/** İki tutarın "aynı" sayılması için en büyük (hariç) fark: yarım kuruş */
export const KURUS_ESIGI = 0.005;

/** v için kuruş cinsinden kayan nokta toleransı: max(1e-6, |v| × 100 × 1e-14) */
export function kurusToleransi(v: number): number {
  return Math.max(TOLERANS_TABAN, Math.abs(v) * 100 * TOLERANS_GORELI);
}

/** TL tutarı tamsayı kuruşa yuvarlar (yarım kuruş sıfırdan uzağa; −0 → 0). 12,345 → 1235; −0,125 → −13 */
export function toKurus(v: number): number {
  const n = Math.round(v * 100 + kurusToleransi(v) * Math.sign(v));
  return n === 0 ? 0 : n;
}

/** Tamsayı kuruşu TL'ye çevirir. 1235 → 12,35 */
export function fromKurus(n: number): number {
  return n === 0 ? 0 : n / 100;
}

/** TL tutarı kuruşa (2 ondalığa) yuvarlar: `fromKurus(toKurus(v))` */
export function kurus(v: number): number {
  return fromKurus(toKurus(v));
}

/**
 * Tutarları tamsayı kuruşta toplar ve TL döner: her tutar önce kuruşa yuvarlanır (zaten yuvarlanmışsa değişmez), sonra
 * tamsayı olarak toplanır; kayan nokta artığı birikmez ve sonuç tam çıkar (0,1 + 0,2 → 0,3).
 */
export function sumKurus(list: Iterable<number>): number {
  let n = 0;
  for (const v of list) n += toKurus(v);
  return fromKurus(n);
}

/**
 * Sürüm 1 dalı: hesap kuralı sürümü 1 olan ayların kuruşa yuvarlaması, düz `Math.round(v × 100) / 100` (tolerans yok,
 * yarım kuruş +∞ yönüne, −0 korunur). Bu aylar kapanıştaki kurala sabit: dışa aktarım ve muhasebe paketi o ayların
 * dosyasını bugünkü gibi bit düzeyinde aynı yazar (EX1 PR 11c; tests/paket-kitap-yuvarlama.test.ts). Yalnız sürüm
 * denetimiyle çağrılır (`ayKurus`, `ayToplam`; motorun `tekKurusAt` bayrağı); yeni kodda `kurus` kullanılır.
 */
export function surum1Kurus(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Ayın kuralıyla tek tutarı kuruşa yuvarlar: tek kuruş ayında (hesap kuralı sürümü ≥ 2; motorun `tekKurusAt(ay)`)
 * `kurus`, sürüm 1 ayında `surum1Kurus`
 */
export function ayKurus(tekKurus: boolean, v: number): number {
  return tekKurus ? kurus(v) : surum1Kurus(v);
}

/**
 * Ayın kuralıyla toplam: tek kuruş ayında `sumKurus` (tamsayı kuruşta, satırların toplamı toplama tam eşit); sürüm 1
 * ayında ham toplamın `surum1Kurus`'u (sıra korunur: bugünkü `r2(xs.reduce((a, b) => a + b, 0))` ile bit düzeyinde aynı)
 */
export function ayToplam(tekKurus: boolean, list: readonly number[]): number {
  return tekKurus ? sumKurus(list) : surum1Kurus(list.reduce((a, b) => a + b, 0));
}

/**
 * Ayların tutarlarının toplamı (Gelir-gider'in yıl sütunu; ekran ve çalışma kitabı aynı yardımcıdan, EX1 PR 11c): sürüm 1
 * aylarının tutarları bugünkü gibi ham toplanır (o aylar yalnızsa sonuç `xs.reduce((a, b) => a + b, 0)` ile bit düzeyinde
 * aynı), tek kuruş aylarının (sürüm ≥ 2; motorun `tekKurusAt(ay)`) motorda yuvarlanmış hücreleri tamsayı kuruşta
 * (`sumKurus`); ikisi birden varsa ikisinin toplamı
 */
export function aylarToplami(tekKurusAt: (ay: string) => boolean, parts: readonly { month: string; v: number }[]): number {
  const eski = parts.filter((p) => !tekKurusAt(p.month)).map((p) => p.v);
  const ham = eski.reduce((a, b) => a + b, 0);
  if (eski.length === parts.length) return ham;
  const tek = sumKurus(parts.filter((p) => tekKurusAt(p.month)).map((p) => p.v));
  return eski.length ? ham + tek : tek;
}

/** İki tutar yarım kuruştan az farklıysa aynıdır: |a − b| < 0,005 */
export function ayniTutar(a: number, b: number): boolean {
  return Math.abs(a - b) < KURUS_ESIGI;
}

/**
 * Toplamı ağırlıklarla en büyük kalan yöntemiyle paylaştırır: her pay tamsayı kuruştur ve payların toplamı her zaman
 * `kurus(toplam)`'a eşittir. Kuruş artığı en büyük kesir kalanına gider; eşitlikte öndeki sıra kazanır. Ağırlıklar
 * negatif olamaz; hepsi 0 (ya da toplamı 0) ise paylar eşit ağırlıklıdır. Boş listede boş liste döner. Negatif toplam,
 * mutlak değeriyle paylaştırılıp işareti geri verilir.
 */
export function dagit(toplam: number, agirliklar: readonly number[]): number[] {
  if (!Number.isFinite(toplam)) throw new RangeError("dagit: toplam sonlu bir sayı olmalı");
  if (agirliklar.some((w) => !Number.isFinite(w) || w < 0)) throw new RangeError("dagit: ağırlıklar sonlu ve negatif olmayan sayılar olmalı");
  const n = agirliklar.length;
  if (n === 0) return [];
  const isaret = toplam < 0 ? -1 : 1;
  const hedef = Math.abs(toKurus(toplam));
  const wSum = agirliklar.reduce((a, w) => a + w, 0);
  const w = wSum > 0 ? agirliklar : agirliklar.map(() => 1);
  const bolen = wSum > 0 ? wSum : n;
  const exact = w.map((x) => (hedef * x) / bolen);
  const taban = exact.map((x) => Math.floor(x));
  const kalan = exact.map((x, i) => x - taban[i]);
  // Kalanı büyük olan öne; eşitte indeks küçük olan öne
  const sira = kalan.map((_, i) => i).sort((a, b) => kalan[b] - kalan[a] || a - b);
  let artik = hedef - taban.reduce((a, x) => a + x, 0);
  // Kayan nokta sapması için güvenlik: artık 0..n-1 aralığı dışına çıkarsa sırayla dağıt ya da geri al
  for (let k = 0; artik > 0; k = (k + 1) % n, artik--) taban[sira[k]] += 1;
  while (artik < 0) {
    for (let k = n - 1; k >= 0 && artik < 0; k--) {
      if (taban[sira[k]] > 0) {
        taban[sira[k]] -= 1;
        artik += 1;
      }
    }
  }
  return taban.map((x) => fromKurus(isaret * x));
}
