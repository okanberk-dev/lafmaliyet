import { z } from "zod";

import type { AracKapsami } from "@/lib/assistant/arac-kapsami";
import { OP_INPUTS, OP_NAMES, OP_SPECS, type OpName, TEK_BASINA } from "@/lib/assistant/op-specs";
import { SORMA_SINIFI } from "@/lib/assistant/sorma-sinifi";
import type { Dil } from "@/lib/dil";

import { soyleMetin } from "./soyle-metin";

/*
 * Sesli asistanın iş yapan araçları (docs/ASISTAN-SES.md › Sesle iş yapma). Saf. Ajan bunları kişinin TARAYICISINDA çağırır;
 * tarayıcı isteği panelin kendi ucuna yollar ve iş yazılı asistanla AYNI zincirden geçer: önizleme → kart → sorma sınıfı → onay
 * → geri al → işlem geçmişi. İkinci dil modeli çağrılmaz.
 *
 * - Doğrudan kart araçları: `hemen` sınıfındaki bütün işler ve en sık iki kez (ya da bir kez) sorulan işler. Ad, açıklama ve
 *   girdi op-specs.ts'ten ÜRETİLİR: burada ikinci bir liste ya da metin yoktur. Modelin notu (`not`) ve fiş fotoğrafı çıkar.
 * - `panelAsistani`: kalan her iş ve çok adımlı istek; yazılı asistana gider, kart ekrana gelir.
 * - `kartDurumu`: açık kartın son durumu. Onaylamaz: onayı kişinin sözünden ya da dokunuşundan tarayıcının kodu işler.
 */

/** Sorularak yapılan işlerden doğrudan araç olanlar (ses ajanında sık geçen sekiz iş); ücret işi buraya giremez (test) */
export const SIK_ISLER = [
  "urun_fiyati_degistir",
  "hammadde_fiyati_degistir",
  "harcama_ekle",
  "kasadan_cikan_ekle",
  "fatura_odendi",
  "zayi_ikram_ekle",
  "mal_girisi_ekle",
  "sayim_miktari",
] as const satisfies readonly OpName[];

/** Doğrudan kart aracı olan işler, kataloğun sırasıyla. Panelin şube görünümü sesle değişmez: görüşme başladığı şubeye bağlıdır */
export const DOGRUDAN_ARACLAR: readonly OpName[] = OP_NAMES.filter((n) => !TEK_BASINA.has(n) && (SORMA_SINIFI[n] === "hemen" || (SIK_ISLER as readonly OpName[]).includes(n)));

export const dogrudanAracMi = (ad: string): ad is OpName => (DOGRUDAN_ARACLAR as readonly string[]).includes(ad);

/** Sese verilmeyen alanlar: modelin serbest notu ve sohbete eklenen fişin kimliği */
export const SESE_KAPALI_ALANLAR: ReadonlySet<string> = new Set(["not", "fisFotografi"]);

export interface OpAracTanimi {
  name: OpName;
  description: string;
  inputSchema: z.ZodObject;
}

// dil-sabit: ajan okur
const SONUC = "soyle cümlesini aynen söyle.";
// dil-sabit: ajan okur
const SINIF_SOZU = {
  hemen: "Son sözde adıyla istendiyse hemen yapılır, değilse kart onay bekler.",
  birKez: "Kart bir kez sorar; onayı sen veremezsin.",
  ikiKez: "Riskli iş: kart iki kez sorar; onayı sen veremezsin.",
  hic: "",
} as const;

/** Açıklamanın sesle ilgisiz cümlesi (fiş fotoğrafı) ve `sube` alanının da söylediği cümle düşer; yazılı asistanın rehberi yerine köprü anılır */
const seseUyarla = (metin: string): string =>
  metin
    .split(/(?<=[.!?])\s+/)
    .filter((c) => !c.includes("fisFotografi") && !c.startsWith("Şube zorunlu:"))
    .join(" ")
    .replaceAll("islem_rehberi", PANEL_ASISTANI_ARACI);

/** Yazılı asistana köprü ve kart durumu araçlarının adı */
export const PANEL_ASISTANI_ARACI = "panelAsistani";
export const KART_DURUMU_ARACI = "kartDurumu";

/** Doğrudan kart araçlarının tanımı: başlık ve açıklama OP_SPECS'ten, girdi OP_INPUTS'tan */
export function opAracTanimlari(): OpAracTanimi[] {
  return DOGRUDAN_ARACLAR.map((name) => {
    const spec = OP_SPECS.find((s) => s.name === name)!;
    const alanlar = Object.entries(OP_INPUTS[name].shape as Record<string, z.ZodType>).filter(([k]) => !SESE_KAPALI_ALANLAR.has(k));
    return {
      name,
      description: `${spec.title}. ${seseUyarla(spec.description)} ${SINIF_SOZU[SORMA_SINIFI[name]]} ${SONUC}`,
      inputSchema: z.object(Object.fromEntries(alanlar)),
    };
  });
}

/**
 * Köprü ve kart durumu: op-specs'te karşılığı olmayan iki araç. Doğrudan kart araçlarının kapsamı kartın eylemindendir
 * (arac-kapsami.ts › kartlarinKapsami), burada yazılmaz
 */
export const KOPRU_TANIMLARI: readonly { name: typeof PANEL_ASISTANI_ARACI | typeof KART_DURUMU_ARACI; kapsam: AracKapsami; description: string; inputSchema: z.ZodObject }[] = [
  {
    name: PANEL_ASISTANI_ARACI,
    kapsam: "kapali",
    // dil-sabit: ajan okur
    description:
      "Kendi aracın olmayan her işi ve birden çok adımlı isteği panelin yazılı asistanına iletir: kişinin son sözü aynen gider, yanıt ve onay kartı ekrana gelir. Maaş, ücret ve vardiya işi sesle yapılmaz. Yanıt yarım dakikayı bulabilir: önce kısaca 'bakıyorum' de. " +
      SONUC,
    inputSchema: z.object({ istek: z.string().min(1).max(500).describe("Kişinin ne istediği, tek cümle (yalnız iz için; iş kişinin kendi sözünden yapılır)") }),
  },
  {
    name: KART_DURUMU_ARACI,
    kapsam: "kapali",
    // dil-sabit: ajan okur
    description:
      "Ekrandaki onay kartının son durumunu okur; HİÇBİR ŞEY onaylamaz. Kişi açık kart için evet, hayır, kesin yap, vazgeç ya da geri al dediğinde bunu çağır: sözü panel kendisi işler, sen yalnız sonucu söylersin. " + SONUC,
    inputSchema: z.object({}),
  },
];

/**
 * Müdürün görüşmesinde iş araçlarının karşılığı: ajan aynıdır ve bu araçları çağırabilir, karşılığı kurulmazsa bağlantı hata
 * verir. Hiçbir istek gitmez, hepsi aynı cümleyi döndürür (yazılı asistan müdüre açıktır: assistant-gate.tsx)
 */
export function yoneticisizAraclar(dil: () => Dil): Readonly<Record<string, (girdi: unknown) => Promise<string>>> {
  const yanit = async () => JSON.stringify({ durum: "yetki_yok", soyle: soyleMetin(dil()).yalnizYonetici });
  return Object.fromEntries([...DOGRUDAN_ARACLAR, PANEL_ASISTANI_ARACI, KART_DURUMU_ARACI].map((ad) => [ad, yanit]));
}
