import express from "express";
import { createWalletOrder, getBalance, getTransactionHistory, topUpSuccess } from "../controllers/walletController.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";

const router = express.Router();

router.post("/create-order", protectAppUser, createWalletOrder);
router.get("/balance", protectAppUser, getBalance);
router.get("/history", protectAppUser, getTransactionHistory);
router.post("/topup-success", protectAppUser, topUpSuccess);

export default router;
