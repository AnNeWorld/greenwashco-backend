import Notification from "../models/Notification.js";
import { emitNotification } from "./socketService.js";
import { sendWelcomeEmail } from "./emailService.js";

/**
 * Creates a notification in the DB and emits it via socket.
 * @param {string} recipientId - The User ID of the recipient.
 * @param {object} data - { title, message, type, referenceId }
 */
export const createNotification = async (recipientId, { title, message, type, referenceId, onModel = "User" }) => {
    try {
        const notification = await Notification.create({
            recipient: recipientId,
            title,
            message,
            type,
            referenceId,
            onModel
        });

        // Emit via socket
        await emitNotification(recipientId, notification.toObject());

        // ─── PUSH NOTIFICATION (all of the recipient's devices) ──────────
        try {
            const User = (await import("../models/User.js")).default;
            const AppUser = (await import("../models/AppUser.js")).default;
            const { tokensOf } = await import("./tokenService.js");

            // Try to find recipient in both User and AppUser collections
            let user = await User.findById(recipientId).select("fcmToken fcmTokens");
            if (!user) user = await AppUser.findById(recipientId).select("fcmToken fcmTokens");

            const tokens = tokensOf(user);
            if (tokens.length > 0) {
                // Pass extra data for navigation in Flutter App
                const payloadData = {
                    type: String(type || "NOTIFICATION"),
                    id: String(referenceId || ""),
                    onModel: String(onModel || "AppUser")
                };
                console.log(`[Push] Delivering to ${recipientId} on ${tokens.length} device(s)`);
                await Promise.all(tokens.map(t => sendPushNotification(t, title, message, payloadData)));
            } else {
                console.log(`[Push] User ${recipientId} has no FCM token.`);
            }
        } catch (pushErr) {
            console.error("[Push] Delivery process error:", pushErr.message);
        }

        return notification;
    } catch (error) {
        console.error("Failed to create notification:", error.message);
    }
};

/**
 * Sends a push notification via FCM with high priority and data payload.
 */
export const sendPushNotification = async (fcmToken, title, body, data = {}) => {
    try {
        if (!fcmToken) {
            console.log("No FCM token provided");
            return { success: false };
        }

        const admin = (await import("../config/firebase.js")).default;

        const message = {
            token: fcmToken,
            notification: {
                title,
                body,
            },
            data: data, // Custom data for navigation/handling
            android: {
                priority: "high",
                notification: {
                    channelId: "difwa_high_importance",
                    sound: "default",
                },
            },
            apns: {
                payload: {
                    aps: {
                        contentAvailable: true,
                        sound: "default",
                    },
                },
            },
        };

        const response = await admin.messaging().send(message);

        console.log(`✅ Push notification sent | Title: ${title} | Response: ${response}`);
        return { success: true };
    } catch (error) {
        console.error("❌ Push notification failed:", error.message);

        // Prune dead tokens so we stop trying to reach uninstalled/expired devices.
        const code = error?.errorInfo?.code || error?.code;
        if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token" ||
            code === "messaging/invalid-argument"
        ) {
            try {
                const { removeToken } = await import("./tokenService.js");
                await removeToken(fcmToken);
                console.log("🧹 Cleared stale FCM token");
            } catch (cleanupErr) {
                console.error("Failed to clear stale FCM token:", cleanupErr.message);
            }
        }
        return { success: false };
    }
};

// Send to ALL users
export const sendPushNotificationToAll = async (title, body) => {
    try {
        const AppUser = (await import("../models/AppUser.js")).default;
        const admin = (await import("../config/firebase.js")).default;

        const { tokensOf } = await import("./tokenService.js");
        const users = await AppUser.find({ $or: [{ fcmToken: { $ne: null } }, { fcmTokens: { $exists: true, $ne: [] } }] })
            .select("fcmToken fcmTokens");

        const tokens = [...new Set(users.flatMap(u => tokensOf(u)))];
        if (tokens.length === 0) {
            console.log("No users with FCM tokens");
            return;
        }

        const response = await admin.messaging().sendEachForMulticast({
            notification: { title, body },
            tokens,
            android: {
                priority: "high",
                notification: {
                    channelId: "difwa_high_importance",
                    sound: "default",
                },
            },
        });

        console.log(`✅ Sent: ${response.successCount} | ❌ Failed: ${response.failureCount}`);
        return response;
    } catch (error) {
        console.error("❌ Broadcast failed:", error.message);
    }
};

/**
 * Broadcasts a notification to all Admin users.
 */
export const notifyAdmins = async ({ title, message, type, referenceId }) => {
    try {
        const User = (await import("../models/User.js")).default;
        const admins = await User.find({ role: "admin" }).select("_id");

        if (admins.length > 0) {
            await Promise.all(admins.map(admin => 
                createNotification(admin._id.toString(), { title, message, type, referenceId })
            ));
            console.log(`📡 Broadcast to ${admins.length} Admins completed`);
        }
    } catch (error) {
        console.error("Failed to notify admins:", error.message);
    }
};

/**
 * Sends an email receipt/notification.
 */
export const sendEmailReceipt = async (email, { orderId, html }) => {
    console.log(`[Email Receipt] To: ${email} | Order: ${orderId}`);
    // Logic for receipts - can reuse transporter from emailService if needed
    return { success: true };
};
