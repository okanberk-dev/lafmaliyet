/*
 * Şube başına ayarların saf kuralları (docs/SUBE.md › Şube başına ayarlar): bir şubenin bir grupta kendi ayarı mı var,
 * başka şubeye mi bağlı, değeri hangi şubeden okunur, "aynı" seçimi geçerli mi. Sunucu (src/server/branch-settings.ts)
 * bu kurallarla okur ve yazar; tests/branch-settings.test.ts doğrudan sınar.
 */

import { DEFAULT_BRANCH_ID, type BranchRow } from "@/lib/branches";
import { ayarKartiTipteAcik, type SubeTipi, type TipliAyarKarti, varsayilanSubeyeOrtukBaglanir } from "@/lib/sube-tipi";

import type { BranchSettingGroup } from "./groups";

/** Bir grubun bir şubedeki satırı (yalnız bağ bilgisi) */
export interface SettingLink {
  branchId: string;
  sameAs: string | null;
}

/**
 * Şubenin bir gruptaki durumu: kendi ayarı ya da başka şubenin ayarını kullanıyor. `implicit`: satırı yok, "aynı"
 * sunulan grupta varsayılan şubeye örtük bağlı (geçişte öbür şubeler böyle başlar)
 */
export type SettingMode = { kind: "own" } | { kind: "linked"; to: string; implicit: boolean };

/** Grubun kimliği verilirse (gerçek gruplar hep verir) tipe bağlı grubun kuralı da işler (`TIPLI_GRUPLAR`) */
type Group = Pick<BranchSettingGroup, "linkable" | "implicitLinkFor"> & { id?: string };
/** Şube; profili (KP-10: ülke, iş türü) okunmuşsa örtük bağın kuralına girer, okunmamışsa bugünkü şube (kafe, TR) sayılır */
type Branch = Pick<BranchRow, "id" | "name" | "kind" | "active"> & Pick<SubeTipi, "country" | "businessType">;
/** Şubenin kimliği ya da profiliyle kendisi (KP-10): kimlik verilirse profil okunmamış sayılır (kafe, TR; bugünkü kural) */
export type SettingBranch = string | ({ id: string } & Pick<SubeTipi, "country" | "businessType">);

/**
 * Şube tipine bağlı gruplar (15 Aralık 2026, Türkiye ve Kenya ayrı): grubun kartı yalnız bu tipteki şubede var
 * (src/lib/sube-tipi.ts TIPLI_AYAR_KARTLARI). Paraşüt hesabı Türkiye'deki şubelerde, komisyon ve yemek kartı kanalları
 * Türkiye'deki kafelerde. "Aynı" bağı iki ucu da o tipteyse kurulur: Kenya mağazası Tuzla'nın Paraşüt hesabını almaz,
 * Türkiye şubesi de Kenya mağazasının "hesabına" bağlanmaz. Yalnız yeni bağ reddedilir: kayıtlı bağ okunur (settingSource),
 * ayrılabilir (unlink), silinmez. Kafe Türkiye şubeleri (Tuzla, Marina) iki uçta da tipte: seçimleri bugünkü gibi
 */
export const TIPLI_GRUPLAR: ReadonlyMap<string, { kart: TipliAyarKarti; ad: string; nerede: string }> = new Map([
  ["parasut", { kart: "parasut", ad: "Paraşüt", nerede: "Türkiye'deki şubelerde" }],
  ["komisyon", { kart: "komisyon", ad: "komisyon ve yemek kartı", nerede: "Türkiye'deki kafelerde" }],
]);

/** Grup bu şubenin tipinde kullanılıyor mu (tipe bağlı olmayan grupta, kimliksiz grupta ve kütükte olmayan şubede evet) */
function grupTipteAcik(group: { id?: string }, branch: Branch | undefined): boolean {
  const t = group.id ? TIPLI_GRUPLAR.get(group.id) : undefined;
  return !t || !branch || ayarKartiTipteAcik(t.kart, branch);
}

/** Tipe bağlı grubun "kullanılmıyor" reddi: "Nairobi şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)" */
function grupTipteKapaliMetni(group: { id?: string }, branch: Branch): string {
  const t = TIPLI_GRUPLAR.get(group.id ?? "");
  return t ? `${branch.name} şubesinde ${t.ad} kullanılmıyor (${t.nerede})` : `${branch.name} şubesinde bu ayar kullanılmıyor`;
}

/**
 * Şube bu grupta kendi ayarını mı tutuyor, yoksa başka şubeninkini mi kullanıyor. Örtük bağ (satırı yok, varsayılan
 * şubeye bağlı) yalnız kafe Türkiye şubesinde (KP-10; src/lib/sube-tipi.ts varsayilanSubeyeOrtukBaglanir): ülkesi TR
 * olmayan ya da perakende şube satırı yokken kendi (boş ya da varsayılan) ayarındadır, isterse elle bağlanır. Profilin
 * kurala girmesi için şube nesnesiyle çağrılır (kimlikle çağrılırsa bugünkü kural)
 */
export function settingMode(group: Group, branch: SettingBranch, rows: readonly SettingLink[], defaultBranchId = DEFAULT_BRANCH_ID): SettingMode {
  const branchId = typeof branch === "string" ? branch : branch.id;
  const row = rows.find((r) => r.branchId === branchId);
  // Varsayılan şube öbürlerinin örtük hedefidir: hiçbir zaman bağlı sayılmaz (bozuk bir satır da okumayı döngüye sokmasın)
  if (branchId === defaultBranchId || !group.linkable) return { kind: "own" };
  if (row) return row.sameAs && row.sameAs !== branchId ? { kind: "linked", to: row.sameAs, implicit: false } : { kind: "own" };
  // Örtük bağ yalnız grubun izin verdiği şubelerde (kasa raporu alıcıları: yeni şube başka şubenin alıcılarını almaz)
  if (group.implicitLinkFor && !group.implicitLinkFor.includes(branchId)) return { kind: "own" };
  // Yabancı ya da perakende şube Tuzla'nın Paraşüt, komisyon, eski kasa ve takvim ayarını kendiliğinden almaz (KP-10)
  if (typeof branch !== "string" && !varsayilanSubeyeOrtukBaglanir(branch)) return { kind: "own" };
  return { kind: "linked", to: defaultBranchId, implicit: true };
}

const isTill = (b: Branch | undefined): b is Branch => !!b && b.kind === "fiziksel" && b.active;

/** Kütükteki şube (profiliyle) ya da kütükte yoksa kimliği: settingMode profili okusun */
const refOf = (branchId: string, branches: readonly Branch[]): SettingBranch => branches.find((b) => b.id === branchId) ?? branchId;

/**
 * Değerin okunacağı şube: kendi ayarıysa kendisi, bağlıysa hedefi. Hedef artık geçerli değilse (kapandı, kendisi de
 * başka şubeye bağlandı; sunucu yazarken bunu reddeder, okurken yine de) varsayılan şube: değer hiçbir zaman zincirle
 * ya da döngüyle aranmaz.
 */
export function settingSource(group: Group, branchId: string, rows: readonly SettingLink[], branches: readonly Branch[], defaultBranchId = DEFAULT_BRANCH_ID): { from: string; mode: SettingMode } {
  const mode = settingMode(group, refOf(branchId, branches), rows, defaultBranchId);
  if (mode.kind === "own") return { from: branchId, mode };
  const target = branches.find((b) => b.id === mode.to);
  const ok = isTill(target) && settingMode(group, target, rows, defaultBranchId).kind === "own";
  return { from: ok ? mode.to : defaultBranchId, mode };
}

/** Bu şubenin ayarını kullanan (açık) şubeler: örtük bağlılar dahil */
export function settingDependents(group: Group, branchId: string, rows: readonly SettingLink[], branches: readonly Branch[], defaultBranchId = DEFAULT_BRANCH_ID): Branch[] {
  return branches.filter((b) => {
    if (b.id === branchId || !isTill(b)) return false;
    const m = settingMode(group, b, rows, defaultBranchId);
    return m.kind === "linked" && m.to === branchId;
  });
}

/**
 * "Diğer şubeyle aynı" seçimi geçerli mi: "aynı" sunulan grup, kendisi değil, açık bir şube, hedefin kendi ayarı var
 * (bağ tek adım), bu şubeye bağlı başka şube yok (yoksa onlar zincire girerdi). Varsayılan şube öbürlerinin örtük
 * hedefidir, kendisi bağlanamaz. Tipe bağlı grupta (Paraşüt, komisyon; `TIPLI_GRUPLAR`) şube de hedef de o tipte olmalı
 */
export function settingLinkError(
  group: Pick<BranchSettingGroup, "linkable" | "label"> & { id?: string },
  branchId: string,
  target: string,
  rows: readonly SettingLink[],
  branches: readonly Branch[],
  defaultBranchId = DEFAULT_BRANCH_ID,
): string | null {
  const name = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  if (!group.linkable) return `${group.label} şube başına tutulur; başka şubeyle aynı seçilemez`;
  if (target === branchId) return "Şube kendisiyle aynı seçilemez";
  if (branchId === defaultBranchId) return `${name(branchId)} öbür şubelerin bağlandığı ana ayardır; başka şubeye bağlanamaz`;
  const t = branches.find((b) => b.id === target);
  if (!isTill(t)) return "Bağlanacak şube açık bir şube olmalı";
  const self = branches.find((b) => b.id === branchId);
  if (self && !grupTipteAcik(group, self)) return grupTipteKapaliMetni(group, self);
  if (!grupTipteAcik(group, t)) return grupTipteKapaliMetni(group, t);
  if (settingMode(group, t, rows, defaultBranchId).kind !== "own") return `${t.name} de başka şubenin ayarını kullanıyor; doğrudan o şubeyi seçin`;
  const deps = settingDependents(group, branchId, rows, branches, defaultBranchId);
  if (deps.length) return `${deps.map((d) => d.name).join(", ")} bu şubenin ayarını kullanıyor; önce onu ayırın`;
  return null;
}

/**
 * "Aynı" seçilebilecek şubeler: açık, kendisi değil, kendi ayarı olan (ekrandaki seçim listesi). Tipe bağlı grupta
 * (Paraşüt, komisyon) yalnız o tipteki şubeler; şubenin kendisi o tipte değilse hiçbiri (settingLinkError'ın kuralı)
 */
export function settingLinkTargets(group: Group, branchId: string, rows: readonly SettingLink[], branches: readonly Branch[], defaultBranchId = DEFAULT_BRANCH_ID): Branch[] {
  if (!group.linkable || branchId === defaultBranchId) return [];
  if (!grupTipteAcik(group, branches.find((b) => b.id === branchId))) return [];
  return branches.filter((b) => b.id !== branchId && isTill(b) && grupTipteAcik(group, b) && settingMode(group, b, rows, defaultBranchId).kind === "own");
}

/** Şubeyi kapatmadan önce: bu şubenin ayarını kullanan açık şubeler varsa ret metni (her grup için) */
export function settingCloseError(
  groups: readonly Pick<BranchSettingGroup, "linkable" | "label" | "id">[],
  branch: Pick<BranchRow, "id" | "name">,
  rowsByGroup: ReadonlyMap<string, readonly SettingLink[]>,
  branches: readonly Branch[],
  defaultBranchId = DEFAULT_BRANCH_ID,
): string | null {
  for (const g of groups) {
    const deps = settingDependents(g, branch.id, rowsByGroup.get(g.id) ?? [], branches, defaultBranchId);
    if (deps.length) return `${deps.map((d) => d.name).join(", ")}, ${g.label.toLocaleLowerCase("tr-TR")} için ${branch.name} şubesinin ayarını kullanıyor; önce Şube ayarları'ndan ayırın`;
  }
  return null;
}

/** Kartın durum çipi: "Kendi ayarı" ya da "Tuzla ile aynı" */
export function settingModeText(mode: SettingMode, branches: readonly Pick<BranchRow, "id" | "name">[]): string {
  if (mode.kind === "own") return "Kendi ayarı";
  return `${branches.find((b) => b.id === mode.to)?.name ?? mode.to} ile aynı`;
}
