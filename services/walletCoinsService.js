import Wallet from "../models/Wallet.js";
import WalletTransaction from "../models/WalletTransaction.js";
import mongoose from "mongoose";

export const adjustCoins = async (userId, amount, type, reason, orderId = null, claimId = null, existingSession = null) => {
    const session = existingSession || await mongoose.startSession();
    if (!existingSession) session.startTransaction();

    try {
        let wallet = await Wallet.findOne({ user: userId }).session(session);
        if (!wallet) {
            wallet = new Wallet({ user: userId, coins: 0 });
        }

        if (type === "Debit" && wallet.coins < amount) {
            throw new Error("Insufficient wallet coins");
        }

        const newBalance = type === "Credit"
            ? wallet.coins + amount
            : wallet.coins - amount;

        wallet.coins = newBalance;
        await wallet.save({ session });

        const transaction = await WalletTransaction.create([{
            user: userId,
            amount: type === "Credit" ? amount : -amount,
            type,
            reason,
            orderId,
            claimId
        }], { session });

        if (!existingSession) await session.commitTransaction();
        return { success: true, newBalance, transaction: transaction[0] };
    } catch (error) {
        if (!existingSession) await session.abortTransaction();
        throw error;
    } finally {
        if (!existingSession) session.endSession();
    }
};

export const getCoinsBalance = async (userId) => {
    const wallet = await Wallet.findOne({ user: userId });
    return wallet ? wallet.coins : 0;
};

export const getCoinsHistory = async (userId) => {
    return await WalletTransaction.find({ user: userId }).sort({ createdAt: -1 });
};
