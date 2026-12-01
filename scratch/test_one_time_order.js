import mongoose from "mongoose";
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import dotenv from "dotenv";

dotenv.config();

async function createTestOrder() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Connected to MongoDB...");

        const targetPhone = "7800730969";

        // 1. Find or create the Customer
        let customer = await AppUser.findOne({ phoneNumber: targetPhone });
        if (!customer) {
            customer = await AppUser.create({
                fullName: "Test Customer (7800730969)",
                phoneNumber: targetPhone,
                isVerified: true,
                addresses: [{
                    label: "Home",
                    fullAddress: "Sector Q Aliganj Lucknow",
                    city: "Lucknow",
                    state: "Uttar Pradesh",
                    pincode: "226024",
                    isDefault: true,
                    coordinates: {
                        lat: 26.8888,
                        lng: 80.9444
                    }
                }]
            });
            console.log("Created customer: Test Customer (7800730969)");
        } else {
            console.log(`Found existing customer: ${customer.fullName} (${customer._id})`);
            // Ensure customer has address with coordinates for map display
            if (!customer.addresses || customer.addresses.length === 0) {
                customer.addresses = [{
                    label: "Home",
                    fullAddress: "Sector Q Aliganj Lucknow",
                    city: "Lucknow",
                    state: "Uttar Pradesh",
                    pincode: "226024",
                    isDefault: true,
                    coordinates: {
                        lat: 26.8888,
                        lng: 80.9444
                    }
                }];
                await customer.save();
                console.log("Added coordinates/address to customer profile.");
            }
        }

        // 2. Find any approved Retailer
        let retailer = await User.findOne({ role: "retailer", status: "approved" });
        if (!retailer) {
            retailer = await User.findOne({ role: "retailer" });
        }
        if (!retailer) {
            console.error("No retailer found in the database to assign order to!");
            process.exit(1);
        }
        console.log(`Found Retailer: ${retailer.businessDetails?.businessName || retailer.name} (${retailer.email})`);

        // 3. Find/Create Product for this retailer
        let product = await Product.findOne({ retailer: retailer._id });
        if (!product) {
            product = await Product.create({
                name: "Difwa Premium Drinking Water",
                price: 80,
                unit: "Cans",
                retailer: retailer._id,
                stock: 150,
                category: new mongoose.Types.ObjectId()
            });
            console.log("Created test water product for this retailer.");
        }

        // 4. Create a Pending Order
        const orderId = `VND-TEST-${Date.now()}`;
        const totalAmount = product.price * 2; // 2 items

        const order = await Order.create({
            orderId,
            user: customer._id,
            items: [{
                product: product._id,
                retailer: retailer._id,
                quantity: 2,
                price: product.price,
                status: "Pending"
            }],
            totalAmount,
            status: "Pending",
            paymentStatus: "Pending",
            paymentMethod: "Cash",
            deliveryAddress: {
                address: customer.addresses[0].fullAddress || "Sector Q Aliganj Lucknow",
                city: customer.addresses[0].city || "Lucknow"
            }
        });

        console.log("-----------------------------------------");
        console.log("✅ TEST ONE-TIME ORDER CREATED SUCCESSFULLY");
        console.log(`Order ID: ${orderId}`);
        console.log(`Customer: ${customer.fullName} (${targetPhone})`);
        console.log(`Retailer: ${retailer.businessDetails?.businessName || retailer.name}`);
        console.log(`Product: ${product.name} (x2)`);
        console.log(`Total Amount: ₹${totalAmount}`);
        console.log("-----------------------------------------");

        // 5. Send Notification & FCM Push Notification
        const { createNotification } = await import("../services/notificationService.js");
        const { emitOrderUpdate } = await import("../services/socketService.js");

        const populatedOrder = await Order.findById(order._id)
            .populate("items.product")
            .populate("items.retailer", "businessDetails fullName phoneNumber")
            .populate("user", "fullName name phoneNumber phone");

        await emitOrderUpdate(order.orderId, "Pending", populatedOrder, retailer._id.toString(), customer._id.toString());

        await createNotification(retailer._id.toString(), {
            title: "New Order Received! 💧",
            message: `You have received a new order #${orderId.slice(-6).toUpperCase()} for ₹${totalAmount} from ${customer.fullName || '7800730969'}.`,
            type: "Order",
            referenceId: order._id.toString(),
            onModel: "User"
        });
        console.log("Notification, Socket, & FCM trigger completed.");

        await mongoose.disconnect();
    } catch (err) {
        console.error("Order creation failed:", err);
        process.exit(1);
    }
}

createTestOrder();
