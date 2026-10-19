import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, BookOpen, Leaf } from 'lucide-react';
import styles from './about.module.css';

export const metadata: Metadata = {
  title: '关于纸间 · 一间可以慢慢读书的书房',
  description: '了解纸间现在能做什么、怎样开始一次阅读，以及我们准备往哪里走。',
};

const chapters = [
  ['purpose', '为什么做纸间'],
  ['features', '现在可以做什么'],
  ['timing', '计时是怎样记录的'],
  ['start', '第一次来，怎样开始'],
  ['privacy', '哪些会被别人看到'],
  ['next', '接下来，准备往哪里走'],
] as const;

export default function AboutPage() {
  return (
    <div className={`site ${styles.site}`}>
      <a className={styles.skip} href="#about-content">跳到正文</a>
      <header className={`site-header ${styles.header}`}>
        <Link className="brand" href="/" aria-label="纸间，回到书房">
          <svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <path d="M17 30V17M17 21C7 22 5 13 7 8C15 8 19 14 17 21ZM18 17C17 7 24 3 30 5C31 13 25 18 18 17Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M18 28h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>纸间<small>SHIJIAN</small></span>
        </Link>
        <nav aria-label="主导航">
          <Link href="/">回到书房</Link>
          <Link href="/bookshelf">我的书架</Link>
          <Link href="/about" aria-current="page">关于纸间</Link>
        </nav>
      </header>

      <main id="about-content">
        <div className={styles.intro}>
          <div className={styles.kicker}><Leaf size={15} aria-hidden="true" /> 关于纸间</div>
          <h1>把书读下去，<br />也把读过的时间留下来。</h1>
          <p>纸间是一间可以独处，也可以与人共读的书房。你可以拿着纸质书来，也可以在微信读书或其他软件里阅读。这里陪你坐一会儿，记下读过的时间，收好书架和后来想到的几句话。</p>
          <div className={styles.introLinks}>
            <Link href="/">去书房坐一会儿 <ArrowUpRight size={16} aria-hidden="true" /></Link>
            <a href="#start">先看看怎么用 <span aria-hidden="true">↓</span></a>
          </div>
          <span className={styles.edition}>2026 年 10 月 · 当前版本说明</span>
        </div>

        <div className={styles.layout}>
          <aside className={styles.contents}>
            <span className={styles.contentsTitle}>这一页</span>
            <nav aria-label="本页目录">
              {chapters.map(([id, title], index) => (
                <a href={`#${id}`} key={id}><span aria-hidden="true">0{index + 1}</span>{title}</a>
              ))}
            </nav>
          </aside>

          <article className={styles.article}>
            <section id="purpose" aria-labelledby="purpose-title">
              <div className={styles.chapterNumber}>01 / 初衷</div>
              <h2 id="purpose-title">为什么做纸间</h2>
              <p>我们想做的，是让阅读更容易持续下去。一本书读到一半，下次还能接着读；过了几个月，也能找到当时读过什么、留下过什么。</p>
              <p>有时候需要一个安静的地方，有时候想知道还有人和自己一起读。房间、音乐和琥珀，都是为了让这件事舒服一点。慢慢留下来的阅读记录和思考，才是这间书房里最值得收好的东西。</p>
              <p className={styles.marginNote}>目前，阅读主要发生在手边的书或其他软件里。纸间负责陪伴、计时和记录。</p>
            </section>

            <section id="features" aria-labelledby="features-title">
              <div className={styles.chapterNumber}>02 / 已经能用</div>
              <h2 id="features-title">现在可以做什么</h2>

              <div className={styles.feature}>
                <h3>找一间书房</h3>
                <div>
                  <p>单人日光书房适合独处，双人书房和六人阅读客厅适合共读。可以进入公共房间，也可以建一间邀请房，把链接发给朋友。各自读手边的书，房间里会显示名字和阅读状态。</p>
                  <p>需要离开一会儿时，点“休息一下”；回来后再继续。房间下方可以调声音、开启低功耗模式，或结束这次阅读。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <h3>把书放上书架</h3>
                <div>
                  <p><Link href="/bookshelf">我的书架</Link>分为想读、在读和已读。可以手动填写书名和作者，用 ISBN 查询资料，或导入 CSV / JSON 书单。导入前会有预览，也可以批量修改新增书的阅读状态。</p>
                  <p>在读的书会排在前面。点击书脊或封面打开详情，可以编辑资料、查看记录，或点“带这本书去阅读”。书多时，可以搜索、筛选、排序和批量管理。</p>
                  <p>登录正式账户后，可以用微信读书的个人 API Key 预览书架，再选择导入。已有书籍可以再次同步状态、最近阅读时间和累计时长。Key 不会保存，能够同步哪些信息取决于微信读书实际返回的数据。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <h3>把书页展开</h3>
                <div>
                  <p>进入书房后，往下滑就是本次选择的书。可以打开本地 EPUB，也可以从<Link href="/library">共享书库</Link>选择版本。正文可以选字，拖动书角或使用按钮翻页；目录、字号、行距和夜间纸色都能调整。</p>
                  <p>本地文件和阅读位置保存在当前浏览器。邮箱账户可以上传 EPUB，让所有登录用户阅读。你可以删除自己上传的文件，管理员可以删除任意文件；共享文件撤下后，已经下载的本地副本不会被远程清除。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <h3>留下一段记录</h3>
                <div>
                  <p>单次实际阅读满 10 分钟，结束后会留下记录；休息时间不计入。未满 10 分钟的阅读不保存记录，也不累加时长。</p>
                  <p>结束时可以写一句最多 50 字的私人笔记，也可以直接结束，以后再补。在个人资料或书籍详情里，可以查看、修改和删除私人笔记，也可以单独删除阅读记录。记录每页显示五条。</p>
                  <p>同一本书累计五小时，会形成一枚可以查看的琥珀，和这本书的笔记放在一起。同步微信读书后，琥珀取本站与微信读书累计时长的较大值，避免重复相加。删除本站记录会扣除对应时长，并重新计算琥珀进度。</p>
                </div>
              </div>

              <dl className={styles.rules} aria-label="阅读记录规则">
                <div><dt>10 分钟</dt><dd>单次实际阅读的记录门槛</dd></div>
                <div><dt>50 字</dt><dd>私人“一句话”的上限，可留空</dd></div>
                <div><dt>5 小时</dt><dd>同一本书形成琥珀的累计时长</dd></div>
              </dl>

              <div className={styles.feature}>
                <h3>写一点公开的体会</h3>
                <div>
                  <p>每本书会给你分配一个独立的随机匿名名字和 ID。在<Link href="/discussion">匿名讨论</Link>里，可以发表三篇阅读总结，之后再追加一篇后续感想。</p>
                  <p>简介最多 200 字，正文最多 6000 字，支持 Markdown 排版。列表只展示简介，点“阅读全文”再看正文。公开内容可以修改、撤下或删除；只有已发表的内容占名额，撤下或删除后会释放。私人笔记和公开总结分别保存。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <h3>选一点声音</h3>
                <div>
                  <p>可以开启雨声、柔和噪声或翻页声，也可以登录正式账户后连接网易云音乐。点击页面右下角的音乐入口，用网易云 App 扫码，再搜索歌曲、打开歌单或调整播放进度。播放器可以跨页继续播放。</p>
                  <p>网易云连接凭证只在服务端加密保存，网站不展示网易账号资料。</p>
                </div>
              </div>
            </section>

            <section id="timing" aria-labelledby="timing-title">
              <div className={styles.chapterNumber}>03 / 关于时间</div>
              <h2 id="timing-title">计时是怎样记录的</h2>
              <p>纸间目前根据书房页面的状态计时。我们无法知道你是否真正读进去了，也无法看到你在其他软件里做什么。这些数字可以帮你回顾阅读，仍然需要你自己诚实地使用。</p>
              <p>页面保持在前台时，不需要反复点击来维持计时。切到其他标签页、最小化窗口等操作使页面进入后台，会立即暂停；窗口失去焦点超过 15 秒，也会暂停。在房间下方的 EPUB 书页里选字、点击和翻页，都属于站内阅读，不会因为正文在独立框架中而误暂停。因离开页面而暂停的会话，回来后会尝试继续计时；主动点了“休息”，则需要再点“继续”。</p>
              <p>连续两小时没有点击或键盘操作，会询问你是否还在阅读，确认后才能继续；十五分钟未回应会结束这次阅读。休息满五分钟会释放座位，连接中断也可能结束会话。回来后，请看一眼计时状态，确认阅读是否仍在进行。</p>
              <p>如果你切出去用微信读书、PDF 阅读器或其他软件读书，这段时间目前不会计入书房记录。微信读书的累计时长可以在“我的书架”中另行同步，用于更新这本书的累计数据和琥珀进度；它不会补成本次书房阅读记录。其他软件目前还没有自动补记功能。</p>
              <div className={styles.note}>
                <h3>在这里，对自己忠诚就好</h3>
                <p>想休息就暂停，离开时就结束。读得慢、只读了几页，或者今天没有留下笔记，都没关系。让记录尽量贴近真正读书的那段时间，不必为了数字好看而凑时长。这里没有排行榜，读过的书和留下的理解，都属于你自己。</p>
              </div>
            </section>

            <section id="start" aria-labelledby="start-title">
              <div className={styles.chapterNumber}>04 / 从这里开始</div>
              <h2 id="start-title">第一次来，可以这样开始</h2>
              <ol className={styles.steps}>
                <li><h3>先让这里认得你</h3><p>在个人资料里取一个名字，选一个喜欢的人物。已有账户可以用邮箱和密码登录；目前公开注册还未开放。</p></li>
                <li><h3>选房间，也选一本书</h3><p>从首页进入书房，选房间和本次要读的书。也可以先整理书架，再从书籍详情开始。</p></li>
                <li><h3>把书放到手边</h3><p>阅读期间可以休息、继续，或在有空位时换座位。声音和低功耗模式按需要开启。想在这里读 EPUB，就往下滑，选择本地文件或共享版本。</p></li>
                <li><h3>读完，再把时间收好</h3><p>点“结束阅读”。满 10 分钟后保存记录，一句话可写可不写。下次从书架或个人资料找回这本书和记录。</p></li>
              </ol>
              <Link className={styles.inlineAction} href="/">回到书房，开始阅读 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="privacy" aria-labelledby="privacy-title">
              <div className={styles.chapterNumber}>05 / 关于公开与私人</div>
              <h2 id="privacy-title">哪些会被别人看到</h2>
              <p>私人书架、阅读历史和一句话属于你。把书用于阅读或讨论时，会登记书名和作者到公共书目；书架来源、个人状态和私人笔记不会随之公开。</p>
              <p>在共读房间里，别人可以看到你的名字和当下的阅读状态。匿名总结只有在你主动发表后才会公开，每本书使用各自的匿名身份。</p>
              <div className={styles.note}>
                <h3>移除和删除，是两种操作</h3>
                <p>“从书架移除”可以保留阅读记录，之后还可以恢复。“彻底删除”会清除这本书相关的个人数据。操作前会有确认，请按自己的需要选择。</p>
              </div>
            </section>

            <section id="next" aria-labelledby="next-title">
              <div className={styles.chapterNumber}>06 / 以后</div>
              <h2 id="next-title">接下来，准备往哪里走</h2>
              <p>眼下先把房间、计时和同步做稳定，听听实际使用的人在哪一步卡住。后面的方向围绕同一件事：让读过的东西更容易接着读，也更容易找回来。</p>
              <p className={styles.planNotice}>下面是后续方向，尚未上线，也没有承诺日期。</p>
              <ol className={styles.roadmap}>
                <li><span>把现在的书页做好</span><h3>阅读体验</h3><p>继续改善长章节、技术图表和不同 EPUB 的排版，让翻页和定位更稳定。</p></li>
                <li><span>再把理解留在书旁边</span><h3>划线、笔记和回顾</h3><p>把阅读记录与理解放在一起，方便重新找到。</p></li>
                <li><span>有了积累，再接着想</span><h3>阅读助手</h3><p>在有足够阅读记录后，帮助接回上次的问题、联系不同书里的想法。</p></li>
                <li><span>逐步接入其他内容</span><h3>更多阅读入口</h3><p>把 RSS、PDF 和网页接入同一条阅读流程，先整理待读，再进入阅读。</p></li>
              </ol>
              <p>选择本地文件不会自动上传。只有你确认分享的 EPUB 才会进入共享书库，向登录用户开放。收费方式尚未确定，等能力和使用体验更清楚后，再谈具体安排。</p>
            </section>

            <div className={styles.closing}>
              <BookOpen size={23} aria-hidden="true" />
              <p>先从手边这本书开始。</p>
              <Link href="/">回到书房 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
        </div>
      </main>

      <footer className={styles.footer}>
        <span>纸间 · 给阅读留一点空间。</span>
        <a href="#about-content">回到页首 ↑</a>
      </footer>
    </div>
  );
}
