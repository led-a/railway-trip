import { parseTimeToSeconds, formatSecondsToTime, registerStationInfo } from "./utils.js";
import { TrainSimulator } from "./train.js?v=20261216-reverse-cross-line-passes";
import { Scenery } from "./scenery.js?v=20261216-megacity-scenery";
import { UI } from "./ui.js?v=20261214-train-stops-collapsed";
import { SoundEffects } from "./sound.js";
import { createWalkView } from "./walk.js?v=20261216-roadwalk-2d";

function getInitialGameTimeSeconds(startTime) {
  const value = typeof startTime === "string" ? startTime.trim() : "";
  const match = value.match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return parseTimeToSeconds("05:15:00");

  const [, hoursText, minutesText, secondsText = "0"] = match;
  const hours = Number(hoursText);
  const minutes = Number(minutesText);
  const seconds = Number(secondsText);
  if (minutes > 59 || seconds > 59) return parseTimeToSeconds("05:15:00");
  return hours * 3600 + minutes * 60 + seconds;
}

function hashStationName(name) {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

// =========================================
// 裏日付（カレンダー月日）＆時間帯で推移する地域別ランダム天気システム
// =========================================
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function createRandomStartDate() {
  const dayOfYear = Math.floor(Math.random() * 365);
  let rem = dayOfYear;
  for (let m = 0; m < 12; m++) {
    if (rem < DAYS_IN_MONTH[m]) {
      return { month: m + 1, day: rem + 1 };
    }
    rem -= DAYS_IN_MONTH[m];
  }
  return { month: 1, day: 1 };
}

function getCalendarDate(startDate, elapsedDays) {
  let mIdx = startDate.month - 1;
  let day = startDate.day + Math.max(0, elapsedDays);
  let yearOffset = 0;
  while (day > DAYS_IN_MONTH[mIdx]) {
    day -= DAYS_IN_MONTH[mIdx];
    mIdx = (mIdx + 1) % 12;
    if (mIdx === 0) yearOffset++;
  }
  const dayOfYear = DAYS_IN_MONTH.slice(0, mIdx).reduce((sum, days) => sum + days, 0) + day - 1;
  return { month: mIdx + 1, day, yearOffset, dayOfYear };
}

function isSnowyRegion(stationName = "", lineName = "") {
  const target = `${stationName} ${lineName}`;
  return /札幌|小樽|旭川|函館|釧路|帯広|稚内|網走|室蘭|苫小牧|青森|弘前|八戸|盛岡|秋田|大曲|横手|山形|米沢|新庄|酒田|鶴岡|仙台|福島|郡山|会津|新潟|長岡|直江津|上越|越後|湯沢|富山|高岡|金沢|小松|福井|敦賀|長野|松本|白馬|大町|鳥取|米子|松江|出雲|浜田|豊岡|城崎|余部|北海道|東北|奥羽|羽越|磐越|信越|北陸|飯山|大糸|只見|五能|津軽|宗谷|石北|根室|山陰|伯備/.test(target);
}

const WEATHER_LABELS = {
  sunny: "晴れ",
  cloudy: "曇り",
  rain: "雨",
  snow: "雪"
};

const WEATHER_ICONS = {
  sunny: "☀",
  cloudy: "☁",
  rain: "☂",
  snow: "❄"
};

// 1日分の天気推移スケジュールを生成（途中で雨が降りやむ／降り出す／降り続くパターンを含む）
function createDailyWeatherSchedule(month, isSnowyArea) {
  const isMidWinter = month === 12 || month === 1 || month === 2;
  const isShoulderWinter = month === 11 || month === 3;
  const isRainySeason = month === 6 || month === 9;

  const pickMainWeather = () => {
    const r = Math.random();
    if (isMidWinter) {
      if (isSnowyArea) {
        if (r < 0.45) return "snow";
        if (r < 0.75) return "cloudy";
        if (r < 0.95) return "sunny";
        return "rain";
      }
      if (r < 0.62) return "sunny";
      if (r < 0.83) return "cloudy";
      if (r < 0.92) return "rain";
      return "snow";
    }
    if (isShoulderWinter) {
      if (isSnowyArea) {
        if (r < 0.38) return "sunny";
        if (r < 0.68) return "cloudy";
        if (r < 0.88) return "rain";
        return "snow";
      }
      if (r < 0.56) return "sunny";
      if (r < 0.80) return "cloudy";
      return "rain";
    }
    if (isRainySeason) {
      if (r < 0.36) return "sunny";
      if (r < 0.66) return "cloudy";
      return "rain";
    }
    if (r < 0.58) return "sunny";
    if (r < 0.82) return "cloudy";
    return "rain";
  };

  const initial = pickMainWeather();
  const segments = [{ startSec: 0, weather: initial }];

  // 1日をいくつかの時間帯ブロック（2.5〜6時間おき）に区切って変化させる
  let cursor = (2.5 + Math.random() * 3.5) * 3600;
  let current = initial;
  const persistentStorm = Math.random() < 0.28; // 28%の確率で悪天候が長引く

  while (cursor < 86400) {
    const r = Math.random();
    let next = current;

    if (current === "rain" || current === "snow") {
      if (persistentStorm) {
        // 長引く日でも時々曇りに弱まることがある
        next = r < 0.72 ? current : "cloudy";
      } else {
        // 途中で降りやむ（曇りへ移行し、その後晴れることもある）
        if (r < 0.52) next = "cloudy";
        else if (r < 0.72) next = "sunny";
        else next = current;
      }
    } else if (current === "cloudy") {
      if (r < 0.45) {
        next = "sunny";
      } else if (r < 0.72) {
        if (isMidWinter && (isSnowyArea || Math.random() < 0.25)) next = "snow";
        else next = "rain";
      } else {
        next = "cloudy";
      }
    } else {
      // sunny
      if (r < 0.68) {
        next = "sunny";
      } else if (r < 0.90) {
        next = "cloudy";
      } else {
        // 通り雨・にわか雪
        next = isMidWinter && (isSnowyArea || Math.random() < 0.2) ? "snow" : "rain";
      }
    }

    if (next !== current) {
      segments.push({ startSec: Math.floor(cursor), weather: next });
      current = next;
    }
    cursor += (2.5 + Math.random() * 4.0) * 3600;
  }

  return segments;
}

function getWeatherAtTime(schedule, gameTimeSeconds) {
  const secInDay = ((gameTimeSeconds % 86400) + 86400) % 86400;
  let active = schedule[0]?.weather || "sunny";
  for (let i = 0; i < schedule.length; i++) {
    if (secInDay >= schedule[i].startSec) {
      active = schedule[i].weather;
    } else {
      break;
    }
  }
  return active;
}

// =========================================
// 連続時間帯カラー補間（朝→昼→夕方→夜＋駅名標点灯）
// =========================================
function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function rgbToHex([r, g, b]) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(hexA, hexB, t) {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  return rgbToHex([
    lerp(rgbA[0], rgbB[0], t),
    lerp(rgbA[1], rgbB[1], t),
    lerp(rgbA[2], rgbB[2], t)
  ]);
}

const SKY_KEYFRAMES = [
  { min: 0,    top: "#030712", mid: "#0b132b", bot: "#172554", bright: 0.34, sepia: 0.00, sat: 0.72, star: 1.00, signGlow: 1.00 },
  { min: 255,  top: "#060d1f", mid: "#131d36", bot: "#24344d", bright: 0.40, sepia: 0.04, sat: 0.78, star: 0.85, signGlow: 0.90 }, // 4:15
  { min: 315,  top: "#1e3a8a", mid: "#c2410c", bot: "#fdba74", bright: 0.72, sepia: 0.24, sat: 1.15, star: 0.15, signGlow: 0.25 }, // 5:15 朝焼け
  { min: 390,  top: "#2563eb", mid: "#7dd3fc", bot: "#fef3c7", bright: 0.90, sepia: 0.08, sat: 1.05, star: 0.00, signGlow: 0.00 }, // 6:30 朝
  { min: 510,  top: "#0ea5e9", mid: "#7dd3fc", bot: "#e0f2fe", bright: 0.98, sepia: 0.00, sat: 1.02, star: 0.00, signGlow: 0.00 }, // 8:30 午前
  { min: 720,  top: "#0284c7", mid: "#38bdf8", bot: "#e0f2fe", bright: 1.02, sepia: 0.00, sat: 1.04, star: 0.00, signGlow: 0.00 }, // 12:00 昼
  { min: 900,  top: "#0ea5e9", mid: "#7dd3fc", bot: "#fef9c3", bright: 0.97, sepia: 0.05, sat: 1.04, star: 0.00, signGlow: 0.00 }, // 15:00 午後
  { min: 990,  top: "#3730a3", mid: "#d97706", bot: "#fde047", bright: 0.86, sepia: 0.20, sat: 1.20, star: 0.00, signGlow: 0.10 }, // 16:30 夕方始まり
  { min: 1065, top: "#312e81", mid: "#9a3412", bot: "#fb923c", bright: 0.72, sepia: 0.34, sat: 1.32, star: 0.18, signGlow: 0.55 }, // 17:45 夕焼け
  { min: 1125, top: "#0b1120", mid: "#2e1065", bot: "#7c2d12", bright: 0.50, sepia: 0.14, sat: 0.90, star: 0.65, signGlow: 0.88 }, // 18:45 黄昏
  { min: 1200, top: "#050914", mid: "#0d1526", bot: "#172554", bright: 0.38, sepia: 0.00, sat: 0.76, star: 0.96, signGlow: 1.00 }, // 20:00 夜
  { min: 1440, top: "#030712", mid: "#0b132b", bot: "#172554", bright: 0.34, sepia: 0.00, sat: 0.72, star: 1.00, signGlow: 1.00 }  // 24:00
];

function computeAtmosphereStyle(gameTimeSeconds, weather) {
  const secInDay = ((gameTimeSeconds % 86400) + 86400) % 86400;
  const minutesOfDay = secInDay / 60;

  let prev = SKY_KEYFRAMES[0];
  let next = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
    if (minutesOfDay >= SKY_KEYFRAMES[i].min && minutesOfDay <= SKY_KEYFRAMES[i + 1].min) {
      prev = SKY_KEYFRAMES[i];
      next = SKY_KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(1, next.min - prev.min);
  const t = (minutesOfDay - prev.min) / span;

  let top = lerpColor(prev.top, next.top, t);
  let mid = lerpColor(prev.mid, next.mid, t);
  let bot = lerpColor(prev.bot, next.bot, t);
  let bright = lerp(prev.bright, next.bright, t);
  let sepia = lerp(prev.sepia, next.sepia, t);
  let sat = lerp(prev.sat, next.sat, t);
  let contrast = 1.0;
  let star = lerp(prev.star, next.star, t);
  let signGlow = lerp(prev.signGlow, next.signGlow, t);

  const isNightTime = bright < 0.65;

  if (weather === "cloudy") {
    top = lerpColor(top, isNightTime ? "#1e293b" : "#64748b", 0.50);
    mid = lerpColor(mid, isNightTime ? "#334155" : "#94a3b8", 0.52);
    bot = lerpColor(bot, isNightTime ? "#475569" : "#cbd5e1", 0.52);
    bright *= 0.88;
    sat *= 0.75;
    star *= 0.12;
  } else if (weather === "rain") {
    top = lerpColor(top, isNightTime ? "#0f172a" : "#334155", 0.68);
    mid = lerpColor(mid, isNightTime ? "#1e293b" : "#475569", 0.68);
    bot = lerpColor(bot, isNightTime ? "#334155" : "#64748b", 0.65);
    bright *= 0.74;
    sat *= 0.65;
    star = 0;
    signGlow = Math.max(signGlow, 0.35);
  } else if (weather === "snow") {
    top = lerpColor(top, isNightTime ? "#1e293b" : "#94a3b8", 0.60);
    mid = lerpColor(mid, isNightTime ? "#334155" : "#cbd5e1", 0.64);
    bot = lerpColor(bot, isNightTime ? "#475569" : "#f1f5f9", 0.70);
    bright = isNightTime ? bright * 1.05 : Math.min(1.08, bright * 0.96 + 0.06);
    sat *= 0.55;
    contrast = 0.95;
    star *= 0.08;
  }

  const stationBright = Math.min(1, bright * 0.52 + 0.48);
  const stationSepia = sepia * 0.45;

  return {
    top,
    mid,
    bot,
    bright,
    sepia,
    sat,
    contrast,
    star,
    signGlow,
    stationBright,
    stationSepia
  };
}


const STATION_SPECIAL_STAMPS = Object.freeze({
  "東京":"丸の内駅舎|赤煉瓦の駅舎から旅立つ|station|city|#963f35",
  "上野":"上野の森|緑と文化に出会う北の玄関|tree|city|#39734e",
  "大宮":"鉄道のまち|列車の歴史が集う街|train|city|#315b78",
  "熊谷":"花と風の駅|旅路に咲く季節の彩り|flower|town|#a94e65",
  "本庄早稲田":"本と知のまち|新しい旅のページを開く|book|town|#6b527f",
  "高崎":"だるまの駅|願いを乗せて走り出す|daruma|town|#a64036",
  "上毛高原":"上州の山並み|山の空気を感じる高原駅|mountain|mountain|#55735b",
  "越後湯沢":"雪国の玄関|白い山々と湯けむりの旅|snow|mountain|#47758c",
  "浦佐":"魚沼の実り|田園に実る豊かな季節|rice|rural|#6c7540",
  "長岡":"夜空の花火|夏の夜空に広がる光|fireworks|town|#57518b",
  "燕三条":"ものづくりの街|磨かれた技と旅の出会い|craft|town|#596c79",
  "新潟":"信濃川と港|水辺から広がる日本海の旅|port|sea|#326d80",
  "小山":"花咲く乗換駅|路線が交わる旅の分岐点|flower|town|#9b586d",
  "宇都宮":"餃子の街|街の味に出会う途中下車|dumpling|town|#9b6537",
  "那須塩原":"那須の森|高原の風と緑に包まれて|tree|mountain|#47704d",
  "新白河":"白河の城下|歴史をたどるみちのくの旅|castle|historic|#87543d",
  "郡山":"星降る街|音楽と光がつなぐ旅|star|city|#55598a",
  "福島":"くだものの里|季節の実りをたずさえて|fruit|town|#a9564e",
  "白石蔵王":"蔵王の峰|山並みを越えて北へ|mountain|mountain|#58765d",
  "仙台":"杜の都|けやき並木に迎えられて|tree|city|#397052",
  "古川":"大崎の田園|広い空と稲穂の風景|rice|rural|#687742",
  "くりこま高原":"高原の稜線|山々を望む静かな駅|mountain|mountain|#55745d",
  "一ノ関":"渓谷を渡る|川の流れが刻む旅の道|bridge|town|#527282",
  "水沢江刺":"星空のまち|北の空に思いを馳せて|star|town|#525b83",
  "北上":"桜色の旅路|春風に揺れる花の道|flower|town|#9b586d",
  "新花巻":"銀河の入口|星と物語に出会う駅|star|town|#5b568c",
  "盛岡":"岩手山を望む街|山並みと街並みが出会う|mountain|city|#4f6f6d",
  "いわて沼宮内":"高原の風|牧草地を渡る風を感じて|tree|mountain|#587653",
  "二戸":"北の城下町|歴史の面影をたどる旅|castle|town|#87543d",
  "八戸":"海風の港町|潮の香りに誘われて|port|sea|#326d80",
  "七戸十和田":"北の実り|大地の恵みを乗せて|rice|rural|#6b7846",
  "新青森":"祭りの灯|北国の夜を彩るあかり|lantern|city|#a34b37",
  "奥津軽いまべつ":"津軽の海峡|海峡を越える旅のしるし|bridge|rural|#477184",
  "木古内":"海峡の駅|海と山に囲まれた道のり|sea|sea|#34748a",
  "新函館北斗":"北斗の旅印|北の大地へ続く線路|train|town|#3e647d",
  "札幌":"北の時計台|レンガの街に旅の時を刻む|station|city|#49677d",
  "函館":"港の赤レンガ|海峡の風と異国情緒|port|sea|#9b5544",
  "横浜":"港町の灯|海と街をつなぐ旅の景色|bridge|sea|#3b7187",
  "京都":"古都の五重塔|千年の街並みを訪ねて|castle|historic|#9b6547",
  "大阪":"水都の城|石垣と水辺に広がる街|castle|city|#62718b",
  "金沢":"鼓門の旅印|伝統の意匠が迎える駅|station|historic|#9b7048",
  "佐久平":"浅間山と高原の風|浅間の山並みを望む高原の駅|mountain|mountain|#55758e",
  "上越妙高":"妙高連峰の旅印|雪をいただく山々を越えて|snow|mountain|#52758c",
  "黒部宇奈月温泉":"黒部峡谷の清流|峡谷を流れる水と山の恵み|mountain|mountain|#477b83",
  "富山":"立山連峰と薬売り|雄大な峰々と富山の伝統|mountain|mountain|#4d7185",
  "新高岡":"高岡の伝統工芸|鋳物と工芸が息づく町|craft|historic|#80634f",
  "小松":"歌舞伎のまち|勧進帳の物語を受け継ぐ|star|historic|#8a624b",
  "加賀温泉":"加賀の湯めぐり|湯けむりに包まれる温泉郷|sea|historic|#a16b50",
  "芦原温泉":"湯のまち芦原|湯けむりと北陸の旅情|sea|historic|#9b6c54",
  "福井":"恐竜王国の旅印|太古のロマンに出会う街|star|town|#55758e",
  "越前たけふ":"越前のものづくり|刃物と伝統が息づく里|craft|town|#66727b",
  "敦賀":"港と赤レンガ倉庫|海と鉄路が出会う港町|port|sea|#47788a",
  "神戸":"港のシンボル|山と海に抱かれた街|port|sea|#47788a",
  "奈良":"古都の森|歴史の小径と若草の風|tree|historic|#71804d",
  "広島":"川辺の街|水辺に灯る街の景色|bridge|city|#54778a",
  "博多":"祭りの玄関|熱気と人情が行き交う街|lantern|city|#a34b37",
  "長野":"善光寺の門前|山の空気と祈りの街|castle|historic|#62745a",
  "新宿":"大都会の交差点|街の灯りと列車が交わる|station|city|#5d647f",
  "渋谷":"スクランブルの街|人波と鉄路が交差する|star|city|#705b88",
  "品川":"海辺の玄関|潮風を背に新たな旅へ|port|sea|#32758a",
  "池袋":"副都心の旅路|北へ西へ旅がつながる|train|city|#526783",
  "秋葉原":"電気街の記憶|ものづくりと文化の交差点|craft|city|#6b7188",
  "浅草橋":"川と橋の町|水辺に続く東京の風景|bridge|city|#4e7b86",
  "御茶ノ水":"聖橋の風景|川を渡る列車を見送って|bridge|city|#647b91",
  "立川":"多摩の玄関|街と緑をつなぐ旅|tree|town|#567b65",
  "吉祥寺":"井の頭の森|水辺と緑に憩う|tree|city|#4d8064",
  "舞浜":"海風と物語の駅|夢の時間へ続く旅|star|sea|#547b9a",
  "鎌倉":"古都の小径|寺社と海辺を訪ねる|castle|historic|#92704f",
  "横須賀":"軍港の風景|港町から海を眺めて|port|sea|#47788a",
  "小田原":"小田原城|城下町から箱根路へ|castle|historic|#976449",
  "熱海":"湯けむりと海|温泉街に潮風が吹く|sea|sea|#347d91",
  "青森":"ねぶたと海風|祭りの灯が北の街を彩る|lantern|city|#a34b37",
  "弘前":"桜咲く城下町|花の季節を訪ねる旅|flower|historic|#a65e78",
  "秋田":"竿燈のまち|夜空を彩る光の稲穂|lantern|city|#a34b37",
  "角館":"みちのくの小京都|武家屋敷と枝垂れ桜|flower|historic|#a65e78",
  "山形":"蔵王と果樹の里|山並みと季節の実り|fruit|mountain|#9a6748",
  "新庄":"雪国の乗換駅|山形の旅をつなぐ|snow|town|#607d91",
  "会津若松":"鶴ヶ城の城下|歴史を刻む会津の旅|castle|historic|#87543d",
  "喜多方":"蔵のまち|蔵並みと喜多方の味を訪ねて|book|historic|#8b674c",
  "日光":"世界遺産の門前|杉並木と社寺を訪ねて|tree|historic|#71804d",
  "軽井沢":"高原の森|木漏れ日の駅前から|tree|mountain|#557a63",
  "松本":"国宝松本城|北アルプスを望む城下町|castle|historic|#8b6049",
  "白馬":"北アルプスの麓|雪山と緑の稜線|mountain|mountain|#55758e",
  "甲府":"甲州の実り|ぶどう畑と山並み|fruit|mountain|#8a6944",
  "赤羽":"北への分岐点|多くの路線が交わる街|train|city|#526783",
  "浦和":"浦和の街角|中山道の歴史をたどる|castle|city|#87664e",
  "さいたま新都心":"未来へつながる街|新しい街並みと鉄路|star|city|#496b85",
  "川口":"鋳物のまち|ものづくりの歴史をたどる|craft|town|#6b6878",
  "千葉":"房総への玄関|海と緑の房総へ|sea|city|#477c8b",
  "銚子":"犬吠埼の潮風|岬に広がる太平洋|sea|sea|#327b91",
  "館山":"房総の海辺|青い海と花の道|flower|sea|#4e8490",
  "木更津":"東京湾の夕景|海に架かる道を眺めて|bridge|sea|#4b7a8c",
  "大船":"鎌倉への玄関|歴史と海辺へ続く旅|train|town|#52738a",
  "藤沢":"湘南の風|海岸へ続く街道|sea|sea|#3d8494",
  "茅ケ崎":"サザンビーチの風|潮風と波音に誘われて|sea|sea|#3b8292",
  "平塚":"湘南の七夕|星飾りが街を彩る|star|town|#71618c",
  "国府津":"海を望む乗換駅|相模湾と線路が出会う|sea|sea|#3d7d91",
  "大月":"富士への玄関|山あいを越える旅|mountain|mountain|#5d7769",
  "小淵沢":"八ヶ岳の高原駅|山の稜線へ向かう旅|mountain|mountain|#55758e",
  "上田":"真田の城下町|千曲川と歴史の街|castle|historic|#87543d",
  "小諸":"懐古園の城下|坂道に残る歴史|castle|historic|#8a674f",
  "新津":"鉄道のまち|車両と線路の記憶|train|town|#526b7c",
  "村上":"鮭のまち|三面川と日本海の恵み|sea|sea|#3a7485",
  "鶴岡":"庄内の文化の街|出羽の文化と自然を訪ねて|flower|historic|#8b7553",
  "酒田":"北前船の港町|港に残る商家の風景|port|sea|#47788a",
  "余目":"庄内平野の駅|田園と風車の風景|rice|rural|#6c7540",
  "新発田":"城下町の面影|堀と櫓に残る歴史|castle|historic|#87543d",
  "東三条":"ものづくりの玄関|金属加工の街を訪ねる|craft|town|#596c79",
  "柏崎":"日本海の夕景|海風と夕日に出会う|sea|sea|#47788a",
  "直江津":"くびき野の港|日本海と鉄路が交わる|port|sea|#47788a",
  "糸魚川":"翡翠の里|海と山の恵みをたどる|mountain|sea|#55758e",
  "飯山":"雪国の寺町|雪景色と寺の鐘を訪ねて|snow|mountain|#55758e",
  "戸狩野沢温泉":"湯けむりと雪の里|温泉街と雪原をめぐる|snow|mountain|#607d91",
  "野辺山":"星空の高原|星に近い高原の駅|star|mountain|#5b6488",
  "清里":"高原の休日|牧草地と森を抜けて|tree|mountain|#557a63"
});


const STATION_PHOTO_SCENES = Object.freeze({
  "東京": { type: "tokyo", title: "丸の内駅舎" },
  "上野": { type: "ueno", title: "上野の森" },
  "大宮": { type: "omiya", title: "鉄道のまち" },
  "高崎": { type: "takasaki", title: "だるまの街" },
  "越後湯沢": { type: "echigo", title: "雪国の山並み" },
  "長岡": { type: "nagaoka", title: "長岡の花火" },
  "新潟": { type: "niigata", title: "萬代橋と信濃川" },
  "仙台": { type: "sendai", title: "杜の都" },
  "盛岡": { type: "morioka", title: "岩手山と北上川" },
  "八戸": { type: "hachinohe", title: "港の風景" },
  "新青森": { type: "aomori", title: "ねぶたの灯" },
  "札幌": { type: "sapporo", title: "札幌時計台" },
  "函館": { type: "hakodate", title: "赤レンガ倉庫" },
  "金沢": { type: "kanazawa", title: "鼓門" },
  "京都": { type: "kyoto", title: "古都の五重塔" },
  "大阪": { type: "osaka", title: "大阪城" },
  "横浜": { type: "yokohama", title: "みなとみらい" },
  "神戸": { type: "kobe", title: "神戸ポートタワー" },
  "奈良": { type: "nara", title: "奈良公園" },
  "広島": { type: "hiroshima", title: "川辺のドーム" },
  "博多": { type: "hakata", title: "博多駅前" },
  "長野": { type: "nagano", title: "善光寺の山門" }
});

function createStationPhotoLandmarkSvg(stationName, isNight, weather) {
  const scene = STATION_PHOTO_SCENES[stationName];
  if (!scene) return { svg: "", title: "" };
  const dark = isNight || weather === "rain";
  const ink = dark ? "#1d3340" : "#344b4b";
  const light = isNight ? "#ffe1a0" : "#f8e5bd";
  const green = dark ? "#294c42" : "#63835c";
  const red = dark ? "#995347" : "#bf6851";
  let svg = "";

  switch (scene.type) {
    case "tokyo":
      svg = '<path d="M24 91 V66 Q24 55 38 55 H198 Q210 55 210 66 V91 Z" fill="' + (dark ? "#743f3a" : "#a94e3e") + '"/>' +
        '<path d="M28 58 Q31 29 57 29 Q83 29 86 58 M144 58 Q147 29 173 29 Q199 29 202 58" fill="' + red + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M35 61 H199 M35 70 H199 M35 80 H199" stroke="#e4b78a" stroke-width="2" opacity=".8"/>' +
        '<path d="M94 91 V69 Q106 53 118 69 V91" fill="' + ink + '"/>' +
        '<g fill="' + light + '"><rect x="43" y="67" width="8" height="12"/><rect x="61" y="67" width="8" height="12"/><rect x="151" y="67" width="8" height="12"/><rect x="169" y="67" width="8" height="12"/></g>';
      break;
    case "ueno":
      svg = '<path d="M14 94 Q78 82 124 93 T226 91 V108 H14 Z" fill="' + (dark ? "#244c4c" : "#7da3a0") + '"/>' +
        '<path d="M48 92 Q43 65 57 44 M57 48 Q34 27 24 39 M57 48 Q79 23 100 34" fill="none" stroke="' + ink + '" stroke-width="5" stroke-linecap="round"/>' +
        '<g fill="' + (weather === "snow" ? "#f8fafc" : "#e9a9b5") + '"><circle cx="25" cy="37" r="7"/><circle cx="43" cy="28" r="8"/><circle cx="65" cy="30" r="8"/><circle cx="84" cy="39" r="8"/><circle cx="101" cy="31" r="7"/></g>' +
        '<path d="M154 95 V61 H194 V95 M149 61 L174 43 L199 61" fill="' + (dark ? "#485d63" : "#c9b99c") + '" stroke="' + ink + '" stroke-width="2"/>';
      break;
    case "omiya":
      svg = '<path d="M28 79 H180 V91 H28 Z" fill="' + ink + '"/>' +
        '<rect x="50" y="52" width="105" height="29" rx="5" fill="' + (dark ? "#293b46" : "#344d5a") + '" stroke="' + light + '" stroke-width="2"/>' +
        '<rect x="63" y="57" width="22" height="11" fill="' + light + '"/><rect x="92" y="57" width="22" height="11" fill="' + light + '"/>' +
        '<circle cx="75" cy="83" r="9" fill="#26343b" stroke="' + light + '" stroke-width="2"/><circle cx="139" cy="83" r="9" fill="#26343b" stroke="' + light + '" stroke-width="2"/>' +
        '<path d="M47 51 H30 L23 60 H47 M115 52 V40 H131 V52 M122 37 Q111 26 121 17 Q135 9 128 0" fill="none" stroke="' + ink + '" stroke-width="4"/>';
      break;
    case "takasaki":
      svg = '<path d="M20 96 Q38 69 62 81 T110 78 T158 81 T222 74 V108 H20 Z" fill="' + green + '"/>' +
        '<path d="M116 43 C87 43 76 62 82 84 Q88 100 116 100 Q144 100 150 84 C156 62 145 43 116 43 Z" fill="' + red + '" stroke="' + ink + '" stroke-width="2.5"/>' +
        '<path d="M92 62 Q105 54 116 62 Q127 54 140 62" fill="none" stroke="#f4d6a0" stroke-width="3"/>' +
        '<circle cx="105" cy="72" r="3" fill="#172b36"/><circle cx="127" cy="72" r="3" fill="#172b36"/><path d="M103 86 Q116 92 129 86" fill="none" stroke="#f4d6a0" stroke-width="2.5"/>';
      break;
    case "echigo":
      svg = '<polygon points="10,94 65,28 103,72 145,19 226,96" fill="' + (dark ? "#344b61" : "#607c91") + '"/>' +
        '<path d="M50 46 L65 28 L79 45 L68 42 L64 49 Z M129 39 L145 19 L161 39 L148 35 L144 43 Z" fill="#f8fafc"/>' +
        '<path d="M30 92 V72 H88 V92 M24 72 L58 53 L94 72" fill="' + (dark ? "#745447" : "#c69d75") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M48 72 V84 M67 72 V84 M36 91 H83 M105 90 Q96 76 108 66 Q117 58 109 48 M122 91 Q113 77 125 67" fill="none" stroke="' + light + '" stroke-width="3"/>';
      break;
    case "nagaoka":
      svg = '<g fill="none" stroke-width="2.4"><circle cx="65" cy="48" r="19" stroke="#f8c56b"/><circle cx="65" cy="48" r="8" stroke="#fff0bd"/><circle cx="164" cy="35" r="24" stroke="#e7a2a8"/><circle cx="164" cy="35" r="11" stroke="#fff0bd"/><path d="M65 18 V7 M65 89 V78 M35 48 H24 M106 48 H95 M44 27 L36 19 M86 69 L94 77 M164 3 V12 M164 58 V68 M132 35 H120 M196 35 H208 M142 13 L134 5 M185 56 L194 65" stroke="#f8d98a"/></g>' +
        '<path d="M14 97 Q52 88 86 96 T156 96 T226 94" stroke="#e0b6a0" stroke-width="2" fill="none"/>';
      break;
    case "niigata":
      svg = '<rect x="14" y="83" width="212" height="25" fill="' + (dark ? "#16495d" : "#5a9cad") + '"/>' +
        '<path d="M26 87 Q40 48 62 87 M62 87 Q83 48 104 87 M104 87 Q125 48 146 87 M146 87 Q167 48 188 87" fill="none" stroke="' + (dark ? "#d5c5a9" : "#efe1c6") + '" stroke-width="6"/>' +
        '<path d="M20 83 H204 M26 88 H198 M34 95 H190 M50 101 H174" stroke="#d8edf0" stroke-width="1.4" opacity=".85"/>';
      break;
    case "sendai":
      svg = '<path d="M14 97 H226" stroke="' + ink + '" stroke-width="4"/>' +
        '<g fill="' + green + '"><circle cx="36" cy="53" r="27"/><circle cx="84" cy="44" r="30"/><circle cx="143" cy="48" r="31"/><circle cx="195" cy="55" r="25"/></g>' +
        '<g stroke="#d2b58b" stroke-width="5"><path d="M36 57 V98 M84 51 V98 M143 56 V98 M195 61 V98"/></g>' +
        '<g fill="' + light + '"><circle cx="30" cy="43" r="2"/><circle cx="77" cy="35" r="2"/><circle cx="137" cy="38" r="2"/></g>';
      break;
    case "morioka":
      svg = '<polygon points="18,95 87,25 146,95" fill="' + (dark ? "#30465b" : "#657f91") + '"/>' +
        '<path d="M72 41 L87 25 L101 42 L90 38 L86 45 L80 39 Z" fill="#f8fafc"/>' +
        '<path d="M14 82 Q66 70 114 82 T226 80 V108 H14 Z" fill="' + (dark ? "#1d5260" : "#6ba1a2") + '"/>' +
        '<path d="M24 79 H203 M38 78 Q57 45 76 78 M76 78 Q96 45 116 78 M116 78 Q136 45 156 78 M156 78 Q176 45 196 78" fill="none" stroke="' + red + '" stroke-width="5"/>';
      break;
    case "hachinohe":
      svg = '<rect x="14" y="67" width="212" height="41" fill="' + (dark ? "#16495d" : "#5b9ba9") + '"/>' +
        '<path d="M33 79 H114 L99 93 H50 Z" fill="' + (dark ? "#293c47" : "#f4eee0") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M66 78 V53 H91 V78 M76 53 V44 H82 V53 M146 91 Q157 72 168 91 M168 91 Q180 70 193 91" fill="none" stroke="' + light + '" stroke-width="2"/>';
      break;
    case "aomori":
      svg = '<path d="M68 28 L164 28 L180 44 V86 L164 101 H68 L52 86 V44 Z" fill="' + (dark ? "#aa4e37" : "#d56c42") + '" stroke="' + ink + '" stroke-width="2.5"/>' +
        '<path d="M82 38 H150 V89 H82 Z" fill="#f6c56f" opacity=".85"/>' +
        '<g fill="' + red + '" stroke="#f8d98a" stroke-width="2"><circle cx="92" cy="53" r="8"/><circle cx="118" cy="48" r="9"/><circle cx="143" cy="58" r="8"/></g>' +
        '<path d="M105 33 V16 M131 33 V14 M82 91 L70 105 M151 91 L165 106" stroke="' + light + '" stroke-width="3"/>';
      break;
    case "sapporo":
      svg = '<path d="M61 99 V53 H179 V99 Z" fill="' + (dark ? "#4d5860" : "#d8c5a5") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M50 55 H190 M71 44 H169 M79 44 V31 H161 V44" fill="none" stroke="' + ink + '" stroke-width="4"/>' +
        '<path d="M108 53 V30 H132 V53" fill="' + red + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<circle cx="120" cy="67" r="10" fill="' + light + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M120 67 L120 60 M120 67 L126 70" stroke="' + ink + '" stroke-width="2"/>';
      break;
    case "hakodate":
      svg = '<rect x="24" y="57" width="70" height="39" fill="' + (dark ? "#804c42" : "#ad6250") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M20 57 L38 43 H81 L98 57 M107 49 L126 35 H179 L198 49" fill="' + red + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<rect x="111" y="49" width="83" height="47" fill="' + (dark ? "#875348" : "#b76b55") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<g fill="' + light + '"><rect x="39" y="68" width="10" height="11"/><rect x="62" y="68" width="10" height="11"/><rect x="130" y="61" width="11" height="12"/><rect x="160" y="61" width="11" height="12"/></g>';
      break;
    case "kanazawa":
      svg = '<path d="M60 99 V61 Q60 52 72 52 H168 Q180 52 180 61 V99" fill="none" stroke="' + red + '" stroke-width="11"/>' +
        '<path d="M60 62 L39 37 L58 24 L81 53 M180 62 L201 37 L182 24 L159 53" fill="' + (dark ? "#76564a" : "#b98658") + '" stroke="' + ink + '" stroke-width="3"/>' +
        '<path d="M72 98 V72 M90 98 V72 M150 98 V72 M168 98 V72 M45 103 H195" stroke="' + light + '" stroke-width="3"/>';
      break;
    case "kyoto":
      svg = '<path d="M116 28 L151 43 L151 51 H81 V43 Z" fill="' + red + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M88 52 H144 V65 H88 Z M94 66 H138 V78 H94 Z M100 79 H132 V96 H100 Z" fill="' + (dark ? "#8a5748" : "#b87d58") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M75 53 L116 37 L157 53 M82 67 L116 55 L150 67 M90 80 L116 70 L142 80" fill="none" stroke="' + ink + '" stroke-width="3"/>' +
        '<path d="M109 28 V17 H123 V28" fill="none" stroke="' + light + '" stroke-width="2"/>';
      break;
    case "osaka":
      svg = '<path d="M28 101 H204 L190 89 H42 Z" fill="' + (dark ? "#475866" : "#a7a99c") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M66 90 V67 H87 V55 H103 V67 H129 V55 H145 V67 H166 V90 Z" fill="' + (dark ? "#e0d2b0" : "#f1e5c9") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M57 67 L95 49 L134 67 M79 55 L116 37 L153 55" fill="' + (dark ? "#32634e" : "#4e8061") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M101 38 V26 H131 V38" fill="' + light + '" stroke="' + ink + '" stroke-width="2"/>';
      break;
    case "yokohama":
      svg = '<circle cx="151" cy="54" r="31" fill="none" stroke="' + (dark ? "#d2b87f" : "#f1eee2") + '" stroke-width="4"/>' +
        '<circle cx="151" cy="54" r="4" fill="' + red + '"/>' +
        '<g stroke="' + (dark ? "#d2b87f" : "#f1eee2") + '" stroke-width="1.5"><path d="M151 23 V85 M120 54 H182 M129 32 L173 76 M173 32 L129 76"/></g>' +
        '<path d="M39 98 V59 H52 V98 M54 98 V43 H72 V98 M76 98 V69 H92 V98" fill="' + (dark ? "#334b59" : "#657d86") + '"/>' +
        '<path d="M14 101 H226" stroke="#4e8a9b" stroke-width="4"/>';
      break;
    case "kobe":
      svg = '<path d="M112 99 V39 L121 27 L130 39 V99 Z" fill="' + red + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M105 47 H137 M109 54 H133 M112 65 H130 M112 82 H130" stroke="' + light + '" stroke-width="3"/>' +
        '<path d="M22 96 H207 M33 96 V76 H58 V96 M165 96 V68 H196 V96" stroke="' + ink + '" stroke-width="3" fill="none"/>' +
        '<path d="M20 102 Q60 94 100 102 T180 102 T226 101" stroke="#5b9ba9" stroke-width="3" fill="none"/>';
      break;
    case "nara":
      svg = '<path d="M45 92 Q31 72 42 55 L56 66 L69 55 L82 67 Q88 90 68 99 Z" fill="' + (dark ? "#9a7552" : "#c69a6a") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M49 62 L45 43 L60 58 M67 59 L78 43 L76 66" fill="none" stroke="' + ink + '" stroke-width="3"/>' +
        '<circle cx="56" cy="76" r="2" fill="' + ink + '"/><circle cx="70" cy="76" r="2" fill="' + ink + '"/>' +
        '<path d="M126 99 V62 H183 V99 M119 62 L154 42 L190 62" fill="' + (dark ? "#76564a" : "#b98761") + '" stroke="' + ink + '" stroke-width="2"/>';
      break;
    case "hiroshima":
      svg = '<path d="M82 98 V70 L96 60 L113 64 L127 53 L143 59 L143 98 Z" fill="' + (dark ? "#60717a" : "#9da9a3") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M95 61 L101 40 L116 35 L131 43 L136 59 M103 39 L111 27 L124 34 L131 45" fill="none" stroke="' + ink + '" stroke-width="3"/>' +
        '<path d="M14 101 Q62 92 110 101 T226 100" stroke="#6ca2a4" stroke-width="3" fill="none"/>';
      break;
    case "hakata":
      svg = '<path d="M25 55 Q116 15 207 55 V99 H25 Z" fill="' + (dark ? "#465d67" : "#d8d5ca") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M39 61 Q116 32 193 61" fill="none" stroke="' + light + '" stroke-width="4"/>' +
        '<g fill="' + (dark ? "#f7d78b" : "#f7f2e6") + '"><rect x="48" y="67" width="15" height="25"/><rect x="78" y="62" width="15" height="30"/><rect x="108" y="60" width="15" height="32"/><rect x="138" y="62" width="15" height="30"/><rect x="168" y="67" width="15" height="25"/></g>' +
        '<path d="M14 99 H226" stroke="' + ink + '" stroke-width="3"/>';
      break;
    case "nagano":
      svg = '<path d="M18 94 L116 35 L214 94" fill="' + (dark ? "#754e43" : "#a56d55") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M32 94 V69 H200 V94 M50 69 V54 H182 V69" fill="' + (dark ? "#8b5b48" : "#bf8d68") + '" stroke="' + ink + '" stroke-width="2"/>' +
        '<path d="M76 94 V72 H156 V94 M99 72 V54 H133 V72 M116 35 V20" fill="none" stroke="' + light + '" stroke-width="3"/>';
      break;
  }
  return { svg, title: scene.title };
}

function escapeSvgText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function fitSvgTextFontSize(value, baseSize, maxWidth, minSize = 5) {
  const chars = Array.from(String(value ?? ""));
  const estimatedWidth = chars.reduce((total, char) => {
    if (/[^\u0000-\u00ff]/.test(char)) return total + baseSize;
    if (/\s/.test(char)) return total + baseSize * 0.32;
    return total + baseSize * 0.58;
  }, 0);
  if (estimatedWidth <= maxWidth || estimatedWidth === 0) return baseSize;
  return Number(Math.max(minSize, baseSize * maxWidth / estimatedWidth).toFixed(2));
}

function createSpecialStationStampSvg(stationName, data) {
  const [title, phrase, type, motif, ink] = data.split("|");
  const gold = "#d6b77b";
  const safeStation = escapeSvgText(stationName + "駅");
  const safeTitle = escapeSvgText(title);
  const safePhrase = escapeSvgText(phrase);
  const icons = {
    station:'<path d="M42 104 V57 H118 V104 L80 38 Z M72 104 V88 Q80 78 88 88 V104" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>',
    tree:'<path d="M80 111 V80 M50 109 V82 M110 109 V82" stroke="' + ink + '" stroke-width="5"/><circle cx="80" cy="61" r="25" fill="' + gold + '" stroke="' + ink + '" stroke-width="2"/><circle cx="50" cy="72" r="18" fill="' + gold + '" stroke="' + ink + '" stroke-width="2"/><circle cx="110" cy="72" r="18" fill="' + gold + '" stroke="' + ink + '" stroke-width="2"/>',
    train:'<rect x="42" y="57" width="76" height="44" rx="9" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><rect x="52" y="66" width="20" height="14" fill="#fffaf0"/><rect x="80" y="66" width="25" height="14" fill="#fffaf0"/><circle cx="60" cy="104" r="7" fill="' + ink + '"/><circle cx="101" cy="104" r="7" fill="' + ink + '"/>',
    flower:'<path d="M80 76 C52 45 46 72 73 83 C45 93 66 112 80 90 C96 112 116 93 87 83 C114 72 108 45 80 76 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2"/><path d="M80 91 V113" stroke="' + ink + '" stroke-width="3"/>',
    book:'<path d="M36 58 Q60 51 80 65 Q100 51 124 58 V107 Q100 99 80 113 Q60 99 36 107 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><path d="M80 65 V113" fill="none" stroke="' + ink + '" stroke-width="2"/>',
    daruma:'<path d="M80 50 C53 50 44 70 49 94 Q55 116 80 116 Q105 116 111 94 C116 70 107 50 80 50 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><circle cx="67" cy="79" r="3" fill="' + ink + '"/><circle cx="93" cy="79" r="3" fill="' + ink + '"/><path d="M67 96 Q80 105 93 96" fill="none" stroke="' + ink + '" stroke-width="2"/>',
    mountain:'<path d="M27 109 L63 53 L82 81 L102 44 L135 109 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><path d="M52 70 L63 53 L74 70 M91 62 L102 44 L113 64" fill="none" stroke="#fffaf0" stroke-width="5"/>',
    snow:'<path d="M28 110 L65 50 L83 78 L105 42 L135 110 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><path d="M54 68 L65 50 L77 69 M94 59 L105 42 L116 61" fill="none" stroke="#fffaf0" stroke-width="5"/>',
    rice:'<path d="M80 113 V54 M80 76 Q56 62 50 51 M80 87 Q104 70 111 57 M80 99 Q58 88 49 78" fill="none" stroke="' + ink + '" stroke-width="2.8"/><path d="M50 51 l-8 -4 M111 57 l8 -5 M49 78 l-8 -4" stroke="' + gold + '" stroke-width="5"/>',
    fireworks:'<circle cx="80" cy="78" r="20" fill="none" stroke="' + gold + '" stroke-width="4"/><circle cx="80" cy="78" r="5" fill="' + gold + '"/><path d="M80 39 V27 M80 117 V105 M41 78 H29 M131 78 H119 M53 51 L44 42 M116 114 L107 105 M107 51 L116 42" stroke="' + ink + '" stroke-width="3"/>',
    craft:'<circle cx="80" cy="80" r="29" fill="' + gold + '" stroke="' + ink + '" stroke-width="3"/><circle cx="80" cy="80" r="10" fill="#fffaf0"/><path d="M80 42 V30 M80 130 V118 M42 80 H30 M130 80 H118 M53 53 L44 44 M116 116 L107 107" stroke="' + ink + '" stroke-width="3"/>',
    port:'<path d="M40 82 H120 L108 102 H53 Z M61 82 V58 H96 V82 M73 58 V48 H84 V58" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><path d="M28 110 Q45 101 62 110 T96 110 T132 110" fill="none" stroke="' + ink + '" stroke-width="2.5"/>',
    dumpling:'<path d="M38 96 Q80 31 122 96 Q114 112 80 112 Q46 112 38 96 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/><path d="M49 88 Q80 74 111 88 M59 76 L64 84 M80 67 V81 M101 76 L96 84" fill="none" stroke="' + ink + '" stroke-width="2"/>',
    castle:'<path d="M40 108 V78 H54 V65 H68 V78 H92 V65 H106 V78 H120 V108 Z M61 78 V54 L80 42 L99 54 V78" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>',
    star:'<path d="M80 43 L90 69 L118 70 L96 87 L104 115 L80 98 L56 115 L64 87 L42 70 L70 69 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>',
    fruit:'<path d="M80 57 C57 39 39 67 50 94 C62 122 98 122 110 94 C121 67 103 39 80 57 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>',
    bridge:'<path d="M28 108 H132 M40 108 V76 M120 108 V76 M40 77 Q80 121 120 77 M40 77 H120" fill="none" stroke="' + ink + '" stroke-width="3"/>',
    lantern:'<path d="M64 48 H96 L104 61 V98 L96 111 H64 L56 98 V61 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>',
    sea:'<path d="M25 84 Q43 74 61 84 T97 84 T133 84 M25 103 Q43 93 61 103 T97 103 T133 103" fill="none" stroke="' + ink + '" stroke-width="2.5"/><path d="M57 77 L80 48 L103 77 Z" fill="' + gold + '" stroke="' + ink + '" stroke-width="2.5"/>'
  };
  const stampHash = hashStationName(stationName);
  const paperId = "specialStampPaper_" + stampHash;
  const paperFill = "url(#" + paperId + ")";
  const frame = stampHash % 2
    ? '<path d="M90 5 L166 48 V132 L90 175 L14 132 V48 Z" fill="' + paperFill + '" stroke="' + ink + '" stroke-width="3"/><path d="M90 11 L160 51 V129 L90 169 L20 129 V51 Z" fill="none" stroke="' + gold + '" stroke-width="1.2"/>'
    : '<circle cx="90" cy="90" r="85" fill="' + paperFill + '" stroke="' + ink + '" stroke-width="3"/><circle cx="90" cy="90" r="78" fill="none" stroke="' + gold + '" stroke-width="1.3" stroke-dasharray="3 2"/>';
  const ornaments = '<circle cx="90" cy="88" r="51" fill="' + ink + '" fill-opacity=".045" stroke="' + gold + '" stroke-width="1.1"/>' +
    '<circle cx="90" cy="88" r="46" fill="none" stroke="' + ink + '" stroke-opacity=".18" stroke-width=".7" stroke-dasharray="1.5 3"/>' +
    '<g fill="none" stroke="' + gold + '" stroke-width=".8" opacity=".82"><path d="M24 52 Q32 44 40 52 M140 52 Q148 44 156 52 M24 124 Q32 132 40 124 M140 124 Q148 132 156 124"/><path d="M45 17 H62 M118 17 H135 M45 163 H62 M118 163 H135"/></g>';
  return '<svg width="180" height="180" viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + safeStation + 'の特別記念スタンプ">' +
    '<defs><linearGradient id="' + paperId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fffdf5"/><stop offset="100%" stop-color="#eee2c9"/></linearGradient><pattern id="specialStampGrain_' + stampHash + '" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 2 H8 M2 0 V8" stroke="' + gold + '" stroke-opacity=".08" stroke-width=".5"/></pattern><filter id="specialStampInk_' + stampHash + '" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.2" flood-color="' + ink + '" flood-opacity=".2"/></filter></defs>' +
    '<rect x="1" y="1" width="178" height="178" rx="15" fill="url(#specialStampGrain_' + stampHash + ')" stroke="' + gold + '" stroke-opacity=".45"/>' +
    frame + ornaments +
    '<text x="90" y="24" text-anchor="middle" font-size="7" font-weight="800" letter-spacing="1.5" fill="' + ink + '">RAILWAY JOURNEY / SPECIAL</text>' +
    '<text x="90" y="40" text-anchor="middle" font-size="' + fitSvgTextFontSize(title, 11, 146, 6) + '" font-weight="800" fill="' + ink + '">' + safeTitle + '</text>' +
    '<g transform="translate(26 25) scale(.8)" filter="url(#specialStampInk_' + stampHash + ')">' + (icons[type] || icons.train) + '</g>' +
    '<path d="M25 133 H155" stroke="' + gold + '" stroke-width="1.1"/>' +
    '<text x="90" y="148" text-anchor="middle" font-size="' + fitSvgTextFontSize(stationName + "駅", 13, 148, 7) + '" font-weight="900" fill="' + ink + '">' + safeStation + '</text>' +
    '<text x="90" y="161" text-anchor="middle" font-size="' + fitSvgTextFontSize(phrase, 8, 148, 5) + '" font-weight="600" fill="' + ink + '">' + safePhrase + '</text>' +
    '<text x="90" y="171" text-anchor="middle" font-size="6.5" letter-spacing="1" fill="' + ink + '">STATION EDITION</text></svg>';
}

function getStationMotif(stationName, sceneryHint = "") {
  const special = STATION_SPECIAL_STAMPS[stationName];
  if (special) return special.split("|")[3];
  const theme = String(sceneryHint || "").toLowerCase().replace(/[ -]+/g, "_");
  if (/sea|ocean|coast|coastal/.test(theme)) return "sea";
  if (/mountain|alpine|hillside/.test(theme)) return "mountain";
  if (/historic/.test(theme)) return "historic";
  if (/rural_suburban/.test(theme)) return "town";
  if (/rural/.test(theme)) return "rural";
  if (/mid_urban|suburban/.test(theme)) return "town";
  if (/(^|_)urban(_|$)/.test(theme)) return "city";
  const name = String(stationName || "");
  if (/港|湾|岬|島|海岸|海辺|浜|磯/.test(name)) return "sea";
  if (/山|岳|峰|峠|高原|森|渓/.test(name)) return "mountain";
  if (/温泉|湯|寺|社|城|宮|古都|観光/.test(name)) return "historic";
  if (/東京|新宿|渋谷|品川|池袋|札幌|仙台|盛岡|青森|新潟|長野|金沢|富山|名古屋|京都|大阪|岡山|広島|博多|小倉|熊本|鹿児島|横浜|川崎|千葉/.test(name)) return "city";
  if (/高崎|宇都宮|水戸|甲府|郡山|福島|静岡|浜松|高松|松山|大宮|八戸|長岡|高岡/.test(name)) return "town";
  return "train";
}

function createStationStampSvg(stationName, sceneryHint = "") {
  const special = STATION_SPECIAL_STAMPS[stationName];
  if (special) return createSpecialStationStampSvg(stationName, special);
  const h = hashStationName(stationName);
  const colors = ["#b65c4c", "#456b87", "#5e8065", "#84648d", "#a47748"];
  const color = colors[h % colors.length];
  const shapeType = h % 4;
  const motif = getStationMotif(stationName, sceneryHint);
  const safeStation = escapeSvgText(stationName + "駅");

  const catchphrases = {
    sea: "潮風と波音の旅情",
    mountain: "緑と清流のふるさと",
    city: "人と鉄道が行き交う街",
    town: "商店街と暮らしが息づく街",
    rural: "田畑と山並みが広がる駅",
    historic: "歴史と文化が息づく駅",
    train: "鉄路がつなぐ思い出の駅"
  };

  let borderSvg = "";
  if (shapeType === 0) {
    borderSvg = '<circle cx="90" cy="90" r="84" fill="#fffaf1" stroke="' + color + '" stroke-width="3.5"/><circle cx="90" cy="90" r="78" fill="none" stroke="' + color + '" stroke-width="1" stroke-dasharray="3 3"/>';
  } else if (shapeType === 1) {
    borderSvg = '<polygon points="90,5 164,47 164,133 90,175 16,133 16,47" fill="#fffaf1" stroke="' + color + '" stroke-width="3.5"/><polygon points="90,12 157,51 157,129 90,168 23,129 23,51" fill="none" stroke="' + color + '" stroke-width="1"/>';
  } else if (shapeType === 2) {
    borderSvg = '<rect x="7" y="7" width="166" height="166" rx="16" fill="#fffaf1" stroke="' + color + '" stroke-width="3.5"/><rect x="14" y="14" width="152" height="152" rx="11" fill="none" stroke="' + color + '" stroke-width="1" stroke-dasharray="4 3"/>';
  } else {
    borderSvg = '<polygon points="48,5 132,5 175,48 175,132 132,175 48,175 5,132 5,48" fill="#fffaf1" stroke="' + color + '" stroke-width="3.5"/><polygon points="51,13 129,13 167,51 167,129 129,167 51,167 13,129 13,51" fill="none" stroke="' + color + '" stroke-width="1"/>';
  }

  let centerArt = "";
  if (motif === "sea") {
    centerArt = '<circle cx="92" cy="48" r="8" fill="none" stroke="' + color + '" stroke-width="2"/><path d="M30 74 Q45 64 60 74 T90 74 T110 74 M34 84 Q49 74 64 84 T94 84 T108 84" fill="none" stroke="' + color + '" stroke-width="2.5"/>';
  } else if (motif === "mountain") {
    centerArt = '<polygon points="32,84 58,46 84,84" fill="#e8e1d2" stroke="' + color + '" stroke-width="2.5"/><polygon points="62,84 86,52 110,84" fill="#d9e3d9" stroke="' + color + '" stroke-width="2.5"/><polyline points="50,58 58,63 66,58" fill="none" stroke="' + color + '" stroke-width="1.8"/>';
  } else if (motif === "city") {
    centerArt = '<rect x="36" y="48" width="16" height="36" fill="#e4e8e6" stroke="' + color + '" stroke-width="2"/><rect x="56" y="38" width="20" height="46" fill="#e4e8e6" stroke="' + color + '" stroke-width="2.2"/><rect x="80" y="54" width="22" height="30" fill="#e4e8e6" stroke="' + color + '" stroke-width="2"/><path d="M42 56h4m-4 8h4m16-18h4m-4 8h4m14 8h4" stroke="' + color + '" stroke-width="2"/><line x1="28" y1="84" x2="112" y2="84" stroke="' + color + '" stroke-width="2"/>';
  } else if (motif === "town") {
    centerArt = '<path d="M28 84 H118 M34 84 V58 H58 V84 M64 84 V48 H92 V84 M98 84 V62 H118 V84 M30 58 L46 46 L62 58 M60 48 L78 36 L96 48" fill="#eadfca" stroke="' + color + '" stroke-width="2.2"/>';
  } else if (motif === "rural") {
    centerArt = '<path d="M24 82 Q46 65 68 82 T112 82 M24 94 H116 M34 77 L42 55 M58 78 L66 51 M84 78 L92 55 M30 103 H112" fill="none" stroke="' + color + '" stroke-width="2.4"/><path d="M28 88h84" stroke="' + color + '" stroke-width="1" stroke-dasharray="3 3"/>';
  } else if (motif === "historic") {
    centerArt = '<path d="M36 46 H104 M42 54 H98 M50 54 V84 M90 54 V84 M32 46 Q70 38 108 46" stroke="' + color + '" stroke-width="2.5" fill="none"/>';
  } else {
    centerArt = '<rect x="40" y="46" width="60" height="28" rx="6" fill="#e4e8e6" stroke="' + color + '" stroke-width="2.3"/><rect x="46" y="52" width="14" height="10" fill="#fffaf1" stroke="' + color + '" stroke-width="1.5"/><rect x="64" y="52" width="14" height="10" fill="#fffaf1" stroke="' + color + '" stroke-width="1.5"/><rect x="82" y="52" width="12" height="10" fill="#fffaf1" stroke="' + color + '" stroke-width="1.5"/><line x1="30" y1="82" x2="110" y2="82" stroke="' + color + '" stroke-width="2.5"/>';
  }

  const safePhrase = escapeSvgText(catchphrases[motif] || catchphrases.train);
  const stampHash = hashStationName(stationName);
  const paperId = "genericStampPaper_" + stampHash;
  borderSvg = borderSvg.replace('fill="#fffaf1"', 'fill="url(#' + paperId + ')"');
  const genericOrnaments = '<circle cx="90" cy="87" r="54" fill="' + color + '" fill-opacity=".035" stroke="' + color + '" stroke-opacity=".35" stroke-width="1.1"/>' +
    '<circle cx="90" cy="87" r="48" fill="none" stroke="' + color + '" stroke-opacity=".22" stroke-width=".8" stroke-dasharray="2 3"/>' +
    '<path d="M24 26 H38 M142 26 H156 M24 154 H38 M142 154 H156" stroke="' + color + '" stroke-width="1.4" stroke-linecap="round" opacity=".65"/>';
  return '<svg width="180" height="180" viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + safeStation + 'の駅スタンプ">' +
    '<defs><linearGradient id="' + paperId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fffef9"/><stop offset="100%" stop-color="#efe5d2"/></linearGradient></defs>' +
    '<rect x="1" y="1" width="178" height="178" rx="15" fill="#f6efdf" stroke="' + color + '" stroke-opacity=".35"/>' +
    borderSvg +
    genericOrnaments +
    '<text x="90" y="30" text-anchor="middle" font-size="7" font-weight="800" letter-spacing="1.6" fill="' + color + '">JAPAN RAILWAY JOURNEY</text>' +
    '<text x="90" y="43" text-anchor="middle" font-size="' + fitSvgTextFontSize(catchphrases[motif] || catchphrases.train, 9, 144, 5) + '" font-weight="700" fill="' + color + '">' + safePhrase + '</text>' +
    '<g transform="translate(20 18)">' + centerArt + '</g>' +
    '<path d="M26 128 H154" stroke="' + color + '" stroke-width="1" opacity=".55"/>' +
    '<text x="90" y="145" text-anchor="middle" font-size="' + fitSvgTextFontSize(stationName + "駅", 14, 148, 7) + '" font-weight="900" fill="' + color + '">' + safeStation + '</text>' +
    '<text x="90" y="160" text-anchor="middle" font-size="7.5" font-weight="700" letter-spacing="1.2" fill="' + color + '">TRAVEL STAMP</text>' +
    '<circle cx="90" cy="169" r="2" fill="' + color + '"/></svg>';
}

function getStationSouvenirCatalog(stationName, sceneryHint = "") {
  const motif = getStationMotif(stationName, sceneryHint);
  const catalogs = {
    sea: [
      { name: `${stationName}港・炙り金目鯛せんべい`, category: "ご当地銘菓", color: "#0284c7" },
      { name: `${stationName}浜の天然塩キャラメル箱`, category: "洋菓子・スイーツ", color: "#0ea5e9" },
      { name: `${stationName}湾産・特選わかめと磯のり詰合せ`, category: "海の特産品", color: "#0f766e" },
      { name: `${stationName}の潮風ガラス細工風鈴`, category: "伝統工芸品", color: "#2563eb" },
      { name: `${stationName}海岸・貝殻モチーフキーホルダー`, category: "観光雑貨", color: "#0369a1" }
    ],
    mountain: [
      { name: `${stationName}高原・濃厚ミルクバウムクーヘン`, category: "ご当地銘菓", color: "#15803d" },
      { name: `${stationName}渓流仕込み・香り豊かな地紅茶缶`, category: "銘茶・飲料", color: "#166534" },
      { name: `${stationName}山麓の特製くるみゆべし`, category: "和菓子", color: "#854d0e" },
      { name: `${stationName}産ヒノキの寄せ木コースター`, category: "木工工芸品", color: "#78350f" },
      { name: `${stationName}高原・山ぶどうジャム瓶詰`, category: "山の特産品", color: "#6d28d9" }
    ],
    city: [
      { name: `${stationName}駅舎デザイン・限定バターサンド`, category: "駅限定スイーツ", color: "#1e3a5f" },
      { name: `${stationName}ターミナル限定・硬券風アクリルキーホルダー`, category: "鉄道グッズ", color: "#334155" },
      { name: `${stationName}老舗銘菓・黄金カステラ`, category: "老舗和洋菓子", color: "#b45309" },
      { name: `${stationName}発・復刻レトロ駅名標マグネット`, category: "鉄道グッズ", color: "#1d4ed8" },
      { name: `${stationName}名店監修・特製レトルトカレー箱`, category: "ご当地グルメ土産", color: "#b91c1c" }
    ],
    town: [
      { name: `${stationName}駅前商店街の焼き菓子セット`, category: "街のお菓子", color: "#9a633c" },
      { name: `${stationName}老舗ベーカリーの限定ラスク`, category: "ご当地パン", color: "#b77945" },
      { name: `${stationName}駅名入りマグカップ`, category: "駅限定グッズ", color: "#52705d" },
      { name: `${stationName}商店街デザインの手ぬぐい`, category: "街の雑貨", color: "#8b5e83" }
    ],
    rural: [
      { name: `${stationName}産こしひかり小袋`, category: "地域の農産品", color: "#8a7a3d" },
      { name: `${stationName}季節の果実ジャム`, category: "農産加工品", color: "#a35b48" },
      { name: `${stationName}里山のはちみつ瓶`, category: "自然の恵み", color: "#b7791f" },
      { name: `${stationName}棚田風景のポストカード`, category: "旅の記念品", color: "#5f8061" }
    ],
    historic: [
      { name: `${stationName}門前名物・薄皮こしあん饅頭`, category: "老舗和菓子", color: "#991b1b" },
      { name: `${stationName}温泉源泉入り・美肌フェイスマスク`, category: "温泉土産", color: "#be185d" },
      { name: `${stationName}伝統・手描き絵付け土鈴`, category: "民芸・工芸品", color: "#b45309" },
      { name: `${stationName}城下町・特選宇治抹茶ラングドシャ`, category: "ご当地銘菓", color: "#15803d" },
      { name: `${stationName}古都の香り・和紙しおりセット`, category: "和雑貨", color: "#6b21a8" }
    ],
    train: [
      { name: `${stationName}名物・車輪もなか詰め合わせ`, category: "鉄道銘菓", color: "#1e3a5f" },
      { name: `${stationName}駅オリジナル・駅名標タオル`, category: "鉄道グッズ", color: "#2563eb" },
      { name: `${stationName}産コシヒカリ使用・醤油おかき袋`, category: "ご当地米菓", color: "#92400e" },
      { name: `${stationName}沿線果実のゼリーアソート`, category: "ご当地スイーツ", color: "#c2410c" },
      { name: `${stationName}駅開業記念・復刻きっぷセット`, category: "鉄道グッズ", color: "#374151" }
    ]
  };
  return catalogs[motif] || catalogs.train;
}

function createDetailedPhotoSvg(stationName, gameTimeSeconds, calendarDate, weather, sceneryHint = "", uid = "0") {
  const motif = getStationMotif(stationName, sceneryHint);
  const hour = Math.floor((gameTimeSeconds % 86400) / 3600);
  const atmo = computeAtmosphereStyle(gameTimeSeconds, weather);

  const isNight = hour >= 19 || hour < 5;
  const photoScene = createStationPhotoLandmarkSvg(stationName, isNight, weather);
  const sceneDetailsSvg = '<path d="M18 28 Q35 17 52 27 T86 26 T120 28" fill="none" stroke="#fffaf0" stroke-opacity=".34" stroke-width="1.5"/>' +
    '<path d="M178 22 Q192 14 207 24" fill="none" stroke="#fffaf0" stroke-opacity=".26" stroke-width="1.2"/>' +
    '<g fill="none" stroke="' + (weather === "snow" ? "#f8fafc" : "#d8d2bd") + '" stroke-opacity=".5" stroke-width="1"><path d="M18 106 l9 -8 l8 8 M197 107 l8 -9 l8 9"/></g>';
  let sunMoonSvg = "";
  if (weather === "sunny") {
    if (isNight) {
      sunMoonSvg = `
        <circle cx="196" cy="30" r="8" fill="#fef9c3"/>
        <circle cx="42" cy="24" r="1.2" fill="#ffffff"/>
        <circle cx="78" cy="18" r="1" fill="#ffffff"/>
        <circle cx="122" cy="28" r="1.3" fill="#ffffff"/>
      `;
    } else if (hour >= 16 && hour < 19) {
      sunMoonSvg = `<circle cx="188" cy="64" r="13" fill="#fde047" opacity="0.95"/>`;
    } else if (hour >= 5 && hour < 7) {
      sunMoonSvg = `<circle cx="192" cy="56" r="12" fill="#fed7aa" opacity="0.95"/>`;
    } else {
      sunMoonSvg = `<circle cx="195" cy="34" r="11" fill="#fef08a" opacity="0.95"/>`;
    }
  }

  let backdropSvg = "";
  if (motif === "sea") {
    const seaColor = isNight ? "#0c4a6e" : weather === "rain" ? "#334155" : "#0284c7";
    backdropSvg = `
      <rect x="14" y="68" width="212" height="36" fill="${seaColor}"/>
      <path d="M24 76 Q44 73 64 76 T104 76 T144 76 T184 76" stroke="#e0f2fe" stroke-width="1.2" fill="none" opacity="0.6"/>
      <polygon points="14,72 54,60 72,72" fill="${isNight ? "#1e293b" : "#334155"}"/>
      <rect x="44" y="42" width="7" height="20" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.8"/>
      <polygon points="43,42 47.5,36 52,42" fill="#dc2626"/>
      ${isNight ? `<polygon points="51,40 125,26 125,52" fill="#fef08a" opacity="0.28"/>` : ""}
    `;
  } else if (motif === "mountain") {
    const mtnFar = isNight ? "#1e293b" : "#64748b";
    const mtnNear = isNight ? "#0f172a" : "#334155";
    backdropSvg = `
      <polygon points="14,96 66,34 124,96" fill="${mtnFar}"/>
      <polygon points="54,48 66,34 79,48 72,46 66,51 60,46" fill="#f8fafc" opacity="0.92"/>
      <polygon points="88,96 154,38 226,96" fill="${mtnNear}"/>
      <polygon points="139,51 154,38 169,51 161,49 154,54 147,49" fill="#f8fafc" opacity="0.88"/>
      <line x1="14" y1="84" x2="226" y2="84" stroke="#991b1b" stroke-width="3"/>
    `;
  } else if (motif === "city") {
    const bColor1 = isNight ? "#1e293b" : "#64748b";
    const bColor2 = isNight ? "#0f172a" : "#475569";
    const winLight = isNight || weather !== "sunny" ? "#fde047" : "#e0f2fe";
    backdropSvg = `
      <rect x="22" y="42" width="24" height="56" fill="${bColor1}"/>
      <rect x="50" y="28" width="28" height="70" fill="${bColor2}"/>
      <rect x="82" y="48" width="22" height="50" fill="${bColor1}"/>
      <rect x="134" y="34" width="30" height="64" fill="${bColor2}"/>
      <rect x="168" y="46" width="26" height="52" fill="${bColor1}"/>
      <rect x="55" y="34" width="4" height="4" fill="${winLight}"/>
      <rect x="64" y="44" width="4" height="4" fill="${winLight}"/>
      <rect x="140" y="40" width="5" height="4" fill="${winLight}"/>
      <rect x="150" y="50" width="5" height="4" fill="${winLight}"/>
    `;
  } else if (motif === "town") {
    const wall = isNight ? "#475569" : "#e7d7bd";
    const wall2 = isNight ? "#334155" : "#cdbda3";
    const windowColor = isNight || weather !== "sunny" ? "#fde68a" : "#dbeafe";
    backdropSvg =
      '<rect x="14" y="76" width="212" height="28" fill="#b7a88f"/>' +
      '<rect x="20" y="51" width="42" height="47" fill="' + wall + '"/><path d="M17 52 L41 38 L65 52 Z" fill="' + wall2 + '"/>' +
      '<rect x="27" y="61" width="10" height="12" fill="' + windowColor + '"/><rect x="44" y="61" width="10" height="12" fill="' + windowColor + '"/>' +
      '<rect x="76" y="39" width="48" height="59" fill="' + wall2 + '"/><path d="M72 40 L100 25 L128 40 Z" fill="' + wall + '"/>' +
      '<rect x="84" y="50" width="11" height="12" fill="' + windowColor + '"/><rect x="104" y="50" width="11" height="12" fill="' + windowColor + '"/>' +
      '<rect x="142" y="58" width="36" height="40" fill="' + wall + '"/><path d="M138 59 L160 46 L182 59 Z" fill="' + wall2 + '"/>' +
      '<rect x="150" y="68" width="8" height="10" fill="' + windowColor + '"/><rect x="164" y="68" width="8" height="10" fill="' + windowColor + '"/>';
  } else if (motif === "rural") {
    const field = weather === "snow" ? "#dbe4e6" : isNight ? "#36543e" : "#78965b";
    const farField = weather === "snow" ? "#e8eeee" : isNight ? "#263f35" : "#9bb47a";
    backdropSvg =
      '<path d="M14 78 Q55 48 93 75 T170 68 T226 78 V104 H14 Z" fill="' + farField + '"/>' +
      '<rect x="14" y="78" width="212" height="26" fill="' + field + '"/>' +
      '<path d="M18 86 Q62 78 108 88 T222 86 M18 95 Q62 87 108 97 T222 95" stroke="' + (weather === "snow" ? "#f8fafc" : "#c5d39a") + '" stroke-width="1.8" fill="none"/>' +
      '<path d="M150 78 V57 H179 V78 M146 57 L164 45 L183 57" stroke="' + (isNight ? "#263238" : "#7b6347") + '" stroke-width="2" fill="' + (isNight ? "#334155" : "#d7c5a8") + '"/>';
  } else if (motif === "historic") {
    backdropSvg = `
      <polygon points="14,96 90,54 176,96" fill="${weather === "snow" ? "#e2e8f0" : isNight ? "#1e293b" : "#4d7c0f"}"/>
      <path d="M138 56 H184 M142 62 H180 M148 62 V88 M174 62 V88" stroke="#b91c1c" stroke-width="3.5" fill="none"/>
      <path d="M135 56 Q161 50 187 56" stroke="#991b1b" stroke-width="3.5" fill="none"/>
    `;
  } else {
    backdropSvg = `
      <polygon points="14,92 84,56 158,92" fill="${weather === "snow" ? "#cbd5e1" : isNight ? "#1e293b" : "#65a30d"}"/>
      <polygon points="112,92 178,60 226,92" fill="${weather === "snow" ? "#e2e8f0" : isNight ? "#0f172a" : "#4d7c0f"}"/>
      <line x1="168" y1="42" x2="168" y2="94" stroke="#475569" stroke-width="2.5"/>
    `;
  }

  let weatherOverlaySvg = "";
  if (weather === "rain") {
    weatherOverlaySvg = `
      <g stroke="#e0f2fe" stroke-width="1" opacity="0.7">
        <line x1="36" y1="20" x2="30" y2="34"/>
        <line x1="76" y1="28" x2="70" y2="42"/>
        <line x1="118" y1="18" x2="112" y2="32"/>
        <line x1="160" y1="30" x2="154" y2="44"/>
        <line x1="202" y1="22" x2="196" y2="36"/>
        <line x1="54" y1="54" x2="48" y2="68"/>
        <line x1="142" y1="58" x2="136" y2="72"/>
      </g>
    `;
  } else if (weather === "snow") {
    weatherOverlaySvg = `
      <g fill="#ffffff" opacity="0.92">
        <circle cx="34" cy="26" r="2"/>
        <circle cx="68" cy="44" r="1.8"/>
        <circle cx="104" cy="24" r="2.2"/>
        <circle cx="138" cy="52" r="1.8"/>
        <circle cx="174" cy="30" r="2.2"/>
        <circle cx="206" cy="48" r="1.8"/>
        <circle cx="92" cy="70" r="2"/>
        <circle cx="156" cy="74" r="2"/>
      </g>
    `;
  }

  const hh = String(hour).padStart(2, "0");
  const mm = String(Math.floor((gameTimeSeconds % 3600) / 60)).padStart(2, "0");
  const svgStation = escapeSvgText(stationName);
  const gradId = 'photoSkyGrad_' + uid;
  const shadeId = 'photoShade_' + uid;
  const weatherLabel = WEATHER_LABELS[weather] || "晴れ";
  const groundColor = weather === "snow" ? "#e8edf0" : isNight ? "#20352d" : "#8a9b69";
  const dateText = calendarDate.month + "/" + calendarDate.day;
  const timeText = String(hour).padStart(2, "0") + ":" + String(Math.floor((gameTimeSeconds % 3600) / 60)).padStart(2, "0");

  return {
    svg: '<svg width="320" height="244" viewBox="0 0 320 244" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + svgStation + '駅前の旅の記念写真">' +
      '<defs>' +
        '<linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + atmo.top + '"/><stop offset="56%" stop-color="' + atmo.mid + '"/><stop offset="100%" stop-color="' + atmo.bot + '"/></linearGradient>' +
        '<linearGradient id="' + shadeId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10212b" stop-opacity="0"/><stop offset="100%" stop-color="#10212b" stop-opacity=".28"/></linearGradient>' +
      '</defs>' +
      '<rect x="4" y="4" width="312" height="236" rx="11" fill="#fffdf8" stroke="#bcae96" stroke-width="1.5"/>' +
      '<rect x="10" y="10" width="300" height="180" rx="8" fill="#e9e3d8"/>' +
      '<g transform="translate(-3.04 -0.32) scale(1.36)">' +
        '<rect x="14" y="12" width="212" height="100" fill="url(#' + gradId + ')"/>' +
        sunMoonSvg +
        backdropSvg +
        '<rect x="14" y="92" width="212" height="20" fill="' + groundColor + '"/>' +
        sceneDetailsSvg +
        photoScene.svg +
        '<line x1="14" y1="95" x2="226" y2="95" stroke="#facc15" stroke-width="1.5" stroke-dasharray="4 3"/>' +
        '<polygon points="18,76 48,64 78,76" fill="' + (weather === "snow" ? "#e2e8f0" : "#1e3a5f") + '"/>' +
        '<rect x="22" y="76" width="52" height="22" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>' +
        '<rect x="30" y="79" width="36" height="9" rx="1" fill="#1e3a5f"/>' +
        '<text x="48" y="85.5" text-anchor="middle" font-size="' + fitSvgTextFontSize(stationName, 6.2, 32, 4) + '" font-weight="bold" fill="#ffffff">' + svgStation + '</text>' +
        '<line x1="198" y1="74" x2="198" y2="98" stroke="#334155" stroke-width="2"/>' +
        '<circle cx="198" cy="73" r="3.5" fill="' + (isNight ? "#fef08a" : "#e2e8f0") + '"/>' +
        weatherOverlaySvg +
      '</g>' +
      '<rect x="16" y="152" width="288" height="32" fill="' + groundColor + '"/>' +
      '<path d="M16 160 Q48 154 80 160 T144 160 T208 160 T272 160 T304 160" fill="none" stroke="' + (weather === "snow" ? "#f8fafc" : "#c5d39a") + '" stroke-width="2.2" opacity=".72"/>' +
      '<path d="M16 176 H304" fill="none" stroke="' + (weather === "snow" ? "#ffffff" : "#d8d1b8") + '" stroke-width="1.4" stroke-dasharray="7 5" opacity=".72"/>' +
      '<rect x="16" y="16" width="288" height="168" rx="5" fill="url(#' + shadeId + ')" opacity=".42"/>' +
      '<rect x="16" y="16" width="288" height="168" rx="5" fill="none" stroke="#fffdf8" stroke-width="2"/>' +
      '<rect x="25" y="24" width="94" height="19" rx="9.5" fill="#fffaf0" fill-opacity=".92"/>' +
      '<text x="72" y="36.5" text-anchor="middle" font-size="8" font-weight="900" letter-spacing="1.2" fill="#4a4238">' + (photoScene.title ? escapeSvgText(photoScene.title) : "JOURNEY SNAP") + '</text>' +
      '<rect x="245" y="24" width="49" height="19" rx="9.5" fill="#fffaf0" fill-opacity=".92"/>' +
      '<text x="269.5" y="36.5" text-anchor="middle" font-size="8" font-weight="800" fill="#4a4238">' + escapeSvgText(weatherLabel) + '</text>' +
      '<path d="M23 174 L31 174 L31 182 M297 174 L289 174 L289 182" fill="none" stroke="#fffdf8" stroke-width="2.2" opacity=".9"/>' +
      '<rect x="16" y="194" width="288" height="38" rx="4" fill="#f5eedf" stroke="#d8cbb4" stroke-width="1"/>' +
      '<path d="M25 202 H295" stroke="#c7b89f" stroke-width=".7"/>' +
      '<text x="27" y="209" font-size="6.8" font-weight="800" letter-spacing="1.2" fill="#8b7658">STATION MEMORY  /  ' + String(uid).replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase() + '</text>' +
      '<text x="27" y="225" font-size="' + fitSvgTextFontSize(stationName, 13.5, 168, 7) + '" font-weight="900" fill="#3f4d43">' + svgStation + '</text>' +
      '<text x="292" y="216" text-anchor="end" font-size="8" font-weight="800" fill="#766b59">' + dateText + '  ' + timeText + '</text>' +
      '<text x="292" y="226" text-anchor="end" font-size="7" font-weight="600" fill="#8c806e">RAILWAY POSTCARD</text>' +
      '<circle cx="293" cy="205" r="2" fill="' + (weather === "snow" ? "#7c9ca9" : weather === "rain" ? "#527d91" : "#b68d4d") + '"/>' +
    '</svg>',
    weatherLabel,
    sceneTitle: photoScene.title || ""
  };
}

function createActionVisualSvg(actionType, itemColor = "#1e3a5f") {
  if (actionType === "hotel") {
    return `
      <svg width="144" height="78" viewBox="0 0 144 78" xmlns="http://www.w3.org/2000/svg">
        <rect x="12" y="10" width="120" height="58" rx="5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/>
        <rect x="20" y="16" width="46" height="32" rx="2" fill="#0ea5e9"/>
        <circle cx="52" cy="26" r="6" fill="#fef08a"/>
        <polygon points="20,48 34,36 48,48" fill="#334155"/>
        <polygon points="38,48 52,38 66,48" fill="#1e293b"/>
        <line x1="43" y1="16" x2="43" y2="48" stroke="#e2e8f0" stroke-width="1.2"/>
        <rect x="74" y="34" width="50" height="24" rx="3" fill="#f8fafc"/>
        <rect x="76" y="28" width="16" height="8" rx="2" fill="#e2e8f0"/>
        <rect x="92" y="34" width="32" height="24" rx="2" fill="#3b82f6"/>
        <rect x="74" y="54" width="50" height="6" fill="#92400e"/>
      </svg>
    `;
  }
  if (actionType === "eat_meal") {
    return `
      <svg width="136" height="74" viewBox="0 0 136 74" xmlns="http://www.w3.org/2000/svg">
        <rect x="10" y="10" width="116" height="54" rx="4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
        <circle cx="42" cy="42" r="15" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
        <circle cx="42" cy="42" r="10" fill="#f1f5f9"/>
        <circle cx="80" cy="44" r="12" fill="#1e3a5f"/>
        <circle cx="80" cy="44" r="8" fill="#d97706"/>
        <rect x="56" y="18" width="48" height="14" rx="3" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
        <rect x="62" y="21" width="16" height="8" rx="1.5" fill="#b45309"/>
        <rect x="82" y="21" width="16" height="8" rx="1.5" fill="#15803d"/>
      </svg>
    `;
  }
  if (actionType === "eat_ekiben") {
    return `
      <svg width="128" height="72" viewBox="0 0 128 72" xmlns="http://www.w3.org/2000/svg">
        <rect x="16" y="12" width="96" height="48" rx="4" fill="#fffbeb" stroke="#b45309" stroke-width="2"/>
        <line x1="64" y1="12" x2="64" y2="60" stroke="#b45309" stroke-width="1.5"/>
        <line x1="64" y1="36" x2="112" y2="36" stroke="#b45309" stroke-width="1.5"/>
        <circle cx="40" cy="36" r="13" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>
        <circle cx="40" cy="36" r="3" fill="#dc2626"/>
        <rect x="72" y="19" width="32" height="11" rx="2" fill="#d97706"/>
        <rect x="72" y="42" width="14" height="11" rx="2" fill="#15803d"/>
        <rect x="90" y="42" width="14" height="11" rx="2" fill="#ea580c"/>
      </svg>
    `;
  }
  if (actionType === "rest") {
    return `
      <svg width="120" height="72" viewBox="0 0 120 72" xmlns="http://www.w3.org/2000/svg">
        <path d="M44 16 Q41 11 44 6 M56 16 Q53 11 56 6 M68 16 Q65 11 68 6" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
        <path d="M34 24 H78 V40 A18 18 0 0 1 60 58 H52 A18 18 0 0 1 34 40 Z" fill="#ffffff" stroke="#1e3a5f" stroke-width="2.2"/>
        <path d="M78 29 H86 A7 7 0 0 1 86 43 H78" fill="none" stroke="#1e3a5f" stroke-width="2.2"/>
        <line x1="26" y1="62" x2="86" y2="62" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/>
      </svg>
    `;
  }
  return `
    <svg width="120" height="72" viewBox="0 0 120 72" xmlns="http://www.w3.org/2000/svg">
      <rect x="26" y="22" width="68" height="40" rx="4" fill="#f8fafc" stroke="${itemColor}" stroke-width="2.2"/>
      <line x1="60" y1="22" x2="60" y2="62" stroke="${itemColor}" stroke-width="3"/>
      <line x1="26" y1="42" x2="94" y2="42" stroke="${itemColor}" stroke-width="3"/>
      <path d="M60 22 C48 11, 42 18, 60 22 C78 11, 72 18, 60 22" fill="none" stroke="${itemColor}" stroke-width="2.2"/>
    </svg>
  `;
}

// チェックアウト候補を生成
function buildHotelCheckoutOptions(currentSec) {
  const secInDay = ((currentSec % 86400) + 86400) % 86400;
  const currentHour = secInDay / 3600;
  const dayStartSec = Math.floor(currentSec / 86400) * 86400;

  let candidates = [];
  if (currentHour < 4.5) {
    // 深夜0:00〜4:30 → 今朝の5:00〜10:00まで宿泊
    candidates = [
      { targetSec: dayStartSec + 5 * 3600, label: "今朝 05:00 まで", tag: "早朝チェックアウト" },
      { targetSec: dayStartSec + 6 * 3600, label: "今朝 06:00 まで", tag: "始発・朝プラン" },
      { targetSec: dayStartSec + 7 * 3600, label: "今朝 07:00 まで", tag: "標準ステイ" },
      { targetSec: dayStartSec + 8 * 3600, label: "今朝 08:00 まで", tag: "ゆったり睡眠" },
      { targetSec: dayStartSec + 9 * 3600, label: "今朝 09:00 まで", tag: "しっかり休養" },
      { targetSec: dayStartSec + 10 * 3600, label: "今朝 10:00 まで", tag: "レイトチェックアウト" }
    ];
  } else if (currentHour < 15.0) {
    // 朝4:30〜15:00 → デイユース仮眠（+3h / +5h）＋ 翌朝6:00〜9:00宿泊
    const plus3 = Math.ceil((currentSec + 3 * 3600) / 1800) * 1800;
    const plus5 = Math.ceil((currentSec + 5 * 3600) / 1800) * 1800;
    const fmtHM = (s) => {
      const h = String(Math.floor(((s % 86400) + 86400) % 86400 / 3600)).padStart(2, "0");
      const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
      return `${h}:${m}`;
    };
    const nextDayStart = dayStartSec + 86400;
    candidates = [
      { targetSec: plus3, label: `本日 ${fmtHM(plus3)} まで`, tag: "デイユース仮眠" },
      { targetSec: plus5, label: `本日 ${fmtHM(plus5)} まで`, tag: "デイユース休息" },
      { targetSec: nextDayStart + 6 * 3600, label: "翌朝 06:00 まで", tag: "一泊・早朝出発" },
      { targetSec: nextDayStart + 7 * 3600, label: "翌朝 07:00 まで", tag: "一泊・標準" },
      { targetSec: nextDayStart + 8 * 3600, label: "翌朝 08:00 まで", tag: "一泊・ゆったり" },
      { targetSec: nextDayStart + 9 * 3600, label: "翌朝 09:00 まで", tag: "一泊・朝寝坊" }
    ];
  } else {
    // 15:00〜24:00 → 翌朝 05:00〜10:00まで一泊
    const nextDayStart = dayStartSec + 86400;
    candidates = [
      { targetSec: nextDayStart + 5 * 3600, label: "翌朝 05:00 まで", tag: "早朝出発プラン" },
      { targetSec: nextDayStart + 6 * 3600, label: "翌朝 06:00 まで", tag: "早朝ステイ" },
      { targetSec: nextDayStart + 7 * 3600, label: "翌朝 07:00 まで", tag: "標準ステイ" },
      { targetSec: nextDayStart + 8 * 3600, label: "翌朝 08:00 まで", tag: "ゆったり睡眠" },
      { targetSec: nextDayStart + 9 * 3600, label: "翌朝 09:00 まで", tag: "しっかり休養" },
      { targetSec: nextDayStart + 10 * 3600, label: "翌朝 10:00 まで", tag: "レイトチェックアウト" }
    ];
  }

  return candidates
    .filter((c) => c.targetSec > currentSec + 1800)
    .map((c) => {
      const stayHours = (c.targetSec - currentSec) / 3600;
      const sleepHours = Math.min(stayHours, 9.5);
      const energyGain = Math.min(100, Math.round(sleepHours * 13));
      const healthGain = Math.min(65, Math.round(sleepHours * 6.5));
      const fatigueDrop = Math.min(100, Math.round(sleepHours * 14));
      const satisfactionGain = sleepHours >= 6.5 ? 8 : sleepHours >= 4.5 ? 5 : 3;
      const hInt = Math.floor(stayHours);
      const mInt = Math.round((stayHours - hInt) * 60);
      const durationText = mInt > 0 ? `約${hInt}時間${mInt}分` : `約${hInt}時間`;
      return {
        ...c,
        stayHours,
        durationText,
        energyGain,
        healthGain,
        fatigueDrop,
        satisfactionGain
      };
    });
}

async function init() {
  const response = await fetch("data/timetable.json");
  const stationData = await response.json();
  let stationCoordinateData = { lines: {} };
  try {
    const coordinateResponse = await fetch("data/station-coordinates.json");
    if (coordinateResponse.ok) stationCoordinateData = await coordinateResponse.json();
  } catch (error) {
    console.warn("駅位置データを読み込めませんでした。地図機能のみ利用できません。", error);
  }
  registerStationInfo(stationData.lines.flatMap((line) => line.stations || []));
  const sim = new TrainSimulator(stationData);
  const scenery = new Scenery();
  const ui = new UI();
  const sound = new SoundEffects();
  const initialGameTimeSeconds = getInitialGameTimeSeconds(stationData.startTime);
  let gameTimeSeconds = initialGameTimeSeconds;
  const startServiceDay = Math.floor(gameTimeSeconds / 86400);
  let lastResetServiceDay = startServiceDay;
  let lastConditionTime = gameTimeSeconds;

  // 裏日付（ゲーム開始時にランダムで月日を決定）と時間帯別天気スケジュール
  let startCalendarDate = createRandomStartDate();
  let currentCalendarDate = getCalendarDate(startCalendarDate, 0);
  sim.setServiceDate(currentCalendarDate.yearOffset, currentCalendarDate.dayOfYear, true);
  let dailyWeatherSchedule = createDailyWeatherSchedule(
    currentCalendarDate.month,
    isSnowyRegion(sim.currentStation, "")
  );
  let currentWeather = getWeatherAtTime(dailyWeatherSchedule, gameTimeSeconds);

  const journey = {
    energy: 100,
    health: 100,
    satiety: 80,
    fatigue: 0,
    fulfillment: 0,
    distanceKm: 0,
    visitedStations: new Set([sim.initialStation]),
    discoveries: new Set(),
    achievements: new Map()
  };
  let lastRideProfile = sim.getVehicleConditionProfile();
  let timeScale = 10;
  let lastRenderedStateKey = "";
  let selectedLineId = null;
  let selectedDirId = null;

  // HTML要素の自動補完（index.html未更新でも動作保証）
  const statusBarEl = document.querySelector(".status-bar");
  let statusWeatherEl = document.getElementById("current-weather-badge");
  if (statusBarEl && !statusWeatherEl) {
    statusWeatherEl = document.createElement("span");
    statusWeatherEl.id = "current-weather-badge";
    statusWeatherEl.className = "weather-badge";
    const stationBadgeEl = document.getElementById("current-station-badge");
    if (stationBadgeEl && stationBadgeEl.nextSibling) {
      statusBarEl.insertBefore(statusWeatherEl, stationBadgeEl.nextSibling);
    } else {
      statusBarEl.appendChild(statusWeatherEl);
    }
  }

  const journeyPanelEl = document.querySelector(".journey-panel");
  if (journeyPanelEl && !document.getElementById("condition-health")) {
    const healthDiv = document.createElement("div");
    healthDiv.className = "journey-metric";
    healthDiv.innerHTML = `
      <label for="condition-health">健康度</label>
      <progress id="condition-health" max="100" value="100"></progress>
      <output id="condition-health-value" for="condition-health">100</output>
    `;
    const firstMetric = journeyPanelEl.querySelector(".journey-metric");
    if (firstMetric && firstMetric.nextSibling) {
      journeyPanelEl.insertBefore(healthDiv, firstMetric.nextSibling);
    } else {
      journeyPanelEl.appendChild(healthDiv);
    }
  }

  const outsideGridEl = document.querySelector(".outside-actions-grid");
  if (outsideGridEl && !outsideGridEl.querySelector('[data-outside-action="hotel"]')) {
    const hotelBtn = document.createElement("button");
    hotelBtn.type = "button";
    hotelBtn.className = "outside-action-btn";
    hotelBtn.dataset.outsideAction = "hotel";
    hotelBtn.innerHTML = `
      <span class="action-title">ホテルに泊まる</span>
      <span class="action-meta">時刻選択 / 元気・健康度を大幅回復</span>
    `;
    outsideGridEl.appendChild(hotelBtn);
  }

  // 車窓（.scenery）と空・天気レイヤーのセットアップ
  const sceneryEl = document.getElementById("scenery") || document.querySelector(".scenery");
  const skyEl = sceneryEl?.querySelector(".sky") || document.querySelector(".sky");
  let weatherLayerEl = document.getElementById("weather-layer");
  if (sceneryEl && !weatherLayerEl) {
    weatherLayerEl = document.createElement("div");
    weatherLayerEl.id = "weather-layer";
    weatherLayerEl.className = "weather-layer";
    const platformEl = document.getElementById("station-platform") || sceneryEl.querySelector(".station-platform");
    if (platformEl) {
      sceneryEl.insertBefore(weatherLayerEl, platformEl);
    } else {
      sceneryEl.appendChild(weatherLayerEl);
    }
  }

  // 右上時計＆天気HUD
  let floatingClockHud = document.getElementById("floating-clock-hud");
  if (!floatingClockHud) {
    floatingClockHud = document.createElement("div");
    floatingClockHud.id = "floating-clock-hud";
    floatingClockHud.className = "floating-clock-hud";
    floatingClockHud.innerHTML = `
      <div class="hud-clock-main">
        <span class="hud-station" id="hud-station-name">${sim.currentStation}駅</span>
        <span class="hud-weather" id="hud-weather-text">☀ 晴れ</span>
        <span class="hud-time" id="hud-clock-time">${formatSecondsToTime(gameTimeSeconds)}</span>
      </div>
    `;
    document.body.appendChild(floatingClockHud);
  } else if (!document.getElementById("hud-weather-text")) {
    const wSpan = document.createElement("span");
    wSpan.id = "hud-weather-text";
    wSpan.className = "hud-weather";
    const tEl = document.getElementById("hud-clock-time");
    if (tEl) floatingClockHud.insertBefore(wSpan, tEl);
    else floatingClockHud.appendChild(wSpan);
  }
  let hudSpeedControls = floatingClockHud.querySelector(".floating-clock-speed-controls");
  if (!hudSpeedControls) {
    hudSpeedControls = document.createElement("div");
    hudSpeedControls.className = "time-controls floating-clock-speed-controls";
    hudSpeedControls.innerHTML = `
      <button type="button" data-scale="0" aria-label="時間を一時停止">一時停止</button>
      <button type="button" data-scale="1">1倍速</button>
      <button type="button" data-scale="10" class="active" aria-pressed="true">10倍速</button>
      <button type="button" data-scale="60">60倍速</button>
      <label class="time-scale-slider">
        <span>倍率 <output>10倍</output></span>
        <input type="range" min="0" max="1000" step="1" value="474" aria-label="時間の進行倍率（0.25倍から600倍）">
        <span class="time-scale-range-labels"><span>0.25倍</span><span>600倍</span></span>
      </label>
      <button type="button" class="hud-skip-next" data-skip-next data-sound="ui" title="停車中は次の発車、走行中は次の到着まで進めます">次の発着までスキップ</button>
    `;
    floatingClockHud.appendChild(hudSpeedControls);
  }
  const hudStationEl = document.getElementById("hud-station-name");
  const hudWeatherEl = document.getElementById("hud-weather-text");
  const hudTimeEl = document.getElementById("hud-clock-time");

  const journeyMapToggle = document.getElementById("btn-toggle-journey-map");
  const journeyMapContent = document.getElementById("journey-map-content");
  const journeyMapView = document.getElementById("journey-map-view");
  const journeyMapRouteLabel = document.getElementById("journey-map-route");
  const journeyMapPositionLabel = document.getElementById("journey-map-position");
  let journeyMapOpen = false;
  let journeyMapZoom = 1;
  let journeyMapPanX = 0;
  let journeyMapPanY = 0;
  let journeyMapPivot = { x: 450, y: 190 };
  let lastJourneyMapKey = "";
  let prefectureBoundaryData = null;
  let prefectureBoundaryPromise = null;

  function loadPrefectureBoundaries() {
    if (prefectureBoundaryData || prefectureBoundaryPromise) return;
    prefectureBoundaryPromise = fetch("./data/prefecture-boundaries.json")
      .then((response) => {
        if (!response.ok) throw new Error("都道府県境界データの読み込みに失敗しました。");
        return response.json();
      })
      .then((data) => {
        prefectureBoundaryData = data;
        lastJourneyMapKey = "";
        if (journeyMapOpen) updateJourneyMap(true);
      })
      .catch((error) => {
        console.warn("都道府県境界データを読み込めませんでした。", error);
        prefectureBoundaryPromise = null;
      });
  }

  function normalizeMapStationName(name) {
    return String(name || "").normalize("NFKC")
      .replace(/[ケヶ]/g, "ヶ")
      .replace(/[ 　・‐‑‒–—-]/g, "")
      .replace(/駅$/g, "")
      .toLowerCase();
  }

  function findStationCoordinate(stationName, lineId) {
    const lineData = stationCoordinateData?.lines?.[lineId];
    const target = normalizeMapStationName(stationName);
    if (!lineData?.stations || !target) return null;
    const station = lineData.stations.find((item) => normalizeMapStationName(item.name) === target);
    return station && Number.isFinite(station.lat) && Number.isFinite(station.lng) ? station : null;
  }

  function updateJourneyMap(force = false) {
    if (!journeyMapOpen || !journeyMapView) return;
    loadPrefectureBoundaries();

    let routeName = "";
    let routePoints = [];
    let currentPosition = null;
    let currentPointIndex = -1;
    let nextPointIndex = -1;
    let positionText = "";

    if (sim.activeTrain && sim.mode !== "station") {
      const rawStops = sim.activeTrain.stops || [];
      const fallbackLineId = sim.activeLine?.id || selectedLineId;
      routeName = sim.activeLine?.name || stationCoordinateData?.lines?.[fallbackLineId]?.name || "乗車中の路線";
      const currentStop = rawStops[sim.stopIndex];
      const nextStopIndex = typeof sim.getNextStopIndex === "function"
        ? sim.getNextStopIndex(sim.activeTrain, sim.stopIndex)
        : sim.stopIndex + 1;
      const nextStop = nextStopIndex >= 0 ? rawStops[nextStopIndex] : null;

      // 停車駅だけでなく、各停車駅間にある通過駅も時系列順に路線図へ追加する。
      rawStops.forEach((stop, index) => {
        const lineId = stop.lineId || fallbackLineId;
        const coordinate = findStationCoordinate(stop.name, lineId);
        if (coordinate) {
          routePoints.push({
            name: stop.name, lat: coordinate.lat, lng: coordinate.lng,
            rawIndex: index, kind: "stop",
            segmentFromIndex: index > 0 ? index - 1 : null,
            segmentProgress: index > 0 ? 1 : 0
          });
        }

        const followingStop = rawStops[index + 1];
        if (!followingStop || typeof sim.computePassStationsBetween !== "function") return;
        const passingStations = sim.computePassStationsBetween(stop, followingStop);
        passingStations.forEach((passingStation) => {
          const passingLineId = passingStation.lineId || lineId;
          const passingCoordinate = findStationCoordinate(passingStation.name, passingLineId);
          if (!passingCoordinate) return;
          const segmentProgress = Math.max(0, Math.min(1, Number(passingStation.progress) || 0));
          routePoints.push({
            name: passingStation.name,
            lat: passingCoordinate.lat,
            lng: passingCoordinate.lng,
            rawIndex: index + segmentProgress,
            kind: "pass",
            lineId: passingLineId,
            segmentFromIndex: index,
            segmentProgress
          });
        });
      });

      const currentLineId = currentStop?.lineId || fallbackLineId;
      const nextLineId = nextStop?.lineId || currentLineId;
      const currentCoord = currentStop ? findStationCoordinate(currentStop.name, currentLineId) : null;
      const nextCoord = nextStop ? findStationCoordinate(nextStop.name, nextLineId) : null;
      currentPointIndex = routePoints.findIndex((point) =>
        point.kind === "stop" && point.rawIndex === sim.stopIndex
      );
      const progress = sim.mode === "running"
        ? Math.max(0, Math.min(1, Number(sim.getSegmentProgress?.() || 0)))
        : 0;
      const segmentRoutePoints = routePoints
        .filter((point) => point.segmentFromIndex === sim.stopIndex && Number.isFinite(point.segmentProgress))
        .sort((a, b) => a.segmentProgress - b.segmentProgress);
      let nextRoutePoint = segmentRoutePoints.find((point) => point.segmentProgress > progress + 0.00001) || null;
      if (!nextRoutePoint && nextStop) {
        nextRoutePoint = routePoints.find((point) =>
          point.kind === "stop" && point.rawIndex === nextStopIndex
        ) || null;
      }
      nextPointIndex = nextRoutePoint ? routePoints.indexOf(nextRoutePoint) : -1;

      if (currentCoord && nextCoord && sim.mode === "running") {
        let previousRoutePoint = {
          lat: currentCoord.lat, lng: currentCoord.lng, segmentProgress: 0
        };
        let followingRoutePoint = {
          lat: nextCoord.lat, lng: nextCoord.lng, segmentProgress: 1
        };
        segmentRoutePoints.forEach((point) => {
          if (point.segmentProgress <= progress + 0.00001) previousRoutePoint = point;
          else if (followingRoutePoint.segmentProgress === 1 && point.segmentProgress < 1) followingRoutePoint = point;
        });
        const localSpan = Math.max(0.00001, followingRoutePoint.segmentProgress - previousRoutePoint.segmentProgress);
        const localProgress = Math.max(0, Math.min(1,
          (progress - previousRoutePoint.segmentProgress) / localSpan
        ));
        currentPosition = {
          lat: previousRoutePoint.lat + (followingRoutePoint.lat - previousRoutePoint.lat) * localProgress,
          lng: previousRoutePoint.lng + (followingRoutePoint.lng - previousRoutePoint.lng) * localProgress
        };
        positionText = currentStop.name + "駅 → " + nextStop.name + "駅の間";
      } else if (currentCoord) {
        currentPosition = currentCoord;
        positionText = currentStop.name + "駅";
      }

      if (sim.mode === "running" && nextStop) {
        const nextPassingStation = (sim.segmentPassStations || []).find((station) =>
          !station.triggered && Number(station.progress) > progress + 0.00001
        );
        if (nextPassingStation) {
          const distanceToPassingStation = Math.max(0,
            (Number(nextPassingStation.progress) - progress) * Number(sim.segmentTotalDistance || 0)
          );
          positionText += "（次の通過駅：" + nextPassingStation.name + "まで " +
            distanceToPassingStation.toFixed(1) + " km ／ 次駅まで " +
            Number(sim.remainingDistance || 0).toFixed(1) + " km）";
        } else {
          positionText += "（次駅まで " + Number(sim.remainingDistance || 0).toFixed(1) + " km）";
        }
      }
    } else {
      const availableLines = sim.getAvailableLinesAtCurrentStation();
      const mapLineId = selectedLineId || availableLines[0]?.id;
      const lineData = stationCoordinateData?.lines?.[mapLineId];
      routeName = lineData?.name || availableLines.find((line) => line.id === mapLineId)?.name || "現在地";
      if (lineData?.stations) {
        routePoints = lineData.stations.map((station, index) => ({
          name: station.name,
          lat: station.lat,
          lng: station.lng,
          rawIndex: index
        }));
        currentPointIndex = routePoints.findIndex((point) =>
          normalizeMapStationName(point.name) === normalizeMapStationName(sim.currentStation)
        );
        if (currentPointIndex >= 0) currentPosition = routePoints[currentPointIndex];
      }
      positionText = sim.currentStation + "駅";
    }

    const progressBucket = sim.mode === "running"
      ? Math.floor(Math.max(0, Math.min(1, Number(sim.getSegmentProgress?.() || 0))) * 100)
      : 0;
    const mapKey = [
      sim.mode, sim.currentStation, sim.activeTrain?.id || "", sim.stopIndex,
      selectedLineId || "", progressBucket, routeName, journeyMapZoom.toFixed(2)
    ].join("|");
    if (!force && mapKey === lastJourneyMapKey) return;
    lastJourneyMapKey = mapKey;

    if (journeyMapRouteLabel) journeyMapRouteLabel.textContent = routeName;
    if (journeyMapPositionLabel) journeyMapPositionLabel.textContent = positionText || "位置データなし";

    if (!routePoints.length || !currentPosition) {
      journeyMapView.innerHTML = '<div class="journey-map-empty">この駅・路線の位置データはまだありません。</div>';
      return;
    }

    const width = 900;
    const height = 380;
    const padding = 64;
    const minLat = Math.min(...routePoints.map((point) => point.lat));
    const maxLat = Math.max(...routePoints.map((point) => point.lat));
    const midLat = (minLat + maxLat) / 2;
    const longitudeScale = Math.cos(midLat * Math.PI / 180);
    const projected = routePoints.map((point) => ({
      ...point,
      gx: point.lng * longitudeScale,
      gy: point.lat
    }));
    const routeMinX = Math.min(...projected.map((point) => point.gx));
    const routeMaxX = Math.max(...projected.map((point) => point.gx));
    const routeMinY = Math.min(...projected.map((point) => point.gy));
    const routeMaxY = Math.max(...projected.map((point) => point.gy));
    const routeSpanX = Math.max(0.002, routeMaxX - routeMinX);
    const routeSpanY = Math.max(0.002, routeMaxY - routeMinY);

    // 駅の並びだけでなく周辺の県境も見えるよう、地理的な余白を追加する。
    const mapPaddingX = Math.max(0.015, routeSpanX * 0.14);
    const mapPaddingY = Math.max(0.015, routeSpanY * 0.16);
    const minX = routeMinX - mapPaddingX;
    const maxX = routeMaxX + mapPaddingX;
    const minY = routeMinY - mapPaddingY;
    const maxY = routeMaxY + mapPaddingY;
    const spanX = Math.max(0.002, maxX - minX);
    const spanY = Math.max(0.002, maxY - minY);
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
    const drawnWidth = spanX * scale;
    const drawnHeight = spanY * scale;
    const offsetX = (width - drawnWidth) / 2;
    const offsetY = (height - drawnHeight) / 2;
    const project = (point) => ({
      x: offsetX + (point.gx - minX) * scale,
      y: height - offsetY - (point.gy - minY) * scale
    });
    const mapPoints = projected.map((point) => ({ ...point, ...project(point) }));
    const currentProjected = project({
      gx: currentPosition.lng * longitudeScale,
      gy: currentPosition.lat
    });
    journeyMapPivot = currentProjected;

    // ズームしても文字や線が巨大化しないよう、画面上の見た目サイズを補正する。
    // 拡大時は少しだけ大きく、縮小時は少しだけ小さくし、上限を設ける。
    const mapDetailScale = Math.max(0.82, Math.min(1.55, Math.sqrt(journeyMapZoom)));
    const mapUnitScale = mapDetailScale / journeyMapZoom;

    const path = mapPoints.map((point, index) =>
      (index === 0 ? "M" : "L") + point.x.toFixed(1) + " " + point.y.toFixed(1)
    ).join(" ");
    const labelTargetCount = Math.min(mapPoints.length, Math.round(9 + journeyMapZoom * 3));
    const labelEvery = Math.max(1, Math.ceil(mapPoints.length / Math.max(1, labelTargetCount)));
    const labels = mapPoints.map((point, index) => {
      const important = index === 0 || index === mapPoints.length - 1 ||
        index === currentPointIndex || index === nextPointIndex || index % labelEvery === 0;
      if (!important) return "";
      const safeName = escapeSvgText(point.name);
      const labelX = Math.max(44, Math.min(width - 44, point.x));
      const labelY = Math.max(22, Math.min(height - 10, point.y - 13 * mapUnitScale));
      const labelFontSize = fitSvgTextFontSize(point.name, 11, 78, 8) * mapUnitScale;
      return '<text x="' + labelX.toFixed(1) + '" y="' + labelY.toFixed(1) + '" text-anchor="middle" font-size="' + labelFontSize.toFixed(2) + '" font-weight="700" fill="#3d493f" stroke="#fffaf0" stroke-width="' + (4 * mapUnitScale).toFixed(2) + '" paint-order="stroke">' + safeName + '</text>';
    }).join("");

    // 47都道府県の外周線を、駅と同じ投影・縮尺で重ねる。
    const prefectureBoundaryPaths = (prefectureBoundaryData?.features || []).flatMap((feature) =>
      (feature.rings || []).map((ring) => {
        if (!Array.isArray(ring) || ring.length < 4) return "";
        const points = ring.map(([lng, lat]) => ({
          gx: Number(lng) * longitudeScale,
          gy: Number(lat)
        }));
        const ringMinX = Math.min(...points.map((point) => point.gx));
        const ringMaxX = Math.max(...points.map((point) => point.gx));
        const ringMinY = Math.min(...points.map((point) => point.gy));
        const ringMaxY = Math.max(...points.map((point) => point.gy));
        if (ringMaxX < minX || ringMinX > maxX || ringMaxY < minY || ringMinY > maxY) return "";
        const commands = points.map((point, index) => {
          const projectedPoint = project(point);
          return (index === 0 ? "M" : "L") +
            projectedPoint.x.toFixed(1) + " " + projectedPoint.y.toFixed(1);
        }).join(" ");
        return '<path d="' + commands + ' Z" fill="none" stroke="#aa9c86" stroke-width="1.8" opacity=".82" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';
      })
    ).join("");
    const stationDots = mapPoints.map((point, index) => {
      const isCurrent = index === currentPointIndex;
      const isNext = index === nextPointIndex;
      const isPassing = point.kind === "pass";
      const radius = (isCurrent ? 7 : isNext ? 5.5 : isPassing ? 2.8 : 3.3) * mapUnitScale;
      const fill = isCurrent ? "#b66c4d" : isNext ? "#a98b55" : isPassing ? "#b48752" : "#6c8b73";
      return '<circle cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="' + radius.toFixed(2) + '" fill="' + fill + '" stroke="#fffaf0" stroke-width="' + (2 * mapUnitScale).toFixed(2) + '"/>';
    }).join("");

    const markerLabelWidth = 96 * mapUnitScale;
    const markerLabelHeight = 28 * mapUnitScale;
    const markerLabelX = Math.max(8, Math.min(width - markerLabelWidth - 8, currentProjected.x - markerLabelWidth / 2));
    const markerLabelY = Math.max(8, Math.min(height - markerLabelHeight - 8, currentProjected.y - 58 * mapUnitScale));
    journeyMapView.innerHTML =
      '<svg class="journey-map-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + escapeSvgText(routeName) + 'の概略路線地図">' +
        '<defs>' +
          '<pattern id="journeyMapGrid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M44 0H0V44" fill="none" stroke="#d9cfbd" stroke-width="1" opacity=".55"/></pattern>' +
          '<radialGradient id="journeyMapGlow"><stop offset="0%" stop-color="#c17b58" stop-opacity=".35"/><stop offset="100%" stop-color="#c17b58" stop-opacity="0"/></radialGradient>' +
        '</defs>' +
        '<rect width="900" height="380" rx="12" fill="#f1eadc"/>' +
        '<rect width="900" height="380" rx="12" fill="url(#journeyMapGrid)"/>' +
        '<g class="journey-map-transform" transform="translate(' + journeyMapPanX.toFixed(1) + ' ' + journeyMapPanY.toFixed(1) + ') translate(' + currentProjected.x.toFixed(1) + ' ' + currentProjected.y.toFixed(1) + ') scale(' + journeyMapZoom.toFixed(2) + ') translate(' + (-currentProjected.x).toFixed(1) + ' ' + (-currentProjected.y).toFixed(1) + ')">' +
          prefectureBoundaryPaths +
          '<path d="' + path + '" fill="none" stroke="#d5c5a9" stroke-width="' + (13 * mapUnitScale).toFixed(2) + '" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="' + path + '" fill="none" stroke="#527b63" stroke-width="' + (5 * mapUnitScale).toFixed(2) + '" stroke-linecap="round" stroke-linejoin="round"/>' +
          stationDots +
          labels +
          '<circle cx="' + currentProjected.x.toFixed(1) + '" cy="' + currentProjected.y.toFixed(1) + '" r="' + (34 * mapUnitScale).toFixed(2) + '" fill="url(#journeyMapGlow)"/>' +
          '<circle cx="' + currentProjected.x.toFixed(1) + '" cy="' + currentProjected.y.toFixed(1) + '" r="' + (19 * mapUnitScale).toFixed(2) + '" fill="#fffaf0" stroke="#9d4936" stroke-width="' + (3 * mapUnitScale).toFixed(2) + '"/>' +
          '<circle cx="' + currentProjected.x.toFixed(1) + '" cy="' + currentProjected.y.toFixed(1) + '" r="' + (12 * mapUnitScale).toFixed(2) + '" fill="#c34e34" stroke="#fffaf0" stroke-width="' + (2.5 * mapUnitScale).toFixed(2) + '"/>' +
          '<circle cx="' + currentProjected.x.toFixed(1) + '" cy="' + currentProjected.y.toFixed(1) + '" r="' + (4 * mapUnitScale).toFixed(2) + '" fill="#fffaf0"/>' +
          '<rect x="' + markerLabelX.toFixed(1) + '" y="' + markerLabelY.toFixed(1) + '" width="' + markerLabelWidth.toFixed(2) + '" height="' + markerLabelHeight.toFixed(2) + '" rx="' + (14 * mapUnitScale).toFixed(2) + '" fill="#943d2c" stroke="#fffaf0" stroke-width="' + (2 * mapUnitScale).toFixed(2) + '"/>' +
          '<text x="' + (markerLabelX + markerLabelWidth / 2).toFixed(1) + '" y="' + (markerLabelY + 19 * mapUnitScale).toFixed(1) + '" text-anchor="middle" font-size="' + (12 * mapUnitScale).toFixed(2) + '" font-weight="900" fill="#ffffff">● 現在地</text>' +
        '</g>' +
      '</svg>';
  }

  journeyMapToggle?.addEventListener("click", () => {
    journeyMapOpen = !journeyMapOpen;
    journeyMapContent?.classList.toggle("hidden", !journeyMapOpen);
    journeyMapToggle.setAttribute("aria-expanded", String(journeyMapOpen));
    journeyMapToggle.textContent = journeyMapOpen ? "地図を閉じる" : "地図を表示";
    if (journeyMapOpen) updateJourneyMap(true);
  });

  const mapZoomOutButton = document.getElementById("btn-map-zoom-out");
  const mapZoomInButton = document.getElementById("btn-map-zoom-in");
  const mapZoomResetButton = document.getElementById("btn-map-zoom-reset");
  const mapZoomValue = document.getElementById("journey-map-zoom-value");

  const MAP_VIEW_WIDTH = 900;
  const MAP_VIEW_HEIGHT = 380;
  const MAP_MIN_ZOOM = 0.75;
  const MAP_MAX_ZOOM = 10;
  const mapPointers = new Map();
  let mapGesture = null;

  function clampMapZoom(value) {
    return Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, value));
  }

  function syncJourneyMapZoomControls() {
    if (mapZoomValue) mapZoomValue.textContent = Math.round(journeyMapZoom * 100) + "%";
    if (mapZoomOutButton) mapZoomOutButton.disabled = journeyMapZoom <= MAP_MIN_ZOOM;
    if (mapZoomInButton) mapZoomInButton.disabled = journeyMapZoom >= MAP_MAX_ZOOM;
    if (mapZoomResetButton) {
      mapZoomResetButton.disabled = journeyMapZoom === 1 && journeyMapPanX === 0 && journeyMapPanY === 0;
    }
  }

  function getJourneyMapSvgPoint(clientX, clientY) {
    const svg = journeyMapView?.querySelector(".journey-map-svg");
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: (clientX - rect.left) / rect.width * MAP_VIEW_WIDTH,
      y: (clientY - rect.top) / rect.height * MAP_VIEW_HEIGHT
    };
  }

  function applyJourneyMapTransform() {
    const group = journeyMapView?.querySelector(".journey-map-transform");
    if (group) {
      group.setAttribute(
        "transform",
        "translate(" + journeyMapPanX.toFixed(1) + " " + journeyMapPanY.toFixed(1) + ")" +
        " translate(" + journeyMapPivot.x.toFixed(1) + " " + journeyMapPivot.y.toFixed(1) + ")" +
        " scale(" + journeyMapZoom.toFixed(3) + ")" +
        " translate(" + (-journeyMapPivot.x).toFixed(1) + " " + (-journeyMapPivot.y).toFixed(1) + ")"
      );
    }
    syncJourneyMapZoomControls();
  }

  function setJourneyMapZoomAtPoint(
    nextZoom,
    focalPoint,
    baseZoom = journeyMapZoom,
    basePanX = journeyMapPanX,
    basePanY = journeyMapPanY,
    baseFocalPoint = focalPoint
  ) {
    const zoom = clampMapZoom(nextZoom);
    const pivot = journeyMapPivot;
    const worldX = pivot.x + (baseFocalPoint.x - basePanX - pivot.x) / baseZoom;
    const worldY = pivot.y + (baseFocalPoint.y - basePanY - pivot.y) / baseZoom;
    journeyMapZoom = zoom;
    journeyMapPanX = focalPoint.x - pivot.x - zoom * (worldX - pivot.x);
    journeyMapPanY = focalPoint.y - pivot.y - zoom * (worldY - pivot.y);
    applyJourneyMapTransform();
  }

  function changeJourneyMapZoom(delta) {
    journeyMapZoom = clampMapZoom(Number((journeyMapZoom + delta).toFixed(2)));
    applyJourneyMapTransform();
  }

  mapZoomOutButton?.addEventListener("click", () => changeJourneyMapZoom(-0.5));
  mapZoomInButton?.addEventListener("click", () => changeJourneyMapZoom(0.5));
  mapZoomResetButton?.addEventListener("click", () => {
    journeyMapZoom = 1;
    journeyMapPanX = 0;
    journeyMapPanY = 0;
    applyJourneyMapTransform();
  });

  function beginMapGesture() {
    const active = Array.from(mapPointers.values());
    if (active.length >= 2) {
      const first = active[0];
      const second = active[1];
      const dx = second.clientX - first.clientX;
      const dy = second.clientY - first.clientY;
      const centerX = (first.clientX + second.clientX) / 2;
      const centerY = (first.clientY + second.clientY) / 2;
      const center = getJourneyMapSvgPoint(centerX, centerY);
      if (!center) return;
      mapGesture = {
        type: "pinch",
        startDistance: Math.max(1, Math.hypot(dx, dy)),
        startZoom: journeyMapZoom,
        startPanX: journeyMapPanX,
        startPanY: journeyMapPanY,
        startCenter: center
      };
      journeyMapView?.classList.add("is-gesturing");
      return;
    }

    if (active.length === 1) {
      const point = active[0];
      const start = getJourneyMapSvgPoint(point.clientX, point.clientY);
      if (!start) return;
      mapGesture = {
        type: "drag",
        startPoint: start,
        startPanX: journeyMapPanX,
        startPanY: journeyMapPanY
      };
      journeyMapView?.classList.add("is-gesturing");
      return;
    }

    mapGesture = null;
    journeyMapView?.classList.remove("is-gesturing");
  }

  journeyMapView?.addEventListener("pointerdown", (event) => {
    if (!journeyMapView.querySelector(".journey-map-svg")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    mapPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    try {
      journeyMapView.setPointerCapture(event.pointerId);
    } catch (_) {
      // 古いブラウザーでは Pointer Capture が使えない場合がある。
    }
    beginMapGesture();
  });

  journeyMapView?.addEventListener("pointermove", (event) => {
    if (!mapPointers.has(event.pointerId) || !mapGesture) return;
    event.preventDefault();
    mapPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });

    if (mapGesture.type === "drag" && mapPointers.size === 1) {
      const pointer = mapPointers.get(event.pointerId);
      const point = getJourneyMapSvgPoint(pointer.clientX, pointer.clientY);
      if (!point) return;
      journeyMapPanX = mapGesture.startPanX + point.x - mapGesture.startPoint.x;
      journeyMapPanY = mapGesture.startPanY + point.y - mapGesture.startPoint.y;
      applyJourneyMapTransform();
      return;
    }

    if (mapGesture.type === "pinch" && mapPointers.size >= 2) {
      const active = Array.from(mapPointers.values()).slice(0, 2);
      const dx = active[1].clientX - active[0].clientX;
      const dy = active[1].clientY - active[0].clientY;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const center = getJourneyMapSvgPoint(
        (active[0].clientX + active[1].clientX) / 2,
        (active[0].clientY + active[1].clientY) / 2
      );
      if (!center) return;
      const nextZoom = clampMapZoom(mapGesture.startZoom * distance / mapGesture.startDistance);
      setJourneyMapZoomAtPoint(
        nextZoom,
        center,
        mapGesture.startZoom,
        mapGesture.startPanX,
        mapGesture.startPanY,
        mapGesture.startCenter
      );
    }
  });

  function finishMapPointer(event) {
    if (!mapPointers.has(event.pointerId)) return;
    mapPointers.delete(event.pointerId);
    try {
      if (journeyMapView.hasPointerCapture(event.pointerId)) {
        journeyMapView.releasePointerCapture(event.pointerId);
      }
    } catch (_) {
      // ブラウザー側で既に解放されている場合は何もしない。
    }
    beginMapGesture();
  }

  journeyMapView?.addEventListener("pointerup", finishMapPointer);
  journeyMapView?.addEventListener("pointercancel", finishMapPointer);
  journeyMapView?.addEventListener("lostpointercapture", (event) => {
    if (mapPointers.has(event.pointerId)) {
      mapPointers.delete(event.pointerId);
      beginMapGesture();
    }
  });

  journeyMapView?.addEventListener("wheel", (event) => {
    if (!journeyMapView.querySelector(".journey-map-svg")) return;
    event.preventDefault();
    const focal = getJourneyMapSvgPoint(event.clientX, event.clientY);
    if (!focal) return;
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    setJourneyMapZoomAtPoint(journeyMapZoom * factor, focal);
  }, { passive: false });

  syncJourneyMapZoomControls();

  function syncWeatherBadges(weather) {
    const label = WEATHER_LABELS[weather] || "晴れ";
    const icon = WEATHER_ICONS[weather] || "☀";
    const inTunnel = Boolean(sceneryEl?.classList.contains("is-in-tunnel"));
    const outsideLabel = inTunnel ? "外は " : "";
    if (statusWeatherEl) {
      statusWeatherEl.textContent = "天気: " + outsideLabel + icon + " " + label;
    }
    if (hudWeatherEl) {
      hudWeatherEl.textContent = outsideLabel + icon + " " + label;
    }
  }

  function applyWeatherVisuals(weather) {
    if (sceneryEl) {
      sceneryEl.classList.remove("weather-sunny", "weather-cloudy", "weather-rain", "weather-snow");
      sceneryEl.classList.add("weather-" + weather);
    }
    if (weatherLayerEl) {
      weatherLayerEl.classList.remove("is-rain", "is-snow");
      if (weather === "rain") weatherLayerEl.classList.add("is-rain");
      if (weather === "snow") weatherLayerEl.classList.add("is-snow");
    }
    syncWeatherBadges(weather);
  }

  const journeyEventEl = document.getElementById("journey-event");
  const journeyEventTitleEl = document.getElementById("journey-event-title");
  const journeyEventDescriptionEl = document.getElementById("journey-event-description");
  const journeyEventRewardEl = document.getElementById("journey-event-reward");
  const discoveryCountEl = document.getElementById("condition-discoveries");
  const achievementCountEl = document.getElementById("condition-achievements");
  const achievementListEl = document.getElementById("achievement-book-list");
  let rideTimeSinceLastDiscovery = 0;
  let nextDiscoveryInterval = (7 + Math.random() * 8) * 60;

  const windowDiscoveryPools = {
    sea: [
      { id: "sea-ship", icon: "🚢", title: "沖合に船を発見！", description: "遠くを進む船と、しばらく同じ方向へ。列車と船の短い並走タイムです。", category: "海辺の発見" },
      { id: "sea-birds", icon: "🐦", title: "海鳥の群れが飛んでいる", description: "波の上を滑るように飛ぶ鳥たち。海沿いならではの車窓です。", category: "海辺の発見" }
    ],
    mountain: [
      { id: "mountain-cloud", icon: "⛰️", title: "山の稜線がくっきり！", description: "幾重にも重なる峰が遠くまで見渡せます。思わず見入ってしまう景色。", category: "山の発見" },
      { id: "mountain-river", icon: "🏞️", title: "谷底に川を発見", description: "山あいを流れる川が一瞬だけ姿を見せました。", category: "山の発見" }
    ],
    rural: [
      { id: "rural-rice", icon: "🌾", title: "田んぼが空を映している", description: "水面が鏡のように光り、線路沿いに小さな空が並んでいます。", category: "田園の発見" },
      { id: "rural-bird", icon: "🕊️", title: "田園に鳥の群れ", description: "畑の向こうから鳥たちが一斉に飛び立ちました。", category: "田園の発見" }
    ],
    town: [
      { id: "town-street", icon: "🏘️", title: "駅前の街並みが見えた", description: "商店や住宅が連なり、沿線の暮らしが感じられる風景です。", category: "街の発見" },
      { id: "town-crossing", icon: "🚧", title: "踏切の警報機を発見", description: "赤いランプが点滅。列車が通り過ぎるのを待つ人の姿も見えました。", category: "街の発見" }
    ],
    city: [
      { id: "city-skyline", icon: "🏙️", title: "ビル群の向こうに街の中心部", description: "建物の窓がきらり。街の景色が車窓いっぱいに広がります。", category: "都市の発見" },
      { id: "city-river", icon: "🌉", title: "街を流れる川を渡る", description: "橋の上から見える川と街並み。いつもの車窓が少し特別に見えます。", category: "都市の発見" }
    ],
    night: [
      { id: "night-lights", icon: "🌃", title: "夜景の光が流れていく", description: "街の灯りが線になって流れます。夜汽車らしい時間です。", category: "夜の発見" },
      { id: "night-stars", icon: "🌟", title: "雲の切れ間に星が見えた", description: "車窓の暗がりの向こうに、小さな星がいくつも瞬いています。", category: "夜の発見" }
    ],
    weather: [
      { id: "weather-rain", icon: "🌧️", title: "窓を流れる雨粒", description: "雨粒が窓をつたい、景色を少しだけ映画のワンシーンのように変えています。", category: "天気の発見" },
      { id: "weather-snow", icon: "❄️", title: "雪化粧した木々", description: "枝に積もった雪が白く光っています。冬ならではの車窓です。", category: "天気の発見" }
    ],
    general: [
      { id: "general-river", icon: "🌊", title: "川を越える", description: "水面に空が映り、橋を渡る短い時間だけ視界が開けました。", category: "車窓の発見" },
      { id: "general-train", icon: "🚃", title: "遠くに別の列車！", description: "線路の向こうに列車の姿が見えました。鉄道旅ならではの一瞬です。", category: "車窓の発見" }
    ]
  };
  const rareWindowDiscoveries = [
    { id: "rare-rainbow", icon: "🌈", title: "大当たり！空に虹がかかった", description: "雲の切れ間に大きな虹。今日の旅で忘れられない景色になりそうです。", category: "幸運の発見", rare: true },
    { id: "rare-birds", icon: "🦅", title: "レア発見！鳥の群れと並走", description: "鳥たちがしばらく列車と同じ方向へ飛んでいきました。かなり珍しい瞬間です。", category: "幸運の発見", rare: true },
    { id: "rare-sunset", icon: "🌇", title: "絶景ボーナス！空が金色に", description: "夕日が雲と街並みを黄金色に染めました。車窓が特別な一枚になりました。", category: "幸運の発見", rare: true }
  ];

  function syncDiscoveryCount() {
    if (discoveryCountEl) discoveryCountEl.textContent = journey.discoveries.size + "件";
  }

  const JOURNEY_ACHIEVEMENTS = [
    { id: "stations-5", kind: "stations", target: 5, title: "駅めぐりビギナー", description: "5つの駅に到達。沿線の景色が少しずつ旅の記憶になってきました。" },
    { id: "stations-10", kind: "stations", target: 10, title: "沿線探検家", description: "10駅を訪問。乗り継ぎながら旅の範囲が広がっています。" },
    { id: "stations-25", kind: "stations", target: 25, title: "ローカル線マスター", description: "25駅に到達。いろいろな駅の表情を見つけました。" },
    { id: "stations-50", kind: "stations", target: 50, title: "鉄道旅の達人", description: "50駅を訪問。かなりの旅上手です。" },
    { id: "distance-10", kind: "distance", target: 10, title: "まずは10キロ", description: "総走行距離が10 kmに到達。旅が動き始めました。" },
    { id: "distance-50", kind: "distance", target: 50, title: "小さな長旅", description: "総走行距離が50 kmに到達。車窓の景色もずいぶん変わりました。" },
    { id: "distance-100", kind: "distance", target: 100, title: "100キロ突破", description: "総走行距離が100 kmに到達。次の目的地が楽しみです。" },
    { id: "distance-250", kind: "distance", target: 250, title: "長距離トラベラー", description: "総走行距離が250 kmに到達。遠くまで来ました。" },
    { id: "distance-500", kind: "distance", target: 500, title: "500キロの旅人", description: "総走行距離が500 kmに到達。大旅行の記録です。" }
  ];

  function syncAchievementCount() {
    if (achievementCountEl) achievementCountEl.textContent = journey.achievements.size + "件";
  }

  function showJourneyNotice(kickerText, title, description, reward, isAchievement = false) {
    if (journeyEventTitleEl) journeyEventTitleEl.textContent = title;
    if (journeyEventDescriptionEl) journeyEventDescriptionEl.textContent = description;
    if (journeyEventRewardEl) journeyEventRewardEl.textContent = reward;
    if (journeyEventEl) {
      journeyEventEl.classList.remove("hidden", "is-rare", "is-achievement");
      journeyEventEl.classList.toggle("is-achievement", isAchievement);
    }
    const kicker = journeyEventEl?.querySelector(".journey-event-kicker");
    if (kicker) kicker.textContent = kickerText;
  }

  function checkJourneyAchievements() {
    const newlyUnlocked = [];
    for (const definition of JOURNEY_ACHIEVEMENTS) {
      if (journey.achievements.has(definition.id)) continue;
      const currentValue = definition.kind === "stations"
        ? journey.visitedStations.size
        : journey.distanceKm;
      if (currentValue + 1e-6 < definition.target) continue;

      journey.achievements.set(definition.id, {
        ...definition,
        acquiredAt: currentCalendarDate.month + "月" + currentCalendarDate.day + "日",
        acquiredTime: formatSecondsToTime(gameTimeSeconds).slice(0, 5)
      });
      journey.fulfillment = Math.min(100, journey.fulfillment + 3);
      newlyUnlocked.push(definition);
    }

    if (newlyUnlocked.length > 0) {
      const latest = newlyUnlocked[newlyUnlocked.length - 1];
      showJourneyNotice("🏅 旅の実績を解除", latest.title, latest.description, "満足度 +3", true);
      syncAchievementCount();
      renderCollectionBook();
      return true;
    }
    return false;
  }

  function maybeTriggerWindowDiscovery(env, elapsedGameSeconds) {
    if (sim.mode !== "running" || elapsedGameSeconds <= 0) return;
    rideTimeSinceLastDiscovery += elapsedGameSeconds;
    if (rideTimeSinceLastDiscovery < nextDiscoveryInterval) return;

    const isInTunnel = Boolean(sceneryEl?.classList.contains("is-in-tunnel"));
    if (isInTunnel) return;

    const hour = ((gameTimeSeconds % 86400) + 86400) % 86400 / 3600;
    const theme = String(env?.currScenery || env?.currBaseScenery || "").toLowerCase();
    let poolName = "general";
    if (hour >= 19 || hour < 5) {
      poolName = "night";
    } else if (currentWeather === "rain" || currentWeather === "snow") {
      poolName = "weather";
    } else if (/sea|coast|coastal|ocean/.test(theme)) {
      poolName = "sea";
    } else if (/mountain|alpine|hillside/.test(theme)) {
      poolName = "mountain";
    } else if (/rural/.test(theme)) {
      poolName = "rural";
    } else if (/suburban|mid_urban/.test(theme)) {
      poolName = "town";
    } else if (/urban/.test(theme)) {
      poolName = "city";
    }

    const isRare = Math.random() < 0.08;
    const pool = isRare ? rareWindowDiscoveries : windowDiscoveryPools[poolName];
    const event = pool[Math.floor(Math.random() * pool.length)];
    const isNew = !journey.discoveries.has(event.id);
    if (isNew) {
      journey.discoveries.add(event.id);
      const reward = event.rare ? 3 : 1;
      journey.fulfillment = Math.min(100, journey.fulfillment + reward);
    }

    if (journeyEventTitleEl) journeyEventTitleEl.textContent = event.title;
    if (journeyEventDescriptionEl) journeyEventDescriptionEl.textContent = event.description;
    if (journeyEventRewardEl) {
      journeyEventRewardEl.textContent = isNew
        ? "初発見 +" + (event.rare ? 3 : 1) + " ✦"
        : "再発見";
    }
    if (journeyEventEl) {
      journeyEventEl.classList.remove("hidden", "is-rare", "is-achievement");
      journeyEventEl.classList.toggle("is-rare", Boolean(event.rare));
    }
    const kicker = journeyEventEl?.querySelector(".journey-event-kicker");
    if (kicker) kicker.textContent = (event.rare ? "✨ レアイベント" : event.icon + " " + event.category);

    syncDiscoveryCount();
    rideTimeSinceLastDiscovery = 0;
    nextDiscoveryInterval = (7 + Math.random() * 8) * 60;
  }

  // 駅の電灯レイヤーをホーム上に配置
  // 駅の電灯レイヤーをホーム上に配置
  // 駅の電灯レイヤーをホーム上に配置（屋根の真下・駅名標を外した位置）
  function ensureStationLamps() {
    const platformEl = document.getElementById("station-platform") || document.querySelector(".station-platform");
    if (!platformEl) return;

    const oldLayer = platformEl.querySelector(".station-lamps-layer");
    if (oldLayer) oldLayer.remove();

    // 屋根の下端位置を実測して取得（取得できない場合は 40px）
    const roofEl = platformEl.querySelector(".platform-roof");
    const lampTop = roofEl ? (roofEl.offsetTop + roofEl.offsetHeight) : 40;

    // 中央の駅名標（45%〜55%付近）を避けつつ、ホーム全体に均等配置
    const lampPositions = [10, 26, 40, 60, 74, 90];

    const lampsLayer = document.createElement("div");
    lampsLayer.className = "station-lamps-layer";

    lampPositions.forEach((leftPct) => {
      const lamp = document.createElement("div");
      lamp.className = "station-lamp";
      lamp.style.left = `${leftPct}%`;
      lamp.style.top = `${lampTop}px`;
      lamp.innerHTML = `
        <div class="station-lamp-stem"></div>
        <div class="station-lamp-bulb"></div>
        <div class="station-lamp-beam"></div>
      `;
      lampsLayer.appendChild(lamp);
    });

    platformEl.appendChild(lampsLayer);
  }
  ensureStationLamps();

  // 空の色・夜景・電灯を確実に上書きする専用スタイルタグ
  let dynamicAtmoStyleEl = document.getElementById("dynamic-atmosphere-style");
  if (!dynamicAtmoStyleEl) {
    dynamicAtmoStyleEl = document.createElement("style");
    dynamicAtmoStyleEl.id = "dynamic-atmosphere-style";
    document.head.appendChild(dynamicAtmoStyleEl);
  }

  let lastAppliedAtmoKey = "";
  function updateSceneryAtmosphere(sec, weather) {
    const quantSec = Math.floor(sec / 20) * 20;
    const key = `${quantSec}_${weather}`;
    if (key === lastAppliedAtmoKey) return;
    lastAppliedAtmoKey = key;

    ensureStationLamps();
    const atmo = computeAtmosphereStyle(sec, weather);
    const isNightLamp = atmo.signGlow > 0.15;

    const curSceneryEl = document.getElementById("scenery") || document.querySelector(".scenery");
    if (curSceneryEl) {
      curSceneryEl.style.setProperty("--sky-top", atmo.top);
      curSceneryEl.style.setProperty("--sky-mid", atmo.mid);
      curSceneryEl.style.setProperty("--sky-bottom", atmo.bot);
      curSceneryEl.style.setProperty("--star-opacity", atmo.star.toFixed(3));
      curSceneryEl.style.setProperty("--sign-glow", atmo.signGlow.toFixed(3));
      curSceneryEl.style.setProperty("--scenery-brightness", atmo.bright.toFixed(3));
      curSceneryEl.style.setProperty("--scenery-sepia", atmo.sepia.toFixed(3));
      curSceneryEl.style.setProperty("--scenery-saturate", atmo.sat.toFixed(3));
      curSceneryEl.style.setProperty("--scenery-contrast", atmo.contrast.toFixed(3));
      curSceneryEl.style.setProperty("--station-brightness", atmo.stationBright.toFixed(3));
      curSceneryEl.style.setProperty("--station-sepia", atmo.stationSepia.toFixed(3));
      curSceneryEl.classList.toggle("is-night-sign", isNightLamp);
    }

    const skyGradient = `linear-gradient(180deg, ${atmo.top} 0%, ${atmo.mid} 56%, ${atmo.bot} 100%)`;
    document.querySelectorAll('.scenery .sky, #scenery .sky, .sky').forEach((el) => {
      el.style.setProperty("position", "absolute", "important");
      el.style.setProperty("inset", "0", "important");
      el.style.setProperty("background", skyGradient, "important");
      el.style.setProperty("background-color", atmo.mid, "important");
    });

    dynamicAtmoStyleEl.textContent = `
      .scenery .sky, #scenery .sky, .sky {
        position: absolute !important;
        inset: 0 !important;
        background: ${skyGradient} !important;
        background-color: ${atmo.mid} !important;
      }
      .scenery .sky::after, #scenery .sky::after, .sky::after {
        opacity: ${atmo.star.toFixed(3)} !important;
      }
      .scenery .ridge-layer, .scenery .far-layer, .scenery .near-layer,
      .scenery .sea-layer, .scenery .viaduct-layer, .scenery .poles,
      .scenery .catenary-system, .scenery .track-bed {
        filter: brightness(${atmo.bright.toFixed(3)}) sepia(${atmo.sepia.toFixed(3)}) saturate(${atmo.sat.toFixed(3)}) contrast(${atmo.contrast.toFixed(3)}) !important;
      }
      .scenery .station-platform, .scenery .station-train-layer {
        filter: brightness(${atmo.stationBright.toFixed(3)}) sepia(${atmo.stationSepia.toFixed(3)}) !important;
      }
    `;
  }

  applyWeatherVisuals(currentWeather);
  updateSceneryAtmosphere(gameTimeSeconds, currentWeather);

  const originalStatusBar = document.querySelector(".status-bar") || document.getElementById("current-time");
  if (originalStatusBar && floatingClockHud) {
    if ("IntersectionObserver" in window) {
      const clockObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            floatingClockHud.classList.toggle("is-visible", !entry.isIntersecting);
          });
        },
        { threshold: 0 }
      );
      clockObserver.observe(originalStatusBar);
    } else {
      const updateHudVisibility = () => {
        const rect = originalStatusBar.getBoundingClientRect();
        floatingClockHud.classList.toggle("is-visible", rect.bottom < 0);
      };
      window.addEventListener("scroll", updateHudVisibility, { passive: true });
      updateHudVisibility();
    }
  }

  // 満腹度・健康度バーのUI更新
  const satietyBarEl = document.getElementById("condition-satiety");
  const satietyValEl = document.getElementById("condition-satiety-value");
  const healthBarEl = document.getElementById("condition-health");
  const healthValEl = document.getElementById("condition-health-value");

  function syncExtraMetricsUI() {
    const satVal = Math.round(journey.satiety);
    if (satietyBarEl) satietyBarEl.value = satVal;
    if (satietyValEl) satietyValEl.textContent = String(satVal);

    const hpVal = Math.round(journey.health);
    if (healthBarEl) healthBarEl.value = hpVal;
    if (healthValEl) healthValEl.textContent = String(hpVal);
  }
  syncExtraMetricsUI();

  // 改札外状態と収集データ
  let isOutsideGate = false;
  const collectedStamps = new Map();
  const collectedPhotos = [];
  const collectedSouvenirs = [];
  let photoSeq = 0;

  // 現在駅の周辺にホテルがあるか判定（timetable.json に hasHotel が未設定の場合は true 扱い）
  function stationHasHotel(stationName) {
    let foundAny = false;
    for (const line of stationData.lines || []) {
      const st = (line.stations || []).find((s) => s.name === stationName);
      if (st) {
        foundAny = true;
        if (st.hasHotel === true) return true;
        if (st.hasHotel === undefined) return true;
      }
    }
    return !foundAny;
  }

  function setOutsideGateState(outside) {
    isOutsideGate = outside && sim.mode === "station";
    const gateControls = document.getElementById("station-gate-controls");
    const exitBtn = document.getElementById("btn-exit-gate");
    const enterBtn = document.getElementById("btn-enter-gate");
    const outsidePanel = document.getElementById("outside-gate-panel");
    const timetableBoard = document.getElementById("timetable-board");

    if (gateControls) {
      gateControls.classList.toggle("hidden", sim.mode !== "station");
    }
    if (exitBtn && enterBtn) {
      exitBtn.classList.toggle("hidden", isOutsideGate);
      enterBtn.classList.toggle("hidden", !isOutsideGate);
    }
    if (outsidePanel) {
      outsidePanel.classList.toggle("hidden", !isOutsideGate);
      const titleEl = document.getElementById("outside-station-title");
      if (titleEl) {
        titleEl.textContent = `${sim.currentStation}駅 駅前エリア（${WEATHER_LABELS[currentWeather]}）`;
      }
      const hotelBtn = outsidePanel.querySelector('[data-outside-action="hotel"]');
      if (hotelBtn) {
        const hasHotel = stationHasHotel(sim.currentStation);
        const metaEl = hotelBtn.querySelector(".action-meta");
        if (metaEl) {
          metaEl.textContent = hasHotel
            ? "時刻選択 / 元気・健康度を大幅回復"
            : "この駅周辺にはホテルがありません";
        }
      }
    }
    if (timetableBoard) {
      timetableBoard.style.display = isOutsideGate ? "none" : "";
    }
  }

  function renderCollectionBook() {
    const stampCountEl = document.getElementById("stamp-count");
    const photoCountEl = document.getElementById("photo-count");
    const souvenirCountEl = document.getElementById("souvenir-count");
    const stampListEl = document.getElementById("stamp-book-list");
    const photoListEl = document.getElementById("photo-book-list");
    const souvenirListEl = document.getElementById("souvenir-book-list");

    if (stampCountEl) stampCountEl.textContent = String(collectedStamps.size);
    if (photoCountEl) photoCountEl.textContent = String(collectedPhotos.length);
    if (souvenirCountEl) souvenirCountEl.textContent = String(collectedSouvenirs.length);

    if (stampListEl) {
      if (collectedStamps.size === 0) {
        stampListEl.innerHTML = `<p style="grid-column: 1 / -1; color: #64748b; font-size: 0.85rem;">まだスタンプがありません。駅の改札を出て押してみましょう。</p>`;
      } else {
        stampListEl.innerHTML = Array.from(collectedStamps.values())
          .map(
            (item) => `
            <div class="station-stamp-card">
              ${item.svg}
              <span class="stamp-stamped-date">${item.dateText} ${item.timeText} 押印</span>
            </div>
          `
          )
          .join("");
      }
    }

    if (achievementListEl) {
      const achievements = Array.from(journey.achievements.values()).reverse();
      achievementListEl.innerHTML = achievements.length
        ? achievements.map((item) => `
            <article class="achievement-book-card">
              <span class="achievement-book-icon">🏅</span>
              <div>
                <strong>${item.title}</strong>
                <p>${item.description}</p>
                <small>${item.acquiredAt} ${item.acquiredTime} 解除</small>
              </div>
            </article>
          `).join("")
        : '<p class="achievement-book-empty">まだ実績はありません。駅への初到達や走行距離の節目で解除されます。</p>';
    }

    if (photoListEl) {
      if (collectedPhotos.length === 0) {
        photoListEl.innerHTML = `<p style="grid-column: 1 / -1; color: #64748b; font-size: 0.85rem;">まだ撮影した写真がありません。駅前の風景を撮影してみましょう。</p>`;
      } else {
        photoListEl.innerHTML = collectedPhotos
          .map(
            (item) => `
            <div class="photo-book-card" data-photo-card="${item.id}">
              ${item.svg}
              <span class="photo-book-meta">${item.dateText} ${item.timeText} 撮影（${item.weatherLabel}）${item.sceneTitle ? "・" + item.sceneTitle : ""}</span>
            </div>
          `
          )
          .join("");
        photoListEl.querySelectorAll(".photo-book-card").forEach((card) => {
          card.addEventListener("click", () => {
            card.classList.toggle("is-zoomed");
          });
        });
      }
    }

    if (souvenirListEl) {
      if (collectedSouvenirs.length === 0) {
        souvenirListEl.innerHTML = `<p style="grid-column: 1 / -1; color: #64748b; font-size: 0.85rem;">まだ購入したお土産がありません。</p>`;
      } else {
        souvenirListEl.innerHTML = collectedSouvenirs
          .map(
            (item) => `
            <div class="souvenir-item-card">
              <strong>${item.name}</strong>
              <span>${item.station}駅（${item.category} / ${item.dateText}購入）</span>
            </div>
          `
          )
          .join("");
      }
    }
  }

  function showOutsideActionResult({ visualHtml = "", title, desc, badges = [], extraHtml = "", isWarning = false }) {
    const resultArea = document.getElementById("outside-result-area");
    if (!resultArea) return;

    resultArea.classList.remove("hidden", "is-warning");
    if (isWarning) resultArea.classList.add("is-warning");

    resultArea.style.animation = "none";
    void resultArea.offsetHeight;
    resultArea.style.animation = "";

    const badgeHtml = badges
      .map((b) => `<span class="stat-badge ${b.type || ""}">${b.text}</span>`)
      .join("");

    resultArea.innerHTML = `
      ${visualHtml}
      <div class="outside-result-title">${title}</div>
      <div class="outside-result-desc">${desc}</div>
      ${badgeHtml ? `<div class="outside-result-badges">${badgeHtml}</div>` : ""}
      ${extraHtml}
    `;
  }

  // 日付・天気進行チェック用ヘルパー（ホテル宿泊等の時間スキップでも使用）
  function checkDayAndWeatherTransition(announceChange = true) {
    const currentServiceDay = Math.floor(gameTimeSeconds / 86400);
    if (currentServiceDay > lastResetServiceDay) {
      lastResetServiceDay = currentServiceDay;
      const elapsedDays = currentServiceDay - startServiceDay;
      currentCalendarDate = getCalendarDate(startCalendarDate, elapsedDays);
      sim.setServiceDate(currentCalendarDate.yearOffset, currentCalendarDate.dayOfYear);
      const lineName = sim.getAvailableLinesAtCurrentStation().find((l) => l.id === selectedLineId)?.name || "";
      dailyWeatherSchedule = createDailyWeatherSchedule(
        currentCalendarDate.month,
        isSnowyRegion(sim.currentStation, lineName)
      );
      currentWeather = getWeatherAtTime(dailyWeatherSchedule, gameTimeSeconds);
      applyWeatherVisuals(currentWeather);
      lastAppliedAtmoKey = "";
      lastRenderedStateKey = "";
      if (announceChange) {
        ui.setAnnouncement(`${currentServiceDay + 1}日目になりました（天気：${WEATHER_LABELS[currentWeather]}）。現在地（${sim.currentStation}駅）から旅を続けます。`);
      }
      if (sim.mode === "station" && !isOutsideGate) {
        refreshStationBoard();
      }
      return;
    }

    const nextWeather = getWeatherAtTime(dailyWeatherSchedule, gameTimeSeconds);
    if (nextWeather !== currentWeather) {
      const prevWeather = currentWeather;
      currentWeather = nextWeather;
      applyWeatherVisuals(currentWeather);
      lastAppliedAtmoKey = "";
      if (isOutsideGate) {
        const titleEl = document.getElementById("outside-station-title");
        if (titleEl) {
          titleEl.textContent = `${sim.currentStation}駅 駅前エリア（${WEATHER_LABELS[currentWeather]}）`;
        }
      }
      if (announceChange) {
        if ((prevWeather === "rain" || prevWeather === "snow") && (currentWeather === "cloudy" || currentWeather === "sunny")) {
          ui.setAnnouncement(`${WEATHER_LABELS[prevWeather]}が降りやみ、天気は「${WEATHER_LABELS[currentWeather]}」に変わりました。`);
        } else {
          ui.setAnnouncement(`天気が「${WEATHER_LABELS[currentWeather]}」に変わりました。`);
        }
      }
    }
  }

  function performOutsideAction(actionType) {
    if (sim.mode !== "station" || !isOutsideGate) return;
    const station = sim.currentStation;
    const env = sim.getEnvironmentContext(selectedLineId);
    const sceneryHint = env?.mode === "station"
      ? (env.currScenery || env.currBaseScenery || "")
      : (env?.currScenery || env?.currBaseScenery || "");

    const advanceMinutes = (mins) => {
      const deltaSec = mins * 60;
      gameTimeSeconds += deltaSec;
      journey.satiety = Math.max(0, journey.satiety - (mins / 60) * 14);
      journey.health = Math.max(0, journey.health - (mins / 60) * 1.4);
      lastConditionTime = gameTimeSeconds;
      syncExtraMetricsUI();
      checkDayAndWeatherTransition(false);
      updateSceneryAtmosphere(gameTimeSeconds, currentWeather);
    };

    const formatNowHM = () => {
      const hh = String(Math.floor(((gameTimeSeconds % 86400) + 86400) % 86400 / 3600)).padStart(2, "0");
      const mm = String(Math.floor((gameTimeSeconds % 3600) / 60)).padStart(2, "0");
      return `${hh}:${mm}`;
    };

    const formatDateMD = () => `${currentCalendarDate.month}月${currentCalendarDate.day}日`;

    if (actionType === "hotel") {
      if (!stationHasHotel(station)) {
        showOutsideActionResult({
          title: `${station}駅周辺にはホテルがありません`,
          desc: `この駅の周辺には宿泊できるホテルがありません。別の主要駅へ移動して宿泊してください。`,
          badges: [{ text: "周辺ホテルなし", type: "time" }],
          isWarning: true
        });
        ui.setAnnouncement(`${station}駅周辺には宿泊できるホテルがありません。`);
        return;
      }

      const curSecInDay = ((gameTimeSeconds % 86400) + 86400) % 86400;
      const curHour = curSecInDay / 3600;
      // 初期値（夜・深夜は 07:00、昼間は3時間後を自動セット）
      let defaultTimeStr = "07:00";
      if (curHour >= 5 && curHour < 15) {
        const defSec = Math.ceil((gameTimeSeconds + 3 * 3600) / 1800) * 1800;
        const dh = String(Math.floor(((defSec % 86400) + 86400) % 86400 / 3600)).padStart(2, "0");
        const dm = String(Math.floor((defSec % 3600) / 60)).padStart(2, "0");
        defaultTimeStr = `${dh}:${dm}`;
      }

      // 入力された時刻から滞在時間と今の回復計算式で変化量を算出
      const calcStayFromInput = (timeStr) => {
        const [hStr, mStr] = (timeStr || defaultTimeStr).split(":");
        const targetMinOfDay = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
        const dayStartSec = gameTimeSeconds - curSecInDay;
        let targetSec = dayStartSec + targetMinOfDay * 60;
        // 現在時刻以前なら翌日の時刻として扱う
        if (targetSec <= gameTimeSeconds) {
          targetSec += 86400;
        }

        const isNextDay = targetSec >= dayStartSec + 86400;
        const hh = String(Math.floor(targetMinOfDay / 60)).padStart(2, "0");
        const mm = String(targetMinOfDay % 60).padStart(2, "0");
        const label = `${isNextDay ? "翌朝" : "本日"} ${hh}:${mm} まで`;

        const stayHours = (targetSec - gameTimeSeconds) / 3600;
        const sleepHours = Math.min(stayHours, 9.5);
        const energyGain = Math.min(100, Math.round(sleepHours * 13));
        const healthGain = Math.min(65, Math.round(sleepHours * 6.5));
        const fatigueDrop = Math.min(100, Math.round(sleepHours * 14));
        const satisfactionGain = sleepHours >= 6.5 ? 8 : sleepHours >= 4.5 ? 5 : 3;

        const totalMins = Math.round(stayHours * 60);
        const hInt = Math.floor(totalMins / 60);
        const mInt = totalMins % 60;
        const durationText = hInt > 0
          ? (mInt > 0 ? `約${hInt}時間${mInt}分` : `約${hInt}時間`)
          : `約${mInt}分`;

        return {
          targetSec,
          label,
          stayHours,
          durationText,
          energyGain,
          healthGain,
          fatigueDrop,
          satisfactionGain
        };
      };

      showOutsideActionResult({
        visualHtml: createActionVisualSvg("hotel"),
        title: `${station}駅前のホテルにチェックイン`,
        desc: `チェックアウトしたい時刻を入力してください（現在時刻：${formatNowHM()}）。`,
        extraHtml: `
          <div class="hotel-time-picker-box">
            <label class="hotel-time-picker-label">
              <span>チェックアウト時刻</span>
              <input type="time" id="hotel-checkout-input" value="${defaultTimeStr}">
            </label>
            <div id="hotel-checkout-preview" class="hotel-checkout-preview"></div>
            <button type="button" id="btn-confirm-hotel-stay" class="gate-btn gate-btn-primary">この時刻まで休む</button>
          </div>
        `
      });

      const inputEl = document.getElementById("hotel-checkout-input");
      const previewEl = document.getElementById("hotel-checkout-preview");
      const confirmBtn = document.getElementById("btn-confirm-hotel-stay");

      const updatePreview = () => {
        const info = calcStayFromInput(inputEl?.value);
        if (previewEl) {
          previewEl.innerHTML = `
            <strong>${info.label}（滞在 ${info.durationText}）</strong><br>
            <span>元気 +${info.energyGain} / 健康度 +${info.healthGain} / 疲労 -${info.fatigueDrop} / 満足度 +${info.satisfactionGain}</span>
          `;
        }
      };

      updatePreview();
      inputEl?.addEventListener("input", updatePreview);
      inputEl?.addEventListener("change", updatePreview);

      confirmBtn?.addEventListener("click", () => {
        const opt = calcStayFromInput(inputEl?.value);

        gameTimeSeconds = opt.targetSec;
        lastConditionTime = gameTimeSeconds;

        journey.energy = Math.min(100, journey.energy + opt.energyGain);
        journey.health = Math.min(100, journey.health + opt.healthGain);
        journey.fatigue = Math.max(0, journey.fatigue - opt.fatigueDrop);
        journey.fulfillment = Math.min(100, journey.fulfillment + opt.satisfactionGain);

        // 睡眠中は満腹度の消費が緩やか（長期宿泊は朝食付き気分で最低45を保証）
        const satietyLoss = opt.stayHours * 4.5;
        journey.satiety = Math.max(opt.stayHours >= 6 ? 45 : 15, journey.satiety - satietyLoss);

        syncExtraMetricsUI();
        checkDayAndWeatherTransition(false);
        updateSceneryAtmosphere(gameTimeSeconds, currentWeather);

        const checkoutHM = formatNowHM();
        showOutsideActionResult({
          visualHtml: createActionVisualSvg("hotel"),
          title: `${opt.label}ホテルで休養しました`,
          desc: `${station}駅前のホテルで${opt.durationText}ゆっくり休み、${checkoutHM}にチェックアウトしました。`,
          badges: [
            { text: `滞在 ${opt.durationText}`, type: "time" },
            { text: `元気 +${opt.energyGain}`, type: "plus" },
            { text: `健康度 +${opt.healthGain}`, type: "plus" },
            { text: `疲労 -${opt.fatigueDrop}`, type: "minus" },
            { text: `満足度 +${opt.satisfactionGain}`, type: "plus" }
          ]
        });
        ui.setAnnouncement(`${station}駅前のホテルで${opt.durationText}休養し、${checkoutHM}にチェックアウトしました。`);
      });
      return;
    }

    if (actionType === "stamp") {
      advanceMinutes(2);
      const svg = createStationStampSvg(station, sceneryHint);
      const timeText = formatNowHM();
      const dateText = formatDateMD();
      const isNew = !collectedStamps.has(station);
      const gain = isNew ? 4 : 1;
      collectedStamps.set(station, { stationName: station, svg, dateText, timeText });
      journey.fulfillment = Math.min(100, journey.fulfillment + gain);
      renderCollectionBook();

      showOutsideActionResult({
        visualHtml: `<div class="station-stamp-card">${svg}</div>`,
        title: isNew ? `${station}駅の記念スタンプを獲得しました` : `${station}駅の記念スタンプを押印しました`,
        desc: `記録帳に ${dateText} ${timeText} の押印記録を追加しました（現在 ${collectedStamps.size} 駅収集）。`,
        badges: [
          { text: "所要 2分", type: "time" },
          { text: `満足度 +${gain}`, type: "plus" }
        ]
      });
      ui.setAnnouncement(`${station}駅の駅スタンプを押しました。`);
    } else if (actionType === "eat_meal") {
      if (journey.satiety >= 85) {
        showOutsideActionResult({
          title: "今は満腹で食事が入りません",
          desc: `現在の満腹度は ${Math.round(journey.satiety)} です。時間が経ってお腹がすいてからまた立ち寄りましょう。`,
          badges: [{ text: `満腹度 ${Math.round(journey.satiety)} / 100`, type: "time" }],
          isWarning: true
        });
        ui.setAnnouncement("お腹がいっぱいのため、今は食事できません。");
        return;
      }

      advanceMinutes(35);
      const mealMenus = [
        `${station}駅前食堂の名物・郷土御膳定食`,
        `${station}港直送・旬の海鮮丼セット`,
        `${station}老舗洋食屋の特製ハンバーグ定食`,
        `${station}名代・手打ちそばと天ぷら御膳`
      ];
      const menuName = mealMenus[hashStationName(station) % mealMenus.length];
      journey.satiety = Math.min(100, journey.satiety + 75);
      journey.energy = Math.min(100, journey.energy + 35);
      journey.health = Math.min(100, journey.health + 8);
      journey.fatigue = Math.max(0, journey.fatigue - 20);
      journey.fulfillment = Math.min(100, journey.fulfillment + 6);
      syncExtraMetricsUI();

      showOutsideActionResult({
        visualHtml: createActionVisualSvg("eat_meal"),
        title: `「${menuName}」を食べました`,
        desc: `駅前食堂でしっかり栄養を摂り、元気と健康度が回復しました。`,
        badges: [
          { text: "所要 35分", type: "time" },
          { text: "満腹度 +75", type: "plus" },
          { text: "元気 +35", type: "plus" },
          { text: "健康度 +8", type: "plus" },
          { text: "疲労 -20", type: "minus" },
          { text: "満足度 +6", type: "plus" }
        ]
      });
      ui.setAnnouncement(`${station}駅前で「${menuName}」を食べ、満腹になりました。`);
    } else if (actionType === "eat_ekiben") {
      if (journey.satiety >= 85) {
        showOutsideActionResult({
          title: "今は満腹で駅弁が食べられません",
          desc: `現在の満腹度は ${Math.round(journey.satiety)} です。少し時間が経ってお腹がすいてからお召し上がりください。`,
          badges: [{ text: `満腹度 ${Math.round(journey.satiety)} / 100`, type: "time" }],
          isWarning: true
        });
        ui.setAnnouncement("お腹がいっぱいのため、今は駅弁を食べられません。");
        return;
      }

      advanceMinutes(20);
      const ekibenMenus = [
        `${station}名物・特製幕の内駅弁`,
        `${station}限定・旬の味覚わっぱ飯`,
        `${station}特産牛のすき焼き弁当`,
        `${station}沿岸・炙り焼き鯖寿司弁当`
      ];
      const menuName = ekibenMenus[hashStationName(station) % ekibenMenus.length];
      journey.satiety = Math.min(100, journey.satiety + 45);
      journey.energy = Math.min(100, journey.energy + 22);
      journey.health = Math.min(100, journey.health + 4);
      journey.fatigue = Math.max(0, journey.fatigue - 10);
      journey.fulfillment = Math.min(100, journey.fulfillment + 5);
      syncExtraMetricsUI();

      showOutsideActionResult({
        visualHtml: createActionVisualSvg("eat_ekiben"),
        title: `「${menuName}」を味わいました`,
        desc: `地元ならではの駅弁を楽しみ、小腹と元気が回復しました。`,
        badges: [
          { text: "所要 20分", type: "time" },
          { text: "満腹度 +45", type: "plus" },
          { text: "元気 +22", type: "plus" },
          { text: "健康度 +4", type: "plus" },
          { text: "疲労 -10", type: "minus" },
          { text: "満足度 +5", type: "plus" }
        ]
      });
      ui.setAnnouncement(`${station}駅前で「${menuName}」を味わいました。`);
    } else if (actionType === "rest") {
      advanceMinutes(30);
      journey.energy = Math.min(100, journey.energy + 25);
      journey.health = Math.min(100, journey.health + 3);
      journey.fatigue = Math.max(0, journey.fatigue - 30);
      journey.fulfillment = Math.min(100, journey.fulfillment + 2);
      syncExtraMetricsUI();

      showOutsideActionResult({
        visualHtml: createActionVisualSvg("rest"),
        title: `${station}駅前のカフェで休憩しました`,
        desc: `落ち着いた店内でゆっくり足を休め、長旅の疲労が大きく和らぎました。`,
        badges: [
          { text: "所要 30分", type: "time" },
          { text: "元気 +25", type: "plus" },
          { text: "健康度 +3", type: "plus" },
          { text: "疲労 -30", type: "minus" },
          { text: "満足度 +2", type: "plus" }
        ]
      });
      ui.setAnnouncement(`${station}駅前のカフェで30分休憩しました。`);
    } else if (actionType === "photo") {
      advanceMinutes(5);
      journey.fatigue = Math.min(100, journey.fatigue + 1);
      journey.fulfillment = Math.min(100, journey.fulfillment + 4);

      photoSeq += 1;
      const photoData = createDetailedPhotoSvg(
        station,
        gameTimeSeconds,
        currentCalendarDate,
        currentWeather,
        sceneryHint,
        `p_${photoSeq}`
      );
      const dateText = formatDateMD();
      const timeText = formatNowHM();

      collectedPhotos.unshift({
        id: photoSeq,
        station,
        svg: photoData.svg,
        dateText,
        timeText,
        weatherLabel: photoData.weatherLabel,
        sceneTitle: photoData.sceneTitle
      });
      renderCollectionBook();

      showOutsideActionResult({
        visualHtml: photoData.svg,
        title: `${station}駅前の風景を撮影しました`,
        desc: `${photoData.sceneTitle ? "「" + photoData.sceneTitle + "」を描いた駅限定の風景カードを" : "風景カードを"}旅の記録帳に保存しました（現在 ${collectedPhotos.length} 枚撮影）。`,
        badges: [
          { text: "所要 5分", type: "time" },
          { text: "満足度 +4", type: "plus" }
        ]
      });
      ui.setAnnouncement(`${station}駅前の風景を撮影し、記録帳に保存しました。`);
    } else if (actionType === "souvenir") {
      advanceMinutes(10);
      journey.fatigue = Math.min(100, journey.fatigue + 2);
      journey.fulfillment = Math.min(100, journey.fulfillment + 5);

      const catalog = getStationSouvenirCatalog(station, sceneryHint);
      const unowned = catalog.filter((item) => !collectedSouvenirs.some((s) => s.name === item.name));
      const picked = unowned.length > 0
        ? unowned[(hashStationName(station) + collectedSouvenirs.length) % unowned.length]
        : catalog[(hashStationName(station) + collectedSouvenirs.length) % catalog.length];

      const isNewItem = !collectedSouvenirs.some((s) => s.name === picked.name);
      if (isNewItem) {
        collectedSouvenirs.push({
          name: picked.name,
          station,
          category: picked.category,
          dateText: formatDateMD(),
          timeText: formatNowHM()
        });
        renderCollectionBook();
      }

      showOutsideActionResult({
        visualHtml: createActionVisualSvg("souvenir", picked.color),
        title: `お土産「${picked.name}」を購入しました`,
        desc: `カテゴリー：${picked.category}${isNewItem ? "（新規コレクション登録）" : "（購入済みアイテム）"} / 現在 ${collectedSouvenirs.length} 種類所持`,
        badges: [
          { text: "所要 10分", type: "time" },
          { text: "満足度 +5", type: "plus" }
        ]
      });
      ui.setAnnouncement(`駅前のお土産屋で「${picked.name}」を購入しました。`);
    }
  }

  function syncSelectionState() {
    const availLines = sim.getAvailableLinesAtCurrentStation();
    if (availLines.length === 0) {
      selectedLineId = null;
      selectedDirId = null;
      return;
    }
    if (!availLines.some((l) => l.id === selectedLineId)) {
      selectedLineId = availLines[0].id;
    }
    const availDirs = sim.getAvailableDirections(selectedLineId);
    if (availDirs.length === 0) {
      selectedDirId = null;
      return;
    }
    if (!availDirs.some((d) => d.id === selectedDirId)) {
      const dirWithDepartures = availDirs.find(
        (d) => sim.getDepartures(selectedLineId, d.id, gameTimeSeconds).length > 0
      );
      selectedDirId = dirWithDepartures ? dirWithDepartures.id : availDirs[0].id;
    }
  }

  function buildBoardStateKey(departures) {
    return `${sim.currentStation}_${selectedLineId}_${selectedDirId}_` + departures.map((d) => d.boardState).join(",");
  }

  function refreshStationBoard() {
    syncSelectionState();
    setOutsideGateState(isOutsideGate);
    if (isOutsideGate) {
      return;
    }
    const availLines = sim.getAvailableLinesAtCurrentStation();
    const availDirs = selectedLineId ? sim.getAvailableDirections(selectedLineId) : [];
    ui.renderSelectors(
      availLines,
      selectedLineId,
      availDirs,
      selectedDirId,
      (lineId) => {
        selectedLineId = lineId;
        selectedDirId = null;
        refreshStationBoard();
      },
      (dirId) => {
        selectedDirId = dirId;
        refreshStationBoard();
      }
    );
    const departures = selectedLineId && selectedDirId
      ? sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds)
      : [];
    lastRenderedStateKey = buildBoardStateKey(departures);
    ui.renderTimetable(sim.currentStation, departures, (trainId, stopIndex) => {
      const boarded = sim.boardTrain(selectedLineId, selectedDirId, trainId, gameTimeSeconds, stopIndex);
      if (boarded) {
        setOutsideGateState(false);
        ui.hideTimetable();
        const originText = boarded.train.origin ? `${boarded.train.origin}始発 ` : "";
        ui.setAnnouncement(`${boarded.line.name} ${boarded.train.type} ${originText}${boarded.train.destination}行に乗車しました。${boarded.stop.departure}の発車までお待ちください。`);
      }
    });
  }

  // 元気・健康度・満腹度・疲労のリアルタイム更新
  function updateJourneyCondition(seconds, deltaDistanceKm, onTrain, vehicleProfile) {
    const minutes = Math.max(0, seconds) / 60;
    const hours = minutes / 60;
    const distance = Math.max(0, deltaDistanceKm);
    if (hours <= 0 && distance <= 0) return;

    const hourOfDay = (((gameTimeSeconds % 86400) + 86400) % 86400) / 3600;
    const isLateNight = hourOfDay >= 23 || hourOfDay < 5;
    const isEveningNight = hourOfDay >= 21 || hourOfDay < 6;

    // 満腹度の減少
    if (hours > 0) {
      journey.satiety = Math.max(0, journey.satiety - hours * 15);
    }

    // 健康度は常に減少（夜はさらに減少が激しくなる）
    if (hours > 0) {
      let healthDrainPerHour = isLateNight ? 4.4 : isEveningNight ? 2.8 : 1.4;
      if (journey.satiety <= 15) healthDrainPerHour += 1.5;
      if (journey.energy <= 15) healthDrainPerHour += 1.5;
      if (journey.fatigue >= 80) healthDrainPerHour += 1.0;
      journey.health = Math.max(0, journey.health - hours * healthDrainPerHour);
    }

    const isHungry = journey.satiety <= 30;
    const isStarving = journey.satiety <= 10;
    const isWellFed = journey.satiety >= 70;
    const lowHealthMult = journey.health < 20 ? 1.7 : journey.health < 45 ? 1.35 : 1.0;
    const nightEnergyMult = isLateNight ? 1.8 : isEveningNight ? 1.35 : 1.0;

    if (onTrain) {
      // 乗車中は距離＆時間経過で元気が激しく減る
      const hungerDrainMultiplier = isStarving ? 1.75 : isHungry ? 1.35 : 1.0;
      const distDrain = distance * vehicleProfile.energyDrainPerKm * 2.2 * hungerDrainMultiplier * nightEnergyMult * lowHealthMult;
      const timeDrain = hours * 6.5 * nightEnergyMult * lowHealthMult;
      journey.energy = Math.max(0, journey.energy - distDrain - timeDrain);
      journey.fatigue = Math.min(100, journey.fatigue + distance * vehicleProfile.fatigueGainPerKm * 1.25 + hours * 2.5);
      journey.fulfillment = Math.min(100, journey.fulfillment + distance * vehicleProfile.fulfillmentGainPerKm);
    } else {
      // 駅ホーム・改札外待機中：休まず起きていると少しずつ元気が減る（夜は減りやすい）
      const recovery = vehicleProfile.stationRestMultiplier;
      if (isLateNight || isEveningNight) {
        journey.energy = Math.max(0, journey.energy - hours * 7.5 * lowHealthMult);
      } else if (isStarving) {
        journey.energy = Math.max(0, journey.energy - hours * 6.0 * lowHealthMult);
      } else if (isHungry) {
        journey.energy = Math.max(0, journey.energy - hours * 2.5 * lowHealthMult);
      } else {
        const fedBonus = isWellFed ? 0.6 : 1.0;
        journey.energy = Math.max(0, journey.energy - hours * 1.8 * fedBonus * lowHealthMult);
      }
      journey.fatigue = Math.max(0, journey.fatigue - minutes * 0.08 * recovery);
    }

    syncExtraMetricsUI();
  }

  function recordStationVisit(stationName, fulfillmentBonus = 0) {
    if (!stationName || journey.visitedStations.has(stationName)) return;
    journey.visitedStations.add(stationName);
    journey.fulfillment = Math.min(100, journey.fulfillment + 8 + Math.max(0, Number(fulfillmentBonus) || 0));
    if (!checkJourneyAchievements()) {
      showJourneyNotice(
        "🚉 新しい駅に到達",
        stationName + "駅に初到達！",
        "この駅を旅の記録に追加しました。次の駅ではどんな景色に出会えるでしょうか。",
        "訪問駅 +1"
      );
    }
  }

  document.getElementById("btn-exit-gate")?.addEventListener("click", () => {
    setOutsideGateState(true);
    document.getElementById("outside-result-area")?.classList.add("hidden");
    ui.setAnnouncement(`${sim.currentStation}駅の改札を出ました（天気：${WEATHER_LABELS[currentWeather]}）。発車時刻前に改札へお戻りください。`);
  });

  document.getElementById("btn-enter-gate")?.addEventListener("click", () => {
    setOutsideGateState(false);
    refreshStationBoard();
    ui.setAnnouncement(`${sim.currentStation}駅の改札に入りました。`);
  });

  const outsideActionSounds = {
    stamp: "stamp",
    eat_meal: "meal",
    eat_ekiben: "meal",
    rest: "rest",
    photo: "camera",
    souvenir: "purchase",
    hotel: "hotel"
  };
  document.querySelectorAll("[data-outside-action]").forEach((btn) => {
    btn.dataset.sound = outsideActionSounds[btn.dataset.outsideAction] || "ui";
    btn.addEventListener("click", () => {
      performOutsideAction(btn.dataset.outsideAction);
    });
  });

  let activeWalkView = null;
  const walkPanel = document.getElementById("walk-panel");
  const walkStatus = document.getElementById("walk-position-status");
  const walkContainer = document.getElementById("walk-3d-view");
  function findCurrentStationCoordinates() {
    for (const line of Object.values(stationCoordinateData.lines || {})) {
      const station = (line.stations || []).find((item) => item.name === sim.currentStation && Number.isFinite(item.lat) && Number.isFinite(item.lng));
      if (station) return { lat: station.lat, lng: station.lng };
    }
    return null;
  }
  async function openWalkMode() {
    if (!isOutsideGate || sim.mode !== "station") return;
    document.getElementById("outside-result-area")?.classList.add("hidden");
    document.querySelector(".outside-actions-grid")?.classList.add("hidden");
    document.querySelector(".walk-launch-card")?.classList.add("hidden");
    walkPanel?.classList.remove("hidden");
    document.getElementById("walk-station-title").textContent = sim.currentStation + "駅周辺";
    if (activeWalkView) { activeWalkView.destroy(); activeWalkView = null; }
    if (walkContainer) walkContainer.innerHTML = "";
    try {
      activeWalkView = await createWalkView(
        walkContainer,
        sim.currentStation,
        findCurrentStationCoordinates(),
        (message) => { if (walkStatus) walkStatus.textContent = message; },
        () => {
          closeWalkMode();
          setOutsideGateState(false);
          document.getElementById("outside-result-area")?.classList.add("hidden");
        }
      );
    } catch (error) {
      if (walkStatus) walkStatus.textContent = error.message || "3D地図を表示できませんでした";
      console.error("徒歩モードの初期化に失敗しました", error);
    }
  }
  function closeWalkMode() {
    if (activeWalkView) { activeWalkView.destroy(); activeWalkView = null; }
    walkPanel?.classList.add("hidden");
    document.querySelector(".outside-actions-grid")?.classList.remove("hidden");
    document.querySelector(".walk-launch-card")?.classList.remove("hidden");
  }
  document.getElementById("btn-start-walk")?.addEventListener("click", openWalkMode);
  document.getElementById("btn-close-walk")?.addEventListener("click", closeWalkMode);
  document.getElementById("btn-walk-return-gate")?.addEventListener("click", closeWalkMode);
  document.querySelectorAll("[data-walk-move]").forEach((button) => button.addEventListener("click", () => activeWalkView?.move(button.dataset.walkMove)));

  document.getElementById("btn-open-stamp-book")?.addEventListener("click", () => {
    renderCollectionBook();
    document.getElementById("stamp-book-modal")?.classList.remove("hidden");
  });

  document.getElementById("btn-close-stamp-book")?.addEventListener("click", () => {
    document.getElementById("stamp-book-modal")?.classList.add("hidden");
  });

  ui.bindTimeScale((scale) => {
    timeScale = scale;
  });

  ui.bindSkip(() => {
    const targetSec = sim.getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId);
    if (targetSec !== null && targetSec > gameTimeSeconds) {
      if (sim.mode === "station") {
        gameTimeSeconds = targetSec;
      } else {
        gameTimeSeconds = Math.max(gameTimeSeconds, targetSec - 2);
      }
      lastRenderedStateKey = "";
    }
  });

  ui.bindRest(() => {
    if (sim.mode !== "station") return;
    gameTimeSeconds += 30 * 60;
    lastConditionTime = gameTimeSeconds;
    journey.energy = Math.min(100, journey.energy + 18);
    journey.health = Math.min(100, journey.health + 2);
    journey.fatigue = Math.max(0, journey.fatigue - 16);
    journey.satiety = Math.max(0, journey.satiety - 7);
    syncExtraMetricsUI();
    lastRenderedStateKey = "";
    refreshStationBoard();
    ui.setAnnouncement("駅で30分休憩しました。元気が少し戻り、疲労が和らぎました。");
  });

  ui.bindChoice(
    () => {
      sim.stayOnTrain(gameTimeSeconds);
      ui.hideChoicePanel();
      const nextStop = sim.getNextStop(sim.activeTrain, sim.stopIndex);
      ui.setAnnouncement(
        nextStop
          ? `そのまま乗車します。次は ${nextStop.name} に停まります。`
          : "この列車は終点に到着しました。"
      );
    },
    () => {
      const stationName = sim.currentStation;
      lastRideProfile = sim.getVehicleConditionProfile();
      sim.alightTrain();
      setOutsideGateState(false);
      recordStationVisit(stationName, lastRideProfile.stationFulfillmentBonus);
      ui.hideChoicePanel();
      lastRenderedStateKey = "";
      ui.setAnnouncement(`${stationName}駅で下車しました。路線と方面を選んで乗り換えてください。`);
      refreshStationBoard();
    }
  );

  ui.bindReset(() => {
    sim.reset();
    gameTimeSeconds = initialGameTimeSeconds;
    lastResetServiceDay = Math.floor(gameTimeSeconds / 86400);
    lastConditionTime = gameTimeSeconds;
    startCalendarDate = createRandomStartDate();
    currentCalendarDate = getCalendarDate(startCalendarDate, 0);
    sim.setServiceDate(currentCalendarDate.yearOffset, currentCalendarDate.dayOfYear, true);
    dailyWeatherSchedule = createDailyWeatherSchedule(currentCalendarDate.month, isSnowyRegion(sim.currentStation, ""));
    currentWeather = getWeatherAtTime(dailyWeatherSchedule, gameTimeSeconds);
    applyWeatherVisuals(currentWeather);
    lastAppliedAtmoKey = "";
    updateSceneryAtmosphere(gameTimeSeconds, currentWeather);

    journey.energy = 100;
    journey.health = 100;
    journey.satiety = 80;
    journey.fatigue = 0;
    journey.fulfillment = 0;
    journey.distanceKm = 0;
    journey.visitedStations = new Set([sim.initialStation]);
    journey.discoveries.clear();
    journey.achievements.clear();
    syncAchievementCount();
    rideTimeSinceLastDiscovery = 0;
    nextDiscoveryInterval = (7 + Math.random() * 8) * 60;
    syncDiscoveryCount();
    journeyEventEl?.classList.add("hidden");
    syncExtraMetricsUI();
    collectedStamps.clear();
    collectedPhotos.length = 0;
    collectedSouvenirs.length = 0;
    renderCollectionBook();
    lastRideProfile = sim.getVehicleConditionProfile();
    lastRenderedStateKey = "";
    selectedLineId = null;
    selectedDirId = null;
    setOutsideGateState(false);
    ui.hideChoicePanel();
    ui.setAnnouncement(`路線と方面を選び、ホームに入線している列車に乗車してください（本日の天気：${WEATHER_LABELS[currentWeather]}）。`);
    refreshStationBoard();
  });

  refreshStationBoard();
  let lastTime = performance.now();

  function gameLoop(now) {
    const deltaTime = (now - lastTime) / 1000;
    lastTime = now;
    const gameDeltaSeconds = sim.mode !== "arrived_choice" ? deltaTime * timeScale : 0;
    gameTimeSeconds += gameDeltaSeconds;

    checkDayAndWeatherTransition(true);
    updateSceneryAtmosphere(gameTimeSeconds, currentWeather);

    const wasOnTrain = sim.mode !== "station";
    const previousRemainingDistance = sim.remainingDistance;
    const vehicleProfile = wasOnTrain ? sim.getVehicleConditionProfile() : lastRideProfile;
    if (wasOnTrain) lastRideProfile = vehicleProfile;
    const event = sim.update(gameTimeSeconds, gameDeltaSeconds);
    const deltaDistanceKm = Math.max(0, previousRemainingDistance - sim.remainingDistance);
    updateJourneyCondition(gameTimeSeconds - lastConditionTime, deltaDistanceKm, wasOnTrain, vehicleProfile);
    journey.distanceKm += deltaDistanceKm;
    checkJourneyAchievements();
    lastConditionTime = gameTimeSeconds;
    if (event) {
      if (event.type === "depart") {
        sound.play("depart");
        ui.setAnnouncement(`${event.station.name}を発車しました。次は ${event.nextStation.name}（${event.nextStation.arrival}着）です。`);
      } else if (event.type === "pass") {
        sound.play("pass");
        ui.setAnnouncement(`${event.stationName}駅を通過しました。`);
      } else if (event.type === "arrive") {
        recordStationVisit(event.station.name, event.fulfillmentBonus);
        sound.play("arrive");
        ui.showChoicePanel(event.station.name, event.station.departure);
        ui.setAnnouncement(`${event.station.name}駅に到着しました。降りるか乗り続けるか選択してください。`);
      } else if (event.type === "terminal") {
        sound.play("arrive");
        setOutsideGateState(false);
        recordStationVisit(event.station.name, event.fulfillmentBonus);
        lastRenderedStateKey = "";
        ui.setAnnouncement(`終点、${event.station.name}駅に到着しました。乗り換える場合は路線と方面から選択してください。`);
        refreshStationBoard();
      }
    }

    if (sim.mode === "station" && selectedLineId && selectedDirId && !isOutsideGate) {
      const deps = sim.getDepartures(selectedLineId, selectedDirId, gameTimeSeconds);
      const stateKey = buildBoardStateKey(deps);
      if (stateKey !== lastRenderedStateKey) {
        refreshStationBoard();
      }
    }

    const gateControls = document.getElementById("station-gate-controls");
    if (gateControls) {
      gateControls.classList.toggle("hidden", sim.mode !== "station");
    }

    const formattedTime = formatSecondsToTime(gameTimeSeconds);
    if (hudTimeEl) hudTimeEl.textContent = formattedTime;
    if (hudStationEl) {
      hudStationEl.textContent = sim.mode === "station"
        ? (isOutsideGate ? `${sim.currentStation}駅前` : `${sim.currentStation}駅`)
        : "走行中";
    }

    const env = sim.getEnvironmentContext(selectedLineId);
    const stationTrain = sim.getStationTrainVisualState(gameTimeSeconds, selectedLineId, selectedDirId);
    scenery.update(sim.currentSpeed, gameDeltaSeconds, env, stationTrain);
    sound.setTrainRunning(
      sim.mode === "running" && timeScale > 0,
      sim.currentSpeed,
      Boolean(sceneryEl?.classList.contains("is-in-tunnel"))
    );
    updateJourneyMap();
    maybeTriggerWindowDiscovery(env, gameDeltaSeconds);
    syncWeatherBadges(currentWeather);
    const canSkip = sim.getNextTargetTime(gameTimeSeconds, selectedLineId, selectedDirId) !== null && sim.mode !== "arrived_choice";
    const signboardInfo = sim.getStationSignboardInfo(selectedLineId, selectedDirId);
    const trainStopsInfo = sim.activeTrain && sim.mode !== "station" ? {
      trainId: sim.activeTrain.id || `${sim.activeTrain.origin || ""}|${sim.activeTrain.destination || ""}|${sim.activeTrain.stops?.[0]?.departure || ""}`,
      lineName: sim.activeLine?.name || "",
      trainLabel: `${sim.activeTrain.type || "列車"}${sim.activeTrain.destination ? `・${sim.activeTrain.destination}行` : ""}`,
      stops: (() => {
        const allStops = sim.activeTrain.stops || [];
        const lapCount = Math.max(1, Number(sim.activeTrain.circularLapStationCount) || allStops.length);
        return sim.activeTrain.finiteCircularRoute ? allStops.slice(0, Math.min(allStops.length, lapCount + 1)) : allStops;
      })(),
      currentIndex: sim.activeTrain.finiteCircularRoute
        ? sim.stopIndex % Math.max(1, Number(sim.activeTrain.circularLapStationCount) || sim.activeTrain.stops.length)
        : sim.stopIndex,
      nextIndex: (() => {
        const next = sim.getNextStopIndex(sim.activeTrain, sim.stopIndex);
        if (next < 0) return -1;
        return sim.activeTrain.finiteCircularRoute
          ? next % Math.max(1, Number(sim.activeTrain.circularLapStationCount) || sim.activeTrain.stops.length)
          : next;
      })(),
      mode: sim.mode,
      circular: sim.isCircularTrain(sim.activeTrain) || sim.isFiniteCircularLoop(sim.activeTrain),
      loopCount: sim.activeLoopCount || 0
    } : null;
    ui.update(
      sim.getStatus(),
      formattedTime,
      canSkip,
      signboardInfo,
      Math.floor(gameTimeSeconds / 86400) + 1,
      {
        energy: journey.energy,
        fatigue: journey.fatigue,
        fulfillment: journey.fulfillment,
        visits: journey.visitedStations.size,
        distanceKm: journey.distanceKm,
        vehicleType: vehicleProfile.vehicleType,
        onTrain: wasOnTrain
      },
      sim.mode === "station",
      trainStopsInfo
    );
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
}
init();