"use client";

import { MessagesSquare } from 'lucide-react';

export default function DashboardEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-full w-full bg-gray-50">
      <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mb-6 shadow-sm">
        <MessagesSquare className="w-8 h-8 text-blue-600" />
      </div>
      <h2 className="text-xl font-semibold text-gray-900 tracking-tight">Your Messages</h2>
      <p className="mt-2 text-sm text-gray-500 max-w-sm text-center">
        Select an existing conversation from the sidebar or search for an exact username to start a new private chat.
      </p>
    </div>
  );
}
