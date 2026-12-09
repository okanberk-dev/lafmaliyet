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

/** Adres neden e-posta almaz: personel ya da müdür hesabının ya da pasif bir hesabın adresi */
export type BlockReason = "staff" | "manager" | "inactive";

export interface DroppedRecipient {
  email: string;
  reason: BlockReason;
}

/** Ödeme ve maliyet taşıyan listeler: kasa raporu alıcıları, sabah e-postasının bildirim adresleri */
export type RecipientList = "cash" | "digest";

export const RECIPIENT_LISTS: readonly RecipientList[] = ["cash", "digest"];

export const RECIPIENT_LIST_LABEL: Record<RecipientList, string> = {
  cash: "kasa raporu alıcıları",
  digest: "sabah e-postasının bildirim adresleri",
};

/** Hesabın e-posta alması engelleniyor mu; engelliyse nedeni (hesap yoksa null: adres e-postayı alır) */
export function blockReasonOf(account: { role: Role; active: boolean } | null | undefined): BlockReason | null {
  if (!account) return null;
  if (account.role === "staff") return "staff";
  if (account.role === "manager") return "manager";
  // Kaldırılan rol (muhasebeci): hesabı göçle pasif yapıldı, oturum açamaz; adresine e-posta gitmez
  if (isRetiredRole(account.role)) return "inactive";
  // Varsayılan kapalı: tanınmayan rol de almaz
  if (account.role !== "admin") return "staff";
  return account.active ? null : "inactive";
}

/** Adres karşılaştırması: büyük-küçük harf fark etmez (adresler küçük harfle saklanır; eski satırlar için de) */
export const emailKey = (email: string) => email.trim().toLocaleLowerCase("en");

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

const REASON_SHORT: Record<BlockReason, string> = { staff: "personel hesabı", manager: "müdür hesabı", inactive: "pasif hesap" };

/** Listedeki satırın notu: "Personel hesabının adresi · e-posta gitmez" */
export const BLOCK_ROW_TEXT: Record<BlockReason, string> = {
  staff: "Personel hesabının adresi · e-posta gitmez",
  manager: "Müdür hesabının adresi · e-posta gitmez",
  inactive: "Pasif bir hesabın adresi · e-posta gitmez",
};

/** "ayse@ornek.com (personel hesabı), eski@ornek.com (pasif hesap)" */
export function droppedListText(dropped: readonly DroppedRecipient[]): string {
  return dropped.map((d) => `${d.email} (${REASON_SHORT[d.reason]})`).join(", ");
}

/** Gönderim günlüğünün eki: " · 1 adres atlandı (personel, müdür ya da pasif hesap)"; düşen yoksa boş */
export function droppedLogSuffix(dropped: readonly unknown[]): string {
  return dropped.length ? ` · ${dropped.length} adres atlandı (personel, müdür ya da pasif hesap)` : "";
}

/** Listeye neden konmadığı */
const WHY: Record<RecipientList, string> = {
  cash: "kasa e-postasında karaoke ön ödemesi var",
  digest: "sabah e-postasında ödemeler, fatura tutarları ve maliyet rakamları var",
};

/** Müdürün adresinde ret metninin sonu: kasa raporunu panelde şubesinin rakamlarıyla görür */
const MANAGER_NOTE = "Müdür kasa raporunu panelde görür; yöneticinin adresini girin.";

/**
 * Yöneticinin listeye yazdığı adres bir hesabın ve o hesap e-postayı almıyor (Kasa › Rapor alıcıları; Hatırlatıcılar ›
 * Bildirim adresleri)
 */
export function recipientRefusal(list: RecipientList, d: DroppedRecipient): string {
  if (d.reason === "staff") return `${d.email} bir personel hesabının adresi; ${WHY[list]}. Yöneticinin adresini girin.`;
  if (d.reason === "manager") return `${d.email} bir müdür hesabının adresi; ${WHY[list]}. ${MANAGER_NOTE}`;
  return `${d.email} pasif bir hesabın adresi; pasif hesaba e-posta gitmez. Hesabı Kullanıcılar'dan silerseniz adres alıcı olabilir.`;
}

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
export function listsText(lists: readonly RecipientList[]): string {
  const labels = lists.map((l) => RECIPIENT_LIST_LABEL[l]);
  return labels.length > 2 ? `${labels.slice(0, -1).join(", ")} ve ${labels[labels.length - 1]}` : labels.join(" ve ");
}

/**
 * Kullanıcılar: kaydedilen hesap e-posta almıyor (personel, müdür ya da pasif) ve adresi bir listede. Gönderim onu
 * zaten düşürür; yönetici listeyi temizlesin diye söylenir
 */
export function userListNotice(user: { name: string; email: string }, reason: BlockReason, lists: readonly RecipientList[]): string {
  const who = reason === "staff" ? "personel hesabına" : reason === "manager" ? "müdür hesabına" : "pasif hesaba";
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

/** Listenin bütün adresleri düştü: "Alıcıların hepsi personel, müdür ya da pasif hesaba ait: ayse@… (personel hesabı)." */
export function allDroppedSentence(subject: "Alıcıların" | "Etkin bildirim adreslerinin", dropped: readonly DroppedRecipient[]): string {
  return `${subject} hepsi personel, müdür ya da pasif hesaba ait: ${droppedListText(dropped)}.`;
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
    body: `${droppedListText(dropped)}: bu hesaplara ödeme ve maliyet e-postası gitmez. Adresi ${where} kaldırın ya da doğru adresi yazın.`,
    href,
  };
}

/**
 * Sabah e-postasının alıcı grupları (şube kapsamı C P1-11; docs/BILDIRIMLER.md › Sabah e-postası): adresin şubeleri boşsa
 * ya da bütün kasaları kapsıyorsa bütün şubelerin e-postası (bugünkü tek e-posta, `branchIds` boş); değilse aynı şube
 * kümesindeki adresler bir e-posta alır. Kapanmış ya da silinmiş şube yok sayılır; seçili şubelerinin hiçbiri açık
 * değilse adres hiçbir gruba girmez (kapsamı sessizce "bütün şubeler"e genişlemez; Hatırlatıcılar'daki satırı bunu
 * söyler, branchesClosed). Sıra: bütün şubeler önce, sonra kasaların sırası. Sabah özeti `tills` olarak ana para
 * birimindeki kasaları verir (P6, toplamaSubeleri): başka para birimli şubeye bağlı adres `digestForeignSkips` ile günlüğe
 */
export function digestGroups(rows: readonly { email: string; branchIds: readonly string[] }[], tills: readonly { id: string }[]): { branchIds: string[]; emails: string[] }[] {
  const groups = new Map<string, { branchIds: string[]; emails: string[] }>();
  for (const r of rows) {
    if (branchesClosed(r.branchIds, tills)) continue;
    const ids = tills.filter((t) => r.branchIds.includes(t.id)).map((t) => t.id);
    const branchIds = ids.length === 0 || ids.length === tills.length ? [] : ids;
    const key = branchIds.join(",");
    const g = groups.get(key) ?? { branchIds, emails: [] };
    g.emails.push(r.email);
    groups.set(key, g);
  }
  const rank = (g: { branchIds: string[] }) => (g.branchIds.length ? tills.findIndex((t) => t.id === g.branchIds[0]) + 1 : 0);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

/**
 * Sabah özetinde atlanan yabancı para birimli şube payları (P6; docs/BILDIRIMLER.md › Başka para birimli şubenin
 * alıcısı): alıcı grupları ana para birimindeki kasalarla kurulur (`digestGroups(rows, toplamaSubeleri)`), "bütün
 * şubeler" ölçüsü de onlardır. Para birimi Türk lirası olmayan açık kasaya (`foreignTills`, yabanciKasalar) bağlı alıcının
 * o şubenin payı henüz verilmez (src/lib/cikti-para.ts "eposta:sabah-ozeti"): yalnız o şubeye bağlıysa e-posta almaz,
 * Türk lirası şubesine de bağlıysa onun e-postasını alır. İkisinde de yabancı pay SESSİZCE düşmez: bu liste bildirim
 * günlüğüne yazılır ve Hatırlatıcılar'daki satırda görünür (`foreignBranchNote`). Yabancı kasa yokken (bugün) boş
 */
export function digestForeignSkips(
  rows: readonly { email: string; branchIds: readonly string[] }[],
  tills: readonly { id: string }[],
  foreignTills: readonly { id: string }[],
): { email: string; branchIds: string[]; only: boolean }[] {
  if (!foreignTills.length) return [];
  const out: { email: string; branchIds: string[]; only: boolean }[] = [];
  for (const r of rows) {
    const ids = foreignTills.filter((t) => r.branchIds.includes(t.id)).map((t) => t.id);
    if (!ids.length) continue;
    // `only`: Türk lirası kasalarının hiçbirine bağlı değil (e-posta almaz); değilse onların e-postasını alır
    out.push({ email: r.email, branchIds: ids, only: branchesClosed(r.branchIds, tills) });
  }
  return out;
}

/** Bildirim günlüğünde atlanan yabancı payın anahtarının öneki (günde ve alıcı başına bir satır) */
export const PARA_ATLANDI_ONEKI = "para-atlandi:";

/** Günlük satırının anahtarı: "para-atlandi:2026-11-25:ayse@ornek.com" (aynı gün ikinci gönderim yinelemez) */
export function paraAtlandiAnahtari(today: string, email: string): string {
  return `${PARA_ATLANDI_ONEKI}${today}:${emailKey(email)}`;
}

/**
 * Günlük satırının metni ve Hatırlatıcılar'daki not: "Atlandı: Nairobi (KES) başka para biriminde; sabah özeti o şube
 * için henüz verilmiyor". `only` değilse ekinde öteki şubelerin e-postasının gittiği söylenir. Tutar yazmaz
 */
export function paraAtlandiMetni(branches: readonly { name: string; currency?: string | null }[], only: boolean): string {
  const adlar = branches.map((b) => `${b.name} (${b.currency ?? "bilinmeyen para birimi"})`).join(", ");
  return `Atlandı: ${adlar} başka para biriminde; sabah özeti ${branches.length === 1 ? "o şube" : "o şubeler"} için henüz verilmiyor${only ? "" : ". Öteki şubelerin e-postası gider"}`;
}

/**
 * Hatırlatıcılar › E-posta bildirimleri'ndeki satırın notu: adresin şubelerinden para birimi Türk lirası olmayan açık
 * kasalar varsa `paraAtlandiMetni`, yoksa null (bugün hep null)
 */
export function foreignBranchNote(
  branchIds: readonly string[] | undefined,
  tills: readonly { id: string }[],
  foreignTills: readonly { id: string; name: string; currency?: string | null }[],
): string | null {
  const hit = foreignTills.filter((t) => branchIds?.includes(t.id));
  if (!hit.length) return null;
  return paraAtlandiMetni(hit, branchesClosed(branchIds, tills));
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
 * "Tümü"de firmaya giden e-posta
 */
export function previewGroupText(group: string | null): string {
  return group ? `${group} şubesine bağlı alıcıların e-postası (yalnız şubenin ödemeleri; işletme geneli ve şubesiz kalemler firmaya giden e-postada). ` : "Firmaya giden e-posta (bütün şubeler). ";
}

/**
 * Haftalık özetin önizlemesinde şube seçiliyken not (şube ayrımı parça 6): haftalık özetin şube grubu yok, firmaya gider
 */
export function weeklyPreviewNote(branch: string | null): string | null {
  return branch ? `Haftalık özet şube şube gitmez: firmaya giden e-posta, bütün şubeler (${branch} seçili olsa da).` : null;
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

/** Alıcı gruplarında firmaya giden (şubeye bağlı olmayan) bir grup var mı (`digestGroups` çıktısı) */
export function hasFirmDigestGroup(groups: readonly { branchIds: readonly string[] }[]): boolean {
  return groups.some((g) => g.branchIds.length === 0);
}
