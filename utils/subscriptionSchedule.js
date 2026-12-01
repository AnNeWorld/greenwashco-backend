const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Shared by the daily order-generation cron (subscriptionService.generateWeeklyOrders)
// and the Processing Board's predictive future view (prepService), so the two never
// disagree about which day a subscription is due.
export function subscriptionTriggersOn(sub, targetDate) {
    const dayName = DAY_NAMES[targetDate.getDay()];
    const pickupDay = sub.preferredPickupDay || (sub.customDays && sub.customDays[0]);

    if (sub.frequency === "Weekly") {
        if (pickupDay && pickupDay.toLowerCase() === dayName.toLowerCase()) return true;
        return !!(sub.customDays && sub.customDays.some(d => d.toLowerCase() === dayName.toLowerCase()));
    }
    if (sub.frequency === "Bi-Weekly") {
        if (!pickupDay || pickupDay.toLowerCase() !== dayName.toLowerCase()) return false;
        const diffTime = Math.abs(targetDate - new Date(sub.startDate));
        const diffWeeks = Math.floor(diffTime / (1000 * 60 * 60 * 24 * 7));
        return diffWeeks % 2 === 0;
    }
    if (sub.frequency === "Monthly") {
        return targetDate.getDate() === new Date(sub.startDate).getDate();
    }
    return false;
}
