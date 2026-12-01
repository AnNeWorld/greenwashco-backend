/**
 * Reverse geocode coordinates to address, city, and pincode.
 */
export const reverseGeocode = async (lat, lng) => {
    try {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;
        if (!apiKey) {
            console.warn("⚠️ GOOGLE_MAPS_API_KEY not set. Falling back to OpenStreetMap Nominatim for reverse geocoding.");
            const response = await fetch(
                `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=en`,
                {
                    headers: {
                        "User-Agent": "GreenWashCo-Backend/1.0",
                        "Accept-Language": "en"
                    }
                }
            );
            if (!response.ok) {
                throw new Error(`Nominatim API responded with status ${response.status}`);
            }
            const data = await response.json();
            if (data && data.address) {
                const address = data.display_name || "";
                const city = data.address.city || data.address.town || data.address.village || data.address.municipality || data.address.county || "";
                const pincode = data.address.postcode || "";
                const state = data.address.state || "";
                const area = [
                    data.address.road,
                    data.address.neighbourhood || data.address.suburb || data.address.quarter
                ].filter(Boolean).join(", ");

                return { address, area, city, pincode, state };
            }
            throw new Error("Failed to parse Nominatim response");
        }

        const response = await fetch(
            `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${apiKey}`
        );
        const data = await response.json();

        if (data.status === "OK") {
            const result = data.results[0];
            const address = result.formatted_address;

            const find = (type) =>
                result.address_components.find(c => c.types.includes(type))?.long_name || "";

            const city =
                find("locality") || find("administrative_area_level_3") || find("administrative_area_level_2");
            const pincode = find("postal_code");
            const state = find("administrative_area_level_1");

            // Granular street/area, useful for autofilling an "Area / Locality" field
            const area = [
                find("route"),
                find("sublocality") || find("sublocality_level_1") || find("neighborhood")
            ].filter(Boolean).join(", ");

            return { address, area, city, pincode, state };
        }
        throw new Error(`Google API status: ${data.status}`);
    } catch (err) {
        console.error("Reverse geocoding failed:", err.message);
        throw err;
    }
};
