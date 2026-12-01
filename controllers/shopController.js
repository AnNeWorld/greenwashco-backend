import mongoose from "mongoose";
import { createRazorpayOrder, verifyRazorpaySignature } from "../services/razorpayService.js";
import VendorCashLedger from "../models/VendorCashLedger.js";
import User from "../models/User.js";
import Product from "../models/Product.js";
import Service from "../models/Service.js";
import Order from "../models/Order.js";
import AppUser from "../models/AppUser.js";
import Subscription from "../models/Subscription.js";
import { adjustBalance } from "../services/walletService.js";
import { emitOrderUpdate, emitShopStatusUpdate } from "../services/socketService.js";
import { createNotification, notifyAdmins } from "../services/notificationService.js";
import { getCurrentCommissionRate } from "./commissionController.js";
import { checkAndNotifyLowStock, decrementStock } from "../services/stockService.js";
import { assertSlotBookable, getSlotsAvailability } from "../services/deliverySlotService.js";
import { getItemDisplayName } from "../utils/orderItemDisplay.js";
import Warning from "../models/Warning.js";


// Get all approved laundry shops (retailers)
export const getPublicShops = async (req, res) => {
    try {
        const { search = "" } = req.query;

        const query = {
            role: "retailer",
            status: "approved",
            isShopActive: true
        };

        if (search) {
            query.$or = [
                { shopName: { $regex: search, $options: "i" } },
                { "businessDetails.businessName": { $regex: search, $options: "i" } },
                { "businessDetails.storeDisplayName": { $regex: search, $options: "i" } }
            ];
        }

        const shops = await User.find(query)
            .select("name email shopName businessDetails isShopActive isFeatured rating acceptedServiceTypes serviceTurnaroundHours processingCapacityKgPerDay machineCount createdAt")
            .sort({ isFeatured: -1, rating: -1, createdAt: -1 });

        const minimalShops = shops.map(shop => ({
            id: shop._id,
            name: shop.shopName || shop.businessDetails?.storeDisplayName || shop.businessDetails?.businessName || shop.name,
            businessName: shop.businessDetails?.businessName,
            image: shop.businessDetails?.storeImage || "",
            location: shop.businessDetails?.location?.city || "",
            address: shop.businessDetails?.location?.address || "",
            isShopActive: shop.isShopActive ?? true,
            isFeatured: shop.isFeatured ?? false,
            rating: shop.rating || 4.5,
            acceptedServiceTypes: shop.acceptedServiceTypes || ["Wash & Fold"],
            serviceTurnaroundHours: shop.serviceTurnaroundHours || {},
            processingCapacityKgPerDay: shop.processingCapacityKgPerDay || 50,
            machineCount: shop.machineCount || 1,
            deliveryTime: "Same Day",
            deliverySlots: shop.businessDetails?.deliverySlots || [],
            deliverySlotsAvailability: getSlotsAvailability(shop.businessDetails?.deliverySlots || [])
        }));

        res.status(200).json({ success: true, data: minimalShops });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get single shop details
export const getShopDetails = async (req, res) => {
    try {
        const shop = await User.findOne({ _id: req.params.id, role: "retailer", status: "approved" })
            .select("businessDetails name email isShopActive serviceTurnaroundHours");

        if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });

        res.status(200).json({
            success: true,
            data: {
                id: shop._id,
                name: shop.businessDetails?.storeDisplayName || shop.businessDetails?.businessName || shop.name,
                businessName: shop.businessDetails?.businessName,
                image: shop.businessDetails?.storeImage || "",
                address: shop.businessDetails?.location,
                contact: shop.email,
                isShopActive: shop.isShopActive ?? true,
                serviceTurnaroundHours: shop.serviceTurnaroundHours || {},
                deliverySlots: shop.businessDetails?.deliverySlots || [],
                // Per-slot availability for today (clients render greyed-out chips, no clock math)
                deliverySlotsAvailability: getSlotsAvailability(shop.businessDetails?.deliverySlots || [])
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ── GET /shops/:shopId/charge-rates ─────────────────────────────────────────
// Returns all charge RATES for a shop in one call so the Flutter app can
// show estimated costs early (before the full delivery-charge calculation).
export const getShopChargeRates = async (req, res) => {
    try {
        const vendor = await User.findById(req.params.shopId)
            .select("isBottleDepositEnabled bottleDepositCharge floorCharges climateCharges")
            .lean();

        if (!vendor) {
            return res.status(404).json({ success: false, message: "Shop not found" });
        }

        const AppSettingModel = (await import("../models/AppSetting.js")).default;
        const platformSetting = await AppSettingModel.findOne().lean();

        // Bottle deposit rates
        const bottleDeposit = {
            isEnabled: vendor.isBottleDepositEnabled === true,
            chargePerBottle: Number(vendor.bottleDepositCharge) ||
                Number(platformSetting?.bottleDepositCharge) || 0,
        };

        // Floor charges (vendor → platform fallback)
        let floorChargesConfig = vendor.floorCharges || null;
        if (!floorChargesConfig?.isFloorChargeEnabled && platformSetting?.platformFloorCharges?.isFloorChargeEnabled) {
            floorChargesConfig = platformSetting.platformFloorCharges;
        }
        const floorCharges = {
            isFloorChargeEnabled: floorChargesConfig?.isFloorChargeEnabled === true,
            liftCharge: Number(floorChargesConfig?.liftCharge) || 0,
            stairSlabs: (floorChargesConfig?.stairSlabs || []).map(s => ({
                floor: Number(s.floor),
                charge: Number(s.charge),
            })),
        };

        // Night surge rates
        const cc = vendor.climateCharges || {};
        const nightSurge = {
            isEnabled: cc.isNightSurgeEnabled === true,
            startHour: cc.nightStartHour ?? 21,
            endHour: cc.nightEndHour ?? 5,
            charge: Number(cc.nightCharge) || 0,
        };

        // Weather surge rates
        const weatherSurge = {
            isEnabled: cc.isWeatherSurgeEnabled === true,
            charge: Number(cc.rainCharge) || 0,
        };

        return res.status(200).json({
            success: true,
            chargeRates: { bottleDeposit, floorCharges, nightSurge, weatherSurge },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get a shop's floor charge configuration (dedicated endpoint — config only, no fee calculation)
export const getShopFloorCharges = async (req, res) => {
    try {
        // Fetch all charge-config fields in one DB query
        const vendor = await User.findById(req.params.shopId)
            .select("floorCharges isBottleDepositEnabled bottleDepositCharge climateCharges")
            .lean();

        if (!vendor) {
            return res.status(404).json({ success: false, message: "Shop not found" });
        }

        const AppSettingModel = (await import("../models/AppSetting.js")).default;
        const platformSetting = await AppSettingModel.findOne().lean();

        // Floor charges — vendor config, fall back to platform if vendor hasn't set one
        let floorChargesConfig = vendor.floorCharges || null;
        if (!floorChargesConfig?.isFloorChargeEnabled && platformSetting?.platformFloorCharges?.isFloorChargeEnabled) {
            floorChargesConfig = platformSetting.platformFloorCharges;
        }
        const floorCharges = {
            isFloorChargeEnabled: floorChargesConfig?.isFloorChargeEnabled === true,
            liftCharge: Number(floorChargesConfig?.liftCharge) || 0,
            stairSlabs: (floorChargesConfig?.stairSlabs || []).map(s => ({
                floor: Number(s.floor),
                charge: Number(s.charge),
            })),
        };

        // Bottle deposit — vendor config, fall back to platform charge amount
        const bottleDeposit = {
            isEnabled: vendor.isBottleDepositEnabled === true,
            chargePerBottle: Number(vendor.bottleDepositCharge) || Number(platformSetting?.bottleDepositCharge) || 0,
        };

        // Climate charges
        const cc = vendor.climateCharges || {};
        const nightSurge = {
            isEnabled: cc.isNightSurgeEnabled === true,
            startHour: cc.nightStartHour ?? 21,
            endHour: cc.nightEndHour ?? 5,
            charge: Number(cc.nightCharge) || 0,
        };
        const weatherSurge = {
            isEnabled: cc.isWeatherSurgeEnabled === true,
            charge: Number(cc.rainCharge) || 0,
        };

        return res.status(200).json({
            success: true,
            // Top-level floorCharges kept for backwards compat with older app versions
            floorCharges,
            // Full charge config — same shape as /charge-rates so the app can use
            // either endpoint to populate all charge rates in one call
            chargeRates: { floorCharges, bottleDeposit, nightSurge, weatherSurge },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get a shop's bottle deposit config (dedicated endpoint — config only, not the per-order fee)
export const getShopBottleDeposit = async (req, res) => {
    try {
        const vendor = await User.findById(req.params.shopId)
            .select("isBottleDepositEnabled bottleDepositCharge")
            .lean();

        if (!vendor) {
            return res.status(404).json({ success: false, message: "Shop not found" });
        }

        return res.status(200).json({
            success: true,
            bottleDeposit: {
                isEnabled: vendor.isBottleDepositEnabled === true,
                chargePerBottle: Number(vendor.bottleDepositCharge) || 0,
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get a shop's delivery slots with live availability (cheap refresh for the app)
export const getShopSlots = async (req, res) => {
    try {
        const shop = await User.findOne({ _id: req.params.id, role: "retailer", status: "approved" })
            .select("businessDetails.deliverySlots");
        if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });

        const slots = shop.businessDetails?.deliverySlots || [];
        // Optional ?date=YYYY-MM-DD to check availability for a future delivery date
        const availability = getSlotsAvailability(slots, req.query.date);
        res.status(200).json({ success: true, data: availability });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get products for a specific shop
export const getShopProducts = async (req, res) => {
    try {
        const products = await Product.find({ retailer: req.params.shopId, status: "Published" })
            .populate("category", "name").sort({ createdAt: -1 });
        // Laundry services have no physical stock — always mark In Stock
        const normalized = products.map(p => {
            const obj = p.toObject();
            obj.stockStatus = "In Stock";
            obj.stock = 1;
            return obj;
        });
        res.status(200).json({ success: true, data: normalized });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Toggle Shop status
export const toggleShopStatus = async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).send("Retailer not found");
        user.isShopActive = !user.isShopActive;
        await user.save();
        await emitShopStatusUpdate(user._id, user.isShopActive);
        res.status(200).json({ success: true, isShopActive: user.isShopActive });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Finalize order weight
export const finalizeOrderWeight = async (req, res) => {
    try {
        const { orderId, itemId, actualWeight } = req.body;
        const order = await Order.findOne({ orderId });
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        const item = order.items.id(itemId);
        if (!item) return res.status(404).json({ success: false, message: "Item not found" });

        const originalPrice = item.price; // item.price is already unit_price * quantity
        const actualPrice = (item.price / (item.quantity || 1)) * (actualWeight / 1);
        const diff = originalPrice - actualPrice;

        item.deliveredWeight = actualWeight;
        await order.save();

        if (diff > 0) {
            await adjustBalance(order.user, "appUser", diff, "Credit", `Refund for weight variation ${orderId}`, "System Adjustment", orderId);
        }

        await emitOrderUpdate(orderId, "Weight Finalized", { orderId, itemId, actualWeight, actualPrice }, req.user.id);
        res.status(200).json({ success: true, diff, newPrice: actualPrice });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Dashboard Stats
export const getRetailerDashboardStats = async (req, res) => {
    try {
        const retailerId = req.user.id;
        const orders = await Order.find({ "items.retailer": retailerId });
        let totalRevenue = 0;
        let totalOrders = orders.length;
        const customerIds = new Set();
        let newOrdersCount = 0;
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);

        orders.forEach(order => {
            customerIds.add(order.user.toString());
            if (new Date(order.createdAt) >= yesterday) newOrdersCount++;
            order.items.forEach(item => {
                if (item.retailer.toString() === retailerId) {
                    totalRevenue += item.price || 0; // item.price is already line total
                }
            });
        });

        const activeProducts = await Product.countDocuments({ retailer: retailerId, status: "Published" });
        const recentOrders = await Order.find({ "items.retailer": retailerId })
            .select("orderId user createdAt items status statusHistory").populate("user", "fullName")
            .sort({ createdAt: -1 }).limit(10);

        const recentActivities = [];
        recentOrders.forEach(o => {
            recentActivities.push({
                id: `new_${o._id}`, type: 'order_new', title: 'New Order Received',
                message: `Order #${o.orderId.slice(-6).toUpperCase()} from ${o.user?.fullName || 'Customer'}`,
                timestamp: o.createdAt, status: 'info'
            });
        });

        // Generate Chart Data (Last 7 Days)
        const chartData = [];
        for (let i = 6; i >= 0; i--) {
            const date = new Date();
            date.setDate(date.getDate() - i);
            const dateStr = date.toLocaleDateString('en-IN', { weekday: 'short' });

            // Calculate sales for this retailer on this day
            let dailySales = 0;
            orders.forEach(order => {
                const orderDate = new Date(order.createdAt);
                if (orderDate.toDateString() === date.toDateString()) {
                    order.items.forEach(item => {
                        if (item.retailer.toString() === retailerId) {
                            dailySales += (item.price || 0); // item.price is already line total
                        }
                    });
                }
            });

            chartData.push({ name: dateStr, sales: dailySales });
        }

        res.status(200).json({
            success: true,
            data: {
                stats: {
                    totalRevenue,
                    totalOrders,
                    newOrders: newOrdersCount,
                    activeProducts,
                    totalCustomers: customerIds.size,
                    isShopActive: (await User.findById(retailerId)).isShopActive
                },
                recentActivities: recentActivities.slice(0, 10),
                chartData
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

import Payout from "../models/Payout.js";

export const getRetailerRevenueStats = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const { range, startDate, endDate } = req.query;

        // Base query for orders: must belong to retailer and be finalized
        const baseQuery = {
            "items.retailer": retailerId,
            status: { $in: ["Delivered", "Completed"] }
        };

        // Time Filter logic
        let dateFilter = {};
        const now = new Date();

        if (range === 'today') {
            const start = new Date(now.setHours(0, 0, 0, 0));
            dateFilter = { createdAt: { $gte: start } };
        } else if (range === 'yesterday') {
            const start = new Date(now.setDate(now.getDate() - 1));
            start.setHours(0, 0, 0, 0);
            const end = new Date(start);
            end.setHours(23, 59, 59, 999);
            dateFilter = { createdAt: { $gte: start, $lte: end } };
        } else if (range === 'week') {
            const start = new Date(now.setDate(now.getDate() - 7));
            dateFilter = { createdAt: { $gte: start } };
        } else if (range === 'month') {
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            dateFilter = { createdAt: { $gte: start } };
        } else if (range === 'custom' && startDate && endDate) {
            dateFilter = { createdAt: { $gte: new Date(startDate), $lte: new Date(endDate) } };
        }

        // Apply date filter to specifically range-based stats
        const filteredQuery = { ...baseQuery, ...dateFilter };

        // 1. Fetch Lifetime Orders (for Available Balance & Lifetime Gross)
        const lifetimeOrders = await Order.find(baseQuery);

        // 2. Fetch Filtered Orders (for "Estimated Earnings" of the current range)
        const rangeOrders = await Order.find(filteredQuery);

        // Helper to sum gross and commission from a list of orders
        const calculateStats = (orderList) => {
            let gross = 0;
            let commission = 0;
            let prepaidGross = 0;
            orderList.forEach(order => {
                let orderGross = 0;
                order.items.forEach(item => {
                    if (item.retailer && item.retailer.toString() === retailerId.toString()) {
                        orderGross += item.price || 0;
                    }
                });
                if (orderGross > 0) {
                    const rate = order.commissionRate || 0;
                    const comm = parseFloat(((orderGross * rate) / 100).toFixed(2));
                    commission += comm;

                    const extraFees = (order.bottleDepositFee || 0) +
                                      (order.weatherSurgeFee || 0) +
                                      (order.nightSurgeFee || 0) +
                                      (order.floorChargeFee || 0) +
                                      (order.deliveryChargeOwner === "retailer" ? (order.deliveryFee || 0) : 0);

                    gross += orderGross + extraFees;
                    
                    // "Due" paymentStatus means the platform never received the funds, so treat as cash regardless of method
                    const isPrepaid = ["Wallet", "Razorpay"].includes(order.paymentMethod) && order.paymentStatus !== "Due";
                    if (isPrepaid) {
                        prepaidGross += orderGross + extraFees;
                    }
                }
            });
            return { gross, commission, net: gross - commission, prepaidGross };
        };

        const lifetime = calculateStats(lifetimeOrders);
        const currentRangeStats = calculateStats(rangeOrders);

        // 3. Payouts and Cash Settlements Logic
        const payouts = await Payout.find({ retailer: retailerId, status: { $in: ['Pending', 'Approved', 'Paid'] } });
        const totalRequestedPayouts = payouts.reduce((sum, p) => sum + p.amount, 0);

        const settledPayouts = await Payout.find({ retailer: retailerId, status: 'Approved' });
        const totalSettled = settledPayouts.reduce((sum, p) => sum + p.amount, 0);

        const settledDeposits = await CashSettlement.find({ vendor: retailerId, status: "Settled" });
        const totalCashDeposits = settledDeposits.reduce((sum, d) => sum + d.amount, 0);

        // Formula: (Lifetime Prepaid Gross - Lifetime Total Commission) + Total Approved Cash Deposits - Total Requested Payouts
        const rawBalance = (lifetime.prepaidGross - lifetime.commission) + totalCashDeposits - totalRequestedPayouts;
        const availableBalance = Math.max(0, rawBalance).toFixed(2);

        // 4. Get Current Active Commission Rate (for display)
        const activeRate = await getCurrentCommissionRate();

        res.status(200).json({
            success: true,
            data: {
                availableBalance,
                estimatedEarnings: Math.max(0, currentRangeStats.net).toFixed(2), // This reflects the net for the selected range
                totalSettled: totalSettled.toFixed(2),
                totalEarnings: lifetime.net.toFixed(2), // Net Lifetime
                totalGrossEarnings: lifetime.gross.toFixed(2),
                totalCommissionDeducted: lifetime.commission.toFixed(2),
                commissionRate: activeRate
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getRetailerCustomers = async (req, res) => {
    try {
        const retailerId = req.user._id;

        // Fetch all orders for this retailer to build customer history
        const orders = await Order.find({ "items.retailer": retailerId })
            .populate("user", "fullName email phoneNumber profilePicture createdAt isManual isBlocked addresses")
            .sort({ createdAt: 1 });

        const customerMap = new Map();
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        let newCustomersCount = 0;
        let repeatCustomersCount = 0;

        orders.forEach(o => {
            if (!o.user) return;
            const cId = o.user._id.toString();

            if (!customerMap.has(cId)) {
                // Determine if this is a new customer (joined in last 7 days)
                const isNew = new Date(o.user.createdAt) >= sevenDaysAgo;
                if (isNew) newCustomersCount++;

                customerMap.set(cId, {
                    user: o.user,
                    orderCount: 1,
                    totalSpend: o.totalAmount || 0,
                    dueBalance: o.paymentStatus === 'Due' ? (o.totalAmount || 0) : 0,
                    lastOrderDate: o.createdAt,
                    orders: [o]
                });
            } else {
                const entry = customerMap.get(cId);
                if (entry.orderCount === 1) repeatCustomersCount++;
                entry.orderCount++;
                entry.totalSpend += o.totalAmount || 0;
                if (o.paymentStatus === 'Due') entry.dueBalance += (o.totalAmount || 0);
                entry.lastOrderDate = o.createdAt;
                entry.orders.push(o);
            }
        });

        // Also fetch any manual customers added by this retailer directly
        const manualCustomers = await AppUser.find({ addedByRetailer: retailerId, isManual: true });

        manualCustomers.forEach(user => {
            const cId = user._id.toString();
            if (!customerMap.has(cId)) {
                // Customer has no orders yet, but exists
                customerMap.set(cId, {
                    user: user,
                    orderCount: 0,
                    totalSpend: 0,
                    dueBalance: 0,
                    lastOrderDate: null,
                    orders: []
                });
            }
        });

        let activeCustomersCount = 0;
        let outstandingTotalAmount = 0;

        const customers = Array.from(customerMap.values()).map(({ user, orderCount, totalSpend, dueBalance, lastOrderDate, orders }) => {
            if (lastOrderDate && new Date(lastOrderDate) >= thirtyDaysAgo) activeCustomersCount++;
            outstandingTotalAmount += dueBalance;

            const firstAddress = user.addresses?.[0];
            const addressStr = firstAddress
                ? [firstAddress.label, firstAddress.city].filter(Boolean).join(', ') || firstAddress.fullAddress || null
                : null;

            return {
                id: user._id,
                name: user.fullName || "Customer",
                email: user.email || "N/A",
                phone: user.phoneNumber || "N/A",
                image: user.profilePicture || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName || 'C')}&background=random`,
                orderCount,
                spend: totalSpend.toFixed(2),
                balance: dueBalance.toFixed(2),
                status: orderCount > 5 ? "VIP" : (new Date(user.createdAt) >= sevenDaysAgo ? "New" : "Active"),
                lastOrder: lastOrderDate,
                orderIds: orders.map(o => o.orderId).reverse(),
                memberSince: user.createdAt,
                address: addressStr,
                addresses: user.addresses || [],
                isManual: user.isManual || false,
                isBlocked: user.isBlocked || false,
            };
        });

        // Generate Chart Data (Last 7 Days)
        const chartData = [];
        for (let i = 6; i >= 0; i--) {
            const date = new Date();
            date.setDate(date.getDate() - i);
            const dateStr = date.toLocaleDateString('en-IN', { weekday: 'short' });

            // Count unique customers who placed an order on this day
            const uniquePurchasers = new Set();
            orders.forEach(order => {
                if (new Date(order.createdAt).toDateString() === date.toDateString()) {
                    uniquePurchasers.add(order.user._id.toString());
                }
            });

            chartData.push({ name: dateStr, customers: uniquePurchasers.size });
        }

        const totalCustomers = customerMap.size;
        const repeatPercentage = totalCustomers > 0
            ? `${Math.round((repeatCustomersCount / totalCustomers) * 100)}%`
            : "0%";

        res.status(200).json({
            success: true,
            data: {
                customers,
                stats: {
                    totalCustomers,
                    newCustomers: newCustomersCount,
                    repeatPercentage,
                    activeCustomers: activeCustomersCount,
                    inactiveCustomers: totalCustomers - activeCustomersCount,
                    outstandingTotal: outstandingTotalAmount.toFixed(2)
                },
                chartData
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Order.serviceType uses "Express" while Service.serviceType uses "Express Wash" — reconcile at the boundary.
const toOrderServiceType = (serviceType) => serviceType === "Express Wash" ? "Express" : serviceType;

export const createManualOrder = async (req, res) => {
    try {
        const {
            customerId,
            items,
            paymentStatus = "Pending",
            totalAmount: providedTotal,
            paymentMethod = "Cash",
            deliveryAddress,
            deliverySlot,
            deliveryFee = 0,
            weatherSurgeFee = 0,
            nightSurgeFee = 0,
            floorChargeFee = 0,
            floorNumber = 0,
            hasLift = false
        } = req.body;
        const retailerId = req.user._id;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "No items provided" });
        }

        // Reject a slot whose time has already passed today (manual orders deliver today)
        assertSlotBookable(deliverySlot);

        // Items with no "type" default to "service" for backward compatibility.
        const serviceLines = items.filter(i => i.type !== "product" && i.type !== "charge");
        const productLines = items.filter(i => i.type === "product");
        const chargeLines = items.filter(i => i.type === "charge");

        if (serviceLines.length === 0) {
            return res.status(400).json({ success: false, message: "Add at least one service to this order" });
        }

        // Fetch this retailer's services/products to verify existence, ownership, and get current prices
        const serviceIds = serviceLines.map(i => i.serviceId);
        const services = await Service.find({ _id: { $in: serviceIds }, retailer: retailerId });

        const productIds = productLines.map(i => i.productId);
        const products = productIds.length
            ? await Product.find({ _id: { $in: productIds }, retailer: retailerId })
            : [];

        let calculatedTotal = 0;

        const mappedServiceItems = serviceLines.map(item => {
            const service = services.find(s => s._id.toString() === item.serviceId);
            if (!service) throw new Error(`Service with ID ${item.serviceId} not found`);

            // Pricing logic determined by service.pricingType
            const pricingType = service.pricingType || (service.pricePerKg > 0 ? "WEIGHT" : "PIECE");
            let unit = item.unit || "piece";
            if (pricingType === "WEIGHT") unit = "kg";
            else if (pricingType === "PIECE") unit = "piece";
            else if (pricingType === "PAIR") unit = "pair";
            else if (pricingType === "FIXED") unit = "fixed";

            const quantity = Number(item.quantity) || 0;
            if (quantity <= 0) throw new Error(`Invalid quantity for "${service.name}"`);

            let unitPrice = service.rate;
            if (!unitPrice) {
                unitPrice = unit === "kg" ? service.pricePerKg : service.pricePerPiece;
            }
            if (!unitPrice || unitPrice <= 0) {
                throw new Error(`"${service.name}" doesn't have a price/rate set`);
            }

            const itemTotal = unitPrice * quantity;
            calculatedTotal += itemTotal;

            return {
                itemType: "service",
                serviceId: service._id,
                serviceName: service.name,
                garmentType: service.serviceType,
                quantity,
                unit,
                pricePerPiece: (unit === "piece" || unit === "pair" || unit === "fixed") ? unitPrice : 0,
                pricePerKg: unit === "kg" ? unitPrice : 0,
                price: itemTotal,
                retailer: retailerId,
                status: "Received"
            };
        });

        const mappedProductItems = productLines.map(item => {
            const product = products.find(p => p._id.toString() === item.productId);
            if (!product) throw new Error(`Product with ID ${item.productId} not found`);

            const quantity = Number(item.quantity) || 0;
            if (quantity <= 0) throw new Error(`Invalid quantity for "${product.name}"`);

            if (product.stock < quantity) {
                throw new Error(
                    product.stock <= 0
                        ? `"${product.name}" is out of stock. Restock before placing this order.`
                        : `Not enough stock for "${product.name}". Only ${product.stock} available.`
                );
            }

            const itemTotal = product.price * quantity;
            calculatedTotal += itemTotal;

            return {
                itemType: "product",
                product: product._id,
                productName: product.name,
                quantity,
                unit: "piece",
                price: itemTotal,
                retailer: retailerId,
                status: "Received"
            };
        });

        const mappedChargeItems = chargeLines.map(item => {
            const label = (item.label || "").toString().trim();
            const amount = Number(item.amount) || 0;
            if (!label) throw new Error("A service charge needs a label");
            if (amount <= 0) throw new Error(`Invalid amount for charge "${label || 'Service Charge'}"`);

            calculatedTotal += amount;

            return {
                itemType: "charge",
                chargeLabel: label,
                quantity: 1,
                unit: "piece",
                price: amount,
                retailer: retailerId,
                status: "Received"
            };
        });

        const mappedItems = [...mappedServiceItems, ...mappedProductItems, ...mappedChargeItems];

        const garmentCount = mappedServiceItems.filter(i => i.unit === "piece" || i.unit === "pair" || i.unit === "fixed").reduce((sum, i) => sum + i.quantity, 0);
        const orderWeightKg = mappedServiceItems.filter(i => i.unit === "kg").reduce((sum, i) => sum + i.quantity, 0);

        const orderId = `ORD-MAN-${Date.now()}`;
        const order = await Order.create({
            orderId,
            user: customerId,
            items: mappedItems,
            totalAmount: providedTotal || calculatedTotal,
            paymentMethod,
            paymentStatus,
            status: "Accepted",
            isManual: true,
            serviceType: toOrderServiceType(mappedServiceItems[0].garmentType),
            garmentCount,
            orderWeightKg,
            deliverySlot: deliverySlot || "Standard",
            deliveryAddress: typeof deliveryAddress === 'string' ? {
                address: deliveryAddress,
                floorNumber: parseInt(floorNumber) || 0,
                hasLift: hasLift === true || hasLift === 'true'
            } : {
                ...deliveryAddress,
                floorNumber: parseInt(floorNumber) || 0,
                hasLift: hasLift === true || hasLift === 'true'
            },
            deliveryFee,
            weatherSurgeFee,
            nightSurgeFee,
            floorChargeFee,
            statusHistory: [{
                status: "Accepted",
                changedBy: retailerId,
                role: 'retailer',
                timestamp: new Date()
            }]
        });

        await emitOrderUpdate(orderId, "Accepted", order, retailerId, customerId);

        createNotification(retailerId.toString(), {
            title: "Manual Order Created! 💧",
            message: `Manual order #${orderId.slice(-6)} for ₹${order.totalAmount} has been recorded.`,
            type: "Order",
            referenceId: order._id.toString()
        });

        // ─── ADMIN GLOBAL NOTIFICATION ──────────────────
        notifyAdmins({
            title: "Global Manual Order 📝",
            message: `Manual order #${orderId.slice(-6)} recorded for ₹${order.totalAmount}.`,
            type: "Order",
            referenceId: order._id.toString()
        });

        // Update stock for any product line items (atomic & conditional), alert if low
        for (const item of mappedProductItems) {
            await decrementStock(item.product, item.quantity);
            checkAndNotifyLowStock(item.product).catch(err => console.error("Low stock check failed", err));
        }

        // Handle wallet transactions based on payment status
        const finalAmount = providedTotal || calculatedTotal;

        if (paymentStatus === "Paid") {
            // Option 1: First add the money to their wallet (Credit) to record cash collected
            await adjustBalance(
                customerId,
                "appUser",
                finalAmount,
                "Credit",
                "Cash Paid to Vendor",
                "System Adjustment",
                order._id.toString(),
                null,
                true
            ).catch(err => console.error("Failed to credit wallet for cash payment", err));

            // Increase vendor's cash in hand
            await User.findByIdAndUpdate(retailerId, {
                $inc: { cashInHand: finalAmount }
            });
            await VendorCashLedger.create({
                vendor: retailerId,
                amount: finalAmount,
                type: "Collected",
                description: `Manual Order Cash Collection`,
                referenceId: order._id.toString()
            });

            // NOTE: We DO NOT debit the order amount here. It will be debited when the rider marks it "Delivered".
        } else {
            // Due (Credit) - Deduct from customer's wallet immediately (allows negative)
            await adjustBalance(
                customerId,
                "appUser",
                finalAmount,
                "Debit",
                "Order Payment (Credit/Due via Vendor)",
                "Order",
                order._id.toString(),
                null,
                true
            ).catch(err => console.error("Failed to deduct wallet for manual order", err));
        }

        res.status(201).json({ success: true, data: order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getRetailerOrders = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const { customerId, statusFilter, page = 1, limit = 10 } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);

        // Include orders this vendor currently owns, PLUS orders reassigned away from
        // them (so the old vendor still sees the order they failed — rendered red).
        const query = { $or: [{ "items.retailer": retailerId }, { reassignedFrom: retailerId }] };
        if (customerId) query.user = customerId;

        if (statusFilter === "Pending") {
            query.status = { $in: ['Pending', 'Accepted', 'Processing', 'Preparing', 'Shipped', 'Out for Delivery', 'Rider Assigned', 'Rider Accepted', 'Reassigned'] };
        } else if (statusFilter === "Completed") {
            query.status = { $in: ['Delivered', 'Completed'] };
        }

        // Get total count for pagination
        const totalItemsCount = await Order.countDocuments(query);
        const totalPages = Math.ceil(totalItemsCount / parseInt(limit));

        const orders = await Order.find(query)
            .populate("items.product", "name image price requiresBottleDeposit")
            .populate("items.serviceId", "name category")
            .populate("rider", "name phone")
            .populate("pickupRiderId", "name phone")
            .populate("deliveryRiderId", "name phone")
            .populate("user", "fullName name phoneNumber phone")
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        // Get overall stats (including non-paginated status counts)
        // We use a separate query for stats that IGNORES the statusFilter to keep cards global
        const statsQuery = { "items.retailer": retailerId };
        if (customerId) statsQuery.user = customerId;
        const allOrdersForStats = await Order.find(statsQuery).select("status totalAmount items");
        let pendingOrders = 0;
        let completedOrders = 0;
        let totalRevenue = 0;

        allOrdersForStats.forEach(order => {
            let retailerOrderTotal = 0;
            const retailerItems = order.items.filter(item => item.retailer && item.retailer.toString() === retailerId.toString());
            retailerItems.forEach(item => {
                retailerOrderTotal += (item.price || 0);
            });
            totalRevenue += retailerOrderTotal;

            const status = order.status;
            if (['Pending', 'Accepted', 'Processing', 'Preparing', 'Shipped', 'Out for Delivery', 'Rider Assigned', 'Rider Accepted', 'Reassigned'].includes(status)) {
                pendingOrders++;
            } else if (status === 'Delivered' || status === 'Completed') {
                completedOrders++;
            }
        });

        const formattedOrders = orders.map(order => {
            let retailerOrderTotal = 0;
            let productNames = [];
            // Order this vendor was reassigned OFF of: they no longer own any items,
            // so show all items (read-only, rendered red) instead of an empty row.
            const reassignedAway = !!order.reassignedFrom
                && order.reassignedFrom.toString() === retailerId.toString()
                && !order.items.some(i => i.retailer && i.retailer.toString() === retailerId.toString());

            const displayItems = reassignedAway
                ? order.items
                : order.items.filter(item => item.retailer && item.retailer.toString() === retailerId.toString());

            let requiredBottlesCount = 0;
            displayItems.forEach(item => {
                retailerOrderTotal += (item.price || 0);
                productNames.push(`${item.quantity}x ${getItemDisplayName(item)}`);
                if (item.product && item.product.requiresBottleDeposit) {
                    requiredBottlesCount += item.quantity || 0;
                }
            });

            const returnedCount = order.hasEmptyBottles ? (order.returnedBottlesCount || 0) : 0;
            const newBottlesCount = Math.max(0, requiredBottlesCount - returnedCount);

            const status = order.status;
            const orderDate = order.createdAt ? new Date(order.createdAt) : new Date();
            const formattedDate = isNaN(orderDate.getTime())
                ? "Date Pending"
                : orderDate.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true }).replace(/\//g, "-");

            return {
                _id: order._id,
                id: `#${order._id.toString().slice(-8).toUpperCase()}`,
                orderId: order.orderId, // the canonical stored display id (use this for status/assign-rider)
                product: productNames.join(", ") || "Order Items",
                date: formattedDate,
                price: retailerOrderTotal > 0 ? retailerOrderTotal.toFixed(2) : (order.totalAmount ? order.totalAmount.toFixed(2) : "0.00"),
                payment: order.paymentStatus || "Pending",
                paymentMethod: order.paymentMethod || "Wallet",
                status: status || "Pending",
                orderType: order.orderType || (order.orderId?.startsWith("SUB-") ? "Subscription" : "One-time"),
                rider: order.rider ? {
                    id: order.rider._id,
                    name: order.rider.name || "Delivery Partner",
                    phone: order.rider.phone || ""
                } : null,
                pickupRider: order.pickupRiderId ? {
                    id: order.pickupRiderId._id,
                    name: order.pickupRiderId.name || "Pickup Partner",
                    phone: order.pickupRiderId.phone || ""
                } : null,
                deliveryRider: order.deliveryRiderId ? {
                    id: order.deliveryRiderId._id,
                    name: order.deliveryRiderId.name || "Delivery Partner",
                    phone: order.deliveryRiderId.phone || ""
                } : null,
                statusHistory: order.statusHistory || [],
                items: displayItems,
                user: order.user,
                deliveryAddress: order.deliveryAddress,
                deliverySlot: order.deliverySlot || null,
                createdAt: order.createdAt || new Date(),
                refundStatus: order.refundStatus || "None",
                hasEmptyBottles: order.hasEmptyBottles || false,
                returnedBottlesCount: order.returnedBottlesCount || 0,
                newBottlesCount,
                bottleDepositFee: order.bottleDepositFee || 0,
                weatherSurgeFee: order.weatherSurgeFee || 0,
                nightSurgeFee: order.nightSurgeFee || 0,
                floorChargeFee: order.floorChargeFee || 0,
                deliveryFee: order.deliveryFee || 0,
                serviceType: order.serviceType || "",
                garmentCount: order.garmentCount || 0,
                // Dual-status fields for the laundry workflow
                pickupStatus: order.pickupStatus || "Pending",
                deliveryStatus: order.deliveryStatus || "Pending",
                pickupRiderId: order.pickupRiderId || null,
                deliveryRiderId: order.deliveryRiderId || null,
                // Flag for the old vendor's UI to render the lost order in red (read-only)
                reassignedAway
            };
        });

        res.status(200).json({
            success: true,
            data: {
                orders: formattedOrders,
                pagination: {
                    totalOrders: totalItemsCount,
                    totalPages,
                    currentPage: parseInt(page),
                    limit: parseInt(limit)
                },
                stats: {
                    totalOrders: allOrdersForStats.length,
                    pendingOrders,
                    completedOrders,
                    totalRevenue: totalRevenue.toFixed(2),
                    avgOrderValue: allOrdersForStats.length > 0 ? (totalRevenue / allOrdersForStats.length).toFixed(2) : "0"
                }
            }
        });
    } catch (error) {
        console.error("❌ getRetailerOrders Error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Pending Subscription Orders (drives the dashboard "fulfil your subs" popup) ──
// Returns EVERY subscription order for this retailer that is still actionable
// (not yet Delivered / Completed / Cancelled), regardless of day — so missed
// older subscriptions keep nagging until they are actually completed. Customer
// details are populated server-side so the popup never shows "Guest" or stale data.
export const getPendingSubscriptions = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const DONE = ["Delivered", "Completed", "Cancelled"];

        const orders = await Order.find({
            "items.retailer": retailerId,
            status: { $nin: DONE },
            // Match by type, and also by SUB- id prefix in case orderType wasn't set
            $or: [{ orderType: "Subscription" }, { orderId: { $regex: /^SUB-/ } }],
        })
            .populate("items.product", "name price")
            .populate("user", "fullName name phoneNumber phone")
            .sort({ createdAt: -1 });

        let grandTotal = 0;

        const formatted = orders.map(order => {
            const myItems = order.items.filter(
                i => i.retailer && i.retailer.toString() === retailerId.toString()
            );
            const amount = myItems.reduce((sum, i) => sum + (i.price || 0) * (i.quantity || 0), 0);
            grandTotal += amount;

            const addr = order.deliveryAddress || {};
            const addressLine = [addr.address, addr.city, addr.pincode].filter(Boolean).join(", ");

            return {
                _id: order._id,
                orderId: order.orderId,
                status: order.status,
                customerName: order.user?.fullName || order.user?.name || order.deliveryAddress?.fullName || "Customer",
                customerPhone: order.user?.phoneNumber || order.user?.phone || null,
                address: addressLine || null,
                deliverySlot: order.deliverySlot || null,
                items: myItems.map(i => ({ name: getItemDisplayName(i), quantity: i.quantity || 1 })),
                amount,
                date: order.createdAt,
            };
        });

        return res.status(200).json({
            success: true,
            count: formatted.length,
            grandTotal,
            orders: formatted,
        });
    } catch (error) {
        console.error("❌ getPendingSubscriptions Error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

export const updateOrderItemStatus = async (req, res) => {
    try {
        const rawOrderId = req.params.orderId || req.body.orderId;
        let { status } = req.body;
        if (status === "Accept") status = "Accepted";
        const retailerId = req.user._id;

        if (!rawOrderId || !status) {
            return res.status(400).json({ success: false, message: "orderId and status are required" });
        }

        let targetStatus = status;
        if (status === "Accept" || status === "accept") {
            targetStatus = "Accepted";
        }

        // Completion is rider-driven: an order is done when the rider marks it Delivered.
        // Vendors must not manually complete/deliver orders.
        if (["Completed", "Delivered"].includes(targetStatus)) {
            return res.status(403).json({
                success: false,
                message: "Orders are completed automatically when the rider marks them as delivered."
            });
        }

        // Stored display IDs carry a leading '#', but clients often send it without — match either form.
        // The new-order popup sends the MongoDB _id; the orders page sends the human-readable orderId string.
        // Try the human-readable orderId first, then fall back to _id.
        const bareId = rawOrderId.replace(/^#/, "");
        let order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } }).populate('user', '_id');
        if (!order && mongoose.Types.ObjectId.isValid(rawOrderId)) {
            order = await Order.findById(rawOrderId).populate('user', '_id');
        }
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        const orderId = order.orderId;
        if (targetStatus === "Cancelled") {
            // Restore stock
            for (const it of order.items) {
                const pid = it.product?._id || it.product;
                await Product.updateOne({ _id: pid }, { $inc: { stock: it.quantity } });
            }

            const prepaid = order.paymentStatus === "Paid" && order.paymentMethod === "Wallet";
            const dueOrPayLater = order.paymentStatus === "Due" && ["Wallet", "PayLater"].includes(order.paymentMethod);

            order.refundStatus = (prepaid || dueOrPayLater) ? "Pending" : "NotApplicable";
            order.cancelledBy = retailerId;
            order.cancelledAt = new Date();
            order.cancelReason = req.body.reason || "Cancelled by vendor";
        }

        order.status = targetStatus;
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({ status: targetStatus, changedBy: retailerId, role: 'retailer', timestamp: new Date() });
        await order.save();

        // ─── CUSTOMER NOTIFICATION ──────────────────
        createNotification(order.user?._id?.toString() || order.user?.toString(), {
            title: `Order Update! ${targetStatus === 'Delivered' ? '🎉' : '🚚'}`,
            message: `Your order #${orderId.slice(-6).toUpperCase()} is now '${targetStatus}'.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        // ─── RETAILER NOTIFICATION (for activity feed) ─────────
        createNotification(retailerId.toString(), {
            title: `Status Updated ✅`,
            message: `Order #${orderId.slice(-6).toUpperCase()} set to '${targetStatus}'.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });

        await emitOrderUpdate(orderId, targetStatus, { _id: order._id, orderId, status: targetStatus, statusHistory: order.statusHistory }, retailerId, order.user?._id);
        res.status(200).json({ success: true, message: "Updated" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Phase 1 — Assign a PICKUP rider to collect dirty clothes from the customer.
 * POST /retailer/assign-pickup-rider
 * Body: { orderId, riderId, pickupSlot? }   e.g. pickupSlot = "9AM–11AM"
 */
export const assignPickupRider = async (req, res) => {
    try {
        const { riderId, pickupSlot } = req.body;
        const retailerId = req.user._id;

        const bareId = String(req.body.orderId || "").replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] }, "items.retailer": retailerId });
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });

        const orderId = order.orderId;
        const shortId = orderId.slice(-6).toUpperCase();

        // Set pickup rider fields
        order.pickupRiderId = riderId;
        order.pickupSlot = pickupSlot || null;
        order.pickupStatus = "Assigned";
        order.pickupAssignedAt = new Date();
        order.status = "Pickup Assigned";
        order.riderAssignmentStatus = "Pending"; // rider must accept pickup

        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({
            status: "Pickup Assigned",
            changedBy: retailerId,
            role: "retailer",
            timestamp: new Date()
        });

        await order.save();

        const slotLabel = pickupSlot ? ` (${pickupSlot})` : "";

        // ─── CUSTOMER NOTIFICATION ─────────────────────────────────
        createNotification(order.user?._id?.toString() || order.user?.toString(), {
            title: `Pickup Scheduled! 🧺`,
            message: `A rider will pick up your clothes for order #${shortId}${slotLabel}.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        // ─── PICKUP RIDER NOTIFICATION ─────────────────────────────
        createNotification(riderId.toString(), {
            title: `New Pickup Task! 🧺`,
            message: `You have a pickup assigned for order #${shortId}${slotLabel}. Please accept.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });

        // ─── RETAILER NOTIFICATION ─────────────────────────────────
        createNotification(retailerId.toString(), {
            title: `Pickup Rider Assigned ✅`,
            message: `Pickup rider assigned to order #${shortId}${slotLabel}.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });

        await emitOrderUpdate(orderId, "Pickup Assigned", {
            _id: order._id,
            orderId,
            pickupRiderId: riderId,
            pickupSlot: pickupSlot || null,
            pickupStatus: "Assigned",
            statusHistory: order.statusHistory
        }, retailerId, order.user?._id);

        res.status(200).json({ success: true, message: "Pickup rider assigned" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Phase 2 — Assign a DELIVERY rider to return clean clothes to the customer.
 * POST /retailer/assign-delivery-rider  (also mapped from legacy /assign-rider)
 * Body: { orderId, riderId, deliverySlot? }   e.g. deliverySlot = "3PM–5PM"
 */
export const assignDeliveryRider = async (req, res) => {
    try {
        const { riderId, deliverySlot } = req.body;
        const retailerId = req.user._id;

        const bareId = String(req.body.orderId || "").replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] }, "items.retailer": retailerId });
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });

        const orderId = order.orderId;
        const shortId = orderId.slice(-6).toUpperCase();

        // Set delivery rider fields
        order.rider = riderId;                         // legacy field — keep populated
        order.deliveryRiderId = riderId;
        order.deliverySlot = deliverySlot || order.deliverySlot || null;
        order.deliveryStatus = "Assigned";
        order.deliveryAssignedAt = new Date();
        order.riderAssignmentStatus = "Pending";       // rider must accept
        order.status = "Rider Assigned";

        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({
            status: "Rider Assigned",
            changedBy: retailerId,
            role: "retailer",
            timestamp: new Date()
        });

        await order.save();

        const slotLabel = deliverySlot ? ` (${deliverySlot})` : "";

        // ─── CUSTOMER NOTIFICATION ─────────────────────────────────
        createNotification(order.user?._id?.toString() || order.user?.toString(), {
            title: `Delivery Rider Assigned! 🚚`,
            message: `Your clean clothes for order #${shortId} will be delivered${slotLabel}.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });

        // ─── DELIVERY RIDER NOTIFICATION ───────────────────────────
        createNotification(riderId.toString(), {
            title: `New Delivery Task! 🚚`,
            message: `You have a delivery assigned for order #${shortId}${slotLabel}. Please accept.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });

        // ─── RETAILER NOTIFICATION ─────────────────────────────────
        createNotification(retailerId.toString(), {
            title: `Delivery Rider Assigned ✅`,
            message: `Delivery rider assigned to order #${shortId}${slotLabel}.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });

        await emitOrderUpdate(orderId, "Rider Assigned", {
            _id: order._id,
            orderId,
            riderId,
            deliverySlot: deliverySlot || null,
            deliveryStatus: "Assigned",
            statusHistory: order.statusHistory
        }, retailerId, order.user?._id);

        res.status(200).json({ success: true, message: "Delivery rider assigned" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Backwards-compatible alias: legacy clients call POST /assign-rider for delivery.
 */
export const assignRiderToOrder = assignDeliveryRider;

import Review from "../models/Review.js";
export const getRetailerReviews = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const reviews = await Review.find({ retailer: retailerId })
            .populate("user", "fullName")
            .populate("product", "name image")
            .sort({ createdAt: -1 });

        // Calculate Stats
        const totalReviews = reviews.length;
        let totalStars = 0;
        let positiveCount = 0;
        const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

        reviews.forEach(r => {
            const rating = Math.round(r.rating);
            totalStars += r.rating;
            if (rating >= 4) positiveCount++;
            if (distribution[rating] !== undefined) distribution[rating]++;
        });

        const averageRating = totalReviews > 0 ? (totalStars / totalReviews).toFixed(1) : "0.0";
        const positivePercentage = totalReviews > 0 ? Math.round((positiveCount / totalReviews) * 100) : 0;

        // Convert distribution to percentages for frontend
        const distributionPercent = {};
        [5, 4, 3, 2, 1].forEach(star => {
            distributionPercent[star] = totalReviews > 0 ? Math.round((distribution[star] / totalReviews) * 100) : 0;
        });

        // Format reviews list for frontend
        const formattedReviews = reviews.map(r => ({
            id: r._id,
            user: r.user?.fullName || "Valued Customer",
            isVerified: true, // If they order it's verified
            date: new Date(r.createdAt).toLocaleDateString("en-IN", { day: '2-digit', month: 'long', year: 'numeric' }),
            product: r.product?.name || "Product",
            rating: r.rating,
            comment: r.comment,
            tags: r.tags || []
        }));

        res.status(200).json({
            success: true,
            data: {
                reviews: formattedReviews,
                stats: {
                    averageRating,
                    totalReviews,
                    positivePercentage,
                    distribution: distributionPercent
                }
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getDueOrdersForCustomer = async (req, res) => {
    try {
        const { type = 'due' } = req.query;

        // type: 'due' | 'paid' | 'all'. 'all' returns every order (for a full statement/receipt).
        const orderQuery = { user: req.params.customerId, "items.retailer": req.user._id };
        if (type === 'paid') orderQuery.paymentStatus = 'Paid';
        else if (type === 'due') orderQuery.paymentStatus = 'Due';

        const retailer = await User.findById(req.user._id).select('businessDetails.shopName email');
        const customer = await AppUser.findById(req.params.customerId).select('fullName phoneNumber addresses');
        const orders = await Order.find(orderQuery)
            .populate("items.product", "name")
            .sort({ createdAt: -1 });

        // Outstanding is always the sum of orders still marked 'Due', regardless of the view.
        const totalDue = orders.reduce((sum, o) => sum + (o.paymentStatus === 'Due' ? (o.totalAmount || 0) : 0), 0);

        res.status(200).json({
            success: true,
            data: {
                orders,
                totalDue: totalDue.toFixed(2),
                type,
                customer,
                retailer: {
                    name: retailer?.businessDetails?.shopName || 'Retailer',
                    email: retailer?.email || ''
                }
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const addManualCustomer = async (req, res) => {
    try {
        const { fullName, phoneNumber } = req.body;

        // Validate required fields
        if (!fullName || !fullName.toString().trim()) {
            return res.status(400).json({ success: false, message: "Customer name is required." });
        }

        if (!phoneNumber) {
            return res.status(400).json({ success: false, message: "Phone number is required." });
        }

        // Strip any spaces/dashes, then validate it is exactly 10 digits starting with 6-9
        const cleaned = phoneNumber.toString().replace(/\s|-/g, '');
        if (!/^[6-9]\d{9}$/.test(cleaned)) {
            return res.status(400).json({
                success: false,
                message: "Phone number must be a valid 10-digit Indian mobile number (starts with 6-9)."
            });
        }

        const user = await AppUser.create({
            fullName: fullName.toString().trim(),
            phoneNumber: cleaned,
            addedByRetailer: req.user._id,
            isManual: true,
        });
        res.status(201).json({ success: true, data: user });
    } catch (error) {
        if (error.code === 11000 && error.keyPattern && error.keyPattern.phoneNumber) {
            return res.status(400).json({
                success: false,
                message: `A customer with phone number ${req.body.phoneNumber || 'provided'} already exists.`
            });
        }
        res.status(500).json({ success: false, message: error.message });
    }
};


export const settleCustomerDue = async (req, res) => {
    try {
        const { customerId, amount } = req.body;
        const retailerId = req.user._id;

        if (!customerId || !amount || parseFloat(amount) <= 0) {
            return res.status(400).json({ success: false, message: "Invalid settlement data" });
        }

        // Find all Due orders for this customer + retailer, sort oldest first
        const dueOrders = await Order.find({
            user: customerId,
            "items.retailer": retailerId,
            paymentStatus: "Due"
        }).sort({ createdAt: 1 });

        let remaining = parseFloat(amount);

        for (const order of dueOrders) {
            if (remaining <= 0) break;
            if (remaining >= order.totalAmount) {
                order.paymentStatus = 'Paid';
                remaining -= order.totalAmount;
            } else {
                // Partial: mark as partially paid (leave as Due for now, deduct from total)
                // For simplicity, if partial payment covers this order mark as paid
                order.paymentStatus = 'Paid';
                remaining = 0;
            }
            await order.save();
        }

        // Credit the customer's wallet balance
        await adjustBalance(
            customerId,
            "appUser",
            parseFloat(amount),
            "Credit",
            "Due Settlement (Paid via Vendor)",
            "System Adjustment",
            null,
            null,
            true
        ).catch(err => console.error("Failed to credit wallet on settlement", err));

        // Notify the customer
        createNotification(customerId.toString(), {
            title: "Wallet Settled 💰",
            message: `Your due balance of ₹${amount} has been successfully settled by the vendor.`,
            type: "Wallet"
        });

        // 3. Increment vendor's cash in hand (assuming vendor physically collects the money)
        await User.findByIdAndUpdate(retailerId, {
            $inc: { cashInHand: parseFloat(amount) }
        });
        await VendorCashLedger.create({
            vendor: retailerId,
            amount: parseFloat(amount),
            type: "Collected",
            description: `Settled Customer Due`,
            referenceId: customerId.toString()
        });

        res.status(200).json({ success: true, message: `Settlement of ₹${amount} applied successfully.` });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const createManualSubscription = async (req, res) => {
    try {
        const payload = { ...req.body, retailer: req.user._id, isManual: true };
        if (typeof payload.deliveryAddress === 'string') {
            payload.deliveryAddress = { address: payload.deliveryAddress };
        }

        // 10 PM Cut-off Logic
        const now = new Date();
        const cutoffHour = 22; // 10 PM
        const isPastCutoff = now.getHours() >= cutoffHour;
        const requestedStartDate = new Date(payload.startDate || now);

        if (isPastCutoff) {
            const dayAfterTomorrow = new Date();
            dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
            dayAfterTomorrow.setHours(0, 0, 0, 0);

            if (requestedStartDate < dayAfterTomorrow) {
                requestedStartDate.setTime(dayAfterTomorrow.getTime());
            }
        }
        payload.startDate = requestedStartDate;

        // Reject a slot already passed for the subscription's first delivery date
        assertSlotBookable(payload.deliverySlot, payload.startDate);

        // Manual subscription is for a laundry service, check Service model
        const service = await Service.findById(payload.service).select("name");
        if (!service) return res.status(404).json({ success: false, message: "Service not found" });

        const sub = await Subscription.create(payload);

        // Handle upfront payment if paymentStatus is Paid
        const { paymentStatus, initialPaidAmount } = req.body;
        if (paymentStatus === "Paid" && Number(initialPaidAmount) > 0) {
            const amount = parseFloat(initialPaidAmount);
            await adjustBalance(
                payload.user,
                "appUser",
                amount,
                "Credit",
                "Cash Paid to Vendor (Subscription Upfront)",
                "System Adjustment",
                sub._id.toString(),
                null,
                true
            ).catch(err => console.error("Failed to credit wallet for manual sub cash payment", err));

            // Increase vendor's cash in hand
            await User.findByIdAndUpdate(req.user._id, {
                $inc: { cashInHand: amount }
            });
            await VendorCashLedger.create({
                vendor: req.user._id,
                amount: amount,
                type: "Collected",
                description: `Manual Subscription Cash Collection`,
                referenceId: sub._id.toString()
            });
        }

        res.status(201).json({ success: true, data: sub });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getRetailerSubscriptions = async (req, res) => {
    try {
        const filter = { retailer: req.user._id };
        if (req.query.customerId) filter.user = req.query.customerId;
        const subs = await Subscription.find(filter).populate('user', 'fullName').populate('service', 'name pricePerPiece pricePerKg images');
        res.status(200).json({ success: true, data: subs });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const updateCustomer = async (req, res) => {
    try {
        const { customerId } = req.params;
        const { fullName, phoneNumber } = req.body;
        const customer = await AppUser.findById(customerId);
        if (!customer) return res.status(404).json({ success: false, message: "Customer not found" });
        if (fullName) customer.fullName = fullName.trim();
        if (phoneNumber) customer.phoneNumber = phoneNumber.trim();
        await customer.save();
        res.status(200).json({ success: true, data: customer });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ success: false, message: "Phone number already in use by another customer." });
        res.status(500).json({ success: false, message: error.message });
    }
};

export const blockCustomer = async (req, res) => {
    try {
        const { customerId } = req.params;
        const customer = await AppUser.findById(customerId);
        if (!customer) return res.status(404).json({ success: false, message: "Customer not found" });
        customer.isBlocked = !customer.isBlocked;
        await customer.save();
        res.status(200).json({ success: true, isBlocked: customer.isBlocked, message: `Customer ${customer.isBlocked ? "blocked" : "unblocked"} successfully.` });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const saveCustomerAddress = async (req, res) => {
    try {
        const { customerId } = req.params;
        const { fullAddress, label, city, state, pincode, floorNumber, hasLift, coordinates } = req.body;
        if (!fullAddress?.trim()) return res.status(400).json({ success: false, message: "Address is required." });
        const customer = await AppUser.findById(customerId);
        if (!customer) return res.status(404).json({ success: false, message: "Customer not found" });
        const newAddr = {
            fullAddress: fullAddress.trim(),
            label: (label || "Home").trim(),
            city,
            state,
            pincode,
            floorNumber: parseInt(floorNumber) || 0,
            hasLift: hasLift === true || hasLift === 'true',
            ...(coordinates?.lat && coordinates?.lng ? { coordinates } : {})
        };
        customer.addresses.push(newAddr);
        await customer.save();
        const saved = customer.addresses[customer.addresses.length - 1];
        res.status(200).json({ success: true, data: saved });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── Vendor warnings (admin-issued, shown as a dashboard popup) ──────────
export const getRetailerWarnings = async (req, res) => {
    try {
        // By default only the unacknowledged ones (what the popup needs)
        const onlyActive = req.query.all !== "true";
        const filter = { retailer: req.user._id };
        if (onlyActive) filter.isAcknowledged = false;

        const warnings = await Warning.find(filter)
            .populate("order", "orderId")
            .sort({ createdAt: -1 });

        res.status(200).json({ success: true, data: warnings });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const acknowledgeWarning = async (req, res) => {
    try {
        const warning = await Warning.findOneAndUpdate(
            { _id: req.params.id, retailer: req.user._id },
            { isAcknowledged: true, acknowledgedAt: new Date() },
            { new: true }
        );
        if (!warning) return res.status(404).json({ success: false, message: "Warning not found" });
        res.status(200).json({ success: true, data: warning });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

import CashSettlement from "../models/CashSettlement.js";

export const requestCashDeposit = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const retailer = await User.findById(retailerId);

        if (!retailer || retailer.cashInHand <= 0) {
            return res.status(400).json({ success: false, message: "No cash in hand to deposit." });
        }

        const requestedAmount = Number(req.body.amount);
        if (!requestedAmount || requestedAmount <= 0) {
            return res.status(400).json({ success: false, message: "Please provide a valid amount." });
        }

        // Calculate total pending settlements to prevent over-requesting
        const pendingSettlements = await CashSettlement.find({ vendor: retailerId, status: "Pending" });
        const pendingAmount = pendingSettlements.reduce((sum, s) => sum + s.amount, 0);
        const maxAvailable = retailer.cashInHand - pendingAmount;

        if (requestedAmount > maxAvailable) {
            return res.status(400).json({ success: false, message: `You can only request up to ₹${maxAvailable} due to pending requests.` });
        }

        const settlement = await CashSettlement.create({
            vendor: retailerId,
            amount: requestedAmount,
            status: "Pending",
            paymentMethod: "Cash",
            referenceNote: req.body.note || "Vendor requested cash deposit"
        });

        // We DO NOT subtract from cashInHand yet, the Admin must approve it to clear the balance.

        res.status(201).json({ success: true, message: "Cash deposit requested successfully", data: settlement });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const requestOnlineCashDeposit = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const retailer = await User.findById(retailerId);

        if (!retailer || retailer.cashInHand <= 0) {
            return res.status(400).json({ success: false, message: "No cash in hand to deposit." });
        }

        const requestedAmount = Number(req.body.amount);
        if (!requestedAmount || requestedAmount <= 0) {
            return res.status(400).json({ success: false, message: "Please provide a valid amount." });
        }

        // Calculate total pending settlements to prevent over-requesting
        const pendingSettlements = await CashSettlement.find({ vendor: retailerId, status: "Pending" });
        const pendingAmount = pendingSettlements.reduce((sum, s) => sum + s.amount, 0);
        const maxAvailable = retailer.cashInHand - pendingAmount;

        if (requestedAmount > maxAvailable) {
            return res.status(400).json({ success: false, message: `You can only request up to ₹${maxAvailable} due to pending requests.` });
        }

        // Create Razorpay Order
        const razorpayOrder = await createRazorpayOrder(requestedAmount, "INR", {
            vendorId: retailerId.toString(),
            type: "cash_deposit_settlement"
        });

        const settlement = await CashSettlement.create({
            vendor: retailerId,
            amount: requestedAmount,
            status: "Pending",
            paymentMethod: "Online",
            razorpayOrderId: razorpayOrder.id,
            referenceNote: req.body.note || "Vendor settling cash online via Razorpay"
        });

        res.status(201).json({
            success: true,
            message: "Online cash deposit initialized",
            data: settlement,
            razorpayOrder
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const verifyOnlineCashDeposit = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ success: false, message: "Missing payment verification parameters" });
        }

        const isValid = verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature);
        if (!isValid) {
            return res.status(400).json({ success: false, message: "Invalid payment signature" });
        }

        // Find the pending settlement
        const settlement = await CashSettlement.findOneAndUpdate(
            { razorpayOrderId: razorpay_order_id, status: "Pending", vendor: retailerId },
            { 
                status: "Settled", 
                razorpayPaymentId: razorpay_payment_id,
                settledAt: new Date()
            },
            { new: true }
        );

        if (!settlement) {
            return res.status(404).json({ success: false, message: "Settlement not found or already verified" });
        }

        // Deduct from vendor's cash in hand
        await User.findByIdAndUpdate(retailerId, {
            $inc: { cashInHand: -settlement.amount }
        });
        
        // Add to vendor cash ledger
        await VendorCashLedger.create({
            vendor: retailerId,
            amount: -settlement.amount,
            type: "Deposited",
            description: "Online Cash Deposit (Razorpay)",
            referenceId: settlement._id.toString()
        });

        res.status(200).json({ success: true, message: "Payment verified successfully", data: settlement });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getCashDeposits = async (req, res) => {
    try {
        const retailerId = req.user._id;
        const settlements = await CashSettlement.find({ vendor: retailerId }).sort({ createdAt: -1 });

        // Also fetch current cash in hand for convenience
        const retailer = await User.findById(retailerId).select('cashInHand');

        res.status(200).json({
            success: true,
            data: settlements,
            cashInHand: retailer?.cashInHand || 0
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getCashLedger = async (req, res) => {
    try {
        const ledger = await VendorCashLedger.find({ vendor: req.user._id }).sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: ledger });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
