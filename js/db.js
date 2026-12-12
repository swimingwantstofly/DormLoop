// DormLoop — 商品存到雲端（Cloud Firestore）
// 照片先壓縮，直接存在 Firestore（不用 Cloud Storage，所以不用升級付費方案）
import { app } from "./firebase-app.js?v=7";
import { getAuth, onAuthStateChanged, updateProfile } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, getDoc, deleteDoc, onSnapshot, updateDoc, deleteField,
  query, orderBy, limit, startAfter, serverTimestamp, writeBatch, where, getDocs, increment
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const db = getFirestore(app);
const auth = getAuth(app);

/* ---------- 面交時段：最多 5 個，格式 {d:"2026-12-20", s:"19:00", e:"21:00"} ---------- */
function cleanSlots(list) {
  const okD = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x), okT = (x) => /^\d{2}:\d{2}$/.test(x);
  return (Array.isArray(list) ? list : []).filter(x => x && okD(x.d) && okT(x.s) && okT(x.e)).slice(0, 5)
    .map(x => ({ d: x.d, s: x.s, e: x.e }));
}

/* ---------- 照片壓縮 ---------- */
function loadImg(src) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}
async function shrink(dataUrl, max, q) {
  const img = await loadImg(dataUrl);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}
// 全部照片加起來控制在約 800 KB 以內（Firestore 一筆資料上限 1 MB）
async function packPhotos(list) {
  for (const [max, q] of [[960, 0.72], [800, 0.65], [640, 0.6], [480, 0.55]]) {
    const out = [];
    for (const p of list) out.push(await shrink(p, max, q));
    if (out.reduce((a, b) => a + b.length, 0) < 800000) return out;
  }
  return [await shrink(list[0], 480, 0.55)];
}

/* ---------- 上架 ---------- */
async function publish(item, photos) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  const ref = doc(collection(db, "items"));
  const thumb = photos.length ? await shrink(photos[0], 360, 0.7) : "";
  const packed = photos.length ? await packPhotos(photos) : [];
  const batch = writeBatch(db);
  batch.set(ref, {
    name: { zh: String(item.name.zh || "").slice(0, 60), en: String(item.name.en || item.name.zh || "").slice(0, 60) },
    desc: { zh: String(item.desc.zh || "").slice(0, 500), en: String(item.desc.en || "").slice(0, 500) },
    price: Math.min(100000, Math.max(0, Math.round(Number(item.price) || 0))), cond: item.cond, cat: item.cat,
    ...(item.cat === "other" && String(item.catText || "").trim().slice(0, 20) ? { catText: String(item.catText || "").trim().slice(0, 20) } : {}),
    // AI 產生的搜尋關鍵字（同義詞、俗稱），讓搜「髮圈」也找得到「髮繩」
    ...(String(item.kw || "").slice(0, 200) ? { kw: String(item.kw || "").slice(0, 200) } : {}),
    b: Math.round(Number(item.b) || 0),
    bldg: String(item.bldg || "").slice(0, 20), dorm: String(item.dorm || "").slice(0, 30),
    defects: (item.defects || []).slice(0, 10), thumb, photoCount: packed.length,
    slots: cleanSlots(item.slots),
    sellerUid: u.uid, sellerName: String(u.displayName || u.email.split("@")[0]).slice(0, 60),
    status: "active", createdAt: serverTimestamp()
  });
  batch.set(doc(db, "itemPhotos", ref.id), { photos: packed, sellerUid: u.uid });
  // 上架額度：成功上架就 +1（下架也不會退回）
  batch.set(doc(db, "users", u.uid), { listUsed: increment(1), updatedAt: serverTimestamp() }, { merge: true });
  await batch.commit();
  return ref.id;
}

/* ---------- 編輯商品（照片不變）---------- */
async function update(id, item) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  await updateDoc(doc(db, "items", id), {
    name: { zh: String(item.name.zh || "").slice(0, 60), en: String(item.name.en || item.name.zh || "").slice(0, 60) },
    desc: { zh: String(item.desc.zh || "").slice(0, 500), en: String(item.desc.en || "").slice(0, 500) },
    price: Math.min(100000, Math.max(0, Math.round(Number(item.price) || 0))),
    cond: item.cond, cat: item.cat,
    ...(Array.isArray(item.slots) ? { slots: cleanSlots(item.slots) } : {}),
    // 分類選「其他」才存自訂文字，換回一般分類就刪掉
    catText: item.cat === "other" && String(item.catText || "").trim().slice(0, 20) ? String(item.catText || "").trim().slice(0, 20) : deleteField()
  });
}

/* 退宿出清折扣：off = 0.8（8 折）、0.5（5 折）、0（免費）；null = 取消折扣 */
async function setOff(id, off) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { off: (typeof off === "number") ? off : deleteField() });
}

async function getPhotos(id) {
  const s = await getDoc(doc(db, "itemPhotos", id));
  return s.exists() ? (s.data().photos || []) : [];
}

async function remove(id) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "items", id));
  batch.delete(doc(db, "itemPhotos", id));
  await batch.commit();
  known.delete(id); emitAll();
}

/* ---------- 即時同步商品清單 ---------- */
let stop = null;
function emit(list, error, live) {
  window.dispatchEvent(new CustomEvent("dl-items", { detail: { list, error, live: !!live } }));
}
/* ---------- 暱稱 ---------- */
function emitNick(name) { window.dispatchEvent(new CustomEvent("dl-nick", { detail: { name } })); }
async function loadNick(u) {
  try {
    const s = await getDoc(doc(db, "users", u.uid));
    const data = s.exists() ? s.data() : {};
    window.dispatchEvent(new CustomEvent("dl-saved", { detail: { ids: Array.isArray(data.saved) ? data.saved : null } }));
    window.dispatchEvent(new CustomEvent("dl-profile", { detail: { bld: data.dormBld || "", floor: data.dormFloor || 0, moveOut: data.moveOut || "" } }));
    // 上架額度：舊帳號還沒有 listUsed，就用目前自己上架過的件數補上
    let used = data.listUsed;
    if (typeof used !== "number") {
      const mine = await getDocs(query(collection(db, "items"), where("sellerUid", "==", u.uid), limit(200)));
      used = mine.size;
      if (used) await setDoc(doc(db, "users", u.uid), { listUsed: used, updatedAt: serverTimestamp() }, { merge: true });
    }
    window.dispatchEvent(new CustomEvent("dl-credits", { detail: { used, bought: data.listBought || 0 } }));
    const nick = data.nickname || "";
    if (!nick) return;
    // 讓上架、預約時用的名字（帳號顯示名稱）也是暱稱
    if (u.displayName !== nick) await updateProfile(u, { displayName: nick });
    emitNick(nick);
  } catch (err) {
    console.warn("[DormLoop] nickname", err);
    window.dispatchEvent(new CustomEvent("dl-profile", { detail: { bld: "", floor: 0, error: true } }));
  }
}
async function setNick(name) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  const nick = String(name || "").trim().slice(0, 20);
  if (!nick) { const e = new Error("empty"); e.code = "dl/empty"; throw e; }
  await setDoc(doc(db, "users", u.uid), { nickname: nick, updatedAt: serverTimestamp() }, { merge: true });
  await updateProfile(u, { displayName: nick });
  // 已經上架的商品，賣家名字也一起換
  const mine = await getDocs(query(collection(db, "items"), where("sellerUid", "==", u.uid), limit(200)));
  if (!mine.empty) {
    const batch = writeBatch(db);
    mine.docs.forEach(d => batch.update(d.ref, { sellerName: nick }));
    await batch.commit();
  }
  emitNick(nick);
  return nick;
}

/* ---------- 上架方案（示範付款：按了就加上額度，不會真的扣款）---------- */
async function buyPlan(n) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  await setDoc(doc(db, "users", u.uid), { listBought: increment(Math.max(0, Math.round(n))), updatedAt: serverTimestamp() }, { merge: true });
}

/* ---------- 平台收購 ----------
   bb = { price: 收購價, st: "wait"（待送到 Loop 站）| "in"（已送到，等工作人員點收）, at: 成立時間 } */
async function setBuyback(id, { price }) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { bb: { price: Math.round(price), st: "wait", at: Date.now() }, off: deleteField() });
}
async function bbSent(id) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { "bb.st": "in" });
}
async function bbCancel(id) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { bb: deleteField() });
}
/* 買家買平台收購的商品：示範付款，建立 Loop 站取貨單（一件商品一張），商品改成已預約 */
async function depotBuy(item, slot, payNo) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  const a = new Uint32Array(1); crypto.getRandomValues(a);
  const code = String(1000 + (a[0] % 9000));
  const batch = writeBatch(db);
  batch.set(doc(db, "depotOrders", item.id), {
    itemId: item.id, itemName: item.name, itemCat: item.cat, price: item.price,
    buyerUid: u.uid, buyerName: String(u.displayName || u.email.split("@")[0]).slice(0, 60),
    slot: String(slot || "").slice(0, 60), code, payNo: String(payNo || "").slice(0, 20), createdAt: serverTimestamp()
  });
  batch.update(doc(db, "items", item.id), { status: "reserved" });
  await batch.commit();
  return code;
}
/* ---------- 我的宿舍（只存棟別，不存樓層和房號）---------- */
// 退宿時間：格式 2027-01-15T12:00（台灣時間），空字串代表清除
async function setMoveOut(v) {
  const u = auth.currentUser;
  if (!u) return;
  const s = String(v || "").slice(0, 16);
  await setDoc(doc(db, "users", u.uid), { moveOut: s ? s : deleteField(), updatedAt: serverTimestamp() }, { merge: true });
}
async function setDorm(bld) {
  const u = auth.currentUser;
  if (!u) { const e = new Error("not signed in"); e.code = "dl/no-user"; throw e; }
  const b = String(bld || "").trim().slice(0, 20);
  await setDoc(doc(db, "users", u.uid), { dormBld: b, dormFloor: deleteField(), updatedAt: serverTimestamp() }, { merge: true });
  // 還沒賣掉的商品，宿舍也一起換
  const mine = await getDocs(query(collection(db, "items"), where("sellerUid", "==", u.uid), limit(200)));
  const act = mine.docs.filter(d => (d.data().status || "active") !== "sold");
  if (act.length) {
    const batch = writeBatch(db);
    act.forEach(d => batch.update(d.ref, { bldg: b, dorm: b }));
    await batch.commit();
  }
}
/* ---------- 觀看次數：別人點進商品頁就 +1 ---------- */
async function addView(id) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { views: increment(1) });
}
/* ---------- 收藏（存在雲端，換手機也在）---------- */
async function setSaved(ids) {
  const u = auth.currentUser;
  if (!u) return;
  await setDoc(doc(db, "users", u.uid), { saved: ids.map(String).slice(0, 300), updatedAt: serverTimestamp() }, { merge: true });
}

/* ---------- 商品清單：分批載入（省資料庫讀取次數）----------
   1. 最新 24 件即時同步
   2. 往下滑再一次載入 24 件（loadMore）
   3. 自己上架的商品另外即時同步，不會因為沒載入就看不到
   4. 收藏、訂單用到但還沒載入的商品，用 ensure(ids) 補抓 */
const PAGE = 24;
let known = new Map();   // id -> 商品資料
let unsubs = [];
let cursor = null;       // 目前載入到最舊的那一筆（下一批從它後面開始）
let more = true, loadingMore = false, firstLive = false;
const ts = (x) => (x && typeof x.toMillis === "function") ? x.toMillis() : 0;
function put(d) { known.set(d.id, { id: d.id, ...d.data({ serverTimestamps: "estimate" }) }); }
function older(d) { if (!cursor || ts(d.get("createdAt")) < ts(cursor.get("createdAt"))) cursor = d; }
function emitAll() {
  const list = [...known.values()].sort((a, b) => ts(b.createdAt) - ts(a.createdAt));
  window.dispatchEvent(new CustomEvent("dl-items", { detail: { list, error: null, live: firstLive, more } }));
}
function stopAll() { unsubs.forEach(f => f()); unsubs = []; known = new Map(); cursor = null; more = true; firstLive = false; }

async function loadMore() {
  if (!auth.currentUser || !more || loadingMore || !cursor) return;
  loadingMore = true;
  try {
    const snap = await getDocs(query(collection(db, "items"), orderBy("createdAt", "desc"), startAfter(cursor), limit(PAGE)));
    snap.docs.forEach(d => { put(d); older(d); });
    if (snap.docs.length < PAGE) more = false;
    emitAll();
  } catch (err) { console.warn("[DormLoop] loadMore", err); }
  finally { loadingMore = false; }
}
async function ensure(ids) {
  if (!auth.currentUser) return;
  const miss = [...new Set((ids || []).map(String))].filter(id => id && !known.has(id)).slice(0, 30);
  if (!miss.length) return;
  const docs = await Promise.all(miss.map(id => getDoc(doc(db, "items", id)).catch(() => null)));
  let added = false;
  docs.forEach(d => { if (d && d.exists()) { put(d); added = true; } });
  if (added) emitAll();
}

onAuthStateChanged(auth, (u) => {
  stopAll();
  if (!u) { emit([], null); return; }
  loadNick(u);
  const onErr = (err) => { console.warn("[DormLoop] Firestore", err); emit(null, err.code || String(err)); };
  // 最新 24 件（即時）。被新商品擠出前 24 名的舊商品留著，不會從畫面消失
  unsubs.push(onSnapshot(query(collection(db, "items"), orderBy("createdAt", "desc"), limit(PAGE)), (snap) => {
    snap.docChanges().forEach(c => { if (c.type !== "removed") put(c.doc); });
    snap.docs.forEach(older);
    if (!firstLive && snap.docs.length < PAGE) more = false;
    firstLive = true;
    emitAll();
  }, onErr));
  // 自己上架的商品（即時，給「我的」頁用）
  unsubs.push(onSnapshot(query(collection(db, "items"), where("sellerUid", "==", u.uid), limit(100)), (snap) => {
    snap.docChanges().forEach(c => { if (c.type === "removed") known.delete(c.doc.id); else put(c.doc); });
    if (firstLive) emitAll();
  }, (err) => console.warn("[DormLoop] mine", err)));
  // 我在 Loop 站買的東西（付款後的取貨碼）
  unsubs.push(onSnapshot(query(collection(db, "depotOrders"), where("buyerUid", "==", u.uid), limit(50)), (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    window.dispatchEvent(new CustomEvent("dl-depot", { detail: { list } }));
  }, (err) => console.warn("[DormLoop] depot", err)));
});

window.DL_DB = { publish, update, setOff, getPhotos, remove, setNick, buyPlan, setBuyback, bbSent, bbCancel, depotBuy, setDorm, setSaved, addView, setMoveOut, loadMore, ensure };
window.dispatchEvent(new Event("dl-db-ready"));
