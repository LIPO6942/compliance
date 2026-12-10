'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/contexts/UserContext';
import { isFirebaseConfigured } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Loader2, ShieldCheck, ChevronRight, Mail, CheckCircle2 } from 'lucide-react';
import { Logo } from '@/components/icons/Logo';
import { useToast } from '@/hooks/use-toast';

const DEMO_TEAM_PROFILES = [
  { id: '1', name: 'Moslem G.', role: 'COMPLIANCE OFFICER', email: 'moslem.gouia@mae.tn', initials: 'MG', color: 'bg-blue-600' },
  { id: '2', name: 'Basma Machatt', role: 'RISK OFFICER', email: 'basma.machatt@mae.tn', initials: 'BM', color: 'bg-blue-500' },
  { id: '3', name: 'Leila Kefi', role: 'COMPLIANCE OFFICER', email: 'leila.kefi@mae.tn', initials: 'LK', color: 'bg-indigo-600' },
];

export default function LoginPage() {
  const {
    login,
    loginDirectly,
    completeEmailSignIn,
    clearEmailLinkStatus,
    emailLinkStatus,
    emailLinkError,
    error,
    isLoaded,
    user,
  } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const needsEmailConfirmation = emailLinkStatus === 'needs-email';

  useEffect(() => {
    if (user && isLoaded) router.replace('/dashboard');
  }, [user, isLoaded, router]);

  const handleEmailSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setFormError(null);

    try {
      if (needsEmailConfirmation) {
        await completeEmailSignIn(email);
      } else {
        clearEmailLinkStatus();
        await login(email);
        setLinkSent(true);
      }
    } catch (err: any) {
      const message = err?.message || 'Impossible de vérifier cette adresse e-mail.';
      setFormError(message);
      toast({ title: 'Connexion impossible', description: message, variant: 'destructive' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectDemoProfile = async (profile: typeof DEMO_TEAM_PROFILES[number]) => {
    setLoadingId(profile.id);
    try {
      await loginDirectly(profile.email, profile.name, profile.role);
    } catch (err: any) {
      const message = err?.message || 'Impossible de charger ce profil de démonstration.';
      toast({ title: 'Erreur de connexion', description: message, variant: 'destructive' });
      setLoadingId(null);
    }
  };

  if (!isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="space-y-3 text-center">
          <ShieldCheck className="mx-auto h-10 w-10 text-green-600" />
          <p className="font-bold text-slate-700">Connecté — Redirection...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md animate-in overflow-hidden rounded-3xl border-2 border-slate-100 shadow-xl zoom-in-95 duration-300">
        <CardHeader className="space-y-2 pb-4 pt-8 text-center">
          <div className="mx-auto mb-3 flex justify-center">
            <Logo className="h-16 w-16 rounded-full bg-white p-2 shadow-lg" />
          </div>
          <CardTitle className="text-2xl font-black tracking-tight">Compliance Navigator</CardTitle>
          <CardDescription className="font-medium text-slate-500">
            {isFirebaseConfigured
              ? 'Connexion sécurisée réservée aux adresses e-mail autorisées.'
              : 'Mode démonstration local : aucune donnée Firestore réelle n’est utilisée.'}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 pb-8 pt-2">
          {isFirebaseConfigured ? (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="login-email" className="text-sm font-bold text-slate-700">Adresse e-mail professionnelle</label>
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setFormError(null);
                    setLinkSent(false);
                  }}
                  placeholder="nom@mae.tn"
                  className="h-11 rounded-xl"
                />
                {needsEmailConfirmation && (
                  <p className="text-xs font-medium text-amber-700">
                    Saisissez l’adresse qui a reçu le lien de connexion pour confirmer votre identité.
                  </p>
                )}
              </div>

              {(formError || emailLinkError || error) && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
                  {formError || emailLinkError || error}
                </p>
              )}

              {linkSent && !needsEmailConfirmation && (
                <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Un lien sécurisé a été envoyé à {email.trim().toLowerCase()}. Ouvrez-le sur cet appareil pour terminer la connexion.</span>
                </p>
              )}

              <Button type="submit" disabled={isSubmitting} className="h-11 w-full rounded-xl font-bold">
                {isSubmitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : needsEmailConfirmation ? (
                  <ShieldCheck className="mr-2 h-4 w-4" />
                ) : (
                  <Mail className="mr-2 h-4 w-4" />
                )}
                {isSubmitting ? 'Vérification…' : needsEmailConfirmation ? 'Confirmer l’adresse e-mail' : linkSent ? 'Renvoyer un lien sécurisé' : 'Recevoir un lien sécurisé'}
              </Button>

              <p className="text-center text-[11px] text-slate-400">
                Le lien confirme l’adresse e-mail et ouvre une session Firebase authentifiée.
              </p>
            </form>
          ) : (
            <div className="space-y-2">
              {DEMO_TEAM_PROFILES.map((profile) => {
                const isLoading = loadingId === profile.id;
                const isDisabled = loadingId !== null;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => handleSelectDemoProfile(profile)}
                    disabled={isDisabled}
                    className="group flex w-full items-center gap-4 rounded-2xl border-2 border-slate-100 bg-white p-4 text-left transition-all hover:border-primary/40 hover:bg-primary/5 hover:shadow-md disabled:cursor-wait disabled:opacity-50"
                  >
                    <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${profile.color} text-sm font-black text-white shadow`}>
                      {profile.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">{profile.name}</p>
                      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-400">{profile.role}</p>
                    </div>
                    {isLoading ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
                    ) : (
                      <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
                    )}
                  </button>
                );
              })}
              <p className="pt-2 text-center text-[11px] text-slate-400">
                Profils locaux réservés au mode démo sans connexion Firebase.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
