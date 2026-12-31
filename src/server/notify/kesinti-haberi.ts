import "server-only";

import { sql } from "drizzle-orm";

import { esc, FONT } from "@/lib/email-kit";
import { trClock } from "@/lib/job-health";
import { kesintiHaberiMetin } from "@/lib/kesinti-haberi-metin";
import { KAPALI_KODLARI } from "@/lib/uyari/siniflandir";
import { uyariMetin } from "@/lib/uyari/uyari-metin";
import type { KapaliSinifi } from "@/lib/veritabani-kapali";
import { appUrl } from "@/server/auth/tokens";
import { createDb } from "@/server/db";
import { baglantiSinifi } from "@/server/db/kapali";

import { emailLayout } from "./digest-template";
import { resolveFrom, sendEmail } from "./resend";

/**
 * Panel veritabanına ulaşamayınca sahibe giden haber (docs/BILDIRIMLER.md › Veritabanı kapanınca haber). Bildirimlerin alıcıları ve
 * dili de veritabanında durduğu için kapalıyken hiçbir haber gitmiyordu (27 Aralık 2026'da panel sekiz saat kapalı kaldı): adres
 * ortamdan (`KESINTI_EPOSTA`) okunur, yoksa hiçbir şey yapılmaz. Kendi zamanlayıcısı yok: kasanın 10 dakikada bir gelen bağlantı
 * sorusu ve sabah işi veritabanına ulaşamayınca başlatır.
 *
 * Günde en çok bir e-posta: süreç o gün gönderdiğini bilir, başka süreç de aynı gün anahtarıyla (`idempotencyKey`) ikincisini çıkaramaz.
 * Gidip gitmediği belli olmayan gönderim gitmiş sayılmaz: sonraki soru yeniden dener, anahtar aynı olduğu için ikinci e-posta çıkmaz.
 * Nedeni değiştiği için sağlayıcı anahtarı geri çevirirse o günün haberi çıkmıştır. Kısa kopma haber değildir: biraz bekleyip yeniden bakar
 */
export const YENIDEN_BAKMA_MS = 30_000;
/** Bağlantıyı alıp yanıt vermeyen veritabanı bu kadar beklenir; sabah işinin göndermeye süresi kalsın */
export const BAKMA_SINIRI_MS = 10_000;

/** Sağlık ucunun yanıtında açık veritabanı (src/app/api/health/route.ts) */
const ACIK = '"db":"up"';

export type KesintiSonucu = "gitti" | "gitmedi" | "acildi" | "bugun-gitti" | "suruyor" | "adres-yok";

interface KesintiIo {
  bekle: (ms: number) => Promise<void>;
  /** Veritabanı şimdi kapalıysa nedeni, açıksa null */
  sinif: () => Promise<KapaliSinifi | null>;
  gonder: typeof sendEmail;
  simdi: () => Date;
}

/** Veritabanı şimdi kapalıysa nedeni, açıksa null; sınırda yanıt gelmediyse "yanıt yok" */
export async function simdikiSinif(sor: () => Promise<unknown>, sinirMs = BAKMA_SINIRI_MS): Promise<KapaliSinifi | null> {
  const soru = (async () => sor())().then(
    () => null,
    (e: unknown) => baglantiSinifi(e),
  );
  let t: ReturnType<typeof setTimeout> | undefined;
  const sinir = new Promise<KapaliSinifi>((r) => (t = setTimeout(() => r("yanit_yok"), sinirMs)));
  return Promise.race([soru, sinir]).finally(() => clearTimeout(t));
}

/**
 * Kendi bağlantısıyla sorar: paylaşılan havuz o sırada düşen denemeler arasında bekliyor olabilir; sınır dolar, asıl neden (ör. adres)
 * "yanıt yok" diye yazılırdı, yeni açılan veritabanı da kapalı sanılırdı
 */
export async function kendiBaglantisiylaSor(url?: string): Promise<KapaliSinifi | null> {
  let db: ReturnType<typeof createDb> | undefined;
  try {
    return await simdikiSinif(() => (db = createDb(url, 1)).execute(sql`select 1`));
  } finally {
    void db?.$client.end({ timeout: 0 }).catch((e) => console.error("[kesinti] bağlantı kapanmadı:", e));
  }
}

const gercekIo: KesintiIo = {
  bekle: (ms) => new Promise((r) => setTimeout(r, ms)),
  sinif: () => kendiBaglantisiylaSor(),
  gonder: sendEmail,
  simdi: () => new Date(),
};

/** Haberin gittiği gün ve süren deneme (süreç başına) */
let gidenGun = "";
let suruyor = false;

/** Testler için */
export function kesintiHaberiniSifirla(): void {
  gidenGun = "";
  suruyor = false;
}

function alici(): string | null {
  const v = process.env.KESINTI_EPOSTA?.trim() ?? "";
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v) ? v : null;
}

/** Hata fırlatmaz (yanıttan sonra ya da sabah işinin yanında çalışır). `sonAn`: gönderimin son anı (Date.now() cinsinden) */
export async function kesintiHaberi(o: { bekleMs?: number; sonAn?: number } = {}, io: KesintiIo = gercekIo): Promise<KesintiSonucu> {
  const kime = alici();
  if (!kime) return "adres-yok";
  if (gidenGun === trClock(io.simdi()).day) return "bugun-gitti";
  if (suruyor) return "suruyor";
  suruyor = true;
  try {
    await io.bekle(o.bekleMs ?? YENIDEN_BAKMA_MS);
    const sinif = await io.sinif();
    if (sinif === null) return "acildi";
    const gun = trClock(io.simdi()).day;
    const r = await io.gonder({ from: resolveFrom(), to: [kime], ...kesintiEpostasi(sinif, gun), idempotencyKey: `panel-kesinti-${gun}` }, { deadlineAt: o.sonAn });
    if (!r.ok && !r.anahtarKullanildi) {
      console.error("[kesinti] haber gitmedi:", r.error);
      return "gitmedi";
    }
    gidenGun = gun;
    return "gitti";
  } catch (e) {
    console.error("[kesinti] haber", e);
    return "gitmedi";
  } finally {
    suruyor = false;
  }
}

/** Metni: ne oldu, kasalar ne yapıyor, ne yapılır. Alıcının dili de veritabanında olduğu için Türkçedir */
export function kesintiEpostasi(sinif: KapaliSinifi, gun = trClock(new Date()).day): { subject: string; html: string; text: string } {
  const kod = KAPALI_KODLARI[sinif];
  const m = kesintiHaberiMetin("tr");
  const { baslik } = uyariMetin("tr").kod[kod];
  // Ekrandaki neden, bu iki sınıfta kişinin yarıda kalan işleminden söz eder; e-postayı okuyanın işlemi yoktur
  const neden = sinif === "yanit_yok" || sinif === "baska" ? m.neden[sinif] : uyariMetin("tr").kod[kod].neden;
  const subject = `${baslik} (${kod})`;
  const link = `${appUrl()}/api/health?taze=1`;
  const yap = `${m.neYapilir}: ${m.yap[sinif]}`;
  const p = (metin: string) => `<p style="margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46">${esc(metin)}</p>`;
  const html = emailLayout({
    subject,
    preheader: neden,
    brandSub: m.ustSatir,
    today: gun,
    marka: "asil",
    footer: m.altNot,
    card: `<h1 style="margin:0;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#171717">${esc(subject)}</h1>
    ${p(neden)}
    ${p(m.kasalar)}
    ${p(yap)}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px">
      <tr><td align="center" bgcolor="#171717" style="border-radius:14px;background:#171717">
        <a href="${esc(link)}" style="display:block;padding:15px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:14px">${esc(m.dugme)}</a>
      </td></tr>
    </table>
    ${p(m.dugmeNotu(ACIK))}`,
  });
  return { subject, html, text: [subject, "", neden, m.kasalar, "", yap, "", `${m.dugme}: ${link}`, m.dugmeNotu(ACIK), "", m.altNot].join("\n") };
}
