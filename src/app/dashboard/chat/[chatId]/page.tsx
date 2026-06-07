"use client";

import { useEffect, useState, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { Send, UserCircle2, Loader2, AlertCircle, SmilePlus, ArrowLeft } from 'lucide-react';
import EmojiPicker, { Theme, EmojiClickData } from 'emoji-picker-react';

type Message = {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  reactions?: Record<string, string[]>;
};

type Profile = {
  id: string;
  username: string;
  display_name: string;
};

export default function ChatRoom() {
  const params = useParams<{ chatId: string }>();
  const chatId = params?.chatId;
  const router = useRouter();
  const { user } = useAuth();
  
  const [messages, setMessages] = useState<Message[]>([]);
  const [otherUser, setOtherUser] = useState<Profile | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  
  const [showInputPicker, setShowInputPicker] = useState(false);
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (!user || !chatId) return;

    let isMounted = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const loadChat = async () => {
      try {
        setLoading(true);
        setError('');

        // 1. Verify access and get the other user's profile
        const { data: participants, error: partError } = await supabase
          .from('chat_participants')
          .select(`user_id, profiles(id, username, display_name)`)
          .eq('chat_id', chatId);

        if (partError) throw partError;
        
        // Check if the current user is actually in this chat
        const isParticipant = participants?.some(p => p.user_id === user.id);
        if (!isParticipant) {
          throw new Error("You do not have access to this chat.");
        }

        // Identify the other participant
        const otherParticipant = participants?.find(p => p.user_id !== user.id);
        if (otherParticipant && otherParticipant.profiles) {
          setOtherUser(Array.isArray(otherParticipant.profiles) 
            ? otherParticipant.profiles[0] 
            : otherParticipant.profiles);
        }

        // 2. Fetch historical messages
        const { data: history, error: historyError } = await supabase
          .from('messages')
          .select('*')
          .eq('chat_id', chatId)
          .order('created_at', { ascending: true });

        if (historyError) throw historyError;

        if (isMounted && history) {
          setMessages(history);
        }
// 3. Subscribe to real-time inserts and updates for this exact chat room
        
        // BULLETPROOF FIX: Generate a cryptographically random channel name.
        // This forces Supabase to treat every single chat switch as a 100% brand new 
        // connection, completely bypassing the "already subscribed" WebSocket crashes.
        const uniqueChannelName = `room_${chatId}_${Math.random().toString(36).substring(2, 10)}`;
        
        channel = supabase.channel(uniqueChannelName);

        channel
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'messages',
              filter: `chat_id=eq.${chatId}`,
            },
            (payload) => {
              if (payload.eventType === 'INSERT') {
                const newMsg = payload.new as Message;
                setMessages((prev) => {
                  if (prev.some(m => m.id === newMsg.id)) return prev;
                  return [...prev, newMsg];
                });
              } else if (payload.eventType === 'UPDATE') {
                const updatedMsg = payload.new as Message;
                setMessages(prev => prev.map(m => m.id === updatedMsg.id ? updatedMsg : m));
              }
            }
          )
          .subscribe();
      } catch (err: any) {
        if (isMounted) {
          setError(err.message || 'Failed to load chat.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadChat();

    return () => {
      isMounted = false;
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [chatId, user]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !chatId || !newMessage.trim() || sending) return;

    const content = newMessage.trim();
    setNewMessage(''); // Optimistically clear input
    setSending(true);

    try {
      const { error: sendError } = await supabase
        .from('messages')
        .insert([
          {
            chat_id: chatId,
            sender_id: user.id,
            content: content,
          }
        ]);

      if (sendError) {
        throw new Error(sendError.message);
      }
      
    } catch (err: any) {
      console.error('Failed to send message:', err);
      // Revert the text box if it failed (fallback)
      setNewMessage(content);
      setError('Failed to send message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleReaction = async (messageId: string, emojiObj: EmojiClickData | { emoji: string }) => {
    setReactionPickerId(null);
    if (!user) return;

    const emoji = emojiObj.emoji;
    const msg = messages.find(m => m.id === messageId);
    if (!msg) return;

    const currentReactions = msg.reactions || {};
    const usersWithEmoji = currentReactions[emoji] || [];
    
    let newUsersWithEmoji;
    if (usersWithEmoji.includes(user.id)) {
      newUsersWithEmoji = usersWithEmoji.filter(id => id !== user.id);
    } else {
      newUsersWithEmoji = [...usersWithEmoji, user.id];
    }

    const newReactions = { ...currentReactions };
    if (newUsersWithEmoji.length === 0) {
      delete newReactions[emoji];
    } else {
      newReactions[emoji] = newUsersWithEmoji;
    }

    // Optimistic UI
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, reactions: newReactions } : m));

    try {
      await supabase.from('messages').update({ reactions: newReactions }).eq('id', messageId);
    } catch (err) {
      console.error('Failed to save reaction:', err);
    }
  };

  const handleInputEmojiSelect = (emojiObj: EmojiClickData) => {
    setNewMessage(prev => prev + emojiObj.emoji);
    setShowInputPicker(false);
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-50 h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-gray-50 h-full p-6 text-center">
        <AlertCircle className="w-12 h-12 text-red-400 mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-1">Access Denied</h3>
        <p className="text-sm text-gray-500">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white relative">
      {/* Chat Room Header */}
      <div className="h-16 px-4 md:px-6 border-b border-gray-200 bg-white flex items-center space-x-3 shrink-0 shadow-sm z-10 text-gray-900">
        {/* Mobile Back Button */}
        <button 
          onClick={() => router.push('/dashboard')}
          className="md:hidden p-2 -ml-2 text-gray-500 hover:text-gray-900 rounded-full hover:bg-gray-100 transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 shrink-0">
          <UserCircle2 className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-900 truncate">
            {otherUser?.display_name || 'Loading user...'}
          </h2>
          <p className="text-xs text-gray-500 truncate">
            {otherUser ? `@${otherUser.username}` : '...'}
          </p>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-6 bg-slate-50 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 space-y-3">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center">
              <UserCircle2 className="w-8 h-8 text-gray-300" />
            </div>
            <p className="text-sm font-medium text-gray-500">This is the beginning of your chat history.</p>
            <p className="text-xs">Say hello!</p>
          </div>
        ) : (
          messages.map((message,index) => {
            const isMe = message.sender_id === user?.id;
            const reactions = message.reactions || {};
            const reactionEntries = Object.entries(reactions);

            return (
              <div 
                key={message.id} 
                className={`group flex ${isMe ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`relative flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[75%]`}>
                  <div className="flex items-center space-x-2">
                    {!isMe && (
                      <button
                        onClick={() => setReactionPickerId(message.id)}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 shrink-0 mt-auto mb-1"
                        title="Add reaction"
                      >
                        <SmilePlus className="w-4 h-4" />
                      </button>
                    )}
                    <div 
                      className={`relative rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                        isMe 
                          ? 'bg-blue-600 text-white rounded-br-sm' 
                          : 'bg-white border border-gray-100 text-gray-900 rounded-bl-sm'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    </div>
                    {isMe && (
                      <button
                        onClick={() => setReactionPickerId(message.id)}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 shrink-0 mt-auto mb-1"
                        title="Add reaction"
                      >
                        <SmilePlus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  
                  {/* Reaction Badges inline */}
                  {reactionEntries.length > 0 && (
                    <div className={`flex flex-wrap gap-1 mt-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                      {reactionEntries.map(([emoji, userIds]) => {
                        const hasReacted = userIds.includes(user!.id);
                        return (
                          <button
                            key={emoji}
                            onClick={() => handleReaction(message.id, { emoji })}
                            className={`flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-xs font-medium border ${
                              hasReacted ? 'bg-blue-50 border-blue-200' : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="text-gray-500">{userIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  
                  {/* Reaction Picker Popup */}
                  {reactionPickerId === message.id && (
                    <div className={`absolute z-50 ${index < 3 ? 'top-full mt-2' : 'bottom-full mb-2'} ${isMe ? 'right-0' : 'left-0'}`}>
                      <div className="fixed inset-0 z-40" onClick={() => setReactionPickerId(null)} />
                      <div className="relative z-50 shadow-2xl rounded-lg">
                        <EmojiPicker 
                          onEmojiClick={(emoji) => handleReaction(message.id, emoji)}
                          theme={Theme.LIGHT}
                          width={300}
                          height={400}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        {/* Invisible anchor for auto-scroll */}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Input Area */}
      <div className="p-4 bg-white border-t border-gray-200 shrink-0 relative">
        {showInputPicker && (
          <div className="absolute z-30 bottom-full right-4 mb-2">
            <div className="fixed inset-0 z-20" onClick={() => setShowInputPicker(false)} />
            <div className="relative z-30 shadow-xl rounded-lg">
              <EmojiPicker 
                onEmojiClick={handleInputEmojiSelect}
                theme={Theme.LIGHT}
                width={300}
                height={400}
              />
            </div>
          </div>
        )}
        <form 
          onSubmit={handleSendMessage}
          className="flex items-center space-x-2 bg-gray-50 border border-gray-200 rounded-full pl-4 pr-1 py-1 focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-transparent transition-all"
        >
          <input
            type="text"
            className="flex-1 bg-transparent text-sm text-gray-900 focus:outline-none placeholder-gray-400 py-2.5"
            placeholder="Write a message..."
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            disabled={sending}
            autoFocus
          />
          <button
            type="button"
            onClick={() => setShowInputPicker(p => !p)}
            className="w-10 h-10 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors rounded-full hover:bg-gray-100 shrink-0"
          >
            <SmilePlus className="w-5 h-5" />
          </button>
          <button
            type="submit"
            disabled={!newMessage.trim() || sending}
            className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white shrink-0 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-blue-700 transition-colors"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4 ml-0.5" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}