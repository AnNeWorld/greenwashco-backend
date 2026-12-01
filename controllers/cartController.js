import Cart from "../models/Cart.js";
import Product from "../models/Product.js";
import PriceList from "../models/PriceList.js";

export const addToCart = async (req, res) => {
    try {
        const { productId, quantity } = req.body;
        const userId = req.userId;

        let itemModel = "Product";
        let product = await Product.findById(productId);
        if (!product) {
            product = await PriceList.findById(productId);
            if (product) {
                itemModel = "PriceList";
            }
        }

        if (!product) {
            return res.status(404).json({ message: "Item not found" });
        }

        const retailerId = itemModel === "PriceList" ? product.retailerId : product.retailer;

        let cart = await Cart.findOne({ user: userId });

        if (!cart) {
            cart = new Cart({
                user: userId,
                retailer: retailerId,
                items: []
            });
        }

        // Prevent multi-shop cart
        if (cart.retailer && cart.retailer.toString() !== retailerId.toString()) {
            return res.status(400).json({
                message: "Cart already contains items from another shop"
            });
        }

        const existingItem = cart.items.find(
            item => item.product.toString() === productId
        );

        const currentPrice = itemModel === "Product" ? product.price : product.pricePerPiece;

        if (existingItem) {
            const newQuantity = existingItem.quantity + quantity;
            if (itemModel === "Product" && newQuantity > product.stock) {
                return res.status(400).json({
                    message: `Only ${product.stock}kg available in stock`
                });
            }
            existingItem.quantity = newQuantity;
            existingItem.price = currentPrice; // Update to latest price
        } else {
            if (itemModel === "Product" && quantity > product.stock) {
                return res.status(400).json({
                    message: `Only ${product.stock}kg available in stock`
                });
            }
            cart.items.push({
                product: productId,
                itemModel,
                quantity,
                price: currentPrice
            });
        }

        // Remove if quantity = 0
        cart.items = cart.items.filter(item => item.quantity > 0);
        // If cart becomes empty, reset retailer
        if (cart.items.length === 0) {
            cart.retailer = null;
        }
        await cart.save();

        res.json({
            success: true,
            cart
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateCartItem = async (req, res) => {
    try {
        const { productId, quantity } = req.body;
        const userId = req.userId;

        let cart = await Cart.findOne({ user: userId });
        if (!cart) {
            return res.status(404).json({ message: "Cart not found" });
        }

        const item = cart.items.find(
            item => item.product.toString() === productId
        );

        if (!item) {
            return res.status(404).json({ message: "Item not found in cart" });
        }

        let itemModel = "Product";
        let product = await Product.findById(productId);
        if (!product) {
            product = await PriceList.findById(productId);
            if (product) {
                itemModel = "PriceList";
            }
        }
        if (!product) {
            return res.status(404).json({ message: "Item not found" });
        }

        if (itemModel === "Product" && quantity > product.stock) {
            return res.status(400).json({
                message: `Only ${product.stock}kg available in stock`
            });
        }

        item.quantity = quantity;

        // Remove if quantity = 0
        if (quantity <= 0) {
            cart.items = cart.items.filter(i => i.product.toString() !== productId);
        }

        // Reset retailer if cart empty
        if (cart.items.length === 0) {
            cart.retailer = null;
        }

        await cart.save();
        res.json({ success: true, cart });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const removeFromCart = async (req, res) => {
    try {
        const { productId } = req.params;
        const userId = req.userId;

        let cart = await Cart.findOne({ user: userId });
        if (!cart) {
            return res.status(404).json({ message: "Cart not found" });
        }

        cart.items = cart.items.filter(
            item => item.product.toString() !== productId
        );

        // Reset retailer if cart empty
        if (cart.items.length === 0) {
            cart.retailer = null;
        }

        await cart.save();
        res.json({ success: true, cart });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getCart = async (req, res) => {
    try {

        const cart = await Cart.findOne({ user: req.userId })
            .populate("items.product");

        res.json({
            success: true,
            cart
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
export const clearCart = async (req, res) => {
    try {

        await Cart.findOneAndDelete({ user: req.userId });

        res.json({
            success: true,
            message: "Cart cleared"
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};