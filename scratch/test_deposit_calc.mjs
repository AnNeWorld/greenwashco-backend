import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import { calculateDeliveryFee } from '../controllers/deliveryChargeController.js';

async function testCalc() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB.');

    const resObj = () => {
      let responseData = null;
      return {
        status: function(code) {
          this.statusCode = code;
          return this;
        },
        json: function(data) {
          responseData = data;
          return this;
        },
        getData: () => responseData
      };
    };

    // Case 1: Customer selects NO (does not have empty bottles to return, hasEmptyBottles = false)
    // They are ordering 3 cans of 20l can.
    console.log('\n--- Case 1: hasEmptyBottles = false (No empty bottles to return) ---');
    const req1 = {
      body: {
        vendorId: '6a04f353e7eb26ab5036abca', // Difwa
        userLat: 26.87,
        userLng: 81.03,
        items: [
          { product: '6a0fca37c1042e9f78af58f1', quantity: 3 } // 20l can (requires deposit)
        ],
        hasEmptyBottles: false
      }
    };
    const res1 = resObj();
    await calculateDeliveryFee(req1, res1);
    console.log('Bottle Deposit Fee:', res1.getData().bottleDepositFee);
    console.log('Full Response:', JSON.stringify(res1.getData(), null, 2));

    // Case 2: Customer selects YES (has empty bottles to return, returnedBottlesCount = 3)
    console.log('\n--- Case 2: hasEmptyBottles = true, returnedBottlesCount = 3 ---');
    const req2 = {
      body: {
        vendorId: '6a04f353e7eb26ab5036abca', // Difwa
        userLat: 26.87,
        userLng: 81.03,
        items: [
          { product: '6a0fca37c1042e9f78af58f1', quantity: 3 } // 20l can
        ],
        hasEmptyBottles: true,
        returnedBottlesCount: 3
      }
    };
    const res2 = resObj();
    await calculateDeliveryFee(req2, res2);
    console.log('Bottle Deposit Fee:', res2.getData().bottleDepositFee);
    console.log('Full Response:', JSON.stringify(res2.getData(), null, 2));

    // Case 3: Customer selects YES but only returns 1 bottle (returnedBottlesCount = 1)
    console.log('\n--- Case 3: hasEmptyBottles = true, returnedBottlesCount = 1 ---');
    const req3 = {
      body: {
        vendorId: '6a04f353e7eb26ab5036abca', // Difwa
        userLat: 26.87,
        userLng: 81.03,
        items: [
          { product: '6a0fca37c1042e9f78af58f1', quantity: 3 } // 20l can
        ],
        hasEmptyBottles: true,
        returnedBottlesCount: 1
      }
    };
    const res3 = resObj();
    await calculateDeliveryFee(req3, res3);
    console.log('Bottle Deposit Fee:', res3.getData().bottleDepositFee);
    console.log('Full Response:', JSON.stringify(res3.getData(), null, 2));

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
testCalc();
