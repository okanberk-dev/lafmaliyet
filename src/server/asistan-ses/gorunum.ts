import type { BranchRow } from "@/lib/branches";
import type { SesliSekme } from "@/lib/asistan-ses/istemci";

import { asistanSesAyariOku, type AsistanSesAyari } from "./bayrak";
import type { SesKullanici } from "./kapi";
import { oturumIzni } from "./oturum";

/*
 * Ekranın "Sesli asistan" sekmesi görünsün mü (docs/ASISTAN-SES.md › Ekran). Karar oturum ucununkiyle AYNI kurallardan
 * gelir (oturum.ts › oturumIstegi'nin bayrağı ve oturumIzni; bayrak.ts › asistanRoluIzinli, oturumKapsami): ortam
 * değişkenleri ve ajan kimliği tam, Ayarlar'da asistan açık, kişi etkin, personel HİÇBİR koşulda, rol ayarda izinli
 * (deneme modunda yalnız yönetici) ve kapsam kurulabiliyor (deneme modunda deneme şubesi seçili ve etkin). Değilse null:
 * sekme çizilmez, istemciye ElevenLabs kodu hiç gitmez. Saf: veritabanı dışarıdan verilir (gerçeği assistant-gate.tsx).
 *
 * Karar ekranı süslemek içindir; asıl kapı yine oturum ucu ve araç kapısıdır (sekme görünse de uç ayrıca denetler).
 */

export interface GorunumDeps {
  env: Record<string, string | undefined>;
  ayar: () => Promise<AsistanSesAyari>;
  kullanici: (id: number) => Promise<SesKullanici | null>;
  subeler: () => Promise<BranchRow[]>;
}

export async function sesliSekmeKarari(deps: GorunumDeps, userId: number): Promise<SesliSekme | null> {
  // Oturum ucunun bayrağı: ajan kimliği ve "ortam hazır + Ayarlar'da açık"
  if (!deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim()) return null;
  const ayar = await asistanSesAyariOku(deps.env, deps.ayar);
  if (!ayar) return null;
  try {
    let subeler: BranchRow[] = [];
    const izin = await oturumIzni(ayar, await deps.kullanici(userId), async () => (subeler = await deps.subeler()));
    if (!izin.ok) return null;
    const tek = izin.kapsam !== "hepsi" && izin.kapsam.length === 1 ? subeler.find((b) => b.id === izin.kapsam[0]) : undefined;
    return { rol: izin.kullanici.role, mikrofon: ayar.mikrofon, deneme: ayar.deneme, kapsamAdi: tek?.name ?? null };
  } catch (e) {
    // Panelin kabuğu düşmesin: karar okunamazsa sekme yok
    console.error("[asistan-ses] sekme kararı okunamadı", e instanceof Error ? e.name : "hata");
    return null;
  }
}
