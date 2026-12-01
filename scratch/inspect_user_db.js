import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import User from "../models/User.js";
import connectDB from "../config/db.js";

async function run() {
    await connectDB();
    const user = await User.findById("6a411b72f8d559abcfd1b48a");
    if (!user) {
        console.log("User not found!");
    } else {
        console.log("=== User Record in DB ===");
        console.log("Name:", user.name);
        console.log("Role:", user.role);
        console.log("whatsappNumber:", user.whatsappNumber);
        console.log("processingCapacityKgPerDay:", user.processingCapacityKgPerDay);
        console.log("machineCount:", user.machineCount);
        console.log("acceptedServiceTypes:", user.acceptedServiceTypes);
        console.log("businessDetails:", JSON.stringify(user.businessDetails, null, 2));
    }
    mongoose.connection.close();
}

run().catch(console.error);
