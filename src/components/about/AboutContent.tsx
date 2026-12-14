import Link from 'next/link';
import {ArrowUpRight,BookOpen,Leaf} from 'lucide-react';
import styles from '@/app/about/about.module.css';

const chapters = [
  ['purpose', '为什么做朝生暮死'],
  ['features', '现在可以做什么'],
  ['timing', '计时是怎样记录的'],
  ['start', '第一次来，怎样开始'],
  ['privacy', '哪些会被别人看到'],
  ['technology', '这间书房用什么搭建'],
  ['next', '服务器版的进展'],
] as const;

export default function AboutContent({embedded=false}:{embedded?:boolean}){
 const Title=embedded?'h2':'h1',Chapter=embedded?'h3':'h2',Detail=embedded?'h4':'h3';
 return <section id={embedded?'about':undefined} className={embedded?styles.embedded:undefined} aria-labelledby="about-title">
        <div className={styles.intro}>
          <div className={styles.kicker}><Leaf size={15} aria-hidden="true" /> 关于朝生暮死</div>
          <Title id="about-title">把书读下去，<br />也把读过的时间留下来。</Title>
          <p>朝生暮死是你的私人书库和共读书房。可以带一本纸书来计时，接着读上次的 EPUB，也可以订阅喜欢的作者，或一边听专栏一边看讲义。</p>
          <div className={styles.introLinks}>
            <Link href="/">去书房坐一会儿 <ArrowUpRight size={16} aria-hidden="true" /></Link>
            <a href="#start">先看看怎么用 <span aria-hidden="true">↓</span></a>
          </div>
          <span className={styles.edition}>2026 年 12 月 · Reader 服务器版</span>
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
                  <p>站点开启微信读书导入后，登录邮箱账户就可以用微信读书的个人 API Key 预览书架，再选择导入。已有书籍可以再次同步状态、最近阅读时间和累计时长。Key 不会保存，能够同步哪些信息取决于微信读书实际返回的数据。</p>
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
                <Detail>听专栏，读讲义</Detail>
                <div>
                  <p>在书架旁打开<Link href="/bookshelf?manageTab=series">专栏</Link>，选一门课和一讲。站点接入 OpenList 后，可以扫描目录，把同名的 PDF 和 MP3 配成一讲。只有音频或只有讲义，也可以单独使用。</p>
                  <p>长讲义可以连续滚动。底栏可以暂停、拖动进度、调倍速或打开连续播放。阅读位置和收听进度分开保存，翻看前面的图表时，音频可以接着播。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>跟着作者读</Detail>
                <div>
                  <p>在<Link href="/bookshelf?manageTab=newsletters">订阅管理</Link>添加 RSS 或 Atom 地址，也可以导入 OPML 订阅清单。文章按发布时间由新到旧排列，可以搜索、收藏，或只看未读。</p>
                  <p>展示天数留空，就能看到已收录的全部文章。这个设置只改变列表范围。作者如果只发布摘要，需要点开原文继续读。站点开启通知后，还可以设置飞书每日简报。</p>
                </div>
              </div>

              <div className={styles.feature}>
                <Detail>整理与分享</Detail>
                <div>
                  <p>在书架筛选缺少资料的书，预览简介、分类和标签建议。遇到同名书或不同译本，可以先核对版本。<Link href="/bookshelf?manageTab=insights">阅读统计</Link>能帮你回顾常读作者、分类和评分。</p>
                  <p>想给朋友推荐几本书时，可以挑选愿意分享的内容，发布公开书库，再把链接发给对方。</p>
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
                <Detail>选一点声音</Detail>
                <div>
                  <p>可以开启雨声、柔和噪声或翻页声。管理员配置并启用网易云音乐后，邮箱账户还可以连接自己的歌单。点击页面右下角的音乐入口，用网易云 App 扫码，再搜索歌曲、打开歌单或调整播放进度。播放器可以跨页继续播放。</p>
                  <p>连接凭证在 Reader 服务端加密保存。播放和搜索时，站点配置的音乐服务会处理凭证。管理员更换服务地址后，需要重新扫码。</p>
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
                <li><Detail>先让这里认得你</Detail><p>在个人资料里取一个名字，选一个喜欢的人物。已有账户可以用邮箱和密码登录。登录窗口有“注册账号”时，可以自行注册。没有这个入口时，请联系管理员创建账号。</p></li>
                <li><Detail>选房间，也选一本书</Detail><p>从首页进入书房，选房间和本次要读的书。也可以在书架添加 EPUB，从书籍详情点“直接阅读”，不用先进入共读房间。</p></li>
                <li><Detail>把书放到手边</Detail><p>阅读期间可以休息、继续，或在有空位时换座位。声音和低功耗模式按需要开启。想在这里读 EPUB，点“打开电子书”，选择本地文件或自己上传的版本。</p></li>
                <li><Detail>读完，再把时间收好</Detail><p>点“结束阅读”。满 10 分钟后保存记录，一句话可写可不写。下次从书架或个人资料找回这本书和记录。</p></li>
              </ol>
              <Link className={styles.inlineAction} href="/">回到书房，开始阅读 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="privacy" aria-labelledby="privacy-title">
              <div className={styles.chapterNumber}>05 / 关于公开与私人</div>
              <Chapter className={styles.sectionTitle} id="privacy-title">哪些会被别人看到</Chapter>
              <p>私人书架、阅读历史和一句话属于你。直接阅读和上传 EPUB 不会公开书名、作者或正文。把普通书目带进共读房间时，书名和作者会登记到公共书目。发布公开书库时，请先核对展示范围。拿到链接的人可以看到你选择公开的内容，无法通过链接下载私人 EPUB。</p>
              <p>在共读房间里，别人可以看到你的名字和当下的阅读状态。</p>
              <div className={styles.note}>
                <Detail>移除和删除，是两种操作</Detail>
                <p>“从书架移除”可以保留阅读记录，之后还可以恢复。“彻底删除”会清除这本书相关的个人数据。操作前会有确认，请按自己的需要选择。</p>
              </div>
            </section>

            <section id="technology" aria-labelledby="technology-title">
              <div className={styles.chapterNumber}>06 / 技术与存储</div>
              <Chapter className={styles.sectionTitle} id="technology-title">这间书房用什么搭建</Chapter>
              <div className={styles.feature}>
                <Detail>浏览器里</Detail>
                <div><p>页面使用 React 和 TypeScript 编写，由 Next.js 生成静态站点。Three.js 绘制立体书房，EPUB.js 处理电子书，PDF.js 按当前阅读位置分段绘制讲义。</p></div>
              </div>
              <div className={styles.feature}>
                <Detail>服务器上</Detail>
                <div><p>Nginx 把页面和 API 放在同一个站点。Node.js 处理登录、订阅更新和阅读记录，WebSocket 把共读状态同步给房间里的其他人。</p></div>
              </div>
              <div className={styles.feature}>
                <Detail>数据放在哪里</Detail>
                <div><p>MySQL 保存书目、笔记、进度和订阅归档。上传的 EPUB 和缓存的封面放在服务器私有文件目录，读取时核对账户权限。专栏原件仍在 OpenList，播放和阅读需要原服务可用。</p></div>
              </div>
            </section>

            <section id="next" aria-labelledby="next-title">
              <div className={styles.chapterNumber}>07 / 当前进展</div>
              <Chapter className={styles.sectionTitle} id="next-title">服务器版的进展</Chapter>
              <p>服务器版已在本地跑通邮箱登录、书架、EPUB 阅读、共读、RSS 刷新和专栏浏览。微信读书、飞书、OpenList 和网易云音乐需要站点管理员分别配置。</p>
              <p className={styles.marginNote}>原站仍在运行。完整历史数据迁移、备份恢复和长时间运行还在验证中。两站的新增记录不会自动合并，想保留连续的阅读进度，请先在同一个站点使用。</p>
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
