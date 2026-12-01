import * as walletService from "../services/walletService.js";
import { createRazorpayOrder, verifyRazorpaySignature, fetchRazorpayPayment } from "../services/razorpayService.js";
import AppUser from "../models/AppUser.js";
import User from "../models/User.js";
import Transaction from "../models/Transaction.js";

export const createWalletOrder = async (req, res) => {
    try {
        const { amount } = req.body;
        if (!amount || isNaN(amount) || Number(amount) <= 0) {
            return res.status(400).json({ success: false, message: "Valid amount required" });
        }
        const order = await createRazorpayOrder(Number(amount), "INR", {
            type: "wallet_topup",
            userId: req.user.id,
        });
        res.status(200).json({ success: true, order });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getBalance = async (req, res) => {
    try {
        const userId = req.user.id;
        // protectAppUser sets role:"customer"; protect (admin/retailer) sets role:"admin"/"retailer"
        const isAppUser = req.user.role === "appUser" || req.user.role === "customer" || !req.user.role;
        const Model = isAppUser ? AppUser : User;

        const user = await Model.findById(userId).select("walletBalance");
        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        res.status(200).json({ success: true, balance: user.walletBalance || 0 });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getTransactionHistory = async (req, res) => {
    try {
        const history = await walletService.getHistory(req.user.id);
        res.status(200).json({ success: true, data: history });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const topUpSuccess = async (req, res) => {
    try {
        // Accept both camelCase and snake_case (Razorpay Flutter SDK returns snake_case)
        const orderId = req.body.razorpayOrderId || req.body.razorpay_order_id;
        const paymentId = req.body.razorpayPaymentId || req.body.razorpay_payment_id;
        const signature = req.body.razorpaySignature || req.body.razorpay_signature;

        if (!orderId || !paymentId || !signature) {
            return res.status(400).json({ success: false, message: "Missing required payment fields" });
        }

        const isValid = verifyRazorpaySignature(orderId, paymentId, signature);
        if (!isValid) {
            return res.status(400).json({ success: false, message: "Invalid payment signature" });
        }

        // The signature only proves orderId+paymentId came from Razorpay — it says nothing
        // about the amount, so the credited amount must come from Razorpay's own payment
        // record, never from the client-supplied req.body.amount.
        const payment = await fetchRazorpayPayment(paymentId);
        if (!payment || payment.order_id !== orderId) {
            return res.status(400).json({ success: false, message: "Payment does not match order" });
        }
        // Orders auto-capture by default, but the status can still briefly read
        // "authorized" if this callback reaches us before Razorpay's capture
        // finishes. Treat both as good — the amount always comes from Razorpay's
        // own record below, never the client, so this doesn't reopen the
        // amount-spoofing gap it was added to close.
        if (payment.status !== "captured" && payment.status !== "authorized") {
            return res.status(400).json({ success: false, message: `Payment not completed (status: ${payment.status})` });
        }

        // Prevent a retried/duplicated client callback from crediting the same payment twice.
        const existing = await Transaction.findOne({ referenceId: paymentId, source: "Razorpay" });
        if (existing) {
            return res.status(200).json({ success: true, transaction: existing, alreadyProcessed: true });
        }

        const amountInRupees = payment.amount / 100;

        const result = await walletService.adjustBalance(
            req.user.id,
            "appUser",
            amountInRupees,
            "Credit",
            "Wallet Top-up",
            "Razorpay",
            paymentId
        );
        res.status(200).json(result);
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
