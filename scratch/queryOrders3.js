import mongoose from "mongoose";

const MONGO_URI = "mongodb+srv://difwaservices_db_user:RJDJ98Cc3opdnZyz@cluster0.c8z6org.mongodb.net/greenwashco?appName=Cluster0";

async function run() {
    try {
        await mongoose.connect(MONGO_URI);
        console.log("Connected to MongoDB");

        const orders = await mongoose.connection.db.collection("orders").find({}).sort({ createdAt: -1 }).limit(10).toArray();
        console.log("Last 10 orders:");
        orders.forEach(o => {
            console.log(`ID: ${o._id}, orderId: ${o.orderId}, total: ${o.totalAmount || o.total}`);
        });

        const order = await mongoose.connection.db.collection("orders").findOne({ orderId: { $regex: /F8311F9E/i } });
        if (!order) {
            console.log("Order regex F8311F9E not found in DB");
        } else {
            console.log("Regex Order found:", JSON.stringify(order, null, 2));
        }
    } catch (e) {
        console.error("Error:", e);
    } finally {
        await mongoose.disconnect();
    }
}

run();
