import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import Product from './models/Product.js';

async function updateStock() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const product = await Product.findById('6a22587f928a16ecaba75390');
    if (!product) {
      console.log('Product not found');
      process.exit(1);
    }
    product.stock = 1000;
    product.inStock = true;
    await product.save();

    console.log('Stock updated successfully. New stock:', product.stock);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
updateStock();
