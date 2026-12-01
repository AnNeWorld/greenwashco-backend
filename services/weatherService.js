import dotenv from "dotenv";
dotenv.config();

/**
 * Fetch the current weather condition using lat/lng coordinates.
 * Falls back to "Clear" if the request fails or key is missing.
 * @param {number} lat 
 * @param {number} lng 
 * @returns {Promise<string>} Weather main condition (e.g. "Rain", "Clear", "Snow", etc.)
 */
export const getWeatherCondition = async (lat, lng) => {
    try {
        const apiKey = process.env.OPENWEATHER_API_KEY;
        if (!apiKey) {
            console.warn("⚠️ [WEATHER SERVICE] OPENWEATHER_API_KEY is not configured in .env. Defaulting to 'Clear'.");
            return "Clear";
        }

        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${apiKey}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            console.error(`❌ [WEATHER SERVICE] API returned status ${response.status}`);
            return "Clear";
        }

        const data = await response.json();
        const mainCondition = data?.weather?.[0]?.main;
        
        if (mainCondition) {
            console.log(`🌦️ [WEATHER SERVICE] Detected weather: ${mainCondition} at coordinates: ${lat}, ${lng}`);
            return mainCondition;
        }

        return "Clear";
    } catch (error) {
        console.error("❌ [WEATHER SERVICE] Request failed:", error.message);
        return "Clear";
    }
};
