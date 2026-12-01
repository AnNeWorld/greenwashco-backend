import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import User from './models/User.js';
import WalletTransaction from './models/WalletTransaction.js';

async function updateWallet() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const user = await User.findOne({ phone: '7800730969' });
    if (!user) {
      console.log('User not found');
      process.exit(1);
    }

    user.walletBalance = (user.walletBalance || 0) + 1000;
    await user.save();

    const tx = new WalletTransaction({
      user: user._id,
      amount: 1000,
      type: 'credit',
      category: 'Deposit',
      status: 'success',
      referenceType: 'Order',
      description: 'Wallet top-up via Razorpay',
      razorpayPaymentId: 'pay_dummy_razorpay_id_' + Date.now(),
      balanceAfter: user.walletBalance,
      createdAt: new Date(),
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
