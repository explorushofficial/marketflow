import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from "firebase/auth";
import { apiClient, ApiError } from "@/lib/api";
import { getFirebaseAuth } from "@/lib/firebase";

export interface UserProfile {
  uid: string;
  email: string;
  display_name: string;
  role: "user" | "admin";
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  sessionNotice: string | null;
  isWakingUp: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, displayName: string) => Promise<void>;
  logout: (notice?: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  clearNotices: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const auth = useMemo(() => getFirebaseAuth(), []);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isWakingUp, setIsWakingUp] = useState<boolean>(false);
  const isSigningUpRef = useRef<boolean>(false);

  const logout = useCallback(
    async (notice?: string) => {
      await signOut(auth);
      setProfile(null);
      setAuthError(null);
      if (notice) {
        setSessionNotice(notice);
      }
    },
    [auth]
  );

  useEffect(() => {
    apiClient.configureWakingListener(setIsWakingUp);
    apiClient.configureAuth(
      async () => {
        const current = auth.currentUser;
        if (!current) return null;
        return await current.getIdToken();
      },
      async () => {
        await logout("Your session expired or was revoked. Please sign in again.");
      }
    );
  }, [auth, logout]);

  const bootstrapProfile = useCallback(async () => {
    const res = await apiClient.request<UserProfile>("/api/auth/bootstrap", {
      method: "POST",
      body: {},
    });
    setProfile(res);
    setAuthError(null);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (isSigningUpRef.current) {
        return;
      }
      if (!user) {
        setProfile(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        await bootstrapProfile();
      } catch (err) {
        if (err instanceof ApiError) {
          setAuthError(err.message);
          if (err.status === 401) {
            await signOut(auth);
            setProfile(null);
          }
        } else {
          setAuthError("Unable to initialize your profile. Please retry.");
        }
      } finally {
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, [auth, bootstrapProfile]);

  const login = useCallback(
    async (email: string, password: string) => {
      setSessionNotice(null);
      setAuthError(null);
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    [auth]
  );

  const signup = useCallback(
    async (email: string, password: string, displayName: string) => {
      setSessionNotice(null);
      setAuthError(null);
      isSigningUpRef.current = true;
      setLoading(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const trimmedName = displayName.trim();
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName });
          await cred.user.getIdToken(true);
        }
        const created = await apiClient.request<UserProfile>("/api/auth/bootstrap", {
          method: "POST",
          body: {},
        });
        if (trimmedName && created.display_name !== trimmedName) {
          const updated = await apiClient.request<UserProfile>("/api/auth/me", {
            method: "PATCH",
            body: { display_name: trimmedName },
          });
          setProfile(updated);
        } else {
          setProfile(created);
        }
        setFirebaseUser(cred.user);
      } finally {
        isSigningUpRef.current = false;
        setLoading(false);
      }
    },
    [auth]
  );

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    const me = await apiClient.request<UserProfile>("/api/auth/me");
    setProfile(me);
  }, [auth]);

  const requestPasswordReset = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email.trim());
    },
    [auth]
  );

  const clearNotices = useCallback(() => {
    setAuthError(null);
    setSessionNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        authError,
        sessionNotice,
        isWakingUp,
        login,
        signup,
        logout,
        refreshProfile,
        requestPasswordReset,
        clearNotices,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
