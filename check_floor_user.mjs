import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import Product from './models/Product.js';
import User from './models/User.js';

async function checkProductVendor() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to DB.');

    // Find product containing 'primium water'
    const product = await Product.findOne({ name: /primium water/i });
    if (product) {
      console.log('--- Product Found ---');
      console.log('ID:', product._id);
      console.log('Name:', product.name);
      console.log('Retailer (Vendor) ID:', product.retailer);

      const vendor = await User.findById(product.retailer);
      if (vendor) {
        console.log('--- Vendor Details ---');
        console.log('ID:', vendor._id);
        console.log('Name:', vendor.name);
        console.log('Email:', vendor.email);
        console.log('Role:', vendor.role);
        console.log('Floor Charges Config:', JSON.stringify(vendor.floorCharges, null, 2));
      } else {
        console.log('Vendor not found for this product.');
      }
    } else {
      console.log('Product "primium water" not found.');
    }

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
checkProductVendor();
