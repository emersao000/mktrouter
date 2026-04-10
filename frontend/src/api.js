import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

const api = axios.create({ baseURL: `${BASE_URL}/api`, timeout: 30000 });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('mkt_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (response) => response.data,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('mkt_token');
      localStorage.removeItem('mkt_user');
      window.location.href = '/login';
    }
    return Promise.reject(new Error(err.response?.data?.error || err.message || 'Erro de comunicacao'));
  }
);

export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  proxySession: () => api.post('/auth/proxy-session'),
  users: {
    list: () => api.get('/auth/users'),
    create: (data) => api.post('/auth/users', data),
    update: (id, data) => api.put(`/auth/users/${id}`, data),
    remove: (id) => api.delete(`/auth/users/${id}`),
  },
};

export const tenantsAPI = {
  me: () => api.get('/tenants/me'),
  list: () => api.get('/tenants'),
  create: (data) => api.post('/tenants', data),
  update: (id, data) => api.put(`/tenants/${id}`, data),
};

export const devicesAPI = {
  list: () => api.get('/devices'),
  get: (id) => api.get(`/devices/${id}`),
  create: (data) => api.post('/devices', data),
  update: (id, data) => api.put(`/devices/${id}`, data),
  remove: (id) => api.delete(`/devices/${id}`),
  test: (id) => api.post(`/devices/${id}/test`),
  poll: (id) => api.post(`/devices/${id}/poll`),
  reprovision: (id) => api.post(`/devices/${id}/reprovision`),
  provisionAccess: (id, data) => api.post(`/devices/${id}/provision-access`, data, { timeout: 20000 }),
};

export const monitoringAPI = {
  dashboard: () => api.get('/monitoring/dashboard'),
  metrics: (id, period) => api.get(`/monitoring/${id}/metrics?period=${period || '1h'}`),
  latest: (id) => api.get(`/monitoring/${id}/latest`),
  events: (limit = 50) => api.get(`/monitoring/events/all?limit=${limit}`),
};

export const scriptsAPI = {
  generate: (id) => api.post(`/scripts/generate/${id}`),
  getLatest: (id) => api.get(`/scripts/${id}/latest`),
  markApplied: (id) => api.post(`/scripts/${id}/mark-applied`),
};

export const vpnAPI = {
  config: () => api.get('/vpn/config'),
  provisionNew: (username, password) => api.post('/vpn/provision-new', { username, password }),
  provision: (deviceId) => api.post(`/vpn/provision/${deviceId}`),
  removeUser: (username) => api.delete(`/vpn/user/${username}`),
};

export const networkAPI = {
  scan: (deviceId) => api.post(`/network/${deviceId}/scan`),
  list: (deviceId) => api.get(`/network/${deviceId}`),
  resolve: (deviceId, targetIp, port = 80) => api.get(`/network/${deviceId}/resolve/${encodeURIComponent(targetIp)}?port=${port}`),
  updateType: (deviceId, netId, data) => api.put(`/network/${deviceId}/${netId}`, data),
  clear: (deviceId) => api.delete(`/network/${deviceId}`),
};

export const remoteDesktopAPI = {
  getProfile: (deviceId, networkDeviceId) => api.get(`/remote-desktop/${deviceId}/${networkDeviceId}`),
  saveProfile: (deviceId, networkDeviceId, data) => api.put(`/remote-desktop/${deviceId}/${networkDeviceId}`, data),
  removeProfile: (deviceId, networkDeviceId) => api.delete(`/remote-desktop/${deviceId}/${networkDeviceId}`),
  launch: (deviceId, networkDeviceId, data = {}) => api.post(`/remote-desktop/${deviceId}/${networkDeviceId}/launch`, data),
};

export const mikrotikAPI = {
  dnsFilterStatus: (id) => api.get(`/mikrotik/${id}/content/dns-status`),
  applyDnsFilter: (id, profileId) => api.post(`/mikrotik/${id}/content/dns-apply`, { profileId }),
  contentStatus: (id) => api.get(`/mikrotik/${id}/content/status`),
  applyCategories: (id, categories) => api.post(`/mikrotik/${id}/content/apply`, { categories }, { timeout: 180000 }),
  getCustomBlocks: (id) => api.get(`/mikrotik/${id}/content/custom`),
  addCustomBlock: (id, domain) => api.post(`/mikrotik/${id}/content/custom`, { domain }),
  removeCustomBlock: (id, domain) => api.delete(`/mikrotik/${id}/content/custom`, { data: { domain } }),
  getFirewall: (id) => api.get(`/mikrotik/${id}/firewall`),
  addFilter: (id, rule) => api.post(`/mikrotik/${id}/firewall/filter`, rule),
  removeFilter: (id, idx) => api.delete(`/mikrotik/${id}/firewall/filter/${idx}`),
  toggleFilter: (id, idx, dis) => api.patch(`/mikrotik/${id}/firewall/filter/${idx}/toggle`, { disabled: dis }),
  addNat: (id, rule) => api.post(`/mikrotik/${id}/firewall/nat`, rule),
  removeNat: (id, idx) => api.delete(`/mikrotik/${id}/firewall/nat/${idx}`),
  addAddrList: (id, entry) => api.post(`/mikrotik/${id}/firewall/address-list`, entry),
  removeAddrList: (id, entry) => api.delete(`/mikrotik/${id}/firewall/address-list`, { data: entry }),
  getWifi: (id) => api.get(`/mikrotik/${id}/wifi`),
  createWifi: (id, data) => api.post(`/mikrotik/${id}/wifi`, data),
  toggleWifi: (id, iface, en) => api.patch(`/mikrotik/${id}/wifi/${iface}/toggle`, { enabled: en }),
  getClients: (id) => api.get(`/mikrotik/${id}/clients`),
};

export const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3001/ws';
export default api;
