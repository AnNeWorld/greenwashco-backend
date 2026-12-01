import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

import Product from '../models/Product.js';

async function checkProduct() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const product = await Product.findById('6a0fca37c1042e9f78af58f1');
    if (!product) {
      console.log('Product NOT found');
    } else {
      console.log('Product details:');
      console.log('- name:', product.name);
      console.log('- requiresBottleDeposit:', product.requiresBottleDeposit);
      console.log('- retailer:', product.retailer);
    }
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
checkProduct();
