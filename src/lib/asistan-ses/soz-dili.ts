import type { Dil } from "@/lib/dil";

import { sadeMetin } from "./istemci-araclari";

/*
 * Kişinin sözü hangi dilde (saf; docs/ASISTAN-SES.md › Yanıtın dili): sesle söylenen cümle panelin değil sözün dilinde kurulur. Sözdeki
 * sözcükler iki dilin günlük sözcükleriyle sayılır. Ürün ve kişi adları iki dilde de aynıdır ve sayılmaz; listelere iki dilde de olan
 * ("on", "bin", "once") ve menü adlarında geçen sözcük ("milk", "house") yazılmaz. Karar yoksa önceki sözün dili sürer.
 */

/** Küçük harfli ham hâlleri. dil-sabit-blok: söz tanıma */
const INGILIZCE: ReadonlySet<string> = new Set(
  (
    "i you we they she my your our their me us them the this that these those what which who when where why how are was were do does did have has had " +
    "will would could should must please thanks thank yes yeah yep yup nope hello hi good morning with without for from into out off up down back over again " +
    "also too only just now today tomorrow yesterday tonight week weeks month months year day days monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april june july august september october november december make mark add remove delete change put take give show tell open close turn " +
    "waste wasted throw threw thrown broke broken spilled spilt dropped finished ran run sold sell sale sales price prices cost costs much many more less " +
    "bigger smaller cheaper last next first paid bill bills invoice invoices cash rent reminder remind postpone push move delay received arrived delivered came " +
    "got get bought buy order count litres liter liters kilos grams piece pieces cup cups bottle bottles box boxes " +
    "one two three four five six seven eight nine eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty " +
    "sixty seventy eighty ninety hundred thousand half quarter dozen done cancel undo sure approve confirm definitely never mind sorry wait right correct " +
    "help need want let lets know think say said about because if than then there here all any some every each both other another same available unavailable " +
    "branch branches business customer customers staff drawer till summary profit revenue income expense expenses spent spend went going gone been be ahead and"
  ).split(" "),
);

/** sadeMetin'den geçmiş hâlleri (şapkasız). dil-sabit-blok: söz tanıma */
const TURKCE: ReadonlySet<string> = new Set(
  (
    "ve bir bu ne neler kac kim hangi hangisi nasil neden niye nerede var yok mi mu icin ile ama cok daha simdi bugun dun yarin aksam sabah hafta gun gunu yil " +
    "evet hayir tamam olur olsun oldu olan olarak yap yapar yapma yapin yaz yazma ekle sil degistir isaretle ertele hatirlat kapat goster soyle anlat ver al geri " +
    "bitti bitmis tukendi kalmadi kaldi geldi gitti gelmedi dokuldu kirildi bozuldu odedim odedik odendi aldim aldik verdim verdik sattim sattik bitir artik " +
    "fiyat fiyati fiyatini tutar tutari liraya kurus lirasi odeme odemeler sayim sayimi siparis tane adet paketi yarim bucuk iki dort bes alti yedi sekiz dokuz " +
    "yirmi otuz kirk elli altmis yetmis seksen doksan yuz yanlis dogru lutfen tesekkur tesekkurler merhaba selam bana beni benim sana sen senin siz sizin onu bunu " +
    "sunu onun bunun hepsi hepsini kadar sonra belki galiba sanirim istiyorum istemiyorum vazgec vazgectim iptal onayla kesin eminim yeniden tekrar bak hadi iyi " +
    "nakit havale havaleyle kasadan satisa satista stoga gidere faturayi faturasini faturasiz kirayi pazartesi sali carsamba persembe cuma cumartesi pazar " +
    "ocak subat nisan mayis haziran temmuz agustos eylul ekim kasim aralik"
  ).split(" "),
);
/** Şapkası atılınca başka sözcüğe dönen Türkçe sözcükler. dil-sabit-blok: söz tanıma */
const TURKCE_HAM: ReadonlySet<string> = new Set(["üç", "aç", "şu", "önce", "iş"]);
const TURKCE_CEKIM = /(?:[iu]yor(?:um|uz|sun|sunuz|lar|du|dum)?|[ae]c[ae]k(?:lar|ler|ti)?|[ae]cag[iu]m|[ae]l[iu]m|[dt][iu]m)$/;

const INGILIZCE_EK: ReadonlySet<string> = new Set(["s", "re", "ve", "ll", "t", "m", "d"]);
const TURKCE_EK = /^(?:[yns]?[iuae]|[dt][ae]n?|[yn]?[iu]n|n[iu]n|y?l[ae]|l[ae]r.*)$/;

/** Sözcüğün hangi dilden olduğu; belli değilse null */
function sozcukDili(sozcuk: string): Dil | null {
  const [govde, ek] = sozcuk.split("'");
  if (ek !== undefined) {
    if (INGILIZCE_EK.has(ek)) return "en";
    if (TURKCE_EK.test(sadeMetin(ek))) return "tr";
  }
  if (INGILIZCE.has(govde)) return "en";
  const sade = sadeMetin(govde);
  return TURKCE.has(sade) || TURKCE_HAM.has(govde) || (sade.length > 4 && TURKCE_CEKIM.test(sade)) ? "tr" : null;
}

/** Sözün dili; sözcükleri iki dile de uymuyorsa ya da eşit uyuyorsa null */
export function sozDili(soz: string): Dil | null {
  const sozcukler = soz
    .replace(/[’‘`]/g, "'")
    // "İptal": toLowerCase "İ"yi iki işarete ayırır
    .replace(/İ/g, "i")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter(Boolean);
  // Türkçe cümlenin yüklemi sondadır; öndeki İngilizce sözcükler ürünün adı olabilir ("Seven Up bitti")
  if (sozcukDili(sozcukler.at(-1) ?? "") === "tr") return "tr";
  let fark = 0;
  sozcukler.forEach((w, i) => {
    // "No" yalnız sözün başında hayırdır: "fatura no 5"
    const d = w === "no" ? (i === 0 && !/^\d/.test(sozcukler[1] ?? "") ? "en" : null) : sozcukDili(w);
    fark += d === "en" ? 1 : d === "tr" ? -1 : 0;
  });
  return fark > 0 ? "en" : fark < 0 ? "tr" : null;
}
