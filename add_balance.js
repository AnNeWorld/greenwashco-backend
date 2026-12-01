import mongoose from 'mongoose';
import dotenv from 'dotenv';
import AppUser from './models/AppUser.js';
import Transaction from './models/Transaction.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI;

const addBalance = async () => {
    try {
        await mongoose.connect(MONGO_URI);
        console.log("Connected to MongoDB.");

        const phoneNumber = "7800730969";
        const user = await AppUser.findOne({ phoneNumber });
        if (!user) {
            console.log(`User with phone ${phoneNumber} not found.`);
            process.exit(1);
        }

        const amountToAdd = 1000;
        
        // Update User Balance
        user.walletBalance = (user.walletBalance || 0) + amountToAdd;
        await user.save();
        
        // Create Razorpay simulated transaction
        const txn = new Transaction({
            user: user._id,
            amount: amountToAdd,
            type: "Credit",
            status: "Success",
            description: "Money added to wallet via Razorpay",
            referenceId: "pay_" + Math.random().toString(36).substr(2, 9),
            source: "Razorpay"
        });
        
        await txn.save();
        
        console.log(`Successfully added ${amountToAdd} to ${phoneNumber}. New balance: ${user.walletBalance}`);
        
        process.exit(0);
    } catch (error) {
        console.error("Error adding balance:", error);
        process.exit(1);
    }
};

addBalance();
