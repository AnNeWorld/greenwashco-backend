import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

import User from '../models/User.js';
import PriceList from '../models/PriceList.js';

async function seed() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const retailerId = '6a4378913214991bf86ce9b8';
    const retailer = await User.findById(retailerId);

    if (!retailer) {
      console.error('Retailer not found!');
      process.exit(1);
    }

    console.log(`Found Retailer: ${retailer.name} (${retailer.email})`);

    // Ensure shopName is populated so it doesn't show up blank in the app
    if (!retailer.shopName || retailer.shopName.trim() === '') {
      retailer.shopName = 'GreenWash Test Shop';
      await retailer.save();
      console.log('Updated shopName to: "GreenWash Test Shop"');
    }

    // Clear existing PriceList entries for this test vendor
    const deletedCount = await PriceList.deleteMany({ retailerId });
    console.log(`Cleared ${deletedCount.deletedCount} existing PriceList entries.`);

    // Define standard garments and service types
    const garments = [
      'T-Shirt', 'Shirt', 'Sleeveless', 'Skirt', 'Polo', 
      'Suit', 'Jean', 'Saree', 'Bedsheet', 'Towel', 'Undergarment'
    ];
    
    const services = ['Wash & Fold', 'Dry Clean', 'Iron Only', 'Wash & Iron', 'Express'];

    // Map base prices
    const basePrices = {
      'T-Shirt': { 'Wash & Fold': 40, 'Dry Clean': 90, 'Iron Only': 15, 'Wash & Iron': 55, 'Express': 80 },
      'Shirt': { 'Wash & Fold': 50, 'Dry Clean': 99, 'Iron Only': 15, 'Wash & Iron': 65, 'Express': 90 },
      'Sleeveless': { 'Wash & Fold': 45, 'Dry Clean': 85, 'Iron Only': 12, 'Wash & Iron': 55, 'Express': 80 },
      'Skirt': { 'Wash & Fold': 60, 'Dry Clean': 110, 'Iron Only': 20, 'Wash & Iron': 75, 'Express': 100 },
      'Polo': { 'Wash & Fold': 50, 'Dry Clean': 95, 'Iron Only': 15, 'Wash & Iron': 65, 'Express': 90 },
      'Suit': { 'Wash & Fold': 150, 'Dry Clean': 299, 'Iron Only': 50, 'Wash & Iron': 199, 'Express': 250 },
      'Jean': { 'Wash & Fold': 60, 'Dry Clean': 119, 'Iron Only': 20, 'Wash & Iron': 80, 'Express': 110 },
      'Saree': { 'Wash & Fold': 80, 'Dry Clean': 150, 'Iron Only': 30, 'Wash & Iron': 100, 'Express': 140 },
      'Bedsheet': { 'Wash & Fold': 70, 'Dry Clean': 130, 'Iron Only': 25, 'Wash & Iron': 90, 'Express': 120 },
      'Towel': { 'Wash & Fold': 30, 'Dry Clean': 60, 'Iron Only': 10, 'Wash & Iron': 40, 'Express': 50 },
      'Undergarment': { 'Wash & Fold': 20, 'Dry Clean': 40, 'Iron Only': 5, 'Wash & Iron': 25, 'Express': 35 }
    };

    let count = 0;
    for (const garment of garments) {
      for (const service of services) {
        const price = basePrices[garment][service] || 40;
        await PriceList.create({
          retailerId,
          garmentType: garment,
          serviceType: service,
          pricePerPiece: price,
          expressPrice: Math.round(price * 1.5),
          isActive: true
        });
        count++;
      }
    }

    console.log(`Successfully created ${count} PriceList entries for "${retailer.shopName}" 🧺`);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
seed();
