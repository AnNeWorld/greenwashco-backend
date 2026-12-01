import express from "express"
import {
    getRetailers,
    updateRetailerStatus,
    getAppUsers,
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    getDashboardStats,
    getAllOrders,
    getRoles,
    createRole,
    updateRole,
    deleteRole,
    inviteAdminUser,
    changeAdminPassword,
    updateAdminProfile,
    forgotPassword,
    resetPassword,
    deleteRetailer,
    getAdminUsers,
    updateAdminUser,
    deleteAdminUser,
    getGlobalTransactions,
    getGlobalSearch,
    getAllProducts,
    getAllRiders,
    getAdminCashDeposits,
    settleCashDeposit,
    getDisputedOrders,
    approveRefund,
    revealRetailerPassword,
    setRetailerPassword,
    getPlatformSettings,
    updatePlatformSettings
} from "../controllers/adminController.js";
import { getAllSupportRequests, updateSupportEmails, getSupportEmails } from "../controllers/adminSupportController.js";
import {
    getSubscriptionPlans,
    createSubscriptionPlan,
    updateSubscriptionPlan,
    deleteSubscriptionPlan
} from "../controllers/subscriptionController.js";
import { reassignOrder, cancelOrder, refundOrder, getAdminOrderById } from "../controllers/orderReassignController.js";
import { protect, adminOnly } from "../middleware/authMiddleware.js";
import { getAdminBagTrackerStats } from "../controllers/garmentBagController.js";

const router = express.Router()

// Dashboard
router.get("/dashboard-stats", protect, adminOnly, getDashboardStats)

// Get all retailers (can filter by status)
router.get("/retailers", protect, adminOnly, getRetailers)

// Get all app users
router.get("/users", protect, adminOnly, getAppUsers)

// Category Management
router.get("/categories", protect, adminOnly, getCategories)
router.post("/categories", protect, adminOnly, createCategory)
router.put("/categories/:id", protect, adminOnly, updateCategory)
router.delete("/categories/:id", protect, adminOnly, deleteCategory)

// Update retailer status (approve/reject/suspend)
router.put("/retailers/status", protect, adminOnly, updateRetailerStatus)

// Subscription Management
router.get("/subscriptions", protect, adminOnly, getSubscriptionPlans)
router.post("/subscriptions", protect, adminOnly, createSubscriptionPlan)
router.put("/subscriptions/:id", protect, adminOnly, updateSubscriptionPlan)
router.delete("/subscriptions/:id", protect, adminOnly, deleteSubscriptionPlan)



// Services (all laundry services across all shops)
router.get("/services", protect, adminOnly, getAllProducts)

// Order Management
router.get("/orders", protect, adminOnly, getAllOrders)
// Single order details (admin Manage Order page)
router.get("/orders/:orderId", protect, adminOnly, getAdminOrderById)
// Reassign a delayed order to a different vendor
router.post("/orders/:orderId/reassign", protect, adminOnly, reassignOrder)
// Cancel an overdue order (warns vendor; refund is a separate step)
router.post("/orders/:orderId/cancel", protect, adminOnly, cancelOrder)
// Refund a cancelled, prepaid order to the customer's wallet
router.post("/orders/:orderId/refund", protect, adminOnly, refundOrder)

// Disputes & Refunds
router.get("/disputed-orders", protect, adminOnly, getDisputedOrders)
router.post("/disputed-orders/:orderId/approve-refund", protect, adminOnly, approveRefund)

// Role Management
router.get("/roles", protect, adminOnly, getRoles)
router.post("/roles", protect, adminOnly, createRole)
router.put("/roles/:id", protect, adminOnly, updateRole)
router.delete("/roles/:id", protect, adminOnly, deleteRole)

router.post("/invite", protect, adminOnly, inviteAdminUser)

// Change Password & Profile
router.put("/change-password", protect, changeAdminPassword)
router.put("/profile", protect, updateAdminProfile)
router.post("/forgot-password", forgotPassword)
router.post("/reset-password", resetPassword)

// Delete Retailer
router.delete("/retailers/:id", protect, adminOnly, deleteRetailer)
router.post("/retailers/:id/reveal-password", protect, adminOnly, revealRetailerPassword)
router.post("/retailers/:id/set-password", protect, adminOnly, setRetailerPassword)

// Admin User Management
router.get("/admins", protect, adminOnly, getAdminUsers)
router.put("/admins/:id", protect, adminOnly, updateAdminUser)
router.delete("/admins/:id", protect, adminOnly, deleteAdminUser)

// Riders Management
router.get("/riders", protect, adminOnly, getAllRiders)

// Global Transactions
router.get("/all-transactions", protect, adminOnly, getGlobalTransactions)

// Global Search
router.get("/search", protect, adminOnly, getGlobalSearch)

// Cash Settlements
router.get("/cash-deposits", protect, adminOnly, getAdminCashDeposits)
router.patch("/cash-deposits/:id", protect, adminOnly, settleCashDeposit)

// Support Requests
router.get("/support/requests", protect, adminOnly, getAllSupportRequests);
router.get("/support/emails", protect, adminOnly, getSupportEmails);
router.put("/support/emails", protect, adminOnly, updateSupportEmails);

// Jar Tracker (admin read-only overview)
router.get("/garment-bags", protect, adminOnly, getAdminBagTrackerStats);

// Platform Settings
router.get("/settings", protect, adminOnly, getPlatformSettings);
router.patch("/settings", protect, adminOnly, updatePlatformSettings);

export default router;
