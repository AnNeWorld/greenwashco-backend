import Service from "../models/Service.js";
import { emitProductUpdate } from "../services/socketService.js";

// GET /retailer/services — all services for the logged-in retailer
export const getRetailerServices = async (req, res) => {
    try {
        const services = await Service.find({ retailer: req.user._id })
            .populate("category", "name")
            .sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: services });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// GET /retailer/services/:id
export const getServiceById = async (req, res) => {
    try {
        const service = await Service.findOne({ _id: req.params.id, retailer: req.user._id })
            .populate("category", "name");
        if (!service) {
            return res.status(404).json({ success: false, message: "Service not found" });
        }
        res.status(200).json({ success: true, data: service });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// POST /retailer/services
export const createService = async (req, res) => {
    try {
        const service = await Service.create({ ...req.body, retailer: req.user._id });
        emitProductUpdate("created", service, req.user._id);
        res.status(201).json({ success: true, data: service });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// PUT /retailer/services/:id
export const updateService = async (req, res) => {
    try {
        const service = await Service.findOneAndUpdate(
            { _id: req.params.id, retailer: req.user._id },
            req.body,
            { new: true, runValidators: true }
        );
        if (!service) {
            return res.status(404).json({ success: false, message: "Service not found" });
        }
        emitProductUpdate("updated", service, req.user._id);
        res.status(200).json({ success: true, data: service });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// DELETE /retailer/services/:id
export const deleteService = async (req, res) => {
    try {
        const service = await Service.findOneAndDelete({ _id: req.params.id, retailer: req.user._id });
        if (!service) {
            return res.status(404).json({ success: false, message: "Service not found" });
        }
        emitProductUpdate("deleted", service, req.user._id);
        res.status(200).json({ success: true, message: "Service deleted" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// GET /api/services — public listing (all active services, optionally by retailer)
export const getPublicServices = async (req, res) => {
    try {
        const filter = { status: "Published" };
        if (req.query.retailer) filter.retailer = req.query.retailer;
        if (req.query.serviceType) filter.serviceType = req.query.serviceType;

        const services = await Service.find(filter)
            .populate("retailer", "businessDetails fullName")
            .populate("category", "name")
            .sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: services });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
