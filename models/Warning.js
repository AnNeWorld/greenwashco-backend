import mongoose from "mongoose";

/**
 * An admin-issued warning to a vendor (e.g. for failing to deliver an order that
 * had to be cancelled). The vendor sees unacknowledged warnings as a popup on
 * their dashboard / app until they acknowledge (or dismiss) it.
 */
const WarningSchema = new mongoose.Schema({
    retailer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true
    },
    order: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Order"
    },
    title: {
        type: String,
        default: "⚠️ Delivery Warning"
    },
    message: {
        type: String,
        required: true
    },
    reason: {
        type: String,
        default: "non-delivery"
    },
    issuedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    },
    isAcknowledged: {
        type: Boolean,
        default: false
    },
    acknowledgedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

export default mongoose.model("Warning", WarningSchema);
