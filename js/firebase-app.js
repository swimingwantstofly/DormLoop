// DormLoop — Firebase 共用設定（登入、資料庫、AI 都從這裡拿 app）
// App Check 移到 appcheck.js，只有用到 AI 時才載入，讓登入更快
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";

export const firebaseConfig = {
  apiKey: "AIzaSyD1kh1m0V3moaEyX9uwVVox4n2bFGhgzFM",
  // 網站放在 Firebase Hosting（dormloop-124d3.web.app）時，登入用同一個網址，iPhone Safari 才不會擋
  authDomain: /(^|\.)dormloop-124d3\.(web\.app|firebaseapp\.com)$/.test(location.hostname) ? location.hostname : "dormloop-124d3.firebaseapp.com",
  projectId: "dormloop-124d3",
  storageBucket: "dormloop-124d3.firebasestorage.app",
  messagingSenderId: "358095985152",
  appId: "1:358095985152:web:e6083e931f54ac1f9116e5"
};

export const app = initializeApp(firebaseConfig);
