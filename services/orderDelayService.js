import Order from "../models/Order.js";
import { minutesUntilSlotEnd } from "./deliverySlotService.js";
import { notifyAdmins } from "./notificationService.js";
import { sendOrderDelayEmail } from "./emailService.js";

// Statuses that mean the order still needs to be delivered
const OPEN_STATUSES = ["Pending", "Accepted", "Processing", "Preparing", "Shipped", "Out for Delivery", "Rider Assigned", "Rider Accepted", "Reassigned"];

// Alert when the slot is within this many minutes of ending (and still open)
const WARN_WINDOW_MIN = 5;

/**
 * Find today's still-undelivered orders whose delivery slot is about to lapse
 * (≤5 min before slot end, or already past) and alert admins once per order
 * (email to difwaservices@gmail.com + in-panel notification). De-duped via
 * `delayAlertSentAt`. Intended to be run frequently (e.g. node-cron every 1–2 min).
 */
export const checkDelayedOrders = async () => {
    const stats = { scanned: 0, alerted: 0 };
    try {
        // Only today's open orders that have a slot and haven't been alerted yet
        const start = new Date();
        start.setHours(0, 0, 0, 0);

        const orders = await Order.find({
            status: { $in: OPEN_STATUSES },
            deliverySlot: { $nin: [null, "", "Standard"] },
            delayAlertSentAt: null,
            createdAt: { $gte: start }
        })
            .populate("items.retailer", "businessDetails name email phone")
            .populate("user", "fullName phoneNumber");

        for (const order of orders) {
            stats.scanned++;
            const mins = minutesUntilSlotEnd(order.deliverySlot); // delivery is today
            if (mins == null) continue;

            // Alert once it's within the warning window OR already overdue
            if (mins <= WARN_WINDOW_MIN) {
                const retailer = order.items?.[0]?.retailer;
                const vendorName = retailer?.businessDetails?.businessName || retailer?.name || "Unknown vendor";
                const shortId = order.orderId.slice(-6).toUpperCase();
                const overdue = mins < 0;
                const when = overdue ? `${Math.abs(mins)} min OVERDUE` : `${mins} min left`;

                // In-panel notification to all admins
                notifyAdmins({
                    title: overdue ? "🚨 Order Overdue" : "⚠️ Delivery Running Late",
                    message: `Order #${shortId} (slot ${order.deliverySlot}, ${when}) from ${vendorName} is not delivered yet.`,
                    type: "Order",
                    referenceId: order._id.toString()
                });

                // Email to admin inbox
                sendOrderDelayEmail({
                    orderId: order.orderId,
                    slot: order.deliverySlot,
                    minutesLeft: mins,
                    vendorName,
                    vendorPhone: retailer?.phone || retailer?.businessDetails?.phone,
                    customerName: order.user?.fullName,
                    customerPhone: order.user?.phoneNumber,
                    amount: order.totalAmount
                }).catch(err => console.error("Delay email failed:", err.message));

                order.delayAlertSentAt = new Date();
                await order.save();
                stats.alerted++;
            }
        }
    } catch (error) {
        console.error("checkDelayedOrders error:", error.message);
    }
    return stats;
};
