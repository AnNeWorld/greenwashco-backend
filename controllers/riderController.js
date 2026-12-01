import User from "../models/User.js";
import Order from "../models/Order.js";
import Service from "../models/Service.js";
import RiderModel from "../models/Rider.js";
import mongoose from "mongoose";
import VendorCashLedger from "../models/VendorCashLedger.js";
import bcrypt from "bcryptjs";
import { emitOrderUpdate, emitRiderAssigned, emitOrderDelivered } from "../services/socketService.js";
import { createNotification } from "../services/notificationService.js";
import { adjustBalance } from "../services/walletService.js";
import { sendOrderDeliveredEmail } from "../services/emailService.js";
import { getItemDisplayName } from "../utils/orderItemDisplay.js";

/**
 * Cash on Delivery settlement.
 * When a non-manual "Cash" order is delivered, the rider has physically collected
 * the cash from the customer. Credit it to the vendor's cash-in-hand and log it.
 * Manual orders are excluded — their cash is already accounted for at creation.
 * Safe to call only once per order (callers guard against double collection).
 */
const collectCodCashOnDelivery = async (order, totalRefund = 0) => {
    if (order.paymentMethod !== "Cash" || order.isManual) return;
    const retailerId = order.items?.[0]?.retailer?._id || order.items?.[0]?.retailer;
    if (!retailerId) return;
    const cash = Math.max(0, 
        (order.totalAmount || 0) + 
        (order.deliveryFee || 0) + 
        (order.bottleDepositFee || 0) + 
        (order.weatherSurgeFee || 0) + 
        (order.nightSurgeFee || 0) + 
        (order.floorChargeFee || 0) - 
        (totalRefund || 0)
    );
    if (cash <= 0) return;
    try {
        await User.findByIdAndUpdate(retailerId, { $inc: { cashInHand: cash } });
        await VendorCashLedger.create({
            vendor: retailerId,
            amount: cash,
            type: "Collected",
            description: "COD Cash Collected on Delivery",
            referenceId: order._id.toString()
        });
    } catch (err) {
        console.error("Failed to record COD cash collection", err);
    }
};

export const getRiderOrders = async (req, res) => {
    try {
        const riderId = req.user.id;

        // ── Phase 1 (Pickup): orders where I am the pickup rider and pickup is not yet done
        const pickupOrders = await Order.find({
            pickupRiderId: riderId,
            pickupStatus: { $in: ["Assigned", "Accepted", "Out for Pickup", "Picked Up"] }
        })
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "businessDetails")
            .sort({ createdAt: -1 })
            .lean();

        // Mark each pickup order so the Flutter UI knows it is a pickup task
        const taggedPickup = pickupOrders.map(o => ({ ...o, _taskType: "pickup" }));

        // ── Phase 2 (Delivery): orders where I am the delivery rider and not yet delivered
        const deliveryOrders = await Order.find({
            $or: [
                { rider: riderId },
                { deliveryRiderId: riderId }
            ],
            deliveryStatus: { $in: ["Assigned", "Accepted", "Out for Delivery"] }
        })
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "businessDetails")
            .sort({ createdAt: -1 })
            .lean();

        // Mark each delivery order so the Flutter UI knows it is a delivery task
        const taggedDelivery = deliveryOrders.map(o => ({ ...o, _taskType: "delivery" }));

        // Merge and deduplicate (same order can never be both at the same time)
        const all = [...taggedPickup, ...taggedDelivery];

        res.status(200).json({ success: true, data: all });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const updateDeliveryStatus = async (req, res) => {
    try {
        const { orderId, status, actualReturnedBottlesCount, damagedBottlesCount } = req.body;
        const riderId = req.user.id;

        // If orderId is missing, this is a request to update the rider's own online/offline status
        if (!orderId) {
            if (!status) {
                return res.status(400).json({ success: false, message: "Status or Order ID is required" });
            }

            let riderStatus = "Offline";
            if (status.toLowerCase() === "online" || status.toLowerCase() === "available") {
                riderStatus = "Available";
            } else if (status.toLowerCase() === "on delivery" || status.toLowerCase() === "ondelivery") {
                riderStatus = "On Delivery";
            }

            const updatedRider = await RiderModel.findOneAndUpdate(
                { user: riderId },
                { status: riderStatus },
                { new: true }
            );

            if (!updatedRider) {
                // If there's no rider profile, create one or fallback to success
                return res.status(404).json({ success: false, message: "Rider profile not found" });
            }

            return res.status(200).json({ success: true, message: `Rider status updated to ${riderStatus}`, data: updatedRider });
        }

        // Find by delivery rider OR pickup rider — the same endpoint serves both phases
        const bareId = String(orderId || "").replace(/^#/, "");
        let order = await Order.findOne({
            orderId: { $in: [bareId, `#${bareId}`] },
            $or: [{ rider: riderId }, { pickupRiderId: riderId }, { deliveryRiderId: riderId }]
        }).populate("items.retailer");

        if (!order && mongoose.Types.ObjectId.isValid(orderId)) {
            order = await Order.findOne({
                _id: orderId,
                $or: [{ rider: riderId }, { pickupRiderId: riderId }, { deliveryRiderId: riderId }]
            }).populate("items.retailer");
        }

        if (!order) return res.status(404).json({ success: false, message: "Order not found or not assigned to you" });

        // Guard: prevent setting the same status again
        if (order.status === status) {
            return res.status(400).json({ success: false, message: `Order is already in '${status}' status.` });
        }

        order.status = status;
        if (status === "Out for Pickup") {
            order.pickupStatus = "Out for Pickup";
        }
        if (status === "Picked Up" || status === "Pickup Completed") {
            order.status = "Picked Up";
            order.pickupStatus = "Pickup Completed";
            order.pickedUpAt = new Date();
        }
        if (status === "Received at Shop") {
            order.pickupStatus = "Pickup Completed";
        }
        if (status === "Out for Delivery") {
            // Phase 2: delivery rider is on the way with clean clothes
            order.deliveryStatus = "Out for Delivery";
        }
        if (status === "Delivered") {
            order.deliveryStatus = "Delivered";
            order.deliveredAt = new Date();

            // For Paid Manual Orders, debit the wallet upon delivery (since it was credited at creation)
            if (order.isManual && order.paymentStatus === "Paid") {
                await adjustBalance(
                    order.user,
                    "appUser",
                    order.totalAmount,
                    "Debit",
                    "Order Payment (Offline Order Delivered)",
                    "Order",
                    order._id.toString(),
                    null,
                    true
                ).catch(err => console.error("Failed to debit wallet for manual order on delivery", err));
            }

            if (order.paymentMethod === "Cash" && !order.isManual && order.paymentStatus !== "Paid") {
                order.paymentStatus = "Paid";
                await collectCodCashOnDelivery(order);
            }
        }
        // Only update item-level status when the value is a valid item enum value.
        // Item status tracks laundry processing (Received→Washing→Drying→Ironing→Packed→Ready),
        // NOT delivery/pickup logistics (Out for Delivery, Picked Up, etc.).
        const VALID_ITEM_STATUSES = ["Received", "Washing", "Drying", "Ironing", "Packed", "Ready"];
        if (VALID_ITEM_STATUSES.includes(status)) {
            order.items.forEach(item => { item.status = status; });
        }

        // Push to statusHistory
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({
            status,
            changedBy: riderId,
            role: 'rider',
            timestamp: new Date()
        });

        await order.save();

        const retailerId = order.items[0]?.retailer?._id || order.items[0]?.retailer;
        const userId = order.user;
        await emitOrderUpdate(orderId, status, { orderId, status, statusHistory: order.statusHistory }, retailerId, userId);

        if (status === "Delivered") {
            emitOrderDelivered(orderId, userId);
        }

        // Notify Retailer of status change
        if (status === "Delivered") {
            const customer = await (await import("../models/AppUser.js")).default.findById(userId);
            const riderTemp = await User.findById(riderId);
            createNotification(retailerId.toString(), {
                title: `Order Delivered! 🎉`,
                message: `Order #${orderId.slice(-6).toUpperCase()} delivered to ${customer?.fullName || "Customer"} customer by rider ${riderTemp?.name || "Rider"}.`,
                type: "Order",
                referenceId: orderId
            });

            // Delivery confirmation email (best-effort, skipped if no email on file)
            if (customer?.email) {
                sendOrderDeliveredEmail({
                    email: customer.email,
                    customerName: customer.fullName,
                    orderId: order.orderId,
                    totalAmount: order.totalAmount,
                    paymentMethod: order.paymentMethod
                }).catch(err => console.error("Failed to send order delivered email:", err.message));
            }
        } else {
            createNotification(retailerId.toString(), {
                title: `Order Update: ${status} 📦`,
                message: `Order #${orderId.slice(-6)} is now ${status.toLowerCase()}.`,
                type: "Order",
                referenceId: orderId
            });
        }

        // ─── NOTIFY CUSTOMER ──────────────────────────
        createNotification(userId.toString(), {
            title: `Order Update! ${status === 'Delivered' ? '🎉' : '🚚'}`,
            message: `Your order #${orderId.slice(-6).toUpperCase()} is now '${status}'.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        res.status(200).json({ success: true, data: order });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const updateRiderLocation = async (req, res) => {
    try {
        const { lat, lng } = req.body;
        const userId = req.user.id;

        await User.findByIdAndUpdate(userId, {
            "location.coordinates": [lng, lat],
            isOnline: true
        });

        const activeOrders = await Order.find({
            rider: userId,
            status: { $in: ["Accepted", "Rider Accepted", "Out for Delivery", "Processing", "Rider Assigned"] }
        });

        activeOrders.forEach(order => {
            // Use order.orderId directly, emitOrderUpdate adds the 'order_' prefix
            emitOrderUpdate(order.orderId, "RIDER_LOCATION_UPDATE", {
                lat,
                lng,
                orderId: order.orderId
            }); // Note: location updates are high-frequency, sometimes we don't await them for perf, but here we can
        });

        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const generateDeliveryOtp = async (req, res) => {
    try {
        const { orderId } = req.body;
        const riderId = req.user.id;

        const order = await Order.findOne({ orderId, rider: riderId });
        if (!order) return res.status(404).json({ success: false, message: "Order not found or not assigned to you" });

        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        order.otp = otp;
        order.otpGeneratedAt = new Date();
        await order.save();

        createNotification(order.user.toString(), {
            title: `Delivery Verification Code`,
            message: `Your OTP for order #${orderId.slice(-6).toUpperCase()} is ${otp}. Please share this with the rider.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        // ─── BROADCAST OTP TO ADMIN/RETAILER FOR SUPPORT PURPOSES ───
        const retailerId = order.items[0]?.retailer;
        await emitOrderUpdate(orderId, order.status, { orderId, otp }, retailerId, null, riderId);

        res.status(200).json({ success: true, message: "OTP generated and sent to customer" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const completeDelivery = async (req, res) => {
    try {
        const { orderId, itemWeights, otp, actualReturnedBottlesCount, damagedBottlesCount } = req.body; // itemWeights: [{ productId, weight }]
        const riderId = req.user.id;

        const order = await Order.findOne({ orderId, rider: riderId }).populate("items.product");
        if (!order) return res.status(404).json({ success: false, message: "Order not found or not assigned to you" });

        if (order.otp && order.otp !== otp) {
            return res.status(400).json({ success: false, message: "Invalid OTP" });
        }

        let totalRefund = 0;
        order.items.forEach(item => {
            const productId = item.product?._id || item.product;
            const weightInfo = productId ? itemWeights?.find(w => w.productId.toString() === productId.toString()) : null;
            if (weightInfo && weightInfo.weight < item.quantity) {
                const diff = item.quantity - weightInfo.weight;
                const refundAmount = diff * (item.price / (item.quantity || 1));
                totalRefund += refundAmount;
                item.deliveredWeight = weightInfo.weight;
            } else {
                item.deliveredWeight = item.quantity;
            }
        });

        order.status = "Delivered";
        order.deliveredAt = new Date();
        const wasOriginallyPaid = order.paymentStatus === "Paid";
        order.paymentStatus = "Paid";
        await order.save();

        // For Paid Manual Orders, debit the wallet upon delivery (since it was credited at creation)
        if (order.isManual && wasOriginallyPaid) {
            await adjustBalance(
                order.user,
                "appUser",
                order.totalAmount - totalRefund,
                "Debit",
                "Order Payment (Offline Order Delivered)",
                "Order",
                order._id.toString(),
                null,
                true
            ).catch(err => console.error("Failed to debit wallet for manual order on delivery", err));
        }

        // COD: collect the cash now (only if it wasn't already prepaid via wallet)
        if (!wasOriginallyPaid) {
            await collectCodCashOnDelivery(order, totalRefund);
        }

        if (totalRefund > 0) {
            await adjustBalance(
                order.user,
                "appUser",
                totalRefund,
                "Credit",
                `Weight Variation Refund: Order #${orderId}`,
                "Refund",
                order._id.toString()
            );
        }

        // Update Rider status to Online
        await RiderModel.findOneAndUpdate({ user: riderId }, { status: "Online" });

        const retailerId = order.items[0]?.retailer;
        await emitOrderUpdate(orderId, "DELIVERED", { orderId, refund: totalRefund }, retailerId);
        emitOrderDelivered(orderId, order.user);

        // Notify Retailer of delivery
        const customer = await (await import("../models/AppUser.js")).default.findById(order.user);
        const riderTemp = await User.findById(riderId);
        createNotification(retailerId.toString(), {
            title: `Order Delivered! 🎉`,
            message: `Order #${orderId.slice(-6).toUpperCase()} delivered to ${customer?.fullName || "Customer"} customer by rider ${riderTemp?.name || "Rider"}.`,
            type: "Order",
            referenceId: orderId
        });

        // ─── NOTIFY CUSTOMER ──────────────────────────
        createNotification(order.user.toString(), {
            title: `Order Delivered!`,
            message: `Your order #${orderId.slice(-6).toUpperCase()} has been delivered successfully.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        // Delivery confirmation email (best-effort, skipped if no email on file)
        if (customer?.email) {
            sendOrderDeliveredEmail({
                email: customer.email,
                customerName: customer.fullName,
                orderId: order.orderId,
                totalAmount: (order.totalAmount || 0) - totalRefund,
                paymentMethod: order.paymentMethod
            }).catch(err => console.error("Failed to send order delivered email:", err.message));
        }

        res.status(200).json({ success: true, message: "Order delivered successfully", refund: totalRefund });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// --- RETAILER SIDE MANAGEMENT ---

export const addRider = async (req, res) => {
    try {
        const { name, phone, vehicleType, plateNumber } = req.body;
        const retailerId = req.user.id;

        if (!phone) return res.status(400).json({ success: false, message: "Phone number is required" });

        const existingUser = await User.findOne({ phone });
        if (existingUser) return res.status(400).json({ success: false, message: "A user with this phone number already exists" });

        // Create User account (No password/email required for OTP flow)
        // Assigning a dummy email to prevent duplicate key errors because the email_1 index is not sparse in DB
        const user = new User({
            name,
            phone,
            email: `rider_${Date.now()}_${Math.floor(Math.random() * 10000)}@difwa.com`,
            role: "rider",
            status: "approved"
        });
        await user.save();

        // Create Rider profile
        const RiderModel = (await import("../models/Rider.js")).default;
        const rider = new RiderModel({
            user: user._id,
            retailer: retailerId,
            vehicleDetails: { vehicleType, plateNumber },
            status: "Offline"
        });
        await rider.save();

        res.status(201).json({ success: true, message: "Rider added successfully", data: { id: rider._id, name: user.name } });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getRetailerRiders = async (req, res) => {
    try {
        const RiderModel = (await import("../models/Rider.js")).default;
        const riders = await RiderModel.find({ retailer: req.user.id }).populate("user", "name email phone");
        res.status(200).json({ success: true, data: riders });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const updateRiderStatusByRetailer = async (req, res) => {
    try {
        const { status } = req.body;
        const RiderModel = (await import("../models/Rider.js")).default;
        const rider = await RiderModel.findOneAndUpdate(
            { _id: req.params.id, retailer: req.user.id },
            { status },
            { new: true }
        );
        if (!rider) return res.status(404).json({ success: false, message: "Rider not found" });
        res.status(200).json({ success: true, data: rider });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const respondToOrderAssignment = async (req, res) => {
    try {
        const { orderId, response } = req.body; // response: "Accepted" or "Rejected"
        const riderId = req.user.id;

        console.log(`[respondToOrderAssignment] Received response="${response}" for orderId="${orderId}" from riderId="${riderId}"`);

        const bareId = String(orderId || "").replace(/^#/, "");
        let order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("items.retailer")
            .populate("user", "fullName phoneNumber _id")
            .populate("items.product", "name");

        if (!order && mongoose.Types.ObjectId.isValid(orderId)) {
            console.log(`[respondToOrderAssignment] orderId not found by code, trying ObjectId search for "${orderId}"`);
            order = await Order.findById(orderId)
                .populate("items.retailer")
                .populate("user", "fullName phoneNumber _id")
                .populate("items.product", "name");
        }

        if (!order) {
            console.log(`[respondToOrderAssignment] ❌ Order not found for orderId="${orderId}"`);
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        console.log(`[respondToOrderAssignment] Found order._id="${order._id}", current status="${order.status}"`);

        order.riderAssignmentStatus = response;
        if (response === "Accepted") {
            order.status = "Rider Accepted";
            order.rider = riderId;
            order.deliveryStatus = "Accepted";   // ← Phase 2 sub-status

            // Track status history
            order.statusHistory = order.statusHistory || [];
            order.statusHistory.push({
                status: "Rider Accepted",
                changedBy: riderId,
                role: 'rider',
                timestamp: new Date()
            });
        } else if (response === "Rejected") {
            let prevStatus = "Accepted";
            if (order.statusHistory && order.statusHistory.length > 0) {
                for (let i = order.statusHistory.length - 1; i >= 0; i--) {
                    if (order.statusHistory[i].status !== "Rider Assigned") {
                        prevStatus = order.statusHistory[i].status;
                        break;
                    }
                }
            }
            order.status = prevStatus;
            order.rider = null;
            order.deliveryRiderId = null;
            order.deliveryStatus = "Pending";

            order.statusHistory = order.statusHistory || [];
            order.statusHistory.push({
                status: prevStatus,
                changedBy: riderId,
                role: 'rider',
                timestamp: new Date(),
                note: "Rider rejected assignment"
            });
        }

        await order.save();

        const retailerId = order.items[0]?.retailer?._id || order.items[0]?.retailer;
        const userId = order.user?._id || order.user;

        // Emit general order update to retailer, user, and rider rooms
        await emitOrderUpdate(orderId, response, { orderId, response, order }, retailerId, userId, riderId);

        // Notify Retailer when rider accepts/rejects
        if (response === "Accepted") {
            const riderUser = await User.findById(riderId, "name phone");
            createNotification(retailerId.toString(), {
                title: "Rider Assigned! 🏍️",
                message: `Rider ${riderUser?.name || "A rider"} has accepted order #${orderId.slice(-6)}.`,
                type: "Rider",
                referenceId: orderId
            });

            // Emit special riderAssigned popup event to user with rider details
            await emitRiderAssigned(orderId, userId, {
                name: riderUser?.name || "Your Rider",
                phone: riderUser?.phone || "",
                riderId
            });
        } else if (response === "Rejected") {
            const riderUser = await User.findById(riderId, "name phone");
            createNotification(retailerId.toString(), {
                title: "Rider Rejected Task 🛑",
                message: `Rider ${riderUser?.name || "A rider"} has rejected order #${orderId.slice(-6)}. Please assign another rider.`,
                type: "Rider",
                referenceId: orderId
            });
        }

        res.status(200).json({ success: true, message: `Order ${response.toLowerCase()} successfully`, data: order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
export const updateRider = async (req, res) => {
    try {
        const { name, phone, vehicleType, plateNumber } = req.body;
        const riderId = req.params.id;
        const retailerId = req.user.id;

        const rider = await RiderModel.findOne({ _id: riderId, retailer: retailerId });
        if (!rider) return res.status(404).json({ success: false, message: "Rider not found or unauthorized" });

        // Update User info
        await User.findByIdAndUpdate(rider.user, { name, phone });

        // Update Rider vehicle details
        rider.vehicleDetails = { vehicleType, plateNumber };
        await rider.save();

        const updatedRider = await RiderModel.findById(riderId).populate("user", "name email phone");

        res.status(200).json({ success: true, message: "Rider updated successfully", data: updatedRider });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const deleteRider = async (req, res) => {
    try {
        const RiderModel = (await import("../models/Rider.js")).default;
        const rider = await RiderModel.findOne({ _id: req.params.id, retailer: req.user.id });

        if (!rider) {
            return res.status(404).json({ success: false, message: "Rider not found" });
        }
        await User.findByIdAndDelete(rider.user);
        await RiderModel.findByIdAndDelete(req.params.id);

        res.status(200).json({ success: true, message: "Rider deleted successfully" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getRiderHistory = async (req, res) => {
    try {
        const riderId = req.user.id;

        // ── 1. Completed PICKUPS: rider picked up dirty clothes from customer ──
        const pickupOrders = await Order.find({
            pickupRiderId: riderId,
            pickupStatus: "Pickup Completed"
        })
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "businessDetails fullName name")
            .sort({ createdAt: -1 })
            .lean();

        const taggedPickups = pickupOrders.map(o => ({ ...o, _taskType: "pickup" }));

        // ── 2. Completed DELIVERIES: rider delivered clean clothes to customer ──
        const deliveryOrders = await Order.find({
            $and: [
                { $or: [{ rider: riderId }, { deliveryRiderId: riderId }] },
                { $or: [
                    { deliveryStatus: "Delivered" },
                    { status: { $in: ["Delivered", "Completed"] } }
                ]}
            ]
        })
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "businessDetails fullName name")
            .sort({ createdAt: -1 })
            .lean();

        const taggedDeliveries = deliveryOrders.map(o => ({ ...o, _taskType: "delivery" }));

        // ── 3. Cancelled orders where this rider was involved ──
        const cancelledOrders = await Order.find({
            $or: [{ rider: riderId }, { pickupRiderId: riderId }, { deliveryRiderId: riderId }],
            status: "Cancelled"
        })
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "businessDetails fullName name")
            .sort({ createdAt: -1 })
            .lean();

        const taggedCancelled = cancelledOrders.map(o => ({ ...o, _taskType: "cancelled" }));

        // ── 4. Merge & deduplicate by orderId+taskType ──
        const seen = new Set();
        const merged = [];
        for (const entry of [...taggedPickups, ...taggedDeliveries, ...taggedCancelled]) {
            const key = `${entry.orderId}_${entry._taskType}`;
            if (!seen.has(key)) {
                seen.add(key);
                merged.push(entry);
            }
        }

        // Sort by most recent first
        merged.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        // ── 5. Format response ──
        const formattedOrders = merged.map(order => {
            const retailer = order.items?.[0]?.retailer;
            const retailerName = retailer?.businessDetails?.storeDisplayName
                || retailer?.fullName
                || retailer?.name
                || "Retailer";

            const orderAmount = order.totalAmount || 0;
            const deliveryFee = order.deliveryFee || 0;
            const pickupFee = order.pickupFee || 0;
            const bottleDepositFee = order.bottleDepositFee || 0;
            const floorChargeFee = order.floorChargeFee || 0;
            const weatherSurgeFee = order.weatherSurgeFee || 0;
            const nightSurgeFee = order.nightSurgeFee || 0;
            const grandTotal = orderAmount + deliveryFee + pickupFee + bottleDepositFee + floorChargeFee + weatherSurgeFee + nightSurgeFee;

            return {
                orderId: order.orderId,
                _id: order._id,
                taskType: order._taskType,
                customerName: order.user?.fullName || "Customer",
                phoneNumber: order.user?.phoneNumber || "N/A",
                deliveryAddress: order.deliveryAddress,
                items: order.items.map(item => {
                    let itemName = "Item";
                    if (item.garmentType && item.serviceName) {
                        itemName = `${item.garmentType} (${item.serviceName})`;
                    } else if (item.garmentType) {
                        itemName = item.garmentType;
                    } else if (item.serviceName) {
                        itemName = item.serviceName;
                    }
                    return {
                        name: itemName,
                        quantity: item.quantity,
                        price: item.price
                    };
                }),
                retailerName,
                createdAt: order.createdAt,
                updatedAt: order.updatedAt,
                deliveredAt: order.deliveredAt,
                pickedUpAt: order.pickedUpAt,
                paymentMethod: order.paymentMethod,
                totalAmount: grandTotal,
                status: order.status,
                pickupStatus: order.pickupStatus || "Pending",
                deliveryStatus: order.deliveryStatus || "Pending",
                paymentStatus: order.paymentStatus,
                cancelReason: order.cancelReason || null,
                cancelledByRole: order.cancelledByRole || null
            };
        });

        res.status(200).json({ success: true, data: formattedOrders });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const initiateRiderCancellation = async (req, res) => {
    try {
        const { orderId } = req.params;
        const { reason } = req.body;
        const riderId = req.user.id;

        const bareId = orderId.replace(/^#/, "");
        const order = await Order.findOne({
            orderId: { $in: [bareId, `#${bareId}`] },
            $or: [{ rider: riderId }, { pickupRiderId: riderId }]
        });
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found or not assigned to you" });
        }

        if (order.status === "Cancelled" || order.status === "Delivered" || order.status === "Completed") {
            return res.status(400).json({ success: false, message: `Cannot cancel order in status '${order.status}'` });
        }

        order.cancelInitiatedAt = new Date();
        order.cancelReason = reason || "Rider cancellation initiated";
        await order.save();

        res.status(200).json({
            success: true,
            message: "Cancellation timer initiated. Please wait 5 minutes to confirm cancellation.",
            cancelInitiatedAt: order.cancelInitiatedAt
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const confirmRiderCancellation = async (req, res) => {
    try {
        const { orderId } = req.params;
        const riderId = req.user.id;

        const bareId = orderId.replace(/^#/, "");
        const order = await Order.findOne({
            orderId: { $in: [bareId, `#${bareId}`] },
            $or: [{ rider: riderId }, { pickupRiderId: riderId }]
        });
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found or not assigned to you" });
        }

        if (!order.cancelInitiatedAt) {
            return res.status(400).json({ success: false, message: "Cancellation has not been initiated for this order." });
        }

        const waitTimeMinutes = 5;
        const timePassedMs = new Date() - new Date(order.cancelInitiatedAt);
        const timePassedMinutes = timePassedMs / (1000 * 60);

        if (timePassedMinutes < waitTimeMinutes) {
            const minutesLeft = Math.ceil(waitTimeMinutes - timePassedMinutes);
            return res.status(400).json({
                success: false,
                message: `You must wait at least 5 minutes. ${minutesLeft} minute(s) remaining.`
            });
        }

        // Proceed to cancel order
        order.status = "Cancelled";
        order.cancelledByRole = "rider";
        order.cancelledBy = riderId;
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({
            status: "Cancelled",
            changedBy: riderId,
            role: "rider",
            timestamp: new Date()
        });

        const prepaid = order.paymentStatus === "Paid" && order.paymentMethod === "Wallet";
        const dueOrPayLater = order.paymentStatus === "Due" && ["Wallet", "PayLater"].includes(order.paymentMethod);

        order.refundStatus = (prepaid || dueOrPayLater) ? "Pending" : "NotApplicable";
        await order.save();

        // Release Rider
        await RiderModel.findOneAndUpdate({ user: riderId }, { status: "Online" });

        const retailerId = order.items[0]?.retailer;
        await emitOrderUpdate(order.orderId, "Cancelled", { _id: order._id, orderId: order.orderId, status: "Cancelled", statusHistory: order.statusHistory, refundStatus: order.refundStatus }, retailerId, order.user);

        // Notify customer
        createNotification(order.user.toString(), {
            title: "Order Cancelled by Rider 🛑",
            message: `Your order #${order.orderId.slice(-6).toUpperCase()} was cancelled. Refund/reversal is in review.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        res.status(200).json({
            success: true,
            message: "Order has been cancelled successfully. Refund is pending admin approval.",
            data: order
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Rider accepts or rejects a PICKUP assignment (Phase 1).
 * PATCH /rider/pickup-response
 * Body: { orderId, response }  response: "Accepted" | "Rejected"
 */
export const respondToPickupAssignment = async (req, res) => {
    try {
        const { orderId, response } = req.body;
        const riderId = req.user.id;

        console.log(`[respondToPickupAssignment] Received response="${response}" for orderId="${orderId}" from riderId="${riderId}"`);

        const bareId = String(orderId || "").replace(/^#/, "");
        let order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("items.retailer")
            .populate("user", "fullName phoneNumber _id");

        if (!order && mongoose.Types.ObjectId.isValid(orderId)) {
            console.log(`[respondToPickupAssignment] orderId not found by code, trying ObjectId search for "${orderId}"`);
            order = await Order.findById(orderId)
                .populate("items.retailer")
                .populate("user", "fullName phoneNumber _id");
        }

        if (!order) {
            console.log(`[respondToPickupAssignment] ❌ Order not found for orderId="${orderId}"`);
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        console.log(`[respondToPickupAssignment] Found order._id="${order._id}", current status="${order.status}"`);

        const shortId = orderId.slice(-6).toUpperCase();
        const retailerId = order.items[0]?.retailer?._id || order.items[0]?.retailer;
        const userId = order.user?._id || order.user;

        if (response === "Accepted") {
            // Only update pickupStatus — do NOT change master status here.
            // Master status stays "Pickup Assigned" until rider marks Picked Up.
            order.pickupStatus = "Accepted";
            order.statusHistory = order.statusHistory || [];
            order.statusHistory.push({
                status: "Pickup Accepted",
                changedBy: riderId,
                role: "rider",
                timestamp: new Date()
            });

            // Notify retailer
            const riderUser = await User.findById(riderId, "name phone");
            createNotification(retailerId.toString(), {
                title: "Pickup Accepted! 🧺",
                message: `Rider ${riderUser?.name || "A rider"} accepted the pickup for order #${shortId}.`,
                type: "Rider",
                referenceId: orderId
            });

            // Notify customer
            createNotification(userId.toString(), {
                title: "Pickup Confirmed! 🧺",
                message: `Your rider is on the way to pick up your clothes (Order #${shortId}).`,
                type: "Order",
                referenceId: order._id.toString(),
                onModel: "AppUser"
            });

        } else if (response === "Rejected") {
            order.pickupStatus = "Pending";
            order.pickupRiderId = null;
            order.status = "Pickup Scheduled"; // revert so vendor can reassign
            order.statusHistory = order.statusHistory || [];
            order.statusHistory.push({
                status: "Pickup Rejected",
                changedBy: riderId,
                role: "rider",
                timestamp: new Date()
            });

            const riderUser = await User.findById(riderId, "name phone");
            createNotification(retailerId.toString(), {
                title: "Pickup Rejected 🛑",
                message: `Rider ${riderUser?.name || "A rider"} rejected pickup for order #${shortId}. Please assign another rider.`,
                type: "Rider",
                referenceId: orderId
            });
        }

        await order.save();
        await emitOrderUpdate(orderId, response, { orderId, response, pickupStatus: order.pickupStatus, order }, retailerId, userId, riderId);

        res.status(200).json({
            success: true,
            message: `Pickup ${response.toLowerCase()} successfully`,
            data: order
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
