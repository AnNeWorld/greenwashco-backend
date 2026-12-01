import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "./models/User.js";
import PriceList from "./models/PriceList.js";

dotenv.config();

const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
    console.error("❌ Error: MONGO_URI is not defined in .env");
    process.exit(1);
}

const seedPrices = async () => {
    try {
        console.log("Connecting to MongoDB...");
        await mongoose.connect(MONGO_URI);
        console.log("Connected successfully! 🚀");

        // Find the retailer user
        const retailer = await User.findOne({ email: "vendor@greenwashco.in" });
        if (!retailer) {
            console.error("❌ Error: Could not find user with email 'vendor@greenwashco.in'. Make sure the account exists.");
            process.exit(1);
        }

        console.log(`Found retailer: ${retailer.name} (${retailer._id})`);

        // Standard garments and price matrices to insert
        const garmentMatrix = [
            { garment: "T-Shirt", services: [
                { type: "Wash & Fold", price: 40 },
                { type: "Wash & Iron", price: 55 },
                { type: "Iron Only", price: 15 },
                { type: "Dry Clean", price: 80 }
            ]},
            { garment: "Shirt", services: [
                { type: "Wash & Fold", price: 45 },
                { type: "Wash & Iron", price: 60 },
                { type: "Iron Only", price: 20 },
                { type: "Dry Clean", price: 90 }
            ]},
            { garment: "Jeans", services: [
                { type: "Wash & Fold", price: 60 },
                { type: "Wash & Iron", price: 80 },
                { type: "Iron Only", price: 25 },
                { type: "Dry Clean", price: 120 }
            ]},
            { garment: "Saree", services: [
                { type: "Wash & Iron", price: 180 },
                { type: "Iron Only", price: 60 },
                { type: "Dry Clean", price: 250 }
            ]},
            { garment: "Bed Sheet", services: [
                { type: "Wash & Fold", price: 80 },
                { type: "Wash & Iron", price: 110 },
                { type: "Iron Only", price: 30 },
                { type: "Dry Clean", price: 150 }
            ]}
        ];

        // Delete any existing prices for this retailer to start clean
        console.log("Clearing old price list entries for this retailer...");
        await PriceList.deleteMany({ retailerId: retailer._id });

        const priceEntries = [];
        for (const item of garmentMatrix) {
            for (const svc of item.services) {
                priceEntries.push({
                    retailerId: retailer._id,
                    garmentType: item.garment,
                    serviceType: svc.type,
                    pricePerPiece: svc.price,
                    expressPrice: svc.price * 1.5, // Express delivery is 1.5x price
                    isActive: true
                });
            }
        }

        console.log(`Inserting ${priceEntries.length} price matrix entries...`);
        await PriceList.insertMany(priceEntries);
        console.log("Price matrix seeded successfully! 🎉");

    } catch (err) {
        console.error("❌ Seeding failed with error:", err.message);
    } finally {
        await mongoose.disconnect();
        console.log("Disconnected from database.");
        process.exit(0);
    }
};

seedPrices();
