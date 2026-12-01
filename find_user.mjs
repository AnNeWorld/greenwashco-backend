import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import AppUser from './models/AppUser.js';
import User from './models/User.js';

async function findUser() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const appUsers = await AppUser.find({ phone: { $regex: '7800730969' } });
    console.log('AppUsers found:', appUsers.map(u => u.phone));
    
    const users = await User.find({ phone: { $regex: '7800730969' } });
    console.log('Users found:', users.map(u => u.phone));
    
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
findUser();
