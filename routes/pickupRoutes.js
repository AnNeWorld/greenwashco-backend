import express from "express";
import Order from "../models/Order.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";

const router = express.Router();

// GET /api/pickup/slots — available pickup time slots for a date
router.get("/slots", protectAppUser, async (req, res) => {
    try {
        const { date } = req.query;
        // TODO: integrate with retailer capacity to return actual available slots
        const slots = [
            "08:00 - 10:00", "10:00 - 12:00",
            "12:00 - 14:00", "14:00 - 16:00",
            "16:00 - 18:00", "18:00 - 20:00"
        ];
        res.json({ success: true, data: { date, slots } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /api/pickup/book — customer books a pickup slot for an existing order
router.post("/book", protectAppUser, async (req, res) => {
    try {
        const { orderId, pickupTime } = req.body;
        if (!orderId || !pickupTime) {
            return res.status(400).json({ success: false, message: "orderId and pickupTime are required" });
        }
        const order = await Order.findOneAndUpdate(
            { orderId, user: req.user._id },
            { pickupTime: new Date(pickupTime), status: "Pickup Scheduled" },
            { new: true }
        );
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// PATCH /api/pickup/confirm/:orderId — pickup rider confirms clothes collected
router.patch("/confirm/:orderId", async (req, res) => {
    try {
        const order = await Order.findOneAndUpdate(
            { orderId: req.params.orderId },
            { "pickupStatus": "Picked Up", status: "Picked Up" },
            { new: true }
        );
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// PATCH /api/pickup/cancel/:orderId — cancel a scheduled pickup
router.patch("/cancel/:orderId", protectAppUser, async (req, res) => {
    try {
        const order = await Order.findOneAndUpdate(
            { orderId: req.params.orderId, user: req.user._id, status: "Pickup Scheduled" },
            { status: "Cancelled", pickupStatus: "Pending", pickupTime: null },
            { new: true }
        );
        if (!order) return res.status(404).json({ success: false, message: "Order not found or cannot be cancelled" });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

export default router;
