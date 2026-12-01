import express from "express";
import Category from "../models/Category.js";
import PriceList from "../models/PriceList.js";
import Order from "../models/Order.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";
import { protect, retailerOnly } from "../middleware/authMiddleware.js";
import {
    getRetailerServices,
    getServiceById,
    createService,
    updateService,
    deleteService
} from "../controllers/serviceController.js";
import { getRetailerProducts, getProductById, createProduct, updateProduct, deleteProduct } from "../controllers/productController.js";
import { updateRetailerProfile } from "../controllers/authController.js";
import { toggleShopStatus, finalizeOrderWeight, getRetailerDashboardStats, getRetailerCustomers, addManualCustomer, createManualOrder, settleCustomerDue, getDueOrdersForCustomer, createManualSubscription, getRetailerSubscriptions, getRetailerRevenueStats, getRetailerOrders, getPendingSubscriptions, getRetailerReviews, updateOrderItemStatus, assignRiderToOrder, assignPickupRider, assignDeliveryRider, updateCustomer, blockCustomer, saveCustomerAddress, getRetailerWarnings, acknowledgeWarning, verifyOnlineCashDeposit } from "../controllers/shopController.js";
import { searchAnything } from "../controllers/retailerSearchController.js";
import { handleBulkOrders } from "../controllers/orderController.js";
import { getBankAccounts, addBankAccount, deleteBankAccount, setDefaultBankAccount } from "../controllers/bankController.js";
import { reverseGeocode } from "../services/mapService.js";
import { requestPayout, getPayoutHistory } from "../controllers/payoutController.js";
import { requestCashDeposit, requestOnlineCashDeposit, getCashDeposits, getCashLedger } from "../controllers/shopController.js";
import { getRetailerDeliveryCharges, updateRetailerDeliveryCharges } from "../controllers/deliveryChargeController.js";
import { getBagTrackerStats, getCustomerBagHistory, updateCustomerBags } from "../controllers/garmentBagController.js";

const router = express.Router();

// Bulk Order Processing
router.post("/orders/bulk-process", protect, retailerOnly, handleBulkOrders);

// Dashboard Stats
router.get("/dashboard-stats", protect, retailerOnly, getRetailerDashboardStats);
router.get("/search", protect, retailerOnly, searchAnything);

// Revenue Stats
router.get("/revenue-stats", protect, retailerOnly, getRetailerRevenueStats);

// Customers
router.get("/customers", protect, retailerOnly, getRetailerCustomers);
router.post("/customers", protect, retailerOnly, addManualCustomer);
router.post("/orders/manual", protect, retailerOnly, createManualOrder);
router.post("/customers/settle-due", protect, retailerOnly, settleCustomerDue);
router.get("/customers/:customerId/due-orders", protect, retailerOnly, getDueOrdersForCustomer);
router.patch("/customers/:customerId", protect, retailerOnly, updateCustomer);
router.patch("/customers/:customerId/block", protect, retailerOnly, blockCustomer);
router.post("/customers/:customerId/address", protect, retailerOnly, saveCustomerAddress);

// Orders
router.get("/orders", protect, retailerOnly, getRetailerOrders);

// Subscriptions
router.get("/subscriptions", protect, retailerOnly, getRetailerSubscriptions);
router.get("/subscriptions/pending", protect, retailerOnly, getPendingSubscriptions);
router.post("/subscriptions/manual", protect, retailerOnly, createManualSubscription);
router.patch("/order-status", protect, retailerOnly, updateOrderItemStatus);
// RESTful variant used by the mobile app (orderId in the URL)
router.put("/orders/:orderId/status", protect, retailerOnly, updateOrderItemStatus);
router.patch("/orders/:orderId/status", protect, retailerOnly, updateOrderItemStatus);
router.post("/assign-rider", protect, retailerOnly, assignRiderToOrder);          // legacy — maps to delivery
router.post("/assign-pickup-rider", protect, retailerOnly, assignPickupRider);    // Phase 1: assign pickup rider
router.post("/assign-delivery-rider", protect, retailerOnly, assignDeliveryRider); // Phase 2: assign delivery rider

// Vendor warnings (admin-issued) — dashboard popup
router.get("/warnings", protect, retailerOnly, getRetailerWarnings);
router.post("/warnings/:id/ack", protect, retailerOnly, acknowledgeWarning);

// Payouts
router.post("/payout", protect, retailerOnly, requestPayout);
router.get("/payout/history", protect, retailerOnly, getPayoutHistory);

// Cash Deposits
router.post("/cash-deposits", protect, retailerOnly, requestCashDeposit);
router.post("/cash-deposits/online", protect, retailerOnly, requestOnlineCashDeposit);
router.post("/cash-deposits/verify", protect, retailerOnly, verifyOnlineCashDeposit);
router.post("/online-cash-deposit", protect, retailerOnly, requestOnlineCashDeposit);
router.get("/cash-deposits", protect, retailerOnly, getCashDeposits, getCashLedger);
router.get("/cash-ledger", protect, retailerOnly, getCashLedger);

// Reviews
router.get("/reviews", protect, retailerOnly, getRetailerReviews);

// Bank Accounts
router.get("/banks", protect, retailerOnly, getBankAccounts);
router.post("/banks", protect, retailerOnly, addBankAccount);
router.delete("/banks/:id", protect, retailerOnly, deleteBankAccount);
router.patch("/banks/:id/default", protect, retailerOnly, setDefaultBankAccount);

// Garment Bag Tracker
router.get("/garment-bags", protect, retailerOnly, getBagTrackerStats);
router.get("/garment-bags/customer/:customerId", protect, retailerOnly, getCustomerBagHistory);
router.put("/garment-bags/:customerId", protect, retailerOnly, updateCustomerBags);

// Reverse Geocode
router.get("/reverse-geocode", protect, retailerOnly, async (req, res) => {
    try {
        const { lat, lng } = req.query;
        if (!lat || !lng) return res.status(400).json({ success: false, message: "lat and lng are required" });
        const data = await reverseGeocode(lat, lng);
        res.status(200).json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Get all categories for retailers
router.get("/categories", async (req, res) => {
    try {
        const categories = await Category.find().sort({ name: 1 });
        res.status(200).json({ success: true, data: categories });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Product / Inventory Management (vendor app → /retailer/products)
router.get("/products", protect, retailerOnly, getRetailerProducts);
router.get("/products/:id", protect, retailerOnly, getProductById);
router.post("/products", protect, retailerOnly, createProduct);
router.put("/products/:id", protect, retailerOnly, updateProduct);
router.delete("/products/:id", protect, retailerOnly, deleteProduct);

// Price List Management (garment × service matrix)
// GET  /retailer/price-list          — fetch vendor’s full price matrix
router.get("/price-list", protect, retailerOnly, async (req, res) => {
    try {
        const prices = await PriceList.find({ retailerId: req.user._id });
        res.json({ success: true, data: prices });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /retailer/price-list/bulk     — upsert the entire matrix in one shot
router.post("/price-list/bulk", protect, retailerOnly, async (req, res) => {
    try {
        const { entries } = req.body;
        if (!Array.isArray(entries) || entries.length === 0) {
            return res.status(400).json({ success: false, message: "entries array is required" });
        }
        const ops = entries.map(e => ({
            updateOne: {
                filter: { retailerId: req.user._id, garmentType: e.garmentType, serviceType: e.serviceType },
                update: { ...e, retailerId: req.user._id },
                upsert: true
            }
        }));
        await PriceList.bulkWrite(ops);
        const updated = await PriceList.find({ retailerId: req.user._id });
        res.json({ success: true, data: updated });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// DELETE /retailer/price-list/garment/:garmentType  — remove an entire garment row
router.delete("/price-list/garment/:garmentType", protect, retailerOnly, async (req, res) => {
    try {
        const garmentType = decodeURIComponent(req.params.garmentType);
        await PriceList.deleteMany({ retailerId: req.user._id, garmentType });
        res.json({ success: true, message: `${garmentType} removed from price list` });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// PATCH /retailer/price-list/:id  — toggle isActive for a single entry
router.patch("/price-list/:id", protect, retailerOnly, async (req, res) => {
    try {
        const entry = await PriceList.findOneAndUpdate(
            { _id: req.params.id, retailerId: req.user._id },
            { $set: { isActive: req.body.isActive } },
            { new: true }
        );
        if (!entry) return res.status(404).json({ success: false, message: "Entry not found" });
        res.json({ success: true, data: entry });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Service Management (laundry service types)
router.get("/services", protect, retailerOnly, getRetailerServices);
router.get("/services/:id", protect, retailerOnly, getServiceById);
router.post("/services", protect, retailerOnly, createService);
router.put("/services/:id", protect, retailerOnly, updateService);
router.delete("/services/:id", protect, retailerOnly, deleteService);

// Shop Profile Management
router.put("/profile", protect, retailerOnly, updateRetailerProfile);
router.patch("/toggle-status", protect, retailerOnly, toggleShopStatus);
router.post("/finalize-weight", protect, retailerOnly, finalizeOrderWeight);
router.patch("/fcm-token", protect, retailerOnly, updateRetailerProfile); // Reusing profile update for simplicity or creating specific one

// Delivery Charges (mobile app uses /retailer/delivery-charges GET and POST)
router.get("/delivery-charges", protect, retailerOnly, getRetailerDeliveryCharges);
router.post("/delivery-charges", protect, retailerOnly, updateRetailerDeliveryCharges);
router.put("/delivery-charges", protect, retailerOnly, updateRetailerDeliveryCharges);

// GET /api/retailer/processing-board — laundry processing board (orders by date)
router.get("/processing-board", protect, retailerOnly, async (req, res) => {
    try {
        const { date } = req.query;
        const retailerId = req.user._id;
        const filter = { "items.retailer": retailerId };

        if (date) {
            const start = new Date(date);
            const end = new Date(start);
            end.setDate(end.getDate() + 1);
            filter.createdAt = { $gte: start, $lt: end };
        }

        const orders = await Order.find(filter)
            .populate("user", "fullName phoneNumber")
            .sort({ createdAt: -1 })
            .lean();

        const active = orders.filter(o => !["Cancelled", "Completed", "Delivered"].includes(o.status));
        const paused = orders.filter(o => ["Paused", "Vacation"].includes(o.status));

        res.json({ success: true, data: { active, paused } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

export default router;
