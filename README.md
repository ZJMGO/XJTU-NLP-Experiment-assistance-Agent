# 欲证 | NLP 模型实验平台

欲证是一个面向 NLP 学习的交互式实验平台。学生可以运行小型模型、查看真实计算轨迹，并通过受控实验比较模型行为。

<img src="web/yuzheng-mark-candidate-02.png" alt="欲证标志" width="96">

## 项目入口

- **模型实验中心**：`/models.html`，浏览统计模型、词表示、序列网络、Transformer、BERT 和形式文法实验。
- **课程实验**：`/experiments.html`，进入分步骤的实验指导；目前 N-gram 与 Add-One 平滑实验可完整运行。
- **Transformer 工作台**：`/`，查看 Encoder 数据流、课程讲解、训练对照和 Agent 证据问答。

## 功能

- N-gram、Add-One、BPE、Embedding、Word2Vec CBOW / Skip-gram。
- RNN、LSTM、GRU 与 Transformer Encoder 的计算轨迹和实验对照。
- BERT 遮盖词元预测，以及 CFG / CSG 示例文法推导。
- 按账号保存实验进度和训练记录；Agent 对话可选用服务端配置的大模型。

这些实验使用不同词表、数据和目标，页面中的结果用于教学观察，不适合直接横向排名。CFG / CSG 页面是有界的形式文法教学示例，不是通用自然语言解析器。

## 快速启动

环境：Windows、PowerShell 和 Python 3.12。CPU 可运行当前实验；BERT 首次使用时会下载预训练模型。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r requirements-bert.txt -r requirements-word2vec.txt
if (-not (Test-Path config.local.ps1)) { Copy-Item config.example.ps1 config.local.ps1 }
```

编辑 `config.local.ps1`，填写课程邀请码；Agent 对话需要时再配置服务端 API Key。之后启动服务并打开 <http://127.0.0.1:8000>：

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

后端代码修改后可运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Restart`。本地配置、账号数据和运行日志不会提交到 Git。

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
- [交付与密钥方案](docs/交付与密钥方案.md)：本地演示和正式部署的配置边界。
- [可视化视觉规范](docs/可视化视觉规范.md)：模型页面的布局与交互约定。

项目代码采用 [MIT License](LICENSE)。语料子集来自 [CCSD 中文口语情感数据集](https://github.com/Xu-913/CCSD)（Apache-2.0）；BERT 使用 `google-bert/bert-base-chinese` 预训练模型。API 密钥只应配置在服务端，不要写入网页或提交到仓库。
