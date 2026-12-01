import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "./models/User.js";
import AppUser from "./models/AppUser.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
    console.error("❌ Error: MONGO_URI is not defined in .env");
    process.exit(1);
}

const checkCoordinates = async () => {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(MONGO_URI);
        console.log("Connected successfully! 🚀\n");

        // 1. Fetch Vendor coordinates
        const vendor = await User.findOne({ email: "vendor@greenwashco.in" });
        if (vendor) {
            console.log("=== VENDOR STORE LOCATION ===");
            console.log(`Name:        ${vendor.name}`);
            console.log(`Address:     ${vendor.businessDetails?.location?.address || 'N/A'}`);
            console.log(`City/State:  ${vendor.businessDetails?.location?.city || 'N/A'}, ${vendor.businessDetails?.location?.state || 'N/A'}`);
            console.log(`Coordinates: Lat: ${vendor.businessDetails?.location?.coordinates?.lat}, Lng: ${vendor.businessDetails?.location?.coordinates?.lng}`);
        } else {
            console.log("❌ Vendor with email 'vendor@greenwashco.in' not found.");
        }
        console.log("");

        // 2. Fetch Customer addresses & coordinates
        // Let's print the last created customer's address coordinates
        const customer = await AppUser.findOne().sort({ createdAt: -1 });
        if (customer) {
            console.log("=== CUSTOMER DETAILS ===");
            console.log(`Name:        ${customer.fullName || customer.name}`);
            console.log(`Email:       ${customer.email}`);
            console.log(`Addresses (${customer.addresses?.length || 0}):`);
            customer.addresses?.forEach((addr, idx) => {
                console.log(`  [Address ${idx + 1}]`);
                console.log(`    Label:       ${addr.label || 'Home/Office'}`);
                console.log(`    Text:        ${addr.address}`);
                console.log(`    Coordinates: Lat: ${addr.coordinates?.lat}, Lng: ${addr.coordinates?.lng}`);
            });
        } else {
            console.log("❌ No customer found in the database.");
        }

    } catch (err) {
        console.error("❌ Error during check:", err.message);
    } finally {
        await mongoose.disconnect();
        process.exit(0);
    }
};

checkCoordinates();
