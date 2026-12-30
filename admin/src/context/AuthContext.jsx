import { createContext, useContext, useEffect, useState } from 'react';
import { adminApi, authStorage } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = authStorage.get();
    if (!token) {
      setLoading(false);
      return;
    }

    adminApi
      .me()
      .then((res) => {
        setAdmin(res.data.data);
      })
      .catch(() => {
        authStorage.clear();
        setAdmin(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const login = async (email, password) => {
    const res = await adminApi.login({ email, password });
    const { token, admin: adminData } = res.data.data;
    authStorage.set(token);
    setAdmin(adminData);
    return adminData;
  };

  const logout = () => {
    authStorage.clear();
    setAdmin(null);
  };

  return (
    <AuthContext.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
