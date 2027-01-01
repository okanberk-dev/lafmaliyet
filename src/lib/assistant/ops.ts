/*
 * Panel asistanının işlemleri: onay kartının biçimi ve durumları (saf; tarayıcı ve sunucu ortak kullanır;
 * tests/asistan-islemleri.test.ts; docs/ASISTAN-ISLEMLER.md). Kartın içeriğini model değil sunucu yazar (önizleme
 * okumasından); modelin açıklaması kartta ayrı, "Asistanın notu" diye durur.
 *
 * Akış: model bir işlem aracını çağırır → sunucu salt okuyarak önizler, planı `assistant_ops`'a yazar ve kartı sohbete
 * koyar (hiçbir şey değişmez) → kart `hemen` sınıfındaysa kendisi, değilse kullanıcının Onayla'sı (iki kez sorulan işte
 * ardından Kesin yap; sorma-sinifi.ts) → sunucu eylemi (`confirmAssistantOp`) planı tek kullanımlık
 * tüketir, girdiyi yeniden ayrıştırır, önceki değeri yeniden okur, asıl eylemi çağırır, yazılanı kodla yeniden okur
 * (doğrulama; model çağrısı yok).
 */

/** Kartın geçerlilik süresi: bundan sonra Onayla hiçbir şey yazmaz ("süresi doldu") */
import { ESKI_ETKI } from "@/lib/asilpos/eski-adlar";
import type { Dil } from "@/lib/dil";

import { kartMetin } from "./kart-metin";
import type { OpMoney } from "./op-contract";
import type { SormaNedeni, SormaSinifi } from "./sorma-sinifi";

export const OP_TTL_MS = 10 * 60_000;
/** Sonuç kartındaki "Geri al" bu kadar süre durur (katalogda geri alması tanımlı işlemlerde) */
export const OP_UNDO_MS = 60 * 60_000;

/** Dış etki rozetleri: işlem panelin dışında neyi değiştirir */
export const OP_EFFECTS = {
  ...kartMetin.tr.etki,
  // Eski kartların etkisi (ad değişikliği; assistant_ops.preview ve cihazdaki sohbetler): aynı rozet
  [ESKI_ETKI]: kartMetin.tr.etki.asilpos,
} as const;

export type OpEffect = keyof typeof OP_EFFECTS;

/** Rozetin yazısı, okuyanın dilinde (kart kaydında yalnız anahtarı durur); tanınmayan anahtar olduğu gibi */
export const etkiAdi = (e: OpEffect, dil: Dil = "tr"): string => (e === ESKI_ETKI ? kartMetin(dil).etki.asilpos : (kartMetin(dil).etki[e as keyof typeof kartMetin.tr.etki] ?? e));

/** Kartın bir satırı: alan, önceki değer (yeni kayıtta yok) ve yeni değer. `danger`: kırmızı (ör. boşaltılacak hücre) */
export interface OpCardLine {
  label: string;
  from?: string | null;
  to: string;
  danger?: boolean;
  /** Kişiye bağlı tutar (maaş, günlük ücret; AS1-5): yalnız kartta, modele giden özette değeri yazılmaz */
  personal?: true;
  /** Tutar olmayan ama modele gitmeyen değer (kasadan alımın yapıldığı yer): yalnız kartta görünür */
  yalnizKart?: true;
}

/**
 * Yüksek riskli kartın çift onayı (AS1-5; docs/planlar/asistan-2.md § 4.7): Onayla'dan sonra kullanıcının yeniden yazacağı
 * tutar. Sunucu yazılanı aynı işlevle denetler (op-contract.ts › typedAmountMatches); kartın kendisi modele gitmez
 */
export interface OpConfirmAmount {
  /** Ne yazılacak ("Faturanın tutarı", "Yeni net maaş") */
  label: string;
  amount: number;
}

/** Onay kartı (sunucu yazar) */
export interface OpCard {
  /** Planın kimliği (assistant_ops.id) */
  id: string;
  /** Araç (src/lib/assistant/op-specs.ts) */
  tool: string;
  /** Ne yapılacak, tek cümle */
  title: string;
  /** Kişi, tedarikçi, ürün ya da hammadde */
  subject: string;
  /** Şube ("Tuzla", "İşletme geneli", "Bütün şubeler (menü ortak)") */
  branch: string;
  /** Tarih ya da gün ("24 Kasım 2026 Salı") */
  day: string;
  /** Eski → yeni, alan alan */
  lines: OpCardLine[];
  effects: OpEffect[];
  /** Geri alma yolu (metin): kartın Geri al'ı ya da ekrandaki yol */
  undo: string;
  /** Sonuç kartında Geri al düğmesi olacak mı */
  undoable: boolean;
  /** Dikkat edilecekler (sunucunun) */
  warnings: string[];
  /**
   * Para etkisi (kuru çalıştırmanın sonucu, sunucu hesaplar; src/lib/assistant/op-contract.ts): "Kasım gideri +1.250 ₺".
   * Eski kartlarda ve parasal etkisi olmayan işlemde yok.
   */
  money?: OpMoney[];
  /** Asistanın notu (modelin açıklaması; sunucunun yazdıklarından ayrı) */
  note: string | null;
  /** Son geçerlilik (ISO) */
  expiresAt: string;
  /** Sohbete eklenen fiş fotoğrafı (kartta küçük resmi; onaylanınca kayda bağlanır; docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı) */
  photoId?: number | null;
  /**
   * Çok adımlı plan (AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17): adımların kendi kartları, uygulanacakları sırayla. Varsa kart
   * planın kartıdır: üst kısım planın özeti, fark ve para etkisi adım adım. Tek kartta yok
   */
  steps?: OpPlanStepCard[];
  /**
   * Yüksek riskli işlemde (tek kart ya da planın adımları) yeniden yazılacak tutarlar, sırayla (AS1-5). Varsa Onayla iki
   * dokunuştur: ikincisinden önce her tutar yeniden yazılır. Eski kartlarda ve düşük, orta riskte yok
   */
  confirmAmounts?: OpConfirmAmount[];
  /**
   * Kartı asistanın önerisi açtı (AS1-7, docs/ASISTAN-ISLEMLER.md § 1.20): İçgörüler kartındaki "Kartı aç", model çağrısı
   * yok. Kartın üstünde "Asistanın önerisi" yazar; içeriği ve onayı her kartınki gibi. Öteki kartlarda yok
   */
  oneri?: true;
  /**
   * Kartı kalıcı izin açtı (docs/ASISTAN-ISLEMLER.md § 1.24): sabah işi izni kuru çalıştırdı. Sınır içindeyse kart izni verenin
   * adına uygulanmıştır (Geri al 24 saat), sınırı aştıysa onay bekler (süresi 24 saat). Değer iznin kimliği; kartın üstünde
   * "Kalıcı izin #…" yazar. Öteki kartlarda yok
   */
  izin?: number;
  /**
   * Kartın hazırlandığı dil: yalnız İngilizce kartta yazılır (alan yoksa Türkçe; eski kartlar ve Türkçe kartlar aynı).
   * Kartın sayıları ve çift onayda yazılan tutar bu dilde okunur, okuyanın diline bakılmaz (docs/ASISTAN-ISLEMLER.md)
   */
  dil?: "en";
  /**
   * Kartın sorma sınıfı (sorma-sinifi.ts; sunucu hesaplar, onayda yeniden bakılır): `hemen` kart canlı akıştan gelince
   * kendiliğinden uygulanır, `ikiKez` kart Onayla'dan sonra Kesin yap ister. Eski kartlarda yok: hiçbiri kendiliğinden uygulanmaz
   */
  sinif?: SormaSinifi;
  /**
   * Yalnız şube görünümü kartında: panelde görünen şube, önce ve sonra ("hepsi": bütün şubeler). Kart uygulanınca ekran yeniden
   * okunur; tarayıcı önce açık formu sorar (kart-onay.ts)
   */
  gorunum?: { once: string; sonra: string };
  /** `hemen` türden işin neden tek dokunuş istediği (kart söyler); öteki kartlarda yok */
  neden?: SormaNedeni | SesNedeni;
  /** Sesli asistanın kartında (kanal "ses"): kişi kartı görmeden onay verirken cümlede duyacakları. Yazılı kartta yok */
  soz?: KartSozEki;
}

/** Sesli asistanın deneme modunda sorulan `hemen` iş: kural değil, kanalın ek sorusu (src/server/assistant-ops/ses-kanali.ts) */
export type SesNedeni = "deneme";

/** `tur`: işin söylenen adının eki (src/lib/asistan-ses/is-adlari-metin.ts: "zayi", "evet"); `miktar`: kartın yazacağı miktar, kayıtlı birimiyle */
export interface KartSozEki {
  tur?: string;
  miktar?: { sayi: string; birim: string };
}

/** Kartın hazırlandığı dil */
export const kartDili = (card: Pick<OpCard, "dil">): Dil => (card.dil === "en" ? "en" : "tr");

/** Çift onayda en çok bu kadar tutar (planın 8 adımının her birinde üçe kadar) */
export const CONFIRM_AMOUNTS_MAX = 24;

/** Kartın geçerli çift onay tutarları (tarayıcıdan geri yüklenen bozuk kartta boş) */
export function confirmAmountsOf(card: Pick<OpCard, "confirmAmounts">): OpConfirmAmount[] {
  const v = card.confirmAmounts;
  if (!Array.isArray(v)) return [];
  return v.filter((a): a is OpConfirmAmount => !!a && typeof a === "object" && typeof a.label === "string" && Number.isFinite(a.amount)).slice(0, CONFIRM_AMOUNTS_MAX);
}

/** Planın bir adımının kartı: tek kartın sunucunun yazdığı kısmı (kimlik, süre ve not planın) */
export type OpPlanStepCard = Omit<OpCard, "id" | "expiresAt" | "note" | "steps">;

/** Planın bir adımının durumu (kartta adımın yanında): yapıldı, yapılamadı, geri alındı, sırası gelmedi… */
export interface OpStepState {
  status: OpStatus;
  message?: string;
  /** Yapılmış adımın doğrulaması tutmadıysa ya da okunamadıysa */
  verify?: OpVerifyState;
}

/** Planın durumu (assistant_ops.status) */
export type OpStatus = "pending" | "running" | "done" | "failed" | "unknown" | "cancelled" | "expired" | "undoing" | "undone";

/**
 * Yazımdan sonra kodla yeniden okumanın sonucu (assistant_ops.result.verify; docs/ASISTAN-ISLEMLER.md › Doğrulama): beklenen
 * kayıt yerinde (`match`), farklı (`mismatch`; `diffs` okunan ve beklenen) ya da okunamadı (`unread`). Hepsinde iş
 * yapılmıştır: okuma başarısız oldu diye yazım "yapılamadı" sayılmaz. Plan "yapıldı" olurken doğrulama `unread` ve
 * `running` ile başlar: yarıda kesilirse "doğrulanamadı" kalır, süresi içinde okunursa `checking` gösterilir (saklanmaz)
 */
export type OpVerify = { state: "match" } | { state: "mismatch"; diffs: string[] } | { state: "unread"; running?: true } | { state: "checking" };
/** Kartın taşıdığı hâli: yalnız tutmayan, okunamayan ve süren (tutunca kart bugünküyle aynı) */
export type OpVerifyState = Exclude<OpVerify["state"], "match">;

export const isVerifyState = (v: unknown): v is OpVerifyState => v === "mismatch" || v === "unread" || v === "checking";

/** Geçmiş satırında durum adının yerine (asistan bilsin) */
export const OP_VERIFY_LABEL: Record<OpVerifyState, string> = kartMetin.tr.dogrulama;
/** Sonuç kartının başlığı ("Yapıldı"nın yerine); farkı altındaki ileti söyler */
export const OP_VERIFY_TITLE: Record<OpVerifyState, string> = kartMetin.tr.dogrulamaBasligi;

/** Kartın Geri al'ı: düğme duruyor (true), bu işlemde yok (false) ya da süresi geçti ("late") */
export type OpUndoState = boolean | "late";

/** Tutmayan doğrulamada ne yapılacağı */
const undoHint = (undo: OpUndoState, dil: Dil): string => {
  const m = kartMetin(dil);
  return undo === "late" ? m.geriGec : undo ? m.geriAcik : m.geriYok;
};
/** Okunamayan ya da süren doğrulamanın notu; tuttuysa boş */
const verifyNote = (state: "match" | "unread" | "checking", dil: Dil): string => (state === "match" ? "" : state === "checking" ? kartMetin(dil).okunuyor : kartMetin(dil).okunamadi);

/** Sonuç iletisi: tuttuysa işlemin kendi iletisi (değişmez); tutmadıysa fark ve ne yapılacağı; okunamadıysa ileti ve uyarı */
export function verifiedMessage(message: string, verify: OpVerify, canUndo: OpUndoState, dil: Dil = "tr"): string {
  if (verify.state === "mismatch") return kartMetin(dil).uyusmuyor(verify.diffs.join("; "), undoHint(canUndo, dil));
  const note = verifyNote(verify.state, dil);
  return note ? `${message} ${note}` : message;
}

/** Yapılmış karta yeniden dokunulunca: ilk yanıt ulaşmamış olabilir, fark burada da söylenir (Geri al görülmeden basılmasın) */
export function repeatMessage(message: string, verify: OpVerify | undefined, canUndo: OpUndoState, dil: Dil = "tr"): string {
  if (!verify) return message;
  if (verify.state === "mismatch") return `${message} ${kartMetin(dil).yazilanUyusmuyor(verify.diffs.join("; "), undoHint(canUndo, dil))}`;
  const note = verifyNote(verify.state, dil);
  return note ? `${message} ${note}` : message;
}

/** Ekrandaki ileti: kart açıkken Geri al'ın süresi geçtiyse artık olmayan düğmeye yönlendirmez (ileti hangi dilde yazıldıysa) */
export const shownMessage = (s: Pick<OpCardState, "status" | "message" | "verify">, canUndo: boolean): string | undefined =>
  s.status === "done" && s.verify === "mismatch" && !canUndo ? s.message?.replace(kartMetin.tr.geriAcik, kartMetin.tr.geriGec).replace(kartMetin.en.geriAcik, kartMetin.en.geriGec) : s.message;

/**
 * Onay, vazgeç ve geri al eylemlerinin yanıtı. `refused`: hiçbir şey yapılmadı ve plan değişmedi (başkasının kartı,
 * zaten kullanılmış, yetki yok). Plan zaten işlenmişse (ikinci dokunuş, ağ hatasından sonra yeniden deneme, başka
 * sekme) sunucunun bildiği gerçek durumu `current`'ta döner: kart onu gösterir (iletiyi aramaz).
 */
export interface OpOutcome {
  status: OpStatus | "refused";
  message: string;
  /** Geri al bu ana kadar (ISO); geri alınamıyorsa null */
  undoUntil: string | null;
  /** Yalnız `done`'da, doğrulama tutmadıysa ya da okunamadıysa (tuttuysa alan yok; `checking` yalnız `current`'ta) */
  verify?: OpVerifyState;
  /** Yalnız `refused`'ta, plan bulunduysa: planın şimdiki durumu ve (yapılmışsa) geri al süresi */
  current?: { status: OpStatus; undoUntil: string | null; verify?: OpVerifyState };
  /** Çok adımlı planda adımların durumu (sırayla); tek kartta yok */
  steps?: OpStepState[];
  /**
   * Yalnız `refused`'ta, iki kez sorulan işte birinci onay alındı: hiçbir şey yapılmadı. İkinci çağrı bu tek kullanımlık
   * anahtarla gelir (OP_IKINCI_EN_AZ_MS – OP_IKINCI_EN_COK_MS arası). `kisisel`: soruda kişiye bağlı tutar var, sesli okunmaz
   */
  ikinci?: { anahtar: string; soru: string; kisisel?: true };
  /** Yalnız `refused`'ta: anahtar tutmadı ya da süresi geçti, birinci onaydan başlanır */
  bastan?: true;
  /** Yalnız `refused`'ta: kendiliğinden gelen çağrı uygulanmadı, kart onay bekliyor (hiçbir aşama yazılmadı) */
  sorulmali?: true;
}

/** İkinci onay, birincisinden en az bu kadar sonra gelir (soru okunmadan basılan ikinci dokunuş geçmez) */
export const OP_IKINCI_EN_AZ_MS = 1_500;
/** İkinci onay, birincisinden en çok bu kadar sonra gelir; sonrası baştan sorulur */
export const OP_IKINCI_EN_COK_MS = 120_000;
/** Sorulmadan uygulama yalnız yeni hazırlanmış kartta: hazırlandıktan bu kadar sonra gelen çağrı sorulur */
export const OP_KENDILIGINDEN_EN_COK_MS = 60_000;
/** Kartta "Kesin yap" bu kadar süre kapalı durur (sunucunun alt sınırından uzun: saat farkı reddetmesin) */
export const OP_KESIN_BEKLE_MS = 2_000;

/**
 * Onay çağrısının niteliği. `niyet` yoksa "onay": eski sekme bugünkü gibi çalışır, iki kez sorulan işte birinci aşamada kalır.
 * `kanal` yalnız izdir (kaydın yanında durur), karara girmez
 */
export interface OnayIstegi {
  /** `kendiliginden`: kart canlı akıştan geldi, kimse dokunmadı; yalnız `hemen` işi uygular, birinci onay sayılmaz */
  niyet?: "kendiliginden" | "onay";
  /** İkinci onayın anahtarı (OpOutcome.ikinci) */
  anahtar?: string;
  kanal?: "ekran" | "ses";
}

/**
 * Eylemin aldığı istek (tarayıcıdan gelir, biçimi bilinmez): tanınmayan niyet en yetkisizi sayılır (`kendiliginden`: yalnız
 * `hemen` kart), metin olmayan anahtar yok sayılır (birinci aşama)
 */
export function onayIstegi(v: unknown): OnayIstegi {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    niyet: x.niyet === undefined || x.niyet === "onay" ? "onay" : "kendiliginden",
    ...(typeof x.anahtar === "string" && x.anahtar ? { anahtar: x.anahtar.slice(0, 200) } : {}),
    kanal: x.kanal === "ses" ? "ses" : "ekran",
  };
}

/** Tarayıcıdaki kart: kart + son durum */
export interface OpCardState {
  card: OpCard;
  status: OpStatus;
  message?: string;
  undoUntil?: string | null;
  /** Yapıldı ama doğrulama tutmadı ya da okunamadı: kart uyarı tonunda, tutmadıysa Geri al öne çıkar. Sürüyorsa yeniden okunur */
  verify?: OpVerifyState;
  /** Sekmeden geri yüklenen ve işlem sürerken kalan kart: durumu sunucudan yeniden okunacak */
  recheck?: boolean;
  /** Çok adımlı planda adımların son bilinen durumu (sırayla); tek kartta ve onaydan önce yok */
  steps?: OpStepState[];
}

/**
 * Sunucunun bildirdiği plan durumu → kartın durumu. Başka bir yerde hâlâ işleniyorsa kart beklemede kalmaz, sonucu belirsiz
 * gösterir (yeniden okununca sunucu doğrusunu söyler)
 */
export function serverCard(state: OpCardState, current: NonNullable<OpOutcome["current"]>, message: string, steps?: OpStepState[]): OpCardState {
  const status: OpStatus = current.status === "running" ? "unknown" : current.status;
  const shownSteps = steps ?? state.steps;
  return { card: state.card, status, message, undoUntil: current.undoUntil, ...(status === "done" && current.verify ? { verify: current.verify } : {}), ...(shownSteps ? { steps: shownSteps } : {}) };
}

/** Tarayıcıdan gelen adım durumları (sessionStorage ya da yanıt): biçimi bozuksa yok; adım sayısı kartınkiyle aynı olmalı */
export function restoreSteps(v: unknown, count: number): OpStepState[] | undefined {
  if (!Array.isArray(v) || v.length !== count) return undefined;
  const out: OpStepState[] = [];
  for (const x of v) {
    const st = x as Partial<OpStepState> | null;
    if (!st || typeof st !== "object" || !isOpStatus(st.status)) return undefined;
    out.push({
      status: st.status,
      ...(typeof st.message === "string" ? { message: st.message.slice(0, 600) } : {}),
      ...(st.status === "done" && isVerifyState(st.verify) ? { verify: st.verify } : {}),
    });
  }
  return out;
}

/** Kartın geçerli adımları (bozuk adım düşmez, kart tek kart gibi çizilir); plan değilse boş */
export function planStepsOf(card: Pick<OpCard, "steps">): OpPlanStepCard[] {
  const v = card.steps;
  if (!Array.isArray(v) || v.length < 2) return [];
  const ok = v.every(
    (x) => !!x && typeof x === "object" && typeof x.title === "string" && typeof x.tool === "string" && Array.isArray(x.lines) && Array.isArray(x.effects) && Array.isArray(x.warnings) && typeof x.undo === "string",
  );
  return ok ? v : [];
}

/** Sonucu az sonra belli olacak kart (doğrulama ya da geri alma sürüyor): kendisi yeniden okur, en çok OP_REREAD_MAX kez */
export const awaitsResult = (s: Pick<OpCardState, "status" | "verify">): boolean => s.status === "undoing" || (s.status === "done" && s.verify === "checking");
export const OP_REREAD_MAX = 20;

/**
 * Yeniden okumanın `reads`'incisinden sonra kart: okuma düştüyse (`out` null) ya da sonuç hâlâ çıkmadıysa yeni bir nesneyle bekler
 * (kart 3 sn sonra yine okur), sayaç dolunca ya da plan yoksa biter
 */
export function afterReread(s: OpCardState, reads: number, out: OpOutcome | null, dil: Dil = "tr"): OpCardState {
  if (out && !out.current) return resultLost(s, dil, out.message);
  const next = out?.current ? serverCard(s, out.current, out.message) : { ...s };
  return reads >= OP_REREAD_MAX && awaitsResult(next) ? resultLost(next, dil) : next;
}

/** Beklenen sonuç okunamadı: kart beklemede kalmaz; yazım yapılmıştır ("doğrulanamadı"), geri almanın sonucu belirsizdir */
export const resultLost = (s: OpCardState, dil: Dil = "tr", message: string = kartMetin(dil).sonucOkunamadi): OpCardState =>
  s.status === "undoing" ? { ...s, status: "unknown", verify: undefined, message } : { ...s, verify: "unread", message };

export const OP_STATUS_LABEL: Record<OpStatus, string> = kartMetin.tr.durum;

/** Kartın durum yazısı: doğrulaması tutmayan ya da okunamayan yapılmış kartta o, yoksa durumun adı */
export const opStateLabel = (s: Pick<OpCardState, "status" | "verify">, dil: Dil = "tr"): string =>
  s.status === "done" && s.verify ? kartMetin(dil).dogrulama[s.verify] : (kartMetin(dil).durum[s.status] ?? s.status);

/** Bitmiş durum: kart artık Onayla / Vazgeç göstermez */
export const isSettled = (s: OpStatus) => s !== "pending" && s !== "running" && s !== "undoing";

/** Kart süresi doldu mu (tarayıcı düğmeleri kapatır; sunucu ayrıca denetler) */
export const cardExpired = (card: Pick<OpCard, "expiresAt">, now: number = Date.now()) => Date.parse(card.expiresAt) <= now;

/** Asistanın önerisinin kartının (AS1-7) geçmiş satırının sonu */
// dil-sabit: model okur
export const ONERI_HISTORY_TAIL = "; asistanın önerisi";
/** Kalıcı iznin kartının geçmiş satırının sonu */
// dil-sabit: model okur
export const IZIN_HISTORY_TAIL = "; kalıcı izin";

/**
 * Sonraki sorunun geçmişine giden kısa satır: asistan bir sonraki turda kartın ne olduğunu bilsin ("Onay kartı:
 * Latte M fiyatı 85 ₺ → 90 ₺ — yapıldı"). Kartın satırları gitmez; başlık sunucunun yazdığıdır. Doğrulaması tutmayan
 * kartta yalnız tutmadığı gider, farkın kendisi gitmez (tutar ya da kişi bilgisi içerebilir). Yalnız model okur: iki
 * dilde de Türkçe yazılır (netleştirme kuralları satırı bu sözle tanır)
 */
export function cardHistoryLine(s: Pick<OpCardState, "card" | "status" | "message" | "verify">): string {
  const tail = s.status === "failed" && s.message ? ` (${s.message.slice(0, 160)})` : "";
  // Asistanın önerisinin kartı (AS1-7) sonunda öyle anılır; satır yine "[Onay kartı:" ile başlar: netleştirme kuralları
  // (ambiguity.ts) kartı bu sözle tanır ("son onay kartından sonraki sözler"). Öteki kartların satırı aynı
  // dil-sabit: model okur
  return `[Onay kartı: ${s.card.title} — ${opStateLabel(s, "tr")}${tail}${s.card.oneri === true ? ONERI_HISTORY_TAIL : ""}${cardStanding(s.card) !== null ? IZIN_HISTORY_TAIL : ""}]`;
}

/** Kartı kalıcı izin açtıysa iznin kimliği (tarayıcıdan geri yüklenen bozuk kartta yok) */
export const cardStanding = (card: Pick<OpCard, "izin">): number | null => (Number.isInteger(card.izin) && (card.izin as number) > 0 ? (card.izin as number) : null);

/** Kişiye bağlı satırın modele giden metni (değer yok) */
// dil-sabit: model okur
export const PERSONAL_LINE_TEXT = "(tutar yalnız kartta)";
/** `yalnizKart` satırının modele giden özetteki yeri. dil-sabit: model okur */
export const CARD_ONLY_LINE_TEXT = "(yalnız kartta)";

/** Kartın satırının metni: "85 ₺ → 90 ₺" ya da yeni kayıtta yalnız "90 ₺" */
export function lineText(l: OpCardLine): string {
  return l.from === undefined || l.from === null ? l.to : `${l.from} → ${l.to}`;
}

/** Tarayıcıdan gelen kart geçerli biçimde mi (sessionStorage elle bozulmuş olabilir) */
export function isOpCard(v: unknown): v is OpCard {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.tool === "string" &&
    typeof c.title === "string" &&
    typeof c.expiresAt === "string" &&
    Array.isArray(c.lines) &&
    Array.isArray(c.effects) &&
    Array.isArray(c.warnings) &&
    typeof c.undo === "string"
  );
}

const STATUSES = new Set<string>(Object.keys(OP_STATUS_LABEL));
export const isOpStatus = (v: unknown): v is OpStatus => typeof v === "string" && STATUSES.has(v);
