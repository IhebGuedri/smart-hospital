import React, { useState } from 'react'
import { Navbar } from './Navbar'
import { Sidebar } from './Sidebar'

export function AppLayout({ children, currentRoute, onNavigate }) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const isAuthRoute = currentRoute === '/login' || currentRoute === '/register'

  if (isAuthRoute) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-space-sm sm:p-space-md">
        {children}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface flex flex-col text-on-surface">
      <Navbar
        currentRoute={currentRoute}
        onNavigate={onNavigate}
        onToggleMobileSidebar={() => setMobileSidebarOpen(true)}
      />

      <Sidebar
        currentRoute={currentRoute}
        onNavigate={onNavigate}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="pl-0 lg:pl-64 flex-1 flex flex-col">
        <main className="w-full flex-1 pt-16 bg-surface px-space-md sm:px-space-lg py-space-lg">
          {children}
        </main>
      </div>
    </div>
  )
}

export default AppLayout