// Düşen veritabanı bağlantısının sınıfı ve hata koduna yazılması (sınıflar: src/lib/veritabani-kapali.ts). Aralık 2026'da
// canlı panel veritabanına saatlerce bağlanamadı: ekran "bağlantı çoğu zaman birkaç saniyede düzelir" dedi, sağlık ucu
// yalnız "down", derleme uzun bir hata yazdı; neden dışarıdan görünmüyordu.
//
// Sınıf kod ve iletiden bulunur; sunucunun iletisi, adresi, kullanıcısı ve veritabanı adı hiçbir yere geçirilmez. Yalnız
// veritabanı katmanından gelen hata için: aynı kodlar (ENOTFOUND, ECONNREFUSED) başka bir hizmete giden istekte de çıkar.
//
// Hata kodu: Next hatanın `digest`'i hazırsa kendi kodunu hesaplamaz, olduğu gibi tarayıcıya ve hata kaydına verir
// (node_modules/next/dist/docs › error.md, instrumentation.md; next/dist/server/app-render/create-error-handler.js). Yalnız
// atılan nesnenin kendi alanına bakar, `cause`'a değil: kod drizzle'ın sardığı en dıştaki hataya yazılır (kapaliIsaretli).
//
// "server-only" yok: betikler (predeploy, migrate) ve testler de kullanır. Date okunmaz (retry.ts'teki nedenle).

import { DrizzleQueryError } from "drizzle-orm";

import type { KapaliSinifi } from "@/lib/veritabani-kapali";

import { connectionErrorCode } from "./retry";

/** Adres hiç yok ya da çözülemiyor (bağlantı denenmedi): kendi hatamızın kodu */
const ADRES_YOK = "VERITABANI_ADRESI_YOK";

/** Kodun tek başına belirledikleri (Postgres'in SQLSTATE'i, Node'un ağ hatası) */
const KODLAR: Record<string, KapaliSinifi> = {
  "53300": "dolu",
  "28P01": "kimlik",
  "28000": "kimlik",
  "3D000": "kimlik",
  ENOTFOUND: "adres",
  EAI_AGAIN: "adres",
  EAI_FAIL: "adres",
  EAI_NODATA: "adres",
  EAI_NONAME: "adres",
  ECONNREFUSED: "adres",
  EHOSTUNREACH: "adres",
  EHOSTDOWN: "adres",
  ENETUNREACH: "adres",
  ENETDOWN: "adres",
  EADDRNOTAVAIL: "adres",
  EPROTO: "sertifika",
  [ADRES_YOK]: "ayar",
  // postgres.js: sunucu kendini kanıtlayamadı, ya da istediği giriş yöntemi desteklenmiyor
  SASL_SIGNATURE_MISMATCH: "baska",
  AUTH_TYPE_NOT_IMPLEMENTED: "baska",
};

/** Node'un sertifika denetimi (X509_V_ERR_*) ve TLS hataları */
const SERTIFIKA =
  /^(?:ERR_(?:TLS|SSL)_\w+|CERT_\w+|CRL_\w+|ERROR_IN_C\w+|UNABLE_TO_(?:GET|VERIFY|DECRYPT|DECODE)_\w+|\w*SELF_SIGNED_CERT\w*|INVALID_(?:CA|PURPOSE)|PATH_LENGTH_EXCEEDED|HOSTNAME_MISMATCH)$/;

/**
 * Genel kodla gelen retlerin iletileri. Neon'un önündeki vekil retlerini çoğu zaman XX000 ile, havuz (PgBouncer) 08P01 ile
 * yazar; yalnız kod bu yüzden yetmez
 */
const ILETILER: readonly [KapaliSinifi, RegExp][] = [
  // "…exceeded the compute time quota", "…exceeded the data transfer quota". Alan sınırı (project size limit) değil: o
  // yalnız yazımı düşürür, veritabanı açıktır
  ["kota", /^(?=[^]*\bexceed)(?=[^]*\b(?:compute|active[- ]time|transfer)\b)(?=[^]*\b(?:quota|limit|allowance)\b)/i],
  ["dolu", /too many (?:clients|(?:database )?connections?)\b|no more connections allowed|connection slots are reserved/i],
  ["kimlik", /(?:password|SASL) authentication failed|no such (?:user|database)/i],
  ["adres", /\b(?:endpoint|project|branch)\b[^]*\b(?:could not be found|not found|does not exist|(?:is|has been) disabled|is not specified)\b/i],
];
/** İletisine bakılan kodlar: iç hata, bağlantı, giriş, kaynak ve işletmen müdahalesi sınıfları */
const ILETILI_KOD = /^(?:XX000|08\w{3}|28\w{3}|53\w{3}|57\w{3})$/;

interface PgAlanlari {
  code?: unknown;
  message?: unknown;
  severity?: unknown;
  severity_local?: unknown;
  /** Postgres'in kendi hatasında hep var (kaynak işlevi); vekilin ve havuzun retinde yok */
  routine?: unknown;
  syscall?: unknown;
}

function tekHatanin(e: PgAlanlari): KapaliSinifi | null {
  if (typeof e.code !== "string") return null;
  const { code } = e;
  const message = typeof e.message === "string" ? e.message : "";
  if (Object.hasOwn(KODLAR, code)) return KODLAR[code];
  if (SERTIFIKA.test(code)) return "sertifika";
  // Bugünkü bağlantı kodları ve Neon'un "Authentication timed out"u: tek liste retry.ts'te
  if (connectionErrorCode({ code, message }) !== null) return "yanit_yok";
  if (ILETILI_KOD.test(code)) {
    const sinif = ILETILER.find(([, re]) => re.test(message))?.[0];
    if (sinif) return sinif;
  }
  // Plan sınırı doldu: Neon'un vekili bilgisayarı yeni döneme ya da yükseltmeye kadar askıda tutar ve 53000 der. Aynı kodu
  // Postgres de açık bağlantıda verir (açacak dosyası ya da paylaşılan belleği kalmadı): o sıradan sorgu hatasıdır
  if (code === "53000" && e.routine === undefined) return "kota";
  // Bağlantı kesildi ya da kabul edilmedi ama nedeni yukarıdakilerden değil: kapanış ve açılış (57P0x), bağlantı sınıfı
  // (08; kurulmuş bağlantının protokol hatası olan 08P01 hariç), vekilin ve havuzun kendi reti
  if (/^57P0\d$/.test(code)) return "baska";
  if (/^08\w{3}$/.test(code) && (code !== "08P01" || e.routine === undefined)) return "baska";
  if (code === "XX000" && e.routine === undefined) return "baska";
  // FATAL sunucunun bağlantıyı kapattığını söyler; işlem sınırı (25xxx) ise uzun süren kendi işimizdir
  if (/^(?:FATAL|PANIC)$/.test(String(e.severity ?? e.severity_local)) && !code.startsWith("25")) return "baska";
  if (typeof e.syscall === "string" && /^(?:connect|read|write|getaddrinfo)$/.test(e.syscall)) return "baska";
  return null;
}

/** Bağlantı hatasının sınıfı ve kodu (sebep zinciriyle); sıradan sorgu hatasında ve başka her şeyde null */
export function baglantiHatasi(e: unknown): { sinif: KapaliSinifi; kod: string } | null {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const sinif = tekHatanin(cur as PgAlanlari);
    if (sinif) return { sinif, kod: String((cur as PgAlanlari).code) };
  }
  return null;
}

/** Yalnız sınıfı */
export function baglantiSinifi(e: unknown): KapaliSinifi | null {
  return baglantiHatasi(e)?.sinif ?? null;
}

/** 32 bitlik özet (Next'in kendi kodu gibi ileti ve yığından): aynı hata aynı kodu alır, içeriği koddan okunamaz */
function ozetSayisi(metin: string): number {
  let h = 5381;
  for (let i = 0; i < metin.length; i++) h = ((h * 33) ^ metin.charCodeAt(i)) >>> 0;
  return h;
}

/** Bu süreçte veritabanı bağlantısının düştüğü sorgu ve işlemlerin sayısı */
let kesinti = 0;
/** Sabah işi başında ve sonunda bakar: arada arttıysa veritabanı iş sürerken kesikti (düşen adım hatayı kendi içinde yutmuş olabilir) */
export const kesintiSayisi = (): number => kesinti;

/** Bağlantı hatasıysa kodunu (`digest`) yazar; kodu olan, sınıfı olmayan ya da yazılamayan hataya dokunmaz */
export function kapaliIsaretle(e: unknown): void {
  if (!e || typeof e !== "object" || (e as { digest?: unknown }).digest) return;
  const sinif = baglantiSinifi(e);
  if (sinif === null) return;
  kesinti++;
  const err = e as { digest?: string; message?: unknown; stack?: unknown };
  try {
    err.digest = `${sinif}-${ozetSayisi(`${String(err.message)}${String(err.stack ?? "")}`)}`;
  } catch {
    // Donmuş nesne: kodu Next hesaplar, ekran bugünkü gibi
  }
}

/**
 * Adres yok, açılamıyor ya da anlaşılmıyor (sınıfı `ayar`; kararı ./adres.ts verir). Ayar hatasıdır, yeniden denemek
 * düzeltmez. İletisi hangi değişken olduğunu söyler; adresi, parolayı ve mühürlü kutuyu taşımaz
 */
export class AdresHatasi extends Error {
  readonly code = ADRES_YOK;
  /** Tarayıcıya giden hata kodu: ekran nedeni ondan okur */
  declare digest?: string;
  constructor(ileti: string) {
    super(ileti);
    this.name = "AdresHatasi";
    kapaliIsaretle(this);
  }
}

/**
 * İstemciyi kurar. Adres çözülemezse postgres.js'in hatası adresin tamamını (parolasıyla) taşır, günlüğe yazılırdı: yerine
 * adressiz, sınıfı belli hata
 */
export function istemciKur<T>(kur: () => T): T {
  try {
    return kur();
  } catch {
    throw new AdresHatasi("Veritabanının adresi okunamadı: geçerli bir adres değil (docs/DEPLOY.md § 4).");
  }
}

type Calisan = { execute(...a: unknown[]): Promise<unknown> };
/** drizzle'ın oturumu (drizzle-orm/postgres-js/session.js): kurucuların hepsi ve db.execute sorgusunu bununla hazırlar */
interface Oturum {
  prepareQuery(...a: unknown[]): Calisan;
  transaction(govde: (tx: unknown) => Promise<unknown>, ayar?: unknown): Promise<unknown>;
}

/**
 * Ortak istemcinin hatalarını işaretler (kapaliIsaretle): sorgular ve işlemler. Hata aynı nesne olarak atılır, sonuç ve
 * yeniden deneme değişmez; sıradan hataya dokunulmaz. İşlemin gövdesi kendi hatasını atarsa yalnız drizzle'ın sorgu
 * hatasıysa bakılır: gövde başka bir hizmete de gidebilir (Paraşüt), onun ağ hatası panelin veritabanı değildir.
 */
export function kapaliIsaretli<T extends { _: unknown }>(db: T): T {
  const oturum = (db._ as { session: Oturum }).session;
  const hazirla = oturum.prepareQuery.bind(oturum);
  oturum.prepareQuery = (...a) => {
    const sorgu = hazirla(...a);
    const calistir = sorgu.execute.bind(sorgu);
    sorgu.execute = async (...x) => {
      try {
        return await calistir(...x);
      } catch (e) {
        kapaliIsaretle(e);
        throw e;
      }
    };
    return sorgu;
  };
  const islem = oturum.transaction.bind(oturum);
  oturum.transaction = async (govde, ayar) => {
    let govdenin: { e: unknown } | null = null;
    try {
      return await islem(async (tx) => {
        try {
          return await govde(tx);
        } catch (e) {
          govdenin = { e };
          throw e;
        }
      }, ayar);
    } catch (e) {
      if ((govdenin as { e: unknown } | null)?.e !== e || e instanceof DrizzleQueryError) kapaliIsaretle(e);
      throw e;
    }
  };
  return db;
}
