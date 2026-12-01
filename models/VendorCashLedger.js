import mongoose from "mongoose";

const vendorCashLedgerSchema = new mongoose.Schema({
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    amount: {
        type: Number,
        required: true // Positive for cash collected, Negative for cash deposited
    },
    type: {
        type: String,
        enum: ["Collected", "Deposited"],
        required: true
    },
    description: {
        type: String,
        required: true
    },
    referenceId: {
        type: String, // Order ID, Deposit ID, etc.
        required: false
    }
}, { timestamps: true });

export default mongoose.model("VendorCashLedger", vendorCashLedgerSchema);
