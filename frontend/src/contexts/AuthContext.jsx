// src/contexts/AuthContext.jsx
import { createContext, useContext, useState, useEffect } from 'react';
import { authAPI } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem('mkt_user');
    const token  = localStorage.getItem('mkt_token');
    if (stored && token) {
      setUser(JSON.parse(stored));
      // Valida token no backend
      authAPI.me().then(r => {
        setUser(r.data);
        localStorage.setItem('mkt_user', JSON.stringify(r.data));
      }).catch(() => {
        localStorage.removeItem('mkt_token');
        localStorage.removeItem('mkt_user');
        setUser(null);
      }).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const res = await authAPI.login({ email, password });
    localStorage.setItem('mkt_token', res.data.token);
    localStorage.setItem('mkt_user',  JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data;
  };

  const logout = () => {
    localStorage.removeItem('mkt_token');
    localStorage.removeItem('mkt_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
