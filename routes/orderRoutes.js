import express from "express";
import protectAppUser from "../middleware/appAuthMiddleware.js";
import { placeOrder, placeSpotOrder, getUserOrderHistory, getOrderTracking, getOrderById, getActiveOrders, getOrdersBySubscription, cancelOrderByCustomer } from "../controllers/orderController.js";
import { protect, retailerOnly } from "../middleware/authMiddleware.js";
import Order from "../models/Order.js";

const router = express.Router();

router.post("/", protectAppUser, placeOrder);
router.post("/spot-order", protectAppUser, placeSpotOrder);
router.get("/my", protectAppUser, getUserOrderHistory);
router.get("/history", protectAppUser, getUserOrderHistory);
router.get("/active", protectAppUser, getActiveOrders);
router.get("/by-subscription/:id", protectAppUser, getOrdersBySubscription);
router.get("/track/:id", protectAppUser, getOrderTracking);
router.post("/:orderId/cancel", protectAppUser, cancelOrderByCustomer);

// ── Laundry: schedule pickup slot for an existing order ──────────────────────
router.post("/schedule-pickup", protectAppUser, async (req, res) => {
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

// ── Laundry: get pickup status for an order ───────────────────────────────────
router.get("/pickup-status/:id", protectAppUser, async (req, res) => {
    try {
        const order = await Order.findOne({ $or: [{ orderId: req.params.id }, { _id: req.params.id }], user: req.user._id })
            .select("orderId status pickupStatus pickupTime pickupRiderId");
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ── Laundry: retailer updates processing stage (Washing/Drying/Ironing/Packed) ─
router.patch("/update-processing-stage/:id", protect, retailerOnly, async (req, res) => {
    try {
        const { status } = req.body;
        const validStages = ["Received at Shop", "Washing", "Drying", "Ironing", "Packed", "Ready"];
        if (!validStages.includes(status)) {
            return res.status(400).json({ success: false, message: `status must be one of: ${validStages.join(", ")}` });
        }
        const order = await Order.findByIdAndUpdate(
            req.params.id,
            { status },
            { new: true }
        );
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        res.json({ success: true, data: order });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ── Laundry: processing board for retailer (orders by date) ──────────────────
router.get("/processing-board", protect, retailerOnly, async (req, res) => {
    try {
        const { date } = req.query;
        const retailerId = req.user._id;
        const filter = { retailer: retailerId };

        if (date) {
            const start = new Date(date);
            const end = new Date(start);
            end.setDate(end.getDate() + 1);
            filter.createdAt = { $gte: start, $lt: end };
        }

        const orders = await Order.find(filter)
            .populate("user", "fullName phoneNumber")
            .sort({ createdAt: -1 })
            .lean();

        const active = orders.filter(o => !["Cancelled", "Completed", "Delivered"].includes(o.status));
        const paused = orders.filter(o => ["Paused", "Vacation"].includes(o.status));

        res.json({ success: true, data: { active, paused } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get("/:id", protectAppUser, getOrderById);

export default router;
