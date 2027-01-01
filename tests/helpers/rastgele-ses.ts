// Rastgele sıralı ses görüşmesi (tests/asistan-ses-p3-rastgele.test.ts): iş oturumunu (src/lib/asistan-ses/is-oturumu.ts) tohumlu bir
// olay saatiyle koşturur ve olanı oturumun iç durumuna bakmadan günlüğe yazar. Kuralı günlük denetler: kişiye ne zaman ne soruldu, ne
// söyledi, hangi karta ne yapıldı.

import { isOturumu, type IslemYaniti, type KopruYaniti, type Kumanda } from "../../src/lib/asistan-ses/is-oturumu";
import { OP_KESIN_BEKLE_MS, type OpCard, type OpCardState } from "../../src/lib/assistant/ops";
import { sesKarti } from "./sahte-ses";

/** Tohumlu rastgele sayı (mulberry32): aynı tohum aynı sırayı verir */
export function zar(tohum: number) {
  let a = tohum >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { f, ara: (x: number, y: number) => x + Math.floor(f() * (y - x + 1)), sec: <T>(l: readonly T[]) => l[Math.floor(f() * l.length)], olasi: (p: number) => f() < p };
}
export type Zar = ReturnType<typeof zar>;

export const SINIF = { urun_tukendi_yap: "hemen", zayi_ikram_ekle: "birKez", mal_girisi_ekle: "ikiKez", sayim_miktari: "ikiKez", harcama_ekle: "ikiKez" } as const;
export type Is = keyof typeof SINIF;
export const ISLER = Object.keys(SINIF) as Is[];

/** İşin kendi sorusu ya da sahibi olmayan cümle: kartın sorusu değil */
export const ISIN = "iş";

export type Olay = { an: number } & (
  | { tur: "soru"; kim: string; ikinci: boolean }
  /** `sozle`: söz yaptırdı, dokunuş değil. `ikinci`: kart ikinci sorudaydı */
  | { tur: "yaz" | "ilk" | "kapat" | "geri"; kim: string; sozle: boolean; ikinci: boolean }
  | { tur: "gecersiz"; kim: string; ne: string }
);
type Eylem = "onayla" | "kesinYap" | "vazgec" | "geriAl";

export function rastgeleSes(r: Zar) {
  let t = 1_000_000;
  let no = 0;
  let isler: { an: number; no: number; f: () => void }[] = [];
  const sonra = (ms: number, f: () => void) => void isler.push({ an: t + ms, no: ++no, f });
  const bekle = (ms: number) => new Promise<void>((coz) => sonra(ms, coz));
  const bosalt = async () => {
    for (let i = 0; i < 25; i++) await Promise.resolve();
  };
  const ilerlet = async (ms: number) => {
    const son = t + ms;
    await bosalt();
    for (;;) {
      const x = isler.reduce<(typeof isler)[number] | null>((en, i) => (i.an <= son && (!en || i.an < en.an || (i.an === en.an && i.no < en.no)) ? i : en), null);
      if (!x) break;
      isler = isler.filter((i) => i !== x);
      t = Math.max(t, x.an);
      x.f();
      await bosalt();
    }
    t = son;
  };

  const gunluk: Olay[] = [];
  const kartlar = new Map<string, { state: OpCardState; busy: boolean; ikinciAni: number | null }>();
  let ad = 0;
  /** Her kartın konusu kimliğidir: seste söylenen addan hangi kartın sorulduğu okunur */
  const kart = (tool: Is): OpCard => {
    const id = `K${++ad}X`;
    return sesKarti(tool, { id, subject: id, sinif: SINIF[tool], expiresAt: "2099-01-01T12:00:00.000Z" });
  };
  /** Kartın yeni hâli çizilir, oturum da o an öğrenir. `soru`: çizimle ekranda açılan soru; kişi onu o zaman görür, çizilmeden kapandıysa hiç görmez */
  const bildir = (id: string, soru: "ilk" | "ikinci" | null = null) =>
    sonra(r.ara(0, 40), () => {
      const k = kartlar.get(id)!;
      const ikinci = k.ikinciAni !== null;
      if (soru && k.state.status === "pending" && ikinci === (soru === "ikinci")) gunluk.push({ an: t, tur: "soru", kim: id, ikinci });
      o.kartGuncellendi(id);
    });
  let ret = 0;

  const eylem = async (id: string, ne: Eylem, sozle: boolean) => {
    const k = kartlar.get(id)!;
    if (k.busy) return;
    const eski = k.state;
    const ikinci = k.ikinciAni !== null;
    const ilk = ne === "onayla" && eski.card.sinif === "ikiKez";
    if (eski.status !== (ne === "geriAl" ? "done" : "pending")) gunluk.push({ an: t, tur: "gecersiz", kim: id, ne: `${ne}, kart ${eski.status}` });
    gunluk.push({ an: t, tur: ne === "vazgec" ? "kapat" : ne === "geriAl" ? "geri" : ilk ? "ilk" : "yaz", kim: id, sozle, ikinci });
    k.busy = true;
    if (ne === "geriAl") k.state = { ...eski, status: "undoing" };
    else if (ne !== "vazgec" && !ilk) k.state = { ...eski, status: "running" };
    bildir(id);
    await bekle(r.ara(150, 900));
    k.busy = false;
    k.state = eski;
    const reddedildi = r.olasi(ret);
    if (reddedildi) k.state = { ...eski, message: "Kayıt bu arada değişmiş" };
    else if (ilk) k.ikinciAni = t;
    else {
      k.ikinciAni = null;
      k.state = { ...eski, status: ne === "vazgec" ? "cancelled" : ne === "geriAl" ? "undone" : "done", undoUntil: "2099-01-01T13:00:00.000Z" };
    }
    // Reddedilen Kesin yap'ın sorusu ekranda yeniden açılır
    bildir(id, (reddedildi ? ne === "kesinYap" : ilk) ? "ikinci" : null);
  };
  const kumanda = (id: string, sozle: boolean): Kumanda | null => {
    const k = kartlar.get(id);
    if (!k) return null;
    return {
      state: k.state,
      busy: k.busy,
      ikinci: k.state.status === "pending" && k.ikinciAni !== null,
      kesinHazir: k.ikinciAni !== null && !k.busy && t - k.ikinciAni >= OP_KESIN_BEKLE_MS,
      canUndo: k.state.status === "done" && k.state.card.undoable,
      onayla: () => eylem(id, "onayla", sozle),
      kesinYap: () => eylem(id, "kesinYap", sozle),
      geri: () => {
        k.ikinciAni = null;
        bildir(id);
      },
      vazgec: () => eylem(id, "vazgec", sozle),
      geriAl: () => eylem(id, "geriAl", sozle),
    };
  };
  const ekle = (card: OpCard) => void kartlar.set(card.id, { state: { card, status: "pending" }, busy: false, ikinciAni: null });

  let isYaniti: (arac: Is) => Promise<IslemYaniti> = async (arac) => ({ tur: "kart", kart: kart(arac) });
  let kopruYaniti: () => Promise<KopruYaniti> = async () => ({ kart: null, soru: null, metin: "Borcunuz ekranda", hata: null, temiz: true });
  const o = isOturumu({
    dil: "tr",
    simdi: () => t,
    bekle,
    subeAyni: () => true,
    subeAdi: () => "Marina",
    kartIste: (g) => isYaniti(g.arac as Is),
    kopru: () => kopruYaniti(),
    kartGoster: (card) => {
      ekle(card);
      gunluk.push({ an: t, tur: "soru", kim: card.id, ikinci: false });
      bildir(card.id);
    },
    uygula: async (card) => {
      const k = kartlar.get(card.id)!;
      k.busy = true;
      k.state = { card, status: "running" };
      bildir(card.id);
      await bekle(r.ara(150, 900));
      k.busy = false;
      k.state = { card, status: "done", undoUntil: "2099-01-01T13:00:00.000Z" };
      bildir(card.id);
      return k.state;
    },
    kumanda: (id) => kumanda(id, true),
    soruGoster: () => void gunluk.push({ an: t, tur: "soru", kim: ISIN, ikinci: false }),
    metinGoster: () => {},
    olcum: () => {},
  });

  return {
    o,
    sonra,
    bekle,
    ilerlet,
    gunluk,
    kart,
    kartlar,
    simdi: () => t,
    dokun: (id: string) => kumanda(id, false)!,
    /** Önceki görüşmeden ekranda duran kart: sorusu bu görüşmeden eskidir */
    eskiKart(tool: Is): string {
      const c = kart(tool);
      ekle(c);
      return c.id;
    },
    /** Görüşme sürerken fişten hazırlanan kart: sorusu çizilince görünür */
    belgeKarti(tool: Is) {
      const c = kart(tool);
      ekle(c);
      bildir(c.id, "ilk");
    },
    /** Ajanın aracı çağırması; duyulan cümle, içindeki kartın ya da işin sorusudur. "Yapılamadı, nedeni ekranda" sonuç bildirir, soru sormaz */
    arac(ad: string, girdi: unknown = {}): { soyle: string | null } {
      const c: { soyle: string | null } = { soyle: null };
      void o.araclar[ad](girdi).then((x) => {
        const y = JSON.parse(x) as { durum: string; soyle: string };
        c.soyle = y.soyle;
        const kim = /K\d+X/.exec(y.soyle)?.[0];
        if (/^Yapılamadı/.test(y.soyle)) return;
        if (/onay_bekliyor/.test(y.durum) && kim) gunluk.push({ an: t, tur: "soru", kim, ikinci: /^ikinci/.test(y.durum) });
        else if (/^(soru|eksik|ret|hata|yanit_ekranda)$/.test(y.durum)) gunluk.push({ an: t, tur: "soru", kim: ISIN, ikinci: false });
      });
      return c;
    },
    isiYanitla: (f: typeof isYaniti) => void (isYaniti = f),
    kopruyuYanitla: (f: typeof kopruYaniti) => void (kopruYaniti = f),
    /** Sunucunun eylemleri reddetme olasılığı */
    retOlasiligi: (x: number) => void (ret = x),
  };
}
