import Subscription from "../models/Subscription.js";
import Order from "../models/Order.js";
import { emitOrderUpdate } from "./socketService.js";
import Service from "../models/Service.js";
import AppSetting from "../models/AppSetting.js";
import { adjustBalance } from "./walletService.js";
import mongoose from "mongoose";
import AppUser from "../models/AppUser.js";
import { getCurrentCommissionRate } from "../controllers/commissionController.js";
import { createNotification } from "./notificationService.js";
import { subscriptionTriggersOn } from "../utils/subscriptionSchedule.js";

export const createSubscription = async (userId, subscriptionData) => {
    // Check if service exists in Service model
    const service = await Service.findById(subscriptionData.service);
    if (!service) throw new Error("Service not found");

    const subscription = await Subscription.create({
        user: userId,
        ...subscriptionData,
        retailer: service.retailer
    });

    const userDoc = await AppUser.findById(userId);
    const price = service.pricePerKg || service.pricePerPiece || 0;

    const fakeOrderPayload = {
        _id: subscription._id,
        orderId: `SUB-${subscription._id.toString().slice(-6).toUpperCase()}`,
        orderType: "Subscription",
        status: "Pending", // to trigger the NEW_ORDER logic
        user: {
            name: userDoc?.fullName || userDoc?.name || "Customer",
            phoneNumber: userDoc?.phoneNumber || userDoc?.phone
        },
        items: [{
            serviceId: service._id,
            serviceName: service.name,
            quantity: subscription.quantity,
            price: price
        }],
        totalAmount: price * subscription.quantity,
        deliveryAddress: subscription.deliveryAddress,
        isSubscriptionAlert: true
    };

    // Emit the socket event instantly
    await emitOrderUpdate(subscription._id, "Pending", fakeOrderPayload, service.retailer, userId);

    return subscription;
};

// Renamed but kept alias below for backward compat
export const generateWeeklyOrders = async (targetDate = new Date()) => {
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const currentDayName = dayNames[targetDate.getDay()];

    // 1. Find active subscriptions (populate service)
    const subscriptions = await Subscription.find({ status: "Active" }).populate("service").populate("retailer");

    const stats = { created: 0, failed: 0, skipped: 0, errors: [] };

    for (const sub of subscriptions) {
        if (sub.status === "Paused") {
            stats.skipped++;
            continue;
        }

        try {
            const shouldDeliver = subscriptionTriggersOn(sub, targetDate);

            const isOnVacation = sub.vacationDates.some(vDate =>
                vDate.toDateString() === targetDate.toDateString()
            );

            if (!shouldDeliver) {
                console.log(`[SKIP] Frequency/Day Mismatch: Sub ${sub._id} (Freq: ${sub.frequency}, Days: ${sub.customDays}, Today: ${currentDayName})`);
                stats.skipped++;
                continue;
            }

            if (isOnVacation) {
                console.log(`[SKIP] User on Vacation: Sub ${sub._id}`);
                stats.skipped++;
                continue;
            }

            // Check if subscription has started yet
            const subStart = new Date(sub.startDate);
            subStart.setHours(0, 0, 0, 0);
            const targetDay = new Date(targetDate);
            targetDay.setHours(0, 0, 0, 0);

            // If start date is in the future (beyond today), skip
            if (targetDay < subStart) {
                console.log(`[SKIP] Future Start: Sub ${sub._id} (Starts: ${subStart.toDateString()}, Today: ${targetDay.toDateString()})`);
                stats.skipped++;
                continue;
            }

            const service = sub.service;
            if (!service) {
                console.log(`[SKIP] Service not found for Sub: ${sub._id}`);
                stats.skipped++;
                continue;
            }

            const dayStart = new Date(targetDate);
            dayStart.setHours(0, 0, 0, 0);
            const dayEnd = new Date(targetDate);
            dayEnd.setHours(23, 59, 59, 999);

            const todayOrdersCount = await Order.countDocuments({
                "items.serviceId": service._id,
                subscriptionId: sub._id,
                createdAt: { $gte: dayStart, $lt: dayEnd }
            });

            if (todayOrdersCount > 0) {
                console.log(`[SKIP] Already Generated Today: Sub ${sub._id}`);
                stats.skipped++;
                continue;
            }

            // 5. Handle Payment & Create Order
            const price = service.pricePerKg || service.pricePerPiece || 0;
            const amount = price * sub.quantity;
            let paymentStatus = "Paid";
            let paymentMethod = sub.paymentMethod || "Wallet";

            const totalToPay = amount;

            if (sub.isManual) {
                paymentStatus = "Due";
                paymentMethod = "Cash";

                try {
                    await adjustBalance(
                        sub.user,
                        "appUser",
                        totalToPay,
                        "Debit",
                        `Manual Subscription Delivery: ${service.name}`,
                        "Order",
                        sub._id,
                        null,
                        true // allowNegative
                    );
                } catch (balanceError) {
                    if (balanceError.message === "User not found") {
                        console.log(`[SKIP] Missing User for Manual Sub: ${sub._id}`);
                        stats.skipped++;
                        continue;
                    }
                    throw balanceError;
                }
            } else if (sub.paymentMethod === "PayLater") {
                paymentStatus = "Due";
                paymentMethod = "PayLater";

                try {
                    await adjustBalance(
                        sub.user,
                        "appUser",
                        totalToPay,
                        "Debit",
                        `Subscription Delivery (Pay Later): ${service.name}`,
                        "Order",
                        sub._id,
                        null,
                        true // allowNegative
                    );
                } catch (balanceError) {
                    if (balanceError.message === "User not found") {
                        console.log(`[SKIP] Missing User for Standard Sub (Pay Later): ${sub._id}`);
                        stats.skipped++;
                        continue;
                    }
                    throw balanceError;
                }
            } else {
                // Atomically debit wallet for standard subscriptions
                try {
                    await adjustBalance(
                        sub.user,
                        "appUser",
                        totalToPay,
                        "Debit",
                        `Subscription Delivery: ${service.name}`,
                        "Wallet",
                        sub._id
                    );
                } catch (balanceError) {
                    if (balanceError.message === "User not found") {
                        console.log(`[SKIP] Missing User for Standard Sub: ${sub._id}`);
                        stats.skipped++;
                        continue;
                    }
                    throw balanceError; // Re-throw other errors (like Insufficient Balance)
                }
            }

            const newOrderObjectId = new mongoose.Types.ObjectId();
            const displayId = `#${newOrderObjectId.toString().slice(-8).toUpperCase()}`;

            const commissionRate = await getCurrentCommissionRate();
            const commissionAmount = parseFloat(((amount * commissionRate) / 100).toFixed(2));

            const newOrder = await Order.create({
                _id: newOrderObjectId,
                orderId: displayId,
                user: sub.user,
                items: [{
                    serviceId: service._id,
                    serviceName: service.name,
                    retailer: sub.retailer._id || sub.retailer,
                    quantity: sub.quantity,
                    pricePerPiece: price,
                    price: amount,
                    status: "Accepted"
                }],
                totalAmount: amount,
                orderType: "Subscription",
                subscriptionId: sub._id,
                paymentStatus,
                paymentMethod,
                isManual: sub.isManual || false,
                deliveryAddress: sub.deliveryAddress && Object.keys(sub.deliveryAddress).length > 0 ? sub.deliveryAddress : undefined,
                deliverySlot: sub.deliverySlot || null,
                commissionRate,
                commissionAmount,
                hasEmptyBottles: false,
                returnedBottlesCount: 0,
                bottleDepositFee: 0
            });

            sub.lastGeneratedDate = targetDate;

            // 6. Referral & Loyalty (Only for paid standard subscriptions)
            if (paymentStatus === "Paid") {
                const subOrderCount = await Order.countDocuments({ subscriptionId: sub._id, paymentStatus: "Paid" });
                if (subOrderCount === 7) {
                    import("./referralService.js").then(module => module.rewardReferral(sub.user));
                }
                import("./loyaltyService.js").then(module => module.awardLoyaltyPoints(sub.user, amount));
            }

            await sub.save();

            // 8. Socket Notification
            if (newOrder && newOrder.items && newOrder.items.length > 0) {
                const fullOrder = await Order.findById(newOrder._id)
                    .populate("user", "fullName name phoneNumber phone");

                const emitData = {
                    ...fullOrder.toObject(),
                    product: `${sub.quantity}x ${service.name}`,
                    subscriptionDetails: {
                        frequency: sub.frequency,
                        customDays: sub.customDays
                    },
                    createdAt: fullOrder.createdAt
                };
                await emitOrderUpdate(fullOrder.orderId, "Accepted", emitData, fullOrder.items[0].retailer, sub.user);
            }

            stats.created++;

        } catch (error) {
            console.error(`[CRON ERROR] Sub ${sub._id}:`, error.message);
            stats.failed++;
        }
    }

    return stats;
};

// Backward-compat alias — controller still calls generateDailyOrders
export const generateDailyOrders = generateWeeklyOrders;
