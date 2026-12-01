import cron from "node-cron";
import { generateDailyOrders } from "./services/subscriptionService.js";
import { checkDelayedOrders } from "./services/orderDelayService.js";

// Schedule to run at 12:01 AM every day
// Seconds Minutes Hours DayOfMonth Month DayOfWeek
export const initCronJobs = () => {
    if (process.env.ENABLE_LOCAL_CRON !== "true") {
        console.log("Local Cron Jobs Disabled (ENABLE_LOCAL_CRON is not true) ⏩");
        return;
    }

    cron.schedule("1 0 * * *", async () => {
        console.log("Running Daily Subscription Order Generation... 🕒");
        try {
            const stats = await generateDailyOrders();
            console.log(`Daily Generation Complete: Created ${stats.created}, Skipped ${stats.skipped}, Failed ${stats.failed}`);
        } catch (error) {
            console.error("Cron Job Failed: Critical Error during Daily Generation:", error);
        }
    });

    // Every 2 minutes: alert admins about orders about to miss / past their slot
    cron.schedule("*/2 * * * *", async () => {
        try {
            const stats = await checkDelayedOrders();
            if (stats.alerted > 0) console.log(`Delay check: alerted ${stats.alerted}/${stats.scanned} order(s) ⏰`);
        } catch (error) {
            console.error("Delay check cron failed:", error.message);
        }
    });

    console.log("Subscription + Delay Cron Jobs Initialized ✅");
};
