// Veritabanı taşıma görevi: panelin verisini eski sunucudan (Neon) kendi sunucumuzdaki yeni Postgres'e eksiksiz kopyalar ve
// eksiksiz olduğunu satır satır kanıtlar. Plan ve günün sırası: docs/planlar/coolify-tasima.md. Sunucuda postgres:18-alpine
// kapsayıcısında tek başına çalışır (scripts/tasima/compose.gorev.yml): bu dosya indirilir, özeti denetlenir, çalıştırılır. O yüzden
// tek dosyadır, npm bağımlılığı yoktur; yalnız node: modülleri ile psql, pg_dump ve pg_restore kullanır.
//
// Kipler (KIP):
//   anahtar  görevin anahtarını ve gizlisini üretir; açık anahtarı ve yeni veritabanının SCRAM doğrulayıcısını yazar
//   kur      yeni sunucuyu hazırlar (roller, ayarlar, işaret tabloları); panelin yeni adresini mühürlü yazar
//   bak      eski veritabanını yalnız okur: içinde ne var, kopyayı durduracak bir şey görünüyor mu. Kanıt değildir, kanıt prova
//   prova    hiçbir şeyi durdurmadan tam kopya ve karşılaştırma
//   son      eskiyi dondurur, kopyalar, karşılaştırır, bitiş işaretini koyar; başarılıysa eski donuk kalır
//   geri     bitiş işaretini kaldırır, dondurmayı çözer; yalnız panel yeni veritabanını kullanmaya başlamadıysa
//   kapat    panel yenisinde çalışırken görevin rolünü ve gizlilerini siler
//   durum    nerede kalındığını yazar; `son`dan sonra eski veritabanına yazılıp yazılmadığını da söyler
//
// Olağan akışta boş kalan değerler:
//   YEREL_FARKI=kabul       eskisinin sıralaması ya da harf çevirisi C.UTF-8'inkinden farklı, bilerek geçiliyor (bak söyler)
//   DEGISEN_KOPYA=sil       yeni veritabanındaki deneme kopyası elle değiştirilmiş, yine de silinsin
//   YENI_SUNUCU_KAYIP=evet  geri: yeni sunucu tamamen gitti, ona bakılmadan eskisi açılsın
//
// Güvenceler:
//   - Aynı KOSU bir daha hiç çalışmaz: sunucu yeniden başlayıp görevi eski değerlerle yeniden açsa da.
//   - Yalnız panelin dolu veritabanı kopyalanır: boş ya da başka bir veritabanının kusursuz kopyası da "eksiksiz" çıkardı.
//   - Bitmiş bir `son` ya da panelin kullanım işareti varken yeni veritabanına hiçbir şey yazılmaz.
//   - Kopya tek işlemde yüklenir; yarıda kalırsa yeni veritabanı boş kalır.
//   - `son` yarıda kalırsa dondurma kendiliğinden çözülür; çözülemezse açıkça söylenir. Bitiş işareti konmuşken ve
//     dondurmayı başka bir koşu devralmışken eskisi hiç açılmaz.
//   - Yazılan her satır süzgeçten geçer: adres, kullanıcı ve gizliler görünmez. Parolalar alt süreçlere yalnız ortamla gider.

import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, pbkdf2Sync, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Kullanıcıya söylenecek, beklenen hata: yığın izi yazılmaz. `kod`: sürecin çıkış kodu */
export class GorevHatasi extends Error {
  constructor(ileti, kod = 1) {
    super(ileti);
    this.name = "GorevHatasi";
    this.kod = kod;
  }
}

/** Eski veritabanı (kota dolduğu için) kapalı: yeniden denemek düzeltmez */
export class KapaliHatasi extends GorevHatasi {
  constructor() {
    super("Eski veritabanı kapalı: kullanım kotası dolmuş, bağlantı kabul etmiyor. Önce veritabanını sahibinin açması gerekir; yeniden denenmedi. Açılınca KOSU'ya yeni bir değer yazıp görevi yeniden başlatın");
    this.name = "KapaliHatasi";
  }
}

const hataMi = (e) => e instanceof GorevHatasi;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const saniye = (ms) => `${(ms / 1000).toFixed(1).replace(".", ",")} sn`;
const boyut = (bayt) => (bayt >= 1e9 ? `${(bayt / 1e9).toFixed(2)} GB` : `${(bayt / 1e6).toFixed(1)} MB`).replace(".", ",");

// ---------------------------------------------------------------------------------------------------------------- mühür
// Mühürlü kutu, sürüm 1. Panelin kopyası src/lib/muhurlu-kutu.ts; iki kopyanın birbirini okuduğunu testler sınar.

const AMACLAR = ["eski-adres", "yeni-adres"];
const OZEL_SARMAL = Buffer.from("302e020100300506032b656e04220420", "hex");
const ACIK_SARMAL = Buffer.from("302a300506032b656e032100", "hex");
const BASLIK = 32 + 12 + 16;

/** Katı base64url: Node'un çözücüsü yabancı karakteri sessizce atlar */
function base64urlCoz(metin) {
  if (!/^[A-Za-z0-9_-]+$/.test(metin)) return null;
  const b = Buffer.from(metin, "base64url");
  return b.toString("base64url") === metin ? b : null;
}

function hamAnahtar(metin, onEk) {
  const temiz = String(metin ?? "").trim();
  const ham = temiz.startsWith(onEk) ? base64urlCoz(temiz.slice(onEk.length)) : null;
  return ham?.length === 32 ? ham : null;
}

function acikNesne(metin) {
  const ham = hamAnahtar(metin, "acik1.");
  if (!ham) throw new GorevHatasi('Açık anahtar anlaşılmadı: "acik1." ile başlayan 49 karakter olmalı');
  return { ham, anahtar: createPublicKey({ key: Buffer.concat([ACIK_SARMAL, ham]), format: "der", type: "spki" }) };
}

function ozelNesne(metin) {
  const ham = hamAnahtar(metin, "ozel1.");
  if (!ham) throw new GorevHatasi("Görevin kendi anahtarı bozuk");
  const anahtar = createPrivateKey({ key: Buffer.concat([OZEL_SARMAL, ham]), format: "der", type: "pkcs8" });
  return { anahtar, acikHam: createPublicKey(anahtar).export({ format: "der", type: "spki" }).subarray(ACIK_SARMAL.length) };
}

/** Özel anahtarın karşılığı olan açık anahtar */
export const acikAnahtar = (ozel) => `acik1.${ozelNesne(ozel).acikHam.toString("base64url")}`;

export function anahtarCifti() {
  const { privateKey } = generateKeyPairSync("x25519");
  const ozel = `ozel1.${privateKey.export({ format: "der", type: "pkcs8" }).subarray(OZEL_SARMAL.length).toString("base64url")}`;
  return { acik: acikAnahtar(ozel), ozel };
}

function kutuAnahtari(privateKey, publicKey, geciciHam, aliciHam, amac) {
  let ortak;
  try {
    // Sonucu sıfır olan (etkisiz) açık anahtarı OpenSSL burada reddeder
    ortak = diffieHellman({ privateKey, publicKey });
  } catch {
    throw new GorevHatasi("Açık anahtar kullanılamıyor (mühürlü kutu ya da açık anahtar bozuk)");
  }
  return Buffer.from(hkdfSync("sha256", ortak, Buffer.concat([geciciHam, aliciHam]), `asil-panel/tasima/v1/${amac}`, 32));
}

function amacDenetle(amac) {
  if (!AMACLAR.includes(amac)) throw new GorevHatasi("Mühür amacı bilinmiyor");
}

/** Metni alıcının açık anahtarına mühürler */
export function muhurle(acik, amac, metin) {
  amacDenetle(amac);
  if (!metin) throw new GorevHatasi("Boş metin mühürlenmez");
  const alici = acikNesne(acik);
  const gecici = generateKeyPairSync("x25519");
  const geciciHam = gecici.publicKey.export({ format: "der", type: "spki" }).subarray(ACIK_SARMAL.length);
  const nonce = randomBytes(12);
  const sifre = createCipheriv("aes-256-gcm", kutuAnahtari(gecici.privateKey, alici.anahtar, geciciHam, alici.ham, amac), nonce);
  sifre.setAAD(Buffer.from(amac, "utf8"));
  const govde = Buffer.concat([sifre.update(metin, "utf8"), sifre.final()]);
  return `v1.${Buffer.concat([geciciHam, nonce, sifre.getAuthTag(), govde]).toString("base64url")}`;
}

/** Kutuyu açar; açılmazsa hata, yarım metin hiçbir zaman dönmez */
export function muhruAc(ozel, amac, kutu) {
  amacDenetle(amac);
  const temiz = String(kutu ?? "").trim();
  const b = temiz.startsWith("v1.") ? base64urlCoz(temiz.slice(3)) : null;
  if (!b || b.length <= BASLIK) throw new GorevHatasi('Mühürlü kutu anlaşılmadı: "v1." ile başlamalı ve eksiksiz olmalı');
  const alici = ozelNesne(ozel);
  const geciciHam = b.subarray(0, 32);
  const gonderen = acikNesne(`acik1.${geciciHam.toString("base64url")}`);
  const anahtar = kutuAnahtari(alici.anahtar, gonderen.anahtar, geciciHam, alici.acikHam, amac);
  try {
    const coz = createDecipheriv("aes-256-gcm", anahtar, b.subarray(32, 44), { authTagLength: 16 });
    coz.setAAD(Buffer.from(amac, "utf8"));
    coz.setAuthTag(b.subarray(44, BASLIK));
    return Buffer.concat([coz.update(b.subarray(BASLIK)), coz.final()]).toString("utf8");
  } catch {
    throw new GorevHatasi("Mühür açılmadı: kutu başka bir anahtara ya da amaca mühürlenmiş ya da kopyalanırken bozulmuş");
  }
}

/** Postgres'in parola yerine kabul ettiği SCRAM-SHA-256 doğrulayıcısı (RFC 7677): sunucu gizliyi hiç görmez, günlüğüne de yazamaz */
export function scramDogrulayici(gizli, tuz = randomBytes(16), tur = 4096) {
  if (!gizli) throw new GorevHatasi("Boş gizliden doğrulayıcı üretilmez");
  if (!/^[\x21-\x7e]+$/.test(gizli)) throw new GorevHatasi("Gizli yalnız görünür ASCII karakter taşıyabilir");
  const tuzlu = pbkdf2Sync(gizli, tuz, tur, 32, "sha256");
  const hmac = (k, m) => createHmac("sha256", k).update(m).digest();
  const saklanan = createHash("sha256").update(hmac(tuzlu, "Client Key")).digest("base64");
  return `SCRAM-SHA-256$${tur}:${tuz.toString("base64")}$${saklanan}:${hmac(tuzlu, "Server Key").toString("base64")}`;
}

// ---------------------------------------------------------------------------------------------------------------- adres

/** Bağlantı adresini parçalar. Hata iletisi adresin hiçbir parçasını taşımaz */
export function adresCoz(adres) {
  let u;
  try {
    u = new URL(String(adres ?? "").trim());
  } catch {
    throw new GorevHatasi("Eski veritabanının adresi anlaşılmadı");
  }
  const eksik = (ne) => new GorevHatasi(`Eski veritabanının adresinde ${ne} yok`);
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new GorevHatasi("Eski veritabanının adresi postgres:// ile başlamalı");
  if (!u.hostname) throw eksik("sunucu");
  if (!u.username) throw eksik("kullanıcı");
  if (!u.password) throw eksik("parola");
  if (u.pathname.length < 2) throw eksik("veritabanı adı");
  if (/-pooler\./.test(`${u.hostname}.`) || u.searchParams.get("pgbouncer") === "true") {
    throw new GorevHatasi("Eski veritabanının adresi havuzlu: kopya tek bir anlık görüntüyle çalışır, havuz bunu bozar. Havuzsuz (doğrudan) adres mühürlenmeli");
  }
  try {
    return {
      sunucu: u.hostname.replace(/^\[(.*)\]$/, "$1"), kapi: u.port || "5432", kullanici: decodeURIComponent(u.username), parola: decodeURIComponent(u.password),
      veritabani: decodeURIComponent(u.pathname.slice(1)), secenek: u.searchParams.get("options") ?? undefined, kanal: u.searchParams.get("channel_binding") ?? undefined,
    };
  } catch {
    throw new GorevHatasi("Eski veritabanının adresi anlaşılmadı (kaçış karakterleri bozuk)");
  }
}

// --------------------------------------------------------------------------------------------------------------- süzgeç

const MASKE = "[gizli]";
/** Her yerde geçebilecek adlar: yalnız çift tırnak içinde gizlenir, yoksa yazı okunmaz olurdu */
const YAYGIN_AD = new Set(["panel", "postgres", "public", "admin", "root", "user", "main", "test", "app"]);
const kacis = (m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Yazılan her satırın geçtiği süzgeç: bilinen gizlileri her yazılışıyla, adrese ve IP'ye benzeyen her şeyi `[gizli]` yapar */
export function suzgecKur() {
  const parcalar = new Set();
  const adlar = new Set();
  let desen = null;
  const kur = () => {
    const uzundan = (a, b) => b.length - a.length;
    const p = [...parcalar].sort(uzundan).map(kacis);
    const a = [...adlar].filter((x) => x.length > 3 && !YAYGIN_AD.has(x)).sort(uzundan).map((x) => `(?<![\\p{L}\\p{N}_-])${kacis(x)}(?![\\p{L}\\p{N}_-])`);
    const t = [...adlar].map((x) => `(?<=")${kacis(x)}(?=")`);
    desen = p.length + a.length + t.length ? new RegExp([...p, ...a, ...t].join("|"), "gu") : null;
  };
  const gizle = (metin) => {
    if (!metin || metin.length < 4) return;
    for (const m of [metin, encodeURIComponent(metin), JSON.stringify(metin).slice(1, -1), metin.replaceAll("'", "''")]) parcalar.add(m);
    kur();
  };
  const ad = (...yeniler) => {
    for (const x of yeniler) if (x) for (const m of [x, encodeURIComponent(x)]) adlar.add(m);
    kur();
  };
  const suz = (metin) => {
    let s = metin.replace(/postgres(?:ql)?:\/\/\S+/gi, MASKE);
    if (desen) s = s.replace(desen, MASKE);
    return s
      .replace(/[\w.-]*neon\.(?:tech|build)/gi, MASKE)
      // Bağlantı hatasının andığı ad (sertifikanın içindeki de) önceden bilinmeyebilir
      .replace(/((?:certificate for|host name|server at|on socket|host) )"[^"]*"/gi, `$1"${MASKE}"`)
      .replace(/(?<!sürüm )(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.]*\d)/g, (x) => (isIP(x) ? MASKE : x))
      .replace(/(?<![\w:])[0-9a-f:]*:[0-9a-f:]*:[0-9a-f:.]*(?![\w:])/gi, (x) => (x !== "::" && isIP(x) === 6 ? MASKE : x));
  };
  return {
    gizle, ad, suz,
    adres(a) {
      gizle(a.parola);
      gizle(a.sunucu);
      ad(a.sunucu.includes(".") ? a.sunucu.split(".")[0] : undefined, a.kullanici, a.veritabani);
    },
    /** Parça parça gelen çıktıyı satırlara böler, her satırı bütün hâliyle süzer: gizli değer iki parçaya bölünse de kaçmaz */
    akis(satirda) {
      let kalan = Buffer.alloc(0);
      const ver = (b) => satirda(suz(b.toString("utf8").replace(/\r$/, "")));
      return {
        yaz(parca) {
          kalan = Buffer.concat([kalan, Buffer.isBuffer(parca) ? parca : Buffer.from(parca)]);
          for (let i; (i = kalan.indexOf(10)) >= 0; kalan = kalan.subarray(i + 1)) ver(kalan.subarray(0, i));
        },
        bitir() {
          if (kalan.length) ver(kalan);
          kalan = Buffer.alloc(0);
        },
      };
    },
  };
}

const suzgec = suzgecKur();
const baslangic = Date.now();
const yaz = (metin = "") => {
  for (const satir of String(metin).split("\n")) process.stdout.write(`${suzgec.suz(satir)}\n`);
};
const adim = (metin) => yaz(`[${saniye(Date.now() - baslangic)}] ${metin}`);

// -------------------------------------------------------------------------------------------------- /durum'daki dosyalar

function dosyayaYaz(yol, metin) {
  const f = openSync(yol, "wx", 0o600);
  try {
    writeSync(f, metin);
    fsyncSync(f);
  } finally {
    closeSync(f);
  }
}

function klasoruKaydet(klasor) {
  const f = openSync(klasor, "r");
  try {
    fsyncSync(f);
  } finally {
    closeSync(f);
  }
}

const geciciAd = (klasor) => join(klasor, `.gecici-${randomBytes(6).toString("hex")}`);

/** Dosya ya eski ya yeni hâliyle durur, yarım kalmaz */
function durumYaz(klasor, ad, icerik) {
  const gecici = geciciAd(klasor);
  dosyayaYaz(gecici, JSON.stringify(icerik));
  renameSync(gecici, join(klasor, ad));
  klasoruKaydet(klasor);
}

/** Yalnız yoksa yazar; iki görev aynı anda denerse birininki kalır. Dönen: diskteki içerik */
function ilkKezYaz(klasor, ad, icerik) {
  const gecici = geciciAd(klasor);
  dosyayaYaz(gecici, JSON.stringify(icerik));
  try {
    linkSync(gecici, join(klasor, ad));
    klasoruKaydet(klasor);
  } catch (e) {
    if (e?.code !== "EEXIST") throw e;
  } finally {
    unlinkSync(gecici);
  }
  return durumOku(klasor, ad);
}

function durumOku(klasor, ad) {
  const yol = join(klasor, ad);
  if (!existsSync(yol)) return null;
  try {
    return JSON.parse(readFileSync(yol, "utf8"));
  } catch {
    throw new GorevHatasi(`Görevin kendi dosyası okunamadı: ${ad}`);
  }
}

const kosuDosyasi = (kosu) => `${createHash("sha256").update(kosu).digest("hex").slice(0, 32)}.json`;

/**
 * Koşu bekçisi: KOSU'nun kaydı, iş başlamadan önce ve yalnız bir kez açılır. Kayıt varsa (yarım, boş ya da bitmiş) o koşu bir daha
 * çalışmaz. Kayıt açılamıyorsa koşu da başlamaz.
 * @returns {{ yeni: boolean, onceki?: { kip?: string, basladi?: string, bitti?: string, sonuc?: string } }}
 */
export function kosuBaslat(klasor, kosu, kip) {
  const yer = join(klasor, "kosular");
  const yol = join(yer, kosuDosyasi(kosu));
  try {
    mkdirSync(yer, { recursive: true, mode: 0o700 });
    dosyayaYaz(yol, JSON.stringify({ kosu, kip, basladi: new Date().toISOString() }));
    klasoruKaydet(yer);
    return { yeni: true };
  } catch (e) {
    if (e?.code !== "EEXIST" || !existsSync(yol)) throw new GorevHatasi(`Koşunun kaydı yazılamadı (${e?.code ?? "bilinmeyen neden"}): hiçbir şey yapılmadı`);
  }
  let onceki = {};
  try {
    onceki = JSON.parse(readFileSync(yol, "utf8"));
  } catch {
    // Yarım kalmış kayıt da "başladı" demektir
  }
  return { yeni: false, onceki };
}

/** Koşunun sonucunu kaydına ekler */
export function kosuBitir(klasor, kosu, sonuc) {
  const yer = join(klasor, "kosular");
  let eski = {};
  try {
    eski = JSON.parse(readFileSync(join(yer, kosuDosyasi(kosu)), "utf8"));
  } catch {
    // Kaydı bozulmuş koşunun da sonucu yazılır
  }
  durumYaz(yer, kosuDosyasi(kosu), { kosu, ...eski, bitti: new Date().toISOString(), sonuc });
}

// ---------------------------------------------------------------------------------------------------------------- girdi

/** Kipler ve istedikleri değişkenler */
const ISTENEN = {
  anahtar: [], kur: ["YENI_SUNUCU", "KAPI", "PANEL_ACIK_ANAHTAR"], bak: ["ESKI_ADRES_MUHURLU"], prova: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"],
  son: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"], geri: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"], kapat: ["YENI_SUNUCU"], durum: [],
};
export const KIPLER = Object.keys(ISTENEN);

const SUNUCU = /^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/;
const COZUCULER = {
  YENI_SUNUCU(d) {
    const m = SUNUCU.exec(d);
    return m && Number(m[2] ?? 5432) <= 65535 ? { sunucu: m[1], kapi: m[2] ?? "5432" } : 'yalnız sunucunun adı olmalı ("ad" ya da "ad:numara")';
  },
  KAPI(d) {
    const m = SUNUCU.exec(d);
    return m?.[2] && Number(m[2]) >= 1 && Number(m[2]) <= 65535 ? { sunucu: m[1], kapi: m[2] } : '"ad:numara" biçiminde olmalı';
  },
  PANEL_ACIK_ANAHTAR: (d) => (hamAnahtar(d, "acik1.") ? { deger: d } : "panelin açık anahtarı olmalı (acik1.…)"),
  ESKI_ADRES_MUHURLU: (d) => (/^v1\.[A-Za-z0-9_-]{81,}$/.test(d) ? { deger: d } : "mühürlü kutu olmalı (v1.…); düz adres yazılmaz"),
};

/** Ortamı denetler. Yanlışsa hangi değişkenin neden yanlış olduğunu söyler, değerini yazmaz */
export function girdiOku(ortam) {
  const oku = (ad) => {
    const d = (ortam[ad] ?? "").trim();
    if (!d) throw new GorevHatasi(`${ad} verilmemiş`, 2);
    if (/^__.*__$/.test(d)) throw new GorevHatasi(`${ad} doldurulmamış: yer tutucu duruyor`, 2);
    return d;
  };
  const coz = (ad) => {
    const r = COZUCULER[ad](oku(ad));
    if (typeof r === "string") throw new GorevHatasi(`${ad} anlaşılmadı: ${r}`, 2);
    return r;
  };
  const kip = oku("KIP");
  if (!Object.hasOwn(ISTENEN, kip)) throw new GorevHatasi(`KIP bilinmiyor; şunlardan biri olmalı: ${KIPLER.join(", ")}`, 2);
  const kosu = oku("KOSU");
  if (kosu.length > 200) throw new GorevHatasi("KOSU en çok 200 karakter olabilir", 2);
  const al = (ad) => {
    if (ISTENEN[kip].includes(ad)) return coz(ad);
    try {
      return coz(ad);
    } catch {
      return undefined; // Bu kip istemiyor; varsa ve anlaşılıyorsa kullanılır
    }
  };
  return { kip, kosu, yeniSunucu: al("YENI_SUNUCU"), kapi: al("KAPI"), panelAcik: al("PANEL_ACIK_ANAHTAR")?.deger, eskiKutu: al("ESKI_ADRES_MUHURLU")?.deger };
}

// ------------------------------------------------------------------------------------------------ alt süreçler ve psql

/** Durdurma isteği (sunucu kapanıyor, süre doldu, denetim bağlantısı koptu): çalışan kopya kesilir, temizlik yine yapılır */
const kesme = { neden: null, surecler: new Set() };
function kes(neden) {
  if (kesme.neden) return;
  kesme.neden = neden;
  for (const s of kesme.surecler) s.kill("SIGKILL");
}
function kesmeDenetle() {
  if (kesme.neden) throw new GorevHatasi(kesme.neden);
}

/** Oturumlarımızın adı: ortak ön ek ve bu koşunun izi. Ağı kesilmiş kendi oturumumuzu başka bir görevinkinden ayırır */
const UYGULAMA = "panel-tasima";
let uygulamaAdi = UYGULAMA;

const CANLI_TUT = "keepalives=1 keepalives_idle=30 keepalives_interval=10 keepalives_count=3 tcp_user_timeout=60000";

function altSurec(komut, secenekler, bag, { kesilir = true, girdi = "pipe" } = {}) {
  if (kesilir) kesmeDenetle();
  const ortam = { PATH: process.env.PATH, HOME: "/tmp", LC_ALL: "C.UTF-8", ...(process.env.SSL_CERT_FILE ? { SSL_CERT_FILE: process.env.SSL_CERT_FILE } : {}), ...bag.ortam };
  const s = spawn(komut, secenekler, { env: ortam, stdio: [girdi, "pipe", "pipe"] });
  if (kesilir) {
    kesme.surecler.add(s);
    s.once("close", () => kesme.surecler.delete(s));
  }
  return s;
}

/** Eski sunucu: her zaman şifreli ve sertifikası denetlenen bağlantı */
function eskiBaglanti(a) {
  return {
    ad: "eski", kullanici: a.kullanici,
    ortam: {
      PGHOST: a.sunucu, PGPORT: a.kapi, PGUSER: a.kullanici, PGPASSWORD: a.parola, PGDATABASE: a.veritabani, PGSSLMODE: "verify-full", PGSSLROOTCERT: "system",
      PGCONNECT_TIMEOUT: "30", PGGSSENCMODE: "disable", PGAPPNAME: uygulamaAdi, ...(a.secenek ? { PGOPTIONS: a.secenek } : {}), ...(a.kanal ? { PGCHANNELBINDING: a.kanal } : {}),
    },
  };
}

/** Yeni sunucu: yalnız iç ağdan, süper kullanıcı `tasima` ya da panelin kendi rolüyle */
const yeniBaglanti = (yer, kullanici, parola, veritabani = "panel") => ({
  ad: "yeni", kullanici,
  ortam: { PGHOST: yer.sunucu, PGPORT: yer.kapi, PGUSER: kullanici, PGPASSWORD: parola, PGDATABASE: veritabani, PGSSLMODE: "disable", PGCONNECT_TIMEOUT: "10", PGGSSENCMODE: "disable", PGAPPNAME: uygulamaAdi },
});

const SUNUCU_ADI = { eski: "Eski veritabanı", yeni: "Yeni veritabanı" };

/** pg_dump, pg_restore ve psql'in iletisinden yalnız nedeni alır: DETAIL ve CONTEXT satırları satırın içeriğini taşıyabilir */
function nedeni(metin) {
  const satirlar = metin.split("\n").map((x) => x.trim()).filter((x) => x && !/^(DETAIL|CONTEXT|LINE \d+|Command was|\^|STATEMENT|QUERY|WHERE)\b/i.test(x));
  const hatalar = satirlar.filter((x) => /error|fatal|panic|failed|could not|lost|terminated|closed/i.test(x));
  return (hatalar.length ? hatalar : satirlar).slice(0, 4).join(" · ").slice(0, 600) || "neden yazılmadı";
}

/** Bağlantı kurulamadı ya da koptu: kapalı veritabanını ötekilerden ayırır. Temizliğin oturumları kesilmez, onların hatası kendi nedenini söyler */
function baglantiHatasi(bag, stderr, kuruldu, kesilir) {
  if (bag.ad === "eski" && /exceeded the .*quota|compute time quota/i.test(stderr)) return new KapaliHatasi();
  if (kesilir && kesme.neden) return new GorevHatasi(kesme.neden);
  return new GorevHatasi(`${SUNUCU_ADI[bag.ad]}: ${kuruldu ? "bağlantı koptu" : "bağlantı kurulamadı"} (${nedeni(stderr)})`);
}

/** Sorgu hatası; `durum`: SQLSTATE */
class SorguHatasi extends GorevHatasi {
  constructor(bag, durum, ileti) {
    super(`${SUNUCU_ADI[bag.ad]}: ${ileti} (${durum})`);
    this.durum = durum;
  }
}

/** İki tarafta da aynı: karşılaştırılan metin yalnız veriye bağlı olsun, oturumu hiçbir süre sınırı kesmesin */
const OTURUM_AYARLARI = {
  TimeZone: "UTC", DateStyle: "ISO, YMD", IntervalStyle: "postgres", extra_float_digits: "1", bytea_output: "hex", lc_monetary: "C", search_path: "", row_security: "off",
  xmloption: "content", client_encoding: "UTF8", client_min_messages: "warning", standard_conforming_strings: "on", quote_all_identifiers: "off",
  statement_timeout: "0", lock_timeout: "0", idle_in_transaction_session_timeout: "0", idle_session_timeout: "0", transaction_timeout: "0",
};

/** Açık duran tek bir psql: sorguları sırayla gönderir, satırları JSON olarak alır. Bağlantı koparsa bekleyen iş hatayla döner */
export class Oturum {
  #surec;
  #kuyruk = Promise.resolve();
  #bekleyen = null;
  #satirlar = [];
  #kalan = Buffer.alloc(0);
  #stderr = "";
  #bitti = null;
  #kuruldu = false;
  #kapaninca = [];

  constructor(bag, { kesilir = true } = {}) {
    this.bag = bag;
    this.#surec = altSurec("psql", ["-X", "-q", "-A", "-t", "-d", CANLI_TUT], bag, { kesilir });
    this.#surec.stdin.on("error", () => {});
    this.#surec.stderr.on("data", (d) => (this.#stderr = (this.#stderr + d).slice(-4000)));
    this.#surec.stdout.on("data", (d) => this.#oku(d));
    this.#surec.on("error", (e) => (this.#stderr += `\nerror: psql ${e.code ?? "çalışmadı"}`));
    this.#surec.on("close", () => {
      this.#bitti = baglantiHatasi(bag, this.#stderr, this.#kuruldu, kesilir);
      this.#bekleyen?.red(this.#bitti);
      this.#bekleyen = null;
      for (const f of this.#kapaninca) f(this.#bitti);
    });
  }

  #oku(d) {
    this.#kalan = Buffer.concat([this.#kalan, d]);
    for (let i; (i = this.#kalan.indexOf(10)) >= 0; this.#kalan = this.#kalan.subarray(i + 1)) {
      const satir = this.#kalan.subarray(0, i).toString("utf8");
      const b = this.#bekleyen;
      if (satir !== `${b?.im}.`) {
        this.#satirlar.push(satir);
        continue;
      }
      const satirlar = this.#satirlar;
      this.#satirlar = [];
      this.#bekleyen = null;
      this.#kuruldu = true;
      b.tamam(satirlar);
    }
  }

  get acik() {
    return !this.#bitti;
  }

  /** Beklenmedik kapanmayı dinler (denetim bağlantısı) */
  kapaninca(f) {
    this.#kapaninca.push(f);
  }

  /** Tek deyim; `sure` dolarsa oturum kapatılır (deyim sunucuda da biter) */
  #gonder(sql, sure) {
    const is = this.#kuyruk.then(async () => {
      if (this.#bitti) throw this.#bitti;
      const im = randomBytes(12).toString("hex");
      const satirlar = await new Promise((tamam, red) => {
        const saat = setTimeout(() => {
          this.#stderr = `error: ${saniye(sure)} içinde yanıt gelmedi`;
          this.#surec.kill("SIGKILL");
        }, sure);
        this.#bekleyen = { im, tamam: (x) => (clearTimeout(saat), tamam(x)), red: (e) => (clearTimeout(saat), red(e)) };
        this.#surec.stdin.write(`${sql}\n;\n\\echo ${im}S :ERROR :SQLSTATE\n\\echo ${im}M :LAST_ERROR_MESSAGE\n\\echo ${im}.\n`);
      });
      const son = satirlar.findLastIndex((x) => x.startsWith(`${im}S `));
      const [, hata, durum] = satirlar[son].split(" ");
      if (hata !== "false") throw new SorguHatasi(this.bag, durum, satirlar.slice(son + 1).join(" ").slice(im.length + 2).slice(0, 400));
      return satirlar.slice(0, son);
    });
    this.#kuyruk = is.catch(() => {});
    return is;
  }

  /** Sonuç beklenmeyen deyim */
  async yap(sql, sure = 120_000) {
    await this.#gonder(sql, sure);
  }

  /** Satırlar, her biri bir nesne */
  async sor(sql, sure = 120_000) {
    const satirlar = await this.#gonder(`select pg_catalog.row_to_json("$s$")::text from (${sql}\n) "$s$"`, sure);
    return satirlar.filter(Boolean).map((x) => JSON.parse(x));
  }

  async tek(sql, sure) {
    return (await this.sor(sql, sure))[0];
  }

  /** İşlem içinde; hata olursa geri alınır */
  async islem(f) {
    await this.yap("begin");
    try {
      const r = await f();
      await this.yap("commit");
      return r;
    } catch (e) {
      await this.yap("rollback").catch(() => {});
      throw e;
    }
  }

  kapat() {
    this.#kapaninca = [];
    this.#surec.stdin.end("\\q\n");
    setTimeout(() => this.#surec.kill("SIGKILL"), 5_000).unref();
  }
}

/** Bağlanır ve oturumun ayarlarını kurar */
export async function oturumAc(bag, secenek) {
  const o = new Oturum(bag, secenek);
  const ayarlar = Object.entries(OTURUM_AYARLARI).map(([k, v]) => `(${t(k)}, ${t(v)})`).join(", ");
  await o.sor(`select pg_catalog.set_config(v.k, v.d, false) from (values ${ayarlar}) v(k, d) where exists (select 1 from pg_catalog.pg_settings p where p.name = v.k)`);
  return o;
}

/** SQL metin değeri ve adı */
const t = (metin) => (String(metin).includes("\\") ? ` E'${String(metin).replaceAll("\\", "\\\\").replaceAll("'", "''")}'` : `'${String(metin).replaceAll("'", "''")}'`);
const ad = (x) => `"${String(x).replaceAll('"', '""')}"`;

// ------------------------------------------------------------------------------------------------ veritabanının resmi

/** Kopyalanan şemalar: sistemin, Neon'un ve görevin kendi şeması dışında hepsi */
const SEMA = (n) => `${n}.nspname !~ '^(pg_|neon)' and ${n}.nspname not in ('information_schema', 'tasima')`;
const DOKUM_SECIMI = ["--exclude-schema=neon*", "--exclude-extension=neon*"];

/**
 * Yapının bütün nesneleri: adı (türü ve tam adı) ve tanımı. Sunucu sürümleri arasındaki tek bilinçli eleme burada: Postgres 18 boş
 * bırakılamayan her sütun için ayrıca bir kısıt kaydı tutar, 17 ve öncesi tutmaz; sütunun kendisi iki tarafta da karşılaştırıldığı
 * için bu kayıtlar yalnız iki taraf da 18 ise listeye girer. Tanımı yeni sürümde başka yazılan nesne burada düzeltilmez, `farkBul`
 * onu ölçü veritabanıyla ayırt eder.
 */
const yapiSql = (enDusukSurum) => `
with e as (select classid, objid from pg_depend where deptype = 'e'),
n as (select oid, nspname from pg_namespace n where ${SEMA("n")}),
r as (select c.* from pg_class c join n on n.oid = c.relnamespace where not exists (select 1 from e where e.classid = 'pg_class'::regclass and e.objid = c.oid)),
y(k, o, s, t) as (
  select 'pg_namespace'::regclass::oid, oid, 0, '' from n
  union all
  select 'pg_class'::regclass, c.oid, 0, json_build_array(c.relkind, c.relpersistence, c.relrowsecurity, c.relforcerowsecurity, c.relreplident,
      (select string_agg(x, ',' order by x) from unnest(c.reloptions) x), (select amname from pg_am where oid = c.relam and c.relkind in ('r', 'm')),
      pg_get_partkeydef(c.oid), pg_get_expr(c.relpartbound, c.oid), (select string_agg(i.inhparent::regclass::text, ',' order by i.inhseqno) from pg_inherits i where i.inhrelid = c.oid),
      nullif(c.reloftype, 0)::regtype::text, case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid) end)::text
    from r c where c.relkind in ('r', 'p', 'v', 'm', 'c', 'f')
  union all
  select 'pg_class'::regclass, c.oid, 0, json_build_array(c.relpersistence, format_type(q.seqtypid, null), q.seqstart, q.seqincrement, q.seqmin, q.seqmax, q.seqcache, q.seqcycle,
      (select d.deptype::text || ' ' || d.refobjid::regclass::text || '.' || a.attname from pg_depend d join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
        where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')))::text
    from r c join pg_sequence q on q.seqrelid = c.oid
  union all
  select 'pg_class'::regclass, a.attrelid, a.attnum, json_build_array(row_number() over (partition by a.attrelid order by a.attnum), format_type(a.atttypid, a.atttypmod), a.attnotnull,
      case when a.attcollation <> ty.typcollation then a.attcollation::regcollation::text end, a.attidentity, a.attgenerated, pg_get_expr(ad.adbin, ad.adrelid),
      a.attstorage, a.attcompression, nullif(a.attstattarget, -1), (select array_agg(x) from unnest(a.attoptions) x where x !~ '^pg_attver=[0-9]+$')::text, a.attislocal, a.attinhcount)::text
    from pg_attribute a join r on r.oid = a.attrelid and r.relkind in ('r', 'p', 'v', 'm', 'c', 'f') join pg_type ty on ty.oid = a.atttypid
      left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
    where a.attnum > 0 and not a.attisdropped
  union all
  select 'pg_class'::regclass, i.indexrelid, 0, json_build_array(pg_get_indexdef(i.indexrelid), i.indisvalid, i.indisclustered, i.indisreplident,
      (select string_agg(h.inhparent::regclass::text, ',') from pg_inherits h where h.inhrelid = i.indexrelid),
      (select string_agg(a.attnum || ':' || a.attstattarget, ',' order by a.attnum) from pg_attribute a where a.attrelid = i.indexrelid and a.attstattarget >= 0))::text
    from pg_index i join r on r.oid = i.indrelid
  union all
  select 'pg_constraint'::regclass, c.oid, 0, json_build_array(c.contype, pg_get_constraintdef(c.oid), c.convalidated)::text
    from pg_constraint c left join r on r.oid = c.conrelid left join pg_type d on d.oid = c.contypid left join n on n.oid = d.typnamespace
    where (r.oid is not null or n.oid is not null) and not (c.contype = 'f' and c.conparentid <> 0) ${enDusukSurum < 18 ? "and c.contype <> 'n'" : ""}
  union all
  select 'pg_trigger'::regclass, g.oid, 0, json_build_array(pg_get_triggerdef(g.oid), g.tgenabled)::text from pg_trigger g join r on r.oid = g.tgrelid where not g.tgisinternal and g.tgparentid = 0
  union all
  select 'pg_rewrite'::regclass, w.oid, 0, json_build_array(pg_get_ruledef(w.oid), w.ev_enabled)::text from pg_rewrite w join r on r.oid = w.ev_class where w.rulename <> '_RETURN'
  union all
  select 'pg_policy'::regclass, p.oid, 0, json_build_array(p.polcmd, p.polpermissive, (select string_agg(case when x = 0 then 'public' else pg_get_userbyid(x) end, ',' order by x) from unnest(p.polroles) x),
      pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))::text from pg_policy p join r on r.oid = p.polrelid
  union all
  select 'pg_proc'::regclass, p.oid, 0, pg_get_functiondef(p.oid) from pg_proc p join n on n.oid = p.pronamespace where p.prokind <> 'a'
  union all
  select 'pg_proc'::regclass, p.oid, 0, json_build_array(g.aggkind, g.aggnumdirectargs, g.aggtransfn::text, g.aggfinalfn::text, g.aggcombinefn::text, g.aggserialfn::text, g.aggdeserialfn::text,
      g.aggmtransfn::text, g.aggminvtransfn::text, g.aggmfinalfn::text, g.aggfinalextra, g.aggmfinalextra, g.aggfinalmodify, g.aggmfinalmodify, nullif(g.aggsortop, 0)::regoperator::text,
      format_type(g.aggtranstype, null), g.aggtransspace, case when g.aggmtranstype <> 0 then format_type(g.aggmtranstype, null) end, g.agginitval, g.aggminitval, format_type(p.prorettype, null), p.proparallel)::text
    from pg_aggregate g join pg_proc p on p.oid = g.aggfnoid join n on n.oid = p.pronamespace
  union all
  select 'pg_type'::regclass, y.oid, 0, case y.typtype
      when 'e' then json_build_array('sayım', (select json_agg(v.enumlabel order by v.enumsortorder) from pg_enum v where v.enumtypid = y.oid))
      when 'd' then json_build_array('alan', format_type(y.typbasetype, y.typtypmod), y.typnotnull, pg_get_expr(y.typdefaultbin, 0), y.typcollation::regcollation::text)
      when 'r' then (select json_build_array('aralık', format_type(g.rngsubtype, null), g.rngcollation::regcollation::text, g.rngcanonical::text, g.rngsubdiff::text, g.rngmultitypid::regtype::text,
        (select o.opcname from pg_opclass o where o.oid = g.rngsubopc)) from pg_range g where g.rngtypid = y.oid)
      else json_build_array('temel') end::text
    from pg_type y join n on n.oid = y.typnamespace where y.typtype in ('e', 'd', 'r') or (y.typtype = 'b' and not (y.typcategory = 'A' and y.typelem <> 0))
  union all
  select 'pg_extension'::regclass, x.oid, 0, json_build_array(n.nspname)::text from pg_extension x join pg_namespace n on n.oid = x.extnamespace where x.extname !~ '^neon'
  union all
  select 'pg_statistic_ext'::regclass, x.oid, 0, json_build_array(pg_get_statisticsobjdef(x.oid), nullif(x.stxstattarget, -1))::text from pg_statistic_ext x join n on n.oid = x.stxnamespace
  union all
  select 'pg_collation'::regclass, x.oid, 0, json_build_array(x.collprovider, x.collisdeterministic, x.collencoding, x.collcollate, x.collctype,
      coalesce(to_jsonb(x) ->> 'colllocale', to_jsonb(x) ->> 'colliculocale'), to_jsonb(x) ->> 'collicurules')::text from pg_collation x join n on n.oid = x.collnamespace
  union all
  select 'pg_ts_config'::regclass, x.oid, 0, json_build_array((select p.prsname from pg_ts_parser p where p.oid = x.cfgparser),
      (select string_agg(m.maptokentype || ':' || m.mapdict::regdictionary::text, ',' order by m.maptokentype, m.mapseqno) from pg_ts_config_map m where m.mapcfg = x.oid))::text from pg_ts_config x join n on n.oid = x.cfgnamespace
  union all
  select 'pg_ts_dict'::regclass, x.oid, 0, json_build_array((select p.tmplname from pg_ts_template p where p.oid = x.dicttemplate), x.dictinitoption)::text from pg_ts_dict x join n on n.oid = x.dictnamespace
  union all
  select 'pg_ts_parser'::regclass, x.oid, 0, '' from pg_ts_parser x join n on n.oid = x.prsnamespace
  union all
  select 'pg_ts_template'::regclass, x.oid, 0, '' from pg_ts_template x join n on n.oid = x.tmplnamespace
  union all
  select 'pg_operator'::regclass, x.oid, 0, json_build_array(x.oprkind, x.oprleft::regtype::text, x.oprright::regtype::text, x.oprresult::regtype::text, x.oprcom::regoperator::text, x.oprnegate::regoperator::text,
      x.oprcode::text, x.oprrest::text, x.oprjoin::text, x.oprcanmerge, x.oprcanhash)::text from pg_operator x join n on n.oid = x.oprnamespace
  union all
  select 'pg_opclass'::regclass, x.oid, 0, '' from pg_opclass x join n on n.oid = x.opcnamespace
  union all
  select 'pg_opfamily'::regclass, x.oid, 0, '' from pg_opfamily x join n on n.oid = x.opfnamespace
  union all
  select 'pg_conversion'::regclass, x.oid, 0, x.conproc::text from pg_conversion x join n on n.oid = x.connamespace
  union all
  select 'pg_cast'::regclass, x.oid, 0, json_build_array(nullif(x.castfunc, 0)::regprocedure::text, x.castcontext, x.castmethod)::text from pg_cast x where x.oid >= 16384
  union all
  select 'pg_language'::regclass, x.oid, 0, '' from pg_language x where x.oid >= 16384
  union all
  select 'pg_am'::regclass, x.oid, 0, '' from pg_am x where x.oid >= 16384
  union all
  select 'pg_transform'::regclass, x.oid, 0, '' from pg_transform x where x.oid >= 16384
  union all
  select 'pg_event_trigger'::regclass, x.oid, 0, x.evtevent from pg_event_trigger x
  union all
  select 'pg_foreign_data_wrapper'::regclass, x.oid, 0, '' from pg_foreign_data_wrapper x
  union all
  select 'pg_foreign_server'::regclass, x.oid, 0, '' from pg_foreign_server x
  union all
  select 'pg_publication'::regclass, x.oid, 0, json_build_array(x.puballtables, x.pubinsert, x.pubupdate, x.pubdelete, x.pubtruncate, x.pubviaroot,
      (select string_agg(b.prrelid::regclass::text || coalesce(' ' || pg_get_expr(b.prqual, b.prrelid), '') || coalesce(' ' || b.prattrs::text, ''), ',' order by b.prrelid::regclass::text) from pg_publication_rel b where b.prpubid = x.oid),
      (select string_agg(s.nspname, ',' order by s.nspname) from pg_publication_namespace b join pg_namespace s on s.oid = b.pnnspid where b.pnpubid = x.oid))::text from pg_publication x
),
yorum as (
  select d.classoid k, d.objoid o, d.objsubid s, d.description t from pg_description d
  where (d.objoid >= 16384 or (d.classoid = 'pg_namespace'::regclass and exists (select 1 from n where n.oid = d.objoid)))
    and not exists (select 1 from e where e.classid = d.classoid and e.objid = d.objoid)
)
select i.type || ' ' || i.identity as ad, y.t as tanim from y cross join lateral pg_identify_object(y.k, y.o, y.s) i where not exists (select 1 from e where e.classid = y.k and e.objid = y.o)
union all
select 'comment ' || i.type || ' ' || i.identity, y.t from yorum y cross join lateral pg_identify_object(y.k, y.o, y.s) i
  where i.identity is not null and coalesce(i.schema, case when i.type in ('schema', 'extension') then i.name end, '') !~ '^(neon|tasima$)'
    and i.identity !~ '^"?(neon|tasima[."])' and not (i.type like 'table%' and i.identity ~ ' on (neon|tasima)')`;

const DENETIM_SQL = (satir) => `select encode(sha256(convert_to((${satir}.*)::text, 'UTF8')), 'hex') o`;
const TOPLA = [1, 17, 33, 49].map((i) => `coalesce(sum(('x' || substr(o, ${i}, 16))::bit(64)::bigint), 0)::text`).join(" || ':' || ");

/**
 * Bir ilişkinin satır sayısı ve sıradan bağımsız özeti: her satırın bütün metninin SHA-256'sı dört parçada toplanır. Aynı satırdan
 * iki tane varsa ikisi de toplama girer; NULL ile boş metin satırın metninde ayrı yazılır.
 */
const ozetSql = (kaynak) => `select count(*)::text as satir, ${TOPLA} as ozet from (${DENETIM_SQL('"$satır$"')} from ${kaynak} as "$satır$") "$o$"`;

const TABLO_SQL = `select format('%I.%I', n.nspname, c.relname) as ad, pg_table_size(c.oid)::float8 as boy from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and ${SEMA("n")} and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') order by 2 desc, 1`;
const SAYAC_LISTESI = `select format('%I.%I', n.nspname, c.relname) as ad, q.seqincrement::text as artis, q.seqcycle as dongu from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_sequence q on q.seqrelid = c.oid
  where ${SEMA("n")} and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') order by 1`;
const BUYUK_NESNE_SQL = `select count(*)::text as satir, ${TOPLA} as ozet from (select encode(sha256(convert_to(oid::text || ':', 'UTF8') || lo_get(oid)), 'hex') o from pg_largeobject_metadata) "$o$"`;

const UZUN = 60 * 60_000;

/** Sayaçların o anki hâli; sayaçlar anlık görüntüye bağlı değildir */
async function sayaclariOku(o) {
  const liste = await o.sor(SAYAC_LISTESI);
  if (!liste.length) return {};
  const degerler = await o.sor(liste.map((x) => `select ${t(x.ad)} as ad, last_value::text as son, is_called as cagrildi from ${x.ad}`).join(" union all "));
  const son = new Map(degerler.map((x) => [x.ad, x]));
  return Object.fromEntries(liste.map((x) => [x.ad, { son: son.get(x.ad).son, cagrildi: son.get(x.ad).cagrildi, artis: x.artis, dongu: x.dongu }]));
}

async function nesneleriOku(o, enDusukSurum) {
  return Object.fromEntries((await o.sor(yapiSql(enDusukSurum))).map((x) => [x.ad, x.tanim]));
}

async function ozetGorunumleriOku(o) {
  const liste = await o.sor(`select format('%I.%I', n.nspname, c.relname) as ad, c.relispopulated as dolu, rtrim(pg_get_viewdef(c.oid), ';') as tanim from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'm' and ${SEMA("n")} order by 1`);
  const cikan = {};
  for (const x of liste) {
    const simdi = await o.tek(ozetSql(`(${x.tanim})`), UZUN);
    const duran = x.dolu ? await o.tek(ozetSql(`only ${x.ad}`), UZUN) : { satir: "0", ozet: "boş" };
    cikan[x.ad] = { dolu: x.dolu, ...duran, taze: x.dolu && simdi.ozet === duran.ozet && simdi.satir === duran.satir };
  }
  return cikan;
}

/**
 * Veritabanının resmi: tablolar (satır sayısı ve özet), sayaçlar, nesneler, büyük nesneler, özet görünümler. Birden çok oturum
 * verilirse tablolar aralarında paylaşılır (eski tarafta hepsi aynı anlık görüntüyü okur).
 */
export async function resimAl(oturumlar, enDusukSurum) {
  const [ilk] = oturumlar;
  const kuyruk = await ilk.sor(TABLO_SQL);
  const tablolar = Object.fromEntries(kuyruk.map((x) => [x.ad, null]));
  await Promise.all(oturumlar.map(async (o) => {
    for (let x; (x = kuyruk.shift()); ) tablolar[x.ad] = await o.tek(ozetSql(`only ${x.ad}`), UZUN);
  }));
  return { tablolar, sayaclar: await sayaclariOku(ilk), nesneler: await nesneleriOku(ilk, enDusukSurum), buyukNesneler: await ilk.tek(BUYUK_NESNE_SQL, UZUN), ozetGorunumler: await ozetGorunumleriOku(ilk), ayarlar: {}, davranis: {} };
}

/** Verinin sonucunu değiştirebilen, yeni oturumun başlangıç değerleri */
const DAVRANIS_AYARLARI = [
  "TimeZone", "DateStyle", "IntervalStyle", "bytea_output", "extra_float_digits", "standard_conforming_strings", "backslash_quote", "default_text_search_config", "xmloption", "array_nulls",
  "transform_null_equals", "default_transaction_isolation", "default_transaction_deferrable", "search_path", "row_security", "timezone_abbreviations", "plpgsql.variable_conflict",
];
const HARFLER = "abcçdefgğhıijklmnoöpqrsştuüvwxyzABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZ0123456789 -_.,";
/** Harf çevirisi ve sıralama sunucunun yereline bağlıdır; ayarla düzeltilmez, farklıysa kopya başlamaz */
const YEREL_SQL = `select lower(${t(HARFLER)}) || '|' || upper(${t(HARFLER)}) || '|' || initcap('ilk ISI ığdır şiir') as harf, (select string_agg(x, '' order by x) from regexp_split_to_table(${t(HARFLER)}, '') x) as siralama`;

async function davranisOku(o) {
  const satirlar = await o.sor(`select name as ad, reset_val as deger from pg_settings where name in (${DAVRANIS_AYARLARI.map(t).join(", ")})`);
  return Object.fromEntries(satirlar.map((x) => [x.ad, x.deger]));
}

const SALT_OKUNUR = "default_transaction_read_only";
const ACIKLAMA = "veritabanının açıklaması";

/** Veritabanının açıklaması ile veritabanına ya da bu role yazılmış ayarlar; dar olan geniş olanı ezer. Dondurmanın ve Neon'un kendi ayarları girmez */
async function ayarlariOku(o, rol = "current_user") {
  const satirlar = await o.sor(`select split_part(k, '=', 1) as ad, substr(k, strpos(k, '=') + 1) as deger from pg_db_role_setting s, unnest(s.setconfig) k
    where s.setdatabase in (0, (select oid from pg_database where datname = current_database())) and s.setrole in (0, (select oid from pg_roles where rolname = ${rol})) order by (s.setdatabase <> 0)::int + 2 * (s.setrole <> 0)::int`);
  const { yorum } = await o.tek("select shobj_description(oid, 'pg_database') as yorum from pg_database where datname = current_database()");
  return Object.fromEntries([...satirlar.filter((x) => x.ad !== SALT_OKUNUR && !x.ad.startsWith("neon")).map((x) => [x.ad, x.deger]), ...(yorum === null ? [] : [[ACIKLAMA, yorum]])]);
}

/** Noktalı ayarı sunucu tanımaz: içine ne konduğu bilinmez, değeri yazılmaz */
export const ayarYaz = (k, d) => (k.includes(".") ? `${k} (değeri yazılmaz)` : `${k}=${d}`);

/** Resmin tek satırlık özeti: kopya bittikten sonra yeni tarafta bir şey değişti mi */
export function resimOzeti(r) {
  const sirala = (n) => Object.entries(n).sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash("sha256").update(JSON.stringify([sirala(r.tablolar), sirala(r.sayaclar), sirala(r.nesneler), r.buyukNesneler, sirala(r.ozetGorunumler)])).digest("hex");
}

// --------------------------------------------------------------------------------------------------------- karşılaştırma

const TURLER = [
  ["materialized view column", "özet görünüm sütunu"], ["composite type column", "bileşik tür alanı"], ["foreign table column", "dış tablo sütunu"], ["view column", "görünüm sütunu"], ["table column", "sütun"],
  ["table constraint", "kısıt"], ["domain constraint", "alan kısıtı"], ["materialized view", "özet görünüm"], ["composite type", "bileşik tür"], ["foreign table", "dış tablo"], ["event trigger", "olay tetiği"],
  ["statistics object", "istatistik"], ["text search configuration", "arama ayarı"], ["text search dictionary", "arama sözlüğü"], ["large object", "büyük nesne"], ["publication", "yayın"], ["extension", "uzantı"],
  ["sequence", "sayaç"], ["function", "işlev"], ["procedure", "yordam"], ["aggregate", "toplama işlevi"], ["operator class", "işleç sınıfı"], ["operator", "işleç"], ["collation", "sıralama"], ["trigger", "tetik"],
  ["schema", "şema"], ["policy", "satır güvenliği kuralı"], ["index", "dizin"], ["table", "tablo"], ["view", "görünüm"], ["domain", "alan"], ["type", "tür"], ["rule", "kural"], ["cast", "dönüşüm"],
];
function nesneAdi(ham) {
  if (ham.startsWith("comment ")) return `açıklama (${nesneAdi(ham.slice(8))})`;
  const [en, tr] = TURLER.find(([x]) => ham.startsWith(`${x} `)) ?? ["", ""];
  return en ? `${tr}${ham.slice(en.length)}` : ham;
}
const kisalt = (m) => (m.length > 220 ? `${m.slice(0, 220)}…` : m).replace(/\s+/g, " ");
const sayacYaz = (s) => `${s.son}${s.cagrildi ? "" : " (henüz kullanılmamış)"}`;
/** Sayacın en son verdiği değer; hiç vermediyse ilk değerinden bir önceki */
const sayacYeri = (s) => BigInt(s.son) - (s.cagrildi ? 0n : BigInt(s.artis));

/** Sayaç kopya sürerken ilerledi: yenisi iki okumanın arasında olmalı */
function sayacArada(once, sonra, yeni) {
  const [a, b, y] = [sayacYeri(once), sayacYeri(sonra), sayacYeri(yeni)];
  const yon = BigInt(once.artis) < 0n ? -1n : 1n;
  const [ka, kb, ky] = [a * yon, b * yon, y * yon];
  return ka <= kb ? ky >= ka && ky <= kb : once.dongu && (ky >= ka || ky <= kb);
}

/**
 * İki resmin farkı. `olcu`: eski yapının yeni sunucuda yeniden okunmuş hâli; tanımı iki sürümde başka yazılan nesne ancak ölçüdekiyle
 * birebir aynıysa fark sayılmaz (notlara yazılır). `eski.sayaclarSonra`: kopya bittikten sonraki ikinci okuma (yalnız `prova`).
 */
export function farkBul(eski, yeni, { olcu } = {}) {
  const farklar = [];
  const notlar = [];
  let ilerleyen = 0;
  const gez = (a, b, adi, bak) => {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!Object.hasOwn(b, k)) farklar.push(`${adi(k)}: yenisinde yok`);
      else if (!Object.hasOwn(a, k)) farklar.push(`${adi(k)}: eskisinde yok`);
      else bak(k, a[k], b[k]);
    }
  };
  gez(eski.tablolar, yeni.tablolar, (k) => `tablo ${k}`, (k, a, b) => {
    if (a.satir !== b.satir) farklar.push(`tablo ${k}: eskisinde ${a.satir} satır, yenisinde ${b.satir}`);
    else if (a.ozet !== b.ozet) farklar.push(`tablo ${k}: satır sayısı aynı (${a.satir}), içerik farklı`);
  });
  gez(eski.sayaclar, yeni.sayaclar, (k) => `sayaç ${k}`, (k, a, b) => {
    const sonra = eski.sayaclarSonra?.[k] ?? a;
    if (a.son !== sonra.son || a.cagrildi !== sonra.cagrildi) {
      ilerleyen += 1;
      if (!sayacArada(a, sonra, b)) farklar.push(`sayaç ${k}: eskisinde ${sayacYaz(a)} ile ${sayacYaz(sonra)} arasındaydı, yenisinde ${sayacYaz(b)}`);
    } else if (a.son !== b.son || a.cagrildi !== b.cagrildi) farklar.push(`sayaç ${k}: eskisinde ${sayacYaz(a)}, yenisinde ${sayacYaz(b)}`);
  });
  gez(eski.nesneler, yeni.nesneler, nesneAdi, (k, a, b) => {
    if (a === b) return;
    if (olcu && olcu[k] === b) notlar.push(`${nesneAdi(k)}: tanımı yeni sürümde başka yazılıyor, anlamı aynı (eski yapı yeni sunucuda okununca birebir aynı çıktı). Eskisi: ${kisalt(a)}; yenisi: ${kisalt(b)}`);
    else farklar.push(`${nesneAdi(k)}: tanımı farklı (eskisi: ${kisalt(a)}; yenisi: ${kisalt(b)})`);
  });
  if (eski.buyukNesneler.satir !== yeni.buyukNesneler.satir) farklar.push(`büyük nesneler: eskisinde ${eski.buyukNesneler.satir}, yenisinde ${yeni.buyukNesneler.satir}`);
  else if (eski.buyukNesneler.ozet !== yeni.buyukNesneler.ozet) farklar.push(`büyük nesneler: sayısı aynı (${eski.buyukNesneler.satir}), içerik farklı`);
  gez(eski.ozetGorunumler, yeni.ozetGorunumler, (k) => `özet görünüm ${k}`, (k, a, b) => {
    if (a.dolu !== b.dolu) farklar.push(`özet görünüm ${k}: ${b.dolu ? "eskisi boş, yenisi dolu" : "eskisi dolu, yenisi boş"}`);
    else if (b.dolu && !b.taze) farklar.push(`özet görünüm ${k}: yenisindeki içerik tablolarla tutmuyor`);
    else if (b.dolu && a.ozet !== b.ozet) {
      if (a.taze) farklar.push(`özet görünüm ${k}: içerik farklı`);
      else notlar.push(`özet görünüm ${k}: eskisi güncel değildi, yenisi tablolardan yeniden hesaplandı`);
    }
  });
  for (const [k, d] of Object.entries(eski.ayarlar)) {
    const y = yeni.ayarlar[k];
    if (y !== d) farklar.push(`ayar ${k}: ${y === undefined ? "yenisinde yok" : k.includes(".") ? "değeri farklı" : `eskisinde ${kisalt(d)}, yenisinde ${kisalt(y)}`}`);
  }
  const no = yeni.islemNo;
  if (no && no.sayac <= no.saklanan) farklar.push(`işlem sayacı ${no.sayac}: satırlarda saklanan en yüksek numaranın (${no.saklanan}) ötesinde değil`);
  for (const [k, d] of Object.entries(eski.davranis)) if (yeni.davranis[k] !== undefined && yeni.davranis[k] !== d) farklar.push(`davranış ${k}: eskisinde ${kisalt(d)}, yenisinde ${kisalt(yeni.davranis[k])}`);
  return { farklar, notlar, ilerleyen };
}

const sayilar = (r) => ({ tablo: Object.keys(r.tablolar).length, satir: Object.values(r.tablolar).reduce((a, x) => a + BigInt(x.satir), 0n).toString(), sayac: Object.keys(r.sayaclar).length });

export function sonSatir({ farklar, ilerleyen }, resim) {
  if (farklar.length) return `EKSİK: ${farklar.length} fark: ${farklar.slice(0, 12).join("; ")}${farklar.length > 12 ? "; … (ötekiler yukarıda)" : ""}`;
  const s = sayilar(resim);
  return `EKSİKSİZ: ${s.tablo} tablo, ${s.satir} satır, ${s.sayac} sayaç birebir aynı${ilerleyen ? ` (${ilerleyen} sayaç kopya sürerken ilerledi, yenisi iki okumanın arasında)` : ""}`;
}

// --------------------------------------------------------------------------------------------------- eskisi taşınabilir mi

const SURUM_SQL = "current_setting('server_version_num')::int / 10000";

/** Tablo sahibinden başka bir role verilmiş her yetki, türüne göre; kopya hiçbirini taşımaz (--no-privileges) */
const YETKI_SQL = `select ne, count(*)::int as adet from (
    select case when c.relkind = 'S' then 'sayaç' else 'tablo' end || ' yetkisi' as ne, a.grantee, c.relowner as sahip from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(c.relacl) a where ${SEMA("n")}
    union all select 'sütun yetkisi', a.grantee, c.relowner from pg_attribute s join pg_class c on c.oid = s.attrelid join pg_namespace n on n.oid = c.relnamespace, aclexplode(s.attacl) a where not s.attisdropped and ${SEMA("n")}
    union all select 'işlev yetkisi', a.grantee, p.proowner from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(p.proacl) a where ${SEMA("n")}
    union all select 'tür yetkisi', a.grantee, y.typowner from pg_type y join pg_namespace n on n.oid = y.typnamespace, aclexplode(y.typacl) a where ${SEMA("n")}
    union all select 'şema yetkisi', a.grantee, n.nspowner from pg_namespace n, aclexplode(n.nspacl) a where ${SEMA("n")}
    union all select 'öntanımlı yetki', a.grantee, v.defaclrole from pg_default_acl v left join pg_namespace n on n.oid = v.defaclnamespace, aclexplode(v.defaclacl) a where n.oid is null or ${SEMA("n")}
    union all select 'veritabanı yetkisi', a.grantee, d.datdba from pg_database d, aclexplode(d.datacl) a where d.datname = current_database()
  ) y where grantee not in (0, sahip) group by ne order by ne`;

/** Çalışan panelde boş olamayacak tablolar. `ingredients`: panelin "veritabanı boş" sayması da ona bakar (scripts/seed.ts) */
const PANELIN_TABLOLARI = ["drizzle.__drizzle_migrations", "public.users", "public.branches", "public.ingredients"];

/** Yanlış bir veritabanının (boş, başka uygulamanın) kusursuz kopyası da "eksiksiz" çıkar, panel boş açılırdı. Dönen: nedeni ya da null */
async function panelinDegil(eski) {
  if ((await eski.tek("select to_regclass('tasima.kayit') is not null as var")).var) return "Eski adres yeni veritabanını gösteriyor (içinde taşımanın kendi kayıtları var)";
  const eksik = [];
  for (const x of PANELIN_TABLOLARI) {
    if (!(await eski.tek(`select to_regclass(${t(x)}) is not null as var`)).var) eksik.push(`${x} yok`);
    else if (!(await eski.tek(`select exists (select 1 from ${x}) as dolu`)).dolu) eksik.push(`${x} boş`);
  }
  return eksik.length ? `Bu, panelin dolu veritabanı değil (${eksik.join(", ")}): adres yanlış ya da veritabanı boş` : null;
}

/** Kopyayı durduracak ya da raporda söylenecek her şey. `yeni` yoksa uzantılar ve yerel karşılaştırılmaz */
async function engelleriBul(eski, yeni) {
  const engeller = [];
  const notlar = [];
  const yabanci = await panelinDegil(eski);
  if (yabanci) engeller.push(yabanci);
  const liste = async (sql) => (await eski.sor(`select x::text as x from (${sql}) q(x) order by 1`)).map((r) => r.x);
  const uzantiDisi = (sinif, oid) => `not exists (select 1 from pg_depend d where d.classid = '${sinif}'::regclass and d.objid = ${oid} and d.deptype = 'e')`;
  const engel = async (ne, sql) => {
    const x = await liste(sql);
    if (x.length) engeller.push(`${ne}: ${x.slice(0, 8).join(", ")}${x.length > 8 ? ` ve ${x.length - 8} tane daha` : ""}`);
  };
  const { surum, kodlama } = await eski.tek(`select ${SURUM_SQL} as surum, pg_encoding_to_char(encoding) as kodlama from pg_database where datname = current_database()`);
  if (surum > 18) engeller.push(`Eski sunucu Postgres ${surum}: görevin araçları en çok 18'i okur`);
  if (surum < 14) engeller.push(`Eski sunucu Postgres ${surum}: denenmemiş sürüm`);
  if (kodlama !== "UTF8") engeller.push(`Karakter kodlaması ${kodlama}, UTF8 değil`);
  await engel("Mantıksal abonelik", "select subname from pg_subscription where subdbid = (select oid from pg_database where datname = current_database())");
  await engel("Olay tetiği", `select evtname from pg_event_trigger e where ${uzantiDisi("pg_event_trigger", "e.oid")}`);
  await engel("Dış veri kaynağı", `select fdwname from pg_foreign_data_wrapper f where ${uzantiDisi("pg_foreign_data_wrapper", "f.oid")} union all select srvname from pg_foreign_server`);
  await engel("Bütün tabloları kapsayan yayın", "select pubname from pg_publication where puballtables");
  await engel("Makine kodundan işlev", `select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang where l.lanname in ('c', 'internal') and p.prokind <> 'a'
    and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'i') and ${SEMA("n")} and ${uzantiDisi("pg_proc", "p.oid")}`);
  await engel("Yalnız süper kullanıcının kurabildiği tür ya da işleç sınıfı", `select y.oid::regtype::text from pg_type y join pg_namespace n on n.oid = y.typnamespace where y.typtype = 'b' and not (y.typcategory = 'A' and y.typelem <> 0) and ${SEMA("n")} and ${uzantiDisi("pg_type", "y.oid")}
    union all select o.opcname from pg_opclass o join pg_namespace n on n.oid = o.opcnamespace where ${SEMA("n")} and ${uzantiDisi("pg_opclass", "o.oid")}
    union all select o.prsname from pg_ts_parser o join pg_namespace n on n.oid = o.prsnamespace where ${SEMA("n")} and ${uzantiDisi("pg_ts_parser", "o.oid")}
    union all select o.tmplname from pg_ts_template o join pg_namespace n on n.oid = o.tmplnamespace where ${SEMA("n")} and ${uzantiDisi("pg_ts_template", "o.oid")}
    union all select l.lanname from pg_language l where l.oid >= 16384 and ${uzantiDisi("pg_language", "l.oid")} union all select a.amname from pg_am a where a.oid >= 16384 and ${uzantiDisi("pg_am", "a.oid")}`);
  await engel("Belli bir role bağlı satır güvenliği kuralı", `select p.polname || ' (' || p.polrelid::regclass::text || ')' from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where p.polroles <> '{0}' and ${SEMA("n")}`);
  await engel("Güvenlik etiketi", "select provider || ' ' || objoid::text from pg_seclabel");
  await engel("Okuma yetkimiz olmayan", `select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p', 'm', 'S') and ${SEMA("n")} and not has_table_privilege(c.oid, 'select')
    union all select n.nspname from pg_namespace n where ${SEMA("n")} and not has_schema_privilege(n.oid, 'usage')`);
  await engel("Satırları bizden gizlenebilecek tablo (satır güvenliği)", `select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace, pg_roles r
    where r.rolname = current_user and not r.rolbypassrls and not r.rolsuper and c.relrowsecurity and (c.relforcerowsecurity or not pg_has_role(c.relowner, 'usage')) and ${SEMA("n")}`);

  const uzantilar = await eski.sor("select x.extname as ad, x.extversion as surum, n.nspname as sema from pg_extension x join pg_namespace n on n.oid = x.extnamespace where x.extname <> 'plpgsql' and x.extname !~ '^neon' order by 1");
  const onceden = [];
  if (yeni) {
    for (const x of uzantilar) {
      const v = await yeni.tek(`select v.version as surum, v.trusted as guvenli from pg_available_extension_versions v join pg_available_extensions a on a.name = v.name and a.default_version = v.version where v.name = ${t(x.ad)}`);
      if (!v) engeller.push(`Uzantı yeni sunucuda yok: ${x.ad}`);
      else {
        if (!v.guvenli && x.sema !== "public") engeller.push(`Uzantı ${x.ad} yalnız süper kullanıcıyla kurulur ve public dışında bir şemada (${x.sema})`);
        else if (!v.guvenli) onceden.push(x.ad);
        if (v.surum !== x.surum) notlar.push(`Uzantı ${x.ad}: eskisinde ${x.surum}, yenisinde ${v.surum}`);
      }
    }
    const [a, b] = [await eski.tek(YEREL_SQL), await yeni.tek(YEREL_SQL)];
    const farkli = [["büyük/küçük harf çevirisi", "harf"], ["metin sıralaması", "siralama"]].filter(([, k]) => a[k] !== b[k]).map(([ne]) => ne).join(" ve ");
    if (farkli && process.env.YEREL_FARKI === "kabul") notlar.push(`İki sunucuda farklı: ${farkli}. YEREL_FARKI=kabul ile bilerek geçildi`);
    else if (farkli) engeller.push(`İki sunucuda farklı: ${farkli}. Yeni veritabanı bilerek C.UTF-8 ile kuruludur; satırlar ve sayaçlar bundan etkilenmez, listelerin sırası ve harf araması değişebilir. Kabul ediliyorsa YEREL_FARKI=kabul ile yeniden başlatın`);
  }
  const neon = await eski.sor(`select c.oid::regclass::text as ad, has_schema_privilege(n.oid, 'usage') and has_table_privilege(c.oid, 'select') as okunur from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname ~ '^neon' order by 1`);
  if (neon.length) {
    const adet = [];
    for (const x of neon) adet.push(`${x.ad} (${x.okunur ? `${(await eski.tek(`select count(*)::text as n from ${x.ad}`)).n} satır` : "okunamıyor"})`);
    notlar.push(`Neon'un kendi şemalarındaki tablolar kopyalanmaz: ${adet.join(", ")}`);
  }
  const yetkiler = await eski.sor(YETKI_SQL);
  if (yetkiler.length) notlar.push(`Başka rollere verilmiş yetkiler taşınmaz, yeni sunucuda yalnız panelin rolü var: ${yetkiler.map((x) => `${x.adet} ${x.ne}`).join(", ")}`);
  const { baskasinin } = await eski.tek(`select count(*) as baskasinin from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${SEMA("n")} and c.relowner <> (select oid from pg_roles where rolname = current_user)`);
  if (baskasinin > 0) notlar.push(`Sahibi başka rol olan ${baskasinin} tablo ya da dizin var: yenisinde hepsi panelin rolünün olur`);
  const komsular = await eski.sor(`select datname as ad, case when has_database_privilege(oid, 'connect') or pg_has_role('pg_read_all_stats', 'usage') then pg_database_size(oid)::float8 end as boy
    from pg_database where not datistemplate and datname not in (current_database(), 'postgres') order by 1`);
  if (!komsular.length) notlar.push("Aynı sunucuda kopyalanmayan başka veritabanı yok");
  else notlar.push(`Aynı sunucuda ${komsular.length} veritabanı daha var ve kopyalanmaz: ${komsular.map((x) => `${x.ad} (${x.boy === null ? "boyutu okunamıyor" : boyut(x.boy)})`).join(", ")}`);
  const islem = { ...(await saklananIslemNo(eski)), eskiSayac: await islemSayaci(eski), yeniSayac: yeni ? await islemSayaci(yeni) : 0n };
  islem.hedef = islemNoHedefi(islem);
  if (islem.hedef === null) engeller.push(`Satırlarda saklanan en yüksek işlem numarası (${islem.saklanan}) yeni sunucunun sayacından (${islem.yeniSayac}) çok uzak: sayaç en çok ${ISLEM_NO_SINIRI} ilerletilir`);
  return { surum, engeller, notlar, onceden, uzantilar, islem };
}

// -------------------------------------------------------------------------------------------------------- yeni sunucu

const KILIT = "7340299101";

async function kilitAl(o) {
  const { al } = await o.tek(`select pg_try_advisory_lock(${KILIT}) as al`);
  if (!al) throw new GorevHatasi("Yeni veritabanında şu an başka bir taşıma görevi çalışıyor: iki görev aynı anda çalışmaz, hiçbir şey yapılmadı. Çalışan görev yoksa ağı kesilmiş bir görevin bağlantısı kalmıştır: iki dakika içinde kendiliğinden kapanır, sonra KOSU'ya yeni bir değer yazıp yineleyin");
}

/**
 * Temizliğin oturumu: denetim oturumu duruyorsa o, kopmuşsa yenisi; ikisinde de görevin kilidi bizdedir, başka görev başlayamaz. Kilit
 * başka bir görevdeyse null; yeni sunucuya ulaşılamıyorsa hata (uzun beklemez: eskisi donukken çağrılır).
 */
async function kilitliOturum(is) {
  if (is.kilitli && is.denetim?.acik) {
    try {
      await is.denetim.tek("select 1 as var", 5_000);
      return is.denetim;
    } catch (e) {
      if (!hataMi(e)) throw e;
    }
  }
  const o = await oturumAc(is.yeni("tasima"), { kesilir: false });
  try {
    // Ağı kesilmiş kendi eski oturumumuz, sunucu fark edene kadar kilidi tutar
    await o.sor(`select pg_terminate_backend(a.pid) as x from pg_stat_activity a where a.application_name = ${t(uygulamaAdi)} and a.pid <> pg_backend_pid() and exists (select 1 from pg_locks l where l.pid = a.pid and l.locktype = 'advisory')`);
    for (let i = 0; i < 10; i += 1) {
      if ((await o.tek(`select pg_try_advisory_lock(${KILIT}) as al`)).al) {
        is.denetim = o;
        is.kilitli = true;
        return o;
      }
      await bekle(200);
    }
  } catch (e) {
    o.kapat();
    throw e;
  }
  o.kapat();
  return null;
}

/** Görevin süper kullanıcısıyla denetim oturumu. Kesilmez: temizlik de bununla yapılır */
async function denetimAc(is) {
  let o;
  try {
    o = await oturumAc(is.yeni("tasima"), { kesilir: false });
  } catch (e) {
    if (hataMi(e) && /authentication failed|does not exist/.test(e.message)) throw new GorevHatasi("Yeni veritabanına görevin rolüyle girilemedi: önce KIP=kur çalışmalı (ya da taşıma kapatılmış)");
    throw e;
  }
  const { hazir } = await o.tek(`select to_regclass('tasima.kayit') is not null and to_regclass('tasima.kullanim') is not null
    and exists (select 1 from pg_roles r join pg_database d on d.datdba = r.oid where r.rolname = 'panel' and not r.rolsuper and d.datname = current_database()) as hazir`);
  if (!hazir) throw new GorevHatasi("Yeni veritabanı hazır değil: önce KIP=kur çalışmalı");
  return o;
}

const BITMIS_SON = "select kosu, bitti::text as bitti, ozet, tablo, satir::text as satir from tasima.kayit where kip = 'son' and sonuc = 'tamam' and bitti is not null";

/** En önemli güvence: bitmiş kopyanın ya da kullanılan veritabanının üstüne hiçbir şey yazılmaz */
async function isaretDenetle(o) {
  const kullanim = await o.tek("select basladi::text as basladi from tasima.kullanim");
  if (kullanim) throw new GorevHatasi(`Panel yeni veritabanını kullanıyor (${kullanim.basladi} tarihinden beri): üstüne yazılmaz, hiçbir şey yapılmadı`);
  const bitmis = await o.tek(BITMIS_SON);
  if (bitmis) throw new GorevHatasi(`Son kopya zaten bitti (${bitmis.bitti}): üstüne yazılmaz, hiçbir şey yapılmadı. Yeniden kopyalamak için önce KIP=geri`);
}

/** Yeni veritabanında kopyalanmış ya da elle konmuş bir şey var mı */
async function icindekiler(o) {
  const nesneler = Object.keys(await nesneleriOku(o, 18)).filter((x) => !["schema public", "comment schema public", "extension plpgsql", "comment extension plpgsql"].includes(x));
  const { n } = await o.tek("select count(*)::int as n from pg_largeobject_metadata");
  return n ? [...nesneler, `large object × ${n}`] : nesneler;
}

/** Yeni veritabanını boşaltır (işlemin içinde çağrılır). Görevin işaretleri kalır */
async function bosalt(o) {
  const semalar = await o.sor("select nspname as ad from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'tasima', 'public')");
  const uzantilar = await o.sor("select extname as ad from pg_extension where extname <> 'plpgsql'");
  const yayinlar = await o.sor("select pubname as ad from pg_publication");
  for (const x of yayinlar) await o.yap(`drop publication ${ad(x.ad)}`);
  await o.yap("drop schema if exists public cascade");
  for (const x of semalar) await o.yap(`drop schema if exists ${ad(x.ad)} cascade`, 10 * 60_000);
  for (const x of uzantilar) await o.yap(`drop extension if exists ${ad(x.ad)} cascade`);
  await o.sor("select count(lo_unlink(oid)) as n from pg_largeobject_metadata", 10 * 60_000);
  await o.yap("create schema public authorization pg_database_owner");
  await o.yap("grant usage on schema public to public");
  await o.yap("comment on schema public is 'standard public schema'");
  await o.yap("alter database panel reset all");
  const kalan = await icindekiler(o);
  if (kalan.length) throw new GorevHatasi(`Yeni veritabanı boşaltılamadı, kalan: ${kalan.slice(0, 5).join(", ")}`);
}

/** Boş disk (bayt). Sunucudaki `df`, veri klasörünün bulunduğu birim için */
async function bosDisk(o) {
  await o.yap("create temp table if not exists tasima_disk (s text)");
  await o.yap("truncate pg_temp.tasima_disk");
  await o.yap(`copy pg_temp.tasima_disk from program 'df -Pk "$PGDATA" | tail -n 1'`);
  const { s } = await o.tek("select s from pg_temp.tasima_disk");
  return Number(s.trim().split(/\s+/)[3]) * 1024;
}

/** 100 milyon numara dakikalar sürer; 200 milyonda sunucu bütün tabloları yeniden okuyan bakıma başlar (autovacuum_freeze_max_age) */
const ISLEM_NO_SINIRI = 100_000_000n;
const ISLEM_NO_PAYI = 1000n;
const islemSayaci = async (o) => BigInt((await o.tek("select pg_snapshot_xmax(pg_current_snapshot())::text as no")).no);

/** Satıra onu yazan işlemin numarasını koyan sütunlar (stok defterinin `created_txid`leri) ve içlerindeki en yüksek numara */
async function saklananIslemNo(o) {
  const sutunlar = await o.sor(`select c.oid::regclass::text as tablo, quote_ident(a.attname) as ad from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      left join pg_attrdef v on v.adrelid = a.attrelid and v.adnum = a.attnum
    where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and ${SEMA("n")} and has_schema_privilege(n.oid, 'usage') and has_table_privilege(c.oid, 'select')
      and (a.atttypid = 'xid8'::regtype or (a.atttypid in ('bigint'::regtype, 'numeric'::regtype) and (a.attname ~* 'txid|xact' or pg_get_expr(v.adbin, v.adrelid) ~ 'txid_current|pg_current_xact_id'))) order by 1, 2`);
  if (!sutunlar.length) return { saklanan: 0n, sutunlar: [] };
  const { no } = await o.tek(`select coalesce(max(no), 0)::text as no from (${sutunlar.map((x) => `select max(${x.ad}::text::numeric) as no from only ${x.tablo}`).join(" union all ")}) x`, UZUN);
  return { saklanan: BigInt(no), sutunlar: sutunlar.map((x) => `${x.tablo}.${x.ad}`) };
}

/** Yeni sayacın varacağı yer. Eskisinin sayacı çok uzaktaysa saklanan numaraların ötesi yeter; o da uzaksa null: kopya başlamaz */
export function islemNoHedefi({ saklanan, eskiSayac, yeniSayac }) {
  const enYuksek = eskiSayac > saklanan ? eskiSayac : saklanan;
  return [enYuksek, saklanan].map((x) => x + ISLEM_NO_PAYI).find((x) => x - yeniSayac <= ISLEM_NO_SINIRI) ?? null;
}

/**
 * Yeni sunucunun işlem sayacını `hedef`e ilerletir. Panelin stok defteri satıra onu yazan işlemin numarasını koyar ve tetiklerde "bu satırı
 * ben mi ekledim" diye bakar; yeni sunucunun sayacı baştan başlasaydı ileride bir işlem eski bir satırın numarasını alır, koruma
 * o işlemde susardı (dönem silinebilir, mühürlü döneme hareket yazılabilirdi). Sıradan rolle yapılır: numara almak yetki istemez.
 */
async function islemNosunuIlerlet(is, hedef) {
  const o = await oturumAc(is.yeni("panel"));
  const ilk = await islemSayaci(o);
  const [basladi, toplam] = [Date.now(), hedef - ilk];
  let [simdi, yazildi] = [ilk, basladi];
  if (toplam > 0n) await o.yap("set synchronous_commit = off");
  for (; simdi < hedef; simdi = await islemSayaci(o)) {
    kesmeDenetle();
    if (Date.now() - yazildi > 10_000) {
      yazildi = Date.now();
      adim(`İşlem sayacı ilerletiliyor: ${simdi - ilk} / ${toplam}`);
    }
    const adet = hedef - simdi > 500_000n ? 500_000n : hedef - simdi;
    await o.yap(`do $ilerlet$ begin for i in 1..${adet} loop perform pg_catalog.pg_current_xact_id(); commit; end loop; end $ilerlet$`, 10 * 60_000);
  }
  o.kapat();
  if (toplam > 0n) adim(`İşlem sayacı ilerletildi: ${toplam} numara, ${saniye(Date.now() - basladi)}`);
}

// ------------------------------------------------------------------------------------------------------------- dondurma

/** Oturumları kapatır (kendimiz ve süper kullanıcınınkiler dışında), `an`dan önce başlayan kalmayana kadar bekler */
async function oturumlariKapat(o, an) {
  const secim = `from pg_stat_activity a left join pg_roles r on r.oid = a.usesysid where a.datname = current_database() and a.pid <> pg_backend_pid() and a.backend_type = 'client backend' and (a.backend_start is null or a.backend_start <= ${t(an)}::timestamptz)`;
  let temiz = 0;
  for (let i = 0; i < 40; i += 1) {
    const kalan = await o.sor(`select a.pid, coalesce(r.rolsuper, false) as ustun ${secim}`);
    const bizimki = kalan.filter((x) => !x.ustun);
    if (!bizimki.length) {
      temiz += 1;
      if (temiz >= 2) return kalan.length;
    } else {
      temiz = 0;
      await o.yap(`do $kapat$ declare p int; begin foreach p in array array[${bizimki.map((x) => x.pid).join(", ")}]::int[] loop begin perform pg_catalog.pg_terminate_backend(p); exception when insufficient_privilege then null; end; end loop; end $kapat$`);
    }
    await bekle(500);
  }
  throw new GorevHatasi("Eski veritabanındaki açık oturumlar kapatılamadı");
}

const YAZMA_SAYACI = "select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::text as n from pg_stat_all_tables where schemaname !~ '^(pg_|neon)' and schemaname <> 'information_schema'";
/**
 * Dondurmadan beri yazan oldu mu. İşlem numarası her yazmada hemen ilerler, okumada hiç; ama sunucunun kendi bakımı da onu ilerletir.
 * İlerlediyse yazma sayacına bakılır; o ise bağlantısı açık duran birinin son yazmasını 10 saniyeye kadar geç sayar: beklenir.
 */
async function dondurmadanBeriYazildi(o, esas) {
  if ((await islemSayaci(o)) === esas.islem) return false;
  await bekle(11_000);
  return (await o.tek(YAZMA_SAYACI)).n !== esas.yazma;
}
/** Yeni bir oturum açıp yazmayı dener. Yazılabilseydi bile geri alınır, veri değişmez */
async function donukMu(bag) {
  const o = await oturumAc(bag, { kesilir: false });
  try {
    await o.yap("begin");
    try {
      await o.yap(`create schema "tasima_dondu_mu"`);
      return false;
    } catch (e) {
      if (e.durum === "25006") return true;
      // Şema açma yetkimiz yok (veritabanı bizim değil): sunucu salt okunurluğa yetkiden önce bakar, yani yazılabiliyor
      if (e.durum === "42501") return false;
      throw e;
    } finally {
      await o.yap("rollback");
    }
  } finally {
    o.kapat();
  }
}

/** Eskiye yazmayı durdurur ve durduğunu kanıtlar. Geri alınabilir tek değişiklik budur */
async function dondur(is, o) {
  const { bekleyen } = await o.tek("select count(*)::int as bekleyen from pg_prepared_xacts where database = current_database()");
  if (bekleyen) throw new GorevHatasi(`Eski veritabanında hazırlanmış, bitmemiş ${bekleyen} işlem var: dondurulamaz`);
  const { vt, rol } = await o.tek("select quote_ident(current_database()) as vt, quote_ident(current_user) as rol");
  durumYaz(is.klasor, "dondurma.json", { basladi: new Date().toISOString(), kosu: is.girdi.kosu });
  is.donduran = is.girdi.kosu;
  is.dondurulmusOlabilir = true;
  let nasil = "veritabanı";
  // Yarıda ölmüş bir görev eskisini donuk bırakmış olabilir: o zaman bu oturum da salt okunur açılmıştır
  await o.yap(`set ${SALT_OKUNUR} = off`);
  try {
    await o.yap(`alter database ${vt} set ${SALT_OKUNUR} = on`);
  } catch (e) {
    if (e.durum !== "42501") throw e;
    await o.yap(`alter role ${rol} in database ${vt} set ${SALT_OKUNUR} = on`);
    nasil = "rol";
  }
  const { an } = await o.tek("select clock_timestamp()::text as an");
  const kalan = await oturumlariKapat(o, an);
  if (!(await donukMu(is.eskiBag))) throw new GorevHatasi("Eski veritabanı dondurulamadı: yeni oturum hâlâ yazabiliyor");
  const islem = await islemSayaci(o);
  // Kapanan oturumların sayaçları çıkarken işlenir: iki okuma aynı olana kadar beklenir
  let sayac = (await o.tek(YAZMA_SAYACI)).n;
  for (let i = 0; ; i += 1) {
    await bekle(1000);
    const { n } = await o.tek(YAZMA_SAYACI);
    if (n === sayac) break;
    if (i >= 30) throw new GorevHatasi("Eski veritabanına dondurmadan sonra da yazılıyor");
    sayac = n;
  }
  adim(`Eski veritabanı donduruldu (${nasil} düzeyinde): yeni oturum yazamıyor (25006), açık oturumlar kapatıldı${kalan ? `, sunucunun kendi ${kalan} oturumu duruyor` : ""}`);
  return { islem, yazma: sayac };
}

/** Eskisini açmak bu koşunun işi olmaktan çıktı: dondurmayı başkası devraldı ya da kopya bitti */
class DevredildiHatasi extends GorevHatasi {}

/**
 * Eskisi açılmadan hemen önce, her denemede. Ulaşılamayan eskisini dakikalarca deneyen bir koşu, o arada başka bir koşunun dondurup
 * eksiksiz kopyaladığı veritabanını açabilirdi: yeni kayıtlar kopyada olmaz, kimse fark etmezdi. Kilit alınır ve çözme bitene kadar
 * tutulur. Yeni sunucuya ulaşılamıyorsa yalnız /durum'daki kayda bakılır: eskisinin açılması yeni sunucuya bağlı kalmamalı.
 */
async function cozmeyeBak(is) {
  const kayit = durumOku(is.klasor, "dondurma.json");
  if (kayit && kayit.kosu !== is.donduran) throw new DevredildiHatasi("eski veritabanını o arada başka bir koşu dondurdu, açmak ona kaldı");
  if (is.yeniyeBakma) return;
  let o;
  try {
    o = await kilitliOturum(is);
  } catch (e) {
    if (!hataMi(e)) throw e;
    return;
  }
  if (!o) throw new GorevHatasi("şu an başka bir taşıma görevi çalışıyor");
  const bitmis = await o.tek(BITMIS_SON);
  if (bitmis) throw new DevredildiHatasi(`o arada başka bir koşunun son kopyası bitti (${bitmis.bitti})`);
}

/** Dondurmayı çözer; olmazsa SABIR_SN boyunca yeniden dener. Çözüldüğünü yeni oturumla doğrular */
async function coz(is) {
  const sinir = Date.now() + (Number(process.env.SABIR_SN) || 300) * 1000;
  for (;;) {
    let o;
    try {
      await cozmeyeBak(is);
      o = await oturumAc(is.eskiBag, { kesilir: false });
      await o.yap(`set ${SALT_OKUNUR} = off`);
      const { vt, rol } = await o.tek("select quote_ident(current_database()) as vt, quote_ident(current_user) as rol");
      const nerede = await o.sor(`select s.setdatabase <> 0 as vt, s.setrole <> 0 as rol from pg_db_role_setting s where exists (select 1 from unnest(s.setconfig) k where k like '${SALT_OKUNUR}=%')
        and s.setdatabase in (0, (select oid from pg_database where datname = current_database())) and s.setrole in (0, (select oid from pg_roles where rolname = current_user))`);
      for (const y of nerede) {
        if (y.vt && !y.rol) await o.yap(`alter database ${vt} reset ${SALT_OKUNUR}`);
        else if (y.rol) await o.yap(`alter role ${rol} ${y.vt ? `in database ${vt} ` : ""}reset ${SALT_OKUNUR}`);
      }
      // Donukken açılmış oturumlar (havuzunkiler uzun yaşar) yazamaz kalırdı
      const { an } = await o.tek("select clock_timestamp()::text as an");
      await oturumlariKapat(o, an);
      if (await donukMu(is.eskiBag)) throw new GorevHatasi("ayar kaldırıldı ama yeni oturum hâlâ yazamıyor");
      const kayit = durumOku(is.klasor, "dondurma.json");
      if (kayit) durumYaz(is.klasor, "dondurma.json", { ...kayit, cozuldu: new Date().toISOString() });
      is.dondurulmusOlabilir = false;
      adim("Dondurma çözüldü: eski veritabanına yeniden yazılabiliyor");
      return;
    } catch (e) {
      if (!hataMi(e)) throw e;
      if (e instanceof KapaliHatasi || e instanceof DevredildiHatasi || Date.now() > sinir) throw e;
      adim(`Dondurma çözülemedi, yeniden denenecek: ${e.message}`);
      await bekle(5000);
    } finally {
      o?.kapat();
    }
  }
}

// --------------------------------------------------------------------------------------------------------------- kopya

function cikisi(s) {
  let stderr = "";
  s.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
  return new Promise((r) => {
    s.on("error", (e) => (stderr += `\nerror: ${e.code ?? "çalışmadı"}`));
    s.on("close", (kod, sinyal) => r({ kod, sinyal, stderr }));
  });
}

/**
 * pg_dump'ın çıktısını doğrudan pg_restore'a verir (diske yazılmaz). Geri yükleme tek işlemdir; döküm eksiksiz bitmeden girdisi
 * kapatılmaz, döküm yarıda kalırsa geri yükleme öldürülür: yarım kopya hiçbir zaman işlenmez.
 */
async function aktar(eskiBag, yeniBag, { goruntu, secenek = [] }) {
  const dokum = altSurec("pg_dump", ["-d", CANLI_TUT, "--format=custom", "--compress=none", `--snapshot=${goruntu}`, "--no-owner", "--no-privileges", "--no-tablespaces", ...DOKUM_SECIMI, ...secenek], eskiBag, { girdi: "ignore" });
  const yukle = altSurec("pg_restore", ["-d", yeniBag.ortam.PGDATABASE, "--single-transaction", "--exit-on-error", "--no-owner", "--no-privileges"], yeniBag);
  const [d, y] = [cikisi(dokum), cikisi(yukle)];
  let bayt = 0;
  dokum.stdout.on("data", (b) => (bayt += b.length));
  yukle.stdin.on("error", () => {});
  dokum.stdout.pipe(yukle.stdin, { end: false });
  yukle.once("close", () => dokum.kill("SIGKILL"));
  const dSon = await d;
  if (dSon.kod === 0) yukle.stdin.end();
  else if (yukle.exitCode === null) yukle.kill("SIGKILL");
  const ySon = await y;
  if (ySon.kod === 0 && dSon.kod === 0) return bayt;
  if (kesme.neden) throw new GorevHatasi(kesme.neden);
  // Hangisi önce düştüyse asıl neden odur: ötekini biz öldürdük
  if (ySon.kod !== 0 && ySon.sinyal === null) throw new GorevHatasi(`Geri yükleme durdu: ${nedeni(ySon.stderr)}`);
  if (/exceeded the .*quota/i.test(dSon.stderr)) throw new KapaliHatasi();
  throw new GorevHatasi(`Döküm durdu: ${nedeni(dSon.stderr)}`);
}

/** Yalnız yapının metin dökümü (karşılaştırma için); sürüm satırı ve rastgele anahtar dışında olduğu gibi */
async function yapiDokumu(bag) {
  const s = altSurec("pg_dump", ["-d", CANLI_TUT, "--schema-only", "--exclude-schema=tasima", "--restrict-key=x"], bag, { girdi: "ignore" });
  const parcalar = [];
  s.stdout.on("data", (b) => parcalar.push(b));
  const r = await cikisi(s);
  if (r.kod !== 0) throw new GorevHatasi(`Yapı dökümü alınamadı: ${nedeni(r.stderr)}`);
  return Buffer.concat(parcalar).toString("utf8");
}

const OLCU_ADI = "tasima_olcu_";

/** Aynı anlık görüntüyü okuyan ikinci oturum */
async function goruntuOturumu(bag, goruntu) {
  const o = await oturumAc(bag);
  await o.yap("begin isolation level repeatable read read only");
  if (goruntu) await o.yap(`set transaction snapshot ${t(goruntu)}`);
  return o;
}

/** Süper kullanıcı isteyen uzantılar önceden, sahibi `bakim` olacak biçimde kurulur (kopya sıradan rolle yüklenir) */
async function uzantilariKur(o, uzantilar) {
  for (const x of uzantilar) {
    await o.yap("set role bakim");
    await o.yap(`create extension ${ad(x)} schema public`);
    await o.yap("reset role");
  }
}

async function kopyala(is) {
  const son = is.girdi.kip === "son";
  const denetim = await denetimAc(is);
  is.denetim = denetim;
  denetim.kapaninca(() => kes("Yeni sunucudaki denetim bağlantısı koptu: kopya durduruldu"));
  await kilitAl(denetim);
  is.kilitli = true;
  await isaretDenetle(denetim);

  const eski = await oturumAc(is.eskiBag);
  adim("Eski veritabanına bağlanıldı");
  const bilgi = await engelleriBul(eski, denetim);
  for (const x of bilgi.notlar) yaz(`  not: ${x}`);
  if (bilgi.engeller.length) throw new GorevHatasi(`Eski veritabanında taşınamayacak şeyler var, kopya başlamadı: ${bilgi.engeller.join("; ")}`);
  const enDusuk = Math.min(bilgi.surum, 18);
  const { boy } = await eski.tek("select pg_database_size(current_database())::float8 as boy");
  const bos = await bosDisk(denetim);
  const gerek = 2.5 * boy + 1e9;
  if (bos < gerek) throw new GorevHatasi(`Yeni sunucunun diskinde yer az: ${boyut(bos)} boş, en az ${boyut(gerek)} gerekli. Kopya başlamadı`);
  adim(`Postgres ${bilgi.surum}, ${boyut(boy)}; yeni sunucuda ${boyut(bos)} boş`);

  // Önceki koşudan kalan ölçü veritabanları (yarıda kesilmiş görev)
  for (const x of await denetim.sor(`select datname as ad from pg_database where datname like '${OLCU_ADI.replaceAll("_", "\\_")}%'`)) await denetim.yap(`drop database if exists ${ad(x.ad)} with (force)`);

  await yeriAc(is, denetim, bilgi.surum);
  await islemNosunuIlerlet(is, bilgi.islem.hedef);
  adim("Yeni veritabanı boş ve hazır");

  let donma = null;
  // Dondurma kısa sürmeli; prova kimseyi durdurmaz ama o da sonsuza dek asılı kalmaz
  const enCok = son ? 30 : 180;
  const sureSaati = setTimeout(() => kes(`Kopya ${enCok} dakikada bitmedi: durduruldu`), enCok * 60_000);
  sureSaati.unref();
  if (son) donma = await dondur(is, eski);
  try {
    const { eskiResim, fark } = await kopyaVeKarsilastir(is, eski, denetim, { enDusuk, onceden: bilgi.onceden });
    if (son) {
      const yazildi = await dondurmadanBeriYazildi(eski, donma);
      if (yazildi) fark.farklar.push("kopya sürerken eski veritabanına yazıldı (yazma sayacı ilerledi)");
      if (!(await donukMu(is.eskiBag))) fark.farklar.push("eski veritabanının dondurması kopya sürerken kaldırılmış");
      if (!yazildi) adim("Eski veritabanına dondurmadan beri hiçbir şey yazılmadı");
    }
    for (const x of [...new Set(fark.notlar)]) yaz(`  not: ${x}`);
    if (fark.farklar.length) {
      for (const x of fark.farklar) yaz(`  fark: ${x}`);
      const hata = new GorevHatasi(sonSatir(fark, eskiResim));
      hata.eksik = true;
      throw hata;
    }
    if (son) sonuHatirla(is, eskiResim);
    // Buradan sonra kesilse de iş geri alınmaz: tek cümlelik kayıt ya konmuştur ya konmamıştır
    clearTimeout(sureSaati);
    kesmeDenetle();
    await isaretle(is, denetim, eskiResim, fark.yeniOzet);
    adim(son ? "Bitiş işareti kondu. Eski veritabanı donuk kalıyor: okunur, yazılamaz" : "Prova bitti; eski veritabanında hiçbir şey değişmedi");
    denetim.kapat();
    eski.kapat();
    return sonSatir(fark, eskiResim);
  } finally {
    clearTimeout(sureSaati);
  }
}

/** Eskisinin `son` anındaki hâli: donukluğu atlayan bir yazma sonradan `durum` ile görülsün */
function sonuHatirla(is, { tablolar, sayaclar }) {
  try {
    durumYaz(is.klasor, "dondurma.json", { ...durumOku(is.klasor, "dondurma.json"), tablolar, sayaclar });
  } catch (e) {
    yaz(`  not: Eskisinin son hâli kaydedilemedi (${e?.code ?? e?.message}): KIP=durum sonradan yazılanı bulamaz`);
  }
}

/** Eski veritabanına `son`dan sonra yazılmış mı. Kısa yolu yok (sayaçlar geç işler, sunucu yeniden başlayınca sıfırlanabilir): bütün satırlar okunur */
async function sondanSonraYazilan(o, kayit) {
  if (!kayit?.tablolar || kayit.cozuldu) return null;
  yaz("  Eski veritabanının bütün satırları `son`daki hâliyle karşılaştırılıyor");
  const simdi = {};
  for (const x of await o.sor(TABLO_SQL)) simdi[x.ad] = await o.tek(ozetSql(`only ${x.ad}`), UZUN);
  const sayaclar = await sayaclariOku(o);
  const farkli = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return [...farkli(kayit.tablolar, simdi).map((k) => `tablo ${k} (son'da ${kayit.tablolar[k]?.satir ?? "yoktu"}, şimdi ${simdi[k]?.satir ?? "yok"} satır)`), ...farkli(kayit.sayaclar, sayaclar).map((k) => `sayaç ${k}`)];
}

/** Yeni veritabanını bu koşu için boşaltır ve koşuyu kaydeder. Yalnız boşsa ya da bu görevin eski, kullanılmamış kopyası duruyorsa */
async function yeriAc(is, denetim, surum) {
  const { kosu, kip } = is.girdi;
  const onceki = await denetim.tek("select kosu, ozet from tasima.kayit where kip in ('prova', 'son') order by basladi desc limit 1");
  const dolu = await icindekiler(denetim);
  if (dolu.length && !onceki) throw new GorevHatasi(`Yeni veritabanında bu görevin koymadığı ${dolu.length} nesne var (${dolu.slice(0, 3).join(", ")}…): silinmedi, kopya başlamadı`);
  // Özeti olan kopya bitmiştir (sonradan geri alınmış son da): o günden beri değiştiyse biri kullanmıştır
  if (dolu.length && onceki.ozet && process.env.DEGISEN_KOPYA !== "sil") {
    const ozet = resimOzeti(await resimAl([denetim], 18));
    if (ozet !== onceki.ozet) throw new GorevHatasi("Yeni veritabanındaki kopya, kopyalandıktan sonra değiştirilmiş: biri kullanmış olabilir. Silinmedi. Yalnız denemeyse DEGISEN_KOPYA=sil ile yeniden başlatın");
  }
  await denetim.islem(async () => {
    await denetim.yap("set local lock_timeout = '60s'");
    await denetim.yap("lock table tasima.kullanim in share row exclusive mode");
    await isaretDenetle(denetim);
    if (dolu.length) await bosalt(denetim);
    const { n } = await denetim.tek(`select count(*)::int as n from tasima.kayit where kosu = ${t(kosu)}`);
    if (n) throw new GorevHatasi("Bu KOSU yeni veritabanının kaydında zaten var: hiçbir şey yapılmadı");
    await denetim.yap(`alter role panel in database panel reset ${SALT_OKUNUR}`);
    await denetim.yap(`insert into tasima.kayit (kosu, kip, eski_surum) values (${t(kosu)}, ${t(kip)}, ${t(surum)})`);
  });
  is.kayitVar = true;
}

async function kopyaVeKarsilastir(is, eski, denetim, { enDusuk, onceden }) {
  const { eskiBag } = is;
  const haric = onceden.map((x) => `--exclude-extension=${x}`);
  // Tek anlık görüntü: döküm de özetler de onu okur, panel yazmaya devam etse de karşılaştırma kesindir
  const okur = await goruntuOturumu(eskiBag);
  const { goruntu } = await okur.tek("select pg_export_snapshot() as goruntu");
  const okur2 = await goruntuOturumu(eskiBag, goruntu);
  const sayaclar = await sayaclariOku(eski);
  const nesneler = await nesneleriOku(okur, enDusuk);

  await uzantilariKur(denetim, onceden);
  const olcuAdi = `${OLCU_ADI}${randomBytes(5).toString("hex")}`;
  const olcuBag = is.yeni("panel", olcuAdi);
  const zaman = Date.now();
  try {
    // Ölçü: eski yapı, verisiz, yeni sunucuda. Sürüm farkıyla başka yazılan tanımın aynı olup olmadığını o söyler
    const olcuIsi = (async () => {
      const yonet = await oturumAc(is.yeni("tasima"));
      await yonet.yap(`create database ${olcuAdi} owner panel template template0`);
      yonet.kapat();
      const o = await oturumAc(is.yeni("tasima", olcuAdi));
      await uzantilariKur(o, onceden);
      await aktar(eskiBag, olcuBag, { goruntu, secenek: ["--schema-only", ...haric] });
      const olcu = await nesneleriOku(o, enDusuk);
      o.kapat();
      return olcu;
    })();
    const kopyaIsi = aktar(eskiBag, is.yeni("panel"), { goruntu, secenek: haric }).then((bayt) => {
      adim(`Kopya yüklendi: ${boyut(bayt)}, ${saniye(Date.now() - zaman)}`);
    });
    const resimIsi = resimAl([okur, okur2], enDusuk).then((r) => {
      adim("Eskisinin bütün satırları okundu ve özetlendi");
      return r;
    });
    // Biri düşerse ötekiler de durdurulur; hepsi bitmeden temizliğe geçilmez
    const isler = [olcuIsi, kopyaIsi, resimIsi].map((p) => p.catch((e) => {
      is.ilkHata ??= e;
      kes("Kopya durduruldu");
      throw e;
    }));
    const sonuclar = await Promise.allSettled(isler);
    if (sonuclar.some((x) => x.status === "rejected")) throw is.ilkHata;
    const [olcu, , eskiResim] = sonuclar.map((x) => x.value);
    eskiResim.sayaclar = sayaclar;
    eskiResim.nesneler = nesneler;
    if (is.girdi.kip === "prova") eskiResim.sayaclarSonra = await sayaclariOku(eski);
    await okur2.yap("commit");
    await okur.yap("commit");
    const sonNesneler = await nesneleriOku(eski, enDusuk);
    if (is.girdi.kip === "son") eskiResim.sayaclar = await sayaclariOku(eski);
    eskiResim.ayarlar = await ayarlariOku(eski);
    // Yeni oturum: bu oturumun açıldığı anki değil, bugünkü başlangıç değerleri
    const taze = await oturumAc(eskiBag);
    eskiResim.davranis = await davranisOku(taze);
    taze.kapat();
    okur.kapat();
    okur2.kapat();

    await ayarlariTasi(is, denetim, eskiResim);
    await denetim.yap("analyze", UZUN);
    // Kopya başlayana dek panel yazmayı sürdürdü: sayaç bu kez kopyanın içindeki en yüksek numaraya göre
    const { saklanan } = await saklananIslemNo(denetim);
    await islemNosunuIlerlet(is, saklanan + ISLEM_NO_PAYI);
    const [y1, y2] = [await oturumAc(is.yeni("tasima")), await oturumAc(is.yeni("tasima"))];
    const yeniResim = await resimAl([y1, y2], enDusuk);
    yeniResim.ayarlar = await ayarlariOku(y1, "'panel'");
    yeniResim.islemNo = { saklanan, sayac: await islemSayaci(y1) };
    y1.kapat();
    y2.kapat();
    const panel = await oturumAc(is.yeni("panel"));
    yeniResim.davranis = await davranisOku(panel);
    panel.kapat();
    adim("Yenisinin bütün satırları okundu ve özetlendi");

    const fark = farkBul(eskiResim, yeniResim, { olcu });
    const yalniz = (n) => ({ tablolar: {}, sayaclar: {}, nesneler: n, buyukNesneler: {}, ozetGorunumler: {}, ayarlar: {}, davranis: {} });
    for (const x of farkBul(yalniz(nesneler), yalniz(sonNesneler)).farklar) fark.farklar.push(`kopya sürerken eskisinin yapısı değişti (${x}): yeniden deneyin`);
    const [olcuMetni, yeniMetni] = await Promise.all([yapiDokumu(is.yeni("tasima", olcuAdi)), yapiDokumu(is.yeni("tasima"))]);
    if (olcuMetni !== yeniMetni) fark.farklar.push(`yapı dökümü eskisininkiyle aynı değil: ${ilkFark(olcuMetni, yeniMetni)}`);
    // Sonradan "kopya değişmiş mi" sorusunun yanıtı: yeni taraftaki resmin özeti (18'in kendi kısıt kayıtları dahil)
    const son18 = enDusuk < 18 ? { ...yeniResim, nesneler: await nesneleriOku(denetim, 18) } : yeniResim;
    return { eskiResim, fark: { ...fark, yeniOzet: resimOzeti(son18) } };
  } finally {
    await denetim.yap(`drop database if exists ${olcuAdi} with (force)`).catch(() => {});
  }
}

function ilkFark(a, b) {
  const [x, y] = [a.split("\n"), b.split("\n")];
  const i = x.findIndex((s, k) => s !== y[k]);
  return `${i + 1}. satır: "${kisalt(x[i] ?? "")}" / "${kisalt(y[i] ?? "")}"`;
}

/** Eskisinin veritabanı ve rol ayarları ile başlangıç değerlerini yenisine yazar */
async function ayarlariTasi(is, denetim, eskiResim) {
  const { [ACIKLAMA]: aciklama, ...yazilacak } = eskiResim.ayarlar;
  const uygula = async () => {
    await denetim.islem(async () => {
      await denetim.yap(`comment on database panel is ${aciklama === undefined ? "null" : t(aciklama)}`);
      for (const [k, d] of Object.entries(yazilacak)) {
        const ayar = k.split(".").map(ad).join(".");
        await denetim.sor(`select set_config(${t(k)}, ${t(d)}, true)`);
        await denetim.yap(`alter database panel set ${ayar} from current`);
      }
    });
  };
  await uygula();
  const panel = await oturumAc(is.yeni("panel"));
  const simdi = await davranisOku(panel);
  panel.kapat();
  const eksik = Object.entries(eskiResim.davranis).filter(([k, d]) => simdi[k] !== undefined && simdi[k] !== d);
  if (!eksik.length) return;
  for (const [k, d] of eksik) yazilacak[k] = d;
  await uygula();
}

/** Koşunun sonucunu kaydeder. `son` için bu tek cümle bitiş işaretidir */
async function isaretle(is, denetim, resim, ozet) {
  const s = sayilar(resim);
  const cumle = `update tasima.kayit set bitti = clock_timestamp(), sonuc = 'tamam', tablo = ${s.tablo}, satir = ${s.satir}, sayac = ${s.sayac}, ozet = ${t(ozet)} where kosu = ${t(is.girdi.kosu)}`;
  try {
    await denetim.islem(async () => {
      await denetim.yap("lock table tasima.kullanim in share row exclusive mode");
      await isaretDenetle(denetim);
      await denetim.yap(cumle);
      is.isaretGonderildi = true;
    });
  } catch (e) {
    if (!is.isaretGonderildi || is.girdi.kip !== "son") throw e;
    // Onay gelmeden bağlantı koptu: işaret konmuş olabilir. Yeni oturumla bakılır; bakılamıyorsa eskisi açılmaz
    const { n } = await isaretVarMi(is);
    if (!n) {
      is.isaretGonderildi = false;
      throw e;
    }
  }
}

async function isaretVarMi(is) {
  const sinir = Date.now() + (Number(process.env.SABIR_SN) || 300) * 1000;
  for (;;) {
    let o;
    try {
      o = await oturumAc(is.yeni("tasima"), { kesilir: false });
      // Kopan oturumun işlemi hâlâ sürüyor olabilir: bitmesini kilit bekletir
      return await o.islem(async () => {
        await o.yap("set local lock_timeout = '30s'");
        await o.yap("lock table tasima.kullanim in share row exclusive mode");
        return o.tek(`select count(*)::int as n from tasima.kayit where kosu = ${t(is.girdi.kosu)} and sonuc = 'tamam'`);
      });
    } catch (e) {
      if (!hataMi(e)) throw e;
      if (Date.now() > sinir) {
        const h = new GorevHatasi("BELİRSİZ: bitiş işareti gönderildi ama yeni sunucudan onay alınamadı. Eski veritabanı bu yüzden DONUK bırakıldı. Yeni sunucu açılınca KIP=durum ile bakın; işaret yoksa KIP=geri eskiyi açar", 3);
        h.belirsiz = true;
        throw h;
      }
      await bekle(5000);
    } finally {
      o?.kapat();
    }
  }
}

/** Kopya başarısız: yeni veritabanı boşaltılır, dondurma çözülür. Çözme yeni sunucuya bağlı değildir ve önce yapılır */
async function kopyayiGeriAl(is, hata) {
  try {
    if (!hata.belirsiz) await temizle(is, hata);
  } finally {
    is.denetim?.kapat();
  }
}

async function temizle(is, hata) {
  kes("Kopya durduruldu");
  if (is.dondurulmusOlabilir) {
    try {
      await coz(is);
    } catch (e) {
      if (e instanceof DevredildiHatasi) {
        yaz(`Eski veritabanı açılmadı: ${e.message}. Bu koşunun kopyası geçersiz; ötekinin durumunu KIP=durum söyler`);
        return;
      }
      yaz(`DİKKAT: Eski veritabanının dondurması KALDIRILAMADI (${e.message}). Panel kayıt yazamaz. Hemen KIP=geri ile, KOSU'ya yeni bir değer yazarak yeniden deneyin`);
      hata.kod = 3;
    }
  }
  if (!is.kayitVar) return;
  try {
    const o = await kilitliOturum(is);
    if (!o) throw new GorevHatasi("başka bir görev çalışıyor");
    // Öldürülen istemcinin sunucudaki işlemi (ör. dizin kurarken) hemen fark etmeyebilir. Kilit bizde: başka çalışan görev yok
    await o.sor(`select pg_terminate_backend(pid) as x from pg_stat_activity where application_name like '${UYGULAMA}%' and pid <> pg_backend_pid()`);
    await o.islem(async () => {
      await o.yap("set local lock_timeout = '60s'");
      await o.yap("lock table tasima.kullanim in share row exclusive mode");
      await isaretDenetle(o);
      await bosalt(o);
      await o.yap(`update tasima.kayit set bitti = clock_timestamp(), sonuc = ${t(suzgec.suz(hata.eksik ? "eksik" : `hata: ${hata.message}`).slice(0, 500))} where kosu = ${t(is.girdi.kosu)}`);
    });
    adim("Yeni veritabanı yeniden boşaltıldı");
  } catch (e) {
    yaz(`  not: Yeni veritabanı boşaltılamadı (${e.message}); işareti yok, panel onu kullanmaz, bir sonraki koşu boşaltır`);
  }
}

// ---------------------------------------------------------------------------------------------------------------- kipler

async function kipAnahtar(is) {
  if (durumOku(is.klasor, "kapandi.json")) throw new GorevHatasi("Taşıma kapatılmış: görevin gizlileri silindi, yenisi üretilmez");
  let a = durumOku(is.klasor, "anahtar.json");
  if (!a) {
    const gizli = randomBytes(32).toString("base64url");
    a = ilkKezYaz(is.klasor, "anahtar.json", { ozel: anahtarCifti().ozel, gizli, dogrulayici: scramDogrulayici(gizli) });
  }
  yaz(`GOREV_ACIK_ANAHTAR=${acikAnahtar(a.ozel)}`);
  yaz(`YENI_VERITABANI_DOGRULAYICI=${a.dogrulayici}`);
  return "tamam: anahtar hazır";
}

/** 2 GB bellekli kapsayıcı, küçük ve paylaşılan sunucu, kısa ömürlü bağlantılarla çalışan panel için */
const SUNUCU_AYARLARI = {
  max_connections: "200", shared_buffers: "256MB", max_locks_per_transaction: "128",
  effective_cache_size: "1GB", maintenance_work_mem: "128MB", random_page_cost: "1.1", max_parallel_workers_per_gather: "0", checkpoint_timeout: "15min", max_wal_size: "2GB",
  idle_in_transaction_session_timeout: "10min", authentication_timeout: "10s", client_connection_check_interval: "10s", tcp_keepalives_idle: "60", tcp_keepalives_interval: "15", tcp_keepalives_count: "4",
  log_min_duration_statement: "2s", log_parameter_max_length: "0", log_parameter_max_length_on_error: "0", log_lock_waits: "on", timezone: "UTC",
};

async function kipKur(is) {
  const { kapi, panelAcik } = is.girdi;
  let o;
  try {
    o = await oturumAc(is.yeni("tasima"));
  } catch (e) {
    if (!hataMi(e) || !/authentication failed|does not exist/.test(e.message)) throw e;
    // İlk kurulum: veritabanı görevin doğrulayıcısıyla açıldı, `panel` hâlâ kurucu süper kullanıcı
    let kurucu;
    try {
      kurucu = await oturumAc(yeniBaglanti(is.girdi.yeniSunucu, "panel", is.gizli));
    } catch (h) {
      if (hataMi(h) && /authentication failed/.test(h.message)) throw new GorevHatasi("Yeni veritabanına girilemedi: veritabanı bu görevin doğrulayıcısıyla (KIP=anahtar) kurulmamış ya da taşıma kapatılmış");
      throw h;
    }
    const { ustun } = await kurucu.tek("select rolsuper as ustun from pg_roles where rolname = current_user");
    if (!ustun) throw new GorevHatasi("Yeni veritabanındaki `panel` rolü kurucu değil: beklenmeyen bir kurulum, hiçbir şey yapılmadı");
    await kurucu.islem(async () => {
      await kurucu.yap("create role bakim superuser login");
      await kurucu.yap(`create role tasima superuser login password ${t(is.anahtar.dogrulayici)}`);
    });
    kurucu.kapat();
    o = await oturumAc(is.yeni("tasima"));
  }
  await kilitAl(o);
  const s = await o.tek(`select ${SURUM_SQL} as surum, pg_encoding_to_char(encoding) as kodlama, datlocprovider::text as saglayici, coalesce(to_jsonb(d) ->> 'datlocale', datcollate) as yerel,
    exists (select 1 from pg_collation where collname = 'tr-x-icu') as turkce, exists (select 1 from pg_timezone_names where name = 'Europe/Istanbul') as istanbul,
    to_regclass('tasima.kullanim') is not null as kurulu from pg_database d where datname = 'panel'`);
  if (s?.surum !== 18 || s.kodlama !== "UTF8" || !/UTF-?8/i.test(s.yerel ?? "") || !s.turkce || !s.istanbul) {
    throw new GorevHatasi(`Yeni sunucu beklenen gibi değil (sürüm ${s?.surum}, kodlama ${s?.kodlama}, yerel ${s?.yerel}): UTF-8 yerelli Postgres 18 olmalı`);
  }
  if (s.kurulu && (await o.tek("select 1 as var from tasima.kullanim"))) throw new GorevHatasi("Panel yeni veritabanını kullanıyor: kurulum yeniden yapılmaz, parolası değiştirilmez");

  // Parola önce diske: rol kurulup parola yitirilirse panel bağlanamazdı
  const { parola } = durumOku(is.klasor, "panel.json") ?? ilkKezYaz(is.klasor, "panel.json", { parola: randomBytes(32).toString("base64url") });
  suzgec.gizle(parola);
  is.panelParolasi = parola;
  const dogrulayici = scramDogrulayici(parola);
  await o.islem(async () => {
    const { kurucuPanel } = await o.tek("select exists (select 1 from pg_roles where rolname = 'panel' and oid = 10) as \"kurucuPanel\"");
    if (kurucuPanel) {
      await o.yap("alter role panel rename to panel_ilk");
      await o.yap("alter role panel_ilk nologin password null");
      await o.yap(`create role panel login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password ${t(dogrulayici)}`);
    }
    await o.yap("alter database panel owner to panel");
    await o.yap("alter schema public owner to pg_database_owner");
    await o.yap("create schema if not exists tasima authorization panel");
    await o.yap(`create table if not exists tasima.kayit (kosu text primary key, kip text not null, basladi timestamptz not null default now(), bitti timestamptz, eski_surum text,
      tablo integer, satir bigint, sayac integer, ozet text, sonuc text)`);
    await o.yap("create table if not exists tasima.kullanim (no smallint primary key default 1 check (no = 1), basladi timestamptz not null default now(), surum text)");
    await o.yap("alter table tasima.kayit owner to panel");
    await o.yap("alter table tasima.kullanim owner to panel");
  });
  const panelGirer = async () => {
    const p = await oturumAc(is.yeni("panel"));
    const r = await p.tek("select rolsuper as ustun, pg_has_role(d.datdba, 'usage') as sahip from pg_roles r, pg_database d where r.rolname = current_user and d.datname = current_database()");
    p.kapat();
    if (r.ustun || !r.sahip) throw new GorevHatasi("`panel` rolü beklenen yetkide değil");
  };
  try {
    await panelGirer();
  } catch (e) {
    if (!hataMi(e) || !/authentication failed/.test(e.message)) throw e;
    await o.yap(`alter role panel password ${t(dogrulayici)}`);
    await panelGirer();
  }
  adim("Roller hazır: panel (sıradan, veritabanının sahibi), bakim (yalnız sunucunun içinden), tasima (görev bitince silinir), panel_ilk (girişe kapalı)");

  for (const [k, d] of Object.entries(SUNUCU_AYARLARI)) await o.yap(`alter system set ${k} = ${t(d)}`);
  await o.sor("select pg_reload_conf() as x");
  await bekle(1000);
  const bekleyen = (await o.sor("select name as ad from pg_settings where pending_restart order by 1")).map((x) => x.ad);
  adim(`${Object.keys(SUNUCU_AYARLARI).length} sunucu ayarı yazıldı`);
  yaz(bekleyen.length ? `YENİDEN BAŞLATMA GEREKLİ: yeni veritabanı bir kez yeniden başlatılmalı (${bekleyen.join(", ")}). Sonra KIP=kur yeni bir KOSU ile yinelenirse aynı adresi verir ve bu satır çıkmaz` : "Yeniden başlatma gerekmiyor: bütün ayarlar geçerli");
  o.kapat();
  yaz(`PANEL_DATABASE_URL_SIFRELI=${muhurle(panelAcik, "yeni-adres", `postgres://panel:${parola}@${kapi.sunucu}:${kapi.kapi}/panel?sslmode=verify-full`)}`);
  return "tamam: yeni sunucu hazır";
}

/** Yeni veritabanı C.UTF-8 sıralamasıyla kurulur; eskisi başka türlü sıralıyorsa listelerin sırası değişirdi */
export function siralamaUyarisi({ saglayici, sirala, yerel }) {
  const gecerli = saglayici === "c" ? sirala : yerel;
  if ((saglayici === "c" || saglayici === "b") && /^(C|POSIX|C\.UTF-?8)$/i.test(gecerli ?? "")) return null;
  return `eski veritabanının sıralaması C.UTF-8 ya da C değil (sağlayıcı ${saglayici}, sıralama ${sirala}, yerel ${yerel ?? "yok"}): yenisinde listelerin sırası değişebilir`;
}

async function kipBak(is) {
  const o = await oturumAc(is.eskiBag);
  await o.yap("begin isolation level repeatable read read only");
  let yeni = null;
  if (is.girdi.yeniSunucu) {
    try {
      yeni = await oturumAc(is.yeni("tasima"));
    } catch (e) {
      yaz(`  not: Yeni sunucuya bakılamadı (${e.message}): uzantılar ve sıralama karşılaştırılmadı`);
    }
  }
  const g = await o.tek(`select version() as surum, pg_database_size(current_database())::float8 as boy, pg_encoding_to_char(encoding) as kodlama, datcollate as sirala, datctype as harf, datlocprovider::text as saglayici, coalesce(to_jsonb(d) ->> 'datlocale', to_jsonb(d) ->> 'daticulocale') as yerel,
    (select count(*)::int from pg_largeobject_metadata) as buyuk, (select count(*)::int from pg_prepared_xacts where database = current_database()) as hazirlanmis,
    pg_has_role(datdba, 'usage') as sahibiz, current_setting('${SALT_OKUNUR}') as donuk, (select count(*)::int from pg_stat_activity where datname = current_database() and backend_type = 'client backend' and pid <> pg_backend_pid()) as oturum
    from pg_database d where datname = current_database()`);
  yaz(`Sürüm: ${/PostgreSQL [\d.]+/.exec(g.surum)?.[0]}; boyut: ${boyut(g.boy)}`);
  yaz(`Kodlama: ${g.kodlama}; sağlayıcı: ${g.saglayici}, sıralama: ${g.sirala}, harf: ${g.harf}, yerel: ${g.yerel ?? "yok"}`);
  const uyari = siralamaUyarisi(g);
  if (uyari) yaz(`UYARI: ${uyari}`);
  yaz(`Açık oturum: ${g.oturum}; bitmemiş hazır işlem: ${g.hazirlanmis}; veritabanının sahibiyiz: ${g.sahibiz ? "evet" : "hayır (dondurma rol düzeyinde yapılır)"}; salt okunur: ${g.donuk === "on" ? "EVET" : "hayır"}`);
  const davranis = await davranisOku(o);
  yaz(`Yeni oturumun ayarları: ${Object.entries(davranis).map(([k, d]) => `${k}=${d}`).join("; ")}`);
  const ayarlar = await o.sor(`select case when s.setrole = 0 then 'bütün roller' when s.setrole = (select oid from pg_roles where rolname = current_user) then 'bizim rol' else 'başka rol' end as rol,
    case when s.setdatabase = 0 then 'bütün veritabanları' else 'bu veritabanı' end as vt, split_part(k, '=', 1) as ad, substr(k, strpos(k, '=') + 1) as deger from pg_db_role_setting s, unnest(s.setconfig) k where s.setdatabase in (0, (select oid from pg_database where datname = current_database())) order by 1, 2, 3`);
  yaz(`Role ya da veritabanına yazılmış ayar: ${ayarlar.length ? ayarlar.map((x) => `${ayarYaz(x.ad, x.deger)} (${x.rol}, ${x.vt})`).join("; ") : "yok"}`);
  yaz("Şemalar:");
  for (const x of await o.sor(`select n.nspname as ad, count(c.oid) filter (where c.relkind in ('r', 'p'))::int as tablo, coalesce(sum(pg_total_relation_size(c.oid)) filter (where c.relkind in ('r', 'm')), 0)::float8 as boy
    from pg_namespace n left join pg_class c on c.relnamespace = n.oid where n.nspname !~ '^pg_' and n.nspname <> 'information_schema' group by 1 order by 3 desc`)) {
    yaz(`  ${x.ad}: ${x.tablo} tablo, ${boyut(x.boy)}${/^neon/.test(x.ad) ? " (Neon'un kendisi, kopyalanmaz)" : ["public", "drizzle"].includes(x.ad) ? "" : " (panelin dışında, kopyalanır)"}`);
  }
  const uz = await o.sor("select extname as ad, extversion as surum from pg_extension order by 1");
  yaz(`Uzantılar: ${uz.map((x) => `${x.ad} ${x.surum}`).join(", ")}`);
  const n = await o.tek(`select count(*) filter (where c.relkind = 'v')::int as gorunum, count(*) filter (where c.relkind = 'm')::int as ozet, count(*) filter (where c.relkind = 'S')::int as sayac, count(*) filter (where c.relkind in ('i', 'I'))::int as dizin,
    (select count(*)::int from pg_trigger g join pg_class k on k.oid = g.tgrelid join pg_namespace n on n.oid = k.relnamespace where not g.tgisinternal and ${SEMA("n")}) as tetik,
    (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${SEMA("n")} and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')) as islev,
    (select count(*)::int from pg_policy) as kural, (select count(*)::int from pg_publication) as yayin, (select count(*)::int from pg_constraint k join pg_namespace n on n.oid = k.connamespace where ${SEMA("n")}) as kisit
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${SEMA("n")}`);
  yaz(`Nesneler: ${n.sayac} sayaç, ${n.dizin} dizin, ${n.kisit} kısıt, ${n.tetik} tetik, ${n.islev} işlev, ${n.gorunum} görünüm, ${n.ozet} özet görünüm, ${n.kural} satır güvenliği kuralı, ${n.yayin} yayın, ${g.buyuk} büyük nesne`);
  const { goc } = await o.tek("select to_regclass('drizzle.__drizzle_migrations') is not null as goc");
  if (goc) {
    const x = await o.tek("select count(*)::int as n, to_timestamp(max(created_at) / 1000.0)::text as son from drizzle.__drizzle_migrations");
    yaz(`Uygulanmış göç: ${x.n}, sonuncusu ${x.son}`);
  } else yaz("Göç kaydı yok (drizzle.__drizzle_migrations bulunamadı)");
  const tablolar = await o.sor(TABLO_SQL);
  // Okuyamadığımız tablo saymayı düşürmesin: aşağıda engel olarak adıyla sayılır
  const kapali = new Set((await o.sor(`select format('%I.%I', n.nspname, c.relname) as ad from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and not (has_schema_privilege(n.oid, 'usage') and has_table_privilege(c.oid, 'select'))`)).map((x) => x.ad));
  const okunan = tablolar.filter((x) => !kapali.has(x.ad));
  const satirlar = okunan.length ? await o.sor(okunan.map((x) => `select ${t(x.ad)} as ad, count(*)::text as n from only ${x.ad}`).join(" union all "), UZUN) : [];
  const say = new Map(satirlar.map((x) => [x.ad, x.n]));
  yaz(`Toplam ${tablolar.length} tablo${okunan.length < tablolar.length ? ` (${tablolar.length - okunan.length} tanesi okunamıyor)` : ""}, ${satirlar.reduce((a, x) => a + BigInt(x.n), 0n)} satır; en büyükleri:`);
  for (const x of tablolar.slice(0, 12)) yaz(`  ${x.ad}: ${say.get(x.ad) ?? "?"} satır, ${boyut(x.boy)}`);
  const e = await engelleriBul(o, yeni);
  const { islem } = e;
  const ilerleme = islem.hedef === null || islem.hedef <= islem.yeniSayac ? 0n : islem.hedef - islem.yeniSayac;
  yaz(islem.sutunlar.length ? `İşlem numarası saklayan satırlarda en yüksek numara ${islem.saklanan} (${islem.sutunlar.join(", ")})` : "İşlem numarası saklayan sütun yok");
  yaz(`İşlem sayacı: eskisinde ${islem.eskiSayac}, yenisinde ${yeni ? islem.yeniSayac : "bilinmiyor"}; ilerletilecek: ${ilerleme} numara${ilerleme > 1_000_000n ? ` (kabaca ${Number(ilerleme / 100_000n)} sn, dondurmadan önce)` : ""}`);
  for (const x of e.notlar) yaz(`  not: ${x}`);
  if (e.onceden.length) yaz(`  not: Süper kullanıcı isteyen uzantıları görev kendisi kurar: ${e.onceden.join(", ")}`);
  o.kapat();
  yeni?.kapat();
  if (e.engeller.length) {
    for (const x of e.engeller) yaz(`  engel: ${x}`);
    throw new GorevHatasi(`TAŞINAMAZ: ${e.engeller.length} engel: ${e.engeller.join("; ")}`);
  }
  return `ENGEL GÖRÜLMEDİ (${tablolar.length} tablo)${yeni ? "" : "; yeni sunucuyla karşılaştırılmadı"}. Bu bir kanıt değildir: her şeyin taşındığını KIP=prova gösterir`;
}

async function kipGeri(is) {
  is.donduran = durumOku(is.klasor, "dondurma.json")?.kosu;
  if (process.env.YENI_SUNUCU_KAYIP === "evet") {
    yaz("DİKKAT: YENI_SUNUCU_KAYIP=evet: yeni veritabanına bakılmadan eskisi açılıyor. Yeni sunucu geri gelirse panel onunla açılmamalı (adresini kaldırın)");
    is.yeniyeBakma = true;
    await coz(is);
    return "GERİ ALINDI: eski veritabanı yeniden yazılabilir; yeni veritabanındaki bitiş işaretine bakılamadı";
  }
  const o = await denetimAc(is);
  await kilitAl(o);
  Object.assign(is, { denetim: o, kilitli: true });
  try {
    const bitmis = await o.tek(BITMIS_SON);
    const kullanim = await o.tek("select basladi::text as basladi from tasima.kullanim");
    if (kullanim) await yazilmamisOlmali(o, bitmis, kullanim);
    // Sıra önemli: önce işaret kalkar, sonra eskisi açılır. Tersi olsaydı ikisi birden yazılabilir kalabilirdi
    await o.islem(async () => {
      await o.yap("set local lock_timeout = '60s'");
      await o.yap("lock table tasima.kullanim in access exclusive mode");
      if (!kullanim && (await o.tek("select 1 as var from tasima.kullanim"))) throw new GorevHatasi("Panel tam bu sırada yeni veritabanını kullanmaya başladı: geri alınmadı");
      await o.yap("delete from tasima.kullanim");
      await o.yap("update tasima.kayit set sonuc = 'geri alındı' where kip = 'son' and sonuc = 'tamam'");
      // Yeni adresi bilen bir sürüm hâlâ yayında olabilir (o an bağlantısı yoktur): iki veritabanına birden yazılmasın. Yeni kopya bunu kaldırır
      await o.yap(`alter role panel in database panel set ${SALT_OKUNUR} = on`);
    });
    await panelinOturumlariniKapat(o);
    adim(bitmis ? "Bitiş işareti kaldırıldı: panel yeni veritabanıyla açılmaz, oraya yazamaz da" : "Bitiş işareti zaten yoktu");
    try {
      await coz(is);
    } catch (e) {
      if (e instanceof DevredildiHatasi) throw new GorevHatasi(`Bitiş işareti kaldırıldı, eski veritabanı açılmadı: ${e.message}. KIP=durum ile bakın`);
      throw new GorevHatasi(`Bitiş işareti kaldırıldı ama eski veritabanının dondurması KALDIRILAMADI (${e.message}). Panel kayıt yazamaz; KIP=geri'yi yeni bir KOSU ile yineleyin`, 3);
    }
  } finally {
    is.denetim.kapat();
  }
  return "GERİ ALINDI: eski veritabanı yeniden yazılabilir, panel eskisiyle çalışır";
}

/** Panelin rolünün yeni veritabanına yazması kapalı mı (geri kapatır) */
const PANEL_KAPALI = `select exists (select 1 from pg_db_role_setting s, unnest(s.setconfig) k where s.setrole = 'panel'::regrole and k = '${SALT_OKUNUR}=on') as kapali`;

/** Panelin rolüyle açık oturumlar kapanana kadar; sonrakiler rolün yeni ayarıyla başlar */
async function panelinOturumlariniKapat(o) {
  const { an } = await o.tek("select clock_timestamp()::text as an");
  for (let i = 0; i < 60; i += 1) {
    const kalan = await o.sor(`select pid, pg_terminate_backend(pid) as x from pg_stat_activity where usename = 'panel' and backend_type = 'client backend' and backend_start <= ${t(an)}::timestamptz`);
    if (!kalan.length) return;
    await bekle(250);
  }
  throw new GorevHatasi("Panelin yeni veritabanındaki oturumları kapatılamadı");
}

/**
 * Panelin derlemesi yeni veritabanını açmış olabilir ama yazılmadıysa dönüş veri kaybettirmez; yazıldıysa dönülmez. İki kez
 * bakılır: ilki çalışan panele dokunmadan (yanlışlıkla başlatılan bir geri paneli durdurmasın), ikincisi panelin yazması kapatıldıktan
 * sonra, çünkü ilk karşılaştırma sürerken onaylanan bir kayıt geride kalırdı.
 */
async function yazilmamisOlmali(o, bitmis, kullanim) {
  const ayniKalmisOlmali = async () => {
    if (bitmis && resimOzeti(await resimAl([o], 18)) === bitmis.ozet) return;
    throw new GorevHatasi(`Panel yeni veritabanını kullanmaya başladı (${kullanim.basladi}) ve orada bir şeyler değişti: geri alınmadı, hiçbir şey değiştirilmedi. Dönüş ancak yeni veri eskiye kopyalanarak yapılır`);
  };
  // Yarıda kesilmiş bir geri'den kapalı kalmış olabilir: reddeden yol onu da açar
  let { kapali } = await o.tek(PANEL_KAPALI);
  try {
    const { n } = await o.tek("select count(*)::int as n from pg_stat_activity where usename = 'panel' and backend_type = 'client backend'");
    if (n) throw new GorevHatasi(`Panel yeni veritabanını kullanıyor (şu an ${n} bağlantısı açık): geri alınmadı. Önce panelin eski sürümüne dönülmeli; bağlantılar kapanınca yeniden deneyin`);
    await ayniKalmisOlmali();
    kapali = true;
    await o.yap(`alter role panel in database panel set ${SALT_OKUNUR} = on`);
    await panelinOturumlariniKapat(o);
    await ayniKalmisOlmali();
  } catch (e) {
    if (!kapali) throw e;
    try {
      await o.yap(`alter role panel in database panel reset ${SALT_OKUNUR}`);
      // Arada açılanlar salt okunur başladı: panel onlarla yazamaz kalırdı
      await panelinOturumlariniKapat(o);
    } catch (h) {
      throw new GorevHatasi(`${e.message}. DİKKAT: panelin yeni veritabanına yazması kapatılmıştı ve YENİDEN AÇILAMADI (${h.message}); KIP=geri'yi yeni bir KOSU ile yineleyin, reddederken yeniden açar`, 3);
    }
    throw e;
  }
}

async function kipKapat(is) {
  const o = await denetimAc(is);
  await kilitAl(o);
  if (!(await o.tek("select 1 as var from tasima.kullanim"))) throw new GorevHatasi("Panel yeni veritabanını henüz kullanmıyor: kapatılmadı");
  if (!(await o.tek(BITMIS_SON))) throw new GorevHatasi("Bitmiş bir son kopya yok: kapatılmadı");
  for (const x of await o.sor(`select datname as ad from pg_database where datname like '${OLCU_ADI.replaceAll("_", "\\_")}%'`)) await o.yap(`drop database if exists ${ad(x.ad)} with (force)`);
  await o.yap("set session authorization bakim");
  await o.yap("drop role tasima");
  o.kapat();
  // Rol silindi; gizli dosyalar da silinir, koşu listesi kalır: eski değerlerle yeniden başlayan görev yine hiçbir şey yapamaz
  durumYaz(is.klasor, "kapandi.json", { zaman: new Date().toISOString() });
  for (const x of ["anahtar.json", "panel.json"]) if (existsSync(join(is.klasor, x))) unlinkSync(join(is.klasor, x));
  klasoruKaydet(is.klasor);
  return "KAPANDI: görevin rolü ve gizlileri silindi. Bu servis artık kaldırılabilir";
}

async function kipDurum(is) {
  const yer = join(is.klasor, "kosular");
  const kosular = existsSync(yer) ? readdirSync(yer).filter((x) => x.endsWith(".json")).map((x) => {
    try {
      return JSON.parse(readFileSync(join(yer, x), "utf8"));
    } catch {
      return { kip: "?", kosu: "okunamadı" };
    }
  }).sort((a, b) => ((a.basladi ?? "") < (b.basladi ?? "") ? -1 : 1)) : [];
  yaz(`Koşular: ${kosular.length}`);
  for (const x of kosular.slice(-20)) yaz(`  ${x.basladi ?? "?"} ${x.kip} (${x.kosu}): ${x.sonuc ?? (x.kosu === is.girdi.kosu ? "bu koşu" : "bitmeden kesilmiş")}`);
  if (durumOku(is.klasor, "kapandi.json")) return "Taşıma kapatılmış: panel yeni veritabanında";
  const d = durumOku(is.klasor, "dondurma.json");
  if (d) yaz(`Son dondurma: ${d.basladi} (${d.kosu})${d.cozuldu ? `, çözüldü: ${d.cozuldu}` : ", çözülmedi"}`);
  if (!is.anahtar) return "Anahtar üretilmemiş: sıradaki adım KIP=anahtar";
  let yeniSoz = "yeni sunucu sorulmadı";
  if (is.girdi.yeniSunucu) {
    try {
      const o = await denetimAc(is);
      for (const x of await o.sor("select kip, basladi::text as basladi, sonuc, tablo, satir::text as satir from tasima.kayit order by basladi desc limit 10")) yaz(`  kayıt: ${x.basladi} ${x.kip}: ${x.sonuc ?? "bitmemiş"}${x.tablo ? `, ${x.tablo} tablo, ${x.satir} satır` : ""}`);
      const [bitmis, kullanim] = [await o.tek(BITMIS_SON), await o.tek("select basladi::text as basladi from tasima.kullanim")];
      yeniSoz = kullanim ? `panel yeni veritabanını kullanıyor (${kullanim.basladi})` : bitmis ? "son kopya bitti, panel henüz kullanmıyor" : "bitmiş son kopya yok";
      const { kapali } = await o.tek(PANEL_KAPALI);
      if (kapali && (kullanim || bitmis)) yeniSoz += ", panelin oraya yazması KAPALI (yarıda kalmış geri: KIP=geri'yi yineleyin)";
      o.kapat();
    } catch (e) {
      yeniSoz = `yeni sunucuya bakılamadı (${e.message})`;
    }
  }
  let eskiSoz = "eski veritabanı sorulmadı";
  if (is.eskiBag) {
    try {
      const o = await oturumAc(is.eskiBag);
      eskiSoz = (await o.tek(`select reset_val as d from pg_settings where name = '${SALT_OKUNUR}'`)).d === "on" ? "eski veritabanı DONUK (okunur, yazılamaz)" : "eski veritabanı yazılabilir";
      const yazilan = await sondanSonraYazilan(o, d);
      if (yazilan?.length) {
        for (const x of yazilan) yaz(`  sonradan yazılmış: ${x}`);
        eskiSoz += `, DİKKAT: ama \`son\`dan sonra ona YAZILMIŞ (${yazilan.length} yerde, yukarıda); o kayıtlar yenisinde yok`;
      } else if (yazilan) eskiSoz += ", `son`dan beri hiçbir şey yazılmamış";
      o.kapat();
    } catch (e) {
      eskiSoz = e.message;
    }
  }
  return `DURUM: ${yeniSoz}; ${eskiSoz}`;
}

const YAPILACAK = { anahtar: kipAnahtar, kur: kipKur, bak: kipBak, prova: kopyala, son: kopyala, geri: kipGeri, kapat: kipKapat, durum: kipDurum };

// ----------------------------------------------------------------------------------------------------------------- giriş

/** Koşuyu hazırlar: girdi, anahtar, mühürlü adres. Buradaki hata KOSU'yu harcamaz */
function hazirla(ortam) {
  const girdi = girdiOku(ortam);
  const klasor = ortam.DURUM_KLASORU || "/durum";
  const is = { girdi, klasor, dondurulmusOlabilir: false, kayitVar: false, isaretGonderildi: false };
  uygulamaAdi = `${UYGULAMA}-${createHash("sha256").update(girdi.kosu).digest("hex").slice(0, 12)}`;
  suzgec.gizle(girdi.yeniSunucu?.sunucu);
  suzgec.gizle(girdi.kapi?.sunucu);
  is.anahtar = durumOku(klasor, "anahtar.json");
  is.panelParolasi = durumOku(klasor, "panel.json")?.parola;
  suzgec.gizle(is.panelParolasi);
  if (is.anahtar) {
    is.gizli = is.anahtar.gizli;
    suzgec.gizle(is.gizli);
    suzgec.gizle(is.anahtar.ozel.replace(/^ozel1\./, ""));
  }
  is.yeni = (rol, veritabani) => yeniBaglanti(girdi.yeniSunucu, rol, rol === "panel" ? is.panelParolasi : is.gizli, veritabani);
  if (["anahtar", "durum"].includes(girdi.kip)) {
    if (girdi.kip === "durum" && is.anahtar && girdi.eskiKutu) {
      try {
        const a = adresCoz(muhruAc(is.anahtar.ozel, "eski-adres", girdi.eskiKutu));
        suzgec.adres(a);
        is.eskiBag = eskiBaglanti(a);
      } catch (e) {
        yaz(`  not: ${e.message}`);
      }
    }
    return is;
  }
  if (!is.anahtar) throw new GorevHatasi(durumOku(klasor, "kapandi.json") ? "Taşıma kapatılmış: görevin gizlileri silindi, hiçbir şey yapılmadı" : "Görevin anahtarı yok: önce KIP=anahtar çalışmalı", 2);
  if (["prova", "son"].includes(girdi.kip) && !is.panelParolasi) throw new GorevHatasi("Yeni sunucu hazırlanmamış: önce KIP=kur çalışmalı", 2);
  if (ISTENEN[girdi.kip].includes("ESKI_ADRES_MUHURLU")) {
    let adres;
    try {
      adres = muhruAc(is.anahtar.ozel, "eski-adres", girdi.eskiKutu);
    } catch (e) {
      throw new GorevHatasi(`ESKI_ADRES_MUHURLU açılamadı: ${e.message}`, 2);
    }
    const a = adresCoz(adres);
    suzgec.adres(a);
    is.eskiBag = eskiBaglanti(a);
  }
  return is;
}

async function calistir() {
  let is;
  try {
    is = hazirla(process.env);
  } catch (e) {
    yaz(hataMi(e) ? e.message : `Beklenmeyen hata: ${e?.stack ?? e}`);
    return 2;
  }
  const { kip, kosu } = is.girdi;
  let ilk;
  try {
    ilk = kosuBaslat(is.klasor, kosu, kip);
  } catch (e) {
    yaz(e.message);
    return 1;
  }
  if (!ilk.yeni) {
    const o = ilk.onceki ?? {};
    yaz(`Bu KOSU daha önce çalıştı (${o.kip ?? "kipi bilinmiyor"}, ${o.basladi ?? "zamanı bilinmiyor"}): hiçbir şey yapılmadı. Yeni bir koşu için KOSU'ya yeni bir değer yazın`);
    if (o.kip === "son" && !o.bitti) yaz("DİKKAT: O koşu bitmeden kesilmiş. Eski veritabanı hâlâ donuk olabilir: KIP=durum ile bakın, donuksa KIP=geri ile açın (KOSU'ya yeni bir değer yazarak)");
    yaz(`Önceki sonuç: ${o.sonuc ?? "yok, koşu yarıda kesilmiş"}`);
    return 0;
  }
  adim(`Başladı: ${kip}`);
  let sonuc;
  let kod = 0;
  try {
    sonuc = await YAPILACAK[kip](is);
  } catch (e) {
    const hata = hataMi(e) ? e : new GorevHatasi(`Beklenmeyen hata: ${e?.stack ?? e}`);
    if (["prova", "son"].includes(kip)) {
      if (!hata.eksik) yaz(`HATA: ${hata.message}`);
      try {
        await kopyayiGeriAl(is, hata);
      } catch (h) {
        yaz(`HATA: Geri alma da yarıda kaldı: ${h?.message ?? h}`);
        hata.kod = 3;
      }
    }
    kod = hata.kod;
    sonuc = hata.eksik ? hata.message : `${kod === 3 ? "YARIM KALDI" : "YAPILMADI"}: ${hata.message}`;
  }
  try {
    kosuBitir(is.klasor, kosu, suzgec.suz(sonuc).slice(0, 4000));
  } catch (e) {
    yaz(`  not: Koşunun sonucu kaydedilemedi (${e?.code ?? e?.message})`);
  }
  yaz(sonuc);
  return kod;
}

/** Yalnız doğrudan çalıştırılınca; testler işlevleri içe aktarır */
function dogrudanMi() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (dogrudanMi()) {
  const beklenmeyen = (e) => {
    yaz(`Beklenmeyen hata: ${e?.stack ?? e}`);
    kes("Beklenmeyen hata");
  };
  process.on("uncaughtException", beklenmeyen);
  process.on("unhandledRejection", beklenmeyen);
  let bitti = false;
  for (const sinyal of ["SIGTERM", "SIGINT"]) {
    process.on(sinyal, () => {
      if (bitti) process.exit(0);
      adim("Durdurma isteği geldi: iş kesiliyor, temizlik yapılacak");
      kes("Görev dışarıdan durduruldu");
    });
  }
  calistir().then((kod) => {
    bitti = true;
    // Coolify yalnız çalışan kapsayıcının günlüğünü gösterir: iş bitince kapsayıcı açık bekler, hiçbir şey yapmaz
    if (process.env.BITINCE === "bekle") setInterval(() => {}, 1 << 30);
    else process.exit(kod);
  });
}
