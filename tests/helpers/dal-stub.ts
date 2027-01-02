// Oturum taklidi yapan veritabanı testleri için src/server/auth/dal'ın yetenek kapıları (docs/ROLLER.md): requireCan ve
// requireRole, taklit edilen oturumun rolünü src/lib/roles.ts'in tablosuyla sorar. Yetkisizde hata fırlatır (gerçek kapı
// kişiyi ana ekranına yönlendirirdi; testte ikisi de eylemi durdurur). Gerçek oturum gibi kapsamsız kişiyi isteğin tutucusuna
// yazar: asistanın kapısı kişisi okunmamış istekte kapalıdır (src/server/ai/arac-kapisi.ts).

import type { Role } from "../../src/lib/constants";
import { can, type Capability } from "../../src/lib/roles";
import { istekTutucusu } from "../../src/server/auth/istek-tutucusu";

export function dalCapabilities<T extends { role: string }>(oturum: () => T | Promise<T>) {
  const user = async (): Promise<T> => {
    const u = await oturum();
    const tutucu = istekTutucusu();
    if (tutucu && !tutucu.kisi) tutucu.okundu = true;
    return u;
  };
  const requireRole = async (...roles: Role[]): Promise<T> => {
    const u = await user();
    if (!roles.includes(u.role as Role)) throw new Error("NEXT_REDIRECT yetkisiz");
    return u;
  };
  return {
    requireCan: async (cap: Capability): Promise<T> => {
      const u = await user();
      if (!can(u.role as Role, cap)) throw new Error(`NEXT_REDIRECT yetkisiz (${cap})`);
      return u;
    },
    requireRole,
    // Taklit oturum kapsamsızdır: yüzey sınıfı sorulmaz
    requireRoleSinif: (_sinif: string, ...roles: Role[]): Promise<T> => requireRole(...roles),
  };
}
