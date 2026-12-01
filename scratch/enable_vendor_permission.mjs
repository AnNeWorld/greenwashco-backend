import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import User from '../models/User.js';

async function enablePermission() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    // Enable permission for Difwa (difwaservices@gmail.com)
    const result = await User.findOneAndUpdate(
      { _id: '6a04f353e7eb26ab5036abca' },
      { $set: { deliveryChargePermission: true } },
      { new: true }
    );

    if (result) {
      console.log(`Success! Updated vendor: ${result.name}`);
      console.log(`- deliveryChargePermission: ${result.deliveryChargePermission}`);
    } else {
      console.log('Vendor with ID 6a04f353e7eb26ab5036abca not found.');
    }

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
enablePermission();
