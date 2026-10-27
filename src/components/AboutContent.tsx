import Link from 'next/link';
import {ArrowUpRight,BookOpen,Leaf} from 'lucide-react';
import styles from '@/app/about/about.module.css';

const chapters = [
  ['purpose', '为什么做朝生暮死'],
  ['features', '现在可以做什么'],
  ['timing', '计时是怎样记录的'],
  ['start', '第一次来，怎样开始'],
  ['privacy', '哪些会被别人看到'],
  ['next', '接下来，准备往哪里走'],
] as const;

export default function AboutContent({embedded=false}:{embedded?:boolean}){
 const Title=embedded?'h2':'h1',Chapter=embedded?'h3':'h2',Detail=embedded?'h4':'h3';
 return <section id={embedded?'about':undefined} className={embedded?styles.embedded:undefined} aria-labelledby="about-title">
        <div className={styles.intro}>
          <div className={styles.kicker}><Leaf size={15} aria-hidden="true" /> 关于朝生暮死</div>
          <Title id="about-title">把书读下去，<br />也把读过的时间留下来。</Title>
          <p>朝生暮死是一间可以独处，也可以与人共读的书房。你可以拿着纸质书来，也可以在微信读书或其他软件里阅读。这里陪你坐一会儿，记下读过的时间，收好书架和后来想到的几句话。</p>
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
              <Chapter className={styles.sectionTitle} id="purpose-title">为什么做朝生暮死</Chapter>
              <p>我们想做的，是让阅读更容易持续下去。一本书读到一半，下次还能接着读；过了几个月，也能找到当时读过什么、留下过什么。</p>
              <p>有时候需要一个安静的地方，有时候想知道还有人和自己一起读。房间、音乐和琥珀，都是为了让这件事舒服一点。慢慢留下来的阅读记录和思考，才是这间书房里最值得收好的东西。</p>
              <p className={styles.marginNote}>可以在书房切换到 EPUB 阅读，也可以读手边的纸书。书房会记下你留在这里阅读的时间。</p>
            </section>

            <section id="features" aria-labelledby="features-title">
              <div className={styles.chapterNumber}>02 / 已经能用</div>
              <Chapter className={styles.sectionTitle} id="features-title">现在可以做什么</Chapter>

              <div className={styles.feature}>
                <Detail>找一间书房</Detail>
                <div>
                  <p>单人日光书房适合独处，双人书房和六人阅读客厅适合共读。可以进入公共房间，也可以建一间邀请房，把链接发给朋友。各自读手边的书，房间里会显示名字和阅读状态。</p>
                  <p>需要离开一会儿时，点“休息一下”；回来后再继续。书房里常驻声音、休息和结束入口。环境音与音乐收在声音面板里，低功耗设置在更多操作中。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>把书放上书架</Detail>
                <div>
                  <p><Link href="/bookshelf">我的书架</Link>分为想读、在读和已读。可以手动填写书名和作者，用 ISBN 查询资料，或导入 CSV / JSON 书单。导入前会有预览，也可以批量修改新增书的阅读状态。</p>
                  <p>在读的书会排在前面。点击书脊或封面打开详情，可以编辑资料、查看记录，或点“带这本书去阅读”。书多时，可以搜索、筛选、排序和批量管理。</p>
                  <p>登录正式账户后，可以用微信读书的个人 API Key 预览书架，再选择导入。已有书籍可以再次同步状态、最近阅读时间和累计时长。Key 不会保存，能够同步哪些信息取决于微信读书实际返回的数据。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>把书页展开</Detail>
                <div>
                  <p>进入书房后，点“打开电子书”切换到阅读模式。3D 房间会收起，下方保留共读状态；返回书房时，阅读位置和计时仍然保留。可以打开本地 EPUB，也可以选择自己上传的版本。正文可以选字，拖动书角或使用按钮翻页；目录、字号、行距和夜间纸色都能调整。</p>
                  <p>文件不会自动上传。登录邮箱账户后，同一版本的阅读位置和书签可以在自己的设备间同步；选中原文，右键或长按，还能划线、高亮、写私人笔记。这些想法只有自己能看到。断网时先留在本机，两台设备的修改冲突时，由你决定保留哪一份。</p>
                  <p>在“我的书架”里添加 EPUB，可以预览书名和作者，再确认上传。文件只供上传的账户阅读；管理员可以管理和删除文件，不能通过阅读接口读取正文。你也可以只选择本地文件，不上传。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>留下一段记录</Detail>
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
                <Detail>写一点公开的体会</Detail>
                <div>
                  <p>每本书会给你分配一个独立的随机匿名名字和 ID。在<Link href="/discussion">匿名讨论</Link>里，可以发表三篇阅读总结，之后再追加一篇后续感想。</p>
                  <p>简介最多 200 字，正文最多 6000 字，支持 Markdown 排版。列表只展示简介，点“阅读全文”再看正文。公开内容可以修改、撤下或删除；只有已发表的内容占名额，撤下或删除后会释放。私人笔记和公开总结分别保存。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>选一点声音</Detail>
                <div>
                  <p>可以开启雨声、柔和噪声或翻页声，也可以登录正式账户后连接网易云音乐。点击页面右下角的音乐入口，用网易云 App 扫码，再搜索歌曲、打开歌单或调整播放进度。播放器可以跨页继续播放。</p>
                  <p>网易云连接凭证只在服务端加密保存，网站不展示网易账号资料。</p>
                </div>
              </div>
            </section>

            <section id="timing" aria-labelledby="timing-title">
              <div className={styles.chapterNumber}>03 / 关于时间</div>
              <Chapter className={styles.sectionTitle} id="timing-title">计时是怎样记录的</Chapter>
              <p>朝生暮死目前根据书房页面的状态计时。我们无法知道你是否真正读进去了，也无法看到你在其他软件里做什么。这些数字可以帮你回顾阅读，仍然需要你自己诚实地使用。</p>
              <p>页面保持在前台时，不需要反复点击来维持计时。切到其他标签页、最小化窗口等操作使页面进入后台，会立即暂停；窗口失去焦点超过 15 秒，也会暂停。在 EPUB 书页里选字、点击和翻页，都属于站内阅读，不会因为正文在独立框架中而误暂停。因离开页面而暂停的会话，回来后会尝试继续计时；主动点了“休息”，则需要再点“继续”。</p>
              <p>连续两小时没有点击或键盘操作，会询问你是否还在阅读，确认后才能继续；十五分钟未回应会结束这次阅读。休息满五分钟会释放座位，连接中断也可能结束会话。回来后，请看一眼计时状态，确认阅读是否仍在进行。</p>
              <p>如果你切出去用微信读书、PDF 阅读器或其他软件读书，这段时间目前不会计入书房记录。微信读书的累计时长可以在“我的书架”中另行同步，用于更新这本书的累计数据和琥珀进度；它不会补成本次书房阅读记录。其他软件目前还没有自动补记功能。</p>
              <div className={styles.note}>
                <Detail>在这里，对自己忠诚就好</Detail>
                <p>想休息就暂停，离开时就结束。读得慢、只读了几页，或者今天没有留下笔记，都没关系。让记录尽量贴近真正读书的那段时间，不必为了数字好看而凑时长。这里没有排行榜，读过的书和留下的理解，都属于你自己。</p>
              </div>
            </section>

            <section id="start" aria-labelledby="start-title">
              <div className={styles.chapterNumber}>04 / 从这里开始</div>
              <Chapter className={styles.sectionTitle} id="start-title">第一次来，可以这样开始</Chapter>
              <ol className={styles.steps}>
                <li><Detail>先让这里认得你</Detail><p>在个人资料里取一个名字，选一个喜欢的人物。已有账户可以用邮箱和密码登录；目前公开注册还未开放。</p></li>
                <li><Detail>选房间，也选一本书</Detail><p>从首页进入书房，选房间和本次要读的书。也可以在书架添加 EPUB，从书籍详情点“直接阅读”，不用先进入共读房间。</p></li>
                <li><Detail>把书放到手边</Detail><p>阅读期间可以休息、继续，或在有空位时换座位。声音和低功耗模式按需要开启。想在这里读 EPUB，点“打开电子书”，选择本地文件或自己上传的版本。</p></li>
                <li><Detail>读完，再把时间收好</Detail><p>点“结束阅读”。满 10 分钟后保存记录，一句话可写可不写。下次从书架或个人资料找回这本书和记录。</p></li>
              </ol>
              <Link className={styles.inlineAction} href="/">回到书房，开始阅读 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="privacy" aria-labelledby="privacy-title">
              <div className={styles.chapterNumber}>05 / 关于公开与私人</div>
              <Chapter className={styles.sectionTitle} id="privacy-title">哪些会被别人看到</Chapter>
              <p>私人书架、阅读历史和一句话属于你。直接阅读和上传 EPUB 不会公开书名、作者或正文。只有主动把普通书目带进共读房间或参与讨论时，才会登记书名和作者到公共书目；书架来源、个人状态和私人笔记不会随之公开。</p>
              <p>在共读房间里，别人可以看到你的名字和当下的阅读状态。匿名总结只有在你主动发表后才会公开，每本书使用各自的匿名身份。</p>
              <div className={styles.note}>
                <Detail>移除和删除，是两种操作</Detail>
                <p>“从书架移除”可以保留阅读记录，之后还可以恢复。“彻底删除”会清除这本书相关的个人数据。操作前会有确认，请按自己的需要选择。</p>
              </div>
            </section>

            <section id="next" aria-labelledby="next-title">
              <div className={styles.chapterNumber}>06 / 以后</div>
              <Chapter className={styles.sectionTitle} id="next-title">接下来，准备往哪里走</Chapter>
              <p>眼下先把房间、计时和同步做稳定，听听实际使用的人在哪一步卡住。后面的方向围绕同一件事：让读过的东西更容易接着读，也更容易找回来。</p>
              <p className={styles.planNotice}>下面是后续方向，尚未上线，也没有承诺日期。</p>
              <ol className={styles.roadmap}>
                <li><span>把现在的书页做好</span><Detail>阅读体验</Detail><p>继续改善长章节、技术图表和不同 EPUB 的排版，让翻页和定位更稳定。</p></li>
                <li><span>再把理解留在书旁边</span><Detail>划线、笔记和回顾</Detail><p>现有的划线、高亮和私人笔记可以同账户同步，也可以撤销和导出。后续继续改善回顾和整理的体验。</p></li>
                <li><span>有了积累，再接着想</span><Detail>阅读助手</Detail><p>在有足够阅读记录后，帮助接回上次的问题、联系不同书里的想法。</p></li>
                <li><span>逐步接入其他内容</span><Detail>更多阅读入口</Detail><p>把 RSS、PDF 和网页接入同一条阅读流程，先整理待读，再进入阅读。</p></li>
              </ol>
              <p>选择本地文件不会自动上传。确认上传后的 EPUB 保存在你的私人书架中，不向其他账户开放。收费方式尚未确定，等能力和使用体验更清楚后，再谈具体安排。</p>
            </section>

            <div className={styles.closing}>
              <BookOpen size={23} aria-hidden="true" />
              <p>先从手边这本书开始。</p>
              <Link href="/">回到书房 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          </article>
        </div>
 </section>;
}
