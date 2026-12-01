import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

import User from '../models/User.js';

async function updatePassword() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const user = await User.findOne({ email: 'difwaservices@gmail.com' });
    
    if (!user) {
      console.log('User not found');
      process.exit(1);
    }
    
    // Check if the current password is 1234567
    const isMatch = await bcrypt.compare('1234567', user.password);
    console.log('Does 1234567 match current password?', isMatch);
    
    if (!isMatch) {
      console.log('Updating password to 1234567...');
      const hashedPassword = await bcrypt.hash('1234567', 12);
      user.password = hashedPassword;
      await user.save();
      console.log('Password updated successfully.');
    }
    
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
updatePassword();
