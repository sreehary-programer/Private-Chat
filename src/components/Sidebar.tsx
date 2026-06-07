"use client";

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import UserSearch from './UserSearch';
import { LogOut, MessagesSquare, UserCircle2, Loader2 } from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';

type ChatPreview = {
  chat_id: string;
  other_user: {
    id: string;
    username: string;
    display_name: string;
  };
};

export default function Sidebar() {
  const { user, logout } = useAuth();
  const [chats, setChats] = useState<ChatPreview[]>([]);
  const [loading, setLoading] = useState(true);
  
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!user) return;

    const loadChats = async () => {
      try {
        // 1. Get all chat IDs the current user is a part of
        const { data: myParticipations, error: myError } = await supabase
          .from('chat_participants')
          .select('chat_id')
          .eq('user_id', user.id);

        if (myError) throw myError;

        if (!myParticipations || myParticipations.length === 0) {
          setChats([]);
          setLoading(false);
          return;
        }

        const chatIds = myParticipations.map(p => p.chat_id);

        // 2. Query the *other* participants in these exact chats to display their names
        const { data: otherParticipants, error: otherError } = await supabase
          .from('chat_participants')
          .select(`
            chat_id,
            profiles ( id, username, display_name )
          `)
          .in('chat_id', chatIds)
          .neq('user_id', user.id);

        if (otherError) throw otherError;

        if (otherParticipants) {
          // Format structural payload ensuring the join resolved correctly
          const formattedChats: ChatPreview[] = otherParticipants.map((row: any) => ({
            chat_id: row.chat_id,
            other_user: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
          }));
          
          setChats(formattedChats);
        }
      } catch (e) {
        console.error('Error loading chats:', e);
      } finally {
        setLoading(false);
      }
    };

    loadChats();

    // Set up a Realtime Subscription listening for new chats we're added to
    const channel = supabase.channel('sidebar-chats')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_participants',
          filter: `user_id=eq.${user.id}`
        },
        () => {
          // Refresh the sidebar when a new participation row is inserted for our User ID
          loadChats();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  if (!user) return null;

  return (
    // FIXED: Changed w-80 h-screen to w-full h-full so layout.tsx can control the width
    <div className="flex flex-col w-full h-full bg-white">
      {/* Current User Header */}
      <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
        <div className="flex items-center space-x-3 overflow-hidden pr-2">
          <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold shrink-0">
            {user.display_name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-sm text-gray-900 truncate">{user.display_name}</p>
            <p className="text-xs text-gray-500 truncate">@{user.username}</p>
          </div>
        </div>
        <button 
          onClick={logout} 
          title="Sign out"
          className="p-2 text-gray-400 hover:text-red-600 transition-colors rounded-full hover:bg-gray-200 shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      <UserSearch />

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="w-6 h-6 animate-spin text-gray-300" />
          </div>
        ) : chats.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-gray-400 h-full">
            <MessagesSquare className="w-12 h-12 mb-3 text-gray-200" />
            <p className="text-sm font-medium">No active chats</p>
            <p className="text-xs mt-1 text-gray-400 max-w-[200px]">Search for a precise username above to start a conversation.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {chats.map((chat) => {
              const isActive = pathname === `/dashboard/chat/${chat.chat_id}`;
              return (
                <button
                  key={chat.chat_id}
                  onClick={() => router.push(`/dashboard/chat/${chat.chat_id}`)}
                  className={`w-full text-left p-4 flex items-center space-x-3 hover:bg-gray-50 transition-colors ${
                    isActive ? 'bg-blue-50/50 hover:bg-blue-50/50' : ''
                  }`}
                >
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-blue-200 text-blue-700' : 'bg-gray-100 text-gray-500'
                  }`}>
                    <UserCircle2 className="w-6 h-6" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`font-medium text-sm truncate ${isActive ? 'text-blue-900' : 'text-gray-900'}`}>
                      {chat.other_user.display_name}
                    </p>
                    <p className="text-xs text-gray-500 truncate">@{chat.other_user.username}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
