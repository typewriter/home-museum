import { useEffect, useRef, useState } from "react";
import { Link } from "../shared/router";

// トップへの戻り道はサイト名のリンクだけにする。固定ヘッダーを 1 行で済ませるため。
// sticky を付けたページでは、ヘッダーを画面上部に留める。
// reveal を付けたページ (トップ) では、さらにサイト名をページの見出し (main の h1) が
// 画面の上へ流れてから出す。トップでは見出しがサイト名なので、二重に並べないため。
export function Header({ sticky, reveal }: { sticky?: boolean; reveal?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [shown, setShown] = useState(!reveal);
  const fixed = sticky || reveal;

  useEffect(() => {
    if (!fixed) return;
    const update = () => {
      setScrolled(window.scrollY > 0);
      if (!reveal) return;
      const h1 = document.querySelector("main h1");
      const bottom = ref.current?.getBoundingClientRect().bottom ?? 0;
      setShown(h1 ? h1.getBoundingClientRect().bottom < bottom : window.scrollY > 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [fixed, reveal]);

  const cls = ["site-header", fixed && "sticky", scrolled && "scrolled", !shown && "name-hidden"]
    .filter(Boolean)
    .join(" ");
  return (
    <header ref={ref} className={cls}>
      <div className="container">
        <Link to="/" className="site-name">
          おうちの美術館
        </Link>
      </div>
    </header>
  );
}

// Footer は 10% の強調色 (濃いグレー) の帯。ページの終わりを締める。
export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-notes">
          <p>本サービスは、自由に利用できるパブリックドメインの作品を用いています。</p>
          <p>作品名には機械翻訳を用いており、不正確な場合があります。</p>
          <p>
            Developer: たいぷらいた～ （
            <a href="https://www.nyamikan.net/" target="_blank" rel="noopener noreferrer" className="text-link">
              にゃみかん (nyamikan.net)
            </a>
            ）
          </p>
        </div>
      </div>
    </footer>
  );
}

// SectionHeading は全ページで同じ見出しの形を繰り返すためのもの (英字の小見出し + 和文)。
export function SectionHeading({ en, center, children }: { en: string; center?: boolean; children: React.ReactNode }) {
  return (
    <h2 className={center ? "section-heading center" : "section-heading"}>
      <span className="eyebrow">{en}</span>
      {children}
    </h2>
  );
}
