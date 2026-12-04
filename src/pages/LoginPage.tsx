import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, Eye, EyeOff, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { BRAND_IDENTITY } from '../../shared/brand';
import { Button, FormField, Input } from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { ApiRequestError } from '../lib/api';
import { useAuth } from '../lib/auth';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

const bootstrapSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, dots, underscores, and hyphens only'),
    fullName: z.string().trim().min(2, 'Full name is required'),
    email: z.string().trim().email('Valid email required').optional().or(z.literal('')),
    password: z.string().min(10, 'Password must be at least 10 characters'),
    confirmPassword: z.string().min(1, 'Please confirm password'),
  })
  .refine((vals) => vals.password === vals.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type LoginValues = z.infer<typeof loginSchema>;
type BootstrapValues = z.infer<typeof bootstrapSchema>;

export function LoginPage() {
  const { session, login, bootstrapAdmin, refetchSession } = useAuth();
  const { notify } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const dbUnavailable = session ? !session.dbAvailable : false;
  const needsBootstrap = Boolean(session?.needsBootstrapAdmin);

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  });

  const bootstrapForm = useForm<BootstrapValues>({
    resolver: zodResolver(bootstrapSchema),
    defaultValues: { username: '', fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const onLogin = async (values: LoginValues) => {
    setServerError(null);
    try {
      await login(values.username, values.password);
      notify('success', 'Signed in successfully.');
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Unable to sign in.';
      setServerError(msg);
    }
  };

  const onBootstrap = async (values: BootstrapValues) => {
    setServerError(null);
    try {
      await bootstrapAdmin({
        username: values.username,
        fullName: values.fullName,
        email: values.email || undefined,
        password: values.password,
      });
      notify('success', 'Initial Super Admin account created and signed in.');
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Unable to create administrator account.';
      setServerError(msg);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9F8] text-[#17251F] flex flex-col justify-between px-4 py-8 sm:py-10">
      <div className="flex-1 flex flex-col justify-center items-center w-full">
        <div className="w-full max-w-md">
          <div className="dcms-card overflow-hidden">
            {/* Clean White Official Brand Lockup Header */}
            <div className="bg-white border-b border-[#E8EDE9] px-6 pt-7 pb-5 text-center">
              <img
                src={BRAND_IDENTITY.logoFullPath}
                alt={BRAND_IDENTITY.businessName}
                className="h-16 sm:h-20 w-auto mx-auto object-contain"
              />
              <h1 className="mt-3 font-display text-lg font-bold tracking-tight text-[#123C32]">
                {BRAND_IDENTITY.businessType}
              </h1>
              <p className="mt-1 text-xs font-medium text-[#78847D]">
                {BRAND_IDENTITY.specializedService}
              </p>
            </div>

            <div className="p-6 sm:p-7">
              {dbUnavailable && (
                <div
                  role="alert"
                  className="mb-5 rounded-xl border border-[#F4C4C8] bg-[#FDF2F3] p-4 text-sm text-[#17251F]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-[#D92332] mt-0.5 shrink-0" />
                    <div className="space-y-2 flex-1">
                      <p className="font-semibold text-[#123C32]">Clinical service unavailable</p>
                      <p className="text-xs text-[#78847D] leading-relaxed">
                        The clinical database service is currently offline. Please contact your system administrator before signing in.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => refetchSession()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry Connection
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {needsBootstrap ? (
                <>
                  <div className="flex items-center gap-2 mb-1">
                    <ShieldCheck className="h-4 w-4 text-[#16834B]" />
                    <h2 className="text-base font-semibold text-[#17251F]">Initial Administrator Setup</h2>
                  </div>
                  <p className="text-xs text-[#78847D] mb-5">
                    Create the primary Super Administrator account to initialize system access.
                  </p>

                  {serverError && (
                    <div role="alert" className="mb-4 rounded-lg border border-[#F4C4C8] bg-[#FDF2F3] px-3 py-2 text-xs text-[#D92332]">
                      {serverError}
                    </div>
                  )}

                  <form onSubmit={bootstrapForm.handleSubmit(onBootstrap)} className="space-y-4">
                    <FormField
                      label="Username"
                      required
                      htmlFor="boot-username"
                      error={bootstrapForm.formState.errors.username?.message}
                    >
                      <Input
                        id="boot-username"
                        autoComplete="username"
                        placeholder="Enter username"
                        {...bootstrapForm.register('username')}
                      />
                    </FormField>

                    <FormField
                      label="Full Name"
                      required
                      htmlFor="boot-fullname"
                      error={bootstrapForm.formState.errors.fullName?.message}
                    >
                      <Input
                        id="boot-fullname"
                        placeholder="Enter full name"
                        {...bootstrapForm.register('fullName')}
                      />
                    </FormField>

                    <FormField
                      label="Email"
                      htmlFor="boot-email"
                      error={bootstrapForm.formState.errors.email?.message}
                    >
                      <Input
                        id="boot-email"
                        type="email"
                        placeholder={BRAND_IDENTITY.email}
                        {...bootstrapForm.register('email')}
                      />
                    </FormField>

                    <FormField
                      label="Password"
                      required
                      htmlFor="boot-password"
                      hint="Minimum 10 characters"
                      error={bootstrapForm.formState.errors.password?.message}
                    >
                      <Input
                        id="boot-password"
                        type="password"
                        autoComplete="new-password"
                        {...bootstrapForm.register('password')}
                      />
                    </FormField>

                    <FormField
                      label="Confirm Password"
                      required
                      htmlFor="boot-confirm"
                      error={bootstrapForm.formState.errors.confirmPassword?.message}
                    >
                      <Input
                        id="boot-confirm"
                        type="password"
                        autoComplete="new-password"
                        {...bootstrapForm.register('confirmPassword')}
                      />
                    </FormField>

                    <Button
                      type="submit"
                      className="w-full"
                      loading={bootstrapForm.formState.isSubmitting}
                      disabled={dbUnavailable}
                    >
                      Create Administrator Account
                    </Button>
                  </form>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-1">
                    <Lock className="h-4 w-4 text-[#16834B]" />
                    <h2 className="text-base font-semibold text-[#17251F]">Staff Sign In</h2>
                  </div>
                  <p className="text-xs text-[#78847D] mb-5">
                    Authorized clinical and administrative access portal.
                  </p>

                  {serverError && (
                    <div role="alert" className="mb-4 rounded-lg border border-[#F4C4C8] bg-[#FDF2F3] px-3 py-2 text-xs text-[#D92332]">
                      {serverError}
                    </div>
                  )}

                  <form onSubmit={loginForm.handleSubmit(onLogin)} className="space-y-4">
                    <FormField
                      label="Username or Email"
                      required
                      htmlFor="login-username"
                      error={loginForm.formState.errors.username?.message}
                    >
                      <Input
                        id="login-username"
                        autoComplete="username"
                        placeholder="Enter username or email"
                        disabled={dbUnavailable}
                        {...loginForm.register('username')}
                      />
                    </FormField>

                    <FormField
                      label="Password"
                      required
                      htmlFor="login-password"
                      error={loginForm.formState.errors.password?.message}
                    >
                      <div className="relative">
                        <Input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          placeholder="Enter password"
                          disabled={dbUnavailable}
                          className="pr-10"
                          {...loginForm.register('password')}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#78847D] hover:text-[#123C32]"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </FormField>

                    <Button
                      type="submit"
                      className="w-full"
                      loading={loginForm.formState.isSubmitting}
                      disabled={dbUnavailable}
                    >
                      Sign In
                    </Button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <footer className="mt-8 text-center text-xs text-[#78847D] space-y-1 max-w-xl mx-auto">
        <p className="font-semibold text-[#123C32]">{BRAND_IDENTITY.businessName}</p>
        <p>{BRAND_IDENTITY.address}</p>
        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span className="font-mono tabular-nums text-[#17251F]">{BRAND_IDENTITY.phone}</span>
          <span aria-hidden="true">·</span>
          <a
            href={BRAND_IDENTITY.website}
            target="_blank"
            rel="noreferrer"
            className="text-[#16834B] hover:underline"
          >
            {BRAND_IDENTITY.websiteLabel}
          </a>
        </p>
      </footer>
    </div>
  );
}
