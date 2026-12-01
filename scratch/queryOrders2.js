const mongoose = require("mongoose");

const MONGO_URI = "mongodb+srv://difwaservices_db_user:RJDJ98Cc3opdnZyz@cluster0.c8z6org.mongodb.net/greenwashco?appName=Cluster0";

async function run() {
    try {
        await mongoose.connect(MONGO_URI);
        console.log("Connected to MongoDB");

        const order = await mongoose.connection.db.collection("orders").findOne({ orderId: "F8311F9E" });
        if (!order) {
            console.log("Order F8311F9E not found in DB");
        } else {
            console.log("Order found:", JSON.stringify(order, null, 2));
        }
    } catch (e) {
        console.error("Error:", e);
    } finally {
        await mongoose.disconnect();
    }
}

run();
