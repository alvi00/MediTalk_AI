import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ScrollArea } from '../components/ui/scroll-area';
import { Plus, MessageCircle, LogOut, User, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export default function ChatDashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [chats, setChats] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadChats();
  }, []);

  const loadChats = async () => {
    try {
      const response = await axios.get(`${API}/chats`);
      setChats(response.data.chats);
    } catch (error) {
      toast.error('Failed to load chats');
    }
  };

  const createNewChat = async () => {
    setLoading(true);
    try {
      const response = await axios.post(`${API}/chats`);
      const newChat = response.data;
      toast.success('New chat created!');
      navigate(`/chat/${newChat.id}`);
    } catch (error) {
      toast.error('Failed to create new chat');
    } finally {
      setLoading(false);
    }
  };

  // NEW: Delete from UI only (not from database)
  const handleDeleteFromUI = (chatId, e) => {
    e.stopPropagation(); // Prevent card click navigation
    setChats(chats.filter(chat => chat.id !== chatId));
    toast.success('Chat removed from your view (still visible to doctor)');
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-cyan-100">
      <div className="max-w-6xl mx-auto p-6">
        {/* Header */}
        <div className="flex justify-between items-center mb-8">
          <div className="flex items-center gap-3">
            <MessageCircle className="h-8 w-8 text-teal-600" />
            <h1 className="text-3xl font-bold text-teal-900">Your Conversations</h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-lg shadow">
              <User className="h-4 w-4 text-teal-600" />
              <span className="text-sm font-medium">{user?.name}</span>
            </div>
            <Button variant="outline" onClick={logout}>
              <LogOut className="h-4 w-4 mr-2" />
              Logout
            </Button>
          </div>
        </div>

        {/* New Chat Button */}
        <Button
          onClick={createNewChat}
          disabled={loading}
          className="mb-6 bg-teal-600 hover:bg-teal-700"
        >
          <Plus className="h-4 w-4 mr-2" />
          Start New Conversation
        </Button>

        {/* Chats List */}
        <ScrollArea className="h-[calc(100vh-250px)]">
          {chats.length === 0 ? (
            <Card className="text-center py-12 bg-white/50">
              <CardContent>
                <MessageCircle className="h-16 w-16 text-teal-300 mx-auto mb-4" />
                <p className="text-gray-600 text-lg">No conversations yet</p>
                <p className="text-sm text-gray-500 mt-2">Create your first chat to get started</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {chats.map((chat) => (
                <Card
                  key={chat.id}
                  className="cursor-pointer hover:shadow-lg transition-shadow bg-white relative"
                  onClick={() => navigate(`/chat/${chat.id}`)}
                >
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between">
                      <span className="text-teal-800">Conversation</span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-normal text-gray-500">
                          Created: {formatDate(chat.created_at)}
                        </span>
                        {/* NEW: Delete button */}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:text-red-700 hover:bg-red-50"
                          onClick={(e) => handleDeleteFromUI(chat.id, e)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-gray-600">
                      Messages: {chat.messages?.length || 0}
                    </p>
                    {chat.messages && chat.messages.length > 0 && (
                      <p className="text-xs text-gray-500 mt-2">
                        Last: {chat.messages[chat.messages.length - 1].content.substring(0, 100)}...
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </ScrollArea>
      </div>
    </div>
  );
}
