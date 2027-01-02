import "server-only";

import { randomUUID } from "node:crypto";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { and, asc, eq, sql } from "drizzle-orm";

import { num } from "@/lib/format"; // dil-sabit: işlem geçmişi
import { logActivity } from "@/server/actions/log";
import { beklenmeyenHata } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";

import { dinlemeSozcukleri, type AyarGrubu } from "./ajan-ayarlari";
import { loadAsistanSesAyari } from "./ayar";
import { asistanSesAyariOku } from "./bayrak";
import type { KullanilanModeller } from "./kurulum";
import { kokGecerli, kurulumEngeli, KURULUM_KILIDI_MS, kurulumKoku, kurulumuKendindenGuncelle, kurulumYetkisi, type DugmeDeps, type KendindenSonuc, type KurulumEngeli, type KurulumKisisi } from "./kurulum-dugmesi";
import { gizliDegistiMi, gizliOzetiOf, KURULUM_KAYDI_ANAHTARI, KURULUM_KILIDI_ANAHTARI, kurulumDurumuOf, kurulumKaydiOf, type KurulumDurumu, type KurulumKaydi } from "./kurulum-kaydi";
import { kurulumTanimi } from "./kurulum-tanimi";
import { sdkIstemcisi } from "./sdk-istemci";

/*
 * Ayarlar › Asistan'daki kurulum düğmesinin gerçek bağımlılıkları (kurulum-dugmesi.ts; docs/ASISTAN-SES.md › Kurulum): SDK
 * istemcisi, panelin adresi, son kurulumun kaydı ve kilidi (integration_state, göç yok), dinleme sözcükleri. API anahtarı
 * yalnız sunucuda; hiçbir yanıta ve günlüğe yazılmaz.
 */

/** Tek ElevenLabs isteğinin en uzun süresi */
const ISTEK_SURESI_SN = 10;

/** Son kurulumun kaydı; yoksa ya da bozuksa null */
export async function kurulumKaydiOku(): Promise<KurulumKaydi | null> {
  const [row] = await getDb().select().from(s.integrationState).where(eq(s.integrationState.key, KURULUM_KAYDI_ANAHTARI)).limit(1);
  return kurulumKaydiOf(row?.value);
}

async function kayitYaz(k: KurulumKaydi): Promise<void> {
  await getDb()
    .insert(s.integrationState)
    .values({ key: KURULUM_KAYDI_ANAHTARI, value: k })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value: k, updatedAt: new Date() } });
}

/** Kilit: süresi geçmiş kilit devralınır; yalnız alan bırakır. Bırakılamayan kilit süresi dolunca düşer: kurulumun sonucu değişmez */
async function kilitle(): Promise<(() => Promise<void>) | null> {
  const no = randomUUID();
  const simdi = new Date();
  const value = { no, bitis: new Date(simdi.getTime() + KURULUM_KILIDI_MS).toISOString() };
  const alinan = await getDb()
    .insert(s.integrationState)
    .values({ key: KURULUM_KILIDI_ANAHTARI, value })
    .onConflictDoUpdate({
      target: s.integrationState.key,
      set: { value, updatedAt: simdi },
      setWhere: sql`coalesce((${s.integrationState.value}->>'bitis')::timestamptz, 'epoch'::timestamptz) < ${simdi.toISOString()}::timestamptz`,
    })
    .returning({ key: s.integrationState.key });
  if (!alinan.length) return null;
  return async () => {
    await getDb()
      .delete(s.integrationState)
      .where(and(eq(s.integrationState.key, KURULUM_KILIDI_ANAHTARI), sql`${s.integrationState.value}->>'no' = ${no}`))
      .catch((e) => console.error("Sesli asistanın kurulum kilidi bırakılamadı", e instanceof Error ? e.name : "hata"));
  };
}

/** Şube, işletme ve ürün adları (kişi ve tedarikçi adı yok): sığdığı kadar, şubeler önce */
async function sozcukler(): Promise<string[]> {
  const db = getDb();
  const [subeler, urunler, ayar] = await Promise.all([
    db.select({ ad: s.branches.name }).from(s.branches).where(eq(s.branches.active, true)).orderBy(asc(s.branches.sortOrder), asc(s.branches.id)),
    db.select({ ad: s.products.name }).from(s.products).where(eq(s.products.active, true)).orderBy(asc(s.products.id)),
    loadAsistanSesAyari(),
  ]);
  return dinlemeSozcukleri([...subeler.map((x) => x.ad), ayar.isletmeAdi, ...urunler.map((x) => x.ad)]);
}

/** Düğmenin gerçek bağımlılıkları */
export function kurulumDugmesiDeps(): DugmeDeps {
  return {
    env: process.env,
    kok: kurulumKoku(process.env),
    tanim: kurulumTanimi,
    istemci: () => sdkIstemcisi(new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY!.trim(), timeoutInSeconds: ISTEK_SURESI_SN, maxRetries: 1 })),
    sozcukler,
    kayitOku: kurulumKaydiOku,
    kayitYaz,
    kilitle,
    hataYaz: (ayrinti) => {
      const { kod, kayit } = beklenmeyenHata(new Error(ayrinti));
      return { kod, kayit };
    },
    now: () => Date.now(),
  };
}

/**
 * Panelin yeni sürümünden sonra sesli asistanı kendiliğinden günceller (/api/cron/asistan; tetiği src/server/jobs/asistan-guncelleme.ts).
 * Asistan kapalıysa hiçbir şey yapmaz. Yazan çalışma İşlem geçmişi'ne "Sistem" adıyla düşer
 */
export async function asistaniKendindenGuncelle(): Promise<KendindenSonuc> {
  if (!(await asistanSesAyariOku(process.env, loadAsistanSesAyari))) return { durum: "kapali" };
  const r = await kurulumuKendindenGuncelle(kurulumDugmesiDeps());
  // dil-sabit-blok: işlem geçmişi
  if (r.durum === "guncellendi") await logActivity(null, "Asistan ayarı", ["sesli asistanın kurulumu kendiliğinden güncellendi", r.uygulanamayanlar.length ? `${num(r.uygulanamayanlar.length)} ayar uygulanamadı` : null].filter(Boolean).join(" · "), { branchId: null });
  else if (r.durum === "durdu" && r.yazim !== "yok") await logActivity(null, "Asistan ayarı", "sesli asistanın kendiliğinden güncellemesi yarıda kaldı", { branchId: null });
  return r;
}

/** Ayarlar › Asistan'daki kurulum bölümünün verisi (kimlik ve gizli değer yok) */
export interface KurulumKarti {
  durum: KurulumDurumu;
  zaman: string | null;
  kisi: string;
  kullanilan: KullanilanModeller | null;
  uygulanamayan: AyarGrubu[];
  /** Araçların gizli değeri son kurulumdan sonra değişmiş: asistan güncellenene dek panele bağlanamaz */
  gizliDegisti: boolean;
  /** Düğme neden kapalı; açıksa null */
  engel: KurulumEngeli | null;
  /** Düğme yalnız asıl yöneticide */
  yetkili: boolean;
}

/** Kartın durumu: yalnız kayıt ve kodun imzası; ElevenLabs'e istek gitmez */
export async function kurulumKarti(me: KurulumKisisi): Promise<KurulumKarti> {
  const kok = kurulumKoku(process.env);
  const engel = kurulumEngeli(process.env, kok);
  const kayit = await kurulumKaydiOku();
  // Adresi bozuk ortamda imza üretilemez; düğme zaten kapalı
  const gizliOzeti = gizliOzetiOf(process.env.AGENT_TOOL_SECRET);
  const durum = !kokGecerli(kok) ? "kurulmadi" : kurulumDurumuOf(kayit, kurulumTanimi(kok).imza(), process.env.ELEVENLABS_PANEL_AGENT_ID, gizliOzeti);
  const gecerli = durum === "kurulmadi" ? null : kayit;
  return {
    durum,
    zaman: gecerli?.zaman ?? null,
    kisi: gecerli?.kisi ?? "",
    kullanilan: gecerli?.kullanilan ?? null,
    uygulanamayan: gecerli?.uygulanamayan ?? [],
    gizliDegisti: gizliDegistiMi(gecerli, gizliOzeti),
    engel,
    yetkili: kurulumYetkisi(me, process.env),
  };
}
