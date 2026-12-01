/**
 * FCM device-token helpers (multi-device).
 *
 * Source of truth is the `fcmTokens` array on User/AppUser. The legacy single
 * `fcmToken` field is still honoured on READ so existing tokens keep working
 * until they rotate. Clients keep sending ONE token per request — these helpers
 * accumulate them, so no app change is needed for multi-device support.
 */
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";

/** All push tokens for a user doc/plain object: array ∪ legacy single, deduped. */
export const tokensOf = (userDoc) => {
    if (!userDoc) return [];
    const arr = Array.isArray(userDoc.fcmTokens) ? userDoc.fcmTokens : [];
    const all = userDoc.fcmToken ? [...arr, userDoc.fcmToken] : arr;
    return [...new Set(all.filter(Boolean))];
};

/**
 * Attach a token to a user (in whichever collection they live), keeping the
 * token unique to that user (detaches it from any other account = shared device).
 */
export const attachToken = async (userId, token) => {
    if (!userId || !token) return;

    // Detach this exact token from any OTHER account
    await User.updateMany({ _id: { $ne: userId }, fcmTokens: token }, { $pull: { fcmTokens: token } });
    await User.updateMany({ _id: { $ne: userId }, fcmToken: token }, { $unset: { fcmToken: "" } });
    await AppUser.updateMany({ _id: { $ne: userId }, fcmTokens: token }, { $pull: { fcmTokens: token } });
    await AppUser.updateMany({ _id: { $ne: userId }, fcmToken: token }, { $unset: { fcmToken: "" } });

    // Add to this user (User first, else AppUser)
    const r = await User.updateOne({ _id: userId }, { $addToSet: { fcmTokens: token } });
    if (r.matchedCount === 0) {
        await AppUser.updateOne({ _id: userId }, { $addToSet: { fcmTokens: token } });
    }
};

/** Remove a token from everywhere (e.g. FCM reported it invalid). */
export const removeToken = async (token) => {
    if (!token) return;
    await User.updateMany({ fcmTokens: token }, { $pull: { fcmTokens: token } });
    await User.updateMany({ fcmToken: token }, { $unset: { fcmToken: "" } });
    await AppUser.updateMany({ fcmTokens: token }, { $pull: { fcmTokens: token } });
    await AppUser.updateMany({ fcmToken: token }, { $unset: { fcmToken: "" } });
};
