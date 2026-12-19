# Italian Vocabulary List (A1–C2)

意大利语 A1–C2 六个等级高频词汇学习网站，基于 `italiano_vocab_6000` 词表（共 6000 词，按原文档顺序排列）。

## 功能
- **六级导航**：A1 / A2 / B1 / B2 / C1 / C2，每级显示已掌握计数
- **浏览学习**：搜索（意/中）、状态筛选、点击进详情卡翻转看释义
- **单词卡片翻转**：`✓ 认识 / ✗ 不会` 记忆判定
- **拼写测试**：给中文释义 + 播放发音，输入意大利语（去重音宽容比较）
- **错题本**：答错自动收集，可复习 / 单条移出 / 清空
- **学习进度**：各级掌握率进度条 + 总览统计
- **🔔 复习提醒**：内置 SRS 间隔重复（认识→间隔翻倍封顶 30 天；答错→立即待复习）
- **真人发音**：每个词头用 edge-tts 女声（`it-IT-ElsaNeural`）配音，点击 ▶ 播放
- 浅 / 深色主题切换；学习状态存浏览器 `localStorage`，纯离线、无需后端

## 加载性能设计
- **只先加载当前等级**：等级索引 `VOCAB_META` 直接内联进 HTML（省掉一次阻塞请求），首屏仅需 `A1.js`（约 60KB gzip），其余 5 个等级在首屏渲染完成后的空闲时间（`requestIdleCallback`）逐个预取，不再与首屏抢带宽；开启数据节省模式（`saveData`）或 2G 网络下不预取。等级脚本加载失败不会被误记为已加载，下次操作可自动重试。
- **列表批量渲染 + 事件委托**：浏览列表与错题本改为每批一次 `insertAdjacentHTML` + 容器级单个点击监听（原先是逐行创建 DOM 并绑定几十个监听器），等级条更新改为就地改计数文本，减少切换等级、点星标时的 DOM 重建；每批 60 行，滚动到底部由 `IntersectionObserver` 自动续载。
- **首屏主题不闪**：`<head>` 内提前读取主题设置，深色模式用户不会先闪一下浅色。
- **进度统计不再扫描 6000 词**：徽章 / 等级计数 / 进度页直接由 `localStorage` 里少量已学记录计算，读操作不再为未学单词生成默认记录（旧版会把 6000 条默认状态写进 localStorage，约 740KB，每次答题都要整块序列化）。旧数据加载时自动清理这些无意义条目。
- **搜索防抖**（160ms），输入停顿后才扫描。
- **音频**：复用单个 `<audio>` 元素；卡片 / 拼写测试会预取下一题的发音。
- **Service Worker**（`sw.js`）：静态资源 stale-while-revalidate，音频 cache-first，二次访问与离线可用。

## 目录结构
```
index.html              单页应用入口
css/style.css           样式
js/app.js               应用逻辑
sw.js                   Service Worker（离线缓存）
data/meta.js            等级索引（window.VOCAB_META，站点 HTML 已内联，此文件供脚本/测试引用）
data/levels/<LVL>.js    分级词库（window.VOCAB_LEVELS[<LVL>]，每级 1000 词）
audio/<LEVEL>/<rank>.mp3  edge-tts 女声配音（6000 个）
scripts/                解析 / 拆分数据 / 配音生成 / 回归测试脚本
```
> 数据由 `scripts/split_data.js` 从原始 `data/vocab_data.js` 拆分生成（原文件体积大、不随站点发布）。

## 本地预览
```bash
python -m http.server 8137
# 浏览器打开 http://localhost:8137/
```
也可直接以 `file://` 打开 `index.html`（配音需通过 http 服务才能加载）。

## 测试
```bash
node scripts/smoke_test.js          # 全量渲染路径
USE_IO=1 node scripts/smoke_test.js # 分块渲染路径
```

## 部署
本仓库通过 GitHub Pages 部署，站点地址：
https://realrentao.github.io/italian-vocabulary-list/

修改前端资源后请同步修改 `sw.js` 的 `VERSION`，让客户端缓存失效。
