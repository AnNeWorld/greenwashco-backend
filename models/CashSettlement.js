import mongoose from "mongoose";

const cashSettlementSchema = new mongoose.Schema({
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    amount: {
        type: Number,
        required: true
    },
    status: {
        type: String,
        enum: ["Pending", "Settled", "Rejected"],
        default: "Pending"
    },
    referenceNote: {
        type: String,
        default: ""
    },
    settledAt: {
        type: Date,
        default: null
    },
    settledBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User", // Admin who settled it
        default: null
    },
    paymentMethod: {
        type: String,
        enum: ["Cash", "Online"],
        default: "Cash"
    },
    razorpayOrderId: {
        type: String,
        default: null
    },
    razorpayPaymentId: {
        type: String,
        default: null
    }
}, { timestamps: true });

export default mongoose.model("CashSettlement", cashSettlementSchema, "cash_settlements");
