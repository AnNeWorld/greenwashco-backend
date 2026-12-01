import express from "express";
import PriceList from "../models/PriceList.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// GET /api/price-list/retailer/:id — public price list for a retailer (active only)
router.get("/retailer/:id", async (req, res) => {
    try {
        const prices = await PriceList.find({ retailerId: req.params.id, isActive: true });
        res.json({ success: true, data: prices });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// GET /api/price-list/mine — the logged-in retailer's own list, including inactive, for management UI
router.get("/mine", protect, async (req, res) => {
    try {
        const prices = await PriceList.find({ retailerId: req.user._id }).sort({ garmentType: 1, serviceType: 1 });
        res.json({ success: true, data: prices });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /api/price-list/add-garment — retailer adds a new garment price entry
router.post("/add-garment", protect, async (req, res) => {
    try {
        const entry = new PriceList({ ...req.body, retailerId: req.user._id });
        await entry.save();
        res.status(201).json({ success: true, data: entry });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// PUT /api/price-list/update — upsert a price entry (matched by garmentType + serviceType)
router.put("/update", protect, async (req, res) => {
    try {
        const { garmentType, serviceType, pricePerPiece, expressPrice } = req.body;
        const entry = await PriceList.findOneAndUpdate(
            { retailerId: req.user._id, garmentType, serviceType },
            { pricePerPiece, expressPrice, isActive: true },
            { new: true, upsert: true, runValidators: true }
        );
        res.json({ success: true, data: entry });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// GET /api/price-list/mine — retailer fetches their own price list
router.get("/mine", protect, async (req, res) => {
    try {
        const prices = await PriceList.find({ retailerId: req.user._id });
        res.json({ success: true, data: prices });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// PATCH /api/price-list/:id — edit a specific entry by id (also used to toggle isActive)
router.patch("/:id", protect, async (req, res) => {
    try {
        const { garmentType, serviceType, pricePerPiece, expressPrice, isActive } = req.body;
        const update = {};
        if (garmentType !== undefined) update.garmentType = garmentType;
        if (serviceType !== undefined) update.serviceType = serviceType;
        if (pricePerPiece !== undefined) update.pricePerPiece = pricePerPiece;
        if (expressPrice !== undefined) update.expressPrice = expressPrice;
        if (isActive !== undefined) update.isActive = isActive;

        const entry = await PriceList.findOneAndUpdate(
            { _id: req.params.id, retailerId: req.user._id },
            update,
            { new: true, runValidators: true }
        );
        if (!entry) return res.status(404).json({ success: false, message: "Price entry not found" });
        res.json({ success: true, data: entry });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// DELETE /api/price-list/:id — remove a specific entry
router.delete("/:id", protect, async (req, res) => {
    try {
        const entry = await PriceList.findOneAndDelete({ _id: req.params.id, retailerId: req.user._id });
        if (!entry) return res.status(404).json({ success: false, message: "Price entry not found" });
        res.json({ success: true, message: "Price entry deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

export default router;
