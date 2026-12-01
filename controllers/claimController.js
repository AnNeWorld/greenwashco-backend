import DamageClaim from "../models/DamageClaim.js";
import Order from "../models/Order.js";
import Wallet from "../models/Wallet.js";
import AppSetting from "../models/AppSetting.js";
import AuditLog from "../models/AuditLog.js";
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import { adjustCoins, getCoinsBalance } from "../services/walletCoinsService.js";
import { createNotification, notifyAdmins } from "../services/notificationService.js";
import mongoose from "mongoose";

// USER: Create a new Claim
export const createClaim = async (req, res) => {
    try {
        const { orderId, items, description, images } = req.body;

        if (!orderId || !items || !items.length || !description) {
            return res.status(400).json({ success: false, message: "Order ID, items, and description are required" });
        }

        if (images && images.length > 5) {
            return res.status(400).json({ success: false, message: "Maximum 5 images allowed" });
        }

        let order;
        if (mongoose.Types.ObjectId.isValid(orderId)) {
            order = await Order.findById(orderId).populate("items.serviceId");
        }
        if (!order) {
            order = await Order.findOne({ orderId }).populate("items.serviceId");
        }
        
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        if (order.user.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized. You can only raise claims for your own orders." });
        }

        if (order.status !== "Delivered" && order.status !== "Completed") {
            return res.status(400).json({ success: false, message: "Claims can only be raised for delivered orders." });
        }

        const deliveredTime = order.deliveredAt || order.updatedAt;
        const timeDiff = Date.now() - new Date(deliveredTime).getTime();
        const oneDayMs = 24 * 60 * 60 * 1000;
        if (timeDiff > oneDayMs) {
            return res.status(400).json({ success: false, message: "Claim window expired. Claims must be raised within 24 hours of delivery." });
        }

        // Check which items have already been claimed
        const existingClaims = await DamageClaim.find({
            order: order._id,
            status: { $in: ["Pending", "Under Review", "Approved"] }
        });

        const claimedItemIds = existingClaims.flatMap(claim => 
            claim.items.map(i => i.itemId.toString())
        );

        for (const selected of items) {
            if (claimedItemIds.includes(selected.itemId.toString())) {
                return res.status(400).json({ success: false, message: `A claim has already been submitted or approved for this garment item.` });
            }
        }

        // Map selected items from the order
        const mappedItems = [];
        for (const selected of items) {
            const orderItem = order.items.find(i => i._id.toString() === selected.itemId);
            if (!orderItem) {
                return res.status(400).json({ success: false, message: `Garment item ${selected.itemId} not found in order.` });
            }
            mappedItems.push({
                itemId: orderItem._id,
                serviceName: orderItem.serviceName,
                garmentType: orderItem.garmentType,
                quantity: orderItem.quantity,
                pricePerPiece: orderItem.pricePerPiece,
                price: orderItem.price,
                damageType: selected.damageType,
                customerRemarks: selected.customerRemarks || ""
            });
        }

        const vendorId = order.items[0]?.retailer;
        if (!vendorId) {
            return res.status(400).json({ success: false, message: "Associated vendor not found on order items." });
        }

        // Generate custom claim ID
        const randomDigits = Math.floor(100000 + Math.random() * 900000);
        const claimId = `CLM-${randomDigits}`;

        const claim = new DamageClaim({
            claimId,
            order: order._id,
            customer: req.userId,
            vendor: vendorId,
            items: mappedItems,
            description,
            images: images || [],
            status: "Pending"
        });

        await claim.save();

        // Send notifications
        await createNotification(vendorId.toString(), {
            title: "New Damage Claim Raised",
            message: `A claim has been raised for order #${order.orderId.slice(-6).toUpperCase()}. Please review or upload evidence.`,
            type: "CLAIM_RAISED",
            referenceId: claim._id.toString(),
            onModel: "User"
        });

        await notifyAdmins({
            title: "New Damage Claim Received",
            message: `Claim ${claimId} was submitted by user for order #${order.orderId.slice(-6).toUpperCase()}.`,
            type: "CLAIM_SUBMITTED",
            referenceId: claim._id.toString()
        });

        res.status(201).json({ success: true, message: "Claim submitted successfully", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// USER: List claims
export const getClaims = async (req, res) => {
    try {
        const claims = await DamageClaim.find({ customer: req.userId })
            .populate("order", "orderId status totalAmount deliveredAt")
            .populate("vendor", "name businessDetails")
            .sort({ createdAt: -1 });

        res.status(200).json({ success: true, data: claims });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// USER: Get single claim
export const getClaimById = async (req, res) => {
    try {
        const claim = await DamageClaim.findById(req.params.id)
            .populate("order", "orderId status totalAmount deliveredAt items")
            .populate("vendor", "name businessDetails phone alternateContact");

        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.customer.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Access denied" });
        }

        res.status(200).json({ success: true, data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// VENDOR: List claims
export const vendorGetClaims = async (req, res) => {
    try {
        const claims = await DamageClaim.find({ vendor: req.userId })
            .populate("order", "orderId status totalAmount deliveredAt")
            .populate("customer", "fullName email phoneNumber")
            .sort({ createdAt: -1 });

        res.status(200).json({ success: true, data: claims });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// VENDOR: Upload evidence
export const vendorUploadEvidence = async (req, res) => {
    try {
        const { evidence } = req.body;
        if (!evidence || !Array.isArray(evidence)) {
            return res.status(400).json({ success: false, message: "Evidence URLs array required" });
        }

        const claim = await DamageClaim.findById(req.params.id);
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.vendor.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized to access this claim" });
        }

        claim.evidence = evidence;
        if (claim.status === "Pending") {
            claim.status = "Under Review";
        }
        await claim.save();

        await notifyAdmins({
            title: "Vendor Uploaded Evidence",
            message: `Vendor uploaded evidence for claim ${claim.claimId}.`,
            type: "CLAIM_EVIDENCE_UPLOADED",
            referenceId: claim._id.toString()
        });

        res.status(200).json({ success: true, message: "Evidence uploaded successfully", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// VENDOR: Add remarks
export const vendorAddRemarks = async (req, res) => {
    try {
        const { remarks } = req.body;
        if (!remarks) {
            return res.status(400).json({ success: false, message: "Remarks are required" });
        }

        const claim = await DamageClaim.findById(req.params.id);
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.vendor.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized to access this claim" });
        }

        claim.vendorRemarks = remarks;
        if (claim.status === "Pending") {
            claim.status = "Under Review";
        }
        await claim.save();

        res.status(200).json({ success: true, message: "Remarks added successfully", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// VENDOR: Approve Claim
export const vendorApproveClaim = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { damageLevel, remarks } = req.body;

        if (!damageLevel) {
            return res.status(400).json({ success: false, message: "Damage level is required" });
        }

        const claim = await DamageClaim.findById(req.params.id).populate("order");
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.vendor.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized to access this claim" });
        }

        if (claim.status === "Approved") {
            return res.status(400).json({ success: false, message: "Claim is already approved" });
        }

        // Get multiplier config
        const settings = await AppSetting.findOne();
        const multipliers = settings?.damageClaimMultipliers || new Map([
            ["Minor", 0.5],
            ["Moderate", 1.0],
            ["Major", 2.0],
            ["Complete Damage / Lost", 3.0]
        ]);

        const multiplier = multipliers.get ? multipliers.get(damageLevel) : multipliers[damageLevel];
        if (multiplier === undefined) {
            return res.status(400).json({ success: false, message: `Invalid damage level: ${damageLevel}` });
        }

        // Calculate compensation based on garment prices
        const totalItemsPrice = claim.items.reduce((sum, item) => sum + (item.price || 0), 0);
        const compensation = Math.round(totalItemsPrice * multiplier);

        claim.status = "Approved";
        claim.damageLevel = damageLevel;
        claim.compensationCoins = compensation;
        claim.vendorRemarks = remarks || claim.vendorRemarks;
        claim.approvedAt = new Date();
        await claim.save({ session });

        // Credit customer's wallet coins
        await adjustCoins(
            claim.customer,
            compensation,
            "Credit",
            `${damageLevel} Damage Compensation`,
            claim.order.orderId,
            claim._id,
            session
        );

        // Audit Log
        const auditLog = new AuditLog({
            action: "VENDOR_APPROVE_CLAIM",
            performedBy: req.userId,
            targetUser: claim.customer,
            referenceId: claim._id,
            details: {
                claimId: claim.claimId,
                damageLevel,
                compensationCoins: compensation,
                remarks
            }
        });
        await auditLog.save({ session });

        await session.commitTransaction();
        session.endSession();

        // Send notifications asynchronously
        createNotification(claim.customer.toString(), {
            title: "Damage Claim Approved",
            message: `Your claim ${claim.claimId} has been approved by the vendor. ${compensation} Coins credited to your wallet!`,
            type: "CLAIM_APPROVED",
            referenceId: claim._id.toString(),
            onModel: "AppUser"
        }).catch(err => console.error("FCM approval error:", err));

        res.status(200).json({ success: true, message: "Claim approved successfully", data: claim });
    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        res.status(500).json({ success: false, message: error.message });
    }
};

// VENDOR: Reject Claim
export const vendorRejectClaim = async (req, res) => {
    try {
        const { remarks } = req.body;

        if (!remarks) {
            return res.status(400).json({ success: false, message: "Remarks/rejection reason is required" });
        }

        const claim = await DamageClaim.findById(req.params.id);
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.vendor.toString() !== req.userId) {
            return res.status(403).json({ success: false, message: "Unauthorized to access this claim" });
        }

        if (claim.status === "Rejected") {
            return res.status(400).json({ success: false, message: "Claim is already rejected" });
        }

        claim.status = "Rejected";
        claim.rejectionReason = remarks;
        claim.vendorRemarks = remarks;
        claim.rejectedAt = new Date();
        await claim.save();

        createNotification(claim.customer.toString(), {
            title: "Damage Claim Rejected",
            message: `Your claim ${claim.claimId} was rejected by the vendor.`,
            type: "CLAIM_REJECTED",
            referenceId: claim._id.toString(),
            onModel: "AppUser"
        }).catch(err => console.error("FCM rejection error:", err));

        res.status(200).json({ success: true, message: "Claim rejected successfully", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ADMIN: Get all claims (with filters & dashboard stats)
export const adminGetClaims = async (req, res) => {
    try {
        const { status, vendor, customer, damageLevel, search } = req.query;
        const filter = {};

        if (status) filter.status = status;
        if (vendor) filter.vendor = vendor;
        if (customer) filter.customer = customer;
        if (damageLevel) filter.damageLevel = damageLevel;

        if (search) {
            filter.$or = [
                { claimId: { $regex: search, $options: "i" } },
                { description: { $regex: search, $options: "i" } }
            ];
        }

        const claims = await DamageClaim.find(filter)
            .populate("order", "orderId status totalAmount deliveredAt")
            .populate("customer", "fullName email phoneNumber")
            .populate("vendor", "name businessDetails")
            .sort({ createdAt: -1 });

        // Calculate dashboard stats
        const totalClaims = await DamageClaim.countDocuments();
        const pendingCount = await DamageClaim.countDocuments({ status: "Pending" });
        const approvedCount = await DamageClaim.countDocuments({ status: "Approved" });
        const rejectedCount = await DamageClaim.countDocuments({ status: "Rejected" });

        const payoutAggregation = await DamageClaim.aggregate([
            { $match: { status: "Approved" } },
            { $group: { _id: null, total: { $sum: "$compensationCoins" } } }
        ]);
        const totalCompensation = payoutAggregation[0]?.total || 0;

        const vendorAggregation = await DamageClaim.aggregate([
            { $group: { _id: "$vendor", count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 5 },
            {
                $lookup: {
                    from: "users",
                    localField: "_id",
                    foreignField: "_id",
                    as: "vendorDetails"
                }
            },
            { $unwind: "$vendorDetails" },
            {
                $project: {
                    name: "$vendorDetails.name",
                    businessName: "$vendorDetails.businessDetails.businessName",
                    count: 1
                }
            }
        ]);

        const dateAggregation = await DamageClaim.aggregate([
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                    count: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } },
            { $limit: 15 }
        ]);

        res.status(200).json({
            success: true,
            data: claims,
            stats: {
                totalClaims,
                pendingCount,
                approvedCount,
                rejectedCount,
                totalCompensation,
                mostReportedVendors: vendorAggregation,
                claimsByDate: dateAggregation
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ADMIN: Get single claim detail with history & transaction logs
export const adminGetClaimById = async (req, res) => {
    try {
        const claim = await DamageClaim.findById(req.params.id)
            .populate("order", "orderId status totalAmount deliveredAt items")
            .populate("customer", "fullName email phoneNumber")
            .populate("vendor", "name businessDetails phone alternateContact");

        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        // Fetch previous claim history for the user
        const previousClaims = await DamageClaim.find({
            customer: claim.customer._id,
            _id: { $ne: claim._id }
        }).sort({ createdAt: -1 });

        // Fetch audit logs
        const auditLogs = await AuditLog.find({ referenceId: claim._id })
            .populate("performedBy", "name email")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: {
                claim,
                previousClaims,
                auditLogs
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ADMIN: Approve Claim
export const adminApproveClaim = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { damageLevel, remarks } = req.body;

        if (!damageLevel) {
            return res.status(400).json({ success: false, message: "Damage level is required for approval" });
        }

        const claim = await DamageClaim.findById(req.params.id).populate("order");
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        if (claim.status === "Approved") {
            return res.status(400).json({ success: false, message: "Claim is already approved" });
        }

        // Get multiplier config
        const settings = await AppSetting.findOne();
        const multipliers = settings?.damageClaimMultipliers || new Map([
            ["Minor", 0.5],
            ["Moderate", 1.0],
            ["Major", 2.0],
            ["Complete Damage / Lost", 3.0]
        ]);

        const multiplier = multipliers.get ? multipliers.get(damageLevel) : multipliers[damageLevel];
        if (multiplier === undefined) {
            return res.status(400).json({ success: false, message: `Invalid damage level: ${damageLevel}` });
        }

        // Calculate compensation based on garment prices
        const totalItemsPrice = claim.items.reduce((sum, item) => sum + (item.price || 0), 0);
        const compensation = Math.round(totalItemsPrice * multiplier);

        claim.status = "Approved";
        claim.damageLevel = damageLevel;
        claim.compensationCoins = compensation;
        claim.adminRemarks = remarks || "";
        claim.approvedAt = new Date();
        await claim.save({ session });

        // Credit customer's wallet coins
        await adjustCoins(
            claim.customer,
            compensation,
            "Credit",
            `${damageLevel} Damage Compensation`,
            claim.order.orderId,
            claim._id,
            session
        );

        // Audit Log
        const auditLog = new AuditLog({
            action: "APPROVE_CLAIM",
            performedBy: req.user._id,
            targetUser: claim.customer,
            referenceId: claim._id,
            details: {
                claimId: claim.claimId,
                damageLevel,
                compensationCoins: compensation,
                remarks
            }
        });
        await auditLog.save({ session });

        await session.commitTransaction();
        session.endSession();

        // Send notifications asynchronously
        createNotification(claim.customer.toString(), {
            title: "Damage Claim Approved",
            message: `Your claim ${claim.claimId} has been approved. ${compensation} Coins credited to your wallet!`,
            type: "CLAIM_APPROVED",
            referenceId: claim._id.toString(),
            onModel: "AppUser"
        }).catch(err => console.error("FCM approval error:", err));

        createNotification(claim.vendor.toString(), {
            title: "Claim Closed",
            message: `Damage claim ${claim.claimId} has been closed by admin.`,
            type: "CLAIM_CLOSED",
            referenceId: claim._id.toString(),
            onModel: "User"
        }).catch(err => console.error("FCM vendor notification error:", err));

        res.status(200).json({ success: true, message: `Claim approved successfully. Credited ${compensation} coins.`, data: claim });
    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        res.status(500).json({ success: false, message: error.message });
    }
};

// ADMIN: Reject Claim
export const adminRejectClaim = async (req, res) => {
    try {
        const { remarks } = req.body;
        if (!remarks) {
            return res.status(400).json({ success: false, message: "Rejection reason (remarks) is required" });
        }

        const claim = await DamageClaim.findById(req.params.id);
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        claim.status = "Rejected";
        claim.rejectionReason = remarks;
        claim.rejectedAt = new Date();
        await claim.save();

        // Audit Log
        const auditLog = new AuditLog({
            action: "REJECT_CLAIM",
            performedBy: req.user._id,
            targetUser: claim.customer,
            referenceId: claim._id,
            details: {
                claimId: claim.claimId,
                reason: remarks
            }
        });
        await auditLog.save();

        // Send notification to customer
        createNotification(claim.customer.toString(), {
            title: "Damage Claim Rejected",
            message: `Your claim ${claim.claimId} has been rejected. Reason: ${remarks}`,
            type: "CLAIM_REJECTED",
            referenceId: claim._id.toString(),
            onModel: "AppUser"
        }).catch(err => console.error("FCM rejection error:", err));

        res.status(200).json({ success: true, message: "Claim rejected successfully", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ADMIN: Request More Info
export const adminRequestInfo = async (req, res) => {
    try {
        const { remarks } = req.body;
        if (!remarks) {
            return res.status(400).json({ success: false, message: "Remarks explaining what evidence is needed are required" });
        }

        const claim = await DamageClaim.findById(req.params.id);
        if (!claim) {
            return res.status(404).json({ success: false, message: "Claim not found" });
        }

        claim.status = "Under Review";
        claim.adminRemarks = remarks;
        await claim.save();

        // Audit Log
        const auditLog = new AuditLog({
            action: "REQUEST_INFO",
            performedBy: req.user._id,
            targetUser: claim.customer,
            referenceId: claim._id,
            details: {
                claimId: claim.claimId,
                remarks
            }
        });
        await auditLog.save();

        // Notify vendor to upload evidence
        createNotification(claim.vendor.toString(), {
            title: "Evidence Requested",
            message: `Admin requested additional evidence for claim ${claim.claimId}. Remarks: ${remarks}`,
            type: "CLAIM_EVIDENCE_REQUESTED",
            referenceId: claim._id.toString(),
            onModel: "User"
        }).catch(err => console.error("FCM request info vendor notification error:", err));

        res.status(200).json({ success: true, message: "Evidence request recorded", data: claim });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
