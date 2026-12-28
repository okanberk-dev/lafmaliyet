// Kapının provasında internetteki yabancı (deneme.mjs `kapi`): tek adresten çok bağlantı açar, ilerletmeden tutar, kapananı yeniden açar.
// kullanım: node saldirgan.mjs <tls|paket> <adet> <sn> <traefik>. `tls`: TLS kurar ve susar; `paket`: geçerli ilk paketi de gönderir, parolada susar
// Kapının uydurma sertifikası NODE_EXTRA_CA_CERTS ile tanınır (deneme.mjs › kapta)
import net from "node:net";
import tls from "node:tls";

const [kip, adet, sn, hedef] = process.argv.slice(2);
const govde = Buffer.concat([Buffer.from([0, 3, 0, 0]), Buffer.from("user\0panel\0database\0panel\0\0")]);
const uzunluk = Buffer.alloc(4);
uzunluk.writeInt32BE(govde.length + 4);
let acik = 0;

function ac() {
  let bitti = false;
  const s = net.connect(443, hedef, () => {
    acik += 1;
    s.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]));
  });
  s.on("error", () => {});
  s.on("close", () => {
    if (bitti) return;
    bitti = true;
    acik -= 1;
    setTimeout(ac, 100);
  });
  s.once("data", () => {
    const c = tls.connect({ socket: s, servername: "veri.deneme.test" }, () => kip === "paket" && c.write(Buffer.concat([uzunluk, govde])));
    c.on("error", () => {});
  });
}
for (let i = 0; i < Number(adet); i += 1) setTimeout(ac, i * 2);
setInterval(() => console.log(`açık ${acik}`), 1000);
setTimeout(() => process.exit(0), Number(sn) * 1000);
