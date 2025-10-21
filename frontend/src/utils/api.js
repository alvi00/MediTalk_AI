// src/utils/api.js
import axios from 'axios';

const API_BASE = `${process.env.REACT_APP_BACKEND_URL}/api`;

const api = axios.create({ baseURL: API_BASE });

// Persistent interceptor (runs on every request, reads fresh from localStorage)
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  console.log('Shared API interceptor token:', !!token ? 'Present' : 'Missing');  // DEBUG
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Global response interceptor for all errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('Shared API error:', error.response?.status, error.message);  // DEBUG
    if (error.response?.status === 401 || error.response?.status === 403) {
      localStorage.removeItem('token');
      // Optional: Redirect to login on global auth fail
      if (window.location.pathname.startsWith('/doctor')) {
        window.location.href = '/doctor/auth';  // Or use navigate if in React context
      }
    }
    return Promise.reject(error);
  }
);

export default api;
