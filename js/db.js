// DormLoop — 商品存到雲端（Cloud Firestore）
// 照片先壓縮，直接存在 Firestore（不用 Cloud Storage，所以不用升級付費方案）
import { app } from "./firebase-app.js?v=7";
import { getAuth, onAuthStateChanged, updateProfile } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, getDoc, deleteDoc, onSnapshot, updateDoc, deleteField,
  query, orderBy, limit, serverTimestamp, writeBatch, where, getDocs, increment
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const db = getFirestore(app);
const auth = getAuth(app);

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
    sellerUid: u.uid, sellerName: String(u.displayName || u.email.split("@")[0]).slice(0, 60),
    status: "active", createdAt: serverTimestamp()
  });
  batch.set(doc(db, "itemPhotos", ref.id), { photos: packed, sellerUid: u.uid });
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
    window.dispatchEvent(new CustomEvent("dl-member", { detail: { member: data.member === true } }));
    window.dispatchEvent(new CustomEvent("dl-saved", { detail: { ids: Array.isArray(data.saved) ? data.saved : null } }));
    window.dispatchEvent(new CustomEvent("dl-profile", { detail: { bld: data.dormBld || "", floor: data.dormFloor || 0, moveOut: data.moveOut || "" } }));
    window.dispatchEvent(new CustomEvent("dl-ai-usage", { detail: { month: data.aiMonth || "", count: data.aiCount || 0 } }));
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

/* ---------- 搬家週通行證（示範：按了就加入，還沒有真的付款）---------- */
async function setMember(on) {
  const u = auth.currentUser;
  if (!u) return;
  await setDoc(doc(db, "users", u.uid), { member: !!on, updatedAt: serverTimestamp() }, { merge: true });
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
/* ---------- 免費用戶每月 AI 次數 ---------- */
async function saveAIUsage(month, count) {
  const u = auth.currentUser;
  if (!u) return;
  await setDoc(doc(db, "users", u.uid), { aiMonth: month, aiCount: count, updatedAt: serverTimestamp() }, { merge: true });
}
/* ---------- 會員專屬：把商品放上首頁推薦位 ---------- */
async function setPromo(id, on) {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, "items", id), { promo: on ? Date.now() : deleteField() });
}

onAuthStateChanged(auth, (u) => {
  if (stop) { stop(); stop = null; }
  if (!u) { emit([], null); return; }
  loadNick(u);
  const q = query(collection(db, "items"), orderBy("createdAt", "desc"), limit(200));
  stop = onSnapshot(q, (snap) => {
    emit(snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })), null, true);
  }, (err) => { console.warn("[DormLoop] Firestore", err); emit(null, err.code || String(err)); });
});

window.DL_DB = { publish, update, setOff, getPhotos, remove, setNick, setMember, setPromo, saveAIUsage, setDorm, setSaved, addView, setMoveOut };
window.dispatchEvent(new Event("dl-db-ready"));
