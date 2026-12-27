import { bir, cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

const { num } = ortakBicim("en");
const sonGun = (gun: number) => (bir(gun) ? "in the last day" : `in the last ${gun} days`);

/**
 * Hata kaydının ekrandaki sözleri (src/lib/error-log.ts; docs/DIL.md): özet, güvenlik politikasının kararı ve sistemin satıra
 * yazdığı parçalar. Satır veritabanında Türkçe durur (`sinir`, `yer`); hatanın kendi iletisi, adı ve yığını veridir
 */
export const hataKaydiMetin = katalog("hata kaydı", {
  tr: {
    ozet: {
      yok: "Açık hata yok",
      birKritik: "Son 24 saatte bir sunucu / işlem hatası",
      kritik: (n: number) => `Son 24 saatte ${n} farklı sunucu / işlem hatası`,
      hata: (n: number) => `${n} açık hata`,
      uyari: (n: number) => `${n} açık uyarı (CSP)`,
    },
    bugun: (saat: string) => `bugün ${saat}`,
    dun: (saat: string) => `dün ${saat}`,
    /** "Sınır doldu" satırının iletisi; `kaynak` aşağıdaki `sinirKaynagi` */
    sinir: (gun: string, n: number | string, kaynak: string) => `Günlük sınır doldu (${gun}): o gün ${n} farklı ${kaynak} sonrakiler ayrı satır açmadı, yalnız sayıldı`,
    sinirKaynagi: { server: "sunucu hatasından", action: "işlem hatasından", client: "tarayıcı hatasından", csp: "CSP ihlalinden" },
    iletisiz: "(iletisiz hata)",
    /** Satırın "Yer"inde sistemin yazdığı parçalar */
    yer: {
      render: "Sayfa",
      route: "API yolu",
      action: "Sunucu eylemi",
      proxy: "Ara katman",
      error: "Sayfa hatası",
      rejection: "Yakalanmamış söz",
      boundary: "Hata ekranı",
      engellendi: "Engellendi",
      // Sabah işinin satırları (src/server/stok-defteri-gunluk.ts, stok-defteri-muhur.ts)
      sabah: "Sabah işi",
      defterMuhur: "stok defteri (mühür)",
      defterAcilis: "stok defteri (açılış)",
      muhurYazilamadi: "stok mührü yazılamadı",
    },
    yerKaynagi: (kaynak: string) => `kaynak ${kaynak}`,
    csp: {
      sinirNotu: "Bir gün 30'dan fazla farklı ihlal geldi; sonrakilerin ayrıntısı yalnız Vercel günlüğündeydi (bir saat).",
      engelleme: (gun: number, n: number, farkli: number) => `Güvenlik politikası uygulanıyor: son ${gun} günde ${n} engelleme (${farkli} farklı)`,
      engellemeSinir: "Güvenlik politikası uygulanıyor: günlük CSP sınırı doldu",
      engellemeNe: "Bir ekranın bir parçası yüklenmemiş olabilir; aşağıdaki CSP satırlarına bakın.",
      engellemeTeknik: "CSP_ENFORCE=1. Geri almak: Vercel'de değişkeni silip yeniden yayın.",
      temiz: "Güvenlik politikası uygulanıyor; açık engelleme yok",
      temizNe: "Başka kökenden betik, istek ve görsel yüklenemez.",
      temizTeknik: "CSP_ENFORCE=1.",
      ihlal: (gun: number, n: number, farkli: number) => `Güvenlik politikası henüz uygulanmasın: son ${gun} günde ${n} ihlal (${farkli} farklı)`,
      ihlalNe: "Uygulansaydı bu kaynaklar engellenirdi. Önce düzeltilsin, satırlar Çözüldü işaretlensin; son ihlalden sonra 7 gün temiz kalınca uygulanabilir.",
      ihlalTeknik: "CSP_ENFORCE açılmaz; politika Report-Only kalır.",
      toplaniyor: (gecen: number, gun: number) => `Güvenlik politikası: kanıt toplanıyor (${gecen}/${gun} gün)`,
      toplaniyorSinir: "Temiz günler o günden sayılır.",
      toplaniyorDuzeldi: "Son ihlal düzeltildi (Çözüldü); temiz günler son görülüşünden sayılır.",
      toplaniyorNe: (gun: number) => `Tarayıcılar politikanın engelleyeceği her kaynağı bildirir; ${gun} gün boyunca panelin kendi kodundan bildirim gelmezse uygulanabilir.`,
      toplaniyorTeknik: "CSP_ENFORCE kapalı (Report-Only); kayıt başlangıcı integration_state › errors.since.",
      hazir: (gun: number) => `Güvenlik politikası uygulanabilir: son ${gun} günde ihlal yok`,
      hazirNe: "Geliştirici politikayı açabilir; bir şey bozulursa geri almak tek bir ayardır.",
      hazirTeknik: "Vercel › Settings › Environment Variables › CSP_ENFORCE = 1 (Production), sonra yeniden yayın. Geri almak: değişkeni silip yeniden yayın (docs/DEPLOY.md › Güvenlik başlıkları).",
    },
  },
  en: {
    ozet: {
      yok: "No open errors",
      birKritik: "1 server or action error in the last 24 hours",
      kritik: (n) => `${num(n)} different server or action errors in the last 24 hours`,
      hata: (n) => cogul(num(n), "open error", "open errors"),
      uyari: (n) => `${cogul(num(n), "open warning", "open warnings")} (CSP)`,
    },
    bugun: (saat) => `today ${saat}`,
    dun: (saat) => `yesterday ${saat}`,
    sinir: (gun, n, kaynak) => `Daily limit reached (${gun}): ${n} different ${kaynak} that day; the rest were only counted`,
    sinirKaynagi: { server: "server errors", action: "action errors", client: "browser errors", csp: "CSP violations" },
    iletisiz: "(error without a message)",
    yer: {
      render: "Page",
      route: "API route",
      action: "Server action",
      proxy: "Middleware",
      error: "Page error",
      rejection: "Unhandled promise",
      boundary: "Error screen",
      engellendi: "Blocked",
      sabah: "Morning job",
      defterMuhur: "stock ledger (lock)",
      defterAcilis: "stock ledger (opening)",
      muhurYazilamadi: "the stock lock couldn’t be saved",
    },
    yerKaynagi: (kaynak) => `source ${kaynak}`,
    csp: {
      sinirNotu: "On one day there were more than 30 different violations; the details of the rest were only in the Vercel log (for one hour).",
      engelleme: (gun, n, farkli) => `The security policy is on: ${cogul(num(n), "block", "blocks")} ${sonGun(gun)} (${num(farkli)} different)`,
      engellemeSinir: "The security policy is on: the daily CSP limit was reached",
      engellemeNe: "Part of a screen may not have loaded; check the CSP lines below.",
      engellemeTeknik: "CSP_ENFORCE=1. To undo: delete the variable in Vercel and redeploy.",
      temiz: "The security policy is on; no open blocks",
      temizNe: "Scripts, requests and images from other sites can’t load.",
      temizTeknik: "CSP_ENFORCE=1.",
      ihlal: (gun, n, farkli) => `Don’t turn on the security policy yet: ${cogul(num(n), "violation", "violations")} ${sonGun(gun)} (${num(farkli)} different)`,
      ihlalNe: "If it were on, these sources would be blocked. Fix them first and mark the lines as resolved; it can be turned on after 7 clean days since the last violation.",
      ihlalTeknik: "Don’t set CSP_ENFORCE; the policy stays Report-Only.",
      toplaniyor: (gecen, gun) => `Security policy: collecting evidence (${gecen}/${gun} days)`,
      toplaniyorSinir: "Clean days are counted from that day.",
      toplaniyorDuzeldi: "The last violation was fixed (marked as resolved); clean days are counted from when it was last seen.",
      toplaniyorNe: (gun) => `Browsers report every source the policy would block; if nothing is reported from the panel’s own code for ${cogul(gun, "day", "days")}, it can be turned on.`,
      toplaniyorTeknik: "CSP_ENFORCE is off (Report-Only); the log started at integration_state › errors.since.",
      hazir: (gun) => `The security policy can be turned on: no violations ${sonGun(gun)}`,
      hazirNe: "The developer can turn it on; if something breaks, undoing it is a single setting.",
      hazirTeknik: "Vercel › Settings › Environment Variables › CSP_ENFORCE = 1 (Production), then redeploy. To undo: delete the variable and redeploy (docs/DEPLOY.md).",
    },
  },
});
