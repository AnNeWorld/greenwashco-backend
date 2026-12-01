import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import Product from '../models/Product.js';

async function inspect() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    const products = await Product.find({ retailer: '6a04f353e7eb26ab5036abca' });
    console.log(`Found ${products.length} products for retailer Difwa:\n`);

    for (const p of products) {
      console.log(`Product: ${p.name}`);
      console.log(`- _id: ${p._id}`);
      console.log(`- price: ${p.price}`);
      console.log(`- requiresBottleDeposit: ${p.requiresBottleDeposit}`);
      console.log('--------------------------------------------------');
    }

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
inspect();
