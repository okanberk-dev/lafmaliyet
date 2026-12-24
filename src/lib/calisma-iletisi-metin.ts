import { katalog } from "@/lib/dil/katalog";

/** Günlük işin ve Paraşüt eşitlemesinin kayda Türkçe yazılan bilinen iletileri (src/lib/calisma-iletisi.ts) */
export const calismaIletisiMetin = katalog("çalışma iletisi", {
  tr: {
    bilinen: {
      kesildi: "Yarıda kesildi (işlev süresi doldu)",
      yaridaKaldi: "İş yarıda kaldı",
      bilinmeyen: "bilinmeyen hata",
      bilinmeyen2: "Bilinmeyen hata",
      bagliDegil: "Paraşüt bağlı değil",
      suruyordu: "Başka bir eşitleme sürüyordu",
      hesapBagliDegil: "Paraşüt hesabı bağlı değil. Ayarlar › Paraşüt entegrasyonu ekranından “Paraşüt hesabını bağla”yı kullanın.",
      sureDoldu: "Süre doldu; eşitleme kaldığı yerden sürecek.",
    },
    /** İngilizcesi bilinmeyen iletinin yerine */
    panelde: "Ayrıntısı panelde",
  },
  en: {
    bilinen: {
      kesildi: "Stopped halfway (the time limit was reached)",
      yaridaKaldi: "The job stopped halfway",
      bilinmeyen: "Unknown error",
      bilinmeyen2: "Unknown error",
      bagliDegil: "Paraşüt isn’t connected",
      suruyordu: "Another sync was already running",
      hesapBagliDegil: "The Paraşüt account isn’t connected. Connect it under Settings › Paraşüt integration.",
      sureDoldu: "The time ran out; the sync will pick up where it left off.",
    },
    panelde: "The details are in the panel",
  },
});
