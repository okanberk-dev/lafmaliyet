// Sürekli stok defteri: transfer değerleme farkı, saf çekirdek (src/lib/stok-defteri/muhur.ts pinTransferOuts ve sealLedger
// `transferPins`; tasarım docs/planlar/surekli-stok.md §9.3, §18 dördüncü ön koşul).
//
// Kanıtlananlar:
// - Sabitleme: alıcının saklı girişi olan transfer çıkışı o değere sabitlenir, FIFO değeriyle farkı aynı gün, `transfer_cikis`
//   türünde, miktarsız, `transfer-farki:` kaynaklı ayrı satırdır; yürüyüş (beklenen, kapanış, sayım farkı) ve türlerin toplamı
//   değişmez; özette satır ve toplam `transferDiff`, sürüm 2. Yuvarlama düzeyindeki farka ve miktarı tutmayan eşe satır yazılmaz.
// - Rastgele (tohumlu) tarama: iki şube, iki yönde transfer, alıcı önce mühürlenir (gönderenin yürüyüşü o anki bilgisiyle ve
//   HER ZAMAN alıcının kesimiyle okunur, kesim seçimi yok; gönderenin kendi gelen transferi tahmini; sonradan gönderenin dönemine
//   geç giriş, düzeltme ve satış girer; gönderenin dönemi aynı ay ya da bir ay uzun), sonra gönderen. Her senaryoda: iki mühür
//   sırasında da her transferin saklı çıkışı + saklı girişi = 0, beklenen değer bağımsız yoldan (alıcının saklı girişi, alıcının
//   mühründe okuduğu gönderen yürüyüşünden; gönderen önce mühürlendiyse saklı çıkışı kendi FIFO yürüyüşünden); sabitleme
//   girdisi alıcının kendi mühür çıktısının saklı satırlarından, sunucudaki gibi (loadSealedTransferIns); saklı çıkış + fark
//   satırı = gönderenin FIFO değeri; iki şubenin özdeşlikleri (açılış + Σ türler = beklenen, beklenen + fark = kapanış, saklanan
//   satırların türe göre toplamı = özet, saklanan sayım farkı = özetteki fark, fark satırları = `transferDiff`); gönderenin
//   yürüyüşü sabitlemesiz mühürle aynı.
// - Uyarı: miktarı tutmayan eş `unpinnedTransferPeers`'ta görünür; fark satırının okunur adı (`moveSourceText`).
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur-transfer-farki.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import type { StockLine, StockSheet } from "../src/lib/calc/engine";
import type { StockLayer } from "../src/lib/calc/fifo";
import type { Ingredient } from "../src/lib/calc/types";
import {
  isTransferDiffRef,
  moveSourceText,
  onHand,
  openingFromSheet,
  pinTransferOuts,
  sealLedger,
  transferDiffRef,
  unpinnedTransferPeers,
  type LedgerMove,
  type LedgerMoveInput,
  type LedgerOpening,
  type LedgerSeal,
  type SealMoveRow,
  type TransferPins,
} from "../src/lib/stok-defteri";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const COFFEE = { id: 1, name: "Espresso çekirdeği", unit: "gr", countUnit: "KG", priceSource: "manual" } as unknown as Ingredient;

const layer = (qty: number, unitCost: number): StockLayer => ({ qty, unitCost, invoiceId: null, date: null, fallback: false });

/** Tek malzemeli sayım tablosu: miktar KG, katmanlar en yeniden eskiye (Stok sayımı'nın verdiği sıra) */
function sheet(month: string, kg: number | null, layers: StockLayer[], fallbackUnit: number): StockSheet {
  const amount = layers.reduce((s, l) => s + l.qty * l.unitCost, 0);
  const line: StockLine = {
    ingredient: COFFEE,
    qty: kg,
    factor: 1000,
    countUnit: "KG",
    unitPrice: 0,
    amount,
    amountVatIncl: amount,
    archived: false,
    passiveInUse: false,
    unitChanged: false,
    valuation: "fifo",
    layers,
    uncoveredQty: 0,
    pool: [],
    fallbackUnit,
  };
  return { month, valuation: "fifo", fifoCovered: 0, groups: [{ name: "Hepsi", lines: [line], total: amount, totalVatIncl: amount }], extras: [], extrasTotal: 0, total: amount, totalVatIncl: amount, hasData: true };
}

/** Saklanan satırlar ve özet kendi içinde tutar (iki mühürde de; DB testlerinin assertIdentities'iyle aynı, artı transferDiff) */
function assertIdentities(seal: LedgerSeal, label: string) {
  assert.equal(seal.summary.version, 2, `${label}: özet sürümü`);
  for (const l of seal.summary.lines) {
    const rows = seal.moves.filter((m) => m.ingredientId === l.ingredientId);
    const byKind = new Map<string, { qty: number; value: number }>();
    for (const r of rows) {
      const k = byKind.get(r.kind) ?? { qty: 0, value: 0 };
      k.qty += r.qty;
      k.value += r.value;
      byKind.set(r.kind, k);
    }
    const kinds = Object.values(l.kinds);
    for (const f of ["qty", "value"] as const) {
      const tol = 1e-7;
      close(l.opening[f] + kinds.reduce((a, k) => a + (k?.[f] ?? 0), 0), l.expected[f], `${label}: açılış + türler = beklenen (${f})`, tol);
      close(l.expected[f] + (l.diff?.[f] ?? 0), l.closing[f], `${label}: beklenen + fark = kapanış (${f})`, tol);
      close(byKind.get("baslangic")?.[f] ?? 0, l.opening[f], `${label}: başlangıç satırları = açılış (${f})`, tol);
      for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
        if (kind === "baslangic" || kind === "sayim_farki") continue;
        close(byKind.get(kind)?.[f] ?? 0, l.kinds[kind as keyof typeof l.kinds]?.[f] ?? 0, `${label}: ${kind} satırları = özet (${f})`, tol);
      }
      close(byKind.get("sayim_farki")?.[f] ?? 0, l.diff?.[f] ?? 0, `${label}: saklanan sayım farkı = özetteki fark (${f})`, tol);
    }
    const diffRows = rows.filter((r) => isTransferDiffRef(r.ref));
    assert.ok(diffRows.every((r) => r.kind === "transfer_cikis" && r.qty === 0), `${label}: fark satırı transfer_cikis türünde, miktarsız`);
    close(
      diffRows.reduce((a, r) => a + r.value, 0),
      l.transferDiff ?? 0,
      `${label}: fark satırları = transferDiff`,
      1e-7,
    );
  }
  close(seal.summary.totals.transferDiff ?? 0, seal.summary.lines.reduce((a, l) => a + (l.transferDiff ?? 0), 0), `${label}: toplam transferDiff`, 1e-7);
}

/** Türlerin toplamları aynı (sabitlenen çıkış + fark satırı = FIFO değeri; toplama sırası yüzünden yuvarlama düzeyinde) */
function sameKinds(a: LedgerSeal["summary"]["lines"][number]["kinds"], b: typeof a, label: string) {
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), `${label}: türler`);
  for (const k of Object.keys(a) as (keyof typeof a)[]) {
    close(a[k]!.qty, b[k]!.qty, `${label}: ${k} miktarı sabitlemeyle aynı`);
    close(a[k]!.value, b[k]!.value, `${label}: ${k} değeri sabitlemeyle aynı`, 1e-9);
  }
}

// ---------------------------------------------------------------- pinTransferOuts

const out = (ref: string, qty: number, value: number, date = "2026-12-05"): LedgerMove => ({ date, kind: "transfer_cikis", qty, value, shortQty: 0, ref });

test("sabitleme: çıkış alıcının donmuş girişine, fark aynı gün ayrı miktarsız satır; toplam FIFO değeri; girdi değişmez", () => {
  const moves = [out("giris:7", -800, -680), out("giris:8", -100, -40), { ...out("gun-sonu:x", -50, -20), kind: "satis" as const }];
  const json = JSON.stringify(moves);
  const pins: TransferPins = new Map([
    ["giris:7", { qty: 800, value: 320 }],
    ["giris:9", { qty: 5, value: 1 }],
  ]);
  const r = pinTransferOuts(moves, pins);
  assert.equal(JSON.stringify(moves), json, "girdi değişmedi");
  assert.deepEqual(
    r.map((m) => [m.kind, m.ref, m.qty, m.value]),
    [
      ["transfer_cikis", "giris:7", -800, -320],
      ["transfer_cikis", transferDiffRef("giris:7"), 0, -360],
      ["transfer_cikis", "giris:8", -100, -40],
      ["satis", "gun-sonu:x", -50, -20],
    ],
  );
  assert.equal(transferDiffRef("giris:7"), "transfer-farki:giris:7");
  assert.equal(isTransferDiffRef("transfer-farki:giris:7"), true);
  assert.equal(isTransferDiffRef("giris:7"), false);
  assert.equal(isTransferDiffRef(null), false);
  // Alıcının girişi daha büyükse fark artı (gönderenin FIFO değeri küçük)
  const up = pinTransferOuts([out("giris:7", -800, -320)], new Map([["giris:7", { qty: 800, value: 680 }]]));
  assert.deepEqual(
    up.map((m) => m.value),
    [-680, 360],
  );
});

test("sabitleme: yuvarlama düzeyindeki farka ve miktarı tutmayan eşe satır yazılmaz; sabitlenecek yoksa aynen", () => {
  const moves = [out("giris:7", -800, -680)];
  assert.deepEqual(pinTransferOuts(moves, new Map([["giris:7", { qty: 800, value: 680 + 1e-10 }]])), moves, "yuvarlama");
  assert.deepEqual(pinTransferOuts(moves, new Map([["giris:7", { qty: 700, value: 300 }]])), moves, "miktar tutmuyor");
  assert.deepEqual(pinTransferOuts(moves, new Map()), moves, "sabitleme yok");
  // Transfer çıkışı olmayan aynı kaynaklı hareket sabitlenmez
  const sale = [{ ...out("giris:7", -800, -680), kind: "satis" as const }];
  assert.deepEqual(pinTransferOuts(sale, new Map([["giris:7", { qty: 800, value: 320 }]])), sale);
});

test("uyarı: miktarı alıcının saklı girişini tutmayan saklı çıkış unpinnedTransferPeers'ta; tutan, sabitlenmeyen yuvarlama ve saklanmayan çıkış yok", () => {
  const row = (ref: string, qty: number, value: number, kind: SealMoveRow["kind"] = "transfer_cikis"): SealMoveRow => ({ ingredientId: 1, date: "2026-12-05", kind, qty, value, ref });
  const rows = [row("giris:7", -800, -320), row(transferDiffRef("giris:7"), 0, -360), row("giris:8", -100, -40), row("giris:9", -50, -20, "satis")];
  const pins: TransferPins = new Map([
    ["giris:7", { qty: 800, value: 320 }],
    ["giris:8", { qty: 70, value: 30 }],
    ["giris:9", { qty: 50, value: 20 }],
    // Gönderende saklanmayan çıkış (malzeme izlenmiyor ya da yeniden sayılmalı): beklenen istisna, uyarı yok
    ["giris:10", { qty: 10, value: 4 }],
  ]);
  assert.deepEqual(unpinnedTransferPeers(rows, pins), [{ ref: "giris:8", outQty: -100, pinQty: 70 }]);
  assert.deepEqual(unpinnedTransferPeers(rows, new Map()), []);
  // Uyarının konusu pinTransferOuts'un atladığıyla aynı: giris:8 sabitlenmedi, FIFO değeriyle kaldı
  assert.deepEqual(
    pinTransferOuts([out("giris:8", -100, -40)], pins).map((m) => m.value),
    [-40],
  );
});

test("fark satırının okunur adı: Transfer değerleme farkı (bugün gösteren ekran yok)", () => {
  assert.equal(moveSourceText(transferDiffRef("giris:12")), "Transfer değerleme farkı");
  assert.equal(moveSourceText("giris:12"), "Mal girişi / düzeltme #12", "çıkan satırın kendisi aynen");
});

test("mühür sabitlemeyle: yürüyüş, beklenen, kapanış, türler ve sayım farkı aynı; saklı çıkış = alıcının girişi; özet sürüm 2 ve transferDiff", () => {
  const opening = openingFromSheet(sheet("2026-11", 0.2, [layer(200, 0.4)], 0.4));
  const moves = new Map<number, LedgerMoveInput[]>([
    [
      COFFEE.id,
      [
        { date: "2026-12-02", kind: "transfer_giris", qty: 1000, unitCost: 1, ref: "giris:2" },
        { date: "2026-12-05", kind: "transfer_cikis", qty: -800, ref: "giris:3" },
      ],
    ],
  ]);
  const closing = sheet("2026-12", 0.35, [layer(350, 1)], 1);
  const plain = sealLedger({ opening, moves, closing });
  const pinned = sealLedger({ opening, moves, closing, transferPins: new Map([["giris:3", { qty: 800, value: 320 }]]) });
  const [p, q] = [plain.summary.lines[0], pinned.summary.lines[0]];
  for (const k of ["expected", "closing", "diff", "next", "opening"] as const) assert.deepEqual(q[k], p[k], `${k} aynı`);
  sameKinds(q.kinds, p.kinds, "sabitleme");
  assert.equal(p.transferDiff, 0, "sabitlemesiz fark yok");
  close(q.transferDiff!, -360, "transfer değerleme farkı");
  close(pinned.summary.totals.transferDiff!, -360, "toplam");
  assert.deepEqual(pinned.nextOpening, plain.nextOpening, "yeni açılış aynı");
  const row = (seal: LedgerSeal, ref: string) => seal.moves.find((m) => m.ref === ref)!;
  close(row(pinned, "giris:3").value, -320, "saklı çıkış alıcının donmuş girişine sabit");
  close(row(pinned, transferDiffRef("giris:3")).value, -360, "fark satırı");
  close(row(plain, "giris:3").value, -680, "sabitlemesiz saklı çıkış FIFO değeri");
  assert.equal(
    plain.moves.some((m) => isTransferDiffRef(m.ref)),
    false,
  );
  assertIdentities(plain, "sabitlemesiz");
  assertIdentities(pinned, "sabitlemeli");
  assert.deepEqual(JSON.parse(JSON.stringify(pinned.summary)), pinned.summary, "jsonb gidiş-dönüşü");
});

// ---------------------------------------------------------------- Rastgele tarama

/** Tohumlu sözde rastgele (mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ev {
  move: LedgerMoveInput;
  /** İlk mühürden SONRA girildi (geç fatura, geç mal girişi, geç düzeltme, geç gün sonu) */
  late: boolean;
}

interface Branch {
  opening: LedgerOpening;
  /** Transfer dışı hareketler */
  events: Ev[];
  /** Kapanış ayı (alıcı Aralık; gönderen Aralık ya da Ocak: sayımı eksik, dönemi uzun) */
  closingMonth: string;
  fallback: number;
}

interface Transfer {
  from: "F" | "S";
  date: string;
  qty: number;
  outRef: string;
  inRef: string;
}

const days = (month: string, n: number) => `${month}-${String(n).padStart(2, "0")}`;

test("rastgele tarama: alıcı önce, gönderen sonra mühürlenir; her mühür sırasında transfer toplamı 0, iki şubenin özdeşlikleri, gönderenin yürüyüşü aynı", (ctx) => {
  const SCENARIOS = 400;
  let pinnedSeen = 0;
  let diffRowsSeen = 0;
  let longerSeen = 0;
  for (let seed = 1; seed <= SCENARIOS; seed++) {
    const r = rng(seed);
    const pick = (lo: number, hi: number) => lo + r() * (hi - lo);
    const int = (lo: number, hi: number) => Math.floor(pick(lo, hi + 1));
    const mkBranch = (closingMonth: string): Branch => {
      const fallback = Math.round(pick(0.2, 1) * 100) / 100;
      const kg = int(0, 3) * 0.5;
      const layers = kg > 0 ? [layer(kg * 500, fallback), layer(kg * 500, Math.round(pick(0.2, 1) * 100) / 100)] : [];
      return { opening: openingFromSheet(sheet("2026-11", kg, layers, fallback)), events: [], closingMonth, fallback };
    };
    // F: ilk mühürlenen (Aralık); S: sonra mühürlenen (Aralık ya da Ocak)
    const F = mkBranch("2026-12");
    const S = mkBranch(r() < 0.35 ? "2027-01" : "2026-12");
    if (S.closingMonth !== F.closingMonth) longerSeen++;
    let ref = 100;
    const addEvents = (b: Branch, months: string[]) => {
      for (let i = int(2, 9); i > 0; i--) {
        const month = months[int(0, months.length - 1)];
        const date = days(month, int(1, 28));
        const k = r();
        const late = r() < 0.3;
        const move: LedgerMoveInput =
          k < 0.3
            ? { date, kind: "fatura", qty: int(1, 6) * 250, unitCost: Math.round(pick(0.2, 3) * 100) / 100, ref: `fatura:${ref++}` }
            : k < 0.5
              ? { date, kind: "giris", qty: int(1, 4) * 250, ...(r() < 0.5 ? { unitCost: Math.round(pick(0.2, 3) * 100) / 100 } : {}), ref: `giris:${ref++}` }
              : k < 0.85
                ? { date, kind: "satis", qty: -int(1, 8) * 125, ref: `gun-sonu:${date}` }
                : { date, kind: "duzeltme", qty: (r() < 0.7 ? -1 : 1) * int(1, 3) * 100, ref: `giris:${ref++}` };
        b.events.push({ move, late });
      }
    };
    addEvents(F, ["2026-12"]);
    addEvents(S, S.closingMonth === "2027-01" ? ["2026-12", "2027-01"] : ["2026-12"]);
    // Transferler Aralık'ta (F'nin dönemi), iki yönde; geç girilmez (mühürlü döneme transfer yazılmaz)
    const transfers: Transfer[] = [];
    for (let i = int(1, 4); i > 0; i--) transfers.push({ from: r() < 0.6 ? "S" : "F", date: days("2026-12", int(1, 28)), qty: int(1, 8) * 125, outRef: `giris:${ref++}`, inRef: `giris:${ref++}` });

    /** Şubenin hareketleri: transfer dışı (geçler `withLate` ise) + transferler (gelenin birim maliyeti `costIn`'den) */
    const movesOf = (who: "F" | "S", b: Branch, withLate: boolean, costIn: (t: Transfer) => number | undefined) => {
      const list: LedgerMoveInput[] = b.events.filter((e) => withLate || !e.late).map((e) => e.move);
      for (const t of transfers) {
        if (t.from === who) list.push({ date: t.date, kind: "transfer_cikis", qty: -t.qty, ref: t.outRef });
        else {
          const c = costIn(t);
          list.push(c === undefined ? { date: t.date, kind: "transfer_giris", qty: t.qty, ref: t.inRef, estimated: true } : { date: t.date, kind: "transfer_giris", qty: t.qty, unitCost: c, ref: t.inRef });
        }
      }
      return new Map([[COFFEE.id, list]]);
    };
    const through = (m: Map<number, LedgerMoveInput[]>, to: string) => new Map([...m].map(([k, v]) => [k, v.filter((x) => x.date <= to)]));
    const outCost = (moves: readonly LedgerMove[], t: Transfer) => {
      const m = moves.find((x) => x.ref === t.outRef && x.qty < 0);
      return m ? m.value / m.qty : undefined;
    };
    /** Kapanış sayımı: beklenene yakın (kaçak ya da fazla), tek katman */
    const countOf = (b: Branch, seal0: ReturnType<typeof onHand>) => {
      const expected = seal0[0].qty;
      const kg = Math.max(0, Math.round((expected / 1000 + pick(-0.3, 0.3)) * 8) / 8);
      return sheet(b.closingMonth, kg, kg > 0 ? [layer(kg * 1000, Math.round(pick(0.2, 3) * 100) / 100)] : [], b.fallback);
    };

    // 1) F mühürlenir (2 Ocak). S'nin yürüyüşü o anki bilgisiyle (geçler yok), S'nin gelen transferi tahmini; S'nin dönemi
    //    hangi ayda kapanırsa kapansın F'nin kesimine (31 Aralık) kadar okunur
    const sAtFirst = onHand(S.opening, through(movesOf("S", S, false, () => undefined), "2026-12-31"))[0].moves;
    const fMoves = movesOf("F", F, true, (t) => outCost(sAtFirst, t));
    const fSeal = sealLedger({ opening: F.opening, moves: fMoves, closing: countOf(F, onHand(F.opening, through(fMoves, "2026-12-31"))) });
    // F'nin kendi FIFO yürüyüşü (bağımsız yol: F'nin saklı çıkışı bundan beklenir)
    const fWalk = onHand(F.opening, through(fMoves, "2026-12-31"))[0].moves;
    assertIdentities(fSeal, `#${seed} ilk mühür`);
    const fRow = (r0: string) => fSeal.moves.find((m) => m.ref === r0 && !isTransferDiffRef(m.ref));
    assert.equal(
      fSeal.moves.some((m) => isTransferDiffRef(m.ref)),
      false,
      `#${seed}: ilk mühürde sabitlenecek saklı giriş yok`,
    );

    // 2) S mühürlenir (bütün hareketleri, geçler dahil). Gelen transfer F'nin saklı çıkışından; S'nin çıkışları F'nin saklı
    //    girişine sabitlenir
    const sMoves = movesOf("S", S, true, (t) => {
      const m = fRow(t.outRef);
      return m ? m.value / m.qty : undefined;
    });
    // Sabitleme girdisi sunucudaki gibi (loadSealedTransferIns): alıcının (F) mühür çıktısının saklı `transfer_giris` satırları,
    //    giriş kaynağından çıkış kaynağına eşlenip toplanır
    const outOfIn = new Map(transfers.filter((x) => x.from === "S").map((x) => [x.inRef, x.outRef]));
    const pins = new Map<string, { qty: number; value: number }>();
    for (const m of fSeal.moves) {
      const outRef = m.kind === "transfer_giris" && m.ref ? outOfIn.get(m.ref) : undefined;
      if (!outRef) continue;
      const prev = pins.get(outRef) ?? { qty: 0, value: 0 };
      pins.set(outRef, { qty: prev.qty + m.qty, value: prev.value + m.value });
    }
    const sEnd = S.closingMonth === "2027-01" ? "2027-01-31" : "2026-12-31";
    const sClosing = countOf(S, onHand(S.opening, through(sMoves, sEnd)));
    const sSeal = sealLedger({ opening: S.opening, moves: sMoves, closing: sClosing, transferPins: pins });
    const sPlain = sealLedger({ opening: S.opening, moves: sMoves, closing: sClosing });
    assertIdentities(sSeal, `#${seed} ikinci mühür`);
    if (pins.size) pinnedSeen++;
    diffRowsSeen += sSeal.moves.filter((m) => isTransferDiffRef(m.ref)).length;

    // Gönderenin yürüyüşü sabitlemeyle değişmedi
    const [a, b] = [sSeal.summary.lines[0], sPlain.summary.lines[0]];
    for (const k of ["expected", "closing", "diff", "next"] as const) assert.deepEqual(a[k], b[k], `#${seed}: ${k} sabitlemeyle aynı`);
    sameKinds(a.kinds, b.kinds, `#${seed}`);
    assert.deepEqual(sSeal.nextOpening, sPlain.nextOpening, `#${seed}: yeni açılış aynı`);

    // Her transfer: saklı çıkış + saklı giriş = 0 (iki mühür sırasında da). Beklenen değer karşılaştırılan satırlardan değil,
    // bağımsız yoldan: S gönderdiyse F'nin mühründe okuduğu S yürüyüşünden (miktar × okunan birim maliyet), F gönderdiyse F'nin
    // kendi FIFO yürüyüşünden. Saklı çıkış + fark satırı = S'nin sabitlemesiz FIFO değeri
    const sRow = (r0: string) => sSeal.moves.find((m) => m.ref === r0);
    const plainRow = (r0: string) => sPlain.moves.find((m) => m.ref === r0);
    for (const t of transfers) {
      const [o, i] = t.from === "S" ? [sRow(t.outRef), fRow(t.inRef)] : [fRow(t.outRef), sRow(t.inRef)];
      assert.ok(o && i, `#${seed}: iki satır da saklandı`);
      const label = `#${seed}: ${t.from === "S" ? "sonra" : "önce"} mühürlenen gönderen, ${t.outRef}`;
      const frozen = t.from === "S" ? t.qty * outCost(sAtFirst, t)! : -fWalk.find((m) => m.ref === t.outRef && m.qty < 0)!.value;
      close(i.value, frozen, `${label}: saklı giriş = alıcının mühründe okunan değer`, 1e-7);
      close(o.value, -frozen, `${label}: saklı çıkış = −(alıcının okuduğu değer)`, 1e-7);
      close(o.value + i.value, 0, `${label}: çıkış + giriş = 0`, 1e-7);
      close(o.qty + i.qty, 0, `#${seed}: miktar`, 1e-9);
      if (t.from === "S") {
        const diff = sSeal.moves.find((m) => m.ref === transferDiffRef(t.outRef))?.value ?? 0;
        close(o.value + diff, plainRow(t.outRef)!.value, `${label}: saklı çıkış + fark satırı = gönderenin FIFO değeri`, 1e-7);
      }
    }
  }
  ctx.diagnostic(`senaryo ${SCENARIOS}, sabitlenen ${pinnedSeen}, fark satırı ${diffRowsSeen}, gönderenin dönemi uzun ${longerSeen}`);
  // Taramanın kapsamı: sabitleme, fark satırı ve gönderenin uzun dönemi gerçekten denendi
  assert.ok(pinnedSeen > SCENARIOS / 3, `sabitlenen senaryo ${pinnedSeen}`);
  assert.ok(diffRowsSeen > SCENARIOS / 10, `fark satırı ${diffRowsSeen}`);
  assert.ok(longerSeen > SCENARIOS / 5, `gönderenin dönemi uzun ${longerSeen}`);
});
