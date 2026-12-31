/**
 * Deponun üç boyutlu maketi (docs/MAGAZA-STOK.md › Depo görünümü): bölümler rafa, adetleri raftaki kolilere çevrilir; kamera,
 * çizim sırası ve etiketlerin yeri burada hesaplanır, src/components/magaza/depo-maketi.tsx yalnız çizer.
 *
 * Dünya: x sağa, y yukarı, z bakana doğru. Kamera odanın ortasına bakar, hep yukarıdadır. Raflar eş gözlü bir ızgaradadır: gözler
 * birbirinden düzlemlerle ayrıldığı için uzaktan yakına sıralama kesindir, derinlik tamponu gerekmez.
 *
 * Saf: DOM'a bağlı değil; sayılar bir haneye yuvarlanır (sunucuda ve tarayıcıda aynı yazı)
 */

export interface Nokta {
  x: number;
  y: number;
  z: number;
}
export interface Ekran {
  x: number;
  y: number;
}

export const RAF = { en: 1.7, derin: 0.84, boy: 1.86 } as const;
/** Gözler: rafın kendisi ve çevresindeki yol */
export const GOZ = { en: 2.2, derin: 2.15 } as const;
const PAY = 0.55;
export const DUVAR_BOYU = 2.35;
const KATLAR = [0.14, 0.76, 1.38] as const;
const KAT_KALINLIGI = 0.07;
const KOLI_SIRASI = 4;
/** Dolu rafın koli sayısı */
export const KOLI_EN_COK = KATLAR.length * KOLI_SIRASI;
/** Kalabalık depoda çizim sadeleşir ki telefonda da akıcı dönsün: `sade` her katın kolileri tek parça, `kaba` rafın kolileri tek yığın */
export type Ayrinti = "tam" | "sade" | "kaba";
export const ayrintiOf = (n: number): Ayrinti => (n <= 36 ? "tam" : n <= 80 ? "sade" : "kaba");

export const KAMERA = { don: -24, egim: 36, egimEnAz: 22, egimEnCok: 72, yakinEnAz: 1, yakinEnCok: 4 } as const;

export interface Bakis {
  /** Odanın çevresinde dönüş, derece */
  don: number;
  /** Yukarıdan bakış açısı, derece */
  egim: number;
  yakin: number;
}

export interface Yerlesim {
  sutun: number;
  satir: number;
  /** Odanın yarı ölçüleri */
  x: number;
  z: number;
  gozler: { x: number; z: number }[];
}

/**
 * `n` gözlü ızgara: sahnenin en/boy oranında rafların en büyük göründüğü sütun sayısı. İlk göz sol arkadadır, sıra soldan sağa ve
 * arkadan öne gider
 */
export function maketYerlesimi(n: number, oran: number): Yerlesim {
  const adet = Math.max(1, n);
  let sutun = 1;
  let enIyi = 0;
  for (let c = 1; c <= adet; c++) {
    const r = Math.ceil(adet / c);
    // Yarım açıdan bakışta odanın kapladığı en ve boy
    const [en, derin] = [c * GOZ.en + 2 * PAY, r * GOZ.derin + 2 * PAY];
    const olcek = Math.min(oran / (en * 0.87 + derin * 0.5), 1 / ((en * 0.5 + derin * 0.87) * 0.59 + DUVAR_BOYU * 0.81));
    if (olcek > enIyi * 1.0001) [enIyi, sutun] = [olcek, c];
  }
  const satir = Math.ceil(adet / sutun);
  const gozler = Array.from({ length: n }, (_, i) => ({
    x: ((i % sutun) - (sutun - 1) / 2) * GOZ.en,
    z: (Math.floor(i / sutun) - (satir - 1) / 2) * GOZ.derin,
  }));
  return { sutun, satir, x: (sutun * GOZ.en) / 2 + PAY, z: (satir * GOZ.derin) / 2 + PAY, gozler };
}

/** Bölümün raftaki koli sayısı: en dolu bölüm tam dolu raftır, malı olan bölümde en az bir koli durur */
export function koliSayisi(adet: number, enCok: number): number {
  if (!(adet > 0) || !(enCok > 0)) return 0;
  return Math.min(KOLI_EN_COK, Math.max(1, Math.round((adet / enCok) * KOLI_EN_COK)));
}

// ---------------------------------------------------------------- Kamera

export interface Kamera {
  yer: Nokta;
  yansit: (p: Nokta) => Ekran;
}

const r1 = (n: number) => Math.round(n * 10) / 10 + 0;
const rad = (d: number) => (d * Math.PI) / 180;

export const bakisiSinirla = (b: Bakis): Bakis => ({
  don: ((((b.don + 180) % 360) + 360) % 360) - 180,
  egim: Math.min(KAMERA.egimEnCok, Math.max(KAMERA.egimEnAz, b.egim)),
  yakin: Math.min(KAMERA.yakinEnCok, Math.max(KAMERA.yakinEnAz, b.yakin)),
});

/**
 * Odayı `en` × `boy` ekrana sığdıran kamera. Yakınlaşınca `odak` noktası (seçili raf) ortaya gelir; uzakta oda hep ortadadır
 */
export function maketKamerasi(b: Bakis, y: Pick<Yerlesim, "x" | "z">, ekran: { en: number; boy: number }, odak: Nokta | null = null): Kamera {
  const [a, e] = [rad(b.don), rad(b.egim)];
  const [sa, ca, se, ce] = [Math.sin(a), Math.cos(a), Math.sin(e), Math.cos(e)];
  const merkez = { x: 0, y: DUVAR_BOYU * 0.4, z: 0 };
  const uzak = 3.4 * Math.max(3.4, Math.hypot(y.x, y.z));
  const yer = { x: merkez.x + uzak * sa * ce, y: merkez.y + uzak * se, z: merkez.z + uzak * ca * ce };
  const ham = (p: Nokta): Ekran => {
    const [dx, dy, dz] = [p.x - yer.x, p.y - yer.y, p.z - yer.z];
    const ileri = -(dx * sa * ce + dy * se + dz * ca * ce);
    return { x: (dx * ca - dz * sa) / ileri, y: -(dy * ce - dx * sa * se - dz * ca * se) / ileri };
  };
  const koseler = [-y.x, y.x].flatMap((x) => [-y.z, y.z].flatMap((z) => [0, DUVAR_BOYU].map((h) => ham({ x, y: h, z }))));
  const [x0, x1] = [Math.min(...koseler.map((k) => k.x)), Math.max(...koseler.map((k) => k.x))];
  const [y0, y1] = [Math.min(...koseler.map((k) => k.y)), Math.max(...koseler.map((k) => k.y))];
  const pay = 14;
  const olcek = Math.min((ekran.en - 2 * pay) / (x1 - x0), (ekran.boy - 2 * pay) / (y1 - y0)) * b.yakin;
  const t = Math.min(1, (b.yakin - 1) / 0.5);
  const o = odak ? ham(odak) : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const [ox, oy] = [((x0 + x1) / 2) * (1 - t) + o.x * t, ((y0 + y1) / 2) * (1 - t) + o.y * t];
  return {
    yer,
    yansit: (p) => {
      const q = ham(p);
      return { x: r1(ekran.en / 2 + (q.x - ox) * olcek), y: r1(ekran.boy / 2 + (q.y - oy) * olcek) };
    },
  };
}

// ---------------------------------------------------------------- Parçalar

export type Yuz = "ust" | "on" | "yan";
export interface Parca {
  tur: "kat" | "koli";
  yuz: Yuz;
  d: string;
}
export interface Cizgi {
  d: string;
}

const yol = (k: Kamera, noktalar: readonly Nokta[]) =>
  `M${noktalar
    .map((p) => k.yansit(p))
    .map((q) => `${q.x} ${q.y}`)
    .join("L")}Z`;

export interface Kutu {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/** Kutunun kameraya bakan yüzleri; kamera hep yukarıda olduğu için alt yüz görünmez */
export function kutuYuzleri(k: Kamera, b: Kutu): { yuz: Yuz; d: string }[] {
  const out: { yuz: Yuz; d: string }[] = [];
  const x = k.yer.x > b.x1 ? b.x1 : k.yer.x < b.x0 ? b.x0 : null;
  const z = k.yer.z > b.z1 ? b.z1 : k.yer.z < b.z0 ? b.z0 : null;
  if (x !== null) out.push({ yuz: "yan", d: yol(k, [{ x, y: b.y0, z: b.z0 }, { x, y: b.y1, z: b.z0 }, { x, y: b.y1, z: b.z1 }, { x, y: b.y0, z: b.z1 }]) });
  if (z !== null) out.push({ yuz: "on", d: yol(k, [{ x: b.x0, y: b.y0, z }, { x: b.x1, y: b.y0, z }, { x: b.x1, y: b.y1, z }, { x: b.x0, y: b.y1, z }]) });
  if (k.yer.y > b.y1) out.push({ yuz: "ust", d: yol(k, [{ x: b.x0, y: b.y1, z: b.z0 }, { x: b.x1, y: b.y1, z: b.z0 }, { x: b.x1, y: b.y1, z: b.z1 }, { x: b.x0, y: b.y1, z: b.z1 }]) });
  return out;
}

/** Uzaktan yakına çizim sırası: gözler düzlemlerle ayrıldığından önce sıralar, sonra sıranın içi */
export function cizimSirasi(gozler: readonly { x: number; z: number }[], kamera: Nokta): number[] {
  const uz = (i: number) => [Math.abs(gozler[i].z - kamera.z), Math.abs(gozler[i].x - kamera.x)] as const;
  return gozler.map((_, i) => i).sort((a, b) => {
    const [p, q] = [uz(a), uz(b)];
    return q[0] - p[0] || q[1] - p[1] || a - b;
  });
}

/** Rafın her kolisi biraz başka boydadır; bölümün kimliğinden gelir, her açılışta aynıdır */
const koliBoyu = (tohum: number, i: number) => 0.36 + (((tohum * 31 + i * 17) % 7) / 7) * 0.14;

const kare = (g: { x: number; z: number }, en: number, derin: number, y: number): Nokta[] => [
  { x: g.x - en / 2, y, z: g.z - derin / 2 },
  { x: g.x + en / 2, y, z: g.z - derin / 2 },
  { x: g.x + en / 2, y, z: g.z + derin / 2 },
  { x: g.x - en / 2, y, z: g.z + derin / 2 },
];

/** Yerdeki göz çizgisi */
export const gozCizgisi = (k: Kamera, g: { x: number; z: number }): string => yol(k, kare(g, RAF.en + 0.22, RAF.derin + 0.26, 0.01));

export interface RafCizimi {
  arkaDirek: string;
  parcalar: Parca[];
  onDirek: string;
}

/**
 * Raf: arka direkler, alttan üste katlar ve kolileri, ön direkler; bu sırayla çizilir. Direk, içindekilerden ayrıldığı iki düzlemden
 * birinin kamera tarafındaysa öndedir
 */
export function rafCizimi(k: Kamera, g: { x: number; z: number }, koli: number, tohum: number, ayrinti: Ayrinti): RafCizimi {
  const [hx, hz] = [RAF.en / 2, RAF.derin / 2];
  const direk = { arka: "", on: "" };
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const [x, z] = [g.x + sx * hx, g.z + sz * hz];
      const onde = (k.yer.x - x) * sx > 0 || (k.yer.z - z) * sz > 0;
      const [alt, ust] = [k.yansit({ x, y: 0, z }), k.yansit({ x, y: RAF.boy, z })];
      direk[onde ? "on" : "arka"] += `M${alt.x} ${alt.y}L${ust.x} ${ust.y}`;
    }
  const parcalar: Parca[] = [];
  const ic = RAF.en - 0.16;
  const goz = ic / KOLI_SIRASI;
  if (ayrinti === "kaba") {
    const ust = koli ? 0.2 + (koli / KOLI_EN_COK) * (RAF.boy - 0.3) : KATLAR[0];
    const tur = koli ? "koli" : "kat";
    for (const f of kutuYuzleri(k, { x0: g.x - ic / 2, x1: g.x + ic / 2, y0: 0.02, y1: ust, z0: g.z - hz + 0.06, z1: g.z + hz - 0.06 })) parcalar.push({ tur, ...f });
    return { arkaDirek: direk.arka, parcalar, onDirek: direk.on };
  }
  KATLAR.forEach((y, kat) => {
    for (const f of kutuYuzleri(k, { x0: g.x - hx + 0.03, x1: g.x + hx - 0.03, y0: y - KAT_KALINLIGI, y1: y, z0: g.z - hz + 0.03, z1: g.z + hz - 0.03 })) parcalar.push({ tur: "kat", ...f });
    const burada = Math.min(KOLI_SIRASI, Math.max(0, koli - kat * KOLI_SIRASI));
    if (!burada) return;
    const x0 = g.x - ic / 2;
    const kutular: Kutu[] = ayrinti === "sade"
      ? [{ x0: x0 + 0.03, x1: x0 + burada * goz - 0.03, y0: y, y1: y + 0.44, z0: g.z - hz + 0.1, z1: g.z + hz - 0.1 }]
      : Array.from({ length: burada }, (_, i) => ({ x0: x0 + i * goz + 0.025, x1: x0 + (i + 1) * goz - 0.025, y0: y, y1: y + koliBoyu(tohum, kat * KOLI_SIRASI + i), z0: g.z - hz + 0.1, z1: g.z + hz - 0.1 }));
    kutular.sort((a, b) => Math.abs((b.x0 + b.x1) / 2 - k.yer.x) - Math.abs((a.x0 + a.x1) / 2 - k.yer.x));
    for (const b of kutular) for (const f of kutuYuzleri(k, b)) parcalar.push({ tur: "koli", ...f });
  });
  return { arkaDirek: direk.arka, parcalar, onDirek: direk.on };
}

/** Yerde duran palet (bölümü olmayan mal): tahtası ve üstündeki koliler */
export function paletCizimi(k: Kamera, g: { x: number; z: number }, koli: number): Parca[] {
  const [en, derin] = [1.3, 1];
  const parcalar: Parca[] = kutuYuzleri(k, { x0: g.x - en / 2, x1: g.x + en / 2, y0: 0.02, y1: 0.16, z0: g.z - derin / 2, z1: g.z + derin / 2 }).map((f) => ({ tur: "kat", ...f }));
  // Dört ayaklı dizim: alt kat dolmadan üst kata çıkılmaz
  const kolon = [0, 1, 2, 3].map((i) => ({ x: g.x + (i % 2 ? 0.31 : -0.31), z: g.z + (i > 1 ? 0.24 : -0.24) }));
  const sira = cizimSirasi(kolon, k.yer);
  for (let kat = 0; kat * 4 < koli; kat++)
    for (const i of sira) {
      if (kat * 4 + i >= koli) continue;
      const c = kolon[i];
      for (const f of kutuYuzleri(k, { x0: c.x - 0.29, x1: c.x + 0.29, y0: 0.16 + kat * 0.4, y1: 0.54 + kat * 0.4, z0: c.z - 0.22, z1: c.z + 0.22 })) parcalar.push({ tur: "koli", ...f });
    }
  return parcalar;
}

/** Kameraya arkasını dönmeyen duvarlar: raflar hep önlerinde kalır */
export function odaCizimi(k: Kamera, y: Pick<Yerlesim, "x" | "z">): { zemin: string; kalinlik: string[]; duvarlar: { d: string; yuz: "on" | "yan" }[] } {
  const zemin = yol(k, kare({ x: 0, z: 0 }, 2 * y.x, 2 * y.z, 0));
  const kalinlik = kutuYuzleri(k, { x0: -y.x, x1: y.x, y0: -0.16, y1: 0, z0: -y.z, z1: y.z })
    .filter((f) => f.yuz !== "ust")
    .map((f) => f.d);
  const duvarlar: { d: string; yuz: "on" | "yan" }[] = [];
  const dik = (a: Nokta, b: Nokta) => yol(k, [a, { ...a, y: DUVAR_BOYU }, { ...b, y: DUVAR_BOYU }, b]);
  for (const s of [-1, 1]) {
    if ((k.yer.z - s * y.z) * s < 0) duvarlar.push({ yuz: "on", d: dik({ x: -y.x, y: 0, z: s * y.z }, { x: y.x, y: 0, z: s * y.z }) });
    if ((k.yer.x - s * y.x) * s < 0) duvarlar.push({ yuz: "yan", d: dik({ x: s * y.x, y: 0, z: -y.z }, { x: s * y.x, y: 0, z: y.z }) });
  }
  return { zemin, kalinlik, duvarlar };
}

/** Gözün dokunma alanı: rafın ekrandaki dış çizgisi */
export function dokunmaAlani(k: Kamera, g: { x: number; z: number }): string {
  const p = [0, RAF.boy].flatMap((y) => kare(g, RAF.en + 0.1, RAF.derin + 0.1, y)).map((n) => k.yansit(n));
  return `M${disCizgi(p)
    .map((q) => `${q.x} ${q.y}`)
    .join("L")}Z`;
}

/** Noktaların dışbükey çevresi (Andrew) */
export function disCizgi(p: readonly Ekran[]): Ekran[] {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  const sag = (o: Ekran, a: Ekran, b: Ekran) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x) <= 0;
  const yari = (l: readonly Ekran[]) => {
    const h: Ekran[] = [];
    for (const q of l) {
      while (h.length > 1 && sag(h[h.length - 2], h[h.length - 1], q)) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...yari(s), ...yari(s.reverse())];
}

// ---------------------------------------------------------------- Etiketler

export interface EtiketYeri {
  sira: number;
  /** Etiketin ortası ve direğinin dibi */
  x: number;
  y: number;
  en: number;
  yazi: string;
}

export const ETIKET_BOYU = 22;
/** 12 px yazıda harfin eni; geniş harfli ad kutusundan taşmaz */
const harfEni = (h: string) => (/[MWmw@%]/.test(h) ? 10.5 : /\p{Lu}/u.test(h) ? 8.2 : 6.8);
/** Bu kadar rafa dek yer bulamayan ad yukarı kaldırılır, rafına ipiyle bağlı kalır; kalabalıkta yazılmaz (yakınlaşınca çıkar) */
const ETIKET_KALDIRILAN = 16;

/** Etikette görünen ad: uzunu kısalır, tamamı seçilince ve ekran okuyucuda durur */
export function etiketYazisi(ad: string, enCok = 16): string {
  const h = [...ad];
  return h.length <= enCok ? ad : `${h.slice(0, enCok - 1).join("").trimEnd()}…`;
}

/**
 * Üst üste binmeyen etiketler: önce seçili, sonra öndeki raflar. Yer kalmayan etiket yazılmaz, yakınlaşınca görünür. Etiket
 * sahnenin kenarından taşmaz
 */
export function etiketYerleri(adaylar: readonly { sira: number; ad: string; tepe: Ekran }[], oncelik: readonly number[], ekran: { en: number; boy: number }): EtiketYeri[] {
  const out: EtiketYeri[] = [];
  const by = new Map(adaylar.map((a) => [a.sira, a]));
  const yaz = (sira: number, kat: number): boolean => {
    const a = by.get(sira);
    if (!a || a.tepe.x < 0 || a.tepe.x > ekran.en || a.tepe.y < 0 || a.tepe.y > ekran.boy + ETIKET_BOYU) return true;
    const yazi = etiketYazisi(a.ad);
    const en = r1([...yazi].reduce((n, h) => n + harfEni(h), 16));
    const x = r1(Math.min(ekran.en - en / 2 - 2, Math.max(en / 2 + 2, a.tepe.x)));
    const y = r1(Math.max(ETIKET_BOYU / 2 + 2, a.tepe.y - ETIKET_BOYU / 2) - kat * (ETIKET_BOYU + 3));
    if (y < ETIKET_BOYU / 2 + 2 || out.some((o) => Math.abs(o.x - x) < (o.en + en) / 2 + 3 && Math.abs(o.y - y) < ETIKET_BOYU + 2)) return false;
    out.push({ sira, x, y, en, yazi });
    return true;
  };
  let kalan = [...oncelik];
  for (let kat = 0; kat <= (adaylar.length <= ETIKET_KALDIRILAN ? 3 : 0); kat++) kalan = kalan.filter((sira) => !yaz(sira, kat));
  return out;
}

// ---------------------------------------------------------------- Klavye

export type Yon = "sol" | "sag" | "yukari" | "asagi";

/** Ok tuşu: ekranda o yöndeki en yakın raf (maket dönmüş olsa da); yoksa aynı raf */
export function komsuRaf(merkezler: readonly Ekran[], simdi: number, yon: Yon): number {
  const o = merkezler[simdi];
  if (!o) return merkezler.length ? 0 : -1;
  let [enIyi, puan] = [simdi, Infinity];
  merkezler.forEach((m, i) => {
    const [dx, dy] = [m.x - o.x, m.y - o.y];
    const [ileri, yana] = yon === "sol" ? [-dx, dy] : yon === "sag" ? [dx, dy] : yon === "yukari" ? [-dy, dx] : [dy, dx];
    if (i === simdi || ileri <= 0.5) return;
    const p = ileri + 2.2 * Math.abs(yana);
    if (p < puan) [enIyi, puan] = [i, p];
  });
  return enIyi;
}
