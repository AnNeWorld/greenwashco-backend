import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

import User from '../models/User.js';

async function list() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const retailers = await User.find({ role: 'retailer' });
    console.log(`Found ${retailers.length} retailers:`);
    for (const r of retailers) {
      console.log(`- ID: ${r._id}`);
      console.log(`  ShopName: ${r.shopName}`);
      console.log(`  Name: ${r.name}`);
      console.log(`  Email: ${r.email}`);
      console.log(`  Role: ${r.role}`);
    }
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
list();
