import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import User from '../models/User.js';
import Product from '../models/Product.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPath = path.resolve(path.join(__dirname, '..', '.env'));

const result = dotenv.config({ path: envPath });

async function checkRetailer() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const retailer = await User.findOne({ email: 'difwaservices@gmail.com' });
    if (!retailer) {
      console.log('Retailer not found');
      process.exit(1);
    }

    console.log('Retailer details:');
    console.log('- name:', retailer.name);
    console.log('- email:', retailer.email);
    console.log('- isBottleDepositEnabled:', retailer.isBottleDepositEnabled);
    console.log('- bottleDepositCharge:', retailer.bottleDepositCharge);
    console.log('- location coordinates:', retailer.businessDetails?.location?.coordinates);

    const products = await Product.find({ retailer: retailer._id });
    console.log(`\nProducts for this retailer (${products.length}):`);
    for (const p of products) {
      console.log(`- name: ${p.name}, requiresBottleDeposit: ${p.requiresBottleDeposit}, price: ${p.price}`);
    }

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
checkRetailer();
