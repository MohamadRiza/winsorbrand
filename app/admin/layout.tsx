import { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAccessToken } from '@/lib/jwt';
import { Toaster } from 'react-hot-toast';
import SidebarClientWrapper from '@/components/Admin/SidebarClientWrapper';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // ✅ SERVER-SIDE AUTH CHECK
  const cookieStore = await cookies();
  const accessToken = cookieStore.get('admin_access_token')?.value;
  const userType = cookieStore.get('winsor_user_type')?.value;
  const loginPath = userType === 'staff' ? '/staff/login' : '/admin/login';

  if (!accessToken) {
    redirect(loginPath);
  }

  const payload = verifyAccessToken(accessToken);
  
  if (!payload) {
    redirect(loginPath);
  }

  return (
    <div style={{ 
      display: 'flex', 
      minHeight: '100vh', 
      backgroundColor: '#F4F2EC',
      backgroundImage: 'radial-gradient(ellipse 85% 50% at 100% 0%, rgba(201, 161, 74, 0.08), transparent 60%), radial-gradient(ellipse 65% 45% at 0% 100%, rgba(139, 105, 20, 0.045), transparent 55%)',
    }}>
      <SidebarClientWrapper />
      
      <main style={{ 
        flex: 1, 
        marginLeft: 'var(--sidebar-width, 260px)',
        padding: 'var(--main-padding, 24px 32px)',
        transition: 'margin-left 0.3s cubic-bezier(0.4, 0, 0.2, 1), padding 0.3s ease',
        minHeight: '100vh',
        boxSizing: 'border-box',
        width: '100%',
        overflowX: 'hidden'
      }}>
        {children}
      </main>
    </div>
  );
}