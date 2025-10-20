import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Activity, MessageCircle, FileText, Shield } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export default function LandingPage() {
  const navigate = useNavigate();
  const [showDialog, setShowDialog] = useState(false);
  const [formData, setFormData] = useState({
    patient_name: '',
    patient_age: '',
    patient_gender: ''
  });
  const [loading, setLoading] = useState(false);

  const handleStartConversation = async () => {
    if (!formData.patient_name || !formData.patient_age || !formData.patient_gender) {
      toast.error('Please fill in all fields');
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(`${API}/conversations`, {
        patient_name: formData.patient_name,
        patient_age: parseInt(formData.patient_age),
        patient_gender: formData.patient_gender
      });

      const conversationId = response.data.id;
      toast.success('Conversation started!');
      navigate(`/chat/${conversationId}`);
    } catch (error) {
      console.error('Error creating conversation:', error);
      toast.error('Failed to start conversation');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-blue-50">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 backdrop-blur-md bg-white/70 border-b border-teal-100">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-gradient-to-br from-teal-600 to-cyan-600 rounded-xl flex items-center justify-center">
              <Activity className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-teal-900">MediTalk AI</h1>
          </div>
          <Button
            data-testid="start-conversation-btn"
            onClick={() => setShowDialog(true)}
            className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-2 rounded-full shadow-lg hover:shadow-xl transition-all duration-300"
          >
            Start Conversation
          </Button>
        </div>
      </header>

      {/* Hero Section */}
      <section className="pt-32 pb-20 px-6">
        <div className="max-w-5xl mx-auto text-center">
          <div className="inline-block mb-6 px-6 py-2 bg-teal-100 text-teal-700 rounded-full text-sm font-medium">
            AI-Powered Pre-Diagnosis Assistant
          </div>
          <h2 className="text-5xl sm:text-6xl lg:text-7xl font-bold text-teal-900 mb-6 leading-tight">
            Talk Before You Visit
          </h2>
          <p className="text-lg sm:text-xl text-slate-600 mb-10 max-w-3xl mx-auto leading-relaxed">
            Have a friendly conversation with our AI assistant. Share your symptoms via voice or text,
            upload medical reports, and get a comprehensive summary for your doctor.
          </p>
          <Button
            data-testid="hero-start-btn"
            onClick={() => setShowDialog(true)}
            size="lg"
            className="bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-700 hover:to-cyan-700 text-white px-10 py-6 text-lg rounded-full shadow-2xl hover:shadow-teal-300/50 transition-all duration-300 transform hover:scale-105"
          >
            Begin Your Assessment
          </Button>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-3 gap-8">
            {/* Feature 1 */}
            <div className="bg-white rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-300 border border-teal-100">
              <div className="w-14 h-14 bg-gradient-to-br from-teal-500 to-cyan-500 rounded-2xl flex items-center justify-center mb-6">
                <MessageCircle className="w-7 h-7 text-white" />
              </div>
              <h3 className="text-xl font-bold text-teal-900 mb-3">Voice & Text Chat</h3>
              <p className="text-slate-600 leading-relaxed">
                Talk naturally with our AI assistant using your voice or type your symptoms. Get responses in both formats.
              </p>
            </div>

            {/* Feature 2 */}
            <div className="bg-white rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-300 border border-teal-100">
              <div className="w-14 h-14 bg-gradient-to-br from-cyan-500 to-blue-500 rounded-2xl flex items-center justify-center mb-6">
                <FileText className="w-7 h-7 text-white" />
              </div>
              <h3 className="text-xl font-bold text-teal-900 mb-3">Report Analysis</h3>
              <p className="text-slate-600 leading-relaxed">
                Upload X-rays, lab results, or medical reports. Our AI analyzes them and provides insights.
              </p>
            </div>

            {/* Feature 3 */}
            <div className="bg-white rounded-3xl p-8 shadow-lg hover:shadow-2xl transition-all duration-300 border border-teal-100">
              <div className="w-14 h-14 bg-gradient-to-br from-blue-500 to-indigo-500 rounded-2xl flex items-center justify-center mb-6">
                <Shield className="w-7 h-7 text-white" />
              </div>
              <h3 className="text-xl font-bold text-teal-900 mb-3">PDF Summary</h3>
              <p className="text-slate-600 leading-relaxed">
                Generate an editable PDF report with symptoms, possible conditions, and suggested tests for your doctor.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Patient Info Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent data-testid="patient-info-dialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold text-teal-900">Patient Information</DialogTitle>
            <DialogDescription className="text-slate-600">
              Please provide your basic information to start the conversation.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label htmlFor="name" className="text-slate-700 font-medium">Full Name</Label>
              <Input
                id="name"
                data-testid="patient-name-input"
                placeholder="Enter your name"
                value={formData.patient_name}
                onChange={(e) => setFormData({ ...formData, patient_name: e.target.value })}
                className="mt-1.5 border-slate-300 focus:border-teal-500 focus:ring-teal-500"
              />
            </div>
            <div>
              <Label htmlFor="age" className="text-slate-700 font-medium">Age</Label>
              <Input
                id="age"
                data-testid="patient-age-input"
                type="number"
                placeholder="Enter your age"
                value={formData.patient_age}
                onChange={(e) => setFormData({ ...formData, patient_age: e.target.value })}
                className="mt-1.5 border-slate-300 focus:border-teal-500 focus:ring-teal-500"
              />
            </div>
            <div>
              <Label htmlFor="gender" className="text-slate-700 font-medium">Gender</Label>
              <Select
                value={formData.patient_gender}
                onValueChange={(value) => setFormData({ ...formData, patient_gender: value })}
              >
                <SelectTrigger data-testid="patient-gender-select" className="mt-1.5 border-slate-300 focus:border-teal-500 focus:ring-teal-500">
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Male">Male</SelectItem>
                  <SelectItem value="Female">Female</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              data-testid="submit-patient-info-btn"
              onClick={handleStartConversation}
              disabled={loading}
              className="w-full bg-teal-600 hover:bg-teal-700 text-white py-3 rounded-lg font-medium mt-6"
            >
              {loading ? 'Starting...' : 'Start Conversation'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}