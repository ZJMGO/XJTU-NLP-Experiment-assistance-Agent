# NLP WhyLab | NLP 课程实验引导平台

NLP WhyLab 是一个面向 NLP 课程的实验引导平台。学生可以运行小型模型、查看真实计算轨迹，再与 WhyLab 实验导师一起核对证据。课程实验按“提出预测、运行对照、核对证据、解释与复验”组织，帮助学生判断结论是否得到本次实验支持。

<img src="web/yuzheng-mark-candidate-02.png" alt="NLP WhyLab 标志" width="96">

## 课程作业提交材料

课程要求提交代码和书面报告。提交包把这两项放在一起。若平台分栏收件，可将同一份报告 PDF 单独上传。

| 用途 | 打开哪份材料 |
| --- | --- |
| 运行代码 | 按下方[快速启动](#快速启动)配置 Windows 环境，运行 `start.ps1`。包内有教学语料、四个模型权重、依赖清单及测试。 |
| 评阅报告 | [书面报告 PDF](docs/课程大作业报告.pdf) 第 4、5 节给出 N-gram 和 HMM 的实测结果。另附[可编辑原稿](docs/课程大作业报告.md)、[实验原始结果](docs/报告附件/实验结果.json)和[验收记录](docs/开发路线图.md#课程提交验收)。 |
| 现场答辩 | 前 10 页主讲，约 7 分钟。从模型目录和课程入口开始，跟随一个演示账号，看概率纠错、教师记录和换句归档，再看 HMM 解码与注意力掩码。第 11–27 页备查，逐项附有 14 个原理讲解页与 19 个自由交互主题的实拍和观察点。[带逐页讲稿的 PowerPoint](presentations/NLP_WhyLab_课程大作业答辩.pptx) · [投影版 PDF](presentations/NLP_WhyLab_课程大作业答辩.pdf) · [截图选片页](presentations/提交介绍素材/index.html) |

启动后可从「课程实验」进入 N-gram / Add-One，核对零频位置并归档，再到 Transformer Padding Mask 比较有无 mask 时的 PAD 列。两节实验均在本机计算。开放式导师对话需另行配置模型服务。

**核对报告数据。** 在项目根目录运行[复现实验脚本](docs/报告附件/复现实验.py)，会重新计算 Add-One 平滑概率、枚举 HMM 的全部 64 条标签路径，并写入 `docs/报告附件/实验结果.json`。

```powershell
.\.venv\Scripts\python.exe -X utf8 docs/报告附件/复现实验.py
```

**生成提交包。** 在 Git 仓库根目录运行 `python -X utf8 scripts/package_submission.py`。脚本使用当前提交中的文件，在仓库旁的 `output/` 目录生成 `NLP-WhyLab-课程提交-<短提交号>.zip`。更新幻灯片或截图后，先提交改动，再重新打包。

## 项目入口

- **课程实验**：`/experiments.html`，进入 9 项正式分步骤实验；BERT 另有 1 项预览，当前取决于可选推理环境。
- **自定义实验页**。从课程目录或教师看板进入「管理实验页」，选择一节课程、填写标题和任务说明，即可新增实验页。学生和教师都可编辑、删除自己的个人页。教师还可从看板点「布置班级实验」，直接新建供本站所有登录账号阅读的班级页。学生可以将班级任务复制成自己的练习。打开任务后进入对应课程，进度和实验报告按原课程、原账号保存。
- **编辑课程目录**。在「课程实验」中可修改已有课程的展示标题、说明，或从目录移除、恢复课程。教师可调整全班共用的目录，学生和教师也可单独整理自己的目录。班级移除的课程不会出现在个人目录；“继续学习”只推荐当前可见的正式课程。原课程链接和已归档的实验报告仍可使用。
- **模型目录**。在 `/models.html` 可按主题浏览 14 个模型讲解和 19 个交互实验，也可按名称、观察量及页面类型筛选。BPE 页面可回放按频次学习的合并规则，WordPiece 与 Unigram 页面比较最长匹配与最高概率切分。HMM 词性标注页比较贪心和 Viterbi 路径，HMM 后验实验则用于前向、后向计算与 Baum–Welch 参数更新。交互实验在浏览器中运行，可直接调整参数。
- **实验指导工作台**：`/workbench.html?model=transformer` 提供自由探索；各课程实验则从 `/experiments.html` 按指导步骤进入。
- **原理讲解**：Transformer 当前讲解页位于 `/`；`/graph.html` 和 `/lab.html` 仅为历史书签兼容入口，会重定向到 `/`。RNN 原理讲解位于 `/rnn-explainer.html`，其余模型保留各自路径。
- **教师看板**：配置在 `NLP_ADMIN_USERNAMES` 或 `NLP_TEACHER_USERNAMES` 中的账号登录后可打开 `/admin.html`。选择一名学生并展开某节课，可查看当前步骤、保存时间、已核对的实验数据、学生解释、复验计划和最近的卡点。正式课程与 BERT 预览分别统计，同时可查该账号的训练版本和课程导师用量。

## 功能

- N-gram、Add-One、BPE、Embedding、Word2Vec CBOW / Skip-gram。
- RNN、LSTM、GRU 与 Transformer Encoder 的计算轨迹和实验对照。
- BERT 遮盖词元预测，以及 CFG / CSG 示例文法推导。
- HMM/Viterbi 序列标注、TF-IDF/朴素贝叶斯分类、因果解码和 PCFG/CKY 歧义解析。
- 正式课程实验的指导进度按账号保存；模型训练记录也与账号关联。通用自由工作台在当前浏览器按账号保存文字草稿，完成后可下载含真实 trace 的 JSON 报告。
- 在实验选择器旁打开 **WhyLab 导师**，可以就当前模型、实验参数和已显示的结果提问。调整参数后可在同一对话中继续追问。课程目录、实验档案、任务管理和教师看板也提供页面操作指导。开放式问答使用课程模型或“AI 设置”中接入的个人模型。

这些实验使用不同词表、数据和目标，页面中的结果用于教学观察，不适合直接横向排名。CFG / CSG 页面是有界的形式文法教学示例，不是通用自然语言解析器。

## 快速启动

环境：Windows、PowerShell 和 Python 3.12；当前课堂 CPU 环境使用 Python 3.12.14。下面的锁定文件记录已验证的直接及传递依赖；Node.js 22 用于前端回归测试。BERT 是可选推理环境，首次运行需要预训练权重。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-core.lock.txt
if (-not (Test-Path config.local.ps1)) { Copy-Item config.example.ps1 config.local.ps1 }
```

**已有工作区换盘时**，先停止旧目录的服务，保留 `config.local.ps1`、`artifacts/auth.sqlite3` 及其同名日志文件、整个 `artifacts/users/`。如果也复制了 `.venv`，先将它移出仓库备份，再在新目录执行上面的建环境命令。Windows 虚拟环境中的 `pip.exe` 等入口记录了创建时的绝对路径。

需要 BERT 遮盖预测时，再安装同一环境快照中的可选依赖：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-bert.lock.txt
```

`requirements-bert.txt` 与 `requirements-word2vec.txt` 保留兼容版本范围，供依赖升级时参考；课堂部署和 CI 使用锁定文件。更换 Python、操作系统或依赖版本后应重新执行完整回归，不能把当前快照视为其他环境的验收结果。

编辑 `config.local.ps1`，填写课程邀请码和逗号分隔的教师/管理员账号名；如果由本机服务提供 WhyLab 实验导师，再配置服务端 API Key。这些账号仍需通过邀请码注册，服务启动时会按 `NLP_ADMIN_USERNAMES` 或 `NLP_TEACHER_USERNAMES` 提升角色。之后启动服务并打开 <http://127.0.0.1:8000>：

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

启动脚本会核对 8000 端口的服务健康、进程 ID 和当前项目身份，确认成功后才报告可用。它不会停止其他项目的服务。旧版服务缺少 `/api/health` 时，需要先确认并停止旧项目进程，再执行一次启动；新版本可用 `-Restart` 更新，仍只使用 8000 端口。

**换一台 Windows 电脑演示**：解压整个 ZIP，按上面的命令新建虚拟环境、安装锁定的 CPU 依赖并创建本机配置。首次安装需要访问 PyPI 和 PyTorch CPU 软件源。随包提供的语料与四个教学 checkpoint 足以在无 API key 时运行核心实验；BERT 需要额外的依赖和约 411 MB 的中文预训练权重。可联网时运行 `python -X utf8 scripts/check_bert_real.py --allow-download`（使用上述虚拟环境的 Python），准备权重后可离线复验。启动后先用自己的邀请码注册，打开课程页运行一次 N-gram。教师账号名需与本机配置中的名称匹配。

GitHub Actions 在独立 Windows 运行器上安装核心依赖，运行回归，再把当前提交解压到含有空格和中文的临时目录。它通过 `start.ps1` 启动，注册临时学生和教师，执行 Transformer 推理和 N-gram 实验，并在重启后核对进度及教师只读访问。[Windows 部署运行记录](https://github.com/ZJMGO/XJTU-NLP-Experiment-assistance-Agent/actions/workflows/checks.yml) · [部署检查脚本](scripts/check_windows_deploy.py)。默认服务地址是本机回环地址，每台演示机各自在浏览器中访问。Linux、macOS 和多机共用一个服务需另外配置及验收。

登录后可从任意模型页顶部打开“AI 设置”：填写个人 API key、Base URL 和模型名称即可使用任意 OpenAI-compatible 服务。个人 key 只提交给当前服务进程并保存在内存中，不写入浏览器、数据库或报告；使用个人 key 时不扣课程服务的每日次数。点击“清除个人 key”即可恢复服务端配置及其每日额度。教师可布置班级任务，学生的实验进度与证据供教师只读查阅。看板不会显示密码、会话令牌、服务端密钥或学生的 BYOK 密钥。正式公网部署前仍需 HTTPS 反向代理、登录限速、CSRF 防护、数据库备份和多进程会话存储。后端代码修改后可运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Restart`。本地配置、账号数据和运行日志不会提交到 Git。

## 测试

统一入口同时执行 Python 单元/接口测试、网页脚本语法检查和全部 Node 回归（含 Word2Vec 变体）。HTTP 测试串行复用 **8000**，不再创建随机监听端口；先停止当前项目服务，测试结束后用启动脚本恢复。若端口仍被占用，验证入口直接退出，不清理进程。

```powershell
.\.venv\Scripts\python.exe -X utf8 scripts/check.py
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

服务运行期间可只检查前端，避免占用端口：`python scripts/check.py --node-only`。只检查 Python 使用 `--python-only`，可用 `--pattern test_delivery.py` 选择测试文件；Node 不在 PATH 时通过 `NODE_BINARY` 或 `--node` 指定可执行文件。CI 在 Windows、Python 3.12 与 Node 22 中执行同一入口。已备好可选依赖和权重时，可另行运行 `python -X utf8 scripts/check_bert_real.py`，按[真实 BERT 验收记录](docs/BERT课程实验指导书.md#真实权重验收与复现)复核模型和课程归档。

## 项目结构

```text
lab/             模型计算、实验逻辑与 HTTP 服务
web/             网页、交互脚本和样式
tests/           单元与接口测试
data/            教学语料
artifacts/       初始模型权重及本地运行数据
scripts/         数据准备和验证工具
docs/            课程设计、开发路线图与视觉规范
presentations/   课程答辩、展示素材与开题汇报材料
```

## 进一步阅读

- [开发路线图](docs/开发路线图.md)：已开放模块、接口和验收约定。
- [课程实验地图](docs/课程实验地图.md)：实验之间的知识关系与学习目标。
- [课程实验学生试用方案](docs/课程实验学生试用方案.md)：试用流程和观察记录。
- [交付与密钥方案](docs/交付与密钥方案.md)：本地演示和正式部署的配置边界。
- [可视化视觉规范](docs/可视化视觉规范.md)：模型页面的布局与交互约定。

项目代码采用 [MIT License](LICENSE)。随附语料取自 [CCSD 的固定修订版](https://github.com/Xu-913/CCSD/tree/f6318214d20f88f8e60636d822abc8107ab5e3a8)，按种子 2026 从三个类别各抽取 800 条并转换为 JSONL，保留原始标签。仓库附有[上游 Apache-2.0 许可证](data/LICENSE-CCSD.txt)。BERT 使用 `google-bert/bert-base-chinese` 预训练模型。平台服务端 key 只应配置在 `config.local.ps1`；个人 BYOK key 只在登录后的“AI 设置”面板提交，绝不要写入网页、浏览器存储或提交到仓库。
