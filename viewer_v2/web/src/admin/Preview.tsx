import { useEffect, useRef, useState } from "react";
import { Artwork } from "../shared/Artwork";

interface Props {
  id: number;
  caption: string;
  className: string; // サムネの見た目 (admin-thumb / member-thumb)
}

// PreviewThumb は 400px のサムネを出し、クリックで 1600px 版を <dialog> で開く。
// 1600px は 400px と同じ取得で作られるので、サムネが出ていれば普通は揃っている。
// まだなら Artwork が取得待ちの表示を出す。
export function PreviewThumb({ id, caption, className }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="thumb-button"
        onClick={() => setOpen(true)}
        aria-label={`${caption} を拡大して見る`}
        title="クリックで拡大"
      >
        <Artwork id={id} width={400} alt="" className={className} base="/api/admin/img" />
      </button>
      {open && (
        <dialog
          ref={ref}
          className="preview"
          onClose={() => setOpen(false)}
          // 絵の外 (背景) を押したら閉じる。dialog 自体へのクリックが背景のクリック。
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
        >
          <Artwork id={id} width={1600} alt={caption} className="preview-image" base="/api/admin/img" eager />
          <div className="preview-bar">
            <span className="preview-caption">{caption}</span>
            <button type="button" onClick={() => ref.current?.close()}>
              閉じる
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
