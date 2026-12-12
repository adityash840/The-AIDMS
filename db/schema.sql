-- AiDMS schema (SQLite via node:sqlite). JSON columns are stored as TEXT.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Dealership people (used by the coordinator agent for hand-offs + load balancing)
CREATE TABLE IF NOT EXISTS staff (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL,  -- SALES | SERVICE_ADVISOR | MECHANIC | MANAGER | ACCOUNTS
  languages   TEXT NOT NULL DEFAULT '["en"]',
  skills      TEXT NOT NULL DEFAULT '[]',   -- EV, premium, finance, PDI, ...
  bay         TEXT,
  phone       TEXT,
  active      INTEGER NOT NULL DEFAULT 1
);

-- 3D models + hotspot positions (filled with the click-to-place tool)
CREATE TABLE IF NOT EXISTS model3d (
  id           TEXT PRIMARY KEY,
  brand        TEXT NOT NULL,
  model_name   TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,              -- MOTORCYCLE | SCOOTER | EV_SCOOTER
  glb_path     TEXT NOT NULL,              -- /models/<id>.glb
  scale        REAL NOT NULL DEFAULT 1,
  rotation_y   REAL NOT NULL DEFAULT 0,
  hotspots     TEXT NOT NULL DEFAULT '{}', -- {"front_brake":[x,y,z], ...}
  credit       TEXT,
  licence_url  TEXT
);

-- ---------- SALES ----------
CREATE TABLE IF NOT EXISTS stock_vehicles (
  id           TEXT PRIMARY KEY,
  vin          TEXT NOT NULL UNIQUE,
  brand        TEXT NOT NULL,
  model        TEXT NOT NULL,
  variant      TEXT,
  vehicle_type TEXT NOT NULL,
  fuel_type    TEXT NOT NULL,              -- PETROL | ELECTRIC
  color        TEXT NOT NULL,
  engine_cc    INTEGER,
  price        INTEGER NOT NULL,           -- ex-showroom, INR
  cost         INTEGER NOT NULL,           -- dealer cost, INR
  arrived_at   TEXT NOT NULL,
  mfg_date     TEXT,                       -- date of manufacture (the RC shows month/year)
  status       TEXT NOT NULL DEFAULT 'IN_STOCK', -- IN_TRANSIT | IN_STOCK | RESERVED | SOLD
  sold_at      TEXT,
  po_id        TEXT,
  model3d_id   TEXT REFERENCES model3d(id)
);

CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  email      TEXT,
  city       TEXT,
  language   TEXT NOT NULL DEFAULT 'en',  -- en | hi | mr | kn | ta | te | gu | bn (see lib/i18n)
  persona    TEXT,                        -- student | commuter | delivery | family | enthusiast
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id               TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL REFERENCES customers(id),
  stock_vehicle_id TEXT REFERENCES stock_vehicles(id),
  assigned_to      TEXT REFERENCES staff(id),
  interest         TEXT NOT NULL DEFAULT '{}', -- {vehicleType,fuel,brands,colors,usage,monthlyKm}
  budget           INTEGER,
  source           TEXT NOT NULL,  -- WALK_IN | VOICE | PHONE | MATCHMAKING | WEBSITE
  stage            TEXT NOT NULL,  -- NEW | CONTACTED | TEST_RIDE | NEGOTIATION | WON | LOST
  lost_reason      TEXT,
  score            INTEGER,
  temperature      TEXT,           -- HOT | WARM | COLD
  ai_summary       TEXT,
  next_action      TEXT,
  notes            TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interactions (
  id         TEXT PRIMARY KEY,
  lead_id    TEXT NOT NULL REFERENCES leads(id),
  type       TEXT NOT NULL,  -- CALL | WHATSAPP | VISIT | NOTE | VOICE
  content    TEXT NOT NULL,
  sentiment  TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appointments (
  id               TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL REFERENCES customers(id),
  lead_id          TEXT REFERENCES leads(id),
  type             TEXT NOT NULL,  -- TEST_RIDE | SERVICE
  stock_vehicle_id TEXT REFERENCES stock_vehicles(id),
  staff_id         TEXT REFERENCES staff(id),
  scheduled_at     TEXT NOT NULL,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'SCHEDULED'
);

-- ---------- SERVICE ----------
CREATE TABLE IF NOT EXISTS owned_vehicles (
  id             TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL REFERENCES customers(id),
  reg_no         TEXT NOT NULL UNIQUE,
  vin            TEXT NOT NULL,
  brand          TEXT NOT NULL,
  model          TEXT NOT NULL,
  vehicle_type   TEXT NOT NULL,
  fuel_type      TEXT NOT NULL,
  year           INTEGER NOT NULL,
  km             INTEGER NOT NULL,
  monthly_km     INTEGER,
  kmpl           REAL,
  battery_soh    INTEGER,
  purchase_date  TEXT NOT NULL,
  warranty_until TEXT NOT NULL,
  model3d_id     TEXT REFERENCES model3d(id)
);

-- Past completed work, used by the fairness check + dispute triage
CREATE TABLE IF NOT EXISTS service_history (
  id               TEXT PRIMARY KEY,
  owned_vehicle_id TEXT NOT NULL REFERENCES owned_vehicles(id),
  date             TEXT NOT NULL,
  km               INTEGER NOT NULL,
  part_no          TEXT,
  labour_code      TEXT,
  description      TEXT NOT NULL,
  amount           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS labour_ops (
  code         TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  system       TEXT NOT NULL,
  vehicle_type TEXT NOT NULL DEFAULT '*',
  std_hrs      REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS parts (
  id                TEXT PRIMARY KEY,
  part_no           TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  system            TEXT NOT NULL,
  brand             TEXT NOT NULL DEFAULT '*',
  vehicle_type      TEXT NOT NULL DEFAULT '*',
  labour_code       TEXT REFERENCES labour_ops(code),
  oem_list_price    INTEGER NOT NULL,
  price             INTEGER NOT NULL,
  aftermarket_price INTEGER,
  stock             INTEGER NOT NULL DEFAULT 0,
  reorder_level     INTEGER NOT NULL DEFAULT 5,
  tax_rate          REAL NOT NULL DEFAULT 18
);

CREATE TABLE IF NOT EXISTS accessories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  category   TEXT NOT NULL,  -- GEAR | ADDON | PLAN
  price      INTEGER NOT NULL,
  compatible TEXT NOT NULL DEFAULT '["*"]', -- vehicle types
  tags       TEXT NOT NULL DEFAULT '[]',    -- monsoon, delivery, new-rider, ...
  fit_mins   INTEGER NOT NULL DEFAULT 0,
  tax_rate   REAL NOT NULL DEFAULT 18,
  image_url  TEXT
);

CREATE TABLE IF NOT EXISTS free_service_policies (
  brand        TEXT NOT NULL,
  service_no   INTEGER NOT NULL,
  km_limit     INTEGER NOT NULL,
  days_limit   INTEGER NOT NULL,
  covers_labour INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (brand, service_no)
);

CREATE TABLE IF NOT EXISTS service_visits (
  id               TEXT PRIMARY KEY,
  owned_vehicle_id TEXT NOT NULL REFERENCES owned_vehicles(id),
  type             TEXT NOT NULL,  -- FREE | PAID | REPAIR | WARRANTY
  free_service_no  INTEGER,
  km               INTEGER NOT NULL,
  complaint        TEXT,
  status           TEXT NOT NULL,  -- ARRIVED | INSPECTING | AWAITING_APPROVAL | APPROVED | IN_PROGRESS | READY | DELIVERED
  health_score     INTEGER,
  approval_token   TEXT UNIQUE,
  advisor_id       TEXT REFERENCES staff(id),
  mechanic_id      TEXT REFERENCES staff(id),
  created_at       TEXT NOT NULL,
  approved_at      TEXT
);

CREATE TABLE IF NOT EXISTS findings (
  id                   TEXT PRIMARY KEY,
  visit_id             TEXT NOT NULL REFERENCES service_visits(id),
  system               TEXT NOT NULL,
  hotspot_key          TEXT,
  title                TEXT NOT NULL,
  mechanic_note        TEXT,
  severity             TEXT NOT NULL,  -- CRITICAL | HIGH | MEDIUM | LOW
  rank_score           REAL NOT NULL DEFAULT 0,
  customer_explanation TEXT,
  translations         TEXT NOT NULL DEFAULT '{}', -- {"mr":{"title","explanation","risk"}, "hi":{...}}
  risk_if_skipped      TEXT,
  cost_if_delayed      TEXT,
  part_nos             TEXT NOT NULL DEFAULT '[]',
  labour_code          TEXT,
  coverage             TEXT NOT NULL DEFAULT 'PAID', -- FREE | PAID | WARRANTY
  removed              INTEGER NOT NULL DEFAULT 0,   -- advisor removed this item from the quote
  photo_url            TEXT,
  created_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id          TEXT PRIMARY KEY,
  visit_id    TEXT NOT NULL REFERENCES service_visits(id),
  version     INTEGER NOT NULL,
  status      TEXT NOT NULL,  -- DRAFT | SENT | APPROVED | DECLINED | SUPERSEDED
  valid_until TEXT NOT NULL,
  gross       INTEGER NOT NULL DEFAULT 0,  -- full value incl. tax
  covered     INTEGER NOT NULL DEFAULT 0,  -- free service + warranty deductions
  payable     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quote_lines (
  id                  TEXT PRIMARY KEY,
  quote_id            TEXT NOT NULL REFERENCES quotes(id),
  finding_id          TEXT REFERENCES findings(id),
  accessory_id        TEXT REFERENCES accessories(id),
  kind                TEXT NOT NULL,  -- PART | LABOUR | CONSUMABLE | ACCESSORY
  description         TEXT NOT NULL,
  part_no             TEXT,
  qty                 REAL NOT NULL DEFAULT 1,
  unit_price          INTEGER NOT NULL DEFAULT 0,
  oem_list_price      INTEGER,
  labour_hrs          REAL,
  std_labour_hrs      REAL,
  labour_rate         INTEGER,
  tax_rate            REAL NOT NULL DEFAULT 18,
  tax_amount          INTEGER NOT NULL DEFAULT 0,
  line_total          INTEGER NOT NULL DEFAULT 0, -- incl. tax
  coverage            TEXT NOT NULL DEFAULT 'PAID',
  is_aftermarket      INTEGER NOT NULL DEFAULT 0,
  fairness_flag       TEXT,          -- OK | ABOVE_LIST | ABOVE_STD_TIME | RECENTLY_DONE
  fairness_note       TEXT,
  decision            TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | DECLINED
  ai_reason           TEXT
);

CREATE TABLE IF NOT EXISTS quote_revisions (
  id           TEXT PRIMARY KEY,
  quote_id     TEXT NOT NULL REFERENCES quotes(id),
  from_version INTEGER NOT NULL,
  to_version   INTEGER NOT NULL,
  diff         TEXT NOT NULL,
  reason       TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS disputes (
  id               TEXT PRIMARY KEY,
  quote_id         TEXT NOT NULL REFERENCES quotes(id),
  quote_line_id    TEXT REFERENCES quote_lines(id),
  reason           TEXT NOT NULL,  -- PRICE_HIGH | NOT_NEEDED | DIDNT_ASK | UNCLEAR | OTHER
  comment          TEXT,
  ai_verdict       TEXT,           -- VALID | PARTIAL | NOT_VALID
  ai_evidence      TEXT,
  suggested_action TEXT,
  draft_reply      TEXT,
  status           TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | UNDER_REVIEW | RESOLVED
  sla_due_at       TEXT NOT NULL,
  resolution       TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_cards (
  id         TEXT PRIMARY KEY,
  visit_id   TEXT NOT NULL UNIQUE REFERENCES service_visits(id),
  number     TEXT NOT NULL UNIQUE,
  technician TEXT,
  eta        TEXT,
  total      INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'OPEN',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS warranty_claims (
  id         TEXT PRIMARY KEY,
  finding_id TEXT NOT NULL REFERENCES findings(id),
  visit_id   TEXT NOT NULL REFERENCES service_visits(id),
  complaint  TEXT,
  cause      TEXT,
  correction TEXT,
  risk_score INTEGER,
  issues     TEXT NOT NULL DEFAULT '[]',
  status     TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | SUBMITTED | APPROVED | REJECTED
  created_at TEXT NOT NULL
);

-- Cache of LLM results so the demo never waits twice (and survives API outages)
CREATE TABLE IF NOT EXISTS ai_cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- ---------- PURCHASE JOURNEY (customer progress tracker) ----------
CREATE TABLE IF NOT EXISTS bookings (
  id                TEXT PRIMARY KEY,
  customer_id       TEXT NOT NULL REFERENCES customers(id),
  lead_id           TEXT REFERENCES leads(id),
  stock_vehicle_id  TEXT REFERENCES stock_vehicles(id),   -- null until allocated
  brand             TEXT NOT NULL,
  model             TEXT NOT NULL,
  variant           TEXT,
  color             TEXT NOT NULL,
  booking_amount    INTEGER NOT NULL,
  on_road_price     INTEGER NOT NULL,
  finance_type      TEXT NOT NULL DEFAULT 'CASH',  -- CASH | LOAN
  salesperson_id    TEXT REFERENCES staff(id),
  token             TEXT NOT NULL UNIQUE,         -- /track/<token>
  reg_no            TEXT,
  status            TEXT NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | DELIVERED | CANCELLED
  expected_delivery TEXT,
  created_at        TEXT NOT NULL
);

-- One row per step. Keys are translated in lib/i18n (milestone.<KEY>).
-- BOOKED → FINANCE_APPROVED → ORDERED_FROM_OEM → VEHICLE_ALLOCATED → PDI_DONE → ACCESSORIES_FITTED
-- → INSURANCE_ISSUED → PAYMENT_COMPLETE → RTO_REGISTERED → DELIVERED
-- → HSRP_ORDERED → HSRP_RECEIVED → HSRP_FITTED (HSRP tracked as an add-on after delivery)
CREATE TABLE IF NOT EXISTS booking_milestones (
  id          TEXT PRIMARY KEY,
  booking_id  TEXT NOT NULL REFERENCES bookings(id),
  seq         INTEGER NOT NULL,
  key         TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | IN_PROGRESS | DONE | SKIPPED | BLOCKED
  owner_role  TEXT,                            -- SALES | SERVICE | ACCOUNTS | OEM | RTO | HSRP_VENDOR
  eta         TEXT,
  done_at     TEXT,
  note        TEXT,
  UNIQUE (booking_id, key)
);

-- ---------- AGENTS ----------
CREATE TABLE IF NOT EXISTS agent_runs (
  id          TEXT PRIMARY KEY,
  agent       TEXT NOT NULL,   -- COORDINATOR | STOCK
  trigger     TEXT NOT NULL,   -- MANUAL | EVENT | SCHEDULE
  status      TEXT NOT NULL,   -- RUNNING | DONE | FAILED
  summary     TEXT,
  steps       TEXT NOT NULL DEFAULT '[]',  -- streamed log for the control room
  started_at  TEXT NOT NULL,
  finished_at TEXT
);

-- Human-in-the-loop: agents PROPOSE, people approve, code EXECUTES.
CREATE TABLE IF NOT EXISTS agent_actions (
  id          TEXT PRIMARY KEY,
  run_id      TEXT REFERENCES agent_runs(id),
  agent       TEXT NOT NULL,
  type        TEXT NOT NULL,   -- ASSIGN_TASK | REASSIGN_LEAD | ASSIGN_MECHANIC | CREATE_PO | ...
  title       TEXT NOT NULL,
  reason      TEXT NOT NULL,
  payload     TEXT NOT NULL DEFAULT '{}',
  priority    TEXT NOT NULL DEFAULT 'MEDIUM', -- HIGH | MEDIUM | LOW
  status      TEXT NOT NULL DEFAULT 'PROPOSED', -- PROPOSED | APPROVED | REJECTED | EXECUTED
  created_at  TEXT NOT NULL,
  decided_at  TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY,
  assignee_id  TEXT NOT NULL REFERENCES staff(id),
  title        TEXT NOT NULL,
  detail       TEXT,
  type         TEXT NOT NULL,   -- LOUNGE_UPSELL | PDI | FITMENT | FOLLOW_UP | HSRP_FITMENT | PREP_TEST_RIDE | ...
  related_type TEXT,            -- lead | booking | visit | customer
  related_id   TEXT,
  priority     TEXT NOT NULL DEFAULT 'MEDIUM',
  status       TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | DONE | DISMISSED
  due_at       TEXT,
  created_by   TEXT NOT NULL,   -- agent:COORDINATOR | user
  created_at   TEXT NOT NULL
);

-- ---------- OEM STOCK ----------
CREATE TABLE IF NOT EXISTS oem_terms (
  brand            TEXT PRIMARY KEY,
  lead_time_days   INTEGER NOT NULL,
  moq              INTEGER NOT NULL DEFAULT 1,
  floor_plan_limit INTEGER NOT NULL,   -- INR credit available for stock
  current_scheme   TEXT,                -- OEM incentive this month (mock)
  monthly_target   INTEGER              -- units
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id           TEXT PRIMARY KEY,
  number       TEXT NOT NULL UNIQUE,
  brand        TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'VEHICLE', -- VEHICLE | PARTS
  status       TEXT NOT NULL,  -- DRAFT | SENT | CONFIRMED | DISPATCHED | RECEIVED | CANCELLED
  total        INTEGER NOT NULL DEFAULT 0,
  ai_rationale TEXT,
  created_by   TEXT NOT NULL,  -- agent:STOCK | user
  created_at   TEXT NOT NULL,
  eta          TEXT,
  received_at  TEXT
);

CREATE TABLE IF NOT EXISTS po_lines (
  id        TEXT PRIMARY KEY,
  po_id     TEXT NOT NULL REFERENCES purchase_orders(id),
  item_type TEXT NOT NULL,  -- VEHICLE | PART
  model     TEXT,
  variant   TEXT,
  color     TEXT,
  part_no   TEXT,
  qty       INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL,
  reason    TEXT
);

-- Regional festivals drive demand uplift (editable; lunar dates vary by year)
CREATE TABLE IF NOT EXISTS festivals (
  name        TEXT NOT NULL,
  date        TEXT NOT NULL,
  states      TEXT NOT NULL DEFAULT '["*"]',
  uplift_pct  INTEGER NOT NULL,
  PRIMARY KEY (name, date)
);
