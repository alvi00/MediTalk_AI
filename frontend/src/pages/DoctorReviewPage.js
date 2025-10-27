// src/pages/DoctorReviewPage.js
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Label } from '../components/ui/label';
import { ArrowLeft, Download, Edit, Save, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

export default function DoctorReviewPage() {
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

  // Added for click-to-enlarge modal
  const [selectedImage, setSelectedImage] = useState(null);

  useEffect(() => {
    loadConversation();
  }, [conversationId]);

  const loadConversation = async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/doctor/conversations/${conversationId}`);
      setConversation(data);

      if (data.analysis) {
        const analysis = data.analysis;
        setReportData({
          symptoms: analysis.symptoms || ['No symptoms extracted'],
          possible_conditions: analysis.possible_conditions || analysis.possibleconditions || ['Pending evaluation'],
          suggested_tests: analysis.suggested_tests || analysis.suggestedtests || ['To be determined'],
          medications: analysis.medications || [],
          medicines: analysis.medicines || [],
          doctor_notes: analysis.doctor_notes || analysis.doctornotes || ''
        });
      }
      setLoading(false);
    } catch (error) {
      console.error('Error loading conversation:', error);
      toast.error('Failed to load conversation');
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      await api.post(`/doctor/conversations/${conversationId}/analysis`, reportData);
      toast.success('Analysis saved successfully');
      setEditMode(false);
      await loadConversation(); // Reload to show updated data
    } catch (error) {
      console.error('Save error:', error);
      toast.error('Failed to save analysis');
    }
  };

  const handleDownloadPDF = async () => {
    try {
      const response = await api.get(`/doctor/conversations/${conversationId}/report`, {
        responseType: 'blob'
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `meditalk_report_${conversationId.slice(-8)}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success('Report downloaded successfully');
    } catch (error) {
      console.error('Error downloading report:', error);
      toast.error('Failed to download report');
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
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!conversation) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Conversation not found</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-cyan-100 p-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <Button
            variant="ghost"
            onClick={() => navigate('/doctor/dashboard')}
            className="flex items-center gap-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Button>
          <div className="flex gap-2">
            {editMode ? (
              <>
                <Button onClick={handleSave} className="flex items-center gap-2">
                  <Save className="h-4 w-4" />
                  Save Changes
                </Button>
                <Button variant="outline" onClick={() => setEditMode(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => setEditMode(true)} className="flex items-center gap-2">
                  <Edit className="h-4 w-4" />
                  Edit
                </Button>
                <Button onClick={handleDownloadPDF} className="flex items-center gap-2">
                  <Download className="h-4 w-4" />
                  Download PDF
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Patient Info Card */}
        <Card className="p-6 mb-6 bg-white shadow-md">
          <h1 className="text-2xl font-bold mb-4 text-teal-900">Patient Summary</h1>
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <Label className="text-muted-foreground">Patient Name</Label>
              <p className="font-medium">{conversation?.patient_name || 'N/A'}</p>
            </div>
            <div>
              <Label className="text-muted-foreground">Age</Label>
              <p className="font-medium">{conversation?.patient_age || 'N/A'} years</p>
            </div>
            <div>
              <Label className="text-muted-foreground">Gender</Label>
              <p className="font-medium">{conversation?.patient_gender || 'N/A'}</p>
            </div>
          </div>
        </Card>

        {/* Symptoms */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-teal-800">Reported Symptoms</h2>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => addItem('symptoms')}>
                + Add
              </Button>
            )}
          </div>
          <ul className="space-y-2">
            {reportData.symptoms.map((symptom, idx) => (
              <li key={idx} className="flex items-center gap-2">
                {editMode ? (
                  <>
                    <Input
                      value={symptom}
                      onChange={(e) => updateItem('symptoms', idx, e.target.value)}
                      placeholder="Symptom"
                    />
                    <Button size="sm" variant="destructive" onClick={() => removeItem('symptoms', idx)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <span>• {symptom}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {/* Possible Conditions */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-teal-800">Possible Conditions</h2>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => addItem('possible_conditions')}>
                + Add
              </Button>
            )}
          </div>
          <ul className="space-y-2">
            {reportData.possible_conditions.map((condition, idx) => (
              <li key={idx} className="flex items-center gap-2">
                {editMode ? (
                  <>
                    <Input
                      value={condition}
                      onChange={(e) => updateItem('possible_conditions', idx, e.target.value)}
                      placeholder="Condition"
                    />
                    <Button size="sm" variant="destructive" onClick={() => removeItem('possible_conditions', idx)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <span>• {condition}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {/* Suggested Tests */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-teal-800">Suggested Medical Tests</h2>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => addItem('suggested_tests')}>
                + Add
              </Button>
            )}
          </div>
          <ul className="space-y-2">
            {reportData.suggested_tests.map((test, idx) => (
              <li key={idx} className="flex items-center gap-2">
                {editMode ? (
                  <>
                    <Input
                      value={test}
                      onChange={(e) => updateItem('suggested_tests', idx, e.target.value)}
                      placeholder="Test"
                    />
                    <Button size="sm" variant="destructive" onClick={() => removeItem('suggested_tests', idx)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <span>• {test}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {/* Medications */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-teal-800">Previously Taken Medicines</h2>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => addItem('medications')}>
                + Add
              </Button>
            )}
          </div>
          {reportData.medications.length > 0 ? (
            <ul className="space-y-2">
              {reportData.medications.map((med, idx) => (
                <li key={idx} className="flex items-center gap-2">
                  {editMode ? (
                    <>
                      <Input
                        value={med}
                        onChange={(e) => updateItem('medications', idx, e.target.value)}
                        placeholder="Medication"
                      />
                      <Button size="sm" variant="destructive" onClick={() => removeItem('medications', idx)}>
                        Remove
                      </Button>
                    </>
                  ) : (
                    <span>• {med}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No medications reported.</p>
          )}
        </Card>

        {/* Medicines (OTC) */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-teal-800">Suggested OTC Medicines</h2>
            {editMode && (
              <Button size="sm" variant="outline" onClick={() => addItem('medicines')}>
                + Add
              </Button>
            )}
          </div>
          {reportData.medicines.length > 0 ? (
            <ul className="space-y-2">
              {reportData.medicines.map((med, idx) => (
                <li key={idx} className="flex items-center gap-2">
                  {editMode ? (
                    <>
                      <Input
                        value={med}
                        onChange={(e) => updateItem('medicines', idx, e.target.value)}
                        placeholder="Medicine"
                      />
                      <Button size="sm" variant="destructive" onClick={() => removeItem('medicines', idx)}>
                        Remove
                      </Button>
                    </>
                  ) : (
                    <span>• {med}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No OTC suggestions yet.</p>
          )}
        </Card>

        {/* Doctor Notes */}
        <Card className="p-6 mb-4 bg-white shadow-md">
          <h2 className="text-lg font-semibold text-teal-800 mb-3">Doctor's Notes</h2>
          {editMode ? (
            <Textarea
              value={reportData.doctor_notes}
              onChange={(e) => setReportData({ ...reportData, doctor_notes: e.target.value })}
              placeholder="Add notes here..."
              rows={6}
              className="w-full"
            />
          ) : (
            <p className="text-sm text-gray-700 whitespace-pre-wrap">
              {reportData.doctor_notes || 'No notes added yet.'}
            </p>
          )}
        </Card>

        {/* Attachments */}
        {conversation?.messages?.some((m) => m.image_url) && (
          <Card className="p-6 mb-4 bg-white shadow-md">
            <h2 className="text-lg font-semibold text-teal-800 mb-3">Attachments</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {conversation.messages
                .filter((m) => m.image_url)
                .map((m, idx) => (
                  <a
                    key={idx}
                    href={m.image_url}
                    target="_blank"
                    rel="noreferrer"
                    className="block"
                    title={m.timestamp}
                    onClick={(e) => {
                      // Use modal instead of navigating away
                      e.preventDefault();
                      setSelectedImage(m.image_url);
                    }}
                  >
                    <img
                      src={m.image_url}
                      alt="Attachment"
                      className="h-48 w-48 md:h-64 md:w-64 object-contain rounded border cursor-zoom-in"
                      loading="lazy"
                    />
                  </a>
                ))}
            </div>
          </Card>
        )}
      </div>

      {/* Fullscreen Image Modal */}
      {selectedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setSelectedImage(null)}
        >
          <img
            src={selectedImage}
            alt="Full view"
            className="max-h-[85vh] w-auto rounded shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
