// DormLoop — App Check：保護 AI 不被別人盜用（只有用到 AI 時才載入）
import { app } from "./firebase-app.js?v=7";
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js";

/* reCAPTCHA 的「網站金鑰（site key）」；type 填 "enterprise"（Fraud Defense）或 "v3" */
export const APP_CHECK = { type: "enterprise", key: "6LdncT4uAAAAAAKTiXJc0IzbWWE5TrkHSmzW2c2J" };

const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
if (APP_CHECK.key) {
  // 本機測試用 debug token：瀏覽器主控台會印出一串 token，要貼到 Firebase 主控台
  if (isLocal) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  const provider = APP_CHECK.type === "v3"
    ? new ReCaptchaV3Provider(APP_CHECK.key)
    : new ReCaptchaEnterpriseProvider(APP_CHECK.key);
  initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
}
