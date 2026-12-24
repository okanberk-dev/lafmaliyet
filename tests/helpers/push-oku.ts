/** Deneme cihazı: web push gönderimini (aes128gcm, RFC 8188/8291) kendi anahtarıyla açar; bildirimin metni sınanır */

import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

export function denemeCihazi() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const pub = ecdh.getPublicKey();
  return {
    abonelik: { p256dh: pub.toString("base64url"), auth: auth.toString("base64url") },
    oku(govde: Uint8Array): { title: string; body: string; url: string; tag: string; kind: string } {
      const b = Buffer.from(govde);
      const salt = b.subarray(0, 16);
      const idlen = b[20];
      const sunucu = b.subarray(21, 21 + idlen);
      const sifreli = b.subarray(21 + idlen);
      const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(sunucu), auth, Buffer.concat([Buffer.from("WebPush: info\0"), pub, sunucu]), 32));
      const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
      const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
      const d = createDecipheriv("aes-128-gcm", cek, nonce);
      d.setAuthTag(sifreli.subarray(-16));
      const duz = Buffer.concat([d.update(sifreli.subarray(0, -16)), d.final()]);
      return JSON.parse(duz.subarray(0, duz.lastIndexOf(2)).toString("utf8"));
    },
  };
}
