import "server-only";

import { getDb } from "@/server/db";

import type { AsistanSesAyari } from "./bayrak";
import { sesAyToplami } from "./kayit";
import { tavanDoldu } from "./tavan";

/** Sesin bu ayki harcaması ayardaki sınıra ulaştı mı (docs/ASISTAN-SES.md › Harcama) */
export const sesTavaniDolduMu = async (ayar: AsistanSesAyari, now: Date): Promise<boolean> => tavanDoldu(await sesAyToplami(getDb(), now), ayar);
