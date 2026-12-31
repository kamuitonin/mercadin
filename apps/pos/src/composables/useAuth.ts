import {
  computed,
  inject,
  provide,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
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
  authService: ComputedRef<AuthService | null>;
  loading: Ref<boolean>;
  authEnabled: Ref<boolean>;
  hasOwner: Ref<boolean>;
  autoLockMinutes: Ref<number>;
  currentUser: Ref<AuthUser | null>;
  users: Ref<AuthUser[]>;
  rolePermissions: Ref<RolePermissionsMap>;
  biometryAvailable: Ref<boolean>;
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

export const AUTH_KEY: InjectionKey<AuthContextValue> = Symbol('Auth');

function cloneDefaultPermissions(): RolePermissionsMap {
  return {
    owner: [...DEFAULT_ROLE_PERMISSIONS.owner],
    manager: [...DEFAULT_ROLE_PERMISSIONS.manager],
    staff: [...DEFAULT_ROLE_PERMISSIONS.staff],
  };
}

export function provideAuth(
  authServiceSource: MaybeRefOrGetter<AuthService | null>,
): AuthContextValue {
  const authService = computed<AuthService | null>(() => toValue(authServiceSource));
  const loading = ref<boolean>(authService.value !== null);
  const authEnabled = ref<boolean>(false);
  const hasOwner = ref<boolean>(false);
  const autoLockMinutes = ref<number>(0);
  const currentUser = ref<AuthUser | null>(null);
  const users = ref<AuthUser[]>([]);
  const rolePermissions = ref<RolePermissionsMap>(cloneDefaultPermissions());
  const biometryAvailable = ref<boolean>(false);

  let requestSeq = 0;

  const resetState = () => {
    authEnabled.value = false;
    hasOwner.value = false;
    autoLockMinutes.value = 0;
    currentUser.value = null;
    users.value = [];
    rolePermissions.value = cloneDefaultPermissions();
    biometryAvailable.value = false;
    loading.value = false;
  };

  const refreshAuth = async () => {
    const svc = authService.value;
    const currentSeq = ++requestSeq;

    if (!svc) {
      resetState();
      return;
    }

    const [cfg, activeUsers, perms, bioOk] = await Promise.all([
      svc.getAuthConfig(),
      svc.listUsers({ includeInactive: false }),
      svc.getRolePermissions(),
      isBiometryAvailable(),
    ]);

    if (currentSeq !== requestSeq) return;

    authEnabled.value = cfg.enabled;
    hasOwner.value = cfg.hasOwner;
    autoLockMinutes.value = cfg.autoLockMinutes;
    users.value = activeUsers;
    rolePermissions.value = perms;
    biometryAvailable.value = bioOk;

    if (!cfg.enabled) {
      currentUser.value = null;
    } else if (currentUser.value) {
      const updated = activeUsers.find((u) => u.id === currentUser.value?.id) ?? null;
      currentUser.value = updated;
    }

    loading.value = false;
  };

  watch(
    authService,
    (svc) => {
      if (!svc) {
        requestSeq += 1;
        resetState();
        return;
      }
      // Reset active user when switching auth service instances (e.g., DB profile switch)
      currentUser.value = null;
      loading.value = true;
      void refreshAuth().catch(() => {
        loading.value = false;
      });
    },
    { immediate: true },
  );

  const logout = () => {
    currentUser.value = null;
  };

  // Idle auto-lock when auth is active and autoLockMinutes > 0
  watch(
    [authService, authEnabled, currentUser, autoLockMinutes],
    ([svc, enabled, user, minutes], _oldValue, onCleanup) => {
      if (!svc || !enabled || !user || minutes <= 0) {
        return;
      }

      const timeoutMs = minutes * 60_000;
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

      onCleanup(() => {
        if (timerId !== null) {
          window.clearTimeout(timerId);
        }
        for (const ev of events) {
          window.removeEventListener(ev, handleActivity);
        }
      });
    },
    { immediate: true },
  );

  const can = (permission: Permission): boolean => {
    if (!authService.value || !authEnabled.value) {
      return true;
    }
    const user = currentUser.value;
    if (!user) {
      return false;
    }
    if (user.role === 'owner' && OWNER_LOCKED_PERMISSIONS.includes(permission)) {
      return true;
    }
    return rolePermissions.value[user.role]?.includes(permission) ?? false;
  };

  const loginWithPassword = async (username: string, password: string): Promise<AuthUser> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    const user = await svc.loginWithPassword(username, password);
    currentUser.value = user;
    await refreshAuth();
    return user;
  };

  const loginWithPin = async (userId: string, pin: string): Promise<AuthUser> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    const user = await svc.loginWithPin(userId, pin);
    currentUser.value = user;
    await refreshAuth();
    return user;
  };

  const loginWithBiometric = async (userId?: string): Promise<AuthUser> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    let credentialIds: string[] = [];
    if (userId) {
      const list = await svc.listBiometrics(userId);
      credentialIds = list.map((b) => b.credentialId);
    } else {
      const activeUsers = await svc.listUsers({ includeInactive: false });
      const bioUsers = activeUsers.filter((u) => u.biometricCount > 0);
      const nested = await Promise.all(bioUsers.map((u) => svc.listBiometrics(u.id)));
      credentialIds = nested.flat().map((b) => b.credentialId);
    }
    if (credentialIds.length === 0) {
      throw new Error('No biometric credentials available');
    }
    const { credentialId } = await authenticateBiometric(credentialIds);
    const user = await svc.loginWithBiometric(credentialId);
    currentUser.value = user;
    await refreshAuth();
    return user;
  };

  const enableAuth = async (input: {
    username: string;
    displayName: string;
    password: string;
    pin?: string;
  }): Promise<{ owner: AuthUser; recoveryCode: string }> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    const result = await svc.enableAuth(input);
    // Keep the owner signed in so the one-time recovery code confirmation stays visible
    currentUser.value = result.owner;
    await refreshAuth();
    return result;
  };

  const disableAuth = async (password: string): Promise<void> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    const user = currentUser.value;
    if (!user) {
      throw new Error('Authentication required');
    }
    await svc.disableAuth(user, password);
    currentUser.value = null;
    await refreshAuth();
  };

  const updateAutoLockMinutes = async (minutes: number): Promise<void> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    const user = currentUser.value;
    if (!user) {
      throw new Error('Authentication required');
    }
    const cfg = await svc.updateAuthSettings(user, { autoLockMinutes: minutes });
    autoLockMinutes.value = cfg.autoLockMinutes;
  };

  const recoverOwnerPassword = async (
    username: string,
    recoveryCode: string,
    newPassword: string,
  ): Promise<{ owner: AuthUser; recoveryCode: string }> => {
    const svc = authService.value;
    if (!svc) {
      throw new Error('Authentication service is unavailable');
    }
    return svc.recoverOwnerPassword(username, recoveryCode, newPassword);
  };

  const value: AuthContextValue = {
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
  };

  provide(AUTH_KEY, value);
  return value;
}

export function useAuth(): AuthContextValue {
  const ctx = inject(AUTH_KEY);
  if (!ctx) {
    throw new Error('useAuth must be used inside provideAuth');
  }
  return ctx;
}
