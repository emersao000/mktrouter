// database.js — Multi-tenant schema completo
const path = require('path');
const fs   = require('fs');
require('dotenv').config();

const DB_PATH = process.env.DB_PATH || './data/mikrotik.db';
const dbDir   = path.dirname(path.resolve(DB_PATH));
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

let _db = null, _saveTimer = null;

function toBindParams(p) {
  if (!p) return {};
  if (Array.isArray(p)) return p;
  const out = {};
  for (const [k, v] of Object.entries(p))
    out[(k.startsWith('@')||k.startsWith(':')||k.startsWith('$'))?k:`@${k}`] = v;
  return out;
}

function scheduleSave() {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    try { fs.writeFileSync(DB_PATH, Buffer.from(_db.export())); }
    catch (e) { console.error('[DB] Save error:', e.message); }
  }, 300);
}

class Stmt {
  constructor(sql) { this._sql = sql; }
  run(p) {
    const s = _db.prepare(this._sql);
    try { s.run(toBindParams(p)); scheduleSave(); }
    finally { s.free(); }
    return this;
  }
  get(p) {
    const s = _db.prepare(this._sql);
    try {
      const b = toBindParams(p);
      if (Object.keys(b).length) s.bind(b);
      return s.step() ? s.getAsObject() : null;
    } finally { s.free(); }
  }
  all(p) {
    const s = _db.prepare(this._sql);
    try {
      const b = toBindParams(p);
      if (Object.keys(b).length) s.bind(b);
      const rows = [];
      while (s.step()) rows.push(s.getAsObject());
      return rows;
    } finally { s.free(); }
  }
}

const SCHEMA = `
  -- ── TENANTS ─────────────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS tenants (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    cnpj       TEXT,
    email      TEXT,
    plan       TEXT DEFAULT 'basic',
    active     INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  -- ── USERS ────────────────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT DEFAULT 'admin',   -- superadmin | admin | viewer
    active        INTEGER DEFAULT 1,
    created_at    TEXT DEFAULT (datetime('now'))
  );

  -- ── DEVICES (MikroTiks) ──────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS devices (
    id               TEXT PRIMARY KEY,
    tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    unit             TEXT NOT NULL,
    location         TEXT,
    ip               TEXT NOT NULL,
    vpn_ip           TEXT,
    ssh_port         INTEGER DEFAULT 22,
    ssh_user         TEXT NOT NULL DEFAULT 'admin',
    ssh_pass         TEXT,
    ovpn_user        TEXT,
    ovpn_pass        TEXT,
    model            TEXT,
    version          TEXT,
    status           TEXT DEFAULT 'unknown',
    script_generated INTEGER DEFAULT 0,
    script_applied   INTEGER DEFAULT 0,
    notes            TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now'))
  );

  -- ── NETWORK DEVICES (dispositivos descobertos no MikroTik) ───────────────
  CREATE TABLE IF NOT EXISTS network_devices (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id     TEXT NOT NULL,
    device_id     TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    mac           TEXT,
    ip            TEXT,
    hostname      TEXT,
    vendor        TEXT,
    interface     TEXT,
    device_type   TEXT DEFAULT 'unknown', -- switch|ap|printer|phone|pc|camera|catraca|unknown
    display_name  TEXT,
    is_tracked    INTEGER DEFAULT 0,
    comment       TEXT,
    first_seen    TEXT DEFAULT (datetime('now')),
    last_seen     TEXT DEFAULT (datetime('now')),
    last_ip_change_at TEXT,
    ping_status   TEXT DEFAULT 'unknown',
    last_ping_at  TEXT,
    last_ping_latency_ms REAL,
    offline_since TEXT
  );

  CREATE TABLE IF NOT EXISTS remote_desktop_profiles (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    device_id        TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    network_device_id INTEGER NOT NULL REFERENCES network_devices(id) ON DELETE CASCADE,
    protocol         TEXT NOT NULL DEFAULT 'rdp',
    username         TEXT NOT NULL,
    password         TEXT NOT NULL,
    domain           TEXT,
    security_mode    TEXT DEFAULT 'any',
    ignore_cert      INTEGER DEFAULT 1,
    width            INTEGER DEFAULT 1600,
    height           INTEGER DEFAULT 900,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now')),
    UNIQUE(tenant_id, network_device_id)
  );

  -- â”€â”€ TENANT VIRTUAL NETWORK POOL (IPAM) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  CREATE TABLE IF NOT EXISTS tenant_virtual_pools (
    tenant_id          TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    pool_base_second   INTEGER NOT NULL UNIQUE, -- octeto 2 em 100.<x>.0.0/16
    created_at         TEXT DEFAULT (datetime('now'))
  );

  -- â”€â”€ DEVICE NETWORK MAPPINGS (tenant-aware, sem colisao) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  CREATE TABLE IF NOT EXISTS device_network_mappings (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    device_id      TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    local_subnet   TEXT NOT NULL,  -- ex: 10.0.7.0/24
    virtual_subnet TEXT NOT NULL,  -- ex: 100.80.17.0/24
    interface      TEXT,
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now')),
    UNIQUE(device_id, local_subnet),
    UNIQUE(virtual_subnet)
  );

  -- ── METRICS ──────────────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS metrics (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id   TEXT NOT NULL,
    cpu         REAL, ram_used REAL, ram_total REAL, ram_pct REAL,
    uptime      TEXT, rx_bytes INTEGER, tx_bytes INTEGER, temperature REAL,
    timestamp   TEXT DEFAULT (datetime('now'))
  );

  -- ── EVENTS ───────────────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS events (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT,
    tenant_id TEXT,
    type      TEXT NOT NULL,
    message   TEXT NOT NULL,
    severity  TEXT DEFAULT 'info',
    timestamp TEXT DEFAULT (datetime('now'))
  );

  -- ── SCRIPTS ──────────────────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS scripts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id  TEXT NOT NULL,
    content    TEXT NOT NULL,
    version    TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_devices_tenant    ON devices(tenant_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_tenant_name_unique ON devices(tenant_id, name);
  CREATE INDEX IF NOT EXISTS idx_netdev_device     ON network_devices(device_id);
  CREATE INDEX IF NOT EXISTS idx_netdev_tenant     ON network_devices(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_map_tenant        ON device_network_mappings(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_map_device        ON device_network_mappings(device_id);
  CREATE INDEX IF NOT EXISTS idx_map_local         ON device_network_mappings(local_subnet);
  CREATE INDEX IF NOT EXISTS idx_map_virtual       ON device_network_mappings(virtual_subnet);
  CREATE INDEX IF NOT EXISTS idx_metrics_dt        ON metrics(device_id, timestamp);
  CREATE INDEX IF NOT EXISTS idx_events_tenant     ON events(tenant_id, timestamp);
  CREATE INDEX IF NOT EXISTS idx_events_device     ON events(device_id, timestamp);
  CREATE INDEX IF NOT EXISTS idx_users_email       ON users(email);
`;

async function initDatabase() {
  const initSqlJs = require('sql.js');
  const bcrypt = require('bcryptjs');
  const { v4: uuid } = require('uuid');
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    _db = new SQL.Database(fs.readFileSync(DB_PATH));
    console.log('[DB] Banco carregado:', DB_PATH);
  } else {
    _db = new SQL.Database();
    console.log('[DB] Novo banco criado:', DB_PATH);
  }

  _db.run('PRAGMA foreign_keys = ON;');
  _db.run(SCHEMA);
  fs.writeFileSync(DB_PATH, Buffer.from(_db.export()));

  const Q = {
    // ── Tenants
    getTenant:     new Stmt('SELECT * FROM tenants WHERE id=@id'),
    insertTenant:  new Stmt('INSERT INTO tenants(id,name,cnpj,email,plan) VALUES(@id,@name,@cnpj,@email,@plan)'),
    getAllTenants:  new Stmt('SELECT * FROM tenants ORDER BY name ASC'),
    updateTenant:  new Stmt('UPDATE tenants SET name=@name,cnpj=@cnpj,email=@email,plan=@plan,active=@active WHERE id=@id'),
    getTenantPool: new Stmt('SELECT * FROM tenant_virtual_pools WHERE tenant_id=@tenant_id'),
    getUsedPoolBases: new Stmt('SELECT pool_base_second FROM tenant_virtual_pools ORDER BY pool_base_second ASC'),
    insertTenantPool: new Stmt('INSERT INTO tenant_virtual_pools(tenant_id,pool_base_second) VALUES(@tenant_id,@pool_base_second)'),

    // ── Users
    getUserByEmail:  new Stmt('SELECT * FROM users WHERE email=@email AND active=1'),
    getUserById:     new Stmt('SELECT * FROM users WHERE id=@id'),
    getUsersByTenant:new Stmt('SELECT id,tenant_id,name,email,role,active,created_at FROM users WHERE tenant_id=@tenant_id ORDER BY name'),
    insertUser:      new Stmt('INSERT INTO users(id,tenant_id,name,email,password_hash,role) VALUES(@id,@tenant_id,@name,@email,@password_hash,@role)'),
    updateUser:      new Stmt('UPDATE users SET name=@name,email=@email,role=@role,active=@active WHERE id=@id AND tenant_id=@tenant_id'),
    updatePassword:  new Stmt('UPDATE users SET password_hash=@password_hash WHERE id=@id'),
    deleteUser:      new Stmt('DELETE FROM users WHERE id=@id AND tenant_id=@tenant_id'),

    // ── Devices
    getAllDevices:      new Stmt('SELECT * FROM devices WHERE tenant_id=@tenant_id ORDER BY name ASC'),
    getAllDevicesAdmin: new Stmt('SELECT d.*,t.name as tenant_name FROM devices d LEFT JOIN tenants t ON d.tenant_id=t.id ORDER BY t.name,d.name'),
    getDevice:         new Stmt('SELECT * FROM devices WHERE id=@id AND tenant_id=@tenant_id'),
    getDeviceByName:   new Stmt('SELECT * FROM devices WHERE name=@name AND tenant_id=@tenant_id'),
    getDeviceAdmin:    new Stmt('SELECT * FROM devices WHERE id=@id'),
    insertDevice:      new Stmt(`INSERT INTO devices(id,tenant_id,name,unit,location,ip,vpn_ip,ssh_port,ssh_user,ssh_pass,ovpn_user,ovpn_pass,model,notes)
                                 VALUES(@id,@tenant_id,@name,@unit,@location,@ip,@vpn_ip,@ssh_port,@ssh_user,@ssh_pass,@ovpn_user,@ovpn_pass,@model,@notes)`),
    updateDevice:      new Stmt(`UPDATE devices SET name=@name,unit=@unit,location=@location,ip=@ip,vpn_ip=@vpn_ip,
                                 ssh_port=@ssh_port,ssh_user=@ssh_user,ssh_pass=@ssh_pass,ovpn_user=@ovpn_user,ovpn_pass=@ovpn_pass,
                                 model=@model,notes=@notes,updated_at=datetime('now') WHERE id=@id AND tenant_id=@tenant_id`),
    updateStatus:      new Stmt(`UPDATE devices SET status=@status,version=@version,updated_at=datetime('now') WHERE id=@id`),
    updateScriptFlag:  new Stmt('UPDATE devices SET script_generated=@generated,script_applied=@applied WHERE id=@id'),
    deleteDevice:      new Stmt('DELETE FROM devices WHERE id=@id AND tenant_id=@tenant_id'),
    countByTenant:     new Stmt('SELECT COUNT(*) as total FROM devices WHERE tenant_id=@tenant_id'),
    countOnlineByTenant: new Stmt("SELECT COUNT(*) as total FROM devices WHERE tenant_id=@tenant_id AND status='online'"),

    // ── Network devices
    getNetworkDevices:   new Stmt(`SELECT nd.*,
                                          EXISTS(
                                            SELECT 1
                                            FROM remote_desktop_profiles rdp
                                            WHERE rdp.tenant_id=nd.tenant_id
                                              AND rdp.network_device_id=nd.id
                                          ) AS has_remote_desktop
                                   FROM network_devices nd
                                   WHERE nd.device_id=@device_id
                                   ORDER BY nd.is_tracked DESC, COALESCE(nd.display_name, nd.comment, nd.hostname, nd.ip) ASC`),
    getTrackedNetworkDevices: new Stmt(`SELECT nd.*,
                                               EXISTS(
                                                 SELECT 1
                                                 FROM remote_desktop_profiles rdp
                                                 WHERE rdp.tenant_id=nd.tenant_id
                                                   AND rdp.network_device_id=nd.id
                                               ) AS has_remote_desktop
                                        FROM network_devices nd
                                        WHERE nd.is_tracked=1 AND nd.ip IS NOT NULL AND nd.ip!=''
                                        ORDER BY nd.device_id ASC`),
    getNetworkDeviceById: new Stmt('SELECT * FROM network_devices WHERE id=@id AND tenant_id=@tenant_id LIMIT 1'),
    getNetworkDeviceByType: new Stmt('SELECT * FROM network_devices WHERE device_id=@device_id AND tenant_id=@tenant_id AND lower(device_type)=lower(@device_type) ORDER BY last_seen DESC LIMIT 1'),
    getNetworkDeviceByMac: new Stmt('SELECT * FROM network_devices WHERE device_id=@device_id AND lower(mac)=lower(@mac) LIMIT 1'),
    upsertNetworkDevice: new Stmt(`INSERT INTO network_devices(tenant_id,device_id,mac,ip,hostname,vendor,interface,device_type,comment)
                                   VALUES(@tenant_id,@device_id,@mac,@ip,@hostname,@vendor,@interface,@device_type,@comment)
                                   ON CONFLICT(device_id,mac) DO UPDATE SET
                                   ip=excluded.ip,
                                   hostname=CASE WHEN excluded.hostname IS NOT NULL AND excluded.hostname!='' THEN excluded.hostname ELSE network_devices.hostname END,
                                   vendor=CASE WHEN excluded.vendor IS NOT NULL AND excluded.vendor!='' THEN excluded.vendor ELSE network_devices.vendor END,
                                   interface=CASE WHEN excluded.interface IS NOT NULL AND excluded.interface!='' THEN excluded.interface ELSE network_devices.interface END,
                                   last_seen=datetime('now'),
                                   last_ip_change_at=CASE
                                     WHEN COALESCE(network_devices.ip,'') != COALESCE(excluded.ip,'')
                                     THEN datetime('now')
                                     ELSE network_devices.last_ip_change_at
                                   END`),
    deleteNetworkDevices:new Stmt('DELETE FROM network_devices WHERE device_id=@device_id'),
    updateNetDevType:    new Stmt('UPDATE network_devices SET device_type=@device_type,comment=@comment,display_name=@display_name,is_tracked=@is_tracked WHERE id=@id AND tenant_id=@tenant_id'),
    updateNetDevPing:    new Stmt(`UPDATE network_devices SET
                                   ping_status=@ping_status,
                                   last_ping_at=@last_ping_at,
                                   last_ping_latency_ms=@last_ping_latency_ms,
                                   offline_since=@offline_since
                                   WHERE id=@id`),

    getRemoteDesktopProfile: new Stmt(`SELECT * FROM remote_desktop_profiles
                                       WHERE tenant_id=@tenant_id AND device_id=@device_id AND network_device_id=@network_device_id
                                       LIMIT 1`),
    upsertRemoteDesktopProfile: new Stmt(`INSERT INTO remote_desktop_profiles(
                                          tenant_id,device_id,network_device_id,protocol,username,password,domain,security_mode,ignore_cert,width,height,updated_at
                                        ) VALUES(
                                          @tenant_id,@device_id,@network_device_id,@protocol,@username,@password,@domain,@security_mode,@ignore_cert,@width,@height,datetime('now')
                                        )
                                        ON CONFLICT(tenant_id,network_device_id) DO UPDATE SET
                                          protocol=excluded.protocol,
                                          username=excluded.username,
                                          password=excluded.password,
                                          domain=excluded.domain,
                                          security_mode=excluded.security_mode,
                                          ignore_cert=excluded.ignore_cert,
                                          width=excluded.width,
                                          height=excluded.height,
                                          updated_at=datetime('now')`),
    deleteRemoteDesktopProfile: new Stmt(`DELETE FROM remote_desktop_profiles
                                          WHERE tenant_id=@tenant_id AND device_id=@device_id AND network_device_id=@network_device_id`),

    // â”€â”€ Device network mappings (IPAM)
    getMappingsByDevice: new Stmt('SELECT * FROM device_network_mappings WHERE device_id=@device_id ORDER BY local_subnet ASC'),
    getMappingsByTenant: new Stmt('SELECT * FROM device_network_mappings WHERE tenant_id=@tenant_id ORDER BY virtual_subnet ASC'),
    getAllMappings: new Stmt('SELECT * FROM device_network_mappings ORDER BY virtual_subnet ASC'),
    getMappingByLocalSubnet: new Stmt('SELECT * FROM device_network_mappings WHERE device_id=@device_id AND local_subnet=@local_subnet LIMIT 1'),
    getMappingByVirtualSubnet: new Stmt('SELECT * FROM device_network_mappings WHERE virtual_subnet=@virtual_subnet LIMIT 1'),
    upsertDeviceNetworkMapping: new Stmt(`INSERT INTO device_network_mappings(tenant_id,device_id,local_subnet,virtual_subnet,interface,updated_at)
                                          VALUES(@tenant_id,@device_id,@local_subnet,@virtual_subnet,@interface,datetime('now'))
                                          ON CONFLICT(device_id,local_subnet) DO UPDATE SET
                                            interface=excluded.interface,
                                            updated_at=datetime('now')`),
    deleteMappingsByDevice: new Stmt('DELETE FROM device_network_mappings WHERE device_id=@device_id'),
    deleteMappingById: new Stmt('DELETE FROM device_network_mappings WHERE id=@id'),
    updateMappingVirtualSubnet: new Stmt(`UPDATE device_network_mappings
                                          SET virtual_subnet=@virtual_subnet, updated_at=datetime('now')
                                          WHERE id=@id`),

    // ── Metrics
    insertMetric:    new Stmt(`INSERT INTO metrics(device_id,cpu,ram_used,ram_total,ram_pct,uptime,rx_bytes,tx_bytes,temperature)
                               VALUES(@device_id,@cpu,@ram_used,@ram_total,@ram_pct,@uptime,@rx_bytes,@tx_bytes,@temperature)`),
    getLatestMetric: new Stmt('SELECT * FROM metrics WHERE device_id=@device_id ORDER BY timestamp DESC LIMIT 1'),
    getMetricsSince: new Stmt('SELECT * FROM metrics WHERE device_id=@device_id AND timestamp>=@since ORDER BY timestamp ASC'),
    cleanOldMetrics: new Stmt("DELETE FROM metrics WHERE timestamp < datetime('now','-7 days')"),

    // ── Events
    _insertEvent:    new Stmt('INSERT INTO events(device_id,tenant_id,type,message,severity) VALUES(@device_id,@tenant_id,@type,@message,@severity)'),
    getEventsByTenant: new Stmt('SELECT e.*,d.name as device_name FROM events e LEFT JOIN devices d ON e.device_id=d.id WHERE e.tenant_id=@tenant_id ORDER BY e.timestamp DESC LIMIT @limit'),
    getDeviceEvents: new Stmt('SELECT * FROM events WHERE device_id=@device_id ORDER BY timestamp DESC LIMIT @limit'),

    // ── Scripts
    _saveScript:     new Stmt('INSERT INTO scripts(device_id,content,version) VALUES(@device_id,@content,@version)'),
    getLatestScript: new Stmt('SELECT * FROM scripts WHERE device_id=@device_id ORDER BY created_at DESC LIMIT 1'),

    // ── Stats
    countAllDevices: new Stmt('SELECT COUNT(*) as total FROM devices'),
    countAllOnline:  new Stmt("SELECT COUNT(*) as total FROM devices WHERE status='online'"),
    avgCpu:          new Stmt(`SELECT AVG(m.cpu) as avg_cpu FROM metrics m
                               INNER JOIN (SELECT device_id,MAX(timestamp) as max_ts FROM metrics GROUP BY device_id) l
                               ON m.device_id=l.device_id AND m.timestamp=l.max_ts`),
  };

  // Adicionar unique constraint em network_devices se não existir
  try { _db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_netdev_unique ON network_devices(device_id,mac)'); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN display_name TEXT"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN is_tracked INTEGER DEFAULT 0"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN last_ip_change_at TEXT"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN ping_status TEXT DEFAULT 'unknown'"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN last_ping_at TEXT"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN last_ping_latency_ms REAL"); } catch(_) {}
  try { _db.run("ALTER TABLE network_devices ADD COLUMN offline_since TEXT"); } catch(_) {}
  try { _db.run("ALTER TABLE device_network_mappings ADD COLUMN interface TEXT"); } catch(_) {}
  try { _db.run("ALTER TABLE device_network_mappings ADD COLUMN updated_at TEXT"); } catch(_) {}
  try { _db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_remote_desktop_unique ON remote_desktop_profiles(tenant_id, network_device_id)'); } catch(_) {}
  try { _db.run('CREATE INDEX IF NOT EXISTS idx_remote_desktop_device ON remote_desktop_profiles(device_id)'); } catch(_) {}

  const Queries = {
    getTenant:     { get: (id)       => Q.getTenant.get({ id }) },
    insertTenant:  { run: (p)        => Q.insertTenant.run(p)   },
    getAllTenants:  { all: ()         => Q.getAllTenants.all({})  },
    updateTenant:  { run: (p)        => Q.updateTenant.run(p)   },
    getTenantPool: { get: (tenant_id) => Q.getTenantPool.get({ tenant_id }) },
    getUsedPoolBases: { all: () => Q.getUsedPoolBases.all({}) },
    insertTenantPool: { run: (p) => Q.insertTenantPool.run(p) },

    getUserByEmail:   { get: (email)        => Q.getUserByEmail.get({ email }) },
    getUserById:      { get: (id)           => Q.getUserById.get({ id }) },
    getUsersByTenant: { all: (tenant_id)    => Q.getUsersByTenant.all({ tenant_id }) },
    insertUser:       { run: (p)            => Q.insertUser.run(p) },
    updateUser:       { run: (p)            => Q.updateUser.run(p) },
    updatePassword:   { run: (id, hash)     => Q.updatePassword.run({ id, password_hash: hash }) },
    deleteUser:       { run: (id, tenant_id)=> Q.deleteUser.run({ id, tenant_id }) },

    getAllDevices:      { all: (tenant_id) => Q.getAllDevices.all({ tenant_id }) },
    getAllDevicesAdmin: { all: ()          => Q.getAllDevicesAdmin.all({}) },
    getDevice:         { get: (id, tenant_id) => Q.getDevice.get({ id, tenant_id }) },
    getDeviceByName:   { get: (name, tenant_id) => Q.getDeviceByName.get({ name, tenant_id }) },
    getDeviceAdmin:    { get: (id)         => Q.getDeviceAdmin.get({ id }) },
    insertDevice:      { run: (p)          => Q.insertDevice.run(p) },
    updateDevice:      { run: (p)          => Q.updateDevice.run(p) },
    updateStatus:      { run: (p)          => Q.updateStatus.run(p) },
    updateScriptFlag:  { run: (p)          => Q.updateScriptFlag.run(p) },
    deleteDevice:      { run: (id, tenant_id) => Q.deleteDevice.run({ id, tenant_id }) },
    countByTenant:     { get: (tenant_id)  => Q.countByTenant.get({ tenant_id }) },
    countOnlineByTenant: { get: (tenant_id)=> Q.countOnlineByTenant.get({ tenant_id }) },

    getNetworkDevices:   { all: (device_id) => Q.getNetworkDevices.all({ device_id }) },
    getTrackedNetworkDevices: { all: () => Q.getTrackedNetworkDevices.all({}) },
    getNetworkDeviceById: { get: (id, tenant_id) => Q.getNetworkDeviceById.get({ id, tenant_id }) },
    getNetworkDeviceByType: { get: (device_id, tenant_id, device_type) => Q.getNetworkDeviceByType.get({ device_id, tenant_id, device_type }) },
    getNetworkDeviceByMac: { get: (device_id, mac) => Q.getNetworkDeviceByMac.get({ device_id, mac }) },
    upsertNetworkDevice: { run: (p)         => Q.upsertNetworkDevice.run(p) },
    deleteNetworkDevices:{ run: (device_id) => Q.deleteNetworkDevices.run({ device_id }) },
    updateNetDevType:    { run: (p)         => Q.updateNetDevType.run(p) },
    updateNetDevPing:    { run: (p)         => Q.updateNetDevPing.run(p) },
    getRemoteDesktopProfile: {
      get: (tenant_id, device_id, network_device_id) => Q.getRemoteDesktopProfile.get({ tenant_id, device_id, network_device_id }),
    },
    upsertRemoteDesktopProfile: { run: (p) => Q.upsertRemoteDesktopProfile.run(p) },
    deleteRemoteDesktopProfile: {
      run: (tenant_id, device_id, network_device_id) => Q.deleteRemoteDesktopProfile.run({ tenant_id, device_id, network_device_id }),
    },

    getMappingsByDevice: { all: (device_id) => Q.getMappingsByDevice.all({ device_id }) },
    getMappingsByTenant: { all: (tenant_id) => Q.getMappingsByTenant.all({ tenant_id }) },
    getAllMappings: { all: () => Q.getAllMappings.all({}) },
    getMappingByLocalSubnet: { get: (device_id, local_subnet) => Q.getMappingByLocalSubnet.get({ device_id, local_subnet }) },
    getMappingByVirtualSubnet: { get: (virtual_subnet) => Q.getMappingByVirtualSubnet.get({ virtual_subnet }) },
    upsertDeviceNetworkMapping: { run: (p) => Q.upsertDeviceNetworkMapping.run(p) },
    deleteMappingsByDevice: { run: (device_id) => Q.deleteMappingsByDevice.run({ device_id }) },
    deleteMappingById: { run: (id) => Q.deleteMappingById.run({ id }) },
    updateMappingVirtualSubnet: { run: (id, virtual_subnet) => Q.updateMappingVirtualSubnet.run({ id, virtual_subnet }) },

    insertMetric:    { run: (p)         => Q.insertMetric.run(p) },
    getLatestMetric: { get: (device_id) => Q.getLatestMetric.get({ device_id }) },
    getMetricsSince: { all: (id, since) => Q.getMetricsSince.all({ device_id: id, since }) },
    cleanOldMetrics: { run: ()          => Q.cleanOldMetrics.run({}) },

    insertEvent: {
      run: (deviceId, tenantId, type, message, severity = 'info') =>
        Q._insertEvent.run({ device_id: deviceId, tenant_id: tenantId, type, message, severity }),
    },
    getEventsByTenant: { all: (tenant_id, limit = 50) => Q.getEventsByTenant.all({ tenant_id, limit }) },
    getDeviceEvents:   { all: (id, limit = 20)        => Q.getDeviceEvents.all({ device_id: id, limit }) },

    saveScript:      { run: (deviceId, content, version) => Q._saveScript.run({ device_id: deviceId, content, version }) },
    getLatestScript: { get: (id) => Q.getLatestScript.get({ device_id: id }) },

    countAllDevices: { get: () => Q.countAllDevices.get({}) },
    countAllOnline:  { get: () => Q.countAllOnline.get({}) },
    avgCpu:          { get: () => Q.avgCpu.get({}) },
  };

  const db = {
    close: () => {
      if (_saveTimer) clearTimeout(_saveTimer);
      fs.writeFileSync(DB_PATH, Buffer.from(_db.export()));
      _db.close();
    },
  };

  const superadminEmail = String(process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
  const superadminPassword = String(process.env.SUPERADMIN_PASSWORD || '').trim();
  const superadminName = String(process.env.SUPERADMIN_NAME || 'Super Admin').trim();
  if (superadminEmail && superadminPassword) {
    const existing = Queries.getUserByEmail.get(superadminEmail);
    if (!existing) {
      const tenantId = uuid();
      const userId = uuid();
      const hash = await bcrypt.hash(superadminPassword, 12);
      Queries.insertTenant.run({
        id: tenantId,
        name: process.env.SUPERADMIN_TENANT_NAME || 'Portal Admin',
        cnpj: '',
        email: superadminEmail,
        plan: 'enterprise',
      });
      Queries.insertTenantPool.run({ tenant_id: tenantId, pool_base_second: 63 });
      Queries.insertUser.run({
        id: userId,
        tenant_id: tenantId,
        name: superadminName,
        email: superadminEmail,
        password_hash: hash,
        role: 'superadmin',
      });
      console.log('[DB] Superadmin bootstrap criado');
    }
  }

  return { db, Queries };
}

module.exports = { initDatabase };
