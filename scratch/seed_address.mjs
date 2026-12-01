import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import AppUser from '../models/AppUser.js';

async function seedAddress() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    
    // Find the customer
    const user = await AppUser.findOne({ phoneNumber: '7800730969' });
    
    if (!user) {
      console.log('Customer not found');
      process.exit(1);
    }
    
    // Add new address close to retailer (26.8605469, 81.0200625)
    const newAddress = {
      label: 'Home (Near Shop)',
      fullAddress: 'Vibhav Khand 4, Gomti Nagar',
      city: 'Lucknow',
      state: 'Uttar Pradesh',
      pincode: '226010',
      isDefault: true,
      coordinates: {
        lat: 26.8610000,
        lng: 81.0210000
      }
    };
    
    // Set other addresses to not default
    if (user.addresses && user.addresses.length > 0) {
      user.addresses.forEach(addr => addr.isDefault = false);
    } else {
      user.addresses = [];
    }
    
    user.addresses.push(newAddress);
    
    await user.save();
    console.log('Successfully added a close address to customer 7800730969');
    process.exit(0);
  } catch (err) {
    console.error('Error:', err);
    process.exit(1);
  }
}

seedAddress();
