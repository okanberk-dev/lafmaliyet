import type { ReactNode } from "react";

import { CASH_EVENING_HOUR, DAY_TURN_HOUR, LATE_REPORT_DAYS } from "@/lib/cash-report";
import { REQUEST_DAYS } from "@/lib/cash-out-requests";
import { CASH_OUT_UNDO_TOAST_MS } from "@/lib/cash-outs";
import { STAFF_HISTORY_DAYS } from "@/lib/checklists";
import { NO_SHOW_MINUTES } from "@/lib/karaoke/no-show";
import { KARAOKE_DELETE_FREE_MINUTES } from "@/lib/karaoke/timer-requests";
import { OKC_PREFILL_ENABLED } from "@/lib/okc-z";
import { POS_UNDO_WINDOW_MS } from "@/lib/prices/pos";
import { STAFF_SOLD_OUT_MAX } from "@/lib/site-menu/sold-out";
import { CALL_OPEN_MS } from "@/lib/site-orders/calls";
import { STAFF_APPROVAL_KINDS } from "@/lib/staff-requests";
import { LATE_WINDOW_DAYS } from "@/lib/waste-requests";

import { ModposOnly } from "../kasa-metni";
import { B, graceEnd, hour, StaffPathEn as P } from "./parcalar";

/**
 * Personelin Yardım'ının İngilizcesi (docs/DIL.md › Uzun yardım metni): Türkçesi content.tsx, mudur.tsx ve magaza-kasa.tsx'te
 * durur, iki dili dilde.tsx kimlikle eşler. Biçimli uzun gövde olduğu için katalogda değil burada; bir soru, adım ya da
 * onaya giden tür eklenince buraya da yazılır (tests/yardim-dil.test.ts eksik karşılığı, sayıları ve Türkçe kalan sözcüğü
 * yakalar). Düğme ve ekran adları İngilizce ekrandaki adlardır; fişin üstünde yazan sözcükler fişteki gibi
 */

const minutes = (ms: number) => `${Math.round(ms / 60_000)} minutes`;
const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`;

/** Günün sırası: adımın Türkçe başlığının anahtarıyla (STAFF_ROUTINE sırası) */
export const ADIM_EN: readonly { title: string; body: ReactNode }[] = [
  {
    title: "At opening",
    body: (
      <>
        <P href="/panel/bugun" /> shows the day’s tasks in order; the next one stands out. First finish anything left from yesterday (yesterday’s cash report, yesterday’s
        checklists), then fill in the opening checklist on <P href="/panel/kontrol" />.
      </>
    ),
  },
  {
    title: "Keep the bar screen open",
    body: (
      <>
        The bar’s screen is <P href="/panel/siparisler" />: app orders, table calls and items that have run out. It rings for a new order and when a table calls; mark an item as sold
        out as soon as it runs out. The karaoke room is on <P href="/panel/karaoke" />.
      </>
    ),
  },
  {
    title: "During the day",
    body: (
      <>
        Enter everything thrown away or given for free on <P href="/panel/zayi" />, and all cash taken out of the till, with its receipt, on <P href="/panel/kasa" />. Don’t leave
        it to the evening. If the till already runs AsilPOS, comped products are marked in AsilPOS; only waste and comped ingredients are entered here. Cash out is entered in
        AsilPOS too; you add the photo of the receipt.
      </>
    ),
  },
  {
    title: "Evening cash report",
    body: (
      <>
        <ModposOnly>
          At closing, print the Z report from the old till and from the cash register, count the cash and enter it on <P href="/panel/kasa" />. If the till runs AsilPOS,{" "}
        </ModposOnly>
        press <B>Close the day</B> in AsilPOS; the report reaches the panel by itself. You print Pavo’s end-of-day slip (detailed Z) and add its photo to the{" "}
        <B>End-of-day photo</B> card. After {hour(CASH_EVENING_HOUR)} (an admin sets the time for each branch) the Today screen reminds you.
      </>
    ),
  },
  {
    title: "Closing checklist",
    body: (
      <>
        Fill in the closing checklist while you close. The day changes at {hour(DAY_TURN_HOUR)} at night: a checklist or report entered after midnight counts for the day before.
      </>
    ),
  },
  {
    title: "Last day of the month",
    body: (
      <>
        After closing, count every item on the list on <P href="/panel/sayim" />; the stock of an item you don’t count is taken as 0. The Today screen reminds you that day.
      </>
    ),
  },
];

const APPROVALS: Readonly<Record<(typeof STAFF_APPROVAL_KINDS)[number]["kind"], string>> = {
  "kasa-duzeltme": "Correcting a cash report the next day or after it is locked",
  "kasa-silme": "Deleting a cash report",
  "kasa-gec": "The cash report of a forgotten earlier day (14 days)",
  "kasa-cikan": "Cash out on a closed day",
  "foto-kaldir": "Removing a wrong Z / card terminal photo",
  "kapali-gun": "The café was closed yesterday",
  "zayi-gec": "Late waste / comp (14 days)",
  "zayi-sil": "Deleting someone else’s waste entry",
  "mal-taslak": "Draft purchase order",
  "karaoke-sil": "Deleting a karaoke timer more than 10 minutes after it was started",
  recete: "Recipe change",
  "yeni-urun": "New product suggestion",
};

/** Grubun başlığı, Türkçesinden */
export const GRUP_EN: readonly string[] = ["Cash report", "Bar screen and karaoke", "Checklists", "Waste and comps", "Stock count", "Recipes and shifts", "Requests and notifications"];

/** Sorunun kimliğiyle İngilizcesi */
export const SORU_EN: Readonly<Record<string, { q: string; a: ReactNode }>> = {
  "kasa-aksam": {
    q: "How do I enter the evening cash report?",
    a: (
      <>
        <ModposOnly>
          On <P href="/panel/kasa" />, take photos of the old till’s Z report and the cash register Z report; the old till’s figures fill the form. Compare the orange fields with the
          slip; nothing is saved until you press <B>Send the report</B>. Enter the cash you counted, the cash handed over and who counted it; enter cash put in the till outside sales
          (coins, a collection, cash tips) with <B>Add cash in</B>. If there is a cash difference, write the reason in the note. If the till runs AsilPOS, none of this applies:{" "}
        </ModposOnly>
        press <B>Close the day</B> in AsilPOS; the report reaches the panel by itself and is read-only (corrections are made in AsilPOS). Your only task is to print Pavo’s end-of-day
        slip (detailed Z) and add its photo to the <B>End-of-day photo</B> card.
      </>
    ),
  },
  "kasa-yazarkasa": {
    q: "Cash register Z report",
    a: (
      <>
        This is the Z report printed by the cash register (the card terminal): it says Z RAPORU and has a VAT breakdown; it isn’t the bank’s end-of-day slip. On{" "}
        <P href="/panel/kasa" />, lay the slip flat and take its photo in the Cash register Z report card; if it is long, take the lower half with <B>Take the next part</B>.{" "}
        {OKC_PREFILL_ENABLED ? (
          <>Figures that agree with each other fill the form; a figure that doesn’t stays orange with the reason under it: check the slip and enter it.</>
        ) : (
          <>
            For now the figures read aren’t entered by themselves: each field shows the figure read and <B>Use the photo’s figure</B>. Press it if it matches the slip, otherwise enter
            the figure on the slip.
          </>
        )}{" "}
        When you enter by hand, <B>Daily total</B> is the NET SATIŞ or TOPLAM line, <B>Z no</B> isn’t the receipt number and <B>Credit card</B> is the K.KARTI line.{" "}
        <ModposOnly>
          Under the card, the cash register’s card total is compared with the old till’s; if they differ, a card payment may have been entered as another type.{" "}
        </ModposOnly>
        If the till runs AsilPOS this card isn’t shown: Pavo’s end-of-day slip goes to the <B>End-of-day photo</B> card.
      </>
    ),
  },
  "kasa-cikan": {
    q: "Cash was taken out of the till during the day",
    a: (
      <>
        In the card at the top of <P href="/panel/kasa" />, take a photo of the receipt with <B>Add a receipt</B>: the place, what was bought and the date are read; check them and press{" "}
        <B>Save</B>. No receipt? Use <B>Add without a receipt</B>. Cash given to a supplier’s driver is <B>Handover · payment</B> (write who took it). “Cash out during the day” in the
        evening report is filled from these lines. Tap a line to correct or delete it; after deleting, <B>Undo</B> stays for {seconds(CASH_OUT_UNDO_TOAST_MS)}. A line with a lock is tied to
        an admin’s record; tell an admin if it must change. Changing or deleting a line in a category chosen by an admin also needs approval. If the till already runs AsilPOS, cash out
        is entered there and arrives with the end of day; you only add the receipt with <B>Add a photo of the receipt</B>.
      </>
    ),
  },
  "kasa-cikan-gec": {
    q: "Adding cash out to a closed or earlier day",
    a: (
      <>
        Once the next day’s report is entered, the day is closed: adding, correcting and deleting a line need an admin’s approval (<B>Request an addition</B>, <B>Request a correction</B>,{" "}
        <B>Request deletion</B>). For a day before yesterday, within the last {REQUEST_DAYS} days, use <B>Add to an earlier day</B>: choose the day, then take the photo of the receipt.
        Adding a receipt later to a line without a photo needs no approval: <B>Add a photo of the receipt</B> on the line.
      </>
    ),
  },
  "kasa-duzelt": {
    q: "Correcting the cash report",
    a: (
      <>
        On the same night (before {hour(DAY_TURN_HOUR)}) you correct the report directly with <B>Edit</B>. The next day you can still correct total sales, card and the other Z amounts, the number
        of receipts and the note directly. If opening, cash sales, cash in during the day, cash out during the day, counted cash, handed over or counted by changes, the report isn’t saved;
        what you wrote stays, and you write the reason and press <B>Send for approval</B>. The admin sees it next to the old figures; once approved it becomes the new version. If the
        report is locked (the next day’s report is in), use <B>Suggest a correction</B>; if there is no admin, write it in the next report’s note. Change a waiting correction with{" "}
        <B>Edit the correction</B> or take it back with <B>Withdraw</B>. Ask to delete a wrong report with <B>Request deletion</B>.
      </>
    ),
  },
  "kasa-gec": {
    q: "Entering the report of a forgotten day",
    a: (
      <>
        You enter yesterday’s report today, directly. An earlier day within the last {LATE_REPORT_DAYS} days is a chip in the <B>Days not entered</B> card on <P href="/panel/kasa" />: tap
        the day, add the photo of the Z report, write the Z no and why it is late, and press <B>Send for approval</B>. The report is recorded when an admin approves it. It can’t be sent
        without a photo. An admin enters older days; give them the Z report. If AsilPOS sent that day, no late report is entered: only the <B>End-of-day photo</B> card is shown, add
        Pavo’s end-of-day slip. If AsilPOS didn’t send it, add the photo of the cash register Z report and take the Z no from Till › Past days in AsilPOS.
      </>
    ),
  },
  "kasa-kapali": {
    q: "The café was closed yesterday",
    a: (
      <>
        When yesterday has no report, <P href="/panel/kasa" /> shows “Was the café closed yesterday?” and <B>Café was closed</B> above the form. Once an admin approves, the missing report
        and checklist warnings for yesterday go away. If the panel has any entry for that day (a report, cash out, waste, an opened checklist, karaoke, or sales in AsilPOS if you use it), the
        request can’t be sent: if the café was open, enter the report. The state of the days you reported (waiting, approved, rejected) and the admin’s note are under the cash report,
        in <B>My closed day requests</B> (last 30 days).
      </>
    ),
  },
  "kasa-tara": {
    q: "The scan screen after taking a photo",
    a: (
      <>
        After you take a photo of a Z report or receipt, <B>Scan the document</B> opens first: the paper is found by itself, its edges are drawn in green and a tilted photo is
        straightened. Drag a corner with your finger if it is wrong. If the photo is blurred, has glare, is dark or cut off, one line at the top warns you with <B>Retake</B>; you can still
        press <B>Use</B>. If the receipt doesn’t fit in one photo, take the upper part, then the lower part with <B>Take the next part</B> (at most 3 parts): they are joined into one long
        receipt, or added as separate photos if they can’t be. For the best result, lay the receipt on a dark, flat surface with light from the side and fill the frame.{" "}
        <B>Use without scanning</B> adds the photo as it is.
      </>
    ),
  },
  "kasa-kamera": {
    q: "The camera that opens with Take a photo",
    a: (
      <>
        On a phone, <B>Take a photo</B> opens the panel’s camera; the first time, the browser asks for permission: choose <B>Allow</B>. Keep the paper inside the frame: its edges turn
        green. Hold the phone still; the ring around the shutter fills and the photo is taken by itself, or press the shutter yourself. The line at the bottom tells you what to do (Move a
        little closer…). In the dark, the torch at the top right (if the phone has one) turns the light on. <B>Automatic</B> turns off taking the photo by itself, <B>From gallery</B> lets
        you choose a saved photo. If you don’t give permission, the phone’s own camera opens and everything works the same.
      </>
    ),
  },
  "kasa-foto": {
    q: "A wrong photo was added to the report",
    a: (
      <>
        In a saved report, press <B>Request removal</B> next to the wrong photo, write the reason and send it; the photo leaves the report once an admin approves. If the figures come from
        that photo, or the photo was read differently from the report, the button isn’t shown; tell your admin.
      </>
    ),
  },
  "kasa-fiyatlar": {
    q: "Sale prices on the till",
    a: (
      <>
        <ModposOnly>
          If the till is the old one, a sale price changed in the menu is also changed by hand on the old till. The waiting ones are on <P href="/panel/kasa/fiyatlar" />, with their names
          on the till; Today shows a line too. Tap each product as you change it on the old till: it leaves the list, and the notice has <B>Undo</B>. What you just marked stays above the
          list for {minutes(POS_UNDO_WINDOW_MS)} and can be undone there; after that an admin can undo it. Every mark is saved with your name.{" "}
        </ModposOnly>
        If the till runs AsilPOS this isn’t your task: AsilPOS takes the sale prices of menu products from the website by itself, and an admin changes the others in AsilPOS. If you see a
        wrong sale price on the till, tell your admin.
      </>
    ),
  },
  "bar-siparis": {
    q: "An order came from the app",
    a: (
      <>
        <B>App orders</B> are on <P href="/panel/siparisler" />: where it goes (table, pickup, courier), the customer’s name and the lines. Press <B>Preparing</B> when you start, then{" "}
        <B>Ready</B>, <B>Taken to the table</B> or <B>Given to the courier</B>; when a pickup order is collected, <B>Delivered</B>. One tap is enough, nothing asks you to confirm.
        Cancellations and refunds aren’t made in this panel: tell an admin. The karaoke screen shows the number of open orders in one line.
      </>
    ),
  },
  "masa-cagrisi": {
    q: "A table is calling (Call a waiter)",
    a: (
      <>
        When a guest asks for a waiter, water or napkins from the QR menu on the table, <B>Table calls</B> appears at the top of <P href="/panel/siparisler" /> and rings with its own
        sound (a doorbell). When you go to the table, tap <B>Seen</B>: the call closes on the website too. A call nobody sees goes away by itself after {CALL_OPEN_MS / 60_000} minutes.
      </>
    ),
  },
  tukendi: {
    q: "An item ran out (Sold out)",
    a: (
      <>
        In the <B>Sold-out items</B> card on <P href="/panel/siparisler" />, press <B>Mark as sold out</B>, then search for the item and choose it. It closes at once on laffogato.net, in the
        app and in the QR menu; M and L close together. When it is back, press <B>Put back on sale</B> in the same card. No approval is needed; every tap is saved with your name. At most{" "}
        {STAFF_SOLD_OUT_MAX} items can be sold out at the same time. An item closed by an admin is opened by an admin. If the till runs AsilPOS, the item is sold out there within 15
        minutes at the latest (while the day is open); if it’s urgent, mark it as sold out in AsilPOS too.
      </>
    ),
  },
  "karaoke-sayac": {
    q: "The karaoke room timer",
    a: (
      <>
        The bar screen rings when a booking is made on laffogato.net. There is a short sound when a session starts and a warning shortly before it ends; when time is up the alarm rings until
        you press <B>I told them</B>. Extend with <B>+15</B> / <B>+30 min</B>; if the group leaves early, <B>End early</B>. If the guests of a booking don’t come, press{" "}
        <B>No-show</B> in the first {NO_SHOW_MINUTES} minutes: the room counts as free, admins get a notification, and you can undo it in the same time (after that, until the booking ends, ask an admin or start the quick timer). For a group without a booking, start the quick timer; if the
        website has a booking at that time, the screen asks you. Delete a timer started by mistake with the bin in the first {KARAOKE_DELETE_FREE_MINUTES} minutes; after that press{" "}
        <B>Ask to delete</B> and write the reason, and it is deleted if an admin approves. Sessions you end, reopen or delete are saved in the activity log with your name.
      </>
    ),
  },
  "karaoke-elle": {
    q: "A karaoke booking by phone, and its payment",
    a: (
      <>
        <P href="/panel/karaoke" /> › <B>Add by hand</B>: enter the day, the time, the guest’s name and the number of people; the hours are taken at once on the website, in the app and on the
        till. If you enter an email, the guest gets a confirmation, and a reminder the day before if the booking is more than a day away. The website doesn’t take the payment for a booking
        added by hand: <B>take the fee at the till before the guest goes into the room</B>. On the morning of the booking and 3 hours before it, the people on shift get an email; an unpaid
        booking is in red. The yellow “to be paid at the till” badge in the list means it hasn’t been paid. Delete a line entered by mistake with <B>Remove</B> in the first{" "}
        {KARAOKE_DELETE_FREE_MINUTES} minutes.
      </>
    ),
  },
  "bar-cihaz": {
    q: "The bar screen doesn’t ring, or shows a yellow line",
    a: (
      <>
        On the bar’s device, open the <B>Alerts on this device</B> card on <P href="/panel/siparisler" /> or <P href="/panel/karaoke" />, allow notifications and turn on keeping the
        screen on. If the screen says the order bell is off, press <B>Turn bell on</B>. If a yellow line says data can’t be fetched from the website, new orders, table calls and bookings
        may be missing: tell an admin if it goes on.
      </>
    ),
  },
  "liste-doldur": {
    q: "Opening and closing checklists",
    a: (
      <>
        On <P href="/panel/kontrol" />, tick each item, enter the fridge temperature and take a photo where it is asked for; every tap is saved at once. If a temperature is out of range,
        write what you did in the note; a problem isn’t deleted, tick the new state once it is fixed. No guest or team member should be in the photo. The day changes at {hour(DAY_TURN_HOUR)};
        a checklist already started can be finished until {graceEnd}. A past day can’t be filled in later.
      </>
    ),
  },
  "liste-gecmis": {
    q: "What was missing in yesterday’s checklist?",
    a: (
      <>
        <P href="/panel/kontrol/gecmis" /> shows the last {STAFF_HISTORY_DAYS} days: who filled in which checklist and when, the missing items and the problems. It is read-only; the Today
        screen also tells you about yesterday’s unfinished checklist.
      </>
    ),
  },
  "zayi-gir": {
    q: "How do I enter waste and comps?",
    a: (
      <>
        On <P href="/panel/zayi" />, choose the type: waste (thrown away, spoiled, spilled, made wrong) or comp (for a guest, the team or a tasting). Enter a menu product by quantity (2×
        Latte M) and an ingredient in its counting unit (Milk 1.5 L), then choose the reason. A drink given as an app reward isn’t a comp; don’t enter it here. If the till already runs
        AsilPOS, comped products are marked in AsilPOS; only waste and comped ingredients are entered here. Don’t enter a product again if it was marked as waste in AsilPOS.
      </>
    ),
  },
  "zayi-sil": {
    q: "Deleting a waste entry I made by mistake",
    a: (
      <>
        You can delete your own entries from today and yesterday (until the cash report is entered). For someone else’s entry, or a day whose cash report is in, press <B>Ask to delete</B> on
        the line: write the reason, and it is deleted once an admin approves.
      </>
    ),
  },
  "zayi-gec": {
    q: "Entering waste or a comp for a past day",
    a: (
      <>
        Choose the day with <B>Earlier day</B> on the day bar (last {LATE_WINDOW_DAYS} days). The card becomes a “Late entry request”: write a note for the admin and press{" "}
        <B>Send for approval</B>. Once approved, it is saved with your name. Older days are entered by an admin.
      </>
    ),
  },
  sayim: {
    q: "Month-end stock count",
    a: (
      <>
        On the last day of the month, after closing, enter the quantities on <P href="/panel/sayim" /> in the counting unit (KG, L, pieces, slices). On a phone it also opens from the{" "}
        <B>Stock count</B> tab at the top of the waste screen. For an item that isn’t on the list but should be counted every month, use <B>Add to list</B>; enter the pack price as on the
        receipt if you know it, otherwise leave it empty. You can correct last month’s count until the 10th; after that, tell an admin. If you leave without saving, what you wrote stays on
        this device: open the page again and press <B>Restore</B>.
      </>
    ),
  },
  recete: {
    q: "A recipe is wrong or incomplete",
    a: (
      <>
        Open the product on <P href="/panel/receteler" /> and press <B>Suggest a change</B>: correct the quantity, add an ingredient and press <B>Send for approval</B>. Keep using the old
        recipe until it is approved. You have one waiting suggestion for each product: suggesting again updates it, and you take it back with <B>Withdraw</B> under My suggestions. For a new
        product use <B>Suggest a new product</B>; add the sale price if you know it.
      </>
    ),
  },
  vardiya: {
    q: "Which days do I work this week, and at what time?",
    a: (
      <>
        <P href="/panel/vardiya" /> shows the week’s plan: <B>My week</B> at the top (your hours day by day and the weekly total), the whole team under it. Go to another week with{" "}
        <B>Previous</B> and <B>Next</B>; open the plan with <B>PDF</B> and save it on your phone. Each branch has its own plan: if your account isn’t tied to a branch and all branches are
        selected on the left, choose the branch first. An admin or manager writes the plan; tell them if a day must change.
      </>
    ),
  },
  "onaya-gidenler": {
    q: "What needs an admin’s approval",
    a: (
      <>
        These aren’t saved directly; they are recorded once an admin approves:
        <span className="mt-1 block">
          <ul className="list-disc space-y-0.5 pl-5">
            {STAFF_APPROVAL_KINDS.map((a) => (
              <li key={a.kind}>{APPROVALS[a.kind]}</li>
            ))}
          </ul>
        </span>
        <span className="mt-1 block">
          Until a decision is made you can correct your request or take it back with <B>Withdraw</B>. If it is rejected, the admin’s note is next to it.
        </span>
      </>
    ),
  },
  isteklerim: {
    q: "What happened to my request?",
    a: (
      <>
        <B>My requests</B> in the bell shows the result of your requests and recipe suggestions (approved, rejected, closed); tap one to open its screen. My requests at the bottom of{" "}
        <P href="/panel/kasa" /> shows the cash requests of the last 7 days. If you turned on notifications on your phone, you also get one when a request is approved or rejected; the
        admin’s note isn’t in the notification, you read it in the panel.
      </>
    ),
  },
  bugun: {
    q: "What is on the Today screen?",
    a: (
      <>
        <P href="/panel/bugun" /> opens when you sign in: the cash reports of yesterday and today, the opening and closing checklists, waste, the month-end count and the sale prices on the till.
        The next task stands out, finished ones move to Done. The Today in the café card shows how busy it is and what has sold out.
      </>
    ),
  },
  hatirlaticilarim: {
    q: "Setting a reminder for myself",
    a: (
      <>
        On <P href="/panel/hatirlaticilarim" />, write notes and reminders for yourself (things to order, cleaning, people to call); only you see them. If you set a time, the panel plays a sound
        at that time while it is open; with notifications on, you get a morning summary on your phone.
      </>
    ),
  },
  hesabim: {
    q: "Changing my password, finding Help",
    a: (
      <>
        Tap your name at the bottom of the sidebar: <P href="/panel/hesap" /> changes your password and language and turns on two-step verification (Google Authenticator and others). This page
        is at the bottom of the menu and in the same profile menu as <P href="/panel/yardim/personel" />.
      </>
    ),
  },
};

/** Cevabın altındaki bağlantıların adı, ekranıyla */
export const BAG_EN: Readonly<Record<string, string>> = {
  "/panel/kasa": "Cash report",
  "/panel/kasa/fiyatlar": "Prices on the till",
  "/panel/siparisler": "Orders",
  "/panel/siparisler#tukenenler": "Sold-out items",
  "/panel/kontrol/gecmis": "History",
};

/** Müdürün ek kartı (mudur.tsx › MANAGER_HELP), ekranıyla */
export const MUDUR_EN: Readonly<Record<string, { title: string; body: ReactNode }>> = {
  "/panel/kasa": {
    title: "Cash report: with its figures, corrected without approval",
    body: (
      <>
        You see your branch’s reports with the difference, the carry-over and the expected cash. You correct or delete a past day without approval, enter a locked or earlier day, and mark a day
        without a report as “café was closed”. For cash out you choose from the staff categories; lines such as wages or rent show their amount, but their category is the admin’s.
      </>
    ),
  },
  "/panel/onaylar": {
    title: "Approvals: your branch’s requests",
    body: (
      <>
        You approve or reject the staff’s cash requests (correction, deletion, late report, cash out, photo removal, café was closed) and waste / comp requests. Only your own branch’s requests
        arrive; recipe suggestions and karaoke requests go to the admin.
      </>
    ),
  },
  "/panel/vardiya": {
    title: "Writing the shift plan",
    body: <>You write your branch’s week and open its PDF. The other branch’s plan can’t be opened.</>,
  },
  "/panel/kasa/teslim": {
    title: "Handover log",
    body: <>Your branch’s cash handovers in the month and who received them.</>,
  },
  "/panel/raporlar/iscilik": {
    title: "Labour / revenue",
    body: (
      <>
        Your branch’s weekly and monthly labour ratio, from monthly pay. Pay per person, a part-timer’s daily wage, the labour amount and the daily breakdown aren’t shown; the Today screen also
        has your branch’s day (revenue, cash difference, last week).
      </>
    ),
  },
  "/panel/hesap": {
    title: "Your account",
    body: (
      <>
        A manager account is locked to its branch: you don’t see other branches, payroll, taxes, the accounting link, settings or users. Turn on two-step verification in My account: it is
        optional, but if it is made mandatory you can’t use the panel without it; you are told when someone signs in from a new device. The cash and morning emails don’t go to a manager’s
        address; you see the reports in the panel.
      </>
    ),
  },
};

/** Mağazada ayrı yazılan cevaplar (magaza-kasa.tsx › MAGAZA_CEVABI) */
export const MAGAZA_CEVABI_EN: Readonly<Record<string, ReactNode>> = {
  "kasa-kapali": (
    <>
      When yesterday has no report, <P href="/panel/kasa" /> shows “Was the store closed yesterday?” and <B>Store was closed</B> above the form. Once an admin approves, the missing report and
      checklist warnings for yesterday go away. If the panel has any entry for that day (a report, cash out, an opened checklist, or sales in AsilPOS if you use it), the request can’t be sent:
      if the store was open, enter the report. The state of the days you reported (waiting, approved, rejected) and the admin’s note are under the cash report, in{" "}
      <B>My closed day requests</B> (last 30 days).
    </>
  ),
  isteklerim: (
    <>
      <B>My requests</B> in the bell shows the result of your requests (approved, rejected, closed); tap one to open its screen. My requests at the bottom of <P href="/panel/kasa" /> shows the
      cash requests of the last 7 days. If you turned on notifications on your phone, you also get one when a request is approved or rejected; the admin’s note isn’t in the notification, you
      read it in the panel.
    </>
  ),
};

export const MAGAZA_MUDUR_ISI_EN: Readonly<Record<string, ReactNode>> = {
  "/panel/onaylar": (
    <>
      You approve or reject the staff’s cash requests (correction, deletion, late report, cash out, photo removal, store was closed). Only your own branch’s requests arrive.
    </>
  ),
};
