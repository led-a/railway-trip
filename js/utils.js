const STATION_ROMAJI_MAP = {
  "東京": "Tokyo",
  "新橋": "Shimbashi",
  "品川": "Shinagawa",
  "川崎": "Kawasaki",
  "横浜": "Yokohama",
  "戸塚": "Totsuka",
  "大船": "Ofuna",
  "藤沢": "Fujisawa",
  "辻堂": "Tsujido",
  "茅ケ崎": "Chigasaki",
  "平塚": "Hiratsuka",
  "大磯": "Oiso",
  "二宮": "Ninomiya",
  "国府津": "Kozu",
  "鴨宮": "Kamonomiya",
  "小田原": "Odawara",
  "早川": "Hayakawa",
  "根府川": "Nebukawa",
  "真鶴": "Manazuru",
  "湯河原": "Yugawara",
  "熱海": "Atami",
  "函南": "Kannami",
  "三島": "Mishima",
  "沼津": "Numazu",
  "鎌倉": "Kamakura",
  "北鎌倉": "Kita-Kamakura",
  "逗子": "Zushi",
  "東逗子": "Higashi-Zushi",
  "田浦": "Taura",
  "横須賀": "Yokosuka",
  "衣笠": "Kinugasa",
  "久里浜": "Kurihama",
  "上野": "Ueno",
  "尾久": "Oku",
  "赤羽": "Akabane",
  "浦和": "Urawa",
  "さいたま新都心": "Saitama-Shintoshin",
  "大宮": "Omiya",
  "土呂": "Toro",
  "東大宮": "Higashi-Omiya",
  "蓮田": "Hasuda",
  "白岡": "Shiraoka",
  "新白岡": "Shin-Shiraoka",
  "久喜": "Kuki",
  "東鷲宮": "Higashi-Washinomiya",
  "栗橋": "Kurihashi",
  "古河": "Koga",
  "野木": "Nogi",
  "間々田": "Mamada",
  "小山": "Oyama",
  "小金井": "Koganei",
  "自治医大": "Jichi-Idai",
  "石橋": "Ishibashi",
  "雀宮": "Suzumenomiya",
  "宇都宮": "Utsunomiya",
  "宮原": "Miyahara",
  "上尾": "Ageo",
  "北上尾": "Kita-Ageo",
  "桶川": "Okegawa",
  "北本": "Kitamoto",
  "鴻巣": "Konosu",
  "北鴻巣": "Kita-Konosu",
  "吹上": "Fukiage",
  "行田": "Gyoda",
  "熊谷": "Kumagaya",
  "籠原": "Kagohara",
  "深谷": "Fukaya",
  "岡部": "Okabe",
  "本庄": "Honjo",
  "神保原": "Jimbohara",
  "新町": "Shimmachi",
  "倉賀野": "Kuragano",
  "高崎": "Takasaki"
};

const LINE_COLOR_MAP = {
  "東海道本線": "#f68b1e",
  "東海道線": "#f68b1e",
  "宇都宮線": "#f68b1e",
  "高崎線": "#f68b1e",
  "上野東京ライン": "#f68b1e",
  "湘南新宿ライン": "#e21f26",
  "横須賀線": "#0067c0",
  "総武快速線": "#0067c0",
  "京浜東北線": "#00b2e5",
  "山手線": "#80c241",
  "中央線": "#f15a22",
  "常磐線": "#00b261"
};

export function parseTimeToSeconds(timeStr) {
  const [h, m, s] = timeStr.split(":").map(Number);
  return h * 3600 + m * 60 + (s || 0);
}

export function formatSecondsToTime(totalSeconds) {
  const sec = Math.floor(totalSeconds) % 86400;
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

export function normalizeStationName(name) {
  return name.replace(/ヶ/g, "ケ").trim();
}

export function getStationRomaji(name) {
  const clean = normalizeStationName(name).replace(/[－\-]+$/g, "");
  return STATION_ROMAJI_MAP[clean] || "";
}

export function getLineThemeColor(lineName) {
  if (!lineName) return "#6b8e78";
  for (const [key, color] of Object.entries(LINE_COLOR_MAP)) {
    if (lineName.includes(key) || key.includes(lineName)) {
      return color;
    }
  }
  return "#6b8e78";
}