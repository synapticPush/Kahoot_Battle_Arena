import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginRequest, RegisterRequest, UserPublic } from '@ps04/contracts';
import {
  ApiClientError,
  apiGetMe,
  apiLogin,
  apiLogout,
  apiRegister,
  clearStoredAuthToken,
  setStoredAuthToken,
} from './api';

export const authQueryKey = ['auth', 'me'] as const;

export function useAuth() {
  const query = useQuery<UserPublic | null, ApiClientError>({
    queryKey: authQueryKey,
    queryFn: async () => {
      try {
        const data = await apiGetMe();
        return data.user;
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          clearStoredAuthToken();
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  return {
    user: query.data ?? null,
    isLoading: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useLoginMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginRequest) => apiLogin(input),
    onSuccess: (data) => {
      if (data.token) {
        setStoredAuthToken(data.token);
      }
      queryClient.setQueryData(authQueryKey, data.user);
    },
  });
}

export function useRegisterMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterRequest) => apiRegister(input),
    onSuccess: (data) => {
      if (data.token) {
        setStoredAuthToken(data.token);
      }
      queryClient.setQueryData(authQueryKey, data.user);
    },
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiLogout(),
    onSettled: () => {
      clearStoredAuthToken();
      queryClient.setQueryData(authQueryKey, null);
      queryClient.removeQueries({ queryKey: ['quizzes'] });
    },
  });
}
