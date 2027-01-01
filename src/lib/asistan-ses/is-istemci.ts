import { splitFollowups } from "@/lib/assistant/followups";
import { isOpCard } from "@/lib/assistant/ops";
import type { AssistantPage } from "@/lib/assistant/page-context";
import { eventReader, type AssistantEvent, type AssistantTurn } from "@/lib/assistant/protocol";
import { isQuestion } from "@/lib/assistant/question";
import type { Dil } from "@/lib/dil";

import { oturumHataMetni } from "./istemci";
import type { IslemYaniti, KartIstegi, KopruYaniti } from "./is-oturumu";
import { sesHata } from "./ses-metin";

/*
 * Sesli görüşmeden istenen işin tarayıcıdan giden istekleri (docs/ASISTAN-SES.md › Sesle iş yapma): doğrudan kart, yazılı asistana
 * köprü ve ölçüm. Üçü de panelin kendi uçlarıdır (giriş çerezi, aynı köken); ses hizmetine gitmez. Ağ dışarıdan verilir.
 */

export const ISLEM_UCU = "/api/asistan-ses/islem";
export const KOPRU_UCU = "/api/asistan";

/** Sunucunun kabul ettiği en uzun söz */
const SOZ_EN_UZUN = 2000;
const kisalt = (s: string) => s.slice(0, SOZ_EN_UZUN);

const gonder = (fetcher: typeof fetch, url: string, govde: unknown, ek: RequestInit = {}) =>
  fetcher(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde), cache: "no-store", credentials: "same-origin", ...ek });

/** Yanıtın gövdesi; JSON değilse null */
const govdesi = (res: Response): Promise<unknown> =>
  res.json().then(
    (v: unknown) => v,
    () => null,
  );

function islemYaniti(v: unknown): IslemYaniti | null {
  if (!v || typeof v !== "object") return null;
  const y = v as Record<string, unknown>;
  if (y.tur === "kart" && isOpCard(y.kart)) return { tur: "kart", kart: y.kart };
  if (y.tur === "soru" && isQuestion(y.soru)) return { tur: "soru", soru: y.soru, ...(isQuestion(y.sozlu) ? { sozlu: y.sozlu } : {}) };
  if (y.tur === "ret" && typeof y.metin === "string") return { tur: "ret", metin: y.metin, ...(typeof y.sozlu === "string" ? { sozlu: y.sozlu } : {}) };
  if (y.tur === "eksik" && Array.isArray(y.alanlar)) return { tur: "eksik", alanlar: y.alanlar.map(String), ...(typeof y.soyle === "string" ? { soyle: y.soyle } : {}) };
  return null;
}

/** Doğrudan kart. Sunucunun gerekçeli reddi `ret` olur; ulaşılamayan ve bozuk yanıt fırlatır (kart açılmadı) */
export async function kartIste(fetcher: typeof fetch, g: KartIstegi, k: { oturum: string; sube: string | null }): Promise<IslemYaniti> {
  const res = await gonder(fetcher, ISLEM_UCU, { is: "kart", ...k, ...g, soz: kisalt(g.soz), onceki: g.onceki.map(kisalt) });
  const govde = await govdesi(res);
  if (!res.ok) {
    const hata = (govde as { hata?: unknown } | null)?.hata;
    if (typeof hata === "string" && hata.trim()) return { tur: "ret", metin: hata };
    throw new Error(`islem ${res.status}`);
  }
  const y = islemYaniti(govde);
  if (!y) throw new Error("islem yanıtı");
  return y;
}

/** Sonuca geçen süre: düşerse görüşmeyi etkilemez. Yazıldıysa true */
export function olcumGonder(fetcher: typeof fetch, x: { ms: number; hata: boolean }, oturum: string): Promise<boolean> {
  return gonder(fetcher, ISLEM_UCU, { is: "olcum", oturum, ms: Math.min(600_000, Math.round(x.ms)), hata: x.hata }, { keepalive: true }).then(
    (r) => r.ok,
    () => false,
  );
}

/** Önceki sözler yalnız bağlam: yazılı asistan geçmişi soru ve yanıt çifti ister */
// dil-sabit: model okur
const gecmis = (onceki: readonly string[]): AssistantTurn[] => onceki.flatMap((text): AssistantTurn[] => [{ role: "user", text: kisalt(text) }, { role: "assistant", text: "(Sesli görüşmede yanıtlandı.)" }]);

/** Yazılı asistanın akışını sonuna dek okur. Serbest metni yalnız ekrana gider; kartı ve sorusu yapısıyla döner */
export async function kopruIste(
  fetcher: typeof fetch,
  g: Omit<KartIstegi, "arac" | "girdi">,
  k: { oturum: string; page?: AssistantPage },
  dil: Dil = "tr",
  signal?: AbortSignal,
): Promise<KopruYaniti> {
  const y: KopruYaniti = { kart: null, soru: null, metin: "", hata: null, temiz: false };
  const res = await gonder(fetcher, KOPRU_UCU, { message: kisalt(g.soz), history: gecmis(g.onceki), ...(k.page ? { page: k.page } : {}), ...(g.temiz ? { gecmisTemiz: true } : {}), kanal: "ses", oturum: k.oturum }, { signal });
  if (!res.ok || !res.body) {
    const govde = (await govdesi(res)) as { error?: unknown } | null;
    return { ...y, hata: oturumHataMetni(res.status, { hata: govde?.error }, dil) };
  }
  let metin = "";
  let bitti = false;
  let koptu = false;
  const isle = (e: AssistantEvent) => {
    if (e.type === "text") metin += e.text;
    else if (e.type === "card") y.kart = e.card;
    else if (e.type === "question") y.soru = e.question;
    else if (e.type === "done") {
      bitti = true;
      y.temiz = e.temiz === true;
    } else if (e.type === "error") {
      bitti = true;
      y.hata = e.message;
    }
  };
  const olaylar = eventReader();
  const oku = res.body.getReader();
  const coz = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await oku.read();
      if (done) break;
      olaylar.push(coz.decode(value, { stream: true })).forEach(isle);
    }
    olaylar.end().forEach(isle);
  } catch {
    koptu = true;
  }
  // Yarıda kalan akışta o ana kadar gelen kart ve metin ekrana çıkar; kartın onayı değişmez
  if ((koptu || !bitti) && !y.kart) y.hata = sesHata(dil).ag;
  y.metin = splitFollowups(metin, false, dil).body.trim();
  return y;
}
