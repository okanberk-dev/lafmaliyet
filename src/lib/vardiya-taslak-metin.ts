import { cogul } from "@/lib/dil/cogul";
import { hatalariKaydet } from "@/lib/dil/hata";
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
    metinEnCokKarakter: (n) => `The text can be at most ${cogul(n, "character", "characters")}`,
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

/** Yazarak doldurmada servisin yanıt vermediği durumlar (src/server/ai/run.ts): her biri kutuları elle doldurmaya yollar */
export const taslakServisi = katalog("vardiyayı yazarak doldurma servisi", {
  tr: {
    nokey: "Yazarak doldurma bu ortamda kurulu değil; kutuları seçerek doldurun.",
    off: "Yazarak doldurma kapalı (Ayarlar › Fotoğraftan okuma); kutuları seçerek doldurun.",
    timeout: "Yanıt çok uzun sürdü. Yeniden deneyin ya da kutuları seçerek doldurun.",
    connection: "Servise ulaşılamadı. İnterneti kontrol edip yeniden deneyin.",
    rate: "Servis şu an yoğun. Biraz sonra yeniden deneyin.",
    overloaded: "Servis şu an yanıt vermiyor. Biraz sonra yeniden deneyin.",
    auth: "Servisin anahtarı geçersiz (ANTHROPIC_API_KEY); kutuları seçerek doldurun.",
    billing: "Servisin kredisi bitmiş; kutuları seçerek doldurun.",
    toolarge: "Metin çok uzun; kısaltıp yeniden deneyin.",
    badrequest: "Servis isteği kabul etmedi; kutuları seçerek doldurun.",
    refusal: "Bu metin işlenemedi; başka sözcüklerle yazın ya da kutuları seçerek doldurun.",
    incomplete: "Yanıt yarım kaldı. Daha kısa yazıp yeniden deneyin.",
    invalid: "Yanıt anlaşılamadı. Yeniden deneyin ya da kutuları seçerek doldurun.",
    sinir: (sinir: number | string) => `Yazarak doldurmanın bugünkü sınırı doldu (${sinir}); kutuları seçerek doldurun.`,
  },
  en: {
    nokey: "Filling in by writing isn’t set up in this environment; choose the boxes to fill them in.",
    off: "Filling in by writing is off (Settings › Reading from photos); choose the boxes to fill them in.",
    timeout: "The answer took too long. Try again or choose the boxes to fill them in.",
    connection: "The service can’t be reached. Check the internet and try again.",
    rate: "The service is busy right now. Try again shortly.",
    overloaded: "The service isn’t responding right now. Try again shortly.",
    auth: "The service’s key isn’t valid (ANTHROPIC_API_KEY); choose the boxes to fill them in.",
    billing: "The service has run out of credit; choose the boxes to fill them in.",
    toolarge: "The text is too long; shorten it and try again.",
    badrequest: "The service rejected the request; choose the boxes to fill them in.",
    refusal: "This text couldn’t be processed; write it in other words or choose the boxes to fill them in.",
    incomplete: "The answer was cut short. Write something shorter and try again.",
    invalid: "The answer couldn’t be understood. Try again or choose the boxes to fill them in.",
    sinir: (sinir) => `Today’s limit for filling in by writing is used up (${sinir}); choose the boxes to fill them in.`,
  },
});
hatalariKaydet(taslakServisi);
