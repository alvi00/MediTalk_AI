import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';  // Use shared instance
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { toast } from 'sonner';

export default function DoctorDashboard() {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const navigate = useNavigate();

  const verifyDoctor = async (retry = false) => {
    try {
      const { data } = await api.get('/auth/me');
      console.log('Verify response:', data);
      if (data?.role !== 'doctor') {
        console.warn('Invalid role:', data?.role);
        navigate('/', { replace: true });
        return false;
      }
      return true;
    } catch (err) {
      console.error('Verify error:', err.response?.status, err.message);
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        const token = localStorage.getItem('token');
        if (token && retryCount < 1) {
          console.log('Retrying verify after token set...');
          setRetryCount(1);
          setTimeout(() => verifyDoctor(true), 500);
          return true;
        }
        localStorage.removeItem('token');
        navigate('/doctor/auth', { replace: true });
        return false;
      }
      toast.error('Session check failed; loading dashboard...');
      return true;
    }
  };

  const load = async (search) => {
    try {
      const params = search ? { search } : {};
      const { data } = await api.get('/doctor/conversations', { params });
      console.log('Loaded conversations:', data.items?.length || 0);
      setItems(data.items || []);
    } catch (err) {
      console.error('Load error:', err.response?.status);
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        localStorage.removeItem('token');
        navigate('/doctor/auth', { replace: true });
      } else {
        toast.error('Failed to load patients');
      }
    }
  };

  useEffect(() => {
    (async () => {
      const ok = await verifyDoctor();
      if (ok) {
        load();
      }
    })();
  }, []); // Do not add retryCount to avoid infinite loop

  const handleSearch = () => load(q);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex gap-3 mb-6">
        <Input
          placeholder="Search patient name..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
        />
        <Button onClick={handleSearch}>Search</Button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {items.length === 0 ? (
          <Card className="col-span-full text-center py-8">
            <CardContent>
              <p className="text-muted-foreground mb-2">
                No finalized conversations yet. Patients must start and complete chats assigned to you.
              </p>
              <p className="text-sm text-gray-500">
                Check back after patients finalize their sessions.
              </p>
            </CardContent>
          </Card>
        ) : (
          items.map((c) => {
            // ✅ Format date for clarity
            const createdDate = new Date(c.created_at).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <Card
                key={c.id}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => navigate(`/doctor/patient/${c.id}`)}
              >
                <CardHeader>
                  <CardTitle className="flex items-center justify-between">
                    <span>{c.patient_name || 'Unnamed Patient'}</span>
                    <span className="text-sm font-normal text-muted-foreground">
                      {createdDate}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                <div className="text-sm mb-2">
                    Status: <span className={c.status === 'reviewed' ? 'text-green-600 font-medium' : 'text-gray-600'}>
                    {c.status === 'reviewed' ? '✓ Reviewed' : c.status || 'Open'}
                    </span>
                </div>
                <div className="text-xs text-gray-500">
                    ID: {c.id.slice(-8)} • Updated: {new Date(c.updated_at).toLocaleDateString()}
                </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
