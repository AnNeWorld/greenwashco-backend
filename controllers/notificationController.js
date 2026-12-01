import Notification from "../models/Notification.js";
import { attachToken } from "../services/tokenService.js";

/**
 * Save/refresh the caller's FCM device token (multi-device).
 * Works for any authenticated principal (retailer/rider/admin via `protect`,
 * or customer via `protectAppUser`) — both middlewares set req.userId.
 * The app should call this on login AND whenever Firebase rotates the token.
 */
export const registerFcmToken = async (req, res) => {
    try {
        const fcmToken = req.body.fcmToken || req.body.token;
        if (!fcmToken) {
            return res.status(400).json({ success: false, message: "fcmToken is required" });
        }

        const id = req.userId || req.user?._id || req.user?.id;
        if (!id) return res.status(401).json({ success: false, message: "Not authorized" });

        await attachToken(id, fcmToken);

        res.status(200).json({ success: true, message: "Device token registered" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getNotifications = async (req, res) => {
    try {
        const notifications = await Notification.find({ recipient: req.user._id })
            .sort({ createdAt: -1 })
            .limit(50);

        res.status(200).json({ success: true, data: notifications });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const markAsRead = async (req, res) => {
    try {
        const { id } = req.params;
        // Scope to the caller so one vendor/rider can't mark another's notification read.
        const notification = await Notification.findOneAndUpdate(
            { _id: id, recipient: req.user._id },
            { isRead: true },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ success: false, message: "Notification not found" });
        }

        res.status(200).json({ success: true, message: "Notification marked as read", data: notification });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const markAllAsRead = async (req, res) => {
    try {
        // Only the calling user's own unread notifications are affected.
        const result = await Notification.updateMany(
            { recipient: req.user._id, isRead: false },
            { isRead: true }
        );

        res.status(200).json({
            success: true,
            message: "All notifications marked as read",
            modifiedCount: result.modifiedCount,
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
