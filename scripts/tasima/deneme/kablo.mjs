// Taşıma provasının kablosu: görev ile sunucu arasındaki bağlantı. İçinden geçene dokunmaz; istenince koparır, susar, belli bir
// bayttan sonra keser, geçen veride bir kez bir şeyi bozar ya da "kota dolmuş" veritabanının yanıtını verir (scripts/tasima/deneme.mjs).

import net from "node:net";
import tls from "node:tls";

/** `hedef`: { host, port }; `sertifika`: { key, cert } (yalnız "kapali" kipinde, TLS'i kablo kendisi konuşur) */
export function kabloKur(hedef, sertifika) {
  const kablo = {
    kip: "acik", kesmeBayti: Infinity, gecen: 0, baglanti: 0, degistir: null, soketler: new Set(), port: 0, kopunca: null,
    /** Açık bağlantıların hepsini koparır */
    kopar() {
      for (const s of kablo.soketler) s.destroy();
    },
    /** Hedeften `bayt` geçince bir kez koparır; `sonra`: ardından geçilecek kip */
    sonraKopar(bayt, sonra = "acik") {
      kablo.gecen = 0;
      kablo.kesmeBayti = bayt;
      return new Promise((r) => {
        kablo.kopunca = () => {
          kablo.kesmeBayti = Infinity;
          kablo.kip = sonra;
          kablo.kopar();
          r();
        };
      });
    },
    kapat: () => (kablo.kopar(), sunucu.close()),
  };
  const sunucu = net.createServer((s) => {
    kablo.baglanti += 1;
    kablo.soketler.add(s);
    s.on("error", () => {});
    s.on("close", () => kablo.soketler.delete(s));
    if (kablo.kip === "kesik") return s.destroy();
    if (kablo.kip === "sessiz") return;
    if (kablo.kip === "kapali") return kotaDolu(s, sertifika);
    const h = net.connect(hedef);
    kablo.soketler.add(h);
    h.on("error", () => s.destroy());
    h.on("close", () => (kablo.soketler.delete(h), s.destroy()));
    s.on("close", () => h.destroy());
    s.on("data", (d) => {
      const yer = kablo.degistir ? d.indexOf(kablo.degistir[0]) : -1;
      if (yer >= 0) {
        d.write(kablo.degistir[1], yer);
        kablo.degistir = null;
      }
      if (h.write(d)) return;
      s.pause();
      h.once("drain", () => s.resume());
    });
    s.on("end", () => h.end());
    h.on("data", (d) => {
      if (kablo.kip === "sessiz") return; // Bağlantı durur ama hiçbir şey gelmez
      kablo.gecen += d.length;
      if (kablo.gecen >= kablo.kesmeBayti) return kablo.kopunca();
      if (s.write(d)) return;
      h.pause();
      s.once("drain", () => h.resume());
    });
  });
  return new Promise((r) => sunucu.listen(0, "0.0.0.0", () => ((kablo.port = sunucu.address().port), r(kablo))));
}

/** Kotası dolmuş Neon: TLS kurulur, her bağlantıya 53000 döner */
function kotaDolu(s, { key, cert }) {
  s.once("data", () => {
    s.write("S");
    const t = new tls.TLSSocket(s, { isServer: true, key, cert });
    t.on("error", () => {});
    t.once("data", () => {
      const alanlar = ["SFATAL", "VFATAL", "C53000", "MYour account or project has exceeded the quota. Upgrade your plan to increase limits."].map((x) => `${x}\0`).join("");
      const govde = Buffer.from(`${alanlar}\0`, "utf8");
      const bas = Buffer.alloc(5);
      bas.write("E");
      bas.writeInt32BE(govde.length + 4, 1);
      t.end(Buffer.concat([bas, govde]));
    });
  });
}
