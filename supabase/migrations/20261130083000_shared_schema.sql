-- Shared Zippy schema for Customer, Partner, Website, Admin and CRM.
-- No business RPCs, Edge Functions, business configuration or seed records.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p'))
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='private')
    OR EXISTS (SELECT 1 FROM storage.buckets WHERE id IN ('public-assets','order-evidence','staff-documents')) THEN
    RAISE EXCEPTION 'Conflict: application schema or Zippy buckets already exist; inspect rather than overwrite';
  END IF;
END;
$preflight$;
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL CHECK (coalesce(length(btrim(full_name)),0) BETWEEN 1 AND 160),
  phone_e164 text CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'), phone_verified_at timestamptz,
  email text CHECK (email IS NULL OR length(email) <= 254), alternate_phone_e164 text CHECK (alternate_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_path text, referral_code text UNIQUE,
  identity_status text NOT NULL DEFAULT 'unverified' CHECK (identity_status IN ('unverified','verified','anonymized')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','anonymized')),
  anonymized_at timestamptz, merged_into_profile_id uuid REFERENCES public.profiles(id),
  CHECK (phone_verified_at IS NULL OR phone_e164 IS NOT NULL), CHECK (merged_into_profile_id IS DISTINCT FROM id)
);

CREATE TABLE public.cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL, state text NOT NULL, state_code text NOT NULL, country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  is_active boolean NOT NULL DEFAULT true, UNIQUE(name,state,country_code)
);

CREATE TABLE public.access_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'), name text NOT NULL, description text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')), is_system_protected boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id)
);

CREATE TABLE public.access_role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  role_id uuid NOT NULL REFERENCES public.access_roles(id),
  workspace text NOT NULL CHECK (workspace IN ('admin','crm','partner')),
  module text NOT NULL CHECK (module IN ('dashboard','customers','orders','billing','tracking','delivery','payments','wallet','collections','expenses','staff','payroll','kyc','privacy','inventory','offers','reports','tasks','franchise','permissions','audit','settings','service_desk','staff_accounts','content','branches','catalog')),
  action text NOT NULL CHECK (action IN ('view','manage','approve','pay','refund','adjust','reconcile','export','manage_access')),
  UNIQUE(role_id,workspace,module,action)
);

CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  city_id uuid NOT NULL REFERENCES public.cities(id), code text NOT NULL UNIQUE, name text NOT NULL, area text NOT NULL, address text NOT NULL,
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'), support_email text,
  latitude numeric(10,7) NOT NULL CHECK (latitude BETWEEN -90 AND 90), longitude numeric(10,7) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata', opening_hours jsonb CHECK (jsonb_typeof(opening_hours)='object'),
  payment_policy jsonb CHECK (jsonb_typeof(payment_policy)='object'), public_payment_qr_path text,
  is_active boolean NOT NULL DEFAULT false, ownership_type text CHECK (ownership_type IN ('company','franchise')),
  manager_profile_id uuid REFERENCES public.profiles(id), manager_display_name text, franchise_legal_name text,
  royalty_rate_bps integer CHECK (royalty_rate_bps BETWEEN 0 AND 10000), gstin text CHECK (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'), opened_on date,
  booking_horizon_days integer CHECK (booking_horizon_days > 0), dispatch_horizon_days integer CHECK (dispatch_horizon_days > 0),
  UNIQUE(id,city_id), CHECK (NOT is_active OR (opening_hours IS NOT NULL AND payment_policy IS NOT NULL))
);

CREATE TABLE public.staff_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid REFERENCES public.branches(id),
  role_id uuid NOT NULL REFERENCES public.access_roles(id), is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz, granted_by uuid NOT NULL REFERENCES public.profiles(id),
  UNIQUE NULLS NOT DISTINCT(profile_id,branch_id,role_id), CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE public.customer_branch_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  segment text NOT NULL DEFAULT 'regular' CHECK (segment IN ('regular','vip','corporate')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')), joined_on date NOT NULL,
  internal_notes text NOT NULL DEFAULT '', credit_limit_paise bigint CHECK (credit_limit_paise >= 0), created_by uuid NOT NULL REFERENCES public.profiles(id),
  UNIQUE(customer_id,branch_id), UNIQUE(id,customer_id,branch_id)
);

CREATE TABLE public.customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id), label text NOT NULL, recipient_name text NOT NULL,
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'), address_line text NOT NULL,
  building text NOT NULL DEFAULT '', street text NOT NULL DEFAULT '', locality text NOT NULL, city text NOT NULL, state text NOT NULL,
  postal_code text NOT NULL, country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'), landmark text,
  latitude numeric(10,7) CHECK (latitude BETWEEN -90 AND 90), longitude numeric(10,7) CHECK (longitude BETWEEN -180 AND 180),
  is_default boolean NOT NULL DEFAULT false, archived_at timestamptz, created_by uuid NOT NULL REFERENCES public.profiles(id), updated_by uuid NOT NULL REFERENCES public.profiles(id),
  CHECK ((latitude IS NULL)=(longitude IS NULL)), CHECK (archived_at IS NULL OR NOT is_default)
);

CREATE TABLE public.user_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id), selected_branch_id uuid REFERENCES public.branches(id),
  order_updates boolean NOT NULL DEFAULT true, offers boolean NOT NULL DEFAULT false, sms boolean NOT NULL DEFAULT false,
  whatsapp boolean NOT NULL DEFAULT false, email boolean NOT NULL DEFAULT false, push boolean NOT NULL DEFAULT false,
  locale text NOT NULL DEFAULT 'en', workspace_preferences jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(workspace_preferences)='object')
);

CREATE TABLE public.content_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), locale text NOT NULL, version integer NOT NULL CHECK (version>0),
  content_type text NOT NULL CHECK (content_type IN ('legal','privacy','terms','faq','about','staff_guidelines','app_information')),
  audience text NOT NULL CHECK (audience IN ('public','staff')), title text NOT NULL, body jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')), published_at timestamptz, published_by uuid REFERENCES public.profiles(id),
  UNIQUE(slug,locale,version), CHECK (status <> 'published' OR (published_at IS NOT NULL AND published_by IS NOT NULL))
);

CREATE TABLE public.consent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id), purpose text NOT NULL,
  document_version text NOT NULL, content_page_id uuid REFERENCES public.content_pages(id),
  decision text NOT NULL CHECK (decision IN ('accepted','withdrawn')), source_application text NOT NULL CHECK (source_application IN ('customer','partner','website','admin','crm')),
  recorded_at timestamptz NOT NULL DEFAULT now(), request_id uuid NOT NULL UNIQUE
);

CREATE TABLE public.privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id), request_type text NOT NULL CHECK (request_type='account_deletion'),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','acknowledged','approved','declined','processing','completed','failed')),
  identity_verified_at timestamptz NOT NULL, requested_at timestamptz NOT NULL DEFAULT now(), reviewed_by uuid REFERENCES public.profiles(id), decision_reason text,
  retention_summary jsonb, completed_at timestamptz, acknowledged_by uuid REFERENCES public.profiles(id), acknowledged_at timestamptz, decision_note text
);

CREATE TABLE public.branch_service_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), name text NOT NULL, postal_codes text[] NOT NULL DEFAULT '{}',
  boundary extensions.geography(MultiPolygon,4326), is_active boolean NOT NULL DEFAULT false,
  CHECK (cardinality(postal_codes)>0 OR boundary IS NOT NULL)
);

CREATE TABLE public.catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  parent_id uuid REFERENCES public.catalog_items(id), code text NOT NULL UNIQUE, kind text NOT NULL CHECK (kind IN ('category','service','garment','add_on')),
  name text NOT NULL, description text NOT NULL, billing_unit text CHECK (billing_unit IN ('kg','piece','item')),
  features text[] NOT NULL DEFAULT '{}', image_path text, badge text, sort_order integer NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT false,
  CHECK (parent_id IS DISTINCT FROM id), CHECK (kind='category' OR billing_unit IS NOT NULL)
);

CREATE TABLE public.branch_catalog_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), catalog_item_id uuid NOT NULL REFERENCES public.catalog_items(id),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise>=0), minimum_quantity numeric(12,3) NOT NULL CHECK (minimum_quantity>=0),
  turnaround_minutes integer NOT NULL CHECK (turnaround_minutes>0), tax_rate_bps integer NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  effective_from timestamptz NOT NULL, effective_until timestamptz, is_active boolean NOT NULL DEFAULT true,
  CHECK (effective_until IS NULL OR effective_until>effective_from), UNIQUE(id,branch_id,catalog_item_id),
  EXCLUDE USING gist (branch_id WITH =, catalog_item_id WITH =, tstzrange(effective_from,effective_until,'[)') WITH &&) WHERE (is_active)
);

CREATE TABLE public.branch_booking_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), fulfillment_type text NOT NULL CHECK (fulfillment_type IN ('pickup','delivery','counter_drop_off','counter_collection')),
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, capacity integer NOT NULL CHECK (capacity>0), cutoff_at timestamptz NOT NULL,
  is_express boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
  CHECK (ends_at>starts_at AND cutoff_at<=starts_at), UNIQUE(branch_id,fulfillment_type,starts_at,ends_at), UNIQUE(id,branch_id,fulfillment_type)
);

CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  code text NOT NULL UNIQUE, title text NOT NULL, starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('fixed','percentage')), discount_amount_paise bigint CHECK (discount_amount_paise>0), discount_rate_bps integer CHECK (discount_rate_bps BETWEEN 1 AND 10000),
  minimum_subtotal_paise bigint NOT NULL CHECK (minimum_subtotal_paise>=0), maximum_discount_paise bigint CHECK (maximum_discount_paise>0),
  first_order_only boolean NOT NULL DEFAULT false, total_use_limit integer CHECK (total_use_limit>0), per_customer_limit integer CHECK (per_customer_limit>0),
  application_mode text NOT NULL CHECK (application_mode IN ('code','automatic')), stacking_policy text,
  is_active boolean NOT NULL DEFAULT false, CHECK (expires_at>starts_at),
  CHECK ((discount_type='fixed' AND discount_amount_paise IS NOT NULL AND discount_rate_bps IS NULL) OR (discount_type='percentage' AND discount_rate_bps IS NOT NULL AND discount_amount_paise IS NULL))
);

CREATE TABLE public.coupon_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  coupon_id uuid NOT NULL REFERENCES public.coupons(id), branch_id uuid REFERENCES public.branches(id), catalog_item_id uuid REFERENCES public.catalog_items(id),
  UNIQUE NULLS NOT DISTINCT(coupon_id,branch_id,catalog_item_id)
);

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_number text NOT NULL UNIQUE, customer_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  customer_branch_account_id uuid NOT NULL, created_by uuid NOT NULL REFERENCES public.profiles(id),
  source_application text NOT NULL CHECK (source_application IN ('customer','partner','website','admin','crm')),
  handover_mode text NOT NULL CHECK (handover_mode IN ('doorstep','counter')),
  processing_status text NOT NULL DEFAULT 'placed' CHECK (processing_status IN ('placed','confirmed','scheduled','picked_up','received','cleaning','quality_check','ready','out_for_delivery','delivered','cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','urgent')),
  customer_snapshot jsonb NOT NULL CHECK (jsonb_typeof(customer_snapshot)='object'), pickup_address_snapshot jsonb, delivery_address_snapshot jsonb,
  branch_snapshot jsonb NOT NULL CHECK (jsonb_typeof(branch_snapshot)='object'), instructions text NOT NULL DEFAULT '',
  expected_ready_at timestamptz, requested_ready_at timestamptz, coupon_id uuid REFERENCES public.coupons(id), coupon_snapshot jsonb,
  pricing_status text NOT NULL DEFAULT 'estimated' CHECK (pricing_status IN ('estimated','confirmed','finalized')), currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  wallet_limit_paise bigint CHECK (wallet_limit_paise>=0), wallet_reserved_paise bigint NOT NULL DEFAULT 0 CHECK (wallet_reserved_paise>=0),
  wallet_reserved_until timestamptz, wallet_authorization_reference text UNIQUE, version bigint NOT NULL DEFAULT 1 CHECK (version>0),
  cancelled_at timestamptz, cancellation_reason text, bag_count integer NOT NULL CHECK (bag_count>0),
  manual_discount_type text CHECK (manual_discount_type IN ('fixed','percentage')), manual_discount_amount_paise bigint CHECK (manual_discount_amount_paise>0),
  manual_discount_rate_bps integer CHECK (manual_discount_rate_bps BETWEEN 1 AND 10000), manual_discount_reason text, manual_discount_authorized_by uuid REFERENCES public.profiles(id),
  FOREIGN KEY(customer_branch_account_id,customer_id,branch_id) REFERENCES public.customer_branch_accounts(id,customer_id,branch_id),
  UNIQUE(id,branch_id), UNIQUE(id,customer_id,branch_id),
  CHECK (wallet_reserved_paise=0 OR (wallet_limit_paise IS NOT NULL AND wallet_reserved_paise<=wallet_limit_paise AND wallet_reserved_until IS NOT NULL AND wallet_authorization_reference IS NOT NULL)),
  CHECK (processing_status<>'cancelled' OR (cancelled_at IS NOT NULL AND coalesce(length(btrim(cancellation_reason)),0)>=3)),
  CHECK ((manual_discount_type IS NULL AND manual_discount_amount_paise IS NULL AND manual_discount_rate_bps IS NULL) OR
    (manual_discount_type='fixed' AND manual_discount_amount_paise IS NOT NULL AND manual_discount_rate_bps IS NULL AND coalesce(length(btrim(manual_discount_reason)),0)>=3 AND manual_discount_authorized_by IS NOT NULL) OR
    (manual_discount_type='percentage' AND manual_discount_rate_bps IS NOT NULL AND manual_discount_amount_paise IS NULL AND coalesce(length(btrim(manual_discount_reason)),0)>=3 AND manual_discount_authorized_by IS NOT NULL))
);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES public.orders(id), catalog_item_id uuid REFERENCES public.catalog_items(id), price_id uuid REFERENCES public.branch_catalog_prices(id),
  line_type text NOT NULL CHECK (line_type IN ('service','garment','add_on','packaging','discount','tax','adjustment')),
  description text NOT NULL, catalog_code_snapshot text, billing_unit text CHECK (billing_unit IN ('kg','piece','item')),
  estimated_quantity numeric(12,3) NOT NULL CHECK (estimated_quantity>=0), actual_quantity numeric(12,3) CHECK (actual_quantity>=0),
  garment_count integer CHECK (garment_count>=0), unit_price_paise bigint NOT NULL CHECK (unit_price_paise>=0), tax_rate_bps integer NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  amount_paise bigint NOT NULL, position integer NOT NULL CHECK (position>0), UNIQUE(order_id,position), UNIQUE(id,order_id),
  CHECK (billing_unit NOT IN ('piece','item') OR (estimated_quantity=trunc(estimated_quantity) AND (actual_quantity IS NULL OR actual_quantity=trunc(actual_quantity))))
);

CREATE TABLE public.order_fulfillments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL, branch_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('pickup','delivery','counter_drop_off','counter_collection')), attempt_number integer NOT NULL CHECK (attempt_number>0), booking_slot_id uuid,
  scheduled_start timestamptz NOT NULL, scheduled_end timestamptz NOT NULL, requested_start timestamptz, requested_end timestamptz,
  assigned_staff_id uuid REFERENCES public.profiles(id), assignment_version bigint NOT NULL DEFAULT 1 CHECK (assignment_version>0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','on_the_way','arrived','customer_handover','branch_received','completed','rejected','failed','rescheduled','cancelled')),
  rider_response_status text NOT NULL DEFAULT 'pending' CHECK (rider_response_status IN ('pending','accepted','rejected')),
  responded_at timestamptz, response_reason text, arrived_at timestamptz, accepted_at timestamptz, customer_verified_at timestamptz,
  branch_received_at timestamptz, completed_at timestamptz, outcome_reason text, replaces_fulfillment_id uuid,
  confirmed_bag_count integer CHECK (confirmed_bag_count>0), confirmed_garment_count integer CHECK (confirmed_garment_count>=0),
  confirmation_snapshot jsonb, version bigint NOT NULL DEFAULT 1 CHECK (version>0),
  FOREIGN KEY(order_id,branch_id) REFERENCES public.orders(id,branch_id), FOREIGN KEY(booking_slot_id,branch_id,type) REFERENCES public.branch_booking_slots(id,branch_id,fulfillment_type),
  UNIQUE(order_id,type,attempt_number), UNIQUE(id,order_id), UNIQUE(id,order_id,type), UNIQUE(id,order_id,branch_id),
  FOREIGN KEY(replaces_fulfillment_id,order_id,type) REFERENCES public.order_fulfillments(id,order_id,type),
  CHECK (scheduled_end>scheduled_start), CHECK (replaces_fulfillment_id IS DISTINCT FROM id),
  CHECK (completed_at IS NULL OR (type IN ('counter_drop_off','counter_collection') OR (customer_verified_at IS NOT NULL AND (type<>'pickup' OR branch_received_at IS NOT NULL)))),
  CHECK (branch_received_at IS NULL OR (type='pickup' AND customer_verified_at IS NOT NULL AND branch_received_at>=customer_verified_at)),
  CHECK (status NOT IN ('rejected','failed','rescheduled','cancelled') OR coalesce(length(btrim(outcome_reason)),0)>=3)
);

CREATE TABLE public.order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES public.orders(id), fulfillment_id uuid, event_type text NOT NULL,
  actor_id uuid REFERENCES public.profiles(id), on_behalf_of_staff_id uuid REFERENCES public.profiles(id), occurred_at timestamptz NOT NULL DEFAULT now(),
  previous_status text, new_status text, assignment_version bigint, visibility text NOT NULL CHECK (visibility IN ('customer','assigned_staff','internal')),
  details jsonb NOT NULL DEFAULT '{}', request_id uuid NOT NULL, FOREIGN KEY(fulfillment_id,order_id) REFERENCES public.order_fulfillments(id,order_id),
  UNIQUE(request_id,event_type,order_id)
);

CREATE TABLE public.order_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES public.orders(id), fulfillment_id uuid, uploaded_by uuid NOT NULL REFERENCES public.profiles(id), purpose text NOT NULL CHECK (purpose IN ('pickup_photo','order_evidence')),
  storage_path text NOT NULL UNIQUE, original_filename text NOT NULL, mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760), sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'), captured_at timestamptz,
  width integer CHECK (width>0), height integer CHECK (height>0), source text NOT NULL CHECK (source IN ('camera','upload')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','retained','deleted')), verified_at timestamptz,
  FOREIGN KEY(fulfillment_id,order_id) REFERENCES public.order_fulfillments(id,order_id), UNIQUE(id,order_id)
);

CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL REFERENCES public.orders(id), document_type text NOT NULL CHECK (document_type IN ('invoice','credit_note')),
  document_number text UNIQUE, revision integer NOT NULL CHECK (revision>0), replaces_invoice_id uuid REFERENCES public.invoices(id), related_invoice_id uuid REFERENCES public.invoices(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')), issued_at timestamptz, issued_by uuid REFERENCES public.profiles(id),
  subtotal_paise bigint NOT NULL CHECK (subtotal_paise>=0), discount_paise bigint NOT NULL CHECK (discount_paise>=0), tax_paise bigint NOT NULL CHECK (tax_paise>=0), total_paise bigint NOT NULL CHECK (total_paise>=0), currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  seller_snapshot jsonb NOT NULL, buyer_snapshot jsonb NOT NULL, lines_snapshot jsonb NOT NULL CHECK (jsonb_typeof(lines_snapshot)='array'), document_footer_snapshot text,
  voided_at timestamptz, voided_by uuid REFERENCES public.profiles(id), void_reason text,
  UNIQUE(order_id,document_type,revision), CHECK (total_paise=subtotal_paise-discount_paise+tax_paise),
  CHECK (status<>'issued' OR (issued_at IS NOT NULL AND issued_by IS NOT NULL AND document_number IS NOT NULL)),
  CHECK (status<>'void' OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND coalesce(length(btrim(void_reason)),0)>=3)),
  CHECK (document_type<>'credit_note' OR related_invoice_id IS NOT NULL), CHECK (related_invoice_id IS DISTINCT FROM id AND replaces_invoice_id IS DISTINCT FROM id)
);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), order_id uuid, fulfillment_id uuid,
  purpose text NOT NULL CHECK (purpose IN ('order','wallet_top_up','refund','wallet_dues_settlement')),
  method text NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','wallet')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','cancelled')),
  amount_paise bigint NOT NULL CHECK (amount_paise>0), currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  provider text, provider_order_id text, provider_payment_id text, provider_refund_id text, original_payment_id uuid,
  collected_by uuid REFERENCES public.profiles(id), recorded_by uuid REFERENCES public.profiles(id),
  collection_source text NOT NULL CHECK (collection_source IN ('customer','rider','counter','gateway','internal')),
  external_reference text, normalized_external_reference text, reference_scope text, failure_reason text, reason text,
  verified_at timestamptz, settled_at timestamptz, reconciled_by uuid REFERENCES public.profiles(id), reconciled_at timestamptz,
  refund_destination text CHECK (refund_destination IN ('original_method','wallet')), idempotency_key text NOT NULL UNIQUE,
  UNIQUE(id,customer_id,branch_id), FOREIGN KEY(order_id,customer_id,branch_id) REFERENCES public.orders(id,customer_id,branch_id),
  FOREIGN KEY(fulfillment_id,order_id,branch_id) REFERENCES public.order_fulfillments(id,order_id,branch_id),
  FOREIGN KEY(original_payment_id,customer_id,branch_id) REFERENCES public.payments(id,customer_id,branch_id),
  CHECK (original_payment_id IS DISTINCT FROM id), CHECK (fulfillment_id IS NULL OR order_id IS NOT NULL),
  CHECK ((purpose='refund')=(original_payment_id IS NOT NULL)), CHECK (purpose<>'refund' OR (refund_destination IS NOT NULL AND coalesce(length(btrim(reason)),0)>=3)),
  CHECK (purpose<>'order' OR order_id IS NOT NULL), CHECK (purpose NOT IN ('wallet_top_up','wallet_dues_settlement') OR order_id IS NULL),
  CHECK (collection_source<>'rider' OR (collected_by IS NOT NULL AND fulfillment_id IS NOT NULL AND method<>'wallet')),
  CHECK (status<>'succeeded' OR verified_at IS NOT NULL), CHECK ((reconciled_at IS NULL)=(reconciled_by IS NULL)),
  CHECK (reconciled_at IS NULL OR (status='succeeded' AND collection_source='rider'))
);

CREATE TABLE public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid NOT NULL REFERENCES public.payments(id), order_id uuid NOT NULL REFERENCES public.orders(id), amount_paise bigint NOT NULL CHECK (amount_paise>0),
  allocation_type text NOT NULL CHECK (allocation_type IN ('payment','reversal')), reverses_allocation_id uuid REFERENCES public.payment_allocations(id),
  CHECK ((allocation_type='reversal')=(reverses_allocation_id IS NOT NULL)), CHECK (reverses_allocation_id IS DISTINCT FROM id)
);

CREATE TABLE public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  referrer_id uuid NOT NULL REFERENCES public.profiles(id), referred_customer_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  code_snapshot text NOT NULL, qualifying_order_id uuid UNIQUE REFERENCES public.orders(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','qualified','rewarded','rejected')),
  expected_reward_paise bigint NOT NULL CHECK (expected_reward_paise>0), qualified_at timestamptz, rewarded_at timestamptz, rejection_reason text,
  reviewed_by uuid REFERENCES public.profiles(id), reviewed_at timestamptz, decision_note text,
  reward_destination text CHECK (reward_destination IN ('wallet','referral_reward')), reward_credit_entry_id uuid,
  CHECK (referrer_id<>referred_customer_id), CHECK (status<>'rewarded' OR (rewarded_at IS NOT NULL AND reward_credit_entry_id IS NOT NULL AND qualifying_order_id IS NOT NULL AND reward_destination IS NOT NULL))
);

CREATE TABLE public.customer_balance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  balance_type text NOT NULL CHECK (balance_type IN ('wallet','referral_reward','wallet_dues')),
  entry_type text NOT NULL CHECK (entry_type IN ('opening','top_up','cashback','refund','payment','dues_charge','dues_settlement','reward','adjustment','expiry','transfer','reversal')),
  amount_paise bigint NOT NULL CHECK (amount_paise<>0), currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  order_id uuid, payment_id uuid, referral_id uuid REFERENCES public.referrals(id), reverses_entry_id uuid REFERENCES public.customer_balance_entries(id),
  source_entry_id uuid REFERENCES public.customer_balance_entries(id), expires_at timestamptz, description text NOT NULL,
  recorded_by uuid REFERENCES public.profiles(id), reason text NOT NULL CHECK (coalesce(length(btrim(reason)),0)>=3), transfer_group_id uuid, idempotency_key text NOT NULL UNIQUE,
  FOREIGN KEY(order_id,customer_id,branch_id) REFERENCES public.orders(id,customer_id,branch_id), FOREIGN KEY(payment_id,customer_id,branch_id) REFERENCES public.payments(id,customer_id,branch_id),
  CHECK (reverses_entry_id IS DISTINCT FROM id AND source_entry_id IS DISTINCT FROM id), CHECK (expires_at IS NULL OR amount_paise>0)
);

ALTER TABLE public.referrals ADD CONSTRAINT referrals_reward_entry_fk FOREIGN KEY(reward_credit_entry_id) REFERENCES public.customer_balance_entries(id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.order_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id), customer_id uuid NOT NULL REFERENCES public.profiles(id),
  service_rating smallint NOT NULL CHECK (service_rating BETWEEN 1 AND 5), delivery_rating smallint CHECK (delivery_rating BETWEEN 1 AND 5), overall_rating smallint NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  feedback text NOT NULL CHECK (length(feedback)<=4000), moderation_status text NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','published','hidden')),
  moderated_by uuid REFERENCES public.profiles(id), response_text text, responded_by uuid REFERENCES public.profiles(id), responded_at timestamptz,
  response_visibility text CHECK (response_visibility IN ('customer','public','internal'))
);

CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reference text NOT NULL UNIQUE, requester_id uuid NOT NULL REFERENCES public.profiles(id), order_id uuid REFERENCES public.orders(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  category text NOT NULL, subject text NOT NULL, description text NOT NULL CHECK (length(description) BETWEEN 10 AND 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')), priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high')),
  assigned_to uuid REFERENCES public.profiles(id), resolved_at timestamptz, source_application text NOT NULL CHECK (source_application IN ('customer','partner','website','admin','crm')),
  resolution_note text, closed_by uuid REFERENCES public.profiles(id), closed_at timestamptz
);

CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id), author_id uuid NOT NULL REFERENCES public.profiles(id), body text NOT NULL CHECK (coalesce(length(btrim(body)),0) BETWEEN 1 AND 4000), is_internal boolean NOT NULL DEFAULT false
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  recipient_id uuid NOT NULL REFERENCES public.profiles(id), order_id uuid REFERENCES public.orders(id), fulfillment_id uuid,
  category text NOT NULL, title text NOT NULL, body text NOT NULL, data jsonb NOT NULL DEFAULT '{}', channels text[] NOT NULL DEFAULT '{}',
  delivery_state jsonb NOT NULL DEFAULT '{}', read_at timestamptz, dismissed_at timestamptz, deduplication_key text NOT NULL UNIQUE,
  FOREIGN KEY(fulfillment_id,order_id) REFERENCES public.order_fulfillments(id,order_id), CHECK (fulfillment_id IS NULL OR order_id IS NOT NULL), CHECK (dismissed_at IS NULL OR read_at IS NOT NULL)
);

CREATE TABLE public.notification_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id), application text NOT NULL CHECK (application IN ('customer','partner','website','admin','crm')),
  installation_id uuid NOT NULL, platform text NOT NULL CHECK (platform IN ('android','ios','web')), push_provider text NOT NULL, push_token text NOT NULL,
  permission_status text NOT NULL CHECK (permission_status IN ('granted','denied','not_determined')), last_seen_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  UNIQUE(push_provider,push_token), UNIQUE(profile_id,application,installation_id)
);

CREATE TABLE public.staff_employment_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), employee_code text NOT NULL,
  joined_on date NOT NULL, employment_status text NOT NULL CHECK (employment_status IN ('active','inactive','ended')),
  base_salary_paise bigint CHECK (base_salary_paise>0), rider_capacity integer CHECK (rider_capacity>0),
  rider_availability text CHECK (rider_availability IN ('available','off_duty')), effective_from timestamptz NOT NULL, effective_until timestamptz,
  CHECK (effective_until IS NULL OR effective_until>effective_from), UNIQUE(id,staff_id,branch_id),
  EXCLUDE USING gist (staff_id WITH =, branch_id WITH =, tstzrange(effective_from,effective_until,'[)') WITH &&)
);

CREATE TABLE public.staff_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  document_type text NOT NULL CHECK (document_type IN ('address_proof','masked_aadhaar','pan','electricity_bill','driving_licence')),
  version integer NOT NULL CHECK (version>0), storage_path text NOT NULL UNIQUE, original_filename text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','application/pdf')), size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'), source text NOT NULL CHECK (source IN ('camera','upload')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','superseded','deleted')),
  reviewed_by uuid REFERENCES public.profiles(id), reviewed_at timestamptz, rejection_reason text, review_note text, supersedes_document_id uuid REFERENCES public.staff_documents(id),
  UNIQUE(staff_id,document_type,version), CHECK (supersedes_document_id IS DISTINCT FROM id)
);

CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), attendance_date date NOT NULL,
  day_status text NOT NULL CHECK (day_status IN ('present','absent','half_day','leave')), source text NOT NULL CHECK (source IN ('punch','manual')),
  punch_in_at timestamptz, punch_out_at timestamptz, punch_in_latitude numeric(10,7), punch_in_longitude numeric(10,7), punch_in_accuracy_m numeric,
  punch_out_latitude numeric(10,7), punch_out_longitude numeric(10,7), punch_out_accuracy_m numeric,
  punch_in_request_id uuid UNIQUE, punch_out_request_id uuid UNIQUE, recorded_by uuid NOT NULL REFERENCES public.profiles(id), correction_reason text,
  version bigint NOT NULL DEFAULT 1 CHECK (version>0), UNIQUE(staff_id,attendance_date),
  CHECK (punch_out_at IS NULL OR (punch_in_at IS NOT NULL AND punch_out_at>punch_in_at)),
  CHECK (source<>'punch' OR (punch_in_at IS NOT NULL AND punch_in_request_id IS NOT NULL AND punch_in_latitude IS NOT NULL AND punch_in_longitude IS NOT NULL AND punch_in_accuracy_m IS NOT NULL)),
  CHECK (punch_in_latitude BETWEEN -90 AND 90 AND punch_in_longitude BETWEEN -180 AND 180 AND punch_in_accuracy_m>=0),
  CHECK (punch_out_latitude BETWEEN -90 AND 90 AND punch_out_longitude BETWEEN -180 AND 180 AND punch_out_accuracy_m>=0)
);

CREATE TABLE public.leave_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), leave_type text NOT NULL,
  year integer NOT NULL CHECK (year BETWEEN 2000 AND 2200), allowance_days numeric(6,2) NOT NULL CHECK (allowance_days>=0), carry_forward_days numeric(6,2) NOT NULL CHECK (carry_forward_days>=0), adjustment_days numeric(6,2) NOT NULL DEFAULT 0,
  UNIQUE(staff_id,leave_type,year)
);

CREATE TABLE public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), leave_type text NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL, requested_days numeric(6,2) NOT NULL CHECK (requested_days>0),
  pay_treatment text NOT NULL CHECK (pay_treatment IN ('paid','unpaid')), reason text NOT NULL CHECK (coalesce(length(btrim(reason)),0)>=3),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reviewed_by uuid REFERENCES public.profiles(id), reviewed_at timestamptz, decision_reason text,
  cancelled_by uuid REFERENCES public.profiles(id), cancelled_at timestamptz, cancellation_reason text,
  CHECK (ends_on>=starts_on), CHECK (requested_days<=ends_on-starts_on+1),
  EXCLUDE USING gist (staff_id WITH =, daterange(starts_on,ends_on,'[]') WITH &&) WHERE (status IN ('pending','approved'))
);

CREATE TABLE public.company_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid REFERENCES public.branches(id), holiday_date date NOT NULL, name text NOT NULL, is_paid boolean NOT NULL,
  UNIQUE NULLS NOT DISTINCT(branch_id,holiday_date)
);

CREATE TABLE public.salary_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id), employment_terms_id uuid NOT NULL,
  pay_month date NOT NULL CHECK (extract(day FROM pay_month)=1), base_pay_paise bigint NOT NULL CHECK (base_pay_paise>=0), incentives_paise bigint NOT NULL CHECK (incentives_paise>=0),
  attendance_bonus_paise bigint NOT NULL CHECK (attendance_bonus_paise>=0), pf_deduction_paise bigint NOT NULL CHECK (pf_deduction_paise>=0), advance_deduction_paise bigint NOT NULL CHECK (advance_deduction_paise>=0),
  allowance_paise bigint NOT NULL CHECK (allowance_paise>=0), manual_deduction_paise bigint NOT NULL CHECK (manual_deduction_paise>=0), absence_deduction_paise bigint NOT NULL CHECK (absence_deduction_paise>=0),
  net_pay_paise bigint GENERATED ALWAYS AS (base_pay_paise+incentives_paise+attendance_bonus_paise+allowance_paise-pf_deduction_paise-advance_deduction_paise-manual_deduction_paise-absence_deduction_paise) STORED CHECK (net_pay_paise>=0),
  delivered_order_count integer NOT NULL CHECK (delivered_order_count>=0), calculation_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paid')), published_by uuid REFERENCES public.profiles(id), published_at timestamptz,
  credited_at timestamptz, paid_by uuid REFERENCES public.profiles(id), payment_reference text,
  FOREIGN KEY(employment_terms_id,staff_id,branch_id) REFERENCES public.staff_employment_terms(id,staff_id,branch_id),
  UNIQUE(staff_id,pay_month), UNIQUE(id,staff_id,branch_id), CHECK (status='draft' OR (published_by IS NOT NULL AND published_at IS NOT NULL)),
  CHECK (status<>'paid' OR (credited_at IS NOT NULL AND paid_by IS NOT NULL AND payment_reference IS NOT NULL))
);

CREATE TABLE public.salary_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id), branch_id uuid NOT NULL REFERENCES public.branches(id),
  requested_amount_paise bigint NOT NULL CHECK (requested_amount_paise>0), approved_amount_paise bigint CHECK (approved_amount_paise>0 AND approved_amount_paise<=requested_amount_paise),
  repayment_months integer NOT NULL CHECK (repayment_months>0), reason text NOT NULL CHECK (coalesce(length(btrim(reason)),0)>=3),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','disbursed','settled')),
  reviewed_by uuid REFERENCES public.profiles(id), reviewed_at timestamptz, decision_reason text, disbursed_at timestamptz, disbursement_reference text,
  UNIQUE(id,staff_id,branch_id), CHECK (status NOT IN ('approved','disbursed','settled') OR (approved_amount_paise IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CHECK (status NOT IN ('disbursed','settled') OR (disbursed_at IS NOT NULL AND disbursement_reference IS NOT NULL))
);

CREATE TABLE public.salary_advance_repayments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  advance_id uuid NOT NULL, staff_id uuid NOT NULL, branch_id uuid NOT NULL, salary_statement_id uuid,
  amount_paise bigint NOT NULL CHECK (amount_paise>0), repaid_at timestamptz NOT NULL, method text NOT NULL CHECK (method IN ('payroll','cash','bank_transfer','reversal')),
  reference text, reverses_repayment_id uuid REFERENCES public.salary_advance_repayments(id),
  FOREIGN KEY(advance_id,staff_id,branch_id) REFERENCES public.salary_advances(id,staff_id,branch_id),
  FOREIGN KEY(salary_statement_id,staff_id,branch_id) REFERENCES public.salary_statements(id,staff_id,branch_id),
  CHECK ((method='payroll')=(salary_statement_id IS NOT NULL)), CHECK ((method='reversal')=(reverses_repayment_id IS NOT NULL)), CHECK (reverses_repayment_id IS DISTINCT FROM id)
);

CREATE TABLE public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), code text NOT NULL UNIQUE, name text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('piece','kg','litre')), reorder_quantity numeric(12,3) NOT NULL CHECK (reorder_quantity>=0), unit_cost_paise bigint NOT NULL CHECK (unit_cost_paise>=0),
  supplier_name text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')), UNIQUE(id,branch_id)
);

CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  inventory_item_id uuid NOT NULL REFERENCES public.inventory_items(id), movement_type text NOT NULL CHECK (movement_type IN ('opening','receipt','consumption','count','reversal')),
  quantity_delta numeric(12,3) NOT NULL CHECK (quantity_delta<>0), counted_quantity numeric(12,3) CHECK (counted_quantity>=0),
  reason text NOT NULL CHECK (coalesce(length(btrim(reason)),0)>=3), recorded_by uuid NOT NULL REFERENCES public.profiles(id), occurred_at timestamptz NOT NULL DEFAULT now(), reverses_movement_id uuid REFERENCES public.inventory_movements(id), request_id uuid NOT NULL UNIQUE,
  CHECK (reverses_movement_id IS DISTINCT FROM id), CHECK (movement_type<>'receipt' OR quantity_delta>0), CHECK (movement_type<>'consumption' OR quantity_delta<0), CHECK (movement_type<>'count' OR counted_quantity IS NOT NULL)
);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), title text NOT NULL, category text NOT NULL, amount_paise bigint NOT NULL CHECK (amount_paise>0), expense_date date NOT NULL,
  payee_name text NOT NULL, description text NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','paid')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id), reviewed_by uuid REFERENCES public.profiles(id), reviewed_at timestamptz, decision_reason text,
  paid_by uuid REFERENCES public.profiles(id), paid_at timestamptz, payment_method text CHECK (payment_method IN ('cash','upi','card','bank_transfer')), payment_reference text,
  salary_statement_id uuid UNIQUE REFERENCES public.salary_statements(id), version bigint NOT NULL DEFAULT 1 CHECK (version>0),
  CHECK (status NOT IN ('approved','rejected') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)), CHECK (status<>'rejected' OR coalesce(length(btrim(decision_reason)),0)>=3),
  CHECK (status<>'paid' OR (paid_by IS NOT NULL AND paid_at IS NOT NULL AND payment_method IS NOT NULL AND payment_reference IS NOT NULL))
);

CREATE TABLE public.franchise_royalty_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), period_month date NOT NULL CHECK (extract(day FROM period_month)=1),
  period_start timestamptz NOT NULL, period_end timestamptz NOT NULL, receipt_total_paise bigint NOT NULL CHECK (receipt_total_paise>=0), refund_total_paise bigint NOT NULL CHECK (refund_total_paise>=0),
  assessment_base_paise bigint NOT NULL CHECK (assessment_base_paise>=0), royalty_rate_bps integer NOT NULL CHECK (royalty_rate_bps BETWEEN 0 AND 10000), amount_due_paise bigint NOT NULL CHECK (amount_due_paise>=0),
  calculation_snapshot jsonb NOT NULL, generated_by uuid NOT NULL REFERENCES public.profiles(id), generated_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('issued','void')), UNIQUE(branch_id,period_month), CHECK (period_end>period_start)
);

CREATE TABLE public.franchise_royalty_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  statement_id uuid NOT NULL REFERENCES public.franchise_royalty_statements(id), amount_paise bigint NOT NULL CHECK (amount_paise>0), received_at timestamptz NOT NULL,
  method text NOT NULL CHECK (method IN ('cash','upi','bank_transfer','reversal')), reference text NOT NULL, recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  reverses_receipt_id uuid REFERENCES public.franchise_royalty_receipts(id), request_id uuid NOT NULL UNIQUE,
  CHECK ((method='reversal')=(reverses_receipt_id IS NOT NULL)), CHECK (reverses_receipt_id IS DISTINCT FROM id)
);

CREATE TABLE public.work_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES public.branches(id), title text NOT NULL, description text NOT NULL, due_on date NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high')), status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  assigned_to uuid REFERENCES public.profiles(id), created_by uuid NOT NULL REFERENCES public.profiles(id), completed_by uuid REFERENCES public.profiles(id), completed_at timestamptz,
  order_id uuid, customer_id uuid REFERENCES public.profiles(id), version bigint NOT NULL DEFAULT 1 CHECK (version>0), FOREIGN KEY(order_id,branch_id) REFERENCES public.orders(id,branch_id),
  CHECK (status<>'completed' OR (completed_by IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE public.organization_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton), business_name text NOT NULL, operations_email text NOT NULL,
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'), address text NOT NULL, currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'), timezone text NOT NULL,
  invoice_footer_note text, cancellation_refund_policy jsonb CHECK (jsonb_typeof(cancellation_refund_policy)='object'),
  referral_reward_destination text CHECK (referral_reward_destination IN ('wallet','referral_reward')), wallet_transfer_policy jsonb CHECK (jsonb_typeof(wallet_transfer_policy)='object'),
  updated_by uuid NOT NULL REFERENCES public.profiles(id)
);

CREATE TABLE private.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES public.profiles(id), action text NOT NULL, entity_type text NOT NULL, entity_id uuid, branch_id uuid REFERENCES public.branches(id), request_id uuid,
  changed_fields text[] NOT NULL DEFAULT '{}', redacted_details jsonb NOT NULL DEFAULT '{}', occurred_at timestamptz NOT NULL DEFAULT now(),
  workspace text, module text NOT NULL, before_snapshot jsonb, after_snapshot jsonb, reason text, is_simulation boolean NOT NULL DEFAULT false
);

CREATE TABLE private.integration_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL, provider text, external_event_id text, deduplication_key text NOT NULL UNIQUE, aggregate_type text NOT NULL, aggregate_id uuid,
  payload jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT now(), locked_until timestamptz, last_error text, completed_at timestamptz
);

CREATE TABLE private.handover_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  fulfillment_id uuid NOT NULL REFERENCES public.order_fulfillments(id), customer_id uuid NOT NULL REFERENCES public.profiles(id), requested_by uuid NOT NULL REFERENCES public.profiles(id),
  assignment_version bigint NOT NULL CHECK (assignment_version>0), confirmation_hash text NOT NULL CHECK (confirmation_hash ~ '^[0-9a-f]{64}$'), code_hmac text NOT NULL CHECK (code_hmac ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL, attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count>=0), maximum_attempts integer NOT NULL CHECK (maximum_attempts>0), last_sent_at timestamptz NOT NULL,
  consumed_at timestamptz, invalidated_at timestamptz, CHECK (expires_at>created_at), CHECK (attempt_count<=maximum_attempts), CHECK (consumed_at IS NULL OR invalidated_at IS NULL)
);

CREATE TABLE private.idempotency_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  actor_key text NOT NULL, operation text NOT NULL, request_key uuid NOT NULL, request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  result_reference jsonb, expires_at timestamptz NOT NULL, UNIQUE(actor_key,operation,request_key), CHECK (expires_at>created_at)
);

-- Authorization helpers are private and are not application business RPCs.
CREATE FUNCTION private.current_profile_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id FROM public.profiles p WHERE p.auth_user_id=(SELECT auth.uid())
    AND p.status='active' AND p.merged_into_profile_id IS NULL
$$;
CREATE FUNCTION private.has_permission(p_branch_id uuid, p_module text, p_action text, p_workspace text DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_memberships m
    JOIN public.access_roles r ON r.id=m.role_id AND r.status='active'
    JOIN public.access_role_permissions g ON g.role_id=r.id
    WHERE m.profile_id=private.current_profile_id() AND m.is_active
      AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
      AND (m.branch_id IS NULL OR m.branch_id=p_branch_id)
      AND g.module=p_module AND (g.action=p_action OR (p_action='view' AND g.action='manage'))
      AND (p_workspace IS NULL OR g.workspace=p_workspace)
  ) AND NOT coalesce((SELECT auth.jwt()->>'is_anonymous')::boolean,false)
$$;
CREATE FUNCTION private.is_active_staff(p_staff_id uuid, p_branch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_memberships m JOIN public.profiles p ON p.id=m.profile_id
    JOIN public.access_roles r ON r.id=m.role_id
    WHERE m.profile_id=p_staff_id AND p.status='active' AND p.merged_into_profile_id IS NULL
      AND m.branch_id=p_branch_id AND m.is_active AND r.status='active'
      AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now()))
$$;
CREATE FUNCTION private.can_access_customer_branch(p_customer_id uuid, p_branch_id uuid, p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.customer_branch_accounts a
    WHERE a.customer_id=p_customer_id AND a.branch_id=p_branch_id)
    AND private.has_permission(p_branch_id,'customers',p_action)
$$;
CREATE FUNCTION private.can_access_staff_record(p_staff_id uuid, p_branch_id uuid, p_module text, p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (p_action='view' AND p_staff_id=private.current_profile_id() AND private.is_active_staff(p_staff_id,p_branch_id))
    OR private.has_permission(p_branch_id,p_module,p_action)
$$;
CREATE FUNCTION private.can_access_fulfillment(p_fulfillment_id uuid, p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.order_fulfillments f JOIN public.orders o ON o.id=f.order_id
    WHERE f.id=p_fulfillment_id AND (
      private.has_permission(f.branch_id,'delivery',p_action) OR
      (o.processing_status<>'cancelled' AND f.assigned_staff_id=private.current_profile_id()
        AND f.status NOT IN ('cancelled','rejected','failed','rescheduled')
        AND private.is_active_staff(f.assigned_staff_id,f.branch_id)
        AND private.has_permission(f.branch_id,'delivery',p_action,'partner'))))
$$;
CREATE FUNCTION private.can_read_order(p_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=p_order_id AND (
    o.customer_id=private.current_profile_id() OR private.has_permission(o.branch_id,'orders','view')
    OR private.has_permission(o.branch_id,'billing','view')
    OR EXISTS(SELECT 1 FROM public.order_fulfillments f WHERE f.order_id=o.id AND private.can_access_fulfillment(f.id))))
$$;
CREATE FUNCTION private.can_read_payment(p_payment_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.payments p WHERE p.id=p_payment_id AND (
    p.customer_id=private.current_profile_id() OR private.has_permission(p.branch_id,'payments','view')
    OR (p.collected_by=private.current_profile_id() AND p.fulfillment_id IS NOT NULL AND private.can_access_fulfillment(p.fulfillment_id))))
$$;
CREATE FUNCTION private.can_access_ticket(p_ticket_id uuid, p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.support_tickets t WHERE t.id=p_ticket_id AND (
    (p_action='view' AND t.requester_id=private.current_profile_id()) OR private.has_permission(t.branch_id,'service_desk',p_action)))
$$;
CREATE FUNCTION private.can_access_order_object(p_name text, p_upload boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.order_attachments a WHERE a.storage_path=p_name AND (
    (p_upload AND a.uploaded_by=private.current_profile_id() AND a.status='pending'
      AND private.can_access_fulfillment(a.fulfillment_id,'manage')) OR
    (NOT p_upload AND ((a.status IN ('approved','retained') AND private.can_read_order(a.order_id))
      OR private.has_permission((SELECT o.branch_id FROM public.orders o WHERE o.id=a.order_id),'delivery','view')
      OR (a.uploaded_by=private.current_profile_id() AND private.can_access_fulfillment(a.fulfillment_id))))))
$$;
CREATE FUNCTION private.can_access_staff_object(p_name text, p_upload boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.staff_documents d WHERE d.storage_path=p_name AND (
    (p_upload AND d.staff_id=private.current_profile_id() AND d.status='pending' AND private.is_active_staff(d.staff_id,d.branch_id))
    OR (NOT p_upload AND d.status<>'deleted' AND private.can_access_staff_record(d.staff_id,d.branch_id,'kyc'))))
$$;

CREATE FUNCTION private.set_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Record identity and creation timestamp are immutable' USING ERRCODE='23514';
  END IF;
  IF to_jsonb(NEW) ? 'version' THEN
    NEW=jsonb_populate_record(NEW,jsonb_build_object('version',(to_jsonb(OLD)->>'version')::bigint+1));
  END IF;
  NEW.updated_at=clock_timestamp();
  RETURN NEW;
END $$;
CREATE FUNCTION private.reject_history_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; record a reversal or correction',TG_TABLE_NAME USING ERRCODE='23514';
END $$;
CREATE FUNCTION private.audit_record_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_row jsonb; new_row jsonb; safe_old jsonb; safe_new jsonb; changed text[]; row_data jsonb;
BEGIN
  old_row=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_row=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  row_data=CASE WHEN TG_OP='DELETE' THEN old_row ELSE new_row END;
  SELECT coalesce(array_agg(k ORDER BY k),'{}'::text[]) INTO changed
    FROM (SELECT jsonb_object_keys(old_row||new_row) k) s WHERE old_row->k IS DISTINCT FROM new_row->k;
  SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) INTO safe_old FROM jsonb_each(old_row) e(k,v)
    WHERE k=ANY(ARRAY['id','status','processing_status','pricing_status','branch_id','role_id','profile_id','staff_id','customer_id','order_id','amount_paise','quantity_delta','balance_type','entry_type','is_active','is_system_protected','module','action','workspace','version','assignment_version']);
  SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) INTO safe_new FROM jsonb_each(new_row) e(k,v)
    WHERE k=ANY(ARRAY['id','status','processing_status','pricing_status','branch_id','role_id','profile_id','staff_id','customer_id','order_id','amount_paise','quantity_delta','balance_type','entry_type','is_active','is_system_protected','module','action','workspace','version','assignment_version']);
  INSERT INTO private.audit_events(actor_id,action,entity_type,entity_id,branch_id,changed_fields,module,before_snapshot,after_snapshot)
    VALUES(private.current_profile_id(),lower(TG_OP),TG_TABLE_NAME,(row_data->>'id')::uuid,
      (row_data->>'branch_id')::uuid,changed,TG_TABLE_NAME,safe_old,safe_new);
  RETURN NULL;
END $$;

CREATE FUNCTION private.validate_record_relationships() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE row_data jsonb=to_jsonb(NEW); old_data jsonb; branch uuid; customer uuid; original public.payments%ROWTYPE;
  related public.customer_balance_entries%ROWTYPE; order_row public.orders%ROWTYPE; f public.order_fulfillments%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' THEN
    old_data=to_jsonb(OLD);
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Record identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME='staff_memberships' THEN
    IF NEW.branch_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.access_roles r WHERE r.id=NEW.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Only protected system roles can have global membership' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='access_roles' AND TG_OP='UPDATE' THEN
    IF OLD.is_system_protected AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Protected system role cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='access_role_permissions' AND TG_OP='UPDATE' THEN
    IF EXISTS(SELECT 1 FROM public.access_roles r WHERE r.id=OLD.role_id AND r.is_system_protected) THEN
      RAISE EXCEPTION 'Protected system grants cannot be edited' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='catalog_items' AND row_data->>'parent_id' IS NOT NULL THEN
    IF EXISTS(WITH RECURSIVE parents AS (
      SELECT c.id,c.parent_id FROM public.catalog_items c WHERE c.id=NEW.parent_id
      UNION SELECT c.id,c.parent_id FROM public.catalog_items c JOIN parents p ON c.id=p.parent_id
    ) SELECT 1 FROM parents WHERE id=NEW.id) THEN
      RAISE EXCEPTION 'Catalog hierarchy cannot contain a cycle' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='branch_catalog_prices' THEN
    IF EXISTS(SELECT 1 FROM public.catalog_items c WHERE c.id=NEW.catalog_item_id AND c.kind='category') THEN
      RAISE EXCEPTION 'Categories are not billable catalog items' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='order_items' THEN
    SELECT * INTO order_row FROM public.orders WHERE id=NEW.order_id;
    IF order_row.pricing_status='finalized' THEN
      RAISE EXCEPTION 'Finalized order lines require a financial correction' USING ERRCODE='23514';
    END IF;
    IF NEW.price_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branch_catalog_prices p
      WHERE p.id=NEW.price_id AND p.branch_id=order_row.branch_id AND p.catalog_item_id=NEW.catalog_item_id) THEN
      RAISE EXCEPTION 'Order price must match its branch and catalog item' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='order_fulfillments' THEN
    IF NEW.assigned_staff_id IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_staff_id,NEW.branch_id) THEN
      RAISE EXCEPTION 'Assigned staff must have active branch membership' USING ERRCODE='23514';
    END IF;
    IF NEW.replaces_fulfillment_id IS NOT NULL AND EXISTS(WITH RECURSIVE predecessors AS (
      SELECT x.id,x.replaces_fulfillment_id FROM public.order_fulfillments x WHERE x.id=NEW.replaces_fulfillment_id
      UNION SELECT x.id,x.replaces_fulfillment_id FROM public.order_fulfillments x JOIN predecessors p ON x.id=p.replaces_fulfillment_id
    ) SELECT 1 FROM predecessors WHERE id=NEW.id) THEN
      RAISE EXCEPTION 'Fulfillment replacement cycle' USING ERRCODE='23514';
    END IF;
    IF NEW.status IN ('completed','branch_received') AND (NEW.completed_at IS NULL OR
      (NEW.type IN ('pickup','delivery') AND NEW.customer_verified_at IS NULL) OR
      (NEW.type='pickup' AND NEW.branch_received_at IS NULL)) THEN
      RAISE EXCEPTION 'Completion requires customer verification and applicable branch receipt' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' THEN
      IF OLD.completed_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Completed fulfillment is immutable' USING ERRCODE='23514';
      END IF;
      IF OLD.customer_verified_at IS NOT NULL AND (NEW.customer_verified_at IS DISTINCT FROM OLD.customer_verified_at OR NEW.assigned_staff_id IS DISTINCT FROM OLD.assigned_staff_id OR NEW.status IN ('pending','accepted','on_the_way','arrived','failed','rescheduled','rejected','cancelled')) THEN
        RAISE EXCEPTION 'Verified customer handover cannot regress or be reassigned' USING ERRCODE='23514';
      END IF;
      IF NEW.assigned_staff_id IS DISTINCT FROM OLD.assigned_staff_id AND NEW.assignment_version<=OLD.assignment_version THEN
        RAISE EXCEPTION 'Reassignment requires a newer assignment version' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='order_attachments' THEN
    IF NEW.storage_path IS DISTINCT FROM ('orders/'||NEW.order_id::text||'/fulfillments/'||NEW.fulfillment_id::text||'/'||NEW.id::text||
      CASE NEW.mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END) THEN
      RAISE EXCEPTION 'Evidence path must match its metadata identity' USING ERRCODE='23514';
    END IF;
    IF NEW.purpose='pickup_photo' AND (NEW.source<>'camera' OR NOT EXISTS(SELECT 1 FROM public.order_fulfillments x WHERE x.id=NEW.fulfillment_id AND x.type='pickup')) THEN
      RAISE EXCEPTION 'Pickup evidence must be a camera image for its pickup' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.storage_path IS DISTINCT FROM OLD.storage_path OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.fulfillment_id IS DISTINCT FROM OLD.fulfillment_id OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by) THEN
      RAISE EXCEPTION 'Submitted evidence identity is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='staff_documents' THEN
    IF NEW.storage_path IS DISTINCT FROM ('staff/'||NEW.staff_id::text||'/'||NEW.id::text||'/'||NEW.version::text||
      CASE NEW.mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.pdf' END) THEN
      RAISE EXCEPTION 'Staff document path must match its metadata identity' USING ERRCODE='23514';
    END IF;
    IF NOT private.is_active_staff(NEW.staff_id,NEW.branch_id) THEN
      RAISE EXCEPTION 'Document submission requires active staff membership' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.storage_path IS DISTINCT FROM OLD.storage_path OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.staff_id IS DISTINCT FROM OLD.staff_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.version IS DISTINCT FROM OLD.version) THEN
      RAISE EXCEPTION 'Submitted staff document identity is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='invoices' THEN
    IF TG_OP='UPDATE' AND OLD.status='issued' AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Issued invoices are immutable; issue a linked correction' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM public.invoices i WHERE i.id IN (NEW.related_invoice_id,NEW.replaces_invoice_id) AND (i.order_id<>NEW.order_id OR i.currency<>NEW.currency)) THEN
      RAISE EXCEPTION 'Invoice correction must match original order and currency' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='payments' THEN
    IF NEW.original_payment_id IS NOT NULL THEN
      SELECT * INTO original FROM public.payments WHERE id=NEW.original_payment_id;
      IF original.status<>'succeeded' OR original.purpose<>'order' OR original.currency<>NEW.currency OR
        original.order_id IS DISTINCT FROM NEW.order_id OR (original.method='wallet' AND NEW.refund_destination<>'wallet') THEN
        RAISE EXCEPTION 'Refund must match a successful order payment and its funding rules' USING ERRCODE='23514';
      END IF;
    END IF;
    IF TG_OP='UPDATE' AND OLD.status='succeeded' AND
      ((to_jsonb(NEW)-ARRAY['updated_at','reconciled_at','reconciled_by','settled_at']) IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['updated_at','reconciled_at','reconciled_by','settled_at'])) THEN
      RAISE EXCEPTION 'Successful payment financial fields are immutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='customer_balance_entries' THEN
    IF NEW.source_entry_id IS NOT NULL OR NEW.reverses_entry_id IS NOT NULL THEN
      SELECT * INTO related FROM public.customer_balance_entries WHERE id=coalesce(NEW.source_entry_id,NEW.reverses_entry_id);
      IF related.customer_id<>NEW.customer_id OR related.branch_id<>NEW.branch_id OR related.currency<>NEW.currency OR related.balance_type<>NEW.balance_type THEN
        RAISE EXCEPTION 'Balance references must match customer, branch, balance type and currency' USING ERRCODE='23514';
      END IF;
      IF NEW.source_entry_id IS NOT NULL AND (related.amount_paise<=0 OR NEW.amount_paise>=0) THEN
        RAISE EXCEPTION 'Source allocation must debit a positive credit' USING ERRCODE='23514';
      END IF;
      IF NEW.reverses_entry_id IS NOT NULL AND NEW.amount_paise<>-related.amount_paise THEN
        RAISE EXCEPTION 'A reversal must exactly offset its source entry' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='order_reviews' THEN
    IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=NEW.customer_id AND o.processing_status='delivered'
      AND (o.handover_mode<>'doorstep' OR NEW.delivery_rating IS NOT NULL)) THEN
      RAISE EXCEPTION 'Review must belong to the customer and a completed order with applicable delivery rating' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='support_tickets' THEN
    IF NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.branch_id=NEW.branch_id AND (o.customer_id=NEW.requester_id OR private.is_active_staff(NEW.requester_id,NEW.branch_id))) THEN
      RAISE EXCEPTION 'Support order, branch and requester do not match' USING ERRCODE='23514';
    END IF;
    IF NEW.assigned_to IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_to,NEW.branch_id) THEN
      RAISE EXCEPTION 'Support owner must be active branch staff' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='inventory_items' AND TG_OP='UPDATE' THEN
    IF (NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.unit IS DISTINCT FROM OLD.unit) AND EXISTS(SELECT 1 FROM public.inventory_movements x WHERE x.inventory_item_id=OLD.id) THEN
      RAISE EXCEPTION 'Stock branch and unit are immutable after opening' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='work_tasks' THEN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=NEW.customer_id AND a.branch_id=NEW.branch_id) THEN
      RAISE EXCEPTION 'Task customer must belong to branch' USING ERRCODE='23514';
    END IF;
    IF NEW.order_id IS NOT NULL AND NEW.customer_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=NEW.customer_id) THEN
      RAISE EXCEPTION 'Task customer must match order' USING ERRCODE='23514';
    END IF;
    IF NEW.assigned_to IS NOT NULL AND NOT private.is_active_staff(NEW.assigned_to,NEW.branch_id) THEN
      RAISE EXCEPTION 'Task owner must be active branch staff' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='referrals' THEN
    IF NEW.qualifying_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.qualifying_order_id AND o.customer_id=NEW.referred_customer_id AND o.branch_id=NEW.branch_id) THEN
      RAISE EXCEPTION 'Referral qualifying order must match referred customer and branch' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION private.validate_financial_totals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE total numeric; limit_amount numeric; source_row record; pay public.payments%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='customer_balance_entries' THEN
    PERFORM 1 FROM public.profiles WHERE id=NEW.customer_id FOR UPDATE;
    SELECT coalesce(sum(e.amount_paise),0) INTO total FROM public.customer_balance_entries e
      WHERE e.customer_id=NEW.customer_id AND e.branch_id=NEW.branch_id AND e.balance_type=NEW.balance_type AND e.currency=NEW.currency;
    IF total<0 THEN RAISE EXCEPTION 'Balance cannot be overdrawn' USING ERRCODE='23514'; END IF;
    IF NEW.source_entry_id IS NOT NULL THEN
      SELECT * INTO source_row FROM public.customer_balance_entries WHERE id=NEW.source_entry_id;
      SELECT -coalesce(sum(amount_paise),0) INTO total FROM public.customer_balance_entries WHERE source_entry_id=NEW.source_entry_id;
      IF total>source_row.amount_paise OR (NEW.entry_type<>'expiry' AND source_row.expires_at<=NEW.created_at) THEN
        RAISE EXCEPTION 'Credit source is exhausted or expired' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='orders' THEN
    PERFORM 1 FROM public.profiles WHERE id=NEW.customer_id FOR UPDATE;
    SELECT coalesce(sum(e.amount_paise),0) INTO limit_amount FROM public.customer_balance_entries e
      WHERE e.customer_id=NEW.customer_id AND e.branch_id=NEW.branch_id AND e.balance_type='wallet' AND e.currency=NEW.currency;
    SELECT coalesce(sum(o.wallet_reserved_paise),0) INTO total FROM public.orders o
      WHERE o.customer_id=NEW.customer_id AND o.branch_id=NEW.branch_id AND o.currency=NEW.currency AND o.wallet_reserved_until>now();
    IF total>limit_amount THEN RAISE EXCEPTION 'Wallet reservations exceed balance' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='payments' AND to_jsonb(NEW)->>'original_payment_id' IS NOT NULL THEN
    SELECT * INTO pay FROM public.payments WHERE id=NEW.original_payment_id FOR UPDATE;
    SELECT coalesce(sum(p.amount_paise),0) INTO total FROM public.payments p WHERE p.original_payment_id=pay.id AND p.status IN ('pending','succeeded');
    IF total>pay.amount_paise THEN RAISE EXCEPTION 'Refunds exceed original payment' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='payment_allocations' THEN
    SELECT * INTO pay FROM public.payments WHERE id=NEW.payment_id FOR UPDATE;
    IF pay.status<>'succeeded' OR NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.customer_id=pay.customer_id AND o.branch_id=pay.branch_id AND o.currency=pay.currency) THEN
      RAISE EXCEPTION 'Allocation requires successful payment and matching order account' USING ERRCODE='23514';
    END IF;
    IF NEW.allocation_type='payment' AND pay.purpose<>'order' THEN
      RAISE EXCEPTION 'Only order payments fund order allocations' USING ERRCODE='23514';
    END IF;
    SELECT coalesce(sum(a.amount_paise),0) INTO total FROM public.payment_allocations a WHERE a.payment_id=pay.id;
    IF total>pay.amount_paise THEN RAISE EXCEPTION 'Allocations exceed payment amount' USING ERRCODE='23514'; END IF;
    IF NEW.reverses_allocation_id IS NOT NULL THEN
      SELECT * INTO source_row FROM public.payment_allocations WHERE id=NEW.reverses_allocation_id FOR UPDATE;
      IF source_row.allocation_type<>'payment' OR source_row.order_id<>NEW.order_id OR pay.original_payment_id IS DISTINCT FROM source_row.payment_id THEN
        RAISE EXCEPTION 'Reversal must link refund to its original allocation' USING ERRCODE='23514';
      END IF;
      SELECT coalesce(sum(amount_paise),0) INTO total FROM public.payment_allocations WHERE reverses_allocation_id=source_row.id;
      IF total>source_row.amount_paise THEN RAISE EXCEPTION 'Allocation reversals exceed original amount' USING ERRCODE='23514'; END IF;
    END IF;
  ELSIF TG_TABLE_NAME='inventory_movements' THEN
    SELECT * INTO source_row FROM public.inventory_items WHERE id=NEW.inventory_item_id FOR UPDATE;
    SELECT coalesce(sum(quantity_delta),0) INTO total FROM public.inventory_movements WHERE inventory_item_id=NEW.inventory_item_id;
    IF total<0 OR (source_row.unit='piece' AND NEW.quantity_delta<>trunc(NEW.quantity_delta)) THEN
      RAISE EXCEPTION 'Stock cannot be negative; piece quantities must be whole' USING ERRCODE='23514';
    END IF;
    IF NEW.movement_type='reversal' AND NOT EXISTS(SELECT 1 FROM public.inventory_movements x WHERE x.id=NEW.reverses_movement_id AND x.inventory_item_id=NEW.inventory_item_id AND x.quantity_delta=-NEW.quantity_delta) THEN
      RAISE EXCEPTION 'Stock reversal must offset its original movement' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='franchise_royalty_receipts' THEN
    SELECT * INTO source_row FROM public.franchise_royalty_statements WHERE id=NEW.statement_id FOR UPDATE;
    SELECT coalesce(sum(CASE WHEN reverses_receipt_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO total FROM public.franchise_royalty_receipts WHERE statement_id=NEW.statement_id;
    IF source_row.status<>'issued' OR total<0 OR total>source_row.amount_due_paise THEN
      RAISE EXCEPTION 'Royalty receipt exceeds outstanding assessment' USING ERRCODE='23514';
    END IF;
    IF NEW.reverses_receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.franchise_royalty_receipts x WHERE x.id=NEW.reverses_receipt_id AND x.statement_id=NEW.statement_id AND x.reverses_receipt_id IS NULL AND x.amount_paise=NEW.amount_paise) THEN
      RAISE EXCEPTION 'Royalty reversal must offset its original receipt' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='salary_advance_repayments' THEN
    SELECT * INTO source_row FROM public.salary_advances WHERE id=NEW.advance_id FOR UPDATE;
    SELECT coalesce(sum(CASE WHEN reverses_repayment_id IS NULL THEN amount_paise ELSE -amount_paise END),0) INTO total FROM public.salary_advance_repayments WHERE advance_id=NEW.advance_id;
    IF source_row.status NOT IN ('disbursed','settled') OR total<0 OR total>source_row.approved_amount_paise THEN
      RAISE EXCEPTION 'Repayment requires a disbursed advance and cannot exceed its balance' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='expenses' AND to_jsonb(NEW)->>'salary_statement_id' IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.salary_statements s WHERE s.id=NEW.salary_statement_id AND s.branch_id=NEW.branch_id AND s.status='paid' AND s.net_pay_paise=NEW.amount_paise) THEN
      RAISE EXCEPTION 'Salary expense must match its paid statement' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='salary_statements' THEN
    SELECT coalesce(sum(CASE WHEN r.reverses_repayment_id IS NULL THEN r.amount_paise ELSE -r.amount_paise END),0) INTO total
      FROM public.salary_advance_repayments r WHERE r.salary_statement_id=NEW.id;
    IF NEW.status IN ('published','paid') AND total<>NEW.advance_deduction_paise THEN
      RAISE EXCEPTION 'Payroll advance deduction must match linked repayments' USING ERRCODE='23514';
    END IF;
    IF NEW.status='paid' AND NOT EXISTS(SELECT 1 FROM public.expenses e WHERE e.salary_statement_id=NEW.id AND e.status='paid' AND e.branch_id=NEW.branch_id AND e.amount_paise=NEW.net_pay_paise) THEN
      RAISE EXCEPTION 'Paid salary requires its unique matching paid expense' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='referrals' AND to_jsonb(NEW)->>'status'='rewarded' THEN
    IF NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.qualifying_order_id AND o.customer_id=NEW.referred_customer_id AND o.processing_status='delivered') OR
      NOT EXISTS(SELECT 1 FROM public.customer_balance_entries e WHERE e.id=NEW.reward_credit_entry_id AND e.referral_id=NEW.id AND e.customer_id=NEW.referrer_id AND e.branch_id=NEW.branch_id AND e.balance_type=NEW.reward_destination AND e.amount_paise=NEW.expected_reward_paise) THEN
      RAISE EXCEPTION 'Reward must match qualifying completed order and its single credit' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE FUNCTION private.is_public_coupon(p_coupon_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.coupons c WHERE c.id=p_coupon_id AND c.is_active AND c.starts_at<=now() AND c.expires_at>now())
$$;
-- Keep the existing automatic-RLS event trigger, but remove its unnecessary API execution grants.
DO $existing_helper$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC,anon,authenticated;
  END IF;
END;
$existing_helper$;

CREATE UNIQUE INDEX profiles_verified_phone_unique ON public.profiles(phone_e164) WHERE phone_verified_at IS NOT NULL AND merged_into_profile_id IS NULL;
CREATE UNIQUE INDEX access_roles_name_unique ON public.access_roles(lower(name));
CREATE UNIQUE INDEX customer_addresses_one_default ON public.customer_addresses(customer_id) WHERE is_default AND archived_at IS NULL;
CREATE UNIQUE INDEX content_pages_one_published_version ON public.content_pages(slug,locale) WHERE status='published';
CREATE UNIQUE INDEX privacy_requests_one_active ON public.privacy_requests(profile_id,request_type) WHERE status IN ('requested','acknowledged','approved','processing');
CREATE UNIQUE INDEX order_fulfillments_one_active_attempt ON public.order_fulfillments(order_id,type) WHERE status IN ('pending','accepted','on_the_way','arrived','customer_handover');
CREATE UNIQUE INDEX attendance_records_one_open_punch ON public.attendance_records(staff_id) WHERE punch_in_at IS NOT NULL AND punch_out_at IS NULL;
CREATE UNIQUE INDEX payments_provider_payment_unique ON public.payments(provider,provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE UNIQUE INDEX payments_provider_refund_unique ON public.payments(provider,provider_refund_id) WHERE provider_refund_id IS NOT NULL;
CREATE UNIQUE INDEX payments_successful_reference_unique ON public.payments(reference_scope,normalized_external_reference) WHERE normalized_external_reference IS NOT NULL AND status='succeeded';
CREATE UNIQUE INDEX customer_balance_entries_one_reversal ON public.customer_balance_entries(reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;
CREATE UNIQUE INDEX customer_balance_entries_one_referral_reward ON public.customer_balance_entries(referral_id) WHERE referral_id IS NOT NULL AND entry_type='reward';
CREATE UNIQUE INDEX inventory_movements_one_opening ON public.inventory_movements(inventory_item_id) WHERE movement_type='opening';
CREATE UNIQUE INDEX inventory_movements_one_reversal ON public.inventory_movements(reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;
CREATE UNIQUE INDEX salary_advance_repayments_one_reversal ON public.salary_advance_repayments(reverses_repayment_id) WHERE reverses_repayment_id IS NOT NULL;
CREATE UNIQUE INDEX royalty_receipts_one_reversal ON public.franchise_royalty_receipts(reverses_receipt_id) WHERE reverses_receipt_id IS NOT NULL;
CREATE UNIQUE INDEX integration_jobs_provider_event_unique ON private.integration_jobs(provider,external_event_id) WHERE external_event_id IS NOT NULL;
CREATE UNIQUE INDEX handover_challenges_one_unconsumed ON private.handover_challenges(fulfillment_id) WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX staff_memberships_authorization ON public.staff_memberships(profile_id,branch_id,role_id) WHERE is_active;
CREATE INDEX orders_customer_created ON public.orders(customer_id,created_at DESC,id DESC);
CREATE INDEX orders_branch_status_created ON public.orders(branch_id,processing_status,created_at DESC,id DESC);
CREATE INDEX orders_active_wallet_reservations ON public.orders(customer_id,branch_id,currency,wallet_reserved_until) WHERE wallet_reserved_paise>0;
CREATE INDEX order_fulfillments_staff_status_schedule ON public.order_fulfillments(assigned_staff_id,status,scheduled_start,id);
CREATE INDEX order_events_order_timeline ON public.order_events(order_id,occurred_at,id);
CREATE INDEX customer_balance_entries_account ON public.customer_balance_entries(customer_id,branch_id,balance_type,currency,created_at,id);
CREATE INDEX payments_branch_created ON public.payments(branch_id,created_at DESC,id DESC);
CREATE INDEX notifications_recipient_created ON public.notifications(recipient_id,created_at DESC,id DESC);
CREATE INDEX work_tasks_branch_due ON public.work_tasks(branch_id,status,due_on,id);
CREATE INDEX audit_events_branch_time ON private.audit_events(branch_id,occurred_at DESC,id DESC);
CREATE INDEX audit_events_module_time ON private.audit_events(module,occurred_at DESC,id DESC);
CREATE INDEX integration_jobs_pending ON private.integration_jobs(next_attempt_at,id) WHERE status IN ('pending','failed');
CREATE INDEX handover_challenges_expiry ON private.handover_challenges(expires_at) WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX idempotency_requests_expiry ON private.idempotency_requests(expires_at);
CREATE INDEX branch_service_areas_boundary ON public.branch_service_areas USING gist(boundary);
DO $indexes$
DECLARE f record; columns_sql text;
BEGIN
  FOR f IN SELECT c.conrelid,c.conkey,c.conname,n.nspname,t.relname FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class t ON t.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    WHERE c.contype='f' AND n.nspname IN ('public','private')
  LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid=f.conrelid AND i.indisvalid AND i.indpred IS NULL
      AND ARRAY(SELECT unnest(i.indkey) LIMIT cardinality(f.conkey))=f.conkey) THEN
      SELECT string_agg(quote_ident(a.attname),',' ORDER BY k.ordinality) INTO columns_sql
        FROM unnest(f.conkey) WITH ORDINALITY k(attnum,ordinality) JOIN pg_catalog.pg_attribute a ON a.attrelid=f.conrelid AND a.attnum=k.attnum;
      EXECUTE format('CREATE INDEX %I ON %I.%I (%s)',left('idx_'||f.relname||'_'||replace(columns_sql,'"',''),54)||'_'||substr(md5(f.conname),1,8),f.nspname,f.relname,columns_sql);
    END IF;
  END LOOP;
END;
$indexes$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cities FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cities TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.cities FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.cities FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.access_roles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.access_roles FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.access_roles TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.access_roles FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.access_roles FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.access_role_permissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.access_role_permissions FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.access_role_permissions TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.access_role_permissions FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.access_role_permissions FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.branches FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branches TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.branches FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.staff_memberships ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.staff_memberships FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_memberships TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.staff_memberships FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.staff_memberships FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.customer_branch_accounts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.customer_branch_accounts FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customer_branch_accounts TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.customer_branch_accounts FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.customer_branch_accounts FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.customer_addresses FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customer_addresses TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.customer_addresses FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.customer_addresses FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_preferences FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_preferences TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.user_preferences FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.user_preferences FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.content_pages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.content_pages FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.content_pages TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.content_pages FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.content_pages FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.consent_events FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.consent_events TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.consent_events FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.consent_events FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.privacy_requests FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.privacy_requests TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.privacy_requests FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.privacy_requests FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.branch_service_areas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.branch_service_areas FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branch_service_areas TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.branch_service_areas FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.branch_service_areas FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.catalog_items FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_items TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.catalog_items FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.catalog_items FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.branch_catalog_prices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.branch_catalog_prices FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branch_catalog_prices TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.branch_catalog_prices FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.branch_catalog_prices FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.branch_booking_slots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.branch_booking_slots FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branch_booking_slots TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.branch_booking_slots FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.branch_booking_slots FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coupons FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coupons TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.coupons FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.coupons FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.coupon_scopes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coupon_scopes FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coupon_scopes TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.coupon_scopes FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.coupon_scopes FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.orders TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_items TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.order_fulfillments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_fulfillments FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_fulfillments TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.order_fulfillments FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_fulfillments FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_events FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_events TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_events FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.order_events FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.order_attachments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_attachments FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_attachments TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.order_attachments FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_attachments FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.invoices FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.invoices TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payments TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payment_allocations FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_allocations TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.payment_allocations FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.payment_allocations FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.referrals FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.referrals TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.referrals FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.referrals FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.customer_balance_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.customer_balance_entries FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customer_balance_entries TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.customer_balance_entries FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.customer_balance_entries FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.order_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_reviews FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_reviews TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_tickets FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_tickets TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_messages FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_messages TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.support_messages FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.support_messages FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.notifications FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.notification_devices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notification_devices FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notification_devices TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.notification_devices FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.notification_devices FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.staff_employment_terms ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.staff_employment_terms FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_employment_terms TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.staff_employment_terms FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.staff_employment_terms FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.staff_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.staff_documents FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staff_documents TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.staff_documents FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.staff_documents FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.attendance_records FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.attendance_records TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.attendance_records FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.attendance_records FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.leave_entitlements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.leave_entitlements FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.leave_entitlements TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.leave_entitlements FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.leave_entitlements FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.leave_requests FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.leave_requests TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.company_holidays FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.company_holidays TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.company_holidays FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.company_holidays FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.salary_statements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.salary_statements FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.salary_statements TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.salary_statements FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.salary_statements FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.salary_advances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.salary_advances FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.salary_advances TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.salary_advances FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.salary_advances FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.salary_advance_repayments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.salary_advance_repayments FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.salary_advance_repayments TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.salary_advance_repayments FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.salary_advance_repayments FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.inventory_items FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_items TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.inventory_movements FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_movements TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_movements FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.inventory_movements FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.expenses FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expenses TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.franchise_royalty_statements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.franchise_royalty_statements FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.franchise_royalty_statements TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.franchise_royalty_statements FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.franchise_royalty_statements FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.franchise_royalty_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.franchise_royalty_receipts FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.franchise_royalty_receipts TO service_role;

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.franchise_royalty_receipts FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON public.franchise_royalty_receipts FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.work_tasks FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_tasks TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.organization_settings FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_settings TO service_role;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER audit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION private.audit_record_change();

ALTER TABLE private.audit_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.audit_events FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.audit_events TO service_role;

CREATE TRIGGER reject_history_change BEFORE UPDATE OR DELETE ON private.audit_events FOR EACH ROW EXECUTE FUNCTION private.reject_history_change();

ALTER TABLE private.integration_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.integration_jobs FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.integration_jobs TO service_role;

ALTER TABLE private.handover_challenges ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.handover_challenges FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.handover_challenges TO service_role;

ALTER TABLE private.idempotency_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.idempotency_requests FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.idempotency_requests TO service_role;

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.staff_memberships FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.access_roles FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.access_role_permissions FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.catalog_items FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.branch_catalog_prices FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.order_fulfillments FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.order_attachments FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.staff_documents FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.customer_balance_entries FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE TRIGGER validate_record_relationships BEFORE INSERT OR UPDATE ON public.referrals FOR EACH ROW EXECUTE FUNCTION private.validate_record_relationships();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.customer_balance_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.payment_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.inventory_movements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.franchise_royalty_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.salary_advance_repayments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.expenses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.salary_statements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE CONSTRAINT TRIGGER validate_financial_totals AFTER INSERT OR UPDATE ON public.referrals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_financial_totals();

CREATE POLICY profiles_select_authorized ON public.profiles FOR SELECT TO authenticated USING (id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=profiles.id AND private.can_access_customer_branch(a.customer_id,a.branch_id)) OR EXISTS(SELECT 1 FROM public.staff_memberships s WHERE s.profile_id=profiles.id AND private.has_permission(s.branch_id,'staff','view')));

GRANT SELECT ON public.profiles TO authenticated;

CREATE POLICY profiles_update_authorized ON public.profiles FOR UPDATE TO authenticated USING (id=(SELECT private.current_profile_id())) WITH CHECK (id=(SELECT private.current_profile_id()));

GRANT UPDATE (full_name,email,avatar_path,alternate_phone_e164) ON public.profiles TO authenticated;

CREATE POLICY access_roles_select_authorized ON public.access_roles FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.staff_memberships s WHERE s.profile_id=(SELECT private.current_profile_id()) AND s.is_active) );

GRANT SELECT ON public.access_roles TO authenticated;

CREATE POLICY access_role_permissions_select_authorized ON public.access_role_permissions FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.staff_memberships s WHERE s.profile_id=(SELECT private.current_profile_id()) AND s.is_active));

GRANT SELECT ON public.access_role_permissions TO authenticated;

CREATE POLICY staff_memberships_select_authorized ON public.staff_memberships FOR SELECT TO authenticated USING (profile_id=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'staff_accounts','view') OR private.has_permission(branch_id,'staff','view'));

GRANT SELECT ON public.staff_memberships TO authenticated;

CREATE POLICY customer_branch_accounts_select_authorized ON public.customer_branch_accounts FOR SELECT TO authenticated USING (private.has_permission(branch_id,'customers','view'));

GRANT SELECT ON public.customer_branch_accounts TO authenticated;

CREATE POLICY customer_addresses_select_authorized ON public.customer_addresses FOR SELECT TO authenticated USING (customer_id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=customer_addresses.customer_id AND private.can_access_customer_branch(a.customer_id,a.branch_id)));

GRANT SELECT ON public.customer_addresses TO authenticated;

CREATE POLICY customer_addresses_insert_authorized ON public.customer_addresses FOR INSERT TO authenticated WITH CHECK (created_by=(SELECT private.current_profile_id()) AND updated_by=(SELECT private.current_profile_id()) AND (customer_id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=customer_addresses.customer_id AND private.can_access_customer_branch(a.customer_id,a.branch_id,'manage'))));

GRANT INSERT (customer_id,label,recipient_name,phone_e164,address_line,building,street,locality,city,state,postal_code,country_code,landmark,latitude,longitude,is_default,created_by,updated_by) ON public.customer_addresses TO authenticated;

CREATE POLICY customer_addresses_update_authorized ON public.customer_addresses FOR UPDATE TO authenticated USING (customer_id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=customer_addresses.customer_id AND private.can_access_customer_branch(a.customer_id,a.branch_id,'manage'))) WITH CHECK (updated_by=(SELECT private.current_profile_id()) AND (customer_id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.customer_branch_accounts a WHERE a.customer_id=customer_addresses.customer_id AND private.can_access_customer_branch(a.customer_id,a.branch_id,'manage'))));

GRANT UPDATE (label,recipient_name,phone_e164,address_line,building,street,locality,city,state,postal_code,country_code,landmark,latitude,longitude,is_default,archived_at,updated_by) ON public.customer_addresses TO authenticated;

CREATE POLICY user_preferences_select_authorized ON public.user_preferences FOR SELECT TO authenticated USING (profile_id=(SELECT private.current_profile_id()));

GRANT SELECT ON public.user_preferences TO authenticated;

CREATE POLICY user_preferences_insert_authorized ON public.user_preferences FOR INSERT TO authenticated WITH CHECK (profile_id=(SELECT private.current_profile_id()));

GRANT INSERT (profile_id,selected_branch_id,order_updates,offers,sms,whatsapp,email,push,locale,workspace_preferences) ON public.user_preferences TO authenticated;

CREATE POLICY user_preferences_update_authorized ON public.user_preferences FOR UPDATE TO authenticated USING (profile_id=(SELECT private.current_profile_id())) WITH CHECK (profile_id=(SELECT private.current_profile_id()));

GRANT UPDATE (selected_branch_id,order_updates,offers,sms,whatsapp,email,push,locale,workspace_preferences) ON public.user_preferences TO authenticated;

CREATE POLICY content_pages_select_authorized ON public.content_pages FOR SELECT TO anon, authenticated USING ((status='published' AND published_at<=now() AND (audience='public' OR EXISTS(SELECT 1 FROM public.staff_memberships s WHERE s.profile_id=(SELECT private.current_profile_id()) AND s.is_active))) OR private.has_permission(NULL,'content','view'));

GRANT SELECT ON public.content_pages TO anon, authenticated;

CREATE POLICY consent_events_select_authorized ON public.consent_events FOR SELECT TO authenticated USING (profile_id=(SELECT private.current_profile_id()) OR private.has_permission(NULL,'privacy','view'));

GRANT SELECT ON public.consent_events TO authenticated;

CREATE POLICY consent_events_insert_authorized ON public.consent_events FOR INSERT TO authenticated WITH CHECK (profile_id=(SELECT private.current_profile_id()) AND EXISTS(SELECT 1 FROM public.content_pages c WHERE c.id=consent_events.content_page_id AND c.status='published' AND c.published_at<=now() AND c.version::text=consent_events.document_version));

GRANT INSERT (profile_id,purpose,document_version,content_page_id,decision,source_application,request_id) ON public.consent_events TO authenticated;

CREATE POLICY privacy_requests_select_authorized ON public.privacy_requests FOR SELECT TO authenticated USING (profile_id=(SELECT private.current_profile_id()) OR private.has_permission(NULL,'privacy','view'));

GRANT SELECT ON public.privacy_requests TO authenticated;

CREATE POLICY cities_select_authorized ON public.cities FOR SELECT TO anon, authenticated USING (is_active OR private.has_permission(NULL,'branches','view'));

GRANT SELECT ON public.cities TO anon, authenticated;

CREATE POLICY branches_select_authorized ON public.branches FOR SELECT TO anon, authenticated USING (is_active OR private.has_permission(id,'branches','view'));

GRANT SELECT (id,created_at,updated_at,city_id,code,name,area,address,phone_e164,support_email,latitude,longitude,timezone,opening_hours,payment_policy,public_payment_qr_path,is_active,booking_horizon_days,dispatch_horizon_days) ON public.branches TO anon, authenticated;

CREATE POLICY branch_service_areas_select_authorized ON public.branch_service_areas FOR SELECT TO anon, authenticated USING ((is_active AND EXISTS(SELECT 1 FROM public.branches b WHERE b.id=branch_service_areas.branch_id AND b.is_active)) OR private.has_permission(branch_id,'branches','view'));

GRANT SELECT ON public.branch_service_areas TO anon, authenticated;

CREATE POLICY catalog_items_select_authorized ON public.catalog_items FOR SELECT TO anon, authenticated USING (is_active OR private.has_permission(NULL,'catalog','view'));

GRANT SELECT ON public.catalog_items TO anon, authenticated;

CREATE POLICY branch_catalog_prices_select_authorized ON public.branch_catalog_prices FOR SELECT TO anon, authenticated USING ((is_active AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now()) AND EXISTS(SELECT 1 FROM public.branches b WHERE b.id=branch_catalog_prices.branch_id AND b.is_active) AND EXISTS(SELECT 1 FROM public.catalog_items c WHERE c.id=branch_catalog_prices.catalog_item_id AND c.is_active)) OR private.has_permission(branch_id,'catalog','view'));

GRANT SELECT ON public.branch_catalog_prices TO anon, authenticated;

CREATE POLICY branch_booking_slots_select_authorized ON public.branch_booking_slots FOR SELECT TO anon, authenticated USING ((is_active AND ends_at>now() AND EXISTS(SELECT 1 FROM public.branches b WHERE b.id=branch_booking_slots.branch_id AND b.is_active)) OR private.has_permission(branch_id,'delivery','view'));

GRANT SELECT ON public.branch_booking_slots TO anon, authenticated;

CREATE POLICY coupons_select_authorized ON public.coupons FOR SELECT TO anon, authenticated USING ((is_active AND starts_at<=now() AND expires_at>now()) OR private.has_permission(NULL,'offers','view') OR EXISTS(SELECT 1 FROM public.coupon_scopes s WHERE s.coupon_id=coupons.id AND private.has_permission(s.branch_id,'offers','view')));

GRANT SELECT ON public.coupons TO anon, authenticated;

CREATE POLICY coupon_scopes_select_authorized ON public.coupon_scopes FOR SELECT TO anon, authenticated USING (private.is_public_coupon(coupon_id) OR private.has_permission(branch_id,'offers','view'));

GRANT SELECT ON public.coupon_scopes TO anon, authenticated;

CREATE POLICY orders_select_authorized ON public.orders FOR SELECT TO authenticated USING (private.can_read_order(id));

GRANT SELECT ON public.orders TO authenticated;

CREATE POLICY order_items_select_authorized ON public.order_items FOR SELECT TO authenticated USING (private.can_read_order(order_id));

GRANT SELECT ON public.order_items TO authenticated;

CREATE POLICY order_fulfillments_select_authorized ON public.order_fulfillments FOR SELECT TO authenticated USING (private.can_access_fulfillment(id) OR EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_fulfillments.order_id AND o.customer_id=(SELECT private.current_profile_id())) OR private.has_permission(branch_id,'orders','view'));

GRANT SELECT ON public.order_fulfillments TO authenticated;

CREATE POLICY order_events_select_authorized ON public.order_events FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_events.order_id AND ((visibility='customer' AND o.customer_id=(SELECT private.current_profile_id())) OR private.has_permission(o.branch_id,'orders','view') OR (visibility IN ('customer','assigned_staff') AND private.can_access_fulfillment(order_events.fulfillment_id)))));

GRANT SELECT ON public.order_events TO authenticated;

CREATE POLICY order_attachments_select_authorized ON public.order_attachments FOR SELECT TO authenticated USING (private.can_access_order_object(storage_path));

GRANT SELECT ON public.order_attachments TO authenticated;

CREATE POLICY order_attachments_insert_authorized ON public.order_attachments FOR INSERT TO authenticated WITH CHECK (uploaded_by=(SELECT private.current_profile_id()) AND status='pending' AND verified_at IS NULL AND fulfillment_id IS NOT NULL AND private.can_access_fulfillment(fulfillment_id,'manage'));

GRANT INSERT (id,order_id,fulfillment_id,uploaded_by,purpose,storage_path,original_filename,mime_type,size_bytes,sha256,captured_at,width,height,source) ON public.order_attachments TO authenticated;

CREATE POLICY invoices_select_authorized ON public.invoices FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.orders o WHERE o.id=invoices.order_id AND ((o.customer_id=(SELECT private.current_profile_id()) AND invoices.status='issued') OR private.has_permission(o.branch_id,'billing','view'))));

GRANT SELECT ON public.invoices TO authenticated;

CREATE POLICY payments_select_authorized ON public.payments FOR SELECT TO authenticated USING (private.can_read_payment(id));

GRANT SELECT ON public.payments TO authenticated;

CREATE POLICY payment_allocations_select_authorized ON public.payment_allocations FOR SELECT TO authenticated USING (private.can_read_payment(payment_id));

GRANT SELECT ON public.payment_allocations TO authenticated;

CREATE POLICY customer_balance_entries_select_authorized ON public.customer_balance_entries FOR SELECT TO authenticated USING (customer_id=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'wallet','view'));

GRANT SELECT ON public.customer_balance_entries TO authenticated;

CREATE POLICY referrals_select_authorized ON public.referrals FOR SELECT TO authenticated USING (referrer_id=(SELECT private.current_profile_id()) OR referred_customer_id=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'offers','view'));

GRANT SELECT (id,created_at,updated_at,code_snapshot,status,expected_reward_paise,qualified_at,rewarded_at,reward_destination) ON public.referrals TO authenticated;

CREATE POLICY order_reviews_select_authorized ON public.order_reviews FOR SELECT TO authenticated USING (customer_id=(SELECT private.current_profile_id()) OR EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_reviews.order_id AND private.has_permission(o.branch_id,'service_desk','view')));

GRANT SELECT ON public.order_reviews TO authenticated;

CREATE POLICY order_reviews_insert_authorized ON public.order_reviews FOR INSERT TO authenticated WITH CHECK (customer_id=(SELECT private.current_profile_id()) AND moderation_status='pending' AND moderated_by IS NULL AND response_text IS NULL AND responded_by IS NULL);

GRANT INSERT (order_id,customer_id,service_rating,delivery_rating,overall_rating,feedback) ON public.order_reviews TO authenticated;

CREATE POLICY support_tickets_select_authorized ON public.support_tickets FOR SELECT TO authenticated USING (requester_id=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'service_desk','view'));

GRANT SELECT ON public.support_tickets TO authenticated;

CREATE POLICY support_tickets_insert_authorized ON public.support_tickets FOR INSERT TO authenticated WITH CHECK (requester_id=(SELECT private.current_profile_id()) AND status='open' AND assigned_to IS NULL AND resolved_at IS NULL AND closed_at IS NULL AND ((order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.orders o WHERE o.id=support_tickets.order_id AND o.customer_id=(SELECT private.current_profile_id()) AND o.branch_id=support_tickets.branch_id)) OR private.is_active_staff((SELECT private.current_profile_id()),branch_id)));

GRANT INSERT (reference,requester_id,order_id,branch_id,category,subject,description,source_application) ON public.support_tickets TO authenticated;

CREATE POLICY support_messages_select_authorized ON public.support_messages FOR SELECT TO authenticated USING (private.can_access_ticket(ticket_id) AND (NOT is_internal OR EXISTS(SELECT 1 FROM public.support_tickets t WHERE t.id=support_messages.ticket_id AND private.has_permission(t.branch_id,'service_desk','view'))));

GRANT SELECT ON public.support_messages TO authenticated;

CREATE POLICY support_messages_insert_authorized ON public.support_messages FOR INSERT TO authenticated WITH CHECK (author_id=(SELECT private.current_profile_id()) AND ((NOT is_internal AND private.can_access_ticket(ticket_id)) OR private.can_access_ticket(ticket_id,'manage')));

GRANT INSERT (ticket_id,author_id,body,is_internal) ON public.support_messages TO authenticated;

CREATE POLICY notifications_select_authorized ON public.notifications FOR SELECT TO authenticated USING (recipient_id=(SELECT private.current_profile_id()));

GRANT SELECT ON public.notifications TO authenticated;

CREATE POLICY notifications_update_authorized ON public.notifications FOR UPDATE TO authenticated USING (recipient_id=(SELECT private.current_profile_id())) WITH CHECK (recipient_id=(SELECT private.current_profile_id()));

GRANT UPDATE (read_at,dismissed_at) ON public.notifications TO authenticated;

CREATE POLICY notification_devices_select_authorized ON public.notification_devices FOR SELECT TO authenticated USING (profile_id=(SELECT private.current_profile_id()));

GRANT SELECT ON public.notification_devices TO authenticated;

CREATE POLICY notification_devices_insert_authorized ON public.notification_devices FOR INSERT TO authenticated WITH CHECK (profile_id=(SELECT private.current_profile_id()));

GRANT INSERT (profile_id,application,installation_id,platform,push_provider,push_token,permission_status) ON public.notification_devices TO authenticated;

CREATE POLICY notification_devices_update_authorized ON public.notification_devices FOR UPDATE TO authenticated USING (profile_id=(SELECT private.current_profile_id())) WITH CHECK (profile_id=(SELECT private.current_profile_id()));

GRANT UPDATE (push_token,permission_status,last_seen_at,revoked_at) ON public.notification_devices TO authenticated;

CREATE POLICY staff_employment_terms_select_authorized ON public.staff_employment_terms FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'payroll'));

GRANT SELECT (id,created_at,updated_at,staff_id,branch_id,employee_code,joined_on,employment_status,base_salary_paise,effective_from,effective_until) ON public.staff_employment_terms TO authenticated;

CREATE POLICY staff_documents_select_authorized ON public.staff_documents FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'kyc'));

GRANT SELECT ON public.staff_documents TO authenticated;

CREATE POLICY staff_documents_insert_authorized ON public.staff_documents FOR INSERT TO authenticated WITH CHECK (staff_id=(SELECT private.current_profile_id()) AND private.is_active_staff(staff_id,branch_id) AND status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL);

GRANT INSERT (id,staff_id,branch_id,document_type,version,storage_path,original_filename,mime_type,size_bytes,sha256,source,supersedes_document_id) ON public.staff_documents TO authenticated;

CREATE POLICY attendance_records_select_authorized ON public.attendance_records FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'staff'));

GRANT SELECT ON public.attendance_records TO authenticated;

CREATE POLICY leave_entitlements_select_authorized ON public.leave_entitlements FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'staff'));

GRANT SELECT ON public.leave_entitlements TO authenticated;

CREATE POLICY leave_requests_select_authorized ON public.leave_requests FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'staff'));

GRANT SELECT ON public.leave_requests TO authenticated;

CREATE POLICY company_holidays_select_authorized ON public.company_holidays FOR SELECT TO authenticated USING (private.has_permission(branch_id,'staff','view') OR EXISTS(SELECT 1 FROM public.staff_memberships s WHERE s.profile_id=(SELECT private.current_profile_id()) AND s.is_active AND (company_holidays.branch_id IS NULL OR company_holidays.branch_id=s.branch_id)));

GRANT SELECT ON public.company_holidays TO authenticated;

CREATE POLICY salary_statements_select_authorized ON public.salary_statements FOR SELECT TO authenticated USING ((staff_id=(SELECT private.current_profile_id()) AND status IN ('published','paid')) OR private.has_permission(branch_id,'payroll','view'));

GRANT SELECT ON public.salary_statements TO authenticated;

CREATE POLICY salary_advances_select_authorized ON public.salary_advances FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'payroll'));

GRANT SELECT ON public.salary_advances TO authenticated;

CREATE POLICY salary_advance_repayments_select_authorized ON public.salary_advance_repayments FOR SELECT TO authenticated USING (private.can_access_staff_record(staff_id,branch_id,'payroll'));

GRANT SELECT ON public.salary_advance_repayments TO authenticated;

CREATE POLICY inventory_items_select_authorized ON public.inventory_items FOR SELECT TO authenticated USING (private.has_permission(branch_id,'inventory','view'));

GRANT SELECT ON public.inventory_items TO authenticated;

CREATE POLICY inventory_movements_select_authorized ON public.inventory_movements FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.inventory_items i WHERE i.id=inventory_movements.inventory_item_id AND private.has_permission(i.branch_id,'inventory','view')));

GRANT SELECT ON public.inventory_movements TO authenticated;

CREATE POLICY expenses_select_authorized ON public.expenses FOR SELECT TO authenticated USING (requested_by=(SELECT private.current_profile_id()) OR private.has_permission(branch_id,'expenses','view'));

GRANT SELECT ON public.expenses TO authenticated;

CREATE POLICY franchise_royalty_statements_select_authorized ON public.franchise_royalty_statements FOR SELECT TO authenticated USING (private.has_permission(branch_id,'franchise','view'));

GRANT SELECT ON public.franchise_royalty_statements TO authenticated;

CREATE POLICY franchise_royalty_receipts_select_authorized ON public.franchise_royalty_receipts FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.franchise_royalty_statements s WHERE s.id=franchise_royalty_receipts.statement_id AND private.has_permission(s.branch_id,'franchise','view')));

GRANT SELECT ON public.franchise_royalty_receipts TO authenticated;

CREATE POLICY work_tasks_select_authorized ON public.work_tasks FOR SELECT TO authenticated USING (private.has_permission(branch_id,'tasks','view'));

GRANT SELECT ON public.work_tasks TO authenticated;

CREATE POLICY work_tasks_insert_authorized ON public.work_tasks FOR INSERT TO authenticated WITH CHECK (created_by=(SELECT private.current_profile_id()) AND status='open' AND completed_by IS NULL AND completed_at IS NULL AND private.has_permission(branch_id,'tasks','manage'));

GRANT INSERT (branch_id,title,description,due_on,priority,assigned_to,created_by,order_id,customer_id) ON public.work_tasks TO authenticated;

CREATE POLICY work_tasks_update_authorized ON public.work_tasks FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'tasks','manage')) WITH CHECK (private.has_permission(branch_id,'tasks','manage') AND (status<>'completed' OR completed_by=(SELECT private.current_profile_id())));

GRANT UPDATE (title,description,due_on,priority,status,assigned_to,completed_by,completed_at) ON public.work_tasks TO authenticated;

CREATE POLICY organization_settings_select_authorized ON public.organization_settings FOR SELECT TO authenticated USING (private.has_permission(NULL,'settings','view'));

GRANT SELECT ON public.organization_settings TO authenticated;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.current_profile_id() TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.has_permission(uuid,text,text,text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.is_active_staff(uuid,uuid) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_customer_branch(uuid,uuid,text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_staff_record(uuid,uuid,text,text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_fulfillment(uuid,text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_read_order(uuid) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_read_payment(uuid) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_ticket(uuid,text) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_order_object(text,boolean) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.can_access_staff_object(text,boolean) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.is_public_coupon(uuid) TO authenticated, service_role;

GRANT USAGE ON SCHEMA private TO anon;

GRANT EXECUTE ON FUNCTION private.current_profile_id() TO anon;

GRANT EXECUTE ON FUNCTION private.has_permission(uuid,text,text,text) TO anon;

GRANT EXECUTE ON FUNCTION private.is_public_coupon(uuid) TO anon;

-- Configuration writes are scoped CRUD. Transactional financial/operational writes remain RPC-only.
CREATE POLICY cities_insert_configuration ON public.cities FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'branches','manage'));
CREATE POLICY cities_update_configuration ON public.cities FOR UPDATE TO authenticated USING (private.has_permission(NULL,'branches','manage')) WITH CHECK (private.has_permission(NULL,'branches','manage'));
GRANT INSERT(name,state,state_code,country_code,is_active),UPDATE(name,state,state_code,country_code,is_active) ON public.cities TO authenticated;
CREATE POLICY branches_insert_configuration ON public.branches FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'branches','manage'));
CREATE POLICY branches_update_configuration ON public.branches FOR UPDATE TO authenticated USING (private.has_permission(id,'branches','manage')) WITH CHECK (private.has_permission(id,'branches','manage'));
GRANT INSERT(city_id,code,name,area,address,phone_e164,support_email,latitude,longitude,timezone,opening_hours,payment_policy,public_payment_qr_path,is_active,ownership_type,manager_profile_id,manager_display_name,franchise_legal_name,royalty_rate_bps,gstin,opened_on,booking_horizon_days,dispatch_horizon_days),
 UPDATE(code,name,area,address,phone_e164,support_email,latitude,longitude,timezone,opening_hours,payment_policy,public_payment_qr_path,is_active,manager_profile_id,manager_display_name,franchise_legal_name,royalty_rate_bps,gstin,opened_on,booking_horizon_days,dispatch_horizon_days) ON public.branches TO authenticated;
CREATE POLICY branch_service_areas_insert_configuration ON public.branch_service_areas FOR INSERT TO authenticated WITH CHECK (private.has_permission(branch_id,'branches','manage'));
CREATE POLICY branch_service_areas_update_configuration ON public.branch_service_areas FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'branches','manage')) WITH CHECK (private.has_permission(branch_id,'branches','manage'));
GRANT INSERT(branch_id,name,postal_codes,boundary,is_active),UPDATE(name,postal_codes,boundary,is_active) ON public.branch_service_areas TO authenticated;
CREATE POLICY catalog_items_insert_configuration ON public.catalog_items FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'catalog','manage'));
CREATE POLICY catalog_items_update_configuration ON public.catalog_items FOR UPDATE TO authenticated USING (private.has_permission(NULL,'catalog','manage')) WITH CHECK (private.has_permission(NULL,'catalog','manage'));
GRANT INSERT(parent_id,code,kind,name,description,billing_unit,features,image_path,badge,sort_order,is_active),UPDATE(parent_id,name,description,features,image_path,badge,sort_order,is_active) ON public.catalog_items TO authenticated;
CREATE POLICY branch_catalog_prices_insert_configuration ON public.branch_catalog_prices FOR INSERT TO authenticated WITH CHECK (private.has_permission(branch_id,'catalog','manage'));
CREATE POLICY branch_catalog_prices_update_configuration ON public.branch_catalog_prices FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'catalog','manage')) WITH CHECK (private.has_permission(branch_id,'catalog','manage'));
GRANT INSERT(branch_id,catalog_item_id,unit_price_paise,minimum_quantity,turnaround_minutes,tax_rate_bps,effective_from,effective_until,is_active),UPDATE(effective_until,is_active) ON public.branch_catalog_prices TO authenticated;
CREATE POLICY branch_booking_slots_insert_configuration ON public.branch_booking_slots FOR INSERT TO authenticated WITH CHECK (private.has_permission(branch_id,'delivery','manage'));
CREATE POLICY branch_booking_slots_update_configuration ON public.branch_booking_slots FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'delivery','manage')) WITH CHECK (private.has_permission(branch_id,'delivery','manage'));
GRANT INSERT(branch_id,fulfillment_type,starts_at,ends_at,capacity,cutoff_at,is_express,is_active),UPDATE(capacity,cutoff_at,is_active) ON public.branch_booking_slots TO authenticated;
CREATE POLICY coupons_insert_configuration ON public.coupons FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'offers','manage'));
CREATE POLICY coupons_update_configuration ON public.coupons FOR UPDATE TO authenticated USING (private.has_permission(NULL,'offers','manage')) WITH CHECK (private.has_permission(NULL,'offers','manage'));
GRANT INSERT(code,title,starts_at,expires_at,discount_type,discount_amount_paise,discount_rate_bps,minimum_subtotal_paise,maximum_discount_paise,first_order_only,total_use_limit,per_customer_limit,application_mode,stacking_policy,is_active),UPDATE(title,expires_at,total_use_limit,is_active) ON public.coupons TO authenticated;
CREATE POLICY coupon_scopes_insert_configuration ON public.coupon_scopes FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'offers','manage'));
GRANT INSERT(coupon_id,branch_id,catalog_item_id) ON public.coupon_scopes TO authenticated;
CREATE POLICY content_pages_insert_editor ON public.content_pages FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'content','manage') AND status='draft' AND published_by IS NULL);
CREATE POLICY content_pages_update_editor ON public.content_pages FOR UPDATE TO authenticated USING (private.has_permission(NULL,'content','manage') AND status='draft') WITH CHECK (private.has_permission(NULL,'content','manage') AND (status<>'published' OR published_by=private.current_profile_id()));
GRANT INSERT(slug,locale,version,content_type,audience,title,body),UPDATE(title,body,status,published_at,published_by) ON public.content_pages TO authenticated;
CREATE POLICY leave_requests_insert_pending ON public.leave_requests FOR INSERT TO authenticated WITH CHECK (
  private.is_active_staff(staff_id,branch_id) AND (staff_id=private.current_profile_id() OR private.has_permission(branch_id,'staff','manage'))
  AND status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND cancelled_by IS NULL AND cancelled_at IS NULL);
GRANT INSERT(staff_id,branch_id,leave_type,starts_on,ends_on,requested_days,pay_treatment,reason) ON public.leave_requests TO authenticated;
CREATE POLICY salary_advances_insert_pending ON public.salary_advances FOR INSERT TO authenticated WITH CHECK (
  staff_id=private.current_profile_id() AND private.is_active_staff(staff_id,branch_id) AND status='pending' AND approved_amount_paise IS NULL AND reviewed_by IS NULL AND disbursed_at IS NULL);
GRANT INSERT(staff_id,branch_id,requested_amount_paise,repayment_months,reason) ON public.salary_advances TO authenticated;
CREATE POLICY staff_documents_update_reviewer ON public.staff_documents FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'kyc','approve') AND status='pending') WITH CHECK (
  private.has_permission(branch_id,'kyc','approve') AND status IN ('approved','rejected') AND reviewed_by=private.current_profile_id() AND reviewed_at IS NOT NULL AND (status<>'rejected' OR length(btrim(rejection_reason))>=3));
GRANT UPDATE(status,reviewed_by,reviewed_at,rejection_reason,review_note) ON public.staff_documents TO authenticated;
CREATE POLICY order_reviews_update_reviewer ON public.order_reviews FOR UPDATE TO authenticated
 USING (EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_reviews.order_id AND private.has_permission(o.branch_id,'service_desk','manage')))
 WITH CHECK (EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_reviews.order_id AND private.has_permission(o.branch_id,'service_desk','manage')) AND (responded_by IS NULL OR responded_by=private.current_profile_id()) AND (moderated_by IS NULL OR moderated_by=private.current_profile_id()));
GRANT UPDATE(moderation_status,moderated_by,response_text,responded_by,responded_at,response_visibility) ON public.order_reviews TO authenticated;
CREATE POLICY customer_branch_accounts_insert_staff ON public.customer_branch_accounts FOR INSERT TO authenticated WITH CHECK (private.has_permission(branch_id,'customers','manage') AND created_by=private.current_profile_id() AND credit_limit_paise IS NULL);
CREATE POLICY customer_branch_accounts_update_staff ON public.customer_branch_accounts FOR UPDATE TO authenticated USING (private.has_permission(branch_id,'customers','manage')) WITH CHECK (private.has_permission(branch_id,'customers','manage'));
GRANT INSERT(customer_id,branch_id,segment,status,joined_on,internal_notes,created_by),UPDATE(segment,status,internal_notes) ON public.customer_branch_accounts TO authenticated;
CREATE POLICY organization_settings_insert_configuration ON public.organization_settings FOR INSERT TO authenticated WITH CHECK (private.has_permission(NULL,'settings','manage') AND updated_by=private.current_profile_id());
CREATE POLICY organization_settings_update_configuration ON public.organization_settings FOR UPDATE TO authenticated USING (private.has_permission(NULL,'settings','manage')) WITH CHECK (private.has_permission(NULL,'settings','manage') AND updated_by=private.current_profile_id());
GRANT INSERT(singleton,business_name,operations_email,phone_e164,address,currency,timezone,invoice_footer_note,cancellation_refund_policy,referral_reward_destination,wallet_transfer_policy,updated_by),UPDATE(business_name,operations_email,phone_e164,address,invoice_footer_note,cancellation_refund_policy,referral_reward_destination,wallet_transfer_policy,updated_by) ON public.organization_settings TO authenticated;

CREATE FUNCTION private.protect_record_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE j jsonb=to_jsonb(OLD);
BEGIN
  IF TG_TABLE_NAME='payments' AND j->>'status'='succeeded' THEN
    RAISE EXCEPTION 'Successful payments cannot be deleted; record a refund' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='invoices' AND j->>'status'='issued' THEN
    RAISE EXCEPTION 'Issued invoices cannot be deleted; issue a correction' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='salary_statements' AND j->>'status' IN ('published','paid') THEN
    RAISE EXCEPTION 'Published payroll cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='expenses' AND j->>'status'='paid' THEN
    RAISE EXCEPTION 'Paid expenses cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='order_fulfillments' AND j->>'customer_verified_at' IS NOT NULL THEN
    RAISE EXCEPTION 'Verified handover history cannot be deleted' USING ERRCODE='23514';
  ELSIF TG_TABLE_NAME='access_roles' AND (j->>'is_system_protected')::boolean THEN
    RAISE EXCEPTION 'Protected role cannot be deleted' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.protect_record_delete() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.salary_statements FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.order_fulfillments FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE TRIGGER protect_record_delete BEFORE DELETE ON public.access_roles FOR EACH ROW EXECUTE FUNCTION private.protect_record_delete();
CREATE FUNCTION private.protect_last_access_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_data jsonb=to_jsonb(OLD); affected_profile uuid; was_admin boolean=false;
BEGIN
  IF TG_TABLE_NAME='staff_memberships' THEN
    affected_profile=(old_data->>'profile_id')::uuid;
    was_admin=coalesce((old_data->>'is_active')::boolean,false) AND old_data->>'branch_id' IS NULL
      AND EXISTS(SELECT 1 FROM public.access_roles r JOIN public.access_role_permissions g ON g.role_id=r.id
        WHERE r.id=(old_data->>'role_id')::uuid AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access');
  ELSIF TG_TABLE_NAME='profiles' THEN
    affected_profile=(old_data->>'id')::uuid;
    was_admin=old_data->>'status'='active' AND EXISTS(SELECT 1 FROM public.staff_memberships m JOIN public.access_roles r ON r.id=m.role_id
      JOIN public.access_role_permissions g ON g.role_id=r.id WHERE m.profile_id=affected_profile AND m.is_active AND m.branch_id IS NULL
      AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access');
  ELSIF TG_TABLE_NAME='access_role_permissions' THEN
    was_admin=old_data->>'module'='staff_accounts' AND old_data->>'action'='manage_access'
      AND EXISTS(SELECT 1 FROM public.access_roles r WHERE r.id=(old_data->>'role_id')::uuid AND r.is_system_protected);
  END IF;
  IF was_admin THEN
    PERFORM 1 FROM public.access_roles r WHERE r.is_system_protected ORDER BY r.id FOR UPDATE;
    IF NOT EXISTS(SELECT 1 FROM public.staff_memberships m JOIN public.profiles p ON p.id=m.profile_id
      JOIN public.access_roles r ON r.id=m.role_id JOIN public.access_role_permissions g ON g.role_id=r.id
      WHERE m.branch_id IS NULL AND m.is_active AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
      AND p.status='active' AND p.auth_user_id IS NOT NULL AND p.merged_into_profile_id IS NULL
      AND r.status='active' AND r.is_system_protected AND g.module='staff_accounts' AND g.action='manage_access') THEN
      RAISE EXCEPTION 'Cannot remove the last active access administrator' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.protect_last_access_admin() FROM PUBLIC,anon,authenticated;
CREATE CONSTRAINT TRIGGER protect_last_access_admin AFTER UPDATE OR DELETE ON public.staff_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.protect_last_access_admin();
CREATE CONSTRAINT TRIGGER protect_last_access_admin AFTER UPDATE OR DELETE ON public.profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.protect_last_access_admin();
CREATE CONSTRAINT TRIGGER protect_last_access_admin AFTER UPDATE OR DELETE ON public.access_role_permissions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.protect_last_access_admin();

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES
  ('public-assets','public-assets',true,5242880,ARRAY['image/jpeg','image/png','image/webp']),
  ('order-evidence','order-evidence',false,10485760,ARRAY['image/jpeg','image/png','image/webp']),
  ('staff-documents','staff-documents',false,10485760,ARRAY['image/jpeg','image/png','application/pdf']);
CREATE POLICY public_assets_select_published ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='public-assets');
CREATE POLICY public_assets_insert_editor ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='public-assets' AND private.has_permission(NULL,'content','manage') AND lower(name) ~ '\.(jpg|jpeg|png|webp)$' AND name !~ '(^|/)\.\.(/|$)');
CREATE POLICY public_assets_update_editor ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id='public-assets' AND private.has_permission(NULL,'content','manage'))
  WITH CHECK (bucket_id='public-assets' AND private.has_permission(NULL,'content','manage') AND lower(name) ~ '\.(jpg|jpeg|png|webp)$' AND name !~ '(^|/)\.\.(/|$)');
CREATE POLICY public_assets_delete_editor ON storage.objects FOR DELETE TO authenticated USING (bucket_id='public-assets' AND private.has_permission(NULL,'content','manage'));
CREATE POLICY order_evidence_select_authorized ON storage.objects FOR SELECT TO authenticated USING (bucket_id='order-evidence' AND private.can_access_order_object(name));
CREATE POLICY order_evidence_insert_assigned ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='order-evidence' AND private.can_access_order_object(name,true));
CREATE POLICY staff_documents_select_authorized ON storage.objects FOR SELECT TO authenticated USING (bucket_id='staff-documents' AND private.can_access_staff_object(name));
CREATE POLICY staff_documents_insert_owner ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='staff-documents' AND private.can_access_staff_object(name,true));
-- Private submitted objects have no client UPDATE/DELETE policy, including upsert.
COMMIT;
