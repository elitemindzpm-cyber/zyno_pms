import { showDate } from "@/lib/date-utils";
import { updateUnitForLease } from "@/lib/unit-lookup";
import { leaseOverlapsDateRange } from "@/lib/lease-availability";
import { kvStore } from "@/lib/kv-store";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { useAppData } from "@/lib/app-data-context";
import { fetchAssets, updateAsset, db, type Asset as DbAsset } from "@/lib/db";
import { postVoucherWithLines } from "@/lib/finance/voucher-persist";
import { generateLeaseAgreementBlob } from "@/components/lease-agreement-template";
import { LeaseRenewalStepperModal, type RenewalSubmitData } from "@/components/lease-renewal-stepper-modal";
import { getTodayIST, getCurrentISTDate, formatDateDDMMYYYY } from "@/lib/date-utils";
import {
  AlertCircle,
  BadgeCheck,
  Banknote,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  DoorOpen,
  Download,
  FileCheck2,
  FileSignature,
  Info,
  Key,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  customerIdentityMasters,
  documentVerificationMasters,
  keyHandoverMasters,
  leaseLifecycleSteps,
  leaseStatusMasters,
  reservationStatusMasters,
  securitySettlementMasters,
  voucherDocumentMasters,
} from "@/lib/reference-data";
import { ReceiptModal, type TenantReceiptDetails } from "@/components/receipt-modal";
import { useFinanceStore } from "@/lib/finance/finance-store";

export const Route = createFileRoute("/prop-mgr/leasing")({
  component: LeasingPage,
});

type ReservationStatus = "reserved" | "converted" | "expired" | "released";
type CustomerStatus = "draft" | "active" | "duplicate";
type VerificationStatus = "pending" | "verified" | "rejected" | "info_required";
type LeaseStatus =
  | "draft"
  | "documents_pending"
  | "documents_verified"
  | "tenant_signed_pending_collection"
  | "collection_completed"
  | "pending_landlord_signature"
  | "fully_signed"
  | "active"
  | "renewal_due"
  | "renewed"
  | "non_renewal"
  | "checkout"
  | "closed";
type PdcStatus = "received" | "deposited" | "cleared" | "returned" | "replaced" | "cancelled";

type Unit = {
  id: string;
  property: string;
  unit: string;
  status: "Available" | "Reserved" | "Occupied" | "Vacant - Under Maintenance";
  rent: number;
};

type Customer = {
  id: string;
  customerId?: string;
  customer_code?: string;
  name: string;
  type: "individual" | "company";
  qatarId: string;
  passport: string;
  crNumber: string;
  nationality?: string;
  mobile: string;
  email: string;
  permanentAddress?: string;
  localAddress?: string;
  authorizedSignatory?: string;
  emergencyContact?: string;
  employerInfo?: string;
  status: CustomerStatus;
};

type Reservation = {
  customerId?: string;
  id: string;
  property: string;
  unit: string;
  tenantName: string;
  agent?: string;
  startDate: string;
  validUntil: string;
  rent: number;
  status: ReservationStatus;
  remarks?: string;
  proposedEndDate?: string;
};

type TenantDocument = {
  id: string;
  customerId: string;
  name: string;
  mandatory: boolean;
  status: VerificationStatus;
  expiryDate: string;
  reviewer: string;
  remarks: string;
  file?: string;
};

type Lease = {
  id: string;
  customerId: string;
  reservationId: string;
  property: string;
  unit: string;
  tenantName: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  securityDeposit: number;
  pdcCount: number;
  paymentFrequency: "monthly" | "quarterly" | "half_yearly" | "yearly" | "semi-annual" | "annual";
  gracePeriodDays: number;
  penalties: string;
  maintenanceResponsibility: string;
  utilityResponsibility: string;
  parkingDetails: string;
  specialConditions: string;
  noticePeriodDays: number;
  status: LeaseStatus;
  tenantSignedAt?: string;
  landlordSignedAt?: string;
  signedDocument?: string;
  receivedBy?: string;
  landlordPackageSubmittedAt?: string;
  sharedWithTenant?: boolean;
  collectionCompleted: boolean;
  renewalOf?: string;
  contractNumber?: string;
  depositReceiptFile?: string;
  depositMethod?: string;
  depositReceiptNo?: string;
  pdcBatchFile?: string;
};

type Pdc = {
  id: string;
  leaseId: string;
  chequeNo: string;
  bank: string;
  date: string;
  amount: number;
  status: PdcStatus;
  payerName?: string;
  period?: string;
  file?: string;
  // Renewal / reservation-sourced PDCs carry the tenancy they belong to.
  unit?: string;
  property?: string;
  tenantName?: string;
  tenureStart?: string;
  tenureEnd?: string;
};

type PdcRow = {
  chequeNo: string;
  bank: string;
  amount: string;
  maturityDate: string;
  file: string;
};

type KeyNotice = {
  id: string;
  leaseId: string;
  recipient: string;
  handoverAt: string;
  handoverTime?: string;
  status: "ready" | "sent" | "blocked";
  note: string;
  authorizedCollector?: string;
  keysSummary?: string;
  staffContact?: string;
  outstandingRequirements?: string;
};

type KeyHandover = {
  id: string;
  leaseId: string;
  handoverAt?: string;
  keys: number;
  keyType?: string;
  accessCards: number;
  parkingRemotes: number;
  parkingDeviceDetails?: string;
  electricityMeterReading?: string;
  waterMeterReading?: string;
  meterInfo?: string;
  unitCondition?: string;
  cleanliness?: string;
  acWorking?: boolean;
  plumbingOk?: boolean;
  electricalOk?: boolean;
  doorsWindowsOk?: boolean;
  idVerified?: boolean;
  photosTaken?: number;
  acknowledged: boolean;
  issuedBy?: string;
  collectorName?: string;
  collectorIdNumber?: string;
  tenantAcknowledgement?: string;
  note?: string;
};

type Inspection = {
  id: string;
  leaseId: string;
  type: "check_in" | "check_out";
  condition: string;
  furnitureCondition?: string;
  fixturesCondition?: string;
  wallFloorCeilingCondition?: string;
  acCondition?: string;
  electricityMeter: string;
  waterMeter: string;
  damages: string;
  pendingMaintenance?: string;
  acknowledged: boolean;
  photos: number;
};

type RenewalCase = {
  id: string;
  leaseId: string;
  noticeDate: string;
  status: "awaiting_response" | "under_discussion" | "renewal_confirmed" | "non_renewal_confirmed" | "renewal_declined";
  proposedRent: number;
  proposedPeriod: string;
  revisedTerms: string;
  expiryDate?: string;
  requiredNoticePeriod?: string;
  lastConfirmationDate: string;
  outstandingObligations: string;
  recipients: string;
  followUpOwner?: string;
};

type CheckoutCase = {
  id: string;
  leaseId: string;
  noticeDate: string;
  nonRenewalNotice?: string;
  moveOutDate: string;
  inspectionDate: string;
  comparisonSummary: string;
  outstandingCharges?: string;
  keyReturnRequirements?: string;
  utilityClearanceRequirements?: string;
  financeClearance: boolean;
  utilityClearance: boolean;
  keysReturned: boolean;
  status: "planned" | "inspection_done" | "ready_for_settlement" | "closed";
};

type Settlement = {
  id: string;
  leaseId: string;
  depositReceived: number;
  outstandingRent: number;
  damages: number;
  utilityCharges: number;
  otherDeductions: number;
  refundableBalance?: number;
  unitDisposition?: Unit["status"];
  approval: "draft" | "pending_approval" | "approved" | "paid";
};

type Voucher = {
  id: string;
  leaseId: string;
  name: string;
  receiptNo?: string;
  method?: string;
  period?: string;
  debit: string;
  credit: string;
  amount: number;
  status: "draft" | "posted" | "shared";
};

type AuditEvent = {
  id: string;
  stage: string;
  owner: string;
  input: string;
  approval: string;
  status: string;
  output: string;
  at: string;
};

const today = getCurrentISTDate();

const initialUnits: Unit[] = [
  { id: "u1", property: "Old Salata - Residence No:23", unit: "AAA - GF2", status: "Available", rent: 5500 },
  { id: "u2", property: "Old Salata - Residence No:23", unit: "AAA - Flat16", status: "Occupied", rent: 5100 },
  { id: "u3", property: "Old Salata - Residence No:13", unit: "Old Salata 2 - Flat04", status: "Available", rent: 4300 },
  { id: "u4", property: "Old Salata - Residence No:23", unit: "AAA - Flat21", status: "Occupied", rent: 6400 },
  { id: "u5", property: "Regency Residence Al Sadd 1", unit: "ARRS01-B00-F00-AG01", status: "Occupied", rent: 4000 },
];

function createSampleAssetsForUnits(units: Unit[]) {
  const categories = ["Furniture", "Electronics", "Appliance", "Safety", "Housekeeping", "IT"];
  return units.flatMap((unit) => {
    const list = Array.from({ length: 20 }, (_, index) => {
      const category = categories[index % categories.length];
      const isPropertyOnly = index < 3;
      return {
        id: `demo-${unit.id}-${index + 1}`,
        asset_name: index === 0 ? "Executive Wooden Desk & Table" : `${category} Item ${index + 1}`,
        asset_code: index === 0 ? "FUR-TAB-1775" : `${unit.unit.replace(/\W/g, "").slice(0, 10).toUpperCase()}-${index + 1}`,
        category: index === 0 ? "Furniture" : category,
        asset_condition: index % 5 === 0 ? "Fair" : "Good",
        remarks: index % 5 === 0 ? "Needs attention" : "Operational",
        assigned_property_id: unit.id,
        assigned_property_code: unit.property,
        assigned_unit_id: unit.id,
        assigned_unit_code: unit.unit,
        created_at: today.toISOString(),
        updated_at: today.toISOString(),
      } as DbAsset;
    });
    return list;
  });
}

const initialCustomers: Customer[] = [
  {
    id: "c1",
    name: "Mr. Hafeez Shaik",
    type: "individual",
    qatarId: "QID-28475630123",
    passport: "P9823114",
    crNumber: "",
    mobile: "+974 5511 2200",
    email: "hafeez@example.com",
    status: "active",
  },
  {
    id: "c2",
    name: "M/S. Al Ameen Real Estate",
    type: "company",
    qatarId: "",
    passport: "",
    crNumber: "CR-779214",
    mobile: "+974 4477 8800",
    email: "accounts@alameen.qa",
    status: "active",
  },
  {
    id: "c3",
    name: "Vivek Viswakumaran Nair",
    type: "individual",
    qatarId: "QID-ARRS01-52",
    passport: "",
    crNumber: "",
    mobile: "+974 4448 5111",
    email: "vivek@example.com",
    status: "active",
  },
];

const initialReservations: Reservation[] = [
  {
    id: "r1",
    property: "Old Salata - Residence No:23",
    unit: "AAA - GF2",
    tenantName: "Mr. Abdullah Saleh",
    agent: "Marketing Agent",
    startDate: "2026-08-01",
    validUntil: "2026-07-22",
    rent: 5500,
    status: "reserved",
    remarks: "Awaiting QID and salary certificate",
  },
];

const initialDocuments: TenantDocument[] = [
  { id: "d1", customerId: "c1", name: "Qatar ID", mandatory: true, status: "verified", expiryDate: "2027-04-20", reviewer: "Leasing Dept", remarks: "" },
  { id: "d2", customerId: "c1", name: "Passport copy", mandatory: true, status: "verified", expiryDate: "2029-12-10", reviewer: "Leasing Dept", remarks: "" },
  { id: "d3", customerId: "c1", name: "Security deposit proof", mandatory: true, status: "pending", expiryDate: "", reviewer: "", remarks: "Cashier receipt pending" },
  { id: "d4", customerId: "c2", name: "Commercial Registration", mandatory: true, status: "verified", expiryDate: "2026-12-31", reviewer: "Leasing Dept", remarks: "" },
  { id: "d5", customerId: "c2", name: "Computer Card", mandatory: true, status: "info_required", expiryDate: "2026-10-10", reviewer: "Leasing Dept", remarks: "Need renewed copy" },
];

const initialLeases: Lease[] = [
  {
    id: "l1",
    customerId: "c1",
    reservationId: "",
    property: "Old Salata - Residence No:23",
    unit: "AAA - Flat16",
    tenantName: "Mr. Hafeez Shaik",
    startDate: "2025-10-01",
    endDate: "2026-09-30",
    monthlyRent: 5600,
    securityDeposit: 5100,
    pdcCount: 12,
    paymentFrequency: "monthly",
    gracePeriodDays: 5,
    penalties: "Late payment penalty after grace period",
    maintenanceResponsibility: "Property Manager for major repairs, tenant for misuse damages",
    utilityResponsibility: "Tenant",
    parkingDetails: "1 parking remote and access card",
    specialConditions: "Subject to landlord signature and key handover",
    noticePeriodDays: 60,
    status: "collection_completed",
    tenantSignedAt: "2025-09-24",
    signedDocument: "tenant-signed-lease-l1.pdf",
    receivedBy: "Leasing Department",
    collectionCompleted: true,
  },
  {
    id: "l2",
    customerId: "c2",
    reservationId: "",
    property: "Old Salata - Residence No:23",
    unit: "AAA - GF1",
    tenantName: "M/S. Al Ameen Real Estate",
    startDate: "2025-01-01",
    endDate: "2026-08-31",
    monthlyRent: 5500,
    securityDeposit: 5500,
    pdcCount: 12,
    paymentFrequency: "monthly",
    gracePeriodDays: 5,
    penalties: "Returned cheque charges apply",
    maintenanceResponsibility: "Shared as per lease clause",
    utilityResponsibility: "Tenant",
    parkingDetails: "Covered parking",
    specialConditions: "Corporate authorized signatory required",
    noticePeriodDays: 60,
    status: "renewal_due",
    tenantSignedAt: "2024-12-20",
    landlordSignedAt: "2024-12-22",
    signedDocument: "fully-signed-lease-l2.pdf",
    receivedBy: "Leasing Department",
    landlordPackageSubmittedAt: "2024-12-21",
    sharedWithTenant: true,
    collectionCompleted: true,
  },
  {
    // ARRS01-LES-25-52-0 — Receipt Acknowledgement dated 23-DEC-25
    id: "l3",
    customerId: "c3",
    reservationId: "",
    property: "Regency Residence Al Sadd 1",
    unit: "ARRS01-B00-F00-AG01",
    tenantName: "Vivek Viswakumaran Nair",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    monthlyRent: 4000,
    securityDeposit: 4000, // QR 1,000 cash + 2× QR 1,500 PDC
    pdcCount: 12,
    paymentFrequency: "monthly",
    gracePeriodDays: 5,
    penalties: "Returned cheque charges apply; late payment penalty after grace period",
    maintenanceResponsibility: "Property Manager for major repairs",
    utilityResponsibility: "Tenant",
    parkingDetails: "Covered parking bay",
    specialConditions: "Location code ARRS01-B00-F00-AG01; PO Box 9012",
    noticePeriodDays: 60,
    status: "fully_signed",
    tenantSignedAt: "2025-12-23",
    landlordSignedAt: "2025-12-23",
    signedDocument: "ARRS01-LES-25-52-0-signed.pdf",
    receivedBy: "Ms. MerricSuibai Murla",
    landlordPackageSubmittedAt: "2025-12-23",
    sharedWithTenant: true,
    collectionCompleted: true,
  },
];

const initialPdcs: Pdc[] = [
  { id: "p1", leaseId: "l1", chequeNo: "CHQ-1001", bank: "QNB", date: "2026-08-01", amount: 5600, status: "received" },
  { id: "p2", leaseId: "l1", chequeNo: "CHQ-1002", bank: "QNB", date: "2026-09-01", amount: 5600, status: "received" },
  { id: "p3", leaseId: "l2", chequeNo: "CHQ-2001", bank: "Doha Bank", date: "2026-08-01", amount: 5500, status: "deposited" },
  // Vivek Viswakumaran Nair — ARRS01-LES-25-52-0 (Security Deposits)
  { id: "p4", leaseId: "l3", chequeNo: "25631298", bank: "Cash", date: "2025-12-23", amount: 1000, status: "cleared" },   // Deposit S/No.1 — Cash
  { id: "p5", leaseId: "l3", chequeNo: "01000069", bank: "CBQ", date: "2026-01-05", amount: 1500, status: "received" },    // Deposit S/No.2 — PDC
  { id: "p6", leaseId: "l3", chequeNo: "01000070", bank: "CBQ", date: "2026-02-05", amount: 1500, status: "received" },    // Deposit S/No.3 — PDC
  // Vivek — Rent PDCs (S/No.4–15)
  { id: "p7",  leaseId: "l3", chequeNo: "01000049", bank: "CBQ", date: "2026-01-05", amount: 4000, status: "deposited" },  // Jan 2026
  { id: "p8",  leaseId: "l3", chequeNo: "01000050", bank: "CBQ", date: "2026-02-05", amount: 4000, status: "deposited" },  // Feb 2026
  { id: "p9",  leaseId: "l3", chequeNo: "01000059", bank: "CBQ", date: "2026-03-05", amount: 4000, status: "deposited" },  // Mar 2026
  { id: "p10", leaseId: "l3", chequeNo: "01000060", bank: "CBQ", date: "2026-04-05", amount: 4000, status: "deposited" },  // Apr 2026
  { id: "p11", leaseId: "l3", chequeNo: "01000061", bank: "CBQ", date: "2026-05-05", amount: 4000, status: "deposited" },  // May 2026
  { id: "p12", leaseId: "l3", chequeNo: "01000062", bank: "CBQ", date: "2026-06-05", amount: 4000, status: "deposited" },  // Jun 2026
  { id: "p13", leaseId: "l3", chequeNo: "01000063", bank: "CBQ", date: "2026-07-05", amount: 4000, status: "received" },   // Jul 2026
  { id: "p14", leaseId: "l3", chequeNo: "01000064", bank: "CBQ", date: "2026-08-05", amount: 4000, status: "received" },   // Aug 2026
  { id: "p15", leaseId: "l3", chequeNo: "01000065", bank: "CBQ", date: "2026-09-05", amount: 4000, status: "received" },   // Sep 2026
  { id: "p16", leaseId: "l3", chequeNo: "01000066", bank: "CBQ", date: "2026-10-05", amount: 4000, status: "received" },   // Oct 2026
  { id: "p17", leaseId: "l3", chequeNo: "01000067", bank: "CBQ", date: "2026-11-05", amount: 4000, status: "received" },   // Nov 2026
  { id: "p18", leaseId: "l3", chequeNo: "01000068", bank: "CBQ", date: "2026-12-05", amount: 4000, status: "received" },   // Dec 2026
];

const initialVouchers: Voucher[] = [
  // ── L1: Mr. Hafeez Shaik / AAA - Flat16 ──────────────────────────────
  { id: "v1", leaseId: "l1", name: "Receipts Voucher - Rent", receiptNo: "RV-2025-1001", method: "PDC", period: "Oct 2025 - Sep 2026", debit: "PDC In Hand", credit: "Customer(PDC)-AAA Flat16", amount: 67200, status: "posted" },
  { id: "v2", leaseId: "l1", name: "Receipts Voucher - Deposit", receiptNo: "RV-2025-1002", method: "Cash", period: "Security deposit", debit: "Cash In Hand", credit: "Security Deposit Liability", amount: 5100, status: "posted" },
  { id: "v3", leaseId: "l1", name: "Rental Income Doc", receiptNo: "RID-2025-1001", method: "Batch", period: "Oct 2025", debit: "Receivable-AAA Flat16", credit: "Rental Income", amount: 5600, status: "draft" },
  // ── L3: Vivek Viswakumaran Nair / ARRS01-B00-F00-AG01 ───────────────
  // Acknowledgement No. ARE-RT-25-3962-0 | Collection Date: 23-DEC-25
  { id: "v4", leaseId: "l3", name: "Receipt Voucher - Security Deposit (Cash)", receiptNo: "ARE-RT-25-3962-0", method: "Cash", period: "Security Deposit", debit: "Cash In Hand", credit: "Security Deposit Liability-AG01", amount: 1000, status: "posted" },
  { id: "v5", leaseId: "l3", name: "Receipt Voucher - Security Deposit (PDC)", receiptNo: "ARE-RT-25-3962-1", method: "PDC", period: "Security Deposit", debit: "PDC In Hand", credit: "Customer(PDC)-AG01", amount: 3000, status: "posted" },
  { id: "v6", leaseId: "l3", name: "Receipt Voucher - Rent (PDC)", receiptNo: "ARE-RT-25-3962-2", method: "PDC", period: "Jan 2026 - Dec 2026", debit: "PDC In Hand", credit: "Customer(PDC)-AG01", amount: 48000, status: "posted" },
  { id: "v7", leaseId: "l3", name: "Deposit Voucher - Jan Rent (CBQ)", receiptNo: "DV-L3-2601", method: "PDC", period: "Jan 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v8", leaseId: "l3", name: "Deposit Voucher - Feb Rent (CBQ)", receiptNo: "DV-L3-2602", method: "PDC", period: "Feb 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v9", leaseId: "l3", name: "Deposit Voucher - Mar Rent (CBQ)", receiptNo: "DV-L3-2603", method: "PDC", period: "Mar 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v10", leaseId: "l3", name: "Deposit Voucher - Apr Rent (CBQ)", receiptNo: "DV-L3-2604", method: "PDC", period: "Apr 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v11", leaseId: "l3", name: "Deposit Voucher - May Rent (CBQ)", receiptNo: "DV-L3-2605", method: "PDC", period: "May 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v12", leaseId: "l3", name: "Deposit Voucher - Jun Rent (CBQ)", receiptNo: "DV-L3-2606", method: "PDC", period: "Jun 2026", debit: "Bank Account-CBQ", credit: "PDC In Hand", amount: 4000, status: "posted" },
  { id: "v13", leaseId: "l3", name: "Rental Income Doc - Jan 2026", receiptNo: "RI-L3-2601", method: "Batch", period: "Jan 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v14", leaseId: "l3", name: "Rental Income Doc - Feb 2026", receiptNo: "RI-L3-2602", method: "Batch", period: "Feb 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v15", leaseId: "l3", name: "Rental Income Doc - Mar 2026", receiptNo: "RI-L3-2603", method: "Batch", period: "Mar 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v16", leaseId: "l3", name: "Rental Income Doc - Apr 2026", receiptNo: "RI-L3-2604", method: "Batch", period: "Apr 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v17", leaseId: "l3", name: "Rental Income Doc - May 2026", receiptNo: "RI-L3-2605", method: "Batch", period: "May 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v18", leaseId: "l3", name: "Rental Income Doc - Jun 2026", receiptNo: "RI-L3-2606", method: "Batch", period: "Jun 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "posted" },
  { id: "v19", leaseId: "l3", name: "Rental Income Doc - Jul 2026", receiptNo: "RI-L3-2607", method: "Batch", period: "Jul 2026", debit: "Receivable-AG01", credit: "Rental Income-AG01", amount: 4000, status: "draft" },
];

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next.toISOString().split("T")[0];
}

function addMonths(dateStr: string, months: number) {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) {
    d.setDate(0);
  }
  return d.toISOString().split("T")[0];
}

function isExpired(date: string) {
  return new Date(date) < today;
}

function formatMoney(value: number) {
  return `QR ${Number(value || 0).toLocaleString()}`;
}

function getVoucherAccounts(name: string, unit: string, method?: string) {
  const cleanUnit = unit || "Unit";
  if (name.includes("Deposit Voucher") || name.includes("Deposit - Rent")) {
    return { debit: "Bank Account-CBQ", credit: "PDC In Hand" };
  }
  if (name.includes("Security Deposit") || name.includes("Deposit")) {
    const dr = method === "Cash" ? "Cash In Hand" : method === "Bank Transfer" ? "Bank Account-CBQ" : "PDC In Hand";
    return { debit: dr, credit: `Security Deposit Liability-${cleanUnit}` };
  }
  if (name.includes("Rental Income") || name.includes("Rent Income")) {
    return { debit: `Receivable-${cleanUnit}`, credit: `Rental Income-${cleanUnit}` };
  }
  if (name.includes("Payment Voucher") || name.includes("Payment")) {
    return { debit: "Payable Account", credit: "Bank Account-CBQ" };
  }
  if (name.includes("Cheque Return")) {
    return { debit: `Receivable-${cleanUnit}`, credit: "Bank Account-CBQ" };
  }
  // Default Rent Receipts Voucher
  const dr = method === "Cash" ? "Cash In Hand" : method === "Bank Transfer" ? "Bank Account-CBQ" : "PDC In Hand";
  return { debit: dr, credit: `Customer(PDC)-${cleanUnit}` };
}

function LeasingPage() {
  const {
    units,
    setUnits,
    customers,
    setCustomers,
    reservations,
    setReservations,
    leases,
    setLeases,
    pdcs,
    setPdcs,
    vouchers,
    setVouchers,
    keyNotices,
    setKeyNotices,
    handovers,
    setHandovers,
    auditEvents,
    setAuditEvents,
  } = useAppData();
  const { addJournalEntry, addVoucher: addFinanceVoucher, addReceivableInvoice, addCashBookEntry } = useFinanceStore();
  const [documents, setDocuments] = useState<TenantDocument[]>(initialDocuments);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [renewals, setRenewals] = useState<RenewalCase[]>([]);
  const [checkouts, setCheckouts] = useState<CheckoutCase[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [busyAction, setBusyAction] = useState("");

  const [realUnits, setRealUnits] = useState<Unit[]>([]);
  useEffect(() => {
    async function fetchRealUnits() {
      try {
        const { db } = await import('@/lib/db');
        const [{ data: props }, { data: uns }] = await Promise.all([
          db.from('properties').select('id, title'),
          db.from('units').select('*')
        ]);
        if (props && uns) {
          const propMap = new Map(props.map((p: any) => [p.id, p.title]));
          setRealUnits(uns.map((u: any) => ({
            id: u.id,
            property: propMap.get(u.property_id) || "Unknown Property",
            unit: u.unit_ref,
            status: u.status === "available" ? "Available" : u.status === "occupied" ? "Occupied" : u.status === "maintenance" ? "Vacant - Under Maintenance" : "Available",
            rent: Number(u.price || 0)
          })));
        }
      } catch (e) {
        console.error("Failed to load real units", e);
      }
    }
    fetchRealUnits();
  }, []);

  // ── Customer Dialog States ────────────────────────────────────
  const [viewCustomerOpen, setViewCustomerOpen] = useState(false);
  const [viewCustomerData, setViewCustomerData] = useState<Customer | null>(null);
  const [editCustomerOpen, setEditCustomerOpen] = useState(false);
  const [editCustomerData, setEditCustomerData] = useState<Customer | null>(null);

  // ── Dialog States ──────────────────────────────────────────────
  const [createLeaseOpen, setCreateLeaseOpen] = useState(false);
  const [selectedReservationForLease, setSelectedReservationForLease] = useState<Reservation | null>(null);
  const [createLeaseForm, setCreateLeaseForm] = useState({
    startDate: "",
    endDate: "",
    monthlyRent: "",
    securityDeposit: "",
    pdcCount: "12",
    paymentFrequency: "monthly" as Lease["paymentFrequency"],
    gracePeriodDays: "5",
    penalties: "Late payment and returned cheque penalties apply",
    maintenanceResponsibility: "Owner/Property Manager for major repairs; tenant for misuse",
    utilityResponsibility: "Tenant",
    parkingDetails: "Covered parking, 1 remote and access card",
    specialConditions: "",
    noticePeriodDays: "60",
  });

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [selectedReservationForRelease, setSelectedReservationForRelease] = useState<Reservation | null>(null);
  const [releaseReason, setReleaseReason] = useState("");
  const [releaseType, setReleaseType] = useState<"expired" | "released">("released");

  const [renewalNoticeOpen, setRenewalNoticeOpen] = useState(false);
  const [renewalNoticeForm, setRenewalNoticeForm] = useState({
    selectedLeaseId: "",
    rentIncreasePercent: "5",
    revisedTerms: "5% rent revision; notice period retained",
    proposedRenewalPeriod: "12 months",
    lastConfirmationDays: "30",
    additionalRecipients: "",
    notes: "",
  });

  const [editTermsOpen, setEditTermsOpen] = useState(false);
  const [selectedLeaseForTerms, setSelectedLeaseForTerms] = useState<string | null>(null);
  const [agreementTermsForm, setAgreementTermsForm] = useState({
    paymentFrequency: "monthly" as Lease["paymentFrequency"],
    pdcCount: 12,
    gracePeriodDays: 5,
    penalties: "",
    maintenanceResponsibility: "",
    utilityResponsibility: "",
    parkingDetails: "",
    specialConditions: "",
    noticePeriodDays: 60,
  });

  const [verifyDocOpen, setVerifyDocOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [verifyDocForm, setVerifyDocForm] = useState({
    status: "verified" as VerificationStatus,
    expiryDate: "",
    remarks: "",
  });

  const [uploadDocOpen, setUploadDocOpen] = useState(false);
  const [uploadDocForm, setUploadDocForm] = useState({
    file: "",
    fileName: "",
    remarks: "",
  });

  // ── Signature Workflow Dialogs ─────────────────────────────────
  const [signatureWorkflowLease, setSignatureWorkflowLease] = useState<Lease | null>(null);
  const [assets, setAssets] = useState<DbAsset[]>([]);
  const [assetChanges, setAssetChanges] = useState<Record<string, { condition: string; imageFileName: string }>>({});
  const [assetLoading, setAssetLoading] = useState(false);

  useEffect(() => {
    loadAssets();
  }, []);

  async function loadAssets() {
    setAssetLoading(true);
    try {
      const data = await fetchAssets();
      const allAssets = Array.isArray(data) && data.length > 0 ? data : createSampleAssetsForUnits(units);
      setAssets(allAssets || []);
      const initial = Object.fromEntries((allAssets || []).map((asset) => [asset.id, {
        condition: asset.asset_condition || "Good",
        imageFileName: "",
      }]));
      setAssetChanges(initial);
    } catch (error) {
      console.error("Failed to load assets", error);
      const fallback = createSampleAssetsForUnits(units);
      setAssets(fallback);
      const initial = Object.fromEntries(fallback.map((asset) => [asset.id, {
        condition: asset.asset_condition || "Good",
        imageFileName: "",
      }]));
      setAssetChanges(initial);
    } finally {
      setAssetLoading(false);
    }
  }

  async function saveAssetUpdate(assetId: string) {
    const change = assetChanges[assetId];
    if (!change) return;
    try {
      if (assetId.startsWith("demo-")) {
        setAssets((items) =>
          items.map((asset) =>
            asset.id === assetId
              ? {
                  ...asset,
                  asset_condition: change.condition,
                  remarks: change.imageFileName ? `Image uploaded: ${change.imageFileName}` : asset.remarks,
                }
              : asset,
          ),
        );
      } else {
        await updateAsset(assetId, {
          asset_condition: change.condition,
          remarks: change.imageFileName ? `Image uploaded: ${change.imageFileName}` : undefined,
        });
        await loadAssets();
      }
      alert("Asset update saved.");
    } catch (error) {
      console.error("Failed to save asset update", error);
      alert("Unable to save asset update. Please try again.");
    }
  }

  async function saveAllAssetUpdates() {
    const entries = Object.entries(assetChanges);
    if (entries.length === 0) return;
    try {
      const demoEntries = entries.filter(([assetId]) => assetId.startsWith("demo-"));
      const realEntries = entries.filter(([assetId]) => !assetId.startsWith("demo-"));

      if (demoEntries.length > 0) {
        setAssets((items) =>
          items.map((asset) => {
            const change = assetChanges[asset.id];
            if (!asset.id.startsWith("demo-") || !change) return asset;
            return {
              ...asset,
              asset_condition: change.condition,
              remarks: change.imageFileName ? `Image uploaded: ${change.imageFileName}` : asset.remarks,
            };
          }),
        );
      }

      if (realEntries.length > 0) {
        await Promise.all(realEntries.map(([assetId, change]) => updateAsset(assetId, {
          asset_condition: change.condition,
          remarks: change.imageFileName ? `Image uploaded: ${change.imageFileName}` : undefined,
        })));
        await loadAssets();
      }
      alert("Asset updates saved.");
    } catch (error) {
      console.error("Failed to save asset updates", error);
      alert("Unable to save asset updates. Please try again.");
    }
  }

  function updateAssetChange(assetId: string, partial: Partial<{ condition: string; imageFileName: string }>) {
    setAssetChanges((prev) => ({
      ...prev,
      [assetId]: { ...prev[assetId], ...partial },
    }));
  }

  const [keysWorkflowLease, setKeysWorkflowLease] = useState<Lease | null>(null);

  const handoverAssets = useMemo(() => {
    if (!keysWorkflowLease) return [];
    const unit = units.find((item) => item.unit === keysWorkflowLease.unit);
    if (!unit) return [];
    return assets.filter((asset) => asset.assigned_unit_id === unit.id || asset.assigned_property_id === unit.id);
  }, [assets, keysWorkflowLease, units]);

  // Tenant Sign
  const [tenantSignOpen, setTenantSignOpen] = useState(false);
  const [tenantSignForm, setTenantSignForm] = useState({
    signedAt: today.toISOString().split("T")[0],
    signedDocument: "",
    receivedBy: "Leasing Department",
    remarks: "",
  });

  // Collect Rent/PDC
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectForm, setCollectForm] = useState({
    paymentMode: "PDC" as "PDC" | "Cash" | "Bank Transfer" | "Guarantee Cheque",
    chequeBank: "QNB",
    payerName: "",
    depositAmount: "",
    depositMode: "Cash" as string,
    depositChequeNo: "",
    depositChequeBank: "",
    agencyCommission: "0",
    adminCharges: "0",
    utilityDeposit: "0",
    cashierName: "",
    notes: "",
    receiptFile: "",
    pdcCount: 12,
    startDate: today.toISOString().split("T")[0],
    endDate: addDays(today, 365),
    firstChequeDate: today.toISOString().split("T")[0],
    chequeIntervalDays: 30,
    regularChequeAmount: "",
    customCheques: [] as Array<{ chequeNo: string; bank: string; date: string; amount: number; period: string; tenureStart: string; tenureEnd: string; file: string }>,
  });

  // Receipt Modal State
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptModalData, setReceiptModalData] = useState<TenantReceiptDetails | null>(null);

  // Submit to Landlord
  const [submitLandlordOpen, setSubmitLandlordOpen] = useState(false);
  const [submitLandlordForm, setSubmitLandlordForm] = useState({
    submittedTo: "",
    submittedAt: today.toISOString().split("T")[0],
    docsSent: "Email",
    notes: "",
    proofFile: "",
  });

  const [uploadAgreementOpen, setUploadAgreementOpen] = useState(false);
  const [uploadAgreementForm, setUploadAgreementForm] = useState({
    file: "",
    fileName: "",
    remarks: "",
  });

  // Landlord Sign
  const [landlordSignOpen, setLandlordSignOpen] = useState(false);
  const [landlordSignForm, setLandlordSignForm] = useState({
    signedAt: today.toISOString().split("T")[0],
    signedBy: "",
    signedDocument: "",
    sharedWithTenant: true,
    remarks: "",
  });

  // ── Keys & Check-In Dialogs ──────────────────────────────────────
  // Setup Handover
  const [keyNotifyOpen, setKeyNotifyOpen] = useState(false);
  const [keyNotifyForm, setKeyNotifyForm] = useState({
    handoverAt: addDays(today, 1),
    handoverTime: "10:00",
    recipients: ["Tenant", "Property Manager", "Concerned Property Staff", "Security", "Maintenance"],
    authorizedCollector: "",
    keysSummary: "2 metal keys, 2 access cards, 1 parking remote",
    staffContact: "Property Manager - +974 4400 2200",
    outstandingRequirements: "None",
    note: "",
  });

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverViewOpen, setHandoverViewOpen] = useState(false);
  const [selectedHandover, setSelectedHandover] = useState<KeyHandover | null>(null);
  const [handoverActiveTab, setHandoverActiveTab] = useState<"details" | "assets" | "condition" | "checklist" | "acknowledgement" | string>("details");
  const [handoverForm, setHandoverForm] = useState({
    handoverAt: addDays(today, 1),
    handoverTime: "10:00",
    keys: "2",
    keyType: "Metal door keys",
    accessCards: "2",
    parkingRemotes: "1",
    parkingDeviceDetails: "Remote for covered parking bay",
    electricityMeterReading: "",
    waterMeterReading: "",
    issuedBy: "Property Manager",
    collectorName: "",
    collectorIdNumber: "",
    unitCondition: "Good",
    cleanliness: "Clean",
    acWorking: true,
    plumbingOk: true,
    electricalOk: true,
    doorsWindowsOk: true,
    idVerified: true,
    photosTaken: "6",
    handoverPhotos: "",
    checklistDocument: "",
    assetChecklist: "",
    financeConfirmed: false,
    propertyManagerConfirmed: true,
    tenantConfirmed: false,
    tenantAcknowledgement: "Tenant acknowledged receipt of keys and access items.",
    note: "",
  });

  const [checkInForm, setCheckInForm] = useState({
    condition: "Good",
    furnitureCondition: "Good",
    fixturesCondition: "Good",
    wallFloorCeilingCondition: "Good",
    acCondition: "Operational",
    electricityMeter: "",
    waterMeter: "",
    damages: "",
    pendingMaintenance: "",
    photos: "8",
    note: "",
  });

  // ── Renewals Dialog ──────────────────────────────────────────────
  const [renewalResponseOpen, setRenewalResponseOpen] = useState(false);
  const [selectedRenewal, setSelectedRenewal] = useState<RenewalCase | null>(null);
  const [renewalResponseForm, setRenewalResponseForm] = useState({
    response: "confirm" as "confirm" | "non_renewal",
    confirmedRent: "",
    notes: "",
    updateStatus: "awaiting_response" as RenewalCase["status"],
    // ── Provision: Create New Lease ──
    createNewLease: true,
    termDuration: "12" as "6" | "12" | "24" | "custom",
    startDate: "",
    endDate: "",
    contractNumber: "",
    paymentFrequency: "monthly" as Lease["paymentFrequency"],
    gracePeriodDays: "5",
    noticePeriodDays: "60",
    // ── Provision: Create New PDCs ──
    generatePdcs: true,
    pdcCount: "12",
    pdcBank: "Qatar National Bank (QNB)",
    pdcStartChequeNo: "",
    pdcFirstDate: "",
    pdcAmountPerCheque: "",
    pdcStatus: "received" as PdcStatus,
    // ── Provision: Pay Increased Rent (Optional) ──
    payIncreasedRent: false,
    increasedRentAmount: "",
    increasedRentType: "difference" as "difference" | "first_month" | "custom",
    rentPaymentMethod: "Bank Transfer",
    rentReceiptNo: "",
    rentPayerBank: "Qatar National Bank (QNB)",
    rentPaymentDate: today.toISOString().split("T")[0],
    rentNotes: "",
    // ── Provision: Pay / Top-up Security Deposit (Optional) ──
    paySecurityDeposit: false,
    securityDepositAmount: "",
    securityDepositType: "differential" as "differential" | "full" | "custom",
    securityMethod: "Bank Transfer",
    securityReceiptNo: "",
    securityChequeNo: "",
    securityChequeDate: today.toISOString().split("T")[0],
    securityBank: "Qatar National Bank (QNB)",
    securityNotes: "",
  });

  // ── Checkout Dialogs ─────────────────────────────────────────────
  const [startCheckoutOpen, setStartCheckoutOpen] = useState(false);
  const [checkoutWorkflowLease, setCheckoutWorkflowLease] = useState<Lease | null>(null);
  const [startCheckoutForm, setStartCheckoutForm] = useState({
    noticeDate: today.toISOString().split("T")[0],
    moveOutDate: "",
    inspectionDate: "",
    outstandingCharges: "Pending finance confirmation",
    utilityClearanceRequirements: "Final utility clearance required before checkout closure",
    keyReturnRequirements: "Return all keys, access cards, parking remotes and property items",
    notes: "",
    missingItems: "",
    cleaningCharges: "0",
    restorationCharges: "0",
  });

  const [completeCheckoutOpen, setCompleteCheckoutOpen] = useState(false);
  const [selectedCheckout, setSelectedCheckout] = useState<CheckoutCase | null>(null);
  const [completeCheckoutForm, setCompleteCheckoutForm] = useState({
    condition: "Repair required",
    electricityMeter: "",
    waterMeter: "",
    damages: "",
    missingItems: "",
    cleaningCharges: "0",
    restorationCharges: "0",
    outstandingRent: "0",
    damagesAmount: "650",
    utilityCharges: "0",
    otherDeductions: "0",
    photos: "12",
    checkoutPhotos: "",
    checkoutReportFile: "",
    handoverConditionSummary: "",
    finalConditionSummary: "",
    financeClearance: false,
    utilityClearance: false,
    keysReturned: false,
    unitDisposition: "Vacant - Under Maintenance" as Unit["status"],
  });

  // ── PDC Add Dialog ───────────────────────────────────────────────
  const [addPdcOpen, setAddPdcOpen] = useState(false);
  const [pdcLeaseId, setPdcLeaseId] = useState("");
  const [pdcRows, setPdcRows] = useState<any[]>(() =>
    Array.from({ length: 12 }, () => ({ chequeNo: "", bank: "", amount: "", maturityDate: today.toISOString().split("T")[0], tenureStart: "", tenureEnd: "", file: "" }))
  );

  // ── Add Voucher Dialog ───────────────────────────────────────────
  const [addVoucherOpen, setAddVoucherOpen] = useState(false);
  const [addVoucherForm, setAddVoucherForm] = useState({
    leaseId: "",
    name: "Receipts Voucher - Rent",
    receiptNo: "",
    method: "PDC" as string,
    period: "",
    debit: "PDC In Hand",
    credit: "",
    amount: "",
    createPdc: true,
    pdcChequeNo: "",
    pdcBank: "",
    pdcDate: today.toISOString().split("T")[0],
  });

  // ── Security Deposit Dialog ──────────────────────────────────────
  const [securityDepositOpen, setSecurityDepositOpen] = useState(false);
  const [securityDepositForm, setSecurityDepositForm] = useState({
    leaseId: "",
    amount: "",
    method: "Cash" as string,
    receiptNo: "",
    chequeNo: "",
    bank: "",
    chequeDate: today.toISOString().split("T")[0],
    notes: "",
  });

  // ── Discuss Renewal Dialog ───────────────────────────────────────
  const [discussRenewalOpen, setDiscussRenewalOpen] = useState(false);
  const [selectedDiscussRenewal, setSelectedDiscussRenewal] = useState<RenewalCase | null>(null);
  const [discussRenewalForm, setDiscussRenewalForm] = useState({
    discussedRent: "",
    proposedPeriod: "",
    tenantResponse: "positive" as "positive" | "negative" | "pending",
    notes: "",
    nextFollowUpDate: "",
  });


  const [createReservationOpen, setCreateReservationOpen] = useState(false);
  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [reservationForm, setReservationForm] = useState({
    property: "",
    unit: "AAA - GF2",
    tenantName: "",
    agent: "Marketing Agent",
    startDate: addDays(today, 10),
    validityDays: "7",
    rent: "5500",
    proposedEndDate: "",
    remarks: "",
    // Token payment fields
    collectionDate: today.toISOString().split("T")[0],
    paymentMethod: "Cash" as "Cash" | "PDC" | "Bank Transfer",
    tokenAmount: "",
    chequeNo: "",
    chequeBank: "",
    chequeDate: today.toISOString().split("T")[0],
    bankTransferRef: "",
    bankName: "",
    cashierName: "",
  });

  // Token receipt download modal state
  const [tokenReceiptUrl, setTokenReceiptUrl] = useState<string | null>(null);
  const [tokenReceiptOpen, setTokenReceiptOpen] = useState(false);
  const [tokenReceiptReservationId, setTokenReceiptReservationId] = useState("");

  const [customerForm, setCustomerForm] = useState({
    name: "",
    type: "individual" as Customer["type"],
    qatarId: "",
    passport: "",
    crNumber: "",
    nationality: "",
    mobile: "",
    email: "",
    permanentAddress: "",
    localAddress: "",
    authorizedSignatory: "",
    emergencyContact: "",
    employerInfo: "",
  });

  const activeReservations = reservations.filter((item) => item.status === "reserved").length;
  const blockedDocuments = documents.filter((item) => item.mandatory && item.status !== "verified").length;
  const readyForKeys = leases.filter((lease) => lease.status === "fully_signed").length;
  const openSettlements = settlements.filter((item) => item.approval !== "paid").length;

  const upcomingRenewals = useMemo(
    () =>
      leases.filter((lease) => {
        const days = Math.ceil((new Date(lease.endDate).getTime() - today.getTime()) / 86400000);
        return days <= 60 && days >= 0 && lease.status !== "closed";
      }),
    [leases],
  );

  function withBusy(action: string, handler: () => void) {
    setBusyAction(action);
    window.setTimeout(() => {
      handler();
      setBusyAction("");
    }, 180);
  }

  function recordAudit(event: Omit<AuditEvent, "id" | "at">) {
    setAuditEvents((items) => [
      {
        id: `a${items.length + 1}`,
        at: today.toISOString().split("T")[0],
        ...event,
      },
      ...items,
    ]);
  }

  async function createReservation() {
    const activeUnits = realUnits.length > 0 ? realUnits : units;
    const unit = activeUnits.find((item) => item.unit === reservationForm.unit);
    if (!unit || unit.status !== "Available") return;
    const requestedStart = reservationForm.startDate || today.toISOString().slice(0, 10);
    const hasLeaseConflict = leases.some((lease) =>
      lease.property === unit.property &&
      lease.unit === unit.unit &&
      leaseOverlapsDateRange(lease, requestedStart, reservationForm.proposedEndDate || undefined)
    );
    if (hasLeaseConflict) {
      toast.error(`Unit ${unit.unit} has a lease covering the requested reservation dates.`);
      return;
    }
    const reservationId = `r${reservations.length + 1}`;
    const tokenAmt = Number(reservationForm.tokenAmount) || 0;
    const reservation: Reservation = {
      id: reservationId,
      property: unit.property,
      unit: unit.unit,
      tenantName: reservationForm.tenantName || "Prospective Tenant",
      agent: reservationForm.agent,
      startDate: reservationForm.startDate,
      validUntil: addDays(today, Number(reservationForm.validityDays || 7)),
      rent: Number(reservationForm.rent || unit.rent),
      status: "reserved",
      remarks: reservationForm.remarks,
      proposedEndDate: reservationForm.proposedEndDate,
    };
    setReservations((items) => [reservation, ...items]);
    setUnits((items) => items.map((item) => (item.id === unit.id ? { ...item, status: "Reserved" } : item)));
    setReservationForm((form) => ({ ...form, tenantName: "", remarks: "", tokenAmount: "", chequeNo: "", chequeBank: "", bankTransferRef: "", bankName: "", cashierName: "" }));
    recordAudit({
      stage: "Unit Reservation",
      owner: "Marketing Agent",
      input: `${reservation.unit}, ${reservation.tenantName}, validity until ${reservation.validUntil}${tokenAmt > 0 ? `, token ${reservationForm.paymentMethod} QR ${tokenAmt}` : ""}`,
      approval: "Lease Module reservation control",
      status: "Reserved",
      output: `Unit locked and unavailable for other offers${tokenAmt > 0 ? `; token receipt generated` : ""}.`,
    });

    // Generate token collection receipt if amount entered
    if (tokenAmt > 0) {
      try {
        const ackNo = `TKN-${reservationId.toUpperCase()}-${Date.now().toString().slice(-4)}`;
        const payRef =
          reservationForm.paymentMethod === "PDC"
            ? reservationForm.chequeNo || "PDC"
            : reservationForm.paymentMethod === "Bank Transfer"
            ? reservationForm.bankTransferRef || "TRANSFER"
            : "CASH";
        const receiptData = {
          receipt_no: ackNo,
          acknowledgement_no: ackNo,
          tenant_name: reservation.tenantName,
          property_name: unit.property,
          lease_no: `RES-${reservationId.toUpperCase()}`,
          location_code: unit.unit,
          collection_date: reservationForm.collectionDate || today.toISOString().split("T")[0],
          lease_start_date: reservation.startDate,
          lease_end_date: reservation.validUntil,
          total_amount: tokenAmt,
          amount_in_words: "",
          remarks: `Token amount collected for reservation of ${unit.unit}. Valid until ${reservation.validUntil}.${reservationForm.remarks ? " " + reservationForm.remarks : ""}`,
          prepared_by: reservationForm.cashierName || "Leasing Department",
          line_items: [
            {
              sNo: 1,
              description: "Token / Reservation Amount",
              chequeRef: payRef,
              maturityDate: reservationForm.paymentMethod === "PDC" ? (reservationForm.chequeDate || today.toISOString().split("T")[0]) : reservationForm.collectionDate || today.toISOString().split("T")[0],
              type: (reservationForm.paymentMethod === "PDC" ? "PDC" : reservationForm.paymentMethod === "Bank Transfer" ? "Bank Transfer" : "Cash") as any,
              checkStartDate: "",
              checkEndDate: "",
              bankName: reservationForm.paymentMethod === "PDC" ? (reservationForm.chequeBank || "") : reservationForm.paymentMethod === "Bank Transfer" ? (reservationForm.bankName || "") : "",
              amount: tokenAmt,
            },
          ],
        };
        const { generateReceiptBlob } = await import("@/components/receipt-template");
        const blob = await generateReceiptBlob(receiptData);
        const url = URL.createObjectURL(blob);
        setTokenReceiptUrl(url);
        setTokenReceiptReservationId(reservationId);
        setTokenReceiptOpen(true);
      } catch (err) {
        console.error("Token receipt generation failed", err);
        toast.error("Reservation saved but receipt could not be generated.");
      }
    } else {
      toast.success("Reservation created successfully.");
    }
  }

  function releaseReservation(reservation: Reservation, status: "expired" | "released") {
    setReservations((items) => items.map((item) => (item.id === reservation.id ? { ...item, status } : item)));
    setUnits((items) => items.map((item) => (item.unit === reservation.unit ? { ...item, status: "Available" } : item)));
    recordAudit({
      stage: "Reservation Notification",
      owner: "Leasing Department",
      input: `${reservation.unit} reservation ${status}`,
      approval: "Marketing/Leasing follow-up",
      status,
      output: "Agent notified and unit released to available stock",
    });
  }

  function isCustomerDuplicate(form: Omit<Customer, "id" | "status">) {
    const identifiers = [form.qatarId, form.passport, form.crNumber, form.mobile, form.email].filter(Boolean);
    if (identifiers.length === 0) {
      return false;
    }

    return customers.some((customer) =>
      [customer.qatarId, customer.passport, customer.crNumber, customer.mobile, customer.email]
        .filter(Boolean)
        .some((value) => identifiers.includes(value)),
    );
  }

  function createCustomer() {
    if (!customerForm.name.trim()) {
      alert("Please enter a customer name before saving.");
      return;
    }

    if (isCustomerDuplicate(customerForm)) {
      alert("A customer with the same Qatar ID, passport, CR number, mobile, or email already exists. Please verify unique identifiers before saving.");
      return;
    }

    const numericIds = (customers || [])
      .map((c) => (c as any).customerId || (c as any).tax_identification_no)
      .filter((id) => id && /^\d{13}$/.test(id))
      .map((id) => BigInt(id));
    const maxId = numericIds.length > 0 ? numericIds.reduce((m, x) => x > m ? x : m, 1000000000000n) : 1000000000000n;
    const generatedCustomerId = String(maxId + 1n);

    const customer: Customer = {
      id: `c${customers.length + 1}`,
      customerId: generatedCustomerId,
      customer_code: generatedCustomerId,
      ...customerForm,
      status: "active",
    };
    setCustomers((items) => [customer, ...items]);

    const requiredDocs = customer.type === "company" ? ["Commercial Registration", "Computer Card", "Authorized signatory documents"] : ["Qatar ID", "Passport copy", "Residence permit"];
    setDocuments((items) => [
      ...requiredDocs.map((name, index) => ({
        id: `d${documents.length + index + 1}`,
        customerId: customer.id,
        name,
        mandatory: true,
        status: "pending" as VerificationStatus,
        issueDate: "",
        expiryDate: "",
        reviewer: "",
        remarks: "Awaiting upload",
      })),
      ...items,
    ]);

    setCustomerForm({
      name: "",
      type: "individual",
      qatarId: "",
      passport: "",
      crNumber: "",
      nationality: "",
      mobile: "",
      email: "",
      permanentAddress: "",
      localAddress: "",
      authorizedSignatory: "",
      emergencyContact: "",
      employerInfo: "",
    });
    recordAudit({
      stage: "Customer Master",
      owner: "Leasing Department",
      input: `${customer.name}, duplicate keys checked`,
      approval: "Customer activation",
      status: "active",
      output: "Tenant profile and mandatory document checklist created",
    });
  }

  function submitDocumentVerification() {
    if (!selectedDocId) return;
    setDocuments((items) =>
      items.map((item) =>
        item.id === selectedDocId
          ? {
            ...item,
            status: verifyDocForm.status,
            expiryDate: verifyDocForm.status === "verified" ? verifyDocForm.expiryDate : item.expiryDate,
            reviewer: "Leasing Department",
            remarks: verifyDocForm.remarks || (verifyDocForm.status === "verified" ? "Verified and accepted" : verifyDocForm.status === "rejected" ? "Rejected by reviewer" : item.remarks),
          }
          : item,
      ),
    );
    recordAudit({
      stage: "Document Verification",
      owner: "Leasing Department",
      input: `Doc ${selectedDocId} status ${verifyDocForm.status}`,
      approval: "Verification complete",
      status: verifyDocForm.status,
      output: verifyDocForm.remarks || `Document marked as ${verifyDocForm.status}`,
    });
    setVerifyDocOpen(false);
  }

  function submitUploadDoc() {
    if (!selectedDocId || !uploadDocForm.file) {
      alert("Please select a file to upload.");
      return;
    }
    setDocuments((items) =>
      items.map((item) =>
        item.id === selectedDocId
          ? {
            ...item,
            file: uploadDocForm.fileName || uploadDocForm.file,
            status: "pending",
            remarks: uploadDocForm.remarks || "Document uploaded and awaiting review",
          }
          : item,
      ),
    );
    recordAudit({
      stage: "Document Upload",
      owner: "Leasing Department",
      input: `Doc ${selectedDocId} uploaded file: ${uploadDocForm.fileName || uploadDocForm.file}`,
      approval: "N/A",
      status: "pending",
      output: uploadDocForm.remarks || "Document uploaded successfully",
    });
    setUploadDocOpen(false);
  }

  function submitAgreementTerms() {
    if (!selectedLeaseForTerms) return;
    setLeases((items) =>
      items.map((item) =>
        item.id === selectedLeaseForTerms
          ? {
            ...item,
            ...agreementTermsForm,
          }
          : item
      )
    );
    recordAudit({
      stage: "Agreement Terms",
      owner: "Leasing Department",
      input: `Lease ${selectedLeaseForTerms}`,
      approval: "Terms Updated",
      status: "Updated",
      output: "Agreement terms and schedule updated",
    });
    setEditTermsOpen(false);
  }

  function openCreateLeaseDialog(reservation: Reservation) {
    setSelectedReservationForLease(reservation);
    setCreateLeaseForm(f => ({
      ...f,
      startDate: reservation.startDate,
      endDate: addDays(new Date(reservation.startDate), 365),
      monthlyRent: String(reservation.rent),
      securityDeposit: String(reservation.rent),
      specialConditions: reservation.remarks || "",
    }));
    setCreateLeaseOpen(true);
  }

  function handleApproveHandoff(event: AuditEvent) {
    const match = event.input.match(/lease\s+([^\s,]+)/i);
    const leaseId = match ? match[1] : null;
    const targetLease = leases.find(l => (leaseId && l.id === leaseId) || (l.tenantName && event.input.includes(l.tenantName)));

    if (targetLease) {
      setLeases(prev => prev.map(l => l.id === targetLease.id ? { ...l, status: "active" as LeaseStatus } : l));
      setUnits(prev => prev.map(u => (u.unit === targetLease.unit || (u as any).unit_number === targetLease.unit) ? { ...u, status: "Occupied" } : u));
      try {
        void db.from("leases").update({ status: "active" }).eq("id", targetLease.id);
        void db.from("units").update({ status: "Occupied" }).eq("unit_number", targetLease.unit);
      } catch (e) {
        console.warn("Lease approval DB sync:", e);
      }
    }

    setAuditEvents(prev => prev.map(e => (e.id === event.id || (e.input === event.input && e.stage === event.stage)) ? {
      ...e,
      status: "approved",
      approval: "Approved by Property Manager (Admin User)",
      output: "Lease operational review approved. Lease agreement activated for property operations and billing."
    } : e));

    recordAudit({
      stage: "Property Manager Review",
      owner: "Property Manager",
      input: event.input,
      approval: "Approved by Property Manager (Admin User)",
      status: "approved",
      output: "Lease officially approved and activated for property operations and billing."
    });

    toast.success(`Lease approved and activated successfully for ${targetLease?.tenantName || "tenant"}!`);
  }

  function createLeaseFromReservation(reservation: Reservation, formOverride?: typeof createLeaseForm) {
    const form = formOverride ?? createLeaseForm;
    let customer = customers.find((item) => item.name.toLowerCase().trim() === reservation.tenantName.toLowerCase().trim() && item.status === "active");
    if (!customer) {
      customer = customers.find((item) =>
        item.name.toLowerCase().trim() === reservation.tenantName.toLowerCase().trim() ||
        item.id === reservation.customerId ||
        item.customerId === reservation.customerId
      );
    }
    if (!customer) {
      customer = {
        id: `c_${Date.now()}`,
        customerId: `CUST-${Math.floor(1000 + Math.random() * 9000)}`,
        name: reservation.tenantName,
        status: "active",
        type: "individual",
        property: reservation.property,
        unit: reservation.unit,
      } as any;
    }
    if (!customer) {
      alert(`No active customer found for "${reservation.tenantName}". Please create the customer in Customer Master first.`);
      return;
    }
    const docsVerified = documents.filter((item) => item.customerId === customer.id && item.mandatory).every((item) => item.status === "verified");
    const lease: Lease = {
      id: `l${leases.length + 1}`,
      customerId: customer.id,
      reservationId: reservation.id,
      property: reservation.property,
      unit: reservation.unit,
      tenantName: customer.name,
      startDate: form.startDate || reservation.startDate,
      endDate: form.endDate || addDays(new Date(reservation.startDate), 365),
      monthlyRent: Number(form.monthlyRent) || reservation.rent,
      securityDeposit: Number(form.securityDeposit) || reservation.rent,
      pdcCount: Number(form.pdcCount) || 12,
      paymentFrequency: form.paymentFrequency,
      gracePeriodDays: Number(form.gracePeriodDays) || 5,
      penalties: form.penalties,
      maintenanceResponsibility: form.maintenanceResponsibility,
      utilityResponsibility: form.utilityResponsibility,
      parkingDetails: form.parkingDetails,
      specialConditions: form.specialConditions || reservation.remarks || "No special conditions",
      noticePeriodDays: Number(form.noticePeriodDays) || 60,
      status: docsVerified ? "documents_verified" : "documents_pending",
      collectionCompleted: false,
    };
    setLeases((items) => [lease, ...items]);
    setReservations((items) => items.map((item) => (item.id === reservation.id ? { ...item, status: "converted" } : item)));
    setCreateLeaseOpen(false);
    setSelectedReservationForLease(null);
    recordAudit({
      stage: "Lease Agreement Creation",
      owner: "Leasing Department",
      input: `${lease.tenantName}, ${lease.unit}, ${lease.paymentFrequency}, ${formatMoney(lease.monthlyRent)}`,
      approval: docsVerified ? "Document gate passed" : "Document gate pending",
      status: lease.status,
      output: "Lease agreement created with rent schedule terms",
    });
  }

  function openReleaseDialog(reservation: Reservation) {
    setSelectedReservationForRelease(reservation);
    setReleaseReason("");
    setReleaseType(isExpired(reservation.validUntil) ? "expired" : "released");
    setReleaseOpen(true);
  }

  function confirmRelease() {
    if (!selectedReservationForRelease) return;
    releaseReservation(selectedReservationForRelease, releaseType);
    setReleaseOpen(false);
    setSelectedReservationForRelease(null);
  }

  function advanceLease(lease: Lease, status: LeaseStatus, patch: Partial<Lease> = {}) {
    const fullPatch: Partial<Lease> = { status, ...patch };
    setLeases((items) => items.map((item) => (item.id === lease.id ? { ...item, ...fullPatch } : item)));
    recordAudit({
      stage: status === "tenant_signed_pending_collection" ? "Tenant Signature" : status === "fully_signed" ? "Landlord Signature" : status === "collection_completed" ? "Collection" : "Lease Status",
      owner: status === "tenant_signed_pending_collection" ? "Tenant/Leasing" : status === "fully_signed" ? "Landlord" : "Leasing Department",
      input: `${lease.tenantName}, ${lease.unit}`,
      approval: status === "fully_signed" ? "Landlord or authorized signatory" : "Workflow action",
      status,
      output: status === "fully_signed" ? "Fully signed lease uploaded and shared with tenant" : "Lease status updated",
    });
  }

  function submitTenantSign() {
    if (!signatureWorkflowLease) return;
    advanceLease(signatureWorkflowLease, "tenant_signed_pending_collection", {
      tenantSignedAt: tenantSignForm.signedAt,
      signedDocument: tenantSignForm.signedDocument || `tenant-signed-${signatureWorkflowLease.id}.pdf`,
      receivedBy: tenantSignForm.receivedBy,
    });
    setTenantSignOpen(false);
  }

  function submitCollect() {
    if (!signatureWorkflowLease) return;
    const lease = signatureWorkflowLease;
    
    // ── Filter only rows that have both cheque no and amount filled ──
    let nextPdcs: Pdc[] = [];
    if (collectForm.customCheques && collectForm.customCheques.length > 0) {
      nextPdcs = collectForm.customCheques
        .filter(c => (c.chequeNo && c.chequeNo.trim() !== "") && Number(c.amount) > 0)
        .map((c, index) => ({
          id: `p${pdcs.length + index + 1}`,
          leaseId: lease.id,
          chequeNo: c.chequeNo,
          bank: c.bank || collectForm.chequeBank || "Tenant Bank",
          date: c.date,
          amount: Number(c.amount),
          payerName: collectForm.payerName || lease.tenantName,
          period: c.period || (c.tenureStart && c.tenureEnd ? `${c.tenureStart} to ${c.tenureEnd}` : `PDC ${index + 1}`),
          tenureStart: c.tenureStart,
          tenureEnd: c.tenureEnd,
          status: "received" as PdcStatus,
        }));
    } else {
      const count = Number(collectForm.pdcCount) || lease.pdcCount || 12;
      const totalRent = (lease.monthlyRent || 0) * (lease.pdcCount || 12);
      const regularAmt = Number(collectForm.regularChequeAmount) || lease.monthlyRent;
      const firstDate = new Date(collectForm.firstChequeDate || collectForm.startDate || lease.startDate);
      const interval = Number(collectForm.chequeIntervalDays) || 30;

      nextPdcs = Array.from({ length: count }, (_, index) => {
        let amount = regularAmt;
        if (index === count - 1 && count > 1 && regularAmt * (count - 1) < totalRent) {
          amount = totalRent - regularAmt * (count - 1);
        }
        return {
          id: `p${pdcs.length + index + 1}`,
          leaseId: lease.id,
          chequeNo: `PDC-${lease.unit.replace(/\W/g, "")}-${String(index + 1).padStart(3, "0")}`,
          bank: collectForm.chequeBank || "Tenant Bank",
          date: addDays(firstDate, index * interval),
          amount: Math.max(0, amount),
          payerName: collectForm.payerName || lease.tenantName,
          period: `Cheque ${index + 1} of ${count}`,
          status: "received" as PdcStatus,
        };
      });
    }

    const pdcTotal = nextPdcs.reduce((sum, pdc) => sum + pdc.amount, 0);
    setPdcs((items) => [...nextPdcs, ...items]);

    const agencyAmt = Number(collectForm.agencyCommission) || 0;
    const adminAmt = Number(collectForm.adminCharges) || 0;
    const utilityAmt = Number(collectForm.utilityDeposit) || 0;
    const depAmt = Number(collectForm.depositAmount) || lease.securityDeposit;
    const today_str = today.toISOString().split("T")[0];
    const jeNo = `JE-COLL-${lease.id.toUpperCase()}-${Date.now().toString().slice(-6)}`;

    const newVouchers: Voucher[] = [
      { id: `v${vouchers.length + 1}`, leaseId: lease.id, name: "Receipts Voucher - Rent", receiptNo: `RV-${lease.id}-01`, method: collectForm.paymentMode, period: `${collectForm.startDate || lease.startDate} to ${collectForm.endDate || lease.endDate}`, debit: "PDC In Hand", credit: `Customer(PDC)-${lease.unit}`, amount: pdcTotal, status: "posted" },
      { id: `v${vouchers.length + 2}`, leaseId: lease.id, name: "Receipts Voucher - Deposit", receiptNo: `RV-${lease.id}-02`, method: collectForm.depositMode, period: "Security deposit", debit: collectForm.depositMode === "Cash" ? "Cash In Hand" : "PDC In Hand", credit: "Security Deposit Liability", amount: depAmt, status: "posted" },
      ...(agencyAmt > 0 ? [{ id: `v${vouchers.length + 3}`, leaseId: lease.id, name: "Receipts Voucher - Agency Commission", receiptNo: `RV-${lease.id}-03`, method: "Cash", period: "One-time", debit: "Cash In Hand", credit: "Agency Commission Income", amount: agencyAmt, status: "posted" as const }] : []),
      ...(adminAmt > 0 ? [{ id: `v${vouchers.length + 4}`, leaseId: lease.id, name: "Receipts Voucher - Admin Charges", receiptNo: `RV-${lease.id}-04`, method: "Cash", period: "One-time", debit: "Cash In Hand", credit: "Admin Charges Income", amount: adminAmt, status: "posted" as const }] : []),
      ...(utilityAmt > 0 ? [{ id: `v${vouchers.length + 5}`, leaseId: lease.id, name: "Receipts Voucher - Utility Deposit", receiptNo: `RV-${lease.id}-05`, method: "Cash", period: "Utility deposit", debit: "Cash In Hand", credit: "Utility Deposit Liability", amount: utilityAmt, status: "posted" as const }] : []),
    ];
    setVouchers((items) => [...newVouchers, ...items]);

    // ── Post to Finance Store (Journal Ledger + Receipt Vouchers + AR) ──
    // 1. PDC Collection Journal Entry: DR PDC In Hand (12900) / CR Customer PDC Liability (21400)
    if (pdcTotal > 0) {
      addJournalEntry({
        je_no: jeNo,
        posting_date: today_str,
        reference: `RV-${lease.id}-01`,
        narration: `PDC Rent Collection — ${lease.tenantName} / ${lease.unit} (${nextPdcs.length} cheques)`,
        dr_account: "PDC In Hand",
        dr_code: "12900",
        cr_account: "Customer PDC Liability",
        cr_code: "21400",
        amount: pdcTotal,
      });
      // Receipt Voucher for Rent PDCs
      addFinanceVoucher({
        voucher_no: `VCH-REC-${lease.id.toUpperCase()}-RENT`,
        voucher_type: "Receipt Voucher",
        date: today_str,
        name: `Rent PDC Collection — ${lease.unit} (${nextPdcs.length} cheques)`,
        debit: "PDC In Hand",
        debit_code: "12900",
        credit: `Customer(PDC)-${lease.unit}`,
        credit_code: "21400",
        amount: pdcTotal,
        method: collectForm.paymentMode,
      });
      // AR Receivable Invoice for full contract rent
      addReceivableInvoice({
        invoice_no: `INV-AR-${lease.id.toUpperCase()}-RENT`,
        tenant: lease.tenantName,
        property: lease.property,
        unit: lease.unit,
        date: today_str,
        due_date: collectForm.endDate || lease.endDate,
        stream: "Residential Lease",
        account_code: "41100",
        amount: pdcTotal,
      });
    }

    // 2. Security Deposit Journal Entry
    if (depAmt > 0) {
      const depDrAccount = collectForm.depositMode === "Cash" ? "Cash In Hand" : collectForm.depositMode === "Bank Transfer" ? "Bank Operating Account" : "PDC In Hand";
      const depDrCode = collectForm.depositMode === "Cash" ? "10100" : collectForm.depositMode === "Bank Transfer" ? "12000" : "12900";
      addJournalEntry({
        je_no: `${jeNo}-DEP`,
        posting_date: today_str,
        reference: `RV-${lease.id}-02`,
        narration: `Security Deposit Receipt — ${lease.tenantName} / ${lease.unit} via ${collectForm.depositMode}`,
        dr_account: depDrAccount,
        dr_code: depDrCode,
        cr_account: "Security Deposit Liability",
        cr_code: "21500",
        amount: depAmt,
      });
      // Receipt Voucher for Security Deposit
      addFinanceVoucher({
        voucher_no: `VCH-REC-${lease.id.toUpperCase()}-DEP`,
        voucher_type: "Receipt Voucher",
        date: today_str,
        name: `Security Deposit — ${lease.unit} via ${collectForm.depositMode}`,
        debit: depDrAccount,
        debit_code: depDrCode,
        credit: "Security Deposit Liability",
        credit_code: "21500",
        amount: depAmt,
        method: collectForm.depositMode,
      });
      // Cash book entry if cash
      if (collectForm.depositMode === "Cash") {
        addCashBookEntry({
          date: today_str,
          voucher: `RV-${lease.id}-02`,
          description: `Security Deposit Cash — ${lease.tenantName} / ${lease.unit}`,
          type: "in",
          amount: depAmt,
        });
      }
    }

    // 3. Agency Commission Receipt Voucher
    if (agencyAmt > 0) {
      addFinanceVoucher({
        voucher_no: `VCH-REC-${lease.id.toUpperCase()}-AGN`,
        voucher_type: "Receipt Voucher",
        date: today_str,
        name: `Agency Commission — ${lease.unit}`,
        debit: "Cash In Hand",
        debit_code: "10100",
        credit: "Agency Commission Income",
        credit_code: "41200",
        amount: agencyAmt,
        method: "Cash",
      });
    }

    // 4. Admin Charges Receipt Voucher
    if (adminAmt > 0) {
      addFinanceVoucher({
        voucher_no: `VCH-REC-${lease.id.toUpperCase()}-ADM`,
        voucher_type: "Receipt Voucher",
        date: today_str,
        name: `Admin Charges — ${lease.unit}`,
        debit: "Cash In Hand",
        debit_code: "10100",
        credit: "Admin Charges Income",
        credit_code: "41300",
        amount: adminAmt,
        method: "Cash",
      });
    }

    // 5. Utility Deposit Receipt Voucher
    if (utilityAmt > 0) {
      addFinanceVoucher({
        voucher_no: `VCH-REC-${lease.id.toUpperCase()}-UTL`,
        voucher_type: "Receipt Voucher",
        date: today_str,
        name: `Utility Deposit — ${lease.unit}`,
        debit: "Cash In Hand",
        debit_code: "10100",
        credit: "Utility Deposit Liability",
        credit_code: "21600",
        amount: utilityAmt,
        method: "Cash",
      });
    }

    advanceLease(lease, "collection_completed", {
      collectionCompleted: true,
      pdcCount: nextPdcs.length,
      startDate: collectForm.startDate || lease.startDate,
      endDate: collectForm.endDate || lease.endDate,
    });

    recordAudit({
      stage: "Collection & Receipt Generation",
      owner: `Finance Cashier${collectForm.cashierName ? " – " + collectForm.cashierName : ""}`,
      input: `${nextPdcs.length} PDCs (${collectForm.chequeBank}), deposit ${collectForm.depositMode}${agencyAmt > 0 ? ", agency commission " + formatMoney(agencyAmt) : ""}${adminAmt > 0 ? ", admin charges " + formatMoney(adminAmt) : ""}${utilityAmt > 0 ? ", utility deposit " + formatMoney(utilityAmt) : ""}`,
      approval: "Cashier receipt posting",
      status: "collection_completed",
      output: (collectForm.notes || "Rent, deposit and fee collection receipts generated") + (collectForm.receiptFile ? ` (Proof: ${collectForm.receiptFile})` : ""),
    });

    // Auto-generate official printable receipt
    const totalCollectedAmt = pdcTotal + depAmt + agencyAmt + adminAmt + utilityAmt;
    const generatedReceipt: TenantReceiptDetails = {
      receiptNo: `REC-${Date.now().toString().slice(-6)}`,
      acknowledgementNo: `ACK-${lease.id.toUpperCase()}`,
      date: today.toISOString().split("T")[0],
      tenantName: lease.tenantName,
      tenantPhone: (lease as any).phone || "",
      tenantEmail: (lease as any).email || "",
      tenantQid: (lease as any).qatarId || "",
      propertyName: lease.property,
      unitRef: lease.unit,
      leaseNo: `LES-${lease.id.toUpperCase()}`,
      leaseStartDate: collectForm.startDate || lease.startDate,
      leaseEndDate: collectForm.endDate || lease.endDate,
      monthlyRent: lease.monthlyRent,
      totalContractRent: pdcTotal,
      depositAmount: depAmt,
      depositMode: collectForm.depositMode,
      pdcCount: nextPdcs.length,
      pdcs: nextPdcs.map((p) => ({
        chequeNo: p.chequeNo,
        bank: p.bank,
        date: p.date,
        amount: p.amount,
        period: p.period,
        tenureStart: (p as any).tenureStart,
        tenureEnd: (p as any).tenureEnd,
      })),
      vouchers: newVouchers.map((v) => ({
        receiptNo: v.receiptNo,
        name: v.name,
        amount: v.amount,
        method: v.method,
        debit: v.debit,
        credit: v.credit,
      })),
      agencyCommission: agencyAmt,
      adminCharges: adminAmt,
      utilityDeposit: utilityAmt,
      totalCollected: totalCollectedAmt,
      cashierName: collectForm.cashierName || "Finance Cashier",
      notes: collectForm.notes || "Official receipt acknowledged for rent cheques, security deposit, and applicable fees.",
    };

    setReceiptModalData(generatedReceipt);
    setReceiptModalOpen(true);
    setCollectOpen(false);
  }

  function submitToLandlord() {
    if (!signatureWorkflowLease) return;
    advanceLease(signatureWorkflowLease, "pending_landlord_signature", {
      landlordPackageSubmittedAt: submitLandlordForm.submittedAt,
    });
    recordAudit({
      stage: "Submit to Landlord",
      owner: "Leasing Department",
      input: `Sent to ${submitLandlordForm.submittedTo} via ${submitLandlordForm.docsSent}`,
      approval: "Landlord package submission",
      status: "pending_landlord_signature",
      output: (submitLandlordForm.notes || "Package submitted to owner/landlord") + (submitLandlordForm.proofFile ? ` (Proof: ${submitLandlordForm.proofFile})` : ""),
    });
    setSubmitLandlordOpen(false);
  }

  async function downloadLeaseAgreement(lease: Lease) {
    try {
      const blob = await generateLeaseAgreementBlob({
        tenantName: lease.tenantName,
        landlordName: "Landlord",
        propertyAddress: lease.property,
        unit: lease.unit,
        startDate: lease.startDate,
        endDate: lease.endDate,
        monthlyRent: lease.monthlyRent,
        securityDeposit: lease.securityDeposit,
        depositNonRefundable: "QR 0 or as agreed",
        leaseNo: `LES-${lease.id}`,
        paymentFrequency: lease.paymentFrequency,
        pdcCount: lease.pdcCount,
        gracePeriodDays: lease.gracePeriodDays,
        penalties: lease.penalties,
        maintenanceResponsibility: lease.maintenanceResponsibility,
        utilityResponsibility: lease.utilityResponsibility,
        parkingDetails: lease.parkingDetails,
        specialConditions: lease.specialConditions,
        noticePeriodDays: lease.noticePeriodDays,
        // Look up unit master for bedrooms, furnishing, meters
        ...(() => {
          const unitObj = (units || []).find((u: any) =>
            String(u.unit || u.unit_ref || u.unit_code || "").toUpperCase().trim() ===
            String(lease.unit || "").toUpperCase().trim()
          ) as any;
          if (!unitObj) return {};
          return {
            bedroomCount: unitObj.bedrooms ?? unitObj.bedroom_count ?? undefined,
            furnishingStatusEn: unitObj.furnishing ?? unitObj.furnishing_type ?? undefined,
            electricityNumber: unitObj.electricity_meter_no ?? unitObj.kahramaa_electricity_no ?? undefined,
            waterNumber: unitObj.water_meter_no ?? unitObj.kahramaa_water_no ?? undefined,
          };
        })(),
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${lease.tenantName.replace(/\W+/g, "-")}-${lease.unit}-Lease-Agreement.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      alert("Failed to generate lease agreement PDF. Please try again.");
    }
  }

  function submitUploadAgreement() {
    if (!signatureWorkflowLease) return;
    advanceLease(signatureWorkflowLease, "fully_signed", {
      landlordSignedAt: today.toISOString().split("T")[0],
      signedDocument: uploadAgreementForm.fileName || uploadAgreementForm.file,
      sharedWithTenant: true,
    });
    recordAudit({
      stage: "Upload Agreement",
      owner: "Leasing Department",
      input: `Uploaded agreement file ${uploadAgreementForm.fileName || uploadAgreementForm.file}`,
      approval: "Agreement upload",
      status: "fully_signed",
      output: uploadAgreementForm.remarks || "Lease agreement uploaded and recorded.",
    });
    setUploadAgreementOpen(false);
  }

  function submitLandlordSign() {
    if (!signatureWorkflowLease) return;
    advanceLease(signatureWorkflowLease, "fully_signed", {
      landlordSignedAt: landlordSignForm.signedAt,
      signedDocument: landlordSignForm.signedDocument || `fully-signed-${signatureWorkflowLease.id}.pdf`,
      sharedWithTenant: landlordSignForm.sharedWithTenant,
    });
    setLandlordSignOpen(false);
  }

  async function addVoucher() {
    const { leaseId, name, receiptNo, method, period, amount, createPdc, pdcChequeNo, pdcBank, pdcDate } = addVoucherForm;
    if (!leaseId || !amount || !name) { alert("Please fill Lease, Voucher Name, and Amount."); return; }
    
    const lease = leases.find((l) => l.id === leaseId);
    const unitCode = lease?.unit || "Unit";
    const accounts = getVoucherAccounts(name, unitCode, method);
    const numAmount = Number(amount) || 0;
    const vchNo = receiptNo || `VCH-${Date.now()}`;
    const newId = `v${vouchers.length + 1}`;

    const newVoucher: Voucher = {
      id: newId,
      leaseId,
      name,
      receiptNo: vchNo,
      method,
      period,
      debit: accounts.debit,
      credit: accounts.credit,
      amount: numAmount,
      status: "posted",
    };

    // 1. Update shared in-memory context so all UI modules reflect it immediately
    setVouchers((items) => [newVoucher, ...items]);

    // 2. If PDC method and user wants to create PDC entry, register it
    if ((method === "PDC" || method === "Guarantee Cheque") && createPdc && pdcChequeNo) {
      const newPdc: Pdc = {
        id: `p${pdcs.length + 1}`,
        leaseId,
        chequeNo: pdcChequeNo,
        bank: pdcBank || "Tenant Bank",
        date: pdcDate,
        amount: numAmount,
        status: "received",
      };
      setPdcs((items) => [newPdc, ...items]);
    }

    // 3. Persist to DB Finance tables (fin_vouchers and fin_voucher_lines) so Finance Dashboard & Ledger are updated
    try {
      const { db } = await import("@/lib/db");
      const { data: finVch } = await db.from("fin_vouchers").insert({
        voucher_number: vchNo,
        voucher_date: today.toISOString().split("T")[0],
        voucher_type: name.includes("Deposit") ? "Deposit" : name.includes("Payment") ? "Payment" : "Receipt",
        reference_no: lease ? `${lease.tenantName} - ${lease.unit}` : undefined,
        description: `${name} | ${period || "Lease Voucher"} | ${accounts.debit} -> ${accounts.credit}`,
        total_amount: numAmount,
        status: "Posted",
        posted_at: new Date().toISOString(),
      }).select().single();

      if (finVch) {
        await db.from("fin_voucher_lines").insert([
          { voucher_id: finVch.id, account_id: 1, debit_amount: numAmount, credit_amount: 0, description: accounts.debit },
          { voucher_id: finVch.id, account_id: 2, debit_amount: 0, credit_amount: numAmount, description: accounts.credit },
        ]);
      }
    } catch (e) {
      console.warn("DB finance sync notice:", e);
    }

    recordAudit({
      stage: "Voucher Created",
      owner: "Finance Department",
      input: `${name} — ${method} — ${period || "-"}`,
      approval: "Manual entry",
      status: "posted",
      output: `Voucher ${newVoucher.receiptNo} created and posted to Finance for ${formatMoney(numAmount)}. ${(method === "PDC" || method === "Guarantee Cheque") && createPdc && pdcChequeNo ? `PDC ${pdcChequeNo} also registered.` : ""}`,
    });

    setAddVoucherOpen(false);
    setAddVoucherForm({ leaseId: "", name: "Receipts Voucher - Rent", receiptNo: "", method: "PDC", period: "", debit: "PDC In Hand", credit: "Rental Income", amount: "", createPdc: true, pdcChequeNo: "", pdcBank: "", pdcDate: today.toISOString().split("T")[0] });
  }

  function addSecurityDeposit() {
    const { leaseId, amount, method, receiptNo, chequeNo, bank, chequeDate, notes } = securityDepositForm;
    if (!leaseId || !amount) { alert("Please select a lease and enter the deposit amount."); return; }
    const isPdc = method === "PDC" || method === "Guarantee Cheque";
    const newVoucher: Voucher = {
      id: `v${vouchers.length + 1}`,
      leaseId,
      name: `Receipt Voucher - Security Deposit (${method})`,
      receiptNo: receiptNo || `SD-${Date.now()}`,
      method,
      period: "Security Deposit",
      debit: isPdc ? "PDC In Hand" : method === "Cash" ? "Cash In Hand" : "Bank Account",
      credit: "Security Deposit Liability",
      amount: Number(amount),
      status: "draft",
    };
    setVouchers((items) => [newVoucher, ...items]);
    if (isPdc && chequeNo) {
      const newPdc: Pdc = {
        id: `p${pdcs.length + 1}`,
        leaseId,
        chequeNo,
        bank,
        date: chequeDate,
        amount: Number(amount),
        status: "received",
      };
      setPdcs((items) => [newPdc, ...items]);
    }
    // Update lease security deposit
    setLeases((items) => items.map((l) => l.id === leaseId ? { ...l, securityDeposit: l.securityDeposit + Number(amount) } : l));
    recordAudit({
      stage: "Security Deposit Received",
      owner: "Finance Department",
      input: `${method} — ${formatMoney(Number(amount))}${chequeNo ? ` — Cheque ${chequeNo}` : ""}`,
      approval: "Cashier receipt",
      status: "received",
      output: `Security deposit ${newVoucher.receiptNo} recorded. ${notes || ""}`,
    });
    setSecurityDepositOpen(false);
    setSecurityDepositForm({ leaseId: "", amount: "", method: "Cash", receiptNo: "", chequeNo: "", bank: "", chequeDate: today.toISOString().split("T")[0], notes: "" });
  }

  function discussRenewal() {
    if (!selectedDiscussRenewal) return;
    setRenewals((items) => items.map((item) => item.id === selectedDiscussRenewal.id
      ? {
          ...item,
          status: "under_discussion",
          proposedRent: discussRenewalForm.discussedRent ? Number(discussRenewalForm.discussedRent) : item.proposedRent,
          proposedPeriod: discussRenewalForm.proposedPeriod || item.proposedPeriod,
          outstandingObligations: discussRenewalForm.notes ? item.outstandingObligations + ` | Notes: ${discussRenewalForm.notes}` : item.outstandingObligations,
          lastConfirmationDate: discussRenewalForm.nextFollowUpDate || item.lastConfirmationDate,
        }
      : item
    ));
    recordAudit({
      stage: "Renewal Discussion",
      owner: "Leasing Department",
      input: `Tenant response: ${discussRenewalForm.tenantResponse}${discussRenewalForm.discussedRent ? ` | Discussed rent: QR ${discussRenewalForm.discussedRent}` : ""}`,
      approval: "Leasing manager review",
      status: "under_discussion",
      output: discussRenewalForm.notes || "Renewal discussion recorded. Follow-up scheduled.",
    });
    setDiscussRenewalOpen(false);
    setSelectedDiscussRenewal(null);
    setDiscussRenewalForm({ discussedRent: "", proposedPeriod: "", tenantResponse: "positive", notes: "", nextFollowUpDate: "" });
  }

  function generateRenewalNotices(form?: typeof renewalNoticeForm) {

    const f = form ?? renewalNoticeForm;
    const increaseMultiplier = 1 + (Number(f.rentIncreasePercent) || 5) / 100;
    const existing = new Set(renewals.map((item) => item.leaseId));
    const next = upcomingRenewals
      .filter((lease) => !existing.has(lease.id))
      .map((lease, index) => ({
        id: `rn${renewals.length + index + 1}`,
        leaseId: lease.id,
        noticeDate: today.toISOString().split("T")[0],
        status: "awaiting_response" as RenewalCase["status"],
        proposedRent: Math.round(lease.monthlyRent * increaseMultiplier),
        proposedPeriod: f.proposedRenewalPeriod || `${addDays(new Date(lease.endDate), 1)} to ${addDays(new Date(lease.endDate), 366)}`,
        revisedTerms: f.revisedTerms || `${f.rentIncreasePercent}% rent revision, ${lease.noticePeriodDays}-day notice period retained`,
        expiryDate: lease.endDate,
        requiredNoticePeriod: `${lease.noticePeriodDays} days`,
        lastConfirmationDate: addDays(new Date(lease.endDate), -(Number(f.lastConfirmationDays) || 30)),
        outstandingObligations: "Finance to confirm outstanding rent, PDC and maintenance obligations",
        recipients: `Tenant, Leasing Department, Marketing Agent, Property Manager, Landlord or Authorized Person${f.additionalRecipients ? `, ${f.additionalRecipients}` : ""}`,
        followUpOwner: "Leasing Department",
      }));
    setRenewals((items) => [...next, ...items]);
    setRenewalNoticeOpen(false);
    if (next.length > 0) {
      recordAudit({
        stage: "Lease Renewal Notification",
        owner: "System",
        input: `Leases expiring within 60 days; ${f.rentIncreasePercent}% increase proposed`,
        approval: "Automatic rule + manual override",
        status: "notified",
        output: `${next.length} renewal notice(s) generated at least 60 days before expiry with proposed terms and recipients`,
      });
    } else {
      alert("No leases are due for renewal within 60 days, or notices have already been generated.");
    }
  }

  function openRenewalModal(renewal: RenewalCase) {
    const lease = leases.find((l) => l.id === renewal.leaseId);
    const oldRent = lease?.monthlyRent || 0;
    const proposedRent = renewal.proposedRent || oldRent;
    const oldSecurity = lease?.securityDeposit || oldRent;
    const rentDiff = Math.max(0, proposedRent - oldRent);
    const securityDiff = Math.max(0, proposedRent - oldSecurity);

    const newStart = lease?.endDate ? addDays(new Date(lease.endDate), 1) : today.toISOString().split("T")[0];
    const newEnd = lease?.endDate ? addDays(new Date(lease.endDate), 366) : addDays(new Date(), 365);
    const renewalSeq = (leases.filter((l) => l.unit === lease?.unit).length) + 1;
    const contractNo = `${lease?.contractNumber ? lease.contractNumber.replace(/-R\d+$/, "") : ("SLT-" + (lease?.unit || "").replace(/\s+/g, ""))}-R${renewalSeq}`;

    setSelectedRenewal(renewal);
    setRenewalResponseForm({
      response: "confirm",
      confirmedRent: String(proposedRent),
      notes: "",
      updateStatus: "awaiting_response",
      // New Lease Provision
      createNewLease: true,
      termDuration: "12",
      startDate: newStart,
      endDate: newEnd,
      contractNumber: contractNo,
      paymentFrequency: lease?.paymentFrequency || "monthly",
      gracePeriodDays: String(lease?.gracePeriodDays || 5),
      noticePeriodDays: String(lease?.noticePeriodDays || 60),
      // New PDCs Provision
      generatePdcs: true,
      pdcCount: "12",
      pdcBank: "Qatar National Bank (QNB)",
      pdcStartChequeNo: `PDC-${(lease?.unit || "Unit").replace(/\W/g, "")}-R${renewalSeq}-001`,
      pdcFirstDate: newStart,
      pdcAmountPerCheque: String(proposedRent),
      pdcStatus: "received",
      // Increased Rent Provision (Optional)
      payIncreasedRent: false,
      increasedRentAmount: String(rentDiff > 0 ? rentDiff : proposedRent),
      increasedRentType: rentDiff > 0 ? "difference" : "first_month",
      rentPaymentMethod: "Bank Transfer",
      rentReceiptNo: `REC-RENT-${Date.now().toString().slice(-6)}`,
      rentPayerBank: "Qatar National Bank (QNB)",
      rentPaymentDate: today.toISOString().split("T")[0],
      rentNotes: `Rent payment for renewed lease ${contractNo}`,
      // Security Deposit Provision (Optional)
      paySecurityDeposit: false,
      securityDepositAmount: String(securityDiff > 0 ? securityDiff : 0),
      securityDepositType: securityDiff > 0 ? "differential" : "full",
      securityMethod: "Bank Transfer",
      securityReceiptNo: `REC-SD-${Date.now().toString().slice(-6)}`,
      securityChequeNo: "",
      securityChequeDate: today.toISOString().split("T")[0],
      securityBank: "Qatar National Bank (QNB)",
      securityNotes: `Additional security deposit for renewed lease ${contractNo}`,
    });
    setRenewalResponseOpen(true);
  }

  function handleConfirmRenewalStepper(data: RenewalSubmitData) {
    const oldLease = leases.find((item) => item.id === data.priorLeaseId);
    if (!oldLease) return;

    const agreedRent = data.agreedMonthlyRent;
    const newStartDate = data.startDate;
    const newEndDate = data.endDate;
    const renewedId = `l-ren-${Date.now()}`;
    const contractNo = data.contractNumber;
    const newSecurityDeposit = data.securityDeposit.newTotalDeposit;
    const depositTopUp = data.securityDeposit.topUpAmount;

    // Guaranteed New Lease Creation on Renewal
    const renewed: Lease = {
      ...oldLease,
      id: renewedId,
      contractNumber: contractNo,
      renewalOf: oldLease.id,
      startDate: newStartDate,
      endDate: newEndDate,
      monthlyRent: agreedRent,
      securityDeposit: newSecurityDeposit,
      pdcCount: data.pdcs.length,
      paymentFrequency: data.paymentFrequency,
      gracePeriodDays: data.gracePeriodDays,
      noticePeriodDays: data.noticePeriodDays,
      status: "documents_pending" as LeaseStatus,
      tenantSignedAt: undefined,
      landlordSignedAt: undefined,
      signedDocument: undefined,
      receivedBy: data.custodyOfficer || "Finance Cashier",
      landlordPackageSubmittedAt: undefined,
      sharedWithTenant: false,
      collectionCompleted: true,
      depositReceiptFile: data.securityDeposit.receiptFile || undefined,
      depositMethod: data.securityDeposit.method,
      depositReceiptNo: data.securityDeposit.receiptNo,
      pdcBatchFile: data.pdcBatchFile || undefined,
    };

    setLeases((items) => [
      renewed,
      ...items.map((item) => (item.id === oldLease.id ? { ...item, status: "renewed" as LeaseStatus } : item)),
    ]);

    const renewalPdcs: Pdc[] = data.pdcs.map((p, idx) => ({
      id: `p-ren-${Date.now()}-${idx + 1}`,
      leaseId: renewed.id,
      chequeNo: p.chequeNo,
      bank: p.bank || "Qatar National Bank (QNB)",
      date: p.date,
      amount: p.amount,
      payerName: oldLease.tenantName,
      tenantName: oldLease.tenantName,
      unit: oldLease.unit,
      property: oldLease.property,
      period: p.period || `Renewal Cheque ${idx + 1} of ${data.pdcs.length}`,
      tenureStart: p.tenureStart || newStartDate,
      tenureEnd: p.tenureEnd || newEndDate,
      file: p.file || data.pdcBatchFile || undefined,
      status: "received" as PdcStatus,
    }));
    setPdcs((items) => [...renewalPdcs, ...items.filter((item) => item.leaseId !== renewed.id)]);

    window.dispatchEvent(new Event("pdcs_updated"));

    // Persist renewal PDCs directly to DB pdcs and fin_pdc_register
    try {
      const dbPdcs = renewalPdcs.map(p => ({
        cheque_number: p.chequeNo,
        amount: p.amount,
        bank: p.bank,
        status: "In Hand",
        status_pdc: "in hand",
        unit_name: oldLease.unit,
        property_name: oldLease.property,
        property_code: (oldLease as any).propertyCode || oldLease.property?.split(" - ")[0] || "Al Ameen",
        tenant_name: oldLease.tenantName,
        maturity_date: p.date,
        deposit_date: p.date,
        rent_from_date: p.tenureStart,
        rent_to_date: p.tenureEnd,
        lease_id: renewed.id,
      }));
      void db.from("pdcs").insert(dbPdcs).then(({ error }) => {
        if (error) { console.error("[renewLease] pdcs insert failed:", error.message); toast.error(`Renewal cheques were not saved: ${error.message}`); }
        else console.log("[renewLease] PDCs inserted into pdcs table successfully");
      });

      const dbFinPdcs = renewalPdcs.map(p => ({
        cheque_number: p.chequeNo,
        cheque_date: p.date,
        amount: p.amount,
        bank_name: p.bank,
        status: "In Hand",
        unit_name: oldLease.unit,
        property_name: oldLease.property,
        tenant_name: oldLease.tenantName,
      }));
      void db.from("fin_pdc_register").insert(dbFinPdcs).then(({ error }) => {
        if (error) { console.error("[renewLease] fin_pdc_register insert failed:", error.message); toast.error(`Cheque register was not updated: ${error.message}`); }
      });
    } catch (e) {
      console.warn("Error persisting renewal PDCs to Db:", e);
    }

    window.dispatchEvent(new CustomEvent("pdcs_updated"));
    window.dispatchEvent(new CustomEvent("finance_vouchers_updated"));

    // Process Security Deposit Top-Up
    const newVouchers: Voucher[] = [];
    if (depositTopUp > 0) {
      const sdMethod = data.securityDeposit.method || "Bank Transfer";
      const sdRef = data.securityDeposit.receiptNo || `SD-REN-${Date.now().toString().slice(-6)}`;
      const isCash = sdMethod === "Cash";
      const isPdc = sdMethod === "Cheque" || sdMethod === "PDC" || sdMethod === "Guarantee Cheque";
      const sdVoucher: Voucher = {
        id: `v-ren-sd-${Date.now()}`,
        leaseId: renewed.id,
        name: `Receipt Voucher - Security Deposit Top-Up (${sdMethod})`,
        receiptNo: sdRef,
        method: sdMethod,
        period: "Renewed Lease Security Deposit",
        debit: isCash ? "Cash In Hand" : isPdc ? "PDC In Hand" : "Bank Account (QNB)",
        credit: "Security Deposit Liability (21500001)",
        amount: depositTopUp,
        status: "posted",
      };
      newVouchers.push(sdVoucher);

      if (isPdc && data.securityDeposit.chequeNo) {
        setPdcs((items) => [
          {
            id: `p-sd-ren-${Date.now()}`,
            leaseId: renewed.id,
            chequeNo: data.securityDeposit.chequeNo!,
            bank: data.securityDeposit.bank || "Qatar National Bank (QNB)",
            date: data.securityDeposit.chequeDate || newStartDate,
            amount: depositTopUp,
            payerName: oldLease.tenantName,
            period: "Security Deposit Top-Up Cheque",
            file: data.securityDeposit.receiptFile || undefined,
            status: "received" as PdcStatus,
          },
          ...items,
        ]);
      }
    }

    if (newVouchers.length > 0) {
      setVouchers((items) => [...newVouchers, ...items]);
    }

    setRenewals((items) =>
      items.map((item) => (item.id === data.renewalId ? { ...item, status: "renewal_confirmed", proposedRent: agreedRent } : item))
    );

    recordAudit({
      stage: "Lease Renewal Process",
      owner: "Leasing Department",
      input: `${oldLease.tenantName} (${oldLease.unit}), New Lease Created: ${contractNo}, Period: ${newStartDate} to ${newEndDate}, Agreed Rent: QR ${agreedRent.toLocaleString()}`,
      approval: "Renewal Confirmation with Stepper Workflow",
      status: "renewal_confirmed",
      output: `New Lease ${contractNo} created with ${data.pdcs.length} PDCs registered. Deposit held: ${formatMoney(newSecurityDeposit)}. Notes: ${data.notes || "None"}`,
    });

    toast.success(`New Lease ${contractNo} created successfully for ${oldLease.tenantName}!`);
  }

  function handleConfirmNonRenewalStepper(data: {
    renewalId: string;
    leaseId: string;
    noticeDate: string;
    vacateDate: string;
    inspectionDate: string;
    reason: string;
    notes: string;
  }) {
    const oldLease = leases.find((item) => item.id === data.leaseId);
    setRenewals((items) =>
      items.map((item) => (item.id === data.renewalId ? { ...item, status: "renewal_declined" } : item))
    );
    recordAudit({
      stage: "Lease Renewal Process",
      owner: "Leasing Department",
      input: `${oldLease?.tenantName || "Tenant"} (${oldLease?.unit || "Unit"}), Tenant opted for non-renewal. Reason: ${data.reason}. Vacate Date: ${data.vacateDate}`,
      approval: "Tenant Non-Renewal Notice",
      status: "declined",
      output: `Move-out inspection scheduled for ${data.inspectionDate}. Notes: ${data.notes || "None"}`,
    });
    toast.info(`Non-renewal recorded for ${oldLease?.tenantName || "Tenant"}. Move-out scheduled.`);
  }

  function renewLease(renewal: RenewalCase) {
    const oldLease = leases.find((item) => item.id === renewal.leaseId);
    if (!oldLease) return;

    if (renewalResponseForm.response === "non_renewal") {
      setRenewals((items) => items.map((item) => (item.id === renewal.id ? { ...item, status: "renewal_declined" } : item)));
      recordAudit({
        stage: "Lease Renewal Process",
        owner: "Leasing Department",
        input: `${oldLease.tenantName} (${oldLease.unit}), Tenant opted for non-renewal. Notes: ${renewalResponseForm.notes || "None"}`,
        approval: "Tenant Non-Renewal Notice",
        status: "declined",
        output: "Lease marked for non-renewal. Move-out inspection and settlement scheduling initiated.",
      });
      toast.info(`Non-renewal recorded for ${oldLease.tenantName}.`);
      return;
    }

    // Check for tenant documents that may have expired during the previous lease term
    const expiredDocs = documents
      .filter((d) => d.customerId === oldLease.customerId && d.mandatory && d.expiryDate && new Date(d.expiryDate) < today)
      .map((d) => d.name);
    if (expiredDocs.length > 0) {
      const proceed = window.confirm(
        `Warning: The following mandatory documents have expired and should be renewed before activating the new lease period:\n\n${expiredDocs.join(", ")}\n\nProceed with renewal? (You can update documents in the Documents tab.)` 
      );
      if (!proceed) return;
    }

    const agreedRent = renewalResponseForm.confirmedRent && Number(renewalResponseForm.confirmedRent) > 0
      ? Number(renewalResponseForm.confirmedRent)
      : (renewal.proposedRent || oldLease.monthlyRent);

    const newStartDate = renewalResponseForm.startDate || addDays(new Date(oldLease.endDate), 1);
    const newEndDate = renewalResponseForm.endDate || addDays(new Date(oldLease.endDate), 366);
    const renewedId = `l-ren-${Date.now()}`;
    const renewalSeq = (leases.filter((l) => l.unit === oldLease.unit).length) + 1;
    const contractNo = renewalResponseForm.contractNumber || `${oldLease.contractNumber ? oldLease.contractNumber.replace(/-R\d+$/, "") : ("SLT-" + (oldLease.unit || "").replace(/\s+/g, ""))}-R${renewalSeq}`;

    // Additional security deposit calculation
    const depositTopUp = renewalResponseForm.paySecurityDeposit && Number(renewalResponseForm.securityDepositAmount) > 0
      ? Number(renewalResponseForm.securityDepositAmount)
      : 0;
    const newSecurityDeposit = (oldLease.securityDeposit || agreedRent) + depositTopUp;

    const pdcCount = renewalResponseForm.generatePdcs
      ? Number(renewalResponseForm.pdcCount) || 12
      : 0;

    let renewed: Lease | null = null;
    if (renewalResponseForm.createNewLease) {
      renewed = {
        ...oldLease,
        id: renewedId,
        contractNumber: contractNo,
        renewalOf: oldLease.id,
        startDate: newStartDate,
        endDate: newEndDate,
        monthlyRent: agreedRent,
        securityDeposit: newSecurityDeposit,
        pdcCount: pdcCount,
        paymentFrequency: renewalResponseForm.paymentFrequency || oldLease.paymentFrequency || "monthly",
        gracePeriodDays: Number(renewalResponseForm.gracePeriodDays) || oldLease.gracePeriodDays || 5,
        noticePeriodDays: Number(renewalResponseForm.noticePeriodDays) || oldLease.noticePeriodDays || 60,
        status: "documents_pending" as LeaseStatus,
        tenantSignedAt: undefined,
        landlordSignedAt: undefined,
        signedDocument: undefined,
        receivedBy: undefined,
        landlordPackageSubmittedAt: undefined,
        sharedWithTenant: false,
        collectionCompleted: false,
      };
      setLeases((items) => [renewed!, ...items.map((item) => (item.id === oldLease.id ? { ...item, status: "renewed" as LeaseStatus } : item))]);
    } else {
      // Just mark existing lease as renewed without creating a new lease record
      setLeases((items) => items.map((item) => (item.id === oldLease.id ? { ...item, status: "renewed" as LeaseStatus, monthlyRent: agreedRent } : item)));
    }

    // Generate PDCs if provision is enabled
    const renewalPdcs: Pdc[] = [];
    if (renewalResponseForm.generatePdcs && pdcCount > 0) {
      const baseRentPerCheque = renewalResponseForm.pdcAmountPerCheque && Number(renewalResponseForm.pdcAmountPerCheque) > 0
        ? Number(renewalResponseForm.pdcAmountPerCheque)
        : agreedRent;
      const bankName = renewalResponseForm.pdcBank || "Qatar National Bank (QNB)";
      const firstDateStr = renewalResponseForm.pdcFirstDate || newStartDate;
      const startChequeNumMatch = renewalResponseForm.pdcStartChequeNo.match(/\d+$/);
      const baseChequeNum = startChequeNumMatch ? parseInt(startChequeNumMatch[0], 10) : 1;
      const prefix = startChequeNumMatch ? renewalResponseForm.pdcStartChequeNo.slice(0, startChequeNumMatch.index) : `PDC-${(oldLease.unit || "Unit").replace(/\W/g, "")}-R${renewalSeq}-`;

      // Determine month increment step based on frequency or count
      const monthsStep = pdcCount === 4 ? 3 : pdcCount === 2 ? 6 : pdcCount === 1 ? 12 : 1;

      for (let index = 0; index < pdcCount; index++) {
        const bd = new Date(firstDateStr);
        const day = bd.getDate();
        const rawMonth = bd.getMonth() + (index * monthsStep);
        const yr = bd.getFullYear() + Math.floor(rawMonth / 12);
        const mo = ((rawMonth % 12) + 12) % 12;
        const lastDay = new Date(yr, mo + 1, 0).getDate();
        const maturityStr = `${yr}-${String(mo + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;

        const tsDate = new Date(firstDateStr);
        tsDate.setMonth(tsDate.getMonth() + (index * monthsStep));
        const teDate = new Date(firstDateStr);
        teDate.setMonth(teDate.getMonth() + ((index + 1) * monthsStep));
        teDate.setDate(teDate.getDate() - 1);

        const chequeNumber = startChequeNumMatch
          ? `${prefix}${String(baseChequeNum + index).padStart(startChequeNumMatch[0].length, "0")}`
          : `${prefix}${String(index + 1).padStart(3, "0")}`;

        renewalPdcs.push({
          id: `p-ren-${Date.now()}-${index + 1}`,
          leaseId: renewed ? renewed.id : oldLease.id,
          chequeNo: chequeNumber,
          bank: bankName,
          date: maturityStr,
          amount: baseRentPerCheque,
          status: (renewalResponseForm.pdcStatus || "received") as PdcStatus,
        });
      }
      setPdcs((items) => [...renewalPdcs, ...items.filter((item) => item.leaseId !== (renewed ? renewed.id : oldLease.id))]);
    }

    // Process Increased Rent Payment (Optional)
    const newVouchers: Voucher[] = [];
    if (renewalResponseForm.payIncreasedRent && Number(renewalResponseForm.increasedRentAmount) > 0) {
      const rentAmt = Number(renewalResponseForm.increasedRentAmount);
      const rentMethod = renewalResponseForm.rentPaymentMethod || "Bank Transfer";
      const rentRef = renewalResponseForm.rentReceiptNo || `REC-RENT-${Date.now().toString().slice(-6)}`;
      const isCash = rentMethod === "Cash";
      const isPdc = rentMethod === "Cheque" || rentMethod === "PDC";
      const rentVoucher: Voucher = {
        id: `v-ren-rent-${Date.now()}`,
        leaseId: renewed ? renewed.id : oldLease.id,
        name: `Receipt Voucher - Rent Increase / Advance (${rentMethod})`,
        receiptNo: rentRef,
        method: rentMethod,
        period: "Renewed Lease Rent Differential",
        debit: isCash ? "Cash In Hand" : isPdc ? "PDC In Hand" : "Bank Account (QNB)",
        credit: "Rental Revenue (41100001)",
        amount: rentAmt,
        status: "posted",
      };
      newVouchers.push(rentVoucher);

      // Post GL to DB fin_vouchers
      const drCode = isPdc ? "12900001" : isCash ? "12100001" : "12000001";
      const drName = isPdc ? "Rent PDC In Hand" : isCash ? "Cash in Hand / Operating Cash" : "Bank Operating Account (QNB)";
      const postingDate = renewalResponseForm.rentPaymentDate || today.toISOString().split("T")[0];
      void postVoucherWithLines({
        voucher_number: `VCH-RENT-${rentRef}`,
        voucher_date: postingDate,
        voucher_type: "RV",
        description: `Rent Increase / Advance Received — ${oldLease.tenantName} (${oldLease.unit}) [${rentRef}]`,
        total_amount: rentAmt,
        status: "posted",
        posted_at: new Date().toISOString(),
      }, [
            { account_code: drCode, account_name: drName, debit: rentAmt, credit: 0, description: `Rent Differential — ${oldLease.tenantName}` },
            { account_code: "41100001", account_name: "Rental Revenue", debit: 0, credit: rentAmt, description: `Rent Differential — ${oldLease.tenantName}` },
          ]).then((r) => {
        if (r.ok) return;
        console.error("[ledger] voucher was not saved:", r.error);
        toast.error(`Ledger voucher was not saved (${r.error?.message || "unknown error"}). It is not in the Trial Balance.`);
        setVouchers((items: any[]) => items.filter((v: any) => v.receiptNo !== rentRef));
      });
    }

    // Process Security Deposit Top-Up / Payment (Optional)
    if (renewalResponseForm.paySecurityDeposit && depositTopUp > 0) {
      const sdMethod = renewalResponseForm.securityMethod || "Bank Transfer";
      const sdRef = renewalResponseForm.securityReceiptNo || `SD-REN-${Date.now().toString().slice(-6)}`;
      const isCash = sdMethod === "Cash";
      const isPdc = sdMethod === "Cheque" || sdMethod === "PDC" || sdMethod === "Guarantee Cheque";
      const sdVoucher: Voucher = {
        id: `v-ren-sd-${Date.now()}`,
        leaseId: renewed ? renewed.id : oldLease.id,
        name: `Receipt Voucher - Security Deposit Top-Up (${sdMethod})`,
        receiptNo: sdRef,
        method: sdMethod,
        period: "Renewed Lease Security Deposit",
        debit: isCash ? "Cash In Hand" : isPdc ? "PDC In Hand" : "Bank Account (QNB)",
        credit: "Security Deposit Liability (21500001)",
        amount: depositTopUp,
        status: "posted",
      };
      newVouchers.push(sdVoucher);

      // If paid by cheque/PDC, register deposit PDC
      if (isPdc && renewalResponseForm.securityChequeNo) {
        setPdcs((items) => [
          {
            id: `p-sd-ren-${Date.now()}`,
            leaseId: renewed ? renewed.id : oldLease.id,
            chequeNo: renewalResponseForm.securityChequeNo,
            bank: renewalResponseForm.securityBank || "Qatar National Bank (QNB)",
            date: renewalResponseForm.securityChequeDate || newStartDate,
            amount: depositTopUp,
            status: "received" as PdcStatus,
          },
          ...items,
        ]);
      }

      // Post GL to DB fin_vouchers
      const drCode = isPdc ? "12900001" : isCash ? "12100001" : "12000001";
      const drName = isPdc ? "Rent PDC In Hand" : isCash ? "Cash in Hand / Operating Cash" : "Bank Operating Account (QNB)";
      const postingDate = renewalResponseForm.securityChequeDate || today.toISOString().split("T")[0];
      void postVoucherWithLines({
        voucher_number: `VCH-SD-${sdRef}`,
        voucher_date: postingDate,
        voucher_type: "RV",
        description: `Security Deposit Top-Up — ${oldLease.tenantName} (${oldLease.unit}) [${sdRef}]`,
        total_amount: depositTopUp,
        status: "posted",
        posted_at: new Date().toISOString(),
      }, [
            { account_code: drCode, account_name: drName, debit: depositTopUp, credit: 0, description: `Security Deposit Top-Up — ${oldLease.tenantName}` },
            { account_code: "21500001", account_name: "Security Deposit Liability", debit: 0, credit: depositTopUp, description: `Security Deposit Top-Up — ${oldLease.tenantName}` },
          ]).then((r) => {
        if (r.ok) return;
        console.error("[ledger] voucher was not saved:", r.error);
        toast.error(`Ledger voucher was not saved (${r.error?.message || "unknown error"}). It is not in the Trial Balance.`);
        setVouchers((items: any[]) => items.filter((v: any) => v.receiptNo !== sdRef));
      });
    }

    if (newVouchers.length > 0) {
      setVouchers((items) => [...newVouchers, ...items]);
      window.dispatchEvent(new CustomEvent("finance_vouchers_updated"));
    }

    setRenewals((items) => items.map((item) => (item.id === renewal.id ? { ...item, status: "renewal_confirmed", proposedRent: agreedRent } : item)));

    const provisionsSummary: string[] = [];
    if (renewalResponseForm.createNewLease) provisionsSummary.push(`New Agreement: ${contractNo}`);
    if (renewalResponseForm.generatePdcs && pdcCount > 0) provisionsSummary.push(`${pdcCount} PDCs scheduled`);
    if (renewalResponseForm.payIncreasedRent && Number(renewalResponseForm.increasedRentAmount) > 0) provisionsSummary.push(`Rent Payment: ${formatMoney(Number(renewalResponseForm.increasedRentAmount))}`);
    if (renewalResponseForm.paySecurityDeposit && depositTopUp > 0) provisionsSummary.push(`Deposit Top-Up: ${formatMoney(depositTopUp)}`);

    recordAudit({
      stage: "Lease Renewal Process",
      owner: "Leasing Department",
      input: `${oldLease.tenantName} (${oldLease.unit}), renewed period ${newStartDate} to ${newEndDate}, Agreed Rent: QR ${agreedRent.toLocaleString()}${expiredDocs.length > 0 ? " | Expired docs flagged: " + expiredDocs.join(", ") : ""}`,
      approval: "Renewal confirmation",
      status: "renewal_confirmed",
      output: `Renewal completed. Provisions executed: ${provisionsSummary.join(", ") || "Decision recorded"}. Notes: ${renewalResponseForm.notes || "None"}`,
    });

    toast.success(`Lease renewed for ${oldLease.tenantName}! ${provisionsSummary.join(" | ")}`);
    if (renewalResponseForm.createNewLease) {
      // Navigate to signatures tab after renewal
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "signatures");
      window.history.pushState({}, "", url.toString());
    }
  }

  function approveSettlement(settlement: Settlement) {
    const refundable = settlement.depositReceived - settlement.outstandingRent - settlement.damages - settlement.utilityCharges - settlement.otherDeductions;
    setSettlements((items) => items.map((item) => (item.id === settlement.id ? { ...item, approval: "paid" } : item)));
    setVouchers((items) => [
      { id: `v${items.length + 1}`, leaseId: settlement.leaseId, name: "Tenant Settlement Voucher", receiptNo: `TS-${settlement.id}`, method: "Settlement", period: "Final checkout", debit: "Security Deposit Liability", credit: "Tenant Refund Payable", amount: refundable, status: "posted" },
      { id: `v${items.length + 2}`, leaseId: settlement.leaseId, name: "Payment Voucher", receiptNo: `PV-${settlement.id}`, method: "Bank Transfer", period: "Refund", debit: "Tenant Refund Payable", credit: "Bank Account", amount: refundable, status: "posted" },
      ...items,
    ]);
    const lease = leases.find((item) => item.id === settlement.leaseId);
    if (lease) {
      setLeases((items) => items.map((item) => (item.id === lease.id ? { ...item, status: "closed" } : item)));
      if (!leases.some((l) => l.id !== lease.id && l.unit === lease.unit && l.status !== "closed")) {
        setUnits((items) => items.map((item) => (item.unit === lease.unit ? { ...item, status: (settlement.unitDisposition || "Vacant - Under Maintenance") as Unit["status"] } : item)));
      }
    }
    recordAudit({
      stage: "Security Deposit Settlement & Lease Closure",
      owner: "Finance Department",
      input: `Deposit ${formatMoney(settlement.depositReceived)}, refund ${formatMoney(refundable)}`,
      approval: "Settlement approval",
      status: "closed",
      output: `Refund processed, lease closed, unit updated to ${settlement.unitDisposition || "Vacant - Available"}, and history retained`,
    });

    // ── Persist checkout to DB so occupancy survives page refresh ──────
    if (lease) {
      const dbUnitStatus = (settlement.unitDisposition || "Available").toLowerCase().includes("maintenance")
        ? "Vacant - Under Maintenance"
        : "Available";

      // 1. Update the unit in Db: clear tenant, contract, and rent fields
      const matchedUnit = units.find((u) => u.unit === lease.unit);
      if (matchedUnit?.id) {
        db
          .from("units")
          .update({
            status: dbUnitStatus,
            lease_status: "VACANT",
            current_tenant: null,
            contract_no: null,
            contract_start_date: null,
            contract_end_date: null,
            current_rent: null,
            updated_at: new Date().toISOString(),
          } as any)
          .eq("id", matchedUnit.id)
          .then(({ error }: { error: any }) => {
            if (error) {
              console.error("[Checkout] Failed to vacate unit in Db:", error.message);
              toast.error("Could not update unit occupancy in the database — please refresh to verify.");
            } else {
              window.dispatchEvent(new Event("pms_data_updated"));
            }
          });
      }

      // 2. Update the lease status to CLOSED in Db
      // reservationId holds the raw DB UUID for real DB leases
      const leaseDbId =
        lease.reservationId && !String(lease.reservationId).startsWith("res-")
          ? lease.reservationId
          : !String(lease.id).startsWith("L-") && !String(lease.id).startsWith("res-")
          ? lease.id
          : null;

      if (leaseDbId) {
        db
          .from("leases")
          .update({ lease_status: "CLOSED", updated_at: new Date().toISOString() } as any)
          .eq("id", leaseDbId)
          .then(({ error }: { error: any }) => {
            if (error) console.error("[Checkout] Failed to close lease in Db:", error.message);
          });
      }
    }
  }

  function issueKeyNotice(lease: Lease) {
    const blocked = !(lease.status === "fully_signed" && lease.collectionCompleted);
    const notice: KeyNotice = {
      id: `kn${keyNotices.length + 1}`,
      leaseId: lease.id,
      recipient: keyNotifyForm.recipients.join(", "),
      handoverAt: keyNotifyForm.handoverAt,
      status: blocked ? "blocked" : "sent",
      note: keyNotifyForm.note || (blocked ? "Lease must be fully signed and collection completed" : "Key issue approved"),
    };
    setKeyNotices((items) => [notice, ...items]);
    if (!blocked) advanceLease(lease, "active");
    recordAudit({
      stage: "Key Issue Notification",
      owner: "Leasing Department",
      input: `${lease.tenantName}, ${lease.unit}`,
      approval: blocked ? "Blocked by lease gate" : "Fully signed and collected",
      status: notice.status,
      output: blocked ? notice.note : "Tenant, property manager, security and facility team notified",
    });
    setKeyNotifyOpen(false);
  }

  const handoverTabOrder = ["details", "condition", "assets", "checklist", "acknowledgement"];

  function getNextHandoverTab(current: typeof handoverTabOrder[number]) {
    const index = handoverTabOrder.indexOf(current);
    return index >= 0 && index < handoverTabOrder.length - 1 ? handoverTabOrder[index + 1] : current;
  }

  function completeDetailedHandoverAction(lease: Lease) {
    const newHandover: KeyHandover = {
      id: `kh${Date.now()}`,
      leaseId: lease.id,
      handoverAt: `${handoverForm.handoverAt} ${handoverForm.handoverTime}`,
      keys: Number(handoverForm.keys) || 2,
      keyType: handoverForm.keyType || "Metal door keys",
      accessCards: Number(handoverForm.accessCards) || 2,
      parkingRemotes: Number(handoverForm.parkingRemotes) || 1,
      parkingDeviceDetails: handoverForm.parkingDeviceDetails || "None",
      electricityMeterReading: handoverForm.electricityMeterReading,
      waterMeterReading: handoverForm.waterMeterReading,
      meterInfo: `Elec: ${handoverForm.electricityMeterReading || "-"}, Water: ${handoverForm.waterMeterReading || "-"}`,
      unitCondition: handoverForm.unitCondition,
      cleanliness: handoverForm.cleanliness,
      acWorking: handoverForm.acWorking,
      plumbingOk: handoverForm.plumbingOk,
      electricalOk: handoverForm.electricalOk,
      doorsWindowsOk: handoverForm.doorsWindowsOk,
      idVerified: handoverForm.idVerified,
      photosTaken: Number(handoverForm.photosTaken) || 6,
      acknowledged: true,
      issuedBy: handoverForm.issuedBy,
      collectorName: handoverForm.collectorName || lease.tenantName,
      collectorIdNumber: handoverForm.collectorIdNumber,
      tenantAcknowledgement: handoverForm.tenantAcknowledgement || "Tenant acknowledged receipt",
      note: [
        handoverForm.note,
        handoverForm.assetChecklist ? `Asset Checklist: ${handoverForm.assetChecklist}` : "",
        handoverForm.checklistDocument ? `Checklist Doc: ${handoverForm.checklistDocument}` : "",
        handoverForm.handoverPhotos ? `Photos: ${handoverForm.handoverPhotos}` : "",
        `Finance Confirmed: ${handoverForm.financeConfirmed ? "Yes" : "No"}`,
        `PM Confirmed: ${handoverForm.propertyManagerConfirmed ? "Yes" : "No"}`,
        `Tenant Confirmed: ${handoverForm.tenantConfirmed ? "Yes" : "No"}`,
      ].filter(Boolean).join(" | "),
    };
    setHandovers((items) => [newHandover, ...items]);
    recordAudit({
      stage: "Key Handover",
      owner: "Property Manager",
      input: `${lease.unit} · ${handoverForm.keys}× ${handoverForm.keyType} · ${handoverForm.accessCards}× cards · ${handoverForm.parkingRemotes}× parking devices`,
      approval: `ID verified: ${handoverForm.idVerified ? "Yes" : "No"} · Tenant acknowledgement captured`,
      status: "acknowledged",
      output: handoverForm.note || `Handover recorded for ${handoverForm.collectorName || lease.tenantName} — Elec: ${handoverForm.electricityMeterReading || "-"}, Water: ${handoverForm.waterMeterReading || "-"}`,
    });
    setHandoverOpen(false);
  }

  function completeCheckIn(lease: Lease) {
    setInspections((items) => [
      {
        id: `ci${items.length + 1}`,
        leaseId: lease.id,
        type: "check_in",
        condition: checkInForm.condition,
        electricityMeter: checkInForm.electricityMeter || "182167",
        waterMeter: checkInForm.waterMeter || "149089",
        damages: checkInForm.damages || "None recorded",
        acknowledged: true,
        photos: Number(checkInForm.photos) || 8,
      },
      ...items,
    ]);
    setUnits((items) => items.map((item) => (item.unit === lease.unit ? { ...item, status: "Occupied" } : item)));
    recordAudit({
      stage: "Check-In Process",
      owner: "Property Manager",
      input: "Unit condition, meter readings, photos",
      approval: "Tenant acknowledgement",
      status: "completed",
      output: checkInForm.note || "Check-in report completed and unit marked occupied",
    });
    setHandoverOpen(false);
  }

  function completeHandoverAndCheckIn(lease: Lease) {
    completeDetailedHandoverAction(lease);
    completeDetailedCheckIn(lease);
  }

  function issueDetailedKeyNotice(lease: Lease) {
    const blocked = !(lease.status === "fully_signed" && lease.collectionCompleted);
    const notice: KeyNotice = {
      id: `kn${keyNotices.length + 1}`,
      leaseId: lease.id,
      recipient: keyNotifyForm.recipients.join(", "),
      handoverAt: keyNotifyForm.handoverAt,
      handoverTime: keyNotifyForm.handoverTime,
      status: blocked ? "blocked" : "sent",
      note: keyNotifyForm.note || (blocked ? "Lease must be fully signed and collection completed" : "Key issue approved"),
      authorizedCollector: keyNotifyForm.authorizedCollector || lease.tenantName,
      keysSummary: keyNotifyForm.keysSummary,
      staffContact: keyNotifyForm.staffContact,
      outstandingRequirements: keyNotifyForm.outstandingRequirements || "None",
    };
    setKeyNotices((items) => [notice, ...items]);
    recordAudit({
      stage: "Key Issue Notification",
      owner: "Leasing Department",
      input: `${lease.tenantName}, ${lease.property}, ${lease.unit}, start ${lease.startDate}, handover ${keyNotifyForm.handoverAt} ${keyNotifyForm.handoverTime}`,
      approval: blocked ? "Blocked by lease gate" : "Fully signed and collected",
      status: notice.status,
      output: blocked ? notice.note : `Tenant, PM, staff and support teams notified; collector ${notice.authorizedCollector}; outstanding: ${notice.outstandingRequirements}`,
    });
    setKeyNotifyOpen(false);
  }

  // (unified into completeDetailedHandoverAction above)

  function completeDetailedCheckIn(lease: Lease) {
    setInspections((items) => [
      {
        id: `ci${items.length + 1}`,
        leaseId: lease.id,
        type: "check_in",
        condition: checkInForm.condition,
        furnitureCondition: checkInForm.furnitureCondition,
        fixturesCondition: checkInForm.fixturesCondition,
        wallFloorCeilingCondition: checkInForm.wallFloorCeilingCondition,
        acCondition: checkInForm.acCondition,
        electricityMeter: checkInForm.electricityMeter || "182167",
        waterMeter: checkInForm.waterMeter || "149089",
        damages: checkInForm.damages || "None recorded",
        pendingMaintenance: checkInForm.pendingMaintenance || "None",
        acknowledged: true,
        photos: Number(checkInForm.photos) || 8,
      },
      ...items,
    ]);
    advanceLease(lease, "active");
    setUnits((items) => items.map((item) => (item.unit === lease.unit ? { ...item, status: "Occupied" } : item)));
    recordAudit({
      stage: "Check-In Process",
      owner: "Property Manager",
      input: "Unit condition, fixtures, utilities, photos, damage log and maintenance follow-up",
      approval: "Tenant acknowledgement",
      status: "completed",
      output: checkInForm.note || "Check-in report completed, maintenance logged where needed, and unit marked occupied",
    });
    setHandoverOpen(false);
  }

  function startCheckout(lease: Lease) {
    setLeases((items) => items.map((item) => (item.id === lease.id ? { ...item, status: "checkout" } : item)));
    setCheckouts((items) => [
      {
        id: `co${items.length + 1}`,
        leaseId: lease.id,
        noticeDate: startCheckoutForm.noticeDate || today.toISOString().split("T")[0],
        moveOutDate: startCheckoutForm.moveOutDate || lease.endDate,
        inspectionDate: startCheckoutForm.inspectionDate || addDays(new Date(lease.endDate), -3),
        comparisonSummary: "Pending final comparison with original check-in report",
        nonRenewalNotice: startCheckoutForm.notes || "Tenant non-renewal notice received",
        outstandingCharges: startCheckoutForm.outstandingCharges,
        utilityClearanceRequirements: startCheckoutForm.utilityClearanceRequirements,
        keyReturnRequirements: startCheckoutForm.keyReturnRequirements,
        financeClearance: false,
        utilityClearance: false,
        keysReturned: false,
        status: "planned",
      },
      ...items,
    ]);
    recordAudit({
      stage: "Non-Renewal & Check-Out",
      owner: "Leasing Department",
      input: `${lease.tenantName}, notice ${startCheckoutForm.noticeDate}, move-out ${startCheckoutForm.moveOutDate}, inspection ${startCheckoutForm.inspectionDate}`,
      approval: "Tenant non-renewal notice",
      status: "planned",
      output: startCheckoutForm.notes || "Checkout case opened with finance, utility and key-return requirements",
    });
    setStartCheckoutOpen(false);
  }

  function completeCheckout(checkout: CheckoutCase) {
    const lease = leases.find((item) => item.id === checkout.leaseId);
    if (!lease) return;
    setCheckouts((items) =>
      items.map((item) =>
        item.id === checkout.id
          ? {
            ...item,
            financeClearance: completeCheckoutForm.financeClearance,
            utilityClearance: completeCheckoutForm.utilityClearance,
            keysReturned: completeCheckoutForm.keysReturned,
            status: "ready_for_settlement",
            comparisonSummary: "Normal wear separated from tenant-caused damages",
            outstandingCharges: completeCheckoutForm.outstandingRent,
          }
          : item,
      ),
    );
    setInspections((items) => [
      {
        id: `coi${items.length + 1}`,
        leaseId: lease.id,
        type: "check_out",
        condition: `${completeCheckoutForm.condition} | Handover: ${completeCheckoutForm.handoverConditionSummary || "Not recorded"} | Final: ${completeCheckoutForm.finalConditionSummary || "Not recorded"}`,
        electricityMeter: completeCheckoutForm.electricityMeter || "182207",
        waterMeter: completeCheckoutForm.waterMeter || "149129",
        damages: completeCheckoutForm.damages || "None",
        pendingMaintenance: `Missing items: ${completeCheckoutForm.missingItems || "None"}; checkout photos: ${completeCheckoutForm.checkoutPhotos || "None"}; report: ${completeCheckoutForm.checkoutReportFile || "Pending"}`,
        acknowledged: true,
        photos: Number(completeCheckoutForm.photos) || 12,
      },
      ...items,
    ]);
    setSettlements((items) => [
      {
        id: `s${items.length + 1}`,
        leaseId: lease.id,
        depositReceived: lease.securityDeposit,
        outstandingRent: Number(completeCheckoutForm.outstandingRent) || 0,
        damages: Number(completeCheckoutForm.damagesAmount) || 0,
        utilityCharges: 0,
        otherDeductions: (Number(completeCheckoutForm.cleaningCharges) || 0) + (Number(completeCheckoutForm.restorationCharges) || 0),
        refundableBalance: lease.securityDeposit - ((Number(completeCheckoutForm.outstandingRent) || 0) + (Number(completeCheckoutForm.damagesAmount) || 0) + (Number(completeCheckoutForm.cleaningCharges) || 0) + (Number(completeCheckoutForm.restorationCharges) || 0)),
        unitDisposition: completeCheckoutForm.unitDisposition,
        approval: "pending_approval",
      },
      ...items,
    ]);
    // Release the vacated unit for a new lease now. The deposit settlement stays open
    // under the old lease/tenant, so the refund liability is never mixed with the next tenant.
    const releasedStatus = (String(completeCheckoutForm.unitDisposition || "Available").toLowerCase().includes("maintenance")
      ? "Vacant - Under Maintenance"
      : "Available") as Unit["status"];
    setUnits((items) => items.map((item) => (item.unit === lease.unit && String((item as any).property || "").trim().toLowerCase() === String(lease.property || "").trim().toLowerCase() ? { ...item, status: releasedStatus } : item)));
    setRealUnits((items) => items.map((item) => (item.unit === lease.unit ? { ...item, status: releasedStatus } : item)));
    // Exactly this lease's unit ("Flat02" exists in every property).
    void updateUnitForLease({
      status: releasedStatus,
      lease_status: "VACANT",
      current_tenant: null,
      contract_no: null,
      contract_start_date: null,
      contract_end_date: null,
      current_rent: null,
      updated_at: new Date().toISOString(),
    }, { unitId: (lease as any).unitId, unitName: lease.unit, propertyId: (lease as any).propertyId, propertyName: lease.property })
      .then((ok) => {
        if (!ok) toast.error(`Unit ${lease.unit} could not be released in the database. Update it from Units.`);
        else window.dispatchEvent(new Event("pms_data_updated"));
      });
    const leaseDbId =
      lease.reservationId && !String(lease.reservationId).startsWith("res-")
        ? lease.reservationId
        : !String(lease.id).startsWith("L-") && !String(lease.id).startsWith("res-")
        ? lease.id
        : null;
    if (leaseDbId) {
      db
        .from("leases")
        .update({ lease_status: "CHECKOUT", updated_at: new Date().toISOString() } as any)
        .eq("id", leaseDbId)
        .then(({ error }: { error: any }) => {
          if (error) {
            console.error("[Checkout] Failed to mark lease as checked out in Db:", error.message);
            toast.error("The unit was released, but the lease status could not be updated. Please refresh and verify.");
          } else {
            window.dispatchEvent(new Event("pms_data_updated"));
          }
        });
    }
    toast.success(`Unit ${lease.unit} is now available for a new lease. Deposit settlement remains open.`);

    recordAudit({
      stage: "Check-Out Inspection",
      owner: "Property Manager",
      input: "Condition, meters, keys, utilities, damages, missing items, cleaning/restoration review",
      approval: "Tenant acknowledgement",
      status: "ready_for_settlement",
      output: "Settlement draft created with damages, cleaning/restoration and unit-disposition recommendation",
    });
    setCompleteCheckoutOpen(false);
  }

  function handlePdcRowChange(idx: number, field: "chequeNo" | "bank" | "amount" | "maturityDate" | "tenureStart" | "tenureEnd" | "file", value: string) {
    setPdcRows((prev) => {
      const newRows = [...prev];
      const oldValue = newRows[idx][field];
      newRows[idx] = { ...newRows[idx], [field]: value };
      
      if (idx === 0 && oldValue !== value) {
        const lease = leases.find(l => l.id === pdcLeaseId);
        const count = lease ? lease.pdcCount : 12;
        
        for (let i = 1; i < count; i++) {
          if (field === "amount" && !prev[i].amount) {
            newRows[i].amount = value;
          }
          if (field === "bank" && !prev[i].bank) {
            newRows[i].bank = value;
          }
          if (field === "maturityDate" && value && (!prev[i].maturityDate || prev[i].maturityDate === today.toISOString().split("T")[0])) {
            const date = new Date(value);
            date.setMonth(date.getMonth() + i);
            newRows[i].maturityDate = date.toISOString().split("T")[0];
          }
          if (field === "tenureStart" && value && !prev[i].tenureStart) {
            const date = new Date(value);
            date.setMonth(date.getMonth() + i);
            newRows[i].tenureStart = date.toISOString().split("T")[0];
          }
          if (field === "tenureEnd" && value && !prev[i].tenureEnd) {
            const date = new Date(value);
            date.setMonth(date.getMonth() + i);
            newRows[i].tenureEnd = date.toISOString().split("T")[0];
          }
        }
      }
      return newRows;
    });
  }

  function addManualPdc() {
    const validRows = pdcRows.filter((row) => row.chequeNo || row.bank || row.amount || row.file);
    if (!pdcLeaseId) {
      alert("Please select a lease before adding PDC details.");
      return;
    }
    if (validRows.length === 0) {
      alert("Please enter at least one PDC line before saving.");
      return;
    }

    const invalidRow = validRows.find(
      (row) => !row.chequeNo || !row.bank || !row.amount || !row.maturityDate || !row.file,
    );
    if (invalidRow) {
      alert("Please fill all required fields for every PDC row you have started.");
      return;
    }

    const newPdcs: Pdc[] = validRows.map((row, index) => ({
      id: `p${pdcs.length + index + 1}`,
      leaseId: pdcLeaseId,
      chequeNo: row.chequeNo,
      bank: row.bank,
      date: row.maturityDate,
      amount: Number(row.amount) || 0,
      status: "received",
      file: row.file,
    }));

    setPdcs((items) => [...newPdcs, ...items]);
    recordAudit({
      stage: "PDC Bulk Added",
      owner: "Finance",
      input: `${newPdcs.length} PDC cheque(s) recorded for lease ${pdcLeaseId}`,
      approval: "Manual bulk entry",
      status: "received",
      output: `${newPdcs.length} PDCs recorded into the system for lease ${pdcLeaseId}`,
    });
    setPdcRows(Array.from({ length: 12 }, () => ({ chequeNo: "", bank: "", amount: "", maturityDate: today.toISOString().split("T")[0], tenureStart: "", tenureEnd: "", file: "" })));
    setPdcLeaseId("");
    setAddPdcOpen(false);
  }

  return (
    <div className="space-y-6">

      {/* ── CREATE LEASE DIALOG ───────────────────────────────────── */}

      <Dialog open={createReservationOpen} onOpenChange={setCreateReservationOpen}>
        <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Reservation</DialogTitle>
            <DialogDescription>Select a property and unit to reserve. Optionally collect a token amount.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            {/* Unit Selection */}
            <Field label="Property">
              <SearchableSelect
                value={reservationForm.property}
                onValueChange={(property) => setReservationForm((form) => ({ ...form, property, unit: "" }))}
                placeholder="Select Property"
                emptyText="No property found."
                options={Array.from(new Set((realUnits.length > 0 ? realUnits : units).map(u => u.property))).map(prop => ({ label: prop, value: prop }))}
              />
            </Field>
            <Field label="Unit">
              <SearchableSelect
                value={reservationForm.unit}
                onValueChange={(unit) => setReservationForm((form) => ({ ...form, unit }))}
                disabled={!reservationForm.property}
                placeholder="Select Unit"
                emptyText="No available unit found for this property."
                options={(realUnits.length > 0 ? realUnits : units)
                  .filter(u => {
                    if (u.property !== reservationForm.property) return false;
                    if (u.status && u.status.toLowerCase() !== "available") return false;
                    const isReserved = reservations.some(
                      r => r.property === u.property && r.unit === u.unit && (r.status === "reserved" || r.status === "converted")
                    );
                    if (isReserved) return false;
                    const requestedStart = reservationForm.startDate || today.toISOString().slice(0, 10);
                    const isLeased = leases.some(
                      l => l.property === u.property &&
                        l.unit === u.unit &&
                        leaseOverlapsDateRange(l, requestedStart, reservationForm.proposedEndDate || undefined)
                    );
                    if (isLeased) return false;
                    return true;
                  })
                  .map((unit) => ({ label: `${unit.unit} - Available`, value: unit.unit }))}
              />
            </Field>
            <Field label="Prospective Tenant">
              <SearchableSelect
                value={reservationForm.tenantName}
                onValueChange={(tenantName) => setReservationForm((form) => ({ ...form, tenantName }))}
                placeholder="Select Customer"
                emptyText="No customer found."
                options={customers.map((c) => ({ label: c.name, value: c.name }))}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Expected Lease Start"><Input type="date" value={reservationForm.startDate} onChange={(e) => setReservationForm((f) => ({ ...f, startDate: e.target.value }))} /></Field>
              <Field label="Proposed End Date"><Input type="date" value={reservationForm.proposedEndDate} onChange={(e) => setReservationForm((f) => ({ ...f, proposedEndDate: e.target.value }))} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Validity (days)"><Input type="number" value={reservationForm.validityDays} onChange={(e) => setReservationForm((f) => ({ ...f, validityDays: e.target.value }))} /></Field>
              <Field label="Proposed Rent (QR)"><Input type="number" value={reservationForm.rent} onChange={(e) => setReservationForm((f) => ({ ...f, rent: e.target.value }))} /></Field>
            </div>
            <Field label="Remarks"><Textarea value={reservationForm.remarks} onChange={(e) => setReservationForm((f) => ({ ...f, remarks: e.target.value }))} /></Field>

            {/* Token Payment Section */}
            <Separator />
            <div className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Wallet className="h-4 w-4 text-primary" />
              Token Amount Collection (Optional)
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Collection Date">
                <Input type="date" value={reservationForm.collectionDate} onChange={(e) => setReservationForm((f) => ({ ...f, collectionDate: e.target.value }))} />
              </Field>
              <Field label="Token Amount (QR)">
                <Input type="number" placeholder="0" value={reservationForm.tokenAmount} onChange={(e) => setReservationForm((f) => ({ ...f, tokenAmount: e.target.value }))} />
              </Field>
            </div>
            <Field label="Payment Method">
              <Select value={reservationForm.paymentMethod} onValueChange={(v: typeof reservationForm.paymentMethod) => setReservationForm((f) => ({ ...f, paymentMethod: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="PDC">PDC (Post-Dated Cheque)</SelectItem>
                  <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {reservationForm.paymentMethod === "PDC" && (
              <div className="grid grid-cols-2 gap-3 bg-muted/30 rounded-lg p-3">
                <Field label="Cheque No.">
                  <Input placeholder="e.g. CHQ-100123" value={reservationForm.chequeNo} onChange={(e) => setReservationForm((f) => ({ ...f, chequeNo: e.target.value }))} />
                </Field>
                <Field label="Bank">
                  <Input placeholder="e.g. QNB" value={reservationForm.chequeBank} onChange={(e) => setReservationForm((f) => ({ ...f, chequeBank: e.target.value }))} />
                </Field>
                <Field label="Cheque Date">
                  <Input type="date" value={reservationForm.chequeDate} onChange={(e) => setReservationForm((f) => ({ ...f, chequeDate: e.target.value }))} />
                </Field>
                <Field label="Received By">
                  <Input placeholder="Staff name" value={reservationForm.cashierName} onChange={(e) => setReservationForm((f) => ({ ...f, cashierName: e.target.value }))} />
                </Field>
              </div>
            )}
            {reservationForm.paymentMethod === "Bank Transfer" && (
              <div className="grid grid-cols-2 gap-3 bg-muted/30 rounded-lg p-3">
                <Field label="Transfer / Ref. No.">
                  <Input placeholder="e.g. TRF-20261001" value={reservationForm.bankTransferRef} onChange={(e) => setReservationForm((f) => ({ ...f, bankTransferRef: e.target.value }))} />
                </Field>
                <Field label="Bank Name">
                  <Input placeholder="e.g. QNB" value={reservationForm.bankName} onChange={(e) => setReservationForm((f) => ({ ...f, bankName: e.target.value }))} />
                </Field>
                <Field label="Received By">
                  <Input placeholder="Staff name" value={reservationForm.cashierName} onChange={(e) => setReservationForm((f) => ({ ...f, cashierName: e.target.value }))} />
                </Field>
              </div>
            )}
            {reservationForm.paymentMethod === "Cash" && (
              <div className="bg-muted/30 rounded-lg p-3">
                <Field label="Received By">
                  <Input placeholder="Staff name" value={reservationForm.cashierName} onChange={(e) => setReservationForm((f) => ({ ...f, cashierName: e.target.value }))} />
                </Field>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateReservationOpen(false)}>Cancel</Button>
            <Button onClick={async () => {
              await withBusy("reserve", createReservation);
              setCreateReservationOpen(false);
            }}>
              {busyAction === "reserve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}
              Reserve Unit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Token Receipt Download Modal */}
      <Dialog open={tokenReceiptOpen} onOpenChange={(open) => { if (!open && tokenReceiptUrl) { URL.revokeObjectURL(tokenReceiptUrl); setTokenReceiptUrl(null); } setTokenReceiptOpen(open); }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Receipt className="h-5 w-5 text-green-600" /> Token Receipt Ready</DialogTitle>
            <DialogDescription>The reservation token receipt has been generated. Download and hand over to the customer.</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-3">
            <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              <p className="font-semibold">Reservation {tokenReceiptReservationId.toUpperCase()} — Token collected</p>
              <p className="mt-1 text-xs">Print this receipt and obtain the customer's signature. Upload the signed copy once received.</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setTokenReceiptOpen(false)}>Close</Button>
            {tokenReceiptUrl && (
              <a href={tokenReceiptUrl} download={`Token-Receipt-${tokenReceiptReservationId}.pdf`}>
                <Button className="gap-2">
                  <Download className="h-4 w-4" />
                  Download Receipt
                </Button>
              </a>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createCustomerOpen} onOpenChange={setCreateCustomerOpen}>
        <DialogContent className="sm:max-w-[425px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Customer</DialogTitle>
            <DialogDescription>Create a new customer profile.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4 max-h-[60vh] overflow-y-auto">
            <Field label="Name"><Input value={customerForm.name} onChange={(event) => setCustomerForm((form) => ({ ...form, name: event.target.value }))} /></Field>
            <Field label="Type">
              <Select value={customerForm.type} onValueChange={(type: Customer["type"]) => setCustomerForm((form) => ({ ...form, type }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="individual">Individual</SelectItem><SelectItem value="company">Company</SelectItem></SelectContent>
              </Select>
            </Field>
            {customerForm.type === "individual" ? (
              <>
                <Field label="Qatar ID"><Input value={customerForm.qatarId} onChange={(event) => setCustomerForm((form) => ({ ...form, qatarId: event.target.value }))} /></Field>
                <Field label="Passport"><Input value={customerForm.passport} onChange={(event) => setCustomerForm((form) => ({ ...form, passport: event.target.value }))} /></Field>
                <Field label="Nationality"><Input value={customerForm.nationality} onChange={(event) => setCustomerForm((form) => ({ ...form, nationality: event.target.value }))} /></Field>
                <Field label="Emergency Contact"><Input value={customerForm.emergencyContact} onChange={(event) => setCustomerForm((form) => ({ ...form, emergencyContact: event.target.value }))} /></Field>
                <Field label="Employer / Profession"><Input value={customerForm.employerInfo} onChange={(event) => setCustomerForm((form) => ({ ...form, employerInfo: event.target.value }))} /></Field>
              </>
            ) : (
              <>
                <Field label="Commercial Registration"><Input value={customerForm.crNumber} onChange={(event) => setCustomerForm((form) => ({ ...form, crNumber: event.target.value }))} /></Field>
                <Field label="Authorized Signatory"><Input value={customerForm.authorizedSignatory} onChange={(event) => setCustomerForm((form) => ({ ...form, authorizedSignatory: event.target.value }))} /></Field>
                <Field label="Emergency Contact"><Input value={customerForm.emergencyContact} onChange={(event) => setCustomerForm((form) => ({ ...form, emergencyContact: event.target.value }))} /></Field>
                <Field label="Company / Operational Contact"><Input value={customerForm.employerInfo} onChange={(event) => setCustomerForm((form) => ({ ...form, employerInfo: event.target.value }))} /></Field>
              </>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mobile"><Input value={customerForm.mobile} onChange={(event) => setCustomerForm((form) => ({ ...form, mobile: event.target.value }))} /></Field>
              <Field label="Email"><Input value={customerForm.email} onChange={(event) => setCustomerForm((form) => ({ ...form, email: event.target.value }))} /></Field>
            </div>
            <Field label="Permanent Address"><Textarea value={customerForm.permanentAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, permanentAddress: event.target.value }))} /></Field>
            <Field label="Local Address"><Textarea value={customerForm.localAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, localAddress: event.target.value }))} /></Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateCustomerOpen(false)}>Cancel</Button>
            <Button onClick={async () => {
              await withBusy("customer", createCustomer);
              setCreateCustomerOpen(false);
            }}>
              {busyAction === "customer" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
              Save Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── VIEW CUSTOMER DIALOG ──────────────────────────────────── */}
      <Dialog open={viewCustomerOpen} onOpenChange={setViewCustomerOpen}>
        <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" /> Customer Profile
            </DialogTitle>
            <DialogDescription>Full registered details for {viewCustomerData?.name}</DialogDescription>
          </DialogHeader>
          {viewCustomerData && (
            <div className="space-y-4 py-3 text-sm">
              <div className="grid grid-cols-2 gap-3 bg-muted/20 p-3 rounded-lg border">
                <div>
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">Name</div>
                  <div className="font-bold text-foreground">{viewCustomerData.name}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">Type</div>
                  <div className="font-medium capitalize">{viewCustomerData.type}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">Primary ID</div>
                  <div className="font-mono font-medium">{viewCustomerData.qatarId || viewCustomerData.passport || viewCustomerData.crNumber || "—"}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-muted-foreground">Status</div>
                  <div><StatusBadge value={viewCustomerData.status} /></div>
                </div>
              </div>
              <div className="space-y-2 border rounded-lg p-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase">Contact Information</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><strong>Mobile:</strong> {viewCustomerData.mobile || "—"}</div>
                  <div><strong>Email:</strong> {viewCustomerData.email || "—"}</div>
                  <div><strong>Nationality:</strong> {viewCustomerData.nationality || "—"}</div>
                  <div><strong>Emergency:</strong> {viewCustomerData.emergencyContact || "—"}</div>
                </div>
                {viewCustomerData.employerInfo && (
                  <div className="text-xs pt-1"><strong>Employer / Info:</strong> {viewCustomerData.employerInfo}</div>
                )}
                {viewCustomerData.permanentAddress && (
                  <div className="text-xs pt-1"><strong>Permanent Address:</strong> {viewCustomerData.permanentAddress}</div>
                )}
                {viewCustomerData.localAddress && (
                  <div className="text-xs pt-1"><strong>Local Address:</strong> {viewCustomerData.localAddress}</div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewCustomerOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EDIT CUSTOMER DIALOG ──────────────────────────────────── */}
      <Dialog open={editCustomerOpen} onOpenChange={setEditCustomerOpen}>
        <DialogContent className="sm:max-w-[480px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Customer</DialogTitle>
            <DialogDescription>Update customer profile details for {editCustomerData?.name}.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4 max-h-[60vh] overflow-y-auto">
            <Field label="Name"><Input value={customerForm.name} onChange={(event) => setCustomerForm((form) => ({ ...form, name: event.target.value }))} /></Field>
            <Field label="Type">
              <Select value={customerForm.type} onValueChange={(type: Customer["type"]) => setCustomerForm((form) => ({ ...form, type }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="individual">Individual</SelectItem><SelectItem value="company">Company</SelectItem></SelectContent>
              </Select>
            </Field>
            {customerForm.type === "individual" ? (
              <>
                <Field label="Qatar ID"><Input value={customerForm.qatarId} onChange={(event) => setCustomerForm((form) => ({ ...form, qatarId: event.target.value }))} /></Field>
                <Field label="Passport"><Input value={customerForm.passport} onChange={(event) => setCustomerForm((form) => ({ ...form, passport: event.target.value }))} /></Field>
                <Field label="Nationality"><Input value={customerForm.nationality} onChange={(event) => setCustomerForm((form) => ({ ...form, nationality: event.target.value }))} /></Field>
                <Field label="Emergency Contact"><Input value={customerForm.emergencyContact} onChange={(event) => setCustomerForm((form) => ({ ...form, emergencyContact: event.target.value }))} /></Field>
                <Field label="Employer / Profession"><Input value={customerForm.employerInfo} onChange={(event) => setCustomerForm((form) => ({ ...form, employerInfo: event.target.value }))} /></Field>
              </>
            ) : (
              <>
                <Field label="Commercial Registration"><Input value={customerForm.crNumber} onChange={(event) => setCustomerForm((form) => ({ ...form, crNumber: event.target.value }))} /></Field>
                <Field label="Authorized Signatory"><Input value={customerForm.authorizedSignatory} onChange={(event) => setCustomerForm((form) => ({ ...form, authorizedSignatory: event.target.value }))} /></Field>
                <Field label="Emergency Contact"><Input value={customerForm.emergencyContact} onChange={(event) => setCustomerForm((form) => ({ ...form, emergencyContact: event.target.value }))} /></Field>
                <Field label="Company / Operational Contact"><Input value={customerForm.employerInfo} onChange={(event) => setCustomerForm((form) => ({ ...form, employerInfo: event.target.value }))} /></Field>
              </>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mobile"><Input value={customerForm.mobile} onChange={(event) => setCustomerForm((form) => ({ ...form, mobile: event.target.value }))} /></Field>
              <Field label="Email"><Input value={customerForm.email} onChange={(event) => setCustomerForm((form) => ({ ...form, email: event.target.value }))} /></Field>
            </div>
            <Field label="Permanent Address"><Textarea value={customerForm.permanentAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, permanentAddress: event.target.value }))} /></Field>
            <Field label="Local Address"><Textarea value={customerForm.localAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, localAddress: event.target.value }))} /></Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditCustomerOpen(false)}>Cancel</Button>
            <Button onClick={() => {
              if (editCustomerData) {
                setCustomers(prev => prev.map(c => c.id === editCustomerData.id ? { ...c, ...customerForm } : c));
                toast.success("Customer profile updated successfully.");
                setEditCustomerOpen(false);
              }
            }}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={createLeaseOpen} onOpenChange={setCreateLeaseOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSignature className="h-5 w-5 text-primary" /> Create Lease Agreement
            </DialogTitle>
            <DialogDescription>
              {selectedReservationForLease && (
                <span>Reservation: <strong>{selectedReservationForLease.unit}</strong> · Tenant: <strong>{selectedReservationForLease.tenantName}</strong></span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Lease Period */}
            <section>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 border-b pb-1">Lease Period</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Lease Start Date *">
                  <Input type="date" value={createLeaseForm.startDate} onChange={e => setCreateLeaseForm(f => ({ ...f, startDate: e.target.value }))} />
                </Field>
                <Field label="Lease End Date *">
                  <Input type="date" value={createLeaseForm.endDate} onChange={e => setCreateLeaseForm(f => ({ ...f, endDate: e.target.value }))} />
                </Field>
              </div>
            </section>

            {/* Financial Terms */}
            <section>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 border-b pb-1">Financial Terms</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Monthly Rent (QR) *">
                  <Input type="number" value={createLeaseForm.monthlyRent} onChange={e => setCreateLeaseForm(f => ({ ...f, monthlyRent: e.target.value }))} />
                </Field>
                <Field label="Security Deposit (QR) *">
                  <Input type="number" value={createLeaseForm.securityDeposit} onChange={e => setCreateLeaseForm(f => ({ ...f, securityDeposit: e.target.value }))} />
                </Field>
                <Field label="Payment Frequency">
                  <Select value={createLeaseForm.paymentFrequency} onValueChange={v => setCreateLeaseForm(f => ({ ...f, paymentFrequency: v as Lease["paymentFrequency"] }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="quarterly">Quarterly</SelectItem>
                      <SelectItem value="half_yearly">Half Yearly</SelectItem>
                      <SelectItem value="yearly">Yearly</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="No. of PDC Cheques">
                  <Input type="number" min={1} max={36} value={createLeaseForm.pdcCount} onChange={e => setCreateLeaseForm(f => ({ ...f, pdcCount: e.target.value }))} />
                </Field>
                <Field label="Grace Period (days)">
                  <Input type="number" value={createLeaseForm.gracePeriodDays} onChange={e => setCreateLeaseForm(f => ({ ...f, gracePeriodDays: e.target.value }))} />
                </Field>
                <Field label="Notice Period (days)">
                  <Input type="number" value={createLeaseForm.noticePeriodDays} onChange={e => setCreateLeaseForm(f => ({ ...f, noticePeriodDays: e.target.value }))} />
                </Field>
              </div>
            </section>

            {/* Responsibilities */}
            <section>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 border-b pb-1">Responsibilities & Clauses</p>
              <div className="space-y-3">
                <Field label="Penalties">
                  <Input value={createLeaseForm.penalties} onChange={e => setCreateLeaseForm(f => ({ ...f, penalties: e.target.value }))} />
                </Field>
                <Field label="Maintenance Responsibility">
                  <Select value={createLeaseForm.maintenanceResponsibility} onValueChange={v => setCreateLeaseForm(f => ({ ...f, maintenanceResponsibility: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Owner/Property Manager for major repairs; tenant for misuse">Owner/PM – Major; Tenant – Misuse</SelectItem>
                      <SelectItem value="Tenant">Tenant (Full)</SelectItem>
                      <SelectItem value="Owner">Owner (Full)</SelectItem>
                      <SelectItem value="Shared as per lease clause">Shared as per Clause</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Utility Responsibility">
                  <Select value={createLeaseForm.utilityResponsibility} onValueChange={v => setCreateLeaseForm(f => ({ ...f, utilityResponsibility: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Tenant">Tenant</SelectItem>
                      <SelectItem value="Owner">Owner</SelectItem>
                      <SelectItem value="Shared">Shared</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Parking / Facility Details">
                  <Input value={createLeaseForm.parkingDetails} onChange={e => setCreateLeaseForm(f => ({ ...f, parkingDetails: e.target.value }))} />
                </Field>
                <Field label="Special Conditions">
                  <Textarea rows={3} value={createLeaseForm.specialConditions} onChange={e => setCreateLeaseForm(f => ({ ...f, specialConditions: e.target.value }))} placeholder="Any special conditions or remarks..." />
                </Field>
              </div>
            </section>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateLeaseOpen(false)}>Cancel</Button>
            <Button
              onClick={() => {
                if (!createLeaseForm.startDate || !createLeaseForm.endDate || !createLeaseForm.monthlyRent) {
                  alert("Start Date, End Date and Monthly Rent are required.");
                  return;
                }
                if (selectedReservationForLease) createLeaseFromReservation(selectedReservationForLease, createLeaseForm);
              }}
            >
              <FileSignature className="mr-2 h-4 w-4" /> Create Lease
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── UPLOAD DOC DIALOG ─────────────────────────────────────── */}
      <Dialog open={uploadDocOpen} onOpenChange={setUploadDocOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> Upload Document</DialogTitle>
            <DialogDescription>Upload the requested document for verification.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Document File *">
              <Input type="file" onChange={e => {
                const name = e.target.files?.[0]?.name || "";
                setUploadDocForm(f => ({ ...f, file: name, fileName: f.fileName || name }));
              }} />
              {uploadDocForm.file && <p className="text-xs text-muted-foreground mt-1">Selected: {uploadDocForm.file}</p>}
            </Field>
            <Field label="File Name (Optional)">
              <Input value={uploadDocForm.fileName} onChange={e => setUploadDocForm(f => ({ ...f, fileName: e.target.value }))} placeholder="Custom name for the file" />
            </Field>
            <Field label="Remarks (Optional)">
              <Textarea rows={2} value={uploadDocForm.remarks} onChange={e => setUploadDocForm(f => ({ ...f, remarks: e.target.value }))} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadDocOpen(false)}>Cancel</Button>
            <Button onClick={submitUploadDoc}><ClipboardCheck className="mr-2 h-4 w-4" /> Upload Document</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── RELEASE RESERVATION DIALOG ────────────────────────────── */}
      <Dialog open={releaseOpen} onOpenChange={setReleaseOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <XCircle className="h-5 w-5 text-red-500" /> Release Reservation
            </DialogTitle>
            <DialogDescription>
              {selectedReservationForRelease && (
                <span>Unit: <strong>{selectedReservationForRelease.unit}</strong> · Tenant: <strong>{selectedReservationForRelease.tenantName}</strong></span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Release Type">
              <Select value={releaseType} onValueChange={v => setReleaseType(v as typeof releaseType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="released">Released (Manual / Tenant withdrew)</SelectItem>
                  <SelectItem value="expired">Expired (Validity period lapsed)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Reason / Remarks">
              <Textarea
                rows={3}
                value={releaseReason}
                onChange={e => setReleaseReason(e.target.value)}
                placeholder="State the reason for releasing this reservation..."
              />
            </Field>
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              ⚠ Releasing this reservation will change the unit status back to <strong>Available</strong> and the reservation will be marked as <strong>{releaseType}</strong>.
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReleaseOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={confirmRelease}>
              <XCircle className="mr-2 h-4 w-4" /> Confirm Release
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── GENERATE RENEWAL NOTICE DIALOG ────────────────────────── */}
      <Dialog open={renewalNoticeOpen} onOpenChange={setRenewalNoticeOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" /> Generate Renewal Notices
            </DialogTitle>
            <DialogDescription>
              Notices will be generated for all leases expiring within 60 days that don't already have an active renewal case.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
              <strong>{upcomingRenewals.length}</strong> lease(s) expiring within 60 days detected.
            </div>

            <Field label="Select Lease / Unit to Renew">
              <Select value={renewalNoticeForm.selectedLeaseId} onValueChange={v => setRenewalNoticeForm(f => ({ ...f, selectedLeaseId: v }))}>
                <SelectTrigger><SelectValue placeholder="Select a lease..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Leases (Batch Generate)</SelectItem>
                  {upcomingRenewals.map(l => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.tenantName} - {l.unit}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Separator />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rent Increase %">
                <Input type="number" min={0} max={30} value={renewalNoticeForm.rentIncreasePercent} onChange={e => setRenewalNoticeForm(f => ({ ...f, rentIncreasePercent: e.target.value }))} />
              </Field>
              <Field label="Last Confirmation (days before expiry)">
                <Input type="number" min={7} max={90} value={renewalNoticeForm.lastConfirmationDays} onChange={e => setRenewalNoticeForm(f => ({ ...f, lastConfirmationDays: e.target.value }))} />
              </Field>
            </div>
            <Field label="Revised Terms Description">
              <Input value={renewalNoticeForm.revisedTerms} onChange={e => setRenewalNoticeForm(f => ({ ...f, revisedTerms: e.target.value }))} />
            </Field>
            <Field label="Additional Recipients (comma-separated)">
              <Input value={renewalNoticeForm.additionalRecipients} onChange={e => setRenewalNoticeForm(f => ({ ...f, additionalRecipients: e.target.value }))} placeholder="e.g. Legal Dept, Owner Rep" />
            </Field>
            <Field label="Internal Notes">
              <Textarea rows={2} value={renewalNoticeForm.notes} onChange={e => setRenewalNoticeForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional internal notes for this batch..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenewalNoticeOpen(false)}>Cancel</Button>
            <Button onClick={() => generateRenewalNotices(renewalNoticeForm)}>
              <CalendarClock className="mr-2 h-4 w-4" /> Generate Notices
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── DOCUMENT VERIFICATION DIALOG ───────────────────────────── */}
      <Dialog open={verifyDocOpen} onOpenChange={setVerifyDocOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCheck2 className="h-5 w-5 text-primary" /> Document Verification
            </DialogTitle>
            <DialogDescription>Review and verify the uploaded tenant document.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Action">
              <Select value={verifyDocForm.status} onValueChange={v => setVerifyDocForm(f => ({ ...f, status: v as VerificationStatus }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="verified">Verified & Accepted</SelectItem>
                  <SelectItem value="info_required">Need More Info</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {verifyDocForm.status === "verified" && (
              <Field label="Expiry Date (if applicable)">
                <Input type="date" value={verifyDocForm.expiryDate} onChange={e => setVerifyDocForm(f => ({ ...f, expiryDate: e.target.value }))} />
              </Field>
            )}
            <Field label="Remarks / Reason">
              <Textarea
                rows={3}
                value={verifyDocForm.remarks}
                onChange={e => setVerifyDocForm(f => ({ ...f, remarks: e.target.value }))}
                placeholder={verifyDocForm.status === "verified" ? "Looks good." : "Specify what needs to be corrected..."}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVerifyDocOpen(false)}>Cancel</Button>
            <Button onClick={submitDocumentVerification}>Submit Review</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── AGREEMENT TERMS DIALOG ───────────────────────────── */}
      <Dialog open={editTermsOpen} onOpenChange={setEditTermsOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSignature className="h-5 w-5 text-primary" /> Edit Agreement Terms
            </DialogTitle>
            <DialogDescription>Update payment frequencies, responsibilities, and special clauses.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto pr-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payment Frequency">
                <Select value={agreementTermsForm.paymentFrequency} onValueChange={(v) => setAgreementTermsForm((f) => ({ ...f, paymentFrequency: v as any }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="quarterly">Quarterly</SelectItem>
                    <SelectItem value="half_yearly">Half Yearly</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="No. of PDCs">
                <Input type="number" value={agreementTermsForm.pdcCount} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, pdcCount: Number(e.target.value) }))} />
              </Field>
              <Field label="Grace Period (Days)">
                <Input type="number" value={agreementTermsForm.gracePeriodDays} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, gracePeriodDays: Number(e.target.value) }))} />
              </Field>
              <Field label="Notice Period (Days)">
                <Input type="number" value={agreementTermsForm.noticePeriodDays} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, noticePeriodDays: Number(e.target.value) }))} />
              </Field>
            </div>

            <Field label="Penalties">
              <Textarea rows={2} value={agreementTermsForm.penalties} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, penalties: e.target.value }))} placeholder="Late payment penalty after grace period..." />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Maintenance Responsibility">
                <Select value={agreementTermsForm.maintenanceResponsibility} onValueChange={(v) => setAgreementTermsForm((f) => ({ ...f, maintenanceResponsibility: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select responsibility" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Property Manager for major repairs, tenant for misuse damages">Property Manager / Shared</SelectItem>
                    <SelectItem value="Owner">Owner</SelectItem>
                    <SelectItem value="Tenant">Tenant</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Utility Responsibility">
                <Select value={agreementTermsForm.utilityResponsibility} onValueChange={(v) => setAgreementTermsForm((f) => ({ ...f, utilityResponsibility: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select responsibility" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Tenant">Tenant</SelectItem>
                    <SelectItem value="Owner">Owner</SelectItem>
                    <SelectItem value="Shared">Shared</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field label="Parking Details">
              <Input value={agreementTermsForm.parkingDetails} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, parkingDetails: e.target.value }))} placeholder="e.g. 1 covered parking, remote..." />
            </Field>
            <Field label="Special Conditions / Clauses">
              <Textarea rows={2} value={agreementTermsForm.specialConditions} onChange={(e) => setAgreementTermsForm((f) => ({ ...f, specialConditions: e.target.value }))} placeholder="Any other specific clauses..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTermsOpen(false)}>Cancel</Button>
            <Button onClick={submitAgreementTerms}>Save Terms</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── TENANT SIGN DIALOG ───────────────────────────────── */}
      <Dialog open={tenantSignOpen} onOpenChange={setTenantSignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><FileSignature className="h-5 w-5 text-primary" /> Tenant Signature</DialogTitle>
            <DialogDescription>Record tenant signature details for {signatureWorkflowLease?.tenantName} / {signatureWorkflowLease?.unit}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Date of Signing">
              <Input type="date" value={tenantSignForm.signedAt} onChange={e => setTenantSignForm(f => ({ ...f, signedAt: e.target.value }))} />
            </Field>
            <Field label="Upload Signed Document">
              <Input type="file" onChange={e => setTenantSignForm(f => ({ ...f, signedDocument: e.target.files?.[0]?.name || "" }))} />
              {tenantSignForm.signedDocument && <p className="text-xs text-muted-foreground mt-1">Selected: {tenantSignForm.signedDocument}</p>}
            </Field>
            <Field label="Received By">
              <Select value={tenantSignForm.receivedBy} onValueChange={v => setTenantSignForm(f => ({ ...f, receivedBy: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Leasing Department">Leasing Department</SelectItem>
                  <SelectItem value="Property Manager">Property Manager</SelectItem>
                  <SelectItem value="Admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Remarks">
              <Textarea rows={2} value={tenantSignForm.remarks} onChange={e => setTenantSignForm(f => ({ ...f, remarks: e.target.value }))} placeholder="Optional remarks..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTenantSignOpen(false)}>Cancel</Button>
            <Button onClick={submitTenantSign}><FileSignature className="mr-2 h-4 w-4" /> Confirm Tenant Sign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── COLLECT RENT/PDC DIALOG ─────────────────────────── */}
      <Dialog open={collectOpen} onOpenChange={setCollectOpen}>
        <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /> Collect Rent & PDC Schedule</DialogTitle>
            <DialogDescription>
              Record PDC collection, cheque counts, breakdown, and security deposit for {signatureWorkflowLease?.tenantName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Lease Period & Date Overrides */}
            <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Lease Period & PDC Count</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Lease Start Date">
                  <Input type="date" value={collectForm.startDate} onChange={(e) => setCollectForm((f) => ({ ...f, startDate: e.target.value }))} />
                </Field>
                <Field label="Lease End Date">
                  <Input type="date" value={collectForm.endDate} onChange={(e) => setCollectForm((f) => ({ ...f, endDate: e.target.value }))} />
                </Field>
                <Field label="PDC Count (No. of Cheques)">
                  <Input type="number" min={1} max={36} value={collectForm.pdcCount} onChange={(e) => {
                    const count = Number(e.target.value);
                    setCollectForm((f) => ({ ...f, pdcCount: count }));
                  }} />
                </Field>
              </div>
            </div>

            {/* Payment Mode & Bank */}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rent Payment Mode">
                <Select value={collectForm.paymentMode} onValueChange={(v) => setCollectForm((f) => ({ ...f, paymentMode: v as any }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PDC">PDC (Post-Dated Cheques)</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Bank Name (for PDCs)">
                <Input value={collectForm.chequeBank} onChange={(e) => setCollectForm((f) => ({ ...f, chequeBank: e.target.value }))} placeholder="e.g. QNB, Doha Bank, CBQ" />
              </Field>
            </div>

            {/* Maturity & Amount Breakdown Section */}
            {collectForm.paymentMode === "PDC" && signatureWorkflowLease && (() => {
              const totalContractRent = (signatureWorkflowLease.monthlyRent || 0) * (signatureWorkflowLease.pdcCount || 12);
              const count = Number(collectForm.pdcCount) || signatureWorkflowLease.pdcCount || 12;
              const regAmount = Number(collectForm.regularChequeAmount) || signatureWorkflowLease.monthlyRent;
              const finalAmount = count > 1 ? totalContractRent - regAmount * (count - 1) : totalContractRent;

              const regenerateCheques = (newCount = count, newRegAmt = regAmount, newFirstDate = collectForm.firstChequeDate || collectForm.startDate || signatureWorkflowLease.startDate, newInterval = collectForm.chequeIntervalDays) => {
                const firstDateObj = new Date(newFirstDate);
                const intervalNum = Number(newInterval) || 30;
                const generated = Array.from({ length: newCount }, (_, i) => {
                  let amount = newRegAmt;
                  if (i === newCount - 1 && newCount > 1) {
                    amount = Math.max(0, totalContractRent - newRegAmt * (newCount - 1));
                  }
                  const startDt = addDays(firstDateObj, i * intervalNum);
                  const endDt = addDays(new Date(startDt), intervalNum - 1);
                  return {
                    chequeNo: `PDC-${signatureWorkflowLease.unit.replace(/\W/g, "")}-${String(i + 1).padStart(3, "0")}`,
                    bank: collectForm.chequeBank || "QNB",
                    date: startDt,
                    amount,
                    period: `Cheque ${i + 1} of ${newCount}`,
                    tenureStart: startDt,
                    tenureEnd: endDt,
                    file: "",
                  };
                });
                setCollectForm((f) => ({ ...f, pdcCount: newCount, customCheques: generated }));
              };

              // Ensure we display up to 12 rows or customCheques length
              const displayedRows = collectForm.customCheques && collectForm.customCheques.length > 0
                ? collectForm.customCheques
                : Array.from({ length: 12 }, (_, i) => ({
                    chequeNo: `PDC-${i + 1}`,
                    bank: collectForm.chequeBank || "QNB",
                    date: addDays(new Date(collectForm.firstChequeDate || today), i * 30),
                    amount: regAmount,
                    period: `Cheque ${i + 1}`,
                    tenureStart: addDays(new Date(collectForm.firstChequeDate || today), i * 30),
                    tenureEnd: addDays(new Date(collectForm.firstChequeDate || today), i * 30 + 29),
                    file: "",
                  }));

              return (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Enter up to 12 PDC rows</p>
                      <p className="text-xs text-muted-foreground">Total Rent: <strong>QR {totalContractRent.toLocaleString()}</strong> across <strong>{count}</strong> cheques</p>
                    </div>
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => regenerateCheques()}>
                      <RefreshCw className="h-3 w-3" /> Refresh / Reset Cheques
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="First Maturity Date">
                      <Input type="date" value={collectForm.firstChequeDate} onChange={(e) => {
                        const val = e.target.value;
                        setCollectForm((f) => ({ ...f, firstChequeDate: val }));
                        regenerateCheques(count, regAmount, val, collectForm.chequeIntervalDays);
                      }} />
                    </Field>
                    <Field label="Interval (Days)">
                      <Input type="number" min={1} value={collectForm.chequeIntervalDays} onChange={(e) => {
                        const val = Number(e.target.value);
                        setCollectForm((f) => ({ ...f, chequeIntervalDays: val }));
                        regenerateCheques(count, regAmount, collectForm.firstChequeDate, val);
                      }} />
                    </Field>
                    <Field label="Regular Cheque Amount (QR)">
                      <Input type="number" value={collectForm.regularChequeAmount} onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setCollectForm((f) => ({ ...f, regularChequeAmount: String(val) }));
                        regenerateCheques(count, val, collectForm.firstChequeDate, collectForm.chequeIntervalDays);
                      }} placeholder={`${signatureWorkflowLease.monthlyRent}`} />
                    </Field>
                  </div>

                  {count > 1 && (
                    <div className="text-xs bg-background/80 p-2.5 rounded border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-muted-foreground">
                      <span>Breakdown: <strong>{count - 1}</strong> cheque(s) of <strong>QR {regAmount.toLocaleString()}</strong> + <strong>1</strong> final cheque for remaining balance of <strong>QR {Math.max(0, finalAmount).toLocaleString()}</strong></span>
                      <Badge variant="outline" className="font-mono text-xs font-bold text-primary">Total: QR {((count - 1) * regAmount + finalAmount).toLocaleString()}</Badge>
                    </div>
                  )}

                  {/* Individual Cheques Table - Image 1 Form Style */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-semibold text-muted-foreground">Cheque Schedule Lines ({displayedRows.length})</span>
                      <Button size="sm" variant="outline" className="h-6 text-xs gap-1" onClick={() => {
                        const existing = collectForm.customCheques && collectForm.customCheques.length > 0 ? collectForm.customCheques : displayedRows;
                        const lastCheque = existing[existing.length - 1];
                        const nextDate = lastCheque ? addDays(new Date(lastCheque.date), Number(collectForm.chequeIntervalDays) || 30) : today.toISOString().split("T")[0];
                        const nextIdx = existing.length + 1;
                        setCollectForm(f => ({
                          ...f,
                          pdcCount: nextIdx,
                          customCheques: [
                            ...existing,
                            {
                              chequeNo: `PDC-${nextIdx}`,
                              bank: collectForm.chequeBank || "Bank",
                              date: nextDate,
                              amount: regAmount,
                              period: `Cheque ${nextIdx}`,
                              tenureStart: nextDate,
                              tenureEnd: addDays(new Date(nextDate), 29),
                              file: "",
                            }
                          ]
                        }));
                      }}>
                        + Add Cheque Row
                      </Button>
                    </div>

                    <div className="max-h-72 overflow-y-auto border rounded bg-background">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/60 text-muted-foreground border-b sticky top-0 bg-muted">
                          <tr>
                            <th className="px-2 py-2 text-left w-24">Cheque No.</th>
                            <th className="px-2 py-2 text-left w-24">Bank</th>
                            <th className="px-2 py-2 text-left w-32">Maturity</th>
                            <th className="px-2 py-2 text-right w-24">Amount</th>
                            <th className="px-2 py-2 text-left" colSpan={2}>Tenure (Start & End)</th>
                            <th className="px-2 py-2 text-left w-36">Document</th>
                            <th className="px-2 py-2 w-8"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {displayedRows.map((c, i) => (
                            <tr key={i} className="hover:bg-muted/20">
                              <td className="px-1.5 py-1.5">
                                <Input
                                  value={c.chequeNo}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], chequeNo: e.target.value };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs font-mono"
                                  placeholder={`PDC-${i + 1}`}
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <Input
                                  value={c.bank}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], bank: e.target.value };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs"
                                  placeholder="Bank"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <Input
                                  type="date"
                                  value={c.date}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], date: e.target.value };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs font-mono"
                                />
                              </td>
                              <td className="px-1.5 py-1.5 text-right">
                                <Input
                                  type="number"
                                  value={c.amount || ""}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], amount: Number(e.target.value) };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs text-right font-mono"
                                  placeholder="Amount"
                                />
                              </td>
                              <td className="px-1.5 py-1.5 w-32">
                                <Input
                                  type="date"
                                  value={c.tenureStart || ""}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], tenureStart: e.target.value };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs font-mono"
                                  placeholder="Start date"
                                />
                              </td>
                              <td className="px-1.5 py-1.5 w-32">
                                <Input
                                  type="date"
                                  value={c.tenureEnd || ""}
                                  onChange={(e) => {
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], tenureEnd: e.target.value };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-xs font-mono"
                                  placeholder="End date"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <Input
                                  type="file"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0]?.name || "";
                                    const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                    rows[i] = { ...rows[i], file };
                                    setCollectForm((f) => ({ ...f, customCheques: rows }));
                                  }}
                                  className="h-8 text-[11px]"
                                />
                              </td>
                              <td className="px-1 py-1.5 text-center">
                                <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive hover:bg-destructive/10" onClick={() => {
                                  const rows = collectForm.customCheques && collectForm.customCheques.length > 0 ? [...collectForm.customCheques] : [...displayedRows];
                                  setCollectForm(f => ({
                                    ...f,
                                    pdcCount: Math.max(1, rows.length - 1),
                                    customCheques: rows.filter((_, idx) => idx !== i)
                                  }));
                                }}>
                                  ×
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-muted-foreground italic">Leave rows blank to skip them. Only fully completed rows will be saved.</p>
                  </div>
                </div>
              );
            })()}

            {/* Security Deposit Section */}
            <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Security Deposit & Applicable Fees</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Security Deposit Mode">
                  <Select value={collectForm.depositMode} onValueChange={(v) => setCollectForm((f) => ({ ...f, depositMode: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                      <SelectItem value="PDC">PDC (Cheque)</SelectItem>
                      <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Security Deposit Amount">
                  <Input type="number" value={collectForm.depositAmount} onChange={(e) => setCollectForm((f) => ({ ...f, depositAmount: e.target.value }))} placeholder={`${signatureWorkflowLease?.securityDeposit}`} />
                </Field>
              </div>

              {(collectForm.depositMode === "PDC" || collectForm.depositMode === "Guarantee Cheque") && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Deposit Cheque No.">
                    <Input value={collectForm.depositChequeNo} onChange={(e) => setCollectForm((f) => ({ ...f, depositChequeNo: e.target.value }))} placeholder="e.g. CHQ-SEC-01" />
                  </Field>
                  <Field label="Deposit Cheque Bank">
                    <Input value={collectForm.depositChequeBank} onChange={(e) => setCollectForm((f) => ({ ...f, depositChequeBank: e.target.value }))} placeholder="e.g. QNB, CBQ" />
                  </Field>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <Field label="Agency Commission (QR)">
                  <Input type="number" value={collectForm.agencyCommission} onChange={(e) => setCollectForm((f) => ({ ...f, agencyCommission: e.target.value }))} placeholder="0" />
                </Field>
                <Field label="Admin Charges (QR)">
                  <Input type="number" value={collectForm.adminCharges} onChange={(e) => setCollectForm((f) => ({ ...f, adminCharges: e.target.value }))} placeholder="0" />
                </Field>
                <Field label="Utility Deposit (QR)">
                  <Input type="number" value={collectForm.utilityDeposit} onChange={(e) => setCollectForm((f) => ({ ...f, utilityDeposit: e.target.value }))} placeholder="0" />
                </Field>
              </div>
            </div>

            {/* ── Finance Impact & Accounts Live Preview ── */}
            {signatureWorkflowLease && (() => {
              const pdcAmt = (collectForm.customCheques || []).filter(c => Number(c.amount) > 0).reduce((s, c) => s + Number(c.amount), 0) || (signatureWorkflowLease.monthlyRent * (collectForm.pdcCount || 12));
              const depAmt = Number(collectForm.depositAmount) || signatureWorkflowLease.securityDeposit;
              const depDrLabel = collectForm.depositMode === "Cash" ? "Cash In Hand" : collectForm.depositMode === "Bank Transfer" ? "Bank Operating Account" : "PDC In Hand";
              const depDrCode = collectForm.depositMode === "Cash" ? "10100" : collectForm.depositMode === "Bank Transfer" ? "12000" : "12900";
              const agencyAmt = Number(collectForm.agencyCommission) || 0;
              const adminAmt = Number(collectForm.adminCharges) || 0;
              const utilityAmt = Number(collectForm.utilityDeposit) || 0;

              const impacts: Array<{ label: string; dr: string; drCode: string; cr: string; crCode: string; amount: number }> = [];
              if (pdcAmt > 0) impacts.push({ label: "Rent PDCs In Hand", dr: "PDC In Hand", drCode: "12900", cr: "Customer PDC Liability", crCode: "21400", amount: pdcAmt });
              if (depAmt > 0) impacts.push({ label: `Security Deposit (${collectForm.depositMode})`, dr: depDrLabel, drCode: depDrCode, cr: "Security Deposit Liability", crCode: "21500", amount: depAmt });
              if (agencyAmt > 0) impacts.push({ label: "Agency Commission", dr: "Cash In Hand", drCode: "10100", cr: "Agency Commission Income", crCode: "41200", amount: agencyAmt });
              if (adminAmt > 0) impacts.push({ label: "Admin Charges", dr: "Cash In Hand", drCode: "10100", cr: "Admin Charges Income", crCode: "41300", amount: adminAmt });
              if (utilityAmt > 0) impacts.push({ label: "Utility Deposit", dr: "Cash In Hand", drCode: "10100", cr: "Utility Deposit Liability", crCode: "21600", amount: utilityAmt });

              return (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">Finance Ledgers & Accounts Updated on Collection</p>
                  </div>
                  <div className="border rounded bg-background overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 border-b">
                        <tr>
                          <th className="px-3 py-1.5 text-left font-medium text-muted-foreground">Transaction</th>
                          <th className="px-3 py-1.5 text-left font-medium text-emerald-700 dark:text-emerald-400">Debit (DR) Account</th>
                          <th className="px-3 py-1.5 text-left font-medium text-red-600 dark:text-red-400">Credit (CR) Account</th>
                          <th className="px-3 py-1.5 text-right font-medium text-muted-foreground">Amount (QR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {impacts.map((imp, i) => (
                          <tr key={i} className="hover:bg-muted/10">
                            <td className="px-3 py-1.5 font-medium">{imp.label}</td>
                            <td className="px-3 py-1.5">
                              <span className="inline-flex items-center gap-1">
                                <span className="font-mono text-[10px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-1 rounded">{imp.drCode}</span>
                                <span className="text-emerald-700 dark:text-emerald-300">{imp.dr}</span>
                              </span>
                            </td>
                            <td className="px-3 py-1.5">
                              <span className="inline-flex items-center gap-1">
                                <span className="font-mono text-[10px] bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-300 px-1 rounded">{imp.crCode}</span>
                                <span className="text-red-600 dark:text-red-300">{imp.cr}</span>
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono font-bold">QR {imp.amount.toLocaleString()}</td>
                          </tr>
                        ))}
                        <tr className="bg-muted/20 font-semibold">
                          <td className="px-3 py-1.5" colSpan={3}>Total Impact</td>
                          <td className="px-3 py-1.5 text-right font-mono text-primary">QR {impacts.reduce((s, i) => s + i.amount, 0).toLocaleString()}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            <Field label="Upload Collection Proof / Receipt (Optional)">
              <Input type="file" onChange={(e) => setCollectForm((f) => ({ ...f, receiptFile: e.target.files?.[0]?.name || "" }))} />
              {collectForm.receiptFile && <p className="text-xs text-muted-foreground mt-1">Selected: {collectForm.receiptFile}</p>}
            </Field>
            <Field label="Notes">
              <Textarea rows={2} value={collectForm.notes} onChange={(e) => setCollectForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Optional notes on PDC collection and schedule..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCollectOpen(false)}>Cancel</Button>
            <Button onClick={submitCollect}><Banknote className="mr-2 h-4 w-4" /> Confirm Collection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── SUBMIT TO LANDLORD DIALOG ───────────────────────── */}
      <Dialog open={submitLandlordOpen} onOpenChange={setSubmitLandlordOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> Submit Package to Landlord</DialogTitle>
            <DialogDescription>Send collected lease documents and PDCs to landlord for signature.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Submitted To (Landlord / Owner Rep)">
              <Input value={submitLandlordForm.submittedTo} onChange={e => setSubmitLandlordForm(f => ({ ...f, submittedTo: e.target.value }))} placeholder="e.g. Sheikh Hassan Al-Thani" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Submission Date">
                <Input type="date" value={submitLandlordForm.submittedAt} onChange={e => setSubmitLandlordForm(f => ({ ...f, submittedAt: e.target.value }))} />
              </Field>
              <Field label="Delivery Method">
                <Select value={submitLandlordForm.docsSent} onValueChange={v => setSubmitLandlordForm(f => ({ ...f, docsSent: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Email">Email</SelectItem>
                    <SelectItem value="Physical">Physical Copy</SelectItem>
                    <SelectItem value="WhatsApp">WhatsApp</SelectItem>
                    <SelectItem value="Courier">Courier</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Upload Proof of Submission (Optional)">
              <Input type="file" onChange={e => setSubmitLandlordForm(f => ({ ...f, proofFile: e.target.files?.[0]?.name || "" }))} />
              {submitLandlordForm.proofFile && <p className="text-xs text-muted-foreground mt-1">Selected: {submitLandlordForm.proofFile}</p>}
            </Field>
            <Field label="Notes">
              <Textarea rows={2} value={submitLandlordForm.notes} onChange={e => setSubmitLandlordForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional notes..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitLandlordOpen(false)}>Cancel</Button>
            <Button onClick={submitToLandlord}><ClipboardCheck className="mr-2 h-4 w-4" /> Confirm Submission</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── UPLOAD AGREEMENT DIALOG ───────────────────────────── */}
      <Dialog open={uploadAgreementOpen} onOpenChange={setUploadAgreementOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Upload className="h-5 w-5 text-primary" /> Upload Agreement</DialogTitle>
            <DialogDescription>Upload the signed lease agreement document and mark the lease as fully signed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Upload Agreement File">
              <Input type="file" onChange={e => setUploadAgreementForm(f => ({ ...f, file: e.target.files?.[0]?.name || "" }))} />
              {uploadAgreementForm.file && <p className="text-xs text-muted-foreground mt-1">Selected: {uploadAgreementForm.file}</p>}
            </Field>
            <Field label="Saved File Name (Optional)">
              <Input value={uploadAgreementForm.fileName} onChange={e => setUploadAgreementForm(f => ({ ...f, fileName: e.target.value }))} placeholder="Custom name for uploaded agreement" />
            </Field>
            <Field label="Remarks">
              <Textarea rows={2} value={uploadAgreementForm.remarks} onChange={e => setUploadAgreementForm(f => ({ ...f, remarks: e.target.value }))} placeholder="Optional notes..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadAgreementOpen(false)}>Cancel</Button>
            <Button onClick={submitUploadAgreement}><Upload className="mr-2 h-4 w-4" /> Confirm Upload</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── LANDLORD SIGN DIALOG ───────────────────────────── */}
      <Dialog open={landlordSignOpen} onOpenChange={setLandlordSignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><BadgeCheck className="h-5 w-5 text-primary" /> Landlord Signature</DialogTitle>
            <DialogDescription>Record landlord / owner signature for {signatureWorkflowLease?.tenantName} — {signatureWorkflowLease?.unit}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Date of Signing">
              <Input type="date" value={landlordSignForm.signedAt} onChange={e => setLandlordSignForm(f => ({ ...f, signedAt: e.target.value }))} />
            </Field>
            <Field label="Signed By">
              <Input value={landlordSignForm.signedBy} onChange={e => setLandlordSignForm(f => ({ ...f, signedBy: e.target.value }))} placeholder="e.g. Sheikh Hassan Al-Thani" />
            </Field>
            <Field label="Upload Signed Document">
              <Input type="file" onChange={e => setLandlordSignForm(f => ({ ...f, signedDocument: e.target.files?.[0]?.name || "" }))} />
              {landlordSignForm.signedDocument && <p className="text-xs text-muted-foreground mt-1">Selected: {landlordSignForm.signedDocument}</p>}
            </Field>
            <div className="flex items-center gap-3 rounded-md border p-3">
              <input type="checkbox" id="shared" checked={landlordSignForm.sharedWithTenant} onChange={e => setLandlordSignForm(f => ({ ...f, sharedWithTenant: e.target.checked }))} className="h-4 w-4" />
              <Label htmlFor="shared">Share signed copy with tenant</Label>
            </div>
            <Field label="Remarks">
              <Textarea rows={2} value={landlordSignForm.remarks} onChange={e => setLandlordSignForm(f => ({ ...f, remarks: e.target.value }))} placeholder="Optional remarks..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLandlordSignOpen(false)}>Cancel</Button>
            <Button onClick={submitLandlordSign}><BadgeCheck className="mr-2 h-4 w-4" /> Confirm Landlord Sign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* ── KEY NOTIFY DIALOG ─────────────────────────────────── */}
      <Dialog open={keyNotifyOpen} onOpenChange={setKeyNotifyOpen}>
        <DialogContent className="sm:max-w-[500px] w-[95vw] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Bell className="h-5 w-5 text-primary" /> Key Issue Notification</DialogTitle>
            <DialogDescription>Send handover notification to tenant and all responsible parties for {keysWorkflowLease?.tenantName} — {keysWorkflowLease?.unit}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Planned Handover Date">
              <Input type="date" value={keyNotifyForm.handoverAt} onChange={e => setKeyNotifyForm(f => ({ ...f, handoverAt: e.target.value }))} />
            </Field>
            <Field label="Planned Handover Time">
              <Input type="time" value={keyNotifyForm.handoverTime} onChange={e => setKeyNotifyForm(f => ({ ...f, handoverTime: e.target.value }))} />
            </Field>
            <Field label="Recipients">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="w-full justify-start text-left font-normal h-auto min-h-10 py-2 whitespace-normal break-words">
                    {keyNotifyForm.recipients.length > 0 ? keyNotifyForm.recipients.join(", ") : "Select recipients..."}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-[300px]">
                  {["Tenant", "Property Manager", "Concerned Property Staff", "Security", "Maintenance", "Facility Management"].map(role => (
                    <DropdownMenuCheckboxItem
                      key={role}
                      checked={keyNotifyForm.recipients.includes(role)}
                      onCheckedChange={(checked) => {
                        setKeyNotifyForm(f => ({
                          ...f,
                          recipients: checked
                            ? [...f.recipients, role]
                            : f.recipients.filter(r => r !== role)
                        }));
                      }}
                    >
                      {role}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>
            <Field label="Authorized Person Collecting Keys">
              <Input value={keyNotifyForm.authorizedCollector} onChange={e => setKeyNotifyForm(f => ({ ...f, authorizedCollector: e.target.value }))} placeholder="Tenant or approved representative" />
            </Field>
            <Field label="Keys / Access Items Summary">
              <Input value={keyNotifyForm.keysSummary} onChange={e => setKeyNotifyForm(f => ({ ...f, keysSummary: e.target.value }))} placeholder="2 keys, 2 cards, 1 parking remote" />
            </Field>
            <Field label="Outstanding Requirements">
              <Input value={keyNotifyForm.outstandingRequirements} onChange={e => setKeyNotifyForm(f => ({ ...f, outstandingRequirements: e.target.value }))} placeholder="None" />
            </Field>
            <Field label="Property Manager / Staff Contact">
              <Input value={keyNotifyForm.staffContact} onChange={e => setKeyNotifyForm(f => ({ ...f, staffContact: e.target.value }))} placeholder="Name and contact details" />
            </Field>
            <Field label="Special Instructions / Note">
              <Textarea rows={2} value={keyNotifyForm.note} onChange={e => setKeyNotifyForm(f => ({ ...f, note: e.target.value }))} placeholder="Any special access or coordination instructions..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKeyNotifyOpen(false)}>Cancel</Button>
            <Button onClick={() => keysWorkflowLease && issueDetailedKeyNotice(keysWorkflowLease)}><Bell className="mr-2 h-4 w-4" /> Send Notification</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── KEY HANDOVER DIALOG ───────────────────────────────── */}
      <Dialog open={handoverOpen} onOpenChange={setHandoverOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <span className="inline-flex items-center justify-center rounded-full bg-primary/10 p-2"><Key className="h-5 w-5 text-primary" /></span>
              Handover & Check-In Workflow
            </DialogTitle>
            <DialogDescription className="text-sm">
              <span className="font-medium text-foreground">{keysWorkflowLease?.tenantName}</span> · {keysWorkflowLease?.unit} · {keysWorkflowLease?.property}
            </DialogDescription>
          </DialogHeader>

          {/* Tab navigation inside dialog */}
          <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
            {handoverTabOrder.map((tab) => (
              <button
                key={tab}
                className={`flex-1 rounded-md px-3 py-1.5 font-medium transition-colors ${
                  handoverActiveTab === tab
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setHandoverActiveTab(tab)}
                type="button"
              >
                {tab === "details" && "🔑 Handover Details"}
                {tab === "condition" && "🏠 Condition"}
                {tab === "assets" && "📦 Assets"}
                {tab === "checklist" && "✅ Checklist"}
                {tab === "acknowledgement" && "📝 Acknowledgement"}
              </button>
            ))}
          </div>

          <div className="space-y-4 py-2">
            {/* TAB: DETAILS */}
            {handoverActiveTab === "details" && (
              <div className="space-y-4">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Handover Date &amp; Time</p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Date"><Input type="date" value={handoverForm.handoverAt} onChange={e => setHandoverForm(f => ({ ...f, handoverAt: e.target.value }))} /></Field>
                    <Field label="Time"><Input type="time" value={handoverForm.handoverTime} onChange={e => setHandoverForm(f => ({ ...f, handoverTime: e.target.value }))} /></Field>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keys &amp; Access Items</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Keys Issued"><Input type="number" min="0" value={handoverForm.keys} onChange={e => setHandoverForm(f => ({ ...f, keys: e.target.value }))} /></Field>
                    <Field label="Access Cards"><Input type="number" min="0" value={handoverForm.accessCards} onChange={e => setHandoverForm(f => ({ ...f, accessCards: e.target.value }))} /></Field>
                    <Field label="Parking Remotes"><Input type="number" min="0" value={handoverForm.parkingRemotes} onChange={e => setHandoverForm(f => ({ ...f, parkingRemotes: e.target.value }))} /></Field>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Field label="Key Type / Description"><Input value={handoverForm.keyType} onChange={e => setHandoverForm(f => ({ ...f, keyType: e.target.value }))} placeholder="Metal door keys / smart key / FOB" /></Field>
                    <Field label="Parking Device Details"><Input value={handoverForm.parkingDeviceDetails} onChange={e => setHandoverForm(f => ({ ...f, parkingDeviceDetails: e.target.value }))} placeholder="Remote serial, bay #, gate tag" /></Field>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Meter Readings at Handover</p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="⚡ Electricity Meter"><Input value={handoverForm.electricityMeterReading} onChange={e => setHandoverForm(f => ({ ...f, electricityMeterReading: e.target.value }))} placeholder="e.g. 182167 kWh" /></Field>
                    <Field label="💧 Water Meter"><Input value={handoverForm.waterMeterReading} onChange={e => setHandoverForm(f => ({ ...f, waterMeterReading: e.target.value }))} placeholder="e.g. 149089 m³" /></Field>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Issued By</p>
                  <Field label="Issuing Officer">
                    <Select value={handoverForm.issuedBy} onValueChange={v => setHandoverForm(f => ({ ...f, issuedBy: v }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Property Manager">Property Manager</SelectItem>
                        <SelectItem value="Security">Security</SelectItem>
                        <SelectItem value="Admin">Admin</SelectItem>
                        <SelectItem value="Leasing Agent">Leasing Agent</SelectItem>
                        <SelectItem value="Facility Manager">Facility Manager</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </div>
            )}

            {/* TAB: CONDITION */}
            {handoverActiveTab === "condition" && (
              <div className="space-y-4">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Unit Condition at Handover</p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Overall Condition">
                      <Select value={handoverForm.unitCondition} onValueChange={v => setHandoverForm(f => ({ ...f, unitCondition: v }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Excellent">Excellent</SelectItem>
                          <SelectItem value="Good">Good</SelectItem>
                          <SelectItem value="Fair">Fair</SelectItem>
                          <SelectItem value="Needs Attention">Needs Attention</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Cleanliness">
                      <Select value={handoverForm.cleanliness} onValueChange={v => setHandoverForm(f => ({ ...f, cleanliness: v }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Spotless">Spotless</SelectItem>
                          <SelectItem value="Clean">Clean</SelectItem>
                          <SelectItem value="Acceptable">Acceptable</SelectItem>
                          <SelectItem value="Needs Cleaning">Needs Cleaning</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">System &amp; Fixture Checks</p>
                  <div className="grid grid-cols-2 gap-3">
                    {([
                      { key: "acWorking" as const, label: "🌀 Air Conditioning" },
                      { key: "plumbingOk" as const, label: "🚿 Plumbing / Water" },
                      { key: "electricalOk" as const, label: "💡 Electrical" },
                      { key: "doorsWindowsOk" as const, label: "🚪 Doors &amp; Windows" },
                    ]).map(({ key, label }) => (
                      <label key={key} className="flex cursor-pointer items-center gap-2 rounded-md border bg-background p-3 hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={handoverForm[key]}
                          onChange={e => setHandoverForm(f => ({ ...f, [key]: e.target.checked }))}
                          className="h-4 w-4 rounded accent-primary"
                        />
                        <span className="text-sm font-medium" dangerouslySetInnerHTML={{ __html: label }} />
                        <span className={`ml-auto text-xs font-semibold ${handoverForm[key] ? "text-green-600" : "text-red-500"}`}>
                          {handoverForm[key] ? "OK" : "Issue"}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <Field label="Photos Taken">
                  <Input type="number" min="0" value={handoverForm.photosTaken} onChange={e => setHandoverForm(f => ({ ...f, photosTaken: e.target.value }))} placeholder="Number of photos documented" />
                </Field>

                <Field label="Notes / Observations">
                  <Textarea rows={3} value={handoverForm.note} onChange={e => setHandoverForm(f => ({ ...f, note: e.target.value }))} placeholder="Any observations, pending items, special remarks..." />
                </Field>
              </div>
            )}

            {handoverActiveTab === "assets" && (
              <div className="space-y-4">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Assets List</p>
                  {assetLoading ? (
                    <p className="text-sm text-muted-foreground">Loading assets…</p>
                  ) : handoverAssets.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No assets assigned to this unit yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {handoverAssets.map((asset) => {
                        const change = assetChanges[asset.id] || { condition: asset.asset_condition || "Good", imageFileName: "" };
                        return (
                          <div key={asset.id} className="rounded-lg border bg-background p-3">
                            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                              <div>
                                <div className="text-sm font-semibold">{asset.asset_name}</div>
                                <div className="text-xs text-muted-foreground">{asset.asset_code || asset.category || "Asset"}</div>
                              </div>
                              <Field label="Condition">
                                <Select value={change.condition} onValueChange={(v) => updateAssetChange(asset.id, { condition: v })}>
                                  <SelectTrigger><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="Excellent">Excellent</SelectItem>
                                    <SelectItem value="Good">Good</SelectItem>
                                    <SelectItem value="Fair">Fair</SelectItem>
                                    <SelectItem value="Needs Attention">Needs Attention</SelectItem>
                                  </SelectContent>
                                </Select>
                              </Field>
                            </div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mt-3">
                              <Field label="Upload Asset Image">
                                <Input type="file" onChange={e => updateAssetChange(asset.id, { imageFileName: e.target.files?.[0]?.name || "" })} />
                                {change.imageFileName && <p className="text-xs text-muted-foreground mt-1">Selected: {change.imageFileName}</p>}
                              </Field>
                              <Field label="Current Remarks">
                                <Textarea rows={2} value={asset.remarks || ""} readOnly />
                              </Field>
                            </div>
                            <div className="flex justify-end mt-3">
                              <Button size="sm" variant="outline" onClick={() => saveAssetUpdate(asset.id)}>Save Asset</Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {handoverAssets.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={saveAllAssetUpdates}>Save All Asset Updates</Button>
                )}
              </div>
            )}

            {handoverActiveTab === "checklist" && (
              <div className="space-y-3">
                <div className="rounded-lg border bg-amber-50 p-3 text-sm text-amber-800">
                  ⚠️ All items below must be verified before confirming handover.
                </div>
                {[
                  { label: "Lease is fully signed by tenant and landlord", check: true },
                  { label: "Security deposit / collection is fully completed", check: true },
                  { label: "Key Issue Notice has been sent to tenant", check: !!(keysWorkflowLease && handoverForm.collectorName) },
                  { label: "Meter readings recorded (electricity &amp; water)", check: !!(handoverForm.electricityMeterReading && handoverForm.waterMeterReading) },
                  { label: "Keys, access cards and parking remotes counted &amp; ready", check: Number(handoverForm.keys) > 0 },
                  { label: "Unit condition verified and documented", check: !!(handoverForm.unitCondition) },
                  { label: "Collector ID verified", check: handoverForm.idVerified },
                  { label: "Photos taken and on file", check: Number(handoverForm.photosTaken) > 0 },
                  { label: "Tenant acknowledgement text / signature captured", check: !!(handoverForm.tenantAcknowledgement) },
                ].map(({ label, check }, i) => (
                  <div key={i} className={`flex items-start gap-3 rounded-lg border p-3 ${
                    check ? "border-green-200 bg-green-50" : "border-orange-200 bg-orange-50"
                  }`}>
                    <span className={`mt-0.5 text-base ${check ? "text-green-600" : "text-orange-500"}`}>{check ? "✅" : "⏳"}</span>
                    <span className="text-sm" dangerouslySetInnerHTML={{ __html: label }} />
                  </div>
                ))}

                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Collector Identity Verification</p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Collector Name"><Input value={handoverForm.collectorName} onChange={e => setHandoverForm(f => ({ ...f, collectorName: e.target.value }))} placeholder="Tenant or authorised representative" /></Field>
                    <Field label="Collector ID / Passport No."><Input value={handoverForm.collectorIdNumber} onChange={e => setHandoverForm(f => ({ ...f, collectorIdNumber: e.target.value }))} placeholder="Qatar ID / Passport" /></Field>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={handoverForm.idVerified}
                      onChange={e => setHandoverForm(f => ({ ...f, idVerified: e.target.checked }))}
                      className="h-4 w-4 rounded accent-primary"
                    />
                    <span className="text-sm font-medium">ID document sighted and verified ✓</span>
                  </label>
                </div>
              </div>
            )}


            {/* TAB: ACKNOWLEDGEMENT */}
            {handoverActiveTab === "acknowledgement" && (
              <div className="space-y-4">
                <div className="rounded-lg border bg-blue-50 p-4 text-sm text-blue-800">
                  <p className="font-semibold">📜 Digital Acknowledgement</p>
                  <p className="mt-1">The collector confirms receipt of all keys and access items in the condition stated. This record serves as the official handover certificate.</p>
                </div>

                <div className="rounded-lg border bg-muted/30 p-4">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Handover Summary</p>
                  <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
                    <span className="text-muted-foreground">Unit</span><span className="font-medium">{keysWorkflowLease?.unit}</span>
                    <span className="text-muted-foreground">Date / Time</span><span className="font-medium">{handoverForm.handoverAt} {handoverForm.handoverTime}</span>
                    <span className="text-muted-foreground">Keys</span><span className="font-medium">{handoverForm.keys}× {handoverForm.keyType}</span>
                    <span className="text-muted-foreground">Access Cards</span><span className="font-medium">{handoverForm.accessCards}</span>
                    <span className="text-muted-foreground">Parking Remotes</span><span className="font-medium">{handoverForm.parkingRemotes}</span>
                    <span className="text-muted-foreground">Electricity Meter</span><span className="font-medium">{handoverForm.electricityMeterReading || "—"}</span>
                    <span className="text-muted-foreground">Water Meter</span><span className="font-medium">{handoverForm.waterMeterReading || "—"}</span>
                    <span className="text-muted-foreground">Unit Condition</span><span className="font-medium">{handoverForm.unitCondition}</span>
                    <span className="text-muted-foreground">Collector</span><span className="font-medium">{handoverForm.collectorName || keysWorkflowLease?.tenantName}</span>
                    <span className="text-muted-foreground">ID Verified</span><span className={`font-medium ${handoverForm.idVerified ? "text-green-600" : "text-red-500"}`}>{handoverForm.idVerified ? "Yes ✓" : "No ✗"}</span>
                    <span className="text-muted-foreground">Issued By</span><span className="font-medium">{handoverForm.issuedBy}</span>
                    <span className="text-muted-foreground">Photos</span><span className="font-medium">{handoverForm.photosTaken}</span>
                  </div>
                </div>

                <Field label="Tenant Acknowledgement Statement">
                  <Textarea
                    rows={3}
                    value={handoverForm.tenantAcknowledgement}
                    onChange={e => setHandoverForm(f => ({ ...f, tenantAcknowledgement: e.target.value }))}
                    placeholder="I, [Tenant Name], acknowledge receipt of the above keys and access items..."
                  />
                </Field>

                <div className="rounded-lg border-2 border-dashed border-primary/30 bg-primary/5 p-4 text-center text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">📸 Signature / Photo Upload</p>
                  <p className="mt-1">Physical signature sheet should be scanned and uploaded to the document store after handover.</p>
                  <Button variant="outline" size="sm" className="mt-2">Upload Signed Form</Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 pt-2 border-t">
            <Button variant="outline" onClick={() => setHandoverOpen(false)}>Cancel</Button>
            <Button
              variant="outline"
              onClick={() => setHandoverActiveTab(getNextHandoverTab(handoverActiveTab))}
              disabled={handoverActiveTab === handoverTabOrder[handoverTabOrder.length - 1]}
            >
              Next →
            </Button>
            <Button
              onClick={() => keysWorkflowLease && completeHandoverAndCheckIn(keysWorkflowLease)}
              disabled={!handoverForm.electricityMeterReading || !handoverForm.waterMeterReading || !handoverForm.collectorName}
              className="gap-2"
            >
              <Key className="h-4 w-4" /> Confirm Handover & Check-In
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── VIEW HANDOVER DETAIL DIALOG ──────────────────────────── */}
      <Dialog open={handoverViewOpen} onOpenChange={setHandoverViewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center rounded-full bg-green-100 p-2"><Key className="h-5 w-5 text-green-600" /></span>
              Handover Certificate
            </DialogTitle>
            <DialogDescription>Official key handover record</DialogDescription>
          </DialogHeader>
          {selectedHandover && (() => {
            const lease = leases.find(l => l.id === selectedHandover.leaseId);
            return (
              <div className="space-y-3">
                <div className="rounded-lg bg-green-50 border border-green-200 p-3 flex items-center gap-2 text-green-800 text-sm font-medium">
                  <CheckCircle2 className="h-4 w-4" /> Keys successfully handed over
                </div>
                <div className="rounded-lg border p-4 space-y-1 text-sm">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                    <span className="text-muted-foreground">Tenant</span><span className="font-medium">{lease?.tenantName}</span>
                    <span className="text-muted-foreground">Unit</span><span className="font-medium">{lease?.unit}</span>
                    <span className="text-muted-foreground">Date / Time</span><span className="font-medium">{selectedHandover.handoverAt}</span>
                    <span className="text-muted-foreground">Keys</span><span className="font-medium">{selectedHandover.keys}× {selectedHandover.keyType || "keys"}</span>
                    <span className="text-muted-foreground">Access Cards</span><span className="font-medium">{selectedHandover.accessCards}</span>
                    <span className="text-muted-foreground">Parking Remotes</span><span className="font-medium">{selectedHandover.parkingRemotes}</span>
                    {selectedHandover.parkingDeviceDetails && (
                      <><span className="text-muted-foreground">Parking Device</span><span className="font-medium">{selectedHandover.parkingDeviceDetails}</span></>
                    )}
                    <span className="text-muted-foreground">Elec. Meter</span><span className="font-medium">{selectedHandover.electricityMeterReading || "—"}</span>
                    <span className="text-muted-foreground">Water Meter</span><span className="font-medium">{selectedHandover.waterMeterReading || "—"}</span>
                    <span className="text-muted-foreground">Unit Condition</span><span className="font-medium">{selectedHandover.unitCondition || "—"}</span>
                    <span className="text-muted-foreground">Cleanliness</span><span className="font-medium">{selectedHandover.cleanliness || "—"}</span>
                    <span className="text-muted-foreground">Collector</span><span className="font-medium">{selectedHandover.collectorName}</span>
                    {selectedHandover.collectorIdNumber && (
                      <><span className="text-muted-foreground">Collector ID</span><span className="font-medium">{selectedHandover.collectorIdNumber}</span></>
                    )}
                    <span className="text-muted-foreground">ID Verified</span>
                    <span className={`font-medium ${selectedHandover.idVerified ? "text-green-600" : "text-red-500"}`}>{selectedHandover.idVerified ? "Yes ✓" : "No ✗"}</span>
                    <span className="text-muted-foreground">Issued By</span><span className="font-medium">{selectedHandover.issuedBy}</span>
                    <span className="text-muted-foreground">Photos</span><span className="font-medium">{selectedHandover.photosTaken ?? "—"}</span>
                  </div>
                </div>
                {selectedHandover.note && (
                  <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                    <p className="text-xs font-semibold uppercase text-muted-foreground mb-1">Notes</p>
                    <p>{selectedHandover.note}</p>
                  </div>
                )}
                <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                  <p className="text-xs font-semibold uppercase text-muted-foreground mb-1">Tenant Acknowledgement</p>
                  <p className="italic">{selectedHandover.tenantAcknowledgement}</p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className={`rounded border p-2 text-center ${selectedHandover.acWorking ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>🌀 A/C<br />{selectedHandover.acWorking ? "OK" : "Issue"}</div>
                  <div className={`rounded border p-2 text-center ${selectedHandover.plumbingOk ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>🚿 Plumb.<br />{selectedHandover.plumbingOk ? "OK" : "Issue"}</div>
                  <div className={`rounded border p-2 text-center ${selectedHandover.electricalOk ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>💡 Elec.<br />{selectedHandover.electricalOk ? "OK" : "Issue"}</div>
                  <div className={`rounded border p-2 text-center ${selectedHandover.doorsWindowsOk ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>🚪 Doors<br />{selectedHandover.doorsWindowsOk ? "OK" : "Issue"}</div>
                </div>
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setHandoverViewOpen(false)}>Close</Button>
            <Button variant="outline" onClick={() => { window.print(); }} className="gap-2"><Key className="h-4 w-4" /> Print Certificate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── RENEWAL RESPONSE STEPPER MODAL ───────────────────────── */}
      <LeaseRenewalStepperModal
        open={renewalResponseOpen}
        onOpenChange={setRenewalResponseOpen}
        renewal={selectedRenewal}
        oldLease={leases.find((l) => l.id === selectedRenewal?.leaseId)}
        existingLeasesCount={leases.filter((l) => l.unit === leases.find((old) => old.id === selectedRenewal?.leaseId)?.unit).length}
        onConfirmRenewal={handleConfirmRenewalStepper}
        onConfirmNonRenewal={handleConfirmNonRenewalStepper}
      />

      {/* ── DISCUSS RENEWAL DIALOG ────────────────────────────── */}
      <Dialog open={discussRenewalOpen} onOpenChange={setDiscussRenewalOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Bell className="h-5 w-5 text-primary" /> Renewal Discussion</DialogTitle>
            <DialogDescription>Record discussion notes and update proposed terms for {leases.find(l => l.id === selectedDiscussRenewal?.leaseId)?.tenantName} — {leases.find(l => l.id === selectedDiscussRenewal?.leaseId)?.unit}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1">
              <p><span className="text-muted-foreground">Current Proposed Rent:</span> <span className="font-semibold">QR {selectedDiscussRenewal?.proposedRent?.toLocaleString()}</span></p>
              <p><span className="text-muted-foreground">Proposed Period:</span> <span className="font-semibold">{selectedDiscussRenewal?.proposedPeriod}</span></p>
              <p><span className="text-muted-foreground">Expiry:</span> <span className="font-semibold">{selectedDiscussRenewal?.expiryDate}</span></p>
            </div>
            <Field label="Tenant Response">
              <Select value={discussRenewalForm.tenantResponse} onValueChange={v => setDiscussRenewalForm(f => ({ ...f, tenantResponse: v as any }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="positive">Positive — Likely to renew</SelectItem>
                  <SelectItem value="pending">Pending — Awaiting decision</SelectItem>
                  <SelectItem value="negative">Negative — Likely to vacate</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Discussed Rent (QR) — leave blank to keep proposed">
              <Input type="number" value={discussRenewalForm.discussedRent} onChange={e => setDiscussRenewalForm(f => ({ ...f, discussedRent: e.target.value }))} placeholder={`e.g. ${selectedDiscussRenewal?.proposedRent}`} />
            </Field>
            <Field label="Updated Renewal Period — leave blank to keep proposed">
              <Input value={discussRenewalForm.proposedPeriod} onChange={e => setDiscussRenewalForm(f => ({ ...f, proposedPeriod: e.target.value }))} placeholder="e.g. 12 months" />
            </Field>
            <Field label="Next Follow-Up / Confirmation Date">
              <Input type="date" value={discussRenewalForm.nextFollowUpDate} onChange={e => setDiscussRenewalForm(f => ({ ...f, nextFollowUpDate: e.target.value }))} />
            </Field>
            <Field label="Discussion Notes">
              <Textarea rows={3} value={discussRenewalForm.notes} onChange={e => setDiscussRenewalForm(f => ({ ...f, notes: e.target.value }))} placeholder="Key discussion points, tenant concerns, agreed items..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDiscussRenewalOpen(false)}>Cancel</Button>
            <Button onClick={discussRenewal}><Bell className="mr-2 h-4 w-4" /> Save Discussion</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── ADD VOUCHER DIALOG ────────────────────────────────── */}
      <Dialog open={addVoucherOpen} onOpenChange={setAddVoucherOpen}>
        <DialogContent className="sm:max-w-[550px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Banknote className="h-5 w-5 text-primary" /> Add Voucher</DialogTitle>
            <DialogDescription>Create a financial voucher entry. If PDC, a corresponding PDC record will also be created.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Lease">
              <Select value={addVoucherForm.leaseId} onValueChange={v => {
                const lease = leases.find(l => l.id === v);
                const accounts = getVoucherAccounts(addVoucherForm.name, lease?.unit || "", addVoucherForm.method);
                setAddVoucherForm(f => ({ ...f, leaseId: v, debit: accounts.debit, credit: accounts.credit }));
              }}>
                <SelectTrigger><SelectValue placeholder="Select lease" /></SelectTrigger>
                <SelectContent>{leases.map(l => <SelectItem key={l.id} value={l.id}>{l.tenantName} / {l.unit}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Voucher Type / Name">
              <Select value={addVoucherForm.name} onValueChange={v => {
                const lease = leases.find(l => l.id === addVoucherForm.leaseId);
                const accounts = getVoucherAccounts(v, lease?.unit || "", addVoucherForm.method);
                setAddVoucherForm(f => ({ ...f, name: v, debit: accounts.debit, credit: accounts.credit }));
              }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Receipts Voucher - Rent">Receipts Voucher — Rent</SelectItem>
                  <SelectItem value="Receipt Voucher - Security Deposit">Receipt Voucher — Security Deposit</SelectItem>
                  <SelectItem value="Deposit Voucher - Rent">Deposit Voucher — Rent</SelectItem>
                  <SelectItem value="Rental Income Document">Rental Income Document</SelectItem>
                  <SelectItem value="Payment Voucher">Payment Voucher</SelectItem>
                  <SelectItem value="Cheque Return Voucher">Cheque Return Voucher</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Receipt / Voucher No.">
                <Input value={addVoucherForm.receiptNo} onChange={e => setAddVoucherForm(f => ({ ...f, receiptNo: e.target.value }))} placeholder="Auto-generated if blank" />
              </Field>
              <Field label="Payment Method">
                <Select value={addVoucherForm.method} onValueChange={v => {
                  const lease = leases.find(l => l.id === addVoucherForm.leaseId);
                  const accounts = getVoucherAccounts(addVoucherForm.name, lease?.unit || "", v);
                  setAddVoucherForm(f => ({ ...f, method: v, debit: accounts.debit, credit: accounts.credit }));
                }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PDC">PDC</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                    <SelectItem value="Batch">Batch</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Period (e.g. Jan 2026)">
              <Input value={addVoucherForm.period} onChange={e => setAddVoucherForm(f => ({ ...f, period: e.target.value }))} placeholder="e.g. Jan 2026" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Debit Account (Auto-locked)">
                <Input value={addVoucherForm.debit} readOnly disabled className="bg-muted/60 text-muted-foreground font-medium cursor-not-allowed" />
              </Field>
              <Field label="Credit Account (Auto-locked)">
                <Input value={addVoucherForm.credit} readOnly disabled className="bg-muted/60 text-muted-foreground font-medium cursor-not-allowed" />
              </Field>
            </div>
            <Field label="Amount (QR)">
              <Input type="number" value={addVoucherForm.amount} onChange={e => setAddVoucherForm(f => ({ ...f, amount: e.target.value }))} placeholder="0.00" />
            </Field>
            {(addVoucherForm.method === "PDC" || addVoucherForm.method === "Guarantee Cheque") && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Also Register PDC Entry</p>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={addVoucherForm.createPdc} onChange={e => setAddVoucherForm(f => ({ ...f, createPdc: e.target.checked }))} className="h-4 w-4" />
                    <span className="text-sm">Create PDC record</span>
                  </label>
                </div>
                {addVoucherForm.createPdc && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Field label="Cheque No.">
                      <Input value={addVoucherForm.pdcChequeNo} onChange={e => setAddVoucherForm(f => ({ ...f, pdcChequeNo: e.target.value }))} placeholder="CHQ-001" />
                    </Field>
                    <Field label="Bank">
                      <Input value={addVoucherForm.pdcBank} onChange={e => setAddVoucherForm(f => ({ ...f, pdcBank: e.target.value }))} placeholder="QNB" />
                    </Field>
                    <Field label="Date">
                      <Input type="date" value={addVoucherForm.pdcDate} onChange={e => setAddVoucherForm(f => ({ ...f, pdcDate: e.target.value }))} />
                    </Field>
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddVoucherOpen(false)}>Cancel</Button>
            <Button onClick={addVoucher}><Banknote className="mr-2 h-4 w-4" /> Add Voucher</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── SECURITY DEPOSIT DIALOG ───────────────────────────── */}
      <Dialog open={securityDepositOpen} onOpenChange={setSecurityDepositOpen}>
        <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Record Security Deposit</DialogTitle>
            <DialogDescription>Record security deposit receipt. A voucher and (if PDC) a PDC record will be created automatically.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Lease">
              <Select value={securityDepositForm.leaseId} onValueChange={v => setSecurityDepositForm(f => ({ ...f, leaseId: v }))}>
                <SelectTrigger><SelectValue placeholder="Select lease" /></SelectTrigger>
                <SelectContent>{leases.map(l => <SelectItem key={l.id} value={l.id}>{l.tenantName} / {l.unit} — Deposit: {formatMoney(l.securityDeposit)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (QR)">
                <Input type="number" value={securityDepositForm.amount} onChange={e => setSecurityDepositForm(f => ({ ...f, amount: e.target.value }))} placeholder="0.00" />
              </Field>
              <Field label="Payment Method">
                <Select value={securityDepositForm.method} onValueChange={v => setSecurityDepositForm(f => ({ ...f, method: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="PDC">PDC (Cheque)</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Receipt No.">
              <Input value={securityDepositForm.receiptNo} onChange={e => setSecurityDepositForm(f => ({ ...f, receiptNo: e.target.value }))} placeholder="Auto-generated if blank" />
            </Field>
            {(securityDepositForm.method === "PDC" || securityDepositForm.method === "Guarantee Cheque") && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Field label="Cheque No.">
                  <Input value={securityDepositForm.chequeNo} onChange={e => setSecurityDepositForm(f => ({ ...f, chequeNo: e.target.value }))} />
                </Field>
                <Field label="Bank">
                  <Input value={securityDepositForm.bank} onChange={e => setSecurityDepositForm(f => ({ ...f, bank: e.target.value }))} />
                </Field>
                <Field label="Date">
                  <Input type="date" value={securityDepositForm.chequeDate} onChange={e => setSecurityDepositForm(f => ({ ...f, chequeDate: e.target.value }))} />
                </Field>
              </div>
            )}
            <Field label="Notes">
              <Textarea rows={2} value={securityDepositForm.notes} onChange={e => setSecurityDepositForm(f => ({ ...f, notes: e.target.value }))} placeholder="Any special notes..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSecurityDepositOpen(false)}>Cancel</Button>
            <Button onClick={addSecurityDeposit}><ShieldCheck className="mr-2 h-4 w-4" /> Record Deposit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── START CHECKOUT DIALOG ─────────────────────────────── */}
      <Dialog open={startCheckoutOpen} onOpenChange={setStartCheckoutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><LogOut className="h-5 w-5 text-primary" /> Initiate Non-Renewal & Checkout</DialogTitle>
            <DialogDescription>Open a checkout case for {checkoutWorkflowLease?.tenantName} — {checkoutWorkflowLease?.unit}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Notice Date"><Input type="date" value={startCheckoutForm.noticeDate} onChange={e => setStartCheckoutForm(f => ({ ...f, noticeDate: e.target.value }))} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Move-Out Date"><Input type="date" value={startCheckoutForm.moveOutDate} onChange={e => setStartCheckoutForm(f => ({ ...f, moveOutDate: e.target.value }))} /></Field>
              <Field label="Inspection Date"><Input type="date" value={startCheckoutForm.inspectionDate} onChange={e => setStartCheckoutForm(f => ({ ...f, inspectionDate: e.target.value }))} /></Field>
            </div>
            <Field label="Notes">
              <Textarea rows={2} value={startCheckoutForm.notes} onChange={e => setStartCheckoutForm(f => ({ ...f, notes: e.target.value }))} placeholder="Reason for non-renewal, coordination notes..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStartCheckoutOpen(false)}>Cancel</Button>
            <Button onClick={() => checkoutWorkflowLease && startCheckout(checkoutWorkflowLease)}><LogOut className="mr-2 h-4 w-4" /> Initiate Checkout</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── COMPLETE CHECKOUT DIALOG ──────────────────────────── */}
      <Dialog open={completeCheckoutOpen} onOpenChange={setCompleteCheckoutOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> Check-Out Inspection & Clearances</DialogTitle>
            <DialogDescription>Record final unit condition, deductions and clearance status for settlement.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto pr-2">
            <Field label="Final Condition">
              <Select value={completeCheckoutForm.condition} onValueChange={v => setCompleteCheckoutForm(f => ({ ...f, condition: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Good">Good — Minor cleaning only</SelectItem>
                  <SelectItem value="Repair required">Repair Required</SelectItem>
                  <SelectItem value="Major damage">Major Damage</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Final Electricity Meter"><Input value={completeCheckoutForm.electricityMeter} onChange={e => setCompleteCheckoutForm(f => ({ ...f, electricityMeter: e.target.value }))} placeholder="e.g. 182207" /></Field>
              <Field label="Final Water Meter"><Input value={completeCheckoutForm.waterMeter} onChange={e => setCompleteCheckoutForm(f => ({ ...f, waterMeter: e.target.value }))} placeholder="e.g. 149129" /></Field>
            </div>
            <Field label="Damages / Missing Items">
              <Textarea rows={2} value={completeCheckoutForm.damages} onChange={e => setCompleteCheckoutForm(f => ({ ...f, damages: e.target.value }))} placeholder="Tenant-caused damage, missing items..." />
            </Field>
            <Field label="No. of Photos"><Input type="number" value={completeCheckoutForm.photos} onChange={e => setCompleteCheckoutForm(f => ({ ...f, photos: e.target.value }))} /></Field>
            <div className="rounded-md border p-3 space-y-2">
              <p className="text-sm font-medium">Settlement Deductions (QR)</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Outstanding Rent"><Input type="number" value={completeCheckoutForm.outstandingRent} onChange={e => setCompleteCheckoutForm(f => ({ ...f, outstandingRent: e.target.value }))} /></Field>
                <Field label="Damage Costs"><Input type="number" value={completeCheckoutForm.damagesAmount} onChange={e => setCompleteCheckoutForm(f => ({ ...f, damagesAmount: e.target.value }))} /></Field>
                <Field label="Utility Charges"><Input type="number" value={completeCheckoutForm.utilityCharges} onChange={e => setCompleteCheckoutForm(f => ({ ...f, utilityCharges: e.target.value }))} /></Field>
                <Field label="Other Deductions"><Input type="number" value={completeCheckoutForm.otherDeductions} onChange={e => setCompleteCheckoutForm(f => ({ ...f, otherDeductions: e.target.value }))} /></Field>
              </div>
            </div>
            <div className="rounded-md border p-3 space-y-2">
              <p className="text-sm font-medium">Clearances</p>
              <div className="flex gap-6">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={completeCheckoutForm.financeClearance} onChange={e => setCompleteCheckoutForm(f => ({ ...f, financeClearance: e.target.checked }))} className="h-4 w-4" /> Finance Cleared</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={completeCheckoutForm.utilityClearance} onChange={e => setCompleteCheckoutForm(f => ({ ...f, utilityClearance: e.target.checked }))} className="h-4 w-4" /> Utility Cleared</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={completeCheckoutForm.keysReturned} onChange={e => setCompleteCheckoutForm(f => ({ ...f, keysReturned: e.target.checked }))} className="h-4 w-4" /> Keys Returned</label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompleteCheckoutOpen(false)}>Cancel</Button>
            <Button onClick={() => selectedCheckout && completeCheckout(selectedCheckout)}><ClipboardCheck className="mr-2 h-4 w-4" /> Complete & Generate Settlement</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── ADD PDC DIALOG ────────────────────────────────────── */}
      <Dialog open={addPdcOpen} onOpenChange={setAddPdcOpen}>
        <DialogContent className="sm:max-w-[1000px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Receipt className="h-5 w-5 text-primary" /> Add PDC / Cheque</DialogTitle>
            <DialogDescription>Manually record a post-dated cheque for a lease.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Lease">
              <Select value={pdcLeaseId} onValueChange={setPdcLeaseId}>
                <SelectTrigger><SelectValue placeholder="Select lease" /></SelectTrigger>
                <SelectContent>
                  {leases.map(l => <SelectItem key={l.id} value={l.id}>{l.tenantName} / {l.unit}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="mb-2 text-sm font-semibold">Enter up to 12 PDC rows</p>
              <div className="grid grid-cols-[2fr_2fr_2fr_2fr_3fr_2fr] gap-2 text-xs font-semibold text-muted-foreground mb-2">
                <span>Cheque No.</span>
                <span>Bank</span>
                <span>Maturity</span>
                <span>Amount</span>
                <span>Tenure (Start & End)</span>
                <span>Document</span>
              </div>
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-2">
                {pdcRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-[2fr_2fr_2fr_2fr_3fr_2fr] gap-2 items-center text-sm">
                    <Input
                      value={row.chequeNo}
                      onChange={e => handlePdcRowChange(idx, "chequeNo", e.target.value)}
                      placeholder={`PDC-${idx + 1}`}
                    />
                    <Input
                      value={row.bank}
                      onChange={e => handlePdcRowChange(idx, "bank", e.target.value)}
                      placeholder="Bank"
                    />
                    <Input
                      type="date"
                      value={row.maturityDate}
                      onChange={e => handlePdcRowChange(idx, "maturityDate", e.target.value)}
                    />
                    <Input
                      type="number"
                      value={row.amount}
                      onChange={e => handlePdcRowChange(idx, "amount", e.target.value)}
                      placeholder="Amount"
                    />
                    <div className="flex gap-1">
                      <Input
                        type="date"
                        value={row.tenureStart}
                        onChange={e => handlePdcRowChange(idx, "tenureStart", e.target.value)}
                        title="Start Date"
                      />
                      <Input
                        type="date"
                        value={row.tenureEnd}
                        onChange={e => handlePdcRowChange(idx, "tenureEnd", e.target.value)}
                        title="End Date"
                      />
                    </div>
                    <Input
                      type="file"
                      onChange={e => handlePdcRowChange(idx, "file", e.target.files?.[0]?.name || "")}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="text-sm text-muted-foreground">Leave rows blank to skip them. Only fully completed rows will be saved.</div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddPdcOpen(false)}>Cancel</Button>
            <Button onClick={addManualPdc}><Receipt className="mr-2 h-4 w-4" /> Add PDC</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── PAGE HEADER ───────────────────────────────────────────── */}

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Lease Management</h2>
          <p className="text-muted-foreground">Reservation to lease closure with gates, approvals, handover, inspections and accounting documents.</p>
        </div>
        <Button onClick={() => setRenewalNoticeOpen(true)}>
          <CalendarClock className="mr-2 h-4 w-4" />
          Generate Renewal Notices
          {upcomingRenewals.length > 0 && (
            <span className="ml-2 rounded-full bg-white/20 px-1.5 py-0.5 text-xs font-bold">{upcomingRenewals.length}</span>
          )}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        <Metric label="Reserved Units" value={activeReservations} icon={<Lock className="h-4 w-4 text-blue-600" />} />
        <Metric label="Document Blocks" value={blockedDocuments} icon={<AlertCircle className="h-4 w-4 text-amber-600" />} />
        <Metric label="Ready For Keys" value={readyForKeys} icon={<KeyRound className="h-4 w-4 text-green-600" />} />
        <Metric label="Open Settlements" value={openSettlements} icon={<Wallet className="h-4 w-4 text-red-600" />} />
      </div>

      <Tabs defaultValue="customers" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="customers">Customer Master</TabsTrigger>
          <TabsTrigger value="reservations">Reservations</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="agreement">Agreement Terms</TabsTrigger>
          <TabsTrigger value="signatures">Signatures</TabsTrigger>
          <TabsTrigger value="keys">Keys & Check-In</TabsTrigger>
          <TabsTrigger value="vouchers">Vouchers</TabsTrigger>
          <TabsTrigger value="renewals">Renewals</TabsTrigger>
          <TabsTrigger value="checkout">Checkout</TabsTrigger>
          <TabsTrigger value="audit">Audit Flow</TabsTrigger>
          
        </TabsList>

        <TabsContent value="reservations" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
              <div>
                <CardTitle>Unit Reservation - Lease Module</CardTitle>
                <CardDescription>Reserving a unit locks it from Available to Reserved until conversion, expiry or release.</CardDescription>
              </div>
              <Button onClick={() => setCreateReservationOpen(true)}>
                <Lock className="mr-2 h-4 w-4" /> Create Reservation
              </Button>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Unit", "Tenant", "Valid Until", "Rent", "Status", "Actions"]}
                rows={reservations.map((reservation) => [
                  reservation.unit,
                  reservation.tenantName,
                  <span className={isExpired(reservation.validUntil) && reservation.status === "reserved" ? "text-red-600" : ""}>{reservation.validUntil}</span>,
                  formatMoney(reservation.rent),
                  <StatusBadge key="status" value={reservation.status} />,
                  <div key="actions" className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" disabled={reservation.status !== "reserved"} onClick={() => openCreateLeaseDialog(reservation)}>Create Lease</Button>
                    <Button size="sm" variant="outline" disabled={reservation.status !== "reserved"} onClick={() => openReleaseDialog(reservation)}>Release</Button>
                  </div>,
                ])}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="customers" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
              <div>
                <CardTitle>Customer Master With Duplicate Validation</CardTitle>
                <CardDescription>Duplicate checks run across Qatar ID, passport, CR number, mobile and email before activation.</CardDescription>
              </div>
              <Button onClick={() => setCreateCustomerOpen(true)}>
                <UserPlus className="mr-2 h-4 w-4" /> Add Customer
              </Button>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Customer ID", "Name", "Type", "Primary ID", "Contact", "Status", "Actions"]}
                rows={customers.map((customer) => [
                  <span key="cust-id" className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/50">
                    {customer.customerId || (customer as any).tax_identification_no || "-"}
                  </span>,
                  customer.name,
                  customer.type,
                  customer.qatarId || customer.passport || customer.crNumber || "-",
                  `${customer.mobile || "-"} / ${customer.email || "-"}`,
                  <StatusBadge key="status" value={customer.status} />,
                  <div key="actions" className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => {
                      setViewCustomerData(customer as any);
                      setViewCustomerOpen(true);
                    }}>View</Button>
                    <Button size="sm" variant="outline" onClick={() => {
                      setEditCustomerData(customer as any);
                      setCustomerForm({
                        name: customer.name,
                        type: customer.type,
                        qatarId: customer.qatarId || "",
                        passport: customer.passport || "",
                        crNumber: customer.crNumber || "",
                        nationality: (customer as any).nationality || "",
                        mobile: customer.mobile || "",
                        email: customer.email || "",
                        permanentAddress: (customer as any).permanentAddress || "",
                        localAddress: (customer as any).localAddress || "",
                        authorizedSignatory: (customer as any).authorizedSignatory || "",
                        emergencyContact: (customer as any).emergencyContact || "",
                        employerInfo: (customer as any).employerInfo || "",
                      });
                      setEditCustomerOpen(true);
                    }}>Edit</Button>
                  </div>,
                ])}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documents">
          <Card>
            <CardHeader>
              <CardTitle>Document Verification & Approval</CardTitle>
              <CardDescription>Mandatory documents must be verified before the lease can move beyond document gates.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Customer", "Document", "Mandatory", "Expiry", "Status", "Reviewer", "Actions"]}
                rows={documents.map((document) => {
                  const customer = customers.find((item) => item.id === document.customerId);
                  return [
                    customer?.name || "-",
                    document.name,
                    document.mandatory ? "Yes" : "No",
                    document.expiryDate || "-",
                    <div key="status" className="flex items-center gap-2">
                      <StatusBadge value={document.status} />
                      {document.file && <span className="text-xs text-muted-foreground">({document.file})</span>}
                    </div>,
                    document.reviewer || "-",
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDocId(document.id); setUploadDocForm({ file: "", fileName: "", remarks: "" }); setUploadDocOpen(true); }}>Upload</Button>
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDocId(document.id); setVerifyDocForm({ status: "verified", expiryDate: "", remarks: "" }); setVerifyDocOpen(true); }}>Verify</Button>
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDocId(document.id); setVerifyDocForm({ status: "info_required", expiryDate: "", remarks: "" }); setVerifyDocOpen(true); }}>Need Info</Button>
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDocId(document.id); setVerifyDocForm({ status: "rejected", expiryDate: "", remarks: "" }); setVerifyDocOpen(true); }}>Reject</Button>
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="agreement">
          <Card>
            <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
              <div>
                <CardTitle>Lease Agreement Terms & Payment Schedule Rules</CardTitle>
                <CardDescription>Agreement data now includes payment frequency, PDC count, grace/penalty terms, maintenance, utilities, parking, special clauses and notice period.</CardDescription>
              </div>
              <Button onClick={() => setCreateLeaseOpen(true)}>
                <FileSignature className="mr-2 h-4 w-4" /> Create Lease
              </Button>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Lease", "Rent / Frequency", "PDCs", "Grace / Penalty", "Responsibilities", "Facilities / Clauses", "Renewal Notice", "Actions"]}
                rows={leases.map((lease) => [
                  `${lease.tenantName} / ${lease.unit}`,
                  `${formatMoney(lease.monthlyRent)} / ${lease.paymentFrequency.replace("_", " ")}`,
                  `${lease.pdcCount} cheques`,
                  `${lease.gracePeriodDays} days / ${lease.penalties}`,
                  `Maintenance: ${lease.maintenanceResponsibility}; Utilities: ${lease.utilityResponsibility}`,
                  `${lease.parkingDetails}; ${lease.specialConditions}`,
                  `${lease.noticePeriodDays} days`,
                  <div key="actions" className="flex justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedLeaseForTerms(lease.id);
                        setAgreementTermsForm({
                          paymentFrequency: lease.paymentFrequency,
                          pdcCount: lease.pdcCount,
                          gracePeriodDays: lease.gracePeriodDays,
                          penalties: lease.penalties,
                          maintenanceResponsibility: lease.maintenanceResponsibility,
                          utilityResponsibility: lease.utilityResponsibility,
                          parkingDetails: lease.parkingDetails,
                          specialConditions: lease.specialConditions,
                          noticePeriodDays: lease.noticePeriodDays,
                        });
                        setEditTermsOpen(true);
                      }}
                    >
                      Edit Terms
                    </Button>
                  </div>
                ])}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="signatures">
          <Card>
            <CardHeader>
              <CardTitle>Lease Signature & Collection Workflow</CardTitle>
              <CardDescription>Actions are gated by document verification, collection receipt and landlord signature.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Lease", "Tenant", "Period", "Deposit", "Status", "Signature Package", "Actions"]}
                rows={leases.map((lease) => {
                  const docsVerified = documents.filter((item) => item.customerId === lease.customerId && item.mandatory).every((item) => item.status === "verified");
                  return [
                    `${lease.property} / ${lease.unit}`,
                    lease.tenantName,
                    `${showDate(lease.startDate)} to ${showDate(lease.endDate)}`,
                    formatMoney(lease.securityDeposit),
                    <StatusBadge key="status" value={lease.status} />,
                    `Agreement: ${lease.signedDocument || "-"}; shared: ${lease.sharedWithTenant ? "Yes" : "No"}`,
                    <div key="actions" className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => downloadLeaseAgreement(lease)}><Download className="mr-2 h-4 w-4" />Download Agreement</Button>
                      <Button size="sm" variant="outline" onClick={() => { setSignatureWorkflowLease(lease); setUploadAgreementForm({ file: "", fileName: "", remarks: "" }); setUploadAgreementOpen(true); }}><Upload className="mr-2 h-4 w-4" />Upload Agreement</Button>
                      <Button size="sm" variant="outline" disabled={lease.collectionCompleted} title={lease.collectionCompleted ? "Collection already recorded — cannot re-collect" : undefined} onClick={() => {
                        setSignatureWorkflowLease(lease);
                        const count = lease.pdcCount || 12;
                        const totalRent = (lease.monthlyRent || 0) * (lease.pdcCount || 12);
                        const regAmt = lease.monthlyRent || 0;
                        const firstDate = new Date(lease.startDate || today);
                        const generated = Array.from({ length: count }, (_, i) => {
                          let amount = regAmt;
                          if (i === count - 1 && count > 1) {
                            amount = Math.max(0, totalRent - regAmt * (count - 1));
                          }
                          const chequeStartDate = addDays(firstDate, i * 30);
                          const chequeEndDate = addDays(new Date(chequeStartDate), 29);
                          return {
                            chequeNo: `PDC-${lease.unit.replace(/\W/g, "")}-${String(i + 1).padStart(3, "0")}`,
                            bank: "QNB",
                            date: chequeStartDate,
                            amount,
                            period: `Cheque ${i + 1} of ${count}`,
                            tenureStart: chequeStartDate,
                            tenureEnd: chequeEndDate,
                            file: "",
                          };
                        });
                        setCollectForm({
                          paymentMode: "PDC",
                          chequeBank: "QNB",
                          payerName: lease.tenantName,
                          depositAmount: String(lease.securityDeposit),
                          depositMode: "Cash",
                          depositChequeNo: "",
                          depositChequeBank: "",
                          agencyCommission: "",
                          adminCharges: "",
                          utilityDeposit: "",
                          cashierName: "",
                          notes: "",
                          receiptFile: "",
                          pdcCount: count,
                          startDate: lease.startDate,
                          endDate: lease.endDate,
                          firstChequeDate: lease.startDate,
                          chequeIntervalDays: 30,
                          regularChequeAmount: String(lease.monthlyRent),
                          customCheques: generated,
                        });
                        setCollectOpen(true);
                      }}>{lease.collectionCompleted ? <><Lock className="mr-1 h-3 w-3" />Collected</> : "Collect"}</Button>
                      <Button size="sm" variant="outline" className="text-primary border-primary/50 gap-1" onClick={() => {
                        const leasePdcs = pdcs.filter(p => p.leaseId === lease.id);
                        const leaseVouchers = vouchers.filter(v => v.leaseId === lease.id);
                        const pdcTot = leasePdcs.reduce((s, p) => s + p.amount, 0) || (lease.monthlyRent * (lease.pdcCount || 12));
                        const totalCol = pdcTot + lease.securityDeposit;
                        const rec: TenantReceiptDetails = {
                          receiptNo: `REC-${lease.id.toUpperCase()}`,
                          acknowledgementNo: `ACK-${lease.id.toUpperCase()}`,
                          date: lease.startDate || today.toISOString().split("T")[0],
                          tenantName: lease.tenantName,
                          tenantPhone: (lease as any).phone || "",
                          tenantEmail: (lease as any).email || "",
                          tenantQid: (lease as any).qatarId || "",
                          propertyName: lease.property,
                          unitRef: lease.unit,
                          leaseNo: `LES-${lease.id.toUpperCase()}`,
                          leaseStartDate: lease.startDate,
                          leaseEndDate: lease.endDate,
                          monthlyRent: lease.monthlyRent,
                          totalContractRent: pdcTot,
                          depositAmount: lease.securityDeposit,
                          depositMode: "Cash / PDC",
                          pdcCount: leasePdcs.length || lease.pdcCount || 12,
                          pdcs: leasePdcs.length > 0 ? leasePdcs.map((p, idx) => ({
                            chequeNo: p.chequeNo,
                            bank: p.bank,
                            date: p.date,
                            amount: p.amount,
                            period: p.period || ((p as any).tenureStart && (p as any).tenureEnd ? `${(p as any).tenureStart} to ${(p as any).tenureEnd}` : `Cheque ${idx + 1}`),
                            tenureStart: (p as any).tenureStart || addDays(new Date(lease.startDate || today), idx * 30),
                            tenureEnd: (p as any).tenureEnd || addDays(new Date(lease.startDate || today), idx * 30 + 29),
                          })) : Array.from({ length: lease.pdcCount || 12 }, (_, i) => ({
                            chequeNo: `PDC-${lease.unit.replace(/\W/g, "")}-${String(i + 1).padStart(3, "0")}`,
                            bank: "QNB",
                            date: addDays(new Date(lease.startDate || today), i * 30),
                            amount: i === (lease.pdcCount || 12) - 1 ? Math.max(0, pdcTot - lease.monthlyRent * ((lease.pdcCount || 12) - 1)) : lease.monthlyRent,
                            period: `${addDays(new Date(lease.startDate || today), i * 30)} to ${addDays(new Date(lease.startDate || today), i * 30 + 29)}`,
                            tenureStart: addDays(new Date(lease.startDate || today), i * 30),
                            tenureEnd: addDays(new Date(lease.startDate || today), i * 30 + 29),
                          })),
                          vouchers: leaseVouchers.map(v => ({
                            receiptNo: v.receiptNo,
                            name: v.name,
                            amount: v.amount,
                            method: v.method,
                            debit: v.debit,
                            credit: v.credit,
                          })),
                          totalCollected: totalCol,
                          cashierName: "Finance Cashier",
                          notes: "Official receipt acknowledged for lease security deposit and rent PDC schedule.",
                        };
                        setReceiptModalData(rec);
                        setReceiptModalOpen(true);
                      }}>
                        <Receipt className="h-3.5 w-3.5" /> View Receipt
                      </Button>
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="keys" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Key Issue, Handover & Check-In</CardTitle>
              <CardDescription>No key issue is allowed unless collection is complete and the lease is fully signed.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Lease", "Status", "Key Notice", "Handover", "Check-In", "Actions"]}
                rows={leases.map((lease) => {
                  const notice = keyNotices.find((item) => item.leaseId === lease.id);
                  const handover = handovers.find((item) => item.leaseId === lease.id);
                  const checkIn = inspections.find((item) => item.leaseId === lease.id && item.type === "check_in");
                  return [
                    `${lease.tenantName} / ${lease.unit}`,
                    <StatusBadge key="status" value={lease.status} />,
                    notice ? (
                      <div key="notice" className="flex flex-col gap-1">
                        <StatusBadge value={notice.status} />
                        {notice.handoverAt && <span className="text-xs text-muted-foreground">{notice.handoverAt} {notice.handoverTime}</span>}
                      </div>
                    ) : "-",
                    handover ? (
                      <div key="handover" className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-100 rounded-full px-2 py-0.5 w-fit">✅ Handed Over</span>
                        <span className="text-xs text-muted-foreground">{handover.keys}× {handover.keyType || "keys"} · {handover.accessCards} cards</span>
                        {handover.handoverAt && <span className="text-xs text-muted-foreground">{handover.handoverAt}</span>}
                      </div>
                    ) : "-",
                    checkIn ? (
                      <div key="checkin" className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-100 rounded-full px-2 py-0.5 w-fit">🏠 Checked In</span>
                        <span className="text-xs text-muted-foreground">{checkIn.condition} · {checkIn.photos} photos</span>
                      </div>
                    ) : "-",
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setKeysWorkflowLease(lease); setKeyNotifyForm({ handoverAt: addDays(today, 1), handoverTime: "10:00", recipients: ["Tenant", "Property Manager", "Concerned Property Staff", "Security", "Maintenance"], authorizedCollector: lease.tenantName, keysSummary: "2 metal keys, 2 access cards, 1 parking remote", staffContact: "Property Manager - +974 4400 2200", outstandingRequirements: "None", note: "" }); setKeyNotifyOpen(true); }}>Notify</Button>
                      {handover ? (
                        <Button size="sm" variant="outline" className="border-green-300 text-green-700 hover:bg-green-50" onClick={() => { setSelectedHandover(handover); setHandoverViewOpen(true); }}>View</Button>
                      ) : null}
                      <Button size="sm" variant="outline" onClick={() => {
                        setKeysWorkflowLease(lease);
                        setHandoverActiveTab("details");
                        setHandoverForm({
                          handoverAt: notice?.handoverAt || addDays(today, 1),
                          handoverTime: notice?.handoverTime || "10:00",
                          keys: "2",
                          keyType: "Metal door keys",
                          accessCards: "2",
                          parkingRemotes: "1",
                          parkingDeviceDetails: "Remote for covered parking bay",
                          electricityMeterReading: handover?.electricityMeterReading || "",
                          waterMeterReading: handover?.waterMeterReading || "",
                          issuedBy: "Property Manager",
                          collectorName: notice?.authorizedCollector || lease.tenantName,
                          collectorIdNumber: "",
                          unitCondition: "Good",
                          cleanliness: "Clean",
                          acWorking: true,
                          plumbingOk: true,
                          electricalOk: true,
                          doorsWindowsOk: true,
                          idVerified: true,
                          photosTaken: "6",
                          handoverPhotos: "",
                          checklistDocument: "",
                          assetChecklist: "",
                          financeConfirmed: false,
                          propertyManagerConfirmed: true,
                          tenantConfirmed: false,
                          tenantAcknowledgement: "Tenant acknowledged receipt of keys and access items.",
                          note: "",
                        });
                        setCheckInForm({
                          condition: "Good",
                          furnitureCondition: "Good",
                          fixturesCondition: "Good",
                          wallFloorCeilingCondition: "Good",
                          acCondition: "Operational",
                          electricityMeter: handover?.electricityMeterReading || "",
                          waterMeter: handover?.waterMeterReading || "",
                          damages: "",
                          pendingMaintenance: "",
                          photos: "8",
                          note: "",
                        });
                        setHandoverOpen(true);
                      }}>Handover & Check-In</Button>
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="renewals" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Lease Renewal Notification & Process</CardTitle>
              <CardDescription>The system detects leases within 60 days of expiry and tracks tenant response.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Lease", "Expiry", "Recipients", "Proposed Terms", "Last Confirmation", "Obligations", "Status", "Actions"]}
                rows={renewals.map((renewal) => {
                  const lease = leases.find((item) => item.id === renewal.leaseId);
                  return [
                    lease ? `${lease.tenantName} / ${lease.unit}` : "-",
                    lease?.endDate || "-",
                    renewal.recipients,
                    `${renewal.proposedPeriod}; ${formatMoney(renewal.proposedRent)}; ${renewal.revisedTerms}`,
                    renewal.lastConfirmationDate,
                    renewal.outstandingObligations,
                    <StatusBadge key="status" value={renewal.status} />,
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDiscussRenewal(renewal); setDiscussRenewalForm({ discussedRent: String(renewal.proposedRent), proposedPeriod: renewal.proposedPeriod, tenantResponse: "pending", notes: "", nextFollowUpDate: renewal.lastConfirmationDate }); setDiscussRenewalOpen(true); }}>Discuss</Button>
                      <Button size="sm" variant="outline" onClick={() => openRenewalModal(renewal)}>Renew</Button>
                      {lease && <Button size="sm" variant="outline" onClick={() => { setCheckoutWorkflowLease(lease); setStartCheckoutForm({ noticeDate: today.toISOString().split("T")[0], moveOutDate: lease.endDate, inspectionDate: addDays(new Date(lease.endDate), -3), outstandingCharges: "Pending finance confirmation", utilityClearanceRequirements: "Final utility clearance required before checkout closure", keyReturnRequirements: "Return all keys, access cards, parking remotes and property items", notes: "", missingItems: "", cleaningCharges: "0", restorationCharges: "0" }); setStartCheckoutOpen(true); }}>Non-Renew</Button>}
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="checkout" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Non-Renewal, Check-Out & Security Deposit Settlement</CardTitle>
              <CardDescription>Final inspection, finance clearance, key return and settlement close the lease and release the unit.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <DataTable
                columns={["Lease", "Notice", "Move-Out / Inspection", "Clearances", "Comparison", "Status", "Actions"]}
                rows={checkouts.map((checkout) => {
                  const lease = leases.find((item) => item.id === checkout.leaseId);
                  return [
                    lease ? `${lease.tenantName} / ${lease.unit}` : "-",
                    checkout.noticeDate,
                    `${checkout.moveOutDate} / ${checkout.inspectionDate}`,
                    `Finance ${checkout.financeClearance ? "OK" : "Pending"}, Utility ${checkout.utilityClearance ? "OK" : "Pending"}, Keys ${checkout.keysReturned ? "Returned" : "Pending"}`,
                    checkout.comparisonSummary,
                    <StatusBadge key="status" value={checkout.status} />,
                    <Button key="action" size="sm" variant="outline" onClick={() => { setSelectedCheckout(checkout); setCompleteCheckoutForm({ condition: "Repair required", electricityMeter: "", waterMeter: "", damages: "", missingItems: "", cleaningCharges: "0", restorationCharges: "0", outstandingRent: "0", damagesAmount: "650", utilityCharges: "220", otherDeductions: "0", photos: "12", checkoutPhotos: "", checkoutReportFile: "", handoverConditionSummary: "", finalConditionSummary: "", financeClearance: false, utilityClearance: false, keysReturned: false, unitDisposition: "Vacant - Under Maintenance" as any }); setCompleteCheckoutOpen(true); }} disabled={checkout.status === "ready_for_settlement" || checkout.status === "closed"}>Complete Inspection</Button>,
                  ];
                })}
              />
              <DataTable
                columns={["Lease", "Deposit", "Deductions", "Refund", "Approval", "Actions"]}
                rows={settlements.map((settlement) => {
                  const lease = leases.find((item) => item.id === settlement.leaseId);
                  const deductions = settlement.outstandingRent + settlement.damages + settlement.utilityCharges + settlement.otherDeductions;
                  const refund = settlement.depositReceived - deductions;
                  return [
                    lease ? `${lease.tenantName} / ${lease.unit}` : "-",
                    formatMoney(settlement.depositReceived),
                    formatMoney(deductions),
                    formatMoney(refund),
                    <StatusBadge key="status" value={settlement.approval} />,
                    <Button key="action" size="sm" variant="outline" disabled={settlement.approval === "paid"} onClick={() => approveSettlement(settlement)}>Approve & Pay</Button>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="vouchers">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Detailed Voucher Accounting</CardTitle>
                  <CardDescription>Named financial documents model rent receipt, deposit, PDC clearance, cheque return, rental income and settlement. Vouchers posted here are automatically synced to Finance.</CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => { setSecurityDepositForm(f => ({ ...f, leaseId: leases[0]?.id || "" })); setSecurityDepositOpen(true); }}>
                    <ShieldCheck className="mr-2 h-4 w-4" /> Security Deposit
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => {
                    setPdcLeaseId(leases[0]?.id || "");
                    setPdcRows(Array.from({ length: 12 }, () => ({ chequeNo: "", bank: "", amount: "", maturityDate: today.toISOString().split("T")[0], tenureStart: "", tenureEnd: "", file: "" })));
                    setAddPdcOpen(true);
                  }}>
                    <Receipt className="mr-2 h-4 w-4" /> Add PDC(s)
                  </Button>
                  <Button size="sm" onClick={() => { setAddVoucherForm(f => ({ ...f, leaseId: leases[0]?.id || "" })); setAddVoucherOpen(true); }}>
                    <Banknote className="mr-2 h-4 w-4" /> Add Voucher
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Voucher / Receipt", "Lease", "Method / Period", "Debit", "Credit", "Amount", "Status", "Actions"]}
                rows={vouchers.map((voucher) => {
                  const lease = leases.find((item) => item.id === voucher.leaseId);
                  return [
                    `${voucher.name} / ${voucher.receiptNo || "-"}`,
                    lease ? `${lease.tenantName} / ${lease.unit}` : voucher.leaseId,
                    `${voucher.method || "-"} / ${voucher.period || "-"}`,
                    voucher.debit,
                    voucher.credit,
                    formatMoney(voucher.amount),
                    <StatusBadge key="status" value={voucher.status} />,
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" disabled={voucher.status !== "draft"} onClick={async () => {
                        setVouchers((items) => items.map((item) => item.id === voucher.id ? { ...item, status: "posted" } : item));
                        try {
                          const { db } = await import("@/lib/db");
                          await db.from("fin_vouchers").insert({
                            voucher_number: voucher.receiptNo || voucher.id,
                            voucher_date: today.toISOString().split("T")[0],
                            voucher_type: voucher.name.includes("Deposit") ? "Deposit" : voucher.name.includes("Payment") ? "Payment" : "Receipt",
                            reference_no: voucher.period,
                            description: `${voucher.name} | ${voucher.debit} -> ${voucher.credit}`,
                            total_amount: voucher.amount,
                            status: "Posted",
                            posted_at: new Date().toISOString(),
                          });
                        } catch (e) {
                          console.warn("Posting to DB finance failed:", e);
                        }
                      }}>Post</Button>
                      <Button size="sm" variant="outline" disabled={voucher.status === "draft" || voucher.status === "shared"} onClick={() => setVouchers((items) => items.map((item) => item.id === voucher.id ? { ...item, status: "shared" } : item))}>Share</Button>
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>SRS Workflow & Audit History</CardTitle>
              <CardDescription>Each stage records responsible department, input, approval, system status and output for future reference and audit.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Date", "Stage", "Owner", "Input", "Approval", "Status", "Output", "Actions"]}
                rows={auditEvents.map((event) => [
                  event.at,
                  event.stage,
                  event.owner,
                  event.input,
                  event.approval,
                  <StatusBadge key="status" value={event.status} />,
                  event.output,
                  (event.status === "pending_approval" || (event.stage === "Property Manager Handoff" && event.status !== "approved")) ? (
                    <Button
                      size="sm"
                      className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-medium gap-1 shadow-xs"
                      onClick={() => handleApproveHandoff(event)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve Lease
                    </Button>
                  ) : event.status === "approved" ? (
                    <Badge variant="outline" className="text-[10px] text-emerald-700 bg-emerald-50 border-emerald-300">
                      Approved
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground text-[11px]">—</span>
                  ),
                ])}
              />
            </CardContent>
          </Card>
        </TabsContent>

        
      </Tabs>

      {/* Official Tenant Receipt Modal */}
      <ReceiptModal
        open={receiptModalOpen}
        onOpenChange={setReceiptModalOpen}
        data={receiptModalData}
      />
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-1">
          <CardTitle className="text-[10px] sm:text-xs font-medium uppercase text-muted-foreground">{label}</CardTitle>
          {icon}
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-xl sm:text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}

function LifecycleRail() {
  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-2 p-4 md:grid-cols-5 lg:grid-cols-10 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        {leaseLifecycleSteps.map((step, index) => (
          <div key={step.code} className="rounded-md border bg-background p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
              {index < 4 ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <ClockIcon index={index} />}
            </div>
            <p className="text-sm font-medium">{step.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{step.owner}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ClockIcon({ index }: { index: number }) {
  if (index < 7) return <CalendarClock className="h-4 w-4 text-amber-600" />;
  return <ClipboardCheck className="h-4 w-4 text-slate-500" />;
}

function MasterCard({ title, icon, items }: { title: string; icon: React.ReactNode; items: { label: string; value: string; description?: string }[] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">{icon}{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.map((item) => (
          <div key={item.value} className="rounded-md border p-2">
            <div className="text-sm font-medium">{item.label}</div>
            {item.description && <div className="text-xs text-muted-foreground">{item.description}</div>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function StatusBadge({ value }: { value: string }) {
  const normalized = value.replace(/_/g, " ");
  const tone =
    value.includes("verified") || value.includes("active") || value.includes("sent") || value.includes("posted") || value.includes("paid")
      ? "border-green-200 bg-green-50 text-green-700"
      : value.includes("pending") || value.includes("awaiting") || value.includes("draft") || value.includes("reserved")
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : value.includes("rejected") || value.includes("blocked") || value.includes("duplicate") || value.includes("expired")
          ? "border-red-200 bg-red-50 text-red-700"
          : "border-slate-200 bg-slate-50 text-slate-700";
  return <Badge variant="outline" className={`capitalize ${tone}`}>{normalized}</Badge>;
}

function DataTable({ columns, rows }: { columns: string[]; rows: React.ReactNode[][] }) {
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 20;
  const totalPages = Math.ceil(rows.length / ITEMS_PER_PAGE);
  const paginatedRows = rows.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b bg-muted/30">
            <tr>
              {columns.map((column) => (
                <th key={column} className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground last:text-right">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length} className="px-4 py-8 text-center text-muted-foreground">No records yet.</td></tr>
            ) : paginatedRows.map((row, rowIndex) => (
              <tr key={rowIndex} className="align-middle">
                {row.map((cell, cellIndex) => (
                  <td key={`${rowIndex}-${cellIndex}`} className="px-4 py-3 last:text-right">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <Pagination>
          <PaginationContent>
            <PaginationItem><PaginationPrevious href="#" onClick={(e) => { e.preventDefault(); setPage(p => Math.max(1, p - 1)); }} className={page === 1 ? "pointer-events-none opacity-50" : ""} /></PaginationItem>
            {[...Array(totalPages)].map((_, i) => (<PaginationItem key={i}><PaginationLink href="#" onClick={(e) => { e.preventDefault(); setPage(i + 1); }} isActive={page === i + 1}>{i + 1}</PaginationLink></PaginationItem>))}
            <PaginationItem><PaginationNext href="#" onClick={(e) => { e.preventDefault(); setPage(p => Math.min(totalPages, p + 1)); }} className={page === totalPages ? "pointer-events-none opacity-50" : ""} /></PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
