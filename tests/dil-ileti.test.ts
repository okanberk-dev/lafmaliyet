/**
 * Çevrilmiş ekranların çağırdığı eylemler İngilizce gören kişiye Türkçe ileti döndürmez (docs/DIL.md › Hata iletileri).
 * Eylemden ulaşılan her `UserError` iki dilde kurulur ya da Türkçesi kayıt defterindedir; değişkenle gelen ileti aşağıda
 * kaynağıyla yazılıdır.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { cozHata } from "../src/lib/dil/hata";
import { KULLANICI_HATASI, iletiler } from "./helpers/dil-ileti";
import { KOK, ciftleri, kataloglar, tsDosyalari } from "./helpers/dil-katalog";
import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";

/** Eylemin kendisi Türkçe kalan bir özelliğin (asistanın öneri kartı; docs/DIL.md) */
const TURKCE_OZELLIK = new Set([
  "asistan-onerisi",
  // Şube ayarlarının yalnız Türk kafesinde çizilen, Türkçe kalan kartları: paket servis; yemek kartı ve platform süreleri
  "paket-servis",
  "commission",
]);

/** Kaynaktan okunamayan ileti (`dosya ifade`) → metni nereden gelir. Kaynağı kataloglu ve kayıtlı olmalı */
const DEGISKENLE: Record<string, string> = {
  "src/server/branch-backfill.ts ref.reason": "backfillReference: acilisOncesiMetin, iki dilli kaydeder",
  "src/server/branch-backfill.ts backfillForeignTargetText(target.name, hedef.currency)": "acilisOncesiHataMetin, iki dilli kaydeder",
  "src/server/actions/pnl.ts lock": "monthWriteLock: gelirGiderKural, iki dilli kaydeder",
  "src/server/actions/pnl.ts refusal": "fixedCellRefusal: gelirGiderKural, iki dilli kaydeder",
  "src/server/cari/entries.ts till.error": "chooseTill: kararHata",
  "src/server/staff-requests/core.ts refusal": "reviewRefusal: REQUEST_TEXT",
  "src/server/actions/cash-requests.ts branchRefusal": "reviewBranchRefusal: istekHataMetin, KAPSAM_METINLERI",
  "src/server/actions/closed-days.ts branchRefusal": "reviewBranchRefusal",
  "src/server/actions/cash-out-requests.ts branchRefusal": "reviewBranchRefusal",
  "src/server/actions/waste-requests.ts branchRefusal": "reviewBranchRefusal",
  "src/server/cash/report-store.ts err": "mobileMoneyError: MOBILE_MONEY_TEXT",
  "src/server/kapsam-kosulu.ts ret": "genelYazimRet: KAPSAM_METINLERI",
  "src/server/branch-scope.ts KAPSAM_METINLERI[kapsamDili(kisi, branches)].YAZIM": "KAPSAM_METINLERI",
  "src/server/branch-scope.ts KAPSAM_METINLERI[kume!.dil].YAZIM": "KAPSAM_METINLERI",
  "src/server/branch-features.ts kapali": "magazaHesabinaKapali: KAPSAM_METINLERI",
  "src/server/ekran-tipi.ts paraReddi(href)": "iki dilli döner",
  'src/server/ekran-tipi.ts e && err === tipKapaliMetni(e, "tr").baslik ? ikiDilde((dil) => tipKapaliMetni(e, dil).baslik) : paraReddi(href)': "iki dilli döner",
  "src/server/cash-outs/write.ts text": "assertOwnerRowOpen: CASH_OUT_REQUEST_TEXT",
  "src/server/cash-outs/write.ts asilposLock": "asilposCashOutChange: ASILPOS_CASH_OUT_TEXT",
  "src/server/cash-outs/requests.ts check.refusal": "removalCheck: CASH_OUT_REQUEST_TEXT",
  "src/server/waste/core.ts closed": "closedDayRefusal: CLOSED_TEXT, mağazanın sözcüğüyle de kayıtlı",
  "src/server/waste/core.ts refusal": "asilposIkramRefusal (iki dilli) ve staffBranchRefusal",
  "src/server/actions/price-holds.ts stale.message": "staleHold: iki dilli kararHata",
  "src/server/actions/products.ts chosen.error": "resolveNewProductBranches: istekHataMetin",
  "src/server/actions/recipe-requests.ts chosen.error": "resolveNewProductBranches: istekHataMetin",
  "src/server/auth/step-up.ts c.error": "confirmPassword: authMetin",
  "src/server/auth/iki-adim.ts wrongLoginCodeMessage(kod, false)": "authMetin",
  "src/server/actions/auth.ts address": "asilAdresRet: authMetin",
  "src/server/actions/branches.ts KAPSAM_METINLERI[g.kapsamli!.dil].SECIM": "KAPSAM_METINLERI",
  "src/server/actions/settings.ts guarded": "asilHesapRet: yoneticiHataMetin, her iş için iki dilli kaydeder",
  "src/server/actions/invites.ts guarded": "asilHesapRet: yoneticiHataMetin",
  "src/server/auth/dal.ts isAnaAdmin(user) ? KONSOLDA_YAPILIR : yalnizAsilYonetici(is)": "yoneticiHataMetin",
  "src/server/actions/settings.ts address": "asilAdresRet: authMetin",
  "src/server/actions/settings.ts problem": "passwordProblem: authMetin",
  "src/server/actions/settings.ts ret": "subesizHesapRet: magazaHesapMetni",
  "src/server/yonetici-kapsami.ts r.hata": "kapsamSecimiDogrula: KONSOL_METINLERI",
  "src/server/actions/user-reminders.ts hatirlaticiSiniri(hedef === me.id, MAX_ACTIVE)": "hatirlatici-ortak-metin.ts, iki dili kendisi kaydeder",
  "src/server/cash-outs/guard.ts refusal": "staffBranchRefusal: iki dilli kaydeder",
  "src/server/cash-outs/guard.ts closed": "closedDayRefusal: CLOSED_TEXT",
  "src/server/cash-outs/requests.ts asilposLock": "asilposCashOutChange: ASILPOS_CASH_OUT_TEXT",
  "src/server/cash-outs/requests.ts otherBranch": "staffBranchRefusal",
  "src/server/actions/cash-outs.ts otherBranch": "staffBranchRefusal",
  "src/server/actions/cash-outs.ts refusal": "staffBranchRefusal",
  "src/server/actions/cash-report.ts otherBranch": "staffBranchRefusal",
  "src/server/actions/cash-report.ts refusal": "staffBranchRefusal",
  "src/server/actions/special-days.ts refusal": "staffBranchRefusal",
  "src/server/cash/report-store.ts asilpos": "staffAsilposRefusal: ASILPOS_STAFF_WRITE_TEXT",
  "src/server/actions/invoice-line-ai.ts r.error": "başka eylemin sonucu: kişinin dilinde gelir",
  "src/server/actions/stok-defteri.ts res.error": "runParasutSync'in sonucu: kişinin dilinde gelir",
  "src/server/actions/photos.ts e.message": "PhotoError: iletisini iki dilde kaydeder",
  "src/server/actions/pos-marks.ts r.refused[0].reason": "POS_UNDO_TEXT, kasaHata, staffBranchRefusal, KAPSAM_METINLERI",
  "src/server/actions/stock.ts sealedIssue": "STAFF_SEALED_COUNT_MESSAGE",
  "src/server/stok-defteri-muhur.ts SEAL_WRITE_FAILED_TEXT": "defterMetin",
  "src/server/stok-defteri-muhur.ts RESEAL_WRITE_FAILED_TEXT": "defterMetin",
  "src/server/stok-defteri-muhur.ts OPENING_ADD_WRITE_FAILED_TEXT": "defterMetin",
  "src/server/actions/stok-defteri.ts res.reason": "mühür, yeniden mühür ve açılışa ekleme: defterMetin, stokHata",
  "src/server/actions/stok-girisi.ts out.message": "writeStockEntries, writeStockTransfer: stokHata, defterMetin",
  "src/server/actions/stok-girisi.ts sealed": "sealedWriteCheck: iki dilli kaydeder",
  "src/server/actions/parasut.ts (e as Error).message": "configFrom: parasutHata",
  "src/server/actions/parasut.ts r.error": "syncParasut: parasutHata ya da Paraşüt'ün kendi yanıtı (olduğu gibi)",
  "src/server/invoice-categories.ts message": "eşitleme anahtarsız çağırır, bu ret yalnız Faturalar'ın formunda",
  "src/server/site-menu/sold-out-core.ts refusal": "toggleRefusal, capRefusal, reopenRefusal: SOLD_OUT_TEXT",
  "src/server/actions/checklists.ts e.dilli ?? e.message": "ChecklistError: iki dilli kurulur",
  "src/server/actions/expenses.ts await ownerError((m, sahip) => m.buHarcamaFaturasizAliminin(sahip), owned.owner)": "ownerError: giderHata, iki dilli döner",
  "src/server/actions/expenses.ts await ownerError((m, sahip) => m.buHarcamaFaturasizAlimindan(sahip), prev.supplierEntryId)": "ownerError",
  "src/server/actions/expenses.ts await ownerError((m, sahip) => m.buHarcamaFaturasizAlimindanSubesini(sahip), prev.supplierEntryId)": "ownerError",
  "src/server/branch-scope.ts KAPSAM_METINLERI[kapsamDili(kisi, known)].YAZIM": "KAPSAM_METINLERI",
  "src/server/actions/karaoke-doluluk.ts karaokeErrorDilli(r.error) ?? dilli(karaokeOrtakMetin, (m) => m.gecmisAlinamadi)": "karaokeErrorDilli: karaokeOrtakMetin",
  "src/server/actions/karaoke.ts linkError(me.role)": "karaokeOrtakMetin, iki dilli döner",
  "src/server/actions/karaoke.ts refusal": "deskRemoveRefusal: DESK_TEXT",
  'src/server/actions/karaoke.ts me.role === "admin" ? (karaokeErrorDilli(r.error) ?? r.error) : dilli(onayMetin, (m) => m.laffogatoNetEUlasilamadi)': "karaokeErrorDilli; tanınmayan yanıt sitenin kendi sözüdür",
  "src/server/karaoke/timer.ts refusal": "reopenRefusal, deleteRequestRefusal: KARAOKE_REQUEST_TEXT",
  "src/server/actions/reminders.ts kapali": "yabanciKapsamKapali: sabah özetinin kaydı her para biriminde açık, ret üretmez",
  "src/server/staff-advances.ts problem": "advanceProblem, deleteProblem: belgeOrtakMetin",
  "src/server/staff-docs.ts problem": "docInputProblem, docFileProblem: belgeOrtakMetin",
  "src/server/actions/vardiya.ts other": "staffBranchRefusal",
  "src/server/actions/branch-hours.ts bad.message": "weeklyHoursError: siteSaatHata",
  "src/server/actions/branch-hours.ts r.error": "writeSiteHours: siteSaatHata",
  "src/server/branch-features.ts error": "featureChangeError: ozellikRet",
  "src/server/actions/menu-kaynagi.ts refused": "menuKaynagiYazimHatasi: menuKaynagiRet",
  "src/server/actions/menu-kaynagi.ts engel": "panelKipiEngeli: menuKaynagiRet",
  "src/server/actions/branches.ts hata": "branchChangeError: subeKuralHata",
  "src/server/actions/branches.ts bagli": "branchSettingsCloseError: subeAyariMetin",
  'src/server/actions/branches.ts ayniAd.deletedAt ? SILINENLERDE_CAKISMA("ad") : subeAyarHata.tr.sube.adVar': "subeAyarHata",
  'src/server/actions/branches.ts ulkeCevrilemezMetni(d.ulke, "tr")': "retKaydet (src/lib/sube-tipi.ts)",
  "src/server/actions/branches.ts sektorHata": "sektorHatasi: retKaydet (src/lib/sube-tipi.ts)",
  'src/server/actions/branches.ts subeAcilamazMetni(d.ulke, "tr")': "retKaydet (src/lib/sube-tipi.ts)",
  "src/server/actions/branches.ts idHata": "branchIdError: subeAcmaRet",
  "src/server/actions/branches.ts uyumsuz": "branchSourceError: subeKuralHata",
  'src/server/actions/branches.ts ayniKimlik.deletedAt ? SILINENLERDE_CAKISMA("kimlik") : subeAcmaRet.tr.kimlik.var': "subeAyarHata, subeAcmaRet",
  "src/server/actions/branches.ts bag": "branchSettingsCloseError: subeAyariMetin",
  "src/server/actions/branches.ts engel": "tasimaEngeli: iki dilli (subeSilmeMetin)",
  "src/server/actions/branches.ts yeniden": "tasimaReddi: iki dilli (subeSilmeMetin)",
  "src/server/actions/kasa-guncelleme.ts kasaUcuIletisi(r.error)": "kasaUcuIletisi: asilposAyarHata, iki dilli döner; tanınmayan söz İngilizcede genel cümle",
  "src/server/actions/kasa-guncelleme.ts kasaUcuIletisi(h.error)": "islemHedefi: asilposAyarHata; kasaUcuIletisi iki dilli döner",
  "src/server/actions/yonetici-kapsami.ts r.error": "createUser: iletiyi kendisi çevirir",
  'src/server/actions/yonetim-hesap.ts yalnizAsilYonetici("hesapDuzenleme")': "yalnizAsilYonetici: yoneticiHataMetin",
  'src/server/actions/asistan-izinleri.ts yalnizAsilYonetici("asistanIzni")': "yalnizAsilYonetici: yoneticiHataMetin",
  'src/server/kalici-izin-kayit.ts yalnizAsilYonetici("asistanIzni")': "yalnizAsilYonetici: yoneticiHataMetin",
  "src/server/actions/asistan-izinleri.ts checked.error": "checkStandingDraft: izinMetin.ret, hataTablosu ile kayıtlı",
  "src/server/actions/asistan-izinleri.ts r.error": "standingCardFor: izinMetin.ret, hataTablosu ile kayıtlı",
  "src/server/vardiya/draft.ts res.message": "aiErrorText(…, vardiya): taslakServisi, fotoHata",
};

/** Siteye yazan yolun hataları: sold-out-core.ts sitePush yakalar, `siteHatasi` ile çevirir (tests/dil-site-hatasi.test.ts) */
const SITE_YAZIMI = "src/server/site-menu/push.ts";

/**
 * Mağazanın veri katmanı: değişkenle gelen reddi de `magazaHata`dandır; dosyada elle yazılmadığını ve her cümlenin
 * İngilizcesini tests/magaza-hata.test.ts ister. Kaynaktan okunabilen ileti burada da aranır
 */
const MAGAZA_VERISI = /^src\/server\/perakende\//;

/** Çevrilmiş ekranların ve doğrudan çizdikleri parçaların (ör. Ödemeler'in düğmeleri) eylemleri: `src/server/actions/x.ts#ad` */
function cagrilanEylemler(): string[] {
  const out = new Set<string>();
  const ekranlar = tsDosyalari("src").filter((f) => !f.startsWith("src/server/") && CEVRILEN.some((y) => f === y || f.startsWith(`${y}/`)));
  const parcalar = ekranlar.flatMap((f) =>
    [...readFileSync(join(KOK, f), "utf8").matchAll(/from "((?:@|\.{1,2})\/[^"]+)"/g)]
      .map((m) => (m[1].startsWith("@/") ? join("src", m[1].slice(2)) : join(dirname(f), m[1])))
      .filter((y) => y.startsWith("src/app/") || y.startsWith("src/components/"))
      .flatMap((y) => [`${y}.ts`, `${y}.tsx`].filter((d) => existsSync(join(KOK, d)))),
  );
  for (const f of new Set([...ekranlar, ...parcalar])) {
    const kaynak = readFileSync(join(KOK, f), "utf8");
    for (const m of kaynak.matchAll(/import \{([^}]*)\} from "@\/server\/actions\/([\w-]+)"/g)) {
      if (TURKCE_OZELLIK.has(m[2])) continue;
      for (const ad of m[1].split(",").map((x) => x.trim().split(" as ")[0])) if (ad && !ad.startsWith("type ")) out.add(`src/server/actions/${m[2]}.ts#${ad}`);
    }
  }
  return [...out].sort();
}

/** Kaynaktaki iletinin Türkçesi: düz metin ya da modülünden okunan sabit */
async function turkcesi(x: ReturnType<typeof iletiler>[number]): Promise<string | null> {
  if (!x.sabit) return x.metin;
  let v: unknown = await import(join(KOK, x.sabit.dosya));
  for (const ad of x.sabit.yol) v = (v as Record<string, unknown> | undefined)?.[ad];
  return typeof v === "string" ? v : null;
}

test("çevrilmiş ekranın çağırdığı eylem, kayıtlı olmayan Türkçe ileti döndürmez", async () => {
  await kataloglar();
  const eylemler = cagrilanEylemler();
  assert.ok(eylemler.includes("src/server/actions/cari.ts#payDebt") && eylemler.includes("src/server/actions/closed-days.ts#reviewClosedDay"), "eylem listesi ekranlardan okunuyor");
  const kacak = new Set<string>();
  const kullanilan = new Set<string>();
  for (const x of iletiler(eylemler)) {
    if (x.dosya === SITE_YAZIMI) continue;
    const metin = await turkcesi(x);
    if (metin !== null) {
      if (cozHata(metin, "en") === metin) kacak.add(`${x.dosya}:${x.satir} ${metin}`);
    } else if (DEGISKENLE[`${x.dosya} ${x.ifade}`]) kullanilan.add(`${x.dosya} ${x.ifade}`);
    else if (!MAGAZA_VERISI.test(x.dosya)) kacak.add(`${x.dosya}:${x.satir} okunamadı: ${x.ifade}`);
  }
  assert.deepEqual([...kacak], [], "iletiyi kataloga alın: new UserError(dilli(katalog, (m) => m.x)) ya da ikiDilde(…)");
  assert.deepEqual(Object.keys(DEGISKENLE).filter((k) => !kullanilan.has(k)), [], "artık kullanılmayan istisna");
});

test("iletisi kaydedilen kataloglarda aynı Türkçe cümlenin tek İngilizcesi var", async () => {
  const kaydedilen = new Set(tsDosyalari("src").flatMap((f) => [...readFileSync(join(KOK, f), "utf8").matchAll(/\b(?:dilli|zMetin|hatalariKaydet)\((\w+)/g)].map((m) => m[1])));
  const ilk = new Map<string, { en: string; yer: string }>();
  const cakisan = new Set<string>();
  for (const { ad, katalog: k } of await kataloglar()) {
    if (!kaydedilen.has(ad)) continue;
    for (const { yol, tr, en } of ciftleri(k.tr, k.en)) {
      if (!tr.includes(" ")) continue; // tek sözcük ekrandaki addır, ileti değil
      if (/^(?:\d+|X1(?:,X2)?|true|false|null) \S+$/.test(tr)) continue; // sayı ve adı ("3 kişi": people / guests) da ileti değil
      const x = ilk.get(tr);
      if (!x) ilk.set(tr, { en, yer: `${ad}.${yol}` });
      else if (x.en !== en) cakisan.add(`"${tr}": ${x.yer} "${x.en}" / ${ad}.${yol} "${en}"`);
    }
  }
  assert.deepEqual([...cakisan], [], "kayıt defteri ikisinden birini gösterirdi (src/lib/dil/hata.ts hataKaydet)");
});

test("eylemlerde kullanılan UserError türleri taramada", () => {
  const eksik: string[] = [];
  const TARANMAYAN = new Set(["PriceChangedError", "Skip", "HomeAheadError", "StaleCopy", "CountItemExists"]); // Fiyatlar ve sayım: çevrilmedi
  for (const f of tsDosyalari("src")) for (const m of readFileSync(join(KOK, f), "utf8").matchAll(/class (\w+) extends (?:UserError|GoneError)\b/g)) if (!KULLANICI_HATASI.has(m[1]) && !TARANMAYAN.has(m[1])) eksik.push(`${f} ${m[1]}`);
  assert.deepEqual(eksik, []);
});

test("değişkenle gelen iletilerin kaynakları iki dilde bilinir", async () => {
  await kataloglar();
  const { chooseTill, TILL_REQUIRED } = await import("../src/lib/branches");
  const { SOLD_OUT_TEXT } = await import("../src/lib/site-menu/sold-out");
  const { CLOSED_TEXT } = await import("../src/lib/closed-days");
  const { CASH_OUT_REQUEST_TEXT } = await import("../src/lib/cash-out-requests");
  const { MOBILE_MONEY_TEXT } = await import("../src/lib/cash-report");
  const { ASILPOS_CASH_OUT_TEXT } = await import("../src/lib/asilpos/cash-moves");
  const { KAPSAM_METINLERI } = await import("../src/lib/yonetici-kapsami");
  const { LAST_BRANCH_TEXT } = await import("../src/lib/site-menu/listed");
  const { REQUEST_TEXT } = await import("../src/lib/staff-requests");
  const { WRONG_PASSWORD, TOO_MANY_REAUTH } = await import("../src/lib/step-up");
  const { ASIL_ADRES_ALINAMAZ, KONSOLDA_YAPILIR, yalnizAsilYonetici } = await import("../src/lib/asil-yonetici");
  const { yoneticiHataMetin } = await import("../src/lib/yonetici-metin");
  const { passwordProblem } = await import("../src/lib/password-rules");
  const { SUBESIZ_YENI_HESAP, subesizKalamazMetni } = await import("../src/lib/perakende/magaza-yetkileri");
  const { wrongLoginCodeMessage } = await import("../src/server/auth/totp");
  const { POS_UNDO_TEXT } = await import("../src/lib/prices/pos");
  const { ASILPOS_STAFF_WRITE_TEXT } = await import("../src/lib/asilpos/foto");
  const { STAFF_SEALED_COUNT_MESSAGE, SEAL_WRITE_FAILED_TEXT, RESEAL_WRITE_FAILED_TEXT } = await import("../src/lib/stok-defteri/muhur");
  const { OPENING_ADD_WRITE_FAILED_TEXT, openingAdditionIssue } = await import("../src/lib/stok-defteri/acilis-ekle");
  const { parasutHata } = await import("../src/lib/parasut/hata-metin");
  const { READ_ONLY_TEXT } = await import("../src/lib/roles");
  const secim = chooseTill("yok", "tuzla", []);
  assert.ok("error" in secim);
  const metinler = [
    secim.error,
    TILL_REQUIRED,
    LAST_BRANCH_TEXT,
    WRONG_PASSWORD,
    TOO_MANY_REAUTH,
    ASIL_ADRES_ALINAMAZ,
    KONSOLDA_YAPILIR,
    ...(Object.keys(yoneticiHataMetin.tr.isler) as (keyof typeof yoneticiHataMetin.tr.isler)[]).map((is) => yalnizAsilYonetici(is)),
    ...Object.values(yoneticiHataMetin.tr.kapsam).filter((v): v is string => typeof v === "string"),
    passwordProblem("kisa")!,
    passwordProblem("aaaaaaaaaaaa")!,
    passwordProblem("Uydurma.kisi-Parolasi-9", "uydurma.kisi@ornek.com")!,
    SUBESIZ_YENI_HESAP,
    subesizKalamazMetni("Nairobi"),
    wrongLoginCodeMessage("123456", false),
    wrongLoginCodeMessage("abc", false),
    KAPSAM_METINLERI.tr.KAYIT,
    KAPSAM_METINLERI.tr.YAZIM,
    KAPSAM_METINLERI.tr.GENEL,
    KAPSAM_METINLERI.tr.SECIM,
    STAFF_SEALED_COUNT_MESSAGE,
    SEAL_WRITE_FAILED_TEXT,
    RESEAL_WRITE_FAILED_TEXT,
    OPENING_ADD_WRITE_FAILED_TEXT,
    openingAdditionIssue({ open: false, frozen: false, sealedBefore: false })!,
    openingAdditionIssue({ open: true, frozen: false, sealedBefore: false })!,
    openingAdditionIssue({ open: true, frozen: true, sealedBefore: true })!,
    parasutHata.tr.suruyor,
    READ_ONLY_TEXT,
    ...[POS_UNDO_TEXT, ASILPOS_STAFF_WRITE_TEXT, SOLD_OUT_TEXT, CLOSED_TEXT, CASH_OUT_REQUEST_TEXT, MOBILE_MONEY_TEXT, ASILPOS_CASH_OUT_TEXT, REQUEST_TEXT].flatMap((k) => Object.values(k as Record<string, unknown>).filter((v): v is string => typeof v === "string")),
  ];
  assert.deepEqual(metinler.filter((m) => cozHata(m, "en") === m), []);
});

test("tutarlı ve tarihli retler iki dilde, tutar dilin yazımıyla", async () => {
  const { kararHata } = await import("../src/lib/karar-hata-metin");
  const { validateManual, invoiceLabel } = await import("../src/lib/cari/account");
  const { olderFirstText } = await import("../src/lib/cash-requests");
  const { featureOffText } = await import("../src/lib/branch-features");
  assert.equal(
    kararHata.tr.faturayaSayilmis("", ["01.12", "03.12", "05.12"], "1.250,50 ₺"),
    "Bu faturaya 01.12, 03.12 ve 05.12 ödemelerinden 1.250,50 ₺ sayılmış; ödenmedi yapmak için Hesap hareketleri'nde 'Ödemeden çıkar'.",
  );
  assert.equal(kararHata.tr.faturayaSayilmis("A1: ", [], "10,00 ₺"), "A1: Bu faturaya cari ödemesinden 10,00 ₺ sayılmış; ödenmedi yapmak için Hesap hareketleri'nde 'Ödemeden çıkar'.");
  assert.equal(
    kararHata.en.faturayaSayilmis("", ["01.12", "03.12"], "1,250.50 ₺"),
    "1,250.50 ₺ from the payments of 01.12 and 03.12 is counted towards this invoice; to mark it unpaid, remove it from the payment in the supplier’s account entries.",
  );
  const kalem = { kind: "invoice" as const, id: 1, date: "2026-12-01", due: "2026-12-31", dueEstimated: false, balance: 1250.5, label: invoiceLabel({ date: "2026-12-01" }) };
  const fazla = [{ kind: "invoice" as const, id: 1, amount: 2000 }];
  assert.match(validateManual(fazla, [kalem], 2000)!, /^01\.12\.2026 faturası kalanı 1\.250,50/);
  assert.match(validateManual(fazla, [kalem], 2000, "en")!, /^Invoice of 01\.12\.2026 has .*1,250\.50.* left to pay$/);
  assert.equal(olderFirstText("2026-12-01", "en"), "Decide on 1\u00a0December first");
  assert.equal(featureOffText("garson"), "Garson çağır bu şubede kullanılmıyor");
  assert.equal(featureOffText("garson", "en"), "Table calls: not used in this branch");
});
