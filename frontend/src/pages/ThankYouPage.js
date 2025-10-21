import { Button } from '../components/ui/button';
import { useNavigate } from 'react-router-dom';

export default function ThankYouPage() {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex items-center justify-center bg-teal-50">
      <div className="bg-white rounded-xl shadow p-8 max-w-md text-center">
        <h1 className="text-2xl font-semibold text-teal-900 mb-3">Thanks for the conversation!</h1>
        <p className="text-slate-600 mb-6">
          Your information has been securely sent to your doctor for review. You will be contacted if follow-up is needed.
        </p>
        <Button onClick={() => navigate('/')}>Back to Home</Button>
      </div>
    </div>
  );
}
