import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

/** Açılış öncesi kayıtların listesindeki sözler (src/lib/branch-backfill.ts; satırları src/server/branch-backfill.ts kurar) */
export const acilisOncesiMetin = katalog("açılış öncesi kayıtlar", {
  tr: {
    tur: { sabit: "Sabit giderler", yatirim: "Tek seferlik yatırımlar", harcama: "Aylık harcamalar", hatirlatici: "Ödeme hatırlatıcıları" },
    donem: { aylik: "aylık", gunluk: "günlük", haftalik: "haftalık", yillik: "yıllık" },
    tekrarli: "tekrarlı",
    baslangic: (ay: string) => `Başlangıç ${ay}`,
    bastanBeri: "Başından beri",
    tarihsiz: "Tarihsiz",
    inceleme: {
      acilisAyi: "Açılış ayında: açılıştan önce mi sonra mı girildiğine siz bakın",
      tarihsiz: "Tarihi yok: hangi şubenin olduğuna siz bakın",
      okunamayan: "Tarihi okunamadı: hangi şubenin olduğuna siz bakın",
    },
    yabanciHedef: (sube: string, para: string) => `${sube} şubesi ${para} ile çalışıyor; işletme geneli kayıtlar Türk lirasıyla tutulur, o şubeye atanmaz. Türk lirasıyla çalışan bir şube seçin.`,
  },
  en: {
    tur: { sabit: "Fixed expenses", yatirim: "One-off investments", harcama: "Monthly spending", hatirlatici: "Payment reminders" },
    donem: { aylik: "monthly", gunluk: "daily", haftalik: "weekly", yillik: "yearly" },
    tekrarli: "repeating",
    baslangic: (ay) => `From ${ay}`,
    bastanBeri: "From the start",
    tarihsiz: "No date",
    inceleme: {
      acilisAyi: "In the opening month: check whether it was entered before or after the opening",
      tarihsiz: "No date: check which branch it belongs to",
      okunamayan: "The date couldn’t be read: check which branch it belongs to",
    },
    yabanciHedef: (sube, para) => `The currency of ${sube} is ${para}; business-wide records are kept in Turkish lira, so they can’t be assigned to that branch. Choose a branch that works in Turkish lira.`,
  },
});

/** Aracın neden çalışmadığı, atlanan kaydın nedeni ve eylemlerin retleri: Türkçe taşınır, okuyanın dilinde gösterilir (cozHata) */
export const acilisOncesiHataMetin = katalog("açılış öncesi kayıtların iletileri", {
  tr: {
    tekSube: "Tek şube var: kayıtların hepsi zaten o şubenin, atanacak bir şey yok.",
    acilisGunuYok: "Sonradan açılan şubenin açılış günü yazılı değil. Şube ayarları'ndan açılış gününü yazın; araç o günden önceki kayıtları listeler.",
    hedefKalmadi: "Türk lirasıyla çalışan etkin şube yok: işletme geneli kayıtlar Türk lirasıyla tutulur, yabancı para birimli şubeye atanmaz.",
    degisti: "Bu arada değişti (artık şubesiz ya da aday değil)",
    subesiDegisti: "Şubesi bu arada değişti ya da kayıt silindi; dokunulmadı",
    hedefBulunamadi: "Hedef şube bulunamadı ya da kapalı; sayfayı yenileyin",
    atamaBulunamadi: "Toplu atama bulunamadı; sayfayı yenileyin",
    zatenGeriAlindi: "Bu toplu atama zaten geri alındı",
    hedefSecin: "Hedef şubeyi seçin",
    kayitSecin: "Atanacak kayıt seçin",
    cokKayit: "Tek seferde en fazla 2000 kayıt",
  },
  en: {
    tekSube: "There is only one branch: all records already belong to it, so there is nothing to assign.",
    acilisGunuYok: "The opening day of the branch that opened later isn’t set. Enter it in Branch settings; the records from before that day are then listed here.",
    hedefKalmadi: "No active branch works in Turkish lira: business-wide records are kept in Turkish lira and can’t be assigned to a branch with another currency.",
    degisti: "It changed in the meantime (it now has a branch or no longer fits the list)",
    subesiDegisti: "Its branch changed in the meantime or the record was deleted; it was left as it is",
    hedefBulunamadi: "The branch to assign to wasn’t found or is closed; refresh the page",
    atamaBulunamadi: "This assignment wasn’t found; refresh the page",
    zatenGeriAlindi: "This assignment has already been undone",
    hedefSecin: "Choose the branch to assign to",
    kayitSecin: "Choose the records to assign",
    cokKayit: "At most 2,000 records at a time",
  },
});
hatalariKaydet(acilisOncesiHataMetin);
