import "server-only";

import { OP_META, opAllowed, type OpMeta } from "@/lib/assistant/op-contract";
import { OP_NAMES, type OpName } from "@/lib/assistant/op-specs";

import { APPLIERS } from "./apply";
import { PREVIEWS } from "./preview";
import type { OpApplier, OpPreview, OpVerifier } from "./types";
import { VERIFIERS } from "./verify";

/*
 * İşlem sözleşmesi (docs/planlar/asistan-2.md § 4.1, AS1-1): bir işlemin bütün yarıları tek kayıtta. Üst bilgi saf
 * tabloda (src/lib/assistant/op-contract.ts), kuru çalıştırma (önizleme: salt okur, kartı ve para etkisini yazar)
 * preview.ts'te (belirsizlikte kart yerine seçenekli soru: ask.ts), uygulama ve geri alma apply.ts'te, yazılanı yeniden
 * okuyan doğrulama verify.ts'te (AS1-3; her sözleşmede zorunlu).
 *
 * Bu dosya uygulama yarısını içe aktarır: YALNIZ onay tarafı (confirm.ts) kullanır. Sohbet ucu (plan.ts, op-tools.ts)
 * önizlemeyi doğrudan PREVIEWS'ten alır; sohbet ucunun yazma eylemine ulaşmadığını kaynak testi denetler.
 */

export interface OpContract<N extends OpName = OpName, A = unknown, B = unknown> {
  name: N;
  meta: OpMeta;
  /** Kuru çalıştırma: veritabanına yazmadan kart, fark ve para etkisi; onayda bayatlık denetimi */
  dryRun: OpPreview<N, A, B>;
  /** Var olan sunucu eylemini düz işlev gibi çağırır; geri alması varsa sonuç kartının Geri al'ı */
  run: OpApplier<A, B>;
  /** Yazımdan sonra kodla yeniden okuma: beklenenden farklar (boşsa tuttu) */
  verify: OpVerifier<A, B>;
}

export const CONTRACTS: { readonly [N in OpName]: OpContract<N> } = Object.fromEntries(
  OP_NAMES.map((name) => [name, { name, meta: OP_META[name], dryRun: PREVIEWS[name], run: APPLIERS[name] as OpApplier<unknown, unknown>, verify: VERIFIERS[name] as OpVerifier<unknown, unknown> }]),
) as { [N in OpName]: OpContract<N> };

/** Rol işlemi açabilir mi (sözleşmenin `roles`'u: yönetici her işlemde, müdür kendi listesinde; AS1-6) */
export const canUse = (name: OpName, role: string) => opAllowed(name, role);
