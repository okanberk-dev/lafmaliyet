import type { z } from "zod";

import type { BranchRow, BranchScope } from "@/lib/branches";
import type { KartSozEki, OpCard } from "@/lib/assistant/ops";
import type { AssistantTurn } from "@/lib/assistant/protocol";
import type { OpInput, OpName } from "@/lib/assistant/op-specs";
import type { KartDegerleri } from "@/lib/assistant/soz-deger";
import type { Dil } from "@/lib/dil";

/*
 * İşlem uyarlayıcılarının sözleşmesi (docs/ASISTAN-ISLEMLER.md). Her işlemin yarıları ayrı dosyadadır:
 * - önizleme (src/server/assistant-ops/preview.ts): salt okur, kartı yazar, sunucunun çözdüğü bağımsız değişkenleri ve
 *   önceki değerleri verir; onayda bayatlığı aynı okumayla denetler. Sohbet ucu yalnız bunu çağırır.
 * - uygulama (src/server/assistant-ops/apply.ts): mevcut eylemi aynı doğrulama ve yetkiyle düz işlev gibi çağırır;
 *   yalnız kartın Onayla düğmesinin sunucu eyleminden (src/server/actions/assistant-ops.ts) çalışır.
 * Yazımdan sonra üçüncü dosya okur: doğrulama (src/server/assistant-ops/verify.ts).
 */

/** Önizlemenin bağlamı: kim, panelde hangi şube seçili, şubeler, saat */
export interface PreviewCtx {
  userId: number;
  scope: BranchScope;
  branches: BranchRow[];
  now: Date;
  /**
   * Konuşma (önceki turlar ve yeni soru; yalnız netleştirme okur: src/lib/assistant/ambiguity.ts). Kullanıcının kendi sözüne
   * bakılır: "cuma" hafta sınırında mı, ödemenin tekrarı söylendi mi. Verilmezse (sesli kanal) bu iki soru sorulmaz
   */
  turns?: readonly AssistantTurn[];
  /**
   * Kartı açanın rolü (AS1-6): müdür kendi şubesinde, eylemin müdüre uyguladığı kuralla (sayımda personelin ay kuralı ve
   * mühürlü ay). Verilmezse yönetici
   */
  role?: "admin" | "manager";
  /**
   * Kartın dili: kartı isteyen kişinin panel dili (docs/DIL.md › Onay kartları). Yalnız kartın yazısını, sayılarının
   * yazımını ve netleştirme sorusunu değiştirir; `args`, `before` ve hangi kaydın seçildiği dile bakmaz. Verilmezse Türkçe
   */
  dil?: Dil;
  /** Kartı kalıcı izin açıyor (docs/ASISTAN-ISLEMLER.md § 1.24): vardiya kopyası dolu hücreye ve geçmiş güne dokunmaz */
  standing?: true;
}

/** Kartın sunucunun yazdığı kısmı (kimlik, süre, araç ve asistanın notu sonra eklenir) */
export type CardBody = Omit<OpCard, "id" | "expiresAt" | "note" | "tool">;

export interface Plan<A, B> {
  card: CardBody;
  /** Sunucunun çözdüğü bağımsız değişkenler (kimlikler); onayda kendi şemasıyla yeniden ayrıştırılır */
  args: A;
  /** Önizlemede okunan önceki değerler: onayda yeniden okunup karşılaştırılır */
  before: B;
  /** Yazımın şube kapsamı (withBranchScope); şubesiz işte null */
  branch: BranchScope | null;
  /**
   * Yalnız çok adımlı plan okur (AS1-4, src/lib/assistant/plan-card.ts › planClash, planReads); tek kart saklamaz. `keys`:
   * adımın args'tan çıkmayan, değiştireceği paylaşılan kayıt (faturanın sayacağı, tedarikçinin hesabındaki sayılmamış
   * ödeme: "cari:<kart>"); `reads`: kartın hesabına giren başka kayıtlar (ürün fiyatı kartının maliyeti ve marjı:
   * reçetesindeki hammaddeler, "hammadde:<id>"); `touches`: adımın değiştirdiği ama
   * kendisinin saymadığı açık kalemler ("acik:<kart>": ödenen ya da vadesi değişen fatura, ayrılan aday): iki böyle adım yan
   * yana olur; kartın bütün açık kalemlerinden sayan adımla (tedarikçi ödemesi, alımın ödenmesi; `keys`te "acik:<kart>") olmaz
   */
  keys?: string[];
  touches?: string[];
  reads?: string[];
  /**
   * Yalnız `hemen` türden işte okunur (sorma-sinifi.ts › kartSinifi; saklanmaz). `kayitSubesi`: kaydın şubesi, işletme geneliyse
   * null, bütün şubelerin ortak menüsüyse ALL_BRANCHES; verilmezse kart sorar. `adlar`: kişinin sözünde geçmesi gereken adlar,
   * hepsi (yoksa kartın `subject`'i); `karisan`: aynı türden öteki kayıtların adları; `sozluk`: adın yanında geçince başka kaydı
   * gösteren öteki adlar; `belirsiz`: ad birden çok kayıtta; `secenek`: kaydın seçenekli sorudaki metni; `degerler`: kartın
   * yazacağı, kişinin söylemiş olması gereken gün, saat, tutar, süre ve metin; `yon`, `alanlar`: iki yönlü işin yönü ve hammaddenin
   * değişen alanları, sözdeki eylem bunlara uymalı; `birim`: reçetedeki hammaddenin birimi; `durum`: kaydın şimdiki hâli yeniden sormayı gerektiriyor (ürünü başkası
   * kapatmış, sayım grubu ya da dolu not değişiyor). `kapaliAy` her sınıfta okunur: kapanmış aya yazan kart iki kez sorulur.
   * `kayitSubesi` ve kaydı şubeden şubeye taşıyan kartın `oburSube`si (yeni şube) sesli asistanın deneme modunda her sınıfta
   * okunur (ses-kanali.ts › DENEME_SUBESI)
   */
  kayitSubesi?: BranchScope | null;
  oburSube?: BranchScope | null;
  adlar?: string[];
  karisan?: string[];
  sozluk?: string[];
  belirsiz?: boolean;
  secenek?: string[];
  degerler?: KartDegerleri;
  yon?: boolean;
  alanlar?: readonly string[];
  birim?: string;
  durum?: boolean;
  kapaliAy?: boolean;
  /** Sesli asistanın cümlesine girecekler (OpCard.soz); karta yalnız ses kanalında yazılır */
  soz?: KartSozEki;
}

export interface OpPreview<N extends OpName, A, B> {
  args: z.ZodType<A>;
  before: z.ZodType<B>;
  preview(input: OpInput<N>, ctx: PreviewCtx): Promise<Plan<A, B>>;
  /** Şimdiki değer önizlemedekinden farklıysa kullanıcıya gösterilecek metin (onaylayanın dilinde); aynıysa null */
  stale(args: A, before: B, dil?: Dil): Promise<string | null>;
}

/** `made`: eylemin açtığı kayıtların kimliği (yalnız doğrulama okur; geri al görüntüsüne girmez) */
export type ApplyResult = { ok: true; message: string; undo: unknown; made?: { id: number } } | { ok: false; error: string };
export type UndoResult = { ok: true; message: string } | { ok: false; error: string };

/** Uygulamanın bağlamı: planın kimliği ve onaylayan yönetici (işlem geçmişine kendi satırını yazan uyarlayıcı için) */
export interface ApplyCtx {
  opId: string;
  me: { id: number; name: string };
  /** Düğmeye basanın dili: iletinin yazısı; yapılan iş dile bakmaz. Verilmezse Türkçe */
  dil?: Dil;
}

/** Doğrulamanın bağlamı: planın kimliği ve şubesi, uygulamanın açtığı kayıt ve geri al görüntüsü */
export interface VerifyCtx {
  opId: string;
  branch: BranchScope | null;
  made: number | null;
  undo: unknown;
  /** Düğmeye basanın dili: farkların yazısı */
  dil?: Dil;
}

/**
 * Yazılanı kodla yeniden okur (salt okur; model çağrısı ve eylem yok) ve beklenenden farkları verir: boş liste "tuttu".
 * Okuyamazsa hata fırlatır; çağıran (confirm.ts) bunu "doğrulanamadı" sayar, yazımı düşürmez.
 *
 * `undo`: geri al görüntüsünün okunan değerle yenilenmiş hâli. Uygulamanın `undo`'su "araya başkası girdi mi"ye beklenen
 * değerle bakar; tutmayan kartta o denetim hep düşerdi ("Geri al'a basın" deyip geri almazdı). Fark varken görüntü bununla
 * değişir: kart okunan değeri gösterdiği için Geri al o değerden döner; kart çıktıktan SONRA değişen değere yine dokunmaz
 */
export type OpVerifier<A, B> = (args: A, before: B, ctx: VerifyCtx) => Promise<string[] | { diffs: string[]; undo: unknown }>;

export interface OpApplier<A, B> {
  apply(args: A, before: B, ctx: ApplyCtx): Promise<ApplyResult>;
  /** Katalogda geri alması tanımlıysa: sonuç kartının Geri al'ı */
  undo?(args: A, before: B, undo: unknown, ctx: ApplyCtx): Promise<UndoResult>;
}
