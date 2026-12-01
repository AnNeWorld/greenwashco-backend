import mongoose from "mongoose";

const walletTransactionSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    amount: {
        type: Number,
        required: true
    },
    type: {
        type: String,
        enum: ["Credit", "Debit"],
        required: true
    },
    reason: {
        type: String,
        required: true
    },
    orderId: {
        type: String
    },
    claimId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "DamageClaim"
    }
}, { timestamps: true });

export default mongoose.model("WalletTransaction", walletTransactionSchema);
