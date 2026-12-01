import mongoose from "mongoose";

const ProductSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        required: true
    },
    price: {
        type: Number,
        required: true
    },
    // silverPrice: {
    //     type: Number,
    //     default: 0
    // },
    // goldPrice: {
    //     type: Number,
    //     default: 0
    // },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Category",
        required: true
    },
    images: [{
        type: String // Cloudinary URLs
    }],
    stock: {
        type: Number,
        default: 0
    },
    dailyCapacity: {
        type: Number,
        default: 50
    },
    stockStatus: {
        type: String,
        enum: ["In Stock", "Out of Stock", "Low Stock"],
        default: "In Stock"   // laundry services have no physical stock limit
    },
    // sku: {
    //     type: String,
    //     unique: true,
    //     sparse: true
    // },
    retailer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User", // Assuming User model is used for Retailers too
        required: true
    },
    status: {
        type: String,
        enum: ["Published", "Draft", "Archived"],
        default: "Published"
    },
    requiresBottleDeposit: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });

ProductSchema.pre('save', async function () {
    if (this.isModified('stock')) {
        if (this.stock <= 0) {
            this.stockStatus = "Out of Stock";
        } else if (this.stock < 10) {
            this.stockStatus = "Low Stock";
        } else {
            this.stockStatus = "In Stock";
        }
    }
});

export default mongoose.model("Product", ProductSchema);
