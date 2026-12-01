import mongoose from "mongoose";

const walletSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true,
        unique: true
    },
    coins: {
        type: Number,
        default: 0
    }
}, { timestamps: true });

export default mongoose.model("Wallet", walletSchema);
