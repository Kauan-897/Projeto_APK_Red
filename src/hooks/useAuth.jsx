import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { clearArea } from '../lib/area';
import { registerDevice } from '../lib/device';

const AuthContext = createContext({});

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState(false);
  // Situação da assinatura da igreja (teste, pago, somente leitura...)
  const [access, setAccess] = useState(null);
  // Situação dos consentimentos LGPD (termos, dados religiosos, filhos)
  const [consents, setConsents] = useState(null);
  // Igreja em que o admin da plataforma está em modo suporte
  const [support, setSupport] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async () => {
    // Perfil completo só pela função my_profile (minimização de dados, LGPD).
    const { data, error } = await supabase.rpc('my_profile').single();

    if (error) {
      console.error('Erro ao ler o perfil:', error);
      // Sessão de um usuário que não existe mais: encerra para voltar ao login.
      if (error.code === 'PGRST116') {
        await supabase.auth.signOut();
        return;
      }
      // Mantém o perfil já carregado, se houver; sem ele, a tela mostra o aviso de erro.
      setProfileError(true);
      setLoading(false);
      return;
    }
    setProfileError(false);
    let inSupport = null;
    if (data?.role === 'desenvolvedor') {
      const { data: status } = await supabase.rpc('support_status');
      inSupport = status ?? null;
    }
    setSupport(inSupport);
    // As telas usam profile.church_id; em suporte, ela é a igreja atendida.
    const current = inSupport ? { ...data, church_id: inSupport.church_id, branch_id: null } : data;
    setProfile(current);

    const { data: consentData } = await supabase.rpc('consent_status');
    setConsents(consentData ?? null);

    if (current?.church_id) {
      const { data: accessData } = await supabase.rpc('my_church_access');
      setAccess(accessData ?? null);
    } else {
      setAccess(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile();
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        // setTimeout evita chamar o Supabase dentro do callback de auth (deadlock conhecido)
        setTimeout(() => fetchProfile(), 0);
      } else {
        setProfile(null);
        setSupport(null);
        setProfileError(false);
        setAccess(null);
        clearArea();
        setConsents(null);
        setLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) await fetchProfile();
  }, [user, fetchProfile]);

  // Uma vez por abertura do app: avisa o titular se a conta entrou em um aparelho novo.
  const profileId = profile?.id;
  useEffect(() => {
    if (profileId) registerDevice();
  }, [profileId]);

  const logout = async () => {
    await supabase.auth.signOut();
  };

  const value = {
    user,
    profile,
    profileError,
    access,
    support,
    consents,
    loading,
    logout,
    refreshProfile,
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components -- hook exportado junto do Provider
export const useAuth = () => {
  return useContext(AuthContext);
};
