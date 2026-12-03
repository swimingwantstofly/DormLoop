// DormLoop — Firebase 共用設定（登入、AI 都從這裡拿 app）
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js";

export const firebaseConfig = {
  apiKey: "AIzaSyD1kh1m0V3moaEyX9uwVVox4n2bFGhgzFM",
  authDomain: "dormloop-124d3.firebaseapp.com",
  projectId: "dormloop-124d3",
  storageBucket: "dormloop-124d3.firebasestorage.app",
  messagingSenderId: "358095985152",
  appId: "1:358095985152:web:e6083e931f54ac1f9116e5"
};

/* App Check：保護 AI 不被別人盜用。
   在 Firebase 主控台設定好之後，把 reCAPTCHA 的「網站金鑰（site key）」貼到 key。
   type 依主控台用的種類填 "enterprise" 或 "v3"。key 留空 = 先不啟用。 */
export const APP_CHECK = { type: "enterprise", key: "6LdncT4uAAAAAAKTiXJc0IzbWWE5TrkHSmzW2c2J" };

export const app = initializeApp(firebaseConfig);

const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
if (APP_CHECK.key) {
  // 本機測試用 debug token：瀏覽器主控台會印出一串 token，要貼到 Firebase 主控台
  if (isLocal) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  const provider = APP_CHECK.type === "v3"
    ? new ReCaptchaV3Provider(APP_CHECK.key)
    : new ReCaptchaEnterpriseProvider(APP_CHECK.key);
  initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
}
