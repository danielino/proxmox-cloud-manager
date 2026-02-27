import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from '@tanstack/react-router';
import {
  LoginPage as PfLoginPage,
  LoginForm,
} from '@patternfly/react-core';
import { apiClient } from '@/lib/api-client';
import { wsManager } from '@/lib/ws-manager';
import type { LoginResponse } from '@cloud-manager/shared';

const loginSchema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });

  const username = watch('username') ?? '';
  const password = watch('password') ?? '';

  const onSubmit = async (data: LoginFormValues) => {
    try {
      const response = await apiClient.post<LoginResponse>('/auth/login', data);
      localStorage.setItem('auth_token', response.token);
      wsManager.connect(response.token);
      await navigate({ to: '/' });
    } catch (err) {
      const apiErr = apiClient.extractError(err);
      setError('root', { message: apiErr.message });
    }
  };

  const errorMessage = errors.root?.message ?? errors.username?.message ?? errors.password?.message;

  return (
    <PfLoginPage
      loginTitle="Sign in to Cloud Manager"
      loginSubtitle="Proxmox VE Management Console"
    >
      <LoginForm
        usernameLabel="Username"
        usernameValue={username}
        onChangeUsername={(_evt, val) => setValue('username', val)}
        isValidUsername={!errors.username}
        passwordLabel="Password"
        passwordValue={password}
        onChangePassword={(_evt, val) => setValue('password', val)}
        isValidPassword={!errors.password}
        onLoginButtonClick={() => void handleSubmit(onSubmit)()}
        loginButtonLabel={isSubmitting ? 'Signing in…' : 'Sign in'}
        isLoginButtonDisabled={isSubmitting}
        showHelperText={!!errorMessage}
        helperText={errorMessage}
      />
    </PfLoginPage>
  );
}
