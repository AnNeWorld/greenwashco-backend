import express from "express";
import { getBalance, getHistory, applyCoins } from "../controllers/walletCoinsController.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";

const router = express.Router();

router.get("/", protectAppUser, getBalance);
router.get("/history", protectAppUser, getHistory);
router.post("/apply", protectAppUser, applyCoins);

export default router;
