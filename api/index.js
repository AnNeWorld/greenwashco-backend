import 'dotenv/config'
import app from "../app.js"
import connectDB from "../config/db.js"
import paymentRoutes from "../routes/paymentRoutes.js"

// Payment routes are added here (not in app.js)
app.use("/api/payment", paymentRoutes);

let dbConnected = false;
const ensureDB = async () => {
    if (!dbConnected) {
        await connectDB();
        dbConnected = true;
    }
};

export default async (req, res) => {
    await ensureDB();
    return app(req, res);
};
