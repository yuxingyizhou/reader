import type { Metadata } from 'next';
import Link from 'next/link';
import AboutContent from '@/components/about/AboutContent';
import styles from './about.module.css';

export const metadata: Metadata = {
  title: '关于朝生暮死 · 一间可以慢慢读书的书房',
  description: '了解 Reader 的私人书架、EPUB 共读、RSS 订阅和音频专栏，以及服务器版的技术与数据存储方式。',
};



export default function AboutPage() {
  return (
    <div className={`site ${styles.site}`}>
      <a className={styles.skip} href="#about-content">跳到正文</a>
      <header className={`site-header ${styles.header}`}>
        <Link className="brand" href="/" aria-label="朝生暮死，回到书房">
          <svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <path d="M17 30V17M17 21C7 22 5 13 7 8C15 8 19 14 17 21ZM18 17C17 7 24 3 30 5C31 13 25 18 18 17Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M18 28h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>朝生暮死<small>ZHAOSHENG MUSI</small></span>
        </Link>
        <nav aria-label="主导航">
          <Link href="/">回到书房</Link>
          <Link href="/bookshelf">我的书架</Link>
          <Link href="/about" aria-current="page">关于朝生暮死</Link>
        </nav>
      </header>

      <main id="about-content">
        <AboutContent />
      </main>

      <footer className={styles.footer}>
        <span>朝生暮死 · 给阅读留一点空间。</span>
        <a href="#about-content">回到页首 ↑</a>
      </footer>
    </div>
  );
}
