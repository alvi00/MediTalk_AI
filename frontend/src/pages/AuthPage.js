// src/pages/AuthPage.js
import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Activity } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, register } = useAuth();
  const [loading, setLoading] = useState(false);

  const params = new URLSearchParams(location.search);
  const next = params.get('next') || '/chat-dashboard';

  const [loginData, setLoginData] = useState({ name: '', password: '' });
  const [registerData, setRegisterData] = useState({ name: '', password: '', gender: '', age: '' });

  // NEW: Doctor selection state
  const [doctors, setDoctors] = useState([]);
  const [preferredDoctor, setPreferredDoctor] = useState('');

  // Load doctors from backend (file-backed via doctor_auth.json)
  useEffect(() => {
    let active = true;
    axios
      .get(`${API}/doctors`)
      .then(({ data }) => {
        if (!active) return;
        setDoctors(Array.isArray(data?.doctors) ? data.doctors : []);
      })
      .catch(() => setDoctors([]));
    return () => {
      active = false;
    };
  }, []);

  const doLogin = async (e) => {
    e.preventDefault();
    if (!loginData.name || !loginData.password) {
      toast.error('Please fill in all fields');
      return;
    }
    setLoading(true);
    try {
      await login(loginData.name, loginData.password);
      toast.success('Logged in successfully');
      navigate(next, { replace: true });
    } catch {
      toast.error('Login failed');
    } finally {
      setLoading(false);
    }
  };

  const doRegister = async (e) => {
    e.preventDefault();
    if (!registerData.name || !registerData.password || !registerData.gender || !registerData.age) {
      toast.error('Please fill in all fields');
      return;
    }
    if (!preferredDoctor) {
      toast.error('Please select a doctor');
      return;
    }
    setLoading(true);
    try {
      // Ensure AuthContext.register forwards preferred_doctor in the request body
      // Example in AuthContext: axios.post('/api/auth/register', { name, password, gender, age, preferred_doctor })
      await register(
        registerData.name,
        registerData.password,
        registerData.gender,
        registerData.age,
        preferredDoctor // NEW: pass doctor choice
      );
      toast.success('Account created');
      navigate(next, { replace: true });
    } catch {
      toast.error('Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-cyan-100">
      <header className="w-full border-b bg-white/70 backdrop-blur">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-teal-600 to-cyan-600 rounded-xl flex items-center justify-center">
            <Activity className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-teal-900">MediTalk AI</h1>
        </div>
      </header>

      <main className="max-w-md mx-auto px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle className="text-center">Welcome</CardTitle>
            <CardDescription className="text-center">
              Login or create an account to continue
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="login" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Login</TabsTrigger>
                <TabsTrigger value="register">Sign up</TabsTrigger>
              </TabsList>

              <TabsContent value="login">
                <form onSubmit={doLogin} className="space-y-4 mt-4">
                  <div>
                    <Label htmlFor="login-name">Name</Label>
                    <Input
                      id="login-name"
                      value={loginData.name}
                      onChange={(e) => setLoginData({ ...loginData, name: e.target.value })}
                      placeholder="Enter your name"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="login-password">Password</Label>
                    <Input
                      id="login-password"
                      type="password"
                      value={loginData.password}
                      onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                      placeholder="Enter your password"
                      required
                      autoComplete="current-password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Logging in...' : 'Login'}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="register">
                <form onSubmit={doRegister} className="space-y-4 mt-4">
                  <div>
                    <Label htmlFor="reg-name">Name</Label>
                    <Input
                      id="reg-name"
                      value={registerData.name}
                      onChange={(e) => setRegisterData({ ...registerData, name: e.target.value })}
                      placeholder="Choose a username"
                      required
                      autoComplete="username"
                    />
                  </div>
                  <div>
                    <Label htmlFor="reg-password">Password</Label>
                    <Input
                      id="reg-password"
                      type="password"
                      value={registerData.password}
                      onChange={(e) => setRegisterData({ ...registerData, password: e.target.value })}
                      placeholder="Create a password"
                      required
                      autoComplete="new-password"
                    />
                  </div>
                  <div>
                    <Label htmlFor="reg-age">Age</Label>
                    <Input
                      id="reg-age"
                      type="number"
                      value={registerData.age}
                      onChange={(e) => setRegisterData({ ...registerData, age: e.target.value })}
                      placeholder="Your age"
                      min="1"
                      max="120"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="reg-gender">Gender</Label>
                    <select
                      id="reg-gender"
                      className="w-full border rounded-md p-2"
                      value={registerData.gender}
                      onChange={(e) => setRegisterData({ ...registerData, gender: e.target.value })}
                      required
                    >
                      <option value="">Select gender</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  {/* NEW: Doctor selector populated from /api/doctors */}
                  <div>
                    <Label htmlFor="reg-doctor">Choose Doctor</Label>
                    <select
                      id="reg-doctor"
                      className="w-full border rounded-md p-2"
                      value={preferredDoctor}
                      onChange={(e) => setPreferredDoctor(e.target.value)}
                      required
                    >
                      <option value="">Select a doctor</option>
                      {doctors.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Creating...' : 'Create account'}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
