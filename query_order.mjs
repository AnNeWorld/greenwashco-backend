import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import Order from './models/Order.js';

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const order = await Order.findOne({ $or: [{ orderId: '#69096119' }, { orderId: '69096119' }, { orderId: '##69096119' }] });
  console.log(JSON.stringify(order, null, 2));
  process.exit(0);
}
run();
