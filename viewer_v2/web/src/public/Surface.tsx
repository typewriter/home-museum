// 展示室の作品に、支持体 (何に描いたか) らしい厚みを付ける。
// 館の「素材・技法」は言語も書き方もばらばらなので、キーワードの一致だけで大まかに分ける。
// 取り違えても見た目が少し変わるだけなので、正確さより簡素さを取る。

export type Surface = "canvas" | "panel" | "paper" | "silk" | "photo" | "none";

const photo = ["photograph", "albumen", "albuminé", "gelatin", "gélatino", "tirage", "negative", "négatif",
  "daguerr", "platinum print", "cyanotype", "aristotyp", "baryta", "foto"];
const oil = ["oil", "huile", "olieverf"];
const canvas = ["canvas", "toile", "doek", "linen", "fabric"];
const panel = ["panel", "wood", "bois", "paneel", "copper", "cuivre"];
const silk = ["silk", "soie", "zijde"];
const paper = [
  // 版画・印刷物
  "woodblock", "woodcut", "houtsnede", "etching", "eau-forte", "engraving", "gravure", "burin", "lithogra",
  "aquatint", "mezzotint", "drypoint", "pointe sèche", "screenprint", "estampe", "typograph", "print",
  // 素描・水彩・パステル
  "watercolo", "aquarelle", "waterverf", "pastel", "chalk", "craie", "graphite", "pencil", "crayon",
  "charcoal", "fusain", "ink", "encre", "inkt", "sanguine", "gouache",
  // 紙そのもの
  "paper", "papier", "carton", "cardboard", "karton", "vellum", "parchment",
];

const has = (t: string, words: string[]) => words.some((w) => t.includes(w));

export function surfaceOf(medium?: string): Surface {
  const t = (medium ?? "").toLowerCase();
  if (!t) return "none";
  if (has(t, photo)) return "photo";
  if (has(t, oil) || t.includes("acrylic")) return has(t, panel) && !has(t, canvas) ? "panel" : "canvas";
  if (t.includes("tempera") || t.includes("fresco") || t.includes("fresque")) return "panel";
  if (has(t, silk)) return "silk";
  if (has(t, paper)) return "paper";
  if (has(t, canvas)) return "canvas";
  return "none"; // 彫刻・陶磁・金工など。作品を撮った写真なので、厚みを足すとかえって不自然になる
}
