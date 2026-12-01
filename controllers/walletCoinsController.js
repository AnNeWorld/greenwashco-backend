import { getCoinsBalance, getCoinsHistory } from "../services/walletCoinsService.js";

export const getBalance = async (req, res) => {
    try {
        const coins = await getCoinsBalance(req.userId);
        res.status(200).json({ success: true, coins });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const getHistory = async (req, res) => {
    try {
        const history = await getCoinsHistory(req.userId);
        res.status(200).json({ success: true, data: history });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

export const applyCoins = async (req, res) => {
    try {
        const { orderAmount } = req.body;
        if (!orderAmount || isNaN(orderAmount) || Number(orderAmount) <= 0) {
            return res.status(400).json({ success: false, message: "Valid order amount is required" });
        }

        const balance = await getCoinsBalance(req.userId);
        const maxUsable = Math.round(Number(orderAmount) * 0.5); // maximum 50% limit
        const applied = Math.min(balance, maxUsable);

        res.status(200).json({
            success: true,
            coinsBalance: balance,
            maxCoinsAllowed: maxUsable,
            coinsApplied: applied,
            remainingPayment: Number(orderAmount) - applied
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
