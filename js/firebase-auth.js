// DormLoop — Firebase Google 登入（只允許政大帳號）
import { app } from "./firebase-app.js?v=7";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";

const auth = getAuth(app);
auth.languageCode = "zh-TW";

const NCCU = /@(g\.)?nccu\.edu\.tw$/i;

function emit(user) {
  const detail = user ? {
    uid: user.uid,
    name: user.displayName || user.email.split("@")[0],
    email: user.email,
    photo: user.photoURL || ""
  } : null;
  window.dispatchEvent(new CustomEvent("dl-auth", { detail }));
}

async function login(hint) {
  const provider = new GoogleAuthProvider();
  const params = { prompt: "select_account" };
  if (hint) params.login_hint = hint;
  provider.setCustomParameters(params);
  const res = await signInWithPopup(auth, provider);
  if (!NCCU.test(res.user.email || "")) {
    await signOut(auth);
    const err = new Error("not NCCU account");
    err.code = "dl/not-nccu";
    throw err;
  }
  return res.user;
}

function logout() { return signOut(auth); }

window.DL_AUTH = { login, logout, get user() { return auth.currentUser; } };

onAuthStateChanged(auth, (user) => {
  if (user && !NCCU.test(user.email || "")) { signOut(auth); return; }
  emit(user);
});
