/**
 * Kullanıcılar'ın bütün parçaları uydurma hesaplarla, tek tek çizilmiş (tests/dil-kullanici-sube.test.ts): liste, roller,
 * ekleme ve düzenleme pencereleri, "Giriş bilgileri". Eylemler taklit; saat ve parola sabit.
 */

import { createHash } from "node:crypto";
import { createRequire } from "node:module";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ComponentProps, type FunctionComponent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { AccessInfo } from "../../src/app/panel/kullanicilar/access";
import type { UserBranchOption, UserRow } from "../../src/app/panel/kullanicilar/users-client";
import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import { IsYeriSaglayici } from "../../src/components/panel/is-yeri";
import type { IsYeri } from "../../src/lib/branch-features";
import type { Dil } from "../../src/lib/dil";

const require = createRequire(import.meta.url);

/** Sunucu eylemleri: `cagrilar`a yazar, `yanit` döner */
export const cagrilar: { ad: string; arg: unknown[] }[] = [];
export function eylemleriTaklitEt(): void {
  const taklit = (yol: string, adlar: readonly string[]) => {
    const p = require.resolve(yol);
    const exports = Object.fromEntries(adlar.map((ad) => [ad, async (...arg: unknown[]) => (cagrilar.push({ ad, arg }), { ok: true, data: {} })]));
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  taklit("server-only", []);
  taklit("../../src/server/actions/dil", ["kisiDiliniKaydet"]);
  taklit("../../src/server/actions/invites", ["createAccessLink", "emailAccess"]);
  taklit("../../src/server/actions/settings", ["createUser", "deleteUser", "resetUserTwoFactor", "saveUser", "setUserActive", "signOutUserEverywhere", "unlockUser"]);
  // Hazır parola sabit: çizim her koşuda aynı
  let n = 0;
  Object.defineProperty(globalThis.crypto, "getRandomValues", { configurable: true, value: (b: Uint8Array) => (b.fill((n = (n + 7) % 200)), b) });
}

const sayfa = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;

export function dildeCiz(dil: Dil, govde: ReactNode, { yol = "/panel/kullanicilar", adres = "", isYeri }: { yol?: string; adres?: string; isYeri?: IsYeri } = {}): string {
  const icerik = isYeri ? createElement(IsYeriSaglayici, { deger: isYeri }, govde) : govde;
  const dilli = createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, icerik);
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: sayfa }, createElement(PathnameContext.Provider, { value: yol }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(adres) }, dilli))),
  );
}

const hesap = (id: number, x: Partial<UserRow>): UserRow => ({
  id, name: `Person ${id}`, email: `person${id}@ornek.com`, role: "staff", branchId: null, active: true, lastLoginAt: "25.11.2026 09:30", twoFactor: false, locked: null, invite: "none", liveLink: null, dil: null, kapsam: null, ...x,
});
const DAVET = { kind: "invite" as const, until: "28.11.2026 14:30" };
const SIFIRLAMA = { kind: "reset" as const, until: "26.11.2026 14:30" };
export const HESAPLAR: UserRow[] = [
  hesap(1, { role: "admin", anaAdmin: true, twoFactor: true }),
  hesap(2, { role: "admin", kapsam: { tur: "secili", subeler: [{ id: "a", name: "North", active: true }, { id: "b", name: "South", active: false }] } as UserRow["kapsam"] }),
  hesap(3, { role: "admin", kapsam: { tur: "tum" } as UserRow["kapsam"], invite: "pending", liveLink: DAVET }),
  hesap(4, { role: "manager", branchId: "a", twoFactor: true, liveLink: SIFIRLAMA }),
  hesap(5, { branchId: "b", invite: "pending", liveLink: DAVET, lastLoginAt: null, eskiKasa: true, dil: "en" }),
  hesap(6, { invite: "expired", lastLoginAt: null }),
  hesap(7, { locked: "account", lastLoginAt: null }),
  hesap(8, { locked: "device", twoFactor: true, dil: "tr" }),
  hesap(9, { active: false }),
  hesap(10, { role: "accountant" as UserRow["role"], active: false }),
];
export const SUBELER: UserBranchOption[] = [{ id: "a", name: "North" }, { id: "b", name: "South" }];
export const MAGAZALI: UserBranchOption[] = [...SUBELER, { id: "m", name: "East", subesizKalamaz: true }, { id: "s", name: "West", silinen: true }];

const giris = { userId: 7, name: "Person Seven", email: "person7@ornek.com", loginUrl: "https://ornek.com/giris" };
const baglanti = { ...giris, link: "https://ornek.com/davet?t=abc", token: "abc", expiresAt: "2026-10-23T11:30:00Z" };
export const GIRIS_BILGILERI: AccessInfo[] = (["new", "set", "changed", "renewed"] as const).flatMap((reason) => [
  { ...giris, kind: "password", reason, password: "hT7a-Ln3e-R4dy", handle: "x" } as AccessInfo,
  { ...baglanti, kind: "invite", reason } as AccessInfo,
  { ...baglanti, kind: "reset", reason, ...(reason === "new" ? { expiresAt: undefined } : {}) } as AccessInfo,
]);

const noop = () => undefined;

/** Parça adı → dilde çizimi */
export async function kullaniciCizimleri(): Promise<Record<string, (dil: Dil) => string>> {
  const c = await import("../../src/app/panel/kullanicilar/users-client");
  const { AccessSheet } = await import("../../src/app/panel/kullanicilar/access-sheet");
  const { CloseGuardFooter } = await import("../../src/app/panel/kullanicilar/close-guard");
  const { PasswordField } = await import("../../src/app/panel/kullanicilar/password-field");
  const ciz = <P extends object>(bilesen: FunctionComponent<P>, props: P, adres = "") => (dil: Dil) => dildeCiz(dil, createElement(bilesen, props), { adres });
  const liste = (ek: object = {}, adres = "") => ciz(c.UsersEditor as never, { users: HESAPLAR, meId: 1, emailConfigured: true, loginUrl: giris.loginUrl, branches: SUBELER, ...ek } as never, adres);
  const secenekli = (branches: UserBranchOption[], zorunlu: boolean, cocuk: ReactNode) => {
    const secenek = { branches, zorunlu, children: cocuk };
    return (dil: Dil) => dildeCiz(dil, createElement(c.SubeSecenekleri, secenek));
  };
  const pencere = (user: UserRow, ek: object = {}) =>
    createElement(c.UserDialog, { user, meId: 1, guarded: user.role === "admin", konsolUrl: null, loginUrl: giris.loginUrl, twoFactorRequired: false, linkBusy: false, onLink: noop, onAccess: noop, onClose: noop, ...ek });
  const out: Record<string, (dil: Dil) => string> = {
    liste: liste(),
    "liste, asıl yönetici": liste({ konsolUrl: "https://ornek.com/yonetim" }),
    "liste, arama boş": liste({}, "ara=zzz"),
    "liste, müdür süzgeci": liste({}, "rol=manager"),
    "liste, tek hesap": liste({ users: [HESAPLAR[0]] }),
    "liste, hesap yok": liste({ users: [] }),
    roller: ciz(c.RolesCard, {}),
    "roller, iki adımlı zorunlu": ciz(c.RolesCard, { twoFactorRequired: true }),
    "ekle, iki şube": secenekli(SUBELER, false, createElement(c.NewUserDialog, { konsolUrl: null, onClose: noop, onCreated: noop })),
    "ekle, mağaza da var": secenekli(MAGAZALI, false, createElement(c.NewUserDialog, { konsolUrl: "https://ornek.com/yonetim", onClose: noop, onCreated: noop })),
    "ekle, sınırlı yönetici": secenekli(SUBELER, true, createElement(c.NewUserDialog, { konsolUrl: null, onClose: noop, onCreated: noop })),
    "ekle, tek şube": secenekli(SUBELER.slice(0, 1), false, createElement(c.NewUserDialog, { konsolUrl: null, onClose: noop, onCreated: noop })),
    "kapatma sorusu": ciz(CloseGuardFooter, { title: "T", description: "D", confirmLabel: "C", onStay: noop, onLeave: noop }),
    "parola alanı": ciz(PasswordField, { id: "p", label: "L", value: "hT7a-Ln3e-R4dy", onChange: noop, initiallyVisible: true }),
    "parola alanı, boş": ciz(PasswordField, { id: "p", label: "L", value: "", onChange: noop }),
  };
  for (const u of HESAPLAR) {
    out[`düzenle ${u.id}`] = secenekli(MAGAZALI, false, pencere(u));
    out[`düzenle ${u.id}, kendisi`] = secenekli(SUBELER, true, pencere(u, { meId: u.id, linkBusy: true, twoFactorRequired: true, konsolUrl: "https://ornek.com/yonetim" }));
  }
  for (const info of GIRIS_BILGILERI)
    for (const emailConfigured of [true, false]) out[`giriş bilgileri ${info.kind} ${info.reason}${emailConfigured ? "" : ", e-posta kapalı"}`] = ciz(AccessSheet, { info, emailConfigured, onClose: noop });
  return out;
}

/** Eşleşme kalmayana dek siler: silinen parçanın iki yanı birleşip yeni bir eşleşme kurabilir */
function sil(metin: string, kalip: RegExp): string {
  let onceki: string;
  do {
    onceki = metin;
    metin = metin.replace(kalip, "");
  } while (metin !== onceki);
  return metin;
}

/** React'in yorumları ve kimlikleri olmadan HTML */
export const sade = (html: string): string => sil(html, /<!--[\s\S]*?-->/g).replace(/_R_[a-z0-9]*_/gi, "_R_").replace(/:R[a-z0-9]*:/gi, "_R_");

/**
 * Çizimin Türkçe izi (tests/fixtures/para-altin/dil-kullanici-sube): HTML'in özeti ve okunan metni. React'in yorumları ve
 * kimlikleri (`useId`) ağacın yerine bağlıdır, izde yoktur
 */
export function turkceIz(html: string): { ozet: string; metin: string } {
  const duz = sade(html);
  return { ozet: createHash("sha256").update(duz).digest("hex"), metin: sil(duz, /<(script|style)\b[\s\S]*?<\/\1>/g).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() };
}

/** Pencerelerin ve uyarıların saf metinleri, her durumuyla (`dil`: okuyanın dili) */
export async function kullaniciMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  const { stepUpText } = await import("../../src/app/panel/kullanicilar/step-up-text");
  const { accessSheetText, relinkText } = await import("../../src/app/panel/kullanicilar/access");
  const { twoFactorResetText } = await import("../../src/lib/admin-security");
  const { kapananAdresNotu, oldAddressNotice, userListNotice } = await import("../../src/lib/notify-recipients");
  const { linkedDeleteText } = await import("../../src/lib/staff-link");
  const { kapsamRozetleri } = await import("../../src/lib/yonetici-kapsami");
  const kisi = (invite: UserRow["invite"], liveLink: UserRow["liveLink"]) => ({ name: "Person Seven", email: "person7@ornek.com", invite, liveLink });
  const KISILER = { hazir: kisi("none", null), sifirlamali: kisi("none", SIFIRLAMA), davetli: kisi("pending", DAVET), suresiDolan: kisi("expired", null) };
  const out: Record<string, unknown> = {};
  for (const mode of ["password", "invite"] as const) out[`onay, yönetici ekle ${mode}`] = stepUpText({ kind: "create", name: " Person Seven ", mode }, dil);
  for (const [ad, user] of Object.entries(KISILER)) {
    for (const changes of [["promote"], ["promote", "password"], ["demote"], ["deactivate"], ["activate"], ["activate", "password"], ["email"], ["password"], ["demote", "deactivate", "email", "password"]] as const)
      out[`onay, kaydet ${ad} ${changes.join("+")}`] = stepUpText({ kind: "save", user, changes: [...changes], name: "Person Seven", email: " New@Ornek.com " }, dil);
    for (const active of [true, false]) out[`onay, anahtar ${ad} ${active}`] = stepUpText({ kind: "toggle", name: user.name, active, invite: user.invite }, dil);
    out[`onay, bağlantı ${ad}`] = stepUpText({ kind: "link", user }, dil);
    out[`yeni bağlantı ${ad}`] = relinkText(user, dil);
  }
  for (const required of [true, false]) {
    out[`onay, iki adımlı ${required}`] = stepUpText({ kind: "2fa", required }, dil);
    out[`iki adımlı ${required}`] = twoFactorResetText(required, dil);
  }
  out["onay, sil"] = stepUpText({ kind: "delete", name: "Person Seven" }, dil);
  out["onay, yedek"] = stepUpText({ kind: "fallback" }, dil);
  for (const info of GIRIS_BILGILERI) out[`pencere ${info.kind} ${info.reason}`] = accessSheetText(info, dil);
  const hesabi = { name: "Person Seven", email: "person7@ornek.com" };
  for (const lists of [["cash"], ["digest"], ["cash", "digest"]] as const) {
    for (const reason of ["staff", "manager", "inactive", "kapsamli"] as const) out[`liste uyarısı ${reason} ${lists.join("+")}`] = userListNotice(hesabi, reason, lists, dil);
    for (const why of ["rename", "delete"] as const) out[`eski adres ${why} ${lists.join("+")}`] = oldAddressNotice(hesabi, lists, why, dil);
  }
  for (const why of ["rename", "delete"] as const) out[`kapanan adres ${why}`] = kapananAdresNotu(hesabi, why, dil);
  for (const adlar of [["Seven"], ["Seven", "Eight"]]) out[`maaş satırı ${adlar.length}`] = linkedDeleteText(adlar, dil);
  const sube = (n: number, active: boolean) => ({ id: `s${n}`, name: `Branch ${n}`, active });
  for (const [ad, k] of Object.entries({ tum: { tur: "tum" }, bir: { tur: "secili", subeler: [sube(1, true)] }, bes: { tur: "secili", subeler: [1, 2, 3, 4, 5].map((n) => sube(n, n === 1)) }, kapali: { tur: "secili", subeler: [sube(1, false)] }, bos: { tur: "secili", subeler: [] } }))
    out[`rozet ${ad}`] = kapsamRozetleri(k as never, dil);
  return out;
}
