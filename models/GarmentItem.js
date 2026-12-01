import mongoose from "mongoose";

const garmentItemSchema = new mongoose.Schema({
    orderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Order",
        required: true
    },
    retailerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    garmentType: {
        type: String,
        required: true
        // shirt, trouser, kurta, saree, jacket, etc.
    },
    serviceType: {
        type: String,
        enum: ["Wash & Fold", "Dry Clean", "Iron Only", "Wash & Iron", "Express"],
        required: true
    },
    status: {
        type: String,
        enum: ["Received", "Washing", "Drying", "Ironing", "Packed", "Ready"],
        default: "Received"
    },
    condition: {
        type: String,
        enum: ["Good", "Stained", "Damaged"],
        default: "Good"
    },
    tagNumber: {
        type: String,
        required: true
    },
    notes: { type: String, default: "" },
    imageOnPickup: { type: String, default: null },
}, { timestamps: true });

export default mongoose.model("GarmentItem", garmentItemSchema);
