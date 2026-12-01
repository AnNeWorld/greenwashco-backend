import mongoose from "mongoose";

const garmentBagSchema = new mongoose.Schema({
    customerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    retailerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    bagsIssued: { type: Number, default: 0 },
    bagsReturned: { type: Number, default: 0 },
    bagsOutstanding: { type: Number, default: 0 },
    depositPaid: { type: Number, default: 0 },
}, { timestamps: true });

export default mongoose.model("GarmentBag", garmentBagSchema);
