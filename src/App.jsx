import React, { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './hooks/useAuth';

// Páginas Provisórias (Serão criadas em breve)
import LandingPage from './pages/LandingPage';
import Login from './pages/Login';
import DevDashboard from './pages/DevDashboard';
import UserDashboard from './pages/UserDashboard'; // Dashboard para Pastor, Líder, etc.
import EventsPage from './pages/EventsPage'; // Página de Eventos
import MembersPage from './pages/MembersPage'; // Página de Membros
import SchedulesPage from './pages/SchedulesPage'; // Página de Escalas
import Onboarding from './pages/Onboarding';
import InvitePage from './pages/InvitePage';
import InvitesPage from './pages/InvitesPage';
import SubscriptionPage from './pages/SubscriptionPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import ChooseArea from './pages/ChooseArea';
import ProfileStatus from './components/ProfileStatus';
import { getArea, setArea } from './lib/area';
import MyDataPage from './pages/MyDataPage';
import LegalPage from './pages/LegalPage';
import BackupPage from './pages/BackupPage';
import SupportPage from './pages/SupportPage';
import QuestionsPage from './pages/QuestionsPage';
import GroupsPage from './pages/GroupsPage';
import VideosPage from './pages/VideosPage';
import NotificationsPage from './pages/NotificationsPage';
import ConsentGate from './components/ConsentGate';

const ProtectedRoute = ({ children, allowedRoles, allowNoChurch = false, ownChurchOnly = false }) => {
  const { user, profile, support, loading } = useAuth();

  if (loading) return <div>Carregando...</div>;

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Sem perfil não dá para saber cargo nem igreja: nenhuma tela abre.
  if (!profile) return <ProfileStatus />;

  // Conta sem igreja: precisa aceitar um convite ou criar a igreja.
  if (!allowNoChurch && profile && !profile.church_id && profile.role !== 'desenvolvedor') {
    return <Navigate to="/bem-vindo" replace />;
  }

  // Em suporte, páginas da conta do próprio admin ficam fechadas para não confundir as igrejas.
  if (ownChurchOnly && support) return <Navigate to="/dashboard" replace />;

  if (allowedRoles && profile && !allowedRoles.includes(profile.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  // LGPD: nada abre sem o aceite dos termos e do consentimento para dado sensível.
  return <ConsentGate>{children}</ConsentGate>;
};

// Se usuário estiver logado e tentar ir para o login, redireciona
const GuestRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) return null;
  
  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

// /bem-vindo: só para quem está logado e ainda não tem igreja
const OnboardingRoute = () => {
  const { user, profile } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!profile) return <ProfileStatus />;
  if (profile?.church_id || profile?.role === 'desenvolvedor') return <Navigate to="/dashboard" replace />;
  return <ConsentGate><Onboarding /></ConsentGate>;
};

// /dashboard: o admin da plataforma escolhe entre o painel e a própria igreja.
const DashboardRoute = () => {
  const { profile } = useAuth();
  const [area, setAreaState] = useState(getArea);
  if (profile?.role === 'desenvolvedor' && !(area === 'igreja' && profile.church_id)) {
    return <ChooseArea onChooseChurch={() => { setArea('igreja'); setAreaState('igreja'); }} />;
  }
  return <UserDashboard />;
};

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<GuestRoute><LandingPage /></GuestRoute>} />
      <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
      <Route path="/convite/:code" element={<InvitePage />} />
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/termos" element={<LegalPage doc="termos" />} />
      <Route path="/privacidade" element={<LegalPage doc="privacidade" />} />
      <Route path="/backup" element={<ProtectedRoute allowedRoles={['pastor', 'admin', 'supervisor']}><BackupPage /></ProtectedRoute>} />
      <Route path="/suporte" element={<ProtectedRoute allowedRoles={['pastor', 'admin']}><SupportPage /></ProtectedRoute>} />
      <Route path="/duvidas" element={<ProtectedRoute ownChurchOnly><QuestionsPage /></ProtectedRoute>} />
      <Route path="/grupos" element={<ProtectedRoute><GroupsPage /></ProtectedRoute>} />
      <Route path="/videos" element={<ProtectedRoute><VideosPage /></ProtectedRoute>} />
      <Route path="/notificacoes" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
      <Route path="/meus-dados" element={<ProtectedRoute allowNoChurch ownChurchOnly><MyDataPage /></ProtectedRoute>} />
      <Route path="/bem-vindo" element={<OnboardingRoute />} />
      <Route path="/convites" element={<ProtectedRoute allowedRoles={['pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher']}><InvitesPage /></ProtectedRoute>} />
      <Route path="/assinatura" element={<ProtectedRoute ownChurchOnly><SubscriptionPage /></ProtectedRoute>} />
      
      {/* Rota para o Dashboard Dinâmico */}
      <Route 
        path="/dashboard" 
        element={
          <ProtectedRoute>
            <DashboardRoute />
          </ProtectedRoute>
        } 
      />

      <Route path="/admin" element={<ProtectedRoute allowedRoles={['desenvolvedor']}><DevDashboard /></ProtectedRoute>} />

      {/* Rota para Eventos */}
      <Route 
        path="/eventos" 
        element={
          <ProtectedRoute>
            <EventsPage />
          </ProtectedRoute>
        } 
      />

      {/* Rota para Membros e Equipes */}
      <Route 
        path="/membros" 
        element={
          <ProtectedRoute>
            <MembersPage />
          </ProtectedRoute>
        } 
      />

      {/* Rota para Escalas */}
      <Route 
        path="/escalas" 
        element={
          <ProtectedRoute>
            <SchedulesPage />
          </ProtectedRoute>
        } 
      />

      <Route path="/perfil" element={<Navigate to="/meus-dados" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-slate-900 text-white font-sans">
          <Toaster position="top-right" />
          <AppRoutes />
        </div>
      </Router>
    </AuthProvider>
  );
}

export default App;
