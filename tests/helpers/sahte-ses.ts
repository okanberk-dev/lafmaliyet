// Sahte ses görüşmesi: iş oturumunun (src/lib/asistan-ses/is-oturumu.ts) olay sırası testleri için. Saat elle ilerler; panelin ucu, kartın
// kancası ve ajanın dökümleri buradan verilir. Kartın davranışı kart-onay.ts'inki gibidir: iki kez sorulan işte ilk onay yazmaz,
// Kesin yap iki saniye kapalı durur, yazan çağrı sayılır.

import { isOturumu, type IslemYaniti, type IsOrtami, type KartIstegi, type KopruYaniti } from "../../src/lib/asistan-ses/is-oturumu";
import { OP_KESIN_BEKLE_MS, type OpCard, type OpCardState } from "../../src/lib/assistant/ops";
import type { Question } from "../../src/lib/assistant/question";

export const AG_MS = 300;

let sira = 0;
export const sesKarti = (tool: string, over: Partial<OpCard> = {}): OpCard => ({
  id: `kart-${++sira}`,
  tool,
  title: `${tool} 4.500,00 ₺`,
  subject: "Latte",
  branch: "Marina",
  day: "",
  lines: [],
  effects: [],
  undo: "",
  undoable: true,
  warnings: [],
  note: null,
  expiresAt: "2027-01-01T12:00:00.000Z",
  sinif: "hemen",
  ...over,
});

export function sahteSes(over: Partial<IsOrtami> = {}) {
  let t = 1_000_000;
  let uyuyan: { an: number; coz: () => void }[] = [];
  const bekle = (ms: number) => new Promise<void>((coz) => uyuyan.push({ an: t + ms, coz }));
  const bosalt = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  /** Saati ilerletir; arada uyananlar sırayla çalışır */
  const ilerlet = async (ms: number) => {
    const son = t + ms;
    await bosalt();
    while (t < son) {
      t = Math.min(son, t + 50);
      const uyanan = uyuyan.filter((u) => u.an <= t);
      uyuyan = uyuyan.filter((u) => u.an > t);
      for (const u of uyanan) u.coz();
      await bosalt();
    }
  };

  const kartlar = new Map<string, { state: OpCardState; busy: boolean; ikinciAni: number | null }>();
  /** Yazan çağrılar: kendiliğinden uygulama, son onay ve geri alma */
  const yazilan: string[] = [];
  const istekler: KartIstegi[] = [];
  const kopruler: { soz: string; temiz: boolean }[] = [];
  const ekranda: string[] = [];
  const sorular: Question[] = [];
  const olcumler: { ms: number; hata: boolean }[] = [];
  let ayni = true;
  let yanit: (g: KartIstegi) => IslemYaniti | Promise<IslemYaniti> = (g) => ({ tur: "kart", kart: sesKarti(g.arac) });
  let kopruYaniti: () => KopruYaniti = () => ({ kart: null, soru: null, metin: "Borcunuz 4.500 ₺", hata: null, temiz: false });

  const guncelle = (id: string, state: OpCardState) => {
    kartlar.get(id)!.state = state;
    o.kartGuncellendi(id);
  };
  /** Sunucunun reddedeceği çağrılar ve yanıtın süresi */
  const reddet = new Set<"onay" | "kesin" | "geri" | "vazgec">();
  /** Geri almanın yanıtı gelmez: kart "yapıldı" kalır, sonucu okunmamıştır */
  let geriYanitsiz = false;
  let agMs = AG_MS;
  /** `suren`: yazan çağrı sürerken kartın durumu. Ret kartı eski hâline döndürür */
  const cagir = async (id: string, is: () => void, suren?: "running" | "undoing", ret?: "onay" | "kesin" | "geri" | "vazgec") => {
    const k = kartlar.get(id)!;
    const eski = k.state;
    k.busy = true;
    if (suren) k.state = { ...eski, status: suren };
    o.kartGuncellendi(id);
    await bekle(agMs);
    k.busy = false;
    k.state = eski;
    if (ret === "geri" && geriYanitsiz) k.state = { ...eski, recheck: true };
    else if (ret && reddet.has(ret)) k.state = { ...eski, message: "Kayıt bu arada değişmiş" };
    else is();
    o.kartGuncellendi(id);
  };

  const ortam: IsOrtami = {
    dil: "tr",
    simdi: () => t,
    bekle,
    subeAyni: () => ayni,
    subeAdi: () => "Marina",
    kartIste: async (g) => {
      istekler.push(g);
      await bekle(AG_MS);
      return yanit(g);
    },
    kopru: async (g) => {
      kopruler.push(g);
      await bekle(2_000);
      return kopruYaniti();
    },
    kartGoster: (kart) => void kartlar.set(kart.id, { state: { card: kart, status: "pending" }, busy: false, ikinciAni: null }),
    uygula: async (kart) => {
      await cagir(
        kart.id,
        () => {
          yazilan.push(`hemen:${kart.tool}`);
          kartlar.get(kart.id)!.state = { card: kart, status: "done", undoUntil: "2027-01-01T13:00:00.000Z" };
        },
        "running",
      );
      return kartlar.get(kart.id)!.state;
    },
    kumanda: (id) => {
      const k = kartlar.get(id);
      if (!k) return null;
      const { card } = k.state;
      return {
        state: k.state,
        busy: k.busy,
        ikinci: k.state.status === "pending" && k.ikinciAni !== null,
        kesinHazir: k.ikinciAni !== null && t - k.ikinciAni >= OP_KESIN_BEKLE_MS,
        canUndo: k.state.status === "done" && card.undoable,
        onayla: () =>
          cagir(
            id,
            () => {
              if (card.sinif === "ikiKez") k.ikinciAni = t;
              else {
                yazilan.push(`onay:${card.tool}`);
                k.state = { ...k.state, status: "done", undoUntil: "2027-01-01T13:00:00.000Z" };
              }
            },
            card.sinif === "ikiKez" ? undefined : "running",
            "onay",
          ),
        kesinYap: () =>
          cagir(
            id,
            () => {
              yazilan.push(`kesin:${card.tool}`);
              k.ikinciAni = null;
              k.state = { ...k.state, status: "done", undoUntil: "2027-01-01T13:00:00.000Z" };
            },
            "running",
            "kesin",
          ),
        geri: () => {
          k.ikinciAni = null;
          o.kartGuncellendi(id);
        },
        vazgec: () =>
          cagir(
            id,
            () => {
              k.ikinciAni = null;
              k.state = { ...k.state, status: "cancelled" };
            },
            undefined,
            "vazgec",
          ),
        geriAl: () =>
          cagir(
            id,
            () => {
              yazilan.push(`geri:${card.tool}`);
              k.state = { ...k.state, status: "undone" };
            },
            "undoing",
            "geri",
          ),
      };
    },
    soruGoster: (q) => {
      sorular.push(q);
      ekranda.push(`soru:${q.text}`);
    },
    metinGoster: (metin) => void ekranda.push(metin),
    olcum: (x) => void olcumler.push(x),
    ...over,
  };
  const o = isOturumu(ortam);

  /** Ajanın aracı çağırması; yanıtı gelince `son` dolar */
  const arac = (ad: string, girdi: unknown = {}) => {
    const c: { yanit: { durum: string; soyle: string } | null } = { yanit: null };
    void o.araclar[ad](girdi).then((x) => (c.yanit = JSON.parse(x)));
    return c;
  };
  /** Bas, söyle, bırak; döküm bırakınca `gec` ms sonra gelir */
  const soyle = async (metin: string, { sure = 1_000, gec = 400 } = {}) => {
    o.bas();
    await ilerlet(sure);
    o.birak();
    await ilerlet(gec);
    o.dokum(metin);
  };

  return {
    o,
    ilerlet,
    arac,
    soyle,
    yazilan,
    istekler,
    kopruler,
    ekranda,
    sorular,
    olcumler,
    kart: (i = -1) => [...kartlar.values()].at(i)?.state ?? null,
    kumanda: (i = -1) => ortam.kumanda([...kartlar.keys()].at(i)!)!,
    kartSayisi: () => kartlar.size,
    halOf: (id: string) => kartlar.get(id)?.state ?? null,
    kumandasi: (id: string) => ortam.kumanda(id)!,
    /** Bu görüşmenin açmadığı kart. `yeni`: görüşme sürerken ekrana geldi (belge); değilse önceki görüşmeden duruyordu */
    yabanciKart(card: OpCard, yeni = true): string {
      kartlar.set(card.id, { state: { card, status: "pending" }, busy: false, ikinciAni: null });
      if (yeni) o.kartGuncellendi(card.id);
      return card.id;
    },
    guncelle,
    subeyiDegistir(x: boolean) {
      ayni = x;
      o.subeDegisti();
    },
    yanitla: (f: typeof yanit) => void (yanit = f),
    reddet,
    geriYanitsiz: (x: boolean) => void (geriYanitsiz = x),
    /** Kartın çağrıları bundan sonra bu kadar sürer */
    yavasla: (ms: number) => void (agMs = ms),
    kopruyuYanitla: (f: typeof kopruYaniti) => void (kopruYaniti = f),
    simdi: () => t,
  };
}
