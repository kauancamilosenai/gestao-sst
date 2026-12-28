CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS drive_document_validity_rules (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  rules jsonb NOT NULL DEFAULT '[{"name":"Ficha Registro","number":"1","months":0},{"name":"Ordem de Serviço","number":"2","months":12},{"name":"ASO","number":"3","months":12},{"name":"Ficha de EPI","number":"4","months":6},{"name":"Termo de Uniforme","number":"5","months":12},{"name":"NR18","number":"8","months":12},{"name":"Outras","number":"N/A","months":24}]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'viewer',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'viewer';
ALTER TABLE app_users ALTER COLUMN role SET DEFAULT 'viewer';
DO $$
DECLARE role_constraint text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO role_constraint
  FROM pg_constraint
  WHERE conrelid='app_users'::regclass AND conname='app_users_role_check';
  IF role_constraint IS NULL OR role_constraint NOT LIKE '%manager%' OR role_constraint NOT LIKE '%viewer%' THEN
    ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
    UPDATE app_users SET role='manager' WHERE role='user';
    ALTER TABLE app_users ADD CONSTRAINT app_users_role_check CHECK (role IN ('admin', 'manager', 'viewer'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS app_users_email_lower_idx ON app_users (lower(email));

CREATE TABLE IF NOT EXISTS app_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_sessions_expiry_idx ON app_sessions(expires_at);

CREATE TABLE IF NOT EXISTS contractors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  cnpj text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  ignored boolean NOT NULL DEFAULT false,
  created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS created_by_name text;
ALTER TABLE contractors ADD COLUMN IF NOT EXISTS ignored boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contractor_id uuid REFERENCES contractors(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  job_title text NOT NULL DEFAULT '',
  birth_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS created_by_name text;
CREATE INDEX IF NOT EXISTS employees_contractor_idx ON employees(contractor_id);
CREATE INDEX IF NOT EXISTS employees_name_idx ON employees USING gin (to_tsvector('simple', full_name));

CREATE TABLE IF NOT EXISTS inspection_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  contractor_id uuid REFERENCES contractors(id) ON DELETE SET NULL,
  work_name text NOT NULL,
  work_folder_id text,
  sub_work_name text NOT NULL DEFAULT '',
  sub_work_folder_id text,
  location text NOT NULL DEFAULT '',
  inspected_on date NOT NULL,
  start_time time NOT NULL DEFAULT '08:00',
  description text NOT NULL,
  observations text NOT NULL DEFAULT '',
  responsible_name text NOT NULL,
  stages text[] NOT NULL DEFAULT '{}',
  created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS start_time time NOT NULL DEFAULT '08:00';
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS work_folder_id text;
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS sub_work_name text NOT NULL DEFAULT '';
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS sub_work_folder_id text;
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
ALTER TABLE inspection_reports ADD COLUMN IF NOT EXISTS stages text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS inspection_reports_date_idx ON inspection_reports(inspected_on DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS inspection_reports_contractor_idx ON inspection_reports(contractor_id, inspected_on DESC);
CREATE INDEX IF NOT EXISTS inspection_reports_work_idx ON inspection_reports(work_folder_id, inspected_on DESC);

CREATE TABLE IF NOT EXISTS employee_contractor_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  contractor_id uuid NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  started_on date NOT NULL DEFAULT CURRENT_DATE,
  ended_on date,
  created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_by_name text,
  CHECK (ended_on IS NULL OR ended_on >= started_on)
);
ALTER TABLE employee_contractor_history ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE employee_contractor_history ADD COLUMN IF NOT EXISTS created_by_name text;
CREATE UNIQUE INDEX IF NOT EXISTS employee_one_current_contractor
  ON employee_contractor_history(employee_id) WHERE ended_on IS NULL;

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  document_type text NOT NULL,
  issue_date date NOT NULL,
  expires_on date NOT NULL,
  manual_expiry boolean NOT NULL DEFAULT false,
  is_training boolean NOT NULL DEFAULT false,
  created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_on >= issue_date)
);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS created_by_name text;
CREATE INDEX IF NOT EXISTS documents_employee_expiry_idx ON documents(employee_id, expires_on);
CREATE INDEX IF NOT EXISTS documents_issue_date_idx ON documents(issue_date) WHERE is_training;

CREATE TABLE IF NOT EXISTS google_drive_connection (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  refresh_token text NOT NULL,
  account_email text,
  connected_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS google_gmail_connection (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  refresh_token text NOT NULL,
  account_email text,
  connected_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE google_gmail_connection ADD COLUMN IF NOT EXISTS account_email text;

CREATE TABLE IF NOT EXISTS google_gmail_user_connections (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  refresh_token text NOT NULL,
  account_email text,
  connected_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO google_gmail_user_connections(user_id,refresh_token,account_email,connected_at)
SELECT connected_by_user_id,refresh_token,account_email,connected_at
FROM google_gmail_connection WHERE connected_by_user_id IS NOT NULL
ON CONFLICT(user_id) DO NOTHING;
DELETE FROM google_gmail_connection;

CREATE TABLE IF NOT EXISTS email_notification_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  recipients text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL DEFAULT 'Documentos próximos do vencimento',
  intro text NOT NULL DEFAULT 'Olá, equipe. Segue o resumo de documentos que precisam de acompanhamento.',
  days_before integer NOT NULL DEFAULT 60 CHECK (days_before IN (7, 14, 30, 60, 90)),
  frequency text NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('daily', 'weekly')),
  send_time time NOT NULL DEFAULT TIME '09:00',
  disabled_days smallint[] NOT NULL DEFAULT ARRAY[0,6]::smallint[] CHECK (disabled_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE email_notification_settings ADD COLUMN IF NOT EXISTS send_time time NOT NULL DEFAULT TIME '09:00';
ALTER TABLE email_notification_settings ADD COLUMN IF NOT EXISTS disabled_days smallint[] NOT NULL DEFAULT ARRAY[0,6]::smallint[];
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='email_notification_settings'::regclass AND conname='email_notification_settings_disabled_days_check'
  ) THEN
    ALTER TABLE email_notification_settings ADD CONSTRAINT email_notification_settings_disabled_days_check
      CHECK (disabled_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS email_notification_runs (
  period_key text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  document_count integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(4182, hashtext('email_notification_settings_constraints'));

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='email_notification_settings'::regclass
      AND conname='email_notification_settings_days_before_check'
      AND (position('7' in pg_get_constraintdef(oid))=0 OR position('14' in pg_get_constraintdef(oid))=0)
  ) THEN
    ALTER TABLE email_notification_settings DROP CONSTRAINT email_notification_settings_days_before_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='email_notification_settings'::regclass AND conname='email_notification_settings_days_before_check'
  ) THEN
    ALTER TABLE email_notification_settings ADD CONSTRAINT email_notification_settings_days_before_check CHECK (days_before IN (7, 14, 30, 60, 90));
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='email_notification_settings'::regclass
      AND conname='email_notification_settings_frequency_check'
      AND (position('daily' in pg_get_constraintdef(oid))=0 OR position('weekly' in pg_get_constraintdef(oid))=0 OR position('biweekly' in pg_get_constraintdef(oid))>0)
  ) THEN
    ALTER TABLE email_notification_settings DROP CONSTRAINT email_notification_settings_frequency_check;
  END IF;
  UPDATE email_notification_settings SET frequency='weekly' WHERE frequency='biweekly';
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='email_notification_settings'::regclass AND conname='email_notification_settings_frequency_check'
  ) THEN
    ALTER TABLE email_notification_settings ADD CONSTRAINT email_notification_settings_frequency_check CHECK (frequency IN ('daily', 'weekly'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS google_drive_contractor_folders (
  contractor_folder_id text PRIMARY KEY,
  ignored boolean NOT NULL DEFAULT false,
  active_folder_id text,
  active_folder_name text,
  inactive_folder_id text,
  inactive_folder_name text,
  work_count integer NOT NULL DEFAULT 1 CHECK (work_count BETWEEN 1 AND 4),
  work_folders jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(work_folders) = 'array'),
  updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((active_folder_id IS NULL) = (active_folder_name IS NULL)),
  CHECK ((inactive_folder_id IS NULL) = (inactive_folder_name IS NULL))
);
CREATE TABLE IF NOT EXISTS google_drive_work_folders (
  work_folder_id text PRIMARY KEY,
  ignored boolean NOT NULL DEFAULT false,
  work_count integer NOT NULL DEFAULT 1 CHECK (work_count BETWEEN 1 AND 4),
  work_folders jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(work_folders) = 'array'),
  updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE google_drive_work_folders ADD COLUMN IF NOT EXISTS work_count integer NOT NULL DEFAULT 1 CHECK (work_count BETWEEN 1 AND 4);
ALTER TABLE google_drive_work_folders ADD COLUMN IF NOT EXISTS work_folders jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(work_folders) = 'array');
CREATE TABLE IF NOT EXISTS google_drive_contractor_validity_rules (
  contractor_folder_id text PRIMARY KEY,
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE google_drive_contractor_folders ADD COLUMN IF NOT EXISTS work_count integer NOT NULL DEFAULT 1 CHECK (work_count BETWEEN 1 AND 4);
ALTER TABLE google_drive_contractor_folders ADD COLUMN IF NOT EXISTS work_folders jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(work_folders) = 'array');
ALTER TABLE google_drive_contractor_folders ADD COLUMN IF NOT EXISTS ignored boolean NOT NULL DEFAULT false;
UPDATE google_drive_contractor_folders
SET work_folders=jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
  'index',1,'folderId',contractor_folder_id,'folderName','Pasta da empreiteira',
  'activeFolderId',active_folder_id,'activeFolderName',active_folder_name,
  'inactiveFolderId',inactive_folder_id,'inactiveFolderName',inactive_folder_name
)))
WHERE work_count=1 AND work_folders='[]'::jsonb AND (active_folder_id IS NOT NULL OR inactive_folder_id IS NOT NULL);
UPDATE google_drive_contractor_folders AS c
SET work_folders=COALESCE((
  SELECT jsonb_agg(CASE WHEN COALESCE((work->>'index')::integer,0)=1 THEN work || jsonb_strip_nulls(jsonb_build_object(
    'folderId',CASE WHEN work?'folderId' THEN work->'folderId' ELSE to_jsonb(c.contractor_folder_id) END,
    'folderName',CASE WHEN work?'folderName' THEN work->'folderName' ELSE to_jsonb('Pasta da empreiteira'::text) END,
    'activeFolderId',CASE WHEN work?'activeFolderId' THEN work->'activeFolderId' ELSE to_jsonb(c.active_folder_id) END,
    'activeFolderName',CASE WHEN work?'activeFolderName' THEN work->'activeFolderName' ELSE to_jsonb(c.active_folder_name) END,
    'inactiveFolderId',CASE WHEN work?'inactiveFolderId' THEN work->'inactiveFolderId' ELSE to_jsonb(c.inactive_folder_id) END,
    'inactiveFolderName',CASE WHEN work?'inactiveFolderName' THEN work->'inactiveFolderName' ELSE to_jsonb(c.inactive_folder_name) END
  )) ELSE work END)
  FROM jsonb_array_elements(c.work_folders) AS item(work)
), '[]'::jsonb)
WHERE work_count=1 AND work_folders<>'[]'::jsonb AND (active_folder_id IS NOT NULL OR inactive_folder_id IS NOT NULL);

CREATE TABLE IF NOT EXISTS google_drive_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scope text NOT NULL,
  expires_at timestamptz NOT NULL
);
ALTER TABLE google_drive_oauth_states ADD COLUMN IF NOT EXISTS scope text;
DELETE FROM google_drive_oauth_states WHERE scope IS NULL;
ALTER TABLE google_drive_oauth_states ALTER COLUMN scope SET NOT NULL;
CREATE INDEX IF NOT EXISTS google_drive_oauth_states_expiry_idx ON google_drive_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_name text;
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log(entity_type, entity_id, created_at DESC);

