-- Migration 0002: Core tables (showrooms, sequences, staff_profiles, company_settings, product_templates, customers)
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- 1. Showrooms
CREATE TABLE public.showrooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,6}$'),
  name text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  address text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  monthly_target numeric(12,2) CHECK (monthly_target IS NULL OR monthly_target >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_showrooms_updated_at
  BEFORE UPDATE ON public.showrooms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Showroom Sequences (concurrency-safe per-showroom counters)
CREATE TABLE public.showroom_sequences (
  showroom_id uuid PRIMARY KEY REFERENCES public.showrooms(id) ON DELETE CASCADE,
  next_invoice_seq integer NOT NULL DEFAULT 1 CHECK (next_invoice_seq >= 1),
  next_receipt_seq integer NOT NULL DEFAULT 1 CHECK (next_receipt_seq >= 1),
  next_warranty_seq integer NOT NULL DEFAULT 1 CHECK (next_warranty_seq >= 1),
  next_complaint_seq integer NOT NULL DEFAULT 1 CHECK (next_complaint_seq >= 1),
  next_service_seq integer NOT NULL DEFAULT 1 CHECK (next_service_seq >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_showroom_sequences_updated_at
  BEFORE UPDATE ON public.showroom_sequences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically initialize showroom_sequences when a showroom is created
CREATE OR REPLACE FUNCTION public.init_showroom_sequence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.showroom_sequences (showroom_id)
  VALUES (NEW.id)
  ON CONFLICT (showroom_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_showrooms_init_sequence
  AFTER INSERT ON public.showrooms
  FOR EACH ROW EXECUTE FUNCTION public.init_showroom_sequence();

-- 3. Staff Profiles & Roles (credentials live exclusively in auth.users)
CREATE TABLE public.staff_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  initials text NOT NULL,
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  login_email text NOT NULL UNIQUE CHECK (login_email = lower(login_email)),
  role text NOT NULL CHECK (role IN ('admin', 'staff')),
  role_title text NOT NULL,
  showroom_id uuid REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  last_login_at timestamptz,
  password_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_staff_requires_showroom CHECK (role = 'admin' OR showroom_id IS NOT NULL)
);

CREATE TRIGGER trg_staff_profiles_updated_at
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Company Settings (singleton)
CREATE TABLE public.company_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name text NOT NULL,
  tagline text NOT NULL,
  default_vat_rate numeric(5,2) NOT NULL DEFAULT 7.50 CHECK (default_vat_rate >= 0),
  head_office_phone text NOT NULL,
  head_office_email text NOT NULL,
  terms_version text NOT NULL,
  terms_body jsonb NOT NULL DEFAULT '{}'::jsonb,
  warranty_note text NOT NULL,
  updated_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_company_settings_updated_at
  BEFORE UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Shared Product Catalogue
CREATE TABLE public.product_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('bed', 'sofa', 'other')),
  other_category text CHECK (
    other_category IS NULL
    OR other_category IN ('Dining Table', 'Almirah', 'Dressing Table', 'Other Furniture')
  ),
  name text NOT NULL,
  product_type text NOT NULL,
  dimensions text NOT NULL DEFAULT '',
  material text NOT NULL DEFAULT '',
  default_fabric text NOT NULL DEFAULT '',
  base_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_price >= 0),
  warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_product_template_other_cat CHECK (
    (category = 'other' AND other_category IS NOT NULL)
    OR (category IN ('bed', 'sofa') AND other_category IS NULL)
  )
);

CREATE TRIGGER trg_product_templates_updated_at
  BEFORE UPDATE ON public.product_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Shared Customers (shared across all showrooms; allows family/shared normalized_phone)
CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL,
  normalized_phone text,
  address text NOT NULL DEFAULT '',
  email text,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
