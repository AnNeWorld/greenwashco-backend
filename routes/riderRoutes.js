import express from "express";
import {
    getRiderOrders,
    getRiderHistory,
    updateDeliveryStatus,
    updateRiderLocation,
    addRider,
    getRetailerRiders,
    updateRiderStatusByRetailer,
    respondToOrderAssignment,
    respondToPickupAssignment,
    completeDelivery,
    deleteRider,
    updateRider,
    generateDeliveryOtp,
    initiateRiderCancellation,
    confirmRiderCancellation
} from "../controllers/riderController.js";
import { getOptimizedRouteForRider } from "../controllers/logisticsController.js";
import { protect, riderOnly, retailerOnly } from "../middleware/authMiddleware.js";

const router = express.Router();

// Rider Side
router.get("/orders", protect, riderOnly, getRiderOrders);
router.get("/history", protect, riderOnly, getRiderHistory);
router.patch("/status", protect, riderOnly, updateDeliveryStatus);
router.patch("/order-response", protect, riderOnly, respondToOrderAssignment);
router.patch("/pickup-response", protect, riderOnly, respondToPickupAssignment);  // Phase 1: accept/reject pickup
router.patch("/location", protect, riderOnly, updateRiderLocation);
router.post("/generate-otp", protect, riderOnly, generateDeliveryOtp);
router.patch("/complete", protect, riderOnly, completeDelivery);
router.get("/optimized-route", protect, riderOnly, getOptimizedRouteForRider);
router.post("/orders/:orderId/cancel-initiate", protect, riderOnly, initiateRiderCancellation);
router.post("/orders/:orderId/cancel-confirm", protect, riderOnly, confirmRiderCancellation);

// Retailer Side
router.post("/add", protect, retailerOnly, addRider);
router.get("/retailer", protect, retailerOnly, getRetailerRiders);
router.patch("/retailer/:id/status", protect, retailerOnly, updateRiderStatusByRetailer);
router.patch("/retailer/:id", protect, retailerOnly, updateRider);
router.delete("/retailer/:id", protect, retailerOnly, deleteRider);

export default router;
