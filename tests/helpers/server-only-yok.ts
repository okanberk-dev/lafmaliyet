// "server-only" Next dışında hata fırlatır. Sunucu modülünü düz `import` ile sınayan test bunu İLK import eder (tsx
// import'ları sırasıyla çalıştırır); modülün önbelleğine boş bir karşılık koyar.

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const p = require.resolve("server-only");
require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
