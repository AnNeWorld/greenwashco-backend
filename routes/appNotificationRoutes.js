import express from "express";
import { getMyNotifications, markAsRead, markAllAsRead, deleteNotification } from "../controllers/appNotificationController.js";
import protectAppUser from "../middleware/appAuthMiddleware.js";

const router = express.Router();

router.get("/", protectAppUser, getMyNotifications);
// Keep this BEFORE "/:id/read" so "mark-all-read" isn't captured as an :id.
router.put("/mark-all-read", protectAppUser, markAllAsRead);
router.put("/:id/read", protectAppUser, markAsRead);
router.delete("/:id", protectAppUser, deleteNotification);

export default router;
