/**
 * Bildirim alıcıları ve hesaplar (denetim E-52, E-53; docs/BILDIRIMLER.md › Alıcılar ve hesaplar): kasa raporu
 * e-postasının alıcıları ve sabah e-postasının (bekçi uyarısı ve deneme de) bildirim adresleri tutar, ödeme ve maliyet
 * taşır. Bir adres paneldeki bir hesaba aitse e-postayı yalnız etkin bir yöneticinin hesabıysa alır: personel ve müdür
 * hesabının, pasif hesabın ya da kaldırılan rolün (muhasebeci, 4 Aralık 2026) hesabının adresi gönderim anında düşer;
 * hesabı olmayan adres (sahibin kişisel adresi) kalır. Müdür (docs/ROLLER.md): kasa raporunu panelde şubesinin
 * rakamlarıyla görür; ama listeler şubeler arasında ortak olabilir ("Tuzla ile aynı"), kasa e-postası karaoke ön
 * ödemesini, sabah e-postası işletmenin ödemelerini ve maliyetini taşır: tutucu seçenek, müdür hesabına e-posta gitmez.
 * Kaydederken de denetlenir (adres eklemek, kasa alıcıları); ama gönderim ona güvenmez: kayıttan sonra personele
 * indirilen ya da pasif yapılan hesap da düşer, yönetici zilde ve listede görür. Saf: sunucu, ekranlar ve testler
 * paylaşır. Muhasebe paketinin alıcı listesi (muhasebeciye aylık e-posta) 4 Aralık 2026'da kaldırıldı.
 */

import type { Role } from "./constants";
import { isRetiredRole } from "./roles";
import { kapsamliMi, type KapsamKisisi } from "./yonetici-kapsami";
import type { Dil } from "./dil";
import { geriOku } from "./dil/geri-oku";
import { aliciEkranMetin } from "./alici-ekran-metin";
import { aliciMetin } from "./alici-metin";

/**
 * Adres neden e-posta almaz: personel ya da müdür hesabının ya da pasif bir hesabın adresi; `kapsamli`: şubelerle sınırlı
 * yöneticinin adresi ve e-posta onun şubelerinin dışını da taşıyor (docs/ROLLER.md › Şubelerle sınırlı yönetici)
 */
export type BlockReason = "staff" | "manager" | "inactive" | "kapsamli";

export interface DroppedRecipient {
  email: string;
  reason: BlockReason;
}

/** Ödeme ve maliyet taşıyan listeler: kasa raporu alıcıları, sabah e-postasının bildirim adresleri */
export type RecipientList = "cash" | "digest";

export const RECIPIENT_LISTS: readonly RecipientList[] = ["cash", "digest"];

export const recipientListLabel = (dil: Dil = "tr"): Record<RecipientList, string> => {
  const m = aliciMetin(dil);
  return {
    cash: m.kasaRaporuAlicilari,
    digest: m.sabahEPostasininBildirim,
  };
};
export const RECIPIENT_LIST_LABEL = recipientListLabel();

/** Hesabın e-posta alması engelleniyor mu; engelliyse nedeni (hesap yoksa null: adres e-postayı alır) */
export function blockReasonOf(account: { role: Role; active: boolean } | null | undefined): BlockReason | null {
  if (!account) return null;
  if (account.role === "staff") return "staff";
  if (account.role === "manager") return "manager";
  // Kaldırılan rol (muhasebeci): hesabı göçle pasif yapıldı, oturum açamaz; adresine e-posta gitmez
  if (isRetiredRole(account.role)) return "inactive";
  // Varsayılan kapalı: tanınmayan rol de almaz
  // yönetici-kapsamı: muaf rolün kendisi; sınırlı yöneticinin kapsamı aliciRetNedeni'nde
  if (account.role !== "admin") return "staff";
  return account.active ? null : "inactive";
}

/**
 * E-postanın içeriği kimin verisi: "firma" bütün şubeler (yurt dışı dahil) ve sistem uyarıları; değilse yalnız verilen
 * şubeler
 */
export type AliciHedefi = "firma" | { subeler: readonly string[] };

/** Adresin hesabı: rolü, etkin mi ve şubelerle sınırlı yöneticiyse kapsamı (değilse null) */
export interface AliciHesabi {
  role: Role;
  active: boolean;
  kapsam?: KapsamKisisi | null;
}

/**
 * Hesap bu e-postayı alır mı: önce `blockReasonOf`; şubelerle sınırlı yönetici (K19) firmaya giden e-postayı hiç almaz, şubeye
 * bağlı e-postayı yalnız bütün şubeleri onunsa alır. İşletme geneli onun değilse e-postası işletme geneli bölümler olmadan
 * kurulur (digestGroups `yalnizSube`), bütün Türk lirası kasaları seçili olsa da
 */
export function aliciRetNedeni(hesap: AliciHesabi | null | undefined, hedef: AliciHedefi): BlockReason | null {
  const ret = blockReasonOf(hesap);
  const k = hesap?.kapsam;
  if (ret || !k || !kapsamliMi(k)) return ret;
  if (hedef === "firma") return "kapsamli";
  return hedef.subeler.length > 0 && hedef.subeler.every((id) => k.subeKapsami!.includes(id)) ? null : "kapsamli";
}

/** Adres karşılaştırması: büyük-küçük harf fark etmez (adresler küçük harfle saklanır; eski satırlar için de) */
export const emailKey = (email: string) => email.trim().toLocaleLowerCase("en");

/**
 * Alıcılar dillerine göre, listenin sırasıyla: dil başına bir e-posta yazılır, kimseye başkasının dilindeki gitmez
 * (docs/BILDIRIMLER.md › Alıcının dili). Türkçe grup önce; hepsi aynı dildeyse tek grup
 */
export function dileGore(emails: readonly string[], dilOf: (email: string) => Dil): { dil: Dil; to: string[] }[] {
  return (["tr", "en"] as const).map((dil) => ({ dil, to: emails.filter((e) => dilOf(e) === dil) })).filter((g) => g.to.length > 0);
}

/** Listeyi gidecek ve düşen adreslere ayırır (sıra korunur). `blocked`: emailKey → neden */
export function splitByBlocked(emails: readonly string[], blocked: ReadonlyMap<string, BlockReason>): { to: string[]; dropped: DroppedRecipient[] } {
  const to: string[] = [];
  const dropped: DroppedRecipient[] = [];
  for (const email of emails) {
    const reason = blocked.get(emailKey(email));
    if (reason) dropped.push({ email, reason });
    else to.push(email);
  }
  return { to, dropped };
}

const REASON_SHORT = (m: typeof aliciMetin.tr): Record<BlockReason, string> => ({ staff: m.personelHesabi, manager: m.mudurHesabi, inactive: m.pasifHesap, kapsamli: m.subelerleSinirliYonetici });

/** Listedeki satırın notu: "Personel hesabının adresi · e-posta gitmez" */
export const blockRowText = (dil: Dil = "tr"): Record<BlockReason, string> => {
  const m = aliciMetin(dil);
  return {
    staff: m.personelHesabininAdresiE,
    manager: m.mudurHesabininAdresiE,
    inactive: m.pasifBirHesabinAdresi,
    kapsamli: m.subelerleSinirliYoneticininAdresi,
  };
};
export const BLOCK_ROW_TEXT = blockRowText();

/** "ayse@ornek.com (personel hesabı), eski@ornek.com (pasif hesap)" */
export function droppedListText(dropped: readonly DroppedRecipient[], dil: Dil = "tr"): string {
  return dropped.map((d) => `${d.email} (${REASON_SHORT(aliciMetin(dil))[d.reason]})`).join(", ");
}

/** Düşenlerin arasında şubelerle sınırlı yönetici var mı (metinler yalnız o zaman değişir) */
const sinirliVar = (dropped: readonly { reason: BlockReason }[]) => dropped.some((d) => d.reason === "kapsamli");

/** Gönderim günlüğünün eki: " · 1 adres atlandı (personel, müdür ya da pasif hesap)"; düşen yoksa boş */
export function droppedLogSuffix(dropped: readonly { reason: BlockReason }[]): string {
  return dropped.length ? ` · ${dropped.length} adres atlandı (${sinirliVar(dropped) ? "personel, müdür, pasif ya da şubelerle sınırlı hesap" : "personel, müdür ya da pasif hesap"})` : "";
}

/** Listeye neden konmadığı */
const WHY = (m: typeof aliciMetin.tr): Record<RecipientList, string> => ({
  cash: m.kasaEPostasindaKaraoke,
  digest: m.sabahEPostasindaOdemeler,
});


/**
 * Yöneticinin listeye yazdığı adres bir hesabın ve o hesap e-postayı almıyor (Kasa › Rapor alıcıları; Hatırlatıcılar ›
 * Bildirim adresleri)
 */
export function recipientRefusal(list: RecipientList, d: DroppedRecipient, dil: Dil = "tr"): string {
  const m = aliciMetin(dil);
  if (d.reason === "staff") return m.birPersonelHesabininAdresi(d.email, WHY(m)[list]);
  if (d.reason === "manager") return m.birMudurHesabininAdresi(d.email, WHY(m)[list], m.mudurKasaRaporunuPanelde);
  if (d.reason === "kapsamli") return m.subelerleSinirliBirYoneticinin(d.email);
  return m.pasifBirHesabinAdresi2(d.email);
}

/**
 * Şubelerle sınırlı yöneticinin yazamadığı adres (bildirim adresleri ve kasa raporu alıcıları): adresin başka şubenin
 * listesinde ya da hesabında olduğu ve hesabın türü söylenmez
 */
export const adresReddi = (email: string, dil: Dil = "tr") => {
  const m = aliciMetin(dil);
  return m.buListeyeEklenemiyorGerekirse(email);
};

/**
 * Personel ve müdür Hesabım'da giriş e-postasını bir bildirim listesindeki adrese çeviremez (E-52): o adres gönderimde
 * düşerdi, kasa ya da sabah e-postası sahibine uyarısız gitmezdi. Başka bir hesabın adresine
 * de aynı metinle: personel adres deneyerek kimin listede olduğunu öğrenemesin (yöneticiye nedeni ayrı yazılır)
 */
export const PROFILE_LIST_REFUSAL = "Bu adres giriş e-postanız olamaz; başka bir adres yazın ya da yöneticiye sorun.";

/**
 * Personel ve müdür, adresi bir bildirim listesindeyken giriş e-postasını değiştiremez: gönderim adresi hesaba bakarak
 * düşürür, hesabı kalmayan eski adres hesabı olmayan bir adres gibi yeniden e-posta alırdı (kasa farkı, ödemeler, kâr)
 * ve zil susardı
 */
export const PROFILE_OWN_LIST_REFUSAL = "Giriş e-postanız bildirim listesinde; değiştirmek için yöneticiye yazın.";

/** "kasa raporu alıcıları" / "kasa raporu alıcıları ve sabah e-postasının bildirim adresleri" */
export function listsText(lists: readonly RecipientList[], dil: Dil = "tr"): string {
  const m = aliciMetin(dil);
  const labels = lists.map((l) => recipientListLabel(dil)[l]);
  return labels.length > 2 ? m.ve(labels.slice(0, -1).join(", "), labels[labels.length - 1]) : labels.join(m.ve2);
}

/**
 * Kullanıcılar: kaydedilen hesap e-posta almıyor (personel, müdür ya da pasif) ve adresi bir listede. Gönderim onu
 * zaten düşürür; yönetici listeyi temizlesin diye söylenir
 */
export function userListNotice(user: { name: string; email: string }, reason: BlockReason, lists: readonly RecipientList[]): string {
  const who = reason === "staff" ? "personel hesabına" : reason === "manager" ? "müdür hesabına" : reason === "kapsamli" ? "şubelerle sınırlı yöneticiye" : "pasif hesaba";
  return `${user.name} (${user.email}) ${listsText(lists)} arasında; ${who} bu e-posta gitmez. Gerekmiyorsa listeden kaldırın.`;
}

/**
 * Kullanıcılar: e-posta almayan (personel, müdür ya da pasif) hesabın eski adresi bir listede ve artık hiçbir hesaba ait
 * değil (giriş e-postası değişti ya da hesap silindi). Gönderim onu hesabı olmayan adres sayar, e-posta gider; yönetici
 * istemiyorsa listeden kaldırsın diye söylenir
 */
export function oldAddressNotice(user: { name: string; email: string }, lists: readonly RecipientList[], why: "rename" | "delete"): string {
  const what = why === "rename" ? `${user.name} hesabının eski adresi ${user.email}` : `${user.name} (${user.email})`;
  const because = why === "rename" ? "adres artık hiçbir hesaba ait değil" : "hesap silindiği için adres hiçbir hesaba ait değil";
  return `${what} ${listsText(lists)} arasında; ${because}, bu adrese e-posta gider. Gerekmiyorsa listeden kaldırın.`;
}

/**
 * Şubelerle sınırlı yöneticinin hesabı silindi ya da giriş e-postası değişti: eski adresin bildirim satırı onun şubelerinin
 * dışını da taşıyordu, aynı işlemde kapatıldı (sinirliAdresiKapat)
 */
export function kapananAdresNotu(user: { name: string; email: string }, why: "rename" | "delete"): string {
  const what = why === "rename" ? `${user.name} hesabının eski adresi ${user.email}` : `${user.name} (${user.email})`;
  return `${what} ${RECIPIENT_LIST_LABEL.digest} arasında kapatıldı: adres onun şubelerinden fazlasının e-postasına yazılıydı. Gerekiyorsa listeden yeniden açın.`;
}

/** Listenin bütün adresleri düştü: "Alıcıların hepsi personel, müdür ya da pasif hesaba ait: ayse@… (personel hesabı)." */
export function allDroppedSentence(subject: "Alıcıların" | "Etkin bildirim adreslerinin", dropped: readonly DroppedRecipient[], dil: Dil = "tr"): string {
  const m = aliciMetin(dil);
  const ozne = subject === "Alıcıların" ? m.alicilarin : m.etkinAdreslerin;
  if (sinirliVar(dropped)) return m.hicbiriBuEPostayi(ozne, droppedListText(dropped, dil));
  return m.hepsiPersonelMudurYa(ozne, droppedListText(dropped, dil));
}

/** Saklanan `allDroppedSentence` (Türkçe) okuyanın dilinde: adresler aynı, hesapların türü çevrilir; o cümle değilse null */
export function allDroppedOku(metin: string, dil: Dil): string | null {
  const [tr, m] = [aliciMetin.tr, aliciMetin(dil)];
  for (const k of ["hepsiPersonelMudurYa", "hicbiriBuEPostayi"] as const) {
    const p = geriOku(tr[k], metin);
    const ozne = p?.[0] === tr.alicilarin ? m.alicilarin : p?.[0] === tr.etkinAdreslerin ? m.etkinAdreslerin : null;
    if (!p || !ozne) continue;
    const [eski, yeni] = [REASON_SHORT(tr), REASON_SHORT(m)];
    return m[k](ozne, (Object.keys(eski) as BlockReason[]).reduce((s, r) => s.replaceAll(`(${eski[r]})`, `(${yeni[r]})`), p[1]));
  }
  return null;
}

/** Zilin satırı: listenin adı, ayarın yeri ve bağlantısı */
const BELL: Record<RecipientList, { what: string; where: string; href: string }> = {
  cash: { what: "Kasa raporu e-postası", where: "Kasa › Rapor alıcıları'ndan", href: "/panel/kasa#rapor-alicilari" },
  digest: { what: "Sabah e-postası", where: "Hatırlatıcılar › E-posta bildirimleri'nden", href: "/panel/hatirlaticilar#e-posta-bildirimleri" },
};

/** Zilin satırı: listedeki adreslerden gönderilmeyenler (yalnız yönetici) */
export function blockedBell(list: RecipientList, dropped: readonly DroppedRecipient[]): { id: string; title: string; body: string; href: string } {
  const n = dropped.length;
  const { what, where, href } = BELL[list];
  return {
    id: `alici-${list}-${dropped.map((d) => `${emailKey(d.email)}:${d.reason}`).join(",")}`,
    title: `${what} ${n === 1 ? "bir adrese" : `${n} adrese`} gitmiyor`,
    body: dropped.every((d) => d.reason === "kapsamli")
      ? `${droppedListText(dropped)}: seçili şubelerin hepsi onun değil. Adresi ${where} kaldırın ya da yalnız onun şubelerini seçin.`
      : `${droppedListText(dropped)}: bu hesaplara ödeme ve maliyet e-postası gitmez. Adresi ${where} kaldırın ya da doğru adresi yazın.`,
    href,
  };
}

/** Sabah e-postasının alıcı grubu (digestGroups) */
export interface DigestGroup {
  /** Grubun şubeleri; boş: işletmenin tamamı (firmaya giden ya da `ana`) */
  branchIds: string[];
  emails: string[];
  /** "Türk lirası şubeleri" grubu: işletme geneli kayıtlar dahil, yabancı para birimli kasanın hiçbir kaydı yok (yalnız varsa) */
  ana?: true;
  /**
   * Grubun adresleri işletme geneli onun olmayan, şubelerle sınırlı yöneticilerin (hesabı ya da yazdığı adres): e-postaya işletme geneli bölüm (şubesiz ödeme
   * ve fatura, zam, günlük işler) girmez (yalnız varsa)
   */
  yalnizSube?: true;
}

/** `ana` grubunun adı (önizleme, hata satırı) */
export const ANA_GRUP_ADI = aliciEkranMetin.tr.anaGrup;
/** `ana` grubunun e-postasının kapsam notu */
export const ANA_GRUP_NOTU = "Türk lirası şubelerinin ve işletme genelinin e-postası; yurt dışı şubelerin kayıtları burada yok.";

/**
 * Sabah e-postasının alıcı grupları (şube kapsamı C P1-11; docs/BILDIRIMLER.md › Sabah e-postası): adresin şubeleri boşsa
 * bütün şubelerin e-postası (bugünkü tek e-posta, `branchIds` boş); değilse aynı şube kümesindeki adresler bir e-posta
 * alır. Şubeleri açıkça yazılmış ve bütün kasaları kapsayan adres (K19): yabancı para birimli kasa yokken firmaya giden grupta
 * (içerik zaten aynı), varken (`yabanciKasaVar`) ayrı `ana` grubunda: firmaya giden e-posta yabancı kasanın belgesini ve
 * listelerini de taşır, bu adres onları istememiştir. Kapanmış ya da silinmiş şube yok sayılır; seçili şubelerinin hiçbiri
 * açık değilse adres hiçbir gruba girmez (kapsamı sessizce "bütün şubeler"e genişlemez; Hatırlatıcılar'daki satırı bunu
 * söyler, branchesClosed). Sıra: bütün şubeler önce, sonra `ana`, sonra kasaların sırası. Sabah özeti `tills` olarak ana para
 * birimindeki kasaları verir (P6, toplamaSubeleri): başka para birimli şubeye bağlı adres o şubenin ayrı e-postasını alır
 * (PN09, src/lib/ozet-para.ts yabanciOzetGruplari). `yalnizSube`: işletme geneli bölümleri görmeyecek adres
 * (hesabı, ya da satırın `branchOnly`si); bütün kasalar seçili olsa da kendi şubelerinin grubunda (şubeleri yazılı)
 */
export function digestGroups(
  rows: readonly { email: string; branchIds: readonly string[]; branchOnly?: boolean }[],
  tills: readonly { id: string }[],
  o: { yabanciKasaVar?: boolean; yalnizSube?: (email: string) => boolean } = {},
): DigestGroup[] {
  const groups = new Map<string, DigestGroup>();
  for (const r of rows) {
    if (branchesClosed(r.branchIds, tills)) continue;
    const ids = tills.filter((t) => r.branchIds.includes(t.id)).map((t) => t.id);
    const yalnizSube = ids.length > 0 && (!!r.branchOnly || !!o.yalnizSube?.(r.email));
    const branchIds = ids.length === 0 || (ids.length === tills.length && !yalnizSube) ? [] : ids;
    const ana = !branchIds.length && r.branchIds.length > 0 && !!o.yabanciKasaVar;
    const key = `${ana ? "ana" : branchIds.join(",")}${yalnizSube ? "|yalniz" : ""}`;
    const g = groups.get(key) ?? { branchIds, emails: [], ...(ana ? { ana: true as const } : {}), ...(yalnizSube ? { yalnizSube: true as const } : {}) };
    g.emails.push(r.email);
    groups.set(key, g);
  }
  const rank = (g: DigestGroup) => (g.branchIds.length ? tills.findIndex((t) => t.id === g.branchIds[0]) + 1 : g.ana ? 0.5 : 0);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

/**
 * Bildirim günlüğünde atlanan yabancı payın anahtarının öneki (P6; PN09'a dek sabah özeti yabancı şubenin alıcısını
 * atlayıp günlüğe yazıyordu). Yeni satır yazılmaz; eski satırlar Son gönderimler'de "atlandı" diye görünür
 */
export const PARA_ATLANDI_ONEKI = "para-atlandi:";

/**
 * Hatırlatıcılar › E-posta bildirimleri'ndeki satırın notu (PN09): adresin şubelerinden para birimi Türk lirası olmayan açık
 * kasalar varsa o şubelerin ayrı özetinin gittiği; yoksa null (bugün hep null). `only` değilse Türk lirası şubelerinin
 * e-postasının da gittiği söylenir. Tutar yazmaz
 */
export function foreignBranchNote(
  branchIds: readonly string[] | undefined,
  tills: readonly { id: string }[],
  foreignTills: readonly { id: string; name: string; currency?: string | null }[],
  dil: Dil = "tr",
): string | null {
  const m = aliciEkranMetin(dil);
  const hit = foreignTills.filter((t) => branchIds?.includes(t.id));
  if (!hit.length) return null;
  const adlar = hit.map((b) => `${b.name} (${b.currency ?? m.bilinmeyenPara})`).join(", ");
  const only = branchesClosed(branchIds, tills);
  return m.yabanciOzet(adlar, only);
}

/**
 * E-posta önizlemesinin alıcı grubu (şube ayrımı parça 6): soldan birden çok kasa açıkken bir kasa (fiziksel şube)
 * seçiliyse o şubeye bağlı alıcıların e-postası (`digestGroups`'un [şube] grubu); "Tümü"de, online kanalda ve tek kasada
 * firmaya giden e-posta (null)
 */
export function digestPreviewGroup<T extends { id: string }>(scope: string, tills: readonly T[]): T | null {
  return tills.length > 1 ? (tills.find((t) => t.id === scope) ?? null) : null;
}

/**
 * Önizlemenin başlığındaki alıcı grubu (şube ayrımı parça 6): şube seçiliyken o şubeye bağlı alıcıların e-postası,
 * "Tümü"de firmaya giden e-posta (şubelerle sınırlı yöneticide `ANA_GRUP_ADI`)
 */
export function previewGroupText(group: string | null, dil: Dil = "tr"): string {
  const m = aliciEkranMetin(dil);
  if (group === ANA_GRUP_ADI) return m.onizlemeAna;
  return group ? m.onizlemeSube(group) : m.onizlemeFirma;
}

/**
 * Haftalık özetin önizlemesinde şube seçiliyken not (şube ayrımı parça 6): haftalık özetin şube grubu yok, firmaya gider
 */
export function weeklyPreviewNote(branch: string | null, yabanci = false, dil: Dil = "tr"): string | null {
  const m = aliciEkranMetin(dil);
  // Başka para birimli kasa (PN09): o şubenin ayrı özeti, yöneticilere; işletme geneli özet ayrıca gider
  if (branch && yabanci) return m.haftalikYabanci(branch);
  return branch ? m.haftalikSube(branch) : null;
}

/** Adres şubeye bağlı ama seçili şubelerinin hiçbiri açık kasa değil: sabah e-postasını ve gün sonu yedeğini almaz */
export function branchesClosed(branchIds: readonly string[] | undefined, tills: readonly { id: string }[]): boolean {
  return !!branchIds?.length && !branchIds.some((id) => tills.some((t) => t.id === id));
}

/**
 * Ödeme kalemi grubun e-postasına girer mi: bütün şubelerde (şubeye bağlı olmayan, firmaya giden grup) hepsi; şubeye bağlı
 * grupta yalnız şubesinin kalemi. Şubesiz (işletme geneli, şubesi seçilmemiş) kalem şube grubuna girmez: firmaya giden
 * e-postadadır (şube ayrımı 3, 2 Aralık 2026; önceden her şube grubuna giderdi). Firmaya giden grup yoksa (bütün alıcılar
 * tek tek şubelere bağlı: `hasFirmGroup` false) şubesiz kalemin gideceği başka yer olmaz; ödeme kaçmasın diye eski kuralla
 * her şube grubuna gider
 */
export function digestItemInGroup(branchId: string | null, groupBranchIds: readonly string[], hasFirmGroup = true): boolean {
  if (groupBranchIds.length === 0) return true;
  return branchId !== null ? groupBranchIds.includes(branchId) : !hasFirmGroup;
}

/** Alıcı gruplarında işletme genelini taşıyan (şubeye bağlı olmayan: firmaya giden ya da `ana`) bir grup var mı (`digestGroups` çıktısı) */
export function hasFirmDigestGroup(groups: readonly { branchIds: readonly string[] }[]): boolean {
  return groups.some((g) => g.branchIds.length === 0);
}
