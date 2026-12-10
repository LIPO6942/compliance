'use client';

import React, { createContext, useContext, useState, ReactNode, useEffect, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  sendSignInLinkToEmail,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  isSignInWithEmailLink,
  signInWithEmailLink
} from "firebase/auth";
import { doc, setDoc, onSnapshot, collection, getDocs } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { getDeviceId, getDeviceInfo } from '@/lib/deviceHelper';
import { setDeviceLinkedProfile, clearDeviceLinkedProfile, getDeviceLinkedProfile } from '@/lib/deviceApprovalService';
import { recordActivity } from '@/contexts/ActivityLogContext';
import { setActivityUser } from '@/contexts/ActivityLogContext';

const AUTHORIZED_COMPLIANCE_EMAILS = new Set([
  'moslem.gouia@mae.tn',
  'moslem@compliancenav.com',
  'basma.machatt@mae.tn',
  'basma@compliancenav.com',
  'leila.kefi@mae.tn',
  'leila@compliancenav.com',
]);

export const isAuthorizedComplianceEmail = (email?: string | null): boolean =>
  Boolean(email && AUTHORIZED_COMPLIANCE_EMAILS.has(email.trim().toLowerCase()));

const AUTHORIZATION_ERROR = "Cette adresse n'est pas autorisée à accéder à Compliance Navigator. Contactez l'administrateur de l'équipe.";

export interface UserProfile {
  name: string;
  role: string;
  officialFunction?: string;
  email: string;
  authEmail?: string;
  uid?: string;
}

export type EmailLinkStatus = 'idle' | 'verifying' | 'needs-email' | 'success' | 'error';

interface UserContextType {
  user: UserProfile | null;
  isLoaded: boolean;
  error: string | null;
  emailLinkStatus: EmailLinkStatus;
  emailLinkError: string | null;
  login: (email: string) => Promise<void>;
  loginWithPassword: (email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  loginDirectly: (email: string, name?: string, role?: string) => Promise<void>;
  completeEmailSignIn: (email: string) => Promise<void>;
  updateUser: (newProfile: Partial<UserProfile>) => Promise<void>;
  logout: () => Promise<void>;
  clearEmailLinkStatus: () => void;
}

const defaultUser: UserProfile = {
  name: 'Utilisateur',
  role: 'Responsable Conformité',
  email: 'conformite@mae.com.tn',
};

const UserContext = createContext<UserContextType | undefined>(undefined);

// Helper to safely get stored email across storage engines
const getStoredEmailForSignIn = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage?.getItem('emailForSignIn') ||
           window.sessionStorage?.getItem('emailForSignIn') ||
           null;
  } catch {
    return null;
  }
};

const setStoredEmailForSignIn = (email: string) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem('emailForSignIn', email);
  } catch { /* ignore */ }
  try {
    window.sessionStorage?.setItem('emailForSignIn', email);
  } catch { /* ignore */ }
};

const clearStoredEmailForSignIn = () => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem('emailForSignIn');
  } catch { /* ignore */ }
  try {
    window.sessionStorage?.removeItem('emailForSignIn');
  } catch { /* ignore */ }
};

export const UserProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailLinkStatus, setEmailLinkStatus] = useState<EmailLinkStatus>('idle');
  const [emailLinkError, setEmailLinkError] = useState<string | null>(null);

  const pendingLinkRef = useRef<string | null>(null);

  const clearEmailLinkStatus = useCallback(() => {
    setEmailLinkStatus('idle');
    setEmailLinkError(null);
  }, []);

  const formatFirebaseAuthError = (code: string): string => {
    switch (code) {
      case 'auth/quota-exceeded':
        return "Le quota journalier d'envoi des liens e-mail est dépassé. Veuillez réessayer plus tard ou contacter l'administrateur.";
      case 'auth/invalid-action-code':
        return 'Ce lien de connexion est invalide ou a déjà été utilisé. Veuillez générer un nouveau lien.';
      case 'auth/expired-action-code':
        return 'Ce lien de connexion a expiré. Veuillez demander un nouveau lien de connexion.';
      case 'auth/invalid-email':
        return "L'adresse email saisie est incorrecte ou ne correspond pas au destinataire du lien.";
      case 'auth/user-disabled':
        return 'Ce compte utilisateur a été temporairement désactivé.';
      default:
        return 'Impossible de vérifier votre identité avec ce lien. Veuillez réessayer.';
    }
  };

  const completeEmailSignIn = useCallback(async (email: string) => {
    if (!auth || typeof window === 'undefined') return;

    const normalizedEmail = email.trim().toLowerCase();
    if (!isAuthorizedComplianceEmail(normalizedEmail)) {
      setEmailLinkStatus('error');
      setEmailLinkError(AUTHORIZATION_ERROR);
      setError(AUTHORIZATION_ERROR);
      throw new Error(AUTHORIZATION_ERROR);
    }

    const currentUrl = pendingLinkRef.current || window.location.href;
    if (!isSignInWithEmailLink(auth, currentUrl)) {
      setEmailLinkStatus('error');
      setEmailLinkError("Le lien actuel n'est pas un lien de connexion valide.");
      return;
    }

    setEmailLinkStatus('verifying');
    setEmailLinkError(null);
    setError(null);

    try {
      await signInWithEmailLink(auth, normalizedEmail, currentUrl);
      clearStoredEmailForSignIn();
      pendingLinkRef.current = null;
      setEmailLinkStatus('success');

      recordActivity({
        action: 'LOGIN',
        label: `Connexion par lien e-mail : ${normalizedEmail}`,
        detail: `Authentification sécurisée par lien Firebase`,
        userEmail: normalizedEmail,
        userName: email.trim().split('@')[0],
        module: 'Authentification'
      });

      // Clean up URL without reload
      try {
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      } catch {
        // ignore history errors
      }
    } catch (err: any) {
      console.error("Error signing in with email link:", err);
      const code = err?.code || '';
      const friendlyMessage = formatFirebaseAuthError(code);
      setEmailLinkStatus('error');
      setEmailLinkError(friendlyMessage);
      setError(friendlyMessage);
      throw err;
    }
  }, []);

  // Local profile selection is kept only for the no-Firebase demonstration mode.
  const loginDirectly = useCallback(async (email: string, name?: string, role?: string) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) throw new Error("Veuillez saisir une adresse email.");
    if (isFirebaseConfigured) {
      throw new Error("La connexion directe est réservée au mode démonstration. Connectez-vous avec le lien sécurisé envoyé par e-mail.");
    }

    const newProfile: UserProfile = {
      name: name || trimmedEmail.split('@')[0],
      role: role || 'Responsable Conformité',
      email: trimmedEmail,
      authEmail: trimmedEmail,
      uid: auth?.currentUser?.uid || `local-${trimmedEmail.replace(/[^a-z0-9]/gi, '-')}`
    };

    // Persist to localStorage (survives page reload / close)
    try {
      window.localStorage?.setItem('compliance_saved_user', JSON.stringify(newProfile));
    } catch { /* ignore */ }

    // Bind this profile to this device permanently for auto-login on next visit
    setDeviceLinkedProfile({ email: trimmedEmail, name: newProfile.name, role: newProfile.role || '' });

    // Enregistrer l'activité de connexion
    recordActivity({
      action: 'LOGIN',
      label: `Connexion : ${newProfile.name} (${newProfile.role})`,
      detail: `Connexion utilisateur sur l'application`,
      userEmail: newProfile.email,
      userName: newProfile.name,
      userRole: newProfile.role,
      module: 'Authentification'
    });

    setUser(newProfile);
    setActivityUser({ email: newProfile.email, name: newProfile.name, role: newProfile.role });
    setIsLoaded(true);
  }, []);

  // Handle incoming email links on mount (Mobile & Desktop)
  useEffect(() => {
    if (!isFirebaseConfigured || !auth || typeof window === 'undefined') return;

    const href = window.location.href;
    if (isSignInWithEmailLink(auth, href)) {
      pendingLinkRef.current = href;
      const storedEmail = getStoredEmailForSignIn();

      if (storedEmail) {
        // We have the email stored locally -> auto-login immediately
        completeEmailSignIn(storedEmail).catch(() => {
          // The handler already records the actionable authentication error.
        });
      } else {
        // User opened email on mobile / new browser -> show email confirmation in UI
        setEmailLinkStatus('needs-email');
      }
    }
  }, [completeEmailSignIn]);

  // Listen to Auth State and sync user profile
  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      // No Firebase — restore session from device linked profile or saved user
      try {
        const linked = getDeviceLinkedProfile();
        if (linked) {
          // Auto-restore with the permanently linked profile for this device
          const saved = typeof window !== 'undefined' ? window.localStorage?.getItem('compliance_saved_user') : null;
          const savedProfile = saved ? JSON.parse(saved) : null;
          const profileToSet = savedProfile || { name: linked.name, role: linked.role, email: linked.email };
          setUser(profileToSet);
          setActivityUser({ email: profileToSet.email, name: profileToSet.name, role: profileToSet.role });
        } else {
          const saved = typeof window !== 'undefined' ? window.localStorage?.getItem('compliance_saved_user') : null;
          if (saved) {
            const profile2 = JSON.parse(saved);
            setUser(profile2);
            setActivityUser({ email: profile2.email, name: profile2.name, role: profile2.role });
          }
        }
      } catch {
        try {
          const saved = typeof window !== 'undefined' ? window.localStorage?.getItem('compliance_saved_user') : null;
          if (saved) setUser(JSON.parse(saved));
        } catch { /* ignore */ }
      }
      setIsLoaded(true);
      return;
    }

    // Safety timeout: ensure isLoaded is true within 6 seconds
    const safetyTimer = setTimeout(() => {
      setIsLoaded((prev) => {
        if (!prev) {
          console.warn("Firebase Auth load timed out; forcing isLoaded to true.");
          return true;
        }
        return prev;
      });
    }, 6000);

    const unsubscribeAuth = onAuthStateChanged(auth, async (authUser) => {
      if (authUser) {
        if (!isAuthorizedComplianceEmail(authUser.email)) {
          setError(AUTHORIZATION_ERROR);
          setUser(null);
          setActivityUser(null);
          setIsLoaded(true);
          clearTimeout(safetyTimer);
          try {
            await auth.signOut();
          } catch { /* ignore sign-out errors */ }
          return;
        }
        setError(null);

        try {
          const userDocRef = doc(db!, 'users', authUser.uid);

          // Register device safely (non-blocking)
          try {
            const deviceId = getDeviceId();
            const deviceRef = doc(db!, 'users', authUser.uid, 'devices', deviceId);
            await setDoc(deviceRef, getDeviceInfo(), { merge: true });
          } catch (devErr) {
            console.warn("Device registration failed (non-blocking):", devErr);
          }

          const unsubscribeSnapshot = onSnapshot(userDocRef, async (docSnap) => {
            try {
              if (docSnap.exists()) {
                const data = docSnap.data() as UserProfile;

                // Auto-upgrade "Utilisateur" name if team data exists
                if (data.name === 'Utilisateur' && authUser.email) {
                  try {
                    const teamSnap = await getDocs(collection(db!, 'team'));
                    const matchingMember = teamSnap.docs.find(d => {
                      const mData = d.data();
                      return mData.email === authUser.email || mData.secondaryEmail === authUser.email;
                    });

                    if (matchingMember) {
                      const mData = matchingMember.data();
                      const updatedData = { ...data, name: mData.name, role: mData.role };
                      await setDoc(userDocRef, updatedData, { merge: true });
                      setUser({ ...updatedData, uid: authUser.uid, authEmail: authUser.email });
                      setIsLoaded(true);
                      clearTimeout(safetyTimer);
                      return;
                    }
                  } catch (teamErr) {
                    console.warn("Failed to auto-upgrade profile:", teamErr);
                  }
                }

                setUser({
                  ...data,
                  uid: authUser.uid,
                  authEmail: authUser.email || ''
                });
                setActivityUser({ email: authUser.email || data.email || '', name: data.name, role: data.role });
              } else {
                // Initialize default profile
                let initialProfile: UserProfile = {
                  ...defaultUser,
                  email: authUser.email || '',
                  authEmail: authUser.email || '',
                  uid: authUser.uid
                };

                try {
                  const teamSnap = await getDocs(collection(db!, 'team'));
                  const matchingMember = teamSnap.docs.find(d => {
                    const data = d.data();
                    return data.email === authUser.email || data.secondaryEmail === authUser.email;
                  });

                  if (matchingMember) {
                    const memberData = matchingMember.data();
                    initialProfile = {
                      ...initialProfile,
                      name: memberData.name,
                      role: memberData.role,
                    };
                  }
                } catch (teamErr) {
                  console.warn("Could not auto-match team member:", teamErr);
                }

                try {
                  await setDoc(userDocRef, initialProfile);
                } catch (setErr) {
                  console.warn("Could not persist initial profile:", setErr);
                }
                setUser(initialProfile);
              }
            } catch (snapErr) {
              console.error("Error processing user profile snapshot:", snapErr);
              setUser({
                ...defaultUser,
                email: authUser.email || '',
                authEmail: authUser.email || '',
                uid: authUser.uid,
              });
            } finally {
              setIsLoaded(true);
              clearTimeout(safetyTimer);
            }
          }, (snapErr) => {
            console.error("Error fetching user profile snapshot:", snapErr);
            setUser({
              ...defaultUser,
              email: authUser.email || '',
              authEmail: authUser.email || '',
              uid: authUser.uid,
            });
            setIsLoaded(true);
            clearTimeout(safetyTimer);
          });

          return () => unsubscribeSnapshot();
        } catch (authProcErr) {
          console.error("Error initializing authenticated user:", authProcErr);
          setIsLoaded(true);
          clearTimeout(safetyTimer);
        }
      } else {
        // Firebase-configured sessions must come from Firebase Auth, never localStorage.
        try {
          window.localStorage?.removeItem('compliance_saved_user');
        } catch { /* ignore */ }
        clearDeviceLinkedProfile();
        setUser(null);
        setActivityUser(null);
        setIsLoaded(true);
        clearTimeout(safetyTimer);
      }
    });

    return () => {
      clearTimeout(safetyTimer);
      unsubscribeAuth();
    };
  }, []);

  const login = async (email: string) => {
    if (typeof window === 'undefined') return;

    if (!isFirebaseConfigured || !auth) {
      throw new Error("Configuration Firebase manquante. Veuillez vérifier vos identifiants dans .env.local.");
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      throw new Error("Veuillez saisir une adresse email valide.");
    }
    if (!isAuthorizedComplianceEmail(trimmedEmail)) {
      throw new Error(AUTHORIZATION_ERROR);
    }
    setError(null);

    const actionCodeSettings = {
      url: window.location.origin + '/login',
      handleCodeInApp: true,
    };

    try {
      await sendSignInLinkToEmail(auth, trimmedEmail, actionCodeSettings);
      setStoredEmailForSignIn(trimmedEmail);
    } catch (err: any) {
      console.error("Firebase sendSignInLinkToEmail error:", err);
      const code = err?.code || '';
      let msg = "Une erreur est survenue lors de l'envoi du lien magique.";

      if (code === 'auth/quota-exceeded') {
        msg = "Quota journalier d'envoi des liens e-mail dépassé. Veuillez réessayer plus tard ou contacter l'administrateur.";
      } else if (code === 'auth/unauthorized-domain') {
        msg = `Le domaine "${window.location.hostname}" n'est pas autorisé dans Firebase. Ajoutez ce domaine dans la Console Firebase > Authentication > Paramètres > Domaines autorisés.`;
      } else if (code === 'auth/operation-not-allowed') {
        msg = "La méthode 'Lien par e-mail (connexion sans mot de passe)' doit être activée dans la Console Firebase > Authentication > Modes de connexion.";
      } else if (code === 'auth/invalid-email') {
        msg = "L'adresse email saisie n'est pas valide.";
      } else if (code === 'auth/too-many-requests') {
        msg = "Trop de tentatives envoyées récemment. Veuillez patienter quelques minutes avant de réessayer.";
      } else if (code === 'auth/network-request-failed') {
        msg = "Échec de connexion au réseau. Vérifiez votre accès Internet.";
      } else if (err?.message) {
        msg = err.message;
      }

      throw new Error(msg);
    }
  };

  const loginWithPassword = async (email: string, password: string) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error("Configuration Firebase manquante. Veuillez vérifier les identifiants de l'application.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) throw new Error("Veuillez saisir une adresse email valide.");
    if (!isAuthorizedComplianceEmail(normalizedEmail)) throw new Error(AUTHORIZATION_ERROR);
    if (!password) throw new Error("Veuillez saisir votre mot de passe.");

    setError(null);
    try {
      await signInWithEmailAndPassword(auth, normalizedEmail, password);
      recordActivity({
        action: 'LOGIN',
        label: `Connexion par mot de passe : ${normalizedEmail}`,
        detail: 'Authentification sécurisée Firebase',
        userEmail: normalizedEmail,
        userName: normalizedEmail.split('@')[0],
        module: 'Authentification'
      });
    } catch (err: any) {
      const code = err?.code || '';
      let message = "Adresse e-mail ou mot de passe incorrect.";
      if (code === 'auth/operation-not-allowed') {
        message = "La connexion par mot de passe n'est pas encore activée dans Firebase Authentication.";
      } else if (code === 'auth/too-many-requests') {
        message = "Trop de tentatives de connexion. Veuillez patienter avant de réessayer.";
      } else if (code === 'auth/network-request-failed') {
        message = "Échec de connexion au réseau. Vérifiez votre accès Internet.";
      } else if (code === 'auth/user-disabled') {
        message = "Ce compte utilisateur a été temporairement désactivé.";
      }
      throw new Error(message);
    }
  };

  const requestPasswordReset = async (email: string) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error("Configuration Firebase manquante. Veuillez vérifier les identifiants de l'application.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) throw new Error("Veuillez saisir une adresse email valide.");
    if (!isAuthorizedComplianceEmail(normalizedEmail)) throw new Error(AUTHORIZATION_ERROR);

    setError(null);
    auth.languageCode = 'fr';
    try {
      await sendPasswordResetEmail(auth, normalizedEmail);
    } catch (err: any) {
      const code = err?.code || '';
      let message = "Impossible d'envoyer l'e-mail de création ou de réinitialisation du mot de passe.";
      if (code === 'auth/operation-not-allowed') {
        message = "Activez d'abord le fournisseur Email/Password dans Firebase Authentication.";
      } else if (code === 'auth/too-many-requests') {
        message = "Trop de demandes récentes. Veuillez patienter avant de réessayer.";
      } else if (code === 'auth/unauthorized-domain') {
        message = "Le domaine de l'application n'est pas autorisé dans Firebase Authentication.";
      } else if (code === 'auth/network-request-failed') {
        message = "Échec de connexion au réseau. Vérifiez votre accès Internet.";
      }
      throw new Error(message);
    }
  };

  const updateUser = async (newProfile: Partial<UserProfile>) => {
    if (!isFirebaseConfigured || !db || !user?.uid) {
      if (user) {
        const updated = { ...user, ...newProfile };
        setUser(updated);
        try {
          window.localStorage?.setItem('compliance_saved_user', JSON.stringify(updated));
        } catch { /* ignore */ }
      }
      return;
    }
    const userDocRef = doc(db, 'users', user.uid);
    const sanitized = Object.fromEntries(
      Object.entries(newProfile).filter(([, v]) => v !== undefined)
    );
    await setDoc(userDocRef, sanitized, { merge: true });
  };

  const logout = async () => {
    if (user) {
      recordActivity({
        action: 'LOGOUT',
        label: `Déconnexion : ${user.name} (${user.role})`,
        detail: 'Déconnexion manuelle de la session',
        userEmail: user.authEmail || user.email,
        userName: user.name,
        userRole: user.role,
        module: 'Authentification'
      });
    }
    if (auth) {
      try {
        await auth.signOut();
      } catch { /* ignore */ }
    }
    try {
      window.localStorage?.removeItem('compliance_saved_user');
    } catch { /* ignore */ }
    // Clear device profile binding so next visit shows the login page
    clearDeviceLinkedProfile();
    setUser(null);
    setActivityUser(null);
    clearStoredEmailForSignIn();
    clearEmailLinkStatus();
  };

  return (
    <UserContext.Provider value={{
      user,
      isLoaded,
      error,
      emailLinkStatus,
      emailLinkError,
      login,
      loginWithPassword,
      requestPasswordReset,
      loginDirectly,
      completeEmailSignIn,
      updateUser,
      logout,
      clearEmailLinkStatus
    }}>
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};


