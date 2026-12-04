// DormLoop — 預約、取貨碼、私訊（Cloud Firestore）
import { app } from "./firebase-app.js?v=6";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, onSnapshot, query, where, orderBy, limit,
  serverTimestamp, writeBatch, updateDoc, setDoc, getDocs
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const db = getFirestore(app);
const auth = getAuth(app);
const me = () => auth.currentUser;
const myName = () => { const u = me(); return String(u.displayName || u.email.split("@")[0]).slice(0, 60); };

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function newCode() {
  const a = new Uint32Array(1); crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000));          // 6 位數
}
function newToken() {
  const a = new Uint8Array(12); crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, "0")).join("");   // 24 個亂碼字元（放在 QR Code 裡）
}
function need() { if (!me()) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; } }

/* ---------- 買家：預約面交 ---------- */
async function book(item, slot, firstMsg) {
  need();
  const u = me();
  const ref = doc(collection(db, "orders"));
  const text = String(firstMsg || "").slice(0, 500);
  const batch = writeBatch(db);
  batch.set(ref, {
    itemId: item.id, itemName: item.name, itemCat: item.cat, price: item.price,
    buyerUid: u.uid, buyerName: myName(), sellerUid: item.sellerUid, sellerName: item.sellerName,
    slot: String(slot).slice(0, 40), status: "requested",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    lastMsg: text, lastAt: serverTimestamp(), lastFrom: u.uid
  });
  if (text) batch.set(doc(collection(db, "orders", ref.id, "messages")), { from: u.uid, text, at: serverTimestamp() });
  await batch.commit();
  return ref.id;
}

/* 賣家看自己的取貨碼和 QR 內容（只有賣家讀得到） */
const codeCache = {};
async function getCode(orderId) {
  if (codeCache[orderId]) return codeCache[orderId];
  const s = await getDoc(doc(db, "orders", orderId, "private", "seller"));
  if (!s.exists()) return null;
  const d = s.data();
  return (codeCache[orderId] = { code: d.code, qr: "DL:" + orderId + ":" + d.token });
}

/* ---------- 賣家：確認 / 婉拒；雙方：取消 ---------- */
async function confirm(order) {
  need();
  const code = newCode(), token = newToken();
  const batch = writeBatch(db);
  batch.update(doc(db, "orders", order.id), { status: "confirmed", updatedAt: serverTimestamp() });
  batch.set(doc(db, "orders", order.id, "private", "seller"), {
    code, token, sellerUid: me().uid,
    codeHash: await sha256(order.id + ":" + code),
    tokenHash: await sha256(order.id + ":" + token)
  });
  batch.update(doc(db, "items", order.itemId), { status: "reserved" });
  await batch.commit();
}
async function cancel(order) {
  need();
  const batch = writeBatch(db);
  batch.update(doc(db, "orders", order.id), { status: "cancelled", updatedAt: serverTimestamp() });
  // 賣家取消已確認的預約 → 商品重新開放
  if (order.sellerUid === me().uid && order.status === "confirmed") batch.update(doc(db, "items", order.itemId), { status: "active" });
  await batch.commit();
}

/* 賣家：買家取消後，讓商品重新開放 */
async function reopen(itemId) {
  need();
  await updateDoc(doc(db, "items", itemId), { status: "active" });
}

/* ---------- 買家：掃賣家的 QR Code（或輸入 6 位數），確認收到、完成交易 ----------
   比對的答案藏在只有賣家讀得到的地方，由 Firebase 安全規則在伺服器端檢查，買家看不到答案。 */
async function complete(order, secret) {
  need();
  const check = await sha256(order.id + ":" + String(secret).trim());
  try {
    await updateDoc(doc(db, "orders", order.id), { status: "done", codeCheck: check, updatedAt: serverTimestamp() });
  } catch (err) {
    if (err && err.code === "permission-denied") { const e = new Error("wrong code"); e.code = "dl/wrong-code"; throw e; }
    throw err;
  }
}
/* 賣家：交易完成後把商品標成已售出 */
async function markSold(itemId) {
  need();
  await updateDoc(doc(db, "items", itemId), { status: "sold" });
}

/* ---------- 私訊 ---------- */
async function send(orderId, text) {
  need();
  const t = String(text || "").trim().slice(0, 500);
  if (!t) return;
  const batch = writeBatch(db);
  batch.set(doc(collection(db, "orders", orderId, "messages")), { from: me().uid, text: t, at: serverTimestamp() });
  batch.update(doc(db, "orders", orderId), { lastMsg: t, lastAt: serverTimestamp(), lastFrom: me().uid });
  await batch.commit();
}
let stopChat = null;
function openChat(orderId) {
  closeChat();
  const q = query(collection(db, "orders", orderId, "messages"), orderBy("at", "asc"), limit(300));
  stopChat = onSnapshot(q, (snap) => {
    const list = snap.docs.map(d => { const x = d.data({ serverTimestamps: "estimate" }); return { id: d.id, from: x.from, text: x.text, at: x.at ? x.at.toMillis() : Date.now() }; });
    window.dispatchEvent(new CustomEvent("dl-msgs", { detail: { orderId, list } }));
  }, (err) => { console.warn("[DormLoop] chat", err); window.dispatchEvent(new CustomEvent("dl-msgs", { detail: { orderId, list: null, error: err.code } })); });
}
function closeChat() { if (stopChat) { stopChat(); stopChat = null; } }

/* ---------- 評分：交易完成後，買賣雙方互相評分（每人每筆一次）---------- */
async function rate(order, stars, comment) {
  need();
  const u = me();
  const buyer = order.buyerUid === u.uid;
  await setDoc(doc(db, "reviews", order.id + "_" + u.uid), {
    orderId: order.id, fromUid: u.uid, toUid: buyer ? order.sellerUid : order.buyerUid,
    role: buyer ? "buyer" : "seller",
    stars: Math.min(5, Math.max(1, Math.round(Number(stars) || 0))),
    comment: String(comment || "").trim().slice(0, 200),
    at: serverTimestamp()
  });
}
// 某個人收到的平均評分
const statCache = {};
async function stats(uid, fresh) {
  if (!uid) return null;
  if (statCache[uid] && !fresh) return statCache[uid];
  const snap = await getDocs(query(collection(db, "reviews"), where("toUid", "==", uid), limit(300)));
  const list = snap.docs.map(d => d.data());
  const count = list.length;
  const avg = count ? list.reduce((a, r) => a + (r.stars || 0), 0) / count : 0;
  return (statCache[uid] = { avg, count });
}
// 我給過的評分（用來知道哪些交易已經評過）
let stopRev = null;
function watchMyReviews(u) {
  if (stopRev) { stopRev(); stopRev = null; }
  if (!u) { window.dispatchEvent(new CustomEvent("dl-myreviews", { detail: { list: [] } })); return; }
  stopRev = onSnapshot(query(collection(db, "reviews"), where("fromUid", "==", u.uid), limit(300)), (snap) => {
    window.dispatchEvent(new CustomEvent("dl-myreviews", { detail: { list: snap.docs.map(d => d.data()) } }));
  }, (err) => console.warn("[DormLoop] reviews", err));
}

/* ---------- 即時同步「我的訂單」（我是買家或賣家）---------- */
let stops = [];
const parts = { buyer: [], seller: [] };
function emit(error) {
  const all = [...parts.buyer, ...parts.seller];
  const seen = new Set();
  const list = all.filter(o => !seen.has(o.id) && seen.add(o.id)).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  window.dispatchEvent(new CustomEvent("dl-orders", { detail: { list, error } }));
}
function conv(d) {
  const x = d.data({ serverTimestamps: "estimate" });
  return { id: d.id, ...x, lastAt: x.lastAt ? x.lastAt.toMillis() : 0, createdAt: x.createdAt ? x.createdAt.toMillis() : 0 };
}
onAuthStateChanged(auth, (u) => {
  stops.forEach(f => f()); stops = []; parts.buyer = []; parts.seller = [];
  closeChat();
  watchMyReviews(u);
  if (!u) { emit(null); return; }
  for (const role of ["buyer", "seller"]) {
    const q = query(collection(db, "orders"), where(role + "Uid", "==", u.uid), limit(100));
    stops.push(onSnapshot(q, (snap) => { parts[role] = snap.docs.map(conv); emit(null); },
      (err) => { console.warn("[DormLoop] orders", err); emit(err.code || String(err)); }));
  }
});

window.DL_ORD = { book, getCode, confirm, cancel, complete, markSold, reopen, send, openChat, closeChat, rate, stats };
