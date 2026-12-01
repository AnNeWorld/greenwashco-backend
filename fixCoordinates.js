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

const fixCoordinates = async () => {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(MONGO_URI);
        console.log("Connected successfully! 🚀");

        // 1. Fetch Vendor coordinates
        const vendor = await User.findOne({ email: "vendor@greenwashco.in" });
        if (!vendor || !vendor.businessDetails?.location?.coordinates) {
            console.error("❌ Vendor or vendor coordinates not found.");
            process.exit(1);
        }

        const targetLat = vendor.businessDetails.location.coordinates.lat;
        const targetLng = vendor.businessDetails.location.coordinates.lng;
        console.log(`Target coordinates (Lucknow store): Lat: ${targetLat}, Lng: ${targetLng}`);

        // 2. Fetch last Customer and update all address coordinates to match the store
        const customer = await AppUser.findOne().sort({ createdAt: -1 });
        if (customer && customer.addresses && customer.addresses.length > 0) {
            console.log(`Updating customer ${customer._id || customer.fullName || 'Test User'}...`);
            customer.addresses.forEach(addr => {
                addr.coordinates = {
                    lat: targetLat,
                    lng: targetLng
                };
            });
            await customer.save();
            console.log("Customer address coordinates updated successfully! 🎉");
        } else {
            console.error("❌ Customer or customer addresses not found in database.");
        }

    } catch (err) {
        console.error("❌ Error during update:", err.message);
    } finally {
        await mongoose.disconnect();
        process.exit(0);
    }
};

fixCoordinates();
