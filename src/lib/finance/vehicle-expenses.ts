// Company vehicles are cost centers named "<number> - <vehicle> (<model year> <brand>)".
export interface CompanyVehicle { id: string; vehicleNo: string; name: string; vehicleName: string; model: string; brandName: string }

export const VEHICLE_MANAGER = "Fleet & Transport";

export function parseVehicle(cc: { id: string | number; code: string; name: string }): CompanyVehicle {
  const text = String(cc.name || "").replace(new RegExp(`^${String(cc.code).replace(/[^\w]/g, "\\$&")}\\s*-\\s*`), "");
  const m = /^(.*?)\s*\((?:(\d{4})\s+)?([^)]*)\)\s*$/.exec(text);
  return {
    id: String(cc.id), vehicleNo: String(cc.code), name: String(cc.name || cc.code),
    vehicleName: m ? m[1] : text || String(cc.code), model: m?.[2] || "—", brandName: m?.[3] || "—",
  };
}

export const VEHICLE_CATEGORIES = ["Fuel & Running", "Repair & Maintenance", "Insurance & Istimara", "Other Vehicle Expense"] as const;
export type VehicleCategory = (typeof VEHICLE_CATEGORIES)[number];

/** Category of an expense line. What the user wrote decides; the ledger name is used when the text says nothing. */
export function vehicleCategory(description: string, accountName: string): VehicleCategory {
  for (const text of [description.toLowerCase(), accountName.toLowerCase()]) {
    if (/insur|istimara|registration/.test(text)) return "Insurance & Istimara";
    if (/fuel|petrol|diesel|woqod/.test(text)) return "Fuel & Running";
    if (/tyre|tire|battery|\boil\b|servic|repair|maint|brake|spare/.test(text)) return "Repair & Maintenance";
  }
  return "Other Vehicle Expense";
}
