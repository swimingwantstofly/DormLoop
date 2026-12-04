// DormLoop：綠界 ECPay 金流「測試環境」示範
// ⚠️ 只能用在示範：這裡用的是綠界公開的測試商店金鑰，不會真的扣款。
// 正式上線時，HashKey / HashIV 絕對不能放在網頁裡，
// 要改成由後端（例如 Cloud Functions）產生 CheckMacValue，並由後端接收 ReturnURL 的付款通知、驗證後才開通會員。

const ECPAY = {
  action: "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5", // 測試環境
  merchantID: "2000132",          // 綠界公開的測試特店（不需 3D 驗證）
  hashKey: "5294y06JbISpM5x9",
  hashIV: "v77hoKGq4kWxNNIS"
};

// 綠界規定的網址編碼（.NET 規則）：空白變 +，- _ . ! * ( ) 不編碼，全部轉小寫
function ecEncode(s) {
  return encodeURIComponent(s).replace(/%20/g, "+").replace(/~/g, "%7e").replace(/'/g, "%27").toLowerCase();
}
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
export async function checkMac(params, key = ECPAY.hashKey, iv = ECPAY.hashIV) {
  const keys = Object.keys(params).filter(k => k !== "CheckMacValue")
    .sort((a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); return a < b ? -1 : a > b ? 1 : 0; });
  const raw = "HashKey=" + key + "&" + keys.map(k => k + "=" + params[k]).join("&") + "&HashIV=" + iv;
  return (await sha256Hex(ecEncode(raw))).toUpperCase();
}

// 台灣時間 yyyy/MM/dd HH:mm:ss
function twNow() {
  const d = new Date(Date.now() + 8 * 3600 * 1000), p = n => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

// 開始付款：建立訂單參數、算檢查碼，然後整頁跳到綠界付款頁
export async function start({ amount, itemName, uid }) {
  const tradeNo = "DL" + Date.now() + String(Math.floor(Math.random() * 1000)).padStart(3, "0"); // 18 碼、不重複
  const here = location.origin + location.pathname;
  const params = {
    MerchantID: ECPAY.merchantID,
    MerchantTradeNo: tradeNo,
    MerchantTradeDate: twNow(),
    PaymentType: "aio",
    TotalAmount: String(amount),
    TradeDesc: "DormLoop member pass",
    ItemName: itemName,
    ReturnURL: here,                       // 正式版要換成後端網址（綠界會把付款結果送到這裡）
    ClientBackURL: here + "?paid=" + tradeNo, // 付款完成頁的「返回商店」按鈕
    ChoosePayment: "Credit",
    EncryptType: "1"
  };
  params.CheckMacValue = await checkMac(params);
  try {
    localStorage.setItem("dl-pay-pending", JSON.stringify({ no: tradeNo, uid, amount, at: Date.now() }));
  } catch (e) {}
  const f = document.createElement("form");
  f.method = "POST"; f.action = ECPAY.action; f.style.display = "none";
  for (const [k, v] of Object.entries(params)) {
    const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; f.appendChild(i);
  }
  document.body.appendChild(f);
  f.submit(); // 同一個分頁跳轉（iPhone 不能另開視窗）
  return tradeNo;
}

window.DL_PAY = { start, checkMac };
