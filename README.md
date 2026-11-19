# NLP WhyLab | NLP 课程实验引导平台

NLP WhyLab 是一个面向 NLP 课程的实验引导平台。学生可以运行小型模型、查看真实计算轨迹，再与 WhyLab 实验导师一起核对证据。课程实验按“提出预测、运行对照、核对证据、解释与复验”组织，帮助学生判断结论是否得到本次实验支持。

<img src="web/yuzheng-mark-candidate-02.png" alt="NLP WhyLab 标志" width="96">

## 项目入口

- **课程实验**：`/experiments.html`，选择全部 10 项分步骤实验，按“准备 → 预测 → 对照运行 → 取证 → 解释 → 复验 → 报告”完成实验。
- **模型中心**：`/models.html`，浏览原理讲解与自由探索；各模型页面的统一导航可切换实验和页面版本。
- **实验指导工作台**：`/workbench.html?model=transformer`，支持 Transformer、BPE、Embedding、Word2Vec、LSTM、GRU、BERT 和 CFG / CSG；N-gram 与 RNN 分别使用 `/experiment.html` 和 `/rnn.html` 专页。
- **原理讲解**：Transformer 当前讲解页位于 `/`；`/graph.html` 和 `/lab.html` 仅为历史书签兼容入口，会重定向到 `/`。RNN 原理讲解位于 `/rnn-explainer.html`，其余模型保留各自路径。
- **教师看板**：配置在 `NLP_ADMIN_USERNAMES` 或 `NLP_TEACHER_USERNAMES` 中的账号登录后可打开 `/admin.html`，只读查看账号概况、学生进度、实验运行摘要和 WhyLab 实验导师用量。

## 功能

- N-gram、Add-One、BPE、Embedding、Word2Vec CBOW / Skip-gram。
- RNN、LSTM、GRU 与 Transformer Encoder 的计算轨迹和实验对照。
- BERT 遮盖词元预测，以及 CFG / CSG 示例文法推导。
- N-gram、RNN 指导进度和已有模型训练记录按账号保存；RNN 支持回看历史归档。通用工作台仅在当前浏览器保存文字草稿，刷新后需重新运行，完成后可下载含真实 trace 的 JSON 报告。
- 原理讲解页保留课程、训练与练习入口；实验导师对话默认使用服务端配置的大模型，也可在页面顶部的“AI 设置”中临时填写个人 OpenAI-compatible API key。

这些实验使用不同词表、数据和目标，页面中的结果用于教学观察，不适合直接横向排名。CFG / CSG 页面是有界的形式文法教学示例，不是通用自然语言解析器。

## 快速启动

环境：Windows、PowerShell 和 Python 3.12。CPU 可运行当前实验；BERT 首次使用时会下载预训练模型。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r requirements-bert.txt -r requirements-word2vec.txt
if (-not (Test-Path config.local.ps1)) { Copy-Item config.example.ps1 config.local.ps1 }
```

编辑 `config.local.ps1`，填写课程邀请码和逗号分隔的教师/管理员账号名；如果由本机服务提供 WhyLab 实验导师，再配置服务端 API Key。这些账号仍需通过邀请码注册，服务启动时会按 `NLP_ADMIN_USERNAMES` 或 `NLP_TEACHER_USERNAMES` 提升角色。之后启动服务并打开 <http://127.0.0.1:8000>：

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

登录后可从任意模型页顶部打开“AI 设置”：填写个人 API key、Base URL 和模型名称即可使用任意 OpenAI-compatible 服务。个人 key 只提交给当前服务进程并保存在内存中，不写入浏览器、数据库或报告；使用个人 key 时不扣课程服务的每日次数。点击“清除个人 key”即可恢复服务端配置及其每日额度。教师看板当前为只读页面；它不会显示密码、会话令牌、服务端密钥或学生的 BYOK 密钥。正式公网部署前仍需 HTTPS 反向代理、登录限速、CSRF 防护、数据库备份和多进程会话存储。后端代码修改后可运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Restart`。本地配置、账号数据和运行日志不会提交到 Git。

## 测试

```powershell
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -v
```

## 项目结构

```text
lab/             模型计算、实验逻辑与 HTTP 服务
web/             网页、交互脚本和样式
tests/           单元与接口测试
data/            教学语料
artifacts/       初始模型权重及本地运行数据
scripts/         数据准备和验证工具
docs/            课程设计、开发路线图与视觉规范
presentations/   开题汇报材料与构建脚本
```

## 进一步阅读

- [开发路线图](docs/开发路线图.md)：已开放模块、接口和验收约定。
- [课程实验地图](docs/课程实验地图.md)：实验之间的知识关系与学习目标。
- [课程实验学生试用方案](docs/课程实验学生试用方案.md)：试用流程和观察记录。
- [交付与密钥方案](docs/交付与密钥方案.md)：本地演示和正式部署的配置边界。
- [可视化视觉规范](docs/可视化视觉规范.md)：模型页面的布局与交互约定。

项目代码采用 [MIT License](LICENSE)。语料子集来自 [CCSD 中文口语情感数据集](https://github.com/Xu-913/CCSD)（Apache-2.0）；BERT 使用 `google-bert/bert-base-chinese` 预训练模型。平台服务端 key 只应配置在 `config.local.ps1`；个人 BYOK key 只在登录后的“AI 设置”面板提交，绝不要写入网页、浏览器存储或提交到仓库。
