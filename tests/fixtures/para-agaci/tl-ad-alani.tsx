// Tarama örneği (tests/ekran-para.test.ts): biçimleyicinin ad alanıyla içe aktarılması tl bulgusudur
import * as f from "@/lib/format";

export default function TlAdAlani({ n }: { n: number }) {
  return <span>{f.tl(n)}</span>;
}
