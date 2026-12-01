import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import Order from "../models/Order.js";
import CustomerJarBalance from "../models/CustomerJarBalance.js";
import JarLedger from "../models/JarLedger.js";
import { recordBottleMovementFromOrder } from "../services/jarTrackerService.js";

dotenv.config();

async function runTest() {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Connected.");

        // Find customer: Test Account (8840366756)
        const customer = await AppUser.findOne({ phoneNumber: "8840366756" });
        if (!customer) {
            console.log("Customer 'Test Account' (8840366756) not found.");
            return;
        }
        console.log(`Found Customer: ID=${customer._id}, Name=${customer.fullName}`);

        // Find retailer
        const lastOrder = await Order.findOne({ user: customer._id }).sort({ createdAt: -1 });
        if (!lastOrder) {
            console.log("No orders found for this customer.");
            return;
        }
        const retailerId = lastOrder.items[0]?.retailer;
        console.log(`Found Retailer ID: ${retailerId} from last order #${lastOrder.orderId}`);

        // Get current balance record in DB
        const currentBalance = await CustomerJarBalance.findOne({ retailer: retailerId, customer: customer._id });
        console.log("Current CustomerJarBalance in DB:", currentBalance);

        // List all orders for this customer
        const orders = await Order.find({ user: customer._id }).sort({ createdAt: -1 });
        console.log(`\nFound ${orders.length} orders total for this customer:`);
        for (const order of orders) {
            const hasLedger = await JarLedger.exists({ order: order._id });
            console.log(`- Order ID: ${order.orderId} (${order._id}) | Status: ${order.status} | PaymentStatus: ${order.paymentStatus} | Jars: ${order.items.reduce((s,i)=>s+i.quantity,0)} | ReturnedClaimed: ${order.returnedBottlesCount} | Has Ledger Record: ${hasLedger}`);
        }

        console.log("\nInspecting Jar Ledgers in DB:");
        const ledgers = await JarLedger.find({ customer: customer._id }).sort({ createdAt: -1 });
        for (const l of ledgers) {
            console.log(`- Type: ${l.transactionType} | Delta: ${l.jarsDelta} | Held After: ${l.jarsHeldAfter} | Notes: ${l.notes} | Order: ${l.order}`);
        }

    } catch (err) {
        console.error("Error running test:", err);
    } finally {
        await mongoose.disconnect();
    }
}

runTest();
