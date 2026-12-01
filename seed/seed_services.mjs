import mongoose from "mongoose";
import "dotenv/config";

import User from "../models/User.js";
import Category from "../models/Category.js";
import Service from "../models/Service.js";

const MONGO_URI =
    process.env.MONGO_URI ||
    "mongodb+srv://difwaservices_db_user:RJDJ98Cc3opdnZyz@cluster0.c8z6org.mongodb.net/greenwashco?appName=Cluster0";

// Per-service defaults: [pricePerKg, pricePerPiece, estimatedHours, expressAvailable, expressPrice]
const SERVICE_DEFAULTS = {
    "Wash & Fold":  { pricePerKg: 69,  pricePerPiece: 40,  estimatedHours: 24, expressAvailable: true,  expressPrice: 129 },
    "Dry Clean":    { pricePerKg: 0,   pricePerPiece: 99,  estimatedHours: 48, expressAvailable: false, expressPrice: 0   },
    "Iron Only":    { pricePerKg: 0,   pricePerPiece: 15,  estimatedHours: 12, expressAvailable: false, expressPrice: 0   },
    "Wash & Iron":  { pricePerKg: 99,  pricePerPiece: 55,  estimatedHours: 36, expressAvailable: false, expressPrice: 0   },
    "Express Wash": { pricePerKg: 129, pricePerPiece: 80,  estimatedHours: 12, expressAvailable: false, expressPrice: 0   },
};

const SERVICE_DESCRIPTIONS = {
    "Wash & Fold":  "Machine washed, tumble dried, and neatly folded. Best for everyday clothes.",
    "Dry Clean":    "Chemical cleaning for delicate fabrics: suits, sarees, silk, and formal wear.",
    "Iron Only":    "Crisp steam press for clothes you supply freshly washed.",
    "Wash & Iron":  "Full wash + steam iron for a wrinkle-free finish. Ideal for shirts and trousers.",
    "Express Wash": "Turnaround under 12 hours. Wash & fold in a hurry.",
};

const CAT_NAME_MAP = {
    "Wash & Fold":  "Wash & Fold",
    "Dry Clean":    "Dry Cleaning",
    "Iron Only":    "Ironing",
    "Wash & Iron":  "Wash & Fold",
    "Express Wash": "Express Wash",
};

async function seedServices() {
    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB (greenwashco) ✅");

    // Load categories
    const cats = await Category.find({});
    const catByName = Object.fromEntries(cats.map(c => [c.name, c._id]));
    console.log("Categories found:", Object.keys(catByName));

    // Load retailers
    const retailers = await User.find({ role: "retailer" }).select(
        "_id name businessDetails acceptedServiceTypes"
    );
    console.log(`Retailers found: ${retailers.length}`);

    let created = 0;
    let skipped = 0;

    for (const retailer of retailers) {
        const types = retailer.acceptedServiceTypes?.length
            ? retailer.acceptedServiceTypes
            : Object.keys(SERVICE_DEFAULTS);

        for (const serviceType of types) {
            const defaults = SERVICE_DEFAULTS[serviceType];
            if (!defaults) continue;

            const catName = CAT_NAME_MAP[serviceType] || "Wash & Fold";
            const categoryId = catByName[catName];
            if (!categoryId) {
                console.warn(`  ⚠️  Category "${catName}" not found for ${serviceType}, skipping`);
                continue;
            }

            // Skip if already exists
            const exists = await Service.findOne({ retailer: retailer._id, serviceType });
            if (exists) {
                skipped++;
                continue;
            }

            await Service.create({
                name: serviceType,
                description: SERVICE_DESCRIPTIONS[serviceType],
                category: categoryId,
                retailer: retailer._id,
                serviceType,
                pricePerKg: defaults.pricePerKg,
                pricePerPiece: defaults.pricePerPiece,
                estimatedHours: defaults.estimatedHours,
                expressAvailable: defaults.expressAvailable,
                expressPrice: defaults.expressPrice,
                status: "Published",
            });
            created++;
        }

        const shopName = retailer.businessDetails?.businessName || retailer.name;
        console.log(`  ✅ ${shopName}: seeded ${types.length} service(s)`);
    }

    console.log(`\nDone. Created: ${created}, Skipped (already existed): ${skipped}`);
    await mongoose.disconnect();
}

seedServices().catch(err => {
    console.error("Seed failed:", err.message);
    process.exit(1);
});
