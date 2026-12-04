// DormLoop — AI 看照片，自動填好商品資訊（Firebase AI Logic + Gemini 3.5 Flash-Lite）
import { app } from "./firebase-app.js?v=7";
import "./appcheck.js?v=1";   // AI 一定要先開 App Check
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-ai.js";

const ai = getAI(app, { backend: new GoogleAIBackend() });

const CATS = ["tech", "fan", "books", "clothes", "cabinet", "bed", "beauty", "kitchen", "lamp", "chair", "desk", "bath", "sports", "other"];

const schema = Schema.object({
  properties: {
    name_zh: Schema.string({ description: "繁體中文品名，簡短，例如「木製三層收納櫃」" }),
    name_en: Schema.string({ description: "English item name, short" }),
    category: Schema.enumString({ enum: CATS, description: "desk=書桌/桌子, chair=椅子, cabinet=收納櫃/層架, bed=寢具/床墊/枕頭, lamp=燈具, fan=小家電（電風扇、吹風機、電鍋等）, tech=3C 電子（耳機、螢幕、鍵盤、充電器等）, books=書籍文具, clothes=衣物配件（衣服、鞋、包包）, kitchen=廚具餐具, bath=衛浴清潔（衣架、洗衣籃、清潔用品）, sports=運動休閒, beauty=美妝保養（化妝品、保養品、香水、美髮美甲工具、鏡子）, other=以上都不適合" }),
    cat_other: Schema.string({ description: "只有 category 是 other 時才填：繁體中文 2～6 字的分類名稱，例如「樂器」；其他情況給空字串" }),
    condition: Schema.enumString({ enum: ["new", "used", "worn"], description: "new=近全新, used=輕微使用, worn=有小瑕疵" }),
    brand: Schema.string({ description: "看得出來的品牌或型號（例如 IKEA LINNMON、Panasonic F-L12），看不出來就給空字串" }),
    new_price: Schema.integer({ description: "這件東西在台灣買全新大約多少錢（新台幣整數），依品牌、尺寸、材質估計" }),
    price: Schema.integer({ description: "建議二手售價，新台幣整數" }),
    desc_zh: Schema.string({ description: "繁體中文商品描述，1-2 句，寫尺寸、材質、狀況" }),
    desc_en: Schema.string({ description: "English description, 1-2 sentences" }),
    keywords: Schema.array({ items: Schema.string(), description: "5～10 個買家可能會用來搜尋這件物品的詞：同義詞、俗稱、品牌、英文名。例如髮繩 → 髮圈、髮束、頭繩、scrunchie" }),
    defects: Schema.array({
      items: Schema.object({
        properties: {
          photo: Schema.integer({ description: "瑕疵出現在第幾張照片，從 0 開始" }),
          x: Schema.number({ description: "瑕疵中心在照片中的水平位置，0-100（百分比）" }),
          y: Schema.number({ description: "瑕疵中心在照片中的垂直位置，0-100（百分比）" }),
          title_zh: Schema.string({ description: "繁中瑕疵名稱，例如「右側板刮痕」" }),
          title_en: Schema.string(),
          detail_zh: Schema.string({ description: "繁中補充，例如「約 3 公分，不影響使用」" }),
          detail_en: Schema.string(),
          level: Schema.integer({ description: "1=輕微, 2=明顯" })
        }
      })
    })
  }
});

const model = getGenerativeModel(ai, {
  model: "gemini-3.5-flash-lite",
  generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.2 }
});

const PROMPT = `你是政大宿舍二手家具平台 DormLoop 的上架小幫手。
以下是賣家用手機拍的同一件物品照片（依序可能是：正面、背面、側面、標籤、瑕疵特寫）。
請判斷：品名、分類、使用狀況、建議售價、簡短描述，並找出看得到的瑕疵（刮痕、掉漆、污漬、裂痕、磨損等）。
規則：
- 估價分兩步：
  1. 先判斷 new_price：這件東西在台灣買全新大約多少錢。請仔細看品牌、型號、尺寸、材質，依實際商品估，不要套用固定數字。
     參考：IKEA 小邊桌約 300～600、一般書桌 1500～4000、電腦椅 1500～6000、塑膠收納櫃 400～1200、
     單人床墊 3000～10000、檯燈 300～1500、電風扇 800～2500、吹風機 500～3000（戴森等名牌 1 萬以上）、
     筆電 2 萬～5 萬、平板 1 萬～3 萬、課本 400～1000、衣架一包 50～150。
  2. 再給 price：學生之間的二手價，大約是 new_price 的 2～6 成，越新、品牌越好越高，有瑕疵越低。
- 不同東西價格差很多，請依每件物品各自估價。
- 瑕疵只列照片中真的看得到的，看不到就回傳空陣列，不要猜。
- 瑕疵位置 x、y 是該照片中的百分比座標（左上角是 0,0）。
- 品名要寫出物品本身是什麼（例如「微軟 Surface 平板筆電」），不要寫成放著它的桌子或背景。
- 分類依「用途」判斷，對照下面清單：
  desk：書桌、桌子、折疊桌、和室桌、床上桌
  chair：椅子、辦公椅、凳子、懶骨頭
  cabinet：收納櫃、衣櫃、書櫃、抽屜櫃、置物架、層架、鞋櫃、收納盒、收納籃
  bed：床墊、枕頭、棉被、床包、床架
  lamp：檯燈、落地燈、床頭燈
  fan：小家電，例如電風扇、電暖器、吹風機、電鍋、快煮壺、微波爐、小冰箱、除濕機
  tech：3C 電子，例如筆電、平板、手機、螢幕、鍵盤、滑鼠、耳機、喇叭、充電器、延長線
  books：書、課本、講義、文具
  clothes：衣服、鞋子、包包、帽子、配件
  kitchen：鍋子、碗盤、餐具、水壺、保鮮盒
  bath：衣架、洗衣籃、曬衣架、清潔用品、衛浴用品
  sports：運動器材、球具、瑜珈墊、腳踏車配件、露營用品
  beauty：美妝保養，例如化妝品、保養品、香水、美髮工具、美甲用品、化妝鏡
  other：上面都不適合（例如樂器、垃圾桶、時鐘、裝飾品），並在 cat_other 寫一個簡短的分類名稱（例如「樂器」「居家裝飾」）
- 不要因為東西放在桌上就選 desk，也不要把不確定的東西硬塞進 cabinet。`;

async function analyze(dataUrls) {
  const parts = [{ text: PROMPT }];
  dataUrls.forEach((u, i) => {
    const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(u);
    if (m) { parts.push({ text: `照片 ${i}：` }); parts.push({ inlineData: { mimeType: m[1], data: m[2] } }); }
  });
  const result = await model.generateContent(parts);
  const out = JSON.parse(result.response.text());
  if (!CATS.includes(out.category)) out.category = "other";
  out.keywords = (Array.isArray(out.keywords) ? out.keywords : []).map(k => String(k || "").trim()).filter(Boolean).slice(0, 10);
  out.cat_other = out.category === "other" ? String(out.cat_other || "").trim().slice(0, 20) : "";
  // 用「新品價 × 使用狀況折數」算建議價，比直接猜一個數字準
  out.new_price = Math.max(0, Math.round(Number(out.new_price) || 0));
  out.brand = String(out.brand || "").trim().slice(0, 40);
  const RATE = { new: 0.6, used: 0.45, worn: 0.3 };
  const aiPrice = Math.max(0, Math.round(Number(out.price) || 0));
  if (out.new_price > 0) {
    const calc = out.new_price * (RATE[out.condition] || 0.45);
    // AI 自己給的價格如果合理（落在新品價 2～6 成之間）就跟算出來的取平均
    const ok = aiPrice >= out.new_price * 0.2 && aiPrice <= out.new_price * 0.6;
    const p = ok ? (calc + aiPrice) / 2 : calc;
    out.price = p >= 1000 ? Math.round(p / 50) * 50 : Math.max(10, Math.round(p / 10) * 10);
    out.rate = RATE[out.condition] || 0.45;
  } else {
    out.price = aiPrice;
  }
  out.defects = (out.defects || []).filter(d => d && d.photo >= 0 && d.photo < dataUrls.length)
    .map(d => ({ ...d, x: Math.min(95, Math.max(5, +d.x || 50)), y: Math.min(95, Math.max(5, +d.y || 50)), level: d.level === 2 ? 2 : 1 }));
  return out;
}

window.DL_AI = { analyze };
window.dispatchEvent(new Event("dl-ai-ready"));
