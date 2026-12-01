import express from "express"
import cors from "cors"
import "./config/firebase.js"
import path from "path"
import authRoutes from "./routes/authRoutes.js"
import adminRoutes from "./routes/adminRoutes.js"
import uploadRoutes from "./routes/uploadRoutes.js"
import appAuthRoutes from "./routes/appAuthRoutes.js";
import retailerRoutes from "./routes/retailerRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import subscriptionRoutes from "./routes/subscriptionRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import riderRoutes from "./routes/riderRoutes.js";
import payoutRoutes from "./routes/payoutRoutes.js";
import communicationRoutes from "./routes/communicationRoutes.js";
import otpRoutes from "./routes/otpRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import cronRoutes from "./routes/cronRoutes.js";
import favoriteRoutes from "./routes/favoriteRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import searchRoutes from "./routes/searchRoutes.js";
import commissionRoutes from "./routes/commissionRoutes.js";
import appSupportRoutes from "./routes/appSupportRoutes.js";
import appNotificationRoutes from "./routes/appNotificationRoutes.js";
import faqRoutes from "./routes/faqRoutes.js";
import deliveryChargeRoutes from "./routes/deliveryChargeRoutes.js";
import bannerRoutes from "./routes/bannerRoutes.js";
import serviceRoutes from "./routes/serviceRoutes.js";
import pickupRoutes from "./routes/pickupRoutes.js";
import garmentRoutes from "./routes/garmentRoutes.js";
import priceListRoutes from "./routes/priceListRoutes.js";
import claimRoutes from "./routes/claimRoutes.js";
import walletCoinsRoutes from "./routes/walletCoinsRoutes.js";
import Faq from "./models/Faq.js";
const app = express();

app.use((req, res, next) => {
    console.log(`[LOCAL-SERVER] ${req.method} ${req.url}`);
    next();
});

// Trust proxy for Railway/Vercel
app.set('trust proxy', 1);

app.use(cors({
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);
        const allowedOrigins = [
            "https://www.greenwashco.in",
            "https://greenwashco.in",
            "https://greenwashco-frontend.vercel.app",
            "https://greenwashco-frontend-1geu.vercel.app",
            ...(process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map(o => o.trim().replace(/\/$/, "")) : [])
        ];
        const cleanOrigin = origin.replace(/\/$/, "");
        if (allowedOrigins.includes(cleanOrigin) || process.env.NODE_ENV !== "production") {
            return callback(null, true);
        }
        return callback(new Error("Not allowed by CORS"));
    },
    credentials: true
}));


app.use(express.json())
app.use(express.urlencoded({ extended: true }));

import connectDB from "./config/db.js"
app.use(async (req, res, next) => {

    if (req.method === "OPTIONS") {
        return next();
    }

    try {
        await connectDB();
        next();
    } catch (err) {
        console.error("DB Connection Error:", err.message);
        res.status(500).json({ success: false, message: "Database connection failed" });
    }
});

app.use("/uploads", express.static(path.join(process.cwd(), "uploads")))

// Routes
app.use("/api/auth", authRoutes)
app.use("/api/admin", adminRoutes)
app.use("/api/upload", uploadRoutes)
app.use("/api/retailer", retailerRoutes)
app.use("/api/otp", otpRoutes);
app.use("/api/app", appAuthRoutes);
app.use("/app", appAuthRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/wallet", walletRoutes);
app.use("/api/claims", claimRoutes);
app.use("/api/wallet-coins", walletCoinsRoutes);

app.use("/api/subscription", subscriptionRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/rider", riderRoutes);
app.use("/api/payout", payoutRoutes);
app.use("/api/communication", communicationRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/app/orders", orderRoutes);
app.use("/app/orders", orderRoutes);
app.use("/orders", orderRoutes);

app.use("/api/payment", paymentRoutes);
app.use("/api/cron", cronRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/banners", bannerRoutes);

app.use("/api/app/favorites", favoriteRoutes);
app.use("/app/favorites", favoriteRoutes);

app.use("/api/app/search", searchRoutes);
app.use("/app/search", searchRoutes);

app.use("/api/app/support", appSupportRoutes);
app.use("/api/app/notifications", appNotificationRoutes);
app.use("/api/faq", faqRoutes);

app.use("/api/commission", commissionRoutes);
app.use("/api/delivery-charge", deliveryChargeRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/pickup", pickupRoutes);
app.use("/api/garments", garmentRoutes);
app.use("/api/price-list", priceListRoutes);

// Seed Check
const seedIfEmpty = async () => {
    try {
        const count = await Faq.countDocuments();
        if (count === 0) {
            const initialFaqs = [
                { question: "How do I schedule a laundry pickup?", answer: "Open the GreenWashCo app, select your preferred services, choose a pickup time slot, and confirm your order. Our rider will arrive at your door.", order: 1 },
                { question: "How long does laundry processing take?", answer: "Standard Wash & Fold takes 24–48 hours. Dry Cleaning takes 48–72 hours. Express service is ready within 12 hours.", order: 2 },
                { question: "How do I pause my weekly subscription?", answer: "Go to the Subscriptions tab, select your plan, and enable Vacation Mode for the dates you want to skip.", order: 3 },
                { question: "How do I add money to my wallet?", answer: "Open 'My Wallet' from the profile or home screen, tap 'Add Money', enter the amount, and complete the payment via Razorpay.", order: 4 },
                { question: "Can I cancel an order?", answer: "Orders can be cancelled before the rider picks up your clothes. Once clothes are picked up, cancellation is not possible.", order: 5 },
                { question: "What if my clothes are damaged?", answer: "Raise a dispute from the order detail page within 24 hours of delivery. Our team will investigate and compensate as per our policy.", order: 6 }
            ];
            await Faq.insertMany(initialFaqs);
            console.log("✅ FAQs seeded automatically");
        }
    } catch (err) { }
};
seedIfEmpty();

// Basic test route
app.get("/", (req, res) => {
    res.send("GreenWashCo Backend Running")
})

// Health check — used by Railway uptime monitor & Vercel serverless warm-up
app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        app: "GreenWashCo Backend",
        version: "1.0.0",
        timestamp: new Date().toISOString(),
        status: "ok"
    })
})

// Test endpoint to trigger order popup on the frontend
app.get("/api/test-trigger-popup", async (req, res) => {
    try {
        const { emitOrderUpdate } = await import("./services/socketService.js");
        const Order = (await import("./models/Order.js")).default;

        const latestOrder = await Order.findOne().sort({ createdAt: -1 })
            .populate("items.serviceId")
            .populate("items.retailer")
            .populate("user");

        if (!latestOrder) {
            return res.status(404).json({ success: false, message: "No orders found in database to simulate popup" });
        }

        const retailerId = latestOrder.items[0]?.retailer?._id || latestOrder.items[0]?.retailer;

        await emitOrderUpdate(latestOrder.orderId, "Pending", latestOrder, retailerId, latestOrder.user?._id);

        res.json({ success: true, message: "Socket event emitted!", orderId: latestOrder.orderId });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Global JSON error handler — must be last, after all routes
app.use((err, req, res, next) => {
    console.error("Unhandled error:", err);
    const status = err.status || err.statusCode || 500;
    res.status(status).json({
        success: false,
        message: err.message || "Internal server error",
    });
});

export default app