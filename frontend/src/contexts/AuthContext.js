// src/contexts/AuthContext.js
import React, { createContext, useState, useContext, useEffect } from 'react';
import axios from 'axios';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchUser = async () => {
    try {
      const response = await axios.get(`${API}/auth/me`);
      setUser(response.data);
    } catch (error) {
      console.error('Failed to fetch user:', error);
      logout();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      fetchUser();
    } else {
      setLoading(false);
    }
  }, [token]);  // Fixed: Add token to dependencies for re-verification

  // Updated login: Handles either {name, password} object or direct token string
  const login = async (credentialsOrToken) => {
    try {
      let loginToken;
      if (typeof credentialsOrToken === 'string') {
        // Direct token from NID login—store and verify without POST
        loginToken = credentialsOrToken;
      } else if (credentialsOrToken && typeof credentialsOrToken === 'object' && credentialsOrToken.name && credentialsOrToken.password) {
        // Manual {name, password}—POST to /auth/login
        const response = await axios.post(`${API}/auth/login`, credentialsOrToken);
        loginToken = response.data.access_token;
      } else {
        throw new Error('Invalid login params: must be {name, password} object or token string');
      }

      if (loginToken) {
        localStorage.setItem('token', loginToken);
        setToken(loginToken);
        axios.defaults.headers.common['Authorization'] = `Bearer ${loginToken}`;
        await fetchUser();
        return true;
      }
    } catch (error) {
      console.error('Login failed:', error);
      localStorage.removeItem('token');
      setToken(null);
      setUser(null);
      delete axios.defaults.headers.common['Authorization'];
      throw error;  // Let caller (e.g., AuthPage) show toast
    }
  };

  // Register: Unchanged, but now calls updated login
  const register = async (name, password, gender, age, preferred_doctor) => {
    try {
      await axios.post(`${API}/auth/register`, {
        name,
        password,
        gender,
        age: parseInt(age),
        preferred_doctor,
      });
      // After register, login with name/password (uses object path)
      await login({ name, password });
      return true;
    } catch (error) {
      console.error('Register failed:', error);
      throw error;
    }
  };

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    delete axios.defaults.headers.common['Authorization'];
  };

  const value = {
    token,
    user,
    login,
    register,
    logout,
    loading,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );  // Fixed: Proper Provider wrap
};
