/**
 * Sesli asistanla iş yapma (docs/ASISTAN-SES.md › Sesle iş yapma), gerçek tarayıcıda ve derlenmiş panelde. Ses hizmeti SAHTEDİR: sunucunun
 * imzalı adres isteği ve tarayıcının bağlantısı bu betikte yanıtlanır, dışarıya istek gitmez. Mikrofon tarayıcının sahte aygıtıdır; kişinin
 * sözü döküm olayı olarak gönderilir.
 *
 * 1. Bilgisayar, açık tema: küçük iş söylenir söylenmez yapılır, "geri al" geri alır. Harcama iki kez sorulur: sesle "evet" yazmaz, sesle
 *    "kesin yap" da yazmaz, ekrandaki Kesin yap yazar.
 * 2. Telefon, koyu tema: aynı kart; yatay taşma yok, kartın ve konuş düğmesinin dokunma yeri en az 44 px; "vazgeç" kartı kapatır.
 * 3. Olay sırası: çift dokunuş tek görüşme açar ve bitince mikrofon kapanır; araya giren sözden sonraki "evet" kartı onaylamaz; yeni
 *    yanıtlar görünür, elle kaydırılan yer bozulmaz; kopup yeniden bağlanınca eski kart "evet" istemez.
 *
 *   createdb lm_ses_e2e
 *   DATABASE_URL=postgres://localhost/lm_ses_e2e npx tsx scripts/predeploy.ts
 *   npx next build
 *   NODE_PATH=<playwright'ın node_modules'ü> E2E_DATABASE_URL=postgres://localhost/lm_ses_e2e npx tsx scripts/asistan-ses-e2e.ts
 *
 * Seçenekler (ortam): E2E_PORT (3957), E2E_KANAL (chrome: kurulu Chrome), E2E_EKRAN (ekran görüntülerinin klasörü).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import postgres from "postgres";

import { addDays, todayTR } from "../src/lib/reminders";

import { ASIL_EPOSTA, durul, girisYap, hazirla, sunucuAc, sunucuKapat, tarayiciAc, type Baglam, type Sayfa } from "./dil-e2e-ortak";
import { isLocalDbUrl } from "./test-db";

const DB_URL = process.env.E2E_DATABASE_URL?.trim() ?? "";
const PORT = Number(process.env.E2E_PORT ?? 3957);
const BASE = `http://localhost:${PORT}`;
const EKRAN = process.env.E2E_EKRAN?.trim() || null;

const hatalar: string[] = [];
let adim = 0;
function denetle(kosul: unknown, metin: string): void {
  adim++;
  console.log(`  ${kosul ? "✓" : "✗"} ${metin}`);
  if (!kosul) hatalar.push(metin);
}
const uyu = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Soket {
  send(m: string): void;
  close(o?: { code?: number; reason?: string }): Promise<void>;
  onClose(f: () => void): void;
  onMessage(f: (m: string | Buffer) => void): void;
}
type SesBaglami = Baglam & { addInitScript(betik: string): Promise<unknown>; routeWebSocket(url: RegExp, f: (ws: Soket) => void): Promise<void> };
type SesSayfasi = Sayfa & { mouse: { move(x: number, y: number): Promise<void>; down(): Promise<void>; up(): Promise<void> } };

/** Sayfanın açtığı mikrofon izleri `window.__izler`de: görüşme bitince hepsi kapanmış olmalı */
const MIKROFON_IZLERI = `window.__izler = [];
const aygit = navigator.mediaDevices;
if (aygit && aygit.getUserMedia) {
  const asil = aygit.getUserMedia.bind(aygit);
  aygit.getUserMedia = async (x) => {
    const akis = await asil(x);
    window.__izler.push(...akis.getTracks());
    return akis;
  };
}`;

/** Ses hizmetinin tarayıcıya konuşan yüzü: görüşmeyi açar, araç çağırır, sonucu bekler */
function sahteAjan() {
  let soket: Soket | null = null;
  let olay = 1;
  let cagri = 0;
  const sonuclar = new Map<string, (r: { durum: string; soyle: string }) => void>();
  const gonder = (o: object) => soket!.send(JSON.stringify(o));
  const baglanti = { baglanan: 0, kapanan: 0 };
  return {
    /** Kaç bağlantı açıldı, kaçı kapandı */
    baglanti,
    /** Ses hizmeti bağlantıyı keser */
    kopar() {
      baglanti.kapanan++;
      return soket!.close({ code: 1011, reason: "deneme" });
    },
    bagla(ws: Soket) {
      soket = ws;
      baglanti.baglanan++;
      ws.onClose(() => void baglanti.kapanan++);
      ws.onMessage((ham) => {
        const m = JSON.parse(String(ham)) as { type?: string; tool_call_id?: string; result?: string };
        if (m.type === "conversation_initiation_client_data")
          gonder({ type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { conversation_id: "conv_e2e", agent_output_audio_format: "pcm_16000", user_input_audio_format: "pcm_16000" } });
        if (m.type === "client_tool_result" && m.tool_call_id) sonuclar.get(m.tool_call_id)?.(JSON.parse(m.result ?? "{}"));
      });
    },
    dokum: (metin: string) => gonder({ type: "user_transcript", user_transcription_event: { user_transcript: metin, event_id: olay++ } }),
    yanit: (metin: string) => gonder({ type: "agent_response", agent_response_event: { agent_response: metin, event_id: olay++ } }),
    arac(ad: string, girdi: object = {}) {
      const id = `cagri-${++cagri}`;
      const sonuc = new Promise<{ durum: string; soyle: string }>((coz, ret) => {
        sonuclar.set(id, coz);
        setTimeout(() => ret(new Error(`${ad}: araç 30 sn'de yanıt vermedi`)), 30_000).unref();
      });
      gonder({ type: "client_tool_call", client_tool_call: { tool_name: ad, tool_call_id: id, parameters: girdi, event_id: olay++ } });
      return sonuc;
    },
  };
}

async function main() {
  if (!isLocalDbUrl(DB_URL)) {
    console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme kişi, ayar ve kayıt yazar.");
    process.exit(2);
  }
  if (EKRAN) mkdirSync(EKRAN, { recursive: true });
  const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
  const parola = randomBytes(18).toString("base64url");
  await hazirla(sql, parola);
  await sql`DELETE FROM asistan_oturumlari`;
  await sql`DELETE FROM reminders WHERE title = 'Çay al'`;
  await sql`DELETE FROM expense_entries WHERE amount = 451`;
  await sql`INSERT INTO integration_state (key, value) VALUES ('asistan.settings', ${sql.json({ enabled: true, deneme: false, denemeSubesi: null, roller: ["admin"], gunlukSinir: 50, mikrofon: true })})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

  // Sunucunun tek dış isteği (imzalı adres) burada yanıtlanır; başka dış adres denemesi hata verir
  const gecici = mkdtempSync(join(tmpdir(), "ses-e2e-"));
  const taklit = join(gecici, "taklit.cjs");
  writeFileSync(
    taklit,
    `const asil = globalThis.fetch;
globalThis.fetch = async (g, o) => {
  const u = new URL(typeof g === "string" ? g : g.url ?? String(g));
  if (u.hostname === "api.elevenlabs.io") return Response.json({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=e2e&token=e2e" });
  if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new Error("dış istek kapalı: " + u.hostname);
  return asil(g, o);
};
`,
  );
  const gizli = () => randomBytes(24).toString("hex");
  Object.assign(process.env, { ELEVENLABS_API_KEY: "e2e", ELEVENLABS_PANEL_AGENT_ID: "agent_e2e", AGENT_TOOL_SECRET: gizli(), AGENT_SESSION_SECRET: gizli(), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --require ${taklit}`.trim() });
  const sunucu = await sunucuAc(process.cwd(), PORT, DB_URL, gizli());
  const tarayici = await tarayiciAc(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]);
  const sayfaHatalari: string[] = [];

  async function gorusme(ad: string, secenek: Record<string, unknown>, is: (s: SesSayfasi, k: Kumanda) => Promise<void>) {
    console.log(`\n${ad}`);
    const b = (await tarayici.newContext({ baseURL: BASE, locale: "tr-TR", permissions: ["microphone"], ...secenek })) as SesBaglami;
    const ajan = sahteAjan();
    await b.routeWebSocket(/api\.elevenlabs\.io/, (ws) => ajan.bagla(ws));
    await b.addInitScript(MIKROFON_IZLERI);
    await b.addCookies([{ name: "laf_sube", value: "tuzla", url: BASE }]);
    const s = (await b.newPage()) as SesSayfasi;
    s.on("pageerror", (e) => sayfaHatalari.push(`${ad}: ${e.message}`));
    await s.goto(`${BASE}/giris`);
    await girisYap(s, ASIL_EPOSTA, parola);
    await s.goto(`${BASE}/panel/bugun`);
    await durul(s);
    await s.evaluate(`[...document.querySelectorAll("button")].find((b) => b.getBoundingClientRect().width > 0 && /asistan/i.test(b.getAttribute("aria-label") ?? b.textContent ?? "")).click()`);
    await s.waitForSelector('[role="tab"]');
    await s.evaluate(`[...document.querySelectorAll('[role="tab"]')].find((t) => /sesli/i.test(t.textContent)).click()`);
    await s.waitForSelector('button[aria-label="Sesli görüşmeyi başlat"]');
    // İki dokunuş tek görüşme açar
    await s.evaluate(`[1, 2].forEach(() => document.querySelector('button[aria-label="Sesli görüşmeyi başlat"]').click())`);
    await s.waitForSelector('button[aria-keyshortcuts="Space Enter"]');
    await uyu(500);
    await is(s, {
      ajan,
      /** Düğmeyi basılı tutar, söyler, bırakır */
      async soyle(metin: string) {
        const [o] = await s.$$('button[aria-keyshortcuts="Space Enter"]');
        const k = (await o.boundingBox())!;
        await s.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
        await s.mouse.down();
        await uyu(900);
        await s.mouse.up();
        ajan.dokum(metin);
        await uyu(150);
      },
      metin: () => s.evaluate<string>(`document.querySelector('[data-component="sesli-asistan"]').innerText`),
      goruntu: (dosya: string) => (EKRAN ? s.screenshot({ path: join(EKRAN, `${dosya}.png`) }) : Promise.resolve()),
    });
    await b.close();
  }
  interface Kumanda {
    ajan: ReturnType<typeof sahteAjan>;
    soyle(metin: string): Promise<void>;
    metin(): Promise<string>;
    goruntu(dosya: string): Promise<unknown>;
  }

  const bugun = todayTR();
  const gun = addDays(bugun, 7);
  const gunAdi = `${Number(gun.slice(8))} ${new Intl.DateTimeFormat("tr-TR", { month: "long", timeZone: "UTC" }).format(new Date(`${gun}T12:00:00Z`))}`;
  const HATIRLATICI = { baslik: "Çay al", tur: "diger", ilkTarih: gun, tekrar: "none" };
  const [{ name: kategori }] = await sql<{ name: string }[]>`SELECT name FROM expense_categories WHERE active AND name LIKE 'Bak%' ORDER BY id LIMIT 1`;
  const HARCAMA = { kategori, tutar: 451, tarih: bugun, odemeSekli: "nakit" };
  const sayi = async (tablo: "hatirlatici" | "harcama") =>
    Number((tablo === "hatirlatici" ? await sql`SELECT count(*) AS n FROM reminders WHERE title = 'Çay al' AND active` : await sql`SELECT count(*) AS n FROM expense_entries WHERE amount = 451`)[0].n);
  const tikla = (s: Sayfa, ad: RegExp) => s.evaluate<boolean>(`(() => { const b = [...document.querySelectorAll('[data-component="sesli-asistan"] button')].find((x) => ${ad}.test(x.textContent.trim()) && !x.disabled); b?.click(); return !!b; })()`);

  try {
    await gorusme("Bilgisayar, açık tema", { viewport: { width: 1280, height: 860 }, colorScheme: "light" }, async (s, k) => {
      denetle(/Tuzla/.test(await k.metin()), "görüşmenin şubesi ekranda yazar");
      await k.soyle(`${gunAdi} için çay al hatırlatıcısı ekle`);
      const r = await k.ajan.arac("hatirlatici_ekle", HATIRLATICI);
      denetle(r.durum === "yapildi" && /^Yapıldı\. /.test(r.soyle), `küçük iş sorulmadan yapıldı: ${r.durum} · ${r.soyle}`);
      denetle((await sayi("hatirlatici")) === 1, "hatırlatıcı veritabanında");
      k.ajan.yanit(r.soyle);
      await uyu(1_200);
      await k.goruntu("1-yapildi");
      await k.soyle("geri al");
      const g = await k.ajan.arac("kartDurumu");
      denetle(g.durum === "geri_alindi" || /^Geri aldım/.test(g.soyle), `"geri al" geri aldı: ${g.durum} · ${g.soyle}`);
      denetle((await sayi("hatirlatici")) === 0, "hatırlatıcı veritabanında kapandı");

      await k.soyle(`bakım için 451 lira harcama ekle`);
      const h = await k.ajan.arac("harcama_ekle", HARCAMA);
      denetle(h.durum === "onay_bekliyor", `harcama önce sorar: ${h.durum} · ${h.soyle}`);
      denetle(!/451/.test(h.soyle), "söylenen cümlede tutar yok");
      denetle(/Henüz yapılmadı/.test(await k.metin()), "kartta Henüz yapılmadı yazar");
      k.ajan.yanit(h.soyle);
      await uyu(1_500);
      await k.goruntu("2-onay");
      await k.soyle("evet");
      const i = await k.ajan.arac("kartDurumu");
      denetle(i.durum === "ikinci_onay_bekliyor", `ilk evet yazmaz, ikinci kez sorar: ${i.durum} · ${i.soyle}`);
      k.ajan.yanit(i.soyle);
      await uyu(2_500);
      await k.goruntu("3-ikinci-onay");
      denetle(
        await s.evaluate<boolean>(`(() => {
          const d = [...document.querySelectorAll('[data-component="sesli-asistan"] button')].find((x) => /^Kesin yap/.test(x.textContent.trim()));
          const l = d.closest(".overflow-y-auto").getBoundingClientRect(), k = d.getBoundingClientRect();
          return k.top >= l.top && k.bottom <= l.bottom;
        })()`),
        "Kesin yap düğmesi yeni satırların altında kalmaz",
      );
      await k.soyle("kesin yap");
      const e = await k.ajan.arac("kartDurumu");
      denetle(e.durum === "ikinci_onay_bekliyor" && (await sayi("harcama")) === 0, `sesle kesin yap para yazmaz: ${e.durum} · ${e.soyle}`);
      denetle(await tikla(s, /^Kesin yap/), "ekrandaki Kesin yap'a dokunuldu");
      for (let i = 0; i < 50 && ((await sayi("harcama")) === 0 || /Kesin yap/.test(await k.metin())); i++) await uyu(200);
      denetle((await sayi("harcama")) === 1, "harcama ekrandan kesinleşti");
      const d = await k.ajan.arac("kartDurumu");
      denetle(d.durum === "yapildi" && !/451/.test(d.soyle), `ajan sonucu karttan öğrenir: ${d.durum} · ${d.soyle}`);
      await k.goruntu("4-kesin");
    });

    await gorusme("Telefon, koyu tema", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: "dark" }, async (s, k) => {
      await k.soyle(`bakım için 451 lira harcama ekle`);
      const h = await k.ajan.arac("harcama_ekle", HARCAMA);
      denetle(h.durum === "onay_bekliyor", `harcama sorulur: ${h.durum}`);
      k.ajan.yanit(h.soyle);
      await uyu(1_500);
      await k.goruntu("5-telefon-onay");
      denetle(await s.evaluate<boolean>("document.documentElement.scrollWidth <= innerWidth"), "yatay taşma yok");
      const kucuk = await s.evaluate<string[]>(
        `[...document.querySelectorAll('[data-component="sesli-asistan"] [data-kart-id] button, [data-component="sesli-asistan"] button[aria-keyshortcuts]')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim() + " " + Math.round(b.getBoundingClientRect().height))`,
      );
      denetle(kucuk.length === 0, `dokunma yerleri en az 44 px${kucuk.length ? `: ${kucuk.join(", ")}` : ""}`);
      await k.soyle("vazgeç");
      const v = await k.ajan.arac("kartDurumu");
      denetle(/^Yapmadım/.test(v.soyle), `"vazgeç" kartı kapatır: ${v.durum} · ${v.soyle}`);
      denetle((await sayi("harcama")) === 1, "yeni harcama yazılmadı");
      await k.goruntu("6-telefon-vazgec");
    });
    await gorusme("Olay sırası", { viewport: { width: 1280, height: 860 }, colorScheme: "light" }, async (s, k) => {
      const liste = (ifade: string) => s.evaluate<number>(`(() => { const l = document.querySelector('[data-component="sesli-asistan"] .overflow-y-auto'); return Math.round(${ifade}); })()`);
      const altta = () => liste("l.scrollHeight - l.scrollTop - l.clientHeight");
      const { baglanti } = k.ajan;
      denetle(baglanti.baglanan === 1, `iki dokunuş tek görüşme açtı: ${baglanti.baglanan}`);

      await k.soyle(`${gunAdi} için çay al hatırlatıcısı eklesek mi acaba`);
      const r = await k.ajan.arac("hatirlatici_ekle", HATIRLATICI);
      denetle(r.durum === "onay_bekliyor", `belirsiz istek sorulur: ${r.durum} · ${r.soyle}`);
      k.ajan.yanit(r.soyle);
      await uyu(1_200);
      for (const soru of ["bugünkü ciro kaç", "ayran için altmış lira öner"]) {
        await k.soyle(soru);
        k.ajan.yanit("Bu uzun bir deneme yanıtıdır. ".repeat(16));
        await uyu(700);
        const px = await altta();
        denetle(px <= 2, `"${soru}": yeni yanıt görünür (altta ${px} px kaldı)`);
      }
      await k.soyle("evet");
      const e = await k.ajan.arac("kartDurumu");
      denetle(e.durum === "onay_bekliyor" && /Çay al/.test(e.soyle) && (await sayi("hatirlatici")) === 0, `araya giren sözden sonraki evet yazmaz, soru yinelenir: ${e.durum} · ${e.soyle}`);

      await liste("(l.scrollTop = 40)");
      // Yinelenen sorunun da okuma payı var: hemen basılan düğmedeki "evet" sayılmaz
      await uyu(1_000);
      const once = await liste("l.scrollTop");
      const [o] = await s.$$('button[aria-keyshortcuts="Space Enter"]');
      const kutu = (await o.boundingBox())!;
      await s.mouse.move(kutu.x + kutu.width / 2, kutu.y + kutu.height / 2);
      await s.mouse.down();
      await uyu(900);
      const basili = await liste("l.scrollTop");
      await s.mouse.up();
      denetle(once === basili, `düğmeye basmak listeyi kaydırmaz: ${once} → ${basili}`);
      k.ajan.dokum("evet");
      await uyu(150);
      const f = await k.ajan.arac("kartDurumu");
      denetle(f.durum === "yapildi" && (await sayi("hatirlatici")) === 1, `yinelenen sorudan sonraki evet yazar: ${f.durum} · ${f.soyle}`);

      const EVET_DER = /"evet" deyin/;
      await k.soyle("bakım için 451 lira harcama ekle");
      await k.ajan.arac("harcama_ekle", HARCAMA);
      await uyu(300);
      denetle(EVET_DER.test(await k.metin()), "açık kart evet ister");
      await k.ajan.kopar();
      await s.waitForSelector('button[aria-label="Sesli görüşmeyi başlat"]');
      await s.click('button[aria-label="Sesli görüşmeyi başlat"]');
      await s.waitForSelector('button[aria-keyshortcuts="Space Enter"]');
      await uyu(1_500);
      const metin = await k.metin();
      denetle(!EVET_DER.test(metin) && /Onayla/.test(metin), "yeniden bağlanınca eski kart evet istemez, ekrandan onaylanır");
      await k.goruntu("7-yeniden-baglandi");
      await tikla(s, /^Görüşmeyi bitir/);
      await s.waitForSelector('button[aria-label="Sesli görüşmeyi başlat"]');
      await uyu(500);
      const izler = await s.evaluate<string[]>("window.__izler.map((t) => t.readyState)");
      denetle(
        baglanti.baglanan === 2 && baglanti.kapanan >= 2 && izler.length > 0 && izler.every((x) => x === "ended"),
        `bitince bağlantılar ve mikrofon kapalı: ${baglanti.kapanan}/${baglanti.baglanan}, izler ${izler.join(", ")}`,
      );
    });
    denetle(sayfaHatalari.length === 0, `sayfada hata yok${sayfaHatalari.length ? `: ${sayfaHatalari.join(" | ")}` : ""}`);
  } finally {
    await tarayici.close();
    await sunucuKapat(sunucu);
    await sql.end();
    rmSync(gecici, { recursive: true, force: true });
  }
  console.log(hatalar.length ? `\n${hatalar.length} hata:\n${hatalar.map((h) => `  - ${h}`).join("\n")}` : `\nTamam: ${adim} denetim.`);
  process.exit(hatalar.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
