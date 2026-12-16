/**
 * Wording on the lease contract that used to be hardcoded. Each can be changed in Admin > Document Branding
 * (stored in branding.leaseWording); the values below are the defaults used until someone changes them.
 */
export interface LeaseWordingField {
  key: string;
  label: string;
  /** Default wording. */
  value: string;
  /** Arabic counterpart's key (rendered in the right-to-left input next to it). */
  keyAr: string;
  valueAr: string;
}

export const LEASE_WORDING_FIELDS: LeaseWordingField[] = [
  { key: "occupancyConditionEn", keyAr: "occupancyConditionAr", label: "Occupancy note (preamble)", value: "Occupant must be one family only", valueAr: "يجب ان يكون الساكن عائلة واحدة فقط" },
  { key: "landlordTerminationNoticePeriodEn", keyAr: "landlordTerminationNoticePeriodAr", label: "Landlord termination notice (clause 15)", value: "two weeks", valueAr: "أسبوعين" },
  { key: "earlyVacationNoticePeriodEn", keyAr: "earlyVacationNoticePeriodAr", label: "Early vacation notice (clause 20)", value: "one-month", valueAr: "شهر واحد" },
  { key: "earlyVacationCompensationEn", keyAr: "earlyVacationCompensationAr", label: "Early vacation compensation (clause 20)", value: "one month", valueAr: "شهر واحد" },
  { key: "governingLawEn", keyAr: "governingLawAr", label: "Governing law (clause 16)", value: "QATAR, LAW NO.4 for the year 2008 amendments concerning of premises and building", valueAr: "القوانين القطرية رقم 4 ،لسنة 2008 التعديلات المتعلقة بعين المؤجرة والمباني" },
  { key: "jurisdictionEn", keyAr: "jurisdictionAr", label: "Jurisdiction (clause 17)", value: "Civil Court in the STATE OF QATAR", valueAr: "المحكمة المدنية بدولة قطر" },
  { key: "inventoryReferenceEn", keyAr: "inventoryReferenceAr", label: "Inventory reference (clause 7)", value: "inventory list", valueAr: "قائمة الجرد" },
  { key: "petPolicyEn", keyAr: "petPolicyAr", label: "Pet policy (clause 22)", value: "Pets are not allowed inside the premises.", valueAr: "الحيوانات الأليفة غير مسموح بها داخل المبنى." },
];
