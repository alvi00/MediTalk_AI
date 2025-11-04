// src/pages/DoctorAuthPage.js
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';  // NEW: Use shared axios instance (create below)
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function DoctorAuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [loginData, setLoginData] = useState({ name: '', password: '' });

const doLogin = async (e) => {
  e.preventDefault();
  if (!loginData.name || !loginData.password) {
    toast.error('Please fill in all fields');
    return;
  }
  setLoading(true);
  try {
    const { data } = await api.post(`${API}/auth/doctor/login`, {
      name: loginData.name,
      password: loginData.password,
    });
    if (!data?.access_token) {
      throw new Error('No token returned');
    }
    // Persist token (interceptor will read it on next requests)
    localStorage.setItem('token', data.access_token);
    toast.success('Doctor login successful!'); // NEW: Success feedback
    // Small delay to ensure localStorage propagates before navigate
    setTimeout(() => {
      navigate('/doctor/dashboard', { replace: true });
    }, 300);
  } catch (err) {
    console.error('Login error:', err);
    if (err.response?.status === 401) {
      toast.error('Invalid doctor credentials.');
    } else if (err.response?.status >= 500) {
      toast.error('Server error—please try again.');
    } else {
      toast.error(err?.response?.data?.detail || 'Doctor login failed');
    }
    localStorage.removeItem('token'); // Clean up on failure
  } finally {
    setLoading(false);
  }
};


  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-cyan-100 flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center">Doctor Login</CardTitle>
          <CardDescription className="text-center">Access your dashboard</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={doLogin} className="space-y-4">
            <div>
              <Label htmlFor="doctor-name">Doctor Name</Label>
              <Input
                id="doctor-name"
                type="text"
                value={loginData.name}
                onChange={(e) => setLoginData({ ...loginData, name: e.target.value })}
                placeholder="e.g., dr_ayesha"
                required
              />
            </div>
            <div>
              <Label htmlFor="doctor-password">Password</Label>
              <Input
                id="doctor-password"
                type="password"
                value={loginData.password}
                onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                placeholder="Enter password"
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Logging in...' : 'Login'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
