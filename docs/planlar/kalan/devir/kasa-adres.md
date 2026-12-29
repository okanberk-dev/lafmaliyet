# Addresses that change in the shop network (T42)

I only READ the code in /home/user/wt/kasa-pavo (plus a text search of /home/user/lafmaliyet). Nothing was run, no network, no device or tablet tried. Lines marked [not tried] are my general knowledge of Windows, phones or browsers, not repo facts. Paths are relative to /home/user/wt/kasa-pavo.

SUMMARY: two real gaps remain. (1) Everything that opens the till by IP from another device. (2) A receipt printer connected by network. The till screen itself, the Token bridge, label printers, the installer, remote access, cloud and panel do not depend on a changeable local address.

A. BREAKS IN THE STORE TODAY, NO PROTECTION
1. Tablets, waiter phones, handhelds, bar screen (most important)
 - Where: server/lib/network.ts:22 builds `http://<IPv4>:<port>`; src/pages/admin/NetworkAdmin.tsx:41-43 and 231 turn it into the QR code. The home screen shortcut keeps that address (src/lib/pwa-yol.ts:33-38; docs/05-KASA-BILGISAYARI.md:792-800).
 - When the till PC gets a new IP: open tablets show "Bağlantı koptu" and retry the OLD address forever (src/lib/live.ts:61, 91). A reopened shortcut gives the browser's own error page, where none of our code can run (pages are not cached, server/app.ts arayuzOnbellegi). Every device must rescan the QR.
 - Protection: only the advice to reserve the IP in the modem (shared/dil/tr.ts:7994). The computer name is shown as text (NetworkAdmin.tsx:343) but never as an address. The till does not store its previous address, so nobody is told it changed.
 - Solution: see C.
2. Unsent work left behind on the tablet (hidden part of 1)
 - Where: unsent order lines and sends (src/lib/cart.ts:54-63), stock scans waiting to be sent (src/lib/okutma-kuyrugu.ts:318), the PIN session (src/lib/api.ts:18-30). Browsers keep these per address.
 - Effect: the tablet says "N ürün bekliyor, bağlantı gelince kendiliğinden gönderilecek" (tr.ts:9164), but that only happens if the OLD address returns. After opening the new address the items are missing there and never reach the bar.
 - Solution: when our page moves to the new address, carry the waiting orders and scans along. Each send has its own id and the server writes it once (docs/05:805-808), so no duplicates. Risk: never carry the PIN session; ask for the PIN again.
3. Receipt printer on the network
 - Where: the IP is read from the Windows port name (server/lib/escpos.ts:43, server/services/fis-yazicisi.ts:57) and printed to directly (server/app.ts:264-294).
 - When the printer's IP changes: direct printing fails after 3 s, then falls back to browser printing (src/lib/print.tsx:183-193). That goes through the same Windows port with the same old IP, so no paper comes out [Windows behaviour not tried]. The cashier sees no warning (only console.warn, print.tsx:190), and the shop copy is still marked "printed" (src/lib/after-payment.tsx:135). Only the test receipt warns (tr.ts:4111). The text "kaybolmaz" (tr.ts:4115) is untrue in this case.
 - Protection: none. USB printers are unaffected (port has no IP, escpos.ts:41). The repo does not say which stores use a network printer; tests use one named "KASA" at 198.51.100.249. Check both stores.
 - Smallest fix: visible warning after a failed direct print. Then remember the printer's hardware (MAC) address after a successful print; on failure scan the network on port 9100 (scan method exists in server/okc/pavo-bul.ts) and switch only if exactly one device has the same MAC; also correct the Windows port, or the fallback stays broken.
 - Risks: receipts on the wrong device (hence the exact MAC rule); jobs stuck in Windows may all print at once later [not tried]. Without software: USB, or a fixed IP set in the printer itself.
4. Customer display on a tablet
 - Where: src/pages/order/OrderPage.tsx:927, src/pages/order/perakende/MusteriEkraniPenceresi.tsx:10-13, src/pages/admin/DisplayAdmin.tsx:301, 520, 524.
 - Effect: the display stays on its last content or welcome screen and polls the old address (src/pages/CustomerDisplayPage.tsx:97); it shows no fault.
 - Separate bug found: opened on the till PC, these screens tell people to type `http://localhost:4000/...` on the tablet, which can never work. Fix: use the network address or name there, with a QR code.
 - Already safe: the second monitor on the till PC uses 127.0.0.1 (scripts/kasa/windows/kurulum/kasa-yazici.ps1:965-967).
5. Second till computer
 - Where: it opens the first till through the ASILPOS_URL variable (kasa-yazici.ps1:43, 290-293; docs/05:377). If an IP was written there, that till stops. The repo does not show whether any store does this.
 - Fix: write the first till's computer name instead of its IP. Risk: name lookup between Windows PCs must be tried in the store [not tried].

B. SMALLER POINTS
6. Android setting "Insecure origins treated as secure" is typed with the IP (docs/05:799-800). A new IP silently loses full-screen and screen-awake. Fix: write the name, or use the Tailscale https address.
7. ASILPOS_HOST: default 0.0.0.0 (server/env-config.ts:12) is safe and follows a new IP without restart. If someone writes the PC's IP there, the server probably cannot start after a change [not tried]. The installer removes the line from its settings sample (scripts/kasa/windows/kurulum/ayarlar.mjs:45). Fix: fall back to 0.0.0.0.
8. PIN protection remembers known devices by IP (server/lib/auth.ts:91-93, 204). A tablet with a new IP counts as unknown only while the network-wide lock is active. No change needed.
9. Texts telling people to type an IP: docs/05:5, 792, 800; scripts/kasa/windows/kurulum/BENIOKU.txt:42 and 47; README-EN.txt:45 and 50; README.md:29 and 38; tr.ts:3030, 5177, 9073. All need the new method once it exists.

C. RECOMMENDED SOLUTION FOR 1, 2, 4 AND 5, in this order
 a. Till notices its own address change (surest, needs nothing on tablets): store the last address, compare at start and in an existing minute job; on change write the audit log, show the new QR on the till, notify the owner through AsilPOS Uzaktan. Risk: PCs with cable and Wi-Fi have two addresses; compare per card.
 b. Stable local name: QR shows `http://<computer-name>.local:4000`, IP as second choice. Windows 10/11, iPhone and iPad usually support this, older Android may not, and some modems block it between Wi-Fi and cable [not tried]. Offer it per device only after a "does the name open here?" test. Two tills in one store need different names.
 c. Open page repairs itself: when the connection is lost, try the name and last known addresses, check it is the same till, then move there with the waiting orders (item 2). Works only while the page is open. Risk: must verify the till's identity.
 d. Rescue page on AsilPOS Uzaktan ("Kasayı bul"): the till adds its local address to the summary it already sends (server/sync/cloud.ts:134; no new request) and the page forwards to it. Needs internet, so rescue only, never the normal shortcut. Accept only private addresses from the signed till and require a login or branch code. New field must go into docs/03-ENTEGRASYON.md (AGENTS.md).
 Not recommended: AsilPOS setting a fixed IP in Windows by itself. It can clash with another device, or cut the till off the internet when the modem is replaced. Keep the modem reservation as an extra layer, for till PC and printer.

D. CHECKED AND SAFE
 - Till window and Windows shortcuts: localhost (kasa-yazici.ps1:292, kurulum-yenile.mjs:170, AsilPOS-Kasa.bat:9).
 - Firewall: rule is "local subnet" plus Tailscale, on every network type, so it follows a new IP or modem (asilpos.nsi:648-649, web-kurucu.ps1:657-658).
 - Token bridge: USB/serial through a local process (server/okc/token-kablo-kopru.ts:3-8). Token cloud: internet only; without a webhook address the till asks for the result itself (docs/04-YAZARKASA.md:92-94).
 - Label printers: USB bridge (docs/05:484). Database column printers.host (server/db/schema.ts:146-156) is not used by any code I found.
 - Remote access: Tailscale address stays fixed (docs/07-UZAKTAN-ERISIM.md:38-39); its https certificate is by name. The till has no certificate of its own.
 - Cloud and panel: I found no stored till, printer or Pavo address in api/, server/sync/ or the panel source. Updates, remote commands and delivery orders start from the till outward.
 - Pavo: being solved in the uncommitted server/okc/pavo-takip.ts. By design it does not switch by itself without a saved certificate, on http, or with several matches (docs/04:360-365).

MUST BE TRIED IN THE STORE: whether `.local` opens on each real tablet and phone; what Windows does with a job for a printer whose IP changed; which stores have a network printer or a second till PC.
