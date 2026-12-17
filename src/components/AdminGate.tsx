import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  getAdminStatus,
  loginAdmin,
  logoutAdmin,
  setupAdminPassword,
} from '../lib/adminAuth';
import {
  auth,
  checkGoogleRedirectResult,
  db,
  logOutFirebase,
  signInWithGoogle,
  signInWithGoogleRedirect,
} from '../lib/firebase';

const BOOTSTRAPPED_ADMIN_EMAIL = 'manuel.arias.rodil@gmail.com';

interface AdminGateProps {
  children: (actions: { logout: () => Promise<void>; adminEmail: string }) => ReactNode;
  title?: string;
  dark?: boolean;
  onNavigateHome?: () => void;
}

export function AdminGate({
  children,
  title = 'Panel admin',
  dark = false,
  onNavigateHome,
}: AdminGateProps) {
  const [checkingServer, setCheckingServer] = useState(true);
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [serverAuthed, setServerAuthed] = useState(false);

  const [pwd, setPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [submittingPwd, setSubmittingPwd] = useState(false);

  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [fbReady, setFbReady] = useState(false);
  const [fbAuthorized, setFbAuthorized] = useState(false);
  const [fbCheckingRole, setFbCheckingRole] = useState(false);
  const [fbError, setFbError] = useState('');

  useEffect(() => {
    let active = true;
    getAdminStatus().then((st) => {
      if (!active) return;
      setPasswordConfigured(st.passwordConfigured);
      setServerAuthed(st.authenticated);
      setCheckingServer(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      setFbReady(true);
      setFbError('');
      if (!user) {
        setFbAuthorized(false);
        return;
      }
      if (user.emailVerified && user.email === BOOTSTRAPPED_ADMIN_EMAIL) {
        setFbAuthorized(true);
        return;
      }
      setFbCheckingRole(true);
      try {
        const snap = await getDoc(doc(db, 'admins', user.uid));
        setFbAuthorized(snap.exists());
      } catch {
        setFbAuthorized(false);
      } finally {
        setFbCheckingRole(false);
      }
    });
    return unsub;
  }, []);

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPwdError('');
    setSubmittingPwd(true);
    try {
      const res = passwordConfigured
        ? await loginAdmin(pwd)
        : await setupAdminPassword(pwd);
      if (!res.ok) {
        setPwdError(res.error || 'Contraseña incorrecta.');
      } else {
        setPwd('');
        setPasswordConfigured(true);
        setServerAuthed(true);
      }
    } finally {
      setSubmittingPwd(false);
    }
  }

  useEffect(() => {
    checkGoogleRedirectResult().catch((err) => {
      const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : '';
      if (code && code !== 'auth/null-user') {
        setFbError(formatAuthError(code, err instanceof Error ? err.message : ''));
      }
    });
  }, []);

  function formatAuthError(code: string, message: string): string {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (code === 'auth/unauthorized-domain') {
      return `El dominio «${host}» no está autorizado en Firebase Auth (${code}). Este proyecto de Firebase solo autoriza automáticamente la app publicada desde Google AI Studio (Cloud Run).`;
    }
    if (code === 'auth/popup-blocked') {
      return `El navegador ha bloqueado la ventana emergente de Google (${code}). Permite ventanas emergentes para este sitio e inténtalo de nuevo.`;
    }
    if (code === 'auth/cancelled-popup-request' || code === 'auth/popup-closed-by-user') {
      return '';
    }
    if (code === 'auth/operation-not-allowed') {
      return `El inicio de sesión con Google no está activado en Firebase (${code}).`;
    }
    if (code === 'auth/network-request-failed') {
      return `Error de red al conectar con Google (${code}). Comprueba tu conexión o bloqueadores.`;
    }
    return `No se pudo iniciar sesión con Google (${code || message || 'error desconocido'}).`;
  }

  async function handleGoogleAdmin() {
    setFbError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : '';
      const msg = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithGoogleRedirect();
          return;
        } catch (redirErr) {
          const redirCode =
            typeof redirErr === 'object' && redirErr && 'code' in redirErr
              ? String(redirErr.code)
              : code;
          setFbError(formatAuthError(redirCode, msg));
          return;
        }
      }
      const formatted = formatAuthError(code, msg);
      if (formatted) {
        setFbError(formatted);
      }
    }
  }

  async function handleLogout() {
    await logoutAdmin();
    setServerAuthed(false);
    setPwd('');
  }

  if (checkingServer || !fbReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#124432] text-[#F6ECDC]">
        <p className="text-base font-medium">Comprobando acceso…</p>
      </div>
    );
  }

  if (!serverAuthed) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 box-border bg-[#124432]">
        <form
          onSubmit={handlePasswordSubmit}
          className="w-full max-w-[390px] bg-[#FFFDF8] rounded-none p-8 flex flex-col gap-4 text-[#1B1B1B] shadow-lg"
        >
          <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="10" width="14" height="10" rx="2" stroke="#124432" strokeWidth="2" fill="none" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="#124432" strokeWidth="2" fill="none" />
          </svg>
          <h1 className="font-display text-[28px] text-[#124432] m-0 leading-none">
            {title}
          </h1>

          {!passwordConfigured && (
            <p className="m-0 text-[13px] leading-relaxed text-[#5B6159]">
              No hay contraseña definida en <code className="font-mono">ADMIN_PASSWORD</code>. Define una contraseña temporal para esta sesión del servidor.
            </p>
          )}

          <div className="flex flex-col gap-2">
            <label htmlFor="admin-pwd" className="text-[15px] font-semibold">
              {passwordConfigured ? 'Contraseña' : 'Nueva contraseña de administrador'}
            </label>
            <input
              id="admin-pwd"
              type="password"
              value={pwd}
              onChange={(e) => {
                setPwd(e.target.value);
                setPwdError('');
              }}
              autoComplete="current-password"
              className="h-[46px] border border-[#124432]/35 rounded-none px-[14px] text-[16px] bg-white box-border"
            />
          </div>

          {pwdError && (
            <span role="alert" className="text-[14px] font-semibold text-[#C62828]">
              {pwdError}
            </span>
          )}

          <button
            type="submit"
            disabled={submittingPwd || pwd.length === 0}
            className="h-[46px] border-0 rounded-none bg-[#124432] text-white font-semibold text-[15px] cursor-pointer disabled:opacity-60 hover:brightness-110 transition-colors"
          >
            {submittingPwd
              ? 'Verificando…'
              : passwordConfigured
                ? 'Entrar'
                : 'Guardar y entrar'}
          </button>

          {onNavigateHome && (
            <button
              type="button"
              onClick={onNavigateHome}
              className="min-h-[40px] rounded-none text-sm font-medium text-[#124432]/75 hover:text-[#124432] bg-transparent border-0 cursor-pointer"
            >
              Volver a portada
            </button>
          )}
        </form>
      </div>
    );
  }

  if (!fbUser || !fbAuthorized) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 box-border bg-[#124432]">
        <div className="w-full max-w-[420px] bg-[#FFFDF8] rounded-none p-8 flex flex-col gap-4 text-[#1B1B1B] shadow-lg">
          <h1 className="font-display text-[26px] text-[#124432] m-0 leading-none">
            VERIFICAR BASE DE DATOS
          </h1>
          <p className="m-0 text-[14px] leading-relaxed text-[#5B6159]">
            {fbCheckingRole
              ? 'Comprobando permisos de administrador…'
              : fbUser
                ? `La cuenta ${fbUser.email} no tiene permisos de administrador en Firestore. Inicia sesión con la cuenta autorizada.`
                : 'Conecta la cuenta Google administradora para gestionar el concurso.'}
          </p>

          {fbError && (
            <span role="alert" className="text-[14px] font-semibold text-[#C62828]">
              {fbError}
            </span>
          )}

          <button
            type="button"
            onClick={handleGoogleAdmin}
            className="h-[46px] border-0 rounded-none bg-[#C62828] text-white font-semibold text-[15px] cursor-pointer hover:brightness-110 transition-colors"
          >
            {fbUser ? 'Cambiar cuenta Google' : 'Conectar cuenta Google'}
          </button>

          {fbUser && (
            <button
              type="button"
              onClick={() => logOutFirebase()}
              className="h-[42px] rounded-none border border-[#124432]/30 bg-transparent text-[#124432] font-medium text-[14px] cursor-pointer hover:bg-[#124432]/5"
            >
              Desconectar Google
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[40px] rounded-none text-sm font-medium text-[#5B6159] bg-transparent border-0 cursor-pointer hover:text-[#1B1B1B]"
          >
            Cerrar sesión admin
          </button>
        </div>
      </div>
    );
  }

  return <>{children({ logout: handleLogout, adminEmail: fbUser.email || '' })}</>;
}
