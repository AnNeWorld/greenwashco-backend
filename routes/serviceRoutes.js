import express from "express";
import Service from "../models/Service.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// GET /api/services — public list (filter by retailer optional)
router.get("/", async (req, res) => {
    try {
        const filter = { status: "Published" };
        if (req.query.retailer) filter.retailer = req.query.retailer;
        if (req.query.serviceType) filter.serviceType = req.query.serviceType;
        const services = await Service.find(filter).populate("retailer", "name businessDetails");
        res.json({ success: true, data: services });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// GET /api/services/:id
router.get("/:id", async (req, res) => {
    try {
        const service = await Service.findById(req.params.id).populate("retailer", "name businessDetails");
        if (!service) return res.status(404).json({ success: false, message: "Service not found" });
        res.json({ success: true, data: service });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /api/services — retailer creates a service
router.post("/", protect, async (req, res) => {
    try {
        const service = new Service({ ...req.body, retailer: req.user._id });
        await service.save();
        res.status(201).json({ success: true, data: service });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// PUT /api/services/:id
router.put("/:id", protect, async (req, res) => {
    try {
        const service = await Service.findOneAndUpdate(
            { _id: req.params.id, retailer: req.user._id },
            req.body,
            { new: true, runValidators: true }
        );
        if (!service) return res.status(404).json({ success: false, message: "Service not found" });
        res.json({ success: true, data: service });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

// DELETE /api/services/:id
router.delete("/:id", protect, async (req, res) => {
    try {
        await Service.findOneAndDelete({ _id: req.params.id, retailer: req.user._id });
        res.json({ success: true, message: "Service deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

export default router;
