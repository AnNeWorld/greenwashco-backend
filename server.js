import 'dotenv/config'
import app from "./app.js"
import connectDB from "./config/db.js"
import { initCronJobs } from "./cron.js";
import { initSocket } from "./services/socketService.js";
import paymentRoutes from "./routes/paymentRoutes.js";

app.use("/api/payment", paymentRoutes);

// ── Crash visibility ───────────────────────────────────────────────────────
// Without these, a single unhandled async throw crashes the Node process,
// Railway restarts it, and EVERY socket drops with "ping timeout" followed by
// a reconnect storm. We log the cause instead of dying silently so the real
// error shows up in Railway logs at the disconnect timestamp.
process.on("unhandledRejection", (reason) => {
    console.error("⚠️  UNHANDLED REJECTION:", reason);
});
process.on("uncaughtException", (err) => {
    console.error("⚠️  UNCAUGHT EXCEPTION:", err);
});

const PORT = process.env.PORT || 5000;

connectDB()
    .then(() => {
        const server = app.listen(PORT, "0.0.0.0", () => {
            console.log(`GreenWashCo Backend running on port ${PORT}`);
            initCronJobs();
        });
        initSocket(server);
    })
    .catch((err) => {
        console.error("Failed to connect to MongoDB. Endpoints requiring DB will fail:", err.message);
        const server = app.listen(PORT, "0.0.0.0", () => {
            console.log(`GreenWashCo Backend running on port ${PORT} (WITHOUT DB)`);
        });
        initSocket(server);
    }); // Trigger restart for new PORT
