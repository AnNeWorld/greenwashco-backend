import express from "express";
import {
    createClaim,
    getClaims,
    getClaimById,
    vendorGetClaims,
    vendorUploadEvidence,
    vendorAddRemarks,
    vendorApproveClaim,
    vendorRejectClaim,
    adminGetClaims,
    adminGetClaimById,
    adminApproveClaim,
    adminRejectClaim,
    adminRequestInfo
} from "../controllers/claimController.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";
import { protect, adminOnly, retailerOnly } from "../middleware/authMiddleware.js";

const router = express.Router();

// Customer Claim Routes
router.post("/", protectAppUser, createClaim);
router.get("/", protectAppUser, getClaims);
router.get("/:id", protectAppUser, getClaimById);

// Vendor Claim Routes
router.get("/vendor/all", protect, retailerOnly, vendorGetClaims);
router.post("/vendor/:id/evidence", protect, retailerOnly, vendorUploadEvidence);
router.post("/vendor/:id/remarks", protect, retailerOnly, vendorAddRemarks);
router.patch("/vendor/:id/approve", protect, retailerOnly, vendorApproveClaim);
router.patch("/vendor/:id/reject", protect, retailerOnly, vendorRejectClaim);

// Admin Claim Routes
router.get("/admin/all", protect, adminOnly, adminGetClaims);
router.get("/admin/:id", protect, adminOnly, adminGetClaimById);
router.patch("/admin/:id/approve", protect, adminOnly, adminApproveClaim);
router.patch("/admin/:id/reject", protect, adminOnly, adminRejectClaim);
router.patch("/admin/:id/request-info", protect, adminOnly, adminRequestInfo);

export default router;
