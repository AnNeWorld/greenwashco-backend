import express from "express";
import GarmentItem from "../models/GarmentItem.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// GET /api/garments — list all garments (admin use, filterable by status/search)
router.get("/", protect, async (req, res) => {
    try {
        const { status, search = "", page = 1, limit = 50 } = req.query;
        const filter = {};
        if (status && status !== "All") filter.status = status;
        if (search) filter.$or = [
            { garmentType: { $regex: search, $options: "i" } },
            { tagNumber:   { $regex: search, $options: "i" } },
        ];
        const garments = await GarmentItem.find(filter)
            .populate("orderId", "_id")
            .populate("retailerId", "businessDetails.businessName")
            .sort({ createdAt: -1 })
            .skip((Number(page) - 1) * Number(limit))
            .limit(Number(limit));
        res.json({ success: true, data: garments });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// GET /api/garments/order/:orderId — all garments for an order
router.get("/order/:orderId", async (req, res) => {
    try {
        const garments = await GarmentItem.find({ orderId: req.params.orderId });
        res.json({ success: true, data: garments });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /api/garments/bulk-tag — retailer tags multiple garments on receipt
router.post("/bulk-tag", protect, async (req, res) => {
    try {
        const { orderId, garments } = req.body;
        if (!orderId || !Array.isArray(garments) || garments.length === 0) {
            return res.status(400).json({ success: false, message: "orderId and garments array are required" });
        }
        const docs = garments.map(g => ({ ...g, orderId, retailerId: req.user._id }));
        const created = await GarmentItem.insertMany(docs);
        res.status(201).json({ success: true, data: created });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// PATCH /api/garments/update-status/:id — update individual garment processing stage
router.patch("/update-status/:id", protect, async (req, res) => {
    try {
        const { status } = req.body;
        const garment = await GarmentItem.findByIdAndUpdate(
            req.params.id,
            { status },
            { new: true, runValidators: true }
        );
        if (!garment) return res.status(404).json({ success: false, message: "Garment not found" });
        res.json({ success: true, data: garment });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

export default router;
