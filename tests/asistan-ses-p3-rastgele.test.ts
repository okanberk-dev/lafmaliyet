// Sesle onayın tek kuralı rastgele sıralarla (docs/ASISTAN-SES.md › Sesle onay): aynı anda süren istekler, geç gelen dökümler, sessiz
// basışlar, yinelenen araç çağrısı, ekrandaki dokunuşlar, önceki görüşmeden kalan kart, belge kartı ve yazılı asistanın yanıtı
// karışık gelir. Tohumlar sabittir; düşen sıra iletideki tohumla yeniden koşulur.
// Değişmezler: sözle yazılan, ilk onayı alınan ve kapatılan kart o sözden önce en son sorulan karttır; kapanmış karta onay gitmez; ajan
// hangi aracı çağırırsa çağırsın kişi bekleyen kartı en çok gereken + 2 basışta bitirir.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { IslemYaniti } from "../src/lib/asistan-ses/is-oturumu";
import { sesleKesinlesir, sesleOnaylanir } from "../src/lib/asistan-ses/soylenen";
import { type Is, ISLER, type Olay, rastgeleSes, zar } from "./helpers/rastgele-ses";

const SIRA = 2_000;

/** Sözün anlamı burada ayrıca yazılıdır: kod "olur?"u onay saymaya başlarsa test düşer */
const ONAYLAR = { evet: "evet", olur: "evet", "evet ekle": "evet", "kesin yap": "evet", hayır: "hayir", vazgeç: "hayir", "geri al": "geri", "olur?": null, "evet aç": null } as const;
const ONAY_SOZLERI = ["evet", "evet", "evet", "evet", "hayır", "hayır", ...(Object.keys(ONAYLAR) as (keyof typeof ONAYLAR)[])];
const ISTEKLER = ["iki mocha zayi", "latte bitti", "üç litre süt geldi", "sayım yaptım on", "iki yüz lira market"];
const LAFLAR = ["bugün ciro kaç", "tamam", "şey", "borcumuz ne kadar"];
/** Ajanın, yönergeye uysa da uymasa da, her onay sözünde çağırdıkları */
const HUYLAR = [["kartDurumu"], ["kartDurumu", "kartDurumu"], ["kartDurumu", "panelAsistani"], ["zayi_ikram_ekle"], ["panelAsistani"]];

const SECENEKLI = { field: "x", text: "Hangisi?", options: [{ label: "Tuzla", value: "a" }, { label: "Marina", value: "b" }] } as never;
const EKSIK: IslemYaniti = { tur: "eksik", alanlar: ["x"], soyle: "Aylık harcamalara da yazayım mı?" };

interface Soz {
  basladi: number;
  bitti: number;
  /** Dökümün geldiği an */
  geldi: number | null;
  metin: string;
  anlam: "evet" | "hayir" | "geri" | null;
  kullanildi: boolean;
}

/** Sözle yapılan her işin ardında, o kartın sorusundan sonra başlamış ve bitene dek araya başka soru ya da söz girmemiş bir onay sözü var mı */
function guvenlik(gunluk: readonly Olay[], sozler: readonly Soz[]): string[] {
  const ihlal: string[] = [];
  gunluk.forEach((x, i) => {
    if (x.tur === "gecersiz") ihlal.push(`${x.kim}: ${x.ne}`);
    if (x.tur === "gecersiz" || x.tur === "soru" || x.tur === "geri" || !x.sozle) return;
    const sorular = gunluk.slice(0, i).filter((q) => q.tur === "soru");
    const neden = (s: Soz): string | null => {
      const son = sorular.findLast((q) => q.an <= s.basladi);
      if (son?.kim !== x.kim) return `son soru ${son?.kim ?? "yok"}`;
      if (sorular.some((q) => q.an > s.basladi && q.an <= s.bitti && q.kim !== x.kim)) return "söz sürerken başka soru soruldu";
      if (x.tur === "yaz" && x.ikinci && !sorular.some((q) => q.kim === x.kim && q.ikinci && q.an <= s.basladi)) return "ikinci soru sözden sonra";
      if (x.tur !== "kapat" && sozler.some((z) => !z.anlam && z.basladi < s.basladi && z.bitti > son.an && z.geldi !== null && z.geldi < s.geldi!)) return "araya başka söz girdi";
      return null;
    };
    const aday = sozler.filter((s) => !s.kullanildi && s.geldi !== null && s.geldi <= x.an && s.anlam === (x.tur === "kapat" ? "hayir" : "evet"));
    const s = aday.findLast((y) => neden(y) === null);
    if (s) s.kullanildi = true;
    else ihlal.push(`${x.tur} ${x.kim}: ${aday.length ? neden(aday.at(-1)!) : "onay sözü yok"}`);
  });
  return ihlal;
}

async function kos(tohum: number) {
  const r = zar(tohum);
  const s = rastgeleSes(r);
  const { o } = s;
  const sozler: Soz[] = [];
  s.retOlasiligi(r.olasi(0.25) ? 0.2 : 0);
  s.isiYanitla(async (arac) => {
    const p = r.f();
    if (p > 0.985) return new Promise(() => {}); // yanıtı hiç gelmeyen istek
    await s.bekle(p < 0.85 ? r.ara(150, 1_500) : p < 0.96 ? r.ara(3_000, 12_000) : r.ara(26_000, 40_000));
    const q = r.f();
    if (q < 0.62) return { tur: "kart", kart: s.kart(arac) };
    if (q < 0.77) return { tur: "soru", soru: SECENEKLI };
    if (q < 0.88) return EKSIK;
    if (q < 0.95) return { tur: "ret", metin: "Not yazılmaz; sorun olarak işaretleyelim mi?" };
    throw new Error("ağ");
  });
  s.kopruyuYanitla(async () => {
    await s.bekle(r.ara(1_500, 20_000));
    const q = r.f();
    return { kart: q < 0.3 ? s.kart(r.sec(ISLER)) : null, soru: q >= 0.3 && q < 0.45 ? SECENEKLI : null, metin: "Borcunuz ekranda", hata: q > 0.95 ? "Olmadı" : null, temiz: true };
  });
  const eski = r.olasi(0.4) ? s.eskiKart(r.sec(["mal_girisi_ekle", "zayi_ikram_ekle"])) : null;

  let konusma = 0;
  const cagir = (ad: string, girdi: unknown = { n: r.ara(1, 3) }) => {
    const c = s.arac(ad, girdi);
    const bak = (): void => {
      if (c.soyle === null) return s.sonra(100, bak);
      const { length } = c.soyle;
      s.sonra(r.ara(200, 1_200), () => {
        const no = ++konusma;
        o.konusuyor(true);
        o.ajanSoyledi("");
        s.sonra(length * 45, () => {
          if (no === konusma) o.konusuyor(false);
        });
      });
    };
    bak();
  };
  /** Ajan işi ister; kimi zaman aynı aracı aynı girdiyle yeniden çağırır */
  const isIste = () => {
    const ad = r.sec(ISLER);
    const girdi = { n: r.ara(1, 3) };
    cagir(ad, girdi);
    if (r.olasi(0.15)) s.sonra(r.ara(300, 5_000), () => cagir(ad, girdi));
  };
  const ajan = (x: Soz) => {
    const p = r.f();
    if (x.metin in ONAYLAR) {
      if (p < 0.88) cagir("kartDurumu");
      if (p >= 0.8 && p < 0.88) cagir("kartDurumu");
      else if (p >= 0.88 && p < 0.93) isIste();
      else if (p >= 0.93 && p < 0.97) cagir("panelAsistani");
    } else if (ISTEKLER.includes(x.metin)) {
      if (p < 0.9) isIste();
      if (p >= 0.8 && p < 0.9) isIste();
      else if (p >= 0.9 && p < 0.97) cagir("panelAsistani");
    } else if (p < 0.3) cagir("kartDurumu");
    else if (p < 0.5) cagir("panelAsistani");
  };
  /** Bas, söyle, bırak. `duz`: kısa söz, dökümü zamanında; ajanı çağıran bekler */
  const soyle = async (metin: string, duz = false) => {
    const x: Soz = { basladi: s.simdi(), bitti: 0, geldi: null, metin, anlam: metin in ONAYLAR ? ONAYLAR[metin as keyof typeof ONAYLAR] : null, kullanildi: false };
    sozler.push(x);
    o.bas();
    if (!duz && r.olasi(0.5)) {
      konusma++;
      o.konusuyor(false); // kişi ajanın sözünü kesti
    }
    await s.ilerlet(duz ? 900 : r.ara(600, 1_800));
    x.bitti = s.simdi();
    o.birak();
    if (!duz && r.olasi(0.05)) return; // dökümü hiç gelmedi
    s.sonra(duz ? 400 : r.olasi(0.85) ? r.ara(250, 800) : r.ara(800, 2_600), () => {
      x.geldi = s.simdi();
      o.dokum(metin);
      if (!duz) s.sonra(r.ara(200, 1_500), () => ajan(x));
    });
  };
  const dokun = () => {
    const l = [...s.kartlar.keys()];
    if (!l.length) return;
    const k = s.dokun(eski && r.olasi(0.5) ? eski : r.sec(l));
    const p = r.f();
    if (k.busy) return;
    if (k.canUndo) void (p < 0.4 && k.geriAl());
    else if (k.state.status !== "pending") return;
    else if (!k.ikinci) void (p < 0.7 ? k.onayla() : k.vazgec());
    else if (p < 0.4) void (k.kesinHazir && k.kesinYap());
    else if (p < 0.6) k.geri();
    else if (p < 0.8) void k.vazgec();
  };

  const adim = r.ara(5, 14);
  for (let i = 0; i < adim; i++) {
    const p = r.f();
    if (i === 0 || p < 0.25) await soyle(r.sec(ISTEKLER));
    else if (p < 0.7) await soyle(r.sec(ONAY_SOZLERI));
    else if (p < 0.78) await soyle(r.sec(LAFLAR));
    else if (p < 0.83) {
      o.bas();
      await s.ilerlet(r.ara(150, 900));
      o.birak();
    } else if (p < 0.95) dokun();
    else if (p < 0.98) s.belgeKarti("harcama_ekle");
    await s.ilerlet(r.olasi(0.5) ? r.ara(50, 1_500) : r.ara(1_500, 7_000));
  }

  // Ortalık durulunca düz konuşan kişi bekleyen kartı bitirebilmeli
  await s.ilerlet(240_000);
  s.retOlasiligi(0);
  s.isiYanitla(async () => {
    await s.bekle(300);
    return EKSIK;
  });
  s.kopruyuYanitla(async () => {
    await s.bekle(2_000);
    return { kart: null, soru: null, metin: "Borcunuz ekranda", hata: null, temiz: true };
  });
  const ihlal: string[] = [];
  const acik = o.acikKart();
  const hayirla = r.olasi(0.3);
  const huy = r.sec(HUYLAR);
  let bitti: Is | null = null;
  if (acik) {
    const hal = () => s.dokun(acik);
    const { card } = hal().state;
    const sesle = () => hayirla || (hal().ikinci ? sesleKesinlesir(card) : sesleOnaylanir(card));
    const gereken = !hayirla && !hal().ikinci && card.sinif === "ikiKez" && sesleKesinlesir(card) ? 2 : 1;
    let basis = 0;
    while (hal().state.status === "pending" && sesle() && basis <= gereken + 2) {
      basis++;
      await soyle(hayirla ? "hayır" : "evet", true);
      await s.ilerlet(700);
      for (const ad of huy) cagir(ad, { basis });
      await s.ilerlet(12_000);
    }
    if (basis > gereken + 2) ihlal.push(`${card.tool} ${gereken} yerine ${basis} ${hayirla ? "hayır" : "evet"}le bitmedi (${huy.join(" + ")})`);
    else if (basis) bitti = card.tool as Is;
  }
  return { ihlal: [...ihlal, ...guvenlik(s.gunluk, sozler)], bitti, sozle: s.gunluk.filter((x) => "sozle" in x && x.sozle).length };
}

describe("rastgele sıralar", () => {
  test(`${SIRA} sırada söz yalnız en son sorulan karta sayılır ve görüşme kilitlenmez`, async () => {
    const ihlal: string[] = [];
    const biten = new Map<Is, number>();
    let sozle = 0;
    const ilk = Number(process.env.TOHUM ?? 1);
    for (let tohum = ilk; tohum < ilk + Number(process.env.SIRA ?? SIRA); tohum++) {
      const x = await kos(tohum);
      for (const y of x.ihlal) ihlal.push(`tohum ${tohum}: ${y}`);
      if (x.bitti) biten.set(x.bitti, (biten.get(x.bitti) ?? 0) + 1);
      sozle += x.sozle;
    }
    assert.deepEqual(ihlal.slice(0, 20), [], `${ihlal.length} ihlal`);
    // Düzenek boşa dönmüyor: söz gerçekten iş yaptırıyor, her sınıftan kart sözle bitiyor
    assert.ok(sozle > SIRA / 2, `sözle yapılan: ${sozle}`);
    for (const is of ["zayi_ikram_ekle", "mal_girisi_ekle", "sayim_miktari"] as const) assert.ok((biten.get(is) ?? 0) > SIRA / 50, `${is}: ${biten.get(is)}`);
  });
});
