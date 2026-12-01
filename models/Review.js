import mongoose from "mongoose";

const ReviewSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Product",
        required: true
    },
    retailer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    order: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Order"
    },
    rating: {
        type: Number,
        required: true,
        min: 1,
        max: 5
    },
    comment: {
        type: String,
        default: ""
    },
    tags: [{
        type: String
    }],
    // System-generated reviews (e.g. an auto 1-star penalty when an order is
    // reassigned away from a vendor for non-delivery). Counted in the rating
    // average but flagged so the UI can label them and they don't block a
    // customer's own future review of the same product.
    isSystem: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });

export default mongoose.model("Review", ReviewSchema);
