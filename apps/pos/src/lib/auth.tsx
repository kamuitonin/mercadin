import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  type AuthService,
  type AuthUser,
  type Permission,
  type RolePermissionsMap,
} from '@mercadin/auth';
import { authenticateBiometric, isBiometryAvailable } from '@mercadin/auth/webauthn';

export interface AuthContextValue {
  authService: AuthService | null;
  loading: boolean;
  authEnabled: boolean;
  hasOwner: boolean;
  autoLockMinutes: number;
  currentUser: AuthUser | null;
  users: AuthUser[];
  rolePermissions: RolePermissionsMap;
  biometryAvailable: boolean;
  can: (permission: Permission) => boolean;
  loginWithPassword: (username: string, password: string) => Promise<AuthUser>;
  loginWithPin: (userId: string, pin: string) => Promise<AuthUser>;
  loginWithBiometric: (userId?: string) => Promise<AuthUser>;
  logout: () => void;
  refreshAuth: () => Promise<void>;
  enableAuth: (input: {
    username: string;
    displayName: string;
    password: string;
    pin?: string;
  }) => Promise<{ owner: AuthUser; recoveryCode: string }>;
  disableAuth: (password: string) => Promise<void>;
  updateAutoLockMinutes: (minutes: number) => Promise<void>;
  recoverOwnerPassword: (
    username: string,
    recoveryCode: string,
    newPassword: string,
  ) => Promise<{ owner: AuthUser; recoveryCode: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function cloneDefaultPermissions(): RolePermissionsMap {
  return {
    owner: [...DEFAULT_ROLE_PERMISSIONS.owner],
    manager: [...DEFAULT_ROLE_PERMISSIONS.manager],
    staff: [...DEFAULT_ROLE_PERMISSIONS.staff],
  };
}

export function AuthProvider({
  authService,
  children,
}: {
  authService: AuthService | null;
  children: ReactNode;
}) {
  const [loading, setLoading] = useState<boolean>(authService !== null);
  const [authEnabled, setAuthEnabled] = useState<boolean>(false);
  const [hasOwner, setHasOwner] = useState<boolean>(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(0);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsMap>(
    cloneDefaultPermissions,
  );
  const [biometryAvailable, setBiometryAvailable] = useState<boolean>(false);

  const currentUserRef = useRef<AuthUser | null>(null);
  currentUserRef.current = currentUser;

  const refreshAuth = useCallback(async () => {
    if (!authService) {
      setAuthEnabled(false);
      setHasOwner(false);
      setAutoLockMinutes(0);
      setCurrentUser(null);
      setUsers([]);
      setRolePermissions(cloneDefaultPermissions());
      setBiometryAvailable(false);
      setLoading(false);
      return;
    }

    const [cfg, activeUsers, perms, bioOk] = await Promise.all([
      authService.getAuthConfig(),
      authService.listUsers({ includeInactive: false }),
      authService.getRolePermissions(),
      isBiometryAvailable(),
    ]);

    setAuthEnabled(cfg.enabled);
    setHasOwner(cfg.hasOwner);
    setAutoLockMinutes(cfg.autoLockMinutes);
    setUsers(activeUsers);
    setRolePermissions(perms);
    setBiometryAvailable(bioOk);

    if (!cfg.enabled) {
      setCurrentUser(null);
    } else if (currentUserRef.current) {
      const updated = activeUsers.find((u) => u.id === currentUserRef.current?.id) ?? null;
      setCurrentUser(updated);
    }

    setLoading(false);
  }, [authService]);

  useEffect(() => {
    let active = true;
    if (!authService) {
      setLoading(false);
      setAuthEnabled(false);
      setHasOwner(false);
      setAutoLockMinutes(0);
      setCurrentUser(null);
      setUsers([]);
      setRolePermissions(cloneDefaultPermissions());
      setBiometryAvailable(false);
      return;
    }

    setLoading(true);
    void refreshAuth().catch(() => {
      if (active) {
        setLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [authService, refreshAuth]);

  const logout = useCallback(() => {
    setCurrentUser(null);
  }, []);

  // Idle auto-lock when auth is active and autoLockMinutes > 0
  useEffect(() => {
    if (!authService || !authEnabled || !currentUser || autoLockMinutes <= 0) {
      return;
    }

    const timeoutMs = autoLockMinutes * 60_000;
    let timerId: number | null = null;
    let lastActivityAt = Date.now();

    const scheduleTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        logout();
      }, timeoutMs);
    };

    const handleActivity = () => {
      const now = Date.now();
      // Throttle timer resets so high-frequency pointer moves stay cheap
      if (now - lastActivityAt < 1000) return;
      lastActivityAt = now;
      scheduleTimer();
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointermove',
      'keydown',
      'touchstart',
      'wheel',
    ];
    for (const ev of events) {
      window.addEventListener(ev, handleActivity, { passive: true });
    }
    scheduleTimer();

    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      for (const ev of events) {
        window.removeEventListener(ev, handleActivity);
      }
    };
  }, [authService, authEnabled, currentUser, autoLockMinutes, logout]);

  const can = useCallback(
    (permission: Permission): boolean => {
      if (!authService || !authEnabled) {
        return true;
      }
      if (!currentUser) {
        return false;
      }
      if (
        currentUser.role === 'owner' &&
        OWNER_LOCKED_PERMISSIONS.includes(permission)
      ) {
        return true;
      }
      return rolePermissions[currentUser.role]?.includes(permission) ?? false;
    },
    [authService, authEnabled, currentUser, rolePermissions],
  );

  const loginWithPassword = useCallback(
    async (username: string, password: string): Promise<AuthUser> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      const user = await authService.loginWithPassword(username, password);
      setCurrentUser(user);
      currentUserRef.current = user;
      await refreshAuth();
      return user;
    },
    [authService, refreshAuth],
  );

  const loginWithPin = useCallback(
    async (userId: string, pin: string): Promise<AuthUser> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      const user = await authService.loginWithPin(userId, pin);
      setCurrentUser(user);
      currentUserRef.current = user;
      await refreshAuth();
      return user;
    },
    [authService, refreshAuth],
  );

  const loginWithBiometric = useCallback(
    async (userId?: string): Promise<AuthUser> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      let credentialIds: string[] = [];
      if (userId) {
        const list = await authService.listBiometrics(userId);
        credentialIds = list.map((b) => b.credentialId);
      } else {
        const activeUsers = await authService.listUsers({ includeInactive: false });
        const bioUsers = activeUsers.filter((u) => u.biometricCount > 0);
        const nested = await Promise.all(
          bioUsers.map((u) => authService.listBiometrics(u.id)),
        );
        credentialIds = nested.flat().map((b) => b.credentialId);
      }
      if (credentialIds.length === 0) {
        throw new Error('No biometric credentials available');
      }
      const { credentialId } = await authenticateBiometric(credentialIds);
      const user = await authService.loginWithBiometric(credentialId);
      setCurrentUser(user);
      currentUserRef.current = user;
      await refreshAuth();
      return user;
    },
    [authService, refreshAuth],
  );

  const enableAuth = useCallback(
    async (input: {
      username: string;
      displayName: string;
      password: string;
      pin?: string;
    }): Promise<{ owner: AuthUser; recoveryCode: string }> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      const result = await authService.enableAuth(input);
      // Keep the owner signed in so the one-time recovery code confirmation stays visible
      setCurrentUser(result.owner);
      currentUserRef.current = result.owner;
      await refreshAuth();
      return result;
    },
    [authService, refreshAuth],
  );

  const disableAuth = useCallback(
    async (password: string): Promise<void> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      if (!currentUser) {
        throw new Error('Authentication required');
      }
      await authService.disableAuth(currentUser, password);
      setCurrentUser(null);
      currentUserRef.current = null;
      await refreshAuth();
    },
    [authService, currentUser, refreshAuth],
  );

  const updateAutoLockMinutes = useCallback(
    async (minutes: number): Promise<void> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      if (!currentUser) {
        throw new Error('Authentication required');
      }
      const cfg = await authService.updateAuthSettings(currentUser, {
        autoLockMinutes: minutes,
      });
      setAutoLockMinutes(cfg.autoLockMinutes);
    },
    [authService, currentUser],
  );

  const recoverOwnerPassword = useCallback(
    async (
      username: string,
      recoveryCode: string,
      newPassword: string,
    ): Promise<{ owner: AuthUser; recoveryCode: string }> => {
      if (!authService) {
        throw new Error('Authentication service is unavailable');
      }
      return authService.recoverOwnerPassword(username, recoveryCode, newPassword);
    },
    [authService],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      authService,
      loading,
      authEnabled,
      hasOwner,
      autoLockMinutes,
      currentUser,
      users,
      rolePermissions,
      biometryAvailable,
      can,
      loginWithPassword,
      loginWithPin,
      loginWithBiometric,
      logout,
      refreshAuth,
      enableAuth,
      disableAuth,
      updateAutoLockMinutes,
      recoverOwnerPassword,
    }),
    [
      authService,
      loading,
      authEnabled,
      hasOwner,
      autoLockMinutes,
      currentUser,
      users,
      rolePermissions,
      biometryAvailable,
      can,
      loginWithPassword,
      loginWithPin,
      loginWithBiometric,
      logout,
      refreshAuth,
      enableAuth,
      disableAuth,
      updateAutoLockMinutes,
      recoverOwnerPassword,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
