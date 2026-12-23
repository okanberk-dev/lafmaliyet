import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

/** Vardiyayı yazarak doldurmanın sözleri (src/lib/vardiya-taslak.ts) */
export const taslakMetin = katalog("vardiya taslağı", {
  tr: {
    gecerliBirHaftaSecin: "Geçerli bir hafta seçin",
    neYapilacaginiBirkacSozcukle: "Ne yapılacağını birkaç sözcükle yazın",
    metinEnCokKarakter: (n: string | number) => `Metin en çok ${n} karakter olabilir`,
    birHaftadaEnCok: (n: string | number) => `Bir haftada en çok ${n} kişi planlanır`,
    izin: "İzin",
    saatleriAnlasilamadi: "saatleri anlaşılamadı",
    buSubedeHazirVardiyasi: (ek: string | number) => `bu şubede hazır ${ek} vardiyası yok; saatleri yazın`,
    sabahci: "sabahçı",
    aksamci: "akşamcı",
    birKisiTaninamadiAdini: "Bir kişi tanınamadı; adını listedeki gibi yazın.",
    adiCokUzun: (name: string | number) => `“${name}…” adı çok uzun.`,
    eklenemediBirHaftadaEn: (name: string | number, n: string | number) => `${name} eklenemedi: bir haftada en çok ${n} kişi planlanır.`,
    kutuDegisti: (changed: string | number) => `${changed} kutu değişti`,
    kisiEklendi: (people: string | number) => `${people} kişi eklendi`,
  },
  en: {
    gecerliBirHaftaSecin: "Choose a valid week",
    neYapilacaginiBirkacSozcukle: "Write in a few words what to do",
    metinEnCokKarakter: (n) => `The text can be at most ${n} characters`,
    birHaftadaEnCok: (n) => `At most ${n} people can be planned in a week`,
    izin: "Off",
    saatleriAnlasilamadi: "hours not understood",
    buSubedeHazirVardiyasi: (ek) => `this branch has no ${ek} shift set up; write the hours`,
    sabahci: "morning",
    aksamci: "evening",
    birKisiTaninamadiAdini: "One person wasn’t recognised; write the name as it is on the list.",
    adiCokUzun: (name) => `The name “${name}…” is too long.`,
    eklenemediBirHaftadaEn: (name, n) => `${name} couldn’t be added: at most ${n} people can be planned in a week.`,
    kutuDegisti: (changed) => `${cogul(changed, "box", "boxes")} changed`,
    kisiEklendi: (people) => `${cogul(people, "person", "people")} added`,
  },
});
