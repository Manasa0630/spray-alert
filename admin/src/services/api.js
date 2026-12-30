import axios from 'axios';

const TOKEN_KEY = 'spray_alert_admin_token';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 10000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authStorage = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY)
};

export const adminApi = {
  login: (credentials) => api.post('/admin/login', credentials),
  me: () => api.get('/admin/me'),
  getOverview: () => api.get('/dashboard/overview'),
  getFarmers: (params) => api.get('/farmers', { params }),
  getFarmer: (id) => api.get(`/farmers/${id}`),
  updateFarmer: (id, data) => api.patch(`/farmers/${id}`, data),
  getAlerts: (params) => api.get('/alerts', { params }),
  getFailedAlerts: (params) => api.get('/alerts/failed', { params }),
  retryAlert: (id) => api.post(`/alerts/${id}/retry`)
};

export default api;
