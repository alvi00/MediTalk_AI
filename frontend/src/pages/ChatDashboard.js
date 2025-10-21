import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import axios from 'axios';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ScrollArea } from '../components/ui/scroll-area';
import { Plus, MessageCircle, LogOut, User } from 'lucide-react';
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

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString();
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex justify-between items-center">
            <h1 className="text-2xl font-bold text-gray-900">Your Chats</h1>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 text-gray-600">
                <User className="h-4 w-4" />
                <span>{user?.name}</span>
              </div>
              <Button variant="outline" onClick={logout}>
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        <div className="mb-6">
          <Button onClick={createNewChat} disabled={loading} className="mb-4">
            <Plus className="h-4 w-4 mr-2" />
            {loading ? 'Creating...' : 'New Chat'}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {chats.map((chat) => (
            <Card 
              key={chat.id} 
              className="cursor-pointer hover:shadow-lg transition-shadow"
              onClick={() => navigate(`/chat/${chat.id}`)}
            >
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <MessageCircle className="h-5 w-5" />
                  Chat Session
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 mb-2">
                  Created: {formatDate(chat.created_at)}
                </p>
                <p className="text-sm text-gray-600 mb-2">
                  Messages: {chat.messages?.length || 0}
                </p>
                {chat.messages && chat.messages.length > 0 && (
                  <p className="text-sm text-gray-500 truncate">
                    Last: {chat.messages[chat.messages.length - 1].content.substring(0, 100)}...
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        {chats.length === 0 && (
          <div className="text-center py-12">
            <MessageCircle className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-gray-900 mb-2">No chats yet</h3>
            <p className="text-gray-600 mb-4">Create your first chat to get started</p>
            <Button onClick={createNewChat} disabled={loading}>
              <Plus className="h-4 w-4 mr-2" />
              Create New Chat
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
