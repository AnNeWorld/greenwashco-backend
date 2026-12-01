import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import User from '../models/User.js';

async function restore() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    await User.updateOne(
      { _id: '6a04f353e7eb26ab5036abca' },
      {
        $set: {
          retailerDeliverySlabs: [],
          retailerMaxDeliveryKm: null
        }
      }
    );
    console.log('Restored slabs successfully.');

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
restore();
