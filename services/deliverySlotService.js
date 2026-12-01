/**
 * Delivery-slot time helpers (server-side source of truth).
 *
 * Retailers define slots as free-text strings like "9-10 AM", "11 AM-12 PM",
 * "5-6 PM". For a delivery scheduled *today*, a slot stops being selectable once
 * its START time has passed (e.g. at 11:38 the "11 AM-12 PM" slot is gone).
 *
 * All comparisons are done in IST (Asia/Kolkata) so they match the business
 * timezone regardless of where the server runs (e.g. Railway in UTC).
 *
 * This mirrors difwa-frontend/lib/deliverySlots.ts — keep the two in sync.
 */

/** "Now" as a Date whose local getters (getHours/getDate/…) represent IST. */
const nowInIST = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));

/** Today's date in IST as "YYYY-MM-DD". */
export const todayISTDateString = () => {
    const d = nowInIST();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mm}-${dd}`;
};

/**
 * Parse a slot's START time into minutes-from-midnight (0–1439).
 * Returns null if unparseable (callers then "fail open" — never block it).
 *
 *   "9-10 AM"      -> 540   (AM inferred from end)
 *   "11 AM-12 PM"  -> 660
 *   "5-6 PM"       -> 1020  (PM inferred from end)
 */
export const parseSlotStartMinutes = (slot) => {
    if (!slot || typeof slot !== "string") return null;
    const parts = slot.split(/-|–|—|to/i).map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return null;

    const left = parts[0];
    const right = parts[1] || "";

    const meridiem = (str) => {
        const m = str.match(/(am|pm)/i);
        return m ? m[1].toUpperCase() : null;
    };
    const timeOf = (str) => {
        const m = str.match(/(\d{1,2})(?::(\d{2}))?/);
        if (!m) return null;
        return { h: parseInt(m[1], 10), m: m[2] ? parseInt(m[2], 10) : 0 };
    };

    const lt = timeOf(left);
    if (!lt) return null;

    let mer = meridiem(left);
    if (!mer) {
        const rMer = meridiem(right);
        const rt = timeOf(right);
        if (rMer && rt) {
            mer = lt.h <= rt.h ? rMer : rMer === "AM" ? "PM" : "AM";
        } else {
            mer = rMer;
        }
    }

    let h = lt.h;
    if (mer === "PM" && h !== 12) h += 12;
    if (mer === "AM" && h === 12) h = 0;

    return h * 60 + lt.m;
};

/**
 * Parse a slot's END time into minutes-from-midnight (0–1439). Returns null if
 * unparseable. The end side usually carries the meridiem ("9-10 AM" -> 10 AM,
 * "11 AM-12 PM" -> 12 PM, "5-6 PM" -> 6 PM); falls back to the start's meridiem.
 */
export const parseSlotEndMinutes = (slot) => {
    if (!slot || typeof slot !== "string") return null;
    const parts = slot.split(/-|–|—|to/i).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return null;

    const left = parts[0];
    const right = parts[1];

    const meridiem = (str) => {
        const m = str.match(/(am|pm)/i);
        return m ? m[1].toUpperCase() : null;
    };
    const timeOf = (str) => {
        const m = str.match(/(\d{1,2})(?::(\d{2}))?/);
        if (!m) return null;
        return { h: parseInt(m[1], 10), m: m[2] ? parseInt(m[2], 10) : 0 };
    };

    const rt = timeOf(right);
    if (!rt) return null;
    const mer = meridiem(right) || meridiem(left);

    let h = rt.h;
    if (mer === "PM" && h !== 12) h += 12;
    if (mer === "AM" && h === 12) h = 0;

    return h * 60 + rt.m;
};

/**
 * Minutes from now (IST) until the slot END on `deliveryDate` ("YYYY-MM-DD",
 * default today). Negative when the slot has already ended. Returns null if the
 * slot/date can't be parsed. Used to alert admins shortly before a slot lapses.
 */
export const minutesUntilSlotEnd = (slot, deliveryDate) => {
    const end = parseSlotEndMinutes(slot);
    if (end == null) return null;

    const today = todayISTDateString();
    const date = deliveryDate ? String(deliveryDate).slice(0, 10) : today;

    const now = nowInIST();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    if (date < today) return end - nowMinutes - 24 * 60; // ended yesterday or earlier
    if (date > today) return end - nowMinutes + 24 * 60; // future day
    return end - nowMinutes;
};

/** Whether a slot's start time has passed for a delivery happening TODAY (IST). */
export const isSlotPassedToday = (slot) => {
    const start = parseSlotStartMinutes(slot);
    if (start == null) return false;
    const now = nowInIST();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    return nowMinutes >= start;
};

/**
 * Whether a slot is selectable for a delivery on `deliveryDate` ("YYYY-MM-DD").
 * Future dates keep all slots open; today's past slots are blocked.
 * `deliveryDate` omitted => today.
 */
export const isSlotSelectable = (slot, deliveryDate) => {
    const today = todayISTDateString();
    const date = deliveryDate ? String(deliveryDate).slice(0, 10) : today;
    if (date > today) return true;
    if (date < today) return false;
    return !isSlotPassedToday(slot);
};

/**
 * Map a list of slot strings to availability objects for clients to render
 * directly (greyed-out chips) without doing any clock math themselves.
 * Returns: [{ slot, available }]
 */
export const getSlotsAvailability = (slots = [], deliveryDate) =>
    (slots || []).map((slot) => ({ slot, available: isSlotSelectable(slot, deliveryDate) }));

/**
 * Throws an Error("...") if a chosen slot can't be booked for the delivery date.
 * No-op for empty/"Standard" slots. Use inside try/catch in controllers.
 */
export const assertSlotBookable = (slot, deliveryDate) => {
    if (!slot || slot === "Standard") return;
    if (!isSlotSelectable(slot, deliveryDate)) {
        throw new Error(`The "${slot}" delivery slot is no longer available. Please choose a later slot.`);
    }
};
