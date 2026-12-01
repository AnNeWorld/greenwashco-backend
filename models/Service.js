import mongoose from "mongoose";

const ServiceSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        required: true
    },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Category",
        required: true
    },
    images: [{
        type: String
    }],
    retailer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    status: {
        type: String,
        enum: ["Published", "Draft", "Archived"],
        default: "Published"
    },
    serviceType: {
        type: String,
        enum: ["Wash & Fold", "Dry Clean", "Iron Only", "Wash & Iron", "Express Wash"],
        required: true
    },
    pricingType: {
        type: String,
        enum: ["WEIGHT", "PIECE", "PAIR", "FIXED"],
        default: "WEIGHT"
    },
    rate: { type: Number, default: 0 },
    pricePerKg: { type: Number, default: 0 },
    pricePerPiece: { type: Number, default: 0 },
    estimatedHours: { type: Number, default: 24 },
    expressAvailable: { type: Boolean, default: false },
    expressPrice: { type: Number, default: 0 },
}, { timestamps: true });

export default mongoose.model("Service", ServiceSchema);
