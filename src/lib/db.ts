// src/lib/db.ts
// REST-backed DB Compatibility Proxy
// Replaces direct DB calls with Express + Prisma + MariaDB REST endpoints
import { authApi, dbApi, request } from './api-client';
import { hydrateKv, resetKvCache } from './kv-store';

class QueryBuilder<T = any> {
  private tableName: string;
  private _where: Record<string, any> = {};
  private _select: string = '*';
  private _orderBy?: any;
  private _skip?: number;
  private _take?: number;
  private _single = false;
  private _maybeSingle = false;
  private _countOnly = false;
  private _action: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private _payload: any = null;
  private _onConflict?: string;

  /** B2: Compose a new filter condition for a column, merging with existing filters via AND */
  private _addWhere(column: string, condition: any) {
    if (this._where[column] !== undefined) {
      // Column already has a filter — compose with AND
      const existing = this._where[column];
      delete this._where[column];
      if (!this._where.AND) this._where.AND = [];
      const existingCond = { [column]: existing };
      const newCond = { [column]: condition };
      this._where.AND.push(existingCond, newCond);
    } else {
      this._where[column] = condition;
    }
  }

  constructor(tableName: string) {
    this.tableName = tableName;
  }

  select(columns: string = '*', options?: { count?: string; head?: boolean }) {
    this._select = columns;
    if (options?.head) this._countOnly = true;
    return this;
  }

  eq(column: string, value: any) {
    this._where[column] = value;
    return this;
  }

  neq(column: string, value: any) {
    this._where[column] = { not: value };
    return this;
  }

  gt(column: string, value: any) {
    this._addWhere(column, { gt: value });
    return this;
  }

  gte(column: string, value: any) {
    this._addWhere(column, { gte: value });
    return this;
  }

  lt(column: string, value: any) {
    this._addWhere(column, { lt: value });
    return this;
  }

  lte(column: string, value: any) {
    this._addWhere(column, { lte: value });
    return this;
  }

  in(column: string, values: any[]) {
    this._addWhere(column, { in: values });
    return this;
  }

  is(column: string, value: any) {
    this._where[column] = value;
    return this;
  }

  like(column: string, pattern: string) {
    const clean = String(pattern).replace(/%/g, '');
    this._where[column] = { contains: clean };
    return this;
  }

  ilike(column: string, pattern: string) {
    const clean = String(pattern).replace(/%/g, '');
    this._where[column] = { contains: clean };
    return this;
  }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this._orderBy = { [column]: options?.ascending === false ? 'desc' : 'asc' };
    return this;
  }

  limit(count: number) {
    this._take = count;
    return this;
  }

  range(from: number, to: number) {
    this._skip = from;
    this._take = Math.max(0, to - from + 1);
    return this;
  }

  single() {
    this._single = true;
    return this;
  }

  maybeSingle() {
    this._maybeSingle = true;
    return this;
  }

  insert(data: any) {
    this._action = 'insert';
    this._payload = data;
    return this;
  }

  update(data: any) {
    this._action = 'update';
    this._payload = data;
    return this;
  }

  delete() {
    this._action = 'delete';
    return this;
  }

  upsert(data: any, options?: { onConflict?: string }) {
    this._action = 'upsert';
    this._payload = data;
    this._onConflict = options?.onConflict;
    return this;
  }

  not(column: string, operator: string, value: any) {
    if (operator === 'is' && value === null) {
      this._addWhere(column, { not: null });
    } else if (operator === 'in') {
      this._addWhere(column, { notIn: Array.isArray(value) ? value : [value] });
    } else {
      this._addWhere(column, { not: value });
    }
    return this;
  }

  match(obj: Record<string, any>) {
    Object.assign(this._where, obj);
    return this;
  }

  filter(column: string, operator: string, value: any) {
    if (operator === 'eq') this._addWhere(column, value);
    else if (operator === 'neq') this._addWhere(column, { not: value });
    else if (operator === 'gt') this._addWhere(column, { gt: value });
    else if (operator === 'gte') this._addWhere(column, { gte: value });
    else if (operator === 'lt') this._addWhere(column, { lt: value });
    else if (operator === 'lte') this._addWhere(column, { lte: value });
    else if (operator === 'in') this._addWhere(column, { in: Array.isArray(value) ? value : [value] });
    else if (operator === 'like' || operator === 'ilike') this._addWhere(column, { contains: String(value).replace(/%/g, '') });
    else this._addWhere(column, value);
    return this;
  }

  contains(column: string, value: any) {
    this._addWhere(column, { contains: value });
    return this;
  }

  overlaps(column: string, value: any) {
    this._addWhere(column, { hasSome: value });
    return this;
  }

  // PostgREST-style OR filter: "col.eq.x,col.ilike.%y%,col.is.null,col.in.(a,b)".
  // Must be applied: if ignored, update()/delete() chained with .or() hit EVERY row.
  or(clause: string) {
    const parts: string[] = [];
    let depth = 0;
    let cur = '';
    for (const ch of String(clause || '')) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) parts.push(cur);

    const conds: any[] = [];
    for (const part of parts) {
      const m = part.match(/^([^.]+)\.([^.]+)\.(.*)$/s);
      if (!m) continue;
      const [, col, op, rawVal] = m;
      if (op === 'eq') conds.push({ [col]: rawVal });
      else if (op === 'neq') conds.push({ [col]: { not: rawVal } });
      else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') conds.push({ [col]: { [op]: rawVal } });
      else if (op === 'is') conds.push({ [col]: rawVal === 'null' ? null : rawVal === 'true' });
      else if (op === 'in') conds.push({ [col]: { in: rawVal.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim().replace(/^"|"$/g, '')) } });
      else if (op === 'like' || op === 'ilike') {
        const starts = rawVal.startsWith('%');
        const ends = rawVal.endsWith('%');
        const core = rawVal.replace(/^%|%$/g, '');
        if (starts && ends) conds.push({ [col]: { contains: core } });
        else if (ends) conds.push({ [col]: { startsWith: core } });
        else if (starts) conds.push({ [col]: { endsWith: core } });
        else conds.push({ [col]: core });
      }
    }
    if (conds.length) {
      // Combine with any existing OR groups via AND so multiple .or() calls all apply.
      const existing = this._where.AND ? [].concat(this._where.AND) : [];
      this._where.AND = [...existing, { OR: conds }];
    } else {
      // An unparseable clause must never widen a write to the whole table.
      this._where.AND = [...(this._where.AND ? [].concat(this._where.AND) : []), { id: '__no_match__' }];
    }
    return this;
  }

  // Promise implementation (thenable)
  async then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    try {
      let result: any;
      if (this._action === 'upsert') {
        const res = await dbApi.upsert(this.tableName, this._payload, this._onConflict);
        result = { data: res.data, error: res.error ? { message: res.error } : null };
      } else if (this._action === 'insert') {
        const res = await dbApi.insert(this.tableName, this._payload);
        result = { data: res.data, error: res.error ? { message: res.error } : null };
      } else if (this._action === 'update') {
        const res = await dbApi.update(this.tableName, this._where, this._payload);
        result = { data: res.data, error: res.error ? { message: res.error } : null };
      } else if (this._action === 'delete') {
        const res = await dbApi.delete(this.tableName, this._where);
        result = { data: res.data, error: res.error ? { message: res.error } : null };
      } else {
        const res = await dbApi.query(this.tableName, {
          select: this._select,
          where: this._where,
          orderBy: this._orderBy,
          skip: this._skip,
          take: this._take,
          single: this._single,
          maybeSingle: this._maybeSingle,
          countOnly: this._countOnly,
        });
        result = {
          data: res.data,
          error: res.error ? { message: res.error } : null,
          count: res.count ?? (Array.isArray(res.data) ? res.data.length : res.data ? 1 : 0),
        };
      }

      if (onfulfilled) return onfulfilled(result);
      return result;
    } catch (err: any) {
      // B5: Surface errors (including unknown tables) instead of silently returning empty data
      console.error(`[db ${this._action} ${this.tableName}]`, err?.message || err);
      const errResult = { data: null, error: { message: err?.message || 'Database request failed' } };
      if (onfulfilled) return onfulfilled(errResult);
      if (onrejected) return onrejected(err);
      return errResult as any;
    }
  }
}

const authListeners: Set<(event: string, session: any) => void> = new Set();

const authClient = {
  signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
    try {
      const res = await authApi.login(email, password);
      await hydrateKv().catch(() => {}); // load this tenant's saved data for the new session
      const session: any = {
        access_token: 'session-cookie',
        token_type: 'bearer',
        user: {
          id: res.user.id,
          email: res.user.email,
          role: res.user.role,
          app_metadata: {},
          aud: 'authenticated',
          created_at: new Date().toISOString(),
          user_metadata: {
            role: res.user.role,
            full_name: res.user.full_name,
            tenant_id: res.user.tenant_id,
            customer_id: (res.user as any)?.customer_id || '',
          },
        },
      };
      authListeners.forEach((cb) => cb('SIGNED_IN', session));
      return { data: { user: session.user, session }, error: null };
    } catch (err: any) {
      return { data: { user: null, session: null }, error: { message: err.message || 'Login failed' } };
    }
  },

  getSession: async () => {
    try {
      // Session is the httpOnly cookie; the server validates it.
      const res = await authApi.getSession();
      if (!res?.user) return { data: { session: null }, error: null };
      const session: any = {
        access_token: 'session-cookie',
        token_type: 'bearer',
        user: {
          id: res.user.id,
          email: res.user.email,
          role: res.user.role,
          app_metadata: {},
          aud: 'authenticated',
          created_at: new Date().toISOString(),
          user_metadata: {
            role: res.user.role,
            full_name: res.user.full_name,
            tenant_id: res.user.tenant_id,
            customer_id: (res.user as any)?.customer_id || '',
          },
        },
      };
      return { data: { session }, error: null };
    } catch (err: any) {
      return { data: { session: null }, error: null };
    }
  },

  getUser: async () => {
    const { data } = await authClient.getSession();
    return { data: { user: data.session?.user || null }, error: null };
  },

  signOut: async () => {
    await authApi.logout();
    resetKvCache();
    authListeners.forEach((cb) => cb('SIGNED_OUT', null));
    return { error: null };
  },

  onAuthStateChange: (callback: (event: string, session: any) => void) => {
    authListeners.add(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => authListeners.delete(callback),
        },
      },
    };
  },

  signUp: async (credentials: any) => {
    return { data: { user: { id: 'temp-id', email: credentials?.email } as any, session: null }, error: null };
  },

  updateUser: async (_attributes: any) => {
    return { data: { user: null }, error: null };
  },

  refreshSession: async () => {
    const { data } = await authClient.getSession();
    return { data: { session: data?.session, user: data?.session?.user }, error: null };
  },

  resetPasswordForEmail: async (_email: string, _opts?: any) => {
    return { data: {}, error: null };
  },
};

export const db = {
  auth: authClient,
  from: <T = any>(tableName: string) => new QueryBuilder<T>(tableName),
  rpc: async (fn: string, params?: any) => {
    try {
      const res = await dbApi.rpc(fn, params);
      return { data: res.data, error: res.error ? { message: res.error } : null };
    } catch (err: any) {
      return { data: null, error: { message: err.message } };
    }
  },
  storage: {
    from: (_bucket: string) => ({
      upload: async (_path?: string, _file?: any, _opts?: any) => ({ data: { path: _path || '' }, error: null }),
      getPublicUrl: (path: string) => ({ data: { publicUrl: path } }),
    }),
  },
  channel: (_name?: string) => {
    const ch: any = {
      on: (_event?: any, _filter?: any, _callback?: any) => ch,
      subscribe: (cb?: (status: string) => void) => {
        if (cb) setTimeout(() => cb('SUBSCRIBED'), 0);
        return ch;
      },
      unsubscribe: () => ch,
    };
    return ch;
  },
  removeChannel: (_channel?: any) => {},
};



// ---- Typed Helpers ----

export type Property = {
  id: string;
  host_id: string;
  title: string;
  description: string | null;
  property_type: string;
  address: string;
  city: string;
  state?: string;
  zip_code?: string;
  country: string;
  max_guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  base_price_per_night: number;
  cleaning_fee: number;
  is_active: boolean;
  created_at: string;
  room_details?: any;
  amenities?: string[];
  property_images?: { image_url: string; is_primary: boolean }[];
  kahramaa_number?: string;
  municipality_details?: any;
  // ERP Extended Fields
  property_code?: string;
  cost_center_code?: string;
  cost_center_name?: string;
  property_category?: string;
  ownership_type?: string;
  area_zone?: string;
  street_building_name?: string;
  /** Arabic wording of the zone / street, and the owner's details, printed on the lease contract. */
  area_zone_ar?: string;
  street_building_name_ar?: string;
  landlord_name?: string;
  landlord_name_ar?: string;
  landlord_po_box?: string;
  plot_building_no?: string;
  title_deed_no?: string;
  municipality_ref_no?: string;
  property_manager?: string;
  no_of_floors?: number;
  no_of_units?: number;
  total_built_up_area_sqm?: number;
  common_area_sqm?: number;
  parking_count?: number;
  no_of_elevators?: number;
  completion_date?: string;
  handover_date?: string;
  documents_received?: boolean;
  remarks?: string;
  year_built?: number;
  total_floors?: number;
  total_units?: number;
  property_status?: string;
  contact_person?: string;
  mobile_number?: string;
  email?: string;
  alternate_contact?: string;
  landmark?: string;
};

export type Booking = {
  id: string;
  property_id: string;
  guest_id: string;
  check_in: string;
  check_out: string;
  guests_count: number;
  total_price: number;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED';
  created_at: string;
  properties?: Pick<Property, 'title' | 'city' | 'country'> & {
    property_images?: { image_url: string }[];
  };
};

export type Profile = {
  id: string;
  role: 'GUEST' | 'HOST' | 'ADMIN' | 'SUPER_ADMIN' | 'SALES' | 'OWNER' | 'PROP_MGR' | 'LEASING' | 'FINANCE' | 'CASHIER' | 'MAINTENANCE' | 'TENANT';
  full_name: string;
  avatar_url: string | null;
};

export type Customer = {
  id: string;
  customer_code?: string;
  customer_type: 'Individual' | 'Company';
  display_name?: string;
  full_name: string;
  primary_mobile: string;
  mobile_number?: string;
  primary_email?: string;
  email_address?: string;
  current_address?: string;
  preferred_communication?: 'WhatsApp' | 'Email' | 'SMS' | 'Phone Call';
  customer_status?: 'Active' | 'Inactive' | 'Blacklisted' | 'Prospect';
  approval_status?: 'Pending' | 'Approved' | 'Rejected' | 'Under Review';
  remarks?: string;

  // Individual specific fields
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  nationality?: string;
  qatar_id?: string;
  qid_expiry_date?: string;
  passport_number?: string;
  passport_expiry_date?: string;
  date_of_birth?: string;
  gender?: 'Male' | 'Female' | 'Other';
  employer_name?: string;
  designation?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;

  // Company specific fields
  company_legal_name?: string;
  trade_name?: string;
  commercial_registration?: string;
  cr_expiry_date?: string;
  trade_licence_no?: string;
  trade_licence_expiry_date?: string;
  computer_card_no?: string;
  computer_card_expiry_date?: string;
  tax_identification_no?: string;
  registered_office_address?: string;
  billing_address?: string;
  company_telephone?: string;
  website?: string;
  industry_activity?: string;
  authorized_signatory_name?: string;
  signatory_qid_passport?: string;
  authorized_signatory_id?: string;
  signatory_id_expiry_date?: string;
  primary_contact_person?: string;
  contact_designation?: string;
  contact_mobile?: string;
  contact_email?: string;

  permanent_address?: string;
  local_address?: string;
  monthly_income?: number;
  verification_status: 'Pending' | 'Verified' | 'Rejected' | 'Additional Info Required';
  verified_by?: string;
  verified_at?: string;

  // Qatar Credit Bureau / CBNet & Compliance (Article 357 & Default Tracking)
  cbnet_status?: 'Clean' | 'Notice' | 'Blacklisted' | 'Defaulted';
  cbnet_rating?: string;
  cbnet_defaulter_reason?: string;

  created_at: string;
  updated_at: string;
};

export type Lease = {
  id: string;
  unit_id?: string;
  property_id: string;
  customer_id: string;
  lease_number: string;
  lease_status: string;
  commencement_date: string;
  expiry_date: string;
  lease_period_months: number;
  rental_amount: number;
  payment_frequency: 'Monthly' | 'Quarterly' | 'Semi-Annually' | 'Annually';
  security_deposit: number;
  security_deposit_status: 'Pending' | 'Received' | 'Refunded' | 'Adjusted';
  grace_period_days: number;
  fit_out_period_days?: number; // Fit-Out / Grace Period for Commercial Fitment & Permits
  late_penalty_percentage: number;
  late_penalty_fixed: number;
  renewal_terms?: string;
  notice_period_days: number;
  maintenance_responsibility: 'Landlord' | 'Tenant' | 'Shared';
  utility_responsibility: 'Landlord' | 'Tenant' | 'Shared';
  parking_details?: string;
  special_conditions?: string;
  number_of_pdc: number;
  tenant_signed_doc_url?: string;
  landlord_signed_doc_url?: string;
  tenant_signature_date?: string;
  landlord_signature_date?: string;
  signed_by_receiver?: string;
  key_handover_date?: string;
  check_in_report_id?: string;
  check_out_report_id?: string;
  previous_lease_id?: string;

  // Municipal Tenancy Registration (Tawtheeq / توثيق عقود الإيجار) - Law No. 4/2008 & Law No. 6/2022
  tawtheeq_registration_no?: string;
  baladiya_registration_status?: 'Not Submitted' | 'Under Review' | 'Registered' | 'Expired' | 'Exempt';
  tawtheeq_fee_amount?: number;
  tawtheeq_fee_borne_by?: 'Landlord' | 'Tenant' | 'Shared';
  tawtheeq_issue_date?: string;
  tawtheeq_expiry_date?: string;
  tawtheeq_certificate_url?: string;

  created_by?: string;
  created_at: string;
  updated_at: string;
  tenant_name?: string;
  unit_ref?: string;
};

export type Reservation = {
  id: string;
  unit_id?: string;
  prospect_name: string;
  prospect_contact: string;
  prospect_id_type?: string;
  prospect_id_number?: string;
  marketing_agent_id?: string;
  proposed_lease_period?: number;
  expected_start_date?: string;
  proposed_rental_amount?: number;
  reservation_validity?: string;
  special_conditions?: string;
  status: 'Active' | 'Extended' | 'Cancelled' | 'Expired' | 'Converted' | 'Reserved';
  created_at: string;
  updated_at: string;
};

export type KeyHandover = {
  id: string;
  lease_id: string;
  handover_date: string;
  keys_issued: any[];
  access_cards_issued: any[];
  parking_remotes: any[];
  meter_readings: any;
  staff_name: string;
  staff_id?: string;
  created_at: string;
};

export type InspectionReport = {
  id: string;
  lease_id: string;
  inspection_type: 'Check-In' | 'Check-Out';
  inspection_date: string;
  unit_condition: any;
  furniture: any;
  appliances: any;
  fixtures: any;
  meter_readings: any;
  keys_access: any;
  photos: any[];
  damages: any[];
  pending_work: any[];
  inspector_name: string;
  tenant_acknowledged: boolean;
  created_at: string;
  updated_at: string;
};

// ---- Data Fetchers ----

/** Fetch all active properties (for landing page / search) */
export async function fetchProperties(options?: { city?: string }) {
  let query = db
    .from('properties')
    .select('*, property_images(image_url, is_primary)')
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (options?.city) {
    query = query.ilike('city', `%${options.city}%`);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data as Property[];
}

/** Fetch a single property by ID */
export async function fetchPropertyById(id: string) {
  const { data, error } = await db
    .from('properties')
    .select('*, property_images(image_url, is_primary)')
    .eq('id', id)
    .single();

  if (error) throw error;
  return data as Property;
}

/** Fetch all properties owned by a host */
export async function fetchHostProperties(hostId: string) {
  const { data, error } = await db
    .from('properties')
    .select('*, property_images(image_url, is_primary)')
    .eq('host_id', hostId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data as Property[];
}

/** Fetch all properties (Admin View) */
export async function fetchAllProperties() {
  const { data, error } = await db
    .from('properties')
    .select('*, property_images(image_url, is_primary)')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data as Property[];
}

/** Columns present on public.properties (PostgREST schema). */
const PROPERTIES_WRITE_KEYS = new Set([
  'host_id',
  'title',
  'description',
  'property_type',
  'address',
  'city',
  'country',
  'location',
  'max_guests',
  'bedrooms',
  'beds',
  'bathrooms',
  'base_price_per_night',
  'cleaning_fee',
  'is_active',
  'property_code',
  'cost_center_code',
  'cost_center_name',
  'property_category',
  'ownership_type',
  'area_zone',
  'street_building_name',
  'area_zone_ar',
  'street_building_name_ar',
  'landlord_name',
  'landlord_name_ar',
  'landlord_po_box',
  'plot_building_no',
  'title_deed_no',
  'municipality_ref_no',
  'property_manager',
  'no_of_floors',
  'no_of_units',
  'total_built_up_area_sqm',
  'common_area_sqm',
  'parking_count',
  'no_of_elevators',
  'completion_date',
  'handover_date',
  'documents_received',
  'remarks',
  'year_built',
  'total_floors',
  'total_units',
  'property_status',
  'contact_person',
  'mobile_number',
  'email',
  'alternate_contact',
  'postal_code',
  'landmark',
]);

function sanitizePropertyWritePayload<T extends Record<string, unknown>>(payload: T): T {
  const sanitized = {} as T;
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (key === 'zip_code') {
      (sanitized as Record<string, unknown>).postal_code = value;
      continue;
    }
    if (
      key === 'amenities' ||
      key === 'room_details' ||
      key === 'municipality_details' ||
      key === 'kahramaa_number' ||
      key === 'state'
    ) {
      continue;
    }
    if (PROPERTIES_WRITE_KEYS.has(key)) {
      (sanitized as Record<string, unknown>)[key] = value;
    }
  }
  return sanitized;
}

/** Create a new property listing */
export async function createProperty(payload: Omit<Property, 'id' | 'created_at' | 'property_images'>) {
  const { data, error } = await db
    .from('properties')
    .insert(sanitizePropertyWritePayload(payload as Record<string, unknown>))
    .select()
    .single();

  if (error) throw error;
  return data as Property;
}

/** Update an existing property */
export async function updateProperty(id: string, payload: Partial<Omit<Property, 'id' | 'created_at' | 'property_images'>>) {
  const { data, error } = await db
    .from('properties')
    .update({
      ...sanitizePropertyWritePayload(payload as Record<string, unknown>),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data as Property;
}

/** Update property images */
export async function updatePropertyImages(propertyId: string, images: { image_url: string; is_primary: boolean; display_order: number }[]) {
  const { error: deleteError } = await db
    .from('property_images')
    .delete()
    .eq('property_id', propertyId);
  
  if (deleteError) throw deleteError;

  if (images.length > 0) {
    const payload = images.map(img => ({ ...img, property_id: propertyId }));
    const { error: insertError } = await db
      .from('property_images')
      .insert(payload);
    if (insertError) throw insertError;
  }
}

/** Fetch bookings for a guest */
export async function fetchGuestBookings(guestId: string) {
  const { data, error } = await db
    .from('bookings')
    .select('*, properties(title, city, country, property_images(image_url))')
    .eq('guest_id', guestId)
    .order('check_in', { ascending: false });

  if (error) throw error;
  return data as Booking[];
}

/** Fetch bookings for all host's properties */
export async function fetchHostBookings(hostId: string) {
  // Related-table filters ('properties.host_id') are not supported by the query API, so scope by property ids.
  const { data: props, error: propErr } = await db.from('properties').select('id').eq('host_id', hostId);
  if (propErr) throw propErr;
  const ids = (props ?? []).map((p: any) => p.id);
  if (!ids.length) return [];
  const { data, error } = await db
    .from('bookings')
    .select('*, properties(title, city, host_id)')
    .in('property_id', ids)
    .order('check_in', { ascending: true });

  if (error) throw error;
  return data;
}
// ---- Finance Types ----

export type GLAccount = {
  id: string;
  code: string;
  name_en: string;
  name_ar?: string;
  type: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  parent_id?: string;
  currency: string;
  is_postable: boolean;
  created_at: string;
};

export type JournalEntry = {
  id: string;
  je_no: string;
  posting_date: string;
  period: string;
  source_module: string;
  source_id?: string;
  narration?: string;
  status: 'draft' | 'posted' | 'reversed';
  created_at: string;
  journal_lines?: JournalLine[];
};

export type JournalLine = {
  id: string;
  je_id: string;
  line_no: number;
  account_id: string;
  debit: number;
  credit: number;
  cost_center_id?: string;
  property_id?: string;
  unit_id?: string;
  owner_id?: string;
  currency: string;
  fx_rate: number;
  gl_accounts?: Pick<GLAccount, 'code' | 'name_en' | 'type'>;
};

export type Invoice = {
  id: string;
  customer_id?: string;
  lease_id?: string;
  type: 'rent' | 'maintenance' | 'service' | 'deposit_deduction' | 'community';
  lines: any;
  total: number;
  status: string;
  created_at: string;
};

export type CustomerDraft = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  type?: string;
  national_id?: string;
  notes?: string;
  pending_uploads?: string;
  created_at: string;
};

export type ARLedger = {
  id: string;
  customer_id?: string;
  lease_id?: string;
  reference: string;
  type: 'invoice' | 'receipt' | 'credit_note' | 'debit_note';
  date: string;
  amount: number;
  balance: number;
  status: 'open' | 'partial' | 'closed';
  created_at: string;
};

// ---- Finance Fetchers ----

export async function fetchGLAccounts() {
  const { data, error } = await db
    .from('gl_accounts')
    .select('*')
    .order('code', { ascending: true });

  if (error) throw error;
  return data as GLAccount[];
}

export async function fetchJournalEntries() {
  const { data, error } = await db
    .from('journal_entries')
    .select('*, journal_lines(*, gl_accounts(code, name_en, type))')
    .order('posting_date', { ascending: false });

  if (error) throw error;
  return data as JournalEntry[];
}

// ---- Maintenance Types ----

export type MaintenanceTicket = {
  id: string;
  property_id: string | null;
  unit_ref: string | null;
  title: string;
  description: string | null;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'new' | 'assigned' | 'dispatched' | 'scheduled' | 'in_progress' | 'resolved' | 'completed' | 'closed' | 'cancelled';
  assignee: string | null;
  host_id: string | null;
  reported_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type InventoryPart = {
  id: string;
  name: string;
  sku?: string;
  quantity_on_hand: number;
  unit_cost: number;
  created_at: string;
  procurement_item_id?: string | null;
  unit_of_measure?: string;
};

export type MaterialUsage = {
  id: string;
  ticket_id: string;
  part_id?: string;
  quantity: number;
  cost: number;
  created_at: string;
  procurement_item_id?: string | null;
};

export type PropertyImage = {
  id: string;
  property_id: string;
  image_url: string;
  is_primary: boolean;
  display_order: number;
};

// HRMS Assets
export type Asset = {
  id: string;
  asset_code?: string;
  asset_name: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  model?: string;
  serial_number?: string;
  ownership_type?: string;
  purchase_date?: string;
  supplier?: string;
  purchase_cost?: number;
  warranty_expiry_date?: string;
  warranty_status?: string;
  department_id?: string;
  department?: string;
  assigned_property_id?: string;
  assigned_property_code?: string;
  assigned_unit_id?: string;
  assigned_unit_code?: string;
  assigned_employee_id?: string;
  assigned_employee_name?: string;
  assignment_date?: string;
  asset_condition?: string;
  asset_status?: string;
  life_of_asset?: number;
  depreciation_method?: string;
  depreciation_rate?: number;
  salvage_value?: number;
  opening_cost?: number;
  last_service_date?: string;
  next_service_date?: string;
  return_date?: string;
  disposal_date?: string;
  addition_during_year?: number;
  total_asset_value?: number;
  disposal_value?: number;
  opening_accumulated_depreciation?: number;
  current_year_depreciation?: number;
  closing_accumulated_depreciation?: number;
  net_book_value?: number;
  remarks?: string;
  description?: string;
  created_at: string;
  updated_at: string;
  
  // Joins
  departments?: { name: string };
  employees?: { first_name: string; last_name: string };
  properties?: { title: string; property_code?: string };
  units?: { unit_code: string; unit_number?: string };
};

export async function fetchMaintenanceTickets(filters?: { property_id?: string; host_id?: string }) {
  let query = db
    .from('maintenance_tickets')
    .select('*')
    .order('created_at', { ascending: false });

  if (filters?.property_id) query = query.eq('property_id', filters.property_id);
  if (filters?.host_id) query = query.eq('host_id', filters.host_id);

  const { data, error } = await query;
  if (error) throw error;
  return data as MaintenanceTicket[];
}

export async function createMaintenanceTicket(payload: Omit<MaintenanceTicket, 'id' | 'created_at' | 'updated_at'>) {
  const { data, error } = await db
    .from('maintenance_tickets')
    .insert(payload)
    .select()
    .single();

  if (error) throw error;
  return data as MaintenanceTicket;
}

export async function updateMaintenanceTicket(id: string, payload: Partial<Omit<MaintenanceTicket, 'id' | 'created_at'>>) {
  const { data, error } = await db
    .from('maintenance_tickets')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data as MaintenanceTicket;
}

// ---- ERP Types (Leasing, Assets, Approvals) ----

// Old Lease type removed to resolve duplicate identifier error

export type RentSchedule = {
  id: string;
  lease_id: string;
  due_date: string;
  amount: number;
  status: 'unpaid' | 'partially_paid' | 'paid' | 'overdue';
  created_at: string;
};

export type PDC = {
  id: string;
  lease_id?: string;
  cheque_number: string;
  bank_name?: string;
  bank?: string;            // column in pdcs table
  amount: number;
  deposit_date?: string;
  status: 'held' | 'deposited' | 'cleared' | 'bounced' | 'returned' | 'ISSUED' | 'In Hand';
  // Extended fields from "PDC in Hand New" Excel sheet
  unit_name?: string;
  property_code?: string;
  tenant_name?: string;
  maturity_date?: string;
  rent_from_date?: string;
  rent_to_date?: string;
  sl_no?: number;
  status_pdc?: string;
  created_at?: string;
  updated_at?: string;
};

// Old FixedAsset Type (Deprecated in favor of HRMS Asset, keeping for legacy compatibility if needed elsewhere)
export type FixedAsset = {
  id: string;
  property_id: string;
  unit_ref?: string;
  name: string;
  category: string;
  purchase_date?: string;
  purchase_value?: number;
  current_value?: number;
  depreciation_rate?: number;
  status: 'active' | 'maintenance' | 'disposed';
  barcode?: string;
  created_at: string;
  updated_at: string;
};

// --- HRMS Assets API ---
export async function fetchAssets(filters?: { property_id?: string; employee_id?: string }) {
  let query = db.from('assets').select('*, departments(name), employees(first_name, last_name), properties(title, property_code), units(unit_code)').order('created_at', { ascending: false });
  if (filters?.property_id) query = query.eq('assigned_property_id', filters.property_id);
  if (filters?.employee_id) query = query.eq('assigned_employee_id', filters.employee_id);
  const { data, error } = await query;
  if (error) throw error;
  return data as Asset[];
}

export async function createAsset(payload: Partial<Asset>) {
  const { data, error } = await db.from('assets').insert(payload).select().single();
  if (error) throw error;
  return data as Asset;
}

export async function updateAsset(id: string, payload: Partial<Asset>) {
  const { data, error } = await db.from('assets').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id).select().single();
  if (error) throw error;
  return data as Asset;
}

export async function deleteAsset(id: string) {
  const { error } = await db.from('assets').delete().eq('id', id);
  if (error) throw error;
  return true;
}

export async function deleteAllAssets() {
  const { error } = await db.from('assets').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  if (error) throw error;
  return true;
}


export type ApprovalRequest = {
  id: string;
  target_record_id: string;
  target_table: string;
  requested_by: string;
  amount?: number;
  status: 'pending' | 'approved' | 'rejected';
  notes?: string;
  created_at: string;
  updated_at: string;
};

// ---- ERP Fetchers & Mutators ----

// Leases
export async function fetchLeases(filters?: { host_id?: string; property_id?: string }) {
  let query = db.from('leases').select('*').order('created_at', { ascending: false });
  if (filters?.host_id) query = query.eq('host_id', filters.host_id);
  if (filters?.property_id) query = query.eq('property_id', filters.property_id);
  const { data, error } = await query;
  if (error) throw error;
  return data as Lease[];
}

export async function createLease(payload: Omit<Lease, 'id' | 'created_at' | 'updated_at'>) {
  const { data, error } = await db.from('leases').insert(payload).select().single();
  if (error) throw error;
  return data as Lease;
}

export async function updateLease(id: string, payload: Partial<Omit<Lease, 'id' | 'created_at'>>) {
  const { data, error } = await db
    .from('leases').update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id).select().single();
  if (error) throw error;
  return data as Lease;
}

// Rent Schedules
export async function fetchRentSchedules(leaseId: string) {
  const { data, error } = await db
    .from('rent_schedules').select('*').eq('lease_id', leaseId).order('due_date', { ascending: true });
  if (error) throw error;
  return data as RentSchedule[];
}

export async function createRentSchedules(schedules: Omit<RentSchedule, 'id' | 'created_at'>[]) {
  const { data, error } = await db.from('rent_schedules').insert(schedules).select();
  if (error) throw error;
  return data as RentSchedule[];
}

export async function updateRentSchedule(id: string, status: RentSchedule['status']) {
  const { data, error } = await db.from('rent_schedules').update({ status }).eq('id', id).select().single();
  if (error) throw error;
  return data as RentSchedule;
}

// PDCs
export async function fetchPDCs(leaseId?: string) {
  let query = (db.from('pdcs').select('*, leases(tenant_name, unit_ref)') as any).order('deposit_date', { ascending: true });
  if (leaseId) query = query.eq('lease_id', leaseId);
  const { data, error } = await query;
  if (error) throw error;
  return data as (PDC & { leases?: Pick<Lease, 'tenant_name' | 'unit_ref'> })[];
}

export async function createPDC(payload: Omit<PDC, 'id' | 'created_at' | 'updated_at'>) {
  const { data, error } = await db.from('pdcs').insert(payload).select().single();
  if (error) throw error;
  const pdc = data as PDC;

  // Post a GL receipt voucher: Dr 12900001 PDC In Hand / Cr 21400001 Customer PDC Liability
  const chequeNo = pdc.cheque_number || String(pdc.id);
  const voucherNo = `VCH-PDC-RCV-${chequeNo}`;
  const today = new Date().toISOString().split('T')[0];
  try {
    // voucher_number is unique: skip if this cheque's receipt voucher was already posted (avoids 409 and duplicate ledger lines).
    const { data: existingV } = await db.from('fin_vouchers').select('id').eq('voucher_number', voucherNo).maybeSingle();
    const { data: vData, error: vErr } = existingV?.id
      ? { data: null, error: { message: 'duplicate voucher' } as any }
      : await db.from('fin_vouchers').insert({
      voucher_number: voucherNo,
      voucher_date: (pdc as any).deposit_date || (pdc as any).maturity_date || today,
      voucher_type: 'RV',
      description: `PDC Received — Cheque #${chequeNo}`,
      total_amount: pdc.amount,
      status: 'posted',
      posted_at: new Date().toISOString(),
    }).select('id').single();
    if (!vErr && vData?.id) {
      // Insert both ledger lines for this receipt voucher
      await db.from('fin_voucher_lines').insert([
        { voucher_id: vData.id, account_code: '12900001', account_name: 'Rent PDC In Hand', debit_amount: pdc.amount, credit_amount: 0, description: `PDC Received — Cheque #${chequeNo}` },
        { voucher_id: vData.id, account_code: '21400001', account_name: 'Customer PDC Liability', debit_amount: 0, credit_amount: pdc.amount, description: `PDC Received — Cheque #${chequeNo}` },
      ]);
    }
  } catch (glErr) {
    // Best-effort: GL posting failure should not block PDC creation
    console.warn('[createPDC] GL posting note:', glErr);
  }

  // Notify Finance Store so GL/Trial Balance refresh immediately
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('finance_vouchers_updated'));
  }

  return pdc;
}

export async function updatePDC(id: string, status: PDC['status']) {
  const { data, error } = await db
    .from('pdcs').update({ status }).eq('id', id).select().single();
  if (error) throw error;
  return data as PDC;
}

// AR Ledger
export async function fetchARLedgers(filters?: { lease_id?: string; status?: ARLedger['status'] }) {
  let query = db.from('ar_ledgers').select('*').order('date', { ascending: false });
  if (filters?.lease_id) query = query.eq('lease_id', filters.lease_id);
  if (filters?.status) query = query.eq('status', filters.status);
  const { data, error } = await query;
  if (error) throw error;
  return data as ARLedger[];
}

export async function createAREntry(payload: Omit<ARLedger, 'id' | 'created_at'>) {
  const { data, error } = await db.from('ar_ledgers').insert(payload).select().single();
  if (error) throw error;
  return data as ARLedger;
}

export async function settleAREntry(id: string) {
  const { data, error } = await db
    .from('ar_ledgers').update({ status: 'closed', balance: 0 }).eq('id', id).select().single();
  if (error) throw error;
  return data as ARLedger;
}

// Journal Entries — Create & Update
export async function createJournalEntry(payload: Omit<JournalEntry, 'id' | 'created_at'>) {
  const { data, error } = await db.from('journal_entries').insert(payload).select().single();
  if (error) throw error;
  return data as JournalEntry;
}

export async function updateJournalEntry(id: string, payload: Partial<Pick<JournalEntry, 'narration' | 'status'>>) {
  const { data, error } = await db.from('journal_entries').update(payload).eq('id', id).select().single();
  if (error) throw error;
  return data as JournalEntry;
}

// Fixed Assets
export async function fetchFixedAssets(filters?: { property_id?: string }) {
  let query = db.from('fixed_assets').select('*').order('created_at', { ascending: false });
  if (filters?.property_id) query = query.eq('property_id', filters.property_id);
  const { data, error } = await query;
  if (error) throw error;
  return data as FixedAsset[];
}

export async function createFixedAsset(payload: Omit<FixedAsset, 'id' | 'created_at' | 'updated_at'>) {
  const { data, error } = await db.from('fixed_assets').insert(payload).select().single();
  if (error) throw error;
  return data as FixedAsset;
}

export async function updateFixedAsset(id: string, payload: Partial<Omit<FixedAsset, 'id' | 'created_at'>>) {
  const { data, error } = await db
    .from('fixed_assets').update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id).select().single();
  if (error) throw error;
  return data as FixedAsset;
}

export async function transferFixedAsset(id: string, newPropertyId: string, newUnitRef: string) {
  const { data, error } = await db
    .from('fixed_assets').update({ property_id: newPropertyId, unit_ref: newUnitRef, updated_at: new Date().toISOString() })
    .eq('id', id).select().single();
  if (error) throw error;
  return data as FixedAsset;
}

// Approvals
export async function fetchApprovalRequests(status?: ApprovalRequest['status']) {
  let query = db.from('approval_requests').select('*').order('created_at', { ascending: false });
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw error;
  return data as ApprovalRequest[];
}

export async function createApprovalRequest(payload: Omit<ApprovalRequest, 'id' | 'created_at' | 'updated_at'>) {
  const { data, error } = await db.from('approval_requests').insert(payload).select().single();
  if (error) throw error;
  return data as ApprovalRequest;
}

export async function processApproval(id: string, decision: 'approved' | 'rejected', notes?: string) {
  const { data, error } = await db
    .from('approval_requests')
    .update({ status: decision, notes, updated_at: new Date().toISOString() })
    .eq('id', id).select().single();
  if (error) throw error;
  return data as ApprovalRequest;
}

// Material Usage
export async function fetchMaterialUsage(ticketId: string) {
  const { data, error } = await db
    .from('material_usage').select('*, inventory_parts(name, sku)').eq('ticket_id', ticketId);
  if (error) throw error;
  return data;
}

export async function logMaterialUsage(payload: { ticket_id: string; part_id: string; quantity: number }) {
  const { data, error } = await db.rpc('issue_maintenance_material', {
    p_ticket_id: payload.ticket_id,
    p_part_id: payload.part_id,
    p_quantity: payload.quantity,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchInventoryParts() {
  const { data, error } = await db
    .from('inventory_parts')
    .select('*')
    .not('procurement_item_id', 'is', null)
    .order('name');
  if (error) throw error;
  return data as InventoryPart[];
}

// Units
export type Unit = {
  id: string;
  property_id: string;
  unit_ref: string;
  room_type?: string;
  bedrooms?: number;
  bathrooms?: number;
  area?: string;
  unit_area?: number | string;
  unit_area_uom?: string;
  price?: number;
  status?: string;
  created_at: string;
  // ERP Extended Fields
  unit_type?: string;
  unit_category?: string;
  furnishing_type?: string;
  rent?: number;
  market_rent?: number;
  no_of_bedrooms?: number;
  no_of_bathrooms?: number;
  unit_code?: string;
  unit_cost_center_code?: string;
  unit_name?: string;
  parent_cost_center_code?: string;
  unit_usage?: string;
  block_tower?: string;
  floor?: string;
  balcony_sqm?: number;
  total_area_sqm?: number;
  view_type?: string;
  furnishing?: string;
  parking_slot_no?: string;
  electricity_meter_no?: string;
  water_meter_no?: string;
  cooling_meter_no?: string;
  lease_status?: string;
  rent_frequency?: string;
  current_tenant?: string;
  contract_no?: string;
  contract_start_date?: string;
  contract_end_date?: string;
  current_rent?: number;
  security_deposit_type?: string;
  security_deposit_amount?: number;
  service_charge?: number;
  maintenance_responsibility?: string;
  handover_date?: string;
  documents_received?: boolean;
  remarks?: string;
  max_adults?: number;
  max_children?: number;
  total_occupancy?: number;
  weekend_price?: number;
  holiday_price?: number;
  cleaning_fee?: number;
};

export async function fetchUnits(filters?: { property_id?: string }) {
  let q: any = db.from('units').select('*').order('created_at', { ascending: false });
  if (filters?.property_id) q = q.eq('property_id', filters.property_id);
  const { data, error } = await q;
  if (error) throw error;
  return data as Unit[];
}

/** Columns present on public.units (PostgREST schema). */
const UNITS_WRITE_KEYS = new Set([
  'property_id',
  'unit_ref',
  'room_type',
  'bedrooms',
  'bathrooms',
  'area',
  'price',
  'status',
  'unit_code',
  'unit_cost_center_code',
  'unit_name',
  'parent_cost_center_code',
  'unit_usage',
  'block_tower',
  'floor',
  'balcony_sqm',
  'total_area_sqm',
  'view_type',
  'furnishing',
  'parking_slot_no',
  'electricity_meter_no',
  'water_meter_no',
  'cooling_meter_no',
  'lease_status',
  'rent_frequency',
  'current_tenant',
  'contract_no',
  'contract_start_date',
  'contract_end_date',
  'current_rent',
  'security_deposit_type',
  'security_deposit_amount',
  'service_charge',
  'maintenance_responsibility',
  'handover_date',
  'documents_received',
  'remarks',
  'max_adults',
  'max_children',
  'total_occupancy',
  'weekend_price',
  'holiday_price',
  'cleaning_fee',
]);

export function sanitizeUnitWritePayload<T extends Record<string, unknown>>(payload: T): T {
  const sanitized = {} as T;
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    // Strip client-only keys or invalid property keys
    if (key === 'host_id' || key === 'id' || key === 'created_at' || key === 'updated_at') {
      continue;
    }
    if (UNITS_WRITE_KEYS.has(key)) {
      (sanitized as Record<string, unknown>)[key] = value;
    }
  }
  return sanitized;
}

export async function createUnit(payload: Partial<Unit>) {
  const sanitized = sanitizeUnitWritePayload(payload as Record<string, unknown>);
  const { data, error } = await db.from('units').insert(sanitized).select().single();
  if (error) throw error;
  return data as Unit;
}

export async function updateUnit(id: string, payload: Partial<Unit>) {
  const sanitized = sanitizeUnitWritePayload(payload as Record<string, unknown>);
  const { data, error } = await db
    .from('units')
    .update({ ...sanitized, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data as Unit;
}

// Profiles / Users (lightweight)
export type ProfileRow = {
  id: string;
  full_name: string;
  email?: string;
  role?: string;
  avatar_url?: string | null;
  created_at: string;
};

export async function fetchProfiles() {
  const { data, error } = await db.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data as ProfileRow[];
}

export async function createProfile(payload: Partial<ProfileRow>) {
  const { data, error } = await db.from('profiles').insert(payload).select().single();
  if (error) throw error;
  return data as ProfileRow;
}

// GL account create
export async function createGLAccount(payload: Partial<GLAccount>) {
  const { data, error } = await db.from('gl_accounts').insert(payload).select().single();
  if (error) throw error;
  return data as GLAccount;
}

// Provisions
export type Provision = {
  id: string;
  name: string;
  amount: number;
  period: string;
  gl_account_id?: string;
  created_at: string;
};

export async function fetchProvisions() {
  const { data, error } = await db.from('provisions').select('*').order('period', { ascending: false });
  if (error) throw error;
  return data as Provision[];
}

export async function createProvision(payload: Omit<Provision, 'id' | 'created_at'>) {
  const { data, error } = await db.from('provisions').insert(payload).select().single();
  if (error) throw error;
  return data as Provision;
}

// Additional helpers: single rent schedule creation, PDC processing, approval aliases
export async function createRentSchedule(payload: Omit<RentSchedule, 'id' | 'created_at'>) {
  const { data, error } = await db.from('rent_schedules').insert(payload).select().single();
  if (error) throw error;
  return data as RentSchedule;
}

export async function processPDC(id: string, status: PDC['status'], depositDate?: string) {
  const update: Partial<PDC> = { status };
  if (depositDate) update.deposit_date = depositDate;
  const { data, error } = await db.from('pdcs').update(update).eq('id', id).select().single();
  if (error) throw error;
  return data as PDC;
}

export async function submitApproval(payload: Omit<ApprovalRequest, 'id' | 'created_at' | 'updated_at'>) {
  return createApprovalRequest(payload as any);
}

export async function approveRequest(id: string, approverId: string, comment?: string) {
  // find request and add an approval_step record, then update request status when final
  const { data: req, error: reqErr } = await db.from('approval_requests').select('*').eq('id', id).single();
  if (reqErr) throw reqErr;

  const { data: step, error: stepErr } = await db.from('approval_steps').insert({
    request_id: id,
    step_order: 1,
    approver_id: approverId,
    status: 'approved',
    decision_at: new Date().toISOString(),
    comment: comment || null
  }).select().single();
  if (stepErr) throw stepErr;

  // simplistic: mark request approved
  const { data: updatedReq, error: updErr } = await db.from('approval_requests').update({ status: 'approved', updated_at: new Date().toISOString() }).eq('id', id).select().single();
  if (updErr) throw updErr;
  return { request: updatedReq as ApprovalRequest, step: step };
}

// ---- ERP Master Tables ----

export type MasterItem = { id: string; label: string; };

async function fetchMaster(table: string): Promise<MasterItem[]> {
  const { data, error } = await db.from(table).select('id, label').order('label');
  if (error) return [];
  return data as MasterItem[];
}

export const fetchPropertyTypes = () => fetchMaster('mst_property_types');
export const fetchPropertyCategories = () => fetchMaster('mst_property_categories');
export const fetchOwnershipTypes = () => fetchMaster('mst_ownership_types');
export const fetchVatTreatments = () => fetchMaster('mst_vat_treatments');
export const fetchUnitUsages = () => fetchMaster('mst_unit_usages');
export const fetchViewTypes = () => fetchMaster('mst_view_types');
export const fetchFurnishingTypes = () => fetchMaster('mst_furnishing');
export const fetchLeaseStatuses = () => fetchMaster('mst_lease_statuses');
export const fetchRentFrequencies = () => fetchMaster('mst_rent_frequencies');
export const fetchMaintenanceResponsibilities = () => fetchMaster('mst_maintenance_responsibilities');
export const fetchSecurityDepositTypes = () => fetchMaster('mst_security_deposit_types');

// ---- ERP Vouchers ----

export type ERPVoucher = {
  id: string;
  voucher_no: string;
  voucher_type: 'Receipt' | 'Deposit' | 'Cheque Return' | 'Rent Income' | 'Payment';
  voucher_date: string;
  total_amount: number;
  notes?: string;
  created_at: string;
  journal_entries?: ERPJournalEntry[];
  erp_journal_entries?: ERPJournalEntry[];
};

export type ERPJournalEntry = {
  id: string;
  voucher_id: string;
  account_name: string;
  debit: number;
  credit: number;
  created_at: string;
};

export type ERPChartOfAccount = {
  id: string;
  code: string;
  name: string;
  type: string;
  type_code?: string;
  type_name?: string;
  group_code?: string;
  group_name?: string;
  class_code?: string;
  class_name?: string;
  gl_code?: string;
  gl_name?: string;
  sl_code?: string;
  sl_name?: string;
  created_at: string;
};

export type UnitCOA = {
  id: string;
  property_name: string;
  unit_code: string;
  pdc_in_hand_code: string;
  pdc_in_hand_name: string;
  deposit_code: string;
  deposit_name: string;
  receivables_code: string;
  receivables_name: string;
  created_at: string;
};

export async function fetchERPVouchers(filters?: { voucher_type?: string }) {
  let q = db
    .from('erp_vouchers')
    .select('*, erp_journal_entries(*)')
    .order('voucher_date', { ascending: false });
  if (filters?.voucher_type) q = q.eq('voucher_type', filters.voucher_type);
  const { data, error } = await q;
  if (error) throw error;
  return data as ERPVoucher[];
}

export async function createERPVoucher(
  voucher: Omit<ERPVoucher, 'id' | 'created_at' | 'journal_entries'>,
  lines: Omit<ERPJournalEntry, 'id' | 'voucher_id' | 'created_at'>[]
) {
  // DEPRECATED (Phase 2 — 2026-08-27):
  // The PMS Finance architecture mandates a single-accounting-engine model
  // where every accounting event flows through the resolver + posting
  // engine (fin_accounting_events -> fin_vouchers / fin_voucher_lines).
  // Direct erp_vouchers / erp_journal_entries writes are no longer supported.
  //
  // Callers should use:
  //   - postVoucher() in src/lib/finance/posting-engine.ts for direct
  //     voucher creation
  //   - resolveAccountingAccounts() in src/lib/finance/account-resolver.ts
  //     for GL/SL resolution
  //
  // This shim is preserved only to keep old callers compiling during the
  // cutover window; it throws so the runtime is forced onto the new path.
  void voucher; void lines;
  throw new Error(
    'createERPVoucher is deprecated. Use postVoucher() in src/lib/finance/posting-engine.ts ' +
    'and resolveAccountingAccounts() in src/lib/finance/account-resolver.ts instead. ' +
    'See phase2-account-resolver-hardened.md and the Phase 2 enforcement migration ' +
    '(20260829110000) for the migration path.'
  );
}

export type CoaType = {
  id: string;
  code: string;
  name: string;
  normal_balance: 'Debit' | 'Credit';
  report_type: 'Balance Sheet' | 'Profit & Loss';
  is_active: boolean;
  created_at: string;
};

export type CoaGroup = {
  id: string;
  type_id: string;
  type_code: string;
  code: string;
  name: string;
  is_active: boolean;
};

export type CoaClass = {
  id: string;
  group_id: string;
  type_id: string;
  group_code: string;
  type_code: string;
  code: string;
  name: string;
  is_active: boolean;
};

export type CoaGL = {
  id: string;
  class_id: string;
  group_id: string;
  type_id: string;
  class_code: string;
  group_code: string;
  type_code: string;
  code: string;
  name: string;
  normal_balance: 'Debit' | 'Credit';
  is_control_account: boolean;
  is_posting_account: boolean;
  allows_direct_posting: boolean;
  requires_property: boolean;
  requires_unit: boolean;
  requires_tenant: boolean;
  requires_vendor: boolean;
  requires_employee: boolean;
  is_active: boolean;
};

export type CoaSL = {
  id: string;
  gl_id: string;
  class_id: string;
  group_id: string;
  type_id: string;
  gl_code: string;
  class_code: string;
  group_code: string;
  type_code: string;
  code: string;
  name: string;
  normal_balance: 'Debit' | 'Credit';
  is_control_account: boolean;
  is_posting_account: boolean;
  allows_direct_posting: boolean;
  is_active: boolean;
};

export type UnitCoaMapping = {
  id: string;
  unit_id: string;
  property_id?: string;
  unit_code: string;
  property_name?: string;
  receivable_sl_id?: string;
  receivable_sl_code?: string;
  receivable_sl_name?: string;
  pdc_sl_id?: string;
  pdc_sl_code?: string;
  pdc_sl_name?: string;
  deposit_sl_id?: string;
  deposit_sl_code?: string;
  deposit_sl_name?: string;
  status: 'Active' | 'Inactive';
};

export type PropertyCoaMapping = {
  id: string;
  property_id: string;
  property_code?: string;
  property_name?: string;
  rental_revenue_gl_code?: string;
  property_management_fee_gl_code?: string;
  other_income_gl_code?: string;
  gain_loss_disposal_gl_code?: string;
  created_at?: string;
  updated_at?: string;
};

export async function fetchERPChartOfAccounts() {
  const PAGE_SIZE = 1000;
  let allData: ERPChartOfAccount[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await db
      .from('erp_chart_of_accounts')
      .select('*')
      .order('code')
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    allData = [...allData, ...(data as ERPChartOfAccount[])];

    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allData;
}

export async function fetchCoaHierarchyTree() {
  const [typesRes, groupsRes, classesRes, glsRes] = await Promise.all([
    db.from('coa_types').select('*').order('code'),
    db.from('coa_groups').select('*').order('code'),
    db.from('coa_classes').select('*').order('code'),
    db.from('coa_gl').select('*').order('code'),
  ]);

  if (typesRes.error) throw typesRes.error;
  if (groupsRes.error) throw groupsRes.error;
  if (classesRes.error) throw classesRes.error;
  if (glsRes.error) throw glsRes.error;

  return {
    types: (typesRes.data || []) as CoaType[],
    groups: (groupsRes.data || []) as CoaGroup[],
    classes: (classesRes.data || []) as CoaClass[],
    gls: (glsRes.data || []) as CoaGL[]
  };
}

// Unit sub-ledgers come from unit_coa_mapping, the table the system writes when a unit is created.
export async function fetchUnitCOAs() {
  const { data, error } = await db.from('unit_coa_mapping').select('*, properties(title)').order('unit_code');
  if (error) throw error;
  return (data as any[]).map((m) => ({
    id: m.id,
    property_name: m.properties?.title || m.property_name || '',
    unit_code: m.unit_code || '',
    pdc_in_hand_code: m.pdc_sl_code || '',
    pdc_in_hand_name: m.pdc_sl_name || '',
    deposit_code: m.deposit_sl_code || '',
    deposit_name: m.deposit_sl_name || '',
    receivables_code: m.receivable_sl_code || '',
    receivables_name: m.receivable_sl_name || '',
    created_at: m.created_at,
  })) as UnitCOA[];
}

export async function fetchUnitCoaMappings() {
  const { data, error } = await db.from('unit_coa_mapping').select('*').order('unit_code');
  if (error) throw error;
  return data as UnitCoaMapping[];
}

export async function fetchPropertyCoaMappings() {
  const { data, error } = await db.from('property_coa_mapping').select('*, properties(title, property_code)').order('property_name');
  if (error) throw error;
  return (data as any[]).map((m) => ({
    ...m,
    property_name: m.properties?.title || m.property_name || '',
    property_code: m.properties?.property_code || m.property_code || '',
  })) as PropertyCoaMapping[];
}

export async function fetchPropertyOptions() {
  const { data, error } = await db.from('properties').select('id, title, property_code').order('title');
  if (error) throw error;
  return (data || []) as { id: string; title: string; property_code: string | null }[];
}

export type PropertyRulesInput = {
  property_id: string;
  property_code: string | null;
  property_name: string;
  rental_revenue_gl_code: string;
  property_management_fee_gl_code: string;
  other_income_gl_code: string;
  gain_loss_disposal_gl_code: string;
};

// One rule set per property: update the existing row, or insert it.
export async function savePropertyCoaMapping(input: PropertyRulesInput) {
  const { data: existing, error: findErr } = await db
    .from('property_coa_mapping')
    .select('id')
    .eq('property_id', input.property_id)
    .maybeSingle();
  if (findErr) throw findErr;
  if (existing?.id) {
    const { error } = await db.from('property_coa_mapping').update({ ...input, is_active: true }).eq('id', existing.id);
    if (error) throw error;
    return;
  }
  const { error } = await db.from('property_coa_mapping').insert({ ...input, is_active: true });
  if (error) throw error;
}

export async function fetchCoaSLByGL(glIdOrCode: string) {
  const query = db.from('coa_sl').select('*');
  if (glIdOrCode.length === 36 && glIdOrCode.includes('-')) {
    query.eq('gl_id', glIdOrCode);
  } else {
    query.eq('gl_code', glIdOrCode);
  }
  const { data, error } = await query.order('code');
  if (error) throw error;
  return data as CoaSL[];
}

export type CreateCoaAccountPayload = {
  type_code: string;
  type_name: string;
  group_code: string;
  group_name: string;
  class_code: string;
  class_name: string;
  gl_code: string;
  gl_name: string;
  sl_code: string;
  sl_name: string;
};

export async function createCoaAccount(payload: CreateCoaAccountPayload) {
  const res = await request<{
    data: {
      coaType: CoaType;
      coaGroup: CoaGroup;
      coaClass: CoaClass;
      coaGl: CoaGL;
      coaSl: CoaSL;
      erpAccount: ERPChartOfAccount;
      finAccount: any;
    };
  }>('/api/accounting/coa', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function renameCoaAccount(payload: { code: string; name: string; level?: 'GL' | 'SL' }) {
  const res = await request<{ data: { code: string; name: string; level: string } }>('/api/accounting/coa', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export interface UnitLedgerContext {
  units: { id: string; property_id: string | null; unit_code: string; unit_name: string }[];
  properties: { id: string; property_code: string | null; title: string }[];
  gls: Record<string, { code: string; name: string }>;
  takenCodes: string[];
  unitsWithLedgers: string[];
}

export async function fetchUnitLedgerContext(): Promise<UnitLedgerContext> {
  const res = await request<{ data: UnitLedgerContext }>('/api/accounting/unit-ledgers/context');
  return res.data;
}

export interface CreateUnitLedgersPayload {
  unit_id: string;
  property_id: string;
  pdc: { code: string; name: string };
  deposit: { code: string; name: string };
  receivable: { code: string; name: string };
}

export async function createUnitLedgers(payload: CreateUnitLedgersPayload) {
  const res = await request<{ data: { unit_id: string; unit_code: string } }>('/api/accounting/unit-ledgers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function createInventoryPart(payload: Omit<InventoryPart, 'id'>) {
  const { data, error } = await db.from('inventory_parts').insert([payload]).select().single();
  if (error) throw error;
  return data as InventoryPart;
}

export async function fetchCostCenters(): Promise<{ id: number; code: string; name: string }[]> {
  const { data, error } = await db.from('fin_cost_centers').select('id, code, name').order('name', { ascending: true });
  if (error) return [];
  return (data ?? []) as { id: number; code: string; name: string }[];
}

export async function createUnitRooms(rooms: Record<string, unknown>[]): Promise<unknown[]> {
  if (!rooms || rooms.length === 0) return [];
  const { data, error } = await db.from('unit_rooms').insert(rooms).select();
  if (error) throw error;
  return data ?? [];
}

export async function fetchPropertyManagerEmployees(): Promise<{ id: string; name: string; email?: string; designation?: string }[]> {
  try {
    const results: { id: string; name: string; email?: string; designation?: string }[] = [];
    const seenNames = new Set<string>();

    // 1. Fetch from profiles table for users with PROP_MGR role (authoritative PMS role)
    try {
      const { data: profiles, error: profileErr } = await db
        .from('profiles')
        .select('id, full_name, email, role')
        .eq('role', 'PROP_MGR');

      if (!profileErr && profiles && profiles.length > 0) {
        profiles.forEach((p: any) => {
          const name = (p.full_name || p.email || '').trim();
          if (name && !seenNames.has(name.toLowerCase())) {
            seenNames.add(name.toLowerCase());
            results.push({
              id: p.id,
              name: name,
              email: p.email,
              designation: 'Property Manager',
            });
          }
        });
      }
    } catch {
      // Ignore profile lookup error if not accessible
    }

    // 2. Fetch from HRMS employees table strictly with Property Manager designation
    try {
      const { data: empData, error: empError } = await db
        .from('employees')
        .select('id, first_name, last_name, email, employee_status, designations(title)')
        .order('first_name');

      if (!empError && empData && empData.length > 0) {
        const pmEmps = empData.filter((e: any) => {
          if (e.employee_status && e.employee_status.toLowerCase() === 'terminated') return false;
          const desig = (e.designations?.title || '').toLowerCase().trim();
          // Strictly check if designation is Property Manager or Estate/Facility Manager
          return desig.includes('property manager') || desig.includes('prop mgr') || desig.includes('estate manager') || desig.includes('facility manager');
        });

        pmEmps.forEach((e: any) => {
          const name = `${e.first_name || ''} ${e.last_name || ''}`.trim();
          if (name && !seenNames.has(name.toLowerCase())) {
            seenNames.add(name.toLowerCase());
            results.push({
              id: e.id,
              name: name,
              email: e.email,
              designation: e.designations?.title || 'Property Manager',
            });
          }
        });
      }
    } catch {
      // Ignore employee lookup error
    }

    return results;
  } catch (err) {
    console.error('Error fetching property managers:', err);
    return [];
  }
}
