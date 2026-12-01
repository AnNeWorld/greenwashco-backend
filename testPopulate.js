import mongoose from "mongoose";
import dotenv from "dotenv";
import Order from "./models/Order.js";
import User from "./models/User.js";
import AppUser from "./models/AppUser.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
    console.error("❌ Error: MONGO_URI is not defined in .env");
    process.exit(1);
}

const testQuery = async () => {
    try {
        console.log("Connecting to MongoDB...");
        mongoose.set("strictPopulate", false);
        await mongoose.connect(MONGO_URI);
        console.log("Connected successfully! 🚀");

        const retailer = await User.findOne({ email: "vendor@greenwashco.in" });
        if (!retailer) {
            console.error("❌ Retailer user not found.");
            process.exit(1);
        }

        const retailerId = retailer._id;
        console.log(`Testing query for retailerId: ${retailerId}`);

        const query = { $or: [{ "items.retailer": retailerId }, { reassignedFrom: retailerId }] };

        console.log("Attempting Order.find().populate()...");
        const orders = await Order.find(query)
            .populate("items.product", "name image price requiresBottleDeposit")
            .populate("rider", "name phone")
            .populate("user", "fullName name phoneNumber phone")
            .sort({ createdAt: -1 })
            .limit(1);

        console.log(`Success! Found ${orders.length} orders.`);
    } catch (err) {
        console.error("\n❌ QUERY FAILED WITH ERROR:");
        console.error(err.stack || err);
    } finally {
        await mongoose.disconnect();
        process.exit(0);
    }
};

testQuery();
