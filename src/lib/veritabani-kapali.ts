/**
 * Panel veritabanına ulaşamayınca (saf; sunucu, tarayıcı ve betikler kullanır). Düşen bağlantının sınıfı sunucuda bulunur
 * (src/server/db/kapali.ts) ve hatanın koduyla tarayıcıya gider: üretimde Next hatanın yalnız kodunu (`error.digest`)
 * geçirir, iletisi gizlidir. Kod `<sınıf>-<sayı>` biçimindedir (`kota-2871234567`); sunucunun kendi iletisi, adresi,
 * kullanıcısı ve veritabanı adı hiçbir yere gitmez. Ekran: src/components/panel/error-view.tsx, giriş: auth-ui.tsx.
 * Testler: tests/veritabani-kapali.test.ts, gerçek istemciyle tests/veritabani-kapali-sunucu.test.ts.
 *
 * - `kota`: aylık kullanım hakkı doldu; plan yükseltilene ya da yeni döneme kadar açılmaz
 * - `dolu`: çok fazla bağlantı var
 * - `kimlik`: kullanıcı, parola ya da veritabanı adı kabul edilmedi
 * - `adres`: sunucu adı bulunamadı ya da orada yanıt veren yok
 * - `sertifika`: güvenli bağlantı kurulamadı
 * - `ayar`: panelde adres yok ya da çözülemiyor
 * - `yanit_yok`: zamanında yanıt gelmedi ya da bağlantı koptu (yeniden deneme de düştü; src/server/db/retry.ts)
 * - `baska`: bağlantı başka bir nedenle kabul edilmedi
 */
export const KAPALI_SINIFLARI = ["kota", "dolu", "kimlik", "adres", "sertifika", "ayar", "yanit_yok", "baska"] as const;
export type KapaliSinifi = (typeof KAPALI_SINIFLARI)[number];

/** Hata kodunun sınıfı; bizim biçimimizde değilse (Next'in kendi kodu, yönlendirme sinyali) null */
export function kapaliSinifi(kod: unknown): KapaliSinifi | null {
  const m = typeof kod === "string" ? /^([a-z_]+)-\d{1,10}$/.exec(kod) : null;
  return KAPALI_SINIFLARI.find((s) => s === m?.[1]) ?? null;
}

/**
 * Ekranın kendiliğinden yeniden denemesi (src/components/panel/kapali-yoklama.ts): ekran açıldıktan 30 sn sonra, sonra
 * dakikada bir. `sureMs`: yanıt vermeyen denemenin sınırı (sunucunun iki bağlantı denemesi en çok 20 sn sürer).
 * `adres`: sağlık ucu, `tazeMs`'ten eski önbellek yanıtını vermeden (src/app/api/health/route.ts). İlk denemeden kısadır:
 * veritabanı kapanmadan önceki "açık" yanıtı ekranı aldatmasın
 */
export const KAPALI_YOKLAMA = { adres: "/api/health?taze=1", ilkMs: 30_000, araMs: 60_000, sureMs: 30_000, tazeMs: 20_000 } as const;

/** Sıradaki denemeye kalan süre. `acilis`: ekranın açıldığı an; `son`: son deneme (hiç yoksa null); geciktiyse 0 */
export function kapaliBekleme(i: { acilis: number; son: number | null; simdi: number }): number {
  const sirada = Math.max(i.acilis + KAPALI_YOKLAMA.ilkMs, i.son === null ? 0 : i.son + KAPALI_YOKLAMA.araMs);
  return Math.max(0, sirada - i.simdi);
}
