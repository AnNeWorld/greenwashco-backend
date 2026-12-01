import mongoose from "mongoose";
import Order from "../models/Order.js";
import Cart from "../models/Cart.js";
import Product from "../models/Product.js";
import PriceList from "../models/PriceList.js";
import AppUser from "../models/AppUser.js";
import Subscription from "../models/Subscription.js";
import AppSetting from "../models/AppSetting.js";
import * as walletService from "../services/walletService.js";
import { emitOrderUpdate } from "../services/socketService.js";
import { createNotification, notifyAdmins } from "../services/notificationService.js";
import { getCurrentCommissionRate } from "./commissionController.js";
import { checkAndNotifyLowStock, decrementStock } from "../services/stockService.js";
import { assertSlotBookable } from "../services/deliverySlotService.js";
import { getItemDisplayName } from "../utils/orderItemDisplay.js";
import {
    getDeliveryChargeSetting,
    calculateDistanceKm,
    resolveDeliveryCharge
} from "../services/deliveryChargeService.js";
import { sendCustomerCancellationAlertToAdmin, sendCustomerRefundApprovedEmail, sendOrderPlacedEmail } from "../services/emailService.js";
import User from "../models/User.js";

// Helper: Sleep function for delays if needed
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Main Order Placement Logic
 * Handles: Cart Checkout AND Direct Body Items (Flutter App)
 */
export const placeOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const userId = req.userId;
        let { deliveryAddress, paymentMethod, orderType, items: bodyItems, hasEmptyBottles, returnedBottlesCount, pickupTime, useCoins } = req.body;
        const deliverySlot = req.body.deliverySlot || req.body.deliveryslot;

        // Reject a slot whose time has already passed on the requested pickup day
        // (defaults to today if no pickupTime was sent).
        assertSlotBookable(deliverySlot, pickupTime);

        // Payment method: the app supports "Wallet" (prepaid) and "Cash" (Cash on Delivery).
        // COD is intentionally limited to one-time orders — subscriptions must be prepaid.
        const method = paymentMethod || "Wallet";
        if (!["Wallet", "Cash"].includes(method)) {
            throw new Error(`Unsupported payment method "${paymentMethod}". Use "Wallet" or "Cash".`);
        }
        if (method === "Cash" && orderType === "Subscription") {
            throw new Error("Cash on Delivery is only available for one-time orders.");
        }

        // 1. Fetch Items (Source: req.body.items OR Cart DB)
        let cartItems = [];
        let identifiedRetailer = null;

        if (bodyItems && bodyItems.length > 0) {
            // Option A: Use items directly from Request Body
            for (const item of bodyItems) {
                let isLaundryItem = false;
                let product = null;
                
                if (item.priceListId) {
                    product = await PriceList.findById(item.priceListId).session(session);
                    if (product) isLaundryItem = true;
                }
                
                if (!product) {
                    product = await Product.findById(item.product).session(session);
                }
                
                if (!product && !item.priceListId) {
                    product = await PriceList.findById(item.product).session(session);
                    if (product) isLaundryItem = true;
                }
                
                if (!product) throw new Error(`Product or PriceList item not found: ${item.product || item.priceListId}`);
                
                const itemRetailer = isLaundryItem ? product.retailerId : product.retailer;

                cartItems.push({
                    product: product,
                    isLaundryItem,
                    quantity: item.quantity,
                    retailer: itemRetailer
                });
                
                if (!identifiedRetailer) identifiedRetailer = itemRetailer;
            }
        } else {
            // Option B: Fallback to existing Cart Model
            const cart = await Cart.findOne({ user: userId }).populate("items.product").session(session);
            if (!cart || cart.items.length === 0) {
                throw new Error("Cart is empty");
            }
            // Populate dynamically based on itemModel
            for (const item of cart.items) {
                const isLaundryItem = item.itemModel === "PriceList";
                let productDoc;
                if (isLaundryItem) {
                    productDoc = await PriceList.findById(item.product).session(session);
                } else {
                    productDoc = await Product.findById(item.product).session(session);
                }
                if (!productDoc) throw new Error("Cart item product not found");

                const itemRetailer = isLaundryItem ? productDoc.retailerId : productDoc.retailer;

                cartItems.push({
                    product: productDoc,
                    isLaundryItem,
                    quantity: item.quantity,
                    retailer: itemRetailer
                });
            }
            identifiedRetailer = cart.retailer;
        }

        // 1.1 Address handling
        if (!deliveryAddress || Object.keys(deliveryAddress).length === 0) {
            const user = await AppUser.findById(userId).session(session);
            const defaultAddress = user?.addresses?.find(a => a.isDefault);
            if (defaultAddress) {
                deliveryAddress = {
                    fullName: user.fullName,
                    address: defaultAddress.fullAddress,
                    city: defaultAddress.city,
                    state: defaultAddress.state,
                    pincode: defaultAddress.pincode,
                    label: defaultAddress.label,
                    coordinates: defaultAddress.coordinates,
                    floorNumber: defaultAddress.floorNumber ?? 0,
                    hasLift: defaultAddress.hasLift ?? false,
                };
            }
        }

        // 2. Validate Stock and Calculate Total
        let totalAmount = 0;
        let requiredBottlesCount = 0;
        let garmentCount = 0;
        const orderItems = [];
        let primaryServiceType = null;

        const overallServiceType = req.body.serviceType || "Wash & Fold";

        for (const item of cartItems) {
            const quantity = item.quantity;
            const isLaundryItem = item.isLaundryItem;

            const product = item.product;

            if (!isLaundryItem && product.stock < quantity) {
                throw new Error(`Not enough stock for ${product.name}. Available: ${product.stock}kg`);
            }

            const itemRetailer = item.retailer || identifiedRetailer;
            if (!identifiedRetailer) identifiedRetailer = itemRetailer;

            let currentPrice = 0;
            if (isLaundryItem) {
                currentPrice = product.pricePerPiece;
                if (overallServiceType === "Express" || product.serviceType === "Express") {
                    currentPrice += (product.expressPrice || 0);
                }
                garmentCount += quantity;
            } else {
                currentPrice = product.price;
                if (product.requiresBottleDeposit) {
                    requiredBottlesCount += quantity;
                }
            }
            
            totalAmount += currentPrice * quantity;

            orderItems.push({
                itemType: isLaundryItem ? "service" : "product",
                serviceId: isLaundryItem ? product._id : null,
                serviceName: isLaundryItem ? product.serviceType : (product.name || "Product"),
                garmentType: isLaundryItem ? product.garmentType : null,
                product: !isLaundryItem ? product._id : null,
                productName: !isLaundryItem ? product.name : null,
                retailer: itemRetailer,
                quantity: quantity,
                unit: "piece",
                pricePerPiece: isLaundryItem ? product.pricePerPiece : currentPrice,
                price: currentPrice * quantity,
                status: "Received"
            });
        }

        if (!identifiedRetailer) {
            throw new Error("Retailer not identified for items.");
        }

        // 3a. Calculate delivery fee
        let deliveryFee = 0;
        let distanceKm = 0;
        let deliveryChargeOwner = "platform";

        const retailerUser = await User.findById(identifiedRetailer).select("businessDetails.location deliveryChargePermission retailerDeliverySlabs retailerMaxDeliveryKm bottleDepositCharge isBottleDepositEnabled climateCharges floorCharges");
        const vendorCoords = retailerUser?.businessDetails?.location?.coordinates;
        const userCoords = deliveryAddress?.coordinates; // { lat, lng } sent from app

        if (vendorCoords?.lat && vendorCoords?.lng && userCoords?.lat && userCoords?.lng) {
            try {
                distanceKm = await calculateDistanceKm(
                    vendorCoords.lat,
                    vendorCoords.lng,
                    parseFloat(userCoords.lat),
                    parseFloat(userCoords.lng)
                );
                const deliverySetting = await getDeliveryChargeSetting();

                // Use retailer's own slabs if they have permission and slabs are set
                let slabsToUse = deliverySetting.slabs;
                let maxDeliveryKm = deliverySetting.maxDeliveryKm;

                if (retailerUser.deliveryChargePermission && retailerUser.retailerDeliverySlabs?.length > 0) {
                    slabsToUse = retailerUser.retailerDeliverySlabs;
                    deliveryChargeOwner = "retailer";
                    maxDeliveryKm = retailerUser.retailerMaxDeliveryKm || deliverySetting.maxDeliveryKm;
                }

                const result = resolveDeliveryCharge(distanceKm, { ...deliverySetting.toObject(), slabs: slabsToUse, maxDeliveryKm });
                if (!result.deliverable) {
                    throw new Error(`Delivery not available. Distance ${distanceKm} km exceeds maximum ${maxDeliveryKm} km.`);
                }
                deliveryFee = result.charge;
            } catch (err) {
                if (err.message.startsWith("Delivery not available")) throw err;
                console.warn("Delivery fee calculation skipped:", err.message);
            }
        }

        // Calculate Bottle Deposit Fee
        let bottleDepositFee = 0;
        if (retailerUser?.isBottleDepositEnabled === true) {
            let depositCharge = retailerUser?.bottleDepositCharge;
            if (depositCharge === undefined || depositCharge === null) {
                const appSetting = await AppSetting.findOne().session(session);
                depositCharge = appSetting?.bottleDepositCharge ?? 100;
            }
            if (requiredBottlesCount > 0) {
                const hasEmpty = hasEmptyBottles === true || hasEmptyBottles === 'true';
                const returnedCount = hasEmpty ? Math.max(0, parseInt(returnedBottlesCount) || 0) : 0;
                const remainingBottles = Math.max(0, requiredBottlesCount - returnedCount);
                bottleDepositFee = remainingBottles * depositCharge;
            } else {
                bottleDepositFee = depositCharge;
            }
        }

        // Calculate Climate Surge Fees
        let weatherSurgeFee = 0;
        let nightSurgeFee = 0;
        if (retailerUser?.climateCharges) {
            const cc = retailerUser.climateCharges;
            if (cc.isNightSurgeEnabled) {
                const currentHour = new Date().getHours();
                const start = cc.nightStartHour ?? 21;
                const end = cc.nightEndHour ?? 5;
                let isNight = false;
                if (start > end) {
                    isNight = currentHour >= start || currentHour < end;
                } else {
                    isNight = currentHour >= start && currentHour < end;
                }
                if (isNight) {
                    nightSurgeFee = cc.nightCharge || 0;
                }
            }

            if (cc.isWeatherSurgeEnabled && userCoords?.lat && userCoords?.lng) {
                const { getWeatherCondition } = await import("../services/weatherService.js");
                const condition = await getWeatherCondition(userCoords.lat, userCoords.lng);
                if (condition === "Rain" || condition === "Drizzle") {
                    weatherSurgeFee = cc.rainCharge || 0;
                }
            }
        }

        // Calculate Floor Charges
        // Priority: vendor's own config → platform global config
        let floorChargeFee = 0;
        const floorNum = parseInt(req.body.floorNumber ?? deliveryAddress?.floorNumber) || 0;
        const liftAvail = req.body.hasLift !== undefined
            ? (req.body.hasLift === true || req.body.hasLift === 'true')
            : (deliveryAddress?.hasLift === true);
        let effectiveFloorCharges = retailerUser?.floorCharges || {};

        const vendorHasFloorCharge = retailerUser?.floorCharges && retailerUser.floorCharges.isFloorChargeEnabled;

        if (!vendorHasFloorCharge) {
            // Fall back to platform floor charges from AppSetting
            const platformSetting = await AppSetting.findOne().session(session).lean();
            if (platformSetting?.platformFloorCharges?.isFloorChargeEnabled) {
                effectiveFloorCharges = platformSetting.platformFloorCharges;
            }
        }

        if (effectiveFloorCharges.isFloorChargeEnabled && floorNum > 0) {
            const fc = effectiveFloorCharges;
            let baseFloorCharge = 0;
            if (liftAvail) {
                baseFloorCharge = fc.liftCharge || 0;
            } else {
                if (fc.stairSlabs && fc.stairSlabs.length > 0) {
                    const sortedSlabs = [...fc.stairSlabs].sort((a, b) => b.floor - a.floor);
                    const matchedSlab = sortedSlabs.find(s => s.floor <= floorNum);
                    baseFloorCharge = matchedSlab ? matchedSlab.charge : 0;
                }
            }
            // For laundry: calculate multiplier using standard 10 garments per bag load
            const multiplier = requiredBottlesCount > 0 ? requiredBottlesCount : Math.max(1, Math.ceil(garmentCount / 10));
            floorChargeFee = baseFloorCharge * multiplier;
        }

        // 4. Create Order ID (Matches mobile app display format)
        const newOrderId = new mongoose.Types.ObjectId();
        const displayId = `#${newOrderId.toString().slice(-8).toUpperCase()}`;

        // 3. Wallet Coins & Cash Balance Check & Deduction
        let coinsApplied = 0;
        const totalToPay = totalAmount + deliveryFee + bottleDepositFee + weatherSurgeFee + nightSurgeFee + floorChargeFee;

        if (useCoins) {
            const { getCoinsBalance, adjustCoins } = await import("../services/walletCoinsService.js");
            const coinsBalance = await getCoinsBalance(userId);
            const maxUsable = Math.round(totalToPay * 0.5);
            coinsApplied = Math.min(coinsBalance, maxUsable);

            if (coinsApplied > 0) {
                await adjustCoins(userId, coinsApplied, "Debit", "Order Checkout Discount", displayId, null, session);
            }
        }

        const remainingPayment = totalToPay - coinsApplied;

        if (method === "Wallet") {
            const user = await AppUser.findById(userId).session(session);
            if (!user || (user.walletBalance || 0) < remainingPayment) {
                throw new Error(`Insufficient wallet balance. Remaining payment: ₹${remainingPayment} (Total ₹${totalToPay} - coins ₹${coinsApplied}), Current: ₹${user?.walletBalance || 0}`);
            }

            if (remainingPayment > 0) {
                await walletService.adjustBalance(userId, "appUser", remainingPayment, "Debit", "Order Payment", "Order", displayId, session);
            }
        }

        // 4. Commission logic
        const commissionRate = await getCurrentCommissionRate();
        const commissionAmount = parseFloat(((totalAmount * commissionRate) / 100).toFixed(2));

        // Turnaround Estimated time
        let turnaroundHours = 24;
        if (overallServiceType === "Dry Clean") turnaroundHours = 48;
        else if (overallServiceType === "Express") turnaroundHours = 12;
        const estimatedReadyTime = new Date(Date.now() + turnaroundHours * 60 * 60 * 1000);

        // 5. Create Order
        const orderResults = await Order.create([{
            _id: newOrderId,
            orderId: displayId,
            user: userId,
            items: orderItems,
            serviceType: primaryServiceType || "Wash & Fold",
            garmentCount,
            totalAmount,
            deliveryFee,
            distance: distanceKm,
            deliveryChargeOwner,
            deliveryAddress: {
                ...deliveryAddress,
                floorNumber: floorNum,
                hasLift: liftAvail
            },
            paymentMethod: method,
            deliverySlot: deliverySlot || null,
            pickupTime: pickupTime ? new Date(pickupTime) : null,
            paymentStatus: method === "Wallet" ? "Paid" : "Pending",
            coinsApplied,
            cashPaid: remainingPayment,
            orderType: orderType || "One-time",
            commissionRate,
            commissionAmount,
            statusHistory: [{ status: "Pending", changedBy: userId, role: 'user', timestamp: new Date() }],
            hasEmptyBottles: hasEmptyBottles === true || hasEmptyBottles === 'true',
            requiredBottlesCount,
            returnedBottlesCount: hasEmptyBottles === true || hasEmptyBottles === 'true' ? (parseInt(returnedBottlesCount) || 0) : 0,
            bottleDepositFee,
            weatherSurgeFee,
            nightSurgeFee,
            floorChargeFee,
            serviceType: overallServiceType,
            garmentCount,
            estimatedReadyTime
        }], { session });

        const createdOrder = orderResults[0];

        // 6. Update Stock (atomic & conditional)
        for (const item of cartItems) {
            if (item.isLaundryItem) continue;
            const updated = await decrementStock(item.product._id, item.quantity, session);
            if (!updated) {
                throw new Error(`Not enough stock for ${item.product.name}. Please reduce the quantity and try again.`);
            }
        }

        // 7. Clear Cart if it was used
        if (!bodyItems || bodyItems.length === 0) {
            await Cart.findOneAndDelete({ user: userId }, { session });
        }

        await session.commitTransaction();

        // 8. Background Sockets & Notifications
        const populatedOrder = await Order.findById(createdOrder._id)
            .populate("items.product")
            .populate("items.serviceId")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("user", "fullName name phoneNumber phone email");

        await emitOrderUpdate(createdOrder.orderId, "Pending", populatedOrder, identifiedRetailer, userId);

        // Order confirmation email
        if (populatedOrder.user?.email) {
            sendOrderPlacedEmail({
                email: populatedOrder.user.email,
                customerName: populatedOrder.user.fullName || populatedOrder.user.name,
                orderId: createdOrder.orderId,
                items: populatedOrder.items.map(it => ({
                    name: it.product?.name || (it.garmentType ? `${it.garmentType} (${it.serviceName})` : "Laundry Item"),
                    quantity: it.quantity,
                    price: it.price
                })),
                totalAmount,
                deliveryFee,
                paymentMethod: method,
                deliverySlot
            }).catch(err => console.error("Failed to send order placed email:", err.message));
        }
        createNotification(identifiedRetailer.toString(), {
            title: "New Order Received! 💧",
            message: `You have a new order (#${createdOrder._id.toString().slice(-8)}) for ₹${totalAmount}.`,
            type: "Order",
            referenceId: createdOrder._id.toString()
        });

        // Background Check Stock
        for (const item of cartItems) {
            if (item.isLaundryItem) continue;
            checkAndNotifyLowStock(item.product._id).catch(err => console.error("Low stock check failed", err));
        }

        // ─── ADMIN GLOBAL NOTIFICATION ──────────────────
        notifyAdmins({
            title: "Global Order Alert 🛒",
            message: `Order #${createdOrder._id.toString().slice(-6)} placed for ₹${totalAmount}.`,
            type: "Order",
            referenceId: createdOrder._id.toString()
        });

        res.status(201).json({
            success: true,
            message: "Order placed successfully",
            order: {
                ...createdOrder.toObject(),
                deliveryFee,
                distance: distanceKm,
                bottleDepositFee
            }
        });

    } catch (error) {
        if (session && session.inTransaction()) {
            await session.abortTransaction();
        }
        res.status(500).json({ success: false, message: error.message });
    } finally {
        if (session) session.endSession();
    }
};

export const getMyOrders = async (req, res) => {
    try {
        const orders = await Order.find({ user: req.userId })
            .populate("items.product")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("rider", "name phone")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            orders
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getActiveOrders = async (req, res) => {
    try {
        const userId = req.userId;
        const orders = await Order.find({
            user: userId,
            // "Reassigned" is still an active order for the customer (a new vendor will deliver it)
            status: { $in: ["Pending", "Accepted", "Processing", "Preparing", "Shipped", "Out for Delivery", "Rider Assigned", "Rider Accepted", "Reassigned"] }
        })
            .populate("items.product")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("rider", "name phone")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            orders
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getOrdersBySubscription = async (req, res) => {
    try {
        const subscriptionId = req.params.id;
        const orders = await Order.find({ subscriptionId })
            .populate("items.product")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("rider", "name phone")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            orders
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getUserOrderHistory = async (req, res) => {
    try {
        const userId = req.userId;
        const orders = await Order.find({ user: userId })
            .populate("items.product")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("rider", "name phone")
            .sort({ createdAt: -1 });

        const subscriptions = await Subscription.find({ user: userId })
            .populate("service")
            .populate("retailer", "businessDetails.storeDisplayName fullName phoneNumber")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: {
                orders: orders,
                activePlans: subscriptions
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getOrderTracking = async (req, res) => {
    try {
        const orderId = req.params.id;
        let query = { orderId: orderId };
        
        if (mongoose.Types.ObjectId.isValid(orderId)) {
            query = { $or: [{ _id: orderId }, { orderId: orderId }] };
        }

        const order = await Order.findOne(query)
            .populate("items.product")
            .populate("items.retailer", "businessDetails name phone email")
            .populate("rider", "name phone")
            .populate("user", "fullName phoneNumber email")
            .populate("subscriptionId");

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        res.status(200).json({
            success: true,
            order
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const placeSpotOrder = async (req, res) => {
    return placeOrder(req, res);
};

export const updateOrderStatus = async (req, res) => {
    try {
        const { orderId, status } = req.body;
        const order = await Order.findOne({ orderId });
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        
        order.status = status;
        order.statusHistory.push({ status, changedBy: req.userId, role: 'system', timestamp: new Date() });
        await order.save();
        
        res.status(200).json({ success: true, data: order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Bulk process multiple orders for a retailer.
 * Body: { orderIds: ["id1","id2"], status: "Accepted" }
 */
// Alias: getOrderById is the same as getOrderTracking
export const getOrderById = getOrderTracking;

export const handleBulkOrders = async (req, res) => {
    try {
        const retailerId = req.user?.id || req.user?._id || req.userId;
        let { orderIds, status = "Accepted" } = req.body || {};
        if (status === "Accept") status = "Accepted";

        // If no specific IDs provided, find all "Pending" or "Accepted" orders for this retailer
        if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
            const OrderModel = (await import("../models/Order.js")).default;
            const pendingOrders = await OrderModel.find({ 
                "items.retailer": retailerId, 
                status: { $in: ["Pending", "Accepted", "PENDING", "ACCEPTED"] } 
            }).select("_id");
            orderIds = pendingOrders.map(o => o._id);
        }

        if (!orderIds || orderIds.length === 0) {
            return res.status(200).json({ success: true, message: "No pending or accepted orders to process", processed: 0 });
        }

        if (!status) {
            return res.status(400).json({ success: false, message: "status is required" });
        }

        const validStatuses = ["Accepted", "Processing", "Preparing", "Shipped", "Out for Delivery", "Delivered", "Completed", "Cancelled"];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
        }

        // ─── Find riders and their current workloads ───
        let riderWorkloads = [];
        let ridersPoolSource = "online";

        if (status === "Accepted") {
            const RiderModel = (await import("../models/Rider.js")).default;
            
            // Fetch all riders for this retailer regardless of status
            const onlineRiders = await RiderModel.find({ retailer: retailerId });
            ridersPoolSource = "all";

            if (onlineRiders.length > 0) {
                // Count current active orders for each rider in our pool
                riderWorkloads = await Promise.all(onlineRiders.map(async (r) => {
                    const count = await Order.countDocuments({ 
                        rider: r.user, 
                        status: { $in: ["Rider Assigned", "Rider Accepted", "Processing", "Preparing", "Shipped", "Out for Delivery"] } 
                    });
                    return { riderId: r.user.toString(), count };
                }));
            }
        }

        const results = [];
        const errors = [];

        for (const orderId of orderIds) {
            try {
                let query = { orderId };
                if (mongoose.Types.ObjectId.isValid(orderId)) {
                    query = { $or: [{ _id: orderId }, { orderId }] };
                }

                const order = await Order.findOne(query);
                if (!order) {
                    errors.push({ orderId, message: "Order not found" });
                    continue;
                }

                // Auto-Assignment logic (Assigned for Pickup since it's Accepted phase)
                if (status === "Accepted" && riderWorkloads.length > 0) {
                    const minCount = Math.min(...riderWorkloads.map(r => r.count));
                    const candidates = riderWorkloads.filter(r => r.count === minCount);
                    const chosenRider = candidates[Math.floor(Math.random() * candidates.length)];
                    const bestRiderId = chosenRider.riderId;

                    order.status = "Pickup Assigned";
                    order.pickupRiderId = bestRiderId;
                    order.pickupStatus = "Assigned";
                    order.pickupAssignedAt = new Date();
                    order.riderAssignmentStatus = "Pending";

                    order.statusHistory = order.statusHistory || [];
                    order.statusHistory.push({
                        status: "Pickup Assigned",
                        changedBy: retailerId,
                        role: "retailer",
                        timestamp: new Date()
                    });

                    // Update local context for the next order in this loop
                    chosenRider.count++;

                    // Notification
                    createNotification(bestRiderId, {
                        title: `New Pickup Task! 🧺`,
                        message: `You have been assigned to pick up order #${order.orderId.slice(-6).toUpperCase()}.`,
                        type: "Order",
                        referenceId: order._id.toString(),
                        onModel: "User"
                    });
                } else {
                    order.status = status;
                }

                order.statusHistory = order.statusHistory || [];
                order.statusHistory.push({
                    status: order.status,
                    changedBy: retailerId,
                    role: "retailer",
                    timestamp: new Date()
                });
                await order.save();

                // ─── Notifications ──────────────────
                createNotification(order.user?.toString(), {
                    title: `Order Update! ${order.status === 'Delivered' ? '🎉' : '🚚'}`,
                    message: `Your order #${order.orderId.slice(-6).toUpperCase()} is now '${order.status}'.`,
                    type: "Order",
                    referenceId: order._id.toString(),
                    onModel: "AppUser"
                });

                createNotification(retailerId.toString(), {
                    title: `Status Updated ✅`,
                    message: `Order #${order.orderId.slice(-6).toUpperCase()} set to '${order.status}'.`,
                    type: "Order",
                    referenceId: order._id.toString(),
                    onModel: "User"
                });

                // Emit real-time update
                let riderDataToEmit = null;
                if (order.rider) {
                    const User = (await import("../models/User.js")).default;
                    const riderUser = await User.findById(order.rider).select("name");
                    riderDataToEmit = { id: order.rider, name: riderUser?.name || "Rider" };
                }

                emitOrderUpdate(order.orderId, order.status, {
                    orderId: order.orderId,
                    status: order.status,
                    statusHistory: order.statusHistory,
                    rider: riderDataToEmit,
                    riderName: riderDataToEmit?.name
                }, retailerId, order.user?.toString());

                results.push({ orderId: order.orderId, status: order.status });
            } catch (err) {
                errors.push({ orderId, message: err.message });
            }
        }

        res.status(200).json({
            success: true,
            message: `Processed ${results.length} order(s) using ${riderWorkloads.length} ${ridersPoolSource} rider(s).`,
            processed: results.length,
            updated: results,
            failed: errors
        });

    } catch (error) {
        console.error("handleBulkOrders error:", error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── CUSTOMER ORDER CANCELLATION ──────────────────────────────────────────────
// Scenario 1 (Pending):   Instant full refund + stock restore
// Scenario 2 (All other active statuses): Stock restore + email admin + pending refund
export const cancelOrderByCustomer = async (req, res) => {
    try {
        const userId = req.userId;
        const { orderId } = req.params;
        const { reason } = req.body;

        // Find order belonging to this user
        const bareId = String(orderId).replace(/^#/, "");
        const order = await Order.findOne({
            $or: [{ orderId: bareId }, { orderId: `#${bareId}` }, { _id: mongoose.Types.ObjectId.isValid(bareId) ? bareId : null }],
            user: userId
        }).populate("user", "fullName phoneNumber email").populate("items.product", "name").populate("items.retailer", "_id");

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        // Block if already terminal
        const terminalStatuses = ["Delivered", "Completed", "Cancelled"];
        if (terminalStatuses.includes(order.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot cancel an order that is already '${order.status}'.`
            });
        }

        const statusAtCancel = order.status;
        const isScenario1 = order.status === "Pending"; // Instant refund
        const isPrepaid = order.paymentMethod === "Wallet" && order.paymentStatus === "Paid";
        const isPayLaterOrDue = ["PayLater", "Cash"].includes(order.paymentMethod) || order.paymentStatus === "Due";

        // 1. Cancel the order
        order.status = "Cancelled";
        order.cancelledByRole = "customer";
        order.cancelledByUser = userId;
        order.cancelledAt = new Date();
        order.cancelReason = reason || "Cancelled by customer";
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({
            status: "Cancelled",
            changedBy: userId,
            role: "user",
            timestamp: new Date()
        });

        // 2. Restore stock for all items
        for (const item of order.items) {
            const pid = item.product?._id || item.product;
            await Product.updateOne({ _id: pid }, { $inc: { stock: item.quantity } });
        }

        const retailerId = order.items[0]?.retailer?._id || order.items[0]?.retailer;
        const customer = order.user;
        const customerName = customer?.fullName || "Customer";
        const customerPhone = customer?.phoneNumber || "N/A";
        const customerEmail = customer?.email;
        const totalToRefund = 
            (order.totalAmount || 0) + 
            (order.deliveryFee || 0) +
            (order.bottleDepositFee || 0) +
            (order.weatherSurgeFee || 0) +
            (order.nightSurgeFee || 0) +
            (order.floorChargeFee || 0);

        if (isScenario1) {
            // ─── SCENARIO 1: Instant full refund ──────────────────────────
            if (isPrepaid) {
                await walletService.adjustBalance(
                    userId, "appUser", totalToRefund, "Credit",
                    `Instant Refund — Order ${order.orderId} cancelled`,
                    "Order", order._id.toString()
                );
                order.refundStatus = "Refunded";
                order.refundAmount = totalToRefund;
                order.refundedAt = new Date();
                order.paymentStatus = "Refunded";
            } else {
                order.refundStatus = "NotApplicable";
            }
            await order.save();

            // Notify retailer
            if (retailerId) {
                await createNotification(retailerId.toString(), {
                    title: "Order Cancelled by Customer 🚫",
                    message: `Customer cancelled Order #${order.orderId.slice(-6).toUpperCase()} before you accepted it.`,
                    type: "Order",
                    referenceId: order._id.toString()
                });
            }
            // Notify admin
            await notifyAdmins({
                title: "Order Cancelled (Pre-Accept) 🔔",
                message: `${customerName} cancelled Order #${order.orderId.slice(-6).toUpperCase()} (₹${totalToRefund}) before acceptance. Refund auto-processed.`,
                type: "Order",
                referenceId: order._id.toString()
            });
            // Notify customer
            await createNotification(userId, {
                title: "Order Cancelled ✅",
                message: isPrepaid
                    ? `Your order #${order.orderId.slice(-6).toUpperCase()} has been cancelled. ₹${totalToRefund} refunded to your wallet!`
                    : `Your order #${order.orderId.slice(-6).toUpperCase()} has been cancelled.`,
                type: "Order",
                referenceId: order._id.toString(),
                onModel: "AppUser"
            });
            await emitOrderUpdate(order.orderId, "Cancelled", { orderId: order.orderId, status: "Cancelled" }, retailerId, userId);

            return res.status(200).json({
                success: true,
                scenario: "instant_refund",
                message: isPrepaid
                    ? `Order cancelled. ₹${totalToRefund} has been refunded to your wallet instantly.`
                    : "Order cancelled successfully."
            });

        } else {
            // ─── SCENARIO 2: Accepted or beyond — admin approval needed ───
            if (isPrepaid) {
                order.refundStatus = "Pending";
            } else {
                order.refundStatus = "NotApplicable";
            }
            await order.save();

            // Email admin
            sendCustomerCancellationAlertToAdmin({
                customerName,
                customerPhone,
                orderId: order.orderId,
                amount: totalToRefund,
                orderStatus: statusAtCancel,
                reason: reason || "No reason provided",
                cancelledAt: new Date()
            }).catch(err => console.error("Failed to send cancellation alert email:", err.message));

            // Notify retailer
            if (retailerId) {
                await createNotification(retailerId.toString(), {
                    title: "Order Cancelled by Customer 🚫",
                    message: `Customer cancelled Order #${order.orderId.slice(-6).toUpperCase()} (was: ${statusAtCancel}). Reason: ${reason || "N/A"}`,
                    type: "Order",
                    referenceId: order._id.toString()
                });
            }
            // Notify admin
            await notifyAdmins({
                title: "Customer Cancellation — Refund Needed 🔔",
                message: `${customerName} cancelled Order #${order.orderId.slice(-6).toUpperCase()} (₹${totalToRefund}, was: ${statusAtCancel}). Refund approval required.`,
                type: "Order",
                referenceId: order._id.toString()
            });
            // Notify customer
            await createNotification(userId, {
                title: "Order Cancellation Received 🕐",
                message: isPrepaid
                    ? `Your order #${order.orderId.slice(-6).toUpperCase()} is cancelled. Your refund of ₹${totalToRefund} is under admin review.`
                    : `Your order #${order.orderId.slice(-6).toUpperCase()} has been cancelled.`,
                type: "Order",
                referenceId: order._id.toString(),
                onModel: "AppUser"
            });
            await emitOrderUpdate(order.orderId, "Cancelled", { orderId: order.orderId, status: "Cancelled" }, retailerId, userId);

            return res.status(200).json({
                success: true,
                scenario: "pending_approval",
                message: isPrepaid
                    ? `Order cancelled. Your refund of ₹${totalToRefund} is under admin review and will be processed shortly.`
                    : "Order cancelled successfully."
            });
        }

    } catch (error) {
        console.error("cancelOrderByCustomer error:", error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};
