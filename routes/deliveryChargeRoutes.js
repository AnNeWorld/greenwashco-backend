import express from "express";
import { protect, adminOnly, retailerOnly } from "../middleware/authMiddleware.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";
import {
    getDeliveryChargeSettings,
    updateDeliveryChargeSettings,
    calculateDeliveryFee,
    getDeliveryIncomeReport,
    toggleRetailerDeliveryPermission,
    updateRetailerSlabOptions,
    getRetailerDeliveryCharges,
    updateRetailerDeliveryCharges,
    getRetailerDeliveryIncome
} from "../controllers/deliveryChargeController.js";

const router = express.Router();

// ── Admin routes ──────────────────────────────────────────────────────────────
// chargeType query param: "delivery" (default) or "pickup"
router.get("/settings", protect, adminOnly, getDeliveryChargeSettings);
router.put("/settings", protect, adminOnly, updateDeliveryChargeSettings);
// Pickup charge slabs — separate from delivery
router.get("/pickup-settings", protect, adminOnly, async (req, res) => {
    req.query.chargeType = "pickup";
    return getDeliveryChargeSettings(req, res);
});
router.put("/pickup-settings", protect, adminOnly, async (req, res) => {
    req.body.chargeType = "pickup";
    return updateDeliveryChargeSettings(req, res);
});
router.get("/income", protect, adminOnly, getDeliveryIncomeReport);
router.patch("/retailer-permission/:retailerId", protect, adminOnly, toggleRetailerDeliveryPermission);
router.put("/retailer-slab-options", protect, adminOnly, updateRetailerSlabOptions);

// ── Retailer routes ───────────────────────────────────────────────────────────
router.get("/retailer-charges", protect, retailerOnly, getRetailerDeliveryCharges);
router.put("/retailer-charges", protect, retailerOnly, updateRetailerDeliveryCharges);
router.get("/retailer-income", protect, retailerOnly, getRetailerDeliveryIncome);

// ── App (customer/retailer) route ──────────────────────────────────────────────
router.post("/calculate", async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
            const token = authHeader.split(" ")[1];
            const jwt = (await import("jsonwebtoken")).default;
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            if (decoded.role === "retailer" || decoded.role === "admin") {
                return protect(req, res, next);
            }
        } catch (_) {}
    }
    return protectAppUser(req, res, next);
}, calculateDeliveryFee);

export default router;
