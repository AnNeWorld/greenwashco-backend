import CashSettlement from "../models/CashSettlement.js";
import VendorCashLedger from "../models/VendorCashLedger.js";
import User from "../models/User.js";
import crypto from "crypto";
import { createRazorpayOrder, verifyRazorpaySignature } from "../services/razorpayService.js";
import Order from "../models/Order.js";
import Transaction from "../models/Transaction.js";
import * as walletService from "../services/walletService.js";

// Create Razorpay order
export const createOrder = async (req, res) => {
    try {
        const { amount, orderId } = req.body;
        const notes = {};
        if (orderId) {
            notes.orderId = orderId;
        }
        const order = await createRazorpayOrder(amount, "INR", notes);
        res.status(200).json({ success: true, order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Verify payment after mobile/web checkout (called by frontend)
export const verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body;

        const isValid = verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature);

        if (!isValid) {
            return res.status(400).json({ success: false, message: "Invalid payment signature" });
        }

        // Mark the order as paid
        if (orderId) {
            const order = await Order.findById(orderId);
            if (order && order.paymentStatus === "Due") {
                await walletService.adjustBalance(
                    order.user,
                    "appUser",
                    order.totalAmount,
                    "Credit",
                    `Cleared Due for Order #${order.orderId}`,
                    "Razorpay",
                    razorpay_payment_id
                );
            }
            await Order.findByIdAndUpdate(orderId, {
                paymentStatus: "Paid",
                paymentId: razorpay_payment_id,
                razorpayOrderId: razorpay_order_id,
            });
        }

        res.status(200).json({ success: true, message: "Payment verified" });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// Razorpay webhook (called by Razorpay servers)
export const razorpayWebhook = async (req, res) => {
    try {
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

        // Verify webhook signature
        const signature = req.headers["x-razorpay-signature"];
        const body = JSON.stringify(req.body);
        const expectedSignature = crypto
            .createHmac("sha256", webhookSecret)
            .update(body)
            .digest("hex");

        if (signature !== expectedSignature) {
            return res.status(400).json({ success: false, message: "Invalid webhook signature" });
        }

        const { event, payload } = req.body;

        switch (event) {
            case "payment.captured": {
                const payment = payload.payment.entity;
                const notes = payment.notes || {};

                // Update order payment status
                if (notes.orderId) {
                    const order = await Order.findById(notes.orderId);
                    if (order && order.paymentStatus === "Due") {
                        await walletService.adjustBalance(
                            order.user,
                            "appUser",
                            order.totalAmount,
                            "Credit",
                            `Cleared Due for Order #${order.orderId}`,
                            "Razorpay",
                            payment.id
                        );
                    }
                    await Order.findByIdAndUpdate(notes.orderId, {
                        paymentStatus: "Paid",
                        paymentId: payment.id,
                        razorpayOrderId: payment.order_id,
                    });
                }

                // Top-up wallet if this was a wallet recharge.
                // Guarded against double-crediting: the app's client-side callback
                // (topUpSuccess) also credits this same paymentId, and either one
                // may arrive first.
                if (notes.type === "wallet_topup" && notes.userId) {
                    const alreadyCredited = await Transaction.findOne({
                        referenceId: payment.id,
                        source: "Razorpay",
                    });
                    if (!alreadyCredited) {
                        const topupAmount = payment.amount / 100;
                        await walletService.adjustBalance(
                            notes.userId,
                            "appUser",
                            topupAmount,
                            "Credit",
                            "Wallet Top-up",
                            "Razorpay",
                            payment.id
                        );
                    }
                }

                // Handle online cash deposit settlement from vendor
                if (notes.type === "cash_deposit_settlement" && notes.vendorId) {
                    const topupAmount = payment.amount / 100;
                    
                    // Update CashSettlement
                    const settlement = await CashSettlement.findOneAndUpdate(
                        { razorpayOrderId: payment.order_id, status: "Pending" },
                        { 
                            status: "Settled", 
                            razorpayPaymentId: payment.id,
                            settledAt: new Date()
                        },
                        { new: true }
                    );

                    if (settlement) {
                        // Deduct from vendor's cash in hand
                        await User.findByIdAndUpdate(notes.vendorId, {
                            $inc: { cashInHand: -topupAmount }
                        });
                        
                        // Add to vendor cash ledger
                        await VendorCashLedger.create({
                            vendor: notes.vendorId,
                            amount: -topupAmount,
                            type: "Deposited",
                            description: "Online Cash Deposit (Razorpay)",
                            referenceId: settlement._id.toString()
                        });
                    }
                }
                break;
            }

            case "payment.failed": {
                const payment = payload.payment.entity;
                const notes = payment.notes || {};

                if (notes.orderId) {
                    await Order.findByIdAndUpdate(notes.orderId, {
                        paymentStatus: "Failed",
                    });
                }
                break;
            }

            case "refund.created": {
                const refund = payload.refund.entity;
                const notes = refund.notes || {};

                if (notes.orderId) {
                    await Order.findByIdAndUpdate(notes.orderId, {
                        paymentStatus: "Refunded",
                        refundId: refund.id,
                    });
                }
                break;
            }

            default:
                break;
        }

        res.status(200).json({ success: true });
    } catch (error) {
        console.error("Webhook error:", error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};
