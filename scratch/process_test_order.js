import mongoose from "mongoose";
import dotenv from "dotenv";
import Order from "../models/Order.js";
import { recordBottleMovementFromOrder, adjustDepositFeeForOrder } from "../services/jarTrackerService.js";

dotenv.config();

async function run() {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Connected.");

        const orderIds = [
            "6a3e1b354187c2cc8610f6f4", // Order ##8610F6F4
            "6a3e206b4187c2cc86116d90"  // Order ##86116D90
        ];

        for (const orderId of orderIds) {
            const order = await Order.findById(orderId);
            if (!order) {
                console.log(`Order ${orderId} not found.`);
                continue;
            }

            console.log(`\nProcessing Order ${order.orderId}: status=${order.status}, returnedBottlesCount=${order.returnedBottlesCount}`);

            // Try triggering adjustDepositFeeForOrder
            console.log("Calling adjustDepositFeeForOrder...");
            await adjustDepositFeeForOrder(order, undefined, undefined);

            // Try triggering recordBottleMovementFromOrder
            console.log("Calling recordBottleMovementFromOrder...");
            await recordBottleMovementFromOrder(order._id.toString(), undefined, undefined);
        }

        console.log("Done. Inspecting updated balance...");
        const CustomerJarBalance = (await import("../models/CustomerJarBalance.js")).default;
        const currentBalance = await CustomerJarBalance.findOne({ customer: order.user });
        console.log("Updated CustomerJarBalance in DB:", currentBalance);

        const JarLedger = (await import("../models/JarLedger.js")).default;
        const ledgers = await JarLedger.find({ customer: order.user }).sort({ createdAt: -1 });
        console.log("Ledgers in DB now:", ledgers);

    } catch (err) {
        console.error("Error during execution:", err);
    } finally {
        await mongoose.disconnect();
    }
}

run();
