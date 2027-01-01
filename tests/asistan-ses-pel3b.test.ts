// Asistanın (ElevenLabs ajanı) PEL-3b'si: sesli asistan sekmesinde dosya ekleme (docs/ASISTAN-SES.md › Dosya ekleme;
// EL1 planı §3.1, §3.4 "Belge okuma"). Yalnız yönetici (müdür, personel ve öbür roller sunucuda 403); okuma panelin
// mevcut fiş okumasıyla (/api/foto, readPhotoFor; yeni yapay zekâ yolu yok); önizleme → mevcut onay kartı (planOp), onaysız
// yazım yok; ElevenLabs'e yalnız özet metin (dosya, görsel, tutar, ad yok); Tuzla ve Marina ayrı kapsam. Veritabanı, ağ
// ve tarayıcı yok (sahte bağımlılıklar).
// Çalıştırma: npx tsx --test tests/asistan-ses-pel3b.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BELGE_METINLERI,
  belgeDenemeFarkli,
  belgeDenemeNotu,
  belgeHataMetni,
  belgeIste,
  belgeOnerisi,
  belgeOnizlemesi,
  belgeOzeti,
  belgeTaslakGirdisi,
  type BelgeOkumasi,
  type BelgeOnizleme,
} from "../src/lib/asistan-ses/belge";
import { OP_INPUTS } from "../src/lib/assistant/op-specs";
import type { OpCard } from "../src/lib/assistant/ops";
import { type BranchRow, kumeKapsami } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import { createLimiter } from "../src/server/auth/rate-limit";
import { VARSAYILAN_ASISTAN_SES_AYARI, type AsistanSesAyari } from "../src/server/asistan-ses/bayrak";
import { BELGE_SINIRI, belgeIstegi, belgeSubesi, type BelgeDeps, type BelgeFisi } from "../src/server/asistan-ses/belge";
import { tutarOku } from "../src/components/panel/assistant/belge-onizleme";
import type { SesKullanici } from "../src/server/asistan-ses/kapi";
import { OTURUM_METINLERI } from "../src/server/asistan-ses/oturum";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
/** Yorumlar atılmış kaynak (yorumdaki sözcükler denetime girmesin) */
const kod = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");

const ENV = {
  AGENT_TOOL_SECRET: "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1",
  AGENT_SESSION_SECRET: "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2",
  ELEVENLABS_API_KEY: "sk_sahte",
  ELEVENLABS_PANEL_AGENT_ID: "agent_panel_ornek_0001",
};

const sube = (id: string, name: string, kind = "fiziksel", active = true): BranchRow => ({ id, name, kind, posSource: "asilpos", active, openedOn: null, sortOrder: 0, features: [] }) as unknown as BranchRow;
const SUBELER = [sube("tuzla", "Tuzla"), sube("marina", "Marina"), sube("online", "Çevrimiçi", "online"), sube("eski", "Eski", "fiziksel", false)];

const kisi = (id: number, role: Role, over: Partial<SesKullanici> = {}): SesKullanici => ({
  id,
  name: `Kişi ${id}`,
  role,
  active: true,
  sessionVersion: 1,
  branchId: role === "manager" ? "marina" : null,
  branchActive: role === "manager" ? true : null,
  sinirli: false,
  ...over,
});
const KISILER: Record<number, SesKullanici> = { 1: kisi(1, "admin"), 2: kisi(2, "manager"), 3: kisi(3, "accountant"), 4: kisi(4, "staff") };

/** Deneme kapalı, yönetici ve müdür izinli (müdürün oturum ucu açık; dosya ekleme yine yalnız yönetici) */
const ACIK: AsistanSesAyari = { ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true, deneme: false, roller: ["admin", "manager"] };
const DENEME_MARINA: AsistanSesAyari = { ...ACIK, deneme: true, roller: ["admin"], denemeSubesi: "marina" };

const OKUMA: BelgeOkumasi = {
  ok: true,
  error: null,
  docType: "fis",
  values: { amount: 245.5, receiptDate: "2026-12-05", store: "Migros Gizli Mağaza", summary: "süt, buz", vat: 22.32, receiptNo: "0042", paymentMethod: "nakit" },
  checks: [
    { level: "warn", text: "Bu fiş zaten eklenmiş olabilir: 05.12.2026 · 245,50 ₺ · Migros." },
    { level: "warn", text: "Kategori seçin." },
  ],
};

const KART: OpCard = { id: "kart-1", tool: "kasadan_cikan_ekle", title: "Kart", subject: null, branch: null, day: null, lines: [], effects: [], money: [], undo: "", undoable: false, warnings: [], note: null, expiresAt: new Date(0).toISOString() } as unknown as OpCard;

interface Dunya {
  deps: BelgeDeps;
  planlanan: { userId: number; islem: string; girdi: Record<string, unknown>; scope: string }[];
  fisCagrisi: number;
}

function dunya(o: { ayar?: AsistanSesAyari; ben?: number | null; ekran?: string; fis?: BelgeFisi; koken?: boolean; env?: Record<string, string | undefined>; planHata?: string } = {}): Dunya {
  const w: Dunya = { planlanan: [], fisCagrisi: 0, deps: undefined as unknown as BelgeDeps };
  w.deps = {
    env: o.env ?? ENV,
    ayar: async () => o.ayar ?? ACIK,
    sameOrigin: () => o.koken ?? true,
    oturum: async () => (o.ben === null ? null : { id: o.ben ?? 1 }),
    kullanici: async (id) => KISILER[id] ?? null,
    subeler: async () => SUBELER,
    ekranSubesi: async (raw) => raw ?? o.ekran ?? "hepsi",
    fis: async () => {
      w.fisCagrisi++;
      return o.fis ?? { ok: true, reading: OKUMA, categoryName: "Mutfak", itemCount: 3, cashDay: "2026-12-05" };
    },
    kategoriler: async () => ["Mutfak", "Temizlik"],
    planla: async (userId, islem, girdi, scope) => {
      w.planlanan.push({ userId, islem, girdi, scope });
      return o.planHata ? { ok: false, hata: o.planHata } : { ok: true, kart: { ...KART, tool: islem } };
    },
    sinir: createLimiter(BELGE_SINIRI),
    now: () => Date.now(),
  };
  return w;
}

const istek = (govde: unknown) => new Request("https://panel.ornek/api/asistan-ses/belge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });

// ---------------------------------------------------------------- Rol ve bayrak

test("rol: yönetici önizler ve kart hazırlatır; müdür, muhasebeci ve personel sunucuda 403 (fiş okunmaz, kart yok)", async () => {
  const w = dunya({ ekran: "tuzla" });
  const on = await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps);
  assert.equal(on.status, 200);
  const k = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), w.deps);
  assert.equal(k.status, 200);
  assert.equal(w.planlanan.length, 1);
  for (const [uid, metin] of [
    [2, BELGE_METINLERI.yonetici],
    [3, OTURUM_METINLERI.rol],
    [4, OTURUM_METINLERI.personel],
  ] as const) {
    for (const govde of [{ islem: "onizle", fotoId: 7 }, { islem: "taslak", fotoId: 7, tur: "harcama", kategori: "Mutfak" }]) {
      const r = dunya({ ben: uid, ekran: "marina" });
      const res = await belgeIstegi(istek(govde), r.deps);
      assert.equal(res.status, 403, `${uid}`);
      assert.equal(((await res.json()) as { hata: string }).hata, metin);
      assert.equal(r.fisCagrisi, 0, "fiş okunmaz");
      assert.equal(r.planlanan.length, 0, "kart yok");
    }
  }
  // Deneme modunda müdür oturum ucundan da reddedilir
  const d = dunya({ ben: 2, ayar: DENEME_MARINA });
  assert.equal((await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), d.deps)).status, 403);
});

test("bayrak: ortam eksik, ajan kimliği yok ya da Ayarlar'da kapalıysa 404 ve hiçbir iş yapılmaz; köken ve oturum", async () => {
  for (const w of [dunya({ env: { ...ENV, ELEVENLABS_API_KEY: undefined } }), dunya({ env: { ...ENV, ELEVENLABS_PANEL_AGENT_ID: "" } }), dunya({ ayar: { ...ACIK, enabled: false } })]) {
    const res = await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps);
    assert.equal(res.status, 404);
    assert.equal(w.fisCagrisi + w.planlanan.length, 0);
  }
  assert.equal((await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), dunya({ koken: false }).deps)).status, 403);
  assert.equal((await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), dunya({ ben: null }).deps)).status, 401);
  // Biçimsiz gövde: bilinmeyen alan, eksik kimlik, bilinmeyen işlem
  for (const g of [{ islem: "onizle" }, { islem: "onizle", fotoId: 7, dosya: "x" }, { islem: "kaydet", fotoId: 7 }, { islem: "taslak", fotoId: 7, tur: "teslim" }]) {
    const w = dunya();
    assert.equal((await belgeIstegi(istek(g), w.deps)).status, 400, JSON.stringify(g));
    assert.equal(w.planlanan.length, 0);
  }
});

// ---------------------------------------------------------------- Önizleme → taslak kartı

test("önizleme: yapılandırılmış değerler, mevcut kayıtlarla karşılaştırma, şube; önizleme kart hazırlamaz", async () => {
  const w = dunya({ ekran: "tuzla" });
  const res = await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps);
  const { onizleme } = (await res.json()) as { onizleme: BelgeOnizleme };
  assert.equal(onizleme.okundu, true);
  assert.equal(onizleme.tutar, 245.5);
  assert.equal(onizleme.belgeAdi, "fiş");
  assert.equal(onizleme.kalem, 3);
  assert.equal(onizleme.kategori, "Mutfak");
  assert.equal(onizleme.sube, "Tuzla");
  assert.equal(onizleme.oneri, "kasadan_cikan", "nakit ve bugünün fişi");
  assert.deepEqual(onizleme.uyarilar, ["Bu fiş zaten eklenmiş olabilir: 05.12.2026 · 245,50 ₺ · Migros."], "karşılaştırma uyarısı; kategori uyarısı seçiciyle");
  assert.deepEqual(onizleme.kategoriler, ["Mutfak", "Temizlik"]);
  assert.equal(w.planlanan.length, 0, "önizleme kart açmaz, hiçbir şey yazmaz");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(belgeOnerisi({ odeme: "kart", tarih: "2026-12-05", kasaGunu: "2026-12-05" }), "harcama");
  assert.equal(belgeOnerisi({ odeme: "nakit", tarih: "2026-12-01", kasaGunu: "2026-12-05" }), "harcama", "eski fiş kasadan çıkan değil");
});

test("taslak: yalnız mevcut onay kartı (planOp girdisi şemadan geçer, fiş fotoğrafıyla); şube girdiye yazılmaz, kapsamdan", async () => {
  const w = dunya({ ekran: "marina" });
  const res = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), w.deps);
  assert.equal(res.status, 200);
  const { kart } = (await res.json()) as { kart: OpCard };
  assert.equal(kart.id, "kart-1");
  const [p] = w.planlanan;
  assert.equal(p.islem, "kasadan_cikan_ekle");
  assert.equal(p.scope, "marina");
  assert.equal(p.userId, 1);
  assert.equal(OP_INPUTS.kasadan_cikan_ekle.safeParse(p.girdi).success, true, JSON.stringify(p.girdi));
  assert.equal(p.girdi.fisFotografi, 7);
  assert.equal(p.girdi.harcamalaraYaz, true);
  assert.equal("sube" in p.girdi, false);

  const h = dunya({ ekran: "tuzla" });
  await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama", kategori: "Temizlik", tutar: 250 }), h.deps);
  const [q] = h.planlanan;
  assert.equal(q.islem, "harcama_ekle");
  assert.equal(q.scope, "tuzla");
  assert.equal(OP_INPUTS.harcama_ekle.safeParse(q.girdi).success, true, JSON.stringify(q.girdi));
  assert.deepEqual({ kategori: q.girdi.kategori, tutar: q.girdi.tutar, tarih: q.girdi.tarih, odemeSekli: q.girdi.odemeSekli, fisFotografi: q.girdi.fisFotografi }, { kategori: "Temizlik", tutar: 250, tarih: "2026-12-05", odemeSekli: "nakit", fisFotografi: 7 });

  // Fatura kasadan çıkanda Aylık harcamalar'a yazılmaz (Paraşüt'ten gelir); ileri tarihli fiş kasa gününe
  const fatura = belgeTaslakGirdisi("kasadan_cikan", { fotoId: 9, okuma: { ...OKUMA, docType: "fatura" }, kasaGunu: "2026-12-05", varsayilanKategori: "Mutfak" });
  assert.ok(fatura.ok && fatura.girdi.harcamalaraYaz === false && fatura.girdi.belge === "fatura");
  const ileri = belgeTaslakGirdisi("harcama", { fotoId: 9, okuma: { ...OKUMA, values: { ...OKUMA.values, receiptDate: "2026-12-09" } }, kasaGunu: "2026-12-05", varsayilanKategori: "Mutfak" });
  assert.ok(ileri.ok && ileri.girdi.tarih === "2026-12-05");
  // Kart açılamazsa (rapor girilmiş gün…) planOp'un Türkçe metni 409
  const red = dunya({ ekran: "tuzla", planHata: "Tuzla kasasının raporu girilmiş." });
  const rr = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), red.deps);
  assert.equal(rr.status, 409);
  assert.equal(((await rr.json()) as { hata: string }).hata, "Tuzla kasasının raporu girilmiş.");
});

test("onaysız yazım yok: uç ve bağımlılıkları kayıt yazmaz; kart yalnız planOp, yazım yalnız kartın Onayla'sı", () => {
  for (const f of ["src/server/asistan-ses/belge.ts", "src/server/asistan-ses/belge-varsayilan.ts", "src/app/api/asistan-ses/belge/route.ts", "src/lib/asistan-ses/belge.ts", "src/components/panel/assistant/belge-onizleme.tsx"]) {
    const s = kod(f);
    assert.doesNotMatch(s, /\.(insert|update|delete)\(/, `${f}: veritabanına yazmaz`);
    assert.doesNotMatch(s, /@\/server\/actions\/|confirmOp|confirmAssistantOp|saveCashOut|saveExpenseEntry/, `${f}: onay ya da kayıt eylemi çağırmaz`);
  }
  const deps = kod("src/server/asistan-ses/belge-varsayilan.ts");
  assert.match(deps, /import \{ planOp \} from "@\/server\/assistant-ops\/plan";/);
  assert.match(deps, /import \{ chatReceipt \} from "@\/server\/assistant-ops\/receipt";/);
  assert.match(deps, /planOp\(\{ id: userId, role: "admin" \}, islem, girdi, \{ scope, dil \}\)/);
  // Ajanın araç ucu onay kartına uzanmaz (bağımlılıkları ayrı dosyada)
  assert.doesNotMatch(read("src/server/asistan-ses/varsayilan.ts"), /belge-varsayilan|assistant-ops/);
  // Kartın Onayla'sı mevcut bileşen (op-card.tsx); sekme kartı OpCardView ile çizer
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  // Belgenin kartı oturuma bildirilir (sorusu son soru sayılır) ama sözle onaylanmaz: tests/asistan-ses-p3-sonsoru.test.ts
  assert.match(sekme, /<OpCardView key=\{s\.state\.card\.id\} state=\{s\.state\} onChange=\{kartDegisti\} kumanda=\{kumanda\} \{\.\.\.\(s\.is \? \{ ipucu:/, "sözle onay ipucu yalnız görüşmenin kartında");
  assert.match(sekme, /status: "pending" as const/, "kart onay bekler");
});

// ---------------------------------------------------------------- Okuma hattı

test("okuma hattı: yeni yapay zekâ yolu yok; yükleme /api/foto (tür fis, oku=1), sınırlar ve hata metinleri oradaki", () => {
  for (const f of ["src/server/asistan-ses/belge.ts", "src/server/asistan-ses/belge-varsayilan.ts", "src/app/api/asistan-ses/belge/route.ts"]) {
    const s = kod(f);
    assert.doesNotMatch(s, /@\/server\/ai\/|extractImage|anthropic|readPhotoFor|savePhoto/i, `${f}: yapay zekâ ya da fotoğraf kaydı yok`);
  }
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(sekme, /const r = await foto\.upload\(file, \{ kind: "fis", day: businessDate\(\), read: true \}\);/, "panelin yükleme kancası (usePhotoUpload → /api/foto)");
  assert.match(sekme, /\{foto\.phase\.kind !== "idle" \? <PhotoStatus phase=\{foto\.phase\}/, "yüklemenin aşama ve hata metni aynen");
  assert.match(sekme, /const onizleme = r\.readError && !on\.veri\.onizleme\.okundu \? \{ \.\.\.on\.veri\.onizleme, hata: r\.readError \} : on\.veri\.onizleme;/, "okuma hatası (sınır, servis) aynen");
  // /api/foto ve readPhotoFor aynı yol: tür ve boyut denetimi orada. Sesli sekme ekranın şubesini (`sube`) göndermez
  // (yukarıdaki yükleme satırı): okuması bugünkü gibi; alanı yalnız Panel asistanının sohbeti gönderir
  assert.match(read("src/app/api/foto/route.ts"), /out = await readPhotoFor\(kind, \{ photoId: id, bytes, contentType: mime, day: day!, me, dil: await istekDili\(\), \.\.\.\(typeof sube === "string" && sube \? \{ ekranSubesi: sube \} : \{\}\) \}\);/);
});

test("okuma hattı hataları: fiş eklenemiyorsa 409 ve metni aynen; okunamadıysa önizleme nedenle, tutar yazılınca kart; ağ ve 404 metni", async () => {
  const gone = "Fiş fotoğrafı bulunamadı ya da süresi doldu; fotoğrafı yeniden ekleyin.";
  const w = dunya({ fis: { ok: false, hata: gone } });
  const res = await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps);
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { hata: string }).hata, gone);

  const okunamadi: BelgeFisi = { ok: true, reading: null, categoryName: null, itemCount: 0, cashDay: "2026-12-05" };
  const o = dunya({ fis: okunamadi, ekran: "tuzla" });
  const on = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), o.deps)).json()) as { onizleme: BelgeOnizleme };
  assert.equal(on.onizleme.okundu, false);
  assert.ok(on.onizleme.hata);
  assert.equal(on.onizleme.kalem, 0);
  const tutarsiz = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), o.deps);
  assert.equal(tutarsiz.status, 409);
  assert.match(((await tutarsiz.json()) as { hata: string }).hata, /Tutar okunamadı/);
  assert.equal(o.planlanan.length, 0);
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan", tutar: 120 }), o.deps)).status, 200);
  assert.equal(o.planlanan[0].girdi.belge, "fis");
  // Harcama kategorisiz açılmaz
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama", tutar: 120 }), o.deps)).status, 409);

  // İstemci: 404 kapalı, ağ hatası, sunucunun metni
  assert.match(belgeHataMetni(404, { hata: "x" }), /kapalı/);
  assert.match(belgeHataMetni(0, null), /Bağlantı kurulamadı/);
  assert.equal(belgeHataMetni(409, { hata: gone }), gone);
  const ag = await belgeIste(async () => {
    throw new Error("ağ");
  }, { islem: "onizle", fotoId: 1 });
  assert.equal(ag.ok, false);
  const kapali = await belgeIste(async () => Response.json({ error: "not_found" }, { status: 404 }), { islem: "onizle", fotoId: 1 });
  assert.ok(!kapali.ok && /kapalı/.test(kapali.metin));
});

// ---------------------------------------------------------------- Tuzla ve Marina

test("şube: Tuzla ve Marina ayrı; ekran hangi şubedeyse kart o şubeye; iki şubeli Tümü'de kart yok", async () => {
  for (const [ekran, beklenen] of [
    ["tuzla", "tuzla"],
    ["marina", "marina"],
  ] as const) {
    const w = dunya({ ekran });
    const on = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps)).json()) as { onizleme: BelgeOnizleme };
    assert.equal(on.onizleme.sube, ekran === "tuzla" ? "Tuzla" : "Marina");
    await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), w.deps);
    await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama" }), w.deps);
    assert.deepEqual(
      w.planlanan.map((p) => p.scope),
      [beklenen, beklenen],
    );
  }
  // Tarayıcının gönderdiği ekran şubesi çerezdekinin önüne geçer
  const g = dunya({ ekran: "tuzla" });
  await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan", sube: "marina" }), g.deps);
  assert.equal(g.planlanan[0].scope, "marina");
  // Tümü: kart hazırlanmaz, önizleme şubesiz
  const t = dunya({ ekran: "hepsi" });
  const tr = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), t.deps);
  assert.equal(tr.status, 409);
  assert.equal(((await tr.json()) as { hata: string }).hata, BELGE_METINLERI.subeSec);
  assert.equal(t.planlanan.length, 0);
  assert.equal(((await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), t.deps)).json()) as { onizleme: BelgeOnizleme }).onizleme.sube, null);
  // Yalnız etkin fiziksel şube
  assert.equal(belgeSubesi("hepsi", "online", SUBELER).sube, null);
  assert.equal(belgeSubesi("hepsi", "eski", SUBELER).sube, null);
  assert.equal(belgeSubesi(["tuzla", "marina"], "tuzla", SUBELER).sube, null);
  assert.equal(belgeSubesi("hepsi", "hepsi", SUBELER).not, BELGE_METINLERI.subeSec, "iki şubeli Tümü: şube sorulur");
});

test("şube: tek şubeli kurulumda (seçici çizilmez) Tümü o şube; iki şubeli Tümü'de kart yok", async () => {
  // Tek etkin fiziksel şube (Marina kapalı, çevrimiçi kanal kasa değil): Tümü → Tuzla, önizleme ve kart
  const tek = [sube("tuzla", "Tuzla"), sube("marina", "Marina", "fiziksel", false), sube("online", "Çevrimiçi", "online")];
  const w = dunya({ ekran: "hepsi" });
  w.deps.subeler = async () => tek;
  const on = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), w.deps)).json()) as { onizleme: BelgeOnizleme };
  assert.equal(on.onizleme.sube, "Tuzla");
  assert.equal(on.onizleme.subeNotu, null);
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), w.deps)).status, 200);
  assert.equal(w.planlanan[0].scope, "tuzla");
  // Tek şube Marina olan kurulum da aynı kural
  const m = dunya({ ekran: "hepsi" });
  m.deps.subeler = async () => [sube("tuzla", "Tuzla", "fiziksel", false), sube("marina", "Marina")];
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama" }), m.deps)).status, 200);
  assert.equal(m.planlanan[0].scope, "marina");
  // İki etkin şube: Tümü'de kart yok, önizleme nedeni söyler
  const iki = dunya({ ekran: "hepsi" });
  const o2 = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), iki.deps)).json()) as { onizleme: BelgeOnizleme };
  assert.equal(o2.onizleme.sube, null);
  assert.equal(o2.onizleme.subeNotu, BELGE_METINLERI.subeSec);
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), iki.deps)).status, 409);
  assert.equal(iki.planlanan.length, 0);
});

test("şube (P6): Tümü'nün tek kasa kuralı ana para birimindeki kasalarla; başka para birimli şubede önizleme de kart da yok, tutar yok", async () => {
  const ke = { ...sube("nairobi", "Nairobi"), country: "KE", currency: "KES" } as BranchRow;
  // Türk lirası tek kasa (Marina kapalı) + Nairobi: Tümü → Tuzla (yabancı şube "tek şube"yi bozmaz)
  const tek = [sube("tuzla", "Tuzla"), sube("marina", "Marina", "fiziksel", false), ke];
  assert.equal(belgeSubesi("hepsi", "hepsi", tek).sube?.id, "tuzla");
  const w = dunya({ ekran: "hepsi" });
  w.deps.subeler = async () => tek;
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama" }), w.deps)).status, 200);
  assert.equal(w.planlanan[0].scope, "tuzla");
  // İki Türk lirası kasası + Nairobi: şube sorulur, soru Nairobi'yi saymaz
  assert.equal(belgeSubesi("hepsi", "hepsi", [...SUBELER, ke]).not, BELGE_METINLERI.subeSec);
  // Şubelerle sınırlı yöneticinin "Tümü"sü (küme) aynı kuralla: tek kasası varsa o, birden çoksa sorulur; deneme şubesi ondan ayrı sayılmaz
  const kanalli = [SUBELER.find((b) => b.id === "marina")!, SUBELER.find((b) => b.id === "online")!];
  assert.equal(belgeSubesi("hepsi", kumeKapsami(["marina", "online"], false), kanalli).sube?.id, "marina");
  assert.equal(belgeSubesi("hepsi", kumeKapsami(["tuzla", "marina"], false), SUBELER).not, BELGE_METINLERI.subeSec);
  assert.equal(belgeSubesi(["tuzla"], kumeKapsami(["tuzla", "marina"], false), SUBELER).sube?.id, belgeSubesi(["tuzla"], "hepsi", SUBELER).sube?.id);
  // Nairobi seçili: önizleme ve iki kart 409, kapalı metin; fiş okunsa da kart planlanmaz, yanıtta rakam yok
  const n = dunya({ ekran: "nairobi" });
  n.deps.subeler = async () => [...SUBELER, ke];
  for (const [govde, ad] of [
    [{ islem: "onizle", fotoId: 7 }, "harcama kartı"],
    [{ islem: "taslak", fotoId: 7, tur: "harcama" }, "harcama kartı"],
    [{ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }, "kasadan çıkan kartı"],
  ] as const) {
    const res = await belgeIstegi(istek(govde), n.deps);
    assert.equal(res.status, 409);
    const j = (await res.json()) as { hata: string };
    assert.equal(j.hata, `Nairobi başka para birimiyle (KES) çalışıyor; ${ad} henüz bu para biriminde hazırlanamıyor.`);
    assert.doesNotMatch(JSON.stringify(j), /\d|₺|\bTL\b/);
  }
  assert.equal(n.planlanan.length, 0);
});

test("şube: deneme modunda kayıt yalnız deneme şubesine; ekranda başka şube seçiliyse kart yok; deneme şubesi kasa değilse ayrı ileti", async () => {
  // Deneme Marina, ekran Marina ya da Tümü: kart Marina'ya, önizleme deneme notunu gösterir
  for (const ekran of ["marina", "hepsi"]) {
    const d = dunya({ ayar: DENEME_MARINA, ekran });
    const on = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), d.deps)).json()) as { onizleme: BelgeOnizleme };
    assert.equal(on.onizleme.sube, "Marina");
    assert.equal(on.onizleme.subeNotu, belgeDenemeNotu("Marina"));
    assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), d.deps)).status, 200);
    assert.equal(d.planlanan[0].scope, "marina", ekran);
  }
  // Deneme Marina, ekran Tuzla: Tuzla fişi Marina kasasına yazılmasın (ret, kart yok)
  const t = dunya({ ayar: DENEME_MARINA, ekran: "tuzla" });
  const on = (await (await belgeIstegi(istek({ islem: "onizle", fotoId: 7 }), t.deps)).json()) as { onizleme: BelgeOnizleme };
  assert.equal(on.onizleme.sube, null);
  assert.equal(on.onizleme.subeNotu, belgeDenemeFarkli("Marina"));
  const tr = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), t.deps);
  assert.equal(tr.status, 409);
  assert.equal(((await tr.json()) as { hata: string }).hata, belgeDenemeFarkli("Marina"));
  assert.equal(t.planlanan.length, 0);
  // Deneme Tuzla, ekran Marina: aynı kural ters yönde
  const ters = dunya({ ayar: { ...DENEME_MARINA, denemeSubesi: "tuzla" }, ekran: "marina" });
  assert.equal((await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama" }), ters.deps)).status, 409);
  assert.equal(ters.planlanan.length, 0);
  // Deneme şubesi çevrimiçi kanal: seçiciyle çözülmez, ayrı ileti
  const kanal = dunya({ ayar: { ...DENEME_MARINA, denemeSubesi: "online" }, ekran: "hepsi" });
  const kr = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), kanal.deps);
  assert.equal(kr.status, 409);
  assert.equal(((await kr.json()) as { hata: string }).hata, BELGE_METINLERI.denemeSubesiKullanilamaz);
  assert.equal(kanal.planlanan.length, 0);
});

test("kategori: önizlemede \"Seçilmedi\" (null) önerilen kategoriye düşmez; alan yoksa önerilen", async () => {
  const w = dunya({ ekran: "tuzla" });
  await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan", kategori: null }), w.deps);
  const [p] = w.planlanan;
  assert.equal("kategori" in p.girdi, false);
  assert.equal(p.girdi.harcamalaraYaz, false, "kategorisiz kasadan çıkan Aylık harcamalar'a yazılmaz");
  assert.equal(OP_INPUTS.kasadan_cikan_ekle.safeParse(p.girdi).success, true);
  await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "kasadan_cikan" }), w.deps);
  assert.equal(w.planlanan[1].girdi.kategori, "Mutfak", "alan yoksa önerilen");
  const h = await belgeIstegi(istek({ islem: "taslak", fotoId: 7, tur: "harcama", kategori: null }), w.deps);
  assert.equal(h.status, 409, "harcama kartı kategori ister");
  assert.equal(w.planlanan.length, 2);
  // İstemci boş seçimi açıkça gönderir
  assert.match(kod("src/components/panel/assistant/sesli-asistan.tsx"), /\n\s*kategori: secim\.kategori,/);
});

test("tutar: panelin ortak ayrıştırıcısı ve kuruş yuvarlaması (\"1.250\" bin, \"245,50\" ondalık)", () => {
  assert.equal(tutarOku("1.250"), 1250);
  assert.equal(tutarOku("245,50"), 245.5);
  assert.equal(tutarOku("1.250,75 ₺"), 1250.75);
  assert.equal(tutarOku("12,345"), 12.35);
  assert.equal(tutarOku(""), null);
  assert.equal(tutarOku("0"), null);
  assert.equal(tutarOku("abc"), null);
});

test("ekran: önizleme belgeye bağlı anahtarla çizilir; kartın süresi dolunca ya da sunucu 'expired' derse düğmeler geri gelir", () => {
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(sekme, /<BelgeOnizlemeKarti\s+key=\{`belge-\$\{s\.onizleme\.fotoId\}`\}/);
  assert.match(sekme, /next\.status === "cancelled" \|\| next\.status === "failed" \|\| next\.status === "expired"/);
  assert.match(sekme, /const kalan = kartinKalani\(kart\.expiresAt\);/);
});

// ---------------------------------------------------------------- ElevenLabs'e giden metin

test("ElevenLabs: yalnız özet metin; dosya, görsel, tutar, tarih, yer adı ve kalem adı gitmez", () => {
  const metinler = [belgeOzeti({ tur: "okundu", kalem: 3 }), belgeOzeti({ tur: "okundu", kalem: 0 }), belgeOzeti({ tur: "okunamadi" }), belgeOzeti({ tur: "taslak" })];
  assert.match(metinler[0], /belge okundu, önizleme ekranda, 3 kalem/);
  assert.doesNotMatch(metinler[1], /kalem/);
  for (const m of metinler) {
    assert.doesNotMatch(m, /₺|TL\b|\d+[.,]\d+|Migros|süt|data:|base64|blob:|https?:|\/api\//i, m);
    assert.ok(m.length < 300);
  }
  // Kalem sayısı tam sayıya ve 999'a sınırlı; başka alan geçmez (tür yalnız tur ve kalem alır)
  assert.doesNotMatch(belgeOzeti({ tur: "okundu", kalem: 245.5 }), /245/);
  assert.match(belgeOzeti({ tur: "okundu", kalem: 5000 }), /999 kalem/);
  const sahte = { tur: "okundu", kalem: 2, tutar: 245.5, yer: "Migros Gizli Mağaza", fotoId: 7 } as unknown as Parameters<typeof belgeOzeti>[0];
  assert.doesNotMatch(belgeOzeti(sahte), /245|Migros|7\b/);

  // Ajana giden bağlam tek kapıdan: belgenin özeti ve yanıt dili (sabit metin); olaylar yalnız tur ve kalem
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(kod("src/lib/asistan-ses/ajan-kapisi.ts"), /const baglam = x\.tur === "belge" \? belgeOzeti\(x\.olay\) : YANIT_DILI_BAGLAMI\[x\.dil\];/);
  assert.deepEqual([...sekme.matchAll(/\bajanaGonder\(([^)]*)\)/g)].map((m) => m[1]), ["g, x, simdiki(", 'g, { tur: "yanitDili", dil: yeni }, yeni', 'g, { tur: "belge", olay }'], "ajana giden üç yol");
  for (const m of sekme.matchAll(/ajanaBildir\(([^;]*)\);/g)) assert.doesNotMatch(m[1], /tutar|yer|neAlindi|fotoId|photo|tarih|fisNo|kategori/, m[1]);
  assert.match(sekme, /if \(!g\) return;\s*try \{\s*ajanaGonder\(g, \{ tur: "belge"/, "görüşme kapalıyken hiçbir şey gönderilmez");
  // Önizleme bileşeni ve istemci yardımcıları ElevenLabs'e dokunmaz
  for (const f of ["src/components/panel/assistant/belge-onizleme.tsx", "src/lib/asistan-ses/belge.ts", "src/components/panel/assistant/op-card.tsx"]) {
    assert.doesNotMatch(read(f), /@elevenlabs\/client|sendContextualUpdate\(|sendUserMessage\(/, f);
  }
});

// ---------------------------------------------------------------- Ekran ve dışarıya satış

test("ekran: ataş düğmesi yalnız yöneticide; sekme yoksa (ELEVENLABS_API_KEY yok) dosya ekleme de yok; çekirdekte işletme adı geçmez", () => {
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(sekme, /const belgeAcik = sesli\.rol === "admin";/);
  assert.match(sekme, /\{belgeAcik \? \(\s*<>\s*(\{\}\s*)?<button/);
  assert.match(sekme, /if \(!file \|\| foto\.busy \|\| !belgeAcik\) return;/);
  assert.match(sekme, /aria-label="Belge ekle"/);
  // Sekme yalnız sunucu izin verdiyse çizilir (sesli doluysa); dosya ekleme sekmenin içinde
  assert.match(kod("src/components/panel/assistant/panel-assistant.tsx"), /\{sesli && sesliYuklendi \? \([\s\S]*?branch=\{branch\}/);
  assert.match(kod("src/server/asistan-ses/belge.ts"), /const ayar = deps\.env\.ELEVENLABS_PANEL_AGENT_ID\?\.trim\(\) \? await asistanSesAyariOku\(deps\.env, deps\.ayar\) : null;/);
  for (const f of ["src/server/asistan-ses/belge.ts", "src/server/asistan-ses/belge-varsayilan.ts", "src/lib/asistan-ses/belge.ts", "src/components/panel/assistant/belge-onizleme.tsx", "src/app/api/asistan-ses/belge/route.ts"]) {
    assert.doesNotMatch(read(f), /affogato/i, f);
  }
  // Belge (README uç tablosu) ve sürüm notu
  assert.match(read("README.md"), /`\/api\/asistan-ses\/belge`/);
  assert.match(read("docs/ASISTAN-SES.md"), /^### Dosya ekleme \(belge okuma, PEL-3b\)$/m);
});

test("belgeOnizlemesi: okunamayan okumada değer yok, uyarı yok; kalem yalnız okunduysa", () => {
  const o = belgeOnizlemesi({ fotoId: 3, reading: { ...OKUMA, ok: false, error: "Fotoğraf bulanık." }, categoryName: null, itemCount: 4, cashDay: "2026-12-05", sube: "Tuzla", kategoriler: [] });
  assert.equal(o.okundu, false);
  assert.equal(o.hata, "Fotoğraf bulanık.");
  assert.equal(o.tutar, null);
  assert.equal(o.kalem, 0);
  assert.deepEqual(o.uyarilar, []);
});
