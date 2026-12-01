import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import User from "../models/User.js";
import connectDB from "../config/db.js";

async function run() {
    await connectDB();
    const userId = "6a411b72f8d559abcfd1b48a";
    const user = await User.findById(userId);
    if (!user) {
        console.log("User not found!");
        return;
    }

    console.log("Before Update - deliverySlots:", user.businessDetails?.deliverySlots);

    // Simulate update profile with delivery slots
    const businessDetails = {
        businessName: "FreshPress Store New",
        deliverySlots: ["8-9 AM", "10-11 AM", "4-5 PM"]
    };

    user.businessDetails = {
        ...user.toObject().businessDetails,
        ...businessDetails,
        location: {
            ...(user.businessDetails?.location || {}),
            ...(businessDetails.location || {})
        }
    };
    user.markModified("businessDetails");

    await user.save();

    // Re-fetch to verify
    const updatedUser = await User.findById(userId);
    console.log("After Update - deliverySlots:", updatedUser.businessDetails?.deliverySlots);

    mongoose.connection.close();
}

run().catch(console.error);
