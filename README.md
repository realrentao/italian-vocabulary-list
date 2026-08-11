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

## 目录结构
```
index.html              单页应用入口
css/style.css           样式
js/app.js               应用逻辑
data/vocab_data.js      解析后的 6000 词数据（window.VOCAB）
audio/<LEVEL>/<rank>.mp3  edge-tts 女声配音（6000 个）
scripts/                解析 / 配音生成 / 回归测试脚本
```

## 本地预览
```bash
python -m http.server 8137
# 浏览器打开 http://localhost:8137/
```
也可直接以 `file://` 打开 `index.html`（配音需通过 http 服务才能加载）。

## 部署
本仓库通过 GitHub Pages 部署，站点地址：
https://realrentao.github.io/italian-vocabulary-list/
