import mongoose from "mongoose";
import GarmentBag from "../models/GarmentBag.js";
import AppUser from "../models/AppUser.js";
import User from "../models/User.js";

// ── Retailer endpoints ────────────────────────────────────────────────────────

/**
 * GET /retailer/garment-bags
 * Returns per-customer bag balances for the authenticated retailer.
 */
export const getBagTrackerStats = async (req, res) => {
    try {
        const retailerId = req.user.id;
        const search = (req.query.search || "").trim().toLowerCase();

        const [bags, retailer] = await Promise.all([
            GarmentBag.find({ retailerId })
                .populate("customerId", "fullName phoneNumber profilePhoto")
                .sort({ bagsOutstanding: -1, updatedAt: -1 }),
            User.findById(retailerId).select("processingCapacityKgPerDay"),
        ]);

        const filtered = search
            ? bags.filter(b => {
                const name  = (b.customerId?.fullName    || "").toLowerCase();
                const phone = (b.customerId?.phoneNumber || "").toLowerCase();
                return name.includes(search) || phone.includes(search);
            })
            : bags;

        const totalIssued      = bags.reduce((s, b) => s + (b.bagsIssued      || 0), 0);
        const totalReturned    = bags.reduce((s, b) => s + (b.bagsReturned    || 0), 0);
        const totalOutstanding = bags.reduce((s, b) => s + (b.bagsOutstanding || 0), 0);
        const activeClients    = bags.filter(b => (b.bagsOutstanding || 0) > 0).length;

        res.status(200).json({
            success: true,
            data: {
                bags: filtered,
                summary: {
                    totalIssued,
                    totalReturned,
                    totalOutstanding,
                    activeClients,
                    totalCustomers: bags.length,
                },
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * GET /retailer/garment-bags/customer/:customerId
 * Returns the bag balance for one customer.
 */
export const getCustomerBagHistory = async (req, res) => {
    try {
        const retailerId = req.user.id;
        const { customerId } = req.params;

        const [bag, customer] = await Promise.all([
            GarmentBag.findOne({ retailerId, customerId }),
            AppUser.findById(customerId).select("fullName phoneNumber profilePhoto"),
        ]);

        res.status(200).json({
            success: true,
            data: {
                customer,
                bag: bag ?? { customerId, bagsIssued: 0, bagsReturned: 0, bagsOutstanding: 0, depositPaid: 0 },
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * PUT /retailer/garment-bags/:customerId
 * Body: { bagsIssued, bagsReturned, depositPaid }
 * Update or create a bag record for a customer.
 */
export const updateCustomerBags = async (req, res) => {
    try {
        const retailerId = req.user.id;
        const { customerId } = req.params;
        const { bagsIssued, bagsReturned, depositPaid } = req.body;

        const customer = await AppUser.findById(customerId).select("fullName");
        if (!customer) {
            return res.status(404).json({ success: false, message: "Customer not found." });
        }

        const issued   = parseInt(bagsIssued   ?? 0);
        const returned = parseInt(bagsReturned ?? 0);
        const outstanding = Math.max(0, issued - returned);

        const bag = await GarmentBag.findOneAndUpdate(
            { retailerId, customerId },
            { bagsIssued: issued, bagsReturned: returned, bagsOutstanding: outstanding, depositPaid: depositPaid ?? 0 },
            { upsert: true, new: true }
        );

        res.status(200).json({ success: true, data: bag });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ── Admin endpoints ───────────────────────────────────────────────────────────

/**
 * GET /admin/garment-bags
 * Platform-wide view: all bag balances across all retailers.
 */
export const getAdminBagTrackerStats = async (req, res) => {
    try {
        const search     = (req.query.search     || "").trim().toLowerCase();
        const retailerId = (req.query.retailerId  || "").trim();
        const page       = Math.max(1, parseInt(req.query.page  || "1"));
        const limit      = Math.min(100, parseInt(req.query.limit || "30"));
        const skip       = (page - 1) * limit;

        const filter = {};
        if (retailerId && mongoose.isValidObjectId(retailerId)) {
            filter.retailerId = retailerId;
        }

        const all = await GarmentBag.find(filter)
            .populate("customerId",  "fullName phoneNumber profilePhoto")
            .populate("retailerId",  "businessDetails.businessName fullName")
            .sort({ bagsOutstanding: -1, updatedAt: -1 });

        const filtered = search
            ? all.filter(b => {
                const name  = (b.customerId?.fullName    || "").toLowerCase();
                const phone = (b.customerId?.phoneNumber || "").toLowerCase();
                return name.includes(search) || phone.includes(search);
            })
            : all;

        const totalIssued      = all.reduce((s, b) => s + (b.bagsIssued      || 0), 0);
        const totalReturned    = all.reduce((s, b) => s + (b.bagsReturned    || 0), 0);
        const totalOutstanding = all.reduce((s, b) => s + (b.bagsOutstanding || 0), 0);

        res.status(200).json({
            success: true,
            data: {
                bags: filtered.slice(skip, skip + limit),
                summary: { totalIssued, totalReturned, totalOutstanding, totalCustomers: all.length },
                pagination: { total: filtered.length, page, pages: Math.ceil(filtered.length / limit), limit },
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
