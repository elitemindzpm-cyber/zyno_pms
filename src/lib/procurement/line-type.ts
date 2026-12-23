/** The PO / GRN line tables store only CAPEX, OPEX or INVENTORY; the item master has its own finer types. */
export function procLineType(itemType?: string | null, budgetType?: string | null): "CAPEX" | "OPEX" | "INVENTORY" {
  if (String(budgetType || "").toUpperCase() === "CAPEX" || itemType === "asset") return "CAPEX";
  if (itemType === "maintenance_spare" || itemType === "consumable") return "INVENTORY";
  return "OPEX";
}
