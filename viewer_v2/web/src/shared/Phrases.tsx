import { Parser, jaModel } from "budoux";
import { Fragment, useMemo } from "react";

// 和文を文節の途中で折り返さないための部品。CSS の word-break: auto-phrase は
// 中身が同じ BudouX だが Chromium にしか無く、閲覧の多い iOS Safari で効かない。
// loadDefaultJapaneseParser は HTML 処理と他言語のモデルまで引き込むので使わない。
const parser = new Parser(jaModel);

// 文節の境目に <wbr> を入れ、それ以外の位置では .phrases (keep-all) で折り返させない。
// 欧文だけの文字列は 1 つの塊のまま返るので、空白での折り返しはそのまま残る。
export function Phrases({ text }: { text: string }) {
  const chunks = useMemo(() => parser.parse(text), [text]);
  return (
    <span className="phrases">
      {chunks.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {c}
        </Fragment>
      ))}
    </span>
  );
}
