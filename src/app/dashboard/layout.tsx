"use client";

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Strict route protection
  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router, mounted]);

  // Prevent UI flash during auth check
  if (!mounted || loading || !user) {
    return null;
  }

  // Check if we are currently inside a specific chat room
  const isChatRoute = pathname?.includes('/chat/');

  return (
    <div className="flex h-screen w-full bg-white overflow-hidden text-gray-900">
      {/* Left Sidebar Panel - Full width on mobile if NOT in chat. Hidden on mobile if IN chat. */}
      <div className={`${isChatRoute ? 'hidden md:flex' : 'flex'} w-full md:w-80 h-full border-r border-gray-200 shrink-0`}>
        <Sidebar />
      </div>
      
      {/* Right Main Content - Hidden on mobile if NOT in chat. Full width on mobile if IN chat. */}
      <main className={`${!isChatRoute ? 'hidden md:flex' : 'flex'} flex-1 bg-white relative flex-col h-full`}>
        {children}
      </main>
    </div>
  );
}