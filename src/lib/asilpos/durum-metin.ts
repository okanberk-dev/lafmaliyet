import { FEATURE_ELSEWHERE } from "@/lib/branch-features";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { YAZILMIS_RAPOR_KALIR } from "@/lib/pos/tills";

import { KASA_GIDEN_KUTUSU, KASA_SUBE_KIMLIGI } from "./kasa-yollari";

/** Reddedilen günün AsilPOS'taki yolu; kasanın İngilizce adları kendi sözlüğündendir (kasa deposu shared/dil/en.ts) */
const GONDER_TR = "AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder";
const GONDER_EN = "Till › Past days › that day’s Z report › Send in AsilPOS";
const SUBE_KIMLIGI_EN = "Admin › Settings and backup › Branch ID";

const parantez = (gun: string | null) => (gun ? ` (${gun})` : "");
const zTR = (z: number | null) => (z !== null ? `Z ${z}` : "başka bir Z");
const zEN = (z: number | null) => (z !== null ? `Z ${z}` : "a different Z");

/**
 * AsilPOS bağlantısının durumu okuyanın dilinde (docs/DIL.md): kartın özeti, retlerin açıklaması, uçların anahtarı, kasa
 * kurulu mu ve "Şimdi güncelle"nin sonucu. Zilin cümleleri ayrıdır (zil-metin.ts); işlem geçmişine ve asistana giden
 * metin her zaman Türkçesidir. Günler ve saatler çağıranın biçimlediği metin olarak gelir
 */
export const asilposDurumMetin = katalog("AsilPOS bağlantısının durumu", {
  tr: {
    gonderYolu: GONDER_TR,
    gonderIpucu: `AsilPOS reddedilen ya da silinen günü kendisi yeniden göndermez: ${GONDER_TR}'e basın.`,
    raporKalir: YAZILMIS_RAPOR_KALIR,
    ret: {
      zCakisti: (gun: string | null, paneldeki: string, gelen: number | null) =>
        `${gun ?? "O gün"} için panelde Z ${paneldeki} kayıtlı; AsilPOS ${zTR(gelen)} gönderdi, hiçbir şey yazılmadı. AsilPOS'taki doğruysa bu günün kaydını silin, sonra ${GONDER_TR}'e basın (AsilPOS reddedilen günü kendisi yeniden denemez); AsilPOS'taki fazlaysa orada düzeltin.`,
      kusurat: (gun: string | null, alan: string | null, para: string) =>
        `Gün sonunda küsuratlı tutar var${parantez(gun)}: ilk alan ${alan ?? "bilinmiyor"}. Şubenin para birimi (${para}) kesirsiz, tutarlar tam sayı olmalı; hiçbir şey yazılmadı. AsilPOS'ta o günün tutarlarını düzeltin, sonra ${GONDER_TR}'e basın (AsilPOS kendisi yeniden denemez).`,
      sozlesme: (gun: string | null, alan: string | null) =>
        `Gün sonu sözleşmeye uymadı${parantez(gun)}: ilk sorunlu alan ${alan ?? "bilinmiyor"}. Hiçbir şey yazılmadı; AsilPOS'un sürümü panelle uyumlu mu? Düzeltilince ${GONDER_TR}'e basın (AsilPOS kendisi yeniden denemez).`,
      baskaSube: (gun: string | null, gelen: string | null, beklenen: string | null) =>
        `AsilPOS'un kasası${gelen ? ` "${gelen}"` : " başka bir"} şubeye ayarlı${parantez(gun)}; panel AsilPOS'un gün sonunu ${beklenen ? `"${beklenen}"` : "AsilPOS'un"} şubesi için alıyor, hiçbir şey yazılmadı. AsilPOS'ta ${KASA_SUBE_KIMLIGI}ni düzeltin, sonra ${GONDER_TR}'e basın (AsilPOS kendisi yeniden denemez).`,
      paraBirimi: (gun: string | null, gelen: string | null, beklenen: string | null) =>
        `AsilPOS'un kasası gün sonunu ${
          gelen
            ? `${gelen} para birimiyle gönderdi${parantez(gun)}, ama şubenin para birimi ${beklenen ?? "bu değil"}`
            : `şubenin para biriminden${parantez(beklenen)} farklı bir para birimiyle gönderdi${parantez(gun)}`
        }; hiçbir şey yazılmadı. Kasanın şubesini ve ülkesini denetleyin, sonra ${GONDER_TR}'e basın (AsilPOS kendisi yeniden denemez).`,
      yazilamadi: (gun: string | null) => `Panel gün sonunu yazamadı${parantez(gun)}: veritabanı hatası. AsilPOS kendisi yeniden dener; sürerse Vercel günlüğünde [asilpos].`,
      baska: (gun: string | null, kod: string) => `${kod}${parantez(gun)}`,
      silindi: (gun: string | null, an: string) => `${gun ?? "O gün"} kaydı ${an} silindi`,
      kayitYok: (gun: string | null) => `${gun ?? "O gün"} kaydı panelde yok`,
    },
    imzasiz: {
      buyuk: "Gövdesi 256 KB'ı aşan istek geldi; AsilPOS'tansa gönderdiğine bakın",
      imza: "İmzası doğrulanamayan istek geldi; AsilPOS'tansa anahtarı ve kafedeki saati (±5 dk) denetleyin",
      sayac: (ne: string, an: string, kez: string) => `${ne}. Son ${an}, şimdiye dek en az ${kez} kez.`,
    },
    ozet: {
      // Cümle içinde küçük harfle başlar
      anahtar: {
        subeAnahtari: "şube anahtarı",
        yok: (ad: string) => `${ad} yok`,
        kisa: (ad: string) => `${ad} 32 karakterden kısa`,
        siteninki: (ad: string) => `${ad} sitenin anahtarıyla (KARAOKE_SYNC_SECRET) aynı`,
        baskaSubenin: "anahtar başka bir şubenin AsilPOS anahtarıyla aynı",
        kapali: (sorun: string) => `${sorun}: bağlantı kapalı. Ayrı, en az 32 karakterlik bir anahtar üretin.`,
        subeyeKaydedin: "Şube ayarları'ndan anahtar kaydedin ya da kurulum kodu gönderin.",
      },
      gunReddedildi: (gun: string) => `${gun} gönderimi reddedildi`,
      sonReddedildi: "Son gönderim reddedildi",
      reddedilen: (n: number) => `${n} gönderim reddedildi`,
      gunBekleniyor: (gun: string) => `${gun} için AsilPOS'tan Gönder bekleniyor`,
      gunlerBekleniyor: (n: number) => `${n} gün için AsilPOS'tan Gönder bekleniyor`,
      sonGun: (gun: string, z: number, an: string) => `Son gün sonu ${gun} (Z ${z}), alındı ${an}.`,
      baglantiKapali: "Bağlantı kapalı",
      gelemez: (gun: string, sorun: string) => `Geçiş günü seçili (${gun}) ama ${sorun}: AsilPOS günleri gelemez.`,
      saklanan: (n: number) => `Daha önce gelen ${n} gün saklanıyor: ürün satışları sayılmıyor, yazılmış Kasa raporu sayılır.`,
      kurulmadi: "Kurulmadı",
      /** `eskiKasa`: şubenin AsilPOS'tan önceki kasası oldu mu (mağazanın olmadı) */
      henuzKurulmadi: (eskiKasa: boolean): string => (eskiKasa ? "Henüz kurulmadı · eski kasa kullanılıyor." : "Henüz kurulmadı."),
      bagli: "Bağlı",
      bagliDeneme: "Bağlı · geçiş günü seçilmedi: AsilPOS günleri saklanıyor (deneme).",
      bagliGelmedi: (eskiKasa: boolean) => `Bağlı · geçiş günü seçilmedi: henüz gün sonu gelmedi.${eskiKasa ? " Eski kasa geçerli." : ""}`,
      denemeGunleri: (n: number) => `${n} deneme günü: ürün satışları sayılmıyor, yazılmış Kasa raporu sayılır.`,
      gecisBekliyor: "Geçiş bekliyor",
      yarin: "yarın",
      gunSonra: (n: number) => `${n} gün sonra`,
      gecisGunu: (gun: string, kalan: string, eskiKasa: boolean) => `Geçiş günü ${gun} (${kalan}). O güne kadar ${eskiKasa ? "eski kasa geçerli" : "gelen günler deneme sayılır"}.`,
      kasaAsilpos: (gun: string) => `Kasa AsilPOS (${gun}n beri).`,
      gecistenBeriYok: "Geçiş gününden beri henüz gün sonu gelmedi.",
      gecistenOnce: (n: number) => `Geçiş gününden önceki ${n} gün deneme (sayılmıyor).`,
      raporNotu: "Deneme günlerinde ürün satışları sayılmaz, yazılmış Kasa raporu sayılır.",
      eksikGunler: (n: number, gunler: string, dahasi: number) =>
        `Gün sonu gelmeyen ${n} gün: ${gunler}${dahasi > 0 ? ` ve ${dahasi} gün daha` : ""}. AsilPOS'ta ${KASA_GIDEN_KUTUSU}na bakın; reddedilen gün Kasa › Geçmiş günler › Z raporu › Gönder ile yeniden gider.`,
    },
    uc: {
      uzaktan: "AsilPOS Uzaktan",
      sinanmadi: "henüz sınanmadı",
      kabul: "anahtarı kabul ediyor",
      oncekiOlarak: "panelin anahtarını yalnız önceki değer olarak kabul ediyor",
      red: "anahtarı reddediyor",
      tanimsiz: "kasa anahtarı tanımlı değil",
      yanit: (http: number) => `sınanamadı (HTTP ${http})`,
      ulasilamadi: "sınanamadı (ulaşılamadı)",
      oncekiniTanimiyor: "önceki anahtarı tanımıyor (eski sürüm)",
      oncekiTanimli: "önceki anahtar tanımlı",
    },
    kasa: {
      yok: "Kasa kurulu değil",
      bekliyor: (gun: string) => `Kurulum bekliyor · son geçerlilik ${gun}`,
      kurulu: (gun: string) => `Kasa kurulu · son gün ${gun}`,
      kuruluGelmedi: "Kasa kurulu · henüz gün sonu gelmedi",
      canli: (sube: string, gun: number) => `${sube} canlı: son ${gun} günde kasadan gün sonu geldi`,
      yeniKurulum: (gun: string | null) => `Bu şubede kurulu bir kasa var (${gun ? `son gün ${gun}` : "henüz gün sonu gelmedi"}). Yeni kurulum eski kasanın yerine geçer.`,
    },
    baskaSubede: {
      ozet: FEATURE_ELSEWHERE,
      kasasi: (sistem: string, sube: string) => `${sistem} ${sube} şubesinin kasası; ayarları ${sube} seçiliyken ya da Tümü'nde görünür.`,
      kasalari: (sistem: string, subeler: string) => `${sistem} ${subeler} şubelerinin kasası; ayarları o şubelerden biri seçiliyken ya da Tümü'nde görünür.`,
      git: (sube: string) => `${sube} ayarlarına geç`,
      ve: "ve",
    },
    guncelle: {
      istendi: (surum: string | null) => `Güncelleme istendi${parantez(surum)}: kasa gün kapalıyken kurar, gün açıksa gün kapanınca.`,
      guncel: "Kasa zaten en güncel sürümde.",
      kip: "Kanalın son sürümü bu kasanın menü kipini bilmiyor; gönderilmedi.",
      sabit: "Kasanın sürümü sabit; güncellemek için önce sabitlemeyi kaldırın.",
      gonderilmedi: "Kasa ucu güncellemeyi göndermedi.",
      sabitlendi: (surum: string | null) =>
        `Sabitleme gönderildi${parantez(surum)}, kasa bekleniyor: kasa bir sonraki bağlantısında uygular; o sürümde değilse gün kapalıyken o sürümü kurar.`,
      sabitKalkti: "Sabitleme kaldırıldı: kasa olağan güncellemeye döner.",
    },
  },
  en: {
    gonderYolu: GONDER_EN,
    gonderIpucu: `AsilPOS doesn’t send a rejected or deleted day again by itself: press ${GONDER_EN}.`,
    raporKalir: "Cash reports already saved stay and still count; if one was only a trial, delete it.",
    ret: {
      zCakisti: (gun, paneldeki, gelen) =>
        `The panel has Z ${paneldeki} for ${gun ?? "that day"}; AsilPOS sent ${zEN(gelen)}, so nothing was saved. If the one in AsilPOS is right, delete this day’s record, then press ${GONDER_EN} (AsilPOS doesn’t retry a rejected day by itself). If the one in AsilPOS shouldn’t be there, correct it there.`,
      kusurat: (gun, alan, para) =>
        `The end of day has an amount with decimals${parantez(gun)}: first field ${alan ?? "unknown"}. The branch’s currency (${para}) has no decimals, so amounts must be whole numbers; nothing was saved. Correct that day’s amounts in AsilPOS, then press ${GONDER_EN} (AsilPOS doesn’t retry by itself).`,
      sozlesme: (gun, alan) =>
        `The end of day didn’t match the expected format${parantez(gun)}: first field with a problem: ${alan ?? "unknown"}. Nothing was saved; does this version of AsilPOS work with the panel? Once it is put right, press ${GONDER_EN} (AsilPOS doesn’t retry by itself).`,
      baskaSube: (gun, gelen, beklenen) =>
        `The AsilPOS till is set to ${gelen ? `branch "${gelen}"` : "another branch"}${parantez(gun)}; the panel takes its end of day for ${beklenen ? `branch "${beklenen}"` : "AsilPOS’s own branch"}, so nothing was saved. Correct ${SUBE_KIMLIGI_EN} in AsilPOS, then press ${GONDER_EN} (AsilPOS doesn’t retry by itself).`,
      paraBirimi: (gun, gelen, beklenen) =>
        `The AsilPOS till sent the end of day in ${
          gelen ? `${gelen}${parantez(gun)}, but the branch’s currency is ${beklenen ?? "a different one"}` : `a currency other than the branch’s${parantez(beklenen)}${parantez(gun)}`
        }; nothing was saved. Check the till’s branch and country, then press ${GONDER_EN} (AsilPOS doesn’t retry by itself).`,
      yazilamadi: (gun) => `The panel couldn’t save the end of day${parantez(gun)}: database error. AsilPOS tries again by itself; if it goes on, look for [asilpos] in the Vercel log.`,
      baska: (gun, kod) => `${kod}${parantez(gun)}`,
      silindi: (gun, an) => `The record for ${gun ?? "that day"} was deleted on ${an}`,
      kayitYok: (gun) => `The panel has no record for ${gun ?? "that day"}`,
    },
    imzasiz: {
      buyuk: "A request larger than 256 KB arrived; if it came from AsilPOS, check what it sends",
      imza: "A request arrived whose signature couldn’t be checked; if it came from AsilPOS, check the key and the till’s clock (±5 min)",
      sayac: (ne, an, kez) => `${ne}. Last on ${an}, at least ${cogul(kez, "time", "times")} so far.`,
    },
    ozet: {
      anahtar: {
        subeAnahtari: "the branch key",
        yok: (ad) => `${ad} isn’t set`,
        kisa: (ad) => `${ad} is shorter than 32 characters`,
        siteninki: (ad) => `${ad} is the same as the site’s key (KARAOKE_SYNC_SECRET)`,
        baskaSubenin: "the key is the same as another branch’s AsilPOS key",
        kapali: (sorun) => `${sorun}: the connection is off. Create a separate key of at least 32 characters.`,
        subeyeKaydedin: "Save a key in Branch settings or send a setup code.",
      },
      gunReddedildi: (gun) => `${gun} was rejected`,
      sonReddedildi: "The last end of day was rejected",
      reddedilen: (n) => (n === 1 ? "1 end of day was rejected" : `${n} ends of day were rejected`),
      gunBekleniyor: (gun) => `Waiting for Send in AsilPOS for ${gun}`,
      gunlerBekleniyor: (n) => `Waiting for Send in AsilPOS for ${cogul(n, "day", "days")}`,
      sonGun: (gun, z, an) => `Last end of day ${gun} (Z ${z}), received ${an}.`,
      baglantiKapali: "Connection off",
      gelemez: (gun, sorun) => `The switch-over day is set (${gun}) but ${sorun}: AsilPOS days can’t arrive.`,
      saklanan: (n) => `${n === 1 ? "1 day that arrived earlier is" : `${n} days that arrived earlier are`} kept: product sales aren’t counted, a Cash report already saved is.`,
      kurulmadi: "Not set up",
      henuzKurulmadi: (eskiKasa) => (eskiKasa ? "Not set up yet · the old till is in use." : "Not set up yet."),
      bagli: "Connected",
      bagliDeneme: "Connected · no switch-over day set: days from AsilPOS are kept as a trial.",
      bagliGelmedi: (eskiKasa) => `Connected · no switch-over day set: no end of day has arrived yet.${eskiKasa ? " The old till still counts." : ""}`,
      denemeGunleri: (n) => `${cogul(n, "trial day", "trial days")}: product sales aren’t counted, a Cash report already saved is.`,
      gecisBekliyor: "Switch-over pending",
      yarin: "tomorrow",
      gunSonra: (n) => `in ${cogul(n, "day", "days")}`,
      gecisGunu: (gun, kalan, eskiKasa) => `Switch-over day ${gun} (${kalan}). Until then the ${eskiKasa ? "old till still counts" : "days that arrive count as a trial"}.`,
      kasaAsilpos: (gun) => `The till is AsilPOS (since ${gun}).`,
      gecistenBeriYok: "No end of day has arrived since the switch-over day.",
      gecistenOnce: (n) => `${n === 1 ? "1 day before the switch-over day is a trial" : `${n} days before the switch-over day are a trial`} (not counted).`,
      raporNotu: "On trial days product sales aren’t counted; a Cash report already saved is.",
      eksikGunler: (n, gunler, dahasi) =>
        `${cogul(n, "day", "days")} without an end of day: ${gunler}${dahasi > 0 ? ` and ${dahasi} more` : ""}. In AsilPOS, look at the outbox under Admin › Website and Asil panel (Admin › Asil panel on a till with no website); a rejected day is sent again with Till › Past days › Z report › Send.`,
    },
    uc: {
      uzaktan: "AsilPOS Uzaktan",
      sinanmadi: "not tested yet",
      kabul: "accepts the key",
      oncekiOlarak: "accepts the panel’s key only as the previous value",
      red: "rejects the key",
      tanimsiz: "the till key isn’t set there",
      yanit: (http) => `couldn’t be tested (HTTP ${http})`,
      ulasilamadi: "couldn’t be tested (no answer)",
      oncekiniTanimiyor: "doesn’t accept the previous key (old version)",
      oncekiTanimli: "the previous key is set",
    },
    kasa: {
      yok: "No till set up",
      bekliyor: (gun) => `Waiting to be set up · valid until ${gun}`,
      kurulu: (gun) => `Till set up · last day ${gun}`,
      kuruluGelmedi: "Till set up · no end of day yet",
      canli: (sube, gun) => `${sube} is live: the till sent an end of day in the last ${cogul(gun, "day", "days")}`,
      yeniKurulum: (gun) => `This branch already has a till set up (${gun ? `last day ${gun}` : "no end of day yet"}). The new setup replaces the old till.`,
    },
    baskaSubede: {
      ozet: "Not used in this branch",
      kasasi: (sistem, sube) => `${sistem} is the till of ${sube}; its settings appear when you choose ${sube} or All branches.`,
      kasalari: (sistem, subeler) => `${sistem} is the till of ${subeler}; its settings appear when you choose one of those branches or All branches.`,
      git: (sube) => `Open settings for ${sube}`,
      ve: "and",
    },
    guncelle: {
      istendi: (surum) => `Update requested${parantez(surum)}: the till installs it while the day is closed; if the day is open, once it is closed.`,
      guncel: "The till is already on the latest version.",
      kip: "The latest version doesn’t support this till’s menu mode; the update wasn’t sent.",
      sabit: "The till is pinned to a version; to update it, remove the pin first.",
      gonderilmedi: "AsilPOS Uzaktan didn’t send the update.",
      sabitlendi: (surum) => `Version pinned${parantez(surum)}, waiting for the till: it applies this the next time it connects; if it isn’t on that version, it installs it while the day is closed.`,
      sabitKalkti: "Pin removed: the till goes back to normal updates.",
    },
  },
});
