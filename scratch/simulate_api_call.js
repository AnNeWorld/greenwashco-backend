import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

import User from '../models/User.js';
import Product from '../models/Product.js';
import { calculateDeliveryFee } from '../controllers/deliveryChargeController.js';

async function simulate() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const vendorId = '6a04f353e7eb26ab5036abca';
    const productId = '6a0fca37c1042e9f78af58f1';

    // Mock Express request and response
    const req = {
      body: {
        vendorId,
        userLat: 26.85981704698633,
        userLng: 81.015007160604,
        addressId: '6a3aab81eac20f3620dc28f1',
        items: [
          {
            product: productId,
            retailer: vendorId,
            quantity: 1,
            price: 30
          }
        ],
        hasEmptyBottles: false,
        returnedBottlesCount: 0,
        floorNumber: 1,
        hasLift: false
      }
    };

    const res = {
      status: function(code) {
        this.statusCode = code;
        return this;
      },
      json: function(data) {
        console.log('API Response Code:', this.statusCode || 200);
        console.log('API Response Data:', JSON.stringify(data, null, 2));
      }
    };

    await calculateDeliveryFee(req, res);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
simulate();
