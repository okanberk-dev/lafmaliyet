import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

const { num } = ortakBicim("en");

/** Ayarlar › Yedek'in düğmeleri ve parola pencereleri, eylemlerinin iletileri (docs/DIL.md). Kartın durumu src/lib/backup/yedek-metin.ts'te */
export const yedekIndirMetin = katalog("Yedek indirme", {
  tr: {
    iniyor: "Yedek iniyor",
    indir: "Yedeği indir",
    parola: "Parolanızı girin: yedek paneldeki bütün veriyi taşır.",
    onay: "İndir",
    belgeler: "Yüklenen fatura belgelerini de ekle",
    dosya: (n: number, boyut: string) => `${n} dosya · ${boyut}; dosya büyür, Wi-Fi'de indirin`,
    belgeSigmaz: (soz: string) => `${soz}; belgeli yedeği geliştiriciden isteyin`,
    enYeni: "(en yeni)",
    satiriIndir: (an: string) => `${an} yedeğini indir`,
    otoIndir: "Otomatik yedeği indir",
    otoParola: (an: string) => `Parolanızı girin: ${an} yedeği paneldeki bütün veriyi taşır.`,
    hata: {
      bulunamadi: "Yedek bulunamadı",
      belgeSigmaz: (soz: string) => `${soz}. Belgeli yedeği geliştiriciden isteyin.`,
    },
  },
  en: {
    iniyor: "The backup is downloading",
    indir: "Download backup",
    parola: "Enter your password: the backup holds all the data in the panel.",
    onay: "Download",
    belgeler: "Add the uploaded invoice documents too",
    dosya: (n, boyut) => `${cogul(num(n), "file", "files")} · ${boyut}; the file gets bigger, avoid mobile data`,
    belgeSigmaz: (soz) => `${soz}; ask the developer for the backup with documents`,
    enYeni: "(latest)",
    satiriIndir: (an) => `Download the backup of ${an}`,
    otoIndir: "Download automatic backup",
    otoParola: (an) => `Enter your password: the backup of ${an} holds all the data in the panel.`,
    hata: {
      bulunamadi: "Backup not found",
      belgeSigmaz: (soz) => `${soz}. Ask the developer for the backup with documents.`,
    },
  },
});
