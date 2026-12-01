import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import AppUser from './models/AppUser.js';
import Transaction from './models/Transaction.js';

async function updateWallet() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const user = await AppUser.findOne({ phone: '7800730969' });
    if (!user) {
      console.log('User not found');
      process.exit(1);
    }

    user.walletBalance = (user.walletBalance || 0) + 1000;
    await user.save();

    const tx = new Transaction({
      user: user._id,
      amount: 1000,
      type: 'Credit',
      status: 'Success',
      source: 'Wallet',
      description: 'Added from Razorpay',
      referenceId: 'pay_dummy_razorpay_id_' + Date.now(),
    });
    await tx.save();

    console.log('Wallet updated successfully. New balance:', user.walletBalance);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
updateWallet();
