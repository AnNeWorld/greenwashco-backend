import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import User from '../models/User.js';
import { calculateDeliveryFee } from '../controllers/deliveryChargeController.js';

async function testFlow() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    // 1. Simulate saving custom delivery charge slabs for Difwa
    console.log('Saving custom slabs for Difwa...');
    const slabs = [
      { minKm: 0, maxKm: 3, charge: 35 },
      { minKm: 3, maxKm: 6, charge: 65 }
    ];
    await User.updateOne(
      { _id: '6a04f353e7eb26ab5036abca' },
      {
        $set: {
          retailerDeliverySlabs: slabs,
          retailerMaxDeliveryKm: 10
        }
      }
    );
    console.log('Custom slabs saved successfully.');

    // 2. Call calculateDeliveryFee controller directly
    console.log('Simulating calculateDeliveryFee request...');
    const req = {
      body: {
        vendorId: '6a04f353e7eb26ab5036abca',
        userLat: 26.87, // ~1.76 km from Difwa's coordinates (26.8604847, 81.0200624)
        userLng: 81.03,
        items: []
      }
    };

    let responseData = null;
    const res = {
      status: function(code) {
        this.statusCode = code;
        return this;
      },
      json: function(data) {
        responseData = data;
        return this;
      }
    };

    await calculateDeliveryFee(req, res);
    console.log('Response Status:', res.statusCode);
    console.log('Response Body:', JSON.stringify(responseData, null, 2));

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
testFlow();
