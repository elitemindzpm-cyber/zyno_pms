import { showDate } from "@/lib/date-utils";
import { updateUnitForLease } from "@/lib/unit-lookup";
import { closeLeaseInDb } from "@/lib/lease-close";
import { kvStore } from "@/lib/kv-store";
import { createFileRoute } from "@tanstack/react-router";
import { createReservation as persistReservation, scheduleReservationExpiryNotification } from "@/lib/reservationService";
import { checkExpiringReservationsAndNotify } from "@/lib/notificationService";
import { useAppData } from "@/lib/app-data-context";
import { useMemo, useState } from "react";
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
import { db } from "@/lib/db";
import { postVoucherWithLines } from "@/lib/finance/voucher-persist";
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
  UserPlus,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  customerIdentityMasters,
  collectionTypeMasters,
  documentVerificationMasters,
  keyHandoverMasters,
  leaseLifecycleSteps,
  leaseStatusMasters,
  pdcStatusMasters,
  reservationStatusMasters,
  securitySettlementMasters,
  unitDispositionMasters,
  voucherDocumentMasters,
} from "@/lib/reference-data";
import { ReceiptModal, type TenantReceiptDetails } from "@/components/receipt-modal";
import { toast } from "sonner";
import { LeaseRenewalStepperModal, type RenewalSubmitData } from "@/components/lease-renewal-stepper-modal";

export const Route = createFileRoute("/leasing/create")({
  component: LeasingPage,
});

// Aligned with DB CHECK constraint — all lowercase
type ReservationStatus = "reserved" | "converted" | "expired" | "released";
type CustomerStatus = "draft" | "active" | "duplicate" | "inactive";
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
  | "expiring"
  | "checkout"
  | "terminated"
  | "closed";
type PdcStatus = "received" | "deposited" | "cleared" | "returned" | "replaced" | "cancelled";
type SettlementApproval = "draft" | "pending_approval" | "approved" | "paid" | "rejected";
type CollectionType = "advance_rent" | "pdc" | "security_deposit" | "agency_commission" | "admin_charge" | "utility_deposit" | "other";

type Unit = {
  id: string;
  property: string;
  unit: string;
  status: "Available" | "Reserved" | "Occupied" | "Vacant - Under Maintenance";
  rent: number;
};

type Customer = {
  customerId?: string;
  id: string;
  name: string;
  type: "individual" | "company";
  qatarId: string;
  passport: string;
  crNumber: string;
  nationality: string;
  mobile: string;
  email: string;
  permanentAddress: string;
  localAddress: string;
  authorizedSignatory: string;
  emergencyContact: string;
  employerInfo: string;
  status: CustomerStatus;
};

type Reservation = {
  customerId?: string;
  id: string;
  property: string;
  unit: string;
  tenantName: string;
  agent: string;
  agentContact: string;
  startDate: string;
  endDate: string;
  proposedLeasePeriod: string;
  validUntil: string;
  rent: number;
  status: ReservationStatus;
  remarks: string;
};

type TenantDocument = {
  id: string;
  customerId: string;
  name: string;
  mandatory: boolean;
  status: VerificationStatus;
  issueDate: string;
  expiryDate: string;
  reviewer: string;
  remarks: string;
  file?: string;
  fileUrl?: string;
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
  paymentFrequency: "monthly" | "quarterly" | "half_yearly" | "yearly";
  gracePeriodDays: number;
  penalties: string;
  maintenanceResponsibility: string;
  utilityResponsibility: string;
  parkingDetails: string;
  specialConditions: string;
  noticePeriodDays: number;
  renewalTerms?: string;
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
  payerName?: string;
  tenantName?: string;
  unit?: string;
  property?: string;
  period?: string;
  tenureStart?: string;
  tenureEnd?: string;
  status: PdcStatus;
  file?: string;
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
  meterInfo: string;
  acknowledged: boolean;
  issuedBy: string;
  collectorName?: string;
  tenantAcknowledgement?: string;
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
  chillerMeterReading?: string;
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
  noticeSubmissionDate?: string;
  nonRenewalNotice?: string;
  moveOutDate: string;
  inspectionDate: string;
  comparisonSummary: string;
  outstandingCharges?: string;
  keyReturnRequirements?: string;
  utilityClearanceRequirements?: string;
  unreturnedItemsCharges?: number;
  cleaningCharges?: number;
  restorationCharges?: number;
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
  agencyCommissionDeduction?: number;
  adminChargesDeduction?: number;
  unreturnedItemsCharges?: number;
  cleaningRestorationCharges?: number;
  otherDeductions: number;
  refundableBalance?: number;
  unitDisposition?: string;
  approval: SettlementApproval;
  rejectionReason?: string;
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
  payerName?: string;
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

const today = new Date("2026-07-16");

const initialUnits: Unit[] = [
  { id: "u1", property: "Old Salata - Residence No:23", unit: "AAA - GF2", status: "Available", rent: 5500 },
  { id: "u2", property: "Old Salata - Residence No:23", unit: "AAA - Flat16", status: "Occupied", rent: 5100 },
  { id: "u3", property: "Old Salata - Residence No:13", unit: "Old Salata 2 - Flat04", status: "Available", rent: 4300 },
  { id: "u4", property: "Old Salata - Residence No:23", unit: "AAA - Flat21", status: "Occupied", rent: 6400 },
];

const initialCustomers: Customer[] = [
  {
    id: "c1",
    name: "Mr. Hafeez Shaik",
    type: "individual",
    qatarId: "QID-28475630123",
    passport: "P9823114",
    crNumber: "",
    nationality: "Indian",
    mobile: "+974 5511 2200",
    email: "hafeez@example.com",
    permanentAddress: "Chennai, India",
    localAddress: "Old Salata, Doha, Qatar",
    authorizedSignatory: "",
    emergencyContact: "+974 5511 9900 (Spouse)",
    employerInfo: "ABC Contracting WLL",
    status: "active",
  },
  {
    id: "c2",
    name: "M/S. Al Ameen Real Estate",
    type: "company",
    qatarId: "",
    passport: "",
    crNumber: "CR-779214",
    nationality: "Qatari",
    mobile: "+974 4477 8800",
    email: "accounts@alameen.qa",
    permanentAddress: "",
    localAddress: "West Bay, Doha, Qatar",
    authorizedSignatory: "Mr. Khalid Al Ameen",
    emergencyContact: "+974 4477 9900",
    employerInfo: "Al Ameen Real Estate LLC",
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
    agentContact: "+974 5566 7788",
    startDate: "2026-08-01",
    endDate: "2027-07-31",
    proposedLeasePeriod: "12 months",
    validUntil: "2026-07-22",
    rent: 5500,
    status: "reserved",
    remarks: "Awaiting QID and salary certificate",
  },
];

const initialDocuments: TenantDocument[] = [
  { id: "d1", customerId: "c1", name: "Qatar ID", mandatory: true, status: "verified", issueDate: "2021-04-10", expiryDate: "2027-04-20", reviewer: "Leasing Dept", remarks: "" },
  { id: "d2", customerId: "c1", name: "Passport copy", mandatory: true, status: "verified", issueDate: "2019-12-01", expiryDate: "2029-12-10", reviewer: "Leasing Dept", remarks: "" },
  { id: "d3", customerId: "c1", name: "Security deposit proof", mandatory: true, status: "pending", issueDate: "", expiryDate: "", reviewer: "", remarks: "Cashier receipt pending" },
  { id: "d4", customerId: "c2", name: "Commercial Registration", mandatory: true, status: "verified", issueDate: "2021-01-15", expiryDate: "2026-12-31", reviewer: "Leasing Dept", remarks: "" },
  { id: "d5", customerId: "c2", name: "Computer Card", mandatory: true, status: "info_required", issueDate: "", expiryDate: "2026-10-10", reviewer: "Leasing Dept", remarks: "Need renewed copy" },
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
];

const initialPdcs: Pdc[] = [
  { id: "p1", leaseId: "l1", chequeNo: "CHQ-1001", bank: "QNB", date: "2026-08-01", amount: 5600, payerName: "Mr. Hafeez Shaik", period: "Aug 2026", status: "received" },
  { id: "p2", leaseId: "l1", chequeNo: "CHQ-1002", bank: "QNB", date: "2026-09-01", amount: 5600, payerName: "Mr. Hafeez Shaik", period: "Sep 2026", status: "received" },
  { id: "p3", leaseId: "l2", chequeNo: "CHQ-2001", bank: "Doha Bank", date: "2026-08-01", amount: 5500, payerName: "M/S. Al Ameen Real Estate", period: "Aug 2026", status: "deposited" },
];

const initialVouchers: Voucher[] = [
  { id: "v1", leaseId: "l1", name: "Receipts Voucher - Rent", receiptNo: "RV-2025-1001", method: "PDC", period: "Oct 2025 - Sep 2026", debit: "PDC In Hand", credit: "Customer(PDC)-AAA Flat16", amount: 67200, status: "posted" },
  { id: "v2", leaseId: "l1", name: "Receipts Voucher - Deposit", receiptNo: "RV-2025-1002", method: "Cash", period: "Security deposit", debit: "Cash In Hand", credit: "Security Deposit Liability", amount: 5100, status: "posted" },
  { id: "v3", leaseId: "l1", name: "Rental Income Doc", receiptNo: "RID-2025-1001", method: "Batch", period: "Oct 2025", debit: "Receivable-AAA Flat16", credit: "Rental Income", amount: 5600, status: "draft" },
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

function LeasingPage() {
  // Shared context — used to sync vouchers/PDCs to Finance and PDC Register
  const { setVouchers: setSharedVouchers, setPdcs: setSharedPdcs } = useAppData();

  const [units, setUnits] = useState<Unit[]>(initialUnits);
  const [customers, setCustomers] = useState<Customer[]>(initialCustomers);
  const [reservations, setReservations] = useState<Reservation[]>(initialReservations);
  const [documents, setDocuments] = useState<TenantDocument[]>(initialDocuments);
  const [leases, setLeases] = useState<Lease[]>(initialLeases);
  const [pdcs, setPdcs] = useState<Pdc[]>(initialPdcs);
  const [keyNotices, setKeyNotices] = useState<KeyNotice[]>([]);
  const [handovers, setHandovers] = useState<KeyHandover[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [renewals, setRenewals] = useState<RenewalCase[]>([]);
  const [checkouts, setCheckouts] = useState<CheckoutCase[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>(initialVouchers);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([
    {
      id: "a1",
      stage: "Receipt Generation",
      owner: "Finance",
      input: "Lease L1, PDC schedule, security deposit",
      approval: "Cashier posting",
      status: "Posted",
      output: "Rent and deposit receipts available for print/email/share",
      at: "2025-09-24",
    },
  ]);
  const [busyAction, setBusyAction] = useState("");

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

  // ── Upload Doc Dialog ─────────────────────────────────────────
  const [uploadDocOpen, setUploadDocOpen] = useState(false);
  const [uploadDocForm, setUploadDocForm] = useState({
    file: "",
    fileName: "",
    issueDate: "",
    remarks: "",
  });

  // ── Signature Workflow Dialogs ─────────────────────────────────
  const [signatureWorkflowLease, setSignatureWorkflowLease] = useState<Lease | null>(null);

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
    chequeBank: "",
    payerName: "",
    depositAmount: "",
    depositMode: "Cash" as string,
    agencyCommission: "0",
    adminCharges: "0",
    utilityDeposit: "0",
    cashierName: "",
    notes: "",
    receiptFile: "",
    // PDC schedule overrides
    pdcCount: 12,
    startDate: today.toISOString().split("T")[0],
    endDate: addDays(today, 365),
    firstChequeDate: today.toISOString().split("T")[0],
    chequeIntervalDays: 30,
    regularChequeAmount: "",
    customCheques: [] as Array<{ chequeNo: string; bank: string; date: string; amount: number; period: string }>,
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
  const [keysWorkflowLease, setKeysWorkflowLease] = useState<Lease | null>(null);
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
    chillerMeterReading: "",
    damages: "",
    pendingMaintenance: "",
    photos: "8",
    note: "",
  });
  const [checkInOpen, setCheckInOpen] = useState(false);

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
  // ── PDC Add & Edit Dialogs ───────────────────────────────────────
  const [addPdcOpen, setAddPdcOpen] = useState(false);
  const [pdcLeaseId, setPdcLeaseId] = useState("");
  const [pdcForm, setPdcForm] = useState({ chequeNo: "", bank: "", date: today.toISOString().split("T")[0], amount: "", file: "", payerName: "", period: "" });

  const [editPdcOpen, setEditPdcOpen] = useState(false);
  const [editingPdc, setEditingPdc] = useState<Pdc | null>(null);
  const [editPdcForm, setEditPdcForm] = useState({ chequeNo: "", bank: "", date: "", amount: "", status: "received" as PdcStatus, payerName: "", period: "" });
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
    utilityCharges: "220",
    otherDeductions: "0",
    photos: "12",
    financeClearance: false,
    utilityClearance: false,
    keysReturned: false,
    unitDisposition: "Vacant - Under Maintenance" as Unit["status"],
  });

  // ── Security Deposit Voucher Dialog ─────────────────────────────
  const [addSecurityOpen, setAddSecurityOpen] = useState(false);
  const [securityLeaseId, setSecurityLeaseId] = useState("");
  const [securityForm, setSecurityForm] = useState({
    mode: "Cash" as string,
    amount: "",
    receiptNo: "",
    payerName: "",
    period: "Security Deposit",
    narration: "",
    chequeNo: "",
    bank: "",
    chequeDate: today.toISOString().split("T")[0],
  });


  const [reservationForm, setReservationForm] = useState({
    unit: "AAA - GF2",
    tenantName: "",
    agent: "Marketing Agent",
    agentContact: "",
    startDate: addDays(today, 10),
    endDate: addDays(today, 375),
    proposedLeasePeriod: "12 months",
    validityDays: "7",
    rent: "5500",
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

  const [selectedProperty, setSelectedProperty] = useState("");
  const distinctProperties = useMemo(() => Array.from(new Set(units.map(u => u.property))), []);
  const filteredUnits = useMemo(() => {
    if (selectedProperty) {
      return units.filter(u => u.property === selectedProperty);
    }
    return units;
  }, [selectedProperty, units]);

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
    const unit = units.find((item) => item.unit === reservationForm.unit);
    if (!unit || unit.status !== "Available") return;
    const reservationId = `r${reservations.length + 1}`;
    const tokenAmt = Number(reservationForm.tokenAmount) || 0;
    
    // Create reservation object
    const reservation: Reservation = {
      id: reservationId,
      property: unit.property,
      unit: unit.unit,
      tenantName: reservationForm.tenantName.trim(),
      agent: reservationForm.agent,
      agentContact: reservationForm.agentContact,
      startDate: reservationForm.startDate,
      validUntil: addDays(today, Number(reservationForm.validityDays || 7)),
      rent: Number(reservationForm.rent || unit.rent),
      status: "reserved",
      remarks: reservationForm.remarks,
      endDate: "",
      proposedLeasePeriod: "",
    };
    
    // Persist reservation to backend (map UI model → DB schema)
    try {
      const now = new Date().toISOString();
      await persistReservation({
        id: reservation.id,
        prospect_name: reservation.tenantName,
        prospect_contact: "",
        proposed_rental_amount: reservation.rent,
        expected_start_date: reservation.startDate,
        reservation_validity: reservation.validUntil,
        special_conditions: reservation.remarks,
        marketing_agent_id: reservation.agent || undefined,
        proposed_lease_period: reservation.proposedLeasePeriod
          ? Number(reservation.proposedLeasePeriod)
          : undefined,
        status: "Reserved",
        created_at: now,
        updated_at: now,
      });
    } catch (error) {
      console.error("Failed to persist reservation:", error);
      throw error;
    }

    
    // Update UI state
    setReservations((items) => [reservation, ...items]);
    setUnits((items) => items.map((item) => (item.id === unit.id ? { ...item, status: "Reserved" } : item)));
    setReservationForm((form) => ({ ...form, tenantName: "", remarks: "", tokenAmount: "", chequeNo: "", chequeBank: "", bankTransferRef: "", bankName: "", cashierName: "" }));
    
    // Schedule expiry notification if reservation validity is set
    const validityDays = Number(reservationForm.validityDays || 7);
    if (validityDays > 0) {
      scheduleReservationExpiryNotification(
        reservation.id, 
        validityDays,
        () => sendExpiryNotification(reservation)
      );
    }
    
    // Trigger immediate check for any reservations that are already expiring
    checkExpiringReservationsAndNotify();
    
    // Record audit
    recordAudit({
      stage: "Unit Reservation",
      owner: "Marketing Agent",
      input: `${reservation.unit}, ${reservation.tenantName}, validity until ${reservation.validUntil}${tokenAmt > 0 ? `, token ${reservationForm.paymentMethod} QR ${tokenAmt}` : ""}`,
      approval: "Lease Module reservation control",
      status: "Reserved",
      output: `Unit locked and unavailable for other offers${tokenAmt > 0 ? "; token receipt generated" : ""}.`,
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
        alert("Reservation saved but receipt could not be generated.");
      }
    }
  }

  function sendExpiryNotification(reservation: Reservation) {
    const message = `Reservation for ${reservation.unit} (${reservation.tenantName}) expires on ${reservation.validUntil}. Please extend, convert, or release.`;
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification("Reservation Expiring Soon", {
        body: message,
        icon: "/favicon.ico",
      });
    } else {
      console.warn(`[Lease Module] ${message}`);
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

  async function createCustomer() {
    if (!customerForm.name.trim()) {
      alert("Please enter a customer name before saving.");
      return;
    }

    if (isCustomerDuplicate(customerForm)) {
      alert("A customer with the same Qatar ID, passport, CR number, mobile, or email already exists. Please verify unique identifiers before saving.");
      return;
    }

    const newCustomer: Customer = {
      ...customerForm,
      id: `c${customers.length + 1}`,
      status: "active",
    };

    setCustomers((items) => [newCustomer, ...items]);

    const requiredDocs = customerForm.type === "company"
      ? ["Commercial Registration", "Computer Card", "Authorized signatory documents"]
      : ["Qatar ID", "Passport copy", "Residence permit"];
    setDocuments((items) => [
      ...requiredDocs.map((name, index) => ({
        id: `d${documents.length + index + 1}`,
        customerId: newCustomer.id,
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
      input: `${newCustomer.name}, duplicate keys checked`,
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
    const mandatoryDocs = documents.filter((item) => item.customerId === customer.id && item.mandatory);
    const docsVerified = mandatoryDocs.every((item) => item.status === "verified");
    const pendingDocs = mandatoryDocs.filter((item) => item.status !== "verified").map((d) => d.name).join(", ");
    // Hard gate: lease cannot be created until all mandatory documents are verified
    if (!docsVerified) {
      alert(
        `Lease Agreement cannot be created until all mandatory documents are verified.\n\nPending: ${pendingDocs}\n\nPlease verify all documents in the Documents tab, or obtain an authorized override before proceeding.`
      );
      return;
    }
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
      status: "documents_verified",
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
      approval: "Document gate passed — all mandatory documents verified",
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
    
    // Generate PDCs based on custom schedule if configured, or default count & breakdown
    let nextPdcs: Pdc[] = [];
    if (collectForm.customCheques && collectForm.customCheques.length > 0) {
      nextPdcs = collectForm.customCheques.map((c, index) => ({
        id: `p${pdcs.length + index + 1}`,
        leaseId: lease.id,
        chequeNo: c.chequeNo || `PDC-${lease.unit.replace(/\W/g, "")}-${String(index + 1).padStart(3, "0")}`,
        bank: c.bank || collectForm.chequeBank || "Tenant Bank",
        date: c.date,
        amount: c.amount,
        payerName: collectForm.payerName || lease.tenantName,
        period: c.period || `PDC ${index + 1}`,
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

    const pdcTotal = nextPdcs.reduce((sum, p) => sum + p.amount, 0);

    // Sync new PDCs to shared context (PDC Register)
    setSharedPdcs((prev) => [
      ...nextPdcs.map((p) => ({
        id: p.id,
        leaseId: p.leaseId,
        chequeNo: p.chequeNo,
        bank: p.bank,
        date: p.date,
        amount: p.amount,
        status: "received" as const,
        payerName: p.payerName,
        period: p.period,
      })),
      ...prev,
    ]);
    setPdcs((items) => [...nextPdcs, ...items]);
    const agencyAmt = Number(collectForm.agencyCommission) || 0;
    const adminAmt = Number(collectForm.adminCharges) || 0;
    const utilityAmt = Number(collectForm.utilityDeposit) || 0;
    const depAmt = Number(collectForm.depositAmount) || lease.securityDeposit;
    const newVouchers: Voucher[] = [
      { id: `v${vouchers.length + 1}`, leaseId: lease.id, name: "Receipts Voucher - Rent", receiptNo: `RV-${lease.id}-01`, method: collectForm.paymentMode, period: `${collectForm.startDate || lease.startDate} to ${collectForm.endDate || lease.endDate}`, debit: "PDC In Hand", credit: `Customer(PDC)-${lease.unit}`, amount: pdcTotal, status: "posted" },
      { id: `v${vouchers.length + 2}`, leaseId: lease.id, name: "Receipts Voucher - Deposit", receiptNo: `RV-${lease.id}-02`, method: collectForm.depositMode, period: "Security deposit", debit: collectForm.depositMode === "Cash" ? "Cash In Hand" : "PDC In Hand", credit: "Security Deposit Liability", amount: depAmt, status: "posted" },
      ...(agencyAmt > 0 ? [{ id: `v${vouchers.length + 3}`, leaseId: lease.id, name: "Receipts Voucher - Agency Commission", receiptNo: `RV-${lease.id}-03`, method: "Cash", period: "One-time", debit: "Cash In Hand", credit: "Agency Commission Income", amount: agencyAmt, status: "posted" as const }] : []),
      ...(adminAmt > 0 ? [{ id: `v${vouchers.length + 4}`, leaseId: lease.id, name: "Receipts Voucher - Admin Charges", receiptNo: `RV-${lease.id}-04`, method: "Cash", period: "One-time", debit: "Cash In Hand", credit: "Admin Charges Income", amount: adminAmt, status: "posted" as const }] : []),
      ...(utilityAmt > 0 ? [{ id: `v${vouchers.length + 5}`, leaseId: lease.id, name: "Receipts Voucher - Utility Deposit", receiptNo: `RV-${lease.id}-05`, method: "Cash", period: "Utility deposit", debit: "Cash In Hand", credit: "Utility Deposit Liability", amount: utilityAmt, status: "posted" as const }] : []),
    ];
    setVouchers((items) => [...newVouchers, ...items]);
    // Sync to Finance journal via shared context
    setSharedVouchers((prev) => [
      ...newVouchers.map((v) => ({
        id: v.id,
        leaseId: v.leaseId,
        name: v.name,
        receiptNo: v.receiptNo,
        method: v.method,
        period: v.period,
        debit: v.debit,
        credit: v.credit,
        amount: v.amount,
        status: v.status as "draft" | "posted" | "shared",
      })),
      ...prev,
    ]);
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
      output: (collectForm.notes || "Rent, deposit and other collection receipts generated") + (collectForm.receiptFile ? ` (Proof: ${collectForm.receiptFile})` : ""),
    });

    // Auto-generate Official Receipt for Tenant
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

  function submitLandlordSign() {
    if (!signatureWorkflowLease) return;
    advanceLease(signatureWorkflowLease, "fully_signed", {
      landlordSignedAt: landlordSignForm.signedAt,
      signedDocument: landlordSignForm.signedDocument || `fully-signed-${signatureWorkflowLease.id}.pdf`,
      sharedWithTenant: landlordSignForm.sharedWithTenant,
    });
    setLandlordSignOpen(false);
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
      paymentFrequency: data.paymentFrequency as any,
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

    // Register all renewed PDCs with file attachment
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

    // Process Increased Rent Payment if provided
    if (data.payIncreasedRent && data.increasedRent && data.increasedRent.amount > 0) {
      const rentAmt = data.increasedRent.amount;
      const rentMethod = data.increasedRent.method || "Bank Transfer";
      const rentRef = data.increasedRent.receiptNo || `REC-RENT-${Date.now().toString().slice(-6)}`;
      const isCash = rentMethod === "Cash";
      const isPdc = rentMethod === "Cheque" || rentMethod === "PDC";
      const rentVoucher: Voucher = {
        id: `v-ren-rent-${Date.now()}`,
        leaseId: renewed.id,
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
    }

    if (newVouchers.length > 0) {
      setVouchers((items) => [...newVouchers, ...items]);
    }

    // Update renewal case status
    setRenewals((items) =>
      items.map((item) => (item.id === data.renewalId ? { ...item, status: "renewal_confirmed", proposedRent: agreedRent } : item))
    );

    // Audit trail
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
  }

  function approveSettlement(settlement: Settlement) {
    const totalDeductions = settlement.outstandingRent + settlement.damages + settlement.utilityCharges
      + (settlement.agencyCommissionDeduction || 0) + (settlement.adminChargesDeduction || 0)
      + (settlement.unreturnedItemsCharges || 0) + (settlement.cleaningRestorationCharges || 0)
      + settlement.otherDeductions;
    const refundable = settlement.depositReceived - totalDeductions;
    setSettlements((items) => items.map((item) => (item.id === settlement.id ? { ...item, approval: "paid" as SettlementApproval } : item)));
    const settlementVouchers: Voucher[] = [
      { id: `v${vouchers.length + 1}`, leaseId: settlement.leaseId, name: "Tenant Settlement Voucher", receiptNo: `TS-${settlement.id}`, method: "Settlement", period: "Final checkout", debit: "Security Deposit Liability", credit: "Tenant Refund Payable", amount: Math.max(0, refundable), status: "posted" },
      { id: `v${vouchers.length + 2}`, leaseId: settlement.leaseId, name: "Payment Voucher", receiptNo: `PV-${settlement.id}`, method: "Bank Transfer", period: "Refund", debit: "Tenant Refund Payable", credit: "Bank Account", amount: Math.max(0, refundable), status: "posted" },
    ];
    setVouchers((items) => [...settlementVouchers, ...items]);
    // Sync settlement vouchers to Finance journal via shared context
    setSharedVouchers((prev) => [
      ...settlementVouchers.map((v) => ({ id: v.id, leaseId: v.leaseId, name: v.name, receiptNo: v.receiptNo, method: v.method, period: v.period, debit: v.debit, credit: v.credit, amount: v.amount, status: v.status as "posted" })),
      ...prev,
    ]);
    const lease = leases.find((item) => item.id === settlement.leaseId);
    if (lease) {
      setLeases((items) => items.map((item) => (item.id === lease.id ? { ...item, status: "closed" } : item)));
      if (!leases.some((l) => l.id !== lease.id && l.unit === lease.unit && l.status !== "closed")) {
        setUnits((items) => items.map((item) => (item.unit === lease.unit ? { ...item, status: (settlement.unitDisposition as Unit["status"]) || "Available" } : item)));
      }
    }
    recordAudit({
      stage: "Security Deposit Settlement & Lease Closure",
      owner: "Finance Department",
      input: `Deposit ${formatMoney(settlement.depositReceived)}, deductions ${formatMoney(totalDeductions)}, refund ${formatMoney(refundable)}`,
      approval: "Settlement approval",
      status: "closed",
      output: `Refund processed, lease closed, unit updated to ${settlement.unitDisposition || "Available"}, full history retained`,
    });

    // -- Persist checkout to DB so occupancy survives page refresh
    if (lease) {
      const dbUnitStatus = (settlement.unitDisposition || "Available").toLowerCase().includes("maintenance")
        ? "Vacant - Under Maintenance"
        : "Available";
      // The lease is closed first and the unit released only once that is saved, so a unit is never free while its
      // lease still runs.
      const moveOut = checkouts.find((c) => c.leaseId === lease.id)?.moveOutDate;
      const reLet = leases.some((l) => l.id !== lease.id && l.unit === lease.unit && l.property === lease.property && !["closed", "checkout", "terminated", "cancelled", "renewed", "expired"].includes(String(l.status || "").toLowerCase()));
      void closeLeaseInDb(lease, moveOut).then(async (problem) => {
        if (problem) {
          toast.error(`Lease for ${lease.unit} could not be closed in the database (${problem}). The unit was not released.`);
          return;
        }
        if (!reLet && !(await updateUnitForLease({
          status: dbUnitStatus, lease_status: "VACANT", current_tenant: null, contract_no: null,
          contract_start_date: null, contract_end_date: null, current_rent: null, updated_at: new Date().toISOString(),
        }, { unitId: (lease as any).unitId, unitName: lease.unit, propertyId: (lease as any).propertyId, propertyName: lease.property }))) {
          toast.error(`Unit ${lease.unit} could not be released in the database. Update it from Units.`);
        }
        window.dispatchEvent(new Event("pms_data_updated"));
      });
    }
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
    setCheckInOpen(false);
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

  function completeDetailedHandover(lease: Lease) {
    setHandovers((items) => [
      {
        id: `kh${items.length + 1}`,
        leaseId: lease.id,
        handoverAt: `${handoverForm.handoverAt} ${handoverForm.handoverTime}`,
        keys: Number(handoverForm.keys) || 2,
        keyType: handoverForm.keyType || "Metal door keys",
        accessCards: Number(handoverForm.accessCards) || 2,
        parkingRemotes: Number(handoverForm.parkingRemotes) || 1,
        parkingDeviceDetails: handoverForm.parkingDeviceDetails || "None",
        meterInfo: `Elec: ${handoverForm.electricityMeterReading || "-"}, Water: ${handoverForm.waterMeterReading || "-"}`,
        acknowledged: true,
        issuedBy: handoverForm.issuedBy,
        collectorName: handoverForm.collectorName || lease.tenantName,
        tenantAcknowledgement: handoverForm.tenantAcknowledgement || "Tenant acknowledged receipt",
      },
      ...items,
    ]);
    recordAudit({
      stage: "Key Handover",
      owner: "Property Manager",
      input: `${lease.unit}, ${handoverForm.keys} ${handoverForm.keyType}, ${handoverForm.accessCards} cards, ${handoverForm.parkingRemotes} parking devices`,
      approval: "Tenant and staff acknowledgement",
      status: "acknowledged",
      output: handoverForm.note || `Handover recorded for ${handoverForm.collectorName || lease.tenantName}`,
    });
    setHandoverOpen(false);
  }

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
        electricityMeter: checkInForm.electricityMeter || "182207",
        waterMeter: checkInForm.waterMeter || "149129",
        chillerMeterReading: checkInForm.chillerMeterReading || "",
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
      input: "Unit condition, fixtures, utilities, chiller, photos, damage log and maintenance follow-up",
      approval: "Tenant acknowledgement",
      status: "completed",
      output: checkInForm.note || "Check-in report completed, maintenance logged where needed, and unit marked occupied",
    });
    setCheckInOpen(false);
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
        condition: completeCheckoutForm.condition,
        electricityMeter: completeCheckoutForm.electricityMeter || "182207",
        waterMeter: completeCheckoutForm.waterMeter || "149129",
        damages: completeCheckoutForm.damages || "None",
        pendingMaintenance: `Missing items: ${completeCheckoutForm.missingItems || "None"}; cleaning/restoration charges captured`,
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
        utilityCharges: Number(completeCheckoutForm.utilityCharges) || 0,
        otherDeductions: (Number(completeCheckoutForm.otherDeductions) || 0) + (Number(completeCheckoutForm.cleaningCharges) || 0) + (Number(completeCheckoutForm.restorationCharges) || 0),
        refundableBalance: lease.securityDeposit - ((Number(completeCheckoutForm.outstandingRent) || 0) + (Number(completeCheckoutForm.damagesAmount) || 0) + (Number(completeCheckoutForm.utilityCharges) || 0) + (Number(completeCheckoutForm.otherDeductions) || 0) + (Number(completeCheckoutForm.cleaningCharges) || 0) + (Number(completeCheckoutForm.restorationCharges) || 0)),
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
    // The tenant has left: the lease is closed with the move-out date, then exactly this lease's unit is released
    // ("Flat02" exists in every property).
    void closeLeaseInDb(lease, checkout.moveOutDate || today.toISOString().split("T")[0]).then(async (problem) => {
      if (problem) {
        toast.error(`Lease for ${lease.unit} could not be closed in the database (${problem}). The unit was not released.`);
        return;
      }
      const released = await updateUnitForLease({
        status: releasedStatus, lease_status: "VACANT", current_tenant: null, contract_no: null,
        contract_start_date: null, contract_end_date: null, current_rent: null, updated_at: new Date().toISOString(),
      }, { unitId: (lease as any).unitId, unitName: lease.unit, propertyId: (lease as any).propertyId, propertyName: lease.property });
      if (!released) toast.error(`Unit ${lease.unit} could not be released in the database. Update it from Units.`);
      else toast.success(`Unit ${lease.unit} is now available for a new lease. Deposit settlement remains open.`);
      window.dispatchEvent(new Event("pms_data_updated"));
    });

    recordAudit({
      stage: "Check-Out Inspection",
      owner: "Property Manager",
      input: "Condition, meters, keys, utilities, damages, missing items, cleaning/restoration review",
      approval: "Tenant acknowledgement",
      status: "ready_for_settlement",
      output: "Settlement draft created with damages, utilities, cleaning/restoration and unit-disposition recommendation",
    });
    setCompleteCheckoutOpen(false);
  }

  function addManualPdc() {
    if (!pdcLeaseId || !pdcForm.chequeNo || !pdcForm.amount) {
      alert("Please select a lease and enter the cheque number and amount.");
      return;
    }
    const lease = leases.find((l) => l.id === pdcLeaseId);
    const pdc: Pdc = {
      id: `p${pdcs.length + 1}`,
      leaseId: pdcLeaseId,
      chequeNo: pdcForm.chequeNo,
      bank: pdcForm.bank || "Tenant Bank",
      date: pdcForm.date,
      amount: Number(pdcForm.amount) || 0,
      payerName: pdcForm.payerName || lease?.tenantName || "",
      period: pdcForm.period || "Manual PDC",
      status: "received",
      file: pdcForm.file,
    };
    setPdcs((items) => [pdc, ...items]);
    // Sync to shared context so PDC Register and Finance see it
    setSharedPdcs((prev) => [{ id: pdc.id, leaseId: pdc.leaseId, chequeNo: pdc.chequeNo, bank: pdc.bank, date: pdc.date, amount: pdc.amount, status: "received" as const, payerName: pdc.payerName, period: pdc.period }, ...prev]);
    // Auto-generate a PDC receipt voucher and sync to Finance
    if (lease) {
      const pdcVoucher: Voucher = {
        id: `v${vouchers.length + 1}`,
        leaseId: pdcLeaseId,
        name: "Receipts Voucher - PDC",
        receiptNo: `RV-PDC-${pdc.chequeNo}`,
        method: "PDC",
        period: pdc.date,
        debit: "PDC In Hand",
        credit: `Customer(PDC)-${lease.unit}`,
        amount: pdc.amount,
        status: "posted",
      };
      setVouchers((items) => [pdcVoucher, ...items]);
      setSharedVouchers((prev) => [{ id: pdcVoucher.id, leaseId: pdcVoucher.leaseId, name: pdcVoucher.name, receiptNo: pdcVoucher.receiptNo, method: pdcVoucher.method, period: pdcVoucher.period, debit: pdcVoucher.debit, credit: pdcVoucher.credit, amount: pdcVoucher.amount, status: pdcVoucher.status as "posted" }, ...prev]);
    }
    recordAudit({
      stage: "PDC Added Manually",
      owner: "Finance",
      input: `Cheque ${pdc.chequeNo}, ${pdc.bank}, ${formatMoney(pdc.amount)}`,
      approval: "Manual entry",
      status: "received",
      output: "PDC recorded in system; receipt voucher posted to Finance",
    });
    setPdcForm({ chequeNo: "", bank: "", date: today.toISOString().split("T")[0], amount: "", file: "", payerName: "", period: "" });
    setPdcLeaseId("");
    setAddPdcOpen(false);
  }

  function saveEditedPdc() {
    if (!editingPdc) return;
    const updatedAmount = Number(editPdcForm.amount) || editingPdc.amount;
    const updated: Pdc = {
      ...editingPdc,
      chequeNo: editPdcForm.chequeNo || editingPdc.chequeNo,
      bank: editPdcForm.bank || editingPdc.bank,
      date: editPdcForm.date || editingPdc.date,
      amount: updatedAmount,
      status: editPdcForm.status || editingPdc.status,
      payerName: editPdcForm.payerName,
      period: editPdcForm.period,
    };
    setPdcs((items) => items.map((p) => (p.id === updated.id ? updated : p)));
    setSharedPdcs((prev) => prev.map((p) => (p.id === updated.id ? { ...p, chequeNo: updated.chequeNo, bank: updated.bank, date: updated.date, amount: updated.amount, status: updated.status as any, payerName: updated.payerName, period: updated.period } : p)));
    recordAudit({
      stage: "PDC Updated",
      owner: "Finance",
      input: `Cheque ${updated.chequeNo}, Maturity: ${updated.date}, Amount: ${formatMoney(updated.amount)}, Status: ${updated.status}`,
      approval: "PDC Register adjustment",
      status: updated.status,
      output: "Cheque maturity date, amount and details updated in PDC register",
    });
    setEditPdcOpen(false);
    setEditingPdc(null);
  }

  function addSecurityVoucher() {
    if (!securityLeaseId || !securityForm.amount) {
      alert("Please select a lease and enter the security deposit amount.");
      return;
    }
    const lease = leases.find((l) => l.id === securityLeaseId);
    if (!lease) return;
    const amt = Number(securityForm.amount) || 0;
    const receiptNo = securityForm.receiptNo || `SD-${securityLeaseId}-${Date.now().toString().slice(-5)}`;
    const debitAccount = securityForm.mode === "Cash" ? "Cash In Hand" : securityForm.mode === "Bank Transfer" ? "Bank Account" : "PDC In Hand";

    const secVoucher: Voucher = {
      id: `v${vouchers.length + 1}`,
      leaseId: securityLeaseId,
      name: "Receipts Voucher - Security Deposit",
      receiptNo,
      method: securityForm.mode,
      period: securityForm.period || "Security Deposit",
      debit: debitAccount,
      credit: "Security Deposit Liability",
      amount: amt,
      payerName: securityForm.payerName || lease.tenantName,
      status: "posted",
    };

    setVouchers((items) => [secVoucher, ...items]);
    // Sync to Finance journal via shared context
    setSharedVouchers((prev) => [{
      id: secVoucher.id,
      leaseId: secVoucher.leaseId,
      name: secVoucher.name,
      receiptNo: secVoucher.receiptNo,
      method: secVoucher.method,
      period: secVoucher.period,
      debit: secVoucher.debit,
      credit: secVoucher.credit,
      amount: secVoucher.amount,
      status: "posted" as const,
    }, ...prev]);

    // If paid by PDC, also create a PDC entry
    if (securityForm.mode === "PDC" && securityForm.chequeNo) {
      const secPdc: Pdc = {
        id: `p${pdcs.length + 1}`,
        leaseId: securityLeaseId,
        chequeNo: securityForm.chequeNo,
        bank: securityForm.bank || "",
        date: securityForm.chequeDate,
        amount: amt,
        payerName: securityForm.payerName || lease.tenantName,
        period: "Security Deposit",
        status: "received",
      };
      setPdcs((items) => [secPdc, ...items]);
      setSharedPdcs((prev) => [{ id: secPdc.id, leaseId: secPdc.leaseId, chequeNo: secPdc.chequeNo, bank: secPdc.bank, date: secPdc.date, amount: secPdc.amount, status: "received" as const, payerName: secPdc.payerName, period: secPdc.period }, ...prev]);
    }

    recordAudit({
      stage: "Security Deposit Collected",
      owner: "Finance / Cashier",
      input: `${lease.tenantName}, ${lease.unit}, ${securityForm.mode}, ${formatMoney(amt)}${securityForm.chequeNo ? `, Cheque: ${securityForm.chequeNo}` : ""}`,
      approval: "Manual entry",
      status: "posted",
      output: `Security deposit voucher ${receiptNo} posted to Finance${securityForm.mode === "PDC" ? " + PDC recorded" : ""}`,
    });

    setSecurityForm({ mode: "Cash", amount: "", receiptNo: "", payerName: "", period: "Security Deposit", narration: "", chequeNo: "", bank: "", chequeDate: today.toISOString().split("T")[0] });
    setSecurityLeaseId("");
    setAddSecurityOpen(false);
  }

  return (
    <div className="space-y-6">

      {/* ── CREATE LEASE DIALOG ───────────────────────────────────── */}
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
                      <SelectItem value="Owner/Property Manager for major repairs, tenant for misuse damages">Owner/PM – Major; Tenant – Misuse</SelectItem>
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
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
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
                  return {
                    chequeNo: `PDC-${signatureWorkflowLease.unit.replace(/\W/g, "")}-${String(i + 1).padStart(3, "0")}`,
                    bank: collectForm.chequeBank || "QNB",
                    date: addDays(firstDateObj, i * intervalNum),
                    amount,
                    period: `Cheque ${i + 1} of ${newCount}`,
                  };
                });
                setCollectForm((f) => ({ ...f, pdcCount: newCount, customCheques: generated }));
              };

              return (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-primary">PDC Amount & Maturity Schedule</p>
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

                  {/* Individual Cheques Table */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-semibold text-muted-foreground">Cheque Schedule Lines ({collectForm.customCheques?.length || 0})</span>
                      <Button size="sm" variant="outline" className="h-6 text-xs gap-1" onClick={() => {
                        const existing = collectForm.customCheques || [];
                        const lastCheque = existing[existing.length - 1];
                        const nextDate = lastCheque ? addDays(new Date(lastCheque.date), Number(collectForm.chequeIntervalDays) || 30) : today.toISOString().split("T")[0];
                        const nextIdx = existing.length + 1;
                        setCollectForm(f => ({
                          ...f,
                          pdcCount: nextIdx,
                          customCheques: [
                            ...f.customCheques,
                            {
                              chequeNo: `PDC-${signatureWorkflowLease.unit.replace(/\W/g, "")}-${String(nextIdx).padStart(3, "0")}`,
                              bank: collectForm.chequeBank || "QNB",
                              date: nextDate,
                              amount: regAmount,
                              period: `Cheque ${nextIdx} of ${nextIdx}`,
                            }
                          ]
                        }));
                      }}>
                        + Add Cheque Row
                      </Button>
                    </div>

                    {collectForm.customCheques && collectForm.customCheques.length > 0 && (
                      <div className="max-h-52 overflow-y-auto border rounded bg-background">
                        <table className="w-full text-xs">
                          <thead className="bg-muted/40 text-muted-foreground border-b sticky top-0 bg-muted">
                            <tr>
                              <th className="px-2 py-1.5 text-left w-8">#</th>
                              <th className="px-2 py-1.5 text-left">Cheque No.</th>
                              <th className="px-2 py-1.5 text-left">Bank</th>
                              <th className="px-2 py-1.5 text-left">Maturity Date</th>
                              <th className="px-2 py-1.5 text-right">Amount (QR)</th>
                              <th className="px-2 py-1.5 w-8"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {collectForm.customCheques.map((c, i) => (
                              <tr key={i} className="hover:bg-muted/20">
                                <td className="px-2 py-1 font-mono text-muted-foreground">{i + 1}</td>
                                <td className="px-1 py-1">
                                  <Input value={c.chequeNo} onChange={(e) => setCollectForm((f) => ({
                                    ...f,
                                    customCheques: f.customCheques.map((item, idx) => (idx === i ? { ...item, chequeNo: e.target.value } : item)),
                                  }))} className="h-7 text-xs font-mono" placeholder="Cheque #" />
                                </td>
                                <td className="px-1 py-1">
                                  <Input value={c.bank} onChange={(e) => setCollectForm((f) => ({
                                    ...f,
                                    customCheques: f.customCheques.map((item, idx) => (idx === i ? { ...item, bank: e.target.value } : item)),
                                  }))} className="h-7 text-xs" placeholder="Bank" />
                                </td>
                                <td className="px-1 py-1">
                                  <Input type="date" value={c.date} onChange={(e) => setCollectForm((f) => ({
                                    ...f,
                                    customCheques: f.customCheques.map((item, idx) => (idx === i ? { ...item, date: e.target.value } : item)),
                                  }))} className="h-7 text-xs font-mono" />
                                </td>
                                <td className="px-1 py-1 text-right">
                                  <Input type="number" value={c.amount} onChange={(e) => setCollectForm((f) => ({
                                    ...f,
                                    customCheques: f.customCheques.map((item, idx) => (idx === i ? { ...item, amount: Number(e.target.value) } : item)),
                                  }))} className="h-7 text-xs text-right font-mono w-24 ml-auto" />
                                </td>
                                <td className="px-1 py-1 text-center">
                                  <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive hover:bg-destructive/10" onClick={() => {
                                    setCollectForm(f => ({
                                      ...f,
                                      pdcCount: Math.max(1, f.customCheques.length - 1),
                                      customCheques: f.customCheques.filter((_, idx) => idx !== i)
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
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Security Deposit Section */}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Security Deposit Mode">
                <Select value={collectForm.depositMode} onValueChange={(v) => setCollectForm((f) => ({ ...f, depositMode: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="PDC">PDC</SelectItem>
                    <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Security Deposit Amount">
                <Input type="number" value={collectForm.depositAmount} onChange={(e) => setCollectForm((f) => ({ ...f, depositAmount: e.target.value }))} placeholder={`${signatureWorkflowLease?.securityDeposit}`} />
              </Field>
            </div>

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
        <DialogContent>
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
                  <Button variant="outline" className="w-full justify-start text-left font-normal overflow-hidden text-ellipsis whitespace-nowrap">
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
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Key className="h-5 w-5 text-primary" /> Key Handover</DialogTitle>
            <DialogHeader>
              <DialogDescription>Record key issue details for {keysWorkflowLease?.tenantName} — {keysWorkflowLease?.unit}.</DialogDescription>
            </DialogHeader>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Handover Date"><Input type="date" value={handoverForm.handoverAt} onChange={e => setHandoverForm(f => ({ ...f, handoverAt: e.target.value }))} /></Field>
              <Field label="Handover Time"><Input type="time" value={handoverForm.handoverTime} onChange={e => setHandoverForm(f => ({ ...f, handoverTime: e.target.value }))} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Keys Issued"><Input type="number" value={handoverForm.keys} onChange={e => setHandoverForm(f => ({ ...f, keys: e.target.value }))} /></Field>
              <Field label="Access Cards"><Input type="number" value={handoverForm.accessCards} onChange={e => setHandoverForm(f => ({ ...f, accessCards: e.target.value }))} /></Field>
              <Field label="Parking Remotes"><Input type="number" value={handoverForm.parkingRemotes} onChange={e => setHandoverForm(f => ({ ...f, parkingRemotes: e.target.value }))} /></Field>
            </div>
            <Field label="Key Type / Description"><Input value={handoverForm.keyType} onChange={e => setHandoverForm(f => ({ ...f, keyType: e.target.value }))} placeholder="Metal door keys / smart key / access FOB" /></Field>
            <Field label="Authorized Collector Name"><Input value={handoverForm.collectorName} onChange={e => setHandoverForm(f => ({ ...f, collectorName: e.target.value }))} placeholder="Tenant or approved representative" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Electricity Meter Reading"><Input value={handoverForm.electricityMeterReading} onChange={e => setHandoverForm(f => ({ ...f, electricityMeterReading: e.target.value }))} placeholder="e.g. 182167" /></Field>
              <Field label="Water Meter Reading"><Input value={handoverForm.waterMeterReading} onChange={e => setHandoverForm(f => ({ ...f, waterMeterReading: e.target.value }))} placeholder="e.g. 149089" /></Field>
            </div>
            <Field label="Parking Remote / Access Device Details"><Input value={handoverForm.parkingDeviceDetails} onChange={e => setHandoverForm(f => ({ ...f, parkingDeviceDetails: e.target.value }))} placeholder="Remote serial, parking bay, gate tag, etc." /></Field>
            <Field label="Issued By">
              <Select value={handoverForm.issuedBy} onValueChange={v => setHandoverForm(f => ({ ...f, issuedBy: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Property Manager">Property Manager</SelectItem>
                  <SelectItem value="Security">Security</SelectItem>
                  <SelectItem value="Admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Tenant Acknowledgement">
              <Textarea rows={2} value={handoverForm.tenantAcknowledgement} onChange={e => setHandoverForm(f => ({ ...f, tenantAcknowledgement: e.target.value }))} placeholder="Acknowledgement text or signature note..." />
            </Field>
            <Field label="Notes / Observations">
              <Textarea rows={2} value={handoverForm.note} onChange={e => setHandoverForm(f => ({ ...f, note: e.target.value }))} placeholder="Any notes on handover..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHandoverOpen(false)}>Cancel</Button>
            <Button onClick={() => keysWorkflowLease && completeDetailedHandover(keysWorkflowLease)}><Key className="mr-2 h-4 w-4" /> Confirm Handover</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── CHECK-IN DIALOG ───────────────────────────────────── */}
      <Dialog open={checkInOpen} onOpenChange={setCheckInOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> Check-In Inspection</DialogTitle>
            <DialogDescription>Record unit condition and meter readings at the start of tenancy for {keysWorkflowLease?.tenantName}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Overall Condition">
              <Select value={checkInForm.condition} onValueChange={v => setCheckInForm(f => ({ ...f, condition: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Excellent">Excellent</SelectItem>
                  <SelectItem value="Good">Good</SelectItem>
                  <SelectItem value="Fair">Fair</SelectItem>
                  <SelectItem value="Needs Repair">Needs Repair</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Furniture / Appliance Condition"><Input value={checkInForm.furnitureCondition} onChange={e => setCheckInForm(f => ({ ...f, furnitureCondition: e.target.value }))} placeholder="Good / N/A / list issues" /></Field>
              <Field label="Fixtures & Fittings"><Input value={checkInForm.fixturesCondition} onChange={e => setCheckInForm(f => ({ ...f, fixturesCondition: e.target.value }))} placeholder="Good / minor wear" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Walls / Floors / Doors / Windows"><Input value={checkInForm.wallFloorCeilingCondition} onChange={e => setCheckInForm(f => ({ ...f, wallFloorCeilingCondition: e.target.value }))} placeholder="Fresh paint, clean flooring, etc." /></Field>
              <Field label="Air-Conditioning"><Input value={checkInForm.acCondition} onChange={e => setCheckInForm(f => ({ ...f, acCondition: e.target.value }))} placeholder="Operational / service due" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Electricity Meter"><Input value={checkInForm.electricityMeter} onChange={e => setCheckInForm(f => ({ ...f, electricityMeter: e.target.value }))} placeholder="e.g. 182167" /></Field>
              <Field label="Water Meter"><Input value={checkInForm.waterMeter} onChange={e => setCheckInForm(f => ({ ...f, waterMeter: e.target.value }))} placeholder="e.g. 149089" /></Field>
            </div>
            <Field label="No. of Photos Taken"><Input type="number" value={checkInForm.photos} onChange={e => setCheckInForm(f => ({ ...f, photos: e.target.value }))} /></Field>
            <Field label="Damages / Remarks">
              <Textarea rows={2} value={checkInForm.damages} onChange={e => setCheckInForm(f => ({ ...f, damages: e.target.value }))} placeholder="Existing marks, pending items..." />
            </Field>
            <Field label="Pending Maintenance Work">
              <Textarea rows={2} value={checkInForm.pendingMaintenance} onChange={e => setCheckInForm(f => ({ ...f, pendingMaintenance: e.target.value }))} placeholder="Any open maintenance issues to assign..." />
            </Field>
            <Field label="Additional Notes">
              <Textarea rows={2} value={checkInForm.note} onChange={e => setCheckInForm(f => ({ ...f, note: e.target.value }))} placeholder="Tenant observations, signed acknowledgement..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCheckInOpen(false)}>Cancel</Button>
            <Button onClick={() => keysWorkflowLease && completeDetailedCheckIn(keysWorkflowLease)}><ClipboardCheck className="mr-2 h-4 w-4" /> Complete Check-In</Button>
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

      {/* ── ADD SECURITY DEPOSIT DIALOG ───────────────────────── */}
      <Dialog open={addSecurityOpen} onOpenChange={setAddSecurityOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Add Security Deposit</DialogTitle>
            <DialogDescription>Record a security deposit collection and post it to Finance. If paid by PDC, a cheque entry is also created.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Lease *">
              <Select value={securityLeaseId} onValueChange={(id) => {
                setSecurityLeaseId(id);
                const l = leases.find((x) => x.id === id);
                if (l) setSecurityForm((f) => ({ ...f, amount: String(l.securityDeposit), payerName: l.tenantName }));
              }}>
                <SelectTrigger><SelectValue placeholder="Select lease" /></SelectTrigger>
                <SelectContent>
                  {leases.map((l) => <SelectItem key={l.id} value={l.id}>{l.tenantName} / {l.unit}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Collection Mode">
                <Select value={securityForm.mode} onValueChange={(v) => setSecurityForm((f) => ({ ...f, mode: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="PDC">PDC (Cheque)</SelectItem>
                    <SelectItem value="Guarantee Cheque">Guarantee Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Amount (QR) *">
                <Input type="number" value={securityForm.amount} onChange={(e) => setSecurityForm((f) => ({ ...f, amount: e.target.value }))} placeholder="e.g. 5500" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Receipt No.">
                <Input value={securityForm.receiptNo} onChange={(e) => setSecurityForm((f) => ({ ...f, receiptNo: e.target.value }))} placeholder="e.g. SD-2026-001" />
              </Field>
              <Field label="Payer Name">
                <Input value={securityForm.payerName} onChange={(e) => setSecurityForm((f) => ({ ...f, payerName: e.target.value }))} placeholder="Tenant name" />
              </Field>
            </div>
            <Field label="Period / Description">
              <Input value={securityForm.period} onChange={(e) => setSecurityForm((f) => ({ ...f, period: e.target.value }))} placeholder="e.g. Security Deposit" />
            </Field>
            {securityForm.mode === "PDC" && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 space-y-3">
                <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide">PDC Details</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Cheque No. *">
                    <Input value={securityForm.chequeNo} onChange={(e) => setSecurityForm((f) => ({ ...f, chequeNo: e.target.value }))} placeholder="e.g. CHQ-SD-001" />
                  </Field>
                  <Field label="Bank">
                    <Input value={securityForm.bank} onChange={(e) => setSecurityForm((f) => ({ ...f, bank: e.target.value }))} placeholder="e.g. QNB" />
                  </Field>
                </div>
                <Field label="Cheque Date">
                  <Input type="date" value={securityForm.chequeDate} onChange={(e) => setSecurityForm((f) => ({ ...f, chequeDate: e.target.value }))} />
                </Field>
              </div>
            )}
            <Field label="Narration / Notes">
              <Textarea rows={2} value={securityForm.narration} onChange={(e) => setSecurityForm((f) => ({ ...f, narration: e.target.value }))} placeholder="Optional notes..." />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddSecurityOpen(false)}>Cancel</Button>
            <Button onClick={addSecurityVoucher}><ShieldCheck className="mr-2 h-4 w-4" /> Post Security Deposit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EDIT PDC DIALOG ───────────────────────────────────── */}
      <Dialog open={editPdcOpen} onOpenChange={setEditPdcOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /> Edit PDC Cheque</DialogTitle>
            <DialogDescription>Update maturity date, amount, cheque number, or status for this PDC.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cheque No. *">
                <Input value={editPdcForm.chequeNo} onChange={(e) => setEditPdcForm((f) => ({ ...f, chequeNo: e.target.value }))} />
              </Field>
              <Field label="Bank">
                <Input value={editPdcForm.bank} onChange={(e) => setEditPdcForm((f) => ({ ...f, bank: e.target.value }))} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Maturity Date *">
                <Input type="date" value={editPdcForm.date} onChange={(e) => setEditPdcForm((f) => ({ ...f, date: e.target.value }))} />
              </Field>
              <Field label="Amount (QR) *">
                <Input type="number" value={editPdcForm.amount} onChange={(e) => setEditPdcForm((f) => ({ ...f, amount: e.target.value }))} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Status">
                <Select value={editPdcForm.status} onValueChange={(v) => setEditPdcForm((f) => ({ ...f, status: v as PdcStatus }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="received">In Hand / Received</SelectItem>
                    <SelectItem value="deposited">Deposited</SelectItem>
                    <SelectItem value="cleared">Cleared</SelectItem>
                    <SelectItem value="returned">Returned</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Payer Name">
                <Input value={editPdcForm.payerName} onChange={(e) => setEditPdcForm((f) => ({ ...f, payerName: e.target.value }))} />
              </Field>
            </div>
            <Field label="Period / Narration">
              <Input value={editPdcForm.period} onChange={(e) => setEditPdcForm((f) => ({ ...f, period: e.target.value }))} placeholder="e.g. Month 1 rent" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditPdcOpen(false)}>Cancel</Button>
            <Button onClick={saveEditedPdc}><CreditCard className="mr-2 h-4 w-4" /> Save PDC Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── ADD PDC DIALOG ────────────────────────────────────── */}
      <Dialog open={addPdcOpen} onOpenChange={setAddPdcOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Receipt className="h-5 w-5 text-primary" /> Add PDC / Cheque</DialogTitle>
            <DialogDescription>Manually record a post-dated cheque for a lease with custom maturity and amount.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Field label="Lease *">
              <Select value={pdcLeaseId} onValueChange={(id) => {
                setPdcLeaseId(id);
                const l = leases.find((x) => x.id === id);
                if (l) setPdcForm((f) => ({ ...f, payerName: l.tenantName, amount: String(l.monthlyRent) }));
              }}>
                <SelectTrigger><SelectValue placeholder="Select lease" /></SelectTrigger>
                <SelectContent>
                  {leases.map((l) => <SelectItem key={l.id} value={l.id}>{l.tenantName} / {l.unit}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cheque No. *"><Input value={pdcForm.chequeNo} onChange={(e) => setPdcForm((f) => ({ ...f, chequeNo: e.target.value }))} placeholder="e.g. PDC-GF1-001" /></Field>
              <Field label="Bank"><Input value={pdcForm.bank} onChange={(e) => setPdcForm((f) => ({ ...f, bank: e.target.value }))} placeholder="e.g. QNB, CBQ" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Maturity Date *"><Input type="date" value={pdcForm.date} onChange={(e) => setPdcForm((f) => ({ ...f, date: e.target.value }))} /></Field>
              <Field label="Amount (QR) *"><Input type="number" value={pdcForm.amount} onChange={(e) => setPdcForm((f) => ({ ...f, amount: e.target.value }))} placeholder="e.g. 5000" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payer Name"><Input value={pdcForm.payerName} onChange={(e) => setPdcForm((f) => ({ ...f, payerName: e.target.value }))} placeholder="Tenant name" /></Field>
              <Field label="Period / Narration"><Input value={pdcForm.period} onChange={(e) => setPdcForm((f) => ({ ...f, period: e.target.value }))} placeholder="e.g. Month 1 rent / balance" /></Field>
            </div>
            <div className="pt-2">
              <Field label="Upload PDC Document (Optional)">
                <Input type="file" onChange={(e) => setPdcForm((f) => ({ ...f, file: e.target.files?.[0]?.name || "" }))} />
                {pdcForm.file && <p className="text-xs text-muted-foreground mt-1">Selected: {pdcForm.file}</p>}
              </Field>
            </div>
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

      <LifecycleRail />

      <Tabs defaultValue="customers" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="customers">Customer Master</TabsTrigger>
          <TabsTrigger value="reservations">Reservations</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="agreement">Agreement Terms</TabsTrigger>
          <TabsTrigger value="signatures">Signatures</TabsTrigger>
          <TabsTrigger value="pdcs">PDC Register</TabsTrigger>
          <TabsTrigger value="keys">Keys & Check-In</TabsTrigger>
          <TabsTrigger value="renewals">Renewals</TabsTrigger>
          <TabsTrigger value="checkout">Checkout</TabsTrigger>
          <TabsTrigger value="vouchers">Vouchers</TabsTrigger>
          <TabsTrigger value="audit">Audit Flow</TabsTrigger>
          <TabsTrigger value="masters">Masters</TabsTrigger>
        </TabsList>

        <TabsContent value="reservations" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Unit Reservation - Lease Module</CardTitle>
              <CardDescription>Reserving a unit locks it from Available to Reserved until conversion, expiry or release.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-[320px_1fr]">
              <div className="space-y-3 rounded-md border p-4">
                <Field label="Property">
                  <Select value={selectedProperty} onValueChange={setSelectedProperty}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {distinctProperties.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Unit">
                  <Select value={reservationForm.unit} onValueChange={(unit) => setReservationForm((form) => ({ ...form, unit }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {filteredUnits.map((unit) => <SelectItem key={unit.id} value={unit.unit} disabled={unit.status !== "Available"}>{unit.unit} - {unit.status}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Prospective tenant"><Input value={reservationForm.tenantName} onChange={(event) => setReservationForm((form) => ({ ...form, tenantName: event.target.value }))} /></Field>
                <Field label="Lease start"><Input type="date" value={reservationForm.startDate} onChange={(event) => setReservationForm((form) => ({ ...form, startDate: event.target.value }))} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Validity days"><Input type="number" value={reservationForm.validityDays} onChange={(event) => setReservationForm((form) => ({ ...form, validityDays: event.target.value }))} /></Field>
                  <Field label="Rent"><Input type="number" value={reservationForm.rent} onChange={(event) => setReservationForm((form) => ({ ...form, rent: event.target.value }))} /></Field>
                </div>
                <Field label="Remarks"><Textarea value={reservationForm.remarks} onChange={(event) => setReservationForm((form) => ({ ...form, remarks: event.target.value }))} /></Field>

                {/* ── Token Payment Section ── */}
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

                <Button className="w-full" onClick={() => withBusy("reserve", createReservation)}>
                  {busyAction === "reserve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}
                  Reserve Unit
                </Button>
              </div>
              <DataTable
                columns={["Unit", "Tenant", "Valid Until", "Rent", "Status", "Actions"]}
                rows={reservations.map((reservation) => [
                  reservation.unit,
                  reservation.tenantName,
                  <span className={isExpired(reservation.validUntil) && reservation.status === "reserved" ? "text-red-600" : ""}>{reservation.validUntil}</span>,
                  formatMoney(reservation.rent),
                  <StatusBadge key="status" value={reservation.status} />,
                  <div key="actions" className="flex justify-end gap-2 truncate">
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
            <CardHeader>
              <CardTitle>Customer Master With Duplicate Validation</CardTitle>
              <CardDescription>Duplicate checks run across Qatar ID, passport, CR number, mobile and email before activation.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-[320px_1fr]">
              <div className="space-y-3 rounded-md border p-4">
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
                  </>
                ) : (
                  <Field label="Commercial Registration"><Input value={customerForm.crNumber} onChange={(event) => setCustomerForm((form) => ({ ...form, crNumber: event.target.value }))} /></Field>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Mobile"><Input value={customerForm.mobile} onChange={(event) => setCustomerForm((form) => ({ ...form, mobile: event.target.value }))} /></Field>
                  <Field label="Email"><Input value={customerForm.email} onChange={(event) => setCustomerForm((form) => ({ ...form, email: event.target.value }))} /></Field>
                </div>
                <Field label="Nationality"><Input value={customerForm.nationality} onChange={(event) => setCustomerForm((form) => ({ ...form, nationality: event.target.value }))} /></Field>
                <Field label="Permanent Address"><Textarea value={customerForm.permanentAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, permanentAddress: event.target.value }))} /></Field>
                <Field label="Local Address"><Textarea value={customerForm.localAddress} onChange={(event) => setCustomerForm((form) => ({ ...form, localAddress: event.target.value }))} /></Field>
                {customerForm.type === "company" && (
                  <Field label="Authorized Signatory"><Input value={customerForm.authorizedSignatory} onChange={(event) => setCustomerForm((form) => ({ ...form, authorizedSignatory: event.target.value }))} /></Field>
                )}
                <Field label="Emergency Contact"><Input value={customerForm.emergencyContact} onChange={(event) => setCustomerForm((form) => ({ ...form, emergencyContact: event.target.value }))} /></Field>
                <Field label="Employer / Department"><Input value={customerForm.employerInfo} onChange={(event) => setCustomerForm((form) => ({ ...form, employerInfo: event.target.value }))} /></Field>
                <Button className="w-full" onClick={() => withBusy("customer", createCustomer)}>
                  {busyAction === "customer" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                  Save Customer
                </Button>
              </div>
              <DataTable
                columns={["Name", "Type", "Primary ID", "Contact", "Status", "Actions"]}
                rows={customers.map((customer) => [
                  customer.name,
                  customer.type,
                  customer.qatarId || customer.passport || customer.crNumber || "-",
                  `${customer.mobile || "-"} / ${customer.email || "-"}`,
                  <StatusBadge key="status" value={customer.status} />,
                  <div key="actions" className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => alert("View Customer")}>View</Button>
                    <Button size="sm" variant="outline" onClick={() => alert("Edit Customer")}>Edit</Button>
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
                      <Button size="sm" variant="outline" onClick={() => { setSelectedDocId(document.id); setUploadDocForm({ file: "", fileName: "", issueDate: "", remarks: "" }); setUploadDocOpen(true); }}>Upload</Button>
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
            <CardHeader>
              <CardTitle>Lease Agreement Terms & Payment Schedule Rules</CardTitle>
              <CardDescription>Agreement data now includes payment frequency, PDC count, grace/penalty terms, maintenance, utilities, parking, special clauses and notice period.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Lease", "Lease Period", "Rent / Frequency", "PDCs", "Grace / Penalty", "Responsibilities", "Facilities / Clauses", "Renewal Notice", "Actions"]}
                rows={leases.map((lease) => [
                  `${lease.tenantName} / ${lease.unit}`,
                  `${showDate(lease.startDate)} to ${showDate(lease.endDate)}`,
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
                    `Tenant: ${lease.tenantSignedAt || "-"}; file: ${lease.signedDocument || "-"}; received by: ${lease.receivedBy || "-"}; landlord package: ${lease.landlordPackageSubmittedAt || "-"}; shared: ${lease.sharedWithTenant ? "Yes" : "No"}`,
                    <div key="actions" className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setSignatureWorkflowLease(lease); setTenantSignForm({ signedAt: today.toISOString().split("T")[0], signedDocument: "", receivedBy: "Leasing Department", remarks: "" }); setTenantSignOpen(true); }}>Tenant Sign</Button>
                      <Button size="sm" variant="outline" onClick={() => {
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
                          return {
                            chequeNo: `PDC-${lease.unit.replace(/\W/g, "")}-${String(i + 1).padStart(3, "0")}`,
                            bank: "QNB",
                            date: addDays(firstDate, i * 30),
                            amount,
                            period: `Cheque ${i + 1} of ${count}`,
                          };
                        });
                        setCollectForm({
                          paymentMode: "PDC",
                          chequeBank: "QNB",
                          payerName: lease.tenantName,
                          depositAmount: String(lease.securityDeposit),
                          depositMode: "Cash",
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
                      }}>Collect</Button>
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
                      <Button size="sm" variant="outline" onClick={() => { setSignatureWorkflowLease(lease); setSubmitLandlordForm({ submittedTo: "", submittedAt: today.toISOString().split("T")[0], docsSent: "Email", notes: "", proofFile: "" }); setSubmitLandlordOpen(true); }}>Submit Landlord</Button>
                      <Button size="sm" variant="outline" onClick={() => { setSignatureWorkflowLease(lease); setLandlordSignForm({ signedAt: today.toISOString().split("T")[0], signedBy: "", signedDocument: "", sharedWithTenant: true, remarks: "" }); setLandlordSignOpen(true); }}>Landlord Sign</Button>
                    </div>,
                  ];
                })}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pdcs" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>PDC Register & Maturity Schedules</CardTitle>
                  <CardDescription>Post-dated cheques with maturity dates, amounts, bank information, and status tracking.</CardDescription>
                </div>
                <Button size="sm" onClick={() => { setPdcLeaseId(leases[0]?.id || ""); const l = leases[0]; setPdcForm({ chequeNo: "", bank: "QNB", date: today.toISOString().split("T")[0], amount: l ? String(l.monthlyRent) : "", file: "", payerName: l?.tenantName || "", period: "" }); setAddPdcOpen(true); }}>
                  <Receipt className="mr-2 h-4 w-4" /> Add PDC
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={["Cheque No.", "Lease / Tenant", "Bank", "Maturity Date", "Period / Narration", "Amount", "Status", "Actions"]}
                rows={pdcs.map((pdc) => {
                  const lease = leases.find((item) => item.id === pdc.leaseId);
                  return [
                    pdc.chequeNo,
                    lease ? `${lease.tenantName} (${lease.unit})` : pdc.leaseId,
                    pdc.bank,
                    pdc.date,
                    pdc.period || "-",
                    formatMoney(pdc.amount),
                    <StatusBadge key="status" value={pdc.status} />,
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => {
                        setEditingPdc(pdc);
                        setEditPdcForm({
                          chequeNo: pdc.chequeNo,
                          bank: pdc.bank,
                          date: pdc.date,
                          amount: String(pdc.amount),
                          status: pdc.status,
                          payerName: pdc.payerName || "",
                          period: pdc.period || "",
                        });
                        setEditPdcOpen(true);
                      }}>
                        Edit / Maturity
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
                    notice ? <StatusBadge key="notice" value={notice.status} /> : "-",
                    handover ? `${handover.keys} ${handover.keyType || "keys"}, ${handover.accessCards} cards` : "-",
                    checkIn ? `${checkIn.condition}, ${checkIn.photos} photos, maintenance: ${checkIn.pendingMaintenance || "None"}` : "-",
                    <div key="actions" className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setKeysWorkflowLease(lease); setKeyNotifyForm({ handoverAt: addDays(today, 1), handoverTime: "10:00", recipients: ["Tenant", "Property Manager", "Concerned Property Staff", "Security", "Maintenance"], authorizedCollector: lease.tenantName, keysSummary: "2 metal keys, 2 access cards, 1 parking remote", staffContact: "Property Manager - +974 4400 2200", outstandingRequirements: "None", note: "" }); setKeyNotifyOpen(true); }}>Notify</Button>
                      <Button size="sm" variant="outline" disabled={!(notice && notice.status === "sent")} onClick={() => { setKeysWorkflowLease(lease); setHandoverForm({ handoverAt: notice?.handoverAt || addDays(today, 1), handoverTime: notice?.handoverTime || "10:00", keys: "2", keyType: "Metal door keys", accessCards: "2", parkingRemotes: "1", parkingDeviceDetails: "Remote for covered parking bay", electricityMeterReading: "", waterMeterReading: "", issuedBy: "Property Manager", collectorName: notice?.authorizedCollector || lease.tenantName, tenantAcknowledgement: "Tenant acknowledged receipt of keys and access items.", note: "" }); setHandoverOpen(true); }}>Handover</Button>
                      <Button size="sm" variant="outline" disabled={!handover} onClick={() => { setKeysWorkflowLease(lease); setCheckInForm({ condition: "Good", furnitureCondition: "Good", fixturesCondition: "Good", wallFloorCeilingCondition: "Good", acCondition: "Operational", electricityMeter: "", waterMeter: "", chillerMeterReading: "", damages: "", pendingMaintenance: "", photos: "8", note: "" }); setCheckInOpen(true); }}>Check-In</Button>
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
                      <Button size="sm" variant="outline" onClick={() => setRenewals((items) => items.map((item) => item.id === renewal.id ? { ...item, status: "under_discussion" } : item))}>Discuss</Button>
                      <Button size="sm" variant="outline" onClick={() => openRenewalModal(renewal)}>Renew</Button>
                      {lease && <Button size="sm" variant="outline" onClick={() => { setCheckoutWorkflowLease(lease); setStartCheckoutForm({ noticeDate: today.toISOString().split("T")[0], moveOutDate: lease.endDate, inspectionDate: addDays(new Date(lease.endDate), -3), notes: "", outstandingCharges: "Pending finance confirmation", utilityClearanceRequirements: "Final utility clearance required before checkout closure", keyReturnRequirements: "Return all keys, access cards, parking remotes and property items", missingItems: "", cleaningCharges: "0", restorationCharges: "0" }); setStartCheckoutOpen(true); }}>Non-Renew</Button>}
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
                    <Button key="action" size="sm" variant="outline" onClick={() => { setSelectedCheckout(checkout); setCompleteCheckoutForm({ condition: "Repair required", electricityMeter: "", waterMeter: "", damages: "", missingItems: "", cleaningCharges: "0", restorationCharges: "0", outstandingRent: "0", damagesAmount: "650", utilityCharges: "220", otherDeductions: "0", photos: "12", financeClearance: false, utilityClearance: false, keysReturned: false, unitDisposition: "Vacant - Under Maintenance" }); setCompleteCheckoutOpen(true); }} disabled={checkout.status === "ready_for_settlement" || checkout.status === "closed"}>Complete Inspection</Button>,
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
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Detailed Voucher Accounting</CardTitle>
                  <CardDescription>Named financial documents model rent receipt, deposit, PDC clearance, cheque return, rental income and settlement.</CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => { setSecurityLeaseId(leases[0]?.id || ""); const sl = leases[0]; setSecurityForm({ mode: "Cash", amount: sl ? String(sl.securityDeposit) : "", receiptNo: "", payerName: sl?.tenantName || "", period: "Security Deposit", narration: "", chequeNo: "", bank: "", chequeDate: today.toISOString().split("T")[0] }); setAddSecurityOpen(true); }}>
                    <ShieldCheck className="mr-2 h-4 w-4" /> Add Security
                  </Button>
                  <Button size="sm" onClick={() => { setPdcLeaseId(leases[0]?.id || ""); setPdcForm({ chequeNo: "", bank: "", date: today.toISOString().split("T")[0], amount: "", file: "", payerName: "", period: "" }); setAddPdcOpen(true); }}>
                    <Receipt className="mr-2 h-4 w-4" /> Add PDC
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
                      <Button size="sm" variant="outline" disabled={voucher.status !== "draft"} onClick={() => {
                        setVouchers((items) => items.map((item) => item.id === voucher.id ? { ...item, status: "posted" } : item));
                        setSharedVouchers((prev) => prev.map((item) => item.id === voucher.id ? { ...item, status: "posted" as const } : item));
                      }}>Post</Button>
                      <Button size="sm" variant="outline" disabled={voucher.status === "draft" || voucher.status === "shared"} onClick={() => {
                        setVouchers((items) => items.map((item) => item.id === voucher.id ? { ...item, status: "shared" } : item));
                        setSharedVouchers((prev) => prev.map((item) => item.id === voucher.id ? { ...item, status: "shared" as const } : item));
                      }}>Share</Button>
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

        <TabsContent value="masters">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 max-lg:[&>:last-child:nth-child(odd)]:col-span-2">
            <MasterCard title="Reservation Status Master" icon={<Lock className="h-4 w-4" />} items={reservationStatusMasters} />
            <MasterCard title="Customer Identity Master" icon={<ShieldCheck className="h-4 w-4" />} items={customerIdentityMasters} />
            <MasterCard title="Document Verification Master" icon={<FileCheck2 className="h-4 w-4" />} items={documentVerificationMasters} />
            <MasterCard title="Lease Status Master" icon={<FileSignature className="h-4 w-4" />} items={leaseStatusMasters} />
            <MasterCard title="Key Handover Master" icon={<KeyRound className="h-4 w-4" />} items={keyHandoverMasters} />
            <MasterCard title="Settlement Master" icon={<Wallet className="h-4 w-4" />} items={securitySettlementMasters} />
            <MasterCard title="Voucher Document Master" icon={<Receipt className="h-4 w-4" />} items={voucherDocumentMasters} />
          </div>
        </TabsContent>
      </Tabs>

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
                  <Wallet className="h-4 w-4" />
                  Download Receipt
                </Button>
              </a>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
        <div className="flex items-center justify-between">
          <CardTitle className="text-xs font-medium uppercase text-muted-foreground">{label}</CardTitle>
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
  return (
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
          ) : rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="align-middle">
              {row.map((cell, cellIndex) => (
                <td key={`${rowIndex}-${cellIndex}`} className="px-4 py-3 last:text-right">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
