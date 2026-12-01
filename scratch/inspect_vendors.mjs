import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import DeliveryChargeSetting from '../models/DeliveryChargeSetting.js';

async function inspect() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    const globalSetting = await DeliveryChargeSetting.findOne({ isActive: true });
    console.log('Global Delivery Charge Settings:');
    console.log(JSON.stringify(globalSetting, null, 2));

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
inspect();
