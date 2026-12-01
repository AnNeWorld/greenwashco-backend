import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import Product from '../models/Product.js';

async function enableProductDeposit() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    const result = await Product.findOneAndUpdate(
      { _id: '6a0fca37c1042e9f78af58f1' },
      { $set: { requiresBottleDeposit: true } },
      { new: true }
    );

    if (result) {
      console.log(`Success! Updated product: ${result.name}`);
      console.log(`- requiresBottleDeposit: ${result.requiresBottleDeposit}`);
    } else {
      console.log('Product with ID 6a0fca37c1042e9f78af58f1 not found.');
    }

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
enableProductDeposit();
