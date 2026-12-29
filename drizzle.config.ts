import { defineConfig } from "drizzle-kit";

import { islemAdresi } from "./src/server/db/adres";

export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: islemAdresi(process.env)?.url ?? "",
  },
  strict: true,
});
