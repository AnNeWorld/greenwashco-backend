// Order.items is a discriminated union (itemType: "service" | "product" | "charge"),
// so only one of these fields is ever populated per item — check all of them rather
// than assuming a "product" ref exists (that's only true for itemType "product").
export function getItemDisplayName(item) {
    return item.chargeLabel
        || item.serviceName
        || item.garmentType
        || item.productName
        || item.product?.name
        || "Item";
}
