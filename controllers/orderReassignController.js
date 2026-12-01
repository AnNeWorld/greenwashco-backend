import mongoose from "mongoose";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Review from "../models/Review.js";
import Warning from "../models/Warning.js";
import * as walletService from "../services/walletService.js";
import { decrementStock } from "../services/stockService.js";
import { emitOrderUpdate } from "../services/socketService.js";
import { createNotification, notifyAdmins } from "../services/notificationService.js";
import { sendOrderCancelledEmail, sendRefundEmail } from "../services/emailService.js";
import { getCurrentCommissionRate } from "./commissionController.js";
import { getItemDisplayName } from "../utils/orderItemDisplay.js";

const TERMINAL = ["Delivered", "Completed", "Cancelled"];

/**
 * Full details of a single order for the admin Manage Order page.
 * GET /api/admin/orders/:orderId
 */
export const getAdminOrderById = async (req, res) => {
    try {
        const bareId = String(req.params.orderId).replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("items.product", "name image price")
            .populate("items.retailer", "name businessDetails email phone")
            .populate("user", "fullName name email phoneNumber phone")
            .populate("rider", "name phone")
            .populate("reassignedFrom", "name businessDetails")
            .populate("cancelledBy", "name");
        if (!order) return res.status(404).json({ success: false, message: "Order not found" });
        res.status(200).json({ success: true, data: order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Admin reassigns a delayed/undelivered order to a different vendor.
 * POST /api/admin/orders/:orderId/reassign
 * Body: { newRetailerId, items: [{ productId, quantity }] }   // products belong to the NEW vendor
 *
 * In one transaction:
 *  - rebuild the order with the new vendor's products & prices
 *  - settle the price difference against the customer's wallet (refund if cheaper, charge if dearer)
 *  - restore the old vendor's stock, decrement the new vendor's stock
 *  - reset rider, set status "Reassigned" (new vendor handles it as a fresh order)
 *  - record audit fields; old vendor keeps seeing the order (flagged) so it shows red
 *  - auto 1-star "system" review against the old vendor (rating penalty)
 *  - notify old vendor, new vendor, and admins
 */
export const reassignOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const adminId = req.user._id;
        const { newRetailerId } = req.body;
        const requestedItems = Array.isArray(req.body.items) ? req.body.items : [];

        if (!newRetailerId || requestedItems.length === 0) {
            throw new Error("newRetailerId and at least one item are required");
        }

        // 1. Load the order (#-tolerant)
        const bareId = String(req.params.orderId).replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("items.product", "name retailer")
            .session(session);
        if (!order) throw new Error("Order not found");

        if (["Delivered", "Completed", "Cancelled"].includes(order.status)) {
            throw new Error(`Cannot reassign an order that is already '${order.status}'`);
        }

        const oldRetailerId = order.items[0]?.retailer;
        if (!oldRetailerId) throw new Error("Order has no current vendor");
        if (oldRetailerId.toString() === newRetailerId.toString()) {
            throw new Error("New vendor must be different from the current vendor");
        }

        // Snapshot the original items (for stock restore + rating penalty) BEFORE we overwrite them
        const oldItemsSnapshot = order.items.map(it => ({
            product: it.product?._id || it.product,
            quantity: it.quantity
        }));

        // 2. Validate the new vendor
        const newRetailer = await User.findOne({ _id: newRetailerId, role: "retailer" }).session(session);
        if (!newRetailer) throw new Error("New vendor not found");

        // 3. Build the new items from the new vendor's catalogue (validate ownership + stock)
        const newItems = [];
        let newItemsTotal = 0;
        for (const reqItem of requestedItems) {
            const quantity = Number(reqItem.quantity) || 0;
            if (quantity <= 0) throw new Error("Item quantity must be greater than 0");

            const product = await Product.findById(reqItem.productId).session(session);
            if (!product) throw new Error(`Product ${reqItem.productId} not found`);
            if (product.retailer.toString() !== newRetailerId.toString()) {
                throw new Error(`"${product.name}" does not belong to the selected vendor`);
            }
            if (product.stock < quantity) {
                throw new Error(`"${product.name}" has only ${product.stock} in stock (need ${quantity})`);
            }

            newItemsTotal += product.price * quantity;
            newItems.push({
                product: product._id,
                retailer: newRetailerId,
                quantity,
                price: product.price,
                status: "Reassigned"
            });
        }

        // 4. Settle the price difference with the customer's wallet (only for prepaid wallet orders)
        const oldItemsTotal = order.totalAmount;
        const delta = parseFloat((newItemsTotal - oldItemsTotal).toFixed(2));
        const wasPrepaid = order.paymentStatus === "Paid" && order.paymentMethod === "Wallet";

        if (wasPrepaid && delta !== 0) {
            if (delta < 0) {
                // New vendor is cheaper → refund the difference to the customer
                await walletService.adjustBalance(order.user, "appUser", Math.abs(delta), "Credit",
                    `Refund: order ${order.orderId} reassigned to a lower-priced vendor`, "Refund", order._id, session);
            } else {
                // New vendor is dearer → charge the difference (aborts if balance insufficient)
                try {
                    await walletService.adjustBalance(order.user, "appUser", delta, "Debit",
                        `Order ${order.orderId} reassigned to a higher-priced vendor`, "Order", order._id, session);
                } catch (e) {
                    throw new Error(`Customer can't cover the extra ₹${delta} for this vendor. Pick a vendor within their paid amount (₹${oldItemsTotal}).`);
                }
            }
        }

        // 5. Stock: restore the old vendor's, decrement the new vendor's
        for (const snap of oldItemsSnapshot) {
            await Product.updateOne({ _id: snap.product }, { $inc: { stock: snap.quantity } }, { session });
        }
        for (const it of newItems) {
            const ok = await decrementStock(it.product, it.quantity, session);
            if (!ok) throw new Error("New vendor stock changed — please retry");
        }

        // 6. Rewrite the order
        const commissionRate = await getCurrentCommissionRate();
        const commissionAmount = parseFloat(((newItemsTotal * commissionRate) / 100).toFixed(2));

        order.items = newItems;
        order.totalAmount = newItemsTotal;
        order.commissionRate = commissionRate;
        order.commissionAmount = commissionAmount;
        order.rider = null;
        order.riderAssignmentStatus = "None";
        order.status = "Reassigned";
        order.reassignedFrom = oldRetailerId;
        order.reassignedBy = adminId;
        order.reassignedAt = new Date();
        order.delayAlertSentAt = null;
        order.statusHistory.push({ status: "Reassigned", changedBy: adminId, role: "admin", timestamp: new Date() });
        await order.save({ session });

        await session.commitTransaction();

        // ── Post-commit: penalty reviews + notifications (non-transactional) ──
        try {
            // One 1-star system review per distinct old product → drags down old vendor's average
            const seen = new Set();
            for (const snap of oldItemsSnapshot) {
                const key = snap.product.toString();
                if (seen.has(key)) continue;
                seen.add(key);
                await Review.create({
                    user: order.user,
                    product: snap.product,
                    retailer: oldRetailerId,
                    order: order._id,
                    rating: 1,
                    comment: "Auto-penalty: order was not delivered on time and was reassigned by admin.",
                    tags: ["auto-penalty", "non-delivery"],
                    isSystem: true
                });
            }
        } catch (revErr) {
            console.error("Penalty review creation failed:", revErr.message);
        }

        const shortId = order.orderId.slice(-6).toUpperCase();
        // Customer — reassured their order is being handled, + any wallet adjustment
        let customerMsg = `Your order #${shortId} has been moved to another vendor to ensure timely delivery.`;
        if (wasPrepaid && delta < 0) customerMsg += ` ₹${Math.abs(delta)} was refunded to your wallet.`;
        else if (wasPrepaid && delta > 0) customerMsg += ` ₹${delta} was charged from your wallet for the new pricing.`;
        createNotification(order.user?.toString?.() || order.user, {
            title: "Order Update 🔁",
            message: customerMsg,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });
        createNotification(oldRetailerId.toString(), {
            title: "Order Reassigned ❌",
            message: `Order #${shortId} was reassigned to another vendor due to a delivery delay. Your rating was affected.`,
            type: "Order",
            referenceId: order._id.toString()
        });
        createNotification(newRetailerId.toString(), {
            title: "New Order Assigned 💧",
            message: `Admin assigned order #${shortId} (₹${newItemsTotal}) to you. Please accept and arrange delivery.`,
            type: "Order",
            referenceId: order._id.toString()
        });
        notifyAdmins({
            title: "Order Reassigned 🔁",
            message: `Order #${shortId} moved to ${newRetailer.businessDetails?.businessName || newRetailer.name || "a new vendor"}.`,
            type: "Order",
            referenceId: order._id.toString()
        });

        const payload = { _id: order._id, orderId: order.orderId, status: "Reassigned", statusHistory: order.statusHistory };
        await emitOrderUpdate(order.orderId, "Reassigned", payload, newRetailerId, order.user);
        await emitOrderUpdate(order.orderId, "Reassigned", payload, oldRetailerId, null);

        return res.status(200).json({ success: true, message: "Order reassigned successfully", data: order });
    } catch (error) {
        try { await session.abortTransaction(); } catch (_) { /* already ended */ }
        console.error("❌ reassignOrder error:", error.message);
        return res.status(400).json({ success: false, message: error.message });
    } finally {
        session.endSession();
    }
};

/**
 * Admin cancels an overdue/undelivered order.
 * POST /api/admin/orders/:orderId/cancel   body: { reason? }
 *
 * Does NOT move money. It restores the vendor's stock, marks the order Cancelled,
 * flags refund as Pending (prepaid) or NotApplicable (COD/Due), warns the vendor,
 * and tells the customer the order was cancelled & a refund is in process. The
 * actual refund is a separate explicit step (refundOrder).
 */
export const cancelOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const adminId = req.user._id;
        const reason = (req.body?.reason || "Overdue — not delivered in time").toString();

        const bareId = String(req.params.orderId).replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("items.product", "name")
            .populate("items.retailer", "name businessDetails")
            .populate("user", "fullName name email")
            .session(session);
        if (!order) throw new Error("Order not found");
        if (TERMINAL.includes(order.status)) {
            throw new Error(`Cannot cancel an order that is already '${order.status}'`);
        }

        const vendorId = order.items[0]?.retailer?._id || order.items[0]?.retailer;
        const customerName = order.user?.fullName || order.user?.name || "the customer";
        const productNames = order.items.map(i => `${i.quantity}x ${getItemDisplayName(i)}`).join(", ");

        // Restore the vendor's stock (the order was never delivered)
        for (const it of order.items) {
            const pid = it.product?._id || it.product;
            await Product.updateOne({ _id: pid }, { $inc: { stock: it.quantity } }, { session });
        }

        const prepaid = order.paymentStatus === "Paid" && order.paymentMethod === "Wallet";
        order.status = "Cancelled";
        order.cancelledByRole = "admin";
        order.cancelledBy = adminId;
        order.cancelledAt = new Date();
        order.cancelReason = reason;
        order.refundStatus = prepaid ? "Pending" : "NotApplicable";
        order.statusHistory.push({ status: "Cancelled", changedBy: adminId, role: "admin", timestamp: new Date() });
        await order.save({ session });

        const warning = await Warning.create([{
            retailer: vendorId,
            order: order._id,
            title: "⚠️ Delivery Warning",
            message: `You did not deliver ${customerName}'s order of ${productNames}. This is a warning.`,
            reason: "non-delivery",
            issuedBy: adminId
        }], { session });

        await session.commitTransaction();

        const shortId = order.orderId.slice(-6).toUpperCase();
        createNotification(order.user?._id?.toString() || order.user?.toString(), {
            title: "Order Cancelled",
            message: prepaid
                ? `Your order #${shortId} was overdue and has been cancelled. Your refund is in process.`
                : `Your order #${shortId} was overdue and has been cancelled.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });
        if (order.user?.email) {
            sendOrderCancelledEmail({ email: order.user.email, name: customerName, orderId: order.orderId, prepaid })
                .catch(err => console.error("Cancel email failed:", err.message));
        }

        createNotification(vendorId.toString(), {
            title: "⚠️ Delivery Warning",
            message: `You did not deliver ${customerName}'s order of ${productNames}. This is a warning.`,
            type: "Warning",
            referenceId: (warning[0]?._id || order._id).toString()
        });

        notifyAdmins({
            title: "Order Cancelled 🛑",
            message: `Order #${shortId} cancelled. Refund ${prepaid ? "pending" : "not applicable (COD/Due)"}.`,
            type: "Order",
            referenceId: order._id.toString()
        });

        const payload = { _id: order._id, orderId: order.orderId, status: "Cancelled", statusHistory: order.statusHistory };
        await emitOrderUpdate(order.orderId, "Cancelled", payload, vendorId, order.user?._id);

        return res.status(200).json({ success: true, message: "Order cancelled", data: order });
    } catch (error) {
        try { await session.abortTransaction(); } catch (_) { /* noop */ }
        console.error("❌ cancelOrder error:", error.message);
        return res.status(400).json({ success: false, message: error.message });
    } finally {
        session.endSession();
    }
};

/**
 * Admin issues the refund for a CANCELLED, prepaid order.
 * POST /api/admin/orders/:orderId/refund
 * Refunds the full amount the customer paid (items + delivery) to their wallet.
 */
export const refundOrder = async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const adminId = req.user._id;
        const bareId = String(req.params.orderId).replace(/^#/, "");
        const order = await Order.findOne({ orderId: { $in: [bareId, `#${bareId}`] } })
            .populate("user", "fullName name email")
            .session(session);
        if (!order) throw new Error("Order not found");

        if (order.status !== "Cancelled") throw new Error("Only a cancelled order can be refunded");
        if (order.refundStatus === "Refunded") throw new Error("This order has already been refunded");
        if (order.refundStatus === "NotApplicable") throw new Error("Nothing to refund — this was a COD/Due order");

        const amount = parseFloat((
            (order.totalAmount || 0) + 
            (order.deliveryFee || 0) +
            (order.bottleDepositFee || 0) +
            (order.weatherSurgeFee || 0) +
            (order.nightSurgeFee || 0) +
            (order.floorChargeFee || 0)
        ).toFixed(2));
        if (amount <= 0) throw new Error("Refund amount is zero");

        await walletService.adjustBalance(order.user?._id || order.user, "appUser", amount, "Credit",
            `Refund for cancelled order ${order.orderId}`, "Refund", order._id, session);

        order.paymentStatus = "Refunded";
        order.refundStatus = "Refunded";
        order.refundedAt = new Date();
        order.refundAmount = amount;
        order.statusHistory.push({ status: "Refunded", changedBy: adminId, role: "admin", timestamp: new Date() });
        await order.save({ session });

        await session.commitTransaction();

        const shortId = order.orderId.slice(-6).toUpperCase();
        createNotification(order.user?._id?.toString() || order.user?.toString(), {
            title: "Refund Completed 💸",
            message: `₹${amount} for cancelled order #${shortId} has been added to your wallet.`,
            type: "Wallet",
            referenceId: order._id.toString(),
            onModel: "AppUser"
        });
        if (order.user?.email) {
            sendRefundEmail({ email: order.user.email, name: order.user?.fullName || order.user?.name, orderId: order.orderId, amount })
                .catch(err => console.error("Refund email failed:", err.message));
        }
        notifyAdmins({
            title: "Refund Issued 💸",
            message: `₹${amount} refunded to the customer for order #${shortId}.`,
            type: "Order",
            referenceId: order._id.toString()
        });

        await emitOrderUpdate(order.orderId, "Refunded", { _id: order._id, orderId: order.orderId, status: order.status, refundStatus: "Refunded" }, null, order.user?._id);

        return res.status(200).json({ success: true, message: `₹${amount} refunded to customer's wallet`, data: order });
    } catch (error) {
        try { await session.abortTransaction(); } catch (_) { /* noop */ }
        console.error("❌ refundOrder error:", error.message);
        return res.status(400).json({ success: false, message: error.message });
    } finally {
        session.endSession();
    }
};
