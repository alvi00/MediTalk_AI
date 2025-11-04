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
import { Activity, Camera } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth(); // keep for manual fallback if needed
  const params = new URLSearchParams(location.search);
  const next = params.get('next') || '/chat-dashboard';

  // Sign up state
  const [registerData, setRegisterData] = useState({
    name: '',
    password: '',
    gender: '',
    age: '',
    preferred_doctor: '',
  });
  const [registerNid, setRegisterNid] = useState({
    image: '',
    nid_number: '',
    dob: '',
    age: 0,
  });
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(false);

  // Login state
  const [loginMode, setLoginMode] = useState('nid');
  const [loginData, setLoginData] = useState({
    name: '',
    password: '',
  });
  const [loginNidImage, setLoginNidImage] = useState('');

  useEffect(() => {
    const loadDoctors = async () => {
      try {
        const { data } = await axios.get(`${API}/doctors`);
        setDoctors(data?.doctors || []);
      } catch (e) {
        // Non-fatal
      }
    };
    loadDoctors();
  }, []);

  const toBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  // Camera handlers
  const handleNidCaptureForRegister = async (file) => {
    try {
      setLoading(true);
      const dataUrl = await toBase64(file);
      const { data } = await axios.post(`${API}/auth/ocr-nid`, { image_base64: dataUrl });
      // Prefill name and age; keep NID and DOB hidden but included on submit
      setRegisterData((d) => ({ ...d, name: data.name, age: String(data.age) }));
      setRegisterNid({ image: dataUrl, nid_number: data.nid_number, dob: data.dob, age: data.age });
      toast.success('NID scanned. Name and age filled.');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to read NID');
    } finally {
      setLoading(false);
    }
  };

  const handleNidCaptureForLogin = async (file) => {
    try {
      const dataUrl = await toBase64(file);
      setLoginNidImage(dataUrl);
      toast.success('NID ready for login');
    } catch {
      toast.error('Failed to capture NID image');
    }
  };

  // Submit handlers
// Submit handlers
const handleRegister = async (e) => {
  e.preventDefault();
  if (!registerNid.nid_number || !registerNid.dob) {
    toast.error('Please scan your NID first.');
    return;
  }
  if (!registerData.password) {
    toast.error('Please set a password.');
    return;
  }
  try {
    setLoading(true);
    // Send server-trusted age/dob/nid; name can be edited by user if OCR needed correction
    const payload = {
      name: registerData.name,
      password: registerData.password,
      gender: registerData.gender || undefined,
      age: Number(registerNid.age) || undefined,
      dob: registerNid.dob,
      nid_number: registerNid.nid_number,
      preferred_doctor: registerData.preferred_doctor || undefined,
    };
    const { data } = await axios.post(`${API}/auth/register`, payload);
    localStorage.setItem('token', data?.access_token);
    toast.success('Account created successfully! Welcome to MediTalk AI.'); // NEW: Success feedback
    navigate(next, { replace: true });
  } catch (err) {
    console.error('Register error:', err);
    if (err.response?.status === 409) { // Duplicate NID/email
      toast.error('Account already exists with this NID. Try logging in.');
    } else if (err.response?.status >= 500) {
      toast.error('Server error—please try again later.');
    } else {
      toast.error(err?.response?.data?.detail || 'Sign up failed. Check your details.');
    }
  } finally {
    setLoading(false);
  }
};

const handleLoginNid = async (e) => {
  e.preventDefault();
  if (!loginNidImage) {
    toast.error('Please scan your NID to login.');
    return;
  }
  if (!loginData.password) {
    toast.error('Enter your password.');
    return;
  }
  try {
    setLoading(true);
    const { data } = await axios.post(`${API}/auth/login-nid`, {
      image_base64: loginNidImage,
      password: loginData.password
    });
    localStorage.setItem('token', data?.access_token);
    await login(data?.access_token); // Tell context
    toast.success('Logged in with NID!'); // NEW: Success feedback
    navigate(next, { replace: true });
  } catch (err) {
    console.error('NID login error:', err);
    if (err.response?.status === 401) {
      toast.error('Invalid NID or password.');
    } else if (err.response?.status >= 500) {
      toast.error('Login service unavailable—try manual login.');
    } else {
      toast.error(err?.response?.data?.detail || 'NID login failed.');
    }
  } finally {
    setLoading(false);
  }
};

const handleLoginManual = async (e) => {
  e.preventDefault();
  if (!loginData.name || !loginData.password) {
    toast.error('Enter name and password.');
    return;
  }
  try {
    setLoading(true);
    const { data } = await axios.post(`${API}/auth/login`, {
      name: loginData.name,
      password: loginData.password
    });
    localStorage.setItem('token', data?.access_token);
    await login(data?.access_token); // Tell context
    toast.success('Logged in successfully!'); // NEW: Success feedback
    navigate(next, { replace: true });
  } catch (err) {
    console.error('Manual login error:', err);
    if (err.response?.status === 401) {
      toast.error('Invalid name or password.');
    } else if (err.response?.status >= 500) {
      toast.error('Login service unavailable.');
    } else {
      toast.error(err?.response?.data?.detail || 'Login failed.');
    }
  } finally {
    setLoading(false);
  }
};


  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="flex items-center justify-center gap-2">
            <Activity className="h-5 w-5 text-teal-600" />
            MediTalk
          </CardTitle>
          <CardDescription>Login or create an account to continue</CardDescription>
        </CardHeader>

        <CardContent>
          <Tabs defaultValue="login" className="w-full">
            <TabsList className="grid grid-cols-2 mb-4">
              <TabsTrigger value="login">Login</TabsTrigger>
              <TabsTrigger value="signup">Sign up</TabsTrigger>
            </TabsList>

            {/* LOGIN TAB */}
            <TabsContent value="login">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-gray-600">Login method:</span>
                <div className="flex gap-2">
                  <Button
                    variant={loginMode === 'nid' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setLoginMode('nid')}
                  >
                    NID + Password
                  </Button>
                  <Button
                    variant={loginMode === 'manual' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setLoginMode('manual')}
                  >
                    Name + Password
                  </Button>
                </div>
              </div>

              {loginMode === 'nid' ? (
                <form onSubmit={handleLoginNid} className="space-y-4">
                  <div>
                    <Label>NID photo</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => e.target.files?.[0] && handleNidCaptureForLogin(e.target.files[0])}
                      />
                      <Camera className="h-5 w-5 text-gray-500" />
                    </div>
                    <p className="text-xs text-gray-500 mt-1">Use your phone camera; ensure the NID is well lit and in frame.</p>
                  </div>

                  <div>
                    <Label>Password</Label>
                    <Input
                      type="password"
                      value={loginData.password}
                      onChange={(e) => setLoginData((d) => ({ ...d, password: e.target.value }))}
                      placeholder="Enter your password"
                    />
                  </div>

                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Logging in...' : 'Login'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleLoginManual} className="space-y-4">
                  <div>
                    <Label>Name</Label>
                    <Input
                      value={loginData.name}
                      onChange={(e) => setLoginData((d) => ({ ...d, name: e.target.value }))}
                      placeholder="Enter your name"
                    />
                  </div>
                  <div>
                    <Label>Password</Label>
                    <Input
                      type="password"
                      value={loginData.password}
                      onChange={(e) => setLoginData((d) => ({ ...d, password: e.target.value }))}
                      placeholder="Enter your password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? 'Logging in...' : 'Login'}
                  </Button>
                </form>
              )}
            </TabsContent>

            {/* SIGN UP TAB */}
            <TabsContent value="signup">
              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <Label>NID photo</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => e.target.files?.[0] && handleNidCaptureForRegister(e.target.files[0])}
                    />
                    <Camera className="h-5 w-5 text-gray-500" />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Scan your NID to auto-fill name and age. You can edit the name if OCR needs correction.
                  </p>
                </div>

                <div>
                  <Label>Name</Label>
                  <Input
                    value={registerData.name}
                    onChange={(e) => setRegisterData((d) => ({ ...d, name: e.target.value }))}
                    placeholder="Full name"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Age</Label>
                    <Input
                      value={registerData.age}
                      onChange={(e) => setRegisterData((d) => ({ ...d, age: e.target.value }))}
                      placeholder="Auto-filled"
                    />
                  </div>
                  <div>
                    <Label>Gender</Label>
                    <select
                      className="w-full border rounded px-3 py-2"
                      value={registerData.gender}
                      onChange={(e) => setRegisterData((d) => ({ ...d, gender: e.target.value }))}
                    >
                      <option value="">Select gender</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <Label>Password</Label>
                  <Input
                    type="password"
                    value={registerData.password}
                    onChange={(e) => setRegisterData((d) => ({ ...d, password: e.target.value }))}
                    placeholder="Create a password"
                  />
                </div>

                <div>
                  <Label>Choose Doctor</Label>
                  <select
                    className="w-full border rounded px-3 py-2"
                    value={registerData.preferred_doctor}
                    onChange={(e) => setRegisterData((d) => ({ ...d, preferred_doctor: e.target.value }))}
                  >
                    <option value="">Select a doctor</option>
                    {doctors.map((d) => (
                      <option key={d.name} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>

                {/* Hidden fields retained for request payload (for clarity, not visible) */}
                <input type="hidden" value={registerNid.nid_number || ''} readOnly />
                <input type="hidden" value={registerNid.dob || ''} readOnly />

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? 'Creating account...' : 'Create account'}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
