import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Label } from '../components/ui/label';
import { ArrowLeft, Download, Edit, Save, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export default function SummaryPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [conversation, setConversation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [reportData, setReportData] = useState({
    symptoms: [],
    possible_conditions: [],
    suggested_tests: [],
    medications: [],
    medicines: [], 
    doctor_notes: ''
  });

  useEffect(() => {
    loadConversation();
  }, [conversationId]);

  const loadConversation = async () => {
    try {
      // Get conversation
      const convResponse = await axios.get(`${API}/conversations/${conversationId}`);
      const conv = convResponse.data;
      setConversation(conv);

      // Use AI to analyze conversation and extract structured data
      try {
        const analysisResponse = await axios.post(`${API}/analyze-conversation/${conversationId}`);
        const analysis = analysisResponse.data.analysis;

        setReportData({
  symptoms: analysis.symptoms || ['No symptoms extracted'],
  possible_conditions: analysis.possible_conditions || analysis.possibleconditions || ['Pending doctor evaluation'],
  suggested_tests: analysis.suggested_tests || analysis.suggestedtests || ['To be determined by physician'],
  medications: analysis.medications || [],
  medicines: analysis.medicines || [],
  doctor_notes: analysis.doctor_notes || analysis.doctornotes || ''
});

      } catch (analysisError) {
        console.error('AI analysis failed, using fallback:', analysisError);
        
        // Fallback: Extract from conversation manually
        const symptoms = [];
        const conditions = [];
        const tests = [];

        conv.messages.forEach(msg => {
          if (msg.role === 'user' && msg.content.length > 10) {
            symptoms.push(msg.content);
          }
        });

        setReportData({
          symptoms: symptoms.length > 0 ? symptoms : ['Based on conversation history'],
          possible_conditions: ['AI analysis unavailable - pending doctor evaluation'],
          suggested_tests: ['To be determined by physician'],
          medications: [],
          doctor_notes: ''
        });
      }

      setLoading(false);
    } catch (error) {
      console.error('Error loading conversation:', error);
      toast.error('Failed to load conversation');
      setLoading(false);
    }
  };

  const handleDownloadPDF = async () => {
    if (!conversation) return;

    try {
      const response = await axios.post(`${API}/generate-report`, {
        patient_name: conversation.patient_name,
        patient_age: conversation.patient_age,
        patient_gender: conversation.patient_gender,
        symptoms: reportData.symptoms,
        possible_conditions: reportData.possible_conditions,
        suggested_tests: reportData.suggested_tests,
        medications: reportData.medications,
        medicines: reportData.medicines,
        doctor_notes: reportData.doctor_notes
      }, {
        responseType: 'blob'
      });

      // Create download link
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `meditalk_report_${Date.now()}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();

      toast.success('Report downloaded successfully');
    } catch (error) {
      console.error('Error downloading report:', error);
      toast.error('Failed to generate report');
    }
  };

  const addItem = (field) => {
    setReportData({
      ...reportData,
      [field]: [...reportData[field], '']
    });
  };

  const updateItem = (field, index, value) => {
    const updated = [...reportData[field]];
    updated[index] = value;
    setReportData({
      ...reportData,
      [field]: updated
    });
  };

  const removeItem = (field, index) => {
    const updated = reportData[field].filter((_, i) => i !== index);
    setReportData({
      ...reportData,
      [field]: updated
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-blue-50 flex items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-teal-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-blue-50">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 backdrop-blur-md bg-white/70 border-b border-teal-100">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <Button
              data-testid="back-to-chat-btn"
              variant="ghost"
              size="icon"
              onClick={() => navigate(`/chat/${conversationId}`)}
              className="hover:bg-teal-100"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <h1 className="text-xl font-bold text-teal-900">Medical Summary</h1>
          </div>
          <div className="flex space-x-2">
            <Button
              data-testid="edit-mode-btn"
              variant="outline"
              onClick={() => setEditMode(!editMode)}
              className="border-teal-600 text-teal-600 hover:bg-teal-50"
            >
              {editMode ? <Save className="w-4 h-4 mr-2" /> : <Edit className="w-4 h-4 mr-2" />}
              {editMode ? 'Save' : 'Edit'}
            </Button>
            <Button
              data-testid="download-pdf-btn"
              onClick={handleDownloadPDF}
              className="bg-teal-600 hover:bg-teal-700 text-white"
            >
              <Download className="w-4 h-4 mr-2" />
              Download PDF
            </Button>
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="pt-24 pb-12 px-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Patient Info */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <h2 className="text-2xl font-bold text-teal-900 mb-4">Patient Information</h2>
            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <Label className="text-slate-600">Name</Label>
                <p className="text-lg font-medium text-slate-900">{conversation?.patient_name}</p>
              </div>
              <div>
                <Label className="text-slate-600">Age</Label>
                <p className="text-lg font-medium text-slate-900">{conversation?.patient_age} years</p>
              </div>
              <div>
                <Label className="text-slate-600">Gender</Label>
                <p className="text-lg font-medium text-slate-900">{conversation?.patient_gender}</p>
              </div>
            </div>
          </Card>

          {/* Symptoms */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-teal-900">Reported Symptoms</h2>
              {editMode && (
                <Button
                  data-testid="add-symptom-btn"
                  size="sm"
                  variant="outline"
                  onClick={() => addItem('symptoms')}
                  className="border-teal-600 text-teal-600"
                >
                  Add
                </Button>
              )}
            </div>
            <div className="space-y-3">
              {reportData.symptoms.map((symptom, index) => (
                <div key={index} className="flex items-center space-x-2">
                  {editMode ? (
                    <>
                      <Input
                        value={symptom}
                        onChange={(e) => updateItem('symptoms', index, e.target.value)}
                        className="flex-1"
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => removeItem('symptoms', index)}
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <p className="text-slate-700 leading-relaxed">• {symptom}</p>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {/* Possible Conditions */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-teal-900">Possible Conditions (AI Analysis)</h2>
              {editMode && (
                <Button
                  data-testid="add-condition-btn"
                  size="sm"
                  variant="outline"
                  onClick={() => addItem('possible_conditions')}
                  className="border-teal-600 text-teal-600"
                >
                  Add
                </Button>
              )}
            </div>
            <div className="space-y-3">
              {reportData.possible_conditions.map((condition, index) => (
                <div key={index} className="flex items-center space-x-2">
                  {editMode ? (
                    <>
                      <Input
                        value={condition}
                        onChange={(e) => updateItem('possible_conditions', index, e.target.value)}
                        className="flex-1"
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => removeItem('possible_conditions', index)}
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <p className="text-slate-700 leading-relaxed">• {condition}</p>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {/* Suggested Tests */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-teal-900">Suggested Medical Tests</h2>
              {editMode && (
                <Button
                  data-testid="add-test-btn"
                  size="sm"
                  variant="outline"
                  onClick={() => addItem('suggested_tests')}
                  className="border-teal-600 text-teal-600"
                >
                  Add
                </Button>
              )}
            </div>
            <div className="space-y-3">
              {reportData.suggested_tests.map((test, index) => (
                <div key={index} className="flex items-center space-x-2">
                  {editMode ? (
                    <>
                      <Input
                        value={test}
                        onChange={(e) => updateItem('suggested_tests', index, e.target.value)}
                        className="flex-1"
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => removeItem('suggested_tests', index)}
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <p className="text-slate-700 leading-relaxed">• {test}</p>
                  )}
                </div>
              ))}
            </div>
          </Card>
          {/* Medicines  */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-teal-900">Medicines (OTC Suggestions)</h2>
              {editMode && (
                <Button
                  data-testid="add-medicine-btn"
                  size="sm"
                  variant="outline"
                  onClick={() => addItem('medicines')}
                  className="border-teal-600 text-teal-600"
                >
                  Add
                </Button>
              )}
            </div>

            <div className="space-y-3">
              {reportData.medicines && reportData.medicines.map((med, index) => (
                <div key={index} className="flex items-center space-x-2">
                  {editMode ? (
                    <>
                      <Input
                        value={med}
                        onChange={(e) => updateItem('medicines', index, e.target.value)}
                        className="flex-1"
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => removeItem('medicines', index)}
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <p className="text-slate-700 leading-relaxed">• {med}</p>
                  )}
                </div>
              ))}

              {!editMode && (!reportData.medicines || reportData.medicines.length === 0) && (
                <p className="text-sm text-muted-foreground">No OTC suggestions yet.</p>
              )}
            </div>
          </Card>


          {/* Doctor Notes */}
          <Card className="p-6 bg-white border-teal-100 shadow-lg">
            <h2 className="text-2xl font-bold text-teal-900 mb-4">Patient's Health Summary</h2>
            {editMode ? (
              <Textarea
                data-testid="doctor-notes-input"
                value={reportData.doctor_notes}
                onChange={(e) => setReportData({ ...reportData, doctor_notes: e.target.value })}
                placeholder="Add notes for the physician..."
                className="min-h-[150px]"
              />
            ) : (
              <p className="text-slate-700 leading-relaxed">
                {reportData.doctor_notes || '[To be filled by physician]'}
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}