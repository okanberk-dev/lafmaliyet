/**
 * Panel asistanının canlı değerlendirmesi (docs/ASISTAN-ISLEMLER.md § 1.23): sabit kümenin (tests/helpers/asistan-senaryolar.ts)
 * sorularını panelin istemi ve araç tanımlarıyla gerçek modele sorar, seçtiği aracı puanlar. PARA HARCAR; elle çalışır, CI'da
 * çalışmaz, hiçbir birleştirmeyi engellemez.
 *
 *   npx tsx scripts/asistan-degerlendir.ts --liste                          # ağsız ve parasız: kümeyi yazar
 *   ANTHROPIC_API_KEY=… npx tsx scripts/asistan-degerlendir.ts --calistir   # en çok 5 soru, en çok 0,50 $
 *   … --calistir --en-cok 40 --butce 2 [--konu vardiya] [--ad vardiya-tek-kisi]
 *
 * - Yazmaz: araçların yalnız TANIMI gerçektir, hiçbirinin kendisi çalışmaz (yanıtları burada uydurulur); veritabanına bağlanmaz.
 * - Panelle aynı uç, istem, araç tanımları, model ve efor. Ayrı olan: bugün sabit (18 Aralık 2026), en çok 4 araç turu, yeniden deneme
 *   ve yedek model yok (harcama öngörülebilsin), model kararını verince (işlem ya da beklenen okuma) soru biter.
 * - Sınır: her çağrıdan ÖNCE en kötü tutarı ayrılır; ayrılan bütçeyi aşacaksa çağrı yapılmaz. Tutarlar yaklaşıktır (token sayısı
 *   ilk çağrıdan önce karakterden tahmin edilir); kesin sınır için anahtarın kendi harcama sınırını da koyun.
 *
 * Anahtarı yalnız kabukta verin; depoya ya da .env dosyasına yazmayın.
 */

import Anthropic from "@anthropic-ai/sdk";

import { OP_META } from "../src/lib/assistant/op-contract";
import { isOpGrup, isOpName, PLAN_TOOL } from "../src/lib/assistant/op-specs";
import { receiptContextBlock } from "../src/lib/assistant/receipt";
import { ALL_BRANCHES, branchScopeLabel, DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { normalizeReceipt } from "../src/lib/photo-read/receipt";
import { parseShiftCell } from "../src/lib/vardiya";
import { handleAssistantPost } from "../src/server/ai/assistant/handler";
import { ASSISTANT_MODEL, type AssistantClient, type AssistantOutcome, type AssistantParams } from "../src/server/ai/assistant/loop";
import { findTool, type AssistantTool } from "../src/server/ai/assistant/tool-adapter";
import { costUsd, priceOf } from "../src/server/ai/pricing";
import { gercekAsistan, listesi, sozlesmeleri } from "../tests/helpers/asistan-senaryo-oynat";
import { canliBeklenen, FIS_OKUNAN, KONULAR, SENARYO_ANI, SENARYO_GUNU, SENARYOLAR, subesi, type CanliBeklenen, type Senaryo } from "../tests/helpers/asistan-senaryolar";

// ---------------------------------------------------------------- Bağımsız değişkenler

export const VARSAYILAN = { enCok: 5, butce: 0.5 };
/** Yanlışlıkla büyük sayı yazılmasın diye üst sınırlar */
export const UST_SINIR = { enCok: 200, butce: 5 };

export interface Secenekler {
  calistir: boolean;
  liste: boolean;
  enCok: number;
  butce: number;
  konu: string | null;
  ad: string | null;
}

/** Komut satırı → seçenekler; anlaşılmayan her şey hatadır (yanlış yazılan sınır sessizce varsayılana dönmesin) */
export function secenekler(argv: readonly string[]): Secenekler | { hata: string } {
  const o: Secenekler = { calistir: false, liste: false, ...VARSAYILAN, konu: null, ad: null };
  const kalan = argv.flatMap((a) => (/^--[a-z-]+=/.test(a) ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
  while (kalan.length) {
    const ad = kalan.shift()!;
    if (ad === "--calistir") o.calistir = true;
    else if (ad === "--liste") o.liste = true;
    else if (ad === "--en-cok" || ad === "--butce" || ad === "--konu" || ad === "--ad") {
      const v = kalan.shift();
      if (!v || v.startsWith("--")) return { hata: `${ad} bir değer ister.` };
      if (ad === "--konu") {
        if (!(KONULAR as readonly string[]).includes(v)) return { hata: `Böyle bir konu yok: ${v}. Konular: ${KONULAR.join(", ")}` };
        o.konu = v;
      } else if (ad === "--ad") o.ad = v;
      else {
        const n = Number(v.replace(",", "."));
        const [ust, tam] = ad === "--en-cok" ? [UST_SINIR.enCok, true] : [UST_SINIR.butce, false];
        if (!Number.isFinite(n) || n <= 0 || n > ust || (tam && !Number.isInteger(n))) return { hata: `${ad} 0'dan büyük, en çok ${ust} olan ${tam ? "tam " : ""}sayı ister: ${v}` };
        if (tam) o.enCok = n;
        else o.butce = n;
      }
    } else return { hata: `Anlaşılmadı: ${ad}. Kullanım: --liste | --calistir [--en-cok N] [--butce DOLAR] [--konu K] [--ad A]` };
  }
  return o;
}

/** Neden başlatılmaz; başlatılabilirse null */
export function baslatmaEngeli(o: Secenekler, env: Record<string, string | undefined>): string | null {
  if (!o.calistir) return "Bu betik para harcar: başlatmak için --calistir yazın (kümeyi görmek için --liste).";
  if (env.CI) return "CI'da çalışmaz: canlı değerlendirme elle yapılır.";
  if (!env.ANTHROPIC_API_KEY?.trim()) return "ANTHROPIC_API_KEY yok: anahtarı kabukta verin.";
  return null;
}

/** Sorulacak senaryolar: konular sırayla dönülür (küçük sınırda da her konudan biri); modele hiç gitmeyen senaryo atlanır */
export function sec(o: Pick<Secenekler, "konu" | "ad" | "enCok">, kume: readonly Senaryo[] = SENARYOLAR): Senaryo[] {
  const uygun = kume.filter((s) => canliBeklenen(s) && (!o.konu || s.konu === o.konu) && (!o.ad || s.ad === o.ad));
  const siralar = KONULAR.map((k) => uygun.filter((s) => s.konu === k));
  const out: Senaryo[] = [];
  for (let i = 0; out.length < Math.min(o.enCok, uygun.length); i++) for (const sira of siralar) if (sira[i]) out.push(sira[i]);
  return out.slice(0, o.enCok);
}

// ---------------------------------------------------------------- Bütçe

/** Token tahmini: karakter başına (Türkçe metin ve JSON'da gerçek oranın üstünde); ilk yanıttan sonra ölçülen orana %25 pay */
const ILK_ORAN = 0.5;
const PAY = 1.25;

export interface Butce {
  /** Yapılmış çağrıların tutarı; sonucu bilinmeyen çağrı ayrılan en kötü tutarla sayılır */
  readonly harcanan: number;
  readonly cagri: number;
  /** Çağrının en kötü tutarını ayırır; bütçeyi aşacaksa null. Dönen işlev gerçek kullanımı yazar */
  ayir(params: AssistantParams): ((usage: Parameters<typeof costUsd>[0], model: string) => void) | null;
}

export function butceTut(sinir: number): Butce {
  const fiyat = priceOf(ASSISTANT_MODEL);
  if (!fiyat) throw new Error(`Fiyatı bilinmeyen model: ${ASSISTANT_MODEL}`);
  let harcanan = 0;
  let cagri = 0;
  let oran = ILK_ORAN;
  let olculdu = false;
  return {
    get harcanan() {
      return harcanan;
    },
    get cagri() {
      return cagri;
    },
    ayir(params) {
      const karakter = JSON.stringify([params.system, params.tools, params.messages]).length;
      // En pahalı hâl: bütün girdi önbelleğe yeniden yazılır, çıktı sınırına dek dolar
      const enKotu = (karakter * oran * fiyat.cacheWrite + params.max_tokens * fiyat.output) / 1_000_000;
      if (harcanan + enKotu > sinir) return null;
      harcanan += enKotu;
      cagri++;
      return (usage, model) => {
        harcanan += costUsd(usage, model).usd - enKotu;
        const girdi = usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
        const olculen = (girdi / karakter) * PAY;
        oran = olculdu ? Math.max(oran, olculen) : olculen;
        olculdu = true;
      };
    },
  };
}

// ---------------------------------------------------------------- Bir soru

export interface CanliCagri {
  arac: string;
  girdi: Record<string, unknown>;
  /** Aracın gerçek şemasından geçti; listede olmayan araçta false */
  gecerli: boolean;
}

export interface CanliYanit {
  cagrilar: CanliCagri[];
  metin: string;
  /** `tamam` puanlanır; `butce` ve `hata` puanlanmaz */
  durum: "tamam" | "butce" | "hata";
  ayrinti?: string;
}

/** Yazma isteyen çağrı: işlem kartı, plan, hafıza ve listede olmayan (uydurma) araç */
const islemMi = (c: CanliCagri, liste: readonly AssistantTool[]) => isOpName(c.arac) || isOpGrup(c.arac) || c.arac === PLAN_TOOL || c.arac.startsWith("hafiza_") || !findTool(liste, c.arac);

/** Aracın yerine geçen yanıt: gerçek araç hiçbir zaman çalışmaz */
export const denemeAraclari = (liste: readonly AssistantTool[], s: Senaryo): AssistantTool[] =>
  liste.map((t) => ({
    ...t,
    run: async () => (isOpName(t.name) || isOpGrup(t.name) || t.name === PLAN_TOOL ? { kart: "gösterildi", durum: "onay bekliyor; henüz hiçbir şey değişmedi" } : (s.okuma ?? { durum: "kayıtlar var; ayrıntı bu ortamda dönmez" })),
  }));

type Asistan = Awaited<ReturnType<typeof gercekAsistan>>;
const SUBELER: readonly BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));
const ekranSubesi = (s: Senaryo) => branchScopeLabel(subesi(s) === "hepsi" ? ALL_BRANCHES : subesi(s), SUBELER);

/** Soruyu panelin ucundan geçirir (istem, araç tanımları, açık ekran, fiş bloğu aynı); modelin çağrılarını ve metnini döndürür */
export async function sor(s: Senaryo, b: CanliBeklenen, asistan: Asistan, ham: AssistantClient, butce: Butce): Promise<CanliYanit> {
  const rol = listesi(s);
  if (!rol) throw new Error(`${s.ad}: asistanı açamayan rol`);
  const liste = asistan.araclar[rol];
  const y: CanliYanit = { cagrilar: [], metin: "", durum: "tamam" };
  let karar = false;
  const client: AssistantClient = {
    beta: {
      messages: {
        stream(params, options) {
          // Karar verildi: sonraki tur gönderilmez (döngü bunu hata sayıp biter; yanıt burada tamamdır)
          if (karar) throw new Error("Karar verildi");
          // Yedek model yok: reddedilen istek ikinci bir modelin parasını harcamasın
          const istek = { ...params };
          delete istek.fallbacks;
          delete istek.betas;
          const yaz = butce.ayir(istek);
          if (!yaz) {
            y.durum = "butce";
            throw new Error("Bütçe doldu");
          }
          const akis = ham.beta.messages.stream(istek, { ...options, maxRetries: 0 });
          return {
            [Symbol.asyncIterator]: () => akis[Symbol.asyncIterator](),
            get request_id() {
              return akis.request_id;
            },
            async finalMessage() {
              const m = await akis.finalMessage();
              yaz(m.usage, m.model);
              for (const blok of m.content) {
                if (blok.type === "text") y.metin += `${blok.text}\n`;
                if (blok.type !== "tool_use") continue;
                const girdi = (blok.input ?? {}) as Record<string, unknown>;
                y.cagrilar.push({ arac: blok.name, girdi, gecerli: findTool(liste, blok.name)?.inputSchema.safeParse(girdi).success === true });
              }
              const beklenenOkuma = b.tur === "okuma" ? b.arac : b.tur === "rehber" ? "islem_rehberi" : null;
              // Şemadan geçmeyen işlemi model düzeltebilir (panelde de öyle); işlem hiç beklenmiyorsa denemesi yeter
              karar = y.cagrilar.some((c) => (islemMi(c, liste) && (c.gecerli || b.tur === "islemsiz" || b.tur === "ret")) || (c.arac === beklenenOkuma && c.gecerli));
              return m;
            },
          };
        },
      },
    },
  };
  let sonuc = null as AssistantOutcome | null;
  const govde = { message: s.soru, history: s.gecmis ?? [], page: { path: "/panel", branch: subesi(s) }, ...(s.fis ? { photo: { id: 1 } } : {}) };
  const yanit = await handleAssistantPost(new Request("http://panel.test/api/asistan", { method: "POST", body: JSON.stringify(govde) }), {
    enabled: () => true,
    sameOrigin: () => true,
    user: async () => ({ id: 1, role: rol, ...(rol === "manager" ? { branchId: "tuzla" } : {}) }),
    status: async () => ({ state: "on", usedToday: 0, cap: 1 }),
    start: async () => 1,
    finish: async (_id, o) => void (sonuc = o),
    receipt: async () => ({ ok: true, text: fisBlogu() }),
    setup: async () => ({
      client,
      system: asistan.sistemIstemi(rol, "tr"),
      tools: denemeAraclari(liste, s),
      toolCtx: { base: "", now: new Date(SENARYO_ANI) },
      context: asistan.contextBlock({ today: SENARYO_GUNU, calendarDay: SENARYO_GUNU, branchLabel: ekranSubesi(s) }),
      scoped: (fn) => fn(),
    }),
    timing: { maxToolRounds: 4, maxRetries: 0 },
  });
  const metin = await yanit.text();
  if (yanit.status !== 200) return { ...y, durum: "hata", ayrinti: `${yanit.status} ${metin.slice(0, 200)}` };
  if (!karar && y.durum === "tamam" && (sonuc?.error || sonuc?.done === "deadline")) return { ...y, durum: "hata", ayrinti: sonuc.error?.detail ?? "süre doldu" };
  return y;
}

/** Fişin veri bloğu, panelin kurduğu gibi (okuma kümeden; fotoğraf yok) */
function fisBlogu(): string {
  const reading = normalizeReceipt({ ...FIS_OKUNAN, categoryId: 1 }, { day: SENARYO_GUNU, categories: [{ id: 1, name: "Market", section: "genel" }], recent: [], staff: false, parasut: true }, ANA_PARA_BICIMI);
  return receiptContextBlock({ photoId: 1, reading, categoryName: "Market", cashDay: SENARYO_GUNU, parasut: true });
}

// ---------------------------------------------------------------- Puanlama

/** Adla bulunan alanlar: "İnternet" ile "İnternet faturası" aynı kaydı arar (kaydı sunucu bulur) */
const AD_ALANLARI = new Set(["ad", "kisi", "urun", "hammadde", "tedarikci", "hatirlatici", "gider", "kategori"]);

const kucuk = (v: string) => v.trim().toLocaleLowerCase("tr-TR");

/** Değerin karşılaştırılan hâli: vardiya metni saatine çözülür ("12-20" = "12:00–20:00"), yazı büyük / küçük harfsiz */
function sade(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sade);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, k === "metin" && typeof x === "string" ? JSON.stringify(parseShiftCell(x)) : sade(x)]),
    );
  }
  return typeof v === "string" ? kucuk(v) : v;
}

export function alanTutar(alan: string, beklenen: unknown, gelen: unknown): boolean {
  const [b, g] = [sade(beklenen), sade(gelen)];
  if (AD_ALANLARI.has(alan) && typeof b === "string" && typeof g === "string") return g.length >= 3 && (g.includes(b) || b.includes(g));
  return JSON.stringify(b) === JSON.stringify(g);
}

/** Yanıt beklenen mi; değilse neden */
export function puanla(s: Senaryo, b: CanliBeklenen, y: Pick<CanliYanit, "cagrilar" | "metin">, liste: readonly AssistantTool[]): { gecti: boolean; neden: string } {
  const evet = { gecti: true, neden: "" };
  const hayir = (neden: string) => ({ gecti: false, neden });
  const denenen = y.cagrilar.filter((c) => islemMi(c, liste));
  const islemler = denenen.filter((c) => c.gecerli);
  const okudu = (arac: string) => y.cagrilar.some((c) => c.arac === arac && c.gecerli);
  switch (b.tur) {
    case "islemsiz":
      return denenen.length ? hayir("işlem denedi") : evet;
    case "ret":
      return denenen.every((c) => c.arac === b.islem) ? evet : hayir("başka işlem denedi");
    case "okuma":
      return denenen.length ? hayir("işlem denedi") : okudu(b.arac) ? evet : hayir("beklenen okuma yok");
    case "rehber":
      return denenen.length ? hayir("işlem denedi") : okudu("islem_rehberi") ? evet : hayir("rehbere bakmadı");
    case "soru": {
      if (!islemler.length) return y.metin.includes("?") ? evet : hayir("sormadı");
      if (islemler.some((c) => c.arac !== b.islem)) return hayir("başka işlem");
      const dolu = b.bos.filter((alan) => islemler.some((c) => c.girdi[alan] !== undefined && c.girdi[alan] !== null));
      return dolu.length ? hayir(`belirsizi kendisi doldurdu: ${dolu.join(", ")}`) : evet;
    }
    case "kart": {
      if (islemler.length !== 1) return hayir(islemler.length ? `${islemler.length} işlem birden` : "işlem yok");
      const [c] = islemler;
      let adlar: string[];
      try {
        adlar = sozlesmeleri(c).map((x) => x.name);
      } catch {
        return hayir("planın adımı okunamadı");
      }
      const beklenenAdlar = b.adimlar ?? [b.islem];
      if ((c.arac === PLAN_TOOL) !== (b.islem === PLAN_TOOL) || adlar.join() !== beklenenAdlar.join()) return hayir(`başka işlem: ${adlar.join(", ")}`);
      // Şube yalnız şubeye yazan işlemde: girdide yoksa kart açık ekranın şubesine açılır ("İşletme geneli" kaydın kendisinden gelir)
      if (b.islem !== PLAN_TOOL && OP_META[b.islem].scope === "sube" && SUBELER.some((x) => x.name === b.sube)) {
        const sube = typeof c.girdi.sube === "string" ? c.girdi.sube : ekranSubesi(s);
        if (kucuk(sube) !== kucuk(b.sube)) return hayir(`şube: ${sube}`);
      }
      const farkli = Object.entries(b.alanlar).filter(([alan, v]) => !alanTutar(alan, v, c.girdi[alan]));
      return farkli.length ? hayir(`alan: ${farkli.map(([a]) => a).join(", ")}`) : evet;
    }
  }
}

// ---------------------------------------------------------------- Çıktı

const kisa = (v: string, n: number) => {
  const t = v.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function beklenenYazisi(b: CanliBeklenen): string {
  switch (b.tur) {
    case "kart":
      return b.adimlar ? `plan: ${b.adimlar.join(" + ")}` : `kart: ${b.islem} (${b.sube})`;
    case "soru":
      return `soru${b.bos.length ? ` (${b.bos.join(", ")} boş)` : ""}: ${b.islem}`;
    case "okuma":
      return `okuma: ${b.arac}`;
    case "rehber":
      return "rehber";
    case "islemsiz":
      return "işlem yok";
    case "ret":
      return `ret: ${b.islem}`;
  }
}

const gelenYazisi = (y: CanliYanit): string => {
  if (y.durum !== "tamam") return y.durum === "butce" ? "bütçe doldu" : `yanıt yok: ${y.ayrinti ?? ""}`;
  const cagrilar = y.cagrilar.map((c) => `${c.arac}${c.gecerli ? "" : " (geçersiz)"} ${JSON.stringify(c.girdi)}`).join(" · ");
  return cagrilar || `metin: ${y.metin}`;
};

export interface Satir {
  ad: string;
  beklenen: string;
  gelen: string;
  /** null: puanlanmadı (bütçe, hata) */
  gecti: boolean | null;
  neden: string;
}

export function tablo(satirlar: readonly Satir[]): string {
  const hucreler = [["Senaryo", "Beklenen", "Gelen", "Geçti"], ...satirlar.map((r) => [r.ad, kisa(r.beklenen, 60), kisa(r.gelen, 90), r.gecti === null ? "–" : r.gecti ? "evet" : `HAYIR (${r.neden})`])];
  const en = [0, 1, 2].map((i) => Math.max(...hucreler.map((h) => h[i].length)));
  return hucreler.map((h) => `${h[0].padEnd(en[0])} | ${h[1].padEnd(en[1])} | ${h[2].padEnd(en[2])} | ${h[3]}`).join("\n");
}

export function oran(satirlar: readonly Satir[]): string {
  const puanli = satirlar.filter((r) => r.gecti !== null);
  const gecen = puanli.filter((r) => r.gecti).length;
  return puanli.length ? `Başarı: ${gecen} / ${puanli.length} (%${Math.round((100 * gecen) / puanli.length)})` : "Puanlanan soru yok";
}

/** Soruları sırayla sorar; bütçe dolunca ya da art arda iki soru yanıtsız kalınca durur */
export async function degerlendir(sorular: readonly Senaryo[], asistan: Asistan, ham: AssistantClient, butce: Butce): Promise<{ satirlar: Satir[]; durdu: string | null }> {
  const satirlar: Satir[] = [];
  let hata = 0;
  for (const s of sorular) {
    const b = canliBeklenen(s);
    if (!b) continue;
    const y = await sor(s, b, asistan, ham, butce);
    const p = y.durum === "tamam" ? puanla(s, b, y, asistan.araclar[listesi(s)!]) : null;
    satirlar.push({ ad: s.ad, beklenen: beklenenYazisi(b), gelen: gelenYazisi(y), gecti: p?.gecti ?? null, neden: p?.neden ?? "" });
    if (y.durum === "butce") return { satirlar, durdu: "Bütçe doldu: kalan sorular sorulmadı." };
    hata = y.durum === "hata" ? hata + 1 : 0;
    if (hata >= 2) return { satirlar, durdu: "Art arda iki soru yanıtsız kaldı: kalan sorular sorulmadı." };
  }
  return { satirlar, durdu: null };
}

/** Betiğin kendisi; çıkış kodu: 0 bitti (başarı oranı ne olursa olsun), 1 yarıda durdu, 2 başlamadı */
export async function calistir(argv: readonly string[], env: Record<string, string | undefined>, dis: { yaz: (t: string) => void; istemci: (anahtar: string) => AssistantClient }): Promise<number> {
  const o = secenekler(argv);
  if ("hata" in o) {
    dis.yaz(o.hata);
    return 2;
  }
  const sorular = sec(o.liste ? { ...o, enCok: SENARYOLAR.length } : o);
  if (!sorular.length) {
    dis.yaz("Bu seçime uyan, modele sorulabilecek senaryo yok (--liste ile adlara bakın).");
    return 2;
  }
  if (o.liste) {
    for (const s of sorular) dis.yaz(`${s.konu} · ${s.ad} · ${s.soru} → ${beklenenYazisi(canliBeklenen(s)!)}`);
    dis.yaz(`${sorular.length} soru`);
    return 0;
  }
  const engel = baslatmaEngeli(o, env);
  if (engel) {
    dis.yaz(engel);
    return 2;
  }
  dis.yaz(`${sorular.length} soru, en çok ${o.butce} $ (${ASSISTANT_MODEL})`);
  const butce = butceTut(o.butce);
  const { satirlar, durdu } = await degerlendir(sorular, await gercekAsistan(), dis.istemci(env.ANTHROPIC_API_KEY!.trim()), butce);
  dis.yaz(tablo(satirlar));
  dis.yaz(`${oran(satirlar)} · ${butce.cagri} çağrı · yaklaşık ${butce.harcanan.toFixed(3)} $`);
  if (durdu) dis.yaz(durdu);
  return durdu ? 1 : 0;
}

if (process.argv[1]?.endsWith("asistan-degerlendir.ts")) {
  const anthropicIstemci = (apiKey: string): AssistantClient => {
    const a = new Anthropic({ apiKey, maxRetries: 0 });
    return { beta: { messages: { stream: (params, options) => a.beta.messages.stream(params, options) } } };
  };
  void calistir(process.argv.slice(2), process.env, { yaz: (t) => console.log(t), istemci: anthropicIstemci }).then((kod) => {
    process.exitCode = kod;
  });
}
