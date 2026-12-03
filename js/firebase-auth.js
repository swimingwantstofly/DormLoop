// DormLoop — Firebase Google 登入（只允許政大帳號）
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyD1kh1m0V3moaEyX9uwVVox4n2bFGhgzFM",
  authDomain: "dormloop-124d3.firebaseapp.com",
  projectId: "dormloop-124d3",
  storageBucket: "dormloop-124d3.firebasestorage.app",
  messagingSenderId: "358095985152",
  appId: "1:358095985152:web:e6083e931f54ac1f9116e5"
};

const app = initializeApp(firebaseConfig);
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
  // 保險：非政大帳號一律登出
  if (user && !NCCU.test(user.email || "")) { signOut(auth); return; }
  emit(user);
});
