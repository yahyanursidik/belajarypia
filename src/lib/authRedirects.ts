const authRedirectOrigin = import.meta.env.VITE_AUTH_REDIRECT_ORIGIN?.trim();

function getCurrentOrigin() {
  if (typeof window === "undefined") {
    return "";
  }

  return window.location.origin;
}

export function getAuthRedirectUrl(path: string) {
  const origin = authRedirectOrigin || getCurrentOrigin();
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  return `${normalizedOrigin}${normalizedPath}`;
}

const pretestReturnKey = "ypia:pretest-auth-return";

export function pretestAuthReturn(path?: string | null) {
  const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
  return path && new RegExp(`^/pendaftaran/${uuid}/pre-test(?:\\?pengajuan=${uuid})?$`, "i").test(path) ? path : null;
}

export function rememberPretestAuthReturn(path: string | null) {
  try {
    if (path) sessionStorage.setItem(pretestReturnKey, JSON.stringify({ path, expires: Date.now() + 30 * 60 * 1000 }));
    else sessionStorage.removeItem(pretestReturnKey);
  } catch {
    // The pre-test stays available from Cek Status after sign-in.
  }
}

export function consumePretestAuthReturn() {
  try {
    const value = JSON.parse(sessionStorage.getItem(pretestReturnKey) ?? "null");
    sessionStorage.removeItem(pretestReturnKey);
    return value?.expires > Date.now() && typeof value.path === "string" ? pretestAuthReturn(value.path) : null;
  } catch {
    return null;
  }
}
