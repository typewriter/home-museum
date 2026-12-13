import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, displayTitle, lifeSpan, sourceNames, type Kind, type RoomResp, type Work } from "../shared/api";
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

// rooms は展示室のデータの先読みと使い回し。前後の作品を先に取っておき、
// 切り替えたときに API の往復を待たないようにする。古いものから捨てる。
const rooms = new Map<string, Promise<RoomResp>>();
const roomsMax = 30;

function loadRoom(kind: Kind, key: string, n: number): Promise<RoomResp> {
  const k = `${kind}/${key}/${n}`;
  let p = rooms.get(k);
  if (!p) {
    p = api.room(kind, key, n);
    p.catch(() => rooms.delete(k));
    rooms.set(k, p);
    if (rooms.size > roomsMax) rooms.delete(rooms.keys().next().value!);
  }
  return p;
}

// スワイプの手応え。指が動いた向きを決めるまでの遊び、次へ進むと判定する距離、
// 端 (最初・最後の作品) で指の動きに付いていく割合、画面の外へ滑らせる時間。
const swipeSlop = 8;
const swipeMin = 80;
const edgeResistance = 0.25;
const leaveMs = 180;

// 上の帯 (戻る・現在位置) を明るくしておく時間。普段は作品に目が行くよう暗くしておき、
// 開いた直後と、一番上までスクロールして戻ったときだけ、操作できる場所に気づかせる。
const barLitMs = 3000;

// Room は展示室。暗い部屋に 1 作品ずつ掛け、下にキャプション板を貼る。
export function Room({ kind, exKey, n }: Props) {
  const st = useFetch(() => loadRoom(kind, exKey, n), [kind, exKey, n]);
  const data = st.status === "ok" ? st.data : undefined;
  useTitle(data ? `${displayTitle(data.room.work)} — ${data.exhibition.title}` : undefined);

  const base = path(prefix(kind), exKey);
  const total = data?.exhibition.total ?? 0;
  // 作品ごとの URL は残すが、矢印での移動は履歴を積まない。戻るで入口に帰れるように。
  const roomRef = useRef<HTMLDivElement>(null);
  // 作品と解説カードの横のずれ (--drag)。指に付いていく間は毎回描き直さないよう、
  // React の状態ではなく CSS 変数を直接書き換える。settle は元の位置へ戻るなどの動き。
  const setDrag = (px: number, settle: boolean) => {
    const el = roomRef.current;
    if (!el) return;
    el.classList.toggle("settling", settle);
    el.style.setProperty("--drag", `${px}px`);
  };
  // 切り替えた向き。次の作品をその向きから滑り込ませる。
  const [enter, setEnter] = useState<"next" | "prev" | null>(null);
  const go = (to: number) => {
    if (to < 1 || to > total) return;
    setEnter(to > n ? "next" : "prev");
    // 次の作品が出るまで前の作品を隠す。React の描き直しを待たずにすぐ効かせる
    if (roomRef.current) roomRef.current.dataset.switching = "";
    navigate(`${base}/${to}`, { replace: true });
  };

  // 次の作品のデータが届いたら、ずれを戻して見せる (新しい作品は CSS の animation で入る)
  const shownN = data?.room.n;
  useLayoutEffect(() => {
    if (shownN !== n) return;
    setDrag(0, false);
    if (roomRef.current) delete roomRef.current.dataset.switching;
  }, [shownN, n]);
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

  const [barLit, setBarLit] = useState(true);
  useEffect(() => {
    let timer = window.setTimeout(() => setBarLit(false), barLitMs);
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y <= 0 && last > 0) {
        setBarLit(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setBarLit(false), barLitMs);
      }
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (!data) return;
    if (data.room.next_id != null) {
      preload(data.room.next_id, 1600);
      loadRoom(kind, exKey, data.room.n + 1).catch(() => {});
    }
    if (data.room.prev_id != null) {
      preload(data.room.prev_id, 1600);
      loadRoom(kind, exKey, data.room.n - 1).catch(() => {});
    }
  }, [data, kind, exKey]);

  // スワイプ: 指に作品と解説カードを付いていかせ、離したときに次へ進むか元へ戻すかを決める。
  // 縦に動かし始めたら画面のスクロールに任せる。2 本指 (拡大) では何もしない。
  const touch = useRef<{ x: number; y: number; dx: number; axis: "x" | "y" | null } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      touch.current = null;
      return;
    }
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, dx: 0, axis: null };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = touch.current;
    if (!d) return;
    if (e.touches.length !== 1) {
      touch.current = null;
      setDrag(0, true);
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - d.x;
    const dy = t.clientY - d.y;
    if (!d.axis) {
      if (Math.abs(dx) < swipeSlop && Math.abs(dy) < swipeSlop) return;
      d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (d.axis !== "x") return;
    // 端ではこの先が無いことを、指に少しだけ付いていって戻ることで伝える
    const blocked = (dx > 0 && n <= 1) || (dx < 0 && n >= total);
    d.dx = blocked ? dx * edgeResistance : dx;
    setDrag(d.dx, false);
  };
  const onTouchEnd = () => {
    const d = touch.current;
    touch.current = null;
    if (!d || d.axis !== "x") return;
    const to = d.dx < 0 ? n + 1 : n - 1;
    if (Math.abs(d.dx) < swipeMin || to < 1 || to > total) {
      setDrag(0, true);
      return;
    }
    setDrag(d.dx < 0 ? -window.innerWidth : window.innerWidth, true);
    window.setTimeout(() => goRef.current.go(to), leaveMs);
  };

  if (st.status === "notfound") return <NotFoundPage />;

  return (
    <div
      ref={roomRef}
      className="room"
      data-enter={enter ?? undefined}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div className="room-stage">
      <header className={barLit ? "room-bar lit" : "room-bar"}>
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
      {data && <Label key={data.room.work.id} work={data.room.work} />}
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
