import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import { ScrollArea } from '../components/ui/scroll-area';
import { Card } from '../components/ui/card';
import { Mic, MicOff, Send, Upload, FileText, Loader2, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export default function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [conversation, setConversation] = useState(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const synthesisRef = useRef(null);

  // Load conversation
  useEffect(() => {
    loadConversation();
  }, [conversationId]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Setup Web Speech API
  useEffect(() => {
    if ('webkitSpeechRecognition' in window) {
      const recognition = new window.webkitSpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setInputMessage(transcript);
        setIsListening(false);
      };

      recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
        toast.error('Voice input failed');
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }

    // Setup speech synthesis
    if ('speechSynthesis' in window) {
      synthesisRef.current = window.speechSynthesis;
    }

    return () => {
      if (recognitionRef.current) recognitionRef.current.stop();
      if (synthesisRef.current) synthesisRef.current.cancel();
    };
  }, []);

  const loadConversation = async () => {
    try {
      const response = await axios.get(`${API}/conversations/${conversationId}`);
      setConversation(response.data);
      setMessages(response.data.messages || []);
    } catch (error) {
      console.error('Error loading conversation:', error);
      toast.error('Failed to load conversation');
    }
  };

  const startListening = () => {
    if (recognitionRef.current && !isListening) {
      setIsListening(true);
      recognitionRef.current.start();
    }
  };

  const stopListening = () => {
    if (recognitionRef.current && isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    }
  };

  const speak = (text) => {
    if (synthesisRef.current && voiceEnabled) {
      synthesisRef.current.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      utterance.pitch = 1;
      utterance.volume = 1;
      synthesisRef.current.speak(utterance);
    }
  };

  const sendMessage = async () => {
    if (!inputMessage.trim()) return;

    const userMessage = {
      role: 'user',
      content: inputMessage,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputMessage('');
    setLoading(true);

    try {
      const response = await axios.post(`${API}/chat`, {
        conversation_id: conversationId,
        message: inputMessage,
      });

      const aiMessage = response.data.message;
      setMessages((prev) => [...prev, aiMessage]);
      speak(aiMessage.content);

      if (response.data.should_end_conversation) {
        toast.success('Conversation complete! You can now view the summary.');
      }
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
    } finally {
      setLoading(false);
    }
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = reader.result.split(',')[1];
      setLoading(true);
      try {
        await axios.post(`${API}/analyze-image`, {
          conversation_id: conversationId,
          image_base64: base64,
          prompt: 'Analyze this medical report/image and provide insights.',
        });
        await loadConversation();
        toast.success('Image analyzed successfully');
      } catch (error) {
        console.error('Error analyzing image:', error);
        toast.error('Failed to analyze image');
      } finally {
        setLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // 🔥 The magic button
const handleFinishTalk = async () => {
  try {
    setLoading(true);
    toast.info('Analyzing conversation summary...');

    const response = await axios.post(`${API}/chat`, {
      conversation_id: conversationId,
      message: 'End of conversation. Please extract the reported symptoms, possible conditions, and suggested medical tests.',
      end_conversation: true,
    });

    console.log('AI summary:', response.data.analysis); // <-- debug
    toast.success('Summary generated successfully!');
    navigate(`/summary/${conversationId}`);
  } catch (error) {
    console.error('Error finishing talk:', error);
    toast.error('Failed to generate summary');
  } finally {
    setLoading(false);
  }
};


  const handleGenerateSummary = () => {
    navigate(`/summary/${conversationId}`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-blue-50">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 backdrop-blur-md bg-white/70 border-b border-teal-100">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <Button
              data-testid="back-button"
              variant="ghost"
              size="icon"
              onClick={() => navigate('/')}
              className="hover:bg-teal-100"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold text-teal-900">MediTalk AI</h1>
              {conversation && (
                <p className="text-sm text-slate-600">{conversation.patient_name}</p>
              )}
            </div>
          </div>
          <div className="flex space-x-3">
            <Button
              onClick={handleFinishTalk}
              className="bg-rose-600 hover:bg-rose-700 text-white rounded-full"
            >
              <FileText className="w-4 h-4 mr-2" />
              Finish Talk
            </Button>
            <Button
              data-testid="generate-summary-btn"
              onClick={handleGenerateSummary}
              className="bg-teal-600 hover:bg-teal-700 text-white rounded-full"
            >
              <FileText className="w-4 h-4 mr-2" />
              Generate Summary
            </Button>
          </div>
        </div>
      </header>

      {/* Chat Area */}
      <div className="pt-24 pb-32 px-6">
        <div className="max-w-4xl mx-auto">
          <ScrollArea className="h-[calc(100vh-300px)]">
            <div className="space-y-4 pb-4">
              {messages.map((msg, index) => (
                <div
                  key={index}
                  data-testid={`message-${msg.role}-${index}`}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <Card
                    className={`max-w-[75%] p-4 ${
                      msg.role === 'user'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-800 border-slate-200'
                    } shadow-md`}
                  >
                    {msg.image_url && (
                      <div className="mb-2 text-sm opacity-80">📎 Medical image uploaded</div>
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    <p
                      className={`text-xs mt-2 ${
                        msg.role === 'user' ? 'text-teal-100' : 'text-slate-500'
                      }`}
                    >
                      {new Date(msg.timestamp).toLocaleTimeString()}
                    </p>
                  </Card>
                </div>
              ))}
              {loading && (
                <div className="flex justify-start">
                  <Card className="bg-white p-4 border-slate-200 shadow-md">
                    <div className="flex items-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                      <span className="text-slate-600">AI is thinking...</span>
                    </div>
                  </Card>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>
        </div>
      </div>

      {/* Input Area */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-teal-100 shadow-lg">
        <div className="max-w-4xl mx-auto px-6 py-4">
          <div className="flex items-end space-x-3">
            <div className="flex-1">
              <Textarea
                data-testid="message-input"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Type your symptoms or medical concerns..."
                className="min-h-[60px] resize-none border-slate-300 focus:border-teal-500 focus:ring-teal-500"
                disabled={loading || isListening}
              />
            </div>
            <div className="flex space-x-2">
              <Button
                data-testid="voice-toggle-btn"
                variant={isListening ? 'default' : 'outline'}
                size="icon"
                onClick={isListening ? stopListening : startListening}
                disabled={loading}
                className={`h-[60px] w-[60px] rounded-xl ${
                  isListening
                    ? 'bg-red-500 hover:bg-red-600 text-white'
                    : 'border-teal-600 text-teal-600 hover:bg-teal-50'
                }`}
              >
                {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </Button>
              <input
                type="file"
                id="image-upload"
                accept="image/*"
                className="hidden"
                onChange={handleImageUpload}
              />
              <Button
                data-testid="upload-image-btn"
                variant="outline"
                size="icon"
                onClick={() => document.getElementById('image-upload').click()}
                disabled={loading}
                className="h-[60px] w-[60px] rounded-xl border-teal-600 text-teal-600 hover:bg-teal-50"
              >
                <Upload className="w-5 h-5" />
              </Button>
              <Button
                data-testid="send-message-btn"
                onClick={sendMessage}
                disabled={loading || !inputMessage.trim()}
                className="h-[60px] w-[60px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white"
              >
                <Send className="w-5 h-5" />
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-between mt-3">
            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={voiceEnabled}
                onChange={(e) => setVoiceEnabled(e.target.checked)}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="text-sm text-slate-600">Voice replies</span>
            </label>
            <p className="text-xs text-slate-500">Press Enter to send • Shift+Enter for new line</p>
          </div>
        </div>
      </div>
    </div>
  );
}
