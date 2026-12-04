import React, { createContext, useCallback, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PermissionCode, hasPermission } from '../../shared/permissions';
import type { AuthSessionState, AuthenticatedUser } from '../../shared/types';
import { apiRequest, setCsrfToken } from './api';

interface AuthContextValue {
  session: AuthSessionState | undefined;
  user: AuthenticatedUser | null;
  isLoading: boolean;
  isError: boolean;
  refetchSession: () => Promise<void>;
  can: (required: PermissionCode | PermissionCode[]) => boolean;
  login: (username: string, password: string) => Promise<AuthSessionState>;
  bootstrapAdmin: (input: {
    username: string;
    fullName: string;
    email?: string;
    password: string;
  }) => Promise<AuthSessionState>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['auth-session'],
    queryFn: async () => {
      const res = await apiRequest<AuthSessionState>('/api/v1/auth/session');
      setCsrfToken(res.data.csrfToken);
      return res.data;
    },
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    setCsrfToken(data?.csrfToken ?? null);
  }, [data?.csrfToken]);

  const can = useCallback(
    (required: PermissionCode | PermissionCode[]) => {
      if (!data?.user) return false;
      return hasPermission(data.user.permissions, required);
    },
    [data?.user]
  );

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await apiRequest<AuthSessionState>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setCsrfToken(res.data.csrfToken);
      queryClient.setQueryData(['auth-session'], res.data);
      return res.data;
    },
    [queryClient]
  );

  const bootstrapAdmin = useCallback(
    async (input: { username: string; fullName: string; email?: string; password: string }) => {
      const res = await apiRequest<AuthSessionState>('/api/v1/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setCsrfToken(res.data.csrfToken);
      queryClient.setQueryData(['auth-session'], res.data);
      return res.data;
    },
    [queryClient]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken(null);
      queryClient.clear();
      await refetch();
    }
  }, [queryClient, refetch]);

  const refetchSession = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return (
    <AuthContext.Provider
      value={{
        session: data,
        user: data?.user ?? null,
        isLoading,
        isError,
        refetchSession,
        can,
        login,
        bootstrapAdmin,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
