import { asilposDurumMetin } from "@/lib/asilpos/durum-metin";
import { UZAKTAN_BEKLENIYOR } from "@/lib/asilpos/uzaktan-anahtari";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

const TR = asilposDurumMetin.tr;
const EN = asilposDurumMetin.en;

const DENEME_TR = `AsilPOS'un gün sonları saklanır, deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz. ${TR.raporKalir}`;
const DENEME_EN = `Ends of day from AsilPOS are kept as a trial: product sales aren’t counted and no Cash report is written. ${EN.raporKalir}`;

/**
 * Şubenin kasa anahtarı ve eski anahtarı okuyanın dilinde (kasa-anahtari.tsx; docs/DIL.md). Anahtarın kendisi hiçbir
 * metinde yoktur
 */
export const kasaAnahtariMetin = katalog("Kasa anahtarı", {
  tr: {
    baslik: "AsilPOS bağlantısı",
    aciklama: "Bu şubenin kasası AsilPOS: gün sonu, personel ve ürünler AsilPOS'un imzalı istekleriyle gelir.",
    canliUyari: "Anahtar değişince kasanın bugünkü bağlantısı kopar; kasadaki anahtar da aynı anda değişmeli.",
    sorun: {
      missing: "Anahtar yok: AsilPOS'un gönderdiği gün sonları reddedilir",
      short: "Sunucudaki anahtar 32 karakterden kısa: bağlantı kapalı",
      same_as_site: "Sunucudaki anahtar sitenin anahtarıyla aynı: bağlantı kapalı",
      same_as_other_branch: "Anahtar başka bir şubenin AsilPOS anahtarıyla aynı: bağlantı kapalı, yeni anahtar kaydedin",
    },
    durum: { panelde: "Panelde kayıtlı", sunucuda: "Sunucuda kayıtlı", yok: "Anahtar yok", kullanilmiyor: "Anahtar kullanılmıyor" },
    gecis: { etiket: "Geçiş günü:", yok: "yok (gelen günler deneme)", konsol: "Yönetim konsolu", gir: "Geçiş gününü gir", ayarlar: "Ayarlar › AsilPOS" },
    menuKaynagi: "Menünün kaynağı:",
    eskiKasa: {
      sayiliyor: "AsilPOS'un gün sonları yine bu şubeye yazılır; eski kasa kaydı yalnız yedektir, geçiş gününden sonra hesaba girmez.",
      ladmin: { baslik: "Kasa kaynağı Şubeler'de hâlâ eski kasa", deneme: `${DENEME_TR} Şubeler'de kasa kaynağı AsilPOS olunca geçiş gününden itibaren sayılır.` },
      konsol: { baslik: "Kasa programı hâlâ eski kasa", deneme: `${DENEME_TR} Kasa programı AsilPOS olunca geçiş gününden itibaren sayılır.` },
    },
    okunamiyor: {
      baslik: "Paneldeki anahtar açılamıyor",
      metin: "Sunucunun şifreleme anahtarı değişmiş olabilir; anahtarı yeniden girin.",
      sunucudaki: "O zamana dek sunucudaki anahtar kullanılır.",
      reddedilir: "O zamana dek bu şubenin kasasının istekleri reddedilir.",
      teknik: "AUTH_SECRET değişti", // tech-metni
    },
    alan: {
      degistir: "Anahtarı değiştir",
      sakla: "Anahtarı panelde sakla",
      ipucu: (enAz: number) => `En az ${enAz} karakter; AsilPOS'taki bağlantı anahtarıyla aynı. Şifreli saklanır, bir daha gösterilmez.`,
      kisa: (enAz: number) => `En az ${enAz} karakter`,
      goster: "Anahtarı göster",
      gizle: "Anahtarı gizle",
    },
    nereden: {
      baslik: "Anahtar nereden okunur",
      sunucuDa: "Panelde saklanan anahtar sunucudakinin önüne geçer; silinirse sunucudaki kullanılır.",
      yalnizPanel: "Yalnız burada saklanan anahtar kullanılır. Silinirse kasa bağlantısız kalır: yeni anahtar ya da kurulum kodu gerekir.",
      teknik: (envAdi: string) => `Panelde saklanan anahtar sunucudaki ${envAdi}'ın önüne geçer; AsilPOS'ta LAFMALIYET_SYNC_SECRET aynı olmalı.`, // tech-metni
    },
    kaydet: "Kaydet",
    sil: "Paneldeki anahtarı sil",
    konsolda: "Anahtarı değiştirmek ya da silmek",
    sonuc: {
      kaydedildi: "AsilPOS anahtarı kaydedildi",
      silindi: "Paneldeki AsilPOS anahtarı silindi",
      ayniOlmali: "AsilPOS'taki bağlantı anahtarı da aynı olmalı.",
      sunucudaki: "Sunucudaki anahtar kullanılır.",
      baglantisiz: "Bu şubenin kasası bağlantısız kalır: yeni anahtar kaydedin ya da kurulum kodu gönderin.",
    },
    pencere: {
      kaydetBaslik: "AsilPOS anahtarı kaydedilsin mi?",
      kaydet: "Kaydedince AsilPOS'un istekleri bu anahtarla denetlenir; AsilPOS'taki bağlantı anahtarı aynı değilse gün sonları reddedilir. Parolanızla onaylayın.",
      silBaslik: "Paneldeki AsilPOS anahtarı silinsin mi?",
      silSunucudaki: "Bundan sonra sunucudaki anahtar kullanılır; o yoksa AsilPOS'un istekleri reddedilir. Parolanızla onaylayın.",
      silBaglantisiz: "Bu şubenin kasasının istekleri reddedilir (bağlantısız kalır); yeni anahtar ya da kurulum kodu gerekir. Parolanızla onaylayın.",
      onayla: "Sil",
    },
    eski: {
      baslik: "Eski AsilPOS anahtarı",
      aciklama: "Bu şubenin kasası artık AsilPOS değil, ama panelde saklanan AsilPOS anahtarı duruyor. Kullanılmıyor; silebilirsiniz.",
      sil: "Paneldeki eski AsilPOS anahtarını sil",
      konsolda: "Eski anahtarı silmek",
      pencereBaslik: "Eski AsilPOS anahtarı silinsin mi?",
      pencere: "Anahtar bu şubeden silinir; öbür şubelerin AsilPOS anahtarları değişmez. Parolanızla onaylayın.",
      silindi: "Eski AsilPOS anahtarı silindi",
    },
  },
  en: {
    baslik: "AsilPOS connection",
    aciklama: "This branch’s till is AsilPOS: ends of day, staff and products arrive as signed requests from AsilPOS.",
    canliUyari: "Changing the key cuts the connection the till uses today; change the key on the till at the same time.",
    sorun: {
      missing: "No key: ends of day sent by AsilPOS are rejected",
      short: "The key on the server is shorter than 32 characters: the connection is off",
      same_as_site: "The key on the server is the same as the website’s key: the connection is off",
      same_as_other_branch: "The key is the same as another branch’s AsilPOS key: the connection is off, save a new key",
    },
    durum: { panelde: "Saved in the panel", sunucuda: "Saved on the server", yok: "No key", kullanilmiyor: "Key not in use" },
    gecis: { etiket: "Switch-over day:", yok: "none (days that arrive are a trial)", konsol: "Management console", gir: "Set the switch-over day", ayarlar: "Settings › AsilPOS" },
    menuKaynagi: "Menu comes from:",
    eskiKasa: {
      sayiliyor: "Ends of day from AsilPOS are still saved to this branch; the old till record is only a backup and doesn’t count after the switch-over day.",
      ladmin: { baslik: "The till source in Branches is still the old till", deneme: `${DENEME_EN} Once the till source in Branches is AsilPOS, days count from the switch-over day.` },
      konsol: { baslik: "The till software is still the old till", deneme: `${DENEME_EN} Once the till software is AsilPOS, days count from the switch-over day.` },
    },
    okunamiyor: {
      baslik: "The key in the panel can’t be opened",
      metin: "The server’s encryption key may have changed; enter the key again.",
      sunucudaki: "Until then the key on the server is used.",
      reddedilir: "Until then requests from this branch’s till are rejected.",
      teknik: "AUTH_SECRET has changed", // tech-metni
    },
    alan: {
      degistir: "Change the key",
      sakla: "Keep the key in the panel",
      ipucu: (enAz) => `At least ${cogul(enAz, "character", "characters")}; the same as the connection key in AsilPOS. It is kept encrypted and never shown again.`,
      kisa: (enAz) => `At least ${cogul(enAz, "character", "characters")}`,
      goster: "Show the key",
      gizle: "Hide the key",
    },
    nereden: {
      baslik: "Where the key is read from",
      sunucuDa: "The key kept in the panel is used before the one on the server; if you delete it, the one on the server is used.",
      yalnizPanel: "Only the key kept here is used. If you delete it, the till loses its connection until you save a new key or send a setup code.",
      teknik: (envAdi) => `The key kept in the panel is used before ${envAdi} on the server; LAFMALIYET_SYNC_SECRET in AsilPOS must be the same.`, // tech-metni
    },
    kaydet: "Save",
    sil: "Delete the key in the panel",
    konsolda: "To change or delete the key",
    sonuc: {
      kaydedildi: "AsilPOS key saved",
      silindi: "AsilPOS key in the panel deleted",
      ayniOlmali: "The connection key in AsilPOS must be the same.",
      sunucudaki: "The key on the server is used.",
      baglantisiz: "This branch’s till has no connection now: save a new key or send a setup code.",
    },
    pencere: {
      kaydetBaslik: "Save the AsilPOS key?",
      kaydet: "From now on requests from AsilPOS are checked with this key; if the connection key in AsilPOS isn’t the same, ends of day are rejected. Confirm with your password.",
      silBaslik: "Delete the AsilPOS key in the panel?",
      silSunucudaki: "From now on the key on the server is used; if there isn’t one, requests from AsilPOS are rejected. Confirm with your password.",
      silBaglantisiz: "Requests from this branch’s till will be rejected (it loses its connection); you’ll need a new key or a setup code. Confirm with your password.",
      onayla: "Delete",
    },
    eski: {
      baslik: "Old AsilPOS key",
      aciklama: "This branch’s till is no longer AsilPOS, but its AsilPOS key is still kept in the panel. It isn’t used; you can delete it.",
      sil: "Delete the old key in the panel",
      konsolda: "To delete the old key",
      pencereBaslik: "Delete the old AsilPOS key?",
      pencere: "The key is deleted from this branch; the AsilPOS keys of the other branches don’t change. Confirm with your password.",
      silindi: "Old AsilPOS key deleted",
    },
  },
});

/** Şubenin Uzaktan anahtarı notu (uzaktan-anahtari.tsx); kasanın ekran adları kasanın kendi İngilizcesidir */
export const uzaktanAnahtariMetin = katalog("Uzaktan anahtarı", {
  tr: {
    gidiyor: {
      baslik: "Kasaya şubenin kendi Uzaktan anahtarı gidiyor",
      metin: "Kasada Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan “Şube anahtarı kullanılıyor” demeli.",
      ayrinti:
        "Kasa anahtarı en geç 10 dakikada alır, gün kapanınca yazar; kasa programı güncel değilse güncellemeden sonra. Kasa daha önce kafelerin ortak anahtarını aldıysa o kopya, ortak anahtar değiştirilince geçersiz olur: önce kasada yukarıdaki yazıyı görün, sonra değiştirin.",
    },
    bekleniyor: UZAKTAN_BEKLENIYOR,
    kurulumda: "Kasa yine kurulur, satış ve gün sonu çalışır; uzaktan yönetim ve bulut yedeği anahtar olmadan açılmaz.",
    subede: "Kurulu kasa ortak anahtar değişene dek sürer. Değiştirmeden önce şube anahtarını tanımlayın, yoksa bulut yedeği ve uzaktan yönetim durur.",
    teknik: (ad: string) =>
      `${ad}: en az 32 karakter, ortak anahtardan ve öbür şubelerinkinden farklı. Önce panelin ortamına eklenir ve panel yeniden yayınlanır; kasa anahtarı alınca AsilPOS Uzaktan'ın projesine aynı ad ve değerle.`, // tech-metni
    // Tanımlı ama kullanılmayan değerin nedeni
    eksik: {
      kisa: "Tanımlı değer 32 karakterden kısa, kullanılmıyor.",
      ortaklaAyni: "Tanımlı değer kafelerin ortak anahtarıyla aynı, kullanılmıyor: şubeye ayrı bir anahtar üretin.",
      baskaSubeyleAyni: "Tanımlı değer başka bir şubenin anahtarıyla aynı, kullanılmıyor: şubeye ayrı bir anahtar üretin.",
    },
    kural:
      "Mağaza ve yurt dışı şubesinin kasasına kafelerin ortak Uzaktan anahtarı gitmez; şubenin kendi anahtarı gider. Anahtarı kasayı kurmadan önce tanımlayın: kurulumla birlikte gider. Kasa Uzaktan'sız kurulduysa adres ve şube anahtarı kasada Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan'a yazılır.",
    ortakDegistiyse: "Ortak anahtar değiştirildiyse ve önceki değeri silindiyse bu kasa Uzaktan'a bağlanamıyordur: şube anahtarını şimdi verin. Satış ve gün sonu sürer.",
  },
  en: {
    gidiyor: {
      baslik: "The till gets the branch’s own Remote key",
      metin: "On the till, Admin › Connection details › AsilPOS Uzaktan should say “Branch key in use”.",
      ayrinti:
        "The till picks up the key within 10 minutes and saves it when the day is closed; if the till software is out of date, after the update. If the till was given the shared key of the other branches before, that copy stops working when the shared key changes: check the message above on the till first, then change it.",
    },
    bekleniyor: "Waiting for the branch key for remote management",
    kurulumda: "The till can still be set up, and sales and the end of day work; remote management and cloud backup don’t turn on without the key.",
    subede: "A till that is already set up keeps working until the shared key changes. Set the branch key before you change it, or cloud backup and remote management stop.",
    teknik: (ad) =>
      `${ad}: at least 32 characters, different from the shared key and from the keys of other branches. Add it to the panel’s environment first and redeploy the panel; once the till has the key, add it to the AsilPOS Uzaktan project with the same name and value.`, // tech-metni
    eksik: {
      kisa: "The value that is set is shorter than 32 characters and isn’t used.",
      ortaklaAyni: "The value that is set is the same as the shared key of the other branches and isn’t used: create a separate key for the branch.",
      baskaSubeyleAyni: "The value that is set is the same as another branch’s key and isn’t used: create a separate key for the branch.",
    },
    kural:
      "The till of a shop or a branch abroad doesn’t get the shared Remote key; it gets the branch’s own key. Set the key before you set up the till: it goes with the setup. If the till was set up without remote management, enter the address and the branch key on the till under Admin › Connection details › AsilPOS Uzaktan.",
    ortakDegistiyse: "If the shared key was changed and its previous value was deleted, this till can’t reach AsilPOS Uzaktan: give it the branch key now. Sales and the end of day go on.",
  },
});

/** Silinenler: geri alma, kalıcı silme ve silinen şubenin kartı (silinenler.tsx; konsol › şube › Silinenler'de) */
export const silinenlerMetin = katalog("Silinen şubeler", {
  tr: {
    geriAl: {
      dugme: "Geri al",
      etiket: (sube: string) => `${sube}: geri al`,
      baslik: (sube: string) => `${sube} geri alınsın mı?`,
      metin: "Şube kapalı olarak geri döner: listelerde kapalı şube olarak görünür, kasası bağlanmaz. Yeniden açmak için şubenin Açık / kapalı kartını kullanın.",
      alindi: (sube: string) => `${sube} geri alındı (kapalı)`,
    },
    kalici: {
      dugme: "Kalıcı sil",
      etiket: (sube: string) => `${sube}: kalıcı sil`,
      baslik: (sube: string) => `${sube} kalıcı silinsin mi?`,
      sayiliyor: "Şubenin kayıtları sayılıyor…",
      engelBaslik: "Bu şube şimdilik kalıcı silinemez",
      engelMetin: "Başka şubeye ya da işletme geneline dokunan kayıtlar var. Şubeyi geri alın, kayıtları düzeltip yeniden taşıyın.",
      geriAlinamaz: "Geri alınamaz",
      /** `bosalan` ve `foto` 0 ise o cümle yazılmaz */
      ozet: (silinen: number, bosalan: number, foto: number) =>
        `Şubenin ${silinen} kaydı silinir${bosalan ? `, ${bosalan} kayıtta şube bağı boşalır (personel hesabı pasif ve şubesiz olur, tedarikçinin varsayılan şubesi boşalır)` : ""}.${foto ? ` Şubenin kayıtlarındaki ${foto} fotoğraf 7 gün sonra dosyasıyla silinir.` : ""} Silmeden önce kayıtları yeniden indirebilirsiniz.`,
      silinir: "silinir",
      bosalir: "boşalır",
      foto: (n: number) => `photos: ${n} silinir (7 gün sonra, dosyasıyla)`,
      yenidenIndir: "Kayıtları yeniden indir",
      adYazin: "Şubenin adını yazın",
      adIpucu: (sube: string) => `Onay için “${sube}” yazın.`,
      silindi: (sube: string) => `${sube} kalıcı silindi`,
    },
    kart: {
      baslik: "Silinenler'de",
      tasindi: (an: string, kim: string | null, sure: string) => `${an} tarihinde${kim ? ` ${kim} tarafından` : ""} taşındı · ${sure}`,
      etkisi: (gun: number) => `Şube hiçbir listede, seçicide ve kasada görünmez; para tutarları “Tümü”den düşer. Kayıtları ${gun} gün kesin durur ve bu sürede geri alınır. Kalıcı silme Silinenler'den yapılır.`,
      indir: "Kayıtları indir",
    },
    // Konsol › Şubeler ve kasalar'ın katlanır bölümü
    liste: {
      baslik: "Silinenler",
      aciklama: (gun: number) =>
        `Hiçbir listede, seçicide ve kasada görünmezler; para tutarları “Tümü”den düşer. Kayıtları ${gun} gün kesin durur, bu sürede geri alınır. Kalıcı silme adı yazılarak yapılır ve geri alınamaz.`,
      silindi: (gun: string, kim: string | null) => `${gun} silindi${kim ? ` · ${kim}` : ""} ·`,
      ayrinti: "Ayrıntı",
      ayrintiEtiket: (sube: string) => `${sube}: Silinenler sayfası`,
    },
  },
  en: {
    geriAl: {
      dugme: "Restore",
      etiket: (sube) => `${sube}: restore`,
      baslik: (sube) => `Restore ${sube}?`,
      metin: "The branch comes back closed: lists show it as a closed branch and its till doesn’t connect. To open it again, use the branch’s Open / closed card.",
      alindi: (sube) => `${sube} restored (closed)`,
    },
    kalici: {
      dugme: "Delete for good",
      etiket: (sube) => `${sube}: delete for good`,
      baslik: (sube) => `Delete ${sube} for good?`,
      sayiliyor: "Counting the branch’s records…",
      engelBaslik: "This branch can’t be deleted for good yet",
      engelMetin: "Some records touch another branch or the whole business. Restore the branch, correct those records, then move it to Deleted branches again.",
      geriAlinamaz: "This can’t be undone",
      ozet: (silinen, bosalan, foto) =>
        `${cogul(silinen, "record", "records")} of this branch will be deleted${bosalan ? `, and the link to the branch is removed from ${cogul(bosalan, "record", "records")} (staff accounts are turned off and have no branch, suppliers have no default branch)` : ""}.${foto ? ` ${cogul(foto, "photo", "photos")} in the branch’s records will be deleted with the file after 7 days.` : ""} You can download the records again before you delete.`,
      silinir: "deleted",
      bosalir: "unlinked",
      foto: (n) => `photos: ${n} deleted (after 7 days, with the file)`,
      yenidenIndir: "Download the records again",
      adYazin: "Type the branch’s name",
      adIpucu: (sube) => `Type “${sube}” to confirm.`,
      silindi: (sube) => `${sube} deleted for good`,
    },
    kart: {
      baslik: "In Deleted branches",
      tasindi: (an, kim, sure) => `Moved on ${an}${kim ? ` by ${kim}` : ""} · ${sure}`,
      etkisi: (gun) => `The branch doesn’t appear in any list, branch selector or till, and its amounts leave “All branches”. Its records are kept for ${cogul(gun, "day", "days")} and can be restored in that time. Deleting for good is done from Deleted branches.`,
      indir: "Download the records",
    },
    liste: {
      baslik: "Deleted branches",
      aciklama: (gun) =>
        `They don’t appear in any list, branch selector or till, and their amounts leave “All branches”. Their records are kept for ${cogul(gun, "day", "days")} and can be restored in that time. Deleting for good asks you to type the name and can’t be undone.`,
      silindi: (gun, kim) => `Deleted ${gun}${kim ? ` by ${kim}` : ""} ·`,
      ayrinti: "Details",
      ayrintiEtiket: (sube) => `${sube}: page in Deleted branches`,
    },
  },
});
