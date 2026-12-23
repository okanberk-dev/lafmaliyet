/** Rollerin ekrandaki adı kişinin dilinde (Türkçesi src/lib/constants.ts ROLES) */

import { ROLES, type Role } from "./constants";
import { katalog } from "./dil/katalog";

export const rolMetin = katalog<Record<Role, string>>("rol", {
  tr: ROLES,
  en: { admin: "Admin", manager: "Manager", staff: "Staff", accountant: "Accountant" },
});
