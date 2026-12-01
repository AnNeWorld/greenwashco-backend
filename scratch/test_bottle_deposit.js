import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import Subscription from "../models/Subscription.js";
import AppSetting from "../models/AppSetting.js";
import { generateDailyOrders } from "../services/subscriptionService.js";

dotenv.config();

async function runTests() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Connected to MongoDB...");

        // Ensure we have an AppSetting
        let appSetting = await AppSetting.findOne();
        if (!appSetting) {
            appSetting = await AppSetting.create({ bottleDepositCharge: 100 });
        } else {
            appSetting.bottleDepositCharge = 100;
            await appSetting.save();
        }
        console.log(`Global Bottle Deposit Charge: ₹${appSetting.bottleDepositCharge}`);

        // Get or Create Test Retailer
        let retailer = await User.findOne({ email: "retailer_test_bottle@difwa.com" });
        if (!retailer) {
            retailer = await User.create({
                name: "Test Retailer",
                email: "retailer_test_bottle@difwa.com",
                password: "password123",
                role: "retailer",
                bottleDepositCharge: 120, // custom retailer-level charge
                isBottleDepositEnabled: true,
                businessDetails: {
                    storeDisplayName: "Bottle Shop",
                    location: { type: "Point", coordinates: [77.5946, 12.9716] }
                }
            });
            console.log("Created Test Retailer with custom deposit fee ₹120 and enabled bottle deposit");
        } else {
            retailer.bottleDepositCharge = 120;
            retailer.isBottleDepositEnabled = true;
            await retailer.save();
        }

        // Get or Create Test Customer
        let customer = await AppUser.findOne({ phoneNumber: "9999999999" });
        if (!customer) {
            customer = await AppUser.create({
                fullName: "Test Customer",
                phoneNumber: "9999999999",
                isVerified: true,
                walletBalance: 10000
            });
        } else {
            customer.walletBalance = 10000;
            await customer.save();
        }

        // Create Test Product requiring bottle deposit
        let product = await Product.findOne({ name: "Water Can - Deposit Required" });
        if (!product) {
            product = await Product.create({
                name: "Water Can - Deposit Required",
                description: "Test description",
                price: 80,
                unit: "Cans",
                retailer: retailer._id,
                stock: 1000,
                category: new mongoose.Types.ObjectId(),
                requiresBottleDeposit: true
            });
        }
        console.log(`Product: "${product.name}", Price: ₹${product.price}`);

        // Helper function to mock one-time order calculation logic
        function calculateOneTimeDeposit(quantity, hasEmpty, returnedCount, depositCharge) {
            const returned = hasEmpty ? Math.max(0, returnedCount || 0) : 0;
            const remaining = Math.max(0, quantity - returned);
            return remaining * depositCharge;
        }

        console.log("\n==================================================");
        console.log("SCENARIO 1: ONE-TIME ORDER CALCULATIONS (Retailer Fee: ₹120)");
        console.log("==================================================");

        // Scenario 1a: Ordered 2, returns 0 empty bottles
        const fee1a = calculateOneTimeDeposit(2, false, 0, retailer.bottleDepositCharge);
        console.log(`- 2 Cans, No Empty Bottles Returned: Calculated Fee = ₹${fee1a} (Expected: ₹240)`);
        if (fee1a !== 240) throw new Error("1a failed");

        // Scenario 1b: Ordered 2, returns 2 empty bottles
        const fee1b = calculateOneTimeDeposit(2, true, 2, retailer.bottleDepositCharge);
        console.log(`- 2 Cans, 2 Empty Bottles Returned: Calculated Fee = ₹${fee1b} (Expected: ₹0)`);
        if (fee1b !== 0) throw new Error("1b failed");

        // Scenario 1c: Ordered 3, returns 1 empty bottle
        const fee1c = calculateOneTimeDeposit(3, true, 1, retailer.bottleDepositCharge);
        console.log(`- 3 Cans, 1 Empty Bottle Returned: Calculated Fee = ₹${fee1c} (Expected: ₹240)`);
        if (fee1c !== 240) throw new Error("1c failed");

        console.log("\n==================================================");
        console.log("SCENARIO 2: SUBSCRIPTION ORDER GENERATION (CRON)");
        console.log("==================================================");

        // Delete any existing orders or subscriptions to start fresh
        await Subscription.deleteMany({ user: customer._id });
        await Order.deleteMany({ user: customer._id, orderType: "Subscription" });

        // Let's create subscription 1: hasEmptyBottles = false, quantity = 2
        console.log("\nCreating Active Subscription with hasEmptyBottles = false...");
        const sub1 = await Subscription.create({
            user: customer._id,
            product: product._id,
            retailer: retailer._id,
            frequency: "Daily",
            quantity: 2,
            hasEmptyBottles: false,
            returnedBottlesCount: 0,
            paymentMethod: "Wallet",
            startDate: new Date(),
            status: "Active"
        });

        // Trigger daily order generation for Day 1 (First Delivery)
        console.log("Simulating Day 1 order generation...");
        let stats = await generateDailyOrders(new Date());
        console.log(`Generation stats:`, stats);

        // Find the generated order
        let orderDay1 = await Order.findOne({ subscriptionId: sub1._id });
        if (!orderDay1) throw new Error("Order for Day 1 not generated!");
        console.log(`- Day 1 Order - Bottle Deposit Fee Charged: ₹${orderDay1.bottleDepositFee} (Expected: ₹240)`);
        if (orderDay1.bottleDepositFee !== 240) throw new Error("Day 1 calculation incorrect!");

        // Trigger daily order generation for Day 2 (Subsequent Delivery)
        // Note: subscriptionService prevents double generation on the same day by counting orders.
        // Let's mock a different target date (tomorrow)
        console.log("\nSimulating Day 2 order generation (Tomorrow)...");
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);

        stats = await generateDailyOrders(tomorrow);
        console.log(`Generation stats:`, stats);

        // Find the generated order for Day 2
        let orders = await Order.find({ subscriptionId: sub1._id }).sort({ createdAt: -1 });
        let orderDay2 = orders[0]; // newest one
        if (orders.length !== 2) throw new Error("Day 2 order not generated!");
        console.log(`- Day 2 Order - Bottle Deposit Fee Charged: ₹${orderDay2.bottleDepositFee} (Expected: ₹0)`);
        if (orderDay2.bottleDepositFee !== 0) throw new Error("Day 2 calculation incorrect!");

        // Clean up test data
        await Subscription.deleteMany({ user: customer._id });
        await Order.deleteMany({ user: customer._id });
        console.log("\n✅ ALL SCENARIOS PASSED SUCCESSFULLY!");

    } catch (err) {
        console.error("❌ Test failed:", err);
    } finally {
        await mongoose.disconnect();
    }
}

runTests();
