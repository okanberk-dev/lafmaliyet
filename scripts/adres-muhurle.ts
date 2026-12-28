// Yeni veritabanının mühürlü adresini başka bir AUTH_SECRET'a (ve istenirse sunucunun iç adresine) yeniden mühürler. Adresi ve
// parolayı hiçbir yerde göstermez; veritabanına bağlanmaz. AUTH_SECRET değişecekse ÖNCE bu çalıştırılır (docs/YEDEK.md § 15):
//
//   PANEL_DATABASE_URL_SIFRELI='v1.…' ESKI_AUTH_SECRET='…' YENI_AUTH_SECRET='…' npx tsx scripts/adres-muhurle.ts
//
// Panel veritabanıyla aynı sunucuya taşınırken (docs/planlar/coolify-tasima.md § 7) IC_SUNUCU=<iç ad>:5432 eklenir: adresin yalnız
// sunucusu değişir, bağlantı TLS'siz olur (iç ağ). Gizli aynı kalıyorsa YENI_AUTH_SECRET verilmez.
// Değerler yalnız komut satırından okunur, .env.local'dan değil. Test: tests/adres-muhurle.test.ts

import { muhruAc, muhurle, MuhurHatasi, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { AdresHatasi, panelAdresi, type Ortam } from "../src/server/db/adres";

const HAZIR = "Yeni PANEL_DATABASE_URL_SIFRELI (gizli değildir):";

/** İç ağdaki adres: kullanıcı, parola ve veritabanı aynı, sunucu ve bağlantı biçimi başka */
function iceCevir(adres: string, sunucu: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*:\d{1,5}$/.test(sunucu)) throw new MuhurHatasi("IC_SUNUCU anlaşılmadı: ad:kapı biçiminde olmalı");
  const u = new URL(adres);
  u.host = sunucu;
  u.search = "?sslmode=disable";
  return u.href;
}

/** Yeni kutu. Açılıp aynı adresi verdiği görülmeden dönmez; hatası gizli taşımaz */
export function yenidenMuhurle(ortam: Ortam): string {
  const eski = ortam.ESKI_AUTH_SECRET?.trim() || ortam.AUTH_SECRET;
  const yeni = ortam.YENI_AUTH_SECRET?.trim() || eski;
  const sunucu = ortam.IC_SUNUCU?.trim();
  if (yeni === eski && !sunucu) throw new MuhurHatasi("Değişecek bir şey yok: YENI_AUTH_SECRET ya da IC_SUNUCU verin");
  const bulunan = panelAdresi({ ...ortam, AUTH_SECRET: eski });
  if (bulunan?.yer !== "yeni") throw new MuhurHatasi("PANEL_DATABASE_URL_SIFRELI verilmedi");
  // Kapı başka adı içeri almaz (scripts/tasima/compose.kapi.yml): yanlış yazılmış adres burada görülsün, yayında değil
  const { username, pathname } = new URL(bulunan.url);
  if (username !== "panel" || pathname !== "/panel") throw new MuhurHatasi("Yeni veritabanına yalnız panel kullanıcısı ve panel veritabanı adıyla bağlanılır");
  const adres = sunucu ? iceCevir(bulunan.url, sunucu) : bulunan.url;
  const kutu = muhurle(panelAnahtari(yeni).acik, "yeni-adres", adres);
  if (muhruAc(panelAnahtari(yeni).ozel, "yeni-adres", kutu) !== adres) throw new MuhurHatasi("Yeni kutu denetlenemedi");
  return kutu;
}

if (process.argv[1]?.endsWith("adres-muhurle.ts")) {
  try {
    const kutu = yenidenMuhurle(process.env);
    console.log(`${HAZIR}\n${kutu}`);
  } catch (e) {
    // Bu iki hatanın iletisi gizli taşımaz; başka hata taşıyabilir, yalnız adı yazılır
    console.error(`Mühürlenemedi: ${e instanceof MuhurHatasi || e instanceof AdresHatasi ? e.message : (e as Error).name}`);
    process.exitCode = 1;
  }
}
