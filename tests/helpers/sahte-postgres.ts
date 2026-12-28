// Bağlantıyı reddeden sahte Postgres (tests/veritabani-kapali*.test.ts): açılış iletisine (StartupMessage) verilen kod ve
// iletiyle hata yanıtı verip soketi kapatır; Neon'un kotası dolunca, parola tutmayınca olan budur. Gerçek postgres.js ve
// drizzle bununla konuşur. `kabul`: açılışı kabul eder, her sorguya boş sonuç döner (veritabanı açıldı); `sorguHatasi`:
// bağlantı açık, sorgular bu hatayla düşer (sıradan sorgu hatası); `sessiz`: bağlantı açık, sorgular yanıtsız kalır (uzun
// süren iş); `kes`: açık bağlantıları koparır.

import net from "node:net";

export interface Ret {
  kod: string;
  ileti: string;
  /** Önem alanı (S ve V); Postgres'in kendisi FATAL, Neon'un vekili çoğu zaman ERROR yazar */
  onem?: "FATAL" | "ERROR";
  /** Postgres'in kendi hatasında kaynak işlevi (R); vekilin ve havuzun cevabında yok */
  islev?: string;
  /** Ayrıntı (D) ve yer (W): Postgres satırın değerlerini bunlarda yazar */
  ayrinti?: string;
  yer?: string;
  /** Kısıtın adı (n) */
  kisit?: string;
}

/** Postgres iletisi: tür harfi, uzunluk (4 bayt, kendisi dahil), gövde */
function ileti(tur: string, govde: Buffer): Buffer {
  const bas = Buffer.alloc(5);
  bas.write(tur, 0, "ascii");
  bas.writeInt32BE(govde.length + 4, 1);
  return Buffer.concat([bas, govde]);
}

/** ErrorResponse ('E') */
function hataYaniti(r: Ret): Buffer {
  const onem = r.onem ?? "FATAL";
  const alanlar = [["S", onem], ["V", onem], ["C", r.kod], ["M", r.ileti], ...(r.islev ? [["R", r.islev]] : []), ...(r.ayrinti ? [["D", r.ayrinti]] : []), ...(r.yer ? [["W", r.yer]] : []), ...(r.kisit ? [["n", r.kisit]] : [])];
  return ileti("E", Buffer.concat([...alanlar.map(([k, v]) => Buffer.from(`${k}${v}\0`, "utf8")), Buffer.from([0])]));
}

const HAZIR = ileti("Z", Buffer.from("I"));
/** AuthenticationOk ve ReadyForQuery */
const KABUL = Buffer.concat([ileti("R", Buffer.from([0, 0, 0, 0])), HAZIR]);
/** CommandComplete ve ReadyForQuery: satırsız sonuç */
const BITTI = Buffer.concat([ileti("C", Buffer.from("SELECT 0\0")), HAZIR]);
/** Genişletilmiş protokolde önünde ParseComplete, BindComplete ve NoData */
const BOS_SONUC = Buffer.concat([ileti("1", Buffer.alloc(0)), ileti("2", Buffer.alloc(0)), ileti("n", Buffer.alloc(0)), BITTI]);
/** Parametreli sorgunun ilk yarısına (Parse, Describe, Flush) yanıt: ParseComplete, ParameterDescription (türsüz), NoData */
const TANIM = Buffer.concat([ileti("1", Buffer.alloc(0)), ileti("t", Buffer.from([0, 0])), ileti("n", Buffer.alloc(0))]);
/** `sorguHatasi`nda da geçenler: işlemin başı ve sonu, postgres.js'in her bağlantıdaki kendi sorgusu (dizi türleri) */
const GECER = /^\s*(?:begin|commit|rollback)\b|typarray/i;

export interface SahtePostgres {
  /** İstemcinin adresi (uydurma kullanıcı, parola ve veritabanı adıyla) */
  url: string;
  /** Kapanınca ya da yeni sebeple: sonraki bağlantılar bununla reddedilir */
  reddet(r: Ret): void;
  /** Sonraki bağlantılar kabul edilir, sorgular boş sonuç döner */
  kabul(): void;
  /** Sonraki bağlantılar kabul edilir, sorgular bu hatayla düşer; işlemin BEGIN, COMMIT ve ROLLBACK'i geçer */
  sorguHatasi(r: Ret): void;
  /** Sonraki bağlantılar kabul edilir, sorgular yanıtsız kalır (BEGIN, COMMIT ve ROLLBACK yine geçer) */
  sessiz(): void;
  /**
   * Açık bağlantıları koparır (veritabanı işin ortasında kapandı), `son` verilirse önce onu söyleyerek; sonrakiler son
   * verilen duruma göre
   */
  kes(son?: Ret): void;
  /** Bugüne kadar gelen bağlantı sayısı */
  baglanti(): number;
  /** Yanıtsız bırakılan sorgu sayısı (`sessiz`) */
  yanitsiz(): number;
  kapat(): Promise<void>;
}

/** Uydurma adresin parçaları: hiçbiri yanıta, koda ya da betiğin satırına çıkmamalı */
export const GIZLI = ["uydurma_kullanici", "uydurma-parola", "uydurma_vt", "127.0.0.1"] as const;

export async function sahtePostgres(ilk: Ret): Promise<SahtePostgres> {
  let ret: Ret | null = ilk;
  let hata: Ret | null = null;
  let sus = false;
  let sayi = 0;
  let yanitsiz = 0;
  const soketler = new Set<net.Socket>();
  const server = net.createServer((soket) => {
    soketler.add(soket);
    sayi++;
    let acildi = false;
    let sorgu = "";
    /** Hata Flush'ta verildi: ardından gelen Sync'e yalnız ReadyForQuery */
    let verildi = false;
    let buf = Buffer.alloc(0);
    soket.on("close", () => soketler.delete(soket));
    soket.on("error", () => {});
    soket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (!acildi) {
        if (buf.length < 4 || buf.length < buf.readInt32BE(0)) return;
        buf = buf.subarray(buf.readInt32BE(0));
        if (ret) return void soket.end(hataYaniti(ret));
        acildi = true;
        soket.write(KABUL);
      }
      // Yalın sorgu ('Q'; parametresiz unsafe) tek başına yanıtlanır; genişletilmişte ('P' … 'S') Sync gelince hepsine
      // birden. Parametreli sorguda postgres.js önce Flush'la ('H') tanımı bekler, sonra Bind, Execute ve Sync gönderir
      while (buf.length >= 5 && buf.length >= buf.readInt32BE(1) + 1) {
        const tur = String.fromCharCode(buf[0]);
        const uzunluk = buf.readInt32BE(1) + 1;
        const govde = buf.toString("utf8", 5, uzunluk);
        buf = buf.subarray(uzunluk);
        // Parse'ta önce hazır sorgunun adı (boş olabilir), sonra metni
        if (tur === "P") sorgu = govde.slice(govde.indexOf("\0") + 1);
        if (tur === "X") soket.end();
        if (tur !== "Q" && tur !== "S" && tur !== "H") continue;
        const gecer = GECER.test(tur === "Q" ? govde : sorgu);
        if (sus && !gecer) {
          yanitsiz++;
          continue;
        }
        const duser = hata && !gecer ? hata : null;
        if (tur === "H") soket.write(duser ? hataYaniti(duser) : TANIM);
        else if (tur === "S" && verildi) soket.write(HAZIR);
        else soket.write(duser ? Buffer.concat([hataYaniti(duser), HAZIR]) : tur === "Q" ? BITTI : BOS_SONUC);
        verildi = tur === "H" && duser !== null;
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  // Adres parçalardan kurulur (gerçek bir sır değil; sır taraması bağlantı adresi sanmasın)
  const url = ["postgres:", "", `${GIZLI[0]}:${GIZLI[1]}@${GIZLI[3]}:${port}`, GIZLI[2]].join("/");
  return {
    url,
    reddet: (r) => void (ret = r),
    kabul() {
      ret = hata = null;
      sus = false;
    },
    sorguHatasi(r) {
      ret = null;
      hata = r;
      sus = false;
    },
    sessiz() {
      ret = hata = null;
      sus = true;
    },
    kes(son) {
      for (const s of soketler) {
        if (son) s.end(hataYaniti(son));
        else s.destroy();
      }
    },
    baglanti: () => sayi,
    yanitsiz: () => yanitsiz,
    async kapat() {
      for (const s of soketler) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
