import { useEffect, useRef, useState } from "react";
import { api, displayTitle, lifeSpan, sourceNames, type Kind, type Work } from "../shared/api";
import { Artwork, preload } from "../shared/Artwork";
import { Phrases } from "../shared/Phrases";
import { navigate, path } from "../shared/router";
import { useTitle } from "../shared/title";
import { useFetch } from "../shared/useFetch";
import { prefix } from "./Entrance";
import { NotFoundPage } from "./NotFoundPage";
import { surfaceOf } from "./Surface";

interface Props {
  kind: Kind;
  exKey: string;
  n: number;
}

const catalogPer = 60; // internal/web/api_public.go の catalogPer

// Room は展示室。暗い部屋に 1 作品ずつ掛け、下にキャプション板を貼る。
export function Room({ kind, exKey, n }: Props) {
  const st = useFetch(() => api.room(kind, exKey, n), [kind, exKey, n]);
  const data = st.status === "ok" ? st.data : undefined;
  useTitle(data ? `${displayTitle(data.room.work)} — ${data.exhibition.title}` : undefined);

  const base = path(prefix(kind), exKey);
  const total = data?.exhibition.total ?? 0;
  // 作品ごとの URL は残すが、矢印での移動は履歴を積まない。戻るで入口に帰れるように。
  const go = (to: number) => {
    if (to >= 1 && to <= total) navigate(`${base}/${to}`, { replace: true });
  };
  const exit = () => navigate(`${base}?page=${Math.ceil(n / catalogPer)}`);

  const goRef = useRef({ go, n });
  goRef.current = { go, n };

  // Esc は拾わない。ブラウザの全画面表示の解除 (Chrome on Windows など) を奪ってしまう。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const { go, n } = goRef.current;
      if (e.key === "ArrowRight") go(n + 1);
      else if (e.key === "ArrowLeft") go(n - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!data) return;
    if (data.room.next_id != null) preload(data.room.next_id, 1600);
    if (data.room.prev_id != null) preload(data.room.prev_id, 1600);
  }, [data]);

  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? n + 1 : n - 1);
  };

  if (st.status === "notfound") return <NotFoundPage />;

  return (
    <div className="room" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="room-stage">
      <header className="room-bar">
        <button className="room-exit" onClick={exit}>
          ← 戻る
        </button>
        <span className="room-count">{data ? `${n} / ${total}` : ""}</span>
      </header>

      <div className="room-wall">
        <Hint />
        {n > 1 && (
          <button className="room-arrow prev" aria-label="前の作品" onClick={() => go(n - 1)}>
            ‹
          </button>
        )}
        {data && (
          <Artwork
            key={data.room.work.id}
            id={data.room.work.id}
            width={1600}
            alt={displayTitle(data.room.work)}
            className={`room-artwork surface-${surfaceOf(data.room.work.medium)}`}
            eager
          />
        )}
        {data && n < total && (
          <button className="room-arrow next" aria-label="次の作品" onClick={() => go(n + 1)}>
            ›
          </button>
        )}
      </div>
      {data && <Label work={data.room.work} />}
      </div>

      {data && <Caption work={data.room.work} />}
      {st.status === "error" && <p className="caption muted">読み込めませんでした。</p>}
    </div>
  );
}

function Caption({ work: w }: { work: Work }) {
  const facts: [string, string | undefined][] = [
    ["素材・技法", w.medium],
    ["寸法", w.dimensions],
    ["所蔵", w.credit],
  ];
  return (
    <section className="caption">
      <dl className="caption-facts">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {w.description && (
        <details className="caption-description">
          <summary>解説 (所蔵館による)</summary>
          <p>
            <Phrases text={w.description} />
          </p>
        </details>
      )}
      <p className="caption-source">
        <a href={w.source_url} target="_blank" rel="noopener noreferrer" className="text-link">
          {sourceNames[w.source] ?? w.source}の作品詳細ページへ ↗
        </a>
      </p>
    </section>
  );
}

// Label は美術館で作品の下の壁に貼るキャプション板。和名で作品名・制作年・作者・生没年を、
// 罫線の下に原題と作者の原語表記を載せる。素材や寸法はスクロールした先の説明に残す。
function Label({ work: w }: { work: Work }) {
  const artists = w.artists ?? [];
  const original = [w.title_ja ? w.title : "", artists.filter((a) => a.name_ja).map((a) => a.display_name).join(", ")];
  return (
    <div className="room-label">
      <h1 className="room-label-title">
        <Phrases text={displayTitle(w)} />
      </h1>
      {w.date && <p>{w.date}</p>}
      {artists.length > 0
        ? artists.map((a) => (
            <div key={a.person_key} className="room-label-artist">
              <p className="room-label-name">
                <Phrases text={a.name_ja || a.display_name} />
              </p>
              {lifeSpan(a) && <p>{lifeSpan(a)}</p>}
            </div>
          ))
        : w.artist && (
            <p className="room-label-artist room-label-name">
              <Phrases text={w.artist} />
            </p>
          )}
      {original.some(Boolean) && (
        <div className="room-label-original">
          {original.filter(Boolean).map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      )}
    </div>
  );
}

// Hint は展示室に入ったときに一度だけ操作を教える。Room は作品を移っても
// 作り直されないので、矢印で進むたびには出ない。
function Hint() {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <p className="room-hint" role="status" onAnimationEnd={() => setShown(false)}>
      ← → キー、またはスワイプで移動
    </p>
  );
}
